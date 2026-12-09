// Names of tests in one project: the name a copy gets, and which tests share a name.
const same = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

// "Sign in" → "Sign in (copy)", then "Sign in (copy 2)"…: never a name the project already has.
export function copyName(title: string, taken: string[]): string {
  const base = (title || 'Test').replace(/\s+/g, ' ').trim().replace(/ \(copy(?: \d+)?\)$/, '').slice(0, 180);
  const have = new Set(taken.map(same));
  for (let n = 1; n < 1000; n++) {
    const name = `${base} (copy${n === 1 ? '' : ` ${n}`})`;
    if (!have.has(same(name))) return name;
  }
  return `${base} (copy)`;
}

// The ids of the tests whose name another test of the list also has.
export function sharedNames<T extends { id: string; title?: string | null }>(tests: T[]): Set<string> {
  const byName = new Map<string, string[]>();
  for (const t of tests) { const k = same(t.title || ''); if (!k) continue; const l = byName.get(k); if (l) l.push(t.id); else byName.set(k, [t.id]); }
  return new Set([...byName.values()].filter(l => l.length > 1).flat());
}
