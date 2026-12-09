import test from 'node:test';
import assert from 'node:assert/strict';
import { ranButCheckedNothing, ranWithoutChecksLine, testsPassedLine } from './runWords.ts';

test('a batch whose tests check nothing does not say they passed', () => {
  assert.equal(ranWithoutChecksLine(4, 4, 4), '4 of 4 tests passed. 4 of those have no checks');
  assert.equal(ranWithoutChecksLine(4, 4, 1), '4 of 4 tests passed. 1 of those has no checks');
  assert.equal(ranWithoutChecksLine(1, 1, 1), '1 of 1 test passed. It has no checks');
  assert.equal(ranWithoutChecksLine(2, 3, 2), '2 of 3 tests passed. 2 of those have no checks');
  // With a check in every test the headline stays as it was.
  assert.equal(testsPassedLine(4, 4), '4 of 4 tests passed');
});

test('which runs checked nothing: completed, no known issue, and no check among their steps', () => {
  assert.equal(ranButCheckedNothing({ status: 'completed', check_count: 0 }), true);
  assert.equal(ranButCheckedNothing({ status: 'completed', no_checks: true, check_count: 2 }), true);
  assert.equal(ranButCheckedNothing({ status: 'completed', check_count: 3 }), false);
  assert.equal(ranButCheckedNothing({ status: 'failed', check_count: 0 }), false);
  assert.equal(ranButCheckedNothing({ status: 'completed', check_count: 0, known_fault: { at: [1] } }), false);
  // An answer without the counts (an older server) claims nothing.
  assert.equal(ranButCheckedNothing({ status: 'completed' }), false);
  assert.equal(ranButCheckedNothing({ status: 'completed', check_count: null }), false);
});
