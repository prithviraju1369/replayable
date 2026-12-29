// A text compared letter for letter, spaces and line breaks as they are (`exact: true` on a text
// rule, the review of 2026-12-06): what Cypress's have.text and a textContent set against toBe
// compare. Every other text rule drops the spaces at the ends and counts several as one, as it
// always did.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { assertElementHas } from './assertHandlers.js';
import { evaluateElementRule, ruleWords, ruleFailure, factOptionsOf, exactRule, readElementFacts, EXACT_TEXT_OPS } from './elementFacts.js';

const PAGE = `<!doctype html><html lang="en"><head><title>Shop</title></head><body>
<div id="a"> A </div>
<div id="tight">A</div>
<p id="two">Line 1<br>Line 2</p>
<pre id="pre">a  b</pre>
<span id="up" style="text-transform:uppercase">paid</span>
<div id="made"><span>Order</span>
  <b>12</b></div>
<input id="secret" type="password" value="hunter2">
<input id="go" type="submit" value=" Send ">
</body></html>`;

let browser, page;
before(async () => { browser = await chromium.launch(); page = await browser.newPage(); await page.setContent(PAGE); });
after(async () => { await browser?.close(); });

const check = (css, rule) => assertElementHas(page, { action_type: 'assert-element-has', locator_type_1: 'css', locator_value_1: css, value: JSON.stringify({ target: css, rules: [rule], timeoutMs: 300 }) })
  .then(() => 'passed', e => e.message);
const text = (op, value, more = {}) => ({ kind: 'text', op, value, ...more });

test('which rules are compared letter for letter', () => {
  assert.deepEqual(EXACT_TEXT_OPS, ['equals', 'notEquals', 'contains', 'notContains']);
  for (const op of EXACT_TEXT_OPS) assert.equal(exactRule(text(op, 'A', { exact: true })), true, op);
  for (const r of [text('equals', 'A'), text('equals', 'A', { exact: 'true' }), text('matches', '^A$', { exact: true }), text('numEquals', '1', { exact: true }), text('empty', undefined, { exact: true }), { kind: 'value', op: 'equals', value: 'A', exact: true }, null]) assert.equal(exactRule(r), false, JSON.stringify(r));
  assert.deepEqual(factOptionsOf([text('equals', 'A')]), { countSelectors: [], styleNames: [], shownText: true }, 'a check without the word asks only whether the text is shown');
  assert.equal(factOptionsOf([text('equals', 'A', { exact: true })]).exact, true);
});

test('the text a person sees, with its spaces and line breaks as they are', async () => {
  // As it always was: the ends dropped, several counted as one.
  assert.equal(await check('#a', text('equals', 'A', { of: 'content' })), 'passed');
  assert.equal(await check('#pre', text('equals', 'a b')), 'passed');
  assert.equal(await check('#two', text('equals', 'Line 1 Line 2')), 'passed');
  // Letter for letter.
  assert.equal(await check('#pre', text('equals', 'a  b', { exact: true })), 'passed');
  assert.equal(await check('#pre', text('equals', 'a b', { exact: true })), '#pre: text should be “a b”, spaces and line breaks exactly (it reads “a  b”)');
  assert.equal(await check('#two', text('equals', 'Line 1\nLine 2', { exact: true })), 'passed');
  assert.equal(await check('#two', text('equals', 'Line 1\r\nLine 2', { exact: true })), 'passed', 'a line break typed on Windows is a line break');
  assert.equal(await check('#two', text('equals', 'Line 1 Line 2', { exact: true })), '#two: text should be “Line 1 Line 2”, spaces and line breaks exactly (it reads “Line 1↵Line 2”)');
  assert.equal(await check('#two', text('contains', '1\nLine', { exact: true })), 'passed');
  assert.equal(await check('#two', text('contains', '1\nline', { exact: true })), 'passed', 'capitals aside, as "contains" always was');
  assert.equal(await check('#two', text('contains', '1\nline', { exact: true, matchCase: true })), '#two: text should contain “1↵line”, spaces and line breaks exactly (it reads “Line 1↵Line 2”)');
  assert.equal(await check('#two', text('notContains', '1 Line', { exact: true })), 'passed');
  assert.equal(await check('#two', text('notEquals', 'Line 1 Line 2', { exact: true })), 'passed');
  assert.equal(await check('#two', text('notEquals', 'Line 1\nLine 2', { exact: true })), '#two: text should not be “Line 1↵Line 2”, spaces and line breaks exactly (it reads “Line 1↵Line 2”)');
  // What a person sees: capitals a style makes are capitals, and the page's own spaces around a word are none.
  assert.equal(await check('#up', text('equals', 'PAID', { exact: true })), 'passed');
  assert.equal(await check('#a', text('equals', 'A', { exact: true })), 'passed', 'the browser shows no space around it');
});

test('the text the page holds, letter for letter (have.text, textContent with toBe)', async () => {
  assert.equal(await check('#tight', text('equals', 'A', { exact: true, of: 'content' })), 'passed');
  assert.equal(await check('#a', text('equals', ' A ', { exact: true, of: 'content' })), 'passed');
  assert.equal(await check('#a', text('equals', 'A', { exact: true, of: 'content' })), '#a: text should be “A”, spaces and line breaks exactly (it reads “ A ”)');
  assert.equal(await check('#up', text('equals', 'paid', { exact: true, of: 'content' })), 'passed', 'before a style makes capitals of it');
  assert.equal(await check('#made', text('equals', 'Order\n  12', { exact: true, of: 'content' })), 'passed');
  assert.equal(await check('#made', text('equals', 'Order 12', { exact: true, of: 'content' })), '#made: text should be “Order 12”, spaces and line breaks exactly (it reads “Order↵  12”)');
  assert.equal(await check('#made', text('equals', 'Order 12', { of: 'content' })), 'passed', 'without the word it passes as it always did');
  assert.equal(await check('#go', text('equals', ' Send ', { exact: true, of: 'content' })), 'passed', 'a button\'s words are its value');
  // A password field is never read.
  const facts = await page.locator('#secret').evaluate(readElementFacts, { exact: true });
  assert.deepEqual([facts.exactText, facts.exactContent], ['', '']);
  assert.equal('exactText' in await page.locator('#a').evaluate(readElementFacts, {}), false);
});

test('the words of the rule, and an engine that did not read the spaces', () => {
  assert.equal(ruleWords(text('equals', ' A ', { exact: true })), 'says “ A ”, spaces and line breaks exactly');
  assert.equal(ruleWords(text('contains', 'a\tb', { exact: true })), 'contains “a⇥b”, spaces and line breaks exactly');
  assert.equal(ruleWords(text('notEquals', 'A', { exact: true })), 'is not “A”, spaces and line breaks exactly');
  assert.equal(ruleWords(text('notContains', 'A', { exact: true })), 'does not contain “A”, spaces and line breaks exactly');
  assert.equal(ruleWords(text('equals', 'A')), 'says “A”');
  assert.equal(ruleFailure(text('equals', 'A'), 'it reads “B”'), 'text should be “A” (it reads “B”)');
  assert.deepEqual(evaluateElementRule(text('equals', 'A', { exact: true }), { text: 'A', content: 'A' }), { passed: false, actual: 'its spaces and line breaks could not be read' }, 'never passed on the text with its spaces dropped');
  assert.deepEqual(evaluateElementRule(text('equals', '', { exact: true }), { exactText: '' }), { passed: true, actual: 'it shows no text' });
});
