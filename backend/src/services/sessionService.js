import { sanitizeByKind } from '../lib/byKind.js';
import { query, retryDeadlock, withTransaction } from '../db/connection.js';
import { withRecordedWaits } from '../lib/recordedWait.js';
import { withoutStepToken, stepsWithoutTokens } from '../lib/figma.js';
import * as sessionSecrets from './sessionSecrets.js';
import { orderActions } from './actionOrdering.js';
import { rewriteNetworkAnchors } from './networkAnchors.js';
import { filterActions } from './actionFilter.js';
import { sanitizeFrameChain, sanitizeViewport } from '../lib/frameChain.js';
import { sanitizeCode, withWhich, kindOfSelector } from '../lib/codeImport/stepCode.js';
import { placeEarly, stepsForFirstPage } from './firstPageService.js';
import { ownMark, ownMarkProblem } from '../lib/expectedFailure.js';
import { withPartLeftOut } from '../lib/partsLeftOut.js';
import { checkStepSql } from '../lib/runCounts.js';
import { renameUses } from '../lib/renameKept.js';

// A fill the recorder saw entered with the keyboard (`typed: true` on the action, or
// `typed` on a row being copied). Nothing else is ever "typed": the flag of any other kind
// of step is false whatever was sent.
export function typedFill(action) {
  return (action?.actionType ?? action?.action_type) === 'fill' && action?.typed === true;
}
// A typed fill that types over what the field holds instead of emptying it first (`typedOver` on
// the action, `typed_over` on a row; migration 130). Only a typed fill can be: on anything else the
// mark is dropped, whatever was sent.
export function typedOverFill(action) {
  return typedFill(action) && (action?.typedOver === true || action?.typed_over === true);
}

// Where in its element a recorded click landed: fractions 0..1 of the box and the box size. A
// drag also keeps where it let go on its target (`to`, fractions of the target's box).
const fraction = (n) => Math.round(Number(n) * 1000) / 1000;
const isFraction = (n) => typeof n !== 'boolean' && n !== null && n !== '' && Number(n) >= 0 && Number(n) <= 1;
export function sanitizeClickPoint(p) {
  if (!p || typeof p !== 'object') return null;
  const x = Number(p.x), y = Number(p.y), w = Number(p.w), h = Number(p.h);
  if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return null;
  const to = p.to && typeof p.to === 'object' && isFraction(p.to.x) && isFraction(p.to.y) ? { to: { x: fraction(p.to.x), y: fraction(p.to.y) } } : {};
  return { x: fraction(x), y: fraction(y), ...(w > 0 && w < 100000 ? { w: Math.round(w) } : {}), ...(h > 0 && h < 100000 ? { h: Math.round(h) } : {}), ...to };
}

export async function getDistinctTags(orgId) {
  const { rows } = await query(
    `SELECT DISTINCT unnest(s.tags) AS tag FROM sessions s JOIN projects p ON p.id = s.project_id
     WHERE s.tags IS NOT NULL AND p.org_id = COALESCE($1, default_org_id()) ORDER BY tag`, [orgId ?? null]
  );
  return rows.map(r => r.tag);
}

export async function getDistinctStories(orgId) {
  const { rows } = await query(
    `SELECT DISTINCT jsonb_array_elements_text(s.meta->'stories') AS story
     FROM sessions s JOIN projects p ON p.id = s.project_id
     WHERE jsonb_typeof(s.meta->'stories') = 'array' AND p.org_id = COALESCE($1, default_org_id())
     ORDER BY story`, [orgId ?? null]
  );
  return rows.map(r => r.story);
}

// `viewport`: the size of the page area the recording starts at ({ width, height }), when
// the recorder says (lib/frameChain.js sanitizeViewport). A run that asks for no device
// replays at this size.
// `createdBy`: the signed-in person who starts the recording (null for a key). It decides
// who may replay the test's recorded secrets in their own browser (lib/browserRunSecrets.js).
export async function createSession({ projectId, title, viewport = null, createdBy = null }) {
  const size = sanitizeViewport(viewport);
  const result = await query(
    `INSERT INTO sessions (project_id, title, status, viewport, created_by)
     VALUES ($1, $2, 'recording', $3, $4)
     RETURNING id, project_id, title, status, created_at, completed_at, viewport`,
    [projectId, title, size ? JSON.stringify(size) : null, createdBy || null]
  );
  return result.rows[0];
}

// The step count is counted on its own, never through the joins below: a test that was copied or
// split has one lineage row per copy, and a count over the joined rows showed 26 steps as 78 after
// three copies (review of 2026-12-07).
const LAST_RUN_IS_CHECK = checkStepSql(`(rr.action_snapshot->>'action_type')`, `COALESCE(rr.action_snapshot->>'value', '')`);
export async function getSessionsByProject(projectId) {
  const result = await query(
    `SELECT s.id, s.project_id, s.title, s.status, s.created_at, s.completed_at,
            s.default_environment_id, s.tags, (s.code_import_id IS NOT NULL) AS from_code, (s.code->>'shared' = 'true') AS shared_steps, s.is_helper,
            -- a helper: how many other tests use it
            -- (only tests of the same project count: the step picker offers no other, and nothing of another workspace is counted)
            CASE WHEN s.is_helper THEN (SELECT COUNT(DISTINCT u.session_id)::integer FROM actions u JOIN sessions us ON us.id = u.session_id
              WHERE us.project_id = s.project_id AND u.action_type = 'run-test' AND u.session_id <> s.id AND u.value LIKE '%"' || s.id::text || '"%') END AS helper_used_by,
            (SELECT COUNT(*)::integer FROM actions a WHERE a.session_id = s.id) AS action_count,
            lr.id AS last_run_id, lr.status AS last_run_status, lr.at AS last_run_at,
            -- how many of that run's steps were checks (lib/runCounts.js): 0 is a run that could not have failed on a wrong page
            (SELECT COUNT(*)::integer FROM run_results rr WHERE rr.run_id = lr.id AND ${LAST_RUN_IS_CHECK}) AS last_run_check_count,
            dr.identifier AS dataset_row_identifier,
            e.name AS default_environment_name,
            BOOL_OR(CASE WHEN sl_parent.operation = 'split' THEN true END) AS is_split_child,
            BOOL_OR(CASE WHEN sl_parent.operation = 'merge' THEN true END) AS is_merge_child,
            BOOL_OR(CASE WHEN sl_child.operation = 'split' THEN true END) AS has_split_children,
            BOOL_OR(CASE WHEN sl_child.operation = 'merge' THEN true END) AS has_merge_children
     FROM sessions s
     LEFT JOIN dataset_rows dr ON dr.id = s.dataset_row_id
     LEFT JOIN environments e ON e.id = s.default_environment_id
     LEFT JOIN session_lineage sl_parent ON sl_parent.child_session_id = s.id
     LEFT JOIN session_lineage_parents slp ON slp.parent_session_id = s.id
     LEFT JOIN session_lineage sl_child ON sl_child.id = slp.lineage_id
     LEFT JOIN LATERAL (
       SELECT r.id, r.status, COALESCE(r.completed_at, r.started_at) AS at
       FROM runs r
       WHERE r.session_id = s.id AND r.status IN ('completed', 'failed')
       ORDER BY r.completed_at DESC NULLS LAST, r.started_at DESC NULLS LAST
       LIMIT 1
     ) lr ON true
     WHERE s.project_id = $1
     GROUP BY s.id, dr.identifier, e.name, lr.id, lr.status, lr.at
     ORDER BY s.created_at DESC`,
    [projectId]
  );
  return result.rows.map(toSessionListRow);
}

/**
 * Pure: one row of the tests list as the API returns it. `last_run` is the latest run that
 * finished (status 'completed' = passed, or 'failed'), or null when the test never ran to
 * an end; the flat last_run_* columns of the query do not leave the service.
 */
export function toSessionListRow(r) {
  const { last_run_id, last_run_status, last_run_at, last_run_check_count, ...row } = r;
  return {
    ...row,
    tags: row.tags || [],
    // `check_count` (added 2026-12-07): how many of that run's steps were checks, as the lists of runs say it.
    last_run: last_run_id ? { id: last_run_id, status: last_run_status, at: last_run_at || null, ...(Number.isInteger(last_run_check_count) ? { check_count: last_run_check_count } : {}) } : null,
    lineage: {
      isSplitChild: !!r.is_split_child,
      isMergeChild: !!r.is_merge_child,
      hasSplitChildren: !!r.has_split_children,
      hasMergeChildren: !!r.has_merge_children,
    },
  };
}

export async function getSessionById(id) {
  const result = await query(
    `SELECT s.id, s.project_id, s.title, s.status, s.created_at, s.completed_at,
            s.tags, s.meta, s.default_environment_id, s.ai_analysis, s.viewport, s.created_by, s.retries, s.fail_when, s.code_import_id, s.code, s.default_dataset_id, s.is_helper, s.design_compare,
            COUNT(a.id)::integer as action_count
     FROM sessions s
     LEFT JOIN actions a ON a.session_id = s.id
     WHERE s.id = $1
     GROUP BY s.id`,
    [id]
  );
  return result.rows[0] || null;
}

// `failWhen`: a change of "Fail a step when the page…" (lib/failWhen.js failWhenChange): the keys it
// names are ticked or unticked, the others stay as they are; `{ all: false }` unticks all three.
// `designCompare`: "What this test compares" for its design checks: the things ticked
// (lib/figma.js cleanThings), null for the standard set.
export async function patchSession(id, { tags, meta, default_environment_id, ai_analysis, retries, title, failWhen, helper, designCompare }) {
  const updates = [];
  const params = [id];
  if (failWhen?.all === false) updates.push('fail_when = NULL');
  else if (failWhen && (failWhen.on?.length || failWhen.off?.length)) {
    params.push(failWhen.off || [], JSON.stringify(Object.fromEntries((failWhen.on || []).map(k => [k, true]))));
    updates.push(`fail_when = NULLIF((COALESCE(fail_when, '{}'::jsonb) - $${params.length - 1}::text[]) || $${params.length}::jsonb, '{}'::jsonb)`);
  }
  if (tags !== undefined) { params.push(tags); updates.push(`tags = $${params.length}`); }
  if (meta !== undefined) { params.push(JSON.stringify(meta)); updates.push(`meta = $${params.length}`); }
  if (default_environment_id !== undefined) {
    params.push(default_environment_id);
    updates.push(`default_environment_id = $${params.length}`);
  }
  // AI analysis of this test's runs: 'on', 'off', or null to follow the workspace.
  if (ai_analysis !== undefined) { params.push(ai_analysis); updates.push(`ai_analysis = $${params.length}`); }
  // How many more times a failed run of this test is tried (lib/runRetry.js).
  if (retries !== undefined) { params.push(retries); updates.push(`retries = $${params.length}`); }
  if (title !== undefined) { params.push(title); updates.push(`title = $${params.length}`); }
  // A helper test: reused at the start of other tests, listed apart (migration 003).
  if (helper !== undefined) { params.push(helper === true); updates.push(`is_helper = $${params.length}`); }
  if (designCompare !== undefined) { params.push(designCompare ? JSON.stringify(designCompare) : null); updates.push(`design_compare = $${params.length}::jsonb`); }
  if (updates.length === 0) throw Object.assign(new Error('Nothing to update'), { status: 400 });
  const result = await query(
    `UPDATE sessions SET ${updates.join(', ')} WHERE id = $1
     RETURNING id, title, tags, meta, default_environment_id, ai_analysis, retries, fail_when, is_helper, design_compare`,
    params
  );
  return result.rows[0] || null;
}

// "Fail a step when the page…" and the other tests of the test's project: the first time a box is
// ticked in a project, the test page offers it once for all of them (a copy, not a default of the
// project). How many other tests the project has, and how many of them have each box ticked.
export async function failWhenOfProject(sessionId) {
  const { rows: [row] } = await query(
    `SELECT COUNT(o.id)::int AS others,
            COUNT(o.id) FILTER (WHERE o.fail_when->>'errorPage' = 'true')::int AS "errorPage",
            COUNT(o.id) FILTER (WHERE o.fail_when->>'scriptError' = 'true')::int AS "scriptError",
            COUNT(o.id) FILTER (WHERE o.fail_when->>'question' = 'true')::int AS question
       FROM sessions s LEFT JOIN sessions o ON o.project_id = s.project_id AND o.id <> s.id
      WHERE s.id = $1 GROUP BY s.id`, [sessionId]);
  if (!row) return null;
  return { others: row.others, ticked: { errorPage: row.errorPage, scriptError: row.scriptError, question: row.question } };
}
/** Ticks one box (a key of lib/failWhen.js) on every test of the test's project, this one too: the number of tests, or null. */
export async function tickFailWhenForProject(sessionId, key) {
  const { rows: [own] } = await query('SELECT project_id FROM sessions WHERE id = $1', [sessionId]);
  if (!own) return null;
  const { rowCount } = await query(
    `UPDATE sessions SET fail_when = COALESCE(fail_when, '{}'::jsonb) || jsonb_build_object($2::text, true) WHERE project_id = $1`, [own.project_id, key]);
  return rowCount;
}

// Pure: splits a flush into what must be inserted and what the session already has.
// `known` maps clientId → stored row. An action without a clientId is always new (older
// extensions, the agent); one whose clientId is stored, or repeated earlier in the same
// request, is a re-send and must not become a second step.
export function planActionInsert(actions, known = new Map()) {
  const fresh = [];
  const seen = new Set();
  const stamped = actions.map((a, i) => ({ ...a, arrivalIndex: a.arrivalIndex ?? i, clientId: a.clientId ? String(a.clientId).slice(0, 64) : null }));
  for (const a of stamped) {
    if (a.clientId && (known.has(a.clientId) || seen.has(a.clientId))) continue;
    if (a.clientId) seen.add(a.clientId);
    fresh.push(a);
  }
  return { stamped, fresh: orderActions(fresh) };
}

// Idempotent on (session_id, client_id). Returns one entry per action of the request, in
// request order: { id, sequence, action_type, arrivalIndex, clientId, existed } where
// `existed` marks a re-send answered with the stored row. The session row is locked for
// the duration so two flushes (or a flush and /complete) cannot interleave their sequence
// numbers or both insert the same clientId.
// `actorUserId`: the signed-in person sending the steps (null for a key); see keepRecorder.
export async function addActions(sessionId, actions, { actorUserId = null } = {}) {
  if (!actions || actions.length === 0) return [];

  return withTransaction(async (client) => {
    const { rows: [session] } = await client.query('SELECT id, status FROM sessions WHERE id = $1 FOR UPDATE', [sessionId]);
    if (!session) throw Object.assign(new Error('Session not found'), { status: 404 });

    const clientIds = [...new Set(actions.map(a => a.clientId).filter(Boolean).map(c => String(c).slice(0, 64)))];
    const known = new Map();
    if (clientIds.length > 0) {
      const { rows } = await client.query(
        'SELECT id, sequence, action_type, client_id FROM actions WHERE session_id = $1 AND client_id = ANY($2::text[])',
        [sessionId, clientIds]
      );
      for (const r of rows) known.set(r.client_id, r);
    }
    const { stamped, fresh } = planActionInsert(actions, known);
    // A typed secret arrives next to its step (`secretValue`) and never becomes the step's
    // value: the session keeps it encrypted and the step a {{NAME}} placeholder. Steps that
    // were already stored (a retried batch) are skipped; every other action loses the field.
    const taken = await sessionSecrets.takeSecretsFromActions(sessionId, fresh, client);
    if (taken > 0) await sessionSecrets.keepRecorder(sessionId, actorUserId, client);
    for (const a of actions) if (a && 'secretValue' in a) delete a.secretValue;

    const insertedByKey = new Map(); // the action object itself → stored row
    if (fresh.length > 0) {
      const maxSeqResult = await client.query('SELECT COALESCE(MAX(sequence), 0) as max_seq FROM actions WHERE session_id = $1', [sessionId]);
      let nextSeq = maxSeqResult.rows[0].max_seq;

      const values = [];
      const params = [];
      let p = 1;
      for (const action of fresh) {
        nextSeq++;
        const locators = action.locatorValues || [];
        // A step recorded inside an iframe says where (`frameChain`, see lib/frameChain.js).
        const frameChain = sanitizeFrameChain(action.frameChain);
        const clickPoint = sanitizeClickPoint(action.clickPoint);
        const byKind = sanitizeByKind(action.byKind);
        values.push(`(${Array.from({ length: 23 }, () => `$${p++}`).join(', ')})`);
        params.push(
          sessionId,
          nextSeq,
          action.actionType,
          action.url || null,
          action.locatorType || null,
          locators[0] || null,
          locators[1] || null,
          locators[2] || null,
          locators[3] || null,
          locators[4] || null,
          locators[5] || null,
          locators[6] || null,
          action.inputType || null,
          action.value || null,
          byKind ? JSON.stringify(byKind) : null,
          action.capturedAt ?? null,
          action.arrivalIndex ?? null,
          action.visualCheckData ? JSON.stringify(withoutStepToken(action.visualCheckData)) : null,
          action.clientId,
          frameChain ? JSON.stringify(frameChain) : null,
          clickPoint ? JSON.stringify(clickPoint) : null,
          typedFill(action),
          typedOverFill(action)
        );
      }
      const result = await client.query(
        `INSERT INTO actions (session_id, sequence, action_type, url, locator_type,
           locator_value_1, locator_value_2, locator_value_3, locator_value_4,
           locator_value_5, locator_value_6, locator_value_7, input_type, value, by_kind,
           captured_at, arrival_index, visual_check_data, client_id, frame_chain, click_point, typed, typed_over)
         VALUES ${values.join(', ')}
         RETURNING id, sequence, action_type, created_at`,
        params
      );
      // Rows come back in insert order (= `fresh`).
      fresh.forEach((a, i) => insertedByKey.set(a, result.rows[i]));

      // A recorder flush that lands after /complete (a retry, a slow network) used to be
      // appended as-is, unfiltered and at the end. It gets the same finalisation instead, so
      // each late step goes where its capture time puts it. Steps without a capture time are
      // not recordings (a design or spacing check added from the dashboard): those are
      // appended as before and the session is left exactly as the user has it.
      if (session.status === 'completed' && fresh.some(a => a.capturedAt != null)) {
        await finalizeLateActions(client, sessionId, result.rows.map(r => r.id));
        const { rows: now } = await client.query('SELECT id, sequence FROM actions WHERE id = ANY($1::uuid[])', [result.rows.map(r => r.id)]);
        const seqById = new Map(now.map(r => [r.id, r.sequence]));
        // A late step the filter removed (a redundant click) keeps its id with no sequence.
        for (const row of result.rows) row.sequence = seqById.get(row.id) ?? null;
      }
    }

    // arrivalIndex / clientId let the caller tie each id back to the action it sent.
    const firstByClientId = new Map();
    for (const a of fresh) if (a.clientId) firstByClientId.set(a.clientId, insertedByKey.get(a));
    return stamped.map((a) => {
      const own = insertedByKey.get(a);
      const row = own || (a.clientId ? (known.get(a.clientId) || firstByClientId.get(a.clientId)) : null);
      return { id: row?.id ?? null, sequence: row?.sequence ?? null, action_type: row?.action_type ?? a.actionType, arrivalIndex: a.arrivalIndex ?? null, clientId: a.clientId, existed: !own };
    });
  });
}

export async function getActionsBySession(sessionId) {
  const result = await query(
    `SELECT id, session_id, sequence, action_type, url, by_kind, first_selector_only, locator_type,
            locator_value_1, locator_value_2, locator_value_3, locator_value_4,
            locator_value_5, locator_value_6, locator_value_7,
            input_type, value, visual_check_data, warn_only, only_if_shown, typed, typed_over, turned_off, extra_headers, frame_chain, click_point, code, known_fault, created_at, captured_at
     FROM actions
     WHERE session_id = $1
     ORDER BY sequence ASC`,
    [sessionId]
  );
  // A design check once kept a Figma token in its own data. Migration 088 removed those;
  // this is the second line, so no answer and no job can carry one.
  return withRecordedWaits(stepsWithoutTokens(result.rows));
}

// With everything its runs left: runs that are still going are stopped, and their files removed.
export async function deleteSession(id, { by = null } = {}) {
  const removed = await import('./removedRunsService.js');
  await removed.stopOpenRuns('s.id = $1', id, by);
  const gone = await retryDeadlock(() => withTransaction(async (client) => {
    await removed.rememberRuns(client, 's.id = $1', id);
    return (await client.query('DELETE FROM sessions WHERE id = $1 RETURNING id', [id])).rows[0] || null;
  }));
  if (gone) removed.cleanRemovedRuns().catch(err => console.error('[removed runs]', err.message));
  return gone;
}

// After any renumbering, network checks must point at the final number of the step
// before them (see networkAnchors.js). Reorder, copy, split and merge do their own
// rewrites; delete and insert use this. `oldToNew` (step number before → after) lets a
// pinned trigger step follow its step instead of pointing at whatever took its number.
async function reanchorSession(client, sessionId, oldToNew = null) {
  const { rows } = await client.query(
    'SELECT id, sequence, action_type, value FROM actions WHERE session_id = $1 ORDER BY sequence ASC',
    [sessionId]
  );
  for (const u of rewriteNetworkAnchors(rows, { oldToNew })) {
    await client.query('UPDATE actions SET value = $2 WHERE id = $1', [u.id, u.value]);
  }
}

/** Pure: step number before → after when the step at `deletedSequence` is removed. */
export function renumberAfterDelete(sequences, deletedSequence) {
  const map = new Map();
  for (const seq of sequences) if (seq !== deletedSequence) map.set(seq, seq > deletedSequence ? seq - 1 : seq);
  return map;
}

/** Pure: step number before → after when a step is inserted at `insertAt`. */
export function renumberAfterInsert(sequences, insertAt) {
  return new Map(sequences.map(seq => [seq, seq >= insertAt ? seq + 1 : seq]));
}

export async function deleteAction(actionId) {
  return withTransaction(async (client) => {
    const { rows: [found] } = await client.query('SELECT session_id FROM actions WHERE id = $1', [actionId]);
    if (!found) return null;
    // One change of a test's steps at a time (reorderService.js): the step's number is read once
    // this one has its turn, so a move that ended a moment ago is counted.
    await client.query('SELECT id FROM sessions WHERE id = $1 FOR UPDATE', [found.session_id]);
    const { rows: [action] } = await client.query(
      'SELECT session_id, sequence FROM actions WHERE id = $1',
      [actionId]
    );
    if (!action) return null;
    const { rows: before } = await client.query('SELECT sequence FROM actions WHERE session_id = $1', [action.session_id]);
    const { rows: [deleted] } = await client.query(
      'DELETE FROM actions WHERE id = $1 RETURNING id',
      [actionId]
    );
    await client.query(
      'UPDATE actions SET sequence = sequence - 1 WHERE session_id = $1 AND sequence > $2',
      [action.session_id, action.sequence]
    );
    await reanchorSession(client, action.session_id, renumberAfterDelete(before.map(r => r.sequence), action.sequence));
    return deleted || null;
  });
}

// How a step's change sets `typed` and `typed_over` (pure; adds to `sets` and `params`, gives the
// next parameter number). A fill entered key by key (migration 102): only a fill can be, the flag
// of any other step stays false. Typed over what the field holds instead of emptied first
// (migration 130): only on a fill typed key by key, after this change as well, so "Enter the text
// in one go" takes the mark away too. (The right-hand sides read the row as it was.)
export function typedSets(fields, sets, params, idx) {
  let typedNow = 'typed';
  if (fields.typed !== undefined) { typedNow = `(action_type = 'fill' AND $${idx}::boolean)`; sets.push(`typed = ${typedNow}`); idx++; params.push(!!fields.typed); }
  const typedOver = fields.typed_over !== undefined ? fields.typed_over : fields.typedOver;
  if (typedOver !== undefined) { sets.push(`typed_over = (action_type = 'fill' AND ${typedNow} AND $${idx++}::boolean)`); params.push(typedOver === true); }
  else if (fields.typed !== undefined) sets.push(`typed_over = (typed_over AND ${typedNow})`);
  return idx;
}

// A step brought over from code says that it types over what the field holds in the code's own
// words (`code.how.existing`, lib/codeImport/compile.js), and every engine obeys them like the mark
// (runner actionHandlers.js handleFill). So what takes the mark away takes the word away too: "Empty
// the field before typing" (typed_over false) and "Enter the text in one go" (typed false). Without
// this the test page's switch changed nothing on such a step: it went on typing over the field.
export function dropsTypingOver(fields) {
  const typedOver = fields?.typed_over !== undefined ? fields.typed_over : fields?.typedOver;
  return (typedOver !== undefined && typedOver !== true) || (fields?.typed !== undefined && !fields.typed);
}
// `code` (an SQL expression of a step's code) without that word, and without a `how` it leaves empty.
// What says nothing of the kind, a recorded step's null included, stays as it is.
export const withoutTypingOver = (code) => `(SELECT CASE WHEN c #>> '{how,existing}' IS DISTINCT FROM 'typedOver' THEN c WHEN c -> 'how' = '{"existing":"typedOver"}'::jsonb THEN c - 'how' ELSE c #- '{how,existing}' END FROM (SELECT (${code})::jsonb AS c) AS said)`;

export async function updateAction(actionId, fields) {
  const sets = [];
  const params = [actionId];
  let idx = 2;

  if (fields.locator_value_1 !== undefined) {
    sets.push(`locator_value_1 = $${idx++}`); params.push(fields.locator_value_1 || null);
    // Pointed at something else: of what kind the old one was says nothing now. A step about one item only stays so.
    if ((fields.only_this_one ?? fields.onlyThisOne) === undefined) sets.push(`by_kind = CASE WHEN locator_value_1 IS DISTINCT FROM $${idx - 1} AND by_kind->'only' IS NULL THEN NULL ELSE by_kind END`);
    sets.push(`locator_edited_independently = CASE WHEN source_action_id IS NOT NULL
                 THEN true ELSE locator_edited_independently END`);
    // A step that came from code, told by a person where its element is: from now on it is
    // found there, and no longer by the code's own locator.
    if (fields.locator_value_1) sets.push(`code = CASE WHEN code ? 'locator' THEN (code - 'always') || '{"learned":["edited"]}'::jsonb ELSE code END`);
  }
  // The other ways the step finds its element (the test page's "Technical details"); empty takes one away.
  for (const n of [2, 3, 4, 5, 6, 7]) {
    const given = fields[`locator_value_${n}`];
    if (given === undefined || fields.which !== undefined) continue;
    if (given !== null && typeof given !== 'string') throw Object.assign(new Error('A locator is a text'), { code: 'BAD_INPUT' });
    sets.push(`locator_value_${n} = $${idx++}`); params.push(given && given.trim() ? given : null);
    if (!sets.some(x => x.startsWith('locator_edited_independently'))) sets.push('locator_edited_independently = CASE WHEN source_action_id IS NOT NULL THEN true ELSE locator_edited_independently END');
  }
  // Which one, when the code's locator finds several (a step that came from code).
  if (fields.which !== undefined && fields.locator_value_1 === undefined) {
    const { rows: [was] } = await query('SELECT code FROM actions WHERE id = $1', [actionId]);
    const now = was && withWhich(was.code, fields.which);
    if (!now) throw Object.assign(new Error('Which one can be chosen for a step that came from code and names an element: the 1st to the 100th, or the last'), { code: 'BAD_INPUT' });
    sets.push(`code = $${idx++}`); params.push(JSON.stringify(now.code));
    sets.push(`locator_value_1 = $${idx++}`); params.push(now.own);
    sets.push(`locator_type = $${idx++}`); params.push(now.own ? kindOfSelector(now.own) : null);
    sets.push(...[2, 3, 4, 5, 6, 7].map(n => `locator_value_${n} = NULL`), 'frame_chain = NULL');
  }
  if (fields.value !== undefined) { sets.push(`value = $${idx++}`); params.push(fields.value || null); }
  if (fields.url !== undefined) { sets.push(`url = $${idx++}`); params.push(fields.url || null); }
  if (fields.visual_check_data !== undefined) { sets.push(`visual_check_data = $${idx++}`); params.push(fields.visual_check_data ? JSON.stringify(withoutStepToken(fields.visual_check_data)) : null); }
  if (fields.input_type !== undefined) { sets.push(`input_type = $${idx++}`); params.push(fields.input_type || null); }
  if (fields.warn_only !== undefined) { sets.push(`warn_only = $${idx++}`); params.push(!!fields.warn_only); }
  // Run the step only when its element shows up (runner: skipped, not failed, otherwise).
  const onlyIfShown = fields.only_if_shown !== undefined ? fields.only_if_shown : fields.onlyIfShown;
  if (onlyIfShown !== undefined) { sets.push(`only_if_shown = $${idx++}`); params.push(!!onlyIfShown); }
  // "Use only selector 1" (lib/firstSelectorOnly.js).
  const firstOnly = fields.first_selector_only !== undefined ? fields.first_selector_only : fields.firstSelectorOnly;
  if (firstOnly !== undefined) { sets.push(`first_selector_only = $${idx++}`); params.push(firstOnly === true); }
  // "Turn this step off": a run leaves the step out (runner engine/turnedOff.js). Never a block's own
  // step (the steps inside hang on it): each step inside is turned off by itself.
  const turnedOff = fields.turned_off !== undefined ? fields.turned_off : fields.turnedOff;
  if (turnedOff !== undefined) { sets.push(`turned_off = (action_type NOT IN ('block-start', 'block-end') AND $${idx++}::boolean)`); params.push(turnedOff === true); }
  idx = typedSets(fields, sets, params, idx);
  // The code's own word for typing over goes with the mark (dropsTypingOver), on top of whatever
  // else this change makes of the step's code (its element chosen by a person, which one of several).
  if (dropsTypingOver(fields)) {
    const at = sets.findIndex(s => s.startsWith('code = '));
    const code = `code = ${withoutTypingOver(at < 0 ? 'code' : sets[at].slice('code = '.length))}`;
    if (at < 0) sets.push(code); else sets[at] = code;
  }
  if (fields.extra_headers !== undefined) { sets.push(`extra_headers = $${idx++}`); params.push(fields.extra_headers ? JSON.stringify(fields.extra_headers) : null); }
  // A known fault (lib/expectedFailure.js): a person's words, or null to take it off this step.
  if (fields.known_fault !== undefined) {
    const mark = fields.known_fault === null ? null : ownMark(fields.known_fault);
    if (fields.known_fault !== null && !mark) throw Object.assign(new Error(ownMarkProblem(fields.known_fault) || 'Say what the known issue is.'), { code: 'BAD_INPUT' });
    sets.push(`known_fault = $${idx++}`); params.push(mark ? JSON.stringify(mark) : null);
  }

  // Only the one that was recorded, or any of its kind when the page shows others (lib/byKind.js).
  const onlyThis = fields.only_this_one !== undefined ? fields.only_this_one : fields.onlyThisOne;
  if (onlyThis !== undefined) { sets.push(`by_kind = CASE WHEN $${idx++}::boolean THEN by_kind || '{"only":true}'::jsonb ELSE by_kind - 'only' END`); params.push(onlyThis === true); }

  if (sets.length === 0) return null;

  const result = await query(
    `UPDATE actions SET ${sets.join(', ')} WHERE id = $1
     RETURNING id, session_id, sequence, action_type, url, by_kind, first_selector_only, locator_type,
       locator_value_1, locator_value_2, locator_value_3, locator_value_4, locator_value_5, locator_value_6, locator_value_7,
       input_type, value, visual_check_data, warn_only, only_if_shown, typed, typed_over, turned_off, extra_headers, frame_chain, code, known_fault`,
    params
  );
  const row = result.rows[0] || null;
  // A step about the browser saved by a person: a storage step before the first page is stored for
  // that page; after one, or of another kind now, it is not (lib/firstPage.js).
  if (row && fields.value !== undefined && row.action_type === 'browser') {
    const now = await placeEarly({ query }, row.session_id, [row.id]);
    if (now.has(row.id)) row.value = now.get(row.id);
  }
  return row;
}

/**
 * "This is fixed: remove the known fault" on a step: from that step, or (`all`) from every step of its
 * test that carries the same fault (a test from code has it on each of its steps). → the ids it was
 * taken from ([] when the step has none), or null when there is no such step.
 */
export async function removeKnownFault(actionId, { all = false } = {}) {
  const { rows: [step] } = await query('SELECT session_id, known_fault FROM actions WHERE id = $1', [actionId]);
  if (!step) return null;
  if (!step.known_fault) return [];
  const { rows } = all
    ? await query(`UPDATE actions SET known_fault = NULL WHERE session_id = $1 AND known_fault->>'why' = $2 RETURNING id`, [step.session_id, String(step.known_fault.why ?? '')])
    : await query('UPDATE actions SET known_fault = NULL WHERE id = $1 RETURNING id', [actionId]);
  return rows.map(r => r.id);
}

/**
 * "Leave this part out of the scan" (a run's finding, APP-SIDE.md feature 15): the step as it is now
 * leaves out one more part (lib/partsLeftOut.js). Read and written in one transaction, so two parts
 * left out at once both stay. null when there is no such step; BAD_INPUT, in words, for a step that
 * is not an accessibility scan or a part that cannot be left out.
 */
export async function leaveOutOfScan(actionId, { selector, name } = {}) {
  return withTransaction(async (client) => {
    const { rows: [a] } = await client.query('SELECT action_type, value FROM actions WHERE id = $1 FOR UPDATE', [actionId]);
    if (!a) return null;
    if (a.action_type !== 'assert-accessible') throw Object.assign(new Error('Only an accessibility check leaves parts out of its scan.'), { code: 'BAD_INPUT' });
    const value = withPartLeftOut(a.value, selector, name);
    const { rows: [updated] } = await client.query(
      `UPDATE actions SET value = $2 WHERE id = $1
       RETURNING id, session_id, sequence, action_type, url, locator_type,
         locator_value_1, input_type, value, visual_check_data, warn_only, only_if_shown, typed, typed_over, turned_off, extra_headers, frame_chain, code, known_fault`, [actionId, value]);
    return updated;
  });
}

/**
 * A "Remember a value" step saved from the test page: when its name changes, the later steps of the test that use it
 * follow (lib/renameKept.js), all of it or nothing. The test's row is taken first, as every change of several steps
 * does. → { action, alsoChanged: [ids] }, or null when there is no such step.
 */
export async function saveRemembered(actionId, value) {
  return withTransaction(async (client) => {
    const { rows: [at] } = await client.query('SELECT session_id FROM actions WHERE id = $1', [actionId]);
    if (!at) return null;
    await client.query('SELECT 1 FROM sessions WHERE id = $1 FOR UPDATE', [at.session_id]);
    const { rows } = await client.query('SELECT id, sequence, action_type, value, url, extra_headers FROM actions WHERE session_id = $1 ORDER BY sequence', [at.session_id]);
    const step = rows.find(r => r.id === actionId);
    if (!step) return null;
    if (step.action_type !== 'remember') throw Object.assign(new Error('Only a step that remembers a value has a name to change.'), { code: 'BAD_INPUT' });
    const changes = renameUses(step.value, value, rows.filter(r => r.sequence > step.sequence), rows.filter(r => r !== step && r.action_type === 'remember').map(r => r.value));
    for (const c of changes) {
      await client.query('UPDATE actions SET value = COALESCE($2, value), url = COALESCE($3, url), extra_headers = COALESCE($4::jsonb, extra_headers) WHERE id = $1',
        [c.id, c.value ?? null, c.url ?? null, c.extra_headers ? JSON.stringify(c.extra_headers) : null]);
    }
    const { rows: [action] } = await client.query('UPDATE actions SET value = $2 WHERE id = $1 RETURNING id, session_id, sequence, action_type, value', [actionId, value]);
    return { action, alsoChanged: changes.map(c => c.id) };
  });
}

/** Pure: given DB rows, produce the final ordered+filtered list with contiguous sequence. */
export function computeFinalOrder(rows) {
  const ordered = filterActions(orderActions(rows)).map((r, i) => ({ ...r, sequence: i + 1 }));
  return { ordered, keptIds: ordered.map(r => r.id) };
}

/** Pure: a completed session's steps (`existing`, in their final order) plus steps that
 *  arrived afterwards. The existing order is kept as it is (it may have been edited in the
 *  dashboard since, and re-sorting by capture time would undo that); each late step goes
 *  after the last existing step captured at or before it, or to the end when capture times
 *  cannot place it. Then the usual filter and renumbering. For a session nobody edited this
 *  equals finalising everything together. */
export function computeLateOrder(existing, late) {
  const merged = [...existing];
  const time = (r) => (r.capturedAt == null ? null : Number(r.capturedAt));
  for (const row of orderActions(late)) {
    const t = time(row);
    let at = -1;
    if (t != null) {
      for (let i = 0; i < merged.length; i++) {
        const ti = time(merged[i]);
        if (ti == null) continue;
        // Same ordering rules as orderActions for a tie (steps, then what they led to, then checks).
        if (ti < t || (ti === t && orderActions([merged[i], row])[0] === merged[i])) at = i;
      }
    }
    const placeable = t != null && merged.some(r => time(r) != null);
    merged.splice(placeable ? at + 1 : merged.length, 0, row);
  }
  const ordered = filterActions(merged).map((r, i) => ({ ...r, sequence: i + 1 }));
  return { ordered, keptIds: ordered.map(r => r.id) };
}

// (captured_at, arrival_index) decide the order; rows are read in a fixed order as well
// (provisional sequence = insertion order, then id) so that whatever those two leave tied,
// including rows from extensions whose arrivalIndex restarted with every batch, comes out
// the same on every run instead of in whatever order the table scan returned.
const FINAL_ORDER_SELECT = `SELECT id, sequence, captured_at AS "capturedAt", arrival_index AS "arrivalIndex",
            action_type, url,
            locator_value_1, locator_value_2, locator_value_3, locator_value_4,
            locator_value_5, locator_value_6, locator_value_7,
            value, frame_chain
     FROM actions WHERE session_id = $1
     ORDER BY sequence ASC, id ASC`;

async function applyFinalOrder(client, rows, ordered, anchorUpdates) {
  const keptSet = new Set(ordered.map(r => r.id));
  const dropped = rows.filter(r => !keptSet.has(r.id)).map(r => r.id);
  if (dropped.length > 0) {
    await client.query(`DELETE FROM actions WHERE id = ANY($1::uuid[])`, [dropped]);
  }
  for (const row of ordered) {
    await client.query(`UPDATE actions SET sequence = $2 WHERE id = $1`, [row.id, row.sequence]);
  }
  for (const u of anchorUpdates) {
    await client.query(`UPDATE actions SET value = $2 WHERE id = $1`, [u.id, u.value]);
  }
}

async function finalizeWithClient(client, sessionId) {
  const { rows } = await client.query(FINAL_ORDER_SELECT, [sessionId]);
  if (rows.length === 0) return;
  const { ordered } = computeFinalOrder(rows);
  // Network checks reference a step number inside their spec; those numbers are only
  // final now, so rewrite them against the renumbered order (see networkAnchors.js).
  await applyFinalOrder(client, rows, ordered, rewriteNetworkAnchors(ordered));
}

// Steps that reached an already completed session: merge them in by capture time, filter,
// renumber, and re-anchor (pinned trigger steps follow their step through the renumbering).
async function finalizeLateActions(client, sessionId, lateIds) {
  const { rows } = await client.query(FINAL_ORDER_SELECT, [sessionId]);
  const lateSet = new Set(lateIds);
  const existing = rows.filter(r => !lateSet.has(r.id));
  const { ordered } = computeLateOrder(existing, rows.filter(r => lateSet.has(r.id)));
  const newSeqById = new Map(ordered.map(r => [r.id, r.sequence]));
  const oldToNew = new Map(existing.filter(r => newSeqById.has(r.id)).map(r => [r.sequence, newSeqById.get(r.id)]));
  await applyFinalOrder(client, rows, ordered, rewriteNetworkAnchors(ordered, { oldToNew }));
}

/** Reads a session's actions, computes final order, renumbers, and deletes filtered-out rows.
 *  Runs entirely inside a transaction — a partial failure rolls back rather than corrupting sequence. */
export async function finalizeSessionOrder(sessionId) {
  await withTransaction((client) => finalizeWithClient(client, sessionId));
}

export async function completeSession(id) {
  // One transaction holding the session row: a flush arriving at the same moment either
  // lands before (and is finalised here) or sees the session completed (and is merged in
  // as a late arrival). It can no longer slip in between unfiltered.
  const completed = await withTransaction(async (client) => {
    const { rows: [session] } = await client.query('SELECT id, status FROM sessions WHERE id = $1 FOR UPDATE', [id]);
    if (!session) return null;
    if (session.status === 'completed') return { already: true };
    await finalizeWithClient(client, id);
    const result = await client.query(
      `UPDATE sessions SET status = 'completed', completed_at = NOW()
       WHERE id = $1
       RETURNING id, project_id, title, status, created_at, completed_at`,
      [id]
    );
    return result.rows[0] || null;
  });
  if (completed?.already) return getSessionById(id);
  return completed;
}

const ACTION_TYPE_RE = /^[a-z][a-z0-9-]{0,63}$/;
const text = (v, max) => (v == null || v === '' ? null : String(v).slice(0, max));

// Pure: one step added from the dashboard (a pasted step, a step chosen from another
// recording, a step the recorder adds while recording into a test) cleaned the way a
// recorded action is: frame chain and click point rebuilt, no Figma token, never a secret
// value (`secretValue` is dropped: a pasted step keeps its {{NAME}} placeholder), at most
// 7 locators. Throws BAD_INPUT for an action without a valid actionType.
export function sanitizeInsertedAction(action) {
  if (!action || typeof action !== 'object' || Array.isArray(action)) throw Object.assign(new Error('action must be an object'), { code: 'BAD_INPUT' });
  const actionType = typeof action.actionType === 'string' ? action.actionType.trim() : '';
  if (!ACTION_TYPE_RE.test(actionType)) throw Object.assign(new Error('action.actionType is required'), { code: 'BAD_INPUT' });
  const locators = (Array.isArray(action.locatorValues) ? action.locatorValues : [])
    .filter(v => typeof v === 'string' && v.trim()).slice(0, 7).map(v => v.slice(0, 4000));
  const value = action.value == null ? null : (typeof action.value === 'object' ? JSON.stringify(action.value) : String(action.value));
  const vcd = action.visualCheckData && typeof action.visualCheckData === 'object' ? withoutStepToken(action.visualCheckData) : null;
  return {
    actionType,
    url: text(action.url, 4000),
    locatorType: text(action.locatorType, 64),
    locatorValues: locators,
    inputType: text(action.inputType, 64),
    value: value === '' ? null : value?.slice(0, 200000) ?? null,
    visualCheckData: vcd,
    frameChain: sanitizeFrameChain(action.frameChain),
    clickPoint: sanitizeClickPoint(action.clickPoint),
    byKind: sanitizeByKind(action.byKind),
    warnOnly: action.warnOnly === true || action.warn_only === true,
    onlyIfShown: action.onlyIfShown === true || action.only_if_shown === true,
    firstSelectorOnly: action.firstSelectorOnly === true || action.first_selector_only === true,
    typed: typedFill({ ...action, actionType }),
    typedOver: typedOverFill({ ...action, actionType }),
    code: sanitizeCode(action.code),
    // The recorder's idempotency key ("record into" mode) and when the step was captured.
    clientId: action.clientId ? String(action.clientId).slice(0, 64) : null,
    capturedAt: Number.isFinite(Number(action.capturedAt)) && action.capturedAt != null && action.capturedAt !== '' ? Math.round(Number(action.capturedAt)) : null,
  };
}

export const INSERT_MANY_MAX = 50;

// Several steps placed in order after `afterSequence` (null/0 = at the start), in one
// transaction. `onlyIfShown[i]` (optional) overrides the flag of step i. Returns the
// inserted rows in order.
// `actorUserId`: the person sending the steps (a recorded secret makes them its keeper,
// as in addActions). A step whose clientId is already stored in the test (the recorder
// re-sending in "record into" mode) is not inserted again: its stored row is answered.
export async function insertActions(sessionId, afterSequence, actions, { onlyIfShown = [], actorUserId = null } = {}) {
  if (!Array.isArray(actions) || actions.length === 0) throw Object.assign(new Error('actions must be a non-empty array'), { code: 'BAD_INPUT' });
  if (actions.length > INSERT_MANY_MAX) throw Object.assign(new Error(`At most ${INSERT_MANY_MAX} steps at once`), { code: 'BAD_INPUT' });
  // Checked before anything is written (throws BAD_INPUT).
  actions.forEach(a => sanitizeInsertedAction(a));
  return withTransaction(async (client) => {
    const { rows: [session] } = await client.query('SELECT id FROM sessions WHERE id = $1 FOR UPDATE', [sessionId]);
    if (!session) throw new Error('Session not found');

    // A typed secret (`secretValue`) becomes the session's encrypted secret and the step
    // keeps a {{NAME}} placeholder, exactly as a recorded step (sessionSecrets).
    const copies = actions.map(a => ({ ...a }));
    const taken = await sessionSecrets.takeSecretsFromActions(sessionId, copies, client);
    if (taken > 0) await sessionSecrets.keepRecorder(sessionId, actorUserId, client);
    const clean = copies.map((a, i) => {
      const c = sanitizeInsertedAction(a);
      if (Array.isArray(onlyIfShown) && typeof onlyIfShown[i] === 'boolean') c.onlyIfShown = onlyIfShown[i];
      return c;
    });

    const clientIds = [...new Set(clean.map(c => c.clientId).filter(Boolean))];
    const known = new Map();
    if (clientIds.length) {
      const { rows } = await client.query('SELECT id, client_id FROM actions WHERE session_id = $1 AND client_id = ANY($2::text[])', [sessionId, clientIds]);
      for (const r of rows) known.set(r.client_id, r.id);
    }
    const seen = new Set();
    const fresh = clean.filter(c => {
      if (!c.clientId) return true;
      if (known.has(c.clientId) || seen.has(c.clientId)) return false;
      seen.add(c.clientId);
      return true;
    });

    const { rows: before } = await client.query('SELECT sequence FROM actions WHERE session_id = $1', [sessionId]);
    const maxSeq = before.reduce((m, r) => Math.max(m, Number(r.sequence)), 0);
    const after = Number(afterSequence);
    const insertAt = (afterSequence == null || !Number.isFinite(after) || after <= 0) ? 1 : Math.min(Math.floor(after) + 1, maxSeq + 1);
    const n = fresh.length;
    // A step that stores a value, or opens a page, may put a storage step before or after the
    // test's first page (lib/firstPage.js): the steps as they stand before, to compare with.
    const pageSteps = fresh.some(a => a.actionType === 'browser' || a.actionType === 'navigate') ? await stepsForFirstPage(client, sessionId) : null;

    const insertedIds = [];
    if (n > 0) {
      await client.query(
        'UPDATE actions SET sequence = sequence + $3 WHERE session_id = $1 AND sequence >= $2',
        [sessionId, insertAt, n]
      );
      for (let i = 0; i < n; i++) {
        const a = fresh[i];
        const lv = [...a.locatorValues, null, null, null, null, null, null, null].slice(0, 7);
        const { rows: [row] } = await client.query(
          `INSERT INTO actions (
             session_id, sequence, action_type, url, locator_type,
             locator_value_1, locator_value_2, locator_value_3, locator_value_4,
             locator_value_5, locator_value_6, locator_value_7,
             input_type, value, visual_check_data, frame_chain, click_point, warn_only, only_if_shown,
             by_kind, first_selector_only, client_id, captured_at, arrival_index, typed, code, typed_over
           ) VALUES (
             $1, $2, $3, $4, $5,
             $6, $7, $8, $9, $10, $11, $12,
             $13, $14, $15, $16, $17, $18, $19, $25, $26, $20,
             COALESCE($21::bigint, EXTRACT(EPOCH FROM NOW())::bigint * 1000), 0, $22, $23, $24
           ) RETURNING id`,
          [
            sessionId, insertAt + i, a.actionType, a.url, a.locatorType,
            lv[0], lv[1], lv[2], lv[3], lv[4], lv[5], lv[6],
            a.inputType, a.value,
            a.visualCheckData != null ? JSON.stringify(a.visualCheckData) : null,
            a.frameChain ? JSON.stringify(a.frameChain) : null,
            a.clickPoint ? JSON.stringify(a.clickPoint) : null,
            a.warnOnly, a.onlyIfShown, a.clientId, a.capturedAt, a.typed, a.code ? JSON.stringify(a.code) : null, a.typedOver,
            a.byKind ? JSON.stringify(a.byKind) : null, a.firstSelectorOnly,
          ]
        );
        insertedIds.push(row.id);
      }
      await reanchorSession(client, sessionId, renumberAfterInsertMany(before.map(r => r.sequence), insertAt, n));
      // Added before the first page: stored for that page (or no longer, after a page added before it).
      if (pageSteps) await placeEarly(client, sessionId, insertedIds, { before: pageSteps });
    }
    // In the order sent, a re-sent step answered with its stored row. Read after the
    // re-anchoring, which may have rewritten network checks among them.
    let k = 0;
    const ids = clean.map(c => (c.clientId && known.has(c.clientId) ? known.get(c.clientId) : fresh.includes(c) ? insertedIds[k++] : null));
    const resolved = ids.map((id, i) => id ?? ids[clean.findIndex((c, j) => j < i && c.clientId === clean[i].clientId)]);
    const { rows: now } = await client.query('SELECT * FROM actions WHERE id = ANY($1::uuid[])', [resolved.filter(Boolean)]);
    const byId = new Map(stepsWithoutTokens(now).map(r => [r.id, r]));
    return resolved.map(id => byId.get(id)).filter(Boolean);
  });
}

/** Pure: step number before → after when `count` steps are inserted at `insertAt`. */
export function renumberAfterInsertMany(sequences, insertAt, count) {
  return new Map(sequences.map(seq => [seq, seq >= insertAt ? seq + count : seq]));
}

// One step (POST /sessions/:id/actions/insert); `onlyIfShown` on the action or as option.
export async function insertAction(sessionId, afterSequence, actionData, { onlyIfShown, actorUserId = null } = {}) {
  const rows = await insertActions(sessionId, afterSequence, [actionData], { onlyIfShown: [onlyIfShown], actorUserId });
  return rows[0];
}
