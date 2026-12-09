import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeInsertedAction, renumberAfterInsertMany, INSERT_MANY_MAX } from './sessionService.js';
import { ACTION_STEP_COLUMNS, buildActionsInsert } from './actionColumns.js';
import { SNAPSHOT_FIELDS, snapshotFromAction, withSnapshot } from './runService.js';

test('sanitizeInsertedAction keeps what a recorded step carries', () => {
  const a = sanitizeInsertedAction({
    actionType: 'click', url: 'https://shop.example/', locatorType: 'css',
    locatorValues: ['#accept', '', null, 'button >> text="Accept"', 'a', 'b', 'c', 'd', 'e'],
    clickPoint: { x: 0.5, y: 0.25, w: 120, h: 40 },
    frameChain: null, inLayer: true, id: 'x', sequence: 4, sessionId: 's', clientId: 'c',
  });
  assert.equal(a.actionType, 'click');
  assert.equal(a.url, 'https://shop.example/');
  assert.deepEqual(a.locatorValues, ['#accept', 'button >> text="Accept"', 'a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(a.clickPoint, { x: 0.5, y: 0.25, w: 120, h: 40 });
  assert.equal(a.onlyIfShown, false);
  assert.equal(a.warnOnly, false);
  assert.ok(!('id' in a) && !('sequence' in a) && !('sessionId' in a));
  assert.equal(a.clientId, 'c', 'the recorder\'s key, for a re-send');
});

test('sanitizeInsertedAction never keeps a secret value and turns an object value into JSON', () => {
  const a = sanitizeInsertedAction({ actionType: 'fill', value: '{{PASSWORD}}', secretValue: 'hunter2' });
  assert.equal(a.value, '{{PASSWORD}}');
  assert.ok(!JSON.stringify(a).includes('hunter2'));
  const u = sanitizeInsertedAction({ actionType: 'upload', value: { files: [{ name: 'a.png' }] } });
  assert.equal(u.value, '{"files":[{"name":"a.png"}]}');
});

test('sanitizeInsertedAction takes the flags and refuses a missing or odd action type', () => {
  assert.equal(sanitizeInsertedAction({ actionType: 'click', onlyIfShown: true }).onlyIfShown, true);
  assert.equal(sanitizeInsertedAction({ actionType: 'click', only_if_shown: true }).onlyIfShown, true);
  assert.equal(sanitizeInsertedAction({ actionType: 'click', onlyIfShown: 'yes' }).onlyIfShown, false);
  for (const bad of [null, [], {}, { actionType: '' }, { actionType: 'DROP TABLE' }, { actionType: 7 }]) {
    assert.throws(() => sanitizeInsertedAction(bad), (e) => e.code === 'BAD_INPUT');
  }
});

test('renumberAfterInsertMany shifts the steps at and after the place by the count', () => {
  const m = renumberAfterInsertMany([1, 2, 3, 4], 3, 2);
  assert.deepEqual([...m.entries()], [[1, 1], [2, 2], [3, 5], [4, 6]]);
  assert.equal(INSERT_MANY_MAX, 50);
});

test('only_if_shown travels with copies, snapshots and the run page', () => {
  assert.ok(ACTION_STEP_COLUMNS.includes('only_if_shown'));
  const { params } = buildActionsInsert([{ src: { action_type: 'click', only_if_shown: null }, extra: { session_id: 's', sequence: 1 } }]);
  assert.ok(params.includes(false));
  assert.ok(SNAPSHOT_FIELDS.includes('only_if_shown'));
  assert.equal(snapshotFromAction({ action_type: 'click' }).only_if_shown, false);
  assert.equal(withSnapshot({ action_id: 'a', action_snapshot: { action_type: 'click', only_if_shown: true } }).only_if_shown, true);
});
