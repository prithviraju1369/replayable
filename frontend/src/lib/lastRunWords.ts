// The test page's line about the last run, and the header's count line (review 2026-12-07):
//   - "Last run failed · checks: 6 passed" did not say why a run failed whose checks all passed: one clause says it
//     (N16), in the run page's own words;
//   - "Last run failed" and "The 1 run so far passed" stood side by side as two sentences: one sentence now (N12, N16);
//   - "20 steps (14 actions, 6 checks)" counted a step that is turned off without saying so (N12): "; 1 turned off".
// Pure; imports nothing (the counting rule itself is lib/runCounts).

type RunLike = { status?: string | null; failed_count?: number | null; first_failed_step?: number | null; failure_reason?: string | null };

/** "a known issue no longer happens (step 10 passed)" · "failed at step 5 (16 steps failed)" · "failed at step 14" · "it did not run to its end" · null for a run that did not fail. */
export function failedBecause(run: RunLike | null | undefined): string | null {
  if (!run || run.status !== 'failed') return null;
  const reason = String(run.failure_reason ?? '');
  // A known issue that no longer happens: every step passed and the run is red (backend lib/expectedFailure.js writes the reason).
  const fixed = /^(Steps?) (\d[\d, a-z]{0,60}?) passed\. If “/.exec(reason);
  if (fixed) return `a known issue no longer happens (${fixed[1].toLowerCase()} ${fixed[2]} passed)`;
  if (/so nothing is known about the known (?:fault|issue)\b/.test(reason)) return 'a step with a known issue was not checked';
  const failed = run.failed_count ?? 0, at = run.first_failed_step;
  if (at) return failed > 1 ? `failed at step ${at} (${failed} steps failed)` : `failed at step ${at}`;
  if (failed > 0) return `${failed} ${failed === 1 ? 'step' : 'steps'} failed`;
  return 'it did not run to its end';
}

/** `all`: every run of the test, also the ones that wait or were stopped: one finished run among those is not "the only run". */
/** After "Last run passed" / "Last run failed", in the same sentence: ", the only run so far" · ", 2 of the last 4 runs passed" ('' when no run has finished). */
export function amongRuns(passed: number, finished: number, all = finished): string {
  if (finished <= 0) return '';
  if (finished === 1) return all > 1 ? '' : ', the only run so far';
  return `, ${passed} of the last ${finished} runs passed`;
}

/** "20 steps (14 actions, 6 checks; 1 turned off)": `line` is the count line as lib/runCounts.stepsLine says it. */
export function withTurnedOff(line: string, steps: { turned_off?: boolean | null }[] | null | undefined): string {
  const off = (steps || []).filter(s => s && s.turned_off === true).length;
  return off ? line.replace(/\)$/, `; ${off} turned off)`) : line;
}
