// The tests of one group of a batch plan (owner 2026-12-14) run one after another on this computer, in
// one browser kept open between them. Each test starts with everything the one before it ended with:
// the cookies and stored values of every site, each tab's session storage, the page it was on and the
// values it remembered. Nothing of it leaves this computer (the platform gives the group's next test
// only to the computer that ran the one before: backend jobService.leaseNext, `pinned_worker_id`).
// `job.keep` = { key, pos, last } (backend runService.dispatchRun). Desktop app 1.1.44
// (backend lib/stepVersions.js GROUP_APP): an older one does not take such a job. On BrowserStack
// (2026-12-24, our cloud's runner only) the group's tests share one session of theirs the same way.

const kept = new Map();        // key → { browser, engine, state, timer }
// A group whose next test never comes (it was cancelled, the batch was stopped) frees its browser.
export const KEEP_IDLE_MS = 10 * 60 * 1000;

const closeQuietly = (browser) => Promise.resolve().then(() => browser?.close?.()).catch(() => {});

/** What the group's test before this one left, taken (nobody else may use that browser now). */
export function takeKept(key) {
  const entry = kept.get(key);
  if (!entry) return null;
  kept.delete(key);
  clearTimeout(entry.timer);
  return entry;
}

/** Kept for the group's next test, until it comes or KEEP_IDLE_MS passes. */
export function keepForNext(key, entry, { idleMs = KEEP_IDLE_MS } = {}) {
  const before = kept.get(key);
  if (before && before.browser !== entry.browser) { clearTimeout(before.timer); closeQuietly(before.browser); }
  const timer = setTimeout(() => { if (kept.get(key) === stored) { kept.delete(key); closeQuietly(entry.browser); } }, idleMs);
  timer.unref?.();
  const stored = { ...entry, timer };
  kept.set(key, stored);
}

/** Closes every kept browser (the worker stops). */
export async function closeAllKept() {
  const all = [...kept.values()];
  kept.clear();
  await Promise.all(all.map(e => { clearTimeout(e.timer); return closeQuietly(e.browser); }));
}

export const keptCount = () => kept.size;

/** The session storage of each open tab of the context, by the tab's origin (the last tab of an
 * origin wins): [{ origin, items: [[key, value], …] }]. A tab that is not a web page is passed by. */
export async function sessionStorageOf(context) {
  const out = new Map();
  for (const page of context?.pages?.() || []) {
    try {
      const got = await page.evaluate(() => ({ origin: location.origin, items: Object.entries(sessionStorage) }));
      if (got && /^https?:/.test(got.origin) && got.items.length) out.set(got.origin, got.items);
    } catch { /* a closed tab, a page that is not a web page */ }
  }
  return [...out].map(([origin, items]) => ({ origin, items }));
}

/** Put back into each new tab, before the site's own scripts, the session storage of its origin,
 * once: a tab whose session storage already holds something keeps what it holds. */
export async function restoreSessionStorage(context, list) {
  if (!list?.length) return;
  const script = await context.addInitScript((saved) => {
    try {
      if (sessionStorage.length) return;
      const mine = saved.find(s => s.origin === location.origin);
      if (mine) for (const [k, v] of mine.items) sessionStorage.setItem(k, v);
    } catch { /* storage refused on this page */ }
  }, list);
  givenBack.set(context, script);
}
const givenBack = new WeakMap();
/** The browser is closed and opened again: what the group's test before kept for a tab went with its
 * tab, so a new tab gets none of it (browserSteps.js reopen). */
export async function forgetSessionStorage(context) {
  const script = givenBack.get(context);
  if (!script) return;
  givenBack.delete(context);
  await script.dispose();
}

/** What the next test of the group starts from: the whole context, not only this test's sites. */
export async function stateToKeep({ context, page, remembered }) {
  return {
    storageState: await context.storageState(),
    session: await sessionStorageOf(context),
    url: (() => { try { const u = page?.url?.(); return /^https?:/.test(u || '') ? u : null; } catch { return null; } })(),
    remembered: { ...(remembered || {}) },
  };
}
