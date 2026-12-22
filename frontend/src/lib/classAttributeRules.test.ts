import test from 'node:test';
import assert from 'node:assert/strict';
import { ATTRIBUTE_CHOICES, ATTRIBUTE_OPS_WITHOUT_VALUE, attributeNameProblem, classAttributeProblem, classNameProblem, cleanClassName, elementOfStep, elementsOfTest, keepsItsWords, savedAttributeRule, withCleanNames } from './classAttributeRules.ts';
import { ATTRIBUTE_OPS, evaluateElementRule } from '../../../runner/src/engine/elementFacts.js';

test('every way to check an attribute is one the engine knows, and the other way round', () => {
  assert.deepEqual(ATTRIBUTE_CHOICES.map(c => c.op).sort(), [...ATTRIBUTE_OPS].sort());
});

// A name the page can never have makes "does not have" pass always: it is put right or refused.
test('a name that could never be found is put right or refused', () => {
  assert.equal(cleanClassName(' .is-active '), 'is-active');
  assert.match(classNameProblem('btn primary')!, /One class name at a time/);
  assert.match(classNameProblem(' ')!, /Write the class name/);
  for (const n of ['class="btn"', '"btn"', '#btn']) assert.match(classNameProblem(n)!, /Write only the class name/);
  for (const n of ['btn,primary', '.btn.primary']) assert.match(classNameProblem(n)!, /One class name at a time/);
  for (const n of ['.is-active', 'md:w-1/2', 'py-1.5', 'bg-[#fff]', "data-[state=open]:flex", '-mt-2', '!hidden', 'is-{{STATE}}']) assert.equal(classNameProblem(n), null, n);
  assert.match(classAttributeProblem({ kind: 'attribute', name: 'data-state', op: 'notEquals', value: '"open"' })!, /without quotes/);
  assert.equal(attributeNameProblem('data-state'), null);
  for (const n of ['data-state="open"', '[data-state]', 'data state']) assert.match(attributeNameProblem(n)!, /Write only the attribute’s name/);
  assert.match(attributeNameProblem('class')!, /a class name/);
  assert.match(classAttributeProblem({ kind: 'attribute', name: 'data-state', op: 'contains', value: '' })!, /value to look for/);
  assert.equal(classAttributeProblem({ kind: 'attribute', name: 'data-state', op: 'equals', value: '' }), null);
  assert.equal(classAttributeProblem({ kind: 'text', op: 'equals', value: '' }), null);
});

test('what is saved is what the engine compares', () => {
  const facts = { classes: ['btn', 'is-active'], attributes: { 'data-state': 'open', disabled: '' } };
  const holds = (rule: any) => evaluateElementRule(rule, facts).passed;
  assert.equal(holds(savedAttributeRule('Data-State', 'equals', 'open')), true);
  assert.equal(holds(savedAttributeRule('data-state', 'notEquals', 'open')), false);
  assert.deepEqual(savedAttributeRule('disabled', 'exists', 'left over'), { kind: 'attribute', name: 'disabled', op: 'exists' });
  assert.equal(holds(savedAttributeRule('disabled', 'exists', '')), true);
  assert.equal(holds(savedAttributeRule('disabled', 'notExists', '')), false);
  assert.ok(ATTRIBUTE_OPS_WITHOUT_VALUE.has('notExists'));
});

test('names typed now are cleaned; a name the check already had stays as it was', () => {
  const before = [{ kind: 'attribute' as const, name: 'viewBox', op: 'exists' }];
  assert.deepEqual(withCleanNames([...before, { kind: 'attribute', name: ' Data-State ', op: 'exists' }, { kind: 'class', name: '.on', present: false }], before).map(r => r.name), ['viewBox', 'data-state', 'on']);
});

const row = (sequence: number, action_type: string, extra = {}) => ({ id: `s${sequence}`, sequence, action_type, value: null, ...extra });
test('a check of what a step finds is found the same way, frame and code included, never with what was typed', () => {
  const fill = row(2, 'fill', { value: 'hunter2', locator_type: 'css', locator_value_1: '#pw', locator_value_2: '//input[@aria-label="Password"]', frame_chain: [{ selectors: ['#f'], url: null, name: null }] });
  const el = elementOfStep(fill)!;
  assert.deepEqual(el.locatorValues, ['#pw', '//input[@aria-label="Password"]']);
  assert.equal(el.frameChain?.length, 1);
  assert.equal(el.target, '“Password”');
  assert.ok(!JSON.stringify(el).includes('hunter2'));
  const code = elementOfStep(row(3, 'click', { code: { locator: { by: 'css', value: '.x' }, note: 'mine', within: 5000 } }))!;
  assert.deepEqual(Object.keys(code.code!), ['locator']);
  assert.equal(elementOfStep(row(4, 'navigate', { url: '/' })), null);
  assert.equal(elementOfStep(row(5, 'press', { value: 'Enter' })), null);
  assert.equal(elementOfStep(row(6, 'assert-element-has', { value: '{"target":"button “Buy”","rules":[]}', locator_value_1: '#buy' }))!.target, 'button “Buy”');
});

test('each element of a test is offered once', () => {
  const steps = [row(1, 'navigate'), row(2, 'click', { locator_value_1: '#a' }), row(3, 'hover', { locator_value_1: '#a' }), row(4, 'click', { locator_value_1: '#b' })];
  assert.deepEqual(elementsOfTest(steps).map(e => e.id), ['s2', 's4']);
});

test('an attribute copied whole into the value box is refused', () => {
  const rule = (value: string, op = 'equals') => classAttributeProblem({ kind: 'attribute', name: 'data-test', op, value } as any);
  assert.match(rule('data-test="x"') || '', /only the value/);
  assert.equal(rule('a=b&c=1'), null); assert.equal(rule('data-test="x"', 'matches'), null);
});

test('a step that says a name of its own is asked about when its selector changes', () => {
  assert.equal(keepsItsWords(row(1, 'click', { visual_check_data: { label: 'Add to cart' } })), true);
  assert.equal(keepsItsWords(row(2, 'click', { locator_value_1: '#a' })), false);
  assert.equal(keepsItsWords(row(3, 'assert-element-has', { value: '{"target":"“Buy”","rules":[]}' })), true);
  assert.equal(keepsItsWords(row(4, 'assert-element-visible', { value: 'Buy' })), true);
  // There the text is what is compared, not a name.
  assert.equal(keepsItsWords(row(5, 'assert-element-visible', { value: 'Buy', input_type: 'validate' })), false);
  assert.equal(keepsItsWords(row(6, 'fill', { value: 'Buy', locator_value_1: '#a' })), false);
});
