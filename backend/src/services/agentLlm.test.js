import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encrypt } from '../lib/crypto.js';
import { deps, keyFor, callModel, callText, checkClaudeKey, jsonFrom, effortFor, cleanPlan, buildPlanUser, buildValidateUser, networkLines, PLAN_SYSTEM } from './agentLlm.js';

process.env.SECRET_ENCRYPTION_KEY = 'ab'.repeat(32);
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const answerWith = (content, usage = { prompt_tokens: 900, completion_tokens: 40 }, status = 200) => async (url, init) => {
  answerWith.last = { url, init, body: JSON.parse(init.body) };
  return { ok: status < 300, status, json: async () => (status < 300 ? { choices: [{ message: { content } }], usage } : { error: { message: 'nope' } }) };
};

test("the organization's own key wins; ours is the fallback; none means the run cannot start", async () => {
  deps.query = async () => ({ rows: [{ settings: { agent_openai_key_enc: encrypt('sk-org') } }] });
  assert.deepEqual(await keyFor('o1', { OPENAI_API_KEY: 'sk-ours' }), { key: 'sk-org', source: 'byok', provider: 'openai', model: 'gpt-6.2-sol' });
  deps.query = async () => ({ rows: [{ settings: {} }] });
  assert.deepEqual(await keyFor('o1', { OPENAI_API_KEY: 'sk-ours' }), { key: 'sk-ours', source: 'service', provider: 'openai', model: 'gpt-4o' });
  assert.equal(await keyFor('o1', {}), null);
  deps.query = async () => ({ rows: [{ settings: { agent_openai_key_enc: 'not-a-cipher' } }] });
  assert.deepEqual(await keyFor('o1', { OPENAI_API_KEY: 'sk-ours' }), { key: 'sk-ours', source: 'service', provider: 'openai', model: 'gpt-4o' });
});

test('the model is asked with the key in the header only, and its usage comes back', async () => {
  deps.fetch = answerWith('{"reasoning":"r","plan":"p","action":{"type":"click","element_index":2},"done":false}');
  const { answer, usage } = await callModel({ key: 'sk-secret', system: PLAN_SYSTEM, userText: 'u', screenshot: PNG, env: {} });
  assert.equal(answerWith.last.init.headers.Authorization, 'Bearer sk-secret');
  assert.ok(!answerWith.last.init.body.includes('sk-secret'));
  assert.equal(answerWith.last.body.model, 'gpt-4o');
  assert.equal(answerWith.last.body.messages[1].content[0].image_url.detail, 'low');
  assert.equal(answer.action.type, 'click');
  assert.deepEqual(usage, { promptTokens: 900, completionTokens: 40, model: 'gpt-4o', cachedTokens: 0 });
});

test('a refused key, a limit, a bad picture and a non-JSON answer are told apart', async () => {
  deps.fetch = answerWith('', {}, 401);
  await assert.rejects(callModel({ key: 'k', system: 's', userText: 'u', screenshot: PNG }), e => e.code === 'LLM_KEY_REFUSED' && !/Bearer/.test(e.message));
  deps.fetch = answerWith('', {}, 429);
  await assert.rejects(callModel({ key: 'k', system: 's', userText: 'u', screenshot: PNG }), e => e.code === 'LLM_LIMITED');
  deps.fetch = answerWith('not json');
  await assert.rejects(callModel({ key: 'k', system: 's', userText: 'u', screenshot: PNG }), e => e.code === 'LLM_BAD_ANSWER');
  deps.fetch = async () => { throw new Error('socket hang up'); };
  await assert.rejects(callModel({ key: 'k', system: 's', userText: 'u', screenshot: PNG }), e => e.code === 'LLM_UNAVAILABLE');
  await assert.rejects(callModel({ key: 'k', system: 's', userText: 'u', screenshot: 'https://example.com/x.png' }), e => e.code === 'BAD_INPUT');
});

test('a plan must carry an action', () => {
  assert.throws(() => cleanPlan({ reasoning: 'x' }), e => e.code === 'LLM_BAD_ANSWER');
  assert.throws(() => cleanPlan({ action: { type: 'DROP TABLE' } }), e => e.code === 'LLM_BAD_ANSWER');
  const p = cleanPlan({ reasoning: 'r'.repeat(5000), plan: 'p', action: { type: 'assert-text-visible', value: 'Hi' }, done: 'yes', hitl_required: true, hitl_reason: 'captcha' });
  assert.equal(p.reasoning.length, 2000); assert.equal(p.done, false); assert.equal(p.hitl_required, true); assert.equal(p.action.value, 'Hi');
});

test('the planner sees elements in the agreed line format, variable names only, and operator notes', () => {
  const text = buildPlanUser({
    instruction: 'Sign in', history: [{ sequence: 1, actionType: 'navigate' }],
    elements: [{ index: 0, tag: 'input', type: 'password', text: 'Password', selector: '#pw', secret_name: 'PASSWORD' }, { index: 1, tag: 'input', type: 'checkbox', text: 'Remember', selector: '#r', checked: false }, { index: 2, tag: 'h1', text: 'Welcome', selector: 'h1', kind: 'content' }],
    variables: ['LOGIN_EMAIL', 'not valid', 'LOGIN_PASSWORD'], operatorNotes: ['use the second account'],
    networkCalls: [{ index: 0, method: 'POST', url_pattern: '*/api/login*', status: 200, count: 2, anchor_sequence: 3, anchor_type: 'click' }, { index: 1, method: 'GET', url_pattern: '*/api/me*', status: 0 }],
  });
  assert.match(text, /^ {2}0: \[input:password\] text="Password" {2}selector=#pw {2}secret=PASSWORD$/m);
  assert.match(text, /^ {2}1: \[input:checkbox\] text="Remember" {2}selector=#r {2}checked=false$/m);
  assert.match(text, /^ {2}2: \[h1\] text="Welcome" {2}selector=h1 {2}kind=content$/m);
  assert.match(text, /VARIABLES \(names only[^\n]*\): LOGIN_EMAIL, LOGIN_PASSWORD\n/);
  assert.match(text, /OPERATOR NOTES[^\n]*\n {2}- use the second account/);
  assert.match(text, /0: POST \*\/api\/login\* → 200 ×2 {2}\(after step 3 \(click\)\)/);
  assert.match(text, /1: GET \*\/api\/me\* → failed {2}\(before the first step\)/);
  assert.equal(networkLines([]), '  (none)');
  assert.match(buildValidateUser({ intendedAction: { type: 'click' }, pageOutline: '- button "Save"' }), /PAGE OUTLINE AFTER ACTION:\n- button "Save"/);
});


// ---- Claude (the workspace's own Anthropic key) ----
import Anthropic from '@anthropic-ai/sdk';
const PIXEL = 'data:image/jpeg;base64,/9j/4AAQ';
function claudeStub(reply, seen = []) {
  return (key) => ({
    beta: { messages: { create: async (req) => { seen.push({ key, req }); if (reply instanceof Error) throw reply; return reply; } } },
    models: { retrieve: async (m) => { seen.push({ key, model: m }); if (reply instanceof Error) throw reply; return { id: m }; } },
  });
}
const claudeAnswer = (text, extra = {}) => ({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text }], usage: { input_tokens: 100, cache_read_input_tokens: 900, cache_creation_input_tokens: 0, output_tokens: 50 }, ...extra });

test('a saved Claude key is used before an OpenAI key, with the model the workspace chose', async () => {
  deps.query = async () => ({ rows: [{ settings: { agent_openai_key_enc: encrypt('sk-org'), agent_anthropic_key_enc: encrypt('sk-ant-org'), agent_claude_model: 'claude-sonnet-5-5' } }] });
  assert.deepEqual(await keyFor('o1', {}), { key: 'sk-ant-org', source: 'byok', provider: 'anthropic', model: 'claude-sonnet-5-5' });
  deps.query = async () => ({ rows: [{ settings: { agent_anthropic_key_enc: encrypt('sk-ant-org'), agent_claude_model: 'something-else' } }] });
  assert.equal((await keyFor('o1', {})).model, 'claude-sonnet-5-5', 'an unknown model falls back to the default');
});

test('a Claude plan call sends the picture and the cached system prompt, and counts every token read', async () => {
  const seen = [];
  deps.anthropic = claudeStub(claudeAnswer('{"reasoning":"r","plan":"p","action":{"type":"click","element_index":2},"done":false}'), seen);
  const { answer, usage } = await callModel({ key: 'sk-ant-k', provider: 'anthropic', modelName: 'claude-opus-5-5', effort: 'medium', system: 'SYS', userText: 'USER', screenshot: PIXEL, env: {} });
  assert.equal(answer.action.type, 'click');
  assert.deepEqual(usage, { promptTokens: 1000, completionTokens: 50, model: 'claude-opus-5-5', cachedTokens: 900 });
  const { key, req } = seen[0];
  assert.equal(key, 'sk-ant-k');
  assert.equal(req.model, 'claude-opus-5-5');
  assert.deepEqual(req.output_config, { effort: 'medium' });
  assert.deepEqual(req.system, [{ type: 'text', text: 'SYS', cache_control: { type: 'ephemeral' } }]);
  assert.deepEqual(req.messages[0].content[0], { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: '/9j/4AAQ' } });
  assert.equal(req.messages[0].content[1].text, 'USER');
  assert.equal(req.temperature, undefined, 'no sampling settings: the model refuses them');
});

test('Claude errors carry the same codes as OpenAI errors', async () => {
  const mk = (Cls, status) => new Cls(status, { error: { message: 'nope' } }, 'nope', new Headers());
  deps.anthropic = claudeStub(mk(Anthropic.AuthenticationError, 401));
  await assert.rejects(callModel({ key: 'k', provider: 'anthropic', system: 's', userText: 'u', screenshot: PIXEL }), { code: 'LLM_KEY_REFUSED' });
  deps.anthropic = claudeStub(mk(Anthropic.RateLimitError, 429));
  await assert.rejects(callModel({ key: 'k', provider: 'anthropic', system: 's', userText: 'u', screenshot: PIXEL }), { code: 'LLM_LIMITED' });
  deps.anthropic = claudeStub(mk(Anthropic.BadRequestError, 400));
  await assert.rejects(callModel({ key: 'k', provider: 'anthropic', system: 's', userText: 'u', screenshot: PIXEL }), { code: 'LLM_UNAVAILABLE' });
  deps.anthropic = claudeStub(new Anthropic.BadRequestError(400, { error: { message: 'Your credit balance is too low to access the Anthropic API.' } }, 'Your credit balance is too low to access the Anthropic API.', new Headers()));
  await assert.rejects(callModel({ key: 'k', provider: 'anthropic', system: 's', userText: 'u', screenshot: PIXEL }), { code: 'LLM_LIMITED' });
  deps.anthropic = claudeStub(claudeAnswer('', { stop_reason: 'refusal', content: [] }));
  await assert.rejects(callModel({ key: 'k', provider: 'anthropic', system: 's', userText: 'u', screenshot: PIXEL }), { code: 'LLM_BAD_ANSWER' });
  deps.anthropic = claudeStub(claudeAnswer('I cannot tell.'));
  await assert.rejects(callModel({ key: 'k', provider: 'anthropic', system: 's', userText: 'u', screenshot: PIXEL }), { code: 'LLM_BAD_ANSWER' });
});

test('a Claude text call (summaries, chat) turns the OpenAI-shaped conversation into Claude\'s', async () => {
  const seen = [];
  deps.anthropic = claudeStub(claudeAnswer('It failed at step 3.'), seen);
  const out = await callText({ key: 'k', provider: 'anthropic', modelName: 'claude-sonnet-5-5', json: false, maxTokens: 450, messages: [{ role: 'system', content: 'RULES' }, { role: 'user', content: 'q1' }, { role: 'assistant', content: 'a1' }, { role: 'user', content: 'q2' }], env: {} });
  assert.equal(out.answer, 'It failed at step 3.');
  const { req } = seen[0];
  assert.equal(req.system[0].text, 'RULES');
  assert.deepEqual(req.messages.map(m => m.role), ['user', 'assistant', 'user']);
  assert.equal(req.messages[2].content[0].text, 'q2');
  assert.ok(req.max_tokens >= 4000, 'room for thinking');
  assert.deepEqual(req.output_config, { effort: 'low' });
});

test('checking a Claude key asks for the model, which costs nothing', async () => {
  const seen = [];
  deps.anthropic = claudeStub({}, seen);
  assert.deepEqual(await checkClaudeKey('sk-ant-x', 'claude-sonnet-5-5'), { ok: true });
  assert.equal(seen[0].model, 'claude-sonnet-5-5');
  deps.anthropic = claudeStub(new Anthropic.AuthenticationError(401, { error: { message: 'invalid x-api-key' } }, 'invalid', new Headers()));
  assert.equal((await checkClaudeKey('sk-ant-x')).ok, false);
  deps.anthropic = claudeStub(new Anthropic.APIConnectionError({ message: 'down' }));
  assert.equal((await checkClaudeKey('sk-ant-x')).ok, null);
});

test('JSON is read from a fenced or wrapped answer; effort is low only for checks', () => {
  assert.deepEqual(jsonFrom('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(jsonFrom('Here: {"a":{"b":2}} done'), { a: { b: 2 } });
  assert.throws(() => jsonFrom('no json'), { code: 'LLM_BAD_ANSWER' });
  assert.equal(effortFor('plan2'), 'medium'); assert.equal(effortFor('goals'), 'medium');
  assert.equal(effortFor('validate'), 'low'); assert.equal(effortFor('judge'), 'low');
});

test('a run asks the model the person chose, when the workspace has its key', async () => {
  const { availableModels } = await import('./agentLlm.js');
  const both = { agent_openai_key_enc: encrypt('sk-org'), agent_anthropic_key_enc: encrypt('sk-ant-org'), agent_claude_model: 'claude-sonnet-5-5' };
  deps.query = async () => ({ rows: [{ settings: both }] });
  assert.equal((await keyFor('o1', {}, 'gpt-4o')).model, 'claude-sonnet-5-5', 'a model that is not offered cannot be chosen');
  assert.deepEqual(await keyFor('o1', {}, 'claude-opus-5-5'), { key: 'sk-ant-org', source: 'byok', provider: 'anthropic', model: 'claude-opus-5-5' });
  assert.equal((await keyFor('o1', {}, 'no-such-model')).model, 'claude-sonnet-5-5', 'an unknown choice: the workspace default');
  deps.query = async () => ({ rows: [{ settings: { agent_openai_key_enc: encrypt('sk-org') } }] });
  assert.equal((await keyFor('o1', {}, 'claude-opus-5-5')).provider, 'openai', 'no Claude key: the choice cannot be honoured');
  assert.deepEqual(availableModels(both, {}).map(m => m.id), ['claude-sonnet-5-5', 'claude-opus-5-5', 'gpt-6.2-sol', 'gpt-6.2-astra'], 'only models that passed the harder tasks are offered');
  assert.deepEqual(availableModels({ agent_openai_key_enc: 'x' }, {}).map(m => m.id), ['gpt-6.2-sol', 'gpt-6.2-astra']);
  assert.equal((await keyFor('o1', {})).model, 'gpt-6.2-sol', 'an OpenAI key alone: the first offered OpenAI model');
  assert.deepEqual(availableModels({}, {}), []);
});

test('the quick checks are asked of Haiku on a Claude key; plans keep the run\'s model', async () => {
  const { modelForCall } = await import('./agentLlm.js');
  assert.equal(modelForCall('judge', 'anthropic', 'claude-sonnet-5-5', {}), 'claude-haiku-5-5');
  assert.equal(modelForCall('validate', 'anthropic', 'claude-opus-5-5', {}), 'claude-haiku-5-5');
  assert.equal(modelForCall('plan2', 'anthropic', 'claude-sonnet-5-5', {}), 'claude-sonnet-5-5');
  assert.equal(modelForCall('judge', 'openai', 'gpt-4o', {}), 'gpt-4o');
  assert.equal(modelForCall('judge', 'anthropic', 'claude-sonnet-5-5', { AGENT_CHECK_MODEL: 'same' }), 'claude-sonnet-5-5');
});

test('Haiku is called without the fallback setting it does not accept', async () => {
  let req; deps.anthropic = () => ({ beta: { messages: { create: async (r) => { req = r; return { content: [{ type: 'text', text: '{"success":true,"observation":"ok"}' }], usage: { input_tokens: 10, output_tokens: 2 }, stop_reason: 'end_turn' }; } } } });
  await callModel({ key: 'sk-ant-k', provider: 'anthropic', modelName: 'claude-haiku-5-5', effort: 'low', system: 'S', userText: 'U', screenshot: PIXEL, env: {} });
  assert.equal(req.model, 'claude-haiku-5-5');
  assert.equal(req.fallbacks, undefined); assert.equal(req.betas, undefined);
});


test('the workspace default model is used unless the person chose another; Haiku is not offered', async () => {
  const { availableModels, MODELS, CLAUDE_MODELS } = await import('./agentLlm.js');
  const st = { agent_anthropic_key_enc: encrypt('sk-ant-org'), agent_default_model: 'claude-opus-5-5' };
  deps.query = async () => ({ rows: [{ settings: st }] });
  assert.equal((await keyFor('o1', {})).model, 'claude-opus-5-5');
  assert.equal((await keyFor('o1', {}, 'claude-sonnet-5-5')).model, 'claude-sonnet-5-5', "the person's choice wins");
  assert.deepEqual(availableModels(st, {}).map(m => m.id), ['claude-opus-5-5', 'claude-sonnet-5-5'], 'the default first');
  assert.ok(!CLAUDE_MODELS.includes('claude-haiku-5-5') && !MODELS.some(m => m.listed && m.id === 'claude-haiku-5-5'));
  assert.ok(availableModels(st, {}).every(m => m.label), 'each offered model has a name to show');
});

test('newer OpenAI models are asked without max_tokens or a temperature; gpt-4o as before', async () => {
  const sent = [];
  deps.fetch = async (url, init) => { sent.push(JSON.parse(init.body)); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"success":true,"observation":"ok"}' } }], usage: { prompt_tokens: 5, completion_tokens: 2 } }) }; };
  await callModel({ key: 'sk-x', provider: 'openai', modelName: 'gpt-6.2-sol', system: 'S', userText: 'U', screenshot: PIXEL, env: {} });
  await callModel({ key: 'sk-x', provider: 'openai', modelName: 'gpt-4o', system: 'S', userText: 'U', screenshot: PIXEL, env: {} });
  assert.equal(sent[0].model, 'gpt-6.2-sol'); assert.equal(sent[0].max_tokens, undefined); assert.ok(sent[0].max_completion_tokens >= 8000); assert.equal(sent[0].temperature, undefined);
  assert.equal(sent[1].model, 'gpt-4o'); assert.equal(sent[1].max_tokens, 1024);
});

test('Gemini: the picture and the text go to generateContent with the key in a header; errors carry the usual codes', async () => {
  let call;
  deps.fetch = async (url, init) => { call = { url, init, body: JSON.parse(init.body) }; return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '```json\n{"reasoning":"r","plan":"p","action":{"type":"click","element_index":1},"done":false}\n```' }] } }], usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 40, thoughtsTokenCount: 60, cachedContentTokenCount: 100 } }) }; };
  const { answer, usage } = await callModel({ key: 'AIza-k', provider: 'google', modelName: 'gemini-4-carbon', system: 'SYS', userText: 'USER', screenshot: PIXEL, env: {} });
  assert.match(call.url, /\/models\/gemini-4-carbon:generateContent$/);
  assert.equal(call.init.headers['x-goog-api-key'], 'AIza-k');
  assert.equal(call.body.systemInstruction.parts[0].text, 'SYS');
  assert.equal(call.body.contents[0].parts[0].inlineData.mimeType, 'image/jpeg');
  assert.equal(call.body.contents[0].parts[1].text, 'USER');
  assert.equal(call.body.generationConfig.responseMimeType, 'application/json');
  assert.equal(answer.action.type, 'click');
  assert.deepEqual(usage, { promptTokens: 900, completionTokens: 100, model: 'gemini-4-carbon', cachedTokens: 100 });
  deps.fetch = async () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'API key not valid. Please pass a valid API key.' } }) });
  await assert.rejects(callModel({ key: 'bad', provider: 'google', modelName: 'gemini-4-carbon', system: 'S', userText: 'U', screenshot: PIXEL, env: {} }), { code: 'LLM_KEY_REFUSED' });
  deps.fetch = async () => ({ ok: false, status: 429, json: async () => ({ error: { message: 'Resource exhausted' } }) });
  await assert.rejects(callModel({ key: 'k', provider: 'google', modelName: 'gemini-4-carbon', system: 'S', userText: 'U', screenshot: PIXEL, env: {} }), { code: 'LLM_LIMITED' });
});

test('a Gemini key alone runs on Gemini 4 Carbon; both Gemini models are offered with it', async () => {
  const { availableModels } = await import('./agentLlm.js');
  const st = { agent_google_key_enc: encrypt('AIza-org-key') };
  deps.query = async () => ({ rows: [{ settings: st }] });
  assert.deepEqual(await keyFor('o1', {}), { key: 'AIza-org-key', source: 'byok', provider: 'google', model: 'gemini-4-carbon' });
  assert.equal((await keyFor('o1', {}, 'gemini-4-neon')).model, 'gemini-4-neon');
  assert.deepEqual(availableModels(st, {}).map(m => m.id), ['gemini-4-carbon', 'gemini-4-neon']);
});
