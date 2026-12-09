// The run page's words are made in the dashboard (frontend/src/lib/*.js) and said again by the server
// (a results file, lists of runs, messages) from whole-file copies in lib/runPage/. This fails while a
// copy is out of date: `node scripts/sync-run-page-words.mjs` writes them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NAMES, stale } from '../../../scripts/sync-run-page-words.mjs';

test('the server\'s copies of the run page words are the dashboard\'s files', () => {
  assert.ok(NAMES.length >= 10);
  assert.deepEqual(stale(), [], 'run node scripts/sync-run-page-words.mjs');
});

test('the copies say what the run page says', async () => {
  const { plainStep } = await import('./runPage/stepLabels.js');
  const { stepExpectation, stepOutcome, failureLine } = await import('./runPage/runTrace.js');
  const check = { sequence: 10, status: 'failed', action_type: 'assert-element-has', value: JSON.stringify({ target: 'the badge of “Cart”', rules: [{ kind: 'text', op: 'equals', value: '3' }] }), error_message: 'badge “2”: text should be “3” (it reads “2”)' };
  assert.equal(plainStep(check), 'Check that the badge of “Cart” says “3”');
  assert.equal(stepExpectation(check), 'The badge of “Cart” says “3”');
  // One sentence, without the name again (the third review of 2026-12-07, B10).
  assert.equal(stepOutcome(check).summary, 'It should say “3”. It says “2”.');
  assert.equal(failureLine({ status: 'failed', results: [check], expectedSteps: 20, failureReason: null }), 'Failed at step 10, Check that the badge of “Cart” says “3”: It should say “3”. It says “2”.');
});
