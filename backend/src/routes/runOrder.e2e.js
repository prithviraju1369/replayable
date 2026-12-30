// Helpers and batch order, part 3 (services/runOrderService.js), end to end against the real
// database: a test that starts with a helper runs after the helper's own run, from what it handed
// on; it is skipped when the helper did not pass; in a batch a helper runs once for all its tests.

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

after(async () => {
  await new Promise(r => server.close(r));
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
async function workspace(name) {
  const email = `e2e-order-${name}-${stamp}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name: 'Owner' } });
  assert.equal(reg.status, 201, reg.text);
  const token = reg.data.token;
  const projectId = (await api('/projects', { method: 'POST', token, body: { name } })).data.project.id;
  const made = (await api('/orgs/current/api-keys', { method: 'POST', token, body: { name: 'PC', kind: 'worker' } })).data;
  const key = made.token || made.key || made.apiKey?.token;
  const pc = (await api('/workers/register', { method: 'POST', token: key, body: { name: `PC-${name}-${stamp}`, kind: 'local', hostname: 'pc', version: '1.1.43', capabilities: { engines: ['chromium'] } } })).data.worker;
  return { token, projectId, key, pcId: pc.id };
}
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: 'https://shop.example.com/', locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
const use = (sequence, sessionId, title) => step(sequence, 'run-test', { url: null, value: JSON.stringify({ sessionId, title }) });
async function newTest(ws, title, steps) {
  const s = await api('/sessions', { method: 'POST', token: ws.token, body: { projectId: ws.projectId, title, metadata: { url: 'https://shop.example.com/' } } });
  const id = s.data.session.id;
  const put = await api(`/sessions/${id}/actions`, { method: 'PUT', token: ws.token, body: { actions: steps } });
  assert.equal(put.status, 200, put.text);
  await api(`/sessions/${id}/complete`, { method: 'PUT', token: ws.token, body: {} });
  return id;
}

const handover = { values: { ORDER_ID: 'ORD-7' }, cookies: [{ name: 'sid', value: 'abc', domain: 'shop.example.com', path: '/' }], origins: [] };
const lease = async (ws, runId) => { const l = await api(`/workers/${ws.pcId}/lease`, { method: 'POST', token: ws.key, body: runId ? { runId } : {} }); return l.status === 200 ? { job: l.data.job, fence: { 'X-Job-Id': l.data.job.id, 'X-Job-Attempt': String(l.data.job.attempts) } } : null; };
async function finish(ws, l, status, { handOn = true } = {}) {
  const runId = l.job.run_id;
  for (const a of l.job.payload.actions) await api(`/runs/${runId}/results`, { method: 'PUT', token: ws.key, headers: l.fence, body: { result: { actionId: a.id, sequence: a.sequence, status: status === 'failed' ? 'failed' : 'passed', errorMessage: status === 'failed' ? 'Button “Sign in” was not found' : null } } });
  if (status === 'completed' && handOn) await api(`/runs/${runId}/handover`, { method: 'PUT', token: ws.key, headers: l.fence, body: { handover } });
  return api(`/runs/${runId}/status`, { method: 'PUT', token: ws.key, headers: l.fence, body: { status } });
}
const jobOf = async (runId) => (await query('SELECT status, payload FROM jobs WHERE run_id = $1 ORDER BY created_at DESC LIMIT 1', [runId])).rows[0];
const runOf = async (runId) => (await query('SELECT status, failure_reason, hand_on, handover_from FROM runs WHERE id = $1', [runId])).rows[0];

const A = await workspace('alpha');
await api('/environments', { method: 'POST', token: A.token, body: { name: 'Shop' } });
const login = await newTest(A, 'Log in', [step(1, 'navigate', { url: 'https://shop.example.com/login' }), step(2, 'click', { locatorType: 'css', locatorValues: ['#go'] })]);
await api(`/sessions/${login}`, { method: 'PATCH', token: A.token, body: { helper: true } });
const buys = await newTest(A, 'Buys', [use(1, login, 'Log in'), step(2, 'click', { locatorType: 'css', locatorValues: ['#buy'] })]);
const returns = await newTest(A, 'Returns', [use(1, login, 'Log in'), step(2, 'click', { locatorType: 'css', locatorValues: ['#return'] })]);
await newTest(A, 'Browses', [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#look'] })]);

test('a test that starts with a helper: the helper runs first, then the test, from what it handed on', async () => {
  const started = await api(`/sessions/${buys}/run`, { method: 'POST', token: A.token, body: { execution: 'local' } });
  assert.equal(started.status, 201, started.text);
  const { run, helperRun } = started.data;
  assert.equal(helperRun.title, 'Log in');
  assert.equal((await jobOf(run.id)).status, 'waiting');
  const mine = await jobOf(run.id);
  assert.deepEqual(mine.payload.actions.map(a => a.action_type), ['click'], 'the helper\'s steps are not in the test\'s own run');
  assert.equal(mine.payload.minApp, '1.1.43');
  // Nothing takes the waiting run; the helper's run is taken.
  assert.equal(await lease(A, run.id), null);
  const h = await lease(A, helperRun.id);
  assert.equal(h.job.payload.handOn, true);
  assert.equal((await finish(A, h, 'completed')).data.run.status, 'completed');
  assert.equal((await jobOf(run.id)).status, 'queued');
  const t = await lease(A, run.id);
  assert.deepEqual(t.job.payload.handover.values, { ORDER_ID: 'ORD-7' });
  assert.equal((await api(`/runs/${run.id}`, { token: A.token })).data.run.starts_from.title, 'Log in');
  await finish(A, t, 'completed');
  // Nothing needs the helper's handover any more: it is gone.
  assert.equal((await query('SELECT 1 FROM run_handovers WHERE run_id = $1', [helperRun.id])).rows.length, 0);
});

test('the helper failed: the test is skipped, with the reason', async () => {
  const { run, helperRun } = (await api(`/sessions/${buys}/run`, { method: 'POST', token: A.token, body: { execution: 'local' } })).data;
  await finish(A, await lease(A, helperRun.id), 'failed');
  const r = await runOf(run.id);
  assert.equal(r.status, 'skipped');
  assert.match(r.failure_reason, /Skipped: “Log in” did not pass/);
  assert.equal((await jobOf(run.id)).status, 'failed');
});

test('the helper passed without handing on (an old app): the test is skipped and says to update', async () => {
  const { run, helperRun } = (await api(`/sessions/${buys}/run`, { method: 'POST', token: A.token, body: { execution: 'local' } })).data;
  await finish(A, await lease(A, helperRun.id), 'completed', { handOn: false });
  const r = await runOf(run.id);
  assert.equal(r.status, 'skipped');
  assert.match(r.failure_reason, /too old to hand on/);
});

test('in the person\'s own browser the helper\'s steps run inside the test, as before', async () => {
  const b = await api(`/sessions/${buys}/run`, { method: 'POST', token: A.token, body: { execution: 'browser' } });
  assert.equal(b.status, 201, b.text);
  assert.equal(b.data.helperRun, undefined);
  assert.equal(b.data.job.actions.length, 3);
  await query("UPDATE runs SET status = 'failed' WHERE id = $1", [b.data.run.id]);
});

async function waitFor(fn, ms = 15000) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await new Promise(r => setTimeout(r, 200)); } }

test('a batch: the helper runs once for both tests that use it; it fails, both are skipped, the batch failed', async () => {
  const b = await api('/runs/batch', { method: 'POST', token: A.token, body: { all: true, projectIds: [A.projectId], environmentName: 'Shop', execution: 'local' } });
  assert.equal(b.status, 201, b.text);
  const batchId = b.data.batchId;
  const runs = await waitFor(async () => { const { rows } = await query('SELECT r.id, s.title, j.status AS job FROM runs r JOIN sessions s ON s.id = r.session_id LEFT JOIN jobs j ON j.run_id = r.id WHERE r.batch_id = $1 ORDER BY s.title', [batchId]); return rows.length === 4 && rows.every(r => r.job) ? rows : null; });
  assert.deepEqual(runs.map(r => [r.title, r.job]), [['Browses', 'queued'], ['Buys', 'waiting'], ['Log in', 'queued'], ['Returns', 'waiting']]);
  const helperRun = runs.find(r => r.title === 'Log in').id;
  await finish(A, await lease(A, helperRun), 'failed');
  await finish(A, await lease(A, runs.find(r => r.title === 'Browses').id), 'completed', { handOn: false });
  for (const t of ['Buys', 'Returns']) assert.equal((await runOf(runs.find(r => r.title === t).id)).status, 'skipped');
  const batch = (await api(`/runs/batch/${batchId}`, { token: A.token })).data;
  assert.equal((batch.batch || batch).status, 'failed');
  const listed = (await api('/runs/batch', { token: A.token })).data;
  const row = (listed.batches || listed.items || []).find(x => x.id === batchId);
  assert.ok(row, JSON.stringify(Object.keys(listed)));
  assert.equal(row.skipped_count, 2);
  assert.match(row.verdict_line, /2 skipped because the tests they start from did not pass/);
  // How long it took: the two that ran, side by side (0–30 s and 10–45 s); the skipped ones never started.
  const at = (title, from, to) => query(`UPDATE runs SET started_at = b.created_at + $2 * interval '1 second', completed_at = b.created_at + $3 * interval '1 second' FROM run_batches b WHERE b.id = runs.batch_id AND runs.id = $1`, [runs.find(r => r.title === title).id, from, to]);
  await at('Log in', 0, 30); await at('Browses', 10, 45);
  const tookOf = async () => [(await api(`/runs/batch/${batchId}`, { token: A.token })).data.batch.took_ms, (await api('/runs/batch', { token: A.token })).data.batches.find(x => x.id === batchId).took_ms];
  assert.deepEqual(await tookOf(), [45000, 45000]);
  await query("UPDATE run_batches SET status = 'running' WHERE id = $1", [batchId]);
  assert.deepEqual(await tookOf(), [null, null], 'no time is said while it runs');
  await query("UPDATE run_batches SET status = 'failed' WHERE id = $1", [batchId]);
});
