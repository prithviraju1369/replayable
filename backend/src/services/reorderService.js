// replayable/backend/src/services/reorderService.js
import { query, withTransaction } from '../db/connection.js';
import { earlyMarks, movedSteps } from '../lib/firstPage.js';

const NETWORK_ASSERTION_TYPES = new Set(['assert-network-request', 'assert-network-not-called']);

export function buildReorderPlan(allActions, order) {
  const seen = new Set();
  for (const id of order) {
    if (seen.has(id)) {
      throw Object.assign(new Error(`Duplicate action id "${id}" in order`), { code: 'DUPLICATE_ACTION_ID' });
    }
    seen.add(id);
  }

  const byId = new Map(allActions.map(a => [a.id, a]));
  for (const id of order) {
    if (!byId.has(id)) {
      throw Object.assign(new Error(`Action ${id} does not belong to this session`), { code: 'UNKNOWN_ACTION_ID' });
    }
  }

  const orderedSet = new Set(order);
  const remainder = allActions.filter(a => !orderedSet.has(a.id));
  const fullOrder = [...order, ...remainder.map(a => a.id)];

  const oldSeqToActionId = new Map(allActions.map(a => [a.sequence, a.id]));
  const actionIdToNewSeq = new Map(fullOrder.map((id, i) => [id, i + 1]));
  const oldSeqToNewSeq = new Map(
    [...oldSeqToActionId].map(([oldSeq, id]) => [oldSeq, actionIdToNewSeq.get(id)])
  );

  const anchorRewrites = [];
  for (const action of allActions) {
    if (!NETWORK_ASSERTION_TYPES.has(action.action_type) || !action.value) continue;
    let spec;
    try {
      spec = JSON.parse(action.value);
    } catch {
      continue; // malformed/legacy value — leave untouched, matches splitMergeService precedent
    }
    if (spec.anchorStep == null) continue;
    const newAnchor = oldSeqToNewSeq.get(spec.anchorStep);
    if (newAnchor == null || newAnchor === spec.anchorStep) continue;
    anchorRewrites.push({ actionId: action.id, newAnchorStep: newAnchor });
  }

  return { fullOrder, anchorRewrites };
}

export async function reorderSessionActions(sessionId, order) {
  const { rows: [session] } = await query('SELECT id, status FROM sessions WHERE id = $1', [sessionId]);
  if (!session) {
    throw Object.assign(new Error('Session not found'), { code: 'SESSION_NOT_FOUND' });
  }
  if (session.status !== 'completed') {
    throw Object.assign(new Error(`Session is not completed (status: ${session.status})`), { code: 'SESSION_NOT_COMPLETED' });
  }

  const { rows: allActions } = await query(
    'SELECT id, sequence, action_type, value FROM actions WHERE session_id = $1 ORDER BY sequence ASC',
    [sessionId]
  );
  if (allActions.length === 0) {
    throw Object.assign(new Error('Session has no actions'), { code: 'SESSION_NOT_FOUND' });
  }

  const plan = buildReorderPlan(allActions, order); // throws DUPLICATE_ACTION_ID / UNKNOWN_ACTION_ID

  // A storage step the person moved, or that a move put before or after the first page: stored for
  // that page when it stands before it, and not after (lib/firstPage.js). Network checks are never
  // storage steps, so no step gets both rewrites.
  const byId = new Map(allActions.map(a => [a.id, a]));
  const marks = earlyMarks(plan.fullOrder.map(id => byId.get(id)), movedSteps(allActions.map(a => a.id), plan.fullOrder), { before: allActions });

  await withTransaction(async (client) => {
    for (let i = 0; i < plan.fullOrder.length; i++) {
      await client.query('UPDATE actions SET sequence = $1 WHERE id = $2', [i + 1, plan.fullOrder[i]]);
    }
    for (const { actionId, newAnchorStep } of plan.anchorRewrites) {
      const action = allActions.find(a => a.id === actionId);
      const spec = JSON.parse(action.value);
      spec.anchorStep = newAnchorStep;
      await client.query('UPDATE actions SET value = $1 WHERE id = $2', [JSON.stringify(spec), actionId]);
    }
    for (const { id, value } of marks) await client.query('UPDATE actions SET value = $1 WHERE id = $2', [value, id]);
  });
  // The steps whose value changed with the move, for the page that shows them.
  return { steps: marks };
}
