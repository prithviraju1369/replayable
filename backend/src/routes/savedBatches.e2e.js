// Saved batches (services/savedBatchService.js, helpers and batch order part 4), end to end against
// the real database: what may be saved, starting one by name, each line in order with each test
// starting from the one before, and the rest of a line skipped when one fails.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app } from '../app.js';
import { retryDeadlock, query, closePool } from '../db/connection.js';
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
  await retryDeadlock(() => query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]));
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
  const email = `e2e-saved-${name}-${stamp}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name: 'Owner' } });
  assert.equal(reg.status, 201, reg.text);
  const token = reg.data.token;
  const projectId = (await api('/projects', { method: 'POST', token, body: { name } })).data.project.id;
  const made = (await api('/orgs/current/api-keys', { method: 'POST', token, body: { name: 'PC', kind: 'worker' } })).data;
  const key = made.token || made.key || made.apiKey?.token;
  const pc = (await api('/workers/register', { method: 'POST', token: key, body: { name: `PC-${name}-${stamp}`, kind: 'local', hostname: 'pc', version: '1.1.44', capabilities: { engines: ['chromium'] } } })).data.worker;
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



const A = await workspace('alpha');
const env = (await api('/environments', { method: 'POST', token: A.token, body: { name: 'Shop' } })).data;
const envId = (env.environment || env).id;
const login = await newTest(A, 'Log in', [step(1, 'navigate', { url: 'https://shop.example.com/login' }), step(2, 'click', { locatorType: 'css', locatorValues: ['#go'] })]);
await api(`/sessions/${login}`, { method: 'PATCH', token: A.token, body: { helper: true } });
const order = await newTest(A, 'Makes an order', [use(1, login, 'Log in'), step(2, 'click', { locatorType: 'css', locatorValues: ['#buy'] })]);
const pays = await newTest(A, 'Pays for it', [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#pay'] })]);
const ships = await newTest(A, 'Ships it', [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#ship'] })]);
const browses = await newTest(A, 'Browses', [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#look'] })]);

test('what may be saved: tests of this workspace, each once, a unique name', async () => {
  const made = await api('/saved-batches', { method: 'POST', token: A.token, body: { name: 'Checkout flow', environmentId: envId, lines: [[order, pays, ships], [browses]] } });
  assert.equal(made.status, 201, made.text);
  assert.deepEqual(made.data.savedBatch.tests.map(l => l.map(t => t.title)), [['Makes an order', 'Pays for it', 'Ships it'], ['Browses']]);
  assert.equal(made.data.savedBatch.environment_name, 'Shop');
  assert.equal((await api('/saved-batches', { method: 'POST', token: A.token, body: { name: 'checkout FLOW', lines: [] } })).status, 409);
  const twice = await api('/saved-batches', { method: 'POST', token: A.token, body: { name: 'Twice', lines: [[pays], [pays]] } });
  assert.equal(twice.data.code, 'DUPLICATE_TEST');
  const B = await workspace('beta');
  const theirs = await newTest(B, 'Theirs', [step(1, 'navigate')]);
  assert.equal((await api('/saved-batches', { method: 'POST', token: A.token, body: { name: 'Other', lines: [[theirs]] } })).status, 404);
  assert.equal((await api(`/saved-batches/${made.data.savedBatch.id}`, { token: B.token })).status, 404, 'another workspace does not see it');
  // A test with data may be first in a line: it is marked, and runs once there (batch plans, part 4).
  const ds = (await api('/datasets', { method: 'POST', token: A.token, body: { name: 'Rows', columns: [{ name: 'ITEM' }] } })).data.dataset;
  await query('UPDATE sessions SET default_dataset_id = $2 WHERE id = $1', [ships, ds.id]);
  const rowsFirst = await api('/saved-batches', { method: 'POST', token: A.token, body: { name: 'Rows first', lines: [[ships, pays]] } });
  assert.equal(rowsFirst.status, 201, rowsFirst.text);
  assert.equal(rowsFirst.data.savedBatch.tests[0][0].data, true);
  await api(`/saved-batches/${rowsFirst.data.savedBatch.id}`, { method: 'DELETE', token: A.token });
  await query('UPDATE sessions SET default_dataset_id = NULL WHERE id = $1', [ships]);
  const renamed = await api(`/saved-batches/${made.data.savedBatch.id}`, { method: 'PUT', token: A.token, body: { name: 'Checkout' } });
  const { rows: logged } = await query("SELECT action FROM audit_events WHERE org_id = (SELECT org_id FROM projects WHERE id = $1) AND action LIKE 'saved_batch.%' ORDER BY created_at", [A.projectId]);
  assert.deepEqual(logged.map(r => r.action), ['saved_batch.created', 'saved_batch.created', 'saved_batch.deleted', 'saved_batch.changed'], 'kept in the audit log');
  assert.equal(renamed.data.savedBatch.name, 'Checkout');
});

const jobOf = async (runId) => (await query('SELECT status FROM jobs WHERE run_id = $1 ORDER BY created_at DESC LIMIT 1', [runId])).rows[0]?.status;
const lease = async (runId) => { const l = await api(`/workers/${A.pcId}/lease`, { method: 'POST', token: A.key, body: { runId } }); return l.status === 200 ? { job: l.data.job, fence: { 'X-Job-Id': l.data.job.id, 'X-Job-Attempt': String(l.data.job.attempts) } } : null; };
async function finish(l, status, values = null) {
  const runId = l.job.run_id;
  for (const a of l.job.payload.actions) await api(`/runs/${runId}/results`, { method: 'PUT', token: A.key, headers: l.fence, body: { result: { actionId: a.id, sequence: a.sequence, status: status === 'failed' ? 'failed' : 'passed' } } });
  if (status === 'completed' && l.job.payload.handOn) await api(`/runs/${runId}/handover`, { method: 'PUT', token: A.key, headers: l.fence, body: { handover: { values: values || {}, cookies: [], origins: [] } } });
  return api(`/runs/${runId}/status`, { method: 'PUT', token: A.key, headers: l.fence, body: { status } });
}
async function waitFor(fn, ms = 15000) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await new Promise(r => setTimeout(r, 200)); } }

test('started by name: a group runs in order on one computer, goes on after a failure; a test on its own runs side by side', async () => {
  const started = await api('/runs/batch', { method: 'POST', token: A.token, body: { savedBatch: 'checkout', execution: 'local' } });
  assert.equal(started.status, 201, started.text);
  const batchId = started.data.batchId;
  const runs = await waitFor(async () => { const { rows } = await query('SELECT r.id, s.title, r.hand_on, r.handover_from, r.group_key, r.group_pos FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.batch_id = $1', [batchId]); return rows.length === 4 && (await Promise.all(rows.map(r => jobOf(r.id)))).every(Boolean) ? rows : null; });
  const by = Object.fromEntries(runs.map(r => [r.title, r]));
  assert.equal(by['Log in'], undefined, 'no run of its own for the helper: the first test runs it as written');
  assert.equal(by['Pays for it'].handover_from, by['Makes an order'].id);
  assert.equal(by['Ships it'].handover_from, by['Pays for it'].id);
  assert.deepEqual([by['Makes an order'].group_pos, by['Pays for it'].group_pos, by['Ships it'].group_pos], [0, 1, 2]);
  assert.equal(by.Browses.group_key, null, 'a test on its own is in no group');
  assert.ok(runs.every(r => r.hand_on === false), 'nothing is handed through the platform');
  assert.deepEqual(await Promise.all(['Makes an order', 'Pays for it', 'Ships it', 'Browses'].map(t => jobOf(by[t].id))), ['queued', 'waiting', 'waiting', 'queued']);

  const o = await lease(by['Makes an order'].id);
  assert.deepEqual(o.job.payload.keep, { key: by['Makes an order'].group_key, pos: 0, last: false });
  assert.equal(o.job.payload.minApp, '1.1.44');
  assert.equal(o.job.payload.handover, undefined);
  assert.ok(o.job.payload.actions.some(a => a.action_type === 'click' && JSON.stringify(a).includes('#go')), 'the helper runs inside the first test');
  await finish(o, 'completed');
  // The next test of the group is this computer's only.
  const other = (await api('/workers/register', { method: 'POST', token: A.key, body: { name: `Other-${stamp}`, kind: 'local', hostname: 'o', version: '1.1.44', capabilities: { engines: ['chromium'] } } })).data.worker;
  const theirs = await api(`/workers/${other.id}/lease`, { method: 'POST', token: A.key, body: { runId: by['Pays for it'].id } });
  assert.notEqual(theirs.status, 200, 'another computer does not take the group\'s next test');
  const p = await lease(by['Pays for it'].id);
  assert.equal(p.job.payload.keep.pos, 1);
  await finish(p, 'failed');
  // A failed test: the group goes on.
  assert.equal(await jobOf(by['Ships it'].id), 'queued');
  const sh = await lease(by['Ships it'].id);
  assert.equal(sh.job.payload.keep.last, true);
  await finish(sh, 'completed');
  await finish(await lease(by.Browses.id), 'completed');
  const b = ((await api(`/runs/batch/${batchId}`, { token: A.token })).data);
  assert.equal((b.batch || b).status, 'failed');
  assert.equal((b.batch || b).saved_batch_name, 'Checkout');
  // Run again: the whole plan, in its order.
  const again = await api(`/runs/batch/${batchId}/rerun-failed`, { method: 'POST', token: A.token, body: {} });
  assert.equal(again.status, 201, again.text);
  assert.equal(again.data.whole, true);
  const ar = await waitFor(async () => { const { rows } = await query('SELECT r.id, s.title FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.batch_id = $1', [again.data.batchId]); return rows.length === 4 && (await Promise.all(rows.map(r => jobOf(r.id)))).every(Boolean) ? rows : null; });
  // The computer running the group goes away: the rest of the group is skipped, said.
  const ab = Object.fromEntries(ar.map(r => [r.title, r]));
  const first = await lease(ab['Makes an order'].id);
  await finish(first, 'completed');
  await query("UPDATE workers SET last_seen_at = NOW() - interval '1 hour' WHERE id = $1", [A.pcId]);
  await jobs.skipGroupsOfGoneComputers();
  const left = (await query('SELECT s.title, r.status, r.failure_reason FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.batch_id = $1 AND s.title IN ($2, $3) ORDER BY s.title', [again.data.batchId, 'Pays for it', 'Ships it'])).rows;
  assert.deepEqual(left.map(r => r.status), ['skipped', 'skipped']);
  assert.ok(left.every(r => /computer running this group stopped responding/.test(r.failure_reason)), JSON.stringify(left));
  await query("UPDATE workers SET last_seen_at = NOW() WHERE id = $1", [A.pcId]);
  await query("UPDATE runs SET status = 'failed' WHERE batch_id = $1 AND status IN ('queued','running')", [again.data.batchId]);
});

test('a pipeline key starts it by name; a name that is not one is said', async () => {
  const ci = (await api('/orgs/current/api-keys', { method: 'POST', token: A.token, body: { name: 'ci', kind: 'ci' } })).data.token;
  const nope = await api('/runs/batch', { method: 'POST', token: ci, body: { savedBatch: 'No such batch' } });
  assert.equal(nope.status, 404);
  assert.equal(nope.data.code, 'SAVED_BATCH_NOT_FOUND');
  assert.equal((await api('/runs/batch', { method: 'POST', token: ci, body: { savedBatch: 'Checkout', tag: 'x' } })).status, 400);
  const ok = await api('/runs/batch', { method: 'POST', token: ci, body: { savedBatch: 'Checkout' } });
  assert.equal(ok.status, 201, ok.text);
  await waitFor(async () => (await query('SELECT COUNT(*)::int AS n FROM runs WHERE batch_id = $1', [ok.data.batchId])).rows[0].n === 4);
  await query("UPDATE runs SET status = 'failed' WHERE batch_id = $1", [ok.data.batchId]);
});
