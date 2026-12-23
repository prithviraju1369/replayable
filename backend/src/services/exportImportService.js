import { cleanKey } from '../lib/traceability.js';
import { query, withTransaction } from '../db/connection.js';
import { withoutStepToken } from '../lib/figma.js';
import { columnsOf, cleanColumns, DEFAULT_COLUMNS } from './datasetService.js';
import { ACTION_STEP_COLUMNS, ACTION_EXPORT_KEYS, buildActionsInsert } from './actionColumns.js';
import { encrypt } from '../lib/crypto.js';
import { capStatus } from '../middleware/entitlements.js';
import { refuseOverLimit } from './projectService.js';
import { sanitizeFrameChain } from '../lib/frameChain.js';
import { parseRunTest, namedTests, MAX_DEPTH } from '../lib/includedTests.js';
import { problemsOfSteps, renumbered, MAX_IMPORTED_STEPS } from '../lib/stepShape.js';
import { isValidKey, referencedNames, rememberedByStep } from '../lib/variables.js';
import { nextSecrecy } from './environmentService.js';
import { isGeneratedName } from '../lib/generatedValues.js';
import { namesOf as placeholderNames } from './dynamicPlaceholderService.js';
import { sanitizeClickPoint, typedFill, typedOverFill } from './sessionService.js';
import { sanitizeCode } from '../lib/codeImport/stepCode.js';
import { markOf } from '../lib/expectedFailure.js';
import { keptFailWhen } from '../lib/failWhen.js';
import { cleanThings } from '../lib/figma.js';
import { retriesOf } from '../lib/runRetry.js';
import { sanitizeByKind } from '../lib/byKind.js';
import { sanitizeViewport } from '../lib/frameChain.js';

export function stripFigmaToken(visualCheckData) {
  if (!visualCheckData) return null;
  return withoutStepToken(visualCheckData);
}

// Every step column travels in the bundle (ACTION_EXPORT_KEYS, camelCase): warnOnly and
// extraHeaders used to be dropped, so an imported warn-only step failed hard.
export function mapActionToExport(row) {
  const out = { sequence: row.sequence };
  for (const { column, key } of ACTION_EXPORT_KEYS) out[key] = row[column] ?? (column === 'warn_only' || column === 'only_if_shown' || column === 'typed' || column === 'typed_over' || column === 'turned_off' || column === 'first_selector_only' ? false : null);
  out.visualCheckData = stripFigmaToken(row.visual_check_data);
  return out;
}

// The reverse, for import. Bundles exported before warnOnly/extraHeaders existed simply
// lack the keys (false / null).
export function mapExportToAction(action) {
  const row = {};
  for (const { column, key } of ACTION_EXPORT_KEYS) row[column] = action[key] ?? null;
  // A bundle written by hand or by an old version may carry a token inside a design check.
  if ('visual_check_data' in row) row.visual_check_data = withoutStepToken(row.visual_check_data);
  // Cleaned the way a recorded step is: the file was not made by the recorder.
  if (row.frame_chain != null) row.frame_chain = sanitizeFrameChain(typeof row.frame_chain === 'string' ? parsed(row.frame_chain) : row.frame_chain);
  if (row.click_point != null) row.click_point = sanitizeClickPoint(typeof row.click_point === 'string' ? parsed(row.click_point) : row.click_point);
  if (row.by_kind != null) row.by_kind = sanitizeByKind(row.by_kind);
  if (row.code != null) row.code = sanitizeCode(row.code);
  // Only what a known fault is made of (lib/expectedFailure.js); anything else in the file is dropped.
  if (row.known_fault != null) row.known_fault = markOf(row.known_fault);
  if (row.value != null && typeof row.value === 'object') row.value = JSON.stringify(row.value);
  row.typed = typedFill({ action_type: row.action_type, typed: row.typed === true });
  // Typed over what the field holds: only a typed fill can be (a file of today says nothing: false).
  row.typed_over = typedOverFill({ action_type: row.action_type, typed: row.typed, typed_over: row.typed_over === true });
  return row;
}
const parsed = (text) => { try { return JSON.parse(text); } catch { return null; } };

export function mapSessionToExport(sessionRow, actionRows) {
  return {
    sourceId: sessionRow.id,
    title: sessionRow.title,
    tags: sessionRow.tags || [],
    meta: sessionRow.meta || {},
    ...(sessionRow.test_case_key ? { testCase: sessionRow.test_case_key } : {}),
    // "Fail a step when the page…" (lib/failWhen.js), when a box is ticked: { "errorPage": true }.
    ...(keptFailWhen(sessionRow.fail_when) ? { failWhen: keptFailWhen(sessionRow.fail_when) } : {}),
    // How many times a failed run is tried again (lib/runRetry.js), when it is: 1 to 3.
    ...(retriesOf(sessionRow.retries) ? { retries: retriesOf(sessionRow.retries) } : {}),
    // A helper test (helpers and batch order, 2026-12-12): other tests start from it. Only when it is one.
    ...(sessionRow.is_helper ? { helper: true } : {}),
    // "What this test compares" for its design checks (lib/figma.js), when the test chose.
    ...(cleanThings(sessionRow.design_compare) ? { designCompare: cleanThings(sessionRow.design_compare) } : {}),
    // The screen size the test was recorded at ({ width, height }), when it is known: the copy made by an
    // import runs on the same screen (review 2026-12-07, N5).
    ...(sanitizeViewport(sessionRow.viewport) ? { viewport: sanitizeViewport(sessionRow.viewport) } : {}),
    // Names only: the values typed while recording never leave (sessionSecrets).
    secretNames: sessionRow.secret_names || [],
    defaultEnvironmentName: sessionRow.default_environment_name || null,
    datasetRowRef: sessionRow.dataset_name
      ? { datasetName: sessionRow.dataset_name, identifier: sessionRow.dataset_row_identifier }
      : null,
    actions: actionRows.map(mapActionToExport),
  };
}

export function mapEnvironmentToExport(envRow, variableRows) {
  return {
    name: envRow.name,
    variables: variableRows.map(v => ({
      key: v.key,
      value: v.is_secret ? null : v.value_plain,
      isSecret: v.is_secret,
    })),
  };
}

export function mapDatasetToExport(datasetRow, rowRows) {
  // Readable columns travel with their values; a secret column travels as a name, and never
  // its encrypted form either.
  const columns = columnsOf(datasetRow);
  const secret = new Set(columns.filter(c => c.secret).map(c => c.name));
  return {
    name: datasetRow.name,
    columns,
    rows: rowRows.map(r => ({
      identifier: r.identifier,
      username: r.username,
      extraData: plainCells(r.extra_data, secret),
      hasPassword: r.has_password,
      secretColumns: columns.filter(c => c.secret && (c.name === 'PASSWORD' ? r.has_password : r.extra_data?.[c.name] != null)).map(c => c.name),
    })),
  };
}

// A row's readable values: nothing of a secret column, and nothing encrypted in any column.
function plainCells(extra, secret) {
  return Object.fromEntries(Object.entries(extra && typeof extra === 'object' && !Array.isArray(extra) ? extra : {}).filter(([k, v]) => !secret.has(k) && !(v && typeof v === 'object' && 'enc' in v)));
}

// The next free name: "Shop", "Shop (imported)", "Shop (imported 2)", … Each base name is
// counted on from where it got to, so a file full of one name is read in one pass.
function nextAvailableName(name, takenNames, counts) {
  if (!takenNames.has(name)) return name;
  let n = counts.get(name) || 1;
  let candidate = n === 1 ? `${name} (imported)` : `${name} (imported ${n})`;
  while (takenNames.has(candidate)) { n++; candidate = `${name} (imported ${n})`; }
  counts.set(name, n + 1);
  return candidate;
}

const shapeError = (message) => Object.assign(new Error(message), { code: 'INVALID_BUNDLE_SHAPE' });
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export const MAX_IMPORTED_TESTS = 5000;
export const MAX_IMPORTED_STEPS_IN_ALL = 200000;
export const MAX_IMPORTED_PROJECTS = 500;
function validateBundleShape(bundle) {
  for (const part of ['projects', 'standaloneSessions', 'environments', 'datasets']) {
    if (bundle[part] != null && !Array.isArray(bundle[part])) throw shapeError(`Malformed export bundle: "${part}" is not a list`);
  }
  const projects = bundle.projects || [];
  const standaloneSessions = bundle.standaloneSessions || [];
  for (const project of projects) {
    if (!isObject(project) || typeof project.name !== 'string' || !project.name.trim()) throw shapeError('Malformed export bundle: a project has no name');
    if (!Array.isArray(project.sessions)) throw shapeError(`Malformed export bundle: project "${project.name}" is missing a sessions array`);
  }
  for (const session of [...projects.flatMap(p => p.sessions || []), ...standaloneSessions]) {
    if (!isObject(session)) throw shapeError('Malformed export bundle: a test is not readable');
    if (!Array.isArray(session.actions)) throw shapeError(`Malformed export bundle: session "${session.title}" is missing an actions array`);
  }
  // What one file may hold. A workspace of this size exports in several files.
  const sessions = [...projects.flatMap(p => p.sessions || []), ...standaloneSessions];
  if (sessions.length > MAX_IMPORTED_TESTS) throw shapeError(`This file holds ${sessions.length} tests. One file may hold up to ${MAX_IMPORTED_TESTS}: export the projects in several files.`);
  const long = sessions.find(s => s.actions.length > MAX_IMPORTED_STEPS);
  if (long) throw shapeError(`The test "${String(long.title ?? '').slice(0, 100)}" has ${long.actions.length} steps. A test holds at most ${MAX_IMPORTED_STEPS}.`);
  if (sessions.reduce((n, s) => n + s.actions.length, 0) > MAX_IMPORTED_STEPS_IN_ALL) throw shapeError(`This file holds more than ${MAX_IMPORTED_STEPS_IN_ALL} steps. Export the projects in several files.`);
  const places = new Set([...projects.map((_, i) => `p${i}`), ...standaloneSessions.map(s => String(s.sourceProjectName ?? ''))]);
  if (places.size > MAX_IMPORTED_PROJECTS) throw shapeError(`This file holds more than ${MAX_IMPORTED_PROJECTS} projects. Export them in several files.`);
  for (const [part, most] of [['environments', 500], ['datasets', 500]]) if ((bundle[part] || []).length > most) throw shapeError(`This file holds more than ${most} ${part}. Export them in several files.`);
  if ((bundle.environments || []).some(e => Array.isArray(e?.variables) && e.variables.length > 2000)) throw shapeError('An environment in this file has more than 2000 variables.');
  if ((bundle.datasets || []).reduce((n, d) => n + (Array.isArray(d?.rows) ? d.rows.length : 0), 0) > 100000) throw shapeError('This file holds more than 100000 dataset rows. Export the datasets in several files.');
  for (const env of bundle.environments || []) {
    if (!isObject(env) || typeof env.name !== 'string' || !env.name.trim() || env.name.trim().length > 100) throw shapeError('Malformed export bundle: an environment has no name, or one of more than 100 characters');
    if (!Array.isArray(env.variables) || env.variables.some(v => !isObject(v) || typeof v.key !== 'string')) throw shapeError(`Malformed export bundle: the variables of the environment "${env.name}" cannot be read`);
  }
  for (const ds of bundle.datasets || []) {
    if (!isObject(ds) || typeof ds.name !== 'string' || !ds.name.trim()) throw shapeError('Malformed export bundle: a dataset has no name');
    if (ds.rows != null && (!Array.isArray(ds.rows) || ds.rows.some(r => !isObject(r) || typeof r.identifier !== 'string'))) throw shapeError(`Malformed export bundle: the rows of the dataset "${ds.name}" cannot be read`);
  }
}

// A test's own fields as the database takes them, and its steps in order (stepShape.js).
function cleanSession({ failWhen, retries, viewport, helper, designCompare, ...session }) {
  return {
    ...session,
    // What its design checks compare, when the file says so with things that exist.
    ...(cleanThings(designCompare) ? { designCompare: cleanThings(designCompare) } : {}),
    // A helper only when the file says `true`; no key at all otherwise.
    ...(helper === true ? { helper: true } : {}),
    // "Fail a step when the page…": only its ticked boxes, and no key at all when none is.
    ...(keptFailWhen(failWhen) ? { failWhen: keptFailWhen(failWhen) } : {}),
    // Tried again 1 to 3 times, and no key at all for none or for anything else a file may say.
    ...(retriesOf(retries) ? { retries: retriesOf(retries) } : {}),
    // The recorded screen size, when the file says one a browser can have (lib/frameChain.js).
    ...(sanitizeViewport(viewport) ? { viewport: sanitizeViewport(viewport) } : {}),
    title: String(session.title ?? '').trim().slice(0, 300) || 'Untitled test',
    tags: (Array.isArray(session.tags) ? session.tags : []).filter(t => typeof t === 'string' && t.trim()).map(t => t.trim().slice(0, 100)),
    meta: isObject(session.meta) ? session.meta : {},
    testCase: cleanKey(session.testCase),
    actions: renumbered(session.actions).map(a => ({ ...a, ...(isObject(a.value) ? { value: JSON.stringify(a.value) } : {}) })),
  };
}

// `withEnvironments: false`: the person may not add environments (only an owner or admin
// may, routes/environments.js), so the file's are left out and nothing refers to them.
export function planImport(bundle, existingEnvironmentNames = [], existingDatasetNames = [], existingProjectNames = [], { withEnvironments = true } = {}) {
  if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle) || bundle.formatVersion === undefined) {
    throw Object.assign(new Error('This is not an Replayable export file. Choose the .json file you downloaded with Export.'), { code: 'INVALID_BUNDLE_SHAPE' });
  }
  if (bundle.formatVersion !== 1) {
    throw Object.assign(
      new Error('This file was made by a different version of Replayable and cannot be read here.'),
      { code: 'UNSUPPORTED_FORMAT_VERSION' }
    );
  }
  validateBundleShape(bundle);
  const environmentsLeftOut = withEnvironments ? 0 : (bundle.environments || []).length;
  if (!withEnvironments) bundle = { ...bundle, environments: [] };
  bundle = { ...bundle, projects: (bundle.projects || []).map(p => ({ ...p, sessions: p.sessions.map(cleanSession) })), standaloneSessions: (bundle.standaloneSessions || []).map(s => ({ ...cleanSession(s), sourceProjectName: String(s.sourceProjectName ?? '').trim() || 'Imported tests' })) };

  const takenEnvNames = new Set(existingEnvironmentNames);
  const envCounts = new Map(), dsCounts = new Map(), projectCounts = new Map();
  const environmentNameMap = Object.create(null);
  // What environments may hold: secret or not by the rule of the environment page (a request
  // header and the proxy always, a file that does not say by the variable's name), and a
  // name that is not a variable's is left out, and said.
  const badVariables = [];
  const environments = (bundle.environments || []).map(env => {
    const finalName = nextAvailableName(env.name, takenEnvNames, envCounts);
    takenEnvNames.add(finalName);
    environmentNameMap[env.name] = finalName;
    const seen = new Set();
    const variables = env.variables.filter(v => {
      if (!isValidKey(v.key) || seen.has(v.key)) { badVariables.push({ environment: finalName, name: String(v.key).slice(0, 100) }); return false; }
      seen.add(v.key);
      return true;
    }).map(v => ({ key: v.key, value: v.value ?? null, isSecret: nextSecrecy({ key: v.key, asked: typeof v.isSecret === 'boolean' ? v.isSecret : undefined }) }));
    return { originalName: env.name, finalName, variables };
  });

  const takenDatasetNames = new Set(existingDatasetNames);
  const datasetNameMap = Object.create(null);
  const datasets = (bundle.datasets || []).map(ds => {
    const finalName = nextAvailableName(ds.name, takenDatasetNames, dsCounts);
    takenDatasetNames.add(finalName);
    datasetNameMap[ds.name] = finalName;
    // A file from before columns travelled: the columns its rows have, readable.
    const named = Array.isArray(ds.columns) && ds.columns.length;
    const given = named ? ds.columns
      : [...DEFAULT_COLUMNS, ...[...new Set((ds.rows || []).flatMap(r => Object.entries(r.extraData || {}).filter(([, v]) => typeof v === 'string').map(([k]) => k)))].filter(k => !DEFAULT_COLUMNS.some(c => c.name === k)).map(name => ({ name, secret: false }))];
    let columns = null;
    try { columns = cleanColumns(given, []); } catch (err) { if (named) throw Object.assign(new Error(`Dataset "${ds.name}": ${err.message}`), { code: 'INVALID_BUNDLE_SHAPE' }); }
    const secret = new Set((columns || []).filter(c => c.secret).map(c => c.name));
    return { originalName: ds.name, finalName, columns, rows: (ds.rows || []).map(r => ({ ...r, extraData: plainCells(r.extraData, secret) })) };
  });

  let droppedEnvironmentRefs = 0;
  let droppedDatasetRefs = 0;

  function resolveSessionRefs(session) {
    let resolvedDefaultEnvironmentName = null;
    if (session.defaultEnvironmentName) {
      if (environmentNameMap[session.defaultEnvironmentName]) {
        resolvedDefaultEnvironmentName = environmentNameMap[session.defaultEnvironmentName];
      } else {
        droppedEnvironmentRefs++;
      }
    }
    let resolvedDatasetRowRef = null;
    if (session.datasetRowRef) {
      const finalDatasetName = datasetNameMap[session.datasetRowRef.datasetName];
      if (finalDatasetName) {
        resolvedDatasetRowRef = { datasetFinalName: finalDatasetName, identifier: session.datasetRowRef.identifier };
      } else {
        droppedDatasetRefs++;
      }
    }
    return { ...session, resolvedDefaultEnvironmentName, resolvedDatasetRowRef };
  }

  const takenProjectNames = new Set(existingProjectNames);
  const projectName = (name) => { const n = nextAvailableName(name, takenProjectNames, projectCounts); takenProjectNames.add(n); return n; };
  const projects = (bundle.projects || []).map(p => ({
    ...p,
    name: projectName(p.name),
    sessions: p.sessions.map(resolveSessionRefs),
  }));

  const groupedMap = new Map();
  for (const session of bundle.standaloneSessions || []) {
    const key = session.sourceProjectName;
    if (!groupedMap.has(key)) groupedMap.set(key, []);
    groupedMap.get(key).push(resolveSessionRefs(session));
  }
  const groupedStandaloneProjects = [...groupedMap.entries()].map(([name, sessions]) => ({ name: projectName(name), sessions }));

  return { projects, groupedStandaloneProjects, environments, datasets, droppedEnvironmentRefs, droppedDatasetRefs, environmentsLeftOut, badVariables };
}

// Every test of the plan, with the project it goes into.
const sessionsOf = (plan) => [...plan.projects, ...plan.groupedStandaloneProjects].flatMap(p => p.sessions.map(session => ({ project: p.name, session })));

// What a person should know before the file is taken, beside what it adds:
//   problems      steps that cannot run, by test and step (stepShape.js), and variables an
//                 environment cannot hold. They are only taken when the person says so.
//   missingTests  tests whose steps another test of the file runs, that are neither in the
//                 file nor in this workspace: that test cannot run.
//   noValue       names the steps use that nothing in the file gives a value to. They may be
//                 defined in this workspace, so this is said and never refused.
//   emptyTests    tests without a step.
//   (`knownNames`: the workspace's dynamic placeholders, which give a value to their names.)
export function reviewPlan(plan, { knownTestIds = new Set(), knownNames = new Set() } = {}) {
  const all = sessionsOf(plan);
  const inFile = new Set(all.map(({ session }) => String(session.sourceId || '').toLowerCase()).filter(Boolean));
  const problems = plan.badVariables.map(v => ({ test: null, step: null, problem: `The environment "${v.environment}" has a variable named "${v.name}", which is not a valid name: it is left out.` }));
  const missingTests = [];
  const byName = new Map();
  let emptyTests = 0;
  const defined = new Set(plan.environments.flatMap(e => e.variables.map(v => v.key)));
  const columnsByDataset = new Map(plan.datasets.map(d => [d.finalName, (d.columns || DEFAULT_COLUMNS).map(c => c.name)]));
  for (const { session } of all) {
    if (!session.actions.length) emptyTests++;
    for (const p of problemsOfSteps(session.actions)) problems.push({ test: session.title, step: p.step, problem: p.problem });
    for (const a of session.actions) {
      const uses = parseRunTest(a);
      if (uses?.sessionId && !inFile.has(uses.sessionId) && !knownTestIds.has(uses.sessionId)) missingTests.push({ test: session.title, uses: uses.title || 'a test' });
    }
    const own = new Set([...defined, ...secretNamesOf(session), ...session.actions.flatMap(a => rememberedByStep(a)), ...(session.resolvedDatasetRowRef ? columnsByDataset.get(session.resolvedDatasetRowRef.datasetFinalName) || [] : [])]);
    for (const name of referencedNames(session.actions)) {
      if (own.has(name) || isGeneratedName(name) || knownNames.has(name) || name === 'REPEAT_NUMBER') continue;
      byName.set(name, (byName.get(name) || 0) + 1);
    }
  }
  return { problems, missingTests, emptyTests, noValue: [...byName.entries()].map(([name, tests]) => ({ name, tests })) };
}

// Whether the file's projects fit the workspace's limit (none in this edition): null, or the refusal in words.
// The same limit as "New project" (enforceCap): a file is not a way around it.
export async function importCap(orgId, needed) {
  if (!orgId || !needed) return null;
  return capProblem(await capStatus(orgId, 'projects'), needed);
}
function capProblem(cap, needed) {
  if (cap.limit == null || cap.used + needed <= cap.limit) return null;
  const summary = `This file would add ${needed} ${needed === 1 ? 'project' : 'projects'}. This server allows ${cap.limit}, and you have ${cap.used}.`;
  return { code: 'CAP_REACHED', cap: 'projects', limit: cap.limit, used: cap.used, needed, summary, error: `${summary} Delete a project you no longer need.` };
}

async function fetchSessionExport(sessionRow) {
  const { rows: actionRows } = await query(
    `SELECT sequence, ${ACTION_STEP_COLUMNS.join(', ')}
     FROM actions WHERE session_id = $1 ORDER BY sequence`,
    [sessionRow.id]
  );
  return mapSessionToExport(sessionRow, actionRows);
}

const SESSION_EXPORT_COLUMNS = `
  s.id, s.title, s.tags, s.meta, s.test_case_key, s.fail_when, s.retries, s.viewport, s.is_helper, s.design_compare, ARRAY(SELECT jsonb_object_keys(COALESCE(s.secrets_encrypted, '{}'::jsonb)) ORDER BY 1) AS secret_names, e.name AS default_environment_name,
  dr.identifier AS dataset_row_identifier, d.name AS dataset_name
`;

const SESSION_EXPORT_JOINS = `
  LEFT JOIN environments e ON e.id = s.default_environment_id
  LEFT JOIN dataset_rows dr ON dr.id = s.dataset_row_id
  LEFT JOIN datasets d ON d.id = dr.dataset_id
`;

export async function buildExportBundle({ projectIds = [], sessionIds = [], environmentNames = [], datasetNames = [] } = {}, orgId = null) {
  if (projectIds.length === 0 && sessionIds.length === 0 && environmentNames.length === 0 && datasetNames.length === 0) {
    throw Object.assign(
      new Error('Export selection cannot be empty — select at least one project, session, environment, or dataset'),
      { code: 'EMPTY_SELECTION' }
    );
  }

  const projects = [];
  const coveredSessionIds = new Set();

  for (const projectId of projectIds) {
    const { rows: [project] } = await query('SELECT id, name, description, figma_file_key FROM projects WHERE id = $1 AND ($2::uuid IS NULL OR org_id = $2)', [projectId, orgId]);
    if (!project) continue;
    const { rows: sessionRows } = await query(
      `SELECT ${SESSION_EXPORT_COLUMNS}
       FROM sessions s
       ${SESSION_EXPORT_JOINS}
       WHERE s.project_id = $1 ORDER BY s.created_at`,
      [projectId]
    );
    const sessions = [];
    for (const row of sessionRows) {
      coveredSessionIds.add(row.id);
      sessions.push(await fetchSessionExport(row));
    }
    projects.push({
      sourceId: project.id,
      name: project.name,
      description: project.description,
      figmaFileKey: project.figma_file_key,
      sessions,
    });
  }

  const standaloneSessions = [];
  for (const sessionId of sessionIds) {
    if (coveredSessionIds.has(sessionId)) continue;
    const { rows: [row] } = await query(
      `SELECT ${SESSION_EXPORT_COLUMNS}, p.name AS source_project_name
       FROM sessions s
       JOIN projects p ON p.id = s.project_id
       ${SESSION_EXPORT_JOINS}
       WHERE s.id = $1 AND ($2::uuid IS NULL OR p.org_id = $2)`,
      [sessionId, orgId]
    );
    if (!row) continue;
    const sessionExport = await fetchSessionExport(row);
    standaloneSessions.push({ ...sessionExport, sourceProjectName: row.source_project_name });
  }

  const added = await addUsedTests({ projects, standaloneSessions }, orgId);

  const environments = [];
  for (const name of environmentNames) {
    const { rows: [env] } = await query('SELECT id, name FROM environments WHERE name = $1 AND ($2::uuid IS NULL OR org_id = $2)', [name, orgId]);
    if (!env) continue;
    const { rows: variableRows } = await query(
      'SELECT key, value_plain, is_secret FROM environment_variables WHERE environment_id = $1 ORDER BY key',
      [env.id]
    );
    environments.push(mapEnvironmentToExport(env, variableRows));
  }

  const datasets = [];
  for (const name of datasetNames) {
    const { rows: [ds] } = await query('SELECT id, name, columns FROM datasets WHERE name = $1 AND ($2::uuid IS NULL OR org_id = $2)', [name, orgId]);
    if (!ds) continue;
    const { rows: rowRows } = await query(
      `SELECT identifier, username, extra_data, (password_encrypted IS NOT NULL) AS has_password
       FROM dataset_rows WHERE dataset_id = $1 ORDER BY identifier`,
      [ds.id]
    );
    datasets.push(mapDatasetToExport(ds, rowRows));
  }

  return Object.defineProperty({
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    projects,
    standaloneSessions,
    environments,
    datasets,
    // For the page that made it (not in the file): the tests that came along.
  }, 'added', { value: added, enumerable: false });
}

// A test that runs another test's steps is only whole with that test: the ones the chosen
// tests use come along, beside the test that uses them, as deep as a run reads them. Only
// tests of the same organization, like the run itself (includedTestsService).
async function addUsedTests({ projects, standaloneSessions }, orgId) {
  const have = new Set([...projects.flatMap(p => p.sessions), ...standaloneSessions].map(x => x.sourceId));
  let frontier = [...projects.flatMap(p => p.sessions.map(session => ({ session, put: (x) => p.sessions.push(x) }))),
    ...standaloneSessions.map(session => ({ session, put: (x) => standaloneSessions.push({ ...x, sourceProjectName: session.sourceProjectName }) }))];
  const added = [];
  for (let depth = 1; depth < MAX_DEPTH && frontier.length; depth++) {
    const next = [];
    for (const { session, put } of frontier) {
      for (const id of namedTests(session.actions)) {
        if (have.has(id)) continue;
        const { rows: [row] } = await query(
          `SELECT ${SESSION_EXPORT_COLUMNS} FROM sessions s JOIN projects p ON p.id = s.project_id ${SESSION_EXPORT_JOINS} WHERE s.id = $1 AND ($2::uuid IS NULL OR p.org_id = $2)`, [id, orgId]);
        if (!row) continue;
        have.add(id);
        const used = { ...(await fetchSessionExport(row)), defaultEnvironmentName: null, datasetRowRef: null, addedBecauseUsed: true };
        put(used);
        added.push(used.title);
        next.push({ session: used, put });
      }
    }
    frontier = next;
  }
  return added;
}

const secretNamesOf = (s) => (Array.isArray(s.secretNames) ? s.secretNames.filter(n => /^[A-Z][A-Z0-9_]{0,63}$/.test(n)).slice(0, 50) : []);

// Which of the tests the file's steps name are tests of this organization already.
async function knownTests(plan, orgId) {
  const ids = [...new Set(sessionsOf(plan).flatMap(({ session }) => namedTests(session.actions)))];
  if (!ids.length) return new Set();
  const { rows } = await query('SELECT s.id FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ANY($1::uuid[]) AND p.org_id = COALESCE($2, default_org_id())', [ids, orgId ?? null]);
  return new Set(rows.map(r => r.id.toLowerCase()));
}

async function planFor(bundle, orgId, { mayManageEnvironments = true } = {}) {
  const { rows: envRows } = await query('SELECT name FROM environments WHERE org_id = COALESCE($1, default_org_id())', [orgId ?? null]);
  const { rows: dsRows } = await query('SELECT name FROM datasets WHERE org_id = COALESCE($1, default_org_id())', [orgId ?? null]);
  const { rows: projectRows } = await query('SELECT name FROM projects WHERE org_id = COALESCE($1, default_org_id())', [orgId ?? null]);
  const plan = planImport(bundle, envRows.map(r => r.name), dsRows.map(r => r.name), projectRows.map(r => r.name), { withEnvironments: mayManageEnvironments });
  const review = reviewPlan(plan, { knownTestIds: await knownTests(plan, orgId), knownNames: await placeholderNames(orgId) });
  return { plan, review, existingProjectNames: new Set(projectRows.map(r => r.name)) };
}

// `mayManageEnvironments`: whether this person may add environments (routes/environments.js).
export async function previewImport(bundle, orgId = null, { mayManageEnvironments = true } = {}) {
  const { plan, review, existingProjectNames } = await planFor(bundle, orgId, { mayManageEnvironments });

  const newProjectCount = plan.projects.length + plan.groupedStandaloneProjects.length;
  // What has to be typed in again, said one by one.
  const allSessions = sessionsOf(plan).map(x => x.session);
  const newSessionCount = allSessions.length;
  const secretsToEnter = [
    ...plan.environments.map(e => ({ where: `Environment "${e.finalName}"`, names: e.variables.filter(v => v.isSecret && v.value == null).map(v => v.key) })),
    ...plan.datasets.map(d => ({ where: `Dataset "${d.finalName}"`, names: [...new Set(d.rows.flatMap(r => r.secretColumns || (r.hasPassword ? ['PASSWORD'] : [])))] })),
    ...allSessions.map(s => ({ where: `Test "${s.title}"`, names: secretNamesOf(s) })),
  ].filter(x => x.names.length);
  const secretsNeedingReentry =
    allSessions.reduce((n, s) => n + secretNamesOf(s).length, 0) +
    plan.environments.reduce((n, e) => n + e.variables.filter(v => v.isSecret && v.value == null).length, 0) +
    plan.datasets.reduce((n, d) => n + d.rows.reduce((m, r) => m + (r.secretColumns ? r.secretColumns.length : r.hasPassword ? 1 : 0), 0), 0);
  // A project of the same name is never replaced: the file's is added beside it.
  const sourceNames = [...(bundle.projects || []).map(p => p.name), ...new Set((bundle.standaloneSessions || []).map(x => String(x.sourceProjectName ?? '').trim() || 'Imported tests'))];
  const finalNames = [...plan.projects, ...plan.groupedStandaloneProjects].map(p => p.name);

  return {
    newProjectCount,
    newSessionCount,
    environments: plan.environments.map(e => ({ originalName: e.originalName, finalName: e.finalName })),
    datasets: plan.datasets.map(d => ({ originalName: d.originalName, finalName: d.finalName })),
    secretsNeedingReentry,
    secretsToEnter,
    projects: finalNames,
    besideExisting: sourceNames.map((name, i) => ({ name, addedAs: finalNames[i] })).filter(x => existingProjectNames.has(x.name) && x.addedAs && x.addedAs !== x.name),
    droppedEnvironmentRefs: plan.droppedEnvironmentRefs,
    droppedDatasetRefs: plan.droppedDatasetRefs,
    environmentsLeftOut: plan.environmentsLeftOut,
    problems: review.problems.slice(0, 200),
    problemCount: review.problems.length,
    missingTests: review.missingTests,
    noValue: review.noValue,
    emptyTests: review.emptyTests,
    cap: await importCap(orgId, newProjectCount),
  };
}

// `acceptProblems`: the person was shown the steps that cannot run and takes them as they
// are. Without it a file that has any is refused (409), so nothing is taken silently.
// `enforceLimits: false`: our own system key (enforceCap lets it through as well).
const importing = new Set();       // organizations with an import going in this process
export async function executeImportBundle(bundle, orgId = null, options = {}) {
  // One import of a workspace at a time, refused before anything is read or held for it.
  if (orgId && importing.has(orgId)) throw Object.assign(new Error('Another import of this workspace is still going. Try again when it has finished.'), { status: 409, code: 'WORKSPACE_BUSY' });
  if (orgId) importing.add(orgId);
  try { return await importBundle(bundle, orgId, options); } finally { importing.delete(orgId); }
}
async function importBundle(bundle, orgId, { mayManageEnvironments = true, acceptProblems = true, enforceLimits = true } = {}) {
  const { plan, review } = await planFor(bundle, orgId, { mayManageEnvironments });
  const needed = plan.projects.length + plan.groupedStandaloneProjects.length;
  // Read here, before the transaction: inside it nothing asks for another connection.
  const status = enforceLimits && orgId ? await capStatus(orgId, 'projects') : null;
  const refuseCap = (used) => { const cap = capProblem({ ...status, used }, needed); if (cap) throw Object.assign(new Error(cap.error), { status: 403, ...cap }); };
  if (status) refuseCap(status.used);
  if (review.problems.length && !acceptProblems) {
    throw Object.assign(new Error(`${review.problems.length === 1 ? 'One thing' : `${review.problems.length} things`} in this file cannot run as ${review.problems.length === 1 ? 'it is' : 'they are'}.`), { status: 409, code: 'IMPORT_HAS_PROBLEMS', problems: review.problems.slice(0, 200) });
  }

  return withTransaction(async (client) => {
    // Two imports at the same moment would both find room: counted again with the
    // organization held, like a project made on the page.
    if (status) await refuseOverLimit(client, orgId, status.limit, needed).catch(err => { if (err.code === 'CAP_REACHED') refuseCap(err.used); throw err; });
    const environmentIdByFinalName = {};
    for (const env of plan.environments) {
      const { rows: [created] } = await client.query(
        'INSERT INTO environments (name, org_id) VALUES ($1, COALESCE($2, default_org_id())) RETURNING id',
        [env.finalName, orgId ?? null]
      );
      environmentIdByFinalName[env.finalName] = created.id;
      for (const v of env.variables) {
        // Export never writes a secret's value; one written by hand is kept encrypted.
        await client.query(
          `INSERT INTO environment_variables (environment_id, key, value_plain, value_encrypted, is_secret)
           VALUES ($1, $2, $3, $4, $5)`,
          [created.id, v.key, v.isSecret || v.value == null ? null : String(v.value), v.isSecret && v.value != null && String(v.value) !== '' ? encrypt(String(v.value)) : null, v.isSecret]
        );
      }
    }

    const datasetRowIdByKey = {};
    for (const ds of plan.datasets) {
      const { rows: [created] } = await client.query(
        'INSERT INTO datasets (name, org_id, columns) VALUES ($1, COALESCE($2, default_org_id()), $3) RETURNING id',
        [ds.finalName, orgId ?? null, ds.columns ? JSON.stringify(ds.columns) : null]
      );
      for (const row of ds.rows) {
        const { rows: [createdRow] } = await client.query(
          `INSERT INTO dataset_rows (dataset_id, identifier, username, extra_data)
           VALUES ($1, $2, $3, $4) RETURNING id`,
          [created.id, row.identifier, row.username || null, JSON.stringify(row.extraData || {})]
        );
        datasetRowIdByKey[`${ds.finalName}::${row.identifier}`] = createdRow.id;
      }
    }

    // Every test first, its steps afterwards: a step that runs another test's steps names
    // it by the id it had where the file was made, and is pointed at the copy made here.
    const newIdOf = new Map();
    const createdTests = [];
    async function createProjectWithSessions(name, description, figmaFileKey, sessions) {
      const { rows: [project] } = await client.query(
        'INSERT INTO projects (name, description, figma_file_key, org_id) VALUES ($1, $2, $3, COALESCE($4, default_org_id())) RETURNING id',
        [name, description || null, figmaFileKey || null, orgId ?? null]
      );
      for (const session of sessions) {
        const defaultEnvironmentId = session.resolvedDefaultEnvironmentName
          ? environmentIdByFinalName[session.resolvedDefaultEnvironmentName]
          : null;
        const datasetRowId = session.resolvedDatasetRowRef
          ? datasetRowIdByKey[`${session.resolvedDatasetRowRef.datasetFinalName}::${session.resolvedDatasetRowRef.identifier}`] || null
          : null;
        const { rows: [created] } = await client.query(
          `INSERT INTO sessions (project_id, title, status, tags, meta, default_environment_id, dataset_row_id, test_case_key, fail_when, retries, viewport, is_helper, design_compare)
           VALUES ($1, $2, 'completed', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
          [project.id, session.title, session.tags || [], JSON.stringify({ ...(session.meta || {}), ...(secretNamesOf(session).length ? { secretsToEnter: secretNamesOf(session) } : {}) }), defaultEnvironmentId, datasetRowId, session.testCase ?? null, keptFailWhen(session.failWhen) ? JSON.stringify(keptFailWhen(session.failWhen)) : null, retriesOf(session.retries) || 0, sanitizeViewport(session.viewport) ? JSON.stringify(sanitizeViewport(session.viewport)) : null, session.helper === true, cleanThings(session.designCompare) ? JSON.stringify(cleanThings(session.designCompare)) : null]
        );
        if (session.sourceId) newIdOf.set(String(session.sourceId).toLowerCase(), created.id);
        createdTests.push({ id: created.id, session });
      }
      return { id: project.id, name };
    }

    const createdProjects = [];
    for (const p of plan.projects) {
      createdProjects.push(await createProjectWithSessions(p.name, p.description, p.figmaFileKey, p.sessions));
    }
    for (const g of plan.groupedStandaloneProjects) {
      createdProjects.push(await createProjectWithSessions(g.name, null, null, g.sessions));
    }
    for (const { id, session } of createdTests) {
      for (let at = 0; at < session.actions.length; at += 200) {
        const insert = buildActionsInsert(session.actions.slice(at, at + 200).map(action => ({ src: withOwnTest(mapExportToAction(action), newIdOf), extra: { session_id: id, sequence: action.sequence } })), { returning: null });
        await client.query(insert.sql, insert.params);
      }
    }

    return {
      createdProjects: createdProjects.map(p => ({ id: p.id, name: p.name })),
      tests: createdTests.length,
      environments: plan.environments.map(e => ({ originalName: e.originalName, finalName: e.finalName })),
      datasets: plan.datasets.map(d => ({ originalName: d.originalName, finalName: d.finalName })),
      droppedEnvironmentRefs: plan.droppedEnvironmentRefs,
      droppedDatasetRefs: plan.droppedDatasetRefs,
      environmentsLeftOut: plan.environmentsLeftOut,
    };
  });
}

// A "run another test's steps" step, pointed at the copy of that test the import made.
// A test that did not come along keeps its name: it may be one of this workspace.
export function withOwnTest(row, newIdOf) {
  const uses = row.action_type === 'run-test' ? parseRunTest(row) : null;
  const own = uses?.sessionId ? newIdOf.get(uses.sessionId) : null;
  return own ? { ...row, value: JSON.stringify({ ...JSON.parse(row.value), sessionId: own }) } : row;
}
