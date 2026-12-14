// The agent's recorded steps replayed by the REPLAY ENGINE (engine/testExecutor.js
// executeJob), the very code that runs a saved test, in a FRESH context of the agent's own
// browser. Two uses:
//   rewind   the browser is put back to the state before a wrong step: the kept steps are
//            replayed and the agent goes on in that context (`keep: true`), so what it
//            continues from is exactly what a replay of the saved test reaches;
//   replay   before saving, the person asks whether the test would pass: the kept steps
//            are replayed as a saved test is (the engine's own window size), each step's
//            verdict reported, and the context closed.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { substituteVariables } from '../engine/variables.js';
import { executeJob } from '../engine/testExecutor.js';
import { egressGuardEnabled } from '../engine/egressGuard.js';
import { screenshotsDir } from '../engine/screenshotCapture.js';

const NETWORK_CHECKS = new Set(['assert-network-request', 'assert-network-not-called']);
export const isCheck = (type) => /^assert-|^(spacing|visual)-check$/.test(String(type || ''));

// The order the platform keeps a recording in: capture time, then arrival (the backend sorts
// a session's steps so), which is the order a saved test replays them in.
export function savedOrder(actions) {
  return [...actions].sort((a, b) => (Number(a.capturedAt) || 0) - (Number(b.capturedAt) || 0) || (Number(a.arrivalIndex) || 0) - (Number(b.arrivalIndex) || 0));
}

// Recorded steps (the agent's action objects) as the engine's job steps: the columns the
// platform stores for a step and hands a worker. `id` is the step's clientId, so every
// verdict ties back to the recorded step.
export function engineSteps(actions) {
  return savedOrder(actions).map((a, i) => ({
    id: a.clientId, sequence: i + 1, action_type: a.actionType, url: a.url ?? null, value: a.value ?? null,
    input_type: a.inputType ?? null, locator_type: a.locatorType ?? null, visual_check_data: a.visualCheckData ?? null,
    ...Object.fromEntries((a.locatorValues || []).slice(0, 7).map((s, k) => [`locator_value_${k + 1}`, s])),
  }));
}

// A `run-test` step named in `expand` ({ [clientId]: { title, steps, variables } }) becomes the steps
// of the test it names, in its place, with that test's values filled in; every
// step is numbered again, and a network check's `anchorStep` (the number of the step that caused the
// request) moves with the step it names. → { steps, partOf: engine id → { clientId, k, of, check, title } }
export function withExpanded(base, expand, keep = false) {
  const partOf = new Map();
  if (!expand || !base.some(s => s.action_type === 'run-test' && expand[s.id]?.steps?.length)) return { steps: base, partOf };
  const steps = [], moved = new Map();
  for (const s of base) {
    const ex = s.action_type === 'run-test' ? expand[s.id] : null;
    if (!ex?.steps?.length) { moved.set(s.sequence, steps.length + 1); steps.push({ ...s, sequence: steps.length + 1 }); continue; }
    // As for the run's own steps: design checks need a real run, and a kept context has no network recording.
    const kept = ex.steps.filter(p => { const t = p.action_type ?? p.actionType; return t !== 'visual-check' && !(keep && NETWORK_CHECKS.has(t)); });
    // That test's own values (a saved password) are filled into ITS steps here and go nowhere else:
    // a step of the run itself that names one of them is not given it.
    const own = ex.variables && Object.keys(ex.variables).length ? substituteVariables(kept, ex.variables) : kept;
    own.forEach((p, k) => {
      const id = `${s.id}#${k + 1}`;
      partOf.set(id, { clientId: s.id, k: k + 1, of: own.length, check: isCheck(p.action_type ?? p.actionType), title: ex.title || 'the test it starts after' });
      steps.push({ ...p, id, sequence: steps.length + 1 });
    });
    moved.set(s.sequence, steps.length);
  }
  for (const s of steps) {
    if (partOf.has(s.id) || !NETWORK_CHECKS.has(s.action_type) || typeof s.value !== 'string' || !s.value.includes('anchorStep')) continue;
    try { const spec = JSON.parse(s.value); const to = moved.get(Number(spec.anchorStep)); if (to != null && to !== spec.anchorStep) s.value = JSON.stringify({ ...spec, anchorStep: to }); } catch { /* left as it is */ }
  }
  return { steps, partOf };
}

// The last tab of a context that is still open: what the person would be looking at.
const lastPage = (context) => (context ? [...context.pages()].reverse().find(p => !p.isClosed()) || null : null);

// Replays `actions` in a new context of `browser` (a Playwright Browser).
//   variables   the run's named values AND the secrets typed during it, by name: a step keeps
//               {{NAME}}, the engine types the value, as on a saved test's run
//   keep        the context stays open and is returned (a rewind); network checks are left
//               out (the agent's page gets no recording hooks; a check changes no state)
//   viewport    the window size of the new context (a rewind continues at the agent's own)
//   onStep({ clientId, status: passed | failed | skipped, error, shot })   each verdict, in order
//   thumbnail(page) → data URL | null   the picture of each step
//   follow(page)     the live view shows the replay as it happens
//   onContext(context)   the network guard, where the engine does not put it on by itself
//   signal      AbortSignal: stops the step in progress at once (the engine's own check, testExecutor.js withinLimit)
//   expand      { [clientId]: { title, steps } }: a `run-test` step ("start after a test") is replayed as
//               the steps of the test it names, as the platform puts them in its place when the saved
//               test runs (`steps`: that test's steps as a job carries them). One verdict is said for
//               the step: failed when one of its steps that is not a check failed.
//   onPart({ clientId, k, of, check, status, error })   each of those steps as it ends
// → { context (keep only), page (keep only), results: [{ clientId, status, error }] }
export async function replaySteps(actions, { browser, variables = {}, keep = false, viewport = null, onStep = null, thumbnail = null, follow = null, onContext = null, signal = null, expand = null, onPart = null } = {}) {
  if (!browser) throw new Error('No browser to replay in');
  const ordered = savedOrder(actions);
  // Design checks against Figma need the project's Figma settings, which only a real run of the saved test has.
  const skipped = new Set(ordered.filter(a => a.actionType === 'visual-check' || (keep && NETWORK_CHECKS.has(a.actionType))).map(a => a.clientId));
  const { steps, partOf } = withExpanded(engineSteps(ordered.filter(a => !skipped.has(a.clientId))), expand, keep);
  const parts = new Map();      // clientId of a run-test step → { seen, failed }
  const runId = `agent-replay-${crypto.randomUUID()}`;
  let context = null;
  const launchBrowser = async () => ({
    // A context of the agent's browser, never a browser of its own; closing it is ours to decide.
    newContext: async (options) => {
      context = await browser.newContext(viewport ? { ...options, viewport } : options);
      if (onContext && !egressGuardEnabled()) await onContext(context);
      if (follow) context.on('page', (p) => { try { follow(p); } catch { /* the view is best-effort */ } });
      return context;
    },
    on: () => {}, version: () => browser.version?.(), close: async () => {},
  });
  const results = [];
  const byId = new Map(steps.map(s => [s.id, s]));
  const say = async (r) => { results.push({ clientId: r.clientId, status: r.status, error: r.error || null }); if (onStep) await onStep(r); };
  // Skipped steps are said where they stand in the order.
  const pendingSkips = ordered.filter(a => skipped.has(a.clientId)).map(a => a.clientId);
  const sayskips = async (beforeIndex) => {
    while (pendingSkips.length && ordered.findIndex(a => a.clientId === pendingSkips[0]) < beforeIndex) await say({ clientId: pendingSkips.shift(), status: 'skipped', error: 'Compared with the design only on a real run of the saved test', shot: null });
  };
  const reporter = {
    runStatus: async () => {}, networkLog: async () => {},
    stepResult: async (_run, res) => {
      const part = partOf.get(res.actionId);
      if (part) {
        const failed = res.status === 'failed';
        const error = failed ? String(res.errorMessage || '').split('\n')[0].slice(0, 400) || 'it failed' : null;
        if (onPart) await onPart({ ...part, status: failed ? 'failed' : res.status === 'skipped' ? 'skipped' : 'passed', error });
        const st = parts.get(part.clientId) || { seen: 0, failed: null };
        st.seen += 1;
        if (failed && !part.check && !st.failed) st.failed = `step ${part.k} of “${part.title}”: ${error}`;
        parts.set(part.clientId, st);
        if (st.seen < part.of) return;
        await sayskips(ordered.findIndex(a => a.clientId === part.clientId));
        let shot = null;
        if (thumbnail) { try { shot = await thumbnail(lastPage(context)); } catch { shot = null; } }
        await say({ clientId: part.clientId, status: st.failed ? 'failed' : 'passed', error: st.failed, shot });
        return;
      }
      const step = byId.get(res.actionId);
      if (!step) return;
      await sayskips(ordered.findIndex(a => a.clientId === step.id));
      const status = res.status === 'failed' ? 'failed' : res.status === 'skipped' ? 'skipped' : 'passed';
      let shot = null;
      if (thumbnail) { try { shot = await thumbnail(lastPage(context)); } catch { shot = null; } }
      await say({ clientId: step.id, status, error: status === 'passed' ? null : String(res.errorMessage || '').split('\n')[0].slice(0, 400) || null, shot });
    },
  };
  // Cancelled: the step going on is cut short too (its page goes), not only the next ones.
  const cancel = () => { context?.close().catch(() => {}); };
  signal?.addEventListener?.('abort', cancel, { once: true });
  try {
    const out = await executeJob({ runId, actions: steps, variables }, { reporter, signal, launchBrowser, allowStepDelay: false, slot: false, networkCapture: !keep });
    await sayskips(Infinity);
    if (!keep) { await context?.close().catch(() => {}); return { context: null, page: null, results }; }
    return { context, page: out?.page && !out.page.isClosed() ? out.page : lastPage(context), results };
  } catch (err) {
    await context?.close().catch(() => {});
    throw err;
  } finally {
    signal?.removeEventListener?.('abort', cancel);
    // The engine keeps a picture of every step on disk for a test run's results; these are not one.
    try { fs.rmSync(path.join(screenshotsDir(), runId), { recursive: true, force: true }); } catch { /* nothing there */ }
  }
}
