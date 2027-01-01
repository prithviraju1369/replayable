// How a run with known faults on its steps is judged, and the sentences it is given. What the mark
// is, and the list of rules in words, are in lib/expectedFailure.js; this is the part of it that
// decides. Pure, and it imports nothing: the command line judges a run it makes itself with this very
// file (cli/src/mirror/knownFaultJudge.js, compared by a test), so "replayable-runner run --file" and the
// platform say the same of the same results.

// ── The marks of a run ───────────────────────────────────────────────────────
export const MOST_KEPT = 50;
/**
 * The marks of the steps a run is sent out with (`actions`: the steps of the run, numbered as in the
 * run), grouped by mark: [{ at: [3, 4], why, mayPass?, fromCode? }]. null when no step is marked.
 * `markOf`: how a step's mark is read (→ { why, mayPass?, fromCode? } or null).
 */
export function groupMarks(actions, markOf) {
  const groups = new Map();
  for (const a of actions || []) {
    const m = markOf(a?.known_fault), at = Number(a?.sequence);
    if (!m || !Number.isInteger(at) || at < 1) continue;
    const key = JSON.stringify(m);
    if (!groups.has(key)) { if (groups.size >= MOST_KEPT) continue; groups.set(key, { at: [], ...m }); }
    groups.get(key).at.push(at);
  }
  return groups.size ? [...groups.values()] : null;
}

// ── The run's reasons ────────────────────────────────────────────────────────
// Written into `runs.failure_reason` by runService, known by how they begin (lib/shareable.js,
// lib/traceability.js and the run page read them). They said "known fault" until 2026-12-07 and say
// "known issue" since; runs keep the sentence they were given, so every reader knows both.
export const ALARM = /^Steps? \d[\d, a-z]{0,60} passed\. If “/;
export const NOT_CHECKED = /^Steps? \d[\d, a-z]{0,60} (?:was|were) not checked in this run, so nothing is known about the known (?:fault|issue)\b/;
export const CUT = /^The run did not get through \(.{1,80}?\), so nothing is known about the known (?:fault|issue)\b/;

/** "3", "3 and 4", "3, 4, 5, 6 and 4 more" */
export function stepNumbers(list) {
  const n = [...new Set(list)].sort((a, b) => a - b);
  if (n.length <= 1) return String(n[0] ?? '');
  if (n.length > 5) return `${n.slice(0, 4).join(', ')} and ${n.length - 4} more`;
  return `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
}
const steps = (list) => `${list.length === 1 ? 'Step' : 'Steps'} ${stepNumbers(list)}`;
const orFromCode = (fromCode) => (fromCode ? ', or take the mark out of the code and bring the test over again.' : '.');

/** Red: every marked step passed. `at`: those steps; `why`: the fault. */
export function alarmReason({ at, why, fromCode = false }) {
  const where = at.length === 1 ? `from step ${at[0]} (its menu)` : 'from them (the menu of any of them)';
  return `${steps(at)} passed. If “${why}” is fixed, remove the known issue ${where}${orFromCode(fromCode)}`;
}
export const notCheckedReason = ({ at, why }) => `${steps(at)} ${at.length === 1 ? 'was' : 'were'} not checked in this run, so nothing is known about the known issue “${why}”.`;
export const cutReason = (what) => `The run did not get through (${what}), so nothing is known about the known issue.`;
const BOT = 'the site’s bot protection refused it', ENDED = 'the browser ended before the last step';

// ── The results a run is judged by ───────────────────────────────────────────
/**
 * One result as the judge reads it → { sequence, status, blocked, ended, notShown }. `facts`: what is
 * known of the result, wherever it comes from (a row of run_results: runService.js JUDGED_RESULTS; a
 * result as an engine reports it: factsOfResult):
 *   blocked       the site's bot protection refused the run at or before this step
 *   ended         the browser ended before this step could run
 *   saidNotShown  the engine says the step's element was not shown, so the optional step was left out
 *   optional      the step runs only if its element shows up; `message`: what the step said
 *   kind          the kind of its details ('block': a step of a block whose condition did not hold)
 * `notShown` is "the test itself left this step out this time": an optional step whose element was not
 * shown, a step of an "only if" block whose condition did not hold, and a step that is turned off
 * (kind 'off', runner engine/turnedOff.js). Such a step is no step that
 * was "not checked": nothing is missing from the run. (A step skipped because a guard failed, or
 * because this browser cannot make the check, was not checked.)
 */
export function judgedRow(facts) {
  const f = facts || {};
  const notShown = f.saidNotShown === true
    || (f.optional === true && /^not shown/i.test(String(f.message ?? '')))
    || (f.status === 'skipped' && (f.kind === 'block' || f.kind === 'off'));
  return { sequence: f.sequence, status: f.status, blocked: f.blocked === true, ended: f.ended === true, notShown };
}
/** The same facts, of a result as an engine reports it (`step`: the step it is the result of). */
export function factsOfResult(result, step = null) {
  const d = result?.visualComparison && typeof result.visualComparison === 'object' && !Array.isArray(result.visualComparison) ? result.visualComparison : {};
  const has = (k) => Object.prototype.hasOwnProperty.call(d, k);
  return { sequence: result?.sequence, status: result?.status, blocked: has('blocked'), ended: has('sessionEnded'), saidNotShown: has('notShown'),
    kind: typeof d.kind === 'string' ? d.kind : '', optional: step?.only_if_shown === true, message: result?.errorMessage ?? '' };
}

// ── Judging a run ────────────────────────────────────────────────────────────
/**
 * What the results of a run say about its known faults. `marks`: the marks the run kept
 * ([{ at, why, mayPass?, fromCode? }]); `rows`: its results [{ sequence, status, blocked, ended, notShown }]
 * (judgedRow). → null when the run kept no mark (it is judged as before), else
 * { failedMarked, failedOther, held, unchecked, marked, cut, why, mayPass, fromCode }: step numbers.
 */
export function marksFrom(marks, rows) {
  if (!Array.isArray(marks) || !marks.length) return null;
  const markAt = new Map();
  for (const m of marks) for (const at of m.at) if (!markAt.has(at)) markAt.set(at, m);
  let cut = null;
  const failedMarked = [], failedOther = [], held = [], unchecked = [];
  for (const r of rows || []) {
    if (r?.blocked) cut ||= BOT;
    else if (r?.ended) cut ||= ENDED;
    const at = Number(r?.sequence), m = markAt.get(at);
    if (r?.status === 'failed') (m ? failedMarked : failedOther).push(at);
    else if (!m) continue;
    // A warning is no failure: a marked step that only warned held (a first picture is not the fault).
    else if (r.status === 'passed' || r.status === 'warned') held.push(at);
    else if (r.status === 'skipped' && !r.notShown) unchecked.push(at);
  }
  // The fault said is the one of the first step it is about.
  const first = markAt.get(failedMarked[0] ?? held[0] ?? unchecked[0]) || marks[0];
  return { failedMarked, failedOther, held, unchecked, marked: [...markAt.keys()].sort((a, b) => a - b), cut, why: first.why, mayPass: marks.every(m => m.mayPass === true), fromCode: marks.some(m => m.fromCode === true) };
}

/** A run with known faults, all its steps reported → { status, reason } (the list at the top of expectedFailure.js). */
export function judgeExpected(marks, requested = 'completed') {
  if (!marks) return { status: requested, reason: null };
  if (marks.cut) return { status: 'failed', reason: cutReason(marks.cut) };
  if (marks.failedOther.length) return { status: 'failed', reason: null };
  if (marks.failedMarked.length) return { status: 'completed', reason: null };
  if (marks.mayPass) return { status: requested, reason: null };
  // (No marked step reported at all, though every step did: as good as not checked.)
  if (marks.unchecked.length || !marks.held.length) return { status: 'failed', reason: notCheckedReason({ at: marks.unchecked.length ? marks.unchecked : marks.marked, why: marks.why }) };
  return { status: 'failed', reason: alarmReason({ at: marks.held, why: marks.why, fromCode: marks.fromCode }) };
}
