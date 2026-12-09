// What a step that came from code does as its framework does it (2026-12-05, corpus round of
// 2026-12-04), read from that step alone: typed over what a field holds, the keys of a date
// pressed into a date field, a drag in several moves let go at a place, and a visit that fails on
// a page that answers 400 or more. Recorded steps, and steps without the words, do as before.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium } from 'playwright';
import { handleFill, handleDrag, handleNavigate, TYPE_KEYS_MAX } from './actionHandlers.js';
import { executeJob } from './testExecutor.js';

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });
async function onPage(html, work) {
  const page = await browser.newPage();
  try { await page.setContent(html); return await work(page); } finally { await page.close(); }
}
const code = (css, more = {}) => ({ locator: { css }, key: 'k', shown: css, always: true, ...more });

// ── Typed over what the field holds ──────────────────────────────────────────
// A form (react-datepicker of demoqa.com, reduced) that goes away when its field is ever empty.
const FORM = `<form id="f"><input id="dob" type="text" value="05 Dec 2026"><textarea id="ta">old one
old two</textarea><div id="rich" contenteditable="true">old rich</div></form>
<script>window.empties = 0; window.keys = 0;
document.addEventListener('keydown', () => { window.keys++; }, true);
document.addEventListener('input', (e) => { const v = 'value' in e.target ? e.target.value : e.target.textContent; if (v === '') { window.empties++; document.getElementById('f')?.remove(); } }, true);</script>`;
const fill = (css, value, more = {}) => ({ id: 'a', sequence: 1, action_type: 'fill', value, typed: true, code: code(css, { how: { existing: 'typedOver' } }), ...more });
const formLeft = (page) => page.evaluate(() => ({ form: !!document.getElementById('f'), empties: window.empties, keys: window.keys }));

test('typed over: the old text is selected and the first key takes its place, so the field is never empty', async () => {
  await onPage(FORM, async (page) => {
    await handleFill(page, fill('#dob', '03 Dec 2026'));
    assert.deepEqual(await formLeft(page), { form: true, empties: 0, keys: 11 }, 'the page stayed, and each character was a key');
    assert.equal(await page.inputValue('#dob'), '03 Dec 2026', 'not "05 Dec 202603 Dec 2026"');
    await handleFill(page, fill('#ta', 'new'));
    assert.equal(await page.inputValue('#ta'), 'new');
    await handleFill(page, fill('#rich', 'new rich'));
    assert.equal(await page.textContent('#rich'), 'new rich');
    // A long text: its head replaces everything in one go, the rest is typed.
    const long = 'x'.repeat(TYPE_KEYS_MAX + 37) + 'END';
    await handleFill(page, fill('#ta', long));
    assert.equal(await page.inputValue('#ta'), long);
    assert.equal((await formLeft(page)).empties, 0);
  });
});

test('without the word, a typed fill empties the field first as before, recorded or from code', async () => {
  for (const step of [{ code: code('#dob') }, { code: null, locator_value_1: '#dob' }]) {
    await onPage(FORM, async (page) => {
      await handleFill(page, fill('#dob', '03 Dec 2026', step)).catch(() => {});
      const left = await formLeft(page);
      assert.deepEqual([left.form, left.empties], [false, 1], JSON.stringify(step));
    });
  }
});

// ── The keys of a date ───────────────────────────────────────────────────────
const DATES = `<input id="d" type="date"><input id="d2" type="date" style="width:300px"><input id="t" type="time"><input id="dt" type="datetime-local">
<script>window.seen = []; for (const t of ['keydown', 'input']) document.addEventListener(t, (e) => window.seen.push(e.type + (e.key ? ':' + e.key : '') + (e.isTrusted ? '' : ' (script)')), true);</script>`;
// A step from code written with the word (compile.js habitsOf `dateKeys`, a file of the kit that knows it).
const date = (css, value, more = {}) => ({ id: 'a', sequence: 1, action_type: 'fill', value, typed: true, code: code(css, { how: { dateKeys: true } }), ...more });
const seen = (page) => page.evaluate(() => { const s = window.seen; window.seen = []; return s; });

test('from code, the keys of a date that no value takes are pressed into the field, part by part', async () => {
  await onPage(DATES, async (page) => {
    await handleFill(page, date('#d', '05-06-2026'));
    // Which part comes first is the browser's, after the computer that runs it (not BROWSER_LOCALE).
    assert.ok(['2026-06-05', '2026-05-06'].includes(await page.inputValue('#d')), await page.inputValue('#d'));
    const keys = (await seen(page)).filter(e => e.startsWith('keydown'));
    assert.deepEqual(keys, [...'05-06-2026'].map(k => `keydown:${k}`), 'each a key of the browser\'s own, none made by a script');
    // A field that has the focus in another part (a click before) is given it anew: the keys start in its first part.
    await page.click('#d2', { position: { x: 80, y: 5 } });
    await handleFill(page, date('#d2', '05-06-2026'));
    assert.equal(await page.inputValue('#d2'), await page.inputValue('#d'));
    // A time: hours, minutes, and the half of the day where the control has one.
    await handleFill(page, date('#t', '0930AM'));
    assert.equal(await page.inputValue('#t'), '09:30');
  });
});

test('a date in the form a value takes is set in one go, also from code and typed: no key', async () => {
  await onPage(DATES, async (page) => {
    for (const [css, value, want] of [['#d', '2026-11-24', '2026-11-24'], ['#d', ' 2026-06-05 ', '2026-06-05'], ['#t', '09:30:15', '09:30:15'], ['#dt', '2026-06-05T09:30:15', '2026-06-05T09:30:15']]) {
      await seen(page);
      await handleFill(page, date(css, value));
      assert.equal(await page.inputValue(css), want);
      assert.equal((await seen(page)).some(e => e.startsWith('keydown')), false, `${value}: no key`);
    }
    // Recorded (the recorder keeps the field's value), so is set in one go.
    await handleFill(page, date('#d', '2026-11-25', { code: null, locator_value_1: '#d' }));
    assert.equal(await page.inputValue('#d'), '2026-11-25');
  });
});

test('a date out of form still fails where it did: recorded, set in one go by the code, typed by Cypress, or saved from code without the word', async () => {
  await onPage(DATES, async (page) => {
    // The last: a typed step from a Selenium file of 2026-12-04, as it is stored (no word in it).
    for (const step of [{ code: null, locator_value_1: '#d' }, { typed: false }, { code: code('#d', { uncovered: true }) }, { code: code('#d', { how: { dateKeys: true }, uncovered: true }) }, { code: { locator: { css: '#d' }, key: 'k', shown: '#d', src: ['steps.py:44'] } }]) {
      await assert.rejects(handleFill(page, date('#d', '05-06-2026', step)), /^Error: This date field takes a date written 2026-12-05/, JSON.stringify(step));
      assert.equal(await page.inputValue('#d'), '');
    }
  });
});

// ── A drag in several moves, let go at a place ───────────────────────────────
// Two lists that follow the mouse (Angular CDK's, reduced): the first move past 5 pixels takes
// hold, a later move takes the list and the place under the pointer, the button let go drops.
const LISTS = `<style>body{margin:0} ul{width:220px;margin:30px;padding:0;list-style:none;border:1px solid #000} li{height:30px;line-height:30px;border-bottom:1px solid #ccc}</style>
<ul id="a"><li>Get to work</li><li>Pick up groceries</li></ul>
<ul id="b"><li>Get up</li><li>Brush teeth</li><li>Take a shower</li></ul>
<div id="src" draggable="true" style="width:80px;height:30px;background:#ddd">Drag me</div><div id="dst" style="width:200px;height:60px;background:#eee">Drop here</div>
<script>let held = null, from = null, moved = false, over = null; window.drops = [];
document.addEventListener('mousedown', (e) => { const li = e.target.closest('#a li, #b li'); if (li) { held = li; from = [e.clientX, e.clientY]; moved = false; over = null; } });
document.addEventListener('mousemove', (e) => { if (!held) return; if (!moved) { moved = Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 5; return; } const list = document.elementsFromPoint(e.clientX, e.clientY).find(n => n.tagName === 'UL'); over = list ? { list, y: e.clientY } : null; });
document.addEventListener('mouseup', () => { if (held && moved && over) { const rest = [...over.list.children].filter(c => c !== held); over.list.insertBefore(held, rest.find(c => { const r = c.getBoundingClientRect(); return over.y < r.top + r.height / 2; }) || null); } held = null; });
src.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/plain', 'hello'));
dst.addEventListener('dragover', (e) => e.preventDefault()); dst.addEventListener('drop', (e) => { e.preventDefault(); window.drops.push(e.dataTransfer.getData('text/plain')); });</script>`;
const drag = (how, more = {}) => ({ id: 'a', sequence: 1, action_type: 'drag', value: null, code: { locator: { css: '#a li:nth-child(1)' }, to: { css: '#b' }, key: 'k', shown: 'x', always: true, ...(how ? { how } : {}) }, ...more });
const listB = (page) => page.$$eval('#b li', (l) => l.map(x => x.textContent));

test('a drag from code moves the mouse as often as the code does, and lets go where it says', async () => {
  // In one move the list never takes the entry (the run of cy-js-multisite: the step passed, the entry did not arrive).
  await onPage(LISTS, async (page) => { await handleDrag(page, drag(null)); assert.deepEqual(await listB(page), ['Get up', 'Brush teeth', 'Take a shower']); });
  await onPage(LISTS, async (page) => { await handleDrag(page, drag({ moves: 2 })); assert.ok((await listB(page)).includes('Get to work')); });
  await onPage(LISTS, async (page) => { await handleDrag(page, drag({ moves: 2, at: { x: 10, y: 10 } })); assert.deepEqual(await listB(page), ['Get to work', 'Get up', 'Brush teeth', 'Take a shower'], 'at the top left corner of the list: first'); });
  await onPage(LISTS, async (page) => { await handleDrag(page, drag({ moves: 2, at: 'bottom' })); assert.deepEqual(await listB(page), ['Get up', 'Brush teeth', 'Take a shower', 'Get to work'], 'at its bottom: last'); });
  // Once a run has taken selectors for it, it is found by them, and still dragged the code's way.
  await onPage(LISTS, async (page) => {
    await handleDrag(page, drag({ moves: 2, at: { x: 10, y: 10 } }, { locator_value_1: '#a li:nth-child(1)', value: '#b', code: { ...drag(null).code, always: undefined, learned: ['#a li:nth-child(1)'], how: { moves: 2, at: { x: 10, y: 10 } } } }));
    assert.deepEqual(await listB(page), ['Get to work', 'Get up', 'Brush teeth', 'Take a shower']);
  });
  // A drag the browser itself carries (dragstart, drop) is dropped once, with its data, after ten moves.
  await onPage(LISTS, async (page) => {
    await handleDrag(page, { ...drag({ moves: 10 }), code: { locator: { css: '#src' }, to: { css: '#dst' }, key: 'k', shown: 'x', always: true, how: { moves: 10 } } });
    assert.deepEqual(await page.evaluate(() => window.drops), ['hello']);
  });
});

test('a drag that does not say how calls Playwright\'s drag as before, word for word', async () => {
  const calls = [];
  const source = { first: () => source, isVisible: async () => true, dragTo: async (target, opts) => calls.push(opts) };
  const target = { first: () => target, isVisible: async () => true, evaluate: async () => ({ w: 100, h: 50 }) };
  const page = { locator: (s) => (s === '#drop-zone' ? target : source), waitForTimeout: async () => {} };
  await handleDrag(page, { locator_value_1: '#drag-handle', value: '#drop-zone' });
  await handleDrag(page, { locator_value_1: '#drag-handle', value: '#drop-zone', code: { locator: { css: '#drag-handle' }, to: { css: '#drop-zone' }, key: 'k', learned: ['#drag-handle'] } });
  await handleDrag(page, { locator_value_1: '#drag-handle', value: '#drop-zone', code: { locator: { css: '#drag-handle' }, to: { css: '#drop-zone' }, key: 'k', learned: ['#drag-handle'], how: { moves: 3, at: 'bottomRight' } } });
  assert.deepEqual(calls, [{ timeout: 10000 }, { timeout: 10000 }, { timeout: 10000, targetPosition: { x: 99, y: 49 }, steps: 3 }]);
});

// ── A visit that fails on an answer of 400 or more ───────────────────────────
let server, base;
before(async () => {
  server = http.createServer((q, r) => {
    if (q.url === '/missing') { r.writeHead(404, { 'Content-Type': 'text/html' }); r.end('<h1 id="h">Not here</h1>'); return; }
    if (q.url === '/moved') { r.writeHead(302, { Location: '/broken' }); r.end(); return; }
    if (q.url === '/broken') { r.writeHead(500, { 'Content-Type': 'text/html' }); r.end('<h1 id="h">Broken</h1>'); return; }
    r.writeHead(200, { 'Content-Type': 'text/html' }); r.end('<h1 id="h">Shop</h1>');
  });
  await new Promise(r => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
});
after(() => server?.close());
const visit = (path, status = 'ok') => ({ action_type: 'navigate', url: base + path, value: 'fresh', code: { dialogs: 'accept', ...(status ? { status } : {}) } });

test('a visit from Cypress fails when the page answers 400 or more, the last answer after redirects; the error page stays', async () => {
  const page = await browser.newPage();
  try {
    await assert.rejects(handleNavigate(page, visit('/missing')), /^Error: The page answered 404\. In the code this fails the test\.$/);
    assert.equal(page.url(), `${base}/missing`, 'not sent to about:blank: its picture shows what answered');
    assert.equal(await page.textContent('#h'), 'Not here');
    await assert.rejects(handleNavigate(page, visit('/moved')), /The page answered 500\./);
    await handleNavigate(page, visit('/'));
    // A move inside the page answers nothing, and is not judged.
    await handleNavigate(page, visit('/#cart'));
    // The same visits without the habit pass, as a recorded "Go to" always did.
    for (const p of ['/missing', '/moved']) await handleNavigate(page, visit(p, null));
    await handleNavigate(page, { action_type: 'navigate', url: `${base}/missing`, value: null });
  } finally { await page.close(); }
});

test('in a run, the step of the visit fails with the sentence and the steps after it go on', async () => {
  const results = [];
  const steps = [visit('/missing'), { action_type: 'assert-text-visible', value: 'Not here' }, { ...visit('/missing', null), url: `${base}/missing?again` }];
  await executeJob({ runId: 'habits-1', actions: steps.map((s, i) => ({ id: String(i), sequence: i + 1, ...s })), variables: {}, figmaConfig: null, basicAuth: null }, { reporter: { stepResult: async (_r, x) => results.push(x), runStatus: async () => {} }, slot: false });
  assert.deepEqual(results.map(r => `${r.sequence}:${r.status}`), ['1:failed', '2:passed', '3:passed']);
  assert.equal(results[0].errorMessage, 'The page answered 404. In the code this fails the test.');
});

test('the answer is read only for a step that has the habit, and only a page\'s own answer counts', async () => {
  const page = (answer) => { const p = { went: [], url: () => 'https://x.test/', goto: async (u) => { p.went.push(u); return u === 'about:blank' ? null : answer; }, waitForLoadState: async () => {} }; return p; };
  const at = (status) => (status == null ? null : { status: () => status });
  const step = (status) => ({ url: 'https://x.test/a', value: 'fresh', code: { status } });
  const failed = page(at(404));
  await assert.rejects(handleNavigate(failed, step('ok')), /answered 404/);
  assert.deepEqual(failed.went, ['https://x.test/a'], 'the error page is not wiped before its picture');
  for (const [answer, s] of [[at(200), 'ok'], [at(304), 'ok'], [at(399), 'ok'], [null, 'ok'], [at(404), undefined], [at(500), 'any']]) await handleNavigate(page(answer), step(s));
});
