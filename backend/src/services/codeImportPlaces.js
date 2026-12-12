// Where the values of tests brought over from code are kept, so that a person changes them in
// one place (services/codeImportService.js calls these inside its transaction):
//   - the file's settings (BASE_URL, USERNAME, …) in ONE environment of the import, the default
//     environment of its tests. Secrets are not put there: they stay on the tests, encrypted, as
//     entered (the rules of which test may have which secret are in codeImportService).
//   - the rows of a test the code runs once per row in a dataset of that test, its default
//     dataset: the test runs once per row wherever it runs.
// What a person changed here stays theirs: a value is written again only where it is still what
// the last upload wrote.
import { applyRowValues } from './datasetService.js';
import { SECRET_FIELD } from '../lib/codeImport/format.js';
import { isEnvironmentOnlyKey } from '../lib/variables.js';

const clip = (v, n) => { const t = String(v ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n).trim() : t; };

// A name of its own in the workspace, from `base`: "Shop", "Shop (from code)", "Shop (from code 2)", …
async function freeName(client, table, orgId, base) {
  const first = clip(base, 80) || 'Tests from code';
  for (let n = 0; n < 50; n++) {
    const name = n === 0 ? first : n === 1 ? `${first} (from code)` : `${first} (from code ${n})`;
    const { rows } = await client.query(`SELECT 1 FROM ${table} WHERE org_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1`, [orgId, name]);
    if (!rows.length) return name;
  }
  return `${first} (${Date.now()})`;
}

/** The environment of the import: the one it has, else a new one named after the project. → { id, name, created } */
export async function environmentOf(client, { orgId, importId, environmentId, projectName }) {
  if (environmentId) {
    const { rows: [env] } = await client.query('SELECT id, name FROM environments WHERE id = $1 AND org_id = $2', [environmentId, orgId]);
    if (env) return { ...env, created: false };
  }
  const name = await freeName(client, 'environments', orgId, projectName);
  const { rows: [env] } = await client.query('INSERT INTO environments (name, org_id) VALUES ($1, $2) RETURNING id, name', [name, orgId]);
  await client.query('UPDATE code_imports SET environment_id = $2 WHERE id = $1', [importId, env.id]);
  return { ...env, created: true };
}

/** The name the environment of a project's import has, or would get (nothing is written). */
export async function environmentName(q, { orgId, environmentId, projectName }) {
  if (environmentId) {
    const { rows: [env] } = await q('SELECT name FROM environments WHERE id = $1 AND org_id = $2', [environmentId, orgId]);
    if (env) return { name: env.name, existing: true };
  }
  return { name: await freeName({ query: q }, 'environments', orgId, projectName || 'Tests from code'), existing: false };
}

/**
 * The plain settings into the environment. `values`: name → the value the tests use now; `before`:
 * name → { used } of the last upload. A variable is added when it is not there, and changed when
 * it still holds what the last upload wrote; one a person changed, or made secret, stays.
 * Only an owner or admin changes an environment (routes/environments.js). For anybody else
 * (`mayManage` false) an upload only fills in, in an environment it has just made or the
 * import's own, names it does not have yet, never one that decides where or how a run goes
 * (BASE_URL, headers, …), and changes no value. (The steps have the address written in: a test
 * goes where it went, and an owner or admin may add BASE_URL to the environment.)
 * → { added: [names], changed: [names], kept: [names] }
 */
export async function putSettings(client, environmentId, values, before = {}, userId = null, { mayManage = false, created = false } = {}) {
  const out = { added: [], changed: [], kept: [] };
  for (const [key, value] of Object.entries(values)) {
    if (value == null) continue;
    const { rows: [have] } = await client.query('SELECT value_plain, is_secret FROM environment_variables WHERE environment_id = $1 AND key = $2', [environmentId, key]);
    if (!mayManage && (have ? have.is_secret || have.value_plain !== String(value) : isEnvironmentOnlyKey(key))) { out.kept.push(key); continue; }
    if (!have) {
      await client.query(`INSERT INTO environment_variables (environment_id, key, value_plain, is_secret, updated_at, updated_by) VALUES ($1, $2, $3, FALSE, NOW(), $4)`, [environmentId, key, String(value), userId]);
      out.added.push(key);
    } else if (!have.is_secret && have.value_plain !== String(value) && before[key]?.used != null && have.value_plain === String(before[key].used)) {
      await client.query('UPDATE environment_variables SET value_plain = $3, updated_at = NOW(), updated_by = $4 WHERE environment_id = $1 AND key = $2', [environmentId, key, String(value), userId]);
      out.changed.push(key);
    } else if (have.is_secret || have.value_plain !== String(value)) out.kept.push(key);
  }
  return out;
}

/** The names an environment has a value for. */
export async function environmentKeys(q, environmentId) {
  if (!environmentId) return new Set();
  const { rows } = await q('SELECT key FROM environment_variables WHERE environment_id = $1', [environmentId]);
  return new Set(rows.map(r => r.key));
}

// A column of a dataset from code: secret where its name says so (PASSWORD always is, USERNAME never).
const columnFor = (name) => ({ name, secret: name === 'PASSWORD' || (name !== 'USERNAME' && SECRET_FIELD.test(name)) });

/**
 * A test's rows into its dataset. `data`: { columns: [{ name }], rows: [{ label, values }] } (format.js
 * asDataTest); `datasetId`: the test's default dataset; `before`: the rows the last upload wrote
 * ([{ label, values }]). Rows the file has are written (a value a person changed since stays),
 * rows the last upload wrote that the file has no more are removed, rows a person added stay.
 * → { id, name, created, rows }
 */
export async function putRows(client, { orgId, datasetId, title, data, before = [] }) {
  let ds = null;
  if (datasetId) ({ rows: [ds] } = await client.query('SELECT id, name, columns FROM datasets WHERE id = $1 AND org_id = $2', [datasetId, orgId]));
  let created = false;
  if (!ds) {
    const name = await freeName(client, 'datasets', orgId, title);
    ({ rows: [ds] } = await client.query('INSERT INTO datasets (name, org_id, columns) VALUES ($1, $2, $3) RETURNING id, name, columns', [name, orgId, JSON.stringify([{ name: 'IDENTIFIER', secret: false }])]));
    created = true;
  }
  // The columns it has, and those of the code it does not have yet.
  const columns = (Array.isArray(ds.columns) && ds.columns.length ? ds.columns : [{ name: 'IDENTIFIER', secret: false }, { name: 'USERNAME', secret: false }, { name: 'PASSWORD', secret: true }]).map(c => ({ name: c.name, secret: c.secret === true }));
  for (const c of data.columns) if (!columns.some(x => x.name === c.name)) columns.push(columnFor(c.name));
  await client.query('UPDATE datasets SET columns = $2 WHERE id = $1', [ds.id, JSON.stringify(columns)]);
  const wrote = new Map(before.map(r => [r.label, r.values || {}]));
  for (const row of data.rows) {
    const { rows: [stored] } = await client.query('SELECT id, identifier, username, password_encrypted, extra_data FROM dataset_rows WHERE dataset_id = $1 AND identifier = $2', [ds.id, row.label]);
    const last = wrote.get(row.label);
    const values = {};
    for (const [name, value] of Object.entries(row.values)) {
      const col = columns.find(c => c.name === name);
      const now = !stored ? null : name === 'USERNAME' ? stored.username : col?.secret ? undefined : stored.extra_data?.[name];
      // A value a person changed since the last upload stays (a secret one cannot be read: the code's).
      if (stored && last && now !== undefined && String(now ?? '') !== String(last[name] ?? '') ) continue;
      values[name] = value;
    }
    const next = applyRowValues(stored, values, columns);
    await client.query(
      `INSERT INTO dataset_rows (dataset_id, identifier, username, password_encrypted, extra_data) VALUES ($1, $2, $3, $4, $5::jsonb)
       ON CONFLICT (dataset_id, identifier) DO UPDATE SET username = EXCLUDED.username, password_encrypted = EXCLUDED.password_encrypted, extra_data = EXCLUDED.extra_data`,
      [ds.id, row.label, next.username, next.password_encrypted, JSON.stringify(next.extra_data)]);
  }
  const here = new Set(data.rows.map(r => r.label));
  const gone = [...wrote.keys()].filter(l => !here.has(l));
  if (gone.length) await client.query('DELETE FROM dataset_rows WHERE dataset_id = $1 AND identifier = ANY($2::text[])', [ds.id, gone]);
  return { id: ds.id, name: ds.name, created, rows: data.rows.length };
}

/** What is kept on a test of the rows the upload wrote, to see later what a person changed: a value
 * of a secret column is not kept (it is compared by nobody: a secret value cannot be read back). */
export const rowsToKeep = (data) => data.rows.map(r => ({ label: r.label, values: Object.fromEntries(Object.entries(r.values).filter(([n]) => !columnFor(n).secret)) }));

/** The columns of the datasets of these tests: session id → Set of names. */
export async function datasetColumns(q, sessionIds) {
  if (!sessionIds.length) return new Map();
  const { rows } = await q('SELECT s.id, d.columns FROM sessions s JOIN datasets d ON d.id = s.default_dataset_id WHERE s.id = ANY($1::uuid[])', [sessionIds]);
  return new Map(rows.map(r => [r.id, new Set((Array.isArray(r.columns) ? r.columns : []).map(c => c?.name).filter(Boolean))]));
}
