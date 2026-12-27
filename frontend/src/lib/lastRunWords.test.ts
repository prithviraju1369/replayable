import test from 'node:test';
import assert from 'node:assert/strict';
import { failedBecause, amongRuns, withTurnedOff } from './lastRunWords.ts';

test('why the last run failed, in one clause', () => {
  // A known issue that no longer happens: every check passed and the run is red.
  assert.equal(failedBecause({ status: 'failed', failed_count: 0, first_failed_step: null, failure_reason: 'Step 10 passed. If “Cart badge shows the wrong number (BUG-77)” is fixed, remove the known issue from step 10 (its menu).' }),
    'a known issue no longer happens (step 10 passed)');
  assert.equal(failedBecause({ status: 'failed', failed_count: 16, first_failed_step: 5 }), 'failed at step 5 (16 steps failed)');
  assert.equal(failedBecause({ status: 'failed', failed_count: 1, first_failed_step: 14 }), 'failed at step 14');
  assert.equal(failedBecause({ status: 'failed', failed_count: 0, failure_reason: 'The worker stopped responding' }), 'it did not run to its end');
  assert.equal(failedBecause({ status: 'completed' }), null);
});

test('the last run and the runs before it are one sentence', () => {
  assert.equal(`Last run failed${amongRuns(2, 4)}`, 'Last run failed, 2 of the last 4 runs passed');
  assert.equal(`Last run passed${amongRuns(1, 1)}`, 'Last run passed, the only run so far');
  assert.equal(amongRuns(1, 1, 3), '', 'others wait or were stopped');
  assert.equal(amongRuns(0, 0), '');
});

test('the count line says how many steps are turned off', () => {
  assert.equal(withTurnedOff('20 steps (14 actions, 6 checks)', [{ turned_off: true }, { turned_off: false }, {}]), '20 steps (14 actions, 6 checks; 1 turned off)');
  assert.equal(withTurnedOff('20 steps (14 actions, 6 checks)', [{}, {}]), '20 steps (14 actions, 6 checks)');
});
