// "Remember a value" added on the test page (`remember`, runner elementFacts.js rememberFrom and browserSteps.js
// rememberPageValue): from the window or the page, by a name as the browser's console takes it, or from an element.
import { isPageValueName } from './pageValueName.ts';
import { isGeneratedName } from './generatedValues.ts';
import { OTHER_FRAME, sameFrame } from './sizeRule.ts';
import { NUMBER_PART, type OtherElement, type RememberSpec } from './stepWords.js';

/** The values of the window and the page most tests want: chosen, not typed. '' is any other, by its name. */
export const PAGE_VALUES: { js: string; label: string; name: string }[] = [
  { js: 'window.innerHeight', label: 'The window’s height', name: 'WINDOW_HEIGHT' },
  { js: 'window.innerWidth', label: 'The window’s width', name: 'WINDOW_WIDTH' },
  { js: 'document.documentElement.scrollHeight', label: 'The whole page’s height', name: 'PAGE_HEIGHT' },
  { js: 'window.scrollY', label: 'How far down the page is scrolled', name: 'SCROLLED' },
  { js: 'document.title', label: 'The page’s title', name: 'PAGE_TITLE' },
  { js: '', label: 'Another value of window or document…', name: '' },
];
/** What to keep of an element, in groups, and how the step says it (runner elementFacts.js rememberFrom, elementValues.js). */
type Saved = Pick<RememberSpec, 'from' | 'size' | 'property' | 'style' | 'state' | 'of' | 'order' | 'attribute'>;
export interface Keep { value: string; label: string; name: string; group: string; spec: Saved; hint?: string }
const keepOf = (group: string, rows: [string, string, string, Saved, string?][]): Keep[] => rows.map(([value, label, name, spec, hint]) => ({ value, label, name, group, spec, hint }));
const LIKE = 'All the ones like it that are shown: the same place in every card or row.';
export const KEEPS: Keep[] = [
  ...keepOf('Text', [
    ['text', 'The text it shows', 'TEXT', { from: 'text' }], ['value', 'What the field holds', 'VALUE', { from: 'value' }],
    ['link', 'Its link', 'LINK', { from: 'attribute', attribute: 'href' }], ['image', 'Its image address', 'IMAGE', { from: 'attribute', attribute: 'src' }],
    ['attribute', 'One of its attributes…', 'ATTRIBUTE', { from: 'attribute' }]]),
  ...keepOf('This one and the ones like it', [
    ['count', 'How many there are', 'COUNT', { from: 'like', of: 'count' }, LIKE], ['texts', 'All their texts, in the order shown', 'TEXTS', { from: 'like', of: 'texts' }, LIKE],
    ['textsAny', 'All their texts, whatever the order', 'TEXTS', { from: 'like', of: 'texts', order: 'any' }, 'Kept in alphabetical order, so the same texts in another order compare as the same.'],
    ['lowest', 'The lowest number', 'LOWEST', { from: 'like', of: 'lowest' }, LIKE], ['highest', 'The highest number', 'HIGHEST', { from: 'like', of: 'highest' }, LIKE], ['total', 'Their numbers added up', 'TOTAL', { from: 'like', of: 'total' }, LIKE]]),
  ...keepOf('Size and place, in pixels', [
    ['height', 'Its height', 'HEIGHT', { from: 'size', size: 'height' }], ['width', 'Its width', 'WIDTH', { from: 'size', size: 'width' }],
    ['content', 'The height of all its content', 'CONTENT_HEIGHT', { from: 'property', property: 'scrollHeight' }, 'With the part that has to be scrolled to. More than its height means that it scrolls.'],
    ['scrolled', 'How far it is scrolled down', 'SCROLLED', { from: 'property', property: 'scrollTop' }], ['top', 'Its distance from the top of the window', 'TOP', { from: 'size', size: 'y' }], ['left', 'Its distance from the left of the window', 'LEFT', { from: 'size', size: 'x' }],
    ['gap', 'The gap to another element…', 'GAP', { from: 'gap' }, 'Below 0 when the two overlap.']]),
  ...keepOf('Yes or no', [
    ['shown', 'Whether it is shown', 'SHOWN', { from: 'state', state: 'shown' }, 'Keeps yes or no. Not being there is “no”, and the step passes.'], ['ticked', 'Whether it is ticked', 'TICKED', { from: 'state', state: 'ticked' }, 'Keeps yes or no.'],
    ['enabled', 'Whether it can be clicked', 'ENABLED', { from: 'state', state: 'enabled' }, 'Keeps yes or no.'], ['inView', 'Whether it can be seen without scrolling', 'IN_VIEW', { from: 'state', state: 'inView' }, 'Keeps yes or no.']]),
  ...keepOf('Look', [
    ['color', 'Its text colour', 'COLOR', { from: 'style', style: 'color' }], ['background', 'Its background colour', 'BACKGROUND', { from: 'style', style: 'background-color' }], ['fontSize', 'Its text size', 'FONT_SIZE', { from: 'style', style: 'font-size' }],
    ['style', 'Another style…', 'STYLE', { from: 'style' }]]),
  ...keepOf('Time', [['time', 'How many seconds until it is shown', 'SECONDS', { from: 'time' }, 'Counted from the last click, typing or page the test opened. Put it right after that step, with no wait between.']]),
];
/** The ones that ask for a name of their own, and what the field is called. */
export const KEEP_NAMES: Record<string, { label: string; example: string; missing: string }> = {
  attribute: { label: 'Attribute name', example: 'data-id', missing: 'Write the attribute’s name, such as data-id' },
  style: { label: 'Style name', example: 'border-radius', missing: 'Write the style’s name, such as border-radius' },
};
/** The ones a part can be taken of. */
export const KEEPS_WITH_PART = new Set(['text', 'value', 'link', 'image', 'attribute', 'texts', 'textsAny', 'lowest', 'highest', 'total', 'other']);
/** What a choice still needs, or null. */
export function keepProblem(keep: string, more: { called: string; other?: OtherElement }, frame?: unknown[] | null): string | null {
  if (KEEP_NAMES[keep] && !more.called.trim()) return KEEP_NAMES[keep].missing;
  if (keep !== 'gap') return null;
  return !more.other ? 'Choose the other element.' : sameFrame(frame, more.other.frameChain) ? null : OTHER_FRAME;
}
/** Which of them a step keeps; 'other' for what only a step from code asks. */
export function keptBy(s: RememberSpec): string {
  if (!s.from || s.from === 'content') return 'text';
  if (s.from === 'raw') return 'value';
  const same = (k: Keep) => (Object.keys(k.spec) as (keyof Saved)[]).every(f => k.spec[f] === s[f]) && !(k.value === 'texts' && s.order);
  return KEEPS.find(k => !KEEP_NAMES[k.value] && same(k))?.value ?? (s.from === 'attribute' || s.from === 'style' ? s.from : 'other');
}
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
/**
 * A name the environment or a recorded secret has too. A run gives the steps after this one the remembered value
 * (backend lib/variables.js rememberedForSure), unless a step before it uses the name or it may not be remembered at all:
 * then the given value is put in everywhere, and the name cannot be used. `at`: the place in the test (the step's number,
 * or the step it goes after plus a half); `unsure`: the step is optional or lets its failure pass.
 */
export function nameAlsoGiven(name: string, given: string[], steps: { sequence: number; action_type: string | null }[], at: number, unsure = false): { problem?: string; note?: string } {
  if (!name || !given.includes(name)) return {};
  const before = steps.filter(s => Number(s.sequence) < at);
  const used = new RegExp(`\\{\\{\\s*${name}\\s*\\}\\}`);
  const depth = before.reduce((n, s) => n + (s.action_type === 'block-start' ? 1 : s.action_type === 'block-end' ? -1 : 0), 0);
  if (unsure || depth > 0 || before.some(s => used.test(JSON.stringify(s)))) return { problem: 'The environment or a recorded secret already gives a value of this name, and later steps would get that one. Choose another name.' };
  return { note: 'The environment or a recorded secret has a value of this name too. Steps after this one use the remembered value.' };
}
export function pageValueProblem(js: string): string | null {
  const v = js.trim();
  if (!v) return 'Write the name of the value, such as window.innerHeight.';
  return v.includes('[*]') ? 'Write which entry, such as dataLayer[0].event: one value is remembered.' : v.includes('{{') || !isPageValueName(v) ? 'Write only the name of the value, such as window.innerHeight or digitalData.page.name: no brackets ( ), no = and no spaces.' : null;
}
/** The step's value for what an element keeps. */
export function elementSpec(name: string, keep: string, called: string, target: string, more: Partial<RememberSpec> = {}): RememberSpec {
  const spec = KEEPS.find(k => k.value === keep)?.spec ?? { from: 'text' as const };
  return { name, ...spec, ...(keep === 'attribute' ? { attribute: called.trim() } : keep === 'style' ? { style: called.trim().toLowerCase() } : {}), ...more, target };
}

/** What kind of value a step keeps, to offer it only where it fits: pixels, a number, yes or no, a text, or not known before a run. */
export function keptKind(step: { action_type?: string | null; value?: string | null } | undefined): 'pixels' | 'number' | 'yesno' | 'text' | 'unknown' {
  let s: RememberSpec;
  try { s = JSON.parse(step?.value || '{}'); } catch { return 'unknown'; }
  if (step?.action_type !== 'remember') return 'unknown';
  if (s.from === 'state') return 'yesno';
  if (s.from === 'size' || s.from === 'gap' || (s.from === 'property' && /^(scroll|client|offset)(Height|Width|Top|Left)$/.test(s.property || ''))) return 'pixels';
  if (s.from === 'time' || s.from === 'count' || (s.from === 'like' && s.of !== 'texts')) return 'number';
  if (s.from === 'js') return /(^|\.)(title|URL|href|host|hostname|pathname|language|userAgent)$/.test(s.js || '') ? 'text' : /(Height|Width|scrollX|scrollY)$/.test(s.js || '') ? 'pixels' : 'unknown';
  if (s.from === 'like' || s.from === 'style' || (s.from === 'attribute' && /^(href|src)$/.test(s.attribute || ''))) return s.from === 'style' && s.pattern ? 'unknown' : 'text';
  return s.pattern === NUMBER_PART ? 'number' : 'unknown';
}
/** The remembered names a size can be set against: not a price, a time, a yes or no. */
export const sizesAmong = (steps: { action_type?: string | null; value?: string | null }[], names: string[]) => names.filter(n => {
  const step = steps.find(s => { try { return s.action_type === 'remember' && JSON.parse(s.value || '{}').name === n; } catch { return false; } });
  return !step || ['pixels', 'unknown'].includes(keptKind(step));
});
/** The name offered when what is kept changes: HEIGHT becomes GAP, CARD_HEIGHT becomes CARD_GAP. Null when the name says nothing of what it kept. */
export function renamedFor(name: string, was: string, now: string, taken: string[]): string | null {
  const from = KEEPS.find(k => k.value === was)?.name, to = KEEPS.find(k => k.value === now)?.name;
  const stem = from && to && from !== to ? name.match(new RegExp(`^(.*?_)?${from}(_\\d+)?$`)) : null;
  return stem ? freeName(`${stem[1] || ''}${to}`, taken.filter(t => t !== name)) : null;
}
/** A remembered value as a run shows it: “336” and its unit, and what a gap below 0 means. */
export function withUnit(spec: RememberSpec, value: string): { unit: string; more?: string } {
  const n = Number(value);
  if (!Number.isFinite(n) || spec.pattern) return { unit: '' };
  if (spec.from === 'time') return { unit: value === '1' ? ' second' : ' seconds' };
  if (spec.from === 'gap' && n < 0) return { unit: ' pixels', more: `The two overlap by ${String(-n)} pixels.` };
  return { unit: keptKind({ action_type: 'remember', value: JSON.stringify(spec) }) === 'pixels' && spec.from !== 'js' ? ' pixels' : '' };
}
