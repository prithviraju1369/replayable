// The file a coding agent writes when it brings a codebase's tests over ("replayable-
// migration/1"): what may be in it, how it is read, and what is wrong with one that is not
// right, in words an agent (and the person beside it) can act on.
//
// One meaning in three places: the platform reads an uploaded file with this, the checker
// in the kit the agent runs (frontend/public/migrate/check.mjs) is made from it, and the
// instructions name exactly what is here (scripts/build-migration-kit.mjs; a test fails
// when the kit is stale). It imports nothing and touches nothing but its arguments.
//
// The rule behind the format: the agent says what a test MEANS, in the code's own terms
// (its locators included). It does not decide how Replayable finds an element: that is
// read from the real page the first time the test runs.

export const FORMAT = 'replayable-migration/1';
// Which habits of the code's framework a run keeps for a file that was checked with this kit: the
// checker writes it into the account ("habits"), and only a file that says it is compiled with
// them (compile.js habitsOf). 1: a page that answers 400 or more fails Cypress's visit, which a
// file of an earlier kit could not turn off ("status": "any" on an "open" was not a word yet); and
// the keys of a date written otherwise are pressed into a date field (not by Cypress), where a
// step saved before failed. 2: what the page does by itself fails a step where the framework
// fails the test for it: a dialog no line answers (WebDriver), an error the page throws and
// nothing catches (Cypress, unless { "pageErrors": "ignore" }, not a word before). 3: what Cypress's
// be.visible / not.be.visible look at: what is transparent, or inside what is, is hidden (and looked
// for the code's way every time); a file of an earlier kit keeps the steps and the fingerprint it had,
// so an unchanged file uploaded again reads "the same as before". 4 (the review of 2026-12-06): an
// "open" that says "status": "any" (the code opens an error page on purpose: Cypress's
// failOnStatusCode: false) says so on its step, "This page may be an error page" (lib/failWhen.js
// mayBeErrorPage), so that the test's box "shows an error page" does not fail the very visit the code
// allows; what is transparent is hidden for WebDriver's isDisplayed too (Selenium, WebdriverIO,
// Capybara…); Cypress's request fails on 400 and above also beside rules about its answer, unless the
// step says "status": "any" (not a word on a call before); and a piece that opens a test's first page
// stays in a test that stores a value before it (shared, the value went to no page); and an axe scan
// looks inside the frames of the page, as the code's does (not Cypress's; "frames" says otherwise).
// (A word of the same day, no habit: "exactSpaces" on a check "text", compared letter for letter.)
// A file of an earlier kit keeps the steps it had.
export const HABITS = 4;

export const LIMITS = {
  tests: 2000,          // after rows are written out
  steps: 3000,          // of one test, written out (a run holds no more either)
  allSteps: 200000,
  depth: 12,            // pieces inside pieces, groups inside groups
  rows: 200,            // of one test
  keys: 100,            // of one row, and of what a piece is given
  text: 20000,          // any one text, before and after parameters are filled in
  written: 40000000,    // characters of all tests together, written out
  problems: 200,        // said; the rest is counted
};

// ── What a file is made of ───────────────────────────────────────────────────

// How an element is named: exactly one of these, then any of the refinements.
export const LOCATOR_BASES = ['css', 'xpath', 'testId', 'role', 'label', 'placeholder', 'text', 'alt', 'title'];
export const LOCATOR_REFINEMENTS = ['attr', 'name', 'exact', 'in', 'has', 'hasText', 'nth', 'visible', 'frame', 'hasNot', 'hasNotText', 'or', 'checked', 'pressed', 'expanded', 'selected', 'disabled', 'level'];
// Those whose value may be a pattern ({ "pattern": "^Save", "ignoreCase": true }) instead of a text.
const PATTERN_FIELDS = new Set(['name', 'label', 'placeholder', 'text', 'alt', 'title', 'hasText', 'hasNotText']);

export const ACTIONS = ['open', 'reload', 'back', 'forward', 'click', 'doubleClick', 'rightClick', 'hover', 'type', 'choose', 'tick', 'untick', 'press', 'upload', 'drag', 'scroll',
  'waitForAddress', 'dialog', 'switchTab', 'closeTab', 'pause', 'goOffline', 'goOnline', 'remember', 'call', 'answer', 'failRequests', 'stopAnswering', 'database',
  'focus', 'blur', 'submit', 'scrollTo', 'setValue', 'setCookie', 'deleteCookies', 'setStorage', 'clearStorage', 'windowSize', 'clock', 'clockForward', 'location', 'newTab', 'pageErrors'];
export const CHECKS = ['shown', 'notShown', 'enabled', 'disabled', 'ticked', 'notTicked', 'focused', 'notFocused', 'text', 'value', 'attribute', 'class', 'style', 'count',
  'address', 'title', 'textOnPage', 'textNotOnPage', 'list', 'accessible', 'looksSame', 'request', 'noRequest', 'download', 'property', 'size', 'inView', 'notInView', 'cookie', 'storage', 'tabs', 'noErrors', 'anyOf', 'remembered'];
export const GROUPS = ['use', 'forEach', 'repeat', 'ifShown', 'ifNotShown', 'ifText', 'ifValue', 'whileShown'];
// The groups whose steps may run or not, or several times: decided on the page, or by a value a run read.
const MAY_RUN = ['ifShown', 'ifNotShown', 'ifText', 'ifValue', 'whileShown'];
export const VERBS = [...ACTIONS, 'check', ...GROUPS];

// How a text, a number or a field is compared. Exactly one is given.
export const COMPARES = ['is', 'isNot', 'contains', 'notContains', 'matches', 'empty', 'equalsNumber', 'moreThan', 'atLeast', 'lessThan', 'atMost'];
const TEXT_COMPARES = COMPARES;
const PAGE_COMPARES = ['is', 'isNot', 'contains', 'notContains', 'matches', 'notMatches', 'empty'];
const ATTRIBUTE_COMPARES = ['is', 'isNot', 'contains', 'notContains', 'matches', 'present'];
const COUNT_COMPARES = ['is', 'isNot', 'atLeast', 'atMost', 'moreThan', 'lessThan'];
const STORED_COMPARES = [...COMPARES, 'present'];
const SIZE_COMPARES = ['is', 'isNot', 'moreThan', 'atLeast', 'lessThan', 'atMost'];
export const ADDRESS_PARTS = ['path', 'host', 'hostname', 'port', 'protocol', 'origin', 'search', 'hash'];
const PLACES_ON = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
const HELD_KEYS = ['Alt', 'Control', 'ControlOrMeta', 'Meta', 'Shift'];
// A property by its name, or one step into what holds others (as the engine's elementFacts.js).
const PROPERTY = /^(?:[A-Za-z][A-Za-z0-9]{0,60}|(?:dataset|style|validity|files|options|selectedOptions|children|classList)\.[A-Za-z0-9_]{1,60})$/;
const STYLE_NAME = /^-{0,2}[a-z][a-z0-9-]{1,60}$/;
// What "either … or …" may hold: checks that only look.
export const ANY_OF = ['shown', 'notShown', 'enabled', 'disabled', 'ticked', 'notTicked', 'focused', 'notFocused', 'text', 'value', 'attribute', 'class', 'style', 'count', 'address', 'title', 'textOnPage', 'textNotOnPage', 'list', 'property', 'size', 'inView', 'notInView', 'cookie', 'storage', 'tabs'];
export const STYLES = ['color', 'background-color', 'border-top-color', 'font-size', 'font-weight', 'font-style', 'text-decoration-line', 'text-align', 'opacity'];
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const DIALOGS = ['alert', 'confirm', 'prompt'];
const KEY = /^(?:(?:Control|Meta|Alt|Shift|ControlOrMeta)\+)*(?:[ -~]|[A-Z][A-Za-z0-9]{0,30})$/;

// verb → the other fields a step of it may have. Every step may also have src and note, and
// `within`: how long the code waits for it at most, when that is longer than usual.
const COMMON = ['src', 'note', 'within'];
// What runs a test, and not a browser: what its checks mean depends on what drives the browser.
const RUNNER_ONLY = /^(?:pytest|unittest|robotframework$|junit|testng|nunit|xunit|mstest|cucumber|behave|specflow|reqnroll|mocha|jest|vitest|jasmine|rspec|minitest|phpunit|codeception|gauge)/i;
// A file of Cypress (as compile.js habitsOf reads "source.framework").
const CYPRESS = /cypress/i;
const FIELDS = {
  open: ['status'], reload: [], back: [], forward: [], click: ['optional', 'force', 'at', 'holding', 'all', 'script'], doubleClick: ['optional', 'force', 'at', 'holding'], rightClick: ['optional', 'force', 'at', 'holding'], hover: ['optional', 'force', 'at'],
  type: ['into', 'keys', 'optional', 'wrongOnPurpose', 'force', 'existing'], choose: ['from', 'optional', 'force'], tick: ['optional', 'force', 'all'], untick: ['optional', 'force', 'all'], press: ['on', 'optional'], upload: ['into', 'dropped'], drag: ['to', 'by', 'at', 'moves'], scroll: ['in'],
  focus: ['optional'], blur: ['optional'], submit: ['optional'], scrollTo: ['optional'], setValue: ['on', 'optional'], setCookie: [], deleteCookies: [], setStorage: ['session'], clearStorage: ['session'], windowSize: [], clock: ['dateOnly'], clockForward: [], location: [], newTab: [], pageErrors: [],
  waitForAddress: [], dialog: ['kind', 'says', 'saysExactly', 'enter'], switchTab: [], closeTab: [], pause: [], goOffline: [], goOnline: [], remember: ['on', 'read', 'part', 'count'],
  call: ['status', 'answer', 'remember', 'tookLessThan', 'wrongOnPurpose'], answer: [], failRequests: [], stopAnswering: [], database: ['rows', 'cells', 'remember'],
  use: ['with'], forEach: ['as', 'steps'], repeat: ['steps'], ifShown: ['steps'], ifNotShown: ['steps'], ifText: ['steps'], whileShown: ['steps', 'max'],
  ifValue: ['steps', ...COMPARES],
};
const CHECK_FIELDS = {
  shown: ['on', 'each'], notShown: ['on'], enabled: ['on'], disabled: ['on'], ticked: ['on'], notTicked: ['on'], focused: ['on'], notFocused: ['on'],
  text: ['on', 'read', 'exactSpaces', ...TEXT_COMPARES], value: ['on', ...TEXT_COMPARES], attribute: ['on', 'name', ...ATTRIBUTE_COMPARES], class: ['on', 'name', 'present'], style: ['on', 'name', 'is', 'isNot'], count: ['on', ...COUNT_COMPARES],
  address: [...PAGE_COMPARES, 'part'], title: PAGE_COMPARES, textOnPage: ['text'], textNotOnPage: ['text'],
  list: ['items', 'of', 'read', 'sorted', 'by', 'same', 'unique', 'exactly', 'every', 'some', 'none', 'count'],
  accessible: ['on', 'standard', 'failOn', 'ignore', 'bestPractice', 'frames'], looksSame: ['on', 'ignore', 'whole', 'mayDiffer'], request: ['method', 'address', 'status', 'answer', 'sent', 'times', 'remember', 'same', 'tookLessThan', 'nth'], noRequest: ['method', 'address'],
  download: ['name', 'contains', 'notEmpty'], remembered: ['value', 'equalsNumber', 'moreThan', 'atLeast', 'lessThan', 'atMost'],
  property: ['on', 'name', ...STORED_COMPARES], size: ['on', 'name', ...SIZE_COMPARES], inView: ['on'], notInView: ['on'], cookie: ['name', ...STORED_COMPARES], storage: ['name', 'session', ...STORED_COMPARES], tabs: COUNT_COMPARES, noErrors: [], anyOf: ['checks'],
};
const ELEMENT_CHECKS = new Set(['shown', 'notShown', 'enabled', 'disabled', 'ticked', 'notTicked', 'focused', 'notFocused', 'text', 'value', 'attribute', 'class', 'style', 'count', 'property', 'size', 'inView', 'notInView']);
// verb → the fields that hold a locator.
const LOCATOR_FIELDS = {
  click: ['click'], doubleClick: ['doubleClick'], rightClick: ['rightClick'], hover: ['hover'], type: ['into'], choose: ['from'], tick: ['tick'], untick: ['untick'], upload: ['into'], drag: ['drag'], focus: ['focus'], blur: ['blur'], submit: ['submit'], scrollTo: ['scrollTo'], setValue: ['on'],
  ifShown: ['ifShown'], ifNotShown: ['ifNotShown'], whileShown: ['whileShown'],
};
const FLAGS = new Set(['reload', 'back', 'forward', 'goOffline', 'goOnline']);

export const NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
const GENERATED = /^(?:UNIQUE_EMAIL|UNIQUE_TEXT|RANDOM_NUMBER|TIMESTAMP|(?:TODAY|TOMORROW|YESTERDAY|IN_A_WEEK|IN_A_MONTH)(?:_MDY|_DMY)?)$/;
// Values a run makes up whose limits are written in the name (the server makes them: backend
// lib/generatedValues.js reads them with this):
//   RANDOM_NUMBER_<a>_TO_<b>   a whole number from a to b, both included (0 <= a < b, at most 14 digits)
//   RANDOM_LETTERS_<n>         n small letters, 1 to 64
//   TODAY_PLUS_<n>_<UNIT> or TODAY_MINUS_<n>_<UNIT>, one more part of a smaller unit behind _AND_, _MDY
//     or _DMY at the end: a day counted from the run's day, on the calendar. UNIT: DAY, WEEK, MONTH or
//     YEAR, with or without S; at most 200 years (2400 months, 10436 weeks, 73050 days).
// Numbers without leading zeros. Anything else is no such name (and nothing makes it up).
const RANGE = /^RANDOM_NUMBER_(0|[1-9]\d{0,13})_TO_(0|[1-9]\d{0,13})$/;
const LETTERS_OF = /^RANDOM_LETTERS_([1-9]\d?)$/;
const COUNTED = /^TODAY_(PLUS|MINUS)_([1-9]\d{0,4})_(DAY|WEEK|MONTH|YEAR)S?(?:_AND_([1-9]\d{0,4})_(DAY|WEEK|MONTH|YEAR)S?)?(?:_(MDY|DMY))?$/;
const UNITS = ['DAY', 'WEEK', 'MONTH', 'YEAR'];
const UNIT = { DAY: { days: 1, most: 73050 }, WEEK: { days: 7, most: 10436 }, MONTH: { months: 1, most: 2400 }, YEAR: { months: 12, most: 200 } };
/**
 * What a made-up name with its limits in it stands for, or null: { kind: 'number', from, to },
 * { kind: 'letters', count }, { kind: 'day', months, days, format: 'MDY' | 'DMY' | null } (months
 * first, on the calendar, then days; both negative before today).
 */
export function madeUpName(name) {
  const n = String(name ?? '');
  if (n.length > 100) return null;
  let m = RANGE.exec(n);
  if (m) { const from = Number(m[1]), to = Number(m[2]); return from < to ? { kind: 'number', from, to } : null; }
  if ((m = LETTERS_OF.exec(n))) { const count = Number(m[1]); return count <= 64 ? { kind: 'letters', count } : null; }
  if (!(m = COUNTED.exec(n))) return null;
  const parts = [[m[2], m[3]], ...(m[4] ? [[m[4], m[5]]] : [])];
  // The second part is of a smaller unit: TODAY_MINUS_1_DAY_AND_1_YEAR could be read two ways.
  if (parts.length === 2 && UNITS.indexOf(parts[1][1]) >= UNITS.indexOf(parts[0][1])) return null;
  let months = 0, days = 0;
  for (const [count, unit] of parts) {
    const c = Number(count), u = UNIT[unit];
    if (c > u.most) return null;
    months += c * (u.months || 0); days += c * (u.days || 0);
  }
  const sign = m[1] === 'MINUS' ? -1 : 1;
  return { kind: 'day', months: sign * months || 0, days: sign * days || 0, format: m[6] || null };
}
// What looks meant as one, and is not: said in the words of the names.
const MADE_UP_LOOK = /^(?:RANDOM_NUMBER_|RANDOM_LETTERS_|TODAY_(?:PLUS|MINUS)_)/;
/** Is this a name whose value every run makes up for itself ({{UNIQUE_TEXT}}, {{RANDOM_NUMBER_1_TO_28}}, …)? */
export const runMakesUp = (name) => GENERATED.test(String(name ?? '')) || madeUpName(name) != null;
// Keys of Replayable's own are made with these.
const NOT_ITS_OWN = /^shared:|::|#|@@/i;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;
// How many more times a failed run of a test is tried: Replayable's own limit (MAX_RETRIES of
// lib/runRetry.js, sessions.retries). A code that tries more often is written as the most.
export const MOST_RETRIES = 3;
const isRetries = (v) => Number.isInteger(v) && v >= 0 && v <= MOST_RETRIES;
const RETRIES_WORDS = `a whole number from 0 to ${MOST_RETRIES}: how many more times a failed run is tried, as the code says (where it says more than ${MOST_RETRIES}, write ${MOST_RETRIES})`;
// A test the code expects to fail (lib/expectedFailure.js): the code's reason, or the agent's words where it
// gives none, in one line.
export const WHY_LEAST = 8, WHY_MOST = 200;
const EXPECTED_WORDS = `the reason the code gives for expecting this test to fail, in ${WHY_LEAST} to ${WHY_MOST} characters on one line`;
const isWhy = (v) => typeof v === 'string' && !/[\u0000-\u001f\u007f\u2028\u2029]/.test(v) && v.trim().length >= WHY_LEAST && v.trim().length <= WHY_MOST;
// Names that are not a test's own: what a run sends with every request, and how it travels.
const RESERVED = /^(?:HEADER_.*|PROXY_URL|BROWSER_(?:LOCALE|TIMEZONE|LOCATION|ALLOW)|REPEAT_NUMBER)$/;
// What is called a password, a token, a key: "password", "userPass", "#pw", "api_key", and not
// "passenger" or "compass".
const SECRET_WORDS = /pass(?:word|wd|code|phrase)|pwd|secret|token|credential|cvv|cvc|card-?_?number|api[-_]?key|(?:^|[^a-z])(?:pass|pw|otp|pin)(?![a-z])/i, SECRET_CAMEL = /[a-z](?:Pass|Pw|Pwd|Otp|Pin)(?![a-z])/;
const secretSeen = new Map();
export const SECRET_FIELD = { test: (s) => {
  const t = String(s);
  if (t.length > 60) return SECRET_WORDS.test(t) || SECRET_CAMEL.test(t);
  // The same few names are asked about for every step they are given to.
  if (!secretSeen.has(t)) { if (secretSeen.size > 5000) secretSeen.clear(); secretSeen.set(t, SECRET_WORDS.test(t) || SECRET_CAMEL.test(t)); }
  return secretSeen.get(t);
} };

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isText = (v) => typeof v === 'string' && v.length <= LIMITS.text;
const filled = (v) => isText(v) && v.trim() !== '';
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const scalar = (v) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
const quote = (v, n = 60) => { const t = String(v).replace(/\s+/g, ' '); return `“${t.length > n ? `${t.slice(0, n - 1)}…` : t}”`; };
// What is handed over (rows, "with", "defaults") is small: looked at for every step it reaches.
function shapeProblem(v, depth = 0) {
  if (depth === 0 && !isObject(v)) return 'it is not an object';
  if (depth > 6) return 'it is nested more than six deep';
  if (Array.isArray(v)) { if (v.length > 1000) return 'a list in it has more than 1000 entries'; for (const x of v) { const w = shapeProblem(x, depth + 1); if (w) return w; } return null; }
  if (!isObject(v)) return null;
  const keys = Object.keys(v);
  if (keys.length > LIMITS.keys) return `it has more than ${LIMITS.keys} values`;
  for (const k of keys) { if (k.length > 100) return 'a name in it is longer than 100 characters'; const w = shapeProblem(v[k], depth + 1); if (w) return w; }
  return null;
}
export const verbsOf = (step) => (isObject(step) ? VERBS.filter(v => has(step, v) && !(v === 'answer' && (has(step, 'call') || step.check === 'request')) && !(v === 'remember' && (has(step, 'call') || has(step, 'database') || step.check === 'request'))) : []);

// ── Patterns ─────────────────────────────────────────────────────────────────

// Why a pattern cannot be used, or null. Refused are ones a page could be made to think
// about for ever: a repeated group in which something repeats or varies, at any depth, a
// back-reference, and more open-ended repeats than a text to look for needs.
// (What may be there or not, and alternatives, multiply: so many ways through it at most, as
// a power of two.)
const MAX_OPEN_REPEATS = 8, MAX_WAYS = 20;
export function patternProblem(pattern) {
  if (!filled(pattern)) return 'it is empty';
  if (pattern.length > 300) return 'it is longer than 300 characters';
  // "/save/i": how a check writes a pattern with its flags.
  const slashed = /^\/(.+)\/([a-z]*)$/s.exec(pattern);
  try { slashed ? new RegExp(slashed[1], slashed[2].replace(/[^dimsu]/g, '')) : new RegExp(pattern); } catch { return 'it is not a valid pattern'; }
  const p = slashed ? slashed[1] : pattern;
  // One entry per open group: does anything in it repeat, or have alternatives?
  const groups = [{ varies: false }];
  let last = null, open = 0, ways = 0;      // what a quantifier would be about: 'one', or the group just closed
  for (let i = 0; i < p.length; i++) {
    const c = p[i], top = groups[groups.length - 1];
    if (c === '\\') {
      if (/[1-9]/.test(p[i + 1] || '') || /^k</.test(p.slice(i + 1))) return 'it refers back to a group';
      i++; last = 'one';
    } else if (c === '[') {
      // As JavaScript reads it: "[]" is a class with nothing in it, "[^]" one with everything.
      i++; if (p[i] === '^') i++;
      while (i < p.length && p[i] !== ']') { if (p[i] === '\\') i++; i++; }
      if (i >= p.length) return 'it is not a valid pattern';
      last = 'one';
    } else if (c === '(') {
      const head = /^\(\?(?::|=|!|<=|<!|<[A-Za-z_]\w*>)/.exec(p.slice(i));
      if (head) i += head[0].length - 1;
      groups.push({ varies: false }); last = null;
    } else if (c === ')') {
      if (groups.length === 1) return 'it is not a valid pattern';
      last = groups.pop();
      if (last.varies) groups[groups.length - 1].varies = true;
    } else if (c === '|') { top.varies = true; last = null; if (++ways > MAX_WAYS) return 'it has too many alternatives'; }
    else if (c === '*' || c === '+' || c === '?' || (c === '{' && /^\{\d+(?:,\d*)?\}/.test(p.slice(i)))) {
      const braces = c === '{' ? /^\{(\d+)(,(\d*))?\}/.exec(p.slice(i)) : null;
      const most = c === '?' ? 1 : c === '{' ? (braces[2] == null ? Number(braces[1]) : braces[3] === '' ? Infinity : Number(braces[3])) : Infinity;
      if (braces) i += braces[0].length - 1;
      if (most > 1000 && most !== Infinity) return 'it repeats something more than 1000 times';
      if (last && typeof last === 'object' && last.varies && most > 1) return 'it repeats a group that repeats inside, or has alternatives';
      const least = c === '+' ? 1 : c === '{' ? Number(braces[1]) : 0;
      // A wide range is as good as open-ended, and many small choices multiply.
      if ((most === Infinity || most - least >= 5) && ++open > MAX_OPEN_REPEATS) return `it has more than ${MAX_OPEN_REPEATS} open-ended repeats (* or +)`;
      if (most !== Infinity && most !== least && (ways += Math.log2(most - least + 1)) > MAX_WAYS) return 'it has too many parts that may be there or not';
      if (!(braces && braces[2] == null)) top.varies = true;
      if (p[i + 1] === '?') i++;      // lazy: the same, as few as possible
      last = null;
    } else last = 'one';
  }
  return null;
}

// ── Locators ─────────────────────────────────────────────────────────────────

// Selector dialects that are not CSS: what they mean has a field of its own.
const NOT_CSS = [
  [/>>/, '“>>” chains: use "in"'], [/:has-text\(/, ':has-text(): use "hasText"'], [/:text(?:-is|-matches)?\(/, ':text(): use "text" or "hasText"'], [/:contains\(/, ':contains(): use "hasText"'],
  [/:visible(?![\w-])/, ':visible: use "visible": true'], [/:nth-match\(|:eq\(/, 'picking one of several: use "nth"'], [/:(?:first|last)(?![\w-])/, ':first / :last: use "nth" (0 or -1)'],
  [/^\s*(?:text|id|data-testid|role|xpath|css|internal:[a-z-]+|_react|_vue)\s*=/, 'a selector engine (“text=”, “id=”…): use the field for it'],
];

// `own`: a locator of a stored step, with what the platform adds to it (`plain`, `prefer`).
export function locatorProblems(locator, depth = 0, own = false) {
  if (!isObject(locator)) return ['a locator is an object such as { "css": "#save" }'];
  if (depth > 6) return ['locators are inside each other more than six deep'];
  const out = [];
  const bases = LOCATOR_BASES.filter(b => locator[b] != null);
  if (bases.length !== 1) out.push(`a locator says exactly one of ${LOCATOR_BASES.join(', ')} (this one: ${bases.join(', ') || 'none of them'})`);
  for (const k of Object.keys(locator)) if (!LOCATOR_BASES.includes(k) && !LOCATOR_REFINEMENTS.includes(k) && !(own && k === 'prefer')) out.push(`"${k}" is not part of a locator`);
  for (const f of [...LOCATOR_BASES, 'name', 'hasText', 'hasNotText']) {
    const v = locator[f];
    if (v == null) continue;
    if (isObject(v) && PATTERN_FIELDS.has(f)) {
      const wrong = patternProblem(v.pattern);
      if (wrong) out.push(`the pattern in "${f}" cannot be used: ${wrong}`);
      for (const k of Object.keys(v)) if (k !== 'pattern' && k !== 'ignoreCase' && !(own && k === 'plain')) out.push(`"${k}" is not part of a pattern`);
    } else if (!filled(v)) out.push(`"${f}" is a text${PATTERN_FIELDS.has(f) ? ' or { "pattern": "…" }' : ''}`);
  }
  if (isText(locator.css)) for (const [re, why] of NOT_CSS) if (re.test(locator.css)) { out.push(`${quote(locator.css)} is not plain CSS: ${why}`); break; }
  if (isText(locator.xpath) && /^\s*xpath\s*=|>>/.test(locator.xpath)) out.push(`${quote(locator.xpath)} is not plain XPath: write the path alone`);
  if (isText(locator.role) && !/^[a-z]{2,40}$/.test(locator.role) && !/\$\{/.test(locator.role)) out.push(`"role" is an ARIA role such as button, link or heading, not ${quote(locator.role)}`);
  if (has(locator, 'name') && locator.role == null) out.push('"name" goes with "role"');
  if (has(locator, 'attr') && (locator.testId == null || !isText(locator.attr) || !/^[a-zA-Z][\w-]{0,60}$/.test(locator.attr))) out.push('"attr" goes with "testId" and is an attribute\'s name');
  for (const f of ['exact', 'visible']) if (has(locator, f) && typeof locator[f] !== 'boolean') out.push(`"${f}" is true or false`);
  if (has(locator, 'nth') && !(Number.isInteger(locator.nth) && locator.nth >= -1 && locator.nth <= 10000) && !(isText(locator.nth) && /^\$\{[\w.]+\}$/.test(locator.nth))) out.push('"nth" is a whole number: 0 is the first, -1 the last');
  for (const f of ['checked', 'pressed', 'expanded', 'selected', 'disabled']) if (has(locator, f) && (locator.role == null || typeof locator[f] !== 'boolean')) out.push(`"${f}" goes with "role" and is true or false`);
  if (has(locator, 'level') && (locator.role == null || !(Number.isInteger(locator.level) && locator.level >= 1 && locator.level <= 10))) out.push('"level" goes with "role" and is a number, as in { "role": "heading", "level": 2 }');
  for (const f of ['in', 'has', 'hasNot', 'or', 'frame']) if (has(locator, f)) out.push(...locatorProblems(locator[f], depth + 1, own).map(p => `in "${f}": ${p}`));
  return out;
}

// ── The file ─────────────────────────────────────────────────────────────────

/** Everything wrong with a file: [{ where, what }]. An empty list means it can be read. */
export function problemsOf(doc) {
  const out = [];
  const bad = (where, what) => { out.push({ where, what }); };
  if (!isObject(doc)) return [{ where: 'file', what: 'it is not a JSON object' }];
  if (doc.format !== FORMAT) bad('file', `"format" must be "${FORMAT}"${doc.formatVersion != null ? '. This looks like an Replayable export file: bring it in under Export and import' : ''}`);
  for (const k of ['settings', 'pieces', 'tests', 'notConverted']) if (!Array.isArray(doc[k])) bad('file', `"${k}" must be a list`);
  if (out.length) return out;
  for (const k of Object.keys(doc)) if (!['format', 'source', 'project', 'settings', 'pieces', 'tests', 'notConverted', 'account', '$schema'].includes(k)) bad('file', `"${k}" is not part of the file`);
  if (!isObject(doc.source) || !filled(doc.source.framework)) bad('file', '"source" is an object, and its "framework" names what drives the browser: playwright, selenium, cypress, webdriverio, robot, …');
  else if (RUNNER_ONLY.test(doc.source.framework.trim())) bad('file', `"source.framework" is ${quote(doc.source.framework)}, which runs the tests. Name what drives the browser: playwright, selenium, cypress, …`);
  if (doc.source?.part != null && (!isText(doc.source.part) || doc.source.part.length > 300 || /^\s*shared:|::|@@|[\u0000-\u001f]/i.test(doc.source.part))) bad('file', '"source.part" is the path of a folder');
  const vp = doc.source?.viewport;
  if (vp != null && !(isObject(vp) && Number.isInteger(vp.width) && Number.isInteger(vp.height) && vp.width >= 200 && vp.width <= 5000 && vp.height >= 200 && vp.height <= 5000)) bad('file', '"source.viewport" is { "width": …, "height": … } in pixels');
  if (doc.source?.retries != null && !isRetries(doc.source.retries)) bad('file', `"source.retries" is ${RETRIES_WORDS}`);
  if (doc.project != null && !filled(doc.project)) bad('file', '"project" is a name');

  const settings = new Set();
  for (const [i, s] of doc.settings.entries()) {
    const at = `setting ${isObject(s) && s.name ? s.name : i + 1}`;
    if (!isObject(s) || !isText(s.name) || !NAME.test(s.name)) { bad(at, 'a setting has a name in CAPITALS_WITH_UNDERSCORES'); continue; }
    if (settings.has(s.name)) bad(at, 'it is there twice');
    settings.add(s.name);
    if (RESERVED.test(s.name) || GENERATED.test(s.name)) bad(at, 'Replayable uses this name itself: choose another one');
    if (s.secret === true && s.name === 'BASE_URL') bad(at, 'an address is not a secret: give its value, or leave the value out');
    for (const k of Object.keys(s)) if (!['name', 'value', 'secret', 'about'].includes(k)) bad(at, `"${k}" is not part of a setting`);
    if (s.secret === true && s.value != null) bad(at, 'a secret has no value in this file: leave "value" out, the person enters it in Replayable');
    else if (s.value != null && !scalar(s.value)) bad(at, '"value" is a text or a number');
    else if (s.value != null && String(s.value).length > 4000) bad(at, 'its value is longer than 4000 characters');
    else if (s.secret !== true && SECRET_FIELD.test(s.name) && !/_(?:URL|HOST|PATH|NAME)$/.test(s.name)) bad(at, 'this looks like a secret: make it { "name": "' + s.name + '", "secret": true } and leave its value out');
  }

  const pieces = new Map();
  for (const [i, p] of doc.pieces.entries()) {
    const at = `piece ${isObject(p) && p.id ? quote(p.id) : i + 1}`;
    if (!isObject(p) || !isText(p.id) || !ID.test(p.id) || NOT_ITS_OWN.test(p.id)) { bad(at, 'a piece has an id of its own (letters, digits, . _ - /)'); continue; }
    if (pieces.has(p.id)) bad(at, 'another piece has the same id');
    pieces.set(p.id, p);
    for (const k of Object.keys(p)) if (!['id', 'title', 'steps', 'defaults', 'src', 'note'].includes(k)) bad(at, `"${k}" is not part of a piece`);
    if (p.title != null && !filled(p.title)) bad(at, '"title" is a text');
    if (p.defaults != null) { const wrong = shapeProblem(p.defaults); if (wrong) bad(at, `"defaults" is an object of parameters: ${wrong}`); }
  }
  const ctx = { pieces, bad, cypress: CYPRESS.test(String(doc.source?.framework ?? '')) };
  for (const p of pieces.values()) stepProblems(p.steps, `piece ${quote(p.id)}`, ctx, 0);

  const ids = new Set();
  for (const [i, t] of doc.tests.entries()) {
    const at = `test ${isObject(t) && (t.title || t.id) ? quote(t.title || t.id) : i + 1}`;
    if (!isObject(t)) { bad(at, 'it is not an object'); continue; }
    if (!isText(t.id) || !ID.test(t.id)) bad(at, 'a test has an id of its own that stays the same when the file is written again');
    else if (NOT_ITS_OWN.test(t.id)) bad(at, 'its id begins with "shared:" or has "::" or "#" in it, which Replayable uses itself: choose another one');
    else if (ids.has(t.id)) bad(at, 'another test has the same id');
    ids.add(t.id);
    for (const k of Object.keys(t)) if (!['id', 'title', 'tags', 'from', 'rows', 'steps', 'note', 'retries', 'expectedToFail', 'mayPass'].includes(k)) bad(at, `"${k}" is not part of a test`);
    if (t.retries != null && !isRetries(t.retries)) bad(at, `"retries" is ${RETRIES_WORDS}`);
    if (t.expectedToFail != null && !isWhy(t.expectedToFail)) bad(at, `"expectedToFail" is ${EXPECTED_WORDS}`);
    if (t.mayPass != null && (t.mayPass !== true || t.expectedToFail == null)) bad(at, '"mayPass": true stands beside "expectedToFail", where a pass is fine in the code too (pytest\'s xfail without strict)');
    if (!filled(t.title) || t.title.length > 200) bad(at, '"title" says what the test proves, in at most 200 characters');
    if (t.tags != null && !(Array.isArray(t.tags) && t.tags.every(x => filled(x) && x.length <= 100))) bad(at, '"tags" is a list of texts');
    if (!Array.isArray(t.from) || !t.from.length || !t.from.every(f => isObject(f) && filled(f.file) && filled(f.test))) bad(at, '"from" lists the tests of the code it stands for: [{ "file": …, "test": … }]');
    if (t.rows != null && !(Array.isArray(t.rows) && t.rows.length >= 1 && t.rows.length <= LIMITS.rows && t.rows.every(r => !shapeProblem(r)))) bad(at, `"rows" is a list of 1 to ${LIMITS.rows} objects of at most ${LIMITS.keys} values (more of them: several tests)`);
    else if (t.rows != null) { const named = t.rows.filter(r => has(r, 'id')); if (named.some(r => !(typeof r.id === 'string' || Number.isInteger(r.id)) || !ID.test(String(r.id)) || NOT_ITS_OWN.test(String(r.id))) || new Set(t.rows.map((r, i) => String(r.id ?? i + 1))).size !== t.rows.length) bad(at, 'the "id" of a row is its own in the test (letters, digits, . _ - /)'); }
    stepProblems(t.steps, at, ctx, 0);
  }
  for (const [i, n] of doc.notConverted.entries()) {
    const at = `notConverted ${i + 1}`;
    if (isObject(n) && has(n, 'all') && !['pictures', 'settings'].includes(n.all)) bad(at, '"all" is "pictures" or "settings": every such line of the code at once');
    else if (isObject(n) && has(n, 'all') && (n.line != null || n.test != null)) bad(at, '"all" is about every such line of the code: leave "line" and "test" out');
    if (!isObject(n) || !filled(n.file) || !filled(n.what) || !filled(n.why)) bad(at, 'it says which file, what was not converted and why');
    else if (n.what.trim().length < 8 || !/\s/.test(n.why.trim()) || n.why.trim().length < 12) bad(at, 'a person reads it: say in words what is not checked any more, and why');
    else if (n.line != null && !(Number.isInteger(n.line) && n.line > 0)) bad(at, '"line" is a line number');
    else if (n.to != null && !(Number.isInteger(n.line) && Number.isInteger(n.to) && n.to >= n.line && n.to - n.line <= 400)) bad(at, '"to" is the last line, when several lines from "line" on are left out (at most 400)');
  }
  if (!doc.tests.length && !doc.notConverted.length) bad('file', 'it holds no test');
  secretProblems(doc, bad);
  if (out.length) return out;

  // Written out: parameters that were never given, names nothing defines, sizes. What a
  // parameter put into a step is judged there again, as if it had been written in it.
  const counter = newCounter();
  let made = 0;
  const whole = { ...doc, pieceMap: pieces };
  const secrets = new Set(doc.settings.filter(s => isObject(s) && s.secret === true).map(s => s.name));
  for (const t of doc.tests) {
    const at = `test ${quote(t.title)}`;
    for (const [r, row] of rowsOf(t).entries()) {
      if (++made > LIMITS.tests) { bad('file', `it holds more than ${LIMITS.tests} tests: write several files`); return out; }
      const where = row ? `${at}, row ${r + 1}` : at;
      let steps, title;
      try { steps = expand(t.steps, whole, row || {}, 0, [], counter); title = fillIn(t.title, row || {}, counter); } catch (err) {
        if (err.whole) { bad('file', 'it is too large: write several files, one folder of tests each'); return out; }
        bad(where, err.message); break;
      }
      const text = JSON.stringify(steps, (k, v) => (k === 'pieces' ? undefined : v)) + title;
      const left = text.match(/\$\{([\w.]+)\}/);
      if (left) { bad(where, `\${${left[1]}} was never given a value`); break; }
      const before = out.length;
      writtenProblems(steps, where, { ...ctx, wrong: wrongIn(row) });
      if (out.length > before) break;
      const uncounted = requestWaits(steps).find(w => w.step.nth === 'next' && !w.sure);
      if (uncounted) { bad(where, `"nth": "next" on the check of ${quote(uncounted.step.address)}: a wait for that request stands in ifShown, ifNotShown, ifText or whileShown (or in ifValue), which may run not at all or several times, so which one comes next cannot be counted. Leave "nth" out there`); break; }
      const late = undefinedName(steps, settings);
      if (late && MADE_UP_LOOK.test(late)) { bad(where, `{{${late}}} is no value a run makes up: RANDOM_NUMBER_<from>_TO_<to> (from less than to), RANDOM_LETTERS_<1 to 64>, TODAY_PLUS_ or TODAY_MINUS_<number>_<DAYS, WEEKS, MONTHS or YEARS>, one smaller part behind _AND_, numbers without a 0 in front`); break; }
      if (late) { bad(where, `{{${late}}} is not in "settings", and no step before it remembers it`); break; }
      const shown = rememberedProblem(steps, secrets);
      if (shown) { bad(where, shown); break; }
    }
  }
  return out;
}

// The values of an object that are named like a password.
// (Asked for every step that is given it: looked at once.)
const passwordsSeen = new WeakMap();
export function passwordsOf(o) {
  if (!isObject(o)) return [];
  if (!passwordsSeen.has(o)) passwordsSeen.set(o, Object.entries(o).filter(([k, v]) => SECRET_FIELD.test(k) && (typeof v === 'string' || typeof v === 'number')).map(([, v]) => v));
  return passwordsSeen.get(o);
}
/** The passwords a call sends that are said to be wrong on purpose ("wrongOnPurpose": true beside
 *  "call"): those its body, an object, holds in its own fields named like a password. Never a
 *  header, the address or what lies further down in the body. */
export const sentOnPurpose = (step) => (isObject(step) && step.wrongOnPurpose === true && isObject(step.call) && isObject(step.call.body) ? passwordsOf(step.call.body).filter(literal) : []);
// A value written out in the file: no {{NAME}} or ${name} a run fills in.
const literal = (v) => (typeof v === 'string' ? v.trim() !== '' && !/\{\{|\$\{/.test(v) : typeof v === 'number');

const saidToBeWrong = (text, from, wrong) => typeof text === 'string' && (!!wrong?.has(text) || (from || []).some(p => p.given?.wrongOnPurpose === true && passwordsOf(p.given).includes(text)));
const wrongIn = (row) => (row?.wrongOnPurpose === true ? new Set(passwordsOf(row)) : null);
/** Every text that is typed or sent and let through because it is said to be wrong on purpose, as it comes out: [{ at, text }]. */
export function typedOnPurpose(doc) {
  const out = [], whole = { ...doc, pieceMap: new Map((doc.pieces || []).map(p => [p.id, p])) }, counter = newCounter();
  const seen = new Set();
  const add = (at, text) => { if (String(text).trim() && !seen.has(String(text))) { seen.add(String(text)); out.push({ at, text: String(text) }); } };
  for (const t of doc.tests || []) for (const row of rowsOf(t)) {
    const wrong = wrongIn(row);
    (function walk(steps) {
      for (const s of steps) {
        if (s.type != null && (s.wrongOnPurpose === true || saidToBeWrong(s.type, s.pieces, wrong))) add(t.title, s.type);
        for (const x of sentOnPurpose(s)) add(t.title, x);
        if (Array.isArray(s.steps)) walk(s.steps);
      }
    })(expand(t.steps, whole, row || {}, 0, [], counter));
  }
  return out;
}

// The steps of a test as they come out, with what pieces and parameters put into them. A
// step says where it is from: its piece has been judged before, what it was given has not.
function writtenProblems(steps, where, ctx, seen = new Set()) {
  for (const s of steps) {
    const { steps: inside, pieces: from, ...own } = s;
    // A password that is wrong on purpose may be said to be where it is handed over: on the very
    // "with" or row that gives this text, and no other.
    if (own.wrongOnPurpose == null && saidToBeWrong(own.type, from, ctx.wrong)) own.wrongOnPurpose = true;
    const key = JSON.stringify(own);
    const at = from?.length ? `${where}, in the piece ${quote(from[from.length - 1].id)}` : where;
    if (!seen.has(key)) { seen.add(key); stepProblems([Array.isArray(inside) ? { ...own, steps: [{ reload: true }] } : own], at, { ...ctx, bad: (w, what) => ctx.bad(w.replace(/, step 1\b/, ''), what) }, 0); }
    if (Array.isArray(inside)) writtenProblems(inside, where, ctx, seen);
  }
}

function stepProblems(steps, where, ctx, depth) {
  const { bad, pieces } = ctx;
  if (!Array.isArray(steps) || !steps.length) { bad(where, 'it has no steps'); return; }
  if (depth > LIMITS.depth) { bad(where, 'groups are inside each other too deep'); return; }
  steps.forEach((step, i) => {
    const at = `${where}, step ${i + 1}`;
    if (!isObject(step)) { bad(at, 'a step is an object'); return; }
    const verbs = verbsOf(step);
    if (verbs.length !== 1) { bad(at, verbs.length ? `it says more than one thing to do (${verbs.join(', ')}): make it ${verbs.length} steps` : `it says nothing to do. A step has one of: ${VERBS.join(', ')}`); return; }
    const verb = verbs[0];
    const allowed = new Set([verb, ...COMMON, ...(verb === 'check' ? [...(CHECK_FIELDS[step.check] || []), 'guard'] : FIELDS[verb] || [])]);
    if (verb === 'check' && !CHECKS.includes(step.check)) { bad(at, `${quote(step.check)} is not a check. Checks are: ${CHECKS.join(', ')}`); return; }
    for (const k of Object.keys(step)) if (!allowed.has(k)) bad(at, `"${k}" does not go with "${verb === 'check' ? `check ${step.check}` : verb}"${allowed.size > 3 ? ` (it may have ${[...allowed].filter(x => x !== verb && !COMMON.includes(x)).join(', ')})` : ''}`);
    if (step.src != null && ![].concat(step.src).every(s => isText(s) && /^.+:\d+$/.test(s))) bad(at, '"src" is "file:line", or a list of them');
    if (step.note != null && !isText(step.note)) bad(at, '"note" is a text');
    const loc = (field, label = field) => { for (const p of locatorProblems(step[field])) bad(`${at} (${label})`, p); };
    for (const f of LOCATOR_FIELDS[verb] || []) loc(f, f === verb ? verb : `${verb}, "${f}"`);
    if (FLAGS.has(verb) && step[verb] !== true) bad(at, `write { "${verb}": true }`);
    if (has(step, 'optional') && typeof step.optional !== 'boolean') bad(at, '"optional" is true or false');
    if (has(step, 'guard') && step.guard !== true) bad(at, '"guard" is true, or left out');
    if (has(step, 'within') && !(Number.isInteger(step.within) && step.within >= 1000 && step.within <= 120000)) bad(at, '"within" is how long the code waits at most, in milliseconds: from 1000 to 120000');
    if (has(step, 'force') && step.force !== true) bad(at, '"force" is true, or left out');
    if (has(step, 'all') && step.all !== true) bad(at, '"all" is true (each of them), or left out');
    if (has(step, 'at') && !PLACES_ON.includes(step.at) && !(isObject(step.at) && [step.at.x, step.at.y].every(n => Number.isFinite(n) && n >= 0 && n <= 100000))) bad(at, `"at" is one of ${PLACES_ON.join(', ')}, or { "x": 80, "y": 75 } from its top left corner`);
    if (has(step, 'holding') && !(Array.isArray(step.holding) && step.holding.length && step.holding.every(k => HELD_KEYS.includes(k)))) bad(at, `"holding" is a list of ${HELD_KEYS.join(', ')}`);
    // A click a script of the code makes (executeScript("arguments[0].click()"), dispatchEvent("click")):
    // the element's own click(). No mouse is in it, so nothing of a mouse click goes with it.
    if (has(step, 'script') && step.script !== true) bad(at, '"script" is true (the click a script of the code makes: the element\'s own click()), or left out');
    else if (step.script === true && (has(step, 'force') || has(step, 'at') || has(step, 'holding'))) bad(at, '"script" is a click without the mouse: "force", "at" and "holding" are a mouse click\'s, leave them out');
    newStepProblems(step, verb, at, bad);
    switch (verb) {
      case 'click': case 'doubleClick': case 'tick': if (isOption(step[verb])) bad(at, 'an option of a list is chosen, not clicked: { "choose": "its words", "from": the list }, which stands for the click on the list as well (cite both lines)'); break;
      case 'open':
        if (!filled(step.open) || !/^(?:https?:\/\/|\{\{|\$\{|about:blank$)/.test(step.open.trim())) bad(at, '"open" is a whole address: https://… or {{BASE_URL}}/path');
        if (has(step, 'status') && step.status !== 'any') bad(at, '"status" on "open" is "any": whatever the page answers, also 404 (Cypress: failOnStatusCode: false)');
        break;
      case 'type':
        if (!isText(step.type) && typeof step.type !== 'number') bad(at, '"type" is the text to type ("" empties the field)');
        if (has(step, 'keys') && typeof step.keys !== 'boolean') bad(at, '"keys" is true or false');
        // The old text selected and typed over, so the field is never empty on the way (TestCafe's
        // replace: true, a Control+a step before): by keys, and never by force or with nothing to type.
        if (has(step, 'existing') && step.existing !== 'typedOver') bad(at, '"existing" is "typedOver" (what the field holds is selected and the first key takes its place), or left out');
        else if (has(step, 'existing') && (step.keys === false || step.force === true || step.type === '')) bad(at, '"typedOver" is for a text typed key by key over what the field holds: not with "keys": false, "force" or an empty text');
        if (isText(step.type) && step.type.trim() && !/\{\{|\$\{/.test(step.type) && SECRET_FIELD.test(JSON.stringify(step.into || '')) && step.wrongOnPurpose !== true) bad(at, 'a password is written into the file: make it a secret setting and type {{NAME}}. One that is wrong on purpose has "wrongOnPurpose": true on the step, or on the "with" or the row that gives it');
        if (has(step, 'wrongOnPurpose') && step.wrongOnPurpose !== true) bad(at, '"wrongOnPurpose" is true, or left out');
        else if (step.wrongOnPurpose === true && isText(step.type) && /^\s*\{\{\s*[A-Z][A-Z0-9_]*\s*\}\}\s*$/.test(step.type) && !/\{\{\s*(?:UNIQUE_|RANDOM_|TIMESTAMP)/.test(step.type)) bad(at, 'a text that is wrong on purpose is written as the code has it, not as a setting: a setting has no value in the file, and one cannot stand for several wrong texts');
        break;
      case 'choose': if (!isText(step.choose) && typeof step.choose !== 'number' && !(Array.isArray(step.choose) && step.choose.length <= 100 && step.choose.every(scalar))) bad(at, '"choose" is the option\'s words or its value, or a list of them for a list that takes several ([] chooses none)'); break;
      case 'press': if (!isText(step.press) || (!KEY.test(step.press) && !/\$\{/.test(step.press))) bad(at, `"press" is one key such as Enter, Escape, ArrowDown or Control+a, not ${quote(step.press)}`); if (has(step, 'on')) loc('on', 'press, "on"'); break;
      case 'upload': if (!Array.isArray(step.upload) || !step.upload.length || step.upload.length > 20 || !step.upload.every(f => filled(f) || (isObject(f) && filled(f.name) && Object.keys(f).every(k => ['name', 'text', 'base64'].includes(k)) && (isText(f.text) ? f.text.length <= LIMITS.text : isText(f.base64) && f.base64.length <= LIMITS.text && /^[A-Za-z0-9+/]*={0,2}$/.test(f.base64))))) bad(at, `"upload" is a list of file names, or of { "name": "a.csv", "text": "its content" } (or "base64"), at most ${LIMITS.text} characters each`);
        // Dropped onto a part of the page (Cypress's selectFile with action: "drag-drop"), which is no file field.
        if (has(step, 'dropped') && step.dropped !== true) bad(at, '"dropped" is true (the files are dropped onto "into", as from the desktop), or left out');
        break;
      case 'scroll':
        // By a distance from where the page stands (window.scrollBy(0, 400), a turn of the wheel): down, or up when negative.
        if (isObject(step.scroll) && has(step.scroll, 'by')) {
          if (Object.keys(step.scroll).length !== 1 || !(Number.isFinite(step.scroll.by) && step.scroll.by !== 0 && Math.abs(step.scroll.by) <= 100000)) bad(at, '"by" stands alone and is how many pixels the page goes down from where it stands (up: a negative number): { "scroll": { "by": 400 } }. A scroll sideways by a distance cannot be said: list its line in "notConverted"');
          else if (has(step, 'in')) bad(at, 'a scroll by a distance is the page\'s: of an element, say the place it ends at ({ "x": …, "y": … } with "in"), or list its line in "notConverted"');
        } else if (!['top', 'bottom'].includes(step.scroll) && !(isObject(step.scroll) && [step.scroll.x, step.scroll.y].some(Number.isFinite))) bad(at, '"scroll" is "top", "bottom", { "x": …, "y": … } or { "by": 400 }');
        if (has(step, 'in')) loc('in', 'scroll, "in"');
        break;
      case 'waitForAddress': if (!filled(step.waitForAddress) || !/^(?:\/|https?:\/\/|\{\{|\$\{)/.test(step.waitForAddress.trim())) bad(at, '"waitForAddress" is the path the page arrives on, such as /orders/* (a * stands for one part)'); else if (/\*\*/.test(step.waitForAddress)) bad(at, '"waitForAddress" has * for one part of the path, not **. For any address that holds a text, use { "check": "address", "contains": … }'); break;
      case 'dialog':
        if (!['accept', 'dismiss'].includes(step.dialog)) bad(at, '"dialog" is "accept" or "dismiss"');
        if (has(step, 'kind') && !DIALOGS.includes(step.kind)) bad(at, `"kind" is one of ${DIALOGS.join(', ')}`);
        if (has(step, 'says') && has(step, 'saysExactly')) bad(at, 'it has "says" or "saysExactly", not both');
        for (const f of ['says', 'saysExactly', 'enter']) if (has(step, f) && !isText(step[f])) bad(at, `"${f}" is a text`);
        break;
      // Cypress's uncaught:exception answered false: errors the page throws fail no step of this test.
      case 'pageErrors': if (step.pageErrors !== 'ignore') bad(at, '"pageErrors" is "ignore": an error the page throws and nothing catches fails no step of this test (Cypress: uncaught:exception answered false)'); break;
      case 'switchTab': case 'closeTab': if (!(Number.isInteger(step[verb]) && step[verb] >= 0 && step[verb] < 50)) bad(at, `"${verb}" is the tab's number in the order they opened: 0 is the one the test starts in`); break;
      case 'pause': if (!(Number.isFinite(step.pause) && step.pause > 0 && step.pause <= 60000)) bad(at, '"pause" is a time in milliseconds, at most 60000'); else if (!filled(step.note)) bad(at, 'a pause is left out unless the test cannot work without it: then say why in "note"'); break;
      case 'remember': nameProblem(step.remember, at, bad); if (has(step, 'count')) { loc('count', 'remember, "count"'); if (has(step, 'on') || has(step, 'read') || has(step, 'part')) bad(at, 'a number of elements is remembered with "count" alone'); break; } loc('on', 'remember, "on"'); if (!/^(?:style|property):/.test(String(step.read ?? ''))) readProblem(step.read, at, bad, ['text', 'shown', 'held', 'value']); else if (!(/^style:/.test(step.read) ? STYLE_NAME.test(step.read.slice(6)) : PROPERTY.test(step.read.slice(9)))) bad(at, '"read" is "style:color" or "property:naturalWidth"'); if (has(step, 'part')) { const p = patternProblem(step.part); if (p) bad(at, `the pattern in "part" cannot be used: ${p}`); } break;
      case 'call': callProblems(step, at, bad); break;
      case 'answer': case 'failRequests': case 'stopAnswering': requestProblems(step[verb], at, bad, verb === 'answer' ? ['status', 'body', 'contentType', 'headers', 'times', 'delayMs'] : verb === 'failRequests' ? ['times'] : []); break;
      case 'database': databaseProblems(step, at, bad); break;
      case 'use': {
        const piece = pieces.get(step.use);
        if (!piece) bad(at, `there is no piece ${quote(step.use)}`);
        if (has(step, 'with')) { const wrong = shapeProblem(step.with); if (wrong) bad(at, `"with" is an object of parameters: ${wrong}`); }
        break;
      }
      case 'forEach':
        if (!(Array.isArray(step.forEach) && step.forEach.length) && !(isText(step.forEach) && /^\$\{[\w.]+\}$/.test(step.forEach))) bad(at, '"forEach" is a list of values');
        if (!isText(step.as) || !/^[A-Za-z]\w{0,40}$/.test(step.as)) bad(at, '"as" names the item inside the steps');
        stepProblems(step.steps, at, ctx, depth + 1);
        break;
      case 'repeat': if (!(Number.isInteger(step.repeat) && step.repeat >= 1 && step.repeat <= 50)) bad(at, '"repeat" is a number of times from 1 to 50'); stepProblems(step.steps, at, ctx, depth + 1); break;
      case 'ifText': if (!filled(step.ifText)) bad(at, '"ifText" is a text the page shows'); stepProblems(step.steps, at, ctx, depth + 1); break;
      case 'whileShown': if (has(step, 'max') && !(Number.isInteger(step.max) && step.max >= 1 && step.max <= 20)) bad(at, '"max" is a number of rounds from 1 to 20'); stepProblems(step.steps, at, ctx, depth + 1); break;
      case 'ifShown': case 'ifNotShown': stepProblems(step.steps, at, ctx, depth + 1); break;
      case 'ifValue': valueConditionProblems(step, at, bad); stepProblems(step.steps, at, ctx, depth + 1); break;
      case 'check': checkProblems(step, at, bad, loc); { const why = cannotFail(step); if (why) bad(at, `this check cannot fail (${why}): say what the code says, or list its line in "notConverted"`); }
        if (step.nth === 'next' && !ctx.cypress) bad(at, '"nth": "next" is how cy.wait counts, and "source.framework" is not Cypress: leave it out');
        break;
      default: break;
    }
  });
}

// The option of a drop-down (<option>): no browser clicks one, also where the code can. (What has
// the role of one is an element like any other.)
function isOption(l) {
  if (!isObject(l)) return false;
  // The last element of the selector, or of the path: what is in quotes and brackets is no name.
  const bare = (t) => t.slice(0, 4000).replace(/'[^']*'|"[^"]*"/g, '');
  if (isText(l.css)) { const last = bare(l.css).trim().split(/[\s>+~]+/).pop(); return /^option(?![\w-])/i.test(last); }
  if (!isText(l.xpath)) return false;
  let path = bare(l.xpath).trim();
  for (let n = 0; n < 200; n++) {
    const end = path.at(-1);
    if (end !== ']' && end !== ')') break;
    const begin = end === ']' ? '[' : '(';
    let depth = 0, k = path.length - 1;
    for (; k >= 0; k--) { if (path[k] === end) depth++; else if (path[k] === begin && --depth === 0) break; }
    if (k < 0) return false;
    if (end === ']') path = path.slice(0, k).trim(); else if (k === 0) path = path.slice(1, -1).trim(); else break;
  }
  return /^(?:[a-z-]+::)?option$/i.test(path.slice(path.lastIndexOf('/') + 1).trim());
}
function nameProblem(name, at, bad) { if (!isText(name) || !NAME.test(name)) bad(at, 'a remembered value has a name in CAPITALS_WITH_UNDERSCORES'); }
function readProblem(read, at, bad, plain) { if (read != null && !(isText(read) && (plain.includes(read) || /^attribute:[A-Za-z][\w:-]{0,60}$/.test(read)))) bad(at, `"read" is ${plain.map(p => `"${p}"`).join(', ')} or "attribute:name"`); }
// The one comparison a check makes: which field, and that its value can be compared.
function compareProblem(o, allowed, at, bad, { required = true } = {}) {
  const given = allowed.filter(k => has(o, k));
  if (!given.length) { if (required) bad(at, `it needs one of ${allowed.join(', ')}`); return; }
  if (given.length > 1) { bad(at, `it compares in more than one way (${given.join(', ')}): make it ${given.length} steps`); return; }
  const k = given[0], v = o[k];
  if (k === 'matches') { const p = patternProblem(v); if (p) bad(at, `the pattern in "matches" cannot be used: ${p}`); }
  else if (k === 'empty' || k === 'present') { if (typeof v !== 'boolean') bad(at, `"${k}" is true or false`); }
  else if (['equalsNumber', 'moreThan', 'atLeast', 'lessThan', 'atMost'].includes(k)) { if (!(Number.isFinite(v) || filled(v))) bad(at, `"${k}" is a number`); }
  else if (!scalar(v) || (typeof v === 'string' && v.length > LIMITS.text)) bad(at, `"${k}" is a text or a number`);
  else if ((k === 'contains' || k === 'notContains') && String(v).trim() === '') bad(at, `"${k}" needs a text`);
}
// Values the run remembered, compared as numbers: { "check": "remembered", "value": "{{TOTAL}}",
// "equalsNumber": "{{BEFORE}} - 1" }. The other side adds and takes away numbers and remembered
// values; each is a value of its own, since a value is read as one number.
const REMEMBERED_COMPARES = ['equalsNumber', 'moreThan', 'atLeast', 'lessThan', 'atMost'];
const REMEMBERED_TERMS = 11;
const ONE_NAME = /^\s*\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}\s*$|^\$\{[\w.]+\}$/;
const TERM = /^(?:\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}|\d+(?:\.\d+)?|\$\{[\w.]+\})/;
/** The values one side adds up: [{ sign: '+' | '-', value: '{{NAME}}' | '12.5' }], or null when it is not that. */
export function termsOf(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? [{ sign: v < 0 ? '-' : '+', value: String(Math.abs(v)) }] : null;
  if (!isText(v) || v.length > 2000) return null;
  const out = [];
  let rest = v.trim(), sign = '+';
  const lead = /^([+-])\s*/.exec(rest);
  if (lead) { sign = lead[1]; rest = rest.slice(lead[0].length); }
  while (out.length <= REMEMBERED_TERMS * 4) {
    const m = TERM.exec(rest);
    if (!m) return null;
    out.push({ sign, value: m[1] ? `{{${m[1]}}}` : m[0] });
    rest = rest.slice(m[0].length);
    const op = /^\s*([+-])\s*/.exec(rest);
    if (!op) break;
    sign = op[1]; rest = rest.slice(op[0].length);
  }
  return rest.trim() === '' ? out : null;
}
const namesIn = (step) => [...JSON.stringify([step.value, ...REMEMBERED_COMPARES.map(k => step[k])]).matchAll(/\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}/g)].map(m => m[1]);
// Steps only when a value the run remembered is so: { "ifValue": "{{MADE_STATUS}}", "is": 201, "steps": [ … ] }
// ("Only if… a remembered value" of the test page: backend lib/stepBlocks.js valueCondition, engine
// conditions.js). Compared whole or as a number, the ways a run's condition has: what it could only
// say looser than code ("contains" there ignores capitals) or not at all is not said.
export const VALUE_CONDITIONS = ['is', 'isNot', 'empty', 'equalsNumber', 'moreThan', 'atLeast', 'lessThan', 'atMost'];
const conditionNames = (step) => [...JSON.stringify([step.ifValue, ...VALUE_CONDITIONS.map(k => step[k])]).matchAll(/\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}/g)].map(m => m[1]);
// A name the platform keeps secret for what it is called (backend lib/variables.js guessSecret, the
// same rule: format.test.js holds the two together): the server refuses a condition that decides by one.
const SECRET_PART = /^(?:PASS(?:WORD|WD|CODE|PHRASE)?|PWD|OTP|PIN|CARD(?:NUMBER|NO|NUM)?|CVV|CVC|SSN|(?:API)?KEY|SECRET|TOKEN)$/;
export function namedSecret(name) {
  const k = String(name ?? '').toUpperCase();
  if (/^HEADER_/.test(k) || k === 'PROXY_URL') return true;
  if (/_(?:URL|HOST|PATH|NAME)$/.test(k)) return false;
  return k.split('_').some(part => SECRET_PART.test(part));
}
function valueConditionProblems(step, at, bad) {
  if (!isText(step.ifValue) || !ONE_NAME.test(step.ifValue)) bad(at, '"ifValue" is one value a step before it remembers: "{{MADE_STATUS}}"');
  const loose = ['contains', 'notContains', 'matches'].filter(k => has(step, k));
  if (loose.length) { bad(at, `"ifValue" compares the value whole or as a number (${VALUE_CONDITIONS.join(', ')}): "${loose[0]}" cannot be said as strictly as the code says it. List the lines in "notConverted"`); return; }
  const given = VALUE_CONDITIONS.filter(k => has(step, k));
  if (given.length !== 1) { bad(at, given.length ? `it compares in more than one way (${given.join(', ')}): one condition asks one thing` : `"ifValue" needs one of ${VALUE_CONDITIONS.join(', ')}`); return; }
  const k = given[0], v = step[k];
  if (k === 'empty') { if (typeof v !== 'boolean') bad(at, '"empty" is true or false'); }
  else if (REMEMBERED_COMPARES.includes(k)) {
    const terms = termsOf(v);
    if (!terms) bad(at, isText(v) && /[*/()[\]]/.test(v) ? `"${k}" adds and takes away, nothing else: twice a price is "{{PRICE}} + {{PRICE}}"` : `"${k}" is a number, a "{{NAME}}", or several of them joined by + and -`);
    else if (terms.length > REMEMBERED_TERMS) bad(at, `"${k}" adds at most ${REMEMBERED_TERMS} values`);
  } else if (!scalar(v) || (typeof v === 'string' && v.length > 2000)) bad(at, `"${k}" is a text or a number`);
  // Whether the steps ran is seen by everybody who sees the run: nothing secret decides it.
  const secret = conditionNames(step).find(n => SECRET_FIELD.test(n) || namedSecret(n));
  if (secret) bad(at, `{{${secret}}} is named like a secret, and whether the steps of an "ifValue" ran would tell something of it. A value that is none is remembered under another name`);
}
// Where a remembered value was read from, when it may be a sign-in: what a cookie, an authorization
// header or a field named like a password holds.
function keptSecretly(r) {
  if (isText(r.header)) return /cookie|authorization/i.test(r.header) || SECRET_FIELD.test(r.header);
  if (isText(r.at)) return SECRET_FIELD.test(r.at);
  if (isText(r.column)) return SECRET_FIELD.test(r.column);
  return r.read === 'value' && SECRET_FIELD.test(JSON.stringify(r.on ?? ''));
}
const keptEntries = (s) => (s.call || s.database || s.check === 'request' ? (Array.isArray(s.remember) ? s.remember.filter(isObject) : []) : isText(s.remember) ? [{ name: s.remember, on: s.on, read: s.read, count: s.count }] : []);
// A check of remembered values (written out) whose values may be a secret, or that holds whatever
// they are: why, or null.
function rememberedProblem(steps, secrets, kept = new Map()) {
  for (const s of steps) {
    if (s.check === 'remembered') {
      for (const n of namesIn(s)) {
        if (secrets.has(n)) return `{{${n}}} is a secret setting: what a check of remembered values compares is shown when it is not a number`;
        if (kept.has(n) && keptSecretly(kept.get(n))) return `{{${n}}} is kept from what may be a sign-in (a cookie, a token, a password): what a check of remembered values compares is shown when it is not a number`;
      }
      const own = ONE_NAME.exec(String(s.value ?? ''))?.[1], k = REMEMBERED_COMPARES.find(x => has(s, x)), terms = k ? termsOf(s[k]) : null;
      // A setting is written into the step: "Check 5 is 5" holds whatever the page does.
      if (own && !kept.has(own)) return `this check cannot fail ({{${own}}} is no value a step before it remembers, so it is written in): its "value" is remembered by a step before it`;
      const n = terms && terms.length === 1 && /^\d/.test(terms[0].value) ? (terms[0].sign === '-' ? -1 : 1) * Number(terms[0].value) : null;
      if (own && n != null && /\.length$/.test(String(kept.get(own)?.at ?? '')) && ((k === 'atLeast' && n <= 0) || (k === 'moreThan' && n < 0))) return 'this check cannot fail (a length is never less than 0): say what the code says, or list its line in "notConverted"';
    }
    if (has(s, 'ifValue')) {
      const own = ONE_NAME.exec(String(s.ifValue ?? ''))?.[1];
      // A setting is written into the step, or given by an environment before the test begins: the
      // steps it decides are known then. Only what a run read on the way decides on the way.
      if (!own || !kept.has(own)) return `"ifValue" looks at a value a step before it remembers${own ? `, and {{${own}}} is none` : ''}: what a setting decides is known before the test runs (convert the steps that run for the code's own setting and list the others in "notConverted")`;
      for (const n of conditionNames(s)) {
        if (secrets.has(n)) return `{{${n}}} is a secret setting: whether the steps of an "ifValue" ran would tell something of it`;
        if (kept.has(n) && keptSecretly(kept.get(n))) return `{{${n}}} is kept from what may be a sign-in (a cookie, a token, a password): whether the steps of an "ifValue" ran would tell something of it`;
      }
    }
    for (const r of keptEntries(s)) kept.set(r.name, r);
    if (Array.isArray(s.steps)) { const why = rememberedProblem(s.steps, secrets, kept); if (why) return why; }
  }
  return null;
}
// Rules about a body or a header: [{ "at": "$.total", "is": 42 }] or [{ "header": "x-id", "present": true }].
// `has`: the object at `at` has that field, whatever it holds (null too); `present` is there and not null.
// `notContains` reads the whole answer as text: on a field or a header it would pass where nothing was read,
// and so it would in a request check, whose body may not have been kept (a redirect, past its first 100 KB):
// only the answer of a `call` (read up to 1 MB) has it.
const VALUE_RULE = ['is', 'isNot', 'contains', 'notContains', 'matches', 'present', 'has', 'moreThan', 'atLeast', 'lessThan', 'atMost', 'count', 'type', 'oneOf'];
// A path of names and places alone, as the engine walks one by itself (networkAssertEvaluator resolveSimplePath).
const PLAIN_PATH = /^\$(?:\.[A-Za-z0-9_$-]+|\[\d+\]|\['(?:[^'\\]|\\.)*'\]|\["(?:[^"\\]|\\.)*"\])*$/;
const LIMIT_VALUE = /^\s*-?\d+(?:\.\d+)?\s*$|^\s*\{\{\s*[A-Z][A-Z0-9_]*\s*\}\}\s*$|^\$\{[\w.]+\}$/;
// A path that reads several values ($.items[*].id, $..id, $.items[?(@.a)], a slice or a union): the
// engine compares the list they make (networkAssertEvaluator.js resolveSubject, the same test), so
// "isNot" holds of every list and "present" as soon as one of them has it.
const readsSeveral = (p) => /\[\*\]|\.\.|\[\?|,|:/.test(String(p).replace(/\[(['"]).*?\1\]/g, ''));
function valueRuleProblems(list, at, bad, field, { wholeAnswer = false } = {}) {
  if (list == null) return;
  if (!Array.isArray(list) || !list.every(isObject)) { bad(at, `"${field}" is a list of rules such as { "at": "$.id", "present": true }`); return; }
  for (const r of list) {
    for (const k of Object.keys(r)) if (!['at', 'header', ...VALUE_RULE].includes(k)) bad(at, `"${k}" is not part of a rule in "${field}"`);
    if (has(r, 'at') && !(isText(r.at) && /^\$/.test(r.at))) bad(at, `"at" is a path in the body that starts with $, such as $.items[0].price`);
    const given = VALUE_RULE.filter(k => has(r, k));
    if (given.length !== 1) bad(at, `a rule in "${field}" has exactly one of ${VALUE_RULE.join(', ')}`);
    else if (isText(r.at) && readsSeveral(r.at) && (given[0] === 'isNot' || (given[0] === 'present' && r.present !== false))) bad(at, `this check cannot fail as the code's (${given[0] === 'isNot' ? '"isNot" on a path of several values compares their list, which is never one value' : '"present": true on a path of several values holds when one of them has it'}): on ${r.at} say "contains" (one of them is), "count" (how many have it) or "present": false (none has it); what the code asks of every item is listed in "notConverted"`);
    else if (given[0] === 'matches') { const p = patternProblem(r.matches); if (p) bad(at, `the pattern in "${field}" cannot be used: ${p}`); }
    else if (given[0] === 'has') {
      if (!filled(r.has) || r.has.length > 200) bad(at, '"has" is the name of a field: { "at": "$.profile", "has": "bio" }');
      if (has(r, 'header')) bad(at, '"has" is about a field of the body, not a header');
      else if (has(r, 'at') && isText(r.at) && !(r.at.length <= 400 && PLAIN_PATH.test(r.at))) bad(at, '"has" goes with an "at" that names one object by names and places, such as $.profile or $.items[0] (no *, .., ? or -1)');
    } else if (given[0] === 'notContains') {
      if (!wholeAnswer) bad(at, `"notContains" goes in the "answer" of a "call": in "${field}" of a request check it would pass where its body was not kept (a redirect, a long body): list the line`);
      else if (has(r, 'at') || has(r, 'header')) bad(at, '"notContains" reads the whole answer as text: leave "at" and "header" out (what a field or a header does not hold cannot be said: list the line)');
      else if (!((isText(r.notContains) && r.notContains.trim()) || Number.isFinite(r.notContains))) bad(at, '"notContains" needs a text');
    } else if (given[0] === 'atLeast' || given[0] === 'atMost') {
      const k = given[0], v = r[k];
      if (!has(r, 'at') || has(r, 'header')) bad(at, `"${k}" is about a field of the body: it goes with "at"`);
      else if (!(Number.isFinite(v) || (isText(v) && LIMIT_VALUE.test(v)))) bad(at, `"${k}" is a number`);
      // A field that holds nothing reads as 0.
      else if (k === 'atLeast' && Number.isFinite(Number(v)) && String(v).trim() !== '' && Number(v) <= 0) bad(at, '"atLeast" of 0 or less holds also for a field that holds nothing (it reads as 0): list the line in "notConverted"');
    }
  }
}
// `status`: a call may keep the status it answered, by itself ({ "name": "MADE_STATUS", "status": true }).
function keptProblems(list, at, bad, fields, { status = false } = {}) {
  if (list == null) return;
  if (!Array.isArray(list) || !list.every(isObject)) { bad(at, '"remember" is a list such as [{ "name": "ORDER_ID", "at": "$.id" }]'); return; }
  for (const r of list) {
    nameProblem(r.name, at, bad);
    for (const k of Object.keys(r)) if (k !== 'name' && !fields.includes(k) && !(status && k === 'status')) bad(at, `"${k}" is not part of "remember"`);
    if (status && has(r, 'status')) { if (r.status !== true || fields.some(f => has(r, f))) bad(at, 'the status a call answered is kept by itself: { "name": "MADE_STATUS", "status": true }'); continue; }
    if (!fields.some(f => filled(r[f]))) bad(at, `"remember" says where the value is: ${fields.map(f => `"${f}"`).join(' or ')}${status ? ', or "status": true' : ''}`);
  }
}
function statusProblem(status, at, bad) { if (Array.isArray(status)) { if (!status.length || status.length > 20 || !status.every(s => Number.isInteger(s) && s >= 100 && s <= 599)) bad(at, '"status" is a number such as 201, or a list of those it may be'); return; } if (status != null && !(Number.isInteger(status) && status >= 100 && status <= 599)) bad(at, '"status" is a number such as 201'); }
function callProblems(step, at, bad) {
  const c = step.call;
  if (!isObject(c)) { bad(at, '"call" is { "method": …, "url": … }'); return; }
  for (const k of Object.keys(c)) if (!['method', 'url', 'headers', 'body', 'signedIn'].includes(k)) bad(at, k === 'wrongOnPurpose' ? '"wrongOnPurpose" stands beside "call", not in it' : `"${k}" is not part of a call`);
  if (has(step, 'wrongOnPurpose') && step.wrongOnPurpose !== true) bad(at, '"wrongOnPurpose" is true, or left out');
  if (c.method != null && !METHODS.includes(String(c.method).toUpperCase())) bad(at, `${quote(c.method)} is not a method`);
  if (!filled(c.url) || !/^(?:https?:\/\/|\/|\{\{|\$\{)/.test(c.url.trim())) bad(at, '"url" is a whole address, or a path on the site that is open');
  if (c.headers != null && !(isObject(c.headers) && Object.values(c.headers).every(scalar))) bad(at, '"headers" is an object of texts');
  else for (const [k, v] of Object.entries(c.headers || {})) if (/^(?:authorization|cookie|x-api-key|.*token.*)$/i.test(k) && !/\{\{/.test(String(v))) bad(at, `the header ${k} is written into the file: make its value a secret setting and write {{NAME}}`);
  if (has(c, 'signedIn') && typeof c.signedIn !== 'boolean') bad(at, '"signedIn" is true or false');
  // Form fields are an object under the form content type, each a text or a number: sent as a form.
  const type = contentTypeOf(c.headers);
  if (/^\s*multipart\/form-data/i.test(type)) bad(at, 'a form with a file cannot be sent: list the line in "notConverted"');
  else if (FORM_TYPE.test(type) && c.body != null && !isText(c.body)) {
    const wrong = isObject(c.body) ? Object.entries(c.body).find(([, v]) => !scalar(v)) : null;
    // A run fills in values only: a name with {{NAME}} in it would go out as it is written.
    const named = isObject(c.body) ? Object.keys(c.body).find(k => /\{\{|\$\{/.test(k)) : null;
    if (!isObject(c.body)) bad(at, 'form fields are an object: { "name": "value" }');
    else if (wrong) bad(at, `a form's fields are texts and numbers: ${quote(wrong[0])} is ${Array.isArray(wrong[1]) ? 'a list' : wrong[1] === null ? 'null' : 'an object'}`);
    else if (named != null) bad(at, `a form field's name is written out, a run fills in only values: ${quote(named)}`);
  }
  // "any": whatever it answers fails the call no more than the code lets it (Cypress: failOnStatusCode: false).
  if (step.status !== 'any') { if (typeof step.status === 'string') bad(at, '"status" is a number such as 201, a list of those it may be, or "any": whatever it answers (Cypress: failOnStatusCode: false)'); else statusProblem(step.status, at, bad); }
  valueRuleProblems(step.answer, at, bad, 'answer', { wholeAnswer: true }); keptProblems(step.remember, at, bad, ['at', 'header'], { status: true });
}
const FORM_TYPE = /^\s*application\/x-www-form-urlencoded/i;
const contentTypeOf = (headers) => { const k = isObject(headers) ? Object.keys(headers).find(n => n.trim().toLowerCase() === 'content-type') : null; return k == null ? '' : String(headers[k] ?? ''); };
/** Is this call's body sent as form fields? An object under the form content type is. */
export const sentAsForm = (c) => isObject(c) && isObject(c.body) && FORM_TYPE.test(contentTypeOf(c.headers));
function requestProblems(r, at, bad, extra) {
  if (!isObject(r)) { bad(at, 'it is { "address": … }'); return; }
  for (const k of Object.keys(r)) if (!['address', 'method', ...extra].includes(k)) bad(at, `"${k}" does not go here`);
  if (!filled(r.address)) bad(at, '"address" says which requests: a path or an address, with * for any part');
  if (r.method != null && !METHODS.includes(String(r.method).toUpperCase())) bad(at, `${quote(r.method)} is not a method`);
  statusProblem(r.status, at, bad);
  if (r.times != null && !(Number.isInteger(r.times) && r.times > 0)) bad(at, '"times" is how many of the requests');
}
function databaseProblems(step, at, bad) {
  const d = step.database;
  if (!isObject(d)) { bad(at, '"database" is { "connection": "{{DATABASE_URL}}", "query": … }'); return; }
  for (const k of Object.keys(d)) if (!['connection', 'query', 'write'].includes(k)) bad(at, `"${k}" is not part of "database"`);
  if (!filled(d.connection) || !/^\{\{\s*[A-Z][A-Z0-9_]*\s*\}\}$/.test(d.connection.trim())) bad(at, '"connection" names a secret setting that holds the database\'s address: "{{DATABASE_URL}}"');
  if (!filled(d.query)) bad(at, '"query" is the question to ask');
  if (step.rows != null) { if (!isObject(step.rows)) bad(at, '"rows" is { "is": 1 }'); else compareProblem(step.rows, COUNT_COMPARES, at, bad); }
  if (step.cells != null && !(Array.isArray(step.cells) && step.cells.every(c => isObject(c) && filled(c.column)))) bad(at, '"cells" is a list such as [{ "column": "status", "is": "paid" }]');
  else for (const c of step.cells || []) compareProblem(c, TEXT_COMPARES, at, bad);
  keptProblems(step.remember, at, bad, ['column']);
}
// The steps of 2026-12-01: about the browser, and about an element in ways of their own.
function newStepProblems(step, verb, at, bad) {
  const v = step[verb], only = (allowed) => { for (const k of Object.keys(v)) if (!allowed.includes(k)) bad(at, `"${k}" is not part of "${verb}"`); };
  switch (verb) {
    case 'drag':
      if (has(step, 'by') === has(step, 'to')) bad(at, 'a drag has "to" (what it is dropped on) or "by": { "x": 30, "y": 0 }');
      else if (has(step, 'by')) { if (!isObject(step.by) || ![step.by.x, step.by.y].every(n => Number.isFinite(n) && Math.abs(n) <= 10000)) bad(at, '"by" is { "x": 30, "y": 0 }, in pixels'); }
      else for (const p of locatorProblems(step.to)) bad(`${at} (drag, "to")`, p);
      // Where on "to" the mouse lets go, and how many times it moves on the way there.
      if (has(step, 'by') && (has(step, 'at') || has(step, 'moves'))) bad(at, '"at" and "moves" go with "to": a drag "by" a distance says where it lets go, and moves the mouse ten times');
      if (has(step, 'moves') && !(Number.isInteger(step.moves) && step.moves >= 2 && step.moves <= 100)) bad(at, '"moves" is how many times the mouse moves between pressing and letting go: a whole number from 2 to 100');
      break;
    case 'setValue': if (!scalar(v)) bad(at, '"setValue" is the value a script would set, such as "25" for a slider'); else if (isText(v) && v.trim() && !/\{\{|\$\{/.test(v) && SECRET_FIELD.test(JSON.stringify(step.on || ''))) bad(at, 'a password is written into the file: make it a secret setting and write {{NAME}}'); break;
    case 'setCookie': if (!isObject(v) || !filled(v.name) || !(v.value == null || scalar(v.value))) { bad(at, '"setCookie" is { "name": "theme", "value": "dark" }'); break; } only(['name', 'value', 'domain', 'path', 'secure', 'httpOnly', 'sameSite', 'expires']);
      if (isText(v.value) && v.value.trim() && !/\{\{|\$\{/.test(v.value) && SECRET_FIELD.test(v.name)) bad(at, 'what looks like a sign-in is written into the file: make it a secret setting and write {{NAME}}'); break;
    case 'deleteCookies': if (v !== true && !filled(v)) bad(at, '"deleteCookies" is true, or the name of one'); break;
    case 'setStorage': if (!isObject(v) || !filled(v.key) || !(v.value == null || scalar(v.value))) { bad(at, '"setStorage" is { "key": "theme", "value": "dark" }'); break; } only(['key', 'value']);
      if (isText(v.value) && v.value.trim() && !/\{\{|\$\{/.test(v.value) && SECRET_FIELD.test(v.key)) bad(at, 'what looks like a sign-in is written into the file: make it a secret setting and write {{NAME}}'); break;
    case 'clearStorage': if (v !== true && !filled(v)) bad(at, '"clearStorage" is true, or the key of one value'); break;
    case 'windowSize': if (!isObject(v) || ![v.width, v.height].every(n => Number.isInteger(n) && n >= 100 && n <= 5000)) bad(at, '"windowSize" is { "width": 375, "height": 667 }'); else only(['width', 'height']); break;
    case 'clock':
      if (v !== true && !(isText(v) && (/\$\{|\{\{/.test(v) || !Number.isNaN(Date.parse(v)))) && !(Number.isFinite(v) && v >= 0)) bad(at, '"clock" is a time such as "2026-12-24T18:00:00Z" (or milliseconds since 1970), or true for now: from here on the page\'s clock stands still');
      // Only the date stands still and timers go on (Cypress's cy.clock(t, ["Date"]), Playwright's setFixedTime).
      if (has(step, 'dateOnly') && step.dateOnly !== true) bad(at, '"dateOnly" is true (only the page\'s date stands still, its timers go on), or left out');
      break;
    case 'clockForward': if (!(Number.isInteger(v) && v >= 0 && v <= 34560000000)) bad(at, '"clockForward" is how many milliseconds the page\'s clock goes on'); break;
    case 'location': if (!isObject(v) || !(Number.isFinite(v.latitude) && Math.abs(v.latitude) <= 90 && Number.isFinite(v.longitude) && Math.abs(v.longitude) <= 180)) bad(at, '"location" is { "latitude": 48.85, "longitude": 2.35 }'); else only(['latitude', 'longitude']); break;
    case 'newTab': if (v !== true && !(filled(v) && /^(?:https?:\/\/|\{\{|\$\{|about:blank$)/.test(v.trim()))) bad(at, '"newTab" is true, or the whole address to open in it'); break;
    default: break;
  }
  if (['clock'].includes(verb)) return;
  if (has(step, 'session') && step.session !== true) bad(at, '"session" is true for the session storage, or left out');
  if (has(step, 'tookLessThan') && !(Number.isInteger(step.tookLessThan) && step.tookLessThan > 0)) bad(at, '"tookLessThan" is a time in milliseconds');
}
function checkProblems(step, at, bad, loc) {
  const c = step.check;
  if (ELEMENT_CHECKS.has(c)) loc('on', `check ${c}`);
  else if (has(step, 'on')) loc('on', `check ${c}`);
  if (has(step, 'each') && step.each !== true) bad(at, '"each" is true, or left out');
  if (c === 'text' && has(step, 'read') && !['shown', 'held'].includes(step.read)) bad(at, '"read" is "shown" (as a person reads it) or "held" (as the page wrote it), and is left out to compare as the framework does');
  if (c === 'text' && has(step, 'exactSpaces')) {
    if (step.exactSpaces !== true) bad(at, '"exactSpaces" is true (the code compares the text letter for letter, spaces and line breaks as they are), or left out');
    else if (!['is', 'isNot', 'contains', 'notContains'].some(k => has(step, k)) || ((has(step, 'is') || has(step, 'isNot')) && String(step.is ?? step.isNot).trim() === '')) bad(at, '"exactSpaces" goes with a text to compare: "is", "isNot", "contains" or "notContains"');
  }
  if (c === 'text' || c === 'value') compareProblem(step, TEXT_COMPARES, at, bad);
  if (c === 'address' || c === 'title') compareProblem(step, PAGE_COMPARES, at, bad);
  if (c === 'address' && has(step, 'part') && step.part !== 'path' && ADDRESS_PARTS.includes(step.part)) { /* compared as the browser has it */ } else if (c === 'address' && has(step, 'part')) { if (step.part !== 'path') bad(at, '"part" is "path": the address without its site, its ? and its #'); else if (has(step, 'is') ? !/^(?:\/|\$\{|\{\{)/.test(String(step.is)) : has(step, 'contains') && /\{\{/.test(String(step.contains))) bad(at, '"part": "path" goes with "is" (a path that begins with /) or "contains" (a text without {{NAME}})'); }
  if (c === 'attribute') { if (!filled(step.name)) bad(at, '"name" is the attribute\'s name'); compareProblem(step, ATTRIBUTE_COMPARES, at, bad); }
  if (c === 'class') { if (!filled(step.name) || /\s/.test(step.name.trim())) bad(at, '"name" is one class'); if (has(step, 'present') && typeof step.present !== 'boolean') bad(at, '"present" is true or false'); }
  if (c === 'style') { if (!isText(step.name) || !STYLE_NAME.test(step.name)) bad(at, '"name" is a style as CSS writes it, such as background-color'); compareProblem(step, ['is', 'isNot'], at, bad); }
  if (c === 'count') { compareProblem(step, COUNT_COMPARES, at, bad); for (const k of COUNT_COMPARES) if (has(step, k) && !(Number.isInteger(step[k]) && step[k] >= 0) && !(isText(step[k]) && (/^\$\{[\w.]+\}$/.test(step[k]) || /^\{\{[A-Z][A-Z0-9_]*\}\}$/.test(step[k].trim())))) bad(at, `"${k}" is a whole number`); }
  if (c === 'textOnPage' || c === 'textNotOnPage') { if (!filled(step.text)) bad(at, '"text" is what the page says'); }
  if (c === 'list') {
    for (const p of locatorProblems(step.items)) bad(`${at} (check list, "items")`, p);
    if (has(step, 'of') && !filled(step.of)) bad(at, '"of" is a CSS selector inside each item');
    readProblem(step.read, at, bad, ['text', 'shown', 'held']);
    const rules = ['sorted', 'same', 'unique', 'exactly', 'every', 'some', 'none', 'count'].filter(k => has(step, k));
    if (!rules.length) bad(at, 'it needs one of sorted, same, unique, exactly, every, some, none, count');
    if (has(step, 'sorted') && !['ascending', 'descending'].includes(step.sorted)) bad(at, '"sorted" is "ascending" or "descending"');
    if (has(step, 'by') && !['text', 'number', 'date', 'characters'].includes(step.by)) bad(at, '"by" is "text" (as a person orders it), "characters" (as a program does: capitals first), "number" or "date"');
    for (const k of ['same', 'unique']) if (has(step, k) && step[k] !== true) bad(at, `"${k}" is true, or left out`);
    if (has(step, 'exactly') && !(Array.isArray(step.exactly) && step.exactly.length && step.exactly.length <= 500 && step.exactly.every(scalar))) bad(at, '"exactly" is the texts in order');
    for (const k of ['every', 'some', 'none']) if (has(step, k)) { if (!isObject(step[k])) bad(at, `"${k}" is { "contains": … }`); else compareProblem(step[k], TEXT_COMPARES, at, bad); }
    if (has(step, 'count')) { if (!isObject(step.count)) bad(at, '"count" is { "is": 6 }'); else compareProblem(step.count, COUNT_COMPARES, at, bad); }
  }
  if (c === 'looksSame' && has(step, 'ignore') && !(Array.isArray(step.ignore) && step.ignore.every(filled))) bad(at, '"ignore" is a list of CSS selectors');
  // The page from top to bottom, and how much of the picture the code lets differ.
  if (c === 'looksSame' && has(step, 'whole')) { if (step.whole !== true) bad(at, '"whole" is true (the page from top to bottom, also below the window), or left out'); else if (has(step, 'on')) bad(at, '"whole" goes without "on": it is about the page'); }
  if (c === 'looksSame' && has(step, 'mayDiffer')) {
    const m = step.mayDiffer;
    if (!isObject(m) || !has(m, 'share')) bad(at, '"mayDiffer" is { "share": 0.02 }: the part of the picture the code lets differ');
    else { for (const k of Object.keys(m)) if (k !== 'share') bad(at, `"${k}" is not part of "mayDiffer"`); if (!(typeof m.share === 'number' && Number.isFinite(m.share) && m.share >= 0 && m.share < 1)) bad(at, '"share" is a number from 0 to under 1: 0.02 is 2%'); }
  }
  // The parts the code leaves out of the scan, as they are: a name the run fills in is not a selector.
  if (c === 'accessible' && has(step, 'ignore') && !(Array.isArray(step.ignore) && step.ignore.length >= 1 && step.ignore.length <= 20 && step.ignore.every(s => filled(s) && s.length <= 1000 && !s.includes('{{')))) bad(at, '"ignore" is a list of 1 to 20 CSS selectors the code leaves out of the scan, without {{NAME}}');
  if (c === 'accessible' && has(step, 'bestPractice') && step.bestPractice !== true) bad(at, '"bestPractice" is true (axe\'s best-practice rules are run as well, as the code runs them), or left out');
  if (c === 'accessible' && has(step, 'frames') && typeof step.frames !== 'boolean') bad(at, '"frames" is false (the code\'s scan stays in the top page) or true (it looks inside the frames of the page too), or left out');
  if (c === 'accessible') { if (has(step, 'standard') && !['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'].includes(step.standard)) bad(at, '"standard" is wcag2a, wcag2aa, wcag21aa or wcag22aa'); if (has(step, 'failOn') && !['critical', 'serious', 'all'].includes(step.failOn)) bad(at, '"failOn" is critical, serious or all'); }
  if (c === 'request' || c === 'noRequest') {
    if (!filled(step.address)) bad(at, '"address" says which requests: a path or an address, with * for any part');
    if (step.method != null && !METHODS.includes(String(step.method).toUpperCase())) bad(at, `${quote(step.method)} is not a method`);
    statusProblem(step.status, at, bad); valueRuleProblems(step.answer, at, bad, 'answer'); valueRuleProblems(step.sent, at, bad, 'sent'); keptProblems(step.remember, at, bad, ['at', 'header']);
    if (step.times != null && !(Number.isInteger(step.times) && step.times > 0)) bad(at, '"times" is how many such requests the step before makes');
  }
  if (c === 'request' && has(step, 'same') && step.same !== true) bad(at, '"same" is true (about the same request as the check before it), or left out');
  if (c === 'request' && has(step, 'nth')) {
    if (step.nth !== 'next') bad(at, '"nth" is "next" (the next such request, as cy.wait takes it), or left out');
    else if (step.times != null || step.same === true) bad(at, '"nth": "next" is a request of its own: not with "times" or "same"');
  }
  if (c === 'property') { if (!isText(step.name) || !PROPERTY.test(step.name)) bad(at, '"name" is a property such as naturalWidth, validationMessage or dataset.id'); compareProblem(step, STORED_COMPARES, at, bad); }
  if (c === 'size') { if (!['width', 'height', 'x', 'y'].includes(step.name)) bad(at, '"name" is width, height, x or y'); compareProblem(step, SIZE_COMPARES, at, bad); }
  if (c === 'cookie' || c === 'storage') { if (!filled(step.name)) bad(at, `"name" is the name of the ${c === 'cookie' ? 'cookie' : 'stored value'}`); if (has(step, 'session') && step.session !== true) bad(at, '"session" is true for the session storage, or left out'); compareProblem(step, STORED_COMPARES, at, bad); }
  if (c === 'tabs') compareProblem(step, COUNT_COMPARES, at, bad);
  if (c === 'anyOf') {
    const list = step.checks;
    if (!Array.isArray(list) || list.length < 2 || list.length > 8) bad(at, '"checks" is a list of 2 to 8 checks: one of them has to be so');
    else list.forEach((one, i) => {
      const here = `${at}, check ${i + 1} of "anyOf"`;
      if (!isObject(one) || !ANY_OF.includes(one.check)) { bad(here, `it is a check of its own, one of ${ANY_OF.join(', ')}`); return; }
      for (const k of Object.keys(one)) if (k !== 'check' && !CHECK_FIELDS[one.check].includes(k)) bad(here, `"${k}" does not go with "check ${one.check}" here`);
      checkProblems(one, here, bad, (field, label = field) => { for (const p of locatorProblems(one[field])) bad(`${here} (${label})`, p); });
      const why = cannotFail(one);
      if (why) bad(here, `it cannot fail (${why}), so neither can the whole`);
    });
  }
  if (c === 'remembered') {
    if (!isText(step.value) || !ONE_NAME.test(step.value)) bad(at, '"value" is one remembered value: "{{TOTAL}}"');
    const given = REMEMBERED_COMPARES.filter(k => has(step, k));
    if (given.length !== 1) bad(at, given.length ? `it compares in more than one way (${given.join(', ')}): make it ${given.length} steps` : `it needs one of ${REMEMBERED_COMPARES.join(', ')}`);
    else {
      const v = step[given[0]], terms = termsOf(v);
      if (!terms) bad(at, isText(v) && /[*/()[\]]/.test(v) ? `"${given[0]}" adds and takes away, nothing else: twice a price is "{{PRICE}} + {{PRICE}}"` : `"${given[0]}" is a number, a "{{NAME}}", or several of them joined by + and -`);
      else if (terms.length > REMEMBERED_TERMS) bad(at, `"${given[0]}" adds at most ${REMEMBERED_TERMS} values`);
    }
    // What it reads is shown when it does not read as a number: never a secret.
    const secret = namesIn(step).find(n => SECRET_FIELD.test(n));
    if (secret) bad(at, `{{${secret}}} reads like a secret: what is compared is shown when it is not a number`);
  }
  if (c === 'download') {
    if (has(step, 'name')) { if (!isObject(step.name)) bad(at, '"name" is { "is": "orders.csv" }'); else compareProblem(step.name, ['is', 'contains', 'matches'], at, bad); }
    if (has(step, 'contains') && !filled(step.contains)) bad(at, '"contains" is a text in the file');
    if (has(step, 'notEmpty') && step.notEmpty !== true) bad(at, '"notEmpty" is true, or left out');
  }
}

// ── What does not belong into a file ─────────────────────────────────────────

// Texts that are secrets by their shape, wherever they stand.
// (Bounded, and each begins where a word begins: a long text is read once.)
// A JSON web token: wherever it begins in a word, two parts of it with a dot between them.
const isToken = (v) => v.includes('eyJ') && v.split(/[^\w.-]+/).some((run) => { const parts = run.split('.'); return parts.some((p, i) => { const k = p.indexOf('eyJ'); return k >= 0 && p.length - k >= 13 && (parts[i + 1] || '').length >= 10; }); });
const SHAPES = [/\bAKIA[0-9A-Z]{16}\b/, /\bgh[pousr]_\w{20}/, /\bsk-[\w-]{16}/, /\bxox[abprs]-[\w-]{8}/, /-----BEGIN [A-Z ]{0,30}PRIVATE KEY/, /\b(?:Bearer|Basic)\s{1,4}[A-Za-z0-9+/._=-]{12}/];
/** A text that holds what looks like a key or a token (also the words of a known fault, lib/expectedFailure.js). */
export const looksLikeKey = (v) => typeof v === 'string' && (isToken(v) || SHAPES.some(re => re.test(v)));
// Every part of them is bounded and begins where a word begins: a long text is read once.
const IN_ADDRESS = /:\/\/[^/\s:@{}]{1,100}:[^/\s@{}]{1,200}@/, IN_QUERY = /[?&]([\w.-]{1,60})=([^&\s{}$#]{1,400})/g, IN_BODY = /(?<![\w.-])([\w.-]{1,60})["']?\s{0,4}[:=]\s{0,4}["']([^"'{}$]{1,400})["']/g, IN_FORM = /(?:^|&)([\w.-]{1,60})=([^&{}$]{1,400})/g;
function secretProblems(doc, bad) {
  const said = new Set();
  const tell = (where, what) => { if (said.has(where + what)) return; said.add(where + what); bad(where, what); };
  const MAKE = 'make it a secret setting and write {{NAME}}';
  const text = (v, where) => {
    if (v.length > LIMITS.text) { tell(where, `a text in it is longer than ${LIMITS.text} characters`); return; }
    if (isToken(v) || SHAPES.some(re => re.test(v))) tell(where, `it holds what looks like a key or a token: ${MAKE}`);
    if (IN_ADDRESS.test(v)) tell(where, `it holds a password in an address: ${MAKE}`);
    for (const m of v.matchAll(IN_QUERY)) if (SECRET_FIELD.test(m[1])) tell(where, `the address holds a value for ${quote(m[1])}: ${MAKE}`);
  };
  // `named`: keys here are names of the person's own (a body, a row, parameters), so a key that
  // is called a password says what its value is.
  // `sent`: it is what a request sends, where nothing is wrong on purpose by being said to be.
  // `step`: it is a step (it stands in "steps"); `call`: the nearest step above that calls.
  const walk = (v, where, named = false, sent = false, step = false, call = null) => {
    if (typeof v === 'string') { text(v, where); if (named && v.length <= LIMITS.text) for (const re of [IN_BODY, IN_FORM]) for (const m of v.matchAll(re)) if (SECRET_FIELD.test(m[1]) && m[2].trim()) tell(where, `${quote(m[1])} has a value there: ${MAKE}`); return; }
    if (Array.isArray(v)) { for (const x of v) walk(x, where, named, sent, step, call); return; }
    if (!isObject(v)) return;
    if (v.wrongOnPurpose === true && sent) tell(where, '"wrongOnPurpose" goes on a step that types, beside "call" (for the passwords its body holds), on a "with" or on a row, and not on what is sent');
    // A sign-in is as often a cookie or a stored value as it is a password.
    for (const [of, k] of [['setCookie', 'name'], ['setStorage', 'key']]) {
      const s = v[of];
      if (isObject(s) && typeof s[k] === 'string' && s[k].length <= LIMITS.text && SECRET_FIELD.test(s[k]) && literal(s.value)) tell(where, `${quote(s[k])} has a value there: ${MAKE}`);
    }
    if (step && isObject(v.call)) call = v;
    // The body of that call: "wrongOnPurpose" beside "call" exempts the passwords in it, as one beside
    // them does (a "with", a row), and nothing further down.
    const ofCall = call != null && v === call.call.body, onPurpose = (v.wrongOnPurpose === true && !sent) || (ofCall && call.wrongOnPurpose === true);
    for (const [k, x] of Object.entries(v)) {
      if (k === 'src' || k === 'id') continue;
      if (named && literal(x) && SECRET_FIELD.test(k) && !onPurpose) tell(where, `${quote(k)} has a value there: ${MAKE}. ${ofCall ? 'One that is wrong on purpose has "wrongOnPurpose": true beside "call"' : sent ? 'One that is wrong on purpose is given by a row or a "with" that says so, and written ${name} here' : 'One that is wrong on purpose has "wrongOnPurpose": true beside it'}`);
      walk(x, where, named || ['body', 'headers', 'with', 'defaults', 'rows', 'forEach'].includes(k), sent || k === 'body' || k === 'headers', k === 'steps', call);
    }
  };
  for (const s of doc.settings) if (isObject(s) && s.secret !== true) { text(String(s.value ?? ''), `setting ${s.name}`); text(String(s.about ?? ''), `setting ${s.name}`); }
  for (const p of doc.pieces) if (isObject(p)) walk(p, `piece ${quote(p.id || '')}`);
  for (const t of doc.tests) if (isObject(t)) walk(t, `test ${quote(t.title || t.id || '')}`);
  doc.notConverted.forEach((n, i) => { if (isObject(n)) { text(String(n.what ?? ''), `notConverted ${i + 1}`); text(String(n.why ?? ''), `notConverted ${i + 1}`); } });
}

// A check that holds on every page: it would say "passed" and prove nothing.
const WHOLE_PAGE = /^(?:html|body|:root|\*|html\s*>?\s*body|body\s*>?\s*\*)$/i, WHOLE_PATH = /^(?:\/html(?:\/body)?|\/\/html|\/\/body|\/\/\*)$/i;
const isWholePage = (l) => isObject(l) && l.in == null && l.hasText == null && l.has == null && ((isText(l.css) && WHOLE_PAGE.test(l.css.trim())) || (isText(l.xpath) && WHOLE_PATH.test(l.xpath.trim())));
// Run only when it is a pattern that may be run at all, and a short one: what matches every
// text needs no more.
const simple = (pattern) => pattern.length <= 80 && (pattern.match(/[*+?{|]/g) || []).length <= 4 && !patternProblem(pattern);
// What has many repeats is not run, it is read: a pattern all of whose parts may be missing
// matches every text, unless both its ends are tied and nothing in it takes everything. Each
// alternative is judged by itself: one that matches everything is enough.
function matchesAll(pattern) {
  if (patternProblem(pattern)) return false;
  const m = /^\/(.+)\/([a-z]*)$/s.exec(pattern), p = m ? m[1] : pattern;
  const fresh = () => ({ nothing: true, starts: false, ends: false, wild: false });
  // The alternative that says the least.
  const tied = (x) => (!x.nothing ? 9 : x.starts && x.ends ? (x.wild ? 2 : 3) : x.starts || x.ends ? 1 : 0);
  const stack = [{ alternatives: [], now: fresh() }];
  let last = null;
  const put = (next) => { const now = stack[stack.length - 1].now; if (last) { now.nothing = now.nothing && last.nothing; now.starts = now.starts || last.starts; now.ends = now.ends || last.ends; now.wild = now.wild || last.wild; } last = next; };
  const one = (any = false) => ({ ...fresh(), nothing: false, any });
  for (let i = 0; i < p.length; i++) {
    const c = p[i], top = stack[stack.length - 1];
    if (c === '\\') { if (/[bB]/.test(p[i + 1] || '')) return false; i++; put(one()); }
    else if (c === '[') { const from = i; i++; if (p[i] === '^') i++; while (i < p.length && p[i] !== ']') { if (p[i] === '\\') i++; i++; } put(one(/^\[(?:\^|\\s\\S|\\S\\s|\\w\\W|\\W\\w|\\d\\D|\\D\\d)\]$/.test(p.slice(from, i + 1)))); }
    else if (c === '(') {
      const head = /^\(\?(?::|=|!|<=|<!|<[A-Za-z_]\w*>)/.exec(p.slice(i));
      if (head && /[=!]$/.test(head[0])) return false;
      if (head) i += head[0].length - 1;
      put(null); stack.push({ alternatives: [], now: fresh() });
    } else if (c === ')' || c === '|') {
      put(null); top.alternatives.push(top.now); top.now = fresh();
      if (c === ')') { stack.pop(); if (!stack.length) return false; const wild = top.alternatives.some(x => x.nothing && x.wild && !x.starts && !x.ends); last = { ...top.alternatives.sort((x, y) => tied(x) - tied(y))[0] }; last.wild = last.wild || wild; }
    } else if (c === '^') { put(null); top.now.starts = true; } else if (c === '$') { put(null); top.now.ends = true; }
    else if (/[*+?]/.test(c) || (c === '{' && /^\{\d+(?:,\d*)?\}/.test(p.slice(i)))) {
      const braces = c === '{' ? /^\{(\d+)(,(\d*))?\}/.exec(p.slice(i)) : null;
      if (braces) i += braces[0].length - 1;
      const least = c === '+' ? 1 : braces ? Number(braces[1]) : 0, most = c === '?' ? 1 : braces ? (braces[2] == null ? Number(braces[1]) : braces[3] === '' ? Infinity : Number(braces[3])) : Infinity;
      if (last && least === 0) last = { ...fresh(), wild: last.wild || (last.any === true && most === Infinity) };
      if (p[i + 1] === '?') i++;
    } else put(one(c === '.'));
  }
  put(null);
  const top = stack[0]; top.alternatives.push(top.now);
  return top.alternatives.some(x => tied(x) <= 2);
}
const anyText = (pattern) => { if (!simple(pattern)) return matchesAll(pattern); try { const m = /^\/(.+)\/([a-z]*)$/s.exec(pattern); const re = m ? new RegExp(m[1], m[2].replace(/[^ims]/g, '')) : new RegExp(pattern); return ['', 'zz', 'Quite another thing 7'].every(t => re.test(t)); } catch { return false; } };
const anyAddress = (pattern) => { if (!simple(pattern)) return matchesAll(pattern); try { const re = new RegExp(pattern); return ['http://a.example/', 'https://zz.test/x?y=1#z'].every(t => re.test(t)); } catch { return false; } };
/** Why a check can never be false, or null. */
export function cannotFail(step) {
  const c = step.check;
  if (['shown', 'enabled', 'notTicked', 'class'].includes(c) && c !== 'class' && isWholePage(step.on)) return 'every page has that element';
  if (c === 'count' && ((step.atLeast != null && Number(step.atLeast) <= 0) || (isWholePage(step.on) && step.is == null && Number(step.atLeast) <= 1))) return 'there are always that many';
  if (c === 'address' && ((isText(step.matches) && anyAddress(step.matches)) || (isText(step.contains) && /^(?:https?|https?:\/\/|:\/\/|\/|www\.?|\.)$/i.test(step.contains.trim())))) return 'every address has that';
  if (['text', 'value', 'title', 'attribute'].includes(c) && isText(step.matches) && anyText(step.matches)) return 'every text matches that';
  if (c === 'list' && [step.every, step.some].some(r => isObject(r) && isText(r.matches) && anyText(r.matches)) && !['sorted', 'same', 'unique', 'exactly', 'none', 'count'].some(k => has(step, k))) return 'every text matches that';
  if (c === 'remembered' && isText(step.value)) { const own = ONE_NAME.exec(step.value)?.[1], k = REMEMBERED_COMPARES.find(x => has(step, x)); if (own && k && (termsOf(step[k]) || []).some(t => t.value === `{{${own}}}`)) return 'it compares the value with itself'; }
  // A scan with nothing left in it finds no problem; a picture half of which may change, hardly one.
  if (c === 'accessible' && Array.isArray(step.ignore)) {
    const left = step.ignore.filter(isText).map(s => s.trim()), on = isObject(step.on) && isText(step.on.css) && step.on.in == null ? step.on.css.trim() : null;
    if (left.some(s => WHOLE_PAGE.test(s))) return 'it leaves the whole page out';
    if (on && left.some(s => on === s || on.startsWith(`${s} `) || on.startsWith(`${s}>`))) return 'it leaves out the part it scans';
  }
  if (c === 'looksSame' && isObject(step.mayDiffer) && typeof step.mayDiffer.share === 'number' && step.mayDiffer.share >= 0.5) return 'half the picture may change';
  return null;
}
/**
 * The checks of a request in steps written out, each with the number of the wait it is for that
 * method and address, counted as compile.js counts them for cy.wait (two checks of one answer
 * wait for one request; "times" is about the step before): [{ step, n, sure }]. Not `sure` where
 * that wait, or one before it of the same request, stands in a group that may not run or may run
 * several times.
 */
export function requestWaits(steps, out = [], seen = new Map(), unsure = new Set(), inside = false) {
  for (const s of steps) {
    if (!isObject(s)) continue;
    if (Array.isArray(s.steps)) { requestWaits(s.steps, out, seen, unsure, inside || MAY_RUN.some(k => has(s, k))); continue; }
    if (s.check !== 'request' || s.times != null) continue;
    const key = `${String(s.method || '').toUpperCase()} ${s.address}`;
    if (s.same !== true || !seen.has(key)) seen.set(key, (seen.get(key) || 0) + 1);
    if (inside) unsure.add(key);
    out.push({ step: s, n: seen.get(key), sure: !unsure.has(key) });
  }
  return out;
}
/** Checks that run only if something is on the page: how many of a test's steps (written out). */
export const countConditional = (steps, inside = false) => steps.reduce((n, s) => n + (Array.isArray(s.steps) ? countConditional(s.steps, inside || MAY_RUN.some(k => has(s, k))) : inside && isCheck(s) ? 1 : 0), 0);

// ── Writing it out ───────────────────────────────────────────────────────────

// What writing a file out has cost so far: steps and characters of all its tests, and of
// the one being written.
export const newCounter = () => ({ n: 0, calls: 0, chars: 0, test: 0 });
const NODE = 8;                // what an entry, a number or a name costs beside its characters
const tooLarge = () => Object.assign(new Error('it is too large'), { whole: true });
export function spend(counter, text) {
  if (text.length > LIMITS.text) throw new Error(`a text in it is longer than ${LIMITS.text} characters once its parameters are filled in`);
  if (counter && (counter.chars += text.length) > LIMITS.written) throw tooLarge();
  return text;
}
const get = (scope, path) => path.split('.').reduce((v, k) => (v != null && typeof v === 'object' && has(v, k) ? v[k] : undefined), scope);
/** `${name}` in every text of a value, from the scope. A text that is only `${name}` becomes what it names. */
export function fillIn(value, scope, counter = null) {
  // Every part of what is written out is counted: an entry, a number and an empty text take room too.
  if (counter && (counter.chars += NODE) > LIMITS.written) throw tooLarge();
  if (typeof value === 'string') {
    if (!value.includes('${')) return spend(counter, value);
    const whole = value.match(/^\$\{([\w.]+)\}$/);
    if (whole) { const v = get(scope, whole[1]); if (v !== undefined) { if (counter && v !== null && typeof v === 'object') spendAll(counter, v); return typeof v === 'string' ? spend(counter, v) : v; } }
    // Counted as it grows, so that a text can never be built that is larger than one may be.
    let size = 0;
    return spend(counter, value.replace(/\$\{([\w.]+)\}/g, (all, path) => {
      const v = get(scope, path);
      const put = v === undefined || (v !== null && typeof v === 'object') ? all : String(v);
      if ((size += put.length) > LIMITS.text) throw new Error(`a text in it is longer than ${LIMITS.text} characters once its parameters are filled in`);
      return put;
    }));
  }
  if (Array.isArray(value)) { if (counter && counter.chars + value.length * NODE > LIMITS.written) throw tooLarge(); return value.map(v => fillIn(v, scope, counter)); }
  if (isObject(value)) { const out = {}; for (const [k, v] of Object.entries(value)) if (k !== '__proto__') { if (counter && (counter.chars += k.length + NODE) > LIMITS.written) throw tooLarge(); out[k] = fillIn(v, scope, counter); } return out; }
  return value;
}
function spendAll(counter, v) {
  if (typeof v === 'string') spend(counter, v);
  else if (Array.isArray(v)) for (const x of v) spendAll(counter, x);
  else if (isObject(v)) for (const [k, x] of Object.entries(v)) { counter.chars += k.length + NODE; spendAll(counter, x); }
  if ((counter.chars += NODE) > LIMITS.written) throw tooLarge();
}

export const rowsOf = (test) => (Array.isArray(test.rows) && test.rows.length ? test.rows : [null]);

// The steps of a list with pieces, forEach and repeat written out. `ifShown` and its like
// stay groups: what they hold is decided on the page (`ifValue`: by a value the run read). A step that came from pieces says
// which calls of which ones (`pieces`, the outermost first), for steps tests share.
export function expand(steps, doc, scope = {}, depth = 0, from = [], counter = newCounter()) {
  if (depth === 0) counter.test = 0;
  if (depth > LIMITS.depth) throw new Error('pieces are used inside each other too deep (does one use itself?)');
  const pieces = doc.pieceMap || new Map((doc.pieces || []).map(p => [p.id, p]));
  const whole = doc.pieceMap ? doc : { ...doc, pieceMap: pieces };
  const out = [];
  for (const raw of steps || []) {
    const verb = verbsOf(raw)[0];
    if (verb === 'use') {
      const piece = pieces.get(raw.use);
      if (!piece) throw new Error(`there is no piece ${quote(raw.use)}`);
      const given = fillIn(raw.with || {}, scope, counter);
      const inner = { ...fillIn(piece.defaults || {}, {}, counter), ...given };
      if (++counter.n > LIMITS.allSteps) throw tooLarge();
      const call = { id: piece.id, title: piece.title || '', with: inner, call: ++counter.calls, given, ...(filled(raw.note) ? { note: raw.note } : {}) };
      out.push(...expand(piece.steps, whole, inner, depth + 1, [...from, call], counter));
    } else if (verb === 'forEach') {
      const list = fillIn(raw.forEach, scope, counter);
      if (!Array.isArray(list)) throw new Error(`"forEach" needs a list, and ${quote(raw.forEach)} is not one`);
      list.forEach((item, i) => out.push(...expand(raw.steps, whole, { ...scope, [raw.as]: item, index: i, number: i + 1 }, depth + 1, from, counter)));
    } else if (verb === 'repeat') {
      for (let i = 0; i < raw.repeat; i++) out.push(...expand(raw.steps, whole, { ...scope, index: i, number: i + 1 }, depth + 1, from, counter));
    } else if (MAY_RUN.includes(verb)) {
      const { steps: inside, ...head } = raw;
      out.push({ ...fillIn(head, scope, counter), steps: expand(inside, whole, scope, depth + 1, from, counter), ...(from.length ? { pieces: from } : {}) });
    } else out.push({ ...fillIn(raw, scope, counter), ...(from.length ? { pieces: from } : {}) });
    // Counted as they are made: a test is never written out further than it may be long.
    if (['use', 'forEach', 'repeat'].includes(verb)) continue;
    counter.test += Array.isArray(raw.steps) ? 2 : 1;
    if (counter.test > LIMITS.steps) throw new Error(`it has more than ${LIMITS.steps} steps written out; a test holds at most ${LIMITS.steps}`);
    if (++counter.n > LIMITS.allSteps) throw tooLarge();
  }
  return out;
}
export const countSteps = (steps) => steps.reduce((n, s) => n + (Array.isArray(s.steps) ? 2 + countSteps(s.steps) : 1), 0);
export const countChecks = (steps) => steps.reduce((n, s) => n + (Array.isArray(s.steps) ? countChecks(s.steps) : isCheck(s) ? 1 : 0), 0);
/** Does this step say something that can be false? (An API or database step does when it has rules.) */
export function isCheck(step) {
  if (step.check != null) return true;
  // ("status": "any" says that no status fails the call: it asks nothing.)
  if (step.call) return (step.status != null && step.status !== 'any') || (Array.isArray(step.answer) && step.answer.length > 0);
  if (step.database) return step.rows != null || (Array.isArray(step.cells) && step.cells.length > 0);
  // A dialog step that names its kind fails when a dialog of another kind opens (engine dialogs.js
  // wrongDialogMessage): it carries the code's line that asks which kind it is.
  return step.waitForAddress != null || (step.dialog != null && (step.says != null || step.saysExactly != null || step.kind != null));
}

// The names a step keeps for the ones after it.
const keptBy = (s) => [...(s.call || s.database || s.check === 'request' ? (Array.isArray(s.remember) ? s.remember.map(r => r.name) : []) : s.remember ? [s.remember] : [])];
// The first {{NAME}} that neither the settings nor an earlier step defines, or null.
function undefinedName(steps, settings, kept = new Set()) {
  for (const s of steps) {
    const { steps: inside, src, note, pieces, ...own } = s;
    if (own.remember && typeof own.remember === 'string') delete own.remember;
    for (const m of JSON.stringify(own).matchAll(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g)) if (!settings.has(m[1]) && !kept.has(m[1]) && !runMakesUp(m[1])) return m[1];
    for (const n of keptBy(s)) kept.add(n);
    if (Array.isArray(inside)) { const late = undefinedName(inside, settings, kept); if (late) return late; }
  }
  return null;
}

/** Every Replayable test the file makes: one per test, or one per row. `key` stays the same when the file is written again. */
export function testsOf(doc) {
  const out = [];
  const whole = { ...doc, pieceMap: new Map((doc.pieces || []).map(p => [p.id, p])) };
  const counter = newCounter();
  for (const t of doc.tests) {
    const rows = rowsOf(t);
    // How many more times a failed run is tried: the test's own number, else the suite's; null
    // where the file says nothing (and Replayable changes nothing).
    const retries = isRetries(t.retries) ? t.retries : isRetries(doc.source?.retries) ? doc.source.retries : null;
    // The code expects it to fail: every row of it (lib/expectedFailure.js). null where it does not.
    const expected = isWhy(t.expectedToFail) ? { why: t.expectedToFail.replace(/\s+/g, ' ').trim(), ...(t.mayPass === true ? { mayPass: true } : {}) } : null;
    rows.forEach((row, i) => {
      const scope = row || {};
      const given = fillIn(t.title, scope);
      const title = row && given === t.title ? `${t.title} (${row.name ?? row.title ?? row.case ?? `row ${i + 1}`})` : given;
      out.push({ key: row ? `${t.id}#${row.id ?? i + 1}` : t.id, title: title.replace(/\s+/g, ' ').trim().slice(0, 250), tags: (t.tags || []).map(x => fillIn(x, scope)), from: t.from, retries, expectedToFail: expected, steps: expand(t.steps, whole, scope, 0, [], counter) });
    });
  }
  return out;
}

// ── The file as one text ─────────────────────────────────────────────────────

/** The same text for the same thing, whatever order its fields were written in. */
export function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (isObject(v)) return `{${Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}
/** What an account is an account of: the file without the account itself. */
export const withoutAccount = (doc) => { const { account, ...rest } = doc; return rest; };

// ── Words ────────────────────────────────────────────────────────────────────

const textOf = (v) => (isObject(v) ? `/${v.pattern}/` : String(v));
const asWords = (name) => String(name).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[-_.]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
/** What a person would call the element, from its locator alone; '' when the locator only says where it is. */
export function locatorWords(l) {
  if (!isObject(l)) return '';
  const named = l.name ?? l.label ?? l.placeholder ?? l.text ?? l.alt ?? l.title ?? null;
  if (named != null) return isObject(named) ? '' : String(named).slice(0, 60);
  if (l.testId != null) return asWords(l.testId).slice(0, 60);
  if (l.css != null) {
    const last = String(l.css).split(/\s*[>+~]\s*|\s+(?![^[]*\])/).filter(Boolean).pop() || '';
    const m = last.match(/\[(?:data-(?:testid|test|qa|cy)|name|aria-label|placeholder|id)\s*[*^$~|]?=\s*["']?([^"'\]]+)/) || last.match(/#([A-Za-z][\w-]*)/);
    if (m) return asWords(m[1]).slice(0, 60);
    // A class that reads as a name: ".shopping_cart_badge" is "shopping cart badge".
    const named = last.match(/\.([a-zA-Z][a-zA-Z_-]{2,40})(?![\w-])/);
    if (named) return asWords(named[1]).slice(0, 60);
  }
  if (l.hasText != null && !isObject(l.hasText)) return String(l.hasText).slice(0, 60);
  return '';
}
/** The locator as a person who writes code would read it: `role button "Save" in css .card with text "Shirt"`. */
export function locatorCode(l) {
  if (!isObject(l)) return '';
  const base = LOCATOR_BASES.find(b => l[b] != null);
  const own = base === 'testId' ? `${l.attr || 'data-testid'}="${l.testId}"` : base === 'role' ? `${l.role}${l.name != null ? ` "${textOf(l.name)}"` : ''}` : base === 'css' || base === 'xpath' ? l[base] : `${base} "${textOf(l[base])}"`;
  return [own, l.hasText != null ? `with the text "${textOf(l.hasText)}"` : '', l.hasNotText != null ? `without the text "${textOf(l.hasNotText)}"` : '', l.has ? `that holds ${locatorCode(l.has)}` : '', l.hasNot ? `that does not hold ${locatorCode(l.hasNot)}` : '', ...['checked', 'pressed', 'expanded', 'selected', 'disabled'].map(k => (typeof l[k] === 'boolean' ? `(${l[k] ? '' : 'not '}${k})` : '')), l.level != null ? `(level ${l.level})` : '', l.or ? `or ${locatorCode(l.or)}` : '', l.nth != null ? (l.nth === -1 ? '(the last)' : `(number ${Number(l.nth) + 1})`) : '', l.in ? `in ${locatorCode(l.in)}` : '', l.frame ? `in the frame ${locatorCode(l.frame)}` : ''].filter(Boolean).join(' ');
}
