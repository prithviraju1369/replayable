// Of what kind the thing of a step is, as the recorder says it (`byKind`): the step's own
// selectors name one hotel, these find another one when the page shows others. Kept to what the
// engines read (runner/src/engine/kindUse.js, kindInPage.js), whoever sends it: a recorder, a
// pasted step, an imported file. Null when there is nothing in it to find anything by.
const text = (v, max) => (typeof v === 'string' && v.trim() ? v.slice(0, max) : null);
const whole = (v, max) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : 0; };
const list = (v) => (Array.isArray(v) ? v : []);
const FROM = ['aria-label', 'title', 'alt', 'text'];

export function sanitizeByKind(given) {
  let k = given;
  if (typeof k === 'string') { try { k = JSON.parse(k); } catch { return null; } }
  if (!k || typeof k !== 'object' || Array.isArray(k)) return null;
  // XPath only: what the recorder writes, and all that finds one of a kind.
  const kept = list(k.selectors).map((s, i) => [text(s, 2000), list(k.where)[i]]).filter(([s]) => s && (s.startsWith('/') || s.startsWith('(/'))).slice(0, 7);
  const of = text(k.of, 4000);
  if (!kept.length || !of) return null;
  const out = {
    of,
    selectors: kept.map(([s]) => s),
    where: kept.map(([, w]) => ({ at: whole(w?.at, 500), fromEnd: whole(w?.fromEnd, 500), lists: Math.max(1, whole(w?.lists, 500)) })),
    up: whole(k.up, 40),
    names: list(k.names).map(n => text(n, 300)).filter(Boolean).slice(0, 12),
    name: text(k.name, 100),
    ...(text(k.item, 300) ? { item: text(k.item, 300) } : {}),
  };
  const r = k.reads;
  if (r && typeof r === 'object' && FROM.includes(r.from)) {
    const is = text(r.is, 200), start = text(r.start, 200), end = text(r.end, 200);
    if (is) out.reads = { from: r.from, is };
    else if (start || end) out.reads = { from: r.from, start: start || '', end: end || '' };
  }
  if (Array.isArray(k.nameAt) && k.nameAt.length <= 40) out.nameAt = k.nameAt.map(n => whole(n, 5000));
  if (k.only === true) out.only = true;
  return out;
}
