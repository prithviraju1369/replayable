import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { recordedPosition } from './actionHandlers.js';

// A header wrapper whose centre is the "Trips" link, while the user clicked its empty right
// edge (the real recording): replaying at the centre opens a dialog the user never opened.
const PAGE = `<div id="wrap" style="display:flex;width:600px;height:60px;align-items:center">
  <a href="#help" style="width:100px">Help</a><a href="#trips" id="trips" style="margin-left:150px;width:100px">Trips</a><span style="flex:1"></span></div>
  <button id="btn" style="width:200px;height:40px">Sign in</button>`;

test('a container is clicked where the user clicked it, a control at its centre', async () => {
  const browser = await chromium.launch(); const page = await browser.newPage();
  try {
    await page.setContent(PAGE);
    const wrap = page.locator('#wrap');
    const pos = await recordedPosition(wrap, { x: 0.95, y: 0.5 });
    assert.ok(pos && pos.x > 550, `the right edge: ${JSON.stringify(pos)}`);
    await page.evaluate(() => { window.hits = []; document.addEventListener('click', e => window.hits.push(e.target.id || e.target.tagName)); });
    await wrap.click({ position: pos });
    await wrap.click();      // the old way: the centre
    assert.deepEqual(await page.evaluate(() => window.hits), ['wrap', 'trips'], 'the recorded spot misses Trips, the centre hits it');
    assert.equal(await recordedPosition(page.locator('#btn'), { x: 0.05, y: 0.1 }), null, 'a button is clicked at its centre');
    assert.equal(await recordedPosition(wrap, null), null);
    assert.equal(await recordedPosition(wrap, { x: 2, y: 0.5 }), null, 'nonsense is ignored');
  } finally { await browser.close(); }
});
