// What a test brought from code can say since the review of 2026-12-06, and what its framework's habits
// keep from the kit of habits 4:
//   words   steps only when a remembered value is so ("ifValue", with "status": true in what a call
//           remembers), a click by script ("script"), files dropped onto the page ("dropped"), a scroll
//           by a distance ({ "by": 400 }), axe's best-practice rules ("bestPractice"), a call that may
//           answer anything ("status": "any"); a dialog step that names its kind is a check
//   habits  what is transparent is hidden for WebDriver's isDisplayed too; Cypress's request fails on
//           400 and above also beside rules about its answer; a piece that opens a test's first page
//           stays in a test that stores a value before it
// A file of an earlier kit compiles to the steps it had.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { problemsOf, isCheck, countChecks, countConditional, testsOf, HABITS, VALUE_CONDITIONS, namedSecret } from './format.js';
import { compileSteps, compileFile, habitsOf, checksIn, stepsFingerprint } from './compile.js';
import { sanitizeCode, browserNeeds, recorderNeeds, RECORDER_5 } from './stepCode.js';
import { accountFor } from './account.js';
import { neededApp, CODE_APP, CODE_APP_3, CODE_APP_5, CODE_APP_6 } from '../stepVersions.js';
import { unrollBlocks, parseBlock, VALUE_CONDITION_OPS } from '../stepBlocks.js';
import { guessSecret } from '../variables.js';

const L = { css: '#a' };
const SETTINGS = [{ name: 'BASE_URL', value: 'https://shop.example.com' }, { name: 'PLAN', value: 'pro' }, { name: 'REGION' }, { name: 'PASSWORD', secret: true }, { name: 'PLAINLY', secret: true }];
const file = (framework, tests, more = {}) => ({ format: 'replayable-migration/1', source: { framework }, settings: SETTINGS, pieces: [], notConverted: [], tests, account: { kit: 4, habits: HABITS }, ...more });
const aTest = (id, steps) => ({ id, title: `Test ${id}`, from: [{ file: 'a.spec.ts', test: id }], steps });
const said = (steps, framework = 'playwright', more = {}) => problemsOf(file(framework, [aTest('t', steps)], more)).map(p => p.what).join('\n');
const rows = (steps, f = 'playwright', habits = HABITS, settings = {}) => compileSteps([].concat(steps), { habits: habitsOf(f, { habits }), settings }).rows;
const one = (s, f, h) => rows(s, f, h)[0];
const valueOf = (r) => JSON.parse(r.value);

// ── Steps only when a remembered value is so ─────────────────────────────────
const MADE = { call: { method: 'POST', url: '{{BASE_URL}}/api/users', body: { name: 'Maya' } }, remember: [{ name: 'MADE_STATUS', status: true }], src: 'a.py:36' };
const READ = [{ remember: 'TOTAL', on: L }, { remember: 'SHOWN', count: { css: 'tr' } }];

test('"ifValue": one remembered value, compared whole or as a number, in one way', () => {
  const ok = [
    [MADE, { ifValue: '{{MADE_STATUS}}', is: 201, src: 'a.py:37', steps: [{ click: L }] }],
    [MADE, { ifValue: ' {{ MADE_STATUS }} ', isNot: '409', steps: [{ click: L }] }],
    [...READ, { ifValue: '{{TOTAL}}', moreThan: '{{SHOWN}}', steps: [{ click: L }] }],
    [...READ, { ifValue: '{{TOTAL}}', atMost: '{{SHOWN}} + 1 - 0.5', steps: [{ click: L }] }, { ifValue: '{{TOTAL}}', equalsNumber: 3, steps: [{ click: L }] }, { ifValue: '{{TOTAL}}', atLeast: 1, steps: [{ click: L }] }, { ifValue: '{{TOTAL}}', lessThan: '10', steps: [{ click: L }] }],
    [...READ, { ifValue: '{{TOTAL}}', empty: true, steps: [{ click: L }] }, { ifValue: '{{TOTAL}}', empty: false, steps: [{ click: L }] }, { ifValue: '{{TOTAL}}', is: '', steps: [{ click: L }] }],
    // What it is compared with may be a setting that is no secret: that is written in, or given by an environment.
    [...READ, { ifValue: '{{TOTAL}}', is: '{{PLAN}}', steps: [{ click: L }] }, { ifValue: '{{TOTAL}}', is: '{{REGION}}', steps: [{ click: L }] }],
    // Inside another group, and what is in it may be a group too.
    [MADE, { ifShown: L, steps: [{ ifValue: '{{MADE_STATUS}}', is: 201, steps: [{ ifText: 'Welcome', steps: [{ click: L }] }] }] }],
  ];
  for (const steps of ok) assert.equal(said(steps), '', JSON.stringify(steps));
  // A piece is handed the name.
  assert.equal(problemsOf(file('playwright', [aTest('t', [MADE, { use: 'made', with: { value: '{{MADE_STATUS}}' } }])], { pieces: [{ id: 'made', steps: [{ ifValue: '${value}', is: 201, steps: [{ click: L }] }] }] })).length, 0);
  assert.match(problemsOf(file('playwright', [aTest('t', [MADE, { use: 'made', with: { value: 'yes' } }])], { pieces: [{ id: 'made', steps: [{ ifValue: '${value}', is: 201, steps: [{ click: L }] }] }] })).map(p => p.what).join(), /"ifValue" is one value a step before it remembers/);

  const group = (head) => [MADE, ...READ, { ...head, steps: [{ click: L }] }];
  for (const [head, what] of [
    // A condition decided when the file is written always runs, or never.
    [{ ifValue: '201', is: 201 }, /"ifValue" is one value a step before it remembers: "\{\{MADE_STATUS\}\}"/],
    [{ ifValue: 'status {{MADE_STATUS}}', is: 201 }, /"ifValue" is one value/], [{ ifValue: '{{MADE_STATUS}}{{TOTAL}}', is: 201 }, /"ifValue" is one value/], [{ ifValue: 201, is: 201 }, /"ifValue" is one value/], [{ ifValue: L, is: 201 }, /"ifValue" is one value/],
    [{ ifValue: '{{MADE_STATUS}}' }, /"ifValue" needs one of is, isNot, empty, equalsNumber, moreThan, atLeast, lessThan, atMost/],
    [{ ifValue: '{{MADE_STATUS}}', is: 201, isNot: 409 }, /it compares in more than one way \(is, isNot\): one condition asks one thing/],
    [{ ifValue: '{{TOTAL}}', moreThan: 1, lessThan: 9 }, /more than one way \(moreThan, lessThan\)/],
    // Looser than code, or not at all, in a run's condition: not said.
    [{ ifValue: '{{TOTAL}}', contains: 'paid' }, /"contains" cannot be said as strictly as the code says it\. List the lines in "notConverted"/],
    [{ ifValue: '{{TOTAL}}', notContains: 'x' }, /"notContains" cannot be said/], [{ ifValue: '{{TOTAL}}', matches: '^\\d+$' }, /"matches" cannot be said/],
    [{ ifValue: '{{TOTAL}}', present: true }, /"present" does not go with "ifValue"/], [{ ifValue: '{{TOTAL}}', is: 1, max: 3 }, /"max" does not go with "ifValue"/],
    [{ ifValue: '{{TOTAL}}', empty: 'yes' }, /"empty" is true or false/], [{ ifValue: '{{TOTAL}}', is: { a: 1 } }, /"is" is a text or a number/],
    [{ ifValue: '{{TOTAL}}', moreThan: 'a lot' }, /"moreThan" is a number, a "\{\{NAME\}\}", or several of them joined by \+ and -/], [{ ifValue: '{{TOTAL}}', equalsNumber: '{{SHOWN}} * 2' }, /adds and takes away, nothing else/],
    // Whether its steps ran would tell something of a secret: on neither side.
    [{ ifValue: '{{PASSWORD}}', is: 'x' }, /\{\{PASSWORD\}\} is named like a secret, and whether the steps of an "ifValue" ran would tell something of it/],
    [{ ifValue: '{{TOTAL}}', is: '{{PASSWORD}}' }, /\{\{PASSWORD\}\} is named like a secret/],
    [{ ifValue: '{{TOTAL}}', is: '{{PLAINLY}}' }, /\{\{PLAINLY\}\} is a secret setting: whether the steps of an "ifValue" ran would tell something of it/],
    [{ ifValue: '{{TOTAL}}', atLeast: '{{SHOWN}} + {{PLAINLY}}' }, /\{\{PLAINLY\}\} is a secret setting/],
    // A setting is known before the test runs: no value a run read on the way.
    [{ ifValue: '{{PLAN}}', is: 'pro' }, /"ifValue" looks at a value a step before it remembers, and \{\{PLAN\}\} is none: what a setting decides is known before the test runs/],
    [{ ifValue: '{{REGION}}', empty: true }, /\{\{REGION\}\} is none/],
    [{ ifValue: '{{UNIQUE_TEXT}}', is: 'x' }, /\{\{UNIQUE_TEXT\}\} is none/],
    [{ ifValue: '{{NOBODY}}', is: 'x' }, /\{\{NOBODY\}\} is not in "settings", and no step before it remembers it/],
  ]) assert.match(said(group(head)), what, JSON.stringify(head));
  // Remembered only after it, or kept from what may be a sign-in.
  assert.match(said([{ ifValue: '{{TOTAL}}', is: 1, steps: [{ click: L }] }, ...READ]), /\{\{TOTAL\}\} is not in "settings", and no step before it remembers it/);
  for (const kept of [{ name: 'SESSION', header: 'set-cookie' }, { name: 'WHO', at: '$.access_token' }]) assert.match(said([{ call: { url: '{{BASE_URL}}/api/login' }, remember: [kept] }, { ifValue: `{{${kept.name}}}`, empty: false, steps: [{ click: L }] }]), /is kept from what may be a sign-in \(a cookie, a token, a password\): whether the steps of an "ifValue" ran/, kept.name);
  assert.match(said([{ remember: 'TYPED', on: { css: '#password' }, read: 'value' }, { ifValue: '{{TYPED}}', empty: true, steps: [{ click: L }] }]), /kept from what may be a sign-in/);
  // Names the server keeps secret for what they are called (it refuses to run a condition on one).
  for (const name of ['CARD_COUNT', 'ORDER_KEY', 'SSN', 'HEADER_X', 'API_TOKEN']) assert.match(said([{ remember: name, on: L }, { ifValue: `{{${name}}}`, empty: false, steps: [{ click: L }] }]), /is named like a secret/, name);
});

test('the names a condition may not decide by are the ones the server refuses', () => {
  for (const name of ['PASSWORD', 'USER_PASSWORD', 'PWD', 'OTP', 'LOGIN_PIN', 'CARD', 'CARD_NUMBER', 'CARDNO', 'CVV', 'SSN', 'API_KEY', 'APIKEY', 'ORDER_KEY', 'SECRET', 'ACCESS_TOKEN', 'TOKEN_COUNT', 'HEADER_AUTHORIZATION', 'HEADER_X', 'PROXY_URL',
    'TOKEN_URL', 'PASSWORD_NAME', 'KEY_PATH', 'MADE_STATUS', 'TOTAL', 'SHOWN', 'PINEAPPLE', 'COMPASS', 'KEYBOARD', 'BASE_URL', 'STATUS', 'N', 'card_number', 'Token']) assert.equal(namedSecret(name), guessSecret(name), name);
  assert.deepEqual([namedSecret('TOKEN_COUNT'), namedSecret('TOKEN_URL'), namedSecret('MADE_STATUS')], [true, false, false]);
});

test('"ifValue" compiles to the block a person makes with "Only if… a remembered value", which the server unrolls', () => {
  const made = rows([MADE, { ifValue: '{{MADE_STATUS}}', is: 201, src: 'a.py:37', steps: [{ click: L, src: 'a.py:38' }] }, { check: 'shown', on: L }], 'selenium', HABITS, { BASE_URL: 'https://shop.example.com' });
  assert.deepEqual(made.map(r => r.action_type), ['api-call', 'block-start', 'click', 'block-end', 'assert-element-visible']);
  // The call keeps the status it answered, and no status fails or warns: the code decides by it.
  assert.deepEqual(valueOf(made[0]).remember, [{ name: 'MADE_STATUS', field: 'status' }]);
  assert.deepEqual(valueOf(made[0]).checks, [{ field: 'status', op: 'lt', value: '600', asRun: true }]);
  assert.equal(checksIn([made[0]]), 0, 'which is no check of the test');
  // The block: the value by its name, no element to look for.
  assert.deepEqual(valueOf(made[1]), { kind: 'if', when: 'value', left: '{{MADE_STATUS}}', op: 'equals', value: '201' });
  assert.deepEqual([made[1].locator_type, made[1].locator_value_1, made[1].code.locator, made[1].code.src], [null, null, undefined, ['a.py:37']]);
  // Every way of comparing is one a run's condition has, and the server takes each.
  const spec = (head, settings) => valueOf(rows([MADE, ...READ, { ...head, steps: [{ click: L }] }], 'playwright', HABITS, settings)[3]);
  const HEADS = [[{ ifValue: '{{TOTAL}}', isNot: 'paid' }, { op: 'notEquals', value: 'paid' }], [{ ifValue: '{{TOTAL}}', empty: true }, { op: 'empty' }], [{ ifValue: '{{TOTAL}}', empty: false }, { op: 'notEmpty' }], [{ ifValue: '{{TOTAL}}', is: ' ' }, { op: 'empty' }], [{ ifValue: '{{TOTAL}}', isNot: '' }, { op: 'notEmpty' }],
    [{ ifValue: '{{TOTAL}}', equalsNumber: 3 }, { op: 'numEquals', value: '3' }], [{ ifValue: '{{TOTAL}}', moreThan: '{{SHOWN}}' }, { op: 'gt', value: '{{SHOWN}}' }], [{ ifValue: '{{TOTAL}}', atLeast: '{{SHOWN}}+1' }, { op: 'gte', value: '{{SHOWN}} + 1' }],
    [{ ifValue: '{{TOTAL}}', lessThan: '{{SHOWN}} - 2 + {{MADE_STATUS}}' }, { op: 'lt', value: '{{SHOWN}} - 2 + {{MADE_STATUS}}' }], [{ ifValue: '{{TOTAL}}', atMost: -5 }, { op: 'lte', value: '0 - 5' }]];
  for (const [head, want] of HEADS) {
    const got = spec(head);
    assert.deepEqual(got, { kind: 'if', when: 'value', left: '{{TOTAL}}', ...want }, JSON.stringify(head));
    assert.ok(VALUE_CONDITION_OPS.includes(got.op));
    assert.equal(parseBlock({ action_type: 'block-start', value: JSON.stringify(got) }, 4).name, 'TOTAL', JSON.stringify(head));
  }
  assert.deepEqual(VALUE_CONDITIONS, ['is', 'isNot', 'empty', 'equalsNumber', 'moreThan', 'atLeast', 'lessThan', 'atMost']);
  // A setting on the other side is written in, as everywhere; the value itself keeps its name whatever a setting is called.
  assert.deepEqual(spec({ ifValue: '{{TOTAL}}', is: '{{PLAN}}' }, { PLAN: 'pro' }), { kind: 'if', when: 'value', left: '{{TOTAL}}', op: 'equals', value: 'pro' });
  assert.equal(spec({ ifValue: '{{TOTAL}}', atLeast: '{{PLAN}}' }, { PLAN: '5', TOTAL: '9' }).left, '{{TOTAL}}');
  // A setting whose value is no number, where a number is compared: the steps are said to be lost, never run always.
  const lost = compileSteps([...READ, { ifValue: '{{TOTAL}}', atLeast: '{{PLAN}}', steps: [{ click: L }, { check: 'shown', on: L }] }], { habits: habitsOf('playwright', { habits: HABITS }), settings: { PLAN: 'pro' } });
  assert.deepEqual([lost.rows.map(r => r.action_type), lost.lost.map(g => g.why)], [['remember', 'remember'], ['what its condition compares with is not a number once its settings are written in', 'what its condition compares with is not a number once its settings are written in']]);

  // As a run has it: one question, and the steps of the block run only when it held.
  const run = unrollBlocks(made.map((r, i) => ({ ...r, id: `s${i + 1}` }))).actions;
  assert.deepEqual(run.map(a => a.action_type), ['api-call', 'condition', 'click', 'assert-element-visible']);
  const asked = JSON.parse(run[1].value);
  assert.deepEqual([asked.when, asked.left, asked.op, asked.value, asked.name], ['value', '{{MADE_STATUS}}', 'equals', '201', 'MADE_STATUS']);
  assert.deepEqual([run[2].when_keys, run[3].when_keys ?? null], [[asked.key], null]);
});

test('"ifValue" and a remembered status need app 1.1.39 and recorder 1.0.30, as the blocks people make; checks inside count as conditional', () => {
  const made = rows([MADE, { ifValue: '{{MADE_STATUS}}', is: 201, steps: [{ check: 'shown', on: L }] }]);
  assert.equal(neededApp([made[0]]), CODE_APP_5);
  assert.equal(neededApp([made[1]]), CODE_APP_5);
  assert.deepEqual([recorderNeeds(made[0]), recorderNeeds(made[1])], [RECORDER_5, RECORDER_5]);
  const t = testsOf(file('playwright', [aTest('t', [MADE, { ifValue: '{{MADE_STATUS}}', is: 201, steps: [{ check: 'shown', on: L }] }, { check: 'shown', on: L }])]))[0];
  assert.deepEqual([countChecks(t.steps), countConditional(t.steps)], [2, 1]);
  // cy.wait counts the requests before it: one in such a group cannot be counted.
  assert.match(said([{ open: '{{BASE_URL}}/' }, { remember: 'N', count: L }, { ifValue: '{{N}}', moreThan: 0, steps: [{ check: 'request', address: '/api/a' }] }, { check: 'request', address: '/api/a', nth: 'next' }], 'cypress'), /a wait for that request stands in ifShown, ifNotShown, ifText or whileShown \(or in ifValue\)/);
});

test('what a call remembers: "status": true by itself, and only of a call', () => {
  assert.equal(said([{ call: { url: '{{BASE_URL}}/a' }, remember: [{ name: 'S', status: true }, { name: 'ID', at: '$.id' }] }]), '');
  for (const [r, what] of [[{ name: 'S', status: false }, /the status a call answered is kept by itself: \{ "name": "MADE_STATUS", "status": true \}/], [{ name: 'S', status: 201 }, /kept by itself/], [{ name: 'S', status: true, at: '$.id' }, /kept by itself/], [{ name: 'S', status: true, header: 'x' }, /kept by itself/],
    [{ name: 'S' }, /"remember" says where the value is: "at" or "header", or "status": true/], [{ name: 's', status: true }, /CAPITALS_WITH_UNDERSCORES/]]) assert.match(said([{ call: { url: '{{BASE_URL}}/a' }, remember: [r] }]), what, JSON.stringify(r));
  assert.match(said([{ open: '{{BASE_URL}}/' }, { check: 'request', address: '/a', remember: [{ name: 'S', status: true }] }]), /"status" is not part of "remember"/);
  assert.match(said([{ database: { connection: '{{PASSWORD}}', query: 'select 1' }, remember: [{ name: 'S', status: true }] }]), /"status" is not part of "remember"/);
  // Beside a rule of its own the call keeps the status and is judged by the rule.
  const both = valueOf(one({ call: { url: 'https://x.test/a' }, status: [201, 409], remember: [{ name: 'S', status: true }] }));
  assert.deepEqual([both.checks, both.remember], [[{ field: 'status', op: 'oneOf', value: '201, 409' }], [{ name: 'S', field: 'status' }]]);
});

// ── A call from Cypress fails on 400 and above (KW-2) ────────────────────────
const CALL = { call: { method: 'POST', url: 'https://x.test/api/x', body: { a: 1 } } };
const FAILS = { field: 'status', op: 'lt', value: '400', asRun: true };
const checksOf = (s, f, h) => valueOf(one(s, f, h)).checks;

test('a Cypress call fails on 400 and above also when the test asks something of the answer; "status": "any" lets it answer anything', () => {
  const noKey = { field: 'responseBody', path: '$.error', op: 'notExists' };
  // The case of the review: the answer is 500 and has no "error" key, so the rule alone passes.
  assert.deepEqual(checksOf({ ...CALL, answer: [{ at: '$.error', present: false }] }, 'cypress'), [FAILS, noKey]);
  assert.deepEqual(checksOf({ ...CALL, answer: [{ notContains: 'Welcome' }] }, 'cypress'), [FAILS, { field: 'responseBody', op: 'notContains', value: 'Welcome' }]);
  assert.deepEqual(checksOf({ ...CALL, tookLessThan: 900 }, 'cypress'), [FAILS, { field: 'duration', op: 'lt', value: '900' }]);
  assert.deepEqual(checksOf(CALL, 'cypress'), [FAILS], 'with no rule at all, as before');
  // How it is run is no check of the test: the test's own rules are counted, and nothing more.
  assert.equal(checksIn([one({ ...CALL, answer: [{ at: '$.error', present: false }] }, 'cypress')]), 1);
  assert.equal(checksIn([one(CALL, 'cypress')]), 0);
  // A status of its own is the rule; so is the code saying that any status will do.
  assert.deepEqual(checksOf({ ...CALL, status: 500, answer: [{ at: '$.error', present: true }] }, 'cypress'), [{ field: 'status', op: 'equals', value: '500' }, { field: 'responseBody', path: '$.error', op: 'exists' }]);
  assert.deepEqual(checksOf({ ...CALL, status: [400, 401] }, 'cypress'), [{ field: 'status', op: 'oneOf', value: '400, 401' }]);
  assert.deepEqual(checksOf({ ...CALL, status: 'any', answer: [{ at: '$.error', present: false }] }, 'cypress'), [noKey]);
  assert.deepEqual(checksOf({ ...CALL, status: 'any' }, 'cypress'), [{ field: 'status', op: 'lt', value: '400', warnOnly: true }], 'an error answer is said, and fails nothing');
  assert.deepEqual(checksOf({ ...CALL, status: 'any', remember: [{ name: 'S', status: true }] }, 'cypress'), [{ field: 'status', op: 'lt', value: '600', asRun: true }]);
  assert.deepEqual(checksOf({ ...CALL, remember: [{ name: 'S', status: true }] }, 'cypress'), [FAILS], 'Cypress fails the request before the code reads its status');
  // The word: on a call "any" and nothing else; it asks nothing, so it is no check.
  assert.equal(said([{ ...CALL, status: 'any' }], 'cypress'), '');
  for (const status of ['ok', 'all', '200']) assert.match(said([{ ...CALL, status }], 'cypress'), /"status" is a number such as 201, a list of those it may be, or "any": whatever it answers \(Cypress: failOnStatusCode: false\)/, status);
  assert.match(said([{ open: 'https://x.test/' }, { check: 'request', address: '/a', status: 'any' }], 'cypress'), /"status" is a number such as 201/);
  assert.deepEqual([isCheck({ ...CALL, status: 'any' }), isCheck({ ...CALL, status: 200 }), isCheck({ ...CALL, status: 'any', answer: [{ at: '$.id', present: true }] })], [false, true, true]);
});

test('a Cypress file of an earlier kit keeps its calls as they were, and no other framework\'s call changes', () => {
  const withRule = { ...CALL, answer: [{ at: '$.error', present: false }] };
  for (const habits of [0, 1, 2, 3]) {
    assert.deepEqual(checksOf(withRule, 'cypress', habits), [{ field: 'responseBody', path: '$.error', op: 'notExists' }], `habits ${habits}`);
    assert.deepEqual(checksOf(CALL, 'cypress', habits), [FAILS], `habits ${habits}`);
  }
  assert.equal(stepsFingerprint(rows([withRule, CALL], 'cypress', 3)), stepsFingerprint(rows([withRule, CALL], 'cypress', 0)));
  assert.notEqual(stepsFingerprint(rows([withRule], 'cypress', 4)), stepsFingerprint(rows([withRule], 'cypress', 3)), 'checked again with this kit: a changed test');
  for (const f of ['playwright', 'selenium', 'webdriverio', 'testcafe', '']) {
    assert.deepEqual(rows([withRule, CALL], f, 4), rows([withRule, CALL], f, 3), f);
    assert.deepEqual(checksOf(CALL, f), [{ field: 'status', op: 'lt', value: '400', warnOnly: true }], f);
  }
});

// ── Transparent is hidden for WebDriver's isDisplayed (KW-1) ─────────────────
const SHOWN = [{ open: 'https://x.test/' }, { check: 'shown', on: { css: '#modal' } }, { check: 'notShown', on: { css: '#modal' } }, { check: 'shown', on: { css: '.row' }, each: true }, { ifShown: { css: '.banner' }, steps: [{ click: { css: '.close' } }] }];
const seenIn = (f, habits) => rows(SHOWN, f, habits).filter(r => r.code?.seen === true).map(r => r.action_type);

test('a shown or not-shown check of a WebDriver file counts what is transparent as hidden, from the kit of habits 4', () => {
  for (const f of ['selenium', 'Selenium (Java)', 'selenium-webdriver', 'selenide', 'webdriverio', 'wdio', 'protractor', 'nightwatch', 'watir', 'capybara', 'geb', 'atata', 'robot selenium']) {
    assert.deepEqual(seenIn(f, 4), ['assert-element-visible', 'assert-element-not-visible', 'assert-element-visible'], f);
    // Looked for the code's way every time, so that any of those it finds counts; never in the person's own browser; app 1.1.39.
    for (const r of rows(SHOWN, f, 4).filter(x => x.code?.seen)) assert.deepEqual([r.code.always, browserNeeds(r), neededApp([r])], [true, 'never', CODE_APP_5], f);
    // A condition is what it was: the file does not say whether the code asks isDisplayed or counts what it finds.
    assert.deepEqual(rows(SHOWN, f, 4).filter(r => /^block-|^click$/.test(r.action_type)).map(r => r.code?.seen), [undefined, undefined, undefined], f);
    // A file checked before compiles to the steps it had.
    for (const habits of [0, 1, 2, 3]) assert.deepEqual(seenIn(f, habits), [], `${f}, habits ${habits}`);
  }
  // Playwright and Puppeteer call a transparent element shown; a name that may mean either stays as it was.
  for (const f of ['playwright', 'puppeteer', 'testcafe', 'robot browser library', 'robot', 'serenity', 'playwright (was selenium)', 'codeceptjs', '']) assert.deepEqual(seenIn(f, 4), [], f);
  for (const f of ['playwright', 'puppeteer', 'testcafe', 'robot', '']) assert.deepEqual(rows(SHOWN, f, 4), rows(SHOWN, f, 3), f);
  assert.deepEqual(seenIn('cypress', 4), seenIn('cypress', 3), 'Cypress as since habits 3');
  assert.notEqual(stepsFingerprint(rows(SHOWN, 'selenium', 4)), stepsFingerprint(rows(SHOWN, 'selenium', 3)), 'checked again with this kit: a changed test');
});

// ── A click by script (KW-5) ─────────────────────────────────────────────────
test('"script": true is a click the code makes by script: on a click only, and without what is a mouse click\'s', () => {
  assert.equal(said([{ click: L, script: true }, { click: L, script: true, all: true, optional: true }]), '');
  for (const [s, what] of [[{ click: L, script: false }, /"script" is true \(the click a script of the code makes: the element's own click\(\)\), or left out/], [{ click: L, script: 'yes' }, /"script" is true/],
    [{ click: L, script: true, force: true }, /"script" is a click without the mouse: "force", "at" and "holding" are a mouse click's, leave them out/], [{ click: L, script: true, at: 'top' }, /a click without the mouse/], [{ click: L, script: true, holding: ['Shift'] }, /a click without the mouse/],
    [{ doubleClick: L, script: true }, /"script" does not go with "doubleClick"/], [{ hover: L, script: true }, /"script" does not go with "hover"/], [{ tick: L, script: true }, /"script" does not go with "tick"/], [{ type: 'x', into: L, script: true }, /"script" does not go with "type"/]]) assert.match(said([s]), what, JSON.stringify(s));
  for (const f of ['selenium', 'cypress', 'playwright', 'webdriverio']) {
    const r = one({ click: L, script: true }, f);
    assert.deepEqual([r.action_type, r.code.how], ['click', { script: true }], f);
    // Done the code's way on every run: never in the person's own browser; an app that knows the word.
    assert.deepEqual([browserNeeds(r), neededApp([r])], ['never', CODE_APP_6], f);
  }
  assert.deepEqual(one({ click: L, script: true, all: true }, 'selenium').code.how, { script: true, all: true });
  // Another step than a click with the mouse, forced or not: a changed test. A click without the word is what it was.
  const plain = one({ click: L }, 'selenium'), forced = one({ click: L, force: true }, 'selenium'), script = one({ click: L, script: true }, 'selenium');
  assert.notEqual(stepsFingerprint([script]), stepsFingerprint([plain]));
  assert.notEqual(stepsFingerprint([script]), stepsFingerprint([forced]));
  assert.deepEqual([plain.code.how, forced.code.how], [undefined, { force: true }]);
  assert.deepEqual([neededApp([plain]), neededApp([forced])], [CODE_APP, CODE_APP_3], 'no click of before needs a newer app');
});

test('the gate of the click by script: one new version, the older ones as they were; a copied step keeps the word', () => {
  assert.equal(CODE_APP_6, '1.1.40');
  assert.deepEqual([CODE_APP, CODE_APP_3, CODE_APP_5], ['1.1.35', '1.1.37', '1.1.39'], 'never raised');
  const click = (how) => ({ action_type: 'click', code: { locator: L, key: 'k', how } });
  assert.equal(neededApp([click({ script: true })]), CODE_APP_6);
  assert.equal(neededApp([click({ force: true })]), CODE_APP_3);
  for (const not of ['yes', 1, {}, null]) assert.equal(neededApp([click({ force: true, script: not })]), CODE_APP_3, JSON.stringify(not));
  // The word on another kind of step means nothing to the engine: it asks no newer app.
  assert.equal(neededApp([{ action_type: 'hover', code: { locator: L, key: 'k', how: { script: true } } }]), CODE_APP_3);
  assert.equal(neededApp([{ action_type: 'click', code: 'how script' }]), null);
  assert.deepEqual(sanitizeCode({ locator: L, how: { script: true, all: true } }).how, { script: true, all: true });
  assert.deepEqual(sanitizeCode(JSON.stringify({ locator: L, how: { script: true } })).how, { script: true });
  for (const not of ['yes', 1, {}]) assert.equal(sanitizeCode({ locator: L, how: { script: not } }).how, undefined, JSON.stringify(not));
  assert.deepEqual(sanitizeCode({ locator: L, how: { script: true, force: true } }).how, { force: true }, 'one way or the other');
});

// ── A dialog step that names its kind is a check (KW-7) ──────────────────────
test('a dialog step that names its kind can be false, so it counts as a check and carries the code\'s line about the kind', () => {
  assert.deepEqual([isCheck({ dialog: 'accept', kind: 'confirm' }), isCheck({ dialog: 'dismiss', kind: 'alert' }), isCheck({ dialog: 'accept', kind: 'prompt', enter: 'Maya' }), isCheck({ dialog: 'accept' }), isCheck({ dialog: 'accept', enter: 'Maya' }), isCheck({ dialog: 'accept', says: 'Sure?' })], [true, true, true, false, false, true]);
  // The platform counts the stored step the same way.
  const made = rows([{ click: L }, { dialog: 'accept', kind: 'confirm' }, { click: L }, { dialog: 'accept' }, { click: L }, { dialog: 'dismiss', kind: 'alert' }, { click: L }, { dialog: 'accept', kind: 'prompt', enter: 'x' }]);
  assert.deepEqual(made.filter(r => r.action_type === 'dialog').map(r => [valueOf(r).type, checksIn([r])]), [['confirm', 1], ['any', 0], ['alert', 1], ['prompt', 1]]);
  assert.equal(checksIn([{ action_type: 'dialog', value: JSON.stringify({ type: 'sheet', accepted: true }) }, { action_type: 'dialog', value: 'not json' }]), 0);
  const t = compileFile(file('playwright', [aTest('t', [{ open: '{{BASE_URL}}/' }, { click: L }, { dialog: 'accept', kind: 'confirm' }])])).tests[0];
  assert.deepEqual([t.checks, checksIn(t.rows)], [1, 1]);
  // The case of the review, through the checker: the code asks which kind the dialog is, and the dialog step cites that line.
  const F = 'e2e/a.spec.ts';
  const code = "import { test, expect } from '@playwright/test';\ntest('t', async ({ page }) => {\n  await page.goto('https://shop.example.com/');\n  page.once('dialog', async (dialog) => {\n    expect(dialog.type()).toBe('confirm');\n    await dialog.accept();\n  });\n  await page.getByRole('button', { name: 'Delete' }).click();\n});\n";
  const look = (dialog) => accountFor({ pieces: [], notConverted: [], tests: [{ id: 't', from: [{ file: F, test: 't' }], steps: [{ open: '{{BASE_URL}}/', src: `${F}:3` }, { click: { role: 'button', name: 'Delete' }, src: `${F}:8` }, dialog] }] }, [{ path: F, text: code }]);
  const tied = look({ dialog: 'accept', kind: 'confirm', src: [`${F}:6`, `${F}:5`] });
  assert.deepEqual([tied.assertions, tied.checked, tied.missingAssertions], [1, 1, []]);
  const untied = look({ dialog: 'accept', src: [`${F}:6`, `${F}:5`] });
  assert.deepEqual(untied.missingAssertions.map(m => `${m.file}:${m.line}`), [`${F}:5`], 'without its kind the step asks nothing, as before');
});

// ── A piece that opens the first page of a test that stored a value (api-1) ──
const CHECKOUT = [{ open: '{{BASE_URL}}/cart' }, { click: { role: 'button', name: 'Checkout' } }, { check: 'textOnPage', text: 'Pay' }];
const stores = (id, before = [{ setStorage: { key: 'jwt', value: 'abc' } }]) => aTest(id, [...before, { use: 'startCheckout' }, { check: 'textOnPage', text: `Done ${id}` }]);
const shop = (tests, habits = HABITS, framework = 'cypress') => compileFile({ ...file(framework, tests, { pieces: [{ id: 'startCheckout', title: 'Start a checkout', steps: CHECKOUT }] }), account: { kit: 4, habits } }, { settings: { BASE_URL: 'https://shop.example.com' } });
const kinds = (t) => t.rows.map(r => (r.action_type === 'run-test' ? `run ${r.shared}` : r.action_type));

test('a value stored before the first page and the steps that open that page stay in one test', () => {
  // The case of the review: two tests store a token, then call a helper that opens the page.
  const out = shop([stores('a'), stores('b')]);
  assert.deepEqual(out.shared, [], 'the helper is no shared test: its page would open without the token');
  for (const t of out.tests) assert.deepEqual(kinds(t), ['browser', 'navigate', 'click', 'assert-text-visible', 'assert-text-visible'], t.key);
  assert.equal(valueOf(out.tests[0].rows[0]).early, true);
  // Through a piece that only stores, and through a new tab that goes somewhere: the same.
  const viaPiece = compileFile({ ...file('playwright', [aTest('a', [{ use: 'token' }, { use: 'startCheckout' }]), aTest('b', [{ use: 'token' }, { use: 'startCheckout' }])], { pieces: [{ id: 'startCheckout', steps: CHECKOUT }, { id: 'token', steps: [{ setStorage: { key: 'jwt', value: 'abc' } }] }] }) }, { settings: { BASE_URL: 'https://shop.example.com' } });
  assert.deepEqual([viaPiece.shared.length, kinds(viaPiece.tests[0])], [0, ['browser', 'navigate', 'click', 'assert-text-visible']]);
  // Tests that store nothing before it share the helper as they always did; the one that does keeps its steps.
  const mixed = shop([stores('a'), stores('b', []), stores('c', [])]);
  assert.deepEqual(mixed.shared.map(s => [s.key.replace(/:[0-9a-f]{8}$/, ''), s.usedBy]), [['shared:startCheckout', ['b', 'c']]]);
  assert.deepEqual(mixed.tests.map(t => kinds(t)[0]), ['browser', `run ${mixed.shared[0].key}`, `run ${mixed.shared[0].key}`]);
  assert.deepEqual(kinds(mixed.tests[0]), ['browser', 'navigate', 'click', 'assert-text-visible', 'assert-text-visible']);
  // A value stored once a page of the test's own is open goes into that page: the helper is shared.
  const later = shop([stores('a', [{ open: '{{BASE_URL}}/' }, { setStorage: { key: 'jwt', value: 'abc' } }]), stores('b', [{ open: '{{BASE_URL}}/' }, { setStorage: { key: 'jwt', value: 'abc' } }])]);
  assert.deepEqual([later.shared.length, kinds(later.tests[0])], [1, ['navigate', 'browser', `run ${later.shared[0].key}`, 'assert-text-visible']]);
  assert.equal(valueOf(later.tests[0].rows[1]).early, undefined);
  // Selenium starts on a blank page, where nothing is kept for later: its storage step is not early, and the helper is shared.
  assert.equal(shop([stores('a'), stores('b')], HABITS, 'selenium').shared.length, 1);
});

test('a file of an earlier kit shares the helper as it did; without a stored value nothing changes with this kit', () => {
  for (const habits of [0, 1, 2, 3]) {
    const before = shop([stores('a'), stores('b')], habits);
    assert.deepEqual([before.shared.length, kinds(before.tests[0])], [1, ['browser', `run ${before.shared[0].key}`, 'assert-text-visible']], `habits ${habits}`);
  }
  const plain = [stores('a', []), stores('b', [{ check: 'title', is: 'x' }])];
  assert.deepEqual(shop(plain, 4, 'playwright'), shop(plain, 3, 'playwright'));
});

// ── Files dropped onto the page, a scroll by a distance, best practices ──────
test('"dropped": true drops the files onto a part of the page; { "by": 400 } scrolls the page by a distance', () => {
  assert.equal(said([{ upload: ['evening.png'], into: { css: '.dropzone' }, dropped: true }, { upload: [{ name: 'a.csv', text: 'id;name' }], into: L, dropped: true }, { scroll: { by: 400 } }, { scroll: { by: -250.5 } }]), '');
  for (const [s, what] of [[{ upload: ['a.png'], into: L, dropped: false }, /"dropped" is true \(the files are dropped onto "into", as from the desktop\), or left out/], [{ upload: ['a.png'], into: L, dropped: 'yes' }, /"dropped" is true/], [{ click: L, dropped: true }, /"dropped" does not go with "click"/],
    [{ scroll: { by: 0 } }, /"by" stands alone and is how many pixels the page goes down from where it stands \(up: a negative number\)/], [{ scroll: { by: '400' } }, /"by" stands alone/], [{ scroll: { by: 400, x: 10 } }, /"by" stands alone/], [{ scroll: { by: { x: 0, y: 400 } } }, /A scroll sideways by a distance cannot be said: list its line/], [{ scroll: { by: 1e9 } }, /"by" stands alone/],
    [{ scroll: { by: 400 }, in: L }, /a scroll by a distance is the page's/], [{ scroll: 'middle' }, /"scroll" is "top", "bottom", \{ "x": …, "y": … \} or \{ "by": 400 \}/], [{ scroll: {} }, /"scroll" is "top", "bottom"/]]) assert.match(said([s]), what, JSON.stringify(s));
  // Dropped: the upload's own value with the mark the engine reads (handleUpload), on the drop area.
  const drop = one({ upload: ['evening.png', { name: 'a.csv', text: 'id;name' }], into: { css: '.dropzone' }, dropped: true });
  assert.deepEqual(valueOf(drop), { files: [{ name: 'evening.png', type: '', size: null }, { name: 'a.csv', type: '', size: null, text: 'id;name' }], dropped: true });
  assert.deepEqual([drop.code.locator, neededApp([drop]), recorderNeeds(drop)], [{ css: '.dropzone' }, CODE_APP_5, RECORDER_5]);
  // Without the word: the value it always had.
  assert.equal(one({ upload: ['evening.png'], into: L }).value, '{"files":[{"name":"evening.png","type":"","size":null}]}');
  // By a distance: what "Add step → Scroll" writes (the engine's scrollByOf), down or up.
  const [down, up] = rows([{ scroll: { by: 400 } }, { scroll: { by: -250.5 } }]);
  assert.deepEqual([valueOf(down), valueOf(up)], [{ direction: 'down', amount: 400, by: true }, { direction: 'up', amount: 250.5, by: true }]);
  assert.deepEqual([down.action_type, down.locator_value_1, neededApp([down]), recorderNeeds(down)], ['scroll', null, CODE_APP_5, RECORDER_5]);
  // To a place, as before: the same values, and no newer app.
  const [bottom, place, inside] = rows([{ scroll: 'bottom' }, { scroll: { x: 0, y: 400 } }, { scroll: { y: 400 }, in: L }]);
  assert.deepEqual([bottom.value, place.value, inside.value], ['{"x":0,"y":10000000}', '{"x":0,"y":400}', '{"left":0,"top":400}']);
  assert.deepEqual([neededApp([bottom]), neededApp([place])], [null, null]);
});

test('"bestPractice": true runs axe\'s best-practice rules too, only where the file says so', () => {
  // The case of the review: a scan with the tag best-practice.
  assert.equal(said([{ open: '{{BASE_URL}}/' }, { check: 'accessible', standard: 'wcag21aa', failOn: 'critical', bestPractice: true }], 'cypress'), '');
  const scan = one({ check: 'accessible', standard: 'wcag21aa', failOn: 'critical', bestPractice: true }, 'cypress');
  assert.deepEqual(valueOf(scan), { standard: 'wcag21aa', failOn: 'critical', bestPractice: true });
  assert.deepEqual([neededApp([scan]), recorderNeeds(scan)], [CODE_APP_5, RECORDER_5], 'an older app or recorder would leave the rules out and pass');
  assert.deepEqual(valueOf(one({ check: 'accessible', on: { css: 'main' }, ignore: ['.ad'], bestPractice: true, frames: false })), { standard: 'wcag21aa', failOn: 'serious', target: 'main', ignore: ['.ad'], bestPractice: true });
  // Without the word: the value it always had, and no newer app (a scan from Cypress, whose axe
  // stays in the top page; the others look inside frames too: the test of "frames" below).
  const plain = one({ check: 'accessible' }, 'cypress');
  assert.equal(plain.value, '{"standard":"wcag21aa","failOn":"serious"}');
  assert.equal(recorderNeeds(plain), null);
  assert.equal(one({ check: 'accessible' }, 'playwright', 3).value, '{"standard":"wcag21aa","failOn":"serious"}', 'a file of an earlier kit');
});

// ── The kit says the words ───────────────────────────────────────────────────
test('the kit\'s pages say each word as the format reads it, and no longer what is not so', () => {
  const page = (n) => fs.readFileSync(new URL(`../../../../scripts/migration-kit/${n}`, import.meta.url), 'utf8');
  const reference = page('REFERENCE.md'), api = page('frameworks/api.md'), md = [reference, api, page('frameworks/cypress.md'), page('frameworks/playwright.md')].join('\n');
  // The two snippets of "ifValue", read together as a file.
  const kept = JSON.parse(`{${reference.match(/`("remember": \[\{ "name": "MADE_STATUS", "status": true \}\])`/)[1]}}`);
  const group = JSON.parse(reference.match(/`(\{ "ifValue": [^`]*\})`/)[1].replace('[ … ]', '[{"reload":true}]'));
  assert.equal(said([{ call: { url: '{{BASE_URL}}/api/users' }, ...kept }, group]), '');
  const words = reference.slice(reference.indexOf('{ "ifValue"'), reference.indexOf('then no status fails it'));
  for (const word of VALUE_CONDITIONS) assert.match(words, new RegExp(`(?<![A-Za-z])${word}(?![A-Za-z])`), word);
  for (const text of ['"script": true', '"dropped": true', '{ "scroll": { "by": 400 } }', '"bestPractice": true', '"status": "any"']) assert.ok(md.includes(text), text);
  assert.ok(!/JavaScript click is `force`/.test(md) && !/best-practice rules are not run/.test(md) && !/drag-drop" \}\)` is `upload` into it, with a `note`/.test(md));
  assert.ok(!/with no rule of its own fails on 400/.test(api), 'a Cypress call fails on 400 and above beside its rules too');
});

// ── An axe scan looks inside the frames of the page, as the code's does ──────
test('a scan from code looks inside frames from the kit of habits 4, but Cypress\'s; "frames" says otherwise', () => {
  const scan = { check: 'accessible' };
  assert.equal(valueOf(one(scan, 'playwright')).frames, true);
  assert.equal(valueOf(one(scan, 'selenium java')).frames, true);
  assert.equal('frames' in valueOf(one(scan, 'cypress')), false, 'cypress-axe stays in the top page');
  for (const f of ['playwright', 'selenium java', 'cypress']) assert.equal('frames' in valueOf(one(scan, f, 3)), false, `${f}: a file of an earlier kit compiles to the step it had`);
  // The step's own word, either way.
  assert.equal('frames' in valueOf(one({ ...scan, frames: false }, 'playwright')), false);
  assert.equal(valueOf(one({ ...scan, frames: true }, 'cypress')).frames, true);
  assert.equal(said([{ ...scan, frames: false }]), '');
  assert.match(said([{ ...scan, frames: 'no' }]), /"frames" is false \(the code's scan stays in the top page\) or true/);
  assert.match(said([{ check: 'shown', on: L, frames: true }]), /"frames" does not go with "check shown"/);
  // Beside the other words of a scan.
  assert.deepEqual(valueOf(one({ ...scan, on: L, standard: 'wcag22aa', failOn: 'all', ignore: ['.ad'], bestPractice: true }, 'playwright')), { standard: 'wcag22aa', failOn: 'all', target: valueOf(one({ ...scan, on: L }, 'playwright')).target, ignore: ['.ad'], bestPractice: true, frames: true });
  // The app and the recorder that know it.
  const step = one(scan, 'playwright'), before = one(scan, 'playwright', 3);
  assert.equal(neededApp([step]), CODE_APP_6);
  assert.notEqual(neededApp([before]), CODE_APP_6);
  assert.equal(recorderNeeds(step), RECORDER_5);
  assert.equal(recorderNeeds(before), null);
  assert.notEqual(neededApp([{ action_type: 'assert-accessible', value: '{"standard":"wcag21aa","frames":false}' }]), CODE_APP_6);
  assert.notEqual(neededApp([{ action_type: 'assert-accessible', value: '{"target":"the \\"frames\\" box"}' }]), CODE_APP_6);
});

// ── A text compared letter for letter ────────────────────────────────────────
test('"exactSpaces": true compares a text with its spaces and line breaks as they are, only where the file says so', async () => {
  const { trimsButExact } = await import('./strength.js');
  const T = { check: 'text', on: L };
  const rule = (s, f) => valueOf(one(s, f)).rules[0];
  assert.deepEqual(rule({ ...T, is: ' A ', exactSpaces: true }, 'cypress'), { kind: 'text', op: 'equals', value: ' A ', ...rule({ ...T, is: 'A' }, 'cypress').of ? { of: rule({ ...T, is: 'A' }, 'cypress').of } : {}, exact: true });
  assert.equal(rule({ ...T, is: 'A', exactSpaces: true, read: 'held' }).of, 'content');
  assert.equal('of' in rule({ ...T, is: 'A', exactSpaces: true, read: 'shown' }), false);
  for (const k of ['isNot', 'contains', 'notContains']) assert.equal(rule({ ...T, [k]: 'a  b', exactSpaces: true }).exact, true, k);
  assert.equal(rule({ ...T, contains: 'a  b', exactSpaces: true }).matchCase, true, 'with its capitals, as code compares');
  // Without the word: the rule it always was.
  assert.equal('exact' in rule({ ...T, is: ' A ' }), false);
  assert.equal(one({ ...T, is: 'A' }).value, one({ ...T, is: 'A' }, 'playwright', 3).value);
  // What it does not go with.
  assert.equal(said([{ ...T, is: 'A', exactSpaces: true }]), '');
  assert.match(said([{ ...T, is: 'A', exactSpaces: 'yes' }]), /"exactSpaces" is true \(the code compares the text letter for letter/);
  for (const more of [{ matches: '^A$' }, { empty: true }, { equalsNumber: 3 }, { is: ' ' }]) assert.match(said([{ ...T, ...more, exactSpaces: true }]), /"exactSpaces" goes with a text to compare/, JSON.stringify(more));
  assert.match(said([{ check: 'value', on: L, is: 'A', exactSpaces: true }]), /"exactSpaces" does not go with "check value"/);
  // The app and the recorder that know it.
  const step = one({ ...T, is: 'A', exactSpaces: true }), plain = one({ ...T, is: 'A' });
  assert.equal(neededApp([step]), CODE_APP_6);
  assert.notEqual(neededApp([plain]), CODE_APP_6);
  assert.equal(recorderNeeds(step), RECORDER_5);
  assert.notEqual(neededApp([{ action_type: 'assert-element-has', value: JSON.stringify({ rules: [{ kind: 'text', op: 'equals', value: 'the "exact" word' }] }) }]), CODE_APP_6);
  // The checker: the word on a line that trims would make a test red that is green in the code.
  const exact = { ...T, is: 'A', exactSpaces: true };
  assert.match(trimsButExact("await expect(page.locator('#a')).toHaveText('A');", exact), /leave "exactSpaces" out/);
  assert.match(trimsButExact("expect((await el.textContent()).trim()).toBe('A');", exact), /drops the spaces at the ends/);
  assert.match(trimsButExact('assert el.text.strip() == "A"', exact), /leave "exactSpaces" out/);
  assert.equal(trimsButExact("cy.get('#a').should('have.text', 'A')", exact), null);
  assert.equal(trimsButExact("expect(await el.evaluate(e => e.textContent)).toBe('A');", exact), null);
  assert.equal(trimsButExact("await expect(page.locator('#a')).toHaveText('A');", { ...T, is: 'A' }), null, 'only a check that says the word');
  const F = 'e2e/a.spec.ts';
  const code = [{ path: F, text: "import { test, expect } from '@playwright/test';\ntest('t', async ({ page }) => {\n  await page.goto('https://shop.example.com/');\n  await expect(page.locator('#a')).toHaveText('A');\n});\n" }];
  const doc = (check) => ({ source: { framework: 'playwright' }, pieces: [], notConverted: [{ file: '*', all: 'settings', what: 'the settings of the run', why: 'a run has its own' }], tests: [{ id: 't', title: 't', from: [{ file: F, test: 't' }], steps: [{ open: '{{BASE_URL}}/', src: `${F}:3` }, { ...check, on: { css: '#a' }, src: `${F}:4` }] }] });
  assert.deepEqual(accountFor(doc({ check: 'text', is: 'A', exactSpaces: true }), code, []).differs.map(d => d.how), ['the code drops the spaces at the ends or counts several as one, and the check counts each: leave "exactSpaces" out']);
  assert.deepEqual(accountFor(doc({ check: 'text', is: 'A' }), code, []).differs, []);
});
