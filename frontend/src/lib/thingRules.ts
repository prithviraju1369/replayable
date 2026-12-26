// What can be checked of a thing on the page, in groups: the one list of "Add a check of this element" and of
// "Something on the page" in Add step.
export type ThingRule = 'shown' | 'notShown' | 'hidden' | 'present' | 'absent' | 'says' | 'contains' | 'class' | 'noClass' | 'attribute' | 'size' | 'inside' | 'scrolls' | 'notScrolls' | 'sameText' | 'number'
  | 'count' | 'lowest' | 'highest' | 'total' | 'time';
export const THING_RULES: { group: string; rules: { value: ThingRule; label: string }[] }[] = [
  { group: 'Is it there?', rules: [
    { value: 'shown', label: 'It is shown' }, { value: 'notShown', label: 'It is not shown (hidden, or not there)' }, { value: 'hidden', label: 'It is on the page but not shown' },
    { value: 'present', label: 'It is on the page (shown or hidden)' }, { value: 'absent', label: 'It is not on the page at all' }, { value: 'time', label: 'How many seconds until it is shown…' }] },
  { group: 'What it says', rules: [
    { value: 'says', label: 'It says…' }, { value: 'contains', label: 'It contains…' }, { value: 'number', label: 'The number in it…' }, { value: 'sameText', label: 'Its text, compared with another element’s…' }] },
  { group: 'Size and scrolling', rules: [
    { value: 'size', label: 'Its height or width…' }, { value: 'inside', label: 'All of it fits inside the window' },
    { value: 'scrolls', label: 'It scrolls: there is more in it than fits' }, { value: 'notScrolls', label: 'It does not scroll' }] },
  { group: 'This one and the others like it', rules: [
    { value: 'count', label: 'How many there are…' }, { value: 'lowest', label: 'The lowest number…' }, { value: 'highest', label: 'The highest number…' }, { value: 'total', label: 'Their numbers added up…' }] },
  { group: 'In the page’s code', rules: [
    { value: 'class', label: 'It has the class…' }, { value: 'noClass', label: 'It does not have the class…' }, { value: 'attribute', label: 'Its attribute…' }] },
];
/** Checks of a number a run first has to work out: one step remembers it, the next compares it (both are added at once). */
export const WORKED_OUT: Partial<Record<ThingRule, { op: string; example: string; unit: string }>> = {
  count: { op: 'equals', example: '3', unit: '' }, lowest: { op: 'equals', example: '89', unit: '' }, highest: { op: 'equals', example: '199', unit: '' }, total: { op: 'equals', example: '250', unit: '' },
  time: { op: 'lte', example: '2', unit: 'seconds' },
};
/** The names a text uses: “Total: {{TOTAL}}” → TOTAL. */
export const namesIn = (text: string) => [...new Set([...text.matchAll(/\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}/g)].map(m => m[1]))];

type Row = { sequence: number; action_type: string; value?: string | null; locator_value_1?: string | null };
/** After which step a further check of a step's element goes: after the checks of it that already follow, so that they
 *  stay in the order in which they were added. */
export function afterItsChecks(steps: Row[], from: number): number {
  const list = [...steps].sort((a, b) => a.sequence - b.sequence), at = list.findIndex(s => s.sequence === from);
  if (at < 0 || !list[at].locator_value_1) return from;
  const own = list[at].locator_value_1, kept = new Set<string>();
  let last = at;
  for (let i = at + 1; i < list.length; i++) {
    const s = list[i];
    if (s.action_type === 'assert-compare') { if (![...namesIn(s.value || '')].some(n => kept.has(n))) break; }
    else if ((s.action_type === 'assert-element-has' || s.action_type === 'remember') && s.locator_value_1 === own) { if (s.action_type === 'remember') { try { kept.add(JSON.parse(s.value || '{}').name); } catch { /* no name */ } } }
    else break;
    last = i;
  }
  return list[last].sequence;
}
