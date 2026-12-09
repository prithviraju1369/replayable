// Steps that came from code (backend lib/codeImport). Such a step carries `action.code`:
//
//   locator  how the code finds the element ({ css } | { xpath } | { testId } | { role, name }
//            | { label } | { placeholder } | { text } | { alt } | { title }, with any of in,
//            has, hasText, nth, visible, frame), in the format's own words
//   key      a fingerprint of it: which locator a run's selectors were taken for
//   shown    the locator as a person who writes code reads it
//   own      the code's own CSS or XPath, when that says exactly the same
//   always   looked up this way every time: the element is not there to be read ("is not
//            shown"), or the locator holds a value of the run ({{ORDER_NUMBER}})
//   within   how long the code waits for it, when that is longer than usual (ms)
//   learned  the selectors a run has taken; then the step is found by them like any other
//   strict   the code refuses a locator that finds more than one element (Playwright)
//   each     every element it finds is looked at ("each of them is shown")
//   seen     a check of "shown" or "not shown" means it as Cypress's be.visible does: an element
//            that is transparent, or inside one that is, is not shown (`transparent`)
// and what is not about finding it: `guard` (testExecutor.js), `matchCase` (a text on the
// page, assertHandlers.js) and `dialogs` (dialogs.js).
//
// The first time, the element is found with Playwright's own locators, which mean what the
// code's do. Then the recorder's own selector code reads it where it stands, so from the
// next run on the step is found the way a recorded one is: by a chain of selectors that
// vote. What a run took is sent back with the step's result (`locatorLog.learned`), and the
// platform keeps it when the step passed.
import { selectorsOf } from '../agent/vendor/selectors_page.js';

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const POLL_MS = 200;
// How long to wait for selectors that name the element, once it has been found: a page that
// is still drawing has nothing unique about it yet. After this the step goes on without.
const LEARN_WAIT_MS = 3000;
const MAX_MATCHES = 200;

/** Did this step come from code? */
export const fromCode = (action) => isObject(action?.code);
/** Is this step's element looked for with the code's own locator? */
export function usesCode(action) {
  const c = action?.code;
  return isObject(c) && isObject(c.locator) && (c.always === true || !Array.isArray(c.learned) || !c.learned.length || ![1, 2, 3, 4, 5, 6, 7].some(i => action[`locator_value_${i}`]));
}
/** Does the step name an element at all, by selectors or by the code's locator? */
export function namesElement(action) {
  return [1, 2, 3, 4, 5, 6, 7].some(i => action?.[`locator_value_${i}`]) || (isObject(action?.code) && isObject(action.code.locator));
}
/** How long a step waits: the engine's own time, or the code's when that is longer. */
export function waitOf(action, ms) {
  const own = Number(action?.code?.within);
  return Number.isFinite(own) && own > ms ? Math.min(own, 120000) : ms;
}
// How long a check that came from code waits for what it is about, at least. A recorded check
// of a text, a state or a count has 5 s; the instructions for code promise 10.
export const CODE_CHECK_MS = 10000;
/** How long a check waits: its own time, at least what code is given, or the code's own when that is longer. */
export function checkWaitOf(action, ms) {
  return waitOf(action, fromCode(action) ? Math.max(ms, CODE_CHECK_MS) : ms);
}
// What a click opens (a dialog, a tab) is looked for that much longer by a step that came from
// code, as that step comes up to 3 s sooner after the click (testExecutor.js navigationSettleFor).
/** How long a step waits for what the step before it opens. */
export function openWaitOf(action, ms) {
  return waitOf(action, fromCode(action) ? ms + 3000 : ms);
}

const cssString = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const textOrPattern = (v) => (isObject(v) ? new RegExp(String(v.pattern), v.ignoreCase ? 'i' : '') : String(v));

// The locator as one of Playwright's own. `root` is the page, or a frame of it.
export function toPlaywright(root, l, depth = 0) {
  if (!isObject(l) || depth > 8) throw new Error('The locator of this step cannot be read');
  let from = root;
  // A frame named on the same level as `in` is the frame of both.
  if (l.in) from = toPlaywright(root, l.frame && !l.in.frame ? { ...l.in, frame: l.frame } : l.in, depth + 1);
  else if (l.frame) from = toPlaywright(root, l.frame, depth + 1).first().contentFrame();
  let loc;
  if (l.css != null) loc = from.locator(`css=${l.css}`);
  else if (l.xpath != null) loc = from.locator(`xpath=${l.xpath}`);
  else if (l.testId != null) loc = from.locator(`css=[${l.attr || 'data-testid'}=${cssString(l.testId)}]`);
  else if (l.role != null) loc = from.getByRole(String(l.role), { ...(l.name != null ? { name: textOrPattern(l.name) } : {}), ...(l.exact === true ? { exact: true } : {}), ...Object.fromEntries(['checked', 'pressed', 'expanded', 'selected', 'disabled'].filter(k => typeof l[k] === 'boolean').map(k => [k, l[k]])), ...(Number.isInteger(l.level) ? { level: l.level } : {}) });
  else if (l.label != null) loc = from.getByLabel(textOrPattern(l.label), { exact: l.exact === true });
  else if (l.placeholder != null) loc = from.getByPlaceholder(textOrPattern(l.placeholder), { exact: l.exact === true });
  else if (l.text != null) loc = from.getByText(textOrPattern(l.text), { exact: l.exact === true });
  else if (l.alt != null) loc = from.getByAltText(textOrPattern(l.alt), { exact: l.exact === true });
  else if (l.title != null) loc = from.getByTitle(textOrPattern(l.title), { exact: l.exact === true });
  else throw new Error('The locator of this step names nothing');
  if (l.hasText != null) loc = loc.filter({ hasText: textOrPattern(l.hasText) });
  if (l.has != null) {
    // What it holds is looked for in the same document.
    const frame = frameOf(l);
    loc = loc.filter({ has: toPlaywright(frame ? toPlaywright(root, frame, depth + 1).first().contentFrame() : root, l.has, depth + 1) });
  }
  if (l.hasNotText != null) loc = loc.filter({ hasNotText: textOrPattern(l.hasNotText) });
  if (l.hasNot != null) {
    const frame = frameOf(l);
    loc = loc.filter({ hasNot: toPlaywright(frame ? toPlaywright(root, frame, depth + 1).first().contentFrame() : root, l.hasNot, depth + 1) });
  }
  // Either of two, in the order they stand on the page.
  if (l.or != null) loc = loc.or(toPlaywright(root, l.or, depth + 1));
  if (l.visible === true) loc = loc.filter({ visible: true });
  if (l.visible === false) loc = loc.filter({ visible: false });
  if (l.nth != null) loc = Number(l.nth) === -1 ? loc.last() : loc.nth(Number(l.nth));
  return loc;
}
const frameOf = (l) => l.frame || (l.in ? frameOf(l.in) : null);

// The page is loading, or drawing itself again: ask once more. Anything else a lookup says
// is about the locator itself and will not change by asking again.
const PASSING = /execution context was destroyed|navigat|cannot find context|unable to adopt element|could not find (?:object|node)|no node with given id|frame (?:was|got) detached|context was destroyed|not attached|detached|has been closed|no frame|failed to find frame/i;
const badLocator = (action, err) => Object.assign(new Error(`The code's own locator (${action.code.shown || 'of this step'}) cannot be used: ${String(err?.message || err).split('\n')[0].replace(/^locator\.\w+: /, '')}`), { badLocator: true });

// Every element the locator finds now, as handles (the exact nodes), or null while the page
// cannot answer.
// A page that does not answer (a script that never ends) is not waited for without end.
// The error of the time that ran out is `silent`; what the promise says later is swallowed.
const ANSWER_MS = 20000;
export const inTime = (promise, ms = ANSWER_MS) => {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('The page did not answer within 20 seconds'), { silent: true })), ms); });
  promise.catch(() => {});
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
};
// What Cypress's contains() finds first when a text stands in several things: what can be
// pressed, before the words themselves. Only the first of them.
const PREFERRED = ['input[type=submit]', 'button', 'a', 'label'];
async function preferredOf(page, l, action) {
  const { text, prefer: _p, hasText, has, nth, visible, ...base } = l;
  if (visible != null || has != null || hasText != null) return null;
  for (const tag of PREFERRED) {
    const way = tag.startsWith('input') ? { ...base, css: `${tag}[value*=${cssString(isObject(text) ? text.plain ?? '\u0000' : text)}]` } : { ...base, css: tag, hasText: text };
    const found = await handlesOf(page, way, action);
    if (found == null) return undefined;
    if (found.length) { release(found, found[nth === -1 ? found.length - 1 : nth || 0]); const one = found[nth === -1 ? found.length - 1 : nth || 0]; if (one) return { handles: [one], way: { ...way, nth: nth ?? 0 } }; }
  }
  return null;
}
export async function handlesOf(page, locator, action) {
  if (locator?.prefer === true && locator.text != null) {
    const first = await preferredOf(page, locator, action);
    if (first === undefined) return null;
    if (first) return Object.assign(first.handles, { way: first.way });
    const { prefer: _p, ...plain } = locator;
    const words = await handlesOf(page, plain, action);
    if (words && words.length > 1 && plain.nth == null) { release(words, words[0]); return [words[0]]; }
    return words;
  }
  let all;
  try { all = toPlaywright(page, locator); } catch (err) { throw badLocator(action, err); }
  try { return await inTime(all.elementHandles()); }
  catch (err) {
    const message = String(err?.message || err);
    if (err?.silent) throw Object.assign(err, { badLocator: true });
    if (PASSING.test(message)) return null;
    // A frame that is not there yet has nothing in it.
    if (/frame|iframe|contentFrame/i.test(message) && !/selector|unexpected token|not a valid/i.test(message)) return null;
    throw badLocator(action, err);
  }
}
const release = (handles, kept) => { for (const h of handles || []) if (h !== kept) h.dispose?.().catch(() => {}); };

// ── Transparent ──────────────────────────────────────────────────────────────
// Runs in the page. Is the element, or anything around it, transparent (its computed opacity is
// 0; 0.01 is not)? Cypress's rule for be.visible: the walk goes out of shadow roots to their host
// and stops before the body, so a snippet that keeps the whole page transparent while it loads
// hides nothing.
function transparentInPage(el) {
  const doc = el.ownerDocument;
  for (let e = el; e && e !== doc.body && e !== doc.documentElement;) {
    if (getComputedStyle(e).opacity === '0') return true;
    e = e.parentElement || e.getRootNode().host || null;
  }
  return false;
}
/** Is the element, or what is around it, transparent? An element that went away is not. */
export const transparent = (handle) => inTime(handle.evaluate(transparentInPage)).catch(() => false);
// Shown, as the step means it: on the screen, and for a step that says `seen` not transparent either.
async function seenNow(handle, action) {
  if (!await handle.isVisible().catch(() => false)) return false;
  return action?.code?.seen !== true || !await transparent(handle);
}

// ── What the recorder would have taken ───────────────────────────────────────
// `selectorsOf` is the recorder's own selector code as one function (agent/vendor, built from
// the extension's source). It is handed to the page with the element, as any other look at
// an element is, and leaves nothing behind there.
async function readChain(handle, own) {
  try {
    const got = await inTime(handle.evaluate(selectorsOf, { own: own || null }));
    return got && got.here && Array.isArray(got.selectors) && got.selectors.length ? got.selectors.slice(0, 7) : null;
  } catch { return null; }
}
// The frames from the page down to the element's, each with the selectors that find it: the
// same a step recorded inside a frame carries (engine/frames.js).
async function readFrames(page, handle) {
  const top = typeof page.mainFrame === 'function' ? page.mainFrame() : null;
  let frame = await handle.ownerFrame().catch(() => null);
  const hops = [];
  while (frame && top && frame !== top && hops.length < 6) {
    let selectors = null;
    const element = await frame.frameElement().catch(() => null);
    if (element) { selectors = await readChain(element); element.dispose?.().catch(() => {}); }
    // Its address without what may be private: a frame is known by its site and path.
    let url = null; try { const u = new URL(frame.url()); url = /^https?:$/.test(u.protocol) ? `${u.origin}${u.pathname}`.slice(0, 2000) : null; } catch { url = null; }
    if (!selectors && !url) return undefined;        // a frame nothing can find again
    hops.unshift({ selectors: selectors || [], url, name: frame.name?.() || null });
    frame = frame.parentFrame();
  }
  return hops.length ? hops : null;
}

/** The selectors of an element that was found, or null when nothing names it (yet). */
export async function learn(page, handle, own) {
  const selectors = await readChain(handle, own);
  if (!selectors) return null;
  const frameChain = await readFrames(page, handle);
  if (frameChain === undefined) return null;
  return { selectors, ...(frameChain ? { frameChain } : {}) };
}

// ── A box around a field ─────────────────────────────────────────────────────
// Material UI and others put the attribute a test looks for on the box AROUND a field, and
// Cypress types into the field of such a box. What each kind of step is done on, as CSS.
const NOT_TYPED = ['hidden', 'button', 'submit', 'reset', 'image', 'checkbox', 'radio', 'file'];
const FIELDS = {
  fill: `input${NOT_TYPED.map(t => `:not([type=${t}])`).join('')}, textarea, [contenteditable]:not([contenteditable=false])`,
  select: 'select',
  check: 'input[type=checkbox], input[type=radio], [role=checkbox], [role=radio], [role=switch]',
  upload: 'input[type=file]',
};
const DONE_TO_IT = { fill: 'type into', select: 'choose from', check: 'tick', upload: 'give the file to' };
// Runs in the page. Is the step done on this element itself, on the field of the label it is
// or is in (Playwright goes there from it by itself), or on none (a box)? A checkbox is
// ticked through its label, as it always was: what is drawn over the box takes the click.
function takesStep(el, kind) {
  const ticked = '[role=checkbox], [role=radio], [role=switch], [role=menuitemcheckbox], [role=menuitemradio], [role=option], [role=treeitem]';
  const isField = (e) => e.matches('input, textarea, select') || (kind === 'check' && e.matches(ticked)) || (kind === 'fill' && e.isContentEditable === true);
  if (isField(el)) return 'itself';
  let to = el.closest('button, [role=button], [role=checkbox], [role=radio]') || el;
  if (!to.matches('a, button, [role=link], [role=button], [role=checkbox], [role=radio]')) { const label = to.closest('label'); to = (label && label.control) || to; }
  return !isField(to) ? 'box' : kind === 'check' ? 'itself' : 'label';
}
// The one field in the box, as a handle; null when the step is done on the element as it is;
// a sentence's end when it cannot be done there. A file field is nearly always hidden; of the
// others only those that are shown are meant.
async function fieldIn(handle, kind) {
  const takes = await handle.evaluate(takesStep, kind);
  if (takes === 'itself') return null;
  const all = await handle.$$(`css=${FIELDS[kind]}`);
  const there = [];
  for (const h of all.slice(0, MAX_MATCHES)) if (kind === 'upload' || await h.isVisible().catch(() => false)) there.push(h);
  release(all, there.length === 1 ? there[0] : null);
  if (there.length === 1) return there[0];
  if (takes === 'label') return null;
  return there.length ? `finds a box with ${there.length} fields in it, so which one to ${DONE_TO_IT[kind]} is not known` : `finds a box with no field in it, so there is nothing to ${DONE_TO_IT[kind]}`;
}

// Finds the step's element with the code's own locator: the first one that is on the screen
// (or only attached, when that is enough). → the same answer as selfHealingLocator.findElement.
// `field`: the kind of step (fill, select, check, upload) that is about a field, so that of a
// box the one field in it is taken.
export async function findByCode(page, action, { timeoutMs = 15000, state = 'visible', field = null } = {}) {
  const { locator, key, own, always, shown, strict } = action.code;
  const attached = state === 'attached';
  // Cypress's be.visible: the first one that is on the screen and not transparent. How many were
  // passed over for being transparent, the last time the page answered.
  const opaque = action.code.seen === true && !attached;
  let faded = 0;
  const startedAt = Date.now();
  const deadline = startedAt + waitOf(action, timeoutMs);
  let seen = { outcome: 'not-found', matches: 0 };
  // Why what it finds is not taken. Asked again until the time is up: the page may be changing.
  let refused = null;
  const log = (used) => ({
    used: used ? shown || 'the code\'s own locator' : null, index: used ? 1 : null, total: 1, healed: false, byCode: true,
    attempts: [{ index: 1, selector: shown || 'the code\'s own locator', ...seen, ...(used ? { outcome: 'used' } : {}) }],
    durationMs: Math.max(0, Date.now() - startedAt),
  });
  let learnBy = null;
  for (;;) {
    const handles = await handlesOf(page, locator, action);
    let picked = null, index = -1, inside = null;
    if (handles) {
      // Shown or not: as the code counts them.
      refused = strict === true && handles.length > 1 ? `finds ${handles.length} elements, and the code would refuse that: it has to find exactly one` : null;
      seen = refused ? { outcome: 'mismatch', matches: handles.length } : handles.length ? { outcome: 'hidden', matches: handles.length } : { outcome: 'not-found', matches: 0 };
    }
    if (handles) faded = 0;
    for (let i = 0; handles && !refused && i < Math.min(handles.length, MAX_MATCHES); i++) {
      if (!attached && !await handles[i].isVisible().catch(() => false)) continue;
      if (opaque && await transparent(handles[i])) { faded++; continue; }
      picked = handles[i]; index = i; break;
    }
    if (picked && field) {
      // `undefined`: the element went away while it was asked.
      const box = await fieldIn(picked, field).catch(() => undefined);
      if (typeof box === 'string') { refused = box; seen = { outcome: 'mismatch', matches: handles.length }; }
      else if (box) inside = box;
      if (box === undefined || refused) picked = null;
    }
    if (picked) {
      const target = inside || picked;
      const learned = always ? null : await learn(page, target, inside ? null : own);
      learnBy = learnBy ?? Date.now() + LEARN_WAIT_MS;
      const standing = learned || await target.evaluate(el => el.isConnected).catch(() => false);
      // Found, but nothing on the page names it yet, or it is already gone again: the page
      // is still drawing. Ask once more, for a while.
      if (standing && (learned || always || Date.now() >= learnBy || Date.now() >= deadline)) {
        release(handles, target);
        const locatorLog = log(true);
        if (learned) locatorLog.learned = { key, ...learned };
        const found = toPlaywright(page, handles.way || locator).nth(handles.way ? 0 : index);
        return { locator: inside ? found.locator(`css=${FIELDS[field]}`).filter(field === 'upload' ? {} : { visible: true }) : found, handle: target, selectorUsed: shown || 'the code\'s own locator', locatorLog };
      }
    }
    release(inside ? [...handles, inside] : handles);
    if (Date.now() >= deadline) break;
    await new Promise(r => setTimeout(r, POLL_MS));
  }
  if (refused) throw Object.assign(new Error(`The code's own locator (${shown || 'of this step'}) ${refused}`), { locatorLog: log(false), refused: true });
  const what = !seen.matches ? 'nothing on the page matches it'
    : faded ? (seen.matches === 1 ? 'it is on the page but cannot be seen: it is transparent' : `${seen.matches} are on the page and none can be seen: ${faded === seen.matches ? 'they are' : `${faded} of them ${faded === 1 ? 'is' : 'are'}`} transparent`)
      : seen.matches === 1 ? 'it is on the page but not shown' : `${seen.matches} are on the page and none is shown`;
  throw Object.assign(new Error(`Element not found within ${waitOf(action, timeoutMs)}ms with the code's own locator (${shown || 'of this step'}): ${what}`), { locatorLog: log(false) });
}

/** Is any element the locator finds on the screen now? (For "is not shown"; with `seen`, one that is transparent is not.) */
export async function anyShown(page, locator, action) {
  const handles = await handlesOf(page, locator, action);
  if (!handles) throw new Error('the page is loading');
  try {
    for (const h of handles.slice(0, MAX_MATCHES)) if (await seenNow(h, action)) return { shown: true, matches: handles.length };
    return { shown: false, matches: handles.length };
  } finally { release(handles); }
}
/** "Each of them is shown" (`code.each`): the locator finds at least one, and none that is hidden. Polled. */
const MAX_EACH = 500;
export async function everyShown(page, action, timeoutMs) {
  const { locator, shown } = action.code, startedAt = Date.now(), deadline = startedAt + checkWaitOf(action, timeoutMs), name = shown || 'the code\'s own locator';
  let seen = { matches: 0, hidden: 0 };
  for (;;) {
    const handles = await handlesOf(page, locator, action);
    if (handles) {
      const all = handles.length > MAX_EACH ? [] : await Promise.all(handles.map(h => seenNow(h, action)));
      release(handles);
      seen = { matches: handles.length, hidden: all.filter(v => !v).length };
      if (handles.length && handles.length <= MAX_EACH && !seen.hidden) break;
    }
    if (Date.now() >= deadline) {
      const locatorLog = { used: null, index: null, total: 1, healed: false, byCode: true, attempts: [{ index: 1, selector: name, outcome: seen.matches ? 'hidden' : 'not-found', matches: seen.matches }], durationMs: Date.now() - startedAt };
      throw Object.assign(new Error(!seen.matches ? `Element not found within ${deadline - startedAt}ms with the code's own locator (${name}): nothing on the page matches it`
        : seen.matches > MAX_EACH ? `The code's own locator (${name}) finds ${seen.matches} elements, and at most ${MAX_EACH} can be looked at`
          : `The code's own locator (${name}) finds ${seen.matches} ${seen.matches === 1 ? 'element' : 'elements'}, and ${seen.hidden} of them ${seen.hidden === 1 ? 'is' : 'are'} not shown: each of them should be`), { locatorLog });
    }
    await new Promise(r => setTimeout(r, POLL_MS));
  }
  return { selectorUsed: name, locatorLog: { used: name, index: 1, total: 1, healed: false, byCode: true, attempts: [{ index: 1, selector: name, outcome: 'used', matches: seen.matches }], durationMs: Date.now() - startedAt } };
}
/** How many elements the locator finds now, shown or not. */
export async function countByCode(page, locator, action) {
  const handles = await handlesOf(page, locator, action);
  release(handles);
  return handles ? handles.length : null;
}
/** The elements themselves, one handle each, in their order. */
export async function itemHandles(page, locator, action) { return handlesOf(page, locator, action); }
/** The elements themselves as one array in their page, for a check that reads them together. */
export async function itemsByCode(page, locator, action) {
  const handles = await handlesOf(page, locator, action);
  if (!handles || !handles.length) return null;
  const frame = await handles[0].ownerFrame().catch(() => null);
  try { return await (frame || page).evaluateHandle(els => els, handles.slice(0, 5000)); }
  finally { release(handles); }
}
