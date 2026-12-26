// "Its height or width…" of an element (a rule of `assert-element-has`, runner elementFacts.js): set against a
// number of pixels, a share of the window the run has, or a value the test remembered earlier.
import type { ElementRule } from './stepWords.js';

export const SIZE_NAMES: { value: string; label: string }[] = [
  { value: 'height', label: 'height' }, { value: 'width', label: 'width' }, { value: 'x', label: 'distance from the left' }, { value: 'y', label: 'distance from the top' },
];
export const SIZE_OPS: { op: string; label: string }[] = [
  { op: 'lt', label: 'is less than' }, { op: 'lte', label: 'is at most' }, { op: 'gt', label: 'is more than' }, { op: 'gte', label: 'is at least' }, { op: 'equals', label: 'is exactly' }, { op: 'notEquals', label: 'is not' },
];
const KEPT = /^\s*\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}\s*$/;
export const windowSideOf = (name?: string) => (name === 'width' || name === 'x' ? 'width' : 'height');

/** What a rule is set against: 'window', 'pixels', or the name of a remembered value. */
export function sizeAgainst(r: ElementRule): string {
  return r.against === 'window' ? 'window' : typeof r.value === 'string' ? r.value.match(KEPT)?.[1] ?? 'pixels' : 'pixels';
}
/** The rule set against something else: a number does not carry over from pixels to a share of the window. */
export function withAgainst(r: ElementRule, to: string): ElementRule {
  const { against: _a, percent: _p, value: _v, ...rest } = r;
  return to === 'window' ? { ...rest, against: 'window', percent: 100 } : { ...rest, value: to === 'pixels' ? '' : `{{${to}}}` };
}
/** A new rule: "height is less than the window's height". */
export const startSize = (): ElementRule => ({ kind: 'size', name: 'height', op: 'lt', against: 'window', percent: 100 });

/** What is wrong with it, or null. */
export function sizeProblem(r: ElementRule): string | null {
  if (r.kind !== 'size') return null;
  // (No `percent` at all is all of the window; an emptied field is a missing answer.)
  const percent = 'percent' in r ? Number(r.percent ?? 0) : 100;
  if (r.against === 'window') return percent > 0 && percent <= 1000 ? null : 'Write how much of the window, such as 100 for all of it or 50 for half.';
  const v = String(r.value ?? '').trim();
  return !v ? 'Write how many pixels.' : v.includes('{{') || Number.isFinite(Number(v)) ? null : 'Write the pixels in figures, such as 600.';
}
