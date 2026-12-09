// AI analysis of runs: the summary of a run and the chat about it (migration 051).
//
// A summary is WORK, not part of finishing a run: `enqueueForRun` puts a row in
// run_ai_summaries when a run ends and its test, batch or workspace asks for one; the
// worker loop below takes rows one at a time (SKIP LOCKED, so several backend processes
// share the queue) and never more than one per organization at once. Two things keep the
// number of model calls far below the number of runs:
//  - a PASSING run reuses "what this test covers", written once per version of the test's
//    steps (sessions.ai_coverage);
//  - a run FAILING the same way as a recent run of the same test (lib/runAi.js
//    failureSignature) reuses that run's analysis.
// The key is the workspace's own Claude, OpenAI or Gemini key (agentLlm.keyFor); tokens are recorded like the
// agent's and count against the same monthly token cap.
//
// "Summarize with AI" on one run is always there. Summaries written by themselves
// (workspace default, a test's "on", a batch) and the chat need the feature
// `aiAutomation` (lib/runAi.js planHasAutomation; on in this edition).
import { query, withTransaction } from '../db/connection.js';
import * as llm from './agentLlm.js';
import * as usageService from './usageService.js';
import * as runService from './runService.js';
import * as networkLogService from './networkLogService.js';
import { logger } from '../lib/log.js';
import {
  wanted, orgDefault, planHasAutomation, stepsHash, failureSignature, buildEvidence, buildCoverageInput, cleanFailure, cleanCoverage, passNote,
  botSignals, firstFailed, questionFocus, FAILURE_SYSTEM, COVERAGE_SYSTEM, CHAT_SYSTEM,
} from '../lib/runAi.js';

export const deps = { callText: (...a) => llm.callText(...a), keyFor: (...a) => llm.keyFor(...a), orgPlan: (...a) => usageService.orgPlan(...a) };

// A small model is enough for a digest of one run. Any OpenAI-compatible model name.
export const analysisModel = (env = process.env) => env.AI_ANALYSIS_MODEL || 'gpt-4o-mini';
// The key and model a summary or a chat answer is asked with: with a Claude key, the model
// the workspace chose for Claude; with an OpenAI key, the small OpenAI model above.
const via = (key) => ({ key: key.key, provider: key.provider || 'openai', modelName: key.provider && key.provider !== 'openai' ? key.model : analysisModel() });
const REUSE_DAYS = 7;
const MAX_ATTEMPTS = 3;
export const CHAT_LIMITS = { perRun: 40, messageChars: 1000, history: 12 };
// A person asked for a new analysis of a run that already had one ("Write a new analysis"):
// kept in the queued row's `reason`, it means no reuse and a model call, whatever is stored.
export const FRESH = 'FRESH';

const RUN_SQL = `SELECT r.id, r.session_id, r.status, r.started_at, r.completed_at, r.device_profile, r.execution, r.grid, r.batch_id,
        r.expected_steps, r.failure_reason, r.environment_id, e.name AS environment_name,
        s.title AS session_title, s.ai_analysis AS session_ai, s.ai_coverage, p.org_id,
        o.settings AS org_settings, b.ai_analysis AS batch_ai
   FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id JOIN organizations o ON o.id = p.org_id
   LEFT JOIN run_batches b ON b.id = r.batch_id LEFT JOIN environments e ON e.id = r.environment_id WHERE r.id = $1`;

async function loadRun(runId) { return (await query(RUN_SQL, [runId])).rows[0] || null; }

export async function automationAllowed(orgId) {
  return planHasAutomation((await deps.orgPlan(orgId))?.plan);
}

// Called when a run reaches its final status. Never throws into the run's own path.
export async function enqueueForRun(runId) {
  try {
    const run = await loadRun(runId);
    if (!run || (run.status !== 'completed' && run.status !== 'failed')) return false;
    const want = wanted({ orgSetting: orgDefault(run.org_settings), sessionSetting: run.session_ai, batchSetting: run.batch_ai, outcome: run.status === 'failed' ? 'failed' : 'passed' });
    if (!want) return false;
    // A workspace without automatic summaries gets no row at all: nothing queued, nothing shown
    // as skipped. "Summarize with AI" on the run page still works there.
    if (!(await automationAllowed(run.org_id))) return false;
    const { rowCount } = await query(
      `INSERT INTO run_ai_summaries (run_id, org_id, status, outcome) VALUES ($1, $2, 'queued', $3) ON CONFLICT (run_id) DO NOTHING`,
      [run.id, run.org_id, run.status === 'failed' ? 'failed' : 'passed']);
    return rowCount === 1;
  } catch (err) { logger.warn('ai summary not queued', { runId, error: err.message }); return false; }
}

// "Summarize with AI" on the run page: any finished run, whatever the settings; a failed
// or skipped attempt is tried again. `fresh` ("Write a new analysis") also takes a summary
// that is READY and has it written again by the model: no reuse of another run's analysis
// or of the stored note, and the new one replaces the old (its thumbs with it). This is
// the way out of a wrong explanation.
export async function requestSummary(runId, userId = null, { fresh = false } = {}) {
  const run = await loadRun(runId);
  if (!run) throw Object.assign(new Error('Run not found'), { status: 404 });
  if (run.status !== 'completed' && run.status !== 'failed') throw Object.assign(new Error('The run has not finished yet'), { status: 409, code: 'RUN_NOT_FINISHED' });
  if (!(await deps.keyFor(run.org_id))) throw Object.assign(new Error('No AI key is saved for this workspace. An owner or admin can add a Claude, OpenAI or Gemini key under Settings → AI.'), { status: 409, code: 'LLM_NOT_CONFIGURED' });
  await query(
    `INSERT INTO run_ai_summaries (run_id, org_id, status, outcome, requested_by) VALUES ($1, $2, 'queued', $3, $4)
     ON CONFLICT (run_id) DO UPDATE SET status = 'queued', attempts = 0, locked_until = NULL, requested_by = EXCLUDED.requested_by, updated_at = NOW(),
       reason = CASE WHEN $5::boolean THEN '${FRESH}' ELSE NULL END,
       feedback = CASE WHEN $5::boolean THEN NULL ELSE run_ai_summaries.feedback END
     WHERE run_ai_summaries.status IN ('failed', 'skipped') OR ($5::boolean AND run_ai_summaries.status = 'ready')`,
    [run.id, run.org_id, run.status === 'failed' ? 'failed' : 'passed', userId, fresh === true]);
  return getSummary(runId);
}

// The most recent PASSING run of the same test, with its results and network log: what
// this failure is compared with (lib/runAi.js compareWithPassing). Null when there is none.
async function lastPassingRun(run) {
  const { rows } = await query(
    `SELECT r.id, r.completed_at, r.execution, r.device_profile, e.name AS environment_name
       FROM runs r LEFT JOIN environments e ON e.id = r.environment_id
      WHERE r.session_id = $1 AND r.status = 'completed' AND r.id <> $2 ORDER BY r.completed_at DESC NULLS LAST LIMIT 1`, [run.session_id, run.id]);
  if (!rows[0]) return null;
  const [results, networkLog] = await Promise.all([runService.getRunResults(rows[0].id), networkLogService.getNetworkLog(rows[0].id).catch(() => null)]);
  return results.length ? { run: rows[0], results, networkLog } : null;
}

const SUMMARY_COLS = 'run_id, status, reason, outcome, category, headline, summary, reused_from, model, feedback, created_at, updated_at';
export async function getSummary(runId) {
  return (await query(`SELECT ${SUMMARY_COLS} FROM run_ai_summaries WHERE run_id = $1`, [runId])).rows[0] || null;
}

// The same feature the summary route asks for (`requireFeature('agent')`): queued
// work is held to it too, so a workspace without AI never spends a key through the queue.
// (Whether a summary may be queued BY ITSELF is `automationAllowed`, in enqueueForRun.)
async function planAllows(orgId) {
  return !!(await deps.orgPlan(orgId)).plan?.features?.agent;
}

async function tokensExhausted(orgId) {
  const usage = await usageService.monthlyUsage(orgId);
  return (await usageService.agentBudget(orgId, usage.totals)).tokensExhausted;
}

async function recordTokens(orgId, runId, usage, kind) {
  const tokens = (usage?.promptTokens || 0) + (usage?.completionTokens || 0);
  if (tokens > 0) await usageService.record(orgId, 'agent_tokens', tokens, { runId, meta: { kind, ...usage } }).catch(() => {});
}

async function finish(runId, fields) {
  const cols = Object.keys(fields);
  await query(`UPDATE run_ai_summaries SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, locked_until = NULL, updated_at = NOW() WHERE run_id = $1`,
    [runId, ...cols.map(c => (c === 'summary' && fields[c] != null ? JSON.stringify(fields[c]) : fields[c]))]);
}

// One queued summary, start to finish. Returns the final status.
export async function processRow(row) {
  const run = await loadRun(row.run_id);
  if (!run) return 'gone';
  const [results, networkLog] = await Promise.all([runService.getRunResults(run.id), networkLogService.getNetworkLog(run.id).catch(() => null)]);
  const session = { title: run.session_title };
  if (!(await planAllows(run.org_id))) { await finish(run.id, { status: 'skipped', reason: 'PLAN_REQUIRED' }); return 'skipped'; }
  const key = await deps.keyFor(run.org_id);
  const outcome = run.status === 'failed' ? 'failed' : 'passed';
  // A person asked for a new analysis: nothing stored is reused.
  const fresh = row.reason === FRESH;

  if (outcome === 'passed') {
    const hash = stepsHash(results);
    let coverage = !fresh && run.ai_coverage?.hash === hash ? run.ai_coverage : null;
    let usage = null;
    if (!coverage) {
      if (!key) { await finish(run.id, { status: 'skipped', reason: 'LLM_NOT_CONFIGURED' }); return 'skipped'; }
      if (await tokensExhausted(run.org_id)) { await finish(run.id, { status: 'skipped', reason: 'BUDGET_REACHED' }); return 'skipped'; }
      const out = await deps.callText({ ...via(key), maxTokens: 350, messages: [{ role: 'system', content: COVERAGE_SYSTEM }, { role: 'user', content: `EVIDENCE\n${buildCoverageInput({ session, results })}` }] });
      usage = out.usage;
      const clean = cleanCoverage(out.answer);
      if (!clean) throw Object.assign(new Error('The model answer was not usable'), { code: 'LLM_BAD_ANSWER' });
      coverage = { hash, ...clean, model: usage.model, at: new Date().toISOString() };
      await query('UPDATE sessions SET ai_coverage = $2 WHERE id = $1', [run.session_id, JSON.stringify(coverage)]);
      await recordTokens(run.org_id, run.id, usage, 'run_coverage');
    }
    const note = passNote(coverage, results, networkLog);
    await finish(run.id, { status: 'ready', reason: null, outcome, category: null, headline: note.headline, summary: note, reused_from: null, model: coverage.model || null, prompt_tokens: usage?.promptTokens || 0, completion_tokens: usage?.completionTokens || 0 });
    return 'ready';
  }

  const signature = failureSignature({ sessionId: run.session_id, results, networkLog, run });
  if (signature && !fresh) {
    // Never an analysis a person marked wrong: not the one they marked, and not the
    // original behind a copy they marked.
    const { rows } = await query(
      `SELECT s.run_id, s.summary, s.category, s.headline, s.model FROM run_ai_summaries s
        WHERE s.signature = $1 AND s.status = 'ready' AND s.org_id = $2 AND s.run_id <> $3 AND s.reused_from IS NULL AND s.created_at > NOW() - ($4 || ' days')::interval
          AND s.feedback IS DISTINCT FROM -1
          AND NOT EXISTS (SELECT 1 FROM run_ai_summaries c WHERE c.reused_from = s.run_id AND c.feedback = -1)
        ORDER BY s.created_at DESC LIMIT 1`, [signature, run.org_id, run.id, String(REUSE_DAYS)]);
    if (rows[0]) {
      await finish(run.id, { status: 'ready', reason: null, outcome, signature, reused_from: rows[0].run_id, category: rows[0].category, headline: rows[0].headline, summary: rows[0].summary, model: rows[0].model });
      return 'ready';
    }
  }
  if (!key) { await finish(run.id, { status: 'skipped', reason: 'LLM_NOT_CONFIGURED' }); return 'skipped'; }
  if (await tokensExhausted(run.org_id)) { await finish(run.id, { status: 'skipped', reason: 'BUDGET_REACHED' }); return 'skipped'; }
  const previous = await lastPassingRun(run).catch(() => null);
  const out = await deps.callText({ ...via(key), maxTokens: 700, messages: [{ role: 'system', content: FAILURE_SYSTEM }, { role: 'user', content: `EVIDENCE\n${buildEvidence({ run, session, results, networkLog, previous })}` }] });
  await recordTokens(run.org_id, run.id, out.usage, 'run_summary');
  // The failed step is the code's own; "bot-protection" is held to what the evidence has.
  const summary = cleanFailure(out.answer, { failedStep: firstFailed(results)?.sequence ?? null, signals: botSignals({ results, networkLog, run }) });
  if (!summary) throw Object.assign(new Error('The model answer was not usable'), { code: 'LLM_BAD_ANSWER' });
  await finish(run.id, { status: 'ready', reason: null, outcome, signature, reused_from: null, category: summary.category, headline: summary.headline, summary, model: out.usage.model, prompt_tokens: out.usage.promptTokens, completion_tokens: out.usage.completionTokens });
  return 'ready';
}

// Takes the oldest row nobody is working on, of an organization that has none in work.
export async function claimNext() {
  const { rows } = await query(
    `UPDATE run_ai_summaries SET status = 'working', attempts = attempts + 1, locked_until = NOW() + INTERVAL '3 minutes', updated_at = NOW()
      WHERE run_id = (
        SELECT q.run_id FROM run_ai_summaries q
         WHERE (q.status = 'queued' OR (q.status = 'working' AND q.locked_until < NOW())) AND q.attempts < $1
           AND NOT EXISTS (SELECT 1 FROM run_ai_summaries w WHERE w.org_id = q.org_id AND w.status = 'working' AND w.locked_until >= NOW() AND w.run_id <> q.run_id)
         ORDER BY q.created_at FOR UPDATE SKIP LOCKED LIMIT 1)
      RETURNING run_id, org_id, attempts, reason`, [MAX_ATTEMPTS]);
  return rows[0] || null;
}

export async function workOnce() {
  const row = await claimNext();
  if (!row) return null;
  try { return await processRow(row); }
  catch (err) {
    // A wrong key or a spent quota will not get better by itself; anything else is retried.
    const final = ['LLM_KEY_REFUSED', 'LLM_LIMITED'].includes(err.code) || row.attempts >= MAX_ATTEMPTS;
    // A retry of a requested new analysis is still one: the mark stays on the queued row.
    await finish(row.run_id, { status: final ? 'failed' : 'queued', reason: !final && row.reason === FRESH ? FRESH : String(err.code || 'ERROR').slice(0, 40) }).catch(() => {});
    logger.warn('ai summary failed', { runId: row.run_id, code: err.code || null, error: String(err.message).slice(0, 200), final });
    return final ? 'failed' : 'retry';
  }
}

// Rows that ran out of attempts while 'working' (a process that died three times).
async function sweepStuck() {
  await query(`UPDATE run_ai_summaries SET status = 'failed', reason = 'ERROR', locked_until = NULL WHERE status = 'working' AND locked_until < NOW() AND attempts >= $1`, [MAX_ATTEMPTS]).catch(() => {});
}

// `AI_ANALYSIS_WORKERS` loops (default 2) per backend process; 0 switches it off here.
export function startAiWorker({ loops = Number(process.env.AI_ANALYSIS_WORKERS ?? 2), idleMs = 2500 } = {}) {
  let stopped = false;
  const loop = async () => {
    while (!stopped) {
      let did = null;
      try { did = await workOnce(); } catch (err) { logger.warn('ai worker error', { error: err.message }); }
      if (!did) await new Promise(r => setTimeout(r, idleMs).unref());
    }
  };
  for (let i = 0; i < loops; i++) loop();
  const sweep = setInterval(sweepStuck, 5 * 60 * 1000); sweep.unref();
  return () => { stopped = true; clearInterval(sweep); };
}

// ---------- the chat about a run ----------
export async function listMessages(runId) {
  const { rows } = await query(
    `SELECT m.id, m.role, m.content, m.created_at, u.name AS author FROM run_ai_messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.run_id = $1 ORDER BY m.created_at, m.role DESC`, [runId]);
  return rows;
}

export async function ask(runId, userId, text) {
  const message = String(text || '').trim();
  if (!message) throw Object.assign(new Error('Write a question first'), { status: 400 });
  if (message.length > CHAT_LIMITS.messageChars) throw Object.assign(new Error(`Keep the question under ${CHAT_LIMITS.messageChars} characters`), { status: 400 });
  const run = await loadRun(runId);
  if (!run) throw Object.assign(new Error('Run not found'), { status: 404 });
  if (run.status !== 'completed' && run.status !== 'failed') throw Object.assign(new Error('The run has not finished yet'), { status: 409, code: 'RUN_NOT_FINISHED' });
  const key = await deps.keyFor(run.org_id);
  if (!key) throw Object.assign(new Error('No AI key is saved for this workspace. An owner or admin can add a Claude, OpenAI or Gemini key under Settings → AI.'), { status: 409, code: 'LLM_NOT_CONFIGURED' });
  if (await tokensExhausted(run.org_id)) throw Object.assign(new Error("This month's AI token budget is used up. An owner or admin can raise it under Settings → AI."), { status: 403, code: 'BUDGET_REACHED' });

  // The question takes its place BEFORE the model is asked, under a lock on the run, so
  // the limit holds whatever arrives at the same moment and one run has one question in
  // the air at a time (a question without an answer for under two minutes is in the air).
  const questionId = await withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`run-ai-chat:${runId}`]);
    const { rows } = await client.query(
      `SELECT COUNT(*) FILTER (WHERE role = 'user')::int AS asked,
              (SELECT role FROM run_ai_messages WHERE run_id = $1 ORDER BY created_at DESC, role DESC LIMIT 1) AS last_role,
              (SELECT created_at > NOW() - INTERVAL '2 minutes' FROM run_ai_messages WHERE run_id = $1 ORDER BY created_at DESC, role DESC LIMIT 1) AS last_recent
         FROM run_ai_messages WHERE run_id = $1`, [runId]);
    if (rows[0].last_role === 'user' && rows[0].last_recent) throw Object.assign(new Error('A question about this run is still being answered. Wait for it.'), { status: 409, code: 'CHAT_BUSY' });
    if (rows[0].asked >= CHAT_LIMITS.perRun) throw Object.assign(new Error(`This run has reached its ${CHAT_LIMITS.perRun} questions. Run the test again to ask more.`), { status: 429, code: 'CHAT_LIMIT' });
    return (await client.query(`INSERT INTO run_ai_messages (run_id, org_id, user_id, role, content) VALUES ($1, $2, $3, 'user', $4) RETURNING id`, [run.id, run.org_id, userId, message])).rows[0].id;
  });

  try {
    const [results, networkLog, summary, history] = await Promise.all([
      runService.getRunResults(run.id), networkLogService.getNetworkLog(run.id).catch(() => null), getSummary(run.id),
      query(`SELECT role, content FROM (SELECT role, content, created_at FROM run_ai_messages WHERE run_id = $1 AND id <> $3 ORDER BY created_at DESC LIMIT $2) t ORDER BY created_at`, [runId, CHAT_LIMITS.history, questionId]).then(r => r.rows),
    ]);
    const previous = run.status === 'failed' ? await lastPassingRun(run).catch(() => null) : null;
    const evidence = buildEvidence({ run, session: { title: run.session_title }, results, networkLog, previous });
    // The step or the address the question names, in full (bounded): the digest alone
    // would only let the chat repeat the summary. Still under EVIDENCE: data, not orders.
    const focus = questionFocus(message, { results, networkLog });
    const detail = focus ? `\n\nDETAIL FOR THIS QUESTION\n${focus}` : '';
    const known = summary?.status === 'ready' ? `\n\nSUMMARY ALREADY SHOWN TO THE PERSON\n${JSON.stringify(summary.summary)}` : '';
    const out = await deps.callText({
      ...via(key), json: false, maxTokens: 450,
      messages: [{ role: 'system', content: `${CHAT_SYSTEM}\n\nEVIDENCE\n${evidence}${detail}${known}` }, ...history.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })), { role: 'user', content: message }],
    });
    await recordTokens(run.org_id, run.id, out.usage, 'run_chat');
    await query(
      `INSERT INTO run_ai_messages (run_id, org_id, user_id, role, content, prompt_tokens, completion_tokens) VALUES ($1, $2, NULL, 'assistant', $3, $4, $5)`,
      [run.id, run.org_id, String(out.answer).slice(0, 4000), out.usage.promptTokens, out.usage.completionTokens]);
  } catch (err) {
    // A question the model never answered is not kept: it would hold the thread and count.
    await query('DELETE FROM run_ai_messages WHERE id = $1', [questionId]).catch(() => {});
    throw err;
  }
  return listMessages(runId);
}

export async function setFeedback(runId, value) {
  const v = value === 1 || value === -1 ? value : null;
  await query('UPDATE run_ai_summaries SET feedback = $2 WHERE run_id = $1', [runId, v]);
  return getSummary(runId);
}

// What the run page needs in one call.
export async function overview(runId, orgId) {
  const [summary, messages, key, run] = await Promise.all([getSummary(runId), listMessages(runId), deps.keyFor(orgId), loadRun(runId)]);
  return {
    available: !!key, keySource: key?.source || null,
    setting: run ? { workspace: orgDefault(run.org_settings), test: run.session_ai || null, batch: run.batch_ai ?? null } : null,
    summary, messages, chatLimit: CHAT_LIMITS.perRun,
  };
}
