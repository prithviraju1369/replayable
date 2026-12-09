// replayable/backend/src/services/mergeValidator.js
import { query } from '../db/connection.js';
import { figmaTokenOf } from './projectService.js';

// --- Pure check functions ---

export function checkStatus(sessions) {
  for (const s of sessions) {
    if (s.status !== 'completed') {
      return { ok: false, blocker: { sessionId: s.id, reason: `Session "${s.id}" is not completed (status: ${s.status})` } };
    }
  }
  return { ok: true };
}

export function checkNoDuplicates(sessionIds) {
  const seen = new Set();
  for (const id of sessionIds) {
    if (seen.has(id)) return { ok: false, blocker: { sessionId: id, reason: `Session "${id}" appears more than once in the merge list` } };
    seen.add(id);
  }
  return { ok: true };
}

export function checkNoZeroActions(sessions) {
  for (const s of sessions) {
    if ((s.action_count ?? 0) === 0) {
      return { ok: false, blocker: { sessionId: s.id, reason: `Session "${s.id}" has no actions` } };
    }
  }
  return { ok: true };
}

// ancestorMap: Map<sessionId, Set<ancestorSessionIds>>
export function checkNoCycle(sessionIds, ancestorMap) {
  for (const id of sessionIds) {
    const ancestors = ancestorMap.get(id) ?? new Set();
    for (const otherId of sessionIds) {
      if (otherId !== id && ancestors.has(otherId)) {
        return { ok: false, blocker: { reason: `Merging would create a lineage cycle: session "${id}" is a descendant of session "${otherId}"` } };
      }
    }
  }
  return { ok: true };
}

export function checkUrlGap(lastAction, firstAction, positionIndex) {
  if (!lastAction?.url || !firstAction?.url) return null;
  if (lastAction.url === firstAction.url) return null;
  return {
    type: 'url_gap',
    message: `URL gap at join point ${positionIndex + 1}: last URL is "${lastAction.url}", next session starts at "${firstAction.url}". A navigate step may be needed.`,
  };
}

export function checkAuthBreak(lastAction, positionIndex) {
  if (!lastAction) return null;
  const url = (lastAction.url || '').toLowerCase();
  const locator = (lastAction.locator_value_1 || '').toLowerCase();
  const logoutTerms = ['logout', 'sign-out', 'signout'];
  if (logoutTerms.some(t => url.includes(t) || locator.includes(t))) {
    return {
      type: 'auth_break',
      message: `Session ${positionIndex + 1} ends with a logout action. The next session's steps expect an authenticated context.`,
    };
  }
  return null;
}

export function checkPartialForm(lastAction, positionIndex) {
  if (lastAction?.action_type === 'fill') {
    return {
      type: 'partial_form',
      message: `Session ${positionIndex + 1} ends with a fill action not followed by a submit. The next session will run against an uncommitted form state.`,
    };
  }
  return null;
}

export function checkDuplicateNavigate(lastAction, firstAction, positionIndex) {
  // A session that ends on `wait-for-url` is on that page just as one that ends on `navigate`.
  if (!['navigate', 'wait-for-url'].includes(lastAction?.action_type) || firstAction?.action_type !== 'navigate') return null;
  if (lastAction.url === firstAction.url) {
    return {
      type: 'duplicate_navigate',
      message: `Redundant navigate at join point ${positionIndex + 1}: both sessions navigate to "${lastAction.url}".`,
    };
  }
  return null;
}

export function checkNetworkConflicts(allActions) {
  const assertions = allActions.filter(a => a.action_type === 'assert-network-request');
  const byKey = new Map();
  const warnings = [];
  for (const a of assertions) {
    let spec;
    try { spec = JSON.parse(a.value); } catch { continue; }
    const key = `${spec.method ?? ''}:${spec.urlPattern ?? ''}`;
    // Support both new checks[] format and legacy flat-field expectedStatus
    const statusCheck = (spec.checks ?? []).find(c => c.field === 'status' && c.op === 'equals');
    const statusValue = statusCheck?.value ?? (spec.expectedStatus != null ? String(spec.expectedStatus) : null);
    if (!statusValue) continue;
    if (byKey.has(key)) {
      const prev = byKey.get(key);
      if (prev !== statusValue) {
        warnings.push({ type: 'network_conflict', message: `Conflicting assertions for ${key}: expected status "${prev}" and "${statusValue}"` });
      }
    } else {
      byKey.set(key, statusValue);
    }
  }
  return warnings;
}

export function checkStaleness(sessions, thresholdDays = 30) {
  const thresholdMs = thresholdDays * 24 * 60 * 60 * 1000;
  const times = sessions.map(s => new Date(s.completed_at || s.created_at).getTime());
  const span = Math.max(...times) - Math.min(...times);
  if (span > thresholdMs) {
    return [{
      type: 'staleness',
      message: `Sessions were recorded ${Math.round(span / 86400000)} days apart. Selectors or visual baselines may be stale.`,
    }];
  }
  return [];
}

export function checkActionCountImbalance(sessions) {
  const counts = sessions.map(s => s.action_count ?? 0);
  const max = Math.max(...counts);
  const min = Math.min(...counts);
  if (min > 0 && max / min >= 3) {
    return { type: 'action_count_imbalance', message: `Action count varies significantly across sessions (${min}–${max} actions).` };
  }
  return null;
}

export function checkFigmaTokenMismatch(projects) {
  const tokens = new Set(projects.map(p => figmaTokenOf(p)).filter(Boolean));
  if (tokens.size > 1) {
    return { type: 'figma_token_mismatch', message: 'Source projects use different Figma tokens. Each visual check retains its own reference; verify checks still resolve.' };
  }
  return null;
}

export function checkDomainMismatch(allActions) {
  const domains = new Set();
  for (const a of allActions) {
    if (a.url) {
      try { domains.add(new URL(a.url).hostname); } catch { /* skip malformed */ }
    }
  }
  if (domains.size > 1) {
    return { type: 'domain_mismatch', message: `Sessions span multiple domains: ${[...domains].join(', ')}.` };
  }
  return null;
}

// --- DB integration ---

async function walkAncestors(sessionId, visited = new Set()) {
  if (visited.has(sessionId)) return visited;
  visited.add(sessionId);
  const { rows } = await query(
    `SELECT slp.parent_session_id
     FROM session_lineage sl
     JOIN session_lineage_parents slp ON slp.lineage_id = sl.id
     WHERE sl.child_session_id = $1`,
    [sessionId]
  );
  for (const row of rows) {
    await walkAncestors(row.parent_session_id, visited);
  }
  return visited;
}

export async function validateMerge(sessionIds, targetProjectId) {
  const blockers = [];
  const warnings = [];
  const infos = [];

  const dupCheck = checkNoDuplicates(sessionIds);
  if (!dupCheck.ok) return { canMerge: false, blockers: [dupCheck.blocker], warnings, infos };

  const { rows: sessionRows } = await query(
    `SELECT s.id, s.status, s.project_id, s.created_at, s.completed_at,
            COUNT(a.id)::integer AS action_count
     FROM sessions s
     LEFT JOIN actions a ON a.session_id = s.id
     WHERE s.id = ANY($1::uuid[])
     GROUP BY s.id`,
    [sessionIds]
  );

  const foundIds = new Set(sessionRows.map(r => r.id));
  for (const id of sessionIds) {
    if (!foundIds.has(id)) blockers.push({ sessionId: id, reason: `Session "${id}" does not exist` });
  }
  if (blockers.length) return { canMerge: false, blockers, warnings, infos };

  const statusCheck = checkStatus(sessionRows);
  if (!statusCheck.ok) return { canMerge: false, blockers: [statusCheck.blocker], warnings, infos };

  const zeroCheck = checkNoZeroActions(sessionRows);
  if (!zeroCheck.ok) return { canMerge: false, blockers: [zeroCheck.blocker], warnings, infos };

  const { rows: projectRows } = await query('SELECT id FROM projects WHERE id = $1', [targetProjectId]);
  if (!projectRows.length) {
    return { canMerge: false, blockers: [{ reason: `Target project "${targetProjectId}" does not exist` }], warnings, infos };
  }

  const ancestorMap = new Map();
  for (const id of sessionIds) {
    const ancestors = await walkAncestors(id);
    ancestors.delete(id);
    ancestorMap.set(id, ancestors);
  }
  const cycleCheck = checkNoCycle(sessionIds, ancestorMap);
  if (!cycleCheck.ok) return { canMerge: false, blockers: [cycleCheck.blocker], warnings, infos };

  const orderedSessions = sessionIds.map(id => sessionRows.find(r => r.id === id));
  const sessionActions = await Promise.all(
    sessionIds.map(id => query(
      `SELECT action_type, url, locator_value_1, value
       FROM actions WHERE session_id = $1
       ORDER BY sequence ASC`,
      [id]
    ).then(r => r.rows))
  );

  for (let i = 0; i < orderedSessions.length - 1; i++) {
    const actionsA = sessionActions[i];
    const actionsB = sessionActions[i + 1];
    const lastA = actionsA[actionsA.length - 1];
    const firstB = actionsB[0];
    const urlGap = checkUrlGap(lastA, firstB, i);
    if (urlGap) warnings.push(urlGap);
    const authBreak = checkAuthBreak(lastA, i);
    if (authBreak) warnings.push(authBreak);
    const partialForm = checkPartialForm(lastA, i);
    if (partialForm) warnings.push(partialForm);
    const dupNav = checkDuplicateNavigate(lastA, firstB, i);
    if (dupNav) warnings.push(dupNav);
  }

  const allActions = sessionActions.flat();
  const networkWarnings = checkNetworkConflicts(allActions);
  warnings.push(...networkWarnings);

  const stalenessWarnings = checkStaleness(orderedSessions);
  warnings.push(...stalenessWarnings);

  const projectIds = [...new Set(orderedSessions.map(s => s.project_id))];
  if (projectIds.length > 1) {
    const { rows: projects } = await query('SELECT figma_token, figma_token_encrypted FROM projects WHERE id = ANY($1::uuid[])', [projectIds]);
    const tokenInfo = checkFigmaTokenMismatch(projects);
    if (tokenInfo) infos.push(tokenInfo);
  }

  const imbalanceInfo = checkActionCountImbalance(orderedSessions);
  if (imbalanceInfo) infos.push(imbalanceInfo);

  const domainInfo = checkDomainMismatch(allActions);
  if (domainInfo) infos.push(domainInfo);

  return { canMerge: true, blockers, warnings, infos };
}
