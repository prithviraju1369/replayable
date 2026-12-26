import test from 'node:test';
import assert from 'node:assert/strict';
import { THING_RULES, WORKED_OUT, namesIn, afterItsChecks } from './thingRules.ts';
import { KEEPS } from './rememberStep.ts';
import { elementRuleWords } from './stepWords.js';
import { withRemembered, stepExpectation } from './runTrace.js';

test('each thing that can be checked is offered once, and reads differently from every other', () => {
  const all = THING_RULES.flatMap(g => g.rules), once = (xs: string[]) => assert.equal(new Set(xs).size, xs.length, xs.join());
  once(all.map(r => r.value)); once(all.map(r => r.label));
});
test('a number a run works out first is one a step can remember', () => {
  for (const kept of Object.keys(WORKED_OUT)) assert.ok(KEEPS.some(k => k.value === kept), kept);
});
test('the remembered names in a text', () => {
  assert.deepEqual(namesIn('Total: {{TOTAL}} of {{ COUNT }}, {{TOTAL}}'), ['TOTAL', 'COUNT']);
  assert.deepEqual(namesIn('nothing'), []);
});
test('"it scrolls" reads as a sentence', () => {
  assert.equal(elementRuleWords({ kind: 'state', name: 'scrolls' }), 'scrolls up and down');
  assert.equal(elementRuleWords({ kind: 'state', name: 'notScrolls' }), 'does not scroll up and down');
});
test('a further check of an element goes after the ones that already follow it', () => {
  const step = (sequence: number, action_type: string, locator_value_1: string | null, value = '') => ({ sequence, action_type, locator_value_1, value });
  const steps = [step(1, 'click', '#a'), step(2, 'assert-element-has', '#b'), step(3, 'remember', '#b', '{"name":"H"}'), step(4, 'assert-compare', null, '{"left":{"value":"{{H}}"}}'), step(5, 'assert-element-has', '#c'), step(6, 'assert-element-has', '#b')];
  assert.equal(afterItsChecks(steps, 2), 4);
  assert.equal(afterItsChecks(steps, 1), 1);
  assert.equal(afterItsChecks(steps, 6), 6);
  assert.equal(afterItsChecks([...steps.slice(0, 3), step(4, 'assert-compare', null, '{"left":{"value":"{{OTHER}}"}}')], 2), 3);
});
test('the run page says the remembered value in the text a step checks', () => {
  const kept = { action_type: 'remember', status: 'passed', value: '{"name":"LOWEST"}', visual_comparison: { value: '89' } };
  const text = { action_type: 'assert-text-visible', status: 'passed', value: 'Lowest price: ${{LOWEST}} {{OTHER}}' };
  assert.equal(stepExpectation(withRemembered([kept, text])[1]), '“Lowest price: $89 {{OTHER}}” is shown on the page');
  assert.equal(withRemembered([{ ...kept, status: 'failed' }, text])[1].value, text.value);
});
