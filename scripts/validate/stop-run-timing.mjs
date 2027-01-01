// "Run in this browser", Stop pressed on the page's bar early in a long test: how long the
// bar says "Stopping the test…" and when it leaves.   node stop-run-timing.mjs [steps]   (own page on :8982)
import http from 'http';
import { launchExt, startRecording, stopRecording, sleep, must, state } from './lib.mjs';
const N = Number(process.argv[2]) || 60;
const srv = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>Counter</title><button id="b" onclick="n.textContent=+n.textContent+1">Add one</button> <button id="c" onclick="n.textContent=+n.textContent-1">Take one</button> <span id="n">0</span>'); }).listen(8982);
const x = await launchExt(); const page = await x.ctx.newPage();
await page.goto('http://localhost:8982/');
await startRecording(x, page, `Long test ${N} ` + Date.now());
for (let i = 0; i < N; i++) { await page.click(i % 2 ? "#c" : "#b"); await sleep(120); }
const r = await stopRecording(x, page); console.log('recorded', r.sessionId, JSON.stringify(r.stop).slice(0, 80));
let run = await x.send({ type: 'START_BROWSER_RUN', sessionId: r.sessionId });
if (run?.needsConfirm) run = await x.send({ type: 'START_BROWSER_RUN', sessionId: r.sessionId, confirmedHosts: run.hosts });
if (!run?.runId) throw new Error('START_BROWSER_RUN ' + JSON.stringify(run));
let tab = null; for (let i = 0; i < 100 && !tab; i++) { tab = x.ctx.pages().find(p => p !== page && p.url().startsWith('http://localhost:8982')); if (!tab) await sleep(100); }
await tab.waitForSelector('#qa-capture-replay-banner', { state: 'attached', timeout: 20000 });
await tab.waitForFunction(() => /step [3-9] of/.test(document.querySelector('#qa-capture-replay-banner')?.textContent || ''), null, { timeout: 30000 });
const t0 = Date.now(); const seen = []; let last = null; let serverDone = null;
await tab.evaluate(() => [...document.querySelectorAll('#qa-capture-replay-banner button')].find(b => b.textContent === 'Stop').click());
while (Date.now() - t0 < 60000) {
  const s = await tab.evaluate(() => { const b = document.querySelector('#qa-capture-replay-banner'); return b ? b.firstChild.textContent.slice(0, 80) : 'no bar'; }).catch(() => 'page busy');
  if (s !== last) { seen.push(`${((Date.now() - t0) / 1000).toFixed(1)}s  ${s}`); last = s; }
  if (serverDone == null) { const g = await must('GET', `/runs/${run.runId}`, undefined, state().token).catch(() => null); const st = (g?.run || g)?.status; if (st === 'failed' || st === 'completed') serverDone = Date.now() - t0; }
  if (s === 'no bar' && serverDone != null) break;
  await sleep(100);
}
console.log(seen.join('\n')); console.log(`run closed on the server after ${(serverDone / 1000).toFixed(1)}s`);
const res = await must('GET', `/runs/${run.runId}/results`, undefined, state().token); const rows = res.results || res; const by = {}; for (const q of rows) by[q.status] = (by[q.status] || 0) + 1;
console.log('steps reported:', rows.length, JSON.stringify(by));
await x.ctx.close(); srv.close(); process.exit(0);
