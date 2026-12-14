// Data lists on tests (run plans, part 3; owner 2026-12-13/14): "different environments have
// different data, and sometimes the same environment runs with several datasets". A test's list
// holds datasets, each with the environments it is for (none named = every environment) and all
// its rows or the rows chosen. A run of the test in an environment runs once for each row of every
// dataset of the list that is for that environment; with none, it runs once, as written.
// A test whose list was never saved has its default dataset (from code) as its list, for every
// environment and every row: what it did before lists existed.
import { query } from '../db/connection.js';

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
  await query('DELETE FROM session_data WHERE session_id = $1', [sessionId]);
  for (const [i, e] of clean.entries()) {
    await query('INSERT INTO session_data (session_id, dataset_id, row_ids, environment_ids, position) VALUES ($1, $2, $3, $4, $5)',
      [sessionId, e.datasetId, e.rowIds && JSON.stringify(e.rowIds), e.environmentIds && JSON.stringify(e.environmentIds), i]);
  }
  await query('UPDATE sessions SET data_list_set = true WHERE id = $1', [sessionId]);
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

/** The rows of one dataset entry (a copy's, in a run plan), chosen rows only; deleted rows passed by. */
export async function entryRows(e) {
  const { rows } = await query('SELECT id, identifier FROM dataset_rows WHERE dataset_id = $1 ORDER BY identifier', [e.datasetId]);
  return e.rowIds ? rows.filter(r => e.rowIds.includes(r.id)) : rows;
}

/**
 * The rows a run of the test in this environment runs with: [{ datasetId, datasetName, row: { id, identifier } }],
 * in the list's order; [] = it runs once, as written. A row deleted since it was chosen is passed by.
 * `environmentId` null = a run with no environment: only the datasets for every environment.
 */
export async function rowsFor(sessionId, environmentId) {
  const list = await listFor(sessionId);
  if (!list) return [];
  const out = [];
  for (const e of list) {
    if (e.environmentIds && !(environmentId && e.environmentIds.includes(String(environmentId)))) continue;
    const { rows } = await query('SELECT id, identifier FROM dataset_rows WHERE dataset_id = $1 ORDER BY identifier', [e.datasetId]);
    const picked = e.rowIds ? rows.filter(r => e.rowIds.includes(r.id)) : rows;
    for (const row of picked) out.push({ datasetId: e.datasetId, datasetName: e.datasetName, row });
  }
  return out;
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
