// "Start after a test" for Ask Replayable: the tests a run may start after, and what the
// assistant's browser is handed.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';
import * as startAfter from './agentStartAfterService.js';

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

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
async function workspace(name) {
  const email = `e2e-after-${name}-${stamp}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name: 'Owner' } });
  assert.equal(reg.status, 201, reg.text);
  const token = reg.data.token;
  const projectId = (await api('/projects', { method: 'POST', token, body: { name } })).data.project.id;
  const { rows: [who] } = await query('SELECT u.id AS user_id, m.org_id FROM users u JOIN memberships m ON m.user_id = u.id WHERE u.email = $1', [email]);
  return { token, projectId, orgId: who.org_id, userId: who.user_id };
}
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: 'https://shop.example.com/', locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
async function newTest(ws, title, steps, { complete = true } = {}) {
  const id = (await api('/sessions', { method: 'POST', token: ws.token, body: { projectId: ws.projectId, title, metadata: { url: 'https://shop.example.com/' } } })).data.session.id;
  const put = await api(`/sessions/${id}/actions`, { method: 'PUT', token: ws.token, body: { actions: steps } });
  assert.equal(put.status, 200, put.text);
  if (complete) await api(`/sessions/${id}/complete`, { method: 'PUT', token: ws.token, body: {} });
  return id;
}

const A = await workspace('shop');
const signIn = await newTest(A, 'Sign in', [
  step(1, 'navigate', { url: 'https://shop.example.com/login' }),
  step(2, 'fill', { url: 'https://shop.example.com/login', locatorType: 'css', locatorValues: ['#password'], inputType: 'password', value: '{{LOGIN_PASSWORD}}', secretValue: 'hunter2-secret' }),
  step(3, 'click', { url: 'https://shop.example.com/login', locatorType: 'css', locatorValues: ['#go'] }),
]);
const toCart = await newTest(A, 'Add to cart', [
  step(1, 'run-test', { url: null, value: JSON.stringify({ sessionId: signIn, title: 'Sign in' }) }),
  step(2, 'click', { url: 'https://shop.example.com/products', locatorType: 'css', locatorValues: ['#add'] }),
  step(3, 'navigate', { url: 'https://shop.example.com/cart?from=products' }),
]);
const half = await newTest(A, 'Half recorded', [step(1, 'navigate')], { complete: false });
const owner = { type: 'user', userId: A.userId, role: 'owner' };

test('the tests a run may start after: finished ones with steps, with the page each ends on', async () => {
  const { tests } = await startAfter.options({ orgId: A.orgId, projectId: A.projectId });
  assert.deepEqual(tests.map(t => t.title).sort(), ['Add to cart', 'Sign in']);
  assert.ok(!tests.some(t => t.id === half), 'a test still being recorded is no start');
  const cart = tests.find(t => t.id === toCart);
  assert.equal(cart.steps, 3);
  assert.equal(cart.endsAt, 'https://shop.example.com/cart', 'the page, without its query');
  // By the route, for the person on the form.
  const viaRoute = await api('/agent/start-after/options', { method: 'POST', token: A.token, body: { projectId: A.projectId } });
  {
    assert.equal(viaRoute.status, 200, viaRoute.text);
    assert.equal(viaRoute.data.tests.length, 2);
  }
  // Another workspace's project is one that does not exist.
  const B = await workspace('other');
  await assert.rejects(startAfter.options({ orgId: B.orgId, projectId: A.projectId }), { code: 'NOT_FOUND' });
});

test('what the assistant\'s browser is handed: the test\'s steps with the tests it uses in place, its values, which are private', async () => {
  const pre = await startAfter.forRun(A.orgId, toCart, A.projectId, owner);
  assert.equal(pre.title, 'Add to cart');
  assert.deepEqual(pre.steps.map(s => s.action_type), ['navigate', 'fill', 'click', 'click', 'navigate'], 'Sign in\'s steps stand where its step stood');
  assert.equal(pre.steps[1].value, '{{LOGIN_PASSWORD}}');
  assert.equal(pre.variables.LOGIN_PASSWORD, 'hunter2-secret');
  assert.deepEqual(pre.privateNames, ['LOGIN_PASSWORD']);
  // A test of another project of the workspace is a start too; not one of another workspace, or one still being recorded.
  const B = await workspace('elsewhere');
  await assert.rejects(startAfter.forRun(B.orgId, toCart, null, owner), { code: 'START_AFTER_NOT_FOUND' });
  const elsewhere = (await api('/projects', { method: 'POST', token: A.token, body: { name: 'Second shop' } })).data.project.id;
  assert.equal((await startAfter.forRun(A.orgId, toCart, elsewhere, owner)).sessionId, toCart, 'saved in another project, started after this one');
  const listed = (await startAfter.options({ orgId: A.orgId, projectId: elsewhere })).tests;
  assert.ok(listed.some(t => t.id === toCart && t.projectId === A.projectId && t.projectName), 'the other project\'s tests are offered, with their project');
  await assert.rejects(startAfter.forRun(A.orgId, half, A.projectId, owner), { code: 'START_AFTER_RECORDING' });
  await assert.rejects(startAfter.forRun(A.orgId, 'cart', A.projectId, owner), { code: 'START_AFTER_INVALID' });
});

test('a recorded password goes to a person\'s own computer only for who recorded it, owners and admins; the cloud\'s run is a worker', async () => {
  const member = { type: 'user', userId: '00000000-0000-4000-8000-000000000001', role: 'member' };
  await assert.rejects(startAfter.forRun(A.orgId, toCart, A.projectId, member), { code: 'START_AFTER_PRIVATE', status: 403 });
  const recorder = { type: 'user', userId: A.userId, role: 'member' };
  assert.equal((await startAfter.forRun(A.orgId, toCart, A.projectId, recorder)).variables.LOGIN_PASSWORD, 'hunter2-secret');
  const cloud = { type: 'user', userId: member.userId, role: 'member', scope: 'agent-run' };
  assert.equal((await startAfter.forRun(A.orgId, toCart, A.projectId, cloud)).variables.LOGIN_PASSWORD, 'hunter2-secret');
  // A test without a private value is anyone's start.
  const plain = await newTest(A, 'Opens the shop', [step(1, 'navigate')]);
  assert.deepEqual((await startAfter.forRun(A.orgId, plain, A.projectId, member)).privateNames, []);
});
