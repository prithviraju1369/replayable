// "replayable-runner run --file" and what Export writes about a test beside its steps: a known fault on a step,
// and the test's "Fail a step when the page…". Both were dropped when the file was read, so the same
// test came out red here and amber (a pass) on the platform, and the page going wrong was not watched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testsInFile, stepsToRun, jobOf } from './exportedTest.js';
import { summarizeRun } from './summary.js';
import { judgeFaults, markOf } from './knownFault.js';

const why = 'Sorting does nothing for problem user';
const kf = { why, fromCode: true };
// The file as Export writes it (backend services/exportImportService.js mapSessionToExport).
const exported = (over = {}) => ({ formatVersion: 1, standaloneSessions: [], projects: [{ name: 'Shop', sessions: [{ sourceId: 't1', title: 'Sorting', failWhen: { scriptError: true }, actions: [
  { sequence: 1, actionType: 'navigate', url: 'https://shop.example.com/', knownFault: kf },
  { sequence: 2, actionType: 'assert-text-visible', value: 'Z to A', knownFault: kf },
], ...over }] }] });
const r = (sequence, status, extra = {}) => ({ sequence, status, ...extra });

test('the file keeps the known fault of each step and the test\'s "Fail a step when the page…", and the engine is given the setting', async () => {
  const tests = testsInFile(exported());
  assert.deepEqual(tests[0].failWhen, { scriptError: true });
  const actions = await stepsToRun(tests[0], tests);
  assert.deepEqual(actions.map(a => a.known_fault), [kf, kf]);
  const job = jobOf({ actions, failWhen: tests[0].failWhen }, { PASSWORD: 'x' }, 'local-1');
  assert.deepEqual(job.failWhen, { scriptError: true });
  assert.deepEqual([job.runId, job.actions, job.variables], ['local-1', actions, { PASSWORD: 'x' }]);
  // The names the database uses, and one test's steps with its setting beside them, are read too.
  const [own] = testsInFile({ title: 'T', fail_when: { errorPage: true }, actions: [{ sequence: 1, action_type: 'click', locator_value_1: '#a', known_fault: { why } }] });
  assert.deepEqual([own.failWhen, own.actions[0].known_fault], [{ errorPage: true }, { why }]);
});

test('a file that says none of it runs exactly as before: no setting in the job, no fault on a step', async () => {
  const tests = testsInFile(exported({ failWhen: undefined, actions: [{ sequence: 1, actionType: 'navigate', url: 'https://shop.example.com/' }] }));
  assert.equal(tests[0].failWhen, null);
  const actions = await stepsToRun(tests[0], tests);
  assert.equal(actions[0].known_fault, null);
  assert.equal('failWhen' in jobOf({ actions, failWhen: tests[0].failWhen }), false);
  for (const failWhen of ['yes', 7, [true], true]) assert.equal(testsInFile({ title: 'T', failWhen, actions: [{ actionType: 'click', locatorValues: ['#a'] }] })[0].failWhen, null);
  assert.deepEqual(summarizeRun([r(1, 'passed')], 1, { actions }), summarizeRun([r(1, 'passed')], 1));
  assert.deepEqual(summarizeRun([r(1, 'failed')], 1, { actions }), summarizeRun([r(1, 'failed')], 1));
});

test('typed over what the field holds travels with a typed fill', () => {
  const [t] = testsInFile([{ actionType: 'fill', locatorValues: ['#name'], value: 'Janet', typed: true, typedOver: true }, { actionType: 'fill', locatorValues: ['#q'], value: 'shoes', typed: true }]);
  assert.deepEqual(t.actions.map(a => [a.typed, a.typed_over]), [[true, true], [true, false]]);
});

test('judged as the platform judges it: the run passes while only the marked step fails, and fails on the day it passes', async () => {
  const tests = testsInFile(exported());
  const actions = await stepsToRun(tests[0], tests);
  const amber = summarizeRun([r(1, 'passed'), r(2, 'failed', { errorMessage: 'The text “Z to A” is not on the page' })], 2, { actions });
  assert.equal(amber.exitCode, 0);
  assert.deepEqual(amber.lines, ['Results: 1 passed, 1 failed out of 2 steps', `Failed as expected: a known issue. Step 2 failed, and no other step did, so this run passes. The known issue: “${why}”.`]);
  // Without the steps the summary knows of no fault (as before): red.
  assert.equal(summarizeRun([r(1, 'passed'), r(2, 'failed')], 2).exitCode, 1);

  const fixed = summarizeRun([r(1, 'passed'), r(2, 'passed')], 2, { actions });
  assert.equal(fixed.exitCode, 1);
  assert.equal(fixed.lines[1], `Passed, but a known issue was expected. Steps 1 and 2 passed. If “${why}” is fixed, remove the known issue from them (the menu of any of them), or take the mark out of the code and bring the test over again.`);

  // A step without the mark that fails is a failure as any, also beside the fault.
  const own = [{ sequence: 1, action_type: 'navigate' }, { sequence: 2, action_type: 'click', known_fault: { why } }, { sequence: 3, action_type: 'click' }];
  const other = summarizeRun([r(1, 'passed'), r(2, 'failed'), r(3, 'failed')], 3, { actions: own });
  assert.deepEqual([other.exitCode, other.lines.length], [1, 1]);
  assert.equal(summarizeRun([r(1, 'passed'), r(2, 'failed'), r(3, 'passed')], 3, { actions: own }).exitCode, 0);
  // A warning is no failure: the fault did not show, so the run is red.
  assert.equal(summarizeRun([r(1, 'passed'), r(2, 'warned', { errorMessage: 'A first picture' }), r(3, 'passed')], 3, { actions: own }).exitCode, 1);
  // Steps that did not report are failed before any of this.
  const cut = summarizeRun([r(1, 'passed'), r(2, 'failed')], 3, { actions: own });
  assert.equal(cut.exitCode, 1); assert.match(cut.lines.at(-1), /only 2 of 3 steps reported/);
});

test('what the judge is told of each result: a block that did not hold, bot protection, a pass that is fine too', () => {
  const marked = [1, 2, 3].map(sequence => ({ sequence, action_type: 'click', known_fault: kf }));
  const block = r(2, 'skipped', { errorMessage: 'Not run this time: the condition of its block did not hold', visualComparison: { kind: 'block', skipped: true } });
  assert.match(judgeFaults(marked, [r(1, 'passed'), block, r(3, 'passed')]).line, /^Passed, but a known issue was expected\. Steps 1 and 3 passed\./);
  const guard = r(2, 'skipped', { visualComparison: { kind: 'guard', skipped: true, step: 1 } });
  assert.deepEqual(judgeFaults(marked, [r(1, 'passed'), guard, r(3, 'passed')]), { exitCode: 1, line: `Step 2 was not checked in this run, so nothing is known about the known issue “${why}”.` });
  const refused = judgeFaults(marked, [r(1, 'failed', { visualComparison: { blocked: { vendor: 'x' } } }), r(2, 'failed', { visualComparison: { blocked: { vendor: 'x', skipped: true } } }), r(3, 'failed', { visualComparison: { blocked: { vendor: 'x', skipped: true } } })]);
  assert.deepEqual(refused, { exitCode: 1, line: 'The run did not get through (the site’s bot protection refused it), so nothing is known about the known issue.' });
  // pytest's plain xfail: failing is the known fault, passing is plain green.
  const may = marked.map(a => ({ ...a, known_fault: { ...kf, mayPass: true } }));
  assert.equal(judgeFaults(may, [1, 2, 3].map(n => r(n, 'passed'))), null);
  assert.equal(judgeFaults(may, [r(1, 'passed'), r(2, 'failed'), r(3, 'passed')]).exitCode, 0);
  // No step has one: the usual rule.
  assert.equal(judgeFaults([{ sequence: 1 }], [r(1, 'failed')]), null);
  assert.equal(judgeFaults(null, [r(1, 'failed')]), null);
});

test('the mark as a file holds it', () => {
  assert.deepEqual(markOf({ why: '  Sorting \n does nothing ', mayPass: true, fromCode: true, more: 1 }), { why: 'Sorting does nothing', mayPass: true, fromCode: true });
  assert.deepEqual(markOf(JSON.stringify({ why })), { why });
  for (const v of [null, undefined, '', 'x', 7, [], {}, { why: 7 }, { why: '   ' }]) assert.equal(markOf(v), null, JSON.stringify(v));
});
