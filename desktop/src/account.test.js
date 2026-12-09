import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveDashboardUrl, applySession, rememberWorkerKey, signedOut, serverFor, onServer, DEFAULT_API_URL } from './account.js';

test('deriveDashboardUrl maps local API ports to the dashboard port and prefers an explicit URL', () => {
  assert.equal(deriveDashboardUrl('http://localhost:5001'), 'http://localhost:3000');
  assert.equal(deriveDashboardUrl('http://localhost:5000/'), 'http://localhost:3000');
  assert.equal(deriveDashboardUrl('https://api.qa.example'), 'https://api.qa.example');
  assert.equal(deriveDashboardUrl('https://api.qa.example', 'https://app.qa.example/'), 'https://app.qa.example');
});

const session = (orgId, orgName) => ({ token: `t-${orgId}`, user: { email: 'a@b.c' }, org: { id: orgId, name: orgName, plan: 'pro' }, orgs: [{ id: 'o1', name: 'One', role: 'owner' }, { id: 'o2', name: 'Two', role: 'member' }] });

test('applySession picks the worker key that belongs to the active organization', () => {
  let s = { apiUrl: 'http://localhost:5001', workerKeys: { o1: 'k1' } };
  s = applySession(s, session('o1', 'One'));
  assert.equal(s.token, 't-o1');
  assert.equal(s.workerKey, 'k1');
  assert.equal(s.orgs.length, 2);
  assert.equal(s.canSwitchOrg, true);
  s = applySession(s, session('o2', 'Two'));
  assert.equal(s.orgName, 'Two');
  assert.equal(s.workerKey, null, 'no key yet for the second org');
  s = rememberWorkerKey(s, 'k2');
  assert.equal(s.workerKey, 'k2');
  s = applySession(s, session('o1', 'One'));
  assert.equal(s.workerKey, 'k1', 'switching back restores the first key');
  assert.deepEqual(s.workerKeys, { o1: 'k1', o2: 'k2' });
});

test('a legacy single workerKey is migrated into the per-org map', () => {
  const s = applySession({ apiUrl: 'x', orgId: 'o1', workerKey: 'legacy' }, session('o1', 'One'));
  assert.equal(s.workerKey, 'legacy');
  assert.equal(s.workerKeys.o1, 'legacy');
});

test('API-key sign-ins cannot switch organizations', () => {
  const s = applySession({ apiUrl: 'x' }, { token: 'qa_org_x', type: 'apikey', user: null, org: { id: 'o1', name: 'One' }, orgs: [{ id: 'o1', name: 'One' }] });
  assert.equal(s.canSwitchOrg, false);
  assert.equal(s.userLabel, 'API key');
});

test('signedOut clears the session but keeps worker keys for the next sign-in', () => {
  const s = signedOut(applySession({ apiUrl: 'x', workerKeys: { o1: 'k1' } }, session('o1', 'One')));
  assert.equal(s.token, null);
  assert.equal(s.workerKey, null);
  assert.equal(s.workerKeys.o1, 'k1');
});

test('serverFor: QA_API_URL wins, then the saved address, then the local backend', () => {
  assert.equal(serverFor({}), 'http://localhost:5001');
  assert.equal(serverFor({ savedUrl: 'http://localhost:5000/' }), 'http://localhost:5000');
  assert.equal(serverFor({ savedUrl: 'http://localhost:5000', envUrl: 'https://staging.example' }), 'https://staging.example');
});

test('onServer keeps a session for the same server and drops it when the server changes', () => {
  const s = { apiUrl: 'http://localhost:5001', dashboardUrl: 'http://localhost:3000', token: 't', orgId: 'o1', workerKeys: { o1: 'k1' }, workerKey: 'k1', schedules: [{ id: 1 }] };
  assert.equal(onServer(s, 'http://localhost:5001'), s);
  const moved = onServer(s, 'https://other.example');
  assert.equal(moved.apiUrl, 'https://other.example');
  assert.equal(moved.token, null);
  assert.equal(moved.workerKey, null);
  assert.deepEqual(moved.workerKeys, {});
  assert.equal(moved.dashboardUrl, null);
  assert.deepEqual(moved.schedules, [{ id: 1 }]);
});
