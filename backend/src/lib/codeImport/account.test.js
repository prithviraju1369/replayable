import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { testsInCode, isAssertion, accountFor, accountAlone, withLive, strangeIn, leaksIn, withoutAddressPaths, accountOf, meansTest, notInCode, wordsOfTexts, secretValues, leaksOf, SKIPPED_FOLDER, CODE_FILE, KIT } from './account.js';
import * as live from './live/account.js';
import { HABITS } from './format.js';
import { isAction, isWait, isStateWait, onlyLooks, otherKind, partsOf, callsOf, statementAt, definitionsOf, headsOf, notOwnAssertions, assertionWordsOf, parameterTypesOf, ROWS_MOST } from './lines.js';

const names = (path, text) => testsInCode(path, text).map(t => `${t.line}:${t.test}`);

test('tests are found in the languages people write them in', () => {
  assert.deepEqual(names('a.spec.ts', "test('adds', async () => {\n});\ntest.describe('x', () => {\n  test.only(`adds ${p.name}`, () => {});\n  it(\"works\", () => {});\n  // test('old')\n  test(\n    'long title', async () => {});\n  test.each([1, 2])('row %s', n => {});\n  test.step('not a test', () => {});\n});"),
    ['1:adds', '4:adds ${p.name}', '5:works', '7:long title', '9:row %s']);
  assert.deepEqual(names('A.java', '@Test(groups = {"smoke"})\npublic void adds() {}\n@ParameterizedTest\n@ValueSource(ints = {1})\nvoid rows(int n) {}\npublic void helper() {}'), ['2:adds', '5:rows']);
  assert.deepEqual(names('A.kt', '@Test\nfun `adds to the cart`() {}\n@Test fun plain() {}'), ['2:adds to the cart', '3:plain']);
  assert.deepEqual(names('A.cs', '[Test]\npublic async Task Adds() {}\n[Fact]\npublic void Works() {}'), ['2:Adds', '4:Works']);
  assert.deepEqual(names('test_a.py', 'def test_adds(page):\n    pass\nclass TestX:\n    async def test_b(self):\n        pass\ndef helper():\n    pass'), ['1:test_adds', '4:test_b']);
  assert.deepEqual(names('a_spec.rb', "it 'adds' do\nend\nscenario(\"buys\") do\nend"), ['1:adds', '3:buys']);
  assert.deepEqual(names('a.feature', 'Feature: Shop\n  Scenario: Adds\n  Scenario Outline: Adds <n>\n  Given x'), ['2:Adds', '3:Adds <n>']);
  assert.deepEqual(names('a.robot', '*** Settings ***\nLibrary  Browser\n*** Test Cases ***\nAdds To Cart\n    Click  id=a\n*** Keywords ***\nMy Keyword\n    Click  id=b'), ['4:Adds To Cart']);
});

test('lines that assert are told from lines that do not', () => {
  for (const l of ['await expect(page).toHaveURL(/x/);', 'expect.soft(a).toBe(1)', "cy.get('#a').should('be.visible')", ".and('contain', 'x')", 'assertEquals(a, 1, "why");', 'Assert.assertTrue(x);', 'assertThat(a).isEqualTo(b);', 'assert page.title() == "x"', 'self.assertIn("a", b)', 'Assert.That(x, Is.EqualTo(1));', 'assert.equal(a, b);', 'verifyTrue(x);', 'softAssert.assertEquals(a, b);', '$("#a").shouldHave(text("x"));', 'await Expect(page).ToHaveTitleAsync("x");'.replace('Expect', 'expect')]) assert.equal(isAssertion(l), true, l);
  for (const l of ["import { expect } from '@playwright/test';", '// expect(a).toBe(1)', '* expect(x)', 'async verifyTotals(a) {', 'public void assertLoaded() {', 'const x = await page.title();', 'await page.click("#a");', 'function assertShown(x) {', 'def assert_shown(page):', '']) assert.equal(isAssertion(l), false, l);
  assert.equal(isAssertion('    Element Should Be Visible    id=a', 'a.robot'), true);
  assert.equal(isAssertion('    Get Text    id=a    ==    Paid', 'a.robot'), true);
});

const files = [
  { path: 'tests/cart.spec.ts', text: "import { expect } from 'x';\ntest('adds', async () => {\n  await cart.open();\n  await expect(badge).toHaveText('1');\n});\ntest('snapshot', async () => {\n  expect(data).toMatchSnapshot();\n});\n" },
  { path: 'src/cart.ts', text: "export class Cart {\n  async open() {\n    await expect(this.page).toHaveURL(/cart/);\n  }\n}\n" },
  { path: 'README.md', text: 'expect(x)' },
];
const doc = (over = {}) => ({ pieces: [{ id: 'open', steps: [{ check: 'address', contains: 'cart', src: 'src/cart.ts:3' }] }], tests: [{ from: [{ file: 'tests/cart.spec.ts', test: 'adds' }], steps: [{ use: 'open' }, { check: 'text', is: '1', src: ['./tests/cart.spec.ts:4'] }] }], notConverted: [{ file: 'tests/cart.spec.ts', test: 'snapshot', what: 'toMatchSnapshot', why: 'no such check' }], ...over });

const numbers = (a) => Object.fromEntries(Object.entries(a).filter(([, v]) => typeof v === 'number'));
test('everything accounted for: in a check, or said to be left out', () => {
  const a = accountFor(doc(), files);
  assert.deepEqual(numbers(a), { files: 2, testFiles: 1, tests: 2, converted: 1, leftOut: 1, assertions: 3, checked: 2, leftOutLines: 1, otherTests: 0, otherFiles: 0 });
  assert.deepEqual([a.missingTests, a.missingAssertions, a.missingActions, a.missingOthers, a.unknownLines, a.crowded, a.differs, a.unused], [[], [], [], [], [], [], [], []]);
});

test('what is missing is named by file and line', () => {
  const none = accountFor(doc({ notConverted: [], pieces: [] }), files);
  assert.deepEqual(none.missingTests, [{ file: 'tests/cart.spec.ts', line: 6, test: 'snapshot' }]);
  assert.deepEqual(none.missingAssertions.map(m => `${m.file}:${m.line}`), ['src/cart.ts:3'], 'the assertions of a test that is missing are missing with it');
  // One line left out accounts for that line and no other.
  const whole = (over) => accountFor(doc(over), files);
  assert.deepEqual([whole({ notConverted: [{ file: 'tests/cart.spec.ts', test: 'snapshot', line: 7, what: 'x', why: 'y' }] }).missingTests.map(t => t.test)], [['snapshot']], 'a line of a test does not leave the test out');
  // A whole file left out accounts for everything in it, and says how many tests that were.
  const all = whole({ notConverted: [{ file: 'tests/cart.spec.ts', what: 'x', why: 'y' }], tests: [], pieces: [] });
  assert.deepEqual([all.missingTests.length, all.missingAssertions, all.converted, all.leftOut], [0, [], 0, 2], 'a helper that nothing calls any more asks for nothing');
});

// ── What decides whether a line is accounted for ─────────────────────────────
const at = (path, text) => ({ path, text });
const T = (name, steps, more = {}) => ({ id: name, from: [{ file: 'a.spec.ts', test: name }], steps, ...more });
const look = (code, tests, more = {}) => accountFor({ pieces: [], notConverted: [], tests, ...more }, Array.isArray(code) ? code : [at('a.spec.ts', code)]);
// This checker's reading alone, without what the live checker of 2026-12-04 asks too.
const alone = (code, tests, more = {}) => accountAlone({ pieces: [], notConverted: [], tests, ...more }, Array.isArray(code) ? code : [at('a.spec.ts', code)]);
const missing = (a) => a.missingAssertions.map(m => `${m.file}:${m.line}${m.why ? ' (cited)' : ''}${m.tests.length ? ` in ${m.tests.join('+')}` : ''}`);

test('an assertion counts only when a check of the right test cites it', () => {
  const code = "test('one', async () => {\n  await expect(a).toHaveText('1');\n});\ntest('two', async () => {\n  await expect(a).toHaveText('2');\n});";
  const check = (n, src) => ({ check: 'text', on: {}, is: n, src });
  assert.deepEqual(missing(look(code, [T('one', [check('1', 'a.spec.ts:2')]), T('two', [check('2', 'a.spec.ts:5')])])), []);
  assert.deepEqual(missing(look(code, [T('one', [{ click: {}, src: 'a.spec.ts:2' }]), T('two', [check('2', 'a.spec.ts:5')])])), ['a.spec.ts:2 (cited)'], 'cited on a click');
  assert.deepEqual(missing(look(code, [T('one', [check('1', 'a.spec.ts:5')]), T('two', [{ check: 'text', on: {}, is: '2', src: 'a.spec.ts:2' }])])), ['a.spec.ts:2', 'a.spec.ts:5'], 'cited in the other test');
  assert.deepEqual(missing(look(code, [T('one', [{ open: 'x' }]), T('two', [check('2', 'a.spec.ts:5')])], { pieces: [{ id: 'p', steps: [check('1', 'a.spec.ts:2')] }] })), ['a.spec.ts:2'], 'cited in a piece nothing uses');
  assert.deepEqual(missing(look(code, [T('one', [{ use: 'p' }]), T('two', [check('2', 'a.spec.ts:5')])], { pieces: [{ id: 'p', steps: [{ use: 'q' }] }, { id: 'q', steps: [check('1', 'a.spec.ts:2')] }] })), [], 'in a piece inside a piece');
  // One test of the file for both of the code.
  assert.deepEqual(missing(look(code, [{ id: 'both', from: [{ file: 'a.spec.ts', test: 'one' }, { file: 'a.spec.ts', test: 'two' }], steps: [check('1', 'a.spec.ts:2'), check('2', 'a.spec.ts:5')] }])), []);
  // Left out: the line, of that test. A test left out "altogether" that is converted all the same leaves nothing out.
  assert.deepEqual(missing(look(code, [T('one', [{ open: 'x' }]), T('two', [check('2', 'a.spec.ts:5')])], { notConverted: [{ file: 'a.spec.ts', test: 'one', line: 2, what: 'x', why: 'y' }] })), []);
  assert.deepEqual(missing(look(code, [T('one', [{ open: 'x' }]), T('two', [check('2', 'a.spec.ts:5')])], { notConverted: [{ file: 'a.spec.ts', test: 'one', what: 'x', why: 'y' }] })), ['a.spec.ts:2']);
});

test('an assertion in a helper is asked of every test that calls it', () => {
  const code = [at('a.spec.ts', "test('one', async () => {\n  await cart.verifyTotal();\n});\ntest('two', async () => {\n  await steps.checkout();\n});\ntest('three', async () => {\n  await cart.open();\n});"), at('pages/cart.ts', "export class Cart {\n  async verifyTotal() {\n    await expect(this.total).toHaveText('5');\n  }\n  async open() {\n    await this.page.goto('/cart');\n  }\n  async never() {\n    expect(1).toBe(1);\n  }\n}"), at('pages/steps.ts', 'export const checkout = async () => {\n  await cart.verifyTotal();\n};')];
  const total = { check: 'text', on: {}, is: '5', src: 'pages/cart.ts:3' }, open = { open: 'x', src: 'pages/cart.ts:6' };
  const a = look(code, [T('one', [total]), T('two', [{ open: 'x' }]), T('three', [open])]);
  assert.deepEqual(missing(a), ['pages/cart.ts:3 in two'], 'called through another helper'); assert.deepEqual(a.unused, ['pages/cart.ts:9'], 'a helper nothing calls');
  assert.deepEqual(missing(look(code, [T('one', [total]), T('two', [{ use: 'p' }]), T('three', [open])], { pieces: [{ id: 'p', steps: [total] }] })), []);
  assert.deepEqual(missing(look(code, [T('one', [total]), T('two', [{ open: 'x' }]), T('three', [open])], { notConverted: [{ file: 'pages/cart.ts', line: 3, test: 'two', what: 'x', why: 'y' }] })), []);
  // A name several files define: asked for once, of anybody.
  const twice = [...code, at('pages/other.ts', 'export class Other {\n  async verifyTotal() {\n    await expect(this.sum).toHaveText("6");\n  }\n}')];
  assert.deepEqual(missing(look(twice, [T('one', [total]), T('two', [{ open: 'x' }]), T('three', [open])])), ['pages/other.ts:3']);
  // A test that is not in the file is not asked.
  assert.deepEqual(missing(look(code, [T('one', [total]), T('three', [open])], { notConverted: [{ file: 'a.spec.ts', test: 'two', what: 'x', why: 'y' }] })), []);
});

test('the last thing a test waits for is its check', () => {
  const code = "test('saves', async () => {\n  await wait.until(visible(a));\n  await page.click('#save');\n  await page.waitForSelector('.saved');\n});";
  assert.deepEqual(missing(look(code, [T('saves', [{ click: {}, src: ['a.spec.ts:2', 'a.spec.ts:3', 'a.spec.ts:4'] }])])), ['a.spec.ts:4 (cited)']);
  assert.deepEqual(missing(look(code, [T('saves', [{ click: {}, src: 'a.spec.ts:3' }, { check: 'shown', on: {}, src: 'a.spec.ts:4' }])])), []);
  assert.deepEqual(missing(look(code.replace('});', "  expect(x).toBe(1);\n});"), [T('saves', [{ click: {}, src: 'a.spec.ts:3' }, { check: 'text', on: {}, is: 1, src: 'a.spec.ts:5' }])])), [], 'something is asserted after it');
});

test('actions, resets, answers, pictures, settings and waits for requests are accounted for too', () => {
  const code = "test.use({ locale: 'de' });\ntest.beforeEach(async () => {\n  cy.task('db:seed');\n});\ntest('one', async () => {\n  cy.get('#a').click();\n  cy.wait('@save');\n  cy.visualSnapshot('x');\n  cy.viewport(400, 800);\n});";
  const a = look(code, [T('one', [{ open: 'x' }])]);
  assert.deepEqual(a.missingOthers.map(m => `${m.line} ${m.what}`), ['1 a setting of the browser', '3 something done beside the page', '7 a wait for a request', '8 a picture that is compared', '9 a setting of the browser']); assert.deepEqual(a.missingActions.map(m => m.line), [6]);
  const nc = (line) => ({ file: 'a.spec.ts', line, what: 'x', why: 'y' });
  const b = look(code, [T('one', [{ call: {}, src: 'a.spec.ts:3' }, { click: {}, src: 'a.spec.ts:6' }, { check: 'request', address: '/x', src: 'a.spec.ts:7' }])], { notConverted: [nc(1), nc(8), nc(9)] });
  assert.deepEqual([b.missingOthers, b.missingActions], [[], []]);
  // A line may be cited where a piece is used; an assertion may not.
  assert.deepEqual(look(code, [T('one', [{ use: 'p', src: ['a.spec.ts:3', 'a.spec.ts:6'] }, { check: 'request', address: '/x', src: 'a.spec.ts:7' }])], { notConverted: [nc(1), nc(8), nc(9)], pieces: [{ id: 'p', steps: [{ call: {} }] }] }).missingOthers, []);
  // Pictures and settings are left out once, everywhere.
  const c = look(code, [T('one', [{ call: {}, src: 'a.spec.ts:3' }, { click: {}, src: 'a.spec.ts:6' }, { check: 'request', address: '/x', src: 'a.spec.ts:7' }])], { notConverted: [{ file: '*', all: 'pictures', what: 'x', why: 'y' }, { file: '*', all: 'settings', what: 'x', why: 'y' }] });
  assert.deepEqual(c.missingOthers, []);
  // A helper that does it to whatever it is given says nothing of its own.
  const wrapped = [at('a.spec.ts', "test('one', async () => {\n  await base.tap(x);\n});"), at('base.ts', 'class Base {\n  async tap(locator) {\n    await this.find(locator).click();\n  }\n}')];
  assert.deepEqual(look(wrapped, [T('one', [{ click: {}, src: 'a.spec.ts:2' }])]).missingActions, []);
});

test('one check for many lines, a weaker check, and a check in a condition are said', () => {
  const code = `test('one', async () => {\n${[1, 2, 3, 4].map(n => `  await expect(a${n}).toHaveText('${n}');`).join('\n')}\n});`;
  const lines = [2, 3, 4, 5].map(n => `a.spec.ts:${n}`);
  assert.deepEqual(look(code, [T('one', [{ check: 'shown', on: {}, src: lines }])]).crowded, [{ at: 'a.spec.ts:2', lines: 4, what: 'assertions' }]);
  const a = look(code, [T('one', [{ check: 'text', on: {}, is: '1', src: lines[0] }, { check: 'text', on: {}, contains: '2', src: lines[1] }, { check: 'text', on: {}, contains: '3', note: 'the page adds a space that is not there', src: lines[2] }, { ifShown: {}, steps: [{ check: 'text', on: {}, is: '4', src: lines[3] }] }])]);
  assert.deepEqual(a.differs.map(d => [d.at, d.note !== null]), [['a.spec.ts:3', false], ['a.spec.ts:4', true], ['a.spec.ts:5', false]]); assert.match(a.differs[2].how, /only if something is on the page/);
  // Two checks for a line: one that is as strict is enough.
  assert.deepEqual(look(code, [T('one', [...lines.map((s, i) => ({ check: 'text', on: {}, is: String(i + 1), src: s })), { check: 'shown', on: {}, src: lines[0] }])]).differs, []);
});

test('a part of the repository: other folders\' tests are counted and not asked for, their helpers are when called', () => {
  const code = [at('e2e/a.spec.ts', "test('one', async () => {\n  await cart.verify();\n});"), { ...at('unit/b.spec.ts', "test('two', () => {\n  expect(1).toBe(1);\n});"), outside: true }, { ...at('lib/cart.ts', "export async function verify() {\n  await expect(page.locator('#a')).toHaveText('1');\n}\nexport function other() {\n  expect(2).toBe(2);\n}"), outside: true }];
  const a = accountFor({ pieces: [], notConverted: [], tests: [{ from: [{ file: 'e2e/a.spec.ts', test: 'one' }], steps: [{ open: 'x' }] }] }, code);
  assert.deepEqual([a.tests, a.otherTests, a.otherFiles, missing(a), a.unused], [1, 1, 1, ['lib/cart.ts:2'], []]);
});

test('which test is meant: names of a language whole, titles also with what is before them, variables as what they stand for', () => {
  for (const [said, found] of [['adds products', 'adds products'], ['Cart › adds products', 'adds products'], ['Adds  Products!', 'adds products'], ['CartTest.addsProducts', 'addsProducts'], ['tests/test_cart.py::TestCart::test_adds', 'test_adds'], ['test_adds[maya]', 'test_adds'], ['refuses ${name}', 'refuses ${user.name}'], ['refuses a locked user', 'refuses ${name}'], ['login: refuses a locked user', 'refuses ${name}'], ['adds 3 to the cart', 'adds %s to the cart']]) assert.equal(meansTest(said, found), true, `${said} / ${found}`);
  for (const [said, found] of [['test_login_fails', 'test_login'], ['test_login', 'test_login_fails'], ['removes products', 'adds products'], ['adds', 'adds products'], ['accepts a locked user', 'refuses ${name}'], ['a locked user', '${name}']]) assert.equal(meansTest(said, found), false, `${said} / ${found}`);
  // A title that is only variables is whatever is said of this file and of no other test in it.
  const loop = "for (const c of cases) {\n  test(`${c.name}`, async () => {\n    expect(1).toBe(1);\n  });\n}\ntest('plain', () => {});";
  const a = look(loop, [T('a locked user', [{ check: 'text', on: {}, is: 1, src: 'a.spec.ts:3' }]), T('plain', [{ open: 'x' }])]);
  assert.deepEqual([a.missingTests, missing(a)], [[], []]);
});

test('words the code does not have, and passwords it does', () => {
  const words = wordsOfTexts(["const L = { badge: '[data-test=badge]' }; expect(x).toHaveText('Thank you')", '{"user":"maya"}']);
  const d = (steps) => notInCode({ pieces: [], tests: [{ id: 't', steps }] }, words).map(x => x.word);
  assert.deepEqual(d([{ check: 'text', on: { css: '[data-test=badge]' }, is: 'Thank you' }, { check: 'text', on: { role: 'button', name: 'badge' }, is: '{{ORDER}}' }, { type: 'anything', into: { css: '#badge' } }]), []);
  assert.deepEqual(d([{ check: 'text', on: { css: '#sidebar' }, is: 'Thank you' }]), ['sidebar']); assert.deepEqual(d([{ check: 'text', on: { css: '#sidebar' }, is: 'x', note: 'the id is made from the name' }]), []);
  const values = secretValues(["const password = 'hunter2';\ncy.get(login.passwd).type('s3cret!');\npasswordField.sendKeys(\"abc12345\");\nconst passwordInput = '[data-test=password]'; export const passwd = '#password';", 'PASSWORD=topsecret1\ninvalid_password: Marks tests about wrong ones\njsonwebtoken=8.5.1\n']);
  assert.deepEqual([...values].sort(), ['abc12345', 'hunter2', 's3cret!', 'topsecret1']);
  assert.deepEqual([...secretValues([`{${'"a":1,'.repeat(400)}"password":"hunter2",${'"b":2,'.repeat(400)}}`])], ['hunter2'], 'in a file that is one long line');
  // Long names, a text inside a text, a backslash at the end.
  const long = `${'a'.repeat(120)}Password${'b'.repeat(120)}`;
  for (const [line, v] of [[`${long}: 'hunter22'`, 'hunter22'], [`body: '{"password":"hunter23"}'`, 'hunter23'], ['string password = @"C:\\hunter\\";', 'C:\\hunter\\'], [`const password = 'a\\'b1234'`, "a\\'b1234"]]) assert.ok(secretValues([line]).has(v), `${line.slice(0, 60)} ${[...secretValues([line])]}`);
  // Texts that would make a careless pattern try again and again: the time grows with the text, not
  // faster. Measured as growth (four times the text, at most about four times the time), so that a
  // computer that is busy with something else does not fail it; each the quickest of three tries.
  const slow = [(n) => `x = "${'pass'.repeat(n * 8)}"`, (n) => `password = "${'\\'.repeat(n * 6)}`, (n) => 'pass-'.repeat(n * 3), (n) => 'password="\\u0061'.repeat(n), (n) => 'password: '.repeat(n * 3), (n) => `${'a.type('.repeat(n * 5)}`];
  for (const [i, make] of slow.entries()) {
    const small = make(1000), large = make(4000), took = (text) => { const t0 = performance.now(); secretValues([text]); return performance.now() - t0; };
    const [a, b] = [[], []];
    for (let k = 0; k < 3; k++) { a.push(took(small)); b.push(took(large)); }
    const [ta, tb] = [Math.min(...a), Math.min(...b)];
    assert.ok(tb < 9 * Math.max(ta, 2), `text ${i}: ${ta.toFixed(1)} ms for ${small.length} characters, ${tb.toFixed(1)} ms for four times as many`);
  }
  const leak = (steps) => leaksOf({ settings: [], pieces: [], notConverted: [], tests: [{ id: 't', steps }] }, values);
  assert.deepEqual(leak([{ type: 'hunter2', into: { css: '#x' } }]), ['test t']); assert.deepEqual(leak([{ click: { css: '#x' }, note: 'signs in with hunter2' }]), ['test t']);
  assert.deepEqual(leak([{ type: 'hunter2', into: { css: '#x' }, wrongOnPurpose: true }, { type: '{{PASSWORD}}', into: { css: '#x' } }, { click: { css: '#hunter2' } }]), []);
});

test('a call that sends a password wrong on purpose lets through its body\'s own passwords and nothing else of it', () => {
  const values = secretValues(["const wrongPassword = 'tooshort1';\nconst apiToken = 'realtoken99';"]);
  const doc = (step) => ({ settings: [], pieces: [], notConverted: [], tests: [{ id: 't', steps: [step] }] });
  const call = (inCall, more = {}) => ({ call: { method: 'POST', url: '{{BASE_URL}}/api/users/change-password', body: { newPassword: 'tooshort1' }, ...inCall }, status: 400, wrongOnPurpose: true, ...more });
  assert.deepEqual(leaksOf(doc(call({})), values), []);
  assert.deepEqual(leaksOf(doc({ ...call({}), wrongOnPurpose: undefined }), values), ['test t']);
  // The checker of 2026-12-04 passes the whole step by its flag: this one is what still finds the rest.
  for (const s of [call({ headers: { 'X-Other': 'realtoken99' } }), call({ url: '{{BASE_URL}}/api?key=realtoken99' }), call({ body: { newPassword: 'tooshort1', user: { password: 'realtoken99' } } }), call({ body: { newPassword: 'tooshort1', note: 'realtoken99' } }), call({}, { note: 'signs in with realtoken99' }), call({}, { answer: [{ at: '$.token', is: 'realtoken99' }] })]) {
    assert.deepEqual(leaksOf(doc(s), values), ['test t'], JSON.stringify(s));
    assert.deepEqual(live.leaksOf(doc(s), values), [], JSON.stringify(s));
  }
  // A "with" or a row that holds a call is no step: it is read as before (all of it said by its flag).
  assert.deepEqual(leaksOf(doc({ use: 'p', with: { wrongOnPurpose: true, call: { headers: { 'X-Other': 'realtoken99' } } } }), values), []);
});

test('an address path the code gives to a name ending in PATH, URL or ROUTE is no password; everything else the checker of 2026-12-04 asks stays', () => {
  // pw-ts-expandtesting: the address of the change-password call, kept in a name that says password.
  const code = [
    "export const CHANGE_PASSWORD_PATH = '/change-password';",
    "const routes = { resetPasswordUrl: \"/reset-password\", 'forgotPasswordRoute': `/forgot-password` };",
    "const password = 'hunter22';",
    "export const CHANGE_PASSWORD = '/new-password';",
    "const RESET_PASSWORD_PATH = '/my secret';",
    "const PASSWORD_URL = 'hunter33';",
    "const OLD_PASSWORD_PATH = '/old-password'; const oldPassword = '/old-password';",
    "const PIN_PATH = '/typed-pin'; await passwordInput.fill('/typed-pin');",
    "await page.goto(CHANGE_PASSWORD_PATH);",
  ].join('\n');
  const settings = ['TOKEN_PATH=/token-path'];
  const held = { a: '{{BASE_URL}}/api/users/change-password', b: '{{BASE_URL}}/reset-password', c: '{{BASE_URL}}/forgot-password', d: 'hunter22', e: '{{BASE_URL}}/new-password', f: '/my secret', g: 'hunter33', h: '{{BASE_URL}}/old-password', i: '{{BASE_URL}}/typed-pin', j: '{{BASE_URL}}/token-path' };
  const doc = { settings: [], pieces: [], notConverted: [], tests: Object.entries(held).map(([id, v]) => ({ id, steps: [{ open: v }] })) };
  const files = [{ path: 'tests/a.spec.ts', text: code }];
  const before = live.leaksOf(doc, live.secretValues([code, ...settings]));
  assert.deepEqual(before, Object.keys(held).map(id => `test ${id}`), 'the checker of 2026-12-04 asks each of them');
  // Only the three addresses go; a path given to another name, one with a space, one also given to a password or typed
  // into one, one written without quotes, and every real password stay.
  assert.deepEqual(leaksIn(doc, files, '', settings), before.filter(k => !['test a', 'test b', 'test c'].includes(k)));
  // The rule itself: the giving is emptied and nothing else of the text changes.
  assert.equal(withoutAddressPaths("a = 1; const CHANGE_PASSWORD_PATH = '/change-password'; b = '/x';"), "a = 1; const CHANGE_PASSWORD_PATH = ''; b = '/x';");
  const t0 = Date.now(); withoutAddressPaths(['x_path = "/' + 'a'.repeat(300000), 'pass-'.repeat(100000), 'a_path: \'/'.repeat(60000), `x = "${'pass'.repeat(250000)}"`, 'path: '.repeat(100000)].join('\n')); assert.ok(Date.now() - t0 < 4000, `${Date.now() - t0} ms`);
});

test('the lines of other languages: what acts, waits, sets up; parts and who calls them', () => {
  for (const [l, p] of [["await page.goto('/x');", 'a.ts'], ['driver.findElement(By.id("a")).click();', 'A.java'], ['self.driver.get("https://x.test")', 'a.py'], ['page.fill("#a", "x")', 'a.py'], ['Click Element    id=a', 'a.robot'], ['fill_in "Email", with: "x"', 'a.rb'], ["cy.get('#a').type('x')", 'a.js']]) assert.equal(isAction(l, p), true, l);
  for (const [l, p] of [['const x = map.get(1);', 'a.ts'], ['// await page.click()', 'a.ts'], ["cy.get('#a').clear()", 'a.js'], ['return list.fill;', 'a.ts'], ['Log    clicked', 'a.robot']]) assert.equal(isAction(l, p), false, l);
  for (const l of ['new WebDriverWait(driver, 10).until(x);', 'await page.waitForSelector("#a");', "cy.contains('Saved')", 'Wait Until Page Contains    Saved', 'await saved.waitFor();']) assert.equal(isWait(l), true, l);
  for (const l of ['cy.wait(500)', 'await page.waitForTimeout ;', '// wait.until(x)']) assert.equal(isWait(l) && !/Timeout/.test(l), false, l);
  for (const [l, k] of [["cy.request('POST', '/x')", 'something done beside the page'], ["await page.route('**/x', r => r.abort())", 'an answer put in place of the server\'s'], ["cy.intercept('GET', '/x', { fixture: 'a' })", 'an answer put in place of the server\'s'], ["cy.intercept('GET', '/x').as('x')", null], ['eyes.checkWindow()', 'a picture that is compared'], ['await page.setViewportSize({ width: 1 })', 'a setting of the browser'], ["cy.wait('@x')", 'a wait for a request']]) assert.equal(otherKind(l), k, l);
  assert.deepEqual(partsOf('a.py', 'import x\n\n@pytest.fixture\ndef cart(page):\n    yield Cart(page)\n\ndef test_a(cart):\n    cart.check()\n').map(p => `${p.kind}:${p.name.slice(0, 16)}:${p.from}-${p.to}`), ['top::1-2', 'hook:@pytest.fixture:3-3', 'helper:cart:4-6', 'test:test_a:7-9']);
  assert.deepEqual(partsOf('a.robot', '*** Test Cases ***\nAdds\n    Open Cart\n*** Keywords ***\nOpen Cart\n    Click    id=a\n').map(p => `${p.kind}:${p.name}`), ['top:', 'test:Adds', 'helper:Open Cart']);
  const files = [at('a.robot', '*** Test Cases ***\nAdds\n    Open cart\n'), at('k.resource', '*** Keywords ***\nOpen Cart\n    Element Should Be Visible    id=a\n')];
  const calls = callsOf(files); assert.deepEqual([...calls.reach('a.robot', calls.parts.get('a.robot').find(p => p.kind === 'test')).keys()], ['k.resource:2']);
  assert.equal(statementAt(['await expect(', '  page.locator("#a"),', ').toHaveText("x");', 'next();'], 0, 'a.ts'), 'await expect( page.locator("#a"), ).toHaveText("x");');
  assert.equal(statementAt(["cy.get('#a')", "  .should('be.visible')", "  .and('contain', 'x');"], 1, 'a.js'), ".should('be.visible')");
});

test('what Cypress only looks for has to be there: a check of its own', () => {
  const code = (...own) => `it('one', () => {\n  cy.visit('/');\n${own.map(l => `  ${l}`).join('\n')}\n});`;
  const open = { open: '/', src: 'a.spec.ts:2' };
  const all = (a) => [...a.missingAssertions, ...a.missingOthers];
  const missing = (lines, steps = []) => all(look(code(...lines), [{ from: [{ file: 'a.spec.ts', test: 'one' }], steps: [open, ...steps] }])).map(m => m.line);
  for (const l of ["cy.contains('Saved');", "cy.contains('.a', /saved/i)", "cy.get('.title').contains('Products');", "cy.get('.a').find('.b').first().contains(`x`)", "cy.getBySel('list').contains('Maya');", "cy.findByText('Saved');", "cy.contains('a (b) // c');"]) assert.deepEqual(missing([l, "cy.get('#a').click();", "cy.get('#b').should('be.visible');"], [{ click: { css: '#a' }, src: 'a.spec.ts:4' }, { check: 'shown', on: { css: '#b' }, src: 'a.spec.ts:5' }]), [3], l);
  // Over several lines it is the line that looks.
  assert.deepEqual(missing(["cy.get('.title')", "  // which one", "  .first()", "  .contains('Products');", "cy.get('#b').should('be.visible');"], [{ check: 'shown', on: { css: '#b' }, src: 'a.spec.ts:7' }]), [6]);
  // Said by a check, and not by one that has lost the text.
  const one = (step) => look(code("cy.get('.title').contains('Products');"), [{ from: [{ file: 'a.spec.ts', test: 'one' }], steps: [open, { ...step, src: 'a.spec.ts:3' }] }]);
  for (const on of [{ text: 'Products', in: { css: '.title' } }, { css: '.title', hasText: 'Products' }]) for (const s of [{ check: 'count', on, atLeast: 1 }, { check: 'shown', on }, { check: 'text', on: { css: '.title' }, contains: 'Products' }]) { const a = one(s); assert.deepEqual([all(a), a.differs], [[], []], JSON.stringify(s)); }
  assert.equal(one({ check: 'count', on: { css: '.title' }, atLeast: 1 }).differs.length, 1); assert.equal(one({ check: 'notShown', on: { text: 'Products', in: { css: '.title' } } }).differs.length, 1);
  // The last thing a test looks for, also without a text.
  for (const l of ["cy.get('.success');", "cy.get('#a').find('.b');"]) assert.deepEqual(missing([l]), [3], l);
  // No such statement: something is done with it, it is handed on, or it is no look at the page.
  for (const l of ["cy.get('.a').click();", "cy.contains('Saved').click();", "cy.contains('x').as('row');", "const saved = () => cy.contains('Saved');", "cy.get('@row').contains('x');", "cy.get('.a').contains('x').then((t) => t);", "cy.log('contains(x)');", "list.contains('x');", "// cy.contains('x');"]) assert.deepEqual(missing([l, "cy.get('#b').should('be.visible');"], [{ check: 'shown', on: { css: '#b' }, src: 'a.spec.ts:4' }, ...(/click/.test(l) ? [{ click: { css: '.a', text: 'Saved' }, src: 'a.spec.ts:3' }] : [])]).filter(n => n === 3 && !/then|@row/.test(l)), [], l);
  for (const l of [["cy.contains('Saved')", "  .click();"], ["const row =", "  cy.contains('Saved');"], ["open(", "  cy.contains('Saved')", ");"], ["elements = {", "  title: () =>", "    cy.contains('Saved')", "}"]]) assert.deepEqual(missing([...l, "cy.get('#b').should('be.visible');"], [{ check: 'shown', on: { css: '#b' }, src: `a.spec.ts:${3 + l.length}` }, { click: { text: 'Saved' }, src: ['a.spec.ts:3', 'a.spec.ts:4'] }]), [], l.join(' '));
  // In a helper too, but not what a command gives to those who call it.
  const helper = (text) => all(look([at('cypress/e2e/a.cy.js', "it('one', () => {\n  cy.seen();\n  cy.get('#b').should('be.visible');\n});"), at('cypress/support/commands.js', text)], [{ from: [{ file: 'cypress/e2e/a.cy.js', test: 'one' }], steps: [{ check: 'shown', on: { css: '#b' }, src: 'cypress/e2e/a.cy.js:3' }] }])).map(m => `${m.file}:${m.line}`);
  assert.deepEqual(helper("Cypress.Commands.add('seen', () => {\n  cy.contains('Saved');\n  cy.get('.menu');\n});"), ['cypress/support/commands.js:2']);
  assert.deepEqual(helper("Cypress.Commands.add('seen', () => {\n  cy.get('.menu').contains('Saved');\n});"), []);
  // However long the lines are.
  const t0 = Date.now(); for (const l of [`cy.get(${'('.repeat(400)})`, `cy${'.get(x)'.repeat(80)}`, `cy.contains(${'/a'.repeat(250)})`, 'cy.'.repeat(200), "cy.get('" + '\\'.repeat(500)]) onlyLooks([...Array(50)].map(() => `.${l}`).concat(l), 50); assert.ok(Date.now() - t0 < 1500, `${Date.now() - t0} ms`);
});

test('a check of a request is about the one its line waits for', () => {
  const how = (file, own, step, more = []) => look([at('cypress/e2e/a.cy.js', file), ...more], [{ from: [{ file: 'cypress/e2e/a.cy.js', test: 'one' }], steps: [{ click: { css: '#a' }, src: `cypress/e2e/a.cy.js:${own - 1}` }, ...[].concat(step).map(s => ({ ...s, src: s.src ?? `cypress/e2e/a.cy.js:${own}` }))] }], { settings: [{ name: 'API_URL', value: 'https://api.shop.test' }, { name: 'BASE_URL', value: 'https://shop.test' }] }).differs.filter(d => d.at === `cypress/e2e/a.cy.js:${own}`).map(d => d.how);
  const file = (intercept, wait = "cy.wait('@x');") => `const api = \`\${Cypress.env('api')}/graphql\`;\nit('one', () => {\n  ${intercept}\n  cy.get('#a').click();\n  ${wait}\n});`;
  const req = (address, method = 'POST') => ({ check: 'request', ...(method ? { method } : {}), address });
  for (const [intercept, good, bad] of [
    ["cy.intercept('POST', '/login').as('x');", [req('/login'), req('{{BASE_URL}}/login')], [req('**/login'), req('/login*'), req('/v2/login'), req('login'), req('/login', null), req('/login', 'GET')]],
    ["cy.intercept('/users/*').as('x');", [req('/users/*', null), req('/users/*', 'GET')], [req('/users/**', null), req('/users*', null)]],
    ["cy.intercept({ method: 'PUT', url: '/cart' }).as('x');", [req('/cart', 'PUT')], [req('/cart', 'POST'), req('**/cart', 'PUT')]],
    ["cy.intercept('GET', '**/api/x*').as('x');", [req('**/api/x*', 'GET')], [req('/api/x*', 'GET')]],
    ["cy.intercept('POST', api, (req) => { req.alias = 'x'; });", [req('{{API_URL}}/graphql'), req('https://api.shop.test/graphql')], [req('**/graphql'), req('/graphql'), req('{{API_URL}}/graph')]],
    ["cy.intercept('GET', `/orders/${id}/lines`).as('x');", [req('/orders/*/lines', 'GET'), req('/orders/${id}/lines', 'GET')], [req('/orders/*', 'GET'), req('/x/orders/1/lines', 'GET')]],
  ]) { for (const s of good) assert.deepEqual(how(file(intercept), 5, s), [], `${intercept} ${JSON.stringify(s)}`); for (const s of bad) assert.equal(how(file(intercept), 5, s).length, 1, `${intercept} ${JSON.stringify(s)}`); }
  // Over several lines, in another file, two with one name, and what cannot be read.
  assert.equal(how("it('one', () => {\n  cy.intercept(\n    'POST',\n    '/login',\n  )\n    .as('x');\n  cy.get('#a').click();\n  cy.wait('@x');\n});", 8, req('**/login')).length, 1);
  assert.equal(how(file('cy.seed();'), 5, req('**/login'), [at('cypress/support/commands.js', "beforeEach(() => {\n  cy.intercept('POST', '/login').as('x');\n});")]).length, 1);
  for (const a of ['/a', '/b']) assert.deepEqual(how(file("cy.intercept('GET', '/a').as('x'); cy.log(1);\n  cy.intercept('GET', '/b').as('x');"), 6, req(a, 'GET')), [], a);
  for (const i of ["cy.intercept('GET', /users/).as('x');", "cy.intercept('GET', where()).as('x');", "cy.intercept({ url: '/a', query: { b: '1' } }).as('x');", "cy.intercept('GET', '/a').as('other');", "// cy.intercept('POST', '/login').as('x');"]) assert.deepEqual(how(file(i), 5, req('**/anything', 'GET')), [], i);
  // What is checked of the answer is checked of that request, and both of two are asked for.
  assert.equal(how(file("cy.intercept('PATCH', '/users/*').as('x');", "cy.wait('@x').its('response.statusCode').should('eq', 204);"), 5, { ...req('**/users/*', 'PATCH'), status: 204 }).length, 1);
  assert.deepEqual(how(file("cy.intercept('PATCH', '/users/*').as('x');", "cy.wait('@x').its('response.statusCode').should('eq', 204);"), 5, { ...req('/users/*', 'PATCH'), status: 204 }), []);
  const two = "cy.intercept('GET', '/a').as('x');\n  cy.intercept('GET', '/b').as('y');";
  assert.deepEqual(how(file(two, "cy.wait(['@x', '@y']);"), 6, [req('/a', 'GET'), req('/b', 'GET')]), []); assert.equal(how(file(two, "cy.wait(['@x', '@y']);"), 6, [req('/a', 'GET')]).length, 1);
  // Cited by something else.
  assert.match(how(file("cy.intercept('POST', '/login').as('x');"), 5, { check: 'shown', on: { css: '#a' } })[0], /no check "request"/);
  // Playwright, in both its ways.
  const pw = (line, step) => look(`test('one', async () => {\n  ${line}\n});`, [{ from: [{ file: 'a.spec.ts', test: 'one' }], steps: [{ ...step, src: 'a.spec.ts:2' }] }]).differs.map(d => d.how);
  for (const [line, good, bad] of [["const r = page.waitForResponse('**/api/orders');", '**/api/orders', '**/api/orders*'], ["const r = page.waitForResponse(r => r.url().includes('/api/orders') && r.status() === 200);", '**/api/orders*', '**/api/**'], ["with page.expect_response(lambda r: '/api/orders' in r.url) as r:", '**/api/orders', '/api/cart']]) { assert.deepEqual(pw(line, req(good, null)), [], line); assert.equal(pw(line, req(bad, null)).length, 1, line); }
  assert.deepEqual(pw("const r = page.waitForResponse(r => r.url().includes('/a') || r.url().includes('/b'));", req('/b', null)), []);
});

test('a second cy.wait whose answer is read says which answer it reads', () => {
  const code = "it('one', () => {\n  cy.intercept('GET', '/notifications*').as('n');\n  cy.visit('/');\n  cy.wait('@n');\n  cy.get('#like').click();\n  cy.wait('@n').its('response.body.results').its('length').as('count');\n});";
  const req = (line, more = {}) => ({ check: 'request', method: 'GET', address: '/notifications*', src: `a.cy.js:${line}`, ...more });
  const kept = { remember: [{ name: 'COUNT', at: '$.results.length' }] };
  const told = (second, { framework = 'cypress', first = req(4) } = {}) => look([at('a.cy.js', code)], [{ from: [{ file: 'a.cy.js', test: 'one' }], steps: [{ open: 'https://x.test/', src: 'a.cy.js:3' }, first, { click: { css: '#like' }, src: 'a.cy.js:5' }, second] }], { source: { framework } })
    .differs.filter(d => /waits for this request again/.test(d.how)).map(d => `${d.at}${d.note ? ' said' : ''}`);
  assert.deepEqual(told(req(6, kept)), ['a.cy.js:6'], 'the evidence: the count of the first answer would be kept');
  assert.deepEqual(told(req(6, { answer: [{ at: '$.results', count: 2 }] })), ['a.cy.js:6']);
  assert.deepEqual(told(req(6, { ...kept, nth: 'next' })), []);
  assert.deepEqual(told(req(6, { ...kept, note: 'the first answer is the one the code compares later' })), ['a.cy.js:6 said']);
  // Nothing read of the answer, the first wait, a second check of one answer, a count, another framework: nothing to say.
  assert.deepEqual(told(req(6)), []); assert.deepEqual(told(req(6, { address: '/other', ...kept })), []);
  assert.deepEqual(told(req(6, { ...kept, same: true })), []); assert.deepEqual(told(req(6, { ...kept, times: 1 })), []);
  assert.deepEqual(told(req(6, kept), { framework: 'playwright' }), []);
  // Where "next" may not be written (a wait for it in a group), it is not asked for.
  assert.deepEqual(told(req(6, kept), { first: { ifShown: { css: '#bell' }, steps: [req(4)] } }), []);
});

test('what the code does only under a condition is not done always without a word', () => {
  const code = "const login = (who) => {\n  cy.location('pathname').then((p) => {\n    if (p !== '/signin') {\n      cy.visit('/signin');\n    }\n  });\n  cy.get('#user').type(who);\n  if (who === 'a') cy.get('#keep').check();\n};\nit('one', () => {\n  login('a');\n});";
  const how = (first, keep) => look([at('a.cy.js', code)], [{ from: [{ file: 'a.cy.js', test: 'one' }], steps: [first, { type: 'a', into: { css: '#user' }, src: 'a.cy.js:7' }, keep] }]).differs.filter(d => /only under a condition/.test(d.how)).map(d => `${d.at}${d.note ? ' said' : ''}`);
  const open = { open: '/signin', src: 'a.cy.js:4' }, keep = { tick: { css: '#keep' }, src: 'a.cy.js:8' }, note = 'the test always gives that';
  assert.deepEqual(how(open, keep), ['a.cy.js:4', 'a.cy.js:8']);
  assert.deepEqual(how({ ...open, note }, { ...keep, note }), []);
  assert.deepEqual(how({ ifNotShown: { css: '#user' }, steps: [open], src: 'a.cy.js:3' }, { ...keep, optional: true }), []);
  // A loop, a block that tries, a step of a person are no conditions.
  const free = "test('one', async () => {\n  for (const p of list) {\n    await page.click('#a');\n  }\n  try {\n    await page.click('#b');\n  } finally {\n    await page.click('#c');\n  }\n  await test.step('if it works', async () => {\n    await page.click('#d');\n  });\n});";
  assert.deepEqual(look(free, [{ from: [{ file: 'a.spec.ts', test: 'one' }], steps: [['#a', 3], ['#b', 6], ['#c', 8], ['#d', 11]].map(([css, n]) => ({ click: { css }, src: `a.spec.ts:${n}` })) }]).differs.filter(d => /condition/.test(d.how)), []);
});

test('a line that is not in the code was made up', () => {
  const d = doc(); d.tests[0].steps.push({ check: 'shown', src: ['tests/cart.spec.ts:400', 'tests/nope.ts:1'] });
  assert.deepEqual(accountFor(d, files).unknownLines, ['tests/cart.spec.ts:400 (the file has 9 lines)', 'tests/nope.ts:1 (there is no such file)']);
  // The data beside the code may be cited too.
  d.tests[0].steps.push({ type: 'x', src: ['fixtures/users.json:4', 'users.json:40'] });
  assert.deepEqual(accountFor(d, files, [['e2e/fixtures/users.json', 12]]).unknownLines.filter(u => /users/.test(u)), ['users.json:40 (the file has 12 lines)']);
});

test('paths and titles may be written a little differently', () => {
  const d = doc({ tests: [{ from: [{ file: './cart.spec.ts', test: 'Adds' }], steps: [{ check: 'text', src: 'cart.spec.ts:4' }] }] });
  assert.deepEqual(accountFor(d, files).missingTests, []);
  const loop = [{ path: 'a.spec.ts', text: 'for (const p of P) {\n  test(`adds ${p.name} to the cart`, () => {});\n}' }];
  assert.deepEqual(accountFor({ tests: [{ from: [{ file: 'a.spec.ts', test: 'adds ${p.name} to the cart' }], steps: [] }], pieces: [], notConverted: [] }, loop).missingTests, []);
});

test('only code is read, and not what was built or installed', () => {
  for (const f of ['node_modules', 'target', '.git', 'dist', 'playwright-report', 'replayable-migration']) assert.ok(SKIPPED_FOLDER.test(f), f);
  for (const f of ['tests', 'src', 'e2e', 'distribution']) assert.ok(!SKIPPED_FOLDER.test(f), f);
  for (const f of ['a.ts', 'A.java', 'a.py', 'a.robot', 'a.feature']) assert.ok(CODE_FILE.test(f), f);
  for (const f of ['a.json', 'a.md', 'a.lock']) assert.ok(!CODE_FILE.test(f), f);
});

test('what the checker writes into the file: numbers, what is missing, and which file it was', () => {
  const a = accountOf(accountFor(doc({ notConverted: [], pieces: [] }), files), 'abc', { checks: 1 });
  assert.deepEqual({ ...a, missing: a.missing.length, differs: a.differs.length }, { of: 'abc', kit: KIT, habits: HABITS, files: 2, testFiles: 1, tests: 2, converted: 1, leftOut: 0, assertions: 3, checked: 1, leftOutLines: 0, missingTests: 1, missingAssertions: 1, missingActions: 0, missingOthers: 0, missingValues: 0, unknownLines: 0, crowded: 0, looser: 0, explained: 0, otherTests: 0, otherFiles: 0, unused: 0, untied: 0, untiedAt: [], missing: 2, differs: 0, checks: 1 });
  assert.deepEqual(a.missing, ['tests/cart.spec.ts:6 test “snapshot”', 'src/cart.ts:3 an assertion'], 'places, and no line of the code');
  const weak = accountOf(look("test('one', () => {\n  expect(a).toHaveText('My secret text');\n});", [T('one', [{ check: 'text', on: {}, is: 'other', src: 'a.spec.ts:2', note: 'the text is another one here' }])]), 'x');
  assert.deepEqual(weak.differs, [{ at: 'a.spec.ts:2', how: 'the code names a value, the check a value', note: 'the text is another one here' }], 'what the code says does not travel');
});

test('a large suite is accounted for quickly', () => {
  const big = Array.from({ length: 400 }, (_, f) => ({ path: `t/f${f}.spec.ts`, text: Array.from({ length: 30 }, (_, i) => `test('t${f}-${i}', () => {\n  expect(x).toBe(${i});\n});`).join('\n') }));
  const d = { pieces: [], notConverted: [], tests: big.flatMap((f, k) => Array.from({ length: 30 }, (_, i) => ({ from: [{ file: f.path, test: `t${k}-${i}` }], steps: [{ check: 'shown', src: `${f.path}:${i * 3 + 2}` }] }))) };
  // Each reading within 8 s; the account runs both (this one and the live checker's), so twice that.
  // A build machine shared with others takes two to three times as long, and not the same from day to day.
  const limit = process.env.CI ? 20000 : 8000;
  const t0 = Date.now(); accountAlone(d, big); const alone = Date.now() - t0;
  const t = Date.now(); const a = accountFor(d, big);
  assert.deepEqual([a.tests, a.converted, a.missingTests.length, a.missingAssertions.length], [12000, 12000, 0, 0]);
  assert.ok(alone < limit, `alone: ${alone} ms`); assert.ok(Date.now() - t < 2 * limit, `both: ${Date.now() - t} ms`);
});


// ── What a step does beside its line ─────────────────────────────────────────
const said = (a) => a.differs.map(d => `${d.at} ${d.how}`);

test('a picture may not let more of it differ than the code does: its number on the line, or in a function the line calls', () => {
  // As sel-py-saucedemo has it (round 2026-12-04): the test calls a fixture, the fixture a helper whose
  // threshold=0.02 is the share of the picture that may change.
  const visual = [
    at('tests/visual/test_visual_regression.py', 'import pytest\nfrom visual.visual_utils import BASELINES, capture_screenshot, compare_screenshots\n\n\n@pytest.fixture\ndef check_visual(driver, request):\n    def _check(name):\n        baseline = BASELINES / f"{name}.png"\n        current = capture_screenshot(driver, name, baseline)\n        assert compare_screenshots(baseline, current), f"{name} differs from baseline"\n    return _check\n\n\ndef test_inventory_page(driver, check_visual):\n    driver.get("https://www.saucedemo.com/inventory.html")\n    check_visual("inventory_page")\n'),
    at('visual/visual_utils.py', 'from PIL import Image, ImageChops\n\ndef capture_screenshot(driver, name, baseline=None):\n    png = driver.execute_cdp_cmd("Page.captureScreenshot", {"captureBeyondViewport": True})["data"]\n    return png\n\n\ndef compare_screenshots(baseline_path, current_path, threshold=0.02):\n    a = Image.open(baseline_path)\n    return a.histogram()[255] <= threshold\n'),
  ];
  const F = 'tests/visual/test_visual_regression.py';
  const inventory = (picture) => [{ id: 'inv', from: [{ file: F, test: 'test_inventory_page' }], steps: [{ open: 'https://www.saucedemo.com/inventory.html', src: `${F}:15` }, { check: 'looksSame', whole: true, ...picture }] }];
  const told = (a) => said(a).filter(x => /mayDiffer/.test(x));
  assert.deepEqual(told(look(visual, inventory({ mayDiffer: { share: 0.05 }, src: `${F}:16` }))), [`${F}:16 "mayDiffer" lets 0.05 of the picture differ, the code at most 0.02`], 'two calls deep');
  assert.deepEqual(told(look(visual, inventory({ mayDiffer: { share: 0.05 }, src: [`${F}:10`, `${F}:16`] }))), [`${F}:10 "mayDiffer" lets 0.05 of the picture differ, the code at most 0.02`]);
  for (const picture of [{ mayDiffer: { share: 0.02 }, src: `${F}:16` }, { mayDiffer: { share: 0.001 }, src: [`${F}:10`, `${F}:16`] }, { src: `${F}:16` }]) assert.deepEqual(told(look(visual, inventory(picture))), [], JSON.stringify(picture));
  // A reason is read by a person.
  assert.equal(look(visual, inventory({ mayDiffer: { share: 0.05 }, src: `${F}:16`, note: 'the code counts a point only when a colour is off by 32 of 255' })).differs.find(d => /mayDiffer/.test(d.how)).note, 'the code counts a point only when a colour is off by 32 of 255');
  // Playwright: the share is maxDiffPixelRatio, not the threshold of one point beside it; a line without a number is let pass.
  const pw = (line, share) => told(look(`test('home', async ({ page }) => {\n  await page.goto('/');\n  ${line}\n});`, [T('home', [{ open: '{{BASE_URL}}/', src: 'a.spec.ts:2' }, { check: 'looksSame', mayDiffer: { share }, src: 'a.spec.ts:3' }])]));
  assert.deepEqual(pw('await expect(page).toHaveScreenshot({ maxDiffPixelRatio: 0.01, threshold: 0.2 });', 0.02), ['a.spec.ts:3 "mayDiffer" lets 0.02 of the picture differ, the code at most 0.01']);
  assert.deepEqual(pw('await expect(page).toHaveScreenshot({ maxDiffPixelRatio: 0.01, threshold: 0.2 });', 0.01), []);
  assert.deepEqual(pw('await expect(page).toHaveScreenshot();', 0.02), []);
});
const page = at('pages/login.ts', "export class Login {\n  readonly user = this.page.locator('#user-name');\n  get error(): Locator {\n    return this.page.locator('[data-test=\"error\"]');\n  }\n  async signIn(name: string) {\n    await this.user.fill(name);\n  }\n  async signInWith(name: string, password: string) {\n    await this.user.fill(name);\n  }\n}");

test('a step looks at the element of its line, also when the line only names it', () => {
  const code = [at('a.spec.ts', "test('one', async () => {\n  await expect(login.error).toHaveText('Locked');\n  await login.user.fill('maya');\n  await page.locator('#go').click();\n});"), page];
  const steps = (over = {}) => [{ check: 'text', on: { css: '[data-test="error"]' }, is: 'Locked', src: 'a.spec.ts:2', ...over.check }, { type: 'maya', into: { css: '#user-name' }, src: 'a.spec.ts:3', ...over.type }, { click: { css: '#go' }, src: 'a.spec.ts:4', ...over.click }];
  assert.deepEqual(said(look(code, [T('one', steps())])), []);
  assert.match(said(look(code, [T('one', steps({ check: { on: { css: '#user-name' } } }))]))[0], /^a\.spec\.ts:2 the step looks at “#user-name”/);
  assert.match(said(look(code, [T('one', steps({ type: { into: { css: '#password' } } }))]))[0], /^a\.spec\.ts:3 the step looks at “#password”/);
  assert.match(said(look(code, [T('one', steps({ click: { click: { css: '#cancel' } } }))]))[0], /^a\.spec\.ts:4 the step looks at “#cancel”/);
  // A text of the page is found by what the line compares with; a selector is not.
  assert.deepEqual(said(look(code, [T('one', steps({ check: { on: { css: '[data-test="error"]', hasText: 'Locked' } } }))])), []);
  // A note of one step of a line is a reason for all of them.
  assert.equal(look(code, [T('one', steps({ click: { click: { css: '#cancel' }, note: 'the button was renamed on the site' } }))]).differs[0].note, 'the button was renamed on the site');
});

test('a chain of assertions is several, and each needs its check', () => {
  const code = "it('one', () => {\n  cy.get('.badge').should('be.visible').and('have.text', '1');\n});";
  const shown = { check: 'shown', on: { css: '.badge' }, src: 'a.spec.ts:2' }, text = { check: 'text', on: { css: '.badge' }, is: '1', src: 'a.spec.ts:2' };
  assert.deepEqual(said(look(code, [T('one', [shown, text])])), []);
  assert.match(said(look(code, [T('one', [shown])]))[0], /compares it with a value/); assert.match(said(look(code, [T('one', [text])]))[0], /shown, the check is "text"/); assert.match(said(look(code, [T('one', [shown, { ...text, is: 'Products' }])]))[0], /names “1”, the check “products”/);
});

test('an action is done by a step that does it: the same thing, to the same element, with the same text', () => {
  const code = "it('one', () => {\n  cy.visit('/cart');\n  cy.get('#a').type('Maya');\n  cy.get('#b').type('Lee');\n  cy.get('#go').click();\n  cy.get('#go').should('be.disabled');\n});";
  const all = [{ open: '{{BASE_URL}}/cart', src: 'a.spec.ts:2' }, { type: 'Maya', into: { css: '#a' }, src: 'a.spec.ts:3' }, { type: 'Lee', into: { css: '#b' }, src: 'a.spec.ts:4' }, { click: { css: '#go' }, src: 'a.spec.ts:5' }, { check: 'disabled', on: { css: '#go' }, src: 'a.spec.ts:6' }];
  const change = (i, over) => look(code, [T('one', all.map((s, k) => (k === i ? { ...s, ...over } : s)))]);
  assert.deepEqual([said(change(9, {})), change(9, {}).missingActions, change(9, {}).crowded], [[], [], []]);
  assert.match(said(change(0, { open: '{{BASE_URL}}/' }))[0], /the line opens “\/cart”/); assert.match(said(change(1, { type: 'Mia' }))[0], /types “maya”, the step “Mia”/); assert.match(said(change(3, { click: undefined, hover: { css: '#go' } })).join() || '', /^$|does “click”/);
  // Cited by a step that does something else, or by no step that does anything.
  const without = (i, on) => look(code, [T('one', all.filter((_, k) => k !== i).map((s, k) => (k === on ? { ...s, src: [].concat(s.src, all[i].src) } : s)))]);
  assert.match(without(3, 3).missingActions.map(m => `${m.line} ${m.why}`).join(), /^5 cited, but by no step that does it$/); assert.match(said(without(2, 1))[0], /^a\.spec\.ts:4 (?:the line types “lee”|the step looks at)/);
  // Two clicks on one step are one click.
  const twice = "it('one', () => {\n  cy.get('#add').click();\n  cy.get('#add').click();\n});";
  assert.deepEqual(look(twice, [T('one', [{ click: { css: '#add' }, src: ['a.spec.ts:2', 'a.spec.ts:3'] }])]).crowded, [{ at: 'a.spec.ts:2', lines: 2, what: 'actions' }]);
  assert.deepEqual(look(twice, [T('one', [{ click: { css: '#add' }, src: 'a.spec.ts:2' }, { click: { css: '#add' }, src: 'a.spec.ts:3' }])]).crowded, []);
  // The option of a list that is clicked open and clicked is chosen.
  assert.deepEqual(look("it('one', () => {\n  cy.get('#sort').click();\n  cy.get('#price').click();\n});", [T('one', [{ choose: 'Price', from: { css: '#sort' }, src: ['a.spec.ts:2', 'a.spec.ts:3'] }])]).crowded, []);
  // Emptied is not typed into.
  assert.match(said(look("it('one', () => {\n  cy.get('#a').clear();\n});", [T('one', [{ type: 'x', into: { css: '#a' }, src: 'a.spec.ts:2' }])]))[0], /empties the field/);
});

test('a line every test does is asked of every test that cites it', () => {
  const code = "beforeEach(() => {\n  cy.visit('/cart');\n});\nit('one', () => {\n});\nit('two', () => {\n});";
  const open = (a) => ({ open: `{{BASE_URL}}${a}`, src: 'a.spec.ts:2' });
  assert.deepEqual(said(look(code, [T('one', [open('/cart')]), T('two', [open('/cart')])])), []); assert.match(said(look(code, [T('one', [open('/cart')]), T('two', [open('/')])]))[0], /opens “\/cart”/);
});

test('what a wait says of the page is checked; a wait for an element is not asked for', () => {
  for (const l of ['WebDriverWait(d, 10).until(EC.url_contains("cart"))', 'wait.until(ExpectedConditions.titleIs("Cart"));', "await page.waitForURL('**/cart');", 'wait.until(ExpectedConditions.invisibilityOfElementLocated(spinner));', 'Wait Until Page Contains    Saved']) assert.equal(isStateWait(l), true, l);
  for (const l of ['WebDriverWait(d, 10).until(EC.visibility_of_element_located(x))', 'await page.waitForTimeout(5)', '# wait.until(EC.url_contains("x"))']) assert.equal(isStateWait(l), false, l);
  const code = at('test_a.py', 'def test_one(driver):\n    WebDriverWait(driver, 10).until(EC.url_contains("cart.html"))\n    assert title(driver) == "Cart"\n');
  const t = (...steps) => [{ id: 'one', from: [{ file: 'test_a.py', test: 'test_one' }], steps: [{ check: 'text', on: {}, is: 'Cart', src: 'test_a.py:3' }, ...steps] }];
  const a = look([code], t()); assert.deepEqual([a.missingOthers.map(m => `${m.line} ${m.what}`), a.assertions], [['2 a wait for what the page shows'], 1]);
  for (const ok of [{ waitForAddress: '/cart.html', src: 'test_a.py:2' }, { check: 'address', contains: 'cart.html', src: 'test_a.py:2' }]) { const b = look([code], t(ok)); assert.deepEqual([b.missingOthers, said(b)], [[], []], JSON.stringify(ok)); }
  assert.match(said(look([code], t({ check: 'address', notContains: 'x', src: 'test_a.py:2' })))[0], /“cart\.html”|says "not"/);
  // An alert that is waited for is answered by a step for it.
  const alert = at('test_a.py', 'def test_one(driver):\n    WebDriverWait(driver, 10).until(EC.alert_is_present())\n    assert title(driver) == "Cart"\n');
  assert.deepEqual(look([alert], t({ dialog: 'accept', src: 'test_a.py:2' })).missingOthers, []);
});

test('several things in one Python assert, and the path of the address', () => {
  const py = at('test_a.py', 'def test_one(driver):\n    assert "inventory" in driver.current_url and "Products" in title(driver)\n');
  const t = (...steps) => [{ id: 'one', from: [{ file: 'test_a.py', test: 'test_one' }], steps: steps.map(s => ({ ...s, src: 'test_a.py:2' })) }];
  assert.deepEqual(said(look([py], t({ check: 'address', contains: 'inventory' }, { check: 'text', on: {}, contains: 'Products' }))), []); assert.match(said(look([py], t({ check: 'address', contains: 'inventory' })))[0], /“products”/);
  const code = "it('one', () => {\n  cy.location('pathname').should('include', '/cart');\n});";
  const c = (s) => said(look(code, [T('one', [{ ...s, src: 'a.spec.ts:2' }])]));
  assert.deepEqual(c({ check: 'address', part: 'path', contains: '/cart' }), []); assert.match(c({ check: 'address', contains: '/cart' })[0], /the path alone: add "part": "path"/); assert.match(c({ check: 'text', on: {}, contains: '/cart' })[0], /the page's address/);
});

test('steps come in the order of their lines; a loop may come back', () => {
  const code = "it('one', () => {\n  cy.get('#a').click();\n  cy.get('#b').should('be.visible');\n  cy.get('#c').click();\n});";
  const [a, b, c] = [{ click: { css: '#a' }, src: 'a.spec.ts:2' }, { check: 'shown', on: { css: '#b' }, src: 'a.spec.ts:3' }, { click: { css: '#c' }, src: 'a.spec.ts:4' }];
  assert.deepEqual(said(look(code, [T('one', [a, b, c])])), []); assert.deepEqual(said(look(code, [T('one', [a, b, c, a, b, c])])), [], 'a loop that was written out');
  assert.match(said(look(code, [T('one', [b, a, c])]))[0], /^a\.spec\.ts:2 its step comes after the one for line 3/);
});

test('what runs only if something is on the page stands for a condition of the code', () => {
  const plain = "it('one', () => {\n  cy.get('#b').should('be.visible');\n});", branch = "it('one', async () => {\n  if (await banner.isVisible()) {\n    await expect(page.locator('#b')).toBeVisible();\n  }\n});";
  const check = (src) => ({ check: 'shown', on: { css: '#b' }, src });
  const group = (src, more = {}) => ({ ifShown: { css: '#b' }, steps: [check(src)], ...more });
  assert.ok(said(look(plain, [T('one', [group('a.spec.ts:2')])])).some(d => /only if something is on the page, and the code has no condition/.test(d)));
  assert.deepEqual(said(look(branch, [T('one', [group('a.spec.ts:3')])])).filter(d => /condition/.test(d)), []);
  assert.match(said(look("it('one', async () => {\n  await page.locator('#b').click();\n});", [T('one', [{ click: { css: '#b' }, optional: true, src: 'a.spec.ts:2' }])])).join(), /may be left out when its element is not there/);
  assert.deepEqual(said(look("it('one', async () => {\n  await page.locator('#b').click().catch(() => {});\n});", [T('one', [{ click: { css: '#b' }, optional: true, src: 'a.spec.ts:2' }])])), []);
});

test('every row, every text handed to a helper and every entry of a list is in the test', () => {
  const py = at('test_a.py', '@pytest.mark.parametrize("user, message", [\n    ("maya", "Hello Maya"),\n    ("lee", "Hello Lee"),\n])\ndef test_one(page, user, message):\n    assert greet(page) == message\n');
  const t = (rows) => [{ id: 'one', from: [{ file: 'test_a.py', test: 'test_one' }], rows, steps: [{ check: 'text', on: {}, is: '${message}', src: 'test_a.py:6' }] }];
  const values = (a) => a.missingValues.map(m => `${m.line} ${m.values.join('|')}`);
  assert.deepEqual(values(look([py], t([{ user: 'maya', message: 'Hello Maya' }, { user: 'lee', message: 'Hello Lee' }]))), []); assert.deepEqual(values(look([py], t([{ user: 'maya', message: 'Hello Maya' }]))), ['1 lee|Hello Lee']);
  const call = [at('a.spec.ts', "test('one', async () => {\n  await login.signIn('maya');\n  logger.info('nothing of interest');\n});"), page];
  assert.deepEqual(values(look(call, [T('one', [{ type: 'maya', into: { css: '#user-name' }, src: 'pages/login.ts:7' }])])), []); assert.deepEqual(values(look(call, [T('one', [{ type: 'lee', into: { css: '#user-name' }, src: 'pages/login.ts:7' }])])), ['2 maya']);
  const menu = "it('one', () => {\n  const items = ['Home', 'About', 'Help'];\n  items.forEach((i) => cy.contains(i).should('be.visible'));\n});";
  assert.deepEqual(values(look(menu, [T('one', [{ forEach: ['Home', 'About', 'Help'], as: 'i', steps: [{ check: 'shown', on: { text: '${i}' }, src: 'a.spec.ts:3' }] }])])), []); assert.deepEqual(values(look(menu, [T('one', [{ check: 'shown', on: { text: 'Home' }, src: 'a.spec.ts:3' }])])), ['2 About|Help']);
  const each = "const users = ['maya', 'lee'];\nfor (const user of users) {\n  test(`signs ${user} in`, async () => {\n    await page.fill('#u', user);\n  });\n}";
  const one = (rows) => [{ id: 'one', from: [{ file: 'a.spec.ts', test: 'signs ${user} in' }], rows, steps: [{ type: '${user}', into: { css: '#u' }, src: 'a.spec.ts:4' }] }];
  assert.deepEqual(values(look(each, one([{ user: 'maya' }, { user: 'lee' }]))), []); assert.deepEqual(values(look(each, one([{ user: 'maya' }]))), ['1 lee']);
  // A password that became a secret setting is not in the file, and is not asked for; a note says why another is not.
  const secret = [at('a.spec.ts', "test('one', async () => {\n  await login.signInWith('maya', 'hunter2');\n});"), page];
  assert.deepEqual(values(look(secret, [T('one', [{ type: 'maya', into: { css: '#user-name' } }, { type: '{{PASSWORD}}', into: { css: '#p' } }])], { settings: [{ name: 'PASSWORD', secret: true }] })), []);
  assert.deepEqual(values(look([py], [{ ...t([{ user: 'maya', message: 'Hello Maya' }, { user: 'lee' }])[0], steps: [{ check: 'text', on: {}, is: '${message}', src: ['test_a.py:6', 'test_a.py:1'], note: 'the second message is never compared in the code' }] }])), []);
});

test('an answer that is left out, a false skip, a setting for two texts, a setting of the suite', () => {
  const answer = "it('one', () => {\n  cy.intercept('GET', '/x', { body: [] });\n  cy.get('#none').should('be.visible');\n});";
  const shown = { check: 'shown', on: { css: '#none' }, src: 'a.spec.ts:3' }, nc = (more) => [{ file: 'a.spec.ts', what: 'x', why: 'y', ...more }];
  assert.match(said(look(answer, [T('one', [shown])], { notConverted: nc({ line: 2 }) }))[0], /^a\.spec\.ts:2 the answer is left out and the test is not/); assert.deepEqual(said(look(answer, [T('one', [{ answer: { address: '/x', body: [] }, src: 'a.spec.ts:2' }, shown])])), []);
  const two = "it('one', () => {\n  cy.get('#a').should('be.visible');\n});\nit.skip('two', () => {\n});\nit('three', () => {\n});";
  const left = (test) => said(look(two, [T('one', [{ check: 'shown', on: { css: '#a' }, src: 'a.spec.ts:2' }])], { notConverted: ['two', 'three'].map(t => ({ file: 'a.spec.ts', test: t, what: 'the whole test', why: t === test ? 'skipped in the code' : 'it is about another site' })) }));
  assert.deepEqual(left('two'), []); assert.match(left('three')[0], /left out as skipped, and the code does not skip it/);
  const wrong = "it('one', () => {\n  cy.get('#pw').type('abc');\n  cy.get('#pw').type('wrong');\n});";
  assert.match(said(look(wrong, [T('one', [2, 3].map(n => ({ type: '{{WRONG}}', into: { css: '#pw' }, src: `a.spec.ts:${n}` })))], { settings: [{ name: 'WRONG', secret: true }] }))[0], /\{\{WRONG\}\} is typed where the code types 2 different texts/);
  const config = [at('a.spec.ts', "test('one', async () => {\n});"), { ...at('playwright.config.ts', "export default {\n  retries: 2,\n  workers: 1,\n  use: {\n    locale: 'de-DE',\n  },\n};"), outside: false }];
  assert.deepEqual(look(config, [T('one', [{ open: 'x' }])]).missingOthers.map(m => m.line), [5, 2]);
  // "all": "settings" covers the language; how many times a failed test is tried again goes with the tests ("source.retries").
  const settings = [{ file: '*', all: 'settings', what: 'x', why: 'y' }];
  assert.deepEqual(look(config, [T('one', [{ open: 'x' }])], { notConverted: settings }).missingOthers.map(m => `${m.line} ${m.why}`), ['2 how many times a failed test is tried again: say it in "source.retries", or leave this very line out with the reason']);
  assert.deepEqual(look(config, [T('one', [{ open: 'x' }])], { notConverted: settings, source: { framework: 'playwright', retries: 2 } }).missingOthers, []);
  // A line that was left out for a test is not counted as checked.
  const gone = look("it('one', () => {\n  cy.get('#a').should('be.visible');\n});", [T('one', [{ open: 'x' }])], { notConverted: nc({ line: 2, test: 'one' }) });
  assert.deepEqual([gone.checked, gone.leftOutLines], [0, 1]);
});

test('how many times a failed test is tried again: as the code says it, for every test, a block or one test', () => {
  const settings = [{ file: '*', all: 'settings', what: 'the settings of the run', why: 'a run has its own' }];
  const P = (name, file, more = {}) => ({ id: name, from: [{ file, test: name }], steps: [{ open: '/' }], ...more });
  // (A line that differs from "source.retries" is said with the lines nothing stands for: no step stands for it.)
  const check = (code, tests, retries, { data = [], runner = [], notConverted = settings, part } = {}) => { const a = accountFor({ source: { framework: 'x', ...(retries != null ? { retries } : {}), ...(part ? { part } : {}) }, pieces: [], notConverted, tests }, code, data, runner); return [...a.missingOthers.map(m => `${m.file}:${m.line} ${/"source\.retries" says/.test(m.why || '') ? m.why.replace(/: say it in "source\.retries", or leave this very line out with the reason$/, '') : m.what}`), ...said(a)]; };
  const spec = at('a.spec.ts', "test('one', async ({ page }) => {\n  await page.goto('/');\n});");
  const one = [P('one', 'a.spec.ts')];
  // For every test: a key of the framework's settings, Cypress's runMode, either number of `CI ? 2 : 0`, more than 3 is 3.
  const cypress = (value) => [spec, at('cypress.config.ts', `export default defineConfig({\n  e2e: {\n    retries: ${value},\n  },\n});`)];
  assert.deepEqual(check(cypress('{\n      runMode: 2,\n      openMode: 0,\n    }'), one, 2), []);
  assert.deepEqual(check(cypress('{ runMode: 2, openMode: 0 }'), one, 1), ['cypress.config.ts:3 the code tries a failed test again 2 times, and "source.retries" says 1']);
  assert.deepEqual([2, 0, 3].map(n => check(cypress('process.env.CI ? 2 : 0'), one, n).length), [0, 0, 1]);
  assert.deepEqual([3, 2].map(n => check(cypress('5'), one, n)), [[], ['cypress.config.ts:3 the code tries a failed test again 5 times (here 3, the most Replayable tries), and "source.retries" says 2']]);
  assert.deepEqual(check(cypress('2'), one, null), ['cypress.config.ts:3 a setting of the browser'], 'a number nobody carried over is asked for');
  assert.deepEqual(check(cypress('2'), one, null, { notConverted: [...settings, { file: 'cypress.config.ts', line: 3, what: 'tried again twice', why: 'none of these tests runs under this configuration' }] }), [], 'or that very line is left out');
  assert.deepEqual(check(cypress('0'), one, null), [], 'nothing to carry over');
  // A command line, in the settings beside the code and in what the build server runs; a page about the code is no setting.
  const py = [at('tests/test_a.py', 'import pytest\n\n@pytest.mark.no_rerun\ndef test_one(page):\n    page.goto("/")\n\ndef test_two(page):\n    page.goto("/")\n')];
  const two = [P('test_one', 'tests/test_a.py', { retries: 0 }), P('test_two', 'tests/test_a.py')];
  const ini = [['pytest.ini', 4, '[pytest]\n; --reruns 3: never\naddopts = -n auto --reruns 2 --reruns-delay 3\n']];
  assert.deepEqual([2, 3].map(n => check(py, two, n, { data: ini })), [[], ['pytest.ini:3 the code tries a failed test again 2 times, and "source.retries" says 3']]);
  const workflow = [['.github/workflows/ci.yml', 'jobs:\n  test:\n    steps:\n      - run: |\n          pytest -n auto\n          --reruns 1 --reruns-delay 2\n']];
  const nothing = (n) => `source.retries "source.retries" says ${n}, and nothing the checker reads in the code tries a failed test again (a "retries" setting, --reruns, --retries, <RetryCount>, .retry(…))`;
  assert.deepEqual(check(py, two, 1, { runner: workflow }), []);
  assert.deepEqual(accountFor({ source: { framework: 'x' }, pieces: [], notConverted: settings, tests: two }, py, [], [['ci.yml', 'run: PASSWORD=hunter2 pytest --reruns 2\n']]).missingOthers.map(m => m.text), ['--reruns 2'], 'of what the build server runs, only the form is said');
  assert.deepEqual(check(py, two, 1, { data: [['README.md', 1, 'Run `pytest --reruns 1`.']] }), [nothing(1)]);
  assert.deepEqual(check(py, two, 1, { runner: [['AutomationExercise.Tests/nunit.runsettings', '<RunSettings>\n  <!-- <RetryCount>3</RetryCount> -->\n  <RetryCount>1</RetryCount>\n</RunSettings>']] }), []);
  assert.deepEqual(check(py, two, 1, { data: [['AutomationExercise.Tests/playwright.json', 3, '{\n  "retries": 1\n}']] }), []);
  // Words that are no number of tries: a request tried again, a line that is commented out, a key of the test data.
  const wdio = at('wdio.conf.ts', 'export const config = {\n    // Default request retries count\n    connectionRetryCount: 3,\n    // specFileRetries: 1,\n};');
  assert.deepEqual(check([...py, wdio], two, 3, { data: [['data/users.json', 1, '{ "retries": 3 }']] }), [nothing(3)]);
  assert.deepEqual(check(py, [P('test_one', 'tests/test_a.py', { retries: 2 })], null), ['tests/test_a.py:4 the file tries this test again 2 times ("retries"), and nothing the checker reads in the code says so']);
  // A test's own 0 only tries less (pytest's own markers, which the checker cannot read); its own number above it is the code's, or made up.
  assert.deepEqual(check(py, [P('test_one', 'tests/test_a.py', { retries: 3 }), P('test_two', 'tests/test_a.py')], 2, { data: ini }), ['tests/test_a.py:4 the code tries a failed test again 2 times, and this test\'s "retries" says 3']);
  // For a block: a Feature, a describe, describe.configure; for one test: its head, where it closes, pytest's flaky. A step's own .retry is none.
  const cc = at('w_test.js', "Feature('within', { retries: 3 })\n\nScenario('a', async ({ I }) => {\n  I.amOnPage('/')\n  I.seeElementInDOM('#x').retry({ retries: 10, minTimeout: 200 })\n  I.click('#y').retry(1)\n})\n\nScenario('b', async ({ I }) => {\n  I.amOnPage('/')\n}).retry(0)\n");
  const scenarios = (a, b) => [P('a', 'w_test.js', a == null ? {} : { retries: a }), P('b', 'w_test.js', b == null ? {} : { retries: b })];
  assert.deepEqual(check([cc], scenarios(3, 0), 2), []);
  assert.deepEqual(check([cc], scenarios(null, null), 2), ['w_test.js:1 the code tries the tests of this block again 3 times, and the file 2 times', 'w_test.js:11 the code tries this test again not at all, whatever the others do: give the test its own "retries"']);
  assert.deepEqual(check([cc], scenarios(3, 1), 3), ['w_test.js:11 the code tries this test again not at all, and its "retries" says 1']);
  const four = at('f_test.js', "Feature('f').retry(2)\n" + [1, 2, 3, 4].map(n => `\nScenario('s${n}', async ({ I }) => {\n  I.amOnPage('/')\n})\n`).join(''));
  assert.deepEqual(accountFor({ source: { framework: 'x' }, pieces: [], notConverted: settings, tests: [1, 2, 3, 4].map(n => P(`s${n}`, 'f_test.js')) }, [four]).differs.map(d => `${d.at} ${d.where}`), ['f_test.js:1 tests s1, s2, s3 and 1 more'], 'one line for the block, with the tests it is about');
  assert.deepEqual(accountFor({ source: { framework: 'x' }, pieces: [], notConverted: [], tests: one }, [spec], [['cypress.json', 1, '{"retries": {"runMode": 2, "openMode": 0}, "env": {"password": "hunter2"}}']]).missingOthers.map(m => m.text), ['"retries": {"runMode": 2, "openMode": 0}'], 'of a "retries" key, only the key and its value are said');
  const pw = [at('tests/r.spec.ts', "test.describe.configure({ retries: 5 });\n\ntest.describe('retries', () => {\n  test('login', async ({ page }) => {\n    await page.goto('/');\n  });\n});\n"), at('tests/o.spec.ts', "test('other', async ({ page }) => {\n  await page.goto('/');\n});\n"), at('playwright.config.ts', 'export default {\n  retries: process.env.CI ? 2 : 2,\n};')];
  assert.deepEqual(check(pw, [P('login', 'tests/r.spec.ts', { retries: 3 }), P('other', 'tests/o.spec.ts')], 2), []);
  assert.deepEqual(check(pw, [P('login', 'tests/r.spec.ts'), P('other', 'tests/o.spec.ts')], 2), ['tests/r.spec.ts:1 the code tries the tests of this block again 5 times (here 3, the most Replayable tries), and the file 2 times']);
  const cy = at('cypress/e2e/a.cy.ts', "describe('x', { retries: { runMode: 1, openMode: 0 } }, () => {\n  it('one', () => {\n    cy.visit('/');\n  });\n});\nit('two', { retries: 3 }, () => {\n  cy.visit('/');\n});\n");
  assert.deepEqual(check([cy], [P('one', 'cypress/e2e/a.cy.ts', { retries: 1 }), P('two', 'cypress/e2e/a.cy.ts', { retries: 3 })], null), []);
  assert.deepEqual(check([cy], [P('one', 'cypress/e2e/a.cy.ts'), P('two', 'cypress/e2e/a.cy.ts')], null), ['cypress/e2e/a.cy.ts:1 the code tries the tests of this block again once, and the file not at all', 'cypress/e2e/a.cy.ts:6 the code tries this test again 3 times, whatever the others do: give the test its own "retries"']);
  const flaky = at('test_f.py', 'import pytest\n\n@pytest.mark.flaky(reruns=2)\ndef test_f(page):\n    page.goto("/")\n');
  assert.deepEqual([2, 1].map(n => check([flaky], [P('test_f', 'test_f.py', { retries: n })], null).length), [0, 1]);
  // Left out for that test, with the reason: not asked.
  assert.deepEqual(check([cc], scenarios(3, null), 3, { notConverted: [...settings, { file: 'w_test.js', test: 'b', line: 11, what: 'never tried again', why: 'the scenario cleans up after the others' }] }), []);
});

test('a number of tries is read only where it is a test runner\'s, and one the checker cannot read is said in words that can be followed', () => {
  const settings = [{ file: '*', all: 'settings', what: 'the settings of the run', why: 'a run has its own' }];
  const P = (name, file, more = {}) => ({ id: name, from: [{ file, test: name }], steps: [{ open: '/' }], ...more });
  const run = (code, tests, retries, { data = [], runner = [], notConverted = settings, part } = {}) => accountFor({ source: { framework: 'x', ...(retries != null ? { retries } : {}), ...(part ? { part } : {}) }, pieces: [], notConverted, tests }, code, data, runner);
  const lines = (a) => [...a.missingOthers.map(m => `${m.file}:${m.line} ${m.why || m.what}`), ...a.differs.map(d => `${d.at} ${d.how}${d.note ? ` [${d.note}]` : ''}`)];
  // CodeceptJS's retryFailedStep tries a failed STEP again: no number of the test's tries, whatever it says.
  const scenario = at('cart_test.js', "Feature('cart');\n\nScenario('adds', ({ I }) => {\n  I.amOnPage('/');\n});\n");
  const conf = at('codecept.conf.js', "exports.config = {\n  tests: './*_test.js',\n  plugins: {\n    retryFailedStep: {\n      enabled: true,\n      retries: 2,\n    },\n  },\n};");
  for (const n of [null, 0]) assert.deepEqual(lines(run([scenario, conf], [P('adds', 'cart_test.js')], n)), [], String(n));
  assert.deepEqual(lines(run([scenario], [P('adds', 'cart_test.js')], null, { data: [['codecept.yml', 4, 'plugins:\n  retryFailedStep:\n    enabled: true\n    retries: 2\n']] })), [], 'in YAML too');
  // Where a framework keeps it, it still counts: the top, Cypress's e2e, WebdriverIO's mochaOpts, a Playwright project.
  const spec = at('a.spec.ts', "test('one', async ({ page }) => {\n  await page.goto('/');\n});");
  for (const [file, text, line] of [['wdio.conf.ts', 'export const config = {\n  mochaOpts: {\n    ui: "bdd",\n    retries: 2,\n  },\n};', 4], ['playwright.config.ts', "export default defineConfig({\n  use: { trace: 'on' },\n  projects: [\n    { name: 'chromium', retries: 2 },\n  ],\n});", 4], ['cypress.config.js', 'module.exports = defineConfig({ e2e: { retries: 2 } });', 1]]) {
    assert.deepEqual(lines(run([spec, at(file, text)], [P('one', 'a.spec.ts')], null)).map(l => l.split(' ')[0]), [`${file}:${line}`], file);
    assert.deepEqual(lines(run([spec, at(file, text)], [P('one', 'a.spec.ts')], 2)), [], file);
  }
  // pip's own --retries is no test's; a test runner's is, also handed on to a script of package.json.
  const py = [at('tests/test_a.py', 'def test_one(page):\n    page.goto("/")\n')];
  const ci = (cmd) => [['.github/workflows/ci.yml', `jobs:\n  test:\n    steps:\n      - run: ${cmd}\n      - run: pytest\n`]];
  for (const n of [null, 0]) assert.deepEqual(lines(run(py, [P('test_one', 'tests/test_a.py')], n, { runner: ci('pip install --retries 5 -r requirements.txt') })), [], String(n));
  assert.deepEqual(lines(run(py, [P('test_one', 'tests/test_a.py')], 0, { runner: ci('pytest --retries 2') })), ['.github/workflows/ci.yml:4 the code tries a failed test again 2 times, and "source.retries" says 0: say it in "source.retries", or leave this very line out with the reason']);
  assert.deepEqual(lines(run(py, [P('test_one', 'tests/test_a.py')], 2, { runner: ci('npm test -- --retries 2') })), []);
  assert.deepEqual(lines(run(py, [P('test_one', 'tests/test_a.py')], 0, { data: [['package.json', 3, '{\n  "scripts": {\n    "deps": "pip install --retries 5",\n    "e2e": "playwright test --retries=1"\n  }\n}']] })).map(l => l.split(' ')[0]), ['package.json:4']);
  // A line that differs from "source.retries" is no step's: the reason is that very line, left out.
  const both = [['pytest.ini', 2, '[pytest]\naddopts = --reruns 2\n']], baseline = ci('pytest --reruns 0 --update-snapshots');
  assert.deepEqual(lines(run(py, [P('test_one', 'tests/test_a.py')], 2, { data: both, runner: baseline })), ['.github/workflows/ci.yml:4 the code tries a failed test again not at all, and "source.retries" says 2: say it in "source.retries", or leave this very line out with the reason']);
  assert.equal(run(py, [P('test_one', 'tests/test_a.py')], 2, { data: both, runner: baseline }).differs.length, 0, 'not a step that differs');
  assert.deepEqual(lines(run(py, [P('test_one', 'tests/test_a.py')], 2, { data: both, runner: baseline, notConverted: [...settings, { file: '.github/workflows/ci.yml', line: 4, what: 'the baseline job', why: 'it only takes new pictures' }] })), []);
  // A settings file of another folder than "source.part" is not read.
  assert.deepEqual(lines(run([at('web/a.spec.ts', "test('one', async ({ page }) => {\n  await page.goto('/');\n});")], [P('one', 'web/a.spec.ts')], null, { part: 'web', data: [['mobile/playwright.json', 3, '{\n  "retries": 2\n}']] })), []);
  assert.deepEqual(lines(run([at('web/a.spec.ts', "test('one', async ({ page }) => {\n  await page.goto('/');\n});")], [P('one', 'web/a.spec.ts')], null, { part: 'web', data: [['web/playwright.json', 3, '{\n  "retries": 2\n}']] })).map(l => l.split(' ')[0]), ['web/playwright.json:2']);
  // NUnit's [Retry(3)] is read since the review of 2026-12-06: the test is run up to 3 times, so tried again twice.
  const cs = at('Tests/CartTests.cs', 'public class CartTests\n{\n    [Test]\n    [Retry(3)]\n    public void AddsToCart()\n    {\n        Assert.That(true);\n    }\n}\n');
  const nunit = (more, notConverted = settings) => lines(run([cs], [P('AddsToCart', 'Tests/CartTests.cs', more)], null, { notConverted }));
  assert.deepEqual(nunit({ retries: 2 }), [], 'as the code says it');
  assert.deepEqual(nunit({ retries: 1 }).map(l => l.replace(/^\S+ /, '')), ['the code tries this test again 2 times, and its "retries" says 1']);
  assert.deepEqual(nunit({}).map(l => l.replace(/^\S+ /, '')), ['the code tries this test again 2 times, whatever the others do: give the test its own "retries"'], 'a test tried once where the code tries it three times is told');
  assert.deepEqual(nunit({}, [...settings, { file: 'Tests/CartTests.cs', line: 4, what: 'Retry(3)', why: 'the team does not want it tried again here' }]), [], 'or that very line is left out');
  assert.deepEqual(lines(run([at('Tests/A.cs', 'public class A\n{\n    [Test, Retry(2)]\n    public void One()\n    {\n        Assert.That(true);\n    }\n}\n')], [P('One', 'Tests/A.cs', { retries: 1 })], null)), [], 'beside [Test] on one line');
  // A number of tries the checker still cannot read (TestNG's retryAnalyzer): the test's note says where the code says it.
  const ng = at('src/test/java/CartTest.java', 'public class CartTest {\n    @Test(retryAnalyzer = Retry.class)\n    public void addsToCart() {\n        driver.get("/");\n    }\n}\n');
  const testng = (more, notConverted = settings) => lines(run([ng], [P('addsToCart', 'src/test/java/CartTest.java', { retries: 2, ...more })], null, { notConverted }));
  assert.deepEqual(testng({}).map(l => l.replace(/^\S+ /, '')), ['the file tries this test again 2 times ("retries"), and nothing the checker reads in the code says so']);
  assert.deepEqual(testng({ note: 'retryAnalyzer on the test: Retry.java tries it again twice' }).map(l => l.replace(/^\S+ /, '')), ['the file tries this test again 2 times ("retries"), and nothing the checker reads in the code says so [retryAnalyzer on the test: Retry.java tries it again twice]'], 'with the reason, for a person to read');
  assert.deepEqual(testng({}, [...settings, { file: 'src/test/java/CartTest.java', line: 2, what: 'retryAnalyzer', why: 'the test has "retries" for it' }]), []);
  // Mocha's this.retries(2) in a describe: for the tests of that describe; in a test: for that test.
  const mocha = at('test/cart.spec.js', "describe('cart', function () {\n  this.retries(2);\n  it('adds', async () => {\n    await browser.url('/');\n  });\n});\n");
  assert.deepEqual(lines(run([mocha], [P('adds', 'test/cart.spec.js')], 2)), []);
  assert.deepEqual(lines(run([mocha], [P('adds', 'test/cart.spec.js')], null)).map(l => l.replace(/^\S+ /, '')), ['the code tries the tests of this block again 2 times, and the file not at all']);
  assert.deepEqual(lines(run([mocha], [P('adds', 'test/cart.spec.js')], null, { notConverted: [...settings, { file: 'test/cart.spec.js', line: 2, what: 'this.retries(2)', why: 'the site is steady now' }] })), []);
  const inTest = at('test/cart.spec.js', "describe('cart', function () {\n  it('adds', function () {\n    this.retries(3);\n    browser.url('/');\n  });\n  it('removes', function () {\n    browser.url('/');\n  });\n});\n");
  assert.deepEqual(lines(run([inTest], [P('adds', 'test/cart.spec.js', { retries: 3 }), P('removes', 'test/cart.spec.js')], null)), [], 'the one test, and not the one beside it');
  assert.deepEqual(lines(run([inTest], [P('adds', 'test/cart.spec.js'), P('removes', 'test/cart.spec.js')], null)).map(l => l.replace(/^\S+ /, '')), ['the code tries this test again 3 times, whatever the others do: give the test its own "retries"']);
});

test('the retries of Jest, cucumber-js, WebdriverIO, Maven and a pyproject list are read (review of 2026-12-06)', () => {
  const settings = [{ file: '*', all: 'settings', what: 'the settings of the run', why: 'a run has its own' }];
  const P = (name, file, more = {}) => ({ id: name, from: [{ file, test: name }], steps: [{ open: '/' }], ...more });
  const run = (code, tests, retries, { data = [], runner = [] } = {}) => { const a = accountFor({ source: { framework: 'x', ...(retries != null ? { retries } : {}) }, pieces: [], notConverted: settings, tests }, code, data, runner); return [...a.missingOthers.map(m => `${m.file}:${m.line} ${m.text}`), ...a.differs.map(d => `${d.at} ${d.how}`)]; };
  const spec = at('a.test.js', "test('one', async () => {\n  await page.goto('/');\n});");
  const one = [P('one', 'a.test.js')];
  // Jest: in a setup file for every test, in a file of tests for its tests.
  const setup = at('jest.setup.js', '// jest.retryTimes(9);\njest.retryTimes(3);\n');
  assert.deepEqual(run([spec, setup], one, null), ['jest.setup.js:2 jest.retryTimes(3)'], 'a number nobody carried over is asked for');
  assert.deepEqual(run([spec, setup], one, 3), []);
  const own = at('a.test.js', "jest.retryTimes(2);\ntest('one', async () => {\n  await page.goto('/');\n});");
  assert.deepEqual(run([own], one, 2), []);
  assert.deepEqual(run([own], one, null), ['a.test.js:1 the code tries the tests of this block again 2 times, and the file not at all']);
  // cucumber-js: its settings file, its command line; curl's --retry is not a test's.
  const feature = at('features/steps.js', "test('one', async () => {\n  await page.goto('/');\n});");
  const cucumber = at('cucumber.js', "module.exports = {\n  default: {\n    retry: 2,\n  },\n};");
  assert.deepEqual(run([spec, cucumber], one, null), ['cucumber.js:3 retry: 2']);
  assert.deepEqual(run([spec, cucumber], one, 2), []);
  assert.deepEqual(run([spec], one, null, { runner: [['ci.yml', 'steps:\n  - run: npx cucumber-js --retry 1\n  - run: curl --retry 5 https://x.test/health\n']] }), ['ci.yml:2 --retry 1']);
  assert.deepEqual(run([spec, at('helpers/api.js', 'const options = {\n  retry: 4,\n};\n')], one, null), [], 'another thing\'s "retry" is no number of tries');
  void feature;
  // WebdriverIO: specFileRetries, and cucumberOpts.retry; a "retry" elsewhere in its settings is not one.
  const wdio = (body) => at('wdio.conf.js', `exports.config = {\n${body}\n};`);
  assert.deepEqual(run([spec, wdio('  specFileRetries: 2,')], one, null), ['wdio.conf.js:2 specFileRetries: 2']);
  assert.deepEqual(run([spec, wdio('  specFileRetries: 2,')], one, 2), []);
  assert.deepEqual(run([spec, wdio('  cucumberOpts: {\n    retry: 1,\n  },')], one, null), ['wdio.conf.js:3 retry: 1']);
  assert.deepEqual(run([spec, wdio('  cucumberOpts: { timeout: 60000 },\n  services: [["sauce", { retry: 3 }]],')], one, null), []);
  // Maven: in the pom, or on the build server's command line.
  assert.deepEqual(run([spec], one, null, { data: [['pom.xml', 3, '<configuration>\n  <rerunFailingTestsCount>2</rerunFailingTestsCount>\n</configuration>']] }), ['pom.xml:2 rerunFailingTestsCount>2']);
  assert.deepEqual(run([spec], one, 1, { runner: [['ci.yml', 'run: mvn -B test -Dsurefire.rerunFailingTestsCount=1\n']] }), []);
  // pytest's addopts written as a list.
  assert.deepEqual(run([spec], one, null, { data: [['pyproject.toml', 3, '[tool.pytest.ini_options]\naddopts = ["-q", "--reruns", "2"]\n']] }), ['pyproject.toml:2 --reruns", "2']);
  assert.deepEqual(run([spec], one, 2, { data: [['pyproject.toml', 3, '[tool.pytest.ini_options]\naddopts = ["-q", "--reruns", "2"]\n']] }), []);
});

test('what names stand for, and the blocks and chains a line stands in', () => {
  const d = definitionsOf([at('p.ts', "export const L = {\n  badge: '.badge',\n};\nclass P {\n  readonly go = this.page.getByRole('button', { name: 'Go' });\n  get item(): (n: string) => Locator {\n    return (n) => this.list.locator('.item');\n  }\n  async verify(\n    l: Locator,\n  ): Promise<void> {\n    await expect(l).toBeVisible();\n  }\n}"), at('P.java', '@FindBy(id = "user-name")\nprivate WebElement userName;\nprivate By pass = By.id("password");'), at('p.py', 'class P:\n    badge_by = (By.CLASS_NAME, "cart_badge")\n'), at('r.resource', '*** Variables ***\n${SAVE}    id:save\n')], [['data/x.json', '{\n "title": ".heading"\n}']]);
  for (const [name, text] of [['badge', '.badge'], ['go', 'Go'], ['item', '.item'], ['userName', 'user-name'], ['pass', 'password'], ['badge_by', 'cart_badge'], ['SAVE', 'id:save'], ['title', '.heading']]) assert.ok((d.get(name) || []).some(x => x.text.includes(text)), name);
  assert.ok(partsOf('p.ts', "class P {\n  async verify(\n    l: Locator,\n  ): Promise<void> {\n  }\n}").some(p => p.kind === 'helper' && p.name === 'verify')); assert.equal(d.get('L'), undefined, 'an object is its members');
  assert.deepEqual(headsOf(["it('one', () => {", "  cy.get('.cart').within(() => {", '    cy', "      .get('.badge')", "      .should('be.visible');"], 4, 1), ["      .get('.badge')", '    cy', "  cy.get('.cart').within(() => {"]);
  assert.deepEqual(names('a.spec.ts', "test.each([\n  ['a', 1],\n  ['b', 2],\n])('adds %s', async () => {\n});\ntest.each`\n  a | b\n  ${1} | ${2}\n`('sums $a', () => {});"), ['4:adds %s', '9:sums $a']);
});

test('reading a large code base takes no time to speak of', () => {
  const code = Array.from({ length: 60 }, (_, f) => at(`t${f}.spec.ts`, Array.from({ length: 40 }, (_, i) => `test('t${f} ${i}', async () => {\n  await page.locator('#a${i}').fill('x${i}');\n  await expect(page.locator('#b${i}')).toHaveText('${i}');\n});`).join('\n')));
  const tests = code.flatMap((c, f) => Array.from({ length: 40 }, (_, i) => ({ id: `t${f}-${i}`, from: [{ file: c.path, test: `t${f} ${i}` }], steps: [{ type: `x${i}`, into: { css: `#a${i}` }, src: `${c.path}:${i * 4 + 2}` }, { check: 'text', on: { css: `#b${i}` }, is: String(i), src: `${c.path}:${i * 4 + 3}` }] })));
  const t = Date.now(), a = look(code, tests); assert.deepEqual([a.tests, a.checked, said(a)], [2400, 2400, []]); assert.ok(Date.now() - t < 20000, `${Date.now() - t} ms`);
  const nasty = [at('a.spec.ts', `test('one', async () => {\n${'  await expect('.repeat(200)}\n${"  const x = ['".repeat(300)}\n});\n${'a.'.repeat(20000)}\n${"('".repeat(20000)}\n${'get x(): '.repeat(5000)}`)];
  const n = Date.now(); look(nasty, [T('one', [{ check: 'text', on: { css: '#a' }, is: 'x', src: 'a.spec.ts:2' }])]); assert.ok(Date.now() - n < 8000, `${Date.now() - n} ms`);
});

test('a handler that only names a request answers nothing; a dead branch is left out as a range; what is quoted stays here', () => {
  const alias = "it('one', () => {\n  cy.intercept('POST', api, (req) => {\n    aliasQuery(req, 'Users');\n  });\n  cy.intercept('GET', '/x', (req) => {\n    req.reply({ body: [] });\n  });\n});";
  assert.deepEqual(look(alias, [T('one', [{ open: 'x' }])]).missingOthers.map(m => m.line), [5]);
  const body = (...l) => look(`it('one', () => {\n  cy.intercept('POST', api, (req) => {\n${l.map(x => `    ${x}`).join('\n')}\n  });\n});`, [T('one', [{ open: 'x' }])]).missingOthers.length;
  for (const ok of [['req.alias = "x";'], ['if (req.body.operationName === "Users") {', '  req.alias = "users";', '}'], ['const { body } = req;', 'if (body.op === "a") req.alias = "a";'], ['aliasQuery(req, "Users");', 'aliasMutation(req, "Save");', '// and no more'], ['const aliases: Record<string, string> = {', '  ListBankAccount: "gqlList",', '  Delete: "gqlDelete",', '};', '', 'const { body } = req;', 'const name = body?.operationName;', '', 'if (', '  body.hasOwnProperty("operationName") &&', '  name &&', '  aliases[name]', ') {', '  req.alias = aliases[name];', '}'], ['const { body } = req;', 'if (body.hasOwnProperty("op") && body.op === "Create") {', '  req.alias = "x";', '}']]) assert.equal(body(...ok), 0, ok.join(' '));
  for (const no of [['req.reply({});'], ['const { reply } = req;', 'reply({});'], ['answer(req);'], ['req.body.x = 1;'], ['if (x) req.reply([]);'], ['req.alias = req.reply([]);'], ['req["reply"]([]);'], ['aliasQuery(req, req.reply([]));'], ['req.continue((res) => { res.body = []; });'], ['Object.assign(req.body, {});'], ['const r = req;', 'r.reply({});'], ['const f = req.reply;', 'f({});'], ['body.x = 1;'], ['req.headers["x"] = "y";'], ['const x = { a: 1 };', 'x.a = req;', 'send(x);'], ['delete req.headers.accept;'], ['new Reply(req);'], ['req.on("response", (res) => { res.body = []; });'], ['[req].forEach(answer);']]) assert.equal(body(...no), 1, no.join(' '));
  const dead = "it('one', () => {\n  if (never) {\n    cy.get('#a').should('be.visible');\n    cy.get('#b').click();\n  }\n});";
  const a = look(dead, [T('one', [{ open: 'x' }])], { notConverted: [{ file: 'a.spec.ts', line: 2, to: 5, what: 'x', why: 'y' }] });
  assert.deepEqual([missing(a), a.missingActions, a.leftOutLines], [[], [], 1]);
  const code = "it('one', () => {\n  cy.get('#a').should('have.text', 'a “quoted” text');\n});";
  const out = accountOf(look(code, [T('one', [{ check: 'text', on: { css: '#a' }, is: 'x', src: 'a.spec.ts:2', note: 'the text is another one' }])]), 'x');
  assert.doesNotMatch(JSON.stringify(out), /quoted|text'/); assert.match(out.differs[0].how, /^the code names a value, the check a value$/);
});

test('one by its place and the text in it is not one of those with the text', () => {
  const code = "it('one', () => {\n  cy.get('li').eq(1).contains('Hat');\n});";
  const c = (on) => said(look(code, [T('one', [{ check: 'shown', on, src: 'a.spec.ts:2' }])])).filter(d => /by its place/.test(d)).length;
  assert.deepEqual([c({ css: 'li', nth: 1, hasText: 'Hat' }), c({ text: 'Hat', in: { css: 'li', nth: 1 } })], [1, 0]);
});

test('code that sorts unasked sorts by characters', () => {
  const list = (by) => ({ check: 'list', items: { css: '.name' }, sorted: 'ascending', ...(by ? { by } : {}), src: 'a.spec.ts:4' });
  const js = (sort) => `it('one', () => {\n  cy.get('.name').then(($n) => {\n    const names = [...$n].map(x => x.innerText);\n    expect(names).to.deep.equal([...names].${sort});\n  });\n});`;
  const says = (code, by) => said(look(code, [T('one', [list(by)])])).filter(d => /by characters/.test(d)).length;
  assert.deepEqual([says(js('sort()')), says(js('sort()'), 'text'), says(js('sort()'), 'characters'), says(js('sort()'), 'number'), says(js('sort((a, b) => a.localeCompare(b))')), says(js('sort((a, b) => a - b)'))], [1, 1, 0, 0, 0, 0]);
  const py = at('test_a.py', 'def test_one(page):\n    names = read(page)\n    assert names == sorted(names)\n');
  const t = (by) => [{ id: 'one', from: [{ file: 'test_a.py', test: 'test_one' }], steps: [{ ...list(by), src: 'test_a.py:3' }] }];
  assert.deepEqual([said(look([py], t())).filter(d => /by characters/.test(d)).length, said(look([py], t('characters'))).filter(d => /by characters/.test(d)).length], [1, 0]);
});

// ── Code whose tests or assertions are not written as test(…) and expect(…) ──
const FEATURE = 'Feature: Cart\n  Background:\n    Given I open the shop\n\n  Scenario: Adds a product\n    When I add "Backpack" to the cart\n    Then the badge shows 1\n\n  Scenario Outline: Adds <name>\n    When I add "<name>" to the cart\n    Then the badge shows 1\n    Examples:\n      | name |\n      | Hat  |\n';
const STEPS = "const { Given, When, Then } = require('@cucumber/cucumber');\nGiven('I open the shop', async function () {\n  await this.page.goto('/');\n});\nWhen('I add {string} to the cart', async function (name) {\n  await this.page.click(`text=${name}`);\n});\nThen('the badge shows {int}', async function (n) {\n  await expect(this.page.locator('.badge')).toHaveText(String(n));\n});\nThen(/^the cart is empty$/, async function () {\n  await expect(this.page.locator('.badge')).toHaveCount(0);\n});\n";
test('a Cucumber scenario runs the step definitions its sentences match: a check left out of one is named', () => {
  const code = [at('features/cart.feature', FEATURE), at('features/steps/cart.steps.js', STEPS)];
  const F = (name, steps) => ({ id: name, from: [{ file: 'features/cart.feature', test: name }], steps });
  const badge = (src) => ({ check: 'text', on: { css: '.badge' }, is: '1', src });
  const steps = (check) => [{ open: '/', src: 'features/steps/cart.steps.js:3' }, { click: { text: 'Backpack' }, src: 'features/steps/cart.steps.js:6' }, ...check];
  const a = look(code, [F('Adds a product', steps([])), F('Adds <name>', steps([badge(['features/cart.feature:11', 'features/steps/cart.steps.js:9'])]))]);
  assert.deepEqual([a.tests, a.assertions, a.checked], [2, 2, 0]);
  // A step definition that no sentence matches is asked of any test, as every step definition was
  // before: the checker may read a sentence or a pattern wrong.
  assert.deepEqual(missing(a), ['features/steps/cart.steps.js:9 in Adds a product', 'features/steps/cart.steps.js:12'], 'the scenario whose sentence runs it, by name');
  assert.deepEqual([a.unused, a.untied], [[], []]);
  const unrun = { file: 'features/steps/cart.steps.js', line: 12, what: 'the cart is empty', why: 'no scenario says it' };
  const whole = look(code, [F('Adds a product', steps([badge('features/steps/cart.steps.js:9')])), F('Adds <name>', steps([badge('features/steps/cart.steps.js:9')]))], { notConverted: [unrun] });
  assert.deepEqual([missing(whole), whole.checked, whole.untied], [[], 1, []]);
  // A sentence left out leaves out what its step definition does, for that scenario.
  const left = look(code, [F('Adds a product', steps([])), F('Adds <name>', steps([badge('features/steps/cart.steps.js:9')]))], { notConverted: [unrun, { file: 'features/cart.feature', line: 7, test: 'Adds a product', what: 'the badge', why: 'it counts in another way here' }] });
  assert.deepEqual([missing(left), left.checked], [[], 1]);
  // A step definition that names its function on the lines below the sentence.
  const named = [at('features/total.feature', 'Feature: Totals\n  Scenario: Three\n    Then the total is 3\n  Scenario: Four\n    Then the total is 4\n'), at('features/steps/total.steps.js', "async function seeTotal(n) {\n  await expect(this.page.locator('.total')).toHaveText(String(n));\n}\nThen(\n  'the total is {int}',\n  seeTotal,\n);\n")];
  const G = (name, steps) => ({ id: name, from: [{ file: 'features/total.feature', test: name }], steps });
  assert.deepEqual(missing(look(named, [G('Three', [{ open: '/' }]), G('Four', [{ check: 'text', on: { css: '.total' }, is: '4', src: 'features/steps/total.steps.js:2' }])])), ['features/steps/total.steps.js:2 in Three']);
  // Ruby and Python step definitions: their sentences are regular expressions and parse patterns.
  const two = 'Feature: Cart\n  Scenario: Adds\n    Then I see 1 item\n  Scenario: Adds more\n    Then I see 2 items\n';
  const count = (src) => [{ check: 'count', on: { css: '.item' }, is: 2, src }];
  const ruby = [at('features/cart.feature', two), at('features/step_definitions/cart_steps.rb', "Then /^I see (\\d+) items?$/ do |n|\n  expect(page).to have_css('.item', count: n.to_i)\nend\n")];
  assert.deepEqual(missing(look(ruby, [F('Adds', [{ open: '/' }]), F('Adds more', count('features/step_definitions/cart_steps.rb:2'))])), ['features/step_definitions/cart_steps.rb:2 in Adds']);
  const py = [at('features/cart.feature', two), at('features/steps/cart.py', "from behave import then\n\n@then('I see {n:d} item')\n@then('I see {n:d} items')\ndef see(context, n):\n    assert context.page.count('.item') == n\n")];
  assert.deepEqual(missing(look(py, [F('Adds', [{ open: '/' }]), F('Adds more', count('features/steps/cart.py:6'))])), ['features/steps/cart.py:6 in Adds']);
});

test('a CodeceptJS scenario is a test, and I.see… is an assertion: one left out is named', () => {
  const code = "Feature('Cart');\n\nScenario('adds a product', ({ I }) => {\n  I.amOnPage('/');\n  I.click('Add to cart');\n  I.see('1 item', '.badge');\n  I.seeElement('.checkout');\n  I.dontSeeInField('#qty', '0');\n});\n\nxScenario('later', ({ I }) => {});\n";
  const shown = { check: 'shown', on: { css: '.checkout' }, src: 'a.spec.ts:7' };
  const a = look(code, [T('adds a product', [{ open: '/', src: 'a.spec.ts:4' }, { click: { text: 'Add to cart' }, src: 'a.spec.ts:5' }, shown])], { notConverted: [{ file: 'a.spec.ts', test: 'later', what: 'x', why: 'skipped in the code' }] });
  assert.deepEqual([a.tests, a.assertions, a.checked], [2, 3, 1]);
  assert.deepEqual(missing(a), ['a.spec.ts:6', 'a.spec.ts:8']);
  // The step I.see is CodeceptJS's own: it does not run a helper of the code that has its name.
  const helper = at('helpers/see.js', "function see(text) {\n  expect(document.body.innerText).toContain(text);\n}\n");
  assert.deepEqual(missing(look([at('a.spec.ts', code), helper], [T('adds a product', [shown])])).filter(m => /helpers/.test(m)), []);
});

test('a page object\'s assertion after a function of its own is asked of the tests that call it', () => {
  const page = "export class CartPage {\n  async expectItems(n) {\n    const rows = () => this.page.locator('.item');\n    await rows().first().waitFor();\n    await expect(rows()).toHaveCount(n);\n  }\n}\n";
  const command = "Cypress.Commands.add('signIn', (user) => {\n  cy.session(user, () => {\n    cy.visit('/login');\n  }, {\n    validate: () => {\n      cy.get('.avatar').should('be.visible');\n    },\n  });\n  cy.get('.menu').should('exist');\n});\n";
  const code = [at('a.spec.ts', "test('one', async () => {\n  await cart.expectItems(2);\n});\nit('two', () => {\n  cy.signIn('maya');\n});\n"), at('pages/cart.page.js', page), at('support/commands.js', command)];
  const a = look(code, [T('one', [{ open: '/' }]), T('two', [{ open: '/' }])]);
  assert.deepEqual(missing(a), ['pages/cart.page.js:5', 'support/commands.js:6', 'support/commands.js:9']);
  assert.deepEqual([a.unused, a.untied], [[], []]);
  const checked = look(code, [T('one', [{ check: 'count', on: { css: '.item' }, is: 2, src: 'pages/cart.page.js:5' }]), T('two', [{ check: 'shown', on: { css: '.avatar' }, src: 'support/commands.js:6' }, { check: 'shown', on: { css: '.menu' }, src: 'support/commands.js:9' }])]);
  assert.deepEqual([missing(checked), checked.checked], [[], 3]);
  // A function of its own belongs to the helper, whatever else has its name; what comes after a
  // method of the object a helper makes is the helper's again.
  const local = [at('a.spec.ts', "test('one', async () => {\n  await cart.expectCount(2);\n});\ntest('two', async () => {\n  await cart.expectCount(3);\n});\n"), at('pages/cart.page.js', "export class CartPage {\n  async expectCount(n) {\n    const count = async () => {\n      await expect(this.page.locator('.item')).toHaveCount(n);\n    };\n    await count();\n  }\n}\n"), at('pages/list.page.js', "export class ListPage {\n  async count() {\n    return this.page.locator('li').count();\n  }\n}\n")];
  assert.deepEqual(missing(look(local, [T('one', [{ check: 'count', on: { css: '.item' }, is: 2, src: 'pages/cart.page.js:4' }]), T('two', [{ open: '/' }])])), ['pages/cart.page.js:4 in two']);
  const flow = [at('a.spec.ts', "test('one', async () => {\n  const f = createFlow(app);\n});\ntest('two', async () => {\n  await f.search('hat');\n});\n"), at('flows/shop.js', "export function createFlow(app) {\n  const flow = {\n    async search(k) {\n      await app.find(k);\n    },\n  };\n  expect(app.ready).toBe(true);\n  return flow;\n}\n")];
  assert.deepEqual(missing(look(flow, [T('one', [{ open: '/' }]), T('two', [{ check: 'shown', on: { css: '.ready' }, src: 'flows/shop.js:7' }])])), ['flows/shop.js:7']);
  // What a /* … */ comment holds is read as code, as it always was: a false alarm at worst, never a
  // line hidden by a comment read wrong.
  const off = at('a.spec.ts', "test('one', async () => {\n  /* await expect(a).toHaveText('1');\n  await expect(b).toHaveText('2'); */\n  await page.goto('/');\n});\n");
  assert.deepEqual([look([off], [T('one', [{ open: '/', src: 'a.spec.ts:4' }])]).assertions], [1]);
});

test('assertions the checker cannot tie to a test are never accounted for', () => {
  // A function of a test file that no test the checker can read calls.
  const code = "test('one', async () => {\n  await expect(a).toHaveText('1');\n});\nfunction checkTotals(page) {\n  return expect(page.locator('.total')).toHaveText('3');\n}\n";
  const one = [T('one', [{ check: 'text', on: {}, is: '1', src: 'a.spec.ts:2' }])];
  const a = look(code, one);
  assert.deepEqual([missing(a), a.unused], [[], []]);
  assert.deepEqual(a.untied.map(u => `${u.file}:${u.line} ${u.why}`), ['a.spec.ts:5 no test the checker can follow runs it']);
  assert.deepEqual(accountOf(a, 'x').untiedAt, ['a.spec.ts:5']);
  assert.deepEqual(look(code, one, { notConverted: [{ file: 'a.spec.ts', line: 5, what: 'x', why: 'no test calls it' }] }).untied, [], 'unless it is left out with the reason');
  // A check that cites a line no test the checker can follow runs.
  const cited = look([at('a.spec.ts', "test('one', async () => {\n  await go();\n});\n"), at('lib/checks.js', 'export const totals = async (page) => {\n  await expect(page.locator(".total")).toHaveText("3");\n};\n')], [T('one', [{ check: 'text', on: { css: '.total' }, is: '3', src: 'lib/checks.js:2' }])]);
  assert.deepEqual(cited.untied.map(u => `${u.file}:${u.line}`), ['lib/checks.js:2']);
  // Code whose assertions the checker cannot read at all, and a file with checks.
  const blind = look("test('one', async () => {\n  await shop.badgeReads('1');\n});\n", [T('one', [{ check: 'text', on: { css: '.badge' }, is: '1' }])]);
  assert.deepEqual([blind.assertions, blind.untied.length, blind.untied[0].file, accountOf(blind, 'x').untied, accountOf(blind, 'x').untiedAt], [0, 1, '', 1, []]);
  // Nothing of the kind where the checker could tie everything.
  assert.deepEqual(look("test('one', async () => {\n  await expect(a).toHaveText('1');\n});\n", one).untied, []);
});

test('what a test runs is followed: a function it keeps to itself, a flow it imports, the setup before all tests', () => {
  // A function written inside a test is the test's.
  const inside = "test('one', async () => {\n  const pick = (x) => x.first();\n  await expect(pick(rows)).toHaveText('1');\n});\n";
  assert.deepEqual([missing(look(inside, [T('one', [{ open: '/' }])])), look(inside, [T('one', [{ open: '/' }])]).unused], [['a.spec.ts:3'], []]);
  // Outside the part: a flow that does not read as test code, imported by a fixture that does, and the page object it calls.
  const code = [
    { path: 'e2e/tests/a.spec.ts', text: "import { test } from '../fixtures/app.js';\nimport { priceOf } from '../../src/app/price.js';\ntest('one', async ({ app }) => {\n  await app.search.find('hat', priceOf(2));\n});\n" },
    { path: 'e2e/fixtures/app.js', text: "import { test as base } from '@playwright/test';\nimport { searchFlow } from '../flows/search.js';\nexport const test = base.extend({});\n", outside: true },
    { path: 'e2e/flows/search.js', text: "export function searchFlow(app) {\n  return {\n    async find(word) {\n      await app.header.readyForSearch();\n    },\n  };\n}\n", outside: true },
    { path: 'e2e/pages/header.js', text: "export class Header {\n  async readyForSearch() {\n    await expect(this.field).toBeVisible();\n  }\n}\n", outside: true },
    // The application's own code beside it, which a test imports: read where it asserts. (A false
    // alarm costs a note; a helper beside the tests that asserts, test-utils/checks.js, is not lost.)
    { path: 'src/app/price.js', text: "export function priceOf(n) {\n  assert(n > 0);\n  return n * 100;\n}\n", outside: true },
  ];
  const doc = (steps) => ({ source: { part: 'e2e/tests' }, pieces: [], notConverted: [], tests: [{ id: 'one', from: [{ file: 'e2e/tests/a.spec.ts', test: 'one' }], steps }] });
  const shown = { check: 'shown', on: { css: '#q' }, src: 'e2e/pages/header.js:3' };
  assert.equal(isAssertion('  assert(n > 0);', 'src/app/price.js'), true);
  const a = accountFor(doc([shown]), code);
  assert.deepEqual([a.checked, missing(a), a.untied], [1, ['src/app/price.js:2'], []]);
  const app = { file: 'src/app/price.js', line: 2, what: 'that a price is above nothing', why: 'the application checks what it is given; the test does not' };
  assert.deepEqual(missing(accountFor({ ...doc([shown]), notConverted: [app] }, code)), []);
  assert.deepEqual(missing(accountFor({ ...doc([{ open: '/' }]), notConverted: [app] }, code)), ['e2e/pages/header.js:3'], 'asked of the test that runs it');
  // What a file that is not the part's imports is read only near the part: it may be anything.
  const far = code.map(f => (f.path === 'e2e/tests/a.spec.ts' ? f : f.path === 'e2e/fixtures/app.js' ? { ...f, text: `${f.text}import { priceOf } from '../../src/app/price.js';\n` } : f)).map(f => (f.path === 'e2e/tests/a.spec.ts' ? { ...f, text: f.text.replace("import { priceOf } from '../../src/app/price.js';\n", '') } : f));
  assert.deepEqual(missing(accountFor(doc([shown]), far)), []);
  // What a config runs before all tests.
  const setup = [...code, { path: 'playwright.config.js', text: "export default { globalSetup: './global-setup.js' };\n", outside: true }, { path: 'global-setup.js', text: "import { chromium } from '@playwright/test';\nexport default async function globalSetup() {\n  await emptyCart();\n}\n", outside: true }, { path: 'e2e/flows/cart.js', text: "export async function emptyCart() {\n  await expect(page.locator('.cart')).toHaveCount(0);\n}\n", outside: true }];
  assert.deepEqual(accountFor({ ...doc([shown, { check: 'count', on: { css: '.cart' }, is: 0, src: 'e2e/flows/cart.js:2' }]), notConverted: [app] }, setup).untied, []);
});

test('the names of the fields a request sends are held by the step that sends it', () => {
  const code = "async function postForm(url, form) {\n  return request.post(url, { form });\n}\ntest('one', async () => {\n  const r = await postForm('/api/verify', { 'email': 'any@example.com' });\n});\n";
  const send = { call: { method: 'POST', url: 'https://x.test/api/verify', body: { email: 'any@example.com' } }, src: 'a.spec.ts:5' };
  assert.deepEqual(alone(code, [T('one', [send])]).missingValues, []);
  assert.deepEqual(alone(code, [T('one', [{ ...send, call: { ...send.call, body: { mail: 'any@example.com' } } }])]).missingValues.map(m => m.values), [['email']]);
  // The live checker asks for the name all the same (it did not read the names a body sends), and so the account does.
  assert.deepEqual(look(code, [T('one', [send])]).missingValues.map(m => m.values), [['email']]);
});

test('the attribute a C# or Selenium 4 line reads says which value, not what it is compared with', () => {
  const code = [at('Tests/A.cs', 'public class A\n{\n    [Test]\n    public void Updates()\n    {\n        Assert.AreEqual(Constants.firstName, field.GetAttribute("value"));\n        Assert.AreEqual(Constants.lastName, other.GetDomAttribute("value"));\n    }\n}\n'), at('Tests/Constants.cs', 'public static class Constants\n{\n    public static string firstName = "Yanis";\n    public static string lastName = "Smith";\n}\n')];
  const t = [{ id: 'u', from: [{ file: 'Tests/A.cs', test: 'Updates' }], steps: [{ check: 'value', on: { css: '#first' }, is: 'Yanis', src: 'Tests/A.cs:6' }, { check: 'value', on: { css: '#last' }, is: 'Smith', src: 'Tests/A.cs:7' }] }];
  const a = look(code, t);
  assert.deepEqual([a.checked, a.differs.filter(d => /the code names/.test(d.how)).map(d => `${d.at} ${d.how}`)], [2, []]);
});

// ── What an independent review proved the checker missed, each with the code that showed it ──
const F = (file, name, steps, more = {}) => ({ id: name.replace(/\W/g, ''), from: [{ file, test: name }], steps, ...more });

test('what only looks like the start of a comment, in a pattern or a text, hides no line after it', () => {
  const code = (head) => `${head}\ntest('adds', async ({ page }) => {\n  await page.click('#add');\n  await expect(page.locator('#badge')).toHaveText('1');\n});\n`;
  for (const head of ['const TRAILING = /\\/*$/;', "const OPEN = '/*';", 'const OPEN = "a/*b";', 'const OPEN = `/*${x}`;', 'const ANY = /[/*]/g;', 'const R = x.replace(/\\/*$/, "");']) {
    const a = look(code(head), [T('adds', [{ click: { css: '#add' }, src: 'a.spec.ts:3' }])]);
    assert.deepEqual([a.assertions, missing(a)], [1, ['a.spec.ts:4']], head);
  }
  // No comment hides a line: a line in a real one is asked too (a false alarm at worst).
  const inComment = look(code("/*\n  await expect(page.locator('#old')).toBeVisible();\n*/"), [T('adds', [{ click: { css: '#add' }, src: 'a.spec.ts:5' }, { check: 'text', on: { css: '#badge' }, is: '1', src: 'a.spec.ts:6' }])]);
  assert.deepEqual(inComment.untied.map(u => `${u.file}:${u.line}`), ['a.spec.ts:2']);
});

const CART_STEPS = "const { Given, When, Then } = require('@cucumber/cucumber');\nconst { badgeShows } = require('../support/helpers');\n\nGiven('I open the shop', async function () {\n  await this.page.goto('/');\n  await badgeShows(this.page, '0');\n});\n\nWhen('I add a product', async function () {\n  await this.page.click('#add');\n});\n\nThen('the badge shows {string}', async function (n) {\n  await badgeShows(this.page, n);\n});\n";
const BADGE = "const { expect } = require('@playwright/test');\n\nasync function badgeShows(page, n) {\n  await expect(page.locator('#badge')).toHaveText(n);\n}\n\nmodule.exports = { badgeShows };\n";
test('a sentence left out leaves out what only it runs, not what another sentence of the scenario still runs', () => {
  const feature = 'Feature: Cart\n\n  Scenario: Adding a product\n    Given I open the shop\n    When I add a product\n    Then the badge shows "1"\n';
  const code = [at('features/cart.feature', feature), at('features/step_definitions/steps.js', CART_STEPS), at('features/support/helpers.js', BADGE)];
  const steps = [{ open: '/', src: 'features/step_definitions/steps.js:5' }, { click: { css: '#add' }, src: 'features/step_definitions/steps.js:10' }];
  const left = (line) => ({ notConverted: [{ file: 'features/cart.feature', line, test: 'Adding a product', what: 'x', why: 'y' }] });
  assert.deepEqual(missing(look(code, [F('features/cart.feature', 'Adding a product', steps)], left(4))), ['features/support/helpers.js:4'], 'the Then sentence still runs the helper');
  assert.deepEqual(missing(look(code, [F('features/cart.feature', 'Adding a product', steps)], { notConverted: [...left(4).notConverted, ...left(6).notConverted] })), [], 'both sentences that run it are left out');
});

test('a sentence that matches no step definition is named, and the other sentences stay tied to theirs', () => {
  const feature = 'Feature: Cart\n\n  Scenario: Adding a product\n    Given I open the shop\n    When I add a product\n    Then the badge shows "1"\n\n  Scenario: Adding two products\n    Given I open the shop\n    When I add a product\n    And I add a product slowly\n    Then the badge shows "2"\n';
  const steps = "Given('I open the shop', async function () {\n  await this.page.goto('/');\n});\nWhen('I add a product', async function () {\n  await this.page.click('#add');\n});\nThen('the badge shows {string}', async function (n) {\n  await expect(this.page.locator('#badge')).toHaveText(n);\n});\n";
  const later = at('features/later.feature', '@wip\nFeature: Later\n\n  Scenario: Not written yet\n    Given a step that has no definition yet\n');
  const code = [at('features/cart.feature', feature), at('features/steps.js', steps), later];
  const open = { open: '/', src: 'features/steps.js:2' }, add = { click: { css: '#add' }, src: 'features/steps.js:5' };
  const tests = [F('features/cart.feature', 'Adding a product', [open, add, { check: 'text', on: { css: '#badge' }, is: '1', src: 'features/steps.js:8' }]), F('features/cart.feature', 'Adding two products', [open, add, add])];
  const a = look(code, tests, { notConverted: [{ file: 'features/later.feature', what: 'a scenario under work', why: 'it does nothing yet' }] });
  assert.deepEqual(missing(a), ['features/steps.js:8 in Adding two products'], 'the badge is still asked of the scenario that runs it');
  assert.deepEqual(a.untied.map(u => `${u.file}:${u.line} ${u.text} ${u.sentence}`), ['features/cart.feature:11 I add a product slowly true'], 'the sentence of a file left out is not named');
  assert.deepEqual(accountOf(a, 'x').untiedAt, ['features/cart.feature:11']);
  // Left out, the sentence is accounted for.
  assert.deepEqual(look(code, tests, { notConverted: [{ file: 'features/later.feature', what: 'x', why: 'y' }, { file: 'features/cart.feature', line: 11, test: 'Adding two products', what: 'adding slowly', why: 'no step definition' }] }).untied, []);
});

test('a CodeceptJS step of its own (actor or a page object) asserts with this.see…', () => {
  const steps = at('tests/steps_file.js', "module.exports = function () {\n  return actor({\n    addProduct: function () {\n      this.amOnPage('/');\n      this.click('#add');\n      this.see('1', '#badge');\n      this.dontSeeElement('.error');\n      this.seeVisualDiff('cart.png');\n    },\n  });\n};\n");
  const code = [at('tests/cart_test.js', "Feature('Cart');\n\nScenario('adds a product', ({ I }) => {\n  I.addProduct();\n});\n"), steps];
  const a = look(code, [F('tests/cart_test.js', 'adds a product', [{ open: '/', src: 'tests/steps_file.js:4' }, { click: { css: '#add' }, src: 'tests/steps_file.js:5' }, { check: 'text', on: { css: '#badge' }, contains: '1', src: 'tests/steps_file.js:6' }])]);
  assert.deepEqual([a.assertions, missing(a)], [2, ['tests/steps_file.js:7']]);
  const words = assertionWordsOf('tests/steps_file.js', steps.text);
  for (const l of ["this.see('1')", 'this.seeElement(x)', 'this.dontSee("x")', 'this.seeInField("#a", "b")']) assert.equal(isAssertion(l, 'a.js', words), true, l);
  for (const l of ['this.seeVisualDiff("a.png")', 'that.see("x")', 'this.seen(x)', 'this.seeker(x)']) assert.equal(isAssertion(l, 'a.js', words), false, l);
});

test('every row of a Scenario Outline\'s Examples is in the test', () => {
  const feature = 'Feature: Cart\n\n  Scenario Outline: Adding products\n    Given I open the shop\n    Then the badge shows "<count>"\n\n    Examples:\n      | count |\n      | 1     |\n      | 30    |\n\n    @later\n    Examples: Later\n      | count |\n      | 99    |\n';
  const steps = "Given('I open the shop', async function () {\n  await this.page.goto('/');\n});\nThen('the badge shows {string}', async function (n) {\n  await expect(this.page.locator('#badge')).toHaveText(n);\n});\n";
  const code = [at('features/cart.feature', feature), at('features/steps.js', steps)];
  const t = (rows) => [F('features/cart.feature', 'Adding products', [{ open: '/', src: 'features/steps.js:2' }, { check: 'text', on: { css: '#badge' }, is: '${count}', src: 'features/steps.js:5' }], { rows })];
  assert.deepEqual(look(code, t([{ id: 'one', count: '1' }])).missingValues.map(m => `${m.file}:${m.line} ${m.values}`), ['features/cart.feature:7 30', 'features/cart.feature:13 99']);
  assert.deepEqual(look(code, t([{ id: 'one', count: '1' }, { id: 'two', count: '30' }]), { notConverted: [{ file: 'features/cart.feature', line: 13, to: 15, test: 'Adding products', what: 'the later rows', why: 'not ready' }] }).missingValues, []);
});

test('code in which the checker finds no assertion is never accounted for, also by a file without checks', () => {
  const code = "test('one', async () => {\n  await shop.badgeReads('1');\n});\n";
  for (const steps of [[{ open: '/' }], [{ check: 'text', on: { css: '.badge' }, is: '1' }]]) {
    const a = look(code, [T('one', steps)]);
    assert.deepEqual([a.assertions, a.untied.map(u => u.file), accountOf(a, 'x').untied], [0, [''], 1], JSON.stringify(steps));
  }
  // Code without a test brought over asks nothing.
  assert.deepEqual(look(code, [], { notConverted: [{ file: 'a.spec.ts', test: 'one', what: 'x', why: 'y' }] }).untied, []);
});

test('a helper a test runs where the checker sees no call is asked of it, or named as not tied', () => {
  // A Playwright fixture is run by naming it as a parameter.
  const fixtures = at('e2e/fixtures.ts', "import { test as base, expect, Page } from '@playwright/test';\n\nexport const test = base.extend<{ shop: Page }>({\n  shop: async ({ page }, use) => {\n    await page.goto('https://shop.example.com/');\n    await expect(page.locator('#welcome')).toHaveText('Welcome');\n    await use(page);\n  },\n});\n");
  const spec = at('e2e/cart.spec.ts', "import { test, expect } from './fixtures';\n\ntest('adds products', async ({ shop }) => {\n  await shop.click('#add');\n  await expect(shop.locator('#badge')).toHaveText('1');\n});\n");
  const steps = [{ open: '/', src: 'e2e/fixtures.ts:5' }, { click: { css: '#add' }, src: 'e2e/cart.spec.ts:4' }, { check: 'text', on: { css: '#badge' }, is: '1', src: 'e2e/cart.spec.ts:5' }];
  const a = look([spec, fixtures], [F('e2e/cart.spec.ts', 'adds products', steps)]);
  assert.deepEqual([missing(a), a.unused, a.untied], [['e2e/fixtures.ts:6'], [], []]);
  // A helper handed on as a callback: not "for you to know", but not tied.
  const callback = [at('a.spec.ts', "import { badgeIsOne } from './checks';\ntest('one', async () => {\n  await retry(badgeIsOne);\n});\n"), at('checks.ts', "export async function badgeIsOne() {\n  await expect(page.locator('#badge')).toHaveText('1');\n}\n")];
  const b = look(callback, [T('one', [{ open: '/' }])]);
  assert.deepEqual([missing(b), b.unused, b.untied.map(u => `${u.file}:${u.line}`)], [[], [], ['checks.ts:2']]);
  assert.match(b.untied[0].why, /names “badgeIsOne”/);
  // A C# method with a type parameter is a method all the same.
  const page = at('Tests/Pages/CartPage.cs', 'using NUnit.Framework;\nnamespace Shop.Tests.Pages\n{\n    public class CartPage\n    {\n        public void VerifyBadge<T>(T expected) where T : notnull\n        {\n            var badge = _driver.FindElement(By.Id("badge"));\n            Assert.That(badge.Text, Is.EqualTo(expected.ToString()));\n        }\n    }\n}\n');
  const tests = at('Tests/CartTests.cs', 'using NUnit.Framework;\nnamespace Shop.Tests\n{\n    public class CartTests\n    {\n        [Test]\n        public void AddsProduct()\n        {\n            new CartPage(driver).VerifyBadge<string>("1");\n        }\n\n        [Test]\n        public void AddsTwo()\n        {\n            new CartPage(driver).VerifyBadge("2");\n        }\n    }\n}\n');
  const c = look([tests, page], [F('Tests/CartTests.cs', 'AddsProduct', [{ check: 'text', on: { css: '#badge' }, is: '1', src: 'Tests/Pages/CartPage.cs:9' }]), F('Tests/CartTests.cs', 'AddsTwo', [{ open: '/' }])]);
  assert.deepEqual([missing(c), c.unused, c.untied], [['Tests/Pages/CartPage.cs:9 in AddsTwo'], [], []]);
});

test('a check in a loop over an empty list checks nothing', () => {
  const code = "test('adds', async ({ page }) => {\n  await page.click('#add');\n  await expect(page.locator('#badge')).toHaveText('1');\n});\n";
  const piece = (items) => ({ pieces: [{ id: 'badge', title: 'Badge', defaults: { items }, steps: [{ forEach: '${items}', as: 'x', steps: [{ check: 'text', on: { css: '#badge' }, is: '1', src: 'a.spec.ts:3' }] }] }] });
  const t = [T('adds', [{ click: { css: '#add' }, src: 'a.spec.ts:2' }, { use: 'badge' }])];
  assert.deepEqual(missing(look(code, t, piece([]))), ['a.spec.ts:3 (cited)']);
  assert.deepEqual(missing(look(code, t, piece(['a']))), []);
});

test('a .feature line of a megabyte is read at once', () => {
  const feature = `Feature: x\n  Scenario: y\n    Given a${' '.repeat(1 << 20)}b\n    Then the badge shows "${'x '.repeat(1 << 19)}"\n`;
  const steps = "Given(/^a(.*)(.*)(.*)b$/, async function () {\n  await this.page.goto('/');\n});\nThen('the badge shows {string}', async function (n) {\n  await expect(this.page.locator('#b')).toHaveText(n);\n});\n";
  const started = Date.now();
  const a = look([at('features/a.feature', feature), at('features/steps.js', steps)], [F('features/a.feature', 'y', [{ open: '/' }])]);
  assert.ok(Date.now() - started < 3000, `${Date.now() - started} ms`);
  assert.deepEqual(a.untied.map(u => `${u.file}:${u.line} ${u.sentence}`), ['features/a.feature:3 true', 'features/a.feature:4 true'], 'too long to match: named, not matched');
});

test('an assert False in an except is an assertion; a wrapper whose function asserts is asked through what it holds', () => {
  const py = "class Factory:\n    def find(context, element):\n        try:\n            return WebDriverWait(context.driver, 10).until(EC.visibility_of_element_located(element))\n        except TimeoutException:\n            assert False, f'Element not visible: {element}'\n\n    def type_into(context, field, text):\n        try:\n            field.send_keys(text)\n        except Exception as e:\n            # it failed\n            assert False, f'could not type {e}'\n\n    def there(context, element):\n        try:\n            context.driver.find_element(*element)\n        except NoSuchElementException:\n            assert False, 'not there'\n";
  assert.deepEqual([...notOwnAssertions('features/utils/factory.py', py)], [], 'what a wait or an action reports is asked, as it always was');
  const cy = "export function seesAttribute(name) {\n  getElement().should(($element) => {\n    expect($element).to.have.attr(name);\n  });\n}\nexport function seesTwo() {\n  cy.get('li').should(($li) => {\n    if ($li.length !== 2) throw new Error('two');\n  });\n  cy.get('b').should('be.visible').and(($b) => {\n    expect($b).to.have.length(1);\n  });\n}\n";
  assert.deepEqual([...notOwnAssertions('src/assertions/attribute.ts', cy)], [[2, [3]]]);
  // In this checker's reading: the wrapper is not asked, what it holds is. (The live checker asks the
  // wrapper's line too, and so the account does.)
  const code = [at('a.cy.ts', "it('one', () => {\n  seesAttribute('href');\n});\n"), at('src/assertions/attribute.ts', cy)];
  const tests = [T('one', [{ open: '/' }])].map(t => ({ ...t, from: [{ file: 'a.cy.ts', test: 'one' }] }));
  assert.deepEqual(missing(alone(code, tests)), ['src/assertions/attribute.ts:3']);
  assert.deepEqual(missing(look(code, tests)).sort(), ['src/assertions/attribute.ts:2', 'src/assertions/attribute.ts:3']);
});

test('a Ruby helper a test calls by name is asked of that test; of two methods of a name, the one a test imports', () => {
  const ruby = [at('spec/features/cart_spec.rb', "feature 'Cart' do\n  scenario 'adds a product' do\n    visit '/'\n    badge_shows 1\n  end\n\n  scenario 'adds two products' do\n    visit '/'\n    badge_shows 2\n  end\nend\n"), at('spec/support/cart_helpers.rb', "module CartHelpers\n  def badge_shows(n)\n    expect(page).to have_content(\"Cart (#{n})\")\n  end\nend\n")];
  const R = (name, steps) => F('spec/features/cart_spec.rb', name, steps);
  assert.deepEqual(missing(look(ruby, [R('adds a product', [{ check: 'textOnPage', text: 'Cart (1)', src: 'spec/support/cart_helpers.rb:3' }]), R('adds two products', [{ open: '/' }])])), ['spec/support/cart_helpers.rb:3 in adds two products']);
  // A Ruby helper nothing seems to call is still asked of any test.
  const unseen = [ruby[0], at('spec/support/other.rb', "module Other\n  def total_is(n)\n    expect(page).to have_content(\"Total #{n}\")\n  end\nend\n")];
  assert.deepEqual(missing(look(unseen, [R('adds a product', [{ open: '/' }]), R('adds two products', [{ open: '/' }])])), ['spec/support/other.rb:3']);
  const spec = at('e2e/cart.spec.ts', "import { test } from '@playwright/test';\nimport { CartPage } from './pages/cart.page';\n\ntest('adds a product', async ({ page }) => {\n  await new CartPage(page).verify('1');\n});\n\ntest('adds two products', async ({ page }) => {\n  await new CartPage(page).verify('2');\n});\n");
  const pages = [at('e2e/pages/cart.page.ts', "export class CartPage {\n  async verify(count: string) {\n    await expect(this.page.locator('#badge')).toHaveText(count);\n  }\n}\n"), at('e2e/pages/login.page.ts', "export class LoginPage {\n  async verify() {\n    await expect(this.page.locator('form#login')).toBeVisible();\n  }\n}\n")];
  const P = (name, steps) => F('e2e/cart.spec.ts', name, steps);
  const a = look([spec, ...pages], [P('adds a product', [{ check: 'text', on: { css: '#badge' }, is: '1', src: 'e2e/pages/cart.page.ts:3' }]), P('adds two products', [{ open: '/' }])], { notConverted: [{ file: 'e2e/pages/login.page.ts', what: 'x', why: 'y' }] });
  assert.deepEqual(missing(a), ['e2e/pages/cart.page.ts:3 in adds two products']);
});

// ── Third round: what a second review found ──
test('an assert False that reports a wait that failed is asked, also when the wait says something itself', () => {
  const feature = 'Feature: Cart\n\n  Scenario: Adding a product\n    When I add a product\n    Then the badge shows "1"\n';
  const steps = "from behave import when, then\n\n@when('I add a product')\ndef add(context):\n    context.driver.find_element(By.ID, 'add').click()\n\n@then('the badge shows \"{n}\"')\ndef badge(context, n):\n    try:\n        WebDriverWait(context.driver, 10).until(lambda d: d.find_element(By.ID, 'badge').text == n)\n    except TimeoutException:\n        assert False, f'the badge does not show {n}'\n";
  const code = [at('features/cart.feature', feature), at('features/steps/cart_steps.py', steps)];
  const add = { click: { css: '#add' }, src: 'features/steps/cart_steps.py:5' };
  const a = look(code, [F('features/cart.feature', 'Adding a product', [add])]);
  assert.deepEqual([a.assertions, missing(a), a.missingAssertions.map(m => m.what)], [1, ['features/steps/cart_steps.py:12'], ['assertion']]);
  const checked = look(code, [F('features/cart.feature', 'Adding a product', [add, { check: 'text', on: { css: '#badge' }, is: '1', src: ['features/steps/cart_steps.py:10', 'features/steps/cart_steps.py:12'] }])]);
  assert.deepEqual([missing(checked), checked.checked], [[], 1]);
  // Whatever the try waits for, or does: an element, a title, a text in a log line.
  for (const body of ['WebDriverWait(context.driver, 10).until(EC.visibility_of_element_located(element))', 'page.wait_for_selector("text=Thank you")', "logging.info('no WebDriverWait(d, 5).until(...) needed')"]) {
    const py = `def find(context, element):\n    try:\n        ${body}\n    except Exception:\n        assert False, 'it did not come'\n`;
    assert.equal(isAssertion('assert False, "x"', 'f.py'), true);
    assert.deepEqual([...notOwnAssertions('f.py', py)], [], body);
  }
});

test('a /* in the text of JSX hides nothing, and neither does a comment', () => {
  const code = "test('shows the hint', async ({ mount }) => {\n  const panel = await mount(<Help>Drop files such as docs/*.pdf here</Help>);\n  await expect(panel.locator('.hint')).toHaveText('docs/*.pdf');\n});\n\n/** The panel without children. */\ntest('shows nothing', async ({ mount }) => {\n  await expect(page.locator('.hint')).toBeHidden();\n});\n";
  const a = look([at('a.spec.tsx', code)], [F('a.spec.tsx', 'shows the hint', [{ open: '/' }]), F('a.spec.tsx', 'shows nothing', [{ check: 'notShown', on: { css: '.hint' }, src: 'a.spec.tsx:8' }])]);
  assert.deepEqual(missing(a), ['a.spec.tsx:3']);
  // A JSX text line that begins with /* and a doc comment's end further down: nothing between them is hidden.
  const text = "test('uploads', async ({ mount }) => {\n  const c = await mount(<Upload>\n    /*.pdf and /*.docx are accepted\n  </Upload>);\n  await expect(c.locator('.hint')).toHaveText('pdf');\n});\n/** Uploads. */\n";
  assert.deepEqual(missing(look([at('a.spec.tsx', text)], [F('a.spec.tsx', 'uploads', [{ open: '/' }])])), ['a.spec.tsx:5']);
});

test('every row of an Outline is tied to what it runs; rows past what the checker reads are named', () => {
  const feature = (n) => `Feature: Products\n\n  Scenario Outline: A product page\n    Given I open the product <code>\n    Then the price is <price>\n\n    Examples:\n      | code | price |\n${Array.from({ length: n }, (_, i) => `      | P${i} | ${i === n - 1 ? 'hidden' : 'shown'} |`).join('\n')}\n`;
  const steps = "Given('I open the product {word}', async function (code) {\n  await this.page.goto(`/p/${code}`);\n});\nThen('the price is shown', async function () {\n  await expect(this.page.locator('#price')).toBeVisible();\n});\nThen('the price is hidden', async function () {\n  await expect(this.page.locator('#price')).toBeHidden();\n});\n";
  const t = (n) => [F('features/p.feature', 'A product page', [{ open: '/p/${code}', src: 'features/steps.js:2' }, { check: 'shown', on: { css: '#price' }, src: 'features/steps.js:5' }], { rows: Array.from({ length: n }, (_, i) => ({ id: `P${i}`, code: `P${i}` })) })];
  const a = look([at('features/p.feature', feature(61)), at('features/steps.js', steps)], t(61));
  assert.deepEqual([missing(a), a.unused, a.untied], [['features/steps.js:8'], [], []], 'the 61st row runs the hidden price');
  const b = look([at('features/p.feature', feature(ROWS_MOST + 2)), at('features/steps.js', steps)], t(ROWS_MOST + 2));
  assert.deepEqual(b.untied.map(u => `${u.file}:${u.line}`), [`features/p.feature:${9 + ROWS_MOST}`]);
  assert.match(b.untied[0].why, /2 more rows than the checker reads/);
  const leave = (line, to) => ({ notConverted: [{ file: 'features/p.feature', line, to, test: 'A product page', what: 'the last rows', why: 'later' }] });
  const code = [at('features/p.feature', feature(ROWS_MOST + 2)), at('features/steps.js', steps)];
  assert.equal(look(code, t(ROWS_MOST + 2), leave(9 + ROWS_MOST)).untied.length, 1, 'one of the two rows left out');
  assert.deepEqual(look(code, t(ROWS_MOST + 2), leave(9 + ROWS_MOST, 10 + ROWS_MOST)).untied, []);
});

test('this.see… asserts only in CodeceptJS code', () => {
  const page = at('e2e/pages/products.page.ts', "export class ProductsPage {\n  async seeMore() {\n    await this.page.click('#more');\n  }\n  async openAll() {\n    await this.seeMore();\n    await this.seeMore();\n  }\n}\n");
  const spec = at('e2e/products.spec.ts', "import { ProductsPage } from './pages/products.page';\ntest('lists all', async ({ page }) => {\n  await new ProductsPage(page).openAll();\n  await expect(page.locator('.product')).toHaveCount(30);\n});\n");
  const a = look([spec, page], [F('e2e/products.spec.ts', 'lists all', [{ click: { css: '#more' }, src: 'e2e/pages/products.page.ts:3' }, { check: 'count', on: { css: '.product' }, is: 30, src: 'e2e/products.spec.ts:4' }])]);
  assert.deepEqual([a.assertions, missing(a)], [1, []]);
  const codecept = assertionWordsOf('steps_file.js', 'module.exports = function () {\n  return actor({});\n};\n');
  assert.deepEqual([isAssertion("this.see('1')", 'steps_file.js', codecept), isAssertion("this.see('1')", 'steps_file.js'), isAssertion('await this.seeMore();', 'x.ts', assertionWordsOf('x.ts', page.text))], [true, false, false]);
});

test('what CodeceptJS tries is a condition; what it retries is an assertion', () => {
  const code = "Feature('Shop');\n\nScenario('adds a product', async ({ I }) => {\n  I.amOnPage('/');\n  const banner = await tryTo(() => I.seeElement('#cookie-banner'));\n  if (banner) I.click('#accept');\n  const sale = await tryTo(async () => {\n    I.see('Sale', '.banner');\n  });\n  await retryTo(() => {\n    I.see('1', '#badge');\n  }, 3);\n});\n";
  assert.deepEqual([...notOwnAssertions('tests/shop_test.js', code).keys()], [5, 8]);
  const steps = [{ open: '/', src: 'tests/shop_test.js:4' }, { ifShown: { css: '#cookie-banner' }, src: 'tests/shop_test.js:5', steps: [{ click: { css: '#accept' }, src: 'tests/shop_test.js:6' }] }];
  const a = look([at('tests/shop_test.js', code)], [F('tests/shop_test.js', 'adds a product', steps)]);
  assert.deepEqual([a.assertions, missing(a), a.differs.filter(d => /condition/.test(d.how))], [1, ['tests/shop_test.js:11'], []]);
  // A function of that name in other code may well fail the test.
  assert.deepEqual([...notOwnAssertions('a.spec.ts', "test('x', async () => {\n  await tryTo(() => expect(a).toBe(1));\n});\n")], []);
  // What asserts by the usual words is asked in a tryTo too, and so is what follows where it closes.
  const usual = "Scenario('x', async ({ I }) => {\n  await tryTo(() => assert.equal(1, 1));\n  await tryTo(() =>\n    I.click('#tip')); assert.equal(await I.grabTextFrom('#badge'), '1');\n  await tryTo(() =>\n    I.click('#tip')); I.see('1', '#badge');\n  await tryTo(() =>\n    I.see('1', '#badge'));\n});\n";
  assert.deepEqual([...notOwnAssertions('tests/x_test.js', usual).keys()], [8]);
});

test('a sentence is matched as Cucumber matches it: a parameter type by its own pattern; one that still matches several runs all of them', () => {
  const feature = 'Feature: Cart\n\n  Scenario: Adding a product\n    When I add 1 product\n    Then the cart badge shows 1\n\n  Scenario: Adding two products\n    When I add 2 products\n    Then the cart badge shows 2\n';
  const steps = "defineParameterType({ name: 'area', regexp: /header|footer/ });\nWhen('I add {int} product(s)', async function (n) {\n  await this.page.click('#add');\n});\nThen('the {area} badge shows {int}', async function (area, n) {\n  await expect(this.page.locator(`#${area} .badge`)).toBeVisible();\n});\nThen('the cart badge shows {int}', async function (n) {\n  await expect(this.page.locator('#badge')).toHaveText(String(n));\n});\n";
  const add = { click: { css: '#add' }, src: 'features/steps.js:3' };
  const tests = [F('features/cart.feature', 'Adding a product', [add, { check: 'text', on: { css: '#badge' }, is: '1', src: 'features/steps.js:9' }]), F('features/cart.feature', 'Adding two products', [add, add])];
  const left = { notConverted: [{ file: 'features/steps.js', line: 5, to: 7, what: 'the header and footer badges', why: 'no scenario says them' }] };
  const a = look([at('features/cart.feature', feature), at('features/steps.js', steps)], tests, left);
  assert.deepEqual([missing(a), a.untied], [['features/steps.js:9 in Adding two products'], []]);
  // Two definitions that still match one sentence: the checker may read one of them wrong, so each is
  // asked of the scenario, surely.
  const twice = `${steps}Then(/^the cart badge shows (\\d+)$/, async function (n) {\n  await expect(this.page.locator('.badge')).toHaveText(n);\n});\n`;
  const b = look([at('features/cart.feature', feature), at('features/steps.js', twice)], tests, left);
  assert.deepEqual([missing(b), b.untied, b.unused], [['features/steps.js:9 in Adding two products', 'features/steps.js:12 in Adding a product+Adding two products'], [], []]);
  // Two sentences of one function are one.
  const one = `${steps.split('\n').slice(0, 7).join('\n')}\nThen(/^the cart badge shows (\\d+)$/, check);\nThen('the cart badge shows {int}', check);\nasync function check(n) {\n  await expect(this.page.locator('#badge')).toHaveText(String(n));\n}\n`;
  assert.deepEqual(look([at('features/cart.feature', feature), at('features/steps.js', one)], tests.map(x => ({ ...x, steps: [add] })), { notConverted: [{ file: 'features/steps.js', line: 5, to: 7, what: 'x', why: 'y' }] }).untied, []);
  // The parameter types of Ruby and Java.
  assert.deepEqual([...parameterTypesOf([at('features/support/types.rb', "ParameterType(\n  name: 'size',\n  regexp: %r{small|large},\n  transformer: ->(s) { s }\n)\n"), at('src/test/java/Types.java', '@ParameterType("(?:red|blue)")\npublic Color color(String s) { return null; }\n@ParameterType(value = "\\\\d+", name = "num")\npublic Integer anything(String s) { return 1; }\n')])], [['size', 'small|large'], ['color', '(?:red|blue)'], ['num', '\\d+']]);
});

test('every step definition a sentence matches is asked of its scenario, whatever its kind and the order they were registered in', () => {
  const feature = 'Feature: Cart\n\n  Scenario: One\n    Then the badge shows 1\n\n  Scenario: Two\n    Then the badge shows 2\n';
  const steps = "from behave import given, then\n\n@given('the badge shows {n:d}')\ndef given_badge(context, n):\n    context.driver.find_element(By.ID, 'badge').click()\n\n@then('the badge shows {n:d}')\ndef badge_count(context, n):\n    assert context.driver.find_element(By.ID, 'badge').text == str(n)\n\n@then('the badge shows {label}')\ndef badge_label(context, label):\n    context.driver.find_element(By.ID, 'label').click()\n";
  const tests = [F('features/cart.feature', 'One', [{ check: 'text', on: { css: '#badge' }, is: '1', src: 'features/steps/cart_steps.py:9' }]), F('features/cart.feature', 'Two', [{ open: '/' }])];
  const a = look([at('features/cart.feature', feature), at('features/steps/cart_steps.py', steps)], tests);
  assert.deepEqual([missing(a), a.untied], [['features/steps/cart_steps.py:9 in Two'], []]);
  // behave would run the first of them, in the order of its files' names: the checker asks both.
  const label = "from behave import then\n\n@then('the badge shows {label}')\ndef badge_label(context, label):\n    assert context.driver.find_element(By.ID, 'label').text == label\n";
  const count = "from behave import then\n\n@then('the badge shows {n:d}')\ndef badge_count(context, n):\n    assert context.driver.find_element(By.ID, 'badge').text == str(n)\n";
  const b = look([at('features/cart.feature', feature), at('features/steps/b_count.py', count), at('features/steps/a_label.py', label)], tests.map(t => ({ ...t, steps: [{ open: '/' }] })));
  assert.deepEqual(missing(b), ['features/steps/b_count.py:5 in One+Two', 'features/steps/a_label.py:5 in One+Two']);
  // A @step and a @then of one text, the @step in a file whose name comes first: both are asked, and none is "not used".
  const common = "from behave import step\n\n@step('the badge shows {n:d}')\ndef any_badge(context, n):\n    context.driver.find_element(By.ID, 'badge').click()\n";
  const d = look([at('features/cart.feature', feature), at('features/steps/a_common.py', common), at('features/steps/cart_steps.py', count)], [F('features/cart.feature', 'One', [{ check: 'text', on: { css: '#badge' }, is: '1', src: 'features/steps/cart_steps.py:5' }]), F('features/cart.feature', 'Two', [{ open: '/' }])]);
  assert.deepEqual([missing(d), d.unused], [['features/steps/cart_steps.py:5 in Two'], []]);
  // A [Given] and a [Then] of one text, SpecFlow's: the [Then]'s assertion is asked of each scenario that says the text.
  const cs = at('Steps/CartSteps.cs', 'using TechTalk.SpecFlow;\n[Binding]\npublic class CartSteps\n{\n    [Given("the badge shows (.*)")]\n    public void GivenBadge(string n)\n    {\n        _driver.FindElement(By.Id("badge")).Click();\n    }\n\n    [Then("the badge shows (.*)")]\n    public void ThenBadge(string n)\n    {\n        Assert.That(_driver.FindElement(By.Id("badge")).Text, Is.EqualTo(n));\n    }\n}\n');
  const c = look([at('features/cart.feature', feature), cs], [F('features/cart.feature', 'One', [{ check: 'text', on: { css: '#badge' }, is: '1', src: 'Steps/CartSteps.cs:14' }]), F('features/cart.feature', 'Two', [{ open: '/' }])]);
  assert.deepEqual([missing(c), c.untied], [['Steps/CartSteps.cs:14 in Two'], []]);
});

test('an Outline runs once for each row: a row whose values are too short to look for is named when the runs are fewer', () => {
  const feature = 'Feature: Cart\n\n  Scenario Outline: Adding products\n    When I add <n> products\n    Then the badge shows "<n>"\n\n    Examples:\n      | n |\n      | 1 |\n      | 3 |\n';
  const steps = "When('I add {int} products', async function (n) {\n  await this.page.click('#add');\n});\nThen('the badge shows {string}', async function (n) {\n  await expect(this.page.locator('#badge')).toHaveText(n);\n});\n";
  const code = [at('features/cart.feature', feature), at('features/steps.js', steps)];
  const t = (is, more = {}) => F('features/cart.feature', 'Adding products', [{ click: { css: '#add' }, src: 'features/steps.js:2' }, { check: 'text', on: { css: '#badge' }, is, src: 'features/steps.js:5' }], more);
  const values = (a) => a.missingValues.map(m => `${m.file}:${m.line} ${m.values}`);
  assert.deepEqual(values(look(code, [t('1')])), ['features/cart.feature:10 3']);
  assert.deepEqual(values(look(code, [t('${n}', { rows: [{ id: 'one', n: '1' }, { id: 'three', n: '3' }] })])), []);
  assert.deepEqual(values(look(code, [t('1'), { ...t('3'), id: 'three' }])), [], 'a test for each row');
  assert.deepEqual(values(look(code, [t('1')], { notConverted: [{ file: 'features/cart.feature', line: 10, test: 'Adding products', what: 'three', why: 'later' }] })), []);
  // A loop over the rows, in the test or in a piece it uses, runs them all.
  const loop = (n) => ({ forEach: n, as: 'n', steps: [{ click: { css: '#add' }, src: 'features/steps.js:2' }, { check: 'text', on: { css: '#badge' }, is: '${n}', src: 'features/steps.js:5' }] });
  assert.deepEqual(values(look(code, [F('features/cart.feature', 'Adding products', [loop(['1', '3'])])])), []);
  assert.deepEqual(values(look(code, [F('features/cart.feature', 'Adding products', [{ use: 'each' }])], { pieces: [{ id: 'each', title: 'Each', defaults: { counts: ['1', '3'] }, steps: [loop('${counts}')] }] })), []);
});

test('of two methods of one name, the one of the receiver\'s class, or of the file CodeceptJS gives under its name', () => {
  const page = (cls, id) => `export class ${cls} {\n  async verifyCount(count) {\n    await expect(this.page.locator('#${id}')).toHaveText(count);\n  }\n}\n`;
  const spec = at('e2e/shop.spec.ts', "import { CartPage } from './pages/cart.page';\nimport { WishlistPage } from './pages/wishlist.page';\n\ntest('cart one', async ({ page }) => {\n  const cart = new CartPage(page);\n  await cart.verifyCount('1');\n});\n\ntest('wish one', async ({ page }) => {\n  const wishlist = new WishlistPage(page);\n  await wishlist.verifyCount('1');\n});\n\ntest('cart two', async ({ page }) => {\n  const cart = new CartPage(page);\n  await cart.verifyCount('2');\n});\n");
  const P = (name, src) => F('e2e/shop.spec.ts', name, src ? [{ check: 'text', on: { css: '#x' }, is: '1', src }] : [{ open: '/' }]);
  const a = look([spec, at('e2e/pages/cart.page.ts', page('CartPage', 'cart')), at('e2e/pages/wishlist.page.ts', page('WishlistPage', 'wish'))], [P('cart one', 'e2e/pages/cart.page.ts:3'), P('wish one', 'e2e/pages/wishlist.page.ts:3'), P('cart two')]);
  assert.deepEqual(missing(a), ['e2e/pages/cart.page.ts:3 in cart two']);
  const scenarios = at('tests/shop_test.js', "Feature('Shop');\n\nScenario('cart one', ({ I, cartPage }) => {\n  cartPage.verifyCount('1');\n});\n\nScenario('wish one', ({ I, wishlistPage }) => {\n  wishlistPage.verifyCount('1');\n});\n\nScenario('cart two', ({ I, cartPage }) => {\n  cartPage.verifyCount('2');\n});\n");
  const object = (id) => `const { I } = inject();\n\nmodule.exports = {\n  verifyCount(n) {\n    I.see(n, '#${id}');\n  },\n};\n`;
  const config = at('codecept.conf.js', "exports.config = {\n  tests: './tests/*_test.js',\n  include: { I: './steps_file.js', cartPage: './pages/cart.js', wishlistPage: './pages/wishlist.js' },\n};\n");
  const S = (name, src) => F('tests/shop_test.js', name, src ? [{ check: 'text', on: { css: '#x' }, contains: '1', src }] : [{ open: '/' }]);
  const b = look([scenarios, config, at('pages/cart.js', object('cart')), at('pages/wishlist.js', object('wish'))], [S('cart one', 'pages/cart.js:5'), S('wish one', 'pages/wishlist.js:5'), S('cart two')]);
  assert.deepEqual(missing(b), ['pages/cart.js:5 in cart two']);
});

test('a Playwright fixture with { auto: true } runs for every test', () => {
  const fixtures = at('e2e/fixtures.ts', "import { test as base, expect } from '@playwright/test';\n\nexport const test = base.extend({\n  shopUrl: async ({}, use) => {\n    await use('https://shop.example.com/');\n  },\n  noPageErrors: [async ({ page }, use) => {\n    const errors = [];\n    page.on('pageerror', (e) => errors.push(e.message));\n    await use();\n    expect(errors).toEqual([]);\n  }, { auto: true }],\n});\n");
  const spec = at('e2e/cart.spec.ts', "import { test, expect } from './fixtures';\n\ntest('adds a product', async ({ page }) => {\n  await page.goto('/');\n  await expect(page.locator('#badge')).toHaveText('1');\n});\n");
  assert.deepEqual(partsOf(fixtures.path, fixtures.text).filter(p => p.name).map(p => `${p.kind} ${p.name}`), ['helper shopUrl', 'hook noPageErrors']);
  const a = look([spec, fixtures], [F('e2e/cart.spec.ts', 'adds a product', [{ open: '/', src: 'e2e/cart.spec.ts:4' }, { check: 'text', on: { css: '#badge' }, is: '1', src: 'e2e/cart.spec.ts:5' }])]);
  assert.deepEqual([missing(a), a.unused], [['e2e/fixtures.ts:11'], []]);
});

test('what a file takes by name from an assertion module, and ava\'s t.is, assert', () => {
  const code = "import { test } from 'node:test';\nimport { strictEqual, ok as isTrue } from 'node:assert/strict';\n\ntest('adds a product', async () => {\n  await page.click('#add');\n  strictEqual(await page.textContent('#badge'), '1');\n  isTrue(await page.isVisible('#total'));\n});\n";
  const a = look([at('e2e/cart.test.mjs', code)], [F('e2e/cart.test.mjs', 'adds a product', [{ click: { css: '#add' }, src: 'e2e/cart.test.mjs:5' }])]);
  assert.deepEqual([a.assertions, missing(a)], [2, ['e2e/cart.test.mjs:6', 'e2e/cart.test.mjs:7']]);
  const ava = "const test = require('ava');\n\ntest('adds', async (t) => {\n  t.is(await badge(), '1');\n});\n";
  assert.equal(isAssertion('  t.is(await badge(), \'1\');', 'a.test.js', assertionWordsOf('a.test.js', ava)), true);
  assert.equal(isAssertion('  t.is(await badge(), \'1\');', 'a.test.js', assertionWordsOf('a.test.js', "import test from '@playwright/test';\n")), false);
});

// ── Never less than the live checker ────────────────────────────────────────
// What the account of 2026-12-04 (live/, frozen) asks, the account asks too: on every fixture of the
// reviews, on the same file with nothing cited or nothing left out, and on a few files made here.
// Each ask is a place in one of the lists that stop "Everything is accounted for." (and, of a line,
// the tests and the values it names), or a step that differs (with a reason: a person reads it).
const asksOf = (a) => new Set([
  ...a.missingTests.map(m => `a test ${m.file}:${m.line}`),
  ...a.missingAssertions.flatMap(m => [`an assertion ${m.file}:${m.line}`, ...(m.tests || []).map(x => `an assertion ${m.file}:${m.line} of “${x}”`)]),
  ...a.missingOthers.map(m => `${m.what} ${m.file}:${m.line}`),
  ...a.missingActions.map(m => `an action ${m.file}:${m.line}${/^not in /.test(m.why || '') ? ` ${m.why}` : ''}`),
  ...a.missingValues.flatMap(m => m.values.map(v => `a value ${m.file}:${m.line} “${v}”`)),
  ...a.unknownLines.map(u => `no such line ${String(u).replace(/ \(.*\)$/, '')}`),
  ...a.crowded.map(c => `crowded ${c.at} ${c.what}`),
  ...a.differs.flatMap(d => [`differs ${d.at}`, ...(d.note ? [] : [`differs without a reason ${d.at}`])]),
]);
const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const DATA_FILE = /\.(?:json|csv|tsv|ya?ml|properties|ini|toml|xml|txt|env|html|md|sql|graphql|conf|cfg)$/i;
// A fixture's folder read as the checker reads a repository (check-cli.js): its code, its data, its settings.
function repository(dir) {
  const doc = JSON.parse(fs.readFileSync(path.join(dir, 'replayable-migration', 'replayable-migration.json'), 'utf8'));
  const part = typeof doc.source?.part === 'string' && doc.source.part.trim() ? `${doc.source.part.trim().replace(/\/$/, '')}/` : '';
  const files = [], data = [], texts = [], settings = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name), rel = path.relative(dir, full).split(path.sep).join('/');
      if (e.isFile() && /^\.env/.test(e.name)) { settings.push(fs.readFileSync(full, 'utf8')); continue; }
      if (e.name.startsWith('.') || SKIPPED_FOLDER.test(e.name) || rel === 'expected.json') continue;
      if (e.isDirectory()) { walk(full); continue; }
      const text = fs.readFileSync(full, 'utf8');
      if (CODE_FILE.test(e.name)) { files.push({ path: rel, text, outside: !!part && !rel.startsWith(part) }); texts.push(text); }
      else if (DATA_FILE.test(e.name)) { data.push([rel, text.split(/\r?\n/).length, text]); texts.push(text); settings.push(text); }
    }
  })(dir);
  return { doc, files, data, texts, settings, part };
}
const withoutSrc = (v) => (Array.isArray(v) ? v.map(withoutSrc) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'src').map(([k, x]) => [k, withoutSrc(x)])) : v);
// The files made here: what the live checker and this one read differently, and what both ask.
const MADE = [
  { name: 'made: a .should(fn) that asserts on its own line, a helper called twice, a line that is not there', files: [
    { path: 'cypress/e2e/cart.cy.js', text: "import { badgeShows } from '../support/cart';\ndescribe('cart', () => {\n  it('adds', () => {\n    cy.visit('/');\n    cy.get('#add').click();\n    cy.get('#total').should(($el) => { expect($el).to.have.class('ready');\n      expect($el.text()).to.equal('$10');\n    });\n    badgeShows('1');\n  });\n  it('adds two', () => {\n    cy.visit('/');\n    badgeShows('2');\n  });\n});\n" },
    { path: 'cypress/support/cart.js', text: "export function badgeShows(n) {\n  cy.get('#badge').should('have.text', n);\n}\n" }],
  doc: { format: 'replayable-migration/1', source: { framework: 'cypress', part: 'cypress/e2e' }, settings: [], pieces: [], notConverted: [], tests: [
    { id: 'adds', title: 'Adds', from: [{ file: 'cypress/e2e/cart.cy.js', test: 'adds' }], steps: [{ open: '/', src: 'cypress/e2e/cart.cy.js:4' }, { click: { css: '#add' }, src: 'cypress/e2e/cart.cy.js:5' }, { check: 'text', on: { css: '#total' }, is: '$10', src: ['cypress/e2e/cart.cy.js:7', 'cypress/e2e/cart.cy.js:99'] }] },
    { id: 'adds-two', title: 'Adds two', from: [{ file: 'cypress/e2e/cart.cy.js', test: 'adds two' }], steps: [{ open: '/', src: 'cypress/e2e/cart.cy.js:12' }, { check: 'text', on: { css: '#badge' }, contains: '2', src: 'cypress/support/cart.js:2' }] }] } },
  { name: 'made: scenarios, a sentence left out, an Outline with a row dropped', files: [
    { path: 'features/cart.feature', text: 'Feature: Cart\n\n  Scenario: Adds\n    Given I open the shop\n    When I add a product\n    Then the badge shows "1"\n\n  Scenario Outline: Adds <n>\n    Given I open the shop\n    Then the badge shows "<n>"\n\n    Examples:\n      | n  |\n      | 1  |\n      | 22 |\n' },
    { path: 'features/steps/cart_steps.py', text: "from behave import given, when, then\n\n\n@given('I open the shop')\ndef open_shop(context):\n    context.page.goto('https://shop.example.com/')\n\n\n@when('I add a product')\ndef add_product(context):\n    context.page.click('#add')\n\n\n@then('the badge shows \"{n}\"')\ndef badge_shows(context, n):\n    assert context.page.inner_text('#badge') == n\n" }],
  doc: { format: 'replayable-migration/1', source: { framework: 'selenium', language: 'python', part: 'features' }, settings: [], pieces: [], notConverted: [{ file: 'features/cart.feature', line: 6, test: 'Adds', what: 'the badge', why: 'left out here' }], tests: [
    { id: 'adds', title: 'Adds', from: [{ file: 'features/cart.feature', test: 'Adds' }], steps: [{ open: 'https://shop.example.com/', src: ['features/cart.feature:4', 'features/steps/cart_steps.py:6'] }, { click: { css: '#add' }, src: ['features/cart.feature:5', 'features/steps/cart_steps.py:11'] }] },
    { id: 'adds-n', title: 'Adds 1', from: [{ file: 'features/cart.feature', test: 'Adds <n>' }], steps: [{ open: 'https://shop.example.com/', src: 'features/steps/cart_steps.py:6' }, { check: 'text', on: { css: '#badge' }, is: '1', src: 'features/steps/cart_steps.py:16' }] }] } },
  { name: 'made: a request body, a password, a check that is looser and one that stands for many lines', files: [
    { path: 'e2e/orders.spec.js', text: "const { test, expect } = require('@playwright/test');\nconst { openTab } = require('./helpers');\n\ntest('shows the orders', async ({ page, request }) => {\n  await request.post('https://shop.example.com/api/seed', { data: { orders: 2 } });\n  await page.goto('https://shop.example.com/account');\n  await page.fill('#password', 'hunter2-secret');\n  await openTab(page, 'orders');\n  await expect(page.locator('#count')).toHaveText('2');\n  await expect(page.locator('#a')).toHaveText('A');\n  await expect(page.locator('#b')).toHaveText('B');\n  await expect(page.locator('#c')).toHaveText('C');\n  await expect(page.locator('#d')).toHaveText('D');\n});\n" },
    { path: 'e2e/helpers.js', text: "async function openTab(page, name) {\n  await page.evaluate((n) => window.showTab(n), name);\n}\n\nmodule.exports = { openTab };\n" }],
  doc: { format: 'replayable-migration/1', source: { framework: 'playwright', part: 'e2e' }, settings: [], pieces: [], notConverted: [{ file: 'e2e/helpers.js', line: 2, what: 'a tab opened by a script', why: 'a script of the page' }], tests: [
    { id: 'seeded', title: 'Seeded list count', from: [{ file: 'e2e/orders.spec.js', test: 'shows the orders' }], steps: [{ call: { method: 'POST', url: 'https://shop.example.com/api/seed', body: { orders: 2 } }, src: 'e2e/orders.spec.js:5' }, { open: 'https://shop.example.com/account', src: 'e2e/orders.spec.js:6' }, { type: 'hunter2-secret', into: { css: '#password' }, src: 'e2e/orders.spec.js:7' }, { check: 'text', on: { css: '#count' }, contains: '2', src: 'e2e/orders.spec.js:9' }, { check: 'textOnPage', text: 'A B C D', src: ['e2e/orders.spec.js:10', 'e2e/orders.spec.js:11', 'e2e/orders.spec.js:12', 'e2e/orders.spec.js:13'] }] }] } },
  { name: 'made: a helper written again in a comment, called by one test, its assertion cited by the other (protractor-multisite, handlingElements_(SDET).js:35)', files: [
    { path: 'specs/alerts.js', text: "describe('alerts', () => {\n/* the helper can also be written so:\n    waitForAlert(msg){\n        alert = browser.switchTo().alert();\n    }\n*/\n    let alert;\n    waitForAlert = (userText => {\n        alert = browser.switchTo().alert();\n        expect(alert.getText() ).toContain(userText);\n        alert.accept();\n    } );\n\n    it('adds a user', async () => {\n        browser.get('https://shop.example.com/');\n        element(by.css('#add')).click();\n        waitForAlert('User added');\n    });\n\n    it('opens the list', async () => {\n        browser.get('https://shop.example.com/');\n        element(by.css('#list')).click();\n    });\n});\n" }],
  doc: { format: 'replayable-migration/1', source: { framework: 'protractor', part: 'specs' }, settings: [], pieces: [], notConverted: [], tests: [
    { id: 'adds', title: 'Adds a user', from: [{ file: 'specs/alerts.js', test: 'adds a user' }], steps: [{ open: 'https://shop.example.com/', src: 'specs/alerts.js:15' }, { click: { css: '#add' }, src: 'specs/alerts.js:16' }, { dialog: 'accept', src: ['specs/alerts.js:9', 'specs/alerts.js:11'] }] },
    { id: 'list', title: 'Opens the list', from: [{ file: 'specs/alerts.js', test: 'opens the list' }], steps: [{ open: 'https://shop.example.com/', src: 'specs/alerts.js:21' }, { click: { css: '#list' }, src: 'specs/alerts.js:22' }, { dialog: 'accept', says: 'User added', src: 'specs/alerts.js:10' }] }] } },
];
function inputs() {
  const out = [];
  for (const name of fs.readdirSync(FIXTURES).filter(n => fs.statSync(path.join(FIXTURES, n)).isDirectory()).sort()) {
    const r = repository(path.join(FIXTURES, name));
    out.push({ name, ...r }, { name: `${name}, nothing cited`, ...r, doc: { ...r.doc, tests: withoutSrc(r.doc.tests), pieces: withoutSrc(r.doc.pieces) } }, { name: `${name}, nothing left out`, ...r, doc: { ...r.doc, notConverted: [] } });
  }
  for (const m of MADE) out.push({ name: m.name, doc: m.doc, files: m.files.map(f => ({ ...f, outside: !f.path.startsWith(`${m.doc.source.part}/`) })), data: [], texts: m.files.map(f => f.text), settings: [], part: `${m.doc.source.part}/` });
  return out;
}

test('the live checker is kept as it was', () => {
  // live/: the account, lines and strength of 2026-12-04 (3e3c974), with the one change account.js's
  // header names (and the product's name, changed for this edition). A change to them changes what is always asked: it needs a reason, and these sums again.
  const sum = (n) => crypto.createHash('sha256').update(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'live', n), 'utf8').replace(/\r\n/g, '\n')).digest('hex');
  assert.deepEqual(Object.fromEntries(['account.js', 'lines.js', 'strength.js'].map(n => [n, sum(n)])), {
    'account.js': 'b3625c9bdd69e1d3c59a8f69e4a1e4b98311da12c081e3f6c02c2c99307d0dd3',
    'lines.js': '465090b844a3f01fa2c95a31532fea2fe4abd4762c0b6969f658665e9e814008',
    'strength.js': 'b9f10baa3e84219b9b1efd9f119a6e485ee3b4ec434701f3652abfcfa86db584',
  });
});

test('the account asks everything the live checker of 2026-12-04 asks', () => {
  const all = inputs();
  assert.ok(all.length >= 3 * 60 + MADE.length, `${all.length} inputs`);
  let asked = 0;
  for (const x of all) {
    const before = asksOf(live.accountFor(x.doc, x.files, x.data)), now = asksOf(accountFor(x.doc, x.files, x.data));
    asked += before.size;
    assert.deepEqual([...before].filter(k => !now.has(k)), [], `${x.name}: what the live checker asks and the account does not`);
    // What it says is strange or a password of the code, as check-cli.js asks it.
    const strange = new Set(strangeIn(x.doc, [...x.texts, ...x.settings]).map(s => `${s.where} ${s.text}`));
    assert.deepEqual(live.notInCode(x.doc, live.wordsOfTexts([...x.texts, ...x.settings])).map(s => `${s.where} ${s.text}`).filter(k => !strange.has(k)), [], `${x.name}: strange`);
    // Passwords: all of them, but for the one exception (an address path given to a name ending in PATH, URL or ROUTE).
    const leaks = new Set(leaksIn(x.doc, x.files, x.part, x.settings)), texts = [...x.files.filter(f => !f.outside || live.AUTOMATION.test(f.text)).map(f => f.text), ...x.settings];
    const kept = live.secretValues(texts.map(withoutAddressPaths));
    assert.deepEqual([...live.secretValues(texts)].filter(v => !kept.has(v) && !/^\/\S+$/.test(v)), [], `${x.name}: only address paths are not passwords`);
    assert.deepEqual(live.leaksOf(x.doc, kept).filter(k => !leaks.has(k)), [], `${x.name}: passwords`);
  }
  assert.ok(asked > 250, `${asked} asks`);
});

test('without the live checker\'s asks, this checker alone would ask less: the union is what keeps them', () => {
  const short = inputs().filter((x) => { const before = asksOf(live.accountFor(x.doc, x.files, x.data)), now = asksOf(accountAlone(x.doc, x.files, x.data)); return [...before].some(k => !now.has(k)); }).map(x => x.name);
  for (const n of ['checker-review-4-b1-second-definition-any', 'checker-review-4-b2-should-fn-own-expect-same-line', 'checker-review-4-b3-block-end-swallows-helper', 'checker-review-4-b4-sentence-left-excuses-step', 'checker-review-4-b5b-body-key-holds-value-no-other-flag', MADE[3].name]) assert.ok(short.includes(n), `${n}: ${short.join(', ')}`);
  // withLive adds, and adds once: a test of the code it adds is counted, what is asked twice is said once.
  const a = { tests: 1, missingTests: [], missingAssertions: [{ file: 'a.js', line: 3, text: 'x', what: 'assertion', why: '', tests: ['one'] }], missingOthers: [], missingActions: [], missingValues: [{ file: 'a.js', line: 4, text: 'y', values: ['p'] }], unknownLines: [], crowded: [], differs: [{ at: 'a.js:5', how: 'h', note: 'a reason given here', text: '' }], unused: ['a.js:9'] };
  const b = { missingTests: [{ file: 'a.js', line: 1, test: 'two' }], missingAssertions: [{ file: 'a.js', line: 3, text: 'x', what: 'assertion', why: '', tests: ['two'] }, { file: 'a.js', line: 9, text: 'z', what: 'assertion', why: '', tests: [] }], missingOthers: [], missingActions: [], missingValues: [{ file: 'a.js', line: 4, text: 'y', values: ['p', 'q'] }], unknownLines: ['b.js:2 (there is no such file)'], crowded: [], differs: [{ at: 'a.js:5', how: 'h2', note: null, text: '' }, { at: 'a.js:6', how: 'h3', note: 'a reason given there', text: '' }] };
  const c = withLive(a, b);
  assert.deepEqual([c.tests, c.missingTests.length, c.missingAssertions.map(m => `${m.line} ${m.tests.join('+')}`), c.missingValues[0].values, c.unknownLines, c.differs.map(d => `${d.at} ${d.note ? 'read' : 'asks'}`), c.unused], [2, 1, ['3 one+two', '9 '], ['p', 'q'], ['b.js:2 (there is no such file)'], ['a.js:5 read', 'a.js:5 asks', 'a.js:6 read'], []]);
  assert.deepEqual(asksOf(withLive(c, b)), asksOf(c), 'asked once');
  // Two tests whose steps differ at the same line are two differences: the live one of the second test is kept.
  const one = { tests: 1, missingTests: [], missingAssertions: [], missingOthers: [], missingActions: [], missingValues: [], unknownLines: [], crowded: [], unused: [], differs: [{ at: 'f.feature:4', how: 'h', note: null, text: '', where: 'tests[0].steps[1]' }] };
  const two = { missingTests: [], missingAssertions: [], missingOthers: [], missingActions: [], missingValues: [], unknownLines: [], crowded: [], differs: [{ at: 'f.feature:4', how: 'h', note: null, text: '', where: 'tests[0].steps[1]' }, { at: 'f.feature:4', how: 'h', note: null, text: '', where: 'tests[1].steps[1]' }] };
  assert.deepEqual(withLive(one, two).differs.map(d => d.where), ['tests[0].steps[1]', 'tests[1].steps[1]']);
});

test('a test the code expects to fail: as the code marks it, on the test, its class, its module or its describe; or the mark left out', () => {
  const why = 'a known fault of the site';
  const P = (name, file, more = {}) => ({ id: name, from: [{ file, test: name }], steps: [{ open: '/' }], ...more });
  const run = (code, tests, { data = [], notConverted = [] } = {}) => { const a = accountFor({ source: { framework: 'x' }, pieces: [], notConverted, tests }, code, data); return [...a.missingOthers.filter(m => /expected to fail/.test(m.what)).map(m => `${m.file}:${m.line} ${/condition/.test(m.why) ? 'cannot be said' : 'asked'}`), ...a.differs.filter(d => /expect|xfail|mayPass/.test(d.how)).map(d => `${d.at} ${/mayPass"\)$/.test(d.how) ? 'lets it pass' : /"mayPass": true$/.test(d.how) ? 'needs mayPass' : /own$/.test(d.how) ? 'two tests' : 'made up'}${d.note ? ' [noted]' : ''}`)]; };
  const py = (decorator, more = '') => [at('tests/test_p.py', `import pytest\n${more}\n${decorator}\ndef test_a(page):\n    page.goto("/")\n\ndef test_b(page):\n    page.goto("/")\n`)];
  const mark = (over = {}) => [P('test_a', 'tests/test_p.py', { expectedToFail: why, ...over }), P('test_b', 'tests/test_p.py')];
  const plain = [P('test_a', 'tests/test_p.py'), P('test_b', 'tests/test_p.py')];
  // pytest: strict, plain (a pass is fine too), and plain where the settings make every xfail strict.
  const strict = py('@pytest.mark.xfail(strict=True, reason="sort, see #12")');
  assert.deepEqual([run(strict, mark()), run(strict, mark({ mayPass: true })), run(strict, plain)], [[], ['tests/test_p.py:3 lets it pass'], ['tests/test_p.py:3 asked']]);
  const soft = py('@pytest.mark.xfail(reason="sort")');
  assert.deepEqual([run(soft, mark()), run(soft, mark({ mayPass: true }))], [['tests/test_p.py:3 needs mayPass'], []]);
  for (const [file, text] of [['pytest.ini', '[pytest]\nxfail_strict = true\n'], ['pyproject.toml', '[tool.pytest.ini_options]\nxfail_strict=True\n'], ['setup.cfg', '[tool:pytest]\nxfail_strict = 1\n']]) assert.deepEqual(run(soft, mark(), { data: [[file, 3, text]] }), [], file);
  assert.deepEqual(run(soft, mark({ mayPass: true }), { data: [['pytest.ini', 2, '[pytest]\nxfail_strict = true\n']] }), ['tests/test_p.py:3 lets it pass']);
  assert.deepEqual(run(py('@pytest.mark.xfail'), mark({ mayPass: true })), [], 'without parentheses');
  assert.deepEqual(run(py('@pytest.mark.xfail(\n    strict=True,\n    reason="over lines",\n)'), mark()), []);
  assert.deepEqual(run(py('@unittest.expectedFailure', 'import unittest'), mark()), []);
  // What the file cannot say: a condition, one error, not run, some rows. Listed, it is fine.
  for (const d of ['@pytest.mark.xfail(sys.platform == "win32", reason="x")', '@pytest.mark.xfail(condition=ON_CI, reason="x")', '@pytest.mark.xfail(raises=ValueError)', '@pytest.mark.xfail(run=False)', '@pytest.mark.xfail(strict=STRICT)', '@pytest.mark.parametrize("n", [1, pytest.param(2, marks=pytest.mark.xfail)])']) {
    assert.deepEqual([run(py(d), mark()), run(py(d), plain)], [['tests/test_p.py:3 cannot be said'], ['tests/test_p.py:3 cannot be said']], d);
    assert.deepEqual(run(py(d), plain, { notConverted: [{ file: 'tests/test_p.py', test: 'test_a', line: 3, what: 'expected to fail on Windows', why: 'a run does not know its system' }] }), [], d);
  }
  // pytest.xfail() where it is reached.
  const reached = [at('tests/test_p.py', 'import pytest\n\ndef test_a(page):\n    if page.title() == "x":\n        pytest.xfail("duplicate emails")\n    pytest.fail("no")\n')];
  assert.deepEqual(run(reached, [P('test_a', 'tests/test_p.py')]), ['tests/test_p.py:5 cannot be said']);
  // On its class (a decorator, its pytestmark) and on its module; not on a test outside the class.
  const cls = (head) => [at('tests/test_c.py', `import pytest\n\n${head}\nclass TestShop:\n    def test_a(self, page):\n        page.goto("/")\n\ndef test_b(page):\n    page.goto("/")\n`)];
  assert.deepEqual(run(cls('@pytest.mark.xfail(strict=True)'), [P('test_a', 'tests/test_c.py', { expectedToFail: why }), P('test_b', 'tests/test_c.py')]), []);
  assert.deepEqual(run(cls('@pytest.mark.xfail(strict=True)'), [P('test_a', 'tests/test_c.py'), P('test_b', 'tests/test_c.py')]), ['tests/test_c.py:3 asked']);
  const classMark = [at('tests/test_c.py', 'import pytest\n\nclass TestShop:\n    pytestmark = [pytest.mark.smoke,\n                  pytest.mark.xfail(strict=True)]\n\n    def test_a(self, page):\n        page.goto("/")\n')];
  assert.deepEqual([run(classMark, [P('test_a', 'tests/test_c.py', { expectedToFail: why })]), run(classMark, [P('test_a', 'tests/test_c.py')])], [[], ['tests/test_c.py:4 asked']]);
  const moduleMark = py('', 'pytestmark = pytest.mark.xfail(strict=True)');
  assert.deepEqual(run(moduleMark, mark()), ['tests/test_p.py:2 asked'], 'test_b is in the module too');
  assert.deepEqual(run(moduleMark, [P('test_a', 'tests/test_p.py', { expectedToFail: why }), P('test_b', 'tests/test_p.py', { expectedToFail: why })]), []);
  // JavaScript: at the head, in it, in its describe, where it closes; a condition cannot be said.
  const js = (text) => [at('a.spec.ts', text)];
  const one = (more = {}) => [P('one', 'a.spec.ts', { expectedToFail: why, ...more })];
  for (const text of ["test.fail('one', async ({ page }) => {\n  await page.goto('/');\n});", "it.failing('one', async () => {\n  await page.goto('/');\n});", "test('one', async ({ page }) => {\n  test.fail();\n  await page.goto('/');\n});", "test.describe('d', () => {\n  test.fail();\n  test('one', async ({ page }) => {\n    await page.goto('/');\n  });\n});"]) {
    assert.deepEqual([run(js(text), one()), run(js(text), [P('one', 'a.spec.ts')]).length, run(js(text), one({ mayPass: true })).length], [[], 1, 1], text);
  }
  assert.deepEqual(run(js("test('one', async ({ page, browserName }) => {\n  test.fail(browserName === 'webkit', 'not there');\n  await page.goto('/');\n});"), one()), ['a.spec.ts:2 cannot be said']);
  assert.deepEqual(run(js("test.describe('d', () => {\n  test('other', async ({ page }) => {\n    test.fail();\n  });\n  test('one', async ({ page }) => {\n    await page.goto('/');\n  });\n});"), [P('one', 'a.spec.ts')]), [], 'another test\'s own mark');
  const cc = [at('s_test.js', "Feature('s');\n\nScenario('one', ({ I }) => {\n  I.amOnPage('/');\n}).fails();\n\nScenario('two', ({ I }) => {\n  I.amOnPage('/');\n}).throws(/checked/);\n")];
  assert.deepEqual(run(cc, [P('one', 's_test.js', { expectedToFail: why }), P('two', 's_test.js')]), ['s_test.js:9 cannot be said']);
  assert.deepEqual(run(cc, [P('one', 's_test.js'), P('two', 's_test.js', { expectedToFail: why })]), ['s_test.js:5 asked', 's_test.js:9 cannot be said']);
  // Nothing in the code says it: made up, or explained in the test's note; and a test of a marked and an unmarked one.
  assert.deepEqual(run(py('@pytest.mark.smoke'), mark()), ['tests/test_p.py:4 made up']);
  assert.deepEqual(run(py('@pytest.mark.smoke'), mark({ note: 'RSpec: pending in the code' })), ['tests/test_p.py:4 made up [noted]']);
  const both = [{ id: 'ab', from: [{ file: 'tests/test_p.py', test: 'test_a' }, { file: 'tests/test_p.py', test: 'test_b' }], steps: [{ open: '/' }], expectedToFail: why }];
  assert.deepEqual(run(strict, both), ['tests/test_p.py:7 two tests']);
  assert.deepEqual(run(strict, [{ ...both[0], expectedToFail: undefined }]), ['tests/test_p.py:3 asked']);
});
