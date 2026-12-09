// The one place that writes the mark of a value stored before the test's first page (lib/firstPage.js
// earlyMarks), for the routes that create, change and reorder steps: insertActions, updateAction,
// reorderSessionActions. `db` is a client inside their transaction, or anything with `query`.
import { earlyMarks } from '../lib/firstPage.js';

/** The steps as the rule reads them, in their order: only a browser step's value is needed. */
export async function stepsForFirstPage(db, sessionId) {
  const { rows } = await db.query(
    "SELECT id, action_type, CASE WHEN action_type = 'browser' THEN value END AS value FROM actions WHERE session_id = $1 ORDER BY sequence ASC",
    [sessionId],
  );
  return rows;
}

/**
 * Writes the marks that change after the person added, saved or moved the steps `touched` (see
 * earlyMarks for `before`). → Map id → the step's value now, for the steps that changed.
 */
export async function placeEarly(db, sessionId, touched, { before = null, rows = null } = {}) {
  const changes = earlyMarks(rows || await stepsForFirstPage(db, sessionId), touched, { before });
  for (const { id, value } of changes) await db.query('UPDATE actions SET value = $2 WHERE id = $1', [id, value]);
  return new Map(changes.map(c => [c.id, c.value]));
}
