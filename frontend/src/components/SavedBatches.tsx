// Saved batches on the Batches page (helpers and batch order, part 4): each one is a name, an
// environment and tests in lines. A line runs its tests one after another, each starting where the
// one before it ended (signed in, with what it remembered); when one fails, the rest of its line is
// skipped. Lines run side by side.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Button, Field, Input, Select, StatusBadge, Callout } from '../ui';
import { useConfirm } from '../ui/confirm';
import { useApp } from '../context/AppContext';
import { listSavedBatches, createSavedBatch, updateSavedBatch, deleteSavedBatch, runSavedBatch, type SavedBatch } from '../lib/api';
import { TestOptions, useProjectTests } from './RunTestEditor';
import type { Environment } from '../types';

type Draft = { id: string | null; name: string; environmentId: string; lines: { id: string; title: string }[][] };
const empty = (): Draft => ({ id: null, name: '', environmentId: '', lines: [[]] });

export function SavedBatches({ environments }: { environments: Environment[] }) {
  const [saved, setSaved] = useState<SavedBatch[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const navigate = useNavigate();
  const confirm = useConfirm();
  const load = () => listSavedBatches().then(d => setSaved(d.savedBatches)).catch(() => setSaved([]));
  useEffect(() => { load(); }, []);

  async function run(b: SavedBatch) {
    setBusy(b.id);
    try {
      const made = await runSavedBatch(b.id);
      if (made.status === 'failed' && made.queued.length === 0) { toast.error(made.failureReason || 'No test of this batch could run.'); return; }
      navigate(`/batches/${made.batchId}`);
    } catch (err: any) { toast.error(err.summary || err.message || 'The batch could not be started'); }
    finally { setBusy(null); }
  }
  async function remove(b: SavedBatch) {
    if (!(await confirm({ title: `Delete the saved batch “${b.name}”?`, message: 'Its tests stay. Results of earlier runs stay under Batches.', confirmLabel: 'Delete', danger: true }))) return;
    try { await deleteSavedBatch(b.id); toast.success('The saved batch is deleted'); load(); }
    catch (err: any) { toast.error(err.message || 'It could not be deleted'); }
  }

  return (
    <section aria-label="Saved batches" data-testid="saved-batches" className="mb-8 p-4 border border-line rounded-md bg-card">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">Saved batches</h2>
          <p className="text-sm text-muted mt-1">Tests in the order you choose. Each test in a line starts where the one before it ended, signed in and with what it remembered. When one fails, the rest of its line is skipped. Run it here, from your pipeline or on a schedule.</p>
        </div>
        {!draft && <Button size="sm" variant="secondary" onClick={() => setDraft(empty())} data-testid="saved-batch-new">New saved batch</Button>}
      </div>

      {draft && <Editor draft={draft} setDraft={setDraft} environments={environments} onSaved={() => { setDraft(null); load(); }} />}

      {saved && saved.length > 0 && (
        <ul className="mt-4 divide-y divide-line">
          {saved.map(b => (
            <li key={b.id} className="py-3" data-testid="saved-batch">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-ink">{b.name}</span>
                <span className="text-xs text-muted">· {b.environment_name || 'As recorded'}</span>
                {b.last_status && <StatusBadge status={b.last_status} />}
                <span className="ml-auto flex gap-2">
                  <Button size="sm" onClick={() => run(b)} disabled={busy === b.id || !b.lines.flat().length}>{busy === b.id ? 'Starting…' : 'Run'}</Button>
                  <Button size="sm" variant="secondary" onClick={() => setDraft({ id: b.id, name: b.name, environmentId: b.environment_id || '', lines: b.tests.length ? b.tests.map(l => l.map(t => ({ id: t.id, title: t.title || 'A removed test' }))) : [[]] })}>Change</Button>
                  <Button size="sm" variant="ghost" onClick={() => remove(b)}>Delete</Button>
                </span>
              </div>
              {b.tests.map((line, i) => (
                <p key={i} className="text-xs text-muted mt-1" data-testid="saved-batch-line">
                  {b.tests.length > 1 && <span className="text-ink">Line {i + 1}: </span>}
                  {line.map(t => t.gone ? 'a removed test' : t.title).join(' → ')}
                </p>
              ))}
            </li>
          ))}
        </ul>
      )}
      {saved && saved.length === 0 && !draft && <p className="text-xs text-muted mt-3">No saved batch yet.</p>}
    </section>
  );
}

function Editor({ draft, setDraft, environments, onSaved }: { draft: Draft; setDraft: (d: Draft | null) => void; environments: Environment[]; onSaved: () => void }) {
  const { projects } = useApp();
  const [projectId, setProjectId] = useState(projects[0]?.id || '');
  const tests = useProjectTests(projectId, null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (lines: Draft['lines']) => setDraft({ ...draft, lines });
  const used = new Set(draft.lines.flat().map(t => t.id));

  function add(line: number, id: string) {
    const t = (tests || []).find(x => x.id === id);
    if (!t) return;
    set(draft.lines.map((l, i) => i === line ? [...l, { id: t.id, title: t.title }] : l));
  }
  function move(line: number, at: number, by: number) {
    const l = [...draft.lines[line]];
    const to = at + by;
    if (to < 0 || to >= l.length) return;
    [l[at], l[to]] = [l[to], l[at]];
    set(draft.lines.map((x, i) => i === line ? l : x));
  }
  async function save() {
    setSaving(true); setError('');
    const body = { name: draft.name, environmentId: draft.environmentId || null, lines: draft.lines.map(l => l.map(t => t.id)).filter(l => l.length) };
    try { draft.id ? await updateSavedBatch(draft.id, body) : await createSavedBatch(body); toast.success('The batch is saved'); onSaved(); }
    catch (err: any) { setError(err.message || 'It could not be saved'); }
    finally { setSaving(false); }
  }

  return (
    <div className="mt-4 p-3 border border-line rounded-md" data-testid="saved-batch-editor">
      <div className="grid sm:grid-cols-2 gap-3 mb-3">
        <Field label="Name" hint="Your pipeline and the command line start it by this name.">
          <Input value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} placeholder="Checkout flow" className="w-full text-sm" aria-label="Name" />
        </Field>
        <Field label="Environment" hint="As recorded: each test opens the address it was recorded on, or its own environment.">
          <Select value={draft.environmentId} onChange={e => setDraft({ ...draft, environmentId: e.target.value })} className="w-full text-sm">
            <option value="">As recorded</option>
            {environments.map(env => <option key={env.id} value={env.id}>{env.name}</option>)}
          </Select>
        </Field>
      </div>
      {projects.length > 1 && (
        <Field label="Add tests from" hint="A batch may hold tests of several projects.">
          <Select value={projectId} onChange={e => setProjectId(e.target.value)} className="w-full text-sm sm:max-w-sm">
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
      )}
      {draft.lines.map((line, li) => (
        <div key={li} className="mt-3" data-testid="saved-batch-edit-line">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs font-medium text-muted">{draft.lines.length > 1 ? `Line ${li + 1}` : 'In this order'}</span>
            {draft.lines.length > 1 && <Button size="sm" variant="ghost" onClick={() => set(draft.lines.filter((_, i) => i !== li))}>Remove line</Button>}
          </div>
          <ol className="text-sm text-ink">
            {line.map((t, ti) => (
              <li key={t.id} className="flex items-center gap-2 py-0.5">
                <span className="text-muted w-5 text-right">{ti + 1}.</span>
                <span className="flex-1">{t.title}{ti > 0 && <span className="text-xs text-muted"> · starts where “{line[ti - 1].title}” ended</span>}</span>
                <Button size="sm" variant="ghost" aria-label={`Move ${t.title} up`} disabled={ti === 0} onClick={() => move(li, ti, -1)}>↑</Button>
                <Button size="sm" variant="ghost" aria-label={`Move ${t.title} down`} disabled={ti === line.length - 1} onClick={() => move(li, ti, 1)}>↓</Button>
                <Button size="sm" variant="ghost" aria-label={`Remove ${t.title}`} onClick={() => set(draft.lines.map((l, i) => i === li ? l.filter((_, j) => j !== ti) : l))}>Remove</Button>
              </li>
            ))}
          </ol>
          <Select value="" aria-label={`Add a test to line ${li + 1}`} onChange={e => add(li, e.target.value)} className="mt-1 text-sm sm:max-w-sm w-full">
            <option value="">{line.length ? 'Then…' : 'First test…'}</option>
            <TestOptions tests={(tests || []).filter(t => !used.has(t.id))} />
          </Select>
        </div>
      ))}
      <Button size="sm" variant="ghost" className="mt-2" onClick={() => set([...draft.lines, []])}>Add a line that runs side by side</Button>
      {error && <Callout tone="danger" className="mt-3">{error}</Callout>}
      <div className="flex gap-2 mt-3">
        <Button size="sm" onClick={save} disabled={saving || !draft.name.trim()}>{saving ? 'Saving…' : 'Save'}</Button>
        <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
      </div>
    </div>
  );
}
