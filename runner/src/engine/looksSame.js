// "Looks the same as last time" (`assert-looks-same` step). The step takes a picture of the page as it is in the window, or of one part of
// it, and compares it with the ACCEPTED picture of that step: nothing may have moved,
// changed colour or gone missing. The platform keeps the accepted picture (backend
// services/lookService.js), one per where it is taken: device, browser engine and the
// computer's kind, because the same page is not drawn the same on a Mac and on Linux.
//
//   - No accepted picture yet: this one becomes it, and the step is WARNED so a person
//     looks at it once.
//   - Same: passed. Different: failed, and the picture is handed to the platform so the
//     run's page can show both and a person can say "this is how it looks now".
//   - A run cannot change the accepted picture by itself.
//
// Spec (JSON in action.value): { target: words, ignore: [css selectors], strictness: 'exact' | 'normal' | 'loose', whole?, mayDiffer? }
// `ignore`: parts painted over before comparing (a date, an avatar, an advertisement).
// Only a step that came from code has the last two (desktop app 1.1.39, backend stepVersions.js):
// `whole: true`: the page from top to bottom, also what lies below the window (a step without an
// element only); `mayDiffer: { share }`: the part of the picture the code lets differ, in place of
// the level's (a point still counts at the level's sensitivity).
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { findElement } from './selfHealingLocator.js';
import { namesElement, fromCode, checkWaitOf } from './codeLocator.js';

export const LOOK_MAX_BYTES = 2 * 1024 * 1024;
// And in pixels (the platform refuses more too): a picture is decoded here to be compared,
// and a small file can claim an enormous one. Read from the file's own header BEFORE
// decoding; an interlaced file is refused because its decoding is not bounded.
export const LOOK_MAX_PIXELS = 10_000_000;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export function pictureFacts(png) {
  if (!Buffer.isBuffer(png) || png.length < 33 || !png.subarray(0, 8).equals(PNG_SIGNATURE) || png.toString('latin1', 12, 16) !== 'IHDR') throw new Error('The screenshot is not a PNG');
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  if (!(width > 0 && height > 0)) throw new Error('The screenshot has no size');
  if (png.length > LOOK_MAX_BYTES) throw new Error('The screenshot is larger than 2 MB: compare a part of the page instead of all of it');
  if (width * height > LOOK_MAX_PIXELS) throw new Error('The screenshot has more than 10 million pixels: compare a part of the page instead of all of it');
  if (png[28] !== 0) throw new Error('The screenshot is an interlaced PNG, which is not compared');
  if (png[24] > 8) throw new Error('The screenshot has more than 8 bits a channel, which is not compared');
  return { width, height };
}
// How much of the picture may differ: none, a thousandth (one glyph's edge), a hundredth.
export const LOOK_TOLERANCE = { exact: 0, normal: 0.001, loose: 0.01 };
// And how different two pixels must be to count as different at all (0 = any difference,
// 1 = black against white). The comparison library's own default (0.1) does not see a
// cream card that turned pale pink, which is exactly what this step is for; "normal" is
// well below it. The same page drawn twice by the same browser on the same computer is
// the same to the pixel, so being this sensitive costs nothing.
export const LOOK_PIXEL = { exact: 0, normal: 0.04, loose: 0.1 };
export const NOT_COMPARED_LOCAL = 'Not compared: this computer is set to keep its screenshots to itself, so there is no accepted screenshot to compare with. It is compared in the cloud and on computers that are not set that way.';
export const NOT_COMPARED_HERE = 'Not compared in this way of running: no accepted screenshot is kept for it. It is compared in runs the platform starts: in the cloud, on a computer with the desktop app, from the command line.';
export const FIRST_PICTURE = 'This is the first screenshot of this step here, so there was nothing to compare it with: it is kept as how the step should look from now on. Look at it once on this run\'s page.';
// A picture of the whole page counts toward what the workspace keeps. If the server ever refuses
// to keep a new one (backend lookService.offerLook, STORAGE_FULL; never in this edition by default),
// The step is then not compared, and never failed for it, as a run's screenshots are not kept then.
export const NOT_KEPT_FULL = 'Not compared: the server is not keeping new screenshots of the whole page right now, so there is nothing to compare with. Once it keeps them again, the next run keeps one.';
const storageFull = (err) => !!err && err.code === 'STORAGE_FULL';

// Where a run takes its pictures: what an accepted picture belongs to, besides the run's
// device. The same part of a page is drawn differently by another engine, on another kind
// of computer (its fonts), and by Chrome with a window than without one (measured: form
// controls come out a few pixels taller). On a customer's BrowserStack browser the
// computer is theirs: its system by name.
const word = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9_.]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
export function lookPlace({ engine = 'chromium', grid = null, headless = true, platform = process.platform } = {}) {
  if (grid) return { engine: word(grid.browser) || 'chromium', platform: word(`browserstack ${grid.os || ''} ${grid.osVersion || ''}`), headed: true };
  return { engine: word(engine) || 'chromium', platform: word(platform), headed: !headless };
}

export function parseLooksSpec(value) {
  let spec = value;
  if (typeof value === 'string') {
    if (value.trim() === '') spec = {};
    else { try { spec = JSON.parse(value); } catch { throw new Error('The settings of this step cannot be read (its value is not valid JSON)'); } }
  }
  if (spec == null) spec = {};
  if (typeof spec !== 'object' || Array.isArray(spec)) throw new Error('This step does not say what to compare');
  // A share the platform would not take from a file (half the picture or more) is no share: the level decides.
  const share = spec.mayDiffer && typeof spec.mayDiffer === 'object' ? spec.mayDiffer.share : undefined;
  return {
    target: typeof spec.target === 'string' ? spec.target.slice(0, 120) : '',
    ignore: Array.isArray(spec.ignore) ? spec.ignore.filter(s => typeof s === 'string' && s.trim()).map(s => s.trim()).slice(0, 20) : [],
    strictness: Object.prototype.hasOwnProperty.call(LOOK_TOLERANCE, spec.strictness) ? spec.strictness : 'normal',
    // Only when there are: a step as recorded reads exactly as it always did.
    ...(spec.whole === true ? { whole: true } : {}),
    ...(typeof share === 'number' && share >= 0 && share < 0.5 ? { mayDiffer: { share } } : {}),
  };
}

// Two PNGs → { same, changed (the part of the picture that differs, 0..1), sizeChanged? }.
export function comparePictures(acceptedPng, takenPng, { tolerance = LOOK_TOLERANCE.normal, pixel = LOOK_PIXEL.normal } = {}) {
  pictureFacts(acceptedPng); pictureFacts(takenPng);
  const a = PNG.sync.read(acceptedPng), b = PNG.sync.read(takenPng);
  if (a.width !== b.width || a.height !== b.height) return { same: false, changed: 1, sizeChanged: { from: `${a.width}×${a.height}`, to: `${b.width}×${b.height}` } };
  const differing = pixelmatch(a.data, b.data, null, a.width, a.height, { threshold: pixel });
  const changed = differing / (a.width * a.height);
  return { same: changed <= tolerance, changed, pixels: differing };
}
export function percentWords(changed) {
  const pct = changed * 100;
  return pct >= 10 ? `${Math.round(pct)}%` : pct >= 1 ? `${Math.round(pct * 10) / 10}%` : pct >= 0.01 ? `${Math.round(pct * 100) / 100}%` : 'less than 0.01%';
}
// "Card “Linen shirt” does not look the same…": the part by its own words (they often
// carry a quoted name already), "This part" for a step that has an element and no words
// for it, "The page" for a step without one.
export function looksFailureMessage(spec, cmp, { part = false } = {}) {
  const what = spec.target ? spec.target.charAt(0).toUpperCase() + spec.target.slice(1) : part ? 'This part' : spec.whole ? 'The page from top to bottom' : 'The page';
  if (cmp.sizeChanged) return `${what} does not look the same as the accepted screenshot: its size changed from ${cmp.sizeChanged.from} to ${cmp.sizeChanged.to}`;
  const allowed = !spec.mayDiffer ? '' : spec.mayDiffer.share ? ` (up to ${percentWords(spec.mayDiffer.share)} may differ)` : ' (nothing may differ)';
  return `${what} does not look the same as the accepted screenshot: ${percentWords(cmp.changed)} of it changed${allowed}`;
}

// The picture of the step: the element, or the page as the window shows it (from top to
// bottom with `whole`). Taken until
// two in a row are the same (a late image, a font that just arrived), at most 5 times.
export async function takeLook(page, action, spec, { timeoutMs = 10000 } = {}) {
  const hasLocators = namesElement(action);
  let found = null;
  if (hasLocators) found = await findElement(page, action, { timeoutMs });
  await page.evaluate(() => (document.fonts && document.fonts.ready ? document.fonts.ready.then(() => true) : true)).catch(() => {});
  // A part taller or wider than any picture that is kept is refused before the browser is
  // asked to draw it (an endless list, a whole article).
  if (found) {
    const box = await found.locator.boundingBox().catch(() => null);
    if (box && box.width * box.height > LOOK_MAX_PIXELS) throw new Error('This part of the page is too large for a screenshot (more than 10 million pixels): compare a smaller part');
  }
  // The page from top to bottom: so is an endless page, before it is drawn.
  const whole = !found && spec.whole === true;
  if (whole) {
    const size = await page.evaluate(() => { const d = document.documentElement, b = document.body; return { w: Math.max(d.scrollWidth, b ? b.scrollWidth : 0), h: Math.max(d.scrollHeight, b ? b.scrollHeight : 0) }; });
    if (size.w * size.h > LOOK_MAX_PIXELS) throw new Error('The page from top to bottom is too large for a screenshot (more than 10 million pixels): compare a part of it instead');
  }
  const options = { type: 'png', animations: 'disabled', caret: 'hide', scale: 'css', mask: spec.ignore.map(sel => page.locator(sel)) };
  const take = (more) => (found ? found.locator.screenshot({ ...options, ...more }) : page.screenshot({ ...options, fullPage: whole, ...more }));
  // Once more when the page is replaced under it, as the picture of a step is (screenshotCapture.js).
  const shoot = () => (fromCode(action) ? take({ timeout: 3000 }).catch(() => take()) : take());
  let last = await shoot();
  for (let i = 0; i < 4; i++) {
    await new Promise(r => setTimeout(r, 150));
    const next = await shoot();
    if (Buffer.compare(next, last) === 0) break;
    last = next;
  }
  return { png: last, selectorUsed: found?.selectorUsed ?? null, locatorLog: found?.locatorLog ?? null };
}

// `context.looks`: { get(runId, actionId, where) → Buffer | null, offer(runId, actionId, sequence, png, where) }
// or { unavailable: 'local' }, from whoever runs the engine (runner worker.js `looksFor`).
export async function handleLooksSame(page, action, context = {}) {
  const spec = parseLooksSpec(action.value);
  const looks = context.looks;
  if (!looks || looks.unavailable || !action.id || !context.runId) {
    return { selectorUsed: null, skipped: true, note: looks?.unavailable === 'local' ? NOT_COMPARED_LOCAL : NOT_COMPARED_HERE, visualComparison: { kind: 'looks', notCompared: true } };
  }
  let { png, selectorUsed, locatorLog } = await takeLook(page, action, spec);
  let size = pictureFacts(png);
  const where = context.lookPlace || lookPlace();
  const accepted = await looks.get(context.runId, action.id, where);
  // The code's share in place of the level's; how far off a point must be stays the level's.
  const compare = () => comparePictures(accepted, png, { tolerance: spec.mayDiffer ? spec.mayDiffer.share : LOOK_TOLERANCE[spec.strictness], pixel: LOOK_PIXEL[spec.strictness] });
  let cmp = accepted ? compare() : null;
  // A check that came from code looks again until it is the same or its time is up, as the
  // code's own does: the page may still be drawing, or be about to be replaced.
  for (const until = Date.now() + checkWaitOf(action, 0); cmp && !cmp.same && Date.now() < until;) {
    await new Promise(r => setTimeout(r, 500));
    ({ png, selectorUsed, locatorLog } = await takeLook(page, action, spec));
    size = pictureFacts(png);
    cmp = compare();
  }
  const base = { kind: 'looks', where, width: size.width, height: size.height, strictness: spec.strictness, ...(spec.mayDiffer ? { mayDiffer: spec.mayDiffer } : {}) };
  if (!accepted) {
    try { await looks.offer(context.runId, action.id, action.sequence, png, where); }
    catch (err) {
      if (!storageFull(err)) throw err;
      return { selectorUsed, locatorLog, skipped: true, note: NOT_KEPT_FULL, visualComparison: { kind: 'looks', notCompared: true, notKept: 'full' } };
    }
    return { selectorUsed, locatorLog, warned: true, warning: FIRST_PICTURE, visualComparison: { ...base, first: true, offered: true } };
  }
  if (cmp.same) return { selectorUsed, locatorLog, visualComparison: { ...base, changed: cmp.changed } };
  // What it looks like now goes to the platform: the run's page shows both, and a person may accept it.
  // Not kept when the server refuses to keep it (a picture of the whole page): the page says so.
  const kept = await looks.offer(context.runId, action.id, action.sequence, png, where).then(() => true, (err) => !storageFull(err));
  throw Object.assign(new Error(looksFailureMessage(spec, cmp, { part: !!selectorUsed })), { details: { ...base, changed: cmp.changed, ...(cmp.sizeChanged ? { sizeChanged: cmp.sizeChanged } : {}), ...(kept ? { offered: true } : { offered: false, notKept: 'full' }) }, locatorLog });
}
