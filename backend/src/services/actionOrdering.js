/**
 * Order actions by capture time. Pure — returns a new array, no mutation,
 * does not assign `sequence`. Legacy rows (capturedAt == null) fall back to
 * their existing `sequence` so already-recorded sessions keep their order.
 */
// A network check records the time its request started, which can be the very same
// millisecond as the click that fired the request (the handler runs synchronously). On a
// tie the check must come after the step, or it would replay before its trigger.
// Between the two sit the steps that describe what the previous step led to: the native
// `dialog` it opened and the `wait-for-url` for the page it loaded. They must replay right
// after their trigger (a dialog answer is armed by looking ahead from the step before it)
// and before any check of the resulting page.
// `remember` is added like a check (in the recorder's Add check menu): it reads the page, it does not act on it.
const CHECK_TYPES = /^(assert-|visual-check$|spacing-check$|remember$)/;
const CONSEQUENCE_TYPES = new Set(['dialog', 'wait-for-url']);
function tieRank(a) {
  const type = a.action_type ?? a.actionType ?? '';
  if (CHECK_TYPES.test(type)) return 2;
  return CONSEQUENCE_TYPES.has(type) ? 1 : 0;
}

export function orderActions(actions) {
  return [...actions]
    .map((a, i) => ({ a, i }))
    .sort((x, y) => {
      // Number(): captured_at is a BIGINT, which the database driver hands back as a string.
      const kx = Number(x.a.capturedAt ?? x.a.sequence ?? 0);
      const ky = Number(y.a.capturedAt ?? y.a.sequence ?? 0);
      if (kx !== ky) return kx - ky;
      const rx = tieRank(x.a), ry = tieRank(y.a);
      if (rx !== ry) return rx - ry;
      const ax = Number(x.a.arrivalIndex ?? 0);
      const ay = Number(y.a.arrivalIndex ?? 0);
      if (ax !== ay) return ax - ay;
      return x.i - y.i; // stable
    })
    .map(({ a }) => a);
}
