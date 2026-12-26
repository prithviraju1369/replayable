// "Remember a value from this element" (`remember`), what is not one fact of one element (those: elementFacts.js
// rememberFrom). The step's `value` is JSON { name, from, target?, timeoutMs?, … } with `from` one of
//   'state'  state: 'shown' | 'ticked' | 'enabled' | 'inView' → "yes" or "no". Not shown is an answer, not a failure.
//   'like'   of: 'count' | 'texts' | 'lowest' | 'highest' | 'total', of the element and the ones like it
//            (`which: 'locator'`: of all its locator finds); `order: 'any'`: the texts sorted, to compare two orders
//   'gap'    other: { target, locatorValues, … }: the pixels between the two, below 0 when they overlap
//   'time'   the seconds from the last thing the test did until it is shown
// And the other element a rule of "Element has…" is set against (`against: 'element'`).
import { findElement, resolveLocator } from './selfHealingLocator.js';
import { resolveChainInPage } from './locatorConsensus.js';
import { usesCode, anyShown } from './codeLocator.js';
import { scopeForStep } from './frames.js';
import { locatorsOf } from './wordsFit.js';
import { alikeInPage } from './alikeInPage.js';
import { parseCompareSpec, valuesOf, judgeCompare } from './compareCheck.js';
import { substituteVariables } from './variables.js';
import { readElementFacts, rememberFailureMessage, evaluateElementRule, ruleWords, againstElement } from './elementFacts.js';
import { parseNumber, addNumbers, showNumber, execPattern, clipText } from './valueCompare.js';

const POLL_MS = 200, STILL_MS = 1000, SHOWN_MS = 5000, LIST_MS = 10000, TIME_MS = 30000, LONGEST_MS = 120000;
export const LIKE_MAX = 500, LIKE_CHARS = 8000;
// How long a list is, the page decides: no more than this many texts are read, and a pattern gets this long for all of
// them together, over every reading of the step. Each use alone has a limit, but thousands of uses just under it would
// hold up the other runs of a shared runner.
export const LIKE_READ = 5000, PATTERNS_MS = 1000;
export const patternClock = () => ({ ms: 0, tried: new Map() });
function patternOver(pattern, texts, clock) {
  const out = [];
  for (const t of texts) {
    let r = clock.tried.get(t);
    if (!r) {
      if (clock.ms >= PATTERNS_MS) return { bad: 'took too long to run on all of them' };
      const from = performance.now();
      r = execPattern(pattern, t);
      clock.ms += performance.now() - from;
      if (!r.ok) return { bad: r.reason };
      clock.tried.set(t, r);
    }
    out.push(r);
  }
  return { out };
}
const KINDS = new Set(['state', 'like', 'gap', 'time']);
export const remembersElementValue = (spec) => !!spec && KINDS.has(spec.from);

const px = (n) => String(Math.round(n * 100) / 100);
const waitOf = (spec, usual) => { const t = Number(spec.timeoutMs); return spec.timeoutMs != null && Number.isFinite(t) && t >= 0 ? Math.min(t, LONGEST_MS) : usual; };

const alikeReads = `(el) => { const r = (${alikeInPage})(el); return r.items ? { items: (${readsOf})(r.items) } : r; }`;
// A text for a result or a failure. A long one is not cut: a secret in it would no longer be known as one and stay readable.
const said = (t) => (String(t).length <= 80 ? String(t) : `a text of ${String(t).length} letters`);
// What each shows: only what a person can see, never a password. Runs in the page.
function readsOf(all) {
  const shown = (e) => { const cs = getComputedStyle(e), r = e.getBoundingClientRect(); return cs.visibility !== 'hidden' && cs.display !== 'none' && r.width > 0 && r.height > 0; };
  // 5000 is LIKE_READ: past it only how many there are is said.
  return all.filter(shown).map((e, i) => {
    if (i >= 5000) return '';
    const secret = e.tagName === 'INPUT' && String(e.type).toLowerCase() === 'password';
    const field = !secret && /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName);
    return String(secret ? '' : field ? (e.tagName === 'SELECT' ? (e.selectedOptions[0] || {}).text || '' : e.value) : e.innerText || e.getAttribute('aria-label') || e.getAttribute('alt') || '').replace(/\s+/g, ' ').trim().slice(0, 4000);
  });
}

const ALIKE = new Function(`return ${alikeReads}`)();

/** What a list of texts comes to: { ok, value } or { ok: false, reason }. */
export function ofMany(spec, reads, clock = patternClock()) {
  if (spec.of === 'count') return { ok: true, value: String(reads.length) };
  if (!reads.length) return { ok: false, reason: 'none of them is shown' };
  if (reads.length > LIKE_READ) return { ok: false, reason: `there are too many to read (${reads.length} of them)` };
  let texts = reads.filter(t => t !== '');
  if (spec.pattern) {
    const { out, bad } = patternOver(spec.pattern, texts, clock);
    if (bad) return { ok: false, reason: `the pattern “${clipText(spec.pattern, 60)}” ${bad}` };
    texts = out.filter(r => r.match).map(r => (r.match[1] != null ? r.match[1] : r.match[0]).trim()).filter(Boolean);
  }
  if (!texts.length) return { ok: false, reason: spec.pattern ? `the pattern ${clipText(spec.pattern, 60)} was found in none of them` : 'they show no text' };
  if (spec.of === 'texts') {
    const value = (spec.order === 'any' ? [...texts].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)) : texts).join(' | ');
    return reads.length > LIKE_MAX || value.length > LIKE_CHARS ? { ok: false, reason: `there is too much of it to keep (${reads.length} of them)` } : { ok: true, value };
  }
  const numbers = texts.map(parseNumber).filter(n => n != null);
  if (!numbers.length) return { ok: false, reason: `none of them has a number (the first: ${said(texts[0])})` };
  if (spec.of === 'total') return { ok: true, value: showNumber(numbers.reduce(addNumbers)), numbers: numbers.length };
  return { ok: true, value: showNumber(numbers.reduce((a, b) => ((spec.of === 'lowest' ? b < a : b > a) ? b : a))), numbers: numbers.length };
}

/** The other element a step names, as a step of its own that finds it. Both have to be in one frame: places are measured in it. */
export function otherAction(action, other) {
  const values = Array.isArray(other?.locatorValues) ? other.locatorValues.filter(v => typeof v === 'string' && v.trim()).slice(0, 7) : [];
  if (!values.length && !other?.code?.locator) throw new Error('This step does not say which other element it is about');
  const hops = (chain) => JSON.stringify((Array.isArray(chain) ? chain : []).map(h => h?.selectors?.[0] ?? null));
  const own = typeof action.frame_chain === 'string' ? JSON.parse(action.frame_chain || 'null') : action.frame_chain;
  if (hops(own) !== hops(other.frameChain)) throw new Error('The two elements are in different frames of the page, so they cannot be compared in one step. Save a value from each, then compare the two.');
  return { action_type: 'remember', locator_type: other.locatorType ?? null, ...Object.fromEntries(values.map((v, i) => [`locator_value_${i + 1}`, v])), ...(other.code ? { code: other.code } : {}), value: null };
}
async function findOther(page, action, other, timeoutMs) {
  const step = otherAction(action, other);
  try { return await findElement(page, step, { timeoutMs, state: 'attached' }); }
  catch (err) { throw Object.assign(new Error(`${other.target ? `The other element, ${other.target},` : 'The other element'} was not found: ${err.message}`), { badLocator: err.badLocator }); }
}
// An element found a moment ago, read now. The page may have put another in its place since (a list drawn anew): the old
// one still answers, with no size and its old text, so it is looked for again.
function live(find) {
  let found = null;
  return {
    async found() { return (found = found || await find()); },
    async read(what, arg) {
      for (let again = 0; ; again++) {
        const at = await this.found(), it = at.handle || at.locator;
        try { if (await it.evaluate(e => e.isConnected)) { const got = await it.evaluate(what, arg); if (!got?.gone) return got; } } catch (err) { if (again >= 3) throw err; }
        if (again >= 3) throw new Error('the page draws it anew all the time');
        found = null;
      }
    },
    facts() { return this.read(readElementFacts, {}); },
  };
}

/** The step after this one may say what the value should be ("how many there are is 3"). Then a list that is not there yet
 *  is waited for, as every other check waits: the value is kept once that holds, or as it is when the time is over. */
export function whatNextStepWants(next, name) {
  const asks = next?.action_type === 'assert-compare' && String(next.value).includes(`{{${name}}}`);
  return (value) => {
    if (!asks) return true;
    try {
      const spec = parseCompareSpec(substituteVariables([next], { [name]: value })[0].value), all = valuesOf(spec);
      if (all.some(v => v.kind !== 'value' || /\{\{/.test(String(v.value)))) return true;
      return judgeCompare(spec, all.map(() => ({}))).passed;
    } catch { return true; }
  };
}

/** For the rules set against another element: finds each once, and judges a rule by what that one is at the time. */
export async function othersOf(page, action, rules, timeoutMs) {
  const others = new Map();
  for (const r of (rules || []).filter(againstElement)) { const o = live(() => findOther(page, action, r.other, timeoutMs)); await o.found(); others.set(r, o); }
  return {
    any: others.size > 0,
    async judge(rule, facts) {
      if (!others.has(rule)) return null;
      const name = rule.other.target || 'the other one', no = (actual) => ({ rule, words: ruleWords(rule), passed: false, actual });
      let its;
      try { its = await others.get(rule).facts(); } catch { return no(`${name} is not there any more`); }
      const { against: _a, other: _o, ...plain } = rule;
      if (its.valueKind === 'secret') return no(`${name} is a password field, which is never read`);
      if (!its.visible) return no(`${name} is not shown`);
      if (rule.kind === 'size') {
        if (!its.size) return no(`${name} could not be measured`);
        const value = px(its.size[rule.name]), got = evaluateElementRule({ ...plain, value }, facts);
        return { rule, words: ruleWords(rule), passed: got.passed, actual: `${got.actual}, ${name} is ${value}` };
      }
      // A field says what it holds.
      const holds = (f) => f.valueKind === 'field' || f.valueKind === 'option';
      const shown = String((holds(its) ? its.value : its.text) ?? '').replace(/\s+/g, ' ').trim();
      if (shown === '') return no(`${name} ${holds(its) ? 'is empty' : 'shows no text'}`);
      const number = /^(?:numEquals|gte?|lte?)$/.test(rule.op) ? parseNumber(shown) : undefined;
      if (number === null) return no(`${name} has no number: ${said(shown)}`);
      const got = evaluateElementRule({ ...plain, ...(holds(facts) ? { kind: 'value' } : {}), value: number == null ? shown : showNumber(number) }, facts);
      return { rule, words: ruleWords(rule), passed: got.passed, actual: `${got.actual}, ${name} ${holds(its) ? 'holds' : 'reads'} ${shown.length <= 80 ? `“${shown}”` : said(shown)}` };
    },
  };
}

// Is it shown now: by its selectors as they are, or by the code's own locator.
async function shownNow(page, action) {
  if (usesCode(action)) return (await anyShown(page, action.code.locator, action)).shown;
  const r = await page.evaluate(resolveChainInPage, { selectors: locatorsOf(action) });
  if (r.valid === 0) throw Object.assign(new Error('The step’s ways to find this cannot be read'), { fatal: true });
  return r.found === true;
}
/** Whether a step counts the time until its element is shown. */
export const countsTime = (action) => { if (action?.action_type !== 'remember') return false; try { return JSON.parse(action.value)?.from === 'time'; } catch { return false; } };
/** Looks for the element from before the step that brings it: what the run itself does after a click (it waits, it takes a
 *  picture) would be counted in the time otherwise. `seen`: when it came and went. */
export function watchShown(pageOf, action) {
  const seen = [];
  let on = true, opened = null;
  (async () => {
    while (on) {
      let shown = false;
      try {
        const now = await pageOf().evaluate(() => performance.timeOrigin);
        shown = await shownNow((await scopeForStep(pageOf(), action)).scope, action);
        // Another page, or the same one loaded again, between two looks: the one before is gone.
        if (on && opened != null && now !== opened && seen[seen.length - 1]?.shown) seen.push({ at: Date.now(), shown: false });
        opened = now;
      } catch { /* the page is changing: not shown */ }
      if (on && shown !== seen[seen.length - 1]?.shown) seen.push({ at: Date.now(), shown });
      await new Promise(r => setTimeout(r, 60));
    }
  })();
  return { sequence: action.sequence, seen, stop() { on = false; } };
}
const ACTED = /^(?:navigate|click|dblclick|rightclick|press|fill|select|check|uncheck|upload|drag|drag-offset|hover|history|element|api-call|switch-tab|browser)$/;

export async function rememberElementValue(page, action, spec, { stepTimeline = [], stepBefore = null, timeWatch = null, nextStep = null } = {}) {
  const startedAt = Date.now(), about = { kind: 'remember', name: spec.name, target: spec.target || null };
  const fail = (reason, more = {}) => Object.assign(new Error(rememberFailureMessage(spec, reason)), { details: { ...about, reason }, ...more });
  const done = (value, found = {}, more = {}) => ({ selectorUsed: found.selectorUsed || null, ...(found.locatorLog ? { locatorLog: found.locatorLog } : {}), remembered: { [spec.name]: value }, visualComparison: { ...about, value, ...more } });
  const pause = () => page.waitForTimeout(POLL_MS);

  const acted = spec.from === 'time' ? [...stepTimeline].reverse().find(s => ACTED.test(s.actionType) && !s.noop) : null;
  if (acted && acted.sequence === stepBefore && timeWatch?.sequence === action.sequence) {
    const until = startedAt + waitOf(spec, TIME_MS), from = acted.actedTs ?? acted.startTs;
    try {
      for (;;) {
        const came = timeWatch.seen.find((s, i) => s.shown && i > 0 && s.at >= from);
        if (came) return done(showNumber(Math.round((came.at - from) / 100) / 10));
        const always = timeWatch.seen.length === 1 && timeWatch.seen[0].shown;
        if (always && Date.now() - from > SHOWN_MS) throw fail(`it was shown already before step ${acted.sequence}, and stayed`);
        if (Date.now() >= until) throw fail(`it was not shown within ${showNumber((until - startedAt) / 1000)} seconds`);
        await pause();
      }
    } finally { timeWatch.stop(); }
  }
  if (spec.from === 'time' || (spec.from === 'state' && spec.state === 'shown')) {
    const time = spec.from === 'time', until = startedAt + waitOf(spec, time ? TIME_MS : SHOWN_MS);
    // From what the test did last. A pause or a check in between hides when it came: said, never guessed.
    const last = acted;
    if (time && !last) throw fail('no step before this one did anything to count from');
    for (let first = true; ; first = false) {
      let shown = false;
      try { shown = await shownNow(page, action); } catch (err) { if (err?.badLocator || err?.fatal || err?.refused) throw err; }
      if (shown && !time) return done('yes');
      if (shown && first) throw fail(`it was already shown when this step began, so how long it took cannot be told. Put this step right after step ${last.sequence}, with no wait or check between`);
      if (shown) return done(showNumber(Math.round((Date.now() - (last.actedTs ?? last.startTs)) / 100) / 10));
      if (Date.now() >= until) { if (time) throw fail(`it was not shown within ${showNumber((until - startedAt) / 1000)} seconds`); return done('no'); }
      await pause();
    }
  }
  if (spec.from === 'state') {
    const it = live(() => findElement(page, action, { timeoutMs: 10000, state: 'attached' })), f = await it.facts(), found = await it.found();
    const is = { ticked: f.checked, enabled: f.enabled, inView: f.inView }[spec.state];
    if (typeof is !== 'boolean') throw fail(spec.state === 'ticked' ? 'it is not something that can be ticked' : 'it could not be told', { locatorLog: found.locatorLog });
    return done(is ? 'yes' : 'no', found);
  }
  if (spec.from === 'gap') {
    otherAction(action, spec.other);
    const it = live(() => findElement(page, action, { timeoutMs: 10000, state: 'attached' })), other = live(() => findOther(page, action, spec.other, 10000));
    await it.found(); await other.found();
    const until = startedAt + 10000 + waitOf(spec, SHOWN_MS);
    for (let before = null; ;) {
      const a = await it.facts(), b = await other.facts();
      if (!a.visible || !b.visible) { if (Date.now() >= until) throw fail(`${a.visible ? spec.other.target || 'the other element' : 'it'} is not shown`); await pause(); continue; }
      const down = spec.side !== 'across', [at, long] = down ? ['y', 'height'] : ['x', 'width'];
      const gap = px(Math.max(b.size[at] - (a.size[at] + a.size[long]), a.size[at] - (b.size[at] + b.size[long])));
      if (gap === before || Date.now() >= until) return done(gap, await it.found());
      before = gap; await pause();
    }
  }
  // `like`: read until it has stayed the same for a moment, since a list fills bit by bit.
  const until = startedAt + waitOf(spec, LIST_MS), all = spec.which === 'locator' && !usesCode(action);
  const it = all ? null : live(() => findElement(page, action, { timeoutMs: Math.max(1000, until - Date.now()) }));
  const clock = patternClock(), holds = whatNextStepWants(nextStep, spec.name);
  let reads = null, since = Date.now(), last = null, why = 'they could not be read';
  for (;;) {
    let now = null;
    try { now = all ? { items: await resolveLocator(page, locatorsOf(action)[0]).evaluateAll(readsOf) } : await it.read(ALIKE); } catch (err) {
      if (all && /not a valid|Unexpected token|SyntaxError|InvalidSelector/i.test(String(err?.message))) throw fail('its locator cannot be read');
      if (!all && Date.now() >= until) throw err;
    }
    if (now?.unclear) { reads = null; why = 'the ones like it are built in different ways, so they cannot be told apart. Add the step again and find them by a CSS locator that fits all of them, such as .price'; }
    if (now) { const s = JSON.stringify(now); if (s !== last) { last = s; since = Date.now(); } if (now.items) reads = now.items; }
    const still = last != null && Date.now() - since >= STILL_MS, over = Date.now() >= until, got = reads && ofMany(spec, reads, clock);
    if (got?.ok && (over || (still && reads.length > 0 && holds(got.value)))) return done(got.value, all ? {} : await it.found(), { count: reads.length, ...(got.numbers != null ? { numbers: got.numbers } : {}), of: reads.slice(0, 10).map(said), ...(still ? {} : { changing: true }) });
    if (over) throw fail(got?.reason || why, all ? {} : { locatorLog: (await it.found()).locatorLog });
    await pause();
  }
}
