// How one hosted runner process is set up, and how it stops. Kept apart from index.js so
// it can be tested without starting a server.
import fs from 'fs';
import os from 'os';
import path from 'path';

// Settings of a hosted runner, all from the environment:
//   WORKER_CONCURRENCY     test runs at once on THIS runner (default 2). The pool's total
//                          capacity is the sum over the runners that are online; nothing
//                          else limits it (each organization's own limit is its plan's).
//   RUNNER_EVIDENCE        shared (default: pictures are written to the SCREENSHOTS_DIR the
//                          backend also mounts, today's single-server deployment) or upload
//                          (pictures go through the API; the runner needs BACKEND_URL and
//                          RUNNER_KEY and nothing else of ours).
//   RUNNER_NAME            how the runner is named in the pool (default: the host name).
//   DRAIN_TIMEOUT_SECONDS  how long a stopping runner lets its runs finish before handing
//                          them back (default 600 with upload, 8 with shared: Docker gives
//                          a container 10 seconds before it kills it).
//   WORKER_POLL_MS         pause between two looks at an empty queue (default 2000).
//   AGENT_CLOUD            off = this runner takes no AI agent runs. AGENT_CLOUD_SLOTS (1).
export function runnerSettings(env = process.env) {
  const int = (v, d, min = 0) => { const n = parseInt(v ?? '', 10); return Number.isInteger(n) && n >= min ? n : d; };
  const evidence = String(env.RUNNER_EVIDENCE || 'shared').toLowerCase() === 'upload' ? 'upload' : 'shared';
  return {
    evidence,
    slots: int(env.WORKER_CONCURRENCY, 2, 1),
    name: String(env.RUNNER_NAME || env.HOSTNAME || os.hostname() || 'hosted-runner').slice(0, 200),
    drainSeconds: int(env.DRAIN_TIMEOUT_SECONDS, evidence === 'upload' ? 600 : 8, 0),
    pollMs: int(env.WORKER_POLL_MS, 2000, 100),
    agentCloud: env.AGENT_CLOUD !== 'off',
    agentSlots: int(env.AGENT_CLOUD_SLOTS, 1, 1),
  };
}

export function privateScreenshotsDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'replayable-runner-shots-'));
}

// The stop sequence. `stop` / `handBack` are AbortControllers the loops listen to,
// `whenIdle()` resolves when no loop holds work any more.
//   first call  → stop.abort(), onDrainStart(), wait for idle or `drainMs`
//   drainMs up, or a second call → handBack.abort()
//   idle        → exit(0); never idle `giveUpMs` after the hand-back → exit(1)
export function createShutdown({ drainMs, stop, handBack, whenIdle, onDrainStart = () => {}, exit, log = console, setTimer = setTimeout, giveUpMs = 45000 }) {
  let calls = 0;
  const giveBack = (why) => {
    if (handBack.signal.aborted) return;
    log.log(`[runner] ${why}: handing unfinished work back to the queue`);
    handBack.abort();
    const t = setTimer(() => { log.error('[runner] could not finish stopping in time; exiting. Leases still held expire by themselves and the queue takes the jobs then.'); exit(1); }, giveUpMs);
    t?.unref?.();
  };
  return function shutdown(signalName = 'signal') {
    calls += 1;
    if (calls > 1) { giveBack(`${signalName} again`); return; }
    log.log(`[runner] ${signalName}: taking no new work; runs in progress have ${Math.round(drainMs / 1000)}s to finish`);
    stop.abort();
    try { onDrainStart(); } catch { /* a notice only */ }
    if (drainMs <= 0) giveBack('no drain time is set');
    else { const t = setTimer(() => giveBack('drain time is up'), drainMs); t?.unref?.(); }
    Promise.resolve(whenIdle()).then(() => { log.log('[runner] stopped cleanly'); exit(0); });
  };
}
