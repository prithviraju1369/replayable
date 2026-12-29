import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedOrigin, isAppTraffic, isWorkerTraffic, outsideSignInLimit } from './app.js';

test('isAllowedOrigin: allows a request with no Origin header (non-browser clients, e.g. curl/CLI)', () => {
  assert.equal(isAllowedOrigin(undefined), true);
});

test('isAllowedOrigin: allows a chrome-extension:// origin (the extension popup/background)', () => {
  assert.equal(isAllowedOrigin('chrome-extension://abcdefghijklmnopabcdefghijklmnop'), true);
});

test('isAllowedOrigin: denies an arbitrary page origin (the extension no longer calls the backend from inside recorded pages; every page-side call goes through its service worker)', () => {
  assert.equal(isAllowedOrigin('http://localhost:5174'), false);
  assert.equal(isAllowedOrigin('https://some-random-site-under-test.example.com'), false);
});

test('isAllowedOrigin: allows the dashboard dev origins too (no functional change there)', () => {
  assert.equal(isAllowedOrigin('http://localhost:3000'), true);
  assert.equal(isAllowedOrigin('http://localhost:3010'), true);
});

const workerReq = (method, path, token) => ({ method, path, headers: token ? { authorization: `Bearer ${token}` } : {} });

test('isWorkerTraffic: worker protocol routes with a worker-shaped credential leave the general limiter', () => {
  const keys = ['runner-secret', 'legacy-ci'];
  assert.equal(isWorkerTraffic(workerReq('POST', '/workers/w1/lease', 'qa_worker_abc'), keys), true);
  assert.equal(isWorkerTraffic(workerReq('POST', '/workers/jobs/j1/heartbeat', 'qa_ci_abc'), keys), true);
  assert.equal(isWorkerTraffic(workerReq('PUT', '/runs/r1/results', 'runner-secret'), keys), true);
  assert.equal(isWorkerTraffic(workerReq('PUT', '/runs/r1/status', 'legacy-ci'), keys), true);
});

test('isWorkerTraffic: no bypass without a credential, with a user or org credential, or on any other route', () => {
  const keys = ['runner-secret'];
  assert.equal(isWorkerTraffic(workerReq('PUT', '/runs/r1/results', null), keys), false);
  assert.equal(isWorkerTraffic(workerReq('PUT', '/runs/r1/results', 'eyJhbGciOi.user.jwt'), keys), false);
  assert.equal(isWorkerTraffic(workerReq('PUT', '/runs/r1/results', 'qa_org_abc'), keys), false);
  assert.equal(isWorkerTraffic(workerReq('GET', '/runs/r1/results', 'qa_worker_abc'), keys), false);
  assert.equal(isWorkerTraffic(workerReq('POST', '/sessions/s1/run', 'qa_worker_abc'), keys), false);
  assert.equal(isWorkerTraffic(workerReq('GET', '/projects', 'runner-secret'), keys), false);
  assert.equal(isWorkerTraffic(workerReq('POST', '/workersfoo', 'qa_worker_abc'), keys), false);
  // An unset RUNNER_KEY must not make the empty string a system key.
  assert.equal(isWorkerTraffic({ method: 'PUT', path: '/runs/r1/status', headers: { authorization: 'Bearer ' } }, [undefined, '']), false);
});

test('the tight limit of the sign-in routes: opening pages does not use it up, guessing does', () => {
  assert.equal(outsideSignInLimit({ method: 'GET', path: '/me' }), true);
  assert.equal(outsideSignInLimit({ method: 'GET', path: '/config' }), true);
  for (const [method, path] of [['POST', '/login'], ['POST', '/register'], ['POST', '/google'], ['POST', '/me'], ['PATCH', '/me'], ['GET', '/invitations/abc'], ['GET', '/sso/start']]) assert.equal(outsideSignInLimit({ method, path }), false, `${method} ${path}`);
});

test('isAppTraffic: an assistant app is counted by its connection, on the routes of its tools only', () => {
  const app = (method, path, token = 'qa_mcp_abc') => isAppTraffic(workerReq(method, path, token));
  assert.deepEqual([app('POST', '/mcp'), app('GET', '/runs/r1'), app('GET', '/runs/batch/b1'), app('POST', '/sessions/s1/run'), app('POST', '/runs/batch')], [true, true, true, true, true]);
  assert.deepEqual([app('POST', '/auth/login'), app('GET', '/auth/handoff/K7PQ-3M2X'), app('POST', '/oauth/token'), app('POST', '/projects'), app('GET', '/public/report/x')], [false, false, false, false, false]);
  assert.deepEqual([app('POST', '/mcp', null), app('POST', '/mcp', 'eyJhbGciOi.user.jwt'), app('POST', '/mcp', 'qa_org_abc')], [false, false, false]);
});
