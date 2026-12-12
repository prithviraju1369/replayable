// Retention sweeper. A TEST is never removed by age: only what its runs left behind, each
// on its own period from the organization's plan (lib/plans.js `keep`, days; null = kept):
//   results      the runs themselves, with their steps, errors and everything hanging off them
//   networkLogs  a run's network log (about 0.6 MB a run, in the database)
//   screenshots  a run's pictures: files on disk or in S3, and the pictures a run in the
//                browser stored inline in its results
//   audit log    its entries, for as long as results are kept and never under a year
//                (lib/audit.js auditKeepDays), on every plan
// Until 2026-11-14 the sweep deleted whole tests by the date they were recorded, so a
// customer's suite disappeared after 30 days on Free and a year on Pro.
//
// Runs daily from the backend process and on demand via `npm run sweep -w @replayable/backend`.
import { query } from '../db/connection.js';
import { removeExpiredHandovers } from './handoverService.js';
import { capabilities } from '../lib/capabilities.js';
import { deleteRunScreenshots, deleteObjects } from './storageService.js';
import { sweepOrg as sweepAuditLog } from './auditService.js';
import { auditKeepDays } from '../lib/audit.js';
import { releaseForRuns } from './usageService.js';

// A run's age is counted from when it ended (or started, for one that never ended). A run
// that never started has no age and is left alone.
const RUN_AGE = 'COALESCE(r.completed_at, r.started_at)';
const OF_ORG = 'FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id WHERE p.org_id = $1';

// Pure: the periods of a plan, in days. Heavy data never outlives the results it belongs to.
export function periodsFor(plan) {
  const keep = plan?.keep || {};
  const results = keep.results ?? null;
  const within = (d) => (d == null ? results : results == null ? d : Math.min(d, results));
  return { results, networkLogs: within(keep.networkLogs ?? null), screenshots: within(keep.screenshots ?? null) };
}

export async function sweepRetention({ dryRun = false, log = console } = {}) {
  // What one run handed to the next (services/handoverService.js) is kept a day at most.
  if (!dryRun) await removeExpiredHandovers().catch(err => log.error?.('[retention] handovers:', err.message));
  const { rows: orgs } = await query('SELECT id, name FROM organizations');
  const plan = capabilities();
  const summary = [];
  for (const org of orgs) {
    const days = periodsFor(plan);
    const out = { orgId: org.id, org: org.name, keep: { ...days, auditLog: auditKeepDays(plan) }, runs: 0, networkLogs: 0, screenshotRuns: 0, screenshots: 0, auditEvents: 0 };

    // 1. Runs past the results period go whole: steps, network log, AI summary and
    //    conversation go with them (ON DELETE CASCADE), their pictures are removed first.
    if (days.results != null) {
      const { rows: runs } = await query(`SELECT r.id ${OF_ORG} AND ${RUN_AGE} < NOW() - ($2 || ' days')::interval`, [org.id, String(days.results)]);
      out.runs = runs.length;
      if (!dryRun && runs.length) {
        const ids = runs.map(r => r.id);
        for (const r of runs) out.screenshots += await deleteRunScreenshots(r.id).catch(() => 0);
        await deleteObjects(await logKeys(ids)).catch(() => 0);
        await query('DELETE FROM runs WHERE id = ANY($1)', [ids]);
      }
    }

    // 2. Network logs past their period.
    if (days.networkLogs != null) {
      const { rows } = await query(
        `SELECT r.id ${OF_ORG} AND ${RUN_AGE} < NOW() - ($2 || ' days')::interval AND EXISTS (SELECT 1 FROM run_network_logs n WHERE n.run_id = r.id)`, [org.id, String(days.networkLogs)]);
      out.networkLogs = rows.length;
      if (!dryRun && rows.length) {
        const ids = rows.map(r => r.id);
        await deleteObjects(await logKeys(ids)).catch(() => 0);
        await query('DELETE FROM run_network_logs WHERE run_id = ANY($1)', [ids]);
        await releaseForRuns(ids, 'networkLogs');   // no longer kept: off the organization's storage
      }
    }

    // 3. Pictures past their period: the files, and what the results say about them. A
    //    picture kept on the customer's own machine (`device`, served from their computer)
    //    is not ours to expire; one stored inline by a run in the browser is.
    if (days.screenshots != null) {
      const { rows } = await query(
        `SELECT DISTINCT r.id ${OF_ORG} AND ${RUN_AGE} < NOW() - ($2 || ' days')::interval
            AND EXISTS (SELECT 1 FROM run_results rr WHERE rr.run_id = r.id AND ${HAS_OUR_PICTURE})`, [org.id, String(days.screenshots)]);
      out.screenshotRuns = rows.length;
      if (!dryRun && rows.length) {
        for (const r of rows) out.screenshots += await deleteRunScreenshots(r.id).catch(() => 0);
        await query(
          `UPDATE run_results rr SET screenshot_path = NULL, screenshot_url = NULL, screenshot_storage = 'expired'
            WHERE rr.run_id = ANY($1) AND ${HAS_OUR_PICTURE}`, [rows.map(r => r.id)]);
        await releaseForRuns(rows.map(r => r.id), 'screenshots');
      }
    }

    // 4. Audit log entries past their period. A failure here never stops the sweep.
    out.auditEvents = await sweepAuditLog(org, { dryRun }).catch((err) => { log.error?.(`[retention] audit log sweep failed for ${org.name}: ${err.message}`); return 0; }) || 0;

    if (out.runs || out.networkLogs || out.screenshotRuns || out.auditEvents) {
      summary.push(out);
      log.log(`[retention] ${org.name}: ${dryRun ? 'would remove' : 'removed'} ${out.runs} runs, ${out.networkLogs} network logs, pictures of ${out.screenshotRuns} runs, ${out.auditEvents} audit log entries`);
    }
  }
  return summary;
}

// The object-storage keys of these runs' network logs (those kept there).
async function logKeys(runIds) {
  const { rows } = await query('SELECT storage_key FROM run_network_logs WHERE run_id = ANY($1) AND storage_key IS NOT NULL', [runIds]);
  return rows.map(r => r.storage_key);
}

// A result whose picture is on our side: a file path (runner disk or cloud), a cloud URL,
// or an inline picture; not a `device` picture served from the customer's computer.
const HAS_OUR_PICTURE = `(rr.screenshot_path IS NOT NULL
  OR (rr.screenshot_url IS NOT NULL AND (rr.screenshot_url LIKE 'data:%' OR COALESCE(rr.screenshot_storage, 'runner') <> 'device')))`;

let timer = null;
export function startRetentionSweeper(intervalMs = 24 * 3600 * 1000) {
  if (timer) return timer;
  const tick = () => sweepRetention().catch(err => console.error('[retention] sweep failed:', err.message));
  setTimeout(tick, 60_000).unref?.();            // first pass a minute after boot
  timer = setInterval(tick, intervalMs);
  timer.unref?.();
  return timer;
}
