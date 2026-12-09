import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeFinalOrder, computeLateOrder, planActionInsert, renumberAfterDelete, renumberAfterInsert } from './sessionService.js';

test('computeFinalOrder sorts by capturedAt then renumbers 1..N', () => {
  const rows = [
    { id: 'c', capturedAt: 300, action_type: 'click', locator_value_1: '#c' },
    { id: 'a', capturedAt: 100, action_type: 'navigate', url: 'http://x/' },
    { id: 'b', capturedAt: 200, action_type: 'click', locator_value_1: '#b' },
  ];
  const { ordered, keptIds } = computeFinalOrder(rows);
  assert.deepEqual(ordered.map(r => r.id), ['a', 'b', 'c']);
  assert.deepEqual(ordered.map(r => r.sequence), [1, 2, 3]);
  assert.deepEqual(keptIds, ['a', 'b', 'c']);
});

test('computeFinalOrder applies filter (click-before-type) and renumbers', () => {
  const rows = [
    { id: 'nav', capturedAt: 10, action_type: 'navigate', url: 'http://x/' },
    { id: 'click', capturedAt: 20, action_type: 'click', locator_value_1: '#email' },
    { id: 'fill', capturedAt: 30, action_type: 'fill', locator_value_1: '#email', value: 'a@b' },
  ];
  const { ordered, keptIds } = computeFinalOrder(rows);
  assert.deepEqual(ordered.map(r => r.id), ['nav', 'fill']);
  assert.deepEqual(ordered.map(r => r.sequence), [1, 2]);
  assert.deepEqual(keptIds, ['nav', 'fill']);
});

test('computeFinalOrder is deterministic: capture times arrive as strings (BIGINT) and ties keep the read order', () => {
  const rows = [
    { id: 'a', sequence: 1, capturedAt: '1000', arrivalIndex: 0, action_type: 'navigate' },
    { id: 'b', sequence: 2, capturedAt: '999', arrivalIndex: 1, action_type: 'click', locator_value_1: '#b' },
    // Old per-batch arrivalIndex: two batches both start at 0 with the same capture time.
    { id: 'c', sequence: 3, capturedAt: '2000', arrivalIndex: 0, action_type: 'click', locator_value_1: '#c' },
    { id: 'd', sequence: 4, capturedAt: '2000', arrivalIndex: 0, action_type: 'click', locator_value_1: '#d' },
  ];
  assert.deepEqual(computeFinalOrder(rows).keptIds, ['b', 'a', 'c', 'd']);
  assert.deepEqual(computeFinalOrder(rows).keptIds, computeFinalOrder(rows).keptIds);
});

test('planActionInsert: a re-sent clientId is not inserted again, within the stored session or within one request', () => {
  const known = new Map([['c-1', { id: 'row1', sequence: 1, action_type: 'navigate' }]]);
  const { stamped, fresh } = planActionInsert([
    { clientId: 'c-1', actionType: 'navigate', capturedAt: 1, arrivalIndex: 10 },
    { clientId: 'c-2', actionType: 'click', capturedAt: 3, arrivalIndex: 12 },
    { clientId: 'c-2', actionType: 'click', capturedAt: 3, arrivalIndex: 12 },
    { actionType: 'fill', capturedAt: 2 },
    { actionType: 'fill', capturedAt: 2 },
  ], known);
  assert.equal(stamped.length, 5);
  // Without a clientId nothing is deduplicated (older extensions, the agent) and the
  // per-request index still stands in for arrivalIndex.
  assert.deepEqual(fresh.map(a => [a.actionType, a.clientId, a.arrivalIndex]), [['fill', null, 3], ['fill', null, 4], ['click', 'c-2', 12]]);
});

test('computeLateOrder: a step that arrives after completion lands where its capture time puts it, and is filtered', () => {
  const existing = [
    { id: 'n', sequence: 1, capturedAt: '100', action_type: 'navigate' },
    { id: 'f', sequence: 2, capturedAt: '300', action_type: 'fill', locator_value_1: '#q', value: 'shoes' },
    { id: 's', sequence: 3, capturedAt: '500', action_type: 'click', locator_value_1: '#search' },
  ];
  const late = [
    { id: 'tail', sequence: 5, capturedAt: '600', action_type: 'click', locator_value_1: '#first' },
    { id: 'focus', sequence: 4, capturedAt: '250', action_type: 'click', locator_value_1: '#q' }, // click before its fill: filtered
    { id: 'mid', sequence: 6, capturedAt: '400', action_type: 'press', value: 'Tab' },
  ];
  const { ordered, keptIds } = computeLateOrder(existing, late);
  assert.deepEqual(keptIds, ['n', 'f', 'mid', 's', 'tail']);
  assert.deepEqual(ordered.map(r => r.sequence), [1, 2, 3, 4, 5]);
});

test('computeLateOrder: an order edited in the dashboard is kept; steps without capture times go to the end', () => {
  // The user moved the search click before the fill after the session was completed.
  const edited = [
    { id: 'n', sequence: 1, capturedAt: '100', action_type: 'navigate' },
    { id: 's', sequence: 2, capturedAt: '500', action_type: 'click', locator_value_1: '#search' },
    { id: 'f', sequence: 3, capturedAt: '300', action_type: 'fill', locator_value_1: '#q', value: 'x' },
  ];
  const { keptIds } = computeLateOrder(edited, [{ id: 'late', sequence: 4, capturedAt: '900', action_type: 'hover', locator_value_1: '#menu' }]);
  assert.deepEqual(keptIds, ['n', 's', 'f', 'late']);
  const legacy = [{ id: 'a', sequence: 1, action_type: 'navigate' }, { id: 'b', sequence: 2, action_type: 'click', locator_value_1: '#b' }];
  assert.deepEqual(computeLateOrder(legacy, [{ id: 'z', sequence: 3, capturedAt: '5', action_type: 'click', locator_value_1: '#z' }]).keptIds, ['a', 'b', 'z']);
});

test('renumberAfterDelete / renumberAfterInsert map step numbers before → after', () => {
  assert.deepEqual([...renumberAfterDelete([1, 2, 3, 4], 2)], [[1, 1], [3, 2], [4, 3]]);
  assert.deepEqual([...renumberAfterInsert([1, 2, 3], 2)], [[1, 1], [2, 3], [3, 4]]);
});
