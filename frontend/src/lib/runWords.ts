// Words about one run that several pages say the same way (the run page, the runs list, the batch
// page): deleting a run, and what a run that could not start is called. Pure; imports nothing.

/** The confirm before one run is deleted (the run page and the runs list). */
export const DELETE_RUN_CONFIRM = {
  title: 'Delete this run?',
  message: 'Its results, screenshots and what the page sent and received are deleted for good. The test itself and its other runs stay. This cannot be undone.',
  confirmLabel: 'Delete run',
  danger: true,
} as const;

/** What a person reads after pressing Stop when the run or batch had ended in the same moment. */
export const hadEnded = (what: 'run' | 'batch' | 'runs') => (what === 'runs' ? 'These runs had already finished' : `This ${what} had already finished`);

/** The confirm before a batch, or all runs of a comparison, is stopped: what stays and what does not run (one test is stopped without a question). */
export function stopBatchConfirm(done: number, of: number, what: 'batch' | 'runs' = 'batch') {
  const left = Math.max(0, of - done), one = what === 'batch' ? 'test' : 'run';
  return {
    title: what === 'batch' ? 'Stop this batch?' : 'Stop all runs of this comparison?',
    message: !left ? `${of === 1 ? `The ${one} has` : `All ${of} ${one}s have`} finished in the meantime: nothing is left to stop.` : `${done ? `${done} of ${of} ${one}s ${done === 1 ? 'is finished and keeps its result' : 'are finished and keep their results'}. ` : ''}${left} ${left === 1 ? `${one} is not finished. It will be stopped` : `${one}s are not finished. They will be stopped`}.`,
    confirmLabel: what === 'batch' ? 'Stop batch' : 'Stop all runs', cancelLabel: 'Keep running', danger: true,
  } as const;
}

/** How far a stopped run got: "After 2 of 4 steps", "Before its first step". */
export const stoppedAfter = (reported: number, expected: number | null | undefined): string =>
  (reported ? `After ${reported}${expected != null ? ` of ${expected}` : ''} ${(expected ?? reported) === 1 ? 'step' : 'steps'}` : 'Before its first step');

/** A stopped batch's headline: "Stopped by Asha: 3 of 10 tests had finished, 2 passed". `passed` are all that say
 * "Passed" in the list under it; `unchecked` of them have no checks. */
export function stoppedBatchLine(by: string | null | undefined, finished: number, of: number, passed: number, unchecked = 0): string {
  return `Stopped${by ? ` by ${by}` : ''}: ${finished ? `${finished} of ${of} ${of === 1 ? 'test' : 'tests'} had finished, ${passed} passed${unchecked ? ` (${unchecked === passed ? (passed === 1 ? 'it has' : 'they have') : `${unchecked} of them ${unchecked === 1 ? 'has' : 'have'}`} no checks)` : ''}` : 'no test had finished'}`;
}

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
