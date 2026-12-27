import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeJwtExp, sessionState, sessionMessage, decideFiring, shouldNotify, RENEW_WINDOW_MS } from './scheduleGuard.js';

const NOW = Date.parse('2026-11-11T10:00:00Z');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (expMs) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', org: 'o1', exp: Math.floor(expMs / 1000) })}.signature`;
const OK = sessionState(jwt(NOW + 5 * 24 * 3600_000), NOW);

test('decodeJwtExp reads exp from a user token and nothing from an API key or junk', () => {
  assert.equal(decodeJwtExp(jwt(NOW)), NOW);
  for (const t of ['qa_org_abcdef', 'a.b.c', `${b64({})}.${b64({ sub: 'u1' })}.s`, '', null]) assert.equal(decodeJwtExp(t), null, String(t));
});

test('sessionState: ok, expiring inside the renewal window, expired, none, API key', () => {
  assert.deepEqual(OK, { state: 'ok', expiresAt: new Date(NOW + 5 * 24 * 3600_000).toISOString(), renewable: false });
  const soon = sessionState(jwt(NOW + RENEW_WINDOW_MS - 1000), NOW);
  assert.equal(soon.state, 'expiring');
  assert.equal(soon.renewable, true);
  assert.equal(sessionState(jwt(NOW - 1000), NOW).state, 'expired');
  assert.equal(sessionState(jwt(NOW + 30_000), NOW).state, 'expired', 'too little life left for one more request');
  assert.deepEqual(sessionState(null, NOW), { state: 'none', expiresAt: null, renewable: false });
  assert.deepEqual(sessionState('qa_org_abcdef', NOW), { state: 'ok', expiresAt: null, renewable: false }, 'API keys do not expire');
});

test('a schedule fires when the session is usable, the worker runs and the previous run finished', () => {
  for (const previousRunStatus of [null, 'completed', 'failed']) {
    assert.deepEqual(decideFiring({ session: OK, workerState: 'running', previousRunStatus }), { fire: true, reason: null, message: null });
  }
  const expiring = sessionState(jwt(NOW + 3600_000), NOW);
  assert.equal(decideFiring({ session: expiring, workerState: 'running' }).fire, true, 'a token that is still valid still fires');
});

test('worker not running: skipped with a reason', () => {
  for (const workerState of ['stopped', 'stopping', undefined]) {
    const d = decideFiring({ session: OK, workerState, previousRunStatus: null });
    assert.equal(d.fire, false);
    assert.equal(d.reason, 'worker-stopped');
    assert.match(d.message, /paused/);
  }
});

test('previous run still queued or running: skipped, no second run stacked', () => {
  for (const previousRunStatus of ['queued', 'running']) {
    const d = decideFiring({ session: OK, workerState: 'running', previousRunStatus });
    assert.equal(d.fire, false);
    assert.equal(d.reason, 'previous-run-active');
    assert.match(d.message, new RegExp(previousRunStatus));
  }
});

test('expired or missing session: skipped with the sign-in-again state, whatever the worker does', () => {
  for (const token of [jwt(NOW - 1000), jwt(NOW + 30_000), null]) {
    const d = decideFiring({ session: sessionState(token, NOW), workerState: 'running', previousRunStatus: null });
    assert.equal(d.fire, false);
    assert.equal(d.reason, 'sign-in-again');
    assert.match(d.message, /sign in/i);
  }
  assert.match(sessionMessage(sessionState(jwt(NOW - 1000), NOW)), /expired/);
  assert.equal(sessionMessage(OK), null);
});

test('shouldNotify: the same skip is announced once; runs, failures and a new reason always', () => {
  const skip = (reason) => ({ state: 'skipped', reason });
  assert.equal(shouldNotify(undefined, skip('worker-stopped')), true);
  assert.equal(shouldNotify(skip('worker-stopped'), skip('worker-stopped')), false);
  assert.equal(shouldNotify(skip('worker-stopped'), skip('sign-in-again')), true);
  assert.equal(shouldNotify({ state: 'queued', reason: null }, skip('worker-stopped')), true);
  assert.equal(shouldNotify({ state: 'queued', reason: null }, { state: 'queued', reason: null }), true);
  assert.equal(shouldNotify({ state: 'failed', reason: 'error' }, { state: 'failed', reason: 'error' }), true);
});

test('quitting warns only when a schedule would stop running', async () => {
  const { quitWarning } = await import('./scheduleGuard.js');
  assert.equal(quitWarning([]), null);
  assert.equal(quitWarning(undefined), null);
  assert.equal(quitWarning([{ id: 'a', sessionId: 's', enabled: false }]), null);
  assert.match(quitWarning([{ id: 'a', sessionId: 's', enabled: true }]), /^Your scheduled test will not run while Replayable is closed/);
  assert.match(quitWarning([{ id: 'a', sessionId: 's', enabled: true }, { id: 'b', sessionId: 't', enabled: true }]), /^Your 2 scheduled tests will not run/);
});

test('an engine that is starting is not a paused one; only no answer is worth another try', async () => {
  const { couldNotReach } = await import('./scheduleGuard.js');
  const ok = { state: 'ok' };
  for (const workerState of ['starting', 'crashed']) {
    const d = decideFiring({ session: ok, workerState });
    assert.deepEqual([d.fire, d.again, d.reason], [false, true, 'worker-starting']); assert.doesNotMatch(d.message, /paused/);
  }
  assert.equal(decideFiring({ session: ok, workerState: 'stopped' }).again, undefined);
  assert.deepEqual([new Error('net::ERR'), { status: 503 }, { status: 402 }, { status: 404 }, { status: 500 }].map(couldNotReach), [true, true, false, false, false]);
});
