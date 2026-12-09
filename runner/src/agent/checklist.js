// The run's checklist: the instruction as an ordered list of items, each with an explicit
// target, ticked only on EVIDENCE from the page. Pure: no browser, no model.
//
// An item: { id, text, check, state: 'open' | 'done' | 'failed', evidence, by, assumed }
//   check.type  value         { label, equals: '2' | ['3','5'] }   a counter, field or select reads this
//               checked       { label, equals: true | false }      a box / switch is on or off
//               dates         { dates: ['2026-11-26', …] }         the page shows these dates chosen
//               url-contains  { value }      url-changed {}       text-visible { value }
//               recorded      {}             a check step was recorded for it
//               judge         {}             only a look at the page can tell (the validate call)
// `evaluate` ticks what the observation proves and un-ticks what it now contradicts.
import { bestMatches, matchScore } from './observe.js';

const short = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const TYPES = new Set(['value', 'checked', 'dates', 'url-contains', 'url-changed', 'text-visible', 'recorded', 'judge']);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, '0');
// Words that ask for a check to be recorded. "check out" / "checkout" is a purchase, not a check.
const CHECK_OUT = /\bcheck[\s-]*out\b/gi;
const VERIFY = /\b(verify|verifies|make sure|ensure|expect|assert|check (that|if|whether)|confirm (that|the|it|its))\b/i;
const VERIFY_PHRASE = /\b(verify|make sure|ensure|expect|assert|check (that|if|whether)|confirm)\b[^,.;]{0,80}/i;
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// "nov 26" with no year means the next such date from today.
export function nextOccurrence(month, day, today = new Date()) {
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let d = new Date(base.getFullYear(), month - 1, day);
  if (d < base) d = new Date(base.getFullYear() + 1, month - 1, day);
  return isoOf(d);
}

// The model's answer to the goals question, made safe: declared fields only, bounded, dates
// with an assumed year resolved in code.
export function normaliseGoals(answer, { today = new Date(), instruction = '' } = {}) {
  const raw = Array.isArray(answer?.items) ? answer.items : [];
  const items = [];
  for (const r of raw.slice(0, 14)) {
    let text = short(r?.text, 160); if (!text) continue;
    const c = r.check && typeof r.check === 'object' ? r.check : {};
    // a check without its type is read from its shape (models leave the word out)
    const type = TYPES.has(c.type) ? c.type : Array.isArray(c.dates) ? 'dates' : typeof c.equals === 'boolean' && c.label ? 'checked' : c.label && c.equals != null ? 'value' : 'judge';
    const check = { type };
    let assumed = r.assumed ? short(r.assumed, 160) : null;
    if (type === 'value') { check.label = short(c.label, 80); check.equals = Array.isArray(c.equals) ? c.equals.slice(0, 8).map(v => short(v, 80)) : short(c.equals, 80); if (!check.label) check.type = 'judge'; }
    else if (type === 'checked') { check.label = short(c.label, 80); check.equals = c.equals !== false && String(c.equals).toLowerCase() !== 'false'; if (!check.label) check.type = 'judge'; }
    else if (type === 'dates') {
      const given = (Array.isArray(c.dates) ? c.dates : []).map(d => short(d, 10)).filter(d => ISO.test(d)).slice(0, 4);
      if (!given.length) check.type = 'judge';
      // the year counts as not given when it was said so, or when the instruction never wrote that year
      else if (c.year_assumed || r.year_assumed || given.some(d => !String(instruction).includes(d.slice(0, 4)) && d < isoOf(today))) {
        // each date moved to its next occurrence; a range stays in order
        let after = today;
        check.dates = given.map((d) => { const [, m, day] = d.split('-').map(Number); const out = nextOccurrence(m, day, after); const [y, mm, dd] = out.split('-').map(Number); after = new Date(y, mm - 1, dd); return out; });
        assumed = `No year was given: ${check.dates[0].slice(0, 4)} was assumed (the next such date${check.dates.length > 1 ? 's' : ''} from today).`;
        // the item's words must say the dates it is checked against, or the planner works on the old year
        given.forEach((d, k) => { if (check.dates[k] && d !== check.dates[k]) text = text.split(d).join(check.dates[k]); });
      } else check.dates = given;
    } else if (type === 'url-contains' || type === 'text-visible') { check.value = short(c.value, 200); if (!check.value) check.type = 'judge'; }
    items.push({ id: items.length + 1, text, check, state: 'open', evidence: null, by: null, assumed });
  }
  // An instruction that asks to check something wants a CHECK STEP in the saved test, not
  // only a look by the agent: without one the test passes whatever the page shows. When the
  // model wrote no "recorded" item for it, one is added (seen on real runs: "confirm the
  // total", "check that the thanks message appears" both ended with no check step).
  if (VERIFY.test(String(instruction).replace(CHECK_OUT, '')) && !items.some(i => i.check.type === 'recorded') && items.length < 14) {
    const asked = String(instruction).match(VERIFY_PHRASE);
    items.push({ id: items.length + 1, text: short(`A check step is recorded for: ${asked ? asked[0] : 'what the instruction asks to check'}`, 160), check: { type: 'recorded' }, state: 'open', evidence: null, by: null, assumed: null });
  }
  const questions = (Array.isArray(answer?.questions) ? answer.questions : []).map(q => short(q, 300)).filter(Boolean).slice(0, 3);
  return { items, questions };
}

const num = (v) => { const s = String(v ?? '').replace(/[^\d.-]/g, ''); return s !== '' && Number.isFinite(Number(s)) && /\d/.test(s) ? Number(s) : null; };
// Does what the page reads equal the target? Numbers compare as numbers ("09" = 9, "3 years" = 3).
export function sameValue(actual, target) {
  const a = String(actual ?? '').trim().toLowerCase(), t = String(target ?? '').trim().toLowerCase();
  if (a === t) return true;
  if (!a) return false;
  if (/^[\d.,:$€£%\s-]+$/.test(t) && !t.includes(':')) { const m = /^\D{0,3}(-?\d[\d.,]*)/.exec(a); return !!m && num(m[1]) === num(t) && num(t) != null; }
  const at = a.indexOf(t);      // as a whole word: "12:30" does not read "2:30"
  return at >= 0 && !/[\p{L}\p{N}]/u.test(a[at - 1] || ' ') && !/[\p{L}\p{N}]/u.test(a[at + t.length] || ' ');
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
// Whether a text shows this date, in the forms pages write dates.
export function showsDate(text, iso) {
  const s = String(text || '').toLowerCase(); const [y, m, d] = iso.split('-').map(Number);
  if (s.includes(iso)) return true;
  const mon = `${MONTHS[m - 1].slice(0, 3)}[a-z]*\\.?`;
  if (new RegExp(`\\b${mon},?\\s+0?${d}(st|nd|rd|th)?\\b`).test(s) || new RegExp(`\\b0?${d}(st|nd|rd|th)?\\s+(of\\s+)?${mon}`).test(s)) return true;
  return new RegExp(`\\b0?${m}/0?${d}/(${y}|${String(y).slice(2)})\\b`).test(s);
}

// What the observation says about one check: { status: 'met' | 'unmet' | 'unseen', evidence }.
export function inspect(check, view, { startUrl = '', actions = [], ordinal = 1 } = {}) {
  const els = view?.elements || [], ex = view?.extras || [];
  switch (check.type) {
    case 'value': {
      const targets = [].concat(check.equals);
      const named = /^\{\{[A-Z][A-Z0-9_]*\}\}$/.test(String(targets[0]));
      if (named) return actions.some(a => a.actionType === 'fill' && a.value === targets[0]) ? { status: 'met', evidence: `${targets[0]} was typed` } : { status: 'unseen', evidence: '' };
      // counters, selects and plain fields together: the best-fitting label wins whatever it is
      const pool = [
        ...(view?.widgets || []).filter(w => w.kind === 'counter' || w.kind === 'select').map(w => ({ labels: [w.label, `${w.within || ''} ${w.label}`], label: w.label, value: w.value })),
        ...els.map((e, i) => ({ e, x: ex[i] || {} })).filter(o => o.x.value != null && !o.x.widget).map(o => ({ labels: [o.e.text, o.x.group, o.e.aria_label, o.e.placeholder], label: o.e.text || o.x.group, value: o.x.value })),
      ];
      let found = bestMatches(pool, c => c.labels, check.label);
      // One thing shown as several counters under one heading (a time as hour and minute):
      // the target's numbers must be the counters' numbers, in order.
      const parts = (view?.widgets || []).filter(w => w.kind === 'counter' && w.within && matchScore(w.within, check.label) >= 2 && matchScore(w.label, check.label) < 2);
      if (parts.length > 1 && targets.length === 1 && !found.some(f => matchScore(f.label, check.label) >= 3)) {
        const want = String(targets[0]).match(/\d+/g) || [];
        const got = parts.map(p => num(p.value));
        const ok = want.length === parts.length && want.every((w, i) => Number(w) === got[i]);
        return { status: ok ? 'met' : 'unmet', weak: true, evidence: parts.map(p => `${p.label} reads ${p.value === '' ? 'nothing' : p.value}`).join(', ') };
      }
      // A control that shows its choice as its own text (a custom dropdown's button): it can tick, never un-tick.
      if (!found.length && targets.length === 1) {
        const shown = bestMatches(els.map((e, i) => ({ e, x: ex[i] || {} })).filter(o => o.e.kind !== 'content' && o.x.value == null && !o.x.widget && o.e.text && (o.x.group || o.x.label)), o => [o.x.group, o.x.label], check.label).find(o => sameValue(o.e.text, targets[0]) && o.e.text.length <= String(targets[0]).length + 12);
        if (shown) return { status: 'met', weak: true, evidence: `${shown.x.group || shown.x.label} shows ${shown.e.text}` };
      }
      // a label that says LESS than what is wanted ("Children" for "child age") may be another thing: it can tick, never un-tick
      const weak = found.length ? Math.max(...found[0].labels.map(l => matchScore(l, check.label))) < 2 : false;
      // a plain number read from the thing itself is beyond argument; a text target may be worded differently on the page
      // …and with a number it would be read as the wrong thing ("1 Room, 1 Guest" is not the Rooms counter): not read at all
      if (weak) return { status: 'unseen', evidence: '' };
      const strong = targets.every(t => /^-?\d+([.,]\d+)?$/.test(String(t).trim()));
      if (!found.length) return { status: 'unseen', evidence: '' };
      if (targets.length > 1) {
        const got = found.slice(0, targets.length);
        const ok = found.length >= targets.length && targets.every((t, i) => sameValue(got[i].value, t));
        return { status: ok ? 'met' : 'unmet', weak, strong, evidence: found.map(f => `${f.label} reads ${f.value === '' ? 'nothing' : f.value}`).join('; ') + (found.length < targets.length ? ` (${found.length} of ${targets.length} shown)` : '') };
      }
      const hit = found.find(f => sameValue(f.value, targets[0]));
      const f = hit || found[0];
      return { status: hit ? 'met' : 'unmet', weak, strong, evidence: `${f.label} reads ${f.value === '' ? 'nothing' : f.value}` };
    }
    case 'checked': {
      const boxes = els.map((e, i) => ({ e, x: ex[i] || {} })).map(o => ({ ...o, on: o.e.checked != null ? !!o.e.checked : /(^|, )(checked|pressed)/.test(o.x.state || '') ? true : /not checked/.test(o.x.state || '') ? false : null })).filter(o => o.on != null);
      const found = bestMatches(boxes, o => [o.e.text, o.x.group, o.e.aria_label], check.label);
      if (!found.length) return { status: 'unseen', evidence: '' };
      const f = found[0];
      return { status: f.on === check.equals ? 'met' : 'unmet', strong: true, evidence: `${f.e.text || check.label} is ${f.on ? 'on' : 'off'}` };
    }
    case 'dates': {
      const cal = (view?.widgets || []).find(w => w.kind === 'calendar');
      if (cal && cal.selected.length) { const ok = check.dates.every(d => cal.selected.includes(d)); if (ok) return { status: 'met', evidence: `the calendar shows ${check.dates.join(' and ')} selected` }; return { status: 'unmet', evidence: `the calendar shows ${cal.selected.join(', ')} selected` }; }
      const shown = els.map((e, i) => `${e.text || ''} ${(ex[i] || {}).value || ''}`).join(' | ');
      return check.dates.every(d => showsDate(shown, d)) ? { status: 'met', evidence: `the page shows ${check.dates.join(' and ')}` } : { status: 'unseen', evidence: '' };
    }
    case 'url-contains': return String(view?.url || '').includes(check.value) ? { status: 'met', evidence: `the address contains ${check.value}` } : { status: 'unseen', evidence: '' };
    case 'url-changed': { const a = String(view?.url || '').split('#')[0], b = String(startUrl).split('#')[0]; return a && b && a !== b ? { status: 'met', evidence: `the page is now ${short(a, 120)}` } : { status: 'unseen', evidence: '' }; }
    case 'recorded': { const n = actions.filter(a => /^assert-|^(spacing|visual)-check$/.test(a.actionType)).length; return n >= ordinal ? { status: 'met', evidence: 'the check was recorded' } : { status: 'unseen', evidence: '' }; }
    default: return { status: 'unseen', evidence: '' };
  }
}

// Ticks and un-ticks from one observation. `textVisible(text)` → Promise<bool> is the engine's
// own check. Returns true when anything changed. A reported ("failed") item is left alone.
export async function evaluate(items, view, ctx = {}) {
  let changed = false, ordinal = 0;
  for (const item of items) {
    if (item.check.type === 'recorded') ordinal += 1;
    if (item.state === 'failed') continue;
    let seen;
    if (item.check.type === 'text-visible') { let ok = false; try { ok = ctx.textVisible ? await ctx.textVisible(item.check.value) : false; } catch { ok = false; } seen = ok ? { status: 'met', evidence: `"${short(item.check.value, 80)}" is shown` } : { status: 'unseen', evidence: '' }; }
    else seen = inspect(item.check, view, { ...ctx, ordinal });
    item.seen = seen.status === 'unseen' ? (item.seen || null) : seen;
    // Reopened by the person: the page does not tick it back by itself (only a new check step does, for a check item).
    if (item.reopened && seen.status === 'met' && !(item.check.type === 'recorded' && checkSteps(ctx.actions || []) > item.reopened.checks)) continue;
    if (item.reopened && seen.status === 'met') delete item.reopened;
    if (seen.status === 'met' && (item.state !== 'done' || item.evidence !== seen.evidence)) { item.state = 'done'; item.evidence = seen.evidence; item.by = 'page'; changed = true; }
    else if (seen.status === 'unmet' && item.state === 'done' && item.by === 'page' && !seen.weak) { item.state = 'open'; item.evidence = `${seen.evidence} (it was done before)`; changed = true; }
    else if (seen.status === 'unmet' && item.state === 'open' && item.evidence !== seen.evidence) { item.evidence = seen.evidence; changed = true; }
  }
  return changed;
}

// How many check steps a recording holds (what a 'recorded' item counts).
export const checkSteps = (actions) => (actions || []).filter(a => /^assert-|^(spacing|visual)-check$/.test(a.actionType)).length;

// After steps were taken out of the recording: a 'recorded' item ticked by its check step is
// open again when there are no longer enough check steps for it. → whether anything changed.
export function recount(items, actions) {
  let changed = false, ordinal = 0;
  const n = checkSteps(actions);
  for (const item of items) {
    if (item.check.type !== 'recorded') continue;
    ordinal += 1;
    if (item.state === 'done' && item.by === 'page' && n < ordinal) { item.state = 'open'; item.evidence = 'its check step was taken out of the test'; item.by = null; changed = true; }
  }
  return changed;
}

export const firstOpen = (items) => items.find(i => i.state === 'open') || null;
export const mayFinish = (items) => items.every(i => i.state !== 'open');
// What is shown to the person (events) and to the planner.
export const forEvent = (items) => items.map(i => ({ id: i.id, text: i.text, state: i.state, evidence: i.evidence || null, assumed: i.assumed || null }));
export function forPlanner(items) {
  return items.map(i => ({ id: i.id, text: i.text, state: i.state, ...(i.state === 'open' && (i.check.type === 'judge' || !i.seen || !i.seen.strong) ? { unread: true } : {}), ...(i.check.type !== 'judge' ? { target: i.check.equals ?? i.check.dates ?? i.check.value ?? null } : {}), ...(i.evidence ? { evidence: i.evidence } : {}), ...(i.assumed ? { assumed: i.assumed } : {}) }));
}
