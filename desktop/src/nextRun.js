// When an on-device schedule fires next. Two kinds of schedule:
//   every N minutes        { everyMinutes: 60 }
//   every day at a time    { everyMinutes: 1440, atTime: "09:30" }
// A time of day is the computer's own local time (what its clock shows), so a schedule
// follows the person through a change of time zone or of summer time. Pure, so it tests.

// "09:30" → { hours: 9, minutes: 30 }; anything else → null.
export function parseTimeOfDay(text) {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(text ?? '').trim());
  return m ? { hours: Number(m[1]), minutes: Number(m[2]) } : null;
}

export function isDaily(schedule) {
  return !!parseTimeOfDay(schedule?.atTime);
}

// The first moment strictly after `afterMs` at which the local clock shows `atTime`.
// Built from calendar fields, not by adding 24 hours: on the day the clocks change, the
// day is 23 or 25 hours long and the run must still come at the same time on the clock.
export function nextDailyRun(atTime, afterMs) {
  const t = parseTimeOfDay(atTime);
  if (!t || !Number.isFinite(afterMs)) return null;
  const after = new Date(afterMs);
  for (let day = 0; day <= 2; day++) {
    const candidate = new Date(after.getFullYear(), after.getMonth(), after.getDate() + day, t.hours, t.minutes, 0, 0).getTime();
    if (candidate > afterMs) return candidate;
  }
  return null;
}

// When the schedule is due next, in ms since the epoch.
//   lastMs   the last time it fired or was skipped (0 or null when it never has)
//   sinceMs  when the schedule was created or first seen: a daily schedule made at 14:00
//            for 09:00 first runs tomorrow, not at once
// An interval schedule that has never fired is due at once (0).
export function nextRunAt(schedule, { lastMs = 0, sinceMs = 0 } = {}) {
  const last = Number(lastMs) || 0;
  if (isDaily(schedule)) return nextDailyRun(schedule.atTime, Math.max(last, Number(sinceMs) || 0));
  const every = Number(schedule?.everyMinutes);
  if (!(every > 0)) return null;
  return last ? last + every * 60_000 : 0;
}
