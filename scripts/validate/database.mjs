// "Check the database" with the real engines: the address is an environment's secret, the
// test asks the database after the page did something, remembers an id from the answer and
// binds it into the next query. Against the local development Postgres (root .env), in a
// table of its own that is dropped at the end. The test is made through the API.
//   node database.mjs [hosted,cli]      needs the dev stack and its database (README.md)
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { state, must, runHosted, runCli, summary, PLAT } from './lib.mjs';

const pg = createRequire(PLAT + '/')('pg');
const url = (fs.readFileSync(PLAT + '/.env', 'utf8').match(/^DATABASE_URL=(.+)$/m) || [])[1].trim();
const table = `qa_validate_shop_${Date.now().toString(36)}`;
const admin = new pg.Client({ connectionString: url });
await admin.connect();
await admin.query(`CREATE TABLE ${table} (id serial primary key, number text, status text, note text)`);

const PORT = Number(process.env.QA_DB_PORT || 8966);
// The page's button places an order: the server writes it to the database.
const server = http.createServer(async (req, res) => {
  if (req.url === '/api/order' && req.method === 'POST') {
    const { rows } = await admin.query(`INSERT INTO ${table} (number, status, note) VALUES ($1, 'paid', $2) RETURNING id`, [`A-${Date.now() % 100000}`, "it's a gift"]);
    res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ id: rows[0].id }));
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(`<!doctype html><title>Shop</title><button id="buy">Place order</button><p id="out"></p><script>document.getElementById('buy').addEventListener('click', async () => { const r = await fetch('/api/order', { method: 'POST' }); document.getElementById('out').textContent = 'Order placed: ' + (await r.json()).id; });</script>`);
}).listen(PORT);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const s = state();
const base = `http://localhost:${PORT}`;
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: `${base}/`, locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
const db = (n, spec) => step(n, 'db-query', { url: null, value: JSON.stringify({ connection: '{{SHOP_DATABASE}}', ...spec }) });
try {
  const name = `Shop database ${Date.now().toString(36)}`;
  const env = (await must('POST', '/environments', { name }, s.token)).environment;
  await must('PUT', `/environments/${env.id}/variables/SHOP_DATABASE`, { value: url, isSecret: true }, s.token);
  const made = await must('POST', '/sessions', { projectId: s.projectId, title: 'database ' + Date.now(), metadata: { url: `${base}/` } }, s.token);
  await must('PUT', `/sessions/${made.session.id}/actions`, { actions: [
    step(1, 'navigate'),
    db(2, { query: `delete from ${table}`, write: true }),
    db(3, { query: `select * from ${table}`, checks: [{ kind: 'rows', op: 'equals', value: 0 }] }),
    step(4, 'click', { locatorType: 'css', locatorValues: ['#buy'] }),
    step(5, 'assert-text-visible', { value: 'Order placed' }),
    db(6, { query: `select id, number, status, note from ${table}`, checks: [{ kind: 'rows', op: 'equals', value: 1 }, { kind: 'cell', column: 'status', row: 1, op: 'equals', value: 'paid' }, { kind: 'cell', column: 'number', row: 1, op: 'matches', value: '^A-\\d+$' }], remember: [{ name: 'ORDER_ID', column: 'id' }, { name: 'NOTE', column: 'note' }] }),
    db(7, { query: `select status from ${table} where id = {{ORDER_ID}}::int and note = {{NOTE}}`, checks: [{ kind: 'rows', op: 'equals', value: 1 }] }),
    db(8, { query: `update ${table} set status = 'cancelled'` }),
  ] }, s.token);
  await must('PUT', `/sessions/${made.session.id}/complete`, {}, s.token);
  const run = { hosted: () => runHosted(made.session.id, { environmentId: env.id }), cli: () => runCli(made.session.id, ['--env', name]) };
  for (const w of (process.argv[2] || 'hosted,cli').split(',')) {
    const out = await run[w]();
    console.log(`${w}: ${summary(out)}`);
    const bad = out.results.filter(r => r.status === 'failed');
    check(out.results.length === 8 && bad.length === 1 && bad[0].sequence === 8, `${w}: the database is emptied, checked, written by the page, checked again by a remembered id and a note with a quote in it; only the last step fails (${bad.map(r => r.sequence).join(',')})`);
    check(/^The query tries to change data, and this step is a check/.test(bad[0]?.error_message || ''), `${w}: a check that tries to change data is refused by the database (${(bad[0]?.error_message || '').slice(0, 70)})`);
    const six = out.results.find(r => r.sequence === 6)?.visual_comparison;
    check(six?.kind === 'db' && six.rowCount === 1 && /^Postgres at localhost:5433/.test(six.database) && six.preview.columns.join() === 'id,number,status,note', `${w}: the run shows where it asked and the first rows (${six?.database})`);
    check(!JSON.stringify(out.results).includes(url), `${w}: the database's address is in nothing the run reports`);
    const { rows } = await admin.query(`select status from ${table}`);
    check(rows.length === 1 && rows[0].status === 'paid', `${w}: the data is as the page left it: the refused change changed nothing`);
  }
} finally { await admin.query(`DROP TABLE IF EXISTS ${table}`).catch(() => {}); await admin.end().catch(() => {}); server.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
