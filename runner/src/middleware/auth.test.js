import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requireRunnerAuth } from './auth.js';

function mockReqRes(authHeader) {
  const req = { headers: authHeader ? { authorization: authHeader } : {} };
  let statusCode, jsonBody;
  const res = { status(c) { statusCode = c; return this; }, json(b) { jsonBody = b; return this; } };
  let nextCalled = false;
  return { req, res, next: () => { nextCalled = true; }, getResult: () => ({ statusCode, jsonBody, nextCalled }) };
}

test('requireRunnerAuth: calls next() when the token matches RUNNER_KEY', () => {
  process.env.RUNNER_KEY = 'runner-secret';
  const { req, res, next, getResult } = mockReqRes('Bearer runner-secret');
  requireRunnerAuth(req, res, next);
  assert.equal(getResult().nextCalled, true);
});

test('requireRunnerAuth: rejects a missing header with 401', () => {
  const { req, res, next, getResult } = mockReqRes(null);
  requireRunnerAuth(req, res, next);
  assert.equal(getResult().statusCode, 401);
});

test('requireRunnerAuth: rejects the wrong token with 401', () => {
  const { req, res, next, getResult } = mockReqRes('Bearer wrong-value');
  requireRunnerAuth(req, res, next);
  assert.equal(getResult().statusCode, 401);
});
