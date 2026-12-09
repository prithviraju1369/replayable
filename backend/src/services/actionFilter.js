/**
 * Session-wide action cleanup, ported from the extension's ActionFilter to
 * operate on DB row shape (snake_case, locator_value_1). Runs once over the
 * full ordered session at completion.
 */
export function filterActions(actions) {
  let filtered = actions;
  filtered = removeClicksBeforeDblclick(filtered);
  filtered = removeClickBeforeType(filtered);
  filtered = removeConsecutiveDuplicates(filtered);
  return filtered;
}

// The frame a step was recorded in (`frame_chain`, null on the page itself). The same
// selector in two different frames is two different elements.
function frameKey(a) {
  const chain = a.frame_chain;
  if (!chain) return '';
  return typeof chain === 'string' ? chain : JSON.stringify(chain);
}
const sameFrame = (a, b) => frameKey(a) === frameKey(b);

function sameElement(a, b) {
  if (!a.locator_value_1 || !b.locator_value_1) return false;
  return a.locator_value_1 === b.locator_value_1 && sameFrame(a, b);
}

function capturedMs(a) {
  const t = Number(a.capturedAt ?? a.captured_at);
  return Number.isFinite(t) ? t : null;
}

// A double-click reaches the page as click, click, dblclick. Only the dblclick is the
// step; replaying the clicks as well would toggle or open the target before it.
export const DBLCLICK_WINDOW_MS = 700;

function removeClicksBeforeDblclick(actions) {
  const drop = new Set();
  for (let i = 0; i < actions.length; i++) {
    if (actions[i].action_type !== 'dblclick') continue;
    const at = capturedMs(actions[i]);
    // At most the two clicks directly before it, on the same element, inside the window.
    for (let j = i - 1; j >= 0 && j >= i - 2; j--) {
      const prev = actions[j];
      if (prev.action_type !== 'click' || !sameElement(prev, actions[i])) break;
      const t = capturedMs(prev);
      if (at == null || t == null || at - t > DBLCLICK_WINDOW_MS || at - t < 0) break;
      drop.add(j);
    }
  }
  return drop.size ? actions.filter((_, i) => !drop.has(i)) : actions;
}

// The click that focuses a field before typing into it, or that toggles a checkbox the
// recorder also reports as `check`, is implied by the step that follows: replaying both
// would tick and untick the box.
const IMPLIES_PRECEDING_CLICK = new Set(['fill', 'check']);

function removeClickBeforeType(actions) {
  const result = [];
  for (let i = 0; i < actions.length; i++) {
    const current = actions[i];
    const next = actions[i + 1];
    if (current.action_type === 'click' && IMPLIES_PRECEDING_CLICK.has(next?.action_type) && sameElement(current, next)) {
      continue; // drop the click, keep the fill / check
    }
    result.push(current);
  }
  return result;
}

function removeConsecutiveDuplicates(actions) {
  const result = [];
  for (const current of actions) {
    const prev = result[result.length - 1];
    if (prev && isDuplicate(prev, current)) {
      if (current.action_type === 'fill' || current.action_type === 'scroll') result[result.length - 1] = current; // latest value wins
      continue;
    }
    result.push(current);
  }
  return result;
}

// Two clicks on the same element are one click only when they happened within this
// window (a label forwarding to its input, a framework re-dispatch). Slower repeats are
// what the user did on purpose: "Add to cart" twice, "+" on a quantity, "Next" twice.
export const CLICK_REDISPATCH_MS = 300;

// Only these types ever collapse. Everything else is kept as recorded, repeated or not:
// `press` ArrowDown three times is three steps, and hover, dblclick, rightclick, check,
// upload, dialog and wait-for-url are each something the user did (or the page did) once.
const COLLAPSIBLE_TYPES = new Set(['click', 'fill', 'scroll']);

function isDuplicate(a, b) {
  if (a.action_type !== b.action_type) return false;
  if (!COLLAPSIBLE_TYPES.has(a.action_type)) return false;
  // Consecutive scrolls of the same target are one scroll to the final position.
  if (a.action_type === 'scroll') return (a.locator_value_1 || '') === (b.locator_value_1 || '') && sameFrame(a, b);
  if (!sameElement(a, b)) return false;
  if (a.action_type === 'fill' && a.value === b.value) return true;
  if (a.action_type === 'click') {
    const ta = Number(a.capturedAt ?? a.captured_at), tb = Number(b.capturedAt ?? b.captured_at);
    if (Number.isFinite(ta) && Number.isFinite(tb)) return Math.abs(tb - ta) <= CLICK_REDISPATCH_MS;
    return true; // legacy rows without capture times keep the old behaviour
  }
  return false;
}
