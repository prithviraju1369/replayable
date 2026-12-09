import { Router } from 'express';
import { executeJob } from '../engine/testExecutor.js';

const router = Router();
const activeJobs = new Map();
const MAX_JOB_HISTORY = 50;

function cleanOldJobs() {
  if (activeJobs.size <= MAX_JOB_HISTORY) return;
  const entries = [...activeJobs.entries()].sort((a, b) => (a[1].startedAt || 0) - (b[1].startedAt || 0));
  while (entries.length > MAX_JOB_HISTORY) {
    const [key] = entries.shift();
    if (activeJobs.get(key)?.status !== 'running') activeJobs.delete(key);
    else break;
  }
}

router.post('/', async (req, res) => {
  const job = req.body;
  const jobId = job.runId;

  activeJobs.set(jobId, { status: 'running', startedAt: new Date() });

  executeJob(job)
    .then(() => {
      activeJobs.set(jobId, { status: 'completed', completedAt: new Date() });
      cleanOldJobs();
    })
    .catch((err) => {
      activeJobs.set(jobId, { status: 'failed', error: err.message });
      cleanOldJobs();
    });

  res.status(202).json({ ok: true, jobId, status: 'accepted' });
});

router.get('/:id/status', (req, res) => {
  const job = activeJobs.get(req.params.id);
  if (!job) return res.status(404).json({ ok: false, error: 'Job not found' });
  res.json({ ok: true, ...job });
});

export default router;
