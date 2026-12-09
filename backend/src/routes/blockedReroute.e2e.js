// A run that a site's bot protection refused on a computer is handed to the cloud once,
// end to end against the real database and the app in this process (lib/blockedReroute.js).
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
const email = `e2e-blocked-${stamp}@example.test`; emails.push(email);
const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `Blocked ${stamp}`, name: 'Owner' } });
assert.equal(reg.status, 201, reg.text);
const owner = { token: reg.data.token, org: reg.data.org };
const projectId = (await api('/projects', { method: 'POST', token: owner.token, body: { name: 'Blocked' } })).data.project.id;
const s = await api('/sessions', { method: 'POST', token: owner.token, body: { projectId, title: 'shop', metadata: { url: 'https://shop.example.com/' } } });
const testId = s.data.session.id;
await api(`/sessions/${testId}/actions`, { method: 'PUT', token: owner.token, body: { actions: [{ sequence: 1, actionType: 'navigate', url: 'https://shop.example.com/', locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() }] } });
await api(`/sessions/${testId}/complete`, { method: 'PUT', token: owner.token, body: {} });
const made = (await api('/orgs/current/api-keys', { method: 'POST', token: owner.token, body: { name: 'PC (desktop app)', kind: 'worker' } })).data;
const key = made.token || made.key || made.apiKey?.token;
const pcName = `PC-${stamp}`;
const pcReg = await api('/workers/register', { method: 'POST', token: key, body: { name: pcName, kind: 'desktop', hostname: pcName, version: '1.1.25', capabilities: { evidence: 'device', jobEvidence: true, engines: ['chromium'] } } });
assert.equal(pcReg.status, 201, pcReg.text);
const pc = { id: pcReg.data.worker.id, key };
await api('/workers/claim', { method: 'POST', token: owner.token, body: { hostname: pcName, workerKey: key } });
const pool = await jobs.registerWorker({ orgId: null, kind: 'hosted', name: `pool-${stamp}` }); pools.push(pool.id);

const BLOCK = { vendor: 'Akamai Bot Manager', reference: '18.c7543f17', url: 'https://shop.example.com/', atStep: 1 };
// Starts a run, has the computer take it, and reports its one step: refused by the site, or failed otherwise.
async function runOnComputer(body, { blocked }) {
  const started = await api(`/sessions/${testId}/run`, { method: 'POST', token: owner.token, body });
  assert.equal(started.status, 201, started.text);
  const runId = started.data.run.id;
  let job = null;
  for (let i = 0; i < 60 && !job; i++) { job = await jobs.getJobForRun(runId); if (!job) await new Promise(r => setTimeout(r, 50)); }
  const got = await api(`/workers/${pc.id}/lease`, { method: 'POST', token: pc.key, body: {} });
  assert.equal(got.status, 200, got.text);
  assert.equal(got.data.job.id, job.id);
  const fence = { 'X-Job-Id': job.id, 'X-Job-Attempt': String(got.data.job.attempts) };
  assert.equal((await api(`/workers/jobs/${job.id}/start`, { method: 'POST', token: pc.key, headers: fence, body: {} })).status, 200);
  assert.equal((await api(`/runs/${runId}/status`, { method: 'PUT', token: pc.key, headers: fence, body: { status: 'running' } })).status, 200);
  await runService.addRunResult(runId, { sequence: 1, status: 'failed', errorMessage: blocked ? 'The site blocked the automated browser at step 1: Akamai Bot Manager' : 'Element not found', visualComparison: blocked ? { blocked: BLOCK } : null });
  const end = await api(`/runs/${runId}/status`, { method: 'PUT', token: pc.key, headers: fence, body: { status: 'failed' } });
  assert.equal(end.status, 200, end.text);
  return { runId, job, fence, end, kind: job.kind_required };
}

test('refused by the site on a computer: the run stays open, the cloud takes it as a new attempt, and the run says what happened', async () => {
  const { runId, job, fence, end } = await runOnComputer({}, { blocked: true });
  assert.equal(job.kind_required, 'any');
  assert.equal(end.data.rerouted, true);
  assert.deepEqual([end.data.run.status, end.data.run.rerouted.from, end.data.run.rerouted.vendor, end.data.run.rerouted.reason], ['queued', pcName, 'Akamai Bot Manager', 'bot-protection']);
  const moved = await jobs.getJob(job.id);
  assert.deepEqual([moved.status, moved.kind_required, moved.worker_id], ['queued', 'hosted', null]);
  const page = (await api(`/runs/${runId}`, { token: owner.token })).data.run;
  assert.deepEqual([page.status, page.completed_at, page.rerouted.from], ['queued', null, pcName], 'not failed: nobody is told anything yet');
  // The computer's attempt is over: it cannot complete the job, and it is not offered it again.
  const late = await api(`/workers/jobs/${job.id}/complete`, { method: 'POST', token: pc.key, headers: fence, body: { status: 'completed' } });
  assert.deepEqual([late.status, late.data.code], [409, 'STALE_ATTEMPT']);
  assert.equal((await api(`/workers/${pc.id}/lease`, { method: 'POST', token: pc.key, body: {} })).status, 204);
  // A cloud runner takes it at once (a lease narrowed to this run, so nothing else in the queue is touched).
  const cloud = await jobs.leaseNext(pool, { runId });
  assert.deepEqual([cloud?.id, cloud?.attempts], [job.id, 2]);
  assert.equal((await api(`/runs/${runId}`, { token: owner.token })).data.run.result_count, 0, 'the refused attempt\'s results are gone: the run starts again');
  // The cloud is refused too: that is the run's answer. There is no third place.
  await runService.updateRunStatus(runId, 'running');
  await runService.addRunResult(runId, { sequence: 1, status: 'failed', errorMessage: 'The site blocked the automated browser', visualComparison: { blocked: BLOCK } });
  await runService.updateRunStatus(runId, 'failed');
  await jobs.complete(job.id, pool.id, { status: 'completed' });
  const final = (await api(`/runs/${runId}`, { token: owner.token })).data.run;
  assert.deepEqual([final.status, final.execution, final.rerouted.from], ['failed', 'hosted', pcName]);
});

test('an ordinary failure on a computer is the run\'s answer at once', async () => {
  const { runId, end } = await runOnComputer({}, { blocked: false });
  assert.equal(end.data.rerouted, undefined);
  assert.equal(end.data.run.status, 'failed');
  assert.equal((await api(`/runs/${runId}`, { token: owner.token })).data.run.rerouted, null);
});

test('a run asked to stay on a computer stays there, refused or not', async () => {
  const { runId, kind, end } = await runOnComputer({ execution: 'local' }, { blocked: true });
  assert.equal(kind, 'local');
  assert.deepEqual([end.data.rerouted, end.data.run.status], [undefined, 'failed']);
  assert.equal((await api(`/runs/${runId}`, { token: owner.token })).data.run.rerouted, null);
});
