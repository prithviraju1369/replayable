// Ctrl+C or SIGTERM (a pipeline cancelled, the desktop app pausing or quitting) while a test runs here.
// Playwright would close its browsers at that moment, and every step left would "fail" because its
// browser was gone. So the browsers are left alone, the test is ended by us, and the platform is told.
//   `stop`      no new test
//   `handBack`  the test in progress ends now and goes back to the queue
// A second signal, or `limitMs` without an end (the platform cannot be reached), leaves at once: under
// the 5 seconds the desktop app waits.
export function stopGently({ limitMs = 4000, exitCode = 0, env = process.env, on = (name, fn) => process.on(name, fn), exit = (c) => process.exit(c), setTimer = setTimeout } = {}) {
  env.RUNNER_GRACEFUL_STOP = '1';
  const stop = new AbortController(), handBack = new AbortController();
  let asked = false;
  const onSignal = () => {
    if (asked) { exit(exitCode); return; }
    asked = true;
    stop.abort(); handBack.abort();
    setTimer(() => exit(exitCode), limitMs)?.unref?.();
  };
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) on(name, onSignal);
  return { stop, handBack };
}
