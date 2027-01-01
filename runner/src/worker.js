// Shared worker loop: register, lease, execute, complete. Used by the hosted runner
// (RUNNER_KEY, no org) and by the CLI / desktop worker (organization worker key).
//
//   startWorkerLoop({ apiUrl, token, kind, name, execute, pollMs, onJob })
//
// `execute(job, api, { signal })` runs the job and resolves when done (throws on failure).
// `api` is bound to the job (attempt fencing headers on every call) and `signal` aborts
// when the lease is lost; pass both on to `executeJob(payload, { reporter, signal })`.
// While it runs, the loop heartbeats the lease so the backend does not requeue it.
import os from 'os';

// The desktop app's own version when the app starts this worker (the platform then knows how old a computer's engine is).
const VERSION = /^\d+\.\d+\.\d+$/.test(process.env.QA_APP_VERSION || '') ? process.env.QA_APP_VERSION : '1.0.0';

export const STALE_ATTEMPT = 'STALE_ATTEMPT';

// Results and the run status are what the run page is built from: a transient failure
// (network error, 429, 5xx) is retried with backoff before the error is given to the
// engine, instead of a step silently going missing.
const REPORT_TRIES = 4;
const REPORT_BACKOFF_MS = 500;
// Nobody answers (no connection, the platform restarting): asked again for this long, a little less
// than a job's lease lasts (120 s). Longer than a release of the platform takes; after it the job is
// another computer's anyway.
export const AWAY_FOR_MS = 75_000;
const AWAY_BACKOFF_MAX_MS = 8000;
const isAway = (err) => err.status === undefined || [429, 502, 503, 504].includes(err.status);

function isTransient(err) {
  return err.code !== STALE_ATTEMPT && (err.status === undefined || err.status === 429 || err.status >= 500);
}

// "fetch failed" says nothing: the reason (no such address, refused, timed out, a certificate not
// trusted) is in its cause, and with several addresses in the causes of that.
export function unreachable(err, base) {
  const c = err?.cause;
  if (!c || err.status !== undefined) return err;
  const why = [c.code, ...(c.errors?.length ? c.errors.map((e) => e.message) : [c.message])].filter(Boolean);
  return Object.assign(new Error(`could not reach ${base} (${[...new Set(why)].join(': ') || 'no answer'})`), { cause: c });
}

// Errors carry `status` (HTTP, undefined for a network failure) and `code` (the backend's
// machine-readable code, e.g. STALE_ATTEMPT when this job attempt no longer holds the lease).
export function createApi(apiUrl, token, fetchImpl = fetch, { retryBaseMs = REPORT_BACKOFF_MS, tries = REPORT_TRIES, sleepImpl = sleep, awayForMs = AWAY_FOR_MS } = {}) {
  const base = apiUrl.replace(/\/$/, '');
  async function call(method, path, body, extraHeaders = {}) {
    const res = await fetchImpl(`${base}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...extraHeaders },
      body: body === undefined ? undefined : (Buffer.isBuffer(body) ? body : JSON.stringify(body)),
    }).catch((err) => { throw unreachable(err, base); });
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      throw Object.assign(new Error(data.error || `${method} ${path} → ${res.status}`), { status: res.status, code: data.code });
    }
    return data;
  }
  async function callWithRetry(method, path, body, extraHeaders) {
    const since = Date.now(); let waited = 0;
    for (let attempt = 1; ; attempt++) {
      try { return await call(method, path, body, extraHeaders); }
      catch (err) {
        if (!isTransient(err)) throw Object.assign(err, { triedBefore: attempt > 1 });
        if (isAway(err) ? Math.max(waited, Date.now() - since) >= awayForMs : attempt >= tries) throw err;
        const wait = Math.min(retryBaseMs * 2 ** (attempt - 1), AWAY_BACKOFF_MAX_MS);
        waited += wait;
        await sleepImpl(wait);
      }
    }
  }
  // `fence` = the X-Job-Id / X-Job-Attempt headers of the job in flight (see forJob).
  const build = (fence = {}) => ({
    register: (worker) => call('POST', '/workers/register', worker),
    // `{ draining: true }` tells the platform this worker takes no more jobs (it is being
    // stopped), so it is no longer counted as capacity.
    heartbeatWorker: (workerId, body) => call('POST', `/workers/${workerId}/heartbeat`, body),
    // Removes the worker's row when it stops for good (refused while it still holds a job).
    deregister: (workerId) => call('POST', `/workers/${workerId}/deregister`),
    // `runId` leases that run's job only (the one-shot CLI); without it, the oldest eligible job.
    // `pinnedOnly`: only a job held for this worker (`replayable-runner run-batch --here`).
    lease: (workerId, { runId = null, pinnedOnly = false } = {}) => call('POST', `/workers/${workerId}/lease`, runId || pinnedOnly ? { ...(runId ? { runId } : {}), ...(pinnedOnly ? { pinnedOnly: true } : {}) } : undefined),
    start: (jobId) => callWithRetry('POST', `/workers/jobs/${jobId}/start`, undefined, fence),
    heartbeatJob: (jobId) => call('POST', `/workers/jobs/${jobId}/heartbeat`, undefined, fence),
    // Told a second time because the first answer got lost, the platform says the job is not ours any
    // more: it is over, which is what was asked.
    complete: (jobId, status, error) => callWithRetry('POST', `/workers/jobs/${jobId}/complete`, { status, error }, fence)
      .catch((err) => { if (err.code === STALE_ATTEMPT && err.triedBefore) return null; throw err; }),
    // Hands a job in flight back to the queue (this worker is being stopped): another
    // worker takes it as a new attempt, and this attempt's fence stops matching.
    release: (jobId, reason) => call('POST', `/workers/jobs/${jobId}/release`, { reason }, fence),
    uploadScreenshot: (jobId, filename, buffer, contentType = 'image/png') =>
      call('POST', `/workers/jobs/${jobId}/screenshots/${filename}`, buffer, { ...fence, 'Content-Type': contentType }),
    stepResult: (runId, result) => callWithRetry('PUT', `/runs/${runId}/results`, { result }, fence),
    runStatus: (runId, status, extra = null) => callWithRetry('PUT', `/runs/${runId}/status`, { status, ...(extra || {}) }, fence),
    // What the next run starts from (engine/handover.js): sent once, before the run says it passed.
    handover: (runId, handover) => callWithRetry('PUT', `/runs/${runId}/handover`, { handover }, fence),
    // Evidence, sent once at the end of a run; the engine goes on without it if it fails.
    networkLog: (runId, log) => call('PUT', `/runs/${runId}/network-log`, { log }, fence),
    // "Looks the same as last time": the accepted picture of a step of this run (a PNG, or
    // null when there is none yet), and the picture this run took.
    lookFor: async (runId, actionId, where = {}) => {
      const out = await call('GET', `/runs/${runId}/looks/${actionId}?engine=${encodeURIComponent(where.engine || '')}&platform=${encodeURIComponent(where.platform || '')}&headed=${where.headed ? '1' : '0'}`, undefined, fence);
      return out?.look?.png ? Buffer.from(out.look.png, 'base64') : null;
    },
    offerLook: (runId, actionId, sequence, png, where = {}) => call('PUT', `/runs/${runId}/looks/${actionId}`, { sequence, engine: where.engine, platform: where.platform, headed: !!where.headed, png: Buffer.from(png).toString('base64') }, fence),
  });
  const api = build();
  // The same API bound to one leased job: every job-scoped call names the attempt the
  // lease handed out, so the backend can refuse it (409 STALE_ATTEMPT) once the lease has
  // expired and the job has gone to another attempt. Use this for everything a job does.
  api.forJob = (job) => {
    const fenced = build(job?.id && job.attempts != null ? { 'X-Job-Id': String(job.id), 'X-Job-Attempt': String(job.attempts) } : {});
    fenced.forJob = api.forJob;
    return fenced;
  };
  return api;
}

// Where the engine finds accepted pictures for a job (engine/looksSame.js `context.looks`).
// A computer set, on the platform, to keep its screenshots to itself (`job.evidence ===
// 'device'`) hands no picture over, so nothing is compared there and the step says so.
export function looksFor(jobApi, job) {
  if (job?.evidence === 'device') return { unavailable: 'local' };
  return {
    get: (runId, actionId, where) => jobApi.lookFor(runId, actionId, where),
    offer: (runId, actionId, sequence, png, where) => jobApi.offerLook(runId, actionId, sequence, png, where),
  };
}

// How often a computer asks whether its run is still wanted. A run a person stopped closes its
// browser at the next answer (or the next step's result, whichever comes first), so this is how long
// a slow step can go on after Stop.
export const HEARTBEAT_MS = 5000;

// Heartbeats the job's lease until `stop()`. When the backend answers STALE_ATTEMPT the
// job is no longer ours: the returned signal aborts, and the engine stops the step in progress
// at once (testExecutor.js withinLimit).
export function startJobHeartbeat(jobApi, job, { heartbeatMs = HEARTBEAT_MS, log = console } = {}) {
  const controller = new AbortController();
  const state = { stale: false };
  const timer = setInterval(() => {
    jobApi.heartbeatJob(job.id).catch((e) => {
      if (e.code === STALE_ATTEMPT) {
        if (!state.stale) log.error(`[worker] job ${job.id} is no longer leased to this attempt (its run was stopped, or handed to another attempt); ending it`);
        state.stale = true;
        controller.abort();
      } else {
        log.error(`[worker] heartbeat failed: ${e.message}`);
      }
    });
  }, heartbeatMs);
  return { signal: controller.signal, isStale: () => state.stale, stop: () => clearInterval(timer) };
}

// Aborts when any of the given signals does.
export function anySignal(signals) {
  const controller = new AbortController();
  for (const s of signals) {
    if (!s) continue;
    if (s.aborted) { controller.abort(); break; }
    s.addEventListener('abort', () => controller.abort(), { once: true });
  }
  return controller.signal;
}

// Stopping, in two steps (a hosted runner told to go away: runner/src/index.js):
//   `signal`         aborts → no new lease; the job in flight is finished as usual.
//   `handBackSignal` aborts → the job in flight is stopped at once, in the step in progress
//                    (testExecutor.js withinLimit), and handed
//                    back to the queue (`release`), for another worker to run from the start.
//   `deregisterOnExit` → the worker's row is removed when the loop ends.
// The loop resolves once it holds no job.
export async function startWorkerLoop({ apiUrl, token, kind = 'local', name, execute, pollMs = 2000, heartbeatMs = HEARTBEAT_MS, log = console, fetchImpl = fetch, signal, handBackSignal = null, deregisterOnExit = false, onWorker = null, capabilities = {}, leaseOptions = {}, stopWhenRefused = false, giveUpAfterMs = 60000 }) {
  const api = createApi(apiUrl, token, fetchImpl);
  let stopped = false;
  let wake = null;                                   // ends the idle sleep at once on stop
  const onStop = () => { stopped = true; wake?.(); };
  if (signal?.aborted) stopped = true;
  signal?.addEventListener?.('abort', onStop);
  const idle = (ms) => new Promise(r => { const t = setTimeout(() => { wake = null; r(); }, ms); wake = () => { clearTimeout(t); wake = null; r(); }; });

  // Registration is retried until it succeeds: the backend may be restarting when the
  // worker starts, and a worker that gave up here would leave the queue unserved for good.
  // `stopWhenRefused` (a pipeline's own computer, `run-batch --here`): the server answered and said no
  // (a wrong or revoked key, a plan without it). Asking again changes nothing, and the build would hang.
  // The same when it cannot be reached for a minute (longer than a release of the platform takes).
  // `capabilities` may be a function: what a computer can do changes while the worker runs
  // (a browser engine is installed or removed), and the platform is told when it does.
  const currentCapabilities = () => { try { return (typeof capabilities === 'function' ? capabilities() : capabilities) || {}; } catch { return {}; } };
  let worker = null;
  let registeredCapabilities = null;
  const register = async () => {
    const since = Date.now();
    for (let attempt = 0; !stopped; attempt++) {
      try {
        const caps = currentCapabilities();
        const registration = await api.register({ name: name || os.hostname(), kind, hostname: os.hostname(), version: VERSION, capabilities: caps, workerId: worker?.id || null });
        worker = registration.worker;
        registeredCapabilities = JSON.stringify(caps);
        log.log(`[worker] registered as ${worker.kind} "${worker.name}" (${worker.id})${worker.org_id ? '' : ' in the hosted pool'}`);
        onWorker?.(worker, api);
        return worker;
      } catch (err) {
        if (stopWhenRefused && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) throw err;
        if (stopWhenRefused && Date.now() - since >= giveUpAfterMs) throw err;
        const wait = Math.min(pollMs * 2 ** Math.min(attempt, 4), 30000);
        log.error(`[worker] registration failed: ${err.message}; retrying in ${Math.round(wait / 1000)}s`);
        await idle(wait);
      }
    }
    return null;
  };
  if (!(await register())) return null;

  while (!stopped) {
    // Between jobs only, and one try: the next round tries again, leasing goes on meanwhile.
    if (typeof capabilities === 'function') {
      const caps = currentCapabilities();
      if (JSON.stringify(caps) !== registeredCapabilities) {
        try {
          await api.register({ name: name || os.hostname(), kind, hostname: os.hostname(), version: VERSION, capabilities: caps, workerId: worker.id });
          registeredCapabilities = JSON.stringify(caps);
          log.log(`[worker] told the platform what this computer can run now${Array.isArray(caps.engines) ? ` (${caps.engines.join(', ') || 'no browser'})` : ''}`);
        } catch (err) { log.error(`[worker] could not update what this computer can run: ${err.message}`); }
      }
    }
    let leased = null;
    try {
      leased = await api.lease(worker.id, leaseOptions);
    } catch (err) {
      log.error(`[worker] lease failed: ${err.message}`);
      // The backend no longer knows this worker (database reset, row swept): register again.
      if (/Worker not found|404/.test(err.message)) { if (!(await register())) break; continue; }
      await idle(Math.min(pollMs * 5, 30000));
      continue;
    }
    if (!leased) { await idle(pollMs); continue; }

    const job = leased.job;
    log.log(`[worker] leased job ${job.id} (run ${job.run_id}, attempt ${job.attempts ?? '?'})`);
    const jobApi = api.forJob(job);
    const handBack = async (why) => {
      try { await jobApi.release(job.id, why); log.log(`[worker] job ${job.id} handed back to the queue (${why})`); }
      catch (err) { log.error(`[worker] job ${job.id} could not be handed back (${err.message}); its lease will expire and the queue takes it then`); }
    };
    // Leased in the instant the stop arrived and there is no time to run it: straight back.
    if (handBackSignal?.aborted) { await handBack('the runner is stopping'); continue; }
    const hb = startJobHeartbeat(jobApi, job, { heartbeatMs, log });
    try {
      await jobApi.start(job.id);
      const outcome = await execute(job, jobApi, { signal: handBackSignal ? anySignal([hb.signal, handBackSignal]) : hb.signal });
      // A stale attempt must not touch the job again: it belongs to whoever leased it next.
      if (hb.isStale()) throw Object.assign(new Error('job attempt is no longer current'), { code: STALE_ATTEMPT });
      await jobApi.complete(job.id, 'completed', null);
      log.log(`[worker] job ${job.id} completed${outcome?.failed ? ' (run had failing steps)' : ''}`);
    } catch (err) {
      if (hb.isStale()) {
        log.error(`[worker] job ${job.id} abandoned: its run was stopped, or handed to another attempt`);
      } else if (err.code === STALE_ATTEMPT && handBackSignal?.aborted) {
        // Stopped by us, not by the platform: the lease is still ours to give back.
        await handBack('the runner was stopped before the run finished');
      } else if (err.code === STALE_ATTEMPT) {
        log.error(`[worker] job ${job.id} abandoned: its run was stopped, or handed to another attempt`);
      } else {
        log.error(`[worker] job ${job.id} failed: ${err.message}`);
        await jobApi.complete(job.id, 'failed', String(err.message).slice(0, 2000)).catch(() => {});
      }
    } finally {
      hb.stop();
    }
  }
  signal?.removeEventListener?.('abort', onStop);
  if (deregisterOnExit && worker) {
    await api.deregister(worker.id).then(() => log.log(`[worker] "${worker.name}" deregistered`)).catch(err => log.error(`[worker] could not deregister "${worker.name}": ${err.message}`));
  }
  return worker;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
