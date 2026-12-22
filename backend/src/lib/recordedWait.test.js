import test from 'node:test';
import assert from 'node:assert/strict';
import { withRecordedWaits, useRecordedWaits } from './recordedWait.js';

const T = 1797948059111;
const steps = (late, spec = {}, type = 'assert-network-request') => [
  { id: 'a', sequence: 5, action_type: 'click', value: null, captured_at: String(T) },
  { id: 'b', sequence: 6, action_type: type, value: JSON.stringify({ urlPattern: '*/v1/interact*', anchorStep: 5, ...spec }), captured_at: late == null ? null : String(T + late) },
];
const waits = (...a) => withRecordedWaits(steps(...a))[1].recorded_wait_ms;

test('a check whose request came late when it was recorded waits about twice as long', () => {
  assert.equal(waits(17656), 40000);
  assert.equal(waits(8000), 20000);
  assert.equal(waits(60000), 120000);
});
test('everything else waits as before', () => {
  for (const late of [217, 5000, -7, null, 60001, 3600000]) assert.equal(waits(late), undefined, String(late));
  assert.equal(waits(17656, { timeoutMs: 12000 }), undefined, 'a time the person set is kept');
  assert.equal(waits(17656, { anchorStep: null }), undefined);
  assert.equal(waits(17656, { anchorStep: 6 }), undefined);
  assert.equal(waits(17656, {}, 'assert-network-not-called'), undefined);
  assert.equal(withRecordedWaits([{ sequence: 1, action_type: 'assert-network-request', value: 'not json', captured_at: '1' }])[0].value, 'not json');
});
test('a run gets the wait in the check itself, and nothing else changes', () => {
  const read = withRecordedWaits(steps(17656));
  assert.ok(read.every(s => !('captured_at' in s)));
  const run = useRecordedWaits(read);
  assert.deepEqual(JSON.parse(run[1].value), { urlPattern: '*/v1/interact*', anchorStep: 5, timeoutMs: 40000 });
  assert.ok(!('recorded_wait_ms' in run[1]));
  assert.deepEqual(run[0], { id: 'a', sequence: 5, action_type: 'click', value: null });
});
