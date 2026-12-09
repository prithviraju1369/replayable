// The scaling signal: how much cloud work is waiting and running, and how many hosted
// runners are there to do it. Read by
//   GET /api/metrics/scaling     (the system key: the whole picture, runner by runner)
//   GET /api/metrics/prometheus  (the totals, as qa_hosted_* lines)
//   an auto-scaler of your own can follow the same numbers.
//
// The one number an auto-scaler follows is `backlogPerRunner` with the target
// `slotsPerRunner`: when every live runner is exactly full the two are equal; more work
// than that and the group grows, less and it shrinks. Work an organization cannot start
// yet because of the per-workspace limit (CLOUD_RUNS_AT_ONCE) is NOT demand: a hundred queued
// runs of a workspace allowed two at once need two slots, not a hundred.
import { query } from '../db/connection.js';
import { capabilities } from '../lib/capabilities.js';
import { WORKER_ONLINE_SECONDS, waitsForCloudSql } from './jobService.js';

export const deps = { query: (...a) => query(...a) };

// Slots one runner offers (its WORKER_CONCURRENCY). Only used to turn demand into a number
// of runners when no runner is online to say what it really has.
export function slotsPerRunnerSetting(env = process.env) {
  const n = parseInt(env.SCALING_SLOTS_PER_RUNNER ?? '', 10);
  return Number.isInteger(n) && n >= 1 ? n : 2;
}

// Pure: rows → the signal. `orgs`: [{ queued, running, agentQueued, agentRunning }],
// `workers`: the live hosted worker rows (one per slot), `cap`: runs at once per workspace (null = none).
export function computeSignal({ orgs = [], workers = [], cap: perOrg = null, oldestJobWaitSeconds = 0, oldestAgentWaitSeconds = 0, slotsPerRunner = 2, now = new Date() }) {
  let queued = 0, running = 0, runnable = 0, agentQueued = 0, agentRunning = 0, testDemand = 0, agentDemand = 0;
  for (const o of orgs) {
    const q = Number(o.queued) || 0, r = Number(o.running) || 0, aq = Number(o.agentQueued) || 0, ar = Number(o.agentRunning) || 0;
    queued += q; running += r; agentQueued += aq; agentRunning += ar;
    const cap = perOrg ?? Infinity;                            // null = no limit
    const inFlight = r + ar;
    const allowed = Math.max(cap, inFlight);                   // what is running already counts, whatever the cap says now
    const total = Math.min(q + r + aq + ar, allowed);
    const agentPart = Math.min(aq + ar, total);                // an agent run and a test run share the organization's limit
    const testPart = total - agentPart;
    agentDemand += agentPart; testDemand += testPart;
    runnable += Math.max(0, testPart - r);
  }
  // Runners: every slot registers as its own worker and names its runner.
  const byRunner = new Map();
  for (const w of workers) {
    const c = w.capabilities || {};
    const name = c.runner || w.hostname || w.name;
    const r = byRunner.get(name) || { name, slots: 0, busy: 0, draining: false, evidence: c.evidence || 'shared', agentSlots: Number(c.agentSlots) || 0 };
    r.slots += 1; r.busy += Number(w.active_jobs) || 0; r.draining = r.draining || c.draining === true;
    byRunner.set(name, r);
  }
  const list = [...byRunner.values()].sort((a, b) => a.name.localeCompare(b.name));
  const live = list.filter(r => !r.draining);
  const slots = live.reduce((n, r) => n + r.slots, 0);
  const agentSlots = live.reduce((n, r) => n + r.agentSlots, 0);
  const perRunner = live.length ? slots / live.length : slotsPerRunner;
  const agentPerRunner = live.length && agentSlots ? agentSlots / live.length : 1;
  // Test runs and agent runs use different slots of a runner, so the pool needs enough
  // runners for whichever asks for more. Expressed in test slots, to be compared with them.
  const demandSlots = Math.max(testDemand, agentDemand * perRunner / agentPerRunner);
  const round = (n) => Math.round(n * 1000) / 1000;
  return {
    at: now.toISOString(),
    jobs: { queued, runnable, running, oldestWaitSeconds: queued ? Number(oldestJobWaitSeconds) || 0 : 0 },
    agent: { queued: agentQueued, running: agentRunning, oldestWaitSeconds: agentQueued ? Number(oldestAgentWaitSeconds) || 0 : 0 },
    runners: { live: live.length, draining: list.length - live.length, slots, busySlots: live.reduce((n, r) => n + r.busy, 0), agentSlots, list },
    slotsPerRunner: round(perRunner),
    demandSlots: round(demandSlots),
    desiredRunners: Math.max(0, Math.ceil(demandSlots / perRunner - 1e-9)),
    backlogPerRunner: round(demandSlots / Math.max(live.length, 1)),
  };
}

export async function collectScalingSignal({ env = process.env } = {}) {
  const [jobs, agent, workers] = await Promise.all([
    deps.query(
      `SELECT o.id AS org_id,
              COUNT(*) FILTER (WHERE j.status = 'queued')::int AS queued,
              COUNT(*) FILTER (WHERE j.status IN ('leased','running'))::int AS running,
              COALESCE(EXTRACT(EPOCH FROM (NOW() - MIN(j.created_at) FILTER (WHERE j.status = 'queued'))), 0)::int AS oldest_s
       FROM jobs j JOIN organizations o ON o.id = j.org_id LEFT JOIN workers w ON w.id = j.worker_id
       WHERE (j.status = 'queued' AND ${waitsForCloudSql('j')})
          OR (j.status IN ('leased','running') AND w.id IS NOT NULL AND w.org_id IS NULL)
       GROUP BY o.id`),
    deps.query(
      `SELECT a.org_id,
              COUNT(*) FILTER (WHERE a.status = 'queued')::int AS queued,
              COUNT(*) FILTER (WHERE a.status = 'running')::int AS running,
              COALESCE(EXTRACT(EPOCH FROM (NOW() - MIN(a.created_at) FILTER (WHERE a.status = 'queued'))), 0)::int AS oldest_s
       FROM agent_cloud_runs a JOIN organizations o ON o.id = a.org_id
       WHERE a.status IN ('queued','running') GROUP BY a.org_id`),
    deps.query(
      `SELECT w.id, w.name, w.hostname, w.capabilities,
              (SELECT COUNT(*)::int FROM jobs j WHERE j.worker_id = w.id AND j.status IN ('leased','running')) AS active_jobs
       FROM workers w WHERE w.org_id IS NULL AND w.kind = 'hosted' AND w.last_seen_at > NOW() - make_interval(secs => $1)`, [WORKER_ONLINE_SECONDS]),
  ]);
  const orgs = new Map();
  for (const r of jobs.rows) orgs.set(r.org_id, { queued: r.queued, running: r.running, agentQueued: 0, agentRunning: 0 });
  for (const r of agent.rows) {
    const o = orgs.get(r.org_id) || { queued: 0, running: 0, agentQueued: 0, agentRunning: 0 };
    o.agentQueued = r.queued; o.agentRunning = r.running; orgs.set(r.org_id, o);
  }
  return computeSignal({
    orgs: [...orgs.values()], workers: workers.rows, cap: capabilities().caps.concurrentHostedRuns,
    oldestJobWaitSeconds: Math.max(0, ...jobs.rows.map(r => r.oldest_s)),
    oldestAgentWaitSeconds: Math.max(0, ...agent.rows.map(r => r.oldest_s)),
    slotsPerRunner: slotsPerRunnerSetting(env),
  });
}

// The totals as Prometheus lines (no runner names).
export function scalingPrometheusLines(s) {
  return [
    ['qa_hosted_jobs_queued', s.jobs.queued], ['qa_hosted_jobs_runnable', s.jobs.runnable], ['qa_hosted_jobs_running', s.jobs.running],
    ['qa_hosted_jobs_oldest_wait_seconds', s.jobs.oldestWaitSeconds],
    ['qa_agent_cloud_runs_queued', s.agent.queued], ['qa_agent_cloud_runs_running', s.agent.running], ['qa_agent_cloud_oldest_wait_seconds', s.agent.oldestWaitSeconds],
    ['qa_hosted_runners_live', s.runners.live], ['qa_hosted_runners_draining', s.runners.draining],
    ['qa_hosted_runner_slots', s.runners.slots], ['qa_hosted_runner_slots_busy', s.runners.busySlots],
    ['qa_hosted_demand_slots', s.demandSlots], ['qa_hosted_desired_runners', s.desiredRunners], ['qa_hosted_backlog_per_runner', s.backlogPerRunner],
  ].map(([k, v]) => `${k} ${v}`);
}
