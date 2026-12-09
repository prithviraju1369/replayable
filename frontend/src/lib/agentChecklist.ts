// The checklist an AI agent run works through: the instruction as items, each ticked only
// when the page showed it. The agent reports the whole list in a CHECKLIST event whenever it
// changes; `foldChecklist` is how lib/agentRun.ts keeps the latest. Also the words for the
// widget skills (actions the agent carries out as several recorded steps).
export interface ChecklistItem { id: number; text: string; state: 'open' | 'done' | 'failed'; evidence: string | null; assumed: string | null }

export function foldChecklist(payload: Record<string, unknown> | undefined): ChecklistItem[] {
  const raw = Array.isArray(payload?.items) ? (payload!.items as Record<string, unknown>[]) : [];
  return raw.slice(0, 20).map((i, n) => ({
    id: Number(i.id) || n + 1,
    text: String(i.text || ''),
    state: i.state === 'done' ? 'done' : i.state === 'failed' ? 'failed' : 'open',
    evidence: i.evidence ? String(i.evidence) : null,
    assumed: i.assumed ? String(i.assumed) : null,
  }));
}

export const checklistCount = (items: ChecklistItem[]) => ({ done: items.filter(i => i.state === 'done').length, failed: items.filter(i => i.state === 'failed').length, total: items.length });

// What a skill is about to do, in words; null for anything that is not a skill.
export function describeSkill(d: { type: string; element: string; value: string | null }): string | null {
  const el = d.element ? `"${d.element.slice(0, 60)}"` : '';
  switch (d.type) {
    case 'set-counter': return `Set ${el || 'a counter'} to ${d.value ?? 'a number'}`;
    case 'pick-date': return `Pick ${d.value || 'a date'} in the calendar`;
    case 'pick-date-range': return `Pick the dates in the calendar, from ${d.value || 'the first day'}`;
    case 'choose-option': return d.value ? `Choose "${String(d.value).slice(0, 60)}" from the list` : 'Choose an option from the list';
    case 'dismiss-layer': return 'Close the open panel';
    default: return null;
  }
}
