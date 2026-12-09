import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTurnedOff, turnedOffMessage, turnedOffResult, withoutTurnedOff, TURNED_OFF_DETAILS } from './turnedOff.js';

test('a step is turned off only when it says so; a block\'s condition never is', () => {
  assert.equal(isTurnedOff({ action_type: 'click', turned_off: true }), true);
  assert.equal(isTurnedOff({ actionType: 'click', turnedOff: true }), true, 'as a file for the command line says it');
  for (const a of [null, {}, { action_type: 'click' }, { action_type: 'click', turned_off: false }, { action_type: 'click', turned_off: 'true' }, { action_type: 'condition', turned_off: true }]) assert.equal(isTurnedOff(a), false, JSON.stringify(a));
});

test('what a turned-off step reports: skipped, with the sentence and the reason every reader knows', () => {
  const r = turnedOffResult({ id: 'a7', sequence: 7, action_type: 'assert-text-visible', turned_off: true });
  assert.equal(turnedOffMessage({ sequence: 7 }), 'Step 7 is turned off: left out');
  assert.deepEqual(r, { actionId: 'a7', sequence: 7, status: 'skipped', screenshotPath: null, errorMessage: 'Step 7 is turned off: left out', selectorUsed: null, visualComparison: { kind: 'off', skipped: true }, executionTimeMs: 0 });
  assert.notEqual(r.visualComparison, TURNED_OFF_DETAILS, 'a copy: a reporter may add to it');
});

test('the steps a run does: without those that are turned off, in order', () => {
  const steps = [{ sequence: 1, action_type: 'click' }, { sequence: 2, action_type: 'dialog', turned_off: true }, { sequence: 3, action_type: 'dialog' }];
  assert.deepEqual(withoutTurnedOff(steps).map(s => s.sequence), [1, 3]);
  assert.deepEqual(withoutTurnedOff(null), []);
});
