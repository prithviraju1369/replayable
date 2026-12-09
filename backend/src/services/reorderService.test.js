// replayable/backend/src/services/reorderService.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReorderPlan } from './reorderService.js';

function action(id, sequence, action_type, value = null) {
  return { id, sequence, action_type, value };
}

test('buildReorderPlan: full permutation with no remainder reorders exactly as given', () => {
  const allActions = [
    action('a', 1, 'navigate'),
    action('b', 2, 'click'),
    action('c', 3, 'fill'),
  ];
  const plan = buildReorderPlan(allActions, ['c', 'a', 'b']);
  assert.deepEqual(plan.fullOrder, ['c', 'a', 'b']);
  assert.deepEqual(plan.anchorRewrites, []);
});

test('buildReorderPlan: actions not named in order are appended after, preserving their relative order', () => {
  const allActions = [
    action('a', 1, 'navigate'),
    action('vc1', 2, 'visual-check'),
    action('b', 3, 'click'),
    action('vc2', 4, 'visual-check'),
    action('c', 5, 'fill'),
  ];
  // order only names the functional actions, reversed
  const plan = buildReorderPlan(allActions, ['c', 'b', 'a']);
  assert.deepEqual(plan.fullOrder, ['c', 'b', 'a', 'vc1', 'vc2']);
});

test('buildReorderPlan: non-network action value is never touched', () => {
  const allActions = [
    action('a', 1, 'fill', 'some plain text'),
    action('b', 2, 'click'),
  ];
  const plan = buildReorderPlan(allActions, ['b', 'a']);
  assert.deepEqual(plan.anchorRewrites, []);
});

test('buildReorderPlan: rewrites anchorStep to follow its target step through a shuffle', () => {
  const allActions = [
    action('trigger', 1, 'click'),
    action('other', 2, 'click'),
    action('assertion', 3, 'assert-network-request', JSON.stringify({ urlPattern: '*/api/x*', anchorStep: 1 })),
  ];
  // New order: trigger moves to position 3, assertion moves to position 1
  const plan = buildReorderPlan(allActions, ['assertion', 'other', 'trigger']);
  assert.deepEqual(plan.anchorRewrites, [{ actionId: 'assertion', newAnchorStep: 3 }]);
});

test('buildReorderPlan: does not record a rewrite when the anchor target does not move', () => {
  const allActions = [
    action('trigger', 1, 'click'),
    action('assertion', 2, 'assert-network-request', JSON.stringify({ urlPattern: '*/api/x*', anchorStep: 1 })),
    action('other', 3, 'click'),
  ];
  // Only 'other' and 'assertion' swap; 'trigger' stays at position 1
  const plan = buildReorderPlan(allActions, ['trigger', 'other', 'assertion']);
  assert.deepEqual(plan.anchorRewrites, []);
});

test('buildReorderPlan: anchorStep of null is never touched or flagged', () => {
  const allActions = [
    action('a', 1, 'click'),
    action('assertion', 2, 'assert-network-not-called', JSON.stringify({ urlPattern: '*/api/x*', anchorStep: null })),
  ];
  const plan = buildReorderPlan(allActions, ['assertion', 'a']);
  assert.deepEqual(plan.anchorRewrites, []);
});

test('buildReorderPlan: malformed JSON value on a network assertion is left alone, does not throw', () => {
  const allActions = [
    action('a', 1, 'click'),
    action('assertion', 2, 'assert-network-request', 'not valid json'),
  ];
  assert.doesNotThrow(() => buildReorderPlan(allActions, ['assertion', 'a']));
  const plan = buildReorderPlan(allActions, ['assertion', 'a']);
  assert.deepEqual(plan.anchorRewrites, []);
});

test('buildReorderPlan: no-op reorder (order unchanged) produces no anchor rewrites', () => {
  const allActions = [
    action('trigger', 1, 'click'),
    action('assertion', 2, 'assert-network-request', JSON.stringify({ urlPattern: '*/api/x*', anchorStep: 1 })),
  ];
  const plan = buildReorderPlan(allActions, ['trigger', 'assertion']);
  assert.deepEqual(plan.fullOrder, ['trigger', 'assertion']);
  assert.deepEqual(plan.anchorRewrites, []);
});

test('buildReorderPlan: throws DUPLICATE_ACTION_ID when order contains a repeated id', () => {
  const allActions = [action('a', 1, 'click'), action('b', 2, 'click')];
  assert.throws(() => buildReorderPlan(allActions, ['a', 'b', 'a']), /duplicate/i);
  try {
    buildReorderPlan(allActions, ['a', 'b', 'a']);
    assert.fail('expected throw');
  } catch (err) {
    assert.equal(err.code, 'DUPLICATE_ACTION_ID');
  }
});

test('buildReorderPlan: throws UNKNOWN_ACTION_ID when order contains an id not in allActions', () => {
  const allActions = [action('a', 1, 'click'), action('b', 2, 'click')];
  try {
    buildReorderPlan(allActions, ['a', 'ghost']);
    assert.fail('expected throw');
  } catch (err) {
    assert.equal(err.code, 'UNKNOWN_ACTION_ID');
  }
});
