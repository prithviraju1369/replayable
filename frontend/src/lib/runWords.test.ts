import test from 'node:test';
import assert from 'node:assert/strict';
import { ranButCheckedNothing, ranWithoutChecksLine, testsPassedLine, stoppedBatchLine, stoppedAfter, stopBatchConfirm } from './runWords.ts';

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

test('a stopped batch: what passed without a check is counted as the list under it says, and how far each got', () => {
  assert.equal(stoppedBatchLine('Asha', 1, 3, 1, 1), 'Stopped by Asha: 1 of 3 tests had finished, 1 passed (it has no checks)');
  assert.equal(stoppedBatchLine(null, 3, 10, 2), 'Stopped: 3 of 10 tests had finished, 2 passed');
  assert.equal(stoppedBatchLine('Asha', 4, 9, 3, 2), 'Stopped by Asha: 4 of 9 tests had finished, 3 passed (2 of them have no checks)');
  assert.equal(stoppedBatchLine('Asha', 0, 3, 0), 'Stopped by Asha: no test had finished');
  assert.deepEqual([stoppedAfter(2, 4), stoppedAfter(0, 4), stoppedAfter(1, 1)], ['After 2 of 4 steps', 'Before its first step', 'After 1 of 1 step']);
  assert.equal(stopBatchConfirm(1, 3).message, '1 of 3 tests is finished and keeps its result. 2 tests are not finished. They will be stopped.');
  assert.equal(stopBatchConfirm(3, 3).message, 'All 3 tests have finished in the meantime: nothing is left to stop.');
  assert.equal(stopBatchConfirm(0, 1, 'runs').message, '1 run is not finished. It will be stopped.');
});
