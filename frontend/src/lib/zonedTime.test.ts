// The page's date and time is picked in the test's time zone and kept as a moment (APP-SIDE.md
// feature 14): 18:00 picked in India is 12:30 UTC, never 18:00 UTC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { knownZone, pickerValue, momentOf, pickable } from './zonedTime.ts';

test('a wall clock picked in a zone is kept as the moment it means there, and shown back the same', () => {
  assert.equal(momentOf('2026-12-24T18:00', 'Asia/Kolkata'), '2026-12-24T12:30:00.000Z');
  assert.equal(momentOf('2026-12-24T18:00', 'UTC'), '2026-12-24T18:00:00.000Z');
  assert.equal(momentOf('2026-12-24T18:00', 'America/New_York'), '2026-12-24T23:00:00.000Z');
  // Summer time: London is an hour ahead of UTC in July.
  assert.equal(momentOf('2026-07-01T09:30', 'Europe/London'), '2026-07-01T08:30:00.000Z');
  for (const zone of ['Asia/Kolkata', 'UTC', 'America/New_York', 'Europe/London', 'Australia/Sydney', 'Asia/Kathmandu']) {
    for (const wall of ['2026-12-24T18:00', '2026-03-29T12:00', '2026-11-01T00:15', '2027-01-01T00:00']) {
      assert.equal(pickerValue(momentOf(wall, zone), zone), wall, `${wall} in ${zone}`);
    }
  }
  assert.equal(pickerValue('2026-12-24T12:30:00.000Z', 'Asia/Kolkata'), '2026-12-24T18:00');
  // Milliseconds since 1970, as the engine also reads a stored time.
  assert.equal(pickerValue('1798135200000', 'UTC'), '2026-12-24T18:00');
});

test('nothing picked is no moment, and a stored time a picker cannot show is left to its text field', () => {
  assert.equal(momentOf('', 'UTC'), '');
  assert.equal(momentOf('24/12/2026 18:00', 'UTC'), '');
  assert.equal(pickerValue('', 'UTC'), '');
  assert.equal(pickerValue(undefined, 'UTC'), '');
  assert.equal(pickerValue('soon', 'UTC'), '');
  assert.equal(pickable(undefined), true);
  assert.equal(pickable('2026-12-24T18:00:00Z'), true);
  assert.equal(pickable('{{LAUNCH_AT}}'), false);
  assert.equal(pickable('soon'), false);
});

test('only a time zone the browser knows is taken', () => {
  assert.equal(knownZone('Europe/London'), 'Europe/London');
  assert.equal(knownZone(' Asia/Kolkata '), 'Asia/Kolkata');
  assert.equal(knownZone('Mars/Olympus'), null);
  assert.equal(knownZone(''), null);
  assert.equal(knownZone(null), null);
});
