// The pure rules of batches: the list's paging values. No database (the list itself is in runBatchService.e2e.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { batchPageLimit, encodeBatchCursor, decodeBatchCursor, BATCH_PAGE_DEFAULT, BATCH_PAGE_MAX, nothingQueuedReason, cannotRunWords, batchSkipReason, AS_RECORDED } from './runBatchService.js';
import { batchMatch, batchWhere, batchName } from '../lib/batchName.js';

test('batchPageLimit: 50 by default, 1 to 100, anything else refused', () => {
  for (const v of [undefined, null, '']) assert.equal(batchPageLimit(v), BATCH_PAGE_DEFAULT);
  assert.equal(batchPageLimit('1'), 1);
  assert.equal(batchPageLimit(25), 25);
  assert.equal(batchPageLimit('100'), 100);
  assert.equal(batchPageLimit('5000'), BATCH_PAGE_MAX, 'more than the maximum is the maximum');
  for (const bad of ['0', '-1', '2.5', 'ten', {}, '1e99x']) assert.throws(() => batchPageLimit(bad), (e) => e.status === 400 && e.code === 'BAD_LIMIT', String(bad));
});

test('the paging cursor round-trips the time to the microsecond and the id; anything else is refused', () => {
  const at = '2026-11-14T03:24:43.767123Z';
  const id = 'bfdd1d7a-1176-4f5e-a2b2-c971207bf8e5';
  const cursor = encodeBatchCursor(at, id);
  assert.match(cursor, /^[A-Za-z0-9_-]+$/, 'safe in a query string as it is');
  assert.deepEqual(decodeBatchCursor(cursor), { at, id });
  for (const none of [undefined, null, '']) assert.equal(decodeBatchCursor(none), null);
  for (const bad of ['abc', id, Buffer.from(`${at}~not-an-id`).toString('base64url'), Buffer.from(`2026-11-14~${id}`).toString('base64url'), Buffer.from(`${at}'; DROP TABLE runs;--~${id}`).toString('base64url')]) {
    assert.throws(() => decodeBatchCursor(bad), (e) => e.status === 400 && e.code === 'BAD_CURSOR', bad);
  }
});

test('a batch that could run nothing says so in plain words, counting the tests that are not recorded yet', () => {
  // The reviewer's case: four tests carry the tag, none has a step.
  assert.equal(nothingQueuedReason({ matched: 0, tag: 'smoke', counts: { total: 4, noSteps: 4, recording: 0 } }), 'None of the 4 tests could run: they have no steps.');
  assert.equal(nothingQueuedReason({ matched: 0, all: true, counts: { total: 1, noSteps: 0, recording: 1 } }), 'The test could not run: it is still being recorded.');
  assert.equal(nothingQueuedReason({ matched: 2, environment: { id: 'e' }, skipped: [{ reason: 'session has no steps' }, { reason: 'session has no steps' }], counts: { total: 5, noSteps: 3, recording: 2 } }), 'None of the 5 tests could run: 3 have no steps and 2 are still being recorded.');
  assert.equal(cannotRunWords({ total: 3, noSteps: 1, recording: 2 }), '1 has no steps and 2 are still being recorded');
  // No test at all: each kind of selection in its own words.
  assert.equal(nothingQueuedReason({ matched: 0, tag: 'smoke', counts: { total: 0, noSteps: 0, recording: 0 } }), 'Nothing ran: no test has the tag "smoke".');
  assert.equal(nothingQueuedReason({ matched: 0, all: true, scoped: true }), 'Nothing ran: there are no tests in the chosen projects yet.');
  assert.equal(nothingQueuedReason({ matched: 0, all: true }), 'Nothing ran: there are no tests in this workspace yet.');
  // A named environment that is not there is still said; "as recorded" needs none.
  assert.match(nothingQueuedReason({ matched: 2, environment: null, environmentName: 'stagin' }), /no environment named "stagin"/);
  assert.doesNotMatch(nothingQueuedReason({ matched: 2, environment: null, environmentName: AS_RECORDED, asRecorded: true, skipped: [{ reason: 'session has no steps' }, { reason: 'session has no steps' }] }), /environment/);
});

test('as recorded, a test is not skipped for a missing environment; an all-tests batch has a name', () => {
  assert.equal(batchSkipReason({ action_count: 2 }, null, AS_RECORDED, { asRecorded: true }), null);
  assert.equal(batchSkipReason({ action_count: 0 }, null, AS_RECORDED, { asRecorded: true }), 'session has no steps');
  assert.equal(batchSkipReason({ action_count: 2 }, null, 'staging'), "no 'staging' environment exists");
  assert.equal(batchMatch({ tag: null, story: null, jira_scope: null }), 'all tests');
  assert.equal(batchName({ tag: null, story: null, jira_scope: null }), 'All tests');
  assert.equal(batchMatch({ tag: 'smoke' }), 'tag "smoke"');
  // Started from a batch plan: the plan's name, never "All tests" (Slack, Zephyr and the results file said that until 2026-12-29).
  const plan = { tag: null, story: null, jira_scope: null, saved_batch_name: ' Before the  release ' };
  assert.equal(batchName(plan), 'Before the release'); assert.equal(batchMatch(plan), 'batch plan "Before the release"');
  assert.equal(batchWhere({ ...plan, environment_name: 'Staging' }), 'Batch plan "Before the release" on Staging'); assert.equal(batchName({ tag: 'smoke', saved_batch_name: 'Nightly' }), 'Nightly');
  // The words for a message: the batch's own word for "no environment of its own" is the one batchWhere knows.
  assert.equal(batchWhere({ tag: null, environment_name: AS_RECORDED }), 'All tests, as recorded'); assert.equal(batchWhere({ tag: 'smoke', environment_name: 'Staging' }), 'Tag "smoke" on Staging');
});
