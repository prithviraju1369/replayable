import { codeForReader, cleanLearned, kindOfSelector } from '../lib/codeImport/stepCode.js';
import { withHandoverApp, withGroupApp, settleAfter } from './runOrderService.js';
import { sanitizeFrameChain } from '../lib/frameChain.js';
import { pageAddress } from '../lib/pageAddress.js';
import { query } from '../db/connection.js';
import { withoutStepToken, stepsWithoutTokens, withDesignChoice, withCheckFile } from '../lib/figma.js';
import { neededApp, neededAppFor, tooOldFor } from '../lib/stepVersions.js';
import { keptFailWhen } from '../lib/failWhen.js';
import { isOutdatedEngineFailure, outdatedEngineMessage } from '../lib/outdatedEngine.js';
import { storeInlineScreenshot, offloadRunScreenshots, runScreenshotBytesOnDisk, isS3Configured, removeScreenshot } from './storageService.js';
import { getDeviceProfile, DEFAULT_DEVICE } from '../lib/devices.js';
import { sanitizeViewport } from '../lib/frameChain.js';
import { config } from '../config.js';
import * as runBatchService from './runBatchService.js';
import * as notificationService from './notificationService.js';
import * as usageService from './usageService.js';
import { jobStepDelay } from '../lib/stepDelay.js';
import { gridCredentialOutcome } from '../lib/browserstack.js';
import { substituteVariables, stepsThatRun } from '../lib/variables.js';
import { placeNames } from '../lib/selectorVariables.js';
import { testScope, routeJob } from '../lib/runRoute.js';
import { marksOfRun, judgeExpected, judgedRow, marksToKeep, markOf } from '../lib/expectedFailure.js';
import { checkStepSql } from '../lib/runCounts.js';

export async function createRun(sessionId, triggeredBy, environmentId, batchId = null, deviceProfile = DEFAULT_DEVICE, execution = null, { grid = null, matrixId = null, expectedSteps = null, stepsHash = null, recordedSize = false, made = null, startedBy = null } = {}) {
  // `execution` is normally stamped by the worker that leases the job (jobService.markRunning);
  // a browser run has no job, so it is set at creation. `grid` is the cross-browser target
  // (lib/browserstack.js gridRunColumn, no credentials) and `matrixId` groups the runs
  // started together across several browsers.
  // `recordedSize`: the caller named no device, so the run takes the size the test was
  // recorded at (sessions.viewport → runs.viewport), when the test has one. A device the
  // caller did name always wins: the column stays NULL and the profile's own size is used.
  // `made`: the values the run made up for itself, as the run page may say them
  // (runVariables.prepareRun; lib/generatedValues.js madeForReader). Null: it made none.
  // `startedBy`: the signed-in person who started it (a user id; migration 132), so that a run in
  // their own browser, which has no job, still says who started it. Null: a key, a schedule, a batch.
  const result = await query(
    `INSERT INTO runs (session_id, status, triggered_by, environment_id, batch_id, device_profile, execution, grid, matrix_id, expected_steps, viewport, steps_hash, environment_name, made, started_by)
     VALUES ($1, 'queued', $2, $3, $4, $5, $6, $7, $8, $9, CASE WHEN $10::boolean THEN (SELECT viewport FROM sessions WHERE id = $1) END, $11, (SELECT name FROM environments WHERE id = $3), $12::jsonb, $13)
     RETURNING id, session_id, status, triggered_by, environment_id, batch_id, device_profile, execution, grid, matrix_id, expected_steps, viewport, started_at, completed_at`,
    [sessionId, triggeredBy || 'dashboard', environmentId || null, batchId, deviceProfile || DEFAULT_DEVICE, execution, grid ? JSON.stringify(grid) : null, matrixId, expectedSteps,
      recordedSize === true && (deviceProfile || DEFAULT_DEVICE) === DEFAULT_DEVICE, stepsHash, madeColumn(made), startedBy || null]
  );
  return result.rows[0];
}

// The steps a run was made of (lib/stepHash.js), for one that is created before they are read.
export async function keepStepsHash(runId, stepsHash) { await query('UPDATE runs SET steps_hash = $2 WHERE id = $1', [runId, stepsHash ?? null]); }
// The values a run made up, for one that is created before its values are (a batch's runs:
// runBatchService.runOneBatchedSession prepares each after it exists).
export async function keepMade(runId, made) { await query('UPDATE runs SET made = $2::jsonb WHERE id = $1', [runId, madeColumn(made)]); }
// What is written: only the two parts madeForReader gives, as texts. Never anything else of a run's values.
export function madeColumn(made) {
  if (!made || typeof made !== 'object') return null;
  const texts = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' && !Array.isArray(o) ? o : {}).filter(([k, v]) => /^[A-Z][A-Z0-9_]{0,99}$/.test(k) && typeof v === 'string').map(([k, v]) => [k, v.slice(0, 500)]));
  const shown = texts(made.shown), hidden = texts(made.hidden);
  return Object.keys(shown).length || Object.keys(hidden).length ? JSON.stringify({ shown, hidden }) : null;
}

// The device a job is sent out with: the run's profile, at the test's recorded size when
// the run carries one (see createRun). The runner needs no change for it: a profile
// without a Playwright descriptor is its viewport (runner/src/engine/devices.js).
export function jobDevice(run) {
  const profile = getDeviceProfile(run.device_profile);
  const size = sanitizeViewport(run.viewport);
  if (!profile || !size || profile.playwright || profile.id !== DEFAULT_DEVICE) return profile;
  return { ...profile, viewport: size, recordedSize: true };
}

import * as jobService from './jobService.js';

// EXECUTION_MODE=queue (default): the run becomes a job that a worker leases.
// EXECUTION_MODE=push: legacy — POST the job straight to RUNNER_URL.
// `execution` chooses the pool: 'local' (org's own workers), 'hosted', or 'auto'
// (local when one of the org's workers is online, otherwise hosted).
// Only the variables a session actually references leave the backend. A laptop or CI
// worker never sees the rest of the environment.
export function scopeVariables(actions, variables = {}) {
  const referenced = new Set();
  const re = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;
  // A step that is turned off is left out of the run: its values (a password) stay here.
  for (const a of stepsThatRun(actions)) {
    for (const n of placeNames(a)) referenced.add(n);
    for (const field of ['value', 'url']) {
      const text = a?.[field];
      if (typeof text !== 'string') continue;
      let m; while ((m = re.exec(text))) referenced.add(m[1]);
    }
    // A step that came from code may look for a value of the run (code.locator, code.to).
    if (a?.code && typeof a.code === 'object') for (const part of [a.code.locator, a.code.to]) if (part) for (const m of JSON.stringify(part).matchAll(re)) referenced.add(m[1]);
  }
  const out = {};
  for (const k of referenced) if (Object.prototype.hasOwnProperty.call(variables, k)) out[k] = variables[k];
  return out;
}

// `engine` (firefox | webkit; Chromium when absent) is the built-in Playwright engine the
// worker launches; `grid` is a BrowserStack session instead. A built-in engine is an
// ordinary run on our runner: hosted minutes and the allowance apply to it as to Chromium.
// `requestedBy`: the person who asked (null for an organization key); their own computer
// is the first choice and, for a site on their own machine, the only one (lib/runRoute.js).
// `fromComputer`: the name of their computer the run was started on, when it was started
// inside the desktop app (jobService.enqueue).
// `order` (services/runOrderService.js): { handOn: the run keeps what the next one starts from;
// waitFor: the run id this run waits for and starts from }.
export async function dispatchRun(run, actions, figmaConfig, basicAuth, variables = {}, { orgId = null, execution = 'auto', requestHeaders = null, proxy = null, grid = null, browserSettings = null, engine = null, stepDelayMs = 0, requestedBy = null, fromComputer = null, order = null, pinnedWorkerId = null } = {}) {
  requestedBy = UUID.test(String(requestedBy || '')) ? requestedBy : null;
  // Read before the variables are narrowed and the steps leave: the addresses the test visits.
  const scope = testScope(substituteVariables(actions, variables));
  // Run-wide request headers (HEADER_* environment variables) are extracted before the
  // variables are narrowed to the ones the steps reference.
  requestHeaders = requestHeaders && Object.keys(requestHeaders).length ? requestHeaders : null;
  variables = scopeVariables(actions, variables);
  // The number of steps this run was sent out with: fewer results than this at the end
  // means steps went missing, and the run is not shown as passed (finalVerdict). And the known
  // faults of those steps (lib/expectedFailure.js): what the run is judged by when it ends.
  await query('UPDATE runs SET expected_steps = $2, expected_failure = $3 WHERE id = $1', [run.id, actions.length, keptMarksJson(actions)]);
  // The test's own "Fail a step when the page…" (sessions.fail_when, lib/failWhen.js). For a test that
  // runs another test's steps it is the setting of the test being run, for all of them: the steps
  // are one flat list by now (lib/includedTests.js). Handed to the engine only when a box is ticked,
  // so the job of every test of today is what it was.
  const { rows: [own] } = await query('SELECT s.fail_when, s.design_compare FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.id = $1', [run.id]);
  const failWhen = keptFailWhen(own?.fail_when);
  // What each design check compares is written into it here (its own choice, else this
  // test's "What this test compares"), and the token travels with the file older engines need.
  actions = withDesignChoice(actions, own?.design_compare);
  figmaConfig = withCheckFile(figmaConfig, actions);
  if ((process.env.EXECUTION_MODE || 'queue') === 'push') {
    return queueRunToRunner(run, actions, figmaConfig, basicAuth, variables, requestHeaders, proxy, browserSettings, failWhen);
  }
  const resolvedOrgId = orgId || (await query('SELECT p.org_id FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id WHERE r.id = $1', [run.id])).rows[0]?.org_id;
  if (!resolvedOrgId) throw new Error('Cannot resolve organization for run');
  // What may take the job: the organization's computers first, then the server's own runners
  // when nothing of theirs can (lib/runRoute.js).
  const routing = { execution: ['local', 'hosted'].includes(execution) ? execution : 'auto', hostedFeature: true, cloudAllowed: true, sharing: true, scope, proxy: !!proxy, requestedBy };
  const route = routeJob(routing);
  // What the steps need, and the test's own "Fail a step when the page…" (above): the same rule as
  // GET /run-route, so that the test page says where it runs and the run goes there.
  const minApp = neededAppFor(substituteVariables(actions, variables), { filled: true, failWhen, written: actions });
  // A run that hands on or starts from another needs an app that does (services/runOrderService.js).
  // A test of a batch plan's group (order.group = { key, pos, last }) runs on the computer that ran the
  // group so far, in its browser (runner engine/groupSession.js): nothing is handed through here.
  const group = order?.group && typeof order.group.key === 'string' ? order.group : null;
  const ordered = !!(order && (order.handOn || order.waitFor || group));
  const appNeeded = group ? withGroupApp(minApp) : ordered ? withHandoverApp(minApp) : minApp;
  if (ordered) await query('UPDATE runs SET hand_on = $2, handover_from = $3, group_key = $4, group_pos = $5 WHERE id = $1', [run.id, !group && order.handOn === true, order.waitFor || null, group ? group.key : null, group ? group.pos : null]);
  const { kindRequired, ownOnly } = route;
  const payload = {
    runId: run.id,
    sessionId: run.session_id,
    // No step carries a Figma token of its own: the project's (figmaConfig) is the only one.
    actions: stepsWithoutTokens(actions),
    figmaConfig,
    basicAuth,
    variables,
    device: jobDevice(run),
    ...(requestHeaders ? { requestHeaders } : {}),
    ...(proxy ? { proxy } : {}),
    ...(browserSettings ? { browserSettings } : {}),
    ...(grid ? { grid } : {}),
    ...(engine && engine !== 'chromium' ? { engine } : {}),
    ...(appNeeded ? { minApp: appNeeded } : {}),
    // A test of a batch plan's group: goes on in the browser of the group's test before it (runner groupSession.js).
    ...(group ? { keep: { key: group.key, pos: group.pos, last: !!group.last } } : {}),
    ...(failWhen ? { failWhen } : {}),
    // Replay speed: a pause after each step, only in a job that nothing but the
    // organization's own computers can take (lib/stepDelay.js).
    ...(jobStepDelay(stepDelayMs, { kindRequired, grid }) ? { stepDelayMs: jobStepDelay(stepDelayMs, { kindRequired, grid }) } : {}),
    callbackUrl: process.env.CALLBACK_URL || `http://localhost:${config.port}`,
  };
  const job = await jobService.enqueue({ orgId: resolvedOrgId, runId: run.id, payload, kindRequired, requestedBy, ownOnly, fromComputer, waiting: !!order?.waitFor, pinnedWorkerId });
  // The run it waits for may have ended already.
  if (order?.waitFor) await settleAfter(order.waitFor);
  return job;
}

export async function queueRunToRunner(run, actions, figmaConfig, basicAuth, variables = {}, requestHeaders = null, proxy = null, browserSettings = null, failWhen = null) {
  const response = await fetch(`${config.runnerUrl}/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.RUNNER_KEY}` },
    body: JSON.stringify({
      runId: run.id,
      sessionId: run.session_id,
      actions: stepsWithoutTokens(actions),
      figmaConfig,
      basicAuth,
      variables,
      device: jobDevice(run),
      ...(requestHeaders ? { requestHeaders } : {}),
      ...(proxy ? { proxy } : {}),
      ...(browserSettings ? { browserSettings } : {}),
      ...(failWhen ? { failWhen } : {}),
      callbackUrl: process.env.CALLBACK_URL || `http://localhost:${config.port}`,
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Runner returned ${response.status}: ${err}`);
  }

  return response.json();
}

// The copy of the known faults a run is sent out with (runs.expected_failure), as stored: null for none.
const keptMarksJson = (actions) => { const kept = marksToKeep(actions); return kept ? JSON.stringify(kept) : null; };

// A run the engine calls "completed" is only that when every step it was sent out with
// reported a result. Results can go missing (a rejected post, a worker that died between
// steps); such a run must not look green.
// `marks`: what its results say of the known faults of its steps (lib/expectedFailure.js
// marksOfRun), null for every other run: it is judged as before. Such a run is judged also when
// the engine says failed: a step with a known fault that failed is what it expects. Not one that
// broke (`broke`: the engine said why, so it did not run to its end) or whose steps went missing.
export function finalVerdict(status, { expected = null, reported = 0, marks = null, broke = false } = {}) {
  if (status !== 'completed' && !(status === 'failed' && marks)) return { status, reason: null };
  if (expected != null && reported < expected) {
    if (status === 'failed') return { status, reason: null };
    return {
      status: 'failed',
      reason: reported === 0
        ? `No step reported a result (${expected} expected)`
        : `Only ${reported} of ${expected} steps reported a result`,
    };
  }
  if (!marks) return { status, reason: null };
  if (broke) return { status: 'failed', reason: null };
  return judgeExpected(marks, status);
}
// What is known of the results a run with known faults is judged by. What it means is said in one
// place, for the platform and for the command line alike: lib/knownFaultJudge.js judgedRow (which
// steps the test itself left out this time: an optional step that was not shown, a step of a block
// whose condition did not hold).
export const JUDGED_RESULTS = `SELECT rr.sequence, rr.status,
            COALESCE(rr.visual_comparison ? 'blocked', false) AS blocked, COALESCE(rr.visual_comparison ? 'sessionEnded', false) AS ended,
            COALESCE(rr.visual_comparison ? 'notShown', false) AS "saidNotShown",
            CASE WHEN jsonb_typeof(rr.visual_comparison) = 'object' THEN COALESCE(rr.visual_comparison->>'kind', '') ELSE '' END AS kind,
            COALESCE((rr.action_snapshot->>'only_if_shown')::boolean, false) AS optional,
            LEFT(COALESCE(rr.error_message, ''), 40) AS message
       FROM run_results rr WHERE rr.run_id = $1`;
/**
 * How a run that ends with `requestedStatus` is judged → { status, reason } (finalVerdict). The same
 * judge decides whether a failed run is tried again (routes/runs.js retryFailedRun): a run that ends
 * amber, a known fault, is not.
 */
export async function judgeRun(id, requestedStatus, failureReason = null) {
  const { rows: [run] } = await query(
    `SELECT r.expected_steps AS expected, r.expected_failure AS copy, (SELECT COUNT(*)::int FROM run_results rr WHERE rr.run_id = r.id) AS reported FROM runs r WHERE r.id = $1`, [id]);
  if (!run) return { status: requestedStatus, reason: null };
  const marks = run.copy ? marksOfRun(run.copy, (await query(JUDGED_RESULTS, [id])).rows.map(judgedRow)) : null;
  return finalVerdict(requestedStatus, { expected: run.expected, reported: run.reported, marks, broke: requestedStatus === 'failed' && !!sanitizeFailureReason(failureReason) });
}

// Fails a run that has not finished, with the reason shown on the run page.
export function failRun(runId, reason) {
  return jobService.failRunIfUnfinished(runId, reason);
}

// What a worker may say about why a run failed: one short line of plain text.
export function sanitizeFailureReason(value) {
  if (typeof value !== 'string') return null;
  const text = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);
  return text || null;
}

// `failureReason` (from the worker, with a `failed` status) is kept only when the run has
// no reason yet: the first cause recorded stays.
export async function updateRunStatus(id, requestedStatus, { grid = null, failureReason = null, screen = null } = {}) {
  let status = requestedStatus;
  let reason = requestedStatus === 'failed' ? sanitizeFailureReason(failureReason) : null;
  if (requestedStatus === 'completed' || requestedStatus === 'failed') {
    const judged = await judgeRun(id, requestedStatus, failureReason);
    status = judged.status;
    // The engine's own reason stays where the judge has none and the run failed all the same.
    reason = judged.reason ?? (status === 'failed' ? reason : null);
  }
  const timeField = status === 'running' ? 'started_at' : status === 'completed' || status === 'failed' ? 'completed_at' : null;
  const timeClause = timeField ? `, ${timeField} = NOW()` : '';
  const final = status === 'completed' || status === 'failed';
  // Remembered so a repeated final update (a retry, the reaper) does not notify twice.
  const previous = final ? (await query('SELECT status FROM runs WHERE id = $1', [id])).rows[0]?.status : null;

  // The runner reports the remote session it got (id, links) as it learns them; merged into
  // the grid column, which keeps the target chosen at creation.
  const params = [id, status];
  let gridClause = '';
  if (grid && typeof grid === 'object') { params.push(JSON.stringify(sanitizeGridPatch(grid))); gridClause = `, grid = COALESCE(grid, '{}'::jsonb) || $${params.length}::jsonb`; }
  let reasonClause = '';
  if (reason) { params.push(reason); reasonClause = `, failure_reason = COALESCE(failure_reason, $${params.length})`; }
  // The window of a run in the person's own browser, as their recorder reports it (screenOf): kept once,
  // and only for such a run (of any other run this column says "at the size the test was recorded at").
  const window_ = sanitizeViewport(screen);
  if (window_) { params.push(JSON.stringify(window_)); gridClause += `, viewport = CASE WHEN execution = 'browser' THEN COALESCE(viewport, $${params.length}::jsonb) ELSE viewport END`; }
  const result = await query(
    `UPDATE runs SET status = $2${timeClause}${gridClause}${reasonClause} WHERE id = $1 AND stopped_at IS NULL
     RETURNING id, session_id, status, triggered_by, batch_id, started_at, completed_at, grid, matrix_id, expected_steps, failure_reason, retried`,
    params
  );
  const run = result.rows[0] || null;
  // BrowserStack turned the stored key away, or took it: remembered on the organization
  // so Settings can say "enter them again". Never changes the run's own answer.
  if (run) noteGridCredentials(run).catch(err => console.error('BrowserStack credential note failed:', err.message));
  // The AI summary, when the test, its batch or the workspace asks for one: queued here,
  // written by the worker (runAiService). Once per run, like the notification below.
  if (run && final && previous !== 'completed' && previous !== 'failed') {
    import('./runAiService.js').then(m => m.enqueueForRun(run.id)).catch(() => {});
    // The run's pictures leave the server's disk for object storage (where configured).
    // Measured first: a cloud run's pictures were written straight to that disk, so this
    // is where they start counting as storage the organization keeps.
    const onDisk = runScreenshotBytesOnDisk(run.id);
    if (onDisk > 0) usageService.keepForRun(run.id, { screenshotBytesAtLeast: onDisk }).catch(err => console.error('storage record failed:', err.message));
    offloadRunScreenshots(run.id).catch(err => console.error('screenshot offload failed:', err.message));
  }
  // What waited for this run is queued or skipped (services/runOrderService.js), before its batch
  // is rolled up; and the handover this run started from goes when nothing else needs it.
  if (run && final) {
    const order = await import('./runOrderService.js');
    await order.settleAfter(run.id).catch(err => console.error('[order] settle failed:', err.message));
    await order.afterDependentEnded(run.id).catch(() => {});
  }
  if (run && run.batch_id && final) {
    await runBatchService.maybeCompleteBatch(run.batch_id);
  } else if (run && final && previous !== 'completed' && previous !== 'failed') {
    notificationService.notifyRunFinished(run.id).catch(err => console.error('Slack notification failed:', err.message));
  }
  return run;
}

// settings.browserstack_refused_at: set when a run failed because BrowserStack refused the
// stored credentials, removed when a session opens with them (and by a save, routes/grid.js).
// Returns what it concluded ('refused' | 'accepted' | null).
export async function noteGridCredentials(run) {
  const outcome = gridCredentialOutcome(run);
  if (!outcome) return null;
  const OF_RUN = `FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = $1 AND o.id = p.org_id`;
  if (outcome === 'refused') {
    // Only while credentials are stored, and the first refusal's time stays.
    await query(`UPDATE organizations o SET settings = COALESCE(o.settings, '{}'::jsonb) || jsonb_build_object('browserstack_refused_at', to_jsonb(NOW()))
                 ${OF_RUN} AND o.settings ? 'browserstack_access_key_enc' AND NOT (o.settings ? 'browserstack_refused_at')`, [run.session_id]);
  } else {
    await query(`UPDATE organizations o SET settings = o.settings - 'browserstack_refused_at' ${OF_RUN} AND o.settings ? 'browserstack_refused_at'`, [run.session_id]);
  }
  return outcome;
}

// Only the fields a runner may report about the remote session; never credentials.
// `note` is a sentence about the run the page shows next to the browser (for example that
// the environment's proxy is not used on BrowserStack).
const GRID_PATCH_FIELDS = ['sessionId', 'sessionUrl', 'publicUrl', 'videoUrl', 'browserVersion', 'remoteStatus', 'networkChecks', 'note'];
export function sanitizeGridPatch(grid) {
  const out = {};
  for (const k of GRID_PATCH_FIELDS) {
    if (grid[k] === undefined || grid[k] === null) continue;
    // Link fields are shown as links (and opened by the desktop app): https only, or dropped.
    if (/url$/i.test(k) && !/^https:\/\//i.test(String(grid[k]))) continue;
    out[k] = typeof grid[k] === 'boolean' ? grid[k] : String(grid[k]).slice(0, 1000);
  }
  return out;
}

export async function mergeRunGrid(runId, grid) {
  const patch = sanitizeGridPatch(grid || {});
  if (Object.keys(patch).length === 0) return null;
  const { rows } = await query(`UPDATE runs SET grid = COALESCE(grid, '{}'::jsonb) || $2::jsonb WHERE id = $1 RETURNING id, grid`, [runId, JSON.stringify(patch)]);
  return rows[0] || null;
}

// The runs started together across several browsers, with every step's result, for the
// step-by-browser matrix view.
export async function getMatrix(matrixId) {
  const { rows: runs } = await query(
    // `label`: a short column title (a dataset row's identifier) for runs compared side by side.
    `SELECT r.id, r.session_id, r.status, r.triggered_by, r.started_at, r.completed_at, r.device_profile, r.execution, r.grid, r.matrix_id, r.label, r.dataset_row_id,
            r.expected_steps, r.failure_reason, r.stopped_at, (SELECT COALESCE(NULLIF(u.name, ''), u.email) FROM users u WHERE u.id = r.stopped_by) AS stopped_by_name, r.environment_id,
            -- when the run was sent out: orders the attempts of a column run again
            (SELECT MIN(j.created_at) FROM jobs j WHERE j.run_id = r.id) AS queued_at,
            s.title AS session_title, s.project_id
     FROM runs r JOIN sessions s ON s.id = r.session_id
     WHERE r.matrix_id = $1 ORDER BY (r.grid->>'matrixIndex')::int NULLS LAST, (r.grid->>'matrixAttempt')::int NULLS FIRST, r.label NULLS LAST, queued_at NULLS LAST, r.id`, [matrixId]);
  if (runs.length === 0) return null;
  const { rows: rawResults } = await query(
    `SELECT rr.run_id, rr.sequence, rr.status, rr.error_message, rr.action_id, rr.screenshot_url, rr.screenshot_storage, rr.screenshot_path,
            rr.executed_url, rr.action_snapshot,
            a.action_type, a.value, a.url, a.warn_only, a.only_if_shown, a.typed, a.typed_over, a.turned_off
     FROM run_results rr LEFT JOIN actions a ON a.id = rr.action_id
     WHERE rr.run_id = ANY($1::uuid[]) ORDER BY rr.sequence, rr.run_id`, [runs.map(r => r.id)]);
  const results = rawResults.map(withSnapshot);
  // The rows of the matrix are the steps these runs were sent out with (all runs of a matrix
  // share one dispatch), not the session as it is today: a step edited, moved or deleted
  // since must not relabel or misalign what ran. The dispatched job has them before any
  // run reports; matrices from before jobs kept a usable payload fall back to the session.
  const { rows: liveSteps } = await query(`SELECT id, sequence, action_type, value, url FROM actions WHERE session_id = $1 ORDER BY sequence`, [runs[0].session_id]);
  const { rows: jobRows } = await query(`SELECT payload->'actions' AS actions FROM jobs WHERE run_id = ANY($1::uuid[]) ORDER BY created_at LIMIT 1`, [runs.map(r => r.id)]);
  const steps = matrixSteps({ jobActions: jobRows[0]?.actions, results, liveSteps });
  return { matrixId, session: { id: runs[0].session_id, title: runs[0].session_title, projectId: runs[0].project_id }, runs, steps, results };
}

// The step columns the run page needs, frozen into the result row when it is written.
export const SNAPSHOT_FIELDS = ['action_type', 'url', 'value', 'input_type', 'visual_check_data', 'warn_only',
  'locator_value_1', 'locator_value_2', 'locator_value_3', 'locator_value_4', 'locator_value_5', 'locator_value_6', 'locator_value_7', 'frame_chain', 'click_point',
  'only_if_shown', 'typed', 'typed_over', 'turned_off', 'first_selector_only'];
// What a step of a RUN carries and no row of `actions` has (so never asked of that table):
// `from_test`, on a step another test brought into this run (lib/includedTests.js).
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// `in_block`: which round of which block of the test a step of a run is (lib/stepBlocks.js).
export function inBlockOf(value) {
  if (!value || typeof value !== 'object') return null;
  const num = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
  const n = num(value.n), of = num(value.of), at = num(value.at);
  if (!n || !of || n > of || (value.kind !== 'repeat' && value.kind !== 'while')) return null;
  return { at, kind: value.kind, n, of };
}
export function fromTestOf(value) {
  if (!value || typeof value !== 'object' || !UUID_RE.test(String(value.id || ''))) return null;
  const at = Number(value.at);
  return { id: String(value.id).toLowerCase(), title: String(value.title || '').slice(0, 200), at: Number.isInteger(at) && at > 0 ? at : null };
}
const BOOLEAN_SNAPSHOT_FIELDS = new Set(['warn_only', 'only_if_shown', 'typed', 'typed_over', 'turned_off', 'first_selector_only']);

// The steps of a run as they are kept on it when no job holds them (a run in the person's
// own browser): what a result's snapshot is made of, and nothing more. `actions` must be
// the steps BEFORE the run's values are put in ({{NAME}} still in place).
export function stepsToKeep(actions) {
  return (actions || []).map((a) => {
    const snap = snapshotFromAction(a) || {};
    return { id: a.id ?? null, sequence: a.sequence, ...snap };
  });
}
export async function keepRunSteps(runId, actions) {
  // With the known faults of its steps, which it is judged by when it ends (as dispatchRun keeps them).
  await query('UPDATE runs SET steps = $2::jsonb, expected_failure = $3::jsonb WHERE id = $1', [runId, JSON.stringify(stepsToKeep(actions)), keptMarksJson(actions)]);
}

export function snapshotFromAction(action) {
  if (!action || typeof action !== 'object') return null;
  const snap = {};
  for (const f of SNAPSHOT_FIELDS) snap[f] = action[f] ?? (BOOLEAN_SNAPSHOT_FIELDS.has(f) ? false : null);
  snap.visual_check_data = withoutStepToken(snap.visual_check_data);
  const from = fromTestOf(action.from_test);
  if (from) snap.from_test = from;
  const round = inBlockOf(action.in_block);
  if (round) snap.in_block = round;
  const code = codeForReader(action.code);
  if (code) snap.code = code;
  // A known fault on the step (lib/expectedFailure.js): only on a step that has one, so no other
  // snapshot changes.
  const fault = markOf(action.known_fault);
  if (fault) snap.known_fault = fault;
  return snap.action_type ? snap : null;
}

// A result row as the dashboard reads it: the step as it ran (snapshot) wins over the
// live action, which only serves rows written before snapshots existed. `step_deleted`
// tells the page the step is no longer in the session.
export function withSnapshot(row) {
  const { action_snapshot: snap, executed_url: executedUrl, ...out } = row;
  if (snap && typeof snap === 'object') {
    for (const f of SNAPSHOT_FIELDS) if (snap[f] !== undefined) out[f] = snap[f];
    if (snap.from_test) out.from_test = snap.from_test;
    if (snap.in_block) out.in_block = snap.in_block;
    if (snap.code) out.code = snap.code;
    if (snap.known_fault) out.known_fault = snap.known_fault;
    out.warn_only = !!snap.warn_only;
    out.only_if_shown = !!snap.only_if_shown;
    out.typed = !!snap.typed;
    out.typed_over = !!snap.typed_over;
    out.turned_off = !!snap.turned_off;
  }
  out.url = executedUrl ?? out.url ?? null;
  out.step_deleted = row.action_id == null;
  return out;
}

// Rows of the cross-browser matrix: the dispatched steps when the job still has them, else
// whatever the results say ran, else (nothing reported yet, no job) the session's steps.
export function matrixSteps({ jobActions, results = [], liveSteps = [] }) {
  const pick = (a) => ({ id: a.id ?? a.action_id ?? null, sequence: Number(a.sequence), action_type: a.action_type, value: a.value ?? null, url: a.url ?? null });
  if (Array.isArray(jobActions) && jobActions.length) return jobActions.map(pick).sort((x, y) => x.sequence - y.sequence);
  const bySeq = new Map();
  for (const r of results) if (!bySeq.has(r.sequence)) bySeq.set(r.sequence, pick(r));
  if (bySeq.size === 0) return liveSteps.map(pick);
  // Old matrix without a job payload: steps nobody reported yet still get their row.
  for (const s of liveSteps) if (!bySeq.has(s.sequence)) bySeq.set(s.sequence, pick(s));
  return [...bySeq.values()].sort((x, y) => x.sequence - y.sequence);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The step exactly as the job carried it (so an edit made after dispatch does not change
// what the run page says ran). Browser and legacy push runs have no job: the action as it
// is right now, at the moment it ran, is the snapshot.
// The step is found by its NUMBER IN THE RUN first: one step of a test can be in a run
// several times (a round of a repeat, a test used twice), every copy with the same id but
// its own number, round and values. Its id is the second choice, for a step whose number
// is not in the job (an older worker's numbering).
async function loadStepSnapshot(runId, actionId, sequence) {
  const { rows } = await query(
    `SELECT elem AS step FROM jobs j
       CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(j.payload->'actions') = 'array' THEN j.payload->'actions' ELSE '[]'::jsonb END) elem
      WHERE j.run_id = $1 AND (elem->>'sequence' = $3::text OR ($2::text IS NOT NULL AND elem->>'id' = $2))
      ORDER BY j.created_at DESC, (elem->>'sequence' = $3::text) DESC LIMIT 1`,
    [runId, actionId, sequence]
  );
  if (rows[0]?.step) return snapshotFromAction(rows[0].step);
  // A run in the person's own browser has no job: its steps are kept on the run (migration 104).
  const { rows: own } = await query(
    `SELECT elem AS step FROM runs r
       CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r.steps) = 'array' THEN r.steps ELSE '[]'::jsonb END) elem
      WHERE r.id = $1 AND elem->>'sequence' = $2::text LIMIT 1`,
    [runId, sequence]
  );
  if (own[0]?.step) return snapshotFromAction(own[0].step);
  if (!actionId) return null;
  const { rows: live } = await query(`SELECT ${SNAPSHOT_FIELDS.join(', ')}, known_fault FROM actions WHERE id = $1`, [actionId]);
  return snapshotFromAction(live[0]);
}

// One row per (run, step): a repeated post replaces the row instead of adding a second
// one (unique index uq_run_results_run_sequence). `attempt` is the job attempt that
// reported it, when the caller is a fenced worker.
// A screenshot address is shown as an image and a link in teammates' dashboards, and it is
// reported by whoever ran the test (a worker, a member's browser): only web and inline-image
// addresses are kept, never javascript: or other schemes.
// The platform's own address for a picture a worker uploaded (storageService.putScreenshot
// answers it and the worker reports it back) is kept too: without it an uploaded picture
// had no address at all and the run page showed nothing in its place.
const OWN_SCREENSHOT_URL = /^\/api\/screenshots\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9._-]{1,120}\.(png|jpe?g)$/i;
export function safeScreenshotUrl(url) {
  if (typeof url !== 'string' || !url) return null;
  if (OWN_SCREENSHOT_URL.test(url) && !url.includes('..')) return url;
  return /^(https?:\/\/|data:image\/(png|jpe?g|webp|gif);)/i.test(url) ? url : null;
}

// The organization a run belongs to, remembered: asked once for every step of a run.
const runOrgs = new Map();
async function orgOfRun(runId) {
  if (runOrgs.has(runId)) return runOrgs.get(runId);
  const { rows } = await query('SELECT p.org_id FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id WHERE r.id = $1', [runId]);
  const orgId = rows[0]?.org_id || null;
  if (runOrgs.size > 500) runOrgs.clear();
  if (orgId) runOrgs.set(runId, orgId);
  return orgId;
}

// Whatever a worker sends: an http(s) address without credentials, query or fragment, and
// nothing in its path that looks like a key or a code (a copy of the engine's rule).
export function pageUrlOf(raw) { return pageAddress(String(raw || '').replace(/…$/, '?x')) || null; }

// The selectors a run took for a step that came from code become the step's own: once, for
// a step that IS in this run's job, with the locator they were taken for, and only while
// the step still looks for that. A report can speak for no other step.
async function keepLearned(runId, actionId, sequence, attempt, learned) {
  const got = cleanLearned(learned, sanitizeFrameChain);
  if (!got || !actionId || attempt == null) return;
  const at = (i) => got.selectors[i] ?? null;
  await query(
    `UPDATE actions a SET locator_value_1 = $4, locator_value_2 = $5, locator_value_3 = $6, locator_value_4 = $7, locator_value_5 = $8, locator_value_6 = $9, locator_value_7 = $10,
            locator_type = $11, frame_chain = $12::jsonb, value = CASE WHEN a.action_type = 'drag' THEN $13 ELSE a.value END,
            code = a.code || jsonb_build_object('learned', $14::jsonb) || CASE WHEN a.action_type = 'drag' THEN jsonb_build_object('learnedTo', $13::text) ELSE '{}'::jsonb END
       FROM sessions s JOIN projects p ON p.id = s.project_id, runs r JOIN sessions rs ON rs.id = r.session_id JOIN projects rp ON rp.id = rs.project_id
      WHERE a.id = $1 AND s.id = a.session_id AND r.id = $2 AND p.org_id IS NOT DISTINCT FROM rp.org_id
        AND a.code->>'key' = $3 AND NOT (a.code ? 'learned') AND COALESCE(a.code->>'always', '') <> 'true'
        AND (a.action_type <> 'drag' OR $13::text IS NOT NULL)
        AND EXISTS (SELECT 1 FROM jobs j CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(j.payload->'actions') = 'array' THEN j.payload->'actions' ELSE '[]'::jsonb END) e
                     WHERE j.run_id = r.id AND j.attempts = $15 AND e->>'sequence' = $16::text AND e->>'id' = a.id::text AND e->'code'->>'key' = $3)`,
    [actionId, runId, got.key, at(0), at(1), at(2), at(3), at(4), at(5), at(6), kindOfSelector(got.selectors[0]), got.frameChain ? JSON.stringify(got.frameChain) : null, got.to, JSON.stringify(got.selectors), attempt, sequence]);
}

// `mayTeach`: the report comes from the runner on this run's job, so the selectors it took
// may be kept. A browser run's report, or a person's, never is.
export async function addRunResult(runId, resultData, { attempt = null, mayTeach = false } = {}) {
  if (!resultData || typeof resultData !== 'object' || !Number.isInteger(Number(resultData.sequence)) || !resultData.status) {
    throw Object.assign(new Error('result.sequence and result.status are required'), { status: 400 });
  }
  const actionId = UUID.test(String(resultData.actionId || '')) ? resultData.actionId : null;
  const snapshot = await loadStepSnapshot(runId, actionId, Number(resultData.sequence));
  // What the run took is not part of its log: it goes to the step.
  let learned = null;
  if (resultData.locatorLog && typeof resultData.locatorLog === 'object' && resultData.locatorLog.learned) {
    const { learned: taken, ...log } = resultData.locatorLog;
    resultData = { ...resultData, locatorLog: log };
    if (mayTeach && (resultData.status === 'passed' || resultData.status === 'warned')) learned = taken;
  }
  // A run in the person's own browser has no job to read the step from: the step's own
  // `from_test` comes with its result (a label for the run page, nothing is decided by it).
  if (snapshot && !snapshot.from_test) { const from = fromTestOf(resultData.fromTest); if (from) snapshot.from_test = from; }
  if (snapshot && !snapshot.in_block) { const round = inBlockOf(resultData.inBlock); if (round) snapshot.in_block = round; }
  // A step one of the organization's own computers could not do because its app is older
  // than the step (lib/outdatedEngine.js): the engine's own sentence is replaced by what
  // happened and what to do. Looked up only for such a failure; never for a cloud run.
  const stepNeeds = resultData.status === 'failed' ? neededApp([snapshot || resultData.actionSnapshot]) : null;
  if (resultData.status === 'failed' && (stepNeeds || isOutdatedEngineFailure(resultData.errorMessage, snapshot || resultData.actionSnapshot))) {
    const { rows } = await query(`SELECT r.execution, w.kind, w.version, CASE WHEN w.org_id IS NOT NULL THEN w.name END AS computer FROM runs r LEFT JOIN workers w ON w.id = r.worker_id WHERE r.id = $1`, [runId]).catch(() => ({ rows: [] }));
    const run = rows[0];
    if (run && run.execution !== 'hosted' && run.execution !== 'browser' && (tooOldFor(run, stepNeeds) || isOutdatedEngineFailure(resultData.errorMessage, snapshot || resultData.actionSnapshot))) resultData = { ...resultData, errorMessage: outdatedEngineMessage(resultData.errorMessage, { computer: run.computer }) };
  }
  // A picture we would keep on our side (sent inline by a run in the person's own browser,
  // or written to the shared disk by a cloud runner) when the organization's storage is
  // full: it is not kept, and the step says so where the picture would be ('full'). A
  // worker that uploads hears the same from the upload itself (routes/workers.js).
  const inline = typeof resultData.screenshotUrl === 'string' && resultData.screenshotUrl.startsWith('data:image/');
  const onOurDisk = !!resultData.screenshotPath && !['device', 'cloud', 'full'].includes(resultData.screenshotStorage);
  if ((inline || onOurDisk) && await usageService.storageFull(await orgOfRun(runId)).catch(() => false)) {
    // The path is what the worker reported, so it only names the file: the picture removed
    // is one of THIS run (the run the caller was allowed to report on), or none at all.
    if (onOurDisk) {
      const reported = /^(?:.*[\\/])?([0-9a-f-]{36})[\\/]([^\\/]+)$/i.exec(String(resultData.screenshotPath));
      if (reported && reported[1].toLowerCase() === String(runId).toLowerCase()) removeScreenshot(runId, reported[2]).catch(() => {});
    }
    resultData = { ...resultData, screenshotStorage: 'full' };
  }
  if (resultData.screenshotStorage === 'full') resultData = { ...resultData, screenshotPath: null, screenshotUrl: null };
  // A picture sent inline (a run in the person's own browser) is stored as a file, not in
  // the row: 0.3 MB a run in the database otherwise.
  if (typeof resultData.screenshotUrl === 'string' && resultData.screenshotUrl.startsWith('data:image/')) {
    const kept = await storeInlineScreenshot(runId, resultData.sequence, resultData.screenshotUrl).catch(() => null);
    if (kept) resultData = { ...resultData, screenshotPath: kept.path, screenshotUrl: null, screenshotStorage: 'runner' };
    // Where pictures go to object storage this one is not on the disk to be measured at
    // the end of the run, so it is counted now; on the disk the end-of-run measure has it.
    if (kept && isS3Configured()) usageService.keepForRun(runId, { addScreenshotBytes: kept.bytes }).catch(err => console.error('storage record failed:', err.message));
  }
  const result = await query(
    `INSERT INTO run_results (run_id, action_id, sequence, status, screenshot_path,
       error_message, selector_used, visual_comparison, execution_time_ms, executed_url,
       screenshot_storage, screenshot_url, locator_log, action_snapshot, job_attempt, page_url)
     VALUES ($1, (SELECT id FROM actions WHERE id = $2::uuid), $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
     ON CONFLICT (run_id, sequence) DO UPDATE SET
       action_id = EXCLUDED.action_id, status = EXCLUDED.status, screenshot_path = EXCLUDED.screenshot_path,
       error_message = EXCLUDED.error_message, selector_used = EXCLUDED.selector_used,
       visual_comparison = EXCLUDED.visual_comparison, execution_time_ms = EXCLUDED.execution_time_ms,
       executed_url = EXCLUDED.executed_url, screenshot_storage = EXCLUDED.screenshot_storage,
       screenshot_url = EXCLUDED.screenshot_url, locator_log = EXCLUDED.locator_log,
       action_snapshot = COALESCE(EXCLUDED.action_snapshot, run_results.action_snapshot), job_attempt = EXCLUDED.job_attempt, page_url = EXCLUDED.page_url
     RETURNING id`,
    [
      runId,
      // Looked up rather than inserted blindly: the step may have been deleted since the
      // run was queued, and its result must still be recorded.
      actionId,
      Number(resultData.sequence),
      resultData.status,
      resultData.screenshotPath || null,
      resultData.errorMessage || null,
      resultData.selectorUsed || null,
      resultData.visualComparison ? JSON.stringify(resultData.visualComparison) : null,
      resultData.executionTimeMs || null,
      resultData.executedUrl || null,
      ['runner', 'device', 'cloud', 'full'].includes(resultData.screenshotStorage) ? resultData.screenshotStorage : 'runner',
      safeScreenshotUrl(resultData.screenshotUrl),
      resultData.locatorLog && typeof resultData.locatorLog === 'object' ? JSON.stringify(resultData.locatorLog) : null,
      snapshot ? JSON.stringify(snapshot) : null,
      attempt,
      pageUrlOf(resultData.pageUrl),
    ]
  );
  // The result is what matters: selectors that cannot be kept are taken again next time.
  if (learned) await keepLearned(runId, actionId, Number(resultData.sequence), attempt, learned).catch(err => console.error(`run ${runId}: the selectors of a step could not be kept: ${err.message}`));
  return result.rows[0];
}

// The step a failed run is said to have failed at, as the run's page says it ("Failed at step 7",
// frontend lib/knownFault.ts firstRealFailure): the first step that failed without a known fault,
// else the first that failed; null when none did. Lists of runs carry it as `first_failed_step`,
// so that no page works a step number out from counts (a step that passed after it, or a
// warning before it, makes "passed + 1" wrong).
export const FIRST_FAILED_STEP_SQL = `COALESCE(
              MIN(rr.sequence) FILTER (WHERE rr.status = 'failed' AND NULLIF(btrim(COALESCE(rr.action_snapshot->'known_fault'->>'why', '')), '') IS NULL),
              MIN(rr.sequence) FILTER (WHERE rr.status = 'failed'))::integer`;

// Steps and checks counted apart (lib/runCounts.js has the rule in words): how many of a run's steps
// were checks, and how those did. Read from what each step WAS when it ran (its snapshot): a test that
// is changed later does not rewrite the counts of the runs it had. Lists of runs and one run carry
// them as `check_count`, `check_passed_count`, `check_failed_count` (added 2026-12-06; older fields stay) and
// `check_warned_count` (2026-12-07: a check that only warns read "1 not run yet" in the lists).
const IS_CHECK = checkStepSql(`(rr.action_snapshot->>'action_type')`, `COALESCE(rr.action_snapshot->>'value', '')`);
// A step that is turned off on the test: left out of the run (runner engine/turnedOff.js), `turned_off_count`.
const TURNED_OFF_SQL = `rr.status = 'skipped' AND jsonb_typeof(rr.visual_comparison) = 'object' AND rr.visual_comparison->>'kind' = 'off'`;
export const CHECK_COUNTS_SQL = `COUNT(rr.id) FILTER (WHERE ${IS_CHECK})::integer AS check_count,
            COUNT(rr.id) FILTER (WHERE ${IS_CHECK} AND rr.status = 'passed')::integer AS check_passed_count,
            COUNT(rr.id) FILTER (WHERE ${IS_CHECK} AND rr.status = 'failed')::integer AS check_failed_count,
            COUNT(rr.id) FILTER (WHERE ${IS_CHECK} AND rr.status = 'warned')::integer AS check_warned_count,
            COUNT(rr.id) FILTER (WHERE ${TURNED_OFF_SQL})::integer AS turned_off_count`;

export async function getRunsBySession(sessionId) {
  const result = await query(
    `SELECT r.id, r.label, r.session_id, r.status, r.triggered_by, r.started_at, r.completed_at, r.device_profile, r.viewport, r.execution, r.grid, r.matrix_id, r.expected_steps, r.failure_reason, r.stopped_at, r.retried,
            s.meta->'stories' AS stories,
            COUNT(rr.id)::integer as result_count,
            COUNT(CASE WHEN rr.status = 'passed' THEN 1 END)::integer as passed_count,
            COUNT(CASE WHEN rr.status = 'failed' THEN 1 END)::integer as failed_count,
            COUNT(CASE WHEN rr.status = 'warned' THEN 1 END)::integer as warned_count,
            ${FIRST_FAILED_STEP_SQL} AS first_failed_step,
            ${CHECK_COUNTS_SQL}
     FROM runs r
     JOIN sessions s ON s.id = r.session_id
     LEFT JOIN run_results rr ON rr.run_id = r.id
     WHERE r.session_id = $1
     GROUP BY r.id, s.meta
     ORDER BY r.started_at DESC NULLS LAST`,
    [sessionId]
  );
  return withScreen(result.rows);
}

export async function getRunsByProject(projectId) {
  const result = await query(
    `SELECT r.id, r.label, r.session_id, r.status, r.triggered_by, r.started_at, r.completed_at, r.batch_id, r.device_profile, r.viewport, r.execution, r.grid, r.matrix_id, r.expected_steps, r.failure_reason, r.stopped_at, r.retried,
            s.title as session_title, s.meta->'stories' AS stories,
            COUNT(rr.id)::integer as result_count,
            COUNT(CASE WHEN rr.status = 'passed' THEN 1 END)::integer as passed_count,
            COUNT(CASE WHEN rr.status = 'failed' THEN 1 END)::integer as failed_count,
            COUNT(CASE WHEN rr.status = 'warned' THEN 1 END)::integer as warned_count,
            ${FIRST_FAILED_STEP_SQL} AS first_failed_step,
            ${CHECK_COUNTS_SQL}
     FROM runs r
     JOIN sessions s ON s.id = r.session_id
     LEFT JOIN run_results rr ON rr.run_id = r.id
     WHERE s.project_id = $1
     GROUP BY r.id, s.title, s.meta
     ORDER BY r.started_at DESC NULLS LAST`,
    [projectId]
  );
  return withScreen(result.rows);
}

export async function getRunById(id) {
  const result = await query(
    `SELECT r.id, r.session_id, r.status, r.triggered_by, r.started_at, r.completed_at, r.device_profile, r.viewport, r.environment_id, r.batch_id, r.execution, r.grid, r.matrix_id,
            r.expected_steps, r.failure_reason,
            -- a run a person stopped (services/stopService.js)
            r.stopped_at, (SELECT COALESCE(NULLIF(u.name, ''), u.email) FROM users u WHERE u.id = r.stopped_by) AS stopped_by_name,
            (SELECT COUNT(*)::int FROM run_results rr WHERE rr.run_id = r.id) AS result_count,
            -- a run its site refused on a computer and the cloud then took (lib/blockedReroute.js)
            r.rerouted,
            -- the values it made up for itself: { shown: { NAME: value }, hidden: { NAME: why } } (lib/generatedValues.js madeForReader)
            r.made,
            -- the tries that failed before the one the run ends with (lib/runRetry.js)
            r.retried,
            -- steps its batch plan left out (services/savedBatchService.js): [{ sequence, type }]; and the plan
            r.left_out, r.group_key, r.group_pos, (SELECT json_build_object('name', b.saved_batch_name, 'tag', b.tag) FROM run_batches b WHERE b.id = r.batch_id AND b.saved_batch_id IS NOT NULL) AS run_plan,
            -- the run it waits for and starts from (services/runOrderService.js): { id, title, status }
            (SELECT json_build_object('id', src.id, 'title', ss.title, 'status', src.status, 'sessionId', src.session_id) FROM runs src JOIN sessions ss ON ss.id = src.session_id WHERE src.id = r.handover_from) AS starts_from,
            -- where it was: the environment's name, and the data row it was started with
            (SELECT e.name FROM environments e WHERE e.id = r.environment_id) AS environment_name, r.label, r.dataset_row_id,
            -- the name it had then, also when it was deleted since
            r.environment_name AS environment_was,
            -- the test's name and how its steps did, as the lists of runs give them: what a
            -- notice about this one run says (the desktop app's "Test passed", get_run)
            (SELECT s.title FROM sessions s WHERE s.id = r.session_id) AS session_title,
            -- the way back from a run: its project
            (SELECT s.project_id FROM sessions s WHERE s.id = r.session_id) AS project_id,
            (SELECT p.name FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = r.session_id) AS project_name,
            (SELECT COUNT(*)::int FROM run_results rr WHERE rr.run_id = r.id AND rr.status = 'passed') AS passed_count,
            (SELECT COUNT(*)::int FROM run_results rr WHERE rr.run_id = r.id AND rr.status = 'failed') AS failed_count,
            (SELECT COUNT(*)::int FROM run_results rr WHERE rr.run_id = r.id AND rr.status = 'warned') AS warned_count,
            -- its checks, counted apart from its other steps (lib/runCounts.js)
            (SELECT COUNT(*)::int FROM run_results rr WHERE rr.run_id = r.id AND ${IS_CHECK}) AS check_count,
            (SELECT COUNT(*)::int FROM run_results rr WHERE rr.run_id = r.id AND ${IS_CHECK} AND rr.status = 'passed') AS check_passed_count,
            (SELECT COUNT(*)::int FROM run_results rr WHERE rr.run_id = r.id AND ${IS_CHECK} AND rr.status = 'failed') AS check_failed_count,
            (SELECT COUNT(*)::int FROM run_results rr WHERE rr.run_id = r.id AND ${IS_CHECK} AND rr.status = 'warned') AS check_warned_count,
            -- the person who asked for it, when a person did ("Started by" of the run's page and report)
            COALESCE((SELECT COALESCE(NULLIF(u.name, ''), u.email) FROM jobs j JOIN users u ON u.id = j.requested_by WHERE j.run_id = r.id ORDER BY j.created_at LIMIT 1),
                     (SELECT COALESCE(NULLIF(u.name, ''), u.email) FROM users u WHERE u.id = r.started_by)) AS started_by_name,
            -- where the run's own computer leaves from (desktop app, command line): for asking a site to allow it
            CASE WHEN w.org_id IS NOT NULL THEN w.public_address END AS worker_address,
            -- which of the organization's computers ran it (never the name of a cloud runner)
            CASE WHEN w.org_id IS NOT NULL THEN w.name END AS worker_name
     FROM runs r LEFT JOIN workers w ON w.id = r.worker_id WHERE r.id = $1`,
    [id]
  );
  const run = result.rows[0] || null;
  if (run) run.screen = screenOf(run);
  // A helper its group ran already (batch plans): whether that run passed, for the page's sentence.
  const firsts = Array.isArray(run?.left_out) ? [...new Set(run.left_out.map(e => e.afterRun).filter(x => /^[0-9a-f-]{36}$/i.test(String(x || ''))))] : [];
  if (firsts.length) {
    const { rows } = await query('SELECT id, status FROM runs WHERE id = ANY($1::uuid[]) AND batch_id IS NOT DISTINCT FROM $2', [firsts, run.batch_id]);
    const st = new Map(rows.map(r => [r.id, r.status]));
    run.left_out = run.left_out.map(e => (e.afterRun ? { ...e, afterStatus: st.get(e.afterRun) || null } : e));
  }
  return run;
}

/**
 * The size of the window a run has, for its page's header: `{ width, height }` or null. Every run
 * says one where it is known (the usability review of 2026-12-07: a run that named its device, or
 * one in the person's own browser, showed none): the size the test was recorded at when the run took
 * it (`runs.viewport`), else the size of the device the run was sent out with (jobDevice: a desktop
 * size is its window), and for a run in the person's own browser the window their recorder reported
 * (kept in `runs.viewport` by updateRunStatus). A phone or tablet names its device instead.
 * An added field: `viewport` stays what it was (it also decides the size of a run started again).
 */
export function screenOf(run) {
  const own = sanitizeViewport(run?.viewport);
  if (own) return own;
  if (!run || run.execution === 'browser') return null;
  const profile = getDeviceProfile(run.device_profile);
  return profile && !profile.playwright ? sanitizeViewport(profile.viewport) : null;
}
/** Lists of runs say it too (an added field, `screen`), so a row names the size by its numbers as the run's page does. */
export function withScreen(runs) {
  for (const r of runs || []) r.screen = screenOf(r);
  return runs;
}

// What the desktop app says with a system notification (desktop/src/runNotices.js): the
// runs that started or ended since `since` and that concern this person:
//   - a run on a COMPUTER of the organization that they asked for, or that ran on a computer
//     of theirs (a teammate's run there);
//   - with `cloud`, also a run of theirs that the CLOUD took (`cloud: true`, no computer:
//     a cloud runner has no name to give). Asked for by the app from 1.1.23, which has the
//     words for it; 1.1.22 would call the cloud "a computer of yours".
// One person can be signed in on several computers, and the platform picks what runs a
// test, so each of their apps reads this and says it; the one that ran it says "this
// computer". A run in the person's own browser is not in it (they are looking at it).
// A run comes with `started_at` and, once its job is over, `ended_at`: the reader shows
// each once. `since` is taken a little early (a row written in the same instant is not
// lost; the reader ignores what it has shown) and never further back than NOTICE_MAX_AGE:
// a computer that wakes up is not told about the whole night.
export const NOTICE_OVERLAP_SECONDS = 15;
export const NOTICE_MAX_AGE_SECONDS = 600;
export async function listRunNotices({ orgId, userId, since = null, cloud = false, limit = 100 }) {
  const { rows: [clock] } = await query(
    `SELECT NOW() AS now, GREATEST(COALESCE($1::timestamptz, NOW()), NOW() - ($2 || ' seconds')::interval) - ($3 || ' seconds')::interval AS since`,
    [since, String(NOTICE_MAX_AGE_SECONDS), String(since ? NOTICE_OVERLAP_SECONDS : 0)]);
  // The cloud is known by the run (`execution`, set when a runner took it), not by the
  // runner's row: a cloud runner that goes away takes its row with it.
  const { rows } = await query(
    `SELECT r.id, r.status, r.batch_id, r.matrix_id, r.expected_steps, r.failure_reason, s.title AS session_title,
            (SELECT COUNT(*)::int FROM run_results rr WHERE rr.run_id = r.id AND rr.status = 'passed') AS passed_count,
            (SELECT COUNT(*)::int FROM run_results rr WHERE rr.run_id = r.id AND rr.status = 'failed') AS failed_count,
            (SELECT COUNT(*)::int FROM run_results rr WHERE rr.run_id = r.id AND rr.status = 'warned') AS warned_count,
            CASE WHEN w.org_id IS NOT NULL THEN w.name END AS computer, (r.execution = 'hosted') IS TRUE AS cloud,
            (w.org_id IS NOT NULL AND w.user_id = $2) IS TRUE AS on_my_computer, (j.requested_by = $2) IS TRUE AS mine,
            (SELECT COALESCE(NULLIF(u.name, ''), u.email) FROM users u WHERE u.id = j.requested_by) AS requested_by_name,
            j.started_at, CASE WHEN j.status IN ('completed', 'failed') THEN j.completed_at END AS ended_at
     FROM jobs j
     JOIN runs r ON r.id = j.run_id
     JOIN sessions s ON s.id = r.session_id
     LEFT JOIN workers w ON w.id = j.worker_id
     WHERE j.org_id = $1
       -- one a person stopped is not told as "failed": they know
       AND r.stopped_at IS NULL
       AND ((w.org_id = $1 AND w.kind IN ('local', 'desktop', 'ci') AND (j.requested_by = $2 OR w.user_id = $2))
            OR ($5::boolean AND r.execution = 'hosted' AND j.requested_by = $2))
       AND (j.started_at > $3 OR (j.status IN ('completed', 'failed') AND j.completed_at > $3))
     ORDER BY COALESCE(j.completed_at, j.started_at), r.id
     LIMIT $4`,
    [orgId, userId, clock.since, limit, cloud === true]);
  return { now: clock.now, runs: rows };
}

export async function getRunResults(runId) {
  const result = await query(
    `SELECT rr.id, rr.run_id, rr.action_id, rr.sequence, rr.status,
            rr.screenshot_path, rr.screenshot_storage, rr.screenshot_url, rr.error_message, rr.selector_used,
            rr.locator_log, rr.visual_comparison, rr.execution_time_ms, rr.created_at,
            rr.executed_url, rr.page_url, rr.action_snapshot,
            a.action_type, a.url, a.value, a.input_type, a.visual_check_data, a.warn_only, a.only_if_shown, a.typed, a.typed_over, a.turned_off,
            a.locator_value_1, a.locator_value_2, a.locator_value_3, a.locator_value_4, a.locator_value_5, a.locator_value_6, a.locator_value_7, a.frame_chain
     FROM run_results rr
     LEFT JOIN actions a ON a.id = rr.action_id
     WHERE rr.run_id = $1
     ORDER BY rr.sequence ASC`,
    [runId]
  );
  // What ran, not what the step looks like today (see withSnapshot).
  return result.rows.map(withSnapshot);
}

// One run, deleted for good by a person (owner, admin or member; a viewer changes nothing): its steps'
// results, its network log, its AI summary and conversation go with it (ON DELETE CASCADE), its
// screenshots and stored network log are removed first, as the retention sweep does for an old run.
// Only a run that is over: one that is queued or running is still being written to by its computer.
// → 'deleted' | 'missing' | 'going'
export async function deleteRun(id) {
  const { rows: [run] } = await query('SELECT id, status FROM runs WHERE id = $1', [id]);
  if (!run) return 'missing';
  if (!['completed', 'failed', 'skipped'].includes(run.status)) return 'going';
  const { deleteRunScreenshots, deleteObjects } = await import('./storageService.js');
  await deleteRunScreenshots(id).catch(() => 0);
  const { rows: logs } = await query('SELECT storage_key FROM run_network_logs WHERE run_id = $1 AND storage_key IS NOT NULL', [id]);
  await deleteObjects(logs.map(l => l.storage_key)).catch(() => 0);
  // What it held no longer counts against the organization's storage.
  await query('DELETE FROM run_storage WHERE run_id = $1', [id]).catch(() => {});
  const { rowCount } = await query(`DELETE FROM runs WHERE id = $1 AND status IN ('completed', 'failed', 'skipped')`, [id]);
  return rowCount ? 'deleted' : 'going';
}
