import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunNotices, startNotice, endNotice, groupOf, groupEndNotice, verdictOf, nextReadIn } from './runNotices.js';

const HERE = 'Laptop.local';
// Timers by hand: `fire()` runs the ones that are due.
function harness({ enabled = () => true, thisComputer = HERE } = {}) {
  const shown = [];
  const timers = [];
  const setTimer = (fn, ms) => { const t = { fn, ms, on: true }; timers.push(t); return t; };
  const clearTimer = (t) => { if (t) t.on = false; };
  const fire = () => { for (const t of timers.filter(x => x.on)) { t.on = false; t.fn(); } };
  const notices = createRunNotices({ show: (n) => shown.push(n), enabled, thisComputer: () => thisComputer, quietMs: 12_000, setTimer, clearTimer });
  return { notices, shown, fire };
}
let clock = Date.parse('2026-11-23T10:00:00Z');
const at = () => new Date(clock += 1000).toISOString();
const started = (id, over = {}) => ({ id, session_title: 'Sign in and open the dashboard', status: 'running', expected_steps: 13, computer: HERE, mine: true, on_my_computer: true, requested_by_name: 'Me', started_at: at(), ended_at: null, ...over });
const ended = (run, over = {}) => ({ ...run, status: 'completed', passed_count: 13, failed_count: 0, warned_count: 0, ended_at: at(), ...over });

test('a test on this computer: one notice when it starts, one when it ends, each opening the run, each said once', () => {
  const h = harness();
  const run = started('r1');
  h.notices.handle([run]);
  h.notices.handle([run]);                      // the same answer again (the reader overlaps)
  assert.deepEqual(h.shown, [{ title: 'Test started on this computer', body: 'Sign in and open the dashboard', open: '/runs/r1/results', silent: true }]);
  const done = ended(run);
  h.notices.handle([done]);
  h.notices.handle([done]);
  assert.deepEqual(h.shown[1], { title: 'Test passed', body: 'Sign in and open the dashboard: all 13 steps passed.', open: '/runs/r1/results', silent: false });
  assert.equal(h.shown.length, 2);
});

test('the same person on two computers: the one that runs it says "this computer", the other names it', () => {
  const run = started('r1', { computer: 'Desk.local' });
  const laptop = harness({ thisComputer: 'Laptop.local' }), desk = harness({ thisComputer: 'desk.LOCAL' });
  for (const h of [laptop, desk]) { h.notices.handle([run]); h.notices.handle([ended(run)]); }
  assert.deepEqual(laptop.shown.map(n => [n.title, n.body]), [['Test started on Desk.local', 'Sign in and open the dashboard'], ['Test passed', 'Sign in and open the dashboard: all 13 steps passed. Ran on Desk.local.']]);
  assert.deepEqual(desk.shown.map(n => [n.title, n.body]), [['Test started on this computer', 'Sign in and open the dashboard'], ['Test passed', 'Sign in and open the dashboard: all 13 steps passed.']]);
});

test('a test of mine that the cloud took is "in the cloud" on every computer of mine', () => {
  const h = harness();
  const run = started('r1', { computer: null, cloud: true, on_my_computer: false });
  h.notices.handle([run]);
  h.notices.handle([ended(run)]);
  assert.deepEqual(h.shown.map(n => [n.title, n.body]), [['Test started in the cloud', 'Sign in and open the dashboard'], ['Test passed', 'Sign in and open the dashboard: all 13 steps passed. Ran in the cloud.']]);
  // A batch there, and one spread over a computer and the cloud.
  const cloud = [1, 2].map(i => started(`c${i}`, { batch_id: 'b9', computer: null, cloud: true }));
  h.notices.handle(cloud); h.notices.handle(cloud.map(r => ended(r))); h.fire();
  assert.deepEqual(h.shown.slice(2).map(n => [n.title, n.body]), [['Tests started in the cloud', 'A batch of tests is running. One notice follows when it is done.'], ['Batch finished: all passed', '2 tests ran in the cloud, and all passed.']]);
  const mixed = [started('m1', { batch_id: 'b8' }), started('m2', { batch_id: 'b8', computer: null, cloud: true })];
  h.notices.handle(mixed); h.notices.handle([ended(mixed[0]), ended(mixed[1], { status: 'failed', failed_count: 2 })]); h.fire();
  assert.equal(h.shown.at(-1).body, 'Of the 2 tests that ran on computers and in the cloud, 1 passed and 1 failed.');
});

test('a teammate\'s test on a computer of mine says whose it is', () => {
  const h = harness();
  const run = started('r1', { session_title: 'Checkout', mine: false, requested_by_name: 'Asha Mate' });
  h.notices.handle([run]);
  h.notices.handle([ended(run, { status: 'failed', passed_count: 3, failed_count: 1, expected_steps: 9 })]);
  assert.deepEqual(h.shown.map(n => [n.title, n.body]), [['Test started on this computer', 'Checkout (started by Asha Mate)'], ['Test failed', 'Checkout: 1 of 9 steps failed. Started by Asha Mate.']]);
  // A run nobody in particular asked for (an organization key): no name to give.
  assert.equal(startNotice(started('r2', { mine: false, requested_by_name: null }), { thisComputer: HERE }).body, 'Sign in and open the dashboard');
});

test('a test that is over before it was heard of is told by its end alone', () => {
  const h = harness();
  const done = ended(started('r1'));
  h.notices.handle([done]);
  h.notices.handle([{ ...done, ended_at: null, status: 'running' }]);   // a late "started" for it changes nothing
  assert.deepEqual(h.shown.map(n => n.title), ['Test passed']);
});

test('how it ended is said in words: failed steps, a run that broke, warnings', () => {
  const run = (over) => ({ id: 'r1', session_title: 'Checkout', computer: HERE, mine: true, ...over });
  const say = (over) => endNotice(run(over), { thisComputer: HERE }).body;
  assert.equal(say({ status: 'failed', failed_count: 1, expected_steps: 9 }), 'Checkout: 1 of 9 steps failed.');
  assert.equal(say({ status: 'failed', failed_count: 1, expected_steps: 1 }), 'Checkout: 1 step failed.');
  assert.equal(say({ status: 'failed', failed_count: 0, failure_reason: 'The browser could not be started' }), 'Checkout: The browser could not be started.');
  assert.equal(say({ status: 'failed', failed_count: 0 }), 'Checkout: the run did not finish. Open it to see why.');
  // The step with a known fault passed (backend lib/expectedFailure.js): the reason, cut to one notice.
  const alarm = say({ status: 'failed', failed_count: 0, expected_steps: 4, failure_reason: 'Steps 2, 3 and 4 passed. If “problem_user: sort dropdown is a no-op” is fixed, remove the known fault from them (the menu of any of them), or take the mark out of the code and bring the test over again.' });
  assert.match(alarm, /^Checkout: Steps 2, 3 and 4 passed\. If “problem_user: sort dropdown is a no-op” is fixed, remove the known fault .*…$/); assert.ok(alarm.length <= 172);
  // Passed because the only step that failed has a known fault: never "passed", never "failed".
  const amber = endNotice(run({ status: 'completed', passed_count: 3, failed_count: 1, known_fault: { at: [3], why: 'Sorting does nothing' } }), { thisComputer: HERE });
  assert.deepEqual([amber.title, amber.body], ['Known issue', 'Checkout: step 3 failed, as expected while the issue is not fixed.']);
  assert.equal(say({ status: 'completed', known_fault: { at: [2, 3] } }), 'Checkout: steps 2, 3 failed, as expected while the issue is not fixed.');
  assert.equal(verdictOf({ status: 'completed', known_fault: { at: [3] }, no_checks: true }), 'knownFault');
  assert.equal(verdictOf({ status: 'failed', known_fault: { at: [3] } }), 'failed');
  assert.equal(say({ status: 'completed', passed_count: 7, warned_count: 2 }), 'Checkout: passed, 2 steps with a warning.');
  assert.equal(say({ status: 'completed', passed_count: 1 }), 'Checkout: all 1 step passed.');
  assert.equal(say({ status: 'completed' }), 'Checkout: every step passed.');
  assert.ok(say({ status: 'completed', session_title: 'x'.repeat(200) }).length < 110);
  assert.equal(endNotice({ id: 'r1', status: 'completed', computer: null }, { thisComputer: HERE }).body, 'The test: every step passed. Ran on a computer of yours.');
  assert.equal(verdictOf({ status: 'completed' }), 'passed');
  assert.equal(verdictOf({ status: 'failed' }), 'failed');
  assert.equal(verdictOf({ status: 'running' }), 'failed');
});

test('a batch: one notice at its first test, one count when the last has ended, wherever its tests ran', () => {
  const h = harness();
  const runs = [1, 2, 3].map(i => started(`r${i}`, { batch_id: 'b1', session_title: `Test ${i}`, computer: i === 3 ? 'Desk.local' : HERE }));
  h.notices.handle([runs[0]]);
  h.notices.handle([ended(runs[0]), runs[1]]);
  h.notices.handle([ended(runs[1], { status: 'failed', failed_count: 1 }), runs[2]]);
  assert.deepEqual(h.shown, [{ title: 'Tests started on this computer', body: 'A batch of tests is running. One notice follows when it is done.', open: '/batches/b1', silent: true }]);
  h.fire();                                      // a test of it is still running: nothing is counted up yet
  assert.equal(h.shown.length, 1);
  h.notices.handle([ended(runs[2])]);
  h.fire();
  assert.deepEqual(h.shown[1], { title: 'Batch finished: 1 failed', body: 'Of the 3 tests that ran on 2 computers, 2 passed and 1 failed.', open: '/batches/b1', silent: false });
  assert.equal(h.shown.length, 2);
  // The next one is a new one; all of it on another computer of mine.
  const next = started('r4', { batch_id: 'b2', computer: 'Desk.local' });
  h.notices.handle([next]);
  h.notices.handle([ended(next)]);
  h.fire();
  assert.deepEqual(h.shown.slice(2).map(n => [n.title, n.body]), [['Tests started on Desk.local', 'A batch of tests is running. One notice follows when it is done.'], ['Batch finished: all passed', '1 test ran on Desk.local, and it passed.']]);
  assert.equal(groupEndNotice(groupOf({ matrix_id: 'm1' }), { passed: 3, failed: 0, computers: [HERE] }, { thisComputer: HERE }).title, 'Comparison finished: all passed');
  assert.equal(groupEndNotice(groupOf({ matrix_id: 'm1' }), { passed: 3, failed: 0, computers: [HERE] }, { thisComputer: HERE }).body, '3 tests ran on this computer, and all passed.');
  assert.equal(groupOf({ matrix_id: 'm1' }).open, '/runs/matrix/m1');
  assert.equal(groupOf({ id: 'r' }), null);
});

test('the switch is read at each notice; a notification that cannot be shown and a strange answer break nothing', () => {
  let on = false;
  const h = harness({ enabled: () => on });
  const run = started('r1');
  h.notices.handle([run]);
  assert.equal(h.shown.length, 0);
  on = true;
  h.notices.handle([ended(run)]);
  assert.deepEqual(h.shown.map(n => n.title), ['Test passed']);
  const broken = createRunNotices({ show: () => { throw new Error('no notification service'); } });
  broken.handle([started('r2'), null, {}, 'x']);
  broken.handle(undefined);
});

test('when to read again: every few seconds, slower while it fails, rarely when there is nobody to tell', () => {
  assert.equal(nextReadIn({ everyMs: 5000 }), 5000);
  assert.equal(nextReadIn({ everyMs: 5000, failures: 1 }), 10_000);
  assert.equal(nextReadIn({ everyMs: 5000, failures: 3 }), 40_000);
  assert.equal(nextReadIn({ everyMs: 5000, failures: 9 }), 60_000);
  assert.equal(nextReadIn({ everyMs: 5000, failures: 1, status: 403 }), 600_000);
  assert.equal(nextReadIn({ everyMs: 5000, failures: 1, status: 500 }), 10_000);
  assert.equal(nextReadIn({ everyMs: 5000, failures: 2, status: 401 }), 20_000);   // signed out for a moment: back soon
});

test('a batch with known faults counts them apart: not passed, not failed', () => {
  const g = groupEndNotice(groupOf({ batch_id: 'b' }), { passed: 2, knownFault: 1, computers: ['PC'] }, {});
  assert.deepEqual([g.title, g.body], ['Batch finished: 1 known issue', 'Of the 3 tests that ran on PC, 2 passed. 1 has a known issue.']);
  assert.match(groupEndNotice(groupOf({ batch_id: 'b' }), { passed: 1, failed: 1, knownFault: 2, computers: ['PC'] }, {}).body, /Of the 4 tests .* 1 passed and 1 failed\. 2 have a known issue\./);
  const shown = []; const notices = createRunNotices({ show: (x) => shown.push(x), setTimer: (f) => { f(); return null; }, clearTimer: () => {} });
  const at = new Date().toISOString();
  notices.handle([{ id: 'a', batch_id: 'b2', status: 'completed', known_fault: { at: [3] }, started_at: at, ended_at: at }]);
  assert.equal(shown.at(-1).title, 'Batch finished: 1 known issue');
});

test('a test that checked nothing is not said to have passed, alone or in a group', () => {
  assert.equal(verdictOf({ status: 'completed', no_checks: true }), 'unchecked');
  const n = endNotice({ id: 'r', session_title: 'Cart', status: 'completed', passed_count: 4, no_checks: true }, {});
  assert.deepEqual([n.title, /passed/i.test(n.body)], ['Nothing checked', false]);
  const g = groupEndNotice(groupOf({ batch_id: 'b' }), { passed: 2, unchecked: 1, computers: ['PC'] }, {});
  assert.deepEqual([g.title, g.body], ['Batch finished: 1 checked nothing', 'Of the 3 tests that ran on PC, 2 passed. 1 checked nothing.']);
  assert.match(groupEndNotice(groupOf({ batch_id: 'b' }), { passed: 1, failed: 1, unchecked: 1, computers: ['PC'] }, {}).body, /1 passed and 1 failed\. 1 checked nothing\./);
  const shown = []; const notices = createRunNotices({ show: (x) => shown.push(x), setTimer: (f) => { f(); return null; }, clearTimer: () => {} });
  const at = new Date().toISOString();
  notices.handle([{ id: 'a', batch_id: 'b', status: 'completed', no_checks: true, started_at: at, ended_at: at }]);
  assert.equal(shown.at(-1).title, 'Batch finished: 1 checked nothing');
});
