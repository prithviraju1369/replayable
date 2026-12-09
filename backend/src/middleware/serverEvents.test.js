import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { serverEvents, surfaceOf, RULES, deps } from './serverEvents.js';

const ID = '0b0f6a52-1c1c-4b1a-9d51-3a1f4e7b9c10';
async function run({ method, path, body = {}, status = 200, answer = { ok: true }, auth = { type: 'user', userId: 'u1' }, orgId = 'o1', headers = { origin: 'http://localhost:3000' } }) {
  const tracked = []; deps.track = async (e) => { tracked.push(e); };
  const req = { method, path, body, auth, orgId, headers };
  const res = new EventEmitter(); res.statusCode = status; res.json = (b) => b;
  let passed = false; serverEvents(req, res, () => { passed = true; });
  assert.equal(passed, true);
  res.json(answer); res.emit('finish');
  await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));
  return tracked;
}

test('a successful step becomes one event with the signed-in person and organization', async () => {
  const [e] = await run({ method: 'POST', path: '/projects' });
  assert.equal(e.name, 'project_created'); assert.equal(e.userId, 'u1'); assert.equal(e.orgId, 'o1'); assert.equal(e.source, 'app');
});

test('a refused request and an unlisted route record nothing', async () => {
  assert.deepEqual(await run({ method: 'POST', path: '/projects', status: 403 }), []);
  assert.deepEqual(await run({ method: 'GET', path: '/projects' }), []);
  assert.deepEqual(await run({ method: 'DELETE', path: `/projects/${ID}` }), []);
});

test('sign-up takes the person from the answer', async () => {
  const session = { ok: true, user: { id: 'new', created_at: new Date().toISOString() }, org: { id: 'org-new' } };
  const reg = await run({ method: 'POST', path: '/auth/register', status: 201, answer: session, auth: undefined, orgId: undefined });
  assert.deepEqual(reg.map(e => [e.name, e.userId, e.orgId, e.props.method]), [['signed_up', 'new', 'org-new', 'password']]);
});

test('recorded steps count checks only, and never keep what was recorded', async () => {
  const body = { actions: [{ actionType: 'fill', value: 'secret text' }, { actionType: 'assert-text-visible', value: 'Order 4411' }, { actionType: 'assert-network-request' }] };
  const [e] = await run({ method: 'PUT', path: `/sessions/${ID}/actions`, body, headers: { origin: 'chrome-extension://abc' } });
  assert.equal(e.name, 'check_added'); assert.deepEqual(e.props, { count: 2 }); assert.equal(e.source, 'extension');
  assert.ok(!JSON.stringify(e.props).includes('4411'));
  assert.deepEqual(await run({ method: 'PUT', path: `/sessions/${ID}/actions`, body: { actions: [{ actionType: 'click' }] } }), []);
});

test('a finished run is recorded for its organization with the verdict the database holds', async () => {
  deps.query = async () => ({ rows: [{ status: 'failed', execution: 'hosted', org_id: 'org-9' }] });
  const [e] = await run({ method: 'PUT', path: `/runs/${ID}/status`, body: { status: 'completed' }, auth: { type: 'system' }, orgId: null, headers: {} });
  assert.equal(e.name, 'run_failed'); assert.equal(e.orgId, 'org-9'); assert.equal(e.userId, null); assert.equal(e.source, 'api');
  assert.deepEqual(await run({ method: 'PUT', path: `/runs/${ID}/status`, body: { status: 'running' }, auth: { type: 'system' }, orgId: null }), []);
});

test('the surface is read from the request', () => {
  assert.equal(surfaceOf({ headers: { origin: 'chrome-extension://x' } }), 'extension');
  assert.equal(surfaceOf({ headers: { origin: 'http://localhost:3000', 'user-agent': 'Mozilla Replayable/1.0.4 Electron/33.0' } }), 'desktop');
  assert.equal(surfaceOf({ headers: {}, auth: { type: 'apikey' } }), 'api');
  assert.equal(surfaceOf({ headers: { origin: 'http://localhost:3000' }, auth: { type: 'user' } }), 'app');
  assert.ok(RULES.every(r => r.name || r.events));
});
