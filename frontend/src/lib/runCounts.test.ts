import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isCheckStep, countSteps, countRun, stepsLine, checksLine, countsLine, countsOfRun, COUNT_RULE } from './runCounts.js';
import { startedByWords, startedByFilter } from './startedBy.js';
import { waitWords } from './waitWords.js';
import { DELETE_RUN_CONFIRM, NOTHING_RAN, testsPassedLine } from './runWords.ts';

// The usability review of 2026-12-06, C4: steps and checks are counted apart, by one rule, everywhere.
test('a check is a step that looks and decides; a check with several rules is one check', () => {
  for (const t of ['assert-element-has', 'assert-url-contains', 'assert-text-visible', 'assert-page', 'visual-check', 'spacing-check', 'download']) assert.equal(isCheckStep({ action_type: t }), true, t);
  for (const t of ['click', 'fill', 'navigate', 'wait', 'select', 'remember']) assert.equal(isCheckStep({ action_type: t }), false, t);
  assert.equal(isCheckStep({ action_type: 'api-call', value: '{"url":"/x"}' }), false);
  assert.equal(isCheckStep({ action_type: 'api-call', value: '{"url":"/x","checks":[{"field":"status","op":"equals","value":200}]}' }), true);
  assert.equal(isCheckStep(null), false);
  const two = { action_type: 'assert-element-has', value: '{"target":"badge","rules":[{"kind":"text"},{"kind":"visible"}]}', status: 'passed' };
  assert.equal(countRun([two]).checks, 1);
  assert.match(COUNT_RULE, /several rules counts as one check/);
});

test('a test and a run are summed up as steps, actions and checks', () => {
  const run = [
    { action_type: 'navigate', status: 'passed' }, { action_type: 'fill', status: 'passed' }, { action_type: 'click', status: 'passed' },
    { action_type: 'assert-element-has', status: 'passed' }, { action_type: 'click', status: 'passed' }, { action_type: 'assert-url-contains', status: 'failed' },
    { action_type: 'click', status: 'failed' }, { action_type: 'assert-text-visible', status: 'skipped' },
  ];
  assert.deepEqual(countSteps(run), { steps: 8, actions: 5, checks: 3 });
  assert.equal(stepsLine(countSteps(run)), '8 steps (5 actions, 3 checks)');
  assert.equal(countsLine(countRun(run)), '8 steps (5 actions, 3 checks) · checks: 1 passed, 1 failed, 1 not run');
  assert.equal(countsLine(countRun(run.slice(0, 4))), '4 steps (3 actions, 1 check) · checks: 1 passed');
  assert.equal(countsLine(countRun(run.slice(0, 1))), '1 step (1 action, 0 checks) · no checks');
  assert.equal(checksLine({ checks: 2, checksPassed: 0, checksFailed: 0 }), 'checks: 2 not run yet');
  // What a list of runs carries from the server; an answer without the counts says nothing.
  assert.deepEqual(countsOfRun({ check_count: 4, check_passed_count: 3, check_failed_count: 1 }), { checks: 4, checksPassed: 3, checksFailed: 1, checksWarned: 0 });
  // A check that only warns is said as that, never as "not run yet".
  assert.equal(checksLine(countsOfRun({ check_count: 1, check_passed_count: 0, check_failed_count: 0, check_warned_count: 1 })!), 'checks: 1 passed with a warning');
  assert.equal(countsOfRun({ result_count: 8 }), null);
});

test('the server counts by the same rule (backend lib/runCounts.js)', () => {
  const theirs = fs.readFileSync(new URL('../../../backend/src/lib/runCounts.js', import.meta.url), 'utf8');
  const mine = fs.readFileSync(new URL('./runCounts.js', import.meta.url), 'utf8');
  for (const line of ["const ALWAYS = new Set(['visual-check', 'spacing-check', 'download']);", "const WITH_RULES = new Set(['api-call', 'db-query', 'email']);"]) { assert.ok(theirs.includes(line), line); assert.ok(mine.includes(line), line); }
});

// C9 and B20: who or what started a run, in words that answer "who / how".
test('"Started by" names the person, or says Schedule, CI or Batch', () => {
  assert.equal(startedByWords('dashboard', 'Ana Rao'), 'Ana Rao, from the dashboard');
  assert.equal(startedByWords('dashboard'), 'A person, from the dashboard');
  assert.equal(startedByWords('extension', 'Ana Rao'), 'Ana Rao, from the recorder');
  assert.equal(startedByWords('schedule', 'Ana Rao'), 'Schedule');
  assert.equal(startedByWords('ci'), 'CI');
  assert.equal(startedByWords('batch'), 'Batch');
  assert.equal(startedByWords('batch', 'Ana Rao'), 'Batch (started by Ana Rao)');
  assert.equal(startedByWords('mcp', 'Ana Rao'), 'AI assistant (for Ana Rao)');
  assert.equal(startedByWords(null), null);
  assert.equal(startedByFilter('dashboard'), 'A person, from the dashboard');
  assert.equal(startedByFilter('schedule'), 'A schedule');
  assert.equal(startedByFilter('ci'), 'CI (a pipeline)');
  assert.equal(startedByFilter('batch'), 'A batch');
});

// B20: a wait reads the same in both views.
test('a wait is said in seconds', () => {
  assert.equal(waitWords('2000'), '2 seconds');
  assert.equal(waitWords(1000), '1 second');
  assert.equal(waitWords('1500'), '1.5 seconds');
  assert.equal(waitWords('65000'), '1 minute 5 seconds');
  assert.equal(waitWords('120000'), '2 minutes');
  assert.equal(waitWords('{{DELAY}}'), '{{DELAY}}');
});

// B10 and B20: a batch's headline, and the confirm before a run is deleted.
test('a batch says how many tests passed; deleting a run says what goes and what stays', () => {
  assert.equal(testsPassedLine(2, 2), '2 of 2 tests passed');
  assert.equal(testsPassedLine(0, 1), '0 of 1 test passed');
  assert.equal(testsPassedLine(0, 0), 'No test ran');
  assert.equal(NOTHING_RAN, 'Nothing ran');
  assert.match(DELETE_RUN_CONFIRM.message, /The test itself and its other runs stay/);
  assert.equal(DELETE_RUN_CONFIRM.danger, true);
});

// The QA-terms review of 2026-12-07 (N2): one test read as 19 steps, 18 steps and "18 steps · 1 design
// check" on different screens. One test (backend lib/countsFixture.js) is fed to every counter: the
// dashboard's and the server's in code here, the server's in SQL in backend services/runCounts.e2e.js.
test('one test with a spacing check and a design check: every counter gives the same numbers', async () => {
  const { ONE_TEST, EXPECTED, EXPECTED_LINE } = await import('../../../backend/src/lib/countsFixture.js' as string);
  const server = await import('../../../backend/src/lib/runCounts.js' as string);
  const numbers = { steps: EXPECTED.steps, actions: EXPECTED.actions, checks: EXPECTED.checks };
  // a test: its page and the list of tests (the steps as they are stored, no status)
  const stored = ONE_TEST.map(({ status: _status, ...s }: { status: string }) => s);
  assert.deepEqual(countSteps(stored), numbers);
  assert.equal(stepsLine(countSteps(stored)), '19 steps (12 actions, 7 checks)');
  // a run: its page, the report, the last-run line of the test's page
  const mine = countRun(ONE_TEST), theirs = server.countRun(ONE_TEST);
  assert.deepEqual(mine, theirs);
  assert.deepEqual({ steps: mine.steps, actions: mine.actions, checks: mine.checks, checksPassed: mine.checksPassed, checksFailed: mine.checksFailed }, { ...numbers, checksPassed: EXPECTED.checksPassed, checksFailed: EXPECTED.checksFailed });
  assert.equal(countsLine(mine), EXPECTED_LINE);
  assert.equal(server.countsLine(theirs), EXPECTED_LINE);
  // the report's ring and "Steps" tile count every step: passed and failed add up to all of them
  const passed = ONE_TEST.filter((r: { status: string }) => r.status === 'passed' || r.status === 'warned').length, failed = ONE_TEST.filter((r: { status: string }) => r.status === 'failed').length;
  assert.deepEqual([passed, failed, passed + failed], [EXPECTED.stepsPassed, EXPECTED.stepsFailed, EXPECTED.steps]);
  // step by step, both sides call the same steps checks
  for (const s of ONE_TEST) assert.equal(isCheckStep(s), server.isCheckStep(s), s.action_type);
  // and no page counts design checks apart from the steps any more
  const page = (name: string) => fs.readFileSync(new URL(`../pages/${name}`, import.meta.url), 'utf8');
  assert.match(page('SessionDetail.tsx'), /stepsLine\(countSteps\(actions\)\)/);
  assert.match(page('Report.tsx'), /const steps = results;/);
});
