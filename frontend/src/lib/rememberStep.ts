// "Remember a value" added on the test page (`remember`, runner elementFacts.js rememberFrom and browserSteps.js
// rememberPageValue): from the window or the page, by a name as the browser's console takes it, or from an element.
import { isPageValueName } from './pageValueName.ts';
import { isGeneratedName } from './generatedValues.ts';

/** The values of the window and the page most tests want: chosen, not typed. '' is any other, by its name. */
export const PAGE_VALUES: { js: string; label: string; name: string }[] = [
  { js: 'window.innerHeight', label: 'The window’s height', name: 'WINDOW_HEIGHT' },
  { js: 'window.innerWidth', label: 'The window’s width', name: 'WINDOW_WIDTH' },
  { js: 'document.documentElement.scrollHeight', label: 'The whole page’s height', name: 'PAGE_HEIGHT' },
  { js: 'window.scrollY', label: 'How far down the page is scrolled', name: 'SCROLLED' },
  { js: 'document.title', label: 'The page’s title', name: 'PAGE_TITLE' },
  { js: '', label: 'Another value of window or document…', name: '' },
];
/** What to keep of an element. */
export const KEEPS: { value: string; label: string; name: string }[] = [
  { value: 'text', label: 'The text it shows', name: 'TEXT' }, { value: 'height', label: 'Its height', name: 'HEIGHT' }, { value: 'width', label: 'Its width', name: 'WIDTH' },
  { value: 'value', label: 'What the field holds', name: 'VALUE' }, { value: 'attribute', label: 'One of its attributes…', name: 'ATTRIBUTE' },
];
export const normalizeName = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^[_0-9]+/, '');

/** A name no other step has: WINDOW_HEIGHT, then WINDOW_HEIGHT_2. */
export function freeName(wanted: string, taken: string[]): string {
  const base = normalizeName(wanted).replace(/_+$/, '').slice(0, 40).replace(/_+$/, '') || 'VALUE';
  for (let n = 1; ; n++) { const name = n === 1 ? base : `${base}_${n}`; if (!taken.includes(name) && !isGeneratedName(name)) return name; }
}
/** The name offered for a value: from the preset, the last part of the name typed, or the element's words and what is kept of it. */
export function suggestedName(from: { js?: string; keep?: string; words?: string }, taken: string[]): string {
  if (from.js != null) return freeName(PAGE_VALUES.find(p => p.js === from.js)?.name || (from.js.match(/[\p{L}\p{N}_$]+/gu) || []).pop()?.replace(/([a-z])([A-Z])/g, '$1_$2') || 'VALUE', taken);
  const keep = KEEPS.find(k => k.value === from.keep)?.name || 'VALUE';
  return freeName(from.words ? (keep === 'TEXT' ? from.words : `${from.words} ${keep}`) : keep, taken);
}
export function nameProblem(name: string, taken: string[]): string | null {
  return !name ? 'Give the value a name.' : !/^[A-Z][A-Z0-9_]*$/.test(name) ? 'A name has capital letters, digits and _ only, and starts with a letter.' : isGeneratedName(name) ? 'That name is one a run fills in by itself.' : taken.includes(name) ? 'Another step of this test remembers a value under this name.' : null;
}
export function pageValueProblem(js: string): string | null {
  const v = js.trim();
  if (!v) return 'Write the name of the value, such as window.innerHeight.';
  return v.includes('[*]') ? 'Write which entry, such as dataLayer[0].event: one value is remembered.' : v.includes('{{') || !isPageValueName(v) ? 'Write only the name of the value, such as window.innerHeight or digitalData.page.name: no brackets ( ), no = and no spaces.' : null;
}
/** The step's value for what an element keeps. */
export function elementSpec(name: string, keep: string, attribute: string, target: string) {
  return { name, ...(keep === 'height' || keep === 'width' ? { from: 'size' as const, size: keep as 'height' | 'width' } : keep === 'attribute' ? { from: 'attribute' as const, attribute: attribute.trim() } : { from: keep as 'text' | 'value' }), target };
}
