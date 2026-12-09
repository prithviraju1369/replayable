// What the review of 2026-12-06 found the checker silent about, or wrong about: a test the code skips,
// a longer wait, two assertions on one line, rows written as numbers, a loop converted as its first
// item, and four right conversions the live checker of 2026-12-04 calls wrong.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountFor, accountAlone, skippedAlways, rowsCounted, liveMisread } from './account.js';
import * as live from './live/account.js';
import { waitsShorter, assertionsOnLine } from './strength.js';

const settings = [{ file: '*', all: 'settings', what: 'the settings of the run', why: 'a run has its own' }];
const F = 'e2e/a.spec.ts';
const pw = (...body) => [{ path: F, text: `import { test, expect } from '@playwright/test';\ntest('t', async ({ page }) => {\n  await page.goto('https://shop.example.com/');\n${body.map(l => `  ${l}`).join('\n')}\n});\n` }];
const doc = (steps, { framework = 'playwright', test: more = {}, notConverted = settings, file = F, name = 't' } = {}) => ({ source: { framework }, pieces: [], notConverted, tests: [{ id: 't', title: 't', from: [{ file, test: name }], steps, ...more }] });
const open = { open: '{{BASE_URL}}/', src: `${F}:3` };
const hows = (a) => a.differs.filter(d => !d.note).map(d => d.how.replace(/:.*$/, ''));

test('a test the code skips whatever happens is listed, not converted; one skipped on a condition runs', () => {
  const run = (path, text, name, { note, notConverted = settings } = {}) => accountFor(doc([{ open: '{{BASE_URL}}/' }], { file: path, name, notConverted, test: note ? { note } : {} }), [{ path, text }], []).differs.filter(d => /skips this test/.test(d.how)).map(d => `${d.at}${d.note ? ' said' : ''}`);
  const js = (head, inside = '') => `import { test, expect } from '@playwright/test';\n${head}\n${inside}  await page.goto('/');\n});\n`;
  assert.deepEqual(run('a.spec.ts', js("test.skip('one', async ({ page }) => {"), 'one'), ['a.spec.ts:2']);
  assert.deepEqual(run('a.spec.ts', js("test.fixme('one', async ({ page }) => {"), 'one'), ['a.spec.ts:2']);
  assert.deepEqual(run('a.spec.ts', js("test('one', async ({ page }) => {", '  test.skip();\n'), 'one'), ['a.spec.ts:3']);
  assert.deepEqual(run('a.spec.ts', "import { test } from '@playwright/test';\ntest.describe.skip('d', () => {\n  test('one', async ({ page }) => {\n    await page.goto('/');\n  });\n});\n", 'one'), ['a.spec.ts:2']);
  assert.deepEqual(run('a.spec.js', "describe('d', () => {\n  xit('one', () => {\n    cy.visit('/');\n  });\n});\n", 'one'), ['a.spec.js:2']);
  assert.deepEqual(run('tests/test_a.py', 'import pytest\n\n@pytest.mark.skip(reason="x")\ndef test_one(page):\n    page.goto("/")\n', 'test_one'), ['tests/test_a.py:3']);
  assert.deepEqual(run('src/test/java/ATest.java', 'class ATest {\n  @Test\n  @Disabled("later")\n  void one() {\n    driver.get("/");\n  }\n}\n', 'one'), ['src/test/java/ATest.java:3']);
  // It runs somewhere, or it is not skipped at all: nothing is asked.
  assert.deepEqual(run('a.spec.ts', js("test('one', async ({ page, browserName }) => {", "  test.skip(browserName === 'firefox', 'not there');\n"), 'one'), []);
  assert.deepEqual(run('tests/test_a.py', 'import pytest, sys\n\n@pytest.mark.skipif(sys.platform == "win32", reason="x")\ndef test_one(page):\n    page.goto("/")\n', 'test_one'), []);
  assert.deepEqual(run('a.spec.ts', js("test('one', async ({ page }) => {"), 'one'), []);
  // The test's note says why it runs here, or the line of the skip is left out with the reason.
  assert.deepEqual(run('a.spec.ts', js("test.skip('one', async ({ page }) => {"), 'one', { note: 'The team wants this one run here although the code skips it' }), ['a.spec.ts:2 said']);
  assert.deepEqual(run('a.spec.ts', js("test.skip('one', async ({ page }) => {"), 'one', { notConverted: [...settings, { file: 'a.spec.ts', line: 2, what: 'the skip', why: 'the team runs it here on purpose' }] }), []);
  assert.equal(skippedAlways(['it("x", () => {', '  cy.visit("/")', '})'], { from: 1, to: 3 }), null);
});

test('a wait the code gives its check that is longer than a check waits is "within" on the step', () => {
  const step = { check: 'shown', on: { css: '.a' } };
  assert.match(waitsShorter("await expect(page.locator('.a')).toBeVisible({ timeout: 60000 });", step), /waits up to 60 seconds for this, the check 10 seconds: say it with "within": 60000/);
  assert.match(waitsShorter("cy.get('.a', { timeout: 30_000 }).should('be.visible')", step), /30 seconds/);
  assert.match(waitsShorter('expect(page.locator(".a")).to_be_visible(timeout=600000)', step), /"within": 120000/, 'no more than a step may wait');
  assert.equal(waitsShorter("await expect(page.locator('.a')).toBeVisible({ timeout: 60000 });", { ...step, within: 60000 }), null);
  assert.match(waitsShorter("await expect(page.locator('.a')).toBeVisible({ timeout: 60000 });", { ...step, within: 20000 }), /the check 20 seconds/);
  // The usual wait, a shorter one, or no number of milliseconds on the line: nothing to say.
  for (const line of ["await expect(a).toBeVisible({ timeout: 10000 });", "await expect(a).toBeVisible({ timeout: 5000 });", 'await expect(a).toBeVisible();', 'WebDriverWait(driver, timeout=30).until(shown)']) assert.equal(waitsShorter(line, step), null, line);
  assert.equal(waitsShorter("await page.click('.a', { timeout: 60000 });", { click: { css: '.a' } }), null, 'only a check is asked');
  // In the account: asked without a note, read with one.
  const line = "await expect(page.locator('.a')).toBeVisible({ timeout: 60000 });";
  assert.deepEqual(hows(accountFor(doc([open, { ...step, src: `${F}:4` }]), pw(line), [])), ['the code waits up to 60 seconds for this, the check 10 seconds']);
  assert.deepEqual(hows(accountFor(doc([open, { ...step, within: 60000, src: `${F}:4` }]), pw(line), [])), []);
});

test('two assertions written on one line are two checks', () => {
  assert.equal(assertionsOnLine("await expect(a).toBeVisible(); await expect(b).toBeVisible();"), 2);
  assert.equal(assertionsOnLine("await expect(a).toHaveText('x; expect(y)');"), 1, 'a text is a text');
  assert.equal(assertionsOnLine('for (let i = 0; i < 3; i++) { await page.click(".a"); }'), 0);
  const line = "await expect(page.locator('.a')).toBeVisible(); await expect(page.locator('.b')).toBeVisible();";
  const a = { check: 'shown', on: { css: '.a' }, src: `${F}:4` }, b = { check: 'shown', on: { css: '.b' }, src: `${F}:4` };
  assert.deepEqual(hows(accountFor(doc([open, a]), pw(line), [])), ['the line holds 2 assertions, and one check stands for it']);
  assert.deepEqual(hows(accountFor(doc([open, a, b]), pw(line), [])), []);
});

test('the rows a test runs with are counted where the code writes them, also when they are numbers or one letter', () => {
  const cells = (rows) => rows && rows.map(r => r.cells.join('|'));
  assert.deepEqual(cells(rowsCounted('@pytest.mark.parametrize("n", [1, 2, 3, 4])\ndef test_it(driver, n):', 4, true)), ['1', '2', '3', '4']);
  assert.deepEqual(cells(rowsCounted('@pytest.mark.parametrize("a,b", [\n  (1, "x"),  # first\n  pytest.param(2, "y", id="two"),\n  pytest.param(3, "z", marks=pytest.mark.skip(reason="later")),\n  pytest.param(4, "#w", marks=pytest.mark.xfail),\n])\ndef test_it(a, b):', 4, true)), ['1|x', '2|y', '4|#w'], 'a row that is always skipped is none; a comment is none');
  assert.deepEqual(cells(rowsCounted(' @ParameterizedTest @CsvSource({"alice,1","bob,2","carol,3"}) void t(String u, int n) {', 5)), ['alice|1', 'bob|2', 'carol|3']);
  assert.deepEqual(cells(rowsCounted(' @ParameterizedTest @ValueSource(ints = {1, 2, 3}) void t(int n) {', 5)), ['1', '2', '3']);
  assert.deepEqual(cells(rowsCounted('[TestCase("a", 1)]\n[TestCase("b", 2, TestName = "second")]\npublic void T(string u, int n) {', 5)), ['a|1', 'b|2']);
  // What cannot be counted is not guessed: a list made elsewhere, two lists that multiply.
  assert.equal(rowsCounted('@pytest.mark.parametrize("n", CASES)\ndef test_it(n):', 4, true), null);
  assert.equal(rowsCounted('@pytest.mark.parametrize("a", [1,2])\n@pytest.mark.parametrize("b", [3,4])\ndef test_it(a, b):', 4, true), null);
  assert.equal(rowsCounted('def test_it(n):', 4, true), null);
  // In the account: four pages in the code, two rows in the file.
  const PF = 'tests/test_a.py';
  const py = [{ path: PF, text: 'import pytest\nfrom selenium.webdriver.common.by import By\n\n@pytest.mark.parametrize("n", [1, 2, 3, 4])\ndef test_it(driver, n):\n    driver.get("https://shop.example.com/?page=" + str(n))\n    assert driver.find_element(By.CSS_SELECTOR, ".msg").text == str(n)\n' }];
  const file = (rows) => ({ source: { framework: 'selenium', language: 'python' }, pieces: [], notConverted: settings, tests: [{ id: 'it', title: 'page ${n}', from: [{ file: PF, test: 'test_it' }], rows, steps: [{ open: '{{BASE_URL}}/?page=${n}', src: `${PF}:6` }, { check: 'text', on: { css: '.msg' }, is: '${n}', src: `${PF}:7` }] }] });
  assert.deepEqual(accountFor(file([{ id: '1', n: '1' }, { id: '2', n: '2' }]), py, []).missingValues.map(m => [m.text, m.values]), [['the rows of the test', ['3', '4']]]);
  assert.deepEqual(accountFor(file([1, 2, 3, 4].map(n => ({ id: String(n), n: String(n) }))), py, []).missingValues, []);
});

test('an assertion in a loop of the code is checked for each item, not for the first alone', () => {
  const inLoop = pw("for (const n of ['a','b','c']) {", "  await expect(page.locator('#'+n)).toBeVisible();", '}');
  const one = { check: 'shown', on: { css: '#a' }, src: `${F}:5` };
  const said = 'the line stands in a loop of the code, and one check of one element stands for it';
  assert.deepEqual(hows(accountFor(doc([open, one]), inLoop, [])), [said]);
  // A check for each, a loop in the file, a test with rows, or a reason a person reads.
  assert.deepEqual(hows(accountFor(doc([open, one, { ...one, on: { css: '#b' } }, { ...one, on: { css: '#c' } }]), inLoop, [])), []);
  assert.deepEqual(hows(accountFor(doc([open, { forEach: ['a', 'b', 'c'], as: 'n', steps: [{ check: 'shown', on: { css: '#${n}' }, src: `${F}:5` }] }]), inLoop, [])), []);
  assert.deepEqual(hows(accountFor(doc([open, { check: 'shown', on: { css: '#${n}' }, src: `${F}:5` }], { test: { rows: [{ id: 'a', n: 'a' }, { id: 'b', n: 'b' }, { id: 'c', n: 'c' }] } }), inLoop, [])), []);
  assert.deepEqual(hows(accountFor(doc([open, { ...one, note: 'The three are one row of the menu: when the first is shown, all are' }]), inLoop, [])), []);
  // A loop over what the page gives, on one line; a check that takes them all stands for it.
  const overPage = pw("const items = await page.locator('li').allTextContents();", "for (const i of items) { expect(i).toContain('x'); }");
  assert.deepEqual(hows(accountFor(doc([open, { check: 'text', on: { css: 'li', nth: 0 }, contains: 'x', src: `${F}:5` }]), overPage, [])), [said]);
  assert.deepEqual(hows(accountFor(doc([open, { check: 'list', items: { css: 'li' }, every: { contains: 'x' }, src: `${F}:5` }]), overPage, [])).filter(h => h === said), []);
  // A loop that counts tries again or goes by number: it is not asked. Nor is a line outside every loop.
  const counted = pw('for (let i = 0; i < 3; i++) {', "  await expect(page.locator('#a')).toBeVisible();", '}');
  assert.deepEqual(hows(accountFor(doc([open, one]), counted, [])), []);
  assert.deepEqual(hows(accountFor(doc([open, { ...one, src: `${F}:4` }]), pw("await expect(page.locator('#a')).toBeVisible();"), [])), []);
});

test('four sentences of the live checker that call a right conversion wrong are not carried over; a wrong one still is caught', () => {
  const judge = (line, step) => { const d = doc([open, { ...step, src: `${F}:4` }]); return { live: live.accountFor(d, pw(line), []).differs.map(x => x.how), alone: accountAlone(d, pw(line), [], []).differs.map(x => x.how), now: accountFor(d, pw(line), []).differs.map(x => x.how) }; };
  for (const [line, step] of [
    ["await expect(page.locator('.a')).not.toBeInViewport();", { check: 'notInView', on: { css: '.a' } }],
    ["await expect(page.locator('.a')).not.toBeDisabled();", { check: 'enabled', on: { css: '.a' } }],
    ["await expect(page.locator('.a')).not.toBeEnabled();", { check: 'disabled', on: { css: '.a' } }],
    ["await expect(page.locator('.a')).not.toHaveCount(2);", { check: 'count', on: { css: '.a' }, isNot: 2 }],
  ]) {
    const j = judge(line, step);
    assert.equal(j.live.length, 1, `the live checker calls it wrong: ${line}`);
    assert.ok(liveMisread({ how: j.live[0], text: line }), line);
    assert.deepEqual([j.alone, j.now], [[], []], line);
  }
  // The opposite conversion is wrong, and said: this checker reads the line as it is written.
  assert.equal(judge("await expect(page.locator('.a')).not.toBeDisabled();", { check: 'disabled', on: { css: '.a' } }).now.length, 1);
  assert.equal(judge("await expect(page.locator('.a')).not.toBeInViewport();", { check: 'inView', on: { css: '.a' } }).now.length, 1);
  assert.equal(judge("await expect(page.locator('.a')).not.toHaveCount(2);", { check: 'count', on: { css: '.a' }, atLeast: 3 }).now.length, 1);
  // The same sentence said of another line is the live checker's ask, kept as every other.
  assert.equal(liveMisread({ how: 'the code says disabled, the check is "enabled"', text: "await expect(page.locator('.a')).toBeDisabled();" }), false);
  assert.equal(liveMisread({ how: 'the code says how many, the check says at least or at most', text: "await expect(page.locator('.a')).toHaveCount(2);" }), false);
});
