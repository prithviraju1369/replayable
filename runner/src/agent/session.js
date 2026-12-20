// An agent run as the platform sees it: permission and metering, a test that fills as the
// agent works, and what happens to it when the operator saves or discards.
// Ported from the Python agent's routes._run_and_broadcast and platform_client.
import { runAgent, Signal } from './loop.js';

export class PlatformError extends Error {
  constructor(message, { status = 0, code = null, payload = {} } = {}) { super(message); this.status = status; this.code = code; this.payload = payload; }
}

// The platform's API as ONE caller: the signed-in person's own session token.
export function createPlatform(apiUrl, token, fetchFn = fetch) {
  const base = `${String(apiUrl).replace(/\/+$/, '')}/api`;
  async function call(method, path, body = undefined, { timeoutMs = 30000 } = {}) {
    let res;
    try {
      res = await fetchFn(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) { throw new PlatformError(`Could not reach Replayable: ${err.message}`, { code: 'UNREACHABLE' }); }
    const data = await res.json().catch(() => null);
    if (!data) throw new PlatformError(`Replayable answered ${res.status} with something unreadable`, { status: res.status });
    if (!res.ok || data.ok === false) throw new PlatformError(data.error || `${method} ${path} → ${res.status}`, { status: res.status, code: data.code || null, payload: data });
    return data;
  }
  return {
    call,
    agentStart: (instruction, projectId, startAfter = null) => call('POST', '/agent/runs/start', { instruction, projectId, ...(startAfter ? { startAfter } : {}) }),
    agentSteps: (id, count) => call('POST', `/agent/runs/${id}/steps`, { count }),
    agentFinish: (id, status, sessionId, steps) => call('POST', `/agent/runs/${id}/finish`, { status, sessionId, steps }),
    plan: (id, input) => call('POST', `/agent/runs/${id}/plan`, input, { timeoutMs: 120000 }),
    validate: (id, input) => call('POST', `/agent/runs/${id}/validate`, input, { timeoutMs: 120000 }),
    createSession: async (projectId, title) => (await call('POST', '/sessions', { projectId, title: String(title).slice(0, 120) })).session.id,
    tagSession: (id, tags) => call('PATCH', `/sessions/${id}`, { tags }),
    postActions: async (id, actions) => (actions.length ? (await call('PUT', `/sessions/${id}/actions`, { actions })).actions || [] : []),
    deleteAction: (actionId) => call('DELETE', `/sessions/actions/${actionId}`),
    completeSession: (id) => call('PUT', `/sessions/${id}/complete`),
    deleteSession: (id) => call('DELETE', `/sessions/${id}`),
    figmaNode: async (projectId, nodeId, fileKey = null) => (await call('GET', `/projects/${projectId}/figma/nodes/${encodeURIComponent(nodeId)}${fileKey ? `?file=${encodeURIComponent(fileKey)}` : ''}`)).data || {},
    dashboardUrl: async () => String((await call('GET', '/auth/config')).dashboardUrl || '').replace(/\/+$/, '') || null,
  };
}

// A model call that failed for a passing reason is asked again; a refusal is not.
const PASSING = new Set(['UNREACHABLE', 'LLM_UNAVAILABLE', 'LLM_LIMITED', 'LLM_BAD_ANSWER']);
async function patient(fn, { tries = 3, wait = (ms) => new Promise(r => setTimeout(r, ms)) } = {}) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (err) { if (i >= tries || !(PASSING.has(err.code) || err.status >= 500)) throw err; await wait(1500 * i); }
  }
}

// The words for a run that the platform would not start.
export function startRefusal(err) {
  if (err.code === 'PLAN_REQUIRED') return `The AI agent needs the ${err.payload?.requiredPlan || 'right'} plan. ${err.message}`;
  return err.message;
}

// An error as one line a person can read. An address the network guard refused (the cloud
// agent) is explained, not just named.
export function readableError(err, { guarded = false } = {}) {
  const first = String(err?.message || err || 'The run stopped').split('\n')[0].replace(/\u001b\[[0-9;]*m/g, '').trim();
  if (guarded && /ERR_BLOCKED_BY_CLIENT/.test(first)) return 'The agent in the cloud cannot open private, local or internal addresses. Use the desktop app to test sites on your own network.';
  return first.replace(/^(page|locator|browserContext|browser)\.[a-zA-Z]+: /, '') || 'The run stopped';
}

// One whole run. `controls`: { resume, confirm, reject, stop } signals; `notes`: the list
// the operator's messages are pushed to; `excluded()`: clientIds the operator left out.
// `pausePatienceMs` / `reviewPatienceMs`: where nobody may be watching (the cloud), a pause
// that is not answered in time stops the run and a review that is not answered discards
// it. null (the desktop app, where the person is at the machine) waits as long as it takes.
export async function runSession({ platform, instruction, targetUrl, projectId, variables = {}, startAfter = null, emit: tell, controls = {}, notes = [], excluded = () => [], browserOptions = {}, run = runAgent, wait,
  pausePatienceMs = null, reviewPatienceMs = null, guarded = false, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const signals = { resume: controls.resume || new Signal(), confirm: controls.confirm || new Signal(), reject: controls.reject || new Signal(), stop: controls.stop || new Signal() };
  // Where the newer commands (undo, rewind, take control …) reach the loop (commands.js).
  const control = controls.control || null;
  let sessionId = null, agentRunId = null, turns = 0, recordingClosed = false, patience = null, flush = async () => {};
  const minutes = (ms) => Math.round(ms / 60000);
  const watch = (ms, fn) => { if (patience) clearTimer(patience); patience = null; if (ms) { patience = setTimer(fn, ms); patience?.unref?.(); } };
  // Everything the run reports passes here on its way out.
  const emit = async (type, payload = {}) => {
    if (type === 'HITL_REVIEW') {
      // The agent has stopped acting: nothing more will be recorded, so the recording is
      // closed NOW, not when the person gets round to saving. (It used to stay "recording"
      // in the project until then, and for good if they never did.) Saving still removes
      // unticked steps; discarding still deletes the test.
      try { await flush(); await platform.completeSession(sessionId); recordingClosed = true; } catch { /* closed again on save */ }
      watch(reviewPatienceMs, () => { tell('NOTICE', { text: `Nobody reviewed the steps for ${minutes(reviewPatienceMs)} minutes, so the run was discarded.` }); signals.reject.set(); });
    } else if (type === 'HITL_MID') {
      watch(pausePatienceMs, () => { tell('NOTICE', { text: `Nobody answered for ${minutes(pausePatienceMs)} minutes, so the run was stopped.` }); signals.stop.set(); });
    } else if (type === 'RESUMED' || type === 'CONTINUED') watch(null);
    // The person is driving the browser (take control): each thing they do is an answer.
    else if (type === 'INPUT_DONE' && patience) watch(pausePatienceMs, () => { tell('NOTICE', { text: `Nobody answered for ${minutes(pausePatienceMs)} minutes, so the run was stopped.` }); signals.stop.set(); });
    return tell(type, payload);
  };
  try {
    // 1. Permission and metering: the platform decides whether this organization may run the agent.
    let start;
    try { start = await platform.agentStart(instruction, projectId, startAfter); } catch (err) { throw new Error(startRefusal(err)); }
    // "Start after a test": the platform answers with that test's steps and values. A platform that
    // does not know of it answers without them, and the run would begin on a blank page.
    if (startAfter && !(Array.isArray(start.startAfter?.steps) && start.startAfter.steps.length)) throw new Error('This server cannot start a run after another test yet.');
    agentRunId = start.agentRunId;

    // 2. The test exists from the start and fills as the agent works, so a crash mid-run
    //    leaves a partial test instead of nothing.
    sessionId = await platform.createSession(projectId, instruction);
    try { await platform.tagSession(sessionId, ['agent']); } catch { /* a tag is not worth failing over */ }
    await emit('SESSION', { session_id: sessionId });      // whoever watches the run can close this test if the run dies

    // Steps go out as they happen. One the platform did not confirm stays queued and is sent
    // again with the next step; each carries a clientId the backend inserts once.
    const pending = [], actionIds = new Map();
    flush = async () => {
      if (!pending.length) return;
      const batch = [...pending];
      const stored = await platform.postActions(sessionId, batch);
      pending.splice(0, batch.length);
      for (const row of Array.isArray(stored) ? stored : []) if (row.clientId && row.id) actionIds.set(row.clientId, row.id);
    };
    const planner = {
      plan: (input) => patient(() => platform.plan(agentRunId, input), { wait }),
      validate: (input) => patient(() => platform.validate(agentRunId, input), { wait }),
    };
    // A platform that speaks protocol 2 also makes the checklist (one more plan call, inside
    // the same limit). An older platform does not say so, and the run is as it always was.
    if (Number(start.protocol) >= 2) planner.goals = (input) => patient(() => platform.plan(agentRunId, input), { wait });

    // A step taken out of the recording (undo, rewind) goes from the platform's copy too: a
    // step not sent yet is simply not sent; one already stored is deleted.
    const onRemove = async (clientIds) => {
      const gone = new Set(clientIds);
      for (let k = pending.length - 1; k >= 0; k--) if (gone.has(pending[k].clientId)) pending.splice(k, 1);
      try { await flush(); } catch { /* sent again with the next step */ }
      for (const clientId of clientIds) {
        const id = actionIds.get(clientId);
        if (!id) continue;
        try { await platform.deleteAction(id); actionIds.delete(clientId); } catch { /* removed on save at the latest (see excluded) */ }
      }
    };
    const result = await run({
      instruction, targetUrl, planner, emit, ...signals, control, onRemove, notes, variables, browserOptions,
      startAfter: startAfter ? start.startAfter : null,
      maxSteps: Number(start.stepCap) || 25,
      onAction: async (action) => { pending.push(action); await flush(); },
      onStep: async () => { turns += 1; },
      figmaNode: (nodeId, fileKey = null) => platform.figmaNode(projectId, nodeId, fileKey),
    });

    if (result.saved) {
      watch(null);
      await emit('SAVING', {});
      await flush();       // anything still unsent; a test with holes is not completed
      // Steps the operator unticked in the review are removed before the test is saved.
      let removed = 0;
      for (const clientId of excluded()) {
        const id = actionIds.get(clientId);
        if (!id) continue;
        try { await platform.deleteAction(id); removed += 1; } catch { /* stays in the test; the operator sees the count */ }
      }
      // A step the run took out (undo, rewind) whose removal the platform did not take then.
      const kept = new Set(result.actions.map(a => a.clientId)), left = new Set(excluded());
      for (const [clientId, id] of actionIds) if (!kept.has(clientId) && !left.has(clientId)) { try { await platform.deleteAction(id); } catch { /* best effort */ } }
      if (!recordingClosed) await platform.completeSession(sessionId);
      await platform.agentFinish(agentRunId, 'committed', sessionId, turns);
      let sessionUrl = null;
      try { const d = await platform.dashboardUrl(); sessionUrl = d ? `${d}/sessions/${sessionId}` : null; } catch { /* the link is a convenience */ }
      await emit('COMMITTED', { session_id: sessionId, session_url: sessionUrl, saved_steps: result.actions.length - removed, removed_steps: removed });
      return { status: 'committed', sessionId };
    }
    // Discarded by the operator: nothing of it should remain on the platform.
    try { await platform.deleteSession(sessionId); } catch { /* reported below as discarded anyway */ }
    await platform.agentFinish(agentRunId, 'rejected', null, turns);
    await emit('DISCARDED', {});
    return { status: 'rejected', sessionId: null };
  } catch (err) {
    // A run that never got to its first turn (the model would not answer, the address did
    // not load) leaves nothing worth keeping; later than that, the partial test stays.
    if (sessionId && turns === 0) { try { await platform.deleteSession(sessionId); sessionId = null; } catch { /* it stays; the operator can delete it */ } }
    // Later than that, what was recorded is kept, but as a finished recording: a test left
    // "recording" would look as if something were still running.
    else if (sessionId && !recordingClosed) { try { await flush().catch(() => {}); await platform.completeSession(sessionId); } catch { /* the watcher closes it (SESSION event) */ } }
    if (agentRunId) { try { await platform.agentFinish(agentRunId, 'error', sessionId, turns); } catch { /* best effort */ } }
    const message = readableError(err, { guarded });
    await emit('ERROR', { message, session_id: sessionId });
    return { status: 'error', sessionId, error: message };
  } finally {
    watch(null);
    if (agentRunId && turns) { try { await platform.agentSteps(agentRunId, turns); } catch { /* metering is best-effort */ } }
  }
}
