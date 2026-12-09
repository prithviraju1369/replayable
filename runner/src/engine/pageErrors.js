// The errors a page's own scripts log during a run, kept for "Page is healthy" checks
// (pageHealth.js): an exception nothing caught, a promise rejected with nothing handling
// it, and what the page's scripts wrote with console.error.
//
// The browser's own console lines are left out: "Failed to load resource", a request
// blocked by CORS or by the page's content policy. They are not errors of the page's
// scripts, the recorder cannot see them from inside the page (so a check added there
// would not have listed them), and a failed image or link has rules of its own. They are
// told apart by what they carry: a line a script wrote has the values it was called with,
// a line the browser wrote has none.
//
// An error belongs to the page AS IT IS NOW: the log of a page starts again when its main
// frame asks for a new document, so an error on the page before does not fail a check on
// this one. A page that only changes its address (a single-page app) keeps its log.
const MAX_ENTRIES = 500;
const MAX_TEXT = 2000;

// "Fail a step when the page has an error in its scripts that nothing catches" (pageWentWrong.js): a
// step is failed for one that came since the last look (`mark`, `uncaughtAfter`), an unhandled
// rejection too, whatever document it came from; a console.error is not one. (Every frame of the
// page is heard here, scripts of other sites too.)

export function createPageErrorLog() {
  const entries = [];               // { page, ts, kind, text, n }
  const since = new WeakMap();      // page → when its current document was asked for
  const attached = new WeakSet();
  let count = 0;                    // entries ever logged: `n` of the last one

  function push(page, kind, text) {
    const t = String(text == null ? '' : text).slice(0, MAX_TEXT);
    if (!t.trim()) return;
    entries.push({ page, ts: Date.now(), kind, text: t, n: ++count });
    if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
  }

  function attach(page) {
    if (!page || attached.has(page) || typeof page.on !== 'function') return;
    attached.add(page);
    since.set(page, 0);
    page.on('request', (request) => {
      try { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) since.set(page, Date.now()); } catch { /* page gone */ }
    });
    // Uncaught exceptions and unhandled rejections both arrive here.
    page.on('pageerror', (error) => push(page, 'exception', error && error.message ? `${error.name && !String(error.message).startsWith(error.name) ? `${error.name}: ` : ''}${error.message}` : String(error)));
    page.on('console', (message) => {
      try {
        if (message.type() !== 'error') return;
        if (!message.args().length) return;       // the browser's own line, not a script's
        push(page, 'console', message.text());
      } catch { /* page gone */ }
    });
  }

  return {
    attach,
    // Every page of the context, including popups and tabs opened later.
    attachContext(context) {
      for (const p of context.pages()) attach(p);
      context.on?.('page', attach);
    },
    // The errors of the page's current document, oldest first: [{ kind, text }].
    errorsFor(page) {
      const from = since.get(page) ?? 0;
      return entries.filter(e => e.page === page && e.ts >= from).map(({ kind, text }) => ({ kind, text }));
    },
    // Where the log stands now, and the uncaught errors of every page of the run logged after
    // such a mark, oldest first (texts). A page that loaded another document since keeps them.
    mark: () => count,
    uncaughtAfter(mark) { return entries.filter(e => e.n > mark && e.kind === 'exception').map(e => e.text); },
  };
}
