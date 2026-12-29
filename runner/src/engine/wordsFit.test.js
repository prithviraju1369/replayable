import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { findElement } from './selfHealingLocator.js';
import { assertElementHas, assertElementVisible } from './assertHandlers.js';
import { wordsOf, wordsInSelector, selectorSays, locatorsOf } from './wordsFit.js';
import { CASES, CLICKED, SHADOW } from './wordsFit.cases.js';

const stepOf = ({ step, locators }) => ({ ...step, ...Object.fromEntries(locators.map((l, i) => [`locator_value_${i + 1}`, l])) });
const named = (start) => CASES.find(c => c.name.startsWith(start));
const look = (page, action, extra = {}) => findElement(page, action, { timeoutMs: 700, healGraceMs: 100, words: wordsOf(action, locatorsOf(action)), ...extra });

test('the words a selector names, and how much it says', () => {
  assert.equal(wordsInSelector("//tr[.//*[normalize-space(.)='Item A']]//button[normalize-space(.)='Remove']"), 'Remove');
  assert.equal(wordsInSelector("//tr[.//*[normalize-space(.)='Item A']]//button"), null);
  assert.equal(wordsInSelector('my-cart >> text="Remove"'), 'Remove');
  const says = { '#pay': 'name', '[data-testid="x"]': 'name', "//div[@id='a']//input": 'name', 'button.primary': 'look', "//button[@type='submit']": 'look', "//button[@data-testid='k']/span[1]": 'place', '/html/body/div/a': 'place', '.a:nth-child(2) .b': 'place', "(//a[@href='/x'])[3]": 'place', "//a[normalize-space(.)='Room [2]']": 'name' };
  for (const [s, want] of Object.entries(says)) assert.equal(selectorSays(s), want, s);
});

test('"use only selector 1": its words are not made looser, and what it finds is not judged by the recorded ones', () => {
  const rooms = stepOf(named('travel: another layout'));
  assert.ok(wordsOf(rooms, locatorsOf(rooms)));
  assert.equal(wordsOf({ ...rooms, first_selector_only: true }, locatorsOf(rooms)), null);
});

test('a check takes the thing it was recorded on, in a real browser', async (t) => {
  let browser;
  try { browser = await chromium.launch({ headless: true }); } catch (err) { t.skip(`no browser: ${err.message}`); return; }
  try {
    await Promise.all(CASES.map(async (c) => {
      const page = await browser.newPage();
      await page.setContent(c.html);
      const action = stepOf(c);
      if (c.found) {
        const got = await look(page, action);
        assert.equal(await got.handle.evaluate(el => el.id), c.found, c.name);
        assert.equal(await got.locator.evaluate(el => el.id), c.found, `${c.name} (locator)`);
      } else {
        await assert.rejects(look(page, action), (err) => { assert.match(err.message, /^Not found on the page after .*nothing there reads “/, c.name); assert.ok(c.missing === null ? !err.message.includes('The closest') : err.message.includes(`The closest reads “${c.missing}”`), `${c.name}: ${err.message}`); assert.equal(err.locatorLog.used, null); return true; });
      }
      await page.close();
    }));
    const page = await browser.newPage();
    await page.setContent(`<${SHADOW.host}></${SHADOW.host}>`);
    await page.evaluate(({ host, inside }) => { document.querySelector(host).attachShadow({ mode: 'open' }).innerHTML = inside; }, SHADOW);
    assert.equal(await (await look(page, stepOf(SHADOW))).handle.evaluate(el => el.id), SHADOW.found, 'web component');
  } finally { await browser.close(); }
});

test('a click does not take another button that stands where the recorded one stood', async (t) => {
  let browser;
  try { browser = await chromium.launch({ headless: true }); } catch (err) { t.skip(`no browser: ${err.message}`); return; }
  try {
    await Promise.all(CLICKED.map(async (c) => {
      const page = await browser.newPage();
      await page.setContent(c.html.replace(/<svg>/, '<svg width="10" height="10">'));
      const got = findElement(page, stepOf(c), { timeoutMs: 700, healGraceMs: 100 });
      if (c.found) assert.equal(await (await got).handle.evaluate(el => el.id), c.found, c.name);
      else await assert.rejects(got, (err) => { assert.ok(err.message.includes(`nothing there reads “Sign in”. The closest reads “${c.missing}”.`), `${c.name}: ${err.message}`); return true; });
      if (!c.found) assert.ok(await findElement(page, { ...stepOf(c), first_selector_only: true, locator_value_1: c.locators.at(-1) }, { timeoutMs: 700, healGraceMs: 100 }).then(() => true, () => c.missing === 'Sign out'), `${c.name}: a person who ties the step to one selector gets it`);
      await page.close();
    }));
  } finally { await browser.close(); }
});

test('the whole check: right words arriving late, and the wrong button for good', async (t) => {
  let browser;
  try { browser = await chromium.launch({ headless: true }); } catch (err) { t.skip(`no browser: ${err.message}`); return; }
  try {
    const rooms = named('travel: another layout');
    const late = await browser.newPage(), never = await browser.newPage();
    await late.setContent(rooms.html);
    await late.evaluate(() => setTimeout(() => { document.querySelector('span').textContent = 'View All 5 Rooms'; }, 4500));
    await never.setContent(named('shop: "is shown"').html);
    const [ok] = await Promise.all([
      assertElementHas(late, stepOf(rooms)),
      assert.rejects(assertElementVisible(never, stepOf(named('shop: "is shown"'))), /nothing there reads “Add to cart”\. The closest reads “Notify me”\./),
    ]);
    assert.ok(ok.visualComparison.results.every(r => r.passed));
    assert.match(ok.selectorUsed, /contains\(normalize-space\(\.\), 'View All'\)/);
  } finally { await browser.close(); }
});
