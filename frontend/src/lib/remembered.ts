// The names a test's own steps give a value to while it runs: a "Remember a value" step,
// and the `remember` list of a network check or of an API step. A step may use one as {{NAME}} only when the
// step that remembers it comes BEFORE it (backend lib/variables.js `rememberedByStep`, the
// rule a run is refused by).
interface StepLike { sequence?: number | null; action_type?: string | null; value?: string | null }

const NAME = /^[A-Z][A-Z0-9_]*$/;

export function rememberedByStep(step: StepLike): string[] {
  if (step.action_type !== 'remember' && step.action_type !== 'assert-network-request' && step.action_type !== 'api-call' && step.action_type !== 'db-query' && step.action_type !== 'email') return [];
  let spec: any;
  try { spec = JSON.parse(step.value || ''); } catch { return []; }
  if (!spec || typeof spec !== 'object') return [];
  const names: unknown[] = step.action_type === 'remember' ? [spec.name] : Array.isArray(spec.remember) ? spec.remember.map((r: any) => r?.name) : [];
  return names.filter((n): n is string => typeof n === 'string' && NAME.test(n));
}

/** Names remembered by the steps before step number `sequence`, in the order they appear. */
export function rememberedBefore(steps: StepLike[], sequence: number | null | undefined): string[] {
  const out: string[] = [];
  for (const s of [...steps].sort((a, b) => Number(a.sequence ?? 0) - Number(b.sequence ?? 0))) {
    if (sequence != null && Number(s.sequence ?? 0) >= Number(sequence)) break;
    for (const n of rememberedByStep(s)) if (!out.includes(n)) out.push(n);
  }
  return out;
}

/** Every name the test remembers, with the number of the step that does. */
export function rememberedInTest(steps: StepLike[]): { name: string; sequence: number }[] {
  const out: { name: string; sequence: number }[] = [];
  for (const s of steps) for (const name of rememberedByStep(s)) if (!out.some(o => o.name === name)) out.push({ name, sequence: Number(s.sequence ?? 0) });
  return out;
}
