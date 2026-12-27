// Review of the batch and test pages, 2026-12-28: what a waiting run waits for, what deleting data touches,
// rows counted by name, and browser settings checked when saved.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { randomUUID } from 'node:crypto';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';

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
  const email = `e2e-fixes-${name}-${stamp}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name: 'Asha' } });
  assert.equal(reg.status, 201, reg.text);
  const token = reg.data.token;
  const projectId = (await api('/projects', { method: 'POST', token, body: { name } })).data.project.id;
  const made = (await api('/orgs/current/api-keys', { method: 'POST', token, body: { name: 'PC', kind: 'worker' } })).data;
  const key = made.token || made.key || made.apiKey?.token;
  const pc = (await api('/workers/register', { method: 'POST', token: key, body: { name: `PC-${name}-${stamp}`, kind: 'local', hostname: 'pc', version: '1.1.59', capabilities: { engines: ['chromium'] } } })).data.worker;
  return { token, projectId, key, pcId: pc.id, email };
}
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: 'https://shop.example.com/', locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
async function newTest(ws, title) {
  const id = (await api('/sessions', { method: 'POST', token: ws.token, body: { projectId: ws.projectId, title, metadata: { url: 'https://shop.example.com/' } } })).data.session.id;
  const put = await api(`/sessions/${id}/actions`, { method: 'PUT', token: ws.token, body: { actions: [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#go'] })] } });
  assert.equal(put.status, 200, put.text);
  await api(`/sessions/${id}/complete`, { method: 'PUT', token: ws.token, body: {} });
  return id;
}
// The answer comes before the job is made; `now`: do not wait for it.
const start = async (ws, id, now = false) => { const r = await api(`/sessions/${id}/run`, { method: 'POST', token: ws.token, body: { execution: 'local' } }); assert.ok(r.data.run, r.text); if (!now) await until('its job', async () => (await jobsOf(r.data.run.id)).length); return r.data.run; };

const jobsOf = async (id) => (await query('SELECT * FROM jobs WHERE run_id = $1 ORDER BY created_at', [id])).rows;
const until = async (what, fn) => { for (let i = 0; i < 100; i++) { const v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, 50)); } assert.fail(`waited in vain: ${what}`); };

const localStep = (s) => ({ ...s, url: 'http://localhost:4400/' });
async function localTest(ws, title) {
  const id = await newTest(ws, title);
  const put = await api(`/sessions/${id}/actions`, { method: 'PUT', token: ws.token, body: { actions: [localStep(step(1, 'navigate')), localStep(step(2, 'click', { locatorType: 'css', locatorValues: ['#go'] }))] } });
  assert.equal(put.status, 200, put.text);
  return id;
}

test('a run and a batch that only a closed computer can take say what they wait for', async () => {
  const ws = await workspace('wait');
  const id = await localTest(ws, 'Local test');
  // The only computer is online: it waits its turn, not for somebody to open the app.
  const run = await start(ws, id);
  assert.equal((await api(`/runs/${run.id}`, { token: ws.token })).data.run.waiting_for_computer, null);
  await query("UPDATE workers SET last_seen_at = NOW() - INTERVAL '1 hour' WHERE id = $1", [ws.pcId]);
  assert.equal((await api(`/runs/${run.id}`, { token: ws.token })).data.run.waiting_for_computer, 'localhost');
  const batch = await api('/runs/batch', { method: 'POST', token: ws.token, body: { all: true, environmentName: null, environmentId: null, asRecorded: true } });
  assert.ok(batch.data.batchId, batch.text);
  await until('the batch says it', async () => (await api(`/runs/batch/${batch.data.batchId}`, { token: ws.token })).data.batch.waiting_for_computer === 'localhost');
});

test('deleting data names every test and plan that runs with it, a plan with a tab once', async () => {
  const ws = await workspace('data');
  const one = await newTest(ws, 'With a list');
  const dataset = (await api('/datasets', { method: 'POST', token: ws.token, body: { name: `people ${stamp}` } })).data.dataset;
  const csv = await api(`/datasets/${dataset.id}/rows/import`, { method: 'POST', token: ws.token, body: { csv: 'identifier,username\nQ,1\nQ,2\nQ,3\nR,4' } });
  assert.deepEqual([csv.data.imported, csv.data.repeated, csv.data.rows.length], [2, 2, 2], csv.text);
  const q = csv.data.rows.find(r => r.identifier === 'Q');
  await query('INSERT INTO session_data (session_id, dataset_id, row_ids) VALUES ($1, $2, $3)', [one, dataset.id, JSON.stringify([q.id])]);
  await query('UPDATE sessions SET data_list_set = true WHERE id = $1', [one]);
  const env = (await api('/environments', { method: 'POST', token: ws.token, body: { name: `staging-${stamp}` } })).data.environment;
  const org = (await query('SELECT org_id FROM projects WHERE id = $1', [ws.projectId])).rows[0].org_id;
  const { rows: [main] } = await query('INSERT INTO saved_batches (org_id, name, lines) VALUES ($1, $2, $3) RETURNING id', [org, 'Nightly', JSON.stringify([[one]])]);
  await query('INSERT INTO saved_batches (org_id, parent_id, name, environment_id, lines, group_rows) VALUES ($1, $2, $3, $4, $5, $6)', [org, main.id, 'Nightly', env.id, JSON.stringify([[one]]), JSON.stringify([[{ datasetId: dataset.id, rowId: q.id }]])]);
  const listed = (await api('/datasets', { token: ws.token })).data.datasets.find(d => d.id === dataset.id);
  assert.deepEqual([listed.test_count, listed.plan_names], [1, ['Nightly']]);
  const rows = (await api(`/datasets/${dataset.id}/rows`, { token: ws.token })).data.rows;
  assert.deepEqual(rows.map(r => [r.identifier, r.test_count, r.plan_names]), [['Q', 1, ['Nightly']], ['R', 0, []]]);
  // The environment's delete question names the plan although only a tab of it runs there.
  assert.deepEqual((await api(`/environments/${env.id}/usage`, { token: ws.token })).data.usage.plans, ['Nightly']);
});

test('an environment refuses a language or timezone a run would not know', async () => {
  const ws = await workspace('env');
  const env = (await api('/environments', { method: 'POST', token: ws.token, body: { name: `tz-${stamp}` } })).data.environment;
  for (const [key, value] of [['BROWSER_TIMEZONE', 'Not/AZone'], ['BROWSER_LOCALE', 'german please']]) {
    const r = await api(`/environments/${env.id}/variables/${key}`, { method: 'PUT', token: ws.token, body: { value } });
    assert.deepEqual([r.status, r.data.code], [400, 'INVALID_BROWSER_SETTING'], r.text);
  }
  assert.equal((await api(`/environments/${env.id}/variables/BROWSER_TIMEZONE`, { method: 'PUT', token: ws.token, body: { value: 'Asia/Kolkata' } })).status, 200);
});
