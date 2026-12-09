// "Check the database" steps: the rules by themselves, and against a real Postgres and a
// real MySQL-compatible database through the whole run loop. The two databases are the
// local development ones (the platform's own Postgres from the root .env, and a MariaDB
// started for validation on 127.0.0.1:3317); where they are not there those tests are
// skipped and say so.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
process.env.SCREENSHOTS_DIR = path.join(os.tmpdir(), `qa-db-${process.pid}`);
const { executeJob } = await import('./testExecutor.js');
const { openPostgres, openMysql, parseDbSpec, bindQuery, readConnection, addressToConnect, dbRuleWords, evaluateDbRule, dbFailureMessage, rememberFromDb, previewOf, cellText, columnIndex, dbErrorMessage } = await import('./dbQuery.js');

const here = path.dirname(fileURLToPath(import.meta.url));
const envFile = path.join(here, '../../../.env');
const PG_URL = process.env.QA_TEST_PG_URL || (fs.existsSync(envFile) ? (fs.readFileSync(envFile, 'utf8').match(/^DATABASE_URL=(.+)$/m) || [])[1]?.trim() : '') || '';
const MY_URL = process.env.QA_TEST_MYSQL_URL || 'mysql://root:validate-only@127.0.0.1:3317/shop';
const table = `qa_validate_orders_${process.pid}`;
const reach = { pg: false, my: false };
let pgAdmin = null, myAdmin = null;
before(async () => {
  try {
    const pg = (await import('pg')).default;
    pgAdmin = new pg.Client({ connectionString: PG_URL, connectionTimeoutMillis: 3000 });
    await pgAdmin.connect();
    await pgAdmin.query(`CREATE TABLE ${table} (id serial primary key, number text, status text, total numeric(10,2), placed date, api_key text)`);
    await pgAdmin.query(`INSERT INTO ${table} (number, status, total, placed, api_key) VALUES ('A-1023', 'paid', 1296.36, '2026-11-28', 'k_live_1'), ('A-1024', 'new', 12.50, '2026-11-27', 'k_live_2'), ('O''Brien', 'new', 0, '2026-11-01', null)`);
    reach.pg = true;
  } catch { reach.pg = false; }
  try {
    const mysql = (await import('mysql2/promise')).default;
    myAdmin = await mysql.createConnection({ uri: MY_URL, connectTimeout: 3000 });
    await myAdmin.query(`CREATE TABLE ${table} (id int auto_increment primary key, number varchar(40), status varchar(20), total decimal(10,2), placed date)`);
    await myAdmin.query(`INSERT INTO ${table} (number, status, total, placed) VALUES ('A-1023', 'paid', 1296.36, '2026-11-28'), ('A-1024', 'new', 12.50, '2026-11-27')`);
    reach.my = true;
  } catch { reach.my = false; }
});
after(async () => {
  if (reach.pg) await pgAdmin.query(`DROP TABLE IF EXISTS ${table}`).catch(() => {});
  await pgAdmin?.end().catch(() => {});
  if (reach.my) await myAdmin.query(`DROP TABLE IF EXISTS ${table}`).catch(() => {});
  await myAdmin?.end().catch(() => {});
});

const db = (spec) => ({ action_type: 'db-query', value: JSON.stringify(spec) });
async function run(steps, variables = {}) {
  const actions = [{ action_type: 'navigate', url: 'about:blank' }, ...steps].map((a, i) => ({ id: `s${i + 1}`, sequence: i + 1, ...a }));
  const results = [];
  const out = await executeJob({ runId: `db-${Math.random().toString(36).slice(2)}`, actions, variables }, {
    reporter: { stepResult: async (_r, res) => { results.push(res); }, runStatus: async () => {}, networkLog: async () => {} },
  });
  return { out, results, byStep: (n) => results.find(r => r.sequence === n), failures: results.filter(r => r.status !== 'passed').map(r => `${r.sequence}: ${r.errorMessage}`) };
}

test('the step as it is written', () => {
  const spec = parseDbSpec({ connection: ' {{DATABASE_URL}} ', query: ' select 1 ', checks: [{ kind: 'rows', op: 'equals', value: 1 }, { kind: 'cell', column: 'status', row: 1, op: 'equals', value: 'paid' }], remember: [{ name: 'ID', column: 'id' }, { name: 'bad name', column: 'id' }] });
  assert.deepEqual([spec.connection, spec.query, spec.write, spec.timeoutMs, spec.remember.length], ['{{DATABASE_URL}}', 'select 1', false, 15000, 1]);
  assert.throws(() => parseDbSpec({ query: 'select 1' }), /has no connection/);
  assert.throws(() => parseDbSpec({ connection: 'x' }), /has no query/);
  for (const bad of [{ kind: 'rows', op: 'about', value: 1 }, { kind: 'rows', op: 'equals', value: -1 }, { kind: 'cell', op: 'equals', value: 'x' }, { kind: 'cell', column: 'a', op: 'approximately' }, { kind: 'sum' }]) {
    assert.throws(() => parseDbSpec({ connection: 'x', query: 'q', checks: [bad] }), /a rule this version cannot check/, JSON.stringify(bad));
  }
});

test('a {{NAME}} in the query is a bound value, never part of the SQL', () => {
  const vars = { ORDER_NUMBER: "O'Brien'; drop table orders; --", STATUS: 'paid' };
  assert.deepEqual(bindQuery('select * from orders where number = {{ORDER_NUMBER}} and status = {{ STATUS }} or number = {{ORDER_NUMBER}}', vars), { text: 'select * from orders where number = $1 and status = $2 or number = $3', values: [vars.ORDER_NUMBER, 'paid', vars.ORDER_NUMBER] });
  assert.deepEqual(bindQuery('select * from orders where number = {{ORDER_NUMBER}}', vars, { dollar: false }), { text: 'select * from orders where number = ?', values: [vars.ORDER_NUMBER] });
  assert.throws(() => bindQuery('select {{MISSING}}', vars), /Variable \{\{MISSING\}\} is not defined/);
  assert.deepEqual(bindQuery('select 1', vars), { text: 'select 1', values: [] });
});

test('the database\'s address: its kind, its parts, and nothing of its password in what is shown', () => {
  const pg = readConnection('postgresql://app:s3cr%40t@db.shop.example:6543/orders?sslmode=require');
  assert.deepEqual([pg.kind, pg.host, pg.port, pg.user, pg.password, pg.database, pg.ssl, pg.shown], ['postgres', 'db.shop.example', 6543, 'app', 's3cr@t', 'orders', 'require', 'Postgres at db.shop.example:6543/orders']);
  const my = readConnection('mariadb://root:pw@127.0.0.1/shop');
  assert.deepEqual([my.kind, my.port, my.ssl, my.shown], ['mysql', 3306, null, 'MySQL at 127.0.0.1/shop']);
  assert.equal(readConnection('postgres://u:p@h/d?sslmode=verify-full').ssl, 'verify');
  assert.throws(() => readConnection('mongodb://h/d'), /“mongodb” cannot be asked yet: Postgres and MySQL/);
  assert.throws(() => readConnection('not an address'), /looks like postgres:\/\//);
  assert.equal(dbErrorMessage(Object.assign(new Error('password authentication failed for user "app"'), { code: '28P01' }), pg).includes('s3cr'), false);
});

test('from the cloud a database must be on a public address, and the address that was checked is the one used', async () => {
  await assert.rejects(() => addressToConnect('127.0.0.1', { guard: true }), /private or local address\. Hosted runs cannot reach/);
  await assert.rejects(() => addressToConnect('localhost', { guard: true }), /is a local name/);
  await assert.rejects(() => addressToConnect('db.internal', { guard: true }), /is a local name/);
  await assert.rejects(() => addressToConnect('db.shop.example', { guard: true, lookup: async () => [{ address: '93.184.216.34' }, { address: '10.0.0.5' }] }), /resolves to 10\.0\.0\.5, a private or local address/);
  assert.equal(await addressToConnect('db.shop.example', { guard: true, lookup: async () => [{ address: '93.184.216.34' }] }), '93.184.216.34');
  assert.equal(await addressToConnect('127.0.0.1', { guard: false }), '127.0.0.1', 'a run on the person\'s own computer reaches what the computer reaches');
});

test('an address through a URL cannot smuggle a local address past the cloud\'s check', async () => {
  for (const address of ['postgres://u:p@[::ffff:127.0.0.1]:5432/x', 'postgres://u:p@[::ffff:169.254.169.254]/x', 'mysql://u:p@[::1]/x', 'postgres://u:p@[64:ff9b::a00:5]/x', 'postgres://u:p@[2002:7f00:1::]/x', 'postgres://u:p@0x7f.1/x', 'postgres://u:p@2130706433/x']) {
    const conn = readConnection(address);
    await assert.rejects(() => addressToConnect(conn.host, { guard: true, password: conn.password, lookup: async () => { throw new Error('a name that is not one must not be looked up'); } }), /Hosted runs cannot reach/, `${address} → ${conn.host}`);
  }
  await assert.rejects(() => addressToConnect('db.shop.example', { guard: true, password: '', lookup: async () => [{ address: '93.184.216.34' }] }), /has no password\. A run in the cloud only asks a database that has one/);
});

test('nothing of the runner\'s own environment ever goes to a database a step names', async () => {
  assert.throws(() => readConnection('postgres://db.shop.example/orders'), /names no user/);
  assert.throws(() => readConnection('mysql://:pw@db.shop.example/orders'), /names no user/);
  const before = { PGUSER: process.env.PGUSER, PGPASSWORD: process.env.PGPASSWORD, PGDATABASE: process.env.PGDATABASE, PGSSLMODE: process.env.PGSSLMODE };
  Object.assign(process.env, { PGUSER: 'ours', PGPASSWORD: 'our-own-secret', PGDATABASE: 'ours_db', PGSSLMODE: 'require' });
  try {
    // The real driver's own reading of the settings it is given: what it would send.
    const pg = (await import('pg')).default;
    let seen = null;
    class Spy extends pg.Client { constructor(config) { super(config); seen = this; } async connect() { /* nothing is sent */ } }
    const conn = readConnection('postgres://app@db.shop.example:5432');       // a user, no password, no database
    await openPostgres(conn, '93.184.216.34', { write: false, timeoutMs: 5000 }, async () => ({ default: { Client: Spy } }));
    assert.deepEqual([seen.connectionParameters.user, seen.connectionParameters.database, seen.connectionParameters.host, !!seen.connectionParameters.ssl], ['app', 'app', '93.184.216.34', false]);
    const password = typeof seen.connectionParameters.password === 'function' ? await seen.connectionParameters.password() : seen.connectionParameters.password;
    assert.equal(password, '', 'an empty password stays empty: the environment\'s is not put in its place');
    assert.equal(JSON.stringify([seen.connectionParameters.user, password, seen.connectionParameters.database]).includes('our'), false);
    let given = null;
    await openMysql(readConnection('mysql://app@db.shop.example/shop'), '93.184.216.34', { write: false, timeoutMs: 5000 }, async () => ({ default: { createConnection: async (config) => { given = config; return { query: async () => [[], []], end: async () => {} }; } } }));
    assert.deepEqual([given.user, given.password, given.host], ['app', '', '93.184.216.34']);
  } finally { for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
});

test('the rules against an answer', () => {
  const answer = { columns: ['id', 'Status', 'total', 'api_key', 'placed'], rows: [[7, 'paid', '1296.36', 'k_live', new Date('2026-11-28T00:00:00Z')], [8, null, '12.50', 'k2', null]], rowCount: 2 };
  const check = (rule) => evaluateDbRule(rule, answer);
  assert.deepEqual([check({ kind: 'rows', op: 'equals', value: 2 }).passed, check({ kind: 'rows', op: 'gte', value: 3 }).passed, check({ kind: 'rows', op: 'lt', value: 3 }).passed], [true, false, true]);
  assert.equal(check({ kind: 'cell', column: 'status', row: 1, op: 'equals', value: 'paid' }).passed, true, 'a column is found whatever its letters\' case');
  assert.equal(check({ kind: 'cell', column: 'total', row: 1, op: 'gt', value: '1000' }).passed, true);
  assert.equal(check({ kind: 'cell', column: 'placed', row: 1, op: 'dateAfter', value: '2026-11-01' }).passed, true);
  assert.equal(check({ kind: 'cell', column: 'Status', row: 2, op: 'empty' }).passed, true, 'null reads as empty');
  assert.equal(check({ kind: 'cell', column: '3', row: 1, op: 'numEquals', value: '1296.36' }).passed, true, 'a column by its number');
  const failed = [{ kind: 'rows', op: 'equals', value: 1 }, { kind: 'cell', column: 'status', row: 1, op: 'equals', value: 'new' }, { kind: 'cell', column: 'colour', row: 1, op: 'equals', value: 'x' }, { kind: 'cell', column: 'status', row: 5, op: 'equals', value: 'x' }, { kind: 'cell', column: 'api_key', row: 1, op: 'equals', value: 'x' }].map(check);
  assert.equal(dbFailureMessage(failed), 'The database\'s answer: it should give exactly 1 row (it gives 2 rows); “status” in the 1st row should be “new” (it is “paid”); “colour” in the 1st row should be “x” (the answer has no column “colour” (it has “id”, “Status”, “total”, “api_key”, “placed”)); “status” in the 5th row should be “x” (there is no 5th row (it gives 2 rows)); “api_key” in the 1st row should be “x” (what it is, is not shown: the column\'s name says it may hold a credential)');
  assert.equal(dbRuleWords({ kind: 'rows', op: 'equals', value: 0 }), 'it gives no rows');
  assert.deepEqual(rememberFromDb({ remember: [{ name: 'ID', column: 'id', row: 2 }] }, answer), { ID: '8' });
  assert.throws(() => rememberFromDb({ remember: [{ name: 'S', column: 'status', row: 2 }] }, answer), /Nothing to remember as S: “status” in the 2nd row is empty/);
  const shown = previewOf(answer);
  assert.deepEqual(shown.rows[0], ['7', 'paid', '1296.36', '«redacted»', '2026-11-28T00:00:00.000Z']);
  assert.equal(columnIndex(['a', 'B'], 'b'), 1);
  assert.equal(cellText({ a: 1 }), '{"a":1}');
});

test('Postgres: the answer is judged, a value is remembered and used as a bound value, a check cannot change data', async (t) => {
  if (!reach.pg) return t.skip('no Postgres to ask at the address in the root .env');
  const { failures, byStep, out } = await run([
    db({ connection: '{{DATABASE_URL}}', query: `select id, number, status, total, placed from ${table} where status = {{STATUS}} order by id`, checks: [{ kind: 'rows', op: 'equals', value: 1 }, { kind: 'cell', column: 'number', row: 1, op: 'equals', value: 'A-1023' }, { kind: 'cell', column: 'total', row: 1, op: 'numEquals', value: '1,296.36' }, { kind: 'cell', column: 'placed', row: 1, op: 'dateEquals', value: '2026-11-28' }], remember: [{ name: 'ORDER_ID', column: 'id' }] }),
    db({ connection: '{{DATABASE_URL}}', query: `select status from ${table} where id = {{ORDER_ID}}::int`, checks: [{ kind: 'cell', column: 'status', row: 1, op: 'equals', value: 'paid' }] }),
    // A value with a quote in it is a value: it finds its row and breaks nothing.
    db({ connection: '{{DATABASE_URL}}', query: `select count(*) as n from ${table} where number = {{TRICKY}}`, checks: [{ kind: 'cell', column: 'n', row: 1, op: 'numEquals', value: '1' }] }),
    db({ connection: '{{DATABASE_URL}}', query: `select * from ${table}`, checks: [{ kind: 'rows', op: 'equals', value: 3 }] }),
    // A check that tries to change data is refused by the database itself.
    db({ connection: '{{DATABASE_URL}}', query: `delete from ${table}` }),
    db({ connection: '{{DATABASE_URL}}', query: `select * from ${table}`, checks: [{ kind: 'rows', op: 'equals', value: 3 }] }),
    // A step that says it changes data does.
    db({ connection: '{{DATABASE_URL}}', query: `update ${table} set status = 'shipped' where number = {{NUMBER}}`, write: true }),
    db({ connection: '{{DATABASE_URL}}', query: `select status from ${table} where number = 'A-1024'`, checks: [{ kind: 'cell', column: 'status', row: 1, op: 'equals', value: 'shipped' }] }),
    db({ connection: '{{DATABASE_URL}}', query: `select status, api_key from ${table} where number = 'A-1023'`, checks: [{ kind: 'cell', column: 'status', row: 1, op: 'equals', value: 'refunded' }] }),
    db({ connection: '{{DATABASE_URL}}', query: 'select * from a_table_that_is_not_there' }),
  ], { DATABASE_URL: PG_URL, STATUS: 'paid', TRICKY: "O'Brien", NUMBER: 'A-1024' });
  assert.deepEqual(failures.map(f => f.split(':')[0]), ['6', '10', '11'], failures.join('\n'));
  assert.equal(out.failed, true);
  assert.match(byStep(6).errorMessage, /^The query tries to change data, and this step is a check: it is run so that it cannot\./);
  assert.equal(byStep(10).errorMessage, 'The database\'s answer: “status” in the 1st row should be “refunded” (it is “paid”)');
  assert.match(byStep(11).errorMessage, /^The database refused the query: relation "a_table_that_is_not_there" does not exist/);
  const first = byStep(2).visualComparison;
  assert.deepEqual([first.kind, first.rowCount, first.rememberedNames, first.preview.columns], ['db', 1, ['ORDER_ID'], ['id', 'number', 'status', 'total', 'placed']]);
  assert.match(first.database, /^Postgres at /);
  assert.deepEqual(byStep(10).visualComparison.preview.rows[0], ['paid', '«redacted»'], 'a column that says "credential" is not shown');
  const all = JSON.stringify(byStep(2)) + JSON.stringify(byStep(11));
  // (The development database's password is a short word that is also in the table's name,
  // so the address is looked for as it would appear: with the password in its place.)
  assert.equal(all.includes(`:${new URL(PG_URL).password}@`) || all.includes(PG_URL), false, 'the database\'s address with its password is in nothing that is reported');
  assert.equal(byStep(8).visualComparison.changed, 1, 'a change says how many rows it changed');
});

test('MySQL (MariaDB): the same step, with ? for its bound values', async (t) => {
  if (!reach.my) return t.skip('no MySQL-compatible database on 127.0.0.1:3317');
  const { failures, byStep } = await run([
    db({ connection: '{{SHOP_DB}}', query: `select id, number, status, total, placed from ${table} where status = {{STATUS}}`, checks: [{ kind: 'rows', op: 'equals', value: 1 }, { kind: 'cell', column: 'number', row: 1, op: 'equals', value: 'A-1023' }, { kind: 'cell', column: 'total', row: 1, op: 'numEquals', value: '1296.36' }, { kind: 'cell', column: 'placed', row: 1, op: 'dateEquals', value: '2026-11-28' }], remember: [{ name: 'ORDER_ID', column: 'id' }] }),
    db({ connection: '{{SHOP_DB}}', query: `select status from ${table} where id = {{ORDER_ID}}`, checks: [{ kind: 'cell', column: 'status', row: 1, op: 'equals', value: 'paid' }] }),
    db({ connection: '{{SHOP_DB}}', query: `delete from ${table}` }),
    db({ connection: '{{SHOP_DB}}', query: `select * from ${table}`, checks: [{ kind: 'rows', op: 'equals', value: 2 }] }),
    db({ connection: '{{SHOP_DB}}', query: `update ${table} set status = 'shipped' where number = {{NUMBER}}`, write: true }),
    db({ connection: '{{SHOP_DB}}', query: `select status from ${table} where number = 'A-1024'`, checks: [{ kind: 'cell', column: 'status', row: 1, op: 'equals', value: 'shipped' }] }),
  ], { SHOP_DB: MY_URL, STATUS: 'paid', NUMBER: 'A-1024' });
  assert.deepEqual(failures.map(f => f.split(':')[0]), ['4'], failures.join('\n'));
  assert.match(byStep(4).errorMessage, /^The query tries to change data, and this step is a check/);
  assert.match(byStep(2).visualComparison.database, /^MySQL at 127\.0\.0\.1:3317\/shop$/);
  assert.equal(byStep(6).visualComparison.changed, 1);
});

test('a database that cannot be reached, and one this version does not ask, say so', async () => {
  const { byStep } = await run([
    db({ connection: 'postgres://u:secret-pw@127.0.0.1:1/x', query: 'select 1', timeoutMs: 3000 }),
    db({ connection: 'mongodb://h/d', query: '{}' }),
    db({ connection: '{{NOT_SET}}', query: 'select 1' }),
  ]);
  assert.match(byStep(2).errorMessage, /^The database \(Postgres at 127\.0\.0\.1:1\/x\) could not be reached: /);
  assert.equal(byStep(2).errorMessage.includes('secret-pw'), false);
  assert.match(byStep(3).errorMessage, /“mongodb” cannot be asked yet/);
  assert.match(byStep(4).errorMessage, /NOT_SET/);
});
