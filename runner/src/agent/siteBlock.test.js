import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { checkSiteBlock, siteBlockMessage } from './siteBlock.js';

const filler = '<p>' + 'Book a stay, offers, brands and more. '.repeat(20) + '</p>';

test('a site that refuses the browser, a site that covers its page, and an ordinary page or dialog', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  try {
    await page.setContent('<title>Access Denied</title><h1>Access Denied</h1><p>You don\'t have permission to access "http://www.shop.example/" on this server.</p><p>Reference&#32;&#35;18.d1ab3717.1794647447.168bba63</p>');
    const refused = await checkSiteBlock(page);
    assert.equal(refused?.kind, 'refused');

    // the header is drawn, everything below is one wordless positioned layer over real content
    await page.setContent(`<header style="height:110px">Shop Example · Book · Offers</header><main>${filler}<form><input aria-label="Where"></form></main>
      <div style="position:fixed;left:0;top:110px;right:0;bottom:0;background:repeating-linear-gradient(45deg,#777 0 2px,#888 2px 4px)"></div>`);
    assert.deepEqual(await checkSiteBlock(page), { kind: 'covered', vendor: null, reference: null });

    await page.setContent(`<header>Shop Example</header><main>${filler}<form><input aria-label="Where"><button>Search</button></form></main>`);
    assert.equal(await checkSiteBlock(page), null, 'an ordinary page');

    // a cookie dialog over the page has words and buttons: not a cover
    await page.setContent(`<main>${filler}</main><div role="dialog" style="position:fixed;inset:0;background:#fff"><p>We use cookies to improve your visit.</p><button>Accept</button></div>`);
    assert.equal(await checkSiteBlock(page), null, 'a dialog with words');
  } finally { await browser.close(); }
  assert.match(siteBlockMessage({ kind: 'covered' }, { remote: true }), /cloud address/);
  assert.match(siteBlockMessage({ kind: 'refused', vendor: 'Akamai Bot Manager', reference: '18.x' }, { remote: false }), /refused the browser on this computer: Akamai/);
});
