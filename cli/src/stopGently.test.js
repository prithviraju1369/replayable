import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stopGently } from './stopGently.js';

function harness(options) {
  const handlers = {}, timers = [], exits = [], env = {};
  const s = stopGently({ env, on: (n, fn) => { handlers[n] = fn; }, exit: (c) => exits.push(c), setTimer: (fn, ms) => { timers.push({ fn, ms }); }, ...options });
  return { ...s, handlers, timers, exits, env };
}

test('a signal ends the test in progress and leaves its browsers to us', () => {
  const h = harness();
  assert.equal(h.env.RUNNER_GRACEFUL_STOP, '1', 'Playwright must not close the browsers itself');
  assert.deepEqual([h.stop.signal.aborted, h.handBack.signal.aborted], [false, false]);
  h.handlers.SIGTERM();
  assert.deepEqual([h.stop.signal.aborted, h.handBack.signal.aborted, h.exits], [true, true, []]);
  assert.ok(h.timers[0].ms < 5000, 'under what the desktop app waits before it ends the process');
  h.timers[0].fn();
  assert.deepEqual(h.exits, [0], 'a platform that cannot be reached does not hold it');
});

test('a second Ctrl+C leaves at once, with the code of a stopped command', () => {
  const h = harness({ exitCode: 130 });
  h.handlers.SIGINT(); h.handlers.SIGINT();
  assert.deepEqual(h.exits, [130]);
});
