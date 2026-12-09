// When the dashboard cannot be loaded (the connection dropped, or the service is restarting
// for a few seconds during an update), the app keeps trying by itself: quickly at first,
// then every half minute, for as long as the "Can't reach Replayable" page is showing.
// The person can still press "Try again", which starts the quick tries over.
export const DELAYS_MS = [3000, 5000, 10000, 15000, 30000];
export const delayFor = (attempt) => DELAYS_MS[Math.min(Math.max(0, attempt), DELAYS_MS.length - 1)];

export function createReconnect({ load, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let attempt = 0, timer = null;
  const cancel = () => { if (timer) { clearTimer(timer); timer = null; } };
  return {
    get attempt() { return attempt; },
    get waiting() { return timer != null; },
    // The load failed: try again after the next delay (one timer at a time).
    failed() {
      cancel();
      const wait = delayFor(attempt);
      attempt += 1;
      timer = setTimer(() => { timer = null; load(); }, wait);
      timer?.unref?.();
      return wait;
    },
    // The dashboard is showing again, or the person asked for a try: start over.
    reset() { cancel(); attempt = 0; },
    cancel,
  };
}
