// Steps that came from code: found with the code's own locator in a real browser, then by
// the selectors that run took.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium, firefox, webkit } from 'playwright';
import { toPlaywright, usesCode, namesElement, waitOf, checkWaitOf, openWaitOf, findByCode, handlesOf, everyShown, learn } from './codeLocator.js';
import { resolveChainInPage } from './locatorConsensus.js';
import { findElement } from './selfHealingLocator.js';
import { assertCompare, assertElementHas, assertElementNotVisible, assertElementVisible, assertList, assertTextNotVisible } from './assertHandlers.js';
import { handleFill, handleWaitForUrl } from './actionHandlers.js';
import { executeJob } from './testExecutor.js';
import { written } from '../../../backend/src/lib/codeImport/written.js';
import { compileSteps, habitsOf } from '../../../backend/src/lib/codeImport/compile.js';
import { unrollBlocks } from '../../../backend/src/lib/stepBlocks.js';

const HTML = `<!doctype html><html><head><title>Shop</title><style>.up { text-transform: uppercase } .gone { display: none }</style></head><body>
<header data-test="top"><h1 id="title">Products</h1><a class="nav" href="/cart">Cart <span class="badge" data-test="badge">2</span></a></header>
<main><form id="f"><label for="email">Email address</label><input id="email" name="email" placeholder="you@shop.test"><label>Password <input type="password" name="password"></label>
<label><input type="checkbox" name="terms"> I accept the terms</label><select name="size" id="size"><option value="s">Small</option><option value="m">Medium</option></select><button type="submit" class="btn primary">Save  changes</button><button type="button" class="btn" disabled>Delete</button></form>
<ul class="list"><li class="card" data-id="1"><b class="name">Linen shirt</b> <span class="price">$12.00</span><button class="add">Add to cart</button></li>
<li class="card" data-id="2"><b class="name">Straw hat</b> <span class="price">$9.50</span><button class="add">Add to cart</button></li>
<li class="card gone" data-id="3"><b class="name">Hidden mug</b> <span class="price">$4.00</span><button class="add">Add to cart</button></li></ul>
<p class="up note">Paid in full</p><img alt="A straw hat" src="/hat.png"><span title="Closes the panel" class="x">x</span><div class="error gone">Wrong password</div>
<div class="a b c" data-x='it"s'>Odd</div><div id="host"></div><iframe title="Payment" name="pay" src="/frame?token=abc#x"></iframe></main>
<script>document.getElementById('host').attachShadow({mode:'open'}).innerHTML = '<div class="inner"><button class="deep">Deep button</button></div>';
document.querySelectorAll('.add').forEach(b => b.addEventListener('click', () => { b.textContent = 'Remove'; b.className = 'remove'; const n = document.querySelector('.badge'); n.textContent = Number(n.textContent) + 1; }));
document.getElementById('f').addEventListener('submit', e => { e.preventDefault(); document.querySelector('.error').classList.remove('gone'); });</script></body></html>`;
const FRAME = `<!doctype html><body><label for="card">Card number</label><input id="card" class="field"><button class="pay">Pay now</button><p class="done"></p><script>document.querySelector('.pay').onclick = () => { document.querySelector('.done').textContent = 'Paid ' + document.getElementById('card').value; };</script></body>`;

let server, base, browser;
before(async () => {
  server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/nothing') { res.writeHead(204); res.end(); return; }
    const html = { '/frame': FRAME, '/late': LATE, '/redraw': REDRAW, '/dialogs': DIALOGS, '/boxes': BOXES, '/orders': ORDERS, '/tenth': TENTH, '/one': ONE, '/two': TWO }[u.pathname] ?? HTML;
    setTimeout(() => { res.setHeader('Content-Type', 'text/html'); res.end(html); }, Number(u.searchParams.get('ms')) || 0);
  });
  await new Promise(r => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await new Promise(r => server.close(r)); });
const onPage = async (fn, path = '/') => { const page = await browser.newPage(); try { await page.goto(base + path); return await fn(page); } finally { await page.close(); } };

// Every kind of locator the format has, with how many it finds on the page above.
const LOCATORS = [
  [{ css: '#title' }, 1], [{ css: '.card' }, 3], [{ css: 'li.card > button' }, 3], [{ css: '[data-test="badge"]' }, 1], [{ css: "[data-test='badge']" }, 1], [{ css: 'input[name=email]' }, 1], [{ css: '.a.b' }, 1], [{ css: '#f, .list' }, 2], [{ css: 'ul li:nth-child(2)' }, 1],
  [{ xpath: '//h1' }, 1], [{ xpath: "//li[@data-id='2']//b" }, 1], [{ xpath: '/html/body/main' }, 1], [{ testId: 'badge', attr: 'data-test' }, 1], [{ testId: 'nope' }, 0], [{ testId: 'it"s', attr: 'data-x' }, 1],
  [{ role: 'button', name: 'Save changes' }, 1], [{ role: 'button', name: 'save' }, 1], [{ role: 'button', name: 'Save', exact: true }, 0], [{ role: 'button', name: { pattern: '^Save' } }, 1], [{ role: 'heading' }, 1], [{ role: 'link', name: 'Cart' }, 1], [{ role: 'checkbox', name: 'I accept the terms' }, 1],
  [{ label: 'Email address' }, 1], [{ label: 'Password' }, 1], [{ label: { pattern: 'email', ignoreCase: true } }, 1], [{ placeholder: 'you@shop.test' }, 1], [{ placeholder: 'you@shop.test', exact: true }, 1], [{ text: 'Linen shirt' }, 1], [{ text: 'straw' }, 1], [{ text: 'straw', exact: true }, 0], [{ text: { pattern: '^\\$\\d+\\.00$' } }, 2],
  [{ alt: 'A straw hat' }, 1], [{ alt: 'A straw hat', exact: true }, 1], [{ title: 'Closes the panel' }, 1], [{ css: '.card', hasText: 'Straw hat' }, 1], [{ css: '.card', hasText: 'straw HAT' }, 1], [{ css: '.card', hasText: { pattern: '\\$9' } }, 1], [{ css: '.card', has: { css: '.name', hasText: 'Straw' } }, 1],
  [{ css: 'button', in: { css: '.card', hasText: 'Linen shirt' } }, 1], [{ text: 'Add to cart', in: { css: '.card', nth: 1 } }, 1], [{ css: '.add', nth: 0 }, 1], [{ css: '.add', nth: -1 }, 1], [{ css: '.add', nth: 7 }, 0], [{ css: '.add', in: { css: '.list' }, nth: 1 }, 1], [{ css: '.card', visible: true }, 2],
  [{ css: 'b', in: { css: '.card', in: { css: '.list' } } }, 3], [{ xpath: './/b', in: { css: '.card', nth: 1 } }, 1], [{ xpath: '//b', in: { css: '.card', nth: 1 } }, 1], [{ css: '> .name', in: { css: '.card', nth: 0 } }, 1], [{ role: 'button', in: { xpath: "//li[@data-id='1']" } }, 1],
  [{ css: '.deep' }, 1], [{ role: 'button', name: 'Deep button' }, 1], [{ css: '.field', frame: { css: 'iframe' } }, 1], [{ label: 'Card number', frame: { title: 'Payment' } }, 1], [{ css: 'button', in: { css: 'body' }, frame: { css: '[name=pay]' } }, 1],
  [{ css: '.add', hasText: 'Add to cart', nth: 1 }, 1], [{ css: '.add', nth: 1, in: { css: '.card' } }, 1], [{ css: '.list .card[data-id="2"] .price' }, 1], [{ css: 'li[data-id^="2"]' }, 1], [{ css: '.card', hasText: 'no such thing' }, 0], [{ css: '[data-id="1"] > .name' }, 1], [{ css: 'button', in: { css: '#f' } }, 2],
];

test('each kind of locator finds what the code finds', async () => onPage(async (page) => {
  for (const [l, n] of LOCATORS) assert.equal(await toPlaywright(page, l).count(), n, JSON.stringify(l));
  assert.throws(() => toPlaywright(page, { nth: 0 }), /names nothing/);
  assert.throws(() => toPlaywright(page, null), /cannot be read/);
}));

test('a translation to CSS or XPath finds exactly the same elements, or there is none', async () => onPage(async (page) => {
  let translated = 0;
  for (const [l] of LOCATORS) {
    const [selector] = written(l);
    if (!selector) continue;
    translated++;
    const ours = await page.evaluate(([fn, s]) => {
      const resolve = new Function(`return ${fn}`)();
      const r = resolve({ selectors: [s], attached: true });
      return r.outcomes.map(o => [o.outcome, o.matches ?? 0])[0];
    }, [resolveChainInPage.toString(), selector]);
    const theirs = await toPlaywright(page, l).elementHandles();
    assert.notEqual(ours[0], 'invalid', `${JSON.stringify(l)} → ${selector}`);
    assert.equal(ours[1], theirs.length, `${JSON.stringify(l)} → ${selector}: how many`);
    // and the same ones, in the same order
    const same = await page.evaluate(([els, s]) => {
      const list = s.startsWith('/') || s.startsWith('(') ? (() => { const r = document.evaluate(s, document, null, 7, null); return Array.from({ length: r.snapshotLength }, (_, i) => r.snapshotItem(i)); })() : null;
      return list ? list.length === els.length && list.every((e, i) => e === els[i]) : els.every(e => e.matches(s));
    }, [theirs, selector]);
    assert.ok(same, `${JSON.stringify(l)} → ${selector}: the same elements`);
  }
  assert.ok(translated >= 25, `${translated} of ${LOCATORS.length} are translated`);
  // What CSS and XPath have no word for is not translated at all.
  for (const l of [{ role: 'button', name: 'Save' }, { label: 'Email' }, { text: 'Paid' }, { css: '.card', visible: true }, { css: '.card', has: { css: 'b' } }, { css: '#card', frame: { css: 'iframe' } }, { css: 'a, b', in: { css: '#f' } }, { css: 'li:nth-child(2)', hasText: 'x' }, { placeholder: 'you' }, { css: '.card', hasText: { pattern: 'a' } }, { css: '.card', hasText: 'Größe' }]) assert.deepEqual(written(l), [], JSON.stringify(l));
}));

test('the selectors taken are the ones a recording takes, the code\'s own first, and they find the element again', async () => onPage(async (page) => {
  for (const [l, n] of LOCATORS) {
    if (n !== 1 || l.frame) continue;
    const handle = await toPlaywright(page, l).elementHandle();
    const own = written(l)[0] ?? null;
    const got = await learn(page, handle, own);
    assert.ok(got && got.selectors.length >= 1 && got.selectors.length <= 7, JSON.stringify(l));
    assert.equal(got.frameChain, undefined);
    if (own) assert.equal(got.selectors[0], own, JSON.stringify(l));
    const again = await page.evaluate(([fn, s]) => { const r = new Function(`return ${fn}`)()({ selectors: s, attached: true, pin: true }); return r.found && r.strong; }, [resolveChainInPage.toString(), got.selectors]);
    assert.equal(again, true, JSON.stringify([l, got.selectors]));
    const same = await page.evaluate((el) => document[Symbol.for('qa.replay.pinned')] === el, handle);
    assert.equal(same, true, JSON.stringify([l, got.selectors]));
  }
  // A selector that names several elements is no use as the first of a chain.
  const first = await page.locator('.card').first().elementHandle();
  assert.notEqual((await learn(page, first, '.card')).selectors[0], '.card');
  // Nothing is left behind in the page.
  assert.deepEqual(await page.evaluate(() => Object.keys(window).filter(k => /qaExt|replayable/i.test(k))), []);
}));

test('an element inside a frame is taken with the way to its frame', async () => onPage(async (page) => {
  const handle = await toPlaywright(page, { label: 'Card number', frame: { title: 'Payment' } }).elementHandle();
  const got = await learn(page, handle, null);
  assert.equal(got.frameChain.length, 1);
  assert.equal(got.frameChain[0].name, 'pay');
  assert.ok(got.frameChain[0].selectors.length >= 1);
  assert.equal(got.frameChain[0].url, `${base}/frame`, 'the site and the path, nothing after them');
}));

test('when the code\'s locator is used, and when the selectors a run took', () => {
  const l = { css: '#a' };
  assert.equal(usesCode({ code: { locator: l } }), true);
  assert.equal(usesCode({ code: { locator: l, learned: ['#a'] }, locator_value_1: '#a' }), false);
  assert.equal(usesCode({ code: { locator: l, learned: ['#a'] } }), true, 'selectors somebody removed');
  assert.equal(usesCode({ code: { locator: l, always: true }, locator_value_1: '#a' }), true);
  assert.equal(usesCode({ code: { src: ['a.ts:1'] }, locator_value_1: 'body' }), false);
  assert.equal(usesCode({ locator_value_1: '#a' }), false);
  assert.equal(namesElement({ code: { locator: l } }), true);
  assert.equal(namesElement({ code: { src: [] } }), false);
  assert.equal(waitOf({}, 5000), 5000); assert.equal(waitOf({ code: { within: 30000 } }, 5000), 30000); assert.equal(waitOf({ code: { within: 1000 } }, 5000), 5000); assert.equal(waitOf({ code: { within: 9e9 } }, 5000), 120000);
  // A check that came from code has ten seconds at least; a recorded one its own time.
  assert.deepEqual([checkWaitOf({}, 5000), checkWaitOf({ code: null }, 3000), checkWaitOf({ code: {} }, 5000), checkWaitOf({ code: { within: 6000 } }, 5000), checkWaitOf({ code: { within: 30000 } }, 5000), checkWaitOf({ code: {} }, 15000)], [5000, 3000, 10000, 10000, 30000, 15000]);
  assert.deepEqual([openWaitOf({}, 3000), openWaitOf({ code: {} }, 3000), openWaitOf({ code: { within: 20000 } }, 3000)], [3000, 6000, 20000]);
});

test('the first one on the screen is taken; one that is not there, or not shown, is said', async () => onPage(async (page) => {
  const found = await findByCode(page, { code: { locator: { css: '.card', hasText: 'mug' }, key: 'k', shown: '.card with the text "mug"' } }, { timeoutMs: 600, state: 'attached' });
  assert.equal(found.locatorLog.learned.key, 'k');
  await assert.rejects(findByCode(page, { code: { locator: { css: '.card', hasText: 'mug' }, shown: 'the mug' } }, { timeoutMs: 600 }), /Element not found within 600ms with the code's own locator \(the mug\): it is on the page but not shown/);
  await assert.rejects(findByCode(page, { code: { locator: { role: 'button', name: 'Nope' }, shown: 'button "Nope"' } }, { timeoutMs: 400 }), /nothing on the page matches it/);
  await assert.rejects(findByCode(page, { code: { locator: { css: '[[' }, shown: '[[' } }, { timeoutMs: 400 }), /The code's own locator \(\[\[\) cannot be used: .*/);
  const many = await findByCode(page, { code: { locator: { css: '.add' }, shown: '.add' } }, { timeoutMs: 600 });
  assert.equal(await many.handle.evaluate(el => el.closest('li').dataset.id), '1');
  assert.equal(many.locatorLog.attempts[0].matches, 3);
}));

test('a page that goes away under the lookup is asked again, a locator that cannot be read is not', async () => {
  const asked = (message) => handlesOf({ locator: () => ({ elementHandles: async () => { throw new Error(message); } }) }, { css: '#a' }, { code: { shown: '#a' } });
  for (const passing of ['locator.elementHandles: Unable to adopt element handle from a different document', 'locator.elementHandles: Execution context was destroyed, most likely because of a navigation', 'Protocol error (DOM.describeNode): Cannot find context with specified id', 'Protocol error (DOM.describeNode): Could not find object with given id', 'Protocol error (DOM.resolveNode): No node with given id found']) assert.equal(await asked(passing), null, passing);
  await assert.rejects(asked('locator.elementHandles: Unexpected token "[" while parsing css selector "[["'), /The code's own locator \(#a\) cannot be used/);
});

test('a strict locator that finds several, shown or not, is refused as the code refuses it, until it finds one', async () => onPage(async (page) => {
  const strict = (locator, more = {}) => ({ code: { locator, key: 'k', shown: 'the cards', strict: true, ...more } });
  const refused = (n) => new RegExp(`^Error: The code's own locator \\(the cards\\) finds ${n} elements, and the code would refuse that: it has to find exactly one$`);
  await assert.rejects(findByCode(page, strict({ css: '.add' }), { timeoutMs: 400 }), (err) => { assert.match(String(err), refused(3)); assert.deepEqual(err.locatorLog.attempts.map(a => [a.outcome, a.matches]), [['mismatch', 3]]); return true; });
  await assert.rejects(findByCode(page, strict({ css: '[data-id="2"], [data-id="3"]' }), { timeoutMs: 400 }), refused(2), 'one is shown, the other is not');
  await assert.rejects(findByCode(page, strict({ css: '.add' }, { always: true }), { timeoutMs: 400, state: 'attached' }), refused(3));
  // One of several, as the code says which; one alone; and several once selectors are learned.
  for (const l of [{ css: '.add', nth: 1 }, { css: '.card', hasText: 'Straw hat' }]) assert.equal(await (await findByCode(page, strict(l), { timeoutMs: 400 })).handle.evaluate(el => el.closest('li').dataset.id), '2');
  assert.equal((await findElement(page, { ...strict({ css: '.add' }, { learned: ['.add'] }), locator_value_1: '.add' }, { timeoutMs: 400 })).selectorUsed, '.add');
  // Not for what is not shown, for how many there are, and for a list.
  await assertElementNotVisible(page, strict({ css: '.error, .card.gone' }, { always: true }));
  const body = { ...strict(undefined), locator_value_1: 'body' };
  await assertElementHas(page, { ...body, value: JSON.stringify({ rules: [{ kind: 'count', op: 'equals', value: 3, code: { css: '.card' } }] }) });
  await assertList(page, { ...body, value: JSON.stringify({ items: { code: { css: '.name' } }, rules: [{ kind: 'count', op: 'equals', value: 3 }] }) });
  // A page that is still changing: refused only when the time is up.
  await page.evaluate(() => setTimeout(() => document.querySelectorAll('[data-id="1"], [data-id="3"]').forEach(li => li.remove()), 500));
  assert.equal(await (await findByCode(page, strict({ css: '.add' }), { timeoutMs: 5000 })).handle.evaluate(el => el.closest('li').dataset.id), '2');
}));

// ── Whole tests, through the engine ──────────────────────────────────────────
let runs = 0;
const made = (steps, { framework = 'playwright', settings = {} } = {}) => {
  const { rows, lost } = compileSteps(steps, { habits: habitsOf(framework), settings: { BASE: base, ...settings } });
  assert.deepEqual(lost, []);
  return unrollBlocks(rows.map((r, i) => ({ id: `s${i + 1}`, ...r, pieces: undefined }))).actions;
};
const run = async (steps, { framework, variables = {}, engine, settings } = {}) => {
  const actions = made(steps, { framework, settings });
  return { actions, ...(await play(actions, { variables, engine })) };
};
const play = async (actions, { variables = {}, engine } = {}) => {
  const results = [];
  let status = null;
  await executeJob({ runId: `code-${++runs}`, actions, variables, figmaConfig: null, basicAuth: null, ...(engine ? { engine } : {}) }, { reporter: { stepResult: async (_r, x) => results.push(x), runStatus: async (_r, s) => { status = s; } }, slot: false });
  return { results, status, failed: results.filter(r => r.status === 'failed').map(r => `${r.sequence}: ${r.errorMessage}`) };
};
// What the platform does with a run's results: the selectors a step took become the step's.
const taught = (actions, results) => actions.map((a) => {
  const l = results.find(r => r.sequence === a.sequence && r.status !== 'failed')?.locatorLog?.learned;
  if (!l || l.key !== a.code?.key) return a;
  return { ...a, ...Object.fromEntries(l.selectors.map((s, i) => [`locator_value_${i + 1}`, s])), frame_chain: l.frameChain ?? null, ...(l.to ? { value: l.to } : {}), code: { ...a.code, learned: l.selectors } };
});

const STEPS = [
  { open: '{{BASE}}/' }, { check: 'address', is: '{{BASE}}/' }, { check: 'title', is: 'Shop' }, { check: 'title', contains: 'Sho' }, { check: 'shown', on: { role: 'heading', name: 'Products' } }, { check: 'text', on: { css: '#title' }, is: 'Products' }, { check: 'text', on: { css: '.note' }, is: 'Paid in full' }, { check: 'text', on: { css: '.note' }, contains: 'Paid', read: 'held' }, { check: 'text', on: { css: '.note' }, is: 'PAID IN FULL', read: 'shown' }, { check: 'text', on: { css: '#title' }, isNot: 'Cart' },
  { type: 'maya@shop.test', into: { label: 'Email address' } }, { check: 'value', on: { placeholder: 'you@shop.test' }, is: 'maya@shop.test' }, { check: 'value', on: { css: '[name=password]' }, empty: true }, { type: '{{PASSWORD}}', into: { label: 'Password' }, keys: true }, { tick: { role: 'checkbox', name: 'I accept the terms' } }, { check: 'ticked', on: { css: '[name=terms]' } }, { choose: 'Medium', from: { css: '#size' } }, { check: 'value', on: { css: '#size' }, is: 'm' }, { check: 'ticked', on: { css: 'option[value=m]' } }, { check: 'disabled', on: { role: 'button', name: 'Delete' } }, { check: 'enabled', on: { role: 'button', name: 'Save' } },
  { check: 'notShown', on: { text: 'Wrong password' } }, { press: 'Enter', on: { label: 'Email address' } }, { check: 'shown', on: { text: 'Wrong password' } },
  { check: 'count', on: { css: '.card' }, is: 3 }, { check: 'count', on: { role: 'listitem' }, is: 2 }, { check: 'count', on: { css: '.deep' }, is: 1 }, { check: 'count', on: { css: '.card', hasText: 'no such' }, is: 0 }, { check: 'list', items: { css: '.name' }, exactly: ['Linen shirt', 'Straw hat', 'Hidden mug'] }, { check: 'list', items: { css: '.card', visible: true }, of: '.name', exactly: ['Linen shirt', 'Straw hat'] }, { check: 'list', items: { css: '#size option' }, exactly: ['Small', 'Medium'] }, { check: 'value', on: { css: '[name=password]' }, empty: false }, { check: 'list', items: { css: '.price', in: { css: '.card' } }, sorted: 'descending', by: 'number' }, { check: 'list', items: { role: 'listitem' }, of: '.name', some: { contains: 'hat' } }, { check: 'list', items: { css: '.card' }, read: 'attribute:data-id', exactly: ['1', '2', '3'] },
  { remember: 'NAME', on: { css: '.name', nth: 1 } }, { click: { css: '.add', in: { css: '.card', hasText: '{{NAME}}' } } }, { check: 'text', on: { testId: 'badge', attr: 'data-test' }, is: '3' }, { check: 'shown', on: { text: 'Remove', in: { css: '.card', hasText: '{{NAME}}' } } }, { check: 'text', on: { testId: 'badge', attr: 'data-test' }, moreThan: 2 },
  { check: 'attribute', on: { role: 'link', name: 'Cart' }, name: 'href', is: '/cart' }, { check: 'attribute', on: { css: 'img' }, name: 'alt', matches: 'straw' }, { check: 'class', on: { css: '.btn', nth: 0 }, name: 'primary' }, { check: 'attribute', on: { css: '.btn', nth: 0 }, name: 'disabled', present: false },
  { ifShown: { css: '.error' }, steps: [{ click: { text: 'Deep button' } }] }, { ifShown: { css: '.banner' }, steps: [{ click: { css: '.banner .close' } }] }, { click: { css: '.banner .close' }, optional: true }, { hover: { title: 'Closes the panel' } }, { doubleClick: { alt: 'A straw hat' } },
  { type: '4242', into: { label: 'Card number', frame: { title: 'Payment' } } }, { click: { role: 'button', name: 'Pay now', frame: { css: 'iframe' } } }, { check: 'text', on: { css: '.done', frame: { name: 'x', css: '[name=pay]' } }, is: 'Paid 4242' }, { check: 'notShown', on: { css: '.refused', frame: { css: '[name=pay]' } } }, { check: 'textOnPage', text: 'Straw hat' }, { check: 'textNotOnPage', text: 'Sold out' }, { scroll: 'bottom' }, { scroll: 'top', in: { css: '.list' } }, { reload: true }, { check: 'text', on: { testId: 'badge', attr: 'data-test' }, is: '2' },
].map(s => JSON.parse(JSON.stringify(s).replace('"name":"x",', '')));

test('a test brought from code passes the first time, takes the selectors, and passes by them', async () => {
  const first = await run(STEPS, { variables: { PASSWORD: 'hunter2' } });
  assert.deepEqual(first.failed, []);
  assert.equal(first.status, 'completed');
  const skipped = first.results.filter(r => r.status === 'skipped').map(r => r.sequence);
  assert.deepEqual(skipped.map(n => first.actions[n - 1].code?.shown ?? first.actions[n - 1].action_type), ['.banner .close', '.banner .close'], 'the banner that is not there, and the step in its block');
  const steps = taught(first.actions, first.results);
  const learnable = steps.filter(a => a.code?.locator && !a.code.always && a.code.shown !== '.banner' && !skipped.includes(a.sequence));
  assert.deepEqual(learnable.filter(a => !a.code.learned).map(a => `${a.sequence} ${a.action_type} ${a.code.shown}`), []);
  // What depends on a value of the run, or is not there, is looked up every time.
  assert.ok(steps.filter(a => a.code?.always).every(a => !a.code.learned));
  // So is a check that names its element by a text or by its place, and any step that picks out one of several.
  const several = (l) => !!l && (l.hasText != null || l.has != null || l.nth != null || several(l.in) || several(l.frame));
  const located = steps.filter(a => a.code?.locator);
  assert.deepEqual(located.filter(a => !a.code.always && (several(a.code.locator) || several(a.code.to))).map(a => a.code.shown), []);
  assert.deepEqual(located.filter(a => a.code.always && !/^assert/.test(a.action_type) && !several(a.code.locator) && !several(a.code.to) && !JSON.stringify(a.code.locator).includes('{{')).map(a => a.code.shown), []);
  assert.ok(located.some(a => a.code.always && a.action_type === 'click') && located.some(a => a.code.always && /^assert/.test(a.action_type)) && located.some(a => a.code.learned));
  assert.ok(steps.filter(a => a.code?.always && /^assert-element-(?:visible|has)$/.test(a.action_type)).every(a => /"(?:text|hasText|has|nth|name|label|placeholder|alt|title)"|\{\{/.test(JSON.stringify(a.code.locator))));
  // A step inside a frame carries the way to its frame.
  assert.ok(steps.filter(a => a.code?.locator?.frame && a.code.learned).every(a => a.frame_chain?.length === 1));
  const second = await play(steps, { variables: { PASSWORD: 'hunter2' } });
  assert.deepEqual(second.failed, []);
  const byCode = second.results.filter(r => r.locatorLog?.byCode).map(r => r.sequence);
  assert.deepEqual(byCode.filter(n => !steps.find(a => a.sequence === n).code.always && !skipped.includes(n)), [], 'by code the second time');
  // Nothing of the password is in what the runs reported.
  assert.ok(!JSON.stringify([first.results, second.results]).includes('hunter2'));
});

// Each thing in the list has an id of its own, and the list comes in another order the second time.
const ORDERS = `<!doctype html><body><ul id="list"></ul><p id="out"></p><script>
const all = ['Hat', 'Shirt', 'Scarf']; if (location.search.includes('second')) all.reverse();
document.getElementById('list').innerHTML = all.map(n => '<li id="item-' + n + '"><span>' + n + '</span> <b>' + (location.search.includes('second') ? { Hat: 'new', Shirt: 'sale', Scarf: 'old' } : { Hat: 'old', Shirt: 'new', Scarf: 'sale' })[n] + '</b> <button id="buy-' + n + '">Buy</button></li>').join('');
document.addEventListener('click', (e) => { if (e.target.id) document.getElementById('out').textContent += e.target.id + ' '; });</script></body>`;
test('what a step picks out by its place, or by what it holds, is picked out again on every run', async () => {
  const steps = [{ open: '{{BASE}}/orders' }, { click: { css: 'li button', nth: 0 } }, { click: { css: 'button', in: { css: 'li', hasText: 'sale' } } }, { click: { css: 'button', in: { css: 'li', has: { text: 'new' } } } }];
  const first = await run([...steps, { check: 'text', on: { css: '#out' }, is: 'buy-Hat buy-Scarf buy-Shirt' }]);
  assert.deepEqual(first.failed, []);
  const again = taught(first.actions, first.results).map(a => ({ ...a, ...(a.url ? { url: a.url.replace('/orders', '/orders?second') } : {}), ...(a.action_type === 'assert-element-has' ? { value: a.value.replace('buy-Hat buy-Scarf buy-Shirt', 'buy-Scarf buy-Shirt buy-Hat') } : {}) }));
  assert.deepEqual((await play(again)).failed, []);
});

test('each check fails when what it says is not so', async () => {
  const wrong = [
    { check: 'shown', on: { text: 'Nope' } }, { check: 'notShown', on: { css: '#title' } }, { check: 'enabled', on: { role: 'button', name: 'Delete' } }, { check: 'disabled', on: { role: 'button', name: 'Save' } }, { check: 'ticked', on: { css: '[name=terms]' } }, { check: 'text', on: { css: '#title' }, is: 'products' }, { check: 'text', on: { css: '#title' }, isNot: 'Products' }, { check: 'text', on: { css: '#title' }, contains: 'products' }, { check: 'text', on: { css: '#title' }, notContains: 'Prod' }, { check: 'text', on: { css: '.note' }, is: 'PAID IN FULL' }, { check: 'text', on: { css: '.note' }, is: 'Paid in full', read: 'shown' }, { check: 'text', on: { css: '#title' }, empty: true },
    { check: 'value', on: { css: '[name=password]' }, empty: false }, { check: 'value', on: { css: '[name=password]' }, is: 'x' }, { check: 'value', on: { css: '#size' }, is: 'Small' }, { check: 'value', on: { css: '#email' }, is: 'x' }, { check: 'attribute', on: { css: '.nav' }, name: 'href', is: 'http://x/cart' }, { check: 'attribute', on: { css: '.nav' }, name: 'href', matches: '^/orders' }, { check: 'attribute', on: { css: '.nav' }, name: 'href', present: false }, { check: 'class', on: { css: '#title' }, name: 'big' }, { check: 'count', on: { css: '.card' }, is: 2 }, { check: 'count', on: { role: 'listitem' }, atLeast: 3 }, { check: 'count', on: { text: 'Straw hat' }, is: 0 }, { check: 'title', contains: 'shop' }, { check: 'address', contains: '/orders' }, { check: 'textOnPage', text: 'Sold out' }, { check: 'textNotOnPage', text: 'Straw hat' },
    { check: 'list', items: { css: '.name' }, exactly: ['Straw hat', 'Linen shirt'] }, { check: 'list', items: { css: '.price' }, sorted: 'ascending', by: 'number' }, { check: 'list', items: { role: 'listitem' }, every: { contains: 'shirt' } }, { check: 'list', items: { css: '.card' }, read: 'attribute:data-id', same: true }, { check: 'list', items: { css: '.name' }, every: { contains: 'linen' } }, { check: 'text', on: { css: '#title' }, moreThan: 3 }, { waitForAddress: '/orders' }, { check: 'focused', on: { css: '#email' } }, { check: 'style', on: { css: '#title' }, name: 'font-style', is: 'italic' },
  ];
  // Several in one run, as a run goes on after a step that failed; and several runs at once,
  // as each of them waits its ten seconds.
  const passed = await Promise.all([0, 1, 2, 3, 4, 5].map(async (k) => {
    const checks = wrong.filter((_, i) => i % 6 === k);
    const r = await run([{ open: '{{BASE}}/' }, ...checks]);
    return r.results.slice(1).filter(x => x.status !== 'failed').map(x => JSON.stringify(checks[x.sequence - 2]));
  }));
  assert.deepEqual(passed.flat(), []);
});

test('a framework that reads what is shown compares that, and an attribute as it means it', async () => {
  const r = await run([{ open: '{{BASE}}/' }, { check: 'text', on: { css: '.note' }, is: 'PAID IN FULL' }, { check: 'attribute', on: { css: '.nav' }, name: 'href', is: '{{BASE}}/cart' }, { check: 'attribute', on: { css: '.nav' }, name: 'href', is: '/cart' }, { check: 'attribute', on: { css: '.btn', nth: 1 }, name: 'disabled', is: 'true' }, { check: 'attribute', on: { css: '.btn', nth: 0 }, name: 'disabled', is: 'false' }, { type: 'a', into: { css: '#email' } }, { check: 'attribute', on: { css: '#email' }, name: 'value', is: 'a' }], { framework: 'selenium' });
  assert.deepEqual(r.failed, []);
  assert.equal(r.actions[6].typed, true);
});

// ── A box around a field ─────────────────────────────────────────────────────
// What Material UI and others draw: the test's attribute is on the box around the field.
const BOXES = `<!doctype html><body><div data-test="amount"><label for="m1">Amount</label><div><input id="m1" name="amount"></div></div>
<div data-test="note"><textarea name="note"></textarea><textarea aria-hidden="true" readonly tabindex="-1" style="visibility:hidden;position:absolute;height:0"></textarea></div>
<div data-test="size"><input name="filter"><select name="size"><option value="s">Small</option><option value="m">Medium</option></select></div>
<span data-test="terms"><input type="checkbox" name="terms" style="opacity:0"><svg width="9" height="9"></svg></span><div data-test="dark"><button role="switch" aria-checked="false" onclick="this.setAttribute('aria-checked', 'true')">Dark</button></div>
<div data-test="file"><input type="file" name="file" style="display:none" onchange="document.getElementById('got').textContent = this.files[0].name"><button>Choose a file</button></div>
<div data-test="rich"><button>Bold</button><div id="ed" contenteditable="true" style="min-height:20px"></div></div><div data-test="search"><input type="search" name="q"><input type="submit" value="Find"></div>
<label data-test="nick">Nickname <input name="nick"></label><label data-test="news"><input type="checkbox" name="news" style="display:none"> Newsletter</label><input data-test="plain" name="plain"><div data-test="late"></div>
<div data-test="two"><input name="from"><input name="to"></div><div data-test="empty"><p>Nothing to fill in</p></div><div data-test="unseen"><p>Not yet</p><input style="display:none"></div><p id="keys">0</p><p id="got"></p>
<script>for (const name of ['amount', 'nick']) document.querySelector('[name=' + name + ']').addEventListener('keyup', () => { document.getElementById('keys').textContent = Number(document.getElementById('keys').textContent) + 1; });
setTimeout(() => { const i = document.createElement('input'); i.name = 'late'; document.querySelector('[data-test=late]').append(i); }, 2500);</script></body>`;
const at = (t) => ({ testId: t, attr: 'data-test' });
test('a step about a field, done on the box its locator finds, is done on the one field in it, and takes that field\'s selectors', async () => {
  const fields = { amount: 'INPUT', note: 'TEXTAREA', size: 'SELECT', terms: 'INPUT', dark: 'BUTTON', file: 'INPUT', rich: 'DIV', search: 'INPUT', nick: 'INPUT', news: 'LABEL', plain: 'INPUT', late: 'INPUT' };
  const first = await run([{ open: '{{BASE}}/boxes' },
    { type: '12', into: at('amount'), keys: true }, { type: 'Thanks', into: at('note') }, { choose: 'Medium', from: at('size') }, { tick: at('terms') }, { tick: at('dark') }, { upload: ['a.pdf'], into: at('file') }, { type: 'Hello', into: at('rich'), keys: true }, { type: 'hat', into: at('search') }, { type: 'May', into: at('nick'), keys: true }, { tick: at('news') }, { type: 'p', into: at('plain') }, { type: 'l', into: at('late') },
    ...Object.entries({ amount: '12', note: 'Thanks', size: 'm', q: 'hat', nick: 'May', plain: 'p', late: 'l' }).map(([name, is]) => ({ check: 'value', on: { css: `[name=${name}]` }, is })),
    { check: 'ticked', on: { css: '[name=terms]' } }, { check: 'ticked', on: { css: '[name=news]' } }, { check: 'attribute', on: { css: '[role=switch]' }, name: 'aria-checked', is: 'true' }, { check: 'text', on: { css: '#ed' }, is: 'Hello' }, { check: 'text', on: { css: '#got' }, is: 'a.pdf' }, { check: 'text', on: { css: '#keys' }, is: '5' },
  ]);
  assert.deepEqual(first.failed, []);
  const steps = taught(first.actions, first.results);
  const second = await play(steps);
  assert.deepEqual(second.failed, []);
  assert.deepEqual(second.results.filter(r => r.locatorLog?.byCode), [], 'by the selectors the second time');
  await onPage(async (page) => {
    await page.waitForSelector('[name=late]');
    const taken = {};
    for (const a of steps.slice(1, 13)) taken[a.code.locator.testId] = await page.evaluate(([fn, s]) => { new Function(`return ${fn}`)()({ selectors: s, attached: true, pin: true }); return document[Symbol.for('qa.replay.pinned')]?.tagName; }, [resolveChainInPage.toString(), a.code.learned]);
    assert.deepEqual(taken, fields);
    const box = (t, field, how = {}) => findByCode(page, { code: { locator: at(t), key: 'k', shown: `data-test=${t}` } }, { timeoutMs: 300, field, ...how });
    await assert.rejects(box('two', 'fill'), /^Error: The code's own locator \(data-test=two\) finds a box with 2 fields in it/);
    await assert.rejects(box('empty', 'fill'), (err) => { assert.match(err.message, /^The code's own locator \(data-test=empty\) finds a box with no field in it/); assert.equal(err.locatorLog.attempts[0].outcome, 'mismatch'); return true; });
    for (const [t, field, how] of [['unseen', 'fill'], ['two', 'select'], ['two', 'check'], ['empty', 'upload', { state: 'attached' }]]) await assert.rejects(box(t, field, how), /finds a box with no field in it/, `${t} ${field}`);
    // A step that is about no field is about the box.
    assert.equal(await (await box('amount')).handle.evaluate(el => el.dataset.test), 'amount');
  }, '/boxes');
});

// ── Pages that are still moving ──────────────────────────────────────────────
const LATE = `<!doctype html><body><main><p class="spin">Loading…</p></main><script>setTimeout(() => { document.querySelector('main').innerHTML = '<button id="go" data-testid="go">Go</button>'; }, 1500); setTimeout(() => { const t = document.createElement('p'); t.className = 'toast'; t.textContent = 'Saved'; document.body.append(t); setTimeout(() => t.remove(), 4200); }, 1800); document.addEventListener('click', e => { if (e.target.id === 'go') { const p = document.createElement('p'); p.id = 'out'; p.textContent = 'went'; document.body.append(p); } });</script></body>`;
test('what arrives late is waited for; what takes its time to go is too', async () => {
  const r = await run([{ open: '{{BASE}}/late' }, { check: 'notShown', on: { text: 'Loading…' } }, { click: { testId: 'go' } }, { check: 'text', on: { css: '#out' }, is: 'went' }, { check: 'shown', on: { css: '.toast' } }, { check: 'notShown', on: { css: '.toast' } }]);
  assert.deepEqual(r.failed, []);
});

const REDRAW = `<!doctype html><body><div id="app"></div><script>let n = 0; const draw = () => { n++; document.getElementById('app').innerHTML = '<ul>' + ['a', 'b', 'c'].map(x => '<li><button class="pick">Pick ' + x + '</button></li>').join('') + '</ul>'; }; draw(); const t = setInterval(() => { draw(); if (n > 12) clearInterval(t); }, 120); document.addEventListener('click', e => { if (e.target.className === 'pick') { const p = document.createElement('p'); p.id = 'out'; p.textContent = 'Picked ' + e.target.textContent; document.body.append(p); } });</script></body>`;
test('a page that draws itself again and again is asked until it stands', async () => {
  const r = await run([{ open: '{{BASE}}/redraw' }, { click: { role: 'button', name: 'Pick b' } }, { check: 'text', on: { css: '#out' }, is: 'Picked Pick b' }]);
  assert.deepEqual(r.failed, []);
  const again = await play(taught(r.actions, r.results));
  assert.deepEqual(again.failed, []);
});

test('in a run: what is refused fails its step with the sentence, and the steps after it are run', async () => {
  const steps = (more) => made([{ open: '{{BASE}}/boxes' }, more, { check: 'title', is: '' }]).map((a, i) => (i === 1 ? { ...a, code: { ...a.code, strict: true } } : a));
  const refused = await Promise.all([{ type: 'x', into: at('two') }, { tick: at('empty') }, { click: { css: '[data-test]' } }, { drag: at('two'), to: { css: 'input' } }].map(async (s) => (await play(steps(s))).results.slice(1).map(r => r.errorMessage?.replace(/locator \([^)]*\)/, 'locator (…)').replace(/finds \d\d /, 'finds NN ') ?? r.status)));
  assert.deepEqual(refused, [
    ['The code\'s own locator (…) finds a box with 2 fields in it, so which one to type into is not known', 'passed'],
    ['The code\'s own locator (…) finds a box with no field in it, so there is nothing to tick', 'passed'],
    ['The code\'s own locator (…) finds NN elements, and the code would refuse that: it has to find exactly one', 'passed'],
    ['The code\'s own locator (…) finds NN elements, and the code would refuse that: it has to find exactly one', 'passed'],
  ]);
});

// Everything on it is as a check wants it only after 7.5 seconds.
const TENTH = `<!doctype html><body><h1 id="t">Loading</h1><input id="v"><a id="a" href="/old">Link</a><button id="b" disabled>Go</button><ul><li class="row">b</li></ul><p id="wait">Please wait</p>
<script>const el = (id) => document.getElementById(id); setTimeout(() => { el('t').textContent = 'Ready'; el('v').value = 'maya'; el('a').setAttribute('href', '/new'); el('b').disabled = false; const li = document.createElement('li'); li.className = 'row'; li.textContent = 'a'; document.querySelector('ul').append(li); el('wait').remove(); }, 7500);</script></body>`;
test('a check that came from code waits ten seconds for what it is about, a recorded one as long as it always did', async () => {
  const has = (sel, rule) => [assertElementHas, { locator_value_1: sel, value: JSON.stringify({ rules: [rule] }) }];
  const checks = {
    text: has('#t', { kind: 'text', op: 'equals', value: 'Ready' }), value: has('#v', { kind: 'value', op: 'equals', value: 'maya', of: 'raw' }), attribute: has('#a', { kind: 'attribute', name: 'href', op: 'equals', value: '/new' }), state: has('#b', { kind: 'state', name: 'enabled' }),
    count: has('body', { kind: 'count', op: 'equals', value: 2, selector: '.row' }), list: [assertList, { locator_value_1: 'ul', value: JSON.stringify({ items: { selector: '.row' }, rules: [{ kind: 'exact', values: ['b', 'a'] }] }) }],
    'values one by one': [assertList, { value: JSON.stringify({ each: [{ label: 'It', locators: ['#t'] }], rules: [{ kind: 'exact', values: ['Ready'] }] }) }], compare: [assertCompare, { value: JSON.stringify({ left: { kind: 'element', locators: ['#t'] }, op: 'equals', right: [{ kind: 'value', value: 'Ready' }], as: 'text' }) }],
    'is not shown': [assertElementNotVisible, { locator_value_1: '#wait' }], 'text not on the page': [assertTextNotVisible, { value: 'Please wait' }],
  };
  const judged = await Promise.all(Object.entries(checks).flatMap(([name, [check, action]]) => [null, { src: ['cart.spec.ts:4'] }].map(code => onPage(async (page) => `${name}${code ? ', from code' : ''}: ${await check(page, { ...action, ...(code ? { code } : {}) }).then(() => 'passed', () => 'failed')}`, '/tenth'))));
  assert.deepEqual(judged, Object.keys(checks).flatMap(name => [`${name}: failed`, `${name}, from code: passed`]));
});

// A page with a button that leads to another one, `after` milliseconds later.
const ONE = `<!doctype html><title>One</title><h1>One</h1><p class="who">Nobody</p><p class="ref"></p><ul><li class="item">a</li></ul><button id="go">Go</button><button id="stay">Stay</button><button id="draw">Draw</button><iframe title="Pay" srcdoc="<p class='in'>Frame one</p>"></iframe><script>const q = new URLSearchParams(location.search); document.getElementById('go').onclick = () => { setTimeout(() => { location.href = q.get('to'); }, Number(q.get('after'))); };
document.getElementById('draw').onclick = () => { setTimeout(() => { const h = document.createElement('h1'); h.textContent = 'Drawn'; document.querySelector('h1').replaceWith(h); }, 1500); };</script>`;
const TWO = `<!doctype html><title>Two</title><h1>Two</h1><p class="who">Maya</p><p class="ref">A-1023</p><ul><li class="item">a</li><li class="item">b</li></ul><button id="on" onclick="document.querySelector('.who').textContent = 'Pressed'">On</button><iframe title="Pay" srcdoc="<p class='in'>Frame two</p>"></iframe>`;
test('after a click of code nothing is waited for that does not come; what begins is, and the next step finds its element on the new page', async () => {
  const from = (after, to, steps) => run([{ open: `{{BASE}}/one?after=${after}&to=${encodeURIComponent(to)}` }, ...steps]);
  const go = { click: { css: '#go' } };
  // Most clicks lead nowhere: half a second, not three.
  const stay = await from(0, '/two', [{ click: { css: '#stay' } }, { press: 'Enter', on: { css: '#stay' } }, { check: 'text', on: { css: 'h1' }, is: 'One' }]);
  assert.deepEqual(stay.failed, []);
  for (const r of stay.results.slice(1, 3)) assert.ok(r.executionTimeMs < 2800, `step ${r.sequence} took ${r.executionTimeMs} ms`);
  // Asked for a moment after the click, and long in coming: the click ends on the new page.
  const slow = await from(150, '/two?ms=2000', [go, { remember: 'WHO', on: { css: '.who' } }, { check: 'title', is: 'Two' }]);
  assert.deepEqual(slow.failed, []);
  assert.ok(slow.results[1].executionTimeMs >= 2000, `the click took ${slow.results[1].executionTimeMs} ms`);
  assert.equal(slow.results[2].visualComparison.value, 'Maya', 'not what the page before it says');
  // Asked for later than that: the next step has begun on the old page, whose elements read alike.
  const late = await from(1500, '/two', [go, { check: 'text', on: { css: 'h1' }, is: 'Two' }, { click: { css: '#on' } }, { check: 'text', on: { css: '.who' }, is: 'Pressed' }]);
  assert.deepEqual(late.failed, []);
  assert.ok(late.results[1].executionTimeMs < 1500 + 2000, 'the click was not what waited');
  assert.deepEqual((await play(taught(late.actions, late.results))).failed, [], 'nor by the selectors that run took');
  // In a frame, which goes with its page: by the code's locator, and by the selectors.
  const inFrame = await from(1500, '/two', [go, { check: 'text', on: { css: '.in', frame: { title: 'Pay' } }, is: 'Frame two' }]);
  assert.deepEqual(inFrame.failed, []);
  const again = taught(inFrame.actions, inFrame.results);
  assert.equal(again[2].frame_chain.length, 1);
  assert.deepEqual((await play(again)).failed, []);
  const [count, kept, drawn] = await Promise.all([
    from(1500, '/two', [go, { check: 'count', on: { css: '.item' }, is: 2, src: 'cart.spec.ts:9' }]), from(1500, '/two', [go, { remember: 'REF', on: { css: '.ref' } }, { check: 'text', on: { css: '.ref' }, is: '{{REF}}' }]),
    // A page that draws the element anew is asked again as well, as the code asks.
    from(0, '/two', [{ click: { css: '#draw' } }, { check: 'text', on: { css: 'h1' }, is: 'Drawn' }]),
  ]);
  assert.deepEqual([count.failed, kept.failed, drawn.failed], [[], [], []]);
  assert.equal(kept.results[2].visualComparison.value, 'A-1023');
  // An answer without a page: there is nothing to wait for.
  const nothing = await from(100, '/nothing', [go, { check: 'title', is: 'One' }]);
  assert.deepEqual(nothing.failed, []);
  assert.ok(nothing.results[1].executionTimeMs < 4000, `the click took ${nothing.results[1].executionTimeMs} ms`);
});

const DIALOGS = `<!doctype html><body><button id="d" onclick="document.getElementById('o').textContent = confirm('Delete the order #12?') ? 'deleted' : 'kept'">Delete</button><button id="n" onclick="document.getElementById('o').textContent = prompt('Your name?')">Name</button><p id="o"></p><div id="drag" draggable="true" style="width:60px;height:40px;background:#ddd">Drag</div><div id="drop" style="width:200px;height:100px;background:#eee">Drop</div><script>const dr = document.getElementById('drop'); dr.ondragover = e => e.preventDefault(); dr.ondrop = e => { e.preventDefault(); dr.textContent = 'Dropped'; };</script></body>`;
test('dialogs of any kind, what they say, and a drag whose target the code names', async () => {
  const r = await run([{ open: '{{BASE}}/dialogs' }, { click: { css: '#d' } }, { dialog: 'accept', says: 'Delete the order' }, { check: 'text', on: { css: '#o' }, is: 'deleted' }, { click: { css: '#d' } }, { dialog: 'dismiss' }, { check: 'text', on: { css: '#o' }, is: 'kept' }, { click: { role: 'button', name: 'Name' } }, { dialog: 'accept', enter: 'Maya' }, { check: 'text', on: { css: '#o' }, is: 'Maya' }, { drag: { text: 'Drag', exact: true }, to: { text: 'Drop', exact: true } }, { check: 'text', on: { css: '#drop' }, is: 'Dropped' }]);
  assert.deepEqual(r.failed, []);
  const steps = taught(r.actions, r.results);
  const drag = steps.find(a => a.action_type === 'drag');
  assert.ok(drag.code.learned && drag.value, 'the target\'s selector is taken too');
  assert.deepEqual((await play(steps)).failed, []);
  const wrong = await run([{ open: '{{BASE}}/dialogs' }, { click: { css: '#d' } }, { dialog: 'accept', says: 'Cancel the order' }, { click: { css: '#d' } }, { dialog: 'accept', kind: 'alert' }]);
  assert.deepEqual(wrong.failed.map(f => f.replace(/^\d+: /, '')), ['The dialog should say “Cancel the order”, but it says “Delete the order #12?”', 'Expected an alert dialog after the previous step, but a confirm dialog appeared']);
});

test('a dialog no step is about is accepted in a run whose steps say so, as Cypress does; a dialog step decides for its own', async () => {
  const steps = (first) => made([{ open: '{{BASE}}/dialogs' }, { click: { css: '#d' } }, { check: 'text', on: { css: '#o' }, is: first }, { click: { css: '#d' } }, { dialog: 'dismiss' }, { check: 'text', on: { css: '#o' }, is: 'kept' }, { click: { css: '#d' } }, { dialog: 'accept' }, { check: 'text', on: { css: '#o' }, is: 'deleted' }, { click: { css: '#n' } }, { check: 'text', on: { css: '#o' }, empty: true }]);
  // Any step of the run may say it; a prompt nobody answers stays unanswered.
  const cypress = steps('deleted').map((a, i) => (i === 5 ? { ...a, code: { ...a.code, dialogs: 'accept' } } : a));
  assert.deepEqual([(await play(cypress)).failed, (await play(steps('kept'))).failed], [[], []]);
});

test('each of them is shown: at least one, none hidden, waited for, and never by what a run has taken', async () => {
  const [each] = made([{ check: 'shown', on: { css: '.x' }, each: true }]).slice(-1);
  assert.deepEqual([each.action_type, each.code.each, each.code.always], ['assert-element-visible', true, true]);
  const ask = (page, css, ms = 400) => everyShown(page, { ...each, code: { ...each.code, locator: { css }, shown: `css "${css}"` } }, ms).then(() => null, e => e.message);
  await onPage(async (page) => {
    const soon = (a) => ({ ...a, code: { ...a.code, within: undefined } });
    const said = async (css) => { const t = Date.now(); const r = await assertElementVisible(page, soon({ ...each, code: { ...each.code, locator: { css }, shown: `css "${css}"` } })).then(() => null, e => e.message); return [r, Date.now() - t]; };
    assert.equal((await said('.list .price[class]:not(li.gone *)'))[0], null, 'two prices that are shown');
    assert.match((await said('.card .price'))[0], /^The code's own locator \(css "\.card \.price"\) finds 3 elements, and 1 of them is not shown: each of them should be$/);
    assert.match((await said('.nowhere'))[0], /^Element not found within \d+ms with the code's own locator \(css "\.nowhere"\): nothing on the page matches it$/);
    // What is still hidden is waited for.
    await page.evaluate(() => setTimeout(() => document.querySelector('.card.gone').classList.remove('gone'), 1200));
    assert.equal((await said('.card .price'))[0], null);
    await page.evaluate(() => { document.body.innerHTML = '<i>x</i>'.repeat(501); });
    assert.match(await ask(page, 'i'), /finds 501 elements, and at most 500 can be looked at/);
  });
});

test('a field that something covers is refused where the code clicks into it first, and a slash at the end of a path counts where the code compares it', async () => {
  const cover = () => `(() => { const c = document.createElement('div'); c.id = 'cover'; c.style.cssText = 'position:fixed;inset:0;background:#fff;z-index:9'; document.body.append(c); })()`;
  await onPage(async (page) => {
    const [fill] = made([{ type: 'x@y.z', into: { css: '#email' } }], { framework: 'cypress' });
    assert.equal(fill.code.uncovered, true);
    await handleFill(page, fill); assert.equal(await page.inputValue('#email'), 'x@y.z');
    await page.evaluate(cover());
    await assert.rejects(handleFill(page, { ...fill, value: 'again' }), /intercepts pointer events|Timeout/); assert.equal(await page.inputValue('#email'), 'x@y.z', 'nothing was typed');
    // A recorded step, and one of a framework that types without a click, do as ever.
    await handleFill(page, { ...fill, value: 'other', code: { ...fill.code, uncovered: undefined } }); assert.equal(await page.inputValue('#email'), 'other');
  });
  await onPage(async (page) => {
    const wait = (value, exactPath) => handleWaitForUrl(page, { value, code: { exactPath } }, { timeoutMs: 250 }).then(() => true, () => false);
    await page.evaluate(() => history.pushState({}, '', '/cart/?a=b#c'));
    assert.deepEqual([await wait('/cart', true), await wait('/cart/', true), await wait('/cart', false)], [false, true, true]);
    await page.evaluate(() => history.pushState({}, '', '/'));
    assert.deepEqual([await wait('/', true), await wait('/cart', true)], [true, false]);
  });
});

test('a value the run remembered, used before it is known, is refused by name', async () => {
  const r = await run([{ open: '{{BASE}}/' }, { click: { css: '.card', hasText: '{{NOBODY}}' } }]);
  assert.deepEqual(r.failed, ['2: Variable {{NOBODY}} is not defined for this run']);
});

for (const [name, engine] of [['firefox', firefox], ['webkit', webkit]]) {
  const there = (() => { try { return !!engine.executablePath() && process.env.CI !== 'true'; } catch { return false; } })();
  test(`the same in ${name}`, { skip: !there && `${name} is not installed` }, async (t) => {
    let b; try { b = await engine.launch(); await b.close(); } catch { t.skip(`${name} is not installed`); return; }
    const r = await run(STEPS, { variables: { PASSWORD: 'hunter2' }, engine: name });
    assert.deepEqual(r.failed, []);
    assert.deepEqual((await play(taught(r.actions, r.results), { variables: { PASSWORD: 'hunter2' }, engine: name })).failed, []);
  });
}
