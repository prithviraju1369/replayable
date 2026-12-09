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
// → { context (keep only), page (keep only), results: [{ clientId, status, error }] }
export async function replaySteps(actions, { browser, variables = {}, keep = false, viewport = null, onStep = null, thumbnail = null, follow = null, onContext = null, signal = null } = {}) {
  if (!browser) throw new Error('No browser to replay in');
  const ordered = savedOrder(actions);
  // Design checks against Figma need the project's Figma settings, which only a real run of the saved test has.
  const skipped = new Set(ordered.filter(a => a.actionType === 'visual-check' || (keep && NETWORK_CHECKS.has(a.actionType))).map(a => a.clientId));
  const steps = engineSteps(ordered.filter(a => !skipped.has(a.clientId)));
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
