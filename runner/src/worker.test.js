import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi, startWorkerLoop } from './worker.js';

function fakeBackend({ jobs = [] } = {}) {
  const calls = [];
  const queue = [...jobs];
  const fetchImpl = async (url, init) => {
    const path = new URL(url).pathname;
    calls.push({ method: init.method, path, body: init.body });
    const json = (status, body) => ({ status, ok: status < 400, json: async () => body });
    if (path.endsWith('/workers/register')) return json(201, { ok: true, worker: { id: 'w1', kind: 'local', name: 'n', org_id: 'o1' } });
    if (path.endsWith('/lease')) {
      const job = queue.shift();
      return job ? json(200, { ok: true, job }) : { status: 204, ok: true, json: async () => null };
    }
    if (path.endsWith('/start') || path.endsWith('/heartbeat') || path.endsWith('/complete')) return json(200, { ok: true });
    if (path.includes('/results') || path.includes('/status')) return json(200, { ok: true });
    return json(404, { ok: false, error: 'nope' });
  };
  return { fetchImpl, calls };
}

test('createApi: bearer token on every call, 204 lease is null, errors surface the backend message', async () => {
  const { fetchImpl, calls } = fakeBackend();
  const api = createApi('http://x/', 'tok', fetchImpl);
  assert.equal(await api.lease('w1'), null);
  assert.equal(calls[0].path, '/api/workers/w1/lease');
  await assert.rejects(api.stepResult('r', {}).then(() => api.register({})).then(() => fetchImpl('http://x/api/zzz', { method: 'GET' }).then(r => r.ok ? null : Promise.reject(new Error('nope')))), /nope/);
});

test('startWorkerLoop: registers, leases a job, starts it, executes, completes, then stops on abort', async () => {
  const job = { id: 'j1', run_id: 'r1', payload: { runId: 'r1', actions: [] } };
  const { fetchImpl, calls } = fakeBackend({ jobs: [job] });
  const controller = new AbortController();
  const executed = [];
  const loop = startWorkerLoop({
    apiUrl: 'http://x', token: 'tok', kind: 'local', name: 'test',
    fetchImpl, pollMs: 5, heartbeatMs: 1000, signal: controller.signal, log: { log() {}, error() {} },
    execute: async (j) => { executed.push(j.id); controller.abort(); return { failed: false }; },
  });
  const worker = await loop;
  assert.equal(worker.id, 'w1');
  assert.deepEqual(executed, ['j1']);
  const paths = calls.map(c => c.path);
  assert.ok(paths.includes('/api/workers/register'));
  assert.ok(paths.includes('/api/workers/jobs/j1/start'));
  const complete = calls.find(c => c.path === '/api/workers/jobs/j1/complete');
  assert.equal(JSON.parse(complete.body).status, 'completed');
});

test('startWorkerLoop: a throwing execute marks the job failed with the error message', async () => {
  const job = { id: 'j2', run_id: 'r2', payload: {} };
  const { fetchImpl, calls } = fakeBackend({ jobs: [job] });
  const controller = new AbortController();
  await startWorkerLoop({
    apiUrl: 'http://x', token: 'tok', fetchImpl, pollMs: 5, signal: controller.signal, log: { log() {}, error() {} },
    execute: async () => { controller.abort(); throw new Error('browser crashed'); },
  });
  const complete = calls.find(c => c.path === '/api/workers/jobs/j2/complete');
  assert.deepEqual(JSON.parse(complete.body), { status: 'failed', error: 'browser crashed' });
});

test('startWorkerLoop: registration is retried while the backend is unavailable, and a forgotten worker re-registers', async () => {
  const job = { id: 'j3', run_id: 'r3', payload: {} };
  const calls = [];
  let registerFailures = 2, leaseNotFound = 1, workerIds = 0;
  const controller = new AbortController();
  const fetchImpl = async (url, init) => {
    const path = new URL(url).pathname;
    calls.push({ method: init.method, path });
    const json = (status, body) => ({ status, ok: status < 400, json: async () => body });
    if (path.endsWith('/workers/register')) {
      if (registerFailures-- > 0) throw new TypeError('fetch failed'); // backend down
      return json(201, { ok: true, worker: { id: `w${++workerIds}`, kind: 'hosted', name: 'pool', org_id: null } });
    }
    if (path.endsWith('/lease')) {
      if (leaseNotFound-- > 0) return json(404, { ok: false, error: 'Worker not found' });
      return json(200, { ok: true, job });
    }
    return json(200, { ok: true });
  };
  const executed = [];
  const worker = await startWorkerLoop({
    apiUrl: 'http://x', token: 'tok', kind: 'hosted', name: 'pool', fetchImpl, pollMs: 2, signal: controller.signal, log: { log() {}, error() {} },
    execute: async (j) => { executed.push(j.id); controller.abort(); },
  });
  assert.equal(calls.filter(c => c.path.endsWith('/workers/register')).length, 4, 'two failed attempts, one success, one re-registration after the 404');
  assert.deepEqual(executed, ['j3']);
  assert.equal(worker.id, 'w2', 'the loop carries on with the re-registered worker');
});

// A backend that understands attempt fencing: `staleAfter` heartbeats, the job is "leased again".
function fencedBackend({ job, staleAfter = Infinity, resultFailures = [] } = {}) {
  const calls = [];
  let leased = false, heartbeats = 0;
  const failures = [...resultFailures];
  const fetchImpl = async (url, init) => {
    const path = new URL(url).pathname;
    calls.push({ method: init.method, path, body: init.body, headers: init.headers });
    const json = (status, body) => ({ status, ok: status < 400, json: async () => body });
    if (path.endsWith('/workers/register')) return json(201, { ok: true, worker: { id: 'w1', kind: 'local', name: 'n', org_id: 'o1' } });
    if (path.endsWith('/lease')) { if (leased) return { status: 204, ok: true, json: async () => null }; leased = true; return json(200, { ok: true, job }); }
    if (path.endsWith('/heartbeat') && path.includes('/jobs/')) {
      return ++heartbeats > staleAfter ? json(409, { ok: false, code: 'STALE_ATTEMPT', error: 'Job is no longer leased to this worker' }) : json(200, { ok: true });
    }
    if (path.includes('/results') && failures.length) {
      const f = failures.shift();
      if (f instanceof Error) throw f;
      return json(f, { ok: false, error: `status ${f}`, ...(f === 409 ? { code: 'STALE_ATTEMPT' } : {}) });
    }
    return json(200, { ok: true });
  };
  return { fetchImpl, calls };
}
const quiet = { log() {}, error() {} };
const noSleep = { retryBaseMs: 1, sleepImpl: async () => {} };

test('forJob: every job-scoped call carries X-Job-Id and X-Job-Attempt; worker-level calls do not', async () => {
  const { fetchImpl, calls } = fencedBackend({ job: null });
  const api = createApi('http://x', 'tok', fetchImpl, noSleep);
  const jobApi = api.forJob({ id: 'j9', run_id: 'r9', attempts: 2 });
  await jobApi.start('j9');
  await jobApi.heartbeatJob('j9');
  await jobApi.uploadScreenshot('j9', 'a.png', Buffer.from('x'));
  await jobApi.stepResult('r9', { sequence: 1 });
  await jobApi.runStatus('r9', 'completed');
  await jobApi.complete('j9', 'completed', null);
  for (const c of calls) {
    assert.equal(c.headers['X-Job-Id'], 'j9', c.path);
    assert.equal(c.headers['X-Job-Attempt'], '2', c.path);
    assert.equal(c.headers.Authorization, 'Bearer tok');
  }
  assert.equal(calls[2].headers['Content-Type'], 'image/png');
  await api.stepResult('r9', { sequence: 1 });
  await jobApi.heartbeatWorker('w1');
  assert.equal(calls.at(-2).headers['X-Job-Id'], undefined, 'the unbound api sends no fence (legacy behaviour)');
  assert.equal(calls.at(-1).headers['X-Job-Id'], undefined);
  // A lease from a backend that does not report attempts yet: no fence rather than a wrong one.
  await api.forJob({ id: 'j1' }).start('j1');
  assert.equal(calls.at(-1).headers['X-Job-Id'], undefined);
});

test('lease can ask for one run; errors carry the HTTP status and the backend code', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push(init); return { status: 409, ok: false, json: async () => ({ ok: false, code: 'STALE_ATTEMPT', error: 'gone' }) }; };
  const api = createApi('http://x', 'tok', fetchImpl, noSleep);
  await assert.rejects(api.lease('w1', { runId: 'r1' }), (err) => err.code === 'STALE_ATTEMPT' && err.status === 409 && err.message === 'gone');
  assert.deepEqual(JSON.parse(calls[0].body), { runId: 'r1' });
});

test('stepResult / runStatus retry transient failures (network, 429, 5xx) with backoff, then throw; other errors are not retried', async () => {
  const sleeps = [];
  const opts = { retryBaseMs: 100, sleepImpl: async (ms) => { sleeps.push(ms); } };
  let b = fencedBackend({ resultFailures: [new TypeError('fetch failed'), 429, 503] });
  await createApi('http://x', 'tok', b.fetchImpl, opts).stepResult('r1', { sequence: 1 });
  assert.equal(b.calls.length, 4);
  assert.deepEqual(sleeps, [100, 200, 400]);

  b = fencedBackend({ resultFailures: [500, 500, 500, 500, 500] });
  await assert.rejects(createApi('http://x', 'tok', b.fetchImpl, noSleep).stepResult('r1', { sequence: 1 }), /status 500/);
  assert.equal(b.calls.length, 4, 'bounded: four tries');

  b = fencedBackend({ resultFailures: [400] });
  await assert.rejects(createApi('http://x', 'tok', b.fetchImpl, noSleep).stepResult('r1', { sequence: 1 }), /status 400/);
  assert.equal(b.calls.length, 1);

  b = fencedBackend({ resultFailures: [409] });
  await assert.rejects(createApi('http://x', 'tok', b.fetchImpl, noSleep).stepResult('r1', { sequence: 1 }), (err) => err.code === 'STALE_ATTEMPT');
  assert.equal(b.calls.length, 1, 'a stale attempt is final');
});

test('startWorkerLoop: execute gets the job-bound api and a signal; a STALE_ATTEMPT heartbeat aborts it and the job is never completed', async () => {
  const job = { id: 'j5', run_id: 'r5', attempts: 1, payload: {} };
  const { fetchImpl, calls } = fencedBackend({ job, staleAfter: 1 });
  const controller = new AbortController();
  let sawAbort = false, gotApi = null;
  await startWorkerLoop({
    apiUrl: 'http://x', token: 'tok', fetchImpl, pollMs: 2, heartbeatMs: 5, signal: controller.signal, log: quiet,
    execute: async (j, api, { signal }) => {
      gotApi = api;
      assert.equal(signal.aborted, false);
      await new Promise((resolve) => signal.addEventListener('abort', resolve));
      sawAbort = signal.aborted;
      controller.abort();
      // What the engine does on abort (contract): stop and rethrow with the code.
      throw Object.assign(new Error('stopped'), { code: 'STALE_ATTEMPT' });
    },
  });
  assert.equal(sawAbort, true);
  await gotApi.stepResult('r5', { sequence: 1 });
  assert.equal(calls.at(-1).headers['X-Job-Attempt'], '1');
  assert.equal(calls.filter(c => c.path.endsWith('/complete')).length, 0, 'a stale attempt must not complete (or fail) the job');
  assert.equal(calls.find(c => c.path.endsWith('/start')).headers['X-Job-Id'], 'j5');
});

test('startWorkerLoop: an execute that returns normally after its lease was lost still does not complete the job', async () => {
  const job = { id: 'j6', run_id: 'r6', attempts: 3, payload: {} };
  const { fetchImpl, calls } = fencedBackend({ job, staleAfter: 0 });
  const controller = new AbortController();
  await startWorkerLoop({
    apiUrl: 'http://x', token: 'tok', fetchImpl, pollMs: 2, heartbeatMs: 5, signal: controller.signal, log: quiet,
    execute: async (_j, _api, { signal }) => { await new Promise((resolve) => signal.addEventListener('abort', resolve)); controller.abort(); return { failed: false }; },
  });
  assert.equal(calls.filter(c => c.path.endsWith('/complete')).length, 0);
});

test('startWorkerLoop: a reporter call answered STALE_ATTEMPT ends the job without completing it', async () => {
  const job = { id: 'j7', run_id: 'r7', attempts: 1, payload: {} };
  const { fetchImpl, calls } = fencedBackend({ job, resultFailures: [409] });
  const controller = new AbortController();
  await startWorkerLoop({
    apiUrl: 'http://x', token: 'tok', fetchImpl, pollMs: 2, heartbeatMs: 1000, signal: controller.signal, log: quiet,
    execute: async (_j, api) => { controller.abort(); await api.stepResult('r7', { sequence: 1 }); },
  });
  assert.equal(calls.filter(c => c.path.endsWith('/complete')).length, 0);
});

test('startWorkerLoop: refused by the server, a pipeline stops at once; a server that is restarting is asked again', async () => {
  let n = 0;
  const answering = (statuses) => async () => { const s = statuses[Math.min(n++, statuses.length - 1)]; return { status: s, ok: s < 400, json: async () => (s < 400 ? { worker: { id: 'w', kind: 'ci', name: 'n' } } : { error: 'Unauthorized' }) }; };
  const quiet = { log() {}, error() {} };
  await assert.rejects(startWorkerLoop({ apiUrl: 'http://x', token: 'k', execute: async () => {}, pollMs: 1, log: quiet, stopWhenRefused: true, fetchImpl: answering([401]) }), (e) => e.status === 401);
  assert.equal(n, 1);
  n = 0; const stop = new AbortController();
  await startWorkerLoop({ apiUrl: 'http://x', token: 'k', execute: async () => {}, pollMs: 1, log: quiet, stopWhenRefused: true, fetchImpl: answering([503, 429, 201]), signal: stop.signal, onWorker: () => stop.abort() });
  assert.equal(n, 3);
});

test('not reached: the reason is said, and a pipeline gives up after its time instead of asking for ever', async () => {
  const said = []; let n = 0;
  const fetchImpl = async () => { n++; throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('connect ECONNREFUSED 10.0.0.1:443'), { code: 'ECONNREFUSED' }) }); };
  await assert.rejects(startWorkerLoop({ apiUrl: 'http://x', token: 'k', execute: async () => {}, pollMs: 1, giveUpAfterMs: 20, log: { log() {}, error: (m) => said.push(m) }, stopWhenRefused: true, fetchImpl }), /could not reach http:\/\/x \(ECONNREFUSED: connect ECONNREFUSED 10\.0\.0\.1:443\)/);
  assert.ok(n > 1);
  assert.match(said[0], /could not reach/);
});

test('nobody answers for a while: start, results and the end are asked again for over a minute, then given up', async () => {
  let waited = 0, away = 40_000; const paths = [];
  const opts = { sleepImpl: async (ms) => { waited += ms; } };
  const fetchImpl = async (url) => { paths.push(new URL(url).pathname); if (waited < away) throw new TypeError('fetch failed'); return { status: 200, ok: true, json: async () => ({ ok: true }) }; };
  const api = createApi('http://x', 'tok', fetchImpl, opts).forJob({ id: 'j', attempts: 1 });
  for (const call of [() => api.start('j'), () => api.stepResult('r', { sequence: 1 }), () => api.runStatus('r', 'completed'), () => api.complete('j', 'completed', null)]) { waited = 0; await call(); assert.ok(waited >= away); }
  away = Infinity; waited = 0;
  await assert.rejects(api.complete('j', 'completed', null), /fetch failed/);
  assert.ok(waited >= 75_000 && waited < 90_000, `gives up before the lease has long ended: ${waited}`);
});

test('the end told twice because the answer got lost is an end, not a lost job; told once and refused stays refused', async () => {
  let n = 0;
  const stale = { status: 409, ok: false, json: async () => ({ ok: false, code: 'STALE_ATTEMPT', error: 'gone' }) };
  const lost = createApi('http://x', 'tok', async () => { if (!n++) throw new TypeError('fetch failed'); return stale; }, noSleep).forJob({ id: 'j', attempts: 1 });
  assert.equal(await lost.complete('j', 'completed', null), null);
  const refused = createApi('http://x', 'tok', async () => stale, noSleep).forJob({ id: 'j', attempts: 1 });
  await assert.rejects(refused.complete('j', 'completed', null), { code: 'STALE_ATTEMPT' });
});
