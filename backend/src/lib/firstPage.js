// A value stored before the test's first page (APP-SIDE.md feature 6). A storage step that stands
// before the test's first "Open a page" stores for the site of that page, before it loads: it is
// marked `early: true` (runner engine/browserSteps.js openWithKept; desktop 1.1.38, stepVersions.js
// needsEarly4). The import writes the mark from the code (codeImport/compile.js); for a person's
// steps the server writes it when the person adds, saves or moves the step and no step before it
// opens a page, and takes it away when the step ends up after one (earlyMarks, used by the routes
// that create, change and reorder steps through services/firstPageService.js). A stored step that
// nobody touches keeps what it has, so a test of today runs as before. The test page says the same
// rule in its hint (frontend lib/firstPage.ts). Pure.

const STORAGE = new Set(['setStorage', 'clearStorage']);
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const typeOf = (a) => a?.action_type ?? a?.actionType;
function specOf(a) {
  const v = a?.value;
  if (isObject(v)) return v;
  if (typeof v !== 'string' || !v.trim().startsWith('{')) return null;
  try { const s = JSON.parse(v); return isObject(s) ? s : null; } catch { return null; }
}

/** Does this step open a page? "Open a page", and a new tab opened at an address (as the import counts them). */
export function opensPage(a) {
  const type = typeOf(a);
  if (type === 'navigate') return true;
  if (type !== 'browser') return false;
  const s = specOf(a);
  return s?.do === 'newTab' && typeof s.url === 'string' && s.url.trim() !== '';
}

/** Does this step store a value or remove stored values? */
export function storesValue(a) {
  return typeOf(a) === 'browser' && STORAGE.has(specOf(a)?.do);
}

/** id → true when no step before it opens a page. `rows` in the test's order. */
export function beforeFirstPage(rows) {
  const out = new Map();
  let opened = false;
  for (const a of rows || []) { out.set(a.id, !opened); if (opensPage(a)) opened = true; }
  return out;
}

/**
 * The steps a person moved when the test's order went from `beforeIds` to `afterIds`. The test page
 * moves one step at a time: that step, and not the ones that only shift one place to make room for it
 * (two neighbours that change places are both moved). Any other new order: every step whose place changed.
 */
export function movedSteps(beforeIds, afterIds) {
  const was = (beforeIds || []).map(String), now = (afterIds || []).map(String);
  const shifted = now.filter((id, i) => was[i] !== id);
  if (was.length !== now.length || !shifted.length) return shifted;
  const without = (list, id) => list.filter(x => x !== id).join('\n');
  const one = shifted.filter(id => without(was, id) === without(now, id));
  return one.length ? one : shifted;
}

/**
 * The storage steps whose mark changes: [{ id, value }], the value with `early: true` added or taken
 * away and nothing else of it changed. `rows`: the test's steps in their order now ({ id,
 * action_type, value }); `touched`: the ids the person added, saved or moved; `before`: the steps
 * in their order before the change, when it may have put a step before or after the first page
 * without the person touching it (a page opened before it, or a move): such a step counts as touched.
 * A step nobody touched is left as it is: one of today that stands before any page goes on failing,
 * and its failure says what to do.
 */
export function earlyMarks(rows, touched = [], { before = null } = {}) {
  const now = beforeFirstPage(rows);
  const touch = new Set((touched || []).map(String));
  if (before) {
    const was = beforeFirstPage(before);
    for (const [id, first] of now) if (was.has(id) && was.get(id) !== first) touch.add(String(id));
  }
  const out = [];
  for (const a of rows || []) {
    if (!touch.has(String(a.id)) || typeOf(a) !== 'browser') continue;
    const s = specOf(a);
    if (!s) continue;
    const want = STORAGE.has(s.do) && now.get(a.id) === true;
    if (want && s.early !== true) out.push({ id: a.id, value: JSON.stringify({ ...s, early: true }) });
    // After a page, or no longer a storage step (another kind chosen in the editor): no mark.
    else if (!want && 'early' in s) { const { early: _gone, ...rest } = s; out.push({ id: a.id, value: JSON.stringify(rest) }); }
  }
  return out;
}
