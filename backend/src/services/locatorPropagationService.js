// replayable/backend/src/services/locatorPropagationService.js
import { query, withTransaction } from '../db/connection.js';

export async function getPropagationCandidates(actionId) {
  const { rows: [action] } = await query('SELECT id FROM actions WHERE id = $1', [actionId]);
  if (!action) {
    throw Object.assign(new Error('Action not found'), { code: 'ACTION_NOT_FOUND' });
  }

  const { rows } = await query(
    `SELECT a.id AS "actionId", a.session_id AS "sessionId", s.title AS "sessionTitle",
            p.name AS "projectName", a.locator_value_1 AS "currentValue",
            a.locator_edited_independently AS "diverged"
     FROM actions a
     JOIN sessions s ON s.id = a.session_id
     JOIN projects p ON p.id = s.project_id
     WHERE a.source_action_id = $1
     ORDER BY s.title`,
    [actionId]
  );
  return rows;
}

export async function propagateLocator(actionId, newValue, targetActionIds) {
  const candidates = await getPropagationCandidates(actionId);
  const targetSet = new Set(targetActionIds);
  const validIds = candidates
    .filter(c => !c.diverged && targetSet.has(c.actionId))
    .map(c => c.actionId);

  await withTransaction(async (client) => {
    for (const id of validIds) {
      await client.query('UPDATE actions SET locator_value_1 = $1 WHERE id = $2', [newValue, id]);
    }
  });

  return { updated: validIds };
}
