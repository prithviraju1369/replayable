// Set before any Date is made: the daylight-saving cases below need a zone that has one.
process.env.TZ = 'America/New_York';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTimeOfDay, nextDailyRun, nextRunAt, isDaily } from './nextRun.js';
import { Scheduler } from './scheduler.js';

const local = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
// Some systems ignore TZ; the cases that depend on the zone are skipped there.
const inNewYork = new Date(2026, 0, 15, 12).getTimezoneOffset() === 300 && new Date(2026, 6, 15, 12).getTimezoneOffset() === 240;

test('a time of day is read as hours and minutes, anything else is refused', () => {
  assert.deepEqual(parseTimeOfDay('09:30'), { hours: 9, minutes: 30 });
  assert.deepEqual(parseTimeOfDay('7:05'), { hours: 7, minutes: 5 });
  assert.deepEqual(parseTimeOfDay('23:59'), { hours: 23, minutes: 59 });
  for (const bad of ['24:00', '12:60', '9', 'noon', '', null, undefined, '09:30:00']) assert.equal(parseTimeOfDay(bad), null, String(bad));
  assert.equal(isDaily({ atTime: '09:30' }), true);
  assert.equal(isDaily({ everyMinutes: 1440 }), false);
});

test('the next daily run is today when the time is still ahead, tomorrow otherwise', () => {
  assert.equal(nextDailyRun('09:30', local(2026, 11, 14, 8, 0)), local(2026, 11, 14, 9, 30));
  assert.equal(nextDailyRun('09:30', local(2026, 11, 14, 14, 0)), local(2026, 11, 15, 9, 30));
  // Exactly at the time: that firing is this one, the next is tomorrow's.
  assert.equal(nextDailyRun('09:30', local(2026, 11, 14, 9, 30)), local(2026, 11, 15, 9, 30));
  // Across the end of a month and of a year.
  assert.equal(nextDailyRun('00:05', local(2026, 12, 31, 23, 0)), local(2027, 1, 1, 0, 5));
  assert.equal(nextDailyRun('nonsense', local(2026, 11, 14)), null);
});

test('the run stays at the same time on the clock when the clocks change', { skip: !inNewYork }, () => {
  // 1 November 2026: clocks go back in New York, the day is 25 hours long.
  const before = local(2026, 10, 31, 9, 0);
  const next = nextDailyRun('09:00', before);
  assert.equal(next, local(2026, 11, 1, 9, 0));
  assert.equal(next - before, 25 * 3600_000);
  // 8 March 2026: clocks go forward, the day is 23 hours long.
  assert.equal(nextDailyRun('09:00', local(2026, 3, 7, 9, 0)) - local(2026, 3, 7, 9, 0), 23 * 3600_000);
});

test('an interval schedule is due at once the first time, then one interval after the last firing', () => {
  assert.equal(nextRunAt({ everyMinutes: 60 }), 0);
  assert.equal(nextRunAt({ everyMinutes: 60 }, { lastMs: 1_000_000 }), 1_000_000 + 3600_000);
  assert.equal(nextRunAt({ everyMinutes: 0 }), null);
});

test('a daily schedule counts from the later of its last firing and when it was made', () => {
  const s = { everyMinutes: 1440, atTime: '09:00' };
  // Made at 14:00: first run tomorrow at 09:00, not now.
  assert.equal(nextRunAt(s, { sinceMs: local(2026, 11, 14, 14, 0) }), local(2026, 11, 15, 9, 0));
  // Fired this morning: tomorrow.
  assert.equal(nextRunAt(s, { lastMs: local(2026, 11, 14, 9, 0), sinceMs: local(2026, 11, 1, 12, 0) }), local(2026, 11, 15, 9, 0));
});

test('the scheduler fires a daily schedule at its time, once a day', async () => {
  let t = local(2026, 11, 14, 14, 0);
  const fired = [];
  const s = new Scheduler({ trigger: async (id) => { fired.push(id); }, now: () => t, setTimer: () => 1, clearTimer: () => {} });
  const schedule = { id: 'd', sessionId: 'sess', everyMinutes: 1440, atTime: '09:00', enabled: true, createdAt: new Date(t).toISOString() };
  s.reload([schedule]);
  assert.deepEqual(await s.tick(), [], 'not the moment it is added');
  assert.equal(s.nextRun(schedule), local(2026, 11, 15, 9, 0));
  t = local(2026, 11, 15, 8, 59);
  assert.deepEqual(await s.tick(), []);
  t = local(2026, 11, 15, 9, 0);
  assert.deepEqual(await s.tick(), ['d']);
  t = local(2026, 11, 15, 9, 1);
  assert.deepEqual(await s.tick(), [], 'once a day');
  assert.equal(s.nextRun(schedule), local(2026, 11, 16, 9, 0));
  assert.equal(fired.length, 1);
});

test('a daily run missed while the app was closed runs once when the app is next open', async () => {
  let t = local(2026, 11, 17, 11, 0);                    // opened on the 17th, late morning
  const s = new Scheduler({ trigger: async () => {}, now: () => t, setTimer: () => 1, clearTimer: () => {} });
  const schedule = { id: 'd', sessionId: 'sess', everyMinutes: 1440, atTime: '09:00', enabled: true, createdAt: new Date(local(2026, 11, 1, 12, 0)).toISOString(), lastRunAt: new Date(local(2026, 11, 14, 9, 0)).toISOString() };
  s.reload([schedule]);
  assert.deepEqual(await s.tick(), ['d'], 'catches up once, not three times');
  assert.deepEqual(await s.tick(), []);
  assert.equal(s.nextRun(schedule), local(2026, 11, 18, 9, 0));
});

test('a daily schedule without a creation date counts from when the scheduler first saw it', async () => {
  let t = local(2026, 11, 14, 14, 0);
  const s = new Scheduler({ trigger: async () => {}, now: () => t, setTimer: () => 1, clearTimer: () => {} });
  const schedule = { id: 'd', sessionId: 'sess', everyMinutes: 1440, atTime: '09:00', enabled: true };
  s.reload([schedule]);
  t = local(2026, 11, 14, 15, 0);
  s.reload([schedule]);                                   // saving another schedule reloads all of them
  assert.equal(s.nextRun(schedule), local(2026, 11, 15, 9, 0));
});
