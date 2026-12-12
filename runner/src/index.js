// The hosted pool browses customer URLs from inside our network: in production no request
// may reach a private, local or metadata address (engine/egressGuard.js). Set
// EGRESS_GUARD=off only for a pool that must test sites on a private network it is meant to see.
if (process.env.NODE_ENV === 'production' && !process.env.EGRESS_GUARD) process.env.EGRESS_GUARD = 'on';
import express from 'express';
import jobRoutes from './routes/jobs.js';
import { requireRunnerAuth } from './middleware/auth.js';
import { executeJob, setMaxConcurrent } from './engine/testExecutor.js';
import { startWorkerLoop, looksFor } from './worker.js';
import { makeUploadReporter, removeRunFolder } from './evidence.js';
import { runnerSettings, privateScreenshotsDir, createShutdown } from './pool.js';

const settings = runnerSettings(process.env);
// A runner with no disk in common with the backend keeps pictures in a folder of its own
// for the moment between taking and uploading them.
if (settings.evidence === 'upload' && !process.env.SCREENSHOTS_DIR) process.env.SCREENSHOTS_DIR = privateScreenshotsDir();
// Browsers at once in this process = this runner's slots (never below the engine's own 2,
// which the legacy push endpoint relies on).
setMaxConcurrent(Math.max(2, settings.slots));

const app = express();
const port = parseInt(process.env.RUNNER_PORT || '4000');

app.use(express.json({ limit: '50mb' }));

const state = { draining: false, busy: 0, agentBusy: 0 };
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), evidence: settings.evidence, slots: settings.slots, busy: state.busy, agentBusy: state.agentBusy, draining: state.draining });
});

// Legacy push endpoint (EXECUTION_MODE=push on the backend). It reports pictures by leaving
// them on the shared disk, so a runner without that disk does not offer it.
if (settings.evidence === 'shared') app.use('/jobs', requireRunnerAuth, jobRoutes);

const server = app.listen(port, () => {
  console.log(`Runner service on port ${port}`);
});

// Hosted pool: when BACKEND_URL is set, this runner also pulls jobs from the queue.
// Several instances can run side by side; each leases its own jobs.
const backendUrl = process.env.BACKEND_URL;
if (backendUrl && process.env.RUNNER_KEY) {
  // Browsers must outlive the stop signal: the runs in them are finished or handed back first.
  process.env.RUNNER_GRACEFUL_STOP = '1';
  const stop = new AbortController();       // take nothing new
  const handBack = new AbortController();   // give back what is still going
  const workers = new Map();                // worker id → api, for the "draining" notice
  console.log(`[runner] "${settings.name}": ${settings.slots} test slot(s), pictures ${settings.evidence === 'upload' ? 'uploaded through the API' : 'on the disk shared with the backend'}${settings.agentCloud ? `, ${settings.agentSlots} AI agent slot(s)` : ''}`);

  const loops = [];
  for (let i = 0; i < settings.slots; i++) {
    loops.push(startWorkerLoop({
      apiUrl: backendUrl,
      token: process.env.RUNNER_KEY,
      kind: 'hosted',
      name: `${settings.name}-${i + 1}`,
      pollMs: settings.pollMs,
      // What the platform's scaling signal reads: which runner this slot belongs to.
      capabilities: { runner: settings.name, slots: settings.slots, slot: i + 1, evidence: settings.evidence, agentSlots: settings.agentCloud ? settings.agentSlots : 0 },
      signal: stop.signal, handBackSignal: handBack.signal, deregisterOnExit: true,
      onWorker: (worker, api) => { workers.set(worker.id, api); },
      // Report through the job-bound API (attempt fencing, retries) instead of the legacy
      // RUNNER_KEY reporter, and stop when the lease is lost.
      execute: async (job, api, { signal } = {}) => {
        state.busy += 1;
        try {
          const reporter = settings.evidence === 'upload'
            ? makeUploadReporter({ api, jobId: job.id, dir: process.env.SCREENSHOTS_DIR, storage: 'runner', removeLocal: true, tries: 3 })
            : { stepResult: api.stepResult, runStatus: api.runStatus, networkLog: api.networkLog, handover: api.handover };
          // The cloud never pauses between steps (replay speed is for a person's own computer).
          return await executeJob({ ...job.payload, callbackUrl: job.payload.callbackUrl || backendUrl }, { reporter, signal, allowStepDelay: false, looks: looksFor(api, job) });
        } finally {
          state.busy -= 1;
          if (settings.evidence === 'upload') removeRunFolder(process.env.SCREENSHOTS_DIR, job.payload?.runId || job.run_id);
        }
      },
    }).catch(err => console.error('[worker] loop exited:', err.message)));
  }
  // The AI agent for people in a browser tab (agent/cloud.js). Off with AGENT_CLOUD=off.
  if (settings.agentCloud) {
    loops.push(import('./agent/cloud.js').then(({ startCloudAgentLoop }) => startCloudAgentLoop({
      backendUrl, runnerKey: process.env.RUNNER_KEY, name: settings.name,
      slots: settings.agentSlots, stopSignal: stop.signal, handBackSignal: handBack.signal,
      onBusy: (n) => { state.agentBusy = n; },
    })).catch(err => console.error('[agent] cloud loop exited:', err.message)));
  }

  // Told to stop (SIGTERM from Docker, a scale-in, a spot notice; Ctrl-C in development):
  // lease nothing more, let what is running finish for up to DRAIN_TIMEOUT_SECONDS, hand
  // the rest back to the queue, remove this runner's rows, exit. A second signal skips the
  // wait and hands back at once.
  const shutdown = createShutdown({
    drainMs: settings.drainSeconds * 1000,
    stop, handBack,
    whenIdle: () => Promise.allSettled(loops),
    onDrainStart: () => {
      state.draining = true;
      for (const [id, api] of workers) api.heartbeatWorker(id, { draining: true }).catch(() => {});
    },
    exit: (code) => { server.close(); process.exit(code); },
  });
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
} else {
  console.log('Hosted worker loop disabled (set BACKEND_URL and RUNNER_KEY to pull jobs from the queue)');
}
