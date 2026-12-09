// What the desktop app tells a person about (GET /runs/notices), end to end against the
// real database and the app in this process: one person signed in on two computers, a run
// the platform put on one of them, a teammate's run on a computer of theirs.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';
import * as jobs from '../services/jobService.js';

const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const stamp = Date.now().toString(36);
const emails = [];
const PASSWORD = 'a strong password';

const hostedIds = [];
after(async () => {
  await new Promise(r => server.close(r));
  if (hostedIds.length) await query('DELETE FROM workers WHERE id = ANY($1)', [hostedIds]);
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
async function freshOrg(label) {
  const email = `e2e-notice-${label}-${stamp}@example.test`; emails.push(email);
  const r = await api('/auth/register', { method: 'POST', body: { email, password: PASSWORD, orgName: `Notices ${label}`, name: 'Owner Person' } });
  assert.equal(r.status, 201, r.text);
  return { token: r.data.token, org: r.data.org, user: r.data.user };
}
async function join(ownerToken, label, role) {
  const email = `e2e-notice-${label}-${stamp}@example.test`; emails.push(email);
  const inv = await api('/orgs/current/invitations', { method: 'POST', token: ownerToken, body: { email, role } });
  assert.equal(inv.status, 201, inv.text);
  const acc = await api(`/auth/invitations/${inv.data.token}/accept`, { method: 'POST', body: { password: PASSWORD, name: 'Asha Mate' } });
  assert.equal(acc.status, 200, acc.text);
  return { token: acc.data.token, user: acc.data.user };
}
async function record(token, projectId, title) {
  const s = await api('/sessions', { method: 'POST', token, body: { projectId, title, metadata: { url: 'https://example.com/' } } });
  assert.equal(s.status, 201, s.text);
  const id = s.data.session.id;
  await api(`/sessions/${id}/actions`, { method: 'PUT', token, body: { actions: [{ sequence: 1, actionType: 'navigate', url: 'https://example.com/', locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() }] } });
  await api(`/sessions/${id}/complete`, { method: 'PUT', token, body: {} });
  return id;
}
// A desktop app on a computer: its engine registers with its own key, the app says whose it is.
async function computer(person, name) {
  const made = (await api('/orgs/current/api-keys', { method: 'POST', token: owner.token, body: { name: `${name} (desktop app)`, kind: 'worker' } })).data;
  const key = made.token || made.key || made.apiKey?.token;
  const reg = await api('/workers/register', { method: 'POST', token: key, body: { name, kind: 'desktop', hostname: name, version: '1.1.22', capabilities: { evidence: 'device', jobEvidence: true, engines: ['chromium'] } } });
  assert.equal(reg.status, 201, reg.text);
  assert.deepEqual((await api('/workers/claim', { method: 'POST', token: person.token, body: { hostname: name, workerKey: key } })).data, { ok: true, claimed: 1 });
  return { id: reg.data.worker.id, key, name };
}
// The engine on `pc` takes the next job, runs it and reports how it went.
async function take(pc) {
  // The job is queued just after the run request answers: ask as the engine does, again.
  let lease;
  for (let i = 0; i < 60; i++) {
    lease = await api(`/workers/${pc.id}/lease`, { method: 'POST', token: pc.key, body: {} });
    if (lease.status !== 204) break;
    await new Promise(r => setTimeout(r, 50));
  }
  assert.equal(lease.status, 200, lease.text);
  const job = lease.data.job;
  const fence = { 'X-Job-Id': job.id, 'X-Job-Attempt': String(job.attempts) };
  assert.equal((await api(`/workers/jobs/${job.id}/start`, { method: 'POST', token: pc.key, headers: fence })).status, 200);
  return { job, fence };
}
async function finish(pc, { job, fence }, status) {
  const runId = job.run_id;
  const step = await api(`/runs/${runId}/results`, { method: 'PUT', token: pc.key, headers: fence, body: { result: { sequence: 1, status: status === 'completed' ? 'passed' : 'failed', errorMessage: status === 'completed' ? null : 'The page did not open', executionTimeMs: 12 } } });
  assert.equal(step.status, 200, step.text);
  assert.equal((await api(`/runs/${runId}/status`, { method: 'PUT', token: pc.key, headers: fence, body: { status } })).status, 200);
  assert.equal((await api(`/workers/jobs/${job.id}/complete`, { method: 'POST', token: pc.key, headers: fence, body: { status: 'completed' } })).status, 200);
}
const notices = async (person, since, { cloud = false } = {}) => { const q = [since ? `since=${encodeURIComponent(since)}` : '', cloud ? 'cloud=1' : ''].filter(Boolean).join('&'); const r = await api(`/runs/notices${q ? `?${q}` : ''}`, { token: person.token }); assert.equal(r.status, 200, r.text); return r.data; };

const owner = await freshOrg('owner');

const mate = await join(owner.token, 'mate', 'member');
const projectId = (await api('/projects', { method: 'POST', token: owner.token, body: { name: 'Notices' } })).data.project.id;
const testId = await record(owner.token, projectId, 'Sign in and open the dashboard');
// One person, two computers: the laptop they sit at and a desk machine.
const laptop = await computer(owner, `Laptop-${stamp}.local`);
const desk = await computer(owner, `Desk-${stamp}.local`);

test('the first read says nothing, only the moment to read on from; an organization key is nobody to tell', async () => {
  const first = await notices(owner);
  assert.deepEqual(first.runs, []);
  assert.ok(!Number.isNaN(Date.parse(first.now)));
  assert.equal((await api('/runs/notices', { token: desk.key })).status, 403);
  assert.equal((await api('/runs/notices')).status, 401);
});

test('a run of mine that the platform put on my other computer: both of my apps can say it started, and how it ended', async () => {
  const from = (await notices(owner)).now;
  const run = await api(`/sessions/${testId}/run`, { method: 'POST', token: owner.token, body: {} });
  assert.equal(run.status, 201, run.text);
  // Queued, nothing has taken it: nothing to say yet.
  assert.deepEqual((await notices(owner, from)).runs, []);
  const taken = await take(desk);
  assert.equal(taken.job.run_id, run.data.run.id);
  let got = (await notices(owner, from)).runs;
  assert.equal(got.length, 1);
  assert.deepEqual({ id: got[0].id, title: got[0].session_title, computer: got[0].computer, mine: got[0].mine, onMine: got[0].on_my_computer, ended: got[0].ended_at, by: got[0].requested_by_name },
    { id: run.data.run.id, title: 'Sign in and open the dashboard', computer: desk.name, mine: true, onMine: true, ended: null, by: 'Owner Person' });
  assert.ok(got[0].started_at);
  // A teammate who neither asked nor owns the computer hears nothing.
  assert.deepEqual((await notices(mate, from)).runs, []);
  await finish(desk, taken, 'completed');
  got = (await notices(owner, from)).runs;
  assert.equal(got.length, 1);
  assert.deepEqual({ status: got[0].status, passed: got[0].passed_count, failed: got[0].failed_count, steps: got[0].expected_steps }, { status: 'completed', passed: 1, failed: 0, steps: 1 });
  assert.ok(got[0].ended_at);
  // Read on from that answer: it is there once more (the overlap, which the app ignores) and gone after it.
  await query(`UPDATE jobs SET started_at = started_at - interval '1 minute', completed_at = completed_at - interval '1 minute' WHERE run_id = $1`, [run.data.run.id]);
  assert.deepEqual((await notices(owner, (await notices(owner)).now)).runs, []);
  // GET /runs/:id carries the same name and counts (what get_run and an older reader use).
  const one = (await api(`/runs/${run.data.run.id}`, { token: owner.token })).data.run;
  assert.deepEqual({ title: one.session_title, passed: one.passed_count, failed: one.failed_count, warned: one.warned_count }, { title: 'Sign in and open the dashboard', passed: 1, failed: 0, warned: 0 });
});

test('a teammate\'s run on a computer of mine: I am told whose it is, and they are told where it ran and that it failed', async () => {
  const from = (await notices(owner)).now;
  const run = await api(`/sessions/${testId}/run`, { method: 'POST', token: mate.token, body: {} });
  assert.equal(run.status, 201, run.text);
  // The asker has no computer: one of the owner's that shares takes it.
  const taken = await take(laptop);
  assert.equal(taken.job.run_id, run.data.run.id);
  await finish(laptop, taken, 'failed');
  const mine = (await notices(owner, from)).runs;
  assert.equal(mine.length, 1);
  assert.deepEqual({ mine: mine[0].mine, onMine: mine[0].on_my_computer, by: mine[0].requested_by_name, computer: mine[0].computer, status: mine[0].status, failed: mine[0].failed_count },
    { mine: false, onMine: true, by: 'Asha Mate', computer: laptop.name, status: 'failed', failed: 1 });
  const theirs = (await notices(mate, from)).runs;
  assert.equal(theirs.length, 1);
  assert.deepEqual({ mine: theirs[0].mine, onMine: theirs[0].on_my_computer, computer: theirs[0].computer }, { mine: true, onMine: false, computer: laptop.name });
});

test('a run of mine that the cloud took: told to an app that asks for cloud runs, with no computer to name, and to nobody else', async () => {
  // What the tests before left is older than the reader's overlap.
  await query(`UPDATE jobs SET started_at = started_at - interval '1 minute', completed_at = completed_at - interval '1 minute' WHERE org_id = $1`, [owner.org.id]);
  const from = (await notices(owner)).now;
  // Asked for the cloud on purpose, so that neither computer takes it.
  const run = await api(`/sessions/${testId}/run`, { method: 'POST', token: owner.token, body: { execution: 'hosted' } });
  assert.equal(run.status, 201, run.text);
  const runner = await jobs.registerWorker({ orgId: null, kind: 'hosted', name: `pool-notice-${stamp}` });
  hostedIds.push(runner.id);
  let job = null;
  for (let i = 0; i < 60 && !job; i++) { job = await jobs.leaseNext(runner, { runId: run.data.run.id }); if (!job) await new Promise(r => setTimeout(r, 50)); }
  assert.ok(job, 'the cloud runner took it');
  await jobs.markRunning(job.id, runner.id);
  let got = (await notices(owner, from, { cloud: true })).runs;
  assert.equal(got.length, 1);
  assert.deepEqual({ id: got[0].id, cloud: got[0].cloud, computer: got[0].computer, mine: got[0].mine, onMine: got[0].on_my_computer, ended: got[0].ended_at },
    { id: run.data.run.id, cloud: true, computer: null, mine: true, onMine: false, ended: null });
  // An app that does not ask (1.1.22 has no words for the cloud) is not told; nor is a teammate.
  assert.deepEqual((await notices(owner, from)).runs, []);
  assert.deepEqual((await notices(mate, from, { cloud: true })).runs, []);
  await query(`UPDATE runs SET status = 'completed', completed_at = NOW() WHERE id = $1`, [run.data.run.id]);
  await jobs.complete(job.id, runner.id, { status: 'completed' });
  // The runner goes away (its row with it): the end is still told.
  await query('DELETE FROM workers WHERE id = $1', [runner.id]);
  got = (await notices(owner, from, { cloud: true })).runs;
  assert.equal(got.length, 1);
  assert.deepEqual({ cloud: got[0].cloud, computer: got[0].computer, status: got[0].status }, { cloud: true, computer: null, status: 'completed' });
  assert.ok(got[0].ended_at);
  // A run on a computer says it is not the cloud.
  const local = await api(`/sessions/${testId}/run`, { method: 'POST', token: owner.token, body: { execution: 'local' } });
  assert.equal(local.status, 201, local.text);
  const taken = await take(desk);
  const both = (await notices(owner, from, { cloud: true })).runs;
  assert.deepEqual(both.map(r => [r.cloud, r.computer]).sort(), [[false, desk.name], [true, null]].sort());
  await finish(desk, taken, 'completed');
});

test('a long sleep is not told in full: nothing older than ten minutes, however far back the reader asks', async () => {
  await query(`UPDATE jobs SET started_at = NOW() - interval '11 minutes', completed_at = NOW() - interval '11 minutes' WHERE org_id = $1`, [owner.org.id]);
  assert.deepEqual((await notices(owner, new Date(Date.now() - 86_400_000).toISOString())).runs, []);
  assert.deepEqual((await notices(owner, 'not a date')).runs, []);
});
