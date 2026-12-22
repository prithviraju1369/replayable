// How long a network check waits when its step does not say: the usual 10 s, or longer when its request
// came late in the recording. The recorder writes the time on new checks (1.0.48, `waitSecondsFor` in its
// services/networkSteps.js: the same rule); a check recorded before that has the two times it needs, its own
// (when the request was made) and its trigger step's, so an old test is not recorded again for it. A chat's
// answer was reported 17.7 s after the click, and every run of the test gave up after 10.
// A time the person set is always kept. A gap of over a minute is no wait: the step was moved or added later.
const USUAL_MS = 10_000, LONGEST_GAP_MS = 60_000;

/** `recorded_wait_ms` on each check that waits longer than usual; the times it is read from are left out. */
export function withRecordedWaits(rows) {
  const at = new Map(rows.map(r => [Number(r.sequence), r.captured_at == null ? NaN : Number(r.captured_at)]));
  return rows.map(({ captured_at, ...step }) => {
    if (step.action_type !== 'assert-network-request' || typeof step.value !== 'string') return step;
    let spec; try { spec = JSON.parse(step.value); } catch { return step; }
    if (!spec || typeof spec !== 'object' || spec.timeoutMs != null || spec.anchorStep == null || !(Number(spec.anchorStep) < Number(step.sequence))) return step;
    const gap = at.get(Number(step.sequence)) - at.get(Number(spec.anchorStep));
    if (!(gap > 0 && gap <= LONGEST_GAP_MS)) return step;
    const wait = Math.ceil((gap * 2) / 5000) * 5000;
    return wait > USUAL_MS ? { ...step, recorded_wait_ms: wait } : step;
  });
}

/** The steps of a run: the longer wait is put into the check itself, which every engine reads. */
export function useRecordedWaits(actions) {
  return actions.map(({ recorded_wait_ms, ...step }) => (recorded_wait_ms ? { ...step, value: JSON.stringify({ ...JSON.parse(step.value), timeoutMs: recorded_wait_ms }) } : step));
}
