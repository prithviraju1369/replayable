// Replay speed: `stepDelayMs` on a run is a pause after each step so a person can watch it.
// It exists only where the time is the person's own: a run on the organization's own
// computer (the desktop app, the command-line runner) and "Run in this browser". A cloud
// run or a BrowserStack session would only burn paid minutes waiting, so the request is
// refused there rather than quietly run at full speed, and dispatchRun leaves the field
// out of any job that is not bound for a local worker.
export const MAX_STEP_DELAY_MS = 5000;

const refusal = (code, message) => Object.assign(new Error(message), { status: 400, code });

// The value of a request → whole milliseconds 0..5000 (0 = normal speed). Absent, null and
// '' are 0. Anything else that is not a whole number in range is a 400, never clamped: a
// caller that asked for 60 s a step should hear that it cannot have it.
export function requireStepDelay(value) {
  if (value === undefined || value === null || value === '') return 0;
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value.trim()) : NaN;
  if (!Number.isInteger(n) || n < 0 || n > MAX_STEP_DELAY_MS) {
    throw refusal('STEP_DELAY_INVALID', `stepDelayMs must be a whole number of milliseconds from 0 to ${MAX_STEP_DELAY_MS}`);
  }
  return n;
}

// Where a slowed run may execute. `execution` is what the request asked for: 'auto' may
// resolve to the cloud, so only an explicit 'local' (or 'browser') is accepted.
export function requireStepDelayTarget(stepDelayMs, { execution, grid = false, engines = false } = {}) {
  if (!stepDelayMs) return;
  if (grid) throw refusal('STEP_DELAY_LOCAL_ONLY', 'A slowed-down run is for your own computer; a BrowserStack session cannot be slowed down.');
  if (engines) throw refusal('STEP_DELAY_LOCAL_ONLY', 'A slowed-down run is for your own computer; Firefox and WebKit run in the cloud.');
  if (execution !== 'local' && execution !== 'browser') {
    throw refusal('STEP_DELAY_LOCAL_ONLY', 'A slowed-down run is for a computer of your own: send execution "local", or run it in your browser. Cloud runs always go at normal speed.');
  }
}

// What goes into a job: the delay only when the job can be taken by nothing but the
// organization's own workers and drives no BrowserStack session.
export function jobStepDelay(stepDelayMs, { kindRequired, grid = null } = {}) {
  const n = Number(stepDelayMs);
  if (!Number.isInteger(n) || n <= 0 || kindRequired !== 'local' || grid) return 0;
  return Math.min(n, MAX_STEP_DELAY_MS);
}
