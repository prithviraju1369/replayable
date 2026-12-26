// Can this step run at all? A step that is brought in from a file was not made by the
// recorder or the test page, so nothing has looked at it: a kind no engine knows, a check
// whose rules are not readable, a click that names no element. `problemsOfSteps` says so in
// words BEFORE the steps are stored, so an import never takes silently what would only
// fail later, in a run.
//
// This judges the SHAPE of a step, not whether it is true of a site, and it is deliberately
// no stricter than the engines: an engine's own reading of its spec is the last word.
// Nothing here touches the database.
import { KNOWN, KNOWN_LIST_RULES, NEEDS } from './stepVersions.js';
import { parseBlock, usesBlocks, MAX_BLOCK_DEPTH, MAX_UNROLLED_STEPS } from './stepBlocks.js';
import { parseRunTest } from './includedTests.js';

// Kinds that are in a stored test and in no engine: the server replaces them when a run is
// made (blocks, another test's steps), or a part of the run of its own (design checks).
const STORED_ONLY = new Set(['run-test', 'block-start', 'block-end', 'visual-check', 'spacing-check']);
// Kinds that act on, or look at, one element: without a way to find it they cannot run.
const NEEDS_ELEMENT = new Set(['click', 'dblclick', 'rightclick', 'hover', 'fill', 'select', 'check', 'upload', 'drag', 'drag-offset',
  'assert-element-visible', 'assert-element-not-visible', 'assert-element-has', 'remember', 'element']);
const ELEMENT_RULES = new Set(['class', 'attribute', 'state', 'count', 'text', 'value', 'style', 'property', 'size']);
const HEALTH_RULES = new Set(['errors', 'images', 'links', 'loadTime', 'shownTime']);
const PAGE_OPS = new Set(['equals', 'contains', 'notContains', 'matches', 'notEquals', 'notMatches', 'empty', 'notEmpty']);
const ANY_KINDS = new Set(['assert-element-visible', 'assert-element-not-visible', 'assert-element-has', 'assert-text-visible', 'assert-text-not-visible', 'assert-page', 'assert-list', 'assert-browser', 'wait-for-url']);
const COUNTED = (s) => Array.isArray(s?.rules) && s.rules.length > 0 && s.rules.every(r => r?.kind === 'count' && r.code);
export const MAX_IMPORTED_STEPS = 3000;      // one test; a run holds no more either

const typeOf = (a) => a?.action_type ?? a?.actionType ?? '';
export const locatorsOfStep = (a) => [1, 2, 3, 4, 5, 6, 7].map(i => a?.[`locator_value_${i}`] ?? a?.[`locatorValue${i}`]).filter(v => typeof v === 'string' && v.trim());
const codeLocator = (a) => !!(a?.code && typeof a.code === 'object' && a.code.locator);
const filled = (v) => v != null && String(v).trim() !== '';

function specOf(a) {
  if (a.value && typeof a.value === 'object') return a.value;
  if (!filled(a.value)) return undefined;
  try { const v = JSON.parse(a.value); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; }
}

const unreadable = 'what it holds cannot be read (it is not valid JSON)';
// kind → (action, spec) → what is wrong with it, or null. `spec` is the step's value as an
// object, undefined when it has none, null when it cannot be read.
// A tag in the page's code (runner valueCompare.js parseTagSpec).
const TAG_BARE = new Set(['present', 'absent', 'exists', 'notExists']), TAG_OPS = new Set([...TAG_BARE, 'equals', 'notEquals', 'contains', 'notContains', 'matches', 'notMatches']);
const tagProblem = (s) => (!/^[a-z][a-z0-9-]{0,60}$/i.test(String(s.tag || '')) || !TAG_OPS.has(s.op) ? 'it does not say which tag of the page to look at'
  : s.op !== 'present' && s.op !== 'absent' && !/^(?::text|:data|[a-z_@:][a-z0-9_.:@-]{0,80})$/i.test(String(s.read || '')) ? 'it does not say what of the tag to look at'
    : !TAG_BARE.has(s.op) && !filled(s.value) ? 'it does not say what the tag should have'
      : filled(s.which) && !/^(?:meta|link)$/i.test(s.tag) ? 'it names one of several tags in a way only a meta or a link tag has' : null);
// One value by its name, as the browser's console takes it (runner browserSteps.js rememberPageValue): no code, no [*].
const PAGE_VALUE = /^[\p{L}_$][\p{L}\p{N}_$]*(?:\.(?:[\p{L}_$][\p{L}\p{N}_$]*|\d+)|\[(?:\d+|"[^"\\]*"|'[^'\\]*')\])*$/u;
const isPageValue = (v) => typeof v === 'string' && v.trim().length <= 300 && PAGE_VALUE.test(v.trim());
const SIZES = new Set(['width', 'height', 'x', 'y']);
// The other element of a step (runner elementValues.js otherAction): found by its own locators, or as code wrote it.
const hasOther = (o) => (Array.isArray(o?.locatorValues) && o.locatorValues.some(filled)) || !!o?.code?.locator;
const VALUE_PARTS = { state: ['state', new Set(['shown', 'ticked', 'enabled', 'inView'])], like: ['of', new Set(['count', 'texts', 'lowest', 'highest', 'total'])] };
const valueProblem = (s) => (VALUE_PARTS[s.from] && !VALUE_PARTS[s.from][1].has(s[VALUE_PARTS[s.from][0]]) ? 'it does not say what of the element to remember' : s.from === 'gap' && !hasOther(s.other) ? 'it does not say which other element the gap is to' : null);
const SPEC_RULES = {
  'assert-element-has': (_a, s) => (Array.isArray(s?.rules) && s.rules.length > 1 && s.rules.some(r => r?.kind === 'state' && r.name === 'absent') ? 'a check that something is not on the page at all cannot check anything else about it' : !Array.isArray(s?.rules) || !s.rules.length ? 'it has no rules to check' : s.rules.some(r => !ELEMENT_RULES.has(r?.kind)) ? 'it has a rule this version does not know' : s.rules.some(r => r.against === 'element' && (!['size', 'text'].includes(r.kind) || !hasOther(r.other))) ? 'it does not say which other element to compare with' : null),
  'assert-list': (_a, s) => (Array.isArray(s?.rules) && s.rules.some(r => !KNOWN_LIST_RULES.has(r?.kind)) ? 'it has a rule this version does not know'
    : Array.isArray(s?.each) && s.each.length ? null : !filled(s?.items?.selector) && !s?.items?.code ? 'it does not say which items to look at' : null),
  'assert-page': (_a, s) => (s?.what === 'tag' ? tagProblem(s) : !['address', 'title', 'text'].includes(s?.what) || !(PAGE_OPS.has(s?.op) || ((s?.op === 'present' || s?.op === 'absent') && s.what === 'text')) || (!filled(s?.value) && !/mpty$/.test(s?.op)) ? 'it does not say what the page\'s address or title should be' : null),
  'assert-page-health': (_a, s) => (!Array.isArray(s?.rules) || !s.rules.length || s.rules.some(r => !HEALTH_RULES.has(r?.kind)) ? 'it has no rule this version knows' : null),
  'assert-compare': (_a, s) => (!s?.left || !Array.isArray(s?.right) || !s.right.length ? 'it does not say which values to compare' : null),
  'assert-network-request': (_a, s) => (!filled(s?.urlPattern) ? 'it does not say which request it is about' : null),
  'assert-network-not-called': (_a, s) => (!filled(s?.urlPattern) ? 'it does not say which request it is about' : null),
  'remember': (_a, s) => (!/^[A-Z][A-Z0-9_]*$/.test(String(s?.name || '')) ? 'it does not say under which name to remember the value' : s.from === 'js' && !isPageValue(s.js) ? 'it does not say which JavaScript value of the page to remember' : s.from === 'size' && !SIZES.has(s.size) ? 'it does not say which size to remember' : valueProblem(s)),
  'api-call': (_a, s) => (!filled(s?.url) ? 'it has no address to call' : null),
  'force-response': (_a, s) => (!filled(s?.urlPattern) ? 'it does not say which requests to answer' : null),
  'db-query': (_a, s) => (!filled(s?.query) || !filled(s?.connection) ? 'it has no query, or does not say which database to ask' : null),
  'dialog': (_a, s) => (!['alert', 'confirm', 'prompt', 'any'].includes(s?.type) ? 'it does not say which kind of dialog it answers' : null),
  'upload': (_a, s) => (!Array.isArray(s?.files) || !s.files.some(f => filled(f?.name)) ? 'it names no file' : null),
  'email': (_a, s) => (s == null ? 'it does not say which email to wait for' : null),
  'drag-offset': (_a, s) => (typeof s?.deltaX !== 'number' || typeof s?.deltaY !== 'number' ? 'it does not say how far to drag' : null),
  'switch-tab': (_a, s) => (![s?.to_tab_index, s?.tab_index, s?.tab_ordinal].some(Number.isInteger) ? 'it does not say which tab' : null),
  'close-tab': (_a, s) => (![s?.to_tab_index, s?.tab_index, s?.tab_ordinal].some(Number.isInteger) ? 'it does not say which tab' : null),
  'browser': (_a, s) => (!['setCookie', 'deleteCookies', 'setStorage', 'clearStorage', 'windowSize', 'clock', 'clockForward', 'location', 'newTab', 'reopen'].includes(s?.do) ? 'it does not say what to do with the browser' : (s.do === 'newTab' || s.do === 'reopen') && s.url != null && typeof s.url !== 'string' ? 'the address it opens is not a text' : null),
  'element': (_a, s) => (!['click', 'focus', 'blur', 'submit', 'scrollTo', 'setValue'].includes(s?.do) ? 'it does not say what to do with the element' : null),
  'assert-browser': (_a, s) => (!['cookie', 'localStorage', 'sessionStorage', 'tabs', 'js'].includes(s?.what) || (s.what !== 'tabs' && !filled(s.name)) ? 'it does not say what of the browser to look at' : null),
  'assert-any': (_a, s) => (!Array.isArray(s?.checks) || s.checks.length < 2 || s.checks.length > 8 || s.checks.some(c => !ANY_KINDS.has(c?.action_type)) ? 'it does not hold two to eight checks it knows' : s.checks.map(problemOfStep).find(Boolean) || null),
  // May be empty: the whole page, any file, the page as it is.
  'assert-accessible': () => null, 'assert-looks-same': () => null, 'download': () => null,
};

/** What is wrong with one step, in words, or null. */
export function problemOfStep(a) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) return 'it is not a step';
  const type = typeOf(a);
  if (!type) return 'it does not say what to do';
  if (type === 'condition') return 'a “condition” step exists only in a run; a test holds the start and the end of a block instead';
  if (!KNOWN.has(type) && !Object.prototype.hasOwnProperty.call(NEEDS, type) && !STORED_ONLY.has(type)) return `steps of the kind “${String(type).slice(0, 60)}” do not exist`;
  if (NEEDS_ELEMENT.has(type) && !locatorsOfStep(a).length && !codeLocator(a) && !(type === 'assert-element-has' && COUNTED(specOf(a))) && !(type === 'remember' && specOf(a)?.from === 'js')) return 'it does not say which element it is about';
  if (type === 'navigate' && !filled(a.url)) return 'it does not say which address to open';
  if (type === 'wait-for-url' && !filled(a.value) && !filled(a.url)) return 'it does not say which page to wait for';
  if ((type === 'press' || type === 'assert-url-contains' || type === 'assert-text-visible' || type === 'assert-text-not-visible') && !filled(a.value)) return type === 'press' ? 'it does not say which key to press' : 'it does not say what to look for';
  if (type === 'wait' && filled(a.value) && !(Number(a.value) >= 0)) return 'it does not say how long to wait';
  if (type === 'history' && !['back', 'forward', 'reload'].includes(a.value)) return 'it says neither back, forward nor reload';
  if (type === 'run-test' && !parseRunTest(a)?.sessionId) return 'it does not say which test\'s steps to run';
  if (SPEC_RULES[type]) {
    const spec = specOf(a);
    if (spec === null) return unreadable;
    const wrong = SPEC_RULES[type](a, spec);
    if (wrong) return wrong;
    if (type === 'assert-list' && !(Array.isArray(spec?.each) && spec.each.length) && !locatorsOfStep(a).length && !codeLocator(a) && !spec?.items?.code) return 'it does not say which element it is about';
  }
  return null;
}

// What is wrong with a list's blocks, or null: the sentences a run would refuse with
// (stepBlocks.js), found by counting, never by writing the repeats out. A file is judged
// before anybody trusts it, and a few nested repeats are a great many steps.
export function problemOfBlocks(list) {
  const stack = [{ count: 0, times: 1, at: 0 }];
  const lower = (text) => text.charAt(0).toLowerCase() + text.slice(1);
  for (const [i, a] of list.entries()) {
    const type = typeOf(a);
    const top = stack[stack.length - 1];
    if (type === 'block-start') {
      if (stack.length > MAX_BLOCK_DEPTH) return `step ${i + 1} starts a block inside a block inside a block inside a block: at most ${MAX_BLOCK_DEPTH} levels are run.`;
      let spec;
      try { spec = parseBlock({ ...a, ...Object.fromEntries(locatorsOfStep(a).map((v, k) => [`locator_value_${k + 1}`, v])) }, i + 1); }
      catch (err) { return lower(err.message); }
      stack.push({ count: 0, times: spec.kind === 'repeat' ? spec.times : spec.kind === 'while' ? spec.max : 1, at: i + 1, condition: spec.kind !== 'repeat' });
    } else if (type === 'block-end') {
      if (stack.length === 1) return `step ${i + 1} ends a block that no step before it starts. Remove it, or put the start of the block before it.`;
      const done = stack.pop();
      if (!done.count) return `the block that starts at step ${done.at} holds no steps.`;
      stack[stack.length - 1].count += (done.count + (done.condition ? 1 : 0)) * done.times;
      if (stack[stack.length - 1].count > MAX_UNROLLED_STEPS) return `with its repeats, this test has more than ${MAX_UNROLLED_STEPS} steps. Repeat fewer times, or hold fewer steps in the block.`;
    } else top.count++;
  }
  if (stack.length > 1) return `step ${stack[stack.length - 1].at} starts a block that never ends. Add an "End of block" step after the last step it should hold.`;
  return stack[0].count > MAX_UNROLLED_STEPS ? `with its repeats, this test has more than ${MAX_UNROLLED_STEPS} steps. Repeat fewer times, or hold fewer steps in the block.` : null;
}

/** Every step that could not run, and what is wrong with the list: [{ step, kind, problem }]. */
export function problemsOfSteps(actions) {
  const list = Array.isArray(actions) ? actions : [];
  const out = [];
  list.forEach((a, i) => {
    const problem = problemOfStep(a);
    if (problem) out.push({ step: i + 1, kind: String(typeOf(a) || '').slice(0, 60), problem });
  });
  if (list.length > MAX_IMPORTED_STEPS) out.push({ step: null, kind: '', problem: `it has ${list.length} steps; a test holds at most ${MAX_IMPORTED_STEPS}` });
  // Blocks have to open and close, and be of a size a run can be made of.
  else if (usesBlocks(list)) { const problem = problemOfBlocks(list); if (problem) out.push({ step: null, kind: 'block', problem }); }
  return out;
}

// The steps in the order their file numbers them, numbered 1..N again, with the numbers
// network checks carry moved along. A file that numbers two steps the same, or leaves a
// number out, is read in the order it lists them.
export function renumbered(actions) {
  const list = (Array.isArray(actions) ? actions : []).map((a, i) => ({ a, i, n: Number(a?.sequence) }));
  const ordered = list.every(x => Number.isFinite(x.n)) ? [...list].sort((x, y) => x.n - y.n || x.i - y.i) : list;
  const seen = new Map();
  ordered.forEach((x, k) => { if (Number.isFinite(x.n) && !seen.has(x.n)) seen.set(x.n, k + 1); });
  return ordered.map((x, k) => {
    const step = { ...x.a, sequence: k + 1 };
    const type = typeOf(step);
    if ((type === 'assert-network-request' || type === 'assert-network-not-called') && typeof step.value === 'string' && step.value.includes('anchorStep')) {
      try {
        const spec = JSON.parse(step.value);
        const moved = seen.get(Number(spec.anchorStep));
        if (spec.anchorStep != null && moved != null && moved !== spec.anchorStep) step.value = JSON.stringify({ ...spec, anchorStep: moved });
      } catch { /* said by problemOfStep */ }
    }
    return step;
  });
}
