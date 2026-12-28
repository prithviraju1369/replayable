import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schedulesOf, withSchedulesOf, belongsHere, waitingElsewhere, leftBehindMessage } from './workspaceSchedules.js';

const s = (id, orgId, more = {}) => ({ id, sessionId: `t${id}`, enabled: true, ...(orgId ? { orgId } : {}), ...more });
const ids = (l) => l.map(x => x.id);

test('only the schedules of the workspace signed in to, and those nobody knows the workspace of', () => {
  const all = [s('1', 'a'), s('2', 'b'), s('3')];
  assert.deepEqual(ids(schedulesOf(all, 'a')), ['1', '3']);
  assert.deepEqual(ids(schedulesOf(all, null)), ['1', '2', '3'], 'signed out');
  assert.equal(schedulesOf(all, 'a')[0], all[0], 'the same object: a firing writes its outcome on it');
  assert.deepEqual(schedulesOf(undefined, 'a'), []);
});
test('saving the list of one workspace keeps the others, and marks a new one', () => {
  const all = [s('1', 'a'), s('2', 'b'), s('3')];
  // The page of workspace a removes 1, keeps 3 and adds 4.
  const next = withSchedulesOf(all, 'a', [s('3'), s('4')]);
  assert.deepEqual(next.map(x => [x.id, x.orgId]), [['2', 'b'], ['3', undefined], ['4', 'a']]);
  // What the page says of the workspace is not taken over.
  assert.equal(withSchedulesOf(all, 'a', [s('1', 'b')]).find(x => x.id === '1').orgId, 'a');
});
test('an old schedule gets its workspace when it has started something there', () => {
  assert.equal(belongsHere(s('1', null, { lastOutcome: { state: 'queued' } }), 'a').orgId, 'a');
  assert.equal(belongsHere(s('1', null, { lastOutcome: { state: 'failed' } }), 'a').orgId, undefined);
  assert.equal(belongsHere(s('1', 'b', { lastOutcome: { state: 'queued' } }), 'a').orgId, 'b');
});
test('what waits elsewhere, in words', () => {
  const all = [s('1', 'a'), s('2', 'b'), s('3', 'b'), s('4', 'b', { enabled: false }), s('5')];
  assert.deepEqual(waitingElsewhere(all, 'a', [{ id: 'b', name: 'Beta' }]), [{ orgId: 'b', name: 'Beta', count: 2 }]);
  assert.equal(leftBehindMessage(all, { id: 'b', name: 'Beta' }, { id: 'a', name: 'Alpha' }), 'The 2 scheduled tests of Beta do not run while this computer is signed in to Alpha.');
  assert.equal(leftBehindMessage(all, { id: 'a', name: 'Alpha' }, { id: 'a' }), null);
  assert.equal(leftBehindMessage(all, { id: 'c' }, { id: 'a' }), null);
});
