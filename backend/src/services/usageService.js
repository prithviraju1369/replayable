// What each workspace uses and keeps: minutes its runs took on the server's own runners, AI
// runs, and the pictures and network logs it keeps (table run_storage). Nothing here is charged
// or limited: the numbers are for the people who run the server (Admin) and for the workspace's
// own Settings. lib/capabilities.js says what a workspace may do.
import { earlierCloudMinutes } from '../lib/runRetry.js';
import { query } from '../db/connection.js';
import { capabilities } from '../lib/capabilities.js';

/** What the workspace may do: the same for every workspace (lib/capabilities.js). */
export async function orgPlan(_orgId) {
  return { plan: capabilities() };
}

export const USAGE_KINDS = ['hosted_minutes', 'evidence_bytes', 'agent_run', 'agent_step', 'agent_tokens', 'grid_minutes'];

export async function record(orgId, kind, quantity, { runId = null, meta = {} } = {}) {
  if (!USAGE_KINDS.includes(kind)) throw new Error(`unknown usage kind ${kind}`);
  if (!orgId || !(quantity > 0)) return null;
  const { rows } = await query(
    `INSERT INTO usage_events (org_id, kind, quantity, run_id, meta) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [orgId, kind, quantity, runId, JSON.stringify(meta)]
  );
  // An uploaded picture is something we now keep for that run (the ledger row above stays
  // as the history of uploads; what is KEPT is run_storage, which also goes down).
  if (kind === 'evidence_bytes' && runId) await keepForRun(runId, { orgId, addScreenshotBytes: Number(quantity) }).catch(err => console.error('storage record failed:', err.message));
  return rows[0];
}

// ---- What the organization keeps on our side (migration 084, table run_storage) ----
// Pictures and network logs, per run. One indexed sum per organization: no walk through
// runs and no listing of the bucket. The rows go with their runs; the retention sweep
// zeroes a part when it removes only that part (releaseForRuns).
// And the pictures of whole pages, top to bottom, of "Looks the same as last time" (the
// `whole` column): the accepted ones, kept as long as their step, and what
// a run took that is not the accepted one. The first picture of a place is both, and the picture a
// person accepted is both again: each is counted once (the accepted look names the run it came
// from). Pictures of a window or of a part are not counted: they stay under the 300 MB of
// accepted pictures alone (lookService.LOOK_ORG_MAX_BYTES), as before.
export const WHOLE_PAGES_SQL = `SELECT (
    (SELECT COALESCE(SUM(l.bytes), 0) FROM step_looks l JOIN actions a ON a.id = l.action_id JOIN sessions s ON s.id = a.session_id JOIN projects p ON p.id = s.project_id
      WHERE l.whole AND p.org_id = $1)
  + (SELECT COALESCE(SUM(o.bytes), 0) FROM run_look_offers o JOIN runs r ON r.id = o.run_id JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id
      WHERE o.whole AND p.org_id = $1
        AND NOT EXISTS (SELECT 1 FROM step_looks l WHERE l.action_id = o.action_id AND l.device = o.device AND l.engine = o.engine AND l.platform = o.platform AND l.headed = o.headed AND l.from_run_id = o.run_id))
  )::float AS bytes`;
export async function storedBytes(orgId) {
  const [{ rows }, { rows: [whole] }] = await Promise.all([
    query('SELECT COALESCE(SUM(screenshot_bytes), 0)::float AS screenshots, COALESCE(SUM(network_log_bytes), 0)::float AS network_logs FROM run_storage WHERE org_id = $1', [orgId]),
    query(WHOLE_PAGES_SQL, [orgId]),
  ]);
  const screenshots = rows[0].screenshots, networkLogs = rows[0].network_logs, wholePages = Number(whole?.bytes) || 0;
  return { screenshots, networkLogs, wholePages, total: screenshots + networkLogs + wholePages };
}

// A picture of the whole page was kept (lookService.offerLook). Nothing to do: storage has no limit.
export async function keptWholePage(_orgId, _bytes) { /* counted by WHOLE_PAGES_SQL when asked */ }

// Storage has no limit in this edition: a picture is always kept. Kept as a function (and the
// STORAGE_FULL code) so the callers that once asked still read the same.
export const STORAGE_FULL = 'STORAGE_FULL';
export async function storageFull(_orgId) { return false; }

// Records what a run keeps. `addScreenshotBytes`: one more picture. `screenshotBytesAtLeast`:
// the measured size of the run's pictures (a cloud run writes them to the server's disk
// without an upload). `networkLogBytes`: the size of the run's log as stored, replacing
// what an earlier attempt left.
export async function keepForRun(runId, { orgId = null, addScreenshotBytes = 0, screenshotBytesAtLeast = null, networkLogBytes = null } = {}) {
  const org = orgId || (await query('SELECT p.org_id FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id WHERE r.id = $1', [runId])).rows[0]?.org_id;
  if (!org) return null;
  const add = Math.max(0, Math.round(Number(addScreenshotBytes) || 0));
  const least = screenshotBytesAtLeast == null ? null : Math.max(0, Math.round(Number(screenshotBytesAtLeast) || 0));
  const log = networkLogBytes == null ? null : Math.max(0, Math.round(Number(networkLogBytes) || 0));
  const { rows } = await query(
    `WITH before AS (SELECT screenshot_bytes + network_log_bytes AS bytes FROM run_storage WHERE run_id = $1),
          put AS (
            INSERT INTO run_storage (run_id, org_id, screenshot_bytes, network_log_bytes)
            SELECT r.id, $2, GREATEST($3::bigint, COALESCE($4::bigint, 0)), COALESCE($5::bigint, 0) FROM runs r WHERE r.id = $1
            ON CONFLICT (run_id) DO UPDATE SET
              screenshot_bytes = GREATEST(run_storage.screenshot_bytes + $3::bigint, COALESCE($4::bigint, 0)),
              network_log_bytes = COALESCE($5::bigint, run_storage.network_log_bytes), updated_at = NOW()
            RETURNING screenshot_bytes + network_log_bytes AS bytes)
     SELECT (SELECT bytes FROM put)::float AS after, COALESCE((SELECT bytes FROM before), 0)::float AS before`,
    [runId, org, add, least, log]);
  if (rows[0]?.after == null) return null;   // the run is gone
  return { orgId: org, addedBytes: rows[0].after - rows[0].before };
}

// The retention sweep removed these runs' pictures or logs (the runs themselves stay).
export async function releaseForRuns(runIds, part) {
  if (!runIds?.length) return 0;
  const column = part === 'networkLogs' ? 'network_log_bytes' : 'screenshot_bytes';
  const { rowCount } = await query(`UPDATE run_storage SET ${column} = 0, updated_at = NOW() WHERE run_id = ANY($1) AND ${column} <> 0`, [runIds]);
  await query('DELETE FROM run_storage WHERE run_id = ANY($1) AND screenshot_bytes = 0 AND network_log_bytes = 0', [runIds]);
  return rowCount;
}

// Minutes a finished run took on the server's own runners, from its own timestamps (counted once).
export async function recordHostedRunMinutes(runId) {
  const { rows } = await query(
    `SELECT r.id, r.execution, r.started_at, r.completed_at, r.grid, r.retried, p.org_id
     FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id WHERE r.id = $1`,
    [runId]
  );
  const run = rows[0];
  // The server's time on tries that failed before this one (lib/runRetry.js): counted with the run.
  const earlier = run && run.grid?.provider !== 'browserstack' ? earlierCloudMinutes(run.retried) : 0;
  if (run?.grid?.provider === 'browserstack' && run.started_at && run.completed_at) return recordGridRunMinutes(run);
  const lastOnServer = !!run && run.execution === 'hosted' && !!run.started_at && !!run.completed_at;
  if (!run || (!lastOnServer && !(earlier > 0))) return null;
  const { rows: existing } = await query(`SELECT 1 FROM usage_events WHERE run_id = $1 AND kind = 'hosted_minutes'`, [runId]);
  if (existing.length) return null;
  const minutes = Number(((lastOnServer ? Math.max(0.1, (new Date(run.completed_at) - new Date(run.started_at)) / 60000) : 0) + earlier).toFixed(3));
  const event = await record(run.org_id, 'hosted_minutes', minutes, { runId });
  return { ...event, orgId: run.org_id, minutes };
}

// A cross-browser run on the customer's own BrowserStack account is not a hosted minute:
// the browser is theirs and our worker only orchestrates (wherever it runs). The minutes
// are logged once per run as `grid_minutes` so usage of the feature is visible.
export async function recordGridRunMinutes(run) {
  const { rows: existing } = await query(`SELECT 1 FROM usage_events WHERE run_id = $1 AND kind = 'grid_minutes'`, [run.id]);
  if (existing.length) return null;
  const minutes = Number(Math.max(0.1, (new Date(run.completed_at) - new Date(run.started_at)) / 60000).toFixed(3));
  const event = await record(run.org_id, 'grid_minutes', minutes, { runId: run.id, meta: { provider: run.grid?.provider || 'browserstack', browser: run.grid?.id || null } });
  return { ...event, orgId: run.org_id, minutes };
}

export async function monthlyUsage(orgId, { year, month } = {}) {
  const now = new Date();
  const y = year ?? now.getUTCFullYear();
  const m = month ?? now.getUTCMonth() + 1;
  const start = new Date(Date.UTC(y, m - 1, 1));
  const end = new Date(Date.UTC(y, m, 1));
  const { rows } = await query(
    `SELECT kind, COALESCE(SUM(quantity), 0)::float AS total, COUNT(*)::int AS events
     FROM usage_events WHERE org_id = $1 AND occurred_at >= $2 AND occurred_at < $3 GROUP BY kind`,
    [orgId, start.toISOString(), end.toISOString()]
  );
  const totals = { hosted_minutes: 0, evidence_bytes: 0, agent_run: 0, agent_step: 0, agent_tokens: 0, grid_minutes: 0 };
  for (const r of rows) totals[r.kind] = r.total;
  return { period: { start: start.toISOString(), end: end.toISOString() }, totals };
}


// What the workspace may do and what it uses, as Settings shows it (GET /orgs/current/entitlements).
export async function entitlements(orgId) {
  const plan = capabilities();
  const [{ rows: [pc] }, { rows: [sc] }, { rows: [mc] }, usage, stored] = await Promise.all([
    query('SELECT COUNT(*)::int AS n FROM projects WHERE org_id = $1', [orgId]),
    query('SELECT COUNT(*)::int AS n FROM sessions s JOIN projects p ON p.id = s.project_id WHERE p.org_id = $1', [orgId]),
    query(`SELECT (SELECT COUNT(*) FROM memberships WHERE org_id = $1 AND role <> 'viewer') + (SELECT COUNT(*) FROM invitations WHERE org_id = $1 AND accepted_at IS NULL AND expires_at > NOW() AND role <> 'viewer') AS n,
                  (SELECT COUNT(*) FROM memberships WHERE org_id = $1 AND role = 'viewer') + (SELECT COUNT(*) FROM invitations WHERE org_id = $1 AND accepted_at IS NULL AND expires_at > NOW() AND role = 'viewer') AS viewers`, [orgId]),
    monthlyUsage(orgId),
    storedBytes(orgId),
  ]);
  const gb = (bytes) => Number((bytes / (1024 ** 3)).toFixed(3));
  return {
    features: plan.features,
    caps: plan.caps,
    // What is kept and for how long (days; null = kept).
    keep: plan.keep,
    counts: { projects: pc.n, sessions: sc.n, seats: Number(mc.n), viewers: Number(mc.viewers) },
    usage: {
      period: usage.period,
      hostedMinutes: Number(usage.totals.hosted_minutes.toFixed(1)),
      storageGb: gb(stored.total),
      storage: { screenshotsGb: gb(stored.screenshots), networkLogsGb: gb(stored.networkLogs), screenshotsBytes: stored.screenshots, networkLogsBytes: stored.networkLogs, wholePagesBytes: stored.wholePages },
      agentRuns: usage.totals.agent_run,
      agentSteps: usage.totals.agent_step,
      agentTokens: usage.totals.agent_tokens,
      gridMinutes: Number((usage.totals.grid_minutes || 0).toFixed(1)),
    },
    agentBudget: await agentBudget(orgId, usage.totals),
  };
}

// Limits on AI use the workspace set itself (Settings), and what it used this month. The AI runs
// on the workspace's own key; the limits are theirs to keep their own bill in check.
export async function agentBudget(orgId, totals) {
  const { rows } = await query('SELECT settings FROM organizations WHERE id = $1', [orgId]);
  const s = rows[0]?.settings || {};
  const runCap = s.agent_monthly_run_cap ?? null;
  const tokenCap = s.agent_monthly_token_cap ?? null;
  const byok = !!(s.agent_openai_key_enc || s.agent_anthropic_key_enc || s.agent_google_key_enc);
  const runs = totals.agent_run || 0, tokens = totals.agent_tokens || 0;
  return {
    runCap, tokenCap, byok, runsUsed: runs, tokensUsed: tokens,
    runsExhausted: runCap != null && runs >= runCap,
    tokensExhausted: tokenCap != null && tokens >= tokenCap,
  };
}
