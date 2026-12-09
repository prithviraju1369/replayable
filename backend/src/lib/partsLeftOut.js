// Parts left out of an accessibility scan (APP-SIDE.md feature 15): "Leave this part out of the
// scan" beside a run's finding adds the place the run found a problem at to the step's `ignore`
// (CSS selectors, axe's `exclude`; runner a11yCheck.js), with the plain words it is read by in
// `partNames` (the dashboard's alone: no engine reads them). The test page's editor checks the same
// (frontend lib/partsLeftOut.ts).
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// What the engine reads of a scan's parts left out: at most this many (a11yCheck.js parseA11ySpec).
export const MAX_PARTS = 20;
export const MAX_SELECTOR = 500;
export const MAX_NAME = 60;
// A part that is the whole page leaves nothing to scan or to compare. Read from the selector's text
// alone (no page is here): a selector names the whole page when its last link is the page itself
// (html, body or :root, with whatever stands on it or before it: "html > body", "body.dark"), or
// everything in the page ("*", "body *", "body > *", "html > body > *"). What only a page can tell (a
// wrapper that holds all of it, ":is(body)") the scan asks when it runs (runner assertHandlers.js
// SCAN_LEAVING_OUT). The same rule as frontend lib/partsLeftOut.ts: both tests read
// partsLeftOut.cases.json, so the two cannot come apart.
const THE_PAGE = /^(?:html|body)(?![\w-])/;
// The selectors of a list, each as its links in order, cut only outside (), [] and quotes. "+" and "~"
// stay as links of their own; inside and directly inside are not told apart.
function linksOf(text) {
  const lists = [[]];
  let link = '', depth = 0, quote = '';
  const end = () => { if (link) lists[lists.length - 1].push(link); link = ''; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\') { link += ch + (text[++i] ?? ''); continue; }
    if (quote) { link += ch; if (ch === quote) quote = ''; continue; }
    if (ch === '"' || ch === "'") { quote = ch; link += ch; continue; }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (depth === 0 && ch === ',') { end(); lists.push([]); continue; }
    else if (depth === 0 && /[\s>]/.test(ch)) { end(); continue; }
    else if (depth === 0 && (ch === '+' || ch === '~')) { end(); lists[lists.length - 1].push(ch); continue; }
    link += ch;
  }
  end();
  return lists;
}
// A link without what stands in its brackets: ":root" inside ":not(…)" is not the page.
function outside(link) {
  for (;;) { const less = link.replace(/\([^()]*\)|\[[^\][]*\]/g, ''); if (less === link) return link; link = less; }
}
const isPage = (link) => !link.includes('::') && (THE_PAGE.test(link) || /:root(?![\w-])/.test(outside(link)));
function namesWholePage(links) {
  if (!links.length) return false;
  const last = links[links.length - 1];
  return isPage(last) || (last === '*' && links.slice(0, -1).every(isPage));
}
export const WHOLE_PAGE_WORDS = 'That leaves the whole page out: nothing would be scanned.';

/** Does this selector (or one of a list written with commas) name the whole page? */
export function leavesWholePage(selector) {
  return linksOf(String(selector || '').toLowerCase()).some(namesWholePage);
}

/** The words a part is read by: one line, no control characters, at most MAX_NAME characters; '' when none. */
export function cleanPartName(name) {
  const t = String(name ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > MAX_NAME ? `${t.slice(0, MAX_NAME - 1)}…` : t;
}

const refuse = (message) => Object.assign(new Error(message), { code: 'BAD_INPUT' });

/**
 * A scan's value with one more part left out. `value`: the step's value (JSON text); `selector`:
 * where the run found the problem; `name`: how a person reads it ("the chat window"). A part already
 * left out stays once (it gets the name if it had none). Throws BAD_INPUT, in words, for a selector
 * that is empty, too long or the whole page, and past MAX_PARTS.
 */
export function withPartLeftOut(value, selector, name) {
  let spec;
  try { spec = value ? JSON.parse(value) : {}; } catch { throw refuse('This check cannot be read, so nothing can be left out of it. Open it on the test page and save it again.'); }
  if (!isObject(spec)) spec = {};
  const sel = String(selector ?? '').trim();
  if (!sel || sel.length > MAX_SELECTOR || /[\u0000-\u001f]/.test(sel)) throw refuse(`A part to leave out is named by a selector of 1 to ${MAX_SELECTOR} characters on one line.`);
  if (leavesWholePage(sel)) throw refuse(WHOLE_PAGE_WORDS);
  const ignore = (Array.isArray(spec.ignore) ? spec.ignore : []).filter(s => typeof s === 'string' && s.trim()).map(s => s.trim());
  const parts = ignore.includes(sel) ? ignore : [...ignore, sel];
  if (parts.length > MAX_PARTS) throw refuse(`A scan leaves out at most ${MAX_PARTS} parts. Take one out on the test page first.`);
  // Names only of parts that are left out.
  const names = {};
  const had = isObject(spec.partNames) ? spec.partNames : {};
  for (const p of parts) { const n = cleanPartName(had[p]); if (n) names[p] = n; }
  const said = cleanPartName(name);
  if (said && !names[sel]) names[sel] = said;
  const { partNames: _was, ...rest } = spec;
  return JSON.stringify({ ...rest, ignore: parts, ...(Object.keys(names).length ? { partNames: names } : {}) });
}
