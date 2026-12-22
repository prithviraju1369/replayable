// Is a text or an element on the page at all, shown or hidden, or not: in a real browser.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { assertElementHas, assertPage } from './assertHandlers.js';

let browser, page;
before(async () => { browser = await chromium.launch(); page = await browser.newPage(); });
after(() => browser.close());
const text = (op, value) => assertPage(page, { action_type: 'assert-page', value: JSON.stringify({ what: 'text', op, value }) }, { timeoutMs: 700 });
const thing = (name, locator, extra = []) => assertElementHas(page, { action_type: 'assert-element-has', locator_value_1: locator, value: JSON.stringify({ target: '“Settings”', rules: [{ kind: 'state', name }, ...extra], timeoutMs: 900 }) });
const HIDDEN = '<div id="menu" style="display:none"><b>Set</b>tings</div>';

test('a text: hidden is there, a script or a title is not the page', async () => {
  await page.setContent(`<title>Settings</title><script type="application/json">{"a":"Settings"}</script><p>Welcome</p>${HIDDEN}`);
  await text('present', 'settings');
  await assert.rejects(text('absent', 'Settings'), /^Error: “Settings” should not be on the page at all \(it is there, but hidden\)$/);
  await page.evaluate(() => { document.getElementById('menu').style.display = 'block'; });
  await assert.rejects(text('absent', 'Settings'), /\(it is there, and shown\)/);
  await page.evaluate(() => document.getElementById('menu').remove());
  await text('absent', 'Settings');
  await assert.rejects(text('present', 'Settings'), /should be on the page, shown or hidden \(it is not there\)/);
});
test('a text: words of two blocks are not one, a line break is a space, a shadow root is looked into', async () => {
  await page.setContent('<div>Set</div><div>tings</div><p>Order<br>placed</p><div id="h"></div><script>h.attachShadow({mode:"open"}).innerHTML="<i hidden>Deep words</i>"</script>');
  await text('absent', 'Settings'); await text('present', 'Order placed'); await text('present', 'Deep words');
});
test('an element: present when hidden, absent only when nothing finds it', async () => {
  await page.setContent(HIDDEN);
  await thing('present', '#menu');
  await assert.rejects(thing('absent', '#menu'), (e) => /should not be on the page at all \(it is there, but hidden\)/.test(e.message) && e.locatorLog.attempts[0].outcome === 'hidden' && e.details.results[0].passed === false);
  await page.evaluate(() => { document.getElementById('menu').style.display = 'block'; });
  await assert.rejects(thing('absent', '#menu'), /it is there, and shown/);
  await page.evaluate(() => setTimeout(() => document.getElementById('menu').remove(), 200));
  const r = await thing('absent', '#menu');
  assert.equal(r.visualComparison.results[0].passed, true);
  await assert.rejects(thing('absent', '//*['), /cannot be read/);
  await assert.rejects(thing('absent', '#menu', [{ kind: 'text', op: 'equals', value: 'x' }]), /cannot check anything else/);
});
test('an element found by the code\'s own locator', async () => {
  await page.setContent(HIDDEN);
  const by = (name) => assertElementHas(page, { action_type: 'assert-element-has', code: { always: true, locator: { css: '#menu' }, within: 900 }, value: JSON.stringify({ rules: [{ kind: 'state', name }] }) });
  await assert.rejects(by('absent'), /it is there, but hidden/);
  await page.evaluate(() => document.getElementById('menu').remove());
  await by('absent');
});
