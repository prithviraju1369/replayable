// Schedules for sessions: every N minutes, or every day at a time on this computer's clock,
// trigger a local run. Kept simple on purpose (no cron parsing); the platform's own batch
// runs cover bigger jobs. When each one is due is nextRun.js.
import { nextRunAt, isDaily } from './nextRun.js';

// A computer that just woke up has no network yet, and an app that just started no engine: what is due is
// tried again for this long (or its own interval, when shorter) before it counts as missed.
export const RETRY_FOR_MS = 15 * 60_000;

export class Scheduler {
  constructor({ trigger, now = () => Date.now(), setTimer = setInterval, clearTimer = clearInterval }) {
    this.trigger = trigger;
    this.now = now;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.timer = null;
    this.schedules = [];
    this.lastRun = new Map();
    this.firstSeen = new Map();   // for a daily schedule saved without `createdAt`
    this.tryingSince = new Map(); // when a firing that could not start yet was first tried
  }

  reload(schedules = []) {
    this.schedules = schedules.filter(s => s && s.enabled && s.sessionId && Number(s.everyMinutes) > 0);
    for (const s of this.schedules) if (!this.firstSeen.has(s.id)) this.firstSeen.set(s.id, this.now());
    if (this.timer) this.clearTimer(this.timer);
    this.timer = this.schedules.length ? this.setTimer(() => this.tick(), 30_000) : null;
    this.timer?.unref?.();
  }

  // When this schedule is due next (ms since the epoch); 0 = at the next tick.
  nextRun(s) {
    const lastMs = this.lastRun.get(s.id) ?? (s.lastRunAt ? Date.parse(s.lastRunAt) : 0);
    // A daily schedule counts from when it was made, so it does not fire the moment it is
    // added; one that fired before the app was closed catches up once when it is due.
    const sinceMs = isDaily(s) ? (Date.parse(s.createdAt || '') || this.firstSeen.get(s.id) || this.now()) : 0;
    return nextRunAt(s, { lastMs, sinceMs });
  }

  // Returns the schedule ids fired this tick (for tests). A trigger that answers
  // `{ skipped: true }` (worker paused, previous run still going, sign-in expired) uses
  // up the interval like a firing does, so it is not retried every tick, but leaves
  // `lastRunAt` alone: that field is the last time a run was actually queued. One that answers
  // `{ again: true }` (no network yet, the engine still starting) stays due and is tried at the
  // next tick; it is told `lastTry` when there is no time left for another.
  async tick() {
    const fired = [];
    for (const s of this.schedules) {
      const due = this.nextRun(s);
      if (due === null || this.now() < due) continue;
      const at = this.now();
      const before = this.lastRun.get(s.id);
      const since = this.tryingSince.get(s.id) ?? at;
      const lastTry = at - since >= Math.min(RETRY_FOR_MS, Number(s.everyMinutes) * 60_000);
      this.lastRun.set(s.id, at);
      let result = null;
      try { result = await this.trigger(s.sessionId, s, { lastTry }); } catch { /* reported by the trigger */ }
      if (result?.again === true && !lastTry) {
        this.tryingSince.set(s.id, since);
        if (before === undefined) this.lastRun.delete(s.id); else this.lastRun.set(s.id, before);
        continue;
      }
      this.tryingSince.delete(s.id);
      if (result?.skipped === true) continue;
      s.lastRunAt = new Date(at).toISOString();
      fired.push(s.id);
    }
    return fired;
  }
}
