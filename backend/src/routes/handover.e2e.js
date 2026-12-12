// What one run hands to the next (services/handoverService.js, part 2 of helpers and batch
// order), end to end against the real database: only the worker doing a run asked to hand on
// may send it, it is kept encrypted, and only the run of the same organization that names it
// gets it, in the job it leases.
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
  const email = `e2e-hand-${name}-${stamp}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name: 'Owner' } });
  assert.equal(reg.status, 201, reg.text);
  const token = reg.data.token;
  const projectId = (await api('/projects', { method: 'POST', token, body: { name } })).data.project.id;
  const made = (await api('/orgs/current/api-keys', { method: 'POST', token, body: { name: 'PC', kind: 'worker' } })).data;
  const key = made.token || made.key || made.apiKey?.token;
  const pc = (await api('/workers/register', { method: 'POST', token: key, body: { name: `PC-${name}-${stamp}`, kind: 'desktop', hostname: 'pc', version: '1.1.28', capabilities: { engines: ['chromium'] } } })).data.worker;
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

const handover = { values: { ORDER_ID: 'ORD-7' }, cookies: [{ name: 'sid', value: 'secret-cookie-42', domain: '.shop.example.com', path: '/', httpOnly: true }], origins: [{ origin: 'https://shop.example.com', localStorage: [{ name: 'theme', value: 'dark' }] }] };
async function startAndLease(ws, testId) {
  const started = await api(`/sessions/${testId}/run`, { method: 'POST', token: ws.token, body: { execution: 'local' } });
  assert.equal(started.status, 201, started.text);
  const runId = started.data.run.id;
  return { runId, lease: async () => { const l = await api(`/workers/${ws.pcId}/lease`, { method: 'POST', token: ws.key, body: { runId } }); assert.equal(l.status, 200, l.text); return { job: l.data.job, fence: { 'X-Job-Id': l.data.job.id, 'X-Job-Attempt': String(l.data.job.attempts) } }; } };
}

async function pass(ws, runId, fence, job) {
  for (const a of job.payload.actions) await api(`/runs/${runId}/results`, { method: 'PUT', token: ws.key, headers: fence, body: { result: { actionId: a.id, sequence: a.sequence, status: 'passed' } } });
  const done = await api(`/runs/${runId}/status`, { method: 'PUT', token: ws.key, headers: fence, body: { status: 'completed' } });
  assert.equal(done.data.run.status, 'completed', done.text);
}

const A = await workspace('alpha');
const signIn = await newTest(A, 'Sign in', [step(1, 'navigate')]);
const buys = await newTest(A, 'Buys', [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#buy'] })]);

test('a run asked to hand on keeps its handover encrypted; the run that names it gets it in its job', async () => {
  const first = await startAndLease(A, signIn);
  await query('UPDATE runs SET hand_on = TRUE WHERE id = $1', [first.runId]);
  const { job, fence } = await first.lease();
  assert.equal(job.payload.handOn, true);
  assert.equal(job.payload.handover, undefined);
  // Without the job's fence (a key, but not the worker doing it), refused.
  assert.equal((await api(`/runs/${first.runId}/handover`, { method: 'PUT', token: A.key, body: { handover } })).status, 403);
  const put = await api(`/runs/${first.runId}/handover`, { method: 'PUT', token: A.key, headers: fence, body: { handover } });
  assert.equal(put.status, 200, put.text);
  assert.deepEqual([put.data.values, put.data.cookies, put.data.origins], [1, 1, 1]);
  const { rows: [kept] } = await query('SELECT data_encrypted FROM run_handovers WHERE run_id = $1', [first.runId]);
  assert.ok(!kept.data_encrypted.includes('secret-cookie-42'), 'kept encrypted');
  // The run that starts from it (a handover nobody waits for is removed when its run ends).
  const next = await startAndLease(A, buys);
  await query('UPDATE runs SET handover_from = $2 WHERE id = $1', [next.runId, first.runId]);
  await pass(A, first.runId, fence, job);
  // The run page and the API never give it back.
  assert.ok(!(await api(`/runs/${first.runId}`, { token: A.token })).text.includes('secret-cookie-42'));
  const got = await next.lease();
  assert.deepEqual(got.job.payload.handover.values, { ORDER_ID: 'ORD-7' });
  assert.equal(got.job.payload.handover.cookies[0].value, 'secret-cookie-42');
  // Not stored in the job.
  const { rows: [stored] } = await query('SELECT payload FROM jobs WHERE id = $1', [got.job.id]);
  assert.equal(stored.payload.handover, undefined);
});

test('a run not asked to hand on cannot send one; a failed run hands nothing on; another workspace gets nothing', async () => {
  const plain = await startAndLease(A, signIn);
  const p = await plain.lease();
  const refused = await api(`/runs/${plain.runId}/handover`, { method: 'PUT', token: A.key, headers: p.fence, body: { handover } });
  assert.equal(refused.status, 409);
  assert.equal(refused.data.code, 'NOT_HANDING_ON');
  await pass(A, plain.runId, p.fence, p.job);

  const failing = await startAndLease(A, signIn);
  await query('UPDATE runs SET hand_on = TRUE WHERE id = $1', [failing.runId]);
  const f = await failing.lease();
  await api(`/runs/${failing.runId}/handover`, { method: 'PUT', token: A.key, headers: f.fence, body: { handover } });
  await api(`/runs/${failing.runId}/status`, { method: 'PUT', token: A.key, headers: f.fence, body: { status: 'failed' } });
  const after = await startAndLease(A, buys);
  await query('UPDATE runs SET handover_from = $2 WHERE id = $1', [after.runId, failing.runId]);
  assert.equal((await after.lease()).job.payload.handover, undefined, 'a failed run is no run to start from');
  await query("UPDATE runs SET status = 'failed' WHERE id = $1", [after.runId]);

  // A run of another workspace that names a run of this one gets nothing.
  const kept = await startAndLease(A, signIn);
  await query('UPDATE runs SET hand_on = TRUE WHERE id = $1', [kept.runId]);
  const k = await kept.lease();
  await api(`/runs/${kept.runId}/handover`, { method: 'PUT', token: A.key, headers: k.fence, body: { handover } });
  const ours = await startAndLease(A, buys);
  await query('UPDATE runs SET handover_from = $2 WHERE id = $1', [ours.runId, kept.runId]);
  await pass(A, kept.runId, k.fence, k.job);
  const B = await workspace('beta');
  const bTest = await newTest(B, 'Other', [step(1, 'navigate')]);
  const theirs = await startAndLease(B, bTest);
  await query('UPDATE runs SET handover_from = $2 WHERE id = $1', [theirs.runId, kept.runId]);
  assert.equal((await theirs.lease()).job.payload.handover, undefined);
  assert.ok((await ours.lease()).job.payload.handover, 'while the run of the same workspace gets it');
});

test('a handover too big or of the wrong shape is refused; expired ones are removed', async () => {
  const { cleanHandover, removeExpiredHandovers } = await import('../services/handoverService.js');
  assert.equal(cleanHandover('x'), null);
  assert.deepEqual(cleanHandover({ values: { ok: 'a', 'bad name': 'b', n: 3 }, cookies: [{ name: 'a' }], origins: [{ origin: 'file:///etc' }] }), { values: { ok: 'a' }, cookies: [], origins: [] });
  const r = await startAndLease(A, signIn);
  await query('UPDATE runs SET hand_on = TRUE WHERE id = $1', [r.runId]);
  const l = await r.lease();
  const big = await api(`/runs/${r.runId}/handover`, { method: 'PUT', token: A.key, headers: l.fence, body: { handover: { values: {}, cookies: [], origins: [{ origin: 'https://shop.example.com', localStorage: Array.from({ length: 20 }, (_, i) => ({ name: `k${i}`, value: 'x'.repeat(99_000) })) }] } } });
  assert.equal(big.status, 413);
  await api(`/runs/${r.runId}/handover`, { method: 'PUT', token: A.key, headers: l.fence, body: { handover } });
  await query("UPDATE run_handovers SET expires_at = NOW() - INTERVAL '1 minute' WHERE run_id = $1", [r.runId]);
  assert.ok(await removeExpiredHandovers() >= 1);
  assert.equal((await query('SELECT 1 FROM run_handovers WHERE run_id = $1', [r.runId])).rows.length, 0);
  await pass(A, r.runId, l.fence, l.job);
});
