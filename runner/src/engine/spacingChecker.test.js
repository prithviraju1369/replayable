import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSpacing, spacingSelectors, spacingTextMismatch, textSample, paddingDistances, paddingExpectations, isPaddingCheck, measureWhenStill, spacingFailureSentence } from './spacingChecker.js';

// A page whose selectors resolve to a fixed element each: { box, text }, or nothing.
function mockPage(table) {
  return {
    locator: (sel) => {
      const spec = table[sel.replace(/^xpath=/, '')];
      const loc = {
        count: async () => (spec ? 1 : 0),
        isVisible: async () => !!spec,
        first: () => loc,
        boundingBox: async () => spec?.box ?? null,
        evaluate: async () => spec?.text ?? '',
      };
      return loc;
    },
    waitForTimeout: async () => {},
  };
}
const box = (x, y, w = 100, h = 20) => ({ x, y, width: w, height: h });
const action = (visual_check_data) => ({ id: 'a', sequence: 2, action_type: 'spacing-check', visual_check_data });

test('spacingSelectors prefers the recorded chain and falls back to the single selector', () => {
  assert.deepEqual(spacingSelectors({ element1Selector: '.a', element1Selectors: ['#x', '.a'] }, 1), ['#x', '.a']);
  assert.deepEqual(spacingSelectors({ element2Selector: '.b', element2Selectors: [] }, 2), ['.b']);
  assert.deepEqual(spacingSelectors({}, 1), []);
});

test('textSample and spacingTextMismatch: whitespace-insensitive, empty recorded text compares nothing', () => {
  assert.equal(textSample('  Sign\n in  '), 'Sign in');
  assert.equal(spacingTextMismatch('', 'anything'), null);
  assert.equal(spacingTextMismatch('History', ' History '), null);
  // A cut that ends on a space: the sample of a sample is the same sample, so the element
  // that was recorded is still that element (a card whose 80th character is a space).
  const card = 'Canvas backpack ★★★★★ Twenty litres, a padded laptop pocket and leather straps. $129.00 Add to basket';
  assert.equal(card[79], ' ');
  assert.equal(textSample(textSample(card)), textSample(card));
  assert.equal(spacingTextMismatch(card.slice(0, 80), card), null);   // as engines before the fix stored it
  assert.equal(spacingTextMismatch(textSample(card), card), null);
  assert.deepEqual(spacingTextMismatch('History', 'Home'), { expected: 'History', actual: 'Home' });
});

test('measures the vertical gap between the two resolved elements', async () => {
  const page = mockPage({ '#a': { box: box(0, 0), text: 'History' }, '#b': { box: box(0, 36), text: 'Sign in' } });
  const r = await checkSpacing(page, action({ element1Selector: '#a', element2Selector: '#b', element1Text: 'History', element2Text: 'Sign in', expectedV: 16, tolerance: 4 }), { timeoutMs: 200 });
  assert.equal(r.passed, true);
  assert.equal(r.actualV, 16);
  assert.equal(r.actualH, null); // the boxes overlap horizontally: no positive gap
  assert.deepEqual(r.matched, { element1: { selectorUsed: '#a', text: 'History' }, element2: { selectorUsed: '#b', text: 'Sign in' } });
  assert.equal(r.locatorLogs.element1.index, 1);
});

test('heals over the chain when the primary selector no longer matches', async () => {
  const page = mockPage({ '//li[.="History"]': { box: box(0, 0), text: 'History' }, '#b': { box: box(0, 30), text: 'Sign in' } });
  const r = await checkSpacing(page, action({ element1Selector: 'yt-formatted-string.title', element1Selectors: ['yt-formatted-string.title', '//li[.="History"]'], element2Selector: '#b', element1Text: 'History', expectedV: 10, tolerance: 4 }), { timeoutMs: 200 });
  assert.equal(r.passed, true);
  assert.equal(r.matched.element1.selectorUsed, '//li[.="History"]');
  assert.equal(r.locatorLogs.element1.healed, true);
});

test('fails with the recorded and found text when a selector lands on a different element', async () => {
  // The first "title" on the page is Home; the check was recorded against History.
  const page = mockPage({ 'yt-formatted-string.title': { box: box(0, 78), text: 'Home' }, '#b': { box: box(0, 0), text: 'Sign in' } });
  const r = await checkSpacing(page, action({ element1Selector: 'yt-formatted-string.title', element2Selector: '#b', element1Text: 'History', element2Text: 'Sign in', expectedV: 39, tolerance: 4 }), { timeoutMs: 200 });
  assert.equal(r.passed, false);
  assert.match(r.errorMessage, /^The first part of the spacing check is not what was measured when the check was made: it read “History” then and reads “Home” now$/);
  assert.equal(r.actualV, null);
  assert.deepEqual(r.details, []);
});

test('a check recorded without text samples still measures (dashboard-added checks)', async () => {
  const page = mockPage({ '#a': { box: box(0, 0), text: 'whatever' }, '#b': { box: box(124, 0), text: '' } });
  const r = await checkSpacing(page, action({ element1Selector: '#a', element2Selector: '#b', expectedH: 24, tolerance: 4 }), { timeoutMs: 200 });
  assert.equal(r.passed, true);
  assert.equal(r.actualH, 24);
});

test('reports which end was not found, with the locator log', async () => {
  const page = mockPage({ '#a': { box: box(0, 0), text: '' } });
  const r = await checkSpacing(page, action({ element1Selector: '#a', element2Selector: '#gone', element2Selectors: ['#gone', '.also-gone'], expectedV: 8 }), { timeoutMs: 50 });
  assert.equal(r.passed, false);
  assert.equal(r.errorMessage, 'The second part of the spacing check is not on the page (#gone)');
  assert.deepEqual(r.locatorLogs.element2.attempts.map(a => a.outcome), ['not-found', 'not-found']);
});

test('missing data is a failure, not a crash', async () => {
  const r = await checkSpacing(mockPage({}), action({ element1Selector: '#a' }));
  assert.equal(r.passed, false);
  assert.match(r.errorMessage, /Missing spacing check data/);
});

// ── padding: an element inside its container ──────────────────────────────────────────
const CARD = { '#btn': { box: box(116, 212, 100, 20), text: 'Buy' }, '#card': { box: box(100, 200, 300, 60), text: 'Total Buy' } };
const paddingData = (over = {}) => ({ mode: 'padding', element1Selector: '#btn', element2Selector: '#card', element1Text: 'Buy', element2Text: 'Total Buy', expectedH: null, expectedV: null, tolerance: 4, ...over });

test('paddingDistances: each edge of the inner element to the same edge of the container', () => {
  assert.deepEqual(paddingDistances({ left: 116, top: 212, right: 216, bottom: 232 }, { left: 100, top: 200, right: 400, bottom: 260 }), { top: 12, right: 184, bottom: 28, left: 16 });
  // sticking out on the left is a negative distance, never clamped to zero
  assert.equal(paddingDistances({ left: 90, top: 0, right: 100, bottom: 10 }, { left: 100, top: 0, right: 200, bottom: 10 }).left, -10);
  assert.deepEqual(paddingExpectations({ expectedPadding: { left: 16, top: '12', bottom: null, right: 'x' } }), [['top', 12], ['left', 16]]);
  assert.equal(isPaddingCheck({ mode: 'padding' }), true); assert.equal(isPaddingCheck({}), false);
});

test('a padding check compares only the sides the person picked', async () => {
  const r = await checkSpacing(mockPage(CARD), action(paddingData({ expectedPadding: { top: 12, left: 16 } })), { timeoutMs: 200 });
  assert.equal(r.passed, true); assert.equal(r.mode, 'padding');
  assert.deepEqual(r.actualPadding, { top: 12, right: 184, bottom: 28, left: 16 });
  assert.deepEqual(r.details, [
    { direction: 'top', expected: 12, actual: 12, tolerance: 4, passed: true },
    { direction: 'left', expected: 16, actual: 16, tolerance: 4, passed: true },
  ]);
  assert.equal(r.actualH, null); assert.equal(r.actualV, null);
  assert.deepEqual(r.matched, { element1: { selectorUsed: '#btn', text: 'Buy' }, element2: { selectorUsed: '#card', text: 'Total Buy' } });
});

test('a padding side outside the tolerance fails, and names the side', async () => {
  const r = await checkSpacing(mockPage(CARD), action(paddingData({ expectedPadding: { top: 12, right: 24, bottom: 28, left: 16 } })), { timeoutMs: 200 });
  assert.equal(r.passed, false);
  assert.deepEqual(r.details.filter(d => !d.passed), [{ direction: 'right', expected: 24, actual: 184, tolerance: 4, passed: false }]);
  const within = await checkSpacing(mockPage(CARD), action(paddingData({ expectedPadding: { left: 19 } })), { timeoutMs: 200 });
  assert.equal(within.passed, true, '3px off with a tolerance of 4');
});

test('a padding check has the identity safeguards of a gap check: chain, recorded text, missing end, no side', async () => {
  const lookalike = await checkSpacing(mockPage({ ...CARD, '#card': { box: box(100, 200, 300, 60), text: 'Shipping Buy' } }), action(paddingData({ expectedPadding: { top: 12 } })), { timeoutMs: 200 });
  assert.equal(lookalike.passed, false); assert.equal(lookalike.mode, 'padding');
  assert.match(lookalike.errorMessage, /^The second part of the spacing check is not what was measured when the check was made: it read “Total Buy” then and reads “Shipping Buy” now$/);
  const healed = await checkSpacing(mockPage(CARD), action(paddingData({ element1Selectors: ['#renamed', '#btn'], expectedPadding: { top: 12 } })), { timeoutMs: 200 });
  assert.equal(healed.passed, true); assert.equal(healed.matched.element1.selectorUsed, '#btn'); assert.equal(healed.locatorLogs.element1.healed, true);
  const gone = await checkSpacing(mockPage({ '#btn': CARD['#btn'] }), action(paddingData({ expectedPadding: { top: 12 } })), { timeoutMs: 100 });
  assert.equal(gone.passed, false); assert.match(gone.errorMessage, /^The second part of the spacing check is not on the page \(#card\)/);
  const noSide = await checkSpacing(mockPage(CARD), action(paddingData({ expectedPadding: {} })), { timeoutMs: 100 });
  assert.equal(noSide.passed, false); assert.match(noSide.errorMessage, /names no side/);
});

test('a gap check is untouched by padding fields it does not ask for', async () => {
  const page = mockPage({ '#a': { box: box(0, 0), text: 'History' }, '#b': { box: box(0, 36), text: 'Sign in' } });
  const r = await checkSpacing(page, action({ element1Selector: '#a', element2Selector: '#b', expectedV: 16, expectedPadding: { top: 999 } }), { timeoutMs: 200 });
  assert.equal(r.passed, true); assert.equal(r.mode, undefined); assert.equal(r.actualPadding, undefined);
});

// ── Measured when the page stands still (usability review 2026-12-07, N8) ─────
test('measureWhenStill reads again until two readings agree, and says the page stood still', async () => {
  const readings = [[{ left: 0, top: 110, right: 10, bottom: 120 }], [{ left: 0, top: 182, right: 10, bottom: 192 }], [{ left: 0, top: 182, right: 10, bottom: 192 }]];
  let i = 0;
  const r = await measureWhenStill({}, async () => readings[Math.min(i++, readings.length - 1)], { sleep: async () => {} });
  assert.equal(r.rects[0].top, 182);
  assert.equal(r.settled, true);
  assert.equal(r.waiting, null);
});

test('measureWhenStill gives up after its time on a page that keeps moving, and says so', async () => {
  let t = 0, y = 0;
  const r = await measureWhenStill({ evaluate: async () => 'images' }, async () => [{ left: 0, top: y++, right: 1, bottom: 1 }], { sleep: async () => { t += 100; }, now: () => t, stillMs: 300 });
  assert.equal(r.settled, false);
  assert.equal(r.waiting, 'images');
});

test('a spacing check measures the boxes of the page that stood still, and carries the window size', async () => {
  // The picture above the heading loads after the first reading: the heading moves down 72 px.
  let reads = 0;
  const moving = { get box() { return reads++ < 2 ? box(0, 110) : box(0, 182); }, text: 'Thank you for your order!' };
  const page = Object.assign(mockPage({ '#h': moving, '#c': { box: { x: 0, y: 0, width: 400, height: 400 }, text: '' } }), { viewportSize: () => ({ width: 1280, height: 900 }) });
  const r = await checkSpacing(page, action({ mode: 'padding', element1Selector: '#h', element2Selector: '#c', expectedPadding: { top: 182 }, tolerance: 4 }), { timeoutMs: 200, settle: { everyMs: 1 } });
  assert.equal(r.errorMessage, undefined);
  assert.equal(r.actualPadding.top, 182);
  assert.equal(r.passed, true);
  assert.deepEqual(r.measuredAt, { width: 1280, height: 900 });
  assert.equal(r.settled, true);
  assert.equal(r.errorMessage, undefined);
});

test('a spacing check that does not hold says what differed and in which window', () => {
  const details = [{ direction: 'top', expected: 182, actual: 109.9, tolerance: 4, passed: false }, { direction: 'left', expected: 460, actual: 460, tolerance: 4, passed: true }, { direction: 'right', expected: 460, actual: 475, tolerance: 4, passed: false }];
  assert.equal(spacingFailureSentence(details, { measuredAt: { width: 1280, height: 900 }, settled: true }),
    'The space above it is 109.9 px, expected 182 px (4 px either way is allowed); the space to its right is 475 px, expected 460 px (4 px either way is allowed). Measured in a window of 1280 × 900, after the page’s fonts and images had loaded and the page stood still.');
  assert.equal(spacingFailureSentence(details.slice(0, 1), { measuredAt: { width: 1280, height: 900 }, settled: false, waiting: 'images' }),
    'The space above it is 109.9 px, expected 182 px (4 px either way is allowed). Measured in a window of 1280 × 900 while the page was still changing (its images had not loaded after 5 s), so another run may measure something else.');
  assert.equal(spacingFailureSentence([{ direction: 'left', passed: true }]), null);
  // The plain sentence keeps to the approved words.
  assert.doesNotMatch(spacingFailureSentence(details, {}), /element|selector|locator|node|picture/i);
});
