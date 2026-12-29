import { parseCompareSpec, valuesOf, judgeCompare, compareFailureMessage, compareDetails } from './compareCheck.js';
import { findElement, shownCopy, resolveLocator, buildLocatorLog } from './selfHealingLocator.js';
import { resolveChainInPage } from './locatorConsensus.js';
import { wordsOf, locatorsOf, onlyItsPlace } from './wordsFit.js';
import { findVisibleTextInPage } from './textMatch.js';
import { usesCode, fromCode, namesElement, anyShown, countByCode, itemsByCode, everyShown, waitOf, checkWaitOf } from './codeLocator.js';
import { addressMatcher } from './networkCapture.js';
import { evaluate } from './networkAssertEvaluator.js';
import { compareCount, countProblem, addressProblem, everyCall, unanswered, unreadWarning } from './networkRules.js';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { parseA11ySpec, axeOptions, summarizeAxe, judgeA11y, a11yFailureMessage, a11yWarningMessage, framesPassedBy } from './a11yCheck.js';
import { PROPERTY_NAME, readElementFacts, parseElementSpec, factOptionsOf, codeCountKey, evaluateElementRules, missedAsHidden, absentCheck, absentResult, elementFailureMessage, ELEMENT_HAS_TIMEOUT_MS, parseRememberSpec, rememberFrom, rememberFailureMessage } from './elementFacts.js';
import { emptiedBy, emptiedNote, parsePageSpec, judgePage, textInPage, textThere, aboutTag, tagNever, tagsInPage, askTags, tagClock, pageFailureMessage } from './valueCompare.js';
import './safePattern.js';   // patterns written into checks get a time limit in this process
import { readPageHealth, parseHealthSpec, healthReadOptions, needsErrors, needsLoad, evaluateHealthRules, healthFailureMessage, healthWarningMessage, HEALTH_LOAD_WAIT_MS } from './pageHealth.js';
import { readListItems, parseListSpec, listReadOptions, listPageLimit, sameItems, evaluateListRules, listFailureMessage, listSummary, LIST_TIMEOUT_MS, LIST_PAGE_WAIT_MS, LIST_MAX_ITEMS, listIsEach, eachLabel, LIST_SLOW_PAGE_MS, readPageTurn, judgePageTurn, pageFailure, pagesWarning } from './listCheck.js';
import { resolveSubject } from './networkAssertEvaluator.js';
import { remembersElementValue, rememberElementValue, othersOf } from './elementValues.js';
import { withOtherSiteNote } from './otherSite.js';
// A failure sentence starts with a capital, whatever the check's own name for the thing starts with.
const sentenceStart = (t) => { const s = String(t == null ? '' : t); return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; };

// A redirected call is matched by the URL the page asked for or the one it ended up at.
// One matcher for each step: what it has compared once is not compared again.
const matchers = new WeakMap();
const matcherOf = (spec) => { if (!matchers.has(spec)) matchers.set(spec, addressMatcher(spec.urlPattern, spec.glob)); return matchers.get(spec); };
// A request of the run is compared once for a step, however often the step looks.
const decided = new WeakMap();
const urlMatches = (meant, e) => {
  if (!decided.has(meant)) decided.set(meant, new WeakMap());
  const known = decided.get(meant).get(e);
  if (known && known.url === e.url && known.finalUrl === e.finalUrl) return known.yes;
  const yes = meant(e.url) || (e.finalUrl != null && meant(e.finalUrl));
  decided.get(meant).set(e, { url: e.url, finalUrl: e.finalUrl, yes });
  return yes;
};
// spec.expectedCalls = { op: equals|gte|lte, value }: how many calls the step must make.
export { compareCount };
// Warnings a passing check still carries: warn-only rules that missed, and other matching
// calls in the window that would not have passed (first-passing would otherwise hide them).
function collectWarnings(spec, results, checkable, passingIndex) {
  const warnings = [];
  for (const r of results || []) if (r.warned) warnings.push(`${r.field}${r.path ? ` ${r.path}` : r.name ? ` "${r.name}"` : ''}[${r.op}] missed (warn only): expected ${JSON.stringify(r.expected)}, got ${JSON.stringify(r.actual)}${r.message ? ` (${r.message})` : ''}`);
  // Another call that was answered with an error, which the first passing one would hide. One that only says
  // something else is another message to the same address (analytics, GraphQL): nothing is wrong with it.
  if (checkable && checkable.length > 1 && passingIndex != null) {
    const failing = checkable.filter((c, i) => i !== passingIndex && Number(c.status) >= 400 && !evaluate(spec, c).every(r => r.passed));
    if (failing.length) warnings.push(`${failing.length} of ${checkable.length} matching call(s) did not pass; the check passed on call #${passingIndex + 1}`);
  }
  return warnings;
}

const ASSERT_TIMEOUT_MS = 10000;
const NEG_ASSERT_TIMEOUT_MS = 3000;

export async function assertElementVisible(page, action) {
  if (action.code?.each === true && usesCode(action)) return everyShown(page, action, ASSERT_TIMEOUT_MS);
  const { locator, selectorUsed, locatorLog } = await findElement(page, action, { timeoutMs: ASSERT_TIMEOUT_MS, words: wordsOf(action, locatorsOf(action)) });
  // Default mode ("assert", or no input_type set — all pre-existing recorded sessions)
  // only checks visibility, same as always. "validate" is an explicit opt-in (set via the
  // dashboard) to also require the element's text to contain the recorded value — this is
  // NOT automatic even when a value is present, since many older recordings carry a value
  // that was never meant to be asserted against. (No text to compare at all is only "is it shown",
  // but not when the text was a variable that is empty in this run.)
  if (action.input_type === 'validate' && emptiedBy(action)) throw Object.assign(new Error(`It is shown, but its text could not be checked: ${emptiedNote(emptiedBy(action))}`), { locatorLog });
  if (action.input_type === 'validate' && action.value) {
    const rawText = (await locator.textContent()) ?? '';
    const actualText = rawText.trim();
    const normalize = s => s.replace(/\s+/g, ' ').trim().toLowerCase();
    if (!normalize(actualText).includes(normalize(action.value))) {
      throw new Error(`It is shown, but it reads “${actualText}”, which does not contain “${action.value}”`);
    }
    // Surfaced on the dashboard's run results even on a pass — "what it checked" shouldn't
    // only be visible when something fails.
    return { selectorUsed, locatorLog, visualComparison: { actualText } };
  }
  return { selectorUsed, locatorLog };
}

// A step that came from code looks for its element again when the one it found is gone (the
// click before it led to another page, or the page drew it anew), as the code's own check
// does on every try. → what was found, or null when it is gone for good. A recorded step
// keeps to the element it found.
async function stillFound(page, action, found, deadline) {
  if (!fromCode(action) || !found.handle || await found.handle.evaluate(el => el.isConnected).catch(() => false)) return found;
  // Within the check's own time, which has been counted already.
  const again = { ...action, code: { ...action.code, within: null } };
  return findElement(page, again, { timeoutMs: Math.max(0, deadline - Date.now()), state: 'attached' }).catch((err) => { if (err?.badLocator || err?.refused) throw err; return null; });
}

// "Element has…": the element the person chose (found like any other, but it may be
// hidden: being visible is a rule of its own) carries the classes, attributes, state or
// count the rules ask for. The rules are read again until they all hold or the check's
// time (default 5 s) runs out, since a class often changes a moment after a click.
const ELEMENT_POLL_MS = 200;
async function assertCounts(page, action, spec) {
  const deadline = Date.now() + checkWaitOf(action, Number.isFinite(Number(spec.timeoutMs)) ? Number(spec.timeoutMs) : ELEMENT_HAS_TIMEOUT_MS);
  let results = [];
  for (;;) {
    const facts = { counts: {} };
    for (const rule of spec.rules) facts.counts[codeCountKey(rule)] = await countByCode(page, rule.code, action);
    results = evaluateElementRules(spec.rules, facts);
    const visualComparison = { kind: 'element', target: spec.target || null, results };
    if (results.every(r => r.passed)) return { selectorUsed: null, visualComparison };
    if (Date.now() >= deadline) throw Object.assign(new Error(elementFailureMessage(spec.target, results)), { details: visualComparison });
    await page.waitForTimeout(ELEMENT_POLL_MS);
  }
}
// "Is not on the page at all" (elementFacts.js `absent`): no way of finding it finds anything, shown or
// hidden, for as long as "is not shown" asks it (waitStableAbsence). A way that matches something hidden
// is what this check is about, so any match of any of them counts.
async function assertAbsent(page, action, spec) {
  const startedAt = Date.now(), byCode = usesCode(action), rule = spec.rules[0];
  // Never less than the moment it has to be gone for: a shorter wait could only fail.
  const timeoutMs = Math.max(2 * ABSENCE_STABLE_MS, checkWaitOf(action, Number.isFinite(Number(spec.timeoutMs)) ? Number(spec.timeoutMs) : NEG_ASSERT_TIMEOUT_MS));
  const locators = byCode ? [action.code.shown || 'the code\'s own locator'] : [1, 2, 3, 4, 5, 6, 7].map(i => action[`locator_value_${i}`]).filter(Boolean);
  if (!locators.length) throw new Error('This step does not say what to look for on the page. Record the step again.');
  let outcomes = [], shown = false;
  const log = () => buildLocatorLog(locators, -1, outcomes, startedAt);
  const probe = async () => {
    if (byCode) {
      const r = await anyShown(page, action.code.locator, action).catch((err) => { if (err?.badLocator) err.fatal = true; throw err; });
      shown = r.shown;
      outcomes = [{ outcome: r.matches ? (r.shown ? 'mismatch' : 'hidden') : 'not-found', matches: r.matches }];
      return r.matches > 0;
    }
    const r = await page.evaluate(resolveChainInPage, { selectors: locators });
    // Ways that cannot be read prove nothing: that is not "not there".
    if (r.valid === 0) throw Object.assign(new Error('The test\'s ways to find this cannot be read, so it could not be checked that it is not there. Record the step again.'), { fatal: true, locatorLog: buildLocatorLog(locators, -1, locators.map(() => ({ outcome: 'invalid' })), startedAt) });
    shown = r.found === true;
    outcomes = r.outcomes.map(o => (['used', 'agree'].includes(o.outcome) ? { ...o, outcome: 'mismatch' } : o));
    return r.outcomes.some(o => o.matches > 0);
  };
  const gone = await waitStableAbsence(probe, { timeoutMs });
  const results = [absentResult(rule, { there: !gone, shown })];
  const visualComparison = { kind: 'element', target: spec.target || null, results };
  if (!gone) throw Object.assign(new Error(elementFailureMessage(spec.target, results)), { locatorLog: log(), details: visualComparison });
  return { selectorUsed: null, locatorLog: log(), visualComparison };
}
export async function assertElementHas(page, action) {
  const spec = parseElementSpec(action.value);
  if (absentCheck(spec.rules)) return assertAbsent(page, action, spec);
  // Only counted, and by what the code names: about no element of its own (a page made of
  // frames has not even a body to stand on).
  if (!action.code?.locator && spec.rules.every(r => r && r.kind === 'count' && r.code)) return assertCounts(page, action, spec);
  const words = wordsOf(action, locatorsOf(action));
  let found = await findElement(page, action, { timeoutMs: ASSERT_TIMEOUT_MS, state: 'attached', words });
  const options = factOptionsOf(spec.rules);
  // Code reads the text of what is hidden (Playwright's toHaveText does): a check that came from code keeps doing so.
  if (fromCode(action)) delete options.shownText;
  const timeoutMs = checkWaitOf(action, Number.isFinite(Number(spec.timeoutMs)) ? Number(spec.timeoutMs) : ELEMENT_HAS_TIMEOUT_MS);
  let deadline = Date.now() + timeoutMs;
  // How many there are of what code names: counted as the code counts them, shown or not,
  // in a frame or a shadow root as well.
  const byCode = spec.rules.filter(r => r && r.kind === 'count' && r.code);
  const others = await othersOf(page, action, spec.rules, ASSERT_TIMEOUT_MS);
  if (others.any) deadline = Date.now() + timeoutMs;
  let results = [], copied = false;
  for (;;) {
    try {
      const now = await stillFound(page, action, found, deadline);
      if (!now) throw new Error('gone');
      found = now;
      const facts = await (found.handle || found.locator).evaluate(readElementFacts, options);
      for (const rule of byCode) facts.counts[codeCountKey(rule)] = await countByCode(page, rule.code, action);
      results = evaluateElementRules(spec.rules, facts);
      if (others.any) results = await Promise.all(results.map(async (r, i) => (await others.judge(spec.rules[i], facts)) || r));
      if (results.every(r => r.passed)) {
        return { selectorUsed: found.selectorUsed, locatorLog: found.locatorLog, visualComparison: { kind: 'element', target: spec.target || null, results } };
      }
      // Its text is hidden: when the page shows a copy of it, that one is meant. Judged at once the first time.
      const copy = missedAsHidden(results) ? await shownCopy(page, action, found, words) : null;
      if (copy) { found = copy; if (!copied) { copied = true; continue; } }
    } catch (err) {
      if (err?.badLocator || err?.refused) throw err;
      // The element went away (a re-render): the rules cannot hold on a detached node.
      results = spec.rules.map(rule => ({ rule, words: '', passed: false, actual: 'it was no longer on the page' }));
    }
    if (Date.now() >= deadline) break;
    await page.waitForTimeout(ELEMENT_POLL_MS);
  }
  throw Object.assign(new Error(elementFailureMessage(spec.target, results)), { locatorLog: found.locatorLog, details: { kind: 'element', target: spec.target || null, results } });
}

// "Compare values…" (`assert-compare`, compareCheck.js): every value the person pointed at
// is read where it is (an element, the items of a list), and the relation between them is
// judged. Each value has its own selectors, found like any step's element; the values are
// read again until the relation holds or the time is up, as one of them may still be
// changing (a total a script fills in a moment after the items).
export async function assertCompare(page, action) {
  const spec = parseCompareSpec(action.value);
  const values = valuesOf(spec);
  const found = values.map(() => null);
  let selectorUsed = null, locatorLog = null, pass = 0;
  const readOne = async (v, i) => {
    if (v.kind === 'value') return {};
    try {
      if (!found[i]) {
        found[i] = await findElement(page, actionAt(action, v.locators), { timeoutMs: pass === 0 ? ASSERT_TIMEOUT_MS : 1500, state: 'attached' });
        if (selectorUsed == null) { selectorUsed = found[i].selectorUsed; locatorLog = found[i].locatorLog; }
      }
      const target = found[i].handle || found[i].locator;
      if (v.kind === 'list') {
        const read = await target.evaluate(readListItems, { items: v.items, part: v.part, wheres: [] });
        return read.invalid ? { missing: `the items could not be looked for (${v.items.selector} cannot be read)` } : { texts: read.items.map(item => item.text) };
      }
      const got = rememberFrom({ from: v.from }, await target.evaluate(readElementFacts, {}));
      return got.ok ? { text: got.value } : { missing: got.reason };
    } catch (err) {
      const gone = !!found[i];
      found[i] = null;     // drawn again, or never there: looked for once more on the next pass
      return { missing: gone ? 'it was no longer on the page' : 'it was not found on the page' };
    }
  };
  const deadline = Date.now() + checkWaitOf(action, spec.timeoutMs);
  let judged;
  for (;;) {
    const reads = [];
    for (let i = 0; i < values.length; i++) reads.push(await readOne(values[i], i));
    pass++;
    judged = judgeCompare(spec, reads);
    if (judged.passed) return { selectorUsed, locatorLog, visualComparison: compareDetails(spec, judged) };
    if (Date.now() >= deadline) break;
    await page.waitForTimeout(ELEMENT_POLL_MS);
  }
  throw Object.assign(new Error(compareFailureMessage(spec, judged)), { locatorLog, details: compareDetails(spec, judged) });
}

// "Page is healthy…" (`assert-page-health`): what is wrong with the page while every step
// on it still passes (pageHealth.js). The errors are the ones the run has heard from this
// page since it loaded (pageErrors.js, handed in as `context.pageErrors`); broken images,
// links and the two times are read in the page. A check asks once: these are things that
// are there or not, not things to wait for; only a moment is given for an error a script
// logs right after the step before, and a rule about the load time waits for the page to
// finish loading.
const HEALTH_GRACE_MS = 500;
const HEALTH_READ_MS = 60_000;     // 40 links, six at a time, six seconds each at worst
export async function assertPageHealth(page, action, context) {
  const spec = parseHealthSpec(action.value);
  const options = healthReadOptions(spec);
  // The step runs in the page it was added on (the tab of the run).
  const tab = typeof page.mainFrame === 'function' ? page : (page.page?.() || page);
  if (needsLoad(spec)) await tab.waitForLoadState?.('load', { timeout: HEALTH_LOAD_WAIT_MS }).catch(() => {});
  if (needsErrors(spec)) await tab.waitForTimeout(context?.graceMs ?? HEALTH_GRACE_MS);
  let read = {};
  if (options.images || options.links || options.times) {
    read = await Promise.race([
      tab.evaluate(readPageHealth, options),
      new Promise((_, reject) => setTimeout(() => reject(new Error('The page did not answer within a minute, so its images, links and times could not be read')), HEALTH_READ_MS)),
    ]);
  }
  const errors = needsErrors(spec) ? (context?.pageErrors?.errorsFor(tab) ?? null) : [];
  if (errors === null) throw new Error('This engine does not listen to the page\'s errors, so the check could not be made');
  const results = evaluateHealthRules(spec, { ...read, errors });
  const details = { kind: 'pageHealth', results, linksChecked: read.linksChecked ?? null, linksLeftOut: read.linksLeftOut ?? null, times: read.times ?? null };
  if (!results.every(r => r.passed)) throw Object.assign(new Error(healthFailureMessage(results)), { details });
  const warning = healthWarningMessage(results);
  return { selectorUsed: null, visualComparison: details, ...(warning ? { warned: true, warning } : {}) };
}

// "List or table…" (`assert-list`): the step's locators find the container, the items are
// read in the page (listCheck.js readListItems), and the rules are judged over all of them.
//
// Without pages: read again until every rule holds or the check's time runs out, since a
// list is often filled, or sorted again, a moment after the click that asked for it.
//
// With `pages` ("also the next pages"): the first page is waited for, then the button that
// shows more is pressed while it is there and can be pressed, each page's items are added,
// and the rules are judged once over everything. A page that shows the same items again
// after the press is the end (a button that stays enabled on the last page), and no step
// walks more pages than its own number or the engine's limit. The check leaves the list
// on the last page it read.
// One of several values a step names, each with its own selectors: the step's action with
// that value's selectors in place of its own, so it is found like any step's element.
const actionAt = (action, locators) => { const a = { ...action }; for (let i = 1; i <= 7; i++) a[`locator_value_${i}`] = (locators || [])[i - 1] || null; return a; };

// A list check whose values a person clicked ONE BY ONE (`each`): every value is found by
// its own selectors and read as "Remember a value" reads one; together they are the list
// the rules are about, in the order they were clicked. A value that is not there, or that
// shows nothing, fails the step by name.
async function assertEachValue(page, action, spec) {
  const found = spec.each.map(() => null);
  let selectorUsed = null, locatorLog = null, pass = 0;
  const readAll = async () => {
    const items = [];
    let missing = null;
    for (let i = 0; i < spec.each.length; i++) {
      const v = spec.each[i];
      let text = '';
      try {
        if (!found[i]) {
          found[i] = await findElement(page, actionAt(action, v.locators), { timeoutMs: pass === 0 ? ASSERT_TIMEOUT_MS : 1500, state: 'attached' });
          if (selectorUsed == null) { selectorUsed = found[i].selectorUsed; locatorLog = found[i].locatorLog; }
        }
        const got = rememberFrom({ from: v.from }, await (found[i].handle || found[i].locator).evaluate(readElementFacts, {}));
        if (got.ok) text = got.value; else missing = missing || `${eachLabel(spec, i)} could not be read: ${got.reason}`;
      } catch (err) {
        missing = missing || `${eachLabel(spec, i)} ${found[i] ? 'was no longer on the page' : 'was not found on the page'}`;
        found[i] = null;
      }
      items.push({ text, where: [] });
    }
    pass++;
    return { items, missing };
  };
  const timeoutMs = checkWaitOf(action, Number.isFinite(Number(spec.timeoutMs)) ? Number(spec.timeoutMs) : LIST_TIMEOUT_MS);
  const deadline = Date.now() + timeoutMs;
  let read, results = [];
  for (;;) {
    read = await readAll();
    results = read.missing ? [] : evaluateListRules(spec, read.items);
    if (!read.missing && results.every(r => r.passed)) return { selectorUsed, locatorLog, visualComparison: { kind: 'list', target: spec.target || null, results, each: true, ...listSummary(read.items, 1) } };
    if (Date.now() >= deadline) break;
    await page.waitForTimeout(ELEMENT_POLL_MS);
  }
  const message = read.missing ? `${sentenceStart(spec.target || 'The values')}: ${read.missing}` : listFailureMessage(spec.target, results, spec);
  throw Object.assign(new Error(message), { locatorLog, details: { kind: 'list', target: spec.target || null, results, each: true, ...listSummary(read.items, 1) } });
}

export async function assertList(page, action) {
  const spec = parseListSpec(action.value);
  if (listIsEach(spec)) return assertEachValue(page, action, spec);
  const options = listReadOptions(spec);
  const timeoutMs = checkWaitOf(action, Number.isFinite(Number(spec.timeoutMs)) ? Number(spec.timeoutMs) : LIST_TIMEOUT_MS);
  const maxPages = listPageLimit(spec);
  const found = await findElement(page, action, { timeoutMs: ASSERT_TIMEOUT_MS, state: 'attached' });
  const { selectorUsed, locatorLog } = found;
  let container = found.handle || found.locator;
  const read = async () => {
    // Items code names: all that its locator finds, read together.
    if (spec.items.code) {
      const items = await itemsByCode(page, spec.items.code, action);
      if (!items) return { items: [], total: 0 };
      try { return await items.evaluate(readListItems, options); } finally { items.dispose?.().catch(() => {}); }
    }
    try { return await container.evaluate(readListItems, options); }
    catch (err) {
      // The list was drawn again (a new page of it, a sort): find the container once more.
      const again = await findElement(page, action, { timeoutMs: 3000, state: 'attached' });
      container = again.handle || again.locator;
      return container.evaluate(readListItems, options);
    }
  };
  const details = (results, items, pages) => ({ kind: 'list', target: spec.target || null, results, ...listSummary(items, pages) });
  const fail = (results, items, pages) => Object.assign(new Error(listFailureMessage(spec.target, results, spec) + onlyItsPlace(locatorLog, items.length)), { locatorLog, details: details(results, items, pages) });

  const deadline = Date.now() + timeoutMs;
  let first = { items: [], total: 0 };
  let results = [];
  for (;;) {
    first = await read().catch((err) => { if (err?.badLocator) throw err; return { items: [], total: 0 }; });
    if (first.invalid) throw Object.assign(new Error(`${sentenceStart(spec.target || 'The list')}: the items could not be looked for (${spec.items.selector} cannot be read)`), { locatorLog });
    results = evaluateListRules(spec, first.items);
    // One page: every rule must hold. Several: only that the first page has arrived.
    if (maxPages === 1 ? results.every(r => r.passed) : first.items.length > 0) break;
    if (Date.now() >= deadline) break;
    await page.waitForTimeout(ELEMENT_POLL_MS);
  }
  if (maxPages === 1) {
    if (results.every(r => r.passed)) return { selectorUsed, locatorLog, visualComparison: details(results, first.items, 1) };
    throw fail(results, first.items, 1);
  }

  const all = [...first.items];
  let pages = 1, last = first.items;
  const next = { ...action, locator_value_1: null, locator_value_2: null, locator_value_3: null, locator_value_4: null, locator_value_5: null, locator_value_6: null, locator_value_7: null };
  spec.pages.next.filter(Boolean).slice(0, 7).forEach((sel, i) => { next[`locator_value_${i + 1}`] = sel; });
  let warning = null;   // the list was not seen to its end, and why
  while (pages < maxPages && all.length < LIST_MAX_ITEMS) {
    // The button for more: not there, hidden or disabled means this was the last page.
    let button;
    try { button = await findElement(page, next, { timeoutMs: 1500 }); } catch { break; }
    const target = button.handle || button.locator;
    const canPress = await target.evaluate((el) => {
      const off = el.disabled === true || el.getAttribute('aria-disabled') === 'true' || el.classList.contains('disabled') || (el.closest && !!el.closest('[aria-disabled="true"], .disabled'));
      return !off;
    }).catch(() => false);
    if (!canPress) break;
    const pressedAt = Date.now();
    const busyBefore = (await page.evaluate(readPageTurn, pressedAt).catch(() => null))?.busy ?? 0;
    const onItsWay = watchPageTurn(page);
    const pressed = await target.click({ timeout: 5000 }).then(() => true, () => false);
    onItsWay.pressed();
    if (!pressed && !onItsWay()) { onItsWay.stop(); warning = pagesWarning(pages, 'the button for it could not be pressed'); break; }
    // The next page: other items than the ones just read, whether the list was redrawn in
    // place or the page loaded anew.
    const until = Date.now() + LIST_PAGE_WAIT_MS;
    let now = null, items = 0, turn = null, waiting = false;
    for (;;) {
      await page.waitForTimeout(ELEMENT_POLL_MS);
      now = await read().catch(() => null);
      if (now && now.items.length > 0 && !sameItems(now.items, last)) break;
      items = now ? now.items.length : 0;
      now = null;
      if (Date.now() < until) continue;
      // Nothing new. One that is still on its way gets longer; one that answered with an error does not.
      turn = await page.evaluate(readPageTurn, pressedAt).catch(() => null);
      waiting = onItsWay() || !turn || turn.busy > busyBefore;
      if (!waiting || Date.now() >= pressedAt + LIST_SLOW_PAGE_MS || judgePageTurn({ turn, waiting, items })?.failed) break;
    }
    onItsWay.stop();
    if (!now) {
      // The same items again: there was no further page. Unless it did not load (listCheck.js judgePageTurn).
      const why = judgePageTurn({ turn, waiting, items });
      if (why?.failed) throw Object.assign(new Error(pageFailure(spec.target, pages + 1, why.failed)), { locatorLog, details: details(evaluateListRules(spec, all), all, pages) });
      if (why) warning = pagesWarning(pages, why.unsure);
      break;
    }
    all.push(...now.items);
    last = now.items;
    pages++;
  }
  results = evaluateListRules(spec, all.slice(0, LIST_MAX_ITEMS));
  if (results.every(r => r.passed)) return { selectorUsed, locatorLog, ...(warning ? { warned: true, warning } : {}), visualComparison: details(results, all, pages) };
  const failure = fail(results, all, pages);
  if (warning) failure.message += `. ${warning}`;
  throw failure;
}
// Is the page the button for more leads to still on its way? The page itself, or the first requests
// it made after the press, that nothing answered yet.
function watchPageTurn(page) {
  const open = new Set();
  let until = Infinity;   // counted from the press itself: on a busy computer the click alone takes a second
  const asked = (r) => {
    const own = r.isNavigationRequest() ? r.frame() === page.mainFrame() : /^(xhr|fetch)$/.test(r.resourceType()) && Date.now() < until;
    if (own) open.add(r);
  };
  const answered = (r) => open.delete(r), response = (r) => open.delete(r.request());
  page.on('request', asked); page.on('requestfailed', answered); page.on('requestfinished', answered); page.on('response', response);
  const waiting = () => open.size > 0;
  waiting.pressed = () => { until = Date.now() + 1000; };
  waiting.stop = () => { page.off('request', asked); page.off('requestfailed', answered); page.off('requestfinished', answered); page.off('response', response); };
  return waiting;
}

// "Remember a value" (`remember`): what the element shows, holds or carries is kept under a
// name, and later steps use it as {{NAME}} (testExecutor adds `remembered` to the run's
// variables). Read again until there is something to remember or the step's time runs out:
// an order number often arrives a moment after the page.
export async function handleRemember(page, action, ctx = {}) {
  const spec = parseRememberSpec(action.value);
  if (remembersElementValue(spec)) return rememberElementValue(page, action, spec, ctx);
  // How many there are now of what the code names.
  if (spec.from === 'count') {
    const n = action.code?.locator ? await countByCode(page, action.code.locator, action) : null;
    if (n == null) throw new Error(rememberFailureMessage(spec, 'they could not be counted'));
    return { selectorUsed: action.code.shown || null, remembered: { [spec.name]: String(n) }, visualComparison: { kind: 'remember', name: spec.name, value: String(n), target: spec.target || null } };
  }
  let found = await findElement(page, action, { timeoutMs: ASSERT_TIMEOUT_MS, state: 'attached' });
  const timeoutMs = waitOf(action, Number.isFinite(Number(spec.timeoutMs)) ? Number(spec.timeoutMs) : ELEMENT_HAS_TIMEOUT_MS);
  const deadline = Date.now() + timeoutMs;
  let got = { ok: false, reason: 'it was no longer on the page' };
  for (;;) {
    try {
      const now = await stillFound(page, action, found, deadline);
      if (!now) throw new Error('gone');
      found = now;
      got = rememberFrom(spec, await (found.handle || found.locator).evaluate(readElementFacts, { ...(spec.from === 'style' ? { styleNames: [spec.style] } : {}), ...(spec.from === 'property' && PROPERTY_NAME.test(String(spec.property)) ? { propertyNames: [spec.property] } : {}) }));
    } catch (err) {
      if (err?.badLocator || err?.refused) throw err;
      got = { ok: false, reason: 'it was no longer on the page' };
    }
    if (got.ok) {
      return { selectorUsed: found.selectorUsed, locatorLog: found.locatorLog, remembered: { [spec.name]: got.value }, visualComparison: { kind: 'remember', name: spec.name, value: got.value, target: spec.target || null } };
    }
    if (Date.now() >= deadline) break;
    await page.waitForTimeout(ELEMENT_POLL_MS);
  }
  throw Object.assign(new Error(rememberFailureMessage(spec, got.reason)), { locatorLog: found.locatorLog, details: { kind: 'remember', name: spec.name, target: spec.target || null, reason: got.reason } });
}

// "Page address or title" (`assert-page`): polled like the address check it widens, since
// both can still be changing when the check starts (a redirect, a title set by a script).
export async function assertPage(page, action, { timeoutMs = ASSERT_TIMEOUT_MS, networkLog } = {}) {
  const spec = parsePageSpec(action.value);
  // A tag in the page's code: every such tag is read, and one that must not be there is gone for a moment.
  if (aboutTag(spec)) {
    const never = tagNever(spec), clock = tagClock(), secrets = networkLog?.secrets || [];
    let judged = { passed: false, actual: '', note: '' };
    const look = async () => { if (!judged.over) judged = judgePage(spec, { tags: await page.evaluate(tagsInPage, askTags(spec)), clock, secrets }); return judged.passed; };
    let ok = false;
    if (never) ok = await waitStableAbsence(async () => !await look(), { timeoutMs: checkWaitOf(action, NEG_ASSERT_TIMEOUT_MS) });
    else for (const until = Date.now() + checkWaitOf(action, timeoutMs); !(ok = await look().catch(() => false)) && !judged.over && Date.now() < until;) await new Promise(r => setTimeout(r, TEXT_POLL_MS));
    const details = { kind: 'page', what: spec.what, op: spec.op, expected: spec.value ?? null, actual: judged.actual };
    if (!ok) throw Object.assign(new Error(pageFailureMessage(spec, judged.passed ? { note: 'the page kept changing' } : judged)), { details });
    return { selectorUsed: null, visualComparison: details };
  }
  // A text that is not on the page at all: looked for in what is hidden too, and gone for a moment.
  // `present` is waited for like any text.
  if (textThere(spec)) {
    const look = () => page.evaluate(textInPage, { text: spec.value });
    let there = false;
    if (spec.op === 'absent') there = !await waitStableAbsence(look, { timeoutMs: checkWaitOf(action, NEG_ASSERT_TIMEOUT_MS) });
    else for (const until = Date.now() + checkWaitOf(action, timeoutMs); !(there = await look().catch(() => false)) && Date.now() < until;) await new Promise(r => setTimeout(r, TEXT_POLL_MS));
    const shown = there && await page.evaluate(findVisibleTextInPage, spec.value).catch(() => false);
    const judged = judgePage(spec, { there, shown });
    const details = { kind: 'page', what: spec.what, op: spec.op, expected: spec.value, actual: judged.actual };
    if (!judged.passed) throw Object.assign(new Error(pageFailureMessage(spec, judged)), { details });
    return { selectorUsed: null, visualComparison: details };
  }
  const deadline = Date.now() + checkWaitOf(action, timeoutMs);
  for (;;) {
    const now = { url: page.url(), title: spec.what === 'title' ? await page.title().catch(() => '') : '' };
    // What the page shows: the text of its body as a person reads it (hidden parts left out).
    if (spec.what === 'text') now.text = await page.evaluate(() => (document.body ? document.body.innerText : '')).catch(() => '');
    const judged = judgePage(spec, now);
    if (judged.passed) return { selectorUsed: null, visualComparison: { kind: 'page', what: spec.what, op: spec.op, expected: spec.value, actual: judged.actual } };
    if (Date.now() >= deadline) throw Object.assign(new Error(pageFailureMessage(spec, judged)), { details: { kind: 'page', what: spec.what, op: spec.op, expected: spec.value, actual: judged.actual } });
    await new Promise(r => setTimeout(r, URL_POLL_MS));
  }
}

// "Page is accessible": axe-core (MPL-2.0, the npm package as published) scans the page, or
// the part the person chose, against the chosen standard; a11yCheck.js judges the result.
// The script is handed to the page with page.evaluate, which the page's CSP does not stop.
// Always our packaged copy, injected every time: a `window.axe` the page defines itself
// (an old version, or one that fakes results) is never trusted.
let axeSource = null;
function loadAxe() {
  if (!axeSource) axeSource = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  return axeSource;
}
// A scan that also looks inside the frames (`frames`, a11yCheck.js): axe goes into a frame only
// where it is loaded, so it is put into every frame under the page (or under the frame the step runs
// in), and each is told to answer a frame of another site too, as Playwright's AxeBuilder tells it:
// what a scan returns is read as text of a page that may be hostile either way (summarizeAxe).
// Resolves to how many frames it could not be put into (one that left the page meanwhile is none).
const ALL_ORIGINS = ";axe.configure({ allowedOrigins: ['<unsafe_all_origins>'] });";
const FRAME_LOAD_MS = 5000;
function framesUnder(scope) {
  const top = typeof scope.mainFrame === 'function' ? scope.mainFrame() : scope;
  const out = [];
  const walk = (f) => { for (const c of f.childFrames()) { out.push(c); walk(c); } };
  walk(top);
  return out;
}
async function loadAxeInFrames(scope) {
  const src = `${loadAxe()}${ALL_ORIGINS}`;
  await scope.evaluate(src);
  const loaded = await Promise.all(framesUnder(scope).map(async (f) => {
    let timer;
    try {
      await Promise.race([f.evaluate(src), new Promise((_, no) => { timer = setTimeout(() => no(new Error('the frame did not take it in time')), FRAME_LOAD_MS); })]);
      return true;
    } catch { return f.isDetached(); } finally { clearTimeout(timer); }
  }));
  return loaded.filter(ok => !ok).length;
}
// A scan that leaves out what the code leaves out (`ignore`, axe's `exclude`; steps from code only).
// Run in the page: each selector is read by the browser first, so a mistake is named instead of
// thrown by axe; and when what is scanned lies inside a part left out, nothing would be scanned and
// nothing found, which is said, never passed. The same when the parts take everything in it from the
// inside ("body *", "body > *", or every block of the page between them): a scan that had nothing of
// the page left once passed. Called as locator.evaluate(SCAN_LEAVING_OUT, arg) (root, arg) and as
// page.evaluate(SCAN_LEAVING_OUT, arg) (arg alone: the page). The recorder's replay asks the same
// (its stepExecutor.js, 'assert-accessible').
const SCAN_LEAVING_OUT = (a, b) => {
  const root = b === undefined ? null : a, { opts, ignore } = b === undefined ? a : b;
  for (const sel of ignore) { try { document.querySelectorAll(sel); } catch { return { unreadable: sel }; } }
  const scanned = root ? [root] : [document.documentElement, document.body].filter(Boolean);
  const covers = ignore.find(sel => scanned.some(el => el.closest(sel)));
  if (covers) return { covers };
  // Is anything of `el` left with these parts out? Something it shows itself (text of its own, or
  // being a thing without anything in it: an image, a field, an empty box), a shadow tree, or
  // something left further in. What a page never shows (scripts, styles) is not counted.
  const UNSHOWN = /^(?:SCRIPT|STYLE|NOSCRIPT|TEMPLATE|LINK|META|BASE|TITLE|HEAD)$/;
  const left = (el, parts) => {
    if (parts.some(sel => el.matches(sel))) return false;
    if (el.shadowRoot) return true;
    let inside = 0;
    for (const n of el.childNodes) {
      if (n.nodeType === 3 && n.nodeValue.trim()) return true;
      if (n.nodeType === 1 && !UNSHOWN.test(n.tagName)) { inside++; if (left(n, parts)) return true; }
    }
    return inside === 0;
  };
  const top = root || document.body;
  if (top && !left(top, ignore)) return { covers: ignore.find(sel => !left(top, [sel])) || null, nothingLeft: true };
  return window.axe.run({ include: [root || document], exclude: ignore }, opts).then(raw => ({ raw }));
};
const said = (sel) => (sel.length > 120 ? `${sel.slice(0, 119)}…` : sel);

export async function assertAccessible(page, action) {
  const spec = parseA11ySpec(action.value);
  const options = axeOptions(spec);
  let framesNotScanned = 0;
  if (spec.frames) framesNotScanned = await loadAxeInFrames(page); else await page.evaluate(loadAxe());
  let raw, selectorUsed = null, locatorLog = null, found = null;
  if (namesElement(action)) {
    found = await findElement(page, action, { timeoutMs: ASSERT_TIMEOUT_MS });
    selectorUsed = found.selectorUsed; locatorLog = found.locatorLog;
  }
  if (spec.ignore) {
    const arg = { opts: options, ignore: spec.ignore };
    const out = found ? await (found.handle || found.locator).evaluate(SCAN_LEAVING_OUT, arg) : await page.evaluate(SCAN_LEAVING_OUT, arg);
    if (out.unreadable != null) throw Object.assign(new Error(`“${said(out.unreadable)}” in the parts left out of the scan cannot be read by the browser (it has to be a CSS selector)`), { locatorLog });
    if (out.covers != null) throw Object.assign(new Error(`Nothing is left to scan: “${said(out.covers)}” leaves out ${found ? 'the part it scans' : 'the whole page'}`), { locatorLog });
    if (out.nothingLeft) throw Object.assign(new Error(`Nothing is left to scan: between them, the parts left out take all of ${found ? 'the part it scans' : 'the page'}`), { locatorLog });
    raw = out.raw;
  } else if (found) {
    raw = await (found.handle || found.locator).evaluate((el, opts) => window.axe.run(el, opts), options);
  } else {
    raw = await page.evaluate((opts) => window.axe.run(document, opts), options);
  }
  // A scan of the top page says how many frames it passed by: its "no problem" is not the frames'.
  if (!spec.frames) {
    framesNotScanned = await (found
      ? (found.handle || found.locator).evaluate(framesPassedBy, spec.ignore || [])
      : page.evaluate(`(${framesPassedBy})(null, ${JSON.stringify(spec.ignore || [])})`)).catch(() => 0);
  }
  const judged = judgeA11y(summarizeAxe(raw), spec);
  const details = { kind: 'accessibility', ...judged, ...(framesNotScanned > 0 ? { framesNotScanned } : {}) };
  if (!judged.passed) throw Object.assign(new Error(a11yFailureMessage(judged)), { locatorLog, details });
  const warning = a11yWarningMessage(judged);
  return { selectorUsed, locatorLog, visualComparison: details, ...(warning ? { warned: true, warning } : {}) };
}

// "Not visible" has one meaning in both replay engines (the extension's stepExecutor has
// the same constants): the thing must be absent CONTINUOUSLY for ABSENCE_STABLE_MS, and
// that window must complete within NEG_ASSERT_TIMEOUT_MS. A spinner that is fading out
// passes once it has been gone for half a second; a banner that stays fails; something
// that flickers away for one poll does not pass. `probe` resolves true while the thing is
// visible; a probe that throws (the page is navigating) restarts the window, except for an
// error marked `fatal`, which is the assertion's own failure.
export const ABSENCE_STABLE_MS = 500;
const ABSENCE_POLL_MS = 100;
export async function waitStableAbsence(probe, { stableMs = ABSENCE_STABLE_MS, timeoutMs = NEG_ASSERT_TIMEOUT_MS, pollMs = ABSENCE_POLL_MS } = {}) {
  const deadline = Date.now() + timeoutMs;
  let absentSince = null;
  for (;;) {
    let present;
    try { present = await probe(); }
    catch (err) { if (err?.fatal) throw err; present = null; }
    const now = Date.now();
    if (present === false) {
      if (absentSince == null) absentSince = now;
      if (now - absentSince >= stableMs) return true;
    } else {
      absentSince = null;
    }
    // The window can no longer complete in time.
    if ((absentSince ?? now) + stableMs > deadline) return false;
    await new Promise(r => setTimeout(r, pollMs));
  }
}

export async function assertElementNotVisible(page, action) {
  // As the code looks for it: what is not there cannot have been read by a run before.
  if (usesCode(action)) {
    const startedAt = Date.now();
    let matches = 0;
    const gone = await waitStableAbsence(async () => {
      const r = await anyShown(page, action.code.locator, action).catch((err) => { if (err?.badLocator) err.fatal = true; throw err; });
      matches = r.matches;
      return r.shown;
    }, { timeoutMs: checkWaitOf(action, NEG_ASSERT_TIMEOUT_MS) });
    const name = action.code.shown || 'the code\'s own locator';
    const locatorLog = { used: null, index: null, total: 1, healed: false, byCode: true, attempts: [{ index: 1, selector: name, outcome: gone ? (matches ? 'hidden' : 'not-found') : 'mismatch', matches }], durationMs: Math.max(0, Date.now() - startedAt) };
    if (!gone) throw Object.assign(new Error('It is shown on the page, but it should not be'), { locatorLog });
    return { selectorUsed: null, locatorLog };
  }
  const locators = [1, 2, 3, 4, 5, 6, 7].map(i => action[`locator_value_${i}`]).filter(Boolean);
  if (locators.length === 0) throw new Error('This step does not say what to look for on the page. Record the step again.');
  const startedAt = Date.now();
  let outcomes = [];
  const allInvalid = () => Object.assign(new Error(`The test's ways to find this cannot be read, so it could not be checked that it is gone. Record the step again.`), {
    fatal: true, locatorLog: buildLocatorLog(locators, -1, locators.map(() => ({ outcome: 'invalid' })), startedAt),
  });
  // Visible through ANY selector of the chain counts, not only through the consensus
  // winner: the assertion is that none of them shows anything.
  const probe = typeof page.evaluate === 'function'
    ? async () => {
        const r = await page.evaluate(resolveChainInPage, { selectors: locators });
        outcomes = r.outcomes || outcomes;
        // A chain that cannot be evaluated proves nothing; it must not read as "absent".
        if (r.valid === 0) throw allInvalid();
        return r.found === true;
      }
    : async () => {
        let valid = 0, visible = false;
        for (let i = 0; i < locators.length; i++) {
          try {
            const loc = resolveLocator(page, locators[i]).first();
            const shown = await loc.isVisible();
            valid++;
            outcomes[i] = { outcome: shown ? 'used' : 'not-found' };
            if (shown) visible = true;
          } catch { outcomes[i] = { outcome: 'invalid' }; }
        }
        if (valid === 0) throw allInvalid();
        return visible;
      };
  const gone = await waitStableAbsence(probe, { timeoutMs: checkWaitOf(action, NEG_ASSERT_TIMEOUT_MS) });
  // No locator is "used" by this assertion; a selector that still matched something
  // visible is logged as `mismatch` (it disagrees with the expectation).
  const VISIBLE = new Set(['used', 'agree', 'mismatch']);
  const locatorLog = buildLocatorLog(locators, -1, outcomes.map(o => (o && VISIBLE.has(o.outcome) ? { ...o, outcome: 'mismatch' } : o)), startedAt);
  if (!gone) throw Object.assign(new Error('It is shown on the page, but it should not be'), { locatorLog });
  return { selectorUsed: null, locatorLog };
}

// Text assertions are evaluated in the page with the same matcher the extension uses
// (textMatch.js): visible matches only, case-insensitive, whitespace collapsed. A step that
// came from code may compare with its capitals.
const TEXT_POLL_MS = 200;
const asLookedFor = (action) => (action.code?.matchCase === true ? { text: action.value, matchCase: true } : action.value);
export async function assertTextVisible(page, action) {
  const text = action.value;
  if (!text) throw new Error('This check has no text to look for');
  const timeoutMs = checkWaitOf(action, ASSERT_TIMEOUT_MS);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    // A navigation under the poll just means "not yet".
    const found = await page.evaluate(findVisibleTextInPage, asLookedFor(action)).catch(() => false);
    if (found) return { selectorUsed: `text=${text.slice(0, 60)}` };
    if (Date.now() >= deadline) throw new Error(`The text “${text}” was not on the page (waited ${Math.round(timeoutMs / 100) / 10} s)`);
    await new Promise(r => setTimeout(r, TEXT_POLL_MS));
  }
}

export async function assertTextNotVisible(page, action) {
  const text = action.value;
  if (!text) throw new Error('This check has no text to look for');
  const gone = await waitStableAbsence(async () => (await page.evaluate(findVisibleTextInPage, asLookedFor(action))) === true, { timeoutMs: checkWaitOf(action, NEG_ASSERT_TIMEOUT_MS) });
  if (!gone) throw new Error(`The text “${text}” is still on the page`);
  return { selectorUsed: null };
}

// The URL can still be changing when the assertion starts (a redirect, a client-side
// route change after a click), so it is polled for the assert timeout like every other
// positive assertion.
const URL_POLL_MS = 200;
export async function assertUrlContains(page, action, { timeoutMs = ASSERT_TIMEOUT_MS } = {}) {
  const expected = action.value;
  if (!expected) throw new Error('This check does not say what the page address should contain');
  const deadline = Date.now() + checkWaitOf(action, timeoutMs);
  for (;;) {
    const current = page.url();
    if (current.includes(expected)) return { selectorUsed: null };
    if (Date.now() >= deadline) throw new Error(`The page address does not contain “${expected}”: it is ${current}`);
    await new Promise(r => setTimeout(r, URL_POLL_MS));
  }
}

// A response can arrive after the previous step's short settle wait, so the check is
// re-evaluated until it passes or `spec.timeoutMs` (default 10 s) elapses. The last
// failure is reported when it never passes.
export const NETWORK_ASSERT_TIMEOUT_MS = 10_000;
const BODY_PREVIEW = 4000;
// What the dashboard shows for a network check: the request that was (or was not) matched.
function describeCandidate(c, checkResults) {
  return {
    method: c.method, url: c.url, ...(c.finalUrl ? { finalUrl: c.finalUrl } : {}), status: c.status ?? null, duration: c.duration ?? null,
    requestBody: typeof c.requestBody === 'string' ? c.requestBody.slice(0, BODY_PREVIEW) : null,
    responseBody: typeof c.responseBody === 'string' ? c.responseBody.slice(0, BODY_PREVIEW) : null,
    ...(c.responseBodyTruncated ? { responseBodyTruncated: true } : {}),
    requestHeaders: c.requestHeaders ?? null, responseHeaders: c.responseHeaders ?? null,
    checkResults: checkResults ?? null,
  };
}
export async function assertNetworkRequest(page, action, context) {
  const spec = parseSpec(action.value);
  const timeoutMs = checkWaitOf(action, Number.isFinite(spec.timeoutMs) ? spec.timeoutMs : NETWORK_ASSERT_TIMEOUT_MS);
  const pollMs = context?.pollMs ?? 250;
  const started = Date.now();
  for (;;) {
    try {
      return await evaluateNetworkRequestOnce(spec, action, context);
    } catch (err) {
      // `final`: more calls than allowed can only get worse; do not wait out the timeout.
      // A message to another site in the background that was not seen: the failure says it may not be sent here (otherSite.js).
      if (err.final || Date.now() - started >= timeoutMs) throw withOtherSiteNote(err, spec);
      await new Promise(r => setTimeout(r, pollMs));
    }
  }
}

async function evaluateNetworkRequestOnce(spec, action, context) {
  if (addressProblem(spec)) throw Object.assign(new Error(addressProblem(spec)), { final: true, details: { kind: 'network', urlPattern: '', candidates: [] } });
  const networkLog = context?.networkLog || [];
  const stepTimeline = context?.stepTimeline || [];

  // Wait for any in-flight response body reads to complete before evaluating.
  if (typeof networkLog.drain === 'function') await networkLog.drain();

  const win = stepWindowFor(action.sequence, stepTimeline, spec);
  const inWindow = networkLog.filter(e =>
    e.ts >= win.startTs && (win.endTs == null || e.ts <= win.endTs)
  );

  // 1. Filter URL+method candidates (array, not single item)
  const meant = matcherOf(spec);
  // A wait for an answer (a check that came from code) is over when there is one, or none will come.
  const waiting = (e) => spec.answered === true && e.status == null && !e.error;
  // Every such request that was made, also one still waiting for its answer: which one is
  // "the 2nd" is counted over these (2b below).
  const made = inWindow.filter(e => urlMatches(meant, e) && !(spec.method && e.method !== spec.method));
  const candidates = made.filter(e => !waiting(e));

  // 1b. Call count, when the check asks for one. Too few may still arrive (the caller
  // retries); too many is final.
  if (spec.expectedCalls && typeof spec.expectedCalls === 'object') {
    const { op = 'equals', value } = spec.expectedCalls;
    if (countProblem(spec.expectedCalls)) throw Object.assign(new Error(countProblem(spec.expectedCalls)), { final: true, details: { kind: 'network', urlPattern: spec.urlPattern, callCount: candidates.length, candidates: candidates.map(c => describeCandidate(c, null)) } });
    if (!compareCount(op, candidates.length, value)) {
      const tooMany = candidates.length > Number(value) && op !== 'gte';
      throw Object.assign(new Error(`Expected ${op === 'gte' ? 'at least' : op === 'lte' ? 'at most' : 'exactly'} ${value} call(s) to network:${spec.urlPattern}, saw ${candidates.length}`), {
        ...(tooMany ? { final: true } : {}),
        details: { kind: 'network', urlPattern: spec.urlPattern, callCount: candidates.length, expectedCalls: { op, value }, candidates: candidates.map(c => describeCandidate(c, null)) },
      });
    }
  }

  // 2. If no URL+method match at all, throw with context
  if (candidates.length === 0) {
    const windowDesc = win.anchorSequence != null ? `since step ${win.anchorSequence} (${win.anchorType})` : 'since the start of the run';
    const summary = inWindow.length === 0
      ? `no XHR/fetch requests happened ${windowDesc}`
      : `saw ${inWindow.length} request(s) ${windowDesc}, none matched URL/method: ` +
        inWindow.slice(0, 5).map(e => `${e.method} ${e.status ?? 'ERR'} ${trim(e.url, 80)}`).join('; ');
    throw Object.assign(new Error(`Expected network:${spec.urlPattern} — ${summary}`), {
      details: { kind: 'network', urlPattern: spec.urlPattern, window: windowDesc, seen: inWindow.slice(0, 20).map(e => ({ method: e.method, url: e.url, status: e.status ?? null })), candidates: [] },
    });
  }

  // 2b. Narrow to a specific call when occurrence is specified.
  // occurrence: null/undefined → try all candidates (first-passing behaviour).
  // occurrence: 'all'         → every candidate in window must pass all checks.
  // occurrence: N (1-based positive) → exactly the Nth call by timestamp.
  // occurrence: -1             → last call by timestamp.
  // Out of range → descriptive error; never silently targets the wrong entry.
  let orderedCandidates = candidates;
  if (spec.occurrence === 'all') {
    // 'all' mode: evaluate all candidates; every one must pass.
    // We don't narrow the set — all candidates remain and are checked below.
  } else if (spec.occurrence != null) {
    // A check that waits for an answer (Cypress's cy.wait) takes the Nth request in the order
    // they were MADE and waits for the answer of that one. Until 2026-12-06 it counted only the
    // requests that had an answer already, so when the first was still waiting and the second
    // had answered, "the 1st" was the second: a check could pass on the wrong request.
    const sorted = [...(spec.answered === true && spec.occurrence > 0 ? made : candidates)].sort((a, b) => a.ts - b.ts);
    const idx = spec.occurrence > 0
      ? spec.occurrence - 1
      : sorted.length + spec.occurrence; // -1 → last
    if (idx < 0 || idx >= sorted.length) {
      throw new Error(
        `Expected occurrence ${spec.occurrence} of network:${spec.urlPattern} ` +
        `but only ${candidates.length} call(s) matched`
      );
    }
    // Not answered yet: the caller looks again until it is, or the wait is over.
    if (waiting(sorted[idx])) {
      throw Object.assign(new Error(
        `Expected occurrence ${spec.occurrence} of network:${spec.urlPattern} ` +
        `but only ${candidates.length} call(s) matched: call ${idx + 1} has no answer yet`
      ), { details: { kind: 'network', urlPattern: spec.urlPattern, candidates: candidates.map(c => describeCandidate(c, null)) } });
    }
    orderedCandidates = [sorted[idx]];
  }

  // 3. Pre-filter: drop candidates missing data that the spec's checks require.
  // This avoids "got undefined / got ''" from incomplete or mismatched requests
  // when multiple calls hit the same URL pattern.
  const checksArr = Array.isArray(spec.checks) && spec.checks.length > 0 ? spec.checks : [];
  const needsResponseBody = checksArr.some(c => c.field === 'responseBody') || spec.responseBodyContains != null;
  const needsRequestBody  = checksArr.some(c => c.field === 'requestBody')  || spec.requestBodyContains != null;
  const needsStatus       = checksArr.some(c => c.field === 'status')       || spec.expectedStatus != null;

  let checkableCandidates = orderedCandidates.filter(c => {
    if (needsStatus       && c.status       === null) return false;
    if (needsResponseBody && c.responseBody === null) return false;
    if (needsRequestBody  && c.requestBody  === null) return false;
    return true;
  });
  // "Every call" is every call (networkRules.js everyCall).
  const needs = { status: needsStatus, response: needsResponseBody, request: needsRequestBody };
  const every = spec.occurrence === 'all' ? everyCall(orderedCandidates, needs) : null;
  if (every) checkableCandidates = every.calls;
  // A WebSocket check written against a received frame should not try to pass on a sent one.
  if (spec.method === 'WS' && spec.direction) checkableCandidates = checkableCandidates.filter(c => c.direction === spec.direction);

  // Fall back to the full set if pre-filtering removes everything — still produces
  // a diagnostic error, just without "got undefined" from missing data.
  if (checkableCandidates.length === 0) checkableCandidates = orderedCandidates;

  // 4. Evaluate candidates.
  //    'all' mode: every candidate must pass.
  //    default: first-passing wins.
  let lastCheckResults;

  if (spec.occurrence === 'all') {
    const failures = [];
    for (let i = 0; i < checkableCandidates.length; i++) {
      const c = checkableCandidates[i];
      const results = evaluate(spec, c);
      lastCheckResults = results;
      const silent = unanswered(c, needs) || (c.error ? `the request failed: ${c.error}` : null);
      if (!results.every(r => r.passed) || unanswered(c, needs)) {
        const fails = results.filter(r => !r.passed)
          .map(r => `${r.field}[${r.op}]: expected ${JSON.stringify(r.expected)}, got ${JSON.stringify(r.actual)}${r.message ? ` (${r.message})` : ''}`);
        if (silent) fails.push(silent);
        failures.push(`  call ${i + 1} (${c.method} ${c.status ?? 'no-status'} ${trim(c.url, 60)}): ${fails.join('; ')}`);
      }
    }
    if (failures.length > 0) {
      throw Object.assign(new Error(
        `Network assertion (all) failed for ${spec.urlPattern} — ${failures.length}/${checkableCandidates.length} call(s) did not pass:\n${failures.join('\n')}`
      ), { details: { kind: 'network', urlPattern: spec.urlPattern, candidates: checkableCandidates.map(c => describeCandidate(c, evaluate(spec, c))) } });
    }
    const allResults = checkableCandidates.map(c => evaluate(spec, c));
    const warnings = [...allResults.flatMap(r => collectWarnings(spec, r, null, null)), ...(every.unread.length && checkableCandidates !== orderedCandidates ? [unreadWarning(every.unread.length)] : [])];
    return {
      selectorUsed: `network:${spec.urlPattern}`,
      ...(warnings.length ? { warned: true } : {}),
      visualComparison: { kind: 'network', checkResults: lastCheckResults, passed: true, allMode: true, count: checkableCandidates.length, matched: checkableCandidates.map((c, i) => describeCandidate(c, allResults[i])), ...(warnings.length ? { warnings } : {}) },
    };
  }

  const passingIndex = checkableCandidates.findIndex(c => {
    lastCheckResults = evaluate(spec, c);
    return lastCheckResults.every(r => r.passed);
  });
  const passing = passingIndex === -1 ? null : checkableCandidates[passingIndex];

  // 5. If no candidate passes, throw with failure details from every candidate
  // so it's clear what data was actually captured for each matched request.
  if (!passing) {
    const candidateSummaries = checkableCandidates.map((c, i) => {
      const results = evaluate(spec, c);
      const fails = results.filter(r => !r.passed)
        .map(r => `${r.field}[${r.op}]: expected ${JSON.stringify(r.expected)}, got ${JSON.stringify(r.actual)}${r.message ? ` (${r.message})` : ''}`);
      return `  candidate ${i + 1} (${c.method} ${c.status ?? 'no-status'} ${trim(c.url, 60)}): ${fails.join('; ')}`;
    }).join('\n');
    throw Object.assign(new Error(
      `Network assertion failed for ${spec.urlPattern} — ${checkableCandidates.length} matching request(s) found, none passed:\n${candidateSummaries}`
    ), { details: { kind: 'network', urlPattern: spec.urlPattern, candidates: checkableCandidates.map(c => describeCandidate(c, evaluate(spec, c))) } });
  }

  const warnings = collectWarnings(spec, lastCheckResults, checkableCandidates, passingIndex);
  // `spec.remember`: values of the call that passed, kept for later steps as {{NAME}}.
  const kept = rememberFromCall(spec, passing);
  return {
    selectorUsed: `network:${spec.urlPattern}`,
    ...(warnings.length ? { warned: true } : {}),
    ...(kept.names.length ? { remembered: kept.remembered } : {}),
    visualComparison: {
      kind: 'network', checkResults: lastCheckResults, passed: true, matched: [describeCandidate(passing, lastCheckResults)],
      ...(warnings.length ? { warnings, others: checkableCandidates.filter((_, i) => i !== passingIndex).map(c => describeCandidate(c, evaluate(spec, c))) } : {}),
      ...(kept.names.length ? { remembered: kept.remembered } : {}),
    },
  };
}

// spec.remember = [{ name, field, path?, headerName? }]: the same fields a rule reads
// (networkAssertEvaluator resolveSubject). A value that is not there fails the check: a
// later step would otherwise run with nothing. As an API step keeps them (apiCallSpec.js
// rememberFromApi): a field or a header that is there and holds the empty text is kept as the
// empty text, and a whole number too long for JavaScript with every digit.
export function rememberFromCall(spec, call) {
  const list = Array.isArray(spec?.remember) ? spec.remember.filter(r => r && /^[A-Z][A-Z0-9_]*$/.test(String(r.name || ''))) : [];
  const remembered = {};
  for (const r of list) {
    const subject = resolveSubject({ field: r.field || 'responseBody', path: r.path, name: r.headerName }, call);
    const value = typeof subject?.exact === 'bigint' ? subject.exact : subject?.actual;
    if (!subject?.found || value == null || (value === '' && !r.path && /Body$/.test(String(r.field || 'responseBody')))) {
      throw Object.assign(new Error(`Nothing to remember as ${r.name}: the call to network:${spec.urlPattern} has no ${r.field || 'responseBody'}${r.path ? ` ${r.path}` : r.headerName ? ` “${r.headerName}”` : ''}`), { final: true, details: { kind: 'network', urlPattern: spec.urlPattern, candidates: [describeCandidate(call, null)] } });
    }
    remembered[r.name] = typeof value === 'object' ? JSON.stringify(value) : String(value);
  }
  return { names: Object.keys(remembered), remembered };
}

// Absence can only be asserted after the request had a chance to happen: wait a grace
// period (`spec.graceMs`, default 1.5 s) past the trigger before looking.
export const NETWORK_NOT_CALLED_GRACE_MS = 1_500;
export async function assertNetworkNotCalled(page, action, context) {
  const spec = parseSpec(action.value);
  if (addressProblem(spec)) throw Object.assign(new Error(addressProblem(spec)), { details: { kind: 'network', urlPattern: '', notCalled: true, candidates: [] } });
  const networkLog = context?.networkLog || [];
  const stepTimeline = context?.stepTimeline || [];

  const grace = context?.graceMs ?? (Number.isFinite(spec.graceMs) ? spec.graceMs : NETWORK_NOT_CALLED_GRACE_MS);
  if (grace > 0) await new Promise(r => setTimeout(r, grace));
  if (typeof networkLog.drain === 'function') await networkLog.drain();

  const win = stepWindowFor(action.sequence, stepTimeline, spec);
  const inWindow = networkLog.filter(e =>
    e.ts >= win.startTs && (win.endTs == null || e.ts <= win.endTs)
  );

  const meant = matcherOf(spec);
  const match = inWindow.find(e => {
    if (!urlMatches(meant, e)) return false;
    if (spec.method && e.method !== spec.method) return false;
    return true;
  });

  if (match) {
    throw Object.assign(new Error(
      `Expected network:${spec.urlPattern} was NOT called, but it was called — ` +
      `${match.method} ${match.status ?? 'ERR'} ${trim(match.url, 80)}`
    ), { details: { kind: 'network', urlPattern: spec.urlPattern, notCalled: true, candidates: [describeCandidate(match, null)] } });
  }

  return { selectorUsed: `not-called:${spec.urlPattern}`, visualComparison: { kind: 'network', notCalled: true, passed: true, seen: inWindow.length } };
}

function parseSpec(value) {
  if (!value) throw new Error('This check does not say what the page should send or receive');
  try {
    return JSON.parse(value);
  } catch {
    throw new Error('The settings of this check cannot be read (its value is not valid JSON)');
  }
}

// Exported for unit testing.
// assertionSequence — action.sequence of the assertion step.
// spec             — parsed network assertion spec (optional); may include
//                    anchorStep (sequence number) and windowMode.
//
// windowMode values:
//   'since'      (default) — from anchor step's startTs, open-ended.
//   'strict'               — from anchor step's startTs to endTs+2000ms.
//                            Catches only what that specific step triggered.
//   'page-load'            — first navigate step's window (strict bounded).
// spec.since 'start' (a check that came from code): every request of the run, whatever step
// the check is anchored to.
export function stepWindowFor(assertionSequence, timeline, spec) {
  if (spec?.since === 'start' || !Array.isArray(timeline) || timeline.length === 0) {
    return { startTs: 0, endTs: null };
  }

  const windowMode = spec?.windowMode ?? 'since';

  let anchor;
  if (windowMode === 'page-load') {
    // Use the very first navigate step's window.
    anchor = timeline.find(s => s.actionType === 'navigate');
    if (!anchor) {
      // No navigate step recorded — fall back to start of session.
      return { startTs: 0, endTs: null };
    }
  } else if (spec?.anchorStep != null) {
    // Explicit anchor step sequence set by the UI. A wait, or a navigate that found the
    // page already there, cannot have triggered anything: the request belongs to the
    // interaction before it (typically the click that caused the navigation), so walk
    // back to that step. Widening the window earlier is always safe in 'since' mode.
    anchor = timeline.find(s => s.sequence === spec.anchorStep);
    if (anchor && !isTriggerStep(anchor)) {
      anchor = timeline.filter(s => s.sequence < anchor.sequence && isTriggerStep(s)).at(-1) || anchor;
    }
  }

  // Default: most recent step before this assertion that can trigger requests. Checks,
  // waits and no-op navigates are skipped: they start after the request they are about.
  if (!anchor) {
    anchor = timeline.filter(s => s.sequence < assertionSequence && isTriggerStep(s)).at(-1)
      || timeline.filter(s => s.sequence < assertionSequence && isAnchorableStep(s.actionType)).at(-1);
  }

  if (!anchor) return { startTs: 0, endTs: null, anchorSequence: null, anchorType: null };

  const info = { anchorSequence: anchor.sequence, anchorType: anchor.actionType };
  if (windowMode === 'strict' || windowMode === 'page-load') {
    // Bounded window: anchor.endTs + 2000ms buffer for async responses.
    const endTs = anchor.endTs != null ? anchor.endTs + 2000 : null;
    return { startTs: anchor.startTs, endTs, ...info };
  }

  // 'since' (default): open-ended from anchor start.
  return { startTs: anchor.startTs, endTs: null, ...info };
}

// A step that can cause network requests: an interaction or a real navigation.
export function isTriggerStep(step) {
  if (!step || !isAnchorableStep(step.actionType)) return false;
  // A wait, a wait-for-url, a dialog answer and a downloaded file observe what an earlier
  // step caused; an API step's request is the test's own, not the page's.
  if (['wait', 'wait-for-url', 'dialog', 'download', 'api-call', 'force-response', 'set-offline', 'db-query', 'condition', 'email'].includes(step.actionType)) return false;
  if (step.actionType === 'navigate' && step.noop) return false;
  return true;
}

// Steps without a recorded type (older timelines) count as anchorable.
export function isAnchorableStep(actionType) {
  return !actionType || !/^(assert-|visual-check$|spacing-check$|remember$)/.test(actionType);
}

function trim(s, n) {
  return s.length <= n ? s : s.slice(0, n) + '…';
}
