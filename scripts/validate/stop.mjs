// Stop (backend services/stopService.js) with real browsers: how long the page of a stopped test lives
// on, and that nothing of a stopped batch opens a page afterwards.
//   node stop.mjs [hosted,cli]      needs the dev stack (README.md); own page on :8986; about a minute
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { state, must, cli, sleep, API } from './lib.mjs';

const PORT = 8986, where = (process.argv[2] || 'hosted,cli').split(',');
// Every open page says it is alive five times a second, under the name of its test.
const seen = new Map();
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), who = u.searchParams.get('t');
  if (u.pathname === '/alive') { seen.set(who, Date.now()); res.end('ok'); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(`<!doctype html><title>Slow shop</title><h1>Slow shop</h1><script>const say=()=>fetch('/alive?t=${encodeURIComponent(who || '')}').catch(()=>{});say();setInterval(say,200)</script>`);
}).listen(PORT);
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const s = state(), stamp = Date.now().toString(36);
const startHosted = async (id) => (await must('POST', `/sessions/${id}/run`, { execution: 'hosted' }, s.token)).run.id;
const until = async (fn, ms = 45000, every = 50) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(every); } return false; };
// One step that takes 40 seconds: Stop has to end it in the middle.
async function slowTest(name, tags) {
  const url = `http://localhost:${PORT}/shop?t=${name}`;
  const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url, locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
  const { session } = await must('POST', '/sessions', { projectId: s.projectId, title: name, metadata: { url } }, s.token);
  await must('PUT', `/sessions/${session.id}/actions`, { actions: [step(1, 'navigate'), step(2, 'wait', { value: '40000' }), step(3, 'assert-text-visible', { value: 'Slow shop' })] }, s.token);
  await must('PUT', `/sessions/${session.id}/complete`, {}, s.token);
  if (tags) await must('PATCH', `/sessions/${session.id}`, { tags }, s.token);
  return session.id;
}
// Quiet since: no page of these names has said anything for a second.
const closedAfter = async (names, t0) => { await until(() => names.every(n => !seen.has(n) || Date.now() - seen.get(n) > 1000), 60000); return Math.max(0, ...names.filter(n => seen.has(n)).map(n => seen.get(n) - t0)); };
try {
  // The page is on this computer (localhost), so a batch waits for a computer of the workspace, never the cloud: this is one.
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const computer = spawn(process.execPath, [`--env-file=${root}.env`, `${root}cli/src/index.js`, 'worker', '--worker-key', s.workerKey, '--api-url', API, '--concurrency', '2'], { cwd: root, stdio: 'ignore' });
  try {
  // A batch: more tests than run at once.
  const tag = `stop-${stamp}`, names = Array.from({ length: 6 }, (_, i) => `stop-batch-${i}-${stamp}`);
  await Promise.all(names.map(n => slowTest(n, [tag])));
  const started = await must('POST', '/runs/batch', { tag, asRecorded: true, execution: 'hosted' }, s.token), batchId = started.batchId || started.batch?.id;
  check(await until(() => names.some(n => seen.has(n) && Date.now() - seen.get(n) < 500)), 'batch: a test of it is running');
  const open = names.filter(n => seen.has(n)).length, t0 = Date.now();
  const out = await must('POST', `/runs/batch/${batchId}/stop`, {}, s.token), answered = Date.now() - t0;
  const took = await closedAfter(names, t0);
  check(out.stopped === 6, `batch: ${out.stopped} of 6 stopped in ${answered} ms (${open} had a page open)`);
  check(took < 8000, `batch: the last page closed ${(took / 1000).toFixed(1)} s after Stop`);
  await sleep(6000);
  check(names.filter(n => seen.has(n) && seen.get(n) > t0 + 8000).length === 0 && names.filter(n => seen.has(n)).length <= open + 1, 'batch: no other test opened a page afterwards');
  const b = await must('GET', `/runs/batch/${batchId}`, undefined, s.token);
  check(b.batch.status === 'failed' && !!b.batch.stopped_at && b.runs.every(r => r.status === 'skipped'), 'batch: over, every run stopped');
  } finally { computer.kill('SIGINT'); }
  for (const w of where) {
    const name = `stop-${w}-${stamp}`, id = await slowTest(name);
    const before = (await must('GET', `/runs?sessionId=${id}`, undefined, s.token)).runs.length;
    const going = w === 'cli' ? cli(['run', id, '--worker-key', s.workerKey, '--api-url', API, '--evidence', 'device']) : null;
    if (w === 'hosted') await startHosted(id);
    let run = null;
    await until(async () => { run = (await must('GET', `/runs?sessionId=${id}`, undefined, s.token)).runs[before]; return run && seen.has(name) && (await must('GET', `/runs/${run.id}`, undefined, s.token)).run.result_count >= 1; }, 45000, 500);
    const t0 = Date.now(), out = await must('POST', `/runs/${run.id}/stop`, {}, s.token), answered = Date.now() - t0;
    const row = (await must('GET', `/runs/${run.id}`, undefined, s.token)).run;
    check(out.stopped === 1 && row.status === 'skipped' && !!row.stopped_at, `${w}: over on the platform (${answered} ms), ${row.result_count} step kept`);
    const took = await closedAfter([name], t0);
    check(took < 8000, `${w}: its browser closed ${(took / 1000).toFixed(1)} s after Stop, in the middle of a 40 s step`);
    if (going) { const r = await going; check(r.code === 1 && /stopped in the dashboard/.test(r.out), `cli: ends by itself with code ${r.code} and says why`); }
  }
  // The place is free: another test begins right away.
  const free = `stop-next-${stamp}`, t1 = Date.now(), next = await startHosted(await slowTest(free));
  check(await until(() => seen.has(free), 20000), `the next test had its page after ${((Date.now() - t1) / 1000).toFixed(1)} s`);
  await must('POST', `/runs/${next}/stop`, {}, s.token);
} finally { server.close(); }
console.log(failed ? `${failed} FAILED` : 'all passed'); process.exit(failed ? 1 : 0);
