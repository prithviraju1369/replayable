// "Stop": a person ends a run, a comparison or a whole batch before it is over.
//
// The platform's side is over at once: the runs and their jobs are ended together in one transaction,
// however many there are, so nothing that waits is started any more and the place each run held (the
// plan's cloud runs at once, a BrowserStack session) is free for the next. The browser of a run that
// was going closes by itself: its job is no longer its computer's, so the computer's next word (a
// step's result, or its heartbeat, every few seconds) is answered 409 and the engine ends the step in
// progress and closes the browser (runner worker.js startJobHeartbeat, testExecutor.js withinLimit).
// Every desktop app does that already. A run in the person's own browser has no job: its next
// result is refused too (routes/runs.js refuseFinished), and the recorder ends it.
//
// A stopped run is 'skipped' (neither passed nor failed: no Jira bug, no Zephyr result, no notice that
// it failed, not a test's last result) with `stopped_at` / `stopped_by`. The steps it did stay.
import { query, withTransaction } from '../db/connection.js';
import * as jobService from './jobService.js';
import * as runBatchService from './runBatchService.js';
import * as usageService from './usageService.js';
import * as handoverService from './handoverService.js';

export const STOPPED_WHILE_GOING = 'Stopped before it finished.';
export const STOPPED_BEFORE_START = 'It was stopped before it started.';
// Known by its beginning in lib/shareable.js and the run page's words (frontend/src/lib/runTrace.js).
export const BROWSER_GONE = 'The browser was closed, or lost its connection, before the test finished.';

// Jobs are locked before runs, as everywhere else two of them are written together
// (jobService.retryRun, handToCloud): the other way round two such writes could wait for each other.
async function endOpenRuns(client, where, param, by, reason = STOPPED_WHILE_GOING) {
  await client.query(`SELECT j.id FROM jobs j JOIN runs r ON r.id = j.run_id WHERE ${where} AND j.status IN ('waiting','queued','leased','running') ORDER BY j.id FOR UPDATE OF j`, [param]);
  const { rows } = await client.query(
    `UPDATE runs r SET status = 'skipped', completed_at = NOW(), stopped_at = NOW(), stopped_by = (SELECT id FROM users WHERE id = $2),
            failure_reason = CASE WHEN r.started_at IS NULL THEN $3 ELSE $4 END
      WHERE ${where} AND r.status IN ('queued','running')
      RETURNING r.id, r.batch_id, r.handover_from, r.execution, r.started_at, r.retried`,
    [param, by || null, STOPPED_BEFORE_START, reason]);
  if (rows.length) {
    // Also a job made in this very moment (jobService.enqueue waits for the run's row). What a job
    // carries in the clear goes with it, like in every way a job ends.
    await client.query(
      `UPDATE jobs SET status = 'failed', error = 'Stopped by a person', completed_at = NOW(), payload = ${jobService.SCRUBBED_SQL('$2')}
        WHERE run_id = ANY($1::uuid[]) AND status IN ('waiting','queued','leased','running')`,
      [rows.map(r => r.id), jobService.PAYLOAD_SECRETS]);
  }
  return rows;
}

// What a run's end leaves to do. Not waited for by the person who pressed Stop, and never undoes it.
async function settle(runs) {
  const quietly = (what, p) => Promise.resolve(p).catch(err => console.error(`[stop] ${what} failed:`, err.message));
  const { runScreenshotBytesOnDisk, offloadRunScreenshots } = await import('./storageService.js');
  // Only a run that had begun has cloud time to count or pictures to keep: a handful, one after another.
  for (const run of runs.filter(r => r.started_at || r.retried)) {
    await quietly('usage record', usageService.recordHostedRunMinutes(run.id));
    const onDisk = await Promise.resolve().then(() => runScreenshotBytesOnDisk(run.id)).catch(() => 0);
    if (onDisk > 0) await quietly('storage record', usageService.keepForRun(run.id, { screenshotBytesAtLeast: onDisk }));
    await quietly('screenshot offload', offloadRunScreenshots(run.id));
  }
}

/** One run. → { stopped, already }: `already` when it was over (it ended in the same moment). */
export async function stopRun(runId, by) {
  const runs = await withTransaction(async (client) => {
    const ended = await endOpenRuns(client, 'r.id = $1', runId, by);
    // The helper started only for this test (a test started on its own that begins with a helper,
    // services/runOrderService.js) has nobody to run for any more.
    const helper = ended[0]?.batch_id ? null : ended[0]?.handover_from;
    if (helper && !(await client.query(`SELECT 1 FROM runs WHERE handover_from = $1 AND status IN ('queued','running') LIMIT 1`, [helper])).rowCount) {
      ended.push(...await endOpenRuns(client, 'r.id = $1 AND r.hand_on', helper, by));
    }
    return ended;
  });
  if (!runs.length) return { stopped: 0, already: true };
  await afterStop(runId, runs);
  return { stopped: runs.length, already: false };
}
async function afterStop(runId, runs) {
  const order = await import('./runOrderService.js');
  await order.settleAfter(runId);                     // what waited for it is skipped, with the reason
  await order.afterDependentEnded(runId).catch(() => {});
  if (runs[0].batch_id) await runBatchService.maybeCompleteBatch(runs[0].batch_id);
  settle(runs);
}

// A run in a person's own browser has no job, so no lease that runs out when the browser is gone: closed,
// frozen, the computer shut down. Such a run stayed "running" for ever (one of 2026-12-22 was found on
// 2026-12-29). It ends here once nothing was heard of it for BROWSER_SILENT_MINUTES: no start and no
// step's result. Long on purpose: a test walked through step by step may wait for its person. It ends as
// stopped, not failed: nothing is known about the site, so no bug, no message. It is over since the last
// thing it reported, so its time taken is the test's and not the silence. A recorder that comes back
// (a computer that slept) is told so at its next word, like after Stop.
export const BROWSER_SILENT_MINUTES = 60;
export async function endSilentBrowserRuns({ minutes = BROWSER_SILENT_MINUTES } = {}) {
  const since = `NOW() - make_interval(mins => ${Math.max(1, Math.trunc(Number(minutes)) || BROWSER_SILENT_MINUTES)})`;
  const silent = `r.execution = 'browser' AND r.status = 'running' AND r.started_at < ${since}
     AND NOT EXISTS (SELECT 1 FROM run_results x WHERE x.run_id = r.id AND x.created_at > ${since})`;
  const { rows } = await query(`SELECT r.id FROM runs r WHERE ${silent} ORDER BY r.started_at LIMIT 200`);
  let ended = 0;
  for (const { id } of rows) {
    const runs = await withTransaction(async (client) => {
      const over = await endOpenRuns(client, `r.id = $1 AND ${silent}`, id, null, BROWSER_GONE);
      if (over.length) await client.query('UPDATE runs SET completed_at = COALESCE((SELECT MAX(created_at) FROM run_results WHERE run_id = $1), started_at) WHERE id = $1', [id]);
      return over;
    });
    if (runs.length) { await afterStop(id, runs); ended++; }
  }
  return ended;
}

/** The runs of a stopped batch that were still being made when it was stopped: they never go out. */
export async function endLeftOver(batchId) {
  const { rows: [b] } = await query('SELECT stopped_by FROM run_batches WHERE id = $1 AND stopped_at IS NOT NULL', [batchId]);
  if (!b) return 0;
  return (await withTransaction(client => endOpenRuns(client, 'r.batch_id = $1', batchId, b.stopped_by))).length;
}

/** Every run of a comparison (browsers, data rows) that is not over. */
export async function stopMatrix(matrixId, by) {
  const runs = await withTransaction(client => endOpenRuns(client, 'r.matrix_id = $1', matrixId, by));
  settle(runs);
  return { stopped: runs.length, already: runs.length === 0 };
}

/** A batch: it is over now, its runs that ended keep their results, the others stop or never start. */
export async function stopBatch(batchId, by) {
  const out = await withTransaction(async (client) => {
    const { rowCount } = await client.query(
      `UPDATE run_batches SET status = 'failed', completed_at = NOW(), stopped_at = NOW(), stopped_by = (SELECT id FROM users WHERE id = $2) WHERE id = $1 AND status = 'running'`, [batchId, by || null]);
    return { rowCount, runs: rowCount ? await endOpenRuns(client, 'r.batch_id = $1', batchId, by) : [] };
  });
  if (!out.rowCount) return { stopped: 0, already: true };
  // What the helpers of the batch kept for the tests after them: nobody starts from it any more.
  const { rows } = await query('SELECT id FROM runs WHERE batch_id = $1 AND hand_on', [batchId]);
  await handoverService.removeHandovers(rows.map(r => r.id)).catch(() => {});
  settle(out.runs);
  return { stopped: out.runs.length, already: false };
}
