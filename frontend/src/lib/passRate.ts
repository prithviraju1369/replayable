// What a pass rate counts (the QA-terms review of 2026-12-07, N9): a run that "Passed with a known
// issue" is a pass. The team accepted that failure and gave it a name, the run's own verdict says
// "Passed", and a rate that dropped for it read as if something new had gone wrong. Such a run still
// has a filter of its own on the runs list, so it can be found. A run that checked nothing is not a
// pass: it could not have failed.
//
// One rule for every place that shows a rate or draws passed against failed: Home, the runs list, the
// project cards, the chart of runs per day, and the test page's "N of the last M runs passed".
// Pure; imports nothing.

// `check_count`: how many of the run's steps were checks, as the lists of runs and the tests list carry it
// (0: the run could not have failed on a wrong page; absent on an answer without counts).
type RateRun = { status?: string | null; no_checks?: boolean | null; known_fault?: unknown; check_count?: number | null };

/** A run that is over: it passed or failed. */
export const isFinishedRun = (r: RateRun): boolean => r.status === 'completed' || r.status === 'failed';

/**
 * Is this run shown as passed (a green dot, "N of M passed" of one test, the chart)? Passed, also with a known issue;
 * not a test from code that checked nothing. A recorded test without a check still reads "Passed" there, with an amber
 * "no checks" beside it; in a RATE it is no pass (countsInRate).
 */
export function countsAsPassed(r: RateRun | null | undefined): boolean {
  return !!r && r.status === 'completed' && !r.no_checks;
}
/** Does this run count as passed in a pass rate? As above, and not a run of any test that checked nothing (`check_count` 0). */
export function countsInRate(r: RateRun | null | undefined): boolean {
  return countsAsPassed(r) && r!.check_count !== 0;
}

/**
 * A run that did every step and checked nothing: its test has no check (the third look of 2026-12-07, A1: Home said
 * "Every test that ran this week passed" and 100% of three tests that check nothing). The batch page's rule
 * (lib/runWords.ts ranButCheckedNothing); a run that passed with a known issue is never one.
 */
export function passedWithoutChecks(r: RateRun | null | undefined): boolean {
  return !!r && r.status === 'completed' && !r.known_fault && (!!r.no_checks || r.check_count === 0);
}

/** The passed share of the finished runs among `runs`, 0 to 100; null when none finished, and when some went
 * through every step but no run had a check: "0%" beside green runs told a new person that everything was broken (2026-12-30). */
export function passRateOf(runs: RateRun[] | null | undefined): number | null {
  const done = (runs || []).filter(isFinishedRun);
  if (!done.length || (done.some(passedWithoutChecks) && !done.some(r => !r.no_checks && r.check_count !== 0))) return null;
  return Math.round((done.filter(countsInRate).length / done.length) * 100);
}

/** Said beside a pass rate (a tooltip): how it is counted. */
export const PASS_RATE_RULE = 'How this is counted: of the runs that finished, the share that passed. A run that passed with a known issue counts as passed. A run that checked nothing does not.';
/** The same, printed under a pass rate (the third look of 2026-12-07, N13: the rule was only in a tooltip). */
export const PASS_RATE_LINE = 'A run that passed with a known issue counts as passed. A run that checked nothing does not.';
/** The line under a pass rate (Home, a project's runs): about the very runs that are not counted, when there are some. `runs`: those of its days. */
export function passRateLine(runs: RateRun[], rate: number | null): { text: string; addCheck: boolean } | null {
  const done = runs.filter(isFinishedRun), n = done.filter(passedWithoutChecks).length;
  if (n) {
    const which = n < done.length ? `${n} of the ${done.length} runs` : n === 1 ? 'the only run' : `all ${n} runs`;
    return { addCheck: true, text: `Pass rate: ${which} checked nothing, so ${n === 1 ? 'it does' : 'they do'} not count as passed. Add a check to the test and run it again.` };
  }
  return rate == null ? null : { addCheck: false, text: `Pass rate: ${PASS_RATE_LINE[0].toLowerCase()}${PASS_RATE_LINE.slice(1)}` };
}
/** The small amber words beside "Passed" for a run that checked nothing, as the batch page says them. */
export const NO_CHECKS = 'no checks';
export const NO_CHECKS_WHY = 'This run checked nothing: every step could be done, but the test has no check, so it passes even when the page is wrong. Add a check on the test’s page or in the recorder.';
