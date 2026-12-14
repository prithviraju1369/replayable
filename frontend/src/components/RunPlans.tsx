// Run plans on the Batches page (owner 2026-12-14; they took the place of saved batches): the list of
// plans, and making one. A plan is opened and changed on its own page (pages/RunPlan.tsx).
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { ListOrdered, Play, Plus, Trash2 } from 'lucide-react';
import { Button, IconButton, Field, Input, Select, StatusBadge, Callout, Segmented, Badge, EmptyState } from '../ui';
import { useConfirm } from '../ui/confirm';
import { listSavedBatches, createSavedBatch, deleteSavedBatch, runSavedBatch, type SavedBatch } from '../lib/api';

export const isGroup = (plan: SavedBatch, i: number) => !!plan.group_names[i] || (plan.tests[i]?.length || 0) > 1;
export const planPath = (id: string) => `/batches/plans/${id}`;

// "2 groups · 3 tests on their own · 1 step left out"
export function planSummary(plan: SavedBatch): string {
  const groups = plan.tests.filter((_, i) => isGroup(plan, i)).length;
  const alone = plan.tag ? plan.loose.length : plan.tests.length - groups;
  const out = Object.values(plan.left_out || {}).reduce((n, l) => n + l.length, 0);
  const parts = [`${groups} ${groups === 1 ? 'group' : 'groups'}`, `${alone} ${alone === 1 ? 'test' : 'tests'} on ${alone === 1 ? 'its' : 'their'} own`];
  if (out > 0) parts.push(`${out} ${out === 1 ? 'step' : 'steps'} left out`);
  const copies = (plan.group_copies || []).reduce((n, c) => n + (c?.length || 0), 0) + Object.values(plan.test_copies || {}).reduce((n, c) => n + c.length, 0);
  if (copies > 0) parts.push(`${copies} ${copies === 1 ? 'copy' : 'copies'} with other data`);
  return parts.join(' · ');
}
export const planIsEmpty = (p: SavedBatch) => !p.lines.flat().length && !p.loose.length;

// Starts the plan and answers with where its results are, or null (said in a toast) when it could not start.
export async function startPlan(p: SavedBatch): Promise<string | null> {
  try {
    const made = await runSavedBatch(p.id);
    if (made.status === 'failed' && made.queued.length === 0) { toast.error(made.failureReason || 'No test of this plan could run.'); return null; }
    return `/batches/${made.batchId}`;
  } catch (err: any) { toast.error(err.summary || err.message || 'The plan could not be started'); return null; }
}

export function RunPlans({ tags }: { tags: string[] }) {
  const [plans, setPlans] = useState<SavedBatch[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [making, setMaking] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const navigate = useNavigate();
  const confirm = useConfirm();
  const load = () => { setLoadError(''); return listSavedBatches().then(d => setPlans(d.savedBatches)).catch((err: any) => setLoadError(err?.message || 'The run plans could not be read')); };
  useEffect(() => { load(); }, []);

  async function run(p: SavedBatch) {
    if (starting) return;
    setStarting(p.id);
    const to = await startPlan(p);
    setStarting(null);
    if (to) navigate(to);
  }
  async function remove(p: SavedBatch) {
    const what = p.tag ? `Its tests keep the tag “${p.tag}” and run side by side again, as with any tag.` : 'Its tests stay.';
    if (!(await confirm({ title: `Delete the run plan “${p.name}”?`, message: `${what} Results of earlier runs stay under Batches.`, confirmLabel: 'Delete', danger: true }))) return;
    try { await deleteSavedBatch(p.id); toast.success('The run plan is deleted'); load(); }
    catch (err: any) { toast.error(err.message || 'It could not be deleted'); }
  }
  const tagsFree = tags.filter(t => !(plans || []).some(p => p.tag === t));

  return (
    <section aria-label="Run plans" data-testid="saved-batches" className="mb-8 border border-line rounded-md bg-card">
      <div className="flex items-start justify-between gap-3 p-4">
        <div>
          <h2 className="text-sm font-semibold text-ink">Run plans</h2>
          <p className="text-sm text-muted mt-1">Choose which tests of a tag run one after another in the same browser, and which run on their own.</p>
        </div>
        {!making && !!plans?.length && <Button size="sm" variant="secondary" onClick={() => setMaking(true)} data-testid="saved-batch-new"><Plus className="w-3.5 h-3.5" aria-hidden /> New run plan</Button>}
      </div>

      {loadError && <Callout tone="danger" className="mx-4 mb-4">{loadError} <button type="button" className="underline" onClick={load}>Try again</button></Callout>}
      {making && <NewPlan tagsFree={tagsFree} onCancel={() => setMaking(false)} onMade={(p) => navigate(planPath(p.id))} />}

      {plans && plans.length > 0 && (
        <ul className="border-t border-line divide-y divide-line">
          {plans.map(p => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-testid="saved-batch">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={planPath(p.id)} className="text-sm font-medium text-ink hover:underline">{p.name}</Link>
                  <Badge tone={p.tag ? 'brand' : 'neutral'}>{p.tag ? `Tag: ${p.tag}` : 'Tests you picked'}</Badge>
                  {p.last_status && <StatusBadge status={p.last_status} />}
                </div>
                <p className="text-xs text-muted mt-0.5" data-testid="saved-batch-line">{planSummary(p)} · runs in {p.environment_name || 'the environment each test was recorded in'}</p>
              </div>
              <Button size="sm" onClick={() => run(p)} disabled={starting !== null || planIsEmpty(p)}><Play className="w-3.5 h-3.5" aria-hidden /> {starting === p.id ? 'Starting…' : 'Run'}</Button>
              <Button size="sm" variant="secondary" onClick={() => navigate(planPath(p.id))}>Open</Button>
              <IconButton size="sm" tone="danger" label={`Delete the run plan ${p.name}`} onClick={() => remove(p)}><Trash2 /></IconButton>
            </li>
          ))}
        </ul>
      )}
      {plans && plans.length === 0 && !making && (
        <div className="border-t border-line" data-testid="run-plans-empty">
          <EmptyState className="py-8" icon={<ListOrdered />} title="No run plan yet"
            hint="Without a plan, every test of a tag runs on its own. Make a plan when some tests must run in order, for example “Add to cart” and then “Checkout” in the same browser."
            action={<Button size="sm" onClick={() => setMaking(true)}><Plus className="w-3.5 h-3.5" aria-hidden /> New run plan</Button>} />
        </div>
      )}
    </section>
  );
}

function NewPlan({ tagsFree, onCancel, onMade }: { tagsFree: string[]; onCancel: () => void; onMade: (p: SavedBatch) => void }) {
  const [kind, setKind] = useState<'tag' | 'picked'>('tag');
  const [tag, setTag] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function make() {
    if (busy) return;
    setError(''); setBusy(true);
    try { onMade((await createSavedBatch(kind === 'tag' ? { tag, lines: [] } : { name, lines: [] })).savedBatch); }
    catch (err: any) { setError(err.message || 'It could not be made'); }
    finally { setBusy(false); }
  }
  return (
    <div className="mx-4 mb-4 p-4 border border-line rounded-md bg-raised/60" data-testid="saved-batch-editor">
      <p className="text-sm font-medium text-ink mb-2">New run plan</p>
      <p className="text-xs font-medium text-muted mb-1">Which tests is it for?</p>
      <Segmented<'tag' | 'picked'> value={kind} onChange={setKind} className="mb-3" options={[{ value: 'tag', label: 'The tests of a tag' }, { value: 'picked', label: 'Tests I pick myself' }]} />
      {kind === 'tag' ? (
        <Field label="Tag" hint={tagsFree.length ? 'Every test with this tag is in the plan, also tests that get the tag later.' : 'Every tag has a plan already, or no test has a tag yet. You add tags on a test\'s page.'}>
          <Select value={tag} onChange={e => setTag(e.target.value)} className="w-full text-sm sm:max-w-sm" aria-label="Tag">
            <option value="">Choose a tag…</option>
            {tagsFree.map(t => <option key={t} value={t}>{t}</option>)}
          </Select>
        </Field>
      ) : (
        <Field label="Name of the plan" hint="Your pipeline and the command line start it by this name.">
          <Input value={name} onChange={e => setName(e.target.value)} placeholder="Checkout flow" className="w-full text-sm sm:max-w-sm" aria-label="Name" />
        </Field>
      )}
      {error && <Callout tone="danger" className="mt-3">{error}</Callout>}
      <div className="flex gap-2 mt-3">
        <Button size="sm" onClick={make} disabled={busy || (kind === 'tag' ? !tag : !name.trim())}>{busy ? 'Making…' : 'Make the plan'}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}
