// Run plans on the Batches page (owner 2026-12-14; they took the place of saved batches). A plan is
// for a tag (its tests are the tag's tests) or for tests picked by hand. Its tests are put in groups:
// a group runs its tests one after another, each starting where the one before it ended, and groups
// run side by side; a test in no group runs on its own. A test may leave out steps in this plan only
// (run as turned off); the test run alone, or in another plan, runs every step.
// Every change is saved at once (no draft): what you see is what runs, here, in CI and on schedules.
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Button, Field, Input, Select, StatusBadge, Callout, Segmented, Badge } from '../ui';
import { useConfirm } from '../ui/confirm';
import { useApp } from '../context/AppContext';
import { listSavedBatches, createSavedBatch, updateSavedBatch, deleteSavedBatch, runSavedBatch, fetchSession, fetchDatasets, type SavedBatch, type SavedBatchTest, type SavedBatchInput, type PlanCopy } from '../lib/api';
import { EntryEditor } from './TestDataList';
import { stepSentence } from '../lib/stepWords.js';
import { TestOptions, useProjectTests } from './RunTestEditor';
import type { Environment } from '../types';

const BLOCK = new Set(['block-start', 'block-end', 'condition']);
const isGroup = (plan: SavedBatch, i: number) => !!plan.group_names[i] || (plan.tests[i]?.length || 0) > 1;

// `openId`: { id } from the Batches form's "Open the plan" (a new object each press, so it opens again).
export function RunPlans({ environments, tags, openId }: { environments: Environment[]; tags: string[]; openId?: { id: string } | null }) {
  const [plans, setPlans] = useState<SavedBatch[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [open, setOpen] = useState<string | null>(openId?.id || null);
  const [making, setMaking] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const navigate = useNavigate();
  const confirm = useConfirm();
  const load = () => { setLoadError(''); return listSavedBatches().then(d => setPlans(d.savedBatches)).catch((err: any) => setLoadError(err?.message || 'The run plans could not be read')); };
  useEffect(() => { load(); }, []);
  useEffect(() => { if (openId) setOpen(openId.id); }, [openId]);
  const replace = (p: SavedBatch) => setPlans(ps => (ps || []).map(x => x.id === p.id ? p : x));

  async function run(p: SavedBatch) {
    if (starting) return;
    setStarting(p.id);
    try {
      const made = await runSavedBatch(p.id);
      if (made.status === 'failed' && made.queued.length === 0) { toast.error(made.failureReason || 'No test of this plan could run.'); return; }
      navigate(`/batches/${made.batchId}`);
    } catch (err: any) { toast.error(err.summary || err.message || 'The plan could not be started'); }
    finally { setStarting(null); }
  }
  async function remove(p: SavedBatch) {
    const what = p.tag ? `Its tests keep the tag “${p.tag}” and run side by side again, as with any tag.` : 'Its tests stay.';
    if (!(await confirm({ title: `Delete the run plan “${p.name}”?`, message: `${what} Results of earlier runs stay under Batches.`, confirmLabel: 'Delete', danger: true }))) return;
    try { await deleteSavedBatch(p.id); toast.success('The run plan is deleted'); if (open === p.id) setOpen(null); load(); }
    catch (err: any) { toast.error(err.message || 'It could not be deleted'); }
  }
  const tagsFree = tags.filter(t => !(plans || []).some(p => p.tag === t));

  return (
    <section aria-label="Run plans" data-testid="saved-batches" className="mb-8 p-4 border border-line rounded-md bg-card">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">Run plans</h2>
          <p className="text-sm text-muted mt-1">Put the tests of a tag, such as smoke, in groups. A group runs its tests in your order on one computer, in one browser, each going on where the one before it ended. Groups run side by side on whatever computers are free and share nothing. Leave out steps a batch does not need. A tag with a plan runs by it everywhere: here, in your pipeline and on schedules.</p>
        </div>
        {!making && <Button size="sm" variant="secondary" onClick={() => setMaking(true)} data-testid="saved-batch-new">New run plan</Button>}
      </div>

      {loadError && <Callout tone="danger" className="mt-3">{loadError} <button type="button" className="underline" onClick={load}>Try again</button></Callout>}
      {making && <NewPlan tagsFree={tagsFree} onCancel={() => setMaking(false)} onMade={(p) => { setMaking(false); setPlans(ps => [...(ps || []), p]); setOpen(p.id); }} />}

      {plans && plans.length > 0 && (
        <ul className="mt-4 divide-y divide-line">
          {plans.map(p => (
            <li key={p.id} className="py-3" data-testid="saved-batch">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-ink">{p.name}</span>
                <span className="text-xs text-muted">· {p.tag ? `Tag ${p.tag}` : 'Tests you picked'} · {p.environment_name || 'As recorded'}</span>
                {p.last_status && <StatusBadge status={p.last_status} />}
                <span className="ml-auto flex gap-2">
                  <Button size="sm" onClick={() => run(p)} disabled={starting !== null || (!p.lines.flat().length && !p.loose.length)}>{starting === p.id ? 'Starting…' : 'Run'}</Button>
                  <Button size="sm" variant="secondary" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? 'Close' : 'Open'}</Button>
                  <Button size="sm" variant="ghost" onClick={() => remove(p)}>Delete</Button>
                </span>
              </div>
              {open === p.id ? <PlanView plan={p} environments={environments} onSaved={replace} />
                : <Summary plan={p} />}
            </li>
          ))}
        </ul>
      )}
      {plans && plans.length === 0 && !making && <p className="text-xs text-muted mt-3">No run plan yet.</p>}
    </section>
  );
}

function Summary({ plan }: { plan: SavedBatch }) {
  const groups = plan.tests.filter((_, i) => isGroup(plan, i));
  const alone = plan.tag ? plan.loose.length : plan.tests.length - groups.length;
  const out = Object.values(plan.left_out || {}).reduce((n, l) => n + l.length, 0);
  return (
    <p className="text-xs text-muted mt-1" data-testid="saved-batch-line">
      {groups.length} {groups.length === 1 ? 'group' : 'groups'} · {alone} {alone === 1 ? 'test' : 'tests'} on {alone === 1 ? 'its' : 'their'} own{out > 0 && ` · ${out} ${out === 1 ? 'step' : 'steps'} left out`}
    </p>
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
    <div className="mt-4 p-3 border border-line rounded-md" data-testid="saved-batch-editor">
      <Segmented<'tag' | 'picked'> value={kind} onChange={setKind} className="mb-3" options={[{ value: 'tag', label: 'For a tag' }, { value: 'picked', label: 'Tests I pick' }]} />
      {kind === 'tag' ? (
        <Field label="Tag" hint={tagsFree.length ? 'The tag\'s tests are in the plan, also tests that get the tag later.' : 'Every tag has a plan already, or no test has a tag yet. You add tags on a test\'s page.'}>
          <Select value={tag} onChange={e => setTag(e.target.value)} className="w-full text-sm sm:max-w-sm" aria-label="Tag">
            <option value="">Choose a tag…</option>
            {tagsFree.map(t => <option key={t} value={t}>{t}</option>)}
          </Select>
        </Field>
      ) : (
        <Field label="Name" hint="Your pipeline and the command line start it by this name.">
          <Input value={name} onChange={e => setName(e.target.value)} placeholder="Checkout flow" className="w-full text-sm sm:max-w-sm" aria-label="Name" />
        </Field>
      )}
      {error && <Callout tone="danger" className="mt-3">{error}</Callout>}
      <div className="flex gap-2 mt-3">
        <Button size="sm" onClick={make} disabled={busy || (kind === 'tag' ? !tag : !name.trim())}>Make the plan</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

// The plan itself, as it will run: changed and saved at once.
function PlanView({ plan, environments, onSaved }: { plan: SavedBatch; environments: Environment[]; onSaved: (p: SavedBatch) => void }) {
  const { projects } = useApp();
  const [projectId, setProjectId] = useState(projects[0]?.id || '');
  const projectTests = useProjectTests(plan.tag ? null : projectId, null);
  const [name, setName] = useState(plan.name);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => setName(plan.name), [plan.name]);

  // Changes show at once and are saved in order: only the newest answer is shown, and a refusal puts
  // back the plan as the server last had it.
  const seq = useRef(0);
  const good = useRef(plan);
  async function save(change: SavedBatchInput) {
    const mine = ++seq.current;
    setSaving(true); setError('');
    try {
      const saved = (await updateSavedBatch(plan.id, change)).savedBatch;
      good.current = saved;
      if (mine === seq.current) onSaved(saved);
      return true;
    } catch (err: any) {
      setError(err.message || 'It could not be saved');
      if (mine === seq.current) { onSaved(good.current); setName(good.current.name); }
      return false;
    } finally { if (mine === seq.current) setSaving(false); }
  }
  // A removed test leaves the plan with the next change (the server refuses an id that is no test).
  const lines = plan.tests.map(l => l.filter(t => !t.gone).map(t => t.id));
  const names = plan.group_names;
  // Each line keeps its name and its helper choices by place: lines only ever empty in place or come at the end.
  const saveLines = (l: string[][], n: string[], h: Record<string, 'once' | 'each'>[] = plan.group_helpers || [], c: PlanCopy[][] = plan.group_copies || []) => {
    // Lines that became empty go, with their names, choices and copies.
    const keep = l.map((x, i) => [x, n[i] ?? '', h[i] || {}, c[i] || []] as const).filter(([x]) => x.length);
    return save({ lines: keep.map(([x]) => [...x]), groupNames: keep.map(([, nm]) => nm), groupHelpers: keep.map(([, , hc]) => hc), groupCopies: keep.map(([, , , cc]) => cc) });
  };
  // Copies (part 4): a group's sit with it, a test's by its id. Shown at once, then saved.
  const [datasets, setDatasets] = useState<{ id: string; name: string; row_count: number }[]>([]);
  useEffect(() => { fetchDatasets().then(r => setDatasets(r.datasets)).catch(() => {}); }, []);
  function setGroupCopies(gi: number, next: PlanCopy[]) {
    const c = lines.map((_, i) => (i === gi ? next : (plan.group_copies || [])[i] || []));
    onSaved({ ...plan, group_copies: c });
    saveLines(lines, names, plan.group_helpers || [], c);
  }
  function setTestCopies(testId: string, next: PlanCopy[]) {
    const tc = { ...(plan.test_copies || {}), [testId]: next };
    if (!next.length) delete tc[testId];
    onSaved({ ...plan, test_copies: tc });
    save({ testCopies: tc });
  }
  function chooseHelper(gi: number, helperId: string, choice: 'once' | 'each') {
    const h = lines.map((_, i) => ({ ...((plan.group_helpers || [])[i] || {}) }));
    h[gi][helperId] = choice;
    onSaved({ ...plan, group_helpers: h });
    saveLines(lines, names, h);
  }
  const groupIdx = plan.tests.map((_, i) => i).filter(i => isGroup(plan, i));
  const looseTests: SavedBatchTest[] = plan.tag ? plan.loose : plan.tests.filter((_, i) => !isGroup(plan, i)).map(l => l[0]);
  const used = new Set([...lines.flat(), ...(plan.tag ? plan.loose.map(t => t.id) : [])]);

  function move(gi: number, ti: number, by: number) {
    const l = [...lines[gi]]; const to = ti + by;
    if (to < 0 || to >= l.length) return;
    [l[ti], l[to]] = [l[to], l[ti]];
    saveLines(lines.map((x, i) => i === gi ? l : x), names);
  }
  // Out of its group: a tag's test runs on its own again; a picked test leaves the plan.
  function takeOut(gi: number, id: string) {
    const l = lines.map((x, i) => i === gi ? x.filter(t => t !== id) : x);
    if (!plan.tag) { l.push([id]); return saveLines(l, [...names, '']); }
    return saveLines(l, names);
  }
  function addTo(gi: number, id: string) {
    // From the tests on their own (a line of its own in a picked plan) into this group, at its end.
    const l = lines.map((x, i) => (!isGroup(plan, i) && x.includes(id) ? [] : x));
    l[gi] = [...l[gi], id];
    saveLines(l, names);
  }
  function newGroup(id: string) {
    const l = lines.map((x, i) => (!isGroup(plan, i) && x.includes(id) ? [] : x));
    saveLines([...l, [id]], [...names, `Group ${groupIdx.length + 1}`]);
  }
  function deleteGroup(gi: number) {
    const freed = lines[gi];
    const l = lines.map((x, i) => i === gi ? [] : x);
    if (plan.tag) return saveLines(l, names);
    return saveLines([...l, ...freed.map(id => [id])], [...names, ...freed.map(() => '')]);
  }
  function removePicked(id: string) {
    saveLines(lines.map(x => x.filter(t => t !== id)), names);
  }
  function toggleStep(testId: string, stepId: string) {
    const now = new Set(plan.left_out?.[testId] || []);
    now.has(stepId) ? now.delete(stepId) : now.add(stepId);
    const next = { ...(plan.left_out || {}), [testId]: [...now] };
    if (!now.size) delete next[testId];
    // The tick shows at once; the answer (or a refusal, which puts it back) follows.
    onSaved({ ...plan, left_out: next });
    save({ leftOut: next });
  }

  return (
    <div className="mt-3 p-3 border border-line rounded-md" data-testid="run-plan-view">
      <div className="grid sm:grid-cols-2 gap-3 mb-2">
        <Field label="Name" hint={plan.tag ? `For the tag “${plan.tag}”: a batch of this tag runs by this plan.` : 'Your pipeline and the command line start it by this name.'}>
          <Input value={name} onChange={e => setName(e.target.value)} onBlur={() => name.trim() && name !== plan.name && save({ name })} className="w-full text-sm" aria-label="Name" />
        </Field>
        <Field label="Environment" hint="When you press Run here or on a schedule. A batch started with another environment (your pipeline, the form below) uses that one: the plan is the same in every environment.">
          <Select value={plan.environment_id || ''} onChange={e => save({ environmentId: e.target.value || null })} className="w-full text-sm">
            <option value="">As recorded</option>
            {environments.map(env => <option key={env.id} value={env.id}>{env.name}</option>)}
          </Select>
        </Field>
      </div>
      <p className="text-xs text-muted mb-2" aria-live="polite">{saving ? 'Saving…' : 'Every change is saved at once.'}</p>
      {error && <Callout tone="danger" className="mb-3">{error}</Callout>}

      {!plan.tag && projects.length > 1 && (
        <Field label="Add tests from" hint="A plan may hold tests of several projects.">
          <Select value={projectId} onChange={e => setProjectId(e.target.value)} className="w-full text-sm sm:max-w-sm">
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
      )}

      {groupIdx.map((gi, n) => (
        <div key={lines[gi][0] || gi} className="mt-3 p-3 border border-line rounded-md" data-testid="saved-batch-edit-line">
          <div className="flex items-center gap-2 mb-1">
            <Input defaultValue={names[gi] || `Group ${n + 1}`} key={names[gi]} aria-label={`Name of group ${n + 1}`} className="text-sm font-medium max-w-xs"
              onBlur={e => { const v = e.target.value.trim(); if (!v) { e.target.value = names[gi] || `Group ${n + 1}`; return; } if (v !== (names[gi] || `Group ${n + 1}`)) saveLines(lines, names.map((x, i) => i === gi ? v : x)); }} />
            <span className="text-xs text-muted">In this order on one computer, in one browser: each test goes on where the one before it ended, also after a failure</span>
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => deleteGroup(gi)}>Remove group</Button>
          </div>
          <ol className="text-sm text-ink">
            {plan.tests[gi].map((t, ti) => (
              <TestRow key={t.id} test={t} n={ti + 1} first={ti === 0} leftOut={plan.left_out?.[t.id] || []} onToggle={toggleStep}
                after={ti > 0 ? plan.tests[gi][ti - 1].title : null}
                dataNote={t.data ? (ti < plan.tests[gi].length - 1 ? 'has a data list, but in a group only the last test runs once per row: this one runs once (copy the group to run it with other data)' : 'has data: runs once for each row, one after another') : null}
                actions={<>
                  <Button size="sm" variant="ghost" aria-label={`Move ${t.title} up`} disabled={ti === 0} onClick={() => move(gi, ti, -1)}>↑</Button>
                  <Button size="sm" variant="ghost" aria-label={`Move ${t.title} down`} disabled={ti === plan.tests[gi].length - 1} onClick={() => move(gi, ti, 1)}>↓</Button>
                  <Button size="sm" variant="ghost" aria-label={`Take ${t.title} out of the group`} onClick={() => takeOut(gi, t.id)}>Take out</Button>
                </>} />
            ))}
          </ol>
          <GroupHelpers tests={plan.tests[gi]} chosen={(plan.group_helpers || [])[gi] || {}} onChoose={(hid, c) => chooseHelper(gi, hid, c)} />
          <Copies of={names[gi] || `Group ${n + 1}`} what="group" copies={(plan.group_copies || [])[gi] || []} datasets={datasets} environments={environments} onChange={next => setGroupCopies(gi, next)} />
          <Select value="" aria-label={`Add a test to ${names[gi] || `group ${n + 1}`}`} onChange={e => e.target.value && addTo(gi, e.target.value)} className="mt-1 text-sm sm:max-w-sm w-full">
            <option value="">Then…</option>
            {plan.tag ? looseTests.map(t => <option key={t.id} value={t.id}>{t.title}</option>)
              : <TestOptions tests={[...looseTests.map(t => ({ id: t.id, title: t.title || 'A removed test', action_count: 0, helper: !!t.helper })), ...(projectTests || []).filter(t => !used.has(t.id))]} />}
          </Select>
        </div>
      ))}

      <div className="mt-4" data-testid="run-plan-loose">
        <h3 className="text-xs font-medium text-muted mb-1">Not in a group: each runs on its own, side by side</h3>
        {looseTests.length === 0 && <p className="text-xs text-muted">{plan.tag ? `Every test of the tag “${plan.tag}” is in a group.` : 'None.'}</p>}
        <ul className="text-sm text-ink">
          {looseTests.map(t => (
            <TestRow key={t.id} test={t} first leftOut={plan.left_out?.[t.id] || []} onToggle={toggleStep}
              below={<Copies of={t.title || 'This test'} what="test" copies={(plan.test_copies || {})[t.id] || []} datasets={datasets} environments={environments} onChange={next => setTestCopies(t.id, next)} />}
              actions={<>
                <Select value="" aria-label={`Put ${t.title} in a group`} onChange={e => { const v = e.target.value; if (v === 'new') newGroup(t.id); else if (v) addTo(Number(v), t.id); }} className="text-xs">
                  <option value="">Put in a group…</option>
                  {groupIdx.map((gi, n) => <option key={gi} value={gi}>{names[gi] || `Group ${n + 1}`}</option>)}
                  <option value="new">A new group</option>
                </Select>
                {!plan.tag && <Button size="sm" variant="ghost" aria-label={`Remove ${t.title}`} onClick={() => removePicked(t.id)}>Remove</Button>}
              </>} />
          ))}
        </ul>
        {!plan.tag && (
          <Select value="" aria-label="Add a test" onChange={e => { const id = e.target.value; if (id) saveLines([...lines, [id]], [...names, '']); }} className="mt-2 text-sm sm:max-w-sm w-full">
            <option value="">Add a test…</option>
            <TestOptions tests={(projectTests || []).filter(t => !used.has(t.id))} />
          </Select>
        )}
      </div>
    </div>
  );
}

// A test of the plan, with its steps to tick: an unticked step is left out in this plan only.
function TestRow({ test, n, first, after, leftOut, onToggle, actions, below, dataNote }: { test: SavedBatchTest; n?: number; first: boolean; after?: string | null; leftOut: string[]; onToggle: (testId: string, stepId: string) => void; actions: React.ReactNode; below?: React.ReactNode; dataNote?: string | null }) {
  const [open, setOpen] = useState(false);
  const [steps, setSteps] = useState<any[] | null>(null);
  useEffect(() => { if (open && !steps) fetchSession(test.id).then(d => setSteps(d.actions || []), () => setSteps([])); }, [open]);
  const out = new Set(leftOut);
  // A test that opens no page before its first step: the first of a group, or on its own, starts empty.
  const opensNothing = first && steps && steps.some(s => s.action_type === 'navigate') && !steps.some(s => s.action_type === 'navigate' && !out.has(s.id));
  return (
    <li className="py-1" data-testid="run-plan-test">
      <div className="flex flex-wrap items-center gap-2">
        {n != null && <span className="text-muted w-5 text-right">{n}.</span>}
        <span className="flex-1 min-w-0">
          {test.gone ? 'A removed test' : test.title}
          {test.helper && <Badge tone="neutral" className="ml-1">Helper</Badge>}
          {test.untagged && <span className="text-xs text-warning-fg"> · no longer has the tag: it does not run in this plan</span>}
          {after && <span className="text-xs text-muted"> · starts where “{after}” ended</span>}
          {dataNote && <span className="text-xs text-muted"> · {dataNote}</span>}
          {leftOut.length > 0 && <span className="text-xs text-muted"> · {leftOut.length} {leftOut.length === 1 ? 'step' : 'steps'} left out</span>}
        </span>
        {!test.gone && <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide steps' : 'Steps'}</Button>}
        {actions}
      </div>
      {below}
      {open && (
        <div className="ml-7 mt-1 mb-2" data-testid="run-plan-steps">
          {!steps ? <p className="text-xs text-muted">Reading the steps…</p> : (
            <>
              <p className="text-xs text-muted mb-1">Untick a step to leave it out when this plan runs. The test on its own, and in other plans, keeps every step.</p>
              <ul>
                {steps.map((s, i) => {
                  const block = BLOCK.has(s.action_type);
                  const leadingUse = i === 0 && s.action_type === 'run-test';
                  return (
                    <li key={s.id} className="flex items-start gap-2 text-xs py-0.5">
                      {block ? <span className="w-4" /> : (
                        <input type="checkbox" checked={!out.has(s.id)} disabled={leadingUse} onChange={() => onToggle(test.id, s.id)} aria-label={`Run step ${s.sequence}`} className="mt-0.5" />
                      )}
                      <span className={out.has(s.id) ? 'text-muted line-through' : 'text-ink'}>
                        {s.sequence}. {stepSentence(s)}
                        {leadingUse && <span className="text-muted"> · a helper at the start runs as the test is written</span>}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {opensNothing && <Callout tone="warning" className="mt-2">Nothing opens a page in this test now, and nothing runs before it: it starts on an empty page and will likely fail.</Callout>}
            </>
          )}
        </div>
      )}
    </li>
  );
}

// The helpers a group's tests run, each with how often it runs in this group. Nothing is chosen for you:
// a helper with no choice runs as each test is written.
function GroupHelpers({ tests, chosen, onChoose }: { tests: SavedBatchTest[]; chosen: Record<string, 'once' | 'each'>; onChoose: (helperId: string, c: 'once' | 'each') => void }) {
  const used = new Map<string, { title: string; by: string[] }>();
  for (const t of tests) for (const h of t.helpers || []) {
    const e = used.get(h.id) || { title: h.title, by: [] };
    e.by.push(t.title || 'A test'); used.set(h.id, e);
  }
  if (!used.size) return null;
  return (
    <div className="mt-2 mb-1 p-2 rounded-md bg-raised" data-testid="run-plan-helpers">
      <p className="text-xs font-medium text-ink">Helpers used in this group</p>
      {[...used].map(([id, h]) => (
        <fieldset key={id} className="mt-1 text-xs">
          <legend className="text-ink">{h.title} <span className="text-muted">· used by {h.by.join(', ')}</span></legend>
          <label className="mr-4 inline-flex items-center gap-1"><input type="radio" name={`h-${id}-${tests[0]?.id}`} checked={chosen[id] === 'once'} onChange={() => onChoose(id, 'once')} /> Once for this group (where it first comes; later tests leave it out)</label>
          <label className="inline-flex items-center gap-1"><input type="radio" name={`h-${id}-${tests[0]?.id}`} checked={chosen[id] === 'each'} onChange={() => onChoose(id, 'each')} /> Before each test that uses it</label>
          {!chosen[id] && <span className="block text-muted">Not chosen: every test that uses it runs it itself.</span>}
        </fieldset>
      ))}
    </div>
  );
}

// Copies of a group or a test (part 4): the same tests, order and steps, run once for each row of the
// copy's own dataset, in the environments it is for. Only the name and the data are the copy's own.
function Copies({ of, what, copies, datasets, environments, onChange }: { of: string; what: 'group' | 'test'; copies: PlanCopy[]; datasets: { id: string; name: string; row_count: number }[]; environments: Environment[]; onChange: (next: PlanCopy[]) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const nameOf = (id: string) => datasets.find(d => d.id === id);
  const fresh = (base: string) => { let n = base, k = 2; while (copies.some(c => c.name.toLowerCase() === n.toLowerCase())) n = `${base} ${k++}`; return n; };
  if (!datasets.length && !copies.length) return null;
  return (
    <div className={what === 'test' ? 'ml-7 mb-1' : 'mt-2'} data-testid={`run-plan-copies-${what}`}>
      {copies.length > 0 && (
        <ul className="space-y-1 mb-1">
          {copies.map((c, i) => (
            <li key={i} className="text-xs p-2 rounded-md bg-raised" data-testid="run-plan-copy">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted">Copy:</span>
                <Input defaultValue={c.name} key={c.name} aria-label={`Name of the copy ${c.name}`} className="h-7 text-xs max-w-[12rem]"
                  onBlur={e => { const v = e.target.value.trim(); if (v && v !== c.name) onChange(copies.map((x, j) => (j === i ? { ...x, name: v } : x))); }} />
                <span className="text-muted">
                  {nameOf(c.datasetId)?.name || 'a removed dataset'} · {c.rowIds ? `${c.rowIds.length} of ${nameOf(c.datasetId)?.row_count ?? '?'} rows` : `every row (${nameOf(c.datasetId)?.row_count ?? 0})`}
                  {' · '}{c.environmentIds ? c.environmentIds.map(id => environments.find(e => e.id === id)?.name || 'a removed environment').join(', ') : 'every environment'}
                </span>
                <Button size="sm" variant="ghost" onClick={() => setOpen(open === i ? null : i)}>{open === i ? 'Done' : 'Change'}</Button>
                <Button size="sm" variant="ghost" aria-label={`Remove the copy ${c.name}`} onClick={() => onChange(copies.filter((_, j) => j !== i))}>Remove</Button>
              </div>
              {open === i && <EntryEditor entry={{ ...c, rowCount: nameOf(c.datasetId)?.row_count }} environments={environments} onChange={ne => onChange(copies.map((x, j) => (j === i ? { ...x, rowIds: ne.rowIds, environmentIds: ne.environmentIds } : x)))} />}
            </li>
          ))}
        </ul>
      )}
      {datasets.length > 0 && (
        <Select value="" aria-label={`Copy ${of} with other data`} className="text-xs h-7"
          onChange={e => { const d = nameOf(e.target.value); if (d) onChange([...copies, { name: fresh(`${of} · ${d.name}`).slice(0, 100), datasetId: d.id, rowIds: null, environmentIds: null }]); }}>
          <option value="">{what === 'group' ? 'Copy this group with other data…' : 'Copy with other data…'}</option>
          {datasets.map(d => <option key={d.id} value={d.id}>{d.name} · {d.row_count} {d.row_count === 1 ? 'row' : 'rows'}: once per row</option>)}
        </Select>
      )}
    </div>
  );
}
