import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markOf, ownMark, ownMarkProblem, marksToKeep, keptMarks, marksOfRun, faultNote, judgeExpected, alarmReason, cutReason, notCheckedReason, stepNumbers, ALARM, CUT, NOT_CHECKED } from './expectedFailure.js';
import { finalVerdict } from '../services/runService.js';

const why = 'Sorting does nothing for problem_user (BUG-123)';
// A test of five steps whose step 3 carries the known fault (as the run keeps it when it is sent out).
const steps = [1, 2, 3, 4, 5].map(sequence => ({ sequence, known_fault: sequence === 3 ? { why } : null }));
const copy = marksToKeep(steps);
const results = (over = {}) => [1, 2, 3, 4, 5].map(sequence => ({ sequence, status: 'passed', blocked: false, ended: false, notShown: false, ...(over[sequence] || {}) }));
const judge = (rows, { status = 'completed', kept = copy, broke = false } = {}) => finalVerdict(status, { expected: rows.length, reported: rows.length, marks: marksOfRun(kept, rows), broke });

test('the mark a step carries: words a person reads, on one line, and nothing else', () => {
  assert.deepEqual(markOf({ why: `  Sorting  does\nnothing for problem_user (BUG-123) `, mayPass: true, fromCode: true, extra: 1 }), { why, mayPass: true, fromCode: true });
  assert.deepEqual(markOf(JSON.stringify({ why, mayPass: 'yes' })), { why });
  for (const bad of [null, true, why, { why: 'short' }, { why: 'x'.repeat(201) }, { mayPass: true }, [why], { why: 'fails with ghp_abcdefghijklmnopqrstuvwxyz0123456789' }]) assert.equal(markOf(bad), null, JSON.stringify(bad));
  // A person's own: their words only (the import's marks are the import's to set).
  assert.deepEqual(ownMark({ why, mayPass: true, fromCode: true }), { why });
  assert.equal(ownMarkProblem({ why }), null);
  assert.match(ownMarkProblem({ why: 'BUG-1' }), /at least 8 characters/);
  assert.match(ownMarkProblem({ why: 'x'.repeat(201) }), /at most 200 characters/);
  assert.match(ownMarkProblem({ why: 'Bearer abcdefghijklmnopqrstuvwxyz' }), /looks like a key or a token/);
  assert.match(ownMarkProblem(null), /at least/);
});

test('the copy a run keeps: the marked steps by their number in the run, grouped by fault', () => {
  assert.deepEqual(copy, [{ at: [3], why }]);
  const two = marksToKeep([{ sequence: 1, known_fault: { why, fromCode: true } }, { sequence: 2, known_fault: null }, { sequence: 4, known_fault: { why, fromCode: true } }, { sequence: 5, known_fault: { why: 'Another fault, said in words' } }]);
  assert.deepEqual(two, [{ at: [1, 4], why, fromCode: true }, { at: [5], why: 'Another fault, said in words' }]);
  assert.equal(marksToKeep([{ sequence: 1, known_fault: null }, { sequence: 2 }]), null, 'a test without one keeps nothing');
  assert.equal(marksToKeep([]), null);
  // As stored, read back: only what a mark is.
  assert.deepEqual(keptMarks(JSON.stringify([{ at: [3, 'x', -1], why, more: '<b>' }, { at: [], why }, { at: [2], why: 'no' }])), [{ at: [3], why }]);
  assert.deepEqual([keptMarks(null), keptMarks('nonsense'), keptMarks({})], [[], [], []]);
});

test('the run with a known fault: the first line that fits decides', () => {
  // 3. The fault is there: the marked step failed, every other step held. Amber (completed), also when the
  //    engine said failed (it fails a run whose step failed).
  for (const status of ['completed', 'failed']) assert.deepEqual(judge(results({ 3: { status: 'failed' } }), { status }), { status: 'completed', reason: null }, status);
  // 6. The day it is fixed: the marked step passed. Red, with what to do.
  const alarm = judge(results());
  assert.deepEqual(alarm, { status: 'failed', reason: 'Step 3 passed. If “Sorting does nothing for problem_user (BUG-123)” is fixed, remove the known issue from step 3 (its menu).' });
  assert.match(alarm.reason, ALARM);
  // 2. Another step failed: red, as any run, also when the marked step failed too.
  assert.deepEqual(judge(results({ 1: { status: 'failed' }, 3: { status: 'failed' } }), { status: 'failed' }), { status: 'failed', reason: null });
  assert.deepEqual(judge(results({ 5: { status: 'failed' }, 3: { status: 'failed' } })), { status: 'failed', reason: null });
  // 1. It did not get through: nothing is known about the fault. Never amber, never "passed".
  for (const [cut, words] of [[{ blocked: true }, 'the site’s bot protection refused it'], [{ ended: true }, 'the browser ended before the last step']]) {
    const v = judge(results({ 3: { status: 'failed', ...cut } }), { status: 'failed' });
    assert.deepEqual(v, { status: 'failed', reason: cutReason(words) }); assert.match(v.reason, CUT);
    assert.equal(judge(results({ 2: { status: 'warned', ...cut }, 3: { status: 'failed' } })).status, 'failed', 'also where it met another step');
  }
  // 5. The marked step was not checked (the run went on past a step that stopped it, a step left out): nothing is known.
  const unchecked = judge(results({ 3: { status: 'skipped' } }));
  assert.deepEqual(unchecked, { status: 'failed', reason: 'Step 3 was not checked in this run, so nothing is known about the known issue “Sorting does nothing for problem_user (BUG-123)”.' });
  assert.match(unchecked.reason, NOT_CHECKED);
  // An optional marked step that was not shown, alone: as good as not checked.
  assert.match(judge(results({ 3: { status: 'skipped', notShown: true } })).reason, NOT_CHECKED);
  // 4. A pass is fine too (xfail without strict): as the engine says.
  const mayPass = marksToKeep([{ sequence: 3, known_fault: { why, mayPass: true, fromCode: true } }]);
  assert.deepEqual(judge(results(), { kept: mayPass }), { status: 'completed', reason: null });
  assert.deepEqual(judge(results({ 3: { status: 'failed' } }), { kept: mayPass, status: 'failed' }), { status: 'completed', reason: null });
});

test('the old mistake: a warning is no failure, and the fault is the marked step\'s own', () => {
  // A known-fault test whose only non-pass is a first picture (a warning, on any step, the marked one too): red.
  for (const at of [1, 3]) {
    const v = judge(results({ [at]: { status: 'warned' } }));
    assert.equal(v.status, 'failed', `a first picture at step ${at}`);
    assert.match(v.reason, ALARM);
  }
  // A test whose step 1 breaks while the known fault is at step 3: red, whatever step 3 did.
  for (const third of ['failed', 'passed', 'skipped']) assert.deepEqual(judge(results({ 1: { status: 'failed' }, 3: { status: third } }), { status: 'failed' }), { status: 'failed', reason: null }, third);
});

test('what the engine failed for its own reason, and steps that went missing, stay failed', () => {
  // The run broke (the engine said why: a browser that would not start, a guard): not the fault's to judge.
  assert.deepEqual(judge(results({ 3: { status: 'failed' } }), { status: 'failed', broke: true }), { status: 'failed', reason: null });
  // Fewer results than steps: as before.
  const four = results({ 3: { status: 'failed' } }).slice(0, 4);
  assert.deepEqual(finalVerdict('completed', { expected: 5, reported: 4, marks: marksOfRun(copy, four) }), { status: 'failed', reason: 'Only 4 of 5 steps reported a result' });
  assert.deepEqual(finalVerdict('failed', { expected: 5, reported: 4, marks: marksOfRun(copy, four) }), { status: 'failed', reason: null });
});

test('the words of the red runs: one step or several, and the import\'s own way out', () => {
  assert.deepEqual([stepNumbers([3]), stepNumbers([4, 3]), stepNumbers([1, 2, 3]), stepNumbers([1, 2, 3, 4, 5, 6, 7])], ['3', '3 and 4', '1, 2 and 3', '1, 2, 3, 4 and 3 more']);
  assert.equal(alarmReason({ at: [2, 3], why, fromCode: true }), 'Steps 2 and 3 passed. If “Sorting does nothing for problem_user (BUG-123)” is fixed, remove the known issue from them (the menu of any of them), or take the mark out of the code and bring the test over again.');
  assert.match(alarmReason({ at: [2, 3], why }), ALARM);
  assert.match(notCheckedReason({ at: [2, 3], why }), /^Steps 2 and 3 were not checked/);
  // A test from code: every step but its guards carries it, so all of them held.
  const imported = marksToKeep([1, 2, 4].map(sequence => ({ sequence, known_fault: { why, fromCode: true } })));
  assert.match(judge(results()).reason, /\(its menu\)\.$/);
  assert.equal(judge(results({ 3: { status: 'passed' } }), { kept: imported }).reason, alarmReason({ at: [1, 2, 4], why, fromCode: true }));
  assert.deepEqual(judge(results({ 4: { status: 'failed' } }), { kept: imported }), { status: 'completed', reason: null });
  assert.deepEqual(judge(results({ 3: { status: 'failed' } }), { kept: imported }), { status: 'failed', reason: null }, 'the guard is not marked: it fails the run');
});

test('a run that kept no mark is judged exactly as before', () => {
  assert.equal(marksOfRun(null, results({ 2: { status: 'warned' }, 3: { status: 'failed', blocked: true } })), null);
  assert.equal(marksOfRun([], []), null);
  for (const [status, counts] of [['completed', { expected: 5, reported: 5 }], ['completed', { expected: null, reported: 0 }], ['failed', { expected: 5, reported: 5 }], ['failed', { expected: 5, reported: 1 }], ['running', { expected: 5, reported: 0 }], ['completed', { expected: 5, reported: 3 }]]) {
    assert.deepEqual(finalVerdict(status, { ...counts, marks: null }), finalVerdict(status, counts));
  }
  assert.deepEqual(finalVerdict('failed', { expected: 5, reported: 5 }), { status: 'failed', reason: null });
  assert.deepEqual(judgeExpected(null), { status: 'completed', reason: null });
  assert.deepEqual(judgeExpected(null, 'failed'), { status: 'failed', reason: null });
});

test('what a passed run says of its known fault: the failed steps that carry one, and whether a pass is fine too', () => {
  const why = 'Sorting does nothing for the problem user';
  // A person's mark, or a strict one from code: the run turns red on the day the step passes.
  assert.deepEqual(faultNote(JSON.stringify([{ at: [2], why }]), [2]), { at: [2], why });
  // pytest's plain xfail: a pass is fine too, and the note says so.
  assert.deepEqual(faultNote(JSON.stringify([{ at: [1, 2], why, mayPass: true, fromCode: true }]), [2]), { at: [2], why, mayPass: true });
  // Two faults failed, one of them strict: the run does turn red, so nothing is said.
  assert.deepEqual(faultNote(JSON.stringify([{ at: [2], why, mayPass: true }, { at: [3], why: 'The total is rounded wrong' }]), [2, 3]), { at: [2, 3], why });
  // No failed step carries a mark, or the run kept none: no note.
  assert.equal(faultNote(JSON.stringify([{ at: [2], why }]), [4]), null);
  assert.equal(faultNote(null, [2]), null);
});
