// "Only if shown" steps: a step that acts on something that is not always there (a cookie
// banner, a newsletter popup, a country picker on a first visit). The replay waits a short
// while for the step's element with the usual self-healing lookup; when it does not show
// up the step is reported `skipped` ("Not shown this time, skipped") and the run goes on
// and can pass. When it is there the step runs normally: a failure after the element was
// found is a real failure. Steps that do not act on an element ignore the flag.
import { findElement as defaultFindElement } from './selfHealingLocator.js';
import { scopeForStep as defaultScopeForStep } from './frames.js';
import { wordsOf, locatorsOf } from './wordsFit.js';
import { namesElement } from './codeLocator.js';

export const ONLY_IF_SHOWN_WAIT_MS = 3000;
export const NOT_SHOWN_MESSAGE = 'Not shown this time, skipped';

// Kinds that act on (or look for) one element. Absence checks, navigation, tabs, dialogs,
// network and design checks are not "shown or not" steps.
const ELEMENT_KINDS = new Set([
  'click', 'element', 'fill', 'select', 'scroll', 'drag', 'drag-offset', 'press', 'hover', 'dblclick',
  'rightclick', 'check', 'upload', 'assert-element-visible', 'assert-text-visible',
]);

const LOCATOR_FIELDS = ['locator_value_1', 'locator_value_2', 'locator_value_3', 'locator_value_4', 'locator_value_5', 'locator_value_6', 'locator_value_7'];

/** Pure: does the flag apply to this step (flag set, an element kind, at least one locator)? */
export function onlyIfShownApplies(action) {
  if (!action || action.only_if_shown !== true) return false;
  if (!ELEMENT_KINDS.has(action.action_type)) return false;
  return LOCATOR_FIELDS.some(f => typeof action[f] === 'string' && action[f].trim()) || namesElement(action);
}

/** Pure: is this lookup error "nothing there" (element or frame not found)? */
export function isNotShownError(err) {
  const msg = String(err?.message || '');
  return /^(?:Element not found|Not found on the page)/i.test(msg) || /recorded inside a frame, .* was not found/i.test(msg);
}

/** Pure: the result a step that was not shown reports. */
export function notShownResult(action, { waitedMs = ONLY_IF_SHOWN_WAIT_MS, locatorLog = null } = {}) {
  return {
    actionId: action.id,
    sequence: action.sequence,
    status: 'skipped',
    screenshotPath: null,
    errorMessage: NOT_SHOWN_MESSAGE,
    selectorUsed: null,
    locatorLog,
    visualComparison: { notShown: { skipped: true, waitedMs } },
    executionTimeMs: waitedMs,
  };
}

// Looks for the step's element (in its frame, if it was recorded in one) for up to
// `timeoutMs`. Resolves { shown: true, locatorLog } or { shown: false, waitedMs, locatorLog }. A lookup
// that fails for another reason (an invalid selector chain) is thrown: that is a real error.
export async function probeShown(page, action, { timeoutMs = ONLY_IF_SHOWN_WAIT_MS, findElement = defaultFindElement, scopeForStep = defaultScopeForStep, now = Date.now } = {}) {
  const started = now();
  try {
    const { scope } = await scopeForStep(page, action, { timeoutMs, urlGraceMs: Math.min(timeoutMs, 3000) });
    const left = Math.max(250, timeoutMs - (now() - started));
    const found = await findElement(scope, action, { timeoutMs: left, healGraceMs: Math.min(left, 3000), ...(action.action_type === 'upload' ? { state: 'attached' } : {}), ...(action.action_type === 'assert-element-visible' ? { words: wordsOf(action, locatorsOf(action)) } : {}) });
    return { shown: true, locatorLog: found?.locatorLog ?? null };
  } catch (err) {
    if (!isNotShownError(err)) throw err;
    return { shown: false, waitedMs: Math.max(0, now() - started), locatorLog: err.locatorLog ?? null };
  }
}
