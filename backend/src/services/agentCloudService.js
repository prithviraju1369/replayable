// The AI agent in the cloud (migration 043). A person in a browser tab asks for a run; a
// hosted runner takes it, does it headless behind the network guard, and reports here; the
// dashboard reads what happened and writes commands (stop, a note, continue, save, discard).
// Same events and same commands as the desktop app's agent, so the same screen shows both.
import { query, withTransaction } from '../db/connection.js';
import { encrypt, decrypt } from '../lib/crypto.js';
import { signJwt } from '../lib/tokens.js';
import { hostedCapParams, hostedCapSql } from '../lib/capabilities.js';
import * as rules from '../lib/agentRules.js';
import { completeSession } from './sessionService.js';
import { relay, liveKeyFor } from './agentLive.js';

// The lock hosted leases are taken under (jobService.leaseNext). A claim checks the same
// per-organization limit, so it takes the same lock: with many runners, a test lease and an
// agent claim at the same instant could otherwise both see "one slot left".
const HOSTED_LEASE_LOCK = 471100021;
const underLeaseLock = (sql, params) => withTransaction(async (client) => { await client.query('SELECT pg_advisory_xact_lock($1)', [HOSTED_LEASE_LOCK]); return client.query(sql, params); });

export const deps = { query: (...a) => query(...a), claimQuery: (...a) => underLeaseLock(...a), completeSession: (...a) => completeSession(...a) };

export const QUEUE_PATIENCE_SECONDS = 180;       // nobody took the run
export const SILENCE_SECONDS = 120;              // the runner stopped reporting
export const KEEP_HOURS = 24;                    // then a run and its pictures are deleted
export const RUN_TOKEN_SECONDS = 2 * 60 * 60;    // how long the runner may act for the person
const text = (v, n) => String(v ?? '').trim().slice(0, n);
const bad = (message, code = 'BAD_INPUT') => Object.assign(new Error(message), { code });

// Runs that went quiet are ended with the reason, so nobody watches a dead run forever.
// Called before every read and every claim; cheap (two indexed updates that usually match nothing).
export async function endDeadRuns() {
  const end = (where, message, params) => deps.query(
    `WITH dead AS (UPDATE agent_cloud_runs SET status = 'ended', ended = 'ERROR', ended_at = NOW(), seq = seq + 1, variables_encrypted = NULL
                   WHERE ${where} RETURNING id, seq, session_id),
          told AS (INSERT INTO agent_cloud_events (run_id, seq, type, payload) SELECT id, seq, 'ERROR', jsonb_build_object('message', $1::text, 'session_id', session_id) FROM dead)
     SELECT session_id FROM dead WHERE session_id IS NOT NULL`, [message, ...params]);
  await end(`status = 'queued' AND created_at < NOW() - make_interval(secs => $2)`, 'No cloud runner picked this run up. Nothing was recorded; please try again in a minute.', [QUEUE_PATIENCE_SECONDS]);
  const { rows } = await end(`status = 'running' AND COALESCE(last_seen_at, claimed_at) < NOW() - make_interval(secs => $2)`, 'The cloud runner stopped responding, so the run was ended.', [SILENCE_SECONDS]);
  // Their recordings are closed: a test left "recording" would look as if it were still going.
  for (const r of rows || []) await deps.completeSession(r.session_id).catch(err => console.error('agent cloud: could not close recording', r.session_id, err.message));
}

// The shared rule (lib/agentRules.js, a copy of the runner's) with this API's error code.
export function checkStart(input) {
  try { return rules.cleanStart(input); } catch (err) { throw bad(err.message); }
}

export async function start({ orgId, userId, instruction, targetUrl, projectId, variables, startAfter = null }) {
  if (!orgId || !userId) throw bad('Sign in to start a run');
  const c = checkStart({ instruction, targetUrl, projectId, variables, startAfter });
  await endDeadRuns();
  const { rows: project } = await deps.query('SELECT 1 FROM projects WHERE id = $1 AND org_id = $2', [c.projectId, orgId]);
  if (!project.length) throw bad('That project is not in this workspace', 'NOT_FOUND');
  // "Start after a test": a test of any project of this workspace (what it needs to run is checked when the run starts).
  if (c.startAfter) {
    const { rows: pre } = await deps.query('SELECT 1 FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = $1 AND p.org_id = $2', [c.startAfter, orgId]);
    if (!pre.length) throw bad('The test to start after is not in this workspace', 'NOT_FOUND');
  }
  // One cloud run at a time per organization: each holds a whole browser on our servers.
  const { rows: busy } = await deps.query(`SELECT 1 FROM agent_cloud_runs WHERE org_id = $1 AND status IN ('queued', 'running') LIMIT 1`, [orgId]);
  if (busy.length) throw bad('Your workspace already has an Ask Replayable run going in the cloud. Finish or stop that one first.', 'RUN_ACTIVE');
  // The person's previous run, if it is still on their screen, makes way for this one.
  await deps.query(`UPDATE agent_cloud_runs SET cleared_at = NOW() WHERE user_id = $1 AND org_id = $2 AND cleared_at IS NULL AND status = 'ended'`, [userId, orgId]);
  const names = Object.keys(c.variables);
  let run;
  try {
    ({ rows: [run] } = await deps.query(
      `INSERT INTO agent_cloud_runs (org_id, user_id, project_id, instruction, target_url, variable_names, variables_encrypted, start_after)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, created_at`,
      [orgId, userId, c.projectId, c.instruction, c.targetUrl || '', names, names.length ? encrypt(JSON.stringify(c.variables)) : null, c.startAfter || null]));
  } catch (err) {
    // The unique index (migration 044) is the real limit; the check above only gives the
    // usual case its message without an error in the log.
    if (err.code === '23505') throw bad('Your workspace already has an Ask Replayable run going in the cloud. Finish or stop that one first.', 'RUN_ACTIVE');
    throw err;
  }
  return { id: run.id, startedAt: run.created_at };
}

const META = `id, created_at, instruction, target_url, project_id, variable_names, status, ended, last_shot, seq`;
const shape = (r, history) => ({
  id: r.id, startedAt: r.created_at, instruction: r.instruction, targetUrl: r.target_url, projectId: r.project_id, variableNames: r.variable_names || [],
  active: r.status !== 'ended', ended: r.ended, queued: r.status === 'queued', history, lastShot: r.last_shot || null,
});
const eventRows = (rows) => rows.map(e => ({ type: e.type, payload: e.payload || {}, seq: e.seq, at: new Date(e.at).getTime() }));

// The run this person has on their screen (the latest one they did not dismiss), whole.
export async function current({ orgId, userId }) {
  await endDeadRuns();
  const { rows } = await deps.query(`SELECT ${META} FROM agent_cloud_runs WHERE org_id = $1 AND user_id = $2 AND cleared_at IS NULL ORDER BY created_at DESC LIMIT 1`, [orgId, userId]);
  if (!rows[0]) return null;
  const { rows: events } = await deps.query('SELECT seq, type, payload, at FROM agent_cloud_events WHERE run_id = $1 ORDER BY seq', [rows[0].id]);
  return shape(rows[0], eventRows(events));
}

async function owned(runId, { orgId, userId }) {
  if (!/^[0-9a-f-]{36}$/.test(String(runId))) return null;
  const { rows } = await deps.query(`SELECT ${META} FROM agent_cloud_runs WHERE id = $1 AND org_id = $2 AND user_id = $3`, [runId, orgId, userId]);
  return rows[0] || null;
}

// What happened since `after`, plus the latest picture when it is newer than the one the page has.
export async function since(runId, who, { after = 0, shotAt = 0 } = {}) {
  await endDeadRuns();
  const run = await owned(runId, who);
  if (!run) return null;
  const { rows } = await deps.query('SELECT seq, type, payload, at FROM agent_cloud_events WHERE run_id = $1 AND seq > $2 ORDER BY seq LIMIT 500', [runId, Math.max(0, Number(after) || 0)]);
  const shot = run.last_shot && Number(run.last_shot.at || 0) > Number(shotAt || 0) ? run.last_shot : null;
  return { events: eventRows(rows), shot, active: run.status !== 'ended', queued: run.status === 'queued' };
}

// May this person watch this run's live view? The same people who may read its events
// (`since`): whoever started it, in the organization it belongs to, while it is not over.
export async function viewable(runId, who) {
  const run = await owned(runId, who);
  return !!run && run.status !== 'ended';
}

// Is this run being done right now? Asked for every picture a runner sends, so the answer
// is remembered for a few seconds; a run that has ended stops being relayed within that.
const runningCache = new Map();
export async function isRunning(runId, { now = Date.now, ttlMs = 5000 } = {}) {
  if (!/^[0-9a-f-]{36}$/.test(String(runId))) return false;
  const known = runningCache.get(runId), t = now();
  if (known && known.until > t) return known.ok;
  const { rows } = await deps.query(`SELECT 1 FROM agent_cloud_runs WHERE id = $1 AND status = 'running'`, [runId]);
  if (runningCache.size > 500) runningCache.clear();
  runningCache.set(runId, { ok: rows.length > 0, until: t + ttlMs });
  return rows.length > 0;
}

export async function shotOf(runId, who, step) {
  if (!(await owned(runId, who))) return null;
  const { rows } = await deps.query('SELECT shot FROM agent_cloud_shots WHERE run_id = $1 AND step = $2', [runId, Number(step) || 0]);
  return rows[0]?.shot || null;
}

export function cleanCommand(c) {
  const cmd = rules.cleanCommand(c);
  if (!cmd) throw bad(c?.cmd === 'note' ? 'The note is empty' : 'Unknown command');
  return cmd;
}

// Where the run is, from the last of its events that say so (the shared rule, rules.js
// phaseAfter): the runner is the authority, this only answers a refusal at once.
export async function phaseOf(runId, status) {
  if (status === 'queued') return 'queued';
  if (status === 'ended') return 'ended';
  const { rows: [e] } = await deps.query('SELECT type, payload FROM agent_cloud_events WHERE run_id = $1 AND type = ANY($2) ORDER BY seq DESC LIMIT 1', [runId, rules.PHASE_EVENTS]);
  return e ? rules.phaseAfter('starting', e.type, e.payload || {}) : 'starting';
}

// The person's input to the browser (take control) comes in bursts: at most INPUT_BURST in
// INPUT_WINDOW_MS for one run (one backend process; the runner has its own limit too).
export const INPUT_BURST = 15, INPUT_WINDOW_MS = 2000;
const inputTimes = new Map();
export function inputAllowed(runId, now = Date.now()) {
  const times = (inputTimes.get(runId) || []).filter(t => now - t < INPUT_WINDOW_MS);
  if (times.length >= INPUT_BURST) { inputTimes.set(runId, times); return false; }
  times.push(now);
  if (inputTimes.size > 500 && !inputTimes.has(runId)) inputTimes.clear();
  inputTimes.set(runId, times);
  return true;
}

// What is stored of a command until the runner takes it. Typed text may be a password: it is
// kept encrypted (`sealed`), opened only for the runner, and removed from the row when taken.
export function sealCommand(cmd) {
  if (cmd.cmd === 'input' && cmd.kind === 'type') { const { text: typed, ...rest } = cmd; return { ...rest, sealed: encrypt(typed) }; }
  return cmd;
}
export function openCommand(cmd) {
  if (cmd && typeof cmd.sealed === 'string') {
    const { sealed, ...rest } = cmd;
    try { return { ...rest, text: decrypt(sealed) }; } catch { return null; }
  }
  return cmd;
}

export async function command(runId, who, raw) {
  const cmd = cleanCommand(raw);
  const run = await owned(runId, who);
  if (!run || run.status === 'ended') throw bad('No run is in progress', 'NOT_FOUND');
  // The newer commands fit only where the run is in a state that takes them.
  if (rules.COMMAND_PHASES[cmd.cmd]) {
    const phase = await phaseOf(runId, run.status);
    if (!rules.commandFits(cmd.cmd, phase)) throw bad(rules.refusalFor(cmd.cmd, phase), 'NOT_NOW');
    if (cmd.cmd === 'input' && !inputAllowed(runId)) throw bad('Too much at once: wait for the browser to catch up.', 'RATE_LIMITED');
  }
  // A run nobody has taken yet has nothing to stop: it simply ends.
  if (run.status === 'queued' && (cmd.cmd === 'stop' || cmd.cmd === 'reject')) {
    const { rowCount } = await deps.query(
      `WITH gone AS (UPDATE agent_cloud_runs SET status = 'ended', ended = 'DISCARDED', ended_at = NOW(), seq = seq + 1, variables_encrypted = NULL WHERE id = $1 AND status = 'queued' RETURNING id, seq)
       INSERT INTO agent_cloud_events (run_id, seq, type, payload) SELECT id, seq, 'DISCARDED', '{}'::jsonb FROM gone`, [runId]);
    if (rowCount) return { ok: true };
  }
  await deps.query('INSERT INTO agent_cloud_commands (run_id, cmd) VALUES ($1, $2)', [runId, JSON.stringify(sealCommand(cmd))]);
  return { ok: true };
}

export async function clear(runId, who) {
  const run = await owned(runId, who);
  if (!run) return { ok: true };
  if (run.status !== 'ended') throw bad('The run is still going', 'RUN_ACTIVE');
  await deps.query('UPDATE agent_cloud_runs SET cleared_at = NOW() WHERE id = $1', [runId]);
  return { ok: true };
}

// ---------- the runner's side (system credential only; the routes enforce that) ----------

// The oldest waiting run, handed to one runner. The values typed by the person leave the
// database in this same statement, and the runner gets a session for that person limited
// to two hours: it creates the test and asks for plans exactly as their desktop app would.
export async function claim(worker) {
  await endDeadRuns();
  if (Math.random() < 0.05) await deps.query(`DELETE FROM agent_cloud_runs WHERE created_at < NOW() - make_interval(hours => $1)`, [KEEP_HOURS]).catch(() => {});
  const { rows: [run] } = await deps.claimQuery(
    // The limit on simultaneous cloud runs (CLOUD_RUNS_AT_ONCE) covers tests and agent runs together: an
    // organization already using all its slots for test runs waits its turn here.
    `WITH next AS (SELECT r.id, r.variables_encrypted FROM agent_cloud_runs r
                   WHERE r.status = 'queued'
                     AND (SELECT COUNT(*) FROM jobs j JOIN workers w ON w.id = j.worker_id WHERE j.org_id = r.org_id AND j.status IN ('leased', 'running') AND w.org_id IS NULL)
                         < ${hostedCapSql('r.org_id', '$2')}
                   ORDER BY r.created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
     UPDATE agent_cloud_runs r SET status = 'running', claimed_at = NOW(), last_seen_at = NOW(), worker = $1, variables_encrypted = NULL
     FROM next WHERE r.id = next.id
     RETURNING r.id, r.org_id, r.user_id, r.project_id, r.instruction, r.target_url, r.start_after, next.variables_encrypted AS vars`, [text(worker, 120) || 'runner', JSON.stringify(hostedCapParams())]);
  if (!run) return null;
  let variables = {};
  if (run.vars) { try { variables = JSON.parse(decrypt(run.vars)); } catch { variables = {}; } }
  const { rows: [who] } = await deps.query(
    `SELECT u.email, m.role FROM users u JOIN memberships m ON m.user_id = u.id AND m.org_id = $2 WHERE u.id = $1`, [run.user_id, run.org_id]);
  if (!who) { await pushEvents(run.id, [{ type: 'ERROR', payload: { message: 'The person who started this run is no longer in the workspace.' } }]); return null; }
  // Not the person's whole session: a credential that can only do what an agent run does
  // (start and report the run, ask for plans, fill and close its test), for two hours.
  // middleware/keyScope.js enforces the list (AGENT_RUN_ALLOWED).
  const token = signJwt({ sub: run.user_id, org: run.org_id, role: who.role, email: who.email, scope: 'agent-run', run: run.id }, { ttlSeconds: RUN_TOKEN_SECONDS });
  // `liveKey`: what this runner shows, with the system key, to send the live view of THIS run.
  return { id: run.id, token, liveKey: liveKeyFor(run.id), instruction: run.instruction, targetUrl: run.target_url || null, projectId: run.project_id, variables, ...(run.start_after ? { startAfter: run.start_after } : {}) };
}

// What the runner reports, in order. Pictures are kept apart (latest + one per turn); every
// other event gets the run's next number. Returns the commands waiting for the runner.
export async function pushEvents(runId, events) {
  if (!/^[0-9a-f-]{36}$/.test(String(runId))) return null;
  const result = await store(runId, events);
  // The live view: a page waiting for news of this run is answered now, and a run that is
  // over stops being shown.
  if (result?.ended) { relay.end(runId); runningCache.delete(runId); }
  else if (result && Array.isArray(events) && events.length) relay.notify(runId);
  // The browser time on our servers counts as cloud minutes, like any hosted run.
  if (result?.ended && !result.already) {
    try {
      const { rows: [r] } = await deps.query(`SELECT org_id, GREATEST(0.1, EXTRACT(EPOCH FROM (COALESCE(ended_at, NOW()) - claimed_at)) / 60)::numeric(10,3) AS minutes FROM agent_cloud_runs WHERE id = $1 AND claimed_at IS NOT NULL`, [runId]);
      if (r) await deps.query(`INSERT INTO usage_events (org_id, kind, quantity, meta) VALUES ($1, 'hosted_minutes', $2, $3)`, [r.org_id, r.minutes, JSON.stringify({ source: 'agent_cloud', agentCloudRunId: runId })]);
    } catch (err) { console.error('agent cloud metering failed:', err.message); }
  }
  return result;
}

function store(runId, events) {
  return withTransaction(async (client) => {
    const { rows: [run] } = await client.query(`SELECT id, status, seq FROM agent_cloud_runs WHERE id = $1 FOR UPDATE`, [runId]);
    if (!run) return null;
    // A run that already ended (the person gave up, the watchdog ended it) tells the runner to stop.
    if (run.status === 'ended') return { commands: [{ cmd: 'stop' }, { cmd: 'reject' }], ended: true, already: true };
    let seq = run.seq, turn = 0, ended = null, lastShot = null, sessionId = null;
    for (const e of (Array.isArray(events) ? events : []).slice(0, 200)) {
      // What to keep of each event is the shared rule (the desktop app keeps the same).
      const kept = rules.sortEvent(e, turn);
      turn = kept.turn;
      if (kept.picture) {
        lastShot = { ...kept.picture, at: Date.now() };
        if (kept.picture.step) await client.query(`INSERT INTO agent_cloud_shots (run_id, step, shot) VALUES ($1, $2, $3) ON CONFLICT (run_id, step) DO UPDATE SET shot = EXCLUDED.shot`, [runId, kept.picture.step, JSON.stringify(lastShot)]);
      }
      if (kept.sessionId && /^[0-9a-f-]{36}$/.test(kept.sessionId)) sessionId = kept.sessionId;
      if (!kept.stored) continue;
      seq += 1;
      await client.query('INSERT INTO agent_cloud_events (run_id, seq, type, payload) VALUES ($1, $2, $3, $4)', [runId, seq, kept.stored.type, JSON.stringify(kept.stored.payload)]);
      if (kept.terminal) ended = kept.stored.type;
    }
    if (sessionId) await client.query('UPDATE agent_cloud_runs SET session_id = $2 WHERE id = $1', [runId, sessionId]).catch(() => {});
    await client.query(
      `UPDATE agent_cloud_runs SET seq = $2, last_seen_at = NOW(), last_shot = COALESCE($3::jsonb, last_shot),
              status = CASE WHEN $4::text IS NULL THEN status ELSE 'ended' END, ended = COALESCE($4, ended), ended_at = CASE WHEN $4::text IS NULL THEN ended_at ELSE NOW() END
       WHERE id = $1`, [runId, seq, lastShot ? JSON.stringify(lastShot) : null, ended]);
    // Taken once; what a person typed leaves the table as it is handed over.
    const { rows: cmds } = await client.query(
      `WITH t AS (SELECT id, cmd FROM agent_cloud_commands WHERE run_id = $1 AND taken_at IS NULL FOR UPDATE),
            u AS (UPDATE agent_cloud_commands c SET taken_at = NOW(), cmd = c.cmd - 'sealed' FROM t WHERE c.id = t.id)
       SELECT t.id, t.cmd FROM t`, [runId]);
    return { commands: cmds.sort((a, b) => Number(a.id) - Number(b.id)).map(c => openCommand(c.cmd)).filter(Boolean), ended: !!ended };
  });
}
