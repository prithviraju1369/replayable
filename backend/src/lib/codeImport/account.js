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
import { CODE_FILE, CODECEPT_FILE, SKIPPED_FOLDER, STEP_REGISTRATION, RELATIVE_IMPORT, JS_ENDINGS, ROWS_MOST, joinPath, notOwnAssertions, assertionWordsOf, codeceptIncludes, isAssertion, isAction, isWait, isStateWait, isRequestWait, onlyLooks, otherKind, testsInCode, callsOf, statementAt, definitionsOf, headsOf } from './lines.js';
import { readLines, differsFromSaid, differsFromAction, waitsShorter, trimsButExact, assertionsOnLine, readAction, doneBy, placeOf, placeCode, otherPlace, otherChain, between, interceptsOf, requestsOf, otherRequest } from './strength.js';
import { isCheck, verbsOf, SECRET_FIELD, expand, rowsOf, MOST_RETRIES, HABITS, requestWaits, sentOnPurpose } from './format.js';
// The live checker's account, frozen as it was on 2026-12-04: this one asks at least what it asks.
import * as live from './live/account.js';

export { CODE_FILE, SKIPPED_FOLDER, isAssertion, assertionWordsOf, testsInCode } from './lines.js';

// What an account is made with: a file that was checked with an older kit is told so. 4 (2026-12-05):
// the checker of 3 passes a form with a file, form fields that are lists, and retries it did not read.
export const KIT = 4;
const LINES_PER_CHECK = 3;          // assertions of one test that one check may stand for
const LEAST_NOTE = 12;              // characters of a note that explains something

const tidyPath = (p) => String(p || '').replace(/\\/g, '/').replace(/^\.\//, '');
const explained = (step) => typeof step.note === 'string' && step.note.trim().length >= LEAST_NOTE;
export const AUTOMATION = /\bcy\.|playwright|[sS]elenium|[wW]ebdriver|WebElement|\bBy\.\w+\(|\bpage\.\w+\(|\bdriver\.\w+|\bbrowser\.\w+\(|\bexpect\(|\$\$?\(\s*['"`]|Library\s{2,}Browser|testcafe|puppeteer|capybara|[sS]elenide|Cypress\.|\binject\(\)|\bactor\(\s*\{|(?<![\w$.])I\.(?:amOnPage|click|fillField|see|dontSee)\w*\(/;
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
export function automationOf(files, part = '') {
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
export function meansTest(said, found) {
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
export function skippedAlways(lines, t) {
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
export function uncommented(text) {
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
export function triesValue(rest, lines = [], i = 0) {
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
export function triesForAll(path, text, keys = true) {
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
export function triesOfBlocks(path, text) {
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
export function triesOfSetup(path, text) {
  if (!JS_CODE.test(path) || !/retryTimes/.test(text)) return [];
  return uncommented(text).flatMap((l, i) => { const m = l.length <= 2000 && noStrings(l).match(JEST_TRIES); return m ? [{ line: i + 1, n: [Number(m[1])], text: m[0].trim().slice(0, 120) + ')' }] : []; });
}
/** What a test of the code says for itself: { line, n, text } or null. `part`: its lines, from and to (from 1). */
export function triesOfTest(path, text, part, split = null) {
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
export const EXPECTS = /xfail|expectedFailure|\.fail(?:s|ing)?\b|\.throws\s*\(/;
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
export function marksOfTest(path, text, part, { raw = String(text).split(/\r?\n/), lines = null, tests = [], strict = false } = {}) {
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
export function accountFor(doc, files, data = [], runner = []) {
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
export const liveMisread = (d) => LIVE_MISREADS.some(([how, line]) => d?.how === how && line.test(String(d?.text || '')));

export function withLive(a, before) {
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
export function strangeIn(doc, texts) {
  const own = notInCode(doc, wordsOfTexts(texts)), key = (s) => `${s.where}\n${s.text}`, said = new Set(own.map(key));
  return [...own, ...live.notInCode(doc, live.wordsOfTexts(texts)).filter(s => !said.has(key(s)))];
}
/** Where the file holds a password or a token of the code: as this checker reads the code (`files`
 *  of the repository, `part` the folder the file is about, `settings` the texts of its settings
 *  files), and as the one of 2026-12-04 read it. */
export function leaksIn(doc, files, part, settings = []) {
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
export const withoutAddressPaths = (text) => String(text).replace(GIVEN_ADDRESS, (all, name, quote) => (ADDRESS_NAMED.test(name.trim().replace(/\s*(?::|=>|=)$/, '').trim()) ? `${name}${quote}${quote}` : all));

/**
 * What the code holds, and what of it the file does not account for, as this checker reads it
 * alone (accountFor adds what the checker before it asks).
 */
const LOOK = 'a look for something on the page (Cypress fails when it is not there)';
export function accountAlone(doc, files, data = [], runner = []) {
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
export function rowsCounted(above, line, python = false) {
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
export function wordsOfTexts(texts) { const out = new Set(); for (const t of texts) for (const w of words(t)) out.add(w); return out; }
const COMPARED = ['is', 'isNot', 'contains', 'notContains', 'matches', 'equalsNumber', 'text', 'exactly', 'every', 'some', 'none', 'says', 'choose', 'address'];
/** Texts a check compares with and names elements are found by that are nowhere in the code: [{ where, text }]. */
export function notInCode(doc, vocabulary) {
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
export function secretValues(texts) {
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
export function leaksOf(doc, values) {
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
export const accountOf = (a, of, more = {}) => ({
  // The framework's habits a run keeps for this file (format.js HABITS): the platform reads them here.
  of, kit: KIT, habits: HABITS, files: a.files, testFiles: a.testFiles, tests: a.tests, converted: a.converted, leftOut: a.leftOut, assertions: a.assertions, checked: a.checked, leftOutLines: a.leftOutLines,
  missingTests: a.missingTests.length, missingAssertions: a.missingAssertions.length, missingActions: a.missingActions.length, missingOthers: a.missingOthers.length, missingValues: a.missingValues.length, unknownLines: a.unknownLines.length,
  crowded: a.crowded.length, looser: a.differs.filter(d => !d.note).length, explained: a.differs.filter(d => d.note).length, otherTests: a.otherTests, otherFiles: a.otherFiles, unused: a.unused.length,
  // Assertions of the code that could not be tied to a test, so nothing was compared with them.
  untied: a.untied.length, untiedAt: a.untied.filter(u => u.file).slice(0, 50).map(u => `${u.file}:${u.line}`),
  missing: [...a.missingTests.map(m => `${m.file}:${m.line} test “${m.test}”`), ...a.missingAssertions.map(m => `${m.file}:${m.line} ${m.what === 'assertion' ? 'an assertion' : m.what}`), ...a.missingOthers.map(m => `${m.file}:${m.line} ${m.what}`), ...a.missingActions.map(m => `${m.file}:${m.line} an action`), ...a.missingValues.map(m => `${m.file}:${m.line} values that no step holds`), ...a.unknownLines].slice(0, 50),
  differs: a.differs.slice(0, 200).map(d => ({ at: d.at, how: d.how.replace(/“[^”]*”/g, 'a value'), ...(d.note ? { note: d.note.slice(0, 200) } : {}) })), ...more,
});
