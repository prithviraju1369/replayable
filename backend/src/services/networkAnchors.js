// Network checks (assert-network-request / assert-network-not-called) carry the step they
// are anchored to inside their JSON spec. The extension records a provisional number
// (its running action count) while the session is open, but the final step numbers are
// only known once the session is completed: actions are sorted by capture time, filtered,
// and renumbered. This pass sets every anchor to the final number of the nearest
// preceding non-assertion step, which is exactly where capture-time ordering placed the
// check. Explicit anchors edited later in the dashboard are not touched (they are made
// against final numbers and flagged with `anchorPinned`).
export const NETWORK_ASSERTION_TYPES = new Set(['assert-network-request', 'assert-network-not-called']);
// `dialog` only describes how the dialog its predecessor opened was answered, so the
// trigger of a request is that predecessor. `wait-for-url` anchors like the `navigate` it
// replaced: a page-load call belongs to the step that waits for that page.
const NON_ANCHOR_TYPES = /^(assert-|visual-check$|spacing-check$|remember$|wait$|dialog$|download$|api-call$|force-response$|set-offline$|db-query$|email$|block-start$|block-end$|condition$)/;

export function isAnchorableStep(actionType) {
  return !!actionType && !NON_ANCHOR_TYPES.test(actionType);
}

// `ordered` is the final, renumbered list ({ id, sequence, action_type | actionType, value }).
// Returns [{ id, value }] for every network check whose spec changed.
//
// A pinned anchor (`anchorPinned`, chosen in the dashboard against final step numbers) is
// never re-derived from position, but it is a step NUMBER and numbers move when a step is
// deleted or inserted before it. Callers that renumber pass `oldToNew` (Map: step number
// before → after, for every step that survived) and the pin follows its step. When the
// pinned step itself is gone, the pin is cleared and the check falls back to the nearest
// real step before it, i.e. it behaves like an ordinary positional anchor again. Without
// `oldToNew` pinned checks are untouched.
export function rewriteNetworkAnchors(ordered, { oldToNew = null } = {}) {
  const updates = [];
  let lastAnchorable = null;
  for (const a of ordered) {
    const type = a.action_type ?? a.actionType;
    if (!NETWORK_ASSERTION_TYPES.has(type)) {
      if (isAnchorableStep(type)) lastAnchorable = a.sequence;
      continue;
    }
    if (!a.value) continue;
    let spec;
    try { spec = JSON.parse(a.value); } catch { continue; }
    if (spec.anchorPinned) {
      if (!oldToNew || spec.anchorStep == null) continue;
      if (oldToNew.has(spec.anchorStep)) {
        const moved = oldToNew.get(spec.anchorStep);
        if (moved !== spec.anchorStep) updates.push({ id: a.id, value: JSON.stringify({ ...spec, anchorStep: moved }) });
        continue;
      }
      const { anchorPinned: _pin, ...unpinned } = spec;
      updates.push({ id: a.id, value: JSON.stringify({ ...unpinned, anchorStep: lastAnchorable ?? null }) });
      continue;
    }
    const next = lastAnchorable ?? null;
    if ((spec.anchorStep ?? null) === next) continue;
    updates.push({ id: a.id, value: JSON.stringify({ ...spec, anchorStep: next }) });
  }
  return updates;
}
