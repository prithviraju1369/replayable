// A step a computer's OLDER app could not do is stored with what happened and what to do,
// not with the old engine's own sentence; a cloud run's and an ordinary failure's are left
// as they are. Against the real database.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';
import { addRunResult, createRun } from './runService.js';

const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const stamp = Date.now().toString(36);
const email = `e2e-outdated-${stamp}@example.test`;
after(async () => {
  await new Promise(r => server.close(r));
  const { rows } = await query('SELECT id FROM users WHERE email = $1', [email]);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [rows.map(r => r.id)]);
  await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]);
  await query('DELETE FROM users WHERE id = ANY($1)', [rows.map(r => r.id)]);
  await closePool();
});
async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `outdated ${stamp}`, name: 'Owner' } });
const token = reg.data.token;
const projectId = (await api('/projects', { method: 'POST', token, body: { name: 'Shop' } })).data.project.id;
const sessionId = (await api('/sessions', { method: 'POST', token, body: { projectId, title: 'Values', startUrl: 'https://shop.example.com/' } })).data.session.id;
const values = JSON.stringify({ target: '2 values', each: [{ label: 'A', locators: ['#a'] }, { label: 'B', locators: ['#b'] }], rules: [] });
await api(`/sessions/${sessionId}/actions`, { method: 'PUT', token, body: { actions: [
  { sequence: 1, actionType: 'navigate', url: 'https://shop.example.com/', locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() },
  { sequence: 2, actionType: 'assert-list', url: 'https://shop.example.com/', locatorType: 'css', locatorValues: ['#a'], inputType: null, value: values, visualCheckData: null, capturedAt: Date.now() + 1 },
] } });
const actions = (await api(`/sessions/${sessionId}`, { token })).data.actions;
const listStep = actions.find(a => a.action_type === 'assert-list');
const saidOf = async (runId) => (await query('SELECT error_message FROM run_results WHERE run_id = $1 AND sequence = 2', [runId])).rows[0]?.error_message;
const OLD = 'assert-list does not say which items to look at';

test('a run on a computer with an older app: the step says the app is too old, and what to do', async () => {
  const run = await createRun(sessionId, 'dashboard', null, null, 'desktop', 'desktop');
  await addRunResult(run.id, { sequence: 2, actionId: listStep.id, status: 'failed', errorMessage: OLD });
  const said = await saidOf(run.id);
  assert.match(said, /^The Replayable app on that computer is older than this step needs/);
  assert.match(said, /Install the current version of the app there/);
  assert.ok(said.endsWith(`(The app said: ${OLD})`));
});

test('the cloud and an ordinary failure keep their own words', async () => {
  const hosted = await createRun(sessionId, 'dashboard', null, null, 'desktop', 'hosted');
  await addRunResult(hosted.id, { sequence: 2, actionId: listStep.id, status: 'failed', errorMessage: OLD });
  assert.equal(await saidOf(hosted.id), OLD);
  const own = await createRun(sessionId, 'dashboard', null, null, 'desktop', 'desktop');
  await addRunResult(own.id, { sequence: 2, actionId: listStep.id, status: 'failed', errorMessage: 'A should be the same as B, but it is “1”' });
  assert.equal(await saidOf(own.id), 'A should be the same as B, but it is “1”');
});
