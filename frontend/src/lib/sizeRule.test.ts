import test from 'node:test';
import assert from 'node:assert/strict';
import { sizeAgainst, sizeProblem, startSize, withAgainst } from './sizeRule.ts';
import { elementRuleWords } from './stepWords.js';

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
