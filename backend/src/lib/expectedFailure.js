// A known fault on a step (corpus/app-side-2026-12-05/APP-SIDE.md, feature 5): the run passes while that
// step fails, and turns red on the day it passes, so the team hears when the fault is fixed. Pure: what
// the mark is, the copy a run keeps of it, and how a run with marked steps is judged.
//
// The mark is a plain step column, `actions.known_fault` { why, mayPass?, fromCode? }: set by a person
// on a step that failed in the latest run (the test page), or by the import on every step of a test its
// code expects to fail (pytest's xfail, Playwright's test.fail, Jest's it.failing, CodeceptJS's .fails()),
// guards excepted (`fromCode`; `mayPass` where a pass is fine in the code too: xfail without strict). It
// goes wherever the step goes: a copy, a split, a dataset's test, an export, "Run another test's steps".
// The step is NOT softened: it reports `failed` as any step does. So a warning (a first picture, a
// stand-in upload file, a person's own "Only warn if this fails") never looks like the fault.
//
// A run keeps a copy of the marks of the steps it is sent out with (`runs.expected_failure`, keptMarks);
// a run without one (every run of today) is judged exactly as before. When the run ends
// (runService.finalVerdict, also when the engine says failed), the first line that fits decides:
//   1. it did not get through (the site's bot protection, a browser that ended; steps that did not
//      report and a run that broke are failed before this): failed, nothing is known about the fault;
//   2. a step WITHOUT the mark failed: failed, as any run;
//   3. a marked step failed: completed, amber: "Failed as expected: a known fault";
//   4. a pass is fine too (`mayPass` on every mark): as the engine says;
//   5. a marked step was not checked (skipped, other than a step the test itself left out this time: an
//      optional step that was not shown, a step of an "only if" block whose condition did not hold):
//      failed, nothing is known about the fault;
//   6. otherwise every marked step passed: failed, red: "Passed, but a known fault was expected".
// The judge itself, and its sentences, are in lib/knownFaultJudge.js (it imports nothing, so the
// command line judges a run of a file with the same one); everything it gives is given here too.

import { WHY_LEAST, WHY_MOST, looksLikeKey } from './codeImport/format.js';
import { MOST_KEPT, groupMarks, marksFrom } from './knownFaultJudge.js';

export { ALARM, NOT_CHECKED, CUT, stepNumbers, alarmReason, notCheckedReason, cutReason, judgedRow, factsOfResult, judgeExpected } from './knownFaultJudge.js';

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const oneLine = (v) => String(v).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
const parsed = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return null; } };

/** The mark as a step carries it, rebuilt from what is known of it: { why, mayPass?, fromCode? } or null. */
export function markOf(value) {
  const v = parsed(value);
  if (!isObject(v) || typeof v.why !== 'string') return null;
  const why = oneLine(v.why);
  if (why.length < WHY_LEAST || why.length > WHY_MOST || looksLikeKey(why)) return null;
  return { why, ...(v.mayPass === true ? { mayPass: true } : {}), ...(v.fromCode === true ? { fromCode: true } : {}) };
}

/** A mark a person sets on the test page: their words only. null when they cannot be one (ownMarkProblem says why). */
export function ownMark(value) {
  const m = markOf(value);
  return m ? { why: m.why } : null;
}
/** Why the words a person gave cannot be a known fault, in a sentence; null when they can. */
export function ownMarkProblem(value) {
  const v = parsed(value);
  const why = isObject(v) && typeof v.why === 'string' ? oneLine(v.why) : '';
  if (why.length < WHY_LEAST) return `Say what the known issue is, in at least ${WHY_LEAST} characters.`;
  if (why.length > WHY_MOST) return `Say what the known issue is in at most ${WHY_MOST} characters.`;
  if (looksLikeKey(why)) return 'That looks like a key or a token. Say what is wrong in words instead.';
  return null;
}

// ── The copy a run keeps ─────────────────────────────────────────────────────
/**
 * The marks of the steps a run is sent out with (`actions`: the steps of the run, numbered as in the
 * run), grouped by mark: [{ at: [3, 4], why, mayPass?, fromCode? }]. null when no step is marked.
 */
export const marksToKeep = (actions) => groupMarks(actions, markOf);
/** The copy as it is stored, rebuilt: only what is known of it ([] for none). */
export function keptMarks(copy) {
  const list = parsed(copy);
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const g of list.slice(0, MOST_KEPT)) {
    const m = markOf(g);
    const at = Array.isArray(g?.at) ? g.at.map(Number).filter(n => Number.isInteger(n) && n > 0) : [];
    if (m && at.length) out.push({ ...m, at });
  }
  return out;
}

// ── Judging a run ────────────────────────────────────────────────────────────
/**
 * What the results of a run say about its known faults. `copy`: `runs.expected_failure`; `rows`: its
 * results [{ sequence, status, blocked, ended, notShown }] (knownFaultJudge.js judgedRow). → null when the
 * run kept no mark (it is judged as before), else
 * { failedMarked, failedOther, held, unchecked, marked, cut, why, mayPass, fromCode }: step numbers.
 */
export const marksOfRun = (copy, rows) => marksFrom(keptMarks(copy), rows);

/**
 * What a run that passed says of its known fault, for the lists and reports (amber, "Known fault"):
 * { at: [the failed step numbers that carry a mark], why, mayPass? }, or null when no failed step
 * carries one. `copy`: what the run kept (keptMarks); `failed`: the numbers of its failed steps.
 * `mayPass`: a pass is fine too for every one of them (pytest's plain xfail), so the screens do not
 * say that the run turns red on the day they pass.
 */
export function faultNote(copy, failed) {
  const marks = keptMarks(copy) || [];
  const at = (failed || []).filter(n => marks.some(m => m.at.includes(n)));
  if (!at.length) return null;
  const mayPass = at.every(n => marks.filter(m => m.at.includes(n)).every(m => m.mayPass === true));
  return { at, why: marks.find(m => m.at.includes(at[0])).why, ...(mayPass ? { mayPass: true } : {}) };
}
