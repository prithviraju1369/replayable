import { test } from 'node:test';
import assert from 'node:assert/strict';
import { viewerMayCall, viewOnly } from './viewOnly.js';

const id = '9449519f-8709-40e6-9c24-85db7b243fef';

test('a viewer reads everything and changes nothing', () => {
  for (const p of ['/projects', `/sessions/${id}`, `/runs/${id}/results`, `/runs/${id}/network-log`, `/runs/${id}/ai`, '/orgs/current/members']) assert.equal(viewerMayCall('GET', p), true, p);
  for (const [m, p] of [['POST', '/projects'], ['POST', `/sessions/${id}/run`], ['DELETE', `/sessions/${id}`], ['PUT', `/sessions/${id}/actions`], ['PATCH', `/sessions/${id}`], ['POST', '/runs/batch'],
    ['POST', `/runs/${id}/ai/chat`], ['POST', `/runs/${id}/ai/summary`], ['PATCH', '/orgs/current/settings/agent'], ['POST', '/orgs/current/invitations'], ['POST', '/environments'],
    ['POST', '/oauth/authorize'], ['POST', '/agent/runs/start']]) assert.equal(viewerMayCall(m, p), false, `${m} ${p}`);
});

test('a viewer keeps their own account and can ask for help', () => {
  for (const [m, p] of [['POST', '/auth/switch-org'], ['POST', '/auth/verify-email/resend'], ['POST', '/support']]) assert.equal(viewerMayCall(m, p), true, `${m} ${p}`);
  assert.equal(viewerMayCall('POST', '/auth/../projects'), false, 'a path that is not canonical is refused');
});

test('the middleware only concerns signed-in viewers', () => {
  const run = (auth, method = 'POST', path = '/projects') => { let passed = false, status = null, body = null; viewOnly({ auth, method, path }, { status(s) { status = s; return this; }, json(b) { body = b; } }, () => { passed = true; }); return { passed, status, body }; };
  assert.equal(run({ type: 'user', role: 'member' }).passed, true);
  assert.equal(run({ type: 'user', role: 'owner' }).passed, true);
  assert.equal(run({ type: 'apikey', kind: 'ci' }).passed, true, 'keys are judged by keyScope');
  assert.equal(run({ type: 'system' }).passed, true);
  const refused = run({ type: 'user', role: 'viewer' });
  assert.equal(refused.passed, false); assert.equal(refused.status, 403); assert.equal(refused.body.code, 'VIEW_ONLY');
  assert.equal(run({ type: 'user', role: 'viewer' }, 'GET').passed, true);
  // An app connected by a person who is a viewer: reads and the relay endpoint, nothing else.
  const app = { type: 'apikey', kind: 'mcp', role: 'member', personRole: 'viewer' };
  assert.equal(run(app, 'POST', '/sessions/' + id + '/run').status, 403);
  assert.equal(run(app, 'POST', '/runs/batch').status, 403);
  assert.equal(run(app, 'GET', '/projects').passed, true);
  assert.equal(run(app, 'POST', '/mcp').passed, true, 'the relay: each inner call is judged again');
  assert.equal(run({ ...app, personRole: 'member' }, 'POST', '/runs/batch').passed, true);
});
