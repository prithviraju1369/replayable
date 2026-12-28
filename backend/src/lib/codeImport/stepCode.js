// What a step that came from code carries (`actions.code`), wherever it goes: cleaned when
// it comes from outside (a pasted step, an export file), cut down for a reader of a run,
// and the rules about where such a step can run. Pure.
import { locatorProblems, locatorCode, locatorWords } from './format.js';
import { fingerprint } from './compile.js';
import { written } from './written.js';
import { olderThan, failsWhen, usesValueCondition, remembersStatus, plainMark5, turnedOff, checksThere, checksTag, usesWindowOrPageValue, checksScrolls, usesElementValue } from '../stepVersions.js';
import { placeNames } from '../selectorVariables.js';
import { rememberedByStep } from '../variables.js';

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const parsed = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return null; } };
const locatorsOf = (a) => [1, 2, 3, 4, 5, 6, 7].map(i => a?.[`locator_value_${i}`] ?? a?.[`locatorValue${i}`]).filter(v => typeof v === 'string' && v.trim());
const clean = (list, most, length) => (Array.isArray(list) ? list.filter(v => typeof v === 'string' && v.trim() && v.length <= length).slice(0, most) : []);

// How an action is done (engine browserSteps.js), rebuilt from what is known of it.
function howOf(h) {
  if (!isObject(h)) return null;
  const out = {};
  if (h.force === true) out.force = true;
  // A click by script: the element's own click() (engine actionHandlers.js handleClick). Without the
  // mouse, so not together with what is a mouse click's.
  else if (h.script === true) out.script = true;
  if (h.all === true) out.all = true;
  if (typeof h.at === 'string' && /^(?:top|bottom)?(?:Left|Right)?$|^(?:top|left|center|right|bottom)$/.test(h.at) && h.at) out.at = h.at;
  else if (isObject(h.at) && [h.at.x, h.at.y].every(n => Number.isFinite(n) && n >= 0 && n <= 100000)) out.at = { x: h.at.x, y: h.at.y };
  const keys = clean(h.keys, 5, 20).filter(k => /^(?:Alt|Control|ControlOrMeta|Meta|Shift)$/.test(k));
  if (keys.length) out.keys = keys;
  if (Array.isArray(h.options)) out.options = h.options.slice(0, 100).map(o => String(o).slice(0, 1000));
  // Typed over what the field holds; a drag in several moves (engine actionHandlers.js).
  if (h.existing === 'typedOver') out.existing = 'typedOver';
  // The keys of a date pressed into a date field (engine typeText).
  if (h.dateKeys === true) out.dateKeys = true;
  if (Number.isInteger(h.moves) && h.moves >= 2 && h.moves <= 100) out.moves = h.moves;
  return Object.keys(out).length ? out : null;
}

/** `code` as a step may carry it, rebuilt from what is known of it; null when there is nothing. */
export function sanitizeCode(value) {
  const c = parsed(value);
  if (!isObject(c)) return null;
  const out = {};
  if (isObject(c.locator) && !locatorProblems(c.locator, 0, true).length && JSON.stringify(c.locator).length <= 8000) {
    out.locator = c.locator;
    if (isObject(c.to) && !locatorProblems(c.to, 0, true).length && JSON.stringify(c.to).length <= 8000) out.to = c.to;
    // Made again from the locator: they are about it, and nobody else's word is taken for them.
    out.key = fingerprint([out.locator, out.to ?? null]);
    out.shown = locatorCode(out.locator).replace(/\s+/g, ' ').trim().slice(0, 200);
    const words = locatorWords(out.locator);
    if (words) out.words = words;
    if (c.always === true || JSON.stringify([out.locator, out.to ?? null]).includes('{{')) out.always = true;
    const [own] = out.always ? [] : written(out.locator);
    if (own) out.own = own;
    const learned = clean(c.learned, 7, 4000);
    if (learned.length && !out.always) out.learned = learned;
  }
  const src = clean(c.src, 6, 500);
  if (src.length) out.src = src;
  if (typeof c.note === 'string' && c.note.trim()) out.note = c.note.slice(0, 300);
  for (const k of ['strict', 'guard', 'matchCase', 'each', 'uncovered', 'exactPath', 'seen']) if (c[k] === true) out[k] = true;
  const how = howOf(c.how);
  if (how) out.how = how;
  // Says yes to a dialog no step answers (Cypress). (Failing a step on one, or on an error the page
  // throws, is the test's setting, sessions.fail_when, not a word of a step.)
  if (c.dialogs === 'accept') out.dialogs = 'accept';
  // The page may not answer 400 or more (Cypress's visit).
  if (c.status === 'ok') out.status = 'ok';
  if (Number.isInteger(c.within) && c.within >= 1000 && c.within <= 120000) out.within = c.within;
  // (That the code expects the test to fail is no part of this: it is the step's known fault, a column a
  // person can take off, lib/expectedFailure.js.)
  return Object.keys(out).length ? out : null;
}

/**
 * The same step with another answer to "which one, when several are on the page": a person
 * chooses (the test's page). `which`: 0 is the first, -1 the last, null not said. → { code, own }
 * (`own`: the same as a selector, or null), or null when the step has no such choice.
 */
export const WHICH_MAX = 99;
export function withWhich(value, which) {
  const c = parsed(value);
  if (!isObject(c) || !isObject(c.locator) || c.each === true || !(which === null || (Number.isInteger(which) && which >= -1 && which <= WHICH_MAX))) return null;
  const { nth: _was, ...locator } = c.locator;
  // One of several is picked out again on every run: what a run took of it names the one it was then.
  const code = sanitizeCode({ ...c, locator: which === null ? locator : { ...locator, nth: which }, learned: undefined, always: which !== null || c.always === true });
  return code?.locator ? { code, own: code.always && !JSON.stringify(code.locator).includes('{{') ? written(code.locator)[0] ?? null : null } : null;
}

/** What a reader of a run is told of it: how the code names the element, and where it was. */
export function codeForReader(value) {
  const c = parsed(value);
  if (!isObject(c)) return null;
  const out = {};
  for (const k of ['shown', 'words', 'note']) if (typeof c[k] === 'string' && c[k]) out[k] = c[k].slice(0, 300);
  const src = clean(c.src, 6, 500);
  if (src.length) out.src = src;
  if (c.always === true) out.always = true;
  if (c.guard === true) out.guard = true;
  return Object.keys(out).length ? out : null;
}

/** Is this step's element looked for with the code's own locator? (runner codeLocator.js `usesCode`) */
export function usesCode(action) {
  const c = action?.code;
  return isObject(c) && isObject(c.locator) && (c.always === true || !Array.isArray(c.learned) || !c.learned.length || !locatorsOf(action).length);
}

// What a run in the person's own browser cannot do: it finds elements by selectors only.
//   'first'   the step has no selectors yet: a run on a computer or in the cloud takes them
//   'never'   the step is done the way the code does it, every time: how it looks for its
//             element, stops the run, minds capitals, reads the address of a request,
//             fails on what the page answered, counts what is transparent as hidden (Cypress);
//             or it is a step the recorder's replay has no way to do (setting something in the browser,
//             a hover only the page's style shows, …: neverSays names it)
// What only a newer recorder does is not here: recorderNeeds.
// A check of the page's address, title or text that the recorder's replay does not judge: one part
// of the address, or "is not", "does not match", "is empty", "is not empty". Read from the rule
// itself (as stepVersions.js needsNewer reads it), never from the text it compares with: "Your cart
// is empty" and "part" are ordinary texts a person checks for.
const PAGE_OPS_NEVER = ['notEquals', 'notMatches', 'empty', 'notEmpty'];
function pageRuleNever(type, action) {
  if (type !== 'assert-page') return false;
  const spec = parsed(action?.value);
  return isObject(spec) && spec.what !== 'tag' && (!!spec.part || PAGE_OPS_NEVER.includes(spec.op));
}
const isWindowSize = (action) => /"windowSize"/.test(String(action?.value)) && parsed(action.value)?.do === 'windowSize';
// What the recorder's replay does not read of an element (it knows its text, field, attribute and size).
const NOT_THERE = new Set(['js', 'property', 'style']);
export function browserNeeds(action) {
  const type = action?.action_type ?? action?.actionType;
  // The size of the window is the one thing of the browser a run there can set (from recorder
  // 1.0.40: recorderNeeds); cookies, storage, the clock, the location and new tabs it cannot.
  if (type === 'browser' && isWindowSize(action)) return null;
  // The page's own scripts are out of the recorder's reach, to check (assert-browser) and to remember.
  if (type === 'remember' && NOT_THERE.has(parsed(action?.value)?.from)) return 'never';
  if (usesElementValue(action)) return 'never';
  if (['browser', 'assert-browser', 'assert-any'].includes(type) || action?.code?.how || action?.code?.status != null || action?.code?.seen === true || pageRuleNever(type, action)) return 'never';
  if (usesCode(action) && !(locatorsOf(action).length && action.code.always === true && !JSON.stringify(action.code.locator).includes('{{'))) return action.code.always === true ? 'never' : 'first';
  if (type === 'assert-element-has' || type === 'assert-list') {
    const spec = parsed(action.value);
    if (type === 'assert-element-has' && Array.isArray(spec?.rules) && spec.rules.some(r => r?.kind === 'count' && !r.selector)) return 'never';
    const coded = type === 'assert-list' ? ((spec?.items?.code && !spec.items.selector) || (Array.isArray(spec?.rules) && spec.rules.some(r => r?.by === 'code'))) : (Array.isArray(spec?.rules) ? spec.rules : []).some(r => (r?.kind === 'count' && r.code && !r.selector) || r?.native === true);
    if (coded) return 'never';
  }
  if (action?.code?.guard === true || action?.code?.matchCase === true || action?.code?.exactPath === true) return 'never';
  if (['assert-network-request', 'assert-network-not-called', 'force-response', 'download'].includes(type)) {
    const spec = parsed(action.value);
    if (spec && (spec.glob === 'code' || spec.since != null || (Array.isArray(spec.rules) && spec.rules.some(r => r?.matchCase === true && r.op === 'contains')))) return 'never';
  }
  // A field that is there whatever it holds: the recorder's replay does not judge it. (Form fields
  // sent as a form and parts left out of a scan are a newer recorder's: recorderNeeds.)
  if (type === 'api-call' || type === 'assert-network-request') {
    const spec = parsed(action.value);
    if (spec && Array.isArray(spec.checks) && spec.checks.some(c => c?.op === 'isThere')) return 'never';
  }
  // A hover that only the page's style made show (the recorder's findCssHover): a script cannot make it show.
  if (type === 'hover' && (action?.input_type ?? action?.inputType) === 'style-only') return 'never';
  return null;
}

// The oldest Replayable Recorder whose replay can do a step, or null when any can. A run in the
// person's own browser says its recorder's version in the request (BrowserRunner.start, from
// 1.0.30); a request that says none counts as RECORDER_UNSAID. Each new thing the replay learns
// is listed here with the recorder that brings it (APP-SIDE.md S2 and feature 16).
export const RECORDER_UNSAID = '1.0.29';
export const RECORDER_5 = '1.0.30';
// "Turn this step off" (runner engine/turnedOff.js, the recorder's src/replay/turnedOff.js): an older replay runs the step.
export const RECORDER_6 = '1.0.32';
// A value the run picks up on the way, in a selector (selectorVariables.js): an older replay looks for
// the letters. (Every other variable is put in here, before the recorder gets the steps.)
export const RECORDER_7 = '1.0.34';
// "Change the size of the window" (BrowserRunner `browserStep`), and a design check that names
// its own Figma file and several parts of the page (`parts`): an older replay refuses the first
// and compares one part with a file the project no longer has.
export const RECORDER_8 = '1.0.40';
// On the page at all, shown or hidden, or not (stepVersions.js checksThere): an older replay does not know the words.
export const RECORDER_9 = '1.0.44';
// A tag in the page's code (stepVersions.js checksTag).
export const RECORDER_10 = '1.0.47';
// A size against the window, "fits wholly inside the window", a size remembered (stepVersions.js usesWindowOrPageValue).
export const RECORDER_11 = '1.0.51';
// "Scrolls up and down" (stepVersions.js checksScrolls).
export const RECORDER_12 = '1.0.53';
const laterInPlace = (a, remembered) => [...placeNames(a)].some(n => remembered.has(n));
export function recorderNeeds(action) {
  const type = action?.action_type ?? action?.actionType;
  // The newest first: the sentence names the recorder that can do the whole step.
  if (turnedOff(action)) return RECORDER_6;
  if (checksScrolls(action)) return RECORDER_12;
  if (usesWindowOrPageValue(action)) return RECORDER_11;
  if (checksTag(action)) return RECORDER_10;
  if (checksThere(action)) return RECORDER_9;
  if (type === 'browser' && isWindowSize(action)) return RECORDER_8;
  if (type === 'visual-check' && Array.isArray((action?.visual_check_data ?? action?.visualCheckData)?.parts)) return RECORDER_8;
  // Form fields sent as a form (apiCallSpec.js `bodyAs`).
  if (type === 'api-call' && /"bodyAs"/.test(String(action?.value)) && parsed(action.value)?.bodyAs === 'form') return RECORDER_5;
  // Parts left out of a scan (a11yCheck.js `ignore`): an older replay scans them and fails on them.
  // Best practices (`bestPractice`): an older replay would leave them out and pass. Inside the
  // frames (`frames`): an older replay scans the top page only and passes.
  if (type === 'assert-accessible' && /"ignore"|"bestPractice"|"frames"/.test(String(action?.value))) {
    const spec = parsed(action.value);
    if ((Array.isArray(spec?.ignore) && spec.ignore.some(x => typeof x === 'string' && x.trim())) || spec?.bestPractice === true || spec?.frames === true) return RECORDER_5;
  }
  // A text compared letter for letter (elementFacts.js `exact`): an older replay drops the spaces and passes.
  if (type === 'assert-element-has' && /"exact"/.test(String(action?.value))) {
    const rules = parsed(action.value)?.rules;
    if (Array.isArray(rules) && rules.some(r => r?.kind === 'text' && r.exact === true && ['equals', 'notEquals', 'contains', 'notContains'].includes(r.op))) return RECORDER_5;
  }
  // Steps only when a remembered value is so (conditions.js `when: 'value'`), and the status a
  // call answered kept for it (apiCallSpec.js): an older replay reads such a condition as a text
  // on the page, and keeps the whole answer under the status's name.
  if (usesValueCondition(action, type) || remembersStatus(action, type)) return RECORDER_5;
  // Typed over what the field holds, where a drag took hold and let go, dropped files, "shown" a
  // person can see, a scroll by a distance: an older replay empties the field, drags middle to
  // middle, looks for a file field, calls a transparent element shown, scrolls to the top.
  if (plainMark5(action)) return RECORDER_5;
  return null;
}
/** The recorder's version as a run request says it ("1.0.30"), or null when it says none. */
export const recorderOf = (v) => (typeof v === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v) ? v : null);

// What a step that a run in the person's own browser can never do does, for the one sentence that
// refuses it (APP-SIDE.md S2). "Done the way your code does it" only of a step that came from code.
const NEVER_SAYS = {
  browser: 'sets something in the browser',
  'assert-browser': 'checks a cookie, a stored value or the tabs',
  'assert-any': 'is a check where this one or the one before is enough',
};
const PAGE_PART = { address: 'address', title: 'title', text: 'text' };
const CODE_IN_VALUE = ['assert-element-has', 'assert-list', 'assert-network-not-called', 'force-response', 'download'];
function neverSays(action) {
  const type = action?.action_type ?? action?.actionType;
  if (type === 'assert-browser' && parsed(action?.value)?.what === 'js') return 'checks a JavaScript value of the page';
  if (NEVER_SAYS[type]) return NEVER_SAYS[type];
  if (type === 'remember' && parsed(action?.value)?.from === 'js') return 'remembers a JavaScript value of the page';
  if (type === 'remember' && !action?.code) return 'saves a kind of value';
  if (usesElementValue(action)) return 'compares one element with another';
  if (type === 'hover' && (action?.input_type ?? action?.inputType) === 'style-only') return 'points at something that only the page’s style shows';
  if (isObject(action?.code)) return 'is done the way your code does it';
  // A rule a person chose on the test page.
  if (type === 'assert-page') {
    const spec = parsed(action.value) || {}, what = PAGE_PART[spec.what] || 'address';
    if (spec.what !== 'tag') {
      if (spec.part) return 'checks one part of the page’s address';
      if (spec.op === 'notEquals') return `checks that the page’s ${what} is not a given one`;
      if (spec.op === 'notMatches') return `checks that the page’s ${what} does not match a pattern`;
      if (spec.op === 'empty') return `checks that the page’s ${what} is empty`;
      if (spec.op === 'notEmpty') return `checks that the page’s ${what} is not empty`;
    }
  }
  if (type === 'api-call' || type === 'assert-network-request') return 'checks that something in an answer is there, also when it holds nothing';
  // What is left without `code` on the step is a check whose own rules say "the code's way" (counted
  // or sorted as code does, an address read as code reads it): only the import writes those.
  if (CODE_IN_VALUE.includes(type)) return 'is done the way your code does it';
  // Never said of any other step: a step a person made has no code that does it.
  return 'does something';
}
/**
 * Why a test cannot run in the person's own browser, in one family of sentences (APP-SIDE.md S2);
 * null when it can. `recorder`: the version the request said (recorderOf), null when none;
 * `failWhen`: the test's "Fail a step when the page…" (sessions.fail_when). In this order: a step
 * that browser can never do, the test's setting, a step a newer recorder does, a test from code
 * that has not been through a whole run. `steps`: the steps it is about (none for the setting).
 */
export function browserRefusal(actions, { recorder = null, failWhen = null } = {}) {
  const at = (a, i) => Number(a?.sequence ?? i + 1);
  // A step that is turned off is left out of the run: what it would need is not asked of this browser
  // (a recorder too old to leave it out is refused below).
  const list = (actions || []).map((a, i) => ({ a, n: at(a, i), needs: turnedOff(a) ? null : browserNeeds(a) })).filter(x => x.needs);
  const never = list.filter(x => x.needs === 'never');
  if (never.length) return { code: 'CODE_STEPS', steps: never.map(x => x.n), message: `Step ${never[0].n} of this test ${neverSays(never[0].a)}, which a run in your own browser cannot do. Run it on a computer with the desktop app, or in the cloud.` };
  if (failsWhen(failWhen)) return { code: 'FAIL_WHEN', steps: [], message: 'This test fails a step when the page goes wrong by itself (More settings), which a run in your own browser cannot watch for yet. Run it on a computer with the desktop app, or in the cloud.' };
  const has = recorderOf(recorder);
  const remembered = new Set((actions || []).flatMap(a => rememberedByStep(a)));
  const newer = (actions || []).map((a, i) => ({ n: at(a, i), needs: !turnedOff(a) && laterInPlace(a, remembered) ? RECORDER_7 : recorderNeeds(a) })).filter(x => x.needs && olderThan(has || RECORDER_UNSAID, x.needs));
  if (newer.length) return { code: 'RECORDER_TOO_OLD', steps: newer.map(x => x.n), needs: newer[0].needs, message: `Step ${newer[0].n} of this test needs a newer Replayable Recorder (${newer[0].needs} or newer) than the one in this Chrome${has ? ` (${has})` : ''}. Run the test on a computer with the desktop app, or in the cloud. Once the newer recorder is out, Chrome updates it by itself.` };
  if (list.length) return { code: 'CODE_FIRST_RUN', steps: list.map(x => x.n), message: 'This test came from code and has not been through a whole run yet. Run it once on a computer with the desktop app, or in the cloud: that run finds the elements, and after it the test also runs in your own browser.' };
  return null;
}

// What a run took for a step, as the platform keeps it: { selectors, frameChain, to } or null.
const HIDDEN = '«redacted»';
export function cleanLearned(learned, sanitizeFrameChain) {
  if (!isObject(learned) || typeof learned.key !== 'string') return null;
  const selectors = clean(learned.selectors, 7, 4000).filter(s => !s.includes(HIDDEN));
  if (!selectors.length) return null;
  const frames = learned.frameChain == null ? null : sanitizeFrameChain(learned.frameChain);
  // A step inside a frame nothing can find again would run on the wrong page.
  if (learned.frameChain != null && !frames) return null;
  if (frames && JSON.stringify(frames).includes(HIDDEN)) return null;
  const to = typeof learned.to === 'string' && learned.to.trim() && learned.to.length <= 4000 && !learned.to.includes(HIDDEN) ? learned.to : null;
  return { key: learned.key, selectors, frameChain: frames, to };
}
export const kindOfSelector = (s) => (s.includes(' >> ') || s.startsWith('text=') ? 'css' : s.startsWith('//') || s.startsWith('(//') || s.startsWith('/html') ? 'xpath' : s.startsWith('#') ? 'id' : s.startsWith('.') ? 'class' : 'css');
