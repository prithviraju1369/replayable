// What a run's page and the lists of runs say about a run that was tried more than once
// (backend lib/runRetry.js: the test asks for a failed run to be tried again). It imports
// nothing, so it is tested as it is.
export interface RetriedTry { try: number; of: number; sequence?: number | null; actionType?: string | null; error?: string | null; failed?: number; on?: string; cloudMinutes?: number; at?: string }

export const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

// "The 1st try failed at step 4: Button “Buy” was not found (on Ana's Mac)."
export function tryLine(t: RetriedTry): string {
  const where = t.on === 'cloud' ? 'in the cloud' : t.on ? `on ${t.on}` : '';
  const at = t.sequence != null ? ` at step ${t.sequence}` : '';
  const why = t.error ? `: ${String(t.error).replace(/[.\s]+$/, '')}` : '';
  return `The ${ordinal(t.try)} try failed${at}${why}${where ? ` (${where})` : ''}.`;
}

export function retriedSaying(retried: RetriedTry[] | null | undefined, status: string): { tone: 'info' | 'warning'; title: string; lines: string[]; note: string } | null {
  const tries = Array.isArray(retried) ? retried.filter(t => t && Number.isInteger(t.try)) : [];
  if (!tries.length) return null;
  const now = tries.length + 1;
  const of = Math.max(now, Number(tries[tries.length - 1].of) || now);
  const lines = tries.map(tryLine);
  if (status === 'completed') {
    return { tone: 'warning', title: `Passed on the ${ordinal(now)} try (passed only when tried again)`, lines, note: 'This test asks for a failed run to be tried again, and what you see here is the try that passed. A test that needs another try is telling you something: the site or the test is not steady at that step.' };
  }
  if (status === 'failed') {
    return { tone: 'info', title: now >= of ? `Failed on all ${now} tries` : `Failed on the ${ordinal(now)} try`, lines, note: 'This test asks for a failed run to be tried again. What you see here is the last try.' };
  }
  return { tone: 'info', title: `Trying again: try ${now} of ${of}`, lines, note: 'This test asks for a failed run to be tried again. Each try is the whole test from its first step.' };
}

// A few words for a row in a list of runs: "on the 2nd try", "3 tries".
export function retriedMark(retried: RetriedTry[] | null | undefined, status: string): string | null {
  const n = Array.isArray(retried) ? retried.length : 0;
  if (!n) return null;
  if (status === 'completed') return `on the ${ordinal(n + 1)} try`;
  if (status === 'failed') return `after ${n + 1} tries`;
  return `try ${n + 1}`;
}

// The upload page of tests from code (backend codeImportService.preview: `retries` of each test, the number
// of the file's "retries" that the upload takes): one sentence on what their code says about trying a failed
// run again, or null.
export function codeRetriesSaying(tests: { retries?: number | null }[]): string | null {
  const asked = tests.map(t => t.retries).filter((n): n is number => Number.isInteger(n) && (n as number) > 0);
  if (!asked.length) return null;
  const most = Math.max(...asked);
  const which = tests.length === 1 ? 'this test' : asked.length === tests.length ? 'these tests' : `${asked.length} of these tests`;
  return `A failed run of ${which} is tried ${most === 1 ? 'once more' : `again up to ${most} times`}, as your code says.`;
}
