import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retriedSaying, retriedMark, tryLine, ordinal, codeRetriesSaying } from './retried.ts';

const first = { try: 1, of: 3, sequence: 4, actionType: 'click', error: 'Button “Buy” was not found on the page.', failed: 1, on: 'Ana’s Mac' };
const second = { try: 2, of: 3, sequence: 4, error: 'Timed out', on: 'cloud', cloudMinutes: 0.4 };

test('a run that was not tried again says nothing', () => {
  assert.equal(retriedSaying(null, 'completed'), null);
  assert.equal(retriedSaying([], 'failed'), null);
  assert.equal(retriedMark(undefined, 'completed'), null);
});

test('each earlier try in one line: where it failed, why, and where it ran', () => {
  assert.equal(tryLine(first), 'The 1st try failed at step 4: Button “Buy” was not found on the page (on Ana’s Mac).');
  assert.equal(tryLine(second), 'The 2nd try failed at step 4: Timed out (in the cloud).');
  assert.equal(tryLine({ try: 1, of: 2, sequence: null, error: null }), 'The 1st try failed.');
  assert.deepEqual([11, 12, 13, 21, 22, 23].map(ordinal), ['11th', '12th', '13th', '21st', '22nd', '23rd']);
});

test('passed on a later try is a warning; failing every try and trying again are said as they are', () => {
  const passed = retriedSaying([first], 'completed')!;
  assert.deepEqual([passed.tone, passed.title, passed.lines.length], ['warning', 'Passed on the 2nd try (passed only when tried again)', 1]);
  assert.match(passed.note, /not steady at that step/);
  assert.equal(retriedSaying([first, second], 'failed')!.title, 'Failed on all 3 tries');
  assert.equal(retriedSaying([first], 'running')!.title, 'Trying again: try 2 of 3');
  assert.equal(retriedSaying([first], 'queued')!.title, 'Trying again: try 2 of 3');
  assert.deepEqual([retriedMark([first], 'completed'), retriedMark([first, second], 'failed'), retriedMark([first], 'running')], ['on the 2nd try', 'after 3 tries', 'try 2']);
});

test('the upload page of tests from code says in one sentence what their code says about trying again', () => {
  assert.equal(codeRetriesSaying([{ retries: null }, { retries: 0 }, {}]), null);
  assert.equal(codeRetriesSaying([{ retries: 2 }, { retries: 2 }]), 'A failed run of these tests is tried again up to 2 times, as your code says.');
  assert.equal(codeRetriesSaying([{ retries: 1 }]), 'A failed run of this test is tried once more, as your code says.');
  assert.equal(codeRetriesSaying([{ retries: 3 }, { retries: 0 }, { retries: 1 }]), 'A failed run of 2 of these tests is tried again up to 3 times, as your code says.');
  assert.equal(codeRetriesSaying([{ retries: 2 }]), 'A failed run of this test is tried again up to 2 times, as your code says.');
});
