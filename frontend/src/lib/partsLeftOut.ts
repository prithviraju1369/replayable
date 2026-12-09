// Parts left out of a picture ("Looks the same as last time") or of an accessibility scan: one
// list in the step's details (components/PartsLeftOut.tsx), read by plain names ("the chat
// window"); the selector itself only with "Technical details" (APP-SIDE.md features 13 and 15).
// A step's value keeps the selectors in `ignore` (what the engines read) and the words a person
// reads them by in `partNames` (no engine reads it). A part left out from a run's finding keeps
// the words of where the problem was; a part from the recorder or from code has only its
// selector, and is named from it here. The server checks the same when a part is left out from a
// run's page (backend lib/partsLeftOut.js).

export const MAX_PARTS = 20;
export const MAX_SELECTOR = 500;
export const MAX_NAME = 60;
// A part that is the whole page leaves nothing to scan or to compare. Read from the selector's text
// alone (no page is here): a selector names the whole page when its last link is the page itself
// (html, body or :root, with whatever stands on it or before it: "html > body", "body.dark"), or
// everything in the page ("*", "body *", "body > *", "html > body > *"). What only a page can tell (a
// wrapper that holds all of it, ":is(body)") the scan asks when it runs (runner assertHandlers.js
// SCAN_LEAVING_OUT). The same rule as backend lib/partsLeftOut.js: both tests read
// backend/src/lib/partsLeftOut.cases.json, so the two cannot come apart.
const THE_PAGE = /^(?:html|body)(?![\w-])/;
// The selectors of a list, each as its links in order, cut only outside (), [] and quotes. "+" and "~"
// stay as links of their own; inside and directly inside are not told apart.
function linksOf(text: string): string[][] {
  const lists: string[][] = [[]];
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
function outside(link: string): string {
  for (;;) { const less = link.replace(/\([^()]*\)|\[[^\][]*\]/g, ''); if (less === link) return link; link = less; }
}
const isPage = (link: string): boolean => !link.includes('::') && (THE_PAGE.test(link) || /:root(?![\w-])/.test(outside(link)));
function namesWholePage(links: string[]): boolean {
  if (!links.length) return false;
  const last = links[links.length - 1];
  return isPage(last) || (last === '*' && links.slice(0, -1).every(isPage));
}
export const WHOLE_PAGE_WORDS = 'That leaves the whole page out: nothing would be scanned.';
export const WHOLE_PICTURE_WORDS = 'That leaves the whole page out: nothing would be compared.';
export const TOO_MANY_WORDS = `At most ${MAX_PARTS} parts are left out.`;

/** Does this selector (or one of a list written with commas) name the whole page? */
export function leavesWholePage(selector: string): boolean {
  return linksOf(String(selector || '').toLowerCase()).some(namesWholePage);
}

/** The words a part is read by: one line, at most MAX_NAME characters; '' when none. */
export function cleanPartName(name: unknown): string {
  const t = String(name ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > MAX_NAME ? `${t.slice(0, MAX_NAME - 1)}…` : t;
}

/** Why a selector typed under "Technical details" cannot be left out, or null when it can. */
export function partRefusal(selector: string, parts: string[], kind: 'picture' | 'scan' = 'scan'): string | null {
  const sel = selector.trim();
  if (!sel) return null;
  if (sel.length > MAX_SELECTOR || /[\u0000-\u001f]/.test(sel)) return `A selector of at most ${MAX_SELECTOR} characters, on one line.`;
  if (leavesWholePage(sel)) return kind === 'picture' ? WHOLE_PICTURE_WORDS : WHOLE_PAGE_WORDS;
  if (!parts.includes(sel) && parts.length >= MAX_PARTS) return TOO_MANY_WORDS;
  return null;
}

const asWords = (name: string) => String(name).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[-_.:]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const KIND: Record<string, string> = {
  iframe: 'frame', frame: 'frame', img: 'image', svg: 'image', picture: 'image', video: 'video', button: 'button', a: 'link',
  input: 'field', select: 'dropdown', textarea: 'field', nav: 'menu', dialog: 'dialog', form: 'form', table: 'table',
  header: 'header', footer: 'footer', aside: 'side panel', ul: 'list', ol: 'list', h1: 'heading', h2: 'heading', h3: 'heading',
};
// A class or id made by a tool ("css-1x2y3z", "sc-AbCd", "jsx-123"): no name for a person.
const MADE_BY_TOOL = /\d|^(?:css|sc|jsx|emotion|svelte|ng|v)-/i;

// The facts a name is made of: words a person reads (a label), a name from the page's code (an id, a
// test id, a class), and the kind of thing it is.
interface Facts { label?: string; code?: string; kind?: string }
function nameOf({ label, code, kind }: Facts): string {
  const k = kind ? KIND[kind] : undefined;
  if (label) return `the ${k || 'part'} “${clip(label, 40)}”`;
  if (code) return `the ${clip(code, 40)}`;
  if (k) return `the ${k}`;
  return 'a part of the page';
}

function factsOfSelector(selector: string): Facts {
  // The element itself: the last part of the chain (a frame or a shadow host of a run's place counts
  // as the part: see partOfPlace).
  const last = String(selector || '').split(/\s*[>+~]\s*|\s+(?![^[]*\])/).filter(Boolean).pop() || '';
  const attr = (names: string) => last.match(new RegExp(`\\[(?:${names})\\s*[~|^$*]?=\\s*(['"]?)([^'"\\]]+)\\1\\s*\\]`, 'i'));
  const label = attr('aria-label|title|alt|placeholder');
  const tag = last.match(/^([a-z][a-z0-9-]*)/i)?.[1]?.toLowerCase();
  if (label) return { label: label[2].trim(), kind: tag };
  const testId = attr('data-testid|data-test|data-qa|data-cy|name');
  const id = last.match(/#([A-Za-z][\w-]*)/);
  const cls = [...last.matchAll(/\.([A-Za-z][\w-]*)/g)].map(m => m[1]).find(c => c.length >= 3 && !MADE_BY_TOOL.test(c));
  const code = testId ? testId[2] : id && !MADE_BY_TOOL.test(id[1]) ? id[1] : cls;
  return { code: code ? asWords(code) : undefined, kind: tag };
}

function factsOfHtml(html: string): Facts {
  const open = String(html || '').match(/^\s*<([a-z][a-z0-9-]*)([^>]*)>?/i);
  if (!open) return {};
  const kind = open[1].toLowerCase(), attrs = open[2] || '';
  const attr = (name: string) => attrs.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
  const value = (m: RegExpMatchArray | null) => (m ? (m[2] ?? m[3] ?? '').trim() : '');
  const label = ['aria-label', 'title', 'alt'].map(n => value(attr(n))).find(Boolean);
  if (label) return { label, kind };
  const code = ['data-testid', 'data-test', 'data-qa', 'data-cy', 'id', 'name'].map(n => value(attr(n))).find(v => v && !MADE_BY_TOOL.test(v))
    || value(attr('class')).split(/\s+/).find(c => c.length >= 3 && !MADE_BY_TOOL.test(c));
  return { code: code ? asWords(code) : undefined, kind };
}

/** A plain name for a part known only by its selector (from the recorder, from code, or typed). */
export function partNameOf(selector: string): string {
  return nameOf(factsOfSelector(selector));
}

/**
 * Where a run found a problem → the part to leave out and the words it is read by. axe names a place
 * inside a frame or a shadow root as a chain ("iframe#chat >> .send"), which is no selector a page
 * reads: the part is then the frame (or the shadow root's host), the outermost link of the chain.
 */
export function partOfPlace(place: { where?: string | null; html?: string | null }): { selector: string; name: string } | null {
  const chain = String(place.where || '').split(' >> ').map(s => s.trim()).filter(Boolean);
  if (!chain.length) return null;
  const selector = chain[0];
  const name = chain.length === 1 ? nameOf({ ...factsOfSelector(selector), ...definedOnly(factsOfHtml(String(place.html || ''))) }) : partNameOf(selector);
  return { selector, name: cleanPartName(name) };
}
const definedOnly = (f: Facts): Facts => Object.fromEntries(Object.entries(f).filter(([, v]) => v)) as Facts;

/** The parts a step's value leaves out, and the words of each. */
export function readParts(spec: Record<string, unknown> | null | undefined): { parts: string[]; names: Record<string, string> } {
  const ignore = spec?.ignore, partNames = spec?.partNames;
  const parts = Array.isArray(ignore) ? (ignore as unknown[]).filter((s): s is string => typeof s === 'string' && !!s.trim()).map(s => s.trim()) : [];
  const had = partNames && typeof partNames === 'object' && !Array.isArray(partNames) ? partNames as Record<string, unknown> : {};
  const names: Record<string, string> = {};
  for (const p of parts) { const n = cleanPartName(had[p]); if (n) names[p] = n; }
  return { parts, names };
}

/** The words each part is shown by, in its order: its own, else named from its selector; the same words twice are told apart by a number. */
export function shownNames(parts: string[], names: Record<string, string>): string[] {
  const plain = parts.map(p => names[p] || partNameOf(p));
  const seen = new Map<string, number>();
  return plain.map(n => { const k = (seen.get(n) || 0) + 1; seen.set(n, k); return k > 1 || plain.filter(x => x === n).length > 1 ? `${n} (${k})` : n; });
}

/**
 * A value with these parts left out. `names` only of the parts in the list; `partNames` written only
 * when some part has words, and `ignore` as `keepEmptyIgnore` says when there are none (a picture
 * step has always written `ignore: []`; a scan of today has no `ignore`), so a step that is saved
 * without a change of its parts keeps its value.
 */
export function withParts(spec: Record<string, unknown>, parts: string[], names: Record<string, string>, { keepEmptyIgnore = false } = {}): Record<string, unknown> {
  // `ignore` stays in its own place when the value had it, so the text of a value saved unchanged is the same.
  const out: Record<string, unknown> = { ...spec, ignore: parts };
  if (!parts.length && !keepEmptyIgnore) delete out.ignore;
  const kept: Record<string, string> = {};
  for (const p of parts) { const n = cleanPartName(names[p]); if (n) kept[p] = n; }
  if (Object.keys(kept).length) out.partNames = kept; else delete out.partNames;
  return out;
}
