import { query } from '../db/connection.js';
import { copySecrets } from './sessionSecrets.js';
import { ACTION_STEP_COLUMNS, buildActionsInsert } from './actionColumns.js';
import { encrypt, decrypt } from '../lib/crypto.js';
import { guessSecret, isValidKey, normalizeKey, isEnvironmentOnlyKey } from '../lib/variables.js';
import { keptFailWhen } from '../lib/failWhen.js';
import { retriesOf } from '../lib/runRetry.js';

const fail = (status, code, message, extra = {}) => Object.assign(new Error(message), { status, code, ...extra });

// ── Columns ─────────────────────────────────────────────────────────────────────────────
// A dataset has any columns; each column name is a variable name ({{NAME}} in a step).
// IDENTIFIER names the row and is always there. IDENTIFIER, USERNAME and PASSWORD live in
// their own table columns (rows from before custom columns keep working unchanged); every
// other column is a key of dataset_rows.extra_data: a string, or { enc } when the column
// is secret (encrypted like the password, never returned).
export const DEFAULT_COLUMNS = Object.freeze([
  { name: 'IDENTIFIER', secret: false }, { name: 'USERNAME', secret: false }, { name: 'PASSWORD', secret: true },
]);
export const MAX_COLUMNS = 50;

export function columnsOf(dataset) {
  const stored = dataset?.columns;
  if (!Array.isArray(stored) || stored.length === 0) return DEFAULT_COLUMNS.map(c => ({ ...c }));
  return stored.filter(c => c && typeof c.name === 'string').map(c => ({ name: c.name, secret: c.secret === true }));
}

// A column may never be one of the keys that decide where a run goes and how it gets there
// (request headers, the proxy, the address, the browser's language and timezone). Those
// belong to an environment, which only an owner or admin can change; a dataset can be
// edited by any member.
export function refuseReservedColumn(name) {
  if (!isEnvironmentOnlyKey(name)) return;
  throw fail(400, 'RESERVED_COLUMN', `${name} cannot be a dataset column. Request headers (HEADER_…), PROXY_URL, BASE_URL, BROWSER_LOCALE, BROWSER_TIMEZONE, BROWSER_LOCATION and BROWSER_ALLOW are settings of an environment: an owner or admin sets them on the Environments page.`);
}

function refuseInvalidColumn(name) {
  refuseReservedColumn(name);
  if (isValidKey(name)) return;
  const suggestion = normalizeKey(name);
  const ok = suggestion && isValidKey(suggestion);
  throw fail(400, 'INVALID_KEY', `"${name}" cannot be used as a column name. Use capital letters, digits and _ only, starting with a letter${ok ? ` (for example ${suggestion})` : ', for example LOGIN_EMAIL'}.`, { suggestion: ok ? suggestion : null });
}

// The column list a request asks for, checked against the current one. IDENTIFIER is kept
// first and readable, PASSWORD is always secret, USERNAME always readable (it is the
// built-in sign-in name; add another column for a secret), and a secret column never
// becomes readable again.
export function cleanColumns(input, current = DEFAULT_COLUMNS) {
  if (!Array.isArray(input)) throw fail(400, 'BAD_COLUMNS', 'columns must be a list of { name, secret }.');
  const wasSecret = new Set(current.filter(c => c.secret).map(c => c.name));
  const seen = new Set(['IDENTIFIER']);
  const out = [{ name: 'IDENTIFIER', secret: false }];
  for (const raw of input) {
    const name = typeof raw === 'string' ? raw : raw?.name;
    if (name === 'IDENTIFIER') continue;
    refuseInvalidColumn(String(name ?? ''));
    if (seen.has(name)) throw fail(400, 'DUPLICATE_COLUMN', `The column ${name} is listed twice.`);
    seen.add(name);
    let secret = typeof raw === 'object' && raw?.secret === true;
    if (name === 'PASSWORD') secret = true;
    if (name === 'USERNAME' && secret) throw fail(400, 'USERNAME_NOT_SECRET', 'USERNAME is the readable sign-in name of a row. Add another column for a secret value.');
    if (wasSecret.has(name) && !secret) throw fail(400, 'SECRET_IS_PERMANENT', `${name} is a secret column and cannot be made readable. Remove the column and add it again to start over.`);
    out.push({ name, secret });
  }
  if (out.length > MAX_COLUMNS) throw fail(400, 'TOO_MANY_COLUMNS', `A dataset can have at most ${MAX_COLUMNS} columns.`);
  return out;
}

// ── CSV ─────────────────────────────────────────────────────────────────────────────────
// Records of a CSV text as lists of strings, values exactly as written: quoted fields may
// hold the separator, line breaks and "" for a quote; nothing is trimmed. A text pasted
// from a spreadsheet (tabs) is read by tabs. Lines without any content are skipped.
export function parseCsv(text) {
  let src = String(text ?? '');
  if (src.charCodeAt(0) === 0xFEFF) src = src.slice(1);
  const firstLine = src.split(/\r\n|\n|\r/, 1)[0] || '';
  const sep = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';
  const records = [];
  let record = [], cell = '', quoted = false, cellWasQuoted = false;
  // The apostrophe our own export puts before a value that looks like a formula comes off.
  const endCell = () => { record.push(/^'[=+\-@\t\r]/.test(cell) ? cell.slice(1) : cell); cell = ''; cellWasQuoted = false; };
  // A line with nothing on it (not even a quoted empty value) is not a record.
  const endRecord = () => {
    if (record.length === 0 && cell === '' && !cellWasQuoted) return;
    endCell();
    records.push(record);
    record = [];
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += ch;
    } else if (ch === '"' && cell === '' && !cellWasQuoted) { quoted = true; cellWasQuoted = true; }
    else if (ch === sep) endCell();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      endRecord();
    } else cell += ch;
  }
  if (quoted) throw fail(400, 'CSV_UNCLOSED_QUOTE', 'The CSV has a quote that is never closed.');
  endRecord();
  return records;
}

const HEADER_ALIASES = { ID: 'IDENTIFIER', EMAIL: 'USERNAME', MEMBERID: 'USERNAME', MEMBER_ID: 'USERNAME' };

// Is the first record a line of column names? Yes when a cell is "identifier" / "id" (any
// case) or the exact name of one of the dataset's other columns.
export function looksLikeHeader(record, columns) {
  const names = new Set(columns.map(c => c.name));
  return record.some(cell => {
    const k = normalizeKey(cell);
    return k === 'IDENTIFIER' || k === 'ID' || (names.has(k) && String(cell).trim().toUpperCase() === k);
  });
}

// CSV text → rows for this dataset. With a header line each cell goes to the column of
// that name (names are made valid: "card number" → CARD_NUMBER) and names the dataset does
// not have yet are returned in `newColumns`; without one, cells go to the dataset's columns
// in order. `hasHeader` undefined = decide from the first line. Rows without an identifier
// are counted in `skipped`, never silently dropped.
export function csvToRows(text, columns, { hasHeader = undefined } = {}) {
  const records = parseCsv(text);
  if (records.length === 0) return { rows: [], newColumns: [], skipped: 0, header: null };
  const withHeader = typeof hasHeader === 'boolean' ? hasHeader : looksLikeHeader(records[0], columns);
  let names = columns.map(c => c.name);
  let newColumns = [];
  let header = null;
  if (withHeader) {
    const have = new Set(names);
    header = records[0].map((cell, i) => {
      let k = normalizeKey(cell);
      if (!k) throw fail(400, 'CSV_HEADER_EMPTY', `Column ${i + 1} of the first line has no name.`);
      if (!have.has(k) && HEADER_ALIASES[k]) k = HEADER_ALIASES[k];
      if (!isValidKey(k)) refuseInvalidColumn(String(cell));
      refuseReservedColumn(k);   // "Proxy URL" → PROXY_URL is refused like the exact name
      return k;
    });
    const dup = header.find((k, i) => header.indexOf(k) !== i);
    if (dup) throw fail(400, 'DUPLICATE_COLUMN', `The first line names the column ${dup} twice.`);
    if (!header.includes('IDENTIFIER')) throw fail(400, 'CSV_NO_IDENTIFIER', 'The first line must name an IDENTIFIER column (the name of each row).');
    newColumns = header.filter(k => !have.has(k)).map(k => ({ name: k, secret: guessSecret(k) }));
    names = header;
  }
  const rows = [];
  let skipped = 0;
  records.slice(withHeader ? 1 : 0).forEach((record, i) => {
    const line = i + (withHeader ? 2 : 1);
    if (record.length > names.length) {
      throw fail(400, 'CSV_TOO_MANY_VALUES', `Row ${line} has ${record.length} values but there are ${names.length} columns (${names.join(', ')}). ${withHeader ? 'Put a value that contains a comma in double quotes.' : 'Start with a line naming the columns, or put a value that contains a comma in double quotes.'}`);
    }
    const values = {};
    record.forEach((cell, c) => { values[names[c]] = cell; });
    const identifier = values.IDENTIFIER ?? '';
    delete values.IDENTIFIER;
    if (identifier === '') { skipped += 1; return; }
    rows.push({ identifier, values });
  });
  return { rows, newColumns, skipped, header };
}

// ── Datasets ────────────────────────────────────────────────────────────────────────────

// What runs with a dataset or a row, for the question asked before deleting it: tests (their Data list,
// else the default dataset from code, and tests copied from a row) and batch plans (a copy's data or a
// test's own row, in any environment tab; the plan is named once).
const planNames = (org, paths, id) => `(SELECT COALESCE(json_agg(DISTINCT m.name), '[]'::json) FROM saved_batches b JOIN saved_batches m ON m.id = COALESCE(b.parent_id, b.id)
   WHERE b.org_id = ${org} AND (${['b.group_copies', 'b.test_copies', 'b.group_rows'].flatMap(c => paths.map(p => `jsonb_path_exists(${c}, '${p}', jsonb_build_object('id', ${id}::text))`)).join(' OR ')}))`;

const DATASET_COLUMNS = `d.id, d.name, d.created_at, d.columns,
  (SELECT COUNT(*) FROM dataset_rows WHERE dataset_id = d.id)::integer AS row_count,
  (SELECT COUNT(*) FROM sessions s WHERE EXISTS (SELECT 1 FROM session_data x WHERE x.session_id = s.id AND x.dataset_id = d.id)
     OR (NOT s.data_list_set AND s.default_dataset_id = d.id)
     OR EXISTS (SELECT 1 FROM dataset_rows r WHERE r.id = s.dataset_row_id AND r.dataset_id = d.id))::integer AS test_count,
  ${planNames('d.org_id', ['$.**.datasetId ? (@ == $id)'], 'd.id')} AS plan_names,
  (SELECT COUNT(*) FROM runs ru JOIN dataset_rows r ON r.id = ru.dataset_row_id WHERE r.dataset_id = d.id)::integer AS run_count`;
const presentDataset = (d) => (d ? { ...d, columns: columnsOf(d) } : null);

export async function getDatasets(orgId) {
  const { rows } = await query(
    `SELECT ${DATASET_COLUMNS} FROM datasets d WHERE d.org_id = COALESCE($1, default_org_id()) ORDER BY d.name`, [orgId ?? null]
  );
  return rows.map(presentDataset);
}

export async function getDataset(id) {
  const { rows } = await query(`SELECT ${DATASET_COLUMNS} FROM datasets d WHERE d.id = $1`, [id]);
  return presentDataset(rows[0]);
}

export async function createDataset(name, orgId, columns = undefined) {
  const cols = columns === undefined ? null : cleanColumns(columns);
  const { rows } = await query(
    `INSERT INTO datasets (name, org_id, columns) VALUES ($1, COALESCE($2, default_org_id()), $3)
     RETURNING id, name, created_at, columns`,
    [name, orgId ?? null, cols ? JSON.stringify(cols) : null]
  );
  return { ...presentDataset(rows[0]), row_count: 0, test_count: 0, run_count: 0, plan_names: [] };
}

export async function deleteDataset(id) {
  await query('DELETE FROM datasets WHERE id = $1', [id]);
}

// Replace the column list. A removed column's values are deleted from every row; a column
// newly marked secret has its stored values encrypted.
export async function setColumns(datasetId, input) {
  const dataset = await getDataset(datasetId);
  if (!dataset) throw fail(404, 'NOT_FOUND', 'Dataset not found');
  const current = dataset.columns;
  const next = cleanColumns(input, current);
  const nextNames = new Set(next.map(c => c.name));
  for (const col of current) {
    if (nextNames.has(col.name)) continue;
    if (col.name === 'USERNAME') await query('UPDATE dataset_rows SET username = NULL WHERE dataset_id = $1', [datasetId]);
    else if (col.name === 'PASSWORD') await query('UPDATE dataset_rows SET password_encrypted = NULL WHERE dataset_id = $1', [datasetId]);
    else await query(`UPDATE dataset_rows SET extra_data = COALESCE(extra_data, '{}'::jsonb) - $2::text WHERE dataset_id = $1`, [datasetId, col.name]);
  }
  const wasSecret = new Set(current.filter(c => c.secret).map(c => c.name));
  for (const col of next) {
    if (!col.secret || wasSecret.has(col.name) || col.name === 'PASSWORD') continue;
    const { rows } = await query(
      `SELECT id, extra_data->>($2::text) AS value FROM dataset_rows WHERE dataset_id = $1 AND jsonb_typeof(extra_data->($2::text)) = 'string'`, [datasetId, col.name]);
    for (const row of rows) {
      await query(`UPDATE dataset_rows SET extra_data = jsonb_set(extra_data, ARRAY[$2::text], $3::jsonb) WHERE id = $1`,
        [row.id, col.name, JSON.stringify({ enc: encrypt(row.value) })]);
    }
  }
  await query('UPDATE datasets SET columns = $2 WHERE id = $1', [datasetId, JSON.stringify(next)]);
  return next;
}

// ── Rows ────────────────────────────────────────────────────────────────────────────────

const ROW_COLUMNS = `dr.id, dr.identifier, dr.username, dr.password_encrypted, dr.extra_data, dr.created_at,
  (SELECT COUNT(*) FROM sessions s WHERE s.dataset_row_id = dr.id
     OR EXISTS (SELECT 1 FROM session_data x WHERE x.session_id = s.id AND x.row_ids ? dr.id::text))::integer AS test_count,
  ${planNames('(SELECT org_id FROM datasets WHERE id = dr.dataset_id)', ['$.**.rowId ? (@ == $id)', '$.**.rowIds[*] ? (@ == $id)'], 'dr.id')} AS plan_names,
  (SELECT COUNT(DISTINCT x.session_id) FROM session_data x WHERE x.dataset_id = dr.dataset_id AND x.row_ids IS NULL)::integer AS every_row_count,
  (SELECT COUNT(*) FROM runs WHERE dataset_row_id = dr.id)::integer AS run_count`;

const isEnc = (v) => v && typeof v === 'object' && typeof v.enc === 'string';

// A stored row as the API returns it: readable values by column name, and only the NAMES
// of the secret columns that hold a value. No ciphertext and no secret leaves here.
export function presentRow(row, columns) {
  const extra = row.extra_data && typeof row.extra_data === 'object' ? row.extra_data : {};
  const values = {};
  const secretSet = [];
  for (const col of columns) {
    if (col.name === 'IDENTIFIER') { values.IDENTIFIER = row.identifier; continue; }
    if (col.name === 'PASSWORD') { if (row.password_encrypted) secretSet.push('PASSWORD'); continue; }
    if (col.name === 'USERNAME') { values.USERNAME = row.username ?? ''; continue; }
    const v = extra[col.name];
    if (col.secret) { if (isEnc(v)) secretSet.push(col.name); }
    else values[col.name] = typeof v === 'string' ? v : '';
  }
  const plainExtra = Object.fromEntries(Object.entries(extra).filter(([, v]) => typeof v === 'string'));
  return {
    id: row.id, identifier: row.identifier, username: row.username ?? null, created_at: row.created_at,
    has_password: !!row.password_encrypted, values, secret_set: secretSet, extra_data: plainExtra,
    test_count: row.test_count ?? 0, run_count: row.run_count ?? 0, plan_names: row.plan_names ?? [], every_row_count: row.every_row_count ?? 0,
  };
}

export async function getDatasetRows(datasetId) {
  const dataset = await getDataset(datasetId);
  const { rows } = await query(`SELECT ${ROW_COLUMNS} FROM dataset_rows dr WHERE dr.dataset_id = $1 ORDER BY dr.identifier`, [datasetId]);
  const columns = columnsOf(dataset);
  return rows.map(r => presentRow(r, columns));
}

// What a write does to a stored row. `values` holds only the columns the caller names:
// a column left out keeps its value; '' clears a readable column and KEEPS a secret one (a
// blank secret field means "unchanged", it is never shown); null clears either.
// Values are stored exactly as given: never trimmed.
export function applyRowValues(stored, values, columns, { encryptFn = encrypt } = {}) {
  const byName = new Map(columns.map(c => [c.name, c]));
  const next = {
    username: stored?.username ?? null,
    password_encrypted: stored?.password_encrypted ?? null,
    extra_data: { ...(stored?.extra_data && typeof stored.extra_data === 'object' ? stored.extra_data : {}) },
  };
  for (const [name, raw] of Object.entries(values || {})) {
    if (name === 'IDENTIFIER' || raw === undefined) continue;
    refuseReservedColumn(name);
    const col = byName.get(name);
    if (!col) throw fail(400, 'UNKNOWN_COLUMN', `This dataset has no column named ${name}. Add the column first.`);
    const value = raw === null ? null : String(raw);
    if (col.secret && value === '') continue;
    if (name === 'USERNAME') next.username = value === '' ? null : value;
    else if (name === 'PASSWORD') next.password_encrypted = value === null ? null : encryptFn(value);
    else if (value === null || value === '') delete next.extra_data[name];
    else next.extra_data[name] = col.secret ? { enc: encryptFn(value) } : value;
  }
  return next;
}

function inputValues({ values, username, password }) {
  const out = { ...(values && typeof values === 'object' && !Array.isArray(values) ? values : {}) };
  if (username !== undefined && out.USERNAME === undefined) out.USERNAME = username ?? '';
  if (password !== undefined && out.PASSWORD === undefined) out.PASSWORD = password ?? '';
  return out;
}

function cleanIdentifier(identifier) {
  const id = identifier == null ? '' : String(identifier);
  if (id === '') throw fail(400, 'IDENTIFIER_REQUIRED', 'A row needs an identifier.');
  if (id.length > 200) throw fail(400, 'IDENTIFIER_TOO_LONG', 'An identifier can be at most 200 characters.');
  return id;
}

async function readRow(where, params) {
  const { rows } = await query(`SELECT ${ROW_COLUMNS} FROM dataset_rows dr WHERE ${where}`, params);
  return rows[0] || null;
}

// Add a row, or change the row that already has this identifier (the named columns only).
// Accepts { identifier, values: { NAME: value } } and the older { identifier, username, password }.
export async function upsertDatasetRow(datasetId, input, columns = null) {
  const cols = columns || columnsOf(await getDataset(datasetId));
  const identifier = cleanIdentifier(input.identifier ?? input.values?.IDENTIFIER);
  const stored = await readRow('dr.dataset_id = $1 AND dr.identifier = $2', [datasetId, identifier]);
  const next = applyRowValues(stored, inputValues(input), cols);
  await query(
    `INSERT INTO dataset_rows (dataset_id, identifier, username, password_encrypted, extra_data)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     ON CONFLICT (dataset_id, identifier) DO UPDATE
       SET username = EXCLUDED.username, password_encrypted = EXCLUDED.password_encrypted, extra_data = EXCLUDED.extra_data`,
    [datasetId, identifier, next.username, next.password_encrypted, JSON.stringify(next.extra_data)]
  );
  return presentRow(await readRow('dr.dataset_id = $1 AND dr.identifier = $2', [datasetId, identifier]), cols);
}

// Edit one row: its identifier and/or any of its values.
export async function updateDatasetRow(datasetId, rowId, input) {
  const cols = columnsOf(await getDataset(datasetId));
  const stored = await readRow('dr.id = $1 AND dr.dataset_id = $2', [rowId, datasetId]);
  if (!stored) throw fail(404, 'NOT_FOUND', 'Row not found');
  const asked = input.identifier ?? input.values?.IDENTIFIER;
  const identifier = asked === undefined ? stored.identifier : cleanIdentifier(asked);
  const next = applyRowValues(stored, inputValues(input), cols);
  try {
    await query(
      `UPDATE dataset_rows SET identifier = $3, username = $4, password_encrypted = $5, extra_data = $6::jsonb WHERE id = $1 AND dataset_id = $2`,
      [rowId, datasetId, identifier, next.username, next.password_encrypted, JSON.stringify(next.extra_data)]
    );
  } catch (err) {
    if (err.code === '23505') throw fail(409, 'ROW_EXISTS', `Another row of this dataset is already called "${identifier}".`);
    throw err;
  }
  return presentRow(await readRow('dr.id = $1', [rowId]), cols);
}

// Rows from the older API shape: [{ identifier, username, password }] or with `values`.
export async function bulkUpsertRows(datasetId, rows) {
  const cols = columnsOf(await getDataset(datasetId));
  const results = [];
  for (const row of rows) results.push(await upsertDatasetRow(datasetId, row, cols));
  return results;
}

// CSV import: columns named in the first line that the dataset does not have are added
// (secret when the name looks like one), then every row is added or updated by identifier.
export async function importCsv(datasetId, csv, { hasHeader = undefined } = {}) {
  const dataset = await getDataset(datasetId);
  if (!dataset) throw fail(404, 'NOT_FOUND', 'Dataset not found');
  let columns = dataset.columns;
  const parsed = csvToRows(csv, columns, { hasHeader });
  if (parsed.rows.length === 0) throw fail(400, 'NO_ROWS', parsed.skipped ? `No rows to import: ${parsed.skipped} ${parsed.skipped === 1 ? 'row has' : 'rows have'} no identifier.` : 'No rows to import.');
  if (parsed.newColumns.length) columns = await setColumns(datasetId, [...columns, ...parsed.newColumns]);
  // A later line with the name of an earlier one changes that row: rows are counted, not lines.
  const byId = new Map();
  for (const row of parsed.rows) { const saved = await upsertDatasetRow(datasetId, row, columns); byId.set(saved.id, saved); }
  return { rows: [...byId.values()], repeated: parsed.rows.length - byId.size, skipped: parsed.skipped, addedColumns: parsed.newColumns, columns };
}

export async function deleteDatasetRow(rowId, datasetId = null) {
  // The row must be one of the dataset the route named (whose ownership the scope guard
  // checked): a row id alone would delete any organization's row.
  if (datasetId) await query('DELETE FROM dataset_rows WHERE id = $1 AND dataset_id = $2', [rowId, datasetId]);
  else await query('DELETE FROM dataset_rows WHERE id = $1', [rowId]);
}

// The variables a stored row gives a run, secrets decrypted. A column without a value is
// LEFT OUT (never ''): an empty PASSWORD used to replace the environment's and the recorded
// password with nothing.
export function rowVariables(row, { decryptFn = decrypt } = {}) {
  if (!row) return {};
  const out = {};
  // A stored value under a routing or transport key (written before the rule, or straight
  // into the database) is never handed to a run.
  const put = (name, value) => { if (!isEnvironmentOnlyKey(name) && value !== null && value !== undefined && value !== '') out[name] = String(value); };
  const extra = row.extra_data && typeof row.extra_data === 'object' ? row.extra_data : {};
  for (const [name, v] of Object.entries(extra)) {
    if (typeof v === 'string') put(name, v);
    else if (isEnc(v)) put(name, decryptFn(v.enc));
  }
  put('IDENTIFIER', row.identifier);
  put('USERNAME', row.username);
  if (row.password_encrypted) put('PASSWORD', decryptFn(row.password_encrypted));
  return out;
}

// Names of the row's values that are private (a secret column, or the built-in PASSWORD):
// a browser run that would carry one is for owners and admins (lib/browserRunSecrets.js).
export function rowSecretNames(row) {
  if (!row) return [];
  const out = [];
  const extra = row.extra_data && typeof row.extra_data === 'object' ? row.extra_data : {};
  for (const [name, v] of Object.entries(extra)) if (isEnc(v) && !isEnvironmentOnlyKey(name)) out.push(name);
  if (row.password_encrypted) out.push('PASSWORD');
  return out;
}

export async function datasetRowSecretNames(datasetRowId) {
  const { rows } = await query('SELECT password_encrypted, extra_data FROM dataset_rows WHERE id = $1', [datasetRowId]);
  return rowSecretNames(rows[0]);
}

export async function resolveDatasetRowVariables(datasetRowId) {
  const { rows } = await query(
    'SELECT identifier, username, password_encrypted, extra_data FROM dataset_rows WHERE id = $1',
    [datasetRowId]
  );
  return rowVariables(rows[0]);
}

// The rows a "run once per row" asks for: all of the dataset's, or the named ones (every
// named row must be one of this dataset's).
export async function rowsForRun(datasetId, rowIds = null) {
  const { rows } = await query('SELECT id, identifier FROM dataset_rows WHERE dataset_id = $1 ORDER BY identifier', [datasetId]);
  if (!Array.isArray(rowIds) || rowIds.length === 0) return rows;
  const byId = new Map(rows.map(r => [r.id, r]));
  const picked = [];
  for (const id of rowIds) {
    const row = byId.get(String(id));
    if (!row) throw fail(400, 'ROW_NOT_IN_DATASET', 'One of the chosen rows is not a row of this dataset.');
    if (!picked.includes(row)) picked.push(row);
  }
  return picked;
}

// ── Separate copies ─────────────────────────────────────────────────────────────────────
// "Make a separate copy of this test for each row": one new test per row, each bound to its
// row (sessions.dataset_row_id). The copies are independent of the original from then on;
// to run ONE test against every row use datasetRunService.runDataset instead.
// The copies keep the recorded addresses: an environment's BASE_URL moves them when a run
// starts (lib/variables.js rewriteBaseUrl), like for any other test.
//
// A copy remembers the test it was made from (sessions.meta.copiedFrom), so making copies a
// second time is noticed: `existingCopies` counts them and the generators refuse with 409
// COPIES_EXIST (carrying the number) unless the caller says `allowDuplicates`. Copies made
// before that field are recognised by the name they were given and the row they are tied to.
export async function existingCopies(templateSessionId, datasetIds) {
  const ids = (Array.isArray(datasetIds) ? datasetIds : [datasetIds]).filter(Boolean);
  if (!templateSessionId || ids.length === 0) return 0;
  const { rows } = await query(
    `SELECT COUNT(*)::int AS n
       FROM sessions c
       JOIN dataset_rows r ON r.id = c.dataset_row_id
       JOIN sessions t ON t.id = $1
      WHERE r.dataset_id = ANY($2::uuid[]) AND c.id <> t.id
        AND (c.meta->>'copiedFrom' = t.id::text OR (c.meta->>'copiedFrom' IS NULL AND c.title = t.title || ' — ' || r.identifier))`,
    [templateSessionId, ids]);
  return rows[0]?.n || 0;
}

export function copiesExistError(existing) {
  return fail(409, 'COPIES_EXIST', `${existing} ${existing === 1 ? 'copy of this test already exists' : 'copies of this test already exist'} for this dataset. Making more adds a second set beside ${existing === 1 ? 'it' : 'them'}.`, { existing });
}

export async function generateSessionsFromDataset(templateSessionId, datasetId, targetProjectId, environmentId, fieldMappings = {}, { allowDuplicates = false } = {}) {
  const { rows: [template] } = await query(
    'SELECT id, project_id, title, fail_when, retries FROM sessions WHERE id = $1',
    [templateSessionId]
  );
  if (!template) throw new Error('Template session not found');
  if (!allowDuplicates) {
    const existing = await existingCopies(templateSessionId, [datasetId]);
    if (existing > 0) throw copiesExistError(existing);
  }

  const projectId = targetProjectId || template.project_id;

  const { rows: actions } = await query(
    `SELECT id, sequence, captured_at, ${ACTION_STEP_COLUMNS.join(', ')}
     FROM actions WHERE session_id = $1 ORDER BY sequence`,
    [templateSessionId]
  );

  const { rows: datasetRows } = await query(
    'SELECT id, identifier FROM dataset_rows WHERE dataset_id = $1 ORDER BY identifier',
    [datasetId]
  );
  if (datasetRows.length === 0) throw new Error('Dataset has no rows');

  const created = [];
  for (const dr of datasetRows) {
    const { rows: [session] } = await query(
      // A copy keeps the test's "Fail a step when the page…" (lib/failWhen.js) and how many times a
      // failed run of it is tried again (lib/runRetry.js): a copy is as steady as the test it is made of.
      // …and the screen size it was recorded at, so each copy runs on the same screen.
      // …and what its design checks compare.
      `INSERT INTO sessions (project_id, title, status, dataset_row_id, default_environment_id, tags, meta, fail_when, retries, viewport, design_compare)
       VALUES ($1, $2, 'completed', $3, $4, '{}', $5::jsonb, $6::jsonb, $7, (SELECT viewport FROM sessions WHERE id = $8), (SELECT design_compare FROM sessions WHERE id = $8))
       RETURNING id, project_id, title, status, dataset_row_id, default_environment_id, created_at`,
      [projectId, `${template.title} — ${dr.identifier}`, dr.id, environmentId || null, JSON.stringify({ copiedFrom: template.id }), keptFailWhen(template.fail_when) ? JSON.stringify(keptFailWhen(template.fail_when)) : null, retriesOf(template.retries) || 0, templateSessionId]
    );
    await copySecrets(templateSessionId, session.id);

    if (actions.length > 0) {
      // All step columns via the shared list (warn_only and extra_headers used to be lost,
      // turning a warn-only step of the template into a hard failure in every generated session).
      const insert = buildActionsInsert(actions.map(a => ({ src: a, extra: {
        session_id: session.id, sequence: a.sequence, captured_at: a.captured_at,
        url: a.url,
        value: fieldMappings[a.id] ? `{{${fieldMappings[a.id]}}}` : a.value,
      } })), { returning: null });
      await query(insert.sql, insert.params);
    }
    created.push(session);
  }
  return created;
}

export async function generateSessionsFromMultipleDatasets(templateSessionId, datasetIds, targetProjectId, environmentId, fieldMappings = {}, { allowDuplicates = false } = {}) {
  // Asked once for all the datasets, before anything is made: never some of the copies.
  if (!allowDuplicates) {
    const existing = await existingCopies(templateSessionId, datasetIds);
    if (existing > 0) throw copiesExistError(existing);
  }
  const all = [];
  for (const datasetId of datasetIds) {
    const sessions = await generateSessionsFromDataset(templateSessionId, datasetId, targetProjectId, environmentId, fieldMappings, { allowDuplicates: true });
    all.push(...sessions);
  }
  return all;
}

// ── Download ────────────────────────────────────────────────────────────────────────────
// A dataset as CSV text: a line of column names, then one line per row, in the form the
// import reads back (a header line with IDENTIFIER). A SECRET column is exported EMPTY,
// whatever it holds: no secret value ever leaves through here (importing the file back
// keeps the stored secrets, because a blank secret cell means "unchanged"). Values are
// written exactly as stored, so a re-import gives the same rows.
// A value that begins with = + - @ (or a tab or carriage return) would be run as a formula
// by a spreadsheet that opens the file. It is written with a leading apostrophe, which a
// spreadsheet shows as text, and parseCsv takes that apostrophe off again, so a file that
// is downloaded and uploaded keeps its values.
const FORMULA_START = /^[=+\-@\t\r]/;
export const csvCell = (v) => {
  let t = v == null ? '' : String(v);
  if (FORMULA_START.test(t)) t = `'${t}`;
  return /[",\r\n\t]/.test(t) || t !== t.trim() ? `"${t.replace(/"/g, '""')}"` : t;
};

export function datasetToCsv(columns, rows) {
  const names = ['IDENTIFIER', ...columns.map(c => c.name).filter(n => n !== 'IDENTIFIER')];
  const secret = new Set(columns.filter(c => c.secret || c.name === 'PASSWORD').map(c => c.name));
  const lines = [names.map(csvCell).join(',')];
  for (const row of rows) {
    const extra = row.extra_data && typeof row.extra_data === 'object' ? row.extra_data : {};
    lines.push(names.map((name) => {
      if (name === 'IDENTIFIER') return csvCell(row.identifier);
      if (secret.has(name)) return '';
      if (name === 'USERNAME') return csvCell(row.username ?? '');
      return csvCell(typeof extra[name] === 'string' ? extra[name] : '');
    }).join(','));
  }
  return { csv: `${lines.join('\r\n')}\r\n`, secretColumns: names.filter(n => secret.has(n)) };
}

export async function exportCsv(datasetId) {
  const dataset = await getDataset(datasetId);
  if (!dataset) throw fail(404, 'NOT_FOUND', 'Dataset not found');
  const { rows } = await query('SELECT identifier, username, extra_data FROM dataset_rows WHERE dataset_id = $1 ORDER BY identifier', [datasetId]);
  return { name: dataset.name, rows: rows.length, ...datasetToCsv(columnsOf(dataset), rows) };
}
