import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testsPassedLine, ranWithoutChecksLine, batchCounts, batchVerdict } from './batchWords.js';

// The same sentences as frontend/src/lib/runWords.test.ts: the batch page, the list and Slack say one thing.
test('the sentence of a finished batch', () => {
  assert.equal(testsPassedLine(2, 2), '2 of 2 tests passed');
  assert.equal(testsPassedLine(0, 1), '0 of 1 test passed');
  assert.equal(testsPassedLine(0, 0), 'No test ran');
  assert.equal(ranWithoutChecksLine(4, 4, 2), '4 of 4 tests passed. 2 of those have no checks');
  assert.equal(ranWithoutChecksLine(4, 4, 1), '4 of 4 tests passed. 1 of those has no checks');
  assert.equal(ranWithoutChecksLine(1, 1, 1), '1 of 1 test passed. It has no checks');
});

test('a batch whose tests check nothing is amber and is never said to have passed', () => {
  const runs = [{ status: 'completed', check_count: 2 }, { status: 'completed', check_count: 1 }, { status: 'completed', check_count: 0 }, { status: 'completed', no_checks: true, check_count: 0 }];
  const c = batchCounts(runs);
  assert.deepEqual(c, { total: 4, passed: 2, failed: 0, unchecked: 2, knownIssue: 0, skipped: 0, stopped: 0 });
  assert.deepEqual(batchVerdict(c), { line: '4 of 4 tests passed. 2 of those have no checks', tone: 'warning' });
});

test('a skipped test (what it starts from did not pass) makes the batch red and is said', () => {
  const c = batchCounts([{ status: 'completed', check_count: 1 }, { status: 'failed', check_count: 1 }, { status: 'skipped' }]);
  assert.equal(c.skipped, 1);
  assert.deepEqual(batchVerdict(c), { line: '1 of 3 tests passed; 1 skipped because the test it starts from did not pass.', tone: 'danger' });
});

test('green only when every test passed with its checks; red when one failed; a known issue is amber', () => {
  assert.deepEqual(batchVerdict(batchCounts([{ status: 'completed', check_count: 1 }, { status: 'completed', check_count: 3 }])), { line: '2 of 2 tests passed', tone: 'success' });
  assert.deepEqual(batchVerdict(batchCounts([{ status: 'completed', check_count: 1 }, { status: 'failed', check_count: 3 }])), { line: '1 of 2 tests passed', tone: 'danger' });
  assert.deepEqual(batchVerdict(batchCounts([{ status: 'completed', check_count: 1 }, { status: 'completed', check_count: 0, known_fault: { at: [2], why: 'x' } }])), { line: '1 of 2 tests passed', tone: 'warning' });
  assert.deepEqual(batchVerdict(batchCounts([])), { line: 'No test ran', tone: 'warning' });
});
