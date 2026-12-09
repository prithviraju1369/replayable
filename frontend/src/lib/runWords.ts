// Words about one run that several pages say the same way (the run page, the runs list, the batch
// page): deleting a run, and what a run that could not start is called. Pure; imports nothing.

/** The confirm before one run is deleted (the run page and the runs list). */
export const DELETE_RUN_CONFIRM = {
  title: 'Delete this run?',
  message: 'Its results, screenshots and what the page sent and received are deleted for good. The test itself and its other runs stay. This cannot be undone.',
  confirmLabel: 'Delete run',
  danger: true,
} as const;

/** A batch in which no test could run is not "Failed": nothing was tested (the usability review of 2026-12-06, B10). */
export const NOTHING_RAN = 'Nothing ran';

/** "2 of 2 tests passed", "1 of 3 tests passed"; with `of` 0: "No test ran". */
export function testsPassedLine(passed: number, of: number): string {
  if (!of) return 'No test ran';
  return `${passed} of ${of} ${of === 1 ? 'test' : 'tests'} passed`;
}

/**
 * Whether a finished run did its steps and checked nothing: its test has no check, so it cannot fail when the page is
 * wrong. `no_checks` is the server's word for a test from code; `check_count` (0) says it of any run in a batch's answer.
 */
export function ranButCheckedNothing(run: { status: string; no_checks?: boolean; known_fault?: unknown; check_count?: number | null }): boolean {
  return run.status === 'completed' && !run.known_fault && (!!run.no_checks || run.check_count === 0);
}

/**
 * The batch page's headline when some of its tests check nothing (the second review of 2026-12-06, N4): a bare green
 * "4 of 4 tests passed" told a person their shop was fine while nothing had been verified.
 * "2 of 6 tests passed. 1 of those has no checks" · "4 of 4 tests passed. 4 of those have no checks" · "1 of 1 test passed. It has no checks".
 * `ran`: the runs that completed (not over a known issue), with and without checks; `unchecked`: those of them that check nothing.
 */
export function ranWithoutChecksLine(ran: number, of: number, unchecked: number): string {
  // The third review of 2026-12-07 (B9): "ran without errors" read as a second kind of result; a test passed, and some of those have no checks.
  const first = `${ran} of ${of} ${of === 1 ? 'test' : 'tests'} passed.`;
  if (ran === 1 && unchecked === 1) return `${first} It has no checks`;
  return `${first} ${unchecked} of those ${unchecked === 1 ? 'has' : 'have'} no checks`;
}
/** Said under that headline, before the link to the guide. */
export const NO_CHECKS_MEANS = 'A test without a check passes whenever its steps can be done, even when the page is wrong.';
