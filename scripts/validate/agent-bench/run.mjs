#!/usr/bin/env node
// Runs the AI agent against every task of the benchmark site and prints pass / fail per
// task with turns, model calls and tokens.
//
//   node scripts/validate/agent-bench/run.mjs                    scripted stand-in for the model (no key needed)
//   node scripts/validate/agent-bench/run.mjs --replay           … and replay each run's recorded steps with the replay engine
//   node --env-file=.env scripts/validate/agent-bench/run.mjs --model real --runs 3
//   … --model real --root /path/to/another/checkout              the agent AND prompts of that checkout (e.g. main, for old against new)
//   … --model real --set complex                                 the complex instructions of complex.mjs (real model only)
//   --task hotel-a   one task (a prefix is enough)      --json out.json   the numbers and, for a real model, every turn
//   --max-usd 5      (real model) stop when the calls so far cost more, at the model's list price       --headed
//   --provider anthropic --claude-model claude-sonnet-5-5   (real model) Claude with ANTHROPIC_API_KEY instead of OpenAI;
//                    the model defaults to the product's default (claude-opus-5-5)
//
// With --model real the model is asked through the checkout's own backend code
// (services/agentLlm.js and, when it has one, agentPlanV2.js), in this process: no server
// or database. The key is read from the environment (OPENAI_API_KEY, or ANTHROPIC_API_KEY with
// --provider anthropic) and never printed.
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { startBench } from './site.mjs';
import { TASKS, scriptedPlanner, verdict } from './tasks.mjs';
import { COMPLEX, judgeComplex } from './complex.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback = null) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(opt('root', path.join(here, '../../..')));
const mode = opt('model', 'scripted');
const complex = opt('set') === 'complex';
const runs = Number(opt('runs', mode === 'real' && !complex ? 3 : 1));
const only = opt('task');
const load = (rel) => import(pathToFileURL(path.join(root, rel)).href);
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };

const { runAgent, Signal } = await load('runner/src/agent/loop.js');
const llm = await load('backend/src/services/agentLlm.js');
const plan2 = await load('backend/src/services/agentPlanV2.js').catch(() => null);
const guided = !!plan2 && !opt('legacy');

if (complex && mode !== 'real') { console.error('The complex set has no script: run it with --model real.'); process.exit(2); }
// --provider anthropic | openai | google; --model-id names any model of that provider (--claude-model
// is the older name for Claude's). The key: ANTHROPIC_API_KEY, OPENAI_API_KEY or GOOGLE_API_KEY.
const provider = ['anthropic', 'google'].includes(opt('provider')) ? opt('provider') : 'openai';
const keyVar = { anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY', google: 'GOOGLE_API_KEY' }[provider];
const asked = typeof opt('model-id') === 'string' ? opt('model-id') : typeof opt('claude-model') === 'string' ? opt('claude-model') : null;
const modelName = asked || (provider === 'anthropic' ? (llm.DEFAULT_CLAUDE_MODEL || 'claude-opus-5-5') : provider === 'google' ? 'gemini-4-carbon' : llm.model());
if (mode === 'real' && !String(process.env[keyVar] || '').trim()) {
  console.error(`${keyVar} is not set: the real-model benchmark cannot run. Nothing was measured.`);
  process.exit(2);
}

// What the real calls have cost so far, at the model's list price in USD per million tokens
// in / out (Claude: tokens read from the cache cost a tenth). A quota or billing answer, or
// the ceiling, ends the whole benchmark.
const PRICES = { 'gpt-4o': [2.5, 10], 'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [0.1, 0.5],
  'gpt-6.2-astra': [8, 40], 'gpt-6.2-sol': [2, 10], 'gemini-4-carbon': [4, 20], 'gemini-4-neon': [3, 15] };      // list prices read 2026-12-08
const [pin, pout] = PRICES[modelName] || [2.5, 10];
// Priced call by call at the model that answered it (the quick checks may be a smaller model).
const spend = { in: 0, cached: 0, out: 0, usdIn: 0, usd: () => spend.usdIn };
const ceiling = Number(opt('max-usd', 5));
class Halt extends Error {}

// The model, asked the way the checkout's backend asks it. `trace` gets one entry per call.
function realPlanner(trace) {
  const stats = { plans: 0, goals: 0, validations: 0, tokens: 0 };
  const key = process.env[keyVar].trim();
  const ask = async (kind, input) => {
    const call = plan2 && guided ? plan2.callFor(kind, input) : { name: kind, system: kind === 'plan' ? llm.PLAN_SYSTEM : llm.VALIDATE_SYSTEM, userText: kind === 'plan' ? llm.buildPlanUser(input) : llm.buildValidateUser(input), clean: kind === 'plan' ? llm.cleanPlan : (a) => ({ success: a?.success === true, observation: String(a?.observation || '') }) };
    for (let i = 1; ; i++) {
      try {
        const { answer, usage } = await llm.callModel({ key, provider, modelName: llm.modelForCall ? llm.modelForCall(call.name, provider, modelName) : modelName, effort: llm.effortFor ? llm.effortFor(call.name) : undefined, screenshot: input.screenshot, system: call.system, userText: call.userText });
        const tokens = usage.promptTokens + usage.completionTokens;
        stats.tokens += tokens;
        { const [ci, co] = PRICES[usage.model] || [pin, pout]; spend.usdIn = (spend.usdIn || 0) + ((usage.promptTokens - (usage.cachedTokens || 0)) * ci + (usage.cachedTokens || 0) * ci / 10 + usage.completionTokens * co) / 1e6; }
        spend.in += usage.promptTokens; spend.cached += usage.cachedTokens || 0; spend.out += usage.completionTokens;
        let out;
        try { out = call.clean(answer); } catch (err) { if (process.env.BENCH_DEBUG) console.error(`bad answer to ${call.name}: ${JSON.stringify(answer).slice(0, 1500)}`); throw err; }
        trace.push({ call: call.name, tokens, ...(call.name.startsWith('plan') ? { result: input.lastResult, notices: input.notices, checklist: (input.checklist || []).map(c => `${c.id}:${c.state}`).join(' '), plan: out.plan, reasoning: out.reasoning, action: out.action, done: out.done, items_done: out.items_done, not_achievable: out.not_achievable, hitl: out.hitl_required ? out.hitl_reason : undefined } : call.name === 'goals' ? { items: out.items, questions: out.questions } : { asked: input.goal?.text || input.intendedAction?.type, success: out.success, observation: out.observation }) });
        if (spend.usd() > ceiling) throw new Halt(`the calls so far cost about $${spend.usd().toFixed(2)}, over the ceiling of $${ceiling}`);
        return { ...out, tokens };
      } catch (err) {
        if (err instanceof Halt) throw err;
        if (err.code === 'LLM_KEY_REFUSED' || (err.code === 'LLM_LIMITED' && /quota|billing|insufficient/i.test(err.message))) throw new Halt(`${provider} refused the call (${err.code}): ${String(err.message).slice(0, 160)}`);
        if (i >= 5) throw err;
        await new Promise(r => setTimeout(r, err.code === 'LLM_LIMITED' ? 20000 : 2000 * i));      // a rate limit passes within a minute
      }
    }
  };
  const planner = { stats, plan: (input) => { stats.plans += 1; return ask('plan', input); }, validate: (input) => { stats.validations += 1; return ask('validate', input); } };
  if (guided) planner.goals = (input) => { stats.goals += 1; return ask('plan', input); };
  return planner;
}

async function replay(actions) {
  const { executeJob } = await load('runner/src/engine/testExecutor.js');
  const failed = [];
  const reporter = { stepResult: async (_r, res) => { if (res.status === 'failed') failed.push(`${res.sequence}: ${String(res.error || res.errorMessage || '').split('\n')[0]}`); }, runStatus: async () => {}, networkLog: async () => {} };
  const steps = actions.map((a, i) => ({ id: `s${i + 1}`, sequence: i + 1, action_type: a.actionType, url: a.url, value: a.value, input_type: a.inputType, locator_type: a.locatorType, ...Object.fromEntries((a.locatorValues || []).map((s, k) => [`locator_value_${k + 1}`, s])) }));
  await executeJob({ runId: `bench-${Date.now()}`, actions: steps, variables: {} }, { reporter });
  return failed;
}

// Written after every run, so a benchmark that is cut short keeps what it measured.
const save = () => { if (typeof opt('json') === 'string') fs.writeFileSync(opt('json'), JSON.stringify({ mode, provider, model: modelName, guided, root, halted, spend: { in: spend.in, out: spend.out, usd: Number(spend.usd().toFixed(2)) }, rows }, null, 2)); };
const site = await startBench();
const rows = [];
let halted = null;
const tasks = (complex ? COMPLEX : TASKS).filter(t => !only || String(only).split(',').some(o => t.id.startsWith(o)));
try {
  for (const task of tasks) {
    if (halted) break;
    for (let n = 1; n <= runs; n++) {
      site.reset();
      const now = new Date();
      const trace = [];
      const planner = mode === 'real' ? realPlanner(trace) : scriptedPlanner(task, { now, guided });
      const confirm = new Signal(), stop = new Signal(), resume = new Signal();
      const pauses = []; let list = [], lastUrl = '';
      const started = Date.now();
      let result = null, error = null;
      try {
        result = await runAgent({
          instruction: task.instruction(now), targetUrl: task.url || `${site.url}${task.path}`, planner, confirm, stop, resume, maxSteps: Number(opt('steps', 30)), variables: task.variables || {},
          browserOptions: { headless: !opt('headed'), overlay: false },
          // Nobody is there to help: a pause ends the run, as a person would have had to step in.
          emit: async (type, payload) => { if (type === 'HITL_REVIEW') confirm.set(); if (type === 'HITL_MID') { pauses.push(payload.reason); stop.set(); } if (type === 'CHECKLIST') list = payload.items; if (type === 'SCREENSHOT' && payload.url) lastUrl = payload.url; if (type === 'ACTION_LOGGED' && payload.url) lastUrl = payload.url; },
        });
      } catch (err) { if (err instanceof Halt) { halted = err.message; break; } error = String(err.message || err).split('\n')[0]; }
      const v = error ? { pass: false, why: error } : complex ? judgeComplex(task, { ends: site.ends(), lastUrl, actions: result.actions, now }) : verdict(task, site.ends(), now);
      const row = { task: task.id, run: n, pass: v.pass, why: [v.why, pauses[0] ? `paused: ${pauses[0]}` : ''].filter(Boolean).join(' | '), ended: result?.ended || 'error', turns: result?.turns ?? 0, steps: result?.actions.length ?? 0,
        calls: planner.stats.plans + planner.stats.goals + planner.stats.validations, plans: planner.stats.plans + planner.stats.goals, validations: planner.stats.validations, tokens: planner.stats.tokens ?? 0,
        checklist: list.length ? `${list.filter(i => i.state === 'done').length}/${list.length}` : '-', seconds: Math.round((Date.now() - started) / 1000) };
      if (mode !== 'real' && plan2) {      // what the planner was sent, in characters, in the old and the new form
        const inputs = planner.stats.inputs || [];
        row.promptCharsOld = median(inputs.map(i => llm.buildPlanUser(i).length)) + llm.PLAN_SYSTEM.length;
        row.promptCharsNew = median(inputs.map(i => plan2.buildPlanUser(i).length)) + plan2.PLAN_SYSTEM.length;
      }
      if (opt('replay') && result && v.pass && !complex) {
        site.reset();
        const failed = await replay(result.actions);
        const again = verdict(task, site.ends(), now);
        row.replay = !failed.length && again.pass ? 'same end state' : `DIFFERENT: ${failed[0] || again.why}`;
      }
      rows.push({ ...row, ...(mode === 'real' ? { instruction: task.instruction(now), finalChecklist: list, steps_recorded: (result?.actions || []).filter(a => a.actionType !== 'storage-snapshot').map(a => `${a.actionType} ${String(a.value ?? '').slice(0, 40)} ${String(a.locatorValues?.[0] ?? '').slice(0, 50)}`), trace } : {}) });
      save();
      console.log(`${row.pass ? 'PASS' : 'FAIL'}  ${task.id.padEnd(18)} run ${n}  turns ${String(row.turns).padStart(2)}  steps ${String(row.steps).padStart(3)}  calls ${String(row.calls).padStart(3)} (plans ${row.plans}, checks ${row.validations})  tokens ${row.tokens}  checklist ${row.checklist}  ${row.ended}${row.replay ? `  replay: ${row.replay}` : ''}${row.promptCharsNew ? `  prompt chars old ${row.promptCharsOld} / new ${row.promptCharsNew}` : ''}${mode === 'real' ? `  ($${spend.usd().toFixed(2)} so far)` : ''}${row.pass ? '' : `\n      ${row.why.slice(0, 500)}`}`);
    }
  }
} finally { await site.close(); }

const passed = rows.filter(r => r.pass).length;
console.log(`\n${mode} model${mode === 'real' ? ` ${modelName}` : ''}, ${guided ? 'guided agent (protocol 2)' : 'agent without the guide'}, ${root}`);
if (halted) console.log(`STOPPED EARLY: ${halted}. The rows above are all that was measured.`);
if (mode === 'real') console.log(`tokens in ${spend.in} (${spend.cached} from the cache), out ${spend.out}: about $${spend.usd().toFixed(2)} at ${modelName}'s list price`);
console.log(`median seconds a run ${median(rows.map(r => r.seconds))}`);
console.log(`pass rate ${passed}/${rows.length}   median turns ${median(rows.map(r => r.turns))}   median calls ${median(rows.map(r => r.calls))}   median tokens ${median(rows.map(r => r.tokens))}`);
save();
process.exit(halted ? 3 : passed === rows.length ? 0 : 1);
