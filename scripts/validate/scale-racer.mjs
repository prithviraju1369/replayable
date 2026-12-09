// One "runner process" of the lease race in scale.mjs: the real worker loop of the hosted
// pool (runner/src/worker.js) with the browser replaced by a short pause, so that many
// processes hit the queue as fast as they can. Ends when the queue has been empty for a while.
import { startWorkerLoop } from '../../runner/src/worker.js';

const API = process.env.RACER_API, KEY = process.env.RUNNER_KEY, NAME = process.env.RACER_NAME || 'racer', LOOPS = Number(process.env.RACER_LOOPS || 4);
const stop = new AbortController();
let done = 0, stale = 0, lastWork = Date.now();
const quiet = { log() {}, error(m) { if (/abandoned|no longer leased/.test(String(m))) stale += 1; } };
const loops = Array.from({ length: LOOPS }, (_, i) => startWorkerLoop({
  apiUrl: API, token: KEY, kind: 'hosted', name: `${NAME}-${i + 1}`, pollMs: 60, log: quiet,
  capabilities: { runner: NAME, slots: LOOPS, slot: i + 1, evidence: 'upload' },
  signal: stop.signal, deregisterOnExit: true,
  execute: async (job, api) => {
    lastWork = Date.now();
    await api.runStatus(job.run_id, 'running');
    await new Promise(r => setTimeout(r, 40 + Math.random() * 120));
    // No steps were run: the backend must record the run as failed, never as passed.
    await api.runStatus(job.run_id, 'failed');
    done += 1; lastWork = Date.now();
    return { failed: true };
  },
}));
const timer = setInterval(() => { if (Date.now() - lastWork > 4000) { clearInterval(timer); stop.abort(); } }, 200);
await Promise.all(loops);
console.log(`done=${done} stale=${stale}`);
process.exit(0);
