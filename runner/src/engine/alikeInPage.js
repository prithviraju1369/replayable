// The things like this one ("the price in every card"), for "Remember a value from this element" (elementValues.js).
// First the box that repeats (a card, a row), then the same thing in each of them. Runs in the page, so it holds all it
// uses. → { items } with the element itself among them, { unclear: true } when the boxes are built so differently that
// the same thing in one of them cannot be told, or { gone: true } when the element is no longer on the page.
export function alikeInPage(el) {
  if (!el.isConnected) return { gone: true };
  const LISTY = /^(LI|TR|ARTICLE|OPTION|DT|DD|DETAILS|FIGURE)$|-/;
  // A line about the others, not one of them.
  const SUMMARY = /(^|[-_])(total|subtotal|summary|header|head|heading|footer|foot|title|caption|divider|separator|spacer)($|[-_])/i;
  const STATE = /^(is|has)-|^(active|selected|current|open|closed|odd|even|first|last|hover|focus|focused|disabled|highlighted|expanded|collapsed)$/i;
  const up = (e) => e.parentElement || (e.getRootNode() instanceof ShadowRoot ? e.getRootNode().host : null);
  const words = (e) => [...new Set(Array.from(e.classList || []).filter(c => !STATE.test(c)).map(c => c.replace(/[-_]\d+$/, '')))];   // "item-12" is an item
  const kids = (e) => [...Array.from(e.shadowRoot ? e.shadowRoot.children : []), ...Array.from(e.children)];
  const inside = (e, out = []) => { for (const k of kids(e)) { out.push(k); inside(k, out); } return out; };
  const holds = (a, b) => { for (let e = b; e; e = up(e)) if (e === a) return true; return false; };
  const exact = (a, b) => a.length === b.length && a.every(w => b.includes(w));
  const alike = (a, b) => { const shared = a.filter(w => b.includes(w)).length; return shared > 0 && shared * 2 >= Math.min(a.length, b.length); };
  const about = (a, b) => b.some(w => SUMMARY.test(w) && !a.includes(w));    // b sums up, a does not
  const gone = (e) => { const cs = getComputedStyle(e); return cs.display === 'none' || (cs.display !== 'contents' && !e.getClientRects().length); };
  const beside = (e) => { const p = e.parentElement || (e.getRootNode() instanceof ShadowRoot ? e.getRootNode() : null); return p ? Array.from(p.children).filter(k => k.tagName === e.tagName) : [e]; };
  // Both stand in the same kind of place: the cards of two sections do, the links of the menu and of the footer do not.
  const samePlace = (a, b) => {
    if (up(a) && holds(up(a), b)) return true;
    for (let x = up(a), y = up(b); ; x = up(x), y = up(y)) {
      if (!x || !y) return false;
      if (x === y) return true;
      const p = words(x), q = words(y);
      if (x.tagName !== y.tagName || (p.length && q.length && !alike(p, q)) || about(p, q)) return false;
    }
  };
  const UNCLEAR = {};
  const pick = (own, theirs, me) => (theirs.length === own.length ? theirs[own.indexOf(me)] : theirs.length ? UNCLEAR : null);
  // What `me` in the box `mine` is in the box `other`: an element, null (that one has none) or UNCLEAR.
  const sameIn = (mine, me, other) => {
    if (me === mine) return other;
    const w = words(me);
    if (w.length) {
      const own = inside(mine).filter(e => e.tagName === me.tagName && exact(words(e), w)), all = inside(other).filter(e => e.tagName === me.tagName);
      const got = pick(own, all.filter(e => exact(words(e), w)), me);
      if (got) return got;
      const near = all.filter(e => alike(words(e), w));                      // "price" beside "price sale"
      return near.length > 1 ? UNCLEAR : near[0] || null;
    }
    const path = [];
    for (let e = me; e !== mine; e = up(e)) path.unshift(e);
    let from = mine, at = other;
    for (const child of path) {
      const cw = words(child), fits = (e) => e.tagName === child.tagName && exact(words(e), cw);
      const next = pick(kids(from).filter(fits), kids(at).filter(fits), child);
      if (next === UNCLEAR) return UNCLEAR;
      if (!next) return inside(other).some(e => e.tagName === me.tagName) ? UNCLEAR : null;
      from = child; at = next;
    }
    return at;
  };
  const across = (box, peers) => {
    const items = [];
    for (const p of peers) {
      const it = p === box ? el : gone(p) ? null : sameIn(box, el, p);
      if (it === UNCLEAR) return { unclear: true };
      if (it) items.push(it);
    }
    return { items };
  };
  // A table's column: where each cell of the rows begins, merged cells counted.
  const column = (cell) => {
    const row = cell.parentElement, part = row.parentElement, table = row.closest('table');
    if (!table) return null;
    const rows = Array.from(table.rows).filter(r => r.parentElement.tagName === part.tagName), taken = [], starts = new Map();
    rows.forEach((r, y) => {
      let x = 0;
      for (const c of Array.from(r.cells)) {
        while (taken[y] && taken[y][x]) x++;
        starts.set(c, x);
        for (let dy = 0; dy < c.rowSpan && y + dy < rows.length; dy++) for (let dx = 0; dx < c.colSpan; dx++) (taken[y + dy] = taken[y + dy] || [])[x + dx] = true;
        x += c.colSpan;
      }
    });
    const same = [];
    for (const r of rows) {
      if (r !== row && about(words(row), words(r))) continue;
      const c = Array.from(r.cells).find(k => starts.get(k) === starts.get(cell) && k.tagName === cell.tagName && (k === cell || k.colSpan === cell.colSpan));
      if (c) same.push(c);
    }
    return across(cell, same);
  };
  const everything = inside(document.documentElement);
  const peersOf = (box) => {
    const w = words(box), listy = LISTY.test(box.tagName);
    const near = beside(box).filter(e => e === box || (!about(w, words(e)) && (listy || (w.length && alike(w, words(e))))));
    const far = w.length ? everything.filter(e => e.tagName === box.tagName && !near.includes(e) && !holds(e, box) && !holds(box, e) && alike(w, words(e)) && !about(w, words(e)) && samePlace(box, e)) : [];
    return far.length ? everything.filter(e => near.includes(e) || far.includes(e)) : near;
  };
  const done = (r) => r && (r.unclear || r.items.length > 1);

  if (LISTY.test(el.tagName)) { const r = across(el, el.tagName === 'TR' ? Array.from((el.closest('table') || el.parentElement).querySelectorAll('tr')).filter(e => e.closest('table') === el.closest('table') && e.parentElement.tagName === el.parentElement.tagName && !about(words(el), words(e))) : peersOf(el)); if (done(r)) return r; }
  for (let box = /^T[DH]$/.test(el.tagName) ? el : up(el); box && box !== document.body && box !== document.documentElement; box = up(box)) {
    const r = /^T[DH]$/.test(box.tagName) ? column(box) : across(box, peersOf(box));
    if (done(r)) return r;
    if (/^T[DH]$/.test(box.tagName)) box = box.closest('table') || box;
  }
  const own = across(el, peersOf(el));
  if (words(el).length && done(own)) return own;
  // Nothing has a name of its own: boxes side by side that are built the same.
  const built = (e) => kids(e).map(k => k.tagName).join();
  let best = null;
  for (let box = up(el); box && box !== document.body && box !== document.documentElement; box = up(box)) {
    if (words(box).length) continue;
    const others = beside(box).filter(e => !words(e).length && !gone(e) && inside(e).some(k => k.tagName === el.tagName));
    if (others.length < 2 || (best && others.length < best.length)) continue;
    if (others.some(e => built(e) !== built(box))) return { unclear: true };
    best = others; best.box = box;
  }
  return best ? across(best.box, best) : { items: [el] };
}
