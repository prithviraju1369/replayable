// replayable/backend/src/services/mergeValidator.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkStatus, checkNoDuplicates, checkNoZeroActions, checkNoCycle,
  checkUrlGap, checkAuthBreak, checkPartialForm, checkDuplicateNavigate,
  checkNetworkConflicts, checkStaleness, checkActionCountImbalance,
  checkFigmaTokenMismatch, checkDomainMismatch,
} from './mergeValidator.js';

// --- Hard blocker: status ---
test('checkStatus: passes when all sessions are completed', () => {
  const sessions = [{ id: 'a', status: 'completed' }, { id: 'b', status: 'completed' }];
  assert.deepEqual(checkStatus(sessions), { ok: true });
});

test('checkStatus: fails when any session is not completed', () => {
  const sessions = [{ id: 'a', status: 'completed' }, { id: 'b', status: 'recording' }];
  const result = checkStatus(sessions);
  assert.equal(result.ok, false);
  assert.equal(result.blocker.sessionId, 'b');
});

// --- Hard blocker: duplicates ---
test('checkNoDuplicates: passes for unique ids', () => {
  assert.deepEqual(checkNoDuplicates(['a', 'b', 'c']), { ok: true });
});

test('checkNoDuplicates: fails on repeated id', () => {
  const result = checkNoDuplicates(['a', 'b', 'a']);
  assert.equal(result.ok, false);
  assert.equal(result.blocker.sessionId, 'a');
});

// --- Hard blocker: zero actions ---
test('checkNoZeroActions: passes when all sessions have actions', () => {
  const sessions = [{ id: 'a', action_count: 5 }, { id: 'b', action_count: 3 }];
  assert.deepEqual(checkNoZeroActions(sessions), { ok: true });
});

test('checkNoZeroActions: fails when a session has zero actions', () => {
  const sessions = [{ id: 'a', action_count: 5 }, { id: 'b', action_count: 0 }];
  const result = checkNoZeroActions(sessions);
  assert.equal(result.ok, false);
  assert.equal(result.blocker.sessionId, 'b');
});

// --- Hard blocker: cycle detection ---
test('checkNoCycle: passes when no session is ancestor of another', () => {
  // A has ancestors {X}, B has ancestors {Y} — A and B are unrelated
  const ancestorMap = new Map([['a', new Set(['x'])], ['b', new Set(['y'])]]);
  assert.deepEqual(checkNoCycle(['a', 'b'], ancestorMap), { ok: true });
});

test('checkNoCycle: fails when one selected session is an ancestor of another', () => {
  // A has ancestor B — merging A+B would create a cycle
  const ancestorMap = new Map([['a', new Set(['b'])], ['b', new Set()]]);
  const result = checkNoCycle(['a', 'b'], ancestorMap);
  assert.equal(result.ok, false);
});

// --- Warning: URL gap ---
test('checkUrlGap: returns null when last URL matches first URL of next session', () => {
  const last = { action_type: 'navigate', url: 'https://app.com/home' };
  const first = { action_type: 'navigate', url: 'https://app.com/home' };
  assert.equal(checkUrlGap(last, first, 0), null);
});

test('checkUrlGap: returns warning when URLs differ', () => {
  const last = { action_type: 'navigate', url: 'https://app.com/home' };
  const first = { action_type: 'navigate', url: 'https://app.com/search' };
  const warning = checkUrlGap(last, first, 0);
  assert.ok(warning);
  assert.equal(warning.type, 'url_gap');
});

// --- Warning: auth break ---
test('checkAuthBreak: returns warning when last action is logout', () => {
  const last = { action_type: 'click', url: 'https://app.com/logout' };
  const warning = checkAuthBreak(last, 0);
  assert.ok(warning);
  assert.equal(warning.type, 'auth_break');
});

test('checkAuthBreak: returns null for normal last action', () => {
  const last = { action_type: 'navigate', url: 'https://app.com/home' };
  assert.equal(checkAuthBreak(last, 0), null);
});

// --- Warning: partial form ---
test('checkPartialForm: returns warning when last action is fill without submit', () => {
  const last = { action_type: 'fill', locator_value_1: '#email' };
  const warning = checkPartialForm(last, 0);
  assert.ok(warning);
  assert.equal(warning.type, 'partial_form');
});

test('checkPartialForm: returns null when last action is not fill', () => {
  const last = { action_type: 'click', locator_value_1: '#submit' };
  assert.equal(checkPartialForm(last, 0), null);
});

// --- Warning: duplicate navigate ---
test('checkDuplicateNavigate: returns warning when both sides navigate to same URL', () => {
  const last = { action_type: 'navigate', url: 'https://app.com/dashboard' };
  const first = { action_type: 'navigate', url: 'https://app.com/dashboard' };
  const warning = checkDuplicateNavigate(last, first, 0);
  assert.ok(warning);
  assert.equal(warning.type, 'duplicate_navigate');
});

test('checkDuplicateNavigate: returns null when URLs differ', () => {
  const last = { action_type: 'navigate', url: 'https://app.com/home' };
  const first = { action_type: 'navigate', url: 'https://app.com/dashboard' };
  assert.equal(checkDuplicateNavigate(last, first, 0), null);
});

// --- Warning: network conflicts ---
test('checkNetworkConflicts: returns warning for same endpoint with different expected status', () => {
  const actions = [
    { action_type: 'assert-network-request', value: JSON.stringify({ urlPattern: '*/api/auth*', method: 'POST', checks: [{ field: 'status', op: 'equals', value: '200' }] }) },
    { action_type: 'assert-network-request', value: JSON.stringify({ urlPattern: '*/api/auth*', method: 'POST', checks: [{ field: 'status', op: 'equals', value: '401' }] }) },
  ];
  const warnings = checkNetworkConflicts(actions);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].type, 'network_conflict');
});

test('checkNetworkConflicts: returns empty array when no conflicts', () => {
  const actions = [
    { action_type: 'assert-network-request', value: JSON.stringify({ urlPattern: '*/api/auth*', method: 'POST', checks: [] }) },
    { action_type: 'click', locator_value_1: '#btn' },
  ];
  assert.deepEqual(checkNetworkConflicts(actions), []);
});

// --- Warning: staleness ---
test('checkStaleness: returns warning when sessions recorded more than 30 days apart', () => {
  const now = new Date();
  const old = new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000);
  const sessions = [{ id: 'a', created_at: old }, { id: 'b', created_at: now }];
  const warnings = checkStaleness(sessions);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].type, 'staleness');
});

test('checkStaleness: returns empty array for sessions within threshold', () => {
  const now = new Date();
  const recent = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000);
  const sessions = [{ id: 'a', created_at: recent }, { id: 'b', created_at: now }];
  assert.deepEqual(checkStaleness(sessions), []);
});

// --- Info: action count imbalance ---
test('checkActionCountImbalance: returns info when one session is 3x another', () => {
  const sessions = [{ id: 'a', action_count: 3 }, { id: 'b', action_count: 10 }];
  const info = checkActionCountImbalance(sessions);
  assert.ok(info);
  assert.equal(info.type, 'action_count_imbalance');
});

test('checkActionCountImbalance: returns null when counts are balanced', () => {
  const sessions = [{ id: 'a', action_count: 5 }, { id: 'b', action_count: 8 }];
  assert.equal(checkActionCountImbalance(sessions), null);
});

// --- Info: Figma token mismatch ---
test('checkFigmaTokenMismatch: returns info when tokens differ', () => {
  const projects = [{ figma_token: 'token-a' }, { figma_token: 'token-b' }];
  const info = checkFigmaTokenMismatch(projects);
  assert.ok(info);
  assert.equal(info.type, 'figma_token_mismatch');
});

test('checkFigmaTokenMismatch: returns null when tokens are the same', () => {
  const projects = [{ figma_token: 'token-a' }, { figma_token: 'token-a' }];
  assert.equal(checkFigmaTokenMismatch(projects), null);
});

// --- Info: domain mismatch ---
test('checkDomainMismatch: returns info when actions span different domains', () => {
  const actions = [
    { action_type: 'navigate', url: 'https://app.acme.com/login' },
    { action_type: 'navigate', url: 'https://staging.acme.com/login' },
  ];
  const info = checkDomainMismatch(actions);
  assert.ok(info);
  assert.equal(info.type, 'domain_mismatch');
});

test('checkDomainMismatch: returns null when all actions use the same domain', () => {
  const actions = [
    { action_type: 'navigate', url: 'https://app.acme.com/login' },
    { action_type: 'navigate', url: 'https://app.acme.com/dashboard' },
  ];
  assert.equal(checkDomainMismatch(actions), null);
});
