// "Check the database" (`db-query` step). The test asks the application's own database a question and
// judges the answer: after "Place order" there is one row in `orders` and its status is
// `paid`. It can also keep a value for later steps, and, when the step says so, change
// data (make what the test needs, clean up after it). Added on the test page.
//
// Spec (JSON in action.value):
//   { connection: '{{DATABASE_URL}}',     postgres://user:pass@host:5432/db  |  mysql://…  (a secret variable of the environment)
//     query: "select status from orders where number = {{ORDER_NUMBER}}",
//     write: false,                       true: the query may change data
//     checks: [ { kind: 'rows', op: 'equals' | 'gte' | 'lte' | 'gt' | 'lt', value: 1 },
//               { kind: 'cell', column: 'status', row: 1, op: <a value comparison>, value: 'paid' } ],
//     remember: [ { name: 'USER_ID', column: 'id', row: 1 } ],
//     timeoutMs }
//
// Three things are decided here and not left to whoever writes a step:
//   - A {{NAME}} in the QUERY is never pasted into the SQL. It becomes a bound value ($1, ?),
//     so a remembered text with a quote in it is a value and cannot become SQL. (The
//     connection is a variable too, and is put in as text: it is an address, not SQL.)
//   - Unless the step says it changes data, the query runs in a READ ONLY transaction that
//     is rolled back: a check cannot change what it looks at, even by mistake.
//   - From the cloud the database must be on a public address, checked like every other
//     destination (egressGuard.js), and the connection goes to the address that was
//     checked, not to whatever the name says a moment later.
// What is reported is cut, and a column whose name says "credential" is shown as read only.
import dns from 'node:dns/promises';
import net from 'node:net';
import { emptiedReason, emptiedBy, emptiedNote, unmarked, compareValue, opWords, opShould, clipText, VALUE_OPS } from './valueCompare.js';
import { isBlockedAddress, egressGuardEnabled, EGRESS_BLOCK_HINT } from './egressGuard.js';
import { isSensitiveField, REDACTED_VALUE } from './bodyRedaction.js';

export const DB_TIMEOUT_MS = 15000;
export const DB_MAX_ROWS = 1000;         // judged and counted exactly up to here
export const DB_PREVIEW_ROWS = 5;
export const DB_PREVIEW_COLUMNS = 8;
const ROW_OPS = ['equals', 'gte', 'lte', 'gt', 'lt'];
const NAME = /^[A-Z][A-Z0-9_]*$/;
const PLACEHOLDER = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

export function parseDbSpec(value) {
  let spec = value;
  if (typeof value === 'string') {
    try { spec = JSON.parse(value); } catch { throw new Error('The settings of this database step cannot be read (its value is not valid JSON)'); }
  }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new Error('This database step does not say what to ask');
  const connection = String(spec.connection == null ? '' : spec.connection).trim();
  if (!connection) throw new Error('This database step has no connection: name the variable that holds the database\'s address, such as {{DATABASE_URL}}');
  const query = String(spec.query == null ? '' : spec.query).trim();
  if (!query) throw new Error('This database step has no query');
  const checks = Array.isArray(spec.checks) ? spec.checks : [];
  for (const c of checks) {
    if (c && c.kind === 'rows' && emptiedBy(c)) throw new Error(`This database step has a rule that cannot be judged: ${emptiedNote(emptiedBy(c))}`);
    const ok = c && ((c.kind === 'rows' && ROW_OPS.includes(c.op) && Number.isInteger(Number(c.value)) && Number(c.value) >= 0)
      || (c.kind === 'cell' && String(c.column == null ? '' : c.column).trim() !== '' && VALUE_OPS.includes(c.op)));
    if (!ok) throw new Error('This database step has a rule this version cannot check');
  }
  const timeout = Number(spec.timeoutMs);
  return {
    connection, query, write: spec.write === true, checks,
    remember: Array.isArray(spec.remember) ? spec.remember.filter(r => r && NAME.test(String(r.name || '')) && String(r.column == null ? '' : r.column).trim() !== '') : [],
    timeoutMs: Number.isFinite(timeout) && timeout >= 1000 && timeout <= 120000 ? timeout : DB_TIMEOUT_MS,
  };
}

// The query as the database is given it: every {{NAME}} a bound value, in order.
//   → { text, values } with $1… (`dollar`) or ? in the text. A name with no value throws.
export function bindQuery(query, variables, { dollar = true } = {}) {
  const values = [];
  const text = String(query).replace(PLACEHOLDER, (_m, name) => {
    if (!Object.prototype.hasOwnProperty.call(variables || {}, name)) throw new Error(`Variable {{${name}}} is not defined for this run`);
    values.push(String(variables[name] ?? ''));
    return dollar ? `$${values.length}` : '?';
  });
  return { text, values };
}

// The database's kind and where it is, from its address. The password is never in what
// this returns for showing (`shown`).
export function readConnection(connection) {
  let u;
  try { u = new URL(connection); } catch { throw new Error('The database\'s address is not one: it looks like postgres://user:password@host:5432/database or mysql://user:password@host:3306/database'); }
  const scheme = u.protocol.replace(/:$/, '').toLowerCase();
  const kind = scheme === 'postgres' || scheme === 'postgresql' ? 'postgres' : scheme === 'mysql' || scheme === 'mariadb' ? 'mysql' : null;
  if (!kind) throw new Error(`A database of the kind “${scheme}” cannot be asked yet: Postgres and MySQL (also MariaDB) can`);
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!host) throw new Error('The database\'s address names no host');
  // A user is always named in the address itself. A driver left without one would look
  // for one in the environment of the process that runs it, which on a cloud runner is
  // OURS: nothing of that environment may ever go to a database a step names.
  if (!u.username) throw new Error('The database\'s address names no user: it looks like postgres://user:password@host:5432/database');
  const mode = (u.searchParams.get('sslmode') || u.searchParams.get('ssl') || '').toLowerCase();
  return {
    kind, host, port: Number(u.port) || (kind === 'postgres' ? 5432 : 3306),
    user: decodeURIComponent(u.username || ''), password: decodeURIComponent(u.password || ''),
    database: decodeURIComponent(u.pathname.replace(/^\//, '')) || undefined,
    // require / true: encrypted, the certificate not checked (as the database's own tools do); verify-full: checked.
    ssl: mode === 'verify-full' || mode === 'verify-ca' ? 'verify' : ['require', 'true', '1', 'prefer'].includes(mode) ? 'require' : mode === 'disable' || mode === 'false' || mode === '0' ? 'off' : null,
    shown: `${kind === 'postgres' ? 'Postgres' : 'MySQL'} at ${host}${u.port ? `:${u.port}` : ''}${u.pathname.length > 1 ? u.pathname : ''}`,
  };
}

// From the cloud: a public address only, and THE address that was looked at. There a
// database is also never asked without a password (an open database on the internet is
// not something a test should lean on, and nothing of ours fills the gap).
// `what`: whose host it is, for the sentence when it cannot be found (the email step
// reads a mail server's address by the same rule: emailCheck.js).
export async function addressToConnect(host, { guard = egressGuardEnabled(), lookup = (h) => dns.lookup(h, { all: true }), password = null, what = 'The database\'s host' } = {}) {
  if (!guard) return host;
  if (password === '') throw new Error('The database\'s address has no password. A run in the cloud only asks a database that has one.');
  if (/^(localhost|.*\.localhost|.*\.local|.*\.internal)$/i.test(host)) throw new Error(`${host} is a local name. ${EGRESS_BLOCK_HINT}`);
  if (net.isIP(host)) { if (isBlockedAddress(host)) throw new Error(`${host} is a private or local address. ${EGRESS_BLOCK_HINT}`); return host; }
  // Not a name a lookup should be asked about: only letters, digits, dots and hyphens.
  // Nor a number in one of the old ways of writing an address (0x7f.1, 2130706433, 0177.0.0.1):
  // a lookup reads those as addresses, and nothing here should depend on how it does.
  if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(host) || /^(0x[0-9a-f]+|\d+)(\.(0x[0-9a-f]+|\d+))*\.?$/i.test(host)) throw new Error(`“${host.slice(0, 80)}” is not a host name. ${EGRESS_BLOCK_HINT}`);
  let addrs;
  try { addrs = await lookup(host); } catch { throw new Error(`${what} ${host} could not be found`); }
  const list = (addrs || []).map(a => a.address || a);
  const bad = list.find(isBlockedAddress);
  if (bad || !list.length) throw new Error(`${host} ${bad ? `resolves to ${bad}, a private or local address` : 'has no address'}. ${EGRESS_BLOCK_HINT}`);
  return list[0];
}

// ── The two kinds of database, each as { run(text, values) → { columns, rows, rowCount }, close() } ──
async function openPostgres(conn, address, { write, timeoutMs }, load = () => import('pg')) {
  const pg = await load();
  const Client = (pg.default || pg).Client;
  const ssl = conn.ssl === 'verify' ? { servername: conn.host, rejectUnauthorized: true } : conn.ssl === 'require' ? { servername: conn.host, rejectUnauthorized: false } : undefined;
  // Every value as the database itself writes it, the way a person reads it in a table: a
  // date is "2026-11-28" (the driver would otherwise make it a moment in THIS computer's
  // time zone, which is the day before in half the world), a number keeps its digits.
  // Only true / false are spelled out (the database writes t / f).
  const asWritten = { getTypeParser: (oid) => (oid === 16 ? (v) => (v === null ? null : v === 't' ? 'true' : 'false') : (v) => v) };
  // Every part is given here, so the driver never falls back to the environment of the
  // process (PGUSER, PGPASSWORD, PGDATABASE, PGSSLMODE …): a password as a function is
  // taken as it is even when it is empty, and `ssl: false` is "no", not "look it up".
  const client = new Client({ host: address, port: conn.port, user: conn.user, password: () => conn.password, database: conn.database || conn.user, ssl: ssl || false, types: asWritten, connectionTimeoutMillis: Math.min(timeoutMs, 10000), statement_timeout: timeoutMs, query_timeout: timeoutMs + 1000, application_name: 'replayable' });
  await client.connect();
  return {
    async run(text, values) {
      if (!write) await client.query('BEGIN TRANSACTION READ ONLY');
      try {
        const res = await client.query({ text, values, rowMode: 'array' });
        const last = Array.isArray(res) ? res[res.length - 1] : res;
        const columns = (last.fields || []).map(f => f.name);
        const rows = last.rows || [];
        return { columns, rows, rowCount: columns.length ? rows.length : (last.rowCount ?? 0), changed: columns.length ? null : (last.rowCount ?? 0) };
      } finally { if (!write) await client.query('ROLLBACK').catch(() => {}); }
    },
    close: () => client.end().catch(() => {}),
  };
}
async function openMysql(conn, address, { write, timeoutMs }, load = () => import('mysql2/promise')) {
  const mysql = await load();
  const ssl = conn.ssl === 'verify' ? { servername: conn.host, rejectUnauthorized: true } : conn.ssl === 'require' ? { servername: conn.host, rejectUnauthorized: false } : undefined;
  const client = await (mysql.default || mysql).createConnection({ host: address, port: conn.port, user: conn.user, password: conn.password || '', database: conn.database, ssl, connectTimeout: Math.min(timeoutMs, 10000), multipleStatements: false, dateStrings: true, supportBigNumbers: true, bigNumberStrings: true });
  return {
    async run(text, values) {
      if (!write) await client.query('START TRANSACTION READ ONLY');
      try {
        const [result, fields] = await client.query({ sql: text, values, rowsAsArray: true, timeout: timeoutMs });
        if (!Array.isArray(result)) return { columns: [], rows: [], rowCount: result.affectedRows ?? 0, changed: result.affectedRows ?? 0 };
        return { columns: (fields || []).map(f => f.name), rows: result, rowCount: result.length, changed: null };
      } finally { if (!write) await client.query('ROLLBACK').catch(() => {}); }
    },
    close: () => client.end().catch(() => {}),
  };
}
const OPENERS = { postgres: openPostgres, mysql: openMysql };
export { openPostgres, openMysql };

// A cell as text, the way a person reads it in a table.
export function cellText(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toISOString();
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(v)) return `(${v.length} bytes)`;
  if (typeof v === 'object') { try { return JSON.stringify(v); } catch { return String(v); } }
  return String(v);
}
const ordinal = (n) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;
const ROW_WORDS = { equals: (n) => (n === 0 ? 'no rows' : `exactly ${n} ${n === 1 ? 'row' : 'rows'}`), gte: (n) => `at least ${n} ${n === 1 ? 'row' : 'rows'}`, lte: (n) => `at most ${n} ${n === 1 ? 'row' : 'rows'}`, gt: (n) => `more than ${n} ${n === 1 ? 'row' : 'rows'}`, lt: (n) => `fewer than ${n} rows` };
export function dbRuleWords(rule) {
  if (rule.kind === 'rows') return `it gives ${ROW_WORDS[rule.op](Number(rule.value))}`;
  return `“${clipText(rule.column, 40)}” in the ${ordinal(Number(rule.row) || 1)} row ${opWords(rule.op, rule.value)}`;
}
// A column by its name (as written, then whatever its letters' case), or by its number.
export function columnIndex(columns, column) {
  const name = String(column).trim();
  let i = columns.indexOf(name);
  if (i < 0) i = columns.findIndex(c => String(c).toLowerCase() === name.toLowerCase());
  if (i < 0 && /^\d+$/.test(name) && Number(name) >= 1 && Number(name) <= columns.length) i = Number(name) - 1;
  return i;
}
export function evaluateDbRule(rule, answer) {
  const words = dbRuleWords(rule);
  if (rule.kind === 'rows') {
    const n = answer.rowCount, want = Number(rule.value);
    const passed = rule.op === 'equals' ? n === want : rule.op === 'gte' ? n >= want : rule.op === 'lte' ? n <= want : rule.op === 'gt' ? n > want : n < want;
    return { rule, words, passed, actual: `it gives ${n === 0 ? 'no rows' : `${n} ${n === 1 ? 'row' : 'rows'}`}` };
  }
  const col = columnIndex(answer.columns, rule.column);
  if (col < 0) return { rule, words, passed: false, actual: answer.columns.length ? `the answer has no column “${clipText(rule.column, 40)}” (it has ${answer.columns.slice(0, 8).map(c => `“${c}”`).join(', ')})` : 'the query gives no columns' };
  const row = answer.rows[(Number(rule.row) || 1) - 1];
  if (!row) return { rule, words, passed: false, actual: `there is no ${ordinal(Number(rule.row) || 1)} row (it gives ${answer.rowCount === 0 ? 'no rows' : `${answer.rowCount} ${answer.rowCount === 1 ? 'row' : 'rows'}`})` };
  const text = cellText(row[col]);
  const unsaid = emptiedReason(rule);
  const c = unsaid ? { passed: false, note: unsaid } : compareValue(rule.op, text, rule.value);
  const secret = isSensitiveField(answer.columns[col]);
  return { rule: unmarked(rule), words, passed: c.passed, actual: c.note || (secret ? 'what it is, is not shown: the column\'s name says it may hold a credential' : row[col] === null || row[col] === undefined ? 'it is empty (null)' : `it is “${clipText(text, 120)}”`) };
}
const SHOULD_ROWS = (r) => `it should give ${ROW_WORDS[r.op](Number(r.value))}`;
export function dbFailureMessage(results) {
  const failed = (results || []).filter(r => !r.passed);
  if (!failed.length) return '';
  return `The database's answer: ${failed.map(r => `${r.rule.kind === 'rows' ? SHOULD_ROWS(r.rule) : `“${clipText(r.rule.column, 40)}” in the ${ordinal(Number(r.rule.row) || 1)} row ${opShould(r.rule.op, r.rule.value)}`} (${r.actual})`).join('; ')}`;
}
export function rememberFromDb(spec, answer) {
  const remembered = {};
  for (const r of spec.remember) {
    const col = columnIndex(answer.columns, r.column);
    const row = answer.rows[(Number(r.row) || 1) - 1];
    const text = col >= 0 && row ? cellText(row[col]) : '';
    if (text === '') throw new Error(`Nothing to remember as ${r.name}: ${col < 0 ? `the answer has no column “${clipText(r.column, 40)}”` : !row ? `there is no ${ordinal(Number(r.row) || 1)} row` : `“${clipText(r.column, 40)}” in the ${ordinal(Number(r.row) || 1)} row is empty`}`);
    remembered[r.name] = text;
  }
  return remembered;
}
// The first rows and columns for the run page; a column that says "credential" is not shown.
export function previewOf(answer) {
  const columns = answer.columns.slice(0, DB_PREVIEW_COLUMNS);
  return {
    columns,
    rows: answer.rows.slice(0, DB_PREVIEW_ROWS).map(row => columns.map((name, i) => (isSensitiveField(name) ? REDACTED_VALUE : clipText(cellText(row[i]), 120)))),
    moreColumns: Math.max(0, answer.columns.length - columns.length),
    moreRows: Math.max(0, answer.rowCount - Math.min(answer.rows.length, DB_PREVIEW_ROWS)),
  };
}
// A database's own error, as one line a person can act on, without the address's password.
export function dbErrorMessage(err, conn) {
  const text = String(err?.message || err || '').split('\n')[0].replace(/\s+/g, ' ').trim();
  const code = String(err?.code || '');
  if (/^(ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ETIMEDOUT|ECONNRESET)$/.test(code) || /timeout expired|connect ETIMEDOUT/i.test(text)) return `The database (${conn.shown}) could not be reached: ${text || code}. A run in the cloud can only reach a database that is open to the internet; a run on your computer reaches what your computer reaches.`;
  if (code === '25006' || /read-only transaction|READ ONLY transaction/i.test(text)) return `The query tries to change data, and this step is a check: it is run so that it cannot. If it is meant to change data, say so on the step (“This query changes data”). The database said: ${text}`;
  if (code === '57014' || /statement timeout|query execution was interrupted|Query inactivity timeout|Query read timeout/i.test(text)) return `The database did not answer in time: ${text}. Ask for less (a WHERE, a LIMIT), or give the step more time.`;
  if (code === '28P01' || code === '28000' || /password authentication failed|Access denied for user/i.test(text)) return `The database (${conn.shown}) refused the sign-in: ${text}`;
  return `The database refused the query: ${text || 'no reason given'}`;
}

// `context.variables`: the run's values for {{NAME}} (the job's and the remembered ones);
// `context.rawAction`: the step as written, so the query still has its {{NAME}}s to bind.
export async function handleDbQuery(_page, action, context = {}) {
  const spec = parseDbSpec(action.value);
  // The query is taken as it was WRITTEN: its {{NAME}}s are bound, never pasted in.
  let written = spec.query;
  try { const raw = parseDbSpec(context.rawAction?.value ?? action.value); written = raw.query; } catch { /* the step as it arrived */ }
  const conn = readConnection(spec.connection);
  const bound = bindQuery(written, context.variables || {}, { dollar: conn.kind === 'postgres' });
  const base = { kind: 'db', database: conn.shown, write: spec.write };
  let db = null, answer;
  const started = Date.now();
  try {
    const address = await addressToConnect(conn.host, { password: conn.password, ...(context.dbOptions || {}) });
    db = await (context.dbOpeners?.[conn.kind] || OPENERS[conn.kind])(conn, address, { write: spec.write, timeoutMs: spec.timeoutMs });
    answer = await db.run(bound.text, bound.values);
  } catch (err) {
    if (/Hosted runs cannot reach|could not be found$|only asks a database that has one\.$/.test(String(err.message))) throw Object.assign(new Error(err.message), { details: base });
    throw Object.assign(new Error(dbErrorMessage(err, conn)), { details: base });
  } finally { await db?.close?.(); }
  const full = { columns: answer.columns || [], rows: (answer.rows || []).slice(0, DB_MAX_ROWS), rowCount: Number(answer.rowCount) || 0 };
  const results = spec.checks.map(c => evaluateDbRule(c, full));
  const details = { ...base, rowCount: full.rowCount, ...(answer.changed != null ? { changed: answer.changed } : {}), durationMs: Date.now() - started, preview: previewOf(full), results };
  if (!results.every(r => r.passed)) throw Object.assign(new Error(dbFailureMessage(results)), { details });
  const remembered = rememberFromDb(spec, full);
  const names = Object.keys(remembered);
  return { selectorUsed: null, ...(names.length ? { remembered } : {}), visualComparison: { ...details, ...(names.length ? { rememberedNames: names } : {}) } };
}
