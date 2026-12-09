import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderActions } from './actionOrdering.js';

test('sorts by capturedAt ascending', () => {
  const input = [
    { id: 'b', capturedAt: 200, arrivalIndex: 0 },
    { id: 'a', capturedAt: 100, arrivalIndex: 0 },
    { id: 'c', capturedAt: 300, arrivalIndex: 0 },
  ];
  assert.deepEqual(orderActions(input).map(a => a.id), ['a', 'b', 'c']);
});

test('breaks capturedAt ties with arrivalIndex', () => {
  const input = [
    { id: 'y', capturedAt: 100, arrivalIndex: 2 },
    { id: 'x', capturedAt: 100, arrivalIndex: 1 },
    { id: 'z', capturedAt: 100, arrivalIndex: 3 },
  ];
  assert.deepEqual(orderActions(input).map(a => a.id), ['x', 'y', 'z']);
});

test('legacy rows (null capturedAt) keep existing sequence order', () => {
  const input = [
    { id: 'two', capturedAt: null, sequence: 2 },
    { id: 'one', capturedAt: null, sequence: 1 },
  ];
  assert.deepEqual(orderActions(input).map(a => a.id), ['one', 'two']);
});

test('does not mutate the input array', () => {
  const input = [{ id: 'b', capturedAt: 2 }, { id: 'a', capturedAt: 1 }];
  const copy = [...input];
  orderActions(input);
  assert.deepEqual(input, copy);
});

// Mixed sessions: legacy rows (null capturedAt, low sequence) always sort before
// new rows (epoch-ms capturedAt). This is a known limitation: a new row with
// capturedAt=1 (ms since epoch, ~1970) would interleave with legacy sequence=1.
// In practice capturedAt values are ~1.7e12, safely larger than any sequence.
test('legacy null rows sort before new capturedAt rows (epoch-ms >> sequence)', () => {
  const input = [
    { id: 'new1', capturedAt: 1700000000000, sequence: null }, // ~Nov 2023 timestamp
    { id: 'legacy2', capturedAt: null, sequence: 2 },
    { id: 'legacy1', capturedAt: null, sequence: 1 },
  ];
  // legacy rows sort first (key=2, key=1), then new row (key=1.7e12)
  assert.deepEqual(orderActions(input).map(a => a.id), ['legacy1', 'legacy2', 'new1']);
});

test('on equal capturedAt a check sorts after the steps, whatever batch it arrived in', () => {
  const input = [
    { id: 'check', action_type: 'assert-network-request', capturedAt: 500, arrivalIndex: 0 },
    { id: 'fill', action_type: 'fill', capturedAt: 500, arrivalIndex: 2 },
    { id: 'click', action_type: 'click', capturedAt: 500, arrivalIndex: 3 },
    { id: 'later', action_type: 'click', capturedAt: 501, arrivalIndex: 0 },
  ];
  assert.deepEqual(orderActions(input).map(a => a.id), ['fill', 'click', 'check', 'later']);
});

test('on a capture-time tie: the step, then the dialog / wait-for-url it led to, then checks of the result', () => {
  const input = [
    { id: 'check', capturedAt: 100, arrivalIndex: 0, actionType: 'assert-network-request' },
    { id: 'wait', capturedAt: 100, arrivalIndex: 1, actionType: 'wait-for-url' },
    { id: 'dialog', capturedAt: 100, arrivalIndex: 2, action_type: 'dialog' },
    { id: 'click', capturedAt: 100, arrivalIndex: 3, actionType: 'click' },
  ];
  assert.deepEqual(orderActions(input).map(a => a.id), ['click', 'wait', 'dialog', 'check']);
});

test('capture times and arrival indexes that arrive as strings (BIGINT columns) sort numerically', () => {
  const input = [
    { id: 'late', capturedAt: '1000', arrivalIndex: '10' },
    { id: 'early', capturedAt: '999', arrivalIndex: '11' },
    { id: 'tie-2', capturedAt: '2000', arrivalIndex: '10' },
    { id: 'tie-1', capturedAt: '2000', arrivalIndex: '9' },
  ];
  assert.deepEqual(orderActions(input).map(a => a.id), ['early', 'late', 'tie-1', 'tie-2']);
});
