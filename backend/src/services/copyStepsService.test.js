// replayable/backend/src/services/copyStepsService.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCopyAnchorRewrite, buildCopyOrder } from './copyStepsService.js';

function action(id, sequence, action_type, value = null) {
  return { id, sequence, action_type, value };
}

test('buildCopyAnchorRewrite: anchor target also selected -> rewritten to its block position', () => {
  const selected = [
    action('trigger', 3, 'click'),
    action('assertion', 7, 'assert-network-request', JSON.stringify({ urlPattern: '*/api/x*', anchorStep: 3 })),
  ];
  const { rewrites, warnings } = buildCopyAnchorRewrite(selected);
  assert.deepEqual(rewrites, [{ actionId: 'assertion', blockAnchorStep: 1 }]);
  assert.deepEqual(warnings, []);
});

test('buildCopyAnchorRewrite: anchor target not selected -> nulled with a warning', () => {
  const selected = [
    action('assertion', 7, 'assert-network-request', JSON.stringify({ urlPattern: '*/api/x*', anchorStep: 3 })),
  ];
  const { rewrites, warnings } = buildCopyAnchorRewrite(selected);
  assert.deepEqual(rewrites, [{ actionId: 'assertion', blockAnchorStep: null }]);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].type, 'orphaned_anchor');
  assert.match(warnings[0].message, /step 7/i);
});

test('buildCopyAnchorRewrite: anchorStep null -> untouched, no warning, no rewrite entry', () => {
  const selected = [
    action('assertion', 7, 'assert-network-not-called', JSON.stringify({ urlPattern: '*/api/x*', anchorStep: null })),
  ];
  const { rewrites, warnings } = buildCopyAnchorRewrite(selected);
  assert.deepEqual(rewrites, []);
  assert.deepEqual(warnings, []);
});

test('buildCopyAnchorRewrite: non-network action -> ignored entirely', () => {
  const selected = [action('a', 1, 'click'), action('b', 2, 'fill', 'some text')];
  const { rewrites, warnings } = buildCopyAnchorRewrite(selected);
  assert.deepEqual(rewrites, []);
  assert.deepEqual(warnings, []);
});

test('buildCopyAnchorRewrite: malformed JSON value -> left alone, does not throw', () => {
  const selected = [action('assertion', 7, 'assert-network-request', 'not valid json')];
  assert.doesNotThrow(() => buildCopyAnchorRewrite(selected));
  const { rewrites, warnings } = buildCopyAnchorRewrite(selected);
  assert.deepEqual(rewrites, []);
  assert.deepEqual(warnings, []);
});

test('buildCopyAnchorRewrite: block position reflects selected order, not original sequence order', () => {
  // Selected in reverse of original sequence order: 'trigger' (orig seq 5) comes second in selection.
  const selected = [
    action('assertion', 9, 'assert-network-request', JSON.stringify({ urlPattern: '*/api/x*', anchorStep: 5 })),
    action('trigger', 5, 'click'),
  ];
  const { rewrites } = buildCopyAnchorRewrite(selected);
  // 'trigger' is at block position 2 (1-based, second in selected order).
  assert.deepEqual(rewrites, [{ actionId: 'assertion', blockAnchorStep: 2 }]);
});

test('buildCopyOrder: design and spacing checks of the target stay where they are', () => {
  const target = [
    action('t1', 1, 'navigate'), action('v1', 2, 'visual-check'), action('t2', 3, 'click'),
    action('s1', 4, 'spacing-check'), action('v2', 5, 'visual-check'), action('t3', 6, 'fill'), action('v3', 7, 'visual-check'),
  ];
  // After step 3 (the click): the block goes after the checks that inspect that click's result.
  assert.deepEqual(buildCopyOrder(target, ['c1', 'c2'], 3), ['t1', 'v1', 't2', 's1', 'v2', 'c1', 'c2', 't3', 'v3']);
  // After the last functional step: its trailing check still follows it, the block comes last.
  assert.deepEqual(buildCopyOrder(target, ['c1'], 6), ['t1', 'v1', 't2', 's1', 'v2', 't3', 'v3', 'c1']);
  // No position: at the start, nothing else moves.
  assert.deepEqual(buildCopyOrder(target, ['c1'], null), ['c1', 't1', 'v1', 't2', 's1', 'v2', 't3', 'v3']);
});
