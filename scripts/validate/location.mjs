// Where the run's browser says it is, what the site may do without asking, and a browser
// taken offline for some steps (environment settings BROWSER_LOCATION / BROWSER_ALLOW and
// the `set-offline` step), with the real engines. The test is made through the API.
//   node location.mjs [hosted,cli]      needs the dev stack (README.md)
import http from 'node:http';
import { state, must, runHosted, runCli, summary } from './lib.mjs';

const PORT = Number(process.env.QA_LOCATION_PORT || 8956);
const PAGE = `<!doctype html><title>Store finder</title><h1>Store finder</h1>
<p id="where">asking…</p><p id="clip">?</p><p id="net">?</p><button id="ping">Ping</button>
<script>
  navigator.geolocation.getCurrentPosition(
    (p) => { document.getElementById('where').textContent = 'at ' + p.coords.latitude.toFixed(4) + ', ' + p.coords.longitude.toFixed(4); },
    (e) => { document.getElementById('where').textContent = 'no location (' + e.code + ')'; }, { timeout: 4000 });
  document.getElementById('ping').addEventListener('click', async () => {
    const out = document.getElementById('net');
    try { const r = await fetch('/ping?' + Date.now()); out.textContent = 'network ' + (r.ok ? 'answers' : 'refused'); } catch { out.textContent = 'network gone'; }
    try { await navigator.clipboard.writeText('copied by the page'); document.getElementById('clip').textContent = 'clipboard holds ' + await navigator.clipboard.readText(); } catch { document.getElementById('clip').textContent = 'clipboard refused'; }
  });
</script>`;
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/ping')) { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('pong'); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(PAGE);
}).listen(PORT);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const s = state();
const url = `http://localhost:${PORT}/`;
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url, locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
const click = (n) => step(n, 'click', { locatorType: 'css', locatorValues: ['#ping'] });
const says = (n, text) => step(n, 'assert-text-visible', { value: text });
async function makeTest(title, steps) {
  const made = await must('POST', '/sessions', { projectId: s.projectId, title: title + ' ' + Date.now(), metadata: { url } }, s.token);
  await must('PUT', `/sessions/${made.session.id}/actions`, { actions: steps }, s.token);
  await must('PUT', `/sessions/${made.session.id}/complete`, {}, s.token);
  return made.session.id;
}
try {
  const name = `Bengaluru ${Date.now().toString(36)}`;
  const env = (await must('POST', '/environments', { name }, s.token)).environment;
  await must('PUT', `/environments/${env.id}/variables/BROWSER_LOCATION`, { value: '12.9716, 77.5946', isSecret: false }, s.token);
  await must('PUT', `/environments/${env.id}/variables/BROWSER_ALLOW`, { value: 'clipboard', isSecret: false }, s.token);
  const placed = await makeTest('location', [step(1, 'navigate'), says(2, 'at 12.9716, 77.5946'), click(3), says(4, 'clipboard holds copied by the page'),
    step(5, 'set-offline', { value: 'on' }), click(6), says(7, 'network gone'), step(8, 'set-offline', { value: 'off' }), click(9), says(10, 'network answers')]);
  const bare = await makeTest('no location', [step(1, 'navigate'), says(2, 'no location (1)'), click(3), says(4, 'clipboard refused')]);
  const run = { hosted: (sid, envId) => runHosted(sid, envId ? { environmentId: envId } : {}), cli: (sid, envId) => runCli(sid, envId ? ['--env', name] : []) };
  for (const w of (process.argv[2] || 'hosted,cli').split(',')) {
    const there = await run[w](placed, env.id);
    console.log(`${w}, an environment with a location and the clipboard: ${summary(there)}`);
    check(there.run.status === 'completed' && there.results.length === 10, `${w}: the site reads the location and the clipboard without a question, loses the network for three steps and gets it back`);
    const off = there.results.find(r => r.sequence === 5);
    check(off?.status === 'passed' && off?.visual_comparison?.kind === 'offline', `${w}: the offline step is a step of its own (${off?.status})`);
    const none = await run[w](bare);
    console.log(`${w}, no environment: ${summary(none)}`);
    check(none.run.status === 'completed', `${w}: without the settings a run has no location and may not use the clipboard`);
  }
} finally { server.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
