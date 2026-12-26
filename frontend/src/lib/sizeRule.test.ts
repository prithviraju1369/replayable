import test from 'node:test';
import assert from 'node:assert/strict';
import { sizeAgainst, sizeProblem, startSize, withAgainst, withOther } from './sizeRule.ts';
import { elementRuleWords } from './stepWords.js';
import { othersOfTest } from './classAttributeRules.ts';

test('a size is set against the window, pixels or a remembered value, and reads so', () => {
  const start = startSize();
  assert.equal(elementRuleWords(start), 'height is less than the window’s height');
  assert.equal(elementRuleWords({ ...start, name: 'width', op: 'lte', percent: 50 }), 'width is at most 50% of the window’s width');
  const kept = withAgainst(start, 'CARD_HEIGHT');
  assert.deepEqual(kept, { kind: 'size', name: 'height', op: 'lt', value: '{{CARD_HEIGHT}}' });
  assert.equal(sizeAgainst(kept), 'CARD_HEIGHT');
  assert.equal(elementRuleWords({ ...kept, op: 'equals' }), 'height is the same as the remembered CARD_HEIGHT');
  assert.equal(sizeAgainst({ kind: 'size', name: 'width', op: 'gt', value: '600' }), 'pixels');
  assert.deepEqual(withAgainst(kept, 'window'), start);
});
test('what is missing is said before saving', () => {
  assert.equal(sizeProblem(startSize()), null);
  for (const percent of [0, undefined]) assert.match(sizeProblem({ ...startSize(), percent })!, /how much of the window/);
  assert.equal(sizeProblem({ kind: 'size', name: 'height', op: 'lt', against: 'window' }), null);
  assert.match(sizeProblem(withAgainst(startSize(), 'pixels'))!, /how many pixels/);
  assert.match(sizeProblem({ kind: 'size', name: 'width', op: 'lt', value: 'wide' })!, /in figures/);
  assert.equal(sizeProblem({ kind: 'size', name: 'width', op: 'lt', value: '{{W}}' }), null);
});
test('a size or a text is set against another element of the test', () => {
  const step = (id: string, sequence: number, sel: string, label: string) => ({ id, sequence, action_type: 'assert-element-has', locator_type: 'css', locator_value_1: sel, value: JSON.stringify({ target: label, rules: [] }) });
  const steps = [step('a', 1, '#a', 'the list'), step('b', 2, '#b', 'the pop-up'), step('c', 3, '#a', 'the list')];
  const others = othersOfTest(steps as never, 'c');
  assert.deepEqual(others.choices.map(o => o.id), ['b'], 'the same element, used by another step, is not offered');
  const rule = withOther({ ...startSize(), percent: 50 }, others.find('b')!);
  assert.equal(rule.percent, undefined);
  assert.equal(sizeAgainst(rule), 'element');
  assert.equal(sizeProblem(rule), null);
  assert.equal(elementRuleWords(rule), 'height is less than the height of the pop-up');
  assert.deepEqual(withAgainst(rule, 'window'), startSize());
  assert.equal(elementRuleWords(withOther({ kind: 'text', op: 'equals' }, others.find('b')!)), 'says the same as the pop-up');
  assert.match(sizeProblem({ kind: 'text', op: 'equals', against: 'element' })!, /other element/);
});
