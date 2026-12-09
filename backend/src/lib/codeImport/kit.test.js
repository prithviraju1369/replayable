// What a person gives their agent (frontend/public/migrate, made by
// scripts/build-migration-kit.mjs): up to date, naming everything the format has, and a
// checker that runs on its own in somebody's repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { stale, files, zip, OUT } from '../../../../scripts/build-migration-kit.mjs';
import { problemsOf, testsOf, ACTIONS, CHECKS, GROUPS, COMPARES, LOCATOR_BASES, LOCATOR_REFINEMENTS, ADDRESS_PARTS, HABITS, withoutAccount } from './format.js';
import { fingerprint, compileFile } from './compile.js';
import { generateValues } from '../generatedValues.js';

const here = fs.existsSync(OUT);
const page = (n) => fs.readFileSync(new URL(`../../../../scripts/migration-kit/${n}`, import.meta.url), 'utf8');
// As files() orders them: every page of frameworks/, each held to the limit below.
const FRAMEWORKS = ['api', 'capybara', 'codeceptjs', 'cucumber', 'cypress', 'nightwatch', 'playwright-dotnet', 'playwright', 'protractor', 'puppeteer', 'pytest-playwright', 'robot-browser', 'robot', 'selenide', 'selenium', 'testcafe', 'webdriverio'];
const first = page('REPLAYABLE-MIGRATION.md'), reference = page('REFERENCE.md'), own = Object.fromEntries(FRAMEWORKS.map(n => [n, page(`frameworks/${n}.md`)])), md = [first, reference, ...Object.values(own)].join('\n');
const example = JSON.parse(md.match(/```json\n([\s\S]*?)\n```/)[1]);

test('the kit the dashboard gives is the one its sources make', { skip: !here && 'the dashboard is not checked out here' }, () => assert.deepEqual(stale(), []));

test('the instructions name everything a file may have', () => {
  const missing = [...ACTIONS, ...CHECKS, ...GROUPS, ...COMPARES, ...LOCATOR_BASES, ...LOCATOR_REFINEMENTS, ...ADDRESS_PARTS, 'force', 'at', 'holding', 'all', 'by', 'saysExactly', 'tookLessThan', 'session', 'checks', 'within', 'optional', 'note', 'src', 'rows', 'defaults', 'part', 'viewport', 'about', 'secret', 'notConverted', 'signedIn', 'says', 'enter', 'kind', 'keys', 'times', 'delayMs', 'contentType', 'ignoreCase', 'standard', 'failOn', 'ignore', 'same', 'unique', 'exactly', 'every', 'some', 'none', 'sent', 'cells', 'write', 'held', 'present', 'max', 'index', 'number', 'UNIQUE_EMAIL', 'UNIQUE_TEXT', 'RANDOM_NUMBER', 'TIMESTAMP', 'TODAY', 'TOMORROW', 'YESTERDAY', 'IN_A_WEEK', 'IN_A_MONTH', '_MDY', '_DMY', 'RANDOM_NUMBER_1_TO_28', 'RANDOM_LETTERS', 'TODAY_MINUS_18_YEARS_AND_1_DAY', 'PLUS', 'retries', 'existing', 'typedOver', 'moves', 'status', 'whole', 'mayDiffer', 'share', 'dateOnly', 'script', 'dropped', 'bestPractice', 'guard']
    .filter(w => !new RegExp(`(?<![A-Za-z])${w}(?![A-Za-z])`).test(md));
  assert.deepEqual(missing, []);
});

test('the example in the instructions is a file that can be read and brought over', () => {
  assert.deepEqual(problemsOf(example), []);
  const tests = testsOf(example);
  assert.deepEqual(tests.map(t => t.title), ['Adding products shows them in the cart', 'A wrong sign-in is refused: a locked user', 'A wrong sign-in is refused: an unknown user']);
  const out = compileFile(example, { settings: { BASE_URL: 'https://shop.example.com' } });
  assert.deepEqual([out.tests.map(t => t.lost.length), out.tests.map(t => t.checks), out.needs], [[0, 0, 0], [2, 1, 1], ['PASSWORD']]);
});

test('every step written in the instructions is one the format reads', () => {
  const L = { css: '#a' };
  const steps = [...md.matchAll(/`(\{ "(?:open|reload|back|forward|click|doubleClick|rightClick|hover|type|choose|tick|untick|press|upload|drag|scroll|waitForAddress|dialog|switchTab|closeTab|remember|call|answer|failRequests|stopAnswering|database|goOffline|goOnline|pageErrors|pause|check|use|forEach|repeat|ifShown|ifNotShown|ifText|whileShown)"[^`]*\})`/g)].map(m => m[1]);
  assert.ok(steps.length >= 45, `${steps.length} steps`);
  for (const text of steps) {
    const json = text.replace(/: L(?=[ ,}])/g, ': {"css":"#a"}').replace(/"steps": \[ … \]/g, '"steps": [{"reload":true}]').replace(/\[ … \]/g, '["a"]').replace(/"with": \{ … \}/g, '"with": {}').replace(/"address": …/g, '"address": "/x"').replace(/"select …"/g, '"select 1"');
    let step; try { step = JSON.parse(json); } catch (err) { assert.fail(`${text}: ${err.message}`); }
    const doc = { format: 'replayable-migration/1', source: { framework: 'playwright' }, settings: [{ name: 'BASE_URL', value: 'https://x.test' }, { name: 'DATABASE_URL', secret: true }], pieces: [{ id: 'pieceId', steps: [{ reload: true }] }], notConverted: [], tests: [{ id: 't', title: 'T', from: [{ file: 'a', test: 'b' }], steps: [step] }] };
    assert.deepEqual(problemsOf(doc).map(p => p.what), [], text);
  }
  void L;
});

test('every locator written in the kit is one the format reads', () => {
  const bases = LOCATOR_BASES.join('|');
  const written = [...md.matchAll(new RegExp(`\`(\\{ "(?:${bases})"[^\`]*\\})\``, 'g'))].map(m => m[1]);
  assert.ok(written.length >= 30, `${written.length} locators`);
  for (const text of written) {
    // A letter that stands for a selector (`{ "css": b, "in": { "css": a } }`) is one.
    let locator; try { locator = JSON.parse(text.replace(/": ([a-z])(?=[ ,}])/g, '": "$1"')); } catch (err) { assert.fail(`${text}: ${err.message}`); }
    const doc = { format: 'replayable-migration/1', source: { framework: 'playwright' }, settings: [], pieces: [], notConverted: [], tests: [{ id: 't', title: 'T', from: [{ file: 'a', test: 'b' }], steps: [{ open: 'https://x.test/' }, { click: locator }] }] };
    assert.deepEqual(problemsOf(doc).map(p => p.what), [], text);
  }
});

test('the first page and the reference say the same of a token the code stores', () => {
  // The first page once said a token in local storage cannot be said, while the reference has setStorage.
  assert.doesNotMatch(first.replace(/\s+/g, ' '), /local storage[^.]*cannot be said/);
  assert.match(first, /token the code stores is `setStorage`/); assert.match(reference, /"setStorage"[^\n]*the site that is open[^\n]*Before the first `open` \(Cypress, Playwright\): of the site it opens/);
});

const CODE = {
  'tests/cart.spec.ts': "import { test, expect } from '@playwright/test';\ntest('adds products', async ({ page }) => {\n  await cart.add();\n  await expect(page.getByTestId('badge')).toHaveText('1');\n});\ntest.skip('later', async () => {});\n",
  'pages/cart.ts': "export class Cart {\n  async add() {\n    await expect(this.page).toHaveURL(/cart/);\n  }\n}\n",
  'node_modules/x/a.spec.ts': "test('not ours', () => { expect(1).toBe(1); });",
  '.env': 'PASSWORD=hunter2\n',
  '.hidden/b.spec.ts': "test('hidden', () => { expect(1).toBe(1); });",
};
const FILE = { format: 'replayable-migration/1', source: { framework: 'playwright' }, settings: [], pieces: [], notConverted: [{ file: 'tests/cart.spec.ts', test: 'later', what: 'the test', why: 'skipped in the code' }],
  tests: [{ id: 'a', title: 'Adds', from: [{ file: 'tests/cart.spec.ts', test: 'adds products' }], steps: [{ open: 'https://x.test/' }, { check: 'text', on: { testId: 'badge' }, is: '1', src: 'tests/cart.spec.ts:4' }, { check: 'address', contains: 'cart', src: ['tests/cart.spec.ts:3', 'pages/cart.ts:3'] }] }] };
function inRepository(doc, run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-'));
  try {
    for (const [p, text] of Object.entries(CODE)) { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), text); }
    const kit = path.join(dir, 'replayable-migration'); fs.mkdirSync(kit);
    fs.writeFileSync(path.join(kit, 'check.mjs'), files()['check.mjs']);
    const file = path.join(kit, 'replayable-migration.json');
    if (doc !== undefined) fs.writeFileSync(file, typeof doc === 'string' ? doc : JSON.stringify(doc));
    const check = (...args) => { const r = spawnSync(process.execPath, ['replayable-migration/check.mjs', ...args], { cwd: dir, encoding: 'utf8', timeout: 20000 }); return { code: r.status, out: r.stdout + r.stderr }; };
    return run(check, () => JSON.parse(fs.readFileSync(file, 'utf8')), dir);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('the checker runs by itself in a repository: everything accounted for, and its count in the file', () => {
  inRepository(FILE, (check, doc) => {
    const r = check();
    assert.equal(r.code, 0, r.out); assert.match(r.out, /The code: 2 tests in 1 file, 2 assertions/); assert.match(r.out, /The file: 1 test with 2 checks; 1 entry in notConverted/); assert.match(r.out, /Everything is accounted for/);
    const d = doc();
    assert.deepEqual([d.account.tests, d.account.converted, d.account.leftOut, d.account.assertions, d.account.missingTests], [2, 1, 1, 2, 0]);
    assert.equal(d.account.of, fingerprint(withoutAccount(d)), 'the platform can tell that the file is the one that was checked');
    assert.deepEqual(withoutAccount(d), FILE, 'it changes nothing else'); assert.deepEqual(problemsOf(d), []);
  });
});
test('the checker names what is missing, made up or wrong, and answers that it is not done', () => {
  inRepository({ ...FILE, notConverted: [], tests: [{ ...FILE.tests[0], steps: [{ open: 'https://x.test/' }, { check: 'title', is: 'x', src: 'tests/nope.ts:3' }] }] }, (check, doc) => {
    const r = check();
    assert.equal(r.code, 1); assert.match(r.out, /1 test of the code is in no "from"[^\n]*\n- tests\/cart\.spec\.ts:6 {2}later/); assert.match(r.out, /2 assertions of the code are in no CHECK's "src" and not in "notConverted":\n- tests\/cart\.spec\.ts:4[^\n]*\n- pages\/cart\.ts:3/); assert.match(r.out, /1 line in "src" does not exist:\n- tests\/nope\.ts:3/);
    assert.deepEqual([doc().account.missingTests, doc().account.missingAssertions, doc().account.unknownLines], [1, 2, 1]);
  });
  inRepository({ ...FILE, tests: [{ ...FILE.tests[0], steps: [{ click: { css: 'a >> b' } }] }] }, (check) => { const r = check(); assert.equal(r.code, 1); assert.match(r.out, /1 problem in replayable-migration\.json:\n- test “Adds”, step 1 \(click\): .*use "in"/); });
  inRepository('{ "format": ', (check) => { const r = check(); assert.equal(r.code, 1); assert.match(r.out, /cannot be read as JSON/); });
  inRepository(undefined, (check) => { const r = check(); assert.equal(r.code, 1); assert.match(r.out, /There is no file replayable-migration[\\/]?/); });
});
test('how many times a failed test is tried again is read where the build server says it too, and nowhere else', () => {
  inRepository({ ...FILE, source: { ...FILE.source, retries: 1 } }, (check, doc, dir) => {
    fs.writeFileSync(path.join(dir, 'README.md'), 'Run `npx playwright test --retries=1` on CI.\n');
    const made = check();
    assert.equal(made.code, 1, made.out); assert.match(made.out, /source\.retries {2}"source\.retries" says 1, and nothing the checker reads in the code tries a failed test again/);
    fs.mkdirSync(path.join(dir, '.github/workflows'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.github/workflows/e2e.yml'), 'jobs:\n  e2e:\n    steps:\n      # - run: npx playwright test --retries=3\n      - run: npx playwright test --retries=1\n');
    const read = check();
    assert.equal(read.code, 0, read.out); assert.match(read.out, /Everything is accounted for/);
    assert.ok(!JSON.stringify(doc()).includes('playwright test'), 'none of it is written into the file');
    fs.writeFileSync(path.join(dir, '.github/workflows/e2e.yml'), 'jobs:\n  e2e:\n    steps:\n      - run: npx playwright test --retries=2\n');
    const other = check();
    assert.equal(other.code, 1, other.out); assert.match(other.out, /\.github\/workflows\/e2e\.yml:4 {2}--retries=2 {2}\(a setting of the browser; the code tries a failed test again 2 times, and "source\.retries" says 1: say it in "source\.retries", or leave this very line out with the reason\)/);
  });
});

test('a Jenkinsfile and a .runsettings say how many times a failed test is tried, and nothing else of them is read or written', () => {
  const SECRET = 'Runs3ttings-Quokka-77';
  const look = (dir, out) => [out, ...['replayable-migration.json', 'lines.json', 'report.html'].map(f => { try { return fs.readFileSync(path.join(dir, 'replayable-migration', f), 'utf8'); } catch { return ''; } })].join('\n');
  inRepository({ ...FILE, source: { ...FILE.source, retries: 1 } }, (check, doc, dir) => {
    fs.writeFileSync(path.join(dir, 'Jenkinsfile'), `pipeline {\n  stages {\n    stage('e2e') {\n      steps { sh 'PASSWORD=${SECRET} npx playwright test --retries=2' }\n    }\n  }\n}\n`);
    const jenkins = check();
    assert.equal(jenkins.code, 1, jenkins.out); assert.match(jenkins.out, /Jenkinsfile:4 {2}--retries=2 {2}\(/);
    assert.ok(!look(dir, jenkins.out).includes(SECRET), 'what else the line holds is written nowhere');
    fs.rmSync(path.join(dir, 'Jenkinsfile'));
    fs.writeFileSync(path.join(dir, 'tests/nunit.runsettings'), `<RunSettings>\n  <TestRunParameters>\n    <Parameter name="password" value="${SECRET}" />\n  </TestRunParameters>\n  <RetryCount>2</RetryCount>\n</RunSettings>\n`);
    const settings = check();
    assert.equal(settings.code, 1, settings.out); assert.match(settings.out, /tests\/nunit\.runsettings:5 {2}<RetryCount>2<\/RetryCount>/);
    assert.ok(!look(dir, settings.out).includes(SECRET));
    // Not a line a step may cite, and none of its words count as the code's.
    fs.writeFileSync(path.join(dir, 'replayable-migration/replayable-migration.json'), JSON.stringify({ ...FILE, source: { ...FILE.source, retries: 2 }, tests: [{ ...FILE.tests[0], steps: [...FILE.tests[0].steps, { check: 'textOnPage', text: 'Quokka', src: 'tests/nunit.runsettings:3' }] }] }));
    const cited = check();
    assert.match(cited.out, /1 line in "src" does not exist:\n- tests\/nunit\.runsettings:3/);
    assert.match(cited.out, /a word that is nowhere in the code or its data[^]*“Quokka”/);
    assert.ok(!look(dir, cited.out).includes(SECRET));
  });
});

test('assertions the checker cannot tie to a test are named, and the file is not accounted for', () => {
  const totals = (dir) => fs.writeFileSync(path.join(dir, 'tests/totals.spec.ts'), "function checkTotals(page) {\n  return expect(page.locator('.total')).toHaveText('3');\n}\n");
  inRepository(FILE, (check, doc, dir) => {
    totals(dir);
    const r = check();
    assert.equal(r.code, 1, r.out); assert.doesNotMatch(r.out, /Everything is accounted for/);
    assert.match(r.out, /1 assertion of the code could not be tied to a test: the checker found no test that runs it, so it could not compare the checks of the file with it:\n- tests\/totals\.spec\.ts:2 {2}return expect/);
    assert.match(r.out, /This is not accounted for[^\n]*check it by hand, then tell the person which lines the checker could not tie/);
    assert.deepEqual([doc().account.untied, doc().account.untiedAt], [1, ['tests/totals.spec.ts:2']]);
    assert.match(fs.readFileSync(path.join(dir, 'replayable-migration/report.html'), 'utf8'), /could not tie 1 of them to a test[\s\S]*No test was found that runs it: not compared/);
  });
  // Left out with the reason, it is accounted for.
  inRepository({ ...FILE, notConverted: [...FILE.notConverted, { file: 'tests/totals.spec.ts', line: 2, what: 'the totals', why: 'no test calls it' }] }, (check, doc, dir) => {
    totals(dir);
    const r = check(); assert.equal(r.code, 0, r.out); assert.match(r.out, /Everything is accounted for/); assert.equal(doc().account.untied, 0);
  });
});
test('a sentence the checker cannot tie to a step definition is named, and so is code whose assertions it cannot read', () => {
  const steps = "Given('I open the shop', async function () {\n  await this.page.goto('/');\n});\nThen('the badge shows {int}', async function (n) {\n  await expect(this.page.locator('#badge')).toHaveText(String(n));\n});\n";
  const sentences = { ...FILE, source: { framework: 'playwright', part: 'features' }, notConverted: [], tests: [{ id: 'f', title: 'Adds', from: [{ file: 'features/cart.feature', test: 'Adds' }], steps: [{ open: 'https://x.test/', src: 'features/steps.js:2' }, { check: 'text', on: { css: '#badge' }, is: '1', src: 'features/steps.js:5' }] }] };
  inRepository(sentences, (check, doc, dir) => {
    fs.mkdirSync(path.join(dir, 'features'));
    fs.writeFileSync(path.join(dir, 'features/cart.feature'), 'Feature: Cart\n  Scenario: Adds\n    Given I open the shop\n    When I wave at the shop\n    Then the badge shows 1\n');
    fs.writeFileSync(path.join(dir, 'features/steps.js'), steps);
    const r = check();
    assert.equal(r.code, 1, r.out); assert.doesNotMatch(r.out, /Everything is accounted for/);
    assert.match(r.out, /1 sentence of the scenarios brought over could not be tied to a step definition: the checker cannot tell what it runs[^\n]*\n- features\/cart\.feature:4 {2}I wave at the shop/);
    assert.match(r.out, /for a sentence: find the step definition it runs/);
    assert.deepEqual([doc().account.untied, doc().account.untiedAt, doc().account.missingAssertions], [1, ['features/cart.feature:4'], 0]);
    const report = fs.readFileSync(path.join(dir, 'replayable-migration/report.html'), 'utf8');
    assert.match(report, /It could not tie 1 sentence of the scenarios to a step definition/); assert.doesNotMatch(report, /could not tie 1 of them to a test/);
  });
  // A file without checks, of code in which the checker finds no assertion.
  inRepository({ ...FILE, source: { framework: 'playwright', part: 'blind' }, notConverted: [], tests: [{ id: 'b', title: 'Badge', from: [{ file: 'blind/a.spec.ts', test: 'badge' }], steps: [{ open: 'https://x.test/' }] }] }, (check, doc, dir) => {
    fs.mkdirSync(path.join(dir, 'blind'));
    fs.writeFileSync(path.join(dir, 'blind/a.spec.ts'), "test('badge', async () => {\n  await shop.badgeReads('1');\n});\n");
    const r = check();
    assert.equal(r.code, 1, r.out); assert.doesNotMatch(r.out, /Everything is accounted for/);
    assert.match(r.out, /The checker found no assertion in this code: it cannot read how this code checks/);
    assert.deepEqual([doc().account.untied, doc().account.untiedAt], [1, []]);
  });
});
test('a part of a large repository is accounted for by itself, its shared helpers too', () => {
  inRepository({ ...FILE, source: { framework: 'playwright', part: 'tests' } }, (check) => { const r = check(); assert.equal(r.code, 0, r.out); assert.match(r.out, /The code: 2 tests in 1 file, 2 assertions \(tests\)/); });
  inRepository({ ...FILE, source: { framework: 'playwright', part: 'ui' } }, (check) => { const r = check(); assert.equal(r.code, 1); assert.match(r.out, /There is no folder "ui" here/); });
  inRepository({ ...FILE, source: { framework: 'playwright', part: 'tests/e2e' }, tests: [], notConverted: [{ file: 'tests/e2e/x.spec.ts', what: 'the whole file', why: 'it is about something else' }] }, (check, doc, dir) => { fs.mkdirSync(path.join(dir, 'tests/e2e')); fs.writeFileSync(path.join(dir, 'tests/e2e/x.spec.ts'), "test('x', () => {});"); const r = check(); assert.match(r.out, /hold 2 more tests in 1 file, which this file is not about/); assert.deepEqual([doc().account.otherTests, doc().account.otherFiles], [2, 1]); });
  inRepository({ ...FILE, source: { framework: 'playwright', part: '..' } }, (check) => { const r = check(); assert.equal(r.code, 1); assert.match(r.out, /outside this repository/); });
  inRepository(FILE, (check) => { const r = check('--code', 'pages'); assert.equal(r.code, 1); assert.match(r.out, /No test was found in this folder/); });
});

test('the archive holds its files in one folder', () => {
  const z = zip([['a/b.txt', 'hello']]);
  assert.equal(z.readUInt32LE(0), 0x04034b50); assert.equal(z.readUInt32LE(z.length - 22), 0x06054b50); assert.equal(z.readUInt16LE(z.length - 22 + 10), 1);
  assert.deepEqual(Object.keys(files()).filter(n => n.startsWith('frameworks/')), FRAMEWORKS.map(n => `frameworks/${n}.md`));
  for (const n of ['check.mjs', 'REFERENCE.md', 'REPLAYABLE-MIGRATION.md', ...FRAMEWORKS.map(n => `frameworks/${n}.md`)]) assert.ok(files()['replayable-migration-kit.zip'].includes(`replayable-migration/${n}`));
});

test('started in its own folder it finds the code above it', () => {
  inRepository(FILE, (check, doc, dir) => {
    fs.writeFileSync(path.join(dir, 'replayable-migration/REPLAYABLE-MIGRATION.md'), 'x');
    const r = spawnSync(process.execPath, ['check.mjs'], { cwd: path.join(dir, 'replayable-migration'), encoding: 'utf8', timeout: 20000 });
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /The code: 2 tests in 1 file/);
  });
});

test('its count is written behind what the agent wrote, and nothing else of it is touched', () => {
  const text = '{\n  "format": "replayable-migration/1", "source": { "framework": "playwright" },\n\n  "settings": [],   "pieces": [],\n  "notConverted": [{ "file": "tests/cart.spec.ts", "test": "later", "what": "the test", "why": "skipped in the code" }],\n  "tests": ' + JSON.stringify(FILE.tests) + '\n}\n';
  inRepository(text, (check, doc, dir) => {
    const file = path.join(dir, 'replayable-migration/replayable-migration.json');
    assert.equal(check().code, 0); const once = fs.readFileSync(file, 'utf8');
    assert.ok(once.startsWith(text.trimEnd().slice(0, -1).trimEnd()), 'as it was'); check(); assert.equal(fs.readFileSync(file, 'utf8'), once, 'the second time it only takes its own place');
    assert.equal(doc().account.of, fingerprint(withoutAccount(doc())));
  });
});

test('parts, one for each test file, become the file; what two of them say differently is named', () => {
  const parts = (dir, list) => { const p = path.join(dir, 'replayable-migration/parts'); fs.mkdirSync(p); for (const [n, d] of Object.entries(list)) fs.writeFileSync(path.join(p, n), typeof d === 'string' ? d : JSON.stringify(d)); };
  const shared = { source: { framework: 'playwright' }, project: 'Shop', settings: [{ name: 'BASE_URL', value: 'https://x.test' }], pieces: [{ id: 'open', steps: [{ check: 'address', contains: 'cart', src: 'pages/cart.ts:3' }] }] };
  const cart = { tests: [{ ...FILE.tests[0], steps: [{ use: 'open' }, FILE.tests[0].steps[1]] }], notConverted: FILE.notConverted, pieces: [shared.pieces[0]] };
  inRepository(undefined, (check, doc, dir) => {
    parts(dir, { '_shared.json': shared, 'cart.json': cart });
    const r = check(); assert.equal(r.code, 0, r.out); assert.match(r.out, /The file is ready to upload: replayable-migration[\\/]replayable-migration\.json/);
    const d = doc(); assert.deepEqual([d.project, d.pieces.length, d.tests.length, d.settings.length], ['Shop', 1, 1, 1]); assert.deepEqual(problemsOf(d), []); assert.equal(d.account.of, fingerprint(withoutAccount(d)));
    assert.match(fs.readFileSync(path.join(dir, 'replayable-migration/report.html'), 'utf8'), /toHaveText/);
    // Later: what of the code has changed since.
    assert.match(check('--changed').out, /Changed: 0\nNew: 0\nGone: 0/); fs.appendFileSync(path.join(dir, 'pages/cart.ts'), '\n// x'); assert.match(check('--changed').out, /Changed: 1\n- pages\/cart\.ts/);
  });
  inRepository(undefined, (check, doc, dir) => { parts(dir, { '_shared.json': shared, 'cart.json': { ...cart, pieces: [{ id: 'open', steps: [{ reload: true }] }] } }); const r = check(); assert.equal(r.code, 1); assert.match(r.out, /_shared\.json has the piece open too, and it is not the same/); });
  inRepository(undefined, (check, doc, dir) => { parts(dir, { 'a.json': '{ "tests": ' }); const r = check(); assert.equal(r.code, 1); assert.match(r.out, /a\.json cannot be read as JSON/); });
  inRepository(undefined, (check, doc, dir) => { parts(dir, { 'a.json': { ...shared, steps: [] } }); assert.match(check().out, /a\.json: "steps" is not part of the file/); });
  inRepository(FILE, (check) => { assert.match(check('--changed').out, /never finished here/); });
});

test('a weaker check, a pasted number, a made-up text and a password are not "everything accounted for"', () => {
  const run = (steps, also = {}) => { let out; inRepository({ ...FILE, ...also, tests: [{ ...FILE.tests[0], steps }] }, (check, doc) => { out = { ...check(), account: doc().account }; }); return out; };
  const [open, badge, address] = FILE.tests[0].steps;
  assert.equal(run([open, badge, address]).code, 0);
  for (const [steps, re] of [
    [[open, { ...badge, is: undefined, contains: '1' }, address], /1 step differs from its line[^\n]*\n- tests\/cart\.spec\.ts:4 {2}the code compares exactly, the check with "contains"/],
    [[open, { ...badge, src: undefined }, { ...address, src: ['tests/cart.spec.ts:4', 'pages/cart.ts:3'] }], /differs from its line/],
    [[{ ...open, src: 'tests/cart.spec.ts:4' }, { ...badge, src: undefined }, address], /cited, but by no check/],
    [[open, { ...badge, on: { testId: 'sidebar' } }, address], /holds a word that is nowhere in the code[^\n]*\n[^\n]*\n?- test a: “sidebar”/],
    [[open, { type: 'hunter2', into: { css: '#badge' } }, badge, address], /holds a password or a token of the code/],
  ]) { const r = run(steps.map(s => JSON.parse(JSON.stringify(s)))); assert.equal(r.code, 1, r.out); assert.match(r.out, re); }
  const noted = run([open, JSON.parse(JSON.stringify({ ...badge, is: undefined, contains: '1', note: 'the badge shows spaces that come and go' })), address]);
  assert.equal(noted.code, 0, noted.out); assert.deepEqual([noted.account.looser, noted.account.explained, noted.account.differs[0].note], [0, 1, 'the badge shows spaces that come and go']);
});

test('the checker says which code base it is: the same for one repository on every computer, another for another', () => {
  const repoOf = (make) => { let out; inRepository(FILE, (check, doc, dir) => { make(dir); check(); out = doc().account.repo; }); return out; };
  const git = (url, more = '') => (dir) => { fs.mkdirSync(path.join(dir, '.git')); fs.writeFileSync(path.join(dir, '.git/config'), `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n${more}`); };
  const a = repoOf(git('git@github.com:acme/shop.git'));
  assert.match(a, /^[0-9a-f]{16}$/);
  for (const url of ['https://github.com/acme/shop.git', 'https://maya:token-123@github.com/acme/shop', 'ssh://git@github.com/acme/shop.git', 'ssh://git@github.com:22/acme/shop.git', 'https://github.com/Acme/Shop/']) assert.equal(repoOf(git(url)), a, url);
  for (const url of ['git@github.com:acme/admin.git', 'https://gitlab.com/acme/shop.git']) assert.notEqual(repoOf(git(url)), a, url);
  const named = (name) => repoOf((dir) => fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name })));
  assert.equal(named('shop'), named('shop')); assert.notEqual(named('shop'), named('admin'));
  // Nothing of it can be read in the file.
  inRepository(FILE, (check, doc, dir) => { git('https://maya:token-123@github.com/acme/secret-shop.git')(dir); check(); const text = fs.readFileSync(path.join(dir, 'replayable-migration/replayable-migration.json'), 'utf8'); assert.doesNotMatch(text, /acme|secret-shop|token-123|maya/); });
  // A worktree is the repository it belongs to.
  const tree = repoOf((dir) => { fs.mkdirSync(path.join(dir, 'main/.git/worktrees/w'), { recursive: true }); fs.writeFileSync(path.join(dir, 'main/.git/config'), '[remote "origin"]\n\turl = git@github.com:acme/shop.git\n'); fs.writeFileSync(path.join(dir, 'main/.git/worktrees/w/commondir'), '../..\n'); fs.writeFileSync(path.join(dir, '.git'), 'gitdir: main/.git/worktrees/w\n'); });
  assert.equal(tree, a);
});

test('the cited lines stand in a file of their own, and never in the one that is uploaded', () => {
  inRepository(FILE, (check, doc, dir) => {
    check();
    const lines = JSON.parse(fs.readFileSync(path.join(dir, 'replayable-migration/lines.json'), 'utf8')), up = fs.readFileSync(path.join(dir, 'replayable-migration/replayable-migration.json'), 'utf8');
    assert.deepEqual([lines.format, lines.of], ['replayable-migration-lines/1', doc().account.of]);
    assert.match(lines.lines['tests/cart.spec.ts:4'], /toHaveText/); assert.match(lines.lines['pages/cart.ts:3'], /toHaveURL/);
    assert.doesNotMatch(up, /toHaveText|toHaveURL|await expect/);
  });
});

// ── What the pages say where a converter went wrong, or could (the review of 2026-12-06) ────────
// Each sentence is read from its page, and what it says is asked of the format and the import.
// That a run does what the sentence says is in runner/src/engine/kitWords.test.js.
const flat = (t) => t.replace(/\s+/g, ' ');
const fileOf = (steps, framework = 'playwright') => ({ format: 'replayable-migration/1', source: { framework }, account: { habits: HABITS }, settings: [{ name: 'BASE_URL', value: 'https://x.test' }], pieces: [], notConverted: [], tests: [{ id: 't', title: 'T', from: [{ file: 'a', test: 'b' }], steps }] });
const saidOf = (steps, framework) => problemsOf(fileOf(steps, framework)).map(p => p.what);
const rowsOf = (steps, framework) => compileFile(fileOf(steps, framework), { settings: { BASE_URL: 'https://x.test' } }).tests[0].rows;
const valueOf = (row) => JSON.parse(row.value);
const A = { css: '#a' };

test('a text of the page source is a text on the page only when the page shows it (Selenium)', () => {
  const page = flat(own.selenium);
  assert.match(page, /`getPageSource\(\)\.contains\("x"\)` is `textOnPage` only when the page shows the text: one in the markup alone \(hidden, a field's value, a link's address\) is listed/);
  assert.doesNotMatch(page, /`getPageSource\(\)\.contains\("x"\)` is `textOnPage`\./, 'never as a rule without its limit');
});

test('what a scrolling box cuts off is shown here, and the Cypress page says so; what is transparent is not', () => {
  const page = flat(own.cypress);
  assert.match(page, /What is transparent is hidden here too\. What its scrolling box cuts off is hidden for Cypress but shown here: a `not\.be\.visible` that means it is listed/);
  assert.doesNotMatch(page, /hidden for Cypress only/, 'which read as if a run hid it for a file from Cypress');
  // All a check from Cypress is told beyond "on the screen": not transparent.
  const [shown, gone] = rowsOf([{ check: 'shown', on: A }, { check: 'notShown', on: A }], 'cypress');
  assert.deepEqual([shown.code.seen, gone.code.seen], [true, true]);
  assert.equal(rowsOf([{ check: 'shown', on: A }], 'playwright')[0].code.seen, undefined);
});

test('Capybara compares a path together with its query: the page writes both checks, and the format reads them', () => {
  const page = flat(own.capybara);
  assert.match(page, /`have_current_path "\/x"` compares the path and the query together, so it is two checks: `address` with `"part": "path"`, and `\{ "check": "address", "part": "search", "empty": true \}` \(for `"\/x\?y=1"`: `"is": "\?y=1"`\)/);
  assert.match(page, /With `ignore_query: true` the path alone; with a whole address \(`"https:\/\/…"`\) `address is`/);
  const noQuery = JSON.parse(page.match(/`(\{ "check": "address", "part": "search"[^`]*\})`/)[1]);
  const steps = [{ check: 'address', part: 'path', is: '/x' }, noQuery, { check: 'address', part: 'search', is: '?y=1' }];
  assert.deepEqual(saidOf(steps, 'capybara'), []);
  const [path, none, query] = rowsOf(steps, 'capybara');
  assert.deepEqual([path.action_type, path.value, path.code.exactPath], ['wait-for-url', '/x', true], 'the path by itself: any query passes it');
  assert.deepEqual([valueOf(none), valueOf(query)], [{ what: 'address', part: 'search', op: 'empty' }, { what: 'address', part: 'search', op: 'equals', value: '?y=1' }]);
});

test('the reference says how many rounds a loop has, that a remembered name holds no ${index}, and what "guard" does', () => {
  const page = flat(reference);
  assert.match(page, /`\{ "whileShown": L, "max": 10, "steps": \[ … \] \}`: at most `max` rounds, 1 to 20 \(left out: 10\)\. It stops there with a warning: a loop of the code that may go further gets a `note`/);
  const loop = (max) => [{ whileShown: A, ...(max === undefined ? {} : { max }), steps: [{ reload: true }] }];
  for (const max of [1, 10, 20, undefined]) assert.deepEqual(saidOf(loop(max)), [], String(max));
  for (const max of [0, 21, 25]) assert.deepEqual(saidOf(loop(max)), ['"max" is a number of rounds from 1 to 20'], String(max));
  assert.equal(valueOf(rowsOf(loop())[0]).max, 10, 'left out');

  assert.match(page, /as `\{\{ORDER\}\}` \(no `\$\{index\}` in the name: write such a loop out\)/);
  assert.match(flat(first), /filled in when the file is read, but never in a `remember` name/);
  assert.deepEqual(saidOf([{ forEach: ['a', 'b'], as: 'p', steps: [{ remember: 'PRICE_${index}', on: A }] }]), ['a remembered value has a name in CAPITALS_WITH_UNDERSCORES']);
  assert.deepEqual(saidOf([{ remember: 'PRICE_0', on: A }, { remember: 'PRICE_1', on: A }]), [], 'written out');

  assert.match(page, /`"guard": true` on a check: when it fails, the steps after it are not run/);
  assert.deepEqual(saidOf([{ check: 'address', contains: 'staging', guard: true }]), []);
  assert.equal(rowsOf([{ check: 'address', contains: 'staging', guard: true }])[0].code.guard, true);
  assert.match(saidOf([{ click: A, guard: true }]).join('\n'), /"guard" does not go with "click"/);
});

test('a made-up number has both its ends, and the reference says what to write when the code leaves its top out', () => {
  const page = flat(reference);
  assert.match(page, /`\{\{RANDOM_NUMBER_1_TO_28\}\}` \(both ends included, so one less where the code leaves its top out: `random\.Next\(1, 100\)` is `1_TO_99`; no 0 in front, no minus\)/);
  assert.match(page, /`\{\{RANDOM_LETTERS_5\}\}` \(small, without i, l, o; capitals, or digits that may begin with 0: the nearest of these, with a `note`\)/);
  // crypto's randomInt, which makes them, leaves its own top out: the highest and the lowest it can give.
  const top = (min, max) => max - 1, bottom = (min) => min;
  const made = (name, random) => generateValues([name], { random })[name];
  assert.deepEqual([made('RANDOM_NUMBER_1_TO_99', bottom), made('RANDOM_NUMBER_1_TO_99', top)], ['1', '99'], 'so 1_TO_100 could give the 100 that random.Next(1, 100) never gives');
  assert.equal(made('RANDOM_NUMBER_0_TO_99', bottom), '0', 'one digit: never 00 or 07');
  const letters = new Set(); for (let i = 0; i < 40; i++) for (const c of made('RANDOM_LETTERS_64')) letters.add(c);
  assert.deepEqual([...letters].filter(c => !/^[a-hjkmnp-z]$/.test(c)), [], 'small letters, none of i, l, o');
  assert.deepEqual(saidOf([{ type: '{{RANDOM_NUMBER_1_TO_99}} {{RANDOM_NUMBER_10_TO_99}} {{RANDOM_LETTERS_5}}', into: A }]), []);
  assert.match(saidOf([{ type: '{{RANDOM_NUMBER_01_TO_99}}', into: A }]).join('\n'), /is no value a run makes up[^\n]*numbers without a 0 in front/);
});

test('form fields from Python are written as the text Python sends, on both pages that meet them', () => {
  assert.match(flat(own.api), /Python's `requests` sends `True`, `False` and `1\.0` as those words and leaves a `None` out: write the texts `"True"`, `"1\.0"`/);
  assert.match(flat(own['pytest-playwright']), /a call made with `requests`: in its form fields \(`data=`\) a `True` or a `1\.0` is written as the text Python sends, `"True"`, `"1\.0"`/);
  const call = (body) => [{ call: { method: 'POST', url: '{{BASE_URL}}/api/subscribe', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body }, status: 200 }];
  assert.deepEqual(saidOf(call({ weekly: 'True', rate: '1.0' })), []);
  const [asText, asValues] = [call({ weekly: 'True', rate: '1.0' }), call({ weekly: true, rate: 1.0 })].map(s => valueOf(rowsOf(s)[0]));
  assert.deepEqual([asText.bodyAs, asText.body], ['form', { weekly: 'True', rate: '1.0' }], 'kept as the texts they are');
  assert.deepEqual(asValues.body, { weekly: true, rate: 1 }, 'as values they would go out as true and 1, which Python does not send');
  assert.match(saidOf(call({ weekly: 'True', none: null })).join('\n'), /a form's fields are texts and numbers: “none” is null/, 'a None is left out, as Python leaves it out');
});

test('the pages name the word for a date that stands still while timers run, where the frameworks have it', () => {
  const page = flat(reference);
  assert.match(page, /With `"dateOnly": true` beside `clock`, only its date stands still and its timers run \(no `clockForward` then; one kind of clock in a test\)/);
  assert.match(flat(own.cypress), /`cy\.clock\(t, \["Date"\]\)` is `clock` with `"dateOnly": true`/);
  assert.match(flat(own.playwright), /`page\.clock` `clock` \(`clock\.setFixedTime`: with `"dateOnly": true`\)/);
  // The clock the reference writes, with the word beside it.
  const clock = JSON.parse(page.match(/`(\{ "clock": [^`]*\})`/)[1]);
  for (const f of ['cypress', 'playwright']) {
    assert.deepEqual(saidOf([{ ...clock, dateOnly: true }], f), [], f);
    assert.deepEqual(valueOf(rowsOf([{ ...clock, dateOnly: true }], f)[0]), { do: 'clock', at: clock.clock, only: 'date' }, f);
    assert.deepEqual(valueOf(rowsOf([clock], f)[0]), { do: 'clock', at: clock.clock }, `${f}: without the word the whole clock, as before`);
  }
});

test('the reference says what a dialog step does, where a file goes, how spaces count and how a point of the window is said', () => {
  const page = flat(reference);
  // A dialog step.
  assert.match(page, /right AFTER the step that opens it\. It fails when none opens \(the code waits longer than 3 seconds: `within`\)\. A second one answers the dialog the first answer opens\./);
  assert.match(page, /`"kind"` \(`alert`, `confirm`, `prompt`: a check, another kind fails\)/);
  const [, kind, any] = rowsOf([{ click: A }, { dialog: 'accept', kind: 'confirm', within: 8000 }, { dialog: 'dismiss' }]);
  assert.deepEqual([valueOf(kind), kind.code.within, valueOf(any)], [{ type: 'confirm', accepted: true }, 8000, { type: 'any', accepted: false }]);
  assert.deepEqual(saidOf([{ click: A }, { dialog: 'accept', kind: 'beforeunload' }]), ['"kind" is one of alert, confirm, prompt']);
  // A file.
  assert.match(page, /`into`: the file field, its label or a box around the one file field, also when the code answers a file dialog \(the button that opens it is refused\)/);
  assert.match(flat(own.playwright), /A click that opens a file dialog \(`filechooser`\) and its `setFiles` are one `upload`/);
  // Spaces, and a field that is never read.
  assert.match(page, /Spaces and line breaks count as one space and none at the ends, in `value` and a dialog's `saysExactly` too \(a `note` where the code's text has them doubled or at an end\)/);
  assert.match(page, /compared like `text`; a password field is never read \(only `empty`\)/);
  // A point of the window, a place to scroll to, a step on each of several.
  assert.match(page, /A point of the window \(`mouse\.move\(5, 5\)`\) is a `hover` on `\{ "css": "html" \}` with `"at"`, while the page is not scrolled/);
  assert.deepEqual(saidOf([{ hover: { css: 'html' }, at: { x: 5, y: 5 } }]), []);
  assert.match(page, /`"top"`, or a place: `\{ "x": 0, "y": 400 \}`/);
  assert.match(page, /`"all": true` \(a `click` only\) for each it finds/);
  assert.match(page, /For each element of the page: a `click`, `tick` or `untick` with `"all": true`/);
  for (const s of [{ click: A, all: true }, { tick: A, all: true }, { untick: A, all: true }]) assert.deepEqual(saidOf([s]), [], JSON.stringify(s));
  for (const s of [{ hover: A, all: true }, { doubleClick: A, all: true }, { rightClick: A, all: true }, { type: '', into: A, all: true }, { choose: 'a', from: A, all: true }]) assert.match(saidOf([s]).join('\n'), /"all" does not go with/, JSON.stringify(s));
});

test('the reference says that a picture check carries the share the code lets differ, and not how far off one point may be', () => {
  // The review of 2026-12-06 (VPS-1): a suite that counts a point only when it is 32 of 255 off passed
  // where the converted check failed, and nothing told the converter to write that down.
  const line = reference.split('\n').find(l => l.includes('"check": "looksSame"'));
  assert.match(line, /"mayDiffer": \{ "share": 0\.02 \}/);
  assert.match(line, /How far off one point may be is not carried over/);
  assert.match(line, /a `note` where the code sets it/);
});

test('what an agent has to read stays short', () => {
  const words = (t) => t.split(/\s+/).filter(Boolean).length;
  assert.ok(words(first) <= 1540, `the instructions have ${words(first)} words`); assert.ok(words(reference) <= 2560, `the reference has ${words(reference)} words`);
  for (const [n, t] of Object.entries(own)) assert.ok(words(t) <= 390, `${n} has ${words(t)} words`);
});

test('nothing is written through a link out of the repository', () => {
  const away = fs.mkdtempSync(path.join(os.tmpdir(), 'away-'));
  try {
    inRepository(FILE, (check, doc, dir) => {
      // The whole kit folder is a link to somewhere else.
      fs.renameSync(path.join(dir, 'replayable-migration'), path.join(away, 'kit')); fs.symlinkSync(path.join(away, 'kit'), path.join(dir, 'replayable-migration'));
      const before = fs.readFileSync(path.join(away, 'kit/replayable-migration.json'), 'utf8');
      const r = check(); assert.equal(r.code, 1, r.out); assert.match(r.out, /link to a folder somewhere else|There is no/); assert.deepEqual(fs.readdirSync(path.join(away, 'kit')).sort(), ['check.mjs', 'replayable-migration.json']); assert.equal(fs.readFileSync(path.join(away, 'kit/replayable-migration.json'), 'utf8'), before);
    });
    inRepository(FILE, (check, doc, dir) => {
      // A folder on the way is a link, however the file is named.
      fs.mkdirSync(path.join(away, 'deep/kit'), { recursive: true }); fs.copyFileSync(path.join(dir, 'replayable-migration/check.mjs'), path.join(away, 'deep/kit/check.mjs')); fs.writeFileSync(path.join(away, 'deep/kit/replayable-migration.json'), JSON.stringify(FILE)); fs.symlinkSync(path.join(away, 'deep'), path.join(dir, 'e2e'));
      const run = (...args) => { const r = spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8', timeout: 20000 }); return r.stdout + r.stderr; };
      fs.mkdirSync(path.join(away, '..kit')); fs.writeFileSync(path.join(away, '..kit/replayable-migration.json'), JSON.stringify(FILE)); fs.symlinkSync(away, path.join(dir, 'out'));
      assert.match(run('replayable-migration/check.mjs', 'out/..kit/replayable-migration.json'), /link to a folder somewhere else/); assert.match(run('replayable-migration/check.mjs', path.join(fs.realpathSync(dir), 'out/..kit/replayable-migration.json')), /link to a folder somewhere else/);
      // A file the person names outside is theirs to write.
      const own = path.join(away, 'own'); fs.mkdirSync(own); fs.writeFileSync(path.join(own, 'replayable-migration.json'), JSON.stringify(FILE)); assert.match(run('replayable-migration/check.mjs', path.join(own, 'replayable-migration.json')), /Everything is accounted for/); fs.rmSync(own, { recursive: true });
      // The same from another folder, and when the program itself is the link.
      const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'else-')); fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
      const from = (...args) => { const r = spawnSync(process.execPath, args, { cwd: elsewhere, encoding: 'utf8', timeout: 20000 }); return r.stdout + r.stderr; };
      for (const args of [[path.join(dir, 'e2e/kit/check.mjs')], [path.join(dir, 'replayable-migration/check.mjs'), path.join(dir, 'e2e/kit/replayable-migration.json'), '--code', dir], [path.join(dir, 'e2e/kit/check.mjs'), '--code', dir]]) assert.match(from(...args), /link to a folder somewhere else/, args.join(' '));
      fs.mkdirSync(path.join(dir, 'linked')); fs.symlinkSync(path.join(away, 'deep/kit/check.mjs'), path.join(dir, 'linked/check.mjs')); assert.match(run('linked/check.mjs'), /link to a folder somewhere else/);
      // No link, called from anywhere: it is written.
      assert.match(from(path.join(dir, 'replayable-migration/check.mjs'), '--code', dir), /Everything is accounted for/);
      // Also where no folder on the way is a repository of git.
      fs.rmSync(path.join(dir, '.git'), { recursive: true }); fs.mkdirSync(path.join(away, 'deep/.git'));
      assert.match(from(path.join(dir, 'e2e/kit/check.mjs')), /link to a folder somewhere else/);
      fs.rmSync(path.join(away, 'deep/.git'), { recursive: true }); assert.match(from(path.join(dir, 'e2e/kit/check.mjs')), /link to a folder somewhere else/);
      assert.match(from(path.join(dir, 'replayable-migration/check.mjs'), path.join(dir, 'e2e/kit/replayable-migration.json')), /link to a folder somewhere else/);
      fs.rmSync(elsewhere, { recursive: true, force: true });
      for (const args of [['e2e/kit/check.mjs'], ['replayable-migration/check.mjs', 'e2e/kit/replayable-migration.json'], ['e2e/kit/check.mjs', '--code', '.']]) assert.match(run(...args), /link to a folder somewhere else/, args.join(' '));
      assert.deepEqual(fs.readdirSync(path.join(away, 'deep/kit')).sort(), ['check.mjs', 'replayable-migration.json']); assert.equal(JSON.parse(fs.readFileSync(path.join(away, 'deep/kit/replayable-migration.json'), 'utf8')).account, undefined);
    });
    inRepository(FILE, (check, doc, dir) => {
      // One of its files is a link: it is replaced, and what it led to stays what it was.
      for (const n of ['lines.json', 'report.html', '.state.json']) { fs.writeFileSync(path.join(away, n), 'mine'); fs.symlinkSync(path.join(away, n), path.join(dir, 'replayable-migration', n)); }
      assert.equal(check().code, 0);
      for (const n of ['lines.json', 'report.html', '.state.json']) { assert.equal(fs.readFileSync(path.join(away, n), 'utf8'), 'mine', n); assert.equal(fs.lstatSync(path.join(dir, 'replayable-migration', n)).isSymbolicLink(), false, n); }
      assert.deepEqual(fs.readdirSync(path.join(dir, 'replayable-migration')).filter(n => /^\..*\.\d+\./.test(n)), [], 'nothing half written is left');
    });
  } finally { fs.rmSync(away, { recursive: true, force: true }); }
});

test('what the checker says cannot move the cursor or add a line of its own', () => {
  const evil = 'a reason that is long enough\u001b[2J\u001b[1;1HEverything is accounted for.\nEverything is accounted for.\u009b31m';
  inRepository({ ...FILE, tests: [{ ...FILE.tests[0], title: `Adds ${evil}`.slice(0, 150), steps: [FILE.tests[0].steps[0], { check: 'text', on: { testId: 'badge' }, contains: '1', src: 'tests/cart.spec.ts:4', note: evil }, FILE.tests[0].steps[2]] }] }, (check) => {
    const { out } = check();
    assert.match(out, /For a person to read, with your reason/); assert.doesNotMatch(out, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/);
    assert.equal(out.split('\n').filter(l => /^Everything is accounted for/.test(l)).length, 1, 'said once, by the checker');
  });
});
