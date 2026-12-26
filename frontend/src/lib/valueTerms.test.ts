import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  comparableNamesOf, comparableInTest, labelOfName, termsProblem, compareSpecOf, namesUsed, placeAfter, placeProblem,
  expressionOf, termsOf, valueConditionOf, valueConditionProblem, conditionNames, VALUE_CONDITION_CHOICES, COMPARE_IT_OPS, credentialName, type Term,
} from './valueTerms.ts';
import { rememberedByStep } from './remembered.ts';
import { COMPARE_CHOICES } from './compareChoices.ts';
import { compareSentence, stepSentence } from './stepWords.js';
import { COMPARE_OPS, parseCompareSpec, judgeCompare } from './engine/compareCheck.js';

const api = (sequence: number, remember: unknown[]) => ({ sequence, action_type: 'api-call', value: JSON.stringify({ method: 'GET', url: '/api/cart', remember }) });
const name = (n: string, sign: '+' | '-' = '+'): Term => ({ kind: 'name', name: n, sign });
const num = (value: string, sign: '+' | '-' = '+'): Term => ({ kind: 'number', value, sign });

test('the names offered to compare: never one kept from a cookie, a token or a password', () => {
  const step = api(3, [
    { name: 'TOTAL_AFTER', field: 'responseBody', path: '$.total' },
    { name: 'SID', field: 'responseHeader', headerName: 'Set-Cookie' },
    { name: 'AUTH', field: 'responseHeader', headerName: 'Authorization' },
    { name: 'KEY', field: 'responseBody', path: '$.data.access_token' },
    { name: 'PW', field: 'responseBody', path: "$.user['password']" },
    { name: 'ACCESS_TOKEN', field: 'responseBody', path: '$.t' },
    { name: 'STATUS', field: 'status' },
    { name: 'LOCATION', field: 'responseHeader', headerName: 'Location' },
  ]);
  assert.deepEqual(comparableNamesOf(step), ['TOTAL_AFTER', 'STATUS', 'LOCATION']);
  // The names it reads are the ones lib/remembered.ts reads; it only leaves some out.
  assert.ok(comparableNamesOf(step).every(n => rememberedByStep(step).includes(n)));
  assert.deepEqual(comparableNamesOf({ sequence: 2, action_type: 'remember', value: JSON.stringify({ name: 'CART_COUNT', from: 'text' }) }), ['CART_COUNT']);
  assert.deepEqual(comparableNamesOf({ sequence: 2, action_type: 'db-query', value: JSON.stringify({ remember: [{ name: 'HASH', column: 'password_hash' }, { name: 'ID', column: 'id' }] }) }), ['ID']);
  assert.deepEqual(comparableNamesOf({ sequence: 2, action_type: 'click', value: 'x' }), []);
  assert.deepEqual(comparableNamesOf({ sequence: 2, action_type: 'api-call', value: '{broken' }), []);
  assert.deepEqual([credentialName('token_type'), credentialName('passwordHint'), credentialName('cardNumber'), credentialName('total')], [false, false, true, false]);
  assert.deepEqual(comparableInTest([api(6, [{ name: 'TOTAL_AFTER', path: '$.total' }]), api(2, [{ name: 'TOTAL_BEFORE', path: '$.total' }]), api(8, [{ name: 'TOTAL_AFTER', path: '$.n' }])]),
    [{ name: 'TOTAL_BEFORE', sequence: 2 }, { name: 'TOTAL_AFTER', sequence: 6 }]);
});

test('"Compare it with another value": the step it makes reads and judges as the engine does', () => {
  const spec = compareSpecOf('TOTAL_AFTER', 'equals', [name('TOTAL_BEFORE'), num('1', '-')]);
  assert.equal(stepSentence({ action_type: 'assert-compare', value: JSON.stringify(spec) }), 'Check TOTAL_AFTER is TOTAL_BEFORE − 1');
  assert.equal(compareSentence(spec), 'TOTAL_AFTER is TOTAL_BEFORE − 1');
  assert.ok(!JSON.stringify(spec).includes('{{TOTAL_BEFORE}} - 1'), 'each value is its own row, never a typed sum');
  // What the engine makes of it, with the run's remembered values filled in.
  const filled = parseCompareSpec(JSON.stringify(spec).replace('{{TOTAL_AFTER}}', '41').replace('{{TOTAL_BEFORE}}', '42'));
  assert.equal(judgeCompare(filled, [{}, {}, {}]).passed, true);
  assert.equal(judgeCompare(parseCompareSpec(JSON.stringify(spec).replace('{{TOTAL_AFTER}}', '42').replace('{{TOTAL_BEFORE}}', '42')), [{}, {}, {}]).passed, false);
  // The ways offered are the engine's for numbers, in the editor's words.
  assert.deepEqual(COMPARE_IT_OPS.map(o => o.op), COMPARE_OPS.number);
  assert.equal(labelOfName('TOTAL_AFTER'), 'total after');
});

test('where the comparison goes: after the last step that remembers a name it uses, and never before it', () => {
  const remembered = [{ name: 'TOTAL_BEFORE', sequence: 3 }, { name: 'TOTAL_AFTER', sequence: 6 }];
  // Opened on the first of the two (TOTAL_BEFORE), compared with the later one: it goes after step 6.
  assert.equal(placeAfter(namesUsed('TOTAL_BEFORE', [name('TOTAL_AFTER'), num('1')]), remembered), 6);
  assert.equal(placeAfter(namesUsed('TOTAL_AFTER', [name('TOTAL_BEFORE')]), remembered), 6);
  assert.equal(placeAfter(['BASE_URL'], remembered), null);
  assert.equal(placeProblem(4, ['TOTAL_AFTER', 'TOTAL_BEFORE'], remembered), 'This check uses TOTAL_AFTER, which step 6 remembers. Put it after step 6.');
  assert.equal(placeProblem(null, ['TOTAL_BEFORE'], remembered), 'This check uses TOTAL_BEFORE, which step 3 remembers. Put it after step 3.');
  assert.equal(placeProblem(6, ['TOTAL_AFTER', 'TOTAL_BEFORE'], remembered), null);
  assert.equal(placeProblem(9, ['TOTAL_AFTER'], remembered), null);
});

test('what it should be: names and numbers, nothing typed as {{NAME}}', () => {
  assert.equal(termsProblem([], true), 'Say what it should be: a remembered value, or a number.');
  assert.equal(termsProblem([num(' ')], true), 'A number is missing.');
  assert.match(String(termsProblem([num('one')], true)), /is not a number/);
  assert.equal(termsProblem([name('A'), num('1,5', '-')], true), null);
  assert.equal(termsProblem([{ kind: 'text', value: 'pro', sign: '+' }], false), null);
  assert.equal(termsProblem([name('A'), name('B')], false), 'A text is compared with one value.');
});

test('"Only if… a remembered value": the block it makes, read back the same, in the words of every value check', () => {
  for (const c of VALUE_CONDITION_CHOICES) assert.equal(c.label, COMPARE_CHOICES.find(x => x.op === c.op)?.label, c.op);
  const status = valueConditionOf('STATUS', 'equals', [{ kind: 'text', value: '201', sign: '+' }]);
  assert.deepEqual(status, { kind: 'if', when: 'value', left: '{{STATUS}}', op: 'equals', value: '201' });
  assert.equal(stepSentence({ action_type: 'block-start', value: JSON.stringify(status) }), 'Only if STATUS is “201”');
  assert.equal(stepSentence({ action_type: 'condition', value: JSON.stringify(status) }), 'Look whether STATUS is “201”');
  // A run's condition whose value was filled in before it ran still says the name.
  assert.equal(stepSentence({ action_type: 'condition', value: JSON.stringify({ key: 'c1', when: 'value', left: 'pro', op: 'equals', value: 'pro', name: 'PLAN', kind: 'if' }) }), 'Look whether PLAN is “pro”');
  const sum = valueConditionOf('TOTAL', 'gt', [name('SHOWN'), num('1')]);
  assert.equal(sum.value, '{{SHOWN}} + 1');
  assert.deepEqual(termsOf(sum.value, true), [name('SHOWN'), num('1')]);
  assert.equal(expressionOf(termsOf('{{A}} - 2 + {{B}}', true)), '{{A}} - 2 + {{B}}');
  assert.deepEqual(termsOf('{{OTHER}}', false), [name('OTHER')]);
  assert.deepEqual(termsOf('a - b', false), [{ kind: 'text', value: 'a - b', sign: '+' }], 'a text is not cut at its signs');
  assert.equal(stepSentence({ action_type: 'block-start', value: JSON.stringify(sum) }), 'Only if TOTAL is more than SHOWN + 1');
  assert.deepEqual(valueConditionOf('COUPON', 'notEmpty', []), { kind: 'if', when: 'value', left: '{{COUPON}}', op: 'notEmpty' });
  assert.equal(valueConditionProblem({ kind: 'if', when: 'value', op: 'equals', value: '1' }), 'Choose the value to look at.');
  assert.equal(valueConditionProblem({ kind: 'if', when: 'value', left: '{{STATUS}}', op: 'equals', value: ' ' }), 'Say what it should be.');
  assert.equal(valueConditionProblem({ kind: 'if', when: 'value', left: '{{STATUS}}', op: 'gt', value: 'many' }), '“many” is not a number. Write it in figures, such as 201.');
  assert.equal(valueConditionProblem(status), null);
  assert.equal(valueConditionProblem({ kind: 'if', when: 'value', left: '{{COUPON}}', op: 'empty' }), null);
  assert.deepEqual(conditionNames(['STATUS', 'TOTAL'], ['PLAN', 'STATUS', 'bad name']), ['STATUS', 'TOTAL', 'PLAN']);
});

test('a comparison says its limit of 12 values before it is saved (the engine refuses a 13th at run time)', async () => {
  const { tooManyValues, COMPARE_MAX_VALUES } = await import('./valueTerms.ts');
  const engine = await import('../../../runner/src/engine/compareCheck.js');
  assert.equal(COMPARE_MAX_VALUES, engine.COMPARE_MAX_VALUES);
  assert.equal(tooManyValues(11), null);
  assert.match(String(tooManyValues(12)), /at most 12 values: the one you compare and 11 more/);
});
