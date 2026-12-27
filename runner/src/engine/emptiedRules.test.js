// A variable that is empty in a run: "contains {{WORD}}" must not pass because every text contains
// nothing. What a person left empty stays what it was (review of 2026-12-28, E4, E7, E8, E10).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { substituteVariables } from './variables.js';
import { evaluateElementRules, parseElementSpec, elementFailureMessage } from './elementFacts.js';
import { evaluateListRule, evaluateListRules, listFailureMessage } from './listCheck.js';
import { parseCompareSpec, judgeCompare, compareFailureMessage } from './compareCheck.js';
import { parseConditionSpec, judgeValueCondition } from './conditions.js';
import { parseDownloadSpec } from './downloadCheck.js';
import { parseDbSpec, evaluateDbRule } from './dbQuery.js';
import { evaluateEmailRule } from './emailCheck.js';
import { parsePageSpec, compareValue, parseNumber, evalNumberExpression, expectedNumber } from './valueCompare.js';

const EMPTY = { WORD: '', SPACES: '  ', FULL: 'Paid' };
const step = (type, value) => ({ action_type: type, value: typeof value === 'string' ? value : JSON.stringify(value) });
const filled = (type, value, vars = EMPTY) => substituteVariables([step(type, value)], vars)[0];
const spec = (type, value, vars) => JSON.parse(filled(type, value, vars).value);
const SAYS = /the variable WORD is empty in this run, so there is nothing to (compare with|look for): give it a value/;

test('the mark: only where a variable came out blank, also in two fills, and never on what was left empty', () => {
  const [a, b, c, d] = spec('assert-element-has', { rules: [{ kind: 'text', op: 'contains', value: '{{WORD}}' }, { kind: 'text', op: 'contains', value: '' }, { kind: 'text', op: 'contains', value: '{{FULL}}' }, { kind: 'class', name: '{{SPACES}}' }] }).rules;
  assert.deepEqual([a.emptied, b.emptied, c.emptied, d.emptied], [{ value: 'WORD' }, undefined, undefined, { name: 'SPACES' }]);
  const once = filled('assert-element-has', { rules: [{ kind: 'text', op: 'contains', value: '{{WORD}}{{LATER}}' }] });
  assert.equal(JSON.parse(once.value).rules[0].emptied, undefined);
  assert.deepEqual(JSON.parse(substituteVariables([once], { LATER: '' })[0].value).rules[0].emptied, { value: 'LATER' });
  assert.deepEqual(filled('assert-element-visible', '{{WORD}}').emptied, { value: 'WORD' });
  assert.equal(filled('assert-element-visible', '').emptied, undefined);
  assert.equal(filled('fill', '{{WORD}}').emptied, undefined, 'typing nothing is typing nothing');
});

const facts = { classes: ['card'], attributes: { href: '/cart' }, text: 'Free delivery', value: '', valueKind: 'field', size: { width: 100 }, counts: { li: 0 }, visible: true };
const judge = (rule, vars) => evaluateElementRules(parseElementSpec(filled('assert-element-has', { rules: [rule] }, vars).value).rules, facts)[0];
test('an element: contains, class, attribute, pattern and number fail and say which variable; "is" and "is not" stay', () => {
  for (const rule of [{ kind: 'text', op: 'contains', value: '{{WORD}}' }, { kind: 'text', op: 'notContains', value: '{{WORD}}' }, { kind: 'text', op: 'matches', value: '{{WORD}}' }, { kind: 'text', op: 'gt', value: '{{WORD}}' },
    { kind: 'attribute', name: 'href', op: 'contains', value: '{{WORD}}' }, { kind: 'attribute', name: '{{WORD}}', op: 'notExists' }, { kind: 'class', name: '{{WORD}}' }, { kind: 'class', name: '{{WORD}}', present: false },
    { kind: 'size', name: 'width', op: 'gt', value: '{{WORD}}' }, { kind: 'count', selector: 'li', op: 'equals', value: '{{WORD}}' }]) {
    const r = judge(rule);
    assert.equal(r.passed, false, JSON.stringify(rule));
    assert.match(r.actual, SAYS, JSON.stringify(rule));
    assert.equal(r.rule.emptied, undefined, 'what the run keeps carries no mark');
  }
  assert.equal(judge({ kind: 'value', op: 'equals', value: '{{WORD}}' }).passed, true, 'an empty field is empty');
  assert.equal(judge({ kind: 'text', op: 'equals', value: '{{WORD}}' }).passed, false);
  assert.equal(judge({ kind: 'text', op: 'notEquals', value: '{{WORD}}' }).passed, true);
  assert.equal(judge({ kind: 'text', op: 'contains', value: '' }).passed, true, 'left empty by the person: as before');
  assert.equal(judge({ kind: 'text', op: 'contains', value: '{{FULL}}' }).passed, false);
  assert.equal(elementFailureMessage('Card', [judge({ kind: 'text', op: 'contains', value: '{{WORD}}' })]), 'Card: text should contain “” (the variable WORD is empty in this run, so there is nothing to compare with: give it a value)');
});

const items = (...texts) => texts.map(text => ({ text, where: [text] }));
const list = (rule, texts, vars) => { const s = spec('assert-list', { items: { selector: 'li' }, rules: [rule] }, vars); return evaluateListRules(s, items(...texts))[0]; };
test('a list: an empty variable fails every kind of rule, "no item" too; an empty list still has none', () => {
  for (const rule of [{ kind: 'every', op: 'contains', value: '{{WORD}}' }, { kind: 'some', op: 'contains', value: '{{WORD}}' }, { kind: 'none', op: 'gt', value: '{{WORD}}' }, { kind: 'count', op: 'gte', value: '{{WORD}}' }, { kind: 'sum', value: '{{WORD}}' },
    { kind: 'row', where: { selector: 'td', op: 'contains', value: '{{WORD}}' }, op: 'equals', value: 'a' }]) {
    const r = list(rule, ['1', '2']);
    assert.equal(r.passed, false, JSON.stringify(rule));
    assert.match(r.actual, SAYS, JSON.stringify(rule));
    assert.equal(r.rule.emptied || r.rule.where?.emptied, undefined);
  }
  assert.equal(list({ kind: 'none', op: 'contains', value: '{{WORD}}' }, []).passed, true);
  assert.equal(list({ kind: 'every', op: 'contains', value: '' }, ['1', '2']).passed, true);
});

test('"no item …" does not pass when nothing could be compared', () => {
  const none = (op, value, ...texts) => evaluateListRule({ kind: 'none', op, value }, items(...texts), {});
  assert.deepEqual(none('gt', 'abc', '1', '2'), { passed: false, actual: '“abc” does not read as a number' });
  assert.match(none('matches', '(', 'a').actual, /the pattern “\(” is not valid/);
  assert.deepEqual(none('gt', '5', 'Free', 'Sold out'), { passed: false, actual: '“Free” does not read as a number' });
  assert.deepEqual(none('gt', '5', '1', 'Sold out'), { passed: true, actual: 'none of the 2 does (1 could not be compared: “Sold out” does not read as a number)' });
  assert.deepEqual(none('gt', '5', '1', '2'), { passed: true, actual: 'none of the 2 does' });
  assert.equal(none('gt', '5', '1', '9').passed, false);
  assert.equal(none('gt', 'abc').passed, true, 'an empty list has none');
  assert.equal(none('contains', 'x', 'a').passed, true);
});

test('"adding up to" and "exactly … items" read a sum; what is no number is said, never NaN', () => {
  assert.equal(evaluateListRule({ kind: 'sum', value: '12.00 + 3.36' }, items('$10.00', '$5.36'), {}).passed, true);
  assert.equal(evaluateListRule({ kind: 'sum', value: '12.00 + 3.36' }, items('$12.00'), {}).passed, false);
  assert.equal(evaluateListRule({ kind: 'sum', value: '15.36' }, items('$10.00', '$5.36'), {}).passed, true);
  assert.equal(evaluateListRule({ kind: 'count', value: '2 + 1' }, items('a', 'b', 'c'), {}).passed, true);
  assert.equal(evaluateListRule({ kind: 'count', op: 'gte', value: '2 + 2' }, items('a', 'b', 'c'), {}).passed, false);
  const wrong = [{ kind: 'count', op: 'equals', value: 'Free' }].map(rule => ({ rule, ...evaluateListRule(rule, items('a'), {}) }));
  assert.equal(listFailureMessage('Rows', wrong, {}), 'Rows: there should be “Free” items, but “Free” does not read as a number');
  assert.equal(evaluateElementRules([{ kind: 'count', selector: 'li', op: 'equals', value: '2 - 2' }], facts)[0].passed, true);
  assert.deepEqual([expectedNumber('3'), expectedNumber(0), expectedNumber('2 + 1'), expectedNumber(''), expectedNumber(null), expectedNumber('Free')], [3, 0, 3, null, null, null]);
});

test('two values: "contains" with nothing on the right', () => {
  const run = (right, reads, vars) => { const s = parseCompareSpec(filled('assert-compare', { left: { kind: 'element', label: 'Title', locators: ['h1'] }, op: 'contains', right: [right], as: 'text' }, vars).value); const j = judgeCompare(s, reads); return { ...j, message: compareFailureMessage(s, j) }; };
  assert.match(run({ kind: 'value', value: '{{WORD}}' }, [{ text: 'Home' }]).message, SAYS);
  assert.match(run({ kind: 'element', label: 'Name', locators: ['#n'] }, [{ text: 'Home' }, { text: '' }]).reason, /Name shows no text, so there is nothing to compare with/);
  assert.equal(run({ kind: 'value', value: '' }, [{ text: 'Home' }]).passed, true);
  assert.equal(run({ kind: 'value', value: '{{FULL}}' }, [{ text: 'Paid today' }]).passed, true);
});

test('a block\'s question, a download, a database, an email and the page', () => {
  const tools = { compareValue, parseNumber, evalNumberExpression };
  const q = (op, value) => parseConditionSpec(filled('condition', { key: 'c1', when: 'value', left: 'x', name: 'STATUS', op, value }).value);
  assert.throws(() => judgeValueCondition(q('contains', '{{WORD}}'), tools), /What STATUS is compared with is empty in this run \(the variable WORD\), so the steps of the block are not run/);
  assert.equal(judgeValueCondition(q('equals', '{{WORD}}'), tools), false);
  assert.equal(judgeValueCondition(q('contains', ''), tools), true);
  assert.throws(() => parseDownloadSpec(filled('download', { rules: [{ kind: 'name', op: 'contains', value: '{{WORD}}' }] }).value), SAYS);
  assert.throws(() => parseDbSpec(filled('db-query', { connection: 'x', query: 'select 1', checks: [{ kind: 'rows', op: 'equals', value: '{{WORD}}' }] }).value), SAYS);
  const cell = spec('db-query', { checks: [{ kind: 'cell', column: 'a', op: 'contains', value: '{{WORD}}' }] }).checks[0];
  assert.match(evaluateDbRule(cell, { columns: ['a'], rows: [['x']], rowCount: 1 }).actual, SAYS);
  assert.match(evaluateEmailRule(spec('email', { checks: [{ kind: 'subject', op: 'contains', value: '{{WORD}}' }] }).checks[0], { subject: 'Hi' }).actual, SAYS);
  assert.throws(() => parsePageSpec(filled('assert-page', { what: 'title', op: 'contains', value: '{{WORD}}' }).value), SAYS);
  assert.throws(() => parsePageSpec(filled('assert-page', { what: 'tag', tag: 'meta', which: '{{WORD}}', op: 'present' }).value), SAYS);
});

test('what a step sends is never marked: a request\'s body goes out as it was written', () => {
  const s = spec('api-call', { url: '/x', body: [{ op: 'add', path: '/a', value: '{{WORD}}' }], checks: [{ field: 'status', op: 'lt', value: '{{WORD}}' }] });
  assert.deepEqual(s.body, [{ op: 'add', path: '/a', value: '' }]);
  assert.deepEqual(s.checks[0].emptied, { value: 'WORD' });
});
