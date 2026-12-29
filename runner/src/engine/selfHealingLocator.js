const STEP_TIMEOUT_MS = 15000;
const POLL_INTERVAL_MS = 200;

// What happened to each selector of the chain while looking for the element. Stored with
// the step result (`run_results.locator_log`) so a run shows which locator did the work
// and when the recorded primary one stopped matching.
//   { used, index (1-based) | null, total, healed, attempts: [{ index, selector, outcome, matches? }], durationMs }
//   outcome: 'used' | 'agree' | 'mismatch' | 'not-found' | 'hidden' | 'invalid' | 'skipped'
//   ('agree'/'mismatch': another selector that also matched a visible element, the same one
//   or a different one; `consensus: { votes, dissent }` summarises the vote)
export function buildLocatorLog(locators, usedIndex, outcomes, startedAt) {
  return {
    used: usedIndex >= 0 ? locators[usedIndex] : null,
    index: usedIndex >= 0 ? usedIndex + 1 : null,
    total: locators.length,
    healed: usedIndex > 0,
    attempts: locators.map((selector, i) => ({
      index: i + 1,
      selector,
      outcome: i === usedIndex ? 'used' : outcomes[i]?.outcome ? outcomes[i].outcome : (usedIndex >= 0 && i > usedIndex) ? 'skipped' : 'not-found',
      ...(outcomes[i]?.matches != null ? { matches: outcomes[i].matches } : {}),
    })),
    durationMs: Math.max(0, Date.now() - startedAt),
  };
}

import { sureCopy } from './elementFacts.js';
import { resolveChainInPage } from './locatorConsensus.js';
import { findKindInPage } from './kindInPage.js';
import { kindFor, isNamed, kindTimeout, kindSettles, kindMissing, FINAL } from './kindUse.js';
import { wordsMissing, wordsToAct } from './wordsFit.js';
import { usesCode, findByCode, waitOf } from './codeLocator.js';

// A fallback selector that matches while the primary one does not is not trusted at once:
// mid-render the primary has nothing to match yet and a class/positional fallback happily
// matches the old or half-built page. The winner is accepted immediately only when the
// primary selector (or a strict majority of the valid ones) points at it; otherwise the
// chain is re-evaluated for this long (bounded by the step timeout) and the fallback is
// used only if it is still the best answer when the grace ends. The extension's
// stepExecutor.findElement applies the same rule with the same constant.
export const HEAL_GRACE_MS = 3000;

// page.evaluate fails with one of these while the page navigates under the step; the
// next poll runs against the new document. Anything else, repeated, means the page
// cannot evaluate at all (test doubles, a crashed target) and the first-match loop takes over.
const NAVIGATION_ERROR = /execution context was destroyed|navigat|cannot find context|frame (was|got) detached|context was destroyed/i;
const MAX_EVALUATE_FAILURES = 3;
const PIN_ATTEMPTS = 3;

// The element resolveChainInPage chose, as a handle. `.nth(k)` is computed one round trip
// earlier and a re-render in between can shift it onto a neighbour; the handle is that
// exact node, and acting on a node that has since been detached fails loudly (see
// firstAction) instead of silently hitting a lookalike.
async function pinnedHandle(page) {
  let h;
  try {
    h = await page.evaluateHandle(() => {
      const key = Symbol.for('qa.replay.pinned');
      const el = document[key];
      delete document[key];
      return el && el.isConnected ? el : null;
    });
  } catch { return null; }
  const el = typeof h?.asElement === 'function' ? h.asElement() : null;
  if (!el) await h?.dispose?.().catch(() => {});
  return el;
}

// A step on something whose words are data: the one that was named, or, when the page shows others
// this time, the one of the same kind (kindUse.js has the rules). A bare place in the page is not
// asked: it finds whatever stands there now, and passed for the thing itself. Mirrors the
// extension's findNamedOrKind (replay/stepExecutor.js).
const otherData = new WeakSet();   // the runs in which a step found other data than was recorded
const inVain = new WeakSet();      // those whose last step waited for data that never came
const runOf = (page) => { try { const p = typeof page.page === 'function' ? page.page() : page; return p.context(); } catch { return page; } };
async function findNamedOrKind(page, locators, use, timeoutMs, options) {
  const startedAt = Date.now(), deadline = startedAt + timeoutMs, settles = kindSettles(deadline, use, otherData.has(runOf(page)));
  const attached = options.state === 'attached', canPin = typeof page.evaluateHandle === 'function', words = use.strict ? options.words : null;
  const at = use.named.map(s => locators.indexOf(s));
  let outcomes = locators.map(() => ({ outcome: 'skipped' })), pinMisses = 0, failures = 0;
  const taken = async (selector, nth) => {
    const handle = canPin ? await pinnedHandle(page) : null;
    if (canPin && !handle && ++pinMisses < PIN_ATTEMPTS) return null;
    return { locator: resolveLocator(page, selector).nth(nth), ...(handle ? { handle } : {}), selectorUsed: selector };
  };
  for (;;) {
    try {
      const own = words && { ...words, says: at.map(i => words.says[i]), relaxed: at.map(i => words.relaxed[i]) };
      const r = use.named.length ? await page.evaluate(resolveChainInPage, { selectors: use.named, attached, pin: canPin, ...(own ? { words: own } : {}) }) : null;
      if (r) (r.outcomes || []).forEach((o, i) => { outcomes[at[i]] = o; });
      if (r && r.found && isNamed(use, use.named.filter((s, i) => r.outcomes[i]?.outcome === 'used' || r.outcomes[i]?.outcome === 'agree'))) {
        const got = await taken(r.relaxed ? own.relaxed[r.selectorIndex] : use.named[r.selectorIndex], r.nth);
        if (got) { const log = buildLocatorLog(locators, at[r.selectorIndex], outcomes, startedAt); log.used = got.selectorUsed; log.consensus = { votes: r.votes, dissent: r.dissent }; return { ...got, locatorLog: log }; }
        continue;
      }
      const found = use.only && !use.must ? null : await page.evaluate(findKindInPage, { kind: use.kind, strict: use.strict, pin: true, final: use.acts ? FINAL : '', must: use.must || null });
      failures = 0;
      if (settles(found, Date.now())) {
        const got = await taken(use.kind.selectors[found.index], found.nth);
        if (got) { const log = buildLocatorLog(locators, -1, outcomes, startedAt); log.used = got.selectorUsed; if (use.must) return { ...got, locatorLog: log }; otherData.add(runOf(page)); log.byKind = { recorded: use.kind.name || null, found: found.name || null }; return { ...got, locatorLog: log }; }
        continue;
      }
    } catch (err) {
      if (!NAVIGATION_ERROR.test(String(err?.message || err)) && ++failures >= MAX_EVALUATE_FAILURES) break;
    }
    if (Date.now() >= deadline) break;
    await page.waitForTimeout(POLL_INTERVAL_MS);
  }
  inVain.add(runOf(page));
  throw Object.assign(new Error(kindMissing(timeoutMs, use)), { locatorLog: buildLocatorLog(locators, -1, outcomes, startedAt) });
}

// A check found its element hidden: a copy of it that is shown now, or null (elementFacts.js sureCopy: the menu for
// phones stands before the one for wide windows, and reads the same). Of a step on data, only what names the thing is
// asked. Mirrors the extension's shownCopy (replay/stepExecutor.js).
export async function shownCopy(page, action, hidden, words = null) {
  if (typeof page.evaluate !== 'function' || typeof page.evaluateHandle !== 'function') return null;
  const all = [1, 2, 3, 4, 5, 6, 7].map(i => action[`locator_value_${i}`]).filter(Boolean), use = kindFor(action, all), locators = use ? use.named : all;
  if (!locators.length) return null;
  const startedAt = Date.now();
  try {
    const r = await page.evaluate(resolveChainInPage, { selectors: locators, pin: true, ...(words && !use ? { words } : {}) });
    if (!r.found || !sureCopy(r, hidden.locatorLog)) return null;
    const handle = await pinnedHandle(page);
    if (!handle) return null;
    const selector = r.relaxed ? words.relaxed[r.selectorIndex] : locators[r.selectorIndex], log = buildLocatorLog(locators, r.selectorIndex, r.outcomes, startedAt);
    log.used = selector; log.consensus = { votes: r.votes, dissent: r.dissent };
    return { locator: resolveLocator(page, selector).nth(r.nth), handle, selectorUsed: selector, locatorLog: log };
  } catch { return null; }   // the page is changing: looked for again at the next try
}

// options: timeoutMs (step timeout), healGraceMs (see HEAL_GRACE_MS), state: 'attached'
// to accept an element that is in the DOM but not visible (upload's hidden file input),
// words: what a check's element must read (wordsFit.js wordsOf).
// Resolves to { locator, handle?, selectorUsed, locatorLog }.
// A step that came from code, and whose selectors no run has taken yet, is found with the
// code's own locator (codeLocator.js; `field`: the kind of step, when it is about a field).
export async function findElement(page, action, options = {}) {
  if (usesCode(action)) return findByCode(page, action, { timeoutMs: options.timeoutMs ?? STEP_TIMEOUT_MS, state: options.state, field: options.field });
  const timeoutMs = waitOf(action, options.timeoutMs ?? STEP_TIMEOUT_MS);
  const attached = options.state === 'attached';
  const locators = [
    action.locator_value_1,
    action.locator_value_2,
    action.locator_value_3,
    action.locator_value_4,
    action.locator_value_5,
    action.locator_value_6,
    action.locator_value_7,
  ].filter(Boolean);

  if (locators.length === 0) {
    throw new Error('This step does not say what to look for on the page. Record the step again.');
  }

  const use = typeof page.evaluate === 'function' ? kindFor(action, locators) : null;
  const waited = inVain.delete(runOf(page));
  if (use) return findNamedOrKind(page, locators, use, kindTimeout(timeoutMs, use, waited), options);

  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;
  const graceEnd = startedAt + Math.min(options.healGraceMs ?? HEAL_GRACE_MS, timeoutMs);
  let graceWaited = false;
  let outcomes = []; // last outcome seen per selector
  const words = options.words || wordsToAct(action, locators);   // what the element must read (wordsFit.js)
  let closest = null;
  const notFound = () => Object.assign(new Error(words && (words.always || closest) ? wordsMissing(timeoutMs, words, closest) : `Not found on the page after ${Math.round(timeoutMs / 100) / 10} s (looked for in ${locators.length} ${locators.length === 1 ? 'way' : 'ways'})`), {
    locatorLog: buildLocatorLog(locators, -1, outcomes, startedAt),
  });
  // The log keeps its shape; a grace wait adds `healGrace` so a run shows that the step
  // waited for the primary locator and what it settled on.
  const withGrace = (log, accepted) => {
    if (graceWaited) log.healGrace = { waitedMs: Math.max(0, Date.now() - startedAt), accepted };
    return log;
  };

  // Consensus resolution: one round trip evaluates the whole chain in the page and
  // picks the element most selectors agree on (locatorConsensus.js). Falls back to the
  // first-match loop below when the page cannot evaluate (test doubles, detached page).
  if (typeof page.evaluate === 'function') {
    const canPin = typeof page.evaluateHandle === 'function';
    let failures = 0;
    let pinMisses = 0;
    let canEvaluate = true;
    for (;;) {
      let r = null;
      try {
        r = await page.evaluate(resolveChainInPage, { selectors: locators, attached, pin: canPin, ...(words ? { words } : {}) });
        failures = 0;
      } catch (err) {
        // A navigation under the step is not "cannot evaluate": try again on the new page.
        if (!NAVIGATION_ERROR.test(String(err?.message || err)) && ++failures >= MAX_EVALUATE_FAILURES) { canEvaluate = false; break; }
      }
      if (r) { outcomes = r.outcomes || outcomes; closest = r.closest || null; }
      if (r && r.found) {
        if (r.strong || Date.now() >= graceEnd) {
          const selector = r.relaxed ? words.relaxed[r.selectorIndex] : locators[r.selectorIndex];
          const locator = resolveLocator(page, selector).nth(r.nth);
          let handle = null;
          if (canPin) handle = await pinnedHandle(page);
          // No handle: the document changed between the vote and now. Vote again (bounded,
          // then go on with the locator alone, as before handles were taken).
          if (!canPin || handle || ++pinMisses >= PIN_ATTEMPTS) {
            const log = buildLocatorLog(locators, r.selectorIndex, r.outcomes, startedAt);
            log.used = selector;
            log.consensus = { votes: r.votes, dissent: r.dissent };
            withGrace(log, r.selectorIndex === 0 ? 'primary' : r.strong ? 'majority' : 'fallback');
            return { locator, ...(handle ? { handle } : {}), selectorUsed: selector, locatorLog: log };
          }
        } else {
          graceWaited = true;
        }
      }
      if (Date.now() >= deadline) break;
      await page.waitForTimeout(POLL_INTERVAL_MS);
    }
    if (canEvaluate) throw notFound();
  }

  for (;;) {
    let fallback = null;
    for (let i = 0; i < locators.length; i++) {
      const selector = locators[i];
      try {
        const all = resolveLocator(page, selector);
        // Match count tells "not on the page" from "on the page but hidden"; null when the
        // locator cannot count (test doubles), in which case visibility alone decides.
        const matches = typeof all.count === 'function' ? await all.count().catch(() => null) : null;
        if (matches === 0) { outcomes[i] = { outcome: 'not-found', matches: 0 }; continue; }
        const locator = all.first();
        if (attached ? (matches == null || matches > 0) : await locator.isVisible().catch(() => false)) {
          fallback = { locator, i };
          break;
        }
        outcomes[i] = matches == null ? { outcome: 'not-found' } : { outcome: 'hidden', matches };
      } catch {
        // Malformed selector — skip and try next
        outcomes[i] = { outcome: 'invalid' };
      }
    }
    if (fallback) {
      // Same grace rule as above: only the primary selector is taken at once.
      if (fallback.i === 0 || Date.now() >= graceEnd) {
        const log = withGrace(buildLocatorLog(locators, fallback.i, outcomes, startedAt), fallback.i === 0 ? 'primary' : 'fallback');
        return { locator: fallback.locator, selectorUsed: locators[fallback.i], locatorLog: log };
      }
      graceWaited = true;
    }
    if (Date.now() >= deadline) break;
    await page.waitForTimeout(POLL_INTERVAL_MS);
  }

  throw notFound();
}

const DETACHED = /not attached to the DOM|element is not attached|detached from|node is detached/i;
const MAX_REFINDS = 2;

// Locates the element and performs the step's FIRST interaction on that exact node (the
// handle when the page gave one, else the locator). If the node was detached between the
// lookup and the interaction (a re-render), the lookup is repeated rather than letting
// `.nth(k)` slide onto whatever now sits at that position. Only the first interaction is
// retried: once the step has acted, repeating it would act twice. A failure carries the
// locator log so the run still shows which locator was in use.
// Resolves to the findElement result plus `value` (what `act` returned).
export async function firstAction(page, action, act, options = {}) {
  for (let attempt = 0; ; attempt++) {
    const found = await findElement(page, action, options);
    try {
      const value = await act(found.handle || found.locator, found);
      return { ...found, value };
    } catch (err) {
      if (found.handle && attempt < MAX_REFINDS && DETACHED.test(String(err?.message || ''))) continue;
      if (err && typeof err === 'object' && err.locatorLog == null) err.locatorLog = found.locatorLog;
      throw err;
    }
  }
}

export function resolveLocator(page, selector) {
  // A ` >> ` chain (shadow DOM) is Playwright's own syntax: CSS parts pierce open shadow
  // roots, `text="…"` is its text engine, a part starting with // is XPath.
  if (String(selector).includes(' >> ')) return page.locator(selector);
  if (isXPath(selector)) {
    return page.locator(`xpath=${selector}`);
  }
  return page.locator(selector);
}

function isXPath(selector) {
  const s = selector.trim();
  return s.startsWith('/') || s.startsWith('(/') || s.startsWith('./');
}
