import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scheduler } from './scheduler.js';

test('scheduler fires a schedule once per interval and ignores disabled ones', async () => {
  let t = 1_000_000;
  const fired = [];
  const s = new Scheduler({ trigger: async (id) => fired.push(id), now: () => t, setTimer: () => 1, clearTimer: () => {} });
  s.reload([
    { id: 'a', sessionId: 'sess-a', everyMinutes: 10, enabled: true },
    { id: 'b', sessionId: 'sess-b', everyMinutes: 10, enabled: false },
    { id: 'c', sessionId: 'sess-c', everyMinutes: 0, enabled: true },
  ]);
  assert.deepEqual(await s.tick(), ['a']);
  assert.deepEqual(await s.tick(), [], 'not due yet');
  t += 10 * 60_000;
  assert.deepEqual(await s.tick(), ['a']);
  assert.deepEqual(fired, ['sess-a', 'sess-a']);
});

test('scheduler respects a persisted lastRunAt', async () => {
  let t = Date.parse('2026-10-17T10:00:00Z');
  const s = new Scheduler({ trigger: async () => {}, now: () => t, setTimer: () => 1, clearTimer: () => {} });
  s.reload([{ id: 'a', sessionId: 'x', everyMinutes: 60, enabled: true, lastRunAt: '2026-10-17T09:30:00Z' }]);
  assert.deepEqual(await s.tick(), []);
  t = Date.parse('2026-10-17T10:31:00Z');
  assert.deepEqual(await s.tick(), ['a']);
});

test('a skipped firing uses up the interval but does not count as a run', async () => {
  let t = 1_000_000;
  let skip = true;
  const calls = [];
  const s = new Scheduler({ trigger: async (id) => { calls.push(id); return skip ? { skipped: true } : { skipped: false }; }, now: () => t, setTimer: () => 1, clearTimer: () => {} });
  const schedule = { id: 'a', sessionId: 'sess-a', everyMinutes: 10, enabled: true };
  s.reload([schedule]);
  assert.deepEqual(await s.tick(), [], 'skipped, so not fired');
  assert.equal(schedule.lastRunAt, undefined, 'lastRunAt only moves when a run was queued');
  assert.deepEqual(await s.tick(), [], 'not asked again until the next interval');
  assert.equal(calls.length, 1);
  t += 10 * 60_000; skip = false;
  assert.deepEqual(await s.tick(), ['a']);
  assert.equal(schedule.lastRunAt, new Date(t).toISOString());
});

test('not ready yet (no network, the engine starting): tried again until it starts, never lost for the day', async () => {
  let t = Date.parse('2026-12-28T09:00:00');
  let ready = false; const calls = [];
  const s = new Scheduler({ trigger: async (id, _s, { lastTry }) => { calls.push(lastTry); return ready ? {} : { again: true }; }, now: () => t, setTimer: () => 1, clearTimer: () => {} });
  const daily = { id: 'd', sessionId: 'x', everyMinutes: 1440, atTime: '09:00', enabled: true, createdAt: new Date(t - 3 * 86400_000).toISOString(), lastRunAt: new Date(t - 86400_000).toISOString() };
  s.reload([daily]);
  assert.deepEqual(await s.tick(), []);
  t += 30_000; assert.deepEqual(await s.tick(), []);
  t += 30_000; ready = true;
  assert.deepEqual(await s.tick(), ['d']);
  t += 30_000; assert.deepEqual(await s.tick(), [], 'once a day');
  assert.deepEqual(calls, [false, false, false]);
});

test('still not ready after a quarter of an hour: told it is the last try, and missed for this time', async () => {
  let t = Date.parse('2026-12-28T09:00:00'); const calls = [];
  const s = new Scheduler({ trigger: async (id, _s, { lastTry }) => { calls.push(lastTry); return lastTry ? { skipped: true } : { again: true }; }, now: () => t, setTimer: () => 1, clearTimer: () => {} });
  s.reload([{ id: 'd', sessionId: 'x', everyMinutes: 60, enabled: true }]);
  for (let i = 0; i < 40; i++) { await s.tick(); t += 30_000; }
  assert.equal(calls.length, 31); assert.equal(calls.at(-1), true); assert.equal(calls.filter(Boolean).length, 1);
});
