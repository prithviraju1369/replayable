// Steps about the browser and about special ways to act (2026-12-01: what the tests of public
// repositories do that Replayable could not say).
//
//   browser         { do: … }: a cookie or a stored value is set or removed, the window's size,
//                   the page's clock, where the browser says it is, a new tab, the browser
//                   closed and opened again
//   element         { do: focus | blur | submit | scrollTo | setValue, value? }
//   assert-browser  { what: cookie | localStorage | sessionStorage | tabs | js, name?, op, value? }
//   assert-any      { checks: [step…] }: passes when one of them does
//
// and `code.how` of a click, a tick or a typed text: { force, at, keys, all }; of a typed text also
// { existing }, of a drag { at, moves } (actionHandlers.js).
//
// What a cookie or a stored value holds is never said in a result: it may be a sign-in.
import { compareValue, clipText, opWords, opShould, emptiedReason } from './valueCompare.js';
import { parseRememberSpec, rememberFrom, rememberFailureMessage } from './elementFacts.js';
import { isSensitiveField, redactKnownValues, REDACTED_VALUE } from './bodyRedaction.js';
import { findElement, firstAction } from './selfHealingLocator.js';
import { checkWaitOf, itemHandles, openWaitOf } from './codeLocator.js';
import { notOpenable } from './openableAddress.js';
import { forgetSessionStorage } from './groupSession.js';

const ACTION_TIMEOUT_MS = 10000, CHECK_MS = 5000, POLL_MS = 150;
export const ELEMENT_DOES = ['click', 'focus', 'blur', 'submit', 'scrollTo', 'setValue'];
export const BROWSER_DOES = ['setCookie', 'deleteCookies', 'setStorage', 'clearStorage', 'windowSize', 'clock', 'clockForward', 'location', 'newTab', 'reopen'];
export const BROWSER_WHATS = ['cookie', 'localStorage', 'sessionStorage', 'tabs', 'js'];
const MAX_ALL = 100;

function specOf(action) {
  let spec = null;
  try { spec = typeof action.value === 'string' ? JSON.parse(action.value) : action.value; } catch { spec = null; }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new Error('This step cannot be read: it holds no valid JSON');
  return spec;
}
const text = (v, most = 4096) => String(v ?? '').slice(0, most);
const whole = (v, least, most, what) => { const n = Number(v); if (!Number.isFinite(n) || n < least || n > most) throw new Error(`${what} is a number from ${least} to ${most}`); return n; };

// ── How a click is done ──────────────────────────────────────────────────────
const PLACES = { topLeft: [0, 0], top: [0.5, 0], topRight: [1, 0], left: [0, 0.5], center: [0.5, 0.5], right: [1, 0.5], bottomLeft: [0, 1], bottom: [0.5, 1], bottomRight: [1, 1] };
const KEYS = new Set(['Alt', 'Control', 'ControlOrMeta', 'Meta', 'Shift']);
/** Where on an element `at` is, as a point from its top left corner; undefined for its middle (Playwright's own). */
export async function placeOn(target, at, what = 'Where to click') {
  if (at && typeof at === 'object') return { x: whole(at.x, 0, 100000, what), y: whole(at.y, 0, 100000, what) };
  if (typeof at !== 'string' || !PLACES[at] || at === 'center') return undefined;
  const box = await target.evaluate(el => ({ w: el.clientWidth || el.getBoundingClientRect().width, h: el.clientHeight || el.getBoundingClientRect().height }));
  const [x, y] = PLACES[at], inside = (part, size) => Math.min(Math.max(Math.round(part * size), 1), Math.max(Math.round(size) - 1, 0));
  return { x: inside(x, box.w), y: inside(y, box.h) };
}
/** The options of a click, a tick or a hover that came with `code.how`; {} without. */
export async function howOptions(target, action) {
  const how = action.code?.how;
  if (!how || typeof how !== 'object') return {};
  const out = {};
  if (how.force === true) out.force = true;
  const keys = (Array.isArray(how.keys) ? how.keys : []).filter(k => KEYS.has(k));
  if (keys.length) out.modifiers = keys;
  const position = await placeOn(target, how.at);
  if (position) out.position = position;
  return out;
}
/** "Each of them": what is done to every element the code's locator finds, in their order. */
export async function onEach(page, action, work) {
  const first = await findElement(page, action, { state: action.code?.how?.force === true || action.code?.how?.script === true ? 'attached' : undefined });
  const handles = await itemHandles(page, action.code.locator, action);
  if (!handles || !handles.length) throw Object.assign(new Error('None of them is on the page any more'), { locatorLog: first.locatorLog });
  if (handles.length > MAX_ALL) throw Object.assign(new Error(`${handles.length} of them are on the page, and a step is done to ${MAX_ALL} at most`), { locatorLog: first.locatorLog });
  try { for (const h of handles) await work(h); } finally { for (const h of handles) h.dispose?.().catch(() => {}); }
  return { selectorUsed: first.selectorUsed, locatorLog: first.locatorLog };
}
/** Forced: what hides or covers the element, or disables it, does not count. */
export const isForced = (action) => action.code?.how?.force === true;
export const forEach = (action) => action.code?.how?.all === true && !!action.code?.locator;
/**
 * By script (`how.script`, a step from code): the click a script of the code makes, the element's own
 * click(). No mouse is in it, so what covers the element takes nothing, and one that is in the page
 * and not shown is clicked all the same. What has no click() of its own (an SVG shape) is sent the
 * click event, as a script would send it.
 */
export const isScripted = (action) => action.code?.how?.script === true;
export function clickInPage(el) {
  if (typeof el.click === 'function') el.click();
  else el.dispatchEvent(new (el.ownerDocument.defaultView || window).MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view: el.ownerDocument.defaultView || window }));
}

/** Typed into a field by force: its value is set although it is disabled or covered, and the page is told. */
export function setValueInPage(el, value) {
  const proto = el instanceof el.ownerDocument.defaultView.HTMLTextAreaElement ? el.ownerDocument.defaultView.HTMLTextAreaElement.prototype : el instanceof el.ownerDocument.defaultView.HTMLSelectElement ? el.ownerDocument.defaultView.HTMLSelectElement.prototype : el.ownerDocument.defaultView.HTMLInputElement.prototype;
  if (!/^(input|textarea|select)$/i.test(el.tagName)) { if (el.isContentEditable) el.textContent = value; else return false; }
  else Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
  // As a framework listens for it: a value set by a script is a change only when it is told.
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

// ── Steps on one element ─────────────────────────────────────────────────────
export async function handleElement(page, action) {
  const spec = specOf(action);
  if (!ELEMENT_DOES.includes(spec.do)) throw new Error(`This version of the engine does not know how to “${text(spec.do, 40)}” a part of the page`);
  const done = async (target) => {
    if (spec.do === 'click') return target.click({ timeout: ACTION_TIMEOUT_MS, modifiers: (Array.isArray(spec.keys) ? spec.keys : []).filter(k => KEYS.has(k)) });
    if (spec.do === 'focus') return target.focus();
    if (spec.do === 'blur') return target.evaluate(el => { if (typeof el.blur === 'function') el.blur(); });
    if (spec.do === 'scrollTo') return target.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }));
    if (spec.do === 'submit') {
      const ok = await target.evaluate(el => { const form = el.tagName === 'FORM' ? el : el.form || el.closest('form'); if (!form) return false; if (typeof form.requestSubmit === 'function') form.requestSubmit(); else form.submit(); return true; });
      if (!ok) throw new Error('There is no form here to send');
      return undefined;
    }
    const was = await target.evaluate(setValueInPage, text(spec.value, 20000));
    if (!was) throw new Error('This is no field whose value can be set');
    return undefined;
  };
  const { selectorUsed, locatorLog } = await firstAction(page, action, done, { ...(spec.do === 'click' ? {} : { state: 'attached' }), ...(spec.do === 'setValue' ? { field: 'fill' } : {}) });
  return { selectorUsed, locatorLog };
}

// ── Steps about the browser ──────────────────────────────────────────────────
const storeOf = (spec) => (spec.store === 'sessionStorage' || spec.session === true ? 'sessionStorage' : 'localStorage');
const onSite = (page, why = 'No page is open yet: open one first') => { if (!/^https?:/i.test(page.url())) throw new Error(why); };
// A storage step without the mark that stands before any page (a step of before 2026-12-06): it
// fails as it always did, and says what to do. Moved, or changed and saved, before the test's
// first page, the server marks it `early` (backend lib/firstPage.js).
const NO_PAGE_TO_STORE = 'No page is open yet: open one first. To store it for the first page the test opens, move it, or change it and save it.';
const NO_PAGE_TO_EMPTY = 'No page is open yet: open one first. To do it for the first page the test opens, move it, or change it and save it.';
const clocks = new WeakSet();     // contexts whose clock has been replaced
// Contexts where only the page's date stands still and its timers go on (`only: 'date'`, a step
// from code: Cypress's cy.clock(t, ["Date"]), Playwright's setFixedTime). One run sets the clock
// one way: Playwright's fixed date and its stopped timers do not undo each other.
const dates = new WeakSet();
const DATE_AFTER_CLOCK = 'A step before this one stopped the page’s whole clock: in the same run its date alone cannot be set with its timers running';
const CLOCK_AFTER_DATE = 'A step before this one set only the page’s date and let its timers run: in the same run the whole clock cannot be stopped as well';

// ── Stored before the first page ─────────────────────────────────────────────
// A storage step from code that stands before the test's first `open` (`early`, backend
// codeImport/compile.js): with no page open yet, what it stores is kept here, by browser
// context, and put into the storage of the site the test then opens, before that page's own
// scripts run (openWithKept). Into that site only, once, and never into another site the open
// leads to, nor into a page another test opens (a test brought in by "Run another test's steps":
// `from_test`). With a page open, the step does what it does without the mark.
const kept = new WeakMap();       // context → Map(store + key → [store, key, value, test])
const NOT_PUT = 'No page of that site opened, so what was kept for its storage was not put there';
const NOT_PUT_ELSEWHERE = 'The address led to another site, so what was kept for the storage of the one it names was not put there';
const NOT_PUT_OTHER_TEST = 'What another test kept for the storage is for a page that test opens, so it was not put into this one';
const testOf = (action) => action?.from_test?.id ?? null;
const NOT_TAKEN_BACK = 'What was kept for the storage could not be taken out of this tab again: a page of the same site that loads in it may get it once more';
function waitsForPage(spec, top, onGrid) {
  if (spec.early !== true || /^https?:/i.test(top.url())) return false;
  // A remote browser that cannot take the script away again would put the value back on every load.
  if (onGrid) throw new Error('On BrowserStack nothing is stored before the first page: run this test on a computer or in the cloud');
  return true;
}
const contextOf = (page) => { try { const top = typeof page?.page === 'function' ? page.page() : page; return typeof top?.context === 'function' ? top.context() : null; } catch { return null; } };
// Runs in each document of the tab while it is attached (its text holds the values), and stores
// only in the tab's own page of the site it is for. What refuses (a full storage) is left alone.
function putKept({ origin, items }) {
  if (window.top !== window || location.origin !== origin) return;
  for (const [store, key, value] of items) { try { window[store].setItem(key, value); } catch { /* the page goes on */ } }
}
/**
 * `open()` loads `target` in `page`, a step of `opener` (the step's action). What a step of the
 * same test kept for the storage goes to the first page that comes, when it is of the site
 * `target` names; the script is taken away at once, and what was kept is forgotten, whether the
 * open worked or not. Nothing kept: only `open()`.
 */
export async function openWithKept(page, target, open, opener = null) {
  const context = contextOf(page), all = context ? kept.get(context) : null;
  if (!all) return open();
  kept.delete(context);
  const said = (out, warning) => ({ ...(out && typeof out === 'object' ? out : {}), warned: true, warning });
  const items = [...all.values()].filter(x => x[3] === testOf(opener)).map(([s, k, v]) => [s, k, v]);
  if (!items.length) return all.size ? said(await open(), NOT_PUT_OTHER_TEST) : open();
  let origin = null;
  try { const u = new URL(target); if (/^https?:$/.test(u.protocol)) origin = u.origin; } catch { origin = null; }
  if (!origin) return said(await open(), NOT_PUT);
  const top = typeof page.page === 'function' ? page.page() : page;
  let script;
  // Not Playwright's own message: it could quote the script, and with it the values.
  try { script = await top.addInitScript(putKept, { origin, items }); } catch { throw new Error('What was kept for the storage could not be made ready for the page'); }
  let came = null, removing = null;
  const takeAway = () => (removing ||= script.dispose().then(() => true, () => false));
  // The first page that comes, whatever its site: after it the script does nothing more.
  const onCommit = (frame) => { if (came != null || frame !== top.mainFrame()) return; try { came = new URL(frame.url()).origin; } catch { came = 'null'; } takeAway(); };
  top.on('framenavigated', onCommit);
  let out, removed = false;
  try { out = await open(); } finally { top.off('framenavigated', onCommit); removed = await takeAway(); }
  if (!removed) return said(out, NOT_TAKEN_BACK);
  if (came == null) return said(out, NOT_PUT);
  if (came !== origin) return said(out, NOT_PUT_ELSEWHERE);
  return all.size > items.length ? said(out, NOT_PUT_OTHER_TEST) : out;
}

/**
 * The browser closed and opened again, as a person does to see whether they are still signed in: every
 * tab closes, the cookies that last until the browser closes are gone, and so is each tab's session
 * storage. Cookies with an end date ("Remember me") and the local storage stay. It is done inside the
 * run's own browser, so that what watches the run (its network, its guard) goes on. The new tab takes
 * the place of the one the step ran in: the tabs recorded after it keep their numbers.
 */
async function reopen(top, context, tabs, url) {
  if (!/^https?:/i.test(top.url())) throw new Error('No page is open yet: open one first');
  const refused = url ? notOpenable(url) : null;
  if (refused) throw new Error(refused);
  const address = url || top.url(), size = top.viewportSize?.();
  const opened = await context.newPage();
  await Promise.all(context.pages().filter(p => p !== opened).map(p => p.close().catch(() => {})));
  await forgetSessionStorage(context);
  // Read after the tabs are gone: a page may set one as it closes.
  const all = await context.cookies(), stay = all.filter(c => c.expires !== -1);
  if (stay.length < all.length) {
    await context.clearCookies();
    // Not Playwright's own message: it could quote a cookie.
    if (stay.length) try { await context.addCookies(stay); } catch { throw new Error('The cookies that stay when a browser closes could not be kept, so this step could not be done'); }
  }
  if (Array.isArray(tabs)) {
    const last = tabs.lastIndexOf(opened);
    if (last >= 0) tabs.splice(last, 1);
    const at = tabs.indexOf(top);
    if (at >= 0) tabs[at] = opened; else tabs.push(opened);
  }
  if (size) await opened.setViewportSize(size).catch(() => {});
  await opened.goto(address, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await opened.bringToFront();
  // How many, never which: for the run page to say what went and what stayed.
  return { page: opened, visualComparison: { kind: 'browser', do: 'reopen', gone: all.length - stay.length, stayed: stay.length } };
}

export async function handleBrowser(page, action, { context, tabs, onGrid = false } = {}) {
  const spec = specOf(action);
  // A step inside a frame is about the page it is in.
  const top = typeof page.page === 'function' ? page.page() : page;
  const ok = { selectorUsed: null };
  switch (spec.do) {
    case 'setCookie': {
      if (!text(spec.name).trim()) throw new Error('A cookie has a name');
      if (!spec.domain) onSite(top);
      const site = /^https?:/i.test(top.url()) ? new URL(top.url()) : null;
      const domain = spec.domain ? text(spec.domain, 253) : null;
      // Only for the site that is open (or one it belongs to), as a page itself could.
      if (domain && site && !(`.${site.hostname}`).endsWith(`.${domain.replace(/^\./, '')}`)) throw new Error(`The cookie is for “${domain}”, and the page that is open is “${site.hostname}”`);
      if (domain && !site) throw new Error('No page is open yet: open one first');
      const sameSite = ['Strict', 'Lax', 'None'].find(x => x.toLowerCase() === text(spec.sameSite, 10).toLowerCase());
      await context.addCookies([{ name: text(spec.name, 256), value: text(spec.value), domain: domain || site.hostname, path: text(spec.path || '/', 1024), secure: spec.secure === true || sameSite === 'None' || (spec.secure == null && site.protocol === 'https:' && /^__(?:Secure|Host)-/.test(text(spec.name))),
        httpOnly: spec.httpOnly === true, ...(sameSite ? { sameSite } : {}), ...(Number.isFinite(Number(spec.expires)) && spec.expires != null ? { expires: Number(spec.expires) } : {}) }]);
      return ok;
    }
    case 'deleteCookies': await context.clearCookies(spec.name ? { name: text(spec.name, 256) } : undefined); return ok;
    case 'setStorage': {
      const item = [storeOf(spec), text(spec.key, 1024), text(spec.value, 200000)];
      // The same key again replaces what was kept for it.
      if (waitsForPage(spec, top, onGrid)) { if (!kept.has(context)) kept.set(context, new Map()); kept.get(context).set(`${item[0]}\n${item[1]}`, [...item, testOf(action)]); return ok; }
      onSite(top, NO_PAGE_TO_STORE);
      await page.evaluate(([s, k, v]) => window[s].setItem(k, v), item);
      return ok;
    }
    case 'clearStorage': {
      const [store, key] = [storeOf(spec), spec.key == null ? null : text(spec.key, 1024)];
      // A browser that has opened nothing has nothing stored but what was kept.
      if (waitsForPage(spec, top, onGrid)) { const was = kept.get(context); for (const [id, [s, k]] of was ? [...was] : []) if (s === store && (key == null || k === key)) was.delete(id); return ok; }
      onSite(top, NO_PAGE_TO_EMPTY);
      await page.evaluate(([s, k]) => { if (k == null) window[s].clear(); else window[s].removeItem(k); }, [store, key]);
      return ok;
    }
    case 'windowSize': await top.setViewportSize({ width: Math.round(whole(spec.width, 100, 5000, 'The width')), height: Math.round(whole(spec.height, 100, 5000, 'The height')) }); return ok;
    case 'clock': {
      const at = spec.at == null || spec.at === '' ? undefined : new Date(/^\d+$/.test(String(spec.at)) ? Number(spec.at) : text(spec.at, 60));
      if (at && Number.isNaN(at.getTime())) throw new Error('The time to set the clock to is not a date');
      // Only the date: Date and new Date() say this moment on every page from here on, and
      // timers run as they would. Without a time, the moment the step is done.
      if (spec.only === 'date') {
        if (clocks.has(context)) throw new Error(DATE_AFTER_CLOCK);
        await context.clock.setFixedTime(at || new Date(await top.evaluate(() => Date.now()).catch(() => Date.now())));
        dates.add(context);
        return ok;
      }
      if (dates.has(context)) throw new Error(CLOCK_AFTER_DATE);
      // Put in place once for the whole run: it holds on every page that is opened from here on.
      if (!clocks.has(context)) { await context.clock.install(at ? { time: at } : undefined); clocks.add(context); await top.clock.pauseAt(at || new Date(await top.evaluate(() => Date.now()))).catch(() => {}); }
      else if (at) await context.clock.setFixedTime(at);
      return ok;
    }
    case 'clockForward': {
      if (dates.has(context)) throw new Error('Only the page’s date stands still here, and its timers run by themselves: there is no stopped clock to move on');
      if (!clocks.has(context)) throw new Error('The clock moves by itself: a step before this one has to set it');
      await context.clock.runFor(whole(spec.ms, 0, 400 * 24 * 3600 * 1000, 'How far the clock goes'));
      return ok;
    }
    case 'location': {
      await context.grantPermissions(['geolocation']);
      await context.setGeolocation({ latitude: whole(spec.latitude, -90, 90, 'The latitude'), longitude: whole(spec.longitude, -180, 180, 'The longitude'), accuracy: 20 });
      return ok;
    }
    case 'newTab': {
      if (spec.url != null && typeof spec.url !== 'string') throw new Error('The address of the new tab is not a text');
      const refused = spec.url ? notOpenable(spec.url) : null;
      if (refused) throw new Error(refused);
      const opened = await context.newPage();
      const done = spec.url ? await openWithKept(opened, spec.url, async () => { await opened.goto(spec.url, { waitUntil: 'domcontentloaded', timeout: 30000 }); return {}; }, action) : {};
      await opened.bringToFront();
      return { ...ok, ...(done.warned ? { warned: true, warning: done.warning } : {}), page: opened };
    }
    case 'reopen': {
      if (spec.url != null && typeof spec.url !== 'string') throw new Error('The address to open afterwards is not a text');
      return { ...ok, ...(await reopen(top, context, tabs, text(spec.url).trim() || null)) };
    }
    default: throw new Error(`This version of the engine does not know the browser step “${text(spec.do, 40)}”`);
  }
}

// ── A JavaScript value of the page ───────────────────────────────────────────
// `digitalData.page.name`, `dataLayer[0].event`, `dataLayer[*].event` (any entry of a list),
// `window["my-app"].version`. A name, never code: nothing written in a test is run in the page.
const NAME_PART = /\.?([\p{L}_$][\p{L}\p{N}_$]*)|\.(\d+)|\[(?:(\d+)|(\*)|"([^"\\]*)"|'([^'\\]*)')\]/uy;
export const ANY_ENTRY = { any: true };
// → ['digitalData', 'page', 'name'] (ANY_ENTRY for [*]), or null when it is not such a name.
export function pageValueParts(name) {
  const s = String(name ?? '').trim();
  if (!s || s.length > 300 || s[0] === '.') return null;
  const parts = [];
  for (let at = 0; at < s.length; at = NAME_PART.lastIndex) {
    NAME_PART.lastIndex = at;
    const m = NAME_PART.exec(s);
    if (!m || (at === 0 ? !m[1] : m[1] != null && s[at] !== '.')) return null;
    parts.push(m[4] ? ANY_ENTRY : m[1] ?? m[2] ?? m[3] ?? m[5] ?? m[6]);
  }
  if (parts[0] === 'window' && parts.length > 1) parts.shift();
  return parts[0] === ANY_ENTRY ? null : parts;
}
// Runs in the page. → { found: [{ text, none }], lost: how many parts were there before one was not }.
// `kept`: it holds a cookie or a stored value (also through window.self, a frame, or inside an object): compared, never said.
// `none`: null, an empty text, an empty list or object. `near`: a name the page does have that looks like the first one not there.
function readPageValue(parts) {
  const MOST = 2000, LONG = 20000;
  const kind = (v) => Object.prototype.toString.call(v), stored = (v) => kind(v) === '[object Storage]' || kind(v) === '[object CookieStore]';
  let kept = false;
  const say = (v) => {
    if (v === null) return { text: 'null', none: true };
    if (typeof v === 'function') return { text: '[function]', none: false };
    // A long text that is an object written as text is cut like one.
    if (typeof v !== 'object') { const s = String(v); return { text: s.slice(0, LONG), cut: s.length > LONG && /^\s*[[{]/.test(s), long: s.length > LONG, none: v === '' }; }
    let t; try { t = JSON.stringify(v, function (k, x) { if (x !== null && typeof x === 'object' && stored(x)) kept = true; return x; }); } catch { /* it holds itself, or an element of the page */ }
    if (typeof t !== 'string') t = Object.prototype.toString.call(v);
    return { text: t.slice(0, LONG), cut: t.length > LONG, none: t === '[]' || t === '{}' && Object.keys(v).length === 0 };
  };
  // One letter wrong, missing, too many or two swapped, or only the capitals differ.
  const alike = (a, b) => {
    a = a.toLowerCase(); b = b.toLowerCase();
    if (a === b) return true;
    if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false;
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    const x = a.slice(i), y = b.slice(i);
    return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2);
  };
  let now = [window], lost = parts.length, list = false, near = null;
  for (let i = 0; i < parts.length; i++) {
    const next = [];
    for (const v of now) {
      if (v == null) continue;
      if (typeof parts[i] !== 'string') {
        if (typeof v === 'object' && typeof v.length === 'number') { list = true; for (let k = Math.max(0, v.length - MOST); k < v.length && next.length < MOST; k++) next.push(v[k]); }
        continue;
      }
      // __netCapture: the runner's own list of what servers answered (networkCapture.js).
      if (stored(v) || parts[i] === '__netCapture' || (parts[i] === 'cookie' && /Document\]$/.test(kind(v)))) kept = true;
      // A password field, whatever way leads to it, and a piece of markup that holds one with its value written in.
      try {
        if (typeof v === 'object' && /^input$/i.test(v.tagName || '') && String(v.type).toLowerCase() === 'password') kept = true;
        if (/^(innerHTML|outerHTML|srcdoc|data|nodeValue|textContent|wholeText)$/.test(parts[i]) && /<input[^>]*type\s*=\s*["']?password/i.test(String(v[parts[i]]))) kept = true;
      } catch { /* it does not say what it is */ }
      let got; try { got = v[parts[i]]; } catch { got = undefined; }
      // window.basket is also the element with id="basket": that is no value of the page's scripts.
      if (i === 0 && (got instanceof Element || got instanceof HTMLCollection) && !Object.prototype.hasOwnProperty.call(window, parts[0])) got = undefined;
      if (got !== undefined) next.push(got);
    }
    if (!next.length && lost === parts.length && !list) {
      lost = i;
      if (typeof parts[i] === 'string') for (const v of now) { try { if (v !== null && typeof v === 'object') near = near || Object.keys(v).find(k => alike(k, parts[i])) || null; } catch { /* it does not say its names */ } }
    }
    now = next;
  }
  const found = now.filter(v => v !== undefined).map(say);
  return { found, lost, near, kept };
}
const writtenAs = (parts) => parts.map((p, i) => (p === ANY_ENTRY ? '[*]' : /^\d+$/.test(p) ? `[${p}]` : /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(p) ? `${i ? '.' : ''}${p}` : `["${p}"]`)).join('');
const IS_NOT = new Set(['notEquals', 'notContains', 'notMatches', 'notExists']);
// With [*], one entry that fits is enough; for "is not" every entry has to be otherwise.
function judgePageValue(parts, { found, lost }, spec) {
  const op = spec.op || 'exists', any = parts.includes(ANY_ENTRY), not = IS_NOT.has(op);
  const one = ({ text: t, none }) => (op === 'exists' ? true : op === 'notExists' ? false : op === 'empty' ? none : op === 'notEmpty' ? !none : compareValue(op, t, spec.value, { matchCase: spec.matchCase === true }).passed);
  if (found.length) return not ? found.every(one) : found.some(one);
  // Nothing there. A list without an entry that has it says "none is so".
  return op === 'notExists' || op === 'empty' || (not && any && lost === parts.length);
}
// What a run may say of a value: nothing of a cookie, a stored value or one named like a password or a
// token; in an object those fields are taken out, and the run's own secrets are, before it is cut short.
// An object too long to read whole is not said either: what a field in it belongs to is not known.
const NOT_SAID = 'a value that is not shown: it may be a sign-in';
const nameOf = (raw) => { try { return decodeURIComponent(raw); } catch { return raw; } };
// Named like a password or a token, or a session's own name. `code` counts in an address only (a sign-in's
// answer): elsewhere it is a product's or an error's.
const privateName = (n) => isSensitiveField(n) || /^(sig|signature|session_?(id|key)|sid)$/i.test(n);
// Does a text hold what may be a sign-in: a private name and a = or : somewhere after it (an address, a cookie's
// text, a sentence), `code` in an address, a parameter written with %3D, a token by its look? Then the
// WHOLE text is left out. Nothing is cut out of it: where a secret ends cannot be known.
const holdsPrivate = (t) => {
  if (/%(?:25)*3d/i.test(t) || /[?&#]code=/i.test(t) || /\beyJ[\w-]{8}/.test(t) || /\b(?:Bearer|Basic|Digest)\s+\S/i.test(t)) return true;
  const end = Math.max(t.lastIndexOf('='), t.lastIndexOf(':'));
  for (const { 0: name, index } of t.matchAll(/[\w.%[\]-]{1,400}/g)) {
    if (index > end) return false;
    const n = nameOf(name);
    if (privateName(n) || n.split(/[^\w-]+/).some(part => part && privateName(part))) return true;
  }
  return false;
};
// A text may be an object written as text: then each text in it is looked at by itself.
const cleanText = (t, deep = 0) => {
  if (deep < 4 && /^\s*[[{]/.test(t)) { try { return JSON.stringify(cleanAll(JSON.parse(t), deep + 1)); } catch { /* it only looks like one */ } }
  return holdsPrivate(t) ? REDACTED_VALUE : t;
};
const cleanAll = (v, deep) => (typeof v === 'string' ? cleanText(v, deep) : Array.isArray(v) ? v.map(x => cleanAll(x, deep)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, privateName(k) && x !== null && x !== '' && typeof x !== 'boolean' ? REDACTED_VALUE : cleanAll(x, deep)])) : v);
const sayable = ({ text: t, cut }, parts, kept, secrets) => (kept || cut || parts.some(p => typeof p === 'string' && privateName(p)) ? null : clipText(redactKnownValues(cleanText(t), secrets), 120));
// Why nothing was found under a name: which part of it the page has, and what may have been meant.
function notThere(parts, last) {
  const any = parts.includes(ANY_ENTRY), meant = last.near ? `, did you mean “${writtenAs([last.near])}”?` : '';
  return parts[last.lost] === ANY_ENTRY ? `“${writtenAs(parts.slice(0, last.lost))}” is there, it is not a list`
    : last.lost > 0 && last.lost < parts.length ? `“${writtenAs(parts.slice(0, last.lost))}” is there, it has no “${writtenAs(parts.slice(last.lost, last.lost + 1))}”${meant}`
    : last.lost === parts.length && any ? 'no entry of the list has it' : last.lost === 0 ? `the page has no “${writtenAs(parts.slice(0, 1))}”${meant || ': is the name written right?'}` : 'it is not there';
}
// "Remember a value" of the page's own scripts (`remember` { name, from: 'js', js, pattern? }): window.innerHeight,
// document.title, digitalData.page.name. One value, so no [*]. What a run may not say (a cookie, a stored value,
// what looks like a sign-in) is not kept either: a kept value is shown on the run and typed into later steps.
export const remembersPageValue = (spec) => !!spec && spec.from === 'js';
export async function rememberPageValue(page, action, { networkLog } = {}) {
  const spec = parseRememberSpec(action.value), parts = pageValueParts(spec.js), secrets = networkLog?.secrets || [];
  const about = { target: `“${text(spec.js, 80).trim()}” in the page’s JavaScript` };
  const fail = (reason) => Object.assign(new Error(rememberFailureMessage({ ...spec, ...about }, reason)), { details: { kind: 'remember', name: spec.name, target: about.target, reason } });
  if (!parts || parts.includes(ANY_ENTRY)) throw fail('this is not the name of one value. Write it like window.innerHeight, document.title or dataLayer[0].event');
  const own = Number(spec.timeoutMs), deadline = Date.now() + checkWaitOf(action, own > 0 ? own : CHECK_MS);
  for (let last = { found: [], lost: 0 }; ;) {
    const read = await page.evaluate(readPageValue, parts).catch(() => null);
    if (read) last = read;
    const f = last.found[0];
    let reason = f ? null : notThere(parts, last);
    if (read && f) {
      if (last.kept || parts.some(privateName) || cleanText(f.text) !== f.text || redactKnownValues(f.text, secrets) !== f.text) throw fail(`it is ${NOT_SAID}, so it is not kept`);
      if (f.cut || f.long || f.text === '[function]') reason = f.cut || f.long ? 'it is too long to keep' : 'it is a function, not a value';
      else {
        const got = f.none ? { ok: false, reason: 'it is empty' } : rememberFrom({ from: 'text', pattern: spec.pattern }, { text: f.text });
        if (got.ok) return { selectorUsed: null, remembered: { [spec.name]: got.value }, visualComparison: { kind: 'remember', name: spec.name, value: got.value, target: about.target } };
        reason = got.reason;
      }
    }
    if (Date.now() >= deadline) throw fail(reason || 'it could not be read');
    await new Promise(r => setTimeout(r, POLL_MS));
  }
}
async function assertPageValue(page, spec, deadline, secrets = []) {
  const parts = pageValueParts(spec.name);
  if (!parts) throw new Error(`“${text(spec.name, 80)}” is not the name of a JavaScript value. Write it like digitalData.page.name, dataLayer[0].event or, for any entry of a list, dataLayer[*].event`);
  const op = spec.op || 'exists', any = parts.includes(ANY_ENTRY), about = `“${text(spec.name, 80).trim()}” in the page’s JavaScript`;
  const details = { kind: 'browser', what: 'js', name: spec.name, op, expected: spec.value ?? null };
  const unsaid = emptiedReason(spec);
  if (unsaid) throw Object.assign(new Error(`${about} ${opShould(op, spec.value)} (${unsaid})`), { details: { ...details, actual: null, passed: false } });
  // A page that is just loading, or one that cannot be asked, has nothing yet.
  let last = { found: [], lost: 0 };
  const sent = parts.map(p => (p === ANY_ENTRY ? 0 : p));
  for (;;) {
    const got = await page.evaluate(readPageValue, sent).catch(() => null);
    if (got) last = got;
    const all = last.found.slice(0, 5).map(f => sayable(f, parts, last.kept, secrets)), shown = all.filter(s => s !== null);
    if (got && judgePageValue(parts, got, spec)) return { selectorUsed: null, visualComparison: { ...details, actual: shown[0] ?? null, passed: true } };
    if (Date.now() >= deadline) {
      const more = last.found.length > shown.length ? ` and ${last.found.length - shown.length} more` : '';
      const is = last.found.length ? (op === 'notExists' ? 'it is there' : shown.length ? `the page has ${shown.map(s => `“${s}”`).join(', ')}${more}` : `the page has ${last.found.some(f => f.cut) && !last.kept ? 'a value too long to show' : NOT_SAID}`) : notThere(parts, last);
      const should = op === 'exists' ? 'should be there' : op === 'notExists' ? 'should not be there' : opShould(op, spec.value);
      throw Object.assign(new Error(`${any && !IS_NOT.has(op) ? 'One of ' : ''}${about} ${should} (${is})`), { details: { ...details, actual: shown.join(', ') || null, passed: false } });
    }
    await new Promise(r => setTimeout(r, POLL_MS));
  }
}

// ── Checks about the browser ─────────────────────────────────────────────────
const SUBJECT = { cookie: (n) => `the cookie “${n}”`, localStorage: (n) => `“${n}” in the local storage`, sessionStorage: (n) => `“${n}” in the session storage`, tabs: () => 'how many tabs are open', js: (n) => `“${n}” in the page’s JavaScript` };
export function browserSubject(spec) { return (SUBJECT[spec?.what] || (() => 'the browser'))(text(spec?.name, 60)); }
export async function assertBrowser(page, action, { context, tabs, networkLog } = {}) {
  const spec = specOf(action);
  if (!BROWSER_WHATS.includes(spec.what)) throw new Error('This check does not say what of the browser it is about');
  const op = spec.op || 'exists', deadline = Date.now() + checkWaitOf(action, CHECK_MS);
  if (spec.what === 'js') return assertPageValue(page, spec, deadline, networkLog?.secrets);
  if (emptiedReason(spec)) throw Object.assign(new Error(`${browserSubject(spec)} cannot be checked: ${emptiedReason(spec)}`), { details: { kind: 'browser', what: spec.what, name: spec.name ?? null, op, passed: false } });
  const read = async () => {
    if (spec.what === 'cookie') { const url = /^https?:/i.test(page.url()) ? page.url() : null; const all = url ? await context.cookies(url) : await context.cookies(); return all.find(c => c.name === spec.name)?.value ?? null; }
    if (spec.what === 'tabs') return String((Array.isArray(tabs) ? tabs : context.pages()).filter(p => !p.isClosed()).length);
    return page.evaluate(([s, k]) => window[s].getItem(k), [spec.what, text(spec.name, 1024)]);
  };
  let now = null, judged = { passed: false };
  for (;;) {
    now = await read().catch(() => null);
    if (op === 'exists') judged = { passed: now != null };
    else if (op === 'notExists') judged = { passed: now == null };
    else if (now == null) judged = { passed: op === 'empty' };
    else judged = compareValue(op, now, spec.value, { matchCase: spec.matchCase === true });
    const details = { kind: 'browser', what: spec.what, name: spec.name ?? null, op, ...(spec.what === 'tabs' ? { expected: spec.value ?? null, actual: now } : {}) };
    if (judged.passed) return { selectorUsed: null, visualComparison: { ...details, passed: true } };
    if (Date.now() >= deadline) {
      const is = spec.what === 'tabs' ? ` (${now} ${now === '1' ? 'is' : 'are'} open)` : now == null ? ' (it is not there)' : op === 'notExists' ? ' (it is there)' : '';
      const should = op === 'exists' ? 'should be there' : op === 'notExists' ? 'should not be there' : spec.what === 'tabs' ? opShould(op, spec.value) : 'does not hold what the step expects';
      throw Object.assign(new Error(`${browserSubject(spec)} ${should}${is}`), { details: { ...details, passed: false } });
    }
    await new Promise(r => setTimeout(r, POLL_MS));
  }
}
export const browserWords = (spec) => `${browserSubject(spec)} ${spec.op === 'exists' ? 'is there' : spec.op === 'notExists' ? 'is not there' : opWords(spec.op, spec.value)}`;

// ── Either this or that ──────────────────────────────────────────────────────
export const ANY_MAX = 8;
// Only what looks at the page, and leaves nothing behind.
export const ANY_KINDS = new Set(['assert-element-visible', 'assert-element-not-visible', 'assert-element-has', 'assert-text-visible', 'assert-text-not-visible', 'assert-page', 'assert-list', 'assert-browser', 'wait-for-url']);
export async function assertAny(page, action, ctx = {}) {
  const { checks } = specOf(action);
  const list = Array.isArray(checks) ? checks.filter(c => c && ANY_KINDS.has(c.action_type)) : [];
  if (list.length < 2 || list.length > ANY_MAX || list.length !== checks.length) throw new Error(`“Either … or …” needs 2 to ${ANY_MAX} checks it knows`);
  const said = list.map(() => null);
  // All of them look at the same time, each for as long as it would by itself.
  const one = async (c, i) => {
    const step = { ...c, value: c.value != null && typeof c.value !== 'string' ? JSON.stringify(c.value) : c.value ?? null, code: { ...(c.code || {}), ...(c.code?.locator ? { always: true } : {}), ...(action.code?.within ? { within: action.code.within } : {}) } };
    try { await ctx.run(page, step); return i; }
    catch (err) { /* Whole: what is secret in it is taken out later, and half a secret would not be found. */ said[i] = String(err?.message || err); throw err; }
  };
  let which;
  try { which = await Promise.any(list.map(one)); }
  catch { throw Object.assign(new Error(`None of the ${list.length} is so: ${said.map((s, i) => `(${i + 1}) ${s || 'it did not answer'}`).join('; ')}`), { details: { kind: 'any', passed: false, results: said } }); }
  return { selectorUsed: null, visualComparison: { kind: 'any', passed: true, which } };
}
