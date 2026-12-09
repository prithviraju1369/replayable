// Schedules for sessions: every N minutes, or every day at a time on this computer's clock,
// trigger a local run. Kept simple on purpose (no cron parsing); the platform's own batch
// runs cover bigger jobs. When each one is due is nextRun.js.
import { nextRunAt, isDaily } from './nextRun.js';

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
  // `lastRunAt` alone: that field is the last time a run was actually queued.
  async tick() {
    const fired = [];
    for (const s of this.schedules) {
      const due = this.nextRun(s);
      if (due === null || this.now() < due) continue;
      const at = this.now();
      this.lastRun.set(s.id, at);
      let result = null;
      try { result = await this.trigger(s.sessionId, s); } catch { /* reported by the trigger */ }
      if (result?.skipped === true) continue;
      s.lastRunAt = new Date(at).toISOString();
      fired.push(s.id);
    }
    return fired;
  }
}
