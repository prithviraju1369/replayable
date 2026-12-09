// Cypress's be.visible (2026-12-05, corpus round of 2026-12-04, reading item 2): for Cypress an element
// that is transparent, or inside one that is, is hidden. A "shown" or "not shown" check of a Cypress
// file checked with the kit that knows it (habits 3) says so on the step itself (`code.seen`); every
// other framework, every condition, every file of an earlier kit and every step saved before compiles
// as it did.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileSteps, habitsOf, stepsFingerprint } from './compile.js';
import { HABITS } from './format.js';
import { sanitizeCode, browserNeeds, withWhich } from './stepCode.js';
import { neededApp, CODE_APP, CODE_APP_3, CODE_APP_4, CODE_APP_5 } from '../stepVersions.js';

const CARD = { css: '[data-testid="product-card"]' };
// As a file of this kit compiles (the checker writes its habits into it).
const rows = (steps, f, habits = HABITS) => compileSteps([].concat(steps), { habits: habitsOf(f, { habits }) }).rows;
const one = (s, f) => rows(s, f)[0];
// Every shape of a shown check, a condition, and an "Either … or …" with a shown check in it.
const STEPS = [{ open: 'https://x.test/' }, { check: 'shown', on: CARD }, { check: 'notShown', on: { css: '.toast' } }, { check: 'shown', on: { role: 'button', name: 'Save' } }, { check: 'shown', on: { css: '.card' }, each: true },
  { ifShown: { css: '.banner' }, steps: [{ click: { css: '.banner .close' } }] }, { check: 'anyOf', checks: [{ check: 'shown', on: { css: '.a' } }, { check: 'text', on: { css: '.b' }, is: 'x' }] }];
const PLAIN = [{ open: 'https://x.test/' }, { click: CARD }, { check: 'text', on: CARD, is: 'x' }, { ifShown: { css: '.banner' }, steps: [{ click: { css: '.banner .close' } }] }];

test('a shown or not-shown check of a Cypress file says so, and is looked for the code\'s way every time; a condition does not', () => {
  for (const s of [{ check: 'shown', on: CARD }, { check: 'notShown', on: CARD }, { check: 'shown', on: CARD, each: true }, { check: 'shown', on: { text: 'Added' } }, { check: 'shown', on: CARD, optional: true }]) {
    const r = one(s, 'cypress');
    assert.deepEqual([r.code.seen, r.code.always], [true, true], JSON.stringify(s));
  }
  // Any of those the locator finds counts: no selectors of one of them are taken.
  assert.equal(one({ check: 'shown', on: CARD }, 'cypress').code.own, undefined);
  const all = rows(STEPS, 'cypress');
  assert.deepEqual(all.filter(r => r.code?.seen).map(r => r.action_type), ['assert-element-visible', 'assert-element-not-visible', 'assert-element-visible', 'assert-element-visible']);
  // jQuery's :visible and find().length: a condition is what it was, and so is what is in it.
  assert.deepEqual(all.filter(r => /^block-|^click$/.test(r.action_type) && r.code).map(r => r.code.seen), [undefined, undefined]);
  // One check of an "Either … or …" is run with its own code.
  const [inner] = JSON.parse(all.find(r => r.action_type === 'assert-any').value).checks;
  assert.deepEqual([inner.code.seen, inner.code.always], [true, true]);
  // Nothing else of a Cypress file carries it.
  assert.deepEqual(rows(PLAIN, 'cypress').filter(r => r.code?.seen), []);
});

test('every other framework compiles as it did, byte for byte; so does a Cypress test without such a check', () => {
  for (const f of ['playwright', 'testcafe', 'puppeteer']) assert.ok(!JSON.stringify(rows(STEPS, f)).includes('"seen"'), f);
  // WebDriver's isDisplayed asks it too, from the kit of habits 4 (habits4.test.js): a file checked before compiles as it did.
  for (const f of ['selenium', 'webdriverio']) assert.ok(!JSON.stringify(rows(STEPS, f, 3)).includes('"seen"'), f);
  // The hashes of the same steps before the change (2026-12-05).
  assert.equal(stepsFingerprint(rows(STEPS, 'playwright')), '7feab866625f10f7');
  assert.equal(stepsFingerprint(rows(STEPS, 'selenium', 3)), 'e602e44f8b8074a4');
  assert.equal(stepsFingerprint(rows(PLAIN, 'cypress', 0)), 'def5d533224bffee');
  // A shown check of Playwright is still found once and then by what a run took.
  assert.deepEqual([one({ check: 'shown', on: CARD }, 'playwright').code.always, one({ check: 'shown', on: CARD }, 'playwright').code.own], [undefined, '[data-testid="product-card"]']);
});

test('a Cypress file of an earlier kit, uploaded again unchanged, is the same as before; checked again with this kit, its tests with such a check are changed', () => {
  assert.equal(HABITS, 4);   // 4: the review of 2026-12-06 (what an older file compiles to is pinned below)
  const steps = [{ open: 'https://x.test/' }, { check: 'shown', on: { role: 'button', name: 'Save' } }, { check: 'notShown', on: { css: '.toast' } }, { check: 'shown', on: CARD }];
  // The hashes the same steps were saved with by the platform of 22c1179 (compile.js there, run on these
  // steps): no word, and looked for the code's way only where they were then. Habits 1 adds Cypress's visit.
  const SAVED = { 0: '0bcf4c49a12333e0', 1: '356c5783d863a86f', 2: '356c5783d863a86f' };
  // A file checked by the kit of 2026-12-04 (no habits), of 2026-12-05 (1), or of batch 2 (2): rows and hash as they were.
  for (const habits of [0, 1, 2]) {
    const before = rows(steps, 'cypress', habits);
    assert.ok(!JSON.stringify(before).includes('"seen"'), `habits ${habits}`);
    assert.equal(stepsFingerprint(before), SAVED[habits], `habits ${habits}`);
    // The check by its css is found once, then by what a run took, as before: not looked for the code's way every time.
    assert.deepEqual([before[3].code.always, before[3].code.own], [undefined, '[data-testid="product-card"]']);
    assert.ok(!JSON.stringify(rows(STEPS, 'cypress', habits)).includes('"seen"'), `habits ${habits}`);
  }
  // The same code checked again with this kit: a changed test (the person is asked, as for any change).
  const now = rows(steps, 'cypress');
  assert.notEqual(stepsFingerprint(now), SAVED[1]);
  assert.deepEqual(now.filter(r => r.code?.seen).length, 3);
  // Checked with the kit of habits 3 and uploaded again unchanged: what it was then (habits 4 changes nothing of these steps).
  assert.equal(stepsFingerprint(rows(steps, 'cypress', 3)), stepsFingerprint(now));
});

test('a copied step keeps the word, and "which one" keeps it; nothing else passes for it', () => {
  const r = one({ check: 'shown', on: CARD }, 'cypress');
  assert.equal(sanitizeCode(r.code).seen, true);
  assert.equal(sanitizeCode(JSON.stringify(r.code)).seen, true);
  for (const bad of ['yes', 1, 'true', {}]) assert.equal(sanitizeCode({ ...r.code, seen: bad }).seen, undefined, JSON.stringify(bad));
  assert.equal(withWhich(r.code, 1).code.seen, true);
  assert.equal(withWhich(r.code, null).code.seen, true);
});

test('such a check never runs in the person\'s own browser, and needs app 1.1.39, also inside an "Either … or …"', () => {
  for (const s of [{ check: 'shown', on: CARD }, { check: 'notShown', on: CARD }, { check: 'shown', on: { role: 'button', name: 'Save' } }]) {
    const r = one(s, 'cypress');
    assert.equal(browserNeeds(r), 'never', JSON.stringify(s));
    // Even once a run has taken selectors for it, by hand or by an older platform.
    assert.equal(browserNeeds({ ...r, locator_value_1: '#card', code: { ...r.code, always: undefined, learned: ['#card'] } }), 'never');
    assert.equal(neededApp([r]), CODE_APP_5, JSON.stringify(s));
  }
  assert.equal(CODE_APP_5, '1.1.39');
  assert.deepEqual([CODE_APP, CODE_APP_4], ['1.1.35', '1.1.38'], 'never raised');
  // The same checks of Playwright: as today.
  const pw = one({ check: 'shown', on: CARD }, 'playwright');
  assert.equal(browserNeeds(pw), 'first');
  assert.equal(browserNeeds({ ...pw, locator_value_1: '#card', code: { ...pw.code, learned: ['#card'] } }), null);
  assert.equal(neededApp([pw]), CODE_APP);
  assert.equal(neededApp(rows({ check: 'notShown', on: CARD }, 'playwright')), CODE_APP);
  // "Either … or …": with a Cypress shown check in it, and without.
  const any = (f) => rows({ check: 'anyOf', checks: [{ check: 'shown', on: { css: '.a' } }, { check: 'text', on: { css: '.b' }, is: 'x' }] }, f);
  assert.equal(neededApp(any('cypress')), CODE_APP_5);
  assert.equal(neededApp(any('playwright')), CODE_APP_3);
  assert.equal(neededApp([{ action_type: 'assert-any', value: JSON.stringify({ checks: [{ action_type: 'assert-element-has', value: '{"rules":[{"kind":"text","op":"equals","value":"seen"}]}' }, { action_type: 'assert-element-visible', code: { locator: { css: '.a' }, always: true } }] }) }]), CODE_APP_3, 'a text that says "seen" is no word');
  // Only true is the word.
  assert.equal(neededApp([{ action_type: 'assert-element-visible', code: { seen: 'yes' } }]), null);
});
