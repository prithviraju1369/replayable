// How long runs took. A run's time starts when a browser begins it, so waiting for one is not in it.
type Times = { started_at: string | null; completed_at: string | null };

/** One run: null while it runs, and for one that never started. */
export const runTookMs = (r: Times): number | null => runsTookMs([r]);

/** Several runs together, from the first that started to the last that ended: runs side by side are not
 * added up (the server says a batch's `took_ms` by the same rule: services/runBatchService.js). */
export function runsTookMs(runs: Times[]): number | null {
  const ran = runs.filter(r => r.started_at && r.completed_at);
  if (!ran.length) return null;
  const ms = Math.max(...ran.map(r => Date.parse(r.completed_at!))) - Math.min(...ran.map(r => Date.parse(r.started_at!)));
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}
