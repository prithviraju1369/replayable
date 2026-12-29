import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepsVersion } from './stepsVersion.js';

const step = { action_type: 'click', url: 'https://a.test/', locator_value_1: '#buy', value: null };
test('the mark changes with what a step does, and not with the rest', () => {
  const was = stepsVersion([step], 'k');
  assert.equal(stepsVersion([{ ...step, id: 7, custom_name: 'Buy it', updated_at: 1 }], 'k'), was);
  for (const other of [{ locator_value_1: '#delete' }, { value: '100' }, { url: 'https://a.test/admin' }, { action_type: 'hover' }, { by_kind: { name: 'Room' } }]) assert.notEqual(stepsVersion([{ ...step, ...other }], 'k'), was);
  assert.notEqual(stepsVersion([step, step], 'k'), was);
  assert.notEqual(stepsVersion([step], 'other'), was);
});
