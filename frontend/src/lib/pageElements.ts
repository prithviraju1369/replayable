// Page elements on the dashboard: the words and the small sums (pure; the calls are in pageElementData.ts).
// The server's rules are in backend/src/lib/pageElements.js.
export const MOST_SELECTORS = 7;

export interface AlikeElement { id: string; name: string; version: number; locators: string[]; inTest: string | null; tests: number; changedAt: string | null }
export interface PageElement {
  id: string; name: string; site: string; /** every website its steps are on */ sites: string[]; page: string | null; locators: string[]; frameChain: unknown[] | null; version: number;
  steps: number; tests: number; /** one of them */ inTest: string | null; projects: number; changedAt: string | null; changedBy: string | null; createdAt: string; alike: AlikeElement[];
}
export interface ElementUse { actionId: string; site: string; sequence: number; words: string; actionType: string; sessionId: string; test: string; helper: boolean; projectId: string; project: string }

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** "8 steps in 5 tests", "1 step in 1 test", "no test". */
export function usedIn(e: { steps: number; tests: number }): string {
  return e.steps ? `${count(e.steps, 'step', 'steps')} in ${count(e.tests, 'test', 'tests')}` : 'no test';
}
export const testsWord = (n: number) => count(n, 'test', 'tests');
export const stepsWord = (n: number) => count(n, 'step', 'steps');

/** "nike.com and hp.com", "nike.com, hp.com and 2 more". */
export function sitesText(sites: string[]): string {
  if (!sites.length) return 'Website not known';
  if (sites.length === 1) return sites[0];
  return sites.length === 2 ? `${sites[0]} and ${sites[1]}` : `${sites[0]}, ${sites[1]} and ${sites.length - 2} more`;
}

const NAME = /\{\{([A-Z][A-Z0-9_]*)\}\}/g;
export const variablesIn = (list: string[]): string[] => [...new Set(list.flatMap(s => [...s.matchAll(NAME)].map(m => m[1])))];

// A day written out in a selector: "Wed Dec 23 2026", "December 23, 2026", "2026-12-23", "23/12/2026".
const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const WRITTEN_DAY = new RegExp(`(?:\\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,? +)?(?:\\b${MONTH} +\\d{1,2}\\b|\\b\\d{1,2} +${MONTH}\\b)(?:,? +20\\d\\d\\b)?|\\b20\\d\\d-\\d\\d-\\d\\d\\b|\\b\\d{1,2}[/.]\\d{1,2}[/.]20\\d\\d\\b`);
/** The date a selector holds as text, so that it finds that one day only; null when none does. */
export function dateIn(list: string[]): string | null {
  for (const s of list) { const m = s.match(WRITTEN_DAY); if (m) return m[0].trim(); }
  return null;
}

// Only a place on the page ("the first button of the body"): on another version of the page something else
// is there, and it would be taken before the old selectors are tried.
const PLACE = /^\/{1,2}[a-z][\w-]*(\[\d+\])?(\/{1,2}[a-z][\w-]*(\[\d+\])?)*$|^(a|button|input|select|textarea|div|span|img|iframe|form|label|li|ul|p|h[1-6]|svg|table|tr|td)$/i;
/** The new selectors with the old ones behind them, at most seven: new first, since the first counts most. */
export function withBackup(copied: string[], old: string[]): string[] {
  const sure = copied.filter(l => !PLACE.test(l));
  const fresh = sure.length ? sure : copied.slice(0, 1);
  const more = old.filter(o => !fresh.includes(o));
  const room = Math.min(more.length, Math.max(MOST_SELECTORS - fresh.length, 3));
  return [...fresh.slice(0, MOST_SELECTORS - room), ...more.slice(0, room)];
}

const quote = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * Variables the old selectors had, put back into the new ones in place of what the page showed when the
 * element was copied ("Wed Dec 23 2026" → {{FORMAT_DATE}}). `put`: which, for which text; `left`: variables
 * for which no place was found.
 */
export function putVariablesBack(fresh: string[], old: string[]): { locators: string[]; put: { name: string; text: string }[]; left: string[] } {
  // Old selectors kept as backup say nothing about the new ones.
  const added = fresh.filter(l => !old.includes(l));
  const wanted = added.length ? variablesIn(old).filter(n => !variablesIn(added).includes(n)) : [];
  if (!wanted.length) return { locators: fresh, put: [], left: [] };
  const found = new Map<string, string>();
  let locators = [...added];
  for (const o of old) {
    const names = [...o.matchAll(NAME)].map(m => m[1]);
    if (!names.length) continue;
    // The old selector as a pattern; first whole, then only the piece in quotes around each variable.
    const pattern = new RegExp(`^${o.split(NAME).map((p, i) => (i % 2 ? '(.{1,80}?)' : quote(p))).join('')}$`);
    locators = locators.map(l => {
      const m = l.match(pattern);
      if (!m) return l;
      names.forEach((n, i) => { if (!found.has(n)) found.set(n, m[i + 1]); });
      return o;
    });
    for (const piece of o.matchAll(/([\w-]+\s*=\s*)(["'])((?:(?!\2).)*\{\{[A-Z][A-Z0-9_]*\}\}(?:(?!\2).)*)\2/g)) {
      const own = [...piece[3].matchAll(NAME)].map(m => m[1]);
      const near = new RegExp(`${quote(piece[1].trim())}\\s*(["'])${piece[3].split(NAME).map((p, i) => (i % 2 ? '([^"\']{1,80}?)' : quote(p))).join('')}\\1`);
      for (const l of locators) {
        const m = l.match(near);
        // "text = '23'" may be any text: a date, or the same kind of text, is what a label holds.
        if (m && !/^(normalize-space\(\.\)|text\(\)|\.)/.test(piece[1])) own.forEach((n, i) => { if (!found.has(n) && !m[i + 2].includes('{{')) found.set(n, m[i + 2]); });
      }
    }
  }
  // The same text elsewhere in the new selectors, when it is long enough to be no accident.
  for (const [name, text] of found) if (text.length >= 6) locators = locators.map(l => l.split(text).join(`{{${name}}}`));
  const now = variablesIn(locators);
  if (now.length) {
    // The element is another one in each run: a selector without the variable ("the 21", "the first
    // day") would find the wrong one, and a run leaves it out anyway. One that still has a piece of
    // the old text ('21' of "Mon Dec 21 2026") goes as well, when another is left.
    locators = [...locators, ...old.filter(o => !fresh.includes(o))].filter(l => variablesIn([l]).length);
    const pieces = [...found.values()].flatMap(t => t.split(/[\s,]+/)).filter(Boolean);
    const clean = locators.filter(l => !pieces.some(t => new RegExp(`(["'])${quote(t)}\\1`).test(l)));
    if (clean.length) locators = clean;
  }
  locators = [...new Set([...locators, ...fresh.filter(l => old.includes(l))])];
  return { locators: now.length ? locators : fresh, put: [...found].filter(([n]) => now.includes(n)).map(([name, text]) => ({ name, text })), left: wanted.filter(n => !now.includes(n)) };
}

/** "in “Book a room” and 2 more tests": tells two elements of one name apart. */
export function whereText(e: { inTest: string | null; tests: number }): string {
  return !e.inTest ? 'in no test' : `in “${e.inTest}”${e.tests > 1 ? ` and ${testsWord(e.tests - 1) === '1 test' ? '1 more test' : `${e.tests - 1} more tests`}` : ''}`;
}

/** Whether a selector can be read at all. Only what is plainly XPath or CSS is looked at; a browser is needed. */
export function unreadable(selector: string): boolean {
  if (typeof document === 'undefined') return false;
  const s = selector.trim().replace(NAME, '1');
  try {
    if (/^(\/|\(+\/|\.\/)/.test(s)) { document.createExpression(s); return false; }
    if (/^[.#[*]|^[a-z][\w-]*[.#[:>\s]/i.test(s) && !/^[a-z]+=|>>/i.test(s) && /[.#[\]>:]/.test(s)) { document.createDocumentFragment().querySelector(s); }
    return false;
  } catch { return true; }
}

type Joinable = { tests: number; changedAt: string | null };
/** Of two that become one, which leads: the one changed last, since it fits the site as it is now; else the one more tests use. */
export function leads(a: Joinable, b: Joinable): boolean {
  const at = (e: Joinable) => (e.changedAt ? new Date(e.changedAt).getTime() : 0);
  return at(a) !== at(b) ? at(a) > at(b) : a.tests >= b.tests;
}

export type ElementFilter = 'all' | 'alike' | 'date' | 'unused';
export function inFilter(e: PageElement, f: ElementFilter): boolean {
  return f === 'alike' ? e.alike.length > 0 : f === 'date' ? dateIn(e.locators) !== null : f === 'unused' ? e.steps === 0 : true;
}
export function matches(e: PageElement, typed: string): boolean {
  const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const text = [e.name, ...e.sites, e.page || '', ...e.locators].join('\n').toLowerCase();
  return words.every(w => text.includes(w));
}
