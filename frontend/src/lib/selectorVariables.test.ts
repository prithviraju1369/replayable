import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heldBack, writtenWrong, wrongInStep } from './selectorVariables.ts';
// @ts-expect-error plain JavaScript of the engine
import * as engine from '../../../runner/src/engine/selectorVariables.js';

test('the page says the same as the engine', () => {
  for (const text of ['{{USERNAME})', '{{USERNAME}', '{{USERNAME', '{{{{DAY}}}}', '{{USERNAME}}', '{"a":{{N}}}', '{{first_name', '{{USER.NAME}}', '']) assert.deepEqual(writtenWrong(text), engine.writtenWrong(text), text);
  for (const list of [["//d[.='{{DAY}}']", '#a', '#{{DAY}}', null], ['#a', '#{{DAY}}'], [null, '#a'], []]) assert.deepEqual(heldBack(list), engine.heldBack(list));
});
test('a wrong one is found in any place of a step, and not in what a page said', () => {
  assert.equal(wrongInStep({ action_type: 'click', locator_value_5: '#{{DAY}' })?.name, 'DAY');
  assert.equal(wrongInStep({ action_type: 'dialog', value: '{"message":"{{X}"}' }), null);
});
