import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSession, createPlatform, PlatformError, startRefusal, readableError } from './session.js';

// A stand-in platform that records every call, and a stand-in run.
function fakePlatform(over = {}) {
  const calls = [];
  const defaults = {
    agentStart: () => ({ agentRunId: 'run-1', stepCap: 7 }), createSession: () => 'sess-1', dashboardUrl: () => 'https://app.example',
    postActions: (id, actions) => actions.map((a, i) => ({ id: `id-${a.clientId}`, clientId: a.clientId, sequence: i + 1 })),
  };
  const p = new Proxy({}, { get: (_, name) => async (...args) => { calls.push([name, ...args]); return (over[name] || defaults[name] || (() => undefined))(...args); } });
  return { p, calls, names: () => calls.map(c => c[0]) };
}
const steps = [{ sequence: 1, actionType: 'navigate', clientId: 'a' }, { sequence: 2, actionType: 'click', clientId: 'b' }, { sequence: 3, actionType: 'fill', clientId: 'c' }];
const fakeRun = (saved, { fail = null } = {}) => async (o) => { for (const s of steps) { await o.onAction(s); } await o.onStep(); await o.onStep(); if (fail) throw fail; await o.emit('HITL_REVIEW', { summary: {} }); return { saved, actions: steps, turns: 2 }; };
const collect = () => { const events = []; return { events, emit: async (type, payload) => { events.push([type, payload]); } }; };

test('saved: steps are posted as they happen, unticked ones removed, the test completed and the run billed', async () => {
  const { p, calls, names } = fakePlatform(); const { events, emit } = collect();
  let seen;
  const r = await runSession({ platform: p, instruction: 'Buy a hat', targetUrl: 'https://shop.example', projectId: 'proj', emit, excluded: () => ['b', 'unknown'], run: async (o) => { seen = o; return fakeRun(true)(o); } });
  assert.deepEqual(r, { status: 'committed', sessionId: 'sess-1' });
  assert.equal(seen.maxSteps, 7, "the platform's step cap is the run's limit");
  assert.deepEqual(names(), ['agentStart', 'createSession', 'tagSession', 'postActions', 'postActions', 'postActions', 'completeSession', 'deleteAction', 'agentFinish', 'dashboardUrl', 'agentSteps'], 'the recording is closed when the agent stops, before the person decides');
  assert.deepEqual(events.map(e => e[0]), ['SESSION', 'HITL_REVIEW', 'SAVING', 'COMMITTED']);
  assert.deepEqual(calls.find(c => c[0] === 'deleteAction'), ['deleteAction', 'id-b']);
  assert.deepEqual(calls.find(c => c[0] === 'agentFinish'), ['agentFinish', 'run-1', 'committed', 'sess-1', 2]);
  assert.deepEqual(calls.at(-1), ['agentSteps', 'run-1', 2]);
  assert.deepEqual(events.at(-1), ['COMMITTED', { session_id: 'sess-1', session_url: 'https://app.example/sessions/sess-1', saved_steps: 2, removed_steps: 1 }]);
});

test('a step the platform did not confirm is sent again with the next one, once', async () => {
  let n = 0;
  const { p, calls } = fakePlatform({ postActions: (id, actions) => { n += 1; if (n === 2) throw new PlatformError('boom', { status: 502 }); return actions.map(a => ({ id: `id-${a.clientId}`, clientId: a.clientId })); } });
  const { emit } = collect();
  const run = async (o) => { for (const s of steps) { try { await o.onAction(s); } catch { /* the loop swallows it */ } } return { saved: true, actions: steps, turns: 1 }; };
  await runSession({ platform: p, instruction: 'x', targetUrl: 'u', projectId: 'p', emit, run });
  const posts = calls.filter(c => c[0] === 'postActions').map(c => c[2].map(a => a.clientId));
  assert.deepEqual(posts, [['a'], ['b'], ['b', 'c']]);
});

test('discarded: the test is deleted and the run is not billed', async () => {
  const { p, calls, names } = fakePlatform(); const { events, emit } = collect();
  const r = await runSession({ platform: p, instruction: 'x', targetUrl: 'u', projectId: 'p', emit, run: fakeRun(false) });
  assert.equal(r.status, 'rejected');
  assert.ok(names().indexOf('completeSession') < names().indexOf('deleteSession'), 'closed at review, then deleted on discard');
  assert.deepEqual(calls.find(c => c[0] === 'agentFinish'), ['agentFinish', 'run-1', 'rejected', null, 2]);
  assert.equal(events.at(-1)[0], 'DISCARDED');
});

test('a refusal to start is told in words and nothing is created', async () => {
  const { p, names } = fakePlatform({ agentStart: () => { throw new PlatformError('No OpenAI key is set up for the AI agent.', { status: 409, code: 'LLM_NOT_CONFIGURED' }); } });
  const { events, emit } = collect();
  const r = await runSession({ platform: p, instruction: 'x', targetUrl: 'u', projectId: 'p', emit, run: fakeRun(true) });
  assert.equal(r.status, 'error'); assert.deepEqual(names(), ['agentStart']);
  assert.match(events.at(-1)[1].message, /No OpenAI key/);
  assert.match(startRefusal(new PlatformError('Upgrade.', { code: 'PLAN_REQUIRED', payload: { requiredPlan: 'pro' } })), /needs the pro plan\. Upgrade\./);
});

test('a run that breaks is reported as an error, with what was turned in so far', async () => {
  const { p, calls } = fakePlatform(); const { events, emit } = collect();
  const r = await runSession({ platform: p, instruction: 'x', targetUrl: 'u', projectId: 'p', emit, run: fakeRun(true, { fail: new Error('browser crashed') }) });
  assert.equal(r.status, 'error');
  assert.deepEqual(calls.find(c => c[0] === 'agentFinish'), ['agentFinish', 'run-1', 'error', 'sess-1', 2]);
  assert.deepEqual(events.at(-1), ['ERROR', { message: 'browser crashed', session_id: 'sess-1' }]);
  assert.ok(calls.some(c => c[0] === 'completeSession'), 'what was recorded is kept as a finished recording, not left "recording"');
});

test('a model call that fails for a passing reason is asked again; a budget refusal is not', async () => {
  let plans = 0;
  const { p } = fakePlatform({ plan: () => { plans += 1; if (plans < 3) throw new PlatformError('busy', { status: 502, code: 'LLM_UNAVAILABLE' }); return { action: { type: 'wait' } }; }, validate: () => { throw new PlatformError('budget', { status: 403, code: 'BUDGET_REACHED' }); } });
  const { emit } = collect(); let planned, refused;
  await runSession({ platform: p, instruction: 'x', targetUrl: 'u', projectId: 'p', emit, wait: async () => {}, run: async (o) => { planned = await o.planner.plan({}); try { await o.planner.validate({}); } catch (e) { refused = e.code; } return { saved: false, actions: [], turns: 0 }; } });
  assert.equal(plans, 3); assert.equal(planned.action.type, 'wait'); assert.equal(refused, 'BUDGET_REACHED');
});

test('the platform client sends the token in the header and turns answers into errors with their code', async () => {
  const seen = [];
  const f = async (url, init) => { seen.push([url, init]); return { ok: false, status: 403, json: async () => ({ ok: false, code: 'CAP_REACHED', error: 'Too many projects' }) }; };
  const p = createPlatform('https://app.example/', 'tok', f);
  await assert.rejects(p.createSession('p', 'x'.repeat(500)), e => e instanceof PlatformError && e.code === 'CAP_REACHED' && e.status === 403);
  assert.equal(seen[0][0], 'https://app.example/api/sessions');
  assert.equal(seen[0][1].headers.Authorization, 'Bearer tok');
  assert.equal(JSON.parse(seen[0][1].body).title.length, 120);
  await assert.rejects(createPlatform('https://x', 't', async () => { throw new Error('ENOTFOUND'); }).agentStart('i', 'p'), e => e.code === 'UNREACHABLE');
});

test('a run that failed before its first turn leaves no half-made test behind', async () => {
  const { p, names } = fakePlatform(); const { events, emit } = collect();
  const r = await runSession({ platform: p, instruction: 'x', targetUrl: 'u', projectId: 'p', emit, run: async () => { throw new Error('the model has no credit'); } });
  assert.equal(r.status, 'error'); assert.equal(r.sessionId, null);
  assert.ok(names().includes('deleteSession'));
  assert.equal(events.at(-1)[1].session_id, null);
});

test('where nobody may be watching, an unanswered pause stops the run and an unanswered review discards it', async () => {
  const { p } = fakePlatform(); const { events, emit } = collect(); const timers = [];
  const setTimer = (fn, ms) => { timers.push({ fn, ms }); return { unref() {} }; };
  let seen;
  await runSession({ platform: p, instruction: 'x', targetUrl: 'u', projectId: 'p', emit, pausePatienceMs: 600000, reviewPatienceMs: 900000, setTimer, clearTimer: () => {},
    run: async (o) => { seen = o; await o.emit('HITL_MID', { reason: 'captcha' }); assert.equal(timers.at(-1).ms, 600000); timers.at(-1).fn(); assert.equal(o.stop.isSet, true);
      await o.emit('HITL_REVIEW', { summary: {} }); assert.equal(timers.at(-1).ms, 900000); timers.at(-1).fn(); assert.equal(o.reject.isSet, true); return { saved: false, actions: [], turns: 1 }; } });
  assert.deepEqual(events.map(e => e[0]), ['SESSION', 'HITL_MID', 'NOTICE', 'HITL_REVIEW', 'NOTICE', 'DISCARDED']);
  assert.match(events[2][1].text, /10 minutes/); assert.match(events[4][1].text, /15 minutes/);
  // and with no patience set (the desktop app) nothing is timed
  const t2 = []; await runSession({ platform: fakePlatform().p, instruction: 'x', targetUrl: 'u', projectId: 'p', emit: async () => {}, setTimer: (fn, ms) => { t2.push(ms); return {}; }, run: async (o) => { await o.emit('HITL_MID', {}); await o.emit('HITL_REVIEW', {}); return { saved: false, actions: [], turns: 1 }; } });
  assert.deepEqual(t2, []);
});

test('an error is one readable line; a guarded address is explained', () => {
  assert.equal(readableError(new Error('page.goto: net::ERR_NAME_NOT_RESOLVED at https://nope.example/\nCall log:\n  - navigating')), 'net::ERR_NAME_NOT_RESOLVED at https://nope.example/');
  assert.match(readableError(new Error('page.goto: net::ERR_BLOCKED_BY_CLIENT at http://10.0.0.1/'), { guarded: true }), /cannot open private, local or internal addresses/);
  assert.equal(readableError(new Error('page.goto: net::ERR_BLOCKED_BY_CLIENT at http://x/')), 'net::ERR_BLOCKED_BY_CLIENT at http://x/');
  assert.equal(readableError(null), 'The run stopped');
});
