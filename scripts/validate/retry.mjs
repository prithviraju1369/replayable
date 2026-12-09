// A failed test is tried again when the test asks for it (backend lib/runRetry.js), with
// the real engines: a page whose button is missing on the first visit and there on the
// second. The test is made through the API (nothing here is about recording).
//   node retry.mjs [hosted,cli]      needs the dev stack (README.md)
import http from 'node:http';
import { state, must, call, runHosted, runCli, summary } from './lib.mjs';

const PORT = Number(process.env.QA_RETRY_PORT || 8954);
// How many visits show no button before it is there: set between runs with /__miss?n=.
let miss = 0, visits = 0;
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__miss') { miss = Number(u.searchParams.get('n')) || 0; visits = 0; res.end('ok'); return; }
  if (u.pathname !== '/shop') { res.writeHead(404); res.end('not found'); return; }
  visits++;
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(`<!doctype html><title>Shop</title><h1>Linen shirt</h1>${visits > miss ? '<button id="buy">Buy</button>' : '<p>Loading the shop…</p>'}`);
}).listen(PORT);
const setMiss = (n) => fetch(`http://localhost:${PORT}/__miss?n=${n}`);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const s = state();
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: `http://localhost:${PORT}/shop`, locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
try {
  const made = await must('POST', '/sessions', { projectId: s.projectId, title: 'retry ' + Date.now(), metadata: { url: `http://localhost:${PORT}/shop` } }, s.token);
  const sessionId = made.session.id;
  await must('PUT', `/sessions/${sessionId}/actions`, { actions: [step(1, 'navigate'), step(2, 'assert-element-visible', { locatorType: 'css', locatorValues: ['#buy'] })] }, s.token);
  await must('PUT', `/sessions/${sessionId}/complete`, {}, s.token);
  const run = { hosted: () => runHosted(sessionId), cli: () => runCli(sessionId) };
  const page = async (id) => (await must('GET', `/runs/${id}`, undefined, s.token)).run;

  for (const w of (process.argv[2] || 'hosted,cli').split(',')) {
    await must('PATCH', `/sessions/${sessionId}`, { retries: 0 }, s.token);
    await setMiss(1);
    const plain = await run[w]();
    console.log(`${w}, no retry asked, the button missing on the first visit: ${summary(plain)}`);
    check(plain.run.status === 'failed' && !(await page(plain.run.id)).retried, `${w}: a test that does not ask fails at once`);

    await must('PATCH', `/sessions/${sessionId}`, { retries: 1 }, s.token);
    await setMiss(1);
    const flaky = await run[w]();
    console.log(`${w}, one more try asked, the button missing on the first visit: ${summary(flaky)}`);
    const p = await page(flaky.run.id);
    check(flaky.run.status === 'completed' && flaky.results.length === 2 && flaky.results.every(r => r.status === 'passed'), `${w}: passes, and the results are the second try's alone (${flaky.results.map(r => r.status).join(', ')})`);
    check(p.retried?.length === 1 && p.retried[0].try === 1 && p.retried[0].of === 2 && p.retried[0].sequence === 2, `${w}: the run notes the failed try (${JSON.stringify(p.retried?.[0] || null).slice(0, 220)})`);
    check(visits === 2, `${w}: the page was visited twice, so the second try began at the first step (${visits})`);
    if (w === 'hosted') check(p.retried?.[0]?.on === 'cloud' && p.retried[0].cloudMinutes >= 0.1, `hosted: the failed try's cloud minutes are kept (${p.retried?.[0]?.cloudMinutes})`);

    await setMiss(5);
    const broken = await run[w]();
    console.log(`${w}, one more try asked, the button never there: ${summary(broken)}`);
    const b = await page(broken.run.id);
    check(broken.run.status === 'failed' && b.retried?.length === 1 && visits === 2, `${w}: fails after its two tries, not more (${b.retried?.length} noted, ${visits} visits)`);
  }
  console.log('test', sessionId);
} finally { server.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
