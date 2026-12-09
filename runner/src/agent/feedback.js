// What the planner is told about its last action: whether it worked (the engine's own reason
// when it did not) and what changed on the page, computed from two observations. Pure.

const short = (v, n = 60) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const q = (v) => `"${short(v, 40)}"`;

// The telling part of an engine / Playwright error: the first line, and what was in the way
// when the log says so ("<div …> intercepts pointer events").
export function engineReason(error) {
  const lines = String(error || '').replace(/\u001b\[[0-9;]*m/g, '').split('\n').map(l => l.trim()).filter(Boolean);
  if (!lines.length) return '';
  const first = short(lines[0].replace(/^(page|locator|browserContext|browser|elementHandle)\.[a-zA-Z]+: /, ''), 200);
  const cover = lines.map(l => /-?\s*(<.{1,160}?>.*?)\s+intercepts pointer events/.exec(l)).find(Boolean);
  if (cover) return `the element is covered by ${short(cover[1], 120)}, which takes the click`;
  const why = lines.find(l => /element is not (visible|enabled|stable|editable)|outside of the viewport|not attached|detached|did not match any option/.test(l));
  return why && !first.includes(why) ? `${first} (${short(why.replace(/^-\s*/, ''), 120)})` : first;
}

const nameOf = (e, x) => short(e.text || x?.group || e.aria_label || e.placeholder || e.name || e.tag, 40);
const keyOf = (e) => (e.selectors && e.selectors[0]) || e.selector || `${e.tag}|${e.text}`;
const widgetKeys = (view) => { const seen = {}; return (view?.widgets || []).map((w) => { const base = `${w.kind}|${w.label || ''}`; seen[base] = (seen[base] || 0) + 1; return [`${base}|${seen[base]}`, w]; }); };
const widgetName = (w) => `${w.kind === 'list' ? 'list of options' : w.kind}${w.label ? ` ${q(w.label)}` : ''}`;

// → { changed, lines }: values and states that changed, what appeared and went, the address,
// an opened or closed layer. Short on purpose (at most `max` lines).
export function diffViews(before, after, { max = 8 } = {}) {
  const lines = [];
  if (!before || !after) return { changed: true, lines };
  if (before.url !== after.url) lines.push(`the address changed to ${short(after.url, 140)}`);
  const lb = before.layer, la = after.layer;
  if (!lb && la) lines.push(`a ${la.kind} opened${la.label ? ` (${short(la.label, 50)})` : ''}`);
  else if (lb && !la) lines.push(`the ${lb.kind}${lb.label ? ` (${short(lb.label, 50)})` : ''} closed`);
  else if (lb && la && lb.label !== la.label) lines.push(`the open ${la.kind} is now ${short(la.label, 50) || 'another one'}`);
  const wb = new Map(widgetKeys(before)), wa = new Map(widgetKeys(after));
  for (const [k, w] of wa) {
    const o = wb.get(k);
    if (!o) { lines.push(`appeared: ${widgetName(w)}${w.kind === 'list' ? ` with ${w.total} option${w.total === 1 ? '' : 's'}` : w.value != null ? ` (reads ${w.value === '' ? 'nothing' : w.value})` : ''}`); continue; }
    if (w.kind === 'counter' || w.kind === 'select') { if (o.value !== w.value) lines.push(`${widgetName(w)}: ${o.value === '' ? 'empty' : o.value} → ${w.value === '' ? 'empty' : w.value}`); }
    else if (w.kind === 'calendar') {
      if (o.months.join() !== w.months.join()) lines.push(`the calendar now shows ${w.months.join(', ')}`);
      if (o.selected.join() !== w.selected.join()) lines.push(`the calendar's selected days: ${w.selected.join(', ') || 'none'}`);
    } else if (w.kind === 'list') {
      const sel = (x) => x.options.filter(p => p.selected).map(p => p.text).join(', ');
      if (o.total !== w.total || o.options.map(p => p.text).join('|') !== w.options.map(p => p.text).join('|')) lines.push(`the ${widgetName(w)} changed (${w.total} options)`);
      else if (sel(o) !== sel(w)) lines.push(`${widgetName(w)}: selected ${sel(w) || 'nothing'}`);
    }
  }
  for (const [k, w] of wb) if (!wa.has(k)) lines.push(`gone: ${widgetName(w)}`);
  // plain elements (the parts of a widget are covered above)
  const index = (view) => { const m = new Map(); (view.elements || []).forEach((e, i) => { const x = (view.extras || [])[i] || {}; if (!x.widget || x.part === 'value') m.set(keyOf(e), { e, x }); }); return m; };
  const eb = index(before), ea = index(after);
  const came = [], went = [];
  for (const [k, { e, x }] of ea) {
    const o = eb.get(k);
    if (!o) { if (!x.widget) came.push(nameOf(e, x)); continue; }
    if (x.widget) continue;
    if ((o.x.value ?? null) !== (x.value ?? null)) lines.push(`${q(nameOf(e, x))} now reads ${x.value === '' ? 'nothing' : q(x.value)}`);
    if ((o.x.state || '') !== (x.state || '') || o.e.checked !== e.checked) lines.push(`${q(nameOf(e, x))} is now ${[e.checked === true ? 'ticked' : e.checked === false ? 'not ticked' : '', x.state || ''].filter(Boolean).join(', ') || 'in its plain state'}`);
    if (o.e.text !== e.text && e.text && !(e.kind === 'content' && e.text.length > 30)) lines.push(`${q(o.e.text)} now says ${q(e.text)}`);
    if (!!o.x.covered !== !!x.covered) lines.push(`${q(nameOf(e, x))} is ${x.covered ? 'now covered' : 'no longer covered'}`);
  }
  for (const [k, { e, x }] of eb) if (!ea.has(k) && !x.widget) went.push(nameOf(e, x));
  // the same name going and coming is the same thing found by another selector: not a change
  for (const name of [...came]) { const k = went.indexOf(name); if (k >= 0) { went.splice(k, 1); came.splice(came.indexOf(name), 1); } }
  const some = (list) => `${list.slice(0, 5).map(q).join(', ')}${list.length > 5 ? ` and ${list.length - 5} more` : ''}`;
  if (came.length) lines.push(`appeared: ${some(came)}`);
  if (went.length) lines.push(`gone: ${some(went)}`);
  if (!lines.length && (before.scroll?.y ?? 0) !== (after.scroll?.y ?? 0)) lines.push('the page scrolled');
  return { changed: lines.length > 0, lines: lines.length > max ? [...lines.slice(0, max), `(${lines.length - max} more changes)`] : lines };
}

// The RESULT text. `outcome`: 'ok' | 'failed' | 'refused' | 'no-effect'.
export function describeResult({ what, outcome, reason = '', diff = null, note = '' }) {
  const head = outcome === 'ok' ? `${what}: succeeded.` : outcome === 'refused' ? `${what}: REFUSED by the engine, nothing was done. ${reason}` : outcome === 'no-effect' ? `${what}: carried out, but it had no visible effect and was not recorded. ${reason}` : `${what}: FAILED, nothing was recorded. ${reason}`;
  const changes = diff ? (diff.lines.length ? `What changed: ${diff.lines.join('; ')}.` : 'Nothing changed on the page.') : '';
  return [head.trim(), note, changes].filter(Boolean).join(' ').slice(0, 1500);
}
