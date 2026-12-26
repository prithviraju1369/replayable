// Which desktop app a test needs. The app carries the test engine, so a step the engine
// learned later cannot run on an older app. A worker of the desktop app says its version
// (`workers.version`) from 1.1.32; an older one always said 1.0.0, so it counts as older
// than anything listed here, and nothing before 1.1.32 may be listed (a 1.1.31 that can do
// a step must never be refused it). Command-line runners are not held to this.
//
// When the engine learns a new kind of step or rule: name it here with the desktop version
// that brings it, in the same change. stepVersions.test.js fails when a kind is in neither
// KNOWN nor NEEDS.
import { mayBeErrorPage } from './failWhen.js';
import { placeNames } from './selectorVariables.js';

export const FIRST_REPORTED = '1.1.32';

export const KNOWN = new Set([
  'navigate', 'condition', 'download', 'api-call', 'force-response', 'db-query', 'assert-looks-same', 'email', 'set-offline', 'click', 'fill', 'select',
  'wait', 'scroll', 'drag', 'drag-offset', 'remember', 'press', 'hover', 'dblclick', 'rightclick', 'check', 'upload', 'dialog', 'wait-for-url',
  'storage-snapshot', 'switch-tab', 'close-tab', 'assert-element-visible', 'assert-element-not-visible', 'assert-element-has', 'assert-accessible',
  'assert-text-visible', 'assert-text-not-visible', 'assert-url-contains', 'assert-page', 'assert-list', 'assert-page-health', 'assert-compare',
  'assert-network-request', 'assert-network-not-called', 'assert-cookie', 'assert-storage',
]);
export const KNOWN_LIST_RULES = new Set(['sorted', 'every', 'none', 'some', 'unique', 'count', 'row', 'sequence', 'exact', 'same', 'sum', 'total', 'pair']);

// Step kind → desktop version; 'assert-list:<rule kind>' for a rule of a Values step.
export const NEEDS = {
  history: '1.1.34',
  // 2026-12-01: what the tests of public repositories do (runner engine/browserSteps.js).
  browser: '1.1.37', element: '1.1.37', 'assert-browser': '1.1.37', 'assert-any': '1.1.37',
};
// What a step of a known kind holds that an older engine does not know: a page loaded again
// although it is open (runner actionHandlers LOADS_AGAIN).
export const RELOAD_APP = '1.1.34';
export const LOADS_AGAIN = new Set(['reload', 'fresh']);
// A step that came from code (lib/codeImport): looked for with the code's own locator, or a
// check that is as strict as code is. An engine from before would compare something else.
export const CODE_APP = '1.1.35';
// What the engine learned after that: only a test that uses it needs the newer app. (On 2026-11-30
// every test from code was held to it, and a computer that could run them was passed over.)
export const CODE_APP_2 = '1.1.36';
function needsCodeEngine2(a) {
  const c = a?.code && typeof a.code === 'object' ? a.code : null;
  if (c && (c.uncovered === true || c.exactPath === true)) return true;
  if (typeof a?.value !== 'string' || !/"native"|"by"/.test(a.value)) return false;
  let spec;
  try { spec = JSON.parse(a.value) || {}; } catch { return false; }
  return [...(Array.isArray(spec.rules) ? spec.rules : []), ...(Array.isArray(spec.checks) ? spec.checks : [])].some(r => r?.native === true || r?.by === 'code');
}
export const OPENABLE_APP = '1.1.34';
const strict = (r) => !!r && (r.matchCase === true || r.op === 'notEquals' || r.of === 'content' || r.of === 'raw' || r.of === 'resolved' || r.native === true || r.by === 'code' || !!r.code || (r.kind === 'attribute' && r.op === 'matches'));
function needsCodeEngine(a, type) {
  const c = a?.code && typeof a.code === 'object' ? a.code : null;
  if (c?.locator && (c.always === true || !Array.isArray(c.learned) || !c.learned.length)) return true;
  if (c && type === 'assert-text-not-visible') return true;
  // Stops the run when it fails, minds capitals, says yes to dialogs: an older engine does none of it.
  if (c && (c.guard === true || c.matchCase === true || c.dialogs || c.uncovered === true || c.exactPath === true)) return true;
  if (!['assert-network-request', 'assert-network-not-called', 'force-response', 'download', 'assert-element-has', 'assert-list', 'assert-page', 'remember', 'dialog', 'db-query', 'email'].includes(type) || typeof a.value !== 'string') return false;
  let spec;
  try { spec = JSON.parse(a.value) || {}; } catch { return false; }
  if (['assert-network-request', 'assert-network-not-called', 'force-response'].includes(type)) return spec.glob === 'code' || spec.since != null || spec.answered === true;
  if (type === 'dialog') return spec.type === 'any' || spec.says != null;
  if (type === 'remember') return spec.from === 'content' || spec.from === 'raw' || spec.of === 'resolved';
  return strict(spec) || !!spec.read || !!spec.items?.code || [...(Array.isArray(spec.rules) ? spec.rules : []), ...(Array.isArray(spec.checks) ? spec.checks : [])].some(strict);
}

// 1.1.37: more to look at and more ways to act (runner engine/elementFacts.js, browserSteps.js).
export const CODE_APP_3 = '1.1.37';
const locatorHas = (l, fields) => !!l && typeof l === 'object' && (fields.some(f => l[f] != null) || ['in', 'has', 'hasNot', 'or', 'frame'].some(f => locatorHas(l[f], fields)));
const NEW_IN_LOCATORS = ['hasNot', 'hasNotText', 'or', 'checked', 'pressed', 'expanded', 'selected', 'disabled', 'level', 'prefer'];
const OLD_STYLES = new Set(['color', 'background-color', 'border-top-color', 'font-size', 'font-weight', 'font-style', 'text-decoration-line', 'text-align', 'opacity']);
function needsNewer(a, type) {
  const c = a?.code && typeof a.code === 'object' ? a.code : null;
  if (c?.how || locatorHas(c?.locator, NEW_IN_LOCATORS) || locatorHas(c?.to, NEW_IN_LOCATORS)) return true;
  if (type === 'select' && typeof a?.value === 'string' && /^\s*\[\s*(?:"|\])/.test(a.value)) return true;
  if (typeof a?.value !== 'string' || !['assert-element-has', 'assert-page', 'assert-list', 'remember', 'dialog', 'upload'].includes(type)) return false;
  let s;
  try { s = JSON.parse(a.value) || {}; } catch { return false; }
  if (type === 'assert-page') return s.part != null || ['notEquals', 'notMatches', 'empty', 'notEmpty'].includes(s.op);
  if (type === 'remember') return ['count', 'style', 'property'].includes(s.from);
  if (type === 'dialog') return s.saysAll === true;
  if (type === 'upload') return Array.isArray(s.files) && s.files.some(f => f?.text != null || f?.base64 != null);
  if (type === 'assert-list') return locatorHas(s.items?.code, NEW_IN_LOCATORS);
  return Array.isArray(s.rules) && s.rules.some(r => r?.kind === 'property' || r?.kind === 'size' || (r?.kind === 'state' && /nView$/.test(String(r.name))) || (r?.kind === 'attribute' && /^not(?:Equals|Contains)$/.test(String(r.op))) || (r?.kind === 'style' && (r.op === 'notEquals' || !OLD_STYLES.has(r.name)))
    || (r?.kind === 'count' && (['gt', 'lt', 'notEquals'].includes(r.op) || typeof r.value === 'string' || locatorHas(r.code, NEW_IN_LOCATORS))));
}

// 1.1.38: what the public suites of 2026-12-04 needed. Only a step that uses it needs this app.
// One desktop release carries all of it, so one version for every clause below.
export const CODE_APP_4 = '1.1.38';
function needsNewer4(a, type) {
  return needsApi4(a, type) || needsHabits4(a, type) || needsEarly4(a, type);
}
function needsApi4(a, type) {
  if (typeof a?.value !== 'string' || !['api-call', 'assert-network-request'].includes(type) || !/"bodyAs"|"isThere"/.test(a.value)) return false;
  let s;
  try { s = JSON.parse(a.value) || {}; } catch { return false; }
  // An API step: form fields sent as a form (runner apiCallSpec.js), a field that is there whatever
  // it holds (networkAssertEvaluator.js `isThere`), also in a request check.
  return (type === 'api-call' && s.bodyAs === 'form') || (Array.isArray(s.checks) && s.checks.some(c => c?.op === 'isThere'));
}
// What the code's framework does that 1.1.37 reads as nothing: it would empty a field
// before typing over its text (`how.existing`), set a date written otherwise in one go and fail
// (`how.dateKeys`), drag in one move to the middle of the target (`how.moves`, `how.at` of a drag)
// and pass on a page that answered 404 (`status`, Cypress's visit).
function needsHabits4(a, type) {
  const c = a?.code && typeof a.code === 'object' ? a.code : null;
  if (!c) return false;
  const h = c.how && typeof c.how === 'object' ? c.how : null;
  return c.status != null || !!(h && (h.existing != null || h.dateKeys != null || h.moves != null || (type === 'drag' && h.at != null)));
}
// A value stored before the first page (runner engine/browserSteps.js openWithKept).
function needsEarly4(a, type) {
  if (type !== 'browser' || typeof a?.value !== 'string' || !a.value.includes('"early"')) return false;
  let s;
  try { s = JSON.parse(a.value) || {}; } catch { return false; }
  // The mark on any other browser step (its kind changed in the dialog) means nothing.
  return s.early === true && (s.do === 'setStorage' || s.do === 'clearStorage');
}

// 1.1.39: what the public suites of 2026-12-04 needed, second part. Only a step that uses it needs
// this app; one desktop release carries all of it, so one version for every clause below.
export const CODE_APP_5 = '1.1.39';
function needsNewer5(a, type) {
  return needsShown5(a, type) || needsPictures5(a, type) || needsDateOnly5(a, type) || needsValueConditions5(a, type)
    || needsTypedOver5(a, type) || needsDragPoints5(a, type) || needsDropped5(a, type) || needsScrollBy5(a, type);
}
// "Shown" means a person can see it: what is transparent (opacity 0, or inside something that is)
// is hidden. One meaning, two fields: a step from code says `code.seen` (runner engine/codeLocator.js
// `transparent`), a recorded or edited check its rule's `seen` (engine/elementFacts.js `facts.seen`).
// 1.1.38 would take the step and call a transparent element shown. Also as one check of an
// "Either … or …", which the engine runs with its own code.
const seenRule = (r) => r?.kind === 'state' && (r.name === 'visible' || r.name === 'hidden') && r.seen === true;
function rulesSay(type, value, said) {
  if (type !== 'assert-element-has' || value == null) return false;
  let s = value;
  if (typeof value === 'string') { if (!value.includes('"seen"')) return false; try { s = JSON.parse(value) || {}; } catch { return false; } }
  return Array.isArray(s?.rules) && s.rules.some(said);
}
function needsShown5(a, type) {
  if (a?.code?.seen === true || rulesSay(type, a?.value, seenRule)) return true;
  // A check's own value inside is JSON text in JSON, so its quotes are escaped: look for the word alone.
  if (type !== 'assert-any' || typeof a?.value !== 'string' || !a.value.includes('seen')) return false;
  let s;
  try { s = JSON.parse(a.value) || {}; } catch { return false; }
  return Array.isArray(s.checks) && s.checks.some(c => c?.code?.seen === true || rulesSay(c?.action_type, c?.value, seenRule));
}
// A fill typed key by key over what the field holds (runner actionHandlers.js handleFill): 1.1.38
// empties the field first. Only together with `typed`, as the engine reads it.
function needsTypedOver5(a, type) {
  return type === 'fill' && a?.typed === true && (a.typed_over === true || a.typedOver === true);
}
// Where a drag took hold and let go (`click_point` on a drag, its `to`; the press on a drag by a
// distance): 1.1.38 takes hold in the middle and lets go in the middle.
function needsDragPoints5(a, type) {
  if (type !== 'drag' && type !== 'drag-offset') return false;
  const p = typeof a?.click_point === 'string' ? (() => { try { return JSON.parse(a.click_point); } catch { return null; } })() : a?.click_point ?? a?.clickPoint;
  return !!p && typeof p === 'object' && Number(p.x) >= 0 && Number(p.x) <= 1 && Number(p.y) >= 0 && Number(p.y) <= 1;
}
// Files dropped onto the page (`dropped` in an upload's value): 1.1.38 looks for a file field to
// put them in, which a drop area is not.
function needsDropped5(a, type) {
  if (type !== 'upload' || typeof a?.value !== 'string' || !a.value.includes('"dropped"')) return false;
  try { return (JSON.parse(a.value) || {}).dropped === true; } catch { return false; }
}
// "Add step → Scroll" by a distance from where the page stands (`by`, written from 1.1.39's release):
// 1.1.38 scrolls to the top. A scroll stored without the mark does what it did, everywhere.
function needsScrollBy5(a, type) {
  if (type !== 'scroll' || typeof a?.value !== 'string' || !a.value.includes('"by"')) return false;
  try { return (JSON.parse(a.value) || {}).by === true; } catch { return false; }
}
/**
 * Of the marks above, those a recording holds in plain step fields (never `code`), which the
 * recorder's own replay learns in 1.0.30 (APP-SIDE.md 10 and 12): typed over, where a drag took hold
 * and let go, dropped files, "shown" a person can see, a scroll by a distance.
 * lib/codeImport/stepCode.js recorderNeeds asks this, so both lists are one.
 */
export function plainMark5(a) {
  const type = a?.action_type ?? a?.actionType;
  return needsTypedOver5(a, type) || needsDragPoints5(a, type) || needsDropped5(a, type) || rulesSay(type, a?.value, seenRule) || needsScrollBy5(a, type);
}
// A picture or a scan as the code takes it, or as a person set it on the test page (runner engine
// looksSame.js, assertHandlers.js assertAccessible, a11yCheck.js): 1.1.38 would take the window's
// picture instead of the page from top to bottom, compare at its own level instead of the share
// chosen, scan the parts left out, and leave out the best practices asked for.
function needsPictures5(a, type) {
  if (typeof a?.value !== 'string' || !['assert-looks-same', 'assert-accessible'].includes(type) || !/"whole"|"mayDiffer"|"ignore"|"bestPractice"/.test(a.value)) return false;
  let s;
  try { s = JSON.parse(a.value) || {}; } catch { return false; }
  if (type === 'assert-accessible') return (Array.isArray(s.ignore) && s.ignore.some(x => typeof x === 'string' && x.trim())) || s.bestPractice === true;
  const share = s.mayDiffer?.share;
  return s.whole === true || (typeof share === 'number' && share >= 0 && share < 0.5);
}
// Only the page's date stands still and its timers go on (runner engine/browserSteps.js): 1.1.38
// reads the clock step without the word and stops the whole clock, timers too.
function needsDateOnly5(a, type) {
  if (type !== 'browser' || typeof a?.value !== 'string' || !a.value.includes('"only"')) return false;
  let s;
  try { s = JSON.parse(a.value) || {}; } catch { return false; }
  return s.do === 'clock' && s.only === 'date';
}

// Steps only when a value is so (runner engine/conditions.js `when: 'value'`, apiCallSpec.js
// rememberFromApi `field: 'status'`): 1.1.38 fails such a condition and skips its block, and keeps
// the whole answer under the name of a remembered status. A block of a test (`block-start`) and
// the `condition` a run has in its place both count.
export function usesValueCondition(a, type = a?.action_type ?? a?.actionType) {
  if ((type !== 'condition' && type !== 'block-start') || typeof a?.value !== 'string' || !a.value.includes('"value"')) return false;
  let s;
  try { s = JSON.parse(a.value) || {}; } catch { return false; }
  return s.when === 'value';
}
export function remembersStatus(a, type = a?.action_type ?? a?.actionType) {
  if (type !== 'api-call' || typeof a?.value !== 'string' || !a.value.includes('"status"')) return false;
  let s;
  try { s = JSON.parse(a.value) || {}; } catch { return false; }
  return Array.isArray(s.remember) && s.remember.some(r => r?.field === 'status');
}
function needsValueConditions5(a, type) {
  return usesValueCondition(a, type) || remembersStatus(a, type);
}

// 1.1.40: what the review of 2026-12-06 found. Only a step that uses it needs this app; one desktop
// release carries all of it, so one version for every clause below.
export const CODE_APP_6 = '1.1.40';
function needsNewer6(a, type, { failWhen = null } = {}) {
  return needsErrorPageWord6(a, type, failWhen) || needsScriptClick6(a, type) || needsFrames6(a, type) || needsExactText6(a, type);
}
// A text compared letter for letter, spaces and line breaks as they are (`exact: true` on a text rule,
// runner elementFacts.js): 1.1.39 reads the rule without the word, drops the spaces and passes.
function needsExactText6(a, type) {
  if (type !== 'assert-element-has' || typeof a?.value !== 'string' || !/"exact"/.test(a.value)) return false;
  try { const rules = (JSON.parse(a.value) || {}).rules; return Array.isArray(rules) && rules.some(r => r && r.kind === 'text' && r.exact === true && ['equals', 'notEquals', 'contains', 'notContains'].includes(r.op)); } catch { return false; }
}
// A scan that also looks inside the frames of the page (`frames: true`, runner a11yCheck.js): 1.1.39
// reads the step without the word, scans the top page only, and passes where a frame holds the problem.
function needsFrames6(a, type) {
  if (type !== 'assert-accessible' || typeof a?.value !== 'string' || !/"frames"/.test(a.value)) return false;
  try { return (JSON.parse(a.value) || {}).frames === true; } catch { return false; }
}
// A "Go to" that says its page may be an error page (lib/failWhen.js mayBeErrorPage; the step's details,
// and the import of a visit the code allows any answer for): 1.1.39 does not know the words, and fails
// the step for the answer where a rule does: the test's box "shows an error page" (`failWhen`), or the
// visit's own rule of a test from Cypress (`code.status`). Where neither rule is, any app does the same.
function needsErrorPageWord6(a, type, failWhen) {
  return type === 'navigate' && mayBeErrorPage(a) && (a?.code?.status === 'ok' || failWhen?.errorPage === true);
}
// A click the code makes by script (`code.how.script`, runner actionHandlers.js handleClick: the
// element's own click()): 1.1.39 reads the step without the word and clicks with the mouse, which
// waits for an element nothing covers and fails where the code's click goes through.
function needsScriptClick6(a, type) {
  const h = a?.code && typeof a.code === 'object' && a.code.how && typeof a.code.how === 'object' ? a.code.how : null;
  return type === 'click' && !!h && h.script === true;
}

// 1.1.41: "Turn this step off" (the test page's step menu; `turned_off` on the step, runner
// engine/turnedOff.js): the engine leaves the step out and says so. 1.1.40 does not know the word and
// would RUN the step, so a test that has such a step goes to a computer whose app is new enough, or to
// the cloud. The recorder's own replay learns it in 1.0.32 (lib/codeImport/stepCode.js recorderNeeds).
export const TURNED_OFF_APP = '1.1.41';
export const turnedOff = (a) => !!a && (a.turned_off === true || a.turnedOff === true) && (a.action_type ?? a.actionType) !== 'condition';

// 1.1.47: a variable in what a step looks for ({{DAY}} in a selector, in the frame it is in, in the
// headers of one "Go to"; runner engine/selectorVariables.js). 1.1.46 looks for the letters "{{DAY}}",
// finds nothing, and goes by the step's other selectors: the element of the day it was recorded.
// Read from the steps as they are WRITTEN: with their values in, nothing of it is left to see.
export const SELECTOR_VARIABLES_APP = '1.1.47';
export const variableInPlace = (a) => placeNames(a).size > 0;

// 1.1.48: a design check that names its own Figma file and the parts of the page it is shown by
// (`parts`; runner engine/visualChecker.js). 1.1.47 would compare the first part only, with the
// file the project once had, and FAIL the test on a difference the new report only says.
export const DESIGN_PARTS_APP = '1.1.48';
export const designWithParts = (a) => (a?.action_type ?? a?.actionType) === 'visual-check' && Array.isArray((a.visual_check_data ?? a.visualCheckData)?.parts);

// 1.1.49: the browser closed and opened again (runner engine/browserSteps.js reopen). 1.1.48 does not know
// the step and fails it.
export const REOPEN_APP = '1.1.49';
export function reopensBrowser(a) {
  if ((a?.action_type ?? a?.actionType) !== 'browser') return false;
  try { return (typeof a.value === 'string' ? JSON.parse(a.value) : a.value)?.do === 'reopen'; } catch { return false; }
}

// 1.1.50: a JavaScript value of the page (`what: 'js'`, runner engine/browserSteps.js assertPageValue), also
// as one check of an "Either … or …". 1.1.49 says it does not know what to look at, and fails the step.
export const PAGE_VALUE_APP = '1.1.50';
export function looksAtPageValue(a) {
  const type = a?.action_type ?? a?.actionType;
  if (type !== 'assert-browser' && type !== 'assert-any') return false;
  let s;
  try { s = typeof a.value === 'string' ? JSON.parse(a.value) : a.value; } catch { return false; }
  return type === 'assert-browser' ? s?.what === 'js' : Array.isArray(s?.checks) && s.checks.some(looksAtPageValue);
}

// 1.1.51: is it on the page at all, shown or hidden, or not: of an element (rule states `present`, `absent`, runner elementFacts.js) and of a
// text (`assert-page` { what: 'text', op: 'present' | 'absent' }, valueCompare.js), also as one check of an "Either …
// or …". 1.1.50 does not know the words, and fails the step.
const THERE = new Set(['present', 'absent']);
export const THERE_APP = '1.1.51';
export function checksThere(a) {
  const type = a?.action_type ?? a?.actionType;
  if (!['assert-element-has', 'assert-page', 'assert-any'].includes(type)) return false;
  let s;
  try { s = typeof a.value === 'string' ? JSON.parse(a.value) : a.value; } catch { return false; }
  if (type === 'assert-any') return Array.isArray(s?.checks) && s.checks.some(checksThere);
  return type === 'assert-page' ? s?.what === 'text' && THERE.has(s.op) : Array.isArray(s?.rules) && s.rules.some(r => r?.kind === 'state' && THERE.has(r.name));
}

// 1.1.53: a tag in the page's code (`assert-page` { what: 'tag' }, runner valueCompare.js), also as one check of
// an "Either … or …". 1.1.52 says it does not know what the check is about, and fails the step.
export const TAG_APP = '1.1.53';
export function checksTag(a) {
  const type = a?.action_type ?? a?.actionType;
  if (type !== 'assert-page' && type !== 'assert-any') return false;
  let s;
  try { s = typeof a.value === 'string' ? JSON.parse(a.value) : a.value; } catch { return false; }
  return type === 'assert-any' ? Array.isArray(s?.checks) && s.checks.some(checksTag) : s?.what === 'tag';
}

// 1.1.57: a size set against the window (`against`) and "fits wholly inside the window" (runner elementFacts.js), and a value
// remembered from an element's size or from the page's own scripts (browserSteps.js rememberPageValue). 1.1.56 compares with
// nothing, does not know the state, and keeps an element's text in place of the value.
export const WINDOW_APP = '1.1.57';
const newRule = (r) => (r?.kind === 'size' && r.against != null) || (r?.kind === 'state' && r.name === 'wholeInView');
export function usesWindowOrPageValue(a) {
  const type = a?.action_type ?? a?.actionType;
  if (!['assert-element-has', 'assert-any', 'remember'].includes(type)) return false;
  let s;
  try { s = typeof a.value === 'string' ? JSON.parse(a.value) : a.value; } catch { return false; }
  if (type === 'remember') return s?.from === 'js' || s?.from === 'size';
  return type === 'assert-any' ? Array.isArray(s?.checks) && s.checks.some(usesWindowOrPageValue) : Array.isArray(s?.rules) && s.rules.some(newRule);
}

// 1.1.58: a value of the ones like an element, yes or no, a gap, a time (runner elementValues.js), and a rule set against
// another element. 1.1.57 keeps the element's text in place of the value, and compares with nothing.
export const VALUES_APP = '1.1.58';
const NEW_VALUES = new Set(['state', 'like', 'gap', 'time']);
export function usesElementValue(a) {
  const type = a?.action_type ?? a?.actionType;
  if (!['assert-element-has', 'assert-any', 'remember'].includes(type)) return false;
  let s;
  try { s = typeof a.value === 'string' ? JSON.parse(a.value) : a.value; } catch { return false; }
  if (type === 'remember') return NEW_VALUES.has(s?.from);
  return type === 'assert-any' ? Array.isArray(s?.checks) && s.checks.some(usesElementValue) : Array.isArray(s?.rules) && s.rules.some(r => r?.against === 'element');
}

// 1.1.59: "scrolls up and down" and "does not scroll" (runner elementFacts.js). 1.1.58 says the state is unknown, and fails.
export const SCROLLS_APP = '1.1.59';
const SCROLLS = new Set(['scrolls', 'notScrolls']);
export function checksScrolls(a) {
  const type = a?.action_type ?? a?.actionType;
  if (type !== 'assert-element-has' && type !== 'assert-any') return false;
  let s;
  try { s = typeof a.value === 'string' ? JSON.parse(a.value) : a.value; } catch { return false; }
  return type === 'assert-any' ? Array.isArray(s?.checks) && s.checks.some(checksScrolls) : Array.isArray(s?.rules) && s.rules.some(r => r?.kind === 'state' && SCROLLS.has(r.name));
}

const parts = (v) => (/^\d+\.\d+\.\d+$/.test(String(v || '')) ? String(v).split('.').map(Number) : null);
export function olderThan(a, b) {
  const x = parts(a) || [0, 0, 0], y = parts(b);
  if (!y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
}

/**
 * The oldest desktop app that can do every step, or null when any can. `filled`: the steps have their
 * known values in them. `failWhen`: the "Fail a step when the page…" of the test being run, for the one
 * step that reads differently with it (needsNewer6).
 */
export function neededApp(actions, needs = NEEDS, { filled = false, failWhen = null } = {}) {
  let need = null;
  const take = (v) => { if (v && (!need || olderThan(need, v))) need = v; };
  for (const a of actions || []) {
    const type = a?.action_type || a?.actionType;
    take(needs[type]);
    if (type === 'navigate' && LOADS_AGAIN.has(a.value)) take(RELOAD_APP);
    // An address the run only learns on the way (a remembered value): an app from before 1.1.34
    // does not refuse one that is not a web page (runner openableAddress.js). Only of steps
    // whose known values are filled in: {{BASE_URL}}/cart is an address by then.
    if (filled && type === 'navigate' && /^[\u0000-\u0020]*\{\{/.test(String(a.url ?? ''))) take(OPENABLE_APP);
    if (needsCodeEngine(a, type)) take(CODE_APP);
    if (needsCodeEngine2(a)) take(CODE_APP_2);
    if (needsNewer(a, type)) take(CODE_APP_3);
    if (needsNewer4(a, type)) take(CODE_APP_4);
    if (needsNewer5(a, type)) take(CODE_APP_5);
    if (needsNewer6(a, type, { failWhen })) take(CODE_APP_6);
    if (turnedOff(a)) take(TURNED_OFF_APP);
    else if (variableInPlace(a)) take(SELECTOR_VARIABLES_APP);
    if (!turnedOff(a) && designWithParts(a)) take(DESIGN_PARTS_APP);
    if (!turnedOff(a) && reopensBrowser(a)) take(REOPEN_APP);
    if (!turnedOff(a) && looksAtPageValue(a)) take(PAGE_VALUE_APP);
    if (!turnedOff(a) && checksThere(a)) take(THERE_APP);
    if (!turnedOff(a) && checksTag(a)) take(TAG_APP);
    if (!turnedOff(a) && usesWindowOrPageValue(a)) take(WINDOW_APP);
    if (!turnedOff(a) && usesElementValue(a)) take(VALUES_APP);
    if (!turnedOff(a) && checksScrolls(a)) take(SCROLLS_APP);
    if (type === 'assert-list') {
      let spec = {};
      try { spec = JSON.parse(a.value) || {}; } catch { /* the engine says so */ }
      for (const r of Array.isArray(spec.rules) ? spec.rules : []) take(needs[`assert-list:${r?.kind}`]);
    }
  }
  return need;
}

/** Does the test's "Fail a step when the page…" (`sessions.fail_when`, More settings) watch anything? A key saved as false, or missing, is off.
 *  (What the page does by itself is the TEST's setting, never a mark on a step: a test from code gets it
 *  from the import, lib/codeImport/compile.js failWhenOf.) */
export const failsWhen = (failWhen) => !!failWhen && typeof failWhen === 'object' && !Array.isArray(failWhen) && Object.values(failWhen).some(v => v === true);

/**
 * The oldest desktop app that can run a test: what its steps need (neededApp), raised to
 * CODE_APP_5 when the test fails a step when the page goes wrong by itself (a true key of its
 * `fail_when`; the engine of 1.1.38 would not watch). The one rule of both places that pick a
 * computer: the test page's "where it runs" (GET /run-route) and sending a run out (dispatchRun).
 */
export function neededAppFor(actions, { failWhen = null, filled = false, written = null } = {}) {
  let need = neededApp(actions, NEEDS, { filled, failWhen });
  // `written`: the same steps before their values were put in.
  if ((written || []).some(a => !turnedOff(a) && variableInPlace(a)) && (!need || olderThan(need, SELECTOR_VARIABLES_APP))) need = SELECTOR_VARIABLES_APP;
  return failsWhen(failWhen) && (!need || olderThan(need, CODE_APP_5)) ? CODE_APP_5 : need;
}

/** Is this computer's app too old for a run that needs `minApp`? jobService.newEnoughSql says the same. */
export const tooOldFor = (computer, minApp) => !!minApp && computer.kind === 'desktop' && olderThan(computer.version, minApp);
