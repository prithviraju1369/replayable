// The judge of a run with known faults (knownFaultJudge.js): which skipped steps the test itself left
// out, read from the results the same way wherever they come from; and that everything it gives is
// given by expectedFailure.js too, word for word.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as judgeFile from './knownFaultJudge.js';
import * as whole from './expectedFailure.js';
import { judgedRow, factsOfResult, marksFrom, judgeExpected, groupMarks, ALARM, NOT_CHECKED } from './knownFaultJudge.js';
import { marksToKeep, marksOfRun } from './expectedFailure.js';
import { finalVerdict } from '../services/runService.js';
import { outcomeOf } from './traceability.js';

const why = 'Sorting does nothing for problem user';
// A test its code expects to fail: the import marks every step.
const steps = [1, 2, 3, 4].map(sequence => ({ sequence, known_fault: { why, fromCode: true } }));
const copy = marksToKeep(steps);
// Results as an engine reports them (runner engine/testExecutor.js, the recorder's replay).
const passed = (sequence) => ({ sequence, status: 'passed', visualComparison: null });
const blockSkip = (sequence) => ({ sequence, status: 'skipped', errorMessage: 'Not run this time: the condition of its block did not hold', visualComparison: { kind: 'block', skipped: true } });
const verdict = (results, status = 'completed') => finalVerdict(status, { expected: results.length, reported: results.length, marks: marksOfRun(copy, results.map(r => judgedRow(factsOfResult(r)))) });

test('the day the fault is fixed, in a test with an "only if" block that did not hold: red "passed", not "not checked"', () => {
  const v = verdict([passed(1), passed(2), blockSkip(3), passed(4)]);
  assert.equal(v.status, 'failed');
  assert.match(v.reason, ALARM);
  assert.equal(v.reason, `Steps 1, 2 and 4 passed. If “${why}” is fixed, remove the known issue from them (the menu of any of them), or take the mark out of the code and bring the test over again.`);
  // A judged failure (JUnit: failure), not a run that could not be judged.
  assert.equal(outcomeOf({ status: 'failed', failure_reason: v.reason, failed_count: 0 }), 'failed');
  // With every step run it says the same, of all four.
  assert.match(verdict([1, 2, 3, 4].map(passed)).reason, /^Steps 1, 2, 3 and 4 passed\./);
  // While the fault is there, the run is amber whether or not the block held.
  assert.deepEqual(verdict([passed(1), { sequence: 2, status: 'failed' }, blockSkip(3), passed(4)], 'failed'), { status: 'completed', reason: null });
});

test('which skipped steps the test itself left out, and which were not checked', () => {
  const row = (facts) => judgedRow({ sequence: 3, status: 'skipped', ...facts }).notShown;
  // A step of a block whose condition did not hold; an optional step whose element was not shown.
  assert.equal(row({ kind: 'block' }), true);
  assert.equal(row({ saidNotShown: true }), true);
  assert.equal(row({ optional: true, message: 'Not shown, so this step was left out' }), true);
  // Not checked: after a guard that failed, a check this browser cannot make, an optional step skipped for another reason, any other skip.
  assert.equal(row({ kind: 'guard' }), false);
  assert.equal(row({ kind: '' }), false);
  assert.equal(row({ optional: true, message: 'This browser cannot make this check' }), false);
  assert.equal(row({}), false);
  // Only a skipped step is left out by its block: a condition that ran is a step that ran.
  assert.equal(judgedRow({ sequence: 3, status: 'passed', kind: 'block' }).notShown, false);
  assert.deepEqual(judgedRow({ sequence: 2, status: 'failed', blocked: true, ended: false }), { sequence: 2, status: 'failed', blocked: true, ended: false, notShown: false });
  assert.deepEqual(judgedRow(null), { sequence: undefined, status: undefined, blocked: false, ended: false, notShown: false });

  // A marked step after a guard that failed is still "not checked": nothing is known about the fault.
  const guarded = verdict([passed(1), passed(2), { sequence: 3, status: 'skipped', visualComparison: { kind: 'guard', skipped: true, step: 2 } }, passed(4)]);
  assert.match(guarded.reason, NOT_CHECKED);
  assert.match(guarded.reason, /^Step 3 was not checked/);
  // The only marked step was in the block that did not hold: nothing was learned about the fault.
  const one = marksOfRun(marksToKeep([{ sequence: 3, known_fault: { why } }]), [passed(1), passed(2), blockSkip(3), passed(4)].map(r => judgedRow(factsOfResult(r))));
  assert.match(judgeExpected(one).reason, /^Step 3 was not checked in this run/);
});

test('an engine\'s result is read as the stored row is', () => {
  assert.deepEqual(factsOfResult(blockSkip(3)), { sequence: 3, status: 'skipped', blocked: false, ended: false, saidNotShown: false, kind: 'block', optional: false, message: 'Not run this time: the condition of its block did not hold' });
  assert.deepEqual(judgedRow(factsOfResult({ sequence: 2, status: 'failed', visualComparison: { blocked: { vendor: 'x', skipped: true } } })), { sequence: 2, status: 'failed', blocked: true, ended: false, notShown: false });
  assert.equal(judgedRow(factsOfResult({ sequence: 2, status: 'failed', visualComparison: { sessionEnded: { skipped: true } } })).ended, true);
  assert.equal(judgedRow(factsOfResult({ sequence: 2, status: 'skipped', visualComparison: { notShown: { skipped: true, waitedMs: 3000 } } })).notShown, true);
  assert.equal(judgedRow(factsOfResult({ sequence: 2, status: 'skipped', errorMessage: 'Not shown after 3 s' }, { only_if_shown: true })).notShown, true);
  assert.equal(judgedRow(factsOfResult({ sequence: 2, status: 'skipped', errorMessage: 'Not shown after 3 s' }, { only_if_shown: false })).notShown, false);
  // Details that are no object say nothing.
  for (const visualComparison of [null, undefined, [], 'block', 7]) assert.equal(judgedRow(factsOfResult({ sequence: 1, status: 'skipped', visualComparison })).notShown, false);
});

test('one judge: expectedFailure.js gives what knownFaultJudge.js has, and reads a run\'s copy for it', () => {
  for (const name of ['ALARM', 'NOT_CHECKED', 'CUT', 'stepNumbers', 'alarmReason', 'notCheckedReason', 'cutReason', 'judgedRow', 'factsOfResult', 'judgeExpected']) assert.equal(whole[name], judgeFile[name], name);
  const rows = [passed(1), { sequence: 2, status: 'failed' }, passed(3), passed(4)].map(r => judgedRow(factsOfResult(r)));
  assert.deepEqual(marksOfRun(JSON.stringify(copy), rows), marksFrom(copy, rows));
  assert.deepEqual(marksToKeep(steps), groupMarks(steps, whole.markOf));
  assert.equal(marksFrom([], rows), null); assert.equal(marksFrom(null, rows), null);
});

test('a step that is turned off was left out by the test itself: no step that was "not checked"', async () => {
  const { judgedRow, factsOfResult, marksFrom } = await import('./knownFaultJudge.js');
  const row = judgedRow(factsOfResult({ sequence: 3, status: 'skipped', errorMessage: 'Step 3 is turned off: left out', visualComparison: { kind: 'off', skipped: true } }));
  assert.equal(row.notShown, true);
  const m = marksFrom([{ at: [3], why: 'BUG-1 the total is wrong' }], [{ sequence: 1, status: 'passed' }, row]);
  assert.deepEqual([m.unchecked, m.held, m.failedMarked], [[], [], []]);
});
