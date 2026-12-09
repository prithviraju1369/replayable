// What the page is showing, with its STATE: for every element of the list the planner picks
// from, the value it holds, whether it is ticked / open / selected / disabled, the label of
// the group it sits in and its place in a list; and the composite widgets that are on the
// page (a counter, a calendar, a list of options, an open panel that covers other things).
//
// Everything is found by STRUCTURE, never by site: no test id, class name or wording of any
// particular product appears here. `pageObserve` runs inside the page, next to the
// extension's bundle (which is not edited): the element list still comes from
// `__qaExt.listElements()`, in the same evaluation, so the two always describe one moment.
//
//   look(browser)  → { elements, extras, widgets, layer, url, title }
//     elements  the bundle's list, untouched (index, tag, text, selectors …)
//     extras    one entry per element: { value?, state?, group?, role?, pos?, widget?, part?, date?, covered? }
//     widgets   [{ id, kind: 'counter' | 'calendar' | 'list' | 'select', … }]
//     layer     the open dialog / dropdown / popover, or null: { kind, modal, label, dismiss, inside, covers }
//
// Private values: a password field's value is never read here, and the caller (guide.js)
// removes the value of any field that received a private value and scrubs every text.

/* eslint-disable no-undef */
// Runs IN THE PAGE. Self-contained: it is sent as text.
export function pageObserve(list) {
  const CAP = 80;
  const clip = (v, n = CAP) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
  const vis = (el) => { if (!el || !el.getBoundingClientRect) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
  const attr = (el, n) => (el.getAttribute && el.getAttribute(n)) || '';
  const roleOf = (el) => attr(el, 'role').toLowerCase();
  const tagOf = (el) => el.tagName.toLowerCase();
  const text = (el) => clip(el.innerText ?? el.textContent ?? '', 200);

  // ── find the node behind each listed element (the bundle gives selectors, not nodes) ──
  const deepAll = (root, css) => { const out = []; const walk = (r) => { try { out.push(...r.querySelectorAll(css)); } catch { return; } for (const el of r.querySelectorAll('*')) if (el.shadowRoot) walk(el.shadowRoot); }; walk(root); return out; };
  function nodesFor(selector) {
    const s = String(selector || '').trim();
    if (!s || s.startsWith('text=')) return [];
    try {
      if (s.includes(' >> ')) {
        let roots = [document];
        const parts = s.split(' >> ').map(p => p.trim());
        for (let i = 0; i < parts.length; i++) {
          if (/^\d+$/.test(parts[i])) { roots = roots.slice(Number(parts[i]), Number(parts[i]) + 1); continue; }
          const found = roots.flatMap(r => [...(r.shadowRoot || r).querySelectorAll(parts[i])]);
          roots = found;
        }
        return roots;
      }
      if (s.startsWith('/') || s.startsWith('(/') || s.startsWith('xpath=')) {
        const r = document.evaluate(s.replace(/^xpath=/, ''), document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
        const out = []; for (let i = 0; i < r.snapshotLength; i++) out.push(r.snapshotItem(i)); return out;
      }
      const flat = [...document.querySelectorAll(s)];
      return flat.length ? flat : deepAll(document, s);
    } catch { return []; }
  }
  const nodes = list.map((e) => {
    for (const sel of (Array.isArray(e.selectors) && e.selectors.length ? e.selectors : [e.selector])) {
      const found = nodesFor(sel).filter(n => n.nodeType === 1 && tagOf(n) === e.tag);
      if (found.length === 1) return found[0];
    }
    return null;
  });
  const indexOf = new Map(); nodes.forEach((n, i) => { if (n && !indexOf.has(n)) indexOf.set(n, i); });
  const isControl = (i) => list[i] && list[i].kind !== 'content' && list[i].kind !== 'drop-target';
  const listedIn = (root) => { const out = []; nodes.forEach((n, i) => { if (n && n !== root && root.contains(n)) out.push(i); }); return out; };
  const extras = list.map(() => ({}));

  // ── names and groups ──
  const byIds = (ids) => clip(String(ids || '').split(/\s+/).map(id => document.getElementById(id)).filter(Boolean).map(n => n.innerText || n.textContent || '').join(' '));
  function explicitName(el) {
    return clip(attr(el, 'aria-label') || byIds(attr(el, 'aria-labelledby')) || '');
  }
  function fieldName(el) {
    const own = explicitName(el); if (own) return own;
    if (el.id) { const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (l) return clip(l.innerText); }
    const wrap = el.closest && el.closest('label'); if (wrap) return clip(wrap.innerText);
    return clip(attr(el, 'title') || attr(el, 'placeholder') || attr(el, 'name') || '');
  }
  const LABELLED_ROLES = new Set(['group', 'radiogroup', 'region', 'dialog', 'alertdialog', 'listbox', 'toolbar', 'tabpanel', 'form', 'menu', 'grid', 'tablist']);
  const LABELLED_TAGS = new Set(['fieldset', 'dialog', 'section', 'form', 'nav', 'aside', 'table', 'details']);
  function containerName(a) {
    const t = tagOf(a);
    if (t === 'fieldset') { const lg = a.querySelector(':scope > legend'); if (lg) return clip(lg.innerText, 60); }
    if (t === 'details') { const sm = a.querySelector(':scope > summary'); if (sm) return clip(sm.innerText, 60); }
    if (t === 'table') { const cp = a.querySelector(':scope > caption'); if (cp && cp.innerText.trim()) return clip(cp.innerText, 60); }
    if (LABELLED_ROLES.has(roleOf(a)) || LABELLED_TAGS.has(t)) { const n = explicitName(a); if (n) return clip(n, 60); }
    return '';
  }
  const hasOwnText = (n) => { for (const c of n.childNodes) if (c.nodeType === 3 && c.textContent.trim()) return true; return false; };
  const ownText = (n) => clip([...n.childNodes].filter(c => c.nodeType === 3).map(c => c.textContent).join(' '), 60);
  const INTERACTIVE = 'button, a[href], input, select, textarea, summary, [role="button"], [role="option"], [role="gridcell"], [role="switch"], [role="checkbox"], [role="tab"], [role="spinbutton"], [role="slider"]';
  // The caption of the row / card an element sits in: the nearest short text before it that is not a control.
  function rowCaption(el, stopAt = 3) {
    let a = el.parentElement;
    for (let depth = 0; a && a !== document.body && depth < stopAt; depth++, a = a.parentElement) {
      if ((a.innerText || '').length > 160) break;
      let controls = 0; try { controls = [...a.querySelectorAll(INTERACTIVE)].filter(vis).length; } catch { controls = 0; }
      if (controls > 4) break;
      const walker = document.createTreeWalker(a, NodeFilter.SHOW_ELEMENT);
      let best = '';
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (n === el || n.contains(el)) { if (n === el) break; continue; }
        if (el.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING) break;
        if (!hasOwnText(n) || !vis(n)) continue;
        let inControl = false; try { inControl = !!n.closest(INTERACTIVE); } catch { inControl = false; }
        if (inControl) continue;
        const t = ownText(n);
        if (t.length >= 2 && t.length <= 48 && /\p{L}/u.test(t)) { best = t; if (/^(label|legend|h[1-6]|dt|th)$/.test(tagOf(n))) break; }
      }
      if (best) return best.replace(/[:：]\s*$/, '');
    }
    return '';
  }
  function groupOf(el) {
    // table cell → its column header
    const cell = el.closest && el.closest('td, th');
    let found = '';
    for (let a = el.parentElement, depth = 0; a && a !== document.body && depth < 10 && !found; depth++, a = a.parentElement) found = containerName(a);
    const row = rowCaption(el);
    if (row && found && row !== found) {
      // the nearer one wins; a labelled container far above adds little when a row caption is right there
      return clip(row, 60);
    }
    if (row || found) return clip(row || found, 60);
    if (cell) {
      const table = cell.closest('table'); const idx = cell.cellIndex;
      const th = table && table.querySelector(`thead tr th:nth-child(${idx + 1})`);
      if (th && th.innerText.trim()) return clip(th.innerText, 60);
    }
    return '';
  }

  // ── per element: value, state, role ──
  const ROLE_WORDS = { switch: 'switch', tab: 'tab', option: 'option', menuitem: 'menu item', combobox: 'combo box', slider: 'slider', spinbutton: 'number box', checkbox: 'checkbox', radio: 'radio', gridcell: 'cell', link: 'link' };
  nodes.forEach((el, i) => {
    if (!el) return;
    const x = extras[i]; const t = tagOf(el); const type = attr(el, 'type').toLowerCase(); const role = roleOf(el);
    const states = [];
    if (t === 'input' || t === 'textarea') {
      if (!['password', 'checkbox', 'radio', 'file', 'hidden', 'submit', 'button', 'image', 'reset'].includes(type) && !list[i].secret_name) { const v = clip(el.value); if (v) x.value = v; else if (!list[i].kind) x.value = ''; }
      if (el.required || attr(el, 'aria-required') === 'true') states.push('required');
      if (el.readOnly) states.push('read-only');
    } else if (t === 'select') {
      const o = el.selectedOptions && el.selectedOptions[0]; x.value = clip(o ? o.textContent : '');
    } else if (el.isContentEditable) { x.value = clip(el.innerText); }
    const now = attr(el, 'aria-valuetext') || attr(el, 'aria-valuenow');
    if (now && x.value == null) x.value = clip(now);
    const ac = attr(el, 'aria-checked'); if (ac === 'true') states.push('checked'); else if (ac === 'false' && (role === 'switch' || role === 'checkbox' || role === 'radio' || role === 'menuitemcheckbox')) states.push('not checked'); else if (ac === 'mixed') states.push('partly checked');
    const ex = t === 'summary' && el.parentElement && tagOf(el.parentElement) === 'details' ? String(el.parentElement.open) : attr(el, 'aria-expanded');
    if (ex === 'true') states.push('expanded'); else if (ex === 'false') states.push('collapsed');
    if (attr(el, 'aria-selected') === 'true') states.push('selected');
    if (attr(el, 'aria-pressed') === 'true') states.push('pressed');
    if (attr(el, 'aria-current') && attr(el, 'aria-current') !== 'false') states.push('current');
    if (el.disabled || attr(el, 'aria-disabled') === 'true') states.push('disabled');
    const shut = t !== 'summary' && el.closest && el.closest('details:not([open])'); if (shut) states.push('hidden until its section is opened');
    if (attr(el, 'aria-invalid') === 'true' || (el.validity && el.value && !el.validity.valid)) states.push('invalid');
    if (states.length) x.state = states.join(', ');
    if (ROLE_WORDS[role]) x.role = ROLE_WORDS[role]; else if (attr(el, 'aria-haspopup') && attr(el, 'aria-haspopup') !== 'false') x.role = 'opens a list or panel';
    // the name given to the control when it is not its text (a dropdown's button labelled "Size" that shows "M")
    if (isControl(i) && t !== 'input' && t !== 'select' && t !== 'textarea') { const nm = explicitName(el); if (nm && nm !== clip(list[i].text)) x.label = clip(nm, 50); }
    if (isControl(i) || t === 'li' || t === 'td') { const g = groupOf(el); if (g && g !== clip(list[i].text, 60)) x.group = g; }
  });

  // Controls that share a name ("Add to cart" on every card) are told apart by the card each
  // sits in: the largest ancestor that holds no other control of that name, named by its
  // first short text and, when it has one, a short text with a number (a price, a size).
  const sameName = new Map();
  nodes.forEach((el, i) => { if (el && isControl(i) && list[i].text) { const k = `${list[i].tag}|${list[i].text}`; if (!sameName.has(k)) sameName.set(k, []); sameName.get(k).push(i); } });
  for (const twins of sameName.values()) {
    if (twins.length < 2 || twins.length > 60) continue;
    for (const i of twins) {
      if (extras[i].group || extras[i].widget) continue;
      const el = nodes[i];
      let card = el.parentElement;
      while (card && card.parentElement && card.parentElement !== document.body && !twins.some(k => k !== i && card.parentElement.contains(nodes[k]))) card = card.parentElement;
      if (!card || card === document.body || twins.some(k => k !== i && card.contains(nodes[k]))) continue;
      let title = '', figure = '';
      for (const n of card.querySelectorAll('*')) {
        if (n === el || n.contains(el) || el.contains(n) || !hasOwnText(n) || !vis(n)) continue;
        const t = ownText(n);
        if (!title && t.length >= 2 && t.length <= 60 && /\p{L}/u.test(t) && t !== list[i].text) title = t;
        else if (!figure && t.length <= 14 && /\d/.test(t)) figure = t;
        if (title && figure) break;
      }
      if (title) extras[i].group = clip(figure ? `${title} · ${figure}` : title, 60);
    }
  }

  const widgets = [];
  const add = (w) => { w.id = `${w.kind}:${widgets.filter(v => v.kind === w.kind).length + 1}`; widgets.push(w); return w; };
  const mark = (i, w, part, more = {}) => { if (i == null || !extras[i]) return; Object.assign(extras[i], { widget: w.id, part }, more); };

  // ── counters ──
  const INC = /\b(add|plus|increase|increment|more|up|raise|later|higher|next)\b/i, DEC = /\b(remove|minus|decrease|decrement|less|fewer|down|lower|earlier|reduce|subtract|previous)\b/i;
  const INC_GLYPH = /^[\s]*[+＋▲▴↑⌃˄]+[\s]*$/, DEC_GLYPH = /^[\s]*[-−–—▼▾↓⌄˅]+[\s]*$/;
  const cueOf = (el) => {
    const name = `${el.innerText || ''} ${attr(el, 'aria-label')} ${attr(el, 'title')}`;
    const cls = `${typeof el.className === 'string' ? el.className : ''} ${attr(el, 'data-action')} ${attr(el, 'name')} ${el.id || ''}`.replace(/[-_]/g, ' ');
    const visible = (el.innerText || '').trim();
    if (INC_GLYPH.test(visible)) return 1; if (DEC_GLYPH.test(visible)) return -1;
    const inc = INC.test(name), dec = DEC.test(name);
    if (inc && !dec) return 1; if (dec && !inc) return -1;
    if (/\b(plus|inc|increment|incr|add|up)\b/i.test(cls) && !/\b(minus|dec|decrement|decr|remove|down|sub)\b/i.test(cls)) return 1;
    if (/\b(minus|dec|decrement|decr|remove|down|sub)\b/i.test(cls)) return -1;
    return 0;
  };
  const VALUE_TEXT = /^\D{0,3}\d[\d.,:]*\s?\D{0,6}$/;
  const isClickable = (i) => { const el = nodes[i]; if (!el || !isControl(i)) return false; const t = tagOf(el); return t === 'button' || roleOf(el) === 'button' || (t === 'a') || (t === 'input' && ['button', 'submit'].includes(attr(el, 'type'))); };
  const disabled = (el) => !!el && (el.disabled || attr(el, 'aria-disabled') === 'true');
  const numberBox = (el) => !!el && ((tagOf(el) === 'input' && attr(el, 'type') === 'number') || roleOf(el) === 'spinbutton');
  const counters = new Map();        // holder node (value element or the pair's container) → widget
  // A short text inside the container that is not a control and not the value: the row's own caption.
  function captionInside(c, first) {
    let best = '';
    for (const n of c.querySelectorAll('*')) {
      if (n === first || n.contains(first)) continue;
      if (first.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING) break;
      if (!hasOwnText(n) || !vis(n)) continue;
      let inControl = false; try { inControl = !!n.closest(INTERACTIVE); } catch { inControl = false; }
      const t = ownText(n);
      if (!inControl && t.length >= 2 && t.length <= 48 && /\p{L}/u.test(t)) best = t;
    }
    return best.replace(/[:：]\s*$/, '');
  }
  function counterLabel(valueEl, container, first) {
    return (valueEl && fieldName(valueEl)) || (container && (containerName(container) || captionInside(container, first) || rowCaption(first, 4))) || (container && groupOf(container)) || '';
  }
  // (1) a value between a "less" and a "more" control in one small container
  const seenPairs = new Set();
  nodes.forEach((el, i) => {
    if (!isClickable(i)) return;
    for (let c = el.parentElement, depth = 0; c && c !== document.body && depth < 2; depth++, c = c.parentElement) {
      if (seenPairs.has(c)) return;
      const inside = listedIn(c).filter(isControl);
      const buttons = inside.filter(isClickable);
      const others = inside.filter(k => !isClickable(k));
      if (buttons.length !== 2 || others.length > 1) continue;
      const [a, b] = buttons.map(k => nodes[k]);
      const box = others.length ? nodes[others[0]] : null;
      if (box && !numberBox(box) && !(tagOf(box) === 'input' && ['text', 'tel', ''].includes(attr(box, 'type')))) continue;
      // the text between the two buttons
      let between = '';
      try { const r = document.createRange(); r.setStartAfter(a); r.setEndBefore(b); between = clip(r.toString(), 40); } catch { between = ''; }
      let valueEl = box || c.querySelector('[role="spinbutton"], [aria-valuenow], output');
      if (valueEl && !(a.compareDocumentPosition(valueEl) & Node.DOCUMENT_POSITION_FOLLOWING && b.compareDocumentPosition(valueEl) & Node.DOCUMENT_POSITION_PRECEDING) && !box) valueEl = null;
      const raw = box ? String(box.value ?? '') : valueEl ? clip(attr(valueEl, 'aria-valuenow') || valueEl.innerText || valueEl.value || '', 40) : between;
      if (raw && !VALUE_TEXT.test(raw)) continue;
      const ca = cueOf(a), cb = cueOf(b);
      if (!ca && !cb && !(raw && !box && (a.innerText || '').trim().length <= 2 && (b.innerText || '').trim().length <= 2)) continue;
      if (ca && ca === cb) continue;
      seenPairs.add(c);
      const decFirst = ca ? ca < 0 : cb ? cb > 0 : true;
      const dec = decFirst ? buttons[0] : buttons[1], inc = decFirst ? buttons[1] : buttons[0];
      const w = add({ kind: 'counter', label: clip(counterLabel(valueEl, c, a), 60), value: clip(raw, 20), dec, inc, input: box ? others[0] : null,
        ...(disabled(nodes[dec]) ? { decDisabled: true } : {}), ...(disabled(nodes[inc]) ? { incDisabled: true } : {}) });
      const src = valueEl || box;
      if (src) { for (const [k, n] of [['min', 'aria-valuemin'], ['max', 'aria-valuemax']]) { const v = attr(src, n) || attr(src, k); if (v !== '') w[k] = v; } }
      w.mode = box && tagOf(box) === 'input' && attr(box, 'type') === 'number' && !box.readOnly && !box.disabled ? 'fill' : 'buttons';
      for (let up = c.parentElement, d = 0; up && up !== document.body && d < 5 && !w.within; d++, up = up.parentElement) { const n = containerName(up); if (n && n !== w.label) w.within = n; }
      counters.set(valueEl || c, w); if (box) counters.set(box, w);
      mark(dec, w, 'decrease', { value: w.value, ...(w.label ? { group: w.label } : {}) }); mark(inc, w, 'increase', { value: w.value, ...(w.label ? { group: w.label } : {}) });
      if (box) mark(others[0], w, 'value');
      return;
    }
  });
  // (2) number boxes, spinbuttons and sliders that stand alone
  nodes.forEach((el, i) => {
    if (!el || counters.has(el)) return;
    const t = tagOf(el), type = attr(el, 'type'), role = roleOf(el);
    const slider = (t === 'input' && type === 'range') || role === 'slider';
    if (!slider && !numberBox(el)) return;
    const value = clip(t === 'input' ? el.value : (attr(el, 'aria-valuenow') || el.innerText), 20);
    const w = add({ kind: 'counter', label: clip(fieldName(el) || groupOf(el), 60), value, dec: null, inc: null, input: i,
      mode: t === 'input' && type === 'number' && !el.readOnly && !el.disabled ? 'fill' : 'keys', ...(slider ? { slider: true } : {}) });
    for (const [k, n] of [['min', 'aria-valuemin'], ['max', 'aria-valuemax'], ['step', 'step']]) { const v = attr(el, n) || attr(el, k); if (v !== '') w[k] = v; }
    counters.set(el, w); mark(i, w, 'value');
  });

  // ── calendars ──
  const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const MONTH_RE = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b\.?/i;
  const monthIndex = (word) => MONTH_NAMES.findIndex(m => m.startsWith(String(word).toLowerCase().slice(0, 3)));
  const pad = (n) => String(n).padStart(2, '0');
  function parseFullDate(s) {
    const str = String(s || '');
    let m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(str); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    const mon = MONTH_RE.exec(str); const year = /\b(19|20)\d{2}\b/.exec(str);
    if (!mon || !year) return null;
    const rest = str.replace(year[0], ' ');
    const day = /\b(\d{1,2})(?:st|nd|rd|th)?\b/.exec(rest);
    if (!day || Number(day[1]) < 1 || Number(day[1]) > 31) return null;
    return `${year[0]}-${pad(monthIndex(mon[1]) + 1)}-${pad(Number(day[1]))}`;
  }
  function monthsIn(s) {
    const out = []; const re = new RegExp(`${MONTH_RE.source}\\s*,?\\s*((?:19|20)\\d{2})`, 'gi');
    for (let m = re.exec(String(s || '')); m; m = re.exec(String(s || ''))) out.push(`${m[2]}-${pad(monthIndex(m[1]) + 1)}`);
    const iso = /\b((?:19|20)\d{2})[-/.](\d{1,2})\b(?![-/.]\d)/.exec(String(s || '')); if (!out.length && iso) out.push(`${iso[1]}-${pad(Number(iso[2]))}`);
    return out;
  }
  const dayInfo = nodes.map((el, i) => {
    if (!el) return null;
    const own = (el.innerText || '').trim();
    const full = parseFullDate(attr(el, 'data-date')) || parseFullDate(attr(el, 'datetime')) || parseFullDate(attr(el, 'aria-label')) || parseFullDate(attr(el, 'title')) || (el.parentElement && tagOf(el.parentElement) === 'td' ? parseFullDate(attr(el.parentElement, 'data-date') || attr(el.parentElement, 'aria-label')) : null);
    const num = /^\d{1,2}$/.test(own) && Number(own) >= 1 && Number(own) <= 31 ? Number(own) : null;
    if (!full && num == null) return null;
    if (!isControl(i) && tagOf(el) !== 'td') return null;
    return { i, el, full, num };
  });
  const dayCells = dayInfo.filter(Boolean).filter((d, _, all) => !all.some(o => o && o !== d && d.el !== o.el && d.el.contains(o.el)));
  const assigned = new Set(); const grids = [];
  for (const d of dayCells) {
    if (assigned.has(d.i)) continue;
    let g = d.el.parentElement, members = [];
    for (let depth = 0; g && g !== document.body && depth < 6; depth++, g = g.parentElement) { members = dayCells.filter(x => g.contains(x.el)); if (members.length >= 20) break; }
    if (!g || g === document.body || members.length < 20 || members.length > 45) continue;
    members.forEach(x => assigned.add(x.i)); grids.push({ root: g, cells: members });
  }
  const isSelected = (el) => { const cell = el.closest('td') || el; const cls = `${typeof el.className === 'string' ? el.className : ''} ${typeof cell.className === 'string' ? cell.className : ''}`; return attr(el, 'aria-selected') === 'true' || attr(el, 'aria-pressed') === 'true' || attr(cell, 'aria-selected') === 'true' || /(^|[\s_-])(selected|sel|active|range-start|range-end|start|end|checked|picked)([\s_-]|$)/i.test(cls); };
  if (grids.length) {
    // grids that sit together are one calendar (a two-month view)
    const calendars = [];
    for (const g of grids) {
      const home = calendars.find(c => { let a = g.root; for (let d = 0; a && d < 4; d++, a = a.parentElement) if (a.contains(c.grids[0].root)) return true; return false; });
      if (home) home.grids.push(g); else calendars.push({ grids: [g] });
    }
    for (const cal of calendars) {
      let root = cal.grids[0].root;
      while (root.parentElement && root.parentElement !== document.body && !cal.grids.every(g => root.contains(g.root))) root = root.parentElement;
      const dayIdx = new Set(cal.grids.flatMap(g => g.cells.map(c => c.i)));
      // widen to take in the month captions and the previous / next controls
      let navs = [];
      for (let depth = 0; depth < 4; depth++) {
        navs = listedIn(root).filter(k => isClickable(k) && !dayIdx.has(k));
        if (navs.length >= 2 || !root.parentElement || root.parentElement === document.body) break;
        if ((root.parentElement.innerText || '').length > 1500) break;
        root = root.parentElement;
      }
      const NEXT = /next|forward|later|following|›|»|→|>|chevron-?right|arrow-?right/i, PREV = /prev|previous|back|earlier|‹|«|←|<|chevron-?left|arrow-?left/i;
      const navName = (k) => `${nodes[k].innerText || ''} ${attr(nodes[k], 'aria-label')} ${attr(nodes[k], 'title')} ${typeof nodes[k].className === 'string' ? nodes[k].className : ''} ${nodes[k].id || ''}`;
      let next = navs.find(k => NEXT.test(navName(k)) && !PREV.test(navName(k))), prev = navs.find(k => PREV.test(navName(k)) && !NEXT.test(navName(k)));
      const days = {}; const months = []; const selected = [];
      cal.grids.forEach((g, gi) => {
        let month = null;
        const fulls = g.cells.filter(c => c.full);
        if (fulls.length >= g.cells.length / 2) {
          const count = {}; for (const c of fulls) count[c.full.slice(0, 7)] = (count[c.full.slice(0, 7)] || 0) + 1;
          month = Object.entries(count).sort((p, q) => q[1] - p[1])[0][0];
          for (const c of g.cells) if (c.full) { c.iso = c.full; }
        } else {
          // the caption: on the grid itself, or the nearest text around it that names a month and a year
          let found = monthsIn(`${attr(g.root, 'aria-label')} ${(g.root.querySelector('caption') || {}).innerText || ''}`);
          for (let a = g.root.parentElement, d = 0; !found.length && a && d < 4; d++, a = a.parentElement) {
            const clone = a.cloneNode(true); for (const dead of clone.querySelectorAll('button, td, [role="gridcell"]')) dead.remove();
            const here = monthsIn(`${attr(a, 'aria-label')} ${clone.textContent}`);
            if (here.length === 1) found = here; else if (here.length >= cal.grids.length) found = [here[gi]];
            if (a === root) break;
          }
          month = found[0] || null;
          if (month) {
            // numbers only: days before the first "1" belong to the month before, after a second "1" to the month after
            let phase = g.cells.length && g.cells[0].num > 1 && g.cells.some(c => c.num === 1) && g.cells[0].num > 20 ? -1 : 0;
            let last = 0;
            for (const c of g.cells) {
              if (phase === -1 && c.num === 1) phase = 0; else if (phase === 0 && c.num < last) phase = 1;
              last = c.num;
              const [y, m] = month.split('-').map(Number); const dt = new Date(y, m - 1 + phase, c.num);
              c.iso = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
            }
          }
        }
        if (month && !months.includes(month)) months.push(month);
        for (const c of g.cells) if (c.iso) { if (!(c.iso in days) || c.iso.slice(0, 7) === month) days[c.iso] = c.i; if (isSelected(c.el) && !selected.includes(c.iso)) selected.push(c.iso); }
      });
      if (!months.length) continue;
      const w = add({ kind: 'calendar', months, selected: selected.sort(), prev: prev ?? null, next: next ?? null, days });
      for (const [isoDay, k] of Object.entries(days)) { mark(k, w, 'day', { date: isoDay }); delete extras[k].group; }
      for (const g of cal.grids) for (const k of listedIn(g.root)) if (!extras[k].part) { extras[k].part = 'calendar cell'; delete extras[k].group; }
      if (prev != null) mark(prev, w, 'previous month'); if (next != null) mark(next, w, 'next month');
    }
  }
  // a native date / time / month box says what it wants
  nodes.forEach((el, i) => { if (el && tagOf(el) === 'input' && ['date', 'time', 'month', 'datetime-local', 'week'].includes(attr(el, 'type'))) extras[i].role = { date: 'date box (YYYY-MM-DD)', time: 'time box (HH:MM)', month: 'month box (YYYY-MM)', 'datetime-local': 'date and time box (YYYY-MM-DDTHH:MM)', week: 'week box' }[attr(el, 'type')]; });

  // ── lists of options ──
  const optionEntry = (o) => { let k = indexOf.get(o); if (k == null) { const inner = [...o.querySelectorAll('*')].map(n => indexOf.get(n)).find(v => v != null && isControl(v)); k = inner ?? null; } return { i: k ?? null, text: clip(o.innerText, 60), ...(attr(o, 'aria-selected') === 'true' || attr(o, 'aria-checked') === 'true' ? { selected: true } : {}) }; };
  const listRoots = new Set();
  const addList = (root, items, label, owner) => {
    if (listRoots.has(root) || items.length < 1) return; listRoots.add(root);
    const options = items.slice(0, 30).map(optionEntry);
    const w = add({ kind: 'list', label: clip(label, 60), options, total: items.length, ...(owner != null ? { for: owner } : {}), ...(attr(root, 'aria-multiselectable') === 'true' ? { multi: true } : {}) });
    options.forEach((o, n) => { if (o.i != null) { mark(o.i, w, 'option', { pos: `${n + 1} of ${items.length}` }); delete extras[o.i].group; } });
  };
  const ownerOf = (root) => { if (!root.id) return null; const o = document.querySelector(`[aria-controls~="${CSS.escape(root.id)}"], [aria-owns~="${CSS.escape(root.id)}"]`); return o && indexOf.has(o) ? indexOf.get(o) : null; };
  for (const root of deepAll(document, '[role="listbox"], [role="menu"]')) {
    if (!vis(root)) continue;
    const items = [...root.querySelectorAll('[role="option"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]')].filter(vis);
    addList(root, items, explicitName(root) || '', ownerOf(root));
  }
  // an unlabelled list that appeared over the page next to a text box: suggestions
  const floating = (el) => { for (let a = el, d = 0; a && a !== document.body && d < 3; d++, a = a.parentElement) { const p = getComputedStyle(a).position; if (p === 'absolute' || p === 'fixed') return true; } return false; };
  for (const root of document.querySelectorAll('ul, ol, [role="list"], datalist + div, div')) {
    if (listRoots.has(root) || !vis(root)) continue;
    const t = tagOf(root);
    const kids = [...root.children].filter(vis);
    if (kids.length < 2 || kids.length > 60) continue;
    if (t === 'div') { if (!kids.every(k => tagOf(k) === tagOf(kids[0]) && k.className === kids[0].className && roleOf(k) === 'option')) continue; } else if (!kids.every(k => tagOf(k) === 'li' || roleOf(k) === 'listitem' || roleOf(k) === 'option')) continue;
    if (!floating(root)) continue;
    if (root.closest('nav, header, footer, [role="navigation"]')) continue;
    if (kids.some(k => k.querySelector('input, select, textarea, ul, ol'))) continue;
    let near = null;
    for (let a = root.parentElement, d = 0; a && d < 3 && !near; d++, a = a.parentElement) near = a.querySelector('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), [role="combobox"]');
    if (!near && t !== 'div') continue;
    addList(root, kids, near ? `suggestions for ${fieldName(near) || 'the text box'}` : '', near && indexOf.has(near) ? indexOf.get(near) : ownerOf(root));
  }
  // What an open list of options lies over (a suggestion list covering the next field).
  for (const root of listRoots) {
    const w = widgets.find(v => v.kind === 'list' && v.options.some(o => o.i != null && nodes[o.i] && root.contains(nodes[o.i])));
    if (!w) continue;
    const over = [];
    nodes.forEach((el, k) => {
      if (!el || !isControl(k) || root.contains(el) || over.length >= 20) return;
      const r = el.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (cx < 0 || cy < 0 || cx > window.innerWidth || cy > window.innerHeight) return;
      const hit = document.elementFromPoint(cx, cy);
      if (hit && hit !== el && !el.contains(hit) && root.contains(hit)) over.push(k);
    });
    if (over.length) { w.covers = over; for (const k of over) { extras[k].covered = true; extras[k].coveredBy = `the open list of options${w.label ? ` "${clip(w.label, 40)}"` : ''}`; } }
  }
  nodes.forEach((el, i) => {
    if (!el || tagOf(el) !== 'select') return;
    const opts = [...el.options];
    const w = add({ kind: 'select', label: clip(fieldName(el) || groupOf(el), 60), value: extras[i].value || '', input: i, options: opts.slice(0, 40).map(o => clip(o.textContent, 40)), total: opts.length });
    mark(i, w, 'value');
  });

  // ── the open layer: a dialog, dropdown or popover that sits over the page ──
  const vw = window.innerWidth, vh = window.innerHeight;
  const zOf = (el) => { let z = 0; for (let a = el; a && a !== document.documentElement; a = a.parentElement) { const v = Number.parseInt(getComputedStyle(a).zIndex, 10); if (Number.isFinite(v)) z = Math.max(z, v); } return z; };
  const candidates = [];
  for (const el of document.querySelectorAll('body *')) {
    if (typeof el.id === 'string' && el.id.startsWith('__qaa_')) continue;
    const role = roleOf(el), t = tagOf(el);
    const dialogish = (t === 'dialog' && el.open) || role === 'dialog' || role === 'alertdialog' || attr(el, 'aria-modal') === 'true';
    let popover = false; try { popover = el.matches('[popover]:popover-open'); } catch { popover = false; }
    if (!dialogish && !popover) {
      if (t === 'ul' || t === 'ol' || t === 'li' || t === 'option' || listRoots.has(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.position !== 'absolute' && cs.position !== 'fixed') continue;
      if (el.closest('header, nav, footer, [role="banner"], [role="navigation"], [role="contentinfo"]') || /^(header|nav|footer)$/.test(t)) continue;
    }
    if (!vis(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 120 || r.height < 60) continue;
    if (!dialogish && !popover) {
      if (r.width >= vw * 0.98 && r.height >= vh * 0.9) continue;          // a page-sized wrapper or a bare backdrop
      if (r.width >= vw * 0.9 && r.height < 130 && (r.top < 10 || r.bottom > vh - 10)) continue;      // a bar stuck to an edge
      if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
    }
    const inside = listedIn(el).filter(isControl);
    if (!inside.length) continue;
    candidates.push({ el, r, dialogish: dialogish || popover, modal: attr(el, 'aria-modal') === 'true' || (t === 'dialog' && el.matches(':modal')), z: zOf(el), inside });
  }
  // the topmost one; a candidate that only wraps another is dropped in favour of the inner one
  let layer = null;
  const tops = candidates.filter(c => !candidates.some(o => o !== c && c.el.contains(o.el) && !c.dialogish));
  tops.sort((p, q) => (q.modal - p.modal) || (q.z - p.z) || (p.el.compareDocumentPosition(q.el) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1));
  const top = tops[0];
  if (top) {
    const heading = top.el.querySelector('h1, h2, h3, h4, [role="heading"]');
    const opener = top.el.id ? document.querySelector(`[aria-controls~="${CSS.escape(top.el.id)}"]`) : null;
    let label = explicitName(top.el) || (heading ? clip(heading.innerText, 60) : '') || (opener ? clip(opener.innerText || attr(opener, 'aria-label'), 60) : '');
    let openedBy = opener && indexOf.has(opener) ? indexOf.get(opener) : null;
    if (openedBy == null) { for (let p = top.el.previousElementSibling, d = 0; p && d < 2 && openedBy == null; d++, p = p.previousElementSibling) { if (indexOf.has(p)) openedBy = indexOf.get(p); else { const inner = [...p.querySelectorAll('*')].find(n => indexOf.has(n) && isControl(indexOf.get(n))); if (inner) openedBy = indexOf.get(inner); } } }
    if (!label && openedBy != null) label = `opened by "${clip(list[openedBy].text, 40)}"`;
    const COMMIT = /^(done|apply|ok|okay|save|confirm|update|select|set|continue|got it|accept|yes)\b/i, CLOSE = /^(close|dismiss|hide|×|x|✕|✖|no thanks|not now|skip)\b|close/i, CANCEL = /^(cancel|discard|back)\b/i;
    const dismiss = [];
    for (const k of top.inside) {
      if (!isClickable(k) || extras[k].widget) continue;
      const name = clip(`${nodes[k].innerText || ''}`.trim() || attr(nodes[k], 'aria-label') || attr(nodes[k], 'title'), 40);
      const kind = COMMIT.test(name) ? 'commit' : CANCEL.test(name) ? 'cancel' : CLOSE.test(name) || CLOSE.test(attr(nodes[k], 'aria-label')) ? 'close' : null;
      if (kind) dismiss.push({ i: k, text: name, kind });
    }
    const order = { commit: 0, close: 1, cancel: 2 }; dismiss.sort((p, q) => order[p.kind] - order[q.kind]);
    const insideAll = new Set(listedIn(top.el));
    const covers = [];
    nodes.forEach((el, k) => {
      if (!el || insideAll.has(k) || !isControl(k) || covers.length >= 40) return;
      const r = el.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (cx < 0 || cy < 0 || cx > vw || cy > vh) { if (top.modal) covers.push(k); return; }
      const hit = document.elementFromPoint(cx, cy);
      if (!hit || hit === el || el.contains(hit) || hit.contains(el)) return;
      const lab = hit.closest && hit.closest('label'); if (lab && (lab.control === el || lab.contains(el))) return;
      if (top.el.contains(hit) || top.modal) covers.push(k);
    });
    layer = { kind: top.dialogish ? 'dialog' : 'panel', modal: !!top.modal, label, ...(openedBy != null ? { openedBy } : {}), dismiss: dismiss.slice(0, 4), inside: [...insideAll].filter(isControl).slice(0, 200), covers };
    for (const k of covers) extras[k].covered = true;
    for (const d of dismiss) if (!extras[d.i].part) extras[d.i].part = d.kind === 'cancel' ? 'cancels the panel' : 'closes the panel';
  }

  // ── where each element is: on screen or scrolled past, and in the site's header, menu or
  // footer. The planner is then sent what can be used now and told how much else there is
  // (agentPlanV2 buildPlanUser), instead of every link of a big site on every turn.
  nodes.forEach((el, i) => {
    if (!el) return;
    const r = el.getBoundingClientRect();
    extras[i].where = r.bottom <= 0 ? 'above' : r.top >= vh ? 'below' : 'screen';
    const zone = el.closest('footer, [role="contentinfo"]') ? 'footer' : el.closest('nav, [role="navigation"]') ? 'menu' : el.closest('header, [role="banner"]') ? 'header' : el.closest('aside, [role="complementary"]') ? 'aside' : null;
    if (zone) extras[i].zone = zone;
  });

  return { extras, widgets, layer, url: location.href, title: clip(document.title, 80), scroll: { y: Math.round(window.scrollY), more: document.documentElement.scrollHeight - window.innerHeight - window.scrollY > 40 } };
}

// One look at the page: the bundle's element list and what `pageObserve` adds, taken in the
// same evaluation. Uses the browser's existing `ext` (bundle, then an expression).
export async function look(browser) {
  const out = await browser.ext(`(() => { const list = __qaExt.listElements() || []; return { elements: list, ...(${pageObserve.toString()})(list) }; })()`);
  return { elements: out.elements || [], extras: out.extras || [], widgets: out.widgets || [], layer: out.layer || null, url: out.url || '', title: out.title || '', scroll: out.scroll || null };
}

// The widget an element belongs to, and widgets by kind / label.
export const widgetOf = (view, index) => { const id = view?.extras?.[index]?.widget; return id ? view.widgets.find(w => w.id === id) || null : null; };
const words = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean).map(w => (w.length > 3 ? w.replace(/(ies)$/, 'y').replace(/(ren|s)$/, '') : w));
// How well a label on the page fits the few words that name a thing: 3 the same words
// ("children" ~ "Children"), 2 the label says more ("child age" ~ "Child 1 age"), 1 the label
// says less, 0 not the same thing. Callers keep the best-scoring candidates only, so
// "children" picks the Children counter and not "Age of child 1".
export function matchScore(label, wanted) {
  const have = words(label), want = words(wanted);
  if (!have.length || !want.length) return 0;
  const a = want.every(w => have.includes(w)), b = have.every(w => want.includes(w));
  const base = a && b ? 3 : a ? 2 : b ? 1 : 0;
  if (!base) return 0;
  // Between labels that fit equally, the one using the very words asked for wins: "children"
  // is the "Children" counter, not "Child 1: Age" (both read as child… once plurals are folded).
  const raw = (x) => String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  const rh = raw(label), rw = raw(wanted);
  return base + 0.5 * (rw.filter(w => rh.includes(w)).length / rw.length);
}
export const labelMatches = (label, wanted) => matchScore(label, wanted) > 0;
export function bestMatches(candidates, labelOf, wanted) {
  const scored = candidates.map(c => [c, Math.max(...[].concat(labelOf(c)).map(l => matchScore(l, wanted)))]).filter(([, n]) => n > 0);
  const top = Math.max(0, ...scored.map(([, n]) => n));
  return scored.filter(([, n]) => n === top).map(([c]) => c);
}
export const findWidgets = (view, kind, label = null) => { const all = (view?.widgets || []).filter(w => w.kind === kind); return label == null ? all : bestMatches(all, w => [w.label, `${w.within || ''} ${w.label}`], label); };
