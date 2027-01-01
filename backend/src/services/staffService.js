// Numbers for the admin page: every organization at once, read only. Nothing here returns
// what a customer recorded (steps, values, screenshots, secrets): only who signed up, how
// much they use the product, whether the service is healthy, and what they wrote to support.
import { inviteOnly } from '../lib/access.js';
import { waitingCount } from './accessService.js';
import { query } from '../db/connection.js';
import { collectMetrics } from '../routes/metrics.js';
import { waitsForCloudSql } from './jobService.js';

export const deps = { query: (...a) => query(...a), collectMetrics: (...a) => collectMetrics(...a) };

const DAYS = 30;
const RUN_ORG = `runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id`;

// One row per day for the last 30 days (UTC), days without anything included as zero.
const daily = (inner) => `
  SELECT to_char(d.day, 'YYYY-MM-DD') AS day, ${inner.cols}
  FROM generate_series((NOW() AT TIME ZONE 'UTC')::date - ${DAYS - 1}, (NOW() AT TIME ZONE 'UTC')::date, interval '1 day') AS d(day)
  LEFT JOIN ${inner.from} ON (${inner.at} AT TIME ZONE 'UTC')::date = d.day::date
  GROUP BY d.day ORDER BY d.day`;

export async function overview() {
  const q = (sql, params) => deps.query(sql, params).then(r => r.rows);
  const [totals, signups, runsDaily, runs24h, mail, undelivered, mailFailures, support, supportCount, failedRuns, stuck, cloudQueue, agentCloud, orgs, people, metrics] = await Promise.all([
    q(`SELECT (SELECT COUNT(*) FROM users)::int AS users,
              (SELECT COUNT(*) FROM users WHERE email_verified_at IS NULL)::int AS users_unverified,
              (SELECT COUNT(*) FROM users WHERE created_at > NOW() - interval '24 hours')::int AS users_24h,
              (SELECT COUNT(*) FROM users WHERE created_at > NOW() - interval '7 days')::int AS users_7d,
              (SELECT COUNT(*) FROM users WHERE created_at > NOW() - interval '30 days')::int AS users_30d,
              (SELECT COUNT(*) FROM users WHERE last_login_at > NOW() - interval '7 days')::int AS users_signed_in_7d,
              (SELECT COUNT(*) FROM organizations)::int AS orgs,
              (SELECT COUNT(DISTINCT p.org_id) FROM ${RUN_ORG} WHERE r.started_at > NOW() - interval '7 days')::int AS orgs_active_7d,
              (SELECT COUNT(*) FROM sessions WHERE created_at > NOW() - interval '7 days')::int AS recordings_7d,
              (SELECT COUNT(*) FROM sessions)::int AS recordings,
              (SELECT COUNT(*) FROM runs WHERE started_at > NOW() - interval '7 days')::int AS runs_7d,
              (SELECT COALESCE(SUM(quantity), 0) FROM usage_events WHERE kind = 'hosted_minutes' AND occurred_at >= date_trunc('month', NOW()))::float AS hosted_minutes_month`),
    q(daily({ cols: 'COUNT(u.id)::int AS n', from: 'users u', at: 'u.created_at' })),
    q(daily({
      cols: `COUNT(r.id) FILTER (WHERE r.status = 'completed')::int AS passed, COUNT(r.id) FILTER (WHERE r.status = 'failed')::int AS failed, COUNT(r.id) FILTER (WHERE r.status NOT IN ('completed', 'failed'))::int AS other`,
      from: 'runs r', at: 'r.started_at',
    })),
    q(`SELECT status, COUNT(*)::int AS n FROM runs WHERE started_at > NOW() - interval '24 hours' OR (started_at IS NULL AND status = 'queued') GROUP BY status`),
    q(`SELECT status, COUNT(*)::int AS n FROM email_outbox WHERE created_at > NOW() - interval '7 days' GROUP BY status`),
    q(`SELECT COUNT(*) FILTER (WHERE e.created_at > NOW() - interval '7 days')::int AS n,
              COUNT(DISTINCT lower(e.to_email)) FILTER (WHERE e.kind = 'verify' AND e.created_at > NOW() - interval '60 days'
                AND EXISTS (SELECT 1 FROM users u WHERE u.email = lower(e.to_email) AND u.email_verified_at IS NULL))::int AS waiting,
              COUNT(*) FILTER (WHERE e.kind = 'support-new' AND e.created_at > NOW() - interval '7 days')::int AS support
         FROM email_outbox e WHERE e.delivery = ANY('{bounced,suppressed,failed,complained,canceled}')`),
    q(`SELECT e.id, e.to_email, e.kind, e.subject, e.error, e.delivery, e.created_at,
              -- a confirmation that never came: is the account still waiting for it
              (e.kind = 'verify' AND EXISTS (SELECT 1 FROM users u WHERE u.email = lower(e.to_email) AND u.email_verified_at IS NULL)) AS waiting
         FROM email_outbox e WHERE e.status = 'failed' OR e.delivery = ANY('{bounced,suppressed,failed,complained,canceled}') ORDER BY e.created_at DESC LIMIT 20`),
    // What people asked of you: an account to be deleted, a message sent through the API.
    q(`SELECT sr.id, sr.user_email, sr.subject, sr.message, sr.page_url, sr.status, sr.created_at, sr.notified_at, o.name AS org_name
       FROM support_requests sr LEFT JOIN organizations o ON o.id = sr.org_id ORDER BY sr.created_at DESC LIMIT 50`),
    q(`SELECT COUNT(*) FILTER (WHERE created_at > NOW() - interval '7 days')::int AS last_7d,
              COUNT(*) FILTER (WHERE notified_at IS NULL AND created_at > NOW() - interval '7 days')::int AS not_emailed, COUNT(*)::int AS total FROM support_requests`),
    q(`SELECT r.id, r.started_at, r.completed_at, r.execution, LEFT(r.failure_reason, 300) AS failure_reason, o.name AS org_name
       FROM ${RUN_ORG} JOIN organizations o ON o.id = p.org_id
       WHERE r.status = 'failed' AND r.started_at > NOW() - interval '7 days' ORDER BY r.started_at DESC LIMIT 25`),
    q(`SELECT COUNT(*)::int AS n FROM runs WHERE status = 'running' AND started_at < NOW() - interval '1 hour'`),
    // Only runs waiting for OUR runners can be late through our fault: a run queued for a
    // customer's own computer waits until that computer is on.
    q(`SELECT COUNT(*)::int AS n, COALESCE(EXTRACT(EPOCH FROM (NOW() - MIN(created_at))), 0)::int AS oldest_s FROM jobs WHERE status = 'queued' AND ${waitsForCloudSql('jobs')}`),
    // The AI agent in the cloud has its own waiting line (agent_cloud_runs).
    q(`SELECT COUNT(*) FILTER (WHERE status = 'queued')::int AS queued, COUNT(*) FILTER (WHERE status = 'running')::int AS running,
              COALESCE(EXTRACT(EPOCH FROM (NOW() - MIN(created_at) FILTER (WHERE status = 'queued'))), 0)::int AS oldest_s,
              COUNT(*) FILTER (WHERE created_at > NOW() - interval '24 hours')::int AS last_24h,
              COUNT(*) FILTER (WHERE ended = 'ERROR' AND created_at > NOW() - interval '24 hours')::int AS errors_24h
       FROM agent_cloud_runs`).catch(() => [{ queued: 0, running: 0, oldest_s: 0, last_24h: 0, errors_24h: 0 }]),
    q(`SELECT o.id, o.name, o.slug, o.created_at,
              (SELECT u.email FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = o.id AND m.role = 'owner' ORDER BY m.created_at LIMIT 1) AS owner_email,
              (SELECT COUNT(*) FROM memberships m WHERE m.org_id = o.id)::int AS members,
              (SELECT COUNT(*) FROM projects p WHERE p.org_id = o.id)::int AS projects,
              (SELECT COUNT(*) FROM sessions s JOIN projects p ON p.id = s.project_id WHERE p.org_id = o.id)::int AS recordings,
              (SELECT COUNT(*) FROM ${RUN_ORG} WHERE p.org_id = o.id AND r.started_at > NOW() - interval '7 days')::int AS runs_7d,
              (SELECT COUNT(*) FROM ${RUN_ORG} WHERE p.org_id = o.id AND r.status = 'failed' AND r.started_at > NOW() - interval '7 days')::int AS failed_7d,
              (SELECT MAX(r.started_at) FROM ${RUN_ORG} WHERE p.org_id = o.id) AS last_run_at,
              (SELECT COUNT(*) FROM workers w WHERE w.org_id = o.id AND w.last_seen_at > NOW() - interval '60 seconds')::int AS workers_online
       FROM organizations o ORDER BY o.created_at DESC LIMIT 500`),
    q(`SELECT u.id, u.email, u.name, u.created_at, u.last_login_at, u.email_verified_at IS NOT NULL AS verified,
              CASE WHEN u.password_hash IS NOT NULL THEN 'password' ELSE 'invited' END AS method,
              (SELECT o.name FROM memberships m JOIN organizations o ON o.id = m.org_id WHERE m.user_id = u.id ORDER BY m.created_at LIMIT 1) AS org_name
       FROM users u ORDER BY u.created_at DESC LIMIT 25`),
    deps.collectMetrics(),
  ]);

  const byStatus = (rows) => Object.fromEntries(rows.map(r => [r.status, r.n]));
  const m = metrics;
  const hosted = m.workers?.hosted || { total: 0, online: 0 };
  const email = byStatus(mail);
  // Things that need a person, worst first. An empty list is the "all good" state.
  const attention = [];
  const asking = inviteOnly() ? await waitingCount() : 0;
  if (asking) attention.push({ level: 'warning', text: `${asking} ${asking === 1 ? 'person waits' : 'people wait'} for access: decide under “Access” below` });
  const cloud = { queued: cloudQueue[0].n, oldestSeconds: cloudQueue[0].oldest_s };
  if (cloud.queued > 0 && cloud.oldestSeconds > 600) attention.push({ level: 'danger', text: `${cloud.queued} cloud run${cloud.queued === 1 ? '' : 's'} waiting, the oldest for ${Math.round(cloud.oldestSeconds / 60)} minutes` });
  const ac = agentCloud[0];
  if (ac.queued > 0 && ac.oldest_s > 90) attention.push({ level: 'danger', text: `${ac.queued} AI agent run${ac.queued === 1 ? '' : 's'} waiting for a cloud runner for over a minute` });
  if (ac.errors_24h > 0) attention.push({ level: 'warning', text: `${ac.errors_24h} cloud AI agent run${ac.errors_24h === 1 ? '' : 's'} ended with an error in the last 24 hours` });
  if (!hosted.online) attention.push({ level: 'danger', text: 'No cloud runner is online: cloud runs will wait in the queue' });
  if (stuck[0].n) attention.push({ level: 'warning', text: `${stuck[0].n} run${stuck[0].n === 1 ? ' has' : 's have'} been running for over an hour` });
  if (email.failed) attention.push({ level: 'warning', text: `${email.failed} email${email.failed === 1 ? '' : 's'} failed to send in the last 7 days` });
  if (undelivered[0].n) attention.push({ level: 'warning', text: `${undelivered[0].n} email${undelivered[0].n === 1 ? ' was' : 's were'} not delivered in the last 7 days` });
  if (undelivered[0].waiting) attention.push({ level: 'warning', text: `${undelivered[0].waiting} ${undelivered[0].waiting === 1 ? 'person' : 'people'} signed up and never got the confirmation email` });

  if (undelivered[0].support) attention.push({ level: 'danger', text: 'A request was emailed to SUPPORT_EMAIL and did not arrive: check that mailbox' });
  if (supportCount[0].not_emailed) attention.push({ level: 'warning', text: `${supportCount[0].not_emailed} ${supportCount[0].not_emailed === 1 ? 'request' : 'requests'} came in this week and nobody was emailed: see “Requests” below` });

  return {
    at: new Date().toISOString(),
    attention,
    totals: totals[0],
    signupsDaily: signups,
    runsDaily,
    health: { cloudQueue: cloud, agentCloud: { queued: ac.queued, running: ac.running, last24h: ac.last_24h, errors24h: ac.errors_24h }, jobs: m.jobs, workers: m.workers, runs24h: byStatus(runs24h), stuckRuns: stuck[0].n, email: { sent: email.sent || 0, failed: email.failed || 0, logged: email.logged || 0 } },
    support: { ...supportCount[0], requests: support },
    failedRuns,
    emailFailures: mailFailures,
    organizations: orgs,
    people,
  };
}
