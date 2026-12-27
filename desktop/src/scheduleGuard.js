// Decisions around an on-device schedule firing: is the session still usable, should
// this firing queue a run, and is the outcome worth a notification. Pure, so they test.

// Renew a user session this long before it runs out (tokens last 7 days).
export const RENEW_WINDOW_MS = 2 * 24 * 3600_000;
// A token with less life than this cannot be relied on to carry one more request.
export const MIN_VALID_MS = 60_000;

// Expiry of a user JWT in ms since the epoch, or null for anything without one (an
// organization API key, a malformed token). Read locally, unverified: it only tells the
// app when to renew or ask for a new sign-in; the backend stays the judge of validity.
export function decodeJwtExp(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

// none (signed out) | ok | expiring (inside the renewal window) | expired.
export function sessionState(token, now, { renewWindowMs = RENEW_WINDOW_MS, minValidMs = MIN_VALID_MS } = {}) {
  if (!token) return { state: 'none', expiresAt: null, renewable: false };
  const exp = decodeJwtExp(token);
  if (exp === null) return { state: 'ok', expiresAt: null, renewable: false };
  const expiresAt = new Date(exp).toISOString();
  const left = exp - now;
  if (left < minValidMs) return { state: 'expired', expiresAt, renewable: false };
  if (left < renewWindowMs) return { state: 'expiring', expiresAt, renewable: true };
  return { state: 'ok', expiresAt, renewable: false };
}

// Copy shown in the window and in notifications for a session that needs attention.
export function sessionMessage(session) {
  if (session.state === 'expired') return 'Your sign-in has expired. Sign in again to resume scheduled runs.';
  if (session.state === 'expiring') return 'Your sign-in expires soon and could not be renewed. Sign in again to keep scheduled runs going.';
  if (session.state === 'none') return 'Sign in to resume scheduled runs.';
  return null;
}

const ACTIVE_RUN = ['queued', 'running'];

// One firing of one schedule. `session` is sessionState(); `previousRunStatus` is the
// status of the run this schedule queued last (null when there was none or it is gone).
export function decideFiring({ session, workerState, previousRunStatus = null }) {
  if (session.state === 'none' || session.state === 'expired') {
    return { fire: false, reason: 'sign-in-again', message: sessionMessage(session) };
  }
  // Not paused by anyone: it is starting, or starting again after it stopped by itself. Tried again soon.
  if (workerState === 'starting' || workerState === 'crashed') {
    return { fire: false, again: true, reason: 'worker-starting', message: 'Skipped: this computer was not ready to run tests.' };
  }
  if (workerState !== 'running') {
    return { fire: false, reason: 'worker-stopped', message: 'Skipped: test runs on this computer are paused.' };
  }
  if (ACTIVE_RUN.includes(previousRunStatus)) {
    return { fire: false, reason: 'previous-run-active', message: `Skipped: the previous scheduled run is still ${previousRunStatus}.` };
  }
  return { fire: true, reason: null, message: null };
}

// Nobody answered (no network yet, the platform restarting), so nothing was started: worth another try.
// An answer that says no (a plan, a deleted test) is final.
export function couldNotReach(err) {
  return err?.status === undefined || [502, 503, 504].includes(err.status);
}

// A schedule that keeps being skipped for the same reason says so once, not every interval.
export function shouldNotify(previous, next) {
  if (next.state !== 'skipped') return true;
  return !previous || previous.state !== next.state || previous.reason !== next.reason;
}

// What to say before the app quits: schedules only run while it is open. null when there
// is nothing to warn about (no schedule that would have fired).
export function quitWarning(schedules) {
  const n = (Array.isArray(schedules) ? schedules : []).filter(s => s && s.enabled && s.sessionId).length;
  if (!n) return null;
  return `${n === 1 ? 'Your scheduled test' : `Your ${n} scheduled tests`} will not run while Replayable is closed. Closing the window instead keeps Replayable running.`;
}
