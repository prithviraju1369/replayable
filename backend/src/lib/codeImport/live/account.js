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
import { CODE_FILE, SKIPPED_FOLDER, isAssertion, isAction, isWait, isStateWait, isRequestWait, onlyLooks, otherKind, testsInCode, callsOf, statementAt, definitionsOf, headsOf } from './lines.js';
import { readLines, differsFromSaid, differsFromAction, readAction, doneBy, placeOf, placeCode, otherPlace, between, interceptsOf, requestsOf, otherRequest } from './strength.js';
import { isCheck, verbsOf, SECRET_FIELD } from '../format.js';

export { CODE_FILE, SKIPPED_FOLDER, isAssertion, testsInCode } from './lines.js';

// What an account is made with: a file that was checked with an older kit is told so.
export const KIT = 2;
const LINES_PER_CHECK = 3;          // assertions of one test that one check may stand for
const LEAST_NOTE = 12;              // characters of a note that explains something

const tidyPath = (p) => String(p || '').replace(/\\/g, '/').replace(/^\.\//, '');
const explained = (step) => typeof step.note === 'string' && step.note.trim().length >= LEAST_NOTE;
export const AUTOMATION = /\bcy\.|playwright|[sS]elenium|[wW]ebdriver|WebElement|\bBy\.\w+\(|\bpage\.\w+\(|\bdriver\.\w+|\bbrowser\.\w+\(|\bexpect\(|\$\$?\(\s*['"`]|Library\s{2,}Browser|testcafe|puppeteer|capybara|[sS]elenide|Cypress\./;
// Languages and styles in which a call cannot be read off the text.
const UNREADABLE_CALLS = (f) => /\.(?:rb|robot|resource)$/i.test(f.path) || /^\s*@(?:Given|When|Then|And|But)\b|^\s*(?:Given|When|Then)\s*\(|^\s*\[(?:Given|When|Then)\b|@(?:given|when|then|step)\s*\(/m.test(f.text);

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
export function accountFor(doc, files, data = []) {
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
export const accountOf = (a, of, more = {}) => ({
  of, kit: KIT, files: a.files, testFiles: a.testFiles, tests: a.tests, converted: a.converted, leftOut: a.leftOut, assertions: a.assertions, checked: a.checked, leftOutLines: a.leftOutLines,
  missingTests: a.missingTests.length, missingAssertions: a.missingAssertions.length, missingActions: a.missingActions.length, missingOthers: a.missingOthers.length, missingValues: a.missingValues.length, unknownLines: a.unknownLines.length,
  crowded: a.crowded.length, looser: a.differs.filter(d => !d.note).length, explained: a.differs.filter(d => d.note).length, otherTests: a.otherTests, otherFiles: a.otherFiles, unused: a.unused.length,
  missing: [...a.missingTests.map(m => `${m.file}:${m.line} test “${m.test}”`), ...a.missingAssertions.map(m => `${m.file}:${m.line} ${m.what === 'assertion' ? 'an assertion' : m.what}`), ...a.missingOthers.map(m => `${m.file}:${m.line} ${m.what}`), ...a.missingActions.map(m => `${m.file}:${m.line} an action`), ...a.missingValues.map(m => `${m.file}:${m.line} values that no step holds`), ...a.unknownLines].slice(0, 50),
  differs: a.differs.slice(0, 200).map(d => ({ at: d.at, how: d.how.replace(/“[^”]*”/g, 'a value'), ...(d.note ? { note: d.note.slice(0, 200) } : {}) })), ...more,
});
