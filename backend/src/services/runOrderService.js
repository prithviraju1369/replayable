// Helpers and batch order, part 3 (owner 2026-12-12): one run after another.
//   - A test that starts with a helper (its first step runs a helper test's steps) is run as two
//     runs when a computer or the cloud runs it: the helper's own run first, then the test's,
//     without that first step, starting from what the helper handed on (handoverService.js).
//   - The run that waits has its job made `waiting`: nothing takes it. When the run it waits for
//     passed (and handed on), its job is queued. When that run failed, it is SKIPPED, with the
//     reason, and never runs.
//   - In a batch, a helper used by several tests runs once; all of them wait for that run.
// `runs.handover_from` is the run a run waits for (and starts from); `runs.hand_on` the run that
// keeps what the next one starts from.
import { query } from '../db/connection.js';
import { olderThan } from '../lib/stepVersions.js';
import * as handoverService from './handoverService.js';

/** The first app (desktop) that hands on and starts from a handover: older ones may not take
 * these runs (payload.minApp). */
export const HANDOVER_APP = '1.1.43';
export const withHandoverApp = (minApp) => (!minApp || olderThan(minApp, HANDOVER_APP) ? HANDOVER_APP : minApp);
/** The first app that runs a batch plan's group in one browser kept open (runner engine/groupSession.js). */
export const GROUP_APP = '1.1.44';
export const withGroupApp = (minApp) => (!minApp || olderThan(minApp, GROUP_APP) ? GROUP_APP : minApp);
/** What the rest of a group says when the computer running it went away (owner 2026-12-14). */
export const CANNOT_RUN_HERE = 'Skipped: the computer running this group cannot run this test (it needs a newer app, another browser, or a site only another computer reaches). Put it in a group of its own, or run the group on a computer that can run all its tests.';
export const COMPUTER_GONE = 'Skipped: the computer running this group stopped responding. Use "Run this group again" on the batch.';
// The same for a batch a pipeline runs on its own machine (`qa-runner run-batch --here`): no group.
export const PIPELINE_GONE = 'Skipped: the pipeline computer running this batch stopped responding (the job was stopped or the machine went away). Start the pipeline again.';

/** The helper a test starts with: its first step runs the steps of a helper test of the same
 * project that can run. → { id, title, stepId } or null. A first step that is turned off runs no
 * helper: the run leaves it out like any other. */
export async function leadingHelper(sessionId) {
  const { rows: [first] } = await query(
    `SELECT a.id, a.action_type, a.value, a.turned_off FROM actions a WHERE a.session_id = $1 ORDER BY a.sequence LIMIT 1`, [sessionId]);
  if (!first || first.action_type !== 'run-test' || first.turned_off) return null;
  let target = null;
  try { target = JSON.parse(first.value || '{}')?.sessionId || null; } catch { return null; }
  if (!/^[0-9a-f-]{36}$/i.test(String(target || '')) || target === sessionId) return null;
  const { rows: [h] } = await query(
    `SELECT h.id, h.title FROM sessions h JOIN sessions s ON s.id = $2 AND s.project_id = h.project_id
      WHERE h.id = $1 AND h.is_helper AND h.status = 'completed' AND EXISTS (SELECT 1 FROM actions x WHERE x.session_id = h.id)`, [target, sessionId]);
  return h ? { id: h.id, title: h.title || 'Helper', stepId: first.id } : null;
}

const skipWords = (title, why) => why === 'no-handover'
  ? `Skipped: “${title}” passed, but the app that ran it is too old to hand on what this test starts from. Update the Replayable app on that computer, then run it again.`
  : `Skipped: “${title}” ${why === 'stopped' ? 'was stopped' : 'did not pass'}, and this test starts from it.`;

/** A run has ended: the runs that wait for it are queued (it passed) or skipped (it did not).
 * Safe to call more than once, and for any run. */
export async function settleAfter(sourceRunId) {
  const { rows: [src] } = await query(
    `SELECT r.id, r.status, r.hand_on, r.group_key, r.handover_from, r.worker_id, r.failure_reason, r.stopped_at, s.title, EXISTS (SELECT 1 FROM jobs j WHERE j.run_id = r.id) AS sent_out FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.id = $1`, [sourceRunId]);
  if (!src || !['completed', 'failed', 'skipped'].includes(src.status)) return { queued: 0, skipped: 0 };
  const { rows: waiting } = await query(
    `SELECT r.id, r.batch_id, r.group_key FROM runs r JOIN jobs j ON j.run_id = r.id AND j.status = 'waiting' WHERE r.handover_from = $1`, [sourceRunId]);
  if (!waiting.length) { await forgetIfDone(sourceRunId); return { queued: 0, skipped: 0 }; }
  // A test of a group goes on after the one before it whatever that one's verdict (owner 2026-12-14),
  // on the same computer (pinned at lease). Only a group whose computer went away is skipped.
  const grouped = waiting.filter(w => w.group_key && w.group_key === src.group_key);
  if (grouped.length) {
    // A test of the group that could not even be sent out is passed by: the next one goes on from the
    // one before it, which may still be running.
    if (src.status === 'failed' && !src.sent_out && src.handover_from) {
      await query('UPDATE runs SET handover_from = $2 WHERE id = ANY($1::uuid[])', [grouped.map(w => w.id), src.handover_from]);
      return settleAfter(src.handover_from);
    }
    if (src.status === 'skipped') {
      const reason = src.failure_reason === COMPUTER_GONE ? COMPUTER_GONE : `Skipped: “${src.title || 'The test before it'}” in its group ${src.stopped_at ? 'was stopped' : 'did not run'}.`;
      for (const w of grouped) await skipRun(w.id, reason);
    } else {
      await query(`UPDATE jobs SET status = 'queued', created_at = NOW(), pinned_worker_id = COALESCE(pinned_worker_id, $2) WHERE status = 'waiting' AND run_id = ANY($1::uuid[])`, [grouped.map(w => w.id), src.worker_id || null]);
    }
    if (grouped.length === waiting.length) return src.status === 'skipped' ? { queued: 0, skipped: grouped.length } : { queued: grouped.length, skipped: 0 };
  }
  const passed = src.status === 'completed' && (!src.hand_on || await handoverService.hasHandover(src.id));
  if (passed) {
    // Queued now: its time in the queue starts now (expireStaleQueuedJobs), not when it was made.
    await query(`UPDATE jobs SET status = 'queued', created_at = NOW() WHERE status = 'waiting' AND run_id = ANY($1::uuid[])`, [waiting.map(w => w.id)]);
    return { queued: waiting.length, skipped: 0 };
  }
  const reason = skipWords(src.title || 'The test before it', src.status === 'completed' ? 'no-handover' : src.stopped_at ? 'stopped' : 'failed');
  for (const w of waiting) await skipRun(w.id, reason);
  await forgetIfDone(sourceRunId);
  return { queued: 0, skipped: waiting.length };
}

/** A run that will not run because what it waits for did not pass. */
export async function skipRun(runId, reason) {
  const jobService = await import('./jobService.js');
  const { rows: [run] } = await query(
    `UPDATE runs SET status = 'skipped', completed_at = NOW(), failure_reason = $2 WHERE id = $1 AND status IN ('queued','running') RETURNING id, batch_id`, [runId, reason]);
  await query(`UPDATE jobs SET status = 'failed', error = $2, completed_at = NOW() WHERE run_id = $1 AND status IN ('waiting','queued')`, [runId, reason]);
  await jobService.scrubFinishedJobsOfRun(runId).catch(() => {});
  if (!run) return null;
  // What waited for this run is skipped too.
  await settleAfter(runId);
  if (run.batch_id) await (await import('./runBatchService.js')).maybeCompleteBatch(run.batch_id);
  return run;
}

// The handover of a run is removed once nothing waits for it or runs from it any more.
async function forgetIfDone(sourceRunId) {
  const { rows } = await query(`SELECT 1 FROM runs WHERE handover_from = $1 AND status IN ('queued','running') LIMIT 1`, [sourceRunId]);
  if (!rows.length) await handoverService.removeHandovers([sourceRunId]);
}

/** A run that started from another has ended: that run's handover may go. */
export async function afterDependentEnded(runId) {
  const { rows: [r] } = await query('SELECT handover_from FROM runs WHERE id = $1', [runId]);
  if (r?.handover_from) await forgetIfDone(r.handover_from);
}

/** The safety net, on the reaper's beat: runs that wait for a run that has ended (however it
 * ended) are settled. */
export async function settleWaiting() {
  const { rows } = await query(
    `SELECT DISTINCT r.handover_from AS id FROM runs r JOIN jobs j ON j.run_id = r.id AND j.status = 'waiting'
       JOIN runs src ON src.id = r.handover_from AND src.status IN ('completed','failed','skipped')`);
  for (const { id } of rows) await settleAfter(id).catch(err => console.error('[order] settle failed:', err.message));
  // A waiting run whose run before it is gone altogether is skipped.
  const { rows: orphans } = await query(
    `SELECT r.id FROM runs r JOIN jobs j ON j.run_id = r.id AND j.status = 'waiting' WHERE r.handover_from IS NULL`);
  for (const o of orphans) await skipRun(o.id, 'Skipped: the test it starts from was removed before it ran.').catch(() => {});
  return rows.length;
}
