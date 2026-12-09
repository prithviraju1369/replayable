// "Fail a step when the page…" (test page → More settings; corpus/app-side-2026-12-05/APP-SIDE.md,
// feature 9): the test's own setting, kept on the test (`sessions.fail_when`, migration 126).
//   errorPage    the page shows an error page: a load of a window ended on an answer of 400 or more
//   scriptError  the page's scripts have an error that nothing catches (scripts of other sites too)
//   question     the page asks a question (an alert, a confirm, a prompt) that no step answers
// Each is off until a person ticks it (or the import of a test from code fills it). Only true keys
// are kept, and none is NULL: every test of today, which runs exactly as before.
// Read where a computer is picked (stepVersions.js neededAppFor), where a run in the person's own
// browser is refused (codeImport/stepCode.js browserRefusal) and where a run is sent out
// (runService.dispatchRun → `job.failWhen`, runner engine/pageWentWrong.js).
export const FAIL_WHEN_KEYS = ['errorPage', 'scriptError', 'question'];

// One step may say of itself that an error page is meant there: a "Go to" whose page may be an error
// page (a test of the site's own "not found" page; Cypress's visit with failOnStatusCode: false). A
// plain step field, `input_type` on a `navigate` step, so it goes wherever the step goes (a copy, an
// export, a run's job): set in the step's details ("This page may be an error page") and by the import
// of an "open" that says "status": "any" (codeImport/compile.js, from habits 4). Such a step is not
// failed for the page's answer, by neither rule that would: the test's box "shows an error page", and
// the visit's own rule of a test from Cypress (`code.status`). The engine reads it in
// runner engine/pageWentWrong.js (mayBeErrorPage, the same words); an app before it would fail the
// step in silence, so a step that says it where a rule would fail it needs stepVersions.js CODE_APP_6.
export const MAY_BE_ERROR_PAGE = 'may-be-error-page';
export const mayBeErrorPage = (a) => (a?.action_type ?? a?.actionType) === 'navigate' && (a?.input_type ?? a?.inputType) === MAY_BE_ERROR_PAGE;

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** The setting as it is kept and sent: its true keys of the three, or null when none is. Anything else reads as off. */
export function keptFailWhen(value) {
  if (!isObject(value)) return null;
  const out = {};
  for (const k of FAIL_WHEN_KEYS) if (value[k] === true) out[k] = true;
  return Object.keys(out).length ? out : null;
}

/**
 * What a request may say (PATCH /sessions/:id `fail_when`): the keys it names change, true ticks and
 * false unticks; null unticks all three. → { on, off } (the keys to tick and to untick), { all: false },
 * or { error }.
 */
export function failWhenChange(input) {
  if (input === null) return { all: false };
  if (!isObject(input)) return { error: 'fail_when is an object such as { "errorPage": true }, or null' };
  const on = [], off = [];
  for (const [k, v] of Object.entries(input)) {
    if (!FAIL_WHEN_KEYS.includes(k)) return { error: `fail_when knows ${FAIL_WHEN_KEYS.join(', ')}` };
    if (typeof v !== 'boolean') return { error: `fail_when.${k} is true or false` };
    (v ? on : off).push(k);
  }
  return { on, off };
}

/**
 * The setting of a test from code after an upload (services/codeImportService.js), key by key, as
 * with its retries: where the test still has what the code said last time (`before`, null when the
 * code said none), it takes what the code says now (`said`); a key somebody ticked or unticked on the
 * test's page stays theirs. `current`: what the test has now.
 */
export function failWhenAfter({ said = null, before = null, current = null } = {}) {
  const now = keptFailWhen(said) || {}, was = keptFailWhen(before) || {}, has = keptFailWhen(current) || {};
  const out = {};
  for (const k of FAIL_WHEN_KEYS) if (has[k] === true ? (was[k] === true ? now[k] === true : true) : (was[k] === true ? false : now[k] === true)) out[k] = true;
  return Object.keys(out).length ? out : null;
}
/** Do two settings say the same? */
export const sameFailWhen = (a, b) => JSON.stringify(keptFailWhen(a)) === JSON.stringify(keptFailWhen(b));
