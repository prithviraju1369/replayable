import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyMayCall, keyScope } from './keyScope.js';

const id = '9449519f-8709-40e6-9c24-85db7b243fef';

test('a worker key can do a worker\'s job and nothing else', () => {
  for (const [m, p] of [['POST', '/workers/register'], ['POST', `/workers/${id}/lease`], ['POST', `/workers/jobs/${id}/screenshots/step-1.png`], ['PUT', `/runs/${id}/results`], ['PUT', `/runs/${id}/status`], ['PUT', `/runs/${id}/network-log`], ['GET', `/runs/${id}`], ['GET', `/runs/${id}/results`], ['POST', `/sessions/${id}/run`], ['GET', '/environments'], ['GET', '/auth/me']]) {
    assert.equal(keyMayCall('worker', m, p), true, `${m} ${p}`);
  }
  for (const [m, p] of [['GET', `/runs/${id}/network-log`], ['DELETE', `/projects/${id}`], ['GET', '/projects'], ['GET', '/orgs/current/members'], ['GET', '/orgs/current'], ['DELETE', `/sessions/${id}`], ['PUT', `/sessions/${id}/actions`], ['POST', '/runs/batch'], ['GET', `/environments/${id}/variables`], ['PUT', `/environments/${id}/variables/TOKEN`], ['POST', '/projects'], ['GET', `/sessions/${id}`]]) {
    assert.equal(keyMayCall('worker', m, p), false, `${m} ${p}`);
  }
});

test('a CI key reads and triggers, never changes or manages', () => {
  for (const [m, p] of [['POST', '/runs/batch'], ['GET', `/runs/batch/${id}`], ['GET', '/projects'], ['GET', `/sessions/${id}`], ['POST', `/sessions/${id}/run`], ['POST', '/workers/register'], ['GET', '/orgs/current/entitlements']]) {
    assert.equal(keyMayCall('ci', m, p), true, `${m} ${p}`);
  }
  for (const [m, p] of [['DELETE', `/projects/${id}`], ['POST', '/projects'], ['PUT', `/sessions/${id}/actions`], ['GET', '/orgs/current/members'], ['GET', '/orgs/current/api-keys'], ['PATCH', '/orgs/current'], ['PUT', `/environments/${id}/variables/TOKEN`]]) {
    assert.equal(keyMayCall('ci', m, p), false, `${m} ${p}`);
  }
});

test('organization keys, users and the system key are not limited here', () => {
  assert.equal(keyMayCall('org', 'DELETE', `/sessions/${id}`), true);
  let passed = 0;
  keyScope({ auth: { type: 'user' }, method: 'DELETE', path: `/projects/${id}` }, null, () => passed++);
  keyScope({ auth: { type: 'system' }, method: 'PUT', path: `/runs/${id}/results` }, null, () => passed++);
  assert.equal(passed, 2);
  let status = null, body = null;
  keyScope({ auth: { type: 'apikey', kind: 'worker' }, method: 'DELETE', path: `/projects/${id}` }, { status: (s) => { status = s; return { json: (b) => { body = b; } }; } }, () => passed++);
  assert.equal(status, 403); assert.equal(body.code, 'KEY_SCOPE'); assert.equal(passed, 2);
});

// The cloud agent's runner is handed a session for a person, cut down to one job.
import { scopedSessionMayCall, keyScope as scopeMiddleware } from './keyScope.js';
test('a run-only session can do what an agent run does and nothing else of that person', () => {
  const id = '0b0f6a52-1c1c-4b1a-9d51-3a1f4e7b9c10';
  const may = (m, p) => scopedSessionMayCall('agent-run', m, p);
  for (const [m, p] of [['POST', '/agent/runs/start'], ['POST', `/agent/runs/${id}/plan`], ['POST', `/agent/runs/${id}/validate`], ['POST', `/agent/runs/${id}/finish`], ['POST', '/sessions'], ['PATCH', `/sessions/${id}`],
    ['PUT', `/sessions/${id}/actions`], ['PUT', `/sessions/${id}/complete`], ['DELETE', `/sessions/${id}`], ['DELETE', `/sessions/actions/${id}`], ['GET', `/projects/${id}/figma/nodes/12:3`]]) assert.equal(may(m, p), true, `${m} ${p}`);
  for (const [m, p] of [['GET', '/projects'], ['GET', `/sessions/${id}`], ['GET', '/sessions'], ['POST', `/sessions/${id}/run`], ['GET', '/orgs/current/members'], ['POST', '/orgs/current/api-keys'], ['GET', '/orgs/current/settings/agent'],
    ['PATCH', '/orgs/current/settings/agent'], ['GET', '/staff/overview'], ['POST', '/agent/cloud'], ['GET', '/auth/me'], ['POST', '/auth/switch-org'], ['DELETE', `/projects/${id}`], ['GET', '/environments'], ['PUT', `/sessions/${id}/secrets/x`]]) assert.equal(may(m, p), false, `${m} ${p}`);
  assert.equal(scopedSessionMayCall('something-new', 'POST', '/sessions'), false, 'an unknown scope may do nothing');
  let status = 0, passed = 0; const res = { status(c) { status = c; return this; }, json() { return this; } };
  scopeMiddleware({ auth: { type: 'user', scope: 'agent-run' }, method: 'GET', path: '/projects' }, res, () => { passed += 1; });
  assert.equal(status, 403); assert.equal(passed, 0);
  scopeMiddleware({ auth: { type: 'user', scope: 'agent-run' }, method: 'POST', path: '/sessions' }, res, () => { passed += 1; });
  scopeMiddleware({ auth: { type: 'user' }, method: 'GET', path: '/projects' }, res, () => { passed += 1; });
  assert.equal(passed, 2, 'an ordinary session is not limited here');
});

