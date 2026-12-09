// "Set something in the browser": only the page's date stands still, offered first among the
// clock choices; the old way says what it also stops (APP-SIDE.md feature 14). A stored clock
// step without `only` stays what it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CLOCK_DOES, browserChoiceOf, clockSpec } from './clockChoice.ts';

test('the new choice comes first among the clock choices, the old one says what stops with it', () => {
  assert.deepEqual(CLOCK_DOES.map(c => c.label), [
    'Set the page’s date and time (everything else keeps running)',
    'Stop the page’s clock at a time (animations and timers stop too)',
    'Let the stopped clock run on',
  ]);
  // The list the step's editor offers holds them in that order, after the other things to set.
  const editor = fs.readFileSync(new URL('../components/BrowserStepEditor.tsx', import.meta.url), 'utf8');
  const list = editor.slice(editor.indexOf('export const BROWSER_DOES'), editor.indexOf('];', editor.indexOf('export const BROWSER_DOES')));
  assert.match(list, /\{ value: 'newTab', label: 'Open a new tab' \},\s*\.\.\.CLOCK_DOES,\s*$/);
  assert.ok(!/value: 'clock'/.test(list), 'no second clock entry of its own');
  // The time is picked, not typed as UTC text.
  assert.match(editor, /<Input type="datetime-local"/);
  assert.ok(!editor.includes('2026-12-24T18:00:00Z'), 'no UTC text is offered to copy');
});

test('choosing writes the step: only the date, or the whole clock; the time chosen stays when switching', () => {
  assert.deepEqual(clockSpec('clockDate'), { do: 'clock', only: 'date' });
  assert.deepEqual(clockSpec('clock'), { do: 'clock' });
  assert.deepEqual(clockSpec('clockDate', { do: 'clock', at: '2026-12-24T12:30:00.000Z' }), { do: 'clock', only: 'date', at: '2026-12-24T12:30:00.000Z' });
  assert.deepEqual(clockSpec('clock', { do: 'clock', only: 'date', at: '2026-12-24T12:30:00.000Z' }), { do: 'clock', at: '2026-12-24T12:30:00.000Z' });
  // From something else, nothing is carried over.
  assert.deepEqual(clockSpec('clockDate', { do: 'setCookie', at: 'x' }), { do: 'clock', only: 'date' });
  for (const other of ['clockForward', 'setCookie', 'newTab']) assert.equal(clockSpec(other, { do: 'clock', at: 'x' }), null, other);
});

test('a stored step reads as the choice it is: without `only` it is the clock that stops, as it runs', () => {
  assert.equal(browserChoiceOf({ do: 'clock', at: '2026-12-24T18:00:00Z' }), 'clock');
  assert.equal(browserChoiceOf({ do: 'clock' }), 'clock');
  assert.equal(browserChoiceOf({ do: 'clock', only: 'date' }), 'clockDate');
  assert.equal(browserChoiceOf({ do: 'clock', only: 'time' }), 'clock');
  assert.equal(browserChoiceOf({ do: 'clockForward', ms: 1000 }), 'clockForward');
  assert.equal(browserChoiceOf({ do: 'setCookie' }), 'setCookie');
});

test('the test page and "Add step" hand the editor the time zone of the test’s environment', () => {
  const page = fs.readFileSync(new URL('../pages/SessionDetail.tsx', import.meta.url), 'utf8');
  assert.match(page, /<BrowserStepEditor [^\n]*timeZone=\{sessionVariables\.timeZone\}/);
  assert.match(page, /<AddStepDialog[\s\S]{0,400}timeZone=\{sessionVariables\.timeZone\}/);
  const dialog = fs.readFileSync(new URL('../components/AddStepDialog.tsx', import.meta.url), 'utf8');
  assert.match(dialog, /<BrowserStepFields [^\n]*timeZone=\{timeZone\}/);
  const vars = fs.readFileSync(new URL('../components/SessionVariables.tsx', import.meta.url), 'utf8');
  assert.match(vars, /v\.key === 'BROWSER_TIMEZONE' && !v\.is_secret/);
});
