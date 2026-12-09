// COPY of frontend/src/lib/runCounts.js. Do not edit: change the original and run
// `node scripts/sync-run-page-words.mjs`.
// Steps and checks, counted apart (the usability review of 2026-12-06, C4): "All 8 steps passed"
// counted clicks and checks together, and nowhere said how many checks a run made. One rule, used
// wherever a test or a run is summed up (run header, the test page, the report, the batch page; the
// backend's lib/runCounts.js says the same for JUnit and the batch's answer):
//
//   A step is a CHECK when what it does is look and decide: every step added with "Add check"
//   (its kind starts with assert-), a design check, a spacing check, a check of a downloaded file,
//   and a step that asks a server, a database or a mailbox and holds rules about the answer.
//   Every other step is an ACTION. A check that holds several rules counts as ONE check: its
//   rules are shown inside the step.
//
// Pure; imports nothing.

const ALWAYS = new Set(['visual-check', 'spacing-check', 'download']);
const WITH_RULES = new Set(['api-call', 'db-query', 'email']);

/** Is this step a check (see the rule above)? */
export function isCheckStep(s) {
  const t = String(s?.action_type || '');
  if (t.startsWith('assert-') || ALWAYS.has(t)) return true;
  if (!WITH_RULES.has(t)) return false;
  try { const spec = typeof s?.value === 'string' ? JSON.parse(s.value) : s?.value; return Array.isArray((spec)?.checks) && (spec).checks.length > 0; } catch { return false; }
}

/** Is this result of a step that is turned off on the test (left out of the run; the engine's turnedOff.js)? */
export function isTurnedOff(r) {
  const d = r?.visual_comparison;
  return r?.status === 'skipped' && !!d && typeof d === 'object' && (d).kind === 'off';
}

/** The steps of a test (or of a run), counted. */
export function countSteps(steps) {
  const list = steps || [], checks = list.filter(isCheckStep).length;
  return { steps: list.length, actions: list.length - checks, checks };
}

/** The results of a run, counted: how its checks did. A check that only warns counts as warned, one that was left out as not run. */
export function countRun(results) {
  const list = results || [], checks = list.filter(isCheckStep);
  // A check that is turned off is no passed check and no check that was "not run": counted apart, with the actions that are.
  const n = (status) => checks.filter(r => r.status === status && !isTurnedOff(r)).length;
  return { steps: list.length, actions: list.length - checks.length, checks: checks.length, checksPassed: n('passed'), checksFailed: n('failed'), checksWarned: n('warned'), checksNotRun: n('skipped'), turnedOff: list.filter(isTurnedOff).length, checksTurnedOff: checks.filter(isTurnedOff).length };
}

const some = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** "8 steps (6 actions, 2 checks)" */
export function stepsLine(c) {
  return `${some(c.steps, 'step', 'steps')} (${some(c.actions, 'action', 'actions')}, ${some(c.checks, 'check', 'checks')})`;
}

/** "checks: 2 passed" · "checks: 1 passed, 1 failed" · "no checks" */
export function checksLine(c) {
  if (!c.checks) return 'no checks';
  const parts = [c.checksPassed ? `${c.checksPassed} passed` : '', c.checksFailed ? `${c.checksFailed} failed` : '', c.checksWarned ? `${c.checksWarned} passed with a warning` : '', c.checksNotRun ? `${c.checksNotRun} not run` : ''].filter(Boolean);
  return `checks: ${parts.join(', ') || (c.turnedOff ? 'none run' : `${c.checks} not run yet`)}`;
}

/**
 * How many of a run's checks passed, of those that RAN: "5 of 5 that ran (1 turned off)" · "5 of 6" · "5 of 6 that ran (1 turned off)".
 * A check that is turned off was not run and did not fail: "5 of 6" read as if one had failed (the third review of 2026-12-07, B5).
 */
export function checksPassedWords(c) {
  const off = c.checksTurnedOff || 0, ran = Math.max(0, c.checks - off);
  return off ? `${c.checksPassed} of ${ran} that ran (${off} turned off)` : `${c.checksPassed} of ${c.checks}`;
}

/** "8 steps (6 actions, 2 checks) · checks: 2 passed" */
export const countsLine = (c) => `${stepsLine(c)} · ${checksLine(c)}${c.turnedOff ? ` · ${some(c.turnedOff, 'step', 'steps')} turned off (left out)` : ''}`;

/** The counts a list of runs carries from the server (`check_count`…), or null for an answer without them. */
export function countsOfRun(run) {
  if (!run || run.check_count == null) return null;
  return { checks: run.check_count, checksPassed: run.check_passed_count ?? 0, checksFailed: run.check_failed_count ?? 0, checksWarned: run.check_warned_count ?? 0 };
}

/** Said once where a report explains its figures. */
export const COUNT_RULE = 'A check is a step that looks at the page and decides. A check with several rules counts as one check; its rules are shown inside the step. Every other step is an action.';
