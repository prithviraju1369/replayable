// "Force a server's answer" with the real engines: the page loads its orders from the
// server, then the test forces an error and an empty list, and turns it off again. The
// test is made through the API.
//   node forced.mjs [hosted,cli]      needs the dev stack (README.md)
import http from 'node:http';
import { state, must, runHosted, runCli, summary } from './lib.mjs';

const PORT = Number(process.env.QA_FORCED_PORT || 8964);
let asked = 0;
const PAGE = `<!doctype html><title>Orders</title><h1>Orders</h1><p id="out">nothing asked yet</p><button id="load">Load orders</button>
<script>
  document.getElementById('load').addEventListener('click', async () => {
    const out = document.getElementById('out');
    try { const r = await fetch('/api/orders'); const data = await r.json(); out.textContent = r.ok ? (data.orders.length ? data.orders.length + ' orders' : 'You have no orders yet') : 'Sorry: ' + data.error; }
    catch { out.textContent = 'Could not reach the shop'; }
  });
</script>`;
const server = http.createServer((req, res) => {
  if (req.url === '/__reset') { asked = 0; res.end('ok'); return; }
  if (req.url.startsWith('/api/orders')) { asked++; res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return res.end('{"orders":[1,2,3]}'); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(PAGE);
}).listen(PORT);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const s = state();
const base = `http://localhost:${PORT}`;
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: `${base}/`, locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
const click = (n) => step(n, 'click', { locatorType: 'css', locatorValues: ['#load'] });
const says = (n, text) => step(n, 'assert-text-visible', { value: text });
const force = (n, spec) => step(n, 'force-response', { url: null, value: JSON.stringify(spec) });
try {
  const made = await must('POST', '/sessions', { projectId: s.projectId, title: 'forced answers ' + Date.now(), metadata: { url: `${base}/` } }, s.token);
  await must('PUT', `/sessions/${made.session.id}/actions`, { actions: [
    step(1, 'navigate'), click(2), says(3, '3 orders'),
    force(4, { urlPattern: '/api/orders*', status: 503, body: '{"error":"the order service is down"}' }), click(5), says(6, 'Sorry: the order service is down'),
    force(7, { urlPattern: '/api/orders*', status: 200, body: '{"orders":[]}' }), click(8), says(9, 'You have no orders yet'),
    force(10, { urlPattern: '/api/orders*', answer: 'fail' }), click(11), says(12, 'Could not reach the shop'),
    force(13, { urlPattern: '/api/orders*', answer: 'off' }), click(14), says(15, '3 orders'),
  ] }, s.token);
  await must('PUT', `/sessions/${made.session.id}/complete`, {}, s.token);
  const run = { hosted: () => runHosted(made.session.id), cli: () => runCli(made.session.id) };
  for (const w of (process.argv[2] || 'hosted,cli').split(',')) {
    await fetch(`${base}/__reset`);
    const out = await run[w]();
    console.log(`${w}: ${summary(out)}`);
    check(out.run.status === 'completed' && out.results.length === 15, `${w}: the page shows the error, the empty list and the failed request the test forced, then the real orders again`);
    check(asked === 2, `${w}: the server was asked only when nothing was forced (${asked} times)`);
    const forced = out.results.filter(r => r.visual_comparison?.kind === 'forced');
    check(forced.length === 4 && forced.every(r => r.status === 'passed'), `${w}: each forcing step is a step of its own (${forced.length})`);
  }
} finally { server.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
