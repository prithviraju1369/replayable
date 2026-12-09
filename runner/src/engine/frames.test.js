import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium } from 'playwright';
import { frameChainOf, frameUrlMatch, pickFrameByUrl, frameNotFoundMessage, resolveFrame, scopeForStep } from './frames.js';
import { handleClick, handleFill, handlePress } from './actionHandlers.js';
import { assertTextVisible, assertElementVisible, assertTextNotVisible } from './assertHandlers.js';

test('frameChainOf: null for a step on the page, the hops for a step in a frame (object or JSON text)', () => {
  assert.equal(frameChainOf({ action_type: 'click' }), null);
  assert.equal(frameChainOf({ frame_chain: null }), null);
  assert.equal(frameChainOf({ frame_chain: [] }), null);
  assert.equal(frameChainOf({ frame_chain: 'not json' }), null);
  const hops = [{ selectors: ['#pay', '', 3], url: 'http://a.test/f', name: 'pay' }];
  assert.deepEqual(frameChainOf({ frame_chain: hops }), [{ selectors: ['#pay'], url: 'http://a.test/f', name: 'pay' }]);
  assert.deepEqual(frameChainOf({ frame_chain: JSON.stringify(hops) }), [{ selectors: ['#pay'], url: 'http://a.test/f', name: 'pay' }]);
});

test('frameUrlMatch: same address, same origin and path, another document', () => {
  assert.equal(frameUrlMatch('http://a.test/f?x=1#top', 'http://a.test/f?x=1'), 2);
  assert.equal(frameUrlMatch('http://a.test/f?x=1', 'http://a.test/f?x=2'), 1);
  assert.equal(frameUrlMatch('http://a.test/f', 'http://b.test/f'), 0);
  assert.equal(frameUrlMatch('http://a.test/f', 'http://a.test/g'), 0);
  assert.equal(frameUrlMatch(null, 'http://a.test/f'), 0);
  assert.equal(frameUrlMatch('about:blank', 'about:blank'), 2);
});

test('pickFrameByUrl: the one frame at the address; two candidates are not an answer', () => {
  assert.equal(pickFrameByUrl('http://a.test/f', ['http://x.test/', 'http://a.test/f']), 1);
  assert.equal(pickFrameByUrl('http://a.test/f?s=1', ['http://a.test/f?s=2', 'http://x.test/']), 0);
  // An exact match wins over a same-path one.
  assert.equal(pickFrameByUrl('http://a.test/f?s=1', ['http://a.test/f?s=2', 'http://a.test/f?s=1']), 1);
  assert.equal(pickFrameByUrl('http://a.test/f', ['http://a.test/f', 'http://a.test/f']), -1);
  assert.equal(pickFrameByUrl('http://a.test/f', ['http://a.test/f?a', 'http://a.test/f?b']), -1);
  assert.equal(pickFrameByUrl('http://a.test/f', []), -1);
});

test('the failure names the frame', () => {
  assert.match(frameNotFoundMessage({ selectors: ['#pay'], url: 'http://a.test/f', name: 'pay' }, 0, 1, 15000), /recorded inside a frame, and the frame "pay" was not found on the page within 15000ms/);
  assert.match(frameNotFoundMessage({ selectors: ['#x'], url: null, name: null }, 1, 2, 500), /frame 2 of 2 \(#x\)/);
});

// ── Against a real browser: a page with a same-origin frame, a cross-origin frame (another
// port) and a frame inside that one. ──
let browser, top, other;
const listen = (handler) => new Promise((resolve) => { const s = http.createServer(handler); s.listen(0, '127.0.0.1', () => resolve(s)); });
const html = (res, body) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<!doctype html><html><body>${body}</body></html>`); };
const port = (s) => s.address().port;

before(async () => {
  other = await listen((req, res) => {
    if (req.url.startsWith('/inner')) return html(res, '<button id="deep" onclick="this.textContent=\'Deep done\'">Deep</button>');
    return html(res, `<h2>Payment</h2><input id="card" placeholder="Card number"><button id="pay" onclick="document.getElementById('out').textContent='Paid '+document.getElementById('card').value">Pay</button><p id="out"></p><iframe id="inner" src="/inner" width="300" height="80"></iframe>`);
  });
  top = await listen((req, res) => {
    if (req.url.startsWith('/same')) return html(res, '<button id="go" onclick="document.getElementById(\'r\').textContent=\'Same clicked\'">Go</button><p id="r"></p>');
    return html(res, `<h1>Top</h1><button id="go">Top go</button>
      <iframe id="same" title="Same origin" src="/same" width="400" height="120"></iframe>
      <iframe id="pay-frame" name="pay" src="http://127.0.0.1:${port(other)}/pay?session=abc" width="400" height="260"></iframe>`);
  });
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); top?.close(); other?.close(); });

const step = (fields) => ({ locator_value_1: null, ...fields });
async function open() {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port(top)}/`);
  return page;
}

test('a click recorded in a same-origin frame clicks the element in that frame, not the page', { timeout: 60000 }, async () => {
  const page = await open();
  try {
    const action = step({ action_type: 'click', locator_value_1: '#go', frame_chain: [{ selectors: ['#same'], url: `http://127.0.0.1:${port(top)}/same`, name: null }] });
    const { scope, frames } = await scopeForStep(page, action);
    assert.equal(frames[0].via, 'selector');
    const r = await handleClick(scope, action);
    assert.equal(r.selectorUsed, '#go');
    assert.equal(await page.frameLocator('#same').locator('#r').textContent(), 'Same clicked');
    await assertTextVisible(scope, step({ action_type: 'assert-text-visible', value: 'Same clicked' }));
    // The same text is not on the page itself: a text check without the frame fails there.
    await assertTextNotVisible(page, step({ action_type: 'assert-text-not-visible', value: 'Same clicked' }));
  } finally { await page.close(); }
});

test('fill, press and checks in a cross-origin frame, and a frame inside it', { timeout: 60000 }, async () => {
  const page = await open();
  try {
    const pay = { selectors: ['#pay-frame', '//iframe[@name="pay"]'], url: `http://127.0.0.1:${port(other)}/pay?session=abc`, name: 'pay' };
    const inFrame = (fields) => step({ ...fields, frame_chain: [pay] });
    const fill = inFrame({ action_type: 'fill', locator_value_1: '#card', value: '4242' });
    await handleFill((await scopeForStep(page, fill)).scope, fill);
    const click = inFrame({ action_type: 'click', locator_value_1: '#pay' });
    await handleClick((await scopeForStep(page, click)).scope, click);
    const text = inFrame({ action_type: 'assert-text-visible', value: 'Paid 4242' });
    await assertTextVisible((await scopeForStep(page, text)).scope, text);
    const visible = inFrame({ action_type: 'assert-element-visible', locator_value_1: '#out' });
    await assertElementVisible((await scopeForStep(page, visible)).scope, visible);
    // A key press goes to the element in the frame.
    const press = inFrame({ action_type: 'press', locator_value_1: '#card', value: 'x' });
    await handlePress((await scopeForStep(page, press)).scope, press);
    assert.match(await page.frameLocator('#pay-frame').locator('#card').inputValue(), /x/);

    const deep = step({ action_type: 'click', locator_value_1: '#deep', frame_chain: [pay, { selectors: ['#inner'], url: `http://127.0.0.1:${port(other)}/inner`, name: null }] });
    const { scope, frames } = await scopeForStep(page, deep);
    assert.deepEqual(frames.map(f => f.via), ['selector', 'selector']);
    await handleClick(scope, deep);
    assert.equal(await page.frameLocator('#pay-frame').frameLocator('#inner').locator('#deep').textContent(), 'Deep done');
  } finally { await page.close(); }
});

test('selectors that no longer find the frame: the recorded address does, after the grace', { timeout: 60000 }, async () => {
  const page = await open();
  try {
    // The query differs from the recording (a new session id): same origin and path.
    const chain = [{ selectors: ['#renamed-frame'], url: `http://127.0.0.1:${port(other)}/pay?session=OLD`, name: 'pay' }];
    const started = Date.now();
    const { frame, hops } = await resolveFrame(page, chain, { timeoutMs: 4000, urlGraceMs: 600 });
    assert.equal(hops[0].via, 'url');
    assert.ok(Date.now() - started >= 600, 'the address is used only after the selectors had their time');
    assert.match(frame.url(), /\/pay\?session=abc$/);
  } finally { await page.close(); }
});

test('a frame that is not on the page fails the step with the reason; nothing runs on the page', { timeout: 60000 }, async () => {
  const page = await open();
  try {
    const action = step({ action_type: 'click', locator_value_1: '#go', frame_chain: [{ selectors: ['#gone'], url: 'http://127.0.0.1:1/nowhere', name: 'gone' }] });
    await assert.rejects(scopeForStep(page, action, { timeoutMs: 1200, urlGraceMs: 300 }), /recorded inside a frame, and the frame "gone" was not found/);
    // The page's own #go (same selector) was not clicked.
    assert.equal(await page.locator('#go').textContent(), 'Top go');
  } finally { await page.close(); }
});

test('a step without a frame chain is given the page itself', async () => {
  const page = { marker: true };
  const { scope, frames } = await scopeForStep(page, { action_type: 'click', locator_value_1: '#x' });
  assert.equal(scope, page);
  assert.equal(frames, null);
});
