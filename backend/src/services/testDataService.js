// Data lists on tests (batch plans, part 3; owner 2026-12-13/14): "different environments have
// different data, and sometimes the same environment runs with several datasets". A test's list
// holds datasets, each with the environments it is for (none named = every environment) and all
// its rows or the rows chosen. A run of the test in an environment runs once for each row of every
// dataset of the list that is for that environment; with none, it runs once, as written.
// A test whose list was never saved has its default dataset (from code) as its list, for every
// environment and every row: what it did before lists existed.
import { query, withTransaction } from '../db/connection.js';
import { actionsForRun } from './includedTestsService.js';
import { referencedNames, stepsThatRun, unresolvedVariables } from '../lib/variables.js';
import { columnsOf } from './datasetService.js';

export const MAX_ENTRIES = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (message, code = 'BAD_DATA_LIST', status = 400) => Object.assign(new Error(message), { status, code });

/** The list as the test page shows it, with the names. */
export async function listFor(sessionId) {
  const { rows: [s] } = await query(
    `SELECT s.id, s.data_list_set, s.default_dataset_id, p.org_id FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = $1`, [sessionId]);
  if (!s) return null;
  if (!s.data_list_set) {
    if (!s.default_dataset_id) return [];
    const { rows: [d] } = await query('SELECT id, name, (SELECT COUNT(*)::int FROM dataset_rows r WHERE r.dataset_id = d.id) AS row_count FROM datasets d WHERE d.id = $1 AND d.org_id = $2', [s.default_dataset_id, s.org_id]);
    return d ? [{ datasetId: d.id, datasetName: d.name, rowCount: d.row_count, rowIds: null, environmentIds: null, fromCode: true }] : [];
  }
  const { rows } = await query(
    `SELECT sd.dataset_id, d.name, sd.row_ids, sd.environment_ids,
            (SELECT COUNT(*)::int FROM dataset_rows r WHERE r.dataset_id = d.id) AS row_count
       FROM session_data sd JOIN datasets d ON d.id = sd.dataset_id AND d.org_id = $2
      WHERE sd.session_id = $1 ORDER BY sd.position`, [sessionId, s.org_id]);
  return rows.map(r => ({ datasetId: r.dataset_id, datasetName: r.name, rowCount: r.row_count, rowIds: r.row_ids, environmentIds: r.environment_ids }));
}

/** Replace the list. entries: [{ datasetId, rowIds: null | [id], environmentIds: null | [id] }]. */
export async function saveList(orgId, sessionId, entries) {
  if (!Array.isArray(entries)) throw bad('entries must be a list');
  if (entries.length > MAX_ENTRIES) throw bad(`A test holds up to ${MAX_ENTRIES} datasets`);
  const clean = [];
  for (const e of entries) clean.push(await cleanEntry(orgId, e));
  // One save after another: two at once would each clear the old list and then both add theirs.
  await withTransaction(async (client) => {
  await client.query('SELECT id FROM sessions WHERE id = $1 FOR UPDATE', [sessionId]);
  await client.query('DELETE FROM session_data WHERE session_id = $1', [sessionId]);
  for (const [i, e] of clean.entries()) {
    await client.query('INSERT INTO session_data (session_id, dataset_id, row_ids, environment_ids, position) VALUES ($1, $2, $3, $4, $5)',
      [sessionId, e.datasetId, e.rowIds && JSON.stringify(e.rowIds), e.environmentIds && JSON.stringify(e.environmentIds), i]);
  }
  await client.query('UPDATE sessions SET data_list_set = true WHERE id = $1', [sessionId]);
  });
  return listFor(sessionId);
}

/** One dataset with its rows and environments, checked against the organization: { datasetId, rowIds, environmentIds }. */
export async function cleanEntry(orgId, e) {
    if (!e || !UUID.test(String(e.datasetId))) throw bad('Each entry names a dataset (datasetId)');
    const { rows: [d] } = await query('SELECT id FROM datasets WHERE id = $1 AND org_id = $2', [e.datasetId, orgId]);
    if (!d) throw bad('There is no dataset with that id', 'DATASET_NOT_FOUND', 404);
    let rowIds = null;
    if (e.rowIds != null) {
      if (!Array.isArray(e.rowIds) || !e.rowIds.length || e.rowIds.some(id => !UUID.test(String(id)))) throw bad('rowIds is null (every row) or a list of row ids');
      const { rows } = await query('SELECT id FROM dataset_rows WHERE dataset_id = $1 AND id = ANY($2::uuid[])', [d.id, e.rowIds]);
      if (rows.length !== new Set(e.rowIds.map(String)).size) throw bad('One of the chosen rows is not a row of this dataset', 'ROW_NOT_IN_DATASET');
      rowIds = [...new Set(e.rowIds.map(String))];
    }
    let environmentIds = null;
    if (e.environmentIds != null) {
      if (!Array.isArray(e.environmentIds) || !e.environmentIds.length || e.environmentIds.some(id => !UUID.test(String(id)))) throw bad('environmentIds is null (every environment) or a list of environment ids');
      const { rows } = await query('SELECT id FROM environments WHERE org_id = $1 AND id = ANY($2::uuid[])', [orgId, e.environmentIds]);
      if (rows.length !== new Set(e.environmentIds.map(String)).size) throw bad('There is no environment with that id', 'ENVIRONMENT_NOT_FOUND', 404);
      environmentIds = [...new Set(e.environmentIds.map(String))];
    }
    return { datasetId: d.id, rowIds, environmentIds };
}

/** The rows of one dataset entry (a copy's, in a batch plan), chosen rows only; deleted rows passed by. */
export async function entryRows(e) {
  const { rows } = await query('SELECT id, identifier FROM dataset_rows WHERE dataset_id = $1 ORDER BY identifier', [e.datasetId]);
  return e.rowIds ? rows.filter(r => e.rowIds.includes(r.id)) : rows;
}

/**
 * The rows a run of the test in this environment runs with: [{ datasetId, datasetName, row: { id, identifier } }],
 * in the list's order; [] = it runs once, as written. A row deleted since it was chosen is passed by, but when
 * none of the chosen is left the run is refused: it would go once with other values, and nobody would know.
 * `environmentId` null = a run with no environment: only the datasets for every environment.
 */
export async function rowsFor(sessionId, environmentId, { goneIsFine = false } = {}) {
  const list = await listFor(sessionId);
  if (!list) return [];
  const out = [];
  for (const e of list) {
    if (e.environmentIds && !(environmentId && e.environmentIds.includes(String(environmentId)))) continue;
    const { rows } = await query('SELECT id, identifier FROM dataset_rows WHERE dataset_id = $1 ORDER BY identifier', [e.datasetId]);
    const picked = e.rowIds ? rows.filter(r => e.rowIds.includes(r.id)) : rows;
    if (e.rowIds && !picked.length && !goneIsFine) throw bad(`The rows of “${e.datasetName}” chosen for this test were deleted. Choose others under Data on the test's page.`, 'DATA_GONE', 409);
    for (const row of picked) out.push({ datasetId: e.datasetId, datasetName: e.datasetName, row });
  }
  return out;
}

/** The rows of ONE run: those of the test's list, or only `datasets` / `rows` of it. A row named may also be of
 * a dataset the list does not have (one its helper is made for: `offeredFor`); of a dataset it does have, only
 * a row the list gives this environment. One that is neither refuses the run: left out, the run would test
 * less than was asked, or go once without data, and nobody would know. */
export async function rowsForRun(sessionId, environmentId, { datasets = null, rows = null } = {}) {
  const own = (await rowsFor(sessionId, environmentId, { goneIsFine: !!rows })).filter(x => !datasets || datasets.includes(x.datasetId));
  if (!rows) return own;
  const ids = [...new Set(rows.map(r => String(r).toLowerCase()))];
  if (!ids.length) throw bad('Choose at least one row, or run the test without its datasets.', 'ROW_NOT_IN_LIST');
  const picked = own.filter(x => ids.includes(x.row.id)), left = ids.filter(id => !picked.some(x => x.row.id === id));
  if (left.length && left.every(id => UUID.test(id))) {
    const listed = ((await listFor(sessionId)) || []).map(e => e.datasetId);
    const { rows: more } = await query(
      `SELECT r.id, r.identifier, d.id AS dataset_id, d.name FROM dataset_rows r JOIN datasets d ON d.id = r.dataset_id
        WHERE r.id = ANY($1::uuid[]) AND NOT (d.id = ANY($3::uuid[]))
          AND d.org_id = (SELECT p.org_id FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = $2)
        ORDER BY d.name, r.identifier`, [left, sessionId, listed]);
    for (const m of more) if (!datasets || datasets.includes(m.dataset_id)) picked.push({ datasetId: m.dataset_id, datasetName: m.name, row: { id: m.id, identifier: m.identifier } });
  }
  if (picked.length !== ids.length) throw bad('A row chosen for this run was deleted, or is not for this environment. Open Run again and choose the rows.', 'ROW_NOT_IN_LIST');
  return picked;
}

/** Of these datasets, the ones a step the run does names a column of (steps turned off are left out). → [datasetId] */
export async function datasetsUsed(actions, datasetIds) {
  if (!datasetIds.length) return [];
  const named = new Set(referencedNames(stepsThatRun(actions)));
  const { rows } = await query('SELECT id, columns FROM datasets WHERE id = ANY($1::uuid[])', [[...new Set(datasetIds)]]);
  return rows.filter(d => columnsOf(d).some(c => named.has(c.name))).map(d => d.id);
}

/** What a run in the person's own browser does with the rows of the test's data: one browser window runs one
 * test at a time. One row → the run has that row's values, as on a computer. Several → once and without them
 * when no step that runs uses the data; otherwise the run is refused, with what to do. → { row } | { refused } */
export async function rowForBrowser(dataRows, actions) {
  if (dataRows.length <= 1) return { row: dataRows[0]?.row || null };
  if (!(await datasetsUsed(actions, dataRows.map(x => x.datasetId))).length) return { row: null };
  return { row: null, refused: `This test runs once for each of its ${dataRows.length} rows of data, and this browser runs one test at a time. Choose a single row under Data on the test's page, or run it on a computer with the desktop app or in the cloud.` };
}

/** Datasets that fit the test and are not in its list: those of the helpers it uses, then those with a column
 * its steps (the helpers' included) name. Only offered, never used by themselves: a dataset on a helper's
 * page is for running the helper alone, and the tests that use it would otherwise all run many times.
 * `unused`: per dataset, the columns no step names. Choosing a row changes nothing there: the step types what
 * was recorded, for every row, and the run may pass (owner 2026-12-16: "i dont see respective value being picked").
 * `inUse`: the datasets of its own list that a step the run does names a column of.
 * → { names: [{ name, helper }], offered: [entry + { helper }], unused: { datasetId: [column] }, inUse: [datasetId] } */
export async function offeredFor(sessionId) {
  const none = { names: [], offered: [], unused: {}, inUse: [] };
  let made;
  try { made = await actionsForRun(sessionId); } catch { return none; }
  const from = new Map(made.actions.filter(a => a.from_test).map(a => [Number(a.sequence), a.from_test.title || null]));
  const names = unresolvedVariables(made.actions, {}).map(u => ({ name: u.name, helper: from.get(u.steps[0]) || null }));
  const used = new Set(referencedNames(made.actions));
  const own = new Set(((await listFor(sessionId)) || []).map(e => e.datasetId));
  const offered = [];
  const add = (e) => { if (!own.has(e.datasetId) && !offered.some(o => o.datasetId === e.datasetId)) offered.push(e); };
  const { rows: helpers } = made.includedSessionIds.length ? await query('SELECT id, title FROM sessions WHERE id = ANY($1::uuid[])', [made.includedSessionIds]) : { rows: [] };
  // A helper whose step is turned off is left out of the run: its data is not asked for.
  const idsOf = (list) => new Set(list.map(a => a.from_test?.id).filter(Boolean).map(String));
  const inRun = idsOf(made.actions), live = idsOf(stepsThatRun(made.actions));
  for (const h of helpers) if (live.has(String(h.id)) || !inRun.has(String(h.id))) for (const e of (await listFor(h.id)) || []) add({ ...e, helper: h.title });
  const { rows: all } = await query(
    `SELECT d.id, d.name, d.columns, (SELECT COUNT(*)::int FROM dataset_rows r WHERE r.dataset_id = d.id) AS row_count
       FROM datasets d WHERE d.org_id = (SELECT p.org_id FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = $1) ORDER BY lower(d.name)`, [sessionId]);
  for (const d of all) if (d.row_count > 0 && columnsOf(d).some(c => names.some(n => n.name === c.name))) add({ datasetId: d.id, datasetName: d.name, rowCount: d.row_count, rowIds: null, environmentIds: null, helper: null });
  const shown = offered.slice(0, MAX_ENTRIES);
  const unused = {};
  for (const d of all) if (own.has(d.id) || shown.some(o => o.datasetId === d.id)) unused[d.id] = columnsOf(d).map(c => c.name).filter(n => n !== 'IDENTIFIER' && !used.has(n));
  return { names, offered: shown, unused, inUse: await datasetsUsed(made.actions, [...own]) };
}

/** Whether a run of the test can make several runs (any dataset in its list): a group may only end with such a test. */
export async function hasData(sessionIds) {
  if (!sessionIds.length) return new Set();
  const { rows } = await query(
    `SELECT s.id FROM sessions s WHERE s.id = ANY($1::uuid[])
        AND ((s.data_list_set AND EXISTS (SELECT 1 FROM session_data sd WHERE sd.session_id = s.id))
          OR (NOT s.data_list_set AND s.default_dataset_id IS NOT NULL))`, [sessionIds]);
  return new Set(rows.map(r => r.id));
}
