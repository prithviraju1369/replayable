// APP-SIDE.md 10a to 10d and 12 (2026-12-06), in the engine of desktop app 1.1.39: what a recording
// will hold in plain step fields (typing over, where a drag took hold and let go, dropped files,
// "shown" a person can see) and a scroll by a distance. Each step of today, without the mark, does
// exactly what it did; that is tested next to each.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { handleFill, handleDrag, handleDragOffset, handleUpload, handleScroll, dragPointOf, droppedOf, scrollByOf, DRAG_OUTSIDE_WINDOW, SCROLL_BY_INCOMPLETE } from './actionHandlers.js';
import { assertElementHas } from './assertHandlers.js';
import { evaluateElementRules, elementFailureMessage, factOptionsOf, ruleWords } from './elementFacts.js';

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });
const onPage = async (html, fn) => { const page = await browser.newPage(); try { await page.setContent(html); return await fn(page); } finally { await page.close(); } };

// ── 10a. Typing over what a field holds ──
// A quantity field that shows 1 and a page that answers every change of it, as demoqa's form did
// (it went away when the field was empty).
const QTY = `<input id="qty" type="text" value="1"><script>window.values = []; qty.addEventListener('input', () => values.push(qty.value));</script>`;
const fill = (more) => ({ id: 'a', sequence: 1, action_type: 'fill', locator_value_1: '#qty', value: '3', ...more });

test('a typed fill marked typed over never empties the field on the way; one without the mark empties it first, as before', async () => {
  const over = await onPage(QTY, async (page) => { await handleFill(page, fill({ typed: true, typed_over: true })); return [await page.inputValue('#qty'), await page.evaluate(() => window.values)]; });
  assert.deepEqual(over, ['3', ['3']], 'the key takes the place of what was selected');
  const today = await onPage(QTY, async (page) => { await handleFill(page, fill({ typed: true })); return [await page.inputValue('#qty'), await page.evaluate(() => window.values)]; });
  assert.deepEqual(today, ['3', ['', '3']], 'emptied, then typed');
  // The mark means something only with `typed`: a fill set in one go stays one.
  const oneGo = await onPage(QTY, async (page) => { await handleFill(page, fill({ typed: false, typed_over: true })); return page.evaluate(() => window.values); });
  assert.deepEqual(oneGo, ['3']);
});

// ── 10b. Where a drag takes hold and lets go ──
const BOARD = `<style>body { margin: 0 } #card { position: absolute; left: 20px; top: 20px; width: 100px; height: 40px; background: #ccc }
#list { position: absolute; left: 200px; top: 20px; width: 200px; height: 200px; background: #eee }</style>
<div id="card">Card</div><div id="list">List</div>
<script>window.at = {}; const rel = (el, e) => { const r = el.getBoundingClientRect(); return [Math.round(e.clientX - r.left), Math.round(e.clientY - r.top)]; };
card.addEventListener('mousedown', e => { at.down = rel(card, e); }); document.addEventListener('mouseup', e => { at.up = rel(list, e); });</script>`;
const drag = (more) => ({ id: 'd', sequence: 1, action_type: 'drag', locator_value_1: '#card', value: '#list', ...more });
const offset = (more) => ({ id: 'o', sequence: 1, action_type: 'drag-offset', locator_value_1: '#card', value: JSON.stringify({ deltaX: 60, deltaY: 0 }), ...more });
const where = (step, handler) => onPage(BOARD, async (page) => { await handler(page, step); return page.evaluate(() => window.at); });

test('a drag with where the person took hold and let go does the same; one recorded without it goes middle to middle', async () => {
  assert.deepEqual(await where(drag({ click_point: { x: 0.1, y: 0.25, to: { x: 0.5, y: 0.05 } } }), handleDrag), { down: [10, 10], up: [100, 10] });
  assert.deepEqual(await where(drag({ click_point: { x: 0.1, y: 0.25 } }), handleDrag), { down: [10, 10], up: [100, 100] }, 'taken hold where recorded, let go in the middle');
  assert.deepEqual(await where(drag(), handleDrag), { down: [50, 20], up: [100, 100] });
  // At the very edge a spot is kept a pixel inside, so the press is on the thing itself.
  assert.deepEqual(await where(drag({ click_point: { x: 1, y: 0, to: { x: 0, y: 1 } } }), handleDrag), { down: [99, 1], up: [1, 199] });
  // The code's own place to let go wins over the recording's.
  assert.deepEqual(await where(drag({ click_point: { x: 0.1, y: 0.25, to: { x: 0.5, y: 0.05 } }, code: { how: { at: 'bottom' } } }), handleDrag).then(a => a.down), [10, 10]);
});

test('a drag by a distance presses where the person pressed; recorded without it, in the middle', async () => {
  assert.deepEqual((await where(offset({ click_point: { x: 0.9, y: 0.5 } }), handleDragOffset)).down, [90, 20]);
  assert.deepEqual((await where(offset(), handleDragOffset)).down, [50, 20]);
});

// A slider further down the page than the window shows (review 2026-12-06, AE-1). The mouse presses
// at a place in the window: pressed outside it, nothing took hold, nothing moved and the step passed.
const FAR = `<style>body { margin: 0; height: 3000px } #handle { position: absolute; left: 100px; top: 1500px; width: 100px; height: 40px; background: #ccc }
#tall { position: absolute; left: 300px; top: 1500px; width: 100px; height: 400px; background: #ddd }
#off { position: fixed; left: -400px; top: 100px; width: 100px; height: 40px; background: #eee }</style>
<div id="handle">Handle</div><div id="tall">Tall</div><div id="off">Off</div>
<script>window.seen = []; let from = null;
for (const el of [handle, tall, off]) el.addEventListener('mousedown', e => { const r = el.getBoundingClientRect(); from = e.clientX; seen.push(el.id + ' down at ' + Math.round(e.clientX - r.left) + ',' + Math.round(e.clientY - r.top)); });
document.addEventListener('mouseup', e => { seen.push(from == null ? 'up' : 'up after ' + Math.round(e.clientX - from)); });</script>`;
const far = (more) => ({ id: 'f', sequence: 1, action_type: 'drag-offset', locator_value_1: '#handle', value: JSON.stringify({ deltaX: 50, deltaY: 0 }), ...more });
const dragFar = (step, scrollTo = 0) => onPage(FAR, async (page) => {
  await page.evaluate((y) => window.scrollTo(0, y), scrollTo);
  const err = await handleDragOffset(page, step).then(() => null, e => e);
  return { err, ...(await page.evaluate(() => ({ seen, y: Math.round(window.scrollY) }))) };
});

test('a drag by a distance of something further down the page scrolls to it first, so the press takes hold of it', async () => {
  const middle = await dragFar(far());
  assert.equal(middle.err, null);
  assert.deepEqual(middle.seen, ['handle down at 50,20', 'up after 50'], 'pressed on the handle, in its middle, and moved by the distance');
  assert.ok(middle.y > 0, 'the page was scrolled to it');
  // Where the person pressed, when the recording kept it.
  const pressed = await dragFar(far({ click_point: { x: 0.1, y: 0.5 } }));
  assert.deepEqual([pressed.err, pressed.seen], [null, ['handle down at 10,20', 'up after 50']]);
  // Partly below the window's edge, with the place to press outside it: scrolled to as well.
  const partly = await dragFar(far(), 790);
  assert.deepEqual([partly.err, partly.seen], [null, ['handle down at 50,20', 'up after 50']]);
  assert.notEqual(partly.y, 790);
});

test('a drag by a distance whose place to press is in the window presses it where it is: the page is not moved', async () => {
  const inView = await dragFar(far(), 1200);
  assert.deepEqual([inView.err, inView.seen, inView.y], [null, ['handle down at 50,20', 'up after 50'], 1200]);
  // Something only partly in the window, with the place to press in it: pressed there, as before. Scrolling
  // to it would move the page, and pages close what they opened when the page moves.
  const partly = await dragFar(far({ locator_value_1: '#tall', click_point: { x: 0.5, y: 0.1 } }), 1000);
  assert.deepEqual([partly.err, partly.seen, partly.y], [null, ['tall down at 50,40', 'up after 50'], 1000]);
});

test('a drag by a distance whose place to press stays outside the window fails and says so; it never passes having dragged nothing', async () => {
  const off = await dragFar(far({ locator_value_1: '#off' }));
  assert.equal(off.err?.message, DRAG_OUTSIDE_WINDOW);
  assert.equal(DRAG_OUTSIDE_WINDOW, 'The place where this drag takes hold is outside the window, also after scrolling to it, so nothing was dragged. Add a scroll step before this one that brings it into the window.');
  assert.ok(off.err.locatorLog, 'the run still keeps how the element was found');
  assert.deepEqual(off.seen, [], 'the mouse was not pressed anywhere');
});

test('only fractions are a place to take hold', () => {
  assert.deepEqual(dragPointOf({ x: 0.1, y: 0.2, to: { x: 0.5, y: 0.05 }, w: 100 }), { x: 0.1, y: 0.2, to: { x: 0.5, y: 0.05 } });
  assert.deepEqual(dragPointOf({ x: 0.1, y: 0.2, to: { x: 2, y: 0 } }), { x: 0.1, y: 0.2 });
  for (const p of [null, undefined, 'x', {}, { x: '0.1', y: 0.2 }, { x: -0.1, y: 0.2 }, { x: 0.1, y: 1.01 }]) assert.equal(dragPointOf(p), null, JSON.stringify(p));
});

// ── 10c. Files dropped onto the page ──
const DROP = `<div id="zone" style="width:200px;height:100px;border:1px dashed">Drop files here <b id="inner">or click</b></div>
<input id="file" type="file" multiple><input id="single" type="file">
<script>window.events = []; window.got = null; window.changed = {};
for (const t of ['dragenter', 'dragover', 'drop']) zone.addEventListener(t, e => { e.preventDefault(); events.push(t); if (t === 'drop') got = [...e.dataTransfer.files].map(f => [f.name, f.type]); });
for (const f of [file, single]) f.addEventListener('change', () => { changed[f.id] = [...f.files].map(x => x.name); });</script>`;
const files = [{ name: 'evening.png', type: 'image/png', size: 2048 }, { name: 'notes.txt', type: 'text/plain', size: 5, text: 'hello' }];
const upload = (target, spec) => ({ id: 'u', sequence: 1, action_type: 'upload', locator_value_1: target, value: JSON.stringify({ files, ...spec }) });

test('files dropped onto the page are dropped onto what the step names, all in one drop, as stand-ins of the same names', async () => {
  const { r, seen } = await onPage(DROP, async (page) => ({ r: await handleUpload(page, upload('#zone', { dropped: true })), seen: await page.evaluate(() => ({ events, got, changed })) }));
  assert.deepEqual(seen.events, ['dragenter', 'dragover', 'drop']);
  assert.deepEqual(seen.got, [['evening.png', 'image/png'], ['notes.txt', 'text/plain']]);
  assert.deepEqual(seen.changed, {}, 'no file field was looked for');
  // A stand-in is said as it is for a chosen file: the step warns, the run goes on.
  assert.equal(r.warned, true);
  assert.match(r.warning, /^A placeholder file was uploaded for "evening\.png"/);
  assert.deepEqual(r.visualComparison, { kind: 'upload', placeholder: true, dropped: true, files: [{ name: 'evening.png', type: 'image/png', size: 2048 }, { name: 'notes.txt', type: 'text/plain', size: 5 }], warnings: [r.warning] });
});

test('a file field the page does not take the drop from gets the files after it; one that takes one file gets the first', async () => {
  const seen = await onPage(DROP, async (page) => {
    await handleUpload(page, upload('#file', { dropped: true }));
    await handleUpload(page, upload('#single', { dropped: true }));
    return page.evaluate(() => ({ events, changed }));
  });
  assert.deepEqual(seen.events, []);
  assert.deepEqual(seen.changed, { file: ['evening.png', 'notes.txt'], single: ['evening.png'] });
});

test('an upload without the mark is chosen into its file field, as before: no drop happens', async () => {
  const seen = await onPage(DROP, async (page) => { const r = await handleUpload(page, upload('#file', {})); return { r, ...(await page.evaluate(() => ({ events, changed }))) }; });
  assert.deepEqual([seen.events, seen.changed], [[], { file: ['evening.png', 'notes.txt'] }]);
  assert.equal(seen.r.visualComparison.dropped, undefined);
  assert.deepEqual([droppedOf('{"files":[],"dropped":true}'), droppedOf('{"files":[],"dropped":"true"}'), droppedOf('{"files":[]}'), droppedOf('{bad'), droppedOf(null)], [true, false, false, false, false]);
});

// ── 12. Scroll by a distance ──
const TALL = `<div style="height:5000px">Tall</div><div id="box" style="height:100px;overflow:auto"><div style="height:2000px">Inside</div></div>`;
const scroll = (spec, more = {}) => ({ id: 's', sequence: 1, action_type: 'scroll', value: JSON.stringify(spec), ...more });
const scrolled = (steps) => onPage(TALL, async (page) => {
  await page.evaluate(() => window.scrollTo(0, 1000));
  for (const s of steps) await handleScroll(page, s);
  return page.evaluate(() => [Math.round(window.scrollY), document.getElementById('box').scrollTop]);
});

test('a scroll marked by a distance scrolls by it from where the page stands; stored without the mark it goes to the top, as it always did', async () => {
  assert.deepEqual(await scrolled([scroll({ direction: 'down', amount: 300, by: true })]), [1300, 0]);
  assert.deepEqual(await scrolled([scroll({ direction: 'up', amount: 200, by: true })]), [800, 0]);
  assert.deepEqual(await scrolled([scroll({ direction: 'down', amount: 300 })]), [0, 0], 'what "Add step → Scroll" saved before');
  assert.deepEqual(await scrolled([scroll({ x: 0, y: 700 })]), [700, 0], 'a recorded scroll');
  // Of an element named: that element.
  assert.deepEqual(await scrolled([scroll({ direction: 'down', amount: 250, by: true }, { locator_value_1: '#box' }), scroll({ direction: 'down', amount: 250, by: true }, { locator_value_1: '#box' })]), [1000, 500]);
  assert.deepEqual([scrollByOf({ direction: 'down', amount: 300, by: true }), scrollByOf({ direction: 'up', amount: 300, by: true }), scrollByOf({ direction: 'down', amount: 300 }), scrollByOf({ direction: 'left', amount: 3, by: true }), scrollByOf({ direction: 'down', amount: -3, by: true })], [300, -300, null, null, null]);
});

// A scroll that says "by a distance" and names no direction or no distance (review 2026-12-06, AE-6):
// it fell to the lines of a recorded scroll, sent the page to the top and passed.
test('a scroll marked by a distance without a direction or a distance fails, says what is missing and leaves the page where it stands', async () => {
  const tried = (spec, more) => onPage(TALL, async (page) => {
    await page.evaluate(() => { window.scrollTo(0, 1000); document.getElementById('box').scrollTop = 400; });
    const err = await handleScroll(page, scroll(spec, more)).then(() => null, e => e);
    return [err?.message ?? null, ...(await page.evaluate(() => [Math.round(window.scrollY), document.getElementById('box').scrollTop]))];
  });
  for (const spec of [{ direction: 'left', amount: 50, by: true }, { direction: 'Down', amount: 50, by: true }, { direction: 'down', amount: 'abc', by: true }, { direction: 'down', amount: -5, by: true }, { amount: 50, by: true }, { direction: 'down', by: true }, { by: true }]) {
    assert.deepEqual(await tried(spec), [SCROLL_BY_INCOMPLETE, 1000, 400], JSON.stringify(spec));
    assert.deepEqual(await tried(spec, { locator_value_1: '#box' }), [SCROLL_BY_INCOMPLETE, 1000, 400], `of an element: ${JSON.stringify(spec)}`);
  }
  assert.equal(SCROLL_BY_INCOMPLETE, 'This scroll has no direction (up or down) or no distance in pixels, so nothing was scrolled. Make the step again with “Add step → Scroll”.');
  // Only the mark itself asks for it: without `by: true` the same values go to the top, as they always did.
  for (const spec of [{ direction: 'left', amount: 50 }, { direction: 'down', amount: 'abc', by: 'true' }, { direction: 'down', amount: -5, by: 1 }]) assert.deepEqual(await tried(spec), [null, 0, 400], JSON.stringify(spec));
  // And a whole one scrolls by its distance, a number written as text too.
  assert.deepEqual(await tried({ direction: 'down', amount: '50', by: true }), [null, 1050, 400]);
});

// ── 10d. "Shown" means a person can see it ──
const CARDS = `<style>.box { width: 80px; height: 20px }</style>
<div id="card" class="box" style="opacity:0">Product card</div>
<div id="wrap" style="opacity:0"><div id="child" class="box">Child</div></div>
<div id="faint" class="box" style="opacity:0.01">Faint</div>
<div id="plain" class="box">Plain</div>
<div id="host" style="opacity:0"></div>
<script>host.attachShadow({ mode: 'open' }).innerHTML = '<button id="deep">Deep</button>';</script>`;
const has = (css, rule) => ({ id: 'h', sequence: 1, action_type: 'assert-element-has', locator_value_1: css, value: JSON.stringify({ target: '“Product card”', rules: [rule], timeoutMs: 400 }) });
const outcome = (css, rule) => onPage(CARDS, (page) => assertElementHas(page, has(css, rule)).then(() => 'passed', e => e.message));
const VISIBLE = { kind: 'state', name: 'visible', seen: true };
const HIDDEN = { kind: 'state', name: 'hidden', seen: true };

test('"is visible" as a person sees it fails on what is transparent, in one sentence; "is hidden" passes on it', async () => {
  assert.equal(await outcome('#card', VISIBLE), '“Product card” is on the page but cannot be seen: it is transparent');
  for (const css of ['#card', '#child', '#deep']) assert.equal(await outcome(css, HIDDEN), 'passed', css);
  for (const css of ['#child', '#deep']) assert.match(await outcome(css, VISIBLE), /is on the page but cannot be seen: it is transparent$/, css);
  for (const css of ['#faint', '#plain']) { assert.equal(await outcome(css, VISIBLE), 'passed', css); assert.match(await outcome(css, HIDDEN), /it should be hidden \(it is shown\)/, css); }
});

test('the same checks of today, without the word, read as they did: what is transparent is visible', async () => {
  assert.equal(await outcome('#card', { kind: 'state', name: 'visible' }), 'passed');
  assert.match(await outcome('#card', { kind: 'state', name: 'hidden' }), /it should be hidden \(it is shown\)/);
  assert.deepEqual(factOptionsOf([{ kind: 'state', name: 'visible' }]), factOptionsOf([]), 'nothing more is read for them');
  assert.equal(factOptionsOf([VISIBLE]).seen, true);
  assert.equal(factOptionsOf([{ kind: 'state', name: 'enabled', seen: true }]).seen, undefined, 'the word only on visible and hidden');
});

test('the rule is judged by what was read; a reading without it (an older reader) is judged as before', () => {
  const [transparent] = evaluateElementRules([VISIBLE], { visible: true, seen: false });
  assert.deepEqual([transparent.passed, transparent.actual], [false, 'it is on the page but cannot be seen: it is transparent']);
  assert.equal(evaluateElementRules([VISIBLE], { visible: true })[0].passed, true);
  assert.equal(evaluateElementRules([HIDDEN], { visible: true, seen: false })[0].passed, true);
  assert.equal(evaluateElementRules([HIDDEN], { visible: false, seen: false })[0].passed, true);
  assert.equal(evaluateElementRules([VISIBLE], { visible: false, seen: false })[0].actual, 'it is hidden', 'not on the screen at all is said as before');
  // Pass sentences stay "is visible" / "is hidden".
  assert.equal(ruleWords(VISIBLE), ruleWords({ kind: 'state', name: 'visible' }));
  // One sentence when it is the only thing wrong; next to another, in the list as every rule is.
  const text = { kind: 'text', op: 'equals', value: 'Card' };
  const results = evaluateElementRules([VISIBLE, text], { visible: true, seen: false, text: 'Other' });
  assert.match(elementFailureMessage('“Product card”', results), /^“Product card”: it is on the page but cannot be seen: it is transparent; /);
  assert.equal(elementFailureMessage(null, evaluateElementRules([VISIBLE], { visible: true, seen: false })), 'It is on the page but cannot be seen: it is transparent');
});
