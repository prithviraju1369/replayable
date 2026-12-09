// What a design check compares and what a padding check measures, in the dashboard's words.
// The ids are the engine's (runner/src/services/comparisonService.js PROPERTY_GROUPS and
// engine/spacingChecker.js PADDING_SIDES); a test in the runner pins them.

export type DesignGroup = 'color' | 'typography' | 'size' | 'spacing' | 'border';
export const DESIGN_GROUPS: { id: DesignGroup; label: string; hint: string }[] = [
  { id: 'color', label: 'Colour', hint: 'Text colour, background colour, opacity' },
  { id: 'typography', label: 'Typography', hint: 'Font, size, weight, style, line height, letter spacing, alignment, decoration, case' },
  { id: 'border', label: 'Border', hint: 'Border width, border colour, corner radius' },
  { id: 'size', label: 'Size', hint: 'Width and height' },
  { id: 'spacing', label: 'Spacing', hint: 'Padding and the gap between children' },
];
const ENGINE_ORDER: DesignGroup[] = ['color', 'typography', 'size', 'spacing', 'border'];
/** What counts toward the verdict of a check that has no choice stored. */
export const DEFAULT_DESIGN_GROUPS: DesignGroup[] = ['color', 'typography', 'border'];

/** The stored choice (`visual_check_data.compareGroups`) as known ids in the engine's order, or null when the check has none. */
export function storedDesignGroups(value: unknown): DesignGroup[] | null {
  if (!Array.isArray(value)) return null;
  const chosen = ENGINE_ORDER.filter(g => value.includes(g));
  return chosen.length ? chosen : null;
}
export function designGroupLabel(id: string): string {
  return DESIGN_GROUPS.find(g => g.id === id)?.label ?? id;
}
/** "Colour, typography and border" */
export function designGroupList(ids: string[]): string {
  const names = ids.map((id, i) => (i === 0 ? designGroupLabel(id) : designGroupLabel(id).toLowerCase()));
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
/** Toggle one group, keeping the engine's order; null when that would leave nothing to compare. */
export function toggleDesignGroup(current: DesignGroup[], id: DesignGroup): DesignGroup[] | null {
  const next = current.includes(id) ? current.filter(g => g !== id) : [...current, id];
  return next.length ? ENGINE_ORDER.filter(g => next.includes(g)) : null;
}

export type PaddingSide = 'top' | 'right' | 'bottom' | 'left';
export const PADDING_SIDES: PaddingSide[] = ['top', 'right', 'bottom', 'left'];
export function isPaddingCheck(data: { mode?: string } | null | undefined): boolean {
  return data?.mode === 'padding';
}
/** The sides a padding check expects, in order, with their distances. */
export function paddingSides(data: { expectedPadding?: Partial<Record<PaddingSide, number | null>> | null } | null | undefined): [PaddingSide, number][] {
  const want = data?.expectedPadding || {};
  return PADDING_SIDES.filter(s => want[s] != null && Number.isFinite(Number(want[s]))).map(s => [s, Number(want[s])]);
}
/** "top 12px, left 16px" */
export function paddingSummary(data: Parameters<typeof paddingSides>[0]): string {
  return paddingSides(data).map(([side, px]) => `${side} ${px}px`).join(', ');
}
