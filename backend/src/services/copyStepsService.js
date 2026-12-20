// replayable/backend/src/services/copyStepsService.js
import { query, withTransaction } from '../db/connection.js';
import { copySecrets } from './sessionSecrets.js';
import { buildReorderPlan } from './reorderService.js';
import { buildActionsInsert } from './actionColumns.js';
import { placeEarly } from './firstPageService.js';

const NETWORK_ASSERTION_TYPES = new Set(['assert-network-request', 'assert-network-not-called']);
const NON_FUNCTIONAL_TYPES = new Set(['visual-check', 'spacing-check']);

// The accepted screenshots of copied steps ("looks the same as last time": table step_looks, one per
// place a step ran) go with a copy made in the SAME project, so the copy compares with the same
// picture and runs the same (review round three, D4). Without them its first run would accept
// whatever it saw. Never across projects (another project may be another team's Figma and pages),
// and not when the workspace's accepted pictures would pass their limit (lookService
// LOOK_ORG_MAX_BYTES): then the copy starts without, as a new step does. `pairs`: [[fromActionId, toActionId]].
const LOOK_ORG_MAX_BYTES = 300 * 1024 * 1024;
export async function copyAcceptedLooks(client, pairs, projectId) {
  if (!pairs.length) return 0;
  const from = pairs.map(p => p[0]), to = pairs.map(p => p[1]);
  const { rows: [sum] } = await client.query(
    `SELECT (SELECT COALESCE(SUM(bytes), 0)::bigint FROM step_looks WHERE action_id = ANY($1::uuid[])) AS adding,
            (SELECT COALESCE(SUM(l.bytes), 0)::bigint FROM step_looks l JOIN actions a ON a.id = l.action_id JOIN sessions s ON s.id = a.session_id JOIN projects p ON p.id = s.project_id
              WHERE p.org_id = (SELECT org_id FROM projects WHERE id = $2)) AS kept`, [from, projectId]);
  if (!Number(sum.adding) || Number(sum.kept) + Number(sum.adding) > LOOK_ORG_MAX_BYTES) return 0;
  const { rowCount } = await client.query(
    `INSERT INTO step_looks (action_id, device, engine, platform, headed, width, height, bytes, image, from_run_id, accepted_by, whole)
     SELECT m.to_id, l.device, l.engine, l.platform, l.headed, l.width, l.height, l.bytes, l.image, l.from_run_id, l.accepted_by, l.whole
       FROM step_looks l JOIN unnest($1::uuid[], $2::uuid[]) AS m(from_id, to_id) ON m.from_id = l.action_id
     ON CONFLICT DO NOTHING`, [from, to]);
  return rowCount;
}

export function buildCopyAnchorRewrite(selectedActions) {
  const selectedOldSeqToBlockPos = new Map(
    selectedActions.map((a, i) => [a.sequence, i + 1])
  );

  const rewrites = [];
  const warnings = [];

  for (const action of selectedActions) {
    if (!NETWORK_ASSERTION_TYPES.has(action.action_type) || !action.value) continue;
    let spec;
    try {
      spec = JSON.parse(action.value);
    } catch {
      continue; // malformed/legacy value — leave untouched, matches reorderService precedent
    }
    if (spec.anchorStep == null) continue;

    if (selectedOldSeqToBlockPos.has(spec.anchorStep)) {
      rewrites.push({ actionId: action.id, blockAnchorStep: selectedOldSeqToBlockPos.get(spec.anchorStep) });
    } else {
      rewrites.push({ actionId: action.id, blockAnchorStep: null });
      warnings.push({
        type: 'orphaned_anchor',
        message: `Step ${action.sequence} (network) lost its trigger — its anchor step wasn't included in this copy.`,
      });
    }
  }

  return { rewrites, warnings };
}

// Where the copied block goes among ALL of the target's steps. Design and spacing checks of
// the target stay where they are: built from the other steps only, the order used to push
// every one of them to the end.
// The block lands after the chosen step and after the design/spacing checks that directly
// follow it (they inspect the page as that step left it). No position = at the start.
export function buildCopyOrder(targetActions, insertedIds, insertAfterSequence = null) {
  const ids = targetActions.map(a => a.id);
  if (insertAfterSequence == null) return [...insertedIds, ...ids];
  let at = targetActions.findIndex(a => a.sequence === insertAfterSequence);
  if (at === -1) return [...ids, ...insertedIds];
  while (at + 1 < targetActions.length && NON_FUNCTIONAL_TYPES.has(targetActions[at + 1].action_type)) at++;
  return [...ids.slice(0, at + 1), ...insertedIds, ...ids.slice(at + 1)];
}

export async function copySteps(sourceId, actionIds, target) {
  // --- Validate actionIds shape ---
  if (!Array.isArray(actionIds) || actionIds.length === 0) {
    throw Object.assign(new Error('actionIds must be a non-empty array'), { code: 'INVALID_ACTION_IDS' });
  }
  if (new Set(actionIds).size !== actionIds.length) {
    throw Object.assign(new Error('actionIds contains a duplicate'), { code: 'INVALID_ACTION_IDS' });
  }

  // --- Load and validate source ---
  const { rows: [source] } = await query('SELECT id, project_id, status FROM sessions WHERE id = $1', [sourceId]);
  if (!source) throw Object.assign(new Error('Source session not found'), { code: 'SOURCE_NOT_FOUND' });
  if (source.status !== 'completed') {
    throw Object.assign(new Error(`Source session is not completed (status: ${source.status})`), { code: 'SOURCE_NOT_COMPLETED' });
  }

  // Every step may be copied, design and spacing checks too: they are steps like the others (rows of
  // `actions` with their settings in `visual_check_data`), and a copy that left them out had fewer
  // checks than the test it came from (review round three, D4). The Figma token is the project's,
  // so a design check copied into another project needs that project's own Figma connection.
  const { rows: sourceActions } = await query('SELECT * FROM actions WHERE session_id = $1 ORDER BY sequence ASC', [sourceId]);
  const sourceById = new Map(sourceActions.map(a => [a.id, a]));
  for (const id of actionIds) {
    if (!sourceById.has(id)) {
      throw Object.assign(new Error(`Action ${id} is not a step of the source test`), { code: 'UNKNOWN_ACTION_ID' });
    }
  }
  const selectedActions = actionIds.map(id => sourceById.get(id));

  // --- Resolve target ---
  let targetSessionRow = null;
  let targetFunctionalActions = [];
  if (target.mode === 'new') {
    const { rows: [project] } = await query('SELECT id FROM projects WHERE id = $1', [target.projectId]);
    if (!project) throw Object.assign(new Error(`Target project "${target.projectId}" does not exist`), { code: 'TARGET_PROJECT_NOT_FOUND' });
  } else if (target.mode === 'existing') {
    const { rows: [existing] } = await query('SELECT id, project_id, status FROM sessions WHERE id = $1', [target.sessionId]);
    if (!existing) throw Object.assign(new Error('Target session not found'), { code: 'TARGET_NOT_FOUND' });
    if (existing.status !== 'completed') {
      throw Object.assign(new Error(`Target session is not completed (status: ${existing.status})`), { code: 'TARGET_NOT_COMPLETED' });
    }
    targetSessionRow = existing;
    const { rows } = await query(
      `SELECT * FROM actions WHERE session_id = $1 AND action_type != ALL($2::text[]) ORDER BY sequence ASC`,
      [target.sessionId, [...NON_FUNCTIONAL_TYPES]]
    );
    targetFunctionalActions = rows;
    if (target.insertAfterSequence != null && !targetFunctionalActions.some(a => a.sequence === target.insertAfterSequence)) {
      throw Object.assign(new Error(`insertAfterSequence ${target.insertAfterSequence} does not match any current target action`), { code: 'INVALID_INSERT_POSITION' });
    }
  } else {
    throw Object.assign(new Error(`Unknown target.mode "${target.mode}"`), { code: 'INVALID_ACTION_IDS' });
  }

  // --- Copy-block anchor rewrite (pure) ---
  const { rewrites: blockRewrites, warnings } = buildCopyAnchorRewrite(selectedActions);
  const blockAnchorByActionId = new Map(blockRewrites.map(r => [r.actionId, r.blockAnchorStep]));

  const result = await withTransaction(async (client) => {
    let session = targetSessionRow;
    // Steps pasted into a test wait their turn behind any other change of its steps (reorderService.js).
    if (session) await client.query('SELECT id FROM sessions WHERE id = $1 FOR UPDATE', [session.id]);
    if (target.mode === 'new') {
      // A copy keeps the test's "Fail a step when the page…" (lib/failWhen.js; NULL stays NULL) and
      // how many times a failed run of it is tried again (lib/runRetry.js).
      // And the screen size it was recorded at (review 2026-12-07, N5: a copy ran at 1920 × 1080 while the
      // original ran at its recorded 1280 × 900), so a copy runs on the same screen as the test it came from.
      const { rows: [created] } = await client.query(
        `INSERT INTO sessions (project_id, title, status, completed_at, fail_when, retries, viewport, design_compare)
         VALUES ($1, $2, 'completed', NOW(), (SELECT fail_when FROM sessions WHERE id = $3), COALESCE((SELECT retries FROM sessions WHERE id = $3), 0), (SELECT viewport FROM sessions WHERE id = $3), (SELECT design_compare FROM sessions WHERE id = $3))
         RETURNING id, project_id, title, status, created_at, completed_at, viewport`,
        [target.projectId, target.title, sourceId]
      );
      session = created;
    }
    // The copied steps may type recorded secrets ({{PASSWORD}}): they come along.
    await copySecrets(sourceId, session.id, client);

    // buildReorderPlan (called below) interprets every action's CURRENT `sequence` column
    // value as the "old sequence" an anchorStep must resolve against. So each newly-copied
    // row needs a temporary sequence that (a) doesn't collide with any existing row in the
    // target and (b) is exactly what a copied network-assertion's rewritten anchorStep points
    // at, if its anchor sibling is also being copied. Offsetting both by the target's current
    // max sequence achieves this: blockAnchorStep (1-based position within the copied block)
    // becomes `maxSeq + blockAnchorStep`, which is exactly the temp sequence assigned below to
    // the sibling action sitting at that same block position.
    const { rows: [{ max_seq: maxSeqRaw }] } = await client.query(
      'SELECT COALESCE(MAX(sequence), 0) AS max_seq FROM actions WHERE session_id = $1',
      [session.id]
    );
    const maxSeq = Number(maxSeqRaw);

    const insertedIds = [];
    const lookPairs = [];
    for (let i = 0; i < selectedActions.length; i++) {
      const src = selectedActions[i];
      let valueStr = src.value;
      if (blockAnchorByActionId.has(src.id)) {
        const blockAnchorStep = blockAnchorByActionId.get(src.id);
        const spec = JSON.parse(src.value);
        spec.anchorStep = blockAnchorStep == null ? null : maxSeq + blockAnchorStep;
        valueStr = JSON.stringify(spec);
      }
      const tempSequence = maxSeq + i + 1;
      // Every step column (warn_only and extra_headers included) through the shared list.
      const insert = buildActionsInsert([{ src, extra: { session_id: session.id, sequence: tempSequence, value: valueStr, source_session_id: sourceId, source_action_id: src.id } }]);
      const { rows: [inserted] } = await client.query(insert.sql, insert.params);
      insertedIds.push(inserted.id);
      lookPairs.push([src.id, inserted.id]);
    }
    if (session.project_id === source.project_id) await copyAcceptedLooks(client, lookPairs, session.project_id);

    const { rows: fullTargetActions } = await client.query(
      'SELECT id, sequence, action_type, value FROM actions WHERE session_id = $1 ORDER BY sequence ASC',
      [session.id]
    );
    const desiredOrder = target.mode === 'new'
      ? insertedIds
      : buildCopyOrder(fullTargetActions.filter(a => !insertedIds.includes(a.id)), insertedIds, target.insertAfterSequence);
    const plan = buildReorderPlan(fullTargetActions, desiredOrder);
    for (let i = 0; i < plan.fullOrder.length; i++) {
      await client.query('UPDATE actions SET sequence = $1 WHERE id = $2', [i + 1, plan.fullOrder[i]]);
    }
    for (const { actionId, newAnchorStep } of plan.anchorRewrites) {
      const action = fullTargetActions.find(a => a.id === actionId);
      const spec = JSON.parse(action.value);
      spec.anchorStep = newAnchorStep;
      await client.query('UPDATE actions SET value = $1 WHERE id = $2', [JSON.stringify(spec), actionId]);
    }
    // Copied steps are added steps: a storage step among them that lands before the target's first
    // page is stored for that page, and after one it is not (lib/firstPage.js).
    await placeEarly(client, session.id, insertedIds, { before: fullTargetActions.filter(a => !insertedIds.includes(a.id)) });

    const seqs = selectedActions.map(a => a.sequence);
    const { rows: [lineage] } = await client.query(
      `INSERT INTO session_lineage (child_session_id, operation) VALUES ($1, 'copy') RETURNING id`,
      [session.id]
    );
    await client.query(
      `INSERT INTO session_lineage_parents
         (lineage_id, parent_session_id, position, seq_from, seq_to, action_count, source_action_ids)
       VALUES ($1, $2, 0, $3, $4, $5, $6)`,
      [lineage.id, sourceId, Math.min(...seqs), Math.max(...seqs), actionIds.length, actionIds]
    );

    return { session, lineageId: lineage.id };
  });

  return { session: result.session, lineageId: result.lineageId, warnings };
}

// "Make these steps a shared test": steps of one test that are next to each other move
// into a NEW test of the same project (copied with their recorded secrets, like any copy),
// and in their place the first test gets one "Run another test's steps" step that names
// it. The test runs exactly as before; from then on other tests can use those steps too,
// and they are changed in one place.
// Refused in words: no name, steps that are not next to each other, half of a block.
export async function extractSharedSteps(sourceId, actionIds, title, { insert, remove } = {}) {
  const refuse = (code, message) => Object.assign(new Error(message), { code });
  const name = String(title == null ? '' : title).trim().slice(0, 200);
  if (!name) throw refuse('INVALID_ACTION_IDS', 'Give the shared test a name');
  if (!Array.isArray(actionIds) || actionIds.length === 0 || new Set(actionIds).size !== actionIds.length) throw refuse('INVALID_ACTION_IDS', 'Choose the steps to move');
  const { rows: [source] } = await query('SELECT id, project_id, status FROM sessions WHERE id = $1', [sourceId]);
  if (!source) throw refuse('SOURCE_NOT_FOUND', 'Source session not found');
  // Design and spacing checks among the chosen steps move with them, like any step.
  const { rows: all } = await query('SELECT id, sequence, action_type FROM actions WHERE session_id = $1 ORDER BY sequence ASC', [sourceId]);
  const at = actionIds.map(id => all.findIndex(a => a.id === id));
  if (at.some(i => i < 0)) throw refuse('UNKNOWN_ACTION_ID', 'One of the steps is not a step of this test');
  const places = [...at].sort((a, b) => a - b);
  if (places.some((p, i) => i > 0 && p !== places[i - 1] + 1)) throw refuse('INVALID_ACTION_IDS', 'Choose steps that are next to each other: a shared test takes one run of steps');
  if (places.length === all.length) throw refuse('INVALID_ACTION_IDS', 'These are all of the test\'s steps. Leave at least one, or use this test itself in the other tests');
  const chosen = places.map(p => all[p]);
  let depth = 0;
  for (const a of chosen) {
    if (a.action_type === 'block-start') depth++;
    if (a.action_type === 'block-end') depth--;
    if (depth < 0) break;
  }
  if (depth !== 0) throw refuse('INVALID_ACTION_IDS', 'The steps hold the start of a block without its end, or its end without its start. Take the whole block, or none of it');
  const copied = await copySteps(sourceId, chosen.map(a => a.id), { mode: 'new', projectId: source.project_id, title: name });
  // In the first test: one step that runs the shared test, where the last of the moved steps is; then the moved steps go.
  const step = await insert(sourceId, chosen[chosen.length - 1].sequence, { actionType: 'run-test', url: null, locatorType: null, locatorValues: [], inputType: null, value: JSON.stringify({ sessionId: copied.session.id, title: name }), visualCheckData: null, capturedAt: Date.now() });
  for (const a of [...chosen].reverse()) await remove(a.id);
  return { shared: copied.session, step, warnings: copied.warnings || [] };
}
