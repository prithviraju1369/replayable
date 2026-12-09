import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rewriteNetworkAnchors, isAnchorableStep } from './networkAnchors.js';

const net = (id, seq, spec) => ({ id, sequence: seq, action_type: 'assert-network-request', value: JSON.stringify(spec) });
const step = (id, seq, type = 'click') => ({ id, sequence: seq, action_type: type, value: null });

test('anchors follow the nearest preceding real step after renumbering', () => {
  // Recorded: click(1) click(2) type(3); request after the type; the click before typing is dropped
  // by the filter, so the final numbering is navigate=1, click=2, fill=3, check=4.
  const ordered = [step('n', 1, 'navigate'), step('c', 2), step('f', 3, 'fill'), net('x', 4, { urlPattern: '/api', anchorStep: 3 /* stale: pointed at the dropped click's neighbour */ })];
  const updates = rewriteNetworkAnchors(ordered);
  assert.equal(updates.length, 0, 'already correct anchors are left alone');
  const stale = [step('n', 1, 'navigate'), step('f', 2, 'fill'), net('x', 3, { urlPattern: '/api', anchorStep: 3 })];
  const u = rewriteNetworkAnchors(stale);
  assert.deepEqual(u.map(x => x.id), ['x']);
  assert.equal(JSON.parse(u[0].value).anchorStep, 2);
});

test('consecutive checks and other assertions never become anchors', () => {
  const ordered = [step('a', 1), net('x', 2, { anchorStep: 9 }), { id: 'v', sequence: 3, action_type: 'assert-text-visible', value: 'hi' }, net('y', 4, { anchorStep: 9 }), step('b', 5), net('z', 6, { anchorStep: 1 })];
  const u = Object.fromEntries(rewriteNetworkAnchors(ordered).map(x => [x.id, JSON.parse(x.value).anchorStep]));
  assert.deepEqual(u, { x: 1, y: 1, z: 5 });
});

test('a check before any real step gets no anchor (runner falls back to the session start)', () => {
  const u = rewriteNetworkAnchors([net('x', 1, { anchorStep: 4 }), step('a', 2)]);
  assert.equal(JSON.parse(u[0].value).anchorStep, null);
});

test('pinned anchors (edited in the dashboard) and unparsable specs are untouched', () => {
  const ordered = [step('a', 1), step('b', 2), net('x', 3, { anchorStep: 1, anchorPinned: true }), { id: 'bad', sequence: 4, action_type: 'assert-network-request', value: '{oops' }];
  assert.deepEqual(rewriteNetworkAnchors(ordered), []);
});

test('isAnchorableStep', () => {
  assert.ok(isAnchorableStep('click') && isAnchorableStep('navigate') && !isAnchorableStep('wait'));
  assert.ok(!isAnchorableStep('assert-network-request') && !isAnchorableStep('visual-check') && !isAnchorableStep('spacing-check'));
});

const spec = (u) => JSON.parse(u.value);

test('a pinned anchor follows its step when an earlier step is deleted or inserted', () => {
  // Before: nav(1) click(2) click(3) check(4, pinned to 3). Step 1... is kept, step 2 deleted.
  const afterDelete = [step('n', 1, 'navigate'), step('c3', 2), net('x', 3, { urlPattern: '/api', anchorStep: 3, anchorPinned: true })];
  const del = rewriteNetworkAnchors(afterDelete, { oldToNew: new Map([[1, 1], [3, 2], [4, 3]]) });
  assert.equal(del.length, 1);
  assert.deepEqual([spec(del[0]).anchorStep, spec(del[0]).anchorPinned], [2, true]);

  // Insert a step at position 1: everything moves down by one.
  const afterInsert = [step('new', 1, 'wait'), step('n', 2, 'navigate'), step('c2', 3), step('c3', 4), net('x', 5, { urlPattern: '/api', anchorStep: 2, anchorPinned: true })];
  const ins = rewriteNetworkAnchors(afterInsert, { oldToNew: new Map([[1, 2], [2, 3], [3, 4], [4, 5]]) });
  assert.deepEqual([spec(ins[0]).anchorStep, spec(ins[0]).anchorPinned], [3, true]);
});

test('when the pinned step itself is deleted the pin is cleared and the nearest preceding real step takes over', () => {
  // Before: nav(1) click(2) fill(3) check(4, pinned to 2). Step 2 is deleted.
  const ordered = [step('n', 1, 'navigate'), step('f', 2, 'fill'), net('x', 3, { urlPattern: '/api', anchorStep: 2, anchorPinned: true })];
  const u = rewriteNetworkAnchors(ordered, { oldToNew: new Map([[1, 1], [3, 2], [4, 3]]) });
  assert.equal(u.length, 1);
  assert.equal(spec(u[0]).anchorStep, 2); // the fill, now the nearest real step before the check
  assert.ok(!('anchorPinned' in spec(u[0])));
});

test('a pinned anchor that did not move produces no update, and without a renumbering map pins are left alone', () => {
  const ordered = [step('n', 1, 'navigate'), step('c', 2), net('x', 3, { urlPattern: '/api', anchorStep: 1, anchorPinned: true })];
  assert.deepEqual(rewriteNetworkAnchors(ordered, { oldToNew: new Map([[1, 1], [2, 2], [3, 3]]) }), []);
  assert.deepEqual(rewriteNetworkAnchors(ordered), []);
});

test('wait-for-url anchors like navigate; a dialog step never becomes a trigger', () => {
  assert.equal(isAnchorableStep('wait-for-url'), true);
  assert.equal(isAnchorableStep('press'), true);
  assert.equal(isAnchorableStep('hover'), true);
  assert.equal(isAnchorableStep('dialog'), false);
  const ordered = [step('c', 1), step('d', 2, 'dialog'), net('x', 3, { urlPattern: '/api' }), step('w', 4, 'wait-for-url'), net('y', 5, { urlPattern: '/load' })];
  const u = Object.fromEntries(rewriteNetworkAnchors(ordered).map(x => [x.id, spec(x).anchorStep]));
  assert.deepEqual(u, { x: 1, y: 4 });
});
