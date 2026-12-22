import { findElement, firstAction, resolveLocator } from './selfHealingLocator.js';
import { parseUploadSpec, fileOf, hasContent, placeholderWarning } from './placeholderFiles.js';
import { parseDialogSpec, DIALOG_WAIT_MS } from './dialogs.js';
import { namesElement, usesCode, waitOf, openWaitOf, inTime } from './codeLocator.js';
import { notOpenable } from './openableAddress.js';
import { howOptions, placeOn, onEach, forEach, isForced, isScripted, clickInPage, setValueInPage, openWithKept } from './browserSteps.js';
import { urlPatternOf, pathMatchesPattern, waitForUrlMessage, WAIT_FOR_URL_TIMEOUT_MS } from './urlPattern.js';
import { dateFieldWords } from './dateFieldWords.js';
import { mayBeErrorPage } from './pageWentWrong.js';

const ACTION_TIMEOUT_MS = 10000;

// A `navigate` whose value is one of these loads the page even when it is already there:
// 'reload' is a reload the person made while recording, 'fresh' an address that a test
// brought from code opens (its `goto` always loads). Any other navigate to the address the
// page is on does nothing, as before: recordings from before `wait-for-url` hold one after
// the click that had already led there.
export const LOADS_AGAIN = new Set(['reload', 'fresh']);
const sameAddress = (a, b) => { try { return new URL(a).href === new URL(b).href; } catch { return a === b; } };

export async function handleNavigate(page, action) {
  const target = action.url;
  const refused = notOpenable(target);
  if (refused) throw new Error(refused);
  // What a step from code kept for the storage before the first page goes to this one, when it
  // is of the site the address names (browserSteps.js). Nothing kept: the open alone, as always.
  return openWithKept(page, target, () => navigateTo(page, action, target), action);
}
async function navigateTo(page, action, target) {
  const current = page.url();
  const again = LOADS_AGAIN.has(action.value);
  // Strip hash fragment before comparing — <a href="#"> clicks append "#" to the
  // URL, which would otherwise cause a spurious full goto that wipes page state.
  if (!again && current.split('#')[0] === target.split('#')[0]) return { selectorUsed: null, noop: true };

  const extraHeaders = action.extra_headers && typeof action.extra_headers === 'object'
    ? action.extra_headers : null;

  let answer = null;
  try {
    if (extraHeaders) await page.setExtraHTTPHeaders(extraHeaders);
    // The same address again is a reload; one that differs only after the "#" is the
    // page's own move (a site that routes by it), which a goto makes.
    if (again && sameAddress(current, target)) answer = await page.reload({ waitUntil: 'load', timeout: 30000 });
    else answer = await page.goto(target, { waitUntil: 'load', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
  } catch (err) {
    await page.goto('about:blank', { timeout: 5000 }).catch(() => {});
    throw err;
  } finally {
    // Clear step-specific headers so they don't bleed into subsequent steps.
    if (extraHeaders) await page.setExtraHTTPHeaders({}).catch(() => {});
  }
  // A step from Cypress's visit fails when the page answers 400 or more, as the visit does
  // (`code.status`, written on this step alone). The last answer after redirects counts; a move
  // inside the page has none and is not judged. Here, not in the try: the error page stays, so
  // the step's picture shows what answered.
  // (Not where the step says its page may be an error page: pageWentWrong.js mayBeErrorPage.)
  const status = action.code?.status === 'ok' && !mayBeErrorPage(action) && answer && typeof answer.status === 'function' ? answer.status() : 0;
  if (status >= 400) throw new Error(`The page answered ${status}. In the code this fails the test.`);
  return { selectorUsed: null };
}

// "Go back" / "Go forward" in the browser's history, or load the page that is open again
// (`history`, value 'back' | 'forward' | 'reload'). Nothing to go to is a failure: the test
// expected a page there.
export async function handleHistory(page, action) {
  if (String(action.value || '').trim() === 'reload') {
    await page.reload({ waitUntil: 'load', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
    return { selectorUsed: null };
  }
  const forward = String(action.value || '').trim() === 'forward';
  const before = page.url();
  const answer = forward ? await page.goForward({ waitUntil: 'load', timeout: 30000 }) : await page.goBack({ waitUntil: 'load', timeout: 30000 });
  // A move inside one document (a site that routes by history) answers no response.
  if (!answer && page.url() === before) throw new Error(`There is no page to go ${forward ? 'forward' : 'back'} to`);
  await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
  return { selectorUsed: null };
}

const FILLABLE_INPUT_TYPES = new Set([
  'text', 'password', 'email', 'search', 'number', 'tel', 'url',
]);

// Tags that are non-interactive containers — clicking them alone never submits a form.
const NON_INTERACTIVE_TAGS = new Set([
  'div', 'span', 'p', 'li', 'ul', 'ol', 'section', 'article',
  'header', 'footer', 'main', 'nav', 'aside', 'figure', 'figcaption',
]);

export async function handleClick(page, action) {
  // A click the code makes by script (`how.script`): the element's own click(), and nothing of a mouse.
  // The element has to be in the page, no more: shown or not, covered or not.
  if (isScripted(action)) {
    const byScript = (el) => el.evaluate(clickInPage);
    return forEach(action) ? onEach(page, action, byScript) : only(await firstAction(page, action, byScript, { state: 'attached' }));
  }
  if (forEach(action)) return onEach(page, action, async (el) => el.click({ timeout: ACTION_TIMEOUT_MS, ...await howOptions(el, action) }));
  // A click code does in a way of its own (forced, at a place, with a key held): that, and nothing else.
  if (action.code?.how) return only(await firstAction(page, action, async (el) => el.click({ timeout: ACTION_TIMEOUT_MS, ...await howOptions(el, action) }), isForced(action) ? { state: 'attached' } : undefined));
  // The first interaction goes to the exact element the lookup chose (firstAction); the
  // legacy follow-ups below keep using the selector, as they always have.
  const { locator, selectorUsed, locatorLog, value: first } = await firstAction(page, action, async (target) => {
    const tagName = await target.evaluate(el => el.tagName.toLowerCase()).catch(() => null);
    if (tagName === 'form') {
      await target.evaluate(form => {
        const btn = form.querySelector('[type="submit"], button:not([type="button"])');
        if (btn) btn.click();
        else form.requestSubmit();
      });
      return { tagName, submitted: true };
    }
    // A container is clicked where the user clicked it (action.click_point), a control at its
    // centre: the centre of a header's wrapper is another link (a real recording did that).
    const position = await recordedPosition(target, action.click_point);
    await target.click({ timeout: ACTION_TIMEOUT_MS, ...(position ? { position } : {}) });
    return { tagName };
  });
  const { tagName } = first;
  if (first.submitted) return { selectorUsed, locatorLog };

  if (NON_INTERACTIVE_TAGS.has(tagName) && action.input_type === 'button') {
    await locator.evaluate(el => {
      const form = el.closest('form');
      if (!form) return;
      const btn = form.querySelector('[type="submit"], button:not([type="button"])');
      if (btn) btn.click();
      else form.requestSubmit();
    }).catch(() => {});
  }

  // A field nobody can type in (a date box that opens a calendar) was only clicked: the value is
  // what it showed while recording. Typing it waited ten seconds and failed the step (a real
  // date picker, 2026-12-16).
  if (action.value && FILLABLE_INPUT_TYPES.has(action.input_type) && !(await locator.evaluate(el => el.readOnly === true).catch(() => false))) {
    await locator.fill(action.value, { timeout: ACTION_TIMEOUT_MS });
    // Old sessions recorded click+value on the last field with no explicit submit
    // action (the extension didn't capture the submit event yet). Submit the form
    // by finding and clicking the submit button — identical to what the browser
    // does when the user presses Enter or clicks the button.
    if (action.input_type === 'password') {
      await locator.evaluate(el => {
        const form = el.closest('form');
        if (!form) return;
        const btn = form.querySelector('[type="submit"], button:not([type="button"])');
        if (btn) btn.click();
        else form.requestSubmit();
      }).catch(() => {});
    }
  }
  return { selectorUsed, locatorLog };
}

// A fill enters its text the way the recording says it was entered. `typed` (the recorder
// saw key presses in the field while the text arrived): the keys are pressed again, one
// character at a time, so the page gets keydown, keypress, input and keyup for each, as it
// did from the person. Otherwise (pasted, autofilled, chosen from a picker, a step made
// by hand, anything recorded before the recorder noted it): the whole text in one go, with
// an input and a change event and no key. A real page told the two apart on 2026-11-24: a
// sign-in form whose script turns its button on at "keyup" stayed disabled after two
// fills that pressed no key, and the click on it failed.
const only = ({ selectorUsed, locatorLog }) => ({ selectorUsed, locatorLog });

export async function handleFill(page, action) {
  const text = action.value || '';
  if (isForced(action)) {
    const { selectorUsed, locatorLog, value } = await firstAction(page, action, el => el.evaluate(setValueInPage, text), { state: 'attached', field: 'fill' });
    if (!value) throw new Error('This is no field that can be typed into');
    return { selectorUsed, locatorLog };
  }
  // How the code types, read from this step alone: over what the field holds (`how.existing`),
  // and the keys of a date into a date field (`how.dateKeys`), as every framework that presses
  // keys does. A step saved without the word does as it did; Cypress's type() takes only a date in
  // the field's own form (its steps say `uncovered`, and never get the word).
  // A recorded or edited fill says the same in its own field: typed key by key over what the field
  // held (`typed_over`, desktop 1.1.39), so the field is never empty on the way. Without it, as before.
  const over = action.code?.how?.existing === 'typedOver' || (action.typed === true && action.typed_over === true);
  const how = { existing: over ? 'typedOver' : null, dateKeys: action.code?.how?.dateKeys === true && action.code?.uncovered !== true };
  const { selectorUsed, locatorLog } = await firstAction(page, action, async (target) => {
    // Where the code clicks into a field before it types (Cypress), one that something covers is refused.
    if (action.code?.uncovered === true) await target.click({ trial: true, timeout: ACTION_TIMEOUT_MS });
    try {
      return await (action.typed ? typeText(target, text, how) : target.fill(text, { timeout: ACTION_TIMEOUT_MS }));
    } catch (err) { throw await inPlainWords(target, err, text); }
  }, { field: 'fill' });
  return { selectorUsed, locatorLog };
}

// A date or time field takes its value only in its own form (2026-12-05), whatever the browser
// shows (12/05/2026); Playwright then says "Malformed value". A person reads what the field takes
// and what to do, in one sentence per kind of field (dateFieldWords.js, the same file in the
// recorder, whose "Run in this browser" fails the same step with the same words). A text in the
// field's own form that the field keeps nothing of names a date that does not exist (31 February):
// the sentence says that, and not that it is written another way. The step's text is not
// repeated: it may come from a variable.
export { dateFieldWords };
async function inPlainWords(target, err, text) {
  if (!/Malformed value/.test(String(err?.message ?? ''))) return err;
  // The kind of field, and what a field of its kind keeps of the text: asked of a field apart
  // from the page, so that this one and its page are not touched.
  const field = await target.evaluate((node, value) => {
    const kind = node.tagName === 'INPUT' ? String(node.type || '').toLowerCase() : null;
    let kept = '';
    if (kind) { const probe = node.ownerDocument.createElement('input'); probe.type = kind; probe.value = value; kept = probe.value; }
    return { kind, kept };
  }, String(text ?? '').trim()).catch(() => null);
  const words = field ? dateFieldWords(field.kind, text, field.kept) : null;
  if (!words) return err;
  const plain = new Error(words);
  if (err.locatorLog != null) plain.locatorLog = err.locatorLog;
  return plain;
}

// Fields the keyboard spells text into. A date, time, colour or range control takes its
// value in one go whatever the recording says: its keys do not spell the value.
const TYPED_KINDS = new Set(['text', 'search', 'email', 'password', 'tel', 'url', 'number']);
// Between two keys, so a page that reacts to each one (a search as you type) keeps up; not
// for a long text, which would take seconds.
export const TYPE_KEY_DELAY_MS = 12;
const TYPE_DELAY_UP_TO = 80;
// At most this many characters are pressed key by key; of a longer text the part before
// them is set in one go first. Nobody types thousands of characters the same way twice, and
// every key is three round trips to the browser.
export const TYPE_KEYS_MAX = 400;

// The controls whose parts a date's or a time's keys fill one by one.
const DATE_KINDS = new Set(['date', 'time', 'datetime-local', 'month', 'week']);

/**
 * `existing: 'typedOver'`: what the field holds is selected and the first key takes its place,
 * so the field is never empty on the way (a step from code that says so). `dateKeys`: a text
 * that a date or time field would not take as its value in one go is pressed into it key by key,
 * as Selenium and the others press it (a step from code; a recorded one keeps the field's value).
 */
export async function typeText(target, text, { existing = null, dateKeys = false } = {}) {
  // The element itself: the lookup's handle, or the locator's (a page that gave no handle).
  const el = typeof target.waitForElementState === 'function' ? target : await target.elementHandle({ timeout: ACTION_TIMEOUT_MS });
  // What a fill waits for, since nothing below does: on the screen and editable (enabled, not read-only).
  await el.waitForElementState('visible', { timeout: ACTION_TIMEOUT_MS });
  await el.waitForElementState('editable', { timeout: ACTION_TIMEOUT_MS });
  const field = await el.evaluate((node, keysOf) => {
    const real = node.tagName === 'INPUT' ? String(node.type || '').toLowerCase() : null;
    // Would a field of its kind keep the text as its value (what a fill sets in one go)? Asked of
    // a field apart from the page, so that this one and its page are not touched.
    let keeps = true;
    if (keysOf != null && ['date', 'time', 'datetime-local', 'month', 'week'].includes(real)) {
      const probe = node.ownerDocument.createElement('input');
      probe.type = real; probe.value = keysOf.trim(); keeps = probe.value === keysOf.trim();
    }
    return {
      tag: node.tagName.toLowerCase(),
      kind: node.tagName === 'INPUT' ? (node.getAttribute('type') || 'text').toLowerCase() : null,
      real, keeps,
      editable: !!node.isContentEditable,
      has: node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' ? node.value !== '' : (node.textContent || '') !== '',
    };
  }, dateKeys ? text : null);
  // The keys of a date that is not in the form a value takes ("05-06-2026"): the field is given
  // the focus anew, so that they start in its first part, and fill its parts in the order the
  // browser shows them. A date in that form ("2026-06-05") is set in one go below, as before.
  if (dateKeys && text.trim() && !field.keeps && DATE_KINDS.has(field.real)) {
    await el.evaluate(node => { if (node.ownerDocument.activeElement === node) node.blur(); node.focus(); });
    await pressKeys(el, text);
    return;
  }
  const spelled = field.tag === 'textarea' || field.editable || (field.tag === 'input' && TYPED_KINDS.has(field.kind));
  // A line break is the Enter key, which in anything but a text area may send or submit.
  if (!spelled || (text.includes('\n') && field.tag !== 'textarea')) { await el.fill(text, { timeout: ACTION_TIMEOUT_MS }); return; }
  const head = text.length > TYPE_KEYS_MAX ? text.slice(0, text.length - TYPE_KEYS_MAX) : '';
  const keys = text.slice(head.length);
  if (existing === 'typedOver' && text) {
    // Everything selected, and the first key (or the head of a long text, in one go) takes its
    // place. The field has the focus by then, and Playwright leaves the selection of a field that
    // has it as it is (focusNode resets it only for one that had not).
    if (head) await el.fill(head, { timeout: ACTION_TIMEOUT_MS });
    else await el.selectText({ timeout: ACTION_TIMEOUT_MS });
    await pressKeys(el, keys);
    return;
  }
  // What the field already holds goes first (the recorded text is the whole of it), the way
  // a person replaces it: everything selected and deleted. An empty field is left alone.
  if (field.has) await el.fill('', { timeout: ACTION_TIMEOUT_MS });
  if (!text) return;
  if (head) await el.fill(head, { timeout: ACTION_TIMEOUT_MS });
  await el.type(keys, { delay: keys.length > TYPE_DELAY_UP_TO ? 0 : TYPE_KEY_DELAY_MS, timeout: ACTION_TIMEOUT_MS + keys.length * 30 });
}
// Keys pressed into a field that has the focus already (its selection, or its first part, stays where it is).
const pressKeys = (el, keys) => el.type(keys, { delay: keys.length > TYPE_DELAY_UP_TO ? 0 : TYPE_KEY_DELAY_MS, timeout: ACTION_TIMEOUT_MS + keys.length * 30 });

// Several options of one list are kept as a JSON list of their words.
export function severalOptions(value) {
  if (!/^\s*\[/.test(String(value ?? ''))) return null;
  try { const v = JSON.parse(value); return Array.isArray(v) && v.every(x => typeof x === 'string') ? v : null; } catch { return null; }
}
export async function handleSelect(page, action) {
  const { selectorUsed, locatorLog } = await firstAction(page, action, target => target.selectOption(Array.isArray(action.code?.how?.options) ? action.code.how.options.map(String) : severalOptions(action.value) || action.value || '', { timeout: ACTION_TIMEOUT_MS, ...(isForced(action) ? { force: true } : {}) }), { field: 'select' });
  return { selectorUsed, locatorLog };
}

// ── Step types added with the recorder's press / hover / dblclick / rightclick / check /
// upload / dialog / wait-for-url capture. The extension's replay implements the same
// semantics (replay/stepExecutor.js, BrowserRunner.js).

// value: a key in Playwright form (`Enter`, `Escape`, `ArrowDown`, `Control+a`, `Meta+k`).
// With locators the key goes to that element (focused first); without, to the page.
// A shortcut is pressed with the key of the computer the browser is on: Cmd on a Mac, Ctrl on Windows
// and Linux (the cloud). `ControlOrMeta+k` says that; `Meta+k` alone was recorded on a Mac (before
// recorder 1.0.42) and means the same anywhere else. A step from code presses what the code says.
export function keyHere(key, mac) {
  const parts = key.split('+'), mods = parts.slice(0, -1);
  const either = (m) => /^(?:ControlOrMeta|Ctrl|Cmd|Command)$/i.test(m) || (m === 'Meta' && !mac && !mods.includes('Control'));
  return [...mods.map(m => (either(m) ? (mac ? 'Meta' : 'Control') : m)), parts.at(-1)].join('+');
}
async function onMac(page) {
  const at = await page.evaluate(() => navigator.platform).catch(() => null);
  return typeof at === 'string' && !/iPhone|iPad/.test(at) ? /Mac/.test(at) : process.platform === 'darwin';
}
export async function handlePress(page, action) {
  let key = String(action.value || '').trim();
  if (!key) throw new Error('This step does not say which key to press');
  if (!action.code && /^(?:.+\+)?(?:ControlOrMeta|Ctrl|Cmd|Command|Meta)\+/i.test(key)) key = keyHere(key, await onMac(page));
  if (!namesElement(action)) {
    await page.keyboard.press(key);
    return { selectorUsed: null };
  }
  const { selectorUsed, locatorLog } = await firstAction(page, action, target => target.press(key, { timeout: ACTION_TIMEOUT_MS }));
  return { selectorUsed, locatorLog };
}

export async function handleHover(page, action) {
  const { selectorUsed, locatorLog } = await firstAction(page, action, async target => target.hover({ timeout: ACTION_TIMEOUT_MS, ...await howOptions(target, action) }));
  return { selectorUsed, locatorLog };
}

export async function handleDblclick(page, action) {
  const { selectorUsed, locatorLog } = await firstAction(page, action, async target => target.dblclick({ timeout: ACTION_TIMEOUT_MS, ...await howOptions(target, action) }), isForced(action) ? { state: 'attached' } : undefined);
  return { selectorUsed, locatorLog };
}

export async function handleRightclick(page, action) {
  const { selectorUsed, locatorLog } = await firstAction(page, action, async target => target.click({ button: 'right', timeout: ACTION_TIMEOUT_MS, ...await howOptions(target, action) }), isForced(action) ? { state: 'attached' } : undefined);
  return { selectorUsed, locatorLog };
}

// value "true" | "false": the state after the user's action. Idempotent (an already
// checked box is left alone). A radio can only be turned on.
export async function handleCheck(page, action) {
  const want = String(action.value ?? 'true').trim().toLowerCase() !== 'false';
  const set = async (el) => {
    // By force also what is disabled or hidden is ticked; a browser's own click does nothing there.
    const now = isForced(action) ? await el.evaluate((node, w) => { if (!/^(checkbox|radio)$/.test(node.type)) return null; if (node.checked !== w) { node.checked = w; node.dispatchEvent(new Event('input', { bubbles: true })); node.dispatchEvent(new Event('change', { bubbles: true })); } return node.checked; }, want) : null;
    if (now === null) await el.setChecked(want, { timeout: ACTION_TIMEOUT_MS, ...await howOptions(el, action) });
    else if (now !== want) throw new Error('It could not be set');
  };
  if (forEach(action)) return onEach(page, action, set);
  if (action.code?.how) return only(await firstAction(page, action, set, { field: 'check', ...(isForced(action) ? { state: 'attached' } : {}) }));
  const { selectorUsed, locatorLog, value } = await firstAction(page, action, async (target) => {
    const isRadio = await target.evaluate(el => el.tagName === 'INPUT' && el.type === 'radio').catch(() => false);
    if (isRadio && !want) return { noop: true };
    await target.setChecked(want, { timeout: ACTION_TIMEOUT_MS });
    return {};
  }, { field: 'check' });
  return { selectorUsed, locatorLog, ...(value?.noop ? { noop: true } : {}) };
}

// value: {"files":[{name,type,size}]}. The recording has no file bytes, so a generated
// placeholder with the recorded name and type is set on the input (placeholderFiles.js)
// and the step is reported `warned`. File inputs are usually hidden behind a styled
// button, so the lookup accepts an element that is attached but not visible.
export async function handleUpload(page, action) {
  const recorded = parseUploadSpec(action.value);
  if (droppedOf(action.value)) return dropFiles(page, action, recorded);
  const { selectorUsed, locatorLog, value: used } = await firstAction(page, action, async (target) => {
    const multiple = await target.evaluate(el => el.tagName !== 'INPUT' || el.multiple === true).catch(() => true);
    const chosen = multiple ? recorded : recorded.slice(0, 1);
    const files = chosen.map(fileOf).map(f => ({ name: f.name, mimeType: f.mimeType, buffer: Buffer.from(f.base64, 'base64') }));
    await target.setInputFiles(files, { timeout: ACTION_TIMEOUT_MS });
    return chosen;
  }, { state: 'attached', field: 'upload' });
  // Files the step holds itself are the real ones.
  if (used.every(f => hasContent(f))) return { selectorUsed, locatorLog, visualComparison: { kind: 'upload', placeholder: false, files: used.map(({ name, type, size }) => ({ name, type, size })), warnings: [] } };
  const warning = placeholderWarning(used.filter(f => !hasContent(f)));
  return { selectorUsed, locatorLog, warned: true, warning, visualComparison: { kind: 'upload', placeholder: true, files: used, warnings: [warning] } };
}

// Files dropped onto the page from the desktop (`dropped: true` in the value, desktop 1.1.39): the
// element the step names is where they land, whatever it is (no file field is looked for). The same
// stand-in files are made as for a chosen file, and handed over the way a browser hands a drop:
// dragenter, dragover and drop at its middle, every file in the one drop. A file field that the
// page did not take the drop from gets them after it, as a browser gives them.
export function droppedOf(value) {
  if (typeof value !== 'string' || !value.includes('"dropped"')) return false;
  try { return (JSON.parse(value) || {}).dropped === true; } catch { return false; }
}
async function dropFiles(page, action, recorded) {
  const made = recorded.map(f => ({ ...fileOf(f), real: hasContent(f) }));
  const { selectorUsed, locatorLog } = await firstAction(page, action, async (target) => {
    await target.scrollIntoViewIfNeeded({ timeout: ACTION_TIMEOUT_MS }).catch(() => {});
    return target.evaluate((el, files) => {
      const transfer = (list) => {
        const dt = new DataTransfer();
        for (const f of list) {
          const bin = atob(f.base64), bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          dt.items.add(new File([bytes], f.name, { type: f.mimeType }));
        }
        return dt;
      };
      const dt = transfer(files);
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      // What lies at its middle, when that is part of it: there the browser would let the files go.
      const hit = typeof el.getRootNode().elementFromPoint === 'function' ? el.getRootNode().elementFromPoint(x, y) : null;
      const on = hit && el.contains(hit) ? hit : el;
      const send = (type) => on.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, dataTransfer: dt }));
      send('dragenter'); send('dragover');
      const taken = !send('drop');
      if (!taken && el.tagName === 'INPUT' && String(el.type).toLowerCase() === 'file' && !el.disabled) {
        el.files = el.multiple ? dt.files : transfer(files.slice(0, 1)).files;
        el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return taken;
    }, made.map(({ name, mimeType, base64 }) => ({ name, mimeType, base64 })));
  });
  const files = recorded.map(({ name, type, size }) => ({ name, type, size }));
  if (made.every(f => f.real)) return { selectorUsed, locatorLog, visualComparison: { kind: 'upload', placeholder: false, dropped: true, files, warnings: [] } };
  const warning = placeholderWarning(recorded.filter(f => !hasContent(f)));
  return { selectorUsed, locatorLog, warned: true, warning, visualComparison: { kind: 'upload', placeholder: true, dropped: true, files, warnings: [warning] } };
}

// A `dialog` step only checks that the dialog the previous step opened was seen; the
// answer itself was armed before that step ran (see dialogs.js and the executor loop).
export async function handleDialog(page, action, { dialogs } = {}) {
  const spec = parseDialogSpec(action);
  if (!dialogs) throw new Error('dialog steps need the run\'s dialog manager');
  const details = await dialogs.expect(spec, { timeoutMs: openWaitOf(action, DIALOG_WAIT_MS) });
  return { selectorUsed: null, visualComparison: details };
}

// Replaces the absolute `navigate` the recorder used to emit after a click/submit/press
// caused a page load: nothing is loaded here, the step waits (up to 15 s) for the page the
// previous step led to, by pathname pattern (urlPattern.js), then for its load. Already
// being on a matching page passes at once.
// The path of the address ends with a slash ("/" alone is every site's start, with or without).
const endsInSlash = (address) => /[^/]\/$/.test(String(address).replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, '').split(/[?#]/)[0]);
export async function handleWaitForUrl(page, action, { timeoutMs = WAIT_FOR_URL_TIMEOUT_MS, pollMs = 100 } = {}) {
  const pattern = urlPatternOf(action);
  if (!pattern) throw new Error('This step does not say which page address to wait for');
  const deadline = Date.now() + waitOf(action, timeoutMs);
  for (;;) {
    const current = page.url();
    if (pathMatchesPattern(pattern, current) && (action.code?.exactPath !== true || endsInSlash(pattern) === endsInSlash(current))) break;
    if (Date.now() >= deadline) throw new Error(waitForUrlMessage(pattern, current));
    await new Promise(r => setTimeout(r, pollMs));
  }
  // The URL changes when the navigation commits; the document may still be loading. A
  // page that never fires `load` (a hung third-party resource) is not this step's failure:
  // the following steps wait for what they need.
  await page.waitForLoadState('load', { timeout: Math.max(1000, deadline - Date.now()) }).catch(() => {});
  return { selectorUsed: `url:${pattern}` };
}

// A drag the page never lets begin (it draws the dragged item anew the moment the drag
// starts): Playwright then waits for the browser's report of the drag outside its own time
// limit, and closing the browser does not end that wait either (Playwright 1.62.1, a page
// built like the to-do lists of pw-py-practicelab). So the mouse part of a drag has this
// long; then the button is let go, so that the steps after it click as usual, and the step
// fails. A drag that Playwright fails within its own 10 s says what it always said.
export const DRAG_ANSWER_MS = 20000;
const LET_GO_MS = 2000;
export const dragGivenUpMessage = (ms) => `The drag did not finish within ${Math.round(ms / 1000)} seconds, so it was given up.`;
async function dragInTime(page, drag, ms) {
  try { return await inTime(drag, ms); }
  catch (err) {
    if (!err?.silent) throw err;
    const mouse = page?.mouse || page?.page?.()?.mouse;
    if (mouse) await inTime(Promise.resolve().then(() => mouse.up()), LET_GO_MS).catch(() => {});
    throw new Error(dragGivenUpMessage(ms));
  }
}

// Where on its box a drag took hold (x, y) and, for a drag onto something, where on the target it
// let go (`to`): fractions 0 to 1, as the platform keeps them (sessionService sanitizeClickPoint).
// null when the step has none, or not as fractions.
const isFraction = (n) => typeof n === 'number' && n >= 0 && n <= 1;
export function dragPointOf(p) {
  if (!p || typeof p !== 'object' || !isFraction(p.x) || !isFraction(p.y)) return null;
  const to = p.to && typeof p.to === 'object' && isFraction(p.to.x) && isFraction(p.to.y) ? { x: p.to.x, y: p.to.y } : null;
  return { x: p.x, y: p.y, ...(to ? { to } : {}) };
}
// A fraction of a side, in pixels, kept a pixel inside the box.
const inBox = (part, size) => Math.min(Math.max(part * size, 1), Math.max(size - 1, 1));
// That spot of an element, as Playwright's positions read it (from its top left corner).
async function spotIn(locator, { x, y }) {
  const box = await locator.boundingBox().catch(() => null);
  return box && box.width > 0 && box.height > 0 ? { x: inBox(x, box.width), y: inBox(y, box.height) } : undefined;
}

// Element-to-element: source is self-healing (locator_value_1..7, like every other
// action), target is a single selector (no spare schema column for a second self-healing
// chain) recorded in action.value. Only captures native HTML5 drag-and-drop
// (dragstart/drop) — libraries that implement drag via mouse/pointer events instead
// (react-beautiful-dnd, dnd-kit, etc.) aren't covered by this.
// A step that came from code names its target the way the code does (`code.to`) until a
// run has taken a selector for it.
export async function handleDrag(page, action, { answerMs = DRAG_ANSWER_MS } = {}) {
  const { locator: sourceLocator, selectorUsed, locatorLog } = await findElement(page, action);
  const to = action.code?.to && (usesCode(action) || !action.value) ? action.code.to : null;
  if (!action.value && !to) throw new Error('This drag does not say where to drop');
  const target = to ? await findElement(page, { code: { locator: to, key: action.code.key, always: action.code.always, shown: 'the place to drag to', within: action.code.within, strict: action.code.strict } }) : null;
  const targetLocator = target ? target.locator : resolveLocator(page, action.value).first();
  // As the code drags (`code.how`, also once a run has taken selectors for it): let go at a place
  // on the target, and move the mouse several times on the way, for a list that follows the mouse.
  const how = action.code?.how && typeof action.code.how === 'object' ? action.code.how : {};
  // Where the person took hold and let go, as the recording kept it (`click_point`, fractions of the
  // dragged thing's box and, in `to`, of the target's): an entry let go at the top of a list becomes
  // its first. The code's own place to let go wins. A drag recorded without it: middle to middle.
  const point = dragPointOf(action.click_point);
  const sourcePosition = point ? await spotIn(sourceLocator, point) : undefined;
  const targetPosition = how.at != null ? await placeOn(targetLocator, how.at, 'Where to let go') : point?.to ? await spotIn(targetLocator, point.to) : undefined;
  const steps = Number.isInteger(how.moves) && how.moves >= 2 && how.moves <= 100 ? how.moves : undefined;
  await dragInTime(page, sourceLocator.dragTo(targetLocator, { timeout: 10000, ...(sourcePosition ? { sourcePosition } : {}), ...(targetPosition ? { targetPosition } : {}), ...(steps ? { steps } : {}) }), answerMs);
  if (target?.locatorLog?.learned && locatorLog?.learned) locatorLog.learned.to = target.locatorLog.learned.selectors[0];
  else if (locatorLog?.learned) delete locatorLog.learned;
  return { selectorUsed, locatorLog };
}

// What a drag by a distance says when the place it presses stays outside the window.
export const DRAG_OUTSIDE_WINDOW = 'The place where this drag takes hold is outside the window, also after scrolling to it, so nothing was dragged. Add a scroll step before this one that brings it into the window.';
// The size of the window the mouse moves in (the page's own, also for a step inside a frame: a
// box is measured from the window's corner). null when it cannot be known: nothing is judged then.
async function windowSizeOf(scope) {
  const top = typeof scope?.viewportSize === 'function' ? scope : typeof scope?.page === 'function' ? scope.page() : null;
  if (!top) return null;
  const set = top.viewportSize();
  if (set) return set;
  return top.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight })).catch(() => null);
}
const inWindow = (p, size) => !size || (p.x >= 0 && p.y >= 0 && p.x < size.width && p.y < size.height);

// Pixel-based: for sliders/resize handles/canvas drags that move by distance rather
// than dropping onto a target element. Recorded as a delta (deltaX, deltaY) relative to
// the drag's start point rather than absolute page coordinates — replay re-resolves the
// source element fresh via self-healing locator and applies the delta from ITS current
// position, so this survives the element having moved on the page (different viewport,
// responsive reflow) as long as the drag's relative effect still holds. Still more
// fragile than selector-based actions in general — e.g. a slider whose range is itself a
// percentage of a resized track width won't scale correctly from a fixed pixel delta.
export async function handleDragOffset(page, action, { answerMs = DRAG_ANSWER_MS } = {}) {
  const spec = JSON.parse(action.value || '{}');
  const { deltaX, deltaY } = spec;
  if (typeof deltaX !== 'number' || typeof deltaY !== 'number') {
    throw new Error('This drag does not say how far to move');
  }
  // The distance was recorded from where the person pressed (`click_point`), so the press is there
  // too; recorded without it, in the middle, as before.
  const point = dragPointOf(action.click_point);
  const pressIn = (box) => ({ x: box.x + (point ? inBox(point.x, box.width) : box.width / 2), y: box.y + (point ? inBox(point.y, box.height) : box.height / 2) });
  // The mouse presses at a place in the window, so that place has to be in it: a slider further
  // down the page is scrolled to first, as a click scrolls to what it clicks (and as Selenium's
  // drag by a distance does). Pressed outside the window, nothing takes hold and nothing moves,
  // which must not read as a drag that was done. A place already in the window is pressed where it
  // is, as before: the page is not moved.
  const { selectorUsed, locatorLog, value: start } = await firstAction(page, action, async (target) => {
    const size = await windowSizeOf(page);
    let box = await target.boundingBox();
    if (!box) return null;
    if (inWindow(pressIn(box), size)) return pressIn(box);
    await target.scrollIntoViewIfNeeded({ timeout: ACTION_TIMEOUT_MS });
    box = await target.boundingBox();
    if (!box) return null;
    if (!inWindow(pressIn(box), size)) throw new Error(DRAG_OUTSIDE_WINDOW);
    return pressIn(box);
  });
  if (!start) throw new Error('The place to take hold of has no position on the page, so it could not be dragged');
  const { x: startX, y: startY } = start;
  // A move with the button held is a drag to the browser, which a page may never let begin.
  await dragInTime(page, (async () => {
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + deltaX, startY + deltaY, { steps: 10 });
    await page.mouse.up();
  })(), answerMs);
  return { selectorUsed, locatorLog };
}

// Scroll recorded by the extension: value is JSON { x, y } (document) or, with locators,
// { left, top } of a scrollable element. Scrolling the same way the user did lets
// lazy-loaded content and scroll-triggered requests happen on replay.
// "Add step → Scroll" from desktop 1.1.39 on writes { direction, amount, by: true }: the page (or
// the element named) is scrolled by that many pixels from where it stands. Such a step stored
// without `by` keeps what every engine did with it before, the lines below: to the top.
export function scrollByOf(pos) {
  if (!pos || typeof pos !== 'object' || pos.by !== true || (pos.direction !== 'down' && pos.direction !== 'up')) return null;
  const amount = Number(pos.amount);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return pos.direction === 'up' ? -amount : amount;
}
// A scroll that says "by a distance" (`by: true`) and names no direction a page scrolls in (up or
// down) or no distance that is a number: the step fails, and says what is missing. It used to fall
// to the lines for a recorded scroll, which sent the page to the top and passed. The test page
// never writes such a step; a file changed by hand or a step made through the API can hold one.
export const SCROLL_BY_INCOMPLETE = 'This scroll has no direction (up or down) or no distance in pixels, so nothing was scrolled. Make the step again with “Add step → Scroll”.';
const saysBy = (pos) => !!pos && typeof pos === 'object' && pos.by === true;
export async function handleScroll(page, action) {
  let pos = {};
  try { pos = JSON.parse(action.value || '{}'); } catch { /* keep defaults */ }
  const hasTarget = namesElement(action);
  const by = scrollByOf(pos);
  if (by == null && saysBy(pos)) throw new Error(SCROLL_BY_INCOMPLETE);
  if (by != null) {
    if (hasTarget) {
      const { selectorUsed, locatorLog } = await firstAction(page, action, target => target.evaluate((el, top) => el.scrollBy({ top, left: 0, behavior: 'instant' }), by));
      await page.waitForTimeout(150);
      return { selectorUsed, locatorLog };
    }
    await page.evaluate((top) => window.scrollBy({ top, left: 0, behavior: 'instant' }), by);
    await page.waitForTimeout(150);
    return { selectorUsed: null };
  }
  if (hasTarget) {
    const { selectorUsed, locatorLog } = await firstAction(page, action, target => target.evaluate((el, p) => { el.scrollTop = p.top ?? p.y ?? 0; el.scrollLeft = p.left ?? p.x ?? 0; }, pos));
    await page.waitForTimeout(150);
    return { selectorUsed, locatorLog };
  }
  await page.evaluate((p) => window.scrollTo({ left: p.x ?? 0, top: p.y ?? 0, behavior: 'instant' }), pos);
  await page.waitForTimeout(150);
  return { selectorUsed: null };
}

export async function handleWait(page, action) {
  const ms = parseInt(action.value || '1000', 10);
  await page.waitForTimeout(ms);
  return { selectorUsed: null };
}


// The spot of a container to click, from where the recording's click landed in it (fractions
// of its box), or null for a control (centre: robust when its size changes) or no recording.
export async function recordedPosition(target, point) {
  if (!point || typeof point !== 'object') return null;
  const fx = Number(point.x), fy = Number(point.y);
  if (!(fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1)) return null;
  const control = await target.evaluate((el) => {
    try { return el.matches('a[href],button,input,select,textarea,label,option,summary,[role=button],[role=link],[role=menuitem],[role=tab],[role=option],[role=checkbox],[role=radio],[role=switch],[contenteditable=""],[contenteditable=true]'); } catch { return true; }
  }).catch(() => true);
  if (control) return null;
  const box = await target.boundingBox().catch(() => null);
  if (!box || !(box.width > 0 && box.height > 0)) return null;
  return { x: Math.min(Math.max(fx * box.width, 1), box.width - 1), y: Math.min(Math.max(fy * box.height, 1), box.height - 1) };
}
