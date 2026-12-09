// Only the page's date stands still, its timers go on (2026-12-05, corpus round of 2026-12-04:
// cy-ts-realworldapp's cy.clock(t, ["Date"]); Playwright's clock.setFixedTime). The engine's side,
// and that one run sets the clock one way, are in runner engine/browserSteps.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { problemsOf } from './format.js';
import { compileSteps, habitsOf, stepsFingerprint } from './compile.js';
import { browserNeeds } from './stepCode.js';
import { neededApp, CODE_APP, CODE_APP_3, CODE_APP_4, CODE_APP_5 } from '../stepVersions.js';

const file = (steps) => ({ format: 'replayable-migration/1', source: { framework: 'cypress' }, settings: [], pieces: [], notConverted: [], tests: [{ id: 't', title: 'T', from: [{ file: 'a.cy.js', test: 'one' }], steps }] });
const said = (...steps) => problemsOf(file(steps)).map(p => p.what).join('\n');
const rows = (steps, f = 'cypress') => compileSteps(steps, { habits: habitsOf(f, { habits: 1 }) }).rows;
const one = (s, f) => rows([s], f)[0];

test('the file says "dateOnly" on a clock, true or not at all', () => {
  assert.equal(said({ clock: '2023-08-29T00:00:00', dateOnly: true }, { clock: true, dateOnly: true }, { clock: 1693267200000, dateOnly: true }), '');
  for (const dateOnly of [false, 'true', 1]) assert.match(said({ clock: '2023-08-29T00:00:00', dateOnly }), /"dateOnly" is true \(only the page's date stands still, its timers go on\), or left out/, String(dateOnly));
  for (const s of [{ clockForward: 5000, dateOnly: true }, { windowSize: { width: 375, height: 667 }, dateOnly: true }]) assert.match(said(s), /"dateOnly" does not go with/, JSON.stringify(s));
});

test('a clock with the word only sets the date; without it the step of today, and no stored fingerprint moves', () => {
  for (const f of ['cypress', 'playwright', 'selenium']) {
    assert.equal(one({ clock: '2023-08-29T00:00:00', dateOnly: true }, f).value, '{"do":"clock","at":"2023-08-29T00:00:00","only":"date"}', f);
    assert.equal(one({ clock: true, dateOnly: true }, f).value, '{"do":"clock","only":"date"}', f);
    assert.equal(one({ clock: '2023-08-29T00:00:00' }, f).value, '{"do":"clock","at":"2023-08-29T00:00:00"}', f);
    assert.equal(one({ clock: true }, f).value, '{"do":"clock"}', f);
  }
  const steps = [{ open: 'https://x.test/' }, { clock: '2023-08-29T00:00:00' }, { clock: true }, { clockForward: 5000 }];
  // As stepsFingerprint gave them before the word (2026-12-05, 22c1179).
  assert.equal(stepsFingerprint(rows(steps, 'cypress')), 'f88da6ec580e5c8b');
  assert.equal(stepsFingerprint(rows(steps, 'playwright')), 'c964a5ca64bf1d5f');
  assert.notEqual(stepsFingerprint(rows(steps.map((s, i) => (i === 1 ? { ...s, dateOnly: true } : s)))), 'f88da6ec580e5c8b', 'the word added to a step is an edit');
});

test('it needs the app that knows it, and a run in the person\'s own browser cannot do it', () => {
  assert.equal(CODE_APP_5, '1.1.39'); assert.equal(CODE_APP, '1.1.35', 'never raised'); assert.equal(CODE_APP_4, '1.1.38', 'never raised');
  assert.equal(neededApp(rows([{ clock: '2023-08-29T00:00:00', dateOnly: true }])), CODE_APP_5);
  assert.equal(neededApp(rows([{ clock: true, dateOnly: true }])), CODE_APP_5);
  // A clock as today needs what a browser step has needed since it was built.
  assert.equal(neededApp(rows([{ clock: '2023-08-29T00:00:00' }])), CODE_APP_3);
  // The mark on another kind of browser step (its kind changed in the dialog) means nothing, nor another value.
  const browser = (v) => ({ action_type: 'browser', value: JSON.stringify(v) });
  for (const v of [{ do: 'setStorage', key: 'k', value: '1', only: 'date' }, { do: 'clockForward', ms: 5, only: 'date' }, { do: 'clock', only: 'all' }, { do: 'clock', at: 'only' }]) assert.equal(neededApp([browser(v)]), CODE_APP_3, JSON.stringify(v));
  assert.equal(neededApp([browser({ do: 'clock', only: 'date' })]), CODE_APP_5);
  assert.equal(browserNeeds(one({ clock: true, dateOnly: true })), 'never');
});
