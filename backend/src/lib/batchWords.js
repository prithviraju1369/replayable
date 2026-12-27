// How a finished batch went, in one sentence: the batch's page, the "Past batches" list and the
// Slack message say the same (review round three, D2: Slack and the list said "Passed" for a batch
// whose tests check nothing, while its page said so in amber). The dashboard has the same words in
// frontend/src/lib/runWords.ts (testsPassedLine, ranWithoutChecksLine); keep the two the same
// (batchWords.test.js and runWords.test.ts hold the same sentences). Pure; imports nothing.

/** "2 of 2 tests passed", "1 of 3 tests passed"; with `of` 0: "No test ran". */
export function testsPassedLine(passed, of) {
  if (!of) return 'No test ran';
  return `${passed} of ${of} ${of === 1 ? 'test' : 'tests'} passed`;
}

/** "2 of 6 tests passed. 1 of those has no checks" · "1 of 1 test passed. It has no checks" */
export function ranWithoutChecksLine(ran, of, unchecked) {
  // The third review of 2026-12-07 (B9): "ran without errors" read as a second kind of result; a test passed, and some of those have no checks.
  const first = `${ran} of ${of} ${of === 1 ? 'test' : 'tests'} passed.`;
  if (ran === 1 && unchecked === 1) return `${first} It has no checks`;
  return `${first} ${unchecked} of those ${unchecked === 1 ? 'has' : 'have'} no checks`;
}

/** Did this finished run do its steps and check nothing? (`no_checks`: a test from code; `check_count` 0: any run.) */
export function ranButCheckedNothing(run) {
  return run?.status === 'completed' && !run.known_fault && (!!run.no_checks || run.check_count === 0);
}

/** runs: [{ status, known_fault?, no_checks?, check_count? }] → { total, passed, failed, unchecked, knownIssue, skipped }
 * (`skipped`: runs that did not run because what they start from did not pass; `stopped`: runs a person stopped). */
export function batchCounts(runs) {
  const list = runs || [];
  const unchecked = list.filter(ranButCheckedNothing).length, knownIssue = list.filter(r => r.status === 'completed' && r.known_fault).length;
  const completed = list.filter(r => r.status === 'completed').length;
  return { total: list.length, passed: completed - unchecked - knownIssue, failed: list.filter(r => r.status === 'failed').length, unchecked, knownIssue, skipped: list.filter(r => r.status === 'skipped' && !r.stopped_at).length, stopped: list.filter(r => r.stopped_at).length };
}

/**
 * The sentence and its colour for a batch that is over, from its counts:
 * { line, tone: 'success' | 'warning' | 'danger' }. Amber when some of its tests check nothing or passed
 * with a known issue; red when a test failed.
 */
export function batchVerdict({ total = 0, passed = 0, failed = 0, unchecked = 0, knownIssue = 0, skipped = 0, stopped = 0 } = {}) {
  const base = unchecked ? ranWithoutChecksLine(passed + unchecked, total, unchecked) : testsPassedLine(passed, total);
  // A skipped test fails the batch (owner 2026-12-12): it says how many, after the count.
  const said = skipped ? `${base.replace(/\.$/, '')}; ${skipped} skipped because ${skipped === 1 ? 'the test it starts from' : 'the tests they start from'} did not pass.` : base;
  // Stopped by a person: neither passed nor failed, so amber when nothing failed.
  const line = stopped ? `${said.replace(/\.$/, '')}; ${stopped} stopped` : said;
  return { line, tone: failed || skipped ? 'danger' : stopped || unchecked || knownIssue || !total ? 'warning' : 'success' };
}
