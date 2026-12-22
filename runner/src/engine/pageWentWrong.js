// "Fail a step when the page…" (the test page's More settings; backend lib/failWhen.js; APP-SIDE.md
// feature 9): what the page does by itself fails the step in which it happens, when the test says so.
// The setting comes with the job (`job.failWhen`, only its ticked boxes, the setting of the test being
// run for all of its steps). Each box is off until a person ticks it, and the run of a test with none
// ticked does exactly what it did.
//   errorPage    a load of a window (any tab, not a frame inside a page) ended on an answer of 400 or
//                more: the answer that ends the load counts (after its redirects), whatever step made it
//   scriptError  an error the page's scripts threw that nothing caught, an unhandled rejection too, on
//                any page of the run (pageErrors.js uncaughtAfter); a console.error is not one
//   question     a dialog no step answers (dialogs.js takeStray); the page still gets today's answer,
//                so the run goes on the same way
// After a step's work and before its picture, at most one of them fails the step, in that order, and
// what else came during it is let go. A step that failed for its own reason says it as well, so that
// the step after it is not blamed. A `dialog` step is not asked: what came during it is the next one's.
//
// The answers of the page loads are kept for every run (they are only listened to): a failed step on
// a page that came as an error page says so on the run page, with where to tick the box.
//
// One step may say that an error page is meant there: a "Go to" whose page may be an error page
// (`input_type` on a `navigate` step; "This page may be an error page" in the step's details, and the
// import of a visit the code allows any answer for; backend lib/failWhen.js has the same words). The
// loads of such a step are meant: they fail it by neither rule (the test's box here, the visit's own
// `code.status` in actionHandlers.js handleNavigate), and no later step is told that the page before
// it showed an error page.

export const FAIL_WHEN_KEYS = ['errorPage', 'scriptError', 'question'];
export const MAY_BE_ERROR_PAGE = 'may-be-error-page';
export const mayBeErrorPage = (action) => (action?.action_type ?? action?.actionType) === 'navigate' && (action?.input_type ?? action?.inputType) === MAY_BE_ERROR_PAGE;

/** The boxes a job has ticked, or null when none is (then nothing is watched). */
export function failWhenOf(job) {
  const v = job?.failWhen;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out = {};
  for (const k of FAIL_WHEN_KEYS) if (v[k] === true) out[k] = true;
  return Object.keys(out).length ? out : null;
}

const oneLine = (text, most = 200) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, most);

// The sentences a run reads (stepErrors.ts OWN_WORDS and shareable.js know how they begin). What the
// page itself said is cut to 200 characters; the run's secret values are taken out of every result
// before it leaves (testExecutor.js scrubbingReporter).
export const errorPageMessage = (status) => `The site showed an error page here (it answered ${status}).`;
/** The quoted error goes on its own line: the run page shows it under "Technical details". */
export function scriptErrorMessage(texts) {
  const first = oneLine(texts[0]);
  return texts.length === 1
    ? `The page's scripts had an error that nothing caught.${first ? `\nThe error: “${first}”` : ''}`
    : `The page's scripts had ${texts.length} errors that nothing caught.${first ? `\nThe first of them: “${first}”` : ''}`;
}
export function questionMessage({ message, accepted }) {
  const said = oneLine(message);
  return `The page asked ${said ? `“${said}”` : 'a question'} and no step answers it. It was answered ${accepted ? 'OK' : 'Cancel'}.`;
}

// A redirect is part of a load; the answer after it ends the load. (304 is an answer, not a redirect.)
const REDIRECT = new Set([301, 302, 303, 307, 308]);
const MOST_KEPT = 200;
const signInScheme = (response) => { try { return /\b(basic|digest|ntlm|negotiate)\b/i.exec(response.headers()['www-authenticate'] || '')?.[1].toLowerCase() || null; } catch { return null; } };

/** The answers that ended the loads of every window of a context, in order. */
export function createPageLoads() {
  const ends = [];                 // { n, page, status, meant? }
  const lastOf = new WeakMap();    // page → the load that ended last on it
  const attached = new WeakSet();
  let count = 0;
  function onResponse(response) {
    try {
      const request = response.request();
      if (!request.isNavigationRequest()) return;
      // (A request of a service worker has no frame: it throws, and is not a page load.)
      const frame = request.frame();
      if (frame.parentFrame()) return;
      const status = response.status();
      if (REDIRECT.has(status)) return;
      const page = frame.page();
      const end = { n: ++count, page, status, asks: status === 401 ? signInScheme(response) : null };
      lastOf.set(page, end);
      ends.push(end);
      if (ends.length > MOST_KEPT) ends.splice(0, ends.length - MOST_KEPT);
    } catch { /* not a page load of a window */ }
  }
  return {
    attachContext(context) {
      if (!context || attached.has(context) || typeof context.on !== 'function') return;
      attached.add(context);
      context.on('response', onResponse);
    },
    // Where the list stands now, and the first load since such a mark that ended on an error page.
    mark: () => count,
    errorAfter(mark) { return ends.find(e => e.n > mark && e.status >= 400 && !e.meant)?.status ?? null; },
    /** The loads since such a mark are meant, whatever they answered: those of a step that says its page may be an error page. */
    meant(mark) { for (const e of ends) if (e.n > mark) e.meant = true; },
    /** The answer that ended the last load of this page, or null (also for a load that was meant). */
    lastFor(page) { const end = page ? lastOf.get(page) : null; return end && !end.meant ? end.status : null; },
    /** The last load of this page was answered with the browser's own sign-in box (401): how it asks ("basic"), or null. */
    asksSignIn(page) { const end = page ? lastOf.get(page) : null; return end && !end.meant ? end.asks : null; },
    onResponse,
  };
}

/**
 * The look after each step: `look(action)` → the sentence of what the page did by itself since the
 * last look, or null. With nothing ticked it never looks, and takes nothing from the lists.
 */
export function createWatch({ failWhen, loads, pageErrors, dialogs }) {
  let since = failWhen ? { loads: loads.mark(), errors: pageErrors.mark() } : null;
  // Where the loads stood at the last look, also with nothing ticked (for a step whose loads are meant).
  let seen = loads.mark();
  return {
    /** Whether the dialogs no step answers are kept for the look (dialogs.arm `fail`). */
    questions: !!failWhen?.question,
    look(action) {
      if (action?.action_type === 'dialog') return null;
      // A "Go to" that says its page may be an error page: its loads are meant.
      if (mayBeErrorPage(action)) loads.meant(seen);
      seen = loads.mark();
      if (!failWhen) return null;
      const status = failWhen.errorPage ? loads.errorAfter(since.loads) : null;
      const thrown = failWhen.scriptError ? pageErrors.uncaughtAfter(since.errors) : [];
      const asked = failWhen.question ? dialogs.takeStray() : null;
      since = { loads: loads.mark(), errors: pageErrors.mark() };
      if (status != null) return errorPageMessage(status);
      if (thrown.length) return scriptErrorMessage(thrown);
      if (asked) return questionMessage(asked);
      return null;
    },
  };
}
