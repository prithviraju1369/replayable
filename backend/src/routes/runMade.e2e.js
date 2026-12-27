// "Made new for this run" (runs.made, lib/generatedValues.js madeForReader), end to end against the
// real database and the app in this process: a single run, a run in the person's own browser and a
// batch's run each keep the values they made up, exactly the ones their steps are sent with; a made-up
// password is kept nowhere; a run of a test that makes nothing up keeps nothing.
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
const emails = []; const pools = [];

after(async () => {
  await new Promise(r => server.close(r));
  if (pools.length) await query('DELETE FROM workers WHERE id = ANY($1)', [pools]);
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]);
  const ids = rows.map(r => r.id);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
  await query('DELETE FROM environments WHERE org_id = ANY($1)', [orgs.map(o => o.org_id)]);
  await retryDeadlock(() => query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]));
  await query('DELETE FROM users WHERE id = ANY($1)', [ids]);
  await closePool();
});

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
const email = `e2e-made-${stamp}@example.test`; emails.push(email);
const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `Made ${stamp}`, name: 'Owner' } });
assert.equal(reg.status, 201, reg.text);
const owner = { token: reg.data.token, org: reg.data.org };

const pool = await jobs.registerWorker({ orgId: null, kind: 'hosted', name: `pool-${stamp}` }); pools.push(pool.id);
const projectId = (await api('/projects', { method: 'POST', token: owner.token, body: { name: 'Made' } })).data.project.id;
const environment = (await api('/environments', { method: 'POST', token: owner.token, body: { name: `made-${stamp}` } })).data.environment;
assert.ok(environment?.id, 'an environment for the batch');

const step = (sequence, actionType, value, more = {}) => ({ sequence, actionType, url: 'https://shop.example.com/signup', locatorType: 'css', locatorValues: more.locatorValues || ['#x'], inputType: more.inputType || null, value, visualCheckData: null, capturedAt: Date.now() + sequence });
async function newTest(title, actions, tags = []) {
  const id = (await api('/sessions', { method: 'POST', token: owner.token, body: { projectId, title, metadata: { url: 'https://shop.example.com/' } } })).data.session.id;
  assert.equal((await api(`/sessions/${id}/actions`, { method: 'PUT', token: owner.token, body: { actions } })).status, 200);
  await api(`/sessions/${id}/complete`, { method: 'PUT', token: owner.token, body: {} });
  if (tags.length) assert.equal((await api(`/sessions/${id}`, { method: 'PATCH', token: owner.token, body: { tags } })).status, 200);
  return id;
}
const signUp = [
  { sequence: 1, actionType: 'navigate', url: 'https://shop.example.com/signup', locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() },
  step(2, 'fill', '{{UNIQUE_EMAIL}}', { locatorValues: ['#email'], inputType: 'email' }),
  step(3, 'fill', '{{UNIQUE_TEXT}}', { locatorValues: ['#password'], inputType: 'password' }),
  step(4, 'fill', '{{RANDOM_NUMBER_1_TO_28}}', { locatorValues: ['#day'], inputType: 'text' }),
];
const tag = `made-${stamp}`;
const testId = await newTest('Sign up', signUp, [tag]);
const plainId = await newTest('Nothing made up', [signUp[0], step(2, 'fill', 'Janet', { locatorValues: ['#name'] })]);

const runOf = async (id) => (await api(`/runs/${id}`, { token: owner.token })).data.run;
async function jobOf(runId) {
  let job = null;
  for (let i = 0; i < 100 && !job; i++) { job = await jobs.getJobForRun(runId); if (!job) await new Promise(r => setTimeout(r, 50)); }
  return job;
}
// What a run keeps: the made-up number, as its job carries it; neither the made-up password nor the
// email made from the same id; never the password's text anywhere in the run.
function keptRight(run, variables) {
  assert.ok(run.made, 'the run keeps what it made up');
  assert.deepEqual(run.made.shown, { RANDOM_NUMBER_1_TO_28: variables.RANDOM_NUMBER_1_TO_28 });
  assert.match(run.made.shown.RANDOM_NUMBER_1_TO_28, /^[1-9]\d?$/);
  assert.deepEqual(run.made.hidden, { UNIQUE_TEXT: 'password', UNIQUE_EMAIL: 'same' });
  assert.match(variables.UNIQUE_TEXT, /^[a-z][a-z0-9]{7}$/);
  assert.ok(!JSON.stringify(run).includes(variables.UNIQUE_TEXT), 'the made-up password is kept nowhere on the run');
}

test('a single run keeps the values it made up, as its job is sent them', async () => {
  const started = await api(`/sessions/${testId}/run`, { method: 'POST', token: owner.token, body: {} });
  assert.equal(started.status, 201, started.text);
  const job = await jobOf(started.data.run.id);
  assert.ok(job, 'queued');
  keptRight(await runOf(started.data.run.id), job.payload.variables);
});

test('a run in the person\'s own browser keeps them too: the values its steps are handed', async () => {
  const started = await api(`/sessions/${testId}/run`, { method: 'POST', token: owner.token, body: { execution: 'browser', triggeredBy: 'extension' } });
  assert.equal(started.status, 201, started.text);
  const steps = started.data.job.actions;
  const variables = { RANDOM_NUMBER_1_TO_28: steps[3].value, UNIQUE_TEXT: steps[2].value };
  keptRight(await runOf(started.data.run.id), variables);
});

test('a batch\'s run, created before its values exist, keeps them once they do', async () => {
  const started = await api('/runs/batch', { method: 'POST', token: owner.token, body: { tag, environmentName: environment.name } });
  assert.equal(started.status, 201, started.text);
  const { rows: [r] } = await query('SELECT id FROM runs WHERE batch_id = $1 AND session_id = $2', [started.data.batchId, testId]);
  assert.ok(r, 'the batch made a run of the test');
  const job = await jobOf(r.id);
  assert.ok(job, 'queued');
  keptRight(await runOf(r.id), job.payload.variables);
});

test('a run of a test that makes nothing up keeps nothing', async () => {
  const started = await api(`/sessions/${plainId}/run`, { method: 'POST', token: owner.token, body: {} });
  assert.equal(started.status, 201, started.text);
  assert.equal((await runOf(started.data.run.id)).made, null);
});
