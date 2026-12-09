// A time limit for the patterns people write into checks.
//
// A pattern ("matches the pattern", "only a part" of a remembered value, a network rule)
// is written by whoever edits a test, and a pattern can be written so that it never
// finishes: "(a+)+$" against thirty a's and a b runs for longer than anyone waits. The
// runner is one process serving several runs, in the cloud the runs of several
// organizations; a pattern evaluated in it directly would stop all of them, heartbeats
// included, for as long as it runs.
//
// So a pattern never runs on the runner's own thread. It runs in a worker thread, and the
// runner waits for the answer for at most PATTERN_LIMIT_MS; a worker that has not
// answered by then is ended. The wait itself blocks (Atomics.wait), which is what makes
// the limit hold; an honest pattern answers in well under a millisecond.
//
// What a run can cost the others is bounded three ways:
//  - one pattern: PATTERN_LIMIT_MS, always. A worker's own start is waited for separately,
//    BEFORE the pattern is handed over (nothing a person wrote runs during that wait), so
//    a pattern right after a time-out gets the same limit as any other;
//  - one pattern again: a pattern that ran out of time is not run a second time in this
//    process (the next rule with it fails at once with "took too long to run");
//  - one run: a run's patterns may run out of time PATTERN_BUDGET times (withPatternBudget,
//    which the run loop wraps every run in). After that no further pattern of that run is
//    run at all. Outside a run (the agent's own checks, tests) the same budget applies to
//    the process, refilled once a minute.
//
// Installed once, at import, as valueCompare.js's pattern runner. Where worker threads or
// a blocking wait are not to be had, patterns run directly, still bounded in length and
// on a bounded text (valueCompare.js execPattern).
import { Worker } from 'node:worker_threads';
import { AsyncLocalStorage } from 'node:async_hooks';
import { setPatternRunner } from './valueCompare.js';

export const PATTERN_LIMIT_MS = 250;
export const PATTERN_BUDGET = 3;      // time-outs one run may cause
const START_LIMIT_MS = 3000;          // a worker's start, waited for before any pattern is handed to it
const ANSWER_BYTES = 256 * 1024;      // the match and its groups, as JSON
const MAX_SLOW_REMEMBERED = 500;
const REFILL_MS = 60_000;

// state[0]: 0 waiting, 1 answered. state[1]: bytes of the answer. state[2]: 1 once the worker listens.
const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const state = new Int32Array(workerData.shared, 0, 3);
const bytes = new Uint8Array(workerData.shared, 12);
const encoder = new TextEncoder();
parentPort.on('message', ({ source, flags, text }) => {
  let answer;
  try {
    const m = new RegExp(source, flags).exec(text);
    // A group can be as long as the text; what a check uses of it is short.
    answer = { match: m ? Array.from(m, x => (x == null ? null : String(x).slice(0, 8000))) : null };
  } catch (e) { answer = { error: String((e && e.message) || e).slice(0, 200) }; }
  let out = encoder.encode(JSON.stringify(answer));
  if (out.length > bytes.length) out = encoder.encode(JSON.stringify({ match: answer.match ? [String(answer.match[0] || '').slice(0, 2000)] : null }));
  bytes.set(out);
  Atomics.store(state, 1, out.length);
  Atomics.store(state, 0, 1);
  Atomics.notify(state, 0);
});
Atomics.store(state, 2, 1);
Atomics.notify(state, 2);
`;

// The one worker in use: { thread, shared, ready }. Each thread's own handlers clear the
// slot only while it still holds THAT thread, so a worker that was ended and exits later
// never drops the reference to its replacement.
let current = null;
const slow = new Set();   // `${flags}/${source}` of patterns that ran out of time

function startWorker() {
  const shared = new SharedArrayBuffer(12 + ANSWER_BYTES);
  const thread = new Worker(WORKER_SOURCE, { eval: true, workerData: { shared } });
  const mine = { thread, shared, ready: false };
  // It must never keep the process alive, and its own failure is only "no answer".
  thread.unref();
  const gone = () => { if (current === mine) current = null; };
  thread.on('error', gone);
  thread.on('exit', gone);
  current = mine;
  return mine;
}
function endWorker(w) {
  if (current === w) current = null;
  if (w) w.thread.terminate().catch(() => {});
}
// Waits for a worker to listen. Nothing a person wrote runs during this wait.
function ready(w) {
  if (w.ready) return true;
  const state = new Int32Array(w.shared, 0, 3);
  if (Atomics.load(state, 2) !== 1) Atomics.wait(state, 2, 0, START_LIMIT_MS);
  w.ready = Atomics.load(state, 2) === 1;
  return w.ready;
}

// How many time-outs are left: to the run this is called in (withPatternBudget), or to
// the process when it is called outside any run.
const budgets = new AsyncLocalStorage();
const processBudget = { left: PATTERN_BUDGET, at: Date.now() };
function budget(now = Date.now()) {
  const own = budgets.getStore();
  if (own) return own;
  if (now - processBudget.at >= REFILL_MS) { processBudget.left = PATTERN_BUDGET; processBudget.at = now; }
  return processBudget;
}
// Runs `fn` (a whole run) with a budget of its own: its patterns may run out of time
// `max` times, and no pattern of it is run after that.
export function withPatternBudget(fn, { max = PATTERN_BUDGET } = {}) {
  return budgets.run({ left: max }, fn);
}

// (source, flags, text) → { match } | { timedOut: true }: what valueCompare.js asks of a runner.
export function runPatternWithLimit(source, flags, text, { limitMs = PATTERN_LIMIT_MS } = {}) {
  const key = `${flags}/${source}`;
  if (slow.has(key)) return { timedOut: true };
  const allowance = budget();
  if (allowance.left <= 0) return { timedOut: true };
  const w = current || startWorker();
  if (!ready(w)) { endWorker(w); return { timedOut: true }; }
  const state = new Int32Array(w.shared, 0, 3);
  Atomics.store(state, 0, 0);
  w.thread.postMessage({ source, flags, text });
  if (Atomics.wait(state, 0, 0, limitMs) === 'timed-out') {
    endWorker(w);
    allowance.left -= 1;
    if (slow.size >= MAX_SLOW_REMEMBERED) slow.clear();
    slow.add(key);
    // The replacement starts now, so the next pattern does not wait for it.
    try { startWorker(); } catch { /* started on the next use */ }
    return { timedOut: true };
  }
  const length = Atomics.load(state, 1);
  const answer = JSON.parse(new TextDecoder().decode(new Uint8Array(w.shared, 12, length).slice()));
  if (answer.error) throw new Error(answer.error);
  return { match: answer.match || null };
}

// Whether this process can give patterns a limit (a blocking wait on a shared buffer).
export function canLimitPatterns() {
  try {
    const probe = new Int32Array(new SharedArrayBuffer(4));
    return Atomics.wait(probe, 0, 0, 0) === 'timed-out';
  } catch { return false; }
}

let installed = false;
export function installSafePatterns() {
  if (installed) return true;
  if (!canLimitPatterns()) return false;
  setPatternRunner((source, flags, text) => runPatternWithLimit(source, flags, text));
  installed = true;
  return true;
}
// For tests: what the process remembers as too slow, and its own budget.
export function forgetSlowPatterns() { slow.clear(); processBudget.left = PATTERN_BUDGET; processBudget.at = Date.now(); }
export function workerCount() { return current ? 1 : 0; }

installSafePatterns();
