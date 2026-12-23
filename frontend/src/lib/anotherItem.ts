// A step recorded on something whose words are data (a hotel an assistant found) takes another
// one of the same kind when the page shows others (runner engine/kindUse.js). The run says which
// it took, and a person can tie the step to the recorded one. The words for both, in one place.
export interface ByKind { name?: string | null; item?: string | null; only?: boolean }
interface Log { byKind?: { recorded?: string | null; found?: string | null } | null }

const parsed = (v: unknown): any => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return null; } };
const short = (s: string) => (s.length > 60 ? `${s.slice(0, 59)}…` : s);

/** What the step is about when it could be about another one as well; null for every other step. */
export function kindOf(step: { by_kind?: unknown }): ByKind | null {
  const k = parsed(step.by_kind);
  return k && typeof k === 'object' && Array.isArray(k.selectors) ? k as ByKind : null;
}
/** The recorded one's name: its item's ("Oak desk" for the price in its row), else its own words. */
export function recordedName(k: ByKind): string | null { const n = k.item || k.name; return n ? short(n) : null; }

export function onlyThisLabel(k: ByKind): string { const n = recordedName(k); return n ? `Only accept “${n}”` : 'Only accept the recorded item'; }
export const ONLY_THIS_HINT = 'Which item. Off: if the page shows other items this time, the step may use the one in the same place';
export const ONLY_THIS_TAG = 'Only this item';
export const ANOTHER_ITEM_TAG = 'Other item';

/** Another item than the recorded one, not the same one in another place. */
export function tookAnother(result: { locator_log?: unknown }): boolean { const t = (parsed(result.locator_log) as Log | null)?.byKind; return !!t && !(t.recorded && t.recorded === t.found); }

/** What a run took in place of the recorded one, as a sentence; null when it found that one. */
export function anotherItemLine(result: { locator_log?: unknown }): string | null {
  const took = (parsed(result.locator_log) as Log | null)?.byKind;
  if (!took) return null;
  const was = took.recorded ? `“${short(took.recorded)}”` : 'The recorded item', now = took.found ? `“${short(took.found)}”` : 'another item of the same kind';
  if (took.recorded && took.recorded === took.found) return `${was} was found in another place than when it was recorded.`;
  return `${was} was not on the page this time, so this step used ${now}.`;
}
