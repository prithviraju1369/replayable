import { findElement } from './selfHealingLocator.js';

// A spacing check measures the gap between two recorded elements, or (mode 'padding') how
// far an element sits from the edges of its container. Each end is located
// the way a click is (selfHealingLocator over the recorded chain), then confirmed by its
// visible text so a selector that matches several elements cannot silently measure a
// lookalike. The extension's in-browser replay (replay/stepExecutor.js) does the same.
const SPACING_TIMEOUT_MS = 15000;

// Mirrors selectors/shadowQuery.js textSample in the extension: same slice on both ends
// so the comparison is exact.
export const TEXT_SAMPLE_LENGTH = 80;
// The cut can end on a space: taken off, so that a sample of a sample is the same sample.
// (It was not, and a check whose text had a space at the 80th place failed with "found
// something other than what was recorded" on the very element that was recorded.)
export function textSample(text) { return String(text || '').replace(/\s+/g, ' ').trim().slice(0, TEXT_SAMPLE_LENGTH).trimEnd(); }

// Which selectors one end replays with: the chain the recorder stored (element1Selectors),
// or the single selector of a check added from the dashboard or recorded before chains
// were kept.
export function spacingSelectors(scd, n) {
  const chain = scd?.[`element${n}Selectors`];
  const list = Array.isArray(chain) && chain.length ? chain : [scd?.[`element${n}Selector`]];
  return list.filter(Boolean);
}

// Did the selector land on the element that was measured? No recorded text (an image, an
// icon) means nothing to compare.
export function spacingTextMismatch(recorded, actual) {
  const want = textSample(recorded);
  if (!want) return null;
  const got = textSample(actual);
  return want === got ? null : { expected: want, actual: got };
}

// A padding check (`mode: 'padding'`) measures an element inside its container instead of
// the gap between two elements: element 1 is the inner element, element 2 the container,
// and `expectedPadding` holds the distance from each chosen side of the inner element to
// the same side of the container ({ top?, right?, bottom?, left? }, only the sides the
// person picked). Both ends are located and confirmed exactly like a gap check's. The
// extension's replay (replay/stepExecutor.js) has the same four functions.
export const PADDING_SIDES = ['top', 'right', 'bottom', 'left'];
export function isPaddingCheck(scd) { return scd?.mode === 'padding'; }
// The sides a padding check expects, in a fixed order, numbers only.
export function paddingExpectations(scd) {
  const want = scd?.expectedPadding && typeof scd.expectedPadding === 'object' ? scd.expectedPadding : {};
  return PADDING_SIDES.filter(side => want[side] != null && want[side] !== '' && Number.isFinite(Number(want[side]))).map(side => [side, Number(want[side])]);
}
// Distance from each edge of `inner` to the same edge of `container` (rects with
// left/top/right/bottom). Negative when the inner element sticks out on that side.
export function paddingDistances(inner, container) {
  const round = (v) => Math.round(v * 10) / 10;
  return { top: round(inner.top - container.top), right: round(container.right - inner.right), bottom: round(container.bottom - inner.bottom), left: round(inner.left - container.left) };
}
export function paddingDetails(scd, actual) {
  const tolerance = scd.tolerance ?? 4;
  return paddingExpectations(scd).map(([side, expected]) => ({ direction: side, expected, actual: actual[side], tolerance, passed: Math.abs(actual[side] - expected) <= tolerance }));
}

const failure = (errorMessage, extra = {}) => ({ passed: false, actualH: null, actualV: null, details: [], errorMessage, ...extra });

// ── Measured when the page stands still ───────────────────────────────────────
// A page is still moving right after the step that opened it: an image above the measured part
// that has not loaded yet has no height, a web font that has not arrived gives a text another
// width. Measured then, the same page at the same window size gave 109.9 px on one run and
// 181.9 px on the next (the practice shop's "Thank you for your order!": the picture above it is
// 72 px tall), and 505 px against 460 px while the font was on its way. So before the boxes are
// read: the page's fonts are in, the images a person sees are loaded (one that is still to come
// below the window, `loading="lazy"`, is not waited for), and the boxes read twice in a row give
// the same numbers. Every wait has an end; when one runs out the check still measures, and says
// in its failure that the page was still changing. The extension's replay
// (replay/stepExecutor.js) does the same.
export const SETTLE_LOAD_MS = 5000;     // for fonts and images
export const SETTLE_STILL_MS = 3000;    // for the boxes to stop moving
export const SETTLE_EVERY_MS = 100;
/* c8 ignore start */
// Runs in the page. Resolves 'ready', or what was still on its way when the time ran out.
export function pageLoadedInPage(limitMs) {
  const seen = (img) => {
    if (img.loading !== 'lazy') return true;
    const r = img.getBoundingClientRect();
    return r.bottom > 0 && r.top < (window.innerHeight || 0) && r.right > 0 && r.left < (window.innerWidth || 0);
  };
  const pending = () => [...document.images].filter(img => !img.complete && (img.currentSrc || img.src) && seen(img));
  const fontsLoading = () => !!document.fonts && document.fonts.status === 'loading';
  return new Promise((resolve) => {
    const started = Date.now();
    const look = () => {
      const images = pending().length, fonts = fontsLoading();
      if (!images && !fonts) return resolve('ready');
      if (Date.now() - started >= limitMs) return resolve(images && fonts ? 'fonts and images' : images ? 'images' : 'fonts');
      setTimeout(look, 50);
    };
    // A font is asked for only once a text that uses it is laid out: one frame first.
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(look, 0)); else look();
  });
}
/* c8 ignore stop */
const sameRects = (a, b) => !!a && !!b && a.length === b.length && a.every((r, i) => ['left', 'top', 'right', 'bottom'].every(k => Math.abs(r[k] - b[i][k]) < 0.05));
/**
 * Reads the boxes with `measure` (→ [rect, rect]) until two readings in a row are the same.
 * → { rects, settled, waiting }: `settled` false when the page was still changing at the end;
 * `waiting` names what had not loaded ('fonts', 'images', 'fonts and images') or null.
 */
export async function measureWhenStill(page, measure, { loadMs = SETTLE_LOAD_MS, stillMs = SETTLE_STILL_MS, everyMs = SETTLE_EVERY_MS, sleep = (ms) => new Promise(r => setTimeout(r, ms)), now = Date.now } = {}) {
  let waiting = null;
  if (typeof page?.evaluate === 'function') {
    const state = await page.evaluate(pageLoadedInPage, loadMs).catch(() => 'ready');
    if (state && state !== 'ready') waiting = String(state);
  }
  const started = now();
  let last = await measure();
  for (;;) {
    await sleep(everyMs);
    const next = await measure();
    if (sameRects(last, next)) return { rects: next, settled: !waiting, waiting };
    last = next;
    if (now() - started >= stillMs) return { rects: last, settled: false, waiting };
  }
}
/** The window the page was measured in: { width, height } or null. */
export async function windowSizeOf(page) {
  const v = typeof page?.viewportSize === 'function' ? page.viewportSize() : null;
  if (v && v.width && v.height) return { width: v.width, height: v.height };
  if (typeof page?.evaluate !== 'function') return null;
  const w = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight })).catch(() => null);
  return w && Number(w.width) > 0 && Number(w.height) > 0 ? { width: Number(w.width), height: Number(w.height) } : null;
}
// What a check that did not hold says: each space that differed, with the window it was measured
// in, in the words of the test page and the run page (frontend lib/runTrace.ts checkSummary). A
// page that was still changing is named, because the next run may then measure something else.
const SPACE_WHERE = { horizontal: 'across', vertical: 'down', top: 'above it', right: 'to its right', bottom: 'below it', left: 'to its left' };
export function spacingFailureSentence(details, { measuredAt = null, settled = true, waiting = null } = {}) {
  const miss = (details || []).filter(d => d && d.passed === false);
  if (!miss.length) return null;
  const spaces = miss.map((d, i) => `${i ? 'the' : 'The'} space ${SPACE_WHERE[d.direction] || 'on one side'} ${d.actual == null ? 'could not be measured' : `is ${d.actual} px`}, expected ${d.expected} px (${d.tolerance} px either way is allowed)`).join('; ');
  const size = measuredAt ? ` in a window of ${measuredAt.width} × ${measuredAt.height}` : '';
  const how = settled
    ? `Measured${size}, after the page’s fonts and images had loaded and the page stood still.`
    : `Measured${size} while the page was still changing${waiting ? ` (its ${waiting} had not loaded after ${Math.round(SETTLE_LOAD_MS / 1000)} s)` : ''}, so another run may measure something else.`;
  return `${spaces}. ${how}`;
}

async function locateEnd(page, n, selectors, recordedText, timeoutMs) {
  const pseudo = Object.fromEntries(selectors.map((sel, i) => [`locator_value_${i + 1}`, sel]));
  const { locator, selectorUsed, locatorLog } = await findElement(page, pseudo, { timeoutMs });
  const box = await locator.boundingBox();
  if (!box) throw Object.assign(new Error(`The ${n === 1 ? 'first' : 'second'} part of the spacing check is on the page but takes no room there (${selectorUsed})`), { locatorLog });
  const text = typeof locator.evaluate === 'function'
    ? await locator.evaluate(el => el.innerText ?? el.textContent ?? '').catch(() => '')
    : '';
  const mismatch = spacingTextMismatch(recordedText, text);
  if (mismatch) throw Object.assign(new Error(`The ${n === 1 ? 'first' : 'second'} part of the spacing check is not what was measured when the check was made: it read “${mismatch.expected}” then and reads “${mismatch.actual}” now`), { locatorLog });
  return { rect: rectOf(box), locator, selectorUsed, text: textSample(text), locatorLog };
}
const rectOf = (box) => ({ left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height });

export async function checkSpacing(page, action, { timeoutMs = SPACING_TIMEOUT_MS, settle = {} } = {}) {
  const scd = action.visual_check_data;
  const sel1 = spacingSelectors(scd, 1), sel2 = spacingSelectors(scd, 2);
  if (!scd || !sel1.length || !sel2.length) return failure('Missing spacing check data (element1Selector or element2Selector)');
  const padding = isPaddingCheck(scd);
  const modeOf = padding ? { mode: 'padding' } : {};
  if (padding && !paddingExpectations(scd).length) return failure('Missing padding check data (expectedPadding names no side)', modeOf);

  const locatorLogs = {};
  const ends = [];
  for (const [n, selectors, recordedText] of [[1, sel1, scd.element1Text], [2, sel2, scd.element2Text]]) {
    try {
      const end = await locateEnd(page, n, selectors, recordedText, timeoutMs);
      locatorLogs[`element${n}`] = end.locatorLog;
      ends.push(end);
    } catch (err) {
      locatorLogs[`element${n}`] = err.locatorLog ?? null;
      const message = /^(?:Element \d|The (?:first|second) part of the spacing check)/.test(err.message) ? err.message : `The ${n === 1 ? 'first' : 'second'} part of the spacing check is not on the page (${selectors[0]})`;
      return failure(message, { locatorLogs, ...modeOf });
    }
  }

  // Both boxes read again once the page stands still (measureWhenStill): what locateEnd read is
  // only the fallback for a box that went away in between.
  const still = await measureWhenStill(page, async () => Promise.all(ends.map(async (e) => { const box = await e.locator.boundingBox().catch(() => null); return box ? rectOf(box) : e.rect; })), settle);
  const [r1, r2] = still.rects;
  const measuredAt = await windowSizeOf(page);
  const how = { ...(measuredAt ? { measuredAt } : {}), settled: still.settled, ...(still.waiting ? { waiting: still.waiting } : {}) };
  const said = (details) => { const errorMessage = spacingFailureSentence(details, how); return errorMessage ? { errorMessage } : {}; };
  const matched = { element1: { selectorUsed: ends[0].selectorUsed, text: ends[0].text }, element2: { selectorUsed: ends[1].selectorUsed, text: ends[1].text } };
  if (padding) {
    const actualPadding = paddingDistances(r1, r2);
    const details = paddingDetails(scd, actualPadding);
    return { passed: details.every(d => d.passed), mode: 'padding', actualH: null, actualV: null, actualPadding, details, matched, locatorLogs, ...how, ...said(details) };
  }
  // Mirror the ActionBuilder polarity: use the positive gap (closest edges)
  const hGap1 = r2.left - r1.right;   // positive when el2 is right of el1
  const hGap2 = r1.left - r2.right;   // positive when el2 is left of el1
  const vGap1 = r2.top - r1.bottom;   // positive when el2 is below el1
  const vGap2 = r1.top - r2.bottom;   // positive when el2 is above el1
  const round = (v) => Math.round(v * 10) / 10;
  const actualH = hGap1 >= 0 ? round(hGap1) : (hGap2 >= 0 ? round(hGap2) : null);
  const actualV = vGap1 >= 0 ? round(vGap1) : (vGap2 >= 0 ? round(vGap2) : null);

  const tolerance = scd.tolerance ?? 4;
  const details = [];
  if (scd.expectedH !== null && scd.expectedH !== undefined) {
    const diff = actualH === null ? Infinity : Math.abs(actualH - scd.expectedH);
    details.push({ direction: 'horizontal', expected: scd.expectedH, actual: actualH, tolerance, passed: diff <= tolerance });
  }
  if (scd.expectedV !== null && scd.expectedV !== undefined) {
    const diff = actualV === null ? Infinity : Math.abs(actualV - scd.expectedV);
    details.push({ direction: 'vertical', expected: scd.expectedV, actual: actualV, tolerance, passed: diff <= tolerance });
  }

  return { passed: details.length > 0 && details.every(d => d.passed), actualH, actualV, details, matched, locatorLogs, ...how, ...said(details) };
}
