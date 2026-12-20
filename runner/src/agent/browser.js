// The browser the AI agent drives: a Playwright wrapper that lists what the page offers
// (with the Chrome extension's own selector chains), performs the actions, and notes what
// the page did in answer (native dialogs, page loads, new tabs, API calls).
// Ported from the Python agent (browser.py).
import { notOpenable } from '../engine/openableAddress.js';
import fs from 'node:fs';
import { chromium } from 'playwright';
import * as overlay from './overlay.js';
import { NetworkLog } from './networkLog.js';
import { LiveView, pointerPath, clampToViewport, typingPlan } from './liveView.js';
import { firstAction, findElement } from '../engine/selfHealingLocator.js';
import { assertElementVisible, assertElementNotVisible, assertTextVisible, assertTextNotVisible, assertUrlContains } from '../engine/assertHandlers.js';
import { launchArgs, signalOptions } from '../engine/testExecutor.js';
import { browserChannel, localeOptions } from '../engine/browserIdentity.js';

const BUNDLE = fs.readFileSync(new URL('./vendor/extension_page.js', import.meta.url), 'utf8');
const DIALOG_MESSAGE_MAX_LEN = 2000;      // ActionBuilder.DIALOG_MESSAGE_MAX_LEN in the extension
const ACTION_TIMEOUT = 20000;
const SCROLL_MS = 300;       // how long a scroll is shown as movement
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/* eslint-disable no-undef -- the three functions below run inside the page */
// Scrolls `el0` (or the document) from where it is to where the step asks over `o.ms`,
// then makes the SAME assignment the step has always made, so where it ends (which is what
// the step records) is exactly where it ended before the movement was shown.
function showScroll(el0, o) {
  return new Promise((done) => {
    const el = el0 || document.scrollingElement || document.documentElement;
    const start = el.scrollTop, bottom = el.scrollHeight;
    const goal = o.amount === 'top' ? 0 : o.amount === 'bottom' ? bottom : start + (Number(o.amount) || 0);
    const settle = () => {
      if (o.amount === 'top') el.scrollTop = 0; else if (o.amount === 'bottom') el.scrollTop = bottom; else el.scrollTop = goal;
      done(el0 ? { left: Math.round(el.scrollLeft), top: Math.round(el.scrollTop) } : { x: Math.round(window.scrollX), y: Math.round(window.scrollY) });
    };
    const reach = Math.min(Math.max(goal, 0), Math.max(0, el.scrollHeight - el.clientHeight));
    if (!(o.ms > 0) || Math.abs(reach - start) < 2) return settle();
    const began = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - began) / o.ms);
      if (t >= 1) return settle();
      const e = t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;
      el.scrollTo({ top: start + (reach - start) * e, behavior: 'instant' });
      setTimeout(step, 16);
    };
    step();
  });
}

// Brings the element into view the way the action that follows would (centred when it is
// not visible), but as movement of the document instead of a jump. It ends at the very
// position the browser's own scroll-into-view gives; an element inside a scrolling box, or
// one already in view, is left to the action itself.
function showReveal(el, ms) {
  return new Promise((done) => {
    const s = document.scrollingElement || document.documentElement;
    if (!s || typeof el.scrollIntoViewIfNeeded !== 'function') return done(false);
    const x0 = s.scrollLeft, y0 = s.scrollTop;
    el.scrollIntoViewIfNeeded(true);
    const x1 = s.scrollLeft, y1 = s.scrollTop;
    if (Math.abs(x1 - x0) < 2 && Math.abs(y1 - y0) < 2) return done(false);
    s.scrollTo({ left: x0, top: y0, behavior: 'instant' });
    const began = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - began) / ms);
      if (t >= 1) { s.scrollTo({ left: x1, top: y1, behavior: 'instant' }); return done(true); }
      const e = t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;
      s.scrollTo({ left: x0 + (x1 - x0) * e, top: y0 + (y1 - y0) * e, behavior: 'instant' });
      setTimeout(step, 16);
    };
    step();
  });
}

// Shows a value being typed into a text field, one more character at a time, WITHOUT
// telling the page: the field's own setter, no events. The page hears about the value
// once, from the real fill that follows, exactly as it does when the test replays, and
// what a framework remembers of the field is not touched. Answers what the field held
// before (to put back if the fill then fails), or null when nothing was shown: not a text
// field, not editable, or already holding this value. `o.before` puts a value back.
function showTyping(el, o) {
  return new Promise((done) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLInputElement ? HTMLInputElement.prototype : null;
    const kind = (el.getAttribute('type') || 'text').toLowerCase();
    if (!proto || el.disabled || el.readOnly || (proto === HTMLInputElement.prototype && !['text', 'search', 'email', 'url', 'tel', 'password'].includes(kind))) return done(null);
    const set = Object.getOwnPropertyDescriptor(proto, 'value').set;
    if (typeof o.before === 'string') { set.call(el, o.before); return done(null); }
    const before = el.value;
    if (before === o.value) return done(null);
    let i = 0;
    const next = () => { if (i >= o.prefixes.length || !el.isConnected) return done({ before }); set.call(el, o.prefixes[i++]); setTimeout(next, o.delayMs); };
    next();
  });
}
/* eslint-enable no-undef */

// A recorded selector as a Playwright locator string. CSS, `text=` parts and ` >> ` chains
// (shadow DOM) are Playwright syntax already; an XPath gets its engine prefix, since
// Playwright only recognises one by itself when it starts with `//`.
export function playwrightSelector(selector) {
  const s = String(selector).trim();
  if (s.includes(' >> ') || /^(xpath|css|text)=/.test(s)) return s;
  if (s.startsWith('/') || s.startsWith('(/')) return `xpath=${s}`;
  return s;
}

// See AgentBrowser.thumbnail. Chromium's own capture can scale the picture down, which a
// Playwright screenshot cannot; another engine (or a failure) falls back to a plain JPEG.
export async function thumbnailOf(page, { scale = 0.4, quality = 50, maxBytes = 60000 } = {}) {
  if (!page || page.isClosed?.()) return null;
  const fits = (b64) => b64 && b64.length * 0.75 <= maxBytes;
  let session = null;
  try {
    session = await page.context().newCDPSession(page);
    const m = await session.send('Page.getLayoutMetrics');
    const v = m.cssVisualViewport || m.visualViewport;
    const clip = { x: v.pageX, y: v.pageY, width: v.clientWidth, height: v.clientHeight, scale };
    for (const q of [quality, 30]) {
      const r = await session.send('Page.captureScreenshot', { format: 'jpeg', quality: q, clip });
      if (fits(r.data)) return `data:image/jpeg;base64,${r.data}`;
    }
    return null;
  } catch {
    try { const b64 = (await page.screenshot({ type: 'jpeg', quality: 30, timeout: 3000 })).toString('base64'); return fits(b64) ? `data:image/jpeg;base64,${b64}` : null; } catch { return null; }
  } finally { session?.detach().catch(() => {}); }
}

export class AgentBrowser {
  // `onFrame(jpeg, takenAt)`: the live view (liveView.js), a stream of the tab the agent is
  // on, next to the still pictures. `pace: false`: no pointer travel, no visible typing or
  // scrolling (the pointer jumps, values are set at once): what a run did before the live view.
  constructor({ headless = false, viewport = { width: 1280, height: 800 }, overlay: showOverlay = true, onScreenshot = null, launch = null, proxy = null, onContext = null, onFrame = null, pace = true } = {}) {
    this.onContext = onContext;      // e.g. the hosted pool's network guard, before any page exists
    this.options = { headless, viewport, proxy };
    this.showOverlay = showOverlay;
    // Pacing is for the person watching the drawn pointer; without the drawing there is nobody to pace for.
    this.pace = !!showOverlay && pace !== false;
    this.live = onFrame ? new LiveView({ onFrame }) : null;
    this.pointers = new WeakMap();      // page → where its mouse is
    this.paced = { travelMs: 0, typingMs: 0, scrollMs: 0 };      // time spent on the above, for the record
    this.onScreenshot = onScreenshot;
    this.launchFn = launch || ((o) => chromium.launch(o));
    this.browser = null; this.context = null;
    this.pages = []; this.activeIndex = 0;
    this.newTabOpened = false; this.newTabUrl = null;
    this.loadedUrl = null; this.loadedAt = null; this.committedAt = null;
    this.dialogs = [];
    this.network = new NetworkLog();
  }

  get page() { return this.pages[this.activeIndex]; }
  get currentUrl() { return this.page.url(); }
  get currentTabIndex() { return this.activeIndex; }
  get tabCount() { return this.pages.length; }

  consumeNewTabFlag() { const r = [this.newTabOpened, this.newTabUrl]; this.newTabOpened = false; this.newTabUrl = null; return r; }

  async launch() {
    // The same launch rule as the replay engine (sandbox on unless the container cannot provide it).
    const args = ['--disable-popup-blocking', ...launchArgs()];
    // The same browser the test will be replayed in: the same build (installed Chrome when
    // RUNNER_BROWSER_CHANNEL says so), its own user agent, and the replay engine's default
    // language and timezone, so a page that shows dates or localized text is recorded as
    // it will be replayed.
    const channel = browserChannel();
    this.browser = await this.launchFn({ headless: this.options.headless, args, ...signalOptions(), ...(channel ? { channel } : {}), ...(this.options.proxy ? { proxy: { server: this.options.proxy } } : {}) });
    this.context = await this.browser.newContext({ viewport: this.options.viewport, ...localeOptions(null) });
    if (this.onContext) await this.onContext(this.context);
    this.context.on('page', (p) => this.onNewPage(p));
    this.network.attach(this.context);
    await this.context.newPage();      // arrives through the 'page' event like any other tab
    this.newTabOpened = false; this.newTabUrl = null;
  }

  watch(page) {
    page.on('load', () => {
      // Only a real document load counts (what the extension hears through
      // webNavigation.onCompleted); a route change through the history API fires no load.
      if (this.pages.length && page === this.page) { this.loadedUrl = page.url(); this.loadedAt = this.committedAt; }
    });
    page.on('framenavigated', (frame) => {
      // When the document was committed: the load's step is stamped then, so the new
      // page's own first requests sort after it.
      if (this.pages.length && page === this.page && frame === page.mainFrame()) this.committedAt = Date.now();
    });
    page.on('dialog', (dialog) => { this.answerDialog(dialog).catch(() => {}); });
    page.on('close', () => {
      const i = this.pages.indexOf(page);
      if (i < 0) return;
      this.pages.splice(i, 1);
      if (this.activeIndex >= this.pages.length) this.activeIndex = Math.max(0, this.pages.length - 1);
      this.live?.follow(this.page || null).catch(() => {});      // the live view goes to the tab that is left
    });
    // A new document has seen no mouse yet: its drawn pointer is put where the mouse is,
    // instead of starting out of sight on every page.
    if (this.showOverlay) {
      const restore = () => { overlay.place(page, this.pointerOf(page)).catch(() => {}); };
      page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) restore(); });
      page.on('domcontentloaded', restore);
    }
  }

  // Where this tab's mouse is. Before the agent has moved it: the middle of the window.
  pointerOf(page) {
    if (!this.pointers.has(page)) this.pointers.set(page, { x: Math.round(this.options.viewport.width / 2), y: Math.round(this.options.viewport.height / 2) });
    return this.pointers.get(page);
  }

  // Moves the real mouse to `to` along a short straight path (liveView.js pointerPath), so
  // the person watching sees where it goes; the drawn pointer follows the page's own
  // mousemove events. Bounded: points are skipped rather than the journey taking longer.
  async travel(to) {
    const page = this.page;
    const path = pointerPath(this.pointerOf(page), to);
    if (!path.points.length) return;
    const began = Date.now();
    try {
      for (;;) {
        const i = Math.min(path.points.length - 1, Math.floor((Date.now() - began) / path.stepMs));
        const p = path.points[i];
        await page.mouse.move(p.x, p.y);
        this.pointers.set(page, p);
        if (i >= path.points.length - 1) break;
        const due = began + (i + 1) * path.stepMs - Date.now();
        if (due > 0) await sleep(due);
      }
    } catch { /* the page went away mid-move */ }
    this.paced.travelMs += Date.now() - began;
  }

  // Nobody is there to answer, so the agent says yes: an unanswered dialog blocks the page.
  // The answer is recorded as a `dialog` step so the replay gives the same one.
  async answerDialog(dialog) {
    const kind = dialog.type();
    const def = kind === 'prompt' ? dialog.defaultValue() : null;
    try { await (kind === 'prompt' ? dialog.accept(def || '') : dialog.accept()); } catch { return; }
    if (['alert', 'confirm', 'prompt'].includes(kind)) {
      this.dialogs.push({ type: kind, accepted: true, promptText: kind === 'prompt' ? (def || '') : null, message: String(dialog.message() || '').slice(0, DIALOG_MESSAGE_MAX_LEN), at: Date.now() });
    }
  }

  onNewPage(page) {
    const first = this.pages.length === 0;
    this.pages.push(page);
    this.watch(page);
    if (!first) { this.newTabOpened = true; this.newTabUrl = page.url(); }
    if (this.showOverlay) overlay.inject(page).catch(() => {});
    if (first) this.live?.follow(page).catch(() => {});
  }

  // Goes on in another context of this browser: the one the replay engine has just brought
  // to the state a replay of the kept steps produces (a rewind, agent/replay.js). What the
  // engine hooked onto its pages for its own run (dialog answers, the request log) is taken
  // off, the agent's own watching goes on, and the old context is closed. `active`: the
  // page the replay ended on.
  async adopt(context, active = null) {
    const old = this.context;
    context.removeAllListeners('page');
    const pages = context.pages().filter(p => !p.isClosed());
    for (const p of pages) { p.removeAllListeners('dialog'); p.removeAllListeners('requestfailed'); }
    this.context = context;
    this.pages = []; this.activeIndex = 0;
    this.newTabOpened = false; this.newTabUrl = null;
    this.loadedUrl = null; this.loadedAt = null; this.committedAt = null;
    this.dialogs = [];
    this.network = new NetworkLog();
    this.network.attach(context);
    context.on('page', (p) => this.onNewPage(p));
    // The tab the replay ended on is shown (the live view) and acted on.
    const order = active && pages.includes(active) ? [active, ...pages.filter(p => p !== active)] : pages;
    for (const p of order) this.onNewPage(p);
    this.newTabOpened = false; this.newTabUrl = null;
    if (active && pages.includes(active)) {
      // onNewPage put the active page first; the tabs keep the order they opened in.
      this.pages = pages; this.activeIndex = pages.indexOf(active);
    }
    try { await old?.close(); } catch { /* already gone */ }
  }

  // The element under a point of the window (CSS pixels) and the element that has the
  // keyboard, from the recorder's own code (vendor/entry.js), in the element list's shape.
  async elementAt(x, y) { try { return await this.ext('__qaExt.elementAt(arg)', { x, y }); } catch { return null; } }
  async focusedElement() { try { return await this.ext('__qaExt.focusedElement()'); } catch { return null; } }
  viewport() { try { return this.page.viewportSize() || this.options.viewport; } catch { return this.options.viewport; } }

  // A small picture of a page for a recorded step (the review shows it): the window at
  // `scale`, as a JPEG data URL, or null when it would be larger than `maxBytes`.
  async thumbnail(page = this.page, opts = {}) { return thumbnailOf(page, opts); }

  async close() {
    try { await this.live?.stop(); } catch { /* already gone */ }
    try { await this.context?.close(); } catch { /* already gone */ }
    try { await this.browser?.close(); } catch { /* already gone */ }
  }

  // JPEG: a turn's picture goes to the model and to the person watching; a PNG of a full
  // page is several times the size for nothing either of them can see.
  async screenshot() {
    const data = await this.page.screenshot({ type: 'jpeg', quality: 70 });
    return `data:image/jpeg;base64,${data.toString('base64')}`;
  }

  async emitScreenshot() {
    if (!this.onScreenshot) return;
    try { await this.onScreenshot(await this.screenshot()); } catch { /* the view is best-effort */ }
  }

  async rect(selector, timeout = 2000) {
    try { return await this.loc(selector).boundingBox({ timeout }); } catch { return null; }
  }

  // Move the pointer to the element and outline it, then show the person watching.
  async preAction(selector) {
    if (!this.showOverlay) return;
    let rect = await this.rect(selector);
    if (!rect) return;
    if (this.pace) {
      // An element outside the window is brought in as movement, then the mouse travels to it.
      const { width, height } = this.options.viewport;
      if (rect.y < 0 || rect.x < 0 || rect.y + rect.height > height || rect.x + rect.width > width) {
        const began = Date.now();
        try { if (await this.loc(selector).evaluate(showReveal, SCROLL_MS, { timeout: 2000 })) rect = (await this.rect(selector)) || rect; } catch { /* the action scrolls by itself */ }
        this.paced.scrollMs += Date.now() - began;
      }
      await this.travel(clampToViewport({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }, this.options.viewport));
    } else {
      await overlay.moveTo(this.page, rect);
      await this.page.waitForTimeout(220);
    }
    await overlay.highlight(this.page, rect);
    await this.page.waitForTimeout(80);
    await this.emitScreenshot();
  }

  async postAction(selector) {
    if (!this.showOverlay) return;
    try {
      // Short: after a click that opened another page the element is gone, and waiting the
      // usual two seconds for it added two seconds of nothing to every such step.
      const rect = await this.rect(selector, 300);
      if (rect) await overlay.rippleAt(this.page, rect);
      await overlay.clearHighlight(this.page);
    } catch { /* the step is done; the page may be on its way to another document */ }
  }

  async navigate(url) {
    const refused = notOpenable(url);
    if (refused) throw new Error(refused);
    if (this.showOverlay) { await overlay.navStart(this.page); await this.page.waitForTimeout(200); await this.emitScreenshot(); }
    await this.page.goto(url, { waitUntil: 'load', timeout: 30000 });
    try { await this.page.waitForLoadState('networkidle', { timeout: 4000 }); } catch { /* a page that never goes quiet: the first look is taken anyway */ }
    if (this.showOverlay) await overlay.navEnd(this.page);
    this.loadedUrl = null; this.loadedAt = null;     // a load the agent asked for is the `navigate` step itself
  }

  // ── What the page offers ──
  // The element list and its selector chains come from the Chrome extension's own source
  // (vendor/extension_page.js), so an agent step carries exactly the chain a recording would.
  ext(expression, arg = null) {
    // One expression, evaluated as it stands: the bundle, then the call. `arg` is plain data
    // (selectors, an address) and goes in as JSON, which is a JavaScript literal.
    return this.page.evaluate(`((arg) => {\n${BUNDLE}\nreturn ${expression};\n})(${JSON.stringify(arg ?? null)})`);
  }

  // Visible interactive elements, each with a verified selector chain (best first).
  async elements() {
    try { return (await this.ext('__qaExt.listElements()')) || []; } catch { return []; }
  }

  // The full selector chain of an element of the list, which names an element nothing was
  // done with yet only by its place (vendor/entry.js `chainOf`). null when it is gone.
  async chainOf(elem) {
    try { return await this.ext('__qaExt.chainOf(arg)', { uid: elem.uid ?? null, selector: elem.selector, tag: elem.tag, text: elem.text, kind: elem.kind ?? null }); } catch { return null; }
  }

  // The `wait-for-url` value for a page load: the extension's urlToPathPattern.
  async pathPattern(url) {
    try { return await this.ext('__qaExt.urlToPathPattern(arg)', url); }
    catch { try { return new URL(url).pathname.replace(/\/+$/, '') || '/'; } catch { return '/'; } }
  }

  loc(selector) { return this.page.locator(playwrightSelector(selector)).first(); }

  // ── Acting and checking go through the REPLAY ENGINE's own code ──
  // The element is found the way a replay will find it (the whole chain votes,
  // engine/selfHealingLocator.js), and a check is judged by the function that will judge
  // it on every replay (engine/assertHandlers.js). So what the agent saw work is what the
  // saved test does. `target` is an element of the list ({ selector, selectors }) or a chain.
  static chainOf(target) {
    const list = Array.isArray(target) ? target : (target?.selectors?.length ? target.selectors : [target?.selector ?? target]);
    return list.filter(s => typeof s === 'string' && s).slice(0, 7);
  }
  static replayShape(target, extra = {}) {
    const out = { ...extra };
    AgentBrowser.chainOf(target).forEach((sel, i) => { out[`locator_value_${i + 1}`] = sel; });
    return out;
  }
  find(target, options = {}) { return findElement(this.page, AgentBrowser.replayShape(target), { timeoutMs: ACTION_TIMEOUT, ...options }); }

  async act(target, fn, options = {}) {
    const first = AgentBrowser.chainOf(target)[0];
    await this.preAction(first);
    const done = await firstAction(this.page, AgentBrowser.replayShape(target), (node, found) => fn(node, found), { timeoutMs: ACTION_TIMEOUT, ...options });
    await this.postAction(first);
    return done.value;
  }
  click(target) { return this.act(target, n => n.click({ timeout: ACTION_TIMEOUT })); }
  dblclick(target) { return this.act(target, n => n.dblclick({ timeout: ACTION_TIMEOUT })); }
  rightclick(target) { return this.act(target, n => n.click({ button: 'right', timeout: ACTION_TIMEOUT })); }
  hover(target) { return this.act(target, n => n.hover({ timeout: ACTION_TIMEOUT })); }
  check(target, checked) { return this.act(target, n => n.setChecked(checked, { timeout: ACTION_TIMEOUT })); }
  // `atOnce`: the value is set in one go and never shown character by character. That is
  // how every private value is typed: showing it letter by letter would put it in the live
  // view for longer and in more pictures than setting it does.
  fill(target, value, { atOnce = false } = {}) {
    return this.act(target, async (n) => {
      const shown = this.pace && !atOnce ? await this.showTyping(n, value) : null;
      try { return await n.fill(value, { timeout: ACTION_TIMEOUT }); }
      catch (err) {
        // The fill did not happen: the field gets back what it held, so the page is as it was.
        if (shown) { try { await n.evaluate(showTyping, { before: shown.before }, { timeout: 2000 }); } catch { /* the page moved on */ } }
        throw err;
      }
    });
  }

  // The first characters of a value appearing one by one in a text field (liveView.js
  // typingPlan: about 25 ms each, 1.5 s at most), for the person watching. → { before } or null.
  async showTyping(node, value) {
    const plan = typingPlan(value);
    if (!plan.prefixes.length) return null;
    const began = Date.now();
    try { return await node.evaluate(showTyping, { value: String(value), prefixes: plan.prefixes, delayMs: plan.delayMs }, { timeout: plan.durationMs + 3000 }); }
    catch { return null; }      // the real fill follows and says what is wrong, if anything
    finally { this.paced.typingMs += Date.now() - began; }
  }
  select(target, option) { return this.act(target, n => n.selectOption(option, { timeout: ACTION_TIMEOUT })); }

  // A key in Playwright form (Enter, Escape, Control+a) on an element or on the page.
  async press(key, target = null) {
    if (target) return this.act(target, n => n.press(key, { timeout: ACTION_TIMEOUT }));
    await this.page.keyboard.press(key);
  }

  // Scrolls the page (or a scrollable element) by `amount` pixels, or to "top" / "bottom",
  // and returns where it ended up in the extension's shape: { x, y } for the document,
  // { left, top } for an element. The replay scrolls to that position.
  async scroll(amount, target = null) {
    // Shown as movement to the person watching (showScroll); where it ends is unchanged.
    const how = { amount, ms: this.pace ? SCROLL_MS : 0 };
    const began = Date.now();
    const position = target
      ? await (await this.find(target)).locator.evaluate(showScroll, how, { timeout: 5000 })
      : await this.page.evaluate(`(${showScroll})(null, ${JSON.stringify(how)})`);
    if (this.pace) this.paced.scrollMs += Date.now() - began;
    await this.page.waitForTimeout(150);
    return position;
  }

  // Puts a generated placeholder file with this name on a file input (the same file the
  // replay generates) and returns the step's spec. The agent has no real files to upload.
  async upload(target, filename) {
    const made = await this.ext('__qaExt.placeholderFile(arg)', { name: filename, type: '' });
    const buffer = Buffer.from(made.base64, 'base64');
    // A file input is often hidden behind a styled button: attached is enough, as on replay.
    const found = await this.find(target, { state: 'attached' });
    await found.locator.setInputFiles([{ name: made.name, mimeType: made.mimeType, buffer }], { timeout: ACTION_TIMEOUT });
    return { files: [{ name: made.name, type: made.mimeType, size: buffer.length }] };
  }

  async drag(target, dropTarget) {
    const first = AgentBrowser.chainOf(target)[0];
    await this.preAction(first);
    const from = await this.find(target), to = await this.find(dropTarget);
    await from.locator.dragTo(to.locator, { timeout: 10000 });
    await this.postAction(AgentBrowser.chainOf(dropTarget)[0]);
  }

  // Press on the element's centre, move by the delta, release (how the engine replays drag-offset).
  async dragBy(target, dx, dy) {
    const first = AgentBrowser.chainOf(target)[0];
    await this.preAction(first);
    const box = await (await this.find(target)).locator.boundingBox({ timeout: ACTION_TIMEOUT });
    if (!box) throw new Error("could not determine the element's position for drag-offset");
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await this.page.mouse.move(x, y);
    await this.page.mouse.down();
    await this.page.mouse.move(x + dx, y + dy, { steps: 10 });
    await this.page.mouse.up();
    this.pointers.set(this.page, clampToViewport({ x: x + dx, y: y + dy }, this.options.viewport));
    await this.postAction(first);
  }

  // ── Checks the agent verifies live before recording them ──
  // Each answers [holds, why]: `why` is the engine's own sentence, the one a failed replay
  // of this check would show.
  async verdict(run) { try { await run(); return [true, '']; } catch (err) { return [false, String(err?.message || err).split('\n')[0]]; } }
  elementVisible(target) { return this.verdict(() => assertElementVisible(this.page, AgentBrowser.replayShape(target))); }
  elementNotVisible(chain) { return this.verdict(() => assertElementNotVisible(this.page, AgentBrowser.replayShape(chain))); }
  textVisible(text) { return this.verdict(() => assertTextVisible(this.page, { value: text })); }
  textNotVisible(text) { return this.verdict(() => assertTextNotVisible(this.page, { value: text })); }
  urlContains(fragment) { return this.verdict(() => assertUrlContains(this.page, { value: fragment }, { timeoutMs: 3000 })); }

  // What the extension stores on assert-element-visible: the value, else the text.
  async elementText(target) {
    try { return await (await this.find(target, { timeoutMs: 3000 })).locator.evaluate(el => ((typeof el.value === 'string' && el.value.trim()) || (el.innerText || '').trim() || null), null, { timeout: 2000 }); } catch { return null; }
  }

  spacingCheck(selector, other) { return this.ext('__qaExt.spacingCheck(arg)', { first: selector, second: other }); }
  visualCheck(figmaNodeId, figmaNodeName, selector, figmaFileKey = null) { return this.ext('__qaExt.visualCheck(arg)', { figmaNodeId, figmaNodeName, figmaFileKey, selector }); }
  async namingSelectors(chain) { try { return (await this.ext('__qaExt.namingSelectors(arg)', chain)) || []; } catch { return []; } }

  // The page as an outline of roles and names, for the model that judges a step.
  async outline() {
    try { return String(await this.page.locator('body').ariaSnapshot({ timeout: 3000 })).slice(0, 15000); } catch { return ''; }
  }

  // ── Things the page did in answer to a step ──
  async settle(timeout = 10000) {
    try { await this.page.waitForTimeout(300); await this.page.waitForLoadState('load', { timeout }); } catch { /* still loading: the next turn sees it */ }
  }
  consumePageLoad() { const u = this.loadedUrl; this.loadedUrl = null; return u; }
  consumePageLoadTime() { const t = this.loadedAt; this.loadedAt = null; return t; }
  consumeDialogs() { const d = this.dialogs; this.dialogs = []; return d; }

  async waitForStatus(event, timeout = 5000) {
    for (let waited = 0; event.status == null && waited < timeout; waited += 100) await this.page.waitForTimeout(100);
    return event.status;
  }

  wait(ms) { return this.page.waitForTimeout(ms); }

  async switchToTab(index) {
    if (index >= 0 && index < this.pages.length) { this.activeIndex = index; await this.pages[index].bringToFront(); this.live?.follow(this.pages[index]).catch(() => {}); }
    this.newTabOpened = false; this.newTabUrl = null;
  }
  async closeTab(index) { if (index >= 0 && index < this.pages.length) await this.pages[index].close(); }

  // Cookies and storage, for the snapshot steps and the planner's context.
  async storageSnapshot(maxValueBytes = 4096) {
    const cut = (v) => { const s = String(v); const n = Buffer.byteLength(s); return n > maxValueBytes ? `[TRUNCATED: ${n} bytes]` : s; };
    const read = async (name) => { try { return await this.page.evaluate((n) => Object.fromEntries(Object.entries(window[n])), name); } catch { return {}; } };
    const cookies = await this.context.cookies().catch(() => []);
    const map = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, cut(v)]));
    return { cookies, local_storage: map(await read('localStorage')), session_storage: map(await read('sessionStorage')) };
  }

  async cookieIs(name, expected = null) {
    const c = (await this.context.cookies()).find(x => x.name === name);
    return !!c && (expected == null || c.value === expected);
  }

  async storageIs(scope, key, expected = null) {
    const value = await this.page.evaluate(([s, k]) => window[s === 'sessionStorage' ? 'sessionStorage' : 'localStorage'].getItem(k), [scope, key]);
    return value != null && (expected == null || value === expected);
  }
}
