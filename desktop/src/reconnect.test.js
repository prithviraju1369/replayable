import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReconnect, delayFor, DELAYS_MS } from './reconnect.js';

test('tries come quickly at first, then every half minute, for as long as it takes', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 50].map(delayFor), [3000, 5000, 10000, 15000, 30000, 30000, 30000]);
  assert.equal(delayFor(-1), DELAYS_MS[0]);
});

test('a failed load schedules one retry; success or a manual try starts the quick tries over', () => {
  const timers = []; let loads = 0;
  const r = createReconnect({ load: () => { loads += 1; }, setTimer: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; }, clearTimer: (t) => { t.live = false; } });
  assert.equal(r.failed(), 3000); assert.equal(r.waiting, true);
  assert.equal(r.failed(), 5000);                         // failed again before the first timer fired
  assert.equal(timers[0].live, false, 'never two timers at once');
  timers[1].fn(); assert.equal(loads, 1); assert.equal(r.waiting, false);
  assert.equal(r.failed(), 10000);
  r.reset(); assert.equal(timers[2].live, false); assert.equal(r.attempt, 0);
  assert.equal(r.failed(), 3000, 'after the dashboard came back, a later outage starts with quick tries');
});
