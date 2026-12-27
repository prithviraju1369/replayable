// Worker protocol. Callers are either an organization `worker` API key (local,
// desktop, CI workers) or the RUNNER_KEY system credential (hosted pool).
//   POST /workers/register            → { worker }
//   POST /workers/:id/heartbeat { draining? } → { ok }   (draining: it takes no more jobs)
//   POST /workers/:id/deregister      → { ok }  the worker is gone for good (409 while it holds a job)
//   POST /workers/jobs/:jobId/release → { job } hands a job in flight back to the queue (needs the fence)
//   POST /workers/:id/lease { runId?, pinnedOnly? } → { job } or 204 when nothing is queued (job.attempts = this attempt)
//   POST /workers/jobs/:jobId/start   → { job }
//   POST /workers/jobs/:jobId/heartbeat
//   POST /workers/jobs/:jobId/screenshots/:filename  (raw image body) → { url, key }
//   POST /workers/jobs/:jobId/complete { status, error? }
//   GET  /workers                     (dashboard) → the org's workers with online flag, whose each is (`mine`)
//   POST /workers/claim { workerKey, hostname }  (the desktop app, signed in as a person) this computer is that person's;
//                                     `workerKey` is the key the computer registered with, the proof that it is this one
//   PUT  /workers/:id { shared }      (its person, an owner or an admin) whether it takes teammates' runs
// Job calls carry X-Job-Id / X-Job-Attempt (the attempt the lease handed out); a job that
// has moved on answers 409 { code: 'STALE_ATTEMPT' } and the worker must stop.
import * as handoverService from '../services/handoverService.js';
import { query } from '../db/connection.js';
import { Router } from 'express';
import express from 'express';
import * as jobs from '../services/jobService.js';
import * as storage from '../services/storageService.js';
import * as usageService from '../services/usageService.js';
import { requesterOf } from '../lib/runRoute.js';
import { screenshotsFor } from '../lib/evidence.js';

const router = Router();

function isWorkerCredential(req) {
  if (req.auth?.type === 'system' || req.auth?.type === 'legacy') return true;
  return req.auth?.type === 'apikey' && (req.auth.kind === 'worker' || req.auth.kind === 'ci');
}

function requireWorkerCredential(req, res, next) {
  if (!isWorkerCredential(req)) return res.status(403).json({ ok: false, error: 'A worker API key (or the runner key) is required' });
  return next();
}

async function loadOwnedWorker(req, res, workerId) {
  const worker = await jobs.getWorker(workerId);
  if (!worker) { res.status(404).json({ ok: false, error: 'Worker not found' }); return null; }
  const expectedOrg = req.auth.type === 'system' ? null : req.orgId;
  if ((worker.org_id || null) !== expectedOrg) { res.status(404).json({ ok: false, error: 'Worker not found' }); return null; }
  return worker;
}

function stale(res, error = 'This job attempt is no longer current') {
  res.status(409).json({ ok: false, code: jobs.STALE_ATTEMPT, error });
  return null;
}

// Loads the job and, when the worker sent a fence, refuses a stale attempt. `req.jobAttempt`
// is the attempt to check again atomically in the UPDATE (null for workers without a fence).
async function loadOwnedJob(req, res, jobId) {
  const job = await jobs.getJob(jobId);
  if (!job) { res.status(404).json({ ok: false, error: 'Job not found' }); return null; }
  if (req.auth.type !== 'system' && job.org_id !== req.orgId) { res.status(404).json({ ok: false, error: 'Job not found' }); return null; }
  const fence = jobs.fenceFromHeaders(req.headers);
  req.jobAttempt = null;
  if (fence) {
    if (fence.invalid || fence.jobId !== job.id) { res.status(400).json({ ok: false, error: 'X-Job-Id / X-Job-Attempt do not match this job' }); return null; }
    if (!jobs.isCurrentAttempt(job, { attempt: fence.attempt })) return stale(res);
    req.jobAttempt = fence.attempt;
  }
  return job;
}

router.get('/', async (req, res) => {
  try {
    if (!req.orgId) return res.json({ ok: true, workers: [] });
    const me = requesterOf(req.auth);
    res.json({ ok: true, workers: (await jobs.listWorkers(req.orgId)).map(w => ({ ...w, mine: !!me && w.user_id === me })) });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

// Only a person signed in has a computer of their own (an organization key names nobody),
// and only the computer's own worker key says which computer (jobService.claimWorker).
// Answers the same whether anything matched or not.
router.post('/claim', async (req, res) => {
  try {
    if (req.auth?.type !== 'user' || !req.orgId) return res.status(403).json({ ok: false, error: 'Sign in to say whose computer this is' });
    if (typeof req.body?.workerKey !== 'string' || !req.body.workerKey) return res.status(400).json({ ok: false, error: 'workerKey (the key this computer registered with) is required' });
    const claimed = await jobs.claimWorker({ orgId: req.orgId, userId: req.auth.userId, workerKey: req.body.workerKey, hostname: req.body?.hostname });
    res.json({ ok: true, claimed: claimed.length });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

router.put('/:id', async (req, res) => {
  try {
    if (req.auth?.type !== 'user' || !req.orgId) return res.status(403).json({ ok: false, error: 'Sign in to change a computer' });
    const { shared, keepScreenshotsLocal } = req.body || {};
    if (shared !== undefined && typeof shared !== 'boolean') return res.status(400).json({ ok: false, error: 'shared must be true or false' });
    if (keepScreenshotsLocal !== undefined && typeof keepScreenshotsLocal !== 'boolean') return res.status(400).json({ ok: false, error: 'keepScreenshotsLocal must be true or false' });
    if (shared === undefined && keepScreenshotsLocal === undefined) return res.status(400).json({ ok: false, error: 'shared must be true or false' });
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) return res.status(404).json({ ok: false, error: 'Worker not found' });
    const worker = await jobs.getWorker(req.params.id);
    if (!worker || worker.org_id !== req.orgId) return res.status(404).json({ ok: false, error: 'Worker not found' });
    const mine = worker.user_id && worker.user_id === req.auth.userId;
    if (!mine && !['owner', 'admin'].includes(req.auth.role)) return res.status(403).json({ ok: false, error: 'Only the person whose computer this is, an owner or an admin can change this' });
    res.json({ ok: true, worker: await jobs.setWorkerSettings(req.orgId, worker.id, { shared, keepScreenshotsLocal }) });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

router.post('/register', requireWorkerCredential, async (req, res) => {
  try {
    const { name, kind, hostname, version, capabilities, workerId } = req.body || {};
    const hosted = req.auth.type === 'system';
    const worker = await jobs.registerWorker({
      orgId: hosted ? null : req.orgId,
      apiKeyId: req.auth.keyId || null,
      // Only our own cloud is "hosted": a workspace's computer cannot call itself that.
      kind: hosted ? 'hosted' : (!kind || kind === 'hosted' ? 'local' : kind),
      name: name || hostname || 'worker',
      hostname, version, capabilities: capabilities || {},
      workerId: workerId || null,
    });
    if (!hosted) await jobs.touchWorker(worker.id, jobs.publicAddressOf(req.ip)).catch(() => {});
    res.status(201).json({ ok: true, worker, leaseSeconds: jobs.LEASE_SECONDS });
  } catch (err) {
    res.status(err.code === 'BAD_INPUT' ? 400 : 500).json({ ok: false, error: err.message });
  }
});

router.post('/:id/heartbeat', requireWorkerCredential, async (req, res) => {
  try {
    const worker = await loadOwnedWorker(req, res, req.params.id);
    if (!worker) return;
    if (req.body?.draining === true) await jobs.markWorkerDraining(worker.id);
    else await jobs.touchWorker(worker.id, worker.org_id ? jobs.publicAddressOf(req.ip) : null);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

router.post('/:id/deregister', requireWorkerCredential, async (req, res) => {
  try {
    const worker = await loadOwnedWorker(req, res, req.params.id);
    if (!worker) return;
    if (!(await jobs.deregisterWorker(worker.id))) return res.status(409).json({ ok: false, code: 'WORKER_BUSY', error: 'This worker still holds a job; complete or release it first' });
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

router.post('/:id/lease', requireWorkerCredential, async (req, res) => {
  try {
    const worker = await loadOwnedWorker(req, res, req.params.id);
    if (!worker) return;
    await jobs.touchWorker(worker.id);
    const runId = req.body?.runId || null;
    if (runId && !/^[0-9a-f-]{36}$/i.test(String(runId))) return res.status(400).json({ ok: false, error: 'runId must be a run id' });
    // `pinnedOnly`: only a job held for this computer (a pipeline running its own batch here).
    const job = await jobs.leaseNext(worker, { runId, pinnedOnly: req.body?.pinnedOnly === true });
    if (!job) return res.status(204).end();
    // Helpers and batch order (services/handoverService.js): a run that the next one starts
    // from is told to hand on; a run that starts from another gets that run's handover, here,
    // in the answer only (never stored in the job).
    {
      const { rows: [r] } = await query('SELECT hand_on, handover_from FROM runs WHERE id = $1', [job.run_id]);
      if (r?.hand_on) job.payload = { ...job.payload, handOn: true };
      if (r?.handover_from) {
        const handover = await handoverService.handoverFor(job.run_id);
        if (handover) job.payload = { ...job.payload, handover };
      }
    }
    // Where this run's screenshots go (lib/evidence.js): online by default where the server
    // has online screenshots, while the organization can keep another picture; always
    // online for a run whose asker is not at this computer (a teammate's run, or the same
    // person's run started inside the desktop app on ANOTHER computer, `from_computer`:
    // served from this computer's own localhost they would be out of reach); never from a
    // computer set to keep its screenshots to itself. A worker from before 1.1.21 ignores
    // the word and keeps them as it always did.
    // The job is leased by now: a setting or a storage count that cannot be read must not
    // lose it, only the word.
    // By name: the computer the run was started on may be one the platform has never seen.
    if (worker.org_id) {
      const startedElsewhere = !!job.from_computer && String(job.from_computer).toLowerCase() !== String(worker.name || '').toLowerCase();
      const askerElsewhere = !!worker.user_id && (job.requested_by !== worker.user_id || startedElsewhere);
      const cloudEvidence = true;
      const keepLocal = worker.keep_screenshots_local === true;
      // Asked only when it decides something: the default case, kept online.
      const storageFull = cloudEvidence && !keepLocal && !askerElsewhere ? await usageService.storageFull(worker.org_id).catch(() => false) : false;
      const where = screenshotsFor({ cloudEvidence, keepLocal, askerElsewhere, storageFull });
      if (where) job.evidence = where;
    }
    res.json({ ok: true, job });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

router.post('/jobs/:jobId/start', requireWorkerCredential, async (req, res) => {
  try {
    const job = await loadOwnedJob(req, res, req.params.jobId);
    if (!job) return;
    const updated = await jobs.markRunning(job.id, job.worker_id, req.jobAttempt);
    if (!updated) return stale(res, 'Job is not leased');
    res.json({ ok: true, job: updated });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

router.post('/jobs/:jobId/heartbeat', requireWorkerCredential, async (req, res) => {
  try {
    const job = await loadOwnedJob(req, res, req.params.jobId);
    if (!job) return;
    const hb = await jobs.heartbeat(job.id, job.worker_id, req.jobAttempt);
    if (!hb) return stale(res, 'Job is no longer leased to this worker');
    res.json({ ok: true, status: hb.status });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

// Cloud evidence upload: raw PNG body. Returns the URL the result row should carry.
router.post('/jobs/:jobId/screenshots/:filename', requireWorkerCredential, express.raw({ type: ['image/png', 'image/jpeg', 'application/octet-stream'], limit: '15mb' }), async (req, res) => {
  try {
    const job = await loadOwnedJob(req, res, req.params.jobId);
    if (!job) return;
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).json({ ok: false, error: 'Empty image body' });
    // Evidence is a PNG or JPEG, by name and by content: this file is later served from the
    // platform's own origin, where an .html or .svg upload would run as a page.
    const b = req.body;
    const isPng = b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
    const isJpeg = b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    if (!/^[A-Za-z0-9._-]{1,120}\.(png|jpe?g)$/i.test(req.params.filename) || !(isPng || isJpeg)) return res.status(400).json({ ok: false, error: 'Evidence must be a PNG or JPEG image' });
    // No room left: the picture is not kept and the step says so (never a failed run).
    if (req.auth.type !== 'system' && await usageService.storageFull(job.org_id)) return res.status(402).json({ ok: false, code: usageService.STORAGE_FULL, error: 'The screenshot storage of this workspace is full, so this picture is not kept' });
    const { key, url } = await storage.putScreenshot(job.run_id, req.params.filename, req.body, isPng ? 'image/png' : 'image/jpeg');
    // The hosted pool's own pictures (system credential: a runner with no disk in common
    // with the backend) are not the organization's uploaded evidence: they are not counted
    // against its storage, exactly like the pictures a runner leaves on the shared disk.
    if (req.auth.type !== 'system') usageService.record(job.org_id, 'evidence_bytes', req.body.length, { runId: job.run_id }).catch(() => {});
    res.status(201).json({ ok: true, key, url });
  } catch (err) { res.status(400).json({ ok: false, error: err.message }); }
});

// The worker is being stopped and gives the job back. Only the attempt that holds the lease
// may do this, so the fence is required here (every other job call merely accepts it).
router.post('/jobs/:jobId/release', requireWorkerCredential, async (req, res) => {
  try {
    const job = await loadOwnedJob(req, res, req.params.jobId);
    if (!job) return;
    if (req.jobAttempt == null) return res.status(400).json({ ok: false, error: 'X-Job-Id and X-Job-Attempt are required to release a job' });
    const released = await jobs.release(job.id, job.worker_id, req.jobAttempt);
    if (!released) return stale(res, 'Job is not leased');
    res.json({ ok: true, job: { id: released.id, status: released.status, attempts: released.attempts, max_attempts: released.max_attempts } });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

router.post('/jobs/:jobId/complete', requireWorkerCredential, async (req, res) => {
  try {
    const job = await loadOwnedJob(req, res, req.params.jobId);
    if (!job) return;
    const { status, error } = req.body || {};
    const done = await jobs.complete(job.id, job.worker_id, { status, error: error || null, attempt: req.jobAttempt });
    if (!done) return stale(res, 'Job is not leased');
    res.json({ ok: true, job: done });
  } catch (err) { res.status(400).json({ ok: false, error: err.message }); }
});

export default router;
