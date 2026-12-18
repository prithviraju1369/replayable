// A real browser: a variable in a step's selector decides what is clicked, not the recorded backups.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { findElement } from './selfHealingLocator.js';
import { substituteVariables, unresolvedVariable } from './variables.js';

const PAGE = `<div data-testid="day-picker">${[21, 23, 24].map(d => `<div aria-label="Wed Dec ${d} 2026"><span class="v">${d}</span></div>`).join('')}
  <button aria-label="O'Brien &quot;Pat&quot;">Open</button><iframe title="Pay 21" srcdoc="<p>in</p>"></iframe></div>`;
const step = (first) => ({
  action_type: 'click', locator_value_1: first,
  locator_value_2: "//div[@aria-label='Wed Dec 23 2026']//span[normalize-space(.)='23']", locator_value_3: "//div[@aria-label='Wed Dec 23 2026']//span",
  locator_value_4: '[aria-label="Wed Dec 23 2026"] .v', locator_value_5: "//div[@data-testid='day-picker']/div[2]/span",
});

test('a variable in a selector is what the step finds', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(PAGE);
    const text = async (s, vars) => { const f = await findElement(page, substituteVariables([s], vars)[0], { timeoutMs: 1500 }); return f.locator.textContent(); };
    const day = "//div[@data-testid='day-picker']//div[@aria-label='{{FORMAT_DATE}}']//span[normalize-space(.)='{{MY_TODAY}}']";
    assert.equal(await text(step(day), { FORMAT_DATE: 'Wed Dec 21 2026', MY_TODAY: '21' }), '21');
    // A day the page does not have: said, never the recorded one clicked instead.
    await assert.rejects(text(step(day), { FORMAT_DATE: 'Wed Dec 30 2026', MY_TODAY: '30' }), /Not found/);
    // Without a variable everything is as it was: the others heal the first.
    assert.equal(await text(step('#gone'), { MY_TODAY: '21' }), '23');
    const who = { WHO: 'O\'Brien "Pat"' };
    assert.equal(await text({ action_type: 'click', locator_value_1: "//button[@aria-label='{{WHO}}']" }, who), 'Open');
    assert.equal(await text({ action_type: 'click', locator_value_1: '[aria-label="{{WHO}}"]' }, who), 'Open');
    assert.equal(unresolvedVariable(step(day), { MY_TODAY: '21' }), 'FORMAT_DATE');
  } finally { await browser.close(); }
});
