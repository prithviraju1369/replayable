// "Call an API" steps with the real engines: the test makes an order through the API,
// remembers its id, opens that order's page, signs in through the API and is signed in on
// the page, then removes the order. The test is made through the API (nothing here is
// about recording).
//   node api-steps.mjs [hosted,cli,browser]     needs the dev stack; `browser` also the extension built for it (README.md)
import http from 'node:http';
import { state, must, runHosted, runCli, runBrowser, launchExt, summary } from './lib.mjs';

const PORT = Number(process.env.QA_API_PORT || 8960);
const orders = new Map();
let broken = false;     // GET /__bug?set=on: making an order answers 500
let calls = [];
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let body = '';
  req.on('data', d => { body += d; });
  req.on('end', () => {
    if (u.pathname === '/__bug') { broken = u.searchParams.get('set') === 'on'; orders.clear(); calls = []; res.end('ok'); return; }
    if (u.pathname.startsWith('/api/')) calls.push(`${req.method} ${u.pathname}`);
    const json = (status, data, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers }); res.end(JSON.stringify(data)); };
    if (u.pathname === '/api/orders' && req.method === 'POST') {
      if (broken) return json(500, { error: 'the order service is down' });
      const id = `A-${1000 + orders.size + 1}`; orders.set(id, { id, status: 'new', ...JSON.parse(body || '{}') }); return json(201, orders.get(id));
    }
    const one = u.pathname.match(/^\/api\/orders\/([\w-]+)$/);
    if (one && req.method === 'DELETE') { orders.delete(one[1]); res.writeHead(204); return res.end(); }
    if (one && req.method === 'GET') return orders.has(one[1]) ? json(200, orders.get(one[1])) : json(404, { error: 'no such order' });
    if (u.pathname === '/api/login') return json(200, { user: 'ana', access_token: 'tok_live_9f8e7d6c' }, { 'set-cookie': 'sid=s3ss10n; Path=/' });
    const page = u.pathname.match(/^\/orders\/([\w-]+)$/);
    const who = /sid=s3ss10n/.test(req.headers.cookie || '') ? 'Signed in as ana' : 'Not signed in';
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    if (page) { const o = orders.get(page[1]); return res.end(`<!doctype html><title>Order</title><p>${who}</p><h1>${o ? `Order ${o.id}: ${o.qty} × ${o.sku}` : 'No such order'}</h1>`); }
    res.end(`<!doctype html><title>Shop</title><p>${who}</p><h1>Shop</h1>`);
  });
}).listen(PORT);
const setBug = (on) => fetch(`http://localhost:${PORT}/__bug?set=${on ? 'on' : 'off'}`);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const s = state();
const base = `http://localhost:${PORT}`;
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: `${base}/`, locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
const api = (n, spec) => step(n, 'api-call', { url: null, value: JSON.stringify(spec) });
const says = (n, text) => step(n, 'assert-text-visible', { value: text });
let x = null;
try {
  const made = await must('POST', '/sessions', { projectId: s.projectId, title: 'api steps ' + Date.now(), metadata: { url: `${base}/` } }, s.token);
  const sessionId = made.session.id;
  await must('PUT', `/sessions/${sessionId}/actions`, { actions: [
    step(1, 'navigate'),
    says(2, 'Not signed in'),
    api(3, { method: 'POST', url: '/api/orders', body: '{"sku":"LINEN-1","qty":2}', checks: [{ field: 'status', op: 'equals', value: '201' }, { field: 'responseBody', path: '$.status', op: 'equals', value: 'new' }], remember: [{ name: 'ORDER_ID', path: '$.id' }] }),
    api(4, { method: 'POST', url: `${base}/api/login`, body: '{"user":"ana"}', checks: [{ field: 'responseBody', path: '$.access_token', op: 'exists' }] }),
    step(5, 'navigate', { url: `${base}/orders/{{ORDER_ID}}` }),
    says(6, 'Signed in as ana'),
    says(7, '2 × LINEN-1'),
    api(8, { method: 'DELETE', url: '/api/orders/{{ORDER_ID}}' }),
    api(9, { method: 'GET', url: '/api/orders/{{ORDER_ID}}', checks: [{ field: 'status', op: 'equals', value: '404' }] }),
  ] }, s.token);
  await must('PUT', `/sessions/${sessionId}/complete`, {}, s.token);
  const saved = (await must('GET', `/sessions/${sessionId}`, undefined, s.token));
  const types = (saved.actions || saved.session?.actions || []).map(a => a.action_type).join(',');
  check(types === 'navigate,assert-text-visible,api-call,api-call,navigate,assert-text-visible,assert-text-visible,api-call,api-call', `the steps are kept in the order they were written (${types})`);

  const kinds = (process.argv[2] || 'hosted,cli,browser').split(',');
  if (kinds.includes('browser')) x = await launchExt();
  const run = { hosted: () => runHosted(sessionId), cli: () => runCli(sessionId), browser: () => runBrowser(x, sessionId) };
  for (const w of kinds) {
    await setBug(false);
    const good = await run[w]();
    console.log(`${w}, the API answering: ${summary(good)}`);
    check(good.run.status === 'completed' && good.results.length === 9, `${w}: passes: an order is made, its page opened by the remembered id, the browser is signed in by the API, the order removed`);
    check(calls.join() === 'POST /api/orders,POST /api/login,DELETE /api/orders/A-1001,GET /api/orders/A-1001', `${w}: the calls the server saw, in order (${calls.join(', ')})`);
    const login = good.results.find(r => r.sequence === 4);
    check(login?.visual_comparison?.api === true && !JSON.stringify(login).includes('tok_live_9f8e7d6c'), `${w}: the token in the sign-in's answer is not on the run`);
    await setBug(true);
    const bad = await run[w]();
    console.log(`${w}, the order service down: ${summary(bad)}`);
    // (A run in the person's own browser keeps the sign-in of the run before it, so there
    // step 2 fails first: the call's own step is what is looked at.)
    const firstFail = bad.results.find(r => r.sequence === 3);
    check(bad.run.status === 'failed' && firstFail?.status === 'failed' && firstFail.error_message === 'The call POST /api/orders answered 500: its status should be 201 (it is 500); $.status in its answer should be “new” (it is not there)', `${w}: fails on the call, in words (${firstFail?.error_message})`);
    const later = bad.results.find(r => r.sequence === 5);
    check(later?.status === 'failed' && /ORDER_ID/.test(later.error_message || ''), `${w}: the step that needs the id that was never remembered says so (${(later?.error_message || '').slice(0, 90)})`);
  }
  await setBug(false);
  console.log('test', sessionId);
} finally { await x?.ctx.close().catch(() => {}); server.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
