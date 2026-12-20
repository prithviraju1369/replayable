// The "things" a design check can compare, in the words a person reads. The ids are the
// engine's and the server's (a server test reads THING_GROUPS from this file's text, so keep it a
// plain object literal of string arrays, in this order).

export const THING_GROUPS = {
  color: ['color', 'backgroundColor', 'opacity'],
  typography: ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'fontStyle', 'textAlign', 'textDecoration', 'textTransform'],
  border: ['borderRadius', 'borderWidth', 'borderColor'],
  size: ['width', 'height'],
  spacing: ['padding', 'gap'],
};

export type ThingGroupId = keyof typeof THING_GROUPS;

export const GROUP_LABELS: Record<ThingGroupId, string> = {
  color: 'Colour',
  typography: 'Typography',
  border: 'Border',
  size: 'Size',
  spacing: 'Spacing',
};

export const GROUP_IDS = Object.keys(THING_GROUPS) as ThingGroupId[];

/** All 19 things, in the order of the groups. */
export const THING_IDS: string[] = GROUP_IDS.flatMap(g => THING_GROUPS[g]);

/** What is compared when nobody chose: all of colour, typography and border. */
export const DEFAULT_THINGS: string[] = [...THING_GROUPS.color, ...THING_GROUPS.typography, ...THING_GROUPS.border];

export const THING_LABELS: Record<string, string> = {
  color: 'Text colour',
  backgroundColor: 'Background',
  opacity: 'Opacity',
  fontFamily: 'Font',
  fontSize: 'Font size',
  fontWeight: 'Weight',
  lineHeight: 'Line height',
  letterSpacing: 'Letter spacing',
  fontStyle: 'Italic',
  textAlign: 'Alignment',
  textDecoration: 'Underline',
  textTransform: 'Capitals',
  borderRadius: 'Corner radius',
  borderWidth: 'Border width',
  borderColor: 'Border colour',
  width: 'Width',
  height: 'Height',
  padding: 'Padding',
  gap: 'Gap',
};

const SIDE_LABELS: Record<string, string> = {
  paddingLeft: 'Left padding',
  paddingRight: 'Right padding',
  paddingTop: 'Top padding',
  paddingBottom: 'Bottom padding',
  borderTopLeftRadius: 'Top left corner',
  borderTopRightRadius: 'Top right corner',
  borderBottomLeftRadius: 'Bottom left corner',
  borderBottomRightRadius: 'Bottom right corner',
};

/** The name of a result row's `property`: the thing's label, or a side of it ("Left padding", "Top left corner"). */
export function propertyLabel(property: string): string {
  if (SIDE_LABELS[property]) return SIDE_LABELS[property];
  if (THING_LABELS[property]) return THING_LABELS[property];
  const words = String(property || '').replace(/([A-Z])/g, ' $1').trim().toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Something';
}

/** The ids as known things, in the order of the groups. */
export function knownThings(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  return THING_IDS.filter(id => ids.includes(id));
}

/** Every thing of the named groups, in the order of the groups. */
export function thingsOfGroups(groups: unknown): string[] {
  if (!Array.isArray(groups)) return [];
  return GROUP_IDS.filter(g => groups.includes(g)).flatMap(g => THING_GROUPS[g]);
}

/** A tick on or off; null when that would leave nothing ticked. */
export function toggleThing(current: string[], id: string): string[] | null {
  const next = current.includes(id) ? current.filter(t => t !== id) : [...current, id];
  const known = knownThings(next);
  return known.length ? known : null;
}

/** "1 thing" / "13 things" */
export function thingsCount(n: number): string {
  return `${n} ${n === 1 ? 'thing' : 'things'}`;
}

// ---------- A design check and its result ----------
// A design check (a `visual-check` step) names its own Figma file and design and compares it with
// one or several parts of the page; what is compared is the test's choice unless the design has its own.

export interface CheckPart {
  key: string;
  elementSelector: string;
  elementSelectors: string[];
  elementText?: string;
  elementLabel?: string;
  off: boolean;
}

function plural(n: number, one: string, many = `${one}s`): string { return `${n} ${n === 1 ? one : many}`; }

/** The parts of the page a design check compares: its `parts`, or the one made of the top-level fields on an older check. */
export function partsOfCheck(vcd: any): CheckPart[] {
  const list = Array.isArray(vcd?.parts) ? vcd.parts.filter((p: any) => p && typeof p === 'object') : [];
  if (list.length) {
    return list.map((p: any, i: number) => {
      const selector = String(p.elementSelector || (Array.isArray(p.elementSelectors) ? p.elementSelectors[0] : '') || '');
      const selectors: string[] = Array.isArray(p.elementSelectors) && p.elementSelectors.length ? p.elementSelectors.map(String) : selector ? [selector] : [];
      return { key: String(p.key || `p${i + 1}`), elementSelector: selector, elementSelectors: selectors, elementText: p.elementText || undefined, elementLabel: p.elementLabel || undefined, off: p.off === true };
    });
  }
  const selector = String(vcd?.elementSelector || (Array.isArray(vcd?.elementSelectors) ? vcd.elementSelectors[0] : '') || '');
  const selectors: string[] = Array.isArray(vcd?.elementSelectors) && vcd.elementSelectors.length ? vcd.elementSelectors.map(String) : selector ? [selector] : [];
  return [{ key: 'p1', elementSelector: selector, elementSelectors: selectors, elementText: vcd?.elementText || undefined, elementLabel: vcd?.elementLabel || undefined, off: false }];
}

function partToData(p: CheckPart): Record<string, unknown> {
  const out: Record<string, unknown> = { key: p.key, elementSelector: p.elementSelector, elementSelectors: p.elementSelectors };
  if (p.elementText) out.elementText = p.elementText;
  if (p.elementLabel) out.elementLabel = p.elementLabel;
  if (p.off) out.off = true;
  return out;
}

/** The check's data with these parts written back, the top-level fields equal to the first part. */
function withParts(vcd: any, parts: CheckPart[]): any {
  const next: any = { ...vcd, parts: parts.map(partToData) };
  const first = parts[0];
  if (first) {
    next.elementSelector = first.elementSelector;
    next.elementSelectors = first.elementSelectors;
    if (first.elementText) next.elementText = first.elementText; else delete next.elementText;
    if (first.elementLabel) next.elementLabel = first.elementLabel; else delete next.elementLabel;
  }
  return next;
}

/** Switch one part off or on. */
export function setPartOff(vcd: any, key: string, off: boolean): any {
  return withParts(vcd, partsOfCheck(vcd).map(p => (p.key === key ? { ...p, off } : p)));
}

/** A new selector for the first part (what the "Technical details" editor changes). */
export function setFirstSelector(vcd: any, selector: string): any {
  const parts = partsOfCheck(vcd);
  if (!parts.length) return { ...vcd, elementSelector: selector, elementSelectors: [selector] };
  const first = parts[0];
  const selectors = [selector, ...first.elementSelectors.filter(s => s !== selector && s !== first.elementSelector)];
  return withParts(vcd, [{ ...first, elementSelector: selector, elementSelectors: selectors }, ...parts.slice(1)]);
}

export type ThingsChoice = 'design' | 'test' | 'default';

/** What a design compares: its own choice, else the test's, else the standard set. */
export function effectiveThings(vcd: any, testChoice: string[] | null | undefined): { things: string[]; choice: ThingsChoice } {
  const own = knownThings(vcd?.compareThings);
  if (own.length) return { things: own, choice: 'design' };
  const groups = thingsOfGroups(vcd?.compareGroups);
  if (groups.length) return { things: groups, choice: 'design' };
  const test = knownThings(testChoice);
  if (test.length) return { things: test, choice: 'test' };
  return { things: [...DEFAULT_THINGS], choice: 'default' };
}

/** The test's own choice or the standard set. */
export function testThings(testChoice: string[] | null | undefined): string[] {
  const test = knownThings(testChoice);
  return test.length ? test : [...DEFAULT_THINGS];
}

/** The check's data with its own choice (both old and new forms replaced). */
export function withOwnThings(vcd: any, things: string[]): any {
  const next = { ...vcd, compareThings: knownThings(things) };
  delete next.compareGroups;
  return next;
}

/** "Use the test's choice": removes both forms of an own choice. */
export function withoutOwnThings(vcd: any): any {
  const next = { ...vcd };
  delete next.compareThings;
  delete next.compareGroups;
  return next;
}

export function hasOwnThings(vcd: any): boolean {
  return knownThings(vcd?.compareThings).length > 0 || thingsOfGroups(vcd?.compareGroups).length > 0;
}

const CHOICE_WORDS: Record<ThingsChoice, string> = { design: 'chosen for this design', test: 'the test’s choice', default: 'the standard set' };
export function choiceWords(choice: string | null | undefined): string {
  return CHOICE_WORDS[(choice as ThingsChoice)] || CHOICE_WORDS.default;
}

/** Few things are named ("Font size only", "Font size and Text colour"), many are counted ("7 things"). */
export function thingsSaid(things: string[]): string {
  const names = (Array.isArray(things) ? things : []).map(id => THING_LABELS[id]).filter(Boolean);
  if (!names.length || names.length > 3) return thingsCount(Array.isArray(things) ? things.length : 0);
  return names.length === 1 ? `${names[0]} only` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** What a design compares, in words a person can check: "Font size only, chosen for this design",
 *  "15 things: colour, typography and border (the standard set)". */
export function choiceSaid(things: string[], choice: string | null | undefined): string {
  if ((choice || 'default') === 'default') return `${thingsCount(things.length)}: colour, typography and border (the standard set)`;
  return `${thingsSaid(things)}, ${choiceWords(choice)}`;
}

/** "7 things, chosen for this design" */
export function thingsLine(count: number, choice: string | null | undefined): string {
  return `${thingsCount(count)}, ${choiceWords(choice)}`;
}

/** "3 designs, 5 parts of the page. Switch a part off to leave it out." */
export function designsIntro(designs: number, parts: number): string {
  return `${plural(designs, 'design')}, ${plural(parts, 'part')} of the page. Switch a part off to leave it out.`;
}

/** "13 of 19 compared" */
export function comparedLine(count: number): string { return `${count} of ${THING_IDS.length} compared`; }

export function groupCount(selected: string[], group: string): { on: number; of: number } {
  const ids = (GROUP_IDS as string[]).includes(group) ? thingsOfGroups([group]) : [];
  return { on: ids.filter(id => selected.includes(id)).length, of: ids.length };
}

export function figmaLinkOf(vcd: any): string | null {
  if (!vcd?.figmaFileKey) return null;
  const node = String(vcd.figmaNodeId || '').replace(/:/g, '-');
  return `https://www.figma.com/design/${vcd.figmaFileKey}${node ? `?node-id=${node}` : ''}`;
}

export function designName(vcd: any): string {
  return [vcd?.figmaNodeName, vcd?.label].find(v => typeof v === 'string' && v.trim())?.trim() || 'Design';
}

export function figmaFileLine(fileName: string | null | undefined): string {
  return fileName && String(fileName).trim() ? `Figma: ${String(fileName).trim()}` : 'Figma';
}

// ---------- Values ----------

const COLOUR = new RegExp('^rgba?' + '\\(\\s*([\\d.]+)\\s*,\\s*([\\d.]+)\\s*,\\s*([\\d.]+)\\s*(?:,\\s*([\\d.]+)\\s*)?\\)$', 'i');

/** A colour value as it is shown: `#RRGGBB`, with " at 50%" under full alpha; null when the value is not a colour. */
export function readColour(value: unknown): { hex: string; none: boolean; text: string } | null {
  const m = typeof value === 'string' ? value.trim().match(COLOUR) : null;
  if (!m) return null;
  const channel = (s: string) => Math.max(0, Math.min(255, Math.round(Number(s)))).toString(16).padStart(2, '0');
  const alpha = m[4] === undefined ? 1 : Math.max(0, Math.min(1, Number(m[4])));
  const hex = `#${channel(m[1])}${channel(m[2])}${channel(m[3])}`.toUpperCase();
  if (alpha === 0) return { hex, none: true, text: 'no colour' };
  const text = alpha < 1 ? `${hex} at ${Math.round(alpha * 100)}%` : hex;
  return { hex, none: false, text };
}

/** A value of a result row: a colour as `#RRGGBB`, a number without a tail of zeros, anything else as it is. */
// A length is said with its unit; a weight and an opacity are bare numbers.
const IN_PIXELS = /^(fontSize|lineHeight|letterSpacing|width|height|gap|padding\w*|border\w*Radius|borderRadius|borderWidth)$/;
export function formatDesignValue(value: unknown, property?: string): string {
  if (value === null || value === undefined || value === '') return '—';
  const unit = property && IN_PIXELS.test(property) ? ' px' : '';
  if (typeof value === 'number') return Number.isFinite(value) ? `${Number(value.toFixed(4))}${unit}` : String(value);
  const text = String(value).trim();
  const colour = readColour(text);
  if (colour) return colour.text;
  if (/^-?\d+(\.\d+)?$/.test(text)) return `${Number(Number(text).toFixed(4))}${unit}`;
  return text;
}

// ---------- A design result ----------

export type PartState = 'off' | 'missing' | 'different' | 'same';

export function partState(part: any): PartState {
  if (part?.off) return 'off';
  if (part?.found === false) return 'missing';
  if (Number(part?.differences) > 0) return 'different';
  return 'same';
}

export function isDesignResult(vc: any): boolean { return !!vc && vc.kind === 'design'; }

/** The line under a design check on the test page, from its last run; null when there is none to say. */
export function lastRunLine(vc: any): string | null {
  if (!isDesignResult(vc)) return null;
  if (vc.verdict === 'not-compared') {
    // The reason is the run's own, never a guess: a browser window that could not be made a
    // phone's width was once said here as "Figma could not be read" (third review, 2026-12-21).
    const code = vc.notCompared?.code;
    if (code === 'window-size') return 'Last run: not compared (the browser window could not be made that narrow)';
    if (code === 'no-design') return 'Last run: not compared (this check names no design or no part of the page)';
    return 'Last run: not compared (Figma could not be read)';
  }
  const parts: any[] = Array.isArray(vc.parts) ? vc.parts : [];
  if (vc.verdict === 'missing' || parts.some(p => partState(p) === 'missing')) return 'Last run: a part was not found';
  const differences = Number.isFinite(Number(vc.differences)) ? Number(vc.differences) : parts.reduce((n, p) => n + (Number(p.differences) || 0), 0);
  if (vc.verdict === 'different' || differences > 0) return `Last run: ${plural(differences, 'difference')}`;
  if (vc.verdict === 'same') return 'Last run: all the same';
  return null;
}

/** What a part says in the report: its words and tone. */
export function partOutcome(part: any, thingsCompared: number): { text: string; tone: 'warning' | 'success' | 'danger' | 'neutral' } {
  const state = partState(part);
  if (state === 'off') return { text: 'Switched off, not compared', tone: 'neutral' };
  if (state === 'missing') return { text: 'Not found on the page', tone: 'danger' };
  if (state === 'different') return { text: plural(Number(part.differences), 'difference'), tone: 'warning' };
  const n = Array.isArray(part?.rows) && part.rows.length ? part.rows.length : thingsCompared;
  // "values", not "things": a thing can be several values (the four sides of a padding), and Figma
  // gives none for some (a border on plain text), so this number is not the number of things ticked.
  // Fewer values than things ticked is said, so "15 things" beside "All 11" does not read as a gap.
  if (n > 1 && thingsCompared > n) return { text: `All ${n} values this design sets are the same`, tone: 'success' };
  return { text: n > 1 ? `All ${n} values the same` : 'The same', tone: 'success' };
}

/** "Figma: Practice shop · 7 things compared, chosen for this design" */
export function reportHeaderLine(vc: any): string {
  const file = figmaFileLine(vc?.design?.fileName);
  const n = Array.isArray(vc?.things) ? vc.things.length : 0;
  if (vc?.verdict === 'not-compared' || !n) return file;
  return `${file} · compared: ${choiceSaid(vc.things, vc?.choice)}`;
}

/** The design report's one line over a run: its pieces so the differences can be set in a strong tone. */
export function designReportSummary(comparisons: any[]): { designs: number; lead: string; outcome: string; hasDifferences: boolean; tail: string } | null {
  const list = comparisons.filter(isDesignResult);
  if (!list.length) return null;
  let compared = 0, differences = 0, differing = 0, missing = 0, notCompared = 0;
  for (const vc of list) {
    if (vc.verdict === 'not-compared') { notCompared++; continue; }
    const parts: any[] = Array.isArray(vc.parts) ? vc.parts : [];
    compared += Number.isFinite(Number(vc.partsCompared)) ? Number(vc.partsCompared) : parts.filter(p => partState(p) !== 'off').length;
    for (const p of parts) {
      const state = partState(p);
      if (state === 'missing') missing++;
      if (state === 'different') { differing++; differences += Number(p.differences) || 0; }
    }
  }
  const lead = `${plural(list.length, 'design')}, ${plural(compared, 'part')} of the page compared.`;
  const outcome = differences > 0 ? plural(differences, 'difference') : 'No differences';
  let tail = differences > 0 ? ` in ${plural(differing, 'part')}` : '';
  if (missing) tail += `, ${plural(missing, 'part')} not found`;
  if (notCompared) tail += `, ${plural(notCompared, 'design')} not compared`;
  return { designs: list.length, lead, outcome, hasDifferences: differences > 0, tail: `${tail}.` };
}

export function designReportText(comparisons: any[]): string {
  const s = designReportSummary(comparisons);
  return s ? `${s.lead} ${s.outcome}${s.tail}` : '';
}

/** What a design check's step is called in a run: a difference is said as that, not as a warning. */
export function designStepLabel(vc: any): string | null {
  if (!vc || vc.kind !== 'design') return null;
  if (vc.verdict === 'different') return 'Differs from the design';
  if (vc.verdict === 'not-compared') return 'Not compared';
  if (vc.verdict === 'same') return 'Same as the design';
  return null;
}

/** Parts that differ in exactly the same way are shown once: six prices with one font size are one
 *  block, not six. Parts keep their order; a part that is the same, missing or off stays by itself. */
export function groupLikeParts(parts: any[]): Array<{ parts: any[]; alike: boolean }> {
  const groups: Array<{ key: string; parts: any[]; alike: boolean }> = [];
  for (const part of Array.isArray(parts) ? parts : []) {
    const rows = partState(part) === 'different' && Array.isArray(part.rows) ? part.rows.filter((r: any) => r.match === false) : [];
    const key = rows.length ? JSON.stringify(rows.map((r: any) => [r.property, r.expected, r.actual])) : '';
    const like = key ? groups.find(g => g.key === key) : null;
    if (like) { like.parts.push(part); like.alike = true; } else groups.push({ key, parts: [part], alike: false });
  }
  return groups.map(({ parts: p, alike }) => ({ parts: p, alike }));
}

