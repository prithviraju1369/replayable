// "Run once per row": ONE test run against every row of a dataset. One run per row, each
// carrying its row's variables (runs.dataset_row_id) and the row's identifier as its label
// (runs.label), grouped by a matrix id like a cross-browser run, so the result is one page
// of steps against rows (GET /runs/matrix/:matrixId).
// The test itself is not copied: edit it once and every row runs the new steps.
import { actionsForRun } from './includedTestsService.js';
import { randomUUID } from 'node:crypto';
import { query } from '../db/connection.js';
import { headersFromVariables, proxyFromVariables, browserSettingsFromVariables } from '../lib/requestHeaders.js';
import { DEFAULT_DEVICE, requireDeviceProfile } from '../lib/devices.js';
import * as sessionService from './sessionService.js';
import * as projectService from './projectService.js';
import * as runService from './runService.js';
import * as datasetService from './datasetService.js';
import { prepareRun, chooseEnvironmentId } from './runVariables.js';
import { requesterOf, testScope } from '../lib/runRoute.js';
import { canBeTaken } from './runnerPresence.js';

export const MAX_ROWS_PER_RUN = 200;

const refuse = (status, body) => Object.assign(new Error(body.error), { status, body: { ok: false, ...body } });

// Nothing that can take the runs: refused before any exists (services/runnerPresence.js).
async function refuseUnrunnable({ orgId, auth, execution, scope }) {
  const { refusal, waitsForComputer } = await canBeTaken({ orgId, auth, execution, scope });
  if (refusal) throw refuse(409, refusal);
  return { queuedForOfflineWorker: waitsForComputer };
}

// "Run again" for one column of an existing comparison: the rows named must already be
// columns of that comparison of THIS test, and the dataset is the one they belong to.
async function rerunTarget({ sessionId, matrixId, rowIds }) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(matrixId))) throw refuse(400, { code: 'MATRIX_NOT_FOUND', error: 'That comparison does not exist for this test.' });
  if (!Array.isArray(rowIds) || rowIds.length === 0) throw refuse(400, { code: 'ROW_REQUIRED', error: 'Running a column again takes the row to run (rowIds).' });
  const { rows } = await query(
    `SELECT DISTINCT r.dataset_row_id AS row_id, dr.dataset_id FROM runs r JOIN dataset_rows dr ON dr.id = r.dataset_row_id
      WHERE r.matrix_id = $1::uuid AND r.session_id = $2`, [String(matrixId), sessionId]);
  if (rows.length === 0) throw refuse(404, { code: 'MATRIX_NOT_FOUND', error: 'That comparison does not exist for this test, or its rows have been deleted.' });
  const known = new Map(rows.map(r => [r.row_id, r.dataset_id]));
  if (rowIds.some(id => !known.has(String(id)))) throw refuse(400, { code: 'ROW_NOT_IN_COMPARISON', error: 'That row is not a column of this comparison.' });
  return { matrixId: String(matrixId).toLowerCase(), datasetId: known.get(String(rowIds[0])) };
}

// `fromList`: the rows of the test's data list for this run (testDataService.rowsFor), in place of one
// dataset's: [{ datasetId, datasetName, row }]. With rows of several datasets, a row's label names its dataset.
export async function runDataset({ sessionId, datasetId, rowIds = null, environmentId = undefined, execution = 'auto', device = null, triggeredBy = 'dataset', orgId = null, auth = null, matrixId: existingMatrixId = null, fromComputer = null, fromList = null }) {
  const rerun = existingMatrixId != null ? await rerunTarget({ sessionId, matrixId: existingMatrixId, rowIds }) : null;
  if (rerun) datasetId = rerun.datasetId;
  if (fromList?.length) datasetId = fromList[0].datasetId;
  if (!datasetId) throw refuse(400, { code: 'DATASET_REQUIRED', error: 'datasetId is required' });
  if (execution === 'browser') throw refuse(400, { code: 'BROWSER_NOT_SUPPORTED', error: 'A run once per row starts several runs at the same time, which one browser window cannot do. Choose your computer or the cloud.' });
  const requested = ['auto', 'local', 'hosted'].includes(execution) ? execution : 'auto';
  const profile = requireDeviceProfile(device || DEFAULT_DEVICE);
  const recordedSize = !device; // no device named: each row runs at the test's recorded size

  const session = await sessionService.getSessionById(sessionId);
  if (!session) throw refuse(404, { error: 'Session not found' });
  // With the steps of the tests it uses in their places (lib/includedTests.js).
  let actions, includedSessionIds, stepsHash;
  try { ({ actions, includedSessionIds, stepsHash } = await actionsForRun(sessionId)); }
  catch (err) { if (err.status === 422) throw refuse(422, { code: err.code, error: err.message }); throw err; }
  if (actions.length === 0) throw refuse(400, { error: 'Session has no actions' });

  const several = fromList?.length && new Set(fromList.map(x => x.datasetId)).size > 1;
  const rows = fromList?.length ? fromList.map(x => ({ ...x.row, label: several ? `${x.datasetName} · ${x.row.identifier}` : x.row.identifier })) : await datasetService.rowsForRun(datasetId, rowIds);
  if (rows.length === 0) throw refuse(400, { code: 'NO_ROWS', error: 'This dataset has no rows to run.' });
  if (rows.length > MAX_ROWS_PER_RUN) throw refuse(400, { code: 'TOO_MANY_ROWS', error: `At most ${MAX_ROWS_PER_RUN} rows can be run at once (${rows.length} chosen). Pick some of the rows.` });

  const { queuedForOfflineWorker } = await refuseUnrunnable({ orgId, auth, execution: requested, scope: testScope(actions) });

  // Every row is resolved before anything is created: a row that leaves a variable without
  // a value refuses the whole request, naming the row, instead of starting some of the runs.
  const envId = chooseEnvironmentId(environmentId, session.default_environment_id);
  // The numbers of a counter are taken after that, when every row is known to start.
  const prepared = [], ask = (row) => ({ environmentId: envId, sessionId, actions, datasetRowId: row.id, includedSessionIds });
  for (const row of rows) {
    try { prepared.push({ row, ...(await prepareRun({ ...ask(row), checkOnly: true })) }); }
    catch (err) {
      if (!err.status || err.status >= 500) throw err;
      throw refuse(err.status, { code: err.code, row: { id: row.id, identifier: row.identifier }, ...(err.variables ? { variables: err.variables } : {}), error: `Row "${row.identifier}": ${err.message}` });
    }
  }

  for (const [i, item] of prepared.entries()) if (item.counters) prepared[i] = { row: item.row, ...(await prepareRun(ask(item.row))) };

  const project = await projectService.getProjectById(session.project_id);
  const figmaConfig = projectService.figmaConfigFor(project);
  const projectHeaders = await projectService.getRequestHeaders(project.id);
  const matrixId = rerun ? rerun.matrixId : randomUUID();

  // All run rows exist before any is dispatched, so the page shows every row at once.
  const runs = [];
  for (const item of prepared) {
    const run = await runService.createRun(sessionId, triggeredBy, envId, null, profile.id, null, { matrixId, expectedSteps: item.actions.length, stepsHash, recordedSize, made: item.made });
    const label = String(item.row.label ?? item.row.identifier).slice(0, 200);
    await query('UPDATE runs SET dataset_row_id = $2, label = $3 WHERE id = $1', [run.id, item.row.id, label]);
    runs.push({ ...run, dataset_row_id: item.row.id, label });
  }
  prepared.forEach((item, i) => {
    const run = runs[i];
    runService.dispatchRun(run, item.actions, figmaConfig, null, item.stepVariables, {
      orgId, execution: requested, requestedBy: requesterOf(auth), fromComputer,
      requestHeaders: { ...projectHeaders, ...headersFromVariables(item.environmentVariables) },
      proxy: proxyFromVariables(item.environmentVariables),
      browserSettings: browserSettingsFromVariables(item.environmentVariables),
    }).catch(async (err) => {
      console.error('Failed to queue dataset run:', err.message);
      await runService.failRun(run.id, `The run could not be queued: ${err.message}`);
    });
  });

  return { matrixId, runs, datasetId, environmentId: envId, queuedForOfflineWorker };
}
