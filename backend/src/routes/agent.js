// Agent entitlement and metering. The browser-agent calls these with the user's own
// platform credential, so every run is tied to an organization:
//   POST /agent/runs/start            → { agentRunId, stepCap, usedRuns, llm: byok|service }
//   POST /agent/runs/:id/plan         what the agent sees → the next action (the model call is made here)
//   POST /agent/runs/:id/validate     did the last action work → { success, observation }
//   POST /agent/runs/:id/steps        { count } → records agent_step usage
//   POST /agent/runs/:id/finish       { status, sessionId? } → records agent_run usage
//   GET  /orgs/current/settings/agent → { byok: bool, provider, claude }   PATCH { openaiApiKey | anthropicApiKey | null, claudeModel }
import * as audit from '../services/auditService.js';
import { Router } from 'express';
import { query } from '../db/connection.js';
import { requireRole, requireOrg } from '../middleware/auth.js';
import * as usageService from '../services/usageService.js';
import { encrypt, decrypt } from '../lib/crypto.js';
import { capabilities } from '../lib/capabilities.js';
import * as llm from '../services/agentLlm.js';
import * as plan2 from '../services/agentPlanV2.js';
import * as startAfter from '../services/agentStartAfterService.js';

const router = Router();

async function agentSettings(orgId) {
  const { rows } = await query('SELECT settings FROM organizations WHERE id = $1', [orgId]);
  const s = rows[0]?.settings || {};
  return { encryptedKey: s.agent_anthropic_key_enc || s.agent_openai_key_enc || s.agent_google_key_enc || null, stepCap: s.agent_step_cap || null, modelByUser: s.agent_model_by_user || {} };
}

// One sentence for "no key", wherever it is said: whose key, and who can add it.
export const NO_KEY = 'No AI key is saved for this workspace. AI features run on your workspace\'s own Claude, OpenAI or Gemini key: an owner or admin can add one under Settings → AI.';

router.post('/runs/start', requireOrg, async (req, res) => {
  try {
    // The key comes FIRST: AI runs on the workspace's own OpenAI key, and without one
    // nothing else about the run matters (this used to be answered after the allowance
    // and the budget, so a workspace without a key could be told about credits instead).
    // The key itself is never sent to the agent: the plan / validate routes below make
    // the model calls.
    // The model the person chose on the form (remembered per person); the run keeps it to the end.
    const chosen = (await agentSettings(req.orgId)).modelByUser[req.auth?.userId] || null;
    const key = await llm.keyFor(req.orgId, process.env, chosen);
    if (!key) return res.status(409).json({ ok: false, code: 'LLM_NOT_CONFIGURED', error: NO_KEY });
    const [usage, settings] = await Promise.all([usageService.monthlyUsage(req.orgId), agentSettings(req.orgId)]);
    const plan = capabilities();
    const usedRuns = usage.totals.agent_run;
    // The limits the workspace set itself (Settings → AI), to keep its own AI bill in check.
    const budget = await usageService.agentBudget(req.orgId, usage.totals);
    if (budget.runsExhausted || budget.tokensExhausted) {
      return res.status(403).json({ ok: false, code: 'BUDGET_REACHED', error: budget.runsExhausted
        ? `This month's limit of AI test-creation runs (${budget.runCap}) is used up. An owner or admin can raise it under Settings → AI.`
        : `This month's AI token budget (${budget.tokenCap.toLocaleString()}) is used up. An owner or admin can raise it under Settings → AI.`, budget });
    }
    const stepCap = Math.min(settings.stepCap || plan.agentStepCap || 25, plan.agentStepCap || 25);
    const byok = key.source === 'byok';
    // "Start after a test" (services/agentStartAfterService.js): that test's steps and values, for the
    // assistant's browser. Refused before a run exists, with the reason in words.
    let pre = null;
    if (req.body?.startAfter) {
      try { pre = await startAfter.forRun(req.orgId, req.body.startAfter, req.body?.projectId || null, req.auth); }
      catch (err) { if (err.status && err.code) return res.status(err.status).json({ ok: false, code: err.code, error: err.message }); throw err; }
    }
    const { rows: [run] } = await query(
      `INSERT INTO usage_events (org_id, kind, quantity, meta) VALUES ($1, 'agent_run', 0, $2) RETURNING id`,
      [req.orgId, JSON.stringify({ status: 'started', instruction: String(req.body?.instruction || '').slice(0, 200), projectId: req.body?.projectId || null, byok, stepCap, provider: key.provider, model: key.model, ...(pre ? { startAfter: pre.sessionId } : {}) })]
    );
    res.status(201).json({ ok: true, agentRunId: run.id, stepCap, usedRuns, byok, llm: key.source, model: key.model, ...(plan2.guideOn() ? { protocol: plan2.PROTOCOL } : {}), ...(pre ? { startAfter: pre } : {}) });
  } catch (err) { console.error('agent start error:', err); res.status(500).json({ ok: false, error: 'Internal server error' }); }
});

// Where a run may start: the project's tests it could start after, and (suggest: true, a signed-in
// person only: it spends the workspace's tokens) the one the AI recommends for this instruction.
router.post('/start-after/options', requireOrg, async (req, res) => {
  try {
    const suggest = req.body?.suggest === true;
    if (suggest && (req.auth?.type !== 'user' || !req.auth.userId || req.auth.scope)) return res.status(403).json({ ok: false, code: 'PERSON_REQUIRED', error: 'Sign in to the dashboard to ask for a recommendation.' });
    const chosen = suggest ? (await agentSettings(req.orgId)).modelByUser[req.auth?.userId] || null : null;
    res.json({ ok: true, ...(await startAfter.options({ orgId: req.orgId, userId: req.auth?.userId || null, projectId: req.body?.projectId, instruction: req.body?.instruction, targetUrl: req.body?.targetUrl, suggest, modelPrefer: chosen })) });
  } catch (err) {
    if (err.status && err.code) return res.status(err.status).json({ ok: false, code: err.code, error: err.message });
    console.error('agent start-after options error:', err); res.status(500).json({ ok: false, error: 'Internal server error' });
  }
});

// ---- the agent's thinking, done on the server ----
// A run may ask a bounded number of questions: one plan per turn (plus slack for pauses)
// and up to three validations per turn. The count lives on the run's own row and is raised
// in the same statement that checks the run is this organization's, started, unfinished and
// recent, so it holds across restarts and several backend processes.
const RUN_TTL_MINUTES = 180;
export const callCaps = (stepCap) => ({ plans: stepCap + 10, validations: stepCap * 3 + 10 });

// → { count, stepCap } after counting this call, or null when there is no such run.
async function countCall(req, counter) {
  const id = req.params.id;
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const { rows } = await query(
    `UPDATE usage_events SET meta = jsonb_set(meta, ARRAY[$3::text], to_jsonb(COALESCE((meta->>$3)::int, 0) + 1))
     WHERE id = $1 AND org_id = $2 AND kind = 'agent_run' AND meta->>'status' = 'started'
       AND occurred_at > NOW() - make_interval(mins => $4)
     RETURNING (meta->>$3)::int AS count, COALESCE((meta->>'stepCap')::int, 25) AS step_cap, meta->>'model' AS model`,
    [id, req.orgId, counter, RUN_TTL_MINUTES]);
  return rows[0] ? { count: rows[0].count, stepCap: rows[0].step_cap, model: rows[0].model || null } : null;
}

function llmFailure(res, err) {
  const status = err.code === 'BAD_INPUT' ? 400 : err.code === 'LLM_NOT_CONFIGURED' ? 409 : 502;
  if (status === 502 && !err.code) console.error('agent model error:', err);
  return res.status(status).json({ ok: false, code: err.code || 'LLM_UNAVAILABLE', error: err.code ? err.message : 'The model call failed' });
}

async function think(req, res, kind) {
  try {
    const counter = kind === 'plan' ? 'plans' : 'validations';
    const run = await countCall(req, counter);
    if (!run) return res.status(404).json({ ok: false, error: 'Agent run not found, finished, or too old' });
    if (run.count > callCaps(run.stepCap)[counter]) return res.status(429).json({ ok: false, code: 'RUN_LIMIT', error: 'This run has asked the model as often as a run may. Stop it and review what was recorded.' });
    // The organization's monthly token budget is checked before EVERY model call.
    const month = await usageService.monthlyUsage(req.orgId);
    const budget = await usageService.agentBudget(req.orgId, month.totals);
    if (budget.tokensExhausted) return res.status(403).json({ ok: false, code: 'BUDGET_REACHED', error: `This month's agent token budget (${Number(budget.tokenCap).toLocaleString()}) is used up. An owner or admin can raise it under Settings → AI.`, budget });
    const key = await llm.keyFor(req.orgId, process.env, run.model);
    if (!key) throw Object.assign(new Error(NO_KEY), { code: 'LLM_NOT_CONFIGURED' });
    const b = req.body || {};
    // Which call this is (the checklist, a plan, a check of a step or of a checklist item)
    // and for which protocol: an agent from before protocol 2 gets what it always got.
    const call = plan2.callFor(kind, b);
    const { answer, usage } = await llm.callModel({ key: key.key, provider: key.provider, modelName: llm.modelForCall(call.name, key.provider, key.model), effort: llm.effortFor(call.name), screenshot: b.screenshot, system: call.system, userText: call.userText });
    const tokens = usage.promptTokens + usage.completionTokens;
    if (tokens > 0) await usageService.record(req.orgId, 'agent_tokens', tokens, { meta: { agentRunId: req.params.id, ...usage, kind: call.name } }).catch(() => {});
    return res.json({ ok: true, ...call.clean(answer), tokens });
  } catch (err) { return llmFailure(res, err); }
}
router.post('/runs/:id/plan', requireOrg, (req, res) => think(req, res, 'plan'));
router.post('/runs/:id/validate', requireOrg, (req, res) => think(req, res, 'validate'));

// { count, promptTokens?, completionTokens?, model? } — tokens are what the model reported
// for the step; the response tells the agent whether the organization's budget is spent.
router.post('/runs/:id/steps', requireOrg, async (req, res) => {
  try {
    const count = Math.max(1, Number(req.body?.count) || 1);
    await usageService.record(req.orgId, 'agent_step', count, { meta: { agentRunId: req.params.id } });
    const tokens = Math.max(0, Number(req.body?.promptTokens) || 0) + Math.max(0, Number(req.body?.completionTokens) || 0);
    if (tokens > 0) await usageService.record(req.orgId, 'agent_tokens', tokens, { meta: { agentRunId: req.params.id, promptTokens: Number(req.body?.promptTokens) || 0, completionTokens: Number(req.body?.completionTokens) || 0, model: req.body?.model || null } });
    const usage = await usageService.monthlyUsage(req.orgId);
    const budget = await usageService.agentBudget(req.orgId, usage.totals);
    res.json({ ok: true, budget, exhausted: budget.runsExhausted || budget.tokensExhausted });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

router.post('/runs/:id/finish', requireOrg, async (req, res) => {
  try {
    const { status = 'completed', sessionId = null, steps = null } = req.body || {};
    // The start row is the run's ledger entry: a committed run counts as 1, a rejected one as 0.
    const quantity = status === 'committed' || status === 'completed' ? 1 : 0;
    const { rowCount } = await query(
      `UPDATE usage_events SET quantity = $3, meta = meta || $4::jsonb WHERE id = $1 AND org_id = $2 AND kind = 'agent_run'`,
      [req.params.id, req.orgId, quantity, JSON.stringify({ status, sessionId, steps, finishedAt: new Date().toISOString() })]
    );
    if (!rowCount) return res.status(404).json({ ok: false, error: 'Agent run not found' });
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

export default router;

// Org-level agent settings (BYOK OpenAI key, step cap) — mounted under /orgs/current/settings/agent
export const agentSettingsRouter = Router();
async function agentCaps(orgId) {
  const { rows } = await query('SELECT settings FROM organizations WHERE id = $1', [orgId]);
  const s = rows[0]?.settings || {};
  // aiAnalysis: which finished runs get an AI summary by themselves (lib/runAi.js).
  return { monthlyRunCap: s.agent_monthly_run_cap ?? null, monthlyTokenCap: s.agent_monthly_token_cap ?? null, aiAnalysis: ['failures', 'all'].includes(s.ai_analysis) ? s.ai_analysis : 'off', serviceKey: !!String(process.env.OPENAI_API_KEY || '').trim() };
}
// What may be shown about a stored key: that it exists, its last four characters and when
// it was saved. Never the key.
async function keyFacts(orgId) {
  const { rows } = await query('SELECT settings FROM organizations WHERE id = $1', [orgId]);
  const st = rows[0]?.settings || {};
  const last4 = (enc) => { try { return decrypt(enc).slice(-4); } catch { return null; } };
  // `claude`: the Claude (Anthropic) key, when one is saved, and the model chosen for it.
  // `provider`: whose key the AI uses now (Claude when both are saved).
  const claude = st.agent_anthropic_key_enc
    ? { saved: true, keyLast4: last4(st.agent_anthropic_key_enc), keySavedAt: st.agent_anthropic_key_saved_at || null, keyChecked: st.agent_anthropic_key_checked ?? null }
    : { saved: false, keyLast4: null, keySavedAt: null, keyChecked: null };
  const openai = st.agent_openai_key_enc
    ? { openaiSaved: true, keyLast4: last4(st.agent_openai_key_enc), keySavedAt: st.agent_openai_key_saved_at || null, keyChecked: st.agent_openai_key_checked ?? null }
    : { openaiSaved: false, keyLast4: null, keySavedAt: null, keyChecked: null };
  // `google`: the Gemini key, when one is saved.
  const google = st.agent_google_key_enc
    ? { saved: true, keyLast4: last4(st.agent_google_key_enc), keySavedAt: st.agent_google_key_saved_at || null, keyChecked: st.agent_google_key_checked ?? null }
    : { saved: false, keyLast4: null, keySavedAt: null, keyChecked: null };
  return { byok: claude.saved || openai.openaiSaved || google.saved, ...openai, google, claude: { ...claude, model: llm.claudeModel(st), models: llm.CLAUDE_MODELS }, provider: claude.saved ? 'anthropic' : openai.openaiSaved ? 'openai' : google.saved ? 'google' : null };
}
// `aiAvailable`: can a model call be made for this workspace at all. The pages ask this
// one fact before offering an AI form, and never say where a key comes from.
// `models`: what a run may be asked with, from the keys saved (the default first);
// `myModel`: the one this person chose on the Create with AI form, or the default.
const settingsAnswer = async (orgId, userId = null) => {
  const [s, facts, caps, { rows }] = await Promise.all([agentSettings(orgId), keyFacts(orgId), agentCaps(orgId), query('SELECT settings FROM organizations WHERE id = $1', [orgId])]);
  const models = llm.availableModels(rows[0]?.settings || {});
  const mine = s.modelByUser[userId];
  // `defaultModel`: the workspace's default (Settings → AI), the first of `models`.
  return { ok: true, ...facts, stepCap: s.stepCap, ...caps, aiAvailable: facts.byok || caps.serviceKey, models, defaultModel: models[0]?.id || null, myModel: models.some(m => m.id === mine) ? mine : models[0]?.id || null };
};
agentSettingsRouter.get('/', requireOrg, async (req, res) => {
  try { res.json(await settingsAnswer(req.orgId, req.auth?.userId)); } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});
// The model a person wants their next AI runs asked with (any member: it is chosen on the
// Create with AI form). Remembered per person; a run keeps the model it started with.
agentSettingsRouter.put('/model', requireOrg, async (req, res) => {
  try {
    if (req.auth?.type !== 'user' || !req.auth.userId) return res.status(403).json({ ok: false, code: 'PERSON_REQUIRED', error: 'Sign in to the dashboard to choose a model.' });
    const { rows } = await query('SELECT settings FROM organizations WHERE id = $1', [req.orgId]);
    const model = String(req.body?.model || '');
    if (!llm.availableModels(rows[0]?.settings || {}).some(m => m.id === model)) return res.status(400).json({ ok: false, code: 'MODEL_NOT_AVAILABLE', error: 'That model cannot be used: the workspace has no key for it.' });
    await query(`UPDATE organizations SET settings = jsonb_set(settings, '{agent_model_by_user}', COALESCE(settings->'agent_model_by_user', '{}'::jsonb) || jsonb_build_object($2::text, $3::text)), updated_at = NOW() WHERE id = $1`, [req.orgId, req.auth.userId, model]);
    res.json(await settingsAnswer(req.orgId, req.auth.userId));
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});
agentSettingsRouter.patch('/', requireOrg, requireRole('owner', 'admin'), async (req, res) => {
  try {
    const { openaiApiKey, anthropicApiKey, googleApiKey, claudeModel, defaultModel, stepCap, monthlyRunCap, monthlyTokenCap, aiAnalysis } = req.body || {};
    const patch = {};
    const [factsBefore, capsBefore] = await Promise.all([keyFacts(req.orgId), agentCaps(req.orgId)]);
    const hadKey = factsBefore.openaiSaved, hadClaude = factsBefore.claude.saved, hadGoogle = factsBefore.google.saved;
    if (aiAnalysis !== undefined) {
      if (!['off', 'failures', 'all'].includes(aiAnalysis)) return res.status(400).json({ ok: false, error: "aiAnalysis must be 'off', 'failures' or 'all'" });
      patch.ai_analysis = aiAnalysis;
    }
    if (openaiApiKey !== undefined) {
      const key = openaiApiKey ? String(openaiApiKey).trim() : '';
      if (key) {
        if (/^sk-ant-/.test(key)) return res.status(400).json({ ok: false, code: 'BAD_KEY', error: 'That is a Claude key: paste it in the Claude key box.' });
        if (!/^sk-[A-Za-z0-9_-]{16,}$/.test(key)) return res.status(400).json({ ok: false, code: 'BAD_KEY', error: 'That does not look like an OpenAI API key. It starts with "sk-" and has no spaces.' });
        // Asked of OpenAI before it is kept: a key that is wrong or has no access is said so
        // now, not in the middle of someone's first run.
        const check = await llm.checkKey(key);
        if (check.ok === false) return res.status(400).json({ ok: false, code: 'KEY_REFUSED', error: check.message });
        patch.agent_openai_key_enc = encrypt(key);
        patch.agent_openai_key_saved_at = new Date().toISOString();
        patch.agent_openai_key_checked = check.ok === true;       // null-ish (false) when OpenAI could not be reached
      } else { patch.agent_openai_key_enc = null; patch.agent_openai_key_saved_at = null; patch.agent_openai_key_checked = null; }
    }
    if (claudeModel !== undefined) {
      if (!llm.CLAUDE_MODELS.includes(claudeModel)) return res.status(400).json({ ok: false, error: `claudeModel must be one of ${llm.CLAUDE_MODELS.join(', ')}` });
      patch.agent_claude_model = claudeModel;
    }
    if (googleApiKey !== undefined) {
      const key = googleApiKey ? String(googleApiKey).trim() : '';
      if (key) {
        if (/^sk-/.test(key)) return res.status(400).json({ ok: false, code: 'BAD_KEY', error: 'That is a Claude or OpenAI key: paste it in its own box.' });
        if (!/^[A-Za-z0-9_-]{30,}$/.test(key)) return res.status(400).json({ ok: false, code: 'BAD_KEY', error: 'That does not look like a Gemini API key (from Google AI Studio; it usually starts with "AIza" and has no spaces).' });
        const check = await llm.checkGoogleKey(key);
        if (check.ok === false) return res.status(400).json({ ok: false, code: 'KEY_REFUSED', error: check.message });
        patch.agent_google_key_enc = encrypt(key);
        patch.agent_google_key_saved_at = new Date().toISOString();
        patch.agent_google_key_checked = check.ok === true;
      } else { patch.agent_google_key_enc = null; patch.agent_google_key_saved_at = null; patch.agent_google_key_checked = null; }
    }
    // The workspace's default model: any offered model the workspace has a key for. Each person
    // may still choose another on the Create with AI form.
    if (defaultModel !== undefined) {
      const { rows } = await query('SELECT settings FROM organizations WHERE id = $1', [req.orgId]);
      if (!llm.availableModels(rows[0]?.settings || {}).some(m => m.id === defaultModel)) return res.status(400).json({ ok: false, code: 'MODEL_NOT_AVAILABLE', error: 'That model cannot be the default: the workspace has no key for it.' });
      patch.agent_default_model = defaultModel;
      if (llm.CLAUDE_MODELS.includes(defaultModel)) patch.agent_claude_model = defaultModel;
    }
    if (anthropicApiKey !== undefined) {
      const key = anthropicApiKey ? String(anthropicApiKey).trim() : '';
      if (key) {
        if (!/^sk-ant-[A-Za-z0-9_-]{16,}$/.test(key)) return res.status(400).json({ ok: false, code: 'BAD_KEY', error: 'That does not look like a Claude API key. It starts with "sk-ant-" and has no spaces.' });
        const check = await llm.checkClaudeKey(key, claudeModel || factsBefore.claude.model);
        if (check.ok === false) return res.status(400).json({ ok: false, code: 'KEY_REFUSED', error: check.message });
        patch.agent_anthropic_key_enc = encrypt(key);
        patch.agent_anthropic_key_saved_at = new Date().toISOString();
        patch.agent_anthropic_key_checked = check.ok === true;
      } else { patch.agent_anthropic_key_enc = null; patch.agent_anthropic_key_saved_at = null; patch.agent_anthropic_key_checked = null; }
    }
    if (stepCap !== undefined) patch.agent_step_cap = stepCap ? Math.max(1, Math.min(100, Number(stepCap))) : null;
    if (monthlyRunCap !== undefined) patch.agent_monthly_run_cap = monthlyRunCap ? Math.max(0, Math.floor(Number(monthlyRunCap))) : null;
    if (monthlyTokenCap !== undefined) patch.agent_monthly_token_cap = monthlyTokenCap ? Math.max(0, Math.floor(Number(monthlyTokenCap))) : null;
    await query(`UPDATE organizations SET settings = settings || $2::jsonb, updated_at = NOW() WHERE id = $1`, [req.orgId, JSON.stringify(patch)]);
    // The audit log says THAT each thing changed. The key itself never goes near it.
    const ai = { type: 'settings', name: 'AI' };
    if (patch.agent_openai_key_enc) await audit.record(req, { action: 'settings.ai_key_saved', target: ai, details: { provider: 'openai' } });
    else if (patch.agent_openai_key_enc === null && hadKey) await audit.record(req, { action: 'settings.ai_key_removed', target: ai, details: { provider: 'openai' } });
    if (patch.agent_google_key_enc) await audit.record(req, { action: 'settings.ai_key_saved', target: ai, details: { provider: 'google' } });
    else if (patch.agent_google_key_enc === null && hadGoogle) await audit.record(req, { action: 'settings.ai_key_removed', target: ai, details: { provider: 'google' } });
    if (patch.agent_anthropic_key_enc) await audit.record(req, { action: 'settings.ai_key_saved', target: ai, details: { provider: 'anthropic' } });
    else if (patch.agent_anthropic_key_enc === null && hadClaude) await audit.record(req, { action: 'settings.ai_key_removed', target: ai, details: { provider: 'anthropic' } });
    if (patch.agent_default_model) await audit.record(req, { action: 'settings.ai_limits_changed', target: ai, details: { defaultModel: patch.agent_default_model } });
    else if (patch.agent_claude_model && patch.agent_claude_model !== factsBefore.claude.model) await audit.record(req, { action: 'settings.ai_limits_changed', target: ai, details: { claudeModel: patch.agent_claude_model } });
    if (patch.ai_analysis !== undefined && patch.ai_analysis !== capsBefore.aiAnalysis) await audit.record(req, { action: 'settings.ai_analysis_changed', target: ai, details: { from: capsBefore.aiAnalysis, to: patch.ai_analysis } });
    const limits = { stepCap: patch.agent_step_cap, monthlyRunCap: patch.agent_monthly_run_cap, monthlyTokenCap: patch.agent_monthly_token_cap };
    if (Object.values(limits).some(v => v !== undefined)) await audit.record(req, { action: 'settings.ai_limits_changed', target: ai, details: { ...limits, cleared: Object.keys(limits).filter(k => limits[k] === null) } });
    res.json(await settingsAnswer(req.orgId, req.auth?.userId));
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});
