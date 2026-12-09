#!/usr/bin/env node
// Replayable: checks a migration file an agent wrote (replayable-migration.json) against the
// code beside it. It reads files on this computer, writes its count into that file and a page
// to look at beside it, and sends nothing anywhere. Made by scripts/build-migration-kit.mjs: do not edit.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const { FORMAT, HABITS, LIMITS, LOCATOR_BASES, LOCATOR_REFINEMENTS, ACTIONS, CHECKS, GROUPS, VERBS, COMPARES, ADDRESS_PARTS, ANY_OF, STYLES, NAME, madeUpName, runMakesUp, MOST_RETRIES, WHY_LEAST, SECRET_FIELD, verbsOf, patternProblem, locatorProblems, problemsOf, passwordsOf, sentOnPurpose, typedOnPurpose, termsOf, VALUE_CONDITIONS, namedSecret, sentAsForm, looksLikeKey, cannotFail, requestWaits, countConditional, newCounter, spend, fillIn, rowsOf, expand, countSteps, countChecks, isCheck, testsOf, stable, withoutAccount, locatorWords, locatorCode } = (() => {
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

const FORMAT = 'replayable-migration/1';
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
const HABITS = 4;

const LIMITS = {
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
const LOCATOR_BASES = ['css', 'xpath', 'testId', 'role', 'label', 'placeholder', 'text', 'alt', 'title'];
const LOCATOR_REFINEMENTS = ['attr', 'name', 'exact', 'in', 'has', 'hasText', 'nth', 'visible', 'frame', 'hasNot', 'hasNotText', 'or', 'checked', 'pressed', 'expanded', 'selected', 'disabled', 'level'];
// Those whose value may be a pattern ({ "pattern": "^Save", "ignoreCase": true }) instead of a text.
const PATTERN_FIELDS = new Set(['name', 'label', 'placeholder', 'text', 'alt', 'title', 'hasText', 'hasNotText']);

const ACTIONS = ['open', 'reload', 'back', 'forward', 'click', 'doubleClick', 'rightClick', 'hover', 'type', 'choose', 'tick', 'untick', 'press', 'upload', 'drag', 'scroll',
  'waitForAddress', 'dialog', 'switchTab', 'closeTab', 'pause', 'goOffline', 'goOnline', 'remember', 'call', 'answer', 'failRequests', 'stopAnswering', 'database',
  'focus', 'blur', 'submit', 'scrollTo', 'setValue', 'setCookie', 'deleteCookies', 'setStorage', 'clearStorage', 'windowSize', 'clock', 'clockForward', 'location', 'newTab', 'pageErrors'];
const CHECKS = ['shown', 'notShown', 'enabled', 'disabled', 'ticked', 'notTicked', 'focused', 'notFocused', 'text', 'value', 'attribute', 'class', 'style', 'count',
  'address', 'title', 'textOnPage', 'textNotOnPage', 'list', 'accessible', 'looksSame', 'request', 'noRequest', 'download', 'property', 'size', 'inView', 'notInView', 'cookie', 'storage', 'tabs', 'noErrors', 'anyOf', 'remembered'];
const GROUPS = ['use', 'forEach', 'repeat', 'ifShown', 'ifNotShown', 'ifText', 'ifValue', 'whileShown'];
// The groups whose steps may run or not, or several times: decided on the page, or by a value a run read.
const MAY_RUN = ['ifShown', 'ifNotShown', 'ifText', 'ifValue', 'whileShown'];
const VERBS = [...ACTIONS, 'check', ...GROUPS];

// How a text, a number or a field is compared. Exactly one is given.
const COMPARES = ['is', 'isNot', 'contains', 'notContains', 'matches', 'empty', 'equalsNumber', 'moreThan', 'atLeast', 'lessThan', 'atMost'];
const TEXT_COMPARES = COMPARES;
const PAGE_COMPARES = ['is', 'isNot', 'contains', 'notContains', 'matches', 'notMatches', 'empty'];
const ATTRIBUTE_COMPARES = ['is', 'isNot', 'contains', 'notContains', 'matches', 'present'];
const COUNT_COMPARES = ['is', 'isNot', 'atLeast', 'atMost', 'moreThan', 'lessThan'];
const STORED_COMPARES = [...COMPARES, 'present'];
const SIZE_COMPARES = ['is', 'isNot', 'moreThan', 'atLeast', 'lessThan', 'atMost'];
const ADDRESS_PARTS = ['path', 'host', 'hostname', 'port', 'protocol', 'origin', 'search', 'hash'];
const PLACES_ON = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
const HELD_KEYS = ['Alt', 'Control', 'ControlOrMeta', 'Meta', 'Shift'];
// A property by its name, or one step into what holds others (as the engine's elementFacts.js).
const PROPERTY = /^(?:[A-Za-z][A-Za-z0-9]{0,60}|(?:dataset|style|validity|files|options|selectedOptions|children|classList)\.[A-Za-z0-9_]{1,60})$/;
const STYLE_NAME = /^-{0,2}[a-z][a-z0-9-]{1,60}$/;
// What "either … or …" may hold: checks that only look.
const ANY_OF = ['shown', 'notShown', 'enabled', 'disabled', 'ticked', 'notTicked', 'focused', 'notFocused', 'text', 'value', 'attribute', 'class', 'style', 'count', 'address', 'title', 'textOnPage', 'textNotOnPage', 'list', 'property', 'size', 'inView', 'notInView', 'cookie', 'storage', 'tabs'];
const STYLES = ['color', 'background-color', 'border-top-color', 'font-size', 'font-weight', 'font-style', 'text-decoration-line', 'text-align', 'opacity'];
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

const NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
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
function madeUpName(name) {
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
const runMakesUp = (name) => GENERATED.test(String(name ?? '')) || madeUpName(name) != null;
// Keys of Replayable's own are made with these.
const NOT_ITS_OWN = /^shared:|::|#|@@/i;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;
// How many more times a failed run of a test is tried: Replayable's own limit (MAX_RETRIES of
// lib/runRetry.js, sessions.retries). A code that tries more often is written as the most.
const MOST_RETRIES = 3;
const isRetries = (v) => Number.isInteger(v) && v >= 0 && v <= MOST_RETRIES;
const RETRIES_WORDS = `a whole number from 0 to ${MOST_RETRIES}: how many more times a failed run is tried, as the code says (where it says more than ${MOST_RETRIES}, write ${MOST_RETRIES})`;
// A test the code expects to fail (lib/expectedFailure.js): the code's reason, or the agent's words where it
// gives none, in one line.
const WHY_LEAST = 8, WHY_MOST = 200;
const EXPECTED_WORDS = `the reason the code gives for expecting this test to fail, in ${WHY_LEAST} to ${WHY_MOST} characters on one line`;
const isWhy = (v) => typeof v === 'string' && !/[\u0000-\u001f\u007f\u2028\u2029]/.test(v) && v.trim().length >= WHY_LEAST && v.trim().length <= WHY_MOST;
// Names that are not a test's own: what a run sends with every request, and how it travels.
const RESERVED = /^(?:HEADER_.*|PROXY_URL|BROWSER_(?:LOCALE|TIMEZONE|LOCATION|ALLOW)|REPEAT_NUMBER)$/;
// What is called a password, a token, a key: "password", "userPass", "#pw", "api_key", and not
// "passenger" or "compass".
const SECRET_WORDS = /pass(?:word|wd|code|phrase)|pwd|secret|token|credential|cvv|cvc|card-?_?number|api[-_]?key|(?:^|[^a-z])(?:pass|pw|otp|pin)(?![a-z])/i, SECRET_CAMEL = /[a-z](?:Pass|Pw|Pwd|Otp|Pin)(?![a-z])/;
const secretSeen = new Map();
const SECRET_FIELD = { test: (s) => {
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
const verbsOf = (step) => (isObject(step) ? VERBS.filter(v => has(step, v) && !(v === 'answer' && (has(step, 'call') || step.check === 'request')) && !(v === 'remember' && (has(step, 'call') || has(step, 'database') || step.check === 'request'))) : []);

// ── Patterns ─────────────────────────────────────────────────────────────────

// Why a pattern cannot be used, or null. Refused are ones a page could be made to think
// about for ever: a repeated group in which something repeats or varies, at any depth, a
// back-reference, and more open-ended repeats than a text to look for needs.
// (What may be there or not, and alternatives, multiply: so many ways through it at most, as
// a power of two.)
const MAX_OPEN_REPEATS = 8, MAX_WAYS = 20;
function patternProblem(pattern) {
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
function locatorProblems(locator, depth = 0, own = false) {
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
function problemsOf(doc) {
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
function passwordsOf(o) {
  if (!isObject(o)) return [];
  if (!passwordsSeen.has(o)) passwordsSeen.set(o, Object.entries(o).filter(([k, v]) => SECRET_FIELD.test(k) && (typeof v === 'string' || typeof v === 'number')).map(([, v]) => v));
  return passwordsSeen.get(o);
}
/** The passwords a call sends that are said to be wrong on purpose ("wrongOnPurpose": true beside
 *  "call"): those its body, an object, holds in its own fields named like a password. Never a
 *  header, the address or what lies further down in the body. */
const sentOnPurpose = (step) => (isObject(step) && step.wrongOnPurpose === true && isObject(step.call) && isObject(step.call.body) ? passwordsOf(step.call.body).filter(literal) : []);
// A value written out in the file: no {{NAME}} or ${name} a run fills in.
const literal = (v) => (typeof v === 'string' ? v.trim() !== '' && !/\{\{|\$\{/.test(v) : typeof v === 'number');

const saidToBeWrong = (text, from, wrong) => typeof text === 'string' && (!!wrong?.has(text) || (from || []).some(p => p.given?.wrongOnPurpose === true && passwordsOf(p.given).includes(text)));
const wrongIn = (row) => (row?.wrongOnPurpose === true ? new Set(passwordsOf(row)) : null);
/** Every text that is typed or sent and let through because it is said to be wrong on purpose, as it comes out: [{ at, text }]. */
function typedOnPurpose(doc) {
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
function termsOf(v) {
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
const VALUE_CONDITIONS = ['is', 'isNot', 'empty', 'equalsNumber', 'moreThan', 'atLeast', 'lessThan', 'atMost'];
const conditionNames = (step) => [...JSON.stringify([step.ifValue, ...VALUE_CONDITIONS.map(k => step[k])]).matchAll(/\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}/g)].map(m => m[1]);
// A name the platform keeps secret for what it is called (backend lib/variables.js guessSecret, the
// same rule: format.test.js holds the two together): the server refuses a condition that decides by one.
const SECRET_PART = /^(?:PASS(?:WORD|WD|CODE|PHRASE)?|PWD|OTP|PIN|CARD(?:NUMBER|NO|NUM)?|CVV|CVC|SSN|(?:API)?KEY|SECRET|TOKEN)$/;
function namedSecret(name) {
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
const sentAsForm = (c) => isObject(c) && isObject(c.body) && FORM_TYPE.test(contentTypeOf(c.headers));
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
const looksLikeKey = (v) => typeof v === 'string' && (isToken(v) || SHAPES.some(re => re.test(v)));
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
function cannotFail(step) {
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
function requestWaits(steps, out = [], seen = new Map(), unsure = new Set(), inside = false) {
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
const countConditional = (steps, inside = false) => steps.reduce((n, s) => n + (Array.isArray(s.steps) ? countConditional(s.steps, inside || MAY_RUN.some(k => has(s, k))) : inside && isCheck(s) ? 1 : 0), 0);

// ── Writing it out ───────────────────────────────────────────────────────────

// What writing a file out has cost so far: steps and characters of all its tests, and of
// the one being written.
const newCounter = () => ({ n: 0, calls: 0, chars: 0, test: 0 });
const NODE = 8;                // what an entry, a number or a name costs beside its characters
const tooLarge = () => Object.assign(new Error('it is too large'), { whole: true });
function spend(counter, text) {
  if (text.length > LIMITS.text) throw new Error(`a text in it is longer than ${LIMITS.text} characters once its parameters are filled in`);
  if (counter && (counter.chars += text.length) > LIMITS.written) throw tooLarge();
  return text;
}
const get = (scope, path) => path.split('.').reduce((v, k) => (v != null && typeof v === 'object' && has(v, k) ? v[k] : undefined), scope);
/** `${name}` in every text of a value, from the scope. A text that is only `${name}` becomes what it names. */
function fillIn(value, scope, counter = null) {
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

const rowsOf = (test) => (Array.isArray(test.rows) && test.rows.length ? test.rows : [null]);

// The steps of a list with pieces, forEach and repeat written out. `ifShown` and its like
// stay groups: what they hold is decided on the page (`ifValue`: by a value the run read). A step that came from pieces says
// which calls of which ones (`pieces`, the outermost first), for steps tests share.
function expand(steps, doc, scope = {}, depth = 0, from = [], counter = newCounter()) {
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
const countSteps = (steps) => steps.reduce((n, s) => n + (Array.isArray(s.steps) ? 2 + countSteps(s.steps) : 1), 0);
const countChecks = (steps) => steps.reduce((n, s) => n + (Array.isArray(s.steps) ? countChecks(s.steps) : isCheck(s) ? 1 : 0), 0);
/** Does this step say something that can be false? (An API or database step does when it has rules.) */
function isCheck(step) {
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
function testsOf(doc) {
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
function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (isObject(v)) return `{${Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}
/** What an account is an account of: the file without the account itself. */
const withoutAccount = (doc) => { const { account, ...rest } = doc; return rest; };

// ── Words ────────────────────────────────────────────────────────────────────

const textOf = (v) => (isObject(v) ? `/${v.pattern}/` : String(v));
const asWords = (name) => String(name).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[-_.]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
/** What a person would call the element, from its locator alone; '' when the locator only says where it is. */
function locatorWords(l) {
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
function locatorCode(l) {
  if (!isObject(l)) return '';
  const base = LOCATOR_BASES.find(b => l[b] != null);
  const own = base === 'testId' ? `${l.attr || 'data-testid'}="${l.testId}"` : base === 'role' ? `${l.role}${l.name != null ? ` "${textOf(l.name)}"` : ''}` : base === 'css' || base === 'xpath' ? l[base] : `${base} "${textOf(l[base])}"`;
  return [own, l.hasText != null ? `with the text "${textOf(l.hasText)}"` : '', l.hasNotText != null ? `without the text "${textOf(l.hasNotText)}"` : '', l.has ? `that holds ${locatorCode(l.has)}` : '', l.hasNot ? `that does not hold ${locatorCode(l.hasNot)}` : '', ...['checked', 'pressed', 'expanded', 'selected', 'disabled'].map(k => (typeof l[k] === 'boolean' ? `(${l[k] ? '' : 'not '}${k})` : '')), l.level != null ? `(level ${l.level})` : '', l.or ? `or ${locatorCode(l.or)}` : '', l.nth != null ? (l.nth === -1 ? '(the last)' : `(number ${Number(l.nth) + 1})`) : '', l.in ? `in ${locatorCode(l.in)}` : '', l.frame ? `in the frame ${locatorCode(l.frame)}` : ''].filter(Boolean).join(' ');
}

return { FORMAT, HABITS, LIMITS, LOCATOR_BASES, LOCATOR_REFINEMENTS, ACTIONS, CHECKS, GROUPS, VERBS, COMPARES, ADDRESS_PARTS, ANY_OF, STYLES, NAME, madeUpName, runMakesUp, MOST_RETRIES, WHY_LEAST, SECRET_FIELD, verbsOf, patternProblem, locatorProblems, problemsOf, passwordsOf, sentOnPurpose, typedOnPurpose, termsOf, VALUE_CONDITIONS, namedSecret, sentAsForm, looksLikeKey, cannotFail, requestWaits, countConditional, newCounter, spend, fillIn, rowsOf, expand, countSteps, countChecks, isCheck, testsOf, stable, withoutAccount, locatorWords, locatorCode };
})();

const { CODE_FILE, SKIPPED_FOLDER, CODECEPT_FILE, assertionWordsOf, isAssertion, isAction, isStateWait, isRequestWait, isWait, onlyLooks, otherKind, testsInCode, parameterTypesOf, STEP_REGISTRATION, stepDefinitionsIn, notOwnAssertions, ROWS_MOST, sentencesOf, partsOf, RELATIVE_IMPORT, JS_ENDINGS, joinPath, codeceptIncludes, callsOf, definitionsOf, headsOf, statementAt } = (() => {
// What the lines of a test code base are, read without AI and without a parser: which ones
// assert, act, wait, set something up; which tests a file declares; which helper a test
// calls. Part of the checker a person's agent runs on their own computer (check.mjs). It
// knows the usual ways of the usual frameworks and says so; it guesses nothing.
// Pure, and it imports nothing: files are handed in as [{ path, text }].

const CODE_FILE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs|java|kt|kts|groovy|scala|py|cs|rb|robot|resource|feature|php|swift)$/i;
const SKIPPED_FOLDER = /^(?:node_modules|\.git|\.hg|\.svn|dist|build|out|target|bin|obj|\.next|\.venv|venv|__pycache__|coverage|test-results|playwright-report|allure-results|replayable-migration)$/;

const extOf = (path) => path.toLowerCase().match(/\.[a-z]+$/)?.[0] || '';
const ROBOT = /^\.(?:robot|resource)$/;
const JS = /^\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const JVM = /^\.(?:java|kt|kts|groovy|scala|cs|swift)$/;
const commentLine = (line) => /^(?:\/\/|\*|\/\*|#(?!\s*language)|--|"""|''')/.test(line);
const importLine = (line) => /^(?:import|from|using|require|package|export \* from|export \{)/.test(line);

// ── What a line does ─────────────────────────────────────────────────────────

// A line that asserts something, in the frameworks people use.
const ASSERTION = [
  /\b[eE]xpect(?:\.soft|\.poll|Async)?\s*\(/,                                    // Playwright (.NET too), Jest, Vitest, WebdriverIO, Jasmine, Chai
  /\.(?:should|and)\(\s*['"`(]/,                                                 // Cypress, with a word or a function
  /\.[sS]hould(?:Have|Not|Be|Equal|Contain|Match|Not\w+|Have\w+|Be\w+)?\s*\(/,     // Selenide, Chai should, FluentAssertions
  /\bassert(?:True|False|Equals|NotEquals|Equal|NotEqual|Null|NotNull|That|Same|NotSame|In|NotIn|Is|IsNone|IsNotNone|Contains|Raises|Throws|ArrayEquals|All|Match|Regex|Greater|Less|StringContains|Count)?\s*\(/,
  /^assert\s+/,                                                                  // Python, Kotlin, Groovy
  /\bassert\.\w+\s*\(/,                                                          // node:assert, Chai assert
  /\bAssert\.\w+\s*\(/, /\b(?:Is|Has|Does)\.(?:Not\.)?\w+/,                        // TestNG, JUnit, NUnit
  /(?<![\w.])verify(?:True|False|Equals|That)?\s*\(|\.verify(?:True|False|Equals|That)\s*\(/,   // soft verifications
  /\bsoftly?\.assert\w*\s*\(/i, /\bassertThat\s*\(/,
];
// CodeceptJS: I.see(…), I.seeElement(…), I.expectEqual(…). (Apart from the list above: what only these
// words make an assertion may be a condition, in what CodeceptJS tries: notOwnAssertions.)
const ASSERTION_CODECEPT = [/(?<![\w$.])I\.(?:see|dontSee)(?!VisualDiff)(?:[A-Z]\w*)?\s*\(/, /(?<![\w$.])I\.expect[A-Z]\w*\s*\(/];
// What asserts only in the code of some files (assertionWordsOf): CodeceptJS's this.see(…) in a step
// of its own (actor({ … })), never in a page object of another framework (this.seeMore()).
const CODECEPT_OWN = /(?<![\w$.])this\.(?:see|dontSee)(?!VisualDiff)(?:[A-Z]\w*)?\s*\(/;
const CODECEPT_FILE = /\bactor\s*\(|\binject\s*\(\s*\)|^\s*(?:x?Scenario|Data\s*\([^)]*\)\s*\.\s*(?:only\s*\.\s*)?Scenario)\s*\(/m;
const ASSERT_MODULE = /^(?:node:)?assert(?:\/strict)?$|^uvu\/assert$/;
const AVA = /(?<![\w$.])t\.(?:is|not|deepEqual|notDeepEqual|like|true|false|truthy|falsy|regex|notRegex|throws|throwsAsync|notThrows|notThrowsAsync|assert)\s*\(/;
const nameRe = (n) => n.replace(/\$/g, '\\$');
/**
 * The words a JavaScript file asserts with beside the usual ones: CodeceptJS's this.see… in
 * CodeceptJS code (a file that uses actor, inject or Scenario), the functions it takes by name from
 * an assertion module (import { strictEqual } from 'node:assert'), and ava's t.is(…). null for none.
 */
function assertionWordsOf(path, text) {
  if (!JS.test(extOf(path)) || typeof text !== 'string') return null;
  const names = new Set();
  const take = (list, sep) => { for (const p of list.split(',')) { const n = p.trim().split(sep).pop().trim(); if (/^[A-Za-z_$][\w$]*$/.test(n) && !/^(?:default|AssertionError|CallTracker)$/.test(n)) names.add(n); } };
  for (const m of text.matchAll(/^\s*import\s*(?:type\s+)?(?:[A-Za-z_$][\w$]*\s*,\s*)?\{([^{}]{0,2000})\}\s*from\s*(['"])([^'"\n]+)\2/gm)) if (ASSERT_MODULE.test(m[3])) take(m[1], /\s+as\s+/);
  for (const m of text.matchAll(/\b(?:const|let|var)\s*\{([^{}]{0,2000})\}\s*=\s*require\(\s*(['"])([^'"\n]+)\2\s*\)/g)) if (ASSERT_MODULE.test(m[3])) take(m[1], ':');
  const own = [];
  if (names.size) own.push(`(?<![\\w$.])(?:${[...names].map(nameRe).join('|')})\\s*\\(`);
  if (/\bfrom\s*['"]ava['"]|\brequire\(\s*['"]ava['"]\s*\)/.test(text)) own.push(AVA.source);
  const codecept = CODECEPT_FILE.test(text);
  return codecept || own.length ? { codecept, own: own.length ? new RegExp(own.join('|')) : null } : null;
}
const ASSERTION_RUBY = [/^(?:assert|refute)(?:_\w+)?\b/, /\.(?:should|should_not|to|not_to|to_not)\s+(?:have_|be_|eq\b|eql\b|include\b|match\b)/, /^(?:has_|have_)\w+\?/,
  /\.(?:should|should_not)\s*(?:==|!=|=~|!~|<=?|>=?)(?![=>])/, /\.(?:should|should_not)\s+be\b/,                    // RSpec's older words: x.should == y, x.should be true
  /\.assert_(?:no_)?(?:text|selector|title|current_path|style|matches_style|all_of_selectors|none_of_selectors|any_of_selectors)\b/];   // Capybara on an element: page.assert_text
const ASSERTION_ROBOT = [/^(?:Element|Page|Location|Title|Text|Checkbox|List|Table|Textfield|Textarea|Radio Button|Alert|Current Frame|Get (?:Text|Title|Url|Element Count|Element States|Attribute|Property|Checkbox State))\b.*(?:\bShould\b|==|!=|\*=|\^=|\$=|~=|\bcontains\b|\bmatches\b|\bvalidate\b)/i,
  /^(?:Should|Run Keyword And Expect Error|Length Should|Lists? Should|Dictionary Should)\b/i];
// Lines that look like one and are not: the definition of a helper, a lambda's type, a throw.
const NOT_ASSERTION = [/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\b/, /^(?:public|private|protected|internal|static|async|override|def|fun|void|final)\b[^=;]*\)\s*(?:throws\s+[\w., ]+)?\s*[{:]?\s*$/, /^\w+\s*\([^)]*\)\s*(?::\s*[\w<>[\]| ]+)?\s*\{$/];
// The line that declares a test, without its title: it('.click() - clicks') clicks nothing.
const withoutTitle = (line) => { const m = line.length < 2000 && /^(?:Data\(\s*[\w$.]+\s*\)\.(?:only\.)?)?(?:it|test|specify|describe|context|suite|scenario|feature|x?Scenario|x?Feature)\b(?:\.\w+)*\s*\(\s*(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/.exec(line); return m ? line.slice(m[0].length) : line; };
/** Does the line assert? `words`: what its file asserts with beside the usual (assertionWordsOf). */
function isAssertion(raw, path = '', words = null) {
  const line = withoutTitle(raw.trim());
  if (!line || commentLine(line) || importLine(line)) return false;
  const ext = extOf(path);
  if (ROBOT.test(ext)) return ASSERTION_ROBOT.some(re => re.test(line.replace(/^(?:\$\{\w+\}\s*=?\s+)/, '')));
  if (ext === '.feature') return false;
  if (NOT_ASSERTION.some(re => re.test(line))) return false;
  return ASSERTION.some(re => re.test(line)) || ASSERTION_CODECEPT.some(re => re.test(line)) || (ext === '.rb' && ASSERTION_RUBY.some(re => re.test(line)))
    || (!!words && ((words.codecept && CODECEPT_OWN.test(line)) || (!!words.own && words.own.test(line))));
}

// A line that does something a person would do on the page. Not here, because the step
// before or after does it too: clearing and focusing a field, scrolling something into view.
const ACTION = [
  /\.select\(\s*(?:['"`[\d]|[A-Za-z_$][\w$.]*\s*[,)])/,
  /\.(?:click|dblclick|doubleClick|rightclick|rightClick|contextClick|context_click|double_click|tap|fill|type|pressSequentially|press|check|uncheck|selectOption|select_option|selectFile|attachFile|setInputFiles|set_input_files|dragTo|drag_to|dragAndDrop|drag_and_drop|sendKeys|send_keys|submit|selectByVisibleText|selectByValue|selectByIndex|select_by_visible_text|select_by_value|select_by_index|setValue|addValue|set_value|hover|moveToElement|move_to_element|moveTo|trigger|uploadFile|click_and_hold)\s*\(/,
  /\bcy\.(?:visit|go|reload)\s*\(/, /\.(?:goto|goBack|goForward|go_back|go_forward|reload|refresh|deselect_all)\s*\(/, /\b(?:driver|browser|webdriver|self\.driver|this\.driver|page)\.(?:get|url|open|to|back|forward)\s*\(\s*\S/, /\.navigate\(\)\s*\.(?:to|back|forward|refresh)\s*\(/, /\bopen\(\s*["'`]https?:/,
];
const ACTION_RUBY = [/^(?:visit|click_on|click_button|click_link|fill_in|choose|check|uncheck|select|attach_file)\b/];
const ACTION_ROBOT = /^(?:Open Browser|New Page|Go To(?=\s{2,}|$)|Go Back|Reload Page|Reload|Click\b|Double Click|Fill\b|Type\b|Input (?:Text|Password)|Press Keys?|Keyboard Key|Select (?:From List|Checkbox|Radio Button|Options)|Unselect|Check Checkbox|Uncheck Checkbox|Choose File|Upload File|Drag And Drop|Mouse Over|Hover|Submit Form)\b/i;
function isAction(raw, path = '') {
  const line = withoutTitle(raw.trim());
  if (!line || commentLine(line) || importLine(line)) return false;
  const ext = extOf(path);
  if (ROBOT.test(ext)) return ACTION_ROBOT.test(line);
  if (ext === '.feature') return false;
  if (NOT_ASSERTION.slice(0, 2).some(re => re.test(line))) return false;
  return ACTION.some(re => re.test(line)) || (ext === '.rb' && ACTION_RUBY.some(re => re.test(line)));
}

// A line that waits for something to appear, change or be asked of the server. When it is
// the last thing a test looks at, it IS the test's check.
const WAIT = [/\bWebDriverWait\b/, /\b(?:wait|w|waits|fluentWait)\.until\w*\s*\(/i, /\.waitFor\w*\s*\(/, /\.wait_for\w*\s*\(/, /\bwaitUntil\s*\(/, /\bawaitility\b|\bawait\(\)\.(?:atMost|until)/i, /\bcy\.contains\s*\(/, /\bcy\.(?:findBy|findAllBy)\w+\s*\(/, /^Wait (?:Until|For)\b/i];
// A wait that says something of the page by itself: where it is, what its title or a text is,
// that something is gone. The code fails when it does not come true.
const STATE_WAIT = [/\b(?:url_contains|url_to_be|url_matches|url_changes|title_is|title_contains|text_to_be_present\w*|invisibility_of\w*|alert_is_present|element_to_be_selected|element_located_to_be_selected)\s*\(/,
  /\b(?:urlContains|urlToBe|urlMatches|titleIs|titleContains|titleMatches|textToBe\w*|textMatches|invisibilityOf\w*|attributeToBe|attributeContains|numberOfElementsToBe\w*|elementToBeSelected|alertIsPresent)\s*\(/,
  /\b(?:UrlContains|UrlToBe|UrlMatches|TitleIs|TitleContains|TextToBePresent\w*|InvisibilityOf\w*|AlertIsPresent)\s*\(/,
  /\.(?:waitForURL|wait_for_url|waitForUrl)\s*\(/, /\bwaitFor\(\s*\{[^}]*state:\s*['"](?:hidden|detached)/, /\bwait_for\(\s*state\s*=\s*['"](?:hidden|detached)/, /\breverse:\s*true/,
  /^Wait Until (?:Page|Element|Location)(?: Does Not)? (?:Contains?|Is|Is Not)\b/i];
const isStateWait = (raw) => { const l = raw.trim(); return !commentLine(l) && !importLine(l) && STATE_WAIT.some(re => re.test(l)); };
// A wait for a request the page makes.
const REQUEST_WAIT = [/\bcy\.wait\s*\(\s*(?:\[\s*)?['"`]@/, /\.waitFor(?:Response|Request)\s*\(/, /\.(?:expect|wait_for)_(?:response|request)\w*\s*\(/, /^Wait For (?:Response|Request)\b/i];
const isRequestWait = (raw) => { const l = raw.trim(); return !commentLine(l) && REQUEST_WAIT.some(re => re.test(l)); };
const isWait = (raw) => { const l = raw.trim(); return !commentLine(l) && !importLine(l) && (WAIT.some(re => re.test(l)) || STATE_WAIT.some(re => re.test(l)) || REQUEST_WAIT.some(re => re.test(l))) && !/cy\.wait\(\s*\d/.test(l); };

// Cypress looks for what a statement names and fails when it is not there: a statement that does
// nothing with it says that it is there. 'text' when it looks for a text, 'element' when for an
// element alone, null for everything else (also where what it finds is handed on, as in a getter).
const LOOKS_FOR = /^(?:get|find|eq|first|last|children|parent|parents|next|prev|closest|filter|siblings|shadow|root|contains|findBy\w+|findAllBy\w+)$/;
const cleaned = (t) => t.trim().replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, '""').replace(/\/(?![/*])(?:\\.|[^/\\])+\/[a-z]*(?=\s*[,)])/g, '""').replace(/\/\/.*$/, '').trim();
function onlyLooks(lines, i) {
  if (lines[i].length > 600 || commentLine(lines[i].trim()) || /\bcy\.get\(\s*['"`]@/.test(lines[i])) return null;
  let text = cleaned(lines[i]);
  if (!/\)\s*;?$/.test(text)) return null;
  const near = (from, step) => { for (let k = from; k >= 0 && k < lines.length && Math.abs(k - from) < 12; k += step) { const t = cleaned(lines[k].slice(0, 600)); if (t && !commentLine(t)) return { k, t }; } return null; };
  if (/^\./.test(near(i + 1, 1)?.t || '')) return null;
  // Back to where the chain begins, and what stands before it.
  let at = i;
  for (let n = 0; /^\./.test(text) && n < 10; n++) { const before = near(at - 1, -1); if (!before || /cy\.get\(\s*['"`]@/.test(lines[before.k])) return null; text = before.t + text; at = before.k; }
  if (!/^cy\./.test(text) || /(?:=>|[=(,:?&|[]|\breturn)$/.test(near(at - 1, -1)?.t || '')) return null;
  const names = [];
  let pos = 2;
  while (text[pos] === '.') {
    const m = text.slice(pos, pos + 60).match(/^\.(\w+)\s*\(/);
    if (!m) return null;
    let depth = 0, end = pos + m[0].length - 1;
    for (; end < text.length; end++) { if (text[end] === '(') depth++; else if (text[end] === ')' && --depth === 0) break; }
    if (depth || /=>|\bfunction\b/.test(text.slice(pos, end))) return null;
    names.push(m[1]); pos = end + 1;
  }
  if (!/^\s*;?$/.test(text.slice(pos)) || !names.length) return null;
  const last = names.pop();
  if (!LOOKS_FOR.test(last) || names.some(n => !LOOKS_FOR.test(n) && !/^(?:get|find)\w*$/.test(n))) return null;
  return /^(?:contains|find(?:All)?By)/.test(last) ? 'text' : 'element';
}

// Everything else that decides what a test proves and is neither: data that is put in place,
// answers that are replaced, pictures, sizes, and what the browser pretends to be.
const OTHER = [
  ['something done beside the page', [/\bcy\.(?:task|request|exec|session|setCookie|clearCookies?|clearLocalStorage|clock|tick|database|readFile|writeFile)\s*\(/, /\brequest\.(?:get|post|put|patch|delete|fetch|newContext)\s*\(/, /\bpage\.request\.\w+\s*\(/, /\b(?:axios|requests|httpx|RestAssured|superagent|supertest)\b[.(]/, /\bgiven\(\)/, /(?<![.\w])fetch\s*\(/, /\.(?:addCookies?|add_cookie|setCookie|clearCookies|deleteAllCookies|delete_all_cookies)\s*\(/, /localStorage\.(?:setItem|clear|removeItem)/, /\.(?:evaluate|evaluateHandle|addInitScript|executeScript|execute_script|executeAsyncScript|execute)\s*\(/, /\bpage\.clock\b/, /\bcy\.window\(\)/, /^(?:Execute Javascript|Evaluate JavaScript|Create Session|POST On Session|GET On Session|Connect To Database|Execute Sql)/i]],
  ['an answer put in place of the server\'s', [/\.route\s*\(/, /\broute\.(?:fulfill|abort|continue)\s*\(/, /\bcy\.intercept\s*\([^)]*(?:\{|fixture|statusCode|forceNetworkError|=>|\breq\b)/, /\bbrowser\.mock\s*\(/, /\bserver\.use\s*\(/, /\bsetOffline\s*\(/]],
  ['a picture that is compared', [/(?<![\w$.])(?:I|this)\.seeVisualDiff\w*\s*\(/, /percySnapshot\s*\(/, /visualSnapshot\s*\(/, /matchImageSnapshot\s*\(/, /\beyes\.check/, /compareSnapshot\s*\(/, /checkVisually\s*\(/, /\btakeSnapshot\s*\(/]],
  ['a setting of the browser', [/\btest\.use\s*\(/, /\.(?:setViewportSize|set_viewport_size|set_window_size|setWindowSize|setSize|grantPermissions|setGeolocation|emulateMedia|setExtraHTTPHeaders|setHTTPCredentials)\s*\(/, /\bcy\.viewport\s*\(/, /^(?:Set Window Size|Set Viewport Size)/i]],
];
// A handler that only gives a request a name answers nothing. Read from its whole body: it calls
// nothing but what looks at a text, it assigns nothing but the name (and constants of its own),
// and hands the request to nobody but what names it. Anything else, or an end that is not found,
// and it may answer.
const LOOKS_AT = /^(?:if|hasOwnProperty|call|includes|startsWith|endsWith|match|test|toLowerCase|toUpperCase|String|Boolean|alias\w*)$/;
function onlyNames(lines, i) {
  let depth = 0, body = '', closed = false;
  for (let k = i; k < Math.min(lines.length, i + 60); k++) {
    const line = lines[k].replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, '""').replace(/\/\/.*$/, '');
    for (const c of line) depth += c === '(' ? 1 : c === ')' ? -1 : 0;
    if (k > i) body += `${line}\n`;
    if (depth <= 0) { closed = k > i; break; }
  }
  if (!closed || /=>|\bfunction\b|\bdelete\b|\bnew\b|\bawait\b|\+\+|--|[-+*/|&?]=(?!=)|\/\*|`/.test(body)) return false;
  if ([...body.matchAll(/([\w$\])]+)\s*(?:\?\.)?\(/g)].some(m => !LOOKS_AT.test(m[1]))) return false;
  if ([...body.matchAll(/(^|[^=!<>])=(?![=>])/gm)].some((m) => { const before = body.slice(0, m.index + m[1].length).split(/[;{}\n]/).pop().trim(), line = body.slice(body.lastIndexOf('\n', m.index + m[1].length - 1) + 1, m.index + m[1].length).trim(); return !/^req\.alias$/.test(before) && !/(?:^|\)\s*)req\.alias$/.test(line) && !/^(?:const|let)\s+(?:\w+(?:\s*:\s*[\w<>[\], |]+)?|\{[\w\s,]*\}(?:\s*:\s*[\w<>[\], |]+)?)$/.test(line); })) return false;
  // `req` itself: read from, named, taken apart, or handed to what names it.
  return ![...body.matchAll(/(?<![\w$.])req(?![\w$])(\s*(?:\??\.\s*(?:alias|body|method|url|query|headers)\b|;|$))?/gm)].some((m) => m[1] === undefined && !/\balias\w*\(\s*$/.test(body.slice(0, m.index)) && !/=\s*$/.test(body.slice(0, m.index)));
}
function otherKind(raw, lines = null, i = 0) {
  const line = withoutTitle(raw.trim());
  if (!line || commentLine(line) || importLine(line)) return null;
  if (isRequestWait(raw)) return 'a wait for a request';
  for (const [kind, list] of OTHER) if (list.some(re => re.test(line))) {
    if (lines && /^(?:return\s+)?cy\.intercept\s*\([^{]*,\s*\(?\s*req\s*\)?\s*=>\s*\{$/.test(line) && onlyNames(lines, i)) return null;
    return kind;
  }
  return null;
}

// ── What a file declares ─────────────────────────────────────────────────────

// The tests a file declares: [{ test, line }].
function testsInCode(path, text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  const ext = extOf(path);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (JS.test(ext)) {
      if (commentLine(line)) continue;
      // (CodeceptJS: Scenario('…'), xScenario, Scenario.skip, Data(rows).Scenario.)
      const m = line.match(/^(?:Data\(\s*[\w$.]+\s*\)\.(?:only\.)?)?(?:test|it|specify|fit|xit|xtest|Scenario|xScenario)(?:\.(?:only|skip|fixme|fail|slow|concurrent|failing|todo))*(?:\.each\b.*?\)|\.for\b.*?\))?\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1/);
      if (m) { out.push({ test: m[2], line: i + 1 }); continue; }
      // test.each([ …over several lines… ])('adds %s', …
      const each = line.match(/^(?:\]\s*(?:as const)?\s*\)|`)\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1/);
      if (each) { for (let k = i - 1; k >= 0 && i - k < 400; k--) { const l = lines[k].trim(); if (/^(?:test|it|specify)(?:\.\w+)*\.(?:each|for)\s*(?:<[^>]*>)?\s*[(`]/.test(l)) { out.push({ test: each[2], line: i + 1 }); break; } if (/^(?:describe|context|suite)\b|^\}\);?$/.test(l)) break; } continue; }
      // The title on the next line: test(\n  'adds …', …
      if (/^(?:test|it|specify|Scenario)(?:\.(?:only|skip|fixme))?\s*\(\s*$/.test(line)) { const n = (lines[i + 1] || '').trim().match(/^(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1/); if (n) out.push({ test: n[2], line: i + 1 }); }
    } else if (JVM.test(ext)) {
      if (!/^(?:@(?:Test|ParameterizedTest|RepeatedTest|org\.junit\.Test)\b|\[(?:Test|Fact|Theory|TestMethod|TestCase)\b)/.test(line)) continue;
      for (let k = i; k < Math.min(i + 10, lines.length); k++) {
        const m = lines[k].match(/\b(?:void|Task|fun|def|func|async\s+\w+)\s+(?:`([^`]+)`|(\w+))\s*\(/);
        if (m) { out.push({ test: m[1] || m[2], line: k + 1 }); break; }
      }
    } else if (ext === '.py') {
      const m = line.match(/^(?:async\s+)?def\s+(test\w*)\s*\(/);
      if (m) out.push({ test: m[1], line: i + 1 });
    } else if (ext === '.rb') {
      const m = line.match(/^(?:it|scenario|specify|test)\s*\(?\s*(['"])((?:\\.|(?!\1)[^\\\n\r])*)\1/) || line.match(/^def\s+()(test_\w+)/);
      if (m) out.push({ test: m[2], line: i + 1 });
    } else if (ext === '.feature') {
      const m = line.match(/^(?:Scenario|Scenario Outline|Scenario Template|Example):\s*(.+)$/);
      if (m) out.push({ test: m[1].trim(), line: i + 1 });
    } else if (ext === '.php') {
      const m = line.match(/^public\s+function\s+(test\w+)\s*\(/) || (/^(?:#\[Test\b|\*\s*@test\b)/.test(line) ? lines.slice(i + 1, i + 8).join('\n').match(/public\s+function\s+(\w+)\s*\(/) : null);
      if (m && !out.some(t => t.test === m[1])) out.push({ test: m[1], line: i + 1 + (lines.slice(i, i + 9).findIndex(l => l.includes(`function ${m[1]}`)) || 0) });
    } else if (ext === '.robot') {
      // A test case is a line that starts in the first column under "*** Test Cases ***".
      if (robotSection(lines, i) === 'tests' && /^\S/.test(lines[i]) && !/^(?:#|\*\*\*)/.test(lines[i])) out.push({ test: line, line: i + 1 });
    }
  }
  return out;
}
function robotSection(lines, i) {
  for (let k = i - 1; k >= 0; k--) if (/^\*\*\*/.test(lines[k])) return /test cases|tasks/i.test(lines[k]) ? 'tests' : /keywords/i.test(lines[k]) ? 'keywords' : 'other';
  return 'other';
}

// A helper's definition: the name it is called by, or null.
const NOT_A_NAME = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'constructor', 'describe', 'context', 'suite', 'test', 'it', 'specify', 'beforeEach', 'afterEach', 'before', 'after', 'beforeAll', 'afterAll', 'expect', 'super', 'do', 'else', 'try', 'with', 'new', 'await', 'async', 'elif', 'except']);
function definedIn(ext, line, raw) {
  let m = null;
  if (JS.test(ext)) {
    m = line.match(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*(\w+)\s*[(<]/)
      || line.match(/^(?:export\s+)?(?:const|let|var)\s+(\w+)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*(?::\s*[\w<>[\]., |]+)?\s*=>/)
      || line.match(/^Cypress\.Commands\.(?:add|overwrite)\s*\(\s*['"`](\w+)['"`]/)
      || line.match(/^(?:(?:public|private|protected|static|readonly|override|async|get|set)\s+)*(\w+)\s*(?:<[^>]*>)?\s*\([^;]*\)\s*(?::\s*[^{};]{1,200}(?:\{[^{};]{0,200}\}[^{};]{0,80})?)?\s*\{\s*$/)
      // (A Playwright fixture with its options: name: [async ({ page }, use) => { … }, { auto: true }].)
      || line.match(/^(\w+)\s*(?::\s*\[|[:=]\s*\(?)\s*(?:async\s*)?(?:function\b|(?:\([^)]*\)|[\w$]+)\s*(?::\s*[\w<>[\]., |]+)?\s*=>)/);
  } else if (JVM.test(ext)) m = (ext === '.cs' && line.match(/^(?:\[[^\]]*\]\s*)*(?:(?:public|private|protected|internal|static|async|override|virtual|sealed|new)\s+)+[\w<>[\],.? ]*?\b(\w+)\s*(?:<[\w<>[\],.? ]*>\s*)?\([^()]*\)\s*=>\s*\S.*;\s*$/)) || line.match(/^(?:@\w+(?:\([^)]*\))?\s+)*(?:(?:public|private|protected|internal|static|final|async|override|open|suspend|virtual|synchronized)\s+)+[\w<>[\],.? ]*?\b(\w+)\s*(?:<[\w<>[\],.? ]*>\s*)?\([^;]*\)?\s*(?:throws\s+[\w., ]+)?\s*(?::\s*[\w<>?.]+)?\s*(?:where\s+\w+\s*:[^{;=]*)?[{=]?\s*$/) || line.match(/^(?:override\s+)?(?:suspend\s+)?(?:fun|def|func)\s+(?:<[^>]*>\s*)?(?:`[^`]+`|(\w+))\s*[(<]/);
  else if (ext === '.py') m = line.match(/^(?:async\s+)?def\s+(\w+)\s*\(/);
  else if (ext === '.rb') m = line.match(/^def\s+(?:self\.)?(\w+[?!]?)/);
  else if (ext === '.php') m = line.match(/^(?:(?:public|private|protected|static|final)\s+)*function\s+(\w+)\s*\(/);
  else if (ROBOT.test(ext)) return null;
  const name = m && m[1];
  return name && !NOT_A_NAME.has(name) && raw ? name : null;
}
// A signature that goes on over several lines: verifyText(\n  locator: Locator,\n): Promise<void> {
function overLines(lines, i) {
  const m = lines[i].trim().match(/^(?:export\s+)?(?:default\s+)?(?:(?:public|private|protected|static|override|async|function)\s+)*\*?\s*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\(\s*$/);
  if (!m || NOT_A_NAME.has(m[1])) return null;
  for (let k = i + 1; k < Math.min(i + 15, lines.length); k++) {
    const l = lines[k].trim();
    if (/^\)\s*(?::\s*[^;]{1,200})?\{\s*$/.test(l)) return m[1];
    if (/^\)|;\s*$|=>\s*\{\s*$/.test(l)) return null;
  }
  return null;
}
const HOOK = /^(?:test\.)?(?:beforeEach|beforeAll|before|afterEach|afterAll|after|setup|teardown)\s*\(|^@(?:Before|After|BeforeEach|AfterEach|BeforeAll|AfterAll|BeforeMethod|AfterMethod|BeforeClass|AfterClass|BeforeSuite|AfterSuite|BeforeTest|AfterTest)\b|^\[(?:SetUp|TearDown|OneTimeSetUp|OneTimeTearDown|TestInitialize|TestCleanup)\b|^def\s+(?:setUp|tearDown|setup_method|teardown_method|setUpClass|tearDownClass)\b|^@pytest\.fixture\b|^(?:before|after)\s*(?:\(|do\b)|^(?:Suite|Test) (?:Setup|Teardown)\b|^\[(?:Setup|Teardown)\]|^(?:Before|After|BeforeAll|AfterAll|BeforeStep|AfterStep|BeforeSuite|AfterSuite|Around)\s*(?:\(|do\b|\{)/;

// Where what begins on a line closes: the line on which its brackets are all closed again, as
// in test('x', run({ steps: async () => { … } })) or a helper's body. What is defined inside
// belongs to it. null when that cannot be counted (within 400 lines, or before `stop`).
function blockEnd(lines, i, from = 0, stop = Infinity) {
  let depth = 0, opened = false;
  for (let k = i; k < Math.min(lines.length, i + 400, stop); k++) {
    const t = k === i ? cleaned(lines[i]).slice(from) : cleaned(lines[k]);
    if (k > i && commentLine(t)) continue;
    for (const c of t) { if (c === '(' || c === '{' || c === '[') { depth++; opened = true; } else if (c === ')' || c === '}' || c === ']') depth--; }
    if (opened && depth <= 0) return k + 1;
  }
  return null;
}

// ── Cucumber: which step definition a sentence of a .feature runs ─────────────
// A step definition says the sentences it stands for: a Cucumber Expression, a regular
// expression, a "parse" pattern (behave) or a plain text (pytest-bdd). A sentence matches the whole
// pattern, capitals as written, as Cucumber matches it.
const reEscape = (t) => t.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const NUMBER = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?';
const PARAMETER = { int: '-?\\d+', biginteger: '-?\\d+', long: '-?\\d+', short: '-?\\d+', byte: '-?\\d+', float: NUMBER, double: NUMBER, bigdecimal: NUMBER, word: '[^\\s]+', string: '"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\'', '': '.*' };
// The parameter types a suite defines for its expressions ({color}): name → what it matches, as a
// regular expression's source, or null where that cannot be read here (then it may be anything).
// defineParameterType({ name, regexp }) in JavaScript, ParameterType(name:, regexp:) in Ruby,
// @ParameterType("…") on a method of that name (or name = "…") in Java and Kotlin.
const REGEX_LITERAL = /^\/((?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+)\/[a-z]*/;
const RUBY_REGEX = /^(?:\/((?:\\.|[^/\\\n])+)\/[a-z]*|%r\{((?:\\.|[^}\\])*)\}[a-z]*|%r\(((?:\\.|[^)\\])*)\)[a-z]*|%r!((?:\\.|[^!\\])*)![a-z]*)/;
function regexpOf(text, ruby) {
  const one = (t) => { const r = (ruby ? RUBY_REGEX : REGEX_LITERAL).exec(t); if (r) return { src: r.slice(1).find(x => x != null), rest: t.slice(r[0].length) }; const q = t.match(QUOTED); return q && q[1] !== '`' ? { src: q[2].replace(/\\\\/g, '\\'), rest: t.slice(q[0].length) } : null; };
  if (text.startsWith('[')) {
    const out = []; let t = text.slice(1).trimStart();
    while (out.length < 20) { const r = one(t); if (!r) return null; out.push(`(?:${r.src})`); t = r.rest.trimStart(); if (t.startsWith(',')) { t = t.slice(1).trimStart(); if (t.startsWith(']')) break; continue; } if (t.startsWith(']')) break; return null; }
    return out.length ? out.join('|') : null;
  }
  return one(text)?.src ?? null;
}
function parameterTypesOf(files) {
  const out = new Map();
  for (const f of files) {
    const ext = extOf(f.path), text = f.text;
    if (!/ParameterType/.test(text)) continue;
    const calls = JS.test(ext) ? /\bdefineParameterType\s*\(\s*\{/g : ext === '.rb' ? /(?<![\w.])ParameterType\s*\(/g : null;
    if (calls) for (const m of text.matchAll(calls)) {
      const body = text.slice(m.index + m[0].length, m.index + m[0].length + 3000).split(/\bdefineParameterType\b|(?<![\w.])ParameterType\s*\(/)[0];
      const name = body.match(/\bname\s*:\s*(['"`])([^'"`\n]+)\1/), at = body.search(/\bregexp\s*:\s*/);
      if (!name) continue;
      out.set(name[2].trim(), at < 0 ? null : regexpOf(body.slice(at).replace(/^regexp\s*:\s*/, ''), ext === '.rb'));
    }
    if (JVM.test(ext)) for (const m of text.matchAll(/@ParameterType\s*\(((?:"(?:\\.|[^"\\\n])*"|[^()"]){0,2000})\)\s*(?:@\w+(?:\([^)]*\))?\s*)*(?:(?:public|private|protected|internal|static|final|open|override|suspend)\s+)*(?:fun\s+|[\w<>[\],.? ]+\s+)(\w+)\s*\(/g)) {
      const value = m[1].match(/^\s*(?:value\s*=\s*)?"((?:\\.|[^"\\])*)"/) || m[1].match(/\bvalue\s*=\s*"((?:\\.|[^"\\])*)"/), name = m[1].match(/\bname\s*=\s*"([^"]+)"/);
      out.set(name ? name[1] : m[2], value ? value[1].replace(/\\(.)/g, (x, c) => (c === '\\' || c === '"' ? c : x)) : null);
    }
  }
  return out;
}
function fromExpression(expr, types = null) {
  // Words at the spaces that stand outside (…) and {…}; a word with an unescaped / is a choice.
  const words = []; let cur = '', depth = 0;
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i];
    if (c === '\\' && i + 1 < expr.length) { cur += c + expr[++i]; continue; }
    if (c === '(' || c === '{') depth++; else if ((c === ')' || c === '}') && depth > 0) depth--;
    if (/\s/.test(c) && !depth) { if (cur) words.push(cur); words.push(c); cur = ''; continue; }
    cur += c;
  }
  if (cur) words.push(cur);
  const piece = (w) => {
    let out = '';
    for (let i = 0; i < w.length; i++) {
      const c = w[i];
      if (c === '\\' && i + 1 < w.length) { out += reEscape(w[++i]); continue; }
      if (c === '{') { const end = w.indexOf('}', i); if (end < 0) return null; const name = w.slice(i + 1, end).trim(); out += `(?:${(Object.hasOwn(PARAMETER, name) ? PARAMETER[name] : types?.get(name)) ?? '.*'})`; i = end; continue; }
      if (c === '(') { const end = w.indexOf(')', i); if (end < 0) return null; out += `(?:${reEscape(w.slice(i + 1, end).replace(/\\(.)/g, '$1'))})?`; i = end; continue; }
      out += reEscape(c);
    }
    return out;
  };
  const choice = (w) => {
    const alts = []; let cur2 = '', d = 0;
    for (let i = 0; i < w.length; i++) { const c = w[i]; if (c === '\\' && i + 1 < w.length) { cur2 += c + w[++i]; continue; } if (c === '(' || c === '{') d++; else if (c === ')' || c === '}') d--; if (c === '/' && !d) { alts.push(cur2); cur2 = ''; continue; } cur2 += c; }
    alts.push(cur2);
    const out = alts.map(piece);
    return out.some(x => x == null) ? null : alts.length > 1 ? `(?:${out.join('|')})` : out[0];
  };
  const body = words.map(w => (/^\s$/.test(w) ? reEscape(w) : choice(w)));
  if (body.some(x => x == null)) return null;
  try { return new RegExp(`^${body.join('')}$`); } catch { return null; }
}
// behave's "parse" pattern: {name}, {name:d}, {:w}; {{ and }} are braces.
function fromParse(p) {
  const TYPE = { d: '[-+]?\\d+', n: '[\\d,]+', f: NUMBER, F: NUMBER, e: NUMBER, g: NUMBER, w: '\\w+', W: '\\W+', s: '\\s+', S: '\\S+', l: '[a-z]+', u: '[A-Z]+' };
  let out = '';
  for (let i = 0; i < p.length; i++) {
    if (p.startsWith('{{', i) || p.startsWith('}}', i)) { out += reEscape(p[i]); i++; continue; }
    if (p[i] === '{') { const end = p.indexOf('}', i); if (end < 0) return null; const fmt = (p.slice(i + 1, end).split(':')[1] || '').trim(); out += `(?:${TYPE[fmt] ?? '.+?'})`; i = end; continue; }
    out += reEscape(p[i]);
  }
  return new RegExp(`^${out}$`);
}
// A regular expression of another language, as JavaScript reads it.
function fromRegex(src, flags = '', anchored = false) {
  let body = src.replace(/\\A/g, '^').replace(/\\[zZ]/g, '$').replace(/\\h/g, '[0-9a-fA-F]').replace(/\(\?P</g, '(?<');
  let more = flags.replace(/[gyx]/g, '');
  const inline = body.match(/^\(\?([imsx]+)\)/);
  if (inline) { body = body.slice(inline[0].length); more += inline[1].replace(/x/g, ''); }
  if (/x/.test(flags) || (inline && inline[1].includes('x'))) return null;
  if (anchored) body = `${body.startsWith('^') ? '' : '^'}${body}${/(?<!\\)\$$/.test(body) ? '' : '$'}`;
  try { return new RegExp(body, [...new Set(more)].join('')); } catch { return null; }
}
// The sentence pattern of a registration as a RegExp, or null when it cannot be read here.
function stepPattern({ text, kind, language, types = null }) {
  if (text == null) return null;
  if (kind === 'regex') return fromRegex(text.body, text.flags, language === 'cs' || language === 'py');
  if (kind === 'parse') return fromParse(text);
  if (kind === 'literal') return new RegExp(`^${reEscape(text)}$`);
  // A text that begins with ^ or ends with $ is meant as a regular expression (cucumber-jvm reads it so).
  if (/^\^|(?<!\\)\$$/.test(text)) return fromRegex(text, '', language === 'cs');
  // SpecFlow reads a text as a regular expression; Reqnroll a Cucumber Expression when it has {…}.
  if (language === 'cs' && !/\{\w*\}/.test(text)) return fromRegex(text, '', true);
  return fromExpression(text, types);
}

// The lines of a file that register step definitions: [{ line, keyword, pattern (RegExp | null),
// at }]: 'here' when the line itself begins what is run, 'next' when the method below it does
// (an annotation, a decorator), 'name' when it names the function (`handler`).
const STEP_REGISTRATION = /^[ \t]*(?:(?:Given|When|Then|And|But|Step|defineStep)\s*\(|(?:Given|When|Then|And|But)\s+(?:\/|%r|['"])|@(?:[\w.]+\.)?(?:Given|When|Then|And|But|given|when|then|step)\s*\(|\[(?:[\w.]+\.)?(?:Given|When|Then|StepDefinition)\b)/m;
const QUOTED = /^(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1/;
function stepDefinitionsIn(path, text, types = null) {
  const ext = extOf(path);
  if (ext === '.feature' || ROBOT.test(ext) || !STEP_REGISTRATION.test(text)) return [];
  const lines = text.split(/\r?\n/), out = [];
  const spans = JS.test(ext) ? testSpans(lines, testsInCode(path, text)) : [];
  const bdd = /pytest_bdd/.test(text);
  let matcher = bdd ? 'literal' : 'parse';
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || commentLine(line) || line.length > 2000) return;
    if (ext === '.py') {
      const use = line.match(/^(?:\w+\.)?use_step_matcher\(\s*['"](\w+)['"]/);
      if (use) { matcher = use[1] === 're' ? 'regex' : 'parse'; return; }
      const m = line.match(/^@(?:\w+\.)?(given|when|then|step|Given|When|Then|Step)\s*\(\s*(.*)$/);
      if (!m) return;
      let arg = m[2], kind = matcher;
      const via = arg.match(/^parsers\.(\w+)\(\s*(.*)$/);
      if (via) { kind = via[1] === 're' ? 'regex' : via[1] === 'string' ? 'literal' : 'parse'; arg = via[2]; }
      const q = arg.match(/^([rRuUbB]{0,2})(['"])((?:\\.|(?!\2)[^\\\n\r])*)\2/);
      const body = q && !/^(['"])\1/.test(arg.slice(q[1].length)) ? (/r/i.test(q[1]) ? q[3] : q[3].replace(/\\(["'\\])/g, '$1')) : null;
      out.push({ line: i + 1, keyword: m[1][0].toUpperCase() + m[1].slice(1), at: 'next', pattern: body == null ? null : stepPattern({ text: kind === 'regex' ? { body, flags: '' } : body, kind, language: 'py' }) });
      return;
    }
    if (ext === '.cs') {
      if (!/^\[/.test(line)) return;
      for (const m of line.matchAll(/(?:^\[|,)\s*(?:[\w.]+\.)?(Given|When|Then|StepDefinition)(?:Attribute)?\s*\(\s*(@?)"((?:""|\\.|[^"\\])*)"/g)) out.push({ line: i + 1, keyword: m[1] === 'StepDefinition' ? 'Step' : m[1], at: 'next', pattern: stepPattern({ text: m[2] ? m[3].replace(/""/g, '"') : m[3].replace(/\\(["\\])/g, '$1'), language: 'cs', types }) });
      return;
    }
    if (JVM.test(ext)) {
      const a = line.match(/^@(?:[\w.]+\.)?(Given|When|Then|And|But)\s*\(\s*(?:value\s*=\s*)?(.*)$/);
      const l = !a && line.match(/^(Given|When|Then|And|But)\s*\(\s*(.*)$/);
      const m = a || l;
      if (!m) return;
      const groovy = m[2].match(/^~\/((?:\\.|[^/\\])+)\//);
      const q = !groovy && m[2].match(/^"((?:\\.|[^"\\])*)"/);
      if (!a && !groovy && !(q && /^\s*(?:,|\)\s*\{)/.test(m[2].slice(q[0].length)))) return;
      out.push({ line: i + 1, keyword: m[1], at: a ? 'next' : 'here', pattern: groovy ? fromRegex(groovy[1]) : q ? stepPattern({ text: q[1].replace(/\\(["\\])/g, '$1'), language: 'jvm', types }) : null });
      return;
    }
    if (ext === '.rb') {
      const m = line.match(/^(Given|When|Then|And|But|Step)\s*\(?\s*(\/(?:\\.|[^/\\])+\/[a-z]*|%r(?:\{(?:\\.|[^}\\])*\}|\((?:\\.|[^)\\])*\)|\[(?:\\.|[^\]\\])*\]|!(?:\\.|[^!\\])*!|\|(?:\\.|[^|\\])*\|)[a-z]*|(['"])(?:\\.|(?!\3)[^\\])*\3)\s*\)?\s*(?:do\b|\{)/);
      if (!m) return;
      const src = m[2], rx = src.match(/^\/((?:\\.|[^/\\])+)\/([a-z]*)$/) || src.match(/^%r.((?:\\.|[^\\])*).([a-z]*)$/);
      // (Ruby's m is JavaScript's s: a dot that matches a line break.)
      out.push({ line: i + 1, keyword: m[1], at: 'here', pattern: rx ? fromRegex(rx[1], rx[2].replace(/m/g, 's')) : stepPattern({ text: src.slice(1, -1).replace(/\\(["'\\])/g, '$1'), language: 'rb', types }) });
      return;
    }
    if (!JS.test(ext)) return;
    if (spans.some(([from, end]) => from < i + 1 && i + 1 <= end)) return;
    const deco = line.match(/^@(given|when|then)\s*\(\s*(.*)$/);
    const m = deco || line.match(/^(Given|When|Then|And|But|Step|defineStep)\s*\(\s*(.*)$/);
    if (!m) return;
    // The sentence may stand on the lines below: Then(\n  'I see …',\n  Then_I_see,\n);
    const rest = m[2] || lines.slice(i + 1, i + 5).map(x => x.trim()).join(' ');
    let pattern = null, after = null;
    const lit = rest.match(/^\/((?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\[\n])+)\/([a-z]*)/);
    const q = !lit && rest.match(QUOTED);
    if (lit) { pattern = fromRegex(lit[1], lit[2]); after = rest.slice(lit[0].length); }
    else if (q) { pattern = q[1] === '`' && q[2].includes('${') ? null : stepPattern({ text: q[2].replace(/\\(["'`\\])/g, '$1'), language: 'js', types }); after = rest.slice(q[0].length); }
    else if (!/^[A-Za-z_$][\w$.]*\s*,/.test(rest)) return;          // When(mock.get()): no sentence, no registration
    const keyword = m[1][0].toUpperCase() + m[1].slice(1);
    if (deco) { out.push({ line: i + 1, keyword, at: 'next', pattern }); return; }
    const named = after != null && after.match(/^\s*,\s*(?!async\b|function\b)([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*(?:\)|,\s*(?:\)|\{|$))/);
    if (named) out.push({ line: i + 1, keyword, at: 'name', handler: named[1].split('.').pop(), pattern });
    else out.push({ line: i + 1, keyword, at: 'here', pattern });
  });
  return out;
}

// The lines that read as assertions and say nothing of their own: line → the lines asked in its
// place, or null for none.
//   - .should(($el) => { … }) or .and(…), whose function asserts on lines of its own: those lines
//     are its assertions (Cypress runs the function again until they hold), and they are asked in
//     its place (account.js asks the wrapper when none of them is asked in the same part);
//   - what CodeceptJS tries, tryTo(() => I.seeElement(…)): a condition, which gives false and fails
//     nothing. Only a line that asserts by CodeceptJS's words alone: an expect or an assert(…) of
//     the usual kind is asked wherever it stands, as it always was. (retryTo(…) is no condition: it
//     fails the test when the last try fails.)
const SHOULD_FUNCTION = /\.(?:should|and)\(\s*(?:async\s*)?(?:\([^()]*\)\s*(?::[^=()]*)?=>|function\b|[A-Za-z_$][\w$]*\s*=>)/;
const TRIED = /(?<![\w$.])tryTo\s*\(/;
// The calls whose brackets are open where a line begins, from the inside out ('' for a block).
function enclosingCalls(lines, i, most = 80) {
  const out = [];
  let depth = 0;
  for (let k = i - 1; k >= 0 && i - k <= most; k--) {
    const t = cleaned(lines[k].slice(0, 2000));
    if (!t || commentLine(t)) continue;
    for (let j = t.length - 1; j >= 0; j--) {
      const c = t[j];
      if (c === ')' || c === '}' || c === ']') depth++;
      else if (c === '(' || c === '{' || c === '[') { if (depth > 0) depth--; else out.push(c === '(' ? (t.slice(0, j).match(/([A-Za-z_$][\w$]*)\s*$/) || [])[1] || '' : ''); }
    }
  }
  return out;
}
// The line without what it tries: tryTo(…) taken out.
function untried(raw) {
  let t = cleaned(raw);
  for (let n = 0; n < 10; n++) {
    const at = t.search(TRIED);
    if (at < 0) break;
    let d = 0, e = t.indexOf('(', at);
    for (; e < t.length; e++) { if (t[e] === '(') d++; else if (t[e] === ')' && --d === 0) break; }
    t = t.slice(0, at) + t.slice(e + 1);
  }
  return t;
}
// What stands on the line after the bracket `level` levels out closes (0: the innermost one open where
// the line begins), or null when it does not close on the line.
function afterClosing(raw, level) {
  const t = cleaned(raw);
  let depth = 0, closed = 0;
  for (let j = 0; j < t.length; j++) {
    const c = t[j];
    if (c === '(' || c === '{' || c === '[') depth++;
    else if (c === ')' || c === '}' || c === ']') { if (depth > 0) depth--; else if (++closed > level) return t.slice(j + 1); }
  }
  return null;
}
// Does the line assert by the usual words, those the checker read before it knew CodeceptJS?
const assertsByUsualWords = (raw) => { const line = withoutTitle(raw.trim()); return ASSERTION.some(re => re.test(line)); };
function notOwnAssertions(path, text) {
  const out = new Map(), ext = extOf(path), lines = text.split(/\r?\n/);
  if (!JS.test(ext)) return out;
  // (tryTo is CodeceptJS's: elsewhere a function of that name may well fail the test.)
  const words = assertionWordsOf(path, text), tried = !!words?.codecept && TRIED.test(text);
  lines.forEach((raw, i) => {
    if (raw.length > 2000) return;
    if (tried && isAssertion(raw, path, words) && !assertsByUsualWords(raw)) {
      if (TRIED.test(raw) && !isAssertion(untried(raw), path, words)) { out.set(i + 1, null); return; }
      const open = enclosingCalls(lines, i), level = open.indexOf('tryTo');
      if (level >= 0) { const rest = afterClosing(raw, level); if (rest == null || !isAssertion(rest, path, words)) { out.set(i + 1, null); return; } }
    }
    if (!SHOULD_FUNCTION.test(raw) || !isAssertion(raw, path)) return;
    if (isAssertion(raw.slice(0, raw.search(SHOULD_FUNCTION)).trim(), path)) return;
    const end = blockEnd(lines, i);
    if (!end || end - 1 <= i) return;
    const inner = [];
    for (let k = i + 1; k < end; k++) if (isAssertion(lines[k], path)) inner.push(k + 1);
    if (inner.length) out.set(i + 1, inner);
  });
  return out;
}

// The spans of a file's tests, [from, end], from the call that begins with the title (JavaScript).
function testSpans(lines, tests) {
  const at = tests.map(t => t.line).sort((a, b) => a - b);
  return at.map((from, k) => { const open = cleaned(lines[from - 1]).search(/\(\s*(?:""|$)/); return [from, open < 0 ? null : blockEnd(lines, from - 1, open, (at[k + 1] || lines.length + 1) - 1)]; }).filter(([, end]) => end != null);
}

// The sentences each scenario of a .feature says, with the line each stands on: those of the
// Background (of the feature, and of the Rule it is in), then its own; in a Scenario Outline, once for each row of its Examples. Rows
// past ROWS_MOST are not read: they stand there as { line, past, rows } (the first of them, how many,
// the lines of all).
// null when the file is written in another language than English.
const SENTENCE_MOST = 4000;
const ROWS_MOST = 1000;
function sentencesOf(text) {
  const lines = text.split(/\r?\n/);
  const lang = (lines.slice(0, 8).join('\n').match(/^\s*#\s*language\s*:\s*([\w-]+)/m) || [])[1];
  if (lang && !/^en(?:$|-)/i.test(lang)) return null;
  const scenarios = [];
  let block = null, doc = null, featureBg = [], ruleBg = null;
  const cells = (l) => l.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
  lines.forEach((raw, i) => {
    const l = raw.trim();
    if (doc) { if (l.startsWith(doc)) doc = null; return; }
    if (/^(?:"""|```)/.test(l)) { doc = l.slice(0, 3); return; }
    if (!l || l.startsWith('#') || l.startsWith('@')) return;
    const h = l.match(/^(Feature|Rule|Background|Scenario Outline|Scenario Template|Scenario|Examples|Example|Scenarios):/);
    if (h) {
      const k = h[1];
      if (k === 'Feature') block = null;
      else if (k === 'Rule') { ruleBg = []; block = null; }
      else if (k === 'Background') block = { into: ruleBg || featureBg };
      else if (k === 'Examples' || k === 'Scenarios') block = block && block.scenario ? { scenario: block.scenario, head: null } : null;
      else { const s = { line: i + 1, own: [], bg: [featureBg, ruleBg], rows: [] }; scenarios.push(s); block = { scenario: s, steps: s.own }; }
      return;
    }
    if (l.startsWith('|')) { if (block && block.scenario && !block.steps) { if (!block.head) block.head = cells(l); else { const row = cells(l); block.scenario.rows.push({ line: i + 1, cells: Object.fromEntries(block.head.map((n, k) => [n, row[k] ?? ''])) }); } } return; }
    // (The line is trimmed already: what follows the keyword is the sentence, read in one pass.)
    const m = l.match(/^(Given|When|Then|And|But|\*)\s+(\S.*)$/);
    if (!m || !block) return;
    const said = { text: m[2].slice(0, SENTENCE_MOST + 1), line: i + 1 };
    if (block.into) block.into.push(said); else if (block.steps) block.steps.push(said);
  });
  const out = new Map();
  for (const s of scenarios) {
    const all = [...s.bg[0], ...(s.bg[1] || []), ...s.own];
    const rows = s.rows.slice(0, ROWS_MOST).map(r => r.cells);
    const said = !rows.length ? all : all.flatMap(x => (/<[^<>]+>/.test(x.text) ? [...new Set(rows.map(r => x.text.replace(/<([^<>]+)>/g, (y, n) => (Object.hasOwn(r, n) ? r[n] : y))))].map(text => ({ text, line: x.line })) : [x]));
    if (s.rows.length > ROWS_MOST) said.push({ text: '', line: s.rows[ROWS_MOST].line, past: s.rows.length - ROWS_MOST, rows: s.rows.slice(ROWS_MOST).map(r => r.line) });
    out.set(s.line, said);
  }
  return out;
}

/**
 * The parts of a file, in its order: [{ kind: 'test' | 'hook' | 'helper' | 'top', name, from, to }]
 * (line numbers, both ends included). A part ends where the next one begins.
 */
function partsOf(path, text) {
  const ext = extOf(path), lines = text.split(/\r?\n/);
  const tests = testsInCode(path, text);
  const starts = new Map(tests.map(t => [t.line, { kind: 'test', name: t.test }]));
  // What is defined inside a test belongs to it: in JavaScript up to where the test's brackets
  // close, in Python while the lines stand deeper than its def. So does a function a hook or a
  // helper keeps to itself (const x = () => …, function x() …). A method or a callback it hands
  // on ({ validate: () => … }) is a part of its own, `within` the helper, and what follows it
  // inside the helper is the helper's again (a part that `continues` it).
  const js = JS.test(ext), testEnd = new Map(js ? testSpans(lines, tests) : []);
  const steps = stepDefinitionsIn(path, text), here = new Map(steps.filter(d => d.at === 'here').map(d => [d.line, d]));
  let inside = 0, def = null, last = null;
  const open = [];    // the helpers and hooks whose brackets are still open: { from, end, kind, name }
  const indent = (l) => l.match(/^\s*/)[0].replace(/\t/g, '    ').length;
  lines.forEach((raw, i) => {
    const n = i + 1, line = raw.trim();
    if (!line || commentLine(line)) return;
    if (ext === '.py') { if (def != null && indent(raw) <= def) def = null; if (def != null) return; }
    while (open.length && open[open.length - 1].end < n) open.pop();
    const holder = open[open.length - 1];
    if (starts.has(n)) { if (n > inside) inside = testEnd.get(n) || 0; last = { from: n, end: testEnd.get(n) || 0 }; if (ext === '.py' && /^(?:async\s+)?def\b/.test(line)) def = indent(raw); return; }
    if (n <= inside) return;
    let start = null;
    if (HOOK.test(line)) start = { kind: 'hook', name: line.slice(0, 40) };
    else if (ROBOT.test(ext)) { if (/^\S/.test(raw) && !/^(?:#|\*\*\*)/.test(raw) && robotSection(lines, i) === 'keywords') starts.set(i + 1, { kind: 'helper', name: line }); return; }
    // A step definition written where it is registered: named by its line, which no call can say.
    else if (here.has(i + 1)) { const d = here.get(i + 1); start = { kind: 'helper', name: `step ${line.slice(0, 120)}`, step: { keywords: [d.keyword], patterns: [d.pattern] } }; }
    else {
      const name = definedIn(ext, line, raw) || (JS.test(ext) ? overLines(lines, i) : null);
      // A Playwright fixture with { auto: true } runs for every test, which names it nowhere: a hook.
      const end = name && js && /^\w+\s*:\s*\[/.test(line) ? blockEnd(lines, i) : null;
      if (end && /\bauto\s*:\s*true\b/.test(lines.slice(Math.max(i, end - 3), end).join(' '))) start = { kind: 'hook', name };
      else if (name) start = { kind: 'helper', name };
    }
    if (!start) {
      // Back in the helper after a part within it closed: the lines are the helper's again.
      if (js && holder && last && last.from !== holder.from && last.end && last.end < n && !/^[\s)}\];,]*$/.test(line)) { starts.set(n, { kind: holder.kind, name: holder.name, continues: holder.from }); last = { from: n, end: holder.end }; }
      return;
    }
    if (js && holder && /^(?:(?:const|let|var)\s+[\w$]+\s*(?::[^=]+)?=|(?:async\s+)?function\b)/.test(line)) return;
    if (js && holder) start.within = holder.from;
    starts.set(n, start);
    if (js) { const end = blockEnd(lines, i) || 0; open.push({ from: n, end, kind: start.kind, name: start.name }); last = { from: n, end }; }
    if (ext === '.py' && /^(?:async\s+)?def\b/.test(line)) def = indent(raw);
  });
  // An annotation or a decorator gives the method below it its sentence.
  for (const d of steps.filter(x => x.at === 'next')) {
    const at = [...starts.keys()].filter(n => n > d.line && n <= d.line + 8).sort((a, b) => a - b)[0];
    const s = at && starts.get(at);
    if (s && s.kind === 'helper') { s.step ||= { keywords: [], patterns: [] }; s.step.keywords.push(d.keyword); s.step.patterns.push(d.pattern); }
  }
  const at = [...starts.keys()].sort((a, b) => a - b);
  const out = at.length && at[0] > 1 ? [{ kind: 'top', name: '', from: 1, to: at[0] - 1 }] : at.length ? [] : [{ kind: 'top', name: '', from: 1, to: lines.length }];
  at.forEach((from, k) => out.push({ ...starts.get(from), from, to: (at[k + 1] || lines.length + 1) - 1 }));
  return out;
}

// The names a part calls. Robot calls by words, everything else by `name(`.
const ACTOR_STEP = /^(?:see|dontSee|grab|expect|wait)\w*$|^(?:amOnPage|click|clickLink|doubleClick|rightClick|forceClick|forceRightClick|fillField|appendField|clearField|checkOption|uncheckOption|selectOption|attachFile|pressKey|pressKeyDown|pressKeyUp|type|moveCursorTo|dragAndDrop|dragSlider|focus|blur|scrollTo|scrollIntoView|scrollPageToTop|scrollPageToBottom|switchTo|switchToNextTab|switchToPreviousTab|closeCurrentTab|closeOtherTabs|openNewTab|refreshPage|resizeWindow|executeScript|executeAsyncScript|saveScreenshot|saveElementScreenshot|say|usePlaywrightTo|usePuppeteerTo|useWebDriverTo|setCookie|clearCookie|makeApiRequest|mockRoute|stopMockingRoute|amAcceptingPopups|acceptPopup|amCancellingPopups|cancelPopup|haveRequestHeaders|sendGetRequest|sendPostRequest|sendPutRequest|sendPatchRequest|sendDeleteRequest|amInPath|handleDownloads|startRecordingTraffic|stopRecordingTraffic|flushNetworkTraffics)$/;
const spoken = (s) => s.toLowerCase().replace(/[\s_]+/g, '');
// `actor`: where the names of CodeceptJS's own steps called on I go (callsOf gives them back when the
// code defines a step of its own of that name, in actor({ … })).
function calledIn(ext, text, actor = null) {
  if (ROBOT.test(ext)) return new Set(text.split(/\r?\n/).flatMap(l => l.trim().replace(/^\$\{[^}]+\}\s*=?\s*/, '').split(/\s{2,}|\t/)).filter(Boolean).map(spoken));
  const out = new Set();
  // CodeceptJS (`actor`, given for its files): I.see(…), I.click(…) are the framework's own steps,
  // which run a helper of the code only where a step of its own (actor) has that name.
  for (const m of text.matchAll(/(?<![\w$])([A-Za-z_]\w*[?!]?)\s*(?:<[\w, ]+>)?\(/g)) { if (actor && JS.test(ext) && ACTOR_STEP.test(m[1]) && /(?<![\w$.])I\.\s*$/.test(text.slice(Math.max(0, m.index - 4), m.index))) actor.add(m[1]); else out.add(m[1]); }
  if (ext === '.rb') for (const m of text.matchAll(/(?:^|[\s.(])([a-z_]\w*[?!]?)(?=\s|$)/gm)) out.add(m[1]);
  // A fixture is called by naming it as a parameter: def test_a(page, cart), and in JavaScript what
  // a test or another fixture takes apart, async ({ page, cart }) => … (Playwright's test.extend).
  if (ext === '.py') for (const m of text.matchAll(/def\s+\w+\s*\(([^)]*)\)/g)) for (const p of m[1].split(',')) out.add(p.trim().split(/[:=\s]/)[0]);
  if (JS.test(ext)) for (const m of text.matchAll(/\(\s*\{([^{}()]*)\}\s*(?::\s*(?:\{[^{}()]*\}|[\w$.<>[\] |]+))?\s*(?:,[^(){}]*)?\)\s*(?::[^=;{}()]*)?=>|\bfunction\b[^({]*\(\s*\{([^{}()]*)\}/g)) for (const p of (m[1] ?? m[2]).split(',')) { const n = p.trim().replace(/^\.\.\./, '').split(/[\s:=]/)[0]; if (/^[A-Za-z_$][\w$]*$/.test(n)) out.add(n); }
  return out;
}

/**
 * Who calls what: for every test, the helpers it reaches (through others too). A helper
 * whose name several files define is reached by whoever calls the name, and `sure` is false.
 * files: [{ path, text }] → { parts: Map path → parts, reach(path, part) → Map helperId → sure, helpers: Map helperId → { path, part, name } }
 */
// What a JavaScript file imports by a relative path, and where such a path leads.
const RELATIVE_IMPORT = /(?:\bfrom\s*|\brequire\s*\(\s*|\bimport\s*\(\s*|^\s*import\s+)(['"`])(\.{1,2}\/[^'"`\n]+)\1/gm;
const JS_ENDINGS = ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts'];
const joinPath = (dir, rel) => { const out = []; for (const x of `${dir}/${rel}`.split('/')) { if (x === '..') out.pop(); else if (x && x !== '.') out.push(x); } return out.join('/'); };

// The files CodeceptJS gives a test or a page object by name (include: { cartPage: './pages/cart.js' }
// in its configuration, taken as ({ I, cartPage }) or inject()): name → path.
const CODECEPT_CONFIG = /(?:^|\/)codecept\.(?:conf\.[cm]?[jt]s|json)$/;
function codeceptIncludes(files) {
  const out = new Map(), known = new Set(files.map(f => f.path));
  for (const f of files) if (CODECEPT_CONFIG.test(f.path)) {
    const block = f.text.match(/["']?include["']?\s*:\s*\{([^{}]{0,4000})\}/);
    if (!block) continue;
    const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '';
    for (const m of block[1].matchAll(/(['"]?)([A-Za-z_$][\w$]*)\1\s*:\s*(['"`])([^'"`\n]+)\3/g)) {
      const at = joinPath(dir, m[4]);
      const hit = [at, ...JS_ENDINGS.map(e => `${at}.${e}`), ...JS_ENDINGS.slice(0, 4).map(e => `${at}/index.${e}`)].find(c => known.has(c));
      if (hit) out.set(m[2], hit);
    }
  }
  return out;
}
const CLASS_LINE = /^\s*(?:export\s+)?(?:default\s+)?(?:(?:public|private|protected|internal|abstract|static|final|sealed|open|data|partial)\s+)*class\s+([A-Za-z_$][\w$]*)/;

/**
 * more.includes: what codeceptIncludes says, of all the code. more.extra: the paths of the files that
 * only this checker reads (the one before it did not): what they define of a name that the other
 * files define once does not make a call of that name unsure.
 */
function callsOf(files, more = {}) {
  const parts = new Map(), helpers = new Map(), byName = new Map(), calls = new Map(), registered = [], actorCalls = new Map();
  const extra = more.extra || new Set();
  const keyOf = (ext, name) => (ROBOT.test(ext) ? spoken(name) : name);
  const types = parameterTypesOf(files), partById = new Map(), linesOfFile = new Map();
  for (const f of files) {
    const ext = extOf(f.path), lines = f.text.split(/\r?\n/), mine = partsOf(f.path, f.text);
    parts.set(f.path, mine); linesOfFile.set(f.path, lines);
    for (const p of mine) {
      const id = `${f.path}:${p.from}`;
      partById.set(id, p);
      // The first line names the part itself; what it is given there is called all the same. (A
      // sentence of a .feature runs the step definitions it matches, below; what reads as a call in
      // its words is read too, as it always was.)
      const actor = CODECEPT_FILE.test(f.text) ? new Set() : null;
      calls.set(id, calledIn(ext, lines.slice(p.from - 1, p.to).join('\n'), actor));
      if (actor?.size) actorCalls.set(id, actor);
      // (Its own name called below the first line is called: a method that hands on to another of
      // its name, this.checkout.confirm() in confirm().)
      if (p.kind === 'helper') { if (ROBOT.test(ext) || ext === '.rb' || !new RegExp(`(?<![\\w$])${reEscape(p.name)}\\s*(?:<[\\w, ]+>)?\\(`).test(lines.slice(p.from, p.to).join('\n'))) calls.get(id).delete(p.name); helpers.set(id, { path: f.path, part: p, name: p.name }); if (p.continues) continue; const key = keyOf(ext, p.name); if (!byName.has(key)) byName.set(key, []); byName.get(key).push(id); }
    }
    for (const d of stepDefinitionsIn(f.path, f.text, types)) registered.push({ ...d, path: f.path });
  }
  // I.addProduct() runs the step of that name a CodeceptJS actor({ … }) defines.
  const actorFiles = new Set(files.filter(f => /\bactor\s*\(/.test(f.text)).map(f => f.path));
  for (const [id, names] of actorCalls) for (const n of names) if ((byName.get(n) || []).some(h => actorFiles.has(helpers.get(h).path))) calls.get(id).add(n);
  // The step definitions: what each runs (its part, the method below it, the function it names).
  const steps = { parts: new Set(), keywords: new Map(), unread: new Set(), unlinked: [], sentences: new Map() };
  const definitions = registered.map((d) => {
    const own = parts.get(d.path) || [];
    const p = d.at === 'here' ? own.find(x => x.from === d.line) : d.at === 'next' ? own.find(x => x.kind === 'helper' && x.from > d.line && x.from <= d.line + 8) : null;
    const targets = d.at === 'name' ? byName.get(d.handler) || [] : p ? [`${d.path}:${p.from}`] : [];
    for (const t of targets) { steps.parts.add(t); if (!steps.keywords.has(t)) steps.keywords.set(t, new Set()); steps.keywords.get(t).add(d.keyword); if (!d.pattern) steps.unread.add(t); }
    return { ...d, targets };
  }).filter(d => d.pattern && d.targets.length);
  // Each scenario runs, surely, every step definition its sentences match as the checker reads them,
  // whatever their kind, and every function of the name one of them names: where a framework would
  // run only one of them (behave the first, SpecFlow the one of the sentence's kind), the checker
  // cannot be sure it reads which as the framework does, and asks all of them.
  const direct = new Map(), matched = new Map();
  // (A sentence longer than any a person writes is matched with none, and named: a pattern of the code
  // could take minutes over it.)
  const runs = (text) => {
    if (!matched.has(text)) matched.set(text, [...new Set((text.length > SENTENCE_MOST ? [] : definitions.filter(d => d.pattern.test(text))).flatMap(d => d.targets))]);
    return matched.get(text);
  };
  for (const f of files) if (extOf(f.path) === '.feature') {
    const said = sentencesOf(f.text);
    for (const p of parts.get(f.path)) if (p.kind === 'test') {
      const id = `${f.path}:${p.from}`, to = new Map(), list = [];
      if (!said) { steps.unlinked.push({ path: f.path, line: p.from, text: '', scenario: p.from }); continue; }
      for (const x of said.get(p.from) || []) {
        if (x.past) { steps.unlinked.push({ path: f.path, line: x.line, text: '', scenario: p.from, past: x.past, rows: x.rows }); continue; }
        const targets = runs(x.text);
        if (!targets.length) steps.unlinked.push({ path: f.path, line: x.line, text: x.text.slice(0, 200), scenario: p.from });
        for (const t of targets) to.set(t, true);
        list.push({ line: x.line, targets });
      }
      direct.set(id, to); steps.sentences.set(id, list);
    }
  }
  // What runs with a helper: the rest of it after a part within it, and a callback within it
  // that nothing calls by its name (cy.session(id, …, { validate: () => … })).
  const called = new Set([...calls.values()].flatMap(c => [...c]));
  const inner = new Map();
  for (const [path, mine] of parts) for (const p of mine) {
    const holder = p.continues ?? p.within;
    if (holder == null || (p.continues == null && called.has(keyOf(extOf(path), p.name)))) continue;
    const id = `${path}:${holder}`;
    if (!inner.has(id)) inner.set(id, []);
    inner.get(id).push(`${path}:${p.from}`);
  }
  // What a JavaScript file imports by a relative path: of a name several files define, the one of
  // the file it imports is the one it calls, when it imports one of them alone (and defines none).
  const texts = new Map(files.map(f => [f.path, f.text])), imports = new Map();
  const importedBy = (path) => {
    if (!imports.has(path)) {
      const out = new Set(), dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
      if (JS.test(extOf(path))) for (const m of (texts.get(path) || '').matchAll(RELATIVE_IMPORT)) { const at = joinPath(dir, m[2]); const hit = [at, at.replace(/\.js$/, '.ts'), ...JS_ENDINGS.map(e => `${at}.${e}`), ...JS_ENDINGS.slice(0, 4).map(e => `${at}/index.${e}`)].find(c => texts.has(c)); if (hit) out.add(hit); }
      imports.set(path, out);
    }
    return imports.get(path);
  };
  // Of several methods of one name, the one a part calls: of the class its receiver is made from
  // (const cart = new CartPage(page); cart.verify(), new CartPage(page).verify(), this.verify()),
  // or of the file CodeceptJS gives under the receiver's name (({ I, cartPage }) => cartPage.verify()).
  // A call whose receiver cannot be read so tells nothing.
  const classes = new Map();
  const classAt = (path, line) => { const key = `${path}:${line}`; if (!classes.has(key)) { const l = linesOfFile.get(path) || []; let found = null; for (let k = Math.min(line, l.length) - 1; k >= 0 && line - k < 5000; k--) { const m = l[k].length < 2000 && l[k].match(CLASS_LINE); if (m) { found = m[1]; break; } } classes.set(key, found); } return classes.get(key); };
  const made = new Map();
  const madeFrom = (path, name) => {
    const key = `${path} ${name}`;
    if (made.has(key)) return made.get(key);
    const t = texts.get(path) || '', n = reEscape(name), found = new Set();
    for (const m of t.matchAll(new RegExp(`(?<![\\w$])${n}\\s*(?::\\s*([A-Z][\\w$]*)\\b|=\\s*(?:await\\s+)?(?:new\\s+)?([A-Z][\\w$]*)\\s*[(<])`, 'g'))) found.add(m[1] || m[2]);
    for (const m of t.matchAll(new RegExp(`\\b([A-Z][\\w$]*)(?:<[^<>;=()\\n]*>)?\\s+${n}\\s*[=;,)]`, 'g'))) found.add(m[1]);
    made.set(key, found.size === 1 ? [...found][0] : null);
    return made.get(key);
  };
  const resolved = new Map();
  const receivedBy = (id, name, found) => {
    const key = `${id} ${name}`;
    if (!resolved.has(key)) {
      const out = new Set(), p = partById.get(id), path = id.slice(0, id.lastIndexOf(':'));
      const text = p ? (linesOfFile.get(path) || []).slice(p.from - 1, p.to).join('\n') : '';
      const n = reEscape(name);
      for (const m of text.matchAll(new RegExp(`(?:\\bnew\\s+([A-Z][\\w$]*)\\s*\\([^()]*\\)|([A-Za-z_$][\\w$]*))\\s*\\.\\s*${n}\\s*[(<]`, 'g'))) {
        const r = m[2], file = r && more.includes?.get(r);
        const cls = m[1] || (r === 'this' || r === 'self' ? classAt(path, p.from) : file ? null : madeFrom(path, r));
        const hit = file ? found.filter(h => helpers.get(h).path === file) : cls ? found.filter(h => classAt(helpers.get(h).path, helpers.get(h).part.from) === cls) : [];
        if (hit.length === 1) out.add(hit[0]);
      }
      resolved.set(key, out);
    }
    return resolved.get(key);
  };
  const memo = new Map();
  const reach = (path, part) => {
    const start = `${path}:${part.from}`;
    if (memo.has(start)) return memo.get(start);
    const seen = new Map(), queue = [[start, true]];
    while (queue.length) {
      const [id, sure] = queue.pop();
      const go = (h, certain) => { if (seen.has(h) && (seen.get(h) || !certain)) return; seen.set(h, certain); queue.push([h, certain]); };
      const from = id.slice(0, id.lastIndexOf(':'));
      for (const name of calls.get(id) || []) {
        const found = byName.get(name) || [];
        const mine = found.length > 1 && !found.some(h => helpers.get(h).path === from) ? found.filter(h => importedBy(from).has(helpers.get(h).path)) : [];
        const which = found.length > 1 ? receivedBy(id, name, found) : null;
        // Of a name the files the checker read before define once, that one, as it was read then.
        const before = found.length > 1 && extra.size ? found.filter(h => !extra.has(helpers.get(h).path)) : [];
        for (const h of found) go(h, sure && (found.length === 1 || (before.length === 1 && before[0] === h) || (mine.length === 1 && mine[0] === h) || which.has(h)));
      }
      for (const [h, certain] of direct.get(id) || []) go(h, sure && certain);
      for (const h of inner.get(id) || []) go(h, sure);
    }
    memo.set(start, seen);
    return seen;
  };
  return { parts, helpers, reach, steps };
}

/**
 * What the names of the code stand for: name → [{ path, line, text }], each text what the name
 * is given or, for a helper, what its body holds. files: [{ path, text }], data: [[path, text]].
 */
function definitionsOf(files, data = []) {
  const out = new Map();
  const add = (name, d) => { if (NOT_A_NAME.has(name)) return; let l = out.get(name); if (!l) out.set(name, l = []); if (l.length < 60) l.push({ ...d, text: d.text.slice(0, 900) }); };
  const GIVEN = /^(?:(?:export|default|public|private|protected|internal|static|final|readonly|const|let|var|val|def|override|async|get|declare)\s+)*(?:(?:[A-Za-z_][\w.]*(?:<[^=;]*>)?(?:\[\])?\??)\s+)?(?:this\.|self\.|cls\.)?["'`]?([A-Za-z_$][\w$]*)["'`]?\s*(?::\s*[A-Za-z_][\w<>[\]., |]*?)?\s*(?:=>|=(?![=>])|:(?!:))\s*(\S.*)$/;
  for (const f of files) {
    const ext = extOf(f.path), lines = f.text.split(/\r?\n/);
    for (const p of partsOf(f.path, f.text)) if (p.kind === 'helper' && !p.continues) add(ROBOT.test(ext) ? spoken(p.name) : p.name, { path: f.path, line: p.from, text: lines.slice(p.from - 1, Math.min(p.to, p.from + 24)).join('\n'), body: true });
    lines.forEach((raw, i) => {
      const line = raw.trim();
      if (!line || line.length > 2000 || commentLine(line) || importLine(line)) return;
      const at = { path: f.path, line: i + 1 };
      let m;
      if (/^(?:@(?:FindBy|FindBys|FindAll|iOS\w+|Android\w+)\b|\[FindsBy\b)/.test(line)) { const whole = lines.slice(i, i + 6).map(l => l.trim()).join(' '); if ((m = whole.match(/\b(\w+)\s*(?:;|\{\s*get)/))) add(m[1], { ...at, text: whole.slice(0, whole.indexOf(m[0]) + m[0].length) }); return; }
      if (ROBOT.test(ext)) { if ((m = raw.match(/^[$@&]\{\s*([\w ]+?)\s*\}\s*=?(?:\s{2,}|\t)(.+)$/))) add(m[1], { ...at, text: `"${m[2].replace(/"/g, ' ')}"` }); return; }
      if (ext === '.rb' && (m = line.match(/^(?:element|elements|section|sections)\s+:(\w+)\s*,\s*(.+)$/))) { add(m[1], { ...at, text: m[2] }); return; }
      if (!(m = line.match(GIVEN)) && !(m = line.match(/^(?:self|this)\.(\w+)\s*=\s*(\S.*)$/))) return;
      const opens = /[{([]\s*$/.test(m[2]);
      // What opens an object names its members, each of which has a line of its own.
      if (/^\{\s*$|^\(\)\s*=>\s*\{\s*$|^class\b|^function\b/.test(m[2])) return;
      add(m[1], { ...at, text: opens || /[,+(]\s*$/.test(line) ? statementAt(lines, i, f.path) : m[2] });
    });
  }
  for (const [path, text] of data) text.split(/\r?\n/).slice(0, 20000).forEach((raw, i) => {
    const m = raw.length < 2000 && raw.match(/^\s*["']?[\w.-]*?([A-Za-z_]\w*)["']?\s*[:=]\s*(\S.*)$/);
    if (m && !/^[{[]\s*$/.test(m[2])) add(m[1], { path, line: i + 1, text: /["'`]/.test(m[2]) ? m[2] : `"${m[2]}"` });
  });
  return out;
}

// The lines a line stands in: the heads of the blocks and chains around it, up to `top`.
function headsOf(lines, i, top = 0) {
  const depth = (l) => l.match(/^\s*/)[0].replace(/\t/g, '    ').length;
  const out = [];
  let at = depth(lines[i] || ''), chain = /^\s*\./.test(lines[i] || '');
  for (let k = i - 1; k >= top && i - k < 400 && at > 0; k--) {
    const l = lines[k];
    if (!l.trim() || commentLine(l.trim())) continue;
    // The links of the chain before this one.
    if (chain && depth(l) === at && /^\s*\./.test(l)) { out.push(l); continue; }
    if (depth(l) >= at) continue;
    chain = /^\s*\./.test(l);
    at = depth(l);
    out.push(l);
  }
  return out;
}

// A statement that goes on over several lines, from the line it starts on: up to the line
// that ends it, or to the next link of a chain that is an assertion of its own.
function statementAt(lines, i, path = '') {
  let text = lines[i].trim();
  const open = (t) => [...t.replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, '')].reduce((n, c) => n + (c === '(' || c === '[' || c === '{' ? 1 : c === ')' || c === ']' || c === '}' ? -1 : 0), 0);
  let depth = open(text);
  for (let k = i + 1; k < Math.min(i + 12, lines.length); k++) {
    const next = lines[k].trim();
    const goesOn = depth > 0 || /^\.(?:not\b|to[A-Z]\w*|to\.|resolves|rejects|is[A-Z]|contains|has[A-Z]|matches|startsWith|endsWith|doesNot)/.test(next);
    if (!goesOn || (depth <= 0 && isAssertion(next, path))) break;
    text += ` ${next}`; depth += open(next);
  }
  return text.slice(0, 2000);
}

return { CODE_FILE, SKIPPED_FOLDER, CODECEPT_FILE, assertionWordsOf, isAssertion, isAction, isStateWait, isRequestWait, isWait, onlyLooks, otherKind, testsInCode, parameterTypesOf, STEP_REGISTRATION, stepDefinitionsIn, notOwnAssertions, ROWS_MOST, sentencesOf, partsOf, RELATIVE_IMPORT, JS_ENDINGS, joinPath, codeceptIncludes, callsOf, definitionsOf, headsOf, statementAt };
})();

const { literalsOf, between, readLines, readLine, placeCode, differsFromSaid, trimsButExact, waitsShorter, assertionsOnLine, differsFrom, placeOf, otherPlace, otherChain, interceptsOf, requestsOf, otherRequest, readAction, DOING, doneBy, differsFromAction } = (() => {
// Does a step do what the line of code it stands for does, and as strictly? Read from the two
// texts and from what the names in the line stand for, by the checker on the person's own
// computer (check.mjs). It says something only when it is plain: an exact comparison that
// became a part of one, a text that became "is shown", another value or another element than
// the one in the code, the opposite of what the code says. What it cannot read it lets pass:
// it finds carelessness, it proves nothing.
// Pure; it imports only the file's own reading (format.js), as the checker has it too.

const norm = (s) => String(s).replace(/\\(['"`\\/])/g, '$1').replace(/\s+/g, ' ').trim().toLowerCase();
// The texts and numbers written in a piece of code: "Saved", 42, /saved/i. A text with
// variables in it gives its fixed parts, which are only parts of a value.
function literals(code) {
  const out = [];
  // A key is no value: errors["locked_out"], data.get('user').
  const plain = code.replace(/(?<=[\w)\]])\[\s*(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1\s*\]/g, '[]').replace(/\.(?:get|getString|get_string|t|getProperty)\(\s*(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1\s*\)/g, '.get()');
  const rest = plain.replace(/(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1/g, (_, q, t) => {
    const parts = q === '`' ? t.split(/\$\{[^}]*\}/) : /%[sd]|\{\w*\}/.test(t) ? t.split(/%[sd]|\{\w*\}/) : [t];
    for (const part of parts) if (norm(part)) out.push({ text: norm(part), part: parts.length > 1 });
    return ' "" ';
  }).replace(/\/((?:\\.|[^/\\\n])+)\/[dgimsuy]*(?=[\s,).;]|$)/g, (_, t) => { out.push({ text: norm(t), part: false, pattern: true }); return ' '; });
  for (const m of rest.matchAll(/(?<![\w.$])-?\d+(?:\.\d+)?(?![\w.])/g)) out.push({ text: m[0], part: false, number: true });
  return out;
}
const literalsOf = (code) => literals(code).map(l => l.text);
// Every text in quotation marks, whatever it is for.
const stringsOf = (code) => [...code.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map(m => m[2].replace(/\$\{[^}]*\}/g, ' '));
const namesIn = (code) => new Set([...code.replace(/(['"])(?:\\.|(?!\1)[^\\\n\r])*\1/g, ' ').matchAll(/[A-Za-z_$][\w$]*/g)].map(m => m[0]));
// Joined texts ("a" + name) are parts of a value too.
const joined = (code) => /(['"`])\s*\+|\+\s*(['"`])|%\s*\(|\.format\(|\bf["']|\$"/.test(code);

// What is between the parentheses that open at `from`.
function between(code, from) {
  let depth = 0, quoteChar = null;
  for (let i = from; i < code.length; i++) {
    const c = code[i];
    if (quoteChar) { if (c === '\\') i++; else if (c === quoteChar) quoteChar = null; continue; }
    if (c === '"' || c === "'" || c === '`') quoteChar = c;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return code.slice(from + 1, i);
  }
  return code.slice(from + 1);
}

// want: what kind of statement; value: the code of what it compares with. `whole`: what it
// looks at stands in there too (assert a == "x").
const SAYS = (want, value = '', not = false, more = {}) => ({ want, not, literals: literalsOf(value), value, ...more });
const EXPECT = [
  // (WebdriverIO's …Containing compare a part: read before the exact ones they begin like.)
  [/^toContainText|^toHaveTextContaining|^toContain$|^toInclude|^toContainEqual|^toHaveElementTextContaining|^toHaveValueContaining|^toHaveTitleContaining|^toHaveUrlContaining/, 'contains'], [/^toHaveText|^toHaveExactText|^toHaveElementText$/, 'exact'],
  [/^toBe$|^toEqual|^toStrictEqual|^toBeEquivalentTo/, 'equal'], [/^toMatch$|^toMatchText/, 'pattern'],
  [/^toBeAttached|^toExist|^toBePresent|^toBeInTheDocument/, 'there'], [/^toBeVisible|^toBeDisplayed|^toBeInViewport/, 'shown'], [/^toBeHidden/, 'hidden'],
  [/^toHaveCount|^toHaveLength|^toBeElementsArrayOfSize/, 'count'], [/^toHaveValue|^toHaveInputValue/, 'exact'], [/^toHaveURL|^toHaveUrl$/, 'exact'], [/^toHaveUrlContaining/, 'contains'], [/^toHaveTitle/, 'exact'],
  [/^toBeEnabled/, 'enabled'], [/^toBeDisabled/, 'disabled'], [/^toBeChecked|^toBeSelected/, 'ticked'],
  [/^toBeGreaterThan|^toBeLessThan|^toBeCloseTo/, 'number'], [/^toHaveAttribute|^toHaveAttr$|^toHaveProp|^toHaveClass|^toContainClass|^toHaveCSS|^toHaveId/, 'attribute'], [/^toBeEmpty$/, 'empty'],
];
const SHOULD = [
  [/^have\.text$|^have\.value$|^eq$|^equal$|^eql$|^equals$|^deep\.equal$|^have\.html$/, 'exact'], [/^contain(?:\.text)?$|^include(?:\.text)?$|^include$/, 'contains'], [/^match$/, 'pattern'],
  [/^exist$/, 'there'], [/^be\.visible$/, 'shown'], [/^not\.exist$|^not\.be\.visible$|^be\.hidden$/, 'hidden'], [/^have\.length$|^have\.lengthOf$/, 'count'],
  [/^be\.(?:enabled|not\.disabled)$|^not\.be\.disabled$/, 'enabled'], [/^be\.disabled$|^not\.be\.enabled$/, 'disabled'], [/^be\.checked$|^be\.selected$/, 'ticked'], [/^have\.(?:attr|class|css|prop|id|data)$/, 'attribute'], [/^be\.empty$/, 'empty'],
  [/^(?:be|have\.length(?:Of)?)\.(?:of\.)?(?:gt|gte|lt|lte|greaterThan|lessThan|above|below|at\.least|at\.most|least|most|greaterThanOrEqual|lessThanOrEqual)$/, 'number'],
];
const of = (list, name) => (list.find(([re]) => re.test(name)) || [])[1] || null;
// More than, at least, less than, at most: which of them the name of a comparison says, and what
// "not" makes of it.
const SIDES = [[/(?:GreaterThanOrEqual|\bgte|\bleast)$/i, 'atLeast'], [/(?:LessThanOrEqual|\blte|\bmost)$/i, 'atMost'], [/(?:GreaterThan|\bgt|\babove)$/i, 'moreThan'], [/(?:LessThan|\blt|\bbelow)$/i, 'lessThan']];
const OTHER_SIDE = { moreThan: 'atMost', atMost: 'moreThan', atLeast: 'lessThan', lessThan: 'atLeast' };
const sideOf = (name, not = false) => { const side = (SIDES.find(([re]) => re.test(name)) || [])[1] || null; return side && not ? OTHER_SIDE[side] : side; };
// (expect(2).toBeLessThan(count) says it the other way round: not read.)
const numberFirst = (line) => /\bexpect\(\s*-?\d+(?:\.\d+)?\s*\)/.test(line);
// A yes or a no the code asks of an element: expect(await el.isChecked()).toBe(false).
const ASKS = [[/(?:isVisible|is_visible|isDisplayed|is_displayed|isDisplayedInViewport)$/, 'shown'], [/(?:isHidden|is_hidden)$/, 'hidden'], [/(?:isChecked|is_checked|isSelected|is_selected)$/, 'ticked'], [/(?:isEnabled|is_enabled)$/, 'enabled'], [/(?:isDisabled|is_disabled)$/, 'disabled'], [/(?:isExisting|isPresent)$/, 'there']];
const OPPOSITE = { shown: 'hidden', hidden: 'shown', enabled: 'disabled', disabled: 'enabled' };
// What `expect(` looks at, when that is one question of an element and nothing else.
function askedOf(line) {
  const at = line.search(/\bexpect\s*\(/);
  if (at < 0) return null;
  const m = between(line, line.indexOf('(', at)).trim().match(/\.([A-Za-z_]+)\s*\(\s*\)$/);
  return m ? (ASKS.find(([re]) => re.test(m[1])) || [])[1] || null : null;
}
// Which style, class or attribute a statement is about (`of`, `name`), and the code of its value.
const quoted = (code) => { const m = String(code ?? '').trim().match(/^(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1$/); return m && !/\$\{/.test(m[2]) ? m[2] : null; };
function attributeSaid(kind, args) {
  const of = { css: 'style', class: 'class', attr: 'attribute', id: 'id', prop: 'property', data: 'data' }[kind] || 'attribute';
  const named = of !== 'class' && of !== 'id';
  return { of, name: named ? quoted(args[0]) : null, given: (named ? args[1] : args[0]) ?? '' };
}
function answered(kind, yes) {
  if (kind === 'ticked') return SAYS('ticked', '', !yes);
  if (kind === 'there') return yes ? SAYS('there') : SAYS('hidden', '', false, { gone: true });
  return SAYS(yes ? kind : OPPOSITE[kind]);
}

const ADDRESS = /\b(?:url|URL|Url|currentUrl|current_url|getCurrentUrl|pathname|href|location)\b|toHaveURL|toHaveUrl|to_have_url|cy\.(?:url|location)\(|getUrl\(|Location Should/;
const about = (line) => (/pathname/.test(line) ? { about: 'path' } : /toHaveURL|toHaveUrl|to_have_url|cy\.url\(|cy\.location\(|current_url\b|[cC]urrentUrl\b|\bgetUrl\(|page\.url\(|browser\.getUrl|driver\.(?:url|Url)\b|^Location Should|\.url\(\)/.test(line) ? { about: 'address' } : /toHaveTitle|to_have_title|cy\.title\(|driver\.(?:title|Title)\b|getTitle\(|page\.title\(|^Title Should/.test(line) ? { about: 'title' } : {});

/** Everything a statement says: [{ want, not, literals, value, about? }]. Empty when it cannot be read from the line alone. */
function readLines(code) {
  const line = String(code).trim();
  // Cypress: .should("have.text", "x").and("be.visible"): each link of the chain says something.
  const links = [...line.matchAll(/\.(?:should|and)\(\s*(['"])([^'"]+)\1\s*(,?)/g)];
  if (links.length) {
    const out = [];
    for (const m of links) {
      const not = /^not\./.test(m[2]), name = m[2];
      const want = of(SHOULD, name) || (not ? of(SHOULD, name.slice(4)) : null);
      if (!want) continue;
      const args = between(line, m.index + m[0].indexOf('('));
      const rest = args.slice(args.indexOf(m[2]) + m[2].length + 1);
      // .should("have.length.greaterThan", 2): which side of the number.
      if (want === 'number') { out.push(SAYS('number', rest, false, { ...about(line), op: sideOf(name, not) })); continue; }
      // .should("have.css", "color", "rgb(0, 0, 0)"): which one, and its value.
      if (want === 'attribute') { const a = attributeSaid(name.replace(/^not\./, '').slice(5), argsOf(rest.replace(/^\s*,/, ''))); out.push(SAYS('attribute', a.given, not, { ...about(line), of: a.of, name: a.name })); continue; }
      // .should("have.attr", "href", "/cart"): the value is the last one.
      out.push(SAYS(want, rest, not && want !== 'hidden' && want !== 'enabled' && want !== 'disabled', { ...about(line), ...(name === 'not.exist' ? { gone: true } : {}) }));
    }
    return out;
  }
  // Python: assert "a" in x and "b" in y: each part by itself.
  if (/^assert\s/.test(line) && /\sand\s/.test(line) && !/\sor\s/.test(line)) return line.replace(/^assert\s+/, '').split(/\sand\s(?=(?:[^'"]*(['"])[^'"]*\1)*[^'"]*$)/).filter(x => x && x.length > 1).map(x => `assert ${x.trim().replace(/^\((.*)\)$/, '$1')}`).flatMap((x) => { const one = readOne(x); return one ? [{ ...about(x), ...one }] : []; });
  const one = readOne(line);
  return one ? [{ ...about(line), ...one }] : [];
}
/** The first thing it says, or null. */
const readLine = (code) => readLines(code)[0] || null;

function readOne(line) {
  let m;
  // A wait that says something of the page: EC.url_contains("x"), urlToBe("x"), page.waitForURL("x").
  if ((m = line.match(/\b(url_contains|urlContains|UrlContains|url_to_be|urlToBe|UrlToBe|url_matches|urlMatches|UrlMatches|title_is|titleIs|TitleIs|title_contains|titleContains|TitleContains|waitForURL|wait_for_url|waitForUrl)\s*\(/))) {
    const name = m[1].toLowerCase().replace(/_/g, ''), value = between(line, m.index + m[0].length - 1);
    const pattern = /^\s*(?:\/(?!\/)|new RegExp|re\.compile|Pattern\.)/.test(value) || /\*/.test(stringsOf(value)[0] || '');
    return SAYS(/matches/.test(name) || pattern ? 'pattern' : /contains/.test(name) ? 'contains' : 'exact', value, false, { about: /title/.test(name) ? 'title' : 'address', wait: true });
  }
  if ((m = line.match(/\b(text_to_be_present_in_element(?:_value)?|textToBePresentInElement(?:Located|Value)?|TextToBePresentInElement(?:Located|Value)?|textToBe)\s*\(/))) {
    const value = between(line, m.index + m[0].length - 1).replace(/\(\s*By\.\w+\s*,\s*(['"])(?:\\.|(?!\1)[^\\\n\r])*\1\s*\)|By\.\w+\(\s*(['"])(?:\\.|(?!\2)[^\\\n\r])*\2\s*\)/g, '');
    return SAYS(m[1] === 'textToBe' ? 'exact' : 'contains', value, false, { wait: true });
  }
  if (/\binvisibility_of\w*\s*\(|\binvisibilityOf\w*\s*\(|\bInvisibilityOf\w*\s*\(|state:\s*['"](?:hidden|detached)|state\s*=\s*['"](?:hidden|detached)|\breverse:\s*true/.test(line)) return SAYS('hidden', '', false, { wait: true });
  // Chai: expect(n).to.be.above(2), expect(list).to.have.length.of.at.least(3): which side of the number.
  if ((m = line.match(/\.(not\.)?to\.(not\.)?(?:be\.|have\.)?(?:length(?:Of)?\.)?(?:of\.)?(?:at\.)?(above|below|greaterThan|lessThan|least|most|gt|gte|lt|lte|greaterThanOrEqual|lessThanOrEqual)\s*\(/))) return numberFirst(line) ? null : SAYS('number', between(line, m.index + m[0].length - 1), false, { op: sideOf(m[3], !!(m[1] || m[2])) });
  // Chai: expect(await el.isDisplayed()).to.be.false, expect(text).to.be.empty
  if ((m = line.match(/\.(not\.)?to\.(not\.)?(?:be\.)?(?:(true|false|empty)\b(?!\s*\()|(?:equal|eq|equals)\(\s*(true|false)\s*\))/))) {
    const no = !!(m[1] || m[2]);
    if (m[3] === 'empty') return SAYS('empty', '', no, { lax: true });
    const kind = askedOf(line);
    if (kind) return answered(kind, ((m[3] || m[4]) === 'true') !== no);
  }
  // Chai: expect(x).to.equal("x"), expect(x).to.include("x")
  if ((m = line.match(/\.(not\.)?to\.(not\.)?(?:be\.|have\.|deep\.)?(equal|eq|eql|equals|include|includes|contain|contains|match|text|value|lengthOf|length|visible|exist|true|false|empty|above|below|greaterThan|lessThan|within|closeTo)\b(\()?/))) {
    const want = { equal: 'equal', eq: 'equal', eql: 'equal', equals: 'equal', text: 'exact', value: 'exact', include: 'contains', includes: 'contains', contain: 'contains', contains: 'contains', match: 'pattern', lengthOf: 'count', length: 'count', visible: 'shown', exist: 'there', above: 'number', below: 'number', greaterThan: 'number', lessThan: 'number' }[m[3]];
    if (!want) return null;
    return SAYS(want, m[4] ? between(line, m.index + m[0].length - 1) : '', !!(m[1] || m[2]));
  }
  // Playwright, Jest, WebdriverIO: expect(x).not.toHaveText("x")
  if ((m = [...line.matchAll(/\.(not\.|not_)?(to[A-Z]\w*|to_[a-z_]+)\s*\(/g)].pop())) {
    const name = m[2].replace(/_([a-z])/g, (_, c) => c.toUpperCase()).replace(/Url$/, 'URL');
    const value = between(line, m.index + m[0].length - 1), not = !!m[1] || /^to_?not/i.test(m[2]);
    // expect(await el.isVisible()).toBe(false), .toBeFalsy(): the answer to a question of the element.
    const yes = /^toBeTruthy$/.test(name) ? true : /^toBeFalsy$/.test(name) ? false : /^(?:toBe|toEqual|toStrictEqual)$/.test(name) && /^\s*(?:true|false|True|False)\s*$/.test(value) ? /^\s*[tT]rue/.test(value) : null;
    const kind = yes == null ? null : askedOf(line);
    if (kind) return answered(kind, yes !== not);
    const want = of(EXPECT, name.replace(/^toNot/, 'to'));
    if (!want) return null;
    // toHaveText(/x/) is a pattern, toHaveText(["a", "b"]) the texts of a list.
    const pattern = /^\s*(?:\/|new RegExp|re\.compile)/.test(value);
    // "Not attached" is not in the page at all; "not in the viewport" may well be shown, further down.
    if (/InViewport/.test(name) && not) return SAYS('outOfView');
    if ((want === 'shown' || want === 'there') && not) return SAYS('hidden', '', false, want === 'there' ? { gone: true } : {});
    if (want === 'hidden' && not) return SAYS('shown');
    // Not disabled is enabled, not enabled is disabled.
    if ((want === 'enabled' || want === 'disabled') && not) return SAYS(OPPOSITE[want]);
    // toBeGreaterThan(2): which side of the number (toBeCloseTo is not read).
    if (want === 'number') return numberFirst(line) ? null : SAYS('number', value, false, { op: sideOf(name, not) });
    if (want === 'empty') return SAYS('empty', '', not);
    // toHaveCSS("color", "rgb(0, 0, 0)"), toHaveAttribute("href", "/cart"), toHaveClass("on"): which one, and its value.
    if (want === 'attribute') {
      const a = attributeSaid(/CSS|Style/.test(name) ? 'css' : /Class/.test(name) ? 'class' : /Id$/.test(name) ? 'id' : /Prop/.test(name) ? 'prop' : 'attr', argsOf(value));
      // (Playwright's toHaveClass("on") is the whole class attribute; toContainClass and WebdriverIO's …Containing are a part.)
      return SAYS('attribute', a.given, not, { of: a.of, name: a.name, ...(/Containing$|^toContainClass/.test(name) ? { part: true } : {}), ...(/^toHaveClass$/.test(name) ? { all: true } : {}) });
    }
    return SAYS(pattern ? 'pattern' : want, value, not);
  }
  // Java, C#, Python's unittest: assertEquals(a, "x"), Assert.AreEqual("x", a), assertTrue(a.contains("x"))
  if ((m = line.match(/\b(?:assert|Assert\.|softAssert\.|softly\.|self\.assert|assert\.)_?(?:that\w*)?(AreEqual|AreNotEqual|Equals?|NotEquals?|Equal|NotEqual|strictEqual|equal|deepEqual|True|False|IsTrue|IsFalse|isTrue|isFalse|ok|In|NotIn|Contains|contains|DoesNotContain|include|match|Regex|StringContains)\s*\(/))) {
    const name = m[1].toLowerCase(), value = between(line, m.index + m[0].length - 1);
    // A text of three or more may be what is said when it fails.
    const loose = { any: true, whole: true };
    if (/^(?:areequal|equals?|equal|strictequal|deepequal)$/.test(name)) return SAYS('equal', value, false, loose);
    if (/^(?:arenotequal|notequals?|notequal)$/.test(name)) return SAYS('equal', value, true, loose);
    if (/^(?:in|contains|stringcontains|include)$/.test(name)) return SAYS('contains', value, false, loose);
    if (/^(?:notin|doesnotcontain)$/.test(name)) return SAYS('contains', value, true, loose);
    if (/^(?:match|regex)$/.test(name)) return SAYS('pattern', value, false, loose);
    const yes = /^(?:true|istrue|ok)$/.test(name);
    if (/\.(?:contains|includes|include|Contains)\(/.test(value)) return SAYS('contains', value, !yes, loose);
    if (/\.(?:equals|Equals|equalsIgnoreCase)\(|===?/.test(value)) return SAYS('equal', value, !yes, loose);
    if (/\.(?:matches|match)\(/.test(value)) return SAYS('pattern', value, !yes, loose);
    if (/(?:isDisplayed|is_displayed|isVisible|is_visible|Displayed|exists)\b/.test(value)) return SAYS(yes !== /^\s*!/.test(value) ? 'shown' : 'hidden');
    if (/(?:isEnabled|is_enabled)\b/.test(value)) return SAYS(yes !== /^\s*!/.test(value) ? 'enabled' : 'disabled');
    if (/(?:isSelected|is_selected|isChecked|is_checked)\b/.test(value)) return SAYS('ticked', '', yes === /^\s*!/.test(value));
    return null;
  }
  // AssertJ, FluentAssertions, NUnit: assertThat(a).isEqualTo("x"), Assert.That(a, Is.EqualTo("x"))
  if ((m = line.match(/\.?\b(isEqualTo|isNotEqualTo|EqualTo|contains|doesNotContain|Contain|Be|isEqualToIgnoringCase|matches|startsWith|endsWith)\s*\(/)) && /assertThat|Assert\.That|\.Should\(\)|should/.test(line)) {
    const name = m[1], value = between(line, m.index + m[0].length - 1);
    if (/^(?:isEqualTo|EqualTo|Be|isEqualToIgnoringCase)$/.test(name)) return SAYS('equal', value, /Is\.Not\./.test(line), { any: true });
    if (name === 'isNotEqualTo') return SAYS('equal', value, true, { any: true });
    if (/^(?:contains|Contain)$/.test(name)) return SAYS('contains', value, /Does\.Not\./.test(line), { any: true });
    if (name === 'doesNotContain') return SAYS('contains', value, true, { any: true });
    return SAYS(name === 'matches' ? 'pattern' : 'contains', value, false, { any: true });
  }
  // Python: assert a == "x", assert "x" in a, assert not a.is_displayed()
  if ((m = line.match(/^assert\s+(.+)$/))) {
    const value = m[1].replace(/,\s*f?(['"])(?:\\.|(?!\1)[^\\\n\r])*\1\s*$/, '');
    const whole = { whole: true };
    if (/\bnot in\b/.test(value) || /^not\s.*\sin\s/.test(value)) return SAYS('contains', value, true, whole);
    if (/(?:^|\s)in\s/.test(value)) return SAYS('contains', value, false, whole);
    if (/!=/.test(value)) return SAYS('equal', value, true, whole);
    if (/==/.test(value)) return SAYS('equal', value, false, whole);
    if (/(?:is_displayed|is_visible)\(/.test(value)) return SAYS(/^not\b/.test(value) ? 'hidden' : 'shown');
    if (/(?:is_selected|is_checked)\(\s*\)\s*$/.test(value)) return SAYS('ticked', '', /^not\b/.test(value));
    if (/is_enabled\(\s*\)\s*$/.test(value)) return SAYS(/^not\b/.test(value) ? 'disabled' : 'enabled');
    return null;
  }
  // Robot Framework
  if ((m = line.match(/^(?:\$\{\w+\}\s*=?\s+)?(Element Should Contain|Element Text Should Be|Page Should Contain Element|Page Should Not Contain Element|Page Should Contain|Page Should Not Contain|Element Should Be Visible|Element Should Not Be Visible|Location Should Be|Location Should Contain|Title Should Be|Should Be Equal(?: As \w+)?|Should Contain|Should Not Contain|Textfield Value Should Be)\s{2,}(.*)$/i))) {
    const name = m[1].toLowerCase(), value = m[2].split(/\s{2,}|\t/).filter(Boolean).pop() || '';
    const want = /not be visible|not contain element/.test(name) ? 'hidden' : /be visible|contain element/.test(name) ? 'shown' : /contain/.test(name) ? 'contains' : 'equal';
    return { want, not: /not contain$/.test(name), literals: /shown|hidden/.test(want) || /^\$\{/.test(value) ? [] : [norm(value)], value: '' };
  }
  // cy.contains("Saved") and nothing done with it: it is there.
  if (/^(?:return\s+)?cy\.(?:contains|find(?:All)?By\w+)\s*\(|^(?:return\s+)?cy\..*\)\s*\.contains\s*\(/.test(line) && !/\.(?:click|type|check|select|trigger|should|and|then|invoke|within|each|as)\s*\(/.test(line)) {
    // The text it looks for: the last thing in its last call, when it is written there.
    const at = line.search(/\.(?:contains|find(?:All)?By\w+)\s*\((?![^]*\.(?:contains|find(?:All)?By\w+)\s*\()/), args = between(line, line.indexOf('(', at));
    const text = args.trim().match(/(?:^|,\s*)(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"|`((?:\\.|[^`\\$])*)`)$/);
    return SAYS('there', '', false, { wait: true, looksFor: text ? norm((text[1] ?? text[2] ?? text[3]).replace(/\\(.)/g, '$1')) : '' });
  }
  return null;
}

// ── What a step says ─────────────────────────────────────────────────────────

const VARIABLE = /\$\{([\w.]+)\}|\{\{\s*([A-Za-z_]\w*)\s*\}\}/;
/**
 * What a text of the file can come out as: { texts, open, chance }. `open`: something in it is
 * only known when the test runs; `chance`: all of that is a value the run makes up ({{UNIQUE_TEXT}},
 * {{RANDOM_NUMBER_1_TO_28}}), which is never what the code itself names. values(name): the texts a
 * name is given anywhere in the file.
 */
const chanceOf = (list) => list.some(x => x.open) && list.every(x => !x.open || x.chance);
function comesOutAs(text, values, depth = 0) {
  const t = String(text), m = t.match(VARIABLE);
  if (!m) return { texts: [norm(t)], open: false, chance: false };
  const known = depth > 4 ? null : values(m[1] ?? m[2], m[1] == null);
  // The site's address is everywhere the same: what is compared is what comes after it.
  if (m[2] && /^BASE_URL$|_URL$/.test(m[2])) {
    // (With the path the site's address has, when it has one.)
    const own = values(m[2], true); let under = '';
    try { under = own && own.length === 1 ? new URL(String(own[0])).pathname.replace(/\/+$/, '') : ''; } catch { under = ''; }
    const rest = t.slice(m.index + m[0].length);
    const plain = comesOutAs(t.replace(m[0], 'https://site'), values, depth + 1);
    if (!under || rest.startsWith(under)) return plain;
    const whole = comesOutAs(t.replace(m[0], () => `https://site${under}`), values, depth + 1);
    return { texts: [...plain.texts, ...whole.texts], open: plain.open || whole.open, chance: chanceOf([plain, whole]) };
  }
  if (!known || !known.length) {
    const rest = t.split(m[0]).map(x => x.trim()).filter(Boolean).map(r => comesOutAs(r, values, depth + 1));
    return { texts: rest.flatMap(r => r.texts), open: true, chance: m[2] != null && runMakesUp(m[2]) && rest.every(r => !r.open || r.chance) };
  }
  const out = { texts: [], open: false }, each = [];
  for (const v of known.slice(0, 60)) { const one = comesOutAs(t.replace(m[0], () => v), values, depth + 1); each.push(one); out.texts.push(...one.texts); out.open = out.open || one.open; if (out.texts.length > 400) break; }
  return { ...out, chance: chanceOf(each) };
}
const textsIn = (v) => (v == null ? [] : typeof v === 'object' ? Object.values(v).flatMap(textsIn) : [v]);
const EXPECTED = ['is', 'isNot', 'contains', 'notContains', 'matches', 'equalsNumber', 'moreThan', 'atLeast', 'lessThan', 'atMost', 'text', 'exactly', 'every', 'some', 'none', 'count', 'status', 'answer', 'sent', 'address', 'name', 'present', 'waitForAddress', 'says', 'rows', 'cells'];
const PLACES = ['on', 'items', 'of', 'click', 'doubleClick', 'rightClick', 'hover', 'into', 'from', 'tick', 'untick', 'drag', 'to', 'in', 'ifShown', 'ifNotShown', 'whileShown'];
const LOOSE = ['contains', 'notContains', 'matches', 'atLeast', 'atMost', 'moreThan', 'lessThan'];
const STANDS_FOR_SHOWN = new Set(['inView', 'shown', 'textOnPage', 'ticked', 'focused']);
const ABSENT = (s) => s.check === 'notShown' || s.check === 'textNotOnPage' || s.check === 'noRequest' || (s.check === 'count' && (s.is === 0 || s.atMost === 0)) || (s.check === 'text' && (s.notContains != null || s.empty === true)) || (s.check === 'attribute' && s.present === false) || s.check === 'notTicked' || s.check === 'notFocused';
const NOTHING = { values: () => null, names: () => null, member: () => null };
const path = (t) => t.replace(/^https?:\/\/[^/?#]*/, '').replace(/^\/+|\/+$/g, '');
const BARE = new Set(['true', 'false', 'null', 'undefined', 'none']);
// (What stands between these quotation marks stays on the person's computer: it holds none itself.)
const said1 = (t, n = 60) => `“${String(t).replace(/[“”]/g, '"').slice(0, n)}”`;
const short = (list) => list.slice(0, 2).map(t => said1(t, 40)).join(' and ');

// A text in a call that finds an element is where it looks, and nothing it compares with.
const FINDS = /(?:By\.\w+\s*[,(]\s*|\bfind_?[eE]lements?\([^)'"`]*|\blocator\(\s*|querySelector\w*\(\s*|[gG]etBy\w+\(\s*|get_by_\w+\([^)'"`]*|\$\$?\(\s*|\.find\(\s*|[xX]path\(\s*|\bcy\.get\(\s*|[gG]et(?:Dom)?Attribute\(\s*|get_attribute\(\s*)$/;
const textsOf = (code, put) => code.replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, (m, q, at) => put(m, FINDS.test(code.slice(Math.max(0, at - 80), at)), at));
const withoutPlaces = (code) => textsOf(code, (m, place) => (place ? ' ' : m));
/** A statement without what it compares with: what is left says which element it is about. */
function placeCode(text) {
  return readLines(text).reduce((t, s) => (!s.value ? t : s.whole ? t.replace(s.value, () => textsOf(s.value, (m, place) => (place ? m : ' '))) : t.replace(s.value, ' ')), text);
}
// The texts a line compares with: written in it, or given to the name that stands in it.
function valuesOf(said, env) {
  const own = literals(said.whole ? withoutPlaces(said.value) : said.value || '').filter(l => l.text.length > 0 && !BARE.has(l.text));
  if (!said.value) return said.literals.filter(l => l.length > 0).map(text => ({ text, part: false }));
  if (own.length) { const parts = joined(said.value); return own.map(l => ({ ...l, part: l.part || parts })); }
  // messages["locked"], messages.locked: what that entry is given.
  const key = said.value.match(/\w\s*\[\s*(['"])([\w-]+)\1\s*\]/);
  if (key) { const one = new Set((env.member(key[2]) || []).map(d => d.text.trim().replace(/[;,]$/, '')).filter(t => /^(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1$/.test(t) && !/\$\{/.test(t))); return one.size === 1 ? literals([...one][0]) : []; }
  const name = said.value.trim().replace(/^[,\s]+/, '').match(/^(?:[\w$]+\.)*([A-Za-z_$][\w$]*)\)?\s*(?:,.*)?$/);
  const given = name ? env.names(name[1]) : null;
  const plain = (given || []).map(d => d.text.trim().replace(/[;,]$/, '')).filter(t => /^(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1$/.test(t) && !/\$\{/.test(t));
  // Given in several places: any of them.
  return given && plain.length && plain.length === given.length && new Set(plain).size === 1 ? literals(plain[0]) : [];
}

// More than 2 is at least 3 of what is counted: the first whole number a side lets in, or the last.
const SIDE_WORDS = { moreThan: 'more than', atLeast: 'at least', lessThan: 'less than', atMost: 'at most' };
const edge = (side, n) => (side === 'moreThan' ? Math.floor(n) + 1 : side === 'atLeast' ? Math.ceil(n) : side === 'lessThan' ? Math.ceil(n) - 1 : Math.floor(n));
function otherSide(said, step) {
  const holder = step.check === 'list' && step.count && typeof step.count === 'object' ? step.count : step;
  const own = Object.keys(SIDE_WORDS).filter(k => holder[k] != null);
  if (own.length !== 1) return null;
  const [k] = own, written = String(said.value).match(/^[\s,]*(-?\d+(?:\.\d+)?)\s*$/), n = written ? Number(written[1]) : null;
  const m = typeof holder[k] === 'number' || /^\s*-?\d+(?:\.\d+)?\s*$/.test(String(holder[k])) ? Number(holder[k]) : null;
  const up = (side) => side === 'moreThan' || side === 'atLeast';
  if (up(said.op) !== up(k)) return `the code says ${SIDE_WORDS[said.op]}${n == null ? ' a number' : ` ${n}`}, the check ${SIDE_WORDS[k]}${m == null ? ' one' : ` ${m}`}`;
  if (n == null || m == null) return null;
  const same = Number.isInteger(n) && Number.isInteger(m) ? edge(said.op, n) === edge(k, m) : said.op === k && n === m;
  return same ? null : `the code says ${SIDE_WORDS[said.op]} ${n}, the check ${SIDE_WORDS[k]} ${m}`;
}
// A style, a class, an attribute: is it the one the code names, with its value, compared as strictly?
const squeezed = (t) => norm(t).replace(/[\s"']/g, '');
function otherAttribute(said, step, env) {
  const c = step.check, values = valuesOf(said, env);
  const one = values.length === 1 && !values[0].part && !values[0].pattern ? values[0].text : null;
  const fixed = (t) => t != null && !VARIABLE.test(String(t));
  if (said.of === 'style' && c === 'style') {
    if (said.name && fixed(step.name) && squeezed(said.name).replace(/-/g, '') !== squeezed(step.name).replace(/-/g, '')) return `the code looks at the style ${said1(said.name)}, the check at ${said1(step.name)}`;
    const given = step.is ?? step.isNot;
    if (one == null || given == null) return null;
    const mine = comesOutAs(given, env.values);
    return mine.open || mine.texts.some(t => squeezed(t) === squeezed(one)) ? null : `the code names ${said1(one)}, the check ${said1(given)}`;
  }
  if (said.of === 'class' && c === 'class') {
    if (!fixed(step.name) || !values.length) return null;
    const name = norm(step.name), names = values.filter(v => !v.pattern).flatMap(v => v.text.split(' ')), patterns = values.filter(v => v.pattern);
    if (!names.includes(name) && !patterns.some((v) => { const w = words(v.text); return !w.length || w.some(x => name.includes(x)); })) return `the code names ${short(values.map(v => v.text))}, the check the class ${said1(step.name)}`;
    // Playwright's toHaveClass("on") is the whole class attribute: "on big" fails there.
    return said.all && one != null && !said.not && step.present !== false && /playwright/i.test(env.framework || '') ? 'the code compares the whole class attribute, the check only says that it has this class: write "check": "attribute" with "name": "class" and "is"' : null;
  }
  if (said.of === 'attribute' && c === 'attribute') {
    if (said.name && fixed(step.name) && norm(said.name) !== norm(step.name)) return `the code looks at the attribute ${said1(said.name)}, the check at ${said1(step.name)}`;
    const loose = ['contains', 'matches'].find(k => step[k] != null && !(k === 'matches' && /^\^.*\$$/.test(String(step.matches))));
    return loose && one != null && !said.part && !said.not ? `the code compares exactly, the check with "${loose}"` : null;
  }
  return null;
}
// A pattern of the code and one plain text of the check: the pattern has to fit that text.
function unfit(code, is) {
  const m = String(code ?? '').match(/^\s*\/((?:\\.|[^/\\\n])+)\/([dgimsuy]*)\s*(?:,|$)/);
  if (!m || !['string', 'number'].includes(typeof is) || VARIABLE.test(String(is))) return null;
  let re = null;
  try { re = new RegExp(m[1], m[2].replace(/[gy]/g, '')); } catch { return null; }
  return re.test(String(is)) ? null : `the code compares with the pattern /${m[1].slice(0, 60)}/, which the check's ${said1(is)} does not fit: write "matches"`;
}

/**
 * How a check differs from one thing its line says, in words, or null.
 * `step` is the step as the file writes it; env: { values(name), names(name) }.
 */
function differsFromSaid(said, step, env = NOTHING) {
  const { want, not } = said;
  const c = step.check, WAITS = step.waitForAddress != null;
  if (c == null && !WAITS) return null;
  // Either this or that: one of them says it.
  if (c === 'anyOf') { const all = (Array.isArray(step.checks) ? step.checks : []).map(one => differsFromSaid(said, one, env)); return all.length && all.every(Boolean) ? all[0] : null; }
  const all = EXPECTED.filter(k => step[k] != null).flatMap(k => textsIn(step[k])).map(t => comesOutAs(t, env.values));
  // (`chance`: what is only known when the test runs is a value the run makes up.)
  const expected = all.flatMap(e => e.texts), open = all.some(e => e.open), chance = chanceOf(all);
  const places = PLACES.filter(k => step[k] != null && typeof step[k] === 'object').flatMap(k => textsIn(step[k])).flatMap(t => comesOutAs(t, env.values).texts);
  // Where the page is, what its title is.
  if (said.about === 'address' || said.about === 'path') {
    if (c !== 'address' && !WAITS && c !== 'request' && c !== 'attribute') return `the code looks at the page's address, the check at something else`;
    if (said.about === 'path' && c === 'address' && step.part !== 'path' && step.matches == null && (want === 'exact' || want === 'equal' || want === 'contains') && !not) return 'the code compares the path alone: add "part": "path"';
  } else if (said.about === 'title' && c !== 'title') return 'the code looks at the page\'s title, the check at something else';
  // Is it there, or is it not?
  if (want === 'hidden') {
    if (!ABSENT(step)) return 'the code says that it is not there, the check says that it is';
    // Not in the page at all (not.exist, not.toBeAttached): what is hidden and still there fails in the code.
    return said.gone && c === 'notShown' ? 'the code says that it is not in the page at all, the check only that it is not shown, which something hidden passes: write "check": "count" with "is": 0' : null;
  }
  // Not in the viewport: it may be shown further down, or not be there.
  if (want === 'outOfView') return c === 'notInView' || ABSENT(step) ? null : 'the code says that it is not in view, the check says that it is';
  if (want === 'shown' || want === 'there') {
    if (ABSENT(step)) return 'the code says that it is there, the check says that it is not';
    // What it looks for is named, by the check or by how the check finds its element.
    if (said.looksFor && !open && ![...expected, ...places].some(t => t.includes(said.looksFor)) && !PLACES.some(k => step[k] != null && textsIn(step[k]).some(t => comesOutAs(t, env.values).open))) return `the code looks for ${said1(said.looksFor)}, the check does not`;
    if (c === 'accessible' || c === 'looksSame') return `the code says that it is ${want}, the check is "${c}"`;
    // A list and a count take what is hidden along; a text is compared whether it is shown or not.
    if (want === 'shown' && (c === 'list' || (c === 'count' && !/"visible":true/.test(JSON.stringify(step.on || {}))))) return `the code says that it is shown, a ${c} takes hidden ones along (each of them is shown: { "check": "shown", "on": …, "each": true })`;
    if (want === 'shown' && c !== 'count' && !STANDS_FOR_SHOWN.has(c)) return `the code says that it is shown, the check is "${c || 'waitForAddress'}" (write a check "shown" as well)`;
    return null;
  }
  if (want === 'enabled' || want === 'disabled') return c === want || (c === 'attribute' && /disabled/.test(String(step.name))) ? null : `the code says ${want}, the check is "${c}"`;
  if (want === 'ticked') {
    if (c === 'attribute' || c === 'value' || c === 'property') return null;
    if (not) return c === 'notTicked' ? null : `the code says that it is not ticked, the check is "${c}"`;
    return c === 'ticked' ? null : `the code says ticked, the check is "${c}"`;
  }
  if (want === 'empty') {
    const empty = step.empty === true || (step.is != null && String(step.is).trim() === '') || (c === 'count' && (step.is === 0 || step.atMost === 0));
    if (not) return empty ? 'the code says that it is not empty, the check says that it is' : null;
    // (Chai's "empty" is said of any value: only a check that says "it is there" is plainly another thing.)
    if (said.lax) return STANDS_FOR_SHOWN.has(c) || c === 'enabled' ? 'the code says that it is empty, the check does not' : null;
    return empty || ['list', 'property', 'attribute'].includes(c) || /:empty/.test(JSON.stringify(step.on ?? '')) ? null : 'the code says that it is empty, the check does not';
  }
  // The opposite of what the code says.
  const negative = step.isNot != null || step.notContains != null || ABSENT(step) || step.present === false || step.empty === false;
  if (not && !negative && ['text', 'value', 'attribute', 'class', 'address', 'title', 'textOnPage', 'count'].includes(c) && (step.is != null || step.contains != null || c === 'textOnPage')) return 'the code says "not", the check does not';
  if (!not && (step.isNot != null || step.notContains != null || c === 'textNotOnPage') && !said.literals.includes('false') && !(want === 'equal' && /!==?/.test(said.value || ''))) return 'the check says "not", the code does not';
  // A list says "not" with `none`, or with what every or some item is not.
  const rules = c === 'list' ? ['every', 'some', 'none'].filter(k => step[k] != null && typeof step[k] === 'object') : [];
  if (rules.length) {
    // "empty": false of an item answers a code's "not", and is said as well by a length above 0 (as of a text above).
    const saysNot = (k, empty = true) => (k === 'none') !== (step[k].isNot != null || step[k].notContains != null || ((empty || k === 'none') && step[k].empty === false));
    if (not && !rules.some(k => saysNot(k))) return 'the code says "not", the check does not';
    if (!not && rules.some(k => saysNot(k, false)) && !said.literals.includes('false') && !(want === 'equal' && /!==?/.test(said.value || ''))) return 'the check says "not", the code does not';
  }
  const values = valuesOf(said, env), texts = values.map(v => v.text);
  // A comparison that has become "it is there". A locator that names the text compares it.
  if (['shown', 'enabled', 'disabled', 'focused', 'accessible', 'looksSame'].includes(c) && ['exact', 'equal', 'contains', 'pattern', 'count', 'number'].includes(want) && texts.length) {
    if (places.some(p => texts.some(t => p.includes(t)))) return want === 'contains' || want === 'pattern' || (step.on && step.on.exact === true) ? null : c === 'shown' ? 'the code compares the whole text, the check finds a part of it' : null;
    return `the code compares it with a value, the check only says ${c === 'shown' ? 'that it is shown' : c}`;
  }
  // A text is compared, with one that is only known when the code runs.
  if (['shown', 'enabled', 'disabled', 'focused'].includes(c) && ['exact', 'contains', 'pattern'].includes(want) && !texts.length && said.value && /[A-Za-z_]/.test(said.value) && !not && !(step.on && JSON.stringify(step.on).includes('"hasText"')) && !places.some(p => VARIABLE.test(p)) && !/"(?:text|name|hasText)"/.test(JSON.stringify(step.on || {}))) return `the code compares a text, the check only says ${c === 'shown' ? 'that it is shown' : c}`;
  // An empty text is a value.
  if ((want === 'exact' || want === 'equal') && !not && /^[\s,]*(['"`])\1\s*$/.test(said.value || '') && c !== 'list' && step.empty !== true && !(step.is != null && (String(step.is).trim() === '' || comesOutAs(step.is, env.values).open))) return 'the code says that it is empty, the check does not';
  // Exact that has become a part, a pattern, a "more than"; a part that has become the whole.
  if ((want === 'exact' || (want === 'equal' && texts.length > 0)) && !not) {
    const loose = LOOSE.find(k => step[k] != null && !(c === 'count' && (k === 'atLeast' || k === 'atMost') && step.atLeast === step.atMost));
    if (loose && c !== 'list' && c !== 'request' && !(loose === 'matches' && /^\^.*\$$/.test(String(step.matches))) && !(values.length && values.every(v => v.part))) return `the code compares exactly, the check with "${loose}"`;
    if (c === 'textOnPage') return 'the code compares the text of an element, the check looks for it anywhere on the page';
  }
  if (want === 'contains' && !not && step.is != null && ['text', 'value', 'title', 'address', 'attribute'].includes(c) && !(c === 'address' && step.part === 'path') && texts.length) return 'the code looks for a part of it, the check compares the whole with "is"';
  // (Not that many is "isNot".)
  if (want === 'count' && c === 'count' && step.is == null && !(not && step.isNot != null)) return 'the code says how many, the check says at least or at most';
  // More than, at least, less than, at most: the same side of the same number.
  if (want === 'number') return said.op ? otherSide(said, step) : null;
  // A style, a class, an attribute: the same one, compared as strictly.
  if (want === 'attribute' && said.of) { const how = otherAttribute(said, step, env); if (how || c === 'style' || c === 'class') return how; }
  // A pattern that has become one plain text, which the pattern itself does not fit.
  if (!not && step.is != null && ['text', 'value', 'title', 'address', 'attribute'].includes(c)) { const how = unfit(said.value, step.is); if (how) return how; }
  // Another value than the code's.
  const compared = WAITS || ['text', 'value', 'attribute', 'address', 'title', 'textOnPage', 'textNotOnPage', 'count', 'list', 'request'].includes(c);
  if (!texts.length || !compared || step.empty != null || want === 'number' || (c === 'request' && !expected.length)) return null;
  const address = c === 'address' || WAITS;
  const named = (v) => {
    if (want === 'pattern' || v.pattern) { const w = words(v.text); return !w.length || w.some(x => [...expected, ...places].some(e => e.includes(x))); }
    const l = address ? path(v.text) : v.text;
    return [...expected, ...(c === 'shown' || c === 'list' || c === 'textOnPage' ? places : [])].some((e0) => {
      const e = address ? path(e0) : e0;
      if (e === l || (v.number && Number(e) === Number(l))) return true;
      if (address && WAITS) { const bare = e.replace(/\*/g, ''); return l.length > 0 ? (want === 'contains' || v.part ? bare.includes(l) : bare === l) : want === 'contains'; }
      // A part of a longer text of the code, or a part the code looks for in what the check names.
      return l.length > 0 && e.includes(l) && (v.part || want === 'contains' || c === 'list' || c === 'request' || c === 'attribute' || (step.matches != null && want !== 'contains'));
    });
  };
  const missing = values.filter(v => !named(v));
  const enough = said.any ? missing.length < values.length : missing.length === 0;
  // A value only the run knows may be the code's; one the run makes up never is (a letter or a
  // number by chance would make the check pass now and then).
  if (enough || (open && !chance)) return null;
  if (open) return `the code names ${short(missing.map(v => v.text))}, the check a value the run makes up`;
  return `the code names ${short(missing.map(v => v.text))}, the check ${expected.length ? `${short(expected.filter(e => e !== ''))}` : 'does not'}`;
}
// The wait the line gives its check, where it is longer than a check waits here (10 s): the instructions
// say that a longer wait of the code is "within" on the step. Only a number of milliseconds written on
// the line itself is read ({ timeout: 60000 }, timeout=60_000); what a check waits by itself is not asked.
const CHECK_WAITS = 10000, MOST_WAIT = 120000;
const seconds = (ms) => `${Math.round(ms / 100) / 10} seconds`;
// A check that counts every space ("exactSpaces") on a line whose code drops those at the ends or
// counts several as one: it would fail where the code passes.
const TRIMS = /\.trim\s*\(|\.strip\s*\(|\.squish\b|\btoHaveText\b|\bto_have_text\b|\btoContainText\b|\bto_contain_text\b|normalize-space|\bToHaveTextAsync\b|\bhasText\b|\binnerText\b|\binner_text\b/;
/** That the line trims and the check counts every space, in words, or null. */
function trimsButExact(code, step) {
  if (!step || step.check !== 'text' || step.exactSpaces !== true) return null;
  return TRIMS.test(String(code)) ? 'the code drops the spaces at the ends or counts several as one, and the check counts each: leave "exactSpaces" out' : null;
}
/** How long the line waits and the check does not, in words, or null. */
function waitsShorter(code, step) {
  if (!step || step.check == null) return null;
  const m = String(code).match(/\btimeout["']?\s*[:=]\s*(\d[\d_]*)\b/);
  if (!m) return null;
  const ms = Number(m[1].replace(/_/g, ''));
  if (!Number.isFinite(ms) || ms <= CHECK_WAITS) return null;
  const has = Number.isInteger(step.within) ? step.within : CHECK_WAITS, want = Math.min(ms, MOST_WAIT);
  return has >= want ? null : `the code waits up to ${seconds(ms)} for this, the check ${seconds(has)}: say it with "within": ${want}`;
}
/** How many assertions of their own a line holds, written one after the other (`expect(a)…; expect(b)…;`). */
function assertionsOnLine(code) {
  const bare = String(code).replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, '""');
  return bare.split(';').filter(part => /^\s*(?:await\s+)?expect(?:\.soft|\.poll)?\s*\(/.test(part)).length;
}

/** How a check differs from its line, in words, or null. */
function differsFrom(code, step, env = NOTHING) {
  if (!step || step.check == null) return null;
  for (const said of readLines(code)) { const how = differsFromSaid(said, step, env); if (how) return how; }
  return null;
}

// ── Which element ────────────────────────────────────────────────────────────

const words = (s) => String(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 2 || /^\d$/.test(w));
// Words every locator is full of: alone they say nothing about which element it is.
const FILLING = new Set('data test testid qa cy id class css xpath div span ul ol li td tr th tbody table section main input button select option form label link text contains normalize space name type role title value placeholder aria and or not the of to in for is nth child first last following sibling parent ancestor self img src href http https www com'.split(' '));
const SYNTAX = new Set('data test testid qa cy id class css xpath contains text normalize space nth child first last and or not the of to in for is'.split(' '));
/** The words a line finds its element by: in it, and behind the names in it. Null when it names none. */
function placeOf(code, env = NOTHING) {
  const out = new Set(), seen = new Set();
  let found = false;
  (function look(text, depth, at) {
    for (const t of stringsOf(text)) for (const w of words(t)) { out.add(w); found = true; }
    for (const m of text.matchAll(/\/((?:\\.|[^/\\\n])+)\/[dgimsuy]*(?=[\s,).;]|$)/g)) for (const w of words(m[1])) out.add(w);
    if (depth > 4) return;
    for (const name of namesIn(text)) {
      if (seen.has(name)) continue;
      seen.add(name);
      const given = env.names(name, at);
      if (given && given.length <= 12) for (const d of given) look(d.text, depth + 1, d);
    }
  })(code, 0, null);
  return found ? out : null;
}
// Every text a locator finds its element by, each by itself: [text, is it words on the page?].
function leaves(l) {
  if (!l || typeof l !== 'object') return [];
  return ['css', 'xpath', 'testId', 'label', 'placeholder', 'text', 'alt', 'title', 'name', 'hasText', 'hasNotText'].filter(k => l[k] != null).map(k => [typeof l[k] === 'object' ? l[k].pattern : l[k], !['css', 'xpath', 'testId'].includes(k)]).concat(['in', 'has', 'hasNot', 'or', 'frame'].flatMap(k => leaves(l[k])));
}
/** Does a step look at another element than its line? In words, or null. `found`: { place, said }: the words the line finds it by, and those of the whole line. */
function otherPlace(found, step, env = NOTHING) {
  if (!found) return null;
  for (const k of PLACES) {
    if (step[k] == null) continue;
    const all = typeof step[k] === 'object' ? leaves(step[k]) : k === 'of' ? [[step[k], false]] : [];
    for (const [leaf, words0] of all) {
      // A text may be the one the line compares with; a selector is only where it looks.
      const place = words0 ? found.said : found.place;
      // What is filled in stands in the code as a variable: only the rest can be compared.
      const filled = new RegExp(VARIABLE.source, 'g'), hasVariable = VARIABLE.test(String(leaf));
      const w = words(String(leaf).replace(filled, ' ')), own = w.filter(x => !FILLING.has(x)), telling = own.length ? own : w.filter(x => !SYNTAX.has(x));
      if (!w.length || (hasVariable && !telling.length)) continue;
      const has = (x) => place.has(x) || (hasVariable && [...place].some(p => p.length > 2 && (x.includes(p) || p.includes(x))));
      // A selector is the code's own, word for word; of a text, a part is enough.
      const fits = !telling.length ? w.some(has) : words0 ? telling.some(has) : telling.every(has);
      if (!fits) return `the step looks at ${said1(leaf)}, which the line and the names in it do not have`;
    }
  }
  return null;
}

// ── Which of several, and how it is found ────────────────────────────────────

// What a locator of the code says beside its words: its place among several (first, last, nth,
// eq, [2], .get(2)), the whole text (exact), a text it must hold (filter), its role, and every part
// of its selector. Read from the statement alone, with what stands in quotation marks blanked, so
// a name of the code that stands for a locator says nothing here.
const FINDS_MANY = /(?:find_elements|findElements|FindElements|\$\$|querySelectorAll|all|elements)$/;
const SELECTS = /(?:By\.(?!(?:partial)?[lL]ink|(?:PARTIAL_)?LINK)\w+\s*[,(]\s*|\blocator\(\s*|querySelector\w*\(\s*|\$\$?\(\s*|\.find\(\s*|[xX]path\(\s*|\bcy\.get\(\s*)$/;
// Words of a selector that say how it looks, not what for: what a file writes as a field of its own.
const SELECTOR_WORDS = new Set('has visible hidden enabled disabled checked selected focus hover active empty only even odd right left above below near internal control descendant preceding starts with ends position translate string lower upper case node count substring before after button a href eq exact'.split(' '));
const everyLocator = (l) => (!l || typeof l !== 'object' ? [] : [l, ...['in', 'has', 'hasNot', 'or'].flatMap(k => everyLocator(l[k]))]);
const POSITIONAL = /\[\s*(?:\d+|last\(\)[^\]]*|position\(\)[^\]]*)\s*\]|:nth-|:first-|:last-|:only-/;
function positionsIn(bare) {
  const out = [];
  for (const m of bare.matchAll(/(?<!\.(?:to|not|be|deep|have|and|that|which|is|does|still|also|with|at|of|same|but))\.(?:nth|eq)\(\s*(-?\d+)\s*\)/g)) out.push({ at: m.index, place: Number(m[1]), mark: m[0].replace(/\s+/g, '') });
  for (const m of bare.matchAll(/\.(first|last|First|Last)\(\s*\)/g)) out.push({ at: m.index, place: /^f/i.test(m[1]) ? 0 : -1, mark: m[0] });
  // The third of a list that was found: find_elements(…)[2], findElements(…).get(2).
  for (const m of bare.matchAll(/\)\s*(?:\[\s*(-?\d+)\s*\]|\.(?:get|ElementAt|elementAt|item)\(\s*(\d+)\s*\))/g)) {
    let depth = 0, open = -1;
    for (let i = m.index; i >= 0; i--) { if (bare[i] === ')') depth++; else if (bare[i] === '(' && --depth === 0) { open = i; break; } }
    const callee = open < 0 ? null : bare.slice(0, open).match(/([\w$]+)\s*$/);
    if (callee && FINDS_MANY.test(callee[1])) out.push({ at: m.index, place: Number(m[1] ?? m[2]), mark: m[0].slice(1).trim() });
  }
  return out.sort((a, b) => a.at - b.at);
}
const ORDINAL = (n) => (n === -1 ? 'the last' : n >= 0 && n < 3 ? `the ${['first', 'second', 'third'][n]}` : `number ${n + 1}`);
/** Does a step leave out, or change, how its line picks its element? In words, or null. */
function otherChain(code, step, env = NOTHING) {
  const own = PLACES.filter(k => step[k] != null && typeof step[k] === 'object').map(k => step[k]);
  if (!own.length) return null;
  const all = own.flatMap(everyLocator), texts = own.flatMap(textsIn).map(String);
  if (texts.some(t => VARIABLE.test(t))) return null;
  // (What a block of the line does, .within(() => { … }), is said by lines of its own.)
  const whole = String(code), blanked = whole.replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, m => `${m[0]}${' '.repeat(Math.max(0, m.length - 2))}${m[0]}`);
  const block = blanked.search(/(?:=>|\bfunction\b[^{(]*\([^)]*\))\s*\{/), bare = block < 0 ? blanked : blanked.slice(0, block), text = whole.slice(0, bare.length);
  // Its place among several. (A step of Selenium or WebdriverIO without "nth" takes the first, as the code's [0] does.)
  const positional = all.some(l => [l.css, l.xpath].some(s => typeof s === 'string' && POSITIONAL.test(s)));
  const nths = all.filter(l => l.nth != null).map(l => l.nth), strict = /playwright|cypress/i.test(env.framework || '');
  if (!positional && !nths.some(n => typeof n === 'string') && step.all !== true && step.each !== true && step.check !== 'count' && step.check !== 'list') {
    for (const p of positionsIn(bare)) {
      if (nths.includes(p.place)) continue;
      if (!nths.length) { if (p.place === 0 && !strict) continue; return `the line takes ${ORDINAL(p.place)} of those it finds (${p.mark}), the step does not say which: add "nth": ${p.place}`; }
      return `the line takes ${ORDINAL(p.place)} of those it finds (${p.mark}), the step ${ORDINAL(nths[0])} ("nth": ${nths[0]})`;
    }
  }
  // The whole text, capitals included.
  if (/\bexact\s*[:=]\s*(?:true|True)\b|\bExact\s*=\s*true\b/.test(bare) && !all.some(l => l.exact === true) && all.some(l => ['name', 'text', 'label', 'placeholder', 'alt', 'title'].some(k => l[k] != null))) return 'the line finds it by its whole text (exact), the step by a part of it: add "exact": true';
  // Only those that hold a text.
  const filter = bare.match(/\b(?:hasText|has_text|HasText)\s*[:=]\s*/);
  if (filter && !all.some(l => l.hasText != null || l.has != null)) {
    const held = text.slice(filter.index + filter[0].length).match(/^(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1/), mine = new Set(texts.flatMap(t => words(t)));
    if (held && words(held[2]).length && !words(held[2]).some(w => mine.has(w))) return `the line takes only what holds the text ${said1(held[2])} (a filter), the step's locator does not: add "hasText"`;
  }
  // Its role.
  const roles = [...text.matchAll(/(?:getByRole|get_by_role|GetByRole)\(\s*(?:(['"`])([\w-]+)\1|AriaRole\.(\w+))/g)].map(m => (m[2] ?? m[3]).toLowerCase());
  const mine = all.map(l => l.role).filter(r => typeof r === 'string').map(r => r.toLowerCase());
  if (roles.length && mine.length && !mine.some(r => roles.includes(r))) return `the line finds a ${said1(roles[0])}, the step a ${said1(mine[0])}`;
  // Every part of its selector, when the line has one selector and the step keeps some of it.
  const selectors = [];
  textsOf(text, (m, place, at) => { if (place) selectors.push([m.slice(1, -1), SELECTS.test(text.slice(Math.max(0, at - 80), at))]); return m; });
  if (selectors.length === 1 && selectors[0][1] && !/\$\{/.test(selectors[0][0])) {
    const parts = [...new Set(words(selectors[0][0]).filter(w => !FILLING.has(w) && !SELECTOR_WORDS.has(w)))], has = new Set(texts.flatMap(t => words(t)));
    const gone = parts.filter(w => !has.has(w));
    if (gone.length && gone.length < parts.length) return `the line finds it by ${said1(selectors[0][0])}, the step leaves out ${short(gone)}`;
  }
  return null;
}

// ── Which request a line waits for ───────────────────────────────────────────

const REQUEST_METHOD = /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/i;
// The arguments of a call, commas in quotes and brackets aside.
function argsOf(text) {
  const out = [];
  let depth = 0, from = 0, quoteChar = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoteChar) { if (c === '\\') i++; else if (c === quoteChar) quoteChar = null; continue; }
    if (c === '"' || c === "'" || c === '`') quoteChar = c;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) { out.push(text.slice(from, i).trim()); from = i + 1; }
  }
  return [...out, text.slice(from).trim()].filter(Boolean);
}
// The address a piece of code names, ${…} for what is known only when it runs; null when it cannot be read.
function addressIn(arg, names, depth = 0) {
  const t = String(arg).trim().replace(/;$/, ''), written = t.match(/^(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1$/);
  if (written) return written[2];
  const name = t.match(/^(?:[\w$]+\.){0,6}([A-Za-z_$][\w$]*)$/);
  if (!name || depth > 2) return null;
  const all = new Set((names(name[1]) || []).map(d => addressIn(d.text, names, depth + 1)));
  return all.size === 1 ? [...all][0] : null;
}
/** The requests a file's cy.intercept gives a name: [{ path, as, inside, method, address }]. names(name): what a name of the code is given. */
function interceptsOf(path, lines, names) {
  const out = [];
  lines.forEach((raw, i) => {
    const at = raw.search(/\bcy\.intercept\s*\(/);
    if (at < 0 || /^\s*(?:\/\/|\*)/.test(raw)) return;
    let text = raw.slice(at), end = -1;
    const open = text.indexOf('(');
    // The whole call, and the links of the chain after it.
    for (let k = i + 1; ; k++) {
      const inside = between(text, open);
      end = text.length > open + 1 + inside.length ? open + 1 + inside.length : -1;
      if (k >= lines.length || k > i + 60 || text.length > 12000 || (end >= 0 && !/^\s*\./.test(lines[k]))) break;
      text += `\n${lines[k]}`;
    }
    if (end < 0) return;
    const args = argsOf(text.slice(open + 1, end)), first = addressIn(args[0] || '', () => null);
    let method = args.length > 1 && REQUEST_METHOD.test(first || '') ? first.toUpperCase() : null, target = (method ? args[1] : args[0]) || '';
    const object = target.startsWith('{');
    if (object) {
      const fields = new Map(argsOf(target.slice(1, -1)).map(f => f.match(/^(['"]?)(\w+)\1\s*(?::\s*([^]*))?$/)).filter(Boolean).map(f => [f[2], f[3] ?? f[2]]));
      const own = fields.has('method') ? addressIn(fields.get('method'), names) : null;
      method = REQUEST_METHOD.test(own || '') ? own.toUpperCase() : null;
      target = fields.get('url') ?? fields.get('path') ?? fields.get('pathname') ?? '';
      // Told by more than its address: by a query, a header, a host of its own.
      if (['query', 'headers', 'hostname', 'auth'].some(k => fields.has(k))) target = '';
    }
    const rest = args.slice(method && !object ? 2 : 1).join(',');
    out.push({ path, as: new Set([...text.slice(end).matchAll(/\.as\(\s*(['"`])([^'"`]+)\1/g)].map(x => x[2])), inside: new Set(stringsOf(rest)), method, address: target ? addressIn(target, names) : null });
  });
  return out;
}
/** The requests a line waits for, each as the ways in which it may be meant: [{ name, ways: [{ method, address } | { parts }] }]. Left out: what cannot be read. */
function requestsOf(text, path, intercepts, names) {
  const cy = text.search(/\bcy\.wait\s*\(/);
  if (cy >= 0) {
    return [...between(text, text.indexOf('(', cy)).matchAll(/(['"`])@([\w./-]+)\1/g)].map(([, , name]) => {
      const meant = intercepts.filter(x => x.as.has(name)), own = meant.filter(x => x.path === path);
      const ways = own.length ? own : meant.length ? meant : intercepts.filter(x => x.inside.has(name));
      return { name, ways: ways.every(w => w.address != null) ? ways : [] };
    }).filter(r => r.ways.length);
  }
  const m = text.match(/\.(?:waitFor(?:Response|Request)|(?:expect|wait_for)_(?:response|request))\s*\(/);
  if (!m) return [];
  const call = between(text, m.index + m[0].length - 1), [first = ''] = argsOf(call), address = addressIn(first, names);
  if (address != null) return [{ name: address, ways: [{ method: null, address }] }];
  // A function that looks at the address: the parts it looks for.
  const parts = [...call.matchAll(/url(?:\(\))?\s*\.\s*(?:includes|endsWith|startsWith|endswith|startswith)\(\s*(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1|(['"])((?:\\.|(?!\3)[^\\\n\r])*)\3\s+in\s+\w+\.url\b|\burl(?:\(\))?\s*={2,3}\s*(['"`])((?:\\.|(?!\5)[^\\\n\r])*)\5/g)].map(x => x[2] ?? x[4] ?? x[6]).filter(p => p && !/\$\{/.test(p));
  return parts.length && !/\|\|/.test(call) && !/\sor\s/.test(call) ? [{ name: parts[0], ways: [{ method: null, parts }] }] : [];
}
/** How a check of a request differs from what its line waits for, in words, or null. */
function otherRequest(asked, step, env = NOTHING) {
  const apart = (a) => { const m = a.match(/^(?:https?:\/\/[^/?#]*|\$\{[^}]*\})/); return { host: !!m, path: m ? a.slice(m[0].length) : a }; };
  const said = comesOutAs(String(step.address ?? ''), env.values);
  let why = null;
  for (const way of asked.ways) {
    const address = way.address == null ? null : norm(way.address), code = address == null ? null : apart(address);
    const fits = said.texts.some((t) => {
      if (way.parts) return way.parts.every(p => t.includes(norm(p).replace(/^https?:\/\/[^/?#]*/, '')));
      const own = apart(t);
      if (code.host && !own.host && !said.open) { why ||= `the code waits for ${said1(way.address)}, its host too: the check names none`; return false; }
      if (own.path === code.path) return true;
      // What is known only when it runs is anything: the rest is there, in its order.
      const pieces = code.path.split(/\$\{[^}]*\}/);
      if (pieces.length < 2 && !said.open) return false;
      if (said.open) return pieces.some(p => p.length > 1 && own.path.includes(p)) || own.path.length < 2;
      let at = 0;
      return own.path.startsWith(pieces[0]) && own.path.endsWith(pieces.at(-1)) && pieces.every((p) => { const k = own.path.indexOf(p, at); at = k + p.length; return k >= 0; });
    });
    if (!fits) { why ||= `the code waits for ${said1(way.address ?? way.parts.join(' … '))}, the check for ${said1(step.address ?? '')}: write the address as the code has it`; continue; }
    if (way.method && String(step.method ?? '').toUpperCase() !== way.method) { why = `the code waits for ${way.method}, the check for ${step.method ? said1(step.method) : 'any request'}`; continue; }
    return null;
  }
  return why;
}

// ── What a line does ─────────────────────────────────────────────────────────

const DOES = [
  ['open', /\bcy\.visit\s*\(|\.goto\s*\(|\b(?:driver|browser|webdriver)\.(?:get|url)\s*\(|navigate\(\)\s*\.\s*to\s*\(|\.GoToUrl\s*\(|\bopen\(\s*["'`]https?:|^(?:visit|Open Browser|Go To|New Page)\b/i],
  ['move', /\.(?:goBack|goForward|go_back|go_forward|reload|refresh|back|forward)\s*\(|\bcy\.go\s*\(|^(?:Go Back|Reload)/],
  ['press', /\.press\s*\(|\.(?:type|sendKeys|send_keys|SendKeys)\(\s*(?:['"`]\{[\w+{}]+\}['"`]|Keys?\.\w+)\s*[,)]|keyboard\.(?:press|down|up)\s*\(|^Press Keys?|^Keyboard Key/],
  ['type', /\.(?:fill|type|pressSequentially|sendKeys|send_keys|SendKeys|setValue|addValue|set_value|fill_in)\s*\(|^(?:Input Text|Input Password|Fill Text|Fill Secret|Type Text|fill_in)\b/],
  ['choose', /\.(?:selectOption|select_option|selectByVisibleText|selectByValue|selectByIndex|select_by_visible_text|select_by_value|select_by_index|SelectByText|SelectByValue|select)\s*\(|^(?:Select From List|Select Options)/],
  ['tick', /\.(?:check|uncheck|setChecked|set_checked)\s*\(|^(?:Select Checkbox|Unselect Checkbox|Check Checkbox|Uncheck Checkbox)/],
  ['hover', /\.(?:hover|moveToElement|move_to_element|moveTo)\s*\(|^(?:Mouse Over|Hover)/], ['upload', /\.(?:selectFile|attachFile|setInputFiles|set_input_files|uploadFile)\s*\(/], ['drag', /\.(?:dragTo|drag_to|dragAndDrop|drag_and_drop)\s*\(/],
  ['double', /\.(?:dblclick|doubleClick|double_click)\s*\(/], ['right', /\.(?:rightclick|rightClick|contextClick|context_click)\s*\(/],
  ['click', /\.(?:click|tap|submit)\s*\(|^(?:Click|click_on|click_button|click_link)\b/],
];
// What a step may be, to stand for a line that does this. A custom list is chosen from with clicks.
const DONE_BY = {
  open: ['open', 'reload', 'switchTab', 'back', 'forward', 'newTab'], move: ['reload', 'back', 'forward', 'open'], press: ['press', 'choose'], type: ['type', 'press', 'choose', 'upload', 'setValue'],
  choose: ['choose', 'click', 'tick'], tick: ['tick', 'untick', 'click'], hover: ['hover', 'click', 'scrollTo'], upload: ['upload', 'drag'], drag: ['drag', 'upload'], double: ['doubleClick'], right: ['rightClick'],
  // (A click is not done by moving the mouse over it: what opens on a click stays shut.)
  click: ['click', 'choose', 'tick', 'untick', 'press', 'upload', 'doubleClick', 'dialog', 'switchTab', 'type', 'drag', 'closeTab', 'submit', 'focus', 'setValue', 'newTab'],
};
// check() ticks and uncheck() unticks; setChecked(x) says which when it is written there. Null: either.
function ticks(code, value) {
  if (/\.uncheck\s*\(|^(?:Unselect|Uncheck) Checkbox/.test(code.trim())) return false;
  if (!/\.(?:setChecked|set_checked)\s*\(/.test(code)) return true;
  const flag = argsOf(value).find(a => /^(?:true|false|True|False)$/.test(a));
  return flag ? /^t/i.test(flag) : null;
}
// The keys a line presses, each as one name: "Enter", "{enter}", Keys.RETURN are the same key. Null when one of them cannot be read.
const KEY_NAMES = { return: 'enter', esc: 'escape', del: 'delete', ctrl: 'mod', control: 'mod', cmd: 'mod', command: 'mod', meta: 'mod', controlormeta: 'mod', option: 'alt', down: 'arrowdown', up: 'arrowup', left: 'arrowleft', right: 'arrowright', downarrow: 'arrowdown', uparrow: 'arrowup', leftarrow: 'arrowleft', rightarrow: 'arrowright', spacebar: 'space', pgup: 'pageup', pgdn: 'pagedown' };
const KNOWN_KEY = /^(?:enter|tab|escape|backspace|delete|space|arrow(?:up|down|left|right)|home|end|pageup|pagedown|insert|mod|shift|alt|f\d{1,2}|[a-z0-9])$/;
function keyOf(text) {
  const parts = String(text).trim().replace(/^\{|\}$/g, '').split('+').map(p => p.trim().toLowerCase().replace(/[_\s-]/g, '')).map(p => KEY_NAMES[p] || p);
  return parts.length && parts.every(p => KNOWN_KEY.test(p)) ? parts.sort().join('+') : null;
}
function keysOf(code, value) {
  const out = [], line = code.trim(), put = (text) => out.push({ key: keyOf(text), text: String(text).trim() });
  for (const m of code.replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, ' ').matchAll(/\bKeys?\.(\w+)/g)) put(m[1]);
  const texts = stringsOf(value);
  if (/^Press Keys?\b|^Keyboard Key\b/.test(line)) put(line.split(/\s{2,}|\t/).pop());
  else if (/\.press\s*\(|keyboard\.(?:press|down|up)\s*\(/.test(code)) { if (texts.length) put(texts.at(-1)); }
  else for (const t of texts) for (const k of t.matchAll(/\{([\w+]+)\}/g)) put(k[1]);
  return out.length && out.every(k => k.key) ? out : null;
}
/** What a line of code does: { does, value }, or null. */
function readAction(code) {
  for (const [does, re] of DOES) { const m = code.match(re); if (m) { const at = code.indexOf('(', m.index); return { does, value: at < 0 ? '' : between(code, code.indexOf('(', m.index + Math.max(0, m[0].lastIndexOf('(')) - (m[0].endsWith('(') ? 0 : 0))) }; } }
  return null;
}
const DOING = ['focus', 'blur', 'submit', 'scrollTo', 'setValue', 'newTab', 'windowSize', 'setCookie', 'deleteCookies', 'setStorage', 'clearStorage', 'clock', 'clockForward', 'location', 'open', 'reload', 'back', 'forward', 'click', 'doubleClick', 'rightClick', 'hover', 'type', 'choose', 'tick', 'untick', 'press', 'upload', 'drag', 'scroll', 'dialog', 'switchTab', 'closeTab', 'goOffline', 'goOnline'];
const doneBy = (step) => DOING.find(v => step[v] != null) || null;
// Cypress's visit fails the test when the page answers 400 or more, unless it says
// failOnStatusCode: false; so does a run, unless the step says "status": "any". Options the line
// does not show (a name for them) may say either: then nothing is said.
function visitStatus(code, args, step) {
  if (!/\bcy\.visit\s*\(/.test(code)) return null;
  if (/\bfailOnStatusCode\s*:\s*false\b/.test(args)) return step.status === 'any' ? null : 'the code lets the page answer anything (failOnStatusCode: false), the step does not: give it "status": "any"';
  const all = argsOf(args);
  const shown = all.length === 1 || (all.length === 2 && /^\{/.test(all[1]));
  return shown && step.status === 'any' ? 'the step lets the page answer anything, the code does not: its visit fails on an answer of 400 or more' : null;
}
/** How a step differs from the line it stands for, in words, or null. */
function differsFromAction(code, step, env = NOTHING) {
  const said = readAction(code);
  if (!said) return null;
  const verb = doneBy(step);
  if (!(DONE_BY[said.does] || []).includes(verb)) return `the line does ${said1(said.does)}, the step ${said1(verb || Object.keys(step)[0])}`;
  if (said.does === 'open' && verb === 'open') { const status = visitStatus(code, said.value, step); if (status) return status; }
  // Ticked is not unticked.
  if (said.does === 'tick' && (verb === 'tick' || verb === 'untick')) { const on = ticks(code, said.value); if (on != null && on !== (verb === 'tick')) return `the line ${on ? 'ticks' : 'unticks'} it, the step ${on ? 'unticks' : 'ticks'} it`; }
  // The key that is pressed is the line's.
  if (said.does === 'press' && verb === 'press') { const keys = keysOf(code, said.value), mine = typeof step.press === 'string' && !VARIABLE.test(step.press) ? keyOf(step.press) : null; if (keys && mine && !keys.some(k => k.key === mine)) return `the line presses ${short(keys.map(k => k.text))}, the step ${said1(step.press, 40)}`; }
  if (!['type', 'choose', 'open'].includes(said.does) || (said.does === 'choose' && verb !== 'choose')) return null;
  // What is typed, chosen or opened is what the line says.
  const own = literals(said.value).filter(l => l.text && !(l.number && said.does !== 'type')).map(l => ({ ...l, text: l.text.replace(/\{\w+(?:\+\w+)*\}/g, '').trim(), part: l.part || joined(said.value) })).filter(l => l.text && !(l.number && /[,:{]/.test(said.value)));
  const { texts, open } = comesOutAs(step[verb], env.values);
  if (!own.length || open || verb === 'press') return null;
  const address = said.does === 'open';
  // Several options of one list: the same ones, whatever their order.
  if (verb === 'choose' && Array.isArray(step.choose)) {
    const chosen = step.choose.map(x => norm(String(x)));
    return own.every(l => chosen.includes(l.text) || l.part) && (own.length >= chosen.length || /\.\.\.|\w+\s*\)/.test(code)) ? null : `the line chooses ${own.map(l => `“${l.text}”`).join(', ').slice(0, 200)}, the step ${chosen.map(x => `“${x}”`).join(', ').slice(0, 200)}`;
  }
  if (address) { const first = own[0], l = path(first.text.replace(/^[./]*(?=\/)/, '')); return texts.some(e => path(e) === l || (first.part && path(e).includes(l))) ? null : `the line opens ${said1(first.text)}, the step ${said1(step[verb])}`; }
  return own.some(l => texts.some(e => e === l.text || (l.part && e.includes(l.text)) || (l.number && Number(e) === Number(l.text)))) ? null : `the line ${said.does === 'type' ? 'types' : 'chooses'} ${short(own.map(l => l.text))}, the step ${said1(step[verb], 40)}`;
}

return { literalsOf, between, readLines, readLine, placeCode, differsFromSaid, trimsButExact, waitsShorter, assertionsOnLine, differsFrom, placeOf, otherPlace, otherChain, interceptsOf, requestsOf, otherRequest, readAction, DOING, doneBy, differsFromAction };
})();

const live = (() => {
const { CODE_FILE, SKIPPED_FOLDER, isAssertion, isAction, isStateWait, isRequestWait, isWait, onlyLooks, otherKind, testsInCode, partsOf, callsOf, definitionsOf, headsOf, statementAt } = (() => {
// FROZEN: the live checker's lines.js, as it was on 2026-12-04 (commit 3e3c9744b2533ce46eeb9df7b7409b6f050e183e).
// The checker (../account.js) runs this account beside its own and adds what this one asks and
// it does not: the new account asks at least what this one asks. Do not change this file except
// to keep it running.

// What the lines of a test code base are, read without AI and without a parser: which ones
// assert, act, wait, set something up; which tests a file declares; which helper a test
// calls. Part of the checker a person's agent runs on their own computer (check.mjs). It
// knows the usual ways of the usual frameworks and says so; it guesses nothing.
// Pure, and it imports nothing: files are handed in as [{ path, text }].

const CODE_FILE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs|java|kt|kts|groovy|scala|py|cs|rb|robot|resource|feature|php|swift)$/i;
const SKIPPED_FOLDER = /^(?:node_modules|\.git|\.hg|\.svn|dist|build|out|target|bin|obj|\.next|\.venv|venv|__pycache__|coverage|test-results|playwright-report|allure-results|replayable-migration)$/;

const extOf = (path) => path.toLowerCase().match(/\.[a-z]+$/)?.[0] || '';
const ROBOT = /^\.(?:robot|resource)$/;
const JS = /^\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const JVM = /^\.(?:java|kt|kts|groovy|scala|cs|swift)$/;
const commentLine = (line) => /^(?:\/\/|\*|\/\*|#(?!\s*language)|--|"""|''')/.test(line);
const importLine = (line) => /^(?:import|from|using|require|package|export \* from|export \{)/.test(line);

// ── What a line does ─────────────────────────────────────────────────────────

// A line that asserts something, in the frameworks people use.
const ASSERTION = [
  /\b[eE]xpect(?:\.soft|\.poll|Async)?\s*\(/,                                    // Playwright (.NET too), Jest, Vitest, WebdriverIO, Jasmine, Chai
  /\.(?:should|and)\(\s*['"`(]/,                                                 // Cypress, with a word or a function
  /\.[sS]hould(?:Have|Not|Be|Equal|Contain|Match|Not\w+|Have\w+|Be\w+)?\s*\(/,     // Selenide, Chai should, FluentAssertions
  /\bassert(?:True|False|Equals|NotEquals|Equal|NotEqual|Null|NotNull|That|Same|NotSame|In|NotIn|Is|IsNone|IsNotNone|Contains|Raises|Throws|ArrayEquals|All|Match|Regex|Greater|Less|StringContains|Count)?\s*\(/,
  /^assert\s+/,                                                                  // Python, Kotlin, Groovy
  /\bassert\.\w+\s*\(/,                                                          // node:assert, Chai assert
  /\bAssert\.\w+\s*\(/, /\b(?:Is|Has|Does)\.(?:Not\.)?\w+/,                        // TestNG, JUnit, NUnit
  /(?<![\w.])verify(?:True|False|Equals|That)?\s*\(|\.verify(?:True|False|Equals|That)\s*\(/,   // soft verifications
  /\bsoftly?\.assert\w*\s*\(/i, /\bassertThat\s*\(/,
];
const ASSERTION_RUBY = [/^(?:assert|refute)(?:_\w+)?\b/, /\.(?:should|should_not|to|not_to|to_not)\s+(?:have_|be_|eq\b|eql\b|include\b|match\b)/, /^(?:has_|have_)\w+\?/];
const ASSERTION_ROBOT = [/^(?:Element|Page|Location|Title|Text|Checkbox|List|Table|Textfield|Textarea|Radio Button|Alert|Current Frame|Get (?:Text|Title|Url|Element Count|Element States|Attribute|Property|Checkbox State))\b.*(?:\bShould\b|==|!=|\*=|\^=|\$=|~=|\bcontains\b|\bmatches\b|\bvalidate\b)/i,
  /^(?:Should|Run Keyword And Expect Error|Length Should|Lists? Should|Dictionary Should)\b/i];
// Lines that look like one and are not: the definition of a helper, a lambda's type, a throw.
const NOT_ASSERTION = [/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\b/, /^(?:public|private|protected|internal|static|async|override|def|fun|void|final)\b[^=;]*\)\s*(?:throws\s+[\w., ]+)?\s*[{:]?\s*$/, /^\w+\s*\([^)]*\)\s*(?::\s*[\w<>[\]| ]+)?\s*\{$/];
// The line that declares a test, without its title: it('.click() - clicks') clicks nothing.
const withoutTitle = (line) => { const m = line.length < 2000 && /^(?:it|test|specify|describe|context|suite|scenario|feature)\b(?:\.\w+)*\s*\(\s*(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/.exec(line); return m ? line.slice(m[0].length) : line; };
function isAssertion(raw, path = '') {
  const line = withoutTitle(raw.trim());
  if (!line || commentLine(line) || importLine(line)) return false;
  const ext = extOf(path);
  if (ROBOT.test(ext)) return ASSERTION_ROBOT.some(re => re.test(line.replace(/^(?:\$\{\w+\}\s*=?\s+)/, '')));
  if (ext === '.feature') return false;
  if (NOT_ASSERTION.some(re => re.test(line))) return false;
  return ASSERTION.some(re => re.test(line)) || (ext === '.rb' && ASSERTION_RUBY.some(re => re.test(line)));
}

// A line that does something a person would do on the page. Not here, because the step
// before or after does it too: clearing and focusing a field, scrolling something into view.
const ACTION = [
  /\.select\(\s*(?:['"`[\d]|[A-Za-z_$][\w$.]*\s*[,)])/,
  /\.(?:click|dblclick|doubleClick|rightclick|rightClick|contextClick|context_click|double_click|tap|fill|type|pressSequentially|press|check|uncheck|selectOption|select_option|selectFile|attachFile|setInputFiles|set_input_files|dragTo|drag_to|dragAndDrop|drag_and_drop|sendKeys|send_keys|submit|selectByVisibleText|selectByValue|selectByIndex|select_by_visible_text|select_by_value|select_by_index|setValue|addValue|set_value|hover|moveToElement|move_to_element|moveTo|trigger|uploadFile|click_and_hold)\s*\(/,
  /\bcy\.(?:visit|go|reload)\s*\(/, /\.(?:goto|goBack|goForward|go_back|go_forward|reload|refresh|deselect_all)\s*\(/, /\b(?:driver|browser|webdriver|self\.driver|this\.driver|page)\.(?:get|url|open|to|back|forward)\s*\(\s*\S/, /\.navigate\(\)\s*\.(?:to|back|forward|refresh)\s*\(/, /\bopen\(\s*["'`]https?:/,
];
const ACTION_RUBY = [/^(?:visit|click_on|click_button|click_link|fill_in|choose|check|uncheck|select|attach_file)\b/];
const ACTION_ROBOT = /^(?:Open Browser|New Page|Go To(?=\s{2,}|$)|Go Back|Reload Page|Reload|Click\b|Double Click|Fill\b|Type\b|Input (?:Text|Password)|Press Keys?|Keyboard Key|Select (?:From List|Checkbox|Radio Button|Options)|Unselect|Check Checkbox|Uncheck Checkbox|Choose File|Upload File|Drag And Drop|Mouse Over|Hover|Submit Form)\b/i;
function isAction(raw, path = '') {
  const line = withoutTitle(raw.trim());
  if (!line || commentLine(line) || importLine(line)) return false;
  const ext = extOf(path);
  if (ROBOT.test(ext)) return ACTION_ROBOT.test(line);
  if (ext === '.feature') return false;
  if (NOT_ASSERTION.slice(0, 2).some(re => re.test(line))) return false;
  return ACTION.some(re => re.test(line)) || (ext === '.rb' && ACTION_RUBY.some(re => re.test(line)));
}

// A line that waits for something to appear, change or be asked of the server. When it is
// the last thing a test looks at, it IS the test's check.
const WAIT = [/\bWebDriverWait\b/, /\b(?:wait|w|waits|fluentWait)\.until\w*\s*\(/i, /\.waitFor\w*\s*\(/, /\.wait_for\w*\s*\(/, /\bwaitUntil\s*\(/, /\bawaitility\b|\bawait\(\)\.(?:atMost|until)/i, /\bcy\.contains\s*\(/, /\bcy\.(?:findBy|findAllBy)\w+\s*\(/, /^Wait (?:Until|For)\b/i];
// A wait that says something of the page by itself: where it is, what its title or a text is,
// that something is gone. The code fails when it does not come true.
const STATE_WAIT = [/\b(?:url_contains|url_to_be|url_matches|url_changes|title_is|title_contains|text_to_be_present\w*|invisibility_of\w*|alert_is_present|element_to_be_selected|element_located_to_be_selected)\s*\(/,
  /\b(?:urlContains|urlToBe|urlMatches|titleIs|titleContains|titleMatches|textToBe\w*|textMatches|invisibilityOf\w*|attributeToBe|attributeContains|numberOfElementsToBe\w*|elementToBeSelected|alertIsPresent)\s*\(/,
  /\b(?:UrlContains|UrlToBe|UrlMatches|TitleIs|TitleContains|TextToBePresent\w*|InvisibilityOf\w*|AlertIsPresent)\s*\(/,
  /\.(?:waitForURL|wait_for_url|waitForUrl)\s*\(/, /\bwaitFor\(\s*\{[^}]*state:\s*['"](?:hidden|detached)/, /\bwait_for\(\s*state\s*=\s*['"](?:hidden|detached)/, /\breverse:\s*true/,
  /^Wait Until (?:Page|Element|Location)(?: Does Not)? (?:Contains?|Is|Is Not)\b/i];
const isStateWait = (raw) => { const l = raw.trim(); return !commentLine(l) && !importLine(l) && STATE_WAIT.some(re => re.test(l)); };
// A wait for a request the page makes.
const REQUEST_WAIT = [/\bcy\.wait\s*\(\s*(?:\[\s*)?['"`]@/, /\.waitFor(?:Response|Request)\s*\(/, /\.(?:expect|wait_for)_(?:response|request)\w*\s*\(/, /^Wait For (?:Response|Request)\b/i];
const isRequestWait = (raw) => { const l = raw.trim(); return !commentLine(l) && REQUEST_WAIT.some(re => re.test(l)); };
const isWait = (raw) => { const l = raw.trim(); return !commentLine(l) && !importLine(l) && (WAIT.some(re => re.test(l)) || STATE_WAIT.some(re => re.test(l)) || REQUEST_WAIT.some(re => re.test(l))) && !/cy\.wait\(\s*\d/.test(l); };

// Cypress looks for what a statement names and fails when it is not there: a statement that does
// nothing with it says that it is there. 'text' when it looks for a text, 'element' when for an
// element alone, null for everything else (also where what it finds is handed on, as in a getter).
const LOOKS_FOR = /^(?:get|find|eq|first|last|children|parent|parents|next|prev|closest|filter|siblings|shadow|root|contains|findBy\w+|findAllBy\w+)$/;
const cleaned = (t) => t.trim().replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, '""').replace(/\/(?![/*])(?:\\.|[^/\\])+\/[a-z]*(?=\s*[,)])/g, '""').replace(/\/\/.*$/, '').trim();
function onlyLooks(lines, i) {
  if (lines[i].length > 600 || commentLine(lines[i].trim()) || /\bcy\.get\(\s*['"`]@/.test(lines[i])) return null;
  let text = cleaned(lines[i]);
  if (!/\)\s*;?$/.test(text)) return null;
  const near = (from, step) => { for (let k = from; k >= 0 && k < lines.length && Math.abs(k - from) < 12; k += step) { const t = cleaned(lines[k].slice(0, 600)); if (t && !commentLine(t)) return { k, t }; } return null; };
  if (/^\./.test(near(i + 1, 1)?.t || '')) return null;
  // Back to where the chain begins, and what stands before it.
  let at = i;
  for (let n = 0; /^\./.test(text) && n < 10; n++) { const before = near(at - 1, -1); if (!before || /cy\.get\(\s*['"`]@/.test(lines[before.k])) return null; text = before.t + text; at = before.k; }
  if (!/^cy\./.test(text) || /(?:=>|[=(,:?&|[]|\breturn)$/.test(near(at - 1, -1)?.t || '')) return null;
  const names = [];
  let pos = 2;
  while (text[pos] === '.') {
    const m = text.slice(pos, pos + 60).match(/^\.(\w+)\s*\(/);
    if (!m) return null;
    let depth = 0, end = pos + m[0].length - 1;
    for (; end < text.length; end++) { if (text[end] === '(') depth++; else if (text[end] === ')' && --depth === 0) break; }
    if (depth || /=>|\bfunction\b/.test(text.slice(pos, end))) return null;
    names.push(m[1]); pos = end + 1;
  }
  if (!/^\s*;?$/.test(text.slice(pos)) || !names.length) return null;
  const last = names.pop();
  if (!LOOKS_FOR.test(last) || names.some(n => !LOOKS_FOR.test(n) && !/^(?:get|find)\w*$/.test(n))) return null;
  return /^(?:contains|find(?:All)?By)/.test(last) ? 'text' : 'element';
}

// Everything else that decides what a test proves and is neither: data that is put in place,
// answers that are replaced, pictures, sizes, and what the browser pretends to be.
const OTHER = [
  ['something done beside the page', [/\bcy\.(?:task|request|exec|session|setCookie|clearCookies?|clearLocalStorage|clock|tick|database|readFile|writeFile)\s*\(/, /\brequest\.(?:get|post|put|patch|delete|fetch|newContext)\s*\(/, /\bpage\.request\.\w+\s*\(/, /\b(?:axios|requests|httpx|RestAssured|superagent|supertest)\b[.(]/, /\bgiven\(\)/, /(?<![.\w])fetch\s*\(/, /\.(?:addCookies?|add_cookie|setCookie|clearCookies|deleteAllCookies|delete_all_cookies)\s*\(/, /localStorage\.(?:setItem|clear|removeItem)/, /\.(?:evaluate|evaluateHandle|addInitScript|executeScript|execute_script|executeAsyncScript|execute)\s*\(/, /\bpage\.clock\b/, /\bcy\.window\(\)/, /^(?:Execute Javascript|Evaluate JavaScript|Create Session|POST On Session|GET On Session|Connect To Database|Execute Sql)/i]],
  ['an answer put in place of the server\'s', [/\.route\s*\(/, /\broute\.(?:fulfill|abort|continue)\s*\(/, /\bcy\.intercept\s*\([^)]*(?:\{|fixture|statusCode|forceNetworkError|=>|\breq\b)/, /\bbrowser\.mock\s*\(/, /\bserver\.use\s*\(/, /\bsetOffline\s*\(/]],
  ['a picture that is compared', [/percySnapshot\s*\(/, /visualSnapshot\s*\(/, /matchImageSnapshot\s*\(/, /\beyes\.check/, /compareSnapshot\s*\(/, /checkVisually\s*\(/, /\btakeSnapshot\s*\(/]],
  ['a setting of the browser', [/\btest\.use\s*\(/, /\.(?:setViewportSize|set_viewport_size|set_window_size|setWindowSize|setSize|grantPermissions|setGeolocation|emulateMedia|setExtraHTTPHeaders|setHTTPCredentials)\s*\(/, /\bcy\.viewport\s*\(/, /^(?:Set Window Size|Set Viewport Size)/i]],
];
// A handler that only gives a request a name answers nothing. Read from its whole body: it calls
// nothing but what looks at a text, it assigns nothing but the name (and constants of its own),
// and hands the request to nobody but what names it. Anything else, or an end that is not found,
// and it may answer.
const LOOKS_AT = /^(?:if|hasOwnProperty|call|includes|startsWith|endsWith|match|test|toLowerCase|toUpperCase|String|Boolean|alias\w*)$/;
function onlyNames(lines, i) {
  let depth = 0, body = '', closed = false;
  for (let k = i; k < Math.min(lines.length, i + 60); k++) {
    const line = lines[k].replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, '""').replace(/\/\/.*$/, '');
    for (const c of line) depth += c === '(' ? 1 : c === ')' ? -1 : 0;
    if (k > i) body += `${line}\n`;
    if (depth <= 0) { closed = k > i; break; }
  }
  if (!closed || /=>|\bfunction\b|\bdelete\b|\bnew\b|\bawait\b|\+\+|--|[-+*/|&?]=(?!=)|\/\*|`/.test(body)) return false;
  if ([...body.matchAll(/([\w$\])]+)\s*(?:\?\.)?\(/g)].some(m => !LOOKS_AT.test(m[1]))) return false;
  if ([...body.matchAll(/(^|[^=!<>])=(?![=>])/gm)].some((m) => { const before = body.slice(0, m.index + m[1].length).split(/[;{}\n]/).pop().trim(), line = body.slice(body.lastIndexOf('\n', m.index + m[1].length - 1) + 1, m.index + m[1].length).trim(); return !/^req\.alias$/.test(before) && !/(?:^|\)\s*)req\.alias$/.test(line) && !/^(?:const|let)\s+(?:\w+(?:\s*:\s*[\w<>[\], |]+)?|\{[\w\s,]*\}(?:\s*:\s*[\w<>[\], |]+)?)$/.test(line); })) return false;
  // `req` itself: read from, named, taken apart, or handed to what names it.
  return ![...body.matchAll(/(?<![\w$.])req(?![\w$])(\s*(?:\??\.\s*(?:alias|body|method|url|query|headers)\b|;|$))?/gm)].some((m) => m[1] === undefined && !/\balias\w*\(\s*$/.test(body.slice(0, m.index)) && !/=\s*$/.test(body.slice(0, m.index)));
}
function otherKind(raw, lines = null, i = 0) {
  const line = withoutTitle(raw.trim());
  if (!line || commentLine(line) || importLine(line)) return null;
  if (isRequestWait(raw)) return 'a wait for a request';
  for (const [kind, list] of OTHER) if (list.some(re => re.test(line))) {
    if (lines && /^(?:return\s+)?cy\.intercept\s*\([^{]*,\s*\(?\s*req\s*\)?\s*=>\s*\{$/.test(line) && onlyNames(lines, i)) return null;
    return kind;
  }
  return null;
}

// ── What a file declares ─────────────────────────────────────────────────────

// The tests a file declares: [{ test, line }].
function testsInCode(path, text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  const ext = extOf(path);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (JS.test(ext)) {
      if (commentLine(line)) continue;
      const m = line.match(/^(?:test|it|specify|fit|xit|xtest)(?:\.(?:only|skip|fixme|fail|slow|concurrent|failing))*(?:\.each\b.*?\)|\.for\b.*?\))?\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1/);
      if (m) { out.push({ test: m[2], line: i + 1 }); continue; }
      // test.each([ …over several lines… ])('adds %s', …
      const each = line.match(/^(?:\]\s*(?:as const)?\s*\)|`)\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1/);
      if (each) { for (let k = i - 1; k >= 0 && i - k < 400; k--) { const l = lines[k].trim(); if (/^(?:test|it|specify)(?:\.\w+)*\.(?:each|for)\s*(?:<[^>]*>)?\s*[(`]/.test(l)) { out.push({ test: each[2], line: i + 1 }); break; } if (/^(?:describe|context|suite)\b|^\}\);?$/.test(l)) break; } continue; }
      // The title on the next line: test(\n  'adds …', …
      if (/^(?:test|it|specify)(?:\.(?:only|skip|fixme))?\s*\(\s*$/.test(line)) { const n = (lines[i + 1] || '').trim().match(/^(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1/); if (n) out.push({ test: n[2], line: i + 1 }); }
    } else if (JVM.test(ext)) {
      if (!/^(?:@(?:Test|ParameterizedTest|RepeatedTest|org\.junit\.Test)\b|\[(?:Test|Fact|Theory|TestMethod|TestCase)\b)/.test(line)) continue;
      for (let k = i; k < Math.min(i + 10, lines.length); k++) {
        const m = lines[k].match(/\b(?:void|Task|fun|def|func|async\s+\w+)\s+(?:`([^`]+)`|(\w+))\s*\(/);
        if (m) { out.push({ test: m[1] || m[2], line: k + 1 }); break; }
      }
    } else if (ext === '.py') {
      const m = line.match(/^(?:async\s+)?def\s+(test\w*)\s*\(/);
      if (m) out.push({ test: m[1], line: i + 1 });
    } else if (ext === '.rb') {
      const m = line.match(/^(?:it|scenario|specify|test)\s*\(?\s*(['"])((?:\\.|(?!\1)[^\\\n\r])*)\1/) || line.match(/^def\s+()(test_\w+)/);
      if (m) out.push({ test: m[2], line: i + 1 });
    } else if (ext === '.feature') {
      const m = line.match(/^(?:Scenario|Scenario Outline|Scenario Template|Example):\s*(.+)$/);
      if (m) out.push({ test: m[1].trim(), line: i + 1 });
    } else if (ext === '.php') {
      const m = line.match(/^public\s+function\s+(test\w+)\s*\(/) || (/^(?:#\[Test\b|\*\s*@test\b)/.test(line) ? lines.slice(i + 1, i + 8).join('\n').match(/public\s+function\s+(\w+)\s*\(/) : null);
      if (m && !out.some(t => t.test === m[1])) out.push({ test: m[1], line: i + 1 + (lines.slice(i, i + 9).findIndex(l => l.includes(`function ${m[1]}`)) || 0) });
    } else if (ext === '.robot') {
      // A test case is a line that starts in the first column under "*** Test Cases ***".
      if (robotSection(lines, i) === 'tests' && /^\S/.test(lines[i]) && !/^(?:#|\*\*\*)/.test(lines[i])) out.push({ test: line, line: i + 1 });
    }
  }
  return out;
}
function robotSection(lines, i) {
  for (let k = i - 1; k >= 0; k--) if (/^\*\*\*/.test(lines[k])) return /test cases|tasks/i.test(lines[k]) ? 'tests' : /keywords/i.test(lines[k]) ? 'keywords' : 'other';
  return 'other';
}

// A helper's definition: the name it is called by, or null.
const NOT_A_NAME = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'constructor', 'describe', 'context', 'suite', 'test', 'it', 'specify', 'beforeEach', 'afterEach', 'before', 'after', 'beforeAll', 'afterAll', 'expect', 'super', 'do', 'else', 'try', 'with', 'new', 'await', 'async', 'elif', 'except']);
function definedIn(ext, line, raw) {
  let m = null;
  if (JS.test(ext)) {
    m = line.match(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*(\w+)\s*[(<]/)
      || line.match(/^(?:export\s+)?(?:const|let|var)\s+(\w+)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*(?::\s*[\w<>[\]., |]+)?\s*=>/)
      || line.match(/^Cypress\.Commands\.(?:add|overwrite)\s*\(\s*['"`](\w+)['"`]/)
      || line.match(/^(?:(?:public|private|protected|static|readonly|override|async|get|set)\s+)*(\w+)\s*(?:<[^>]*>)?\s*\([^;]*\)\s*(?::\s*[^{};]{1,200}(?:\{[^{};]{0,200}\}[^{};]{0,80})?)?\s*\{\s*$/)
      || line.match(/^(\w+)\s*[:=]\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*(?::\s*[\w<>[\]., |]+)?\s*=>)/);
  } else if (JVM.test(ext)) m = line.match(/^(?:@\w+(?:\([^)]*\))?\s+)*(?:(?:public|private|protected|internal|static|final|async|override|open|suspend|virtual|synchronized)\s+)+[\w<>[\],.? ]*?\b(\w+)\s*\([^;]*\)?\s*(?:throws\s+[\w., ]+)?\s*(?::\s*[\w<>?.]+)?\s*[{=]?\s*$/) || line.match(/^(?:override\s+)?(?:suspend\s+)?(?:fun|def|func)\s+(?:`[^`]+`|(\w+))\s*[(<]/);
  else if (ext === '.py') m = line.match(/^(?:async\s+)?def\s+(\w+)\s*\(/);
  else if (ext === '.rb') m = line.match(/^def\s+(?:self\.)?(\w+[?!]?)/);
  else if (ext === '.php') m = line.match(/^(?:(?:public|private|protected|static|final)\s+)*function\s+(\w+)\s*\(/);
  else if (ROBOT.test(ext)) return null;
  const name = m && m[1];
  return name && !NOT_A_NAME.has(name) && raw ? name : null;
}
// A signature that goes on over several lines: verifyText(\n  locator: Locator,\n): Promise<void> {
function overLines(lines, i) {
  const m = lines[i].trim().match(/^(?:export\s+)?(?:default\s+)?(?:(?:public|private|protected|static|override|async|function)\s+)*\*?\s*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\(\s*$/);
  if (!m || NOT_A_NAME.has(m[1])) return null;
  for (let k = i + 1; k < Math.min(i + 15, lines.length); k++) {
    const l = lines[k].trim();
    if (/^\)\s*(?::\s*[^;]{1,200})?\{\s*$/.test(l)) return m[1];
    if (/^\)|;\s*$|=>\s*\{\s*$/.test(l)) return null;
  }
  return null;
}
const HOOK = /^(?:test\.)?(?:beforeEach|beforeAll|before|afterEach|afterAll|after|setup|teardown)\s*\(|^@(?:Before|After|BeforeEach|AfterEach|BeforeAll|AfterAll|BeforeMethod|AfterMethod|BeforeClass|AfterClass|BeforeSuite|AfterSuite|BeforeTest|AfterTest)\b|^\[(?:SetUp|TearDown|OneTimeSetUp|OneTimeTearDown|TestInitialize|TestCleanup)\b|^def\s+(?:setUp|tearDown|setup_method|teardown_method|setUpClass|tearDownClass)\b|^@pytest\.fixture\b|^(?:before|after)\s*(?:\(|do\b)|^(?:Suite|Test) (?:Setup|Teardown)\b|^\[(?:Setup|Teardown)\]/;

/**
 * The parts of a file, in its order: [{ kind: 'test' | 'hook' | 'helper' | 'top', name, from, to }]
 * (line numbers, both ends included). A part ends where the next one begins.
 */
function partsOf(path, text) {
  const ext = extOf(path), lines = text.split(/\r?\n/);
  const starts = new Map(testsInCode(path, text).map(t => [t.line, { kind: 'test', name: t.test }]));
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || starts.has(i + 1) || commentLine(line)) return;
    if (HOOK.test(line)) { starts.set(i + 1, { kind: 'hook', name: line.slice(0, 40) }); return; }
    if (ROBOT.test(ext)) { if (/^\S/.test(raw) && !/^(?:#|\*\*\*)/.test(raw) && robotSection(lines, i) === 'keywords') starts.set(i + 1, { kind: 'helper', name: line }); return; }
    const name = definedIn(ext, line, raw) || (JS.test(ext) ? overLines(lines, i) : null);
    if (name) starts.set(i + 1, { kind: 'helper', name });
  });
  const at = [...starts.keys()].sort((a, b) => a - b);
  const out = at.length && at[0] > 1 ? [{ kind: 'top', name: '', from: 1, to: at[0] - 1 }] : at.length ? [] : [{ kind: 'top', name: '', from: 1, to: lines.length }];
  at.forEach((from, k) => out.push({ ...starts.get(from), from, to: (at[k + 1] || lines.length + 1) - 1 }));
  return out;
}

// The names a part calls. Robot calls by words, everything else by `name(`.
const spoken = (s) => s.toLowerCase().replace(/[\s_]+/g, '');
function calledIn(ext, text) {
  if (ROBOT.test(ext)) return new Set(text.split(/\r?\n/).flatMap(l => l.trim().replace(/^\$\{[^}]+\}\s*=?\s*/, '').split(/\s{2,}|\t/)).filter(Boolean).map(spoken));
  const out = new Set();
  for (const m of text.matchAll(/(?<![\w$])([A-Za-z_]\w*[?!]?)\s*(?:<[\w, ]+>)?\(/g)) out.add(m[1]);
  if (ext === '.rb') for (const m of text.matchAll(/(?:^|[\s.(])([a-z_]\w*[?!]?)(?=\s|$)/gm)) out.add(m[1]);
  // A fixture is called by naming it as a parameter.
  if (ext === '.py') for (const m of text.matchAll(/def\s+\w+\s*\(([^)]*)\)/g)) for (const p of m[1].split(',')) out.add(p.trim().split(/[:=\s]/)[0]);
  return out;
}

/**
 * Who calls what: for every test, the helpers it reaches (through others too). A helper
 * whose name several files define is reached by whoever calls the name, and `sure` is false.
 * files: [{ path, text }] → { parts: Map path → parts, reach(path, part) → Map helperId → sure, helpers: Map helperId → { path, part, name } }
 */
function callsOf(files) {
  const parts = new Map(), helpers = new Map(), byName = new Map(), calls = new Map();
  const keyOf = (ext, name) => (ROBOT.test(ext) ? spoken(name) : name);
  for (const f of files) {
    const ext = extOf(f.path), lines = f.text.split(/\r?\n/), mine = partsOf(f.path, f.text);
    parts.set(f.path, mine);
    for (const p of mine) {
      const id = `${f.path}:${p.from}`;
      // The first line names the part itself; what it is given there is called all the same.
      calls.set(id, calledIn(ext, lines.slice(p.from - 1, p.to).join('\n')));
      if (p.kind === 'helper') { calls.get(id).delete(p.name); const key = keyOf(ext, p.name); helpers.set(id, { path: f.path, part: p, name: p.name }); if (!byName.has(key)) byName.set(key, []); byName.get(key).push(id); }
    }
  }
  const memo = new Map();
  const reach = (path, part) => {
    const start = `${path}:${part.from}`;
    if (memo.has(start)) return memo.get(start);
    const seen = new Map(), queue = [[start, true]];
    while (queue.length) {
      const [id, sure] = queue.pop();
      for (const name of calls.get(id) || []) {
        const found = byName.get(name) || [];
        for (const h of found) {
          const certain = sure && found.length === 1;
          if (seen.has(h) && (seen.get(h) || !certain)) continue;
          seen.set(h, certain); queue.push([h, certain]);
        }
      }
    }
    memo.set(start, seen);
    return seen;
  };
  return { parts, helpers, reach };
}

/**
 * What the names of the code stand for: name → [{ path, line, text }], each text what the name
 * is given or, for a helper, what its body holds. files: [{ path, text }], data: [[path, text]].
 */
function definitionsOf(files, data = []) {
  const out = new Map();
  const add = (name, d) => { if (NOT_A_NAME.has(name)) return; let l = out.get(name); if (!l) out.set(name, l = []); if (l.length < 60) l.push({ ...d, text: d.text.slice(0, 900) }); };
  const GIVEN = /^(?:(?:export|default|public|private|protected|internal|static|final|readonly|const|let|var|val|def|override|async|get|declare)\s+)*(?:(?:[A-Za-z_][\w.]*(?:<[^=;]*>)?(?:\[\])?\??)\s+)?(?:this\.|self\.|cls\.)?["'`]?([A-Za-z_$][\w$]*)["'`]?\s*(?::\s*[A-Za-z_][\w<>[\]., |]*?)?\s*(?:=>|=(?![=>])|:(?!:))\s*(\S.*)$/;
  for (const f of files) {
    const ext = extOf(f.path), lines = f.text.split(/\r?\n/);
    for (const p of partsOf(f.path, f.text)) if (p.kind === 'helper') add(ROBOT.test(ext) ? spoken(p.name) : p.name, { path: f.path, line: p.from, text: lines.slice(p.from - 1, Math.min(p.to, p.from + 24)).join('\n'), body: true });
    lines.forEach((raw, i) => {
      const line = raw.trim();
      if (!line || line.length > 2000 || commentLine(line) || importLine(line)) return;
      const at = { path: f.path, line: i + 1 };
      let m;
      if (/^(?:@(?:FindBy|FindBys|FindAll|iOS\w+|Android\w+)\b|\[FindsBy\b)/.test(line)) { const whole = lines.slice(i, i + 6).map(l => l.trim()).join(' '); if ((m = whole.match(/\b(\w+)\s*(?:;|\{\s*get)/))) add(m[1], { ...at, text: whole.slice(0, whole.indexOf(m[0]) + m[0].length) }); return; }
      if (ROBOT.test(ext)) { if ((m = raw.match(/^[$@&]\{\s*([\w ]+?)\s*\}\s*=?(?:\s{2,}|\t)(.+)$/))) add(m[1], { ...at, text: `"${m[2].replace(/"/g, ' ')}"` }); return; }
      if (ext === '.rb' && (m = line.match(/^(?:element|elements|section|sections)\s+:(\w+)\s*,\s*(.+)$/))) { add(m[1], { ...at, text: m[2] }); return; }
      if (!(m = line.match(GIVEN)) && !(m = line.match(/^(?:self|this)\.(\w+)\s*=\s*(\S.*)$/))) return;
      const opens = /[{([]\s*$/.test(m[2]);
      // What opens an object names its members, each of which has a line of its own.
      if (/^\{\s*$|^\(\)\s*=>\s*\{\s*$|^class\b|^function\b/.test(m[2])) return;
      add(m[1], { ...at, text: opens || /[,+(]\s*$/.test(line) ? statementAt(lines, i, f.path) : m[2] });
    });
  }
  for (const [path, text] of data) text.split(/\r?\n/).slice(0, 20000).forEach((raw, i) => {
    const m = raw.length < 2000 && raw.match(/^\s*["']?[\w.-]*?([A-Za-z_]\w*)["']?\s*[:=]\s*(\S.*)$/);
    if (m && !/^[{[]\s*$/.test(m[2])) add(m[1], { path, line: i + 1, text: /["'`]/.test(m[2]) ? m[2] : `"${m[2]}"` });
  });
  return out;
}

// The lines a line stands in: the heads of the blocks and chains around it, up to `top`.
function headsOf(lines, i, top = 0) {
  const depth = (l) => l.match(/^\s*/)[0].replace(/\t/g, '    ').length;
  const out = [];
  let at = depth(lines[i] || ''), chain = /^\s*\./.test(lines[i] || '');
  for (let k = i - 1; k >= top && i - k < 400 && at > 0; k--) {
    const l = lines[k];
    if (!l.trim() || commentLine(l.trim())) continue;
    // The links of the chain before this one.
    if (chain && depth(l) === at && /^\s*\./.test(l)) { out.push(l); continue; }
    if (depth(l) >= at) continue;
    chain = /^\s*\./.test(l);
    at = depth(l);
    out.push(l);
  }
  return out;
}

// A statement that goes on over several lines, from the line it starts on: up to the line
// that ends it, or to the next link of a chain that is an assertion of its own.
function statementAt(lines, i, path = '') {
  let text = lines[i].trim();
  const open = (t) => [...t.replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, '')].reduce((n, c) => n + (c === '(' || c === '[' || c === '{' ? 1 : c === ')' || c === ']' || c === '}' ? -1 : 0), 0);
  let depth = open(text);
  for (let k = i + 1; k < Math.min(i + 12, lines.length); k++) {
    const next = lines[k].trim();
    const goesOn = depth > 0 || /^\.(?:not\b|to[A-Z]\w*|to\.|resolves|rejects|is[A-Z]|contains|has[A-Z]|matches|startsWith|endsWith|doesNot)/.test(next);
    if (!goesOn || (depth <= 0 && isAssertion(next, path))) break;
    text += ` ${next}`; depth += open(next);
  }
  return text.slice(0, 2000);
}

return { CODE_FILE, SKIPPED_FOLDER, isAssertion, isAction, isStateWait, isRequestWait, isWait, onlyLooks, otherKind, testsInCode, partsOf, callsOf, definitionsOf, headsOf, statementAt };
})();

const { literalsOf, between, readLines, readLine, placeCode, differsFromSaid, differsFrom, placeOf, otherPlace, interceptsOf, requestsOf, otherRequest, readAction, DOING, doneBy, differsFromAction } = (() => {
// FROZEN: the live checker's strength.js, as it was on 2026-12-04 (commit 3e3c9744b2533ce46eeb9df7b7409b6f050e183e).
// The checker (../account.js) runs this account beside its own and adds what this one asks and
// it does not: the new account asks at least what this one asks. Do not change this file except
// to keep it running.

// Does a step do what the line of code it stands for does, and as strictly? Read from the two
// texts and from what the names in the line stand for, by the checker on the person's own
// computer (check.mjs). It says something only when it is plain: an exact comparison that
// became a part of one, a text that became "is shown", another value or another element than
// the one in the code, the opposite of what the code says. What it cannot read it lets pass:
// it finds carelessness, it proves nothing.
// Pure, and it imports nothing.

const norm = (s) => String(s).replace(/\\(['"`\\/])/g, '$1').replace(/\s+/g, ' ').trim().toLowerCase();
// The texts and numbers written in a piece of code: "Saved", 42, /saved/i. A text with
// variables in it gives its fixed parts, which are only parts of a value.
function literals(code) {
  const out = [];
  // A key is no value: errors["locked_out"], data.get('user').
  const plain = code.replace(/(?<=[\w)\]])\[\s*(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1\s*\]/g, '[]').replace(/\.(?:get|getString|get_string|t|getProperty)\(\s*(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1\s*\)/g, '.get()');
  const rest = plain.replace(/(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1/g, (_, q, t) => {
    const parts = q === '`' ? t.split(/\$\{[^}]*\}/) : /%[sd]|\{\w*\}/.test(t) ? t.split(/%[sd]|\{\w*\}/) : [t];
    for (const part of parts) if (norm(part)) out.push({ text: norm(part), part: parts.length > 1 });
    return ' "" ';
  }).replace(/\/((?:\\.|[^/\\\n])+)\/[dgimsuy]*(?=[\s,).;]|$)/g, (_, t) => { out.push({ text: norm(t), part: false, pattern: true }); return ' '; });
  for (const m of rest.matchAll(/(?<![\w.$])-?\d+(?:\.\d+)?(?![\w.])/g)) out.push({ text: m[0], part: false, number: true });
  return out;
}
const literalsOf = (code) => literals(code).map(l => l.text);
// Every text in quotation marks, whatever it is for.
const stringsOf = (code) => [...code.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map(m => m[2].replace(/\$\{[^}]*\}/g, ' '));
const namesIn = (code) => new Set([...code.replace(/(['"])(?:\\.|(?!\1)[^\\\n\r])*\1/g, ' ').matchAll(/[A-Za-z_$][\w$]*/g)].map(m => m[0]));
// Joined texts ("a" + name) are parts of a value too.
const joined = (code) => /(['"`])\s*\+|\+\s*(['"`])|%\s*\(|\.format\(|\bf["']|\$"/.test(code);

// What is between the parentheses that open at `from`.
function between(code, from) {
  let depth = 0, quoteChar = null;
  for (let i = from; i < code.length; i++) {
    const c = code[i];
    if (quoteChar) { if (c === '\\') i++; else if (c === quoteChar) quoteChar = null; continue; }
    if (c === '"' || c === "'" || c === '`') quoteChar = c;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return code.slice(from + 1, i);
  }
  return code.slice(from + 1);
}

// want: what kind of statement; value: the code of what it compares with. `whole`: what it
// looks at stands in there too (assert a == "x").
const SAYS = (want, value = '', not = false, more = {}) => ({ want, not, literals: literalsOf(value), value, ...more });
const EXPECT = [
  [/^toHaveText|^toHaveExactText|^toHaveElementText$/, 'exact'], [/^toContainText|^toHaveTextContaining|^toContain$|^toInclude|^toContainEqual|^toHaveElementTextContaining/, 'contains'],
  [/^toBe$|^toEqual|^toStrictEqual|^toBeEquivalentTo/, 'equal'], [/^toMatch$|^toMatchText/, 'pattern'],
  [/^toBeAttached|^toExist|^toBePresent|^toBeInTheDocument/, 'there'], [/^toBeVisible|^toBeDisplayed|^toBeInViewport/, 'shown'], [/^toBeHidden/, 'hidden'],
  [/^toHaveCount|^toHaveLength|^toBeElementsArrayOfSize/, 'count'], [/^toHaveValue|^toHaveInputValue/, 'exact'], [/^toHaveURL|^toHaveUrl$/, 'exact'], [/^toHaveUrlContaining/, 'contains'], [/^toHaveTitle/, 'exact'],
  [/^toBeEnabled/, 'enabled'], [/^toBeDisabled/, 'disabled'], [/^toBeChecked|^toBeSelected/, 'ticked'],
  [/^toBeGreaterThan|^toBeLessThan|^toBeCloseTo/, 'number'], [/^toHaveAttribute|^toHaveProp|^toHaveClass|^toHaveCSS|^toHaveId/, 'attribute'],
];
const SHOULD = [
  [/^have\.text$|^have\.value$|^eq$|^equal$|^eql$|^equals$|^deep\.equal$|^have\.html$/, 'exact'], [/^contain(?:\.text)?$|^include(?:\.text)?$|^include$/, 'contains'], [/^match$/, 'pattern'],
  [/^exist$/, 'there'], [/^be\.visible$/, 'shown'], [/^not\.exist$|^not\.be\.visible$|^be\.hidden$/, 'hidden'], [/^have\.length$|^have\.lengthOf$/, 'count'],
  [/^be\.(?:enabled|not\.disabled)$|^not\.be\.disabled$/, 'enabled'], [/^be\.disabled$|^not\.be\.enabled$/, 'disabled'], [/^be\.checked$|^be\.selected$/, 'ticked'], [/^have\.(?:attr|class|css|prop|id|data)$/, 'attribute'],
  [/^(?:be\.(?:gt|gte|lt|lte|greaterThan|lessThan|above|below|at\.least|at\.most)|have\.length\.(?:gt|gte|lt|lte|greaterThan|lessThan|at\.least|at\.most|above|below))$/, 'number'],
];
const of = (list, name) => (list.find(([re]) => re.test(name)) || [])[1] || null;

const ADDRESS = /\b(?:url|URL|Url|currentUrl|current_url|getCurrentUrl|pathname|href|location)\b|toHaveURL|toHaveUrl|to_have_url|cy\.(?:url|location)\(|getUrl\(|Location Should/;
const about = (line) => (/pathname/.test(line) ? { about: 'path' } : /toHaveURL|toHaveUrl|to_have_url|cy\.url\(|cy\.location\(|current_url\b|[cC]urrentUrl\b|\bgetUrl\(|page\.url\(|browser\.getUrl|driver\.(?:url|Url)\b|^Location Should|\.url\(\)/.test(line) ? { about: 'address' } : /toHaveTitle|to_have_title|cy\.title\(|driver\.(?:title|Title)\b|getTitle\(|page\.title\(|^Title Should/.test(line) ? { about: 'title' } : {});

/** Everything a statement says: [{ want, not, literals, value, about? }]. Empty when it cannot be read from the line alone. */
function readLines(code) {
  const line = String(code).trim();
  // Cypress: .should("have.text", "x").and("be.visible"): each link of the chain says something.
  const links = [...line.matchAll(/\.(?:should|and)\(\s*(['"])([^'"]+)\1\s*(,?)/g)];
  if (links.length) {
    const out = [];
    for (const m of links) {
      const not = /^not\./.test(m[2]), name = m[2];
      const want = of(SHOULD, name) || (not ? of(SHOULD, name.slice(4)) : null);
      if (!want) continue;
      const args = between(line, m.index + m[0].indexOf('('));
      // .should("have.attr", "href", "/cart"): the value is the last one.
      out.push(SAYS(want, args.slice(args.indexOf(m[2]) + m[2].length + 1), not && want !== 'hidden' && want !== 'enabled' && want !== 'disabled', about(line)));
    }
    return out;
  }
  // Python: assert "a" in x and "b" in y: each part by itself.
  if (/^assert\s/.test(line) && /\sand\s/.test(line) && !/\sor\s/.test(line)) return line.replace(/^assert\s+/, '').split(/\sand\s(?=(?:[^'"]*(['"])[^'"]*\1)*[^'"]*$)/).filter(x => x && x.length > 1).map(x => `assert ${x.trim().replace(/^\((.*)\)$/, '$1')}`).flatMap((x) => { const one = readOne(x); return one ? [{ ...about(x), ...one }] : []; });
  const one = readOne(line);
  return one ? [{ ...about(line), ...one }] : [];
}
/** The first thing it says, or null. */
const readLine = (code) => readLines(code)[0] || null;

function readOne(line) {
  let m;
  // A wait that says something of the page: EC.url_contains("x"), urlToBe("x"), page.waitForURL("x").
  if ((m = line.match(/\b(url_contains|urlContains|UrlContains|url_to_be|urlToBe|UrlToBe|url_matches|urlMatches|UrlMatches|title_is|titleIs|TitleIs|title_contains|titleContains|TitleContains|waitForURL|wait_for_url|waitForUrl)\s*\(/))) {
    const name = m[1].toLowerCase().replace(/_/g, ''), value = between(line, m.index + m[0].length - 1);
    const pattern = /^\s*(?:\/(?!\/)|new RegExp|re\.compile|Pattern\.)/.test(value) || /\*/.test(stringsOf(value)[0] || '');
    return SAYS(/matches/.test(name) || pattern ? 'pattern' : /contains/.test(name) ? 'contains' : 'exact', value, false, { about: /title/.test(name) ? 'title' : 'address', wait: true });
  }
  if ((m = line.match(/\b(text_to_be_present_in_element(?:_value)?|textToBePresentInElement(?:Located|Value)?|TextToBePresentInElement(?:Located|Value)?|textToBe)\s*\(/))) {
    const value = between(line, m.index + m[0].length - 1).replace(/\(\s*By\.\w+\s*,\s*(['"])(?:\\.|(?!\1)[^\\\n\r])*\1\s*\)|By\.\w+\(\s*(['"])(?:\\.|(?!\2)[^\\\n\r])*\2\s*\)/g, '');
    return SAYS(m[1] === 'textToBe' ? 'exact' : 'contains', value, false, { wait: true });
  }
  if (/\binvisibility_of\w*\s*\(|\binvisibilityOf\w*\s*\(|\bInvisibilityOf\w*\s*\(|state:\s*['"](?:hidden|detached)|state\s*=\s*['"](?:hidden|detached)|\breverse:\s*true/.test(line)) return SAYS('hidden', '', false, { wait: true });
  // Chai: expect(x).to.equal("x"), expect(x).to.include("x")
  if ((m = line.match(/\.(not\.)?to\.(not\.)?(?:be\.|have\.|deep\.)?(equal|eq|eql|equals|include|includes|contain|contains|match|text|value|lengthOf|length|visible|exist|true|false|empty|above|below|greaterThan|lessThan|within|closeTo)\b(\()?/))) {
    const want = { equal: 'equal', eq: 'equal', eql: 'equal', equals: 'equal', text: 'exact', value: 'exact', include: 'contains', includes: 'contains', contain: 'contains', contains: 'contains', match: 'pattern', lengthOf: 'count', length: 'count', visible: 'shown', exist: 'there', above: 'number', below: 'number', greaterThan: 'number', lessThan: 'number' }[m[3]];
    if (!want) return null;
    return SAYS(want, m[4] ? between(line, m.index + m[0].length - 1) : '', !!(m[1] || m[2]));
  }
  // Playwright, Jest, WebdriverIO: expect(x).not.toHaveText("x")
  if ((m = [...line.matchAll(/\.(not\.|not_)?(to[A-Z]\w*|to_[a-z_]+)\s*\(/g)].pop())) {
    const name = m[2].replace(/_([a-z])/g, (_, c) => c.toUpperCase()).replace(/Url$/, 'URL');
    const want = of(EXPECT, name.replace(/^toNot/, 'to'));
    if (!want) return null;
    const value = between(line, m.index + m[0].length - 1), not = !!m[1] || /^to_?not/i.test(m[2]);
    // toHaveText(/x/) is a pattern, toHaveText(["a", "b"]) the texts of a list.
    const pattern = /^\s*(?:\/|new RegExp|re\.compile)/.test(value);
    if ((want === 'shown' || want === 'there') && not) return SAYS('hidden');
    if (want === 'hidden' && not) return SAYS('shown');
    return SAYS(pattern ? 'pattern' : want, want === 'attribute' ? value.slice(value.indexOf(',') + 1) : value, not);
  }
  // Java, C#, Python's unittest: assertEquals(a, "x"), Assert.AreEqual("x", a), assertTrue(a.contains("x"))
  if ((m = line.match(/\b(?:assert|Assert\.|softAssert\.|softly\.|self\.assert|assert\.)_?(?:that\w*)?(AreEqual|AreNotEqual|Equals?|NotEquals?|Equal|NotEqual|strictEqual|equal|deepEqual|True|False|IsTrue|IsFalse|isTrue|isFalse|ok|In|NotIn|Contains|contains|DoesNotContain|include|match|Regex|StringContains)\s*\(/))) {
    const name = m[1].toLowerCase(), value = between(line, m.index + m[0].length - 1);
    // A text of three or more may be what is said when it fails.
    const loose = { any: true, whole: true };
    if (/^(?:areequal|equals?|equal|strictequal|deepequal)$/.test(name)) return SAYS('equal', value, false, loose);
    if (/^(?:arenotequal|notequals?|notequal)$/.test(name)) return SAYS('equal', value, true, loose);
    if (/^(?:in|contains|stringcontains|include)$/.test(name)) return SAYS('contains', value, false, loose);
    if (/^(?:notin|doesnotcontain)$/.test(name)) return SAYS('contains', value, true, loose);
    if (/^(?:match|regex)$/.test(name)) return SAYS('pattern', value, false, loose);
    const yes = /^(?:true|istrue|ok)$/.test(name);
    if (/\.(?:contains|includes|include|Contains)\(/.test(value)) return SAYS('contains', value, !yes, loose);
    if (/\.(?:equals|Equals|equalsIgnoreCase)\(|===?/.test(value)) return SAYS('equal', value, !yes, loose);
    if (/\.(?:matches|match)\(/.test(value)) return SAYS('pattern', value, !yes, loose);
    if (/(?:isDisplayed|is_displayed|isVisible|is_visible|Displayed|exists)\b/.test(value)) return SAYS(yes !== /^\s*!/.test(value) ? 'shown' : 'hidden');
    if (/(?:isEnabled|is_enabled)\b/.test(value)) return SAYS(yes !== /^\s*!/.test(value) ? 'enabled' : 'disabled');
    if (/(?:isSelected|is_selected|isChecked|is_checked)\b/.test(value)) return yes ? SAYS('ticked') : null;
    return null;
  }
  // AssertJ, FluentAssertions, NUnit: assertThat(a).isEqualTo("x"), Assert.That(a, Is.EqualTo("x"))
  if ((m = line.match(/\.?\b(isEqualTo|isNotEqualTo|EqualTo|contains|doesNotContain|Contain|Be|isEqualToIgnoringCase|matches|startsWith|endsWith)\s*\(/)) && /assertThat|Assert\.That|\.Should\(\)|should/.test(line)) {
    const name = m[1], value = between(line, m.index + m[0].length - 1);
    if (/^(?:isEqualTo|EqualTo|Be|isEqualToIgnoringCase)$/.test(name)) return SAYS('equal', value, /Is\.Not\./.test(line), { any: true });
    if (name === 'isNotEqualTo') return SAYS('equal', value, true, { any: true });
    if (/^(?:contains|Contain)$/.test(name)) return SAYS('contains', value, /Does\.Not\./.test(line), { any: true });
    if (name === 'doesNotContain') return SAYS('contains', value, true, { any: true });
    return SAYS(name === 'matches' ? 'pattern' : 'contains', value, false, { any: true });
  }
  // Python: assert a == "x", assert "x" in a, assert not a.is_displayed()
  if ((m = line.match(/^assert\s+(.+)$/))) {
    const value = m[1].replace(/,\s*f?(['"])(?:\\.|(?!\1)[^\\\n\r])*\1\s*$/, '');
    const whole = { whole: true };
    if (/\bnot in\b/.test(value) || /^not\s.*\sin\s/.test(value)) return SAYS('contains', value, true, whole);
    if (/(?:^|\s)in\s/.test(value)) return SAYS('contains', value, false, whole);
    if (/!=/.test(value)) return SAYS('equal', value, true, whole);
    if (/==/.test(value)) return SAYS('equal', value, false, whole);
    if (/(?:is_displayed|is_visible)\(/.test(value)) return SAYS(/^not\b/.test(value) ? 'hidden' : 'shown');
    return null;
  }
  // Robot Framework
  if ((m = line.match(/^(?:\$\{\w+\}\s*=?\s+)?(Element Should Contain|Element Text Should Be|Page Should Contain Element|Page Should Not Contain Element|Page Should Contain|Page Should Not Contain|Element Should Be Visible|Element Should Not Be Visible|Location Should Be|Location Should Contain|Title Should Be|Should Be Equal(?: As \w+)?|Should Contain|Should Not Contain|Textfield Value Should Be)\s{2,}(.*)$/i))) {
    const name = m[1].toLowerCase(), value = m[2].split(/\s{2,}|\t/).filter(Boolean).pop() || '';
    const want = /not be visible|not contain element/.test(name) ? 'hidden' : /be visible|contain element/.test(name) ? 'shown' : /contain/.test(name) ? 'contains' : 'equal';
    return { want, not: /not contain$/.test(name), literals: /shown|hidden/.test(want) || /^\$\{/.test(value) ? [] : [norm(value)], value: '' };
  }
  // cy.contains("Saved") and nothing done with it: it is there.
  if (/^(?:return\s+)?cy\.(?:contains|find(?:All)?By\w+)\s*\(|^(?:return\s+)?cy\..*\)\s*\.contains\s*\(/.test(line) && !/\.(?:click|type|check|select|trigger|should|and|then|invoke|within|each|as)\s*\(/.test(line)) {
    // The text it looks for: the last thing in its last call, when it is written there.
    const at = line.search(/\.(?:contains|find(?:All)?By\w+)\s*\((?![^]*\.(?:contains|find(?:All)?By\w+)\s*\()/), args = between(line, line.indexOf('(', at));
    const text = args.trim().match(/(?:^|,\s*)(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"|`((?:\\.|[^`\\$])*)`)$/);
    return SAYS('there', '', false, { wait: true, looksFor: text ? norm((text[1] ?? text[2] ?? text[3]).replace(/\\(.)/g, '$1')) : '' });
  }
  return null;
}

// ── What a step says ─────────────────────────────────────────────────────────

const VARIABLE = /\$\{([\w.]+)\}|\{\{\s*([A-Za-z_]\w*)\s*\}\}/;
/**
 * What a text of the file can come out as: { texts, open }. `open`: something in it is only
 * known when the test runs. values(name): the texts a name is given anywhere in the file.
 */
function comesOutAs(text, values, depth = 0) {
  const t = String(text), m = t.match(VARIABLE);
  if (!m) return { texts: [norm(t)], open: false };
  const known = depth > 4 ? null : values(m[1] ?? m[2], m[1] == null);
  // The site's address is everywhere the same: what is compared is what comes after it.
  if (m[2] && /^BASE_URL$|_URL$/.test(m[2])) {
    // (With the path the site's address has, when it has one.)
    const own = values(m[2], true); let under = '';
    try { under = own && own.length === 1 ? new URL(String(own[0])).pathname.replace(/\/+$/, '') : ''; } catch { under = ''; }
    const rest = t.slice(m.index + m[0].length);
    const plain = comesOutAs(t.replace(m[0], 'https://site'), values, depth + 1);
    if (!under || rest.startsWith(under)) return plain;
    const whole = comesOutAs(t.replace(m[0], () => `https://site${under}`), values, depth + 1);
    return { texts: [...plain.texts, ...whole.texts], open: plain.open || whole.open };
  }
  if (!known || !known.length) { const rest = t.split(m[0]).map(x => x.trim()).filter(Boolean); return { texts: rest.length ? rest.flatMap(r => comesOutAs(r, values, depth + 1).texts) : [], open: true }; }
  const out = { texts: [], open: false };
  for (const v of known.slice(0, 60)) { const one = comesOutAs(t.replace(m[0], () => v), values, depth + 1); out.texts.push(...one.texts); out.open = out.open || one.open; if (out.texts.length > 400) break; }
  return out;
}
const textsIn = (v) => (v == null ? [] : typeof v === 'object' ? Object.values(v).flatMap(textsIn) : [v]);
const EXPECTED = ['is', 'isNot', 'contains', 'notContains', 'matches', 'equalsNumber', 'moreThan', 'atLeast', 'lessThan', 'atMost', 'text', 'exactly', 'every', 'some', 'none', 'count', 'status', 'answer', 'sent', 'address', 'name', 'present', 'waitForAddress', 'says', 'rows', 'cells'];
const PLACES = ['on', 'items', 'of', 'click', 'doubleClick', 'rightClick', 'hover', 'into', 'from', 'tick', 'untick', 'drag', 'to', 'in', 'ifShown', 'ifNotShown', 'whileShown'];
const LOOSE = ['contains', 'notContains', 'matches', 'atLeast', 'atMost', 'moreThan', 'lessThan'];
const STANDS_FOR_SHOWN = new Set(['inView', 'shown', 'textOnPage', 'ticked', 'focused']);
const ABSENT = (s) => s.check === 'notShown' || s.check === 'textNotOnPage' || s.check === 'noRequest' || (s.check === 'count' && (s.is === 0 || s.atMost === 0)) || (s.check === 'text' && (s.notContains != null || s.empty === true)) || (s.check === 'attribute' && s.present === false) || s.check === 'notTicked' || s.check === 'notFocused';
const NOTHING = { values: () => null, names: () => null, member: () => null };
const path = (t) => t.replace(/^https?:\/\/[^/?#]*/, '').replace(/^\/+|\/+$/g, '');
const BARE = new Set(['true', 'false', 'null', 'undefined', 'none']);
// (What stands between these quotation marks stays on the person's computer: it holds none itself.)
const said1 = (t, n = 60) => `“${String(t).replace(/[“”]/g, '"').slice(0, n)}”`;
const short = (list) => list.slice(0, 2).map(t => said1(t, 40)).join(' and ');

// A text in a call that finds an element is where it looks, and nothing it compares with.
const FINDS = /(?:By\.\w+\s*[,(]\s*|\bfind_?[eE]lements?\([^)'"`]*|\blocator\(\s*|querySelector\w*\(\s*|[gG]etBy\w+\(\s*|get_by_\w+\([^)'"`]*|\$\$?\(\s*|\.find\(\s*|[xX]path\(\s*|\bcy\.get\(\s*|getAttribute\(\s*|get_attribute\(\s*)$/;
const textsOf = (code, put) => code.replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, (m, q, at) => put(m, FINDS.test(code.slice(Math.max(0, at - 80), at))));
const withoutPlaces = (code) => textsOf(code, (m, place) => (place ? ' ' : m));
/** A statement without what it compares with: what is left says which element it is about. */
function placeCode(text) {
  return readLines(text).reduce((t, s) => (!s.value ? t : s.whole ? t.replace(s.value, () => textsOf(s.value, (m, place) => (place ? m : ' '))) : t.replace(s.value, ' ')), text);
}
// The texts a line compares with: written in it, or given to the name that stands in it.
function valuesOf(said, env) {
  const own = literals(said.whole ? withoutPlaces(said.value) : said.value || '').filter(l => l.text.length > 0 && !BARE.has(l.text));
  if (!said.value) return said.literals.filter(l => l.length > 0).map(text => ({ text, part: false }));
  if (own.length) { const parts = joined(said.value); return own.map(l => ({ ...l, part: l.part || parts })); }
  // messages["locked"], messages.locked: what that entry is given.
  const key = said.value.match(/\w\s*\[\s*(['"])([\w-]+)\1\s*\]/);
  if (key) { const one = new Set((env.member(key[2]) || []).map(d => d.text.trim().replace(/[;,]$/, '')).filter(t => /^(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1$/.test(t) && !/\$\{/.test(t))); return one.size === 1 ? literals([...one][0]) : []; }
  const name = said.value.trim().replace(/^[,\s]+/, '').match(/^(?:[\w$]+\.)*([A-Za-z_$][\w$]*)\)?\s*(?:,.*)?$/);
  const given = name ? env.names(name[1]) : null;
  const plain = (given || []).map(d => d.text.trim().replace(/[;,]$/, '')).filter(t => /^(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1$/.test(t) && !/\$\{/.test(t));
  // Given in several places: any of them.
  return given && plain.length && plain.length === given.length && new Set(plain).size === 1 ? literals(plain[0]) : [];
}

/**
 * How a check differs from one thing its line says, in words, or null.
 * `step` is the step as the file writes it; env: { values(name), names(name) }.
 */
function differsFromSaid(said, step, env = NOTHING) {
  const { want, not } = said;
  const c = step.check, WAITS = step.waitForAddress != null;
  if (c == null && !WAITS) return null;
  // Either this or that: one of them says it.
  if (c === 'anyOf') { const all = (Array.isArray(step.checks) ? step.checks : []).map(one => differsFromSaid(said, one, env)); return all.length && all.every(Boolean) ? all[0] : null; }
  const all = EXPECTED.filter(k => step[k] != null).flatMap(k => textsIn(step[k])).map(t => comesOutAs(t, env.values));
  const expected = all.flatMap(e => e.texts), open = all.some(e => e.open);
  const places = PLACES.filter(k => step[k] != null && typeof step[k] === 'object').flatMap(k => textsIn(step[k])).flatMap(t => comesOutAs(t, env.values).texts);
  // Where the page is, what its title is.
  if (said.about === 'address' || said.about === 'path') {
    if (c !== 'address' && !WAITS && c !== 'request' && c !== 'attribute') return `the code looks at the page's address, the check at something else`;
    if (said.about === 'path' && c === 'address' && step.part !== 'path' && step.matches == null && (want === 'exact' || want === 'equal' || want === 'contains') && !not) return 'the code compares the path alone: add "part": "path"';
  } else if (said.about === 'title' && c !== 'title') return 'the code looks at the page\'s title, the check at something else';
  // Is it there, or is it not?
  if (want === 'hidden') return ABSENT(step) ? null : 'the code says that it is not there, the check says that it is';
  if (want === 'shown' || want === 'there') {
    if (ABSENT(step)) return 'the code says that it is there, the check says that it is not';
    // What it looks for is named, by the check or by how the check finds its element.
    if (said.looksFor && !open && ![...expected, ...places].some(t => t.includes(said.looksFor)) && !PLACES.some(k => step[k] != null && textsIn(step[k]).some(t => comesOutAs(t, env.values).open))) return `the code looks for ${said1(said.looksFor)}, the check does not`;
    if (c === 'accessible' || c === 'looksSame') return `the code says that it is ${want}, the check is "${c}"`;
    // A list and a count take what is hidden along; a text is compared whether it is shown or not.
    if (want === 'shown' && (c === 'list' || (c === 'count' && !/"visible":true/.test(JSON.stringify(step.on || {}))))) return `the code says that it is shown, a ${c} takes hidden ones along (each of them is shown: { "check": "shown", "on": …, "each": true })`;
    if (want === 'shown' && c !== 'count' && !STANDS_FOR_SHOWN.has(c)) return `the code says that it is shown, the check is "${c || 'waitForAddress'}" (write a check "shown" as well)`;
    return null;
  }
  if (want === 'enabled' || want === 'disabled') return c === want || (c === 'attribute' && /disabled/.test(String(step.name))) ? null : `the code says ${want}, the check is "${c}"`;
  if (want === 'ticked') return c === 'ticked' || (not && c === 'notTicked') || c === 'attribute' || c === 'value' ? null : `the code says ticked, the check is "${c}"`;
  // The opposite of what the code says.
  const negative = step.isNot != null || step.notContains != null || ABSENT(step) || step.present === false || step.empty === false;
  if (not && !negative && ['text', 'value', 'attribute', 'class', 'address', 'title', 'textOnPage', 'count'].includes(c) && (step.is != null || step.contains != null || c === 'textOnPage')) return 'the code says "not", the check does not';
  if (!not && (step.isNot != null || step.notContains != null || c === 'textNotOnPage') && !said.literals.includes('false') && !(want === 'equal' && /!==?/.test(said.value || ''))) return 'the check says "not", the code does not';
  const values = valuesOf(said, env), texts = values.map(v => v.text);
  // A comparison that has become "it is there". A locator that names the text compares it.
  if (['shown', 'enabled', 'disabled', 'focused', 'accessible', 'looksSame'].includes(c) && ['exact', 'equal', 'contains', 'pattern', 'count', 'number'].includes(want) && texts.length) {
    if (places.some(p => texts.some(t => p.includes(t)))) return want === 'contains' || want === 'pattern' || (step.on && step.on.exact === true) ? null : c === 'shown' ? 'the code compares the whole text, the check finds a part of it' : null;
    return `the code compares it with a value, the check only says ${c === 'shown' ? 'that it is shown' : c}`;
  }
  // A text is compared, with one that is only known when the code runs.
  if (['shown', 'enabled', 'disabled', 'focused'].includes(c) && ['exact', 'contains', 'pattern'].includes(want) && !texts.length && said.value && /[A-Za-z_]/.test(said.value) && !not && !(step.on && JSON.stringify(step.on).includes('"hasText"')) && !places.some(p => VARIABLE.test(p)) && !/"(?:text|name|hasText)"/.test(JSON.stringify(step.on || {}))) return `the code compares a text, the check only says ${c === 'shown' ? 'that it is shown' : c}`;
  // An empty text is a value.
  if ((want === 'exact' || want === 'equal') && !not && /^[\s,]*(['"`])\1\s*$/.test(said.value || '') && c !== 'list' && step.empty !== true && !(step.is != null && (String(step.is).trim() === '' || comesOutAs(step.is, env.values).open))) return 'the code says that it is empty, the check does not';
  // Exact that has become a part, a pattern, a "more than"; a part that has become the whole.
  if ((want === 'exact' || (want === 'equal' && texts.length > 0)) && !not) {
    const loose = LOOSE.find(k => step[k] != null && !(c === 'count' && (k === 'atLeast' || k === 'atMost') && step.atLeast === step.atMost));
    if (loose && c !== 'list' && c !== 'request' && !(loose === 'matches' && /^\^.*\$$/.test(String(step.matches))) && !(values.length && values.every(v => v.part))) return `the code compares exactly, the check with "${loose}"`;
    if (c === 'textOnPage') return 'the code compares the text of an element, the check looks for it anywhere on the page';
  }
  if (want === 'contains' && !not && step.is != null && ['text', 'value', 'title', 'address', 'attribute'].includes(c) && !(c === 'address' && step.part === 'path') && texts.length) return 'the code looks for a part of it, the check compares the whole with "is"';
  if (want === 'count' && c === 'count' && step.is == null) return 'the code says how many, the check says at least or at most';
  // Another value than the code's.
  const compared = WAITS || ['text', 'value', 'attribute', 'address', 'title', 'textOnPage', 'textNotOnPage', 'count', 'list', 'request'].includes(c);
  if (!texts.length || !compared || step.empty != null || want === 'number' || (c === 'request' && !expected.length)) return null;
  const address = c === 'address' || WAITS;
  const named = (v) => {
    if (want === 'pattern' || v.pattern) { const w = words(v.text); return !w.length || w.some(x => [...expected, ...places].some(e => e.includes(x))); }
    const l = address ? path(v.text) : v.text;
    return [...expected, ...(c === 'shown' || c === 'list' || c === 'textOnPage' ? places : [])].some((e0) => {
      const e = address ? path(e0) : e0;
      if (e === l || (v.number && Number(e) === Number(l))) return true;
      if (address && WAITS) { const bare = e.replace(/\*/g, ''); return l.length > 0 ? (want === 'contains' || v.part ? bare.includes(l) : bare === l) : want === 'contains'; }
      // A part of a longer text of the code, or a part the code looks for in what the check names.
      return l.length > 0 && e.includes(l) && (v.part || want === 'contains' || c === 'list' || c === 'request' || c === 'attribute' || (step.matches != null && want !== 'contains'));
    });
  };
  const missing = values.filter(v => !named(v));
  const enough = said.any ? missing.length < values.length : missing.length === 0;
  if (enough || open) return null;
  return `the code names ${short(missing.map(v => v.text))}, the check ${expected.length ? `${short(expected.filter(e => e !== ''))}` : 'does not'}`;
}
/** How a check differs from its line, in words, or null. */
function differsFrom(code, step, env = NOTHING) {
  if (!step || step.check == null) return null;
  for (const said of readLines(code)) { const how = differsFromSaid(said, step, env); if (how) return how; }
  return null;
}

// ── Which element ────────────────────────────────────────────────────────────

const words = (s) => String(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 2 || /^\d$/.test(w));
// Words every locator is full of: alone they say nothing about which element it is.
const FILLING = new Set('data test testid qa cy id class css xpath div span ul ol li td tr th tbody table section main input button select option form label link text contains normalize space name type role title value placeholder aria and or not the of to in for is nth child first last following sibling parent ancestor self img src href http https www com'.split(' '));
const SYNTAX = new Set('data test testid qa cy id class css xpath contains text normalize space nth child first last and or not the of to in for is'.split(' '));
/** The words a line finds its element by: in it, and behind the names in it. Null when it names none. */
function placeOf(code, env = NOTHING) {
  const out = new Set(), seen = new Set();
  let found = false;
  (function look(text, depth, at) {
    for (const t of stringsOf(text)) for (const w of words(t)) { out.add(w); found = true; }
    for (const m of text.matchAll(/\/((?:\\.|[^/\\\n])+)\/[dgimsuy]*(?=[\s,).;]|$)/g)) for (const w of words(m[1])) out.add(w);
    if (depth > 4) return;
    for (const name of namesIn(text)) {
      if (seen.has(name)) continue;
      seen.add(name);
      const given = env.names(name, at);
      if (given && given.length <= 12) for (const d of given) look(d.text, depth + 1, d);
    }
  })(code, 0, null);
  return found ? out : null;
}
// Every text a locator finds its element by, each by itself: [text, is it words on the page?].
function leaves(l) {
  if (!l || typeof l !== 'object') return [];
  return ['css', 'xpath', 'testId', 'label', 'placeholder', 'text', 'alt', 'title', 'name', 'hasText', 'hasNotText'].filter(k => l[k] != null).map(k => [typeof l[k] === 'object' ? l[k].pattern : l[k], !['css', 'xpath', 'testId'].includes(k)]).concat(['in', 'has', 'hasNot', 'or', 'frame'].flatMap(k => leaves(l[k])));
}
/** Does a step look at another element than its line? In words, or null. `found`: { place, said }: the words the line finds it by, and those of the whole line. */
function otherPlace(found, step, env = NOTHING) {
  if (!found) return null;
  for (const k of PLACES) {
    if (step[k] == null) continue;
    const all = typeof step[k] === 'object' ? leaves(step[k]) : k === 'of' ? [[step[k], false]] : [];
    for (const [leaf, words0] of all) {
      // A text may be the one the line compares with; a selector is only where it looks.
      const place = words0 ? found.said : found.place;
      // What is filled in stands in the code as a variable: only the rest can be compared.
      const filled = new RegExp(VARIABLE.source, 'g'), hasVariable = VARIABLE.test(String(leaf));
      const w = words(String(leaf).replace(filled, ' ')), own = w.filter(x => !FILLING.has(x)), telling = own.length ? own : w.filter(x => !SYNTAX.has(x));
      if (!w.length || (hasVariable && !telling.length)) continue;
      const has = (x) => place.has(x) || (hasVariable && [...place].some(p => p.length > 2 && (x.includes(p) || p.includes(x))));
      // A selector is the code's own, word for word; of a text, a part is enough.
      const fits = !telling.length ? w.some(has) : words0 ? telling.some(has) : telling.every(has);
      if (!fits) return `the step looks at ${said1(leaf)}, which the line and the names in it do not have`;
    }
  }
  return null;
}

// ── Which request a line waits for ───────────────────────────────────────────

const REQUEST_METHOD = /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/i;
// The arguments of a call, commas in quotes and brackets aside.
function argsOf(text) {
  const out = [];
  let depth = 0, from = 0, quoteChar = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoteChar) { if (c === '\\') i++; else if (c === quoteChar) quoteChar = null; continue; }
    if (c === '"' || c === "'" || c === '`') quoteChar = c;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) { out.push(text.slice(from, i).trim()); from = i + 1; }
  }
  return [...out, text.slice(from).trim()].filter(Boolean);
}
// The address a piece of code names, ${…} for what is known only when it runs; null when it cannot be read.
function addressIn(arg, names, depth = 0) {
  const t = String(arg).trim().replace(/;$/, ''), written = t.match(/^(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1$/);
  if (written) return written[2];
  const name = t.match(/^(?:[\w$]+\.){0,6}([A-Za-z_$][\w$]*)$/);
  if (!name || depth > 2) return null;
  const all = new Set((names(name[1]) || []).map(d => addressIn(d.text, names, depth + 1)));
  return all.size === 1 ? [...all][0] : null;
}
/** The requests a file's cy.intercept gives a name: [{ path, as, inside, method, address }]. names(name): what a name of the code is given. */
function interceptsOf(path, lines, names) {
  const out = [];
  lines.forEach((raw, i) => {
    const at = raw.search(/\bcy\.intercept\s*\(/);
    if (at < 0 || /^\s*(?:\/\/|\*)/.test(raw)) return;
    let text = raw.slice(at), end = -1;
    const open = text.indexOf('(');
    // The whole call, and the links of the chain after it.
    for (let k = i + 1; ; k++) {
      const inside = between(text, open);
      end = text.length > open + 1 + inside.length ? open + 1 + inside.length : -1;
      if (k >= lines.length || k > i + 60 || text.length > 12000 || (end >= 0 && !/^\s*\./.test(lines[k]))) break;
      text += `\n${lines[k]}`;
    }
    if (end < 0) return;
    const args = argsOf(text.slice(open + 1, end)), first = addressIn(args[0] || '', () => null);
    let method = args.length > 1 && REQUEST_METHOD.test(first || '') ? first.toUpperCase() : null, target = (method ? args[1] : args[0]) || '';
    const object = target.startsWith('{');
    if (object) {
      const fields = new Map(argsOf(target.slice(1, -1)).map(f => f.match(/^(['"]?)(\w+)\1\s*(?::\s*([^]*))?$/)).filter(Boolean).map(f => [f[2], f[3] ?? f[2]]));
      const own = fields.has('method') ? addressIn(fields.get('method'), names) : null;
      method = REQUEST_METHOD.test(own || '') ? own.toUpperCase() : null;
      target = fields.get('url') ?? fields.get('path') ?? fields.get('pathname') ?? '';
      // Told by more than its address: by a query, a header, a host of its own.
      if (['query', 'headers', 'hostname', 'auth'].some(k => fields.has(k))) target = '';
    }
    const rest = args.slice(method && !object ? 2 : 1).join(',');
    out.push({ path, as: new Set([...text.slice(end).matchAll(/\.as\(\s*(['"`])([^'"`]+)\1/g)].map(x => x[2])), inside: new Set(stringsOf(rest)), method, address: target ? addressIn(target, names) : null });
  });
  return out;
}
/** The requests a line waits for, each as the ways in which it may be meant: [{ name, ways: [{ method, address } | { parts }] }]. Left out: what cannot be read. */
function requestsOf(text, path, intercepts, names) {
  const cy = text.search(/\bcy\.wait\s*\(/);
  if (cy >= 0) {
    return [...between(text, text.indexOf('(', cy)).matchAll(/(['"`])@([\w./-]+)\1/g)].map(([, , name]) => {
      const meant = intercepts.filter(x => x.as.has(name)), own = meant.filter(x => x.path === path);
      const ways = own.length ? own : meant.length ? meant : intercepts.filter(x => x.inside.has(name));
      return { name, ways: ways.every(w => w.address != null) ? ways : [] };
    }).filter(r => r.ways.length);
  }
  const m = text.match(/\.(?:waitFor(?:Response|Request)|(?:expect|wait_for)_(?:response|request))\s*\(/);
  if (!m) return [];
  const call = between(text, m.index + m[0].length - 1), [first = ''] = argsOf(call), address = addressIn(first, names);
  if (address != null) return [{ name: address, ways: [{ method: null, address }] }];
  // A function that looks at the address: the parts it looks for.
  const parts = [...call.matchAll(/url(?:\(\))?\s*\.\s*(?:includes|endsWith|startsWith|endswith|startswith)\(\s*(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1|(['"])((?:\\.|(?!\3)[^\\\n\r])*)\3\s+in\s+\w+\.url\b|\burl(?:\(\))?\s*={2,3}\s*(['"`])((?:\\.|(?!\5)[^\\\n\r])*)\5/g)].map(x => x[2] ?? x[4] ?? x[6]).filter(p => p && !/\$\{/.test(p));
  return parts.length && !/\|\|/.test(call) && !/\sor\s/.test(call) ? [{ name: parts[0], ways: [{ method: null, parts }] }] : [];
}
/** How a check of a request differs from what its line waits for, in words, or null. */
function otherRequest(asked, step, env = NOTHING) {
  const apart = (a) => { const m = a.match(/^(?:https?:\/\/[^/?#]*|\$\{[^}]*\})/); return { host: !!m, path: m ? a.slice(m[0].length) : a }; };
  const said = comesOutAs(String(step.address ?? ''), env.values);
  let why = null;
  for (const way of asked.ways) {
    const address = way.address == null ? null : norm(way.address), code = address == null ? null : apart(address);
    const fits = said.texts.some((t) => {
      if (way.parts) return way.parts.every(p => t.includes(norm(p).replace(/^https?:\/\/[^/?#]*/, '')));
      const own = apart(t);
      if (code.host && !own.host && !said.open) { why ||= `the code waits for ${said1(way.address)}, its host too: the check names none`; return false; }
      if (own.path === code.path) return true;
      // What is known only when it runs is anything: the rest is there, in its order.
      const pieces = code.path.split(/\$\{[^}]*\}/);
      if (pieces.length < 2 && !said.open) return false;
      if (said.open) return pieces.some(p => p.length > 1 && own.path.includes(p)) || own.path.length < 2;
      let at = 0;
      return own.path.startsWith(pieces[0]) && own.path.endsWith(pieces.at(-1)) && pieces.every((p) => { const k = own.path.indexOf(p, at); at = k + p.length; return k >= 0; });
    });
    if (!fits) { why ||= `the code waits for ${said1(way.address ?? way.parts.join(' … '))}, the check for ${said1(step.address ?? '')}: write the address as the code has it`; continue; }
    if (way.method && String(step.method ?? '').toUpperCase() !== way.method) { why = `the code waits for ${way.method}, the check for ${step.method ? said1(step.method) : 'any request'}`; continue; }
    return null;
  }
  return why;
}

// ── What a line does ─────────────────────────────────────────────────────────

const DOES = [
  ['open', /\bcy\.visit\s*\(|\.goto\s*\(|\b(?:driver|browser|webdriver)\.(?:get|url)\s*\(|navigate\(\)\s*\.\s*to\s*\(|\.GoToUrl\s*\(|\bopen\(\s*["'`]https?:|^(?:visit|Open Browser|Go To|New Page)\b/i],
  ['move', /\.(?:goBack|goForward|go_back|go_forward|reload|refresh|back|forward)\s*\(|\bcy\.go\s*\(|^(?:Go Back|Reload)/],
  ['press', /\.press\s*\(|\.(?:type|sendKeys|send_keys|SendKeys)\(\s*(?:['"`]\{[\w+{}]+\}['"`]|Keys?\.\w+)\s*[,)]|keyboard\.(?:press|down|up)\s*\(|^Press Keys?|^Keyboard Key/],
  ['type', /\.(?:fill|type|pressSequentially|sendKeys|send_keys|SendKeys|setValue|addValue|set_value|fill_in)\s*\(|^(?:Input Text|Input Password|Fill Text|Fill Secret|Type Text|fill_in)\b/],
  ['choose', /\.(?:selectOption|select_option|selectByVisibleText|selectByValue|selectByIndex|select_by_visible_text|select_by_value|select_by_index|SelectByText|SelectByValue|select)\s*\(|^(?:Select From List|Select Options)/],
  ['tick', /\.(?:check|uncheck|setChecked|set_checked)\s*\(|^(?:Select Checkbox|Unselect Checkbox|Check Checkbox|Uncheck Checkbox)/],
  ['hover', /\.(?:hover|moveToElement|move_to_element|moveTo)\s*\(|^(?:Mouse Over|Hover)/], ['upload', /\.(?:selectFile|attachFile|setInputFiles|set_input_files|uploadFile)\s*\(/], ['drag', /\.(?:dragTo|drag_to|dragAndDrop|drag_and_drop)\s*\(/],
  ['double', /\.(?:dblclick|doubleClick|double_click)\s*\(/], ['right', /\.(?:rightclick|rightClick|contextClick|context_click)\s*\(/],
  ['click', /\.(?:click|tap|submit)\s*\(|^(?:Click|click_on|click_button|click_link)\b/],
];
// What a step may be, to stand for a line that does this. A custom list is chosen from with clicks.
const DONE_BY = {
  open: ['open', 'reload', 'switchTab', 'back', 'forward', 'newTab'], move: ['reload', 'back', 'forward', 'open'], press: ['press', 'choose'], type: ['type', 'press', 'choose', 'upload', 'setValue'],
  choose: ['choose', 'click', 'tick'], tick: ['tick', 'untick', 'click'], hover: ['hover', 'click', 'scrollTo'], upload: ['upload', 'drag'], drag: ['drag', 'upload'], double: ['doubleClick'], right: ['rightClick'],
  click: ['click', 'choose', 'tick', 'untick', 'press', 'upload', 'hover', 'doubleClick', 'dialog', 'switchTab', 'type', 'drag', 'closeTab', 'submit', 'focus', 'setValue', 'newTab'],
};
/** What a line of code does: { does, value }, or null. */
function readAction(code) {
  for (const [does, re] of DOES) { const m = code.match(re); if (m) { const at = code.indexOf('(', m.index); return { does, value: at < 0 ? '' : between(code, code.indexOf('(', m.index + Math.max(0, m[0].lastIndexOf('(')) - (m[0].endsWith('(') ? 0 : 0))) }; } }
  return null;
}
const DOING = ['focus', 'blur', 'submit', 'scrollTo', 'setValue', 'newTab', 'windowSize', 'setCookie', 'deleteCookies', 'setStorage', 'clearStorage', 'clock', 'clockForward', 'location', 'open', 'reload', 'back', 'forward', 'click', 'doubleClick', 'rightClick', 'hover', 'type', 'choose', 'tick', 'untick', 'press', 'upload', 'drag', 'scroll', 'dialog', 'switchTab', 'closeTab', 'goOffline', 'goOnline'];
const doneBy = (step) => DOING.find(v => step[v] != null) || null;
/** How a step differs from the line it stands for, in words, or null. */
function differsFromAction(code, step, env = NOTHING) {
  const said = readAction(code);
  if (!said) return null;
  const verb = doneBy(step);
  if (!(DONE_BY[said.does] || []).includes(verb)) return `the line does ${said1(said.does)}, the step ${said1(verb || Object.keys(step)[0])}`;
  if (!['type', 'choose', 'open'].includes(said.does) || (said.does === 'choose' && verb !== 'choose')) return null;
  // What is typed, chosen or opened is what the line says.
  const own = literals(said.value).filter(l => l.text && !(l.number && said.does !== 'type')).map(l => ({ ...l, text: l.text.replace(/\{\w+(?:\+\w+)*\}/g, '').trim(), part: l.part || joined(said.value) })).filter(l => l.text && !(l.number && /[,:{]/.test(said.value)));
  const { texts, open } = comesOutAs(step[verb], env.values);
  if (!own.length || open || verb === 'press') return null;
  const address = said.does === 'open';
  // Several options of one list: the same ones, whatever their order.
  if (verb === 'choose' && Array.isArray(step.choose)) {
    const chosen = step.choose.map(x => norm(String(x)));
    return own.every(l => chosen.includes(l.text) || l.part) && (own.length >= chosen.length || /\.\.\.|\w+\s*\)/.test(code)) ? null : `the line chooses ${own.map(l => `“${l.text}”`).join(', ').slice(0, 200)}, the step ${chosen.map(x => `“${x}”`).join(', ').slice(0, 200)}`;
  }
  if (address) { const first = own[0], l = path(first.text.replace(/^[./]*(?=\/)/, '')); return texts.some(e => path(e) === l || (first.part && path(e).includes(l))) ? null : `the line opens ${said1(first.text)}, the step ${said1(step[verb])}`; }
  return own.some(l => texts.some(e => e === l.text || (l.part && e.includes(l.text)) || (l.number && Number(e) === Number(l.text)))) ? null : `the line ${said.does === 'type' ? 'types' : 'chooses'} ${short(own.map(l => l.text))}, the step ${said1(step[verb], 40)}`;
}

return { literalsOf, between, readLines, readLine, placeCode, differsFromSaid, differsFrom, placeOf, otherPlace, interceptsOf, requestsOf, otherRequest, readAction, DOING, doneBy, differsFromAction };
})();

const { KIT, AUTOMATION, meansTest, accountFor, wordsOfTexts, notInCode, secretValues, leaksOf, accountOf } = (() => {
// FROZEN: the live checker's account.js, as it was on 2026-12-04 (commit 3e3c9744b2533ce46eeb9df7b7409b6f050e183e).
// The checker (../account.js) runs this account beside its own and adds what this one asks and
// it does not: the new account asks at least what this one asks. Do not change this file except
// to keep it running. One change was made for that: a list the test goes through is looked for in the first
// 2,000 characters of a line after its leading spaces only (accountFor, "A list the test goes through"): on the whole line
// the pattern backtracks, its time growing with the square of the line's length (measured: 4 s for
// 32,000 spaces; at that rate over an hour for a million).

// Is everything of the code in the file an agent wrote, and is it as strict as the code? Found
// by reading the code's lines (lines.js: no AI, no parser), on the person's own computer
// (check.mjs): the platform never sees the code, so it reads only the account this writes
// into the file. Pure: the files are handed in as [{ path, text, outside? }].
//
//   - A test of the code is in some "from", or in "notConverted".
//   - A line that asserts is cited ("src") by a CHECK of every Replayable test that stands for
//     a test it belongs to: the test it is in, or every test that calls the helper it is in.
//     So is the last thing a test waits for, when nothing is asserted after it.
//   - A line that acts is cited by a step that does it, to the same element, with the same text.
//   - A line that puts data in place, replaces an answer, compares a picture, changes the
//     browser or waits for a request is cited by some step, or left out with a reason.
//   - No check stands for more than a few lines, none is looser than its line or looks at
//     another element without a note that says why, and what it compares with is in the code.
//   - Steps come in the order of their lines; what runs only if something is on the page has a
//     condition in the code; every row and every text a test hands to a helper is in the file.


// What an account is made with: a file that was checked with an older kit is told so.
const KIT = 2;
const LINES_PER_CHECK = 3;          // assertions of one test that one check may stand for
const LEAST_NOTE = 12;              // characters of a note that explains something

const tidyPath = (p) => String(p || '').replace(/\\/g, '/').replace(/^\.\//, '');
const explained = (step) => typeof step.note === 'string' && step.note.trim().length >= LEAST_NOTE;
const AUTOMATION = /\bcy\.|playwright|[sS]elenium|[wW]ebdriver|WebElement|\bBy\.\w+\(|\bpage\.\w+\(|\bdriver\.\w+|\bbrowser\.\w+\(|\bexpect\(|\$\$?\(\s*['"`]|Library\s{2,}Browser|testcafe|puppeteer|capybara|[sS]elenide|Cypress\./;
// Languages and styles in which a call cannot be read off the text.
const UNREADABLE_CALLS = (f) => /\.(?:rb|robot|resource)$/i.test(f.path) || /^\s*@(?:Given|When|Then|And|But)\b|^\s*(?:Given|When|Then)\s*\(|^\s*\[(?:Given|When|Then)\b|@(?:given|when|then|step)\s*\(/m.test(f.text);

// A helper that does it to whatever it is given (click(locator) { waitFor(locator).click() }):
// the line that says to what is the one that counts.
const WRAPPER = /^\s*(?:return\s+)?(?:await\s+)?(?:(?:this\.|self\.)?\w+\(\s*\w+\s*\)|\w+)\s*\.\w+\(\s*\w*\s*(?:,[^)]*)?\)|^\s*(?:return\s+)?(?:await\s+)?(?:this\.|self\.)?(?:page|driver|browser)\.(?:goto|get|url|navigate\(\)\.to)\(\s*\w+\s*[,)]/;

// ── Which test is meant ──────────────────────────────────────────────────────
const plainLetters = (s) => String(s || '').replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();
const VARIABLE = /\$\{[^}]*\}|\{\{[^}]*\}\}|\{\w*\}|%[sdifjo]|<[^>]*>|#\{[^}]*\}/g;
/** Does what a file says about a test ("from") mean this test of the code? */
function meansTest(said, found) {
  const a = plainLetters(said);
  if (!/[^A-Za-z0-9_]/.test(found)) {
    // A name of the language (test_adds, addsProducts): the same name, whatever is before it
    // ("CartTest.addsProducts", "TestCart::test_adds"), or its rows behind it ("test_adds[a]").
    return String(said).replace(/[[(].*$/, '').split(/[^A-Za-z0-9_]+/).filter(Boolean).pop() === found || a === plainLetters(found);
  }
  const fixed = String(found).split(VARIABLE).map(plainLetters);
  if (fixed.length === 1) return a === fixed[0] || (fixed[0].length > 3 && a.endsWith(fixed[0]));
  if (fixed.every(p => !p)) return plainLetters(String(said).replace(VARIABLE, '')) === '' && a !== '';
  // Written with its variables, or as one of the tests it makes.
  if (plainLetters(String(said).replace(VARIABLE, '')) === fixed.join('')) return true;
  let at = 0;
  for (const [i, p] of fixed.entries()) { const k = i === 0 ? (a.endsWith(p) && fixed.length === 1 ? 0 : a.indexOf(p)) : a.indexOf(p, at); if (k < 0) return false; at = k + p.length; }
  return fixed[fixed.length - 1] === '' || a.endsWith(fixed[fixed.length - 1]);
}

// ── What the file cites ──────────────────────────────────────────────────────

// Every step of a list and of what is inside it, the pieces it uses, and the steps that run
// only if something is on the page (with the note of the condition, when it has one).
function stepsIn(list, out = { steps: [], uses: [], conditional: new Map() }, condition = null) {
  for (const s of list || []) {
    if (!s || typeof s !== 'object') continue;
    out.steps.push(s);
    if (condition) out.conditional.set(s, condition);
    if (typeof s.use === 'string') out.uses.push(s.use);
    if (Array.isArray(s.steps)) stepsIn(s.steps, out, s.ifShown || s.ifNotShown || s.ifText || s.whileShown ? s : condition);
  }
  return out;
}
const placesOfStep = (s) => (s.src == null ? [] : [].concat(s.src)).map(x => String(x).match(/^(.+):(\d+)$/)).filter(Boolean).map(m => [tidyPath(m[1]), Number(m[2])]);

// The texts a name of the file is given anywhere in it: {{SETTING}}, and ${parameter} from
// rows, "with", "defaults" and "forEach".
function valuesIn(doc) {
  const settings = new Map(), params = new Map(), alias = new Map();
  const put = (map, name, v, depth = 0) => {
    if (v == null || depth > 4) return;
    if (Array.isArray(v)) { for (const x of v.slice(0, 500)) put(map, name, x, depth + 1); return; }
    if (typeof v === 'object') { for (const [k, x] of Object.entries(v)) put(map, `${name}.${k}`, x, depth + 1); return; }
    let l = map.get(name); if (!l) map.set(name, l = new Set()); if (l.size < 400) l.add(String(v));
  };
  const all = (o) => { for (const [k, v] of Object.entries(o || {})) put(params, k, v); };
  const walk = (steps) => { for (const s of steps || []) { if (!s || typeof s !== 'object') continue; if (s.with) all(s.with); if (s.forEach != null && s.as) { if (Array.isArray(s.forEach)) put(params, s.as, s.forEach); else { const m = String(s.forEach).match(/^\$\{([\w.]+)\}$/); if (m) alias.set(s.as, m[1]); } } if (Array.isArray(s.steps)) walk(s.steps); } };
  for (const x of doc.settings || []) if (x.secret !== true && x.value != null) put(settings, x.name, x.value);
  for (const x of doc.pieces || []) { all(x.defaults); walk(x.steps); }
  for (const x of doc.tests || []) { for (const r of x.rows || []) all(r); walk(x.steps); }
  return (name, setting) => {
    if (setting) return [...(settings.get(name) || [])];
    if (params.has(name)) return [...params.get(name)];
    const [first, ...rest] = name.split('.');
    return alias.has(first) ? [...(params.get([alias.get(first), ...rest].join('.')) || [])] : [];
  };
}
// Where the code decides: what runs only if something is on the page stands in one of these.
const CONDITION = /\b(?:if|elif|elsif|else|unless|switch|case|when|try|catch|except|rescue|while|orElse\w*|ifPresent\w*)\b|\s\?\s|\?\.|&&|\|\||\.catch\(|Run Keyword (?:If|And Ignore|And Return|Unless|And Continue)|\bis_?[vV]isible\(|\bis_?[dD]isplayed\(/;
// What stands above the class a test is in: @Disabled("…") there skips all of it.
const annotationsOfClass = (lines, i) => { for (let k = i; k >= 0 && i - k < 3000; k--) if (/^\s*(?:(?:public|abstract|final|sealed|internal|open)\s+)*class\s+\w+/.test(lines[k])) { const out = [lines[k]]; for (let n = k - 1; n >= 0 && k - n < 12 && /^\s*(?:@|\[|$|\)|"|\/\/|\*)/.test(lines[n]); n--) out.push(lines[n]); return out; } return []; };
const SKIPPED = /\b(?:skip|xit|xtest|xdescribe|Ignore|Ignored|Disabled|fixme|pending|todo|skipIf|skipif)\b/i;
// The settings of a browser that a suite's own configuration makes.
const CONFIG_FILE = /(?:^|\/)(?:playwright|cypress|wdio|nightwatch|testcafe|protractor|codecept)[\w.-]*conf(?:ig)?\.\w+$/i, CONFIG_SETTING = /^\s*["']?(?:retries|timezoneId|locale|geolocation|permissions|httpCredentials|extraHTTPHeaders|userAgent|colorScheme|javaScriptEnabled)["']?\s*:/;
// A helper that only tells, shows or waits: what it is handed is not what a test proves.
const TELLS = /^(?:log\w*|info|debug|warn|error|print\w*|step|report\w*|attach\w*|screenshot\w*|take\w*|save_?screenshot\w*|allure\w*|note|describe|comment|wait\w*|sleep|pause|get_?logger|fixture|alias|as)$/i;

/**
 * What the code holds, and what of it the file does not account for.
 * files: [{ path, text, outside }]; `outside`: beyond "source.part" (its tests are somebody
 * else's, its helpers count when a test of the part calls them). `data`: other files of the
 * repository that a step may cite: [[path, lines, text?]].
 */
const LOOK = 'a look for something on the page (Cypress fails when it is not there)';
function accountFor(doc, files, data = []) {
  const code = files.filter(f => CODE_FILE.test(f.path)).map(f => ({ ...f, path: tidyPath(f.path) }));
  const byPath = new Map(code.map(f => [f.path, f]));
  const byName = new Map();
  for (const f of code) { const n = f.path.split('/').pop(); if (!byName.has(n)) byName.set(n, []); byName.get(n).push(f.path); }
  const known = new Map();
  const fileOf = (p) => {
    if (byPath.has(p)) return p;
    if (!known.has(p)) known.set(p, (byName.get(p.split('/').pop()) || []).find(x => x.endsWith(`/${p}`) || p.endsWith(`/${x}`)) || null);
    return known.get(p);
  };

  // Each Replayable test: which of its steps, and of its pieces' steps, cite which line.
  const add = (map, key, s) => { if (!map.has(key)) map.set(key, []); map.get(key).push(s); };
  const piecesById = new Map((doc.pieces || []).map(p => [p.id, p]));
  // What a step does: itself, or the steps of the piece or the group it stands for.
  const doing = (s, depth = 0) => (depth > 12 ? [] : typeof s.use === 'string' ? (piecesById.get(s.use)?.steps || []).flatMap(x => doing(x, depth + 1)) : Array.isArray(s.steps) ? s.steps.flatMap(x => doing(x, depth + 1)) : doneBy(s) ? [s] : []);
  const cites = (steps) => {
    const checks = new Map(), acts = new Map(), others = new Set();
    for (const s of steps) {
      const check = isCheck(s);
      for (const [p, n] of placesOfStep(s)) {
        const f = fileOf(p); if (!f) continue;
        const key = `${f}:${n}`;
        others.add(key);
        if (check) add(checks, key, s);
        for (const x of doing(s)) add(acts, key, x);
      }
    }
    return { checks, acts, others };
  };
  const onlyIf = new Map(), groups = [], placeOfStep = new Map();
  const readSteps = (list, where) => {
    const { steps, uses, conditional } = stepsIn(list);
    for (const [s, c] of conditional) onlyIf.set(s, c);
    for (const s of steps) if (s && typeof s === 'object' && !placeOfStep.has(s)) placeOfStep.set(s, where);
    for (const s of steps) if (s && (s.ifShown || s.ifNotShown || s.ifText || s.whileShown || s.optional === true)) groups.push({ s, where });
    return { ...cites(steps), steps, uses };
  };
  const pieces = new Map((doc.pieces || []).map(p => [p.id, readSteps(p.steps, `piece ${p.id}`)]));
  const closure = (uses, seen = new Set()) => { for (const id of uses) if (!seen.has(id) && pieces.has(id)) { seen.add(id); closure(pieces.get(id).uses, seen); } return seen; };
  const made = (doc.tests || []).map((t) => { const own = readSteps(t.steps, `test ${t.id}`); const used = [...closure(own.uses)]; return { test: t, used, sets: [own, ...used.map(id => pieces.get(id))] }; });
  const checkedBy = (list, key) => list.flatMap(m => m.sets.flatMap(s => s.checks.get(key) || []));
  const doneIn = (list, key) => list.flatMap(m => m.sets.flatMap(s => s.acts.get(key) || []));
  const citedBy = (list, key) => list.some(m => m.sets.some(s => s.others.has(key)));
  const anyCheck = new Set(made.flatMap(m => m.sets.flatMap(s => [...s.checks.keys()])));
  const anyCite = new Set(made.flatMap(m => m.sets.flatMap(s => [...s.others])));

  const left = (doc.notConverted || []).map(n => ({ ...n, path: fileOf(tidyPath(n.file)) || tidyPath(n.file) }));
  const leftByFile = new Map();
  for (const n of left) { if (!leftByFile.has(n.path)) leftByFile.set(n.path, []); leftByFile.get(n.path).push(n); }
  const fromByFile = new Map();
  made.forEach((m, i) => { for (const f of m.test.from || []) { const p = fileOf(tidyPath(f.file)); if (!p) continue; if (!fromByFile.has(p)) fromByFile.set(p, []); fromByFile.get(p).push({ i, said: f.test }); } });

  const automation = code.filter(f => !f.outside || AUTOMATION.test(f.text));
  const { parts, helpers, reach } = callsOf(automation);
  const linesOf = new Map(code.map(f => [f.path, f.text.split(/\r?\n/)]));
  const partAt = (path, line) => (parts.get(path) || []).find(x => x.from <= line && line <= x.to) || null;

  // What the names in a line stand for, seen from where the line is.
  const definitions = definitionsOf(automation, data.filter(d => typeof d[2] === 'string').map(d => [d[0], d[2]]));
  // A file of locators alone does not look like automation: its names count when no other has them.
  let elsewhere = null;
  const defined = (name) => definitions.get(name) || definitions.get(name.toLowerCase().replace(/_/g, '')) || (elsewhere ||= definitionsOf(code.filter(f => !automation.includes(f)))).get(name) || null;
  const values = valuesIn(doc);
  const imported = new Map();
  const importsOf = (path) => { if (!imported.has(path)) imported.set(path, new Set((byPath.get(path)?.text.match(/^\s*(?:import|from|export \{|const \{?|using|require)\b.*$/gm) || []).join('\n').match(/[A-Za-z_$][\w$]*/g) || [])); return imported.get(path); };
  const envAt = (path0, line0, text0) => ({ values, member: (name) => defined(name), names: (name, at = null) => {
    const found = defined(name);
    if (!found) return null;
    const { path, line, text } = at || { path: path0, line: line0, text: text0 };
    const others = found.filter(d => !(d.path === path && d.line === line));
    const here = partAt(path, line);
    const same = here ? others.filter(d => d.path === path && here.from <= d.line && d.line <= here.to) : [];
    if (same.length) return same;
    const inFile = others.filter(d => d.path === path);
    if (inFile.length) return inFile;
    // Another file's: a member (login.title), a call (title()), or a name this file imports.
    return new RegExp(`[.\\]]\\s*${name.replace(/\$/g, '\\$')}\\b|\\b${name.replace(/\$/g, '\\$')}\\s*\\(|\\{\\s*${name.replace(/\$/g, '\\$')}\\s*\\}`).test(text) || importsOf(path).has(name) || /^[A-Z][A-Z0-9_]+$/.test(name) ? others : null;
  } });
  // The statement of a line, and what it finds its element by: in it, in the chain and the
  // blocks it stands in, and behind their names. (What it compares with is no place.)
  const statement = (path, line) => statementAt(linesOf.get(path), line - 1, path);
  const places = new Map();
  const placeAt = (path, line) => {
    const key = `${path}:${line}`;
    if (!places.has(key)) {
      const text = statement(path, line), here = partAt(path, line);
      const bare = placeCode(text);
      // (Not the line that declares the test or the helper itself: its title is no place.)
      const around = headsOf(linesOf.get(path), line - 1, here ? here.from : 0).join('\n');
      const env = envAt(path, line, `${around}\n${text}`);
      const own = placeOf(`${bare}\n${around}`, env);
      // What it compares with may be how the step finds it ("has the text").
      places.set(key, own ? { place: own, said: placeOf(text, env) || own } : null);
    }
    return places.get(key);
  };

  const out = { files: 0, testFiles: 0, tests: 0, converted: 0, leftOut: 0, assertions: 0, checked: 0, leftOutLines: 0, otherTests: 0, otherFiles: 0, unused: [],
    missingTests: [], missingAssertions: [], missingActions: [], missingOthers: [], missingValues: [], unknownLines: [], crowded: [], differs: [] };
  const covers = (n, line) => n.line != null && n.line <= line && line <= (Number.isInteger(n.to) ? n.to : n.line);
  // Left out everywhere at once: pictures a service compares, settings of the browser.
  const everywhere = new Set(left.filter(n => n.all).map(n => ({ pictures: 'a picture that is compared', settings: 'a setting of the browser' }[n.all])));
  const lineLeft = (path, line, test = null) => (leftByFile.get(path) || []).some(n => covers(n, line) && n.all == null && (n.test == null || test == null || meansTest(n.test, test)));
  const fileLeft = (path) => (leftByFile.get(path) || []).some(n => n.test == null && n.line == null && n.all == null);
  const differs = (at, how, steps, text) => { const said = steps.find(explained), step = steps.find(s => !explained(s)) || said; out.differs.push({ at, how, note: said ? said.note.trim() : null, text: text.slice(0, 140), where: (step && placeOfStep.get(step)) || '' }); };

  // Does what runs only if something is on the page stand for a condition of the code?
  const decides = (path, line) => { const l = linesOf.get(path); if (!l || !l[line - 1]) return false; const here = partAt(path, line); return [l[line - 1], l[line - 2] || '', ...headsOf(l, line - 1, here ? here.from - 1 : 0)].some(x => CONDITION.test(x)); };
  const linesOfGroup = (s) => [s, ...(Array.isArray(s.steps) ? stepsIn(s.steps).steps : [])].flatMap(placesOfStep).map(([p, n]) => [fileOf(p), n]).filter(([p]) => p);
  const conditionOk = new Map();
  const hasCondition = (s) => { if (!conditionOk.has(s)) conditionOk.set(s, linesOfGroup(s).some(([p, n]) => decides(p, n))); return conditionOk.get(s); };

  // The requests the code gives a name, and what a line that waits for one means.
  let named = null;
  const asked = (path, line) => { named ||= automation.flatMap(f => (/\bcy\.intercept\s*\(/.test(f.text) ? interceptsOf(f.path, linesOf.get(f.path), n => envAt(f.path, 0, n).names(n)) : [])); const text = statement(path, line); return requestsOf(text, path, named, n => envAt(path, line, text).names(n)); };
  const asksFor = new Set();
  // Every test that waits for a request checks it: this one, with its method and its address.
  const compareRequests = (path, line, list) => {
    const key = `${path}:${line}`;
    if (asksFor.has(key)) return;
    asksFor.add(key);
    const raw = statement(path, line), env = envAt(path, line, raw), waited = asked(path, line);
    for (const m of list) {
      if (!citedBy([m], key)) continue;
      const own = checkedBy([m], key), checks = own.filter(s => s.check === 'request');
      if (!checks.length) { const all = [...own, ...m.sets.flatMap(x => x.steps).filter(s => placesOfStep(s).some(([p, n]) => fileOf(p) === path && n === line))]; differs(key, 'the code waits for a request, and no check "request" stands for it', all, raw); return; }
      for (const one of waited) { const how = checks.map(s => otherRequest(one, s, env)); if (how.every(Boolean)) { differs(key, how[0], checks, raw); return; } }
    }
  };

  const seen = new Set();
  const compare = (path, line, steps) => {
    const key = `${path}:${line}`;
    if (seen.has(key) || !steps.length) return;
    seen.add(key);
    const text = statement(path, line), env = envAt(path, line, text), place = placeAt(path, line);
    const unsaid = (s) => (onlyIf.has(s) && !explained(onlyIf.get(s)) && !hasCondition(onlyIf.get(s)) ? 'the check runs only if something is on the page, and the code has no condition there' : null);
    // Each thing the line says has a check of its own that says as much, of the same element.
    const read = readLines(text), judged = new Map();
    const waits = isRequestWait(text) ? asked(path, line) : [], wanted = waits.length === 1 ? waits[0] : null;
    const how = (said, s) => { if (!judged.has(s)) judged.set(s, new Map()); const j = judged.get(s); if (!j.has(said)) j.set(said, (said ? differsFromSaid(said, s, env) : null) || otherPlace(place, s, env) || unsaid(s)); return j.get(said); };
    for (const said of read.length ? read : [null]) for (const all of steps) {
      const found = all.slice(0, 60).map(s => ({ s, how: how(said, s) || (wanted && s.check === 'request' ? otherRequest(wanted, s, env) : null) }));
      if (!found.length || found.some(f => !f.how)) continue;
      const best = found.find(f => explained(f.s)) || found.find(f => !/looks at|something is on the page|only says/.test(f.how)) || found.find(f => !/looks at|something is on the page/.test(f.how)) || found[0];
      differs(key, best.how, found.map(f => f.s), text);
      return;
    }
  };
  // The line asserts something, for these Replayable tests (each code test has its own).
  // `counted`: it is an assertion of the code; what a test waits for is asked for all the same.
  const needsCheck = (path, line, owners, { text, what = 'assertion', any = false, counted = true }) => {
    const key = `${path}:${line}`;
    if (counted) out.assertions++;
    const miss = (m) => (counted ? out.missingAssertions.push(m) : out.missingOthers.push({ file: path, line, text, what, why: m.why }));
    const ok = () => { if (counted) out.checked++; }, gone = () => { if (counted) out.leftOutLines++; };
    if (lineLeft(path, line) && !(leftByFile.get(path) || []).some(n => covers(n, line) && n.test != null)) { gone(); return; }
    if (any) {
      if (anyCheck.has(key)) { ok(); compare(path, line, made.map(m => checkedBy([m], key))); return; }
      if (fileLeft(path)) { gone(); return; }
      miss({ file: path, line, text, what, why: anyCite.has(key) ? 'cited, but by no check' : '', tests: [] });
      return;
    }
    const lacking = [];
    const steps = [];
    let cited = false;
    for (const o of owners) {
      const own = checkedBy(o.made, key);
      if (own.length) steps.push(own);
      else if (!lineLeft(path, line, o.name)) { lacking.push(o.name); cited = cited || citedBy(o.made, key); }
    }
    if (!lacking.length) { if (steps.length) ok(); else gone(); compare(path, line, steps); return; }
    miss({ file: path, line, text, what, why: cited ? 'cited, but by no check' : '', tests: owners.length > 1 ? lacking : [] });
  };
  const needsCite = (path, line, list, text, kind) => {
    const key = `${path}:${line}`;
    if (lineLeft(path, line) && !(list ? citedBy(list, key) : anyCite.has(key)) && kind === 'an answer put in place of the server\'s' && list && list.length && partAt(path, line)?.kind === 'test') { differs(key, 'the answer is left out and the test is not: what it checks afterwards stands on that answer. Give it with "answer", or leave the whole test out', [], text); return; }
    if (list ? citedBy(list, key) : anyCite.has(key)) { if (kind === 'a wait for a request') compareRequests(path, line, list || made); return; }
    if (lineLeft(path, line) || fileLeft(path) || (kind && everywhere.has(kind))) return;
    out.missingOthers.push({ file: path, line, text, what: kind });
  };
  // The line does something: some step does it too, to the same element, with the same text.
  const typedSecrets = new Map();
  const secretNames = new Set((doc.settings || []).filter(x => x.secret === true).map(x => x.name));
  const needsAct = (path, line, list, text) => {
    const key = `${path}:${line}`;
    const perTest = (list || made).map(m => [...new Set(doneIn([m], key))]).filter(l => l.length);
    const steps = [...new Set(perTest.flat())];
    if (!steps.length) {
      if (lineLeft(path, line) || fileLeft(path)) return;
      out.missingActions.push({ file: path, line, text, why: (list ? citedBy(list, key) : anyCite.has(key)) ? 'cited, but by no step that does it' : '' });
      return;
    }
    const raw = statement(path, line), env = envAt(path, line, raw), place = placeAt(path, line);
    const does = readAction(raw);
    // An option that is clicked is chosen from its list: the list is another element.
    const found = steps.slice(0, 60).map(s => ({ s, how: differsFromAction(raw, s, env) || (does?.does === 'click' && s.choose != null ? null : otherPlace(place, s, env)) }));
    for (const f of found) { const m = does?.does === 'type' && !f.how && typeof f.s.type === 'string' && f.s.type.match(/^\{\{\s*(\w+)\s*\}\}$/); const l = m && secretNames.has(m[1]) && does.value.trim().match(/^(['"])((?:\\.|(?!\1)[^\\\n\r])+)\1$/); if (l) { if (!typedSecrets.has(m[1])) typedSecrets.set(m[1], new Map()); typedSecrets.get(m[1]).set(l[2], key); } }
    const right = new Set(found.filter(f => !f.how).map(f => f.s));
    if (perTest.every(l => l.some(s => right.has(s) || !found.some(f => f.s === s))) || seen.has(key)) return;
    seen.add(key);
    const wrong = perTest.find(l => !l.some(s => right.has(s)));
    found.splice(0, found.length, ...found.filter(f => wrong.includes(f.s)));
    differs(key, (found.find(f => explained(f.s)) || found.find(f => !/looks at/.test(f.how)) || found[0]).how, wrong, raw);
  };

  // The tests of the code, and which Replayable tests stand for each.
  const owners = [];       // { path, part, name, made }
  const hookReach = new Set();
  for (const f of code) {
    const mine = parts.get(f.path) || [];
    const found = mine.filter(p => p.kind === 'test');
    if (f.outside) { if (found.length) { out.otherTests += found.length; out.otherFiles++; } continue; }
    out.files++;
    out.tests += found.length;
    if (!found.length) continue;
    out.testFiles++;
    const from = fromByFile.get(f.path) || [], leftHere = leftByFile.get(f.path) || [];
    const used = new Set();
    const stands = found.map(t => from.filter((x, k) => meansTest(x.said, t.name) && (used.add(k), true)).map(x => x.i));
    // A test whose title is only variables is meant by what is said of this file and of no other test in it.
    found.forEach((t, k) => { if (!stands[k].length && !plainLetters(t.name.replace(VARIABLE, ''))) stands[k] = from.filter((x, n) => !used.has(n)).map(x => x.i); });
    found.forEach((t, k) => {
      if (stands[k].length) { out.converted++; owners.push({ path: f.path, part: t, name: t.name, made: [...new Set(stands[k])].map(i => made[i]) }); return; }
      const asserts = linesOf.get(f.path).slice(t.from - 1, t.to).filter(l => isAssertion(l, f.path)).length;
      const gone = leftHere.find(n => n.test != null && n.line == null && meansTest(n.test, t.name));
      if (gone || fileLeft(f.path)) {
        out.leftOut++; out.assertions += asserts; out.leftOutLines += asserts;
        // "It is skipped in the code" is something that can be looked up.
        const own = linesOf.get(f.path);
        let up = t.from - 1; while (up > 0 && t.from - up < 12 && /^\s*(?:@|\[|#\[)/.test(own[up - 1])) up--;
        const around = [...own.slice(up, t.from), ...own.slice(t.from, Math.min(t.to, t.from + 4)).filter(l => /skip|pending|todo|fixme/i.test(l)), ...headsOf(own, t.from - 1, 0), ...annotationsOfClass(own, t.from - 1)].join('\n');
        if (gone && /\bskip|\bdisabled in the code|\bignored in the code/i.test(`${gone.why} ${gone.what}`) && !SKIPPED.test(around)) differs(`${f.path}:${t.from}`, 'it is left out as skipped, and the code does not skip it', [], t.name);
      } else { out.missingTests.push({ file: f.path, line: t.from, test: t.name }); out.assertions += asserts; }
    });
    // What every test of the file does before and after.
    if (stands.some(s => s.length)) {
      const lines = linesOf.get(f.path);
      for (const p of mine.filter(x => x.kind === 'hook' || x.kind === 'top')) {
        for (const h of reach(f.path, p).keys()) hookReach.add(h);
        lines.slice(p.from - 1, p.to).forEach((raw, i) => {
          const line = p.from + i, text = raw.trim().slice(0, 120);
          if (p.kind === 'hook' && isAssertion(raw, f.path)) needsCheck(f.path, line, [], { text, any: true });
          else if (p.kind === 'hook' && isStateWait(raw)) needsCheck(f.path, line, [], { text, any: true, counted: false, what: 'a wait for what the page shows' });
          else if (p.kind === 'hook' && !isAction(raw, f.path) && onlyLooks(lines, line - 1) === 'text') needsCheck(f.path, line, [], { text, any: true, counted: false, what: LOOK });
          else if (p.kind === 'hook' && isAction(raw, f.path)) needsAct(f.path, line, null, text);
          else if (otherKind(raw, lines, line - 1)) needsCite(f.path, line, null, text, otherKind(raw, lines, line - 1));
        });
      }
    }
  }
  // What the last line of a Cypress command finds is what the command gives to those who call it.
  const handsOn = (h, line) => { const all = linesOf.get(h.path); return all.slice(Math.max(0, h.part.from - 1), h.part.from).some(l => /Commands\.(?:add|overwrite)/.test(l)) && all.slice(line, h.part.to).every(l => !l.trim() || /^[\s})\];,]*$/.test(l) || /^\s*\/\//.test(l)); };
  // The tests' own lines.
  const callers = new Map();      // helper → the owners that surely call it
  const reached = new Set(hookReach);
  for (const o of owners) {
    const lines = linesOf.get(o.path).slice(o.part.from - 1, o.part.to);
    const all = linesOf.get(o.path), looks = (i) => (isAction(lines[i], o.path) ? null : onlyLooks(all, o.part.from - 1 + i));
    const last = lines.reduce((n, raw, i) => (isAssertion(raw, o.path) || isWait(raw) || looks(i) ? i : n), -1);
    lines.forEach((raw, i) => {
      const line = o.part.from + i, text = raw.trim().slice(0, 120);
      if (isAssertion(raw, o.path)) needsCheck(o.path, line, [o], { text });
      else if (looks(i) === 'text') needsCheck(o.path, line, [o], { text, counted: false, what: LOOK });
      else if (i === last && ((isWait(raw) && !isRequestWait(raw)) || looks(i))) needsCheck(o.path, line, [o], { text, what: 'last thing the test waits for' });
      else if (isStateWait(raw)) { if (/alert/i.test(raw)) needsCite(o.path, line, o.made, text, 'a wait for an alert'); else needsCheck(o.path, line, [o], { text, counted: false, what: 'a wait for what the page shows' }); }
      else if (isAction(raw, o.path)) needsAct(o.path, line, o.made, text);
      else if (otherKind(raw, linesOf.get(o.path), line - 1)) needsCite(o.path, line, o.made, text, otherKind(raw, linesOf.get(o.path), line - 1));
    });
    for (const [h, sure] of reach(o.path, o.part)) { reached.add(h); if (sure) { if (!callers.has(h)) callers.set(h, []); callers.get(h).push(o); } }
  }
  // The helpers a test calls itself, on lines that always run and were not left out.
  const always = new Map();
  const callsAlways = (o, name) => {
    if (!always.has(o)) { const out1 = new Set(); linesOf.get(o.path).slice(o.part.from, o.part.to).forEach((raw, i) => { const line = o.part.from + 1 + i; if (!raw.trim() || /^\s*(?:\/\/|#|\*)/.test(raw) || lineLeft(o.path, line, o.name) || decides(o.path, line)) return; for (const m of raw.matchAll(/(?<![\w$])([A-Za-z_]\w*)\s*\(/g)) out1.add(m[1]); }); always.set(o, out1); }
    return always.get(o).has(name);
  };
  // The helpers' lines: asked of every test that surely calls the helper.
  for (const [id, h] of helpers) {
    const f = byPath.get(h.path);
    const unread = UNREADABLE_CALLS(f);
    if (!reached.has(id) && (f.outside || !unread)) {
      linesOf.get(h.path).slice(h.part.from - 1, h.part.to).forEach((raw, i) => { if (!f.outside && isAssertion(raw, h.path)) out.unused.push(`${h.path}:${h.part.from + i}`); });
      continue;
    }
    const sure = callers.get(id) || [];
    linesOf.get(h.path).slice(h.part.from - 1, h.part.to).forEach((raw, i) => {
      const line = h.part.from + i, text = raw.trim().slice(0, 120);
      if (isAssertion(raw, h.path)) needsCheck(h.path, line, sure, { text, any: !sure.length || unread });
      else if (isStateWait(raw) && !WRAPPER.test(raw) && !/alert/i.test(raw)) needsCheck(h.path, line, sure, { text, any: !sure.length || unread, counted: false, what: 'a wait for what the page shows' });
      else if (!isAction(raw, h.path) && onlyLooks(linesOf.get(h.path), line - 1) === 'text' && !handsOn(h, line)) needsCheck(h.path, line, sure, { text, any: !sure.length || unread, counted: false, what: LOOK });
      else if (isAction(raw, h.path) && !WRAPPER.test(raw)) {
        needsAct(h.path, line, null, text);
        // Every test that calls the helper, on a line that always runs, does it, unless the helper
        // decides by itself.
        const key = `${h.path}:${line}`;
        if (!unread && sure.length > 1 && !decides(h.path, line) && doneIn(made, key).length && !lineLeft(h.path, line)) {
          const lacking = sure.filter(o => !doneIn(o.made, key).length && !lineLeft(h.path, line, o.name) && callsAlways(o, h.name));
          if (lacking.length) out.missingActions.push({ file: h.path, line, text, why: `not in ${lacking.length === 1 ? 'the test' : `${lacking.length} tests`} that ${lacking.length === 1 ? 'calls' : 'call'} it: ${lacking.slice(0, 3).map(o => `“${o.name}”`).join(', ')}${lacking.length > 3 ? ', …' : ''}` });
        }
      }
      else if (otherKind(raw, linesOf.get(h.path), line - 1)) needsCite(h.path, line, null, text, otherKind(raw, linesOf.get(h.path), line - 1));
    });
  }
  // What the suite's configuration makes of the browser.
  const partFolder = tidyPath(doc.source?.part || '').replace(/\/$/, '');
  for (const f of code) if (CONFIG_FILE.test(f.path) && (!partFolder || f.path.startsWith(`${partFolder}/`) || `${partFolder}/`.startsWith(f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/') + 1) : ''))) linesOf.get(f.path).forEach((raw, i) => { if (CONFIG_SETTING.test(raw) && !/:\s*(?:0|false|null|undefined|\[\s*\])\s*,?\s*$/.test(raw)) needsCite(f.path, i + 1, null, raw.trim().slice(0, 120), 'a setting of the browser'); });

  // ── Over several steps ──
  // One check for many lines says less than they do; one step does one thing.
  const partOf = (key) => { const k = key.lastIndexOf(':'), p = key.slice(0, k), n = Number(key.slice(k + 1)); return `${p}:${partAt(p, n)?.from ?? 0}`; };
  const steps = new Set(made.flatMap(m => m.sets.flatMap(s => s.steps)));
  for (const s of steps) {
    const perPart = new Map();
    for (const [p, n] of placesOfStep(s)) {
      const f = fileOf(p), raw = f ? linesOf.get(f)[n - 1] || '' : '';
      const what = !f ? null : isCheck(s) && isAssertion(raw, f) ? 'assertions' : doneBy(s) && !isAssertion(raw, f) && isAction(raw, f) && !WRAPPER.test(raw) ? readAction(raw)?.does : null;
      if (!what) continue;
      const key = `${partOf(`${f}:${n}`)} ${what}`;
      if (!perPart.has(key)) perPart.set(key, { what, lines: new Set() });
      perPart.get(key).lines.add(`${f}:${n}`);
    }
    for (const { what, lines } of perPart.values()) {
      if (what === 'assertions' ? lines.size > LINES_PER_CHECK + (Array.isArray(s.answer) ? s.answer.length : 0) + (Array.isArray(s.sent) ? s.sent.length : 0) + (Array.isArray(s.cells) ? s.cells.length : 0) + (Array.isArray(s.checks) ? s.checks.length : 0) : lines.size > 1 && !(what === 'click' && s.choose != null) && [...lines].slice(1).some(k => doneIn(made, k).every(x => x === s))) out.crowded.push({ at: [...lines][0], lines: lines.size, what: what === 'assertions' ? 'assertions' : 'actions' });
    }
  }
  // Every step looks at an element of a line it cites, whatever else cites that line. (What is
  // said of one of the steps of a line is said of all of them.)
  const toldOf = new Set([...steps].filter(explained).flatMap(s => placesOfStep(s).map(([p, n]) => `${fileOf(p)}:${n}`)));
  for (const s of steps) {
    if (Array.isArray(s.steps) || typeof s.use === 'string' || explained(s)) continue;
    const at = placesOfStep(s).map(([p, n]) => [fileOf(p), n]).filter(([p, n]) => p && linesOf.get(p)[n - 1] != null);
    if (!at.length || at.some(([p, n]) => toldOf.has(`${p}:${n}`) || (seen.has(`${p}:${n}`) && out.differs.some(d => d.at === `${p}:${n}`)))) continue;
    const env = (p, n) => envAt(p, n, statement(p, n));
    const how = at.map(([p, n]) => (placeAt(p, n) ? otherPlace(placeAt(p, n), s, env(p, n)) : null));
    if (how.every(Boolean) && !(s.choose != null)) differs(`${at[0][0]}:${at[0][1]}`, how[0], [s], statement(at[0][0], at[0][1]));
  }
  // One by its place, and the text in it: a text in the locator is looked at before the number.
  const numberedFirst = (l) => l && typeof l === 'object' && ((l.nth != null && l.hasText != null) || ['in', 'has', 'frame'].some(k => numberedFirst(l[k])));
  for (const s of steps) {
    if (explained(s) || !Object.values(s).some(numberedFirst)) continue;
    const at = placesOfStep(s).map(([p, n]) => [fileOf(p), n]).find(([p, n]) => { if (!p || linesOf.get(p)[n - 1] == null) return false; const here = partAt(p, n); return /\.(?:eq|nth|first|last|get)\([^()]*\)[^;]*?\.(?:contains|filter|getByText)\(/.test([...headsOf(linesOf.get(p), n - 1, here ? here.from : 0).reverse(), statement(p, n)].join(' ')); });
    if (at) differs(`${at[0]}:${at[1]}`, 'the code takes one by its place and looks for the text in it, the step takes one of those that have the text: write { "text": …, "in": { …, "nth": … } }', [s], statement(at[0], at[1]));
  }
  // A program that sorts unasked sorts by characters, and not as a person does.
  const SORTS_PLAIN = /\.sort\(\s*\)|\.toSorted\(\s*\)|(?<![\w.])sorted\(\s*[\w.[\]]+\s*(?:,\s*reverse\s*=\s*True\s*)?\)|\bCollections\.sort\(\s*\w+\s*\)|\.sorted\(\s*\)|\.sort\(\s*null\s*\)|naturalOrder\(\)|reverseOrder\(\)|\.sort\(\s*reverse\s*=\s*True\s*\)/, SORTS_OWN = /localeCompare|Collator|\.lower\(\)|toLowerCase|key\s*=|CASE_INSENSITIVE/;
  for (const s of steps) {
    if (s.check !== 'list' || !s.sorted || (s.by != null && s.by !== 'text') || explained(s)) continue;
    const at = placesOfStep(s).map(([p, n]) => [fileOf(p), n]).find(([p, n]) => { const here = p && partAt(p, n); if (!here) return false; const text = linesOf.get(p).slice(here.from - 1, here.to).join('\n'); return SORTS_PLAIN.test(text) && !SORTS_OWN.test(text); });
    if (at) differs(`${at[0]}:${at[1]}`, 'the code sorts by characters, capitals first: add "by": "characters"', [s], statement(at[0], at[1]));
  }
  // Where the code only empties a field, nothing is typed.
  for (const s of steps) if (typeof s.type === 'string' && s.type.trim()) { const at = placesOfStep(s).map(([p, n]) => [fileOf(p), n]).filter(([p]) => p); const raws = at.map(([p, n]) => linesOf.get(p)[n - 1] || ''); if (raws.length && raws.every(r => /\.clear\s*\(/.test(r) && !isAction(r, at[0][0]))) differs(`${at[0][0]}:${at[0][1]}`, 'the line empties the field, the step types a text', [s], raws[0].trim()); }
  // One wait in the code is one request: what is checked of it again is the same answer.
  for (const list of [...(doc.tests || []), ...(doc.pieces || [])]) {
    let last = null;
    for (const s of stepsIn(list.steps).steps) {
      if (doneBy(s) || s.call) { last = null; continue; }
      if (s.check !== 'request') continue;
      const at = placesOfStep(s).map(([p, n]) => [fileOf(p), n]).filter(([p]) => p), key = `${s.method || ''} ${JSON.stringify(s.address)}`;
      const waits = at.some(([p, n]) => isRequestWait(linesOf.get(p)[n - 1] || ''));
      if (last === key && s.same !== true && s.times == null && at.length && !waits && !explained(s)) differs(`${at[0][0]}:${at[0][1]}`, 'the check before it is about this request already, and the line waits for no second one: "same": true', [s], (linesOf.get(at[0][0])[at[0][1] - 1] || '').trim());
      last = key;
    }
  }
  // Steps come in the order of their lines. (A loop comes back to lines that were there before.)
  const disordered = new Set();
  for (const list of [...(doc.tests || []), ...(doc.pieces || [])]) {
    const high = new Map(), before = new Set();
    for (const s of stepsIn(list.steps).steps) {
      const mine = placesOfStep(s).map(([p, n]) => [fileOf(p), n]).filter(([p, n]) => { const raw = p && linesOf.get(p)[n - 1]; return raw && (isAssertion(raw, p) || isAction(raw, p)) && !isRequestWait(raw) && !/dialog|download|popup|waitForEvent/i.test(raw); });
      const byPart = new Map();
      for (const [p, n] of mine) { const k = partOf(`${p}:${n}`); if (!byPart.has(k)) byPart.set(k, []); byPart.get(k).push([p, n]); }
      for (const [k, lines] of byPart) {
        const most = Math.max(...lines.map(([, n]) => n)), top = high.get(k) || 0;
        if (most < top && lines.every(([p, n]) => !before.has(`${p}:${n}`)) && !explained(s)) { const at = `${lines[0][0]}:${most}`; if (!disordered.has(at)) { disordered.add(at); out.differs.push({ at, how: `its step comes after the one for line ${top}: the code does it before`, note: null, text: (linesOf.get(lines[0][0])[most - 1] || '').trim().slice(0, 140) }); } }
        high.set(k, Math.max(top, Math.min(...lines.map(([, n]) => n))));
        for (const [p, n] of lines) before.add(`${p}:${n}`);
      }
    }
  }
  // What runs only if something is on the page, or may be left out, where the code has no condition.
  for (const { s, where } of groups) {
    const holds = s.optional === true ? true : stepsIn(s.steps).steps.some(x => isCheck(x) || placesOfStep(x).length);
    if (!holds || hasCondition(s)) continue;
    const at = linesOfGroup(s)[0];
    if (s.optional === true && !at) continue;
    if (at && out.differs.some(d => d.at === `${at[0]}:${at[1]}` && /something is on the page/.test(d.how))) continue;
    differs(at ? `${at[0]}:${at[1]}` : where, s.optional === true ? 'the step may be left out when its element is not there, and the code has no condition there' : 'these steps run only if something is on the page, and the code has no condition there (cite the line that has it)', [s], s.optional === true ? `${doneBy(s)}` : JSON.stringify(s.ifShown || s.ifNotShown || s.ifText || s.whileShown));
  }
  // The other way round: what the code does only under a condition, done always.
  const BRANCH = /^\s*(?:\}\s*)?(?:else\b|(?:else\s+)?if\b|elif\b|elsif\b|unless\b|switch\b|case\b|default\s*:|when\s+[^(\s]|except\b|rescue\b)|\bcatch\s*[({]|\.catch\(/;
  for (const s of steps) {
    if (!s || s.optional === true || onlyIf.has(s) || explained(s) || s.ifShown || s.ifNotShown || s.ifText || s.whileShown) continue;
    const at = placesOfStep(s).map(([p, n]) => [fileOf(p), n]).find(([p, n]) => { const all = p && linesOf.get(p); const raw = all && all[n - 1]; if (!raw || !(isAction(raw, p) || isAssertion(raw, p))) return false; const here = partAt(p, n); return [raw, ...headsOf(all, n - 1, here ? here.from : 0)].some(l => BRANCH.test(l)); });
    if (at && !out.differs.some(d => d.at === `${at[0]}:${at[1]}`)) differs(`${at[0]}:${at[1]}`, 'the code does this only under a condition, the step does it always: put it in one, or say in a note why it always happens here', [s], statement(at[0], at[1]));
  }
  // One setting cannot be two texts.
  for (const [name, texts] of typedSecrets) if (texts.size > 1) differs([...texts.values()][1], `{{${name}}} is typed where the code types ${texts.size} different texts: a setting has one value`, [], [...texts.keys()].map(() => '…').join(' '));

  // Every row, and every text a test hands to a helper, is somewhere in its tests.
  const saidIn = new Map();
  const heldBy = (m) => { if (!saidIn.has(m)) { const all = []; (function walk(v) { if (v == null) return; if (typeof v === 'object') { for (const x of Object.values(v)) walk(x); return; } all.push(String(v).replace(/\s+/g, ' ').trim().toLowerCase()); })([m.test.steps, m.test.rows, m.test.title, m.used.map(id => piecesById.get(id)), (doc.settings || []).map(x => x.value)]); saidIn.set(m, { text: all.join('\n'), secrets: secretNames.size ? (JSON.stringify([m.test.steps, m.test.rows, m.used.map(id => piecesById.get(id))]).match(/\{\{\s*\w+\s*\}\}/g) || []).filter(x => secretNames.has(x.replace(/[{}\s]/g, ''))).length : 0 }); } return saidIn.get(m); };
  const strings = (text) => [...text.matchAll(/(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g)].map(m => m[2]);
  const secretsOfCode = secretValues([...automation.map(f => f.text), ...data.map(d => d[2]).filter(t => typeof t === 'string')]);
  const tell = (path, line, texts, list, text, secretsToo = true) => {
    if (lineLeft(path, line)) return;
    const missing = [...new Set(texts)].filter((t) => { const n = t.replace(/\$?\{[^}]*\}.*$/, '').replace(/\\(['"`])/g, '$1').replace(/\s+/g, ' ').trim().toLowerCase(); return n.length >= 2 && /[\p{L}\p{N}]/u.test(n) && !/^@/.test(n) && !secretsOfCode.has(t) && !list.some(m => heldBy(m).text.includes(n) || heldBy(m).text.includes(n.replace(/^https?:\/\/[^/]*/, '') || '\0')); });
    // A text that became a secret setting is not in the file, and must not be.
    if (!missing.length || (secretsToo && missing.length === 1 && list.some(m => heldBy(m).secrets > 0))) return;
    if (list.some(m => m.sets.some(s => s.steps.some(x => explained(x) && placesOfStep(x).some(([p, n]) => fileOf(p) === path && n === line))))) return;
    out.missingValues.push({ file: path, line, text, values: missing.slice(0, 5).map(t => t.slice(0, 60)) });
  };
  const helperNames = new Set([...helpers.values()].map(h => h.name));
  // Is one of the things a helper is handed called a password?
  const secretHelpers = new Map();
  const takesSecret = (name) => { if (!secretHelpers.has(name)) secretHelpers.set(name, [...helpers.values()].some(h => h.name === name && SECRET_FIELD.test(linesOf.get(h.path).slice(h.part.from - 1, Math.min(h.part.to, h.part.from + 8)).join(' ').replace(/^.*?\(/, '').split(/\)\s*(?::|=>|->|\{|throws)/)[0]))); return secretHelpers.get(name); };
  for (const o of owners) {
    const lines = linesOf.get(o.path);
    for (let i = o.part.from; i < o.part.to; i++) {
      const raw = lines[i] || '';
      if (!raw.trim() || isAssertion(raw, o.path) || isAction(raw, o.path) || otherKind(raw)) continue;
      const m = raw.match(/(?<![\w$])([A-Za-z_]\w*)\s*\(/g) || [];
      const called = m.map(x => x.replace(/\s*\($/, '')).filter(n => helperNames.has(n));
      if (!called.length || called.some(n => TELLS.test(n))) continue;
      const text = statementAt(lines, i, o.path);
      // Only what stands between the parentheses of that call.
      const handed = called.map((n) => { const at = text.search(new RegExp(`(?<![\\w$])${n}\\s*\\(`)); return at < 0 ? '' : between(text, text.indexOf('(', at)); }).join(' , ');
      tell(o.path, i + 1, strings(handed).filter(t => t.length <= 200 && !/^(?:\.{0,2}\/|[\w-]+\.(?:png|jpe?g|json|csv|ts|js|py)$)/.test(t)), o.made, raw.trim().slice(0, 120), called.some(n => takesSecret(n)));
    }
    // A list the test goes through or compares with, written in it.
    const part = lines.slice(o.part.from - 1, o.part.to);
    part.forEach((raw, k) => {
      // (Frozen copy: the first 2,000 characters of the line, as in ../account.js; the whole line backtracked.)
      const m = raw.trimStart().slice(0, 2000).match(/^\s*(?:const|let|var|final|[\w<>[\], ]+?)?\s*\b([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:new\s+[\w<>[\]]+\s*|List\.of\(|Arrays\.asList\(|\(|)[[{(]/);
      if (!m) return;
      const text = statementAt(lines, o.part.from - 1 + k, o.path), body = text.slice(text.indexOf('=') + 1);
      if (!/^\s*(?:new\s+[\w<>[\]]+\s*)?(?:\[|\{\s*["']|List\.of\(|Arrays\.asList\(|\(\s*["'])/.test(body) || /=>|\w\(.*\)\s*\.|\bBy\b/.test(body)) return;
      const found = strings(body.replace(/(['"])[\w-]+\1\s*:/g, '')).filter(t => t.length <= 200);
      if (found.length > 1 && part.some((l, j) => j !== k && new RegExp(`(?<![\\w$])${m[1].replace(/\$/g, '\\$')}(?![\\w$])`).test(l))) tell(o.path, o.part.from + k, found, o.made, raw.trim().slice(0, 120));
    });
    const rows = rowsOfCode(lines, o.path, o.part.from - 1, definitions);
    if (rows) tell(o.path, rows.line, rows.texts, o.made, 'the rows of the test');
  }

  // What is handed over is used: a "with" or a row that no step takes up changes nothing.
  const usesName = (v, name) => new RegExp(`\\$\\{\\s*${name.replace(/[.$]/g, '\\$&')}(?![\\w])`).test(JSON.stringify(v ?? null));
  const pieceUses = (id, name, depth = 0) => { const p = piecesById.get(id); return !p || depth > 12 ? true : usesName(p.steps, name) || false; };
  for (const list of [...(doc.tests || []), ...(doc.pieces || [])]) for (const s of stepsIn(list.steps).steps) if (typeof s.use === 'string' && s.with && !explained(s)) {
    const idle = Object.keys(s.with).filter(k => k !== 'wrongOnPurpose' && !pieceUses(s.use, k));
    if (idle.length && piecesById.has(s.use)) { const at = placesOfStep(s).map(([p, n]) => `${fileOf(p) || p}:${n}`)[0] || `test ${list.id}`; differs(at, `what is handed to the piece is not used in it (${idle.slice(0, 3).join(', ')})`, [], `use ${s.use}`); }
  }
  for (const t of doc.tests || []) if (Array.isArray(t.rows) && !explained(t)) {
    const idle = [...new Set(t.rows.flatMap(r => Object.keys(r || {})))].filter(k => !['id', 'name', 'title', 'case', 'src', 'note', 'wrongOnPurpose'].includes(k) && !usesName([t.steps, t.title, t.tags], k) && !stepsIn(t.steps).steps.some(explained));
    if (idle.length) differs(`test ${t.id}`, `its rows have a value that no step uses (${idle.slice(0, 3).join(', ')})`, [], t.title || t.id);
  }

  // A line that is not in the code was made up (or the code changed since).
  const unknown = new Set();
  for (const s of [...steps, ...(doc.pieces || []).flatMap(p => stepsIn(p.steps).steps)]) for (const [p, n] of placesOfStep(s)) {
    const f = fileOf(p);
    const other = f ? null : data.find(([d]) => d === p || d.endsWith(`/${p}`));
    if (!f && other) { if (n > other[1] || n < 1) unknown.add(`${p}:${n} (the file has ${other[1]} lines)`); } else if (!f) unknown.add(`${p}:${n} (there is no such file)`);
    else if (n > linesOf.get(f).length || n < 1) unknown.add(`${p}:${n} (the file has ${linesOf.get(f).length} lines)`);
  }
  out.unknownLines = [...unknown];
  return out;
}

// The texts of the rows a test of the code runs with: in the marker above it, in .each([…]), in
// the list its loop goes through. { line, texts }, or null.
function rowsOfCode(lines, path, at, definitions) {
  const strings = (text) => [...text.matchAll(/(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g)].map(m => m[2]);
  const clean = (list) => list.filter(t => t.length <= 200 && !/^\$\{|^%\w$/.test(t));
  // Above it: @pytest.mark.parametrize("name", [...]), @ValueSource(strings = {...}), [TestCase("a")].
  let up = at - 1;
  while (up >= 0 && at - up < 80 && lines[up].trim() && !/^\s*(?:def|async def|class|public|private|it\(|test\()\b/.test(lines[up])) up--;
  const above = lines.slice(up + 1, at).join('\n');
  if (/parametrize\s*\(/.test(above)) return { line: up + 2, texts: clean(strings(above.replace(/parametrize\s*\(\s*(?:(['"])(?:\\.|(?!\1)[^\\\n\r])*\1|\[[^\]]*\]|\([^)]*\))\s*,/g, 'parametrize(').replace(/\bids\s*=\s*(?:\[[^\]]*\]|\S+)/g, '').replace(/\bid\s*=\s*(['"])(?:\\.|(?!\1)[^\\\n\r])*\1/g, '').replace(/reason\s*=\s*(['"])(?:\\.|(?!\1)[^\\\n\r])*\1/g, '')).filter(t => !/^[a-z_]+(?:, ?[a-z_]+)*$/.test(t) || !new RegExp(`def\\s+\\w+\\s*\\([^)]*\\b${t.split(/, ?/)[0]}\\b`).test(lines[at] || ''))) };
  if (/@(?:ValueSource|CsvSource)\b|\[(?:TestCase|InlineData|DataRow)\s*\(/.test(above)) return { line: up + 2, texts: clean(strings(above.replace(/\b(?:TestName|Description|name|DisplayName|Ignore|Reason)\s*=\s*"(?:\\.|[^"\\])*"/g, '')).flatMap(t => (/@CsvSource/.test(above) ? t.split(',').map(x => x.trim()) : [t]))) };
  // test.each([ … ])('title'), for (const x of [ … ]) / list.forEach around it.
  const each = [];
  for (let k = at; k >= 0 && at - k < 120; k--) { each.unshift(lines[k]); if (/^\s*(?:test|it)(?:\.\w+)*\.each\s*[(`]/.test(lines[k])) { const body = each.join('\n'); return { line: k + 1, texts: clean(strings(body.slice(0, body.lastIndexOf(')(') > 0 ? body.lastIndexOf(')(') : undefined))) }; } if (k < at && /^\s*(?:test|it|describe|\}\))/.test(lines[k])) break; }
  for (const head of headsOf(lines, at, 0)) {
    const m = head.match(/\bof\s+(?:Object\.(?:values|entries|keys)\()?\s*([A-Za-z_$][\w$]*)\s*\)/) || head.match(/^\s*([A-Za-z_$][\w$]*)\.forEach\s*\(/) || head.match(/\bof\s+(\[.*\])\s*\)/) || head.match(/^\s*(\[.*\])\.forEach\s*\(/);
    if (!m) continue;
    if (m[1].startsWith('[')) return { line: lines.indexOf(head) + 1, texts: clean(strings(m[1])) };
    const d = (definitions.get(m[1]) || []).find(x => x.path === path) || null;
    const start = d ? d.line - 1 : lines.findIndex(l => new RegExp(`\\b${m[1].replace(/\$/g, '\\$')}\\b\\s*(?::[^=]+)?=\\s*[[{]`).test(l));
    if (start < 0) continue;
    // Up to where the list closes.
    let depth = 0, end = start;
    for (; end < Math.min(lines.length, start + 400); end++) { for (const c of lines[end].replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, '')) depth += c === '[' || c === '{' ? 1 : c === ']' || c === '}' ? -1 : 0; if (depth <= 0) break; }
    return { line: start + 1, texts: clean(strings(lines.slice(start, end + 1).join('\n').replace(/(['"])[\w-]+\1\s*:/g, ''))) };
  }
  return null;
}

// ── What the file says that the code does not ────────────────────────────────

const COMMON_WORDS = new Set('a an and are as at be button by class concat contains css data div first following for form from has have heading href http https id img in input is it label last li link list main name normalize not of on option or parent placeholder position preceding row role select self sibling space span starts table td test text textarea th the this title to tr type ul url value visible with www xpath aria body html nth child descendant ancestor alert banner cell checkbox column columnheader combobox dialog grid gridcell group listbox listitem menu menuitem navigation paragraph progressbar radio radiogroup region rowheader scrollbar search searchbox separator slider spinbutton status switch tab tablist tabpanel textbox timer tooltip tree treeitem true false null'.split(' '));
const words = (s) => String(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 3 && !COMMON_WORDS.has(w));
/** All words of the code and of the data beside it. */
function wordsOfTexts(texts) { const out = new Set(); for (const t of texts) for (const w of words(t)) out.add(w); return out; }
const COMPARED = ['is', 'isNot', 'contains', 'notContains', 'matches', 'equalsNumber', 'text', 'exactly', 'every', 'some', 'none', 'says', 'choose', 'address'];
/** Texts a check compares with and names elements are found by that are nowhere in the code: [{ where, text }]. */
function notInCode(doc, vocabulary) {
  const out = [];
  const texts = (v) => (v == null ? [] : typeof v === 'object' ? Object.values(v).flatMap(texts) : [String(v)]);
  const strange = (t) => words(String(t).replace(/\$\{[^}]*\}|\{\{[^}]*\}\}/g, ' ')).filter(w => w.length >= 4 && !/^\d+$/.test(w) && !vocabulary.has(w));
  const look = (where, steps) => {
    for (const s of stepsIn(steps).steps) {
      if (explained(s)) continue;
      const said = [...COMPARED.flatMap(k => texts(s[k])), ...texts([s.on, s.items, s.click, s.doubleClick, s.rightClick, s.hover, s.into, s.from, s.tick, s.untick, s.drag, s.to, s.ifShown, s.ifNotShown, s.whileShown].filter(x => x && typeof x === 'object'))];
      const bad = said.find(t => strange(t).length > 0);
      if (bad != null) out.push({ where, text: String(bad).slice(0, 80), word: strange(bad)[0] });
    }
  };
  for (const p of doc.pieces || []) look(`piece ${p.id}`, p.steps);
  for (const t of doc.tests || []) look(`test ${t.id}`, t.steps);
  return out;
}

/** Values the code gives to names such as password or token: texts that must not be in the file. */
function secretValues(texts) {
  const out = new Set();
  // A whole name, looked at by itself afterwards; what it is given is looked into again.
  const NAMED = '[\\w.-]{1,400}', secret = (name) => /pass|pwd|secret|token|api[_-]?key|credential/i.test(name) && SECRET_FIELD.test(name);
  // A locator, a sentence, a version, a name in the code: no secret.
  const no = /^(?:\[|#[A-Za-z]|\.[A-Za-z]|\/\/|\$\{|\{\{|<)|^\w+\[|="|\([^)]*\)$|\s\S+\s|^[\^~]?\d+(?:\.\d+)+$|^(?:process|os|env|System|config|this|self)\.|^(?:true|false|null|none|undefined|password|secret|token|text|string|submit)$/i;
  const take = (v) => { const t = String(v).trim(); if (t.length >= 4 && t.length <= 400 && !no.test(t)) out.add(t); };
  for (const whole of texts) {
    // A line of a million characters is looked at in pieces that overlap.
    const text = whole.split(/\r?\n/).flatMap(l => (l.length <= 2000 ? [l] : Array.from({ length: Math.ceil(l.length / 1500) }, (_, i) => l.slice(i * 1500, i * 1500 + 2000)))).join('\n');
    const given = `["'\`]?\\b(${NAMED})["'\`]?\\s*(?::|=>|=(?!=))\\s*`;
    for (const m of text.matchAll(new RegExp(`${given}(?=(["'\`])((?:\\\\.|(?!\\2)[^\\\\\\n\\r])+)\\2)`, 'gi'))) if (secret(m[1])) take(m[3]);
    // A text in which a backslash is nothing special: @"abc\", r'abc\'
    for (const m of text.matchAll(new RegExp(`${given}[@rR$]{0,2}(?=(["'])([^"'\\n\\r]+\\\\)\\2)`, 'gi'))) if (secret(m[1])) take(m[3]);
    // Typed into what is called a password: cy.get(login.passwd).type('…'), passwordInput.sendKeys("…")
    for (const m of text.matchAll(/^.*(?:pass(?:word|wd|code)?|pwd)\w*(?=\W).*?\.(?:type|fill|sendKeys|send_keys|setValue|pressSequentially)\(\s*(?:[^,()"'`]+,\s*)?(['"`])((?:\\.|(?!\1)[^\\\n\r])+)\1/gim)) take(m[2]);
    // PASSWORD=… in a settings file: one word.
    for (const m of text.matchAll(new RegExp(`^[ \\t]*(?:export[ \\t]+)?(${NAMED})[ \\t]*[=:][ \\t]*([^\\s"'\`(){}\\[\\],;]{4,})[ \\t]*$`, 'gim'))) if (secret(m[1]) && !/^[A-Za-z_]\w*(?:\.\w+)+$/.test(m[2]) && /[\d\W_]|[a-z][A-Z]/.test(m[2])) take(m[2]);
  }
  return out;
}
/** Where one of those values stands in the file: [where]. A password that is wrong on purpose is said to be. */
function leaksOf(doc, values) {
  const out = [];
  const holds = (t) => [...values].some(v => t === v || (v.length >= 6 && t.includes(v)));
  // How an element is found is no value: a name such as "password" stands there all the time.
  const NO_VALUE = new Set(['src', 'id', 'file', 'test', 'on', 'items', 'of', 'click', 'doubleClick', 'rightClick', 'hover', 'into', 'from', 'tick', 'untick', 'drag', 'to', 'in', 'ifShown', 'ifNotShown', 'whileShown', 'use', 'as']);
  (function walk(v, where) {
    if (typeof v === 'string') { if (holds(v)) out.push(where); return; }
    if (Array.isArray(v)) { for (const x of v) walk(x, where); return; }
    if (!v || typeof v !== 'object' || v.wrongOnPurpose === true) return;
    for (const [k, x] of Object.entries(v)) if (!NO_VALUE.has(k)) walk(x, where);
  })(doc.notConverted || [], 'notConverted');
  if (typeof doc.project === 'string' && holds(doc.project)) out.push('"project"');
  const look = (v, where) => (function walk(x) {
    if (typeof x === 'string') { if (holds(x)) out.push(where); return; }
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (!x || typeof x !== 'object' || x.wrongOnPurpose === true) return;
    for (const [k, y] of Object.entries(x)) if (!NO_VALUE.has(k)) walk(y);
  })(v);
  for (const s of doc.settings || []) look(s, `setting ${s.name}`);
  for (const p of doc.pieces || []) look(p, `piece ${p.id}`);
  for (const t of doc.tests || []) look(t, `test ${t.id}`);
  return [...new Set(out)];
}

// ── What is written into the file ────────────────────────────────────────────

/**
 * The account as the checker writes it into the file. `of`: a fingerprint of the file it was
 * made for. The file leaves the person's computer and their code does not: places only,
 * never a line of it.
 */
const accountOf = (a, of, more = {}) => ({
  of, kit: KIT, files: a.files, testFiles: a.testFiles, tests: a.tests, converted: a.converted, leftOut: a.leftOut, assertions: a.assertions, checked: a.checked, leftOutLines: a.leftOutLines,
  missingTests: a.missingTests.length, missingAssertions: a.missingAssertions.length, missingActions: a.missingActions.length, missingOthers: a.missingOthers.length, missingValues: a.missingValues.length, unknownLines: a.unknownLines.length,
  crowded: a.crowded.length, looser: a.differs.filter(d => !d.note).length, explained: a.differs.filter(d => d.note).length, otherTests: a.otherTests, otherFiles: a.otherFiles, unused: a.unused.length,
  missing: [...a.missingTests.map(m => `${m.file}:${m.line} test “${m.test}”`), ...a.missingAssertions.map(m => `${m.file}:${m.line} ${m.what === 'assertion' ? 'an assertion' : m.what}`), ...a.missingOthers.map(m => `${m.file}:${m.line} ${m.what}`), ...a.missingActions.map(m => `${m.file}:${m.line} an action`), ...a.missingValues.map(m => `${m.file}:${m.line} values that no step holds`), ...a.unknownLines].slice(0, 50),
  differs: a.differs.slice(0, 200).map(d => ({ at: d.at, how: d.how.replace(/“[^”]*”/g, 'a value'), ...(d.note ? { note: d.note.slice(0, 200) } : {}) })), ...more,
});

return { KIT, AUTOMATION, meansTest, accountFor, wordsOfTexts, notInCode, secretValues, leaksOf, accountOf };
})();
return { KIT, AUTOMATION, meansTest, accountFor, wordsOfTexts, notInCode, secretValues, leaksOf, accountOf };
})();

const { KIT, AUTOMATION, automationOf, meansTest, skippedAlways, uncommented, triesValue, triesForAll, triesOfBlocks, triesOfSetup, triesOfTest, EXPECTS, marksOfTest, accountFor, liveMisread, withLive, strangeIn, leaksIn, withoutAddressPaths, accountAlone, rowsCounted, wordsOfTexts, notInCode, secretValues, leaksOf, accountOf } = (() => {
// Is everything of the code in the file an agent wrote, and is it as strict as the code? Found
// by reading the code's lines (lines.js: no AI, no parser), on the person's own computer
// (check.mjs): the platform never sees the code, so it reads only the account this writes
// into the file. Pure: the files are handed in as [{ path, text, outside? }].
//
//   - A test of the code is in some "from", or in "notConverted".
//   - A line that asserts is cited ("src") by a CHECK of every Replayable test that stands for
//     a test it belongs to: the test it is in, or every test that calls the helper it is in.
//     So is the last thing a test waits for, when nothing is asserted after it.
//   - A line that acts is cited by a step that does it, to the same element, with the same text.
//   - A line that puts data in place, replaces an answer, compares a picture, changes the
//     browser or waits for a request is cited by some step, or left out with a reason.
//   - No check stands for more than a few lines, none is looser than its line or looks at
//     another element without a note that says why, and what it compares with is in the code.
//   - Steps come in the order of their lines; what runs only if something is on the page has a
//     condition in the code; every row and every text a test hands to a helper is in the file.
// The live checker's account, frozen as it was on 2026-12-04: this one asks at least what it asks.


// What an account is made with: a file that was checked with an older kit is told so. 4 (2026-12-05):
// the checker of 3 passes a form with a file, form fields that are lists, and retries it did not read.
const KIT = 4;
const LINES_PER_CHECK = 3;          // assertions of one test that one check may stand for
const LEAST_NOTE = 12;              // characters of a note that explains something

const tidyPath = (p) => String(p || '').replace(/\\/g, '/').replace(/^\.\//, '');
const explained = (step) => typeof step.note === 'string' && step.note.trim().length >= LEAST_NOTE;
const AUTOMATION = /\bcy\.|playwright|[sS]elenium|[wW]ebdriver|WebElement|\bBy\.\w+\(|\bpage\.\w+\(|\bdriver\.\w+|\bbrowser\.\w+\(|\bexpect\(|\$\$?\(\s*['"`]|Library\s{2,}Browser|testcafe|puppeteer|capybara|[sS]elenide|Cypress\.|\binject\(\)|\bactor\(\s*\{|(?<![\w$.])I\.(?:amOnPage|click|fillField|see|dontSee)\w*\(/;
// What the checker of kit 2 read outside the part, and the files in which it could not read a call
// (step definitions, Ruby, Robot): what it asked, this checker asks too. A file it did not read adds
// helpers, and never makes a call it read as sure unsure (callsOf: more.extra); a helper of a file
// whose calls it could not read is asked of any test where no test surely calls it.
const AUTOMATION_BEFORE = /\bcy\.|playwright|[sS]elenium|[wW]ebdriver|WebElement|\bBy\.\w+\(|\bpage\.\w+\(|\bdriver\.\w+|\bbrowser\.\w+\(|\bexpect\(|\$\$?\(\s*['"`]|Library\s{2,}Browser|testcafe|puppeteer|capybara|[sS]elenide|Cypress\./;
const UNREAD_BEFORE = (f) => /\.(?:rb|robot|resource)$/i.test(f.path) || /^\s*@(?:Given|When|Then|And|But)\b|^\s*(?:Given|When|Then)\s*\(|^\s*\[(?:Given|When|Then)\b|@(?:given|when|then|step)\s*\(/m.test(f.text);
// A file that only imports what tests are written with (its assertions, its runner) and declares
// no test itself: the assertions of page objects, helpers of steps.
const TEST_CODE = /^\s*(?:using\s+(?:static\s+)?(?:NUnit\.Framework|Xunit|Microsoft\.VisualStudio\.TestTools\.UnitTesting|FluentAssertions|Shouldly)\b|import\s+(?:static\s+)?org\.(?:junit|testng|assertj|hamcrest)\.|import\s+(?:static\s+)?io\.kotest\.|(?:import|from)\s+(?:pytest|unittest)\b)/m;
/** Is a file read for the helpers of the tests: one of the part, or one that looks like test code. */
const readsAsAutomation = (f) => !f.outside || AUTOMATION.test(f.text) || (!/\.feature$/i.test(f.path) && STEP_REGISTRATION.test(f.text)) || (TEST_CODE.test(f.text) && !testsInCode(f.path, f.text).length);
// The files the checker reads: those of the part, those outside it that read as test code, and
// what one of them imports by a relative path (a flow, a page object, a fixture), however it
// reads, when it stands in the folder the part stands in (cypress/ of cypress/e2e), not in the
// application's own code beside it; and wherever it stands, what a file of the part imports by a
// relative path that asserts (test-utils/checks.js beside e2e/).
const JS_FILE = /\.(?:[cm]?[jt]sx?)$/i;
function automationOf(files, part = '') {
  const byPath = new Map(files.map(f => [f.path, f]));
  const asserting = (f) => { const words = assertionWordsOf(f.path, f.text); return f.text.split(/\r?\n/).some(l => isAssertion(l, f.path, words)); };
  const top = tidyPath(part).split('/').filter(Boolean)[0];
  const near = (p) => !!top && p.startsWith(`${top}/`);
  const read = new Set(files.filter(readsAsAutomation).map(f => f.path));
  for (let fresh = [...read], round = 0; fresh.length && round < 30; round++) {
    const next = [];
    for (const p of fresh.filter(x => JS_FILE.test(x))) {
      const dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
      for (const m of byPath.get(p).text.matchAll(RELATIVE_IMPORT)) {
        const at = joinPath(dir, m[2]);
        const hit = [at, at.replace(/\.js$/, '.ts'), ...JS_ENDINGS.map(e => `${at}.${e}`), ...JS_ENDINGS.slice(0, 4).map(e => `${at}/index.${e}`)].find(c => byPath.has(c));
        if (hit && !read.has(hit) && (near(hit) || (!byPath.get(p).outside && asserting(byPath.get(hit))))) { read.add(hit); next.push(hit); }
      }
    }
    fresh = next;
  }
  return files.filter(f => read.has(f.path));
}
// Languages in which a call cannot be read off the text: what nothing seems to call is asked of any
// test. (A Ruby helper that a test surely calls by its name is asked of that test.)
const UNREADABLE = (f) => /\.(?:rb|robot|resource)$/i.test(f.path);
const BY_NAME = (f) => /\.rb$/i.test(f.path);
// A file whose name says it holds tests.
const TEST_NAME = /(?:\.(?:spec|test|cy|e2e)\.[cm]?[jt]sx?|_(?:test|spec)\.[cm]?[jt]sx?|_spec\.rb|_test\.py|Tests?\.(?:java|kt|cs|groovy|scala)|Spec\.(?:groovy|kt|scala))$|(?:^|\/)test_[^/]*\.py$/;

// A helper that does it to whatever it is given (click(locator) { waitFor(locator).click() }):
// the line that says to what is the one that counts.
const WRAPPER = /^\s*(?:return\s+)?(?:await\s+)?(?:(?:this\.|self\.)?\w+\(\s*\w+\s*\)|\w+)\s*\.\w+\(\s*\w*\s*(?:,[^)]*)?\)|^\s*(?:return\s+)?(?:await\s+)?(?:this\.|self\.)?(?:page|driver|browser)\.(?:goto|get|url|navigate\(\)\.to)\(\s*\w+\s*[,)]/;

// ── Which test is meant ──────────────────────────────────────────────────────
const plainLetters = (s) => String(s || '').replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();
const VARIABLE = /\$\{[^}]*\}|\{\{[^}]*\}\}|\{\w*\}|%[sdifjo]|<[^>]*>|#\{[^}]*\}/g;
/** Does what a file says about a test ("from") mean this test of the code? */
function meansTest(said, found) {
  const a = plainLetters(said);
  if (!/[^A-Za-z0-9_]/.test(found)) {
    // A name of the language (test_adds, addsProducts): the same name, whatever is before it
    // ("CartTest.addsProducts", "TestCart::test_adds"), or its rows behind it ("test_adds[a]").
    return String(said).replace(/[[(].*$/, '').split(/[^A-Za-z0-9_]+/).filter(Boolean).pop() === found || a === plainLetters(found);
  }
  const fixed = String(found).split(VARIABLE).map(plainLetters);
  if (fixed.length === 1) return a === fixed[0] || (fixed[0].length > 3 && a.endsWith(fixed[0]));
  if (fixed.every(p => !p)) return plainLetters(String(said).replace(VARIABLE, '')) === '' && a !== '';
  // Written with its variables, or as one of the tests it makes.
  if (plainLetters(String(said).replace(VARIABLE, '')) === fixed.join('')) return true;
  let at = 0;
  for (const [i, p] of fixed.entries()) { const k = i === 0 ? (a.endsWith(p) && fixed.length === 1 ? 0 : a.indexOf(p)) : a.indexOf(p, at); if (k < 0) return false; at = k + p.length; }
  return fixed[fixed.length - 1] === '' || a.endsWith(fixed[fixed.length - 1]);
}

// ── What the file cites ──────────────────────────────────────────────────────

// Every step of a list and of what is inside it, the pieces it uses, and the steps that run
// only if something is on the page (with the note of the condition, when it has one).
function stepsIn(list, out = { steps: [], uses: [], conditional: new Map(), looped: new Set() }, condition = null, loop = false) {
  for (const s of list || []) {
    if (!s || typeof s !== 'object') continue;
    out.steps.push(s);
    if (condition) out.conditional.set(s, condition);
    // (`looped`: the steps a "forEach", a "repeat" or a "whileShown" of the file runs more than once.)
    if (loop) (out.looped ||= new Set()).add(s);
    if (typeof s.use === 'string') out.uses.push(s.use);
    if (Array.isArray(s.steps)) stepsIn(s.steps, out, s.ifShown || s.ifNotShown || s.ifText || s.whileShown ? s : condition, loop || s.forEach != null || s.repeat != null || s.whileShown != null);
  }
  return out;
}
// A loop of the code over a list or over what the page gives: `for (const x of …)`, `for (T x : …)`,
// `foreach (…)`, `for x in …:`, `….forEach(`, `….each(`. A loop that counts (`for (let i = 0; …`,
// `for _ in range(3)`) tries again or goes by number: it is not asked.
const LOOP_OVER = /(?:^|[\s;{])(?:for\s*(?:await\s*)?\(\s*(?:const|let|var)\s+[^;()]+?\s+of\b|for\s*\(\s*(?:final\s+)?[\w<>[\].?]+\s+[\w$]+\s*:(?!:)|foreach\s*\(|for\s+[\w,\s()]+?\s+in\b(?!\s*range\s*\(\s*\d+\s*\)))|\.(?:forEach|each)\s*\(/;
const placesOfStep = (s) => (s.src == null ? [] : [].concat(s.src)).map(x => String(x).match(/^(.+):(\d+)$/)).filter(Boolean).map(m => [tidyPath(m[1]), Number(m[2])]);

// The texts a name of the file is given anywhere in it: {{SETTING}}, and ${parameter} from
// rows, "with", "defaults" and "forEach".
function valuesIn(doc) {
  const settings = new Map(), params = new Map(), alias = new Map();
  const put = (map, name, v, depth = 0) => {
    if (v == null || depth > 4) return;
    if (Array.isArray(v)) { for (const x of v.slice(0, 500)) put(map, name, x, depth + 1); return; }
    if (typeof v === 'object') { for (const [k, x] of Object.entries(v)) put(map, `${name}.${k}`, x, depth + 1); return; }
    let l = map.get(name); if (!l) map.set(name, l = new Set()); if (l.size < 400) l.add(String(v));
  };
  const all = (o) => { for (const [k, v] of Object.entries(o || {})) put(params, k, v); };
  const walk = (steps) => { for (const s of steps || []) { if (!s || typeof s !== 'object') continue; if (s.with) all(s.with); if (s.forEach != null && s.as) { if (Array.isArray(s.forEach)) put(params, s.as, s.forEach); else { const m = String(s.forEach).match(/^\$\{([\w.]+)\}$/); if (m) alias.set(s.as, m[1]); } } if (Array.isArray(s.steps)) walk(s.steps); } };
  for (const x of doc.settings || []) if (x.secret !== true && x.value != null) put(settings, x.name, x.value);
  for (const x of doc.pieces || []) { all(x.defaults); walk(x.steps); }
  for (const x of doc.tests || []) { for (const r of x.rows || []) all(r); walk(x.steps); }
  return (name, setting) => {
    if (setting) return [...(settings.get(name) || [])];
    if (params.has(name)) return [...params.get(name)];
    const [first, ...rest] = name.split('.');
    return alias.has(first) ? [...(params.get([alias.get(first), ...rest].join('.')) || [])] : [];
  };
}
// Where the code decides: what runs only if something is on the page stands in one of these.
const CONDITION = /\b(?:if|elif|elsif|else|unless|switch|case|when|try|catch|except|rescue|while|orElse\w*|ifPresent\w*)\b|\s\?\s|\?\.|&&|\|\||\.catch\(|Run Keyword (?:If|And Ignore|And Return|Unless|And Continue)|\bis_?[vV]isible\(|\bis_?[dD]isplayed\(/;
// What stands above the class a test is in: @Disabled("…") there skips all of it.
const annotationsOfClass = (lines, i) => { for (let k = i; k >= 0 && i - k < 3000; k--) if (/^\s*(?:(?:public|abstract|final|sealed|internal|open)\s+)*class\s+\w+/.test(lines[k])) { const out = [lines[k]]; for (let n = k - 1; n >= 0 && k - n < 12 && /^\s*(?:@|\[|$|\)|"|\/\/|\*)/.test(lines[n]); n--) out.push(lines[n]); return out; } return []; };
const SKIPPED = /\b(?:skip|xit|xtest|xdescribe|xScenario|xFeature|Ignore|Ignored|Disabled|fixme|pending|todo|skipIf|skipif)\b/i;
// A test the code skips whatever happens (never one it skips on a condition, which runs somewhere):
// at its head (test.skip('…', …), it.skip, test.fixme, xit, xtest, xScenario, Scenario.skip), in its first
// lines (test.skip() or test.fixme() without a condition), in a mark above it (@pytest.mark.skip,
// @unittest.skip(…), @Disabled, @Ignore, [Ignore(…)], [Fact(Skip = …)]), or by the describe or class it
// stands in (describe.skip, xdescribe, a class marked the same way). `lines`: the file's, `t`: the test
// (from and to, from 1). Returns { line, text } of where the code says it, or null.
const SKIP_HEAD = /^\s*(?:(?:test|it|specify|Scenario)\s*\.\s*(?:skip|fixme)\s*\(\s*(?:['"`]|$)|(?:xit|xtest|xspecify|xScenario)\s*\()/;
const SKIP_INSIDE = /^\s*(?:test|it|this)\s*\.\s*(?:skip|fixme)\s*\(\s*\)\s*;?\s*$/;
const SKIP_MARK = /^\s*(?:@pytest\.mark\.skip\b(?!if)|@(?:unittest\.)?skip\s*\(|@(?:Disabled|Ignore)\b|\[[^\]]*\b(?:Ignore\s*(?:\(|\])|Skip\s*=))/;
const SKIP_BLOCK = /^\s*(?:(?:test\s*\.\s*)?(?:describe|context|suite|Feature)\s*\.\s*(?:skip|fixme)\s*\(|(?:xdescribe|xcontext|xFeature)\s*\()/;
function skippedAlways(lines, t) {
  const at = (k) => ({ line: k + 1, text: String(lines[k] || '').trim().slice(0, 120) });
  const i = t.from - 1;
  if (SKIP_HEAD.test(lines[i] || '')) return at(i);
  for (let k = i - 1; k >= 0 && i - k < 12 && /^\s*(?:@|\[|#\[)/.test(lines[k] || ''); k--) if (SKIP_MARK.test(lines[k])) return at(k);
  for (let k = i + 1; k < Math.min(t.to, i + 4); k++) if (SKIP_INSIDE.test(lines[k] || '')) return at(k);
  // The describe it stands in: found by the lines less indented above it (headsOf).
  for (let k = i - 1, depth = (lines[i] || '').match(/^\s*/)[0].length; k >= 0 && i - k < 3000 && depth > 0; k--) {
    const l = lines[k] || '';
    if (!l.trim()) continue;
    const d = l.match(/^\s*/)[0].length;
    if (d >= depth) continue;
    depth = d;
    if (SKIP_BLOCK.test(l)) return at(k);
  }
  // The class it stands in.
  for (let k = i; k >= 0 && i - k < 3000; k--) if (/^\s*(?:(?:public|abstract|final|sealed|internal|open)\s+)*class\s+\w+/.test(lines[k] || '')) { for (let n = k - 1; n >= 0 && k - n < 12 && /^\s*(?:@|\[|$)/.test(lines[n] || ''); n--) if (SKIP_MARK.test(lines[n] || '')) return at(n); break; }
  return null;
}
// The settings of a browser that a suite's own configuration makes.
const CONFIG_FILE = /(?:^|\/)(?:playwright|cypress|wdio|nightwatch|testcafe|protractor|codecept)[\w.-]*conf(?:ig)?\.\w+$/i, CONFIG_SETTING = /^\s*["']?(?:timezoneId|locale|geolocation|permissions|httpCredentials|extraHTTPHeaders|userAgent|colorScheme|javaScriptEnabled)["']?\s*:/;
// A helper that only tells, shows or waits: what it is handed is not what a test proves.
const TELLS = /^(?:log\w*|info|debug|warn|error|print\w*|step|report\w*|attach\w*|screenshot\w*|take\w*|save_?screenshot\w*|allure\w*|note|describe|comment|wait\w*|sleep|pause|get_?logger|fixture|alias|as)$/i;

// ── How many more times a failed test is tried ───────────────────────────────
// Read only in forms that say it whole, outside comments, each with its number (several where the
// code picks one, as in `CI ? 2 : 0`; null where it cannot be read). A word such as
// connectionRetryCount, a step's own .retry(…) or a line that is commented out is no number of tries.
//   - for every test: a "retries" key of the framework's settings, --reruns N, --retries N,
//     <RetryCount>N</RetryCount>, in its settings, in the scripts of package.json and in what the build
//     server runs (`runner`: its files, read for this and nothing else);
//   - for the tests of a block: { retries: N } on a Feature or a describe, describe.configure({ retries: N }),
//     Feature(…).retry(N);
//   - for one test: { retries: N } at its head, .retry(N) where it closes, @pytest.mark.flaky(reruns=N).
// Since the review of 2026-12-06 also: cucumber-js's --retry N and its "retry" key, WebdriverIO's
// specFileRetries and cucumberOpts.retry, Maven's rerunFailingTestsCount, the list form of pytest's
// addopts, Jest's jest.retryTimes(N), Mocha's this.retries(N) and NUnit's [Retry(N)] (N runs: N - 1 more).
// More than Replayable tries (MOST_RETRIES) is the most.
const TRIES_SETTINGS = /(?:^|\/)(?:\.?(?:playwright|cypress|wdio|nightwatch|testcafe|protractor|codecept|mocharc|jest|vitest|cucumber)[\w.-]*\.(?:json|ya?ml|toml)|package\.json|pytest\.ini|setup\.cfg|tox\.ini|pyproject\.toml)$/i;
const TRIES_DATA = /\.(?:json|ya?ml|properties|ini|toml|xml|conf|cfg|runsettings)$/i;
const RETRIES_KEY = /(?<![\w$.-])(["']?)retries\1\s*[:=]\s*(.*)$/;
// Each with what the line must be for the form to be a test runner's (`on`), where another tool has
// the same word: pip's --retries, curl's --retry.
const CLI_TRIES = [
  // pytest-rerunfailures, also as the list a pyproject.toml writes: addopts = ["--reruns", "2"].
  { re: /(?<![\w-])--reruns(?:\s+|=|["']\s*,\s*["'])(\d+)/ },
  { re: /(?<![\w-])--retries(?:\s+|=)(\d+)/, on: (l) => RUNS_TESTS.test(l) },
  { re: /<RetryCount>\s*(\d+)\s*<\/RetryCount>/i },
  // cucumber-js --retry 2; Maven's surefire and failsafe, in the pom or on the command line.
  { re: /(?<![\w-])--retry(?:\s+|=)(\d+)/, on: (l) => /cucumber/i.test(l) },
  { re: /(?<![\w])rerunFailingTestsCount\s*(?:>|=)\s*(\d+)/ },
];
// Keys that say it under a name of their own: WebdriverIO's specFileRetries (a whole file of tests is
// run again), and "retry" where it is cucumber's (its own settings file, or WebdriverIO's cucumberOpts).
const SPEC_RETRIES_KEY = /(?<![\w$.-])(["']?)specFileRetries\1\s*[:=]\s*(.*)$/;
const RETRY_KEY = /(?<![\w$.-])(["']?)retry\1\s*[:=]\s*(.*)$/;
const CUCUMBER_SETTINGS = /(?:^|\/)\.?cucumber[\w.-]*\.(?:[cm]?[jt]s|json|ya?ml)$/i;
// Jest's jest.retryTimes(2): for the tests of the file it stands in, or for every test from a setup file.
const JEST_TRIES = /(?<![\w$.])jest\s*\.\s*retryTimes\s*\(\s*(\d+)/;
// What a file must hold for any of this to be worth reading.
const TRIES_HINT = /reruns|retries|\.retry\(|retryTimes|\bRetry\s*\(/;
// --retries is a test runner's only on a line that runs one (`pip install --retries 5` is pip's own),
// or that hands it on to a script of package.json (`npm test -- --retries 2`).
const RUNS_TESTS = /\b(?:playwright|nightwatch|mocha|wdio|codeceptjs|cypress|testcafe|jest|vitest|protractor|cucumber-js|pytest)\b|\b(?:npm|yarn|pnpm)\s+(?:run\s+)?test\b|\s--\s/i;
// The objects a "retries" key may stand in to be the framework's number for every test: none (the top),
// Cypress's e2e and component, WebdriverIO's mochaOpts, Mocha's own in package.json, Playwright's projects.
// Elsewhere it is another thing's (CodeceptJS's plugins.retryFailedStep: a step tried again).
const TRIES_HOLDERS = new Set(['e2e', 'component', 'mochaOpts', 'mocha', 'projects']);
/** For each line, the names of the objects and lists its "retries" key stands in: by braces, or by indentation in YAML. */
function holdersOf(lines, yaml) {
  const out = [];
  if (yaml) {
    const stack = [];
    for (const l of lines) {
      const m = l.match(/^(\s*)(?:-\s+)?(["']?)([\w.$-]+)\2\s*:\s*(.*)$/);
      if (!m) { out.push(stack.map(x => x.name)); continue; }
      const indent = m[1].length + (/^\s*-\s/.test(l) ? 2 : 0);
      while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
      out.push(stack.map(x => x.name));
      if (!m[4].trim()) stack.push({ indent, name: m[3] });
    }
    return out;
  }
  const stack = [];
  let pending = null, word = null;
  for (const l of lines) {
    const at = [[-1, [...stack]]];
    for (let c = 0; c < l.length; c++) {
      const ch = l[c];
      if (ch === '"' || ch === "'" || ch === '`') { let e = c + 1; while (e < l.length && l[e] !== ch) e += l[e] === '\\' ? 2 : 1; word = l.slice(c + 1, e); at.push([c, [...stack]]); c = e; continue; }
      if (/[\w$]/.test(ch)) { let e = c; while (e < l.length && /[\w$]/.test(l[e])) e++; word = l.slice(c, e); at.push([c, [...stack]]); c = e - 1; continue; }
      if (/\s/.test(ch)) continue;
      if (ch === ':' && word != null) { pending = word; word = null; continue; }
      if (ch === '{' || ch === '[') { stack.push(pending); pending = null; word = null; continue; }
      if (ch === '}' || ch === ']') { stack.pop(); pending = null; word = null; continue; }
      pending = null; word = null;
    }
    out.push(at);
  }
  return out;
}
// Where on its line the key stands, the names it stands in (holdersOf, not YAML).
const namesAt = (at, index) => { let names = []; for (const [c, n] of at) { if (c > index) break; names = n; } return names.filter(x => x != null); };
const JS_CODE = /\.(?:[cm]?[jt]sx?)$/i;
const noStrings = (t) => t.replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, '""');
/** Each line as it counts: '' where it is a comment (//, #, ;, a block comment), without what is commented out after it. */
function uncommented(text) {
  let inside = null;
  return String(text).split(/\r?\n/).map((raw) => {
    let t = raw;
    if (inside) { const end = t.indexOf(inside); if (end < 0) return ''; t = t.slice(end + inside.length); inside = null; }
    const open = t.match(/^\s*(\/\*)|<!--/);
    if (open) { const close = open[1] ? '*/' : '-->'; const from = open.index + open[0].length, end = t.indexOf(close, from); if (end < 0) { inside = close; t = t.slice(0, open.index); } else t = t.slice(0, open.index) + t.slice(end + close.length); }
    if (/^\s*(?:\/\/|#|;|\*|REM\b)/i.test(t)) return '';
    return t.replace(/(^|\s)(?:\/\/|#).*$/, '$1');
  });
}
/** The number a "retries" key is given, from what follows it: [n], [a, b] for `a ? b : c`, null when it cannot be read. */
function triesValue(rest, lines = [], i = 0) {
  const v = String(rest).trim();
  const either = v.match(/^[^,{}]*?\?\s*(\d+)\s*:\s*(\d+)\s*(?:[,;})\]]|$)/);
  if (either) return [Number(either[1]), Number(either[2])];
  const n = v.match(/^(\d+)\s*(?:[,;})\]]|$)/);
  if (n) return [Number(n[1])];
  if (/^(?:false|null|undefined|None)\b/.test(v)) return [0];
  if (v.startsWith('{')) {
    // Cypress: { runMode, openMode }. A build server runs `cypress run`: runMode (0 when it is not given).
    const body = [v.slice(1), ...lines.slice(i + 1, i + 8)].join('\n').split('}')[0];
    const run = body.match(/\brunMode["']?\s*:\s*([^,\n]+)/);
    if (!run) return [0];
    return triesValue(run[1]);
  }
  return null;
}
/** The forms of a settings file or of the build server that say it for every test: [{ line, n, text }]. */
function triesForAll(path, text, keys = true) {
  const out = [];
  const lines = uncommented(text);
  const yaml = /\.ya?ml$/i.test(path);
  let holders = null;
  lines.forEach((l, i) => {
    if (!l.trim() || l.length > 2000) return;
    // (Of a command line only the form itself is said: what else stands there is the build server's.)
    for (const { re, on } of CLI_TRIES) { const m = l.match(re); if (m && (!on || on(l))) { out.push({ line: i + 1, n: [Number(m[1])], text: m[0] }); return; } }
    // A key with a name of its own (only the key and its value are said).
    const own = keys && (l.match(SPEC_RETRIES_KEY) || ((CUCUMBER_SETTINGS.test(path) || /cucumberOpts/.test(text)) && l.match(RETRY_KEY)));
    if (own) {
      const cucumber = !SPEC_RETRIES_KEY.test(l);
      if (cucumber && !CUCUMBER_SETTINGS.test(path)) { holders ||= holdersOf(lines.map(x => (x.length > 2000 ? '' : x)), yaml); if (!(yaml ? holders[i] : namesAt(holders[i], own.index)).includes('cucumberOpts')) return; }
      out.push({ line: i + 1, n: triesValue(own[2], lines, i), text: `${own[0].slice(0, own[0].length - own[2].length)}${own[2].split(/[,;]/)[0]}`.trim().slice(0, 120) });
      return;
    }
    // (Of a "retries" key only the key and its value: a settings file written on one line holds other things too.)
    const k = keys && l.match(RETRIES_KEY);
    if (k) holders ||= holdersOf(lines.map(x => (x.length > 2000 ? '' : x)), yaml);
    if (k && !(yaml ? holders[i] : namesAt(holders[i], k.index)).every(n => TRIES_HOLDERS.has(n))) return;
    if (k) { const v = k[2].startsWith('{') ? k[2].match(/^\{[^}]*\}?/)[0] : k[2].split(/[,;]/)[0]; out.push({ line: i + 1, n: triesValue(k[2], lines, i), text: `${k[0].slice(0, k[0].length - k[2].length)}${v}`.trim().slice(0, 120) }); }
  });
  return out;
}
// Where what begins on line i closes: its line (from 0), and what stands after it there.
const closingOf = (lines, i, last) => {
  let depth = 0, opened = false;
  for (let k = i; k < Math.min(lines.length, last); k++) {
    const t = noStrings(lines[k] || '').replace(/\/\/.*$/, '');
    for (let c = 0; c < t.length; c++) {
      if (t[c] === '(' || t[c] === '{' || t[c] === '[') { depth++; opened = true; } else if (t[c] === ')' || t[c] === '}' || t[c] === ']') depth--;
      if (opened && depth <= 0) return { k, after: t.slice(c + 1) };
    }
  }
  return null;
};
const closeOf = (lines, i, last) => closingOf(lines, i, last)?.k ?? null;
const keyIn = (line) => { const m = noStrings(line).match(/\bretries\s*:\s*(.*)$/); return m ? m[1] : null; };
const DESCRIBE = /^\s*(?:test\.)?(?:describe|context|suite)(?:\.(?:only|skip|serial|parallel))*\s*\(/;
/** The blocks of a file of tests that say it for their tests: [{ line, from, to, n, text }] (line numbers from 1). */
function triesOfBlocks(path, text) {
  if (!JS_CODE.test(path) || !TRIES_HINT.test(text)) return [];
  const lines = uncommented(text);
  const out = [];
  // The describe a line stands in (or the whole file); null where it stands in a test, which says it for itself.
  const TEST_CALL = /^\s*(?:it|test|specify)(?:\.\w+)*\s*\(/;
  const around = (i) => {
    for (let k = i - 1; k >= 0; k--) {
      const test = TEST_CALL.test(lines[k]), block = DESCRIBE.test(lines[k]) && !/\.configure\s*\(/.test(lines[k]);
      if (!test && !block) continue;
      const end = closeOf(lines, k, k + 5000);
      if (end == null || end < i) continue;
      return test ? null : { from: k + 1, to: end + 1 };
    }
    return { from: 1, to: lines.length };
  };
  const feature = (i) => { let k = i + 1; while (k < lines.length && !/^\s*Feature\s*\(/.test(lines[k])) k++; return k; };
  lines.forEach((l, i) => {
    if (!l.trim() || l.length > 2000) return;
    if (/^\s*Feature\s*\(/.test(l)) {
      const again = noStrings(l).match(/\)\s*\.retry\(\s*(\d+)\s*\)/), key = keyIn(l);
      const n = again ? [Number(again[1])] : key != null ? triesValue(key, lines, i) : undefined;
      if (n !== undefined) out.push({ line: i + 1, from: i + 1, to: feature(i), n, text: l.trim().slice(0, 120) });
    } else if (DESCRIBE.test(l) && !/\.configure\s*\(/.test(l)) {
      const head = noStrings(l).split(/=>|\bfunction\b/)[0], key = keyIn(head);
      if (key != null) { const end = closeOf(lines, i, i + 5000); out.push({ line: i + 1, from: i + 1, to: end == null ? lines.length : end + 1, n: triesValue(key, lines, i), text: l.trim().slice(0, 120) }); }
    } else if (/\bdescribe\.configure\s*\(\s*\{/.test(l) && keyIn(l) != null) {
      // For the describe it stands in, or for the whole file.
      let from = 1, to = lines.length;
      for (let k = i - 1; k >= 0; k--) if (DESCRIBE.test(lines[k]) && !/\.configure\s*\(/.test(lines[k])) { const end = closeOf(lines, k, k + 5000); if (end != null && end >= i) { from = k + 1; to = end + 1; break; } }
      out.push({ line: i + 1, from, to, n: triesValue(keyIn(l), lines, i), text: l.trim().slice(0, 120) });
    } else {
      // jest.retryTimes(2) and Mocha's this.retries(2), outside a test: for the tests of that describe, or of the file.
      const m = noStrings(l).match(JEST_TRIES) || noStrings(l).match(/(?<![\w$.])this\s*\.\s*retries\s*\(\s*(\d+)\s*\)/);
      const where = m ? around(i) : null;
      if (where) out.push({ line: i + 1, ...where, n: [Number(m[1])], text: l.trim().slice(0, 120) });
    }
  });
  return out;
}
/** Jest's jest.retryTimes(n) in a file that holds no test (a setup file): for every test. [{ line, n, text }] */
function triesOfSetup(path, text) {
  if (!JS_CODE.test(path) || !/retryTimes/.test(text)) return [];
  return uncommented(text).flatMap((l, i) => { const m = l.length <= 2000 && noStrings(l).match(JEST_TRIES); return m ? [{ line: i + 1, n: [Number(m[1])], text: m[0].trim().slice(0, 120) + ')' }] : []; });
}
/** What a test of the code says for itself: { line, n, text } or null. `part`: its lines, from and to (from 1). */
function triesOfTest(path, text, part, split = null) {
  // `split`: the file's lines as they are and as they count ({ raw, lines }), made once for all its tests.
  if (!TRIES_HINT.test(text)) return null;
  const raw = split?.raw || String(text).split(/\r?\n/);
  if (/\.cs$/i.test(path)) {
    // NUnit's [Retry(3)] over the test, or beside [Test]: run up to 3 times, so tried again twice.
    for (let k = part.from - 1; k >= 0 && part.from - 1 - k < 12 && (k === part.from - 1 || /^\s*\[/.test(raw[k])); k--) { const m = (raw[k] || '').replace(/\/\/.*$/, '').match(/\[[^\]]*(?<![\w.])Retry\s*\(\s*(\d+)\s*\)/); if (m) return { line: k + 1, n: [Math.max(0, Number(m[1]) - 1)], text: raw[k].trim().slice(0, 120) }; }
    return null;
  }
  if (/\.py$/i.test(path)) {
    if (!/reruns/.test(text)) return null;
    for (let k = part.from - 2; k >= 0 && part.from - 2 - k < 12 && /^\s*@/.test(raw[k]); k--) { const m = raw[k].match(/@pytest\.mark\.flaky\((?:[^)]*[\s(,])?reruns\s*=\s*(\d+)/); if (m) return { line: k + 1, n: [Number(m[1])], text: raw[k].trim().slice(0, 120) }; }
    return null;
  }
  if (!JS_CODE.test(path) || !/retries|\.retry\(/.test(text)) return null;
  const lines = split?.lines || uncommented(text), i = part.from - 1;
  // In it: Mocha's this.retries(2).
  for (let k = i + 1; k < Math.min(part.to, lines.length); k++) { const m = noStrings(lines[k] || '').match(/(?<![\w$.])this\s*\.\s*retries\s*\(\s*(\d+)\s*\)/); if (m) return { line: k + 1, n: [Number(m[1])], text: (raw[k] || '').trim().slice(0, 120) }; }
  // At its head: it('…', { retries: 2 }, () => …), the title perhaps on the next line.
  const head = noStrings([lines[i] || '', /\(\s*$/.test(lines[i] || '') ? lines[i + 1] || '' : ''].join(' ')).split(/=>|\bfunction\b/)[0], key = keyIn(head);
  if (key != null) return { line: part.from, n: triesValue(key, lines, i), text: (raw[i] || '').trim().slice(0, 120) };
  // Where it closes: }).retry(0), or a link of the chain after it (a step's own .retry(…) is inside).
  const end = closingOf(lines, i, Math.max(part.to, part.from) + 1);
  if (!end) return null;
  const AGAIN = /^\s*(?:\.\w+\([^()]*\)\s*)*\.retry\(\s*(\d+)\s*\)/;
  let at = end.k, m = end.after.match(AGAIN);
  for (let k = end.k + 1; !m && k <= end.k + 3 && /^\s*\./.test(lines[k] || ''); k++) { m = noStrings(lines[k]).match(AGAIN); at = k; }
  return m ? { line: at + 1, n: [Number(m[1])], text: (raw[at] || '').trim().slice(0, 120) } : null;
}
const capped = (n) => Math.min(n, MOST_RETRIES);
const timesOf = (ns) => [...new Set(ns)].map(n => `${n === 0 ? 'not at all' : n === 1 ? 'once' : `${n} times`}${n > MOST_RETRIES ? ` (here ${MOST_RETRIES}, the most Replayable tries)` : ''}`).join(' or ');

// ── A test the code expects to fail ──────────────────────────────────────────
// Its marks, each { line, text, kind }: 'strict' (a pass fails the test: xfail(strict=True), or plain
// xfail under xfail_strict = true; unittest's expectedFailure; test.fail('…') and test.fail() in it;
// it.failing / test.fails; CodeceptJS's }).fails()), 'soft' (xfail without strict: a pass is fine too),
// 'unknown' (the file cannot say it: under a condition, for one error, for some rows, not run at all,
// pytest.xfail() where it is reached, .throws(…)). On the test, on its class, its module, its describe.
const EXPECTS = /xfail|expectedFailure|\.fail(?:s|ing)?\b|\.throws\s*\(/;
const XFAIL_STRICT = /^\s*xfail_strict\s*=\s*(?:true|1|yes|on)\b/im;
const PY_LINE = (l) => noStrings(l || '').replace(/#.*$/, '');
const indentOf = (l) => (l || '').match(/^\s*/)[0].length;
// The inside of the parentheses that follow (null: none follow, false: they do not close).
const argsAfter = (t) => { const m = t.match(/^\s*\(/); if (!m) return null; let depth = 0; for (let c = m[0].length - 1; c < t.length; c++) { if ('([{'.includes(t[c])) depth++; else if (')]}'.includes(t[c]) && --depth === 0) return t.slice(m[0].length, c); } return false; };
const topLevel = (t) => { const out = []; let depth = 0, from = 0; for (let c = 0; c < t.length; c++) { if ('([{'.includes(t[c])) depth++; else if (')]}'.includes(t[c])) depth--; else if (t[c] === ',' && !depth) { out.push(t.slice(from, c)); from = c + 1; } } out.push(t.slice(from)); return out.map(x => x.trim()).filter(Boolean); };
/** What pytest's xfail says, from the words after "xfail" (strings taken out). */
function xfailKind(after, strict) {
  const args = argsAfter(after);
  if (args === null) return strict ? 'strict' : 'soft';
  if (args === false) return 'unknown';
  const each = topLevel(args);
  if (each.some(a => !/^\w+\s*=/.test(a) || /^(?:condition|raises|run)\s*=/.test(a))) return 'unknown';
  const said = each.find(a => /^strict\s*=/.test(a));
  if (!said) return strict ? 'strict' : 'soft';
  return /=\s*True$/.test(said) ? 'strict' : /=\s*False$/.test(said) ? 'soft' : 'unknown';
}
// The decorators right above a line of Python (`i` from 0): [{ line, text }], each with the lines it goes on over.
function decoratorsAbove(raw, i) {
  const out = [], at = indentOf(raw[i]);
  let chunk = [];
  for (let k = i - 1; k >= 0 && i - k <= 40; k--) {
    const l = PY_LINE(raw[k]);
    if (!l.trim()) break;
    chunk.unshift(l);
    if (indentOf(l) === at && /^\s*@/.test(l)) { out.unshift({ line: k + 1, text: chunk.join(' ') }); chunk = []; }
    else if (indentOf(l) <= at && !/^\s*[)\]}]/.test(l)) break;
  }
  return out;
}
// A whole statement of Python from its first line: the lines it goes on over while a bracket is open.
const statementFrom = (raw, k) => { let t = '', depth = 0; for (let n = k; n < Math.min(raw.length, k + 30); n++) { const l = PY_LINE(raw[n]); t += ` ${l}`; for (const c of l) depth += '([{'.includes(c) ? 1 : ')]}'.includes(c) ? -1 : 0; if (depth <= 0) break; } return t; };
const pyMark = (text, strict) => {
  if (/^\s*@(?:unittest\.)?expectedFailure\b/.test(text)) return 'strict';
  // xfail for some rows of it (pytest.param(…, marks=pytest.mark.xfail)): the file cannot say it.
  if (/\bmarks\s*=/.test(text) && /\bxfail\b/.test(text)) return 'unknown';
  const x = text.match(/(?:^|[^\w.])(?:pytest\.)?mark\.xfail\b/);
  return x ? xfailKind(text.slice(x.index + x[0].length), strict) : null;
};
/**
 * The marks of a test of the code that say it is expected to fail. `part`: its lines (from 1); the rest: the
 * file's lines as they are and as they count, the parts of its tests, and whether xfail is strict for all.
 */
function marksOfTest(path, text, part, { raw = String(text).split(/\r?\n/), lines = null, tests = [], strict = false } = {}) {
  const out = [], said = (line, kind) => { if (kind && !out.some(x => x.line === line)) out.push({ line, kind, text: (raw[line - 1] || '').trim().slice(0, 120) }); };
  const i = part.from - 1;
  if (/\.py$/i.test(path)) {
    const decorated = (k) => { for (const d of decoratorsAbove(raw, k)) said(d.line, pyMark(d.text, strict)); };
    decorated(i);
    // Its class: the decorators above it, its own pytestmark.
    if (indentOf(raw[i]) > 0) {
      let k = i - 1;
      while (k >= 0 && (!PY_LINE(raw[k]).trim() || indentOf(raw[k]) >= indentOf(raw[i]))) k--;
      if (k >= 0 && /^\s*class\b/.test(raw[k])) {
        decorated(k);
        for (let n = k + 1; n < i; n++) if (indentOf(raw[n]) === indentOf(raw[i]) && /^\s*pytestmark\s*=/.test(raw[n])) said(n + 1, pyMark(statementFrom(raw, n), strict));
      }
    }
    // Its module.
    raw.forEach((l, n) => { if (/^pytestmark\s*=/.test(l)) said(n + 1, pyMark(statementFrom(raw, n), strict)); });
    // Where it is reached, in the test.
    for (let n = part.from; n < Math.min(part.to, raw.length); n++) if (/(?:^|[^\w.])pytest\.xfail\s*\(/.test(PY_LINE(raw[n]))) said(n + 1, 'unknown');
    return out;
  }
  if (!JS_CODE.test(path)) return out;
  const l = lines || uncommented(text);
  const FAIL_CALL = /(?<![\w$.])test\.fail\s*\(/, ALWAYS = /test\.fail\s*\(\s*\)/;
  // At its head: test.fail('…', …), it.failing('…', …), test.fails('…', …).
  if (/^\s*(?:test|it|specify)(?:\.\w+)*\.(?:fail|fails|failing)\b(?:\.\w+)*\s*\(/.test(l[i] || '')) said(part.from, 'strict');
  // In it: test.fail() for this test; test.fail(condition, …) only when that holds.
  for (let n = part.from; n < Math.min(part.to, l.length); n++) { const t = noStrings(l[n] || ''); if (FAIL_CALL.test(t)) said(n + 1, ALWAYS.test(t) ? 'strict' : 'unknown'); }
  // Where it closes: }).fails(), or .throws(…) for one error.
  const end = closingOf(l, i, Math.max(part.to, part.from) + 1);
  if (end) {
    const CLOSE = /^\s*(?:\.\w+\([^()]*\)\s*)*\.(fails|throws)\s*\(/;
    let at = end.k, m = end.after.match(CLOSE);
    for (let k = end.k + 1; !m && k <= end.k + 3 && /^\s*\./.test(l[k] || ''); k++) { m = noStrings(l[k]).match(CLOSE); at = k; }
    if (m) said(at + 1, m[1] === 'fails' ? 'strict' : 'unknown');
  }
  // In a describe of it, or in the file, outside every test: test.fail(…) for all of them.
  const inTest = (n) => tests.some(p => p.from - 1 < n && n < p.to);
  const DESCRIBE = /^\s*(?:test\.)?(?:describe|context|suite)(?:\.\w+)*\s*\(/;
  l.forEach((x, n) => {
    const t = noStrings(x || '');
    if (!FAIL_CALL.test(t) || /test\.fail\s*\(\s*""/.test(t) || n === i || inTest(n)) return;
    let from = 0, to = l.length - 1;
    for (let k = n - 1; k >= 0; k--) if (DESCRIBE.test(l[k])) { const e = closeOf(l, k, k + 5000); if (e != null && e >= n) { from = k; to = e; break; } }
    if (from <= i && i <= to) said(n + 1, ALWAYS.test(t) ? 'strict' : 'unknown');
  });
  return out;
}

// ── Never less than the checker before ───────────────────────────────────────
// The checker people ran until this one (live/: its account, frozen as it was on 2026-12-04) runs
// on the same files, and what it asks that this one does not is added to this one's lists, as this
// one's own: where this account says that everything is accounted for, that one says it too. (What
// it says that asks for nothing is not added: "No test was found in this folder" where this one
// reads tests, the helpers no test calls that it gives only to know, its counts.)

/**
 * What the code holds, and what of it the file does not account for: this checker's account
 * (accountAlone), with what the account of 2026-12-04 asks and it does not (withLive).
 * files: [{ path, text, outside }]; `outside`: beyond "source.part" (its tests are somebody
 * else's, its helpers count when a test of the part calls them). `data`: other files of the
 * repository that a step may cite: [[path, lines, text?]]. `runner`: the files of the build server
 * ([[path, text]]), read for how many times a failed test is tried again, and for nothing else.
 */
function accountFor(doc, files, data = [], runner = []) {
  return withLive(accountAlone(doc, files, data, runner), live.accountFor(doc, files, data));
}

// An action's "why" that names the tests that call its helper and do not do it asks something of its
// own; the others ask the same (a step that does it), said otherwise.
const perTest = (why) => (/^not in /.test(String(why || '')) ? String(why) : '');
const placeOfUnknown = (u) => String(u).replace(/ \((?:there is no such file|the file has \d+ lines)\)$/, '');
/**
 * Adds to `a` (an account of this checker) what `before` (the live account of the same files) asks
 * and `a` does not: a test, a line, a place or a step `before` names in one of its lists and `a` does
 * not name in the same list; on a line both name, the tests and the values `before` names there and
 * `a` does not. A test of the code it adds is counted (tests = converted + left out + missing, as the
 * upload page checks). Returns `a`.
 */
// Four sentences of the live checker call a right conversion wrong (review of 2026-12-06, F11): it reads
// Playwright's `.not.` before a state as the state itself, so `not.toBeDisabled()` converted as
// "enabled" was said to differ, and a person was asked to read a note about a step that is right.
// Such a sentence is not carried over where it is said of such a line and this checker, which reads
// the line as it is written, says nothing of that step. Nothing else of the live checker is left out.
const LIVE_MISREADS = [
  ['the code says that it is not there, the check says that it is', /\.not\s*\.\s*toBeInViewport\s*\(/],
  ['the code says disabled, the check is "enabled"', /\.not\s*\.\s*toBeDisabled\s*\(/],
  ['the code says enabled, the check is "disabled"', /\.not\s*\.\s*toBeEnabled\s*\(/],
  ['the code says how many, the check says at least or at most', /\.not\s*\.\s*toHave(?:Count|Length)\s*\(/],
];
const liveMisread = (d) => LIVE_MISREADS.some(([how, line]) => d?.how === how && line.test(String(d?.text || '')));

function withLive(a, before) {
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const at = (m) => `${m.file}:${m.line}`;
  const carry = (name, key, merge = () => {}) => {
    const mine = new Map();
    for (const x of a[name]) if (!mine.has(key(x))) mine.set(key(x), x);
    let added = 0;
    for (const x of before[name] || []) {
      const here = mine.get(key(x));
      if (here) { merge(here, x); continue; }
      const y = copy(x); a[name].push(y); mine.set(key(x), y); added++;
    }
    return added;
  };
  const union = (list, more) => { for (const x of more || []) if (!list.includes(x)) list.push(x); };
  // Tests of the code in no "from" and not left out.
  a.tests += carry('missingTests', at);
  // Assertions no check of (these) tests cites: the line, and the tests it is not checked in.
  carry('missingAssertions', at, (here, x) => { here.tests = here.tests || []; union(here.tests, x.tests); });
  // Other lines a test stands on (a wait, a look, an answer, a setting…): the line, as what.
  carry('missingOthers', (m) => `${at(m)} ${m.what}`);
  // Actions no step does: the line, and the tests that call its helper and do not do it.
  carry('missingActions', (m) => `${at(m)} ${perTest(m.why)}`);
  // Values the tests hand over that no step holds: the place, and each value.
  carry('missingValues', at, (here, x) => { here.values = here.values || []; union(here.values, x.values); });
  // Lines cited that are not in the code.
  carry('unknownLines', placeOfUnknown);
  // Steps that stand for too many lines.
  carry('crowded', (c) => `${c.at} ${c.what}`);
  // Steps that differ from their line (looser, of another element, conditional where the code is not,
  // in another order…): one without a reason asks for one where this account has none without a
  // reason there; one with a reason is read by a person, as this account's are.
  // A difference is of one step at one line: two tests that differ at the same line are two.
  const differs = new Map(), which = (d) => `${d.at}|${d.where || d.how}`;
  for (const d of a.differs) differs.set(which(d), (differs.get(which(d)) || false) || !d.note);
  for (const d of before.differs || []) {
    const here = differs.get(which(d));
    if (here === true || (here === false && d.note)) continue;
    if (here === undefined && liveMisread(d)) continue;
    a.differs.push(copy(d)); differs.set(which(d), (here || false) || !d.note);
  }
  // A line asked of a test is not one "that no test calls" as well.
  const asked = new Set([...a.missingAssertions, ...a.missingOthers].map(at));
  a.unused = a.unused.filter(k => !asked.has(k));
  return a;
}

/** The steps that hold a word that is nowhere in the code or its data (`texts`), as this checker and
 *  as the one of 2026-12-04 find them. */
function strangeIn(doc, texts) {
  const own = notInCode(doc, wordsOfTexts(texts)), key = (s) => `${s.where}\n${s.text}`, said = new Set(own.map(key));
  return [...own, ...live.notInCode(doc, live.wordsOfTexts(texts)).filter(s => !said.has(key(s)))];
}
/** Where the file holds a password or a token of the code: as this checker reads the code (`files`
 *  of the repository, `part` the folder the file is about, `settings` the texts of its settings
 *  files), and as the one of 2026-12-04 read it. */
function leaksIn(doc, files, part, settings = []) {
  const own = leaksOf(doc, secretValues([...automationOf(files, part).map(f => f.text), ...settings].map(withoutAddressPaths)));
  const then = live.leaksOf(doc, live.secretValues([...files.filter(f => !f.outside || live.AUTOMATION.test(f.text)).map(f => f.text), ...settings].map(withoutAddressPaths)));
  return [...new Set([...own, ...then])];
}
// The one exception, for both: a path of an address ("/change-password", no space in it) that the
// code gives to a name ending in PATH, URL or ROUTE (CHANGE_PASSWORD_PATH) is an address the file
// may hold, though the name says password. Only that giving is taken out of what is read: the same
// text given to another name, typed into a password field or written without quotes stays a password.
const ADDRESS_NAMED = /(?:path|url|route)["'`]?$/i;
const GIVEN_ADDRESS = /(["'`]?\b[\w.-]{1,400}["'`]?\s*(?::|=>|=(?!=))\s*)(["'`])(\/[^\s"'`\\]*)\2/g;
const withoutAddressPaths = (text) => String(text).replace(GIVEN_ADDRESS, (all, name, quote) => (ADDRESS_NAMED.test(name.trim().replace(/\s*(?::|=>|=)$/, '').trim()) ? `${name}${quote}${quote}` : all));

/**
 * What the code holds, and what of it the file does not account for, as this checker reads it
 * alone (accountFor adds what the checker before it asks).
 */
const LOOK = 'a look for something on the page (Cypress fails when it is not there)';
function accountAlone(doc, files, data = [], runner = []) {
  const code = files.filter(f => CODE_FILE.test(f.path)).map(f => ({ ...f, path: tidyPath(f.path) }));
  const byPath = new Map(code.map(f => [f.path, f]));
  const byName = new Map();
  for (const f of code) { const n = f.path.split('/').pop(); if (!byName.has(n)) byName.set(n, []); byName.get(n).push(f.path); }
  const known = new Map();
  const fileOf = (p) => {
    if (byPath.has(p)) return p;
    if (!known.has(p)) known.set(p, (byName.get(p.split('/').pop()) || []).find(x => x.endsWith(`/${p}`) || p.endsWith(`/${x}`)) || null);
    return known.get(p);
  };

  // Each Replayable test: which of its steps, and of its pieces' steps, cite which line.
  const add = (map, key, s) => { if (!map.has(key)) map.set(key, []); map.get(key).push(s); };
  const piecesById = new Map((doc.pieces || []).map(p => [p.id, p]));
  // What a step does: itself, or the steps of the piece or the group it stands for.
  const doing = (s, depth = 0) => (depth > 12 ? [] : typeof s.use === 'string' ? (piecesById.get(s.use)?.steps || []).flatMap(x => doing(x, depth + 1)) : Array.isArray(s.steps) ? s.steps.flatMap(x => doing(x, depth + 1)) : doneBy(s) ? [s] : []);
  const cites = (steps) => {
    const checks = new Map(), acts = new Map(), others = new Set();
    for (const s of steps) {
      const check = isCheck(s);
      for (const [p, n] of placesOfStep(s)) {
        const f = fileOf(p); if (!f) continue;
        const key = `${f}:${n}`;
        others.add(key);
        if (check) add(checks, key, s);
        for (const x of doing(s)) add(acts, key, x);
      }
    }
    return { checks, acts, others };
  };
  const onlyIf = new Map(), groups = [], placeOfStep = new Map();
  // The steps that are done for each item: inside a loop of the file, or of a test with rows.
  const forEachItem = new Set();
  const readSteps = (list, where) => {
    const { steps, uses, conditional, looped } = stepsIn(list);
    for (const [s, c] of conditional) onlyIf.set(s, c);
    for (const s of looped || []) forEachItem.add(s);
    for (const s of steps) if (s && typeof s === 'object' && !placeOfStep.has(s)) placeOfStep.set(s, where);
    for (const s of steps) if (s && (s.ifShown || s.ifNotShown || s.ifText || s.whileShown || s.optional === true)) groups.push({ s, where });
    return { ...cites(steps), steps, uses };
  };
  const pieces = new Map((doc.pieces || []).map(p => [p.id, readSteps(p.steps, `piece ${p.id}`)]));
  const closure = (uses, seen = new Set()) => { for (const id of uses) if (!seen.has(id) && pieces.has(id)) { seen.add(id); closure(pieces.get(id).uses, seen); } return seen; };
  const made = (doc.tests || []).map((t) => { const own = readSteps(t.steps, `test ${t.id}`); const used = [...closure(own.uses)]; return { test: t, used, sets: [own, ...used.map(id => pieces.get(id))] }; });
  for (const m of made) if (Array.isArray(m.test.rows) && m.test.rows.length > 1) for (const set of m.sets) for (const s of set?.steps || []) forEachItem.add(s);
  // The lines the checks of a test cite that run: written out with its rows, the pieces with what
  // they are given and its loops, a check in a loop over an empty list never runs and checks
  // nothing. (null where it cannot be written out: the file has problems the checker names first.)
  const running = new Map();
  const runs = (t) => {
    if (!running.has(t)) {
      let keys = new Set();
      const walk = (list) => { for (const s of list) { if (isCheck(s)) for (const [p, n] of placesOfStep(s)) { const f = fileOf(p); if (f) keys.add(`${f}:${n}`); } if (Array.isArray(s.steps)) walk(s.steps); } };
      try { for (const row of rowsOf(t)) walk(expand(t.steps, { ...doc, pieceMap: piecesById }, row || {})); } catch { keys = null; }
      running.set(t, keys);
    }
    return running.get(t);
  };
  const ran = (m, key) => runs(m.test)?.has(key) ?? true;
  const checkedBy = (list, key) => list.flatMap(m => (ran(m, key) ? m.sets.flatMap(s => s.checks.get(key) || []) : []));
  const doneIn = (list, key) => list.flatMap(m => m.sets.flatMap(s => s.acts.get(key) || []));
  const citedBy = (list, key) => list.some(m => m.sets.some(s => s.others.has(key)));
  const anyCheck = new Set(made.flatMap(m => m.sets.flatMap(s => [...s.checks.keys()]).filter(k => ran(m, k))));
  const anyCite = new Set(made.flatMap(m => m.sets.flatMap(s => [...s.others])));

  const left = (doc.notConverted || []).map(n => ({ ...n, path: fileOf(tidyPath(n.file)) || tidyPath(n.file) }));
  const leftByFile = new Map();
  for (const n of left) { if (!leftByFile.has(n.path)) leftByFile.set(n.path, []); leftByFile.get(n.path).push(n); }
  const fromByFile = new Map();
  made.forEach((m, i) => { for (const f of m.test.from || []) { const p = fileOf(tidyPath(f.file)); if (!p) continue; if (!fromByFile.has(p)) fromByFile.set(p, []); fromByFile.get(p).push({ i, said: f.test }); } });

  const automation = automationOf(code, typeof doc.source?.part === 'string' ? doc.source.part : '');
  // (The files the checker before did not read: those outside the part that it did not take for test code.)
  const extra = new Set(automation.filter(f => f.outside && !AUTOMATION_BEFORE.test(f.text)).map(f => f.path));
  const { parts, helpers, reach, steps: stepDefs } = callsOf(automation, { includes: codeceptIncludes(code), extra });
  // A step definition is asked of the scenarios whose sentences run it (below: what is done
  // where a sentence matches none the checker can read).
  const linesOf = new Map(code.map(f => [f.path, f.text.split(/\r?\n/)]));
  const partAt = (path, line) => (parts.get(path) || []).find(x => x.from <= line && line <= x.to) || null;
  // A line that asserts something of its own, in the words its file asserts with: not a .should(…)
  // whose function asserts on lines of its own that are asked in the same part, and not what
  // CodeceptJS only tries (lines.js: notOwnAssertions).
  const words = new Map(), ownless = new Map();
  const wordsOf = (path) => { if (!words.has(path)) words.set(path, assertionWordsOf(path, byPath.get(path)?.text ?? '')); return words.get(path); };
  const isAssertionAt = (raw, path) => isAssertion(raw, path, wordsOf(path));
  const asserts = (raw, path, line, depth = 0) => {
    if (!isAssertionAt(raw, path)) return false;
    if (!ownless.has(path)) ownless.set(path, notOwnAssertions(path, byPath.get(path)?.text ?? ''));
    const inner = ownless.get(path).get(line);
    if (inner === undefined || depth > 20) return true;
    if (inner === null) return false;
    const here = partAt(path, line), all = linesOf.get(path) || [];
    return !inner.some(n => partAt(path, n) === here && asserts(all[n - 1] || '', path, n, depth + 1));
  };

  // What the names in a line stand for, seen from where the line is.
  const definitions = definitionsOf(automation, data.filter(d => typeof d[2] === 'string').map(d => [d[0], d[2]]));
  // A file of locators alone does not look like automation: its names count when no other has them.
  let elsewhere = null;
  const defined = (name) => definitions.get(name) || definitions.get(name.toLowerCase().replace(/_/g, '')) || (elsewhere ||= definitionsOf(code.filter(f => !automation.includes(f)))).get(name) || null;
  const values = valuesIn(doc);
  const imported = new Map(), partials = new Map();
  const partialOf = (path) => { if (!partials.has(path)) partials.set(path, new Set([...(byPath.get(path)?.text || '').matchAll(/\bpartial\s+(?:class|struct|record)\s+(\w+)/g)].map(m => m[1]))); return partials.get(path); };
  const importsOf = (path) => { if (!imported.has(path)) imported.set(path, new Set((byPath.get(path)?.text.match(/^\s*(?:import|from|export \{|const \{?|using|require)\b.*$/gm) || []).join('\n').match(/[A-Za-z_$][\w$]*/g) || [])); return imported.get(path); };
  // (Of a name the files read before define, their definitions: one a file read only now defines too
  // makes no other element possible.)
  const before = (list) => { if (!list || !extra.size) return list; const own = list.filter(d => !extra.has(d.path)); return own.length ? own : list; };
  const framework = String(doc.source?.framework ?? '');
  const envAt = (path0, line0, text0) => ({ values, framework, member: (name) => before(defined(name)), names: (name, at = null) => {
    const found = defined(name);
    if (!found) return null;
    const { path, line, text } = at || { path: path0, line: line0, text: text0 };
    const others = found.filter(d => !(d.path === path && d.line === line));
    const here = partAt(path, line);
    const same = here ? others.filter(d => d.path === path && here.from <= d.line && d.line <= here.to) : [];
    if (same.length) return same;
    const inFile = others.filter(d => d.path === path);
    if (inFile.length) return inFile;
    // A C# class written in several files (partial): a member of another of its files.
    const mine = partialOf(path);
    const sameClass = mine.size ? others.filter(d => [...partialOf(d.path)].some(c => mine.has(c))) : [];
    if (sameClass.length) return sameClass;
    // Another file's: a member (login.title), a call (title()), or a name this file imports.
    return new RegExp(`[.\\]]\\s*${name.replace(/\$/g, '\\$')}\\b|\\b${name.replace(/\$/g, '\\$')}\\s*\\(|\\{\\s*${name.replace(/\$/g, '\\$')}\\s*\\}`).test(text) || importsOf(path).has(name) || /^[A-Z][A-Z0-9_]+$/.test(name) ? before(others) : null;
  } });
  // The statement of a line, and what it finds its element by: in it, in the chain and the
  // blocks it stands in, and behind their names. (What it compares with is no place.)
  const statement = (path, line) => statementAt(linesOf.get(path), line - 1, path);
  const places = new Map();
  const placeAt = (path, line) => {
    const key = `${path}:${line}`;
    if (!places.has(key)) {
      const text = statement(path, line), here = partAt(path, line);
      const bare = placeCode(text);
      // (Not the line that declares the test or the helper itself: its title is no place.)
      const around = headsOf(linesOf.get(path), line - 1, here ? here.from : 0).join('\n');
      const env = envAt(path, line, `${around}\n${text}`);
      const own = placeOf(`${bare}\n${around}`, env);
      // What it compares with may be how the step finds it ("has the text").
      places.set(key, own ? { place: own, said: placeOf(text, env) || own } : null);
    }
    return places.get(key);
  };

  const out = { files: 0, testFiles: 0, tests: 0, converted: 0, leftOut: 0, assertions: 0, checked: 0, leftOutLines: 0, otherTests: 0, otherFiles: 0, unused: [], untied: [],
    missingTests: [], missingAssertions: [], missingActions: [], missingOthers: [], missingValues: [], unknownLines: [], crowded: [], differs: [] };
  const covers = (n, line) => n.line != null && n.line <= line && line <= (Number.isInteger(n.to) ? n.to : n.line);
  // Left out everywhere at once: pictures a service compares, settings of the browser.
  const everywhere = new Set(left.filter(n => n.all).map(n => ({ pictures: 'a picture that is compared', settings: 'a setting of the browser' }[n.all])));
  const lineLeft = (path, line, test = null) => (leftByFile.get(path) || []).some(n => covers(n, line) && n.all == null && (n.test == null || test == null || meansTest(n.test, test)));
  const fileLeft = (path) => (leftByFile.get(path) || []).some(n => n.test == null && n.line == null && n.all == null);
  const differs = (at, how, steps, text) => { const said = steps.find(explained), step = steps.find(s => !explained(s)) || said; out.differs.push({ at, how, note: said ? said.note.trim() : null, text: text.slice(0, 140), where: (step && placeOfStep.get(step)) || '' }); };

  // Does what runs only if something is on the page stand for a condition of the code?
  // (In CodeceptJS, what it only tries is under a condition too; elsewhere tryTo is a function of the code.)
  const codeceptFile = new Map();
  const tries = (path) => { if (!codeceptFile.has(path)) codeceptFile.set(path, CODECEPT_FILE.test(byPath.get(path)?.text ?? '')); return codeceptFile.get(path); };
  const decides = (path, line) => { const l = linesOf.get(path); if (!l || !l[line - 1]) return false; const here = partAt(path, line); return [l[line - 1], l[line - 2] || '', ...headsOf(l, line - 1, here ? here.from - 1 : 0)].some(x => CONDITION.test(x) || (/\btryTo\s*\(/.test(x) && tries(path))); };
  const linesOfGroup = (s) => [s, ...(Array.isArray(s.steps) ? stepsIn(s.steps).steps : [])].flatMap(placesOfStep).map(([p, n]) => [fileOf(p), n]).filter(([p]) => p);
  const conditionOk = new Map();
  const hasCondition = (s) => { if (!conditionOk.has(s)) conditionOk.set(s, linesOfGroup(s).some(([p, n]) => decides(p, n))); return conditionOk.get(s); };

  // The requests the code gives a name, and what a line that waits for one means.
  let named = null;
  const asked = (path, line) => { named ||= automation.flatMap(f => (/\bcy\.intercept\s*\(/.test(f.text) ? interceptsOf(f.path, linesOf.get(f.path), n => envAt(f.path, 0, n).names(n)) : [])); const text = statement(path, line); return requestsOf(text, path, named, n => envAt(path, line, text).names(n)); };
  const asksFor = new Set();
  // Every test that waits for a request checks it: this one, with its method and its address.
  const compareRequests = (path, line, list) => {
    const key = `${path}:${line}`;
    if (asksFor.has(key)) return;
    asksFor.add(key);
    const raw = statement(path, line), env = envAt(path, line, raw), waited = asked(path, line);
    for (const m of list) {
      if (!citedBy([m], key)) continue;
      const own = checkedBy([m], key), checks = own.filter(s => s.check === 'request');
      if (!checks.length) { const all = [...own, ...m.sets.flatMap(x => x.steps).filter(s => placesOfStep(s).some(([p, n]) => fileOf(p) === path && n === line))]; differs(key, 'the code waits for a request, and no check "request" stands for it', all, raw); return; }
      for (const one of waited) { const how = checks.map(s => otherRequest(one, s, env)); if (how.every(Boolean)) { differs(key, how[0], checks, raw); return; } }
    }
  };

  // Does the line stand in a loop over a list, inside its test or helper? On its own line, or under a
  // line less indented than it (headsOf), down to where its test begins.
  const loopAround = (path, line) => {
    const lines = linesOf.get(path) || [], here = partAt(path, line), raw = lines[line - 1] || '';
    if (LOOP_OVER.test(noStrings(raw).split(/\bexpect\b|\bassert/)[0])) return true;
    return headsOf(lines, line - 1, here ? here.from : Math.max(0, line - 60)).some(l => LOOP_OVER.test(noStrings(l)));
  };
  const takesAll = (s) => forEachItem.has(s) || s.check === 'list' || s.check === 'count' || s.all === true || s.every != null || s.some != null || s.none != null || s.exactly != null || s.nth === 'each';
  const seen = new Set();
  const compare = (path, line, steps) => {
    const key = `${path}:${line}`;
    if (seen.has(key) || !steps.length) return;
    seen.add(key);
    const text = statement(path, line), env = envAt(path, line, text), place = placeAt(path, line);
    const unsaid = (s) => (onlyIf.has(s) && !explained(onlyIf.get(s)) && !hasCondition(onlyIf.get(s)) ? 'the check runs only if something is on the page, and the code has no condition there' : null);
    // Each thing the line says has a check of its own that says as much, of the same element.
    const read = readLines(text), judged = new Map();
    const waits = isRequestWait(text) ? asked(path, line) : [], wanted = waits.length === 1 ? waits[0] : null;
    // A line in a loop of the code is checked for each item: by a check inside a "forEach" or a "repeat",
    // by one that takes them all (a check "list", a count, "all"), by a test with rows, or by a check for
    // each (several cite the line). One check of one element stands for the first item only.
    if (loopAround(path, line)) for (const all of steps) if (all.length === 1 && !explained(all[0]) && !takesAll(all[0])) { differs(key, 'the line stands in a loop of the code, and one check of one element stands for it: put it in a "forEach", make it a check "list" or a count, or write a check for each', all, text); return; }
    // Two assertions written on one line are two: a check for each (the first alone would stand for both).
    const many = assertionsOnLine(text);
    if (many > 1) for (const all of steps) if (all.length < many && !all.some(explained)) { differs(key, `the line holds ${many} assertions, and ${all.length === 1 ? 'one check stands' : `${all.length} checks stand`} for it: a check for each`, all, text); return; }
    const how = (said, s) => { if (!judged.has(s)) judged.set(s, new Map()); const j = judged.get(s); if (!j.has(said)) j.set(said, (said ? differsFromSaid(said, s, env) : null) || otherPlace(place, s, env) || otherChain(text, s, env) || waitsShorter(text, s) || trimsButExact(text, s) || unsaid(s)); return j.get(said); };
    for (const said of read.length ? read : [null]) for (const all of steps) {
      const found = all.slice(0, 60).map(s => ({ s, how: how(said, s) || (wanted && s.check === 'request' ? otherRequest(wanted, s, env) : null) }));
      if (!found.length || found.some(f => !f.how)) continue;
      const best = found.find(f => explained(f.s)) || found.find(f => !/looks at|something is on the page|only says/.test(f.how)) || found.find(f => !/looks at|something is on the page/.test(f.how)) || found[0];
      differs(key, best.how, found.map(f => f.s), text);
      return;
    }
  };
  // The line asserts something, for these Replayable tests (each code test has its own).
  // `counted`: it is an assertion of the code; what a test waits for is asked for all the same.
  const tied = new Set();          // the lines that were asked of a test, or counted with one
  let askedLines = 0;              // the lines asked of the tests: none, and the checker cannot read how the code checks
  // A sentence of a scenario that is left out (notConverted on its line of the .feature) leaves
  // out, for that scenario, what its step definition runs, and nothing that another sentence of
  // the scenario still runs.
  const reachOf = (id) => { const h = helpers.get(id); return h ? reach(h.path, h.part) : new Map(); };
  const leftBySentence = (o, path, line) => {
    if (!/\.feature$/i.test(o.path)) return false;
    const gone = (leftByFile.get(o.path) || []).filter(n => n.all == null && n.line != null && (n.test == null || meansTest(n.test, o.name)));
    const part = gone.length && partAt(path, line);
    if (!part) return false;
    const id = `${path}:${part.from}`;
    const running = (stepDefs.sentences.get(`${o.path}:${o.part.from}`) || []).filter(x => x.targets.some(t => t === id || reachOf(t).has(id)));
    return running.length > 0 && running.every(x => gone.some(n => covers(n, x.line)));
  };
  const needsCheck = (path, line, owners, { text, what = 'assertion', any = false, counted = true }) => {
    const key = `${path}:${line}`;
    tied.add(key); askedLines++;
    if (counted) out.assertions++;
    const miss = (m) => (counted ? out.missingAssertions.push(m) : out.missingOthers.push({ file: path, line, text, what, why: m.why }));
    const ok = () => { if (counted) out.checked++; }, gone = () => { if (counted) out.leftOutLines++; };
    if (lineLeft(path, line) && !(leftByFile.get(path) || []).some(n => covers(n, line) && n.test != null)) { gone(); return; }
    if (any) {
      if (anyCheck.has(key)) { ok(); compare(path, line, made.map(m => checkedBy([m], key))); return; }
      if (fileLeft(path)) { gone(); return; }
      miss({ file: path, line, text, what, why: anyCite.has(key) ? 'cited, but by no check' : '', tests: [] });
      return;
    }
    const lacking = [];
    const steps = [];
    let cited = false;
    for (const o of owners) {
      const own = checkedBy(o.made, key);
      if (own.length) steps.push(own);
      else if (!lineLeft(path, line, o.name) && !leftBySentence(o, path, line)) { lacking.push(o.name); cited = cited || citedBy(o.made, key); }
    }
    if (!lacking.length) { if (steps.length) ok(); else gone(); compare(path, line, steps); return; }
    miss({ file: path, line, text, what, why: cited ? 'cited, but by no check' : '', tests: owners.length > 1 ? lacking : [] });
  };
  const needsCite = (path, line, list, text, kind) => {
    const key = `${path}:${line}`;
    if (lineLeft(path, line) && !(list ? citedBy(list, key) : anyCite.has(key)) && kind === 'an answer put in place of the server\'s' && list && list.length && partAt(path, line)?.kind === 'test') { differs(key, 'the answer is left out and the test is not: what it checks afterwards stands on that answer. Give it with "answer", or leave the whole test out', [], text); return; }
    if (list ? citedBy(list, key) : anyCite.has(key)) { if (kind === 'a wait for a request') compareRequests(path, line, list || made); return; }
    if (lineLeft(path, line) || fileLeft(path) || (kind && everywhere.has(kind))) return;
    out.missingOthers.push({ file: path, line, text, what: kind });
  };
  // The line does something: some step does it too, to the same element, with the same text.
  const typedSecrets = new Map();
  const secretNames = new Set((doc.settings || []).filter(x => x.secret === true).map(x => x.name));
  const needsAct = (path, line, list, text) => {
    const key = `${path}:${line}`;
    const perTest = (list || made).map(m => [...new Set(doneIn([m], key))]).filter(l => l.length);
    const steps = [...new Set(perTest.flat())];
    if (!steps.length) {
      if (lineLeft(path, line) || fileLeft(path)) return;
      out.missingActions.push({ file: path, line, text, why: (list ? citedBy(list, key) : anyCite.has(key)) ? 'cited, but by no step that does it' : '' });
      return;
    }
    const raw = statement(path, line), env = envAt(path, line, raw), place = placeAt(path, line);
    const does = readAction(raw);
    // An option that is clicked is chosen from its list: the list is another element.
    const found = steps.slice(0, 60).map(s => ({ s, how: differsFromAction(raw, s, env) || (does?.does === 'click' && s.choose != null ? null : otherPlace(place, s, env) || otherChain(raw, s, env)) }));
    for (const f of found) { const m = does?.does === 'type' && !f.how && typeof f.s.type === 'string' && f.s.type.match(/^\{\{\s*(\w+)\s*\}\}$/); const l = m && secretNames.has(m[1]) && does.value.trim().match(/^(['"])((?:\\.|(?!\1)[^\\\n\r])+)\1$/); if (l) { if (!typedSecrets.has(m[1])) typedSecrets.set(m[1], new Map()); typedSecrets.get(m[1]).set(l[2], key); } }
    const right = new Set(found.filter(f => !f.how).map(f => f.s));
    if (perTest.every(l => l.some(s => right.has(s) || !found.some(f => f.s === s))) || seen.has(key)) return;
    seen.add(key);
    const wrong = perTest.find(l => !l.some(s => right.has(s)));
    found.splice(0, found.length, ...found.filter(f => wrong.includes(f.s)));
    differs(key, (found.find(f => explained(f.s)) || found.find(f => !/looks at/.test(f.how)) || found[0]).how, wrong, raw);
  };

  // The tests of the code, and which Replayable tests stand for each.
  const owners = [];       // { path, part, name, made }
  const hookReach = new Set();
  for (const f of code) {
    const mine = parts.get(f.path) || [];
    const found = mine.filter(p => p.kind === 'test');
    if (f.outside) { if (found.length) { out.otherTests += found.length; out.otherFiles++; } continue; }
    out.files++;
    out.tests += found.length;
    // What runs before or after every test from a file of its own (a support file, Cucumber's hooks).
    if (!found.length) { for (const p of mine.filter(x => x.kind === 'hook')) linesOf.get(f.path).slice(p.from - 1, p.to).forEach((raw, i) => { if (asserts(raw, f.path, p.from + i)) needsCheck(f.path, p.from + i, [], { text: raw.trim().slice(0, 120), any: true }); }); continue; }
    out.testFiles++;
    const from = fromByFile.get(f.path) || [], leftHere = leftByFile.get(f.path) || [];
    const used = new Set();
    const stands = found.map(t => from.filter((x, k) => meansTest(x.said, t.name) && (used.add(k), true)).map(x => x.i));
    // A test whose title is only variables is meant by what is said of this file and of no other test in it.
    found.forEach((t, k) => { if (!stands[k].length && !plainLetters(t.name.replace(VARIABLE, ''))) stands[k] = from.filter((x, n) => !used.has(n)).map(x => x.i); });
    found.forEach((t, k) => {
      if (stands[k].length) {
        out.converted++; owners.push({ path: f.path, part: t, name: t.name, made: [...new Set(stands[k])].map(i => made[i]) });
        // A test the code skips whatever happens is listed, not converted (the instructions' rule on tests
        // the code skips): converted, it runs here and counts, and the code never runs it. The test's own
        // note may say why it runs here; or the line of the skip is left out with the reason.
        const skip = skippedAlways(linesOf.get(f.path), t);
        if (skip && !lineLeft(f.path, skip.line, t.name)) {
          const tests = [...new Set(stands[k])].map(i => made[i].test), said = tests.find(explained);
          out.differs.push({ at: `${f.path}:${skip.line}`, how: 'the code skips this test, and the file has it as a test that runs: list it in "notConverted" (skipped in the code), or say in the test\'s "note" why it runs here', note: said ? said.note.trim() : null, text: skip.text, where: `test ${tests.map(x => x.id).slice(0, 3).join(', ')}` });
        }
        return;
      }
      const counted = linesOf.get(f.path).slice(t.from - 1, t.to).filter((l, k) => asserts(l, f.path, t.from + k) && tied.add(`${f.path}:${t.from + k}`)).length;
      const gone = leftHere.find(n => n.test != null && n.line == null && meansTest(n.test, t.name));
      if (gone || fileLeft(f.path)) {
        out.leftOut++; out.assertions += counted; out.leftOutLines += counted;
        // "It is skipped in the code" is something that can be looked up.
        const own = linesOf.get(f.path);
        let up = t.from - 1; while (up > 0 && t.from - up < 12 && /^\s*(?:@|\[|#\[)/.test(own[up - 1])) up--;
        const around = [...own.slice(up, t.from), ...own.slice(t.from, Math.min(t.to, t.from + 4)).filter(l => /skip|pending|todo|fixme/i.test(l)), ...headsOf(own, t.from - 1, 0), ...annotationsOfClass(own, t.from - 1)].join('\n');
        if (gone && /\bskip|\bdisabled in the code|\bignored in the code/i.test(`${gone.why} ${gone.what}`) && !SKIPPED.test(around)) differs(`${f.path}:${t.from}`, 'it is left out as skipped, and the code does not skip it', [], t.name);
      } else { out.missingTests.push({ file: f.path, line: t.from, test: t.name }); out.assertions += counted; }
    });
    // What every test of the file does before and after: nothing to ask when none of them came over.
    if (!stands.some(s => s.length)) for (const p of mine.filter(x => x.kind === 'hook' || x.kind === 'top')) linesOf.get(f.path).slice(p.from - 1, p.to).forEach((raw, i) => { if (asserts(raw, f.path, p.from + i)) tied.add(`${f.path}:${p.from + i}`); });
    if (stands.some(s => s.length)) {
      const lines = linesOf.get(f.path);
      for (const p of mine.filter(x => x.kind === 'hook' || x.kind === 'top')) {
        for (const h of reach(f.path, p).keys()) hookReach.add(h);
        lines.slice(p.from - 1, p.to).forEach((raw, i) => {
          const line = p.from + i, text = raw.trim().slice(0, 120);
          if (p.kind === 'hook' && asserts(raw, f.path, line)) needsCheck(f.path, line, [], { text, any: true });
          else if (p.kind === 'hook' && isStateWait(raw)) needsCheck(f.path, line, [], { text, any: true, counted: false, what: 'a wait for what the page shows' });
          else if (p.kind === 'hook' && !isAction(raw, f.path) && onlyLooks(lines, line - 1) === 'text') needsCheck(f.path, line, [], { text, any: true, counted: false, what: LOOK });
          else if (p.kind === 'hook' && isAction(raw, f.path)) needsAct(f.path, line, null, text);
          else if (otherKind(raw, lines, line - 1)) needsCite(f.path, line, null, text, otherKind(raw, lines, line - 1));
        });
      }
    }
  }
  // What the configuration runs once before or after all tests (globalSetup: './global-setup.js').
  for (const f of code) if (CONFIG_FILE.test(f.path)) for (const m of f.text.matchAll(/\bglobal(?:Setup|Teardown)\s*:\s*(?:require\.resolve\(\s*)?(['"`])(\.{0,2}\/?[^'"`\n]+)\1/g)) {
    const at = joinPath(f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '', m[2]);
    const hit = [at, ...JS_ENDINGS.map(e => `${at}.${e}`)].find(c => parts.has(c));
    if (hit) for (const p of parts.get(hit)) { hookReach.add(`${hit}:${p.from}`); for (const h of reach(hit, p).keys()) hookReach.add(h); }
  }
  // What the last line of a Cypress command finds is what the command gives to those who call it.
  const handsOn = (h, line) => { const all = linesOf.get(h.path); return all.slice(Math.max(0, h.part.from - 1), h.part.from).some(l => /Commands\.(?:add|overwrite)/.test(l)) && all.slice(line, h.part.to).every(l => !l.trim() || /^[\s})\];,]*$/.test(l) || /^\s*\/\//.test(l)); };
  // The tests' own lines.
  const callers = new Map();      // helper → the owners that surely call it
  const reached = new Set(hookReach);
  for (const o of owners) {
    const lines = linesOf.get(o.path).slice(o.part.from - 1, o.part.to);
    const all = linesOf.get(o.path), looks = (i) => (isAction(lines[i], o.path) ? null : onlyLooks(all, o.part.from - 1 + i));
    const last = lines.reduce((n, raw, i) => (asserts(raw, o.path, o.part.from + i) || isWait(raw) || looks(i) ? i : n), -1);
    lines.forEach((raw, i) => {
      const line = o.part.from + i, text = raw.trim().slice(0, 120);
      if (asserts(raw, o.path, line)) needsCheck(o.path, line, [o], { text });
      else if (looks(i) === 'text') needsCheck(o.path, line, [o], { text, counted: false, what: LOOK });
      else if (i === last && ((isWait(raw) && !isRequestWait(raw)) || looks(i))) needsCheck(o.path, line, [o], { text, what: 'last thing the test waits for' });
      else if (isStateWait(raw)) { if (/alert/i.test(raw)) needsCite(o.path, line, o.made, text, 'a wait for an alert'); else needsCheck(o.path, line, [o], { text, counted: false, what: 'a wait for what the page shows' }); }
      else if (isAction(raw, o.path)) needsAct(o.path, line, o.made, text);
      else if (otherKind(raw, linesOf.get(o.path), line - 1)) needsCite(o.path, line, o.made, text, otherKind(raw, linesOf.get(o.path), line - 1));
    });
    for (const [h, sure] of reach(o.path, o.part)) { reached.add(h); if (sure) { if (!callers.has(h)) callers.set(h, []); callers.get(h).push(o); } }
  }
  // The helpers a test calls itself, on lines that always run and were not left out.
  const always = new Map();
  const callsAlways = (o, name) => {
    if (!always.has(o)) { const out1 = new Set(); linesOf.get(o.path).slice(o.part.from, o.part.to).forEach((raw, i) => { const line = o.part.from + 1 + i; if (!raw.trim() || /^\s*(?:\/\/|#|\*)/.test(raw) || lineLeft(o.path, line, o.name) || decides(o.path, line)) return; for (const m of raw.matchAll(/(?<![\w$])([A-Za-z_]\w*)\s*\(/g)) out1.add(m[1]); }); always.set(o, out1); }
    return always.get(o).has(name);
  };
  // The sentences of the scenarios brought over that match no step definition the checker can read
  // (or of a feature in a language it does not read): what they run is not known. They are named;
  // the other sentences are tied to their step definitions all the same.
  const scenarioOf = new Map(owners.filter(o => /\.feature$/i.test(o.path)).map(o => [`${o.path}:${o.part.from}`, o]));
  // (Rows past what the checker reads are accounted for when every one of them is left out.)
  const unlinked = stepDefs.unlinked.filter((u) => { const o = scenarioOf.get(`${u.path}:${u.scenario}`); return !!o && !(u.rows || [u.line]).every(n => lineLeft(u.path, n, o.name)) && !fileLeft(u.path); });
  // A step definition that no sentence surely runs may be theirs, or one whose sentence or pattern the
  // checker reads wrong: it is asked of any test, and so is what it calls.
  for (const id of stepDefs.parts) { const h = helpers.get(id); if (h && !byPath.get(h.path).outside && !reached.has(id)) for (const x of reachOf(id).keys()) reached.add(x); }
  // What a Then step runs: a helper there that does nothing but wait is that step's check.
  const thenReach = new Set();
  for (const [id, words] of stepDefs.keywords) if (words.has('Then') && helpers.has(id)) { thenReach.add(id); for (const x of reachOf(id).keys()) thenReach.add(x); }
  const onlyWaits = (h) => linesOf.get(h.path).slice(h.part.from, h.part.to).every((l) => { const t = l.trim(); return !t || /^(?:\/\/|#|\*|\/\*)/.test(t) || /^[\s{}()[\];,]*$/.test(t) || /^(?:try|finally|end)\b\s*\{?$/.test(t) || (isWait(l) && !isRequestWait(l)); });
  // The names that the code a test runs says without a call the checker can read: a parameter, a
  // callback handed on, a property read (a getter). A helper of that name may run there.
  let mentions = null;
  const mentioned = (name) => {
    if (!mentions) {
      mentions = new Set();
      const read = (path, from, to) => { for (const l of (linesOf.get(path) || []).slice(from - 1, to)) { const t = l.trim(); if (!t || /^(?:import|from|export\s*\{|using|require|package|(?:const|let|var)\s*\{[^}]*\}\s*=\s*require)\b/.test(t) || /^(?:\/\/|#|\*)/.test(t)) continue; for (const m of t.replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, '""').replace(/\/\/.*$/, '').matchAll(/[A-Za-z_$][\w$]*/g)) mentions.add(m[0]); } };
      for (const o of owners) read(o.path, o.part.from, o.part.to);
      for (const path of new Set(owners.map(o => o.path))) for (const p of parts.get(path) || []) if (p.kind === 'hook') read(path, p.from, p.to);
      for (const id of reached) { const h = helpers.get(id); if (h) read(h.path, h.part.from, h.part.to); }
    }
    return name.length >= 3 && mentions.has(name);
  };
  const namedOnly = new Set();     // assertions of helpers that nothing calls in a way the checker reads, and that are named
  // The helpers' lines: asked of every test that surely calls the helper.
  for (const [id, h] of helpers) {
    const f = byPath.get(h.path);
    // A step definition is asked of each scenario that runs it. One that no sentence runs is asked of
    // any test, as other code is whose calls cannot be read (or could not be, by the checker before),
    // even when nothing seems to call it: the checker may read a sentence or a call wrong.
    const step = stepDefs.parts.has(id), unread = UNREADABLE(f);
    const dead = !step && !unread && !UNREAD_BEFORE(f);
    if (!reached.has(id) && (f.outside || dead)) {
      const named = !f.outside && mentioned(h.name);
      linesOf.get(h.path).slice(h.part.from - 1, h.part.to).forEach((raw, i) => { if (!f.outside && asserts(raw, h.path, h.part.from + i)) { const key = `${h.path}:${h.part.from + i}`; if (named) { namedOnly.add(key); return; } out.unused.push(key); } });
      continue;
    }
    const sure = callers.get(id) || [];
    const anyTest = !sure.length || (unread && !BY_NAME(f));
    linesOf.get(h.path).slice(h.part.from - 1, h.part.to).forEach((raw, i) => {
      const line = h.part.from + i, text = raw.trim().slice(0, 120);
      if (asserts(raw, h.path, line)) needsCheck(h.path, line, sure, { text, any: anyTest });
      else if (thenReach.has(id) && isWait(raw) && !isRequestWait(raw) && onlyWaits(h)) needsCheck(h.path, line, sure, { text, any: anyTest, what: 'wait that is all its Then step checks' });
      else if (isStateWait(raw) && !WRAPPER.test(raw) && !/alert/i.test(raw)) needsCheck(h.path, line, sure, { text, any: anyTest, counted: false, what: 'a wait for what the page shows' });
      else if (!isAction(raw, h.path) && onlyLooks(linesOf.get(h.path), line - 1) === 'text' && !handsOn(h, line)) needsCheck(h.path, line, sure, { text, any: anyTest, counted: false, what: LOOK });
      else if (isAction(raw, h.path) && !WRAPPER.test(raw)) {
        needsAct(h.path, line, null, text);
        // Every test that calls the helper, on a line that always runs, does it, unless the helper
        // decides by itself.
        const key = `${h.path}:${line}`;
        if (!unread && sure.length > 1 && !decides(h.path, line) && doneIn(made, key).length && !lineLeft(h.path, line)) {
          const lacking = sure.filter(o => !doneIn(o.made, key).length && !lineLeft(h.path, line, o.name) && callsAlways(o, h.name));
          if (lacking.length) out.missingActions.push({ file: h.path, line, text, why: `not in ${lacking.length === 1 ? 'the test' : `${lacking.length} tests`} that ${lacking.length === 1 ? 'calls' : 'call'} it: ${lacking.slice(0, 3).map(o => `“${o.name}”`).join(', ')}${lacking.length > 3 ? ', …' : ''}` });
        }
      }
      else if (otherKind(raw, linesOf.get(h.path), line - 1)) needsCite(h.path, line, null, text, otherKind(raw, linesOf.get(h.path), line - 1));
    });
  }
  // What the suite's configuration makes of the browser.
  const partFolder = tidyPath(doc.source?.part || '').replace(/\/$/, '');
  const forPart = (path) => !partFolder || path.startsWith(`${partFolder}/`) || `${partFolder}/`.startsWith(path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '');
  for (const f of code) if (CONFIG_FILE.test(f.path) && forPart(f.path)) linesOf.get(f.path).forEach((raw, i) => { if (CONFIG_SETTING.test(raw) && !/:\s*(?:0|false|null|undefined|\[\s*\])\s*,?\s*$/.test(raw)) needsCite(f.path, i + 1, null, raw.trim().slice(0, 120), 'a setting of the browser'); });

  // How many more times a failed test is tried: what the file says, as the code says it.
  // For every test: "source.retries", compared with each line that says it for all of them (or that
  // line in notConverted). For a block or one test: the test's number ("retries", else the suite's),
  // and where the code gives one test its own, the test's own "retries". A number above 0 that
  // nothing in the code says is made up. (A test's own 0 never is: it only tries less.)
  const suiteNumber = Number.isInteger(doc.source?.retries) ? doc.source.retries : null;
  const forAll = new Map();
  const takeAll = (path, text, keys) => { for (const x of triesForAll(path, text, keys)) if (!forAll.has(`${path}:${x.line}`)) forAll.set(`${path}:${x.line}`, { file: path, ...x }); };
  for (const f of code) if ((CONFIG_FILE.test(f.path) || CUCUMBER_SETTINGS.test(f.path)) && forPart(f.path)) takeAll(f.path, f.text, true);
  // Jest's jest.retryTimes(n) in a file that holds no test (its setup file).
  for (const f of code) if (/retryTimes/.test(f.text) && forPart(f.path) && !(parts.get(f.path) || []).some(p => p.kind === 'test')) for (const x of triesOfSetup(f.path, f.text)) if (!forAll.has(`${f.path}:${x.line}`)) forAll.set(`${f.path}:${x.line}`, { file: f.path, ...x });
  for (const [path, , text] of data) if (typeof text === 'string' && TRIES_DATA.test(path) && forPart(tidyPath(path))) takeAll(tidyPath(path), text, TRIES_SETTINGS.test(path));
  for (const [path, text] of runner || []) if (typeof text === 'string' && typeof path === 'string') takeAll(tidyPath(path), text, false);
  const allSay = [...forAll.values()].filter(x => !lineLeft(x.file, x.line) && !fileLeft(x.file));
  for (const x of allSay) {
    const at = `${x.file}:${x.line}`;
    if (suiteNumber == null) { if (x.n == null || x.n.some(n => n > 0)) out.missingOthers.push({ file: x.file, line: x.line, text: x.text, what: 'a setting of the browser', why: 'how many times a failed test is tried again: say it in "source.retries", or leave this very line out with the reason' }); }
    // No step stands for it: the file says it in "source.retries", or leaves this very line out.
    else if (x.n && !x.n.map(capped).includes(suiteNumber)) out.missingOthers.push({ file: x.file, line: x.line, text: x.text, what: 'a setting of the browser', why: `the code tries a failed test again ${timesOf(x.n)}, and "source.retries" says ${suiteNumber}: say it in "source.retries", or leave this very line out with the reason` });
  }
  const allNumbers = allSay.some(x => x.n == null) ? null : allSay.flatMap(x => x.n.map(capped));
  const blocksOf = new Map(), told = new Map(), splitOf = new Map();
  // A number of tries the checker cannot read ([Retry(3)], this.retries(2), a flaky mark on a class):
  // the test's note says where the code says it, or that line is left out for it.
  const TRIES_WORD = /retr|rerun|flaky/i;
  const triesLeft = (path, test) => (leftByFile.get(path) || []).some(n => n.all == null && n.line != null && (n.test == null || test == null || meansTest(n.test, test)) && TRIES_WORD.test((linesOf.get(path) || [])[n.line - 1] || ''));
  let madeUp = null;
  for (const o of owners) {
    const text = byPath.get(o.path)?.text ?? '';
    if (!blocksOf.has(o.path)) blocksOf.set(o.path, triesOfBlocks(o.path, text));
    if (!splitOf.has(o.path)) splitOf.set(o.path, TRIES_HINT.test(text) ? { raw: text.split(/\r?\n/), lines: JS_CODE.test(o.path) ? uncommented(text) : null } : null);
    const own = splitOf.get(o.path) ? triesOfTest(o.path, text, o.part, splitOf.get(o.path)) : null;
    const block = own ? null : blocksOf.get(o.path).filter(b => b.from <= o.part.from && o.part.from <= b.to).sort((a, b) => a.from - b.from || a.line - b.line).pop() || null;
    for (const m of o.made) {
      const t = m.test, mine = Number.isInteger(t.retries) ? t.retries : null;
      const say = (x, how, note = null) => { const at = `${o.path}:${x.line}`, key = `${at}|${how}`; if (!told.has(key)) told.set(key, { at, how, text: x.text, tests: [], note }); told.get(key).tests.push(t.id); };
      if (own) {
        if (lineLeft(o.path, own.line, o.name) || !own.n) continue;
        if (mine == null) say(own, `the code tries this test again ${timesOf(own.n)}, whatever the others do: give the test its own "retries"`);
        else if (!own.n.map(capped).includes(mine)) say(own, `the code tries this test again ${timesOf(own.n)}, and its "retries" says ${mine}`);
      } else if (block) {
        const now = mine ?? suiteNumber ?? 0;
        if (!lineLeft(o.path, block.line, o.name) && block.n && !block.n.map(capped).includes(now)) say(block, `the code tries the tests of this block again ${timesOf(block.n)}, and the file ${timesOf([now])}`);
      } else if (mine != null && mine > 0) {
        if (!allSay.length) { if (!triesLeft(o.path, o.name)) say({ line: o.part.from, text: o.part.name || '' }, `the file tries this test again ${timesOf([mine])} ("retries"), and nothing the checker reads in the code says so`, explained(t) ? t.note.trim() : null); }
        else if (allNumbers && !allNumbers.includes(mine)) say({ line: o.part.from, text: o.part.name || '' }, `the code tries a failed test again ${timesOf(allSay.flatMap(x => x.n))}, and this test's "retries" says ${mine}`);
      } else if (mine == null && suiteNumber > 0 && !allSay.length && !triesLeft(o.path, o.name)) madeUp ||= `${o.path}:${o.part.from}`;
    }
  }
  for (const { at, how, text, tests, note } of told.values()) out.differs.push({ at, how, note, text, where: tests.length === 1 ? `test ${tests[0]}` : `tests ${tests.slice(0, 3).join(', ')}${tests.length > 3 ? ` and ${tests.length - 3} more` : ''}` });
  if (madeUp) differs('source.retries', `"source.retries" says ${suiteNumber}, and nothing the checker reads in the code tries a failed test again (a "retries" setting, --reruns, --retries, <RetryCount>, .retry(…))`, [], '');

  // A test the code expects to fail ("expectedToFail", "mayPass" beside it): as each test of the code it
  // stands for is marked, or the line of the mark left out with the reason. A mark the file cannot say is
  // left out; a mark nothing in the code says is made up; and a test that stands for a marked test and one
  // that is not would let the checks of the second only warn.
  const strictAll = data.some(([p, , text]) => typeof text === 'string' && /(?:^|\/)(?:pytest\.ini|setup\.cfg|tox\.ini|pyproject\.toml)$/i.test(tidyPath(p)) && forPart(tidyPath(p)) && XFAIL_STRICT.test(text));
  const marksOf = new Map(), marksSplit = new Map(), ownersOf = new Map(), markTold = new Set();
  for (const o of owners) {
    const text = byPath.get(o.path)?.text ?? '';
    if (EXPECTS.test(text) && !marksSplit.has(o.path)) marksSplit.set(o.path, { raw: text.split(/\r?\n/), lines: JS_CODE.test(o.path) ? uncommented(text) : null, tests: (parts.get(o.path) || []).filter(p => p.kind === 'test'), strict: strictAll });
    marksOf.set(o, EXPECTS.test(text) ? marksOfTest(o.path, text, o.part, marksSplit.get(o.path)) : []);
    for (const m of o.made) { if (!ownersOf.has(m.test)) ownersOf.set(m.test, []); ownersOf.get(m.test).push(o); }
  }
  const MARK = 'a mark that the test is expected to fail';
  for (const o of owners) {
    const all = marksOf.get(o), open = all.filter(x => !lineLeft(o.path, x.line, o.name));
    for (const m of o.made) {
      const t = m.test, marked = t.expectedToFail != null;
      const tell = (line, how, text, note = null) => { const at = `${o.path}:${line}`; if (markTold.has(`${at}|${how}|${t.id}`)) return; markTold.add(`${at}|${how}|${t.id}`); out.differs.push({ at, how, note, text, where: `test ${t.id}` }); };
      const ask = (x, why) => { if (!out.missingOthers.some(y => y.file === o.path && y.line === x.line && y.what === MARK)) out.missingOthers.push({ file: o.path, line: x.line, text: x.text, what: MARK, why }); };
      for (const x of open) {
        if (x.kind === 'unknown') ask(x, 'the code expects this test to fail only under a condition, with one error, for some of its rows or where a line is reached: leave this very line out with the reason');
        else if (!marked) ask(x, 'the code expects this test to fail: say it with "expectedToFail" and the reason, or leave this very line out with the reason');
        else if (x.kind === 'strict' && t.mayPass === true) tell(x.line, 'the code fails this test when every step of it passes, and the file lets it pass ("mayPass")', x.text);
        else if (x.kind === 'soft' && t.mayPass !== true) tell(x.line, 'the code lets this test pass too (xfail without strict), and the file fails it when every step passes: give it "mayPass": true', x.text);
      }
      if (!marked || all.length) continue;
      if ((ownersOf.get(t) || []).some(p => p !== o && marksOf.get(p).length)) tell(o.part.from, 'the file expects this test to fail, and of the tests of the code it stands for, this one is not expected to: its checks would only warn. Make it a test of its own', o.part.name || '');
      else tell(o.part.from, 'the file expects this test to fail ("expectedToFail"), and nothing the checker reads in the code says so', o.part.name || '', explained(t) ? t.note.trim() : null);
    }
  }

  // ── What could not be tied to a test ──
  // An assertion of the code that no test the checker can follow runs, and that is not left out:
  // the checks cannot be compared with it, whatever cites it. (An assertion in a helper of a
  // page object that nothing calls stays "for you to know": there it may well be unused.)
  const untied = new Map();
  const untie = (path, line, why) => { const key = `${path}:${line}`; if (!untied.has(key)) untied.set(key, { file: path, line, text: (linesOf.get(path)?.[line - 1] || '').trim().slice(0, 120), why }); };
  const unusedHere = new Set(out.unused);
  for (const f of code) {
    if (f.outside || /\.feature$/i.test(f.path)) continue;
    const ownTests = (parts.get(f.path) || []).some(p => p.kind === 'test') || TEST_NAME.test(f.path);
    linesOf.get(f.path).forEach((raw, i) => {
      const line = i + 1, key = `${f.path}:${line}`;
      if (tied.has(key) || !asserts(raw, f.path, line) || lineLeft(f.path, line) || fileLeft(f.path) || (unusedHere.has(key) && !ownTests)) return;
      const p = partAt(f.path, line);
      untie(f.path, line, namedOnly.has(key) ? `a test names “${p.name}” where the checker cannot see it called (a parameter, a callback, a property), so it cannot tell which tests run it` : !p || p.kind === 'top' ? 'it stands outside every test and helper the checker can read' : 'no test the checker can follow runs it');
    });
  }
  const placeOfKey = (key) => { const k = key.lastIndexOf(':'); return [key.slice(0, k), Number(key.slice(k + 1))]; };
  for (const key of anyCheck) {
    const [path, line] = placeOfKey(key), raw = linesOf.get(path)?.[line - 1];
    if (raw != null && !tied.has(key) && !/\.feature$/i.test(path) && asserts(raw, path, line) && !lineLeft(path, line) && !fileLeft(path)) untie(path, line, 'a check cites it, and no test the checker can follow runs it');
  }
  // A sentence that runs what the checker cannot tell.
  const unlinkedWhy = (u) => (u.past ? `the outline has ${u.past} more ${u.past === 1 ? 'row' : 'rows'} than the checker reads (${ROWS_MOST}), so it cannot tell what ${u.past === 1 ? 'it runs' : 'they run'}`
    : u.text ? 'no step definition the checker can read matches this sentence, so it cannot tell what the sentence runs' : 'the feature is written in a language the checker does not read, so it cannot tell what its sentences run');
  for (const u of unlinked) { const key = `${u.path}:${u.line}`; if (!untied.has(key)) untied.set(key, { file: u.path, line: u.line, text: u.text || (linesOf.get(u.path)?.[u.line - 1] || '').trim().slice(0, 120), why: unlinkedWhy(u), sentence: true }); }
  // Tests were brought over and the checker found nothing in the code to ask of them: it cannot read
  // how this code checks. (Whatever the file holds: a file without checks does not make the code's
  // assertions go away.)
  if (out.converted > 0 && askedLines === 0 && out.assertions === 0 && tied.size === 0) {
    for (const key of anyCheck) { const [path, line] = placeOfKey(key); if (linesOf.get(path)?.[line - 1] != null && !lineLeft(path, line) && !fileLeft(path)) untie(path, line, 'the checker found no assertion in this code, and a check cites this line'); }
    if (!untied.size || [...untied.values()].every(u => u.sentence)) untied.set('', { file: '', line: 0, text: '', why: 'the checker found no assertion in the code' });
  }
  out.untied = [...untied.values()];
  out.unused = out.unused.filter(k => !untied.has(k));

  // ── Over several steps ──
  // One check for many lines says less than they do; one step does one thing.
  const partOf = (key) => { const k = key.lastIndexOf(':'), p = key.slice(0, k), n = Number(key.slice(k + 1)); return `${p}:${partAt(p, n)?.from ?? 0}`; };
  const steps = new Set(made.flatMap(m => m.sets.flatMap(s => s.steps)));
  for (const s of steps) {
    const perPart = new Map();
    for (const [p, n] of placesOfStep(s)) {
      const f = fileOf(p), raw = f ? linesOf.get(f)[n - 1] || '' : '';
      const what = !f ? null : isCheck(s) && asserts(raw, f, n) ? 'assertions' : doneBy(s) && !isAssertionAt(raw, f) && isAction(raw, f) && !WRAPPER.test(raw) ? readAction(raw)?.does : null;
      if (!what) continue;
      const key = `${partOf(`${f}:${n}`)} ${what}`;
      if (!perPart.has(key)) perPart.set(key, { what, lines: new Set() });
      perPart.get(key).lines.add(`${f}:${n}`);
    }
    for (const { what, lines } of perPart.values()) {
      if (what === 'assertions' ? lines.size > LINES_PER_CHECK + (Array.isArray(s.answer) ? s.answer.length : 0) + (Array.isArray(s.sent) ? s.sent.length : 0) + (Array.isArray(s.cells) ? s.cells.length : 0) + (Array.isArray(s.checks) ? s.checks.length : 0) : lines.size > 1 && !(what === 'click' && s.choose != null) && [...lines].slice(1).some(k => doneIn(made, k).every(x => x === s))) out.crowded.push({ at: [...lines][0], lines: lines.size, what: what === 'assertions' ? 'assertions' : 'actions' });
    }
  }
  // Every step looks at an element of a line it cites, whatever else cites that line. (What is
  // said of one of the steps of a line is said of all of them.)
  const toldOf = new Set([...steps].filter(explained).flatMap(s => placesOfStep(s).map(([p, n]) => `${fileOf(p)}:${n}`)));
  for (const s of steps) {
    if (Array.isArray(s.steps) || typeof s.use === 'string' || explained(s)) continue;
    const at = placesOfStep(s).map(([p, n]) => [fileOf(p), n]).filter(([p, n]) => p && linesOf.get(p)[n - 1] != null);
    if (!at.length || at.some(([p, n]) => toldOf.has(`${p}:${n}`) || (seen.has(`${p}:${n}`) && out.differs.some(d => d.at === `${p}:${n}`)))) continue;
    const env = (p, n) => envAt(p, n, statement(p, n));
    const how = at.map(([p, n]) => (placeAt(p, n) ? otherPlace(placeAt(p, n), s, env(p, n)) : null));
    if (how.every(Boolean) && !(s.choose != null)) differs(`${at[0][0]}:${at[0][1]}`, how[0], [s], statement(at[0][0], at[0][1]));
  }
  // One by its place, and the text in it: a text in the locator is looked at before the number.
  const numberedFirst = (l) => l && typeof l === 'object' && ((l.nth != null && l.hasText != null) || ['in', 'has', 'frame'].some(k => numberedFirst(l[k])));
  for (const s of steps) {
    if (explained(s) || !Object.values(s).some(numberedFirst)) continue;
    const at = placesOfStep(s).map(([p, n]) => [fileOf(p), n]).find(([p, n]) => { if (!p || linesOf.get(p)[n - 1] == null) return false; const here = partAt(p, n); return /\.(?:eq|nth|first|last|get)\([^()]*\)[^;]*?\.(?:contains|filter|getByText)\(/.test([...headsOf(linesOf.get(p), n - 1, here ? here.from : 0).reverse(), statement(p, n)].join(' ')); });
    if (at) differs(`${at[0]}:${at[1]}`, 'the code takes one by its place and looks for the text in it, the step takes one of those that have the text: write { "text": …, "in": { …, "nth": … } }', [s], statement(at[0], at[1]));
  }
  // A program that sorts unasked sorts by characters, and not as a person does.
  const SORTS_PLAIN = /\.sort\(\s*\)|\.toSorted\(\s*\)|(?<![\w.])sorted\(\s*[\w.[\]]+\s*(?:,\s*reverse\s*=\s*True\s*)?\)|\bCollections\.sort\(\s*\w+\s*\)|\.sorted\(\s*\)|\.sort\(\s*null\s*\)|naturalOrder\(\)|reverseOrder\(\)|\.sort\(\s*reverse\s*=\s*True\s*\)/, SORTS_OWN = /localeCompare|Collator|\.lower\(\)|toLowerCase|key\s*=|CASE_INSENSITIVE/;
  for (const s of steps) {
    if (s.check !== 'list' || !s.sorted || (s.by != null && s.by !== 'text') || explained(s)) continue;
    const at = placesOfStep(s).map(([p, n]) => [fileOf(p), n]).find(([p, n]) => { const here = p && partAt(p, n); if (!here) return false; const text = linesOf.get(p).slice(here.from - 1, here.to).join('\n'); return SORTS_PLAIN.test(text) && !SORTS_OWN.test(text); });
    if (at) differs(`${at[0]}:${at[1]}`, 'the code sorts by characters, capitals first: add "by": "characters"', [s], statement(at[0], at[1]));
  }
  // A picture's share that may differ is never more than the code lets differ. The code's number is
  // on the cited line or in a function it calls, two calls deep (a helper's threshold=0.02):
  // maxDiffPixelRatio or failureThreshold where there is one, else a threshold. Of several, the
  // largest: what cannot be read is let pass.
  for (const s of steps) {
    const share = s?.check === 'looksSame' && s.mayDiffer && typeof s.mayDiffer === 'object' ? s.mayDiffer.share : null;
    if (typeof share !== 'number') continue;
    for (const [p, n] of placesOfStep(s).map(([p0, n0]) => [fileOf(p0), n0]).filter(([p0, n0]) => p0 && linesOf.get(p0)[n0 - 1] != null)) {
      const text = statement(p, n), env = envAt(p, n, text), seen = new Set(), texts = [text];
      let ahead = [{ path: p, line: n, text }];
      for (let depth = 0; depth < 2 && ahead.length; depth++) {
        const next = [];
        for (const at of ahead) for (const name of new Set(at.text.match(/[A-Za-z_$][\w$]*(?=\s*\()/g) || [])) {
          for (const d of env.names(name, at) || []) { const k = `${d.path}:${d.line}`; if (!d.body || seen.has(k) || seen.size >= 20) continue; seen.add(k); texts.push(d.text); next.push(d); }
        }
        ahead = next;
      }
      const named = (re) => texts.flatMap(t => [...t.matchAll(re)].map(m => Number(m[1])));
      const ratios = named(/\b(?:maxDiffPixelRatio|max_diff_pixel_ratio|failureThreshold|failure_threshold)\s*[:=]\s*(\d*\.?\d+)(?![\w.])/g);
      const numbers = ratios.length ? ratios : named(/\bthreshold\s*[:=]\s*(\d*\.?\d+)(?![\w.])/g);
      if (numbers.length && share > Math.max(...numbers)) { differs(`${p}:${n}`, `"mayDiffer" lets ${share} of the picture differ, the code at most ${Math.max(...numbers)}`, [s], text); break; }
    }
  }
  // Errors the page throws are let pass (Cypress fails a test for them) only where the code lets
  // them pass: the step cites the line that answers uncaught:exception.
  for (const s of steps) if (s.pageErrors != null) {
    const at = placesOfStep(s).map(([p, n]) => [fileOf(p), n]).filter(([p, n]) => p && linesOf.get(p)[n - 1] != null);
    if (!at.some(([p, n]) => /uncaught:exception/.test(linesOf.get(p)[n - 1]))) differs(at.length ? `${at[0][0]}:${at[0][1]}` : placeOfStep.get(s) || 'a step', 'the step lets errors the page throws pass, and no line it cites does: cite the line that answers uncaught:exception', [s], at.length ? statement(at[0][0], at[0][1]) : '');
  }
  // Where the code only empties a field, nothing is typed.
  for (const s of steps) if (typeof s.type === 'string' && s.type.trim()) { const at = placesOfStep(s).map(([p, n]) => [fileOf(p), n]).filter(([p]) => p); const raws = at.map(([p, n]) => linesOf.get(p)[n - 1] || ''); if (raws.length && raws.every(r => /\.clear\s*\(/.test(r) && !isAction(r, at[0][0]))) differs(`${at[0][0]}:${at[0][1]}`, 'the line empties the field, the step types a text', [s], raws[0].trim()); }
  // One wait in the code is one request: what is checked of it again is the same answer.
  for (const list of [...(doc.tests || []), ...(doc.pieces || [])]) {
    let last = null;
    for (const s of stepsIn(list.steps).steps) {
      if (doneBy(s) || s.call) { last = null; continue; }
      if (s.check !== 'request') continue;
      const at = placesOfStep(s).map(([p, n]) => [fileOf(p), n]).filter(([p]) => p), key = `${s.method || ''} ${JSON.stringify(s.address)}`;
      const waits = at.some(([p, n]) => isRequestWait(linesOf.get(p)[n - 1] || ''));
      if (last === key && s.same !== true && s.times == null && at.length && !waits && !explained(s)) differs(`${at[0][0]}:${at[0][1]}`, 'the check before it is about this request already, and the line waits for no second one: "same": true', [s], (linesOf.get(at[0][0])[at[0][1] - 1] || '').trim());
      last = key;
    }
  }
  // cy.wait("@x") again takes the next such request: what is read of its answer is read of that
  // one, where a check without "nth": "next" reads the first. (Not in a group that may not run:
  // there the word is refused, format.js requestWaits.)
  if (/cypress/i.test(String(doc.source?.framework ?? ''))) {
    const told = new Set();
    for (const t of doc.tests || []) {
      for (const row of rowsOf(t)) {
        let waits = [];
        try { waits = requestWaits(expand(t.steps, { ...doc, pieceMap: piecesById }, row || {})); } catch { break; }
        for (const { step: s, n, sure } of waits) {
          if (n < 2 || !sure || s.nth != null || s.same === true || (s.remember == null && s.answer == null)) continue;
          const at = placesOfStep(s).map(([p, l]) => [fileOf(p), l]).find(([p]) => p);
          if (!at || told.has(`${at[0]}:${at[1]}`)) continue;
          told.add(`${at[0]}:${at[1]}`);
          differs(`${at[0]}:${at[1]}`, 'the code waits for this request again and reads its answer, and the check does not say which answer: "nth": "next" reads the next one, as cy.wait does (or say in a note why another is meant)', [s], (linesOf.get(at[0])[at[1] - 1] || '').trim());
        }
      }
    }
  }
  // Steps come in the order of their lines. (A loop comes back to lines that were there before.)
  const disordered = new Set();
  for (const list of [...(doc.tests || []), ...(doc.pieces || [])]) {
    const high = new Map(), before = new Set();
    for (const s of stepsIn(list.steps).steps) {
      const mine = placesOfStep(s).map(([p, n]) => [fileOf(p), n]).filter(([p, n]) => { const raw = p && linesOf.get(p)[n - 1]; return raw && (isAssertionAt(raw, p) || isAction(raw, p)) && !isRequestWait(raw) && !/dialog|download|popup|waitForEvent/i.test(raw); });
      const byPart = new Map();
      for (const [p, n] of mine) { const k = partOf(`${p}:${n}`); if (!byPart.has(k)) byPart.set(k, []); byPart.get(k).push([p, n]); }
      for (const [k, lines] of byPart) {
        const most = Math.max(...lines.map(([, n]) => n)), top = high.get(k) || 0;
        if (most < top && lines.every(([p, n]) => !before.has(`${p}:${n}`)) && !explained(s)) { const at = `${lines[0][0]}:${most}`; if (!disordered.has(at)) { disordered.add(at); out.differs.push({ at, how: `its step comes after the one for line ${top}: the code does it before`, note: null, text: (linesOf.get(lines[0][0])[most - 1] || '').trim().slice(0, 140) }); } }
        high.set(k, Math.max(top, Math.min(...lines.map(([, n]) => n))));
        for (const [p, n] of lines) before.add(`${p}:${n}`);
      }
    }
  }
  // What runs only if something is on the page, or may be left out, where the code has no condition.
  for (const { s, where } of groups) {
    const holds = s.optional === true ? true : stepsIn(s.steps).steps.some(x => isCheck(x) || placesOfStep(x).length);
    if (!holds || hasCondition(s)) continue;
    const at = linesOfGroup(s)[0];
    if (s.optional === true && !at) continue;
    if (at && out.differs.some(d => d.at === `${at[0]}:${at[1]}` && /something is on the page/.test(d.how))) continue;
    differs(at ? `${at[0]}:${at[1]}` : where, s.optional === true ? 'the step may be left out when its element is not there, and the code has no condition there' : 'these steps run only if something is on the page, and the code has no condition there (cite the line that has it)', [s], s.optional === true ? `${doneBy(s)}` : JSON.stringify(s.ifShown || s.ifNotShown || s.ifText || s.whileShown));
  }
  // The other way round: what the code does only under a condition, done always.
  const BRANCH = /^\s*(?:\}\s*)?(?:else\b|(?:else\s+)?if\b|elif\b|elsif\b|unless\b|switch\b|case\b|default\s*:|when\s+[^(\s]|except\b|rescue\b)|\bcatch\s*[({]|\.catch\(/;
  for (const s of steps) {
    if (!s || s.optional === true || onlyIf.has(s) || explained(s) || s.ifShown || s.ifNotShown || s.ifText || s.whileShown) continue;
    const at = placesOfStep(s).map(([p, n]) => [fileOf(p), n]).find(([p, n]) => { const all = p && linesOf.get(p); const raw = all && all[n - 1]; if (!raw || !(isAction(raw, p) || isAssertionAt(raw, p))) return false; const here = partAt(p, n); return [raw, ...headsOf(all, n - 1, here ? here.from : 0)].some(l => BRANCH.test(l)); });
    if (at && !out.differs.some(d => d.at === `${at[0]}:${at[1]}`)) differs(`${at[0]}:${at[1]}`, 'the code does this only under a condition, the step does it always: put it in one, or say in a note why it always happens here', [s], statement(at[0], at[1]));
  }
  // One setting cannot be two texts.
  for (const [name, texts] of typedSecrets) if (texts.size > 1) differs([...texts.values()][1], `{{${name}}} is typed where the code types ${texts.size} different texts: a setting has one value`, [], [...texts.keys()].map(() => '…').join(' '));

  // Every row, and every text a test hands to a helper, is somewhere in its tests.
  const saidIn = new Map();
  const heldBy = (m) => { if (!saidIn.has(m)) { const all = []; (function walk(v, sent) { if (v == null) return; if (typeof v === 'object') { for (const [k, x] of Object.entries(v)) { if (sent && !Array.isArray(v)) all.push(k.toLowerCase()); walk(x, sent || k === 'call'); } return; } all.push(String(v).replace(/\s+/g, ' ').trim().toLowerCase()); })([m.test.steps, m.test.rows, m.test.title, m.used.map(id => piecesById.get(id)), (doc.settings || []).map(x => x.value)]); saidIn.set(m, { text: all.join('\n'), secrets: secretNames.size ? (JSON.stringify([m.test.steps, m.test.rows, m.used.map(id => piecesById.get(id))]).match(/\{\{\s*\w+\s*\}\}/g) || []).filter(x => secretNames.has(x.replace(/[{}\s]/g, ''))).length : 0 }); } return saidIn.get(m); };
  // How many rows of an Outline (`all`: [{ cells }]) an Replayable test runs: once for each of its rows,
  // times the most rows a loop of it or of a piece it uses goes through. A loop goes through the rows
  // whose values that differ from row to row each stand whole in one item of its list (written there,
  // or handed to it by name: "with", "defaults", rows); a loop over something else runs no row again.
  const plain1 = (v) => String(v).replace(/\s+/g, ' ').trim().toLowerCase();
  const leavesOf = (v, out = [], depth = 0) => { if (v == null || depth > 8) return out; if (typeof v === 'object') { for (const x of Object.values(v)) leavesOf(x, out, depth + 1); return out; } out.push(plain1(v)); return out; };
  const runsOf = (m, all) => {
    const width = Math.max(0, ...all.map(r => r.cells.length));
    const differ = [...Array(width).keys()].filter(k => new Set(all.map(r => plain1(r.cells[k] ?? ''))).size > 1);
    const columns = differ.length ? differ : [...Array(width).keys()];
    const rowsIn = (list) => { const items = list.slice(0, 2000).map(x => leavesOf(x)); return all.filter(r => items.some(l => columns.every(k => !plain1(r.cells[k] ?? '') || l.includes(plain1(r.cells[k]))))).length; };
    const handed = (name) => {
      const out = [], look = (steps, depth) => { for (const s of Array.isArray(steps) ? steps : []) { if (!s || typeof s !== 'object' || depth > 12) continue; if (s.with && Array.isArray(s.with[name])) out.push(s.with[name]); look(s.steps, depth + 1); } };
      look(m.test.steps, 0);
      for (const id of m.used) { const p = piecesById.get(id); if (Array.isArray(p?.defaults?.[name])) out.push(p.defaults[name]); look(p?.steps, 0); }
      for (const r of Array.isArray(m.test.rows) ? m.test.rows : []) if (Array.isArray(r?.[name])) out.push(r[name]);
      return out;
    };
    let most = 1;
    const walk = (list, depth) => { for (const s of Array.isArray(list) ? list : []) { if (!s || typeof s !== 'object' || depth > 12) continue; if (s.forEach != null) { const name = !Array.isArray(s.forEach) && String(s.forEach).match(/^\$\{\s*(\w+)\s*\}$/); for (const l of Array.isArray(s.forEach) ? [s.forEach] : name ? handed(name[1]) : []) most = Math.max(most, rowsIn(l)); } walk(s.steps, depth + 1); } };
    walk(m.test.steps, 0);
    for (const id of m.used) walk(piecesById.get(id)?.steps, 0);
    return (Array.isArray(m.test.rows) && m.test.rows.length ? m.test.rows.length : 1) * most;
  };
  // Every value a test, the pieces it uses and the settings hold, each whole (lower case).
  const whole = new Map();
  const wholeValues = (m) => { if (!whole.has(m)) { const all = []; (function walk(v, depth) { if (v == null || depth > 14) return; if (typeof v === 'object') { for (const x of Object.values(v)) walk(x, depth + 1); return; } all.push(String(v).replace(/\s+/g, ' ').trim().toLowerCase()); })([m.test.steps, m.test.rows, m.used.map(id => piecesById.get(id)), (doc.settings || []).map(x => x.value)], 0); whole.set(m, all); } return whole.get(m); };
  const strings = (text) => [...text.matchAll(/(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g)].map(m => m[2]);
  const secretsOfCode = secretValues([...automation.map(f => f.text), ...data.map(d => d[2]).filter(t => typeof t === 'string')]);
  const tell = (path, line, texts, list, text, secretsToo = true) => {
    if (lineLeft(path, line)) return;
    const missing = [...new Set(texts)].filter((t) => { const n = t.replace(/\$?\{[^}]*\}.*$/, '').replace(/\\(['"`])/g, '$1').replace(/\s+/g, ' ').trim().toLowerCase(); return n.length >= 2 && /[\p{L}\p{N}]/u.test(n) && !/^@/.test(n) && !secretsOfCode.has(t) && !list.some(m => heldBy(m).text.includes(n) || heldBy(m).text.includes(n.replace(/^https?:\/\/[^/]*/, '') || '\0')); });
    // A text that became a secret setting is not in the file, and must not be.
    if (!missing.length || (secretsToo && missing.length === 1 && list.some(m => heldBy(m).secrets > 0))) return;
    if (list.some(m => m.sets.some(s => s.steps.some(x => explained(x) && placesOfStep(x).some(([p, n]) => fileOf(p) === path && n === line))))) return;
    out.missingValues.push({ file: path, line, text, values: missing.slice(0, 5).map(t => t.slice(0, 60)) });
  };
  const helperNames = new Set([...helpers.values()].map(h => h.name));
  // Is one of the things a helper is handed called a password?
  const secretHelpers = new Map();
  const takesSecret = (name) => { if (!secretHelpers.has(name)) secretHelpers.set(name, [...helpers.values()].some(h => h.name === name && SECRET_FIELD.test(linesOf.get(h.path).slice(h.part.from - 1, Math.min(h.part.to, h.part.from + 8)).join(' ').replace(/^.*?\(/, '').split(/\)\s*(?::|=>|->|\{|throws)/)[0]))); return secretHelpers.get(name); };
  for (const o of owners) {
    const lines = linesOf.get(o.path);
    for (let i = o.part.from; i < o.part.to; i++) {
      const raw = lines[i] || '';
      if (!raw.trim() || isAssertionAt(raw, o.path) || isAction(raw, o.path) || otherKind(raw)) continue;
      const m = raw.match(/(?<![\w$])([A-Za-z_]\w*)\s*\(/g) || [];
      const called = m.map(x => x.replace(/\s*\($/, '')).filter(n => helperNames.has(n));
      if (!called.length || called.some(n => TELLS.test(n))) continue;
      const text = statementAt(lines, i, o.path);
      // Only what stands between the parentheses of that call.
      const handed = called.map((n) => { const at = text.search(new RegExp(`(?<![\\w$])${n}\\s*\\(`)); return at < 0 ? '' : between(text, text.indexOf('(', at)); }).join(' , ');
      tell(o.path, i + 1, strings(handed).filter(t => t.length <= 200 && !/^(?:\.{0,2}\/|[\w-]+\.(?:png|jpe?g|json|csv|ts|js|py)$)/.test(t)), o.made, raw.trim().slice(0, 120), called.some(n => takesSecret(n)));
    }
    // A list the test goes through or compares with, written in it.
    const part = lines.slice(o.part.from - 1, o.part.to);
    part.forEach((raw, k) => {
      // (Its beginning is all the pattern needs: the name, "=" and the bracket; a line of any length is read.)
      const m = raw.trimStart().slice(0, 2000).match(/^\s*(?:const|let|var|final|[\w<>[\], ]+?)?\s*\b([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:new\s+[\w<>[\]]+\s*|List\.of\(|Arrays\.asList\(|\(|)[[{(]/);
      if (!m) return;
      const text = statementAt(lines, o.part.from - 1 + k, o.path), body = text.slice(text.indexOf('=') + 1);
      if (!/^\s*(?:new\s+[\w<>[\]]+\s*)?(?:\[|\{\s*["']|List\.of\(|Arrays\.asList\(|\(\s*["'])/.test(body) || /=>|\w\(.*\)\s*\.|\bBy\b/.test(body)) return;
      const found = strings(body.replace(/(['"])[\w-]+\1\s*:/g, '')).filter(t => t.length <= 200);
      if (found.length > 1 && part.some((l, j) => j !== k && new RegExp(`(?<![\\w$])${m[1].replace(/\$/g, '\\$')}(?![\\w$])`).test(l))) tell(o.path, o.part.from + k, found, o.made, raw.trim().slice(0, 120));
    });
    const rows = /\.feature$/i.test(o.path) ? examplesOf(lines, o.part.from, o.part.to, n => lineLeft(o.path, n, o.name)) : [rowsOfCode(lines, o.path, o.part.from - 1, definitions)].filter(Boolean);
    const told = out.missingValues.length;
    for (const r of rows) tell(o.path, r.line, r.texts, o.made, 'the rows of the test');
    // An Outline runs once for each row: as many runs in its tests (rows of a test, tests, a loop
    // over a list), or the rows that are not there are named, also those whose values are too short
    // to be looked for in what the tests hold (| 3 |).
    const all = rows.flatMap(r => r.rows || []);
    if (out.missingValues.length === told && all.length > 1 && !rows.some(r => o.made.some(m => m.sets.some(x => x.steps.some(y => explained(y) && placesOfStep(y).some(([p, n]) => fileOf(p) === o.path && (n === r.line || (r.rows || []).some(w => w.line === n)))))))) {
      const ran = o.made.reduce((n, m) => n + runsOf(m, all), 0);
      if (ran < all.length) {
        const whole = new Set(o.made.flatMap(m => wholeValues(m)));
        const held = (c) => { const v = c.replace(/\s+/g, ' ').trim().toLowerCase(); return !v || whole.has(v) || (v.length >= 2 && o.made.some(m => heldBy(m).text.includes(v))); };
        const lost = all.filter(r => !r.cells.every(held));
        const named = lost.length ? lost : all.slice(ran);
        out.missingValues.push({ file: o.path, line: named[0].line, text: 'the rows of the test', values: [...named.slice(0, 4).map(r => r.cells.join(' | ').slice(0, 60)), ...(named.length > 4 ? [`and ${named.length - 4} more rows`] : [])] });
      }
    }
  }

  // What is handed over is used: a "with" or a row that no step takes up changes nothing.
  const usesName = (v, name) => new RegExp(`\\$\\{\\s*${name.replace(/[.$]/g, '\\$&')}(?![\\w])`).test(JSON.stringify(v ?? null));
  const pieceUses = (id, name, depth = 0) => { const p = piecesById.get(id); return !p || depth > 12 ? true : usesName(p.steps, name) || false; };
  for (const list of [...(doc.tests || []), ...(doc.pieces || [])]) for (const s of stepsIn(list.steps).steps) if (typeof s.use === 'string' && s.with && !explained(s)) {
    const idle = Object.keys(s.with).filter(k => k !== 'wrongOnPurpose' && !pieceUses(s.use, k));
    if (idle.length && piecesById.has(s.use)) { const at = placesOfStep(s).map(([p, n]) => `${fileOf(p) || p}:${n}`)[0] || `test ${list.id}`; differs(at, `what is handed to the piece is not used in it (${idle.slice(0, 3).join(', ')})`, [], `use ${s.use}`); }
  }
  for (const t of doc.tests || []) if (Array.isArray(t.rows) && !explained(t)) {
    const idle = [...new Set(t.rows.flatMap(r => Object.keys(r || {})))].filter(k => !['id', 'name', 'title', 'case', 'src', 'note', 'wrongOnPurpose'].includes(k) && !usesName([t.steps, t.title, t.tags], k) && !stepsIn(t.steps).steps.some(explained));
    if (idle.length) differs(`test ${t.id}`, `its rows have a value that no step uses (${idle.slice(0, 3).join(', ')})`, [], t.title || t.id);
  }

  // A line that is not in the code was made up (or the code changed since).
  const unknown = new Set();
  for (const s of [...steps, ...(doc.pieces || []).flatMap(p => stepsIn(p.steps).steps)]) for (const [p, n] of placesOfStep(s)) {
    const f = fileOf(p);
    const other = f ? null : data.find(([d]) => d === p || d.endsWith(`/${p}`));
    if (!f && other) { if (n > other[1] || n < 1) unknown.add(`${p}:${n} (the file has ${other[1]} lines)`); } else if (!f) unknown.add(`${p}:${n} (there is no such file)`);
    else if (n > linesOf.get(f).length || n < 1) unknown.add(`${p}:${n} (the file has ${linesOf.get(f).length} lines)`);
  }
  out.unknownLines = [...unknown];
  return out;
}

// The values of each Examples table of a Scenario Outline (its lines from..to), but those of a row
// that is left out: [{ line, texts, rows: [{ line, cells }] }].
function examplesOf(lines, from, to, left) {
  let inside = false, head = false;
  const blocks = [];
  for (let i = from; i < Math.min(to, lines.length); i++) {
    const l = lines[i].trim();
    if (/^(?:Examples|Scenarios)\s*:/.test(l)) { inside = true; head = true; blocks.push({ line: i + 1, texts: [], rows: [] }); continue; }
    if (!inside || !l.startsWith('|')) { if (/^(?:Given|When|Then|And|But|\*)\s|^(?:Scenario|Rule|Background|Feature)\b/.test(l)) inside = false; continue; }
    if (head) { head = false; continue; }
    if (left(i + 1)) continue;
    const cells = l.slice(0, 20000).replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
    blocks[blocks.length - 1].texts.push(...cells.filter(c => c.length <= 200));
    blocks[blocks.length - 1].rows.push({ line: i + 1, cells });
  }
  return blocks.filter(b => b.rows.length);
}

// The texts of the rows a test of the code runs with: in the marker above it, in .each([…]), in
// the list its loop goes through. { line, texts }, or null.
// ── The rows a test of the code runs with, counted ──────────────────────────
// A list written in code, read as far as counting needs: what stands between the bracket at `from`
// and the one that closes it, and its parts at the top level ("1, (2, 3), 'a,b'" is three). Comments
// are left out (`#` for Python, `//` elsewhere); a bracket inside a text is a text.
function insideOf(text, from) {
  const OPEN = '([{', CLOSE = ')]}';
  let depth = 0, quote = null;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if (OPEN.includes(c)) depth++;
    else if (CLOSE.includes(c) && --depth === 0) return text.slice(from + 1, i);
  }
  return null;
}
function partsOfList(text, python = false) {
  const out = [];
  let depth = 0, quote = null, cur = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { cur += c; if (c === '\\') cur += text[++i] ?? ''; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === '`') { quote = c; cur += c; continue; }
    if ((python && c === '#') || (!python && c === '/' && text[i + 1] === '/')) { while (i < text.length && text[i] !== '\n') i++; continue; }
    if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--;
    if (c === ',' && depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
const cellOf = (t) => String(t).trim().replace(/^[rbfu]?(['"`])([\s\S]*)\1$/i, '$2');
// One row of a list: its values. A tuple or a list is several; pytest.param(…) without its marks and id.
const cellsOfRow = (t, python) => {
  const param = python && /^pytest\.param\s*\(/.test(t);
  const inner = param ? insideOf(t, t.indexOf('(')) : /^[([{]/.test(t) ? insideOf(t, 0) : null;
  if (inner == null) return [cellOf(t)];
  return partsOfList(inner, python).filter(x => !(param && /^(?:marks|id)\s*=/.test(x))).map(x => cellOf(x.replace(/^[\w$]+\s*:\s*/, '')));
};
/**
 * The rows a test runs with where the code writes them beside it, each once: [{ line, cells }], or null
 * where they cannot be counted (a list made elsewhere, two lists that multiply, a table in a text).
 * `above`: the marks over the test and its own first line; `line`: where they begin (from 1).
 *   @pytest.mark.parametrize("n", [1, 2, 3])        a row for each element (one that is always skipped is none)
 *   @CsvSource({"a,1", "b,2"})  @ValueSource(ints = {1, 2})  [TestCase("a", 1)]  [InlineData(1)]  [DataRow(1)]
 */
function rowsCounted(above, line, python = false) {
  const rows = (list) => list.map(cells => ({ line, cells }));
  const params = [...above.matchAll(/parametrize\s*\(/g)];
  if (params.length > 1) return null;
  if (params.length === 1) {
    const args = insideOf(above, params[0].index + params[0][0].length - 1);
    const values = args == null ? null : partsOfList(args, true)[1];
    if (!values || !/^[[(]/.test(values)) return null;
    const inner = insideOf(values, 0);
    if (inner == null) return null;
    return rows(partsOfList(inner, true).filter(r => !/^pytest\.param\s*\(.*\bmarks\s*=[^=][\s\S]*\bskip\b(?!if)/.test(r)).map(r => cellsOfRow(r, true)));
  }
  const csv = above.match(/@CsvSource\s*\(/), value = above.match(/@ValueSource\s*\(/);
  if (csv || value) {
    const args = insideOf(above, (csv || value).index + (csv || value)[0].length - 1);
    if (args == null || /textBlock|"""/.test(args)) return null;
    const open = args.indexOf('{');
    const inner = open >= 0 ? insideOf(args, open) : args.replace(/^\s*\w+\s*=\s*/, '');
    if (inner == null) return null;
    const parts = partsOfList(inner);
    return rows(csv ? parts.map(x => cellOf(x).split(',').map(c => c.trim())) : parts.map(x => [cellOf(x)]));
  }
  const cases = [...above.matchAll(/\[\s*(?:TestCase|InlineData|DataRow)\s*\(/g)];
  if (cases.length) return rows(cases.map((m) => { const args = insideOf(above, m.index + m[0].length - 1); return args == null ? [] : partsOfList(args).filter(x => !/^\w+\s*=/.test(x)).map(cellOf); }));
  return null;
}

function rowsOfCode(lines, path, at, definitions) {
  const strings = (text) => [...text.matchAll(/(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g)].map(m => m[2]);
  const clean = (list) => list.filter(t => t.length <= 200 && !/^\$\{|^%\w$/.test(t));
  // Above it: @pytest.mark.parametrize("name", [...]), @ValueSource(strings = {...}), [TestCase("a")].
  let up = at - 1;
  while (up >= 0 && at - up < 80 && lines[up].trim() && !/^\s*(?:def|async def|class|public|private|it\(|test\()\b/.test(lines[up])) up--;
  const above = lines.slice(up + 1, at).join('\n');
  // (Counted too, where the code writes them here: rows whose values are numbers or one letter are in no text.)
  const counted = rowsCounted(`${above}\n${lines[at] || ''}`, up + 2, /\.py$/i.test(path));
  const withRows = (found) => (counted && counted.length > 1 ? { ...found, rows: counted } : found);
  if (/parametrize\s*\(/.test(above)) return withRows({ line: up + 2, texts: clean(strings(above.replace(/parametrize\s*\(\s*(?:(['"])(?:\\.|(?!\1)[^\\\n\r])*\1|\[[^\]]*\]|\([^)]*\))\s*,/g, 'parametrize(').replace(/\bids\s*=\s*(?:\[[^\]]*\]|\S+)/g, '').replace(/\bid\s*=\s*(['"])(?:\\.|(?!\1)[^\\\n\r])*\1/g, '').replace(/reason\s*=\s*(['"])(?:\\.|(?!\1)[^\\\n\r])*\1/g, '')).filter(t => !/^[a-z_]+(?:, ?[a-z_]+)*$/.test(t) || !new RegExp(`def\\s+\\w+\\s*\\([^)]*\\b${t.split(/, ?/)[0]}\\b`).test(lines[at] || ''))) });
  const marks = `${above}\n${(lines[at] || '').split(/\b(?:void|public|private|protected)\b/)[0]}`;
  if (/@(?:ValueSource|CsvSource)\b|\[(?:TestCase|InlineData|DataRow)\s*\(/.test(marks)) return withRows({ line: up + 2, texts: clean(strings(marks.replace(/\b(?:TestName|Description|name|DisplayName|Ignore|Reason)\s*=\s*"(?:\\.|[^"\\])*"/g, '')).flatMap(t => (/@CsvSource/.test(marks) ? t.split(',').map(x => x.trim()) : [t]))) });
  // test.each([ … ])('title'), for (const x of [ … ]) / list.forEach around it.
  const each = [];
  for (let k = at; k >= 0 && at - k < 120; k--) { each.unshift(lines[k]); if (/^\s*(?:test|it)(?:\.\w+)*\.each\s*[(`]/.test(lines[k])) { const body = each.join('\n'); return { line: k + 1, texts: clean(strings(body.slice(0, body.lastIndexOf(')(') > 0 ? body.lastIndexOf(')(') : undefined))) }; } if (k < at && /^\s*(?:test|it|describe|\}\))/.test(lines[k])) break; }
  for (const head of headsOf(lines, at, 0)) {
    const m = head.match(/\bof\s+(?:Object\.(?:values|entries|keys)\()?\s*([A-Za-z_$][\w$]*)\s*\)/) || head.match(/^\s*([A-Za-z_$][\w$]*)\.forEach\s*\(/) || head.match(/\bof\s+(\[.*\])\s*\)/) || head.match(/^\s*(\[.*\])\.forEach\s*\(/);
    if (!m) continue;
    if (m[1].startsWith('[')) return { line: lines.indexOf(head) + 1, texts: clean(strings(m[1])) };
    const d = (definitions.get(m[1]) || []).find(x => x.path === path) || null;
    const start = d ? d.line - 1 : lines.findIndex(l => new RegExp(`\\b${m[1].replace(/\$/g, '\\$')}\\b\\s*(?::[^=]+)?=\\s*[[{]`).test(l));
    if (start < 0) continue;
    // Up to where the list closes.
    let depth = 0, end = start;
    for (; end < Math.min(lines.length, start + 400); end++) { for (const c of lines[end].replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, '')) depth += c === '[' || c === '{' ? 1 : c === ']' || c === '}' ? -1 : 0; if (depth <= 0) break; }
    return { line: start + 1, texts: clean(strings(lines.slice(start, end + 1).join('\n').replace(/(['"])[\w-]+\1\s*:/g, ''))) };
  }
  return null;
}

// ── What the file says that the code does not ────────────────────────────────

const COMMON_WORDS = new Set('a an and are as at be button by class concat contains css data div first following for form from has have heading href http https id img in input is it label last li link list main name normalize not of on option or parent placeholder position preceding row role select self sibling space span starts table td test text textarea th the this title to tr type ul url value visible with www xpath aria body html nth child descendant ancestor alert banner cell checkbox column columnheader combobox dialog grid gridcell group listbox listitem menu menuitem navigation paragraph progressbar radio radiogroup region rowheader scrollbar search searchbox separator slider spinbutton status switch tab tablist tabpanel textbox timer tooltip tree treeitem true false null'.split(' '));
const words = (s) => String(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 3 && !COMMON_WORDS.has(w));
/** All words of the code and of the data beside it. */
function wordsOfTexts(texts) { const out = new Set(); for (const t of texts) for (const w of words(t)) out.add(w); return out; }
const COMPARED = ['is', 'isNot', 'contains', 'notContains', 'matches', 'equalsNumber', 'text', 'exactly', 'every', 'some', 'none', 'says', 'choose', 'address'];
/** Texts a check compares with and names elements are found by that are nowhere in the code: [{ where, text }]. */
function notInCode(doc, vocabulary) {
  const out = [];
  const texts = (v) => (v == null ? [] : typeof v === 'object' ? Object.values(v).flatMap(texts) : [String(v)]);
  const strange = (t) => words(String(t).replace(/\$\{[^}]*\}|\{\{[^}]*\}\}/g, ' ')).filter(w => w.length >= 4 && !/^\d+$/.test(w) && !vocabulary.has(w));
  const look = (where, steps) => {
    for (const s of stepsIn(steps).steps) {
      if (explained(s)) continue;
      const said = [...COMPARED.flatMap(k => texts(s[k])), ...texts([s.on, s.items, s.click, s.doubleClick, s.rightClick, s.hover, s.into, s.from, s.tick, s.untick, s.drag, s.to, s.ifShown, s.ifNotShown, s.whileShown].filter(x => x && typeof x === 'object'))];
      const bad = said.find(t => strange(t).length > 0);
      if (bad != null) out.push({ where, text: String(bad).slice(0, 80), word: strange(bad)[0] });
    }
  };
  for (const p of doc.pieces || []) look(`piece ${p.id}`, p.steps);
  for (const t of doc.tests || []) look(`test ${t.id}`, t.steps);
  return out;
}

/** Values the code gives to names such as password or token: texts that must not be in the file. */
function secretValues(texts) {
  const out = new Set();
  // A whole name, looked at by itself afterwards; what it is given is looked into again.
  const NAMED = '[\\w.-]{1,400}', secret = (name) => /pass|pwd|secret|token|api[_-]?key|credential/i.test(name) && SECRET_FIELD.test(name);
  // A locator, a sentence, a version, a name in the code: no secret.
  const no = /^(?:\[|#[A-Za-z]|\.[A-Za-z]|\/\/|\$\{|\{\{|<)|^\w+\[|="|\([^)]*\)$|\s\S+\s|^[\^~]?\d+(?:\.\d+)+$|^(?:process|os|env|System|config|this|self)\.|^(?:true|false|null|none|undefined|password|secret|token|text|string|submit)$/i;
  const take = (v) => { const t = String(v).trim(); if (t.length >= 4 && t.length <= 400 && !no.test(t)) out.add(t); };
  for (const whole of texts) {
    // A line of a million characters is looked at in pieces that overlap.
    const text = whole.split(/\r?\n/).flatMap(l => (l.length <= 2000 ? [l] : Array.from({ length: Math.ceil(l.length / 1500) }, (_, i) => l.slice(i * 1500, i * 1500 + 2000)))).join('\n');
    const given = `["'\`]?\\b(${NAMED})["'\`]?\\s*(?::|=>|=(?!=))\\s*`;
    for (const m of text.matchAll(new RegExp(`${given}(?=(["'\`])((?:\\\\.|(?!\\2)[^\\\\\\n\\r])+)\\2)`, 'gi'))) if (secret(m[1])) take(m[3]);
    // A text in which a backslash is nothing special: @"abc\", r'abc\'
    for (const m of text.matchAll(new RegExp(`${given}[@rR$]{0,2}(?=(["'])([^"'\\n\\r]+\\\\)\\2)`, 'gi'))) if (secret(m[1])) take(m[3]);
    // Typed into what is called a password: cy.get(login.passwd).type('…'), passwordInput.sendKeys("…")
    for (const m of text.matchAll(/^.*(?:pass(?:word|wd|code)?|pwd)\w*(?=\W).*?\.(?:type|fill|sendKeys|send_keys|setValue|pressSequentially)\(\s*(?:[^,()"'`]+,\s*)?(['"`])((?:\\.|(?!\1)[^\\\n\r])+)\1/gim)) take(m[2]);
    // PASSWORD=… in a settings file: one word.
    for (const m of text.matchAll(new RegExp(`^[ \\t]*(?:export[ \\t]+)?(${NAMED})[ \\t]*[=:][ \\t]*([^\\s"'\`(){}\\[\\],;]{4,})[ \\t]*$`, 'gim'))) if (secret(m[1]) && !/^[A-Za-z_]\w*(?:\.\w+)+$/.test(m[2]) && /[\d\W_]|[a-z][A-Z]/.test(m[2])) take(m[2]);
  }
  return out;
}
/** Where one of those values stands in the file: [where]. A password that is wrong on purpose is said to be. */
function leaksOf(doc, values) {
  const out = [];
  const holds = (t) => [...values].some(v => t === v || (v.length >= 6 && t.includes(v)));
  // How an element is found is no value: a name such as "password" stands there all the time.
  const NO_VALUE = new Set(['src', 'id', 'file', 'test', 'on', 'items', 'of', 'click', 'doubleClick', 'rightClick', 'hover', 'into', 'from', 'tick', 'untick', 'drag', 'to', 'in', 'ifShown', 'ifNotShown', 'whileShown', 'use', 'as']);
  (function walk(v, where) {
    if (typeof v === 'string') { if (holds(v)) out.push(where); return; }
    if (Array.isArray(v)) { for (const x of v) walk(x, where); return; }
    if (!v || typeof v !== 'object' || v.wrongOnPurpose === true) return;
    for (const [k, x] of Object.entries(v)) if (!NO_VALUE.has(k)) walk(x, where);
  })(doc.notConverted || [], 'notConverted');
  if (typeof doc.project === 'string' && holds(doc.project)) out.push('"project"');
  const look = (v, where) => (function walk(x, step = false) {
    if (typeof x === 'string') { if (holds(x)) out.push(where); return; }
    if (Array.isArray(x)) { for (const y of x) walk(y, step); return; }
    if (!x || typeof x !== 'object') return;
    // A step that calls with "wrongOnPurpose" beside it lets through the passwords its body holds
    // (sentOnPurpose), and nothing else of it: not a header, not the address.
    if (step && x.wrongOnPurpose === true && x.call && typeof x.call === 'object' && !Array.isArray(x.call)) {
      const let1 = new Set(sentOnPurpose(x));
      const { body, ...call } = x.call;
      walk([Object.entries(x).filter(([k]) => k !== 'call' && !NO_VALUE.has(k)).map(([, y]) => y), Object.values(call)]);
      if (body && typeof body === 'object' && !Array.isArray(body)) { for (const [k, y] of Object.entries(body)) if (!(SECRET_FIELD.test(k) && let1.has(y))) walk(y); } else walk(body);
      return;
    }
    if (x.wrongOnPurpose === true) return;
    for (const [k, y] of Object.entries(x)) if (!NO_VALUE.has(k)) walk(y, k === 'steps');
  })(v);
  for (const s of doc.settings || []) look(s, `setting ${s.name}`);
  for (const p of doc.pieces || []) look(p, `piece ${p.id}`);
  for (const t of doc.tests || []) look(t, `test ${t.id}`);
  return [...new Set(out)];
}

// ── What is written into the file ────────────────────────────────────────────

/**
 * The account as the checker writes it into the file. `of`: a fingerprint of the file it was
 * made for. The file leaves the person's computer and their code does not: places only,
 * never a line of it.
 */
const accountOf = (a, of, more = {}) => ({
  // The framework's habits a run keeps for this file (format.js HABITS): the platform reads them here.
  of, kit: KIT, habits: HABITS, files: a.files, testFiles: a.testFiles, tests: a.tests, converted: a.converted, leftOut: a.leftOut, assertions: a.assertions, checked: a.checked, leftOutLines: a.leftOutLines,
  missingTests: a.missingTests.length, missingAssertions: a.missingAssertions.length, missingActions: a.missingActions.length, missingOthers: a.missingOthers.length, missingValues: a.missingValues.length, unknownLines: a.unknownLines.length,
  crowded: a.crowded.length, looser: a.differs.filter(d => !d.note).length, explained: a.differs.filter(d => d.note).length, otherTests: a.otherTests, otherFiles: a.otherFiles, unused: a.unused.length,
  // Assertions of the code that could not be tied to a test, so nothing was compared with them.
  untied: a.untied.length, untiedAt: a.untied.filter(u => u.file).slice(0, 50).map(u => `${u.file}:${u.line}`),
  missing: [...a.missingTests.map(m => `${m.file}:${m.line} test “${m.test}”`), ...a.missingAssertions.map(m => `${m.file}:${m.line} ${m.what === 'assertion' ? 'an assertion' : m.what}`), ...a.missingOthers.map(m => `${m.file}:${m.line} ${m.what}`), ...a.missingActions.map(m => `${m.file}:${m.line} an action`), ...a.missingValues.map(m => `${m.file}:${m.line} values that no step holds`), ...a.unknownLines].slice(0, 50),
  differs: a.differs.slice(0, 200).map(d => ({ at: d.at, how: d.how.replace(/“[^”]*”/g, 'a value'), ...(d.note ? { note: d.note.slice(0, 200) } : {}) })), ...more,
});

return { KIT, AUTOMATION, automationOf, meansTest, skippedAlways, uncommented, triesValue, triesForAll, triesOfBlocks, triesOfSetup, triesOfTest, EXPECTS, marksOfTest, accountFor, liveMisread, withLive, strangeIn, leaksIn, withoutAddressPaths, accountAlone, rowsCounted, wordsOfTexts, notInCode, secretValues, leaksOf, accountOf };
})();

// ── The checker ──────────────────────────────────────────────────────────────
// node replayable-migration/check.mjs [file.json] [--code folder] [--changed]
// Reads the file and the code beside it, says what is wrong, missing or weaker than the code,
// and writes its count into the file, a page to look at (report.html) and the cited lines of the
// code (lines.json, which the upload page can show beside the steps without sending it). It
// changes nothing else and sends nothing anywhere.

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const at = args.indexOf('--code');
const codeArg = at >= 0 ? path.resolve(args.splice(at, 2)[1] || '.') : null;
const onlyChanged = args.includes('--changed');
if (onlyChanged) args.splice(args.indexOf('--changed'), 1);
const fileArg = args[0] ? path.resolve(args[0]) : null;
// Started inside its own folder: the code is in the folder above.
if (!codeArg && fs.realpathSync('.') === fs.realpathSync(here) && fs.existsSync(path.join(here, 'REPLAYABLE-MIGRATION.md'))) process.chdir(path.dirname(here));
const file = fileArg || (fs.existsSync(path.join(here, 'replayable-migration.json')) || fs.existsSync(path.join(here, 'REPLAYABLE-MIGRATION.md')) || fs.existsSync(path.join(here, 'parts')) ? path.join(here, 'replayable-migration.json') : path.resolve('replayable-migration.json'));
const partsFolder = path.join(path.dirname(file), 'parts');
// What is said holds words of the code and of the file: nothing in them moves the cursor or ends a line.
const plain = (t) => String(t).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ');
const say = (line = '') => process.stdout.write(`${/^\n/.test(line) ? '\n' : ''}${plain(String(line).replace(/^\n/, ''))}\n`);
const stop = (line) => { say(line); process.exit(1); };
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const hash = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')); } catch (err) { return stop(`${path.basename(p)} cannot be read as JSON: ${err.message}`); } };

// What is written stands in the folder of the file, and nowhere a link there leads to: written
// beside its place and then put there, which replaces a link instead of following it.
function put(target, text) {
  const dir = path.dirname(path.resolve(target));
  // A link that lies in the repository leads where the repository wants: none is followed, however
  // the file, the program or the folder was named. (Links on the way to where the person is, and
  // such as /tmp, are their own.)
  const under = (p, base) => { const r = path.relative(base, p); return r === '' || (r !== '..' && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r)); };
  const up = (p) => { const out = [p]; while (path.dirname(p) !== p) out.push(p = path.dirname(p)); return out; };
  const cwd = path.resolve('.'), called = path.resolve(process.argv[1] || here), work = [cwd, ...(codeArg ? [codeArg] : [])];
  const bases = [...work, ...[...work, dir, called].flatMap(up).filter(p => fs.existsSync(path.join(p, '.git')))].map(p => fs.realpathSync(p));
  const linked = (p) => fs.lstatSync(p).isSymbolicLink(), outside = (p) => !under(cwd, p);
  const links = linked(dir) || [dir, called].flatMap(up).some(p => outside(p) && linked(p) && (path.dirname(p) !== path.parse(p).root || bases.some(b => under(fs.realpathSync(path.dirname(p)), b))))
    || (!fileArg && !bases.some(b => under(fs.realpathSync(dir), b)));
  if (links) stop(`${path.basename(dir)} is, or is inside, a link to a folder somewhere else: nothing is written there. Put the kit's folder itself into the repository, and run this from the repository's top folder.`);
  const beside = path.join(dir, `.${path.basename(target)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}`);
  try { fs.writeFileSync(beside, text, { flag: 'wx' }); fs.renameSync(beside, target); } catch (err) { try { fs.unlinkSync(beside); } catch { /* it was never written */ } throw err; }
}

// ── The file, or the parts it is made of ─────────────────────────────────────
const partNames = fs.existsSync(partsFolder) ? fs.readdirSync(partsFolder).filter(n => n.endsWith('.json')).sort() : [];
function merged() {
  const out = { format: FORMAT, source: undefined, project: undefined, settings: [], pieces: [], tests: [], notConverted: [] };
  const wrong = [], owner = new Map();
  for (const name of partNames) {
    const part = readJson(path.join(partsFolder, name));
    if (!part || typeof part !== 'object' || Array.isArray(part)) { wrong.push(`${name}: it is not a JSON object`); continue; }
    for (const k of Object.keys(part)) {
      if (k === 'format' || k === '$schema' || k === 'account') continue;
      if (k === 'source' || k === 'project') { if (out[k] === undefined) out[k] = part[k]; else if (stable(out[k]) !== stable(part[k])) wrong.push(`${name}: "${k}" is in another part too, and says something else`); continue; }
      if (!['settings', 'pieces', 'tests', 'notConverted'].includes(k)) { wrong.push(`${name}: "${k}" is not part of the file`); continue; }
      if (!Array.isArray(part[k])) { wrong.push(`${name}: "${k}" must be a list`); continue; }
      for (const x of part[k]) {
        const key = k === 'settings' ? x?.name : k === 'pieces' ? x?.id : null;
        const before = key == null ? null : owner.get(`${k} ${key}`);
        if (before) { if (stable(before.x) !== stable(x)) wrong.push(`${name}: ${before.name} has the ${k === 'settings' ? 'setting' : 'piece'} ${key} too, and it is not the same. Keep one, or give it another ${k === 'settings' ? 'name' : 'id'}`); continue; }
        if (key != null) owner.set(`${k} ${key}`, { x, name });
        out[k].push(x);
      }
    }
  }
  if (wrong.length) { say(`${many(wrong.length, 'problem')} in the parts:`); for (const w of wrong.slice(0, 40)) say(`- ${plain(w)}`); stop('\nChange the parts and run this again.'); }
  return JSON.parse(JSON.stringify(out));
}
if (!partNames.length && !fs.existsSync(file)) stop(`There is no file ${path.relative(process.cwd(), file) || file} yet, and no parts in ${path.relative(process.cwd(), partsFolder)}.`);
const doc = partNames.length ? merged() : readJson(file);

const problems = problemsOf(doc);
if (problems.length) {
  say(`${many(problems.length, 'problem')} in ${partNames.length ? 'the parts' : path.basename(file)}:`);
  for (const p of problems.slice(0, 60)) say(`- ${plain(p.where)}: ${plain(p.what)}`);
  if (problems.length > 60) say(`- and ${problems.length - 60} more`);
  stop(`\nChange the ${partNames.length ? 'parts' : 'file'} and run this again.`);
}

// ── The code ─────────────────────────────────────────────────────────────────
// All code of the repository: helpers may be anywhere. "source.part" says which folder's tests
// the file is about; the tests of other folders are counted and named, and not asked for.
// What the file names is never outside this folder: only a person's --code may be.
const part = !codeArg && doc.source && typeof doc.source.part === 'string' ? doc.source.part.trim() : '';
const root = codeArg || path.resolve('.');
if (!fs.existsSync(root)) stop(`There is no folder ${root}.`);
const top = fs.realpathSync(root);
const inside = (p) => { try { const r = path.relative(top, fs.realpathSync(p)); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); } catch { return false; } };
if (part && fs.existsSync(path.resolve(root, part)) && !inside(path.resolve(root, part))) stop('"source.part" names a folder outside this repository.');
if (part && !fs.existsSync(path.resolve(root, part))) stop(`"source.part" is the path of a folder in this repository, such as "e2e" or "cypress/tests/ui". There is no folder ${JSON.stringify(part)} here.`);
const partRoot = part ? `${path.relative(root, path.resolve(root, part)).split(path.sep).join('/')}/` : '';
const DATA_FILE = /\.(?:json|csv|tsv|ya?ml|properties|ini|toml|xml|txt|env|html|md|sql|graphql|conf|cfg)$/i;
// What the build server runs, read for how many times a failed test is tried again and for nothing
// else (it is not cited, not searched for words, and none of it is written anywhere).
const RUNNER_FILE = /^(?:Jenkinsfile|.+\.runsettings)$/i;
const files = [], texts = [], settingsTexts = [], data = [], runner = [];
let size = 0;
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && /^\.env/.test(entry.name) && fs.statSync(full).size < 1e6) { settingsTexts.push(fs.readFileSync(full, 'utf8')); continue; }
    if (entry.name.startsWith('.') || SKIPPED_FOLDER.test(entry.name)) continue;
    if (entry.isDirectory()) { walk(full); continue; }
    if (!entry.isFile() || size > 3e8) continue;
    const bytes = fs.statSync(full).size, rel = path.relative(root, full).split(path.sep).join('/');
    if (RUNNER_FILE.test(entry.name) && bytes < 1e6) { runner.push([rel, fs.readFileSync(full, 'utf8')]); continue; }
    if (CODE_FILE.test(entry.name) && bytes < 3e6) { const text = fs.readFileSync(full, 'utf8'); size += bytes; files.push({ path: rel, text, outside: !!partRoot && !rel.startsWith(partRoot) }); texts.push(text); }
    else if (DATA_FILE.test(entry.name) && bytes < 3e6 && !/lock/i.test(entry.name)) { const text = fs.readFileSync(full, 'utf8'); size += bytes; texts.push(text); settingsTexts.push(text); data.push([rel, text.split(/\r?\n/).length, text]); }
  }
})(root);
// (Those of its own folders: .github/workflows/*.yml, .gitlab-ci.yml at the top.)
for (const [dir, only] of [['.github/workflows', /\.ya?ml$/i], ['.', /^\.gitlab-ci\.ya?ml$/i]]) {
  let entries = []; try { if (inside(path.join(root, dir))) entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { /* none */ }
  for (const entry of entries) { const full = path.join(root, dir, entry.name); if (entry.isFile() && only.test(entry.name) && fs.statSync(full).size < 1e6) runner.push([path.relative(root, full).split(path.sep).join('/'), fs.readFileSync(full, 'utf8')]); }
}

// Which code base this is, as a fingerprint: of the repository's address (without who signs in
// to it), else of the name the project gives itself, else of the folder's. It is how Replayable
// knows that a second file is about the same code; nothing can be read from it.
function codeBase() {
  const read = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
  for (let dir = top, n = 0; n < 12; n++, dir = path.dirname(dir)) {
    const git = path.join(dir, '.git');
    if (fs.existsSync(git)) {
      let folder = git;
      if (!fs.statSync(git).isDirectory()) { const at = read(git).match(/^gitdir:\s*(.+)$/m); folder = at ? path.resolve(dir, at[1].trim()) : git; const common = read(path.join(folder, 'commondir')).trim(); if (common) folder = path.resolve(folder, common); }
      const config = read(path.join(folder, 'config')), remote = (config.match(/\[remote "origin"\][^[]*?\burl\s*=\s*(\S+)/) || config.match(/\[remote "[^"]+"\][^[]*?\burl\s*=\s*(\S+)/) || [])[1];
      if (remote) return hash(`repository ${remote.replace(/^[a-z+]+:\/\//i, '').replace(/^[^@/]*@/, '').replace(/^([^/:]+):(?:\d+\/)?/, '$1/').replace(/\.git\/?$/, '').replace(/\/+/g, '/').replace(/\/$/, '').toLowerCase()}`);
      return hash(`folder ${path.basename(dir)}`);
    }
    if (path.dirname(dir) === dir) break;
  }
  let own = ''; try { own = String(JSON.parse(read(path.join(top, 'package.json'))).name || ''); } catch { /* not a package */ }
  own = own || (read(path.join(top, 'pom.xml')).match(/<artifactId>([^<]+)<\/artifactId>/) || [])[1] || (read(path.join(top, 'pyproject.toml')).match(/^name\s*=\s*["']([^"']+)["']/m) || [])[1] || '';
  return hash(own ? `project ${own}` : `folder ${path.basename(top)}`);
}

// Which of the code has changed since the file was last right: what has to be written again.
const stateFile = path.join(path.dirname(file), '.state.json');
const now = Object.fromEntries(files.map(f => [f.path, hash(f.text)]));
if (onlyChanged) {
  let before = null; try { before = JSON.parse(fs.readFileSync(stateFile, 'utf8')).code; } catch { /* never finished */ }
  if (!before) stop('The file was never finished here, so nothing is known about what has changed since.');
  const lists = [['Changed', Object.keys(now).filter(p => before[p] && before[p] !== now[p])], ['New', Object.keys(now).filter(p => !before[p])], ['Gone', Object.keys(before).filter(p => !now[p])]];
  for (const [title, list] of lists) { say(`${title}: ${list.length}`); for (const p of list.slice(0, 200)) say(`- ${p}`); }
  process.exit(0);
}

const a = accountFor(doc, files, data, runner);
const made = testsOf(doc);
const checks = made.reduce((n, t) => n + countChecks(t.steps), 0), conditional = made.reduce((n, t) => n + countConditional(t.steps), 0);
// (Both as this checker finds them and as the checker of 2026-12-04 did: account.js, strangeIn, leaksIn.)
const strange = strangeIn(doc, [...texts, ...settingsTexts]);
// Passwords: what the tests, their helpers wherever they are and the settings beside them hold,
// not the application's own code.
const secrets = leaksIn(doc, files, partRoot, settingsTexts);
const said = JSON.stringify([doc.pieces, doc.tests].map(l => l.map(x => x.steps)));
const today = Date.now();
const dates = [...new Set([...said.matchAll(/"(?:type|is|contains|text|choose|value)":"([^"]*?(?:20\d\d-\d\d-\d\d|\d\d?[/.]\d\d?[/.]20\d\d)[^"]*)"/g)].map(m => m[1]).filter((t) => { const m = t.match(/(20\d\d)-(\d\d)-(\d\d)/) || [...t.matchAll(/(\d\d?)[/.](\d\d?)[/.](20\d\d)/g)].map(x => [x[0], x[3], x[1], x[2]])[0]; return m && [[m[2], m[3]], [m[3], m[2]]].some(([mo, d]) => Math.abs(Date.UTC(Number(m[1]), Number(mo) - 1, Number(d)) - today) < 45 * 864e5); }))];

const left = doc.notConverted.length;
doc.account = accountOf(a, hash(stable(withoutAccount(doc))), { checks, conditional, strange: strange.length, repo: codeBase() });
// Only the count is written: the rest of the file stays as the agent wrote it.
(function write() {
  const line = `"account": ${JSON.stringify(doc.account)}`;
  if (!partNames.length) {
    const text = fs.readFileSync(file, 'utf8');
    const next = /,\s*"account":\s*\{[^\n]*\}\s*\}\s*$/.test(text) ? text.replace(/,\s*"account":\s*\{[^\n]*\}\s*\}\s*$/, () => `,\n ${line}\n}\n`) : text.replace(/\s*\}\s*$/, () => `,\n ${line}\n}\n`);
    try { if (stable(JSON.parse(next)) === stable(doc)) { put(file, next); return; } } catch { /* written whole */ }
  }
  put(file, `${JSON.stringify(doc, null, 1).replace(/,\s*"account":[\s\S]*$/, '')},\n ${line}\n}\n`);
})();

// ── A page to look at: each line of the code beside what it has become ───────
(function report() {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const byLine = new Map();
  (function walk(v) { if (Array.isArray(v)) { v.forEach(walk); return; } if (!v || typeof v !== 'object') return; if (v.src) for (const s of [].concat(v.src)) { if (!byLine.has(s)) byLine.set(s, []); byLine.get(s).push(v); } for (const [k, x] of Object.entries(v)) if (k === 'steps') walk(x); })([...doc.pieces, ...doc.tests]);
  const differs = new Map(a.differs.map(d => [d.at, d]));
  const missing = new Map(a.missingAssertions.map(m => [`${m.file}:${m.line}`, m]));
  const untiedAt = new Set(a.untied.filter(u => u.file).map(u => `${u.file}:${u.line}`));
  const short = (s) => { const { src, note, steps, ...x } = s; return JSON.stringify(x); };
  const rows = [];
  for (const f of files) { const words = assertionWordsOf(f.path, f.text); f.text.split(/\r?\n/).forEach((raw, i) => {
    const key = `${f.path}:${i + 1}`, hits = [...(byLine.get(key) || []), ...(byLine.get(`./${key}`) || [])];
    const gone = doc.notConverted.find(n => n.all == null && n.line <= i + 1 && i + 1 <= (n.to ?? n.line) && (n.file === f.path || f.path.endsWith(`/${n.file}`)));
    // (A line asked and not checked is shown, however this checker reads it: the checker before may have asked it.)
    if (!missing.has(key) && (!(isAssertion(raw, f.path, words) || (gone && isWait(raw))) || (f.outside && !hits.length))) return;
    const d = differs.get(key), m = missing.get(key), out = gone, loose = untiedAt.has(key);
    rows.push(`<tr class="${m || loose ? 'bad' : d && !d.note ? 'bad' : d ? 'note' : ''}"><td><b>${esc(key)}</b><pre>${esc(statementAt(f.text.split(/\r?\n/), i, f.path))}</pre></td><td>${hits.filter(h => h.check != null || !hits.some(x => x.check != null)).slice(0, 6).map(h => `<pre>${esc(short(h))}</pre>${h.note ? `<i>${esc(h.note)}</i>` : ''}`).join('') || (out ? `<i>Left out: ${esc(out.what)}. ${esc(out.why)}</i>` : '')}${d ? `<p>${esc(d.how)}</p>` : ''}${m ? '<p>Not checked.</p>' : ''}${loose ? '<p>No test was found that runs it: not compared.</p>' : ''}</td></tr>`);
  }); }
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Your code and the file</title><style>body{font:14px/1.5 system-ui,sans-serif;margin:24px auto;max-width:1200px;padding:0 16px}table{border-collapse:collapse;width:100%}td{border-top:1px solid #ddd;padding:8px;vertical-align:top;width:50%}pre{white-space:pre-wrap;word-break:break-word;margin:4px 0;font:12px/1.45 ui-monospace,monospace}.bad td{background:#fff0f0}.note td{background:#fff9e6}p{margin:4px 0}</style><h1>Your code and the file</h1><p>${a.assertions} assertions of ${a.tests} tests; ${checks} checks of ${made.length} tests.${a.untied.some(u => !u.sentence) ? ` The checker could not tie ${a.untied.some(u => !u.file) ? 'the code\'s assertions' : `${a.untied.filter(u => !u.sentence).length} of them`} to a test, so it could not compare them.` : ''}${a.untied.some(u => u.sentence) ? ` It could not tie ${a.untied.filter(u => u.sentence).length} ${a.untied.filter(u => u.sentence).length === 1 ? 'sentence' : 'sentences'} of the scenarios to a step definition: what ${a.untied.filter(u => u.sentence).length === 1 ? 'it runs was' : 'they run was'} not compared.` : ''} Red: not checked, not compared, or weaker than the code. Yellow: different, with the reason. This page stays on this computer.</p><table>${rows.slice(0, 5000).join('\n')}</table>`;
  try { put(path.join(path.dirname(file), 'report.html'), html); } catch { /* a page to look at, nothing more */ }
})();

// ── The cited lines, for the page that shows the file before it is brought in ─
(function citedLines() {
  const texts = new Map(files.map(f => [f.path, f.text.split(/\r?\n/)])), found = new Map(), out = {};
  const fileOf = (p) => { if (!found.has(p)) found.set(p, texts.has(p) ? p : [...texts.keys()].find(x => x.endsWith(`/${p}`)) || null); return found.get(p); };
  const take = (src) => { const m = String(src).match(/^(.+):(\d+)$/); if (!m || out[src] != null) return; const f = fileOf(m[1].replace(/\\/g, '/').replace(/^\.\//, '')), line = f && texts.get(f)[Number(m[2]) - 1]; if (line != null && line.trim()) out[src] = line.trim().slice(0, 240); };
  (function walk(v) { if (Array.isArray(v)) { v.forEach(walk); return; } if (!v || typeof v !== 'object') return; if (v.src) [].concat(v.src).forEach(take); if (Array.isArray(v.steps)) walk(v.steps); })([...doc.pieces, ...doc.tests]);
  for (const n of doc.notConverted) if (Number.isInteger(n.line)) take(`${n.file}:${n.line}`);
  try { put(path.join(path.dirname(file), 'lines.json'), JSON.stringify({ format: 'replayable-migration-lines/1', about: 'Lines of your code. This file stays on your computer: the upload page reads it and does not send it.', of: doc.account.of, lines: out }, null, 1)); } catch { /* something to look at, nothing more */ }
})();

// ── What is said ─────────────────────────────────────────────────────────────
say(`The code: ${many(a.tests, 'test')} in ${many(a.testFiles, 'file')}, ${many(a.assertions, 'assertion')} (${part || path.relative(process.cwd(), root) || 'this folder'}).`);
say(`The file: ${many(made.length, 'test')} with ${many(checks, 'check')}; ${many(left, 'entry', 'entries')} in notConverted.`);
const list = (title, items, show, most = 60) => { if (!items.length) return; say(`\n${title}`); for (const x of items.slice(0, most)) say(`- ${plain(show(x))}`); if (items.length > most) say(`- and ${items.length - most} more`); };
const is = (n, one, more) => (n === 1 ? one : more);
list(`${many(a.missingTests.length, 'test')} of the code ${is(a.missingTests.length, 'is', 'are')} in no "from" and not in "notConverted":`, a.missingTests, m => `${m.file}:${m.line}  ${m.test}`);
list(`${many(a.missingAssertions.length, 'assertion')} of the code ${is(a.missingAssertions.length, 'is', 'are')} in no CHECK's "src" and not in "notConverted":`, a.missingAssertions, m => `${m.file}:${m.line}  ${m.text}${m.what === 'assertion' ? '' : `  (the ${m.what})`}${m.why ? `  (${m.why})` : ''}${m.tests.length ? `  (not in ${many(m.tests.length, 'test')} that ${is(m.tests.length, 'calls', 'call')} it: ${m.tests.slice(0, 3).map(t => `“${t}”`).join(', ')}${m.tests.length > 3 ? ', …' : ''})` : ''}`);
list(`${many(a.missingOthers.length, 'other line')} that ${is(a.missingOthers.length, 'decides', 'decide')} what a test proves ${is(a.missingOthers.length, 'is', 'are')} in no step's "src" and not in "notConverted":`, a.missingOthers, m => `${m.file}:${m.line}  ${m.text}  (${m.what}${m.why ? `; ${m.why}` : ''})`);
list(`${many(a.missingActions.length, 'action')} of the code ${is(a.missingActions.length, 'is', 'are')} in no step's "src" and not in "notConverted":`, a.missingActions, m => `${m.file}:${m.line}  ${m.text}${m.why ? `  (${m.why})` : ''}`);
list(`${many(a.missingValues.length, 'place')} of the code ${is(a.missingValues.length, 'gives', 'give')} values that no step of ${is(a.missingValues.length, 'its test', 'their tests')} holds. Write them (every row, every argument). Where the code never uses one, cite the line on a step with a "note" that says so:`, a.missingValues, m => `${m.file}:${m.line}  ${m.values.map(v => `“${v}”`).join(', ')}`);
list(`${many(a.unknownLines.length, 'line')} in "src" ${is(a.unknownLines.length, 'does', 'do')} not exist:`, a.unknownLines, u => u);
list(`${many(a.crowded.length, 'step')} ${is(a.crowded.length, 'stands', 'stand')} for too many lines of one test. Write a step for each:`, a.crowded, c => `${c.at}  (${c.lines} ${c.what} on one step)`);
const weaker = a.differs.filter(d => !d.note);
list(`${many(weaker.length, 'step')} ${is(weaker.length, 'differs', 'differ')} from ${is(weaker.length, 'its', 'their')} line. Make ${is(weaker.length, 'it', 'them')} say what the code says. Only where that cannot be done, say why in the step's "note": a person reads it.`, weaker, d => `${d.at}  ${d.how}:  ${d.text}${d.where ? `  (${d.where})` : ''}`);
list(`${many(strange.length, 'step')} ${is(strange.length, 'holds', 'hold')} a word that is nowhere in the code or its data. Correct ${is(strange.length, 'it', 'them')}; where you worked it out, say how in the step's "note".`, strange, s => `${s.where}: “${s.text}” (${s.word})`);
list(`${many(secrets.length, 'place')} in the file ${is(secrets.length, 'holds', 'hold')} a password or a token of the code. Make it a secret setting. One that is wrong on purpose has "wrongOnPurpose": true.`, secrets, s => s);
list(`${many(dates.length, 'text')} ${is(dates.length, 'looks', 'look')} like a date of these days. A date made when the test runs is {{TODAY}} and its like, or is left out with the reason; a fixed one stays.`, dates, d => `“${d.slice(0, 60)}”`, 10);
// What the checker could not tie to a test, it could not compare with the file's checks.
const untied = a.untied.filter(u => u.file && !u.sentence), sentences = a.untied.filter(u => u.sentence), blind = a.untied.some(u => !u.file);
list(`${many(untied.length, 'assertion')} of the code could not be tied to a test: the checker found no test that runs ${is(untied.length, 'it', 'them')}, so it could not compare the checks of the file with ${is(untied.length, 'it', 'them')}:`, untied, u => `${u.file}:${u.line}  ${u.text}  (${u.why})`);
list(`${many(sentences.length, 'sentence')} of the scenarios brought over could not be tied to a step definition: the checker cannot tell what ${is(sentences.length, 'it runs', 'they run')}, so it could not compare the checks of the file with ${is(sentences.length, 'it', 'them')}:`, sentences, u => `${u.file}:${u.line}  ${u.text}  (${u.why})`);
if (blind) say(`\nThe checker found no assertion in this code${checks ? `, and the file has ${many(checks, 'check')}` : ''}: it cannot read how this code checks, so it compared nothing with it.`);
list(`For you to know: ${many(a.unused.length, 'assertion')} ${is(a.unused.length, 'stands', 'stand')} in helpers that no test of this part calls, as far as can be read. Nothing to do if that is so:`, a.unused, u => u, 10);
if (a.otherTests) say(`\nOther folders of this repository hold ${many(a.otherTests, 'more test')} in ${many(a.otherFiles, 'file')}, which this file is not about.`);
if (!a.tests) say('\nNo test was found in this folder: is it the right one? (--code <folder>, or "source.part")');
const todo = a.missingTests.length + a.missingAssertions.length + a.missingOthers.length + a.missingActions.length + a.missingValues.length + a.unknownLines.length + a.crowded.length + weaker.length + strange.length + secrets.length;
if (todo || !a.tests) stop(`\nPut what is missing into the ${partNames.length ? 'parts' : 'file'}, or into "notConverted" with the reason, and run this again. Read each line before you cite it, and cite it on the step that does what it does: a line number that is only added to some step is a check that is lost.`);
if (a.untied.length) stop(`\nThis is not accounted for: what the checker could not tie to a test, it could not compare. ${blind ? 'Find how this code checks, and cite each of its assertions on a CHECK of every test that runs it' : `For each line above, find the tests that run it and cite it on a CHECK of every one of them${sentences.length ? ' (for a sentence: find the step definition it runs, and cite what that asserts on the checks of its scenario)' : ''}`}, or put it in "notConverted" with the reason. The checker cannot see that you did: check it by hand, then tell the person which ${blind ? 'assertions' : 'lines'} the checker could not tie and that you checked them by hand.`);
put(stateFile, JSON.stringify({ of: doc.account.of, code: now }));
const reasons = a.differs.length;
list('For a person to read, with your reason:', a.differs.filter(d => d.note), d => `${d.at}  ${d.how}:  ${d.note.slice(0, 160)}`, 20);
if (a.leftOutLines || a.leftOut || reasons) say(`\nA person reads this before the file is used: ${[a.leftOut ? `${many(a.leftOut, 'whole test')} of ${a.tests} left out` : '', a.leftOutLines ? `${many(a.leftOutLines, 'assertion')} of ${a.assertions} left out` : '', reasons ? `${many(reasons, 'step')} that ${is(reasons, 'differs', 'differ')} from the code, with your reason` : ''].filter(Boolean).join('; ')}. Could one of them still be said as the code says it?`);
say(`\nEverything is accounted for. The file is ready to upload: ${path.relative(process.cwd(), file)}. What each line has become is in ${path.relative(process.cwd(), path.join(path.dirname(file), 'report.html'))}.`);
