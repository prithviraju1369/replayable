import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isCheckStep, checkStepSql, countRun, countsLine } from './runCounts.js';

test('a check is a step that looks and decides; a step with several rules is one check', () => {
  for (const t of ['assert-element-has', 'assert-url-contains', 'assert-text-visible', 'assert-page', 'visual-check', 'spacing-check', 'download']) assert.equal(isCheckStep({ action_type: t }), true, t);
  for (const t of ['click', 'fill', 'navigate', 'wait', 'wait-for-url', 'remember', 'select']) assert.equal(isCheckStep({ action_type: t }), false, t);
  // A step that asks a server is a check only when it holds rules about the answer.
  assert.equal(isCheckStep({ action_type: 'api-call', value: '{"url":"/x"}' }), false);
  assert.equal(isCheckStep({ action_type: 'api-call', value: '{"url":"/x","checks":[]}' }), false);
  assert.equal(isCheckStep({ action_type: 'api-call', value: '{"url":"/x","checks":[{"field":"status","op":"equals","value":200}]}' }), true);
  assert.equal(isCheckStep({ action_type: 'db-query', value: 'not json' }), false);
  // Two rules in one step: one check.
  const two = { action_type: 'assert-element-has', value: '{"target":"badge","rules":[{"kind":"text","op":"equals","value":"2"},{"kind":"visible"}]}', status: 'passed' };
  assert.equal(countRun([two]).checks, 1);
});

test('a run is summed up as steps, actions and checks, and how the checks did', () => {
  const run = [
    { action_type: 'navigate', status: 'passed' }, { action_type: 'fill', status: 'passed' }, { action_type: 'click', status: 'passed' },
    { action_type: 'assert-element-has', status: 'passed' }, { action_type: 'click', status: 'passed' }, { action_type: 'assert-url-contains', status: 'failed' },
    { action_type: 'click', status: 'failed' }, { action_type: 'assert-text-visible', status: 'skipped' },
  ];
  assert.deepEqual(countRun(run), { steps: 8, actions: 5, checks: 3, checksPassed: 1, checksFailed: 1, checksWarned: 0, checksNotRun: 1, turnedOff: 0, checksTurnedOff: 0 });
  assert.equal(countsLine(countRun(run)), '8 steps (5 actions, 3 checks) · checks: 1 passed, 1 failed, 1 not run');
  assert.equal(countsLine(countRun(run.slice(0, 4))), '4 steps (3 actions, 1 check) · checks: 1 passed');
  assert.equal(countsLine(countRun(run.slice(0, 1))), '1 step (1 action, 0 checks) · no checks');
  assert.equal(countsLine(countRun([])), '0 steps (0 actions, 0 checks) · no checks');
});

test('the rule in SQL names the same kinds', () => {
  const sql = checkStepSql('t', 'v');
  for (const word of ["t LIKE 'assert-%'", "'visual-check'", "'spacing-check'", "'download'", "'api-call'", "'db-query'", "'email'", '"checks"']) assert.ok(sql.includes(word), word);
});

test('a step that is turned off: counted apart, never as a passed check or a check that was not run', async () => {
  const { countRun, countsLine, isTurnedOff } = await import('./runCounts.js');
  const off = { kind: 'off', skipped: true };
  const results = [
    { action_type: 'navigate', status: 'passed' },
    { action_type: 'assert-text-visible', value: 'Total', status: 'passed' },
    { action_type: 'assert-text-visible', value: 'Rucksack', status: 'skipped', visual_comparison: off },
    { action_type: 'click', status: 'skipped', visual_comparison: off },
    { action_type: 'assert-network-request', value: '{}', status: 'skipped', visual_comparison: { notChecked: { reason: 'no-cdp' } } },
  ];
  assert.equal(isTurnedOff(results[2]), true); assert.equal(isTurnedOff(results[4]), false);
  const c = countRun(results);
  assert.deepEqual([c.steps, c.checks, c.checksPassed, c.checksNotRun, c.turnedOff], [5, 3, 1, 1, 2]);
  assert.equal(countsLine(c), '5 steps (2 actions, 3 checks) · checks: 1 passed, 1 not run · 2 steps turned off (left out)');
  assert.equal(countsLine(countRun([results[0], results[2]])), '2 steps (1 action, 1 check) · checks: none run · 1 step turned off (left out)');
  assert.equal(countsLine(countRun(results.slice(0, 2))), '2 steps (1 action, 1 check) · checks: 1 passed', 'a run without one reads as before');
});
