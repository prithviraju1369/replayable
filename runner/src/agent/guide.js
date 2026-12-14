// The guided run: what `loop.js` gains when the platform speaks protocol 2 (the planner has
// `goals`). loop.js calls this from a few marked places and stays the owner of the turn;
// everything here is new behaviour and none of it runs for an older platform:
//   begin()        one planning call turns the instruction into a checklist (asks the person once when unclear)
//   look(elements) the observation with state for this turn, aligned to the loop's element list
//   planInput()    what is added to the planner's input: observation, checklist, RESULT, notices
//   act(...)       carries out skills and plain interactions itself: no pause on a failure, the
//                  planner is told what happened; stall control; `done` only with the checklist
//   finish()       the checklist as it ended
// Steps are recorded ONLY through `perform` (loop.js), the same recording path as ever.
import { look as observe } from './observe.js';
import { diffViews, describeResult, engineReason } from './feedback.js';
import { createStall, actionSignature, stateKey, alternatives } from './stall.js';
import { SKILLS, runSkill } from './skills.js';
import * as checklist from './checklist.js';

// Left to loop.js as before: checks are recorded only when true, and pause when not.
const CHECKS = /^(assert-|spacing-check$|visual-check$)/;
// Interactions whose own success is the proof (the browser throws when they do not take).
const SELF_PROVING = new Set(['fill', 'select', 'check', 'upload', 'drag', 'drag-offset', 'navigate', 'wait', 'scroll', 'hover', 'switch-tab', 'close-tab']);
const POINTER = new Set(['click', 'dblclick', 'rightclick', 'hover', 'fill', 'select', 'check', 'drag', 'drag-offset']);
const short = (v, n = 60) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export function createGuide({ b, planner, emit, pause, scrub, privateFields, cleanElements, perform, addTokens, instruction, notes, variables, actions, stop, startUrl, calendar, now = () => new Date(), isCut = () => false }) {
  const stall = createStall();
  let items = [], view = null, lastResult = '', notices = [], pendingCheck = null, lastSent = '';
  let doneRefusals = 0;
  const recent = [];
  let idleWaits = 0;
  let pendingOwn = null;  // the name of a field's own button that still has to be pressed
  let ownRefused = false; // the one refusal of a click elsewhere has been given      // waits in a row that changed nothing      // the engine's own account of the last actions, for the judging of an item

  // A view the planner may see: names scrubbed, no value of a field that holds a private value.
  function clean(raw) {
    const elements = cleanElements(raw.elements, scrub);
    const text = (v) => (typeof v === 'string' ? scrub(v) : v);
    const extras = raw.extras.map((x, i) => {
      const out = {}; for (const [k, v] of Object.entries(x || {})) out[k] = text(v);
      const e = elements[i];
      if (e && (e.secret_name || e.type === 'password' || privateFields.has(e.selector))) delete out.value;
      return out;
    });
    const widgets = raw.widgets.map((w) => { const o = { ...w, label: text(w.label), ...(w.value != null ? { value: text(w.value) } : {}) }; if (w.options) o.options = w.options.map(p => (typeof p === 'string' ? text(p) : { ...p, text: text(p.text) })); if (w.input != null && elements[w.input] && (elements[w.input].secret_name || privateFields.has(elements[w.input].selector))) o.value = ''; return o; });
    const layer = raw.layer ? { ...raw.layer, label: text(raw.layer.label), dismiss: (raw.layer.dismiss || []).map(d => ({ ...d, text: text(d.text) })) } : null;
    return { ...raw, elements, extras, widgets, layer, url: text(raw.url), title: text(raw.title) };
  }
  // The last look, kept for a moment: the check that an action had an effect reads the page
  // and the turn reads it again right after; when nothing happened in between the first read
  // is the answer (each read of a large page is a scan of every control).
  let lastLook = null;
  const fresh = async () => { let v; try { v = clean(await observe(b)); } catch { v = { elements: [], extras: [], widgets: [], layer: null, url: b.currentUrl, title: '', scroll: null }; } lastLook = { v, at: Date.now(), url: b.currentUrl }; return v; };
  const recentLook = (ms = 1500) => (lastLook && Date.now() - lastLook.at < ms && lastLook.url === b.currentUrl && !b.loadedUrl ? lastLook.v : null);
  const tell = async (force = false) => { const now_ = JSON.stringify(checklist.forEvent(items)); if (items.length && (force || now_ !== lastSent)) { lastSent = now_; await emit('CHECKLIST', { items: checklist.forEvent(items) }); } };
  const evalCtx = () => ({ startUrl, actions, textVisible: async (t) => (await b.textVisible(t))[0] });
  const tick = async (v) => { if (items.length) { await checklist.evaluate(items, v, evalCtx()); await tell(); } };

  // Only a look can tell: the validate call judges one item.
  async function judge(item) {
    try {
      const r = await planner.validate({ protocol: 2, goal: { text: item.text, target: item.check.equals ?? item.check.dates ?? item.check.value ?? null }, engineLog: recent.slice(-5), screenshot: await b.screenshot(), pageOutline: scrub(await b.outline()) });
      addTokens(r.tokens || 0);
      return { ok: !!r.success, observation: short(r.observation, 200) };
    } catch { return { ok: false, observation: 'it could not be checked' }; }
  }

  async function begin() {
    const ask = async () => {
      // Said as it happens: on a large page the first look alone takes seconds, and until
      // now the page said "Opening…" through all of it.
      await emit('STATUS', { state: 'reading' });
      const first = await fresh();
      await emit('STATUS', { state: 'planning' });
      const r = await planner.goals({ protocol: 2, phase: 'goals', instruction, screenshot: await b.screenshot(), operatorNotes: [...notes], variables: Object.keys(variables), today: calendar().today, elements: first.elements.map(e => ({ index: e.index, tag: e.tag, type: e.type, text: e.text, kind: e.kind })), ...planInputOf(first) });
      addTokens(r.tokens || 0);
      return checklist.normaliseGoals(r, { today: now(), instruction });
    };
    let goals;
    try { goals = await ask(); } catch { return; }      // no checklist: the run goes on as it always did
    items = goals.items; await tell(true);
    if (goals.questions.length && !stop.isSet) {
      const had = notes.length;
      await pause(`Before it starts, the agent needs to know: ${goals.questions.join(' ')} Answer in the message box, then continue.`, 'blocked');
      if (!stop.isSet && notes.length > had) { try { goals = await ask(); items = goals.items; await tell(true); } catch { /* keep the first list */ } }
    }
  }

  // The observation as the planner gets it (indices are the loop's).
  function planInputOf(v) {
    const widgets = v.widgets.map((w) => { if (w.kind !== 'calendar') return w; const { days, ...rest } = w; return { ...rest, days: Object.entries(days).map(([d, i]) => [d, i]) }; });
    return { observation: { elements: v.extras, widgets, layer: v.layer, scroll: v.scroll } };
  }

  async function look(elements) {
    const raw = await fresh();
    // The loop listed the elements a moment ago; when the two lists differ the page moved in
    // between, and what was observed is matched to the loop's list by selector.
    let aligned = raw;
    const same = raw.elements.length === elements.length && raw.elements.every((e, i) => e.tag === elements[i].tag && e.selector === elements[i].selector);
    if (!same) {
      const at = new Map(raw.elements.map((e, i) => [e.selector, i]));
      const map = elements.map(e => (at.has(e.selector) ? at.get(e.selector) : -1));
      const back = new Map(map.map((r, i) => [r, i]).filter(([r]) => r >= 0));
      const re = (i) => (i != null && back.has(i) ? back.get(i) : null);
      aligned = { ...raw, elements, extras: map.map(r => (r >= 0 ? raw.extras[r] : {})),
        widgets: raw.widgets.map(w => ({ ...w, ...(w.dec !== undefined ? { dec: re(w.dec), inc: re(w.inc), input: re(w.input) } : {}), ...(w.kind === 'calendar' ? { prev: re(w.prev), next: re(w.next), days: Object.fromEntries(Object.entries(w.days).map(([d, i]) => [d, re(i)]).filter(([, i]) => i != null)) } : {}), ...(w.kind === 'list' ? { options: w.options.map(o => ({ ...o, i: re(o.i) })) } : {}), ...(w.kind === 'select' ? { input: re(w.input) } : {}) })),
        layer: raw.layer ? { ...raw.layer, dismiss: raw.layer.dismiss.map(d => ({ ...d, i: re(d.i) })).filter(d => d.i != null), inside: raw.layer.inside.map(re).filter(i => i != null), covers: raw.layer.covers.map(re).filter(i => i != null) } : null };
    } else aligned = { ...raw, elements };
    if (pendingCheck) {       // the last action was a check, done by loop.js
      const recorded = actions.length > pendingCheck.count;
      lastResult = describeResult({ what: pendingCheck.what, outcome: recorded ? 'ok' : 'failed', reason: recorded ? '' : 'The check was not true on the page (or could not be made), so it was not recorded.', note: recorded ? 'The check was recorded.' : '' });
      pendingCheck = null;
    }
    view = aligned;
    await tick(view);
    return view;
  }

  function planInput(v) {
    const input = { protocol: 2, ...planInputOf(v), checklist: checklist.forPlanner(items), lastResult, notices: [...notices] };
    notices = [];
    return input;
  }

  const whatOf = (action, elem) => `${action.type}${elem ? ` on "${short(elem.text || elem.tag, 40)}"` : ''}${action.value != null && action.value !== '' && !action.masked && !action.variable ? ` (${short(action.value, 40)})` : ''}`;

  // → true when the guide did the turn's action (or refused it); false: loop.js handles it.
  async function doAct({ response, action, elem, elements, typed, secret }) {
    const t = action.type;
    const index = elem ? elements.indexOf(elem) : null;
    const what = whatOf(action, elem);
    const hide = (text) => { const out = scrub(String(text || '')); return secret && typed ? out.split(String(typed)).join('[MASKED]') : out; };


    if (t === 'none' || t === 'noop' || t === 'done') { lastResult = 'No action was taken this turn.'; return true; }
    // A page check that is not true now is said to the planner, not put to the person: it may simply be too early.
    if (t === 'assert-text-visible' || t === 'assert-url-contains' || (t === 'assert-element-visible' && elem)) {
      const text = String(action.value || '').replace(/\s+/g, ' ').trim();
      let holds = true, why = '';
      try { [holds, why] = t === 'assert-text-visible' ? (text ? await b.textVisible(text) : [true, '']) : t === 'assert-url-contains' ? (text ? await b.urlContains(text) : [true, '']) : await b.elementVisible(elem); } catch { holds = true; }
      if (!holds) {
        lastResult = hide(describeResult({ what, outcome: 'failed', reason: `The check is not true on the page now, so it was not recorded: ${why}.` }));
        const s = stall.record(actionSignature(action, elem, null), stateKey(view), stateKey(view));
        if (s.level >= 3) { stall.reset(); await pause(`The agent tried three times to record a check that is not true on the page: ${hide(why)}. Tell it what to do, or stop and review.`, 'check'); }
        else notices.push(`The check "${what}" is not true now. Do not repeat it unchanged: check something the page really shows (see ELEMENTS), or do what is still missing first.`);
        return true;
      }
    }
    // "Not shown" checks that are false by what is in front of us: the same, said to the planner.
    if ((t === 'assert-element-not-visible' && elem && action.ref_sequence == null) || t === 'assert-text-not-visible') {
      let holds = true;
      if (t === 'assert-text-not-visible') { const text = String(action.value || '').replace(/\s+/g, ' ').trim(); try { holds = text ? (await b.textNotVisible(text))[0] : true; } catch { holds = true; } } else holds = false;
      if (!holds) {
        lastResult = hide(describeResult({ what, outcome: 'failed', reason: t === 'assert-text-not-visible' ? 'That text IS shown on the page now, so the check was not recorded.' : 'That element is in ELEMENTS, so it IS shown: a "not shown" check on it is false and was not recorded. (For an element that has gone, use ref_sequence.)' }));
        const s = stall.record(actionSignature(action, elem, null), stateKey(view), stateKey(view));
        if (s.level >= 3) { stall.reset(); await pause(`The agent tried three times to record a check that is not true on the page ("${what}"). Tell it what to do, or stop and review.`, 'check'); }
        else notices.push(`The check "${what}" is not true now. Do not repeat it. Record a check only when the instruction asks for one.`);
        return true;
      }
    }
    if (CHECKS.test(t) || t === 'assert-cookie' || t === 'assert-storage') { pendingCheck = { count: actions.length, what }; return false; }

    const sig = actionSignature(action, elem, index != null ? view.extras[index] : null);
    const before = view, beforeKey = stateKey(view);
    const stalled = async (level, why) => {
      const alts = alternatives(view, index);
      if (level >= 3) { stall.reset(); await pause(`The agent is stuck: it tried "${what}" three times and nothing changed. ${why}${alts.length ? ` What it can see: ${alts.join('; ')}.` : ''} Tell it what to do, or stop and review.`, 'blocked'); notices.push('The person was asked for help; read OPERATOR NOTES.'); return; }
      notices.push(`${level === 2 ? `"${what}" has now done nothing twice: it is REFUSED while the page is in this state.` : `"${what}" changed nothing.`} Do not repeat it.${alts.length ? ` Try instead: ${alts.join('; ')}.` : ''}`);
    };

    if (stall.isRefused(sig, beforeKey)) {
      lastResult = hide(describeResult({ what, outcome: 'refused', reason: 'You already tried exactly this twice in this state and nothing changed. Choose a different action.' }));
      await stalled(stall.choseRefused(sig).level, '');
      return true;
    }
    // What the observation already says cannot work is not attempted (a covered click waits 20 s for nothing).
    const x = index != null ? view.extras[index] || {} : {};
    const blocked = elem && POINTER.has(t) ? (x.covered ? (x.coveredBy ? `it is under ${x.coveredBy}` : `it is covered by the open ${view.layer?.kind || 'panel'}${view.layer?.label ? ` (${view.layer.label})` : ''}`) : /(^|, )disabled/.test(x.state || '') ? 'it is disabled' : /hidden until/.test(x.state || '') ? 'it is inside a collapsed section that must be opened first' : '') : '';
    if (blocked) {
      lastResult = hide(describeResult({ what, outcome: 'failed', reason: `The element cannot be used now: ${blocked}.` }));
      await stalled(stall.record(sig, beforeKey, beforeKey).level, `The element cannot be used: ${blocked}.`);
      return true;
    }

    // A field's own button still unpressed: the first click elsewhere is refused once with the
    // reason, since a note alone was ignored on a real run (typed a coupon, went straight to
    // "Check out"). A second insistence goes through: the person may really mean it.
    if (pendingOwn && t === 'click' && elem && String(elem.text || '').trim() !== pendingOwn && !ownRefused) {
      ownRefused = true;
      lastResult = hide(describeResult({ what, outcome: 'refused', reason: `the field filled earlier has its own button "${pendingOwn}" that was never pressed, so what was typed there has not taken effect. Press "${pendingOwn}" first. If the instruction really means to leave it unapplied, repeat this action` }));
      recent.push(lastResult.slice(0, 400)); if (recent.length > 8) recent.shift();
      return true;
    }
    let outcome, reason = '', note = '';
    if (SKILLS.has(t)) {
      const prim = (type) => async (el, value) => perform({ type, ...(value !== undefined ? { value } : {}), element_index: el ? view.elements.indexOf(el) : null }, el || null, view.elements, undefined, null);
      const ctx = { look: async () => { view = await fresh(); return view; }, wait: (ms) => b.wait(ms), click: prim('click'), fill: prim('fill'), select: prim('select'), press: async (key, el) => perform({ type: 'press', value: key }, el || null, view.elements, undefined, null) };
      let r;
      try { r = await runSkill(action, ctx, view); } catch (err) { r = { ok: false, refused: false, message: engineReason(err?.message || err), steps: 0 }; }
      outcome = r.ok ? 'ok' : r.refused ? 'refused' : 'failed';
      reason = r.ok ? '' : `${r.message}.${r.refused ? ' Use plain actions (click, fill, press) on the elements instead.' : ''}`;
      note = `${r.ok ? `${r.message}. ` : ''}${r.steps ? `${r.steps} step${r.steps === 1 ? '' : 's'} recorded.` : ''}`;
    } else {
      const urlBefore = b.currentUrl;
      const verify = SELF_PROVING.has(t) ? null : async () => {
        if (b.currentUrl !== urlBefore || b.loadedUrl) return null;
        if (diffViews(before, await fresh()).changed) return null;
        await b.wait(500);
        if (b.currentUrl !== urlBefore || b.loadedUrl || diffViews(before, await fresh()).changed) return null;
        // nothing the code can see: one look by the validating model, as before
        try {
          const v = await planner.validate({ intendedAction: secret ? { ...action, value: '[MASKED]' } : action, screenshot: await b.screenshot(), pageOutline: scrub(await b.outline()) });
          addTokens(v.tokens || 0);
          return v.success ? null : (short(v.observation, 200) || 'the page looks the same');
        } catch { return 'the page looks the same'; }
      };
      lastLook = null;      // only a look taken after this action may stand for the page after it
      const r = await perform(action, elem, elements, typed, verify);
      outcome = r.ok ? 'ok' : r.noEffect ? 'no-effect' : 'failed';
      reason = r.ok ? '' : r.noEffect ? `${r.error}.` : `The browser reported: ${engineReason(r.error)}.`;
      // A field with its own button beside it (a coupon's "Apply", a newsletter's "Subscribe")
      // takes effect only when that button is pressed; the field reading the value proves
      // nothing (a real run typed a coupon, never pressed Apply, and checked out without it).
      if (r.ok && t === 'fill' && elem?.selector) {
        const own = await ownButtonOf(b, elem.selector);
        if (own) { ownRefused = false; note = `${note}This field has its own button "${own}" beside it: what was typed takes effect only when "${own}" is pressed.`; pendingOwn = own; }
      } else if (r.ok && t === 'click' && pendingOwn && elem && String(elem.text || '').trim() === pendingOwn) pendingOwn = null;
    }
    if (pendingOwn && t !== 'fill' && !(t === 'click' && elem && String(elem.text || '').trim() === pendingOwn)) notices.push(`The field filled earlier has its own button "${pendingOwn}" that was never pressed: what was typed there has not taken effect. Press "${pendingOwn}" before moving on.`);
    let after = recentLook();
    // A step that opened another page is followed by a first look at it, the slowest look there is.
    if (!after) { if (!isCut()) await emit('STATUS', { state: 'reading' }); after = await fresh(); }
    const diff = diffViews(before, after);
    lastResult = hide(describeResult({ what, outcome, reason, diff, note }));
    recent.push(lastResult.slice(0, 400)); if (recent.length > 8) recent.shift();
    view = after;
    await tick(after);
    // waiting changes nothing by design: it is not a stalled action (the turn limit bounds it)
    // …and so does an action that succeeded by its own proof (a field filled with what it already held, a counter already at its target)
    const s = t === 'wait' || (outcome === 'ok' && (SELF_PROVING.has(t) || SKILLS.has(t)) && beforeKey === stateKey(after)) ? { level: 0, flip: null } : stall.record(sig, beforeKey, stateKey(after));
    // Waiting again and again while nothing changes is not progress either: the planner is
    // usually waiting for an item that will never tick by itself (seen on a real run: eight
    // waits in a row while a date item stayed open).
    idleWaits = t === 'wait' && beforeKey === stateKey(after) ? idleWaits + 1 : 0;
    if (idleWaits >= 4) { idleWaits = 0; await pause('The agent has waited four times in a row and nothing changed on the page. Tell it what to do, or stop and review.', 'blocked'); }
    else if (idleWaits >= 2) notices.push(`You have waited ${idleWaits} times and nothing changed. Waiting will not finish an open item: act on the first open item, or report it in items_done / not_achievable with the reason.`);
    if (s.level) await stalled(s.level, hide(reason));
    else if (s.flip === 'flip-pause') { stall.reset(); await pause(`The agent keeps going back and forth between the same two actions ("${what}" and the one before it) without getting further. Tell it what to do, or stop and review.`, 'blocked'); }
    else if (s.flip) notices.push(`You are alternating between two actions that undo each other ("${what}" and the one before). The page is back where it was two actions ago. Stop: decide which of the two states is wanted (for a counter, read its value in WIDGETS and use set-counter), and go on to what is still missing.`);
    return true;
  }

  // What the planner says about the list, judged AFTER the turn's action has run and the page
  // has settled: the planner writes items_done in the same answer as the action it is about
  // to take, so judging it before the action ticked items on the strength of a step not yet
  // done (a real run ticked "destination = the 2nd suggestion" while the field still held
  // the typed words and the suggestion list was merely open). Items that cannot be done are
  // taken with their reason.
  async function judgeClaims(response) {
    if (stop.isSet || isCut()) return;      // a turn cut short (Stop, a takeover, a rewind) ticks nothing more
    // What the planner says about the list: done items the page cannot show are judged; an
    // item that cannot be done is taken with its reason.
    for (const id of Array.isArray(response.items_done) ? response.items_done.slice(0, 6) : []) {
      const item = items.find(i => i.id === Number(id) && i.state === 'open');
      if (!item) continue;
      // what the page reads plainly (a number, a box) is not argued with; anything else is judged by a look, with the engine's log
      if (item.seen?.status === 'unmet' && item.seen.strong) { notices.push(`Item ${item.id} is not done: ${item.seen.evidence}.`); continue; }
      // A check the instruction asks for is done only when a check STEP is in the test: a look
      // by the agent proves nothing for the saved test (real runs ticked "the thanks message
      // appeared" by a look and saved a test with no check in it).
      // "Select / choose / pick the suggestion" is not done while that box's suggestion list is
      // still open: the list showing the option is the opposite of having chosen it (a real
      // run ticked "the 2nd suggestion" because it was "displayed and selectable").
      if (/\b(select|choose|pick)\b/i.test(item.text) && /\b(suggestion|option|result|from the list|dropdown|autocomplete)\b/i.test(item.text)
        && (view?.widgets || []).some(w => w.kind === 'list' && w.for != null)) { notices.push(`Item ${item.id} is not done: the suggestion list is still open, so nothing has been chosen yet. Click the option (or use choose-option), then check that the box shows it.`); continue; }
      if (item.check.type === 'recorded') { notices.push(`Item ${item.id} "${short(item.text, 80)}" needs a check STEP in the test: record it with an assert-* action (assert-text-visible with the words the page shows, or assert-element-visible). Looking at it is not enough.`); continue; }
      const j = await judge(item);
      if (j.ok) { item.state = 'done'; item.evidence = j.observation || 'confirmed by a look at the page'; item.by = 'look'; delete item.reopened; } else notices.push(`Item ${item.id} could not be confirmed: ${j.observation}`);
    }
    for (const n of Array.isArray(response.not_achievable) ? response.not_achievable.slice(0, 6) : []) {
      const item = items.find(i => i.id === Number(n?.id) && i.state === 'open');
      if (item && n.reason) { item.state = 'failed'; item.evidence = short(n.reason, 200); item.by = 'agent'; }
    }
    await tell();
  }

  // `done` is taken only when every item is ticked or reported, judged AFTER the turn's action.
  async function act(turn) {
    if (isCut()) return true;
    const handled = await doAct(turn);
    const { response } = turn;
    await judgeClaims(response);
    if (response.done && items.length && !checklist.mayFinish(items)) {
      response.done = false;
      const open = items.filter(i => i.state === 'open');
      notices.push(`You answered done, but these items are still open: ${open.map(i => `${i.id} "${short(i.text, 60)}"${i.evidence ? ` (${i.evidence})` : ''}`).join('; ')}. Do them, list them in items_done if the page shows them done, or report them in not_achievable.`);
      doneRefusals += 1;
      if (doneRefusals >= 3 && !stop.isSet) { doneRefusals = 0; await pause(`The agent thinks it has finished, but it cannot show that this is done: ${open.map(i => i.text).join('; ')}. Tell it what to do, or stop and review.`, 'blocked'); }
    }
    return handled;
  }

  async function finish() { if (items.length) { try { await checklist.evaluate(items, await fresh(), evalCtx()); } catch { /* the page may be gone */ } await tell(true); } return checklist.forEvent(items); }

  // ── the person's corrections (loop.js) ──
  // Said to the planner with the next turn.
  const notify = (text) => { notices.push(String(text)); };
  // A ticked item is open again: the page alone does not tick it back (checklist.evaluate);
  // the planner claiming it, judged by a look, does, or for a check item a new check step.
  // → null, or why it cannot be reopened.
  async function reopen(id, reason = '') {
    const item = items.find(i => i.id === Number(id));
    if (!item) return `There is no item ${id} in the checklist.`;
    if (item.state !== 'done') return `Item ${id} is not ticked.`;
    const why = short(reason, 200);
    item.state = 'open'; item.evidence = `Reopened by you${why ? `: ${why}` : ''}`; item.by = 'person';
    item.reopened = { checks: checklist.checkSteps(actions) };
    notices.push(`The person reopened item ${item.id} "${short(item.text, 80)}": it is NOT done${why ? ` (${why})` : ''}. Do it properly, or report it in not_achievable with the reason.`);
    await tell(true);
    return null;
  }
  // After steps were taken out: an item ticked because a check step was recorded is open
  // again when that step is gone.
  async function recount() { if (checklist.recount(items, actions)) await tell(true); }
  // After a rewind: the page is the one a replay of the kept steps reached. Everything ticked
  // is looked at again on it (an item only a look could tell is open again for the planner
  // to claim); reported items stay reported; what was learnt about the old page goes.
  async function rewound() {
    for (const i of items) if (i.state === 'done') { i.state = 'open'; i.evidence = null; i.by = null; i.seen = null; delete i.reopened; }
    stall.reset(); pendingCheck = null; pendingOwn = null; ownRefused = false; idleWaits = 0; doneRefusals = 0; recent.length = 0; lastLook = null;
    lastResult = 'The browser was put back to an earlier state (the person rewound the test).';
    view = await fresh();
    if (items.length) { await checklist.evaluate(items, view, evalCtx()); await tell(true); }
  }

  return { begin, look, planInput, act, finish, items: () => items, notify, reopen, recount, rewound };
}


// The button that belongs to a text field alone: the nearest container (a few levels up) that
// holds the field and exactly one button, which is not the whole form's submit and is not
// shared with other fields. Its name, or null. Generic: no site's wording is consulted beyond
// "a button sits with this field and nothing else".
export async function ownButtonOf(b, selector) {
  try {
    return await b.loc(selector).evaluate((field) => {
      // A search-as-you-type box takes its value from the suggestion picked, not from a button
      // (a hotel site's destination box has only a clear button beside it, and the rule made
      // the agent press it, emptying the box, again and again).
      const combo = field.closest('[role=combobox]') || (field.getAttribute('role') === 'combobox' ? field : null);
      if (combo || field.getAttribute('aria-autocomplete') || field.getAttribute('aria-controls') || field.hasAttribute('list')) return null;
      // Buttons that take a value away or only change how the field shows are not the field's
      // "apply" button: clear, reset, remove, close, show or hide the password, and the like.
      const NOT_APPLY = /\b(clear|reset|remove|delete|close|dismiss|cancel|show|hide|reveal|toggle|password|visibility|eye)\b|^\s*[x×✕✖]\s*$/i;
      const nameOf = (e) => (e.getAttribute('aria-label') || e.getAttribute('title') || e.textContent || e.value || '').replace(/\s+/g, ' ').trim();
      const isButton = (e) => e.matches('button, input[type=button], input[type=submit], [role=button]') && !NOT_APPLY.test(nameOf(e));
      const fields = (n) => n.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea, select').length;
      let n = field.parentElement;
      for (let depth = 0; n && depth < 3; depth++, n = n.parentElement) {
        if (n.tagName === 'FORM' || n.tagName === 'BODY') return null;
        const buttons = [...n.querySelectorAll('button, input[type=button], input[type=submit], [role=button]')].filter(e => e.offsetParent !== null && isButton(e));
        if (fields(n) > 1) return null;
        if (buttons.length === 1) {
          const btn = buttons[0];
          if (btn.type === 'submit' && btn.form && btn.form.querySelectorAll('input, select, textarea').length > 2) return null;
          const name = nameOf(btn);
          return name && name.length <= 40 ? name : null;
        }
        if (buttons.length > 1) return null;
      }
      return null;
    }, null, { timeout: 1500 });
  } catch { return null; }
}
