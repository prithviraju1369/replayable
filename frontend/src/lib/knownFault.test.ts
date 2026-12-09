import { test } from 'node:test';
import assert from 'node:assert/strict';
import { knownFaultVerdict, faultOf, faultWordsProblem, removeLabel, detailsLine, firstRealFailure, warnOnlyLabel, WARN_ONLY_LABEL, bugStepOf, knownFaultWhy, KNOWN_FAULT_WHY, KNOWN_FAULT_MAY_PASS_WHY, issueWords, fixedIssue } from './knownFault.js';

const why = 'Sorting does nothing for problem_user';
const known_fault = { why };
const said = (r: any) => (r.status === 'failed' ? '“inventory item name” should be sorted Z to A.' : 'As expected');
const verdict = (status: string, results: any[], failureReason: string | null = null, knownFault: any = null) => knownFaultVerdict({ status, results, failureReason, knownFault, said });

test('the run page: amber while the fault is there, red on the day it passes', () => {
  assert.deepEqual(verdict('completed', [{ sequence: 1, status: 'passed' }, { sequence: 3, status: 'failed', known_fault }], null, { at: [3], why }), {
    tone: 'warning', title: 'Passed with a known issue', step: 3,
    reason: 'Step 3 did not hold: “inventory item name” should be sorted Z to A. The known issue: “Sorting does nothing for problem_user”. The run passes while this step fails.',
  });
  const alarm = 'Step 3 passed. If “Sorting does nothing for problem_user” is fixed, remove the known issue from step 3 (its menu).';
  // Opens on the step that passed, which leads to the menu that removes the fault.
  assert.deepEqual(verdict('failed', [{ sequence: 1, status: 'passed' }, { sequence: 3, status: 'passed', known_fault }], alarm), { tone: 'danger', title: 'Failed: a known issue no longer happens (step 3 passed)', reason: issueWords(alarm), step: 3 });
  // What the server wrote with the earlier word is shown with the word of today; the rest of the sentence stays.
  assert.equal(issueWords(alarm), 'Step 3 passed. If “Sorting does nothing for problem_user” is fixed, remove the known issue from step 3 (its menu).');
  assert.equal(issueWords('Known faults: 2'), 'Known issues: 2'); assert.equal(issueWords(null), null);
  const unchecked = 'Step 3 was not checked in this run, so nothing is known about the known issue “Sorting does nothing for problem_user”.';
  assert.equal(verdict('failed', [{ sequence: 3, status: 'skipped', known_fault }], unchecked)?.title, 'Nothing is known about the known issue');
});

test('the usual headline wherever it says it: no known fault, another step that failed, a run that did not get through', () => {
  // A run with a failed step and no known fault on the run: the usual "Failed at step …".
  assert.equal(verdict('completed', [{ sequence: 1, status: 'failed' }]), null, 'a late result');
  assert.equal(verdict('failed', [{ sequence: 1, status: 'failed' }, { sequence: 3, status: 'failed', known_fault }]), null);
  assert.equal(verdict('failed', [{ sequence: 1, status: 'failed', known_fault }], 'The run did not get through (the browser ended before the last step), so nothing is known about the known issue.'), null);
  assert.equal(verdict('completed', [{ sequence: 1, status: 'warned' }]), null, 'a person\'s own "Only warn if this fails"');
  for (const status of ['queued', 'running']) assert.equal(verdict(status, [{ sequence: 1, status: 'failed', known_fault }]), null);
  // Said at the step that failed the run: the first without a known fault.
  assert.equal(firstRealFailure([{ sequence: 2, status: 'failed', known_fault }, { sequence: 4, status: 'failed' }])?.sequence, 4);
  assert.equal(firstRealFailure([{ sequence: 2, status: 'failed', known_fault }])?.sequence, 2);
  assert.equal(firstRealFailure([{ sequence: 2, status: 'passed' }]), undefined);
});

test('the test page: the words of the field, the tag and the menu', () => {
  assert.deepEqual(faultOf({ known_fault: { why: `  ${why} `, fromCode: true, mayPass: false } as any }), { why, fromCode: true });
  assert.equal(faultOf({ known_fault: null }), null);
  assert.equal(faultOf({ known_fault: { why: '  ' } }), null);
  assert.equal(detailsLine({ why }), 'Known issue: “Sorting does nothing for problem_user”');
  assert.equal(faultWordsProblem('BUG-1'), 'Say what the known issue is, in at least 8 characters.');
  assert.equal(faultWordsProblem(why), null);
  assert.match(faultWordsProblem('x'.repeat(201))!, /at most 200/);
  // A test from code has the fault on each of its steps: one line takes it off them all.
  const steps = [{ known_fault }, { known_fault: null }, { known_fault }, { known_fault: { why: 'Another fault, said in words' } }];
  assert.deepEqual(removeLabel(steps, { why }), { label: 'This is fixed: remove the known issue (from all 2 steps)', all: true });
  assert.deepEqual(removeLabel(steps, { why: 'Another fault, said in words' }), { label: 'This is fixed: remove the known issue', all: false });
});

test('the step menu: one way to let a run pass on a step, said as what it does', () => {
  assert.equal(warnOnlyLabel({}), 'If this step fails, carry on (the run still passes)');
  assert.equal(WARN_ONLY_LABEL, warnOnlyLabel({ known_fault: null }));
  // While a known fault is set, the warn-only line is not offered: the known fault is the one that says when it is fixed.
  assert.equal(warnOnlyLabel({ known_fault }), null);
  // A step that is warn-only already can always be made to fail the run again.
  // The words stay the same when it is on: a tick beside the line shows the state (review 2026-12-06, B8).
  assert.equal(warnOnlyLabel({ warn_only: true }), WARN_ONLY_LABEL);
  assert.equal(warnOnlyLabel({ warn_only: true, known_fault }), WARN_ONLY_LABEL);
});

test('"Report a bug" is not offered for a known fault: only for a step that failed without one', () => {
  const kf = { at: [6], why };
  // Passed on its known fault: nothing new to report.
  assert.equal(bugStepOf('completed', [{ sequence: 6, status: 'failed', known_fault }], kf), null);
  // Failed: the first step that failed without a known fault, never the known one.
  assert.equal(bugStepOf('failed', [{ sequence: 2, status: 'failed', known_fault }, { sequence: 4, status: 'failed' }], null)?.sequence, 4);
  assert.equal(bugStepOf('failed', [{ sequence: 1, status: 'failed' }], null)?.sequence, 1);
  // The known fault passed (the run is red to say so): no step failed, nothing to report.
  assert.equal(bugStepOf('failed', [{ sequence: 6, status: 'passed', known_fault }], null), null);
});

test('an amber run says it turns red on the day its steps pass, except where a pass is fine too', () => {
  assert.equal(knownFaultWhy({ known_fault: { at: [2], why: 'Sorting does nothing' } }), KNOWN_FAULT_WHY);
  assert.match(KNOWN_FAULT_WHY, /turns red on the day they pass/);
  // pytest's plain xfail: the run's note says a pass is fine too.
  const fine = knownFaultWhy({ known_fault: { at: [2], why: 'Sorting does nothing', mayPass: true } });
  assert.equal(fine, KNOWN_FAULT_MAY_PASS_WHY);
  assert.doesNotMatch(fine, /turns red/);
  assert.match(fine, /stays green/);
  assert.equal(knownFaultWhy(null), KNOWN_FAULT_WHY);
});

// The QA-terms review of 2026-12-07 (N6): "Failed" beside "18/18 steps" on Home and the runs list read as a bug of ours.
test('a run that is red because its known issue no longer happens says why, with the step, and how to clear it', () => {
  const one = 'Step 11 passed. If “BUG-77 Rucksack is not sold yet” is fixed, remove the known issue from step 11 (its menu).';
  assert.deepEqual(fixedIssue({ status: 'failed', failure_reason: one }), {
    title: 'Failed: a known issue no longer happens (step 11 passed)', why: 'a known issue no longer happens (step 11 passed)', issue: 'BUG-77 Rucksack is not sold yet',
    clear: 'To clear it, remove the known issue from step 11: on the test’s page, open the step’s menu and choose “This is fixed: remove the known issue”.',
  });
  const two = 'Steps 3 and 4 passed. If “Sorting does nothing” is fixed, remove the known issue from them (the menu of any of them).';
  assert.equal(fixedIssue({ status: 'failed', failure_reason: two })?.title, 'Failed: a known issue no longer happens (steps 3 and 4 passed)');
  assert.match(fixedIssue({ status: 'failed', failure_reason: two })!.clear, /^To clear it, remove the known issue from those steps: /);
  assert.equal(fixedIssue({ status: 'failed', failure_reason: two })?.issue, 'Sorting does nothing');
  assert.equal(fixedIssue({ status: 'failed', failure_reason: 'Steps 3, 4, 5, 6 and 4 more passed. If “x is broken” is fixed, remove' })?.issue, null);
  assert.equal(fixedIssue({ status: 'failed', failure_reason: 'Steps 3, 4, 5, 6 and 4 more passed. If “x is broken” is fixed, remove' })?.why, 'a known issue no longer happens (steps 3, 4, 5, 6 and 4 more passed)');
  // Every other run keeps its usual words.
  for (const run of [{ status: 'failed', failure_reason: 'Step 3 was not checked in this run, so nothing is known about the known issue “x”.' }, { status: 'failed', failure_reason: null }, { status: 'failed', failure_reason: 'Step 3 failed' },
    { status: 'completed', failure_reason: one }, { status: 'running', failure_reason: one }, null, undefined]) assert.equal(fixedIssue(run), null);
});
