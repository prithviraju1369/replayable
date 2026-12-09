// Operational metrics for alerting: queue depth, worker availability, run outcomes.
// GET /api/metrics (JSON) and GET /api/metrics/prometheus (text exposition).
// Reachable with the RUNNER_KEY system credential or an owner/admin of any org.
// GET /api/metrics/scaling (the system key only): the scaling signal, runner by runner
// (services/scalingService.js); its totals are also qa_hosted_* lines in /prometheus.
import { Router } from 'express';
import { query } from '../db/connection.js';
import { collectScalingSignal, scalingPrometheusLines } from '../services/scalingService.js';

const router = Router();

function allowed(req) {
  return req.auth?.type === 'system' || req.auth?.type === 'legacy' || (req.auth?.type === 'user' && ['owner', 'admin'].includes(req.auth.role));
}

export async function collectMetrics() {
  const [q, w, r, oldest] = await Promise.all([
    query(`SELECT status, COUNT(*)::int AS n FROM jobs WHERE created_at > NOW() - interval '7 days' GROUP BY status`),
    query(`SELECT kind, COUNT(*)::int AS n, COUNT(*) FILTER (WHERE last_seen_at > NOW() - interval '60 seconds')::int AS online FROM workers GROUP BY kind`),
    query(`SELECT status, COUNT(*)::int AS n FROM runs WHERE started_at > NOW() - interval '24 hours' OR (started_at IS NULL AND status = 'queued') GROUP BY status`),
    query(`SELECT EXTRACT(EPOCH FROM (NOW() - MIN(created_at)))::int AS age_s FROM jobs WHERE status = 'queued'`),
  ]);
  const jobs = Object.fromEntries(q.rows.map(x => [x.status, x.n]));
  const workers = Object.fromEntries(w.rows.map(x => [x.kind, { total: x.n, online: x.online }]));
  const runs24h = Object.fromEntries(r.rows.map(x => [x.status, x.n]));
  return {
    at: new Date().toISOString(),
    jobs: { queued: jobs.queued || 0, leased: jobs.leased || 0, running: jobs.running || 0, failed7d: jobs.failed || 0, completed7d: jobs.completed || 0, oldestQueuedSeconds: oldest.rows[0]?.age_s || 0 },
    workers,
    runs24h,
  };
}

export function toPrometheus(m) {
  const lines = [];
  const g = (name, value, labels = {}) => {
    const l = Object.entries(labels).map(([k, v]) => `${k}="${v}"`).join(',');
    lines.push(`${name}${l ? `{${l}}` : ''} ${value}`);
  };
  g('qa_jobs_queued', m.jobs.queued); g('qa_jobs_leased', m.jobs.leased); g('qa_jobs_running', m.jobs.running);
  g('qa_jobs_failed_7d', m.jobs.failed7d); g('qa_jobs_completed_7d', m.jobs.completed7d); g('qa_jobs_oldest_queued_seconds', m.jobs.oldestQueuedSeconds);
  for (const [kind, v] of Object.entries(m.workers)) { g('qa_workers_total', v.total, { kind }); g('qa_workers_online', v.online, { kind }); }
  for (const [status, n] of Object.entries(m.runs24h)) g('qa_runs_24h', n, { status });
  return lines.join('\n') + '\n';
}

router.get('/', async (req, res) => {
  if (!allowed(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  try { res.json({ ok: true, metrics: await collectMetrics() }); } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

router.get('/prometheus', async (req, res) => {
  if (!allowed(req)) return res.status(403).send('forbidden\n');
  try {
    const [m, scaling] = await Promise.all([collectMetrics(), collectScalingSignal()]);
    res.type('text/plain').send(toPrometheus(m) + scalingPrometheusLines(scaling).join('\n') + '\n');
  } catch (err) { res.status(500).send(`error ${err.message}\n`); }
});

router.get('/scaling', async (req, res) => {
  if (req.auth?.type !== 'system') return res.status(403).json({ ok: false, error: 'Forbidden' });
  try { res.set('Cache-Control', 'no-store').json({ ok: true, scaling: await collectScalingSignal() }); } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

export default router;
