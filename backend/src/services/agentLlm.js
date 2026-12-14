// The agent's model calls, made HERE so an organization's OpenAI key never leaves the
// server (it used to be handed to the agent, and so to any member). The agent on the
// customer's machine sends what it sees (screenshot, element list, history) and gets the
// next action back. Prompts moved unchanged from the Python agent (browser-agent
// claude_client.py), plus the VARIABLE RULE.
import { query } from '../db/connection.js';
import { decrypt } from '../lib/crypto.js';
import { isVariableName, MAX_VARIABLES } from '../lib/agentRules.js';
import Anthropic from '@anthropic-ai/sdk';

// `anthropic(key)`: a Claude client for one workspace's key (a stand-in in the tests).
export const deps = { query: (...a) => query(...a), fetch: (...a) => fetch(...a), anthropic: (key) => new Anthropic({ apiKey: key, maxRetries: 1, timeout: 120_000 }) };

// The planner's prompt for agent processes from BEFORE protocol 2 (desktop apps up to 1.1.7),
// kept word for word: they send the old inputs and understand only these actions. The
// prompt of today's agent is PLAN_SYSTEM in agentPlanV2.js.
export const PLAN_SYSTEM_LEGACY = `You are an autonomous browser QA agent. Execute browser interactions to fulfill a QA instruction.

At each step you receive: the original instruction, action history, a browser screenshot, a numbered ELEMENTS list (interactive elements extracted from the live DOM with their CSS selectors), and active tab info.

Respond with ONLY valid JSON:
{
  "reasoning": string,
  "plan": string,
  "action": {
    "type": string,
    "element_index": integer|null,
    "value": string|null,
    "masked": boolean,
    "storage_key": string|null,
    "storage_scope": "cookie"|"localStorage"|"sessionStorage"|null,
    "expected_value": string|null,
    "tab_index": integer|null,
    "target_index": integer|null,
    "delta_x": integer|null,
    "delta_y": integer|null,
    "ref_sequence": integer|null,
    "request_index": integer|null,
    "expected_status": integer|null,
    "method": string|null
  },
  "done": boolean,
  "hitl_required": boolean,
  "hitl_reason": string|null
}

Action types:
  on an element (element_index required):
    click, dblclick, rightclick
    hover        – rest the pointer on an element to reveal a menu or tooltip before the next click
    fill         – type value into a text field
    select       – choose the option whose text is value in a <select>
    check        – set a checkbox or radio; value "true" or "false"
    upload       – put a file on a [input:file] element (kind=file); value is a file name such as
                   "invoice.pdf" or "photo.png". A placeholder file of that type is used.
    drag         – drag this element onto another: target_index = the element to drop on
                   (kind=drop-target marks containers that accept drops)
    drag-offset  – press on this element and move by delta_x / delta_y pixels (sliders, resize handles)
    assert-element-visible – record a check that this element is shown
    spacing-check – record the gap between this element and a second one (target_index), as
                   it is now; the replay fails when the gap changes by more than 4px
    visual-check  – record a design check: this element is the page's version of a Figma
                   node. value = the Figma node id from the instruction ("12:345", or the
                   Figma link containing node-id). Pick the element that corresponds to the
                   node as a whole (the card, not a word inside it).
  on the page (element_index null, except press):
    press        – a key: value is "Enter", "Escape", "Tab", "ArrowDown", "Backspace", "Control+a"…
                   element_index = the field to press it in, or null to press it on the page
    navigate, wait
    scroll       – value is pixels to scroll down (negative = up), or "top" / "bottom".
                   element_index = a scrollable element, or null for the page. Only needed to
                   load more content; clicking an element scrolls to it by itself.
    assert-text-visible  – record a check that the text in value is shown somewhere on the page
    assert-text-not-visible – record a check that the text in value is NOT shown anywhere
    assert-element-not-visible – record a check that an element is gone. It is no longer in
                   ELEMENTS, so set ref_sequence to the "sequence" of the ACTION HISTORY step
                   that acted on that element (the banner you closed, the row you deleted).
    assert-url-contains  – record a check that the address contains value (e.g. "/dashboard")
    assert-network-request – record a check that an API call was made and answered with its
                   status: request_index = its number in NETWORK CALLS (expected_status only if
                   the instruction names one). The call must already be in the list.
    assert-network-not-called – record a check that NO call matching the URL pattern in value
                   (e.g. "*/api/orders*", optional method) was made by the last step
    assert-cookie, assert-storage, switch-tab, close-tab

━━━ LOCATOR RULE — NO GUESSING ━━━
The ELEMENTS list is extracted from the live DOM right now. Every button, input, link,
and dropdown currently visible on the page is in this list with a pre-computed CSS selector.

Elements marked kind=content are not controls (headings, images, text, sections): use them
for assert-element-visible, spacing-check and visual-check, not for click or fill.

For click / dblclick / rightclick / hover / fill / select / check / upload / drag / drag-offset / assert-element-visible / spacing-check / visual-check actions:
  • Scan the ELEMENTS list and find the target element by its text or type.
  • Set element_index to its index number. The engine uses the pre-computed selector — you do NOT need to supply a selector.
  • If the element you need is NOT in the list, it does not exist yet (hidden in a drawer/modal).
    → Plan an action to reveal it first (click the button that opens it, then wait 1000ms).

For navigate / wait / assert-text-visible / assert-text-not-visible / assert-element-not-visible / assert-url-contains / assert-network-* / assert-cookie / assert-storage / switch-tab / close-tab:
  • Set element_index to null.
  • For navigate: set value to the URL.
  • For wait: set value to milliseconds (e.g. "1000").

DATE RULE: active_tab.today shows today's date. next_weekend_checkin and next_weekend_checkout
are the exact date strings to use for hotel searches (e.g. 'Friday October 3, 2026').
For date pickers: find the day cell in ELEMENTS whose aria-label matches the target date.
Click next-month arrow only if the current calendar month does not show the target date.
Never advance more than 2 months for 'next weekend'.

CHECK RULE: when the instruction asks to verify, check, confirm or expect something on the
page, record it with an assert-* action once the screenshot shows it. An assert is recorded
only if it is true right now, so do not assert something that has not appeared yet.
A page load caused by your click or key press is recorded for you; never add a navigate for it.

SECRET RULE: an element marked secret=… is a password / card / one-time-code field. Its
value is stored as a {{variable}}, never as text; set masked=true when you fill it.

VARIABLE RULE: VARIABLES lists values the operator supplied for this run (a login, a
password, a card number) by NAME only; you are never shown what they hold. To type one,
use fill with value exactly "{{NAME}}". The engine types the real value and the recorded
step keeps the placeholder. Never invent a login, password or code: if the page needs one
that is not in VARIABLES, set hitl_required=true and say which one is missing.

WAIT RULE: after clicking something that opens a drawer, dialog, or overlay,
always emit a wait action (value: "1000") so the animation completes before the next interaction.

NEVER include credential values in reasoning or plan.
Set done=true ONLY after the screenshot confirms the goal is fully achieved.
Set hitl_required=true for CAPTCHA, MFA, SMS, or truly unresolvable state.
`;

export const PLAN_SYSTEM = PLAN_SYSTEM_LEGACY;

export const VALIDATE_SYSTEM = `You validate whether a browser action succeeded.
Respond with ONLY valid JSON: { "success": boolean, "observation": string }

success=true when ANY of these is true:
- The screenshot clearly shows the action's intended effect (button clicked, field filled, etc.)
- The page navigated to a different URL or clearly different state (form submitted, login processed)
- A modal/drawer closed or a new one opened as expected
- An error message appeared after a form submission (the submission itself succeeded — the error is the result)

success=false ONLY when the action clearly had no effect: element was invisible, click had no response, the page is identical to before the action.
`;

const short = (v, n) => String(v ?? '').slice(0, n);

export const model = (env = process.env) => env.AGENT_OPENAI_MODEL || 'gpt-4o';
// Any OpenAI-compatible endpoint (a company gateway, a stand-in for tests).
export const baseUrl = (env = process.env) => String(env.AGENT_OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
const imageDetail = (env = process.env) => (['low', 'high', 'auto'].includes(env.AGENT_IMAGE_DETAIL) ? env.AGENT_IMAGE_DETAIL : 'low');

// Every model the AI assistant can be asked with. A model is offered
// (`listed`) only once it completes the harder tasks, real sites included (scripts/validate/agent-bench
// --set complex). Haiku was taken off the list for looping on one real site; it still answers the
// quick yes/no checks (modelForCall). Not yet listed: the current OpenAI and Google flagships, until
// they are measured with a key (they can be called, for that measurement).
export const MODELS = [
  { id: 'claude-sonnet-5-5', provider: 'anthropic', label: 'Claude Sonnet 5.5', listed: true },
  { id: 'claude-opus-5-5', provider: 'anthropic', label: 'Claude Opus 5.5', listed: true },
  // Both passed 13/13 of the harder tasks on 2026-12-08 (Sol about 13 cents a test, Astra about 42).
  { id: 'gpt-6.2-sol', provider: 'openai', label: 'OpenAI GPT-6.2 Sol', listed: true },
  { id: 'gpt-6.2-astra', provider: 'openai', label: 'OpenAI GPT-6.2 Astra', listed: true },
  // Offered without the bench.
  { id: 'gemini-4-carbon', provider: 'google', label: 'Google Gemini 4 Carbon', listed: true },
  { id: 'gemini-4-neon', provider: 'google', label: 'Google Gemini 4 Neon', listed: true },
];
const modelInfo = (id) => MODELS.find(m => m.id === id) || null;
export const providerOf = (id) => modelInfo(id)?.provider || (/^claude-/.test(String(id)) ? 'anthropic' : /^gemini-/.test(String(id)) ? 'google' : 'openai');
// Sonnet is the default since 2026-12-08: on the bench it matched Opus at half the price.
export const CLAUDE_MODELS = MODELS.filter(m => m.provider === 'anthropic' && m.listed).map(m => m.id);
export const DEFAULT_CLAUDE_MODEL = 'claude-sonnet-5-5';
export const claudeModel = (settings = {}) => (CLAUDE_MODELS.includes(settings?.agent_claude_model) ? settings.agent_claude_model : DEFAULT_CLAUDE_MODEL);
// The Google key (Gemini), stored like the others. Gemini models are called through Google's
// own API; AGENT_GOOGLE_BASE_URL points it elsewhere (a stand-in for tests).
export const googleBaseUrl = (env = process.env) => String(env.AGENT_GOOGLE_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');

// Whose key a model call uses: the workspace's own (stored encrypted). AI runs on
// the workspace's own key; this server supplies none unless OPENAI_API_KEY is set. A
// workspace may save an OpenAI key, a Claude (Anthropic) key, or both; with both, Claude
// is used (said on the Settings page). The `OPENAI_API_KEY` fallback below stays for local
// development and the stand-in model of the checks; production sets no such variable, and
// no page or message may mention it. `null` when there is no key: the run cannot start.
// → { key, source: 'byok' | 'service', provider: 'anthropic' | 'openai', model }
// `prefer`: the model the person chose for this run (availableModels lists what may be
// chosen). A model whose key is not saved is ignored and the usual order applies.
export async function keyFor(orgId, env = process.env, prefer = null) {
  const { rows } = await deps.query('SELECT settings FROM organizations WHERE id = $1', [orgId]);
  const st = rows[0]?.settings || {};
  const open = (enc) => { try { return enc ? decrypt(enc) || null : null; } catch { return null; } };
  const keys = { anthropic: open(st.agent_anthropic_key_enc), openai: open(st.agent_openai_key_enc), google: open(st.agent_google_key_enc) };
  // The person's choice, then the workspace's default model, when the workspace has its key.
  const offered = availableModels(st, env).map(m => m.id);
  for (const want of [prefer, st.agent_default_model]) {
    if (want && offered.includes(want)) return { key: keys[providerOf(want)], source: 'byok', provider: providerOf(want), model: want };
  }
  if (keys.anthropic) return { key: keys.anthropic, source: 'byok', provider: 'anthropic', model: claudeModel(st) };
  if (keys.openai) return { key: keys.openai, source: 'byok', provider: 'openai', model: openaiDefault(env) };
  if (keys.google) { const g = MODELS.find(m => m.provider === 'google' && m.listed); if (g) return { key: keys.google, source: 'byok', provider: 'google', model: g.id }; }
  const ours = String(env.OPENAI_API_KEY || '').trim();
  return ours ? { key: ours, source: 'service', provider: 'openai', model: model(env) } : null;
}
// An OpenAI key's model when nothing is chosen: the first listed OpenAI model, else the one
// this server was set up with (gpt-4o, kept until a newer one passes the harder tasks).
const openaiDefault = (env = process.env) => MODELS.find(m => m.provider === 'openai' && m.listed)?.id || model(env);

// The models a run may be asked with, from the keys the workspace saved (stored settings,
// not decrypted), LISTED models only: the workspace default first. → [{ id, provider, label }]
export function availableModels(settings = {}, env = process.env) {
  const has = { anthropic: !!settings?.agent_anthropic_key_enc, openai: !!settings?.agent_openai_key_enc, google: !!settings?.agent_google_key_enc };
  const list = MODELS.filter(m => m.listed && has[m.provider]).map(({ id, provider, label }) => ({ id, provider, label }));
  const first = list.find(m => m.id === settings?.agent_default_model) || list.find(m => m.id === claudeModel(settings) && has.anthropic);
  return first ? [first, ...list.filter(m => m !== first)] : list;
}

// Is this a Claude key Anthropic accepts, for the model chosen? Asking for the model's
// description costs no tokens. Same answers as checkKey.
export async function checkClaudeKey(key, modelName = DEFAULT_CLAUDE_MODEL) {
  try {
    await deps.anthropic(key).models.retrieve(modelName);
    return { ok: true };
  } catch (err) {
    const said = short(err?.error?.error?.message || err?.message || '', 200);
    if (err instanceof Anthropic.AuthenticationError) return { ok: false, message: `Anthropic does not accept this key. ${said}`.trim() };
    if (err instanceof Anthropic.PermissionDeniedError || err instanceof Anthropic.NotFoundError) return { ok: false, message: `This key cannot use the model the AI assistant needs (${modelName}). ${said}`.trim() };
    return { ok: null };
  }
}

// Is this key one OpenAI accepts? → { ok: true } | { ok: false, message } | { ok: null }
// (null: OpenAI could not be asked; the key is kept and the first run will tell).
export async function checkKey(key, env = process.env) {
  try {
    const res = await deps.fetch(`${baseUrl(env)}/models/${encodeURIComponent(model(env))}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) });
    if (res.ok) return { ok: true };
    const data = await res.json().catch(() => ({}));
    const said = String(data?.error?.message || '').slice(0, 200);
    if (res.status === 401) return { ok: false, message: `OpenAI does not accept this key. ${said}`.trim() };
    if (res.status === 403 || res.status === 404) return { ok: false, message: `This key cannot use the model the agent needs (${model(env)}). ${said}`.trim() };
    return { ok: null };
  } catch { return { ok: null }; }
}

export function networkLines(calls) {
  const lines = (Array.isArray(calls) ? calls : []).slice(0, 40).map(c => {
    const status = c.status == null ? 'pending' : c.status === 0 ? 'failed' : c.status;
    const op = c.operation ? ` [${short(c.operation, 80)}]` : '';
    const times = c.count > 1 ? ` ×${c.count}` : '';
    const after = c.anchor_sequence ? `after step ${c.anchor_sequence} (${c.anchor_type})` : 'before the first step';
    return `  ${c.index}: ${short(c.method, 10)} ${short(c.url_pattern, 300)}${op} → ${status}${times}  (${after})`;
  });
  return lines.length ? lines.join('\n') : '  (none)';
}

// The planner's view of one turn, as text. The element line format is relied on by the
// prompt: `index: [tag:type] text='…'  selector=…  checked=…  kind=…  secret=NAME`.
export function buildPlanUser({ instruction, history, elements, storageContext, activeTab, networkCalls, operatorNotes, variables }) {
  const elemLines = (Array.isArray(elements) ? elements : []).slice(0, 400).map(e => {
    const label = e.type ? `[${e.tag}:${e.type}]` : `[${e.tag}]`;
    let extra = '';
    if (e.checked != null) extra += `  checked=${e.checked ? 'true' : 'false'}`;
    if (e.kind) extra += `  kind=${e.kind}`;
    if (e.secret_name) extra += `  secret=${e.secret_name}`;
    return `  ${e.index}: ${label} text=${JSON.stringify(short(e.text, 50))}  selector=${short(e.selector, 300)}${extra}`;
  });
  const notes = Array.isArray(operatorNotes) && operatorNotes.length
    ? `OPERATOR NOTES (from the person watching this run, oldest first; follow them, the latest wins over the instruction where they disagree):\n${operatorNotes.slice(-20).map(n => `  - ${short(n, 1000)}`).join('\n')}\n\n` : '';
  const names = (Array.isArray(variables) ? variables : []).filter(isVariableName).slice(0, MAX_VARIABLES);
  return `INSTRUCTION: ${short(instruction, 4000)}\n\n${notes}`
    + `VARIABLES (names only; type one with fill value "{{NAME}}"): ${names.length ? names.join(', ') : '(none)'}\n\n`
    + `ACTION HISTORY:\n${JSON.stringify(Array.isArray(history) ? history : [], null, 2)}\n\n`
    + `ACTIVE TAB: ${JSON.stringify(activeTab || {})}\n\n`
    + `STORAGE CONTEXT: ${JSON.stringify(storageContext || {})}\n\n`
    + `ELEMENTS (from live DOM — pick by index):\n${elemLines.length ? elemLines.join('\n') : '  (none visible)'}\n\n`
    + `NETWORK CALLS (API calls the page made — pick by index for assert-network-request):\n${networkLines(networkCalls)}\n\n`
    + 'Current screenshot is attached. What is your next action?';
}

export function buildValidateUser({ intendedAction, pageOutline }) {
  return `INTENDED ACTION: ${JSON.stringify(intendedAction || {})}\n\nPAGE OUTLINE AFTER ACTION:\n${short(pageOutline, 20000)}\n\nScreenshot after action is attached. Did the action succeed?`;
}

const IMAGE = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;

// One call to the model: JSON in, JSON out. Throws { code } the routes turn into answers.
// `provider` / `modelName` come from keyFor; without them the call is OpenAI's, as before.
// `effort` (Claude only): how long the model may think. A plan gets 'medium', a check 'low'.
export async function callModel({ key, provider = 'openai', modelName = null, effort = 'medium', system, userText, screenshot, env = process.env }) {
  if (typeof screenshot !== 'string' || !IMAGE.test(screenshot) || screenshot.length > 8_000_000) throw Object.assign(new Error('screenshot must be a PNG or JPEG data URL under 6 MB'), { code: 'BAD_INPUT' });
  if (provider === 'anthropic') {
    const [, kind, data] = screenshot.match(/^data:image\/(png|jpeg);base64,(.*)$/);
    return callClaude({ key, modelName, effort: claudeEffort(effort, env), system, maxTokens: 8000, json: true,
      content: [{ type: 'image', source: { type: 'base64', media_type: `image/${kind}`, data } }, { type: 'text', text: userText }] });
  }
  if (provider === 'google') {
    const [, kind, data] = screenshot.match(/^data:image\/(png|jpeg);base64,(.*)$/);
    return callGemini({ key, modelName, system, parts: [{ inlineData: { mimeType: `image/${kind}`, data } }, { text: userText }], maxTokens: 8000, json: true, env });
  }
  const use = modelName || model(env);
  let res;
  try {
    res = await deps.fetch(`${baseUrl(env)}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({
        model: use, ...openaiLength(use, 1024), response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: system }, { role: 'user', content: [{ type: 'image_url', image_url: { url: screenshot, detail: imageDetail(env) } }, { type: 'text', text: userText }] }],
      }),
    });
  } catch (err) { throw Object.assign(new Error(`The model did not answer: ${err.message}`), { code: 'LLM_UNAVAILABLE' }); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = short(data?.error?.message || `HTTP ${res.status}`, 300);
    // 401: the key is wrong (theirs or ours); 429: out of quota or rate limited.
    throw Object.assign(new Error(res.status === 401 ? `OpenAI refused the API key: ${msg}` : res.status === 429 ? `OpenAI is limiting this key (quota or rate): ${msg}` : `OpenAI answered ${res.status}: ${msg}`),
      { code: res.status === 401 ? 'LLM_KEY_REFUSED' : res.status === 429 ? 'LLM_LIMITED' : 'LLM_UNAVAILABLE', upstream: res.status });
  }
  let parsed;
  try { parsed = JSON.parse(data?.choices?.[0]?.message?.content || ''); } catch { throw Object.assign(new Error('The model answered with something that is not JSON'), { code: 'LLM_BAD_ANSWER' }); }
  return { answer: parsed, usage: { promptTokens: Number(data?.usage?.prompt_tokens) || 0, completionTokens: Number(data?.usage?.completion_tokens) || 0, model: use, cachedTokens: Number(data?.usage?.prompt_tokens_details?.cached_tokens) || 0 } };
}
// gpt-4o takes max_tokens and a temperature; the newer OpenAI models think before answering and
// take max_completion_tokens (room for the thinking too) and no sampling settings.
const legacyOpenai = (id) => /^gpt-4/.test(String(id));
const openaiLength = (id, n) => (legacyOpenai(id) ? { max_tokens: n } : { max_completion_tokens: Math.max(n, 8000) });

// A text-only call (run analysis, the chat about a run): no picture. `json: true` asks for
// and parses a JSON object; otherwise the answer is the model's text. Same error codes as
// callModel.
export async function callText({ key, provider = 'openai', messages, json = true, maxTokens = 700, modelName = null, env = process.env }) {
  if (provider === 'anthropic') {
    // The OpenAI form of the conversation: system lines first, then user / assistant turns.
    const system = messages.filter(m => m.role === 'system').map(m => String(m.content)).join('\n\n');
    const turns = messages.filter(m => m.role !== 'system').map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content) }));
    const last = turns.pop();
    // Thinking is part of a Claude answer, so the room for it is larger than OpenAI's.
    return callClaude({ key, modelName, effort: claudeEffort('low', env), system, history: turns, content: [{ type: 'text', text: last?.content || '' }], maxTokens: Math.max(maxTokens, 4000), json });
  }
  if (provider === 'google') {
    const system = messages.filter(m => m.role === 'system').map(m => String(m.content)).join('\n\n');
    const turns = messages.filter(m => m.role !== 'system').map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.content) }] }));
    return callGemini({ key, modelName, system, contents: turns, maxTokens: Math.max(maxTokens, 4000), json, env });
  }
  const use = modelName || model(env);
  let res;
  try {
    res = await deps.fetch(`${baseUrl(env)}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({ model: use, ...openaiLength(use, maxTokens), ...(legacyOpenai(use) ? { temperature: 0.2 } : {}), ...(json ? { response_format: { type: 'json_object' } } : {}), messages }),
    });
  } catch (err) { throw Object.assign(new Error(`The model did not answer: ${err.message}`), { code: 'LLM_UNAVAILABLE' }); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = short(data?.error?.message || `HTTP ${res.status}`, 300);
    throw Object.assign(new Error(res.status === 401 ? `OpenAI refused the API key: ${msg}` : res.status === 429 ? `OpenAI is limiting this key (quota or rate): ${msg}` : `OpenAI answered ${res.status}: ${msg}`),
      { code: res.status === 401 ? 'LLM_KEY_REFUSED' : res.status === 429 ? 'LLM_LIMITED' : 'LLM_UNAVAILABLE', upstream: res.status });
  }
  const content = String(data?.choices?.[0]?.message?.content || '');
  const usage = { promptTokens: Number(data?.usage?.prompt_tokens) || 0, completionTokens: Number(data?.usage?.completion_tokens) || 0, model: use };
  if (!json) {
    if (!content.trim()) throw Object.assign(new Error('The model answered with nothing'), { code: 'LLM_BAD_ANSWER' });
    return { answer: content.trim(), usage };
  }
  try { return { answer: JSON.parse(content), usage }; } catch { throw Object.assign(new Error('The model answered with something that is not JSON'), { code: 'LLM_BAD_ANSWER' }); }
}

// How long Claude may think, by call: choosing the next action and making the checklist
// need judgement; checking that a step worked is quick.
export const effortFor = (callName) => (['validate', 'judge'].includes(callName) ? 'low' : 'medium');

// AGENT_CLAUDE_EFFORT overrides every call's effort (to measure, or to make runs faster).
const EFFORTS = ['low', 'medium', 'high'];
const claudeEffort = (wanted, env = process.env) => (EFFORTS.includes(env.AGENT_CLAUDE_EFFORT) ? env.AGENT_CLAUDE_EFFORT : EFFORTS.includes(wanted) ? wanted : 'medium');

// The first JSON object in a model's text: Claude is asked for JSON only and answers so,
// but a fenced block or a sentence around it is read too.
export function jsonFrom(text) {
  const t = String(text || '').trim();
  try { return JSON.parse(t); } catch { /* look inside */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* not JSON */ } }
  throw Object.assign(new Error('The model answered with something that is not JSON'), { code: 'LLM_BAD_ANSWER' });
}

// One call to Claude with the workspace's own key. The system prompt is the same on every
// call of a run, so it is cached: later turns read it at a tenth of the price. Tokens
// reported = everything read (cached or not) + everything written, the same count the
// monthly limit uses for OpenAI. Errors carry the same codes as OpenAI's.
// One call to Gemini with the workspace's own Google key (generateContent). `parts`: one user
// turn (a picture and the text); `contents`: a whole conversation (text calls). Same error codes.
async function callGemini({ key, modelName, system, parts = null, contents = null, maxTokens, json, env = process.env }) {
  const use = providerOf(modelName) === 'google' ? modelName : (MODELS.find(m => m.provider === 'google')?.id);
  let res;
  try {
    res = await deps.fetch(`${googleBaseUrl(env)}/models/${encodeURIComponent(use)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: contents || [{ role: 'user', parts }],
        generationConfig: { maxOutputTokens: maxTokens, ...(json ? { responseMimeType: 'application/json' } : {}) },
      }),
    });
  } catch (err) { throw Object.assign(new Error(`The model did not answer: ${err.message}`), { code: 'LLM_UNAVAILABLE' }); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = short(data?.error?.message || `HTTP ${res.status}`, 300);
    const refused = res.status === 401 || res.status === 403 || /API key not valid|API_KEY_INVALID/i.test(msg);
    throw Object.assign(new Error(refused ? `Google refused the API key: ${msg}` : res.status === 429 ? `Google is limiting this key (quota or rate): ${msg}` : `Google answered ${res.status}: ${msg}`),
      { code: refused ? 'LLM_KEY_REFUSED' : res.status === 429 ? 'LLM_LIMITED' : 'LLM_UNAVAILABLE', upstream: res.status });
  }
  const u = data?.usageMetadata || {};
  const usage = { promptTokens: Number(u.promptTokenCount) || 0, completionTokens: (Number(u.candidatesTokenCount) || 0) + (Number(u.thoughtsTokenCount) || 0), model: use, cachedTokens: Number(u.cachedContentTokenCount) || 0 };
  const cand = data?.candidates?.[0];
  const text = (cand?.content?.parts || []).filter(p => typeof p.text === 'string' && !p.thought).map(p => p.text).join('').trim();
  if (!text) throw Object.assign(new Error(cand?.finishReason === 'SAFETY' ? 'The model declined to answer this request' : 'The model answered with nothing'), { code: 'LLM_BAD_ANSWER', usage });
  if (!json) return { answer: text, usage };
  return { answer: jsonFrom(text), usage };
}

// Is this a Google key that may use the model? Reading the model's description costs nothing.
export async function checkGoogleKey(key, modelName = MODELS.find(m => m.provider === 'google')?.id, env = process.env) {
  try {
    const res = await deps.fetch(`${googleBaseUrl(env)}/models/${encodeURIComponent(modelName)}`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(10_000) });
    if (res.ok) return { ok: true };
    const data = await res.json().catch(() => ({}));
    const said = String(data?.error?.message || '').slice(0, 200);
    if (res.status === 400 || res.status === 401 || res.status === 403) return { ok: false, message: `Google does not accept this key. ${said}`.trim() };
    return { ok: null };
  } catch { return { ok: null }; }
}

// Haiku: the small model the quick checks may use (CHECK_MODEL). It has no server-side fallback,
// so the fallback setting is not sent with it (the API refuses it).
export const HAIKU = 'claude-haiku-5-5';
// The model a call is made with: the run's model, except the quick yes/no checks of a step or
// a checklist item, which Haiku answers on a Claude key (a twentieth of Sonnet's price; the
// bench matched, 2026-12-08). AGENT_CHECK_MODEL=same keeps the run's model for them too.
export function modelForCall(callName, provider, runModel, env = process.env) {
  if (provider !== 'anthropic' || !['judge', 'validate'].includes(callName)) return runModel;
  return String(env.AGENT_CHECK_MODEL || '').toLowerCase() === 'same' ? runModel : HAIKU;
}
async function callClaude({ key, modelName, effort, system, history = [], content, maxTokens, json }) {
  const use = CLAUDE_MODELS.includes(modelName) || modelName === HAIKU ? modelName : DEFAULT_CLAUDE_MODEL;
  let msg;
  try {
    msg = await deps.anthropic(key).beta.messages.create({
      model: use, max_tokens: maxTokens,
      // A request a model declines on safety grounds is answered by a fallback model.
      ...(use === HAIKU ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
      output_config: { effort },
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages: [...history, { role: 'user', content }],
    });
  } catch (err) {
    const said = short(err?.error?.error?.message || err?.message || '', 300);
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) throw Object.assign(new Error(`Anthropic refused the API key: ${said}`), { code: 'LLM_KEY_REFUSED', upstream: err.status });
    if (err instanceof Anthropic.RateLimitError) throw Object.assign(new Error(`Anthropic is limiting this key (quota or rate): ${said}`), { code: 'LLM_LIMITED', upstream: 429 });
    // An account without credit is answered 400, not 429: it is the key's quota all the same.
    if (err instanceof Anthropic.BadRequestError && /credit balance|billing/i.test(said)) throw Object.assign(new Error(`The Anthropic account of this key has no credit left. Add credit in the Claude console (console.anthropic.com, under Billing), or save another key in Settings, then start again. Anthropic said: ${said}`), { code: 'LLM_LIMITED', upstream: 400 });
    if (err instanceof Anthropic.APIError && err.status) throw Object.assign(new Error(`Anthropic answered ${err.status}: ${said}`), { code: 'LLM_UNAVAILABLE', upstream: err.status });
    throw Object.assign(new Error(`The model did not answer: ${said}`), { code: 'LLM_UNAVAILABLE' });
  }
  const u = msg.usage || {};
  const usage = { promptTokens: (Number(u.input_tokens) || 0) + (Number(u.cache_read_input_tokens) || 0) + (Number(u.cache_creation_input_tokens) || 0), completionTokens: Number(u.output_tokens) || 0, model: use, cachedTokens: Number(u.cache_read_input_tokens) || 0 };
  if (msg.stop_reason === 'refusal') throw Object.assign(new Error('The model declined to answer this request'), { code: 'LLM_BAD_ANSWER', usage });
  const text = (msg.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim();
  if (!text) throw Object.assign(new Error(msg.stop_reason === 'max_tokens' ? 'The model ran out of room before answering' : 'The model answered with nothing'), { code: 'LLM_BAD_ANSWER', usage });
  return { answer: json ? jsonFrom(text) : text, usage };
}

// What a plan answer must look like before the agent acts on it.
export function cleanPlan(a) {
  const action = a && typeof a.action === 'object' && a.action ? a.action : null;
  if (!action || typeof action.type !== 'string' || !/^[a-z][a-z-]{1,40}$/.test(action.type)) throw Object.assign(new Error('The model answered without an action'), { code: 'LLM_BAD_ANSWER' });
  return { reasoning: short(a.reasoning, 2000), plan: short(a.plan, 1000), action, done: a.done === true, hitl_required: a.hitl_required === true, hitl_reason: a.hitl_reason ? short(a.hitl_reason, 500) : null };
}
