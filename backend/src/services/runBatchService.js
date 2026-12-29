import { createHash } from 'node:crypto';
import * as testData from './testDataService.js';
import { testsOfStory } from './traceabilityService.js';
import * as jobService from './jobService.js';
import * as runOrder from './runOrderService.js';
import { actionsForRun } from './includedTestsService.js';
import { query } from '../db/connection.js';
import { headersFromVariables, proxyFromVariables, browserSettingsFromVariables } from '../lib/requestHeaders.js';
import { DEFAULT_DEVICE } from '../lib/devices.js';
import { engineRunColumn, localEngine, enginesNeedCrossBrowser, planBrowser, isGridBrowser, gridRunColumn, gridJobPayload, gridLabel, firstAddress, isPrivateAddress, GRID_PRIVATE_ADDRESS_MESSAGE } from '../lib/browserstack.js';
import { substituteVariables } from '../lib/variables.js';
import { getDeviceProfile, requireDeviceForEngines } from '../lib/devices.js';
import * as sessionService from './sessionService.js';
import * as projectService from './projectService.js';
import * as notificationService from './notificationService.js';
import * as environmentService from './environmentService.js';
import * as runService from './runService.js';
import { prepareRun } from './runVariables.js';
import * as datasetService from './datasetService.js';

// At most this many rows of a test's own dataset in one batch (as a run once per row: datasetRunService).
const MAX_ROWS_PER_RUN = 200;
// More rows than one test may run with are refused before anything starts, never cut off silently.
const notTooManyRows = (rows, what) => {
  if (rows.length > MAX_ROWS_PER_RUN) throw Object.assign(new Error(`${what} would run once for each of ${rows.length} rows; at most ${MAX_ROWS_PER_RUN} rows can be run at once. Choose fewer rows.`), { status: 400, code: 'TOO_MANY_ROWS' });
  return rows;
};
import { stoppedWords } from '../lib/batchJiraBugs.js';
import { checkStepSql } from '../lib/runCounts.js';
import { batchVerdict } from '../lib/batchWords.js';
import { withFailureLines } from './runWordsService.js';

const CONCURRENCY_LIMIT = 5;

// `github` ({repo, sha, ref, runUrl}) comes from the CLI when the batch starts in GitHub
// Actions, so the report can link to the commit and the CLI can post a commit status.
export function sanitizeGithub(github) {
  if (!github || typeof github !== 'object') return null;
  const repo = /^[\w.-]+\/[\w.-]+$/.test(String(github.repo || '')) ? String(github.repo) : null;
  const sha = /^[0-9a-f]{7,40}$/i.test(String(github.sha || '')) ? String(github.sha).toLowerCase() : null;
  if (!repo || !sha) return null;
  const ref = github.ref ? String(github.ref).slice(0, 200) : null;
  const runUrl = /^https:\/\/[^\s]+$/.test(String(github.runUrl || '')) ? String(github.runUrl).slice(0, 500) : null;
  return { repo, sha, ref, runUrl };
}

// The runs one test gets in a batch: one ordinary run, or one per built-in engine when the
// batch was started with `engines` (lib/browserstack.js LOCAL_ENGINES entries). Each engine
// run carries the engine on `runs.grid` ({ provider: 'local', engine }), which is what the
// batch report groups by.
export function batchRunTargets(engines) {
  if (!Array.isArray(engines) || engines.length === 0) return [null];
  // `id` names the browser in the plan; `engine` is a built-in one our runner opens, `target` one of
  // the organization's own BrowserStack account (a batch plan may have both).
  return engines.map((b, i) => (isGridBrowser(b)
    ? { id: b.id, engine: null, target: b, grid: { ...gridRunColumn(b), matrixIndex: i } }
    : { id: b.id, engine: b.id, target: null, grid: { ...engineRunColumn(b), matrixIndex: i } }));
}

// What a batch stores as its environment when it has none of its own ("As recorded" on the
// dashboard): each test runs on its own default environment, or as it was recorded.
export const AS_RECORDED = 'As recorded';

// "No test has the tag "smoke".": the selection that names no test at all, as a sentence.
function noTestSentence({ tag = null, story = null, jiraScope = null, all = false, scoped = false } = {}) {
  if (tag) return `no test has the tag "${tag}".`;
  if (jiraScope) return `no test is linked to a story of this Jira ${jiraScope.kind}.`;
  if (story) return `no test is linked to the story "${story}".`;
  return all ? `there are no tests in ${scoped ? 'the chosen projects' : 'this workspace'} yet.` : 'no test matches.';
}
const capital = (t) => t.charAt(0).toUpperCase() + t.slice(1);

// Why none of the tests a selection names can run, in plain words: "they have no steps".
// `noSteps` and `recording` count the tests; a test without steps is never "being recorded".
export function cannotRunWords({ total = 0, noSteps = 0, recording = 0 } = {}) {
  const one = total === 1;
  if (noSteps >= total) return one ? 'it has no steps' : 'they have no steps';
  if (recording >= total) return one ? 'it is still being recorded' : 'they are still being recorded';
  return [noSteps ? `${noSteps} ${noSteps === 1 ? 'has' : 'have'} no steps` : null, recording ? `${recording} ${recording === 1 ? 'is' : 'are'} still being recorded` : null].filter(Boolean).join(' and ');
}

// Why a batch started nothing, in one sentence (stored in run_batches.failure_reason and
// returned by the API as `failure_reason`): such a batch ends `failed`, never `completed`
// with zero runs. `matched`: the recorded tests of the selection; `counts`: the tests of the
// selection in ANY state ({ total, noSteps, recording }), when the caller looked.
export function nothingQueuedReason({ matched = 0, environment = null, environmentName = '', asRecorded = false, tag = null, story = null, jiraScope = null, all = false, scoped = false, skipped = [], counts = null } = {}) {
  const none = (c) => `${c.total === 1 ? 'The test' : `None of the ${c.total} tests`} could ${c.total === 1 ? 'not ' : ''}run: ${cannotRunWords(c)}.`;
  if (matched === 0) {
    if (counts && counts.total > 0) return none(counts);
    return `Nothing ran: ${noTestSentence({ tag, story, jiraScope, all, scoped })}`;
  }
  if (!environment && !asRecorded) return `Nothing ran: there is no environment named "${environmentName}". Check the name on the Environments page (upper and lower case do not matter).`;
  const reasons = [...new Set(skipped.map(s => s.reason))];
  if (reasons.length === 1 && reasons[0] === NO_STEPS) return none(counts && counts.total > 0 ? counts : { total: matched, noSteps: matched, recording: 0 });
  return `Nothing ran: ${matched === 1 ? 'the matched test was' : `all ${matched} matched tests were`} skipped (${reasons.join('; ') || 'no reason recorded'}).`;
}
const NO_STEPS = 'session has no steps';

// The tests a selection names, as one WHERE over `sessions s JOIN projects p`: by tag, by
// story or Jira scope (their test ids), or every test (`all`), always inside the projects
// given (none = every project) and inside the organization. Steps that other tests start with
// (`code.shared`) and helper tests (`is_helper`: they run inside the tests that use them) are no
// test of their own in "all tests", as on a project's "Run all".
// Parameters: $1 tag, $2 story, $3 project ids, $4 org, $5 test ids, $6 Jira scope, $7 all.
const SELECTION_SQL = `(
         ($1::text IS NOT NULL AND $1 = ANY(s.tags))
         OR (($2::text IS NOT NULL OR $6::boolean) AND s.id = ANY($5::uuid[]))
         OR ($7::boolean AND (s.code->>'shared' = 'true') IS NOT TRUE AND NOT s.is_helper)
       )
       AND ($3::uuid[] IS NULL OR s.project_id = ANY($3::uuid[]))
       AND p.org_id = COALESCE($4, default_org_id())`;
const selectionParams = ({ tag, story, scopedProjectIds, orgId, ofStory, jiraScope, all }) => [tag || null, story || null, scopedProjectIds, orgId ?? null, ofStory, !!jiraScope, !!all];

function requireSelection({ tag, story, jiraScope, all }) {
  if (!tag && !story && !jiraScope && !all) throw Object.assign(new Error('tag or story is required'), { code: 'TAG_REQUIRED' });
  if ([tag, story, jiraScope, all].filter(Boolean).length > 1) throw Object.assign(new Error('provide tag or story, not both'), { code: 'MATCH_AMBIGUOUS' });
}

// The tests of a selection in any state, counted: how many there are, how many can run (recorded,
// with steps), and why the others cannot. A test without steps counts as that, whatever its state.
async function selectionCounts(params) {
  const { rows: [c] } = await query(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE x.steps = 0)::int AS "noSteps",
            COUNT(*) FILTER (WHERE x.steps > 0 AND x.status <> 'completed')::int AS recording,
            COUNT(*) FILTER (WHERE x.steps > 0 AND x.status = 'completed')::int AS "canRun",
            COUNT(*) FILTER (WHERE x.status = 'completed')::int AS recorded
       FROM (SELECT s.status, (SELECT COUNT(*)::int FROM actions a WHERE a.session_id = s.id) AS steps
               FROM sessions s JOIN projects p ON p.id = s.project_id
              WHERE ${SELECTION_SQL}) x`, params);
  return c;
}

// What "Start batch" would do, without starting anything (GET /runs/batch/preview): how many
// tests the selection names, how many can run, why the others cannot, and whether the plan's
// batch size allows it. `reason`: the sentence to show when it cannot be started as it is.
export async function previewRunBatch({ tag = null, story = null, all = false, projectIds = null, environmentId = null, environmentName = null } = {}, orgId) {
  requireSelection({ tag, story, all });
  const scopedProjectIds = projectIds && projectIds.length > 0 ? projectIds : null;
  const ofStory = story ? await testsOfStory(orgId, story) : [];
  const counts = await selectionCounts(selectionParams({ tag, story, scopedProjectIds, orgId, ofStory, all }));
  // An environment that is named and not there: nothing would run. None named = as recorded.
  let environmentMissing = false;
  if (environmentId) environmentMissing = !(await environmentService.getEnvironmentById(environmentId));
  else if (environmentName) environmentMissing = !(await environmentService.getEnvironmentByName(String(environmentName).trim(), orgId));
  let reason = null;
  if (counts.total === 0) reason = capital(noTestSentence({ tag, story, all, scoped: !!scopedProjectIds }));
  else if (counts.canRun === 0) reason = `${counts.total === 1 ? 'The test' : `None of the ${counts.total} tests`} can${counts.total === 1 ? 'not ' : ' '}run yet: ${cannotRunWords(counts)}.`;
  else if (environmentMissing) reason = 'That environment is no longer there. Choose another one.';
  // A tag with a batch plan runs by it (createRunBatch): the form says so and links to it.
  const plan = await (await import('./savedBatchService.js')).forSelection(orgId ?? (await query('SELECT default_org_id() AS id')).rows[0].id, { tag, story, all, projectIds: scopedProjectIds });
  return { matched: counts.total, canRun: counts.canRun, noSteps: counts.noSteps, recording: counts.recording, environmentMissing, canStart: !reason, reason, ...(plan ? { runPlan: { id: plan.id, name: plan.name, groups: plan.tests.filter(l => l.length > 1).length } } : {}) };
}

// The environment is named (`environmentName`, matched without regard to case) or given by
// id (`environmentId`, which wins). The batch stores the environment's own spelling.
// `asRecorded`: no environment for the batch: each test runs on its own default environment,
// or as it was recorded (what a single run does when none is named); the batch stores AS_RECORDED.
// `all`: every test of the projects given (of every project when none is), instead of a tag or story.
// `jiraScope`: { kind: 'sprint' | 'version', stories: [keys], testIds }: the tests of a Jira sprint or
// version, as the person who starts it sees them in Jira (services/jiraPlanService.js).
export async function createRunBatch(tag, environmentName, triggeredBy, projectIds, story, orgId, { device = DEFAULT_DEVICE, recordedSize = false, github = null, aiAnalysis = null, engines = null, environmentId = null, requestedBy = null, fromComputer = null, jiraScope = null, jiraBugs = null, all = false, asRecorded = false, onWorker = null } = {}) {
  const gh = sanitizeGithub(github);
  requireSelection({ tag, story, jiraScope, all });
  // Left out by mistake, an environment is still refused: "as recorded" is said on purpose.
  asRecorded = asRecorded === true && !environmentName && !environmentId;
  if (!environmentName && !environmentId && !asRecorded) throw Object.assign(new Error('environmentName or environmentId is required'), { code: 'ENVIRONMENT_NAME_REQUIRED' });

  let environment = null;
  if (environmentId) {
    environment = await environmentService.getEnvironmentById(environmentId);
    if (!environment) throw Object.assign(new Error('There is no environment with that id'), { code: 'ENVIRONMENT_NOT_FOUND', status: 404 });
  } else if (!asRecorded) {
    environment = await environmentService.getEnvironmentByName(String(environmentName).trim(), orgId);
  }
  environmentName = asRecorded ? AS_RECORDED : environment ? environment.name : String(environmentName).trim();

  const scopedProjectIds = projectIds && projectIds.length > 0 ? projectIds : null;
  // A selection with a batch plan (services/savedBatchService.js: a tag, a story, or every test of the
  // same projects) runs by its plan: its groups in order, its left-out steps left out, in the
  // environment chosen here. Browsers named here are used instead of the plan's own.
  if (!jiraScope && (environment || asRecorded)) {
    const resolvedOrg = orgId ?? (await query('SELECT default_org_id() AS id')).rows[0].id;
    const plan = await (await import('./savedBatchService.js')).forSelection(resolvedOrg, { tag, story, all, projectIds: scopedProjectIds });
    if (plan) return runSavedBatch(plan, orgId, { triggeredBy: triggeredBy || 'cli', requestedBy, fromComputer, onWorker, device, recordedSize, github, aiAnalysis, jiraBugs, environment, projectIds: tag || story ? scopedProjectIds : null, ...(engines ? { engines } : {}) });
  }
  // The tests of the story, read as the Traceability page reads it (lib/traceability.js storyKey).
  const ofStory = story ? await testsOfStory(orgId, story) : jiraScope ? jiraScope.testIds : [];
  const params = selectionParams({ tag, story, scopedProjectIds, orgId, ofStory, jiraScope, all });

  // `own_environment_id`: the test's default environment while it still exists (as recorded).
  const { rows: candidates } = await query(
    `SELECT s.id, s.project_id, s.title, p.name AS project_name,
            (SELECT COUNT(*)::int FROM actions a WHERE a.session_id = s.id) AS action_count,
            (SELECT e.id FROM environments e WHERE e.id = s.default_environment_id AND e.org_id = p.org_id) AS own_environment_id,
            (SELECT d.id FROM datasets d WHERE d.id = s.default_dataset_id AND d.org_id = p.org_id) AS own_dataset_id
     FROM sessions s
     JOIN projects p ON p.id = s.project_id
     WHERE s.status = 'completed'
       AND ${SELECTION_SQL}`,
    params
  );

  // The rows each test runs with (its data list for this environment), read before the batch is made.
  const rowsOf = new Map();
  if (environment || asRecorded) for (const c of candidates) {
    rowsOf.set(c.id, notTooManyRows((await testData.rowsFor(c.id, asRecorded ? c.own_environment_id || null : environment.id)).map(x => x.row), `“${c.title}”`));
  }

  const { rows: [batch] } = await query(
    `INSERT INTO run_batches (tag, story, environment_name, status, triggered_by, project_ids, org_id, device_profile, github_repo, github_sha, github_ref, github_run_url, ai_analysis, jira_scope, jira_bugs)
     VALUES ($1, $2, $3, 'running', $4, $5, COALESCE($6, default_org_id()), $7, $8, $9, $10, $11, $12, $13, $14)
     RETURNING id, tag, story, environment_name, status, triggered_by, created_at, completed_at, project_ids, device_profile, jira_scope`,
    [tag || null, story || null, environmentName, triggeredBy || 'cli', scopedProjectIds, orgId ?? null, device, gh?.repo || null, gh?.sha || null, gh?.ref || null, gh?.runUrl || null, aiAnalysis === true ? true : null, jiraScope ? JSON.stringify({ kind: jiraScope.kind, stories: jiraScope.stories }) : null, jiraBugs ? JSON.stringify(jiraBugs) : null]
  );

  // Environments are account-wide: resolved once for the whole batch (above). Every matched
  // session either all queue (the environment exists) or all skip (it doesn't). As recorded,
  // each test takes its own.
  const queued = [];
  const skipped = [];
  const toRun = [];

  for (const session of candidates) {
    const reason = batchSkipReason(session, environment, environmentName, { asRecorded });
    if (reason) {
      await query(
        `INSERT INTO run_batch_skips (batch_id, session_id, session_title, project_name, reason)
         VALUES ($1, $2, $3, $4, $5)`,
        [batch.id, session.id, session.title, session.project_name, reason]
      );
      skipped.push({ sessionId: session.id, reason });
    } else {
      toRun.push({ session, environmentId: asRecorded ? session.own_environment_id || null : environment.id });
      queued.push(session.id);
    }
  }

  if (toRun.length === 0) {
    // A batch that started nothing did not pass: it failed, and says why (the tests of the
    // selection that are not recorded yet are counted too: "None of the 4 tests could run").
    const counts = await selectionCounts(params).catch(() => null);
    const failureReason = nothingQueuedReason({ matched: candidates.length, environment, environmentName, asRecorded, tag, story, jiraScope, all, scoped: !!scopedProjectIds, skipped, counts });
    await query(`UPDATE run_batches SET status = 'failed', completed_at = NOW(), failure_reason = $2 WHERE id = $1`, [batch.id, failureReason]);
    return { batchId: batch.id, queued: [], skipped, status: 'failed', failureReason, environmentName };
  }

  // Every sibling run row must exist before createRunBatch returns — maybeCompleteBatch
  // decides "batch done" purely from which runs.batch_id rows currently exist, so a run
  // created after another sibling's catch-path check would let the batch roll up early.
  const runsToQueue = [];
  const browserTargets = batchRunTargets(engines);
  // Helpers (services/runOrderService.js): a test that starts with a helper waits for the helper's
  // own run, made once per helper, environment and browser, and started before the others. Not on
  // BrowserStack (nothing is handed on there): those runs do the helper's steps themselves.
  const helperOf = new Map();
  for (const { session } of toRun) {
    const h = session.action_count > 1 ? await runOrder.leadingHelper(session.id) : null;
    if (h) helperOf.set(session.id, h);
  }
  const helperRuns = new Map();
  const helperQueue = [];
  const helperIds = new Set([...helperOf.values()].map(h => h.id));
  for (const { session, environmentId } of toRun) {
    // A helper picked by the selection itself runs as the helper's run of the tests that use it.
    if (helperIds.has(session.id)) continue;
    // A test with a dataset of its own runs once per row (as a single run of it does): each row
    // is a run of the batch, labelled with the row.
    // Its data list for this environment (services/testDataService.js): one run per row.
    const rows = rowsOf.get(session.id) || [];
    for (const row of rows.length ? rows : [null]) {
      for (const target of browserTargets) {
        const helper = !target?.grid ? helperOf.get(session.id) : null;
        let order = null;
        if (helper) {
          const key = `${helper.id}|${environmentId || ''}|${target?.engine || ''}`;
          if (!helperRuns.has(key)) {
            const hr = await runService.createRun(helper.id, 'batch', environmentId, batch.id, device, null, { ...(target ? { grid: target.grid } : {}), recordedSize });
            helperRuns.set(key, hr);
            helperQueue.push({ run: hr, session: { id: helper.id, project_id: session.project_id }, environmentId, engine: target?.engine || null, datasetRowId: null, order: { handOn: true } });
          }
          order = { waitFor: helperRuns.get(key).id };
        }
        const run = await runService.createRun(session.id, 'batch', environmentId, batch.id, device, null, { ...(target ? { grid: target.grid } : {}), recordedSize });
        if (row) await query('UPDATE runs SET dataset_row_id = $2, label = $3 WHERE id = $1', [run.id, row.id, String(row.identifier).slice(0, 200)]);
        runsToQueue.push({ run, session, environmentId, engine: target?.engine || null, datasetRowId: row?.id || null, order, withoutStep: order ? helper.stepId : null });
      }
    }
  }

  // The helpers' runs go out first; the runs that wait for them are made waiting.
  runsToQueue.unshift(...helperQueue);
  sendOut(batch.id, runsToQueue, ({ run, session, environmentId, engine, datasetRowId, order, withoutStep }) => runOneBatchedSession(batch.id, run, session, environmentId, orgId, { engine, requestedBy, fromComputer, datasetRowId, order, withoutStep, onWorker }));

  return { batchId: batch.id, queued, skipped, status: 'running', failureReason: null, environmentName };
}

// "Run this group again" (batch plans, part 5): one group of a plan batch, or one row of a copy of it, as a
// new batch, in the same environment and projects; the group as the plan says it now. The first keeps its results.
export async function rerunGroup(batchId, groupKey, orgId, { requestedBy = null, fromComputer = null } = {}) {
  const refuse = (status, code, message) => Object.assign(new Error(message), { status, code });
  const { rows: [from] } = await query('SELECT * FROM run_batches WHERE id = $1 AND org_id = COALESCE($2, default_org_id())', [batchId, orgId ?? null]);
  if (!from) throw refuse(404, 'NOT_FOUND', 'Batch not found');
  const { rows: [r] } = await query('SELECT group_ref FROM runs WHERE batch_id = $1 AND group_key = $2 AND group_ref IS NOT NULL LIMIT 1', [batchId, String(groupKey || '')]);
  if (!from.saved_batch_id || !r) throw refuse(404, 'GROUP_NOT_FOUND', 'There is no such group in this batch.');
  if ((await query("SELECT 1 FROM runs WHERE batch_id = $1 AND group_key = $2 AND status IN ('queued', 'running') LIMIT 1", [batchId, groupKey])).rows.length) throw refuse(409, 'GROUP_RUNNING', 'This group is still running. Wait until it has finished.');
  const saved = await (await import('./savedBatchService.js')).get(from.org_id, from.saved_batch_id);
  if (!saved) throw refuse(409, 'SAVED_BATCH_GONE', 'The batch plan this came from was deleted.');
  const env = from.environment_name && from.environment_name !== AS_RECORDED ? await environmentService.getEnvironmentByName(from.environment_name, from.org_id) : null;
  if (from.environment_name && from.environment_name !== AS_RECORDED && !env) throw refuse(409, 'ENVIRONMENT_NOT_FOUND', `The environment “${from.environment_name}” this batch ran in no longer exists.`);
  // In the browser that group ran in (a plan in several browsers runs each group once per browser).
  const sizes = await sizesOfBatch(batchId, saved);
    const again = await runSavedBatch(sizes.saved, from.org_id, { triggeredBy: 'rerun', requestedBy, fromComputer, device: from.device_profile || DEFAULT_DEVICE, recordedSize: sizes.recordedSize, aiAnalysis: from.ai_analysis, environment: env, projectIds: from.project_ids || null, only: r.group_ref, engines: r.group_ref?.engine ? [planBrowser(r.group_ref.engine)].filter(Boolean) : null });
  return { batchId: again.batchId, started: again.queued.length, skipped: again.skipped };
}

// Each test ran at the size it was recorded at when no device was chosen for the batch: again so, also when
// the plan has a device since (what is run again is that batch).
async function sizesOfBatch(batchId, saved) {
  const recordedSize = (await query('SELECT 1 FROM runs WHERE batch_id = $1 AND viewport IS NOT NULL LIMIT 1', [batchId])).rowCount > 0;
  return { recordedSize, saved: recordedSize ? { ...saved, device: null } : saved };
}

// The browsers a batch's runs ran in, BrowserStack's included (null = plain Chromium).
const BROWSER_ID_SQL = `CASE WHEN r.grid->>'provider' = 'browserstack' THEN r.grid->>'id' ELSE r.grid->>'engine' END`;
async function enginesOfBatch(batchId) {
  const { rows } = await query(`SELECT ${BROWSER_ID_SQL} AS id, MIN((r.grid->>'matrixIndex')::int) AS at FROM runs r WHERE r.batch_id = $1 AND r.grid->>'provider' IN ('local', 'browserstack') GROUP BY 1 ORDER BY 2`, [batchId]);
  const list = rows.map(r => planBrowser(r.id)).filter(Boolean);
  return list.length ? list : null;
}

// The failed runs of a finished batch, started again as a new batch. A run keeps what its
// first one had: environment, screen size (its recorded size too) and browser. A run
// whose environment or test is gone is left out, and the batch says so.
// `whole`: every test of it and not only those that failed (an assistant's "Run again" for a batch that nothing
// it was started with names: the stories of a Jira sprint, the failed ones of another batch).
export async function rerunFailed(batchId, orgId, { requestedBy = null, fromComputer = null, whole = false } = {}) {
  const refuse = (status, code, message) => Object.assign(new Error(message), { status, code });
  const { rows: [from] } = await query('SELECT * FROM run_batches WHERE id = $1 AND org_id = COALESCE($2, default_org_id())', [batchId, orgId ?? null]);
  if (!from) throw refuse(404, 'NOT_FOUND', 'Batch not found');
  if (from.status === 'running') throw refuse(409, 'BATCH_RUNNING', 'This batch is still running. Wait until it has finished.');
  // One group of a plan, run on its own: that group again, not the plan.
  if (whole && from.one_group) {
    const { rows: [g] } = await query('SELECT group_key FROM runs WHERE batch_id = $1 AND group_ref IS NOT NULL LIMIT 1', [batchId]);
    const again = await rerunGroup(batchId, g?.group_key, orgId, { requestedBy, fromComputer });
    return { ...again, whole: true };
  }
  if (whole && from.saved_batch_name && !from.saved_batch_id) throw refuse(409, 'SAVED_BATCH_GONE', 'The batch plan this came from was deleted.');
  // A saved batch runs in order: its tests start from one another, so it runs again whole.
  if (from.saved_batch_id) {
    const saved = await (await import('./savedBatchService.js')).get(from.org_id, from.saved_batch_id);
    if (!saved) throw refuse(409, 'SAVED_BATCH_GONE', 'The saved batch this came from was deleted.');
    // Again in the environment it ran in (a plan serves every environment), and the same projects.
    const env = from.environment_name && from.environment_name !== AS_RECORDED ? await environmentService.getEnvironmentByName(from.environment_name, from.org_id) : null;
    if (from.environment_name && from.environment_name !== AS_RECORDED && !env) throw refuse(409, 'ENVIRONMENT_NOT_FOUND', `The environment “${from.environment_name}” this batch ran in no longer exists.`);
    const sizes = await sizesOfBatch(batchId, saved);
    const again = await runSavedBatch(sizes.saved, from.org_id, { triggeredBy: 'rerun', requestedBy, fromComputer, device: from.device_profile || DEFAULT_DEVICE, recordedSize: sizes.recordedSize, aiAnalysis: from.ai_analysis, environment: env, projectIds: from.project_ids || null, engines: await enginesOfBatch(batchId) });
    return { batchId: again.batchId, started: again.queued.length, skipped: again.skipped, whole: true };
  }
  const { rows: failed } = await query(
    `SELECT r.session_id, r.environment_id, r.environment_name, r.device_profile, r.viewport, r.grid, r.dataset_row_id, r.label, s.title, s.status, s.project_id, p.name AS project_name,
            (SELECT COUNT(*)::int FROM actions a WHERE a.session_id = s.id) AS action_count,
            e.id AS environment_exists
       FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id LEFT JOIN environments e ON e.id = r.environment_id
      WHERE r.batch_id = $1 AND ($2 OR r.status IN ('failed', 'skipped')) ORDER BY s.title, r.session_id, (r.grid->>'matrixIndex')::int NULLS FIRST`, [batchId, whole]);
  if (failed.length === 0) throw refuse(409, 'NOTHING_FAILED', whole ? 'No test ran in this batch.' : 'No run of this batch failed.');
  const again = [], left = [];
  for (const f of failed) {
    const engine = f.grid?.engine && f.grid.engine !== 'chromium' ? f.grid.engine : null;
    // Deleted since: the run's own row then names none (ON DELETE SET NULL), and the test would run on the
    // address it was recorded on, or with other values, and nobody would know.
    const reason = !f.environment_exists && f.environment_name ? `its environment “${f.environment_name}” was deleted` : !f.dataset_row_id && f.label ? `its row of data “${f.label}” was deleted` : f.status !== 'completed' ? 'the test is being recorded'
      : !(f.action_count > 0) ? 'session has no steps' : null;
    (reason ? left : again).push({ ...f, engine, reason });
  }
  if (again.length === 0) throw refuse(409, 'NOTHING_TO_RUN', `Nothing could be run again: ${[...new Set(left.map(l => l.reason))].join('; ')}.`);
  const { rows: [batch] } = await query(
    `INSERT INTO run_batches (tag, story, environment_name, status, triggered_by, project_ids, org_id, device_profile, ai_analysis, jira_scope)
     VALUES ($1, $2, $3, 'running', 'rerun', $4, $5, $6, $7, $8) RETURNING id`,
    [from.tag, from.story, from.environment_name, from.project_ids, from.org_id, from.device_profile, from.ai_analysis, from.jira_scope ? JSON.stringify(from.jira_scope) : null]);
  for (const l of left) await query('INSERT INTO run_batch_skips (batch_id, session_id, session_title, project_name, reason) VALUES ($1, $2, $3, $4, $5)', [batch.id, l.session_id, l.title, l.project_name, l.reason]);
  const runs = [];
  for (const f of again) {
    const run = await runService.createRun(f.session_id, 'batch', f.environment_id, batch.id, f.device_profile, null, { grid: f.grid, recordedSize: !!f.viewport });
    // A row of a test's dataset is run again as that row.
    if (f.dataset_row_id) await query('UPDATE runs SET dataset_row_id = $2, label = $3 WHERE id = $1', [run.id, f.dataset_row_id, f.label]);
    runs.push({ run, session: { id: f.session_id, project_id: f.project_id }, environmentId: f.environment_id, engine: f.engine, datasetRowId: f.dataset_row_id || null });
  }
  sendOut(batch.id, runs, r => runOneBatchedSession(batch.id, r.run, r.session, r.environmentId, orgId, { engine: r.engine, requestedBy, fromComputer, datasetRowId: r.datasetRowId }));
  return { batchId: batch.id, started: runs.length, skipped: left.map(l => ({ sessionId: l.session_id, reason: l.reason })) };
}

// Why a matched session is left out of a batch (null = it runs). An empty session is
// refused the way the single-run route refuses it (400 there): queued, it would finish
// with nothing executed and count as a pass.
export function batchSkipReason(session, environment, environmentName, { asRecorded = false } = {}) {
  if (!environment && !asRecorded) return `no '${environmentName}' environment exists`;
  if (!(Number(session.action_count) > 0)) return 'session has no steps';
  return null;
}

// Also a run outside a batch (`batchId` null): a helper's own run started with the test that
// uses it (routes/runs.js). `order` and `withoutStep`: services/runOrderService.js.
// `leaveOut`: ids of the test's own steps its batch plan leaves out (run as turned off; kept on the run).
// `leaveOutWhy`: { stepId: { helper, after, afterRun } } for a helper left out because its group ran it already.
// `grid`: { target, creds, name, build }: in that browser of the organization's BrowserStack account.
export async function runOneBatchedSession(batchId, run, session, environmentId, orgId = null, { engine = null, grid = null, requestedBy = null, fromComputer = null, datasetRowId = null, order = null, withoutStep = null, leaveOut = null, leaveOutWhy = null, execution = 'auto', onWorker = null } = {}) {
  try {
    // With the steps of the tests it uses in their places (lib/includedTests.js); a step
    // that cannot be put in place fails this run with the reason.
    const { actions, includedSessionIds, stepsHash, leftOut } = await actionsForRun(session.id, { withoutStep, leaveOut });
    // A run that left steps out did not run the test as it is: its hash says so, so it never counts
    // as the test's own result (Traceability, the last result), only as this batch's.
    await runService.keepStepsHash(run.id, leftOut?.length && stepsHash ? `plan-${createHash('md5').update(`${stepsHash}~${leftOut.map(a => a.id).sort().join(',')}`).digest('hex')}` : stepsHash);
    if (leftOut?.length) await query('UPDATE runs SET left_out = $2 WHERE id = $1', [run.id, JSON.stringify(leftOut.map(({ id, sequence, type }) => ({ sequence, type, ...(leaveOutWhy?.[id] ? leaveOutWhy[id] : {}) })))]);
    if (actions.length === 0) throw new Error('Session has no steps');
    const project = await projectService.getProjectById(session.project_id);
    const figmaConfig = projectService.figmaConfigFor(project);
    // Same resolver as a single run (dataset row included); a failure fails this run with
    // the reason instead of sending it out without its variables.
    // prepareRun also moves the step addresses to the environment's BASE_URL, keeps
    // HEADER_* / PROXY_URL out of the steps and refuses a variable nothing defines.
    // `variables` = the environment's own only: headers, proxy and browser settings never
    // come from a dataset row or a recorded secret.
    const asked = { environmentId, sessionId: session.id, actions, includedSessionIds, datasetRowId: datasetRowId || run.dataset_row_id || null };
    // A BrowserStack browser is in their data centre: a site on the person's own network is not there.
    // Looked at first: a run that cannot go there takes no number of a counter.
    if (grid && isPrivateAddress(firstAddress(substituteVariables(actions, (await prepareRun({ ...asked, checkOnly: true })).environmentVariables)))) throw new Error(GRID_PRIVATE_ADDRESS_MESSAGE);
    const { environmentVariables: variables, stepVariables, actions: runActions, made } = await prepareRun(asked);
    // The run exists before its values do: what it made up is written on it now, before it is
    // sent out (its page says "Made new for this run").
    await runService.keepMade(run.id, made);

    // Our cloud drives it, also for a pipeline's own batch (`onWorker`): the BrowserStack key never
    // reaches a computer (as for one test: routes/runs.js). Every plan with these browsers has the cloud.
    const gridJob = grid ? gridJobPayload(grid.target, { ...grid.creds, sessionName: `${grid.name || 'Test'} · ${gridLabel(grid.target)}`, buildName: grid.build || project?.name, projectName: project?.name }) : null;
    // `onWorker`: the batch runs on that one computer only (a pipeline's machine: routes/runs.js).
    await runService.dispatchRun(run, runActions, figmaConfig, null, stepVariables, { orgId, engine, grid: gridJob, execution: gridJob ? 'hosted' : onWorker ? 'local' : execution, pinnedWorkerId: gridJob ? null : onWorker, requestedBy, fromComputer, requestHeaders: { ...(await projectService.getRequestHeaders(session.project_id)), ...headersFromVariables(variables) }, proxy: proxyFromVariables(variables), browserSettings: browserSettingsFromVariables(variables), order });
  } catch (err) {
    // Through the one way a run that never ran ends: what waits for it is skipped, its batch rolled up.
    await jobService.failRunIfUnfinished(run.id, String(err.message || err).slice(0, 1000));
    if (batchId) await maybeCompleteBatch(batchId);
  }
}

// A batch's runs are made ready and sent out a few at a time: once a person stopped it
// (services/stopService.js) the rest is not made ready for nothing.
const wasStopped = async (batchId) => (await query('SELECT 1 FROM run_batches WHERE id = $1 AND stopped_at IS NOT NULL', [batchId])).rowCount > 0;
async function sendOut(batchId, runs, send) {
  try {
    for (let i = 0; i < runs.length && !(await wasStopped(batchId)); i += CONCURRENCY_LIMIT) await Promise.all(runs.slice(i, i + CONCURRENCY_LIMIT).map(send));
    // Stopped while its runs were still being made: Stop ended those there were, the others end here.
    if (await wasStopped(batchId)) await (await import('./stopService.js')).endLeftOver(batchId);
  } catch (err) { console.error(`Batch ${batchId} could not be sent out whole:`, err.message); }
}

export async function maybeCompleteBatch(batchId) {
  const { rows } = await query(`SELECT status FROM runs WHERE batch_id = $1`, [batchId]);
  if (rows.length === 0 || rows.some(r => r.status === 'queued' || r.status === 'running')) return;

  // A skipped run (what it starts from did not pass) fails the batch too (owner 2026-12-12).
  const overall = rows.some(r => r.status === 'failed' || r.status === 'skipped') ? 'failed' : 'completed';
  const { rowCount } = await query(
    `UPDATE run_batches SET status = $2, completed_at = NOW() WHERE id = $1 AND status = 'running'`,
    [batchId, overall]
  );
  // The guarded UPDATE makes exactly one caller the winner, so the batch is announced once.
  if (rowCount === 1) notificationService.notifyBatchFinished(batchId).catch(err => console.error('Slack notification failed:', err.message));
}

export async function getRunBatch(id) {
  const { rows: [batch] } = await query(
    `SELECT b.id, b.tag, b.story, b.jira_scope, b.environment_name, b.status, b.triggered_by, b.created_at, b.completed_at, b.project_ids, b.device_profile, b.github_repo, b.github_sha, b.github_ref, b.github_run_url, b.ai_analysis, b.failure_reason, b.saved_batch_id, b.saved_batch_name, b.one_group,
            b.stopped_at, (SELECT COALESCE(NULLIF(x.name, ''), x.email) FROM users x WHERE x.id = b.stopped_by) AS stopped_by_name,
            (b.tag IS NULL AND b.story IS NULL AND b.jira_scope IS NULL AND b.saved_batch_name IS NULL) AS all_tests,
            b.jira_bugs, b.jira_bugs_stopped, u.name AS jira_bugs_by_name
       FROM run_batches b LEFT JOIN users u ON u.id = (CASE WHEN b.jira_bugs->>'by' ~ '^[0-9a-f-]{36}$' THEN (b.jira_bugs->>'by')::uuid END) WHERE b.id = $1`,
    [id]
  );
  if (!batch) return null;
  // Jira bugs asked for when it started (services/jiraAutoBugService.js): where, as whom, and why no
  // more are made, if so. Each run says what became of it in `jira_bug`.
  const ask = batch.jira_bugs;
  batch.jira_bugs = ask && typeof ask === 'object'
    ? { space: ask.space || null, kind: ask.typeName || null, by: batch.jira_bugs_by_name || null, picture: ask.picture === true, stopped: stoppedWords(batch.jira_bugs_stopped) }
    : null;
  delete batch.jira_bugs_stopped; delete batch.jira_bugs_by_name;

  const { rows: runs } = await query(
    `SELECT r.id, r.session_id, r.status, r.started_at, r.completed_at, r.expected_steps, r.failure_reason, r.stopped_at, r.grid, r.autobug AS jira_bug,
            -- batch plans: the row it ran with, its group (in order) and the steps the plan left out
            r.label, r.group_key, r.group_pos, r.group_ref, r.left_out,
            -- the screen each run had (a batch "as recorded" runs each test at its own recorded size): said as "screen" below
            r.device_profile, r.viewport, r.execution,
            s.title AS session_title, p.name AS project_name,
            s.meta->'stories' AS stories,
            ai.status AS ai_status, ai.headline AS ai_headline, ai.category AS ai_category, ai.reused_from AS ai_reused_from
     FROM runs r
     JOIN sessions s ON s.id = r.session_id
     JOIN projects p ON p.id = s.project_id
     LEFT JOIN run_ai_summaries ai ON ai.run_id = r.id
     WHERE r.batch_id = $1
     ORDER BY s.title, r.session_id, (r.grid->>'matrixIndex')::int NULLS FIRST`,
    [id]
  );
  runService.withScreen(runs);
  // How long it took, by the rule of the list (addBatchTimes).
  await addBatchTimes([batch]);

  // What the batch's page says of each run without opening it (the usability review of 2026-12-06, B10):
  // how many of its steps were checks and how those did (lib/runCounts.js), and the step it failed at,
  // as the run's own page names it (the first that failed without a known issue). Added fields; the
  // older ones stay as they were.
  const ids = runs.map(r => r.id);
  if (ids.length) {
    const check = checkStepSql(`COALESCE(rr.action_snapshot->>'action_type', a.action_type)`, `COALESCE(rr.action_snapshot->>'value', a.value, '')`);
    const { rows: counts } = await query(
      `SELECT rr.run_id, COUNT(*)::int AS result_count,
              COUNT(*) FILTER (WHERE rr.status = 'passed')::int AS passed_count, COUNT(*) FILTER (WHERE rr.status = 'failed')::int AS failed_count,
              COUNT(*) FILTER (WHERE ${check})::int AS check_count,
              COUNT(*) FILTER (WHERE ${check} AND rr.status = 'passed')::int AS check_passed_count,
              COUNT(*) FILTER (WHERE ${check} AND rr.status = 'failed')::int AS check_failed_count,
              COUNT(*) FILTER (WHERE ${check} AND rr.status = 'warned')::int AS check_warned_count,
              -- Steps of a helper the run's group ran already ("once in this group"): reported as left out,
              -- not listed on the run's page, so the batch's page counts the steps without them.
              COUNT(*) FILTER (WHERE rr.status = 'skipped' AND jsonb_typeof(rr.visual_comparison) = 'object' AND rr.visual_comparison->>'kind' = 'off'
                AND EXISTS (SELECT 1 FROM runs r2, jsonb_array_elements(CASE WHEN jsonb_typeof(r2.left_out) = 'array' THEN r2.left_out ELSE '[]'::jsonb END) e
                             WHERE r2.id = rr.run_id AND e ? 'helper' AND e->>'sequence' = rr.action_snapshot->'from_test'->>'at'))::int AS helper_left_count
         FROM run_results rr LEFT JOIN actions a ON a.id = rr.action_id WHERE rr.run_id = ANY($1::uuid[]) GROUP BY rr.run_id`, [ids]);
    const { rows: failures } = await query(
      `SELECT DISTINCT ON (rr.run_id) rr.id, rr.run_id, rr.action_id, rr.sequence, rr.status, rr.error_message, rr.selector_used, rr.executed_url, rr.page_url, rr.action_snapshot,
              a.action_type, a.url, a.value, a.input_type, a.locator_value_1, a.locator_value_2, a.locator_value_3, a.locator_value_4, a.locator_value_5, a.locator_value_6, a.locator_value_7
         FROM run_results rr LEFT JOIN actions a ON a.id = rr.action_id
        WHERE rr.run_id = ANY($1::uuid[]) AND rr.status = 'failed'
        ORDER BY rr.run_id, (NULLIF(btrim(COALESCE(rr.action_snapshot->'known_fault'->>'why', '')), '') IS NOT NULL), rr.sequence`, [ids]);
    const countOf = new Map(counts.map(c => [c.run_id, c])), failedAt = new Map(failures.map(f => [f.run_id, f]));
    for (const r of runs) {
      const c = countOf.get(r.id);
      Object.assign(r, { result_count: c?.result_count ?? 0, helper_left_count: c?.helper_left_count ?? 0, passed_count: c?.passed_count ?? 0, failed_count: c?.failed_count ?? 0, check_count: c?.check_count ?? 0, check_warned_count: c?.check_warned_count ?? 0, check_passed_count: c?.check_passed_count ?? 0, check_failed_count: c?.check_failed_count ?? 0 });
      const f = failedAt.get(r.id);
      // The step as it ran (its snapshot), with what the run found: enough to say it in one sentence.
      r.first_failure = f ? (({ run_id, ...row }) => row)(runService.withSnapshot(f)) : null;
    }
    // A failed run in the sentence its own page leads with (`failure_line`, added 2026-12-07; `first_failure` stays).
    await withFailureLines(runs, { most: 200 });
  }

  const { rows: skipped } = await query(
    `SELECT session_id, session_title, project_name, reason FROM run_batch_skips WHERE batch_id = $1 ORDER BY session_title`,
    [id]
  );

  return { batch, runs, skipped };
}

// One page of the organization's batches, newest first. `before` is the `next` of the
// page before it (opaque: the time and id of that page's last batch, so batches started
// in the same instant are neither skipped nor repeated). `next` is null on the last page.
export const BATCH_PAGE_DEFAULT = 50;
export const BATCH_PAGE_MAX = 100;

export function batchPageLimit(value) {
  if (value === undefined || value === null || value === '') return BATCH_PAGE_DEFAULT;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw Object.assign(new Error(`limit must be a whole number from 1 to ${BATCH_PAGE_MAX}`), { status: 400, code: 'BAD_LIMIT' });
  return Math.min(n, BATCH_PAGE_MAX);
}
export const encodeBatchCursor = (at, id) => Buffer.from(`${at}~${id}`).toString('base64url');
export function decodeBatchCursor(cursor) {
  if (cursor === undefined || cursor === null || cursor === '') return null;
  const [at, id] = Buffer.from(String(cursor), 'base64url').toString('utf8').split('~');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(at || '') || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id || '')) {
    throw Object.assign(new Error('before is not a value this list gave as next'), { status: 400, code: 'BAD_CURSOR' });
  }
  return { at, id };
}

export async function listRunBatchesPage(orgId, { limit = undefined, before = undefined } = {}) {
  const size = batchPageLimit(limit);
  const cursor = decodeBatchCursor(before);
  const { rows } = await query(
    `SELECT b.id, b.tag, b.story, b.jira_scope, b.environment_name, b.status, b.failure_reason, b.stopped_at, b.triggered_by, b.created_at, b.completed_at, b.project_ids, b.github_repo, b.github_sha, b.github_ref, b.github_run_url, b.saved_batch_id, b.saved_batch_name,
            (b.tag IS NULL AND b.story IS NULL AND b.jira_scope IS NULL AND b.saved_batch_name IS NULL) AS all_tests,
            (SELECT array_agg(p.name ORDER BY p.name) FROM projects p WHERE p.id = ANY(b.project_ids)) AS project_names,
            -- The browsers its runs ran in, BrowserStack's by their id, in the order chosen (null = Chrome alone, the ordinary batch).
            (SELECT array_agg(x.id ORDER BY x.at) FROM (SELECT ${BROWSER_ID_SQL} AS id, MIN((r.grid->>'matrixIndex')::int) AS at FROM runs r WHERE r.batch_id = b.id AND r.grid->>'provider' IN ('local', 'browserstack') GROUP BY 1) x) AS browsers,
            to_char(b.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at
     FROM run_batches b
     WHERE b.org_id = COALESCE($2, default_org_id())
       AND ($3::timestamptz IS NULL OR (b.created_at, b.id) < ($3::timestamptz, $4::uuid))
     ORDER BY b.created_at DESC, b.id DESC
     LIMIT $1`,
    [size + 1, orgId ?? null, cursor?.at ?? null, cursor?.id ?? null]
  );
  const page = rows.slice(0, size);
  const last = page[page.length - 1];
  const next = rows.length > size && last ? encodeBatchCursor(last.cursor_at, last.id) : null;
  await addBatchCounts(page);
  await addBatchTimes(page);
  return { batches: page.map(({ cursor_at, ...b }) => b), next };
}

// How each batch of a list went, counted as its own page counts it (lib/batchWords.js; review round
// three, D2: the list said "Passed" for a batch whose tests check nothing). Added fields of a batch in
// the list: `run_count`, `passed_count`, `failed_count`, `unchecked_count` (ran, checked nothing),
// `known_issue_count`, and `verdict_line`, the sentence the batch's page leads with (null while it runs).
// A run counts as "passed with a known issue" when it completed, kept a mark and a step of it failed
// (services/codeChecks.js runsWithKnownFault has the exact rule for one run).
export async function addBatchCounts(batches) {
  const ids = batches.map(b => b.id);
  if (!ids.length) return batches;
  const check = checkStepSql(`COALESCE(rr.action_snapshot->>'action_type', a.action_type)`, `COALESCE(rr.action_snapshot->>'value', a.value, '')`);
  const { rows } = await query(
    `SELECT x.batch_id, COUNT(*)::int AS run_count,
            COUNT(*) FILTER (WHERE x.status = 'failed')::int AS failed_count,
            COUNT(*) FILTER (WHERE x.status = 'skipped' AND x.stopped_at IS NULL)::int AS skipped_count,
            COUNT(*) FILTER (WHERE x.stopped_at IS NOT NULL)::int AS stopped_count,
            COUNT(*) FILTER (WHERE x.status = 'completed' AND x.fault)::int AS known_issue_count,
            COUNT(*) FILTER (WHERE x.status = 'completed' AND NOT x.fault AND x.checks = 0)::int AS unchecked_count,
            COUNT(*) FILTER (WHERE x.status = 'completed' AND NOT x.fault AND x.checks > 0)::int AS passed_count
       FROM (SELECT r.id, r.batch_id, r.status, r.stopped_at,
                    (r.expected_failure IS NOT NULL AND EXISTS (SELECT 1 FROM run_results rr WHERE rr.run_id = r.id AND rr.status = 'failed')) AS fault,
                    (SELECT COUNT(*) FROM run_results rr LEFT JOIN actions a ON a.id = rr.action_id WHERE rr.run_id = r.id AND ${check}) AS checks
               FROM runs r WHERE r.batch_id = ANY($1::uuid[])) x
      GROUP BY x.batch_id`, [ids]);
  const of = new Map(rows.map(r => [r.batch_id, r]));
  for (const b of batches) {
    const c = of.get(b.id) || { run_count: 0, failed_count: 0, skipped_count: 0, stopped_count: 0, known_issue_count: 0, unchecked_count: 0, passed_count: 0 };
    Object.assign(b, { run_count: c.run_count, passed_count: c.passed_count, failed_count: c.failed_count, skipped_count: c.skipped_count, stopped_count: c.stopped_count, unchecked_count: c.unchecked_count, known_issue_count: c.known_issue_count });
    b.verdict_line = b.status === 'running' || !c.run_count ? null : batchVerdict({ total: c.run_count, passed: c.passed_count, failed: c.failed_count, unchecked: c.unchecked_count, knownIssue: c.known_issue_count, skipped: c.skipped_count, stopped: c.stopped_count }).line;
  }
  return batches;
}

// How long each batch took (`took_ms`): from the first of its runs that started to the last that ended, so
// runs side by side are not added up and the wait for a free browser before the first is left out. Null
// while it runs, and for a batch in which nothing ran. The dashboard's lib/runTime.ts has the same rule.
export async function addBatchTimes(batches) {
  const ended = batches.filter(b => b.status !== 'running').map(b => b.id);
  const { rows } = ended.length ? await query(
    `SELECT batch_id, GREATEST(0, ROUND(EXTRACT(EPOCH FROM MAX(completed_at) - MIN(started_at)) * 1000))::float8 AS took_ms
       FROM runs WHERE batch_id = ANY($1::uuid[]) AND started_at IS NOT NULL AND completed_at IS NOT NULL GROUP BY batch_id`, [ended]) : { rows: [] };
  const of = new Map(rows.map(r => [r.batch_id, r.took_ms]));
  for (const b of batches) b.took_ms = of.get(b.id) ?? null;
  return batches;
}

export async function listRunBatches(orgId, limit = BATCH_PAGE_DEFAULT) {
  return (await listRunBatchesPage(orgId, { limit })).batches;
}

// A saved batch, started (services/savedBatchService.js, helpers and batch order part 4): each line
// runs one test after another, each starting from what the one before it handed on (its sign-in and
// remembered values); a test that fails skips the rest of its line (services/runOrderService.js).
// Lines run side by side. A line that starts with a test that starts with a helper runs the helper
// first, once for every line that needs it, as an ordinary batch does.
// Batch plans (2026-12-14): a tag's plan runs the tag's tests as they are now (savedBatchService.linesNow);
// `environment` given (the run's own choice: CI, the Batches page) is used instead of the plan's
// own, so one plan serves every environment; `asRecorded` likewise. `projectIds`: only those
// projects' tests. The plan's left-out steps are run as turned off.
// The most runs one plan's batch starts, copies' rows included.
const MAX_PLAN_RUNS = 1000;
export async function runSavedBatch(saved, orgId, { triggeredBy = 'manual', requestedBy = null, fromComputer = null, onWorker = null, device = DEFAULT_DEVICE, recordedSize = false, github = null, aiAnalysis = null, jiraBugs = null, environment: chosen = undefined, projectIds = null, only = null, engines: asked = undefined } = {}) {
  // The environment's tab, when the plan has one for it, is what runs (savedBatchService.forEnvironment).
  const savedBatchService = await import('./savedBatchService.js');
  const planOrg = orgId ?? (await query('SELECT default_org_id() AS id')).rows[0].id;
  if (chosen === undefined && saved.parent_id && !saved.environment_id) throw Object.assign(new Error('The environment of this tab was deleted. Choose another one for it first.'), { status: 409, code: 'ENVIRONMENT_GONE' });
  if (chosen === undefined && !saved.environment_id && saved.environment_gone) throw Object.assign(new Error(`The environment “${saved.environment_gone}” this batch plan ran in was deleted. Choose another one on the plan’s page, or “As recorded”.`), { status: 409, code: 'ENVIRONMENT_GONE' });
  const environment = chosen !== undefined ? chosen : saved.environment_id ? await environmentService.getEnvironmentById(saved.environment_id) : null;
  saved = await savedBatchService.forEnvironment(planOrg, saved, environment);
  // How it runs is the plan's own unless this run says otherwise: `recordedSize` = no device was named
  // for this run (then the plan's device, if it has one); `engines` undefined = the plan's browsers
  // (null = plain Chromium on purpose: a group run again in the browser it ran in).
  if (recordedSize && saved.device && getDeviceProfile(saved.device)) { device = saved.device; recordedSize = false; }
  if (saved.ai_analysis === true) aiAnalysis = true;
  const planEngines = Array.isArray(saved.engines) ? saved.engines.map(planBrowser).filter(Boolean) : null;
  const engines = enginesNeedCrossBrowser(asked !== undefined ? asked : planEngines) ? (asked !== undefined ? asked : planEngines) : null;
  if (engines) {
    requireDeviceForEngines(getDeviceProfile(device), engines);
  }
  const browserTargets = batchRunTargets(engines);
  // BrowserStack browsers run on the organization's own account: without its key nothing starts.
  let gridCreds = null;
  if (browserTargets.some(t => t?.target)) {
    gridCreds = await (await import('../routes/grid.js')).gridCredentials(planOrg);
    if (!gridCreds) throw Object.assign(new Error('This batch plan has BrowserStack browsers, and no BrowserStack account is connected. Connect it under Settings → BrowserStack, or untick those browsers on the plan’s page.'), { status: 409, code: 'GRID_NOT_CONFIGURED' });
  }
  // `only` (part 5, "Run this group again"): { name, copy, rowId } = one group of the plan as it is now,
  // found by its name, itself (copy null) or one row of one of its copies.
  const gh = sanitizeGithub(github);
  const asRecorded = !environment;
  const environmentName = environment ? environment.name : AS_RECORDED;
  const { lines, names, helpers: groupHelpers, copies: lineCopies, rows: ownRows, notNow } = await savedBatchService.linesNow(planOrg, saved, { projectIds });
  if (only) {
    const at = lines.findIndex((l, i) => (l.length > 1 || names[i]) && names[i] === only.name);
    const copy = at >= 0 && only.copy ? (lineCopies[at] || []).find(c => c.name === only.copy) : null;
    if (at < 0 || (only.copy && !copy) || (copy && only.rowId && copy.rowIds && !copy.rowIds.includes(only.rowId)))
      throw Object.assign(new Error(`The group “${only.copy ? `${only.name}”, copy “${only.copy}` : only.name}” is no longer in the batch plan.`), { status: 409, code: 'GROUP_GONE' });
    lines.splice(0, lines.length, lines[at]); names.splice(0, names.length, names[at]);
    groupHelpers.splice(0, groupHelpers.length, groupHelpers[at]);
    ownRows.splice(0, ownRows.length, ownRows[at] || []);
    lineCopies.splice(0, lineCopies.length, copy ? [{ ...copy, rowIds: only.rowId ? [only.rowId] : copy.rowIds, environmentIds: null, alone: true }] : []);
  }
  saved = { ...saved, lines };
  const leftOutOf = (id) => (saved.left_out && Array.isArray(saved.left_out[id]) && saved.left_out[id].length ? saved.left_out[id] : null);
  const ids = lines.flat();
  const sel = savedBatchService.selectionOf(saved);
  if (!ids.length) throw Object.assign(new Error(sel.kind === 'tag' ? `No test has the tag "${saved.tag}" yet.` : sel.kind === 'story' ? `No test is linked to the story "${sel.story}" yet.` : sel.kind === 'jira' ? `No test is linked to a story of this Jira ${sel.of}.` : sel.kind === 'all' ? 'There are no tests in the projects of this batch plan yet.' : 'This batch plan has no tests yet. Add tests to it first.'), { status: 400, code: 'EMPTY_BATCH' });
  const { rows: tests } = await query(
    `SELECT s.id, s.project_id, s.title, s.status, p.name AS project_name,
            (SELECT COUNT(*)::int FROM actions a WHERE a.session_id = s.id) AS action_count,
            (SELECT e.id FROM environments e WHERE e.id = s.default_environment_id AND e.org_id = p.org_id) AS own_environment_id,
            (SELECT d.id FROM datasets d WHERE d.id = s.default_dataset_id AND d.org_id = p.org_id) AS own_dataset_id
       FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ANY($1::uuid[]) AND p.org_id = COALESCE($2, default_org_id())`, [ids, orgId ?? null]);
  const byId = new Map(tests.map(t => [t.id, t]));
  // What each line runs, read before anything starts: the rows of its copies for this environment (none
  // named = every one; as recorded, only those), and whether it also runs without them. A line with
  // data runs once per row only, unless its data says `alsoPlain`.
  const lineData = [], listRows = new Map();
  // A row of its own for a test of a group, used instead of the group's: read first, and one that was
  // deleted stops the plan here. Left out, the test would run with other values and nobody would know.
  const chosenRows = [...new Set(ownRows.flat().filter(Boolean).map(r => r.rowId))];
  const { rows: found } = chosenRows.length ? await query('SELECT r.id, r.identifier, d.name AS dataset FROM dataset_rows r JOIN datasets d ON d.id = r.dataset_id WHERE d.org_id = $1 AND r.id = ANY($2::uuid[])', [planOrg, chosenRows]) : { rows: [] };
  const rowById = new Map(found.map(r => [r.id, r]));
  const ownRow = (i, j) => { const r = ownRows[i]?.[j]; return r ? rowById.get(r.rowId) : null; };
  for (const [i, l] of lines.entries()) for (const [j, id] of l.entries()) {
    if (ownRows[i]?.[j] && !ownRow(i, j) && !notNow.has(id)) throw Object.assign(new Error(`The dataset row chosen for “${byId.get(id)?.title || 'a test'}” in the group “${names[i] || `Group ${i + 1}`}” was deleted. Choose another one on the plan’s page.`), { status: 409, code: 'ROW_GONE' });
  }
  let planned = 0;
  for (const [i, l] of lines.entries()) {
    const grouped = l.length > 1 || !!names[i];
    const copies = [];
    for (const [ci, copy] of (lineCopies[i] || []).entries()) {
      if (copy.environmentIds && !(environment && copy.environmentIds.includes(environment.id))) continue;
      const rows = notTooManyRows(await testData.entryRows(copy), `“${copy.name}”`);
      // Left out, the group would run without its data and nobody would know (as for a test's own row above).
      if (!rows.length && (copy.rowIds || !(await query('SELECT 1 FROM datasets WHERE id = $1 AND org_id = $2', [copy.datasetId, planOrg])).rowCount)) throw Object.assign(new Error(`The data chosen for “${copy.name}” was deleted. Choose other data for it on the plan’s page, or remove it there.`), { status: 409, code: 'DATA_GONE' });
      if (rows.length) copies.push({ ci, copy, rows });
      planned += l.length * rows.length;
    }
    const plain = !lineCopies[i]?.[0]?.alone && (!copies.length || copies.some(c => c.copy.alsoPlain === true));
    lineData.push({ copies, plain });
    if (!plain) continue;
    planned += l.length;
    // A test with a data list on its own, or last in its group, runs once per row of it.
    const id = l[l.length - 1], t = byId.get(id);
    if (t && !ownRow(i, l.length - 1)) {
      const rows = notTooManyRows((await testData.rowsFor(id, environment ? environment.id : t.own_environment_id || null)).map(x => x.row), `“${t.title}”`);
      listRows.set(id, rows);
      planned += Math.max(0, rows.length - 1);
    }
  }
  planned *= browserTargets.length;
  if (planned > MAX_PLAN_RUNS) throw Object.assign(new Error(`This batch plan would start ${planned} runs; one batch starts up to ${MAX_PLAN_RUNS}. Choose fewer rows for its copies or its tests’ data lists${browserTargets.length > 1 ? ', or fewer browsers' : ''}.`), { status: 400, code: 'TOO_MANY_RUNS' });
  const { rows: [batch] } = await query(
    `INSERT INTO run_batches (environment_name, status, triggered_by, org_id, device_profile, github_repo, github_sha, github_ref, github_run_url, ai_analysis, jira_bugs, saved_batch_id, saved_batch_name, tag, project_ids, one_group)
     VALUES ($1, 'running', $2, COALESCE($3, default_org_id()), $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
    [environmentName, triggeredBy || 'manual', orgId ?? null, device, gh?.repo || null, gh?.sha || null, gh?.ref || null, gh?.runUrl || null, aiAnalysis === true ? true : null, jiraBugs ? JSON.stringify(jiraBugs) : null, saved.id, saved.name, saved.tag || null, projectIds && projectIds.length ? projectIds : saved.project_ids && saved.project_ids.length ? saved.project_ids : null, !!only]);
  const skip = async (t, id, reason) => {
    // A removed test has no row to name in the batch's list of what did not run: said in the answer only.
    if (t) await query('INSERT INTO run_batch_skips (batch_id, session_id, session_title, project_name, reason) VALUES ($1, $2, $3, $4, $5)', [batch.id, t ? t.id : null, t ? t.title : 'A test that was removed', t ? t.project_name : null, reason]);
    return { sessionId: id, reason };
  };
  const skipped = [], queued = [], runsToQueue = [];
  // The helpers each test runs (its "Run another test's steps" steps that name a helper test), in
  // its order: [{ stepId, helperId, title }]. Read once per test.
  const helpersOf = async (testId) => {
    const { rows } = await query(
      `SELECT a.id, a.value FROM actions a WHERE a.session_id = $1 AND a.action_type = 'run-test' ORDER BY a.sequence`, [testId]);
    const named = rows.map(r => { try { return { stepId: r.id, helperId: JSON.parse(r.value || '{}')?.sessionId || null }; } catch { return null; } })
      .filter(x => x && /^[0-9a-f-]{36}$/i.test(String(x.helperId)));
    if (!named.length) return [];
    const { rows: hs } = await query('SELECT s.id, s.title FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ANY($1::uuid[]) AND s.is_helper AND p.org_id = COALESCE($2, default_org_id())', [named.map(n => n.helperId), orgId ?? null]);
    const title = new Map(hs.map(h => [h.id, h.title || 'Helper']));
    return named.filter(n => title.has(n.helperId)).map(n => ({ ...n, title: title.get(n.helperId) }));
  };
  const isGroupLine = (line, i) => line.length > 1 || !!(names[i] || '');
  // One run of a line: the line itself, or one row of one of its copies (part 4: a copy follows its
  // original, only its name and data are its own). `inst` = { key, row, label } for a copy's row.
  // `target`: one of the batch's browsers ({ engine, grid }), or null for the ordinary one: a group
  // runs once in each, in a browser of its own.
  async function queueLine(runnable, lineIndex, grouped, inst = null, target = null) {
    const key = `${inst ? inst.key : `${batch.id}:${lineIndex}`}${target ? `:e${target.grid.matrixIndex}` : ''}`;
    const choices = groupHelpers[lineIndex] || {};
    const helperDone = new Map();          // helperId → { title, runId } of the test that ran it first
    let before = null, pos = 0;
    for (const [i, t] of runnable.entries()) {
      const environmentId = asRecorded ? t.own_environment_id || null : environment.id;
      const lastTest = i === runnable.length - 1;
      // Helpers chosen "once for this group": run where they first come, left out of later tests (said).
      const leaveOut = [...(leftOutOf(t.id) || [])];
      const why = {};
      const pendingFirsts = [];
      if (grouped) {
        for (const h of await helpersOf(t.id)) {
          const first = helperDone.get(h.helperId);
          if (first && choices[h.helperId] === 'once') {
            leaveOut.push(h.stepId);
            why[h.stepId] = { helper: h.title, after: first.title, afterRun: first.runId };
          } else if (!first) pendingFirsts.push(h);
        }
      }
      // A test with a row of its own in this group runs with that one, whatever row the group runs with.
      const own = t.own ? { id: t.own.id, label: `${t.own.dataset}: ${t.own.identifier}` } : null;
      // A copy's row is every test's row. Otherwise a test with a data list runs once per row; in a
      // group only the last may have one (savedBatchService checks it): its rows run one after another.
      const rows = own ? [{ ...own, label: inst ? `${inst.label} · ${own.label}` : own.label }]
        : inst ? [{ ...inst.row, label: inst.label }]
        : !grouped || lastTest ? listRows.get(t.id) || (await testData.rowsFor(t.id, environmentId)).map(x => x.row) : [null];
      const all = rows.length ? rows : [null];
      for (const [ri, row] of all.entries()) {
        const run = await runService.createRun(t.id, 'batch', environmentId, batch.id, device, null, { ...(target ? { grid: target.grid } : {}), recordedSize });
        if (row) await query('UPDATE runs SET dataset_row_id = $2, label = $3 WHERE id = $1', [run.id, row.id, String(row.label ?? row.identifier).slice(0, 200)]);
        // Its place in the group is written at once: a test that cannot even be sent out (a value is missing)
        // still stands in its group, and the next goes on from the one before it (runOrderService).
        if (grouped) await query('UPDATE runs SET group_ref = $2, group_key = $3, group_pos = $4, handover_from = $5 WHERE id = $1', [run.id, JSON.stringify({ name: names[lineIndex] || null, copy: inst?.copy ?? null, rowId: inst ? inst.row.id : null, ...(inst ? { row: inst.row.identifier } : {}), ...(own ? { own: own.label } : {}), ...(target ? { engine: target.id } : {}) }), key, pos, before]);
        const order = grouped ? { waitFor: before, group: { key, pos, last: lastTest && ri === all.length - 1 } } : null;
        runsToQueue.push({ run, session: t, environmentId, engine: target?.engine || null, grid: target?.target ? { target: target.target, creds: gridCreds, name: grouped ? names[lineIndex] || `Group ${lineIndex + 1}` : t.title, build: saved.name } : null, datasetRowId: row?.id || null, order, leaveOut: leaveOut.length ? [...new Set(leaveOut)] : null, leaveOutWhy: why });
        for (const h of pendingFirsts) if (!helperDone.has(h.helperId)) helperDone.set(h.helperId, { title: t.title, runId: run.id });
        if (grouped) { before = run.id; pos++; }
      }
    }
  }
  for (const [lineIndex, line] of lines.entries()) {
    // A group (batch plans, part 2): its tests run in its order on ONE computer, in one browser kept open
    // between them; each goes on from where the one before it ended, whatever its verdict. A test
    // that cannot run is said and passed by: the next goes on from the one before it.
    // A test on its own runs as it is written, its helpers included (no run of its own for them).
    const grouped = isGroupLine(line, lineIndex);
    const runnable = [];
    for (const [j, id] of line.entries()) {
      const t = byId.get(id);
      const reason = notNow.has(id) ? notNow.get(id) : !t ? 'the test was removed' : t.status !== 'completed' ? 'the test is being recorded' : !(t.action_count > 0) ? 'session has no steps' : null;
      if (reason) { skipped.push(await skip(t, id, reason)); continue; }
      runnable.push({ ...t, own: ownRow(lineIndex, j) });
    }
    if (!runnable.length) continue;
    for (const target of browserTargets) {
    if (lineData[lineIndex].plain) await queueLine(runnable, lineIndex, grouped, null, target);
    // Its copies, once per row.
    for (const { ci, copy, rows } of lineData[lineIndex].copies) {
      for (const [ri, row] of rows.entries()) {
        await queueLine(runnable, lineIndex, grouped, { key: `${batch.id}:${lineIndex}:c${ci}:r${ri}`, row, label: `${copy.name} · ${row.identifier}`, copy: copy.name }, target);
      }
    }
    }
    queued.push(...runnable.map(t => t.id));
  }
  if (!runsToQueue.length) {
    const failureReason = 'None of the tests of this batch plan could run: ' + [...new Set(skipped.map(s => s.reason))].join('; ') + '.';
    await query(`UPDATE run_batches SET status = 'failed', completed_at = NOW(), failure_reason = $2 WHERE id = $1`, [batch.id, failureReason]);
    return { batchId: batch.id, queued: [], skipped, status: 'failed', failureReason, environmentName };
  }
  sendOut(batch.id, runsToQueue, r => runOneBatchedSession(batch.id, r.run, r.session, r.environmentId, orgId, { engine: r.engine, grid: r.grid, requestedBy, fromComputer, datasetRowId: r.datasetRowId, order: r.order, leaveOut: r.leaveOut || null, leaveOutWhy: r.leaveOutWhy || null, onWorker }));
  return { batchId: batch.id, queued, skipped, status: 'running', failureReason: null, environmentName, savedBatch: { id: saved.id, name: saved.name, ...(saved.tag ? { tag: saved.tag } : {}) } };
}
