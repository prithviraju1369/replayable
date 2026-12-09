import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { app } from './app.js';

let server, baseUrl;

before(async () => {
  process.env.QA_DASHBOARD_KEY = process.env.QA_DASHBOARD_KEY || 'test-dashboard-key';
  process.env.QA_CI_KEY = process.env.QA_CI_KEY || 'test-ci-key';
  process.env.RUNNER_KEY = process.env.RUNNER_KEY || 'test-runner-key';
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('GET /health succeeds with no Authorization header', async () => {
  const res = await fetch(`${baseUrl}/health`);
  assert.equal(res.status, 200);
});

test('GET /api/projects returns 401 with no Authorization header', async () => {
  const res = await fetch(`${baseUrl}/api/projects`);
  assert.equal(res.status, 401);
});

test('GET /api/projects returns 200 with a valid QA_DASHBOARD_KEY', async () => {
  const res = await fetch(`${baseUrl}/api/projects`, {
    headers: { Authorization: `Bearer ${process.env.QA_DASHBOARD_KEY}` },
  });
  assert.equal(res.status, 200);
});

test('CORS: an allowed origin is reflected in Access-Control-Allow-Origin', async () => {
  const res = await fetch(`${baseUrl}/api/projects`, {
    headers: { Authorization: `Bearer ${process.env.QA_DASHBOARD_KEY}`, Origin: 'http://localhost:3000' },
  });
  assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:3000');
});

test('CORS: a disallowed origin is not reflected in Access-Control-Allow-Origin', async () => {
  const res = await fetch(`${baseUrl}/api/projects`, {
    headers: { Authorization: `Bearer ${process.env.QA_DASHBOARD_KEY}`, Origin: 'http://evil.example.com' },
  });
  assert.notEqual(res.headers.get('access-control-allow-origin'), 'http://evil.example.com');
});

test('CORS: a disallowed origin gets a clean 403, not an unhandled 500 with a stack trace', async () => {
  const res = await fetch(`${baseUrl}/api/projects`, {
    headers: { Authorization: `Bearer ${process.env.QA_DASHBOARD_KEY}`, Origin: 'http://evil.example.com' },
  });
  assert.equal(res.status, 403);
  const body = await res.text();
  assert.doesNotMatch(body, /at origin|node_modules|\.js:\d+:\d+/);
});
