import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isCurrentAttempt, fenceFromHeaders, queuedJobMaxAgeHours, GRID_PARALLEL_SQL, PAYLOAD_SECRETS } from './jobService.js';
import { finalVerdict, snapshotFromAction, withSnapshot, matrixSteps, SNAPSHOT_FIELDS, sanitizeFailureReason, sanitizeGridPatch } from './runService.js';
import { batchRunTargets } from './runBatchService.js';
import { LOCAL_ENGINES } from '../lib/browserstack.js';

const JOB = '11111111-2222-3333-4444-555555555555';

test('fenceFromHeaders: no headers means no fence (extension browser runs, legacy push)', () => {
  assert.equal(fenceFromHeaders({}), null);
  assert.equal(fenceFromHeaders({ authorization: 'Bearer x' }), null);
});

test('fenceFromHeaders: reads the job and attempt; a half or malformed fence is invalid, never ignored', () => {
  assert.deepEqual(fenceFromHeaders({ 'x-job-id': JOB, 'x-job-attempt': '2' }), { jobId: JOB, attempt: 2 });
  assert.deepEqual(fenceFromHeaders({ 'x-job-id': JOB }), { invalid: true });
  assert.deepEqual(fenceFromHeaders({ 'x-job-attempt': '1' }), { invalid: true });
  assert.deepEqual(fenceFromHeaders({ 'x-job-id': 'nope', 'x-job-attempt': '1' }), { invalid: true });
  assert.deepEqual(fenceFromHeaders({ 'x-job-id': JOB, 'x-job-attempt': '0' }), { invalid: true });
  assert.deepEqual(fenceFromHeaders({ 'x-job-id': JOB, 'x-job-attempt': 'abc' }), { invalid: true });
});

test('isCurrentAttempt: only the attempt that holds the lease may write', () => {
  const job = { id: JOB, run_id: 'r1', status: 'running', attempts: 2 };
  assert.equal(isCurrentAttempt(job, { attempt: 2, runId: 'r1' }), true);
  assert.equal(isCurrentAttempt({ ...job, status: 'leased' }, { attempt: 2 }), true);
  // The laptop that slept through its lease: the job was leased again as attempt 2.
  assert.equal(isCurrentAttempt(job, { attempt: 1, runId: 'r1' }), false);
  // Requeued by the reaper and not yet leased again, or already finished.
  assert.equal(isCurrentAttempt({ ...job, status: 'queued' }, { attempt: 2 }), false);
  assert.equal(isCurrentAttempt({ ...job, status: 'completed' }, { attempt: 2 }), false);
  assert.equal(isCurrentAttempt({ ...job, status: 'failed' }, { attempt: 2 }), false);
  // A fence for some other run's job proves nothing about this run.
  assert.equal(isCurrentAttempt(job, { attempt: 2, runId: 'other-run' }), false);
  assert.equal(isCurrentAttempt(null, { attempt: 1 }), false);
});

test('finalVerdict: a run with fewer results than steps dispatched is failed, with the reason', () => {
  assert.deepEqual(finalVerdict('completed', { expected: 5, reported: 5 }), { status: 'completed', reason: null });
  assert.deepEqual(finalVerdict('completed', { expected: 5, reported: 3 }), { status: 'failed', reason: 'Only 3 of 5 steps reported a result' });
  assert.deepEqual(finalVerdict('completed', { expected: 5, reported: 0 }), { status: 'failed', reason: 'No step reported a result (5 expected)' });
  // Runs from before expected_steps existed keep the engine's verdict.
  assert.deepEqual(finalVerdict('completed', { expected: null, reported: 0 }), { status: 'completed', reason: null });
  assert.deepEqual(finalVerdict('failed', { expected: 5, reported: 1 }), { status: 'failed', reason: null });
  assert.deepEqual(finalVerdict('running', { expected: 5, reported: 0 }), { status: 'running', reason: null });
});

test('snapshotFromAction keeps exactly the step columns the run page shows', () => {
  const snap = snapshotFromAction({ id: 'a1', session_id: 's', sequence: 3, action_type: 'press', value: 'Enter', url: 'https://x/y', warn_only: true, locator_value_1: '#q', created_at: 'x' });
  assert.deepEqual(Object.keys(snap), SNAPSHOT_FIELDS);
  assert.equal(snap.action_type, 'press');
  assert.equal(snap.warn_only, true);
  assert.equal(snap.locator_value_2, null);
  assert.equal(snapshotFromAction(null), null);
  assert.equal(snapshotFromAction({ value: 'no type' }), null);
});

test('withSnapshot: the run shows what ran, not the step as edited since', () => {
  const row = {
    id: 'rr1', action_id: 'a1', sequence: 2, status: 'passed', executed_url: null,
    // live action, edited after the run: now a fill of something else
    action_type: 'fill', value: 'edited later', url: 'https://live/edited', warn_only: false, locator_value_1: '#new',
    action_snapshot: { action_type: 'click', value: null, url: 'https://ran/page', warn_only: true, locator_value_1: '#old' },
  };
  const out = withSnapshot(row);
  assert.equal(out.action_type, 'click');
  assert.equal(out.value, null);
  assert.equal(out.url, 'https://ran/page');
  assert.equal(out.warn_only, true);
  assert.equal(out.locator_value_1, '#old');
  assert.equal(out.step_deleted, false);
  assert.ok(!('action_snapshot' in out) && !('executed_url' in out));
});

test('withSnapshot: a deleted step still has its result; old rows fall back to the live action; executed URL wins', () => {
  const deleted = withSnapshot({ action_id: null, sequence: 4, status: 'failed', executed_url: 'https://ran/final', action_type: null, value: null, url: null, warn_only: null, action_snapshot: { action_type: 'hover', value: null, url: 'https://ran/recorded', warn_only: false } });
  assert.equal(deleted.action_type, 'hover');
  assert.equal(deleted.step_deleted, true);
  assert.equal(deleted.url, 'https://ran/final');
  const old = withSnapshot({ action_id: 'a9', sequence: 1, status: 'passed', executed_url: null, action_type: 'navigate', value: null, url: 'https://live', warn_only: false, action_snapshot: null });
  assert.equal(old.action_type, 'navigate');
  assert.equal(old.url, 'https://live');
});

test('matrixSteps: rows come from the dispatched job, not from the session as it is now', () => {
  const jobActions = [{ id: 'a2', sequence: 2, action_type: 'click', value: null, url: 'u' }, { id: 'a1', sequence: 1, action_type: 'navigate', url: 'u' }];
  const liveSteps = [{ id: 'a1', sequence: 1, action_type: 'navigate' }, { id: 'a3', sequence: 2, action_type: 'fill', value: 'added later' }, { id: 'a2', sequence: 3, action_type: 'click' }];
  const steps = matrixSteps({ jobActions, results: [], liveSteps });
  assert.deepEqual(steps.map(s => [s.sequence, s.action_type]), [[1, 'navigate'], [2, 'click']]);
  // No job payload (old matrix): what the results say ran, plus unreported live steps.
  const fromResults = matrixSteps({ jobActions: null, results: [{ action_id: 'a1', sequence: 1, action_type: 'navigate' }], liveSteps });
  assert.deepEqual(fromResults.map(s => [s.sequence, s.action_type]), [[1, 'navigate'], [2, 'fill'], [3, 'click']]);
  assert.deepEqual(matrixSteps({ jobActions: [], results: [], liveSteps }).length, 3);
});

test('sanitizeFailureReason: one short line of text, nothing else', () => {
  assert.equal(sanitizeFailureReason('BrowserStack refused the saved key.'), 'BrowserStack refused the saved key.');
  assert.equal(sanitizeFailureReason('  line one\nline two\u0000 '), 'line one line two');
  assert.equal(sanitizeFailureReason('x'.repeat(900)).length, 500);
  for (const v of [null, undefined, '', '   ', 42, { a: 1 }, ['x']]) assert.equal(sanitizeFailureReason(v), null);
});

test('sanitizeGridPatch keeps a note about the run and still drops credentials and non-https links', () => {
  const out = sanitizeGridPatch({ note: 'The proxy is not used on BrowserStack', accessKey: 'k', username: 'u', sessionUrl: 'javascript:alert(1)', videoUrl: 'https://v/x', networkChecks: false });
  assert.deepEqual(out, { videoUrl: 'https://v/x', networkChecks: false, note: 'The proxy is not used on BrowserStack' });
});

test('queued jobs nobody takes are ended after QUEUED_JOB_MAX_AGE_HOURS (24 by default, 0 = never)', () => {
  assert.equal(queuedJobMaxAgeHours({}), 24);
  assert.equal(queuedJobMaxAgeHours({ QUEUED_JOB_MAX_AGE_HOURS: '6' }), 6);
  assert.equal(queuedJobMaxAgeHours({ QUEUED_JOB_MAX_AGE_HOURS: '0' }), 0);
  assert.equal(queuedJobMaxAgeHours({ QUEUED_JOB_MAX_AGE_HOURS: 'soon' }), 24);
  assert.equal(queuedJobMaxAgeHours({ QUEUED_JOB_MAX_AGE_HOURS: '-3' }), 24);
});

test('the lease rule for BrowserStack jobs reads the stored parallels and defaults to 1; the scrub list covers the proxy', () => {
  assert.match(GRID_PARALLEL_SQL, /browserstack_plan'->>'parallelsMax'/);
  assert.match(GRID_PARALLEL_SQL, /ELSE 1 END/);
  assert.ok(PAYLOAD_SECRETS.includes('proxy') && PAYLOAD_SECRETS.includes('variables') && PAYLOAD_SECRETS.includes('basicAuth'));
});

test('batchRunTargets: one ordinary run per test, or one per engine with the engine on the run', () => {
  assert.deepEqual(batchRunTargets(null), [null]);
  assert.deepEqual(batchRunTargets([]), [null]);
  const t = batchRunTargets(LOCAL_ENGINES);
  assert.deepEqual(t.map(x => x.engine), ['chromium', 'firefox', 'webkit']);
  assert.deepEqual(t[1].grid, { provider: 'local', id: 'firefox', engine: 'firefox', label: 'Firefox', networkChecks: false, matrixIndex: 1 });
});
