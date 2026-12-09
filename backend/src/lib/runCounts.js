// Steps and checks, counted apart (the usability review of 2026-12-06, C4): a run of 8 steps may hold
// 2 checks, and "8 passed" said nothing of that. The dashboard has the same rule in words and code
// (frontend/src/lib/runCounts.ts); keep the two the same:
//
//   A step is a CHECK when what it does is look and decide: every step added with "Add check"
//   (its kind starts with assert-), a design check, a spacing check, a check of a downloaded file,
//   and a step that asks a server, a database or a mailbox and holds rules about the answer.
//   Every other step is an ACTION. A check that holds several rules counts as ONE check.
//
// Pure: no database here. `checkStepSql` is the same rule for a query.

const ALWAYS = new Set(['visual-check', 'spacing-check', 'download']);
const WITH_RULES = new Set(['api-call', 'db-query', 'email']);

/** Is this step a check? `{ action_type, value }` */
export function isCheckStep(s) {
  const t = String(s?.action_type || '');
  if (t.startsWith('assert-') || ALWAYS.has(t)) return true;
  if (!WITH_RULES.has(t)) return false;
  try { const spec = typeof s.value === 'string' ? JSON.parse(s.value) : s.value; return Array.isArray(spec?.checks) && spec.checks.length > 0; } catch { return false; }
}

/** The same rule in SQL, of an expression for the step's kind and one for its value. */
export const checkStepSql = (type, value) => `(${type} LIKE 'assert-%' OR ${type} IN ('visual-check', 'spacing-check', 'download') OR (${type} IN ('api-call', 'db-query', 'email') AND ${value} ~ '"checks"\\s*:\\s*\\[\\s*[^\\]\\s]'))`;

/** Is this result of a step that is turned off on the test (left out of the run: runner engine/turnedOff.js)? */
export const isTurnedOff = (r) => r?.status === 'skipped' && r?.visual_comparison?.kind === 'off';

/** results: [{ action_type, value, status, visual_comparison? }] → { steps, actions, checks, checksPassed, checksFailed, checksWarned, checksNotRun, turnedOff }.
 *  A check that is turned off is no passed check and no check that was "not run": it is counted in `turnedOff`, with the actions that are. */
export function countRun(results) {
  const list = results || [], checks = list.filter(isCheckStep);
  const n = (status) => checks.filter(r => r.status === status && !isTurnedOff(r)).length;
  return { steps: list.length, actions: list.length - checks.length, checks: checks.length, checksPassed: n('passed'), checksFailed: n('failed'), checksWarned: n('warned'), checksNotRun: n('skipped'), turnedOff: list.filter(isTurnedOff).length, checksTurnedOff: checks.filter(isTurnedOff).length };
}

const some = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/** "8 steps (6 actions, 2 checks) · checks: 2 passed" · "… · checks: 1 passed · 1 step turned off (left out)" */
export function countsLine(c) {
  const parts = [c.checksPassed ? `${c.checksPassed} passed` : '', c.checksFailed ? `${c.checksFailed} failed` : '', c.checksWarned ? `${c.checksWarned} passed with a warning` : '', c.checksNotRun ? `${c.checksNotRun} not run` : ''].filter(Boolean);
  return `${some(c.steps, 'step', 'steps')} (${some(c.actions, 'action', 'actions')}, ${some(c.checks, 'check', 'checks')}) · ${c.checks ? `checks: ${parts.join(', ') || (c.turnedOff ? 'none run' : `${c.checks} not run yet`)}` : 'no checks'}${c.turnedOff ? ` · ${some(c.turnedOff, 'step', 'steps')} turned off (left out)` : ''}`;
}
