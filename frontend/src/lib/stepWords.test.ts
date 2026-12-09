// stepWords.js is a whole-file mirror of the extension's src/services/stepWords.js: the
// recorder and the dashboard name a step with the same words. Compared when the extension
// repo is checked out next to this one (it is on a developer machine).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { describeStep, stepSentence, targetName, ordinal, momentWords, momentInZone } from './stepWords.js';

const here = new URL('./stepWords.js', import.meta.url);
const ext = new URL('../../../../replayable-recorder/src/services/stepWords.js', import.meta.url);
const skip = !fs.existsSync(ext) && 'extension repo not checked out next to this one';

test('identical to the extension copy', { skip }, () => {
  assert.equal(fs.readFileSync(here, 'utf8'), fs.readFileSync(ext, 'utf8'), 'frontend/src/lib/stepWords.js differs from the extension src/services/stepWords.js');
});

test('a run result row (snake_case) reads like the step did while it was recorded', () => {
  const click = { action_type: 'click', locator_value_1: '#add', locator_value_2: "//button[normalize-space(.)='Add to cart']" };
  assert.equal(stepSentence(click), 'Click “Add to cart”', 'readable words win over an id anywhere in the chain');
  assert.equal(stepSentence({ action_type: 'click', locator_value_1: '#checkout' }), 'Click #checkout');
  assert.equal(stepSentence({ action_type: 'fill', value: 'Par', locator_value_1: '#search' }), 'Type “Par”');
  assert.equal(stepSentence({ action_type: 'navigate', url: 'http://localhost:8940/app' }), 'Go to localhost:8940/app');
  assert.equal(stepSentence({ action_type: 'wait', value: '2000' }), 'Wait 2 seconds');
  assert.equal(stepSentence({ action_type: 'press', value: 'Enter', locator_value_1: '#q' }), 'Press Enter');
  assert.equal(stepSentence({ action_type: 'assert-text-visible', value: 'Order placed' }), 'Check text “Order placed”');
  assert.equal(stepSentence({ action_type: 'assert-network-request', value: JSON.stringify({ method: 'POST', urlPattern: '*/api/cart*' }) }), 'Check that the page sends “cart” to the server');
  // A check of what the page sent to ANOTHER site says so, with that site's name: it is not the tested site's own server (usability review, 2026-12-06).
  assert.equal(stepSentence({ action_type: 'assert-network-request', url: 'https://www.saucedemo.com/inventory.html', value: JSON.stringify({ method: 'POST', urlPattern: '*://events.backtrace.io/api/unique-events/submit*' }) }), 'Check that the page sends “unique events submit” to another site (events.backtrace.io)');
  assert.equal(stepSentence({ action_type: 'assert-network-request', value: JSON.stringify({ method: 'POST', urlPattern: '*/collect*', background: { kind: 'tracking', host: 'www.google-analytics.com', other: true } }) }), 'Check that the page sends “collect” to another site (google-analytics.com)');
  assert.equal(stepSentence({ action_type: 'click', locator_value_1: '/html/body/div[2]/button' }), 'Click');
  assert.equal(describeStep({ actionType: 'fill', value: 'x', locatorValues: ['#q'] }).detail, '“x”');
  assert.equal(targetName(['[data-testid="buy"]']), 'buy');
});

test('a value stored before the first page says which page it is for, and never what it holds', () => {
  const b = (v: object) => ({ action_type: 'browser', value: JSON.stringify(v) });
  assert.equal(stepSentence(b({ do: 'setStorage', key: 'jwtToken', value: 'SECRET', early: true })), 'Store in the local storage “jwtToken”, for the first page the test opens if none is open yet');
  assert.equal(stepSentence(b({ do: 'setStorage', key: 'jwtToken', value: 'SECRET' })), 'Store in the local storage “jwtToken”');
  assert.equal(stepSentence(b({ do: 'setStorage', key: 's', value: 'SECRET', session: true, early: true })), 'Store in the session storage “s”, for the first page the test opens if none is open yet');
  assert.equal(stepSentence(b({ do: 'clearStorage', early: true })), 'Empty the local storage');
});

test('a clock that sets only the date says that its timers keep running; the whole clock says it stops; the time in the app’s one date shape, with its time zone named', () => {
  // As a reader whose clock is on UTC reads it, where no environment's time zone is known: the moment
  // in the reader's own time zone and language, and the zone said after it (review 2026-12-06, F7).
  const said = execFileSync(process.execPath, ['--input-type=module', '-e', `
    const { stepSentence } = await import(${JSON.stringify(here.href)});
    const b = (v) => ({ action_type: 'browser', value: JSON.stringify(v) });
    console.log(JSON.stringify([
      stepSentence(b({ do: 'clock', at: '2026-12-24T18:00:00.000Z', only: 'date' })),
      stepSentence(b({ do: 'clock', only: 'date' })),
      stepSentence(b({ do: 'clock', at: '2026-12-24T18:00:00Z' })),
      stepSentence(b({ do: 'clock', at: '1798135200000' })),
      stepSentence(b({ do: 'clock' })),
      stepSentence(b({ do: 'clock', at: '{{LAUNCH_AT}}', only: 'date' })),
    ]));`], { env: { ...process.env, TZ: 'UTC', LC_ALL: 'en_GB.UTF-8', LANG: 'en_GB.UTF-8' }, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(said), [
    'Set the page’s date to 24 Dec 2026, 18:00, UTC (its timers keep running)',
    'Hold the page’s date at this moment (its timers keep running)',
    'Stop the page’s clock at 24 Dec 2026, 18:00, UTC',
    'Stop the page’s clock at 24 Dec 2026, 18:00, UTC',
    'Stop the page’s clock',
    'Set the page’s date to {{LAUNCH_AT}} (its timers keep running)',
  ]);
  // Here, in this computer's own zone and language: the same shape as every date of the app, never the stored text.
  const shape = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  assert.equal(momentWords('2023-08-29T00:00:00'), shape('2023-08-29T00:00:00'));
  assert.ok(!momentWords('2026-12-24T18:00:00Z').includes('T18'));
  assert.equal(momentWords('not a time'), 'not a time');
  // lib/utils.ts formatDate prints every date of the dashboard with these parts.
  const utils = fs.readFileSync(new URL('./utils.ts', import.meta.url), 'utf8');
  assert.match(utils, /day: 'numeric', month: 'short', \.\.\.\(sameYear \? \{\} : \{ year: 'numeric' \}\), hour: 'numeric', minute: '2-digit'/);
});

// One stored moment read 6:00 PM, 7:30 AM and 12:30 PM to three people of one team, beside a picker
// that said 18:00 (review 2026-12-06, F7). Where the page knows the time zone of the test's
// environment (the test page), the sentence is written in it, whoever reads; anywhere else it is in
// the reader's own zone, and says so.
test('a clock step reads the same to readers in three time zones where the environment’s zone is known, and names its zone everywhere', () => {
  const at = '2026-12-24T12:30:00.000Z';   // 18:00 in Asia/Kolkata, as the picker shows it
  const read = (TZ: string) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `
    const { stepSentence, describeStep, browserStepWords, momentInZone } = await import(${JSON.stringify(here.href)});
    const step = (v) => ({ action_type: 'browser', value: JSON.stringify(v) });
    console.log(JSON.stringify({
      known: stepSentence(step({ do: 'clock', at: ${JSON.stringify(at)} }), { timeZone: 'Asia/Kolkata' }),
      date: stepSentence(step({ do: 'clock', only: 'date', at: ${JSON.stringify(at)} }), { timeZone: 'Asia/Kolkata' }),
      parts: describeStep(step({ do: 'clock', at: ${JSON.stringify(at)} }), { timeZone: 'Asia/Kolkata' }).detail,
      words: browserStepWords({ do: 'clock', at: ${JSON.stringify(at)} }, { timeZone: 'Asia/Kolkata' }).detail,
      own: stepSentence(step({ do: 'clock', at: ${JSON.stringify(at)} })),
      unknown: momentInZone(${JSON.stringify(at)}, 'Mars/Olympus'),
    }));`], { env: { ...process.env, TZ, LC_ALL: 'en_GB.UTF-8', LANG: 'en_GB.UTF-8' }, encoding: 'utf8' }));
  const kolkata = read('Asia/Kolkata'), newYork = read('America/New_York'), london = read('Europe/London');
  for (const reader of [kolkata, newYork, london]) {
    assert.equal(reader.known, 'Stop the page’s clock at 24 Dec 2026, 18:00, Asia/Kolkata time');
    assert.equal(reader.date, 'Set the page’s date to 24 Dec 2026, 18:00, Asia/Kolkata time (its timers keep running)');
    assert.equal(reader.parts, 'at 24 Dec 2026, 18:00, Asia/Kolkata time');
    assert.equal(reader.words, 'at 24 Dec 2026, 18:00, Asia/Kolkata time');
  }
  // No environment's zone known (the run page, the recorder): each reader's own clock, named.
  assert.equal(newYork.own, 'Stop the page’s clock at 24 Dec 2026, 7:30, America/New_York time');
  assert.equal(london.own, 'Stop the page’s clock at 24 Dec 2026, 12:30, Europe/London time');
  assert.match(kolkata.own, /^Stop the page’s clock at 24 Dec 2026, 18:00, Asia\/(Kolkata|Calcutta) time$/);
  // A zone this computer does not know is not used: the reader's own, named.
  assert.equal(newYork.unknown, '24 Dec 2026, 7:30, America/New_York time');
  // What is no moment stays as it is, and nothing but an options object is read as one (a list's index).
  assert.equal(momentInZone('{{LAUNCH_AT}}', 'Asia/Kolkata'), '{{LAUNCH_AT}}');
  assert.equal(momentInZone('not a time', 'Asia/Kolkata'), 'not a time');
  assert.equal(momentInZone('1798135200000', 'UTC'), momentInZone('2026-12-24T18:00:00Z', 'Etc/UTC'));
  assert.match(momentInZone('2026-12-24T18:00:00Z', 'UTC'), /, UTC$/);
  const steps = [{ action_type: 'browser', value: JSON.stringify({ do: 'clock', at }) }];
  assert.deepEqual(steps.map(stepSentence as any), [stepSentence(steps[0])]);
});

test('the test page and "Add step" write a step’s sentence with the time zone of the test’s environment, the one the picker shows', () => {
  const page = fs.readFileSync(new URL('../pages/SessionDetail.tsx', import.meta.url), 'utf8');
  assert.match(page, /data-testid="step-sentence"[^\n]*\{plainStep\(a, \{ timeZone: sessionVariables\.timeZone \}\)\}/);
  const dialog = fs.readFileSync(new URL('../components/AddStepDialog.tsx', import.meta.url), 'utf8');
  assert.match(dialog, /plainStep\(a as any, \{ timeZone \}\)/);
  const labels = fs.readFileSync(new URL('./stepLabels.js', import.meta.url), 'utf8');
  assert.match(labels, /case 'browser': case 'element': case 'assert-browser': case 'assert-any': return stepSentence\(step, options\);/);
});

test('ordinals', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th']);
});
