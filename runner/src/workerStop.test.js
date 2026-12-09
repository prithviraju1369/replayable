// Stopping a worker: drain, hand back, deregister (worker.js), the runner's settings and
// stop sequence (pool.js), and pictures uploaded instead of left on a shared disk (evidence.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { startWorkerLoop } from './worker.js';
import { runnerSettings, createShutdown } from './pool.js';
import { makeUploadReporter, removeRunFolder } from './evidence.js';

function poolBackend({ jobs = [] } = {}) {
  const calls = [];
  const queue = [...jobs];
  const fetchImpl = async (url, init) => {
    const p = new URL(url).pathname;
    calls.push({ method: init.method, path: p, body: init.body, headers: init.headers });
    const json = (status, body) => ({ status, ok: status < 400, json: async () => body });
    if (p.endsWith('/workers/register')) return json(201, { ok: true, worker: { id: 'w1', kind: 'hosted', name: 'pool-1', org_id: null } });
    if (p.endsWith('/lease')) { const job = queue.shift(); return job ? json(200, { ok: true, job }) : { status: 204, ok: true, json: async () => null }; }
    return json(200, { ok: true });
  };
  return { fetchImpl, calls, paths: () => calls.map(c => c.path) };
}
const quiet = { log() {}, error() {} };

test('stopping: the stop signal ends leasing, the job in flight is finished and completed, and the worker deregisters', async () => {
  const b = poolBackend({ jobs: [{ id: 'j1', run_id: 'r1', attempts: 1, payload: {} }, { id: 'j2', run_id: 'r2', attempts: 1, payload: {} }] });
  const stop = new AbortController(), handBack = new AbortController();
  let finished = false;
  await startWorkerLoop({
    apiUrl: 'http://x', token: 'tok', kind: 'hosted', fetchImpl: b.fetchImpl, pollMs: 5, log: quiet,
    signal: stop.signal, handBackSignal: handBack.signal, deregisterOnExit: true,
    execute: async (_job, _api, { signal }) => { stop.abort(); await new Promise(r => setTimeout(r, 30)); finished = !signal.aborted; return { failed: false }; },
  });
  assert.equal(finished, true, 'the run was left to finish');
  const paths = b.paths();
  assert.ok(paths.includes('/api/workers/jobs/j1/complete'));
  assert.ok(!paths.some(p => p.includes('/release')), 'nothing was handed back');
  assert.ok(!paths.some(p => p.includes('/jobs/j2/')), 'the second job was never taken');
  assert.equal(paths.filter(p => p.endsWith('/lease')).length, 1);
  assert.equal(paths.at(-1), '/api/workers/w1/deregister');
});

test('stopping: when the hand-back signal fires the engine is aborted and the job is released with its fence, never completed', async () => {
  const b = poolBackend({ jobs: [{ id: 'j1', run_id: 'r1', attempts: 3, payload: {} }] });
  const stop = new AbortController(), handBack = new AbortController();
  await startWorkerLoop({
    apiUrl: 'http://x', token: 'tok', kind: 'hosted', fetchImpl: b.fetchImpl, pollMs: 5, log: quiet,
    signal: stop.signal, handBackSignal: handBack.signal, deregisterOnExit: true,
    // The engine's behaviour: it stops at the next step once the signal aborts and throws STALE_ATTEMPT.
    execute: (_job, _api, { signal }) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('superseded'), { code: 'STALE_ATTEMPT' })));
      stop.abort(); setTimeout(() => handBack.abort(), 20);
    }),
  });
  const release = b.calls.find(c => c.path === '/api/workers/jobs/j1/release');
  assert.ok(release, 'the job was released');
  assert.equal(release.headers['X-Job-Attempt'], '3');
  assert.equal(release.headers['X-Job-Id'], 'j1');
  assert.ok(!b.paths().includes('/api/workers/jobs/j1/complete'));
  assert.equal(b.paths().at(-1), '/api/workers/w1/deregister');
});

test('stopping: a job leased in the instant of the hand-back goes straight back without being started', async () => {
  const b = poolBackend({ jobs: [{ id: 'j1', run_id: 'r1', attempts: 1, payload: {} }] });
  const stop = new AbortController(), handBack = new AbortController();
  handBack.abort();
  let ran = false;
  const fetchImpl = async (url, init) => { const r = await b.fetchImpl(url, init); if (new URL(url).pathname.endsWith('/lease')) stop.abort(); return r; };
  await startWorkerLoop({ apiUrl: 'http://x', token: 'tok', kind: 'hosted', fetchImpl, pollMs: 5, log: quiet, signal: stop.signal, handBackSignal: handBack.signal, execute: async () => { ran = true; } });
  assert.equal(ran, false);
  assert.ok(b.paths().includes('/api/workers/jobs/j1/release'));
  assert.ok(!b.paths().includes('/api/workers/jobs/j1/start'));
  assert.ok(!b.paths().some(p => p.endsWith('/deregister')), 'deregistration is opt-in');
});

test('stopping: an engine failure that is not the hand-back still fails the job', async () => {
  const b = poolBackend({ jobs: [{ id: 'j1', run_id: 'r1', attempts: 1, payload: {} }] });
  const stop = new AbortController(), handBack = new AbortController();
  await startWorkerLoop({ apiUrl: 'http://x', token: 'tok', fetchImpl: b.fetchImpl, pollMs: 5, log: quiet, signal: stop.signal, handBackSignal: handBack.signal,
    execute: async () => { stop.abort(); handBack.abort(); throw new Error('browser crashed'); } });
  assert.deepEqual(JSON.parse(b.calls.find(c => c.path === '/api/workers/jobs/j1/complete').body), { status: 'failed', error: 'browser crashed' });
  assert.ok(!b.paths().some(p => p.includes('/release')));
});

test('an idle worker stops at once on the stop signal instead of sleeping out its poll', async () => {
  const b = poolBackend();
  const stop = new AbortController();
  const started = Date.now();
  setTimeout(() => stop.abort(), 30);
  await startWorkerLoop({ apiUrl: 'http://x', token: 'tok', fetchImpl: b.fetchImpl, pollMs: 60000, log: quiet, signal: stop.signal, execute: async () => {} });
  assert.ok(Date.now() - started < 2000);
});

// ---- pool.js ----
test('runner settings: today\'s behaviour unless told otherwise', () => {
  const d = runnerSettings({ HOSTNAME: 'box' });
  assert.deepEqual(d, { evidence: 'shared', slots: 2, name: 'box', drainSeconds: 8, pollMs: 2000, agentCloud: true, agentSlots: 1 });
  const r = runnerSettings({ RUNNER_EVIDENCE: 'Upload', WORKER_CONCURRENCY: '3', RUNNER_NAME: 'i-0abc', AGENT_CLOUD: 'off', DRAIN_TIMEOUT_SECONDS: '90', WORKER_POLL_MS: '500' });
  assert.deepEqual(r, { evidence: 'upload', slots: 3, name: 'i-0abc', drainSeconds: 90, pollMs: 500, agentCloud: false, agentSlots: 1 });
  assert.equal(runnerSettings({ RUNNER_EVIDENCE: 'upload' }).drainSeconds, 600);
  assert.equal(runnerSettings({ RUNNER_EVIDENCE: 'something' }).evidence, 'shared');
  assert.equal(runnerSettings({ WORKER_CONCURRENCY: '0' }).slots, 2);
});

function shutdownRig({ drainMs = 1000 } = {}) {
  const stop = new AbortController(), handBack = new AbortController();
  const timers = [], exits = [], events = [];
  let idle; const whenIdle = () => new Promise(r => { idle = r; });
  const shutdown = createShutdown({ drainMs, stop, handBack, whenIdle, onDrainStart: () => events.push('draining'), exit: (c) => exits.push(c), log: quiet, setTimer: (fn, ms) => { timers.push({ fn, ms }); return {}; } });
  return { stop, handBack, timers, exits, events, shutdown, idle: () => idle() };
}

test('shutdown: first signal stops leasing and waits; idle → exit 0 without handing anything back', async () => {
  const r = shutdownRig();
  r.shutdown('SIGTERM');
  assert.equal(r.stop.signal.aborted, true); assert.equal(r.handBack.signal.aborted, false);
  assert.deepEqual(r.events, ['draining']); assert.equal(r.timers[0].ms, 1000);
  r.idle(); await new Promise(s => setImmediate(s));
  assert.deepEqual(r.exits, [0]);
});

test('shutdown: when the drain time is up the work is handed back; a second signal does it at once; never idle → exit 1', async () => {
  const a = shutdownRig();
  a.shutdown('SIGTERM'); a.timers[0].fn();
  assert.equal(a.handBack.signal.aborted, true);
  a.timers[1].fn(); assert.deepEqual(a.exits, [1]);
  const b = shutdownRig();
  b.shutdown('SIGTERM'); assert.equal(b.handBack.signal.aborted, false);
  b.shutdown('SIGTERM'); assert.equal(b.handBack.signal.aborted, true);
  const c = shutdownRig({ drainMs: 0 });
  c.shutdown('SIGINT'); assert.equal(c.handBack.signal.aborted, true);
});

// ---- evidence.js ----
function shotDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-evid-'));
  const runId = '0b0f6a52-1c1c-4b1a-9d51-3a1f4e7b9c10';
  fs.mkdirSync(path.join(dir, runId));
  fs.writeFileSync(path.join(dir, runId, 'step-001.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5]));
  return { dir, runId, rel: `${runId}/step-001.png` };
}

test('upload reporter (hosted): the picture is uploaded, the result keeps storage "runner" and the stored path, the local file is removed', async () => {
  const { dir, runId, rel } = shotDir();
  const sent = [], uploads = [];
  const api = { uploadScreenshot: async (jobId, filename, buf, type) => { uploads.push({ jobId, filename, n: buf.length, type }); return { key: `${runId}/${filename}`, url: `/api/screenshots/${runId}/${filename}` }; }, stepResult: async (id, r) => sent.push(r), runStatus: async () => 'st', networkLog: async () => 'nl' };
  const rep = makeUploadReporter({ api, jobId: 'j1', dir, storage: 'runner', removeLocal: true, log: quiet });
  await rep.stepResult(runId, { sequence: 1, status: 'passed', screenshotPath: rel });
  await rep.stepResult(runId, { sequence: 2, status: 'passed', screenshotPath: null });
  assert.deepEqual(uploads, [{ jobId: 'j1', filename: 'step-001.png', n: 9, type: 'image/png' }]);
  assert.equal(sent[0].screenshotPath, rel); assert.equal(sent[0].screenshotStorage, undefined); assert.equal(sent[0].screenshotUrl, undefined);
  assert.equal(fs.existsSync(path.join(dir, rel)), false);
  assert.equal(await rep.runStatus(runId, 'completed'), 'st'); assert.equal(await rep.networkLog(runId, {}), 'nl');
  removeRunFolder(dir, runId); assert.equal(fs.existsSync(path.join(dir, runId)), false);
  removeRunFolder(dir, '../x');   // not a run id: nothing happens
});

test('upload reporter: a transient failure is retried; a final failure reports the step without a picture; a lost lease stops the engine', async () => {
  const { dir, runId, rel } = shotDir();
  const sent = []; let n = 0;
  const flaky = { uploadScreenshot: async () => { n += 1; if (n < 3) throw Object.assign(new Error('502'), { status: 502 }); return { key: rel, url: 'u' }; }, stepResult: async (id, r) => sent.push(r) };
  await makeUploadReporter({ api: flaky, jobId: 'j', dir, storage: 'runner', tries: 3, log: quiet, sleepImpl: async () => {} }).stepResult(runId, { sequence: 1, screenshotPath: rel });
  assert.equal(n, 3); assert.equal(sent[0].screenshotPath, rel);
  const down = { uploadScreenshot: async () => { throw Object.assign(new Error('400 not an image'), { status: 400 }); }, stepResult: async (id, r) => sent.push(r) };
  await makeUploadReporter({ api: down, jobId: 'j', dir, storage: 'runner', tries: 3, log: quiet }).stepResult(runId, { sequence: 2, status: 'failed', screenshotPath: rel });
  assert.equal(sent[1].screenshotPath, null); assert.equal(sent[1].status, 'failed');
  const stale = { uploadScreenshot: async () => { throw Object.assign(new Error('stale'), { status: 409, code: 'STALE_ATTEMPT' }); }, stepResult: async () => { throw new Error('must not report'); } };
  await assert.rejects(makeUploadReporter({ api: stale, jobId: 'j', dir, tries: 3, log: quiet }).stepResult(runId, { sequence: 3, screenshotPath: rel }), { code: 'STALE_ATTEMPT' });
});

test('upload reporter (CLI cloud evidence): storage "cloud" with the answered URL; a failed upload falls back to what the caller says', async () => {
  const { dir, runId, rel } = shotDir();
  const sent = [];
  const ok = { uploadScreenshot: async () => ({ key: rel, url: '/api/screenshots/x' }), stepResult: async (id, r) => sent.push(r) };
  await makeUploadReporter({ api: ok, jobId: 'j', dir, log: quiet }).stepResult(runId, { sequence: 1, screenshotPath: rel });
  assert.equal(sent[0].screenshotStorage, 'cloud'); assert.equal(sent[0].screenshotUrl, '/api/screenshots/x');
  assert.equal(fs.existsSync(path.join(dir, rel)), true, 'the CLI keeps its copy');
  const bad = { uploadScreenshot: async () => { throw Object.assign(new Error('403 plan'), { status: 403 }); }, stepResult: async (id, r) => sent.push(r) };
  await makeUploadReporter({ api: bad, jobId: 'j', dir, log: quiet, onUploadFailed: (_e, { filename }) => ({ screenshotStorage: 'device', screenshotUrl: `http://localhost:1/${filename}` }) }).stepResult(runId, { sequence: 2, screenshotPath: rel });
  assert.equal(sent[1].screenshotStorage, 'device'); assert.equal(sent[1].screenshotUrl, 'http://localhost:1/step-001.png');
});

test('upload reporter: storage full → the step is reported with "full" and no picture, never a copy elsewhere', async () => {
  const { dir, runId, rel } = shotDir();
  const sent = [], said = [];
  const full = { uploadScreenshot: async () => { throw Object.assign(new Error('The screenshot storage of this organization is full'), { status: 402, code: 'STORAGE_FULL' }); }, stepResult: async (id, r) => sent.push(r) };
  const rep = makeUploadReporter({ api: full, jobId: 'j', dir, tries: 3, sleepImpl: async () => {}, log: { log() {}, error: (m) => said.push(m) },
    onUploadFailed: () => ({ screenshotStorage: 'device', screenshotUrl: 'http://localhost:1/x.png' }) });
  await rep.stepResult(runId, { sequence: 1, status: 'passed', screenshotPath: rel });
  await rep.stepResult(runId, { sequence: 2, status: 'failed', screenshotPath: rel });
  for (const r of sent) { assert.equal(r.screenshotStorage, 'full'); assert.equal(r.screenshotPath, null); assert.equal(r.screenshotUrl, undefined); }
  assert.equal(sent[1].status, 'failed', 'the verdict is untouched');
  assert.equal(said.length, 1, 'said once a run');
});
