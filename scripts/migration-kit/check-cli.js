// ── The checker ──────────────────────────────────────────────────────────────
// node replayable-migration/check.mjs [file.json] [--code folder] [--changed]
// Reads the file and the code beside it, says what is wrong, missing or weaker than the code,
// and writes its count into the file, a page to look at (report.html) and the cited lines of the
// code (lines.json, which the upload page can show beside the steps without sending it). It
// changes nothing else and sends nothing anywhere.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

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
