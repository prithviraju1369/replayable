import { browserRefusal, recorderOf } from '../lib/codeImport/stepCode.js';
import * as savedBatchService from '../services/savedBatchService.js';
import * as environmentService from '../services/environmentService.js';
import * as runOrder from '../services/runOrderService.js';
import * as handoverService from '../services/handoverService.js';
import { markRuns } from '../services/codeChecks.js';
import { withFailureLines } from '../services/runWordsService.js';
import { neededAppFor, tooOldFor } from '../lib/stepVersions.js';
import { protectionRefusals } from '../lib/runAi.js';
import { Router } from 'express';
import { substituteVariables, rewriteBaseUrl } from '../lib/variables.js';
import { headersFromVariables, proxyFromVariables, browserSettingsFromVariables } from '../lib/requestHeaders.js';
import * as networkLogService from '../services/networkLogService.js';
import { DEVICE_PROFILES, DEFAULT_DEVICE, requireDeviceProfile, requireDeviceForEngines } from '../lib/devices.js';
import * as runService from '../services/runService.js';
import * as runBatchService from '../services/runBatchService.js';
import * as stopService from '../services/stopService.js';
import * as sessionService from '../services/sessionService.js';
import * as projectService from '../services/projectService.js';
import { withDesignChoice } from '../lib/figma.js';
import { prepareRun, chooseEnvironmentId } from '../services/runVariables.js';
import { query } from '../db/connection.js';
import * as jobService from '../services/jobService.js';
import * as usageService from '../services/usageService.js';
import { randomUUID } from 'node:crypto';
import { requireGridTargets, gridJobPayload, gridRunColumn, gridLabel, fetchSession, markSession, requireEngines, requirePlanBrowsers, enginesNeedCrossBrowser, engineRunColumn, firstAddress, isPrivateAddress, GRID_PRIVATE_ADDRESS_MESSAGE } from '../lib/browserstack.js';
import { gridCredentials } from './grid.js';
import { requireStepDelay, requireStepDelayTarget } from '../lib/stepDelay.js';
import { namesCarried, refusalReason, refusal as browserRunRefusal } from '../lib/browserRunSecrets.js';
import { requesterOf, routeJob, predictRoute, withoutServerRunner, testScope, mayTake, startedOn } from '../lib/runRoute.js';
import { canBeTaken, serverRunnerOnline } from '../services/runnerPresence.js';
import { rerouteBlocked } from '../lib/blockedReroute.js';
import { actionsForRun } from '../services/includedTestsService.js';
import * as audit from '../services/auditService.js';
import { scopeOf as jiraScopeOf } from '../services/jiraPlanService.js';
import { askFor as askForJiraBugs } from '../services/jiraAutoBugService.js';
import * as lookService from '../services/lookService.js';
import { retryDecision, earlierCloudMinutes } from '../lib/runRetry.js';
import { resolveRunLayers } from '../services/runVariables.js';
import { withScreenshotLink } from '../lib/screenshotLinks.js';
import { keyMayCall } from '../middleware/keyScope.js';

const router = Router();

// Where a run would go if it were started now, and why (lib/runRoute.js). The dashboard
// shows this in place of a "where to run" choice, and says up front when nothing can run.
//   ?sessionId=…&environmentId=…  the test and its environment: a test of a site on the
//                                 person's own machine or network cannot go everywhere
//   ?engines=firefox,webkit       built-in engines beyond Chromium the run would use
//   ?grid=1                       a BrowserStack run    ?execution=local  computers only
//   ?from=<computer name>         asked from inside the desktop app on that computer
// Without a test it answers for an ordinary run: "can this organization run anything now".
router.get('/run-route', async (req, res) => {
  try {
    if (!req.orgId) return res.status(400).json({ ok: false, error: 'No workspace' });
    const requestedBy = requesterOf(req.auth);
    const engines = String(req.query.engines || '').split(',').map(e => e.trim()).filter(e => jobService.isExtraEngine(e));
    const grid = req.query.grid === '1';
    let scope = 'public', proxy = false, minApp = null;
    if (req.query.sessionId) {
      const session = await sessionService.getSessionById(String(req.query.sessionId));
      if (!session) return res.status(404).json({ ok: false, error: 'Session not found' });
      // With the steps of the tests it uses (an address one of those opens counts too). A
      // step that cannot be put in place is the run's own refusal to give: its own steps then.
      const { actions, includedSessionIds } = await actionsForRun(session.id).catch(async () => ({ actions: await sessionService.getActionsBySession(session.id), includedSessionIds: [] }));
      const environmentId = chooseEnvironmentId(req.query.environmentId, session.default_environment_id);
      // Best effort: a variable that cannot be read now is the run's own refusal to give.
      const layers = await resolveRunLayers({ environmentId, sessionId: session.id, actions, includedSessionIds }).catch(() => null);
      const variables = layers?.environmentVariables || {};
      // The addresses as the run would open them: moved to the environment's BASE_URL.
      let runActions = actions;
      try { runActions = rewriteBaseUrl(actions, variables.BASE_URL).actions; } catch { /* the run says so */ }
      const filled = substituteVariables(runActions, layers?.variables || {});
      // The steps and the test's own settings ("Fail a step when the page…"): the same rule as dispatchRun.
      minApp = neededAppFor(filled, { filled: true, failWhen: session.fail_when, written: runActions });
      scope = testScope(filled);
      proxy = !!proxyFromVariables(variables);
    }
    // The server's own runners take a run no computer can (lib/runRoute.js); nothing limits them.
    const hostedFeature = true;
    const routing = { execution: grid ? 'hosted' : req.query.execution === 'local' ? 'local' : 'auto', hostedFeature, cloudAllowed: true, sharing: true, scope, proxy, requestedBy };
    const computers = await jobService.listComputers(req.orgId);
    const route = routeJob(routing);
    const predicted = predictRoute({ route, computers, requestedBy, engines, minApp, fromComputer: startedOn({ fromComputer: req.query.from, fromComputerState: req.query.fromState }) });
    res.json({
      ok: true,
      route: {
        ...(predicted.place === 'cloud' && !(await serverRunnerOnline()) ? withoutServerRunner(predicted) : predicted),
        kind: route.kindRequired, scope, hostedFeature, sharing: routing.sharing,
        // Computers of the organization at all, whoever may use them: "get the desktop app" or "open it".
        computers: computers.length, computersOnline: computers.filter(c => c.online).length,
        mine: computers.filter(c => requestedBy && c.userId === requestedBy).length,
      },
    });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, ...(err.code ? { code: err.code } : {}), error: err.message });
  }
});

router.post('/sessions/:sessionId/run', async (req, res) => {
  try {
    const session = await sessionService.getSessionById(req.params.sessionId);
    if (!session) return res.status(404).json({ ok: false, error: 'Session not found' });

    // The test's own steps, with the steps of the tests it uses in their places
    // (lib/includedTests.js; a step that cannot be put in place refuses the run, 422).
    // A test that starts with a helper (services/runOrderService.js), run by a computer or the
    // cloud on one browser: the helper runs first, as a run of its own, and this run waits for it
    // and starts from what it hands on, without that first step. In the person's own browser, on
    // several browsers or a dataset's rows, the helper's steps run inside the test as before.
    // The rows of the test's data list for the environment this run uses (services/testDataService.js);
    // `datasets` narrows the run to some of the list's datasets, [] = once, as written; `rows` to the rows
    // named, for this run only (testDataService.rowsForRun says which may be named).
    const { rowsForRun } = await import('../services/testDataService.js');
    const ids = (v) => (Array.isArray(v) ? v.map(String) : null);
    const dataRows = await rowsForRun(session.id, chooseEnvironmentId(req.body?.environmentId, session.default_environment_id), { datasets: ids(req.body?.datasets), rows: ids(req.body?.rows) });
    const plainRun = req.body?.execution !== 'browser' && !req.body?.grid && !(Array.isArray(req.body?.engines) && req.body.engines.length) && !dataRows.length;
    let helper = plainRun ? await runOrder.leadingHelper(session.id) : null;
    let { actions, includedSessionIds, stepsHash } = await actionsForRun(req.params.sessionId, { withoutStep: helper?.stepId || null });
    // A test that is nothing but its helper is the helper's steps, run as they are.
    if (helper && actions.length === 0) { helper = null; ({ actions, includedSessionIds, stepsHash } = await actionsForRun(req.params.sessionId)); }
    if (actions.length === 0) return res.status(400).json({ ok: false, error: 'Session has no actions' });
    // A test with a dataset of its own (a test from code the code runs once per row) runs once per
    // row, wherever it is started: one row alone would test less than the code does. The person's own
    // browser runs one test at a time: testDataService.rowForBrowser says what it does with the rows.
    let browserRow = null;
    if (req.body?.execution === 'browser' && dataRows.length) {
      const { rowForBrowser } = await import('../services/testDataService.js');
      const said = await rowForBrowser(dataRows, actions);
      if (said.refused) return res.status(400).json({ ok: false, code: 'BROWSER_NOT_SUPPORTED', error: said.refused });
      browserRow = said.row;
    } else if (dataRows.length) {
      const { runDataset } = await import('../services/datasetRunService.js');
      try {
        const result = await runDataset({ sessionId: session.id, datasetId: dataRows[0].datasetId, fromList: dataRows, environmentId: req.body?.environmentId, execution: req.body?.execution, device: req.body?.device, triggeredBy: req.body?.triggeredBy || 'dashboard', orgId: req.orgId, auth: req.auth, fromComputer: startedOn(req.body || {}) });
        if (result.queuedForOfflineWorker) res.set('X-QA-Queued-For', 'offline-worker');
        return res.status(201).json({ ok: true, run: result.runs[0], runs: result.runs, matrixId: result.matrixId, perRow: true, datasetId: result.datasetId });
      } catch (err) {
        if (err.body) return res.status(err.status).json(err.body);
        throw err;
      }
    }

    const project = await projectService.getProjectById(session.project_id);
    const figmaConfig = projectService.figmaConfigFor(project);

    const basicAuth = req.body.basicAuth || null;
    // A browser run replays inside the user's own Chrome through the extension, so it is
    // always the desktop profile and never needs a worker.
    const browserRun = req.body.execution === 'browser';
    const device = requireDeviceProfile(browserRun ? DEFAULT_DEVICE : (req.body.device || DEFAULT_DEVICE));
    // No device named: the run replays at the size the test was recorded at, when it has
    // one (runService.createRun). A browser run is the person's own window, whatever its size.
    const noDeviceAsked = !browserRun && !req.body.device;

    // Cross-browser run on the organization's own BrowserStack account: one run per browser
    // target, grouped by a matrix id. Needs stored credentials; our worker
    // (local or hosted) only orchestrates, so no hosted minutes are charged for it.
    const gridTargets = browserRun ? null : requireGridTargets(req.body.grid);
    // Built-in engines (`engines: ['chromium','firefox','webkit']`): Playwright's own
    // browsers launched by our runner, no BrowserStack. One run per engine, grouped by the
    // same matrix id as BrowserStack targets, and the two may be mixed in one comparison.
    // `['chromium']` alone is the ordinary run.
    const requestedEngines = browserRun ? null : requireEngines(req.body.engines);
    const engines = requestedEngines && (gridTargets || enginesNeedCrossBrowser(requestedEngines)) ? requestedEngines : null;
    // Replay speed (`stepDelayMs`, 0-5000): a pause after each step, for a run on the
    // person's own computer or in their browser only; refused for anything that may run in
    // the cloud or on BrowserStack (lib/stepDelay.js).
    const stepDelayMs = requireStepDelay(req.body.stepDelayMs);
    requireStepDelayTarget(stepDelayMs, { execution: req.body.execution, grid: !!gridTargets, engines: !!engines });
    // One entry per run to create; a plain run is the single `null`.
    const targets = [...(engines || []).map(engine => ({ engine })), ...(gridTargets || []).map(target => ({ target }))];
    if (targets.length === 0) targets.push(null);
    const columnOf = (t) => (t?.engine ? engineRunColumn(t.engine) : t?.target ? gridRunColumn(t.target) : null);
    let gridCreds = null;
    let gridOnHosted = false;
    if (gridTargets || engines) {
      // Phone and tablet emulation is Chromium only (lib/devices.js).
      requireDeviceForEngines(device, [...(engines || []), ...(gridTargets || [])]);
      // The BrowserStack key travels in the job. It goes to the server's own runners, whatever
      // `execution` asked for, so the key never reaches a member's computer.
      gridOnHosted = !!gridTargets;
    }
    if (gridTargets) {
      gridCreds = await gridCredentials(req.orgId);
      if (!gridCreds) return res.status(409).json({ ok: false, code: 'GRID_NOT_CONFIGURED', error: 'Connect your BrowserStack account under Settings → BrowserStack before running cross-browser tests.' });
    }

    // A word that is none of them is refused: taken as `auto`, a run meant for this computer could go to the cloud.
    if (req.body.execution != null && !['auto', 'local', 'hosted', 'browser'].includes(req.body.execution)) return res.status(400).json({ ok: false, code: 'BAD_EXECUTION', error: '`execution` is one of auto, local or hosted.' });
    const requested = ['auto', 'local', 'hosted'].includes(req.body.execution) ? req.body.execution : 'auto';

    // Environment + dataset-row variables, resolved before anything is created: when they
    // cannot be (a secret no longer decrypts, the environment is unreadable) there is no
    // honest run to start, and the caller gets the reason instead of a run on wrong data.
    // `environmentId: 'none'` is "no environment" said on purpose; left out, the test's default is used.
    const environmentId = chooseEnvironmentId(req.body.environmentId, session.default_environment_id);
    // prepareRun also moves the step addresses to the environment's BASE_URL (runActions),
    // keeps HEADER_* / PROXY_URL out of the steps (stepVars) and refuses a run whose steps
    // name a variable nothing defines (422 VARIABLES_UNRESOLVED, `variables: [{ name, steps }]`).
    // `variables` below is the ENVIRONMENT's own variables only: request headers, the proxy
    // and browser settings are never read from a dataset row or a recorded secret.
    // `made`: the values the run makes up for itself, as its page says them ("Made new for this run").
    let variables, runActions, stepVars, sources, recordedIn, made, baseUrl;
    // A run in the person's own browser: that browser is in the person's time zone, and says so in
    // the request (`timezone`, the recorder's own reading of it). The days the run makes up are its days.
    // Checked first; the numbers of a counter are taken when nothing refuses the run any more (below).
    const asked = { environmentId, sessionId: req.params.sessionId, actions, includedSessionIds, datasetRowId: browserRow?.id || null, browserTimezone: browserRun ? req.body?.timezone : null };
    let counters;
    try { ({ environmentVariables: variables, actions: runActions, stepVariables: stepVars, sources, recordedIn, made, baseUrl, counters } = await prepareRun({ ...asked, checkOnly: true })); }
    catch (err) { return res.status(err.status || 500).json({ ok: false, code: err.code, ...(err.variables ? { variables: err.variables } : {}), error: err.message }); }

    // A BrowserStack browser is in their data centre: it cannot open an address on the
    // customer's own machine or network, and we run no tunnel. Refused before any run exists.
    if (gridTargets && isPrivateAddress(firstAddress(substituteVariables(actions, variables)))) {
      return res.status(400).json({ ok: false, code: 'GRID_PRIVATE_ADDRESS', error: GRID_PRIVATE_ADDRESS_MESSAGE });
    }

    // "Run again" for one column of a comparison: the new run joins the same matrix at the
    // same position as a later attempt (`grid.matrixAttempt`), and the page shows the newest.
    let matrixId = targets.length > 1 ? randomUUID() : null;
    let rerun = null;
    if (req.body.matrixId != null) {
      const index = Number(req.body.matrixIndex);
      if (targets.length !== 1 || !targets[0] || !Number.isInteger(index) || index < 0) return res.status(400).json({ ok: false, error: 'Running one column again takes matrixId, matrixIndex and exactly one browser' });
      const { rows: siblings } = await query(`SELECT grid FROM runs WHERE matrix_id::text = $1 AND session_id = $2`, [String(req.body.matrixId), req.params.sessionId]);
      if (siblings.length === 0) return res.status(404).json({ ok: false, error: 'Matrix not found' });
      rerun = { index, attempt: siblings.filter(s => Number(s.grid?.matrixIndex) === index).length + 1 };
      matrixId = String(req.body.matrixId);
    }
    // A browser run answers with its values filled into the steps. One that would carry a
    // private value (an environment's secret variable, a dataset's secret column, a recorded
    // secret) is not for everybody: lib/browserRunSecrets.js. Decided from exactly what
    // would be sent, and before any run exists.
    let browserValues = browserRun ? runService.scopeVariables(runActions, stepVars) : null;
    const privateReason = async () => {
      // A recorded value that comes from a test this one uses was recorded by THAT test's
      // creator: looked up here, so that making a test that uses another gives nobody the
      // other's recorded secrets.
      const recordedBy = {};
      const otherIds = [...new Set(Object.values(recordedIn || {}))];
      if (otherIds.length) {
        const { rows: creators } = await query('SELECT id, created_by FROM sessions WHERE id = ANY($1)', [otherIds]);
        const creatorOf = new Map(creators.map(c => [c.id, c.created_by]));
        for (const [name, id] of Object.entries(recordedIn)) recordedBy[name] = creatorOf.get(id) ?? null;
      }
      return refusalReason({ sources, names: namesCarried(Object.keys(browserValues), baseUrl), auth: req.auth, createdBy: session.created_by, recordedBy });
    };
    if (browserRun) {
      // What the person's own browser cannot do, in one family of sentences (lib/codeImport/stepCode.js
      // browserRefusal): a step it can never do, the test's "Fail a step when the page…", a step only a
      // newer recorder does (the recorder says its version in the request: `recorder`, from 1.0.30),
      // and a test from code that has not run anywhere yet (no selectors to find its elements by here).
      const refused = browserRefusal(runActions, { recorder: recorderOf(req.body?.recorder), failWhen: session.fail_when });
      if (refused) return res.status(409).json({ ok: false, code: refused.code, steps: refused.steps, ...(refused.needs ? { needs: refused.needs } : {}), error: refused.message });
      const reason = await privateReason();
      if (reason) return res.status(403).json(browserRunRefusal(reason));
    }
    // Before any run exists and any counter moves: is there anything that can take it?
    if (!browserRun) {
      const taken = await canBeTaken({ orgId: req.orgId, auth: req.auth, execution: gridOnHosted ? 'hosted' : requested, scope: testScope(substituteVariables(runActions, stepVars)), proxy: !!proxyFromVariables(variables) });
      if (taken.refusal) return res.status(409).json(taken.refusal);
      if (taken.waitsForComputer) res.set('X-QA-Queued-For', 'offline-worker');
    }
    if (counters) {
      try { ({ environmentVariables: variables, actions: runActions, stepVariables: stepVars, sources, recordedIn, made, baseUrl } = await prepareRun(asked)); }
      catch (err) { return res.status(err.status || 500).json({ ok: false, code: err.code, ...(err.variables ? { variables: err.variables } : {}), error: err.message }); }
      if (browserRun) {
        // Asked again of the values that go out: the environment may have changed since they were looked at.
        browserValues = runService.scopeVariables(runActions, stepVars);
        const reason = await privateReason();
        if (reason) return res.status(403).json(browserRunRefusal(reason));
      }
    }
    const column = (t, i) => (t ? { grid: { ...columnOf(t), matrixIndex: rerun ? rerun.index : i, ...(rerun ? { matrixAttempt: rerun.attempt } : {}) }, matrixId } : {});
    const run = await runService.createRun(req.params.sessionId, req.body.triggeredBy, environmentId, null, device.id, browserRun ? 'browser' : null,
      { ...column(targets[0], 0), expectedSteps: actions.length, stepsHash, recordedSize: noDeviceAsked, made, startedBy: requesterOf(req.auth) });

    if (browserRun) {
      if (browserRow) {
        run.dataset_row_id = browserRow.id; run.label = String(browserRow.identifier ?? '').slice(0, 200);
        await query('UPDATE runs SET dataset_row_id = $2, label = $3 WHERE id = $1', [run.id, run.dataset_row_id, run.label]);
      }
      // The caller (the extension) executes the run itself and reports results with its
      // own token, so the payload goes back in the response instead of into the job queue.
      // Only the variables the steps reference leave the backend, resolved into the steps.
      const scoped = browserValues;
      // What this run is made of, for its results' snapshots (it has no job to hold them):
      // the steps as written, before any value is put in.
      await runService.keepRunSteps(run.id, runActions).catch(err => console.error('could not keep the steps of a browser run:', err.message));
      return res.status(201).json({
        ok: true, run,
        job: { runId: run.id, sessionId: run.session_id, projectId: project.id, actions: substituteVariables(withDesignChoice(runActions, session.design_compare), scoped), device: device.id, figma: figmaConfig ? { projectId: project.id, fileKey: project.figma_file_key || null } : null, ...(stepDelayMs ? { stepDelayMs } : {}) },
      });
    }

    const execution = requested;
    const requestHeaders = { ...(await projectService.getRequestHeaders(project.id)), ...headersFromVariables(variables) };
    const proxy = proxyFromVariables(variables);
    const browserSettings = browserSettingsFromVariables(variables);
    const dispatch = (r, t, order = null) => {
      const target = t?.target || null;
      const grid = target ? gridJobPayload(target, {
        ...gridCreds,
        sessionName: `${session.title || 'Session'} · ${gridLabel(target)}`,
        buildName: environmentId ? `${project.name} · ${variables.ENV_NAME || 'environment'}` : project.name,
        projectName: project.name,
      }) : null;
      return runService.dispatchRun(r, runActions, figmaConfig, basicAuth, stepVars, { orgId: req.orgId, execution: target && gridOnHosted ? 'hosted' : execution, requestedBy: requesterOf(req.auth), fromComputer: startedOn(req.body), requestHeaders, proxy, grid, browserSettings, engine: t?.engine?.id || null, stepDelayMs, order }).catch(async (err) => {
        console.error('Failed to queue run:', err.message);
        await runService.failRun(r.id, `The run could not be queued: ${err.message}`);
      });
    };
    let helperRun = null;
    if (helper) {
      helperRun = await runService.createRun(helper.id, req.body.triggeredBy, environmentId, null, device.id, null, { recordedSize: noDeviceAsked, startedBy: requesterOf(req.auth) });
      await runBatchService.runOneBatchedSession(null, helperRun, { id: helper.id, project_id: session.project_id }, environmentId, req.orgId, { execution, requestedBy: requesterOf(req.auth), fromComputer: startedOn(req.body), order: { handOn: true } });
      helperRun = await runService.getRunById(helperRun.id).catch(() => helperRun);
    }
    dispatch(run, targets[0], helperRun ? { waitFor: helperRun.id } : null);

    // The other browsers of a matrix: one more run each, same session, environment and device.
    const runs = [run];
    for (const [i, t] of targets.slice(1).entries()) {
      const r = await runService.createRun(req.params.sessionId, req.body.triggeredBy, environmentId, null, device.id, null, { ...column(t, i + 1), expectedSteps: actions.length, stepsHash, recordedSize: noDeviceAsked, made, startedBy: requesterOf(req.auth) });
      runs.push(r);
      dispatch(r, t);
    }

    res.status(201).json({ ok: true, run, ...(matrixId ? { runs, matrixId } : {}), ...(helperRun ? { helperRun: { id: helperRun.id, status: helperRun.status, sessionId: helper.id, title: helper.title } } : {}) });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, ...(err.code ? { code: err.code } : {}), error: err.message });
  }
});

// Device emulation profiles a run can be executed with.
router.get('/devices', (_req, res) => res.json({ ok: true, devices: DEVICE_PROFILES, default: DEFAULT_DEVICE }));

router.get('/runs', async (req, res) => {
  try {
    const { projectId, sessionId } = req.query;
    let runs;
    if (sessionId) {
      runs = await runService.getRunsBySession(sessionId);
    } else if (projectId) {
      runs = await runService.getRunsByProject(projectId);
    } else {
      return res.status(400).json({ ok: false, error: 'projectId or sessionId query param required' });
    }
    await markRuns(runs);
    // A failed run in the sentence its own page leads with (`failure_line`, added 2026-12-07).
    await withFailureLines(runs);
    res.json({ ok: true, runs });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// What started or ended and concerns the person signed in (runService.listRunNotices): runs
// on a computer of the organization, and with ?cloud=1 their own runs in the cloud. Read by
// the desktop app every few seconds:
//   ?since=<the `now` of the answer before>   (none: nothing yet, only `now` to start from)
//   ?cloud=1                                  (the app from 1.1.23, which has the words for it)
// A person only: an organization key is nobody to tell.
router.get('/runs/notices', async (req, res) => {
  try {
    if (req.auth?.type !== 'user' || !req.auth.userId || !req.orgId) return res.status(403).json({ ok: false, error: 'Sign in to read your notices' });
    const raw = typeof req.query.since === 'string' ? req.query.since : '';
    const since = raw && !Number.isNaN(Date.parse(raw)) ? new Date(raw).toISOString() : null;
    const { now, runs } = await runService.listRunNotices({ orgId: req.orgId, userId: req.auth.userId, since, cloud: req.query.cloud === '1' });
    await markRuns(runs);
    res.json({ ok: true, now, runs });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/runs/batch', async (req, res) => {
  try {
    // `limit` (1-100, default 50) and `before` (the `next` of the page before) page the list.
    const page = await runBatchService.listRunBatchesPage(req.orgId, { limit: req.query.limit, before: req.query.before });
    res.json({ ok: true, batches: page.batches, next: page.next });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, ...(err.code ? { code: err.code } : {}), error: err.message });
  }
});

// The computer named by `onWorker` in POST /runs/batch: a pipeline computer (kind `ci`) of this
// organization, registered with the very key that starts the batch, and heard from just now.
async function pipelineWorkerOf(req, id) {
  const no = (status, code, error) => ({ refused: true, status, code, error });
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id))) return no(400, 'BAD_WORKER', 'onWorker must be the id of the computer that runs the batch');
  if (req.auth?.type !== 'apikey' || !req.auth.keyId) return no(403, 'KEY_ONLY', 'Only a pipeline key runs a batch on its own computer');
  const { rows: [w] } = await query(
    `SELECT id, org_id, kind, api_key_id, last_seen_at > NOW() - interval '2 minutes' AS online FROM workers WHERE id = $1`, [id]);
  if (!w || w.org_id !== req.orgId || w.kind !== 'ci' || w.api_key_id !== req.auth.keyId) return no(404, 'WORKER_NOT_FOUND', 'There is no pipeline computer of this key with that id. Register it first (replayable-runner run-batch --here does).');
  if (!w.online) return no(409, 'WORKER_OFFLINE', 'That computer has not been heard from in the last 2 minutes.');
  return { id: w.id };
}

// A batch when nothing is there to run any of it: refused, like a single run.
async function nothingTakesBatch(req, res) {
  const { refusal } = await canBeTaken({ orgId: req.orgId, auth: req.auth });
  if (refusal) res.status(409).json(refusal);
  return !!refusal;
}

router.post('/runs/batch', async (req, res) => {
  try {
    const { tag, environmentName, triggeredBy, projectIds, story, github, aiAnalysis } = req.body;
    // `rerunOf`: the tests of that batch again, each as it ran there (environment, screen, browser, row of data).
    // Here and not at /rerun-failed: an assistant may start batches and nothing else (middleware/keyScope.js).
    if (req.body.rerunOf != null) {
      if (tag || story || req.body.all || req.body.savedBatch != null || req.body.jiraSprint != null || req.body.jiraVersion != null) return res.status(400).json({ ok: false, code: 'MATCH_AMBIGUOUS', error: 'rerunOf names its own tests: give it alone.' });
      if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(req.body.rerunOf))) return res.status(400).json({ ok: false, error: 'rerunOf must be the id of a batch' });
      if (await nothingTakesBatch(req, res)) return;
      const again = await runBatchService.rerunFailed(req.body.rerunOf, req.orgId, { whole: true, requestedBy: requesterOf(req.auth), fromComputer: startedOn(req.body) });
      return res.status(201).json({ ok: true, ...again, dashboardUrl: (process.env.DASHBOARD_URL || 'http://localhost:3000').replace(/\/$/, '') });
    }
    const device = requireDeviceProfile(req.body.device || DEFAULT_DEVICE);
    // `onWorker`: every run of the batch on that one computer, and nowhere else (no other computer,
    // never the cloud): a pipeline's own machine (`replayable-runner run-batch --here`). Only a pipeline
    // computer this same key registered: a key cannot send its batch to somebody's desktop app.
    const onWorker = req.body.onWorker != null ? await pipelineWorkerOf(req, req.body.onWorker) : null;
    if (onWorker && onWorker.refused) return res.status(onWorker.status).json({ ok: false, code: onWorker.code, error: onWorker.error });
    if (!onWorker && await nothingTakesBatch(req, res)) return;
    // `savedBatch`: a saved batch by name or id (services/savedBatchService.js): its own tests, lines and
    // environment. Nothing else selects tests then.
    if (req.body.savedBatch != null) {
      if (tag || story || req.body.all || req.body.jiraSprint != null || req.body.jiraVersion != null) return res.status(400).json({ ok: false, code: 'MATCH_AMBIGUOUS', error: 'A saved batch names its own tests: give savedBatch alone, without tag, story or all.' });
      const orgId = req.orgId ?? (await query('SELECT default_org_id() AS id')).rows[0].id;
      const saved = await savedBatchService.find(orgId, req.body.savedBatch);
      if (!saved) return res.status(404).json({ ok: false, code: 'SAVED_BATCH_NOT_FOUND', error: `There is no saved batch called “${String(req.body.savedBatch).slice(0, 120)}”.` });
      const jiraBugs = req.body.jiraBugs != null ? await askForJiraBugs(req.orgId, req.auth, req.body.jiraBugs) : null;
      // An environment named here is used instead of the plan's own (one plan serves every environment).
      let environment;
      if (req.body.environmentId || environmentName) {
        environment = req.body.environmentId ? (/^[0-9a-f-]{36}$/i.test(String(req.body.environmentId)) ? await environmentService.getEnvironmentById(req.body.environmentId) : null) : await environmentService.getEnvironmentByName(String(environmentName).trim(), orgId);
        if (!environment || (environment.org_id && environment.org_id !== orgId)) return res.status(404).json({ ok: false, code: 'ENVIRONMENT_NOT_FOUND', error: `There is no environment called “${String(environmentName || req.body.environmentId).slice(0, 120)}”.` });
      } else if (req.body.asRecorded === true) environment = null;
      // Browsers named here are used instead of the plan's own (`engines`); none named = the plan's.
      const asked = req.body.engines != null ? requirePlanBrowsers(req.body.engines) : undefined;
      const result = await runBatchService.runSavedBatch(saved, orgId, { triggeredBy, requestedBy: requesterOf(req.auth), fromComputer: startedOn(req.body), onWorker: onWorker?.id || null, device: device.id, recordedSize: !req.body.device, github, aiAnalysis: aiAnalysis === true, jiraBugs, environment, ...(asked !== undefined ? { engines: asked } : {}) });
      if (jiraBugs) await audit.record(req, { action: 'jira.batch_bugs', target: { type: 'batch', id: result.batchId }, details: { space: jiraBugs.space } }).catch(() => {});
      return res.status(201).json({ ok: true, ...result, dashboardUrl: (process.env.DASHBOARD_URL || 'http://localhost:3000').replace(/\/$/, '') });
    }
    // `engines`: every test of the batch once per built-in engine (Chromium, Firefox, WebKit).
    // More than plain Chromium needs the same feature as a single cross-browser run.
    const requestedEngines = requireEngines(req.body.engines);
    const engines = enginesNeedCrossBrowser(requestedEngines) ? requestedEngines : null;
    if (engines) requireDeviceForEngines(device, engines);
    // The tests of a Jira sprint or version (`jiraSprint` / `jiraVersion`: Jira's id), as the person
    // who starts it sees them in Jira: their own connection, so a person's session only.
    let jiraScope = null;
    if (req.body.jiraSprint != null || req.body.jiraVersion != null) {
      if (tag || story) return res.status(400).json({ ok: false, error: 'provide tag or story, not both' });
      if (req.auth?.type !== 'user' || req.auth.scope) return res.status(403).json({ ok: false, code: 'PERSON_ONLY', error: 'Sign in to the dashboard to run a Jira sprint or version: Jira is read as you.' });
      jiraScope = await jiraScopeOf(req.orgId, req.auth.userId, { sprint: req.body.jiraSprint ?? null, version: req.body.jiraVersion ?? null });
    }
    // `jiraBugs` { space, typeId, picture }: the person starting it asks for a Jira bug for each test that
    // really fails, made as them (services/jiraAutoBugService.js). Checked before anything starts.
    const jiraBugs = req.body.jiraBugs != null ? await askForJiraBugs(req.orgId, req.auth, req.body.jiraBugs) : null;
    // `all: true`: every recorded test of `projectIds` (of every project without them), instead of a tag or
    // story. `asRecorded: true`: no environment for the batch; each test runs on its own default
    // environment, or as it was recorded. Both are said on purpose: left out, a tag (or story) and an
    // environment are required as before.
    const result = await runBatchService.createRunBatch(tag, environmentName, triggeredBy, projectIds, story, req.orgId, { requestedBy: requesterOf(req.auth), fromComputer: startedOn(req.body), onWorker: onWorker?.id || null, device: device.id, recordedSize: !req.body.device, github, aiAnalysis: aiAnalysis === true, engines, environmentId: req.body.environmentId, jiraScope, jiraBugs, all: req.body.all === true, asRecorded: req.body.asRecorded === true });
    if (jiraBugs) await audit.record(req, { action: 'jira.batch_bugs', target: { type: 'batch', id: result.batchId }, details: { space: jiraBugs.space } }).catch(() => {});
    // The CLI links commit statuses and its job summary to the dashboard.
    res.status(201).json({ ok: true, ...result, dashboardUrl: (process.env.DASHBOARD_URL || 'http://localhost:3000').replace(/\/$/, '') });
  } catch (err) {
    if (err.refusal) return res.status(403).json(err.refusal);
    const status = err.status || (err.code === 'TAG_REQUIRED' || err.code === 'ENVIRONMENT_NAME_REQUIRED' || err.code === 'MATCH_AMBIGUOUS' ? 400 : 500);
    // Of Jira's errors only our own sentence and code are said (routes/jira.js publicError).
    if (/^JIRA_[A-Z_]+$/.test(err.code || '') && Number.isInteger(err.status)) return res.status(err.status).json({ ok: false, code: err.code, error: err.message });
    res.status(status).json({ ok: false, error: err.message, ...(['DEVICE_ENGINE', 'TOO_MANY_RUNS', 'TOO_MANY_ROWS', 'EMPTY_BATCH', 'ROW_GONE', 'ENVIRONMENT_GONE', 'GRID_NOT_CONFIGURED', 'BATCH_RUNNING', 'SAVED_BATCH_GONE', 'NOTHING_FAILED', 'NOTHING_TO_RUN'].includes(err.code) ? { code: err.code } : {}), ...(err.code === 'CAP_REACHED' ? { code: err.code, cap: err.cap, limit: err.limit, used: err.used, ...(err.summary ? { summary: err.summary } : {}) } : {}) });
  }
});

// What a batch would do, before it is started (the dashboard's form): how many tests the selection
// names, how many can run and why the others cannot. Reads only; the same organization scope as the
// batch itself (projectIds and environmentId in the query are checked by orgScope like any id).
//   ?tag=… | ?story=… | ?all=1   &projectIds=…&projectIds=…   &environmentId=…
// Before /runs/batch/:id so "preview" is not read as a batch id.
router.get('/runs/batch/preview', async (req, res) => {
  try {
    const one = (v) => (Array.isArray(v) ? v[0] : v);
    const list = (v) => (v == null || v === '' ? [] : Array.isArray(v) ? v : [v]).map(String);
    const preview = await runBatchService.previewRunBatch({
      tag: one(req.query.tag) ? String(one(req.query.tag)) : null, story: one(req.query.story) ? String(one(req.query.story)) : null, all: one(req.query.all) === '1' || one(req.query.all) === 'true',
      projectIds: list(req.query.projectIds), environmentId: one(req.query.environmentId) ? String(one(req.query.environmentId)) : null,
    }, req.orgId);
    res.json({ ok: true, preview });
  } catch (err) {
    const status = err.status || (err.code === 'TAG_REQUIRED' || err.code === 'MATCH_AMBIGUOUS' ? 400 : 500);
    res.status(status).json({ ok: false, ...(err.code ? { code: err.code } : {}), error: err.message });
  }
});

// The tests of a finished batch that failed, again, as a batch of their own: the same
// environments, screen size and browsers. The first batch keeps its results.
router.post('/runs/batch/:id/rerun-failed', async (req, res) => {
  try {
    if (await nothingTakesBatch(req, res)) return;
    const result = await runBatchService.rerunFailed(req.params.id, req.orgId, {
      requestedBy: requesterOf(req.auth), fromComputer: startedOn(req.body),
    });
    res.status(201).json({ ok: true, ...result });
  } catch (err) {
    if (err.refusal) return res.status(403).json(err.refusal);
    res.status(err.status || 500).json({ ok: false, ...(err.code ? { code: err.code } : {}), error: err.message });
  }
});

// "Run this group again": one group of a batch plan's batch (its `group_key`), as a new batch.
router.post('/runs/batch/:id/rerun-group', async (req, res) => {
  try {
    if (await nothingTakesBatch(req, res)) return;
    const result = await runBatchService.rerunGroup(req.params.id, req.body?.group, req.orgId, { requestedBy: requesterOf(req.auth), fromComputer: startedOn(req.body) });
    res.status(201).json({ ok: true, ...result });
  } catch (err) {
    if (err.refusal) return res.status(403).json(err.refusal);
    res.status(err.status || 500).json({ ok: false, ...(err.code ? { code: err.code } : {}), error: err.message });
  }
});

router.get('/runs/batch/:id', async (req, res) => {
  try {
    const result = await runBatchService.getRunBatch(req.params.id);
    if (!result) return res.status(404).json({ ok: false, error: 'Batch not found' });
    await markRuns(result.runs || []);
    // Added: the batch waits for a computer that is not there (the page says it once, at the top).
    if (result.batch.status === 'running' && !(result.runs || []).some(r => r.status === 'running')) {
      result.batch.waiting_for_computer = await jobService.waitingForComputer(req.orgId, (result.runs || []).filter(r => r.status === 'queued').map(r => r.id));
    }
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// The runs started together across several browsers, with their step results, for the
// step-by-browser matrix. Before /runs/:id so "matrix" is not read as a run id.
// Links to pictures go only to a caller that may open the pictures itself: a worker key reads a run's
// results and no picture (middleware/keyScope.js).
const withPictures = (req, runId, rows) => (req.auth?.type === 'apikey' && !keyMayCall(req.auth.kind, 'GET', `/screenshots/${runId}/step-001.png`)
  ? rows : rows.map((r) => withScreenshotLink(r)));

router.get('/runs/matrix/:matrixId', async (req, res) => {
  try {
    const matrix = await runService.getMatrix(req.params.matrixId);
    if (!matrix) return res.status(404).json({ ok: false, error: 'Matrix not found' });
    await markRuns(matrix.runs || []);
    res.json({ ok: true, ...matrix, results: withPictures(req, req.params.matrixId, matrix.results || []) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/runs/:id', async (req, res) => {
  try {
    const run = await runService.getRunById(req.params.id);
    if (!run) return res.status(404).json({ ok: false, error: 'Run not found' });
    await markRuns([run]);
    // Added: a queued run that only a computer may take, and none that may is online.
    if (run.status === 'queued') run.waiting_for_computer = await jobService.waitingForComputer(req.orgId, [run.id]);
    res.json({ ok: true, run });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// "Stop" (services/stopService.js): a run, a comparison or a batch ends now. For a person of the
// organization who may change things, like deleting one; a viewer is refused before this. Pressed when
// it had just ended, it changes nothing and says so (`already`).
const stopOf = (stop, idParam) => async (req, res) => {
  try {
    if (req.auth?.type !== 'user' || req.auth.scope) return res.status(403).json({ ok: false, code: 'PERSON_ONLY', error: 'A run is stopped by a person signed in to the dashboard' });
    if (!['owner', 'admin', 'member'].includes(req.auth.role)) return res.status(403).json({ ok: false, error: 'Your role may not stop runs' });
    res.json({ ok: true, ...await stop(req.params[idParam], req.auth.userId) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
};
router.post('/runs/batch/:id/stop', stopOf(stopService.stopBatch, 'id'));
router.post('/runs/matrix/:matrixId/stop', stopOf(stopService.stopMatrix, 'matrixId'));
router.post('/runs/:id/stop', stopOf(stopService.stopRun, 'id'));

// One run, deleted for good (the usability review of 2026-12-06, B20: there was no way to remove a
// single run). For a person of the organization who may change things: owner, admin or member. A
// viewer is refused before this (middleware/viewOnly.js), another organization's run is "not found"
// (middleware/scope.js), and no key deletes a run: the recorder's, a pipeline's and a computer's keys
// only make and report runs. Only a run that is over.
router.delete('/runs/:id', async (req, res) => {
  try {
    if (req.auth?.type !== 'user' || req.auth.scope) return res.status(403).json({ ok: false, code: 'PERSON_ONLY', error: 'A run is deleted by a person signed in to the dashboard' });
    if (!['owner', 'admin', 'member'].includes(req.auth.role)) return res.status(403).json({ ok: false, error: 'Your role may not delete runs' });
    const run = await runService.getRunById(req.params.id);
    if (!run) return res.status(404).json({ ok: false, error: 'Run not found' });
    const done = await runService.deleteRun(req.params.id);
    if (done === 'missing') return res.status(404).json({ ok: false, error: 'Run not found' });
    if (done === 'going') return res.status(409).json({ ok: false, code: 'RUN_GOING', error: 'This run is not over yet. Wait until it has ended, then delete it.' });
    await audit.record(req, { action: 'run.deleted', target: { type: 'test', id: run.session_id, name: run.session_title }, details: { status: run.status } });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/runs/:id/results', async (req, res) => {
  try {
    const results = await runService.getRunResults(req.params.id);
    res.json({ ok: true, results: withPictures(req, req.params.id, results) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// A worker reporting for a job sends X-Job-Id / X-Job-Attempt. When that attempt is no
// longer the one holding the run (its lease expired and the job was requeued or leased
// again), nothing it reports may land: 409 STALE_ATTEMPT, and the worker stops. Callers
// without the headers (the extension's browser runs, the legacy push runner) are not fenced.
async function refuseStaleAttempt(req, res) {
  const fence = jobService.fenceFromHeaders(req.headers);
  req.jobAttempt = null;
  if (!fence) return false;
  if (fence.invalid) { res.status(400).json({ ok: false, error: 'X-Job-Id / X-Job-Attempt are not valid' }); return true; }
  const job = await jobService.getJob(fence.jobId);
  if (!jobService.isCurrentAttempt(job, { attempt: fence.attempt, runId: req.params.id })) {
    res.status(409).json({ ok: false, code: jobService.STALE_ATTEMPT, error: 'This job attempt is no longer current' });
    return true;
  }
  req.jobAttempt = fence.attempt;
  return false;
}

const RUN_STOPPED = { ok: false, code: 'RUN_STOPPED', error: 'This run was stopped.' };

// A key of a machine reports on the run whose job it holds. Without one it may not change a
// run that is over: its result is what people and stories rely on.
async function refuseFinished(req, res) {
  if (req.jobAttempt != null) return false;
  const { rows: [r] } = await query('SELECT status, stopped_at FROM runs WHERE id = $1', [req.params.id]);
  // One a person stopped: whoever still reports on it (the recorder, running it in the person's own
  // browser) is told so, and ends it.
  if (r?.stopped_at) { res.status(409).json(RUN_STOPPED); return true; }
  if (req.auth?.type !== 'apikey' || !['ci', 'worker'].includes(req.auth.kind)) return false;
  if (!r || (r.status !== 'completed' && r.status !== 'failed')) return false;
  res.status(409).json({ ok: false, code: 'RUN_FINISHED', error: 'This run is over. Its result is not changed any more.' });
  return true;
}

const RUN_STATUSES = ['running', 'completed', 'failed'];

router.put('/runs/:id/results', async (req, res) => {
  try {
    if (await refuseStaleAttempt(req, res) || await refuseFinished(req, res)) return;
    const { result: resultData } = req.body;
    await runService.addRunResult(req.params.id, resultData, { attempt: req.jobAttempt, mayTeach: req.jobAttempt != null && (req.auth?.type === 'system' || (req.auth?.type === 'apikey' && (req.auth.kind === 'worker' || req.auth.kind === 'ci'))) });
    res.json({ ok: true });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message });
  }
});

// "Looks the same as last time" (services/lookService.js). A WORKER asks for the accepted
// look of a step of its own run and hands in the picture it took, fenced like results:
//   GET /runs/:id/looks/:actionId?engine=&platform=&headed=    → { look: { width, height, png (base64) } | null }
//   PUT /runs/:id/looks/:actionId { sequence, engine, platform, headed, png (base64) } → { first }
// A PERSON reads both pictures of a step on the run's page and may accept the new one:
//   GET  /runs/:id/looks-of/:sequence         → { looks: { where, taken, accepted, same } | null }
//   POST /runs/:id/looks-of/:sequence/accept  (never a viewer: middleware/viewOnly.js)
// Only the worker doing the run, on its current attempt: these two are not for a person's
// sign-in or a key without a job (a picture handed in becomes what a person is shown as
// "what this run took", and the first one becomes the accepted look).
async function refuseWithoutJob(req, res) {
  if (await refuseStaleAttempt(req, res)) return true;
  if (req.jobAttempt == null) { res.status(403).json({ ok: false, code: 'WORKER_ONLY', error: 'Only the worker doing this run reads and hands in its pictures.' }); return true; }
  req.jobId = jobService.fenceFromHeaders(req.headers).jobId;
  return false;
}
router.get('/runs/:id/looks/:actionId', async (req, res) => {
  try {
    if (await refuseWithoutJob(req, res)) return;
    const look = await lookService.acceptedLook(req.params.id, req.jobId, req.params.actionId, { engine: req.query.engine, platform: req.query.platform, headed: req.query.headed });
    res.json({ ok: true, look: look ? { width: look.width, height: look.height, png: look.image.toString('base64') } : null });
  } catch (err) { res.status(err.status || 500).json({ ok: false, ...(err.code ? { code: err.code } : {}), error: err.message }); }
});
router.put('/runs/:id/looks/:actionId', async (req, res) => {
  try {
    if (await refuseWithoutJob(req, res)) return;
    const { sequence, engine, platform, headed, png } = req.body || {};
    if (typeof png !== 'string' || png.length > lookService.LOOK_MAX_BYTES * 1.4) return res.status(typeof png === 'string' ? 413 : 400).json({ ok: false, error: typeof png === 'string' ? 'The picture is larger than 2 MB' : 'png is required' });
    const out = await lookService.offerLook(req.params.id, req.jobId, req.params.actionId, sequence, Buffer.from(png, 'base64'), { engine, platform, headed });
    res.json({ ok: true, ...out });
  } catch (err) { res.status(err.status || 500).json({ ok: false, ...(err.code ? { code: err.code } : {}), error: err.message }); }
});
router.get('/runs/:id/looks-of/:sequence', async (req, res) => {
  try { res.json({ ok: true, looks: await lookService.looksOfStep(req.params.id, req.params.sequence) }); }
  catch (err) { res.status(err.status || 500).json({ ok: false, ...(err.code ? { code: err.code } : {}), error: err.message }); }
});
router.post('/runs/:id/looks-of/:sequence/accept', async (req, res) => {
  try {
    // A person, signed in: a worker or a pipeline's key does not decide how a page should look.
    if (req.auth?.type !== 'user' || !req.auth.userId) return res.status(403).json({ ok: false, code: 'PERSON_ONLY', error: 'A picture is accepted by a person signed in to the dashboard.' });
    const accepted = await lookService.acceptLook(req.params.id, req.params.sequence, req.auth.userId);
    await audit.record(req, { action: 'look.accepted', target: { type: 'run', id: req.params.id }, details: { sequence: Number(req.params.sequence), device: accepted.device, engine: accepted.engine, platform: accepted.platform, headed: accepted.headed } }).catch(() => {});
    res.json({ ok: true, accepted });
  } catch (err) { res.status(err.status || 500).json({ ok: false, ...(err.code ? { code: err.code } : {}), error: err.message }); }
});

// What the next run starts from (services/handoverService.js): sent once by the worker doing
// the run, before it says the run passed. Only that worker (fenced), only for a run asked to
// hand on. Never read back through the API.
router.put('/runs/:id/handover', async (req, res) => {
  try {
    if (await refuseWithoutJob(req, res)) return;
    const saved = await handoverService.saveHandover(req.params.id, req.body?.handover);
    res.json({ ok: true, ...saved });
  } catch (err) { res.status(err.status || 500).json({ ok: false, ...(err.code ? { code: err.code } : {}), error: err.message }); }
});

// The run's network log, sent once by the worker when the run ends and
// read by the run page's Network tab. Fenced like results: a superseded attempt's log does
// not replace the current one's.
router.put('/runs/:id/network-log', async (req, res) => {
  try {
    if (await refuseStaleAttempt(req, res) || await refuseFinished(req, res)) return;
    const saved = await networkLogService.saveNetworkLog(req.params.id, req.body?.log);
    res.json({ ok: true, ...saved });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message });
  }
});

// The requests the site's bot protection refused during the run (from its network log), so
// the run page can offer the ways forward even when the first page loaded.
router.get('/runs/:id/protection', async (req, res) => {
  try {
    const log = await networkLogService.getNetworkLog(req.params.id);
    res.json({ ok: true, refused: protectionRefusals(log) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/runs/:id/network-log', async (req, res) => {
  try {
    res.json({ ok: true, log: await networkLogService.getNetworkLog(req.params.id) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.put('/runs/:id/status', async (req, res) => {
  try {
    if (await refuseStaleAttempt(req, res) || await refuseFinished(req, res)) return;
    // `failureReason`: with a failed status, why (the browser could not be started, the
    // BrowserStack key was refused …). Kept only when the run has no reason yet.
    const { status, grid, failureReason, screen } = req.body;
    if (!RUN_STATUSES.includes(status)) return res.status(400).json({ ok: false, error: `status must be one of ${RUN_STATUSES.join(', ')}` });
    // A run that is over is not opened again: its result, and the time it took, are what people rely on.
    if (status === 'running' && req.jobAttempt == null && (await query("SELECT 1 FROM runs WHERE id = $1 AND status IN ('completed','failed','skipped')", [req.params.id])).rowCount) {
      return res.status(409).json({ ok: false, code: 'RUN_FINISHED', error: 'This run is over. Its result is not changed any more.' });
    }
    // A computer reports that its run failed. When the site's bot protection refused it,
    // the cloud gets one try before that is the run's answer (lib/blockedReroute.js): the
    // run stays open, nothing is notified, and the computer's attempt is over.
    if (status === 'failed' && req.jobAttempt != null) {
      const moved = await handBlockedRunToCloud(req).catch((err) => { console.error('could not hand a blocked run to the cloud:', err.message); return null; });
      if (moved) return res.json({ ok: true, run: moved, rerouted: true });
      // A test that asks for it is tried again (lib/runRetry.js): the run stays open, nobody
      // is notified of the failed try, and this attempt is over.
      const again = await retryFailedRun(req, failureReason).catch((err) => { console.error('could not queue a failed run again:', err.message); return null; });
      if (again) return res.json({ ok: true, run: again, retrying: true });
    }
    const run = await runService.updateRunStatus(req.params.id, status, { grid: grid && typeof grid === 'object' ? grid : null, failureReason, screen: screen && typeof screen === 'object' ? screen : null });
    // Stopped in this very moment, or no such run.
    if (!run) {
      const { rowCount: stopped } = await query('SELECT 1 FROM runs WHERE id = $1 AND stopped_at IS NOT NULL', [req.params.id]);
      return stopped ? res.status(409).json(RUN_STOPPED) : res.status(404).json({ ok: false, error: 'Run not found' });
    }
    if (status === 'completed' || status === 'failed') {
      usageService.recordHostedRunMinutes(run.id).catch(err => console.error('usage record failed:', err.message));
      if (run.grid?.sessionId) finishGridSession(run).catch(err => console.error('BrowserStack session update failed:', err.message));
    }
    res.json({ ok: true, run });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// → the run, open again and back in the queue for another try, or null when this failure
// is the run's answer.
async function retryFailedRun(req, failureReason) {
  const fence = jobService.fenceFromHeaders(req.headers);
  const job = await jobService.getJob(fence.jobId);
  if (!job || !job.worker_id || !(job.retries > 0)) return null;
  const worker = await jobService.getWorker(job.worker_id);
  const { rows } = await query(
    `SELECT r.retried, r.started_at,
            EXISTS (SELECT 1 FROM run_results rr WHERE rr.run_id = r.id AND rr.visual_comparison ? 'blocked') AS blocked,
            (SELECT COUNT(*)::int FROM run_results rr WHERE rr.run_id = r.id AND rr.status = 'failed') AS failed,
            (SELECT json_build_object('sequence', rr.sequence, 'error', rr.error_message,
                                      'actionType', COALESCE(rr.action_snapshot->>'action_type', (SELECT a.action_type FROM actions a WHERE a.id = rr.action_id)))
               FROM run_results rr WHERE rr.run_id = r.id AND rr.status = 'failed' ORDER BY rr.sequence LIMIT 1) AS first
     FROM runs r WHERE r.id = $1`, [req.params.id]);
  if (!rows[0]) return null;
  // The same judge as the run's end (runService.judgeRun): a run that comes out amber, its only
  // failures the steps with a known fault, is not a failure to try again.
  const knownFault = (await runService.judgeRun(req.params.id, 'failed', failureReason)).status === 'completed';
  const decision = retryDecision({
    job, worker, retried: rows[0].retried || [],
    failure: { blocked: rows[0].blocked, first: rows[0].first, failed: rows[0].failed, startedAt: rows[0].started_at, reason: runService.sanitizeFailureReason(failureReason), knownFault },
  });
  if (!decision.go) return null;
  // The next try may be the server runners' (the job is not kept on computers): they are always open.
  const computersOnly = false;
  const moved = await jobService.retryRun(job.id, job.worker_id, fence.attempt, decision.note, { computersOnly });
  if (moved) console.log(`[runs] run ${moved.run.id} failed on try ${decision.note.try} of ${decision.note.of} (${decision.note.on}): queued again${computersOnly ? ' for the organization\'s computers only' : ''}`);
  return moved ? moved.run : null;
}

// → the run, open again and on its way to the cloud, or null when it stays as it is.
async function handBlockedRunToCloud(req) {
  const fence = jobService.fenceFromHeaders(req.headers);
  const job = await jobService.getJob(fence.jobId);
  if (!job || !job.worker_id || job.kind_required !== 'any') return null;
  const worker = await jobService.getWorker(job.worker_id);
  const { rows } = await query(
    `SELECT (SELECT rr.visual_comparison->'blocked' FROM run_results rr WHERE rr.run_id = r.id AND rr.visual_comparison ? 'blocked'
               AND COALESCE(rr.visual_comparison->'blocked'->>'skipped', '') <> 'true' ORDER BY rr.sequence LIMIT 1) AS blocked,
            r.rerouted IS NOT NULL AS already
     FROM runs r WHERE r.id = $1`, [req.params.id]);
  if (!rows[0]?.blocked) return null;
  const decision = rerouteBlocked({ job, worker, blocked: rows[0].blocked, cloudAllowed: true, already: rows[0].already });
  if (!decision.go) return null;
  const moved = await jobService.handToCloud(job.id, job.worker_id, fence.attempt, decision.note);
  if (moved) console.log(`[runs] run ${moved.run.id} was refused by ${decision.note.vendor} on ${decision.note.from}: handed to the cloud`);
  return moved ? moved.run : null;
}

// After a grid run ends: mark the BrowserStack session with our verdict (their dashboard
// agrees with ours) and store the links to its page and video (ours is the system of
// record; theirs keeps video and logs for a limited time, so we link rather than copy).
async function finishGridSession(run) {
  const { rows } = await query('SELECT p.org_id FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id WHERE r.id = $1', [run.id]);
  const orgId = rows[0]?.org_id;
  if (!orgId) return;
  const creds = await gridCredentials(orgId);
  if (!creds) return;
  const { rows: failing } = await query(`SELECT sequence, error_message FROM run_results WHERE run_id = $1 AND status = 'failed' ORDER BY sequence LIMIT 1`, [run.id]);
  const reason = run.status === 'failed' ? (failing[0] ? `Step ${failing[0].sequence}: ${String(failing[0].error_message || '').split('\n')[0]}` : 'Run failed') : 'All steps passed';
  await markSession(creds.username, creds.accessKey, run.grid.sessionId, { status: run.status === 'failed' ? 'failed' : 'passed', reason }).catch(() => false);
  const details = await fetchSession(creds.username, creds.accessKey, run.grid.sessionId).catch(() => null);
  if (details) await runService.mergeRunGrid(run.id, details);
}

export default router;
