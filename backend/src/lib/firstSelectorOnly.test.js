import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onlyFirstSelectors } from './firstSelectorOnly.js';

test('a step marked so is sent with its first selector alone; every other step as it is', () => {
  const plain = { id: 'a', locator_value_1: '#a', locator_value_2: '.b', by_kind: { of: '#a' } };
  const marked = { ...plain, id: 'b', first_selector_only: true, locator_value_7: '/html/body/p[1]' };
  const [one, two] = onlyFirstSelectors([plain, marked]);
  assert.equal(one, plain);
  assert.deepEqual([two.locator_value_1, two.locator_value_2, two.locator_value_7, two.by_kind], ['#a', null, null, null]);
  assert.equal(marked.locator_value_2, '.b', 'the step itself keeps them');
  const none = { id: 'c', first_selector_only: true, locator_value_1: null, locator_value_2: '.b' };
  assert.equal(onlyFirstSelectors([none])[0], none, 'without a first one there is nothing to stick to');
});
