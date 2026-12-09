// A test that asks for it is tried again when its run fails (lib/runRetry.js), end to end
// against the real database and the app in this process: the failed try is noted on the
// run, the job goes back to the queue, the next lease starts from step 1.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';
import * as jobs from '../services/jobService.js';
import * as runService from '../services/runService.js';

const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const stamp = Date.now().toString(36);
const emails = []; const pools = [];

after(async () => {
  await new Promise(r => server.close(r));
  if (pools.length) await query('DELETE FROM workers WHERE id = ANY($1)', [pools]);
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]);
  const ids = rows.map(r => r.id);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
  await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]);
  await query('DELETE FROM users WHERE id = ANY($1)', [ids]);
  await closePool();
});

async function api(path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
const email = `e2e-retry-${stamp}@example.test`; emails.push(email);
const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `Retry ${stamp}`, name: 'Owner' } });
assert.equal(reg.status, 201, reg.text);
const owner = { token: reg.data.token, org: reg.data.org };

const projectId = (await api('/projects', { method: 'POST', token: owner.token, body: { name: 'Retry' } })).data.project.id;
async function newTest(title, retries) {
  const s = await api('/sessions', { method: 'POST', token: owner.token, body: { projectId, title, metadata: { url: 'https://shop.example.com/' } } });
  const id = s.data.session.id;
  await api(`/sessions/${id}/actions`, { method: 'PUT', token: owner.token, body: { actions: [
    { sequence: 1, actionType: 'navigate', url: 'https://shop.example.com/', locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() },
    { sequence: 2, actionType: 'click', url: 'https://shop.example.com/', locatorType: 'css', locatorValues: ['#buy'], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + 1 },
  ] } });
  await api(`/sessions/${id}/complete`, { method: 'PUT', token: owner.token, body: {} });
  if (retries !== undefined) assert.equal((await api(`/sessions/${id}`, { method: 'PATCH', token: owner.token, body: { retries } })).status, 200);
  return id;
}
const made = (await api('/orgs/current/api-keys', { method: 'POST', token: owner.token, body: { name: 'PC (desktop app)', kind: 'worker' } })).data;
const key = made.token || made.key || made.apiKey?.token;
const pcName = `PC-${stamp}`;
const pcReg = await api('/workers/register', { method: 'POST', token: key, body: { name: pcName, kind: 'desktop', hostname: pcName, version: '1.1.28', capabilities: { evidence: 'device', jobEvidence: true, engines: ['chromium'] } } });
assert.equal(pcReg.status, 201, pcReg.text);
const pc = { id: pcReg.data.worker.id, key };
await api('/workers/claim', { method: 'POST', token: owner.token, body: { hostname: pcName, workerKey: key } });
const pool = await jobs.registerWorker({ orgId: null, kind: 'hosted', name: `pool-${stamp}` }); pools.push(pool.id);

async function start(testId, body = {}) {
  const started = await api(`/sessions/${testId}/run`, { method: 'POST', token: owner.token, body });
  assert.equal(started.status, 201, started.text);
  const runId = started.data.run.id;
  let job = null;
  for (let i = 0; i < 60 && !job; i++) { job = await jobs.getJobForRun(runId); if (!job) await new Promise(r => setTimeout(r, 50)); }
  return { runId, job };
}
// The computer takes the run's job and reports one try: `fail` = its second step fails.
async function tryOnComputer(runId, job, { fail, worker = pc, blocked = false }) {
  const got = await api(`/workers/${worker.id}/lease`, { method: 'POST', token: worker.key, body: worker.oneShot ? { runId } : {} });
  assert.equal(got.status, 200, got.text);
  assert.equal(got.data.job.id, job.id);
  const fence = { 'X-Job-Id': job.id, 'X-Job-Attempt': String(got.data.job.attempts) };
  assert.equal((await api(`/workers/jobs/${job.id}/start`, { method: 'POST', token: worker.key, headers: fence, body: {} })).status, 200);
  assert.equal((await api(`/runs/${runId}/status`, { method: 'PUT', token: worker.key, headers: fence, body: { status: 'running' } })).status, 200);
  const put = (result) => api(`/runs/${runId}/results`, { method: 'PUT', token: worker.key, headers: fence, body: { result } });
  assert.equal((await put({ sequence: 1, status: 'passed' })).status, 200);
  assert.equal((await put(fail
    ? { sequence: 2, status: 'failed', errorMessage: blocked ? 'The site blocked the automated browser' : 'Button “Buy” was not found on the page\n  tried 3 selectors', ...(blocked ? { visualComparison: { blocked: { vendor: 'Akamai Bot Manager', atStep: 2 } } } : {}) }
    : { sequence: 2, status: 'passed' })).status, 200);
  const end = await api(`/runs/${runId}/status`, { method: 'PUT', token: worker.key, headers: fence, body: { status: fail ? 'failed' : 'completed' } });
  assert.equal(end.status, 200, end.text);
  const done = await api(`/workers/jobs/${job.id}/complete`, { method: 'POST', token: worker.key, headers: fence, body: { status: 'completed' } });
  return { fence, end, done, attempt: got.data.job.attempts };
}
const runPage = async (runId) => (await api(`/runs/${runId}`, { token: owner.token })).data.run;

test('the setting: a whole number from 0 to 3 on the test, and the test says it back', async () => {
  const id = await newTest('setting');
  assert.equal((await api(`/sessions/${id}`, { token: owner.token })).data.session.retries, 0, 'a test does not ask for it until someone says so');
  for (const bad of [4, -1, 1.5, 'twice']) assert.equal((await api(`/sessions/${id}`, { method: 'PATCH', token: owner.token, body: { retries: bad } })).status, 400, String(bad));
  const saved = await api(`/sessions/${id}`, { method: 'PATCH', token: owner.token, body: { retries: 2 } });
  assert.deepEqual([saved.status, saved.data.session.retries], [200, 2]);
  assert.equal((await api(`/sessions/${id}`, { token: owner.token })).data.session.retries, 2);
});

test('a failed run is tried again from step 1, and passes on the 2nd try: the run says so and nobody heard of the failed try', async () => {
  const testId = await newTest('flaky', 2);
  const { runId, job } = await start(testId);
  assert.equal(job.retries, 2, 'the job carries what the test asks for');
  const first = await tryOnComputer(runId, job, { fail: true });
  assert.equal(first.end.data.retrying, true);
  assert.equal(first.end.data.run.status, 'queued');
  assert.deepEqual([first.done.status, first.done.data.code], [409, 'STALE_ATTEMPT'], 'the failed try cannot close the job: it is in the queue again');
  let page = await runPage(runId);
  assert.deepEqual([page.status, page.completed_at, page.retried.length], ['queued', null, 1]);
  const note = page.retried[0];
  assert.deepEqual([note.try, note.of, note.sequence, note.actionType, note.error, note.failed, note.on], [1, 3, 2, 'click', 'Button “Buy” was not found on the page', 1, pcName]);
  assert.equal(note.cloudMinutes, undefined, 'a try on a computer uses no cloud minutes');
  const queued = await jobs.getJob(job.id);
  assert.deepEqual([queued.status, queued.kind_required, queued.worker_id], ['queued', job.kind_required, null], 'the same rules of where it may run');
  // A late report of the failed try changes nothing.
  assert.equal((await api(`/runs/${runId}/status`, { method: 'PUT', token: pc.key, headers: first.fence, body: { status: 'failed' } })).status, 409);

  const second = await tryOnComputer(runId, job, { fail: false });
  assert.equal(second.attempt, 2);
  assert.equal(second.end.data.retrying, undefined);
  assert.equal(second.done.status, 200);
  page = await runPage(runId);
  assert.deepEqual([page.status, page.retried.length, page.result_count, page.passed_count, page.failed_count], ['completed', 1, 2, 2, 0], 'the results are the last try\'s alone');
  const listed = (await api(`/runs?sessionId=${testId}`, { token: owner.token })).data.runs.find(r => r.id === runId);
  assert.equal(listed.retried.length, 1, 'the list of runs can mark it');
});

test('a test brought over from code with a number of tries is tried again as the code says', async () => {
  const file = { format: 'replayable-migration/1', source: { framework: 'playwright', retries: 1 }, settings: [], pieces: [], notConverted: [],
    tests: [{ id: 'buy', title: 'Buying', from: [{ file: 'buy.spec.ts', test: 'buys' }], steps: [{ open: 'https://shop.example.com/' }, { click: { css: '#buy' } }] }] };
  const brought = await api('/code-import', { method: 'POST', token: owner.token, body: { file: JSON.stringify(file), projectName: `Code ${stamp}` } });
  assert.equal(brought.status, 201, brought.text);
  const testId = brought.data.result.added[0].id;
  // (Steps from code need an app that knows them.)
  await query('UPDATE workers SET version = $2 WHERE id = $1', [pc.id, '1.1.37']);
  try {
    const { runId, job } = await start(testId);
    assert.equal(job.retries, 1, 'the job carries what the code says');
    assert.equal((await tryOnComputer(runId, job, { fail: true })).end.data.retrying, true);
    await tryOnComputer(runId, job, { fail: false });
    const page = await runPage(runId);
    assert.deepEqual([page.status, page.retried.length], ['completed', 1]);
  } finally { await query('UPDATE workers SET version = $2 WHERE id = $1', [pc.id, '1.1.28']); }
});

test('a test that keeps failing has its tries and then fails, with every earlier try noted', async () => {
  const testId = await newTest('broken', 1);
  const { runId, job } = await start(testId);
  const first = await tryOnComputer(runId, job, { fail: true });
  assert.equal(first.end.data.retrying, true);
  const second = await tryOnComputer(runId, job, { fail: true });
  assert.deepEqual([second.end.data.retrying, second.end.data.run.status], [undefined, 'failed'], 'one more try was asked for, and it has been made');
  assert.equal(second.done.status, 200);
  const page = await runPage(runId);
  assert.deepEqual([page.status, page.retried.length, page.failed_count], ['failed', 1, 1]);
  assert.equal((await api(`/workers/${pc.id}/lease`, { method: 'POST', token: pc.key, body: {} })).status, 204, 'nothing is left in the queue');
});

test('a test that does not ask is not tried again', async () => {
  const testId = await newTest('plain');
  const { runId, job } = await start(testId);
  assert.equal(job.retries, 0);
  const only = await tryOnComputer(runId, job, { fail: true });
  assert.deepEqual([only.end.data.retrying, only.end.data.run.status], [undefined, 'failed']);
  assert.equal((await runPage(runId)).retried, null);
});

test('a run the site\'s bot protection refused is not asked for again', async () => {
  const testId = await newTest('refused', 3);
  // Kept on a computer on purpose, so that the one hand-over to the cloud is not what happens here.
  const { runId, job } = await start(testId, { execution: 'local' });
  const only = await tryOnComputer(runId, job, { fail: true, blocked: true });
  assert.deepEqual([only.end.data.retrying, only.end.data.rerouted, only.end.data.run.status], [undefined, undefined, 'failed']);
  assert.equal((await runPage(runId)).retried, null);
});

test('a command line that runs one job and leaves is not left with a second try nobody takes; one that says it takes it is', async () => {
  const ciKey = (await api('/orgs/current/api-keys', { method: 'POST', token: owner.token, body: { name: 'CI', kind: 'ci' } })).data;
  const token = ciKey.token || ciKey.key || ciKey.apiKey?.token;
  const register = async (capabilities) => {
    const r = await api('/workers/register', { method: 'POST', token, body: { name: `cli-${stamp}-${Object.keys(capabilities).length}`, kind: 'ci', hostname: 'ci', version: '1.0.0', capabilities } });
    assert.equal(r.status, 201, r.text);
    return { id: r.data.worker.id, key: token, oneShot: true };
  };
  const testId = await newTest('pipeline', 1);
  const old = await register({ oneShot: true });
  const a = await start(testId, { execution: 'local', triggeredBy: 'cli' });
  const once = await tryOnComputer(a.runId, a.job, { fail: true, worker: old });
  assert.deepEqual([once.end.data.retrying, once.end.data.run.status], [undefined, 'failed']);

  const now = await register({ oneShot: true, retries: true });
  const b = await start(testId, { execution: 'local', triggeredBy: 'cli' });
  const first = await tryOnComputer(b.runId, b.job, { fail: true, worker: now });
  assert.equal(first.end.data.retrying, true);
  const second = await tryOnComputer(b.runId, b.job, { fail: false, worker: now });
  assert.equal(second.attempt, 2);
  assert.equal((await runPage(b.runId)).status, 'completed');
});

test('a try that failed in the cloud used cloud minutes: they are counted with the run when it ends', async () => {
  const testId = await newTest('cloud', 1);
  const { runId, job } = await start(testId, { execution: 'hosted' });
  const runnerKey = process.env.RUNNER_KEY;
  assert.ok(runnerKey, 'this suite needs RUNNER_KEY (the root .env)');
  const cloudTry = async (fail) => {
    const leased = await jobs.leaseNext(pool, { runId });
    assert.equal(leased?.id, job.id);
    const fence = { 'X-Job-Id': job.id, 'X-Job-Attempt': String(leased.attempts) };
    assert.equal((await api(`/runs/${runId}/status`, { method: 'PUT', token: runnerKey, headers: fence, body: { status: 'running' } })).status, 200);
    await runService.addRunResult(runId, { sequence: 1, status: 'passed' });
    await runService.addRunResult(runId, { sequence: 2, status: fail ? 'failed' : 'passed', errorMessage: fail ? 'Timed out' : null });
    const end = await api(`/runs/${runId}/status`, { method: 'PUT', token: runnerKey, headers: fence, body: { status: fail ? 'failed' : 'completed' } });
    assert.equal(end.status, 200, end.text);
    return end;
  };
  const first = await cloudTry(true);
  assert.equal(first.data.retrying, true);
  const note = (await runPage(runId)).retried[0];
  assert.deepEqual([note.on, note.cloudMinutes >= 0.1], ['cloud', true], 'a cloud runner has no name to give; its time is kept');
  assert.equal((await query(`SELECT COUNT(*)::int AS n FROM usage_events WHERE run_id = $1 AND kind = 'hosted_minutes'`, [runId])).rows[0].n, 0, 'nothing is counted while the run is open');
  await cloudTry(false);
  await jobs.complete(job.id, pool.id, { status: 'completed' });   // this one is over
  let used = [];
  for (let i = 0; i < 40 && !used.length; i++) { used = (await query(`SELECT quantity FROM usage_events WHERE run_id = $1 AND kind = 'hosted_minutes'`, [runId])).rows; if (!used.length) await new Promise(r => setTimeout(r, 50)); }
  assert.equal(used.length, 1, 'counted once, for the whole run');
  assert.ok(Number(used[0].quantity) >= 0.2 - 1e-9, `both tries are in it (${used[0].quantity})`);
});

test('a run given up on between tries still has its failed cloud try counted', async () => {
  const testId = await newTest('given up', 2);
  const { runId, job } = await start(testId, { execution: 'hosted' });
  const leased = await jobs.leaseNext(pool, { runId });
  const fence = { 'X-Job-Id': job.id, 'X-Job-Attempt': String(leased.attempts) };
  const runnerKey = process.env.RUNNER_KEY;
  await api(`/runs/${runId}/status`, { method: 'PUT', token: runnerKey, headers: fence, body: { status: 'running' } });
  await runService.addRunResult(runId, { sequence: 1, status: 'failed', errorMessage: 'Timed out' });
  const end = await api(`/runs/${runId}/status`, { method: 'PUT', token: runnerKey, headers: fence, body: { status: 'failed' } });
  assert.equal(end.data.retrying, true);
  // Nobody takes the second try: the run is ended from outside (the queue's time limit, a stop).
  await jobs.failRunIfUnfinished(runId, 'Nothing took the run in time');
  const used = (await query(`SELECT quantity FROM usage_events WHERE run_id = $1 AND kind = 'hosted_minutes'`, [runId])).rows;
  assert.equal(used.length, 1, 'counted, although the run never reported an end itself');
  assert.ok(Number(used[0].quantity) >= 0.1 - 1e-9, String(used[0].quantity));
  assert.equal((await runPage(runId)).status, 'failed');
});
