// "Start after a test" for the AI assistant: the tests a run may start after, the one the AI
// recommends (the model is a stand-in here), and what the assistant's browser is handed.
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
const real = { ...startAfter.deps };

after(async () => {
  Object.assign(startAfter.deps, real);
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
  const { tests, suggestion } = await startAfter.options({ orgId: A.orgId, projectId: A.projectId });
  assert.equal(suggestion, null, 'nothing is asked of the AI unless asked for');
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

test('the recommendation: the model sees the tests in plain words and names one of them, or none', async () => {
  let seen = null;
  startAfter.deps.keyFor = async () => ({ key: 'k', provider: 'openai', model: 'm', source: 'byok' });
  startAfter.deps.callText = async ({ messages }) => {
    seen = messages[1].content;
    const n = Number(/(\d+)\. "Add to cart"/.exec(seen)[1]);
    return { answer: { test: n, why: 'It signs in and leaves one item in the cart.' }, usage: { promptTokens: 120, completionTokens: 20, model: 'm' } };
  };
  const got = await startAfter.options({ orgId: A.orgId, userId: A.userId, projectId: A.projectId, instruction: 'Check the checkout page total', suggest: true });
  assert.deepEqual(got.suggestion, { sessionId: toCart, why: 'It signs in and leaves one item in the cart.' });
  assert.match(seen, /Check the checkout page total/);
  assert.match(seen, /"Sign in"[^\n]*3 steps, ends on https:\/\/shop\.example\.com\/login/);
  assert.match(seen, /Run the steps of/, 'steps are said as on the test page');
  assert.ok(!seen.includes('hunter2-secret'), 'a recorded secret is a name, never its value');
  const { rows: [spent] } = await query(`SELECT quantity FROM usage_events WHERE org_id = $1 AND kind = 'agent_tokens' AND meta->>'kind' = 'start_after'`, [A.orgId]);
  assert.equal(Number(spent.quantity), 140, 'the tokens are the workspace\'s, counted');
  // None fits, or an answer outside the list: no test is named.
  startAfter.deps.callText = async () => ({ answer: { test: null, why: 'The instruction starts on the home page.' }, usage: {} });
  assert.deepEqual((await startAfter.options({ orgId: A.orgId, projectId: A.projectId, instruction: 'x', suggest: true })).suggestion, { sessionId: null, why: 'The instruction starts on the home page.' });
  startAfter.deps.callText = async () => ({ answer: { test: 99, why: 'made up' }, usage: {} });
  assert.equal((await startAfter.options({ orgId: A.orgId, projectId: A.projectId, instruction: 'x', suggest: true })).suggestion.sessionId, null);
  // No key, or the model does not answer: the person still chooses by hand.
  startAfter.deps.callText = async () => { throw Object.assign(new Error('down'), { code: 'LLM_UNAVAILABLE' }); };
  const down = await startAfter.options({ orgId: A.orgId, projectId: A.projectId, instruction: 'x', suggest: true });
  assert.equal(down.suggestion, null); assert.equal(down.notAsked, 'LLM_UNAVAILABLE'); assert.equal(down.tests.length, 2);
  startAfter.deps.keyFor = async () => null;
  assert.equal((await startAfter.options({ orgId: A.orgId, projectId: A.projectId, instruction: 'x', suggest: true })).notAsked, 'LLM_NOT_CONFIGURED');
});

test('what the assistant\'s browser is handed: the test\'s steps with the tests it uses in place, its values, which are private', async () => {
  const pre = await startAfter.forRun(A.orgId, toCart, A.projectId, owner);
  assert.equal(pre.title, 'Add to cart');
  assert.deepEqual(pre.steps.map(s => s.action_type), ['navigate', 'fill', 'click', 'click', 'navigate'], 'Sign in\'s steps stand where its step stood');
  assert.equal(pre.steps[1].value, '{{LOGIN_PASSWORD}}');
  assert.equal(pre.variables.LOGIN_PASSWORD, 'hunter2-secret');
  assert.deepEqual(pre.privateNames, ['LOGIN_PASSWORD']);
  // Not a test of this project, of this workspace, or one still being recorded.
  const B = await workspace('elsewhere');
  await assert.rejects(startAfter.forRun(B.orgId, toCart, null, owner), { code: 'START_AFTER_NOT_FOUND' });
  await assert.rejects(startAfter.forRun(A.orgId, toCart, B.projectId, owner), { code: 'START_AFTER_NOT_FOUND' });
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
