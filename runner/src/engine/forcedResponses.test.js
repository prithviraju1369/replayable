// "Force a server's answer" in a real browser, through the whole run loop: an error where
// the server would answer well, an empty list, a failed request, a slow answer, only the
// first request, a newer step taking an older one's place, and turning it off.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
process.env.SCREENSHOTS_DIR = path.join(os.tmpdir(), `qa-forced-${process.pid}`);
const { executeJob } = await import('./testExecutor.js');
const { parseForcedSpec, contentTypeFor, answerHeaders, forcedWords } = await import('./forcedResponses.js');

let hits = [];
let server, base, other;
const PAGE = `<!doctype html><title>Orders</title><h1>Orders</h1><p id="out">nothing asked yet</p>
<button id="load">Load orders</button><button id="pay">Pay</button><button id="far">Ask the other site</button>
<script>
  const out = document.getElementById('out');
  const ask = async (url, init) => {
    const t = Date.now();
    try { const r = await fetch(url, init); const text = await r.text(); out.textContent = r.status + ' ' + (r.headers.get('content-type') || '').split(';')[0] + ' ' + text + ' in ' + (Date.now() - t >= 900 ? 'a second' : 'no time'); }
    catch (e) { out.textContent = 'request failed'; }
  };
  document.getElementById('load').addEventListener('click', () => ask('/api/orders?page=1'));
  document.getElementById('pay').addEventListener('click', () => ask('/api/pay', { method: 'POST', body: '{}' }));
  document.getElementById('far').addEventListener('click', () => ask(window.OTHER + '/api/rates'));
</script>`;
before(async () => {
  const handler = (name) => (req, res) => {
    hits.push(`${name} ${req.method} ${req.url}`);
    if (req.url.startsWith('/api/')) { res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); return res.end(JSON.stringify({ from: 'the real server', orders: [1, 2, 3] })); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE.replace('window.OTHER', JSON.stringify(other)));
  };
  server = http.createServer(handler('site')); const second = http.createServer(handler('other'));
  await new Promise(r => server.listen(0, '127.0.0.1', r)); await new Promise(r => second.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`; other = `http://127.0.0.1:${second.address().port}`;
  after(() => new Promise(r => second.close(r)));
});
after(() => new Promise(r => server.close(r)));

const force = (spec) => ({ action_type: 'force-response', value: JSON.stringify(spec) });
const click = (sel) => ({ action_type: 'click', locator_value_1: sel });
const says = (text) => ({ action_type: 'assert-text-visible', value: text });
async function run(steps) {
  hits = [];
  const actions = [{ action_type: 'navigate', url: `${base}/` }, ...steps].map((a, i) => ({ id: `s${i + 1}`, sequence: i + 1, ...a }));
  const results = [];
  const out = await executeJob({ runId: `forced-${Math.random().toString(36).slice(2)}`, actions, variables: {} }, {
    reporter: { stepResult: async (_r, res) => { results.push(res); }, runStatus: async () => {}, networkLog: async () => {} },
  });
  return { out, results, byStep: (n) => results.find(r => r.sequence === n), failures: results.filter(r => r.status !== 'passed').map(r => `${r.sequence}: ${r.errorMessage}`) };
}

test('the step as it is written', () => {
  const spec = parseForcedSpec({ urlPattern: ' /api/orders* ', method: 'get', status: '503', body: { error: 'down' }, headers: { 'Retry-After': '5', 'Bad Name': 'x' }, delayMs: 999999, times: 2 });
  assert.deepEqual([spec.urlPattern, spec.method, spec.answer, spec.status, spec.body, spec.delayMs, spec.times], ['/api/orders*', 'GET', 'respond', 503, '{"error":"down"}', 30000, 2]);
  assert.deepEqual(spec.headers, { 'Retry-After': '5' });
  assert.equal(contentTypeFor(spec), 'application/json');
  assert.equal(contentTypeFor(parseForcedSpec({ urlPattern: '/x', body: 'Sorry' })), 'text/plain; charset=utf-8');
  assert.equal(contentTypeFor(parseForcedSpec({ urlPattern: '/x', body: '<b>x</b>', contentType: 'text/html' })), 'text/html');
  assert.deepEqual(answerHeaders(parseForcedSpec({ urlPattern: '/x' }), { origin: 'https://shop.test' }), { 'Access-Control-Allow-Origin': 'https://shop.test', 'Access-Control-Allow-Credentials': 'true' });
  assert.deepEqual(answerHeaders(parseForcedSpec({ urlPattern: '/x', headers: { 'access-control-allow-origin': '*' } }), { origin: 'https://shop.test' }), { 'access-control-allow-origin': '*' }, 'what the step says about it is kept');
  assert.equal(forcedWords(spec), 'requests to GET /api/orders* are answered with 503 after 30 s (the first 2)');
  assert.equal(forcedWords(parseForcedSpec({ urlPattern: '/api/pay', answer: 'fail' })), 'requests to /api/pay fail');
  assert.equal(forcedWords(parseForcedSpec({ urlPattern: '/api/pay', answer: 'off' })), 'requests to /api/pay go to the server again');
  for (const bad of [{}, { urlPattern: '/x', status: 99 }, { urlPattern: '/x', method: 'TRACE' }, { urlPattern: '/x', body: 'x'.repeat(1024 * 1024 + 1) }]) assert.throws(() => parseForcedSpec(bad));
});

test('from the step on the page gets the forced answer and the server is not asked; turned off, the server answers again', async () => {
  const { failures, byStep } = await run([
    click('#load'), says('the real server'),
    force({ urlPattern: '/api/orders*', status: 503, body: '{"error":"The order service is down"}' }),
    click('#load'), says('503 application/json {"error":"The order service is down"} in no time'),
    force({ urlPattern: '/api/orders*', status: 200, body: '{"orders":[]}', delayMs: 1000 }),      // a newer step takes the older one's place
    click('#load'), says('200 application/json {"orders":[]} in a second'),
    force({ urlPattern: '/api/orders*', answer: 'off' }),
    click('#load'), says('the real server'),
  ]);
  assert.deepEqual(failures, []);
  assert.equal(hits.filter(h => h.includes('/api/orders')).length, 2, 'the server saw only the first and the last request');
  assert.deepEqual([byStep(4).visualComparison.kind, byStep(4).visualComparison.status, byStep(4).visualComparison.active], ['forced', 503, 1]);
  assert.deepEqual([byStep(10).visualComparison.answer, byStep(10).visualComparison.removed, byStep(10).visualComparison.active], ['off', 1, 0]);
});

test('a request that fails, only the first time, and only for its method', async () => {
  const { failures } = await run([
    force({ urlPattern: '/api/pay', method: 'POST', answer: 'fail', times: 1 }),
    click('#pay'), says('request failed'),
    click('#pay'), says('the real server'),
    force({ urlPattern: '/api/*', method: 'POST', status: 402, body: 'Card declined' }),
    click('#load'), says('the real server'),          // a GET: not this rule's
    click('#pay'), says('402 text/plain Card declined'),
  ]);
  assert.deepEqual(failures, []);
});

test('the address of a forced answer as code means it, when the step says so; otherwise as ever', async () => {
  assert.equal(parseForcedSpec({ urlPattern: '/api/*', glob: 'code' }).glob, 'code');
  for (const glob of [undefined, '', 'other']) assert.equal('glob' in parseForcedSpec({ urlPattern: '/api/*', glob }), false);
  // The page asks /api/orders?page=1: "/api" is a part of it, but not all of its path.
  const asked = async (urlPattern, glob) => (await run([force({ urlPattern, ...(glob ? { glob } : {}), body: 'forced' }), click('#load'), says('forced')])).failures.length === 0;
  assert.deepEqual([await asked('/api'), await asked('/api', 'code'), await asked('/api/orders', 'code'), await asked('/api/orders*', 'code'), await asked('/api/*', 'code'), await asked('**/orders*', 'code')], [true, false, false, true, true, true]);
  const { failures } = await run([force({ urlPattern: '/api/orders*', glob: 'code', body: 'forced' }), click('#load'), says('forced'), force({ urlPattern: '/api/orders*', glob: 'code', answer: 'off' }), click('#load'), says('the real server')]);
  assert.deepEqual(failures, []);
});

test('a page that asks another site can read the forced answer, as it could the real one', async () => {
  const { failures } = await run([
    force({ urlPattern: `${other}/api/rates`, status: 200, body: '{"eur":0.9}' }),
    click('#far'), says('200 application/json {"eur":0.9}'),
  ]);
  assert.deepEqual(failures, []);
  assert.equal(hits.some(h => h.startsWith('other')), false, 'the other site was never asked');
});

test('a step that is not complete says so', async () => {
  const { byStep } = await run([force({ urlPattern: '', status: 500 }), force({ urlPattern: '/x', status: 42 })]);
  assert.equal(byStep(2).errorMessage, 'This step does not say which address it is about');
  assert.equal(byStep(3).errorMessage, 'The status of a forced answer is a number from 200 to 599');
});
