// What the code's framework does, kept for steps that came from it (2026-12-05, corpus round of
// 2026-12-04): typing over what a field holds, a drag in several moves let go at a place, and
// Cypress's visit that fails on a page that answers 400 or more. Each is read from the step itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { problemsOf, HABITS } from './format.js';
import { compileSteps, compileFile, habitsOf, habitsIn, stepsFingerprint, dateKeysOf } from './compile.js';
import { sanitizeCode, browserNeeds } from './stepCode.js';
import { differsFromAction } from './strength.js';
import { accountFor, accountOf } from './account.js';
import { neededApp, CODE_APP, CODE_APP_3, CODE_APP_4 } from '../stepVersions.js';

const L = { css: '#a' }, T = { css: '#b' };
const file = (framework, steps, more = {}) => ({ format: 'replayable-migration/1', source: { framework }, settings: [], pieces: [], notConverted: [], tests: [{ id: 't', title: 'T', from: [{ file: 'a.cy.js', test: 'one' }], steps }], ...more });
const said = (framework, ...steps) => problemsOf(file(framework, steps)).map(p => p.what).join('\n');
const rows = (steps, f = 'selenium', habits = 0) => compileSteps([].concat(steps), { habits: habitsOf(f, { habits }) }).rows;
const one = (s, f, h) => rows(s, f, h)[0];

test('the file says these words, and only where they mean something', () => {
  assert.equal(said('testcafe', { type: 'x', into: L, existing: 'typedOver' }, { type: 'x', into: L, keys: true, existing: 'typedOver' }), '');
  assert.match(said('testcafe', { type: 'x', into: L, existing: 'kept' }), /"existing" is "typedOver"/);
  for (const s of [{ type: 'x', into: L, keys: false, existing: 'typedOver' }, { type: 'x', into: L, force: true, existing: 'typedOver' }, { type: '', into: L, existing: 'typedOver' }]) assert.match(said('testcafe', s), /"typedOver" is for a text typed key by key/, JSON.stringify(s));
  assert.equal(said('cypress', { drag: L, to: T, at: { x: 10, y: 10 }, moves: 2 }, { drag: L, to: T, at: 'bottom' }, { drag: L, to: T, moves: 100 }), '');
  for (const moves of [1, 101, 2.5, '5']) assert.match(said('cypress', { drag: L, to: T, moves }), /"moves" is how many times/, String(moves));
  assert.match(said('cypress', { drag: L, by: { x: 5, y: 0 }, moves: 3 }), /"at" and "moves" go with "to"/);
  assert.match(said('cypress', { drag: L, by: { x: 5, y: 0 }, at: 'top' }), /"at" and "moves" go with "to"/);
  assert.equal(said('cypress', { open: 'https://x.test/404', status: 'any' }), '');
  for (const status of ['ok', 404, true]) assert.match(said('cypress', { open: 'https://x.test/', status }), /"status" on "open" is "any"/);
  assert.match(said('cypress', { click: L, status: 'any' }), /"status" does not go with "click"/);
  assert.match(said('cypress', { scroll: 'top', moves: 2 }), /"moves" does not go with "scroll"/);
});

test('typed over what the field holds: on a typed step only, beside what Cypress has', () => {
  assert.deepEqual(one({ type: 'x', into: L, existing: 'typedOver' }, 'testcafe').code.how, { existing: 'typedOver' });
  const cy = one({ type: 'x', into: L, existing: 'typedOver' }, 'cypress');
  assert.deepEqual([cy.code.uncovered, cy.code.how, cy.typed], [true, { existing: 'typedOver' }, true]);
  // Playwright's fill sets the text in one go, which replaces the old one in one go: nothing to keep.
  assert.equal(one({ type: 'x', into: L, existing: 'typedOver' }, 'playwright').code.how, undefined);
  assert.deepEqual(one({ type: 'x', into: L, keys: true, existing: 'typedOver' }, 'playwright').code.how, { existing: 'typedOver' });
  // Without the word: the row of today (emptied first, then typed).
  for (const f of ['testcafe', 'cypress', 'selenium', 'playwright']) assert.equal(one({ type: 'x', into: L }, f).code.how, undefined, f);
});

test('a drag lets go where the code says, after the moves it makes; without the words it is the drag of today', () => {
  const plain = one({ drag: L, to: T }, 'cypress');
  assert.equal(plain.code.how, undefined, 'no empty "how" on every drag');
  const both = one({ drag: L, to: T, at: { x: 10, y: 10 }, moves: 2 }, 'cypress');
  assert.deepEqual(both.code.how, { at: { x: 10, y: 10 }, moves: 2 });
  assert.deepEqual(one({ drag: L, to: T, at: 'bottom' }, 'playwright').code.how, { at: 'bottom' });
  // Selectors a run has taken are for the locator and the place to drop on, not for the words.
  assert.equal(both.code.key, plain.code.key);
});

test('Cypress\'s visit fails on an answer of 400 or more, only for a file checked with a kit that knows "status": "any"', () => {
  assert.ok(HABITS >= 1, 'every kit from the one that knows "status": "any"');
  assert.equal(one({ open: 'https://x.test/' }, 'cypress', 1).code.status, 'ok');
  assert.equal(one({ open: 'https://x.test/404', status: 'any' }, 'cypress', 1).code.status, undefined);
  assert.equal(one({ open: 'https://x.test/' }, 'cypress', 0).code.status, undefined, 'a file of an earlier kit compiles as it did');
  for (const f of ['playwright', 'selenium', 'webdriverio', 'testcafe']) assert.equal(one({ open: 'https://x.test/' }, f, 1).code?.status, undefined, f);
  // The habit is read from the account the checker wrote into the file, and is no check.
  const cy = (account) => compileFile(file('cypress', [{ open: 'https://x.test/' }], account ? { account } : {})).tests[0];
  assert.equal(cy({ kit: 3, habits: 1 }).rows[0].code.status, 'ok'); assert.equal(cy({ kit: 3, habits: 1 }).checks, 0);
  for (const account of [null, { kit: 3 }, { kit: 2 }, { kit: 3, habits: '1' }, { kit: 3, habits: 0 }]) assert.equal(cy(account).rows[0].code.status, undefined, JSON.stringify(account));
  assert.deepEqual([habitsIn({ account: { habits: 1 } }), habitsIn({ account: { habits: -1 } }), habitsIn({}), habitsIn(null)], [1, 0, 0, 0]);
});

test('the keys of a date are pressed only by a step written so: from a kit that knows it, typed, not by Cypress', () => {
  const dob = { type: '05-06-2026', into: { css: 'input[type=date]' }, keys: true };
  // A step saved from a file of an earlier kit (or a stored one) has no word: the engine does as before.
  assert.equal(one(dob, 'selenium', 0).code.how, undefined);
  for (const f of ['selenium', 'webdriverio', 'testcafe', 'robot']) assert.deepEqual(one(dob, f, 1).code.how, { dateKeys: true }, f);
  // Cypress's type() takes only a date in the field's own form; a text set in one go has no keys.
  assert.equal(one(dob, 'cypress', 1).code.how, undefined);
  for (const s of [{ ...dob, keys: false }, { ...dob, force: true }]) assert.equal(one(s, 'selenium', 1).code.how?.dateKeys, undefined, JSON.stringify(s));
  assert.equal(one({ ...dob, keys: undefined }, 'playwright', 1).code.how, undefined, 'Playwright fills');
  assert.deepEqual(one({ ...dob, existing: 'typedOver' }, 'selenium', 1).code.how, { existing: 'typedOver', dateKeys: true });
  // Only a date or a time written otherwise: any other text types as every other.
  for (const t of ['05-06-2026', '6/5/26', '05.06.2026', '0930AM', '9:30 PM', '05-06-2026 9:30 PM', '{{TODAY_MDY}}', '{{IN_A_WEEK_DMY}}', '{{TODAY_MINUS_18_YEARS_DMY}}', '{{ TODAY_PLUS_1_MONTH_AND_2_DAYS_MDY }}']) assert.equal(dateKeysOf(t), true, t);
  for (const t of ['2026-06-05', '09:30', '09:30:15', '2026-06-05T09:30', '2026-06', 'Maya', '12345', '555-123-4567', 'a1@b.co', '{{TODAY}}', '{{DOB}}', '', '{{TODAY_MINUS_18_YEARS}}', '{{RANDOM_NUMBER_1_TO_28}}', '{{TODAY_MINUS_1_DAY_AND_1_YEAR_DMY}}']) assert.equal(dateKeysOf(t), false, t);
  assert.equal(one({ ...dob, type: 'Maya' }, 'selenium', 1).code.how, undefined);
  // From the account the checker wrote into the file.
  assert.deepEqual(compileFile(file('selenium', [dob], { account: { kit: 4, habits: 1 } })).tests[0].rows[0].code.how, { dateKeys: true });
  assert.equal(compileFile(file('selenium', [dob])).tests[0].rows[0].code.how, undefined);
  // It needs the app that knows it, and a run in the person's own browser cannot do it.
  assert.equal(neededApp(rows(dob, 'selenium', 1)), CODE_APP_4); assert.equal(neededApp(rows(dob, 'selenium', 0)), '1.1.35');
  assert.equal(browserNeeds(one(dob, 'selenium', 1)), 'never'); assert.equal(browserNeeds({ ...one(dob, 'selenium', 0), locator_value_1: 'input[type=date]', code: { ...one(dob, 'selenium', 0).code, learned: ['input[type=date]'] } }), null);
  assert.deepEqual(sanitizeCode({ how: { dateKeys: true } }), { how: { dateKeys: true } }); assert.equal(sanitizeCode({ how: { dateKeys: 'yes' } }), null);
  assert.notEqual(stepsFingerprint(rows(dob, 'selenium', 1)), stepsFingerprint(rows(dob, 'selenium', 0)), 'a word added to a step is an edit');
});

test('a stored test keeps its fingerprint; a word added to a step is an edit', () => {
  const steps = [{ open: 'https://x.test/' }, { type: 'Maya', into: L }, { drag: L, to: T }, { click: { css: '#go' }, at: 'topLeft' }];
  // As stepsFingerprint gave them before these words (2026-12-04).
  assert.equal(stepsFingerprint(rows(steps, 'cypress')), '0bd13cd73899f54d');
  assert.equal(stepsFingerprint(rows(steps, 'selenium')), '6fb35815fd37904a');
  assert.equal(stepsFingerprint(rows(steps, 'playwright')), 'f044ba0a882e5b5e');
  const was = stepsFingerprint(rows(steps, 'selenium'));
  for (const [i, more] of [[1, { existing: 'typedOver' }], [2, { moves: 2 }], [2, { at: 'top' }]]) assert.notEqual(stepsFingerprint(rows(steps.map((s, k) => (k === i ? { ...s, ...more } : s)), 'selenium')), was, JSON.stringify(more));
  assert.notEqual(stepsFingerprint(rows(steps, 'cypress', 1)), '0bd13cd73899f54d', 'the visit\'s habit is an edit of a Cypress test');
});

test('a copied step keeps the words, and nothing else under their names', () => {
  assert.deepEqual(sanitizeCode({ how: { existing: 'typedOver', moves: 2, at: { x: 10, y: 10 } }, status: 'ok' }), { how: { existing: 'typedOver', moves: 2, at: { x: 10, y: 10 } }, status: 'ok' });
  for (const bad of [{ how: { existing: 'kept' } }, { how: { moves: 1 } }, { how: { moves: 101 } }, { how: { moves: 2.5 } }, { how: { moves: '3' } }, { status: 'any' }, { status: 404 }]) assert.equal(sanitizeCode(bad), null, JSON.stringify(bad));
});

test('where such a step can run, and which app it needs', () => {
  // A run in the person's own browser knows none of them.
  assert.equal(browserNeeds(one({ open: 'https://x.test/' }, 'cypress', 1)), 'never');
  assert.equal(browserNeeds(one({ open: 'https://x.test/' }, 'cypress', 0)), null, 'as today');
  assert.equal(browserNeeds(one({ type: 'x', into: L, existing: 'typedOver' }, 'testcafe')), 'never');
  const need = (s, f = 'selenium', h = 0) => neededApp(rows(s, f, h));
  for (const [s, f, h] of [[{ type: 'x', into: L, existing: 'typedOver' }, 'testcafe'], [{ drag: L, to: T, moves: 2 }], [{ drag: L, to: T, at: 'top' }], [{ open: 'https://x.test/' }, 'cypress', 1]]) assert.equal(need(s, f, h), CODE_APP_4, JSON.stringify(s));
  assert.equal(CODE_APP_4, '1.1.38'); assert.equal(CODE_APP, '1.1.35', 'never raised');
  assert.equal(need({ type: 'x', into: L, force: true }), CODE_APP_3);
  assert.equal(need({ drag: L, to: T }), '1.1.35'); assert.equal(need({ open: 'https://x.test/' }, 'cypress', 0), '1.1.35');
  // A click at a place has needed 1.1.37 since it was built; it still does.
  assert.equal(need({ click: L, at: 'top' }), CODE_APP_3);
});

test('the checker compares the visit\'s failOnStatusCode with the step', () => {
  const differs = (code, step) => differsFromAction(code, step);
  const open = { open: 'https://x.test/a' };
  assert.match(differs("cy.visit('/a', { failOnStatusCode: false })", open), /failOnStatusCode: false\), the step does not: give it "status": "any"/);
  assert.equal(differs("cy.visit('/a', { failOnStatusCode: false })", { ...open, status: 'any' }), null);
  assert.equal(differs("cy.visit({ url: '/a', failOnStatusCode: false })", { ...open, status: 'any' }), null);
  assert.match(differs("cy.visit('/a')", { ...open, status: 'any' }), /the step lets the page answer anything, the code does not/);
  assert.match(differs("cy.visit('/a', { timeout: 30000 })", { ...open, status: 'any' }), /the code does not/);
  assert.equal(differs("cy.visit('/a')", open), null);
  // Options the line does not show may say either.
  assert.equal(differs("cy.visit('/a', options)", { ...open, status: 'any' }), null);
  assert.equal(differs("cy.visit('/a', options)", open), null);
  // Playwright's goto passes on a 404 whatever the step says.
  assert.equal(differs("await page.goto('/a')", { ...open, status: 'any' }), null);
  // Through the whole account, and the account written into the file says which habits a run keeps.
  const code = "it('one', () => {\n  cy.visit('/a', { failOnStatusCode: false });\n});";
  const look = (step) => accountFor({ pieces: [], notConverted: [], tests: [{ id: 'one', from: [{ file: 'a.cy.js', test: 'one' }], steps: [step] }] }, [{ path: 'a.cy.js', text: code }]);
  assert.deepEqual(look({ open: '{{BASE_URL}}/a', status: 'any', src: 'a.cy.js:2' }).differs, []);
  assert.match(look({ open: '{{BASE_URL}}/a', src: 'a.cy.js:2' }).differs.map(d => d.how).join(), /failOnStatusCode: false/);
  assert.equal(accountOf(look({ open: '{{BASE_URL}}/a', status: 'any', src: 'a.cy.js:2' }), 'x').habits, HABITS);
});
