// Widget skills: planner actions that the CODE carries out, because a model pressing "+"
// turn by turn loses count. Each skill reads the widget from the observation, acts, reads
// again after every press, and stops at the target or says exactly what it read.
//
// A skill never touches the page itself. It asks `ctx` for the ordinary primitive actions
// (click, fill, select, press), and each of those is recorded by the loop through the same
// path as any other step, so the saved test is plain clicks and fills with normal locators.
// A skill REFUSES (ok: false, refused: true) when the page is not built the way it expects;
// the planner then uses primitive actions.
//
//   ctx.look()                      → a fresh view (observe.js), elements cleaned
//   ctx.click(el) / fill(el, v) / select(el, v) / press(key, el?)   → { ok, error }
//   ctx.wait(ms)
import { widgetOf, findWidgets } from './observe.js';

export const SKILLS = new Set(['set-counter', 'pick-date', 'pick-date-range', 'choose-option', 'dismiss-layer']);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const refuse = (message, steps = 0) => ({ ok: false, refused: true, message, steps });
const fail = (message, steps = 0) => ({ ok: false, refused: false, message, steps });
const done = (message, steps) => ({ ok: true, message, steps });
const reads = (v) => (v === '' || v == null ? 'nothing' : String(v));
const number = (v) => { const s = String(v ?? '').replace(/[^\d.-]/g, ''); return /\d/.test(s) && Number.isFinite(Number(s)) ? Number(s) : null; };

// Looks again until `test(view)` is true or time is up; returns the last view.
async function until(ctx, test, { tries = 8, gap = 150 } = {}) {
  let view = await ctx.look();
  for (let i = 0; i < tries && !test(view); i++) { await ctx.wait(gap); view = await ctx.look(); }
  return view;
}

// ── set-counter: element_index (any part of the counter) or label, value = the target ──
async function setCounter(action, ctx, view) {
  const target = number(action.value);
  if (target == null) return refuse('set-counter needs the target number in value');
  const all = findWidgets(view, 'counter');
  let w = action.element_index != null ? widgetOf(view, Number(action.element_index)) : null;
  if (w && w.kind !== 'counter') w = null;
  if (!w && action.label) { const named = findWidgets(view, 'counter', action.label); if (named.length > 1) return refuse(`several counters fit "${action.label}": ${named.map(n => `"${n.label}"`).join(', ')}. Give element_index of one of its buttons`); w = named[0] || null; }
  if (!w) return refuse(`no counter was recognised${action.element_index != null ? ` at element ${action.element_index}` : ''}. Counters on the page: ${all.map(c => `"${c.label}"`).join(', ') || 'none'}`);
  const ord = all.indexOf(w), label = w.label;
  const again = (v) => { const list = findWidgets(v, 'counter'); if (list[ord] && list[ord].label === label) return list[ord]; const named = list.filter(c => c.label === label); return named.length === 1 ? named[0] : null; };
  let steps = 0;

  if (w.mode === 'fill') {
    const r = await ctx.fill(view.elements[w.input], String(target)); if (!r.ok) return fail(`could not type into "${label}": ${r.error}`); steps += 1;
    const now = again(await ctx.look());
    return number(now?.value) === target ? done(`"${label}" reads ${now.value}`, steps) : fail(`"${label}" reads ${reads(now?.value)} after typing ${target}`, steps);
  }
  let v = view, from = null;
  for (let presses = 0; presses < 60; presses++) {
    w = again(v);
    if (!w) return fail(`the counter "${label}" is no longer on the page`, steps);
    const cur = number(w.value);
    if (cur === target) return done(`"${label}" reads ${w.value}`, steps);
    if (from != null && cur != null && (from < target) !== (cur < target)) return fail(`"${label}" moved past the target: it reads ${w.value}, and cannot be exactly ${target}`, steps);
    const up = cur == null || target > cur;
    let r;
    if (w.mode === 'keys') {
      const el = v.elements[w.input]; if (!el) return refuse(`the counter "${label}" has no control the agent can use`, steps);
      r = await ctx.press(w.slider ? (up ? 'ArrowRight' : 'ArrowLeft') : (up ? 'ArrowUp' : 'ArrowDown'), el);
    } else {
      const k = up ? w.inc : w.dec;
      if (k == null || !v.elements[k]) return refuse(`the counter "${label}" has no ${up ? 'increase' : 'decrease'} control the agent can use`, steps);
      if (up ? w.incDisabled : w.decDisabled) return fail(`the ${up ? 'increase' : 'decrease'} control of "${label}" is disabled at ${reads(w.value)}; the target ${target} cannot be reached`, steps);
      r = await ctx.click(v.elements[k]);
    }
    if (!r.ok) return fail(`pressing ${up ? 'increase' : 'decrease'} on "${label}" failed at ${reads(w.value)}: ${r.error}`, steps);
    steps += 1; from = cur;
    const before = w.value;
    v = await until(ctx, (nv) => { const n = again(nv); return !n || n.value !== before; });
    const n = again(v);
    if (n && n.value === before) return fail(`pressing ${up ? 'increase' : 'decrease'} did not change "${label}": it still reads ${reads(before)}`, steps);
  }
  return fail(`"${label}" did not reach ${target} in 60 presses`, steps);
}

// ── pick-date / pick-date-range: value (and end_value) as YYYY-MM-DD ──
async function pickDates(action, ctx, view) {
  const dates = [action.value, action.type === 'pick-date-range' ? action.end_value : null].filter(v => v != null && v !== '').map(String);
  if (!dates.length || dates.some(d => !ISO.test(d)) || (action.type === 'pick-date-range' && dates.length !== 2)) return refuse(`${action.type} needs ${action.type === 'pick-date-range' ? 'value and end_value' : 'value'} as YYYY-MM-DD`);
  let steps = 0;
  // the browser's own date box: typed, one per date
  const boxes = [action.element_index, action.target_index].map(i => (i != null ? view.elements[Number(i)] : null));
  if (boxes[0] && boxes[0].tag === 'input' && boxes[0].type === 'date') {
    if (dates.length === 2 && !(boxes[1] && boxes[1].type === 'date')) return refuse('this is a single date box: use pick-date once for each box');
    for (let i = 0; i < dates.length; i++) { const r = await ctx.fill(boxes[i], dates[i]); if (!r.ok) return fail(`could not set the date box to ${dates[i]}: ${r.error}`, steps); steps += 1; }
    return done(`set ${dates.join(' and ')}`, steps);
  }
  const calOf = (v) => findWidgets(v, 'calendar')[0] || null;
  let v = await until(ctx, (nv) => !!calOf(nv), { tries: 6 });
  if (!calOf(v)) return refuse('no calendar is open. Open it first (click the date field), then use this skill');
  let confirmed = true;
  for (let n = 0; n < dates.length; n++) {
    const iso = dates[n], month = iso.slice(0, 7);
    let cal = calOf(v);
    if (!cal) return n ? { ...refuse(`the calendar closed after ${dates[0]} was picked. Open the field for the second date and use pick-date for ${iso}`, steps), partial: true } : refuse('no calendar is open', steps);
    // A calendar with its own year and month lists is moved by them, not by many presses of "next".
    if (cal.days[iso] == null) {
      const year = iso.slice(0, 4), monthName = MONTH_NAMES[Number(iso.slice(5, 7)) - 1];
      const selects = () => findWidgets(v, 'select').filter(w => w.input != null && v.elements[w.input]);
      const yearBox = selects().find(w => /^(19|20)\d{2}$/.test(String(w.value).trim()));
      if (yearBox && String(yearBox.value).trim() !== year) { const r = await ctx.select(v.elements[yearBox.input], year); if (r.ok) { steps += 1; v = await ctx.look(); } }
      const monthBox = selects().find(w => MONTH_NAMES.some(m => String(w.value).trim().toLowerCase() === m.toLowerCase()) && w.total === 12);
      if (monthBox && String(monthBox.value).trim().toLowerCase() !== monthName.toLowerCase()) { const r = await ctx.select(v.elements[monthBox.input], monthName); if (r.ok) { steps += 1; v = await ctx.look(); } }
      cal = calOf(v);
      if (!cal) return fail('the calendar closed while its year or month was chosen', steps);
    }
    for (let moves = 0; cal && cal.days[iso] == null; moves++) {
      if (moves >= 36) return fail(`${iso} was not reached after 36 month changes (the calendar shows ${cal.months.join(', ')})`, steps);
      const first = [...cal.months].sort()[0], last = [...cal.months].sort().at(-1);
      const k = month > last ? cal.next : month < first ? cal.prev : null;
      if (k == null) return month >= first && month <= last ? fail(`the calendar shows ${cal.months.join(', ')} but does not offer ${iso}`, steps) : refuse(`the calendar shows ${cal.months.join(', ')} and no ${month > last ? 'next' : 'previous'}-month control was recognised`, steps);
      const r = await ctx.click(v.elements[k]); if (!r.ok) return fail(`could not move the calendar to ${month}: ${r.error}`, steps); steps += 1;
      const shown = cal.months.join();
      v = await until(ctx, (nv) => { const c = calOf(nv); return !c || c.months.join() !== shown; });
      cal = calOf(v);
      if (cal && cal.months.join() === shown) return fail(`the calendar did not move: it still shows ${shown}`, steps);
    }
    if (!cal) return fail('the calendar closed while changing month', steps);
    const k = cal.days[iso];
    if (/disabled/.test(v.extras[k]?.state || '')) return fail(`${iso} is shown but cannot be chosen (disabled)`, steps);
    const r = await ctx.click(v.elements[k]); if (!r.ok) return fail(`could not click ${iso}: ${r.error}`, steps); steps += 1;
    v = await until(ctx, (nv) => { const c = calOf(nv); return !c || c.selected.includes(iso); }, { tries: 4 });
    const after = calOf(v);
    if (after && after.selected.length && !after.selected.includes(iso)) return fail(`${iso} was clicked but the calendar shows ${after.selected.join(', ')} selected`, steps);
    if (after && !after.selected.length) confirmed = false;
  }
  return done(`picked ${dates.join(' and ')}${calOf(v) ? (confirmed ? '; the calendar shows them selected' : '; the calendar is still open and does not say what is selected') : '; the calendar closed'}`, steps);
}

// ── choose-option: position (1 = first) or value (its text), from the open list or a <select> ──
async function chooseOption(action, ctx, view) {
  const position = action.position != null && action.position !== '' ? Math.trunc(Number(action.position)) : null;
  const wanted = String(action.value ?? '').trim();
  if (!wanted && !(position >= 1)) return refuse('choose-option needs position (1 = the first option) or value (the option\'s text)');
  const pick = (texts) => {
    if (position >= 1) return position <= texts.length ? position - 1 : -1;
    const low = texts.map(t => t.toLowerCase()), w = wanted.toLowerCase();
    let hits = low.map((t, i) => (t === w ? i : -1)).filter(i => i >= 0);
    if (!hits.length) hits = low.map((t, i) => (t.startsWith(w) ? i : -1)).filter(i => i >= 0);
    if (!hits.length) hits = low.map((t, i) => (t.includes(w) ? i : -1)).filter(i => i >= 0);
    return hits.length === 1 ? hits[0] : hits.length ? -2 : -1;
  };
  const el = action.element_index != null ? view.elements[Number(action.element_index)] : null;
  if (el && el.tag === 'select') {
    const w = widgetOf(view, Number(action.element_index));
    const i = pick(w.options);
    // a long <select> is listed in part only: an option beyond the part shown is chosen by its text
    if (i === -1 && wanted && w.total > w.options.length) { const r = await ctx.select(el, wanted); return r.ok ? done(`chose "${wanted}"`, 1) : fail(`could not choose "${wanted}" (the list has ${w.total} options): ${r.error}`); }
    if (i < 0) return fail(i === -2 ? `several options fit "${wanted}"` : `no such option. The options are: ${w.options.slice(0, 20).join(' | ')}`);
    const r = await ctx.select(el, w.options[i]); if (!r.ok) return fail(`could not choose "${w.options[i]}": ${r.error}`);
    return done(`chose "${w.options[i]}"`, 1);
  }
  const listsOf = (v) => findWidgets(v, 'list');
  const v = await until(ctx, (nv) => listsOf(nv).length > 0, { tries: 14, gap: 200 });
  const lists = listsOf(v);
  if (!lists.length) return refuse('no list of options is open. Open it first (type in the box or click the control), then use this skill');
  // element_index names an element of the view the planner saw; the look above may number
  // them differently, so the element is found again by its selector (an option of the list,
  // or the box the list belongs to). Several lists can be "open" at once (a site's own menu
  // bar reads as one), which is no reason to refuse when the planner said which it means.
  const said = action.element_index != null ? view.elements[Number(action.element_index)] : null;
  const at = said?.selector ? v.elements.findIndex(e => e.selector === said.selector) : -1;
  const own = at >= 0 ? (widgetOf(v, at)?.kind === 'list' ? widgetOf(v, at) : lists.find(l => l.for === at || l.options.some(o => o.i === at))) : null;
  let list = own || (action.label ? findWidgets(v, 'list', action.label)[0] : null) || (lists.length === 1 ? lists[0] : null)
    || (lists.filter(l => l.for != null).length === 1 ? lists.find(l => l.for != null) : null);
  if (!list) return refuse(`several lists are open: ${lists.map(l => `"${l.label}"`).join(', ')}. Give label, or element_index of the box the list belongs to`);
  const i = pick(list.options.map(o => o.text));
  if (i < 0) return fail(i === -2 ? `several options fit "${wanted}": give position` : `no such option in "${list.label}" (${list.total}): ${list.options.slice(0, 12).map((o, n) => `${n + 1} "${o.text}"`).join(', ')}`);
  const opt = list.options[i];
  if (opt.i == null || !v.elements[opt.i]) return refuse(`option ${i + 1} "${opt.text}" is on the page but not in the element list, so it cannot be clicked by the skill`);
  const r = await ctx.click(v.elements[opt.i]); if (!r.ok) return fail(`could not click option ${i + 1} "${opt.text}": ${r.error}`);
  return done(`chose option ${i + 1} of ${list.total}: "${opt.text}"`, 1);
}

// ── dismiss-layer: its own control, else Escape, else the control that opened it, else a click beside it ──
async function dismissLayer(action, ctx, view) {
  const layer = view.layer;
  if (!layer) return fail('no dialog or panel is open');
  const gone = (v) => !v.layer || v.layer.label !== layer.label || v.layer.kind !== layer.kind;
  let steps = 0;
  const control = (layer.dismiss || []).find(d => d.kind !== 'cancel');
  if (control && view.elements[control.i]) {
    const r = await ctx.click(view.elements[control.i]);
    if (r.ok) { steps += 1; if (gone(await until(ctx, gone, { tries: 5 }))) return done(`closed the ${layer.kind} with "${control.text}"`, steps); }
  }
  const esc = await ctx.press('Escape', null);
  if (esc.ok) { steps += 1; if (gone(await until(ctx, gone, { tries: 4 }))) return done(`closed the ${layer.kind} with Escape`, steps); }
  // the control that opened it often closes it too (a dropdown's own button)
  if (!layer.modal && layer.openedBy != null) {
    const v = await ctx.look();
    const opener = v.layer?.openedBy != null && !(v.layer.covers || []).includes(v.layer.openedBy) ? v.elements[v.layer.openedBy] : null;
    if (opener) { const r = await ctx.click(opener); if (r.ok) { steps += 1; if (gone(await until(ctx, gone, { tries: 4 }))) return done(`closed the ${layer.kind} with the control that opened it`, steps); } }
  }
  if (!layer.modal) {
    const v = await ctx.look();
    const inside = new Set(v.layer?.inside || []), covered = new Set(v.layer?.covers || []);
    const k = v.elements.findIndex((e, i) => e.kind === 'content' && /^h[1-6]$/.test(e.tag) && !inside.has(i) && !covered.has(i) && e.selector);
    if (k >= 0) { const r = await ctx.click(v.elements[k]); if (r.ok) { steps += 1; if (gone(await until(ctx, gone, { tries: 4 }))) return done(`closed the ${layer.kind} by clicking beside it`, steps); } }
  }
  return fail(`the ${layer.kind}${layer.label ? ` (${layer.label})` : ''} is still open after its own control, Escape, the control that opened it and a click beside it`, steps);
}

export async function runSkill(action, ctx, view) {
  switch (action.type) {
    case 'set-counter': return setCounter(action, ctx, view);
    case 'pick-date': case 'pick-date-range': return pickDates(action, ctx, view);
    case 'choose-option': return chooseOption(action, ctx, view);
    case 'dismiss-layer': return dismissLayer(action, ctx, view);
    default: return refuse(`unknown skill ${action.type}`);
  }
}
