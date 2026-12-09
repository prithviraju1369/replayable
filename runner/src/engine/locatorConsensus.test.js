import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { resolveChainInPage } from './locatorConsensus.js';
import { findElement } from './selfHealingLocator.js';

// Runs the in-page resolver against a jsdom document, the way page.evaluate would.
function pageFor(html, { visibleIds = null } = {}) {
  const dom = new JSDOM(html, { url: 'https://x.test/' });
  const w = dom.window;
  // jsdom has no layout: elements are visible unless marked hidden (or not in visibleIds).
  w.Element.prototype.getBoundingClientRect = function () {
    const hidden = this.hasAttribute('hidden') || (visibleIds && !visibleIds.includes(this.id));
    return { width: hidden ? 0 : 10, height: hidden ? 0 : 10, top: 0, left: 0, right: 10, bottom: 10 };
  };
  const install = () => { global.document = w.document; global.XPathResult = w.XPathResult; global.Element = w.Element; global.getComputedStyle = w.getComputedStyle.bind(w); };
  const nthCalls = [];
  return {
    dom,
    nthCalls,
    evaluate: async (fn, arg) => { install(); return fn(arg); },
    waitForTimeout: async () => {},
    locator: (sel) => ({ nth: (n) => { nthCalls.push({ sel, n }); return { sel, n }; }, first() { return this; }, count: async () => 1, isVisible: async () => true }),
  };
}

test('resolveChainInPage: the element most selectors agree on wins over a drifted primary', () => {
  const page = pageFor(`<main>
    <button id="other" class="btn">Save</button>
    <section data-testid="form"><button id="target" class="btn"><span>Save</span></button></section>
  </main>`);
  const r = page.evaluate(resolveChainInPage, [
    'button.btn',                                            // drifted: first match is #other
    "//section[@data-testid='form']//button",
    "//button[normalize-space(.)='Save' and @id='target']",
    '#other',                                                // one dissenting single match
  ]);
  return r.then(res => {
    assert.equal(res.found, true);
    assert.equal(res.selectorIndex, 0, 'the earliest selector that matched the winner is used');
    assert.equal(res.nth, 1, 'the winner is the second match of button.btn');
    assert.deepEqual(res.outcomes.map(o => o.outcome), ['used', 'agree', 'agree', 'mismatch']);
    assert.equal(res.dissent, 1);
  });
});

test('resolveChainInPage: nothing visible → found:false with per-selector outcomes', async () => {
  const page = pageFor(`<div><button id="a" hidden>x</button></div>`);
  const res = await page.evaluate(resolveChainInPage, ['#a', '#missing', '//[']); // '//[' is an XPath syntax error
  assert.equal(res.found, false);
  assert.deepEqual(res.outcomes.map(o => o.outcome), ['hidden', 'not-found', 'invalid']);
});

test('findElement uses the consensus path when the page can evaluate, and records the vote', async () => {
  const page = pageFor(`<ul><li><button id="b1">Add</button></li><li><button id="b2">Add</button></li></ul>`);
  const r = await findElement(page, { locator_value_1: '//button[normalize-space(.)="Add"]', locator_value_2: '#b2', locator_value_3: '//li[2]//button' }, { timeoutMs: 500 });
  assert.equal(r.selectorUsed, '//button[normalize-space(.)="Add"]');
  assert.deepEqual(page.nthCalls, [{ sel: 'xpath=//button[normalize-space(.)="Add"]', n: 1 }], 'b2 is the second match of the text selector');
  assert.equal(r.locatorLog.consensus.dissent, 0);
  assert.deepEqual(r.locatorLog.attempts.map(a => a.outcome), ['used', 'agree', 'agree']);
});

test('findElement: when the chain matches nothing the error carries the consensus outcomes', async () => {
  const page = pageFor(`<div></div>`);
  await assert.rejects(findElement(page, { locator_value_1: '#nope', locator_value_2: '//button' }, { timeoutMs: 30 }), (err) => {
    assert.deepEqual(err.locatorLog.attempts.map(a => a.outcome), ['not-found', 'not-found']);
    return true;
  });
});

test('resolveChainInPage: shadow DOM — a chain enters the host, and a bare CSS selector pierces like Playwright', async () => {
  const page = pageFor(`<main><button class="btn" id="light">Light</button><my-cart></my-cart></main>`);
  const host = page.dom.window.document.querySelector('my-cart');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = '<div class="row"><span>Item B</span><button class="btn" id="inner"><span>Remove</span></button></div>';
  const res = await page.evaluate(resolveChainInPage, ['my-cart >> text="Remove"', 'my-cart >> button.btn', 'button.btn', '//button']);
  assert.equal(res.found, true);
  assert.deepEqual(res.outcomes.map(o => o.outcome), ['used', 'agree', 'agree', 'mismatch']);
  assert.equal(res.outcomes[2].matches, 2, 'bare CSS sees the light button and the shadow one');
  assert.equal(res.outcomes[3].matches, 1, 'XPath stays in the light DOM');
  assert.equal(res.selectorIndex, 0);
});

test('resolveChainInPage: says whether the winner can be trusted at once (primary or strict majority)', async () => {
  const html = '<button id="old" class="btn">Old</button><button id="new" class="btn" data-testid="save">Save</button>';
  const page = pageFor(html);
  const strongPrimary = await page.evaluate(resolveChainInPage, ['[data-testid="save"]', '#gone', 'button.btn']);
  assert.equal(strongPrimary.strong, true); assert.equal(strongPrimary.selectorIndex, 0); assert.equal(strongPrimary.primaryVisible, true);
  const weakFallback = await page.evaluate(resolveChainInPage, ['#not-yet', '#gone', '#old']);
  assert.equal(weakFallback.found, true); assert.equal(weakFallback.strong, false);
  assert.equal(weakFallback.agree, 1); assert.equal(weakFallback.valid, 3); assert.equal(weakFallback.primaryVisible, false);
  const majority = await page.evaluate(resolveChainInPage, ['#not-yet', '#old', '//button[.="Old"]', '[[invalid']);
  assert.equal(majority.strong, true, '2 of the 3 valid selectors'); assert.equal(majority.valid, 3);
  const none = await page.evaluate(resolveChainInPage, ['[[bad', '//*[']);
  assert.equal(none.found, false); assert.equal(none.valid, 0);
});

test('resolveChainInPage: attached mode counts hidden matches; pin leaves the winner for a handle', async () => {
  const page = pageFor('<input type="file" id="f" hidden><p id="p">x</p>');
  assert.equal((await page.evaluate(resolveChainInPage, ['#f'])).found, false);
  const r = await page.evaluate(resolveChainInPage, { selectors: ['#f'], attached: true, pin: true });
  assert.equal(r.found, true); assert.equal(r.strong, true);
  assert.equal(page.dom.window.document[Symbol.for('qa.replay.pinned')].id, 'f');
  await page.evaluate(resolveChainInPage, { selectors: ['#nope'], pin: true });
  assert.equal(page.dom.window.document[Symbol.for('qa.replay.pinned')], undefined);
});
