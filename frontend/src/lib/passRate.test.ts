import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countsAsPassed, countsInRate, passedWithoutChecks, isFinishedRun, passRateOf, PASS_RATE_RULE, PASS_RATE_LINE, passRateLine } from './passRate.ts';

const passed = { status: 'completed' }, failed = { status: 'failed' };
const known = { status: 'completed', known_fault: { at: [11], why: 'BUG-77 Rucksack is not sold yet' } };
const nothing = { status: 'completed', no_checks: true };

// The QA-terms review of 2026-12-07 (N9): 2 passed, 1 passed with a known issue and 5 failed read "25%".
test('a run that passed with a known issue counts as passed; one that checked nothing does not', () => {
  assert.deepEqual([passed, known, nothing, failed, { status: 'running' }, { status: 'queued' }, null, undefined].map(countsAsPassed), [true, true, false, false, false, false, false, false]);
  // a known issue does not make a pass of a run that checked nothing, nor of one that failed
  assert.equal(countsAsPassed({ ...known, no_checks: true }), false);
  assert.equal(countsAsPassed({ ...known, status: 'failed' }), false);
  assert.equal(passRateOf([passed, passed, known, failed, failed, failed, failed, failed]), 38);   // 3 of 8, not 2 of 8
  assert.equal(passRateOf([known]), 100);
  assert.equal(passRateOf([nothing, passed]), 50);
});

test('only runs that are over are counted; none at all is no rate', () => {
  assert.deepEqual([passed, failed, { status: 'running' }, { status: 'queued' }, {}].map(isFinishedRun), [true, true, false, false, false]);
  assert.equal(passRateOf([{ status: 'running' }, { status: 'queued' }]), null);
  assert.equal(passRateOf([]), null); assert.equal(passRateOf(null), null);
  assert.equal(passRateOf([passed, { status: 'running' }]), 100);
});

test('the rule is said in words a person reads, with both cases', () => {
  assert.match(PASS_RATE_RULE, /passed with a known issue counts as passed/);
  assert.match(PASS_RATE_RULE, /checked nothing does not/);
});

// The third look of 2026-12-07 (A1): three recorded tests without a check read "100%" and "All clear".
test('a recorded run without a check (check_count 0) is no pass in the rate, and is told apart', () => {
  const empty = { status: 'completed', check_count: 0 }, checked = { status: 'completed', check_count: 2 };
  assert.deepEqual([empty, checked, passed, nothing, known, failed, { status: 'failed', check_count: 0 }, null].map(passedWithoutChecks), [true, false, false, true, false, false, false, false]);
  assert.equal(passedWithoutChecks({ ...known, check_count: 0 }), false);
  // its own label still says "Passed" (with an amber "no checks" beside it); the rate does not count it
  assert.equal(countsAsPassed(empty), true);
  assert.deepEqual([empty, checked, passed, known, nothing, failed].map(countsInRate), [false, true, true, true, false, false]);
  assert.equal(passRateOf([empty, empty, empty, checked]), 25);
  assert.ok(PASS_RATE_RULE.endsWith(PASS_RATE_LINE));
});

// A first-time visitor of 2026-12-30: two green runs, one failed, "Pass rate 0%".
test('no run had a check: no rate, and the line says which runs and what to do', () => {
  const empty = { status: 'completed', check_count: 0 }, emptyFailed = { status: 'failed', check_count: 0 }, checked = { status: 'completed', check_count: 2 };
  assert.equal(passRateOf([empty, empty, emptyFailed]), null);
  assert.equal(passRateOf([empty, failed]), 0);
  assert.equal(passRateOf([emptyFailed, emptyFailed]), 0, 'everything failed: that is said');
  assert.equal(passRateOf([empty, empty, checked, failed]), 25);
  assert.deepEqual(passRateLine([empty, empty, emptyFailed], null), { addCheck: true, text: 'Pass rate: 2 of the 3 runs checked nothing, so they do not count as passed. Add a check to the test and run it again.' });
  assert.match(passRateLine([empty], null)!.text, /: the only run checked nothing, so it does not count/);
  assert.match(passRateLine([empty, empty], null)!.text, /: all 2 runs/);
  assert.deepEqual(passRateLine([checked], 100), { addCheck: false, text: 'Pass rate: a run that passed with a known issue counts as passed. A run that checked nothing does not.' });
  assert.equal(passRateLine([], null), null);
});
