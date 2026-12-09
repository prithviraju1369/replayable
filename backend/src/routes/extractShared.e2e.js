// "Make these steps a shared test": steps next to each other move into a new test of the
// same project, the first test runs them from it, and a run is made of the same steps as
// before. Against the real database and the app in this process.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';
import { actionsForRun } from '../services/includedTestsService.js';

const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const stamp = Date.now().toString(36);
const email = `e2e-extract-${stamp}@example.test`;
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
const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `extract ${stamp}`, name: 'Owner' } });
const token = reg.data.token;
const projectId = (await api('/projects', { method: 'POST', token, body: { name: 'Shop' } })).data.project.id;
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: 'https://shop.example.com/', locatorType: extra.locatorValues ? 'css' : null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
async function makeTest(title, actions) {
  const id = (await api('/sessions', { method: 'POST', token, body: { projectId, title, metadata: { url: 'https://shop.example.com/' } } })).data.session.id;
  await api(`/sessions/${id}/actions`, { method: 'PUT', token, body: { actions } });
  await api(`/sessions/${id}/complete`, { method: 'PUT', token, body: {} });
  return id;
}
const stepsOf = async (id) => (await api(`/sessions/${id}`, { token })).data.actions;
const kinds = (actions) => actions.map(a => `${a.action_type}${a.locator_value_1 ? ` ${a.locator_value_1}` : ''}`);

test('steps next to each other become a shared test, and a run is made of the same steps as before', async () => {
  const id = await makeTest('Buy a shirt', [
    step(1, 'navigate'),
    step(2, 'fill', { locatorValues: ['#email'], value: 'ana@example.com' }),
    step(3, 'fill', { locatorValues: ['#password'], value: 'hunter22-secret' }),
    step(4, 'click', { locatorValues: ['#sign-in'] }),
    step(5, 'click', { locatorValues: ['#buy'] }),
    step(6, 'assert-text-visible', { value: 'Order placed' }),
  ]);
  const before = await stepsOf(id);
  const flatBefore = kinds((await actionsForRun(id)).actions);
  const chosen = before.filter(a => [2, 3, 4].includes(a.sequence)).map(a => a.id);
  const made = await api(`/sessions/${id}/extract-shared`, { method: 'POST', token, body: { actionIds: chosen, title: 'Sign in' } });
  assert.equal(made.status, 201, made.text);
  const shared = made.data.shared;
  assert.equal(shared.title, 'Sign in');
  assert.deepEqual(kinds(await stepsOf(shared.id)), ['fill #email', 'fill #password', 'click #sign-in'], 'the shared test holds the moved steps, in order');
  const now = await stepsOf(id);
  assert.deepEqual(now.map(a => [a.sequence, a.action_type]), [[1, 'navigate'], [2, 'run-test'], [3, 'click'], [4, 'assert-text-visible']]);
  assert.deepEqual(JSON.parse(now[1].value), { sessionId: shared.id, title: 'Sign in' });
  // A run is made of the very same steps as before the move.
  assert.deepEqual(kinds((await actionsForRun(id)).actions), flatBefore);
  // And the shared test belongs to the same project.
  assert.equal((await query('SELECT project_id FROM sessions WHERE id = $1', [shared.id])).rows[0].project_id, projectId);
});

test('refused in words: no name, steps that are not next to each other, half of a block, every step, a step of another test', async () => {
  const id = await makeTest('Blocks', [
    step(1, 'navigate'),
    step(2, 'block-start', { url: null, value: JSON.stringify({ kind: 'repeat', times: 2 }) }),
    step(3, 'click', { locatorValues: ['#more'] }),
    step(4, 'block-end', { url: null }),
    step(5, 'click', { locatorValues: ['#done'] }),
  ]);
  const all = await stepsOf(id);
  const ids = (...seq) => all.filter(a => seq.includes(a.sequence)).map(a => a.id);
  const ask = (actionIds, title = 'Part') => api(`/sessions/${id}/extract-shared`, { method: 'POST', token, body: { actionIds, title } });
  assert.match((await ask(ids(3), '  ')).data.error, /Give the shared test a name/);
  assert.match((await ask(ids(1, 3))).data.error, /next to each other/);
  assert.match((await ask(ids(2, 3))).data.error, /start of a block without its end/);
  assert.match((await ask(ids(3, 4))).data.error, /start of a block without its end, or its end without its start/);
  assert.match((await ask(ids(1, 2, 3, 4, 5))).data.error, /all of the test's steps/);
  const other = await makeTest('Other', [step(1, 'navigate'), step(2, 'click', { locatorValues: ['#x'] })]);
  assert.equal((await ask([(await stepsOf(other))[1].id])).status, 400);
  assert.equal((await stepsOf(id)).length, 5, 'a refusal changes nothing');
  // A whole block can be moved.
  const whole = await ask(ids(2, 3, 4), 'Load everything');
  assert.equal(whole.status, 201, whole.text);
  assert.deepEqual((await stepsOf(id)).map(a => a.action_type), ['navigate', 'run-test', 'click']);
});
