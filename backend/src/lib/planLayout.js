// The groups of a batch plan are the whole plan's: which tests, in which groups and order, is the same
// in every environment tab. What a tab sets for them is its own: a group's data, a
// test's row at its place, how often a shared helper runs. These are kept by place (`helpers`, `copies`
// and `rows` go with `lines`), so when the groups change they are carried to the new places here.
// Pure; imports nothing.

const isGroup = (line, name) => line.length > 1 || !!name;
const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
const shared = (a, b) => { const left = [...b]; let n = 0; for (const id of a) { const at = left.indexOf(id); if (at >= 0) { left.splice(at, 1); n++; } } return n; };

export const sameLayout = (a, b) => JSON.stringify([a.lines || [], a.names || []]) === JSON.stringify([b.lines || [], b.names || []]);

/** Where each new place came from, when the page said it: [[ [line, place] | null, … ], …]. Used only when
 * every one names the same test there; otherwise null, and the places are matched by the tests themselves. */
export function originsOf(raw, fromLines, toLines) {
  if (!Array.isArray(raw) || raw.length !== toLines.length) return null;
  for (const [i, line] of toLines.entries()) {
    if (!Array.isArray(raw[i]) || raw[i].length !== line.length) return null;
    for (const [j, id] of line.entries()) { const at = raw[i][j]; if (at != null && !(Array.isArray(at) && fromLines[at[0]]?.[at[1]] === id)) return null; }
  }
  return raw;
}

/**
 * from: { lines, names, helpers, copies, rows }, to: { lines, names } → { helpers, copies, rows } for `to`.
 * A group keeps its settings when it is renamed, moved, or gets or loses tests; a copy of a group starts
 * with those of the group it copies; a new group has none.
 */
export function carryLayout(from, to, origins = null) {
  const fl = from.lines || [], fn = from.names || [], tl = to.lines || [], tn = to.names || [];
  const source = tl.map(() => -1);
  if (origins) {
    origins.forEach((line, i) => {
      if (!isGroup(tl[i], tn[i])) return;
      const votes = new Map();
      for (const at of line) if (at && isGroup(fl[at[0]], fn[at[0]])) votes.set(at[0], (votes.get(at[0]) || 0) + 1);
      let best = -1;
      for (const [k, n] of votes) if (best < 0 || n > votes.get(best) || (n === votes.get(best) && same(fn[k], tn[i]))) best = k;
      source[i] = best;
    });
  } else {
    const free = new Set(fl.map((_, k) => k).filter(k => isGroup(fl[k], fn[k])));
    const groups = tl.map((_, i) => i).filter(i => isGroup(tl[i], tn[i]));
    const take = (i, k) => { source[i] = k; free.delete(k); };
    for (const i of groups) for (const k of free) if (fn[k] && same(fn[k], tn[i])) { take(i, k); break; }
    // Renamed: the group that has most of its tests.
    for (const i of groups.filter(x => source[x] < 0)) {
      let best = -1, most = 0;
      for (const k of free) { const n = shared(tl[i], fl[k]); if (n > most) { most = n; best = k; } }
      if (best >= 0) take(i, best);
    }
  }
  const helpers = [], copies = [], rows = [];
  tl.forEach((line, i) => {
    const k = source[i];
    helpers.push(k < 0 ? {} : { ...((from.helpers || [])[k] || {}) });
    copies.push(k < 0 ? [] : ((from.copies || [])[k] || []).map(c => (fn[k] && tn[i] && fn[k] !== tn[i] && c.name.startsWith(`${fn[k]} · `) ? { ...c, name: `${tn[i]} · ${c.name.slice(fn[k].length + 3)}`.slice(0, 100) } : c)));
    if (!isGroup(line, tn[i])) { rows.push(line.map(() => null)); return; }
    if (origins) { rows.push(origins[i].map(at => (at ? (from.rows || [])[at[0]]?.[at[1]] || null : null))); return; }
    const was = k < 0 ? [] : fl[k].map((id, j) => ({ id, row: (from.rows || [])[k]?.[j] || null }));
    rows.push(line.map(id => { const at = was.findIndex(w => w.id === id); return at < 0 ? null : was.splice(at, 1)[0].row; }));
  });
  return { helpers, copies, rows };
}
