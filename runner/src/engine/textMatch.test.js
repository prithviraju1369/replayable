import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { findVisibleTextInPage } from './textMatch.js';

test('text in a closed section is not shown until it is opened; text far below the window is', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<details><summary>Delivery</summary><p>Free <b>returns</b></p>Within 30 days</details><div style="margin-top:4000px;content-visibility:auto"><p>Far below</p></div>');
    const says = (t) => page.evaluate(findVisibleTextInPage, t);
    assert.deepEqual([await says('Free returns'), await says('returns'), await says('Within 30 days'), await says('Delivery'), await says('Far below')], [false, false, false, true, true]);
    await page.click('summary');
    assert.deepEqual([await says('Free returns'), await says('returns'), await says('Within 30 days')], [true, true, true]);
  } finally { await browser.close(); }
});
