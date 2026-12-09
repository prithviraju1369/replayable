import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { checkVisual, visualSelectors } from './visualChecker.js';
import { readElementStyles } from './pageStyles.js';
import { extractStyles } from '../services/figmaService.js';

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
  assert.equal(r.passed, true); assert.equal(r.matchScore, 100); assert.equal(r.selectorUsed, '#t'); assert.equal(r.locatorLog.index, 1);
});

test('resolves through the recorded chain when the primary selector is gone, and reports the mismatch', async () => {
  const page = domPage(`<p class="price" data-testid="total" style="${STYLE.replace('255, 0, 0', '0, 0, 255')}">Total</p>`);
  const r = await checkVisual(page, action({ elementSelector: '#renamed', elementSelectors: ['#renamed', '[data-testid="total"]', 'p.price'], elementText: 'Total' }), config, { fetchFigma: figma() });
  assert.equal(r.passed, false); assert.equal(r.selectorUsed, '[data-testid="total"]'); assert.equal(r.locatorLog.healed, true);
  assert.deepEqual(r.mismatches.filter(m => !m.ignored), [{ property: 'color', expected: 'rgba(255, 0, 0, 1.00)', actual: 'rgba(0, 0, 255, 1.00)', ignored: false }]);
});

test('line-height: normal on the page fails against a design line height', async () => {
  const page = domPage(`<p id="t" style="${STYLE.replace('line-height: 24px;', '')}">Total</p>`);
  const r = await checkVisual(page, action({ elementSelector: '#t' }), config, { fetchFigma: figma() });
  assert.equal(r.passed, false);
  assert.deepEqual(r.mismatches, [{ property: 'lineHeight', expected: '24', actual: 'normal', ignored: false }]);
  const auto = await checkVisual(page, action({ elementSelector: '#t' }), config, { fetchFigma: figma({ lineHeightUnit: 'INTRINSIC_%' }) });
  assert.equal(auto.passed, true);
});

test('a selector that now lands on a different element is not compared; a missing element or config is a failure', async () => {
  const page = domPage(`<p id="t" style="${STYLE}">Subtotal</p>`);
  const wrong = await checkVisual(page, action({ elementSelector: '#t', elementText: 'Total' }), config, { fetchFigma: figma() });
  assert.equal(wrong.passed, false); assert.match(wrong.errorMessage, /^The design check found something other than what was recorded: it read “Total” then and reads “Subtotal” now$/);
  const missing = await checkVisual(page, action({ elementSelector: '#nope' }), config, { fetchFigma: figma(), timeoutMs: 150 });
  assert.equal(missing.passed, false); assert.deepEqual(missing.mismatches, [{ property: 'element', expected: '#nope', actual: 'not found' }]);
  assert.equal(missing.locatorLog.used, null);
  assert.equal((await checkVisual(page, action({ elementSelector: '#t' }), null, { fetchFigma: figma() })).mismatches[0].property, 'config');
  assert.equal((await checkVisual(page, action({ figmaNodeId: null, elementSelector: '#t' }), config)).mismatches[0].property, 'mapping');
});

test('compareGroups on the check: a mismatch in a group left out passes, the same mismatch in a chosen group fails', async () => {
  const blue = `<p id="t" style="${STYLE.replace('255, 0, 0', '0, 0, 255')}">Total</p>`;
  const legacy = await checkVisual(domPage(blue), action({ elementSelector: '#t' }), config, { fetchFigma: figma() });
  assert.equal(legacy.passed, false); assert.equal('groupsCompared' in legacy, false);
  const typographyOnly = await checkVisual(domPage(blue), action({ elementSelector: '#t', compareGroups: ['typography'] }), config, { fetchFigma: figma() });
  assert.equal(typographyOnly.passed, true); assert.equal(typographyOnly.matchScore, 100);
  assert.deepEqual(typographyOnly.groupsCompared, ['typography']);
  assert.ok(typographyOnly.skippedProperties.includes('color'));
  assert.ok(!typographyOnly.propertiesCompared.includes('color'));
  const withColour = await checkVisual(domPage(blue), action({ elementSelector: '#t', compareGroups: ['typography', 'color'] }), config, { fetchFigma: figma() });
  assert.equal(withColour.passed, false);
  assert.deepEqual(withColour.mismatches.map(m => m.property), ['color']);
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

test('the token is the project\'s from the job; a token inside the step is never used', async () => {
  const page = domPage(`<p id="t" style="${STYLE}">Total</p>`);
  const asked = [];
  const fetchFigma = async (token, fileKey, nodeId) => { asked.push({ token, fileKey, nodeId }); return figma()(); };
  const r = await checkVisual(page, action({ elementSelector: '#t', figmaToken: 'step-token' }), config, { fetchFigma });
  assert.equal(r.passed, true);
  assert.deepEqual(asked, [{ token: config.token, fileKey: config.fileKey, nodeId: '1:2' }]);
  // A check naming another file is refused before Figma is asked: the project's token is
  // not a key to every file its owner can open.
  const other = await checkVisual(page, action({ elementSelector: '#t', figmaFileKey: 'stepfile' }), config, { fetchFigma });
  assert.equal(other.passed, false);
  assert.match(other.mismatches[0].actual, /different Figma file/);
  assert.equal(asked.length, 1);
  // Without the project's token the check is a configuration failure, even with a step token.
  const none = await checkVisual(page, action({ elementSelector: '#t', figmaToken: 'step-token', figmaFileKey: 'stepfile' }), null, { fetchFigma });
  assert.equal(none.passed, false);
  assert.equal(asked.length, 1);
});
