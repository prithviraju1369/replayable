// COPY of frontend/src/lib/knownFault.js. Do not edit: change the original and run
// `node scripts/sync-run-page-words.mjs`.
// A known fault on a step (backend lib/expectedFailure.js): the run passes while that step fails, and
// turns red on the day it passes, so the team hears when it is fixed. Any other step that fails still
// fails the run. A person sets it on a step that failed in the latest run; the import sets it on every
// step of a test its code expects to fail. Here: the words of the test page and of the run's headline.
// Pure, and it imports nothing.

/** What a finished run that passed on a known fault carries (backend services/codeChecks.js). */

export const WHY_LEAST = 8, WHY_MOST = 200;

/** The known fault of a step, or of a step of a run (its snapshot); null when it has none. */
export function faultOf(s) {
  const m = s?.known_fault;
  return m && typeof m.why === 'string' && m.why.trim() ? { why: m.why.trim(), ...(m.mayPass === true ? { mayPass: true } : {}), ...(m.fromCode === true ? { fromCode: true } : {}) } : null;
}

/** Why the words a person typed cannot be a known fault (as the server says it); null when they can. */
export function faultWordsProblem(raw) {
  const why = raw.replace(/\s+/g, ' ').trim();
  if (why.length < WHY_LEAST) return `Say what the known issue is, in at least ${WHY_LEAST} characters.`;
  if (why.length > WHY_MOST) return `Say what the known issue is in at most ${WHY_MOST} characters.`;
  return null;
}

// ── The test page ─────────────────────────────────────────────────────────────
export const MARK_LABEL = 'A known issue: let the run pass until it is fixed';
export const FIELD_LABEL = 'Why is this a known issue?';
export const FIELD_PLACEHOLDER = 'Sorting does nothing for problem_user (BUG-123)';
export const FIELD_HINT = 'Name the bug, with its ID if it has one. The run passes while this step fails. On the day this step passes, the run fails, so you hear that the issue is fixed. Any other step that fails still fails the run.';
export const TAG = 'Known issue';
/** A step of a run that failed as its known issue says it would: never a bare "Failed" (review 2026-12-07). */
export const FAILED_KNOWN_LABEL = 'Failed (known issue)';
/** The details line of a step that has one. */
export const detailsLine = (f) => `Known issue: “${f.why}”`;

/**
 * The step menu's line for a step's own warn-only switch, or null while the step has a known fault (two
 * ways to let a run pass on one step read as the same; the known fault says when it is fixed, so it is
 * the one shown). A step that is warn-only already keeps the line that undoes it.
 */
export const WARN_ONLY_LABEL = 'If this step fails, carry on (the run still passes)';
export function warnOnlyLabel(s) {
  // One line, with a tick that shows whether it is on (the usability review of 2026-12-06, B8): the
  // words no longer change with the state.
  if (s.warn_only) return WARN_ONLY_LABEL;
  return faultOf(s) ? null : WARN_ONLY_LABEL;
}

/** The menu line that takes it off: from this step, or from every step that has the same fault. */
export function removeLabel(steps, f) {
  const same = steps.filter(s => faultOf(s)?.why === f.why).length;
  return same > 1
    ? { label: `This is fixed: remove the known issue (from all ${same} steps)`, all: true }
    : { label: 'This is fixed: remove the known issue', all: false };
}

// ── The run's headline ────────────────────────────────────────────────────────
/** The verdict of a run that passed over a failed step with a known issue (the usability review of
 *  2026-12-06, C5: such a run had no verdict of its own). One wording for the headline, lists and tabs. */
export const KNOWN_ISSUE_VERDICT = 'Passed with a known issue';
/**
 * A reason the server or an older app wrote with the earlier word ("known fault"), as a person reads it
 * now ("known issue"). Only for showing: what is stored and what the patterns below read stays as written.
 */
export function issueWords(text) {
  return (typeof text === 'string' ? text.replace(/\b([Kk])nown faults?\b/g, (m, k) => `${k}nown issue${m.endsWith('s') ? 's' : ''}`) : text);
}

// The reasons the server writes when it judges such a run (backend lib/expectedFailure.js).
const ALARM = /^Steps? \d[\d, a-z]{0,60} passed\. If “/;

// ── A known issue that no longer happens ──────────────────────────────────────
// Such a run is red while every step passed: "Failed" beside "18/18 steps" on Home and the runs list
// looked like a bug of ours (the QA-terms review of 2026-12-07, N6). So wherever the verdict shows, it
// says why, with the step, and how to clear it.
const PASSED_STEPS = /^(Steps?) (\d[\d, a-z]{0,60}?) passed\. If “/;

/** A run that failed only because the step(s) with a known issue passed; null for every other run. `failure_reason` as the server wrote it. */
export function fixedIssue(run) {
  if (!run || run.status !== 'failed') return null;
  const m = PASSED_STEPS.exec(String(run.failure_reason || ''));
  if (!m) return null;
  const many = m[1] === 'Steps', steps = `${many ? 'steps' : 'step'} ${m[2]}`;
  const why = `a known issue no longer happens (${steps} passed)`;
  const issue = /passed\. If “([\s\S]{1,400}?)” is fixed, remove the known (?:fault|issue)\b/.exec(String(run.failure_reason || ''))?.[1] ?? null;
  return {
    title: `Failed: ${why}`, why, issue,
    clear: `To clear it, remove the known issue from ${many ? 'those steps' : steps}: on the test’s page, open the step’s menu and choose “This is fixed: remove the known issue”.`,
  };
}
const NOT_CHECKED = /^Steps? \d[\d, a-z]{0,60} (?:was|were) not checked in this run, so nothing is known about the known (?:fault|issue)\b/;

/**
 * The run's headline when it was judged by a known fault; null when the usual one says it (no known
 * fault, another step that failed, a run that did not get through). `knownFault`: what the run carries
 * when it passed on one; `said(r)`: what a step that did not hold found.
 */
export function knownFaultVerdict(o) {
  if (o.status === 'completed' && o.knownFault) {
    const at = o.knownFault.at?.[0] ?? null;
    const r = (o.results || []).find(x => x.sequence === at && x.status === 'failed');
    const did = r ? ` did not hold: ${o.said(r).replace(/[.\s]+$/, '')}.` : ' did not hold.';
    return { tone: 'warning', title: KNOWN_ISSUE_VERDICT, reason: `Step ${at ?? '?'}${did} The known issue: “${o.knownFault.why}”. The run passes while this step fails.`, step: at };
  }
  if (o.status !== 'failed') return null;
  // Said at the step that passed (pressing the reason shows it; its "Change this step" leads to the menu that removes the fault).
  if (ALARM.test(o.failureReason || '')) return { tone: 'danger', title: fixedIssue({ status: 'failed', failure_reason: o.failureReason })?.title || 'Failed: a known issue no longer happens', reason: issueWords(o.failureReason), step: passedFault(o.results)?.sequence ?? null };
  if (NOT_CHECKED.test(o.failureReason || '')) return { tone: 'danger', title: 'Nothing is known about the known issue', reason: issueWords(o.failureReason), step: null };
  return null;
}

/** The first step with a known fault that must fail and passed: the one a red "Passed, but…" run is about. */
export function passedFault(results) {
  return (results || []).find(r => r.status === 'passed' && faultOf(r) && !faultOf(r).mayPass);
}

/** The step a failed run is said to have failed at: the first that failed without a known fault. */
export function firstRealFailure(results) {
  return results.find(r => r.status === 'failed' && !faultOf(r)) || results.find(r => r.status === 'failed');
}

/**
 * The failed step "Report a bug" writes about, or null when there is none to report: a run that passed on
 * its known fault has no new bug (the fault is the bug, already known); a run that failed reports the
 * first step that failed without a known fault.
 */
export function bugStepOf(status, results, knownFault) {
  if (status === 'completed' && knownFault) return null;
  return results.find(r => r.status === 'failed' && !faultOf(r)) || null;
}

// Why a run is amber, on every list and report that shows "Known fault". A run whose marked steps must
// fail turns red on the day they pass. A test whose code says that a pass is fine too (pytest's plain
// xfail: the run's note carries `mayPass`, backend services/codeChecks.js runsWithKnownFault) never does:
// its sentence must not promise it (review of 2026-12-06).
export const KNOWN_FAULT_WHY = 'It passed because the only steps that failed have a known issue. It turns red on the day they pass.';
export const KNOWN_FAULT_MAY_PASS_WHY = 'It passed because the only steps that failed have a known issue. A pass is fine too, as the code this test came from says: it stays green on the day they pass.';
export function knownFaultWhy(run) {
  return (run?.known_fault)?.mayPass === true ? KNOWN_FAULT_MAY_PASS_WHY : KNOWN_FAULT_WHY;
}
