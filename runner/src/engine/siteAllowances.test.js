// Where the run's browser says it is, what the site may do without asking, and a browser
// taken offline for some steps: in a real browser, through the whole run loop.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
process.env.SCREENSHOTS_DIR = path.join(os.tmpdir(), `qa-allowances-${process.pid}`);
const { executeJob, launchOptionsFor, FAKE_MEDIA_ARGS } = await import('./testExecutor.js');
const { siteAllowances, refusedAllowancesNote, grantAllowances } = await import('./browserIdentity.js');

const PAGE = `<!doctype html><title>Store finder</title>
<p id="where">asking…</p><p id="notify">?</p><p id="clip">?</p><p id="cam">?</p><p id="net">?</p>
<button id="ping">Ping</button>
<script>
  navigator.geolocation.getCurrentPosition(
    (p) => { document.getElementById('where').textContent = 'at ' + p.coords.latitude.toFixed(4) + ', ' + p.coords.longitude.toFixed(4); },
    (e) => { document.getElementById('where').textContent = 'no location (' + e.code + ')'; }, { timeout: 4000 });
  navigator.permissions.query({ name: 'notifications' }).then(s => { document.getElementById('notify').textContent = 'notifications ' + s.state; }, () => { document.getElementById('notify').textContent = 'notifications unknown'; });
  document.getElementById('ping').addEventListener('click', async () => {
    const out = document.getElementById('net');
    try { const r = await fetch('/ping?' + Date.now()); out.textContent = 'network ' + (r.ok ? 'answers' : 'refused'); } catch { out.textContent = 'network gone'; }
    try { await navigator.clipboard.writeText('copied by the page'); document.getElementById('clip').textContent = 'clipboard holds ' + await navigator.clipboard.readText(); } catch (e) { document.getElementById('clip').textContent = 'clipboard refused'; }
    try { const s = await navigator.mediaDevices.getUserMedia({ video: true }); document.getElementById('cam').textContent = 'camera gives ' + s.getVideoTracks().length + ' picture'; s.getTracks().forEach(t => t.stop()); } catch (e) { document.getElementById('cam').textContent = 'camera refused'; }
  });
</script>`;
let server, base;
before(async () => {
  server = http.createServer((req, res) => {
    if (req.url.startsWith('/ping')) { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('pong'); return; }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://localhost:${server.address().port}`;   // localhost: a place the browser trusts with a location and a camera
});
after(() => new Promise(r => server.close(r)));

const says = (text) => ({ action_type: 'assert-text-visible', value: text });
async function run(steps, browserSettings) {
  const actions = [{ action_type: 'navigate', url: `${base}/` }, ...steps].map((a, i) => ({ id: `s${i + 1}`, sequence: i + 1, ...a }));
  const results = []; const statuses = [];
  const out = await executeJob({ runId: `allow-${Math.random().toString(36).slice(2)}`, actions, variables: {}, ...(browserSettings ? { browserSettings } : {}) }, {
    reporter: { stepResult: async (_r, res) => { results.push(res); }, runStatus: async (_r, s, extra) => { statuses.push({ s, extra }); }, networkLog: async () => {} },
  });
  return { out, results, statuses, failures: results.filter(r => r.status !== 'passed').map(r => `${r.sequence}: ${r.errorMessage}`) };
}

test('what the environment asks for becomes what the browser is given', () => {
  assert.deepEqual(siteAllowances(null), { allow: [], fakeMedia: false });
  assert.deepEqual(siteAllowances({ geolocation: { latitude: 12.9716, longitude: 77.5946 }, allow: ['location', 'clipboard'] }),
    { geolocation: { latitude: 12.9716, longitude: 77.5946, accuracy: 20 }, allow: ['location', 'clipboard'], fakeMedia: false });
  assert.deepEqual(siteAllowances({ geolocation: { latitude: 120, longitude: 0 }, allow: ['camera', 'fly'] }), { allow: ['camera'], fakeMedia: true }, 'a place that is not on the globe and a word that is not an allowance are dropped');
  assert.equal(refusedAllowancesNote([]), null);
  assert.equal(refusedAllowancesNote(['clipboard']), 'This browser could not be given the clipboard, which the environment allows. Chrome can.');
  assert.equal(refusedAllowancesNote(['clipboard', 'camera', 'microphone']), 'This browser could not be given the clipboard, the camera and the microphone, which the environment allows. Chrome can.');
  // A stand-in camera only for a run that asks: every other run's browser starts as it always did.
  assert.deepEqual(launchOptionsFor('chromium', { env: {} }).args, []);
  assert.deepEqual(launchOptionsFor('chromium', { env: {}, fakeMedia: true }).args, FAKE_MEDIA_ARGS);
  assert.equal(launchOptionsFor('firefox', { env: {}, fakeMedia: true }).args, undefined);
});

test('a browser engine that does not know an allowance says which, and the others are still given', async () => {
  const given = [];
  const context = { grantPermissions: async ([name]) => { if (name.startsWith('clipboard')) throw new Error('Unknown permission: ' + name); given.push(name); } };
  assert.deepEqual(await grantAllowances(context, ['location', 'clipboard', 'notifications']), ['clipboard']);
  assert.deepEqual(given, ['geolocation', 'notifications']);
});

test('a run has no location and allows nothing unless its environment says so', async () => {
  // Notifications are not granted (the browser would ask, and nobody is there to answer).
  const { failures } = await run([says('no location (1)'), { action_type: 'assert-text-not-visible', value: 'notifications granted' }, { action_type: 'click', locator_value_1: '#ping' }, says('network answers'), says('clipboard refused'), says('camera refused')]);
  assert.deepEqual(failures, []);
});

test('with a location and allowances the site gets them without a question', async () => {
  const { failures, statuses } = await run(
    [says('at 12.9716, 77.5946'), says('notifications granted'), { action_type: 'click', locator_value_1: '#ping' }, says('clipboard holds copied by the page'), says('camera gives 1 picture')],
    { geolocation: { latitude: 12.9716, longitude: 77.5946 }, allow: ['location', 'notifications', 'clipboard', 'camera'] });
  assert.deepEqual(failures, []);
  assert.equal(statuses.some(x => x.extra?.grid?.note), false, 'Chrome can be given all of them: nothing to say');
});

test('offline for some steps: the page that is open stays, its requests fail, and the network comes back', async () => {
  const { failures, results } = await run([
    { action_type: 'click', locator_value_1: '#ping' }, says('network answers'),
    { action_type: 'set-offline', value: 'on' },
    { action_type: 'click', locator_value_1: '#ping' }, says('network gone'), says('Ping'),
    { action_type: 'set-offline', value: 'off' },
    { action_type: 'click', locator_value_1: '#ping' }, says('network answers'),
  ]);
  assert.deepEqual(failures, []);
  assert.deepEqual(results.filter(r => r.visualComparison?.kind === 'offline').map(r => r.visualComparison.offline), [true, false]);
});
