// The AI agent in the cloud: this hosted runner takes runs people asked for from a browser
// tab (backend: services/agentCloudService.js), does them headless, and reports what
// happens. Same loop, same events and same commands as the desktop app's agent; what
// differs is the transport (the platform instead of stdin / stdout) and three rules of a
// shared machine:
//   - the browser sits behind the network guard: no private, local or metadata address;
//   - nobody is at this browser, so a pause that is not answered ends the run, and a
//     review that is not answered discards it (the person's tab was closed);
//   - a run has a hard time limit.
import { runSession, createPlatform, readableError } from './session.js';
import { createRunControls } from './commands.js';
import { attachEgressGuard, egressGuardEnabled } from '../engine/egressGuard.js';
import { createFramePoster, liveViewEnabled } from './liveView.js';

export const PAUSE_PATIENCE_MS = 10 * 60 * 1000;
export const REVIEW_PATIENCE_MS = 15 * 60 * 1000;
export const SYNC_MS = 700;
// Something the person is waiting to read (what the agent is doing now) goes up this soon
// after it is said, instead of with the next regular exchange.
export const PROMPT_MS = 40;
// Said to the person when the server their run is on is taken out of service (scale-in,
// a release) and the time it was given to finish has passed.
// What happens to the steps already recorded is said by the run's own ending, not here (it
// once said "nothing was kept" while the platform kept them as a test: two answers at once).
export const RUNNER_STOPPING = 'The cloud runner doing this run was taken out of service, so the run was ended. Please start it again: another runner will take it.';

async function post(backendUrl, runnerKey, path, body, fetchFn = fetch) {
  const res = await fetchFn(`${String(backendUrl).replace(/\/+$/, '')}/api/agent/cloud${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${runnerKey}` }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(30000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) throw new Error(data?.error || `${path} → ${res.status}`);
  return data;
}

// One claimed run, start to finish. `deps` are injectable for tests.
// `stopSignal` (AbortSignal): this runner is going away now. The person is told why (a
// NOTICE), then the run ends and keeps nothing, exactly as if they had left.
// The live view: frames of the browser go to the platform on their own kept-alive
// connection (createFramePoster), never through the exchange below and never into the
// database. `live: false` (or AGENT_LIVE_VIEW=off) leaves the still pictures only.
export async function runCloudRun(run, { backendUrl, runnerKey, fetchFn = fetch, session = runSession, platform = null, setTimer = setTimeout, clearTimer = clearTimeout, syncMs = SYNC_MS, promptMs = PROMPT_MS, guard = egressGuardEnabled(), log = console, stopSignal = null, live = liveViewEnabled() } = {}) {
  let outbox = [], finished = false, nudge = null;
  // A picture can wait for the next exchange; words cannot (the caption on the live view
  // would say "Thinking" up to a second late).
  const queue = (type, payload = {}) => { outbox.push({ type, payload }); if (type !== 'SCREENSHOT') nudge?.(); };
  const frames = live && run.liveKey
    ? createFramePoster({ url: `${String(backendUrl).replace(/\/+$/, '')}/api/agent/cloud/${run.id}/frame`, headers: { Authorization: `Bearer ${runnerKey}`, 'X-Live-Key': run.liveKey }, fetchFn })
    : null;
  const controls = createRunControls(queue);

  // Everything since the last exchange goes up; the person's commands come down. Also the
  // heartbeat: a runner that stops calling is noticed and the run is ended for the person.
  let failures = 0;
  async function sync() {
    const sending = outbox; outbox = [];
    try {
      const r = await post(backendUrl, runnerKey, `/${run.id}/sync`, { events: sending }, fetchFn);
      failures = 0;
      for (const c of r.commands || []) controls.apply(c);
    } catch (err) {
      outbox = [...sending, ...outbox];          // nothing is lost over one bad exchange
      failures += 1;
      if (failures === 1 || failures % 20 === 0) log.error(`[agent] sync failed (${failures}): ${err.message}`);
      // The platform has been unreachable for a long while: nobody can see or steer this run.
      if (failures * syncMs > 120000) controls.abandon();
    }
  }
  // The regular beat, cut short when something was said.
  const pause = () => new Promise((resolve) => {
    let timer = setTimer(done, syncMs);
    function done() { nudge = null; resolve(); }
    nudge = () => { nudge = null; clearTimer(timer); timer = setTimer(done, promptMs); };
    if (outbox.some(e => e.type !== 'SCREENSHOT')) nudge();      // said while the last exchange was on its way
  });
  const pump = (async () => { while (!finished) { await sync(); if (!finished) await pause(); } })();
  const onStop = async () => {
    if (finished) return;
    log.log(`[agent] run ${run.id} ended: this runner is stopping`);
    // A notice, not the ending: the run must still be "running" for the platform while the
    // session removes the half-made test (a run that has ended may only send its closing
    // reports). The ending itself is the session's own DISCARDED.
    queue('NOTICE', { text: RUNNER_STOPPING });
    await sync();                    // the reason reaches the person before the run winds down
    controls.abandon();
  };
  if (stopSignal?.aborted) onStop(); else stopSignal?.addEventListener?.('abort', onStop, { once: true });

  let result;
  try {
    result = await session({
      platform: platform || createPlatform(backendUrl, run.token, fetchFn),
      instruction: run.instruction, targetUrl: run.targetUrl, projectId: run.projectId, variables: run.variables || {}, startAfter: run.startAfter || null,
      emit: async (type, payload) => queue(type, payload), controls: controls.signals, notes: controls.notes, excluded: () => controls.excluded,
      // Nobody is at this browser.
      pausePatienceMs: PAUSE_PATIENCE_MS, reviewPatienceMs: REVIEW_PATIENCE_MS, guarded: guard, setTimer, clearTimer,
      browserOptions: {
        headless: true,
        onFrame: frames ? frames.push : null,
        // The guard goes on before the first page exists; a refused address fails that step.
        onContext: guard ? (context) => attachEgressGuard(context, { runId: `agent:${run.id}` }) : null,
      },
    });
  } catch (err) {
    queue('ERROR', { message: readableError(err, { guarded: guard }) });
    result = { status: 'error' };
  } finally {
    finished = true;
    nudge?.();
    frames?.stop();
    stopSignal?.removeEventListener?.('abort', onStop);
    await pump.catch(() => {});
    for (let i = 0; i < 5 && outbox.length; i++) await sync();      // the ending must arrive
  }
  return result;
}

// Asks for work until told to stop. `slots` runs at a time on this runner (each is a whole
// browser). Stopping is in two steps, like the test loop (worker.js): `stopSignal` → no new
// run is taken and the ones going are left to finish; `handBackSignal` → they are ended
// with the reason. Resolves when no run is left on this runner.
export async function startCloudAgentLoop({ backendUrl, runnerKey, name = 'hosted-runner', slots = 1, pollMs = 3000, fetchFn = fetch, log = console, runOne = runCloudRun, keepGoing = () => true, stopSignal = null, handBackSignal = null, onBusy = null } = {}) {
  let busy = 0;
  const going = new Set();
  let wake = null;
  stopSignal?.addEventListener?.('abort', () => wake?.(), { once: true });
  const idle = (ms) => new Promise(r => { const t = setTimeout(() => { wake = null; r(); }, ms); wake = () => { clearTimeout(t); wake = null; r(); }; });
  log.log(`[agent] cloud agent ready (${slots} at a time)`);
  while (keepGoing() && !stopSignal?.aborted) {
    if (busy < slots) {
      try {
        const { run } = await post(backendUrl, runnerKey, '/claim', { worker: name }, fetchFn);
        if (run) {
          busy += 1; onBusy?.(busy);
          log.log(`[agent] run ${run.id} taken`);
          const p = runOne(run, { backendUrl, runnerKey, fetchFn, log, stopSignal: handBackSignal }).then(r => log.log(`[agent] run ${run.id} ended: ${r?.status}`)).catch(err => log.error(`[agent] run ${run.id} failed: ${err.message}`)).finally(() => { busy -= 1; onBusy?.(busy); going.delete(p); });
          going.add(p);
          continue;      // another may be waiting
        }
      } catch (err) { log.error(`[agent] claim failed: ${err.message}`); }
    }
    await idle(pollMs);
  }
  await Promise.allSettled([...going]);
}
