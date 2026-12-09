// What the page does by itself that the framework of a test's code fails it for (corpus round of
// 2026-12-04, designs/page-events.md and its review): a dialog no line answers (WebDriver's
// "unexpected alert open"), an error the page throws that nothing catches (Cypress). It is the
// TEST's setting "Fail a step when the page…" (sessions.fail_when, APP-SIDE.md feature 9), which
// the import fills, only for a file checked with the kit that knows { "pageErrors": "ignore" }
// (HABITS 2). A step carries no mark of it; the engine reads it from the job (runner
// pageEvents.test.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { problemsOf, HABITS } from './format.js';
import { compileSteps, compileFile, habitsOf, stepsFingerprint, failWhenOf } from './compile.js';
import { sanitizeCode, browserNeeds } from './stepCode.js';
import { accountFor, accountOf } from './account.js';
import { neededApp, neededAppFor, CODE_APP_5 } from '../stepVersions.js';

const L = { css: '#a' };
const aTest = (id, steps) => ({ id, title: id, from: [{ file: 'a.cy.js', test: id }], steps });
const file = (framework, tests, more = {}) => ({ format: 'replayable-migration/1', source: { framework }, settings: [], pieces: [], notConverted: [], tests, account: { kit: 4, habits: HABITS }, ...more });
const rows = (steps, f, habits = 2) => compileSteps([].concat(steps), { habits: habitsOf(f, { habits }) }).rows;
// The setting a test of this framework gets from the import.
const settingOf = (f, steps = STEPS, habits = HABITS) => compileFile({ ...file(f, [aTest('t', steps)]), account: { kit: 4, habits } }).tests[0].failWhen;
const STEPS = [{ open: 'https://x.test/', src: 'a.cy.js:2' }, { click: L, src: 'a.cy.js:3' }, { type: 'x', into: L }, { check: 'shown', on: L, src: 'a.cy.js:5' }];

test('WebDriver\'s habit: the test fails a step when the page asks a question no step answers, for names that surely drive WebDriver', () => {
  assert.ok(HABITS >= 2, 'the kit that knows it');
  for (const f of ['selenium', 'Selenium WebDriver', 'selenide', 'protractor', 'watir', 'nightwatch', 'robot seleniumlibrary', 'Robot Framework (SeleniumLibrary)']) assert.deepEqual(settingOf(f), { question: true }, f);
  // A bare "robot" is written for the Browser library too, which Playwright drives; Capybara and
  // Serenity may drive another browser.
  for (const f of ['robot', 'robot browser library', 'capybara', 'serenity', 'webdriverio', 'playwright', 'puppeteer', 'testcafe', 'appium', '']) assert.equal(settingOf(f), null, f);
  // A file of an earlier kit compiles as it did.
  for (const h of [0, 1]) assert.equal(settingOf('selenium', STEPS, h), null, String(h));
  // No step carries it.
  for (const f of ['selenium', 'cypress']) assert.ok(rows(STEPS, f).every(r => r.code?.dialogs !== 'fail' && r.code?.errors === undefined), f);
});

test('Cypress\'s habit: the test fails a step when the page\'s scripts throw an error nothing catches, unless the test lets them pass, wherever it says so', () => {
  assert.deepEqual(settingOf('cypress'), { scriptError: true });
  for (const h of [0, 1]) assert.equal(settingOf('cypress', STEPS, h), null, String(h));
  for (const f of ['playwright', 'selenium', 'webdriverio', 'testcafe']) assert.equal(settingOf(f)?.scriptError, undefined, f);
  // Cypress's yes to a dialog stays on the step, as before.
  assert.deepEqual(rows(STEPS, 'cypress').map(r => r.code?.dialogs ?? '-'), ['accept', '-', '-', '-']);
  // { "pageErrors": "ignore" }: no step of its own, and the test does not fail on them, first, last
  // or inside a condition (Cypress takes the handler before the first command runs).
  const ignore = { pageErrors: 'ignore', src: 'a.cy.js:6' };
  for (const steps of [[ignore, ...STEPS], [...STEPS, ignore], [...STEPS.slice(0, 2), { ifShown: L, steps: [ignore] }, ...STEPS.slice(2)]]) {
    assert.deepEqual(rows(steps, 'cypress').map(r => r.action_type), ['navigate', 'click', 'fill', 'assert-element-visible']);
    assert.equal(settingOf('cypress', steps), null);
  }
  assert.equal(failWhenOf(habitsOf('cypress', { habits: 2 }), [{ ifShown: L, steps: [{ ifShown: L, steps: [ignore] }] }]), null);
  // A habit is no check: a test that only opens pages still never reads "Passed".
  const opens = compileFile(file('cypress', [aTest('t', [{ open: 'https://x.test/' }])])).tests[0];
  assert.deepEqual([opens.checks, opens.failWhen], [0, { scriptError: true }]);
  // Read from the account the checker wrote into the file.
  for (const account of [{ kit: 4, habits: 1 }, { kit: 4 }, null]) assert.equal(compileFile({ ...file('cypress', [aTest('t', STEPS)]), account }).tests[0].failWhen, null, JSON.stringify(account));
});

test('the word is "ignore" alone; tests that differ only in it share their steps, and each keeps its own setting', () => {
  const said = (s) => problemsOf(file('cypress', [aTest('t', [{ open: 'https://x.test/' }, s])])).map(p => p.what).join('\n');
  assert.equal(said({ pageErrors: 'ignore', src: 'cypress/support/e2e.ts:28' }), '');
  for (const v of ['fail', true, 'off']) assert.match(said({ pageErrors: v }), /"pageErrors" is "ignore"/, String(v));
  assert.match(said({ pageErrors: 'ignore', on: L }), /"on" does not go with "pageErrors"/);
  // The same "sign in" in four tests, two of which let errors pass: one shared test, run by each of
  // them with its own setting (the setting of the test being run counts for the steps it runs).
  const signIn = { id: 'signIn', steps: [{ open: 'https://x.test/login' }, { type: 'a', into: L }, { type: 'b', into: { css: '#b' } }, { click: { css: '#go' } }] };
  const doc = (h) => ({ ...file('cypress', ['a', 'b', 'c', 'd'].map(id => aTest(id, [...(id > 'b' ? [{ pageErrors: 'ignore', src: 'a.cy.js:1' }] : []), { use: 'signIn' }, { check: 'shown', on: { css: `#${id}` } }])), { pieces: [signIn] }), account: { kit: 4, habits: h } });
  const out = compileFile(doc(2));
  assert.deepEqual(out.shared.map(s => s.usedBy.join()), ['a,b,c,d']);
  assert.deepEqual(out.tests.map(t => [t.key ?? t.title, t.failWhen]), [['a', { scriptError: true }], ['b', { scriptError: true }], ['c', null], ['d', null]]);
  assert.equal(out.shared[0].failWhen, undefined, 'shared steps have none of their own');
  assert.equal(compileFile(doc(1)).shared.length, 1);
});

test('the setting is not part of a step: stored steps keep their hash, and a word of an earlier build is read as nothing', () => {
  for (const f of ['selenium', 'cypress']) assert.equal(stepsFingerprint(rows(STEPS, f, 2)), stepsFingerprint(rows(STEPS, f, 1)), f);
  // Copied, exported, saved from the test's page: only Cypress's yes to a dialog is a step's word.
  assert.deepEqual(sanitizeCode({ dialogs: 'accept' }), { dialogs: 'accept' });
  for (const bad of [{ dialogs: 'fail', errors: 'fail' }, { dialogs: 'fail' }, { errors: 'fail' }, { dialogs: 'yes' }, { errors: 'ignore' }, { errors: true }, { dialogs: 'dismiss' }]) assert.equal(sanitizeCode(bad), null, JSON.stringify(bad));
});

test('a test with the setting needs app 1.1.39 and a run on a computer or in the cloud; its steps alone need nothing more', () => {
  const plain = STEPS.filter(s => s.check !== 'shown');
  for (const f of ['selenium', 'cypress']) {
    const t = compileFile(file(f, [aTest('t', plain)])).tests[0];
    assert.notEqual(neededApp(t.rows), CODE_APP_5, f);
    assert.equal(neededAppFor(t.rows, { failWhen: t.failWhen }), CODE_APP_5, f);
    // (Cypress's visit is done as the code does it, as before: its own rule.)
    assert.deepEqual(rows(plain, f, 2).map(browserNeeds), rows(plain, f, 1).map(browserNeeds), f);
  }
  // A step stored with a word of an earlier build needs nothing for it.
  const old = { action_type: 'wait', value: '1', code: { dialogs: 'fail', errors: 'fail' } };
  assert.notEqual(neededApp([old]), CODE_APP_5); assert.notEqual(browserNeeds(old), 'never');
});

test('the checker: errors are let pass only where the code lets them pass, and the account says which habits a run keeps', () => {
  const code = "describe('x', () => {\n  it('one', () => {\n    cy.visit('/a');\n    cy.get('#b').click();\n    cy.get('#c').should('be.visible');\n    cy.on('uncaught:exception', () => false);\n  });\n});\n";
  const steps = [{ open: '{{BASE_URL}}/a', src: 'a.cy.js:3' }, { click: { css: '#b' }, src: 'a.cy.js:4' }, { check: 'shown', on: { css: '#c' }, src: 'a.cy.js:5' }];
  const look = (more) => accountFor(file('cypress', [aTest('one', [...more, ...steps])]), [{ path: 'a.cy.js', text: code }]);
  const differs = (more) => look(more).differs.map(d => `${d.at} ${d.how}`).join('\n');
  // Cited: first in the test, as the kit says, and also where the line stands.
  assert.equal(differs([{ pageErrors: 'ignore', src: 'a.cy.js:6' }]), '');
  assert.equal(differs([]), '');
  // Another line, or none: it differs.
  assert.match(differs([{ pageErrors: 'ignore', src: 'a.cy.js:4' }]), /^a\.cy\.js:4 the step lets errors the page throws pass, and no line it cites does/);
  assert.match(differs([{ pageErrors: 'ignore' }]), /^test one the step lets errors the page throws pass/);
  // A note that says why is read by a person, as every other difference.
  assert.equal(look([{ pageErrors: 'ignore', note: 'the support file lets them pass for every test' }]).differs[0].note, 'the support file lets them pass for every test');
  assert.equal(accountOf(look([{ pageErrors: 'ignore', src: 'a.cy.js:6' }]), 'x').habits, HABITS);
});
