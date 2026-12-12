// Saved batches (helpers and batch order, part 4, owner 2026-12-12): a name, an environment and the
// tests in lines. Each line runs one test after another, each starting from the one before it (its
// sign-in and remembered values: services/handoverService.js); when one fails, the rest of its line
// is skipped. Lines run side by side, on whatever computers or cloud runs are free.
import { query } from '../db/connection.js';

export const MAX_LINES = 50, MAX_PER_LINE = 20;
const bad = (message, code = 'INVALID', status = 400) => Object.assign(new Error(message), { status, code });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The lines as given, checked: tests of this organization, each once. */
async function cleanLines(orgId, raw) {
  if (!Array.isArray(raw)) throw bad('lines must be a list of lists of test ids');
  const lines = raw.map(l => (Array.isArray(l) ? l : [l]).map(String)).filter(l => l.length);
  if (lines.length > MAX_LINES) throw bad(`A saved batch holds up to ${MAX_LINES} lines`);
  if (lines.some(l => l.length > MAX_PER_LINE)) throw bad(`A line holds up to ${MAX_PER_LINE} tests`);
  const ids = lines.flat();
  if (ids.some(id => !UUID.test(id))) throw bad('Every test must be a test id');
  if (new Set(ids).size !== ids.length) throw bad('A test is in this batch twice: each test runs once in a saved batch', 'DUPLICATE_TEST');
  if (ids.length) {
    const { rows } = await query('SELECT s.id, s.title, s.default_dataset_id FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ANY($1::uuid[]) AND p.org_id = $2', [ids, orgId]);
    if (rows.length !== ids.length) throw bad('A test of this batch is not one of this workspace\'s tests', 'NOT_FOUND', 404);
    // A test that runs once for each row of its dataset makes several runs: nothing can start from all
    // of them, so it may only be the last of its line.
    const perRow = new Map(rows.filter(r => r.default_dataset_id).map(r => [r.id, r.title]));
    for (const l of lines) for (const id of l.slice(0, -1)) if (perRow.has(id)) throw bad(`“${perRow.get(id)}” runs once for each row of its dataset, so it can only be the last test of its line: nothing can start from several runs.`, 'PER_ROW_NOT_LAST');
  }
  return lines;
}
async function cleanEnvironment(orgId, environmentId) {
  if (environmentId == null || environmentId === '') return null;
  if (!UUID.test(String(environmentId))) throw bad('environmentId must be an environment id');
  const { rows } = await query('SELECT id FROM environments WHERE id = $1 AND org_id = $2', [environmentId, orgId]);
  if (!rows.length) throw bad('There is no environment with that id', 'ENVIRONMENT_NOT_FOUND', 404);
  return environmentId;
}
const cleanName = (name) => {
  const n = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : '';
  if (!n || n.length > 120) throw bad('Give the batch a name of 1 to 120 characters');
  return n;
};

const COLS = `b.id, b.name, b.environment_id, e.name AS environment_name, b.lines, b.created_at, b.updated_at,
  (SELECT r.id FROM run_batches r WHERE r.saved_batch_id = b.id ORDER BY r.created_at DESC LIMIT 1) AS last_batch_id,
  (SELECT r.status FROM run_batches r WHERE r.saved_batch_id = b.id ORDER BY r.created_at DESC LIMIT 1) AS last_status`;

/** With the tests' names and projects, for the page: lines of { id, title, project, helper }. */
async function withTests(rows) {
  const ids = [...new Set(rows.flatMap(r => (r.lines || []).flat()))];
  const { rows: tests } = ids.length ? await query('SELECT s.id, s.title, s.is_helper, p.name AS project FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ANY($1::uuid[])', [ids]) : { rows: [] };
  const by = new Map(tests.map(t => [t.id, t]));
  return rows.map(r => ({ ...r, tests: (r.lines || []).map(l => l.map(id => by.get(id) ? { id, title: by.get(id).title, project: by.get(id).project, helper: by.get(id).is_helper } : { id, title: null, gone: true })) }));
}

export async function list(orgId) {
  const { rows } = await query(`SELECT ${COLS} FROM saved_batches b LEFT JOIN environments e ON e.id = b.environment_id WHERE b.org_id = $1 ORDER BY lower(b.name)`, [orgId]);
  return withTests(rows);
}
export async function get(orgId, id) {
  if (!UUID.test(String(id))) return null;
  const { rows } = await query(`SELECT ${COLS} FROM saved_batches b LEFT JOIN environments e ON e.id = b.environment_id WHERE b.org_id = $1 AND b.id = $2`, [orgId, id]);
  return rows[0] ? (await withTests(rows))[0] : null;
}
/** By id or by name (any case): how CI and the command line name one. */
export async function find(orgId, idOrName) {
  const key = String(idOrName || '').trim();
  if (!key) return null;
  if (UUID.test(key)) return get(orgId, key);
  const { rows } = await query('SELECT id FROM saved_batches WHERE org_id = $1 AND lower(name) = lower($2)', [orgId, key]);
  return rows[0] ? get(orgId, rows[0].id) : null;
}
export async function create(orgId, { name, environmentId, lines }, userId = null) {
  const n = cleanName(name), env = await cleanEnvironment(orgId, environmentId), l = await cleanLines(orgId, lines ?? []);
  try {
    const { rows: [b] } = await query('INSERT INTO saved_batches (org_id, name, environment_id, lines, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id', [orgId, n, env, JSON.stringify(l), userId]);
    return get(orgId, b.id);
  } catch (err) {
    if (err.code === '23505') throw bad('A saved batch with this name exists already', 'NAME_TAKEN', 409);
    throw err;
  }
}
export async function update(orgId, id, { name, environmentId, lines }) {
  const before = await get(orgId, id);
  if (!before) return null;
  const n = name === undefined ? before.name : cleanName(name);
  const env = environmentId === undefined ? before.environment_id : await cleanEnvironment(orgId, environmentId);
  const l = lines === undefined ? before.lines : await cleanLines(orgId, lines);
  try {
    await query('UPDATE saved_batches SET name = $3, environment_id = $4, lines = $5, updated_at = NOW() WHERE id = $1 AND org_id = $2', [id, orgId, n, env, JSON.stringify(l)]);
  } catch (err) {
    if (err.code === '23505') throw bad('A saved batch with this name exists already', 'NAME_TAKEN', 409);
    throw err;
  }
  return get(orgId, id);
}
export async function remove(orgId, id) {
  if (!UUID.test(String(id))) return false;
  const { rowCount } = await query('DELETE FROM saved_batches WHERE id = $1 AND org_id = $2', [id, orgId]);
  return rowCount > 0;
}
