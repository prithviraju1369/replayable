import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { checkVisual, visualSelectors, partsOf, choiceOf, sayValue, propertyWords, designReport } from './visualChecker.js';
import { readElementStyles } from './pageStyles.js';
import { extractStyles, createFigmaReader, FigmaReadError } from '../services/figmaService.js';
import { DEFAULT_THINGS } from '../services/comparisonService.js';

// A jsdom document behind page.evaluate / locator.evaluate, with the consensus resolver's
// `.nth()` mapped back onto the real elements.
function domPage(html) {
  const dom = new JSDOM(`<body>${html}</body>`, { url: 'https://x.test/' });
  const w = dom.window;
  w.Element.prototype.getBoundingClientRect = function () { const hidden = this.hasAttribute('data-hidden'); return { width: hidden ? 0 : 120, height: hidden ? 0 : 40, top: 0, left: 0, right: 120, bottom: 40 }; };
  const install = () => { global.document = w.document; global.XPathResult = w.XPathResult; global.Element = w.Element; global.getComputedStyle = w.getComputedStyle.bind(w); };
  const locator = (sel) => ({ nth: (n) => ({ evaluate: async (fn, arg) => { install(); return fn(w.document.querySelectorAll(sel)[n], arg); } }) });
  return { dom, document: w.document, evaluate: async (fn, arg) => { install(); return fn(arg); }, waitForTimeout: (ms) => new Promise(r => setTimeout(r, Math.min(ms, 20))), locator };
}
const STYLE = 'color: rgb(255, 0, 0); font-family: Inter; font-size: 16px; font-weight: 400; font-style: normal; text-transform: none; line-height: 24px; text-align: left';
const figma = (style = {}) => async () => extractStyles({ type: 'TEXT', absoluteBoundingBox: { width: 120, height: 40 }, style: { fontFamily: 'Inter', fontSize: 16, fontWeight: 400, lineHeightPx: 24, textAlignHorizontal: 'LEFT', ...style }, fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 } }] });
const action = (vcd) => ({ id: 'v', sequence: 4, action_type: 'visual-check', visual_check_data: { figmaNodeId: '1:2', ...vcd } });
const config = { token: 't', fileKey: 'k' };

test('visualSelectors: the recorded chain, else the single selector', () => {
  assert.deepEqual(visualSelectors({ elementSelector: '.a', elementSelectors: ['#x', '.a'] }), ['#x', '.a']);
  assert.deepEqual(visualSelectors({ elementSelector: '.a', elementSelectors: [] }), ['.a']);
  assert.deepEqual(visualSelectors({}), []);
});

test('waits for the element instead of looking once, and passes a matching element', async () => {
  const page = domPage('<p>loading</p>');
  setTimeout(() => { page.document.body.innerHTML = `<p id="t" style="${STYLE}">Total</p>`; }, 250);
  const r = await checkVisual(page, action({ elementSelector: '#t' }), config, { fetchFigma: figma() });
  assert.equal(r.verdict, 'same'); assert.equal(r.passed, true); assert.equal(r.matchScore, 100); assert.equal(r.selectorUsed, '#t'); assert.equal(r.locatorLog.index, 1);
  assert.equal(r.kind, 'design'); assert.equal(r.partsCompared, 1); assert.equal(r.differences, 0); assert.equal('errorMessage' in r, false);
});

test('resolves through the recorded chain when the primary selector is gone, and reports the difference in words', async () => {
  const page = domPage(`<p class="price" data-testid="total" style="${STYLE.replace('255, 0, 0', '0, 0, 255')}">Total</p>`);
  const r = await checkVisual(page, action({ figmaNodeName: 'Price', elementSelector: '#renamed', elementSelectors: ['#renamed', '[data-testid="total"]', 'p.price'], elementText: 'Total' }), config, { fetchFigma: figma() });
  assert.equal(r.verdict, 'different'); assert.equal(r.passed, false); assert.equal(r.selectorUsed, '[data-testid="total"]'); assert.equal(r.locatorLog.healed, true);
  assert.deepEqual(r.mismatches, [{ property: 'color', expected: 'rgba(255, 0, 0, 1.00)', actual: 'rgba(0, 0, 255, 1.00)' }]);
  assert.equal(r.errorMessage, '1 difference from the design “Price”: text colour is #0000FF on the page and #FF0000 in Figma');
  // Every compared thing is in the report, the same ones too.
  assert.deepEqual(r.parts[0].rows.find(x => x.property === 'fontSize'), { thing: 'fontSize', property: 'fontSize', expected: '16', actual: '16', match: true });
  assert.equal(r.parts[0].differences, 1);
});

test('line-height: normal on the page differs from a design line height', async () => {
  const page = domPage(`<p id="t" style="${STYLE.replace('line-height: 24px;', '')}">Total</p>`);
  const r = await checkVisual(page, action({ elementSelector: '#t' }), config, { fetchFigma: figma() });
  assert.equal(r.verdict, 'different');
  assert.deepEqual(r.mismatches, [{ property: 'lineHeight', expected: '24', actual: 'normal' }]);
  const auto = await checkVisual(page, action({ elementSelector: '#t' }), config, { fetchFigma: figma({ lineHeightUnit: 'INTRINSIC_%' }) });
  assert.equal(auto.verdict, 'same');
});

test('a part that is a different element now, or is not there, is missing; a check without a design is not compared', async () => {
  const page = domPage(`<p id="t" style="${STYLE}">Subtotal</p>`);
  const wrong = await checkVisual(page, action({ elementSelector: '#t', elementText: 'Total' }), config, { fetchFigma: figma() });
  assert.equal(wrong.verdict, 'missing'); assert.match(wrong.errorMessage, /^The design check found something other than what was recorded: it read “Total” then and reads “Subtotal” now$/);
  const missing = await checkVisual(page, action({ figmaNodeName: 'Total', elementLabel: 'the price “Total”', elementSelector: '#nope' }), config, { fetchFigma: figma(), timeoutMs: 150 });
  assert.equal(missing.verdict, 'missing'); assert.deepEqual(missing.mismatches, [{ property: 'element', expected: '#nope', actual: 'not found', part: 'the price “Total”' }]);
  assert.equal(missing.errorMessage, 'The price “Total” was not found on the page, so it could not be compared with the design “Total”');
  assert.equal(missing.locatorLog.used, null);
  const none = await checkVisual(page, action({ figmaNodeId: null, elementSelector: '#t' }), config);
  assert.equal(none.verdict, 'not-compared'); assert.equal(none.notCompared.code, 'no-design');
});

test('one design, several parts of the page: each is compared, one switched off is left out, one that is gone is missing', async () => {
  const blue = STYLE.replace('255, 0, 0', '0, 0, 255');
  const page = domPage(`<p id="a" style="${STYLE}">One</p><p id="b" style="${blue}">Two</p><p id="c" style="${blue}">Three</p>`);
  const parts = [
    { key: 'p1', elementSelector: '#a', elementLabel: 'the text “One”' },
    { key: 'p2', elementSelector: '#b', elementSelectors: ['#b'], elementLabel: 'the text “Two”' },
    { key: 'p3', elementSelector: '#c', elementLabel: 'the text “Three”', off: true },
  ];
  const r = await checkVisual(page, action({ figmaNodeName: 'Label', parts }), config, { fetchFigma: figma() });
  assert.equal(r.verdict, 'different'); assert.equal(r.partsCompared, 2); assert.equal(r.partsOff, 1); assert.equal(r.differences, 1);
  assert.deepEqual(r.parts.map(p => [p.key, p.found ?? null, p.off ?? null, p.differences ?? null]), [['p1', true, null, 0], ['p2', true, null, 1], ['p3', null, true, null]]);
  assert.equal(r.errorMessage, '1 difference from the design “Label”: text colour is #0000FF on the page and #FF0000 in Figma (the text “Two”)');
  assert.equal(r.mismatches[0].part, 'the text “Two”');
  const gone = await checkVisual(page, action({ parts: [parts[0], { key: 'p2', elementSelector: '#nope', elementLabel: 'the text “Two”' }] }), config, { fetchFigma: figma(), timeoutMs: 150 });
  assert.equal(gone.verdict, 'missing'); assert.equal(gone.partsCompared, 1);
  assert.equal(partsOf({ elementSelector: '#x', elementText: 'X' })[0].text, 'X');
  assert.deepEqual(partsOf({ parts: [{}] }), []);
});

test('what is compared: the design\'s own things, the test\'s (written by the backend), an older check\'s groups, else colour, typography and border', async () => {
  const blue = `<p id="t" style="${STYLE.replace('255, 0, 0', '0, 0, 255')}">Total</p>`;
  const standard = await checkVisual(domPage(blue), action({ elementSelector: '#t' }), config, { fetchFigma: figma() });
  assert.equal(standard.verdict, 'different'); assert.equal(standard.choice, 'default'); assert.deepEqual(standard.things, DEFAULT_THINGS);
  assert.ok(!standard.propertiesCompared.includes('width'), 'size follows the window: not compared unless ticked');
  const typographyOnly = await checkVisual(domPage(blue), action({ elementSelector: '#t', compareGroups: ['typography'] }), config, { fetchFigma: figma() });
  assert.equal(typographyOnly.verdict, 'same'); assert.equal(typographyOnly.choice, 'design');
  assert.ok(!typographyOnly.propertiesCompared.includes('color'));
  const own = await checkVisual(domPage(blue), action({ elementSelector: '#t', compareThings: ['fontSize', 'width'] }), config, { fetchFigma: figma() });
  assert.equal(own.verdict, 'same'); assert.equal(own.choice, 'design'); assert.deepEqual(own.things, ['fontSize', 'width']);
  assert.deepEqual(own.propertiesCompared, ['width', 'fontSize']);
  const fromTest = await checkVisual(domPage(blue), action({ elementSelector: '#t', compareThings: ['color'], compareChoice: 'test' }), config, { fetchFigma: figma() });
  assert.equal(fromTest.verdict, 'different'); assert.equal(fromTest.choice, 'test');
  assert.deepEqual(choiceOf({ compareThings: ['nope'] }), { things: DEFAULT_THINGS, choice: 'default' });
});

test('a value as a person reads it', () => {
  assert.equal(sayValue('rgba(24, 24, 27, 1.00)'), '#18181B'); assert.equal(sayValue('rgba(0, 0, 0, 0.50)'), '#000000 at 50%'); assert.equal(sayValue('rgba(0, 0, 0, 0.00)'), 'no colour');
  assert.equal(sayValue('16'), '16'); assert.equal(sayValue('22.499999'), '22.5'); assert.equal(sayValue('Inter'), 'Inter');
  assert.equal(propertyWords('fontSize'), 'font size'); assert.equal(propertyWords('borderRadius'), 'corner radius'); assert.equal(propertyWords('borderTopLeftRadius'), 'top left corner'); assert.equal(propertyWords('paddingLeft'), 'left padding');
});

test('readElementStyles: numbers, the top border, per-corner radii, the gap along the flex direction, colours in several forms', () => {
  const dom = new JSDOM('<body><div id="x" style="color: #f00; background-color: rgba(0, 0, 255, 0.5); border-top-color: transparent; border-top-width: 2px; border-top-left-radius: 4px; border-top-right-radius: 50%; display: flex; flex-direction: column; row-gap: 12px; column-gap: 6px; font-weight: bold; opacity: 0.5">x</div></body>');
  const w = dom.window;
  w.Element.prototype.getBoundingClientRect = () => ({ width: 100, height: 40, top: 0, left: 0, right: 100, bottom: 40 });
  global.document = w.document; global.getComputedStyle = w.getComputedStyle.bind(w);
  const s = readElementStyles(w.document.getElementById('x'));
  assert.deepEqual(s.color, { r: 1, g: 0, b: 0, a: 1 });
  assert.deepEqual(s.backgroundColor, { r: 0, g: 0, b: 1, a: 0.5 });
  assert.deepEqual(s.borderColor, { r: 0, g: 0, b: 0, a: 0 });
  assert.equal(s.borderWidth, 2); assert.equal(s.borderTopLeftRadius, 4); assert.equal(s.borderTopRightRadius, 20, '50% of the shorter side');
  assert.equal(s.gap, 12); assert.equal(s.fontWeight, 700); assert.equal(s.opacity, 0.5); assert.equal(s.lineHeight, 'normal');
  assert.equal(s.width, 100);
});

test('the token is the project\'s from the job; the file is the check\'s own, or the project\'s for an older check', async () => {
  const page = domPage(`<p id="t" style="${STYLE}">Total</p>`);
  const asked = [];
  const fetchFigma = async (token, fileKey, nodeId) => { asked.push({ token, fileKey, nodeId }); return figma()(); };
  const r = await checkVisual(page, action({ elementSelector: '#t', figmaToken: 'step-token' }), config, { fetchFigma });
  assert.equal(r.passed, true);
  const other = await checkVisual(page, action({ elementSelector: '#t', figmaFileKey: 'stepfile', figmaFileName: 'Mobile screens' }), config, { fetchFigma });
  assert.equal(other.verdict, 'same'); assert.deepEqual(other.design, { fileKey: 'stepfile', fileName: 'Mobile screens', nodeId: '1:2', nodeName: null });
  assert.deepEqual(asked, [{ token: config.token, fileKey: config.fileKey, nodeId: '1:2' }, { token: config.token, fileKey: 'stepfile', nodeId: '1:2' }]);
});

// ── The run's Figma reader ──────────────────────────────────────────────────────────────
const TEXT_NODE = { type: 'TEXT', absoluteBoundingBox: { width: 120, height: 40 }, style: { fontFamily: 'Inter', fontSize: 16, fontWeight: 400, lineHeightPx: 24, textAlignHorizontal: 'LEFT' }, fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 } }] };
const answer = (status, body = {}, headers = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => body, headers: { get: (k) => headers[k.toLowerCase()] ?? null } });

test('every design of one file is read in one request, once; a link\'s 1-2 is 1:2', async () => {
  const urls = [];
  const fetchImpl = async (url, o) => { urls.push([url, o.headers['X-Figma-Token']]); return answer(200, { nodes: { '1:2': { document: TEXT_NODE }, '3:4': { document: TEXT_NODE } } }); };
  const reader = createFigmaReader({ token: 'tok', fetchImpl, env: {} });
  reader.prime('fileA', ['1:2', '3-4']);
  assert.equal(urls.length, 0, 'nothing is read until a check asks');
  assert.equal((await reader.styles('fileA', '1-2')).fontSize, 16);
  assert.equal((await reader.styles('fileA', '3:4')).fontSize, 16);
  assert.deepEqual(urls, [['https://api.figma.com/v1/files/fileA/nodes?ids=1%3A2%2C3%3A4', 'tok']]);
  assert.equal(reader.requests, 1);
});

test('Figma that cannot be read says why, in words: no token, refused, limited, a design that is gone', async () => {
  const says = async (make, code, re) => { await assert.rejects(make(), (e) => { assert.ok(e instanceof FigmaReadError); assert.equal(e.code, code); assert.match(e.message, re); return true; }); };
  const sleep = async () => {};
  await says(() => createFigmaReader({ token: null }).styles('f', '1:2'), 'refused', /has no Figma token.*Any member can save one/);
  await says(() => createFigmaReader({ token: 't', sleep, fetchImpl: async () => answer(403) }).styles('f', '1:2'), 'refused', /refused the project's token/);
  await says(() => createFigmaReader({ token: 't', sleep, fetchImpl: async () => answer(404) }).styles('f', '1:2'), 'no-file', /has no file at this design's link/);
  await says(() => createFigmaReader({ token: 't', sleep, fetchImpl: async () => answer(200, { nodes: { '1:2': null } }) }).styles('f', '1:2'), 'no-design', /no longer in its Figma file/);
  let calls = 0;
  await says(() => createFigmaReader({ token: 't', sleep, fetchImpl: async () => { calls++; return answer(429, {}, { 'retry-after': '3600' }); } }).styles('f', '1:2'), 'limit', /asks to wait 60 minutes.*Run the test again later/);
  assert.equal(calls, 1, 'a long wait is said, not waited');
  calls = 0;
  const waits = [];
  const reader = createFigmaReader({ token: 't', sleep: async (ms) => { waits.push(ms); }, fetchImpl: async () => (++calls < 3 ? answer(429, {}, { 'retry-after': '2' }) : answer(200, { nodes: { '1:2': { document: TEXT_NODE } } })) });
  assert.equal((await reader.styles('f', '1:2')).fontSize, 16);
  assert.deepEqual(waits, [2000, 2000], 'a short wait is waited');
});

test('a design Figma would not give is not compared: the check says why and judges nothing', async () => {
  const page = domPage(`<p id="t" style="${STYLE}">Total</p>`);
  const reader = createFigmaReader({ token: 't', sleep: async () => {}, fetchImpl: async () => answer(403) });
  const r = await checkVisual(page, action({ elementSelector: '#t' }), config, { reader });
  assert.equal(r.verdict, 'not-compared'); assert.equal(r.notCompared.code, 'refused'); assert.equal(r.passed, false);
  assert.match(r.errorMessage, /refused the project's token/); assert.equal(r.partsCompared, 0);
});

test('the sentence of a design check says a difference every part has once, and names the part of one that is alone', () => {
  const row = (property, expected, actual) => ({ thing: property, property, expected, actual, match: expected === actual });
  const part = (key, label, rows) => ({ key, label, found: true, rows, differences: rows.filter(r => !r.match).length });
  const vcd = { figmaNodeName: 'Price', figmaNodeId: '3:62' };
  const all = designReport(vcd, 'F', { things: ['fontSize'], choice: 'default' }, ['a', 'b', 'c'].map(k => part(k, `“${k}”`, [row('fontSize', '20', '18')])));
  assert.equal(all.errorMessage, '3 differences from the design “Price”: font size is 18 on the page and 20 in Figma on all 3 parts');
  const some = designReport(vcd, 'F', { things: ['fontSize', 'fontWeight'], choice: 'default' }, [
    part('p1', '“a”', [row('fontSize', '20', '18'), row('fontWeight', '700', '400')]),
    part('p2', '“b”', [row('fontSize', '20', '18'), row('fontWeight', '700', '700')]),
    part('p3', '“c”', [row('fontSize', '20', '20'), row('fontWeight', '700', '700')]),
  ]);
  assert.equal(some.errorMessage, '3 differences from the design “Price”: font size is 18 on the page and 20 in Figma on 2 of the 3 parts; weight is 400 on the page and 700 in Figma (“a”)');
  const one = designReport(vcd, 'F', { things: ['fontSize'], choice: 'default' }, [part('p1', '“a”', [row('fontSize', '20', '18')])]);
  assert.equal(one.errorMessage, '1 difference from the design “Price”: font size is 18 on the page and 20 in Figma');
});

