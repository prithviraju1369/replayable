// Local / CI worker: runs the real runner engine on this machine for one organization.
//
//   qa-runner worker --worker-key qa_worker_… [--api-url http://localhost:5001]
//                    [--name "Pritu's laptop"] [--kind local|desktop|ci]
//                    [--evidence device|cloud] [--serve-port 4711] [--headed]
//
// evidence=device (Free): screenshots stay in ~/.replayable/screenshots and are served
//   to the dashboard over http://localhost:<serve-port>; nothing is uploaded.
// evidence=cloud (paid): each screenshot is uploaded to the platform after the step.
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import { makeUploadReporter } from '@replayable/runner/src/evidence.js';

export function evidenceDir() {
  return process.env.QA_SCREENSHOTS_DIR || path.join(os.homedir(), '.replayable', 'screenshots');
}

// Tiny static server for device evidence. Loopback only; the dashboard page in the
// user's browser loads images from it directly.
export function startEvidenceServer(dir, port, log = console) {
  const server = http.createServer((req, res) => {
    // Any web page the user visits can send requests here. A malformed one must get a 404,
    // not take the worker (and the run in progress) down with an uncaught exception.
    try {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; return res.end(); }
      let rel;
      try { rel = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, ''); } catch { res.statusCode = 404; return res.end('not found'); }
      if (!/^[0-9a-f-]{36}\/[A-Za-z0-9._-]+\.(png|jpe?g)$/i.test(rel)) { res.statusCode = 404; return res.end('not found'); }
      const file = path.join(dir, rel);
      if (!file.startsWith(dir + path.sep) || !fs.existsSync(file)) { res.statusCode = 404; return res.end('not found'); }
      res.setHeader('Content-Type', /\.png$/i.test(file) ? 'image/png' : 'image/jpeg');
      const stream = fs.createReadStream(file);
      stream.on('error', () => { if (!res.headersSent) res.statusCode = 404; res.end(); });
      stream.pipe(res);
    } catch { try { res.statusCode = 500; res.end(); } catch { /* socket gone */ } }
  });
  server.on('clientError', (_err, socket) => { try { socket.destroy(); } catch { /* already closed */ } });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(port, '127.0.0.1', () => { log.log(`[worker] serving device evidence from ${dir} at http://localhost:${port}`); resolve(server); });
  });
}

// Reporter for the engine: sends step results with the worker key and rewrites the
// screenshot reference depending on the evidence mode. The cloud upload is the runner
// package's (`@replayable/runner/src/evidence.js`), shared with the hosted runners that
// have no disk in common with the backend.
export function makeReporter({ api, jobId, evidence, servePort, dir, log = console }) {
  const onDevice = (runId, filename) => ({ screenshotStorage: 'device', screenshotUrl: `http://localhost:${servePort}/${runId}/${filename}` });
  if (evidence === 'cloud') {
    return makeUploadReporter({
      api, jobId, dir, storage: 'cloud', log,
      onUploadFailed: (err, { runId, filename }) => {
        log.error(`[worker] screenshot upload failed (${err.message}); keeping it on device`);
        return onDevice(runId, filename);
      },
    });
  }
  return {
    async stepResult(runId, result) {
      const out = { ...result };
      if (result.screenshotPath) Object.assign(out, onDevice(runId, path.basename(result.screenshotPath)));
      await api.stepResult(runId, out);
    },
    runStatus(runId, status, extra = null) { return api.runStatus(runId, status, extra); },
    // The run's network log goes to the server with the results, whatever the evidence
    // mode: it is text like the results, and the run page's Network tab reads it there.
    networkLog(runId, networkLog) { return api.networkLog(runId, networkLog); },
    // What the next run starts from (engine/handover.js): straight to the server.
    handover(runId, handover) { return api.handover(runId, handover); },
  };
}

// Where the pictures of one job go. The platform says it with the job (backend
// lib/evidence.js): `evidence: 'cloud'` on a plan that keeps screenshots online (the
// default there, and always for a run whose asker is not at this computer: served from
// this computer's own localhost they would be out of that person's reach). Without a
// word: what this worker was started with.
export function evidenceForJob(job, own) {
  // 'device' (from this version on): the computer is set, on the platform, to keep its
  // screenshots to itself, whatever this worker was started with.
  return job?.evidence === 'cloud' ? 'cloud' : job?.evidence === 'device' ? 'device' : own;
}

// `loop`: more for the worker loop (runner worker.js startWorkerLoop): how `run-batch --here`
// takes only its own batch's runs (`leaseOptions`), learns its worker (`onWorker`) and stops
// (`signal`, `handBackSignal`). `serve: false`: no screenshot server (a pipeline's machine
// is gone by the time anyone looks).
export async function runWorker({ apiUrl, workerKey, name, kind = 'local', evidence = 'device', servePort = 4711, headed = false, proxyUrl = null, installBrowsers = false, log = console, serve = true, loop = {} }) {
  if (!workerKey) throw new Error('A worker API key is required (--worker-key or QA_WORKER_KEY). Create one under Settings → API keys with kind "worker".');
  if (!['device', 'cloud'].includes(evidence)) throw new Error('--evidence must be device or cloud');
  const dir = evidenceDir();
  fs.mkdirSync(dir, { recursive: true });
  process.env.SCREENSHOTS_DIR = dir;            // the engine writes here
  if (headed) process.env.HEADLESS = 'false';
  if (proxyUrl) { process.env.QA_PROXY_URL = proxyUrl; log.log(`[worker] browser traffic via proxy ${proxyUrl.replace(/\/\/[^@]*@/, '//***@')}`); }

  // Import after SCREENSHOTS_DIR is set — the engine reads it at module load.
  const { executeJob } = await import('@replayable/runner/src/engine/testExecutor.js');
  const { startWorkerLoop, looksFor } = await import('@replayable/runner/src/worker.js');
  const { installedEngines, isEngineInstalled, downloadEngine } = await import('@replayable/runner/src/engine/localEngines.js');
  const { engineCapabilities, prepareEngine } = await import('./engines.js');
  // Where "Firefox is not installed on this computer" sends the person (browserDownload.js installHint).
  process.env.QA_BROWSER_INSTALL_HINT = kind === 'desktop' ? 'desktop' : 'cli';

  if (evidence === 'device' && serve) await startEvidenceServer(dir, servePort, log);

  return startWorkerLoop({
    ...loop,
    apiUrl, token: workerKey, kind, name, log,
    // Read again between jobs: a browser installed while the worker runs is offered at once.
    // `jobEvidence`: this worker uploads the pictures of a job that says so (evidenceForJob).
    capabilities: () => ({ evidence, jobEvidence: true, headed, ...engineCapabilities({ installed: installedEngines(), installOnDemand: installBrowsers }) }),
    // `api` is bound to this job (attempt fencing) and `signal` aborts when its lease is lost.
    execute: async (job, api, { signal } = {}) => {
      const reporter = makeReporter({ api, jobId: job.id, evidence: evidenceForJob(job, evidence), servePort, dir, log });
      // Firefox or WebKit that is not here yet: fetched now when this worker may, with the
      // job's lease kept alive by the loop's heartbeat while it downloads.
      await prepareEngine(job.payload, { installOnDemand: installBrowsers, isInstalled: isEngineInstalled, download: downloadEngine, reporter, log, signal });
      return executeJob({ ...job.payload, callbackUrl: apiUrl }, { reporter, signal, looks: looksFor(api, job) });
    },
  });
}
