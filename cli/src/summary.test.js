import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeRun, leaseRun, runsToTake, checksNothing } from './summary.js';

const r = (sequence, status, extra = {}) => ({ sequence, status, ...extra });

test('summarizeRun: all steps passed and all reported → exit 0', () => {
  const s = summarizeRun([r(1, 'passed'), r(2, 'passed')], 2);
  assert.equal(s.exitCode, 0);
  assert.deepEqual(s.lines, ['Results: 2 passed, 0 failed out of 2 steps']);
});

test('summarizeRun: a failed step → exit 1', () => {
  const s = summarizeRun([r(1, 'passed'), r(2, 'failed', { errorMessage: 'not found' })], 2);
  assert.equal(s.exitCode, 1);
  assert.match(s.lines[0], /1 passed, 1 failed out of 2 steps/);
});

test('summarizeRun: a run with zero reported steps is never green', () => {
  const s = summarizeRun([], 4);
  assert.equal(s.exitCode, 1);
  assert.ok(s.lines.some(l => /no step reported a result/.test(l)));
  assert.equal(summarizeRun([], null).exitCode, 1);
});

test('summarizeRun: fewer results than the run was sent out with → exit 1 and the count is stated', () => {
  const s = summarizeRun([r(1, 'passed'), r(2, 'passed')], 5);
  assert.equal(s.exitCode, 1);
  assert.match(s.lines[0], /out of 5 steps/);
  assert.ok(s.lines.some(l => /only 2 of 5 steps reported a result/.test(l)));
});

test('summarizeRun: warned steps exit 0 but are printed, with their reason', () => {
  const s = summarizeRun([
    r(1, 'passed'),
    r(2, 'warned', { errorMessage: 'A placeholder file was used for a.pdf\nmore detail' }),
    r(3, 'warned', { visualComparison: { warnings: [{ message: 'status was 201, expected 200 (warn only)' }] } }),
    r(4, 'skipped'),
  ], 4);
  assert.equal(s.exitCode, 0);
  assert.match(s.lines[0], /1 passed, 0 failed, 2 with warnings, 1 not checked out of 4 steps/);
  assert.equal(s.lines[1], '  warning  step 2 — A placeholder file was used for a.pdf');
  assert.equal(s.lines[2], '  warning  step 3 — status was 201, expected 200 (warn only)');
});

test('leaseRun: asks for its own run only, waits until it is leasable, and never completes or fails anything', async () => {
  const calls = [];
  let n = 0;
  const api = {
    lease: async (workerId, opts) => { calls.push(['lease', workerId, opts]); return ++n < 3 ? null : { job: { id: 'j1', run_id: 'r1', attempts: 1 } }; },
    complete: async (...a) => { calls.push(['complete', ...a]); },
  };
  const job = await leaseRun(api, 'w1', 'r1', { pollMs: 1, sleep: async () => {} });
  assert.equal(job.id, 'j1');
  assert.equal(calls.length, 3);
  assert.ok(calls.every(c => c[0] === 'lease' && c[2].runId === 'r1'));
});

test('leaseRun: gives up after the timeout; a backend that hands over another run is reported, the job left alone', async () => {
  let t = 0;
  const idle = { lease: async () => null };
  assert.equal(await leaseRun(idle, 'w1', 'r1', { timeoutMs: 3000, sleep: async () => {}, now: () => (t += 1000) }), null);
  const calls = [];
  const old = { lease: async () => ({ job: { id: 'jX', run_id: 'someone-elses' } }), complete: async (...a) => calls.push(a) };
  await assert.rejects(leaseRun(old, 'w1', 'r1', { sleep: async () => {} }), /different run/);
  assert.equal(calls.length, 0);
});

test('a test from code with no check left is named; a recorded one without checks is its own choice', () => {
  const code = { locator: { css: '#a' } };
  assert.equal(checksNothing([{ action_type: 'navigate' }, { action_type: 'click', code }]), true);
  assert.equal(checksNothing([{ action_type: 'click', code }, { action_type: 'assert-element-visible' }]), false);
  assert.equal(checksNothing([{ actionType: 'click', code }, { actionType: 'wait-for-url' }]), false);
  assert.equal(checksNothing([{ action_type: 'click', code }, { action_type: 'dialog', value: '{"type":"alert"}' }]), true);
  assert.equal(checksNothing([{ action_type: 'click', code }, { action_type: 'dialog', value: '{"type":"alert","says":"Sure?"}' }]), false);
  assert.equal(checksNothing([{ action_type: 'click', code }, { action_type: 'api-call', value: '{"checks":[{"kind":"status","warnOnly":true}]}' }]), true);
  assert.equal(checksNothing([{ action_type: 'click' }]), false);
  assert.equal(checksNothing(null), false);
});

test('runsToTake: the helper first, then one run per data row; an ordinary test is one run', () => {
  assert.deepEqual(runsToTake({ run: { id: 'a' } }), [{ id: 'a', name: 'The test', helper: false }]);
  assert.deepEqual(runsToTake({ run: { id: 'a' }, runs: [{ id: 'a', label: 'London' }, { id: 'b', label: 'Paris' }] }).map(r => [r.id, r.name]), [['a', 'London'], ['b', 'Paris']]);
  assert.deepEqual(runsToTake({ run: { id: 'a' }, helperRun: { id: 'h', title: 'Sign in' } }).map(r => [r.id, r.name, r.helper]), [['h', 'Sign in', true], ['a', 'The test', false]]);
});
