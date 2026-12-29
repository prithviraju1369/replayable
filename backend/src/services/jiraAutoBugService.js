// Jira bugs for the failed tests of a batch, only when the person who starts it asks for them (owner's
// decision 2026-12-03: "create a defect if user gives permission before the run"). They tick it in the
// batch form and choose the space and kind of issue; each test of that batch that really fails gets a
// bug in Jira, made as them, related to its test's stories, as "Report a bug" makes one
// (services/jiraBugService.js createBug), in words nobody has to read first (lib/bugWords.js).
// Replayable does not follow the bug in Jira afterwards: its state is Jira's.
// The same for a scheduled test : a schedule
// lives in the desktop app, the choice here, for each person and test (schedule_jira_bugs); only the
// failed runs that person's schedule started after the choice was made, at most MOST.perScheduleDay
// bugs a day from one test's schedules.
//
// What must never happen, and what prevents it:
//  1. A bug nobody asked for. Only the runs of a batch whose starter asked, or that the schedule of a
//     person who asked for that test started (not a run started by hand), as them, in their space.
//  2. A bug for a run that did not really fail (the site refused it, nothing was checked, it did not
//     start). Only a run the traceability page calls failed gets one.
//  3. Several bugs for one failure. A run makes at most one (its own form id, createBug's
//     one-form-one-bug); the same test failing the same way again in the batch (another browser or
//     screen), or another test failing at the same step for the same reason on the same site, gets
//     none and names the bug that has it; and a test whose earlier bug for the same failure (another
//     batch, or made by hand) is still open in Jira gets none either. Jira is asked that once, as the
//     person who asked, when the bug would be made; nothing of its answer is kept but what the run
//     became. Done in Jira and failing the same way again is a regression: a new bug.
//  4. A flood. At most MOST.perBatch from one batch and MOST.perHour a workspace an hour; at the hour's
//     limit the rest wait for the next hour.
//  5. Anything typed, any value or anything a site answered in a bug nobody read. lib/bugWords.js.
//  6. Bugs in the name of somebody who could not act here today, or on a plan without it. mayActAs, and
//     the plan, when each bug is made.
import crypto from 'crypto';
import { query } from '../db/connection.js';
import { logger } from '../lib/log.js';
import { gridLabel } from '../lib/browserstack.js';
import { bugTextOf, causeOf } from '../lib/bugWords.js';
import { isSpace } from '../lib/jiraLines.js';
import { isIssueKey } from '../lib/jira.js';
import * as jira from './jiraService.js';
import { bugTypes, createBug } from './jiraBugService.js';
import { failureOf, runOutcome } from './traceabilityService.js';
import { MAX_BUGS } from '../lib/traceability.js';
import { mayActAs } from './jiraActAs.js';
import { STOPPED, stoppedWords } from '../lib/batchJiraBugs.js';
import { dashboardUrl } from './notificationService.js';

export const TIMES = { every: 60_000 };
export const MOST = { perHour: 20, perRound: 20, perBatch: 10, perScheduleDay: 5 };
const fail = (status, code, message) => Object.assign(new Error(message), { status, code });
const STOPS = ['JIRA_ENDED', 'JIRA_NOT_CONNECTED', 'JIRA_FIELDS', 'JIRA_TYPE', 'JIRA_FORBIDDEN', 'JIRA_SPACE', 'JIRA_NO_SITE', 'JIRA_OTHER_SITE', 'JIRA_DENIED', 'JIRA_ASK_ADMIN'];
// The same form id for a run every time: a try taken up again finds the bug the first one made. Keyed
// with a secret of the server, so nobody who knows a run id (it is in links, messages and reports) can
// take the form first.
const secret = () => process.env.SECRET_ENCRYPTION_KEY || process.env.AUTH_JWT_SECRET || '';
export const formOf = (orgId, runId) => { const h = crypto.createHmac('sha256', `autobug:${secret()}`).update(`${orgId}:${runId}`).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };

// ── Asking for them, when a batch starts ──────────────────────────────────────
/**
 * What a batch keeps when the person starting it asks for Jira bugs: who, the space and the kind of
 * issue (checked now, as them), and whether the picture of the failed step goes with each. A person signed in only (bugs are made as them).
 * → { by, space, type, typeName, picture }
 */
export async function askFor(orgId, auth, { space, typeId, picture = false } = {}) {
  if (auth?.type !== 'user' || auth.scope) throw fail(403, 'JIRA_BUGS_PERSON', 'Jira bugs are made as the person who starts the batch: start it signed in, in the dashboard.');
  if (!(await jira.availableTo(orgId))) throw fail(403, 'JIRA_OFF', 'Jira is not connected to this workspace.');
  if (!isSpace(space)) throw fail(400, 'JIRA_SPACE', 'Choose the Jira space for the bugs.');
  // Only a kind of issue Jira lets this person create in that space.
  const { types } = await bugTypes(orgId, auth.userId, space);
  const t = types.find(x => x.id === String(typeId));
  if (!t) throw fail(400, 'JIRA_TYPE', 'Choose a kind of issue Jira lets you create in that space.');
  // The screenshot only when it is asked for: a dashboard from before the choice does not say.
  return { by: auth.userId, space, type: t.id, typeName: t.name, picture: picture === true };
}

// ── Asking for them, for a scheduled test ────────────────────────────────────
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** This person's choices in this workspace: { sessionId, space, typeId, kind, picture, stopped } each. */
export async function scheduleAsks(orgId, userId) {
  const { rows } = await query(
    `SELECT s.session_id, s.ask, s.stopped FROM schedule_jira_bugs s JOIN sessions se ON se.id = s.session_id JOIN projects p ON p.id = se.project_id AND p.org_id = $1
      WHERE s.org_id = $1 AND s.user_id = $2 ORDER BY s.created_at`, [orgId, userId]);
  return rows.map(r => ({ sessionId: r.session_id, space: r.ask?.space ?? null, typeId: r.ask?.type ?? null, kind: r.ask?.typeName ?? null, picture: r.ask?.picture === true, stopped: stoppedWords(r.stopped) }));
}
/** A bug when a run this person's schedule starts of this test fails, from now on (checked as for a batch). */
export async function askForSchedule(orgId, auth, sessionId, body = {}) {
  const ok = typeof sessionId === 'string' && UUID.test(sessionId)
    && (await query('SELECT 1 FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = $1 AND p.org_id = $2', [sessionId, orgId])).rowCount > 0;
  if (!ok) throw fail(404, 'JIRA_NO_TEST', 'There is no such test.');
  const ask = await askFor(orgId, auth, body || {});
  await query(
    `INSERT INTO schedule_jira_bugs (session_id, user_id, org_id, ask) VALUES ($1, $2, $3, $4)
     ON CONFLICT (session_id, user_id) DO UPDATE SET org_id = EXCLUDED.org_id, ask = EXCLUDED.ask, stopped = NULL, created_at = NOW()`, [sessionId, auth.userId, orgId, JSON.stringify(ask)]);
  return (await scheduleAsks(orgId, auth.userId)).find(a => a.sessionId === sessionId) || null;
}
/** No more bugs from this person's scheduled runs of this test. → { removed } */
export async function endScheduleAsk(orgId, userId, sessionId) {
  if (typeof sessionId !== 'string' || !UUID.test(sessionId)) return { removed: false };
  const { rowCount } = await query('DELETE FROM schedule_jira_bugs WHERE session_id = $1 AND user_id = $2 AND org_id = $3', [sessionId, userId, orgId]);
  return { removed: rowCount > 0 };
}

// ── Making them ──────────────────────────────────────────────────────────────
let busy = false;
export async function round() {
  if (busy) return 0;
  busy = true;
  try {
    // Workspaces with a batch that asked and has a failed run not looked at; the ones waited longest first.
    const { rows } = await query(
      `SELECT j.org_id FROM jira_sites j
        WHERE EXISTS (SELECT 1 FROM run_batches b WHERE b.org_id = j.org_id AND b.jira_bugs IS NOT NULL AND b.jira_bugs_stopped IS NULL AND b.created_at > NOW() - interval '2 days'
                        AND EXISTS (SELECT 1 FROM runs r WHERE r.batch_id = b.id AND r.status = 'failed' AND r.autobug IS NULL))
           OR EXISTS (SELECT 1 FROM schedule_jira_bugs s JOIN runs r ON r.session_id = s.session_id
                       WHERE s.org_id = j.org_id AND s.stopped IS NULL AND r.triggered_by = 'schedule' AND r.status = 'failed' AND r.autobug IS NULL
                         AND r.completed_at > s.created_at AND r.completed_at > NOW() - interval '2 days'
                         AND EXISTS (SELECT 1 FROM jobs jb WHERE jb.run_id = r.id AND jb.requested_by = s.user_id))
        ORDER BY j.autobugs_checked_at NULLS FIRST LIMIT 50`);
    let made = 0;
    for (const { org_id } of rows) made += await bugsOf(org_id).catch((err) => { logger.warn('jira bugs of a batch failed', { orgId: org_id, error: err.code || err.name }); return 0; });
    return made;
  } finally { busy = false; }
}

/** The failed runs of a workspace's batches that asked for bugs, each a bug or the reason why not. → how many were made */
export async function bugsOf(orgId) {
  // One round of a workspace at a time, so the limits hold whatever runs it; a round that stopped on
  // its way gives it up after a while.
  // Each round has its own token, renews it before each run, and gives back only its own.
  const mine = crypto.randomUUID();
  const { rowCount } = await query(
    "UPDATE jira_sites SET autobugs_round = $2, autobugs_round_until = NOW() + interval '5 minutes' WHERE org_id = $1 AND (autobugs_round_until IS NULL OR autobugs_round_until < NOW())", [orgId, mine]);
  if (!rowCount) return 0;
  const still = async () => (await query("UPDATE jira_sites SET autobugs_round_until = NOW() + interval '5 minutes' WHERE org_id = $1 AND autobugs_round = $2", [orgId, mine])).rowCount > 0;
  try { return await oneRound(orgId, still); } finally {
    await query('UPDATE jira_sites SET autobugs_round = NULL, autobugs_round_until = NULL, autobugs_checked_at = NOW() WHERE org_id = $1 AND autobugs_round = $2', [orgId, mine]);
  }
}
/** What one run becomes, replaced in the tests only: (run, theRealOne) → 'made' | 'next' | 'stop' */
export const each = { run: null };
async function oneRound(orgId, still) {
  if (!(await jira.availableTo(orgId))) return 0;
  // The runs of batches that asked, and the runs a schedule started of a test whose scheduler asked
  // (`asker`): the job of the run asked for by that same person.
  const { rows: runs } = await query(
    `SELECT * FROM (
       SELECT r.id, r.session_id, r.batch_id, NULL::uuid AS asker, b.jira_bugs AS ask, b.created_at AS asked_at, r.completed_at FROM runs r JOIN run_batches b ON b.id = r.batch_id
        WHERE b.org_id = $1 AND b.jira_bugs IS NOT NULL AND b.jira_bugs_stopped IS NULL AND b.created_at > NOW() - interval '2 days'
          AND r.status = 'failed' AND r.autobug IS NULL AND r.completed_at IS NOT NULL
       UNION ALL
       SELECT r.id, r.session_id, NULL::uuid, s.user_id, s.ask, s.created_at, r.completed_at
         FROM schedule_jira_bugs s JOIN runs r ON r.session_id = s.session_id JOIN sessions se ON se.id = r.session_id JOIN projects p ON p.id = se.project_id AND p.org_id = $1
        WHERE s.org_id = $1 AND s.stopped IS NULL AND r.triggered_by = 'schedule' AND r.batch_id IS NULL AND r.status = 'failed' AND r.autobug IS NULL
          AND r.completed_at IS NOT NULL AND r.completed_at > s.created_at AND r.completed_at > NOW() - interval '2 days'
          AND EXISTS (SELECT 1 FROM jobs jb WHERE jb.run_id = r.id AND jb.requested_by = s.user_id)
     ) x ORDER BY completed_at, id LIMIT $2`, [orgId, MOST.perRound]);
  const mark = (runId, what, cause = null) => query('UPDATE runs SET autobug = $2, autobug_cause = $3, autobug_at = NOW() WHERE id = $1 AND autobug IS NULL', [runId, String(what).slice(0, 60), cause]);
  // What is wrong with the person who asked, or with their choice, stops that batch's bugs (or that
  // scheduled test's); the others go on.
  const stopped = new Set();
  const keyOf = (run) => (run.batch_id ? `batch:${run.batch_id}` : `schedule:${run.session_id}:${run.asker}`);
  const stop = async (run, code) => {
    stopped.add(keyOf(run));
    if (run.batch_id) await query('UPDATE run_batches SET jira_bugs_stopped = $2 WHERE id = $1 AND jira_bugs_stopped IS NULL', [run.batch_id, code]);
    else await query('UPDATE schedule_jira_bugs SET stopped = $3 WHERE session_id = $1 AND user_id = $2 AND stopped IS NULL', [run.session_id, run.asker, code]);
  };
  const oneRun = async (run) => {
    if (stopped.has(keyOf(run))) return 'next';
    const ask = run.ask && typeof run.ask === 'object' ? run.ask : null;
    if (!ask?.by || !ask.space || !ask.type || (run.asker && ask.by !== run.asker)) { await stop(run, 'NOT_A_MEMBER'); return 'next'; }
    const why = await mayActAs(orgId, ask.by, run.asked_at);
    if (why) { await stop(run, why); return 'next'; }
    const { rows: [{ n }] } = await query(
      `SELECT count(*)::int AS n FROM runs r JOIN sessions se ON se.id = r.session_id JOIN projects p ON p.id = se.project_id WHERE p.org_id = $1 AND r.autobug LIKE 'MADE:%' AND r.autobug_at > NOW() - interval '1 hour'`, [orgId]);
    if (n >= MOST.perHour) return 'stop';
    if ((await runOutcome(run.id)) !== 'failed') { await mark(run.id, 'NOT_A_FAILURE'); return 'next'; }
    const { rows: [t] } = await query(
      `SELECT se.title, se.test_case_key, se.meta->'stories' AS stories, COALESCE(e.name, r.environment_name) AS environment, r.grid, r.device_profile, r.dataset_row_id
         FROM runs r JOIN sessions se ON se.id = r.session_id LEFT JOIN environments e ON e.id = r.environment_id WHERE r.id = $1`, [run.id]);
    const { rows: results } = await query(
      `SELECT rr.sequence, rr.status, rr.error_message, rr.page_url, COALESCE(rr.action_snapshot->>'action_type', a.action_type) AS action_type, COALESCE(rr.action_snapshot->>'value', a.value) AS value,
              COALESCE(rr.action_snapshot->>'url', a.url) AS url, COALESCE(rr.action_snapshot->>'locator_value_1', a.locator_value_1) AS locator_value_1, rr.action_snapshot->'code'->>'shown' AS shown,
              COALESCE(rr.action_snapshot->'visual_check_data', to_jsonb(a)->'visual_check_data') AS visual_check_data,
              (SELECT array_agg(x.v ORDER BY x.i) FROM (SELECT i, COALESCE(rr.action_snapshot, to_jsonb(a))->>('locator_value_' || i) AS v FROM generate_series(1, 7) i) x WHERE x.v IS NOT NULL) AS locators
         FROM run_results rr LEFT JOIN actions a ON a.id = rr.action_id WHERE rr.run_id = $1 ORDER BY rr.sequence`, [run.id]);
    const words = bugTextOf({ test: t.title, testCase: t.test_case_key, stories: Array.isArray(t.stories) ? t.stories : [], results, environment: t.environment, browser: gridLabel(t.grid) || 'Chromium', device: t.device_profile && t.device_profile !== 'desktop' ? t.device_profile : null, withRow: !!t.dataset_row_id, runUrl: `${dashboardUrl()}/runs/${run.id}/results` });
    if (!words) { await mark(run.id, 'NOT_A_FAILURE'); return 'next'; }
    // This test failing the same way earlier in this batch (another browser or screen): that bug's.
    const failure = await failureOf(run.id);
    const { rows: [same] } = !run.batch_id ? { rows: [] } : await query(
      `SELECT b.bug_key FROM test_bugs b JOIN runs r2 ON r2.id = b.run_id WHERE r2.batch_id = $1 AND b.session_id = $2 AND b.found->>'failure' = $3 LIMIT 1`, [run.batch_id, run.session_id, failure]);
    if (same) { await mark(run.id, `DUPLICATE:${same.bug_key}`); return 'next'; }
    // Another test of this batch, the same step failing for the same reason on the same site: most
    // often one cause (the site down, a sign-in broken), so no bug for each test.
    const cause = causeOf(results);
    const { rows: [like] } = cause == null || !run.batch_id ? { rows: [] } : await query(
      "SELECT substr(autobug, 6) AS key FROM runs WHERE batch_id = $1 AND autobug_cause = $2 AND autobug LIKE 'MADE:%' LIMIT 1", [run.batch_id, cause]);
    if (like) { await mark(run.id, `SAME_AS:${like.key}`); return 'next'; }
    // This test's latest bug for the same failure, from another batch or made by hand, still open in Jira.
    const { rows: [earlier] } = await query(
      'SELECT bug_key FROM test_bugs WHERE session_id = $1 AND found->>\'failure\' = $2 ORDER BY created_at DESC LIMIT 1', [run.session_id, failure]);
    if (earlier && isIssueKey(earlier.bug_key)) {
      let open;
      try { open = await stillOpen(orgId, ask.by, earlier.bug_key, run.session_id); } catch (err) { return afterJira(err, run); }
      if (open) { await mark(run.id, `STILL_OPEN:${earlier.bug_key.trim().toUpperCase()}`); return 'next'; }
    }
    if (run.batch_id) {
      const { rows: [{ b }] } = await query("SELECT count(*)::int AS b FROM runs WHERE batch_id = $1 AND autobug LIKE 'MADE:%'", [run.batch_id]);
      if (b >= MOST.perBatch) { await mark(run.id, 'BATCH_FULL'); return 'next'; }
    } else {
      // A schedule runs again and again: so many a day from one test's scheduled runs.
      const { rows: [{ d }] } = await query("SELECT count(*)::int AS d FROM runs WHERE session_id = $1 AND triggered_by = 'schedule' AND autobug LIKE 'MADE:%' AND autobug_at > NOW() - interval '1 day'", [run.session_id]);
      if (d >= MOST.perScheduleDay) { await mark(run.id, 'SCHEDULE_FULL'); return 'next'; }
    }
    // A test names so many bugs at most: one it could not note would be made again each time.
    const { rows: [{ k }] } = await query('SELECT count(*)::int AS k FROM test_bugs WHERE session_id = $1', [run.session_id]);
    if (k >= MAX_BUGS) { await mark(run.id, 'TEST_FULL'); return 'next'; }
    try {
      const r = await createBug(orgId, ask.by, { formId: formOf(orgId, run.id), sessionId: run.session_id, runId: run.id, space: ask.space, typeId: ask.type, title: words.title, text: words.text, picture: ask.picture === true });
      await mark(run.id, `MADE:${r.key}`, cause); return 'made';
    } catch (err) { return afterJira(err, run); }
  };
  // What is wrong with the person or their choice stops that batch; Jira down, or our share of its
  // limit used, waits for the next round; a try of this run on its way, or an answer we cannot be sure
  // of, waits too, and the others go on; anything else is this run's own, noted, and the others go on:
  // one run never holds the rest back.
  const afterJira = async (err, run) => {
    if (STOPS.includes(err.code)) { await stop(run, err.code === 'JIRA_SPACE' ? 'JIRA_TYPE' : err.code); return 'next'; }
    if (['JIRA_DOWN', 'JIRA_LIMIT', 'JIRA_OFF'].includes(err.code)) return 'stop';
    if (['JIRA_BUSY', 'JIRA_UNSURE'].includes(err.code)) return 'next';
    if (err.code === 'JIRA_NOT_A_FAILURE' || err.code === 'JIRA_NO_RUN') { await mark(run.id, 'NOT_A_FAILURE'); return 'next'; }
    await mark(run.id, `NOT_MADE:${/^JIRA_[A-Z_]{1,30}$/.test(err.code || '') ? err.code : 'ERROR'}`); return 'next';
  };
  let made = 0;
  for (const run of runs) {
    if (!(await still())) break;
    // Whatever goes wrong with one run is that run's own: noted, and the others go on.
    let next;
    try { next = await (each.run ? each.run(run, oneRun) : oneRun(run)); } catch (err) {
      logger.warn('jira bug of a run failed', { orgId, runId: run.id, error: err.code || err.name });
      await mark(run.id, 'NOT_MADE:ERROR').catch(() => {}); continue;
    }
    if (next === 'stop') break;
    if (next === 'made') made += 1;
  }
  return made;
}

/**
 * Is this bug still open in Jira, as this person sees it? Asked once, when a bug for the same failure
 * would be made. One Jira does not show them (removed, or out of their sight) counts as not open: a new
 * one is made that they can see. → true | false; throws JIRA_UNSURE when the answer cannot be read.
 */
export async function stillOpen(orgId, userId, key, sessionId = null) {
  const k = String(key).trim().toUpperCase();
  const r = await jira.callAutomatic(orgId, userId, { share: 'bugs', method: 'POST', path: '/rest/api/3/issue/bulkfetch', body: { issueIdsOrKeys: [k], fields: ['status'] }, most: 2, cost: (d) => 1 + (Array.isArray(d?.issues) ? Math.min(d.issues.length, 1) : 0) });
  if (r.status !== 200 || !Array.isArray(r.data?.issues)) throw fail(502, 'JIRA_UNSURE', 'Jira did not say whether the earlier bug is open.');
  // A moved issue answers under its new key: still the same bug.
  const i = r.data.issues.length === 1 ? r.data.issues[0] : r.data.issues.find(x => String(x?.key || '').toUpperCase() === k);
  if (!i) return false;
  // Jira's own number of a bug made before it was kept: Zephyr links an issue by it.
  if (sessionId && r.row?.cloud_id && /^\d{1,18}$/.test(String(i.id ?? ''))) await query('UPDATE test_bugs SET issue_id = $3, issue_site = $4 WHERE session_id = $1 AND bug_key = $2 AND (issue_id IS NULL OR issue_site IS DISTINCT FROM $4)', [sessionId, k, String(i.id), r.row.cloud_id]).catch(() => {});
  const category = i?.fields?.status?.statusCategory?.key;
  if (typeof category !== 'string') throw fail(502, 'JIRA_UNSURE', 'Jira did not say whether the earlier bug is open.');
  return category !== 'done';
}

export function startAutoBugs() {
  if (!jira.available()) return;
  setInterval(() => { round().catch((err) => logger.warn('jira bugs round failed', { error: err.name })); }, TIMES.every).unref();
}
