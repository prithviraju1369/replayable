// A known fault on a step (a fault the team knows of and has not fixed), in a run this command gives a
// verdict for itself: every test of "run --file", and the exit code of "run <test id>". The platform
// lets such a run pass while the marked step fails, and fails it on the day the step passes, so the
// team hears that the fault is fixed. This command says the same and exits the same, because it asks
// the same judge: mirror/knownFaultJudge.js is the platform's lib/knownFaultJudge.js (compared by a
// test), and the sentences are the platform's.
import { groupMarks, marksFrom, judgeExpected, judgedRow, factsOfResult, stepNumbers, ALARM } from './mirror/knownFaultJudge.js';

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const MOST = 200;

/** The mark as a file or a job holds it: { why, mayPass?, fromCode? }, or null. (The platform checked the words when they were saved.) */
export function markOf(value) {
  let v = value;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return null; } }
  if (!isObject(v) || typeof v.why !== 'string') return null;
  const why = v.why.replace(/\s+/g, ' ').trim().slice(0, MOST);
  return why ? { why, ...(v.mayPass === true ? { mayPass: true } : {}), ...(v.fromCode === true ? { fromCode: true } : {}) } : null;
}

/**
 * What the known faults of a run's steps make of its results. `actions`: the steps the run was made
 * of, numbered as in the run; `results`: one result for each of them, as the engine reported it.
 * → null when the usual rule decides (no step has a known fault; another step failed; a pass is fine
 * too and it passed), else { exitCode, line }: 0 while only steps with a known fault failed, 1 on the
 * day they pass, or when nothing was learned about the fault.
 */
export function judgeFaults(actions, results) {
  const kept = groupMarks(actions, markOf);
  if (!kept) return null;
  const stepAt = new Map((actions || []).map(a => [Number(a?.sequence), a]));
  const marks = marksFrom(kept, (results || []).map(r => judgedRow(factsOfResult(r, stepAt.get(Number(r?.sequence))))));
  const said = (results || []).some(r => r?.status === 'failed') ? 'failed' : 'completed';
  const { status, reason } = judgeExpected(marks, said);
  if (status === 'completed' && marks.failedMarked.length) {
    const n = marks.failedMarked.length;
    return { exitCode: 0, line: `Failed as expected: a known issue. ${n === 1 ? 'Step' : 'Steps'} ${stepNumbers(marks.failedMarked)} failed, and no other step did, so this run passes. The known issue: “${marks.why}”.` };
  }
  if (status === 'failed' && reason) return { exitCode: 1, line: ALARM.test(reason) ? `Passed, but a known issue was expected. ${reason}` : reason };
  return null;
}
