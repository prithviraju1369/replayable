import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleNavigate, handleDrag, handleDragOffset, handleScroll, DRAG_ANSWER_MS, dragGivenUpMessage } from './actionHandlers.js';

function makeMockDragPage({ targetVisible = true } = {}) {
  const calls = [];
  const sourceLocator = {
    first: () => sourceLocator,
    isVisible: async () => true,
    dragTo: async (target, opts) => { calls.push({ fn: 'dragTo', target, opts }); },
    boundingBox: async () => ({ x: 100, y: 200, width: 50, height: 20 }),
  };
  const targetLocator = {
    first: () => targetLocator,
    isVisible: async () => targetVisible,
  };
  const page = {
    locator: (selector) => {
      calls.push({ fn: 'locator', selector });
      return selector === '#drop-zone' ? targetLocator : sourceLocator;
    },
    waitForTimeout: async () => {},
    mouse: {
      move: async (x, y, opts) => { calls.push({ fn: 'mouse.move', x, y, opts }); },
      down: async () => { calls.push({ fn: 'mouse.down' }); },
      up: async () => { calls.push({ fn: 'mouse.up' }); },
    },
  };
  return { page, calls, sourceLocator };
}

function makeMockPage({ currentUrl = 'https://example.com/', gotoShouldThrow = false } = {}) {
  const calls = [];
  const page = {
    url: () => currentUrl,
    goto: async (target, opts) => {
      calls.push({ fn: 'goto', target, opts });
      if (gotoShouldThrow) throw new Error('navigation failed');
    },
    waitForLoadState: async (state, opts) => {
      calls.push({ fn: 'waitForLoadState', state, opts });
    },
  };
  return { page, calls };
}

test('handleNavigate: waits for "load" (not domcontentloaded), since domcontentloaded fires before JS-rendered content paints', async () => {
  const { page, calls } = makeMockPage();
  await handleNavigate(page, { url: 'https://example.com/other' });
  const gotoCall = calls.find(c => c.fn === 'goto');
  assert.equal(gotoCall.opts.waitUntil, 'load');
});

test('handleNavigate: waits for networkidle (capped) after load, to let post-load JS rendering settle before the caller screenshots', async () => {
  const { page, calls } = makeMockPage();
  await handleNavigate(page, { url: 'https://example.com/other' });
  const idleCall = calls.find(c => c.fn === 'waitForLoadState');
  assert.equal(idleCall.state, 'networkidle');
  assert.ok(idleCall.opts.timeout > 0, 'must be capped, not an unbounded wait');
});

test('handleNavigate: a page that never goes network-idle (e.g. polling/analytics) does not hang the whole run', async () => {
  const { page } = makeMockPage();
  page.waitForLoadState = async () => { throw new Error('timeout waiting for networkidle'); };
  // Must not throw/propagate — the caller swallows this as best-effort.
  await handleNavigate(page, { url: 'https://example.com/other' });
});

test('handleNavigate: on a failed goto, still resets to about:blank and rethrows (unchanged behavior)', async () => {
  const { page, calls } = makeMockPage({ gotoShouldThrow: true });
  page.goto = async (target, opts) => {
    calls.push({ fn: 'goto', target, opts });
    if (target === 'about:blank') return;
    throw new Error('navigation failed');
  };
  await assert.rejects(handleNavigate(page, { url: 'https://example.com/other' }), /navigation failed/);
  assert.ok(calls.some(c => c.fn === 'goto' && c.target === 'about:blank'));
});

test('handleNavigate: a same-page hash-only navigation is a no-op (unchanged behavior)', async () => {
  const { page, calls } = makeMockPage({ currentUrl: 'https://example.com/page#section' });
  await handleNavigate(page, { url: 'https://example.com/page#other' });
  assert.equal(calls.length, 0);
});

test('handleDrag: resolves the source via self-healing locator_value_1, target via the plain selector in action.value, and calls dragTo', async () => {
  const { page, calls } = makeMockDragPage();
  const action = { locator_value_1: '#drag-handle', value: '#drop-zone' };
  const result = await handleDrag(page, action);
  assert.equal(result.selectorUsed, '#drag-handle');
  const dragToCall = calls.find(c => c.fn === 'dragTo');
  assert.ok(dragToCall, 'dragTo must be called');
});

test('handleDrag: throws a clear error when no target selector is recorded in action.value', async () => {
  const { page } = makeMockDragPage();
  const action = { locator_value_1: '#drag-handle', value: null };
  await assert.rejects(handleDrag(page, action), /This drag does not say where to drop$/);
});

test('handleDragOffset: moves the mouse from the source element\'s current center by the recorded delta', async () => {
  const { page, calls } = makeMockDragPage();
  const action = { locator_value_1: '#slider-handle', value: JSON.stringify({ deltaX: 150, deltaY: -10 }) };
  const result = await handleDragOffset(page, action);
  assert.equal(result.selectorUsed, '#slider-handle');

  const moveCalls = calls.filter(c => c.fn === 'mouse.move');
  // First move: to the element's current center (box center: 100+25, 200+10 = 125, 210)
  assert.equal(moveCalls[0].x, 125);
  assert.equal(moveCalls[0].y, 210);
  // Second move: center + recorded delta
  assert.equal(moveCalls[1].x, 125 + 150);
  assert.equal(moveCalls[1].y, 210 - 10);

  assert.ok(calls.some(c => c.fn === 'mouse.down'));
  assert.ok(calls.some(c => c.fn === 'mouse.up'));
  // down must happen between the two moves
  const downIdx = calls.findIndex(c => c.fn === 'mouse.down');
  const firstMoveIdx = calls.indexOf(moveCalls[0]);
  const secondMoveIdx = calls.indexOf(moveCalls[1]);
  assert.ok(firstMoveIdx < downIdx && downIdx < secondMoveIdx);
});

// A drag the page never lets begin: Playwright waits for the browser's report of it without end.
test('a drag that never comes back is given up at its time, and the mouse button is let go', async () => {
  const never = () => new Promise(() => {});
  const action = { locator_value_1: '#drag-handle', value: '#drop-zone' };
  const hung = makeMockDragPage(); hung.sourceLocator.dragTo = never;
  const t = Date.now();
  await assert.rejects(handleDrag(hung.page, action, { answerMs: 150 }), { message: dragGivenUpMessage(150) });
  assert.ok(Date.now() - t < 1000, `${Date.now() - t} ms`);
  assert.deepEqual(hung.calls.filter(c => c.fn.startsWith('mouse')).map(c => c.fn), ['mouse.up']);
  assert.equal(dragGivenUpMessage(DRAG_ANSWER_MS), 'The drag did not finish within 20 seconds, so it was given up.');
  // A drag that ends: no button let go after it.
  const ok = makeMockDragPage();
  await handleDrag(ok.page, action, { answerMs: 150 });
  assert.deepEqual(ok.calls.filter(c => c.fn.startsWith('mouse')), []);
  // What Playwright says within its own time is what the step says.
  const refused = makeMockDragPage(); refused.sourceLocator.dragTo = async () => { throw new Error('locator.dragTo: Timeout 10000ms exceeded.'); };
  await assert.rejects(handleDrag(refused.page, action, { answerMs: 150 }), { message: 'locator.dragTo: Timeout 10000ms exceeded.' });
  assert.deepEqual(refused.calls.filter(c => c.fn.startsWith('mouse')), []);
  // A drag by a distance: the moves with the button held.
  const offset = makeMockDragPage(); const moves = offset.page.mouse.move; let n = 0;
  offset.page.mouse.move = (...a) => (++n === 2 ? never() : moves(...a));
  await assert.rejects(handleDragOffset(offset.page, { locator_value_1: '#slider', value: JSON.stringify({ deltaX: 50, deltaY: 0 }) }, { answerMs: 150 }), /^Error: The drag did not finish within/);
  assert.deepEqual(offset.calls.filter(c => c.fn.startsWith('mouse')).map(c => c.fn), ['mouse.move', 'mouse.down', 'mouse.up']);
});

test('a real browser: a drag the page never lets begin is given up, and a click after it works', { timeout: 60000 }, async () => {
  // Built like the to-do lists of pw-py-practicelab: the lists are drawn anew the moment a drag begins.
  const PAGE = `<!doctype html><ul id="todo"></ul><div id="done" style="width:300px;height:80px;border:1px solid">Drop items here</div>
    <button id="after" onclick="document.body.dataset.clicked = 'yes'">After</button>
    <script>
      function draw() { const ul = document.getElementById('todo'); ul.replaceChildren(); for (const t of ['Login test', 'Other']) { const li = document.createElement('li'); li.textContent = t; li.draggable = true; li.addEventListener('dragstart', () => Promise.resolve().then(draw)); ul.appendChild(li); } }
      draw();
      addEventListener('mousemove', (e) => { window.held = e.buttons; });
    </script>`;
  const { chromium } = await import('playwright');
  const browser = await chromium.launch(); const page = await browser.newPage();
  try {
    await page.setContent(PAGE);
    const t = Date.now();
    await assert.rejects(handleDrag(page, { locator_value_1: '#todo li', value: '#done' }, { answerMs: 1500 }), { message: 'The drag did not finish within 2 seconds, so it was given up.' });
    assert.ok(Date.now() - t < 5000, `${Date.now() - t} ms`);
    // The browser takes the mouse's next move, and no button is held in it.
    await page.mouse.move(400, 300);
    assert.equal(await page.evaluate(() => window.held), 0);
    await handleClick(page, { locator_value_1: '#after' });
    assert.equal(await page.evaluate(() => document.body.dataset.clicked), 'yes');
  } finally { await browser.close(); }
});

test('handleClick: a box nobody can type in is only clicked; the value it showed is not typed into it', { timeout: 30000 }, async () => {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch(); const page = await browser.newPage();
  try {
    await page.setContent(`<input id="dates" readonly value="Wed, Dec 16 - Thu, Dec 17" onclick="document.body.dataset.calendar = 'open'"><input id="city" value="">`);
    const t = Date.now();
    await handleClick(page, { locator_value_1: '#dates', input_type: 'text', value: 'Mon, Dec 14 - Tue, Dec 15' });
    assert.ok(Date.now() - t < 5000, `${Date.now() - t} ms`);
    assert.equal(await page.evaluate(() => document.body.dataset.calendar), 'open');
    assert.equal(await page.inputValue('#dates'), 'Wed, Dec 16 - Thu, Dec 17');
    // An ordinary box still gets the value, as tests recorded long ago need it.
    await handleClick(page, { locator_value_1: '#city', input_type: 'text', value: 'London' });
    assert.equal(await page.inputValue('#city'), 'London');
  } finally { await browser.close(); }
});

test('handleDragOffset: throws a clear error when action.value has no usable deltaX/deltaY', async () => {
  const { page } = makeMockDragPage();
  const action = { locator_value_1: '#slider-handle', value: JSON.stringify({ foo: 'bar' }) };
  await assert.rejects(handleDragOffset(page, action), /This drag does not say how far to move$/);
});

test('handleScroll scrolls the document to the recorded position', async () => {
  const calls = [];
  const page = { evaluate: async (fn, arg) => { calls.push(arg); }, waitForTimeout: async () => {} };
  const r = await handleScroll(page, { value: JSON.stringify({ x: 0, y: 1200 }) });
  assert.deepEqual(calls, [{ x: 0, y: 1200 }]);
  assert.equal(r.selectorUsed, null);
});

// ── press / hover / dblclick / rightclick / check / upload / dialog / wait-for-url ───────
import { handlePress, handleHover, handleDblclick, handleRightclick, handleCheck, handleUpload, handleDialog, handleWaitForUrl, handleClick, handleFill } from './actionHandlers.js';
import { createDialogManager } from './dialogs.js';

// One element behind every selector; records what was done to it.
function elementPage({ url = 'https://app.test/', el = {} } = {}) {
  const calls = [];
  const rec = (fn) => async (...args) => { calls.push({ fn, args }); return el[fn]?.(...args); };
  const locator = { first: () => locator, count: async () => 1, isVisible: async () => true };
  for (const fn of ['click', 'dblclick', 'hover', 'press', 'fill', 'setChecked', 'setInputFiles', 'selectOption']) locator[fn] = rec(fn);
  locator.evaluate = async (fn) => (el.evaluate ? el.evaluate(fn) : 'input');
  const page = {
    calls, currentUrl: url,
    url() { return this.currentUrl; },
    locator: () => locator,
    waitForTimeout: async () => {},
    waitForLoadState: async (state) => { calls.push({ fn: 'waitForLoadState', args: [state] }); },
    keyboard: { press: async (key) => { calls.push({ fn: 'keyboard.press', args: [key] }); } },
  };
  return page;
}
const step = (o) => ({ id: 'a', sequence: 1, locator_value_1: '#x', value: null, ...o });
const only = (page, fn) => page.calls.filter(c => c.fn === fn);

test('press: with locators the key goes to the element, without to the page; a missing key is an error', async () => {
  const page = elementPage();
  const r = await handlePress(page, step({ action_type: 'press', value: 'Shift+Enter' }));
  assert.equal(only(page, 'press')[0].args[0], 'Shift+Enter'); assert.equal(r.selectorUsed, '#x'); assert.equal(r.locatorLog.index, 1);
  await handlePress(page, step({ action_type: 'press', locator_value_1: null, value: 'Escape' }));
  assert.deepEqual(only(page, 'keyboard.press')[0].args, ['Escape']);
  await assert.rejects(handlePress(page, step({ action_type: 'press', value: ' ' })), /This step does not say which key to press$/);
});

test('hover, dblclick and rightclick use the matching Playwright action', async () => {
  const page = elementPage();
  await handleHover(page, step({ action_type: 'hover' }));
  await handleDblclick(page, step({ action_type: 'dblclick' }));
  await handleRightclick(page, step({ action_type: 'rightclick' }));
  assert.equal(only(page, 'hover').length, 1); assert.equal(only(page, 'dblclick').length, 1);
  assert.equal(only(page, 'click')[0].args[0].button, 'right');
});

test('check: sets the recorded state; a radio is never turned off', async () => {
  const page = elementPage({ el: { evaluate: () => false } });
  await handleCheck(page, step({ action_type: 'check', value: 'true' }));
  await handleCheck(page, step({ action_type: 'check', value: 'false' }));
  assert.deepEqual(only(page, 'setChecked').map(c => c.args[0]), [true, false]);
  const radio = elementPage({ el: { evaluate: () => true } });
  const r = await handleCheck(radio, step({ action_type: 'check', value: 'false' }));
  assert.equal(r.noop, true); assert.equal(only(radio, 'setChecked').length, 0);
});

test('upload: a placeholder with the recorded name and type, one file for a non-multiple input, step warned', async () => {
  const page = elementPage({ el: { evaluate: () => false } }); // not multiple
  const value = JSON.stringify({ files: [{ name: 'a.pdf', type: 'application/pdf', size: 1234 }, { name: 'b.png', type: 'image/png', size: 9 }] });
  const r = await handleUpload(page, step({ action_type: 'upload', value }));
  const [files] = only(page, 'setInputFiles')[0].args;
  assert.equal(files.length, 1); assert.equal(files[0].name, 'a.pdf'); assert.equal(files[0].mimeType, 'application/pdf');
  assert.equal(files[0].buffer.subarray(0, 5).toString(), '%PDF-');
  assert.equal(r.warned, true); assert.match(r.warning, /placeholder file was uploaded for "a.pdf"/i);
  assert.deepEqual(r.visualComparison, { kind: 'upload', placeholder: true, files: [{ name: 'a.pdf', type: 'application/pdf', size: 1234 }], warnings: [r.warning] });
  await assert.rejects(handleUpload(page, step({ action_type: 'upload', value: '{}' })), /This upload step names no file$/);
});

test('dialog: passes when the armed dialog was seen, otherwise the contract message', async () => {
  const dialogs = createDialogManager();
  const spec = step({ action_type: 'dialog', locator_value_1: null, value: JSON.stringify({ type: 'confirm', accepted: true, promptText: null, message: 'Sure?' }) });
  const t = Date.now();
  await assert.rejects(handleDialog({}, spec, { dialogs }), { message: 'Expected a confirm dialog after the previous step, but none appeared' });
  assert.ok(Date.now() - t >= 2900, 'waited for a late dialog');
  await assert.rejects(handleDialog({}, step({ action_type: 'dialog', value: 'x' }), { dialogs }), /The settings of this dialog step cannot be read/);
});

test('dialog: a step that came from code waits longer, since it comes sooner after the click that opens the dialog', async () => {
  const late = async (code) => {
    const dialogs = createDialogManager(); let open;
    dialogs.attach({ on: (_e, fn) => { open = fn; } });
    setTimeout(() => open({ type: () => 'alert', message: () => 'Saved', accept: async () => {}, dismiss: async () => {} }), 3600);
    return handleDialog({}, step({ action_type: 'dialog', locator_value_1: null, value: '{"type":"any"}', ...(code ? { code } : {}) }), { dialogs }).then(r => r.visualComparison.message, err => err.message);
  };
  assert.deepEqual(await Promise.all([late({ src: ['a.ts:1'] }), late(null)]), ['Saved', 'Expected a dialog after the previous step, but none appeared']);
});

test('wait-for-url: passes at once on a matching page, follows a URL that changes, fails with the contract message', async () => {
  const page = elementPage({ url: 'https://app.test/orders/123?x=1' });
  const t = Date.now();
  const r = await handleWaitForUrl(page, step({ action_type: 'wait-for-url', locator_value_1: null, value: '/orders/*' }));
  assert.ok(Date.now() - t < 100); assert.equal(r.selectorUsed, 'url:/orders/*');
  assert.deepEqual(only(page, 'waitForLoadState')[0].args, ['load']);
  page.currentUrl = 'https://app.test/login';
  setTimeout(() => { page.currentUrl = 'https://app.test/home/'; }, 150);
  await handleWaitForUrl(page, step({ action_type: 'wait-for-url', value: '/home' }), { timeoutMs: 2000 });
  await assert.rejects(handleWaitForUrl(page, step({ action_type: 'wait-for-url', value: '/checkout' }), { timeoutMs: 200 }),
    { message: 'Expected the previous step to lead to /checkout, but the page is on https://app.test/home/' });
  await assert.rejects(handleWaitForUrl(page, step({ action_type: 'wait-for-url', value: null, url: null })), /This step does not say which page address to wait for$/);
});

test('navigate to the URL the page is already on stays a no-op (hash ignored)', async () => {
  const { page, calls } = makeMockPage({ currentUrl: 'https://example.com/a#top' });
  assert.deepEqual(await handleNavigate(page, { url: 'https://example.com/a' }), { selectorUsed: null, noop: true });
  assert.equal(calls.length, 0);
});

test('click and fill act once and a failed action still reports which locator was in use', async () => {
  const page = elementPage({ el: { evaluate: () => 'button' } });
  await handleClick(page, step({ action_type: 'click' }));
  await handleFill(page, step({ action_type: 'fill', value: 'v' }));
  assert.equal(only(page, 'click').length, 1); assert.deepEqual(only(page, 'fill')[0].args[0], 'v');
  const stuck = elementPage({ el: { click: () => { throw new Error('Timeout 10000ms exceeded'); }, evaluate: () => 'button' } });
  await assert.rejects(handleClick(stuck, step({ action_type: 'click' })), (err) => err.locatorLog?.used === '#x');
});
