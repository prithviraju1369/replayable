// From the file an agent wrote (format.js) to the tests of a project: every step of it as
// the row of `actions` that does the same. Pure: it reads nothing and stores nothing.
//
// Three rules:
//   - A step says what the code says, as strictly as the code says it. Where Replayable's
//     own step is looser by habit ("contains" without capitals, a field's words instead of
//     its value), the step made here carries what makes it as strict.
//   - What cannot be said is said to be lost, by test, line and reason. Nothing is left out
//     silently and nothing is replaced by something like it.
//   - How Replayable finds an element is not decided here. A step keeps the code's own
//     locator (`code`); the first run that finds the element with it takes the selectors a
//     recording would have taken (runner engine/codeLocator.js).
import crypto from 'node:crypto';
import { testsOf, isCheck, countChecks, countConditional, locatorWords, locatorCode, newCounter, spend, stable, SECRET_FIELD, sentAsForm, termsOf, runMakesUp, madeUpName, VALUE_CONDITIONS } from './format.js';
import { written, toCss } from './written.js';
import { testsWithData } from './dataRows.js';
import { rewriteNetworkAnchors } from '../../services/networkAnchors.js';
import { markOf } from '../expectedFailure.js';
import { MAY_BE_ERROR_PAGE, mayBeErrorPage } from '../failWhen.js';

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isText = (v) => typeof v === 'string';
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const NAME_IN = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;
const clip = (v, n = 60) => { const t = String(v ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

export const fingerprint = (v) => crypto.createHash('sha256').update(stable(v)).digest('hex').slice(0, 16);

// ── The framework's habits ───────────────────────────────────────────────────
// Which text of an element its checks compare, whether its typing presses keys, and what it
// calls an attribute. Anything not known compares what a person sees, and types as a person.
// `habits`: what the file's account says the kit it was checked with knew (format.js HABITS);
// a habit a file of an earlier kit could not turn off is kept only from then on.
export function habitsOf(framework, { habits = 0 } = {}) {
  const f = String(framework || '').toLowerCase();
  const playwright = /playwright/.test(f), cypress = /cypress/.test(f), testcafe = /testcafe/.test(f);
  const selenium = /selenium|selenide|serenity|robot|protractor|watir|capybara|nightwatch|appium|geb|atata/.test(f) && !/browser library/.test(f);
  return { held: playwright || cypress, keys: !playwright, selenium, testcafe, cypress,
    // Playwright refuses a locator that finds several; Cypress refuses to act on several.
    strict: playwright ? 'all' : cypress ? 'actions' : null,
    // Whether a field or a button is disabled: as HTML has it, for everybody but Playwright.
    native: !playwright,
    // A text in a locator or on the page is found with its capitals by everybody but Playwright.
    capitals: !playwright,
    // Cypress's visit fails a test when the page answers 400 or more (unless failOnStatusCode: false).
    visit: cypress && habits >= 1,
    // A framework that presses keys presses those of a date into a date field (Cypress's type() takes
    // only a date in the field's own form): written on the step (`how.dateKeys`), so a step saved
    // before does as it did.
    dateKeys: !cypress && habits >= 1,
    // A value put into the storage before the first page is there when that page loads: Cypress's
    // page already belongs to the site, Playwright has addInitScript. The others start on a blank
    // page, where storing fails.
    storesFirst: playwright || cypress,
    // A dialog no line answers fails the test where the browser is driven through WebDriver: the
    // next command meets it ("unexpected alert open"). Only names that surely mean WebDriver: a
    // bare "robot" is written for the Browser library too, which Playwright drives (SeleniumLibrary
    // says "selenium"); Capybara and Serenity may drive another browser. (The test's setting
    // "asks a question that no step answers": failWhenOf.)
    strayDialogs: habits >= 2 && /selenium|selenide|protractor|watir|nightwatch/.test(f) && !/browser library|playwright|puppeteer|cypress|webdriverio|testcafe/.test(f),
    // Cypress fails a test when its page throws an error nothing catches, unless the code lets
    // it pass (uncaught:exception answered false: { "pageErrors": "ignore" }). (The test's setting
    // "has an error in its scripts that nothing catches": failWhenOf.)
    pageErrors: cypress && habits >= 2,
    // Cypress's be.visible calls what is transparent hidden (compileSteps `seen`): from the kit that
    // knew it, so that a file checked before compiles to the steps it had. WebDriver's isDisplayed
    // does too (Selenium's own rule, which Selenide, Protractor, Watir, Nightwatch, Geb, Atata,
    // WebdriverIO and Capybara's drivers ask): from the kit of habits 4. Only names that surely mean
    // it: a bare "robot" or "serenity" may drive Playwright, which calls a transparent element shown.
    transparent: (cypress && habits >= 3) || (habits >= 4 && /selenium|selenide|protractor|watir|nightwatch|webdriver|wdio|capybara|geb|atata/.test(f) && !/browser library|playwright|puppeteer|cypress|testcafe/.test(f)),
    // Cypress's request fails on an answer of 400 or more whatever the test then asks of the answer
    // (unless failOnStatusCode: false, "status": "any"): beside rules of the answer from the kit of
    // habits 4; a file checked before kept it only on a call with no rule at all.
    requestFails: cypress && habits >= 4,
    // A piece that opens the test's first page is not shared when the test stores a value before it:
    // what a test keeps for the storage goes only into a page it opens itself (engine openWithKept).
    opensItsOwn: habits >= 4,
    // An axe scan of the code looks inside the frames of the page where its package puts axe into
    // every frame (Playwright's AxeBuilder, the WebDriver packages); cypress-axe stays in the top
    // page. On the step (a11yCheck.js `frames`) from the kit of habits 4; a step that says
    // "frames" itself is taken at its word.
    scansFrames: habits >= 4 && !cypress,
    // An "open" the code allows any answer for ("status": "any") says on its step that its page may be
    // an error page (lib/failWhen.js mayBeErrorPage), whatever the framework: from the kit that knew
    // it, so that a file checked before compiles to the steps it had.
    meantErrorPage: habits >= 4 };
}
/** The habits a file's account says it was checked for: 0 for a file of an earlier kit, or none. */
export const habitsIn = (doc) => (Number.isInteger(doc?.account?.habits) && doc.account.habits > 0 ? doc.account.habits : 0);
// A date or a time written otherwise than a date or time field's value ("05-06-2026", "6/5/26", "9:30 PM",
// "0930AM", {{TODAY_MDY}}): its keys fill such a field part by part. Any other text, and a value the run
// only learns, types as before.
const DATE = '\\d{1,4}[-/.]\\d{1,2}[-/.]\\d{1,4}', TIME = '\\d{1,2}:\\d{2}(?::\\d{2})?\\s?(?:[AaPp]\\.?[Mm]\\.?)?|\\d{3,4}\\s?[AaPp]\\.?[Mm]\\.?';
const DATE_TEXT = new RegExp(`^(?:${DATE}|${TIME}|${DATE}(?:T|,?\\s+)(?:${TIME}))$`);
const VALUE_FORM = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)?$|^\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$|^\d{4}-\d{2}$/;
// (A day counted from today written so, {{TODAY_MINUS_18_YEARS_DMY}}, too.)
const madeUpDay = (t) => { const m = /^\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}$/.exec(t), d = m && madeUpName(m[1]); return !!d && d.kind === 'day' && d.format != null; };
export const dateKeysOf = (text) => { const t = String(text).trim(); return /^\{\{\s*(?:TODAY|TOMORROW|YESTERDAY|IN_A_WEEK|IN_A_MONTH)_(?:MDY|DMY)\s*\}\}$/.test(t) || madeUpDay(t) || (t.length <= 40 && DATE_TEXT.test(t) && !VALUE_FORM.test(t)); };
// A text as a locator of that framework finds it: a part of what is there, with its capitals.
const asCapitals = (t) => ({ pattern: t.trim().replace(/[.*+?^${}()|[\]\\/]/g, '\\$&').replace(/\s+/g, '\\s{1,20}'), plain: t.trim() });
function withCapitals(l) {
  if (!isObject(l)) return l;
  const out = { ...l };
  for (const f of ['text', 'hasText', 'hasNotText', 'name']) if (typeof out[f] === 'string' && out.exact !== true && out[f].trim() && out[f].length <= 120 && !out[f].includes('{{')) out[f] = asCapitals(out[f]);
  for (const f of ['in', 'has', 'hasNot', 'or', 'frame']) if (isObject(out[f])) out[f] = withCapitals(out[f]);
  return out;
}
// A text as a pattern that finds exactly it; what a run fills in stays what it is.
const patternOf = (t) => t.split(/(\{\{\s*[A-Za-z_][A-Za-z0-9_]*\s*\}\})/).map((p, i) => (i % 2 ? p : p.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'))).join('');
const deep = (l, fields) => isObject(l) && (fields.some(k => l[k] != null) || ['in', 'has', 'hasNot', 'or', 'frame'].some(k => deep(l[k], fields)));
const STATES = ['hasNot', 'hasNotText', 'or', 'checked', 'pressed', 'expanded', 'selected', 'disabled', 'level'];
const oneOfSeveral = (l) => deep(l, ['hasText', 'has', 'nth', ...STATES]);
const pickedOut = (l) => deep(l, ['text', 'hasText', 'has', 'nth', ...STATES]), namedByWords = (l) => deep(l, ['name', 'label', 'placeholder', 'alt', 'title']);
const BOOLEAN_ATTRIBUTES = new Set(['disabled', 'checked', 'selected', 'readonly', 'required', 'multiple', 'hidden', 'autofocus', 'open']);

// ── Small translations ───────────────────────────────────────────────────────
const COMPARE_OPS = { is: 'equals', isNot: 'notEquals', contains: 'contains', notContains: 'notContains', matches: 'matches', equalsNumber: 'numEquals', moreThan: 'gt', atLeast: 'gte', lessThan: 'lt', atMost: 'lte' };
const COUNT_OPS = { is: 'equals', isNot: 'notEquals', atLeast: 'gte', atMost: 'lte', moreThan: 'gt', lessThan: 'lt' };
// How a text compares, as a rule of a check: "contains" with its capitals, as code compares.
function compareRule(o) {
  if (has(o, 'empty')) return { op: o.empty === false ? 'notEmpty' : 'empty' };
  const k = Object.keys(COMPARE_OPS).find(x => has(o, x));
  if (!k) return null;
  const text = typeof o[k] === 'string' ? o[k] : String(o[k]);
  if ((k === 'is' || k === 'isNot') && text.trim() === '') return { op: k === 'is' ? 'empty' : 'notEmpty' };
  return { op: COMPARE_OPS[k], value: text, ...(k === 'contains' || k === 'notContains' ? { matchCase: true } : {}) };
}
const REMEMBERED_OPS = { equalsNumber: 'equals', moreThan: 'gt', atLeast: 'gte', lessThan: 'lt', atMost: 'lte' };
// One value of a comparison: a remembered one reads by its name ("total before"), a number as itself.
const compared = (t) => { const m = /^\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}$/.exec(t.value); return { kind: 'value', label: m ? m[1].toLowerCase().replace(/_+/g, ' ').trim() : '', value: m ? `{{${m[1]}}}` : t.value }; };
function countRule(o) {
  const k = Object.keys(COUNT_OPS).find(x => has(o, x));
  // A number remembered earlier is filled in by the run.
  return { op: COUNT_OPS[k], value: typeof o[k] === 'string' && o[k].includes('{{') ? o[k] : Number(o[k]) };
}
const asText = (v) => (typeof v === 'string' ? v : JSON.stringify(v));
// A field of the object at `at`, as a path the engine walks by itself: `.bio`, or `['a.b']` for one key.
const childPath = (at, name) => `${String(at ?? '$').trim()}${/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? `.${name}` : `['${name.replace(/[\\']/g, '\\$&')}']`}`;
// Rules about a request or an answer, in the network checks' words.
function valueRules(list, body, header) {
  return (list || []).map((r) => {
    const field = r.header != null ? { field: header, name: String(r.header) } : { field: body, ...(r.at != null ? { path: r.at } : {}) };
    if (has(r, 'present')) return { ...field, op: r.present === false ? 'notExists' : 'exists' };
    // There, whatever it holds: null too.
    if (has(r, 'has')) return { field: body, path: childPath(r.at, String(r.has)), op: 'isThere' };
    const [k, op] = [['is', 'equals'], ['isNot', 'notEquals'], ['contains', 'contains'], ['notContains', 'notContains'], ['matches', 'regex'], ['moreThan', 'gt'], ['atLeast', 'gte'], ['lessThan', 'lt'], ['atMost', 'lte'], ['count', 'lengthEquals'], ['type', 'typeIs'], ['oneOf', 'oneOf']].find(([x]) => has(r, x));
    return { ...field, op, value: asText(r[k]) };
  });
}
// A JSON body that holds a value of the run stays an object: the run fills it in field by field, so
// a quote in the value cannot break it. Only where no name holds one (names are never filled in).
const holdsName = (v) => typeof v === 'string' && v.includes('{{');
const valuesHoldName = (v) => (Array.isArray(v) ? v.some(valuesHoldName) : isObject(v) ? Object.values(v).some(valuesHoldName) : holdsName(v));
const namesHoldName = (v) => (Array.isArray(v) ? v.some(namesHoldName) : isObject(v) ? Object.entries(v).some(([k, x]) => holdsName(k) || namesHoldName(x)) : false);
const keptAsObject = (body) => isObject(body) && valuesHoldName(body) && !namesHoldName(body);
// (`"status": true`: the status a call answered, engine apiCallSpec.js rememberFromApi.)
const keptValues = (list) => (list || []).map(r => ({ name: r.name, ...(r.status === true ? { field: 'status' } : r.header != null ? { field: 'responseHeader', headerName: String(r.header) } : { field: 'responseBody', ...(r.at != null ? { path: r.at } : {}) }) }));
// "Only if a remembered value is so" (backend lib/stepBlocks.js valueCondition, engine conditions.js):
// the value by its name, which a run fills in, and what it is compared with. A sum is written with
// spaces around its signs, as the engine reads one. null when what it compares with is no number
// once a setting's value is written in.
function valueCondition(left, said) {
  const name = /\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}/.exec(String(left ?? ''))?.[1];
  const k = VALUE_CONDITIONS.find(x => has(said, x));
  if (!name || !k) return null;
  const rule = compareRule({ [k]: said[k] });
  if (!['numEquals', 'gt', 'gte', 'lt', 'lte'].includes(rule.op)) return { kind: 'if', when: 'value', left: `{{${name}}}`, ...rule };
  const terms = termsOf(said[k]);
  if (!terms) return null;
  const sum = terms.map((t, i) => (i === 0 ? (t.sign === '-' ? `0 - ${t.value}` : t.value) : `${t.sign} ${t.value}`)).join(' ');
  return { kind: 'if', when: 'value', left: `{{${name}}}`, op: rule.op, value: sum };
}

// How the element of a check reads: `button “Save”`, `field “Email”`, `“title”`.
const ROLE_WORDS = { button: 'button', link: 'link', heading: 'heading', checkbox: 'checkbox', radio: 'option', tab: 'tab', menuitem: 'menu item', option: 'option', combobox: 'drop-down', textbox: 'field', searchbox: 'field', img: 'picture', dialog: 'dialog', row: 'row', cell: 'cell', switch: 'switch', alert: 'message', status: 'message', listitem: 'item' };
export function targetWords(l) {
  if (!isObject(l)) return 'the element';
  const words = clip(locatorWords(l), 60);
  if (!words) return l.role ? ROLE_WORDS[l.role] || l.role : clip(locatorCode(l), 60) || 'the element';
  const kind = l.role ? ROLE_WORDS[l.role] || l.role : l.label != null || l.placeholder != null ? 'field' : l.alt != null ? 'picture' : '';
  return `${kind ? `${kind} ` : ''}“${words}”`;
}

// How long a page may take to let something go: Playwright's own 5 s, a Selenium wait's 10.
const ABSENCE_MS = 10000;
const CHECK_MS = 10000;

const lost = (why) => Object.assign(new Error(why), { lost: true });

// ── One test's steps ─────────────────────────────────────────────────────────

// The neutral steps of a test (written out) → { rows, lost: [{ what, where, why, check }] }.
// `asNames`: settings that stay {{NAME}} in the steps, for the environment of the import to give at
// run time (services/codeImportService.js); their values are still written in where the import has to
// know the number now: a comparison of values, a condition by a value.
export function compileSteps(steps, { habits, settings = {}, asNames = null, counter = newCounter() }) {
  const out = [];
  const gone = [];
  // Until the test's first page: a storage step waits for it (runner engine/browserSteps.js openWithKept).
  let opened = false;
  const first = () => (habits.storesFirst && !opened ? { early: true } : {});
  // A plain setting with a value is written into the step: an address becomes the address
  // people see, and an environment's BASE_URL still moves it (lib/variables.js rewriteBaseUrl).
  // A secret, or one nobody has given a value for, stays {{NAME}}.
  const put = (v, whole = false) => {
    if (typeof v === 'string') {
      if (!v.includes('{{')) return v;
      // Spent like what a parameter writes into a step (format.js): a text has a longest length,
      // and so has all that is written of a file.
      let size = v.length;
      return spend(counter, v.replace(NAME_IN, (all, name, at) => {
        if (!has(settings, name) || settings[name] == null || (!whole && asNames && asNames.has(name))) return all;
        const value = String(settings[name]);
        if ((size += value.length) > 1e6) throw new Error('a text in it is too long once its settings are written in');
        // "https://shop.test/" + "/cart": one slash where the two meet.
        return value.endsWith('/') && v[at + all.length] === '/' && /^https?:\/\//.test(value) ? value.slice(0, -1) : value;
      }));
    }
    if (Array.isArray(v)) return v.map(x => put(x, whole));
    if (isObject(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, put(x, whole)]));
    return v;
  };
  const sourceOf = (s) => (s.src == null ? [] : [].concat(s.src).slice(0, 6));
  // What a step keeps of the code: where it was, and how the code finds its element. The
  // locator's key says which locator a run's selectors were taken for.
  // Cypress's contains() finds what can be pressed before the words in it, and only the first.
  const cap = (l) => { const out = habits.capitals ? withCapitals(l) : l; return habits.cypress && isObject(out) && out.text != null && out.exact !== true ? { ...out, prefer: true } : out; };
  const strictFor = (s) => (s.each === true ? false : habits.strict === 'all' ? s.check !== 'notShown' : habits.strict === 'actions' ? s.check == null && !has(s, 'remember') : false);
  const codeOf = (s, written0, extra0 = {}) => {
    const src = sourceOf(s);
    const locator = written0 ? cap(written0) : null, extra = extra0.to ? { ...extra0, to: cap(extra0.to) } : extra0;
    const code = { ...(locator ? { locator, key: fingerprint([locator, extra.to ?? null]), shown: clip(locatorCode(written0), 200), words: locatorWords(written0) || undefined, ...(strictFor(s) ? { strict: true } : {}) } : {}), ...(s.guard === true ? { guard: true } : {}), ...(src.length ? { src } : {}), ...(s.note ? { note: clip(s.note, 300) } : {}), ...(s.within ? { within: s.within } : {}), ...extra };
    for (const k of Object.keys(code)) if (code[k] === undefined) delete code[k];
    // A locator with a run's own value in it is looked up anew every time.
    if (locator && JSON.stringify([locator, extra.to ?? null]).includes('{{')) code.always = true;
    // Its own CSS or XPath, when that says exactly the same: first in the chain a run takes.
    if (locator && !code.always) { const [own] = written(locator); if (own) code.own = own; }
    return Object.keys(code).length ? code : null;
  };
  // A check without a line or an element is one from code all the same: it is given code's time.
  const timeOf = (action_type) => (CHECK_ROW.test(action_type) ? { within: CHECK_MS } : null);
  const row = (s, action_type, { value = null, url = null, locator = null, writes: writes0 = false, typed = false, input_type = null, code: code0 = {} } = {}) => {
    // One of several, picked out by its place or by what it holds, is picked out that way every
    // time, also to be clicked: what a run took of it names the one that stood there then.
    const anew = action_type !== 'remember' ? oneOfSeveral(locator) || oneOfSeveral(code0.to) : oneOfSeveral(locator), writes = writes0 || anew, code = anew ? { ...code0, always: true } : code0;
    const own = writes && locator && !JSON.stringify(locator).includes('{{') ? written(cap(locator)) : [];
    return { action_type, url, value: value == null ? null : typeof value === 'string' ? value : JSON.stringify(value), input_type, typed, warn_only: false, only_if_shown: s.optional === true,
      locator_type: own.length ? (own[0].startsWith('/') || own[0].startsWith('(') ? 'xpath' : 'css') : null, locator_value_1: own[0] ?? null, code: codeOf(s, locator, code) ?? timeOf(action_type) };
  };
  const BODY = { locator_type: 'tag', locator_value_1: 'body' };

  // Where the text an element is found by, or its place among several, is what the check says,
  // it is looked for that way on every run: by selectors that a run took it could pass without.
  const elementCheck = (s, rules) => row(s, 'assert-element-has', { locator: s.on, value: { target: targetWords(s.on), rules }, ...(pickedOut(s.on) ? { writes: true, code: { always: true } } : {}) });
  const textOf = (s) => (s.read === 'held' || (s.read == null && habits.held) ? { of: 'content' } : {});
  // Cypress's be.visible: what is transparent, or inside what is, is hidden (runner codeLocator.js
  // `transparent`). Looked for the code's way every time, so that any of those it finds counts, as
  // in Cypress. Not for a condition: jQuery's :visible and find().length do not ask it. Only for a
  // file of the kit that knew it (habits 3): one of an earlier kit keeps the steps it had.
  const seen = habits.transparent ? { seen: true, always: true } : {};

  function check(s) {
    const c = s.check;
    switch (c) {
      // Each of them: there is one, and none of those it finds is hidden. Looked for every time.
      case 'shown': return s.each === true ? row(s, 'assert-element-visible', { locator: s.on, code: { each: true, always: true, ...seen } }) : row(s, 'assert-element-visible', { locator: s.on, ...(namedByWords(s.on) || pickedOut(s.on) ? { writes: true, code: { always: true, ...seen } } : { code: seen }) });
      // Nothing to learn from: the element is not there. The code's own locator looks for it
      // every time, and where a browser of ours cannot, the same locator as CSS or XPath.
      // It is given the time code gives a page (a recorded check of this kind has 3 s).
      case 'notShown': return row(s, 'assert-element-not-visible', { locator: s.on, writes: true, code: { always: true, within: s.within || ABSENCE_MS, ...seen } });
      // Playwright asks aria too; the others ask what HTML says.
      case 'enabled': case 'disabled': return elementCheck(s, [{ kind: 'state', name: c, ...(habits.native ? { native: true } : {}) }]);
      case 'ticked': case 'notTicked': return elementCheck(s, [{ kind: 'state', name: c === 'ticked' ? 'checked' : 'unchecked' }]);
      case 'focused': case 'notFocused': return elementCheck(s, [{ kind: 'state', name: c }]);
      // "exactSpaces": letter for letter, spaces and line breaks as they are (elementFacts.js `exact`).
      case 'text': { const rule = compareRule(s); return elementCheck(s, [{ kind: 'text', ...rule, ...textOf(s), ...(s.exactSpaces === true && ['equals', 'notEquals', 'contains', 'notContains'].includes(rule?.op) ? { exact: true } : {}) }]); }
      case 'value': return elementCheck(s, [{ kind: 'value', ...compareRule(s), of: 'raw' }]);
      case 'class': return elementCheck(s, [{ kind: 'class', name: s.name.trim(), present: s.present !== false }]);
      case 'style': return elementCheck(s, [{ kind: 'style', name: s.name, value: String(s.is ?? s.isNot), ...(has(s, 'isNot') ? { op: 'notEquals' } : {}) }]);
      case 'property': return elementCheck(s, [{ kind: 'property', name: s.name, ...stored(s) }]);
      case 'size': return elementCheck(s, [{ kind: 'size', name: s.name, ...compareRule(s) }]);
      case 'inView': case 'notInView': return elementCheck(s, [{ kind: 'state', name: c }]);
      case 'cookie': return row(s, 'assert-browser', { value: { what: 'cookie', name: s.name, ...stored(s) } });
      case 'storage': return row(s, 'assert-browser', { value: { what: s.session === true ? 'sessionStorage' : 'localStorage', name: s.name, ...stored(s) } });
      case 'tabs': { const r = countRule(s); return row(s, 'assert-browser', { value: { what: 'tabs', op: r.op === 'equals' ? 'numEquals' : r.op, value: String(r.value) } }); }
      case 'noErrors': return row(s, 'assert-page-health', { value: { rules: [{ kind: 'errors' }] } });
      case 'anyOf': return row(s, 'assert-any', { value: { checks: s.checks.map((one) => { const r = check(one); return { action_type: r.action_type, ...(r.value != null ? { value: r.value } : {}), ...(r.url ? { url: r.url } : {}), ...(r.locator_value_1 && !r.code?.locator ? { locator_type: r.locator_type, locator_value_1: r.locator_value_1 } : {}), ...(r.code ? { code: { ...r.code, ...(r.code.locator ? { always: true } : {}) } } : {}) }; }) } });
      case 'attribute': return attribute(s);
      case 'count': return { ...row(s, 'assert-element-has', { value: { target: countTarget(s.on), rules: [{ kind: 'count', ...(toCss(s.on) ? { selector: toCss(s.on) } : {}), code: cap(s.on), ...countRule(s) }] } }), ...BODY };
      case 'address': case 'title': {
        // The path alone: arriving on it, or a pattern that stops where the path ends.
        const part = s.part && (s.part !== 'path' || !(has(s, 'is') || has(s, 'contains'))) ? { part: s.part } : {};
        if (s.part === 'path' && has(s, 'is')) return row(s, 'wait-for-url', { value: String(s.is), code: { exactPath: true } });
        if (s.part === 'path' && !part.part) return row(s, 'assert-page', { value: { what: 'address', op: 'matches', value: `^[a-z]+://[^/?#]*[^?#]*${patternOf(String(s.contains))}` } });
        if (has(s, 'notMatches')) return row(s, 'assert-page', { value: { what: c, ...part, op: 'notMatches', value: s.notMatches } });
        const rule = compareRule(s);
        if (part.part || rule.op === 'notEmpty') return row(s, 'assert-page', { value: { what: c, ...part, ...rule } });
        if (rule.op === 'empty') return row(s, 'assert-page', { value: { what: c, op: 'matches', value: '^$' } });
        return row(s, 'assert-page', { value: { what: c, ...rule } });
      }
      case 'textOnPage': return row(s, 'assert-text-visible', { value: s.text, code: habits.capitals ? { matchCase: true } : {} });
      case 'textNotOnPage': return row(s, 'assert-text-not-visible', { value: s.text, code: { within: s.within || ABSENCE_MS, ...(habits.capitals ? { matchCase: true } : {}) } });
      case 'list': return list(s);
      // What the code leaves out of a scan, how much of a picture it lets differ, a picture from top to
      // bottom: in the value only when the file says it, so a file without them compiles as before.
      case 'accessible': return row(s, 'assert-accessible', { locator: s.on || null, value: { standard: s.standard || 'wcag21aa', failOn: s.failOn || 'serious', ...(s.on ? { target: targetWords(s.on) } : {}), ...(s.ignore ? { ignore: s.ignore.map(x => x.trim()) } : {}), ...(s.bestPractice === true ? { bestPractice: true } : {}), ...((typeof s.frames === 'boolean' ? s.frames : habits.scansFrames) ? { frames: true } : {}) } });
      case 'looksSame': return row(s, 'assert-looks-same', { locator: s.on || null, value: { target: s.on ? targetWords(s.on) : '', ignore: s.ignore || [], strictness: 'normal', ...(s.whole === true ? { whole: true } : {}), ...(s.mayDiffer ? { mayDiffer: { share: s.mayDiffer.share } } : {}) } });
      case 'request': return row(s, 'assert-network-request', { value: {
        // cy.wait("@x") and waitForResponse are over when there is an answer.
        urlPattern: s.address, glob: 'code', ...(habits.held ? { answered: true } : {}), ...(s.method ? { method: String(s.method).toUpperCase() } : {}),
        checks: [...statusRule(s), ...valueRules(s.answer, 'responseBody', 'responseHeader'), ...valueRules(s.sent, 'requestBody', 'requestHeader')],
        ...(s.times ? { expectedCalls: { op: 'equals', value: s.times } } : askedSinceStart(s)), ...(s.remember ? { remember: keptValues(s.remember) } : {}),
      } });
      case 'noRequest': return row(s, 'assert-network-not-called', { value: { urlPattern: s.address, glob: 'code', ...(s.method ? { method: String(s.method).toUpperCase() } : {}) } });
      // "Compare values" of values the run remembered, as numbers: each value it adds is one of its own.
      case 'remembered': {
        const k = Object.keys(REMEMBERED_OPS).find(x => has(s, x)), terms = k ? termsOf(s[k]) : null;
        // A setting's value written in is a number, or the check cannot be made.
        if (!terms) throw lost('what it compares with is not a number once its settings are written in');
        return row(s, 'assert-compare', { value: { left: compared({ value: String(s.value).trim() }), op: REMEMBERED_OPS[k], right: terms.map(t => ({ ...compared(t), sign: t.sign })), as: 'number', timeoutMs: 0 } });
      }
      case 'download': return row(s, 'download', { value: { rules: [
        ...(s.name ? [{ kind: 'name', op: has(s.name, 'is') ? 'equals' : has(s.name, 'contains') ? 'contains' : 'matches', value: String(s.name.is ?? s.name.contains ?? s.name.matches), matchCase: true }] : []),
        ...(s.notEmpty ? [{ kind: 'size', op: 'notEmpty' }] : []), ...(s.contains ? [{ kind: 'text', op: 'contains', value: s.contains, matchCase: true }] : []),
      ] } });
      default: throw lost('this version does not know the check');
    }
  }
  // cy.wait("@x") takes the next such request since the test began, whenever it was made: the
  // second wait for the same one needs two of them. With "nth": "next" the check reads that
  // one (its `occurrence`, which the engine has always read), and a second check of one answer
  // reads it too; without, it reads as before. (format.js requestWaits counts the same way.)
  const asked = new Map(), took = new Map();
  const askedSinceStart = (s) => {
    if (!habits.cypress) return {};
    const key = `${String(s.method || '').toUpperCase()} ${s.address}`;
    // Two checks of one answer wait for one request.
    if (s.same !== true || !asked.has(key)) asked.set(key, (asked.get(key) || 0) + 1);
    const n = asked.get(key), which = s.nth === 'next' || (s.same === true && took.get(key) === n) ? n : null;
    took.set(key, which);
    return { since: 'start', expectedCalls: { op: 'gte', value: n }, ...(which ? { occurrence: which } : {}) };
  };
  const countTarget = (l) => { const words = locatorWords(l); return words ? `“${clip(words, 60)}”` : clip(locatorCode(l), 60) || 'elements'; };
  function attribute(s) {
    const name = s.name.trim();
    // What Selenium calls an attribute is what the element holds now: a field's value, a
    // box's tick, an address in full.
    if (habits.selenium) {
      if (name === 'value') return elementCheck(s, [{ kind: 'value', ...(has(s, 'present') ? { op: s.present === false ? 'empty' : 'notEmpty' } : compareRule(s)), of: 'raw' }]);
      if (BOOLEAN_ATTRIBUTES.has(name.toLowerCase()) && has(s, 'is')) return elementCheck(s, [{ kind: 'attribute', name: name.toLowerCase(), op: String(s.is) === 'true' ? 'exists' : 'notExists' }]);
    }
    if (name === 'innerText' || name === 'textContent') return elementCheck(s, [{ kind: 'text', ...(has(s, 'present') ? { op: s.present === false ? 'empty' : 'notEmpty' } : compareRule(s)), ...(name === 'textContent' ? { of: 'content' } : {}) }]);
    if (has(s, 'present')) return elementCheck(s, [{ kind: 'attribute', name, op: s.present === false ? 'notExists' : 'exists' }]);
    const k = ['is', 'isNot', 'contains', 'notContains', 'matches'].find(x => has(s, x));
    return elementCheck(s, [{ kind: 'attribute', name, op: { is: 'equals', isNot: 'notEquals', contains: 'contains', notContains: 'notContains', matches: 'matches' }[k], value: String(s[k]), ...(habits.selenium && /^(href|src|action)$/.test(name) ? { of: 'resolved' } : {}) }]);
  }
  function list(s) {
    const attr = /^attribute:(.+)$/.exec(String(s.read || ''));
    const rules = [];
    if (s.sorted) rules.push({ kind: 'sorted', by: s.by === 'characters' ? 'code' : s.by || 'text', direction: s.sorted === 'descending' ? 'desc' : 'asc' });
    if (s.same) rules.push({ kind: 'same' });
    if (s.unique) rules.push({ kind: 'unique' });
    if (s.exactly) rules.push({ kind: 'exact', values: s.exactly.map(String) });
    for (const k of ['every', 'some', 'none']) if (s[k]) rules.push({ kind: k, ...compareRule(s[k]) });
    if (s.count) rules.push({ kind: 'count', ...countRule(s.count) });
    const read = attr ? { attribute: attr[1], ...(habits.selenium && /^(href|src)$/.test(attr[1]) ? { resolved: true } : {}) } : s.read === 'held' || (habits.held && s.read !== 'shown') ? { content: true } : null;
    const css = toCss(s.items);
    return { ...row(s, 'assert-list', { value: { target: countTarget(s.items), items: { ...(css ? { selector: css } : {}), code: cap(s.items) }, ...(s.of ? { part: { selector: s.of } } : {}), ...(read ? { read } : {}), rules } }), ...BODY };
  }
  function call(s) {
    const c = s.call, method = String(c.method || 'GET').toUpperCase();
    if (method === 'OPTIONS') throw lost('an API step cannot send OPTIONS');
    const rules = [...statusRule(s), ...valueRules(s.answer, 'responseBody', 'responseHeader')];
    // What fails a call by itself, which is no check of the test (`asRun`): Cypress fails on an answer
    // of 400 or more unless the code says failOnStatusCode: false ("status": "any"), also beside what
    // the test asks of the answer (habits 4: a file checked before kept it only with no rule at all).
    // From other code an error answer is said, and fails nothing. A call that keeps its status for
    // the steps after it ("ifValue") and asks nothing: no status fails or warns, the code decides.
    const fails = { field: 'status', op: 'lt', value: '400', asRun: true }, anyStatus = { field: 'status', op: 'lt', value: '600', asRun: true };
    const cypressFails = habits.cypress && s.status == null, keepsStatus = (s.remember || []).some(r => r.status === true);
    const checks = rules.length ? (cypressFails && habits.requestFails ? [fails, ...rules] : rules)
      : cypressFails ? [fails] : keepsStatus ? [anyStatus] : [{ field: 'status', op: 'lt', value: '400', warnOnly: true }];
    // Form fields stay an object, and the step says that they go out as a form (engine apiCallSpec.js).
    const form = sentAsForm(c);
    return row(s, 'api-call', { value: {
      method, url: c.url, headers: Object.fromEntries(Object.entries(c.headers || {}).map(([k, v]) => [k, String(v)])), body: c.body == null ? null : typeof c.body === 'string' || form || keptAsObject(c.body) ? c.body : JSON.stringify(c.body),
      ...(form ? { bodyAs: 'form' } : {}),
      as: c.signedIn === true ? 'browser' : 'plain',
      checks,
      ...(s.remember ? { remember: keptValues(s.remember) } : {}),
    } });
  }
  const force = (s, r, answer) => row(s, 'force-response', { value: { urlPattern: r.address, glob: 'code', method: r.method ? String(r.method).toUpperCase() : '', answer, ...(answer === 'respond' ? { status: r.status ?? 200, body: r.body == null ? '' : asText(r.body), ...(r.contentType ? { contentType: r.contentType } : {}), ...(isObject(r.headers) ? { headers: Object.fromEntries(Object.entries(r.headers).map(([k, v]) => [k, String(v)])) } : {}), ...(r.delayMs ? { delayMs: r.delayMs } : {}) } : {}), ...(answer !== 'off' && r.times ? { times: r.times } : {}) } });

  // How code does it: forced, at a place, with a key held, to each of them. Cypress ticks every
  // box its selector finds; by force a step is done the code's way on every run.
  const how = (s, more = {}) => {
    const all = s.all === true || (habits.cypress && (has(s, 'tick') || has(s, 'untick')) && !deep(s.tick || s.untick, ['nth', 'text']));
    // `script`: the click a script of the code makes, the element's own click() (engine actionHandlers.js handleClick).
    const h = { ...(s.force === true ? { force: true } : {}), ...(s.script === true ? { script: true } : {}), ...(all ? { all: true } : {}), ...(s.at != null ? { at: s.at } : {}), ...(s.holding ? { keys: s.holding } : {}), ...more };
    return Object.keys(h).length ? { how: h, ...(all ? { always: true, strict: undefined } : {}) } : {};
  };
  const stored = (s) => (has(s, 'present') ? { op: s.present === false ? 'notExists' : 'exists' } : { ...compareRule(s), ...(has(s, 'is') || has(s, 'isNot') ? { matchCase: true } : {}) });
  const statusRule = (s) => [...(s.status == null || s.status === 'any' ? [] : [Array.isArray(s.status) ? { field: 'status', op: 'oneOf', value: s.status.join(', ') } : { field: 'status', op: 'equals', value: String(s.status) }]), ...(s.tookLessThan ? [{ field: 'duration', op: 'lt', value: String(s.tookLessThan) }] : [])];

  function one(s) {
    if (s.check != null) return check(s);
    if (has(s, 'open')) {
      const url = s.open.trim();
      // A setting's value may be anything: only a page is ever opened.
      if (!/^https?:\/\//i.test(url) && url !== 'about:blank' && !url.startsWith('{{')) throw lost(`“${clip(url, 80)}” is not an address that starts with http:// or https://`);
      opened = true;
      // Cypress says yes to an alert or a confirm nobody expects; everybody else says no. Its visit
      // fails on a page that answers 400 or more, this step alone (engine handleNavigate).
      // A visit the code allows any answer for says so on the step: "This page may be an error page", so
      // the test's box "shows an error page" never fails the visit the code opens on purpose.
      return row(s, 'navigate', { url, value: 'fresh', ...(habits.meantErrorPage && s.status === 'any' ? { input_type: MAY_BE_ERROR_PAGE } : {}),
        code: habits.cypress ? { dialogs: 'accept', ...(habits.visit && s.status !== 'any' ? { status: 'ok' } : {}) } : {} });
    }
    for (const k of ['reload', 'back', 'forward']) if (has(s, k)) return row(s, 'history', { value: k });
    for (const [k, type] of [['click', 'click'], ['doubleClick', 'dblclick'], ['rightClick', 'rightclick'], ['hover', 'hover']]) if (has(s, k)) return row(s, type, { locator: s[k], code: how(s) });
    if (has(s, 'call')) return call(s);
    if (has(s, 'database')) return row(s, 'db-query', { value: { connection: s.database.connection, query: s.database.query, write: s.database.write === true,
      checks: [...(s.rows ? [{ kind: 'rows', ...countRule(s.rows) }] : []), ...(s.cells || []).map(c => ({ kind: 'cell', column: c.column, row: 1, ...compareRule(c) }))],
      ...(s.remember ? { remember: s.remember.map(r => ({ name: r.name, column: r.column, row: 1 })) } : {}) } });
    if (has(s, 'type')) {
      const typed = s.keys ?? habits.keys;
      // Typed over what the field holds: only by keys. A text set in one go replaces the old one in
      // one go already, so the field is never empty there either.
      const keys = { ...(s.existing === 'typedOver' ? { existing: 'typedOver' } : {}), ...(habits.dateKeys && dateKeysOf(s.type) ? { dateKeys: true } : {}) };
      const over = Object.keys(keys).length && typed && s.force !== true ? how(s, keys) : {};
      return row(s, 'fill', { locator: s.into, value: String(s.type), typed, code: s.force === true ? how(s) : { ...(habits.cypress ? { uncovered: true } : {}), ...over } });
    }
    if (has(s, 'choose')) return row(s, 'select', { locator: s.from, value: Array.isArray(s.choose) ? s.choose.map(String).join(', ') : String(s.choose), input_type: 'select', code: how(s, Array.isArray(s.choose) ? { options: s.choose.map(String) } : {}) });
    if (has(s, 'tick') || has(s, 'untick')) return row(s, 'check', { locator: s.tick || s.untick, value: has(s, 'tick') ? 'true' : 'false', code: how(s) });
    if (has(s, 'press')) return row(s, 'press', { locator: s.on || null, value: s.press });
    if (has(s, 'upload')) return row(s, 'upload', { locator: s.into, value: { files: s.upload.map(f => ({ name: String(isObject(f) ? f.name : f).split(/[\\/]/).pop().slice(0, 200), type: '', size: null, ...(isObject(f) ? (isText(f.text) ? { text: f.text } : { base64: f.base64 }) : {}) })), ...(s.dropped === true ? { dropped: true } : {}) } });
    if (has(s, 'drag') && s.by) return row(s, 'drag-offset', { locator: s.drag, value: { deltaX: s.by.x, deltaY: s.by.y } });
    for (const k of ['focus', 'blur', 'submit', 'scrollTo']) if (has(s, k)) return row(s, 'element', { locator: s[k], value: { do: k } });
    if (has(s, 'setValue')) return row(s, 'element', { locator: s.on, value: { do: 'setValue', value: String(s.setValue) } });
    if (has(s, 'setCookie')) return row(s, 'browser', { value: { do: 'setCookie', ...s.setCookie, value: String(s.setCookie.value ?? '') } });
    if (has(s, 'deleteCookies')) return row(s, 'browser', { value: { do: 'deleteCookies', ...(s.deleteCookies === true ? {} : { name: s.deleteCookies }) } });
    if (has(s, 'setStorage')) return row(s, 'browser', { value: { do: 'setStorage', key: s.setStorage.key, value: String(s.setStorage.value ?? ''), ...(s.session === true ? { session: true } : {}), ...first() } });
    if (has(s, 'clearStorage')) return row(s, 'browser', { value: { do: 'clearStorage', ...(s.clearStorage === true ? {} : { key: s.clearStorage }), ...(s.session === true ? { session: true } : {}), ...first() } });
    if (has(s, 'windowSize')) return row(s, 'browser', { value: { do: 'windowSize', ...s.windowSize } });
    // "dateOnly": only the page's date stands still, its timers go on (engine browserSteps.js). Without
    // the word the value of today, so that no stored fingerprint moves.
    if (has(s, 'clock')) return row(s, 'browser', { value: { do: 'clock', ...(s.clock === true ? {} : { at: s.clock }), ...(s.dateOnly === true ? { only: 'date' } : {}) } });
    if (has(s, 'clockForward')) return row(s, 'browser', { value: { do: 'clockForward', ms: s.clockForward } });
    if (has(s, 'location')) return row(s, 'browser', { value: { do: 'location', ...s.location } });
    if (has(s, 'newTab')) { if (s.newTab !== true) opened = true; return row(s, 'browser', { value: { do: 'newTab', ...(s.newTab === true ? {} : { url: s.newTab.trim() }) } }); }
    // Where on "to" the mouse lets go (`at`, as for a click) and how often it moves on the way.
    if (has(s, 'drag')) return row(s, 'drag', { locator: s.drag, value: null, code: { to: s.to, ...how(s, has(s, 'moves') ? { moves: s.moves } : {}) } });
    // By a distance from where the page stands: what "Add step → Scroll" writes (engine handleScroll, scrollByOf).
    if (has(s, 'scroll') && isObject(s.scroll) && has(s.scroll, 'by')) return row(s, 'scroll', { value: { direction: s.scroll.by < 0 ? 'up' : 'down', amount: Math.abs(s.scroll.by), by: true } });
    if (has(s, 'scroll')) {
      const y = s.scroll === 'bottom' ? 10000000 : s.scroll === 'top' ? 0 : Number(s.scroll.y) || 0, x = isObject(s.scroll) ? Number(s.scroll.x) || 0 : 0;
      return row(s, 'scroll', { locator: s.in || null, value: s.in ? { left: x, top: y } : { x, y } });
    }
    if (has(s, 'waitForAddress')) return row(s, 'wait-for-url', { value: s.waitForAddress.trim() });
    if (has(s, 'dialog')) return row(s, 'dialog', { value: { type: s.kind || 'any', accepted: s.dialog === 'accept', ...(has(s, 'enter') ? { promptText: s.enter } : {}), ...(has(s, 'says') ? { says: s.says } : has(s, 'saysExactly') ? { says: s.saysExactly, saysAll: true } : {}) } });
    if (has(s, 'switchTab')) return row(s, 'switch-tab', { value: { tab_ordinal: s.switchTab } });
    if (has(s, 'closeTab')) return row(s, 'close-tab', { value: { tab_ordinal: s.closeTab, if_open: true } });
    if (has(s, 'pause')) return row(s, 'wait', { value: String(Math.round(s.pause)) });
    if (has(s, 'goOffline')) return row(s, 'set-offline', { value: 'on' });
    if (has(s, 'goOnline')) return row(s, 'set-offline', { value: 'off' });
    if (has(s, 'answer')) return force(s, s.answer, 'respond');
    if (has(s, 'failRequests')) return force(s, s.failRequests, 'fail');
    if (has(s, 'stopAnswering')) return force(s, s.stopAnswering, 'off');
    if (has(s, 'remember') && s.count) return row(s, 'remember', { locator: s.count, value: { name: s.remember, from: 'count', target: countTarget(s.count) }, code: { always: true } });
    if (has(s, 'remember') && /^(?:style|property):/.test(String(s.read ?? ''))) { const [kind, name] = [s.read.slice(0, s.read.indexOf(':')), s.read.slice(s.read.indexOf(':') + 1)]; return row(s, 'remember', { locator: s.on, value: { name: s.remember, from: kind, [kind]: name, target: targetWords(s.on), ...(s.part ? { pattern: s.part } : {}) } }); }
    if (has(s, 'remember')) {
      const attr = /^attribute:(.+)$/.exec(String(s.read || ''));
      const from = attr ? (habits.selenium && attr[1] === 'value' ? 'raw' : 'attribute') : s.read === 'value' ? 'raw' : s.read === 'held' || (habits.held && s.read !== 'shown') ? 'content' : 'text';
      return row(s, 'remember', { locator: s.on, value: { name: s.remember, from, ...(from === 'attribute' ? { attribute: attr[1], ...(habits.selenium && /^(href|src|action)$/.test(attr[1]) ? { of: 'resolved' } : {}) } : {}), ...(s.part ? { pattern: s.part } : {}), target: targetWords(s.on) } });
    }
    throw lost('this version does not know what to do with it');
  }

  const wordsOf = (s) => (s.check != null ? `check ${s.check}` : Object.keys(s).find(k => !['src', 'note', 'pieces', 'steps', 'within', 'optional'].includes(k)) || 'a step');
  const aboutOf = (s) => { const l = s.on || s.items || s.click || s.into || s.from || s.ifShown || s.whileShown || s.tick || s.untick; return isObject(l) ? ` ${clip(locatorCode(l), 80)}` : s.text ? ` ${clip(s.text, 60)}` : s.address ? ` ${clip(s.address, 80)}` : ''; };
  const drop = (s, why) => gone.push({ what: `${wordsOf(s)}${aboutOf(s)}`, src: sourceOf(s), why, check: isCheck(s) });
  const walk = (list, depth) => {
    for (const raw of list) {
      const { steps: inside, pieces, ...own } = raw;
      const s = put(own, has(own, 'ifValue') || own.check === 'remembered');
      if (Array.isArray(inside)) {
        if (depth >= 3) { for (const x of flat(inside)) drop(x, 'it is inside more than three conditions'); continue; }
        // The value keeps its name ({{MADE_STATUS}}): the run fills it in, no setting is written into it.
        const byValue = has(s, 'ifValue') ? valueCondition(own.ifValue, s) : null;
        if (has(s, 'ifValue') && !byValue) { for (const x of flat(inside)) drop(x, 'what its condition compares with is not a number once its settings are written in'); continue; }
        const spec = byValue || (has(s, 'ifShown') ? { kind: 'if', when: 'shown' } : has(s, 'ifNotShown') ? { kind: 'if', when: 'notShown' } : has(s, 'ifText') ? { kind: 'if', when: 'text', text: s.ifText } : { kind: 'while', when: 'shown', max: s.max || 10 });
        const at = out.length;
        out.push({ ...row(s, 'block-start', { locator: s.ifShown || s.ifNotShown || s.whileShown || null, value: spec }), pieces });
        walk(inside, depth + 1);
        if (out.length === at + 1) { out.pop(); continue; }
        out.push({ ...row({}, 'block-end'), pieces });
        continue;
      }
      // Lets the page's errors pass for the whole test (failWhenOf): no step of its own.
      if (has(s, 'pageErrors')) continue;
      try { out.push({ ...one(s), pieces }); }
      catch (err) { if (!err.lost) throw err; drop(s, err.message); }
    }
  };
  walk(steps, 0);
  return { rows: anchored(out), lost: gone };
}

/**
 * What the page does by itself that the code's framework fails a test for, as the TEST's setting
 * "Fail a step when the page…" (sessions.fail_when, backend lib/failWhen.js; APP-SIDE.md feature 9),
 * which the person sees and can untick under More settings. Nothing goes on the steps: the setting
 * of the test being run counts for every step of the run, so a recorded test that runs these steps
 * (or whose steps these run) is judged by its own setting.
 *   question     a dialog no step answers (WebDriver's "unexpected alert open")
 *   scriptError  an error the page throws and nothing catches (Cypress); not for a test that lets
 *                them pass ({ "pageErrors": "ignore" }, wherever it stands: Cypress takes the handler
 *                before the test's first command runs)
 * (Cypress's visit that fails on an error page keeps its own rule on the visit, `code.status`.)
 * → { question?: true, scriptError?: true } or null. A file of an earlier kit says none of it.
 */
export function failWhenOf(habits, steps) {
  const out = {};
  if (habits.strayDialogs) out.question = true;
  if (habits.pageErrors && !flat(steps || []).some(s => s.pageErrors === 'ignore')) out.scriptError = true;
  return Object.keys(out).length ? out : null;
}
const flat = (list) => list.flatMap(s => (Array.isArray(s.steps) ? flat(s.steps) : [s]));

// The steps numbered, and each network check told which step before it can have caused the
// request it is about (the rule every edit of a test follows: services/networkAnchors.js).
function anchored(rows) {
  const out = rows.map((r, i) => ({ ...r, sequence: i + 1 }));
  for (const { id, value } of rewriteNetworkAnchors(out.map(r => ({ id: r.sequence, sequence: r.sequence, action_type: r.action_type, value: r.value })))) out[id - 1].value = value;
  return out;
}

// ── The names a list of steps needs ──────────────────────────────────────────
const rememberedBy = (r) => {
  if (!['remember', 'assert-network-request', 'api-call', 'db-query'].includes(r.action_type)) return [];
  try { const v = JSON.parse(r.value); return r.action_type === 'remember' ? [v.name] : (v.remember || []).map(x => x.name); } catch { return []; }
};
/**
 * { needs: names that must have a value before the first step, keeps: names the steps give a value to }.
 * A value a run makes up is not needed ({{UNIQUE_TEXT}}, {{RANDOM_NUMBER_1_TO_28}}), unless `settings`
 * (the names the file has as settings) has one with its limits in it of that name: that one is the
 * person's to give. (A setting may not take one of the older names.)
 */
export function namesOf(rows, { settings = [] } = {}) {
  const needs = new Set(), keeps = new Set(), declared = new Set(settings);
  const madeUp = (n) => runMakesUp(n) && !(declared.has(n) && madeUpName(n));
  for (const r of rows) {
    const text = JSON.stringify([r.url, r.action_type === 'remember' ? null : r.value, r.code?.locator ?? null, r.code?.to ?? null]);
    for (const m of text.matchAll(NAME_IN)) if (!keeps.has(m[1]) && !madeUp(m[1]) && m[1] !== 'REPEAT_NUMBER') needs.add(m[1]);
    for (const n of rememberedBy(r)) keeps.add(n);
  }
  return { needs: [...needs].sort(), keeps: [...keeps].sort() };
}

// ── Shared steps ─────────────────────────────────────────────────────────────
// A piece of the code that several tests start from ("sign in") becomes one test of its own
// whose steps they run, so it is changed in one place. Only one that could stand alone: its
// first step opens an address, it is not inside a condition, and it needs no value that a
// step before it kept.
const MIN_SHARED = 3;          // steps; a shorter piece is no trouble to have several times
const MAX_SHARED = 200;
// Every call of a piece in a list of rows, at every level: { piece, from, to } (row numbers).
function callsOf(rows) {
  const calls = [];
  let depth = 0;
  const open = new Map();     // call number → its entry, while its rows go on
  rows.forEach((r, i) => {
    const mine = new Set((r.pieces || []).map(p => p.call));
    for (const n of [...open.keys()]) if (!mine.has(n)) open.delete(n);
    // Inside a condition a piece is part of that condition.
    if (depth === 0) for (const p of r.pieces || []) if (!open.has(p.call)) { const c = { piece: p, from: i, to: i }; open.set(p.call, c); calls.push(c); }
    for (const c of open.values()) c.to = i;
    if (r.action_type === 'block-start') depth++;
    if (r.action_type === 'block-end') depth--;
  });
  // The address may be opened just before the piece ("open the site, then sign in"), by the
  // test itself or by a piece that does nothing else.
  for (const c of calls) {
    const before = rows[c.from - 1];
    if (rows[c.from].action_type !== 'navigate' && before?.action_type === 'navigate') {
      const alone = !before.pieces || before.pieces.every(p => (rows[c.from].pieces || []).some(q => q.call === p.call) || calls.find(x => x.piece.call === p.call)?.from === c.from - 1);
      if (alone) c.from -= 1;
    }
  }
  return calls.filter(c => rows[c.from].action_type === 'navigate' && c.to - c.from + 1 >= MIN_SHARED);
}
// Do these rows (what stands before a piece) keep a value for the test's first page, which the piece
// would open? What a test keeps so goes into a page that test opens itself, and into none that a
// shared test opens (engine browserSteps.js openWithKept): shared, the page would load without it.
const valueOf = (r) => { try { return JSON.parse(r.value || 'null') || {}; } catch { return {}; } };
const opensPage = (r) => r.action_type === 'navigate' || (r.action_type === 'browser' && valueOf(r).do === 'newTab' && valueOf(r).url != null);
const storesBeforeItsPage = (rows) => !rows.some(opensPage) && rows.some(r => r.action_type === 'browser' && typeof r.value === 'string' && r.value.includes('"early"') && valueOf(r).early === true);
const bare = ({ pieces, ...r }) => r;
const body = (rows) => fingerprint(rows.map(r => { const { sequence, pieces, ...x } = r; return x.action_type.startsWith('assert-network') ? { ...x, value: x.value.replace(/,?"anchorStep":(?:\d+|null)/, '') } : x; }));

// What the shared test is called: the piece's own title, with what it was given when there
// are several of the same piece ("Sign in (standard_user)").
function sharedTitle(piece, all) {
  const base = clip(piece.title || String(piece.id).replace(/([a-z0-9])([A-Z][a-z])/g, (_, a, b) => `${a} ${b.toLowerCase()}`).replace(/[-_.:/]+/g, ' '), 120);
  const title = base.charAt(0).toUpperCase() + base.slice(1);
  // Never what looks like a password, wrong on purpose or not.
  const given = Object.entries(piece.with || {}).filter(([k]) => !SECRET_FIELD.test(k)).map(([, v]) => v).filter(v => (typeof v === 'string' && !v.includes('{{')) || typeof v === 'number').map(v => clip(v, 40)).filter(Boolean);
  return all > 1 && given.length ? `${title} (${given.join(', ')})` : title;
}

/**
 * The whole file → { tests, shared, lost, needs }.
 *   settings   name → the value written into the steps (a secret, or one without a value, is left out)
 *   share      whether pieces several tests start from become tests of their own
 * tests:  [{ key, title, tags, from, retries, failWhen, expectedToFail, rows, checks, lost, needs, uses }]: a row of
 *         type `run-test` carries `shared` (the key of the shared test), to be resolved to an id. A test
 *         the code expects to fail has every step written out, each with the known fault (`marked`).
 * shared: [{ key, title, rows, checks, needs, usedBy }]
 */
//   asNames    settings left as {{NAME}} for an environment to give (compileSteps)
//   rowsAsData a test the code runs once per row becomes one test and its rows (`data`), where that is
//              provably the same (format.js asDataTest)
export function compileFile(doc, { settings = {}, share = true, asNames = null, rowsAsData = false } = {}) {
  const habits = habitsOf(doc.source?.framework, { habits: habitsIn(doc) });
  // (A setting named like a value a run makes up is still the person's to give.)
  const declared = { settings: (doc.settings || []).map(s => s && s.name).filter(n => typeof n === 'string') };
  const counter = newCounter();
  const tests = (rowsAsData ? testsWithData(doc) : testsOf(doc)).map((t) => {
    const { rows, lost: gone } = compileSteps(t.steps, { habits, settings, asNames, counter });
    // (How often a failed run is tried again, and what the page doing wrong by itself fails, are the
    // test's, not its steps': in no fingerprint.)
    return { key: t.key, title: t.title, tags: t.tags.map(x => x.replace(/^@/, '')).filter(Boolean), from: t.from, retries: t.retries, failWhen: failWhenOf(habits, t.steps), expectedToFail: t.expectedToFail, rows, lost: gone, checks: countChecks(t.steps) - gone.filter(g => g.check).length, conditional: countConditional(t.steps), ...(t.data ? { data: t.data } : {}) };
  });
  // A test the code expects to fail runs none of the steps other tests share: its own carry the known
  // fault (below), and a shared test stays what the others run. Which steps are shared is decided over all
  // tests, as before, so a mark on one test changes nothing of another.
  const ownSteps = (t) => !!t.expectedToFail;
  const shared = new Map();
  if (share) {
    const seen = new Map();
    for (const t of tests) for (const c of callsOf(t.rows)) {
      const rows = t.rows.slice(c.from, c.to + 1);
      const { needs } = namesOf(rows, declared);
      const before = new Set(namesOf(t.rows.slice(0, c.from)).keeps);
      if (needs.some(n => before.has(n))) continue;
      if (habits.opensItsOwn && storesBeforeItsPage(t.rows.slice(0, c.from))) continue;
      const id = body(rows);
      if (!seen.has(id)) seen.set(id, { id, piece: c.piece, rows, uses: [] });
      seen.get(id).uses.push({ test: t, from: c.from, to: c.to });
    }
    // The steps most tests start with first; what is left of a piece around them stays in
    // the tests. Signing in is then in one place, not once more inside "start a checkout".
    const taken = new Map(tests.map(t => [t, []]));
    const free = (u) => !taken.get(u.test).some(r => u.from <= r.to && r.from <= u.to);
    const count = (k) => new Set(k.uses.filter(free).map(u => u.test.key)).size;
    const kept = [];
    let left = [...seen.values()];
    for (;;) {
      left = left.filter(k => count(k) >= 2);
      if (!left.length || kept.length >= MAX_SHARED) break;
      const best = left.reduce((a, k) => (count(k) > count(a) || (count(k) === count(a) && k.rows.length > a.rows.length) ? k : a));
      const uses = best.uses.filter(free);
      kept.push({ ...best, uses });
      for (const u of uses) taken.get(u.test).push({ from: u.from, to: u.to });
      left = left.filter(k => k !== best);
    }
    const perPiece = new Map();
    for (const k of kept) perPiece.set(k.piece.id, (perPiece.get(k.piece.id) || 0) + 1);
    const titles = new Map();
    // The same piece given the same things is the same shared test when the file is written
    // again, also when its steps have changed since.
    const keys = new Map();
    for (const k of kept) {
      const base = `shared:${k.piece.id}:${fingerprint(k.piece.with || {}).slice(0, 8)}`;
      keys.set(base, (keys.get(base) || 0) + 1);
      k.key = keys.get(base) > 1 ? `${base}:${keys.get(base)}` : base;
    }
    for (const k of kept) {
      const key = k.key;
      let title = sharedTitle(k.piece, perPiece.get(k.piece.id));
      titles.set(title, (titles.get(title) || 0) + 1);
      if (titles.get(title) > 1) title = `${title} (${titles.get(title)})`;
      const rows = anchored(k.rows.map(bare));
      shared.set(key, { key, title, rows, checks: checksIn(rows), needs: namesOf(rows, declared).needs, usedBy: [...new Set(k.uses.filter(u => !ownSteps(u.test)).map(u => u.test.key))] });
    }
    // Each call replaced by one step, from the last to the first so positions stay right.
    for (const t of tests) {
      if (ownSteps(t)) continue;
      const mine = kept.flatMap(k => k.uses.filter(u => u.test === t).map(u => ({ key: k.key, from: u.from, to: u.to }))).sort((a, b) => b.from - a.from);
      for (const m of mine) t.rows.splice(m.from, m.to - m.from + 1, { action_type: 'run-test', url: null, value: null, input_type: null, typed: false, warn_only: false, only_if_shown: false, locator_type: null, locator_value_1: null, code: null, shared: m.key });
    }
  }
  const out = tests.map((t) => {
    const rows = anchored(t.rows.map(bare).map(r => marked(r, t.expectedToFail)));
    const own = namesOf(rows, declared).needs;
    const uses = [...new Set(rows.filter(r => r.shared).map(r => r.shared))];
    return { ...t, rows, uses, needs: own, allNeeds: [...new Set([...own, ...uses.flatMap(u => shared.get(u).needs)])].sort() };
  });
  // (A shared test that only tests the code expects to fail would run is run by nobody.)
  return { tests: out, shared: [...shared.values()].filter(x => x.usedBy.length), needs: [...new Set(out.flatMap(t => t.allNeeds))].sort() };
}

// A step of a test the code expects to fail: it carries the known fault, the code's own reason, in the
// step column a person can take off on the test page (lib/expectedFailure.js). It is not softened: it
// fails as any step, and the run is judged by which steps failed. A guard stays a guard: what follows it
// is not run when it fails, and it is no fault the code expects.
function marked(r, mark) {
  if (!mark || r.code?.guard === true) return r;
  return { ...r, known_fault: { ...mark, fromCode: true } };
}

// Which rows can be false: the checks of a list of rows, as the platform counts them.
const CHECK_ROW = /^(assert-|visual-check$|spacing-check$|download$|wait-for-url$)/;
export function checksIn(rows) {
  return rows.filter((r) => {
    if (CHECK_ROW.test(r.action_type)) return true;
    let v = null;
    try { v = JSON.parse(r.value || 'null'); } catch { return false; }
    if (r.action_type === 'api-call') return (Array.isArray(v?.checks) ? v.checks : []).some(c => c && !c.warnOnly && !c.asRun);
    if (r.action_type === 'db-query') return (Array.isArray(v?.checks) ? v.checks : []).length > 0;
    // A dialog step fails on a dialog of another kind when it names one (engine dialogs.js); "any" asks nothing.
    return r.action_type === 'dialog' && (v?.says != null || v?.saysAll != null || ['alert', 'confirm', 'prompt'].includes(v?.type));
  }).length;
}
// A JSON body that holds a value of the run is kept as an object since 2026-12-05 (keptAsObject); before,
// the same object was written out as text. Hashed as that text, so that no hash stored before moves.
function valueToHash(r) {
  if (r.action_type !== 'api-call' || typeof r.value !== 'string' || !r.value.includes('"body":{')) return r.value ?? null;
  let v = null;
  try { v = JSON.parse(r.value); } catch { return r.value; }
  return isObject(v) && isObject(v.body) && v.bodyAs == null ? JSON.stringify({ ...v, body: JSON.stringify(v.body) }) : r.value;
}
/** What the steps of an imported test ARE, whatever a run has learned about finding their elements since. */
export function stepsFingerprint(rows) {
  return fingerprint(rows.map((r) => {
    // What the file may say since 2026-12-05 about how a step is done, and the visit's habit: left
    // out when a step has none of it, so that no hash stored before moves.
    const h = r.code?.how && typeof r.code.how === 'object' ? r.code.how : null;
    // (`script`, a click by script, since 2026-12-06: the same, only on a step that has it.)
    const how = h && (h.existing != null || h.moves != null || h.dateKeys != null || h.script != null || (r.action_type === 'drag' && h.at != null)) ? { existing: h.existing, moves: h.moves, at: r.action_type === 'drag' ? h.at : undefined, dateKeys: h.dateKeys, script: h.script } : undefined;
    // Cypress's be.visible (`seen`, since 2026-12-05): a step that has no such mark hashes as before; a
    // test whose step takes one is a changed test. (What the page does by itself that fails a step is the
    // test's setting, failWhenOf, in no fingerprint.)
    const code = r.code ? { locator: r.code.locator, to: r.code.to, always: r.code.always, within: r.code.within, guard: r.code.guard, matchCase: r.code.matchCase, each: r.code.each, how, status: r.code.status, seen: r.code.seen } : null;
    // A known fault on the step (the code expects the test to fail, or a person said so on the test page):
    // the same, only on a step that has one. A person who takes it off has changed the test here, and an
    // upload of the same code leaves it as they made it.
    const fault = markOf(r.known_fault);
    const at = [1, 2, 3, 4, 5, 6, 7].map(i => r[`locator_value_${i}`] ?? null);
    // Selectors exactly as a run took them are not an edit; a selector somebody changed is.
    const taught = Array.isArray(r.code?.learned) && stable(at.filter(Boolean)) === stable(r.code.learned);
    // "This page may be an error page" on a "Go to" (lib/failWhen.js): the same, only on a step that says
    // it. A person who ticks or unticks it has changed the test here.
    const meant = mayBeErrorPage(r);
    return { type: r.action_type, url: r.url ?? null, value: r.action_type === 'drag' && taught ? null : valueToHash(r), warn: !!r.warn_only, only: !!r.only_if_shown, typed: !!r.typed, at: taught ? at.map(() => null) : at, code, ...(fault ? { fault: { why: fault.why, mayPass: fault.mayPass === true } } : {}), ...(meant ? { mayBeErrorPage: true } : {}) };
  }));
}
