// A check of the text an element shows, when the element is hidden.
// A real browser gives the whole innerText of what is display: none, so such a check passed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { assertElementHas } from './assertHandlers.js';
import { evaluateElementRule, factOptionsOf, sureCopy, HIDDEN_TEXT } from './elementFacts.js';

let browser, page;
before(async () => { browser = await chromium.launch(); page = await browser.newPage(); });
after(() => browser.close());
const says = (value = 'Paid', more = {}) => ({ kind: 'text', op: 'equals', value, ...more });
const check = (locators, rules = [says()], over = {}, timeoutMs = 500) => assertElementHas(page, { action_type: 'assert-element-has', ...Object.fromEntries([].concat(locators).map((l, i) => [`locator_value_${i + 1}`, l])), value: JSON.stringify({ target: '“Status”', rules: [].concat(rules), timeoutMs }), ...over });
const HIDDEN = /^Error: “Status”: text should be “Paid” \(it is hidden, so its text cannot be seen\)$/;
const show = (html) => page.setContent(`<!doctype html><body>${html}</body>`);

test('hidden text fails and says so: switched off itself, by something around it, or in a slot that is not shown', async () => {
  await show('<p id="a" style="display:none">Paid</p><div hidden><p id="b">Paid</p></div><div id="host"><i id="c" slot="x">Paid</i></div>');
  await page.evaluate(() => { document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<div style="display:none"><slot name="x"></slot></div>'; });
  for (const id of ['#a', '#b', '#c']) await assert.rejects(check(id), (e) => HIDDEN.test(String(e)) && e.details.results[0].actual === HIDDEN_TEXT, id);
});
test('every way of comparing: what must be there fails, what must not be there holds', async () => {
  await show('<p id="a" hidden>Paid 12</p>');
  for (const rule of [{ op: 'contains', value: 'Paid' }, { op: 'matches', value: 'Paid \\d+' }, { op: 'notEmpty' }, { op: 'gt', value: '3' }, { op: 'equals', value: 'Paid 12', exact: true }]) await assert.rejects(check('#a', { kind: 'text', ...rule }, {}, 50), /it is hidden, so its text cannot be seen/, rule.op);
  for (const rule of [{ op: 'notContains', value: 'Paid' }, { op: 'notEquals', value: 'Paid 12' }, { op: 'empty' }]) await check('#a', { kind: 'text', ...rule });
});
test('text a person can see still passes, whatever its box is', async () => {
  await show(`<p id="plain">Paid</p><div id="contents" style="display:contents">Paid</div><div id="flat" style="height:0"><span style="position:absolute">Paid</span></div>
    <select><option id="option">Paid</option></select><svg width="60" height="20"><text id="svg" y="12">Paid</text></svg><div id="far" style="margin-top:4000px">Paid</div><div id="host"></div>`);
  await page.evaluate(() => { document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<b id="deep">Paid</b>'; });
  for (const id of ['#plain', '#contents', '#flat', '#option', '#svg', '#far', '#deep']) await check(id);
});
test('it is waited for, like every other rule', async () => {
  await show('<p id="a" hidden>Paid</p>');
  await page.evaluate(() => setTimeout(() => { document.getElementById('a').hidden = false; }, 300));
  await check('#a', [says()], {}, 3000);
});
test('a hidden copy stands before the one that is shown: the shown one is judged', async () => {
  await show('<nav hidden><b class="s">Paid</b></nav><main><b class="s">Paid</b></main>');
  const r = await check(['.s', '//b[@class="s"]']);
  assert.equal(r.visualComparison.results[0].actual, 'it reads “Paid”');
  await show('<nav hidden><b class="s">Paid</b></nav><main><b class="s">Open</b></main>');
  await assert.rejects(check(['.s', '//b[@class="s"]']), /text should be “Paid” \(it reads “Open”\)/);
  // It comes a moment later.
  await show('<nav hidden><b class="s">Paid</b></nav><main></main>');
  await page.evaluate(() => setTimeout(() => { document.querySelector('main').innerHTML = '<b class="s">Paid</b>'; }, 300));
  await check(['.s', '//b[@class="s"]'], [says()], {}, 3000);
});
test('what only looks like it is not taken for the copy', async () => {
  await show('<p id="status" class="line" hidden>Paid</p><p class="line">Paid</p>');
  await assert.rejects(check(['#status', '//p[@id="status"]', '.line']), HIDDEN);
  assert.equal(sureCopy({ strong: true, agree: 2, valid: 3 }, null), true);
  assert.equal(sureCopy({ strong: false, agree: 1, valid: 3 }, null), false);
  assert.equal(sureCopy({ strong: true, agree: 1, valid: 3 }, { attempts: [{ outcome: 'used' }, { outcome: 'agree' }] }), false);
  assert.equal(sureCopy({ strong: true, agree: 1, valid: 3 }, { attempts: [{ outcome: 'used' }, { outcome: 'not-found' }] }), true);
});
test('left as they were: the text it holds, a check that says it is hidden, and a check that came from code', async () => {
  await show('<p id="a" hidden>Paid</p>');
  await check('#a', says('Paid', { of: 'content' }));
  await check('#a', [{ kind: 'state', name: 'hidden' }, says()]);
  await check('#a', [{ kind: 'state', name: 'present' }, says()]);
  await check([], [says()], { code: { always: true, locator: { css: '#a' }, within: 500 } });
  await check('#a', [says()], { code: { locator: { css: '#a' } } });
  assert.equal(factOptionsOf([{ kind: 'class', name: 'x', present: true }]).shownText, undefined, 'only read where a text is asked for');
  assert.deepEqual(evaluateElementRule(says(), { text: 'Paid' }), { passed: true, actual: 'it reads “Paid”' });
});
test('set against the text of another element', async () => {
  await show('<p id="a" hidden>Paid</p><p id="b">Paid</p>');
  await assert.rejects(check('#a', { kind: 'text', op: 'equals', against: 'element', other: { target: '“Other”', locatorValues: ['#b'] } }), /it is hidden, so its text cannot be seen, “Other” reads “Paid”/);
});
