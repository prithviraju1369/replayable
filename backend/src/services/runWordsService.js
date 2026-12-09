// A failed run in the run page's own sentence, for every list that has a line for it (the batch page's
// row, Home, the runs list) and for what the server writes itself (a results file): ONE first cause on
// every screen (the third review of 2026-12-07, B1). The sentences are the dashboard's
// (lib/runPage/, whole-file copies of frontend/src/lib: scripts/sync-run-page-words.mjs).
import { query } from '../db/connection.js';
import { withSnapshot } from './runService.js';
import { failureLine } from '../lib/runPage/runTrace.js';

/** The steps of several runs as the run page reads them (each as it ran: its snapshot). → Map(runId → rows in order) */
export async function resultsOfRuns(ids) {
  const out = new Map();
  if (!ids.length) return out;
  const { rows } = await query(
    `SELECT rr.id, rr.run_id, rr.action_id, rr.sequence, rr.status, rr.error_message, rr.selector_used, rr.visual_comparison, rr.execution_time_ms,
            rr.executed_url, rr.page_url, rr.action_snapshot,
            a.action_type, a.url, a.value, a.input_type, a.visual_check_data, a.warn_only, a.only_if_shown, a.typed, a.typed_over, a.turned_off,
            a.locator_value_1, a.locator_value_2, a.locator_value_3, a.locator_value_4, a.locator_value_5, a.locator_value_6, a.locator_value_7
       FROM run_results rr LEFT JOIN actions a ON a.id = rr.action_id
      WHERE rr.run_id = ANY($1::uuid[]) ORDER BY rr.run_id, rr.sequence`, [ids]);
  for (const row of rows) { if (!out.has(row.run_id)) out.set(row.run_id, []); out.get(row.run_id).push(withSnapshot(row)); }
  return out;
}

/** The sentence of one failed run from its steps; null when it did not fail or the words cannot be made. */
export function failureLineOf(run, results) {
  if (run?.status !== 'failed') return null;
  try { return failureLine({ status: 'failed', results: results || [], expectedSteps: run.expected_steps ?? null, failureReason: run.failure_reason ?? null }); } catch { return null; }
}

/**
 * Gives each failed run of a list its `failure_line` ("Sign-in did not work: the page did not move on after
 * step 4 (Click “Login”). Check the saved password under “Recorded secrets”." · "Failed at step 10, Check that
 * the badge of “Cart” says “3”: It should say “3”. It says “2”."). Added 2026-12-07; the older fields stay.
 * Only the `most` newest failed runs of the list get one (their steps are read for it); a row without it
 * is shown as before, by `first_failed_step`. The list is returned as it came.
 */
export async function withFailureLines(runs, { most = 60 } = {}) {
  const failed = (runs || []).filter(r => r.status === 'failed');
  const newest = [...failed].sort((a, b) => new Date(b.started_at || 0) - new Date(a.started_at || 0)).slice(0, most);
  if (!newest.length) return runs;
  try {
    const steps = await resultsOfRuns(newest.map(r => r.id));
    for (const r of newest) r.failure_line = failureLineOf(r, steps.get(r.id));
  } catch (err) { console.error(`the failed runs' sentences could not be made: ${err.message}`); }
  return runs;
}
