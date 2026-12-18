// What the "type to find" picker (ui/Picker.tsx) shows for what was typed. Pure, so it is tested.
// Every word typed must appear in the item's name, its group (a project) or its keywords, in any
// order and case: "check sho" finds "Checkout" of the project "Shop". Items keep the caller's order
// (the caller puts the current project first); the ones used last come first under "Recent".
export interface PickItem { value: string; label: string; group?: string; note?: string; keywords?: string; disabled?: boolean }
export interface PickGroup { name: string; items: PickItem[] }

export const words = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean);
export const matches = (item: PickItem, q: string) => {
  const hay = `${item.label} ${item.group || ''} ${item.keywords || ''} ${item.note || ''}`.toLowerCase();
  return words(q).every(w => hay.includes(w));
};

export const RECENT = 'Recent';
/** The groups to draw, at most `limit` items in all; `more` is how many were left out. */
export function pickGroups(items: PickItem[], q: string, recent: string[] = [], limit = 150): { groups: PickGroup[]; shown: PickItem[]; more: number } {
  const found = items.filter(i => matches(i, q));
  const byValue = new Map(found.map(i => [i.value, i]));
  // Recent only when nothing is typed and the list is long enough for it to help.
  const rec = !q.trim() && items.length > 8 ? recent.map(v => byValue.get(v)).filter((i): i is PickItem => !!i && !i.disabled).slice(0, 5) : [];
  const groups: PickGroup[] = [];
  let count = 0, more = 0;
  const put = (name: string, item: PickItem) => {
    if (count >= limit) { more++; return; }
    let g = groups[groups.length - 1];
    if (!g || g.name !== name) groups.push(g = { name, items: [] });
    g.items.push(item); count++;
  };
  for (const i of rec) put(RECENT, i);
  // What is under Recent is not listed again below it (a screen reader heard the chosen one twice).
  const inRecent = new Set(rec.map(i => i.value));
  for (const i of found) if (!inRecent.has(i.value)) put(i.group || '', i);
  return { groups, shown: groups.flatMap(g => g.items), more };
}

/** The values used last, newest first, at most 5 (kept per picker in the browser). */
export const remember = (recent: string[], value: string) => [value, ...recent.filter(v => v !== value)].slice(0, 5);
