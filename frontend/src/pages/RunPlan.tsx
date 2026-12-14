// A run plan on its own page (owner 2026-12-14: "UI is looking bad … flow is completely unclear").
// Two parts, top to bottom: the groups (tests in order, in one browser) and the tests on their own.
// Tests are put in a group by ticking them in the order they run. Every change is saved at once
// (no draft): what you see is what runs, here, in CI and on schedules.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { Check, ChevronDown, ChevronUp, Database, ListChecks, Pencil, Play, Plus, Trash2, X } from 'lucide-react';
import { Page, PageHeader, usePageTitle, Button, IconButton, Field, Input, Select, Callout, Badge, cx } from '../ui';
import { useConfirm } from '../ui/confirm';
import { useApp } from '../context/AppContext';
import { fetchSavedBatch, updateSavedBatch, deleteSavedBatch, readJiraForPlan, fetchSession, fetchDatasets, fetchEnvironments, fetchDevices, fetchGridBrowsers, type SavedBatch, type SavedBatchTest, type SavedBatchInput, type PlanCopy, type DeviceProfile, type LocalEngine } from '../lib/api';
import { EntryEditor } from '../components/TestDataList';
import { isGroup, planIsEmpty, usePlanStarter, follows, planTests } from '../components/RunPlans';
import { engineName, engineNames, DEVICE_LABEL, ENGINE_SMALL_PRINT } from '../lib/browserNames';
import { deviceChoice, EACH_AS_RECORDED } from '../lib/screenWords';
import { useJira } from '../lib/jira';
import { DateTime } from '../ui/format';
import { useProjectTests } from '../components/RunTestEditor';
import { stepSentence } from '../lib/stepWords.js';
import type { Environment } from '../types';

const BLOCK = new Set(['block-start', 'block-end', 'condition']);
type Choice = 'once' | 'each';
type Dataset = { id: string; name: string; row_count: number };
type Pickable = { id: string; title: string; helper?: boolean; project?: string };

export function RunPlan() {
  const { planId = '' } = useParams();
  const [plan, setPlan] = useState<SavedBatch | null>(null);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [loadError, setLoadError] = useState('');
  usePageTitle(plan?.name || 'Run plan');
  const load = () => {
    setLoadError('');
    fetchSavedBatch(planId).then(d => {
      setPlan(d.savedBatch);
      // A sprint's or version's stories, read again as the person who opens the plan (quietly: the last reading stays when Jira cannot be asked).
      if (d.savedBatch.selection.kind === 'jira') readJiraForPlan(planId).then(r => setPlan(r.savedBatch), () => {});
    }).catch((err: any) => setLoadError(err?.status === 404 ? 'This run plan does not exist. It may have been deleted.' : err?.message || 'The run plan could not be read'));
    fetchEnvironments().then(d => setEnvironments(d.environments)).catch(() => {});
  };
  useEffect(load, [planId]);

  if (loadError) return (
    <Page width="narrow">
      <PageHeader title="Run plan" breadcrumb={<Link to="/batches" className="hover:underline">Batches</Link>} />
      <Callout tone="danger">{loadError} <button type="button" className="underline" onClick={load}>Try again</button> · <Link to="/batches" className="underline">Back to Batches</Link></Callout>
    </Page>
  );
  if (!plan) return <Page width="narrow"><p className="text-sm text-muted">Loading…</p></Page>;
  return <PlanEditor key={plan.id} plan={plan} environments={environments} onSaved={setPlan} />;
}

function PlanEditor({ plan, environments, onSaved }: { plan: SavedBatch; environments: Environment[]; onSaved: (p: SavedBatch) => void }) {
  const { projects } = useApp();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [projectId, setProjectId] = useState(projects[0]?.id || '');
  // The plan's tests are found by what it is for (a tag, a story, a project, a sprint), or picked by hand.
  const found = follows(plan);
  const theTests = planTests(plan);
  const projectTests = useProjectTests(found ? null : projectId, null);
  const [name, setName] = useState(plan.name);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const starter = usePlanStarter();
  const starting = starter.starting !== null;
  const [renaming, setRenaming] = useState(false);
  // Which list of tests to tick is open: for a new group, for a group (its place), or for the plan itself.
  const [picking, setPicking] = useState<'new' | 'plan' | number | null>(null);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  useEffect(() => setName(plan.name), [plan.name]);
  useEffect(() => { fetchDatasets().then(r => setDatasets(r.datasets)).catch(() => {}); }, []);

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
  const names = lines.map((_, i) => plan.group_names[i] ?? '');
  // Each line keeps its name, its helper choices and its copies by place.
  const saveLines = (l: string[][], n: string[], h: Record<string, Choice>[] = plan.group_helpers || [], c: PlanCopy[][] = plan.group_copies || []) => {
    // Lines that became empty go, with their names, choices and copies.
    const keep = l.map((x, i) => [x, n[i] ?? '', h[i] || {}, c[i] || []] as const).filter(([x]) => x.length);
    return save({ lines: keep.map(([x]) => [...x]), groupNames: keep.map(([, nm]) => nm), groupHelpers: keep.map(([, , hc]) => hc), groupCopies: keep.map(([, , , cc]) => cc) });
  };
  const groupIdx = plan.tests.map((_, i) => i).filter(i => isGroup(plan, i));
  const groupName = (gi: number) => names[gi] || `Group ${groupIdx.indexOf(gi) + 1}`;
  const looseTests: SavedBatchTest[] = found ? plan.loose : plan.tests.filter((_, i) => !isGroup(plan, i)).map(l => l[0]).filter(Boolean);
  const used = new Set([...lines.flat(), ...(found ? plan.loose.map(t => t.id) : [])]);
  // A test on its own that goes into a group leaves its own line (a tag's are in no line at all).
  const without = (ids: string[]) => lines.map((x, i) => (!isGroup(plan, i) ? x.filter(id => !ids.includes(id)) : x));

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
  function chooseHelper(gi: number, helperId: string, choice: Choice) {
    const h = lines.map((_, i) => ({ ...((plan.group_helpers || [])[i] || {}) }));
    h[gi][helperId] = choice;
    onSaved({ ...plan, group_helpers: h });
    saveLines(lines, names, h);
  }
  function move(gi: number, ti: number, by: number) {
    const l = [...lines[gi]]; const to = ti + by;
    if (to < 0 || to >= l.length) return;
    [l[ti], l[to]] = [l[to], l[ti]];
    saveLines(lines.map((x, i) => i === gi ? l : x), names);
  }
  // Out of its group: a tag's test runs on its own again; a picked test gets a line of its own.
  function takeOut(gi: number, id: string) {
    const l = lines.map((x, i) => i === gi ? x.filter(t => t !== id) : x);
    if (!found) return saveLines([...l, [id]], [...names, '']);
    return saveLines(l, names);
  }
  function addTo(gi: number, ids: string[]) {
    const l = without(ids);
    l[gi] = [...l[gi], ...ids];
    saveLines(l, names);
  }
  function newGroup(ids: string[]) {
    let n = groupIdx.length + 1;
    while (names.some(x => x.toLowerCase() === `group ${n}`)) n++;
    saveLines([...without(ids), ids], [...names, `Group ${n}`]);
  }
  async function removeGroup(gi: number) {
    const count = lines[gi].length;
    const stay = found ? `Its ${count === 1 ? 'test runs' : `${count} tests run`} on ${count === 1 ? 'its' : 'their'} own again.` : `Its ${count === 1 ? 'test stays' : `${count} tests stay`} in the plan and ${count === 1 ? 'runs on its' : 'run on their'} own.`;
    if (!(await confirm({ title: `Remove the group “${groupName(gi)}”?`, message: `${stay} Its helper choices and its copies with other data go with it.`, confirmLabel: 'Remove the group', danger: true }))) return;
    const freed = lines[gi];
    const l = lines.map((x, i) => i === gi ? [] : x);
    if (found) return saveLines(l, names);
    return saveLines([...l, ...freed.map(id => [id])], [...names, ...freed.map(() => '')]);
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
  const run = () => starter.run(plan);
  async function removePlan() {
    if (!(await confirm({ title: `Delete the run plan “${plan.name}”?`, message: 'Its tests stay. Results of earlier runs stay under Past batches.', confirmLabel: 'Delete', danger: true }))) return;
    try { await deleteSavedBatch(plan.id); toast.success('The run plan is deleted'); navigate('/batches'); }
    catch (err: any) { toast.error(err.message || 'It could not be deleted'); }
  }

  // What can be ticked: the tests on their own, and for a plan of picked tests also the project's other tests.
  const looseNow: Pickable[] = looseTests.filter(t => !t.gone).map(t => ({ id: t.id, title: t.title || 'A test', helper: !!t.helper, project: projects.length > 1 ? t.project : undefined }));
  const fromProject: Pickable[] = found ? [] : (projectTests || []).filter(t => !used.has(t.id)).map(t => ({ id: t.id, title: t.title, helper: !!t.helper }));
  const projectChoice = !found && projects.length > 1 ? (
    <Field label="Show tests of the project" className="mb-2">
      <Select value={projectId} onChange={e => setProjectId(e.target.value)} className="w-full text-sm sm:max-w-sm">
        {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </Select>
    </Field>
  ) : null;
  const nothingToTick = found ? `All of ${theTests} are in a group already. Take a test out of its group to use it here.` : 'This project has no other test. Record one first.';

  const groups = groupIdx.length;
  const alone = looseTests.filter(t => !t.helper && !t.gone).length;
  const starts = groups + alone;

  return (
    <Page width="narrow">
      <PageHeader
        breadcrumb={<Link to="/batches" className="hover:underline">Batches</Link>}
        title={renaming ? (
          <Input autoFocus value={name} onChange={e => setName(e.target.value)} aria-label="Name of the run plan" className="h-10 text-xl font-semibold max-w-md"
            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setName(plan.name); setRenaming(false); } }}
            onBlur={() => { setRenaming(false); if (name.trim() && name !== plan.name) save({ name: name.trim() }); else setName(plan.name); }} />
        ) : (
          <span className="inline-flex items-center gap-1.5">{plan.name}<IconButton size="sm" label="Rename the run plan" onClick={() => setRenaming(true)}><Pencil /></IconButton></span>
        )}
        meta={<span data-testid="run-plan-for">Run plan for {theTests}{found ? '. Tests that match later join by themselves.' : ''}</span>}
        actions={<>
          <span className="text-xs text-muted" aria-live="polite" data-testid="run-plan-saved">{saving ? 'Saving…' : 'Every change is saved'}</span>
          <Button onClick={run} disabled={starting || planIsEmpty(plan)}><Play aria-hidden /> {starting ? 'Starting…' : 'Run this plan'}</Button>
        </>}
      />
      <div data-testid="run-plan-view">
        {error && <Callout tone="danger" className="mb-4">{error}</Callout>}

        <p className="mb-5 px-4 py-3 rounded-md bg-raised text-sm text-ink" data-testid="run-plan-how">
          {starts === 0 ? 'This plan has no test yet.' : <>
            When this plan runs, <strong className="font-semibold">{groups > 0 && `${groups} ${groups === 1 ? 'group' : 'groups'}`}{groups > 0 && alone > 0 && ' and '}{alone > 0 && `${alone} ${alone === 1 ? 'test' : 'tests'} on ${alone === 1 ? 'its' : 'their'} own`}</strong> {starts === 1 ? 'starts, in its own browser.' : 'start at the same time, each in its own browser.'}
            {groups > 0 && ' A group runs its tests one after another in the same browser.'}
            {(plan.engines?.length || 0) > 1 && ` All of it runs once in each of ${engineNames(plan.engines!)}.`}
          </>}
        </p>

        {found && projects.length > 1 && (
          <section aria-label="Projects" className="mb-5 px-4 py-3 border border-line rounded-md bg-card" data-testid="run-plan-projects">
            <span className="block text-xs font-medium text-muted mb-1.5">Only tests of these projects (none ticked = every project)</span>
            <div className="flex flex-wrap gap-1.5">
              {projects.map(pr => {
                const on = (plan.project_ids || []).includes(pr.id);
                return (
                  <button key={pr.id} type="button" aria-pressed={on} onClick={() => save({ projectIds: on ? (plan.project_ids || []).filter(x => x !== pr.id) : [...(plan.project_ids || []), pr.id] })}
                    className={cx('inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border cursor-pointer', on ? 'bg-brand-100 text-brand-700 border-brand-300' : 'bg-raised text-muted border-line')}>
                    {on && <Check className="w-3 h-3" aria-hidden />}{pr.name}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <HowItRuns plan={plan} environments={environments} save={save} onRead={onSaved} />

        {/* ---------- Groups ---------- */}
        <section aria-label="Groups" className="mb-8">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-ink">Groups</h2>
            {picking !== 'new' && <Button size="sm" onClick={() => setPicking('new')} data-testid="run-plan-new-group"><Plus className="w-3.5 h-3.5" aria-hidden /> New group</Button>}
          </div>
          <p className="text-sm text-muted mt-0.5 mb-3">Put tests in a group when they must run in order. Each test continues where the one before it stopped, for example still signed in, with the cart filled.</p>

          {picking === 'new' && (
            <TestPicker title="New group" hint="Tick the tests in the order they should run. You can change the order later."
              min={2} confirmLabel={n => `Make a group of ${n} tests`} tests={[...looseNow.filter(t => !t.helper), ...fromProject.filter(t => !t.helper)]}
              extra={projectChoice} empty={nothingToTick} onCancel={() => setPicking(null)} onConfirm={ids => { setPicking(null); newGroup(ids); }} />
          )}

          {groups === 0 && picking !== 'new' && (
            <div className="px-4 py-6 border border-dashed border-line-strong rounded-md text-center" data-testid="run-plan-no-groups">
              <p className="text-sm text-ink">No group yet: every test runs on its own.</p>
              <p className="text-xs text-muted mt-1">Press <span className="text-ink font-medium">New group</span> and tick the tests that belong together.</p>
            </div>
          )}

          <div className="space-y-4">
            {groupIdx.map((gi, n) => (
              <GroupCard key={lines[gi][0] || gi} plan={plan} gi={gi} name={groupName(gi)} number={n + 1} datasets={datasets} environments={environments}
                onRename={v => {
                  const old = groupName(gi);
                  const c = lines.map((_, i) => ((plan.group_copies || [])[i] || []).map(x => (i === gi && x.name.startsWith(`${old} · `) ? { ...x, name: `${v} · ${x.name.slice(old.length + 3)}`.slice(0, 100) } : x)));
                  saveLines(lines, names.map((x, i) => i === gi ? v : x), plan.group_helpers || [], c);
                }}
                onRemove={() => removeGroup(gi)} onMove={(ti, by) => move(gi, ti, by)} onTakeOut={id => takeOut(gi, id)} onToggleStep={toggleStep}
                onChooseHelper={(hid, c) => chooseHelper(gi, hid, c)} onCopies={next => setGroupCopies(gi, next)}
                picker={picking === gi ? (
                  <TestPicker title={`Add tests to “${groupName(gi)}”`} hint="They are added at the end of the group, in the order you tick them. Move them with the arrows afterwards."
                    confirmLabel={k => `Add ${k} ${k === 1 ? 'test' : 'tests'}`} tests={[...looseNow, ...fromProject]} extra={projectChoice} empty={nothingToTick}
                    onCancel={() => setPicking(null)} onConfirm={ids => { setPicking(null); addTo(gi, ids); }} />
                ) : null}
                onAdd={() => setPicking(gi)} />
            ))}
          </div>
        </section>

        {/* ---------- Tests on their own ---------- */}
        <section aria-label="Tests on their own" className="mb-8" data-testid="run-plan-loose">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-ink">Tests on their own</h2>
            {!found && picking !== 'plan' && <Button size="sm" variant="secondary" onClick={() => setPicking('plan')}><Plus className="w-3.5 h-3.5" aria-hidden /> Add tests</Button>}
          </div>
          <p className="text-sm text-muted mt-0.5 mb-3">Not in a group. Each runs by itself in a fresh browser, at the same time as the groups.</p>
          {picking === 'plan' && (
            <TestPicker title="Add tests to the plan" hint="They run on their own until you put them in a group."
              confirmLabel={k => `Add ${k} ${k === 1 ? 'test' : 'tests'}`} tests={fromProject} extra={projectChoice} empty={nothingToTick}
              onCancel={() => setPicking(null)} onConfirm={ids => { setPicking(null); saveLines([...lines, ...ids.map(id => [id])], [...names, ...ids.map(() => '')]); }} />
          )}
          {looseTests.length === 0 ? (
            <p className="px-4 py-4 border border-dashed border-line-strong rounded-md text-sm text-muted">{found ? (planIsEmpty(plan) ? `None yet: there are no ${theTests.replace(/^(the|every) /, '')} now. They join this plan by themselves when there are.` : 'None: every test of this plan is in a group.') : 'None.'}</p>
          ) : (
            <ul className="border border-line rounded-md bg-card divide-y divide-line">
              {looseTests.map(t => (
                <TestLine key={t.id} test={t} first leftOut={plan.left_out?.[t.id] || []} onToggle={toggleStep}
                  copies={<Copies of={t.title || 'This test'} what="test" copies={(plan.test_copies || {})[t.id] || []} datasets={datasets} environments={environments} onChange={next => setTestCopies(t.id, next)} />}
                  copyCount={((plan.test_copies || {})[t.id] || []).length}
                  actions={<>
                    {!t.gone && groupIdx.length > 0 && (
                      <Select value="" aria-label={`Move ${t.title} to a group`} className="text-xs w-40 [&>select]:h-7 [&>select]:text-xs"
                        onChange={e => { if (e.target.value) addTo(Number(e.target.value), [t.id]); }}>
                        <option value="">Move to a group…</option>
                        {groupIdx.map(gi => <option key={gi} value={gi}>{groupName(gi)}</option>)}
                      </Select>
                    )}
                    {!found && <IconButton size="sm" label={`Remove ${t.title || 'this test'} from the plan`} onClick={() => saveLines(lines.map(x => x.filter(id => id !== t.id)), names)}><X /></IconButton>}
                  </>} />
              ))}
            </ul>
          )}
        </section>

        <div className="pt-4 border-t border-line">
          <Button size="sm" variant="ghost" onClick={removePlan}><Trash2 className="w-3.5 h-3.5" aria-hidden /> Delete this run plan</Button>
        </div>
      </div>
      {starter.dialog}
    </Page>
  );
}

// How the plan runs, kept with the plan (what the "New batch" form used to ask each time): where, on
// which screen, in which browsers, and whether its failures get an AI summary. Saved at once.
function HowItRuns({ plan, environments, save, onRead }: { plan: SavedBatch; environments: Environment[]; save: (c: SavedBatchInput) => Promise<boolean>; onRead: (p: SavedBatch) => void }) {
  const [devices, setDevices] = useState<DeviceProfile[]>([]);
  const [engines, setEngines] = useState<LocalEngine[]>([]);
  const jira = useJira();
  const [reading, setReading] = useState(false);
  useEffect(() => {
    fetchDevices().then(d => setDevices(d.devices)).catch(() => {});
    fetchGridBrowsers().then(d => { setEngines(d.engines || []); }).catch(() => {});
  }, []);
  const picked = plan.engines?.length ? plan.engines : ['chromium'];
  const other = picked.some(e => e !== 'chromium');
  const phone = !!devices.find(d => d.id === plan.device)?.playwright;
  function toggleEngine(id: string) {
    const next = picked.includes(id) ? picked.filter(x => x !== id) : engines.map(e => e.id as string).filter(e => e === id || picked.includes(e));
    if (!next.length) return; // at least one browser
    save({ engines: next.length === 1 && next[0] === 'chromium' ? null : next });
  }
  async function readAgain() {
    setReading(true);
    try { onRead((await readJiraForPlan(plan.id)).savedBatch); toast.success('Read from Jira again'); }
    catch (err: any) { toast.error(err.message || 'Jira could not be asked'); }
    finally { setReading(false); }
  }
  const sel = plan.selection;
  const only = plan.project_names?.length ? ` for ${plan.project_names.length === 1 ? 'the project' : 'the projects'} ${plan.project_names.join(', ')}` : '';
  const chip = (on: boolean, locked = false) => cx('inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border', locked ? 'opacity-60 cursor-not-allowed bg-raised text-muted border-line' : on ? 'cursor-pointer bg-brand-100 text-brand-700 border-brand-300' : 'cursor-pointer bg-raised text-muted border-line');
  return (
    <section aria-label="How it runs" className="mb-8 p-4 border border-line rounded-md bg-card" data-testid="run-plan-settings">
      <h2 className="text-base font-semibold text-ink">How it runs</h2>
      <p className="text-sm text-muted mt-0.5 mb-3">Kept with the plan and used every time it runs: here, on a schedule and from your pipeline.</p>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Environment" hint="The website address the tests open, such as Staging.">
          <Select value={plan.environment_id || ''} onChange={e => save({ environmentId: e.target.value || null })} className="w-full text-sm" aria-label="Environment">
            <option value="">As recorded (each test where it was recorded)</option>
            {environments.map(env => <option key={env.id} value={env.id}>{env.name}</option>)}
          </Select>
        </Field>
        <Field label={DEVICE_LABEL} hint="As recorded: each test runs at the screen size it was recorded at.">
          <Select value={plan.device || ''} onChange={e => save({ device: e.target.value || null })} className="w-full text-sm" aria-label={DEVICE_LABEL}>
            <option value="">{EACH_AS_RECORDED}</option>
            {devices.map(d => <option key={d.id} value={d.id} disabled={other && !!d.playwright}>{deviceChoice(d)}</option>)}
          </Select>
        </Field>
      </div>
      {environments.length === 0 && <p className="text-xs text-muted mt-2">This workspace has no environment yet, so the tests run as recorded. To run them on another address, <Link to="/environments" className="underline">create an environment</Link>.</p>}
      {engines.length > 0 && (
        <div className="mt-3" data-testid="run-plan-browsers">
          <span className="block text-xs font-medium text-muted mb-1">Browsers (everything runs once in each one you tick)</span>
          <div className="flex flex-wrap gap-1.5">
            {engines.map(e => {
              const locked = e.id !== 'chromium' && phone && !picked.includes(e.id);
              return (
                <label key={e.id} className={chip(picked.includes(e.id), locked)}>
                  <input type="checkbox" disabled={locked} checked={picked.includes(e.id)} onChange={() => toggleEngine(e.id)} /> {engineName(e.id) || e.label}
                </label>
              );
            })}
          </div>
          {phone && !other ? <p className="text-xs text-muted mt-1.5">Phones and tablets run in Chrome only. Choose a desktop screen size to add Firefox or Safari.</p>
            : other && <p className="text-xs text-muted mt-1.5">A group runs once in each browser, in a browser window of its own. Firefox and Safari run on a computer of yours that is online and has them (desktop app: Where tests run, then Browsers on this computer), otherwise in the cloud. Checks on what the page sent and received are made in Chrome only.</p>}
          {other && <p className="text-[11px] text-subtle mt-1" data-testid="engine-small-print">{ENGINE_SMALL_PRINT}</p>}
        </div>
      )}
      <label className="flex items-start gap-2 text-sm text-ink mt-3 cursor-pointer">
        <input type="checkbox" className="mt-0.5" checked={plan.ai_analysis} onChange={e => save({ aiAnalysis: e.target.checked })} data-testid="run-plan-ai" />
        <span>AI summary of the failures<span className="block text-xs text-muted">Failed runs are explained and grouped by cause on the result page. It uses an AI key of your own, which you add in Settings under AI.</span></span>
      </label>
      {sel.kind === 'jira' && (
        <p className="text-xs text-muted mt-3 pt-3 border-t border-line" data-testid="run-plan-jira">
          {sel.stories.length} {sel.stories.length === 1 ? 'story' : 'stories'} of this {sel.of}{sel.readAt && <>, read from Jira <DateTime value={sel.readAt} /></>}. They are read again when you open or run the plan; a schedule or a pipeline uses the last reading.
          {jira?.you?.connected && <> <button type="button" className="underline" disabled={reading} onClick={readAgain}>{reading ? 'Reading…' : 'Read again now'}</button></>}
        </p>
      )}
      <p className="text-xs text-muted mt-3 pt-3 border-t border-line" data-testid="run-plan-elsewhere">
        {sel.kind === 'tag' ? <>A batch of the tag “{sel.tag}”{only} started from your pipeline, the command line or a schedule runs by this plan.</>
          : sel.kind === 'story' ? <>A batch of the story “{sel.story}”{only} started from your pipeline or the command line runs by this plan.</>
          : sel.kind === 'all' ? (plan.project_names?.length === 1 ? <>“Run all” on the page of the project {plan.project_names[0]}, and a batch of all its tests started from your pipeline, run by this plan.</>
            : <>A batch of all tests of {plan.project_names?.length ? 'these projects' : 'every project'} started from your pipeline or the command line runs by this plan.</>)
          : <>Your pipeline, the command line and schedules start this plan by its name.</>} An environment, device or browsers named there are used instead of these.
      </p>
    </section>
  );
}

// One group: its tests in order, how its shared helpers run, and its copies with other data.
function GroupCard({ plan, gi, name, number, datasets, environments, picker, onRename, onRemove, onMove, onTakeOut, onToggleStep, onChooseHelper, onCopies, onAdd }: {
  plan: SavedBatch; gi: number; name: string; number: number; datasets: Dataset[]; environments: Environment[]; picker: ReactNode;
  onRename: (v: string) => void; onRemove: () => void; onMove: (ti: number, by: number) => void; onTakeOut: (id: string) => void; onToggleStep: (testId: string, stepId: string) => void;
  onChooseHelper: (helperId: string, c: Choice) => void; onCopies: (next: PlanCopy[]) => void; onAdd: () => void;
}) {
  const tests = plan.tests[gi];
  const copies = (plan.group_copies || [])[gi] || [];
  const [dataOpen, setDataOpen] = useState(copies.length > 0);
  const chosen = (plan.group_helpers || [])[gi] || {};
  // For the test at `ti`: the helpers chosen "once" that an earlier test of the group already ran.
  const ranBefore = (ti: number) => {
    const m = new Map<string, string>();
    for (const t of tests.slice(0, ti)) for (const h of t.helpers || []) if (chosen[h.id] === 'once' && !m.has(h.id)) m.set(h.id, t.title || 'an earlier test');
    return m;
  };
  return (
    <div className="border border-line rounded-md bg-card shadow-sm" data-testid="saved-batch-edit-line">
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-line bg-raised/60 rounded-t-md">
        <Input defaultValue={name} key={name} aria-label={`Name of group ${number}`} className="h-8 text-sm font-semibold max-w-xs"
          onBlur={e => { const v = e.target.value.trim(); if (!v) { e.target.value = name; return; } if (v !== name) onRename(v); }} />
        <span className="text-xs text-muted">{tests.length === 1 ? '1 test. Add another: a group is for tests that run in order.' : `${tests.length} tests, in this order, in one browser`}</span>
        <IconButton size="sm" tone="danger" className="ml-auto" label={`Remove the group ${name}`} onClick={onRemove}><Trash2 /></IconButton>
      </div>

      <ol className="divide-y divide-line">
        {tests.map((t, ti) => (
          <TestLine key={t.id} test={t} n={ti + 1} first={ti === 0} leftOut={plan.left_out?.[t.id] || []} onToggle={onToggleStep} ranBefore={ranBefore(ti)}
            dataNote={t.data ? (ti < tests.length - 1 ? 'Has a data list, but only the last test of a group runs once per row. This one runs once.' : 'Runs once for each row of its data list.') : null}
            actions={<>
              <IconButton size="sm" label={`Move ${t.title} up`} disabled={ti === 0} onClick={() => onMove(ti, -1)}><ChevronUp /></IconButton>
              <IconButton size="sm" label={`Move ${t.title} down`} disabled={ti === tests.length - 1} onClick={() => onMove(ti, 1)}><ChevronDown /></IconButton>
              <Button size="sm" variant="ghost" aria-label={`Take ${t.title} out of the group`} title="It stays in the plan and runs on its own" onClick={() => onTakeOut(t.id)}>Take out</Button>
            </>} />
        ))}
      </ol>

      <div className="px-4 py-2.5 border-t border-line flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={onAdd}><Plus className="w-3.5 h-3.5" aria-hidden /> Add tests</Button>
        <Button size="sm" variant="ghost" aria-expanded={dataOpen} onClick={() => setDataOpen(!dataOpen)}><Database className="w-3.5 h-3.5" aria-hidden /> Run again with other data{copies.length > 0 && ` (${copies.length})`}</Button>
      </div>
      {picker && <div className="px-4 pb-3">{picker}</div>}

      <SharedHelpers tests={tests} chosen={chosen} onChoose={onChooseHelper} />

      {dataOpen && (
        <div className="px-4 py-3 border-t border-line">
          <h3 className="text-xs font-semibold text-ink">Copies of this group with other data</h3>
          <p className="text-xs text-muted mt-0.5 mb-2">The group still runs once as it is. Each copy runs the whole group again, once for each row of a dataset, with the same tests, order and steps.</p>
          <Copies of={name} what="group" copies={copies} datasets={datasets} environments={environments} onChange={onCopies} />
        </div>
      )}
    </div>
  );
}

// A test of the plan. "Steps" opens its steps to tick: an unticked step is left out in this plan only.
function TestLine({ test, n, first, leftOut, onToggle, actions, copies, copyCount = 0, dataNote, ranBefore }: { test: SavedBatchTest; n?: number; first: boolean; leftOut: string[]; onToggle: (testId: string, stepId: string) => void; actions: ReactNode; copies?: ReactNode; copyCount?: number; dataNote?: string | null; /** Helpers chosen "once" that an earlier test of the group runs: helper id → that test's title. */ ranBefore?: Map<string, string> }) {
  const hasCopies = copyCount > 0;
  const showProject = useApp().projects.length > 1;
  const [open, setOpen] = useState(false);
  const [dataOpen, setDataOpen] = useState(!!hasCopies);
  const [steps, setSteps] = useState<any[] | null>(null);
  useEffect(() => { if (open && !steps) fetchSession(test.id).then(d => setSteps(d.actions || []), () => setSteps([])); }, [open]);
  const out = new Set(leftOut);
  // A test that opens no page before its first step: the first of a group, or on its own, starts empty.
  const opensNothing = first && steps && steps.some(s => s.action_type === 'navigate') && !steps.some(s => s.action_type === 'navigate' && !out.has(s.id));
  const title = test.gone ? 'A removed test' : test.title;
  return (
    <li data-testid="run-plan-test">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
        {n != null && <span className="grid place-items-center w-6 h-6 shrink-0 rounded-full bg-raised border border-line text-xs font-medium text-muted" aria-hidden>{n}</span>}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-sm text-ink">
            <span className="truncate">{title}</span>
            {showProject && test.project && <span className="text-xs text-muted">{test.project}</span>}
            {test.helper && <Badge tone="neutral">Helper</Badge>}
            {leftOut.length > 0 && <Badge tone="warning">{leftOut.length} {leftOut.length === 1 ? 'step' : 'steps'} left out</Badge>}
          </div>
          {test.helper && n == null && <p className="text-xs text-muted mt-0.5">A helper does not run on its own: it runs inside the tests that use it.</p>}
          {test.untagged && <p className="text-xs text-warning-fg mt-0.5">No longer has the tag: it does not run in this plan.</p>}
          {dataNote && <p className="text-xs text-muted mt-0.5">{dataNote}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {!test.gone && <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}><ListChecks className="w-3.5 h-3.5" aria-hidden /> {open ? 'Hide steps' : 'Steps'}</Button>}
          {copies && !test.gone && !test.helper && <Button size="sm" variant="ghost" aria-expanded={dataOpen} onClick={() => setDataOpen(!dataOpen)}><Database className="w-3.5 h-3.5" aria-hidden /> Run again with other data{hasCopies ? ` (${copyCount})` : ''}</Button>}
          {actions}
        </div>
      </div>
      {open && (
        <div className={cx('mr-4 mb-3 p-3 rounded-md border border-line bg-raised/50', n != null ? 'ml-[3.25rem]' : 'ml-4')} data-testid="run-plan-steps">
          {!steps ? <p className="text-xs text-muted">Reading the steps…</p> : steps.length === 0 ? <p className="text-xs text-muted">This test has no steps.</p> : (
            <>
              <p className="text-xs font-semibold text-ink">Steps that run in this plan</p>
              <p className="text-xs text-muted mb-2">Untick a step to skip it when this plan runs, for example a “Go to” the group does not need. The test itself does not change.</p>
              <ul>
                {steps.map((s, i) => {
                  const block = BLOCK.has(s.action_type);
                  const leadingUse = i === 0 && s.action_type === 'run-test';
                  // A helper chosen "once in this group" that an earlier test already ran: skipped here by that choice.
                  let usedHelper: string | null = null;
                  if (s.action_type === 'run-test') { try { usedHelper = JSON.parse(s.value || '{}').sessionId || null; } catch { usedHelper = null; } }
                  const ranIn = usedHelper ? ranBefore?.get(usedHelper) : undefined;
                  const skipped = out.has(s.id) || !!ranIn;
                  const fixed = leadingUse || !!ranIn;
                  return (
                    <li key={s.id}>
                      <label className={cx('flex items-start gap-2 text-xs py-1 px-1 rounded-sm', !block && !fixed && 'cursor-pointer hover:bg-raised')}>
                        {block ? <span className="w-[13px] shrink-0" /> : (
                          <input type="checkbox" checked={!skipped} disabled={fixed} onChange={() => onToggle(test.id, s.id)} aria-label={`Run step ${s.sequence}`} className="mt-0.5 shrink-0" />
                        )}
                        <span>
                          <span className={skipped ? 'text-muted line-through' : 'text-ink'}>{s.sequence}. {stepSentence(s)}</span>
                          {ranIn ? <span className="text-muted"> · skipped here: it already ran in “{ranIn}” (see “Shared helpers” below)</span>
                            : leadingUse && <span className="text-muted"> · a helper at the start always runs</span>}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              {opensNothing && <Callout tone="warning" className="mt-2">No step opens a page in this test now, and nothing runs before it: it starts on an empty page and will likely fail.</Callout>}
            </>
          )}
        </div>
      )}
      {copies && dataOpen && !test.gone && !test.helper && (
        <div className="mx-4 mb-3 p-3 rounded-md border border-line bg-raised/50">
          <p className="text-xs font-semibold text-ink">Copies of this test with other data</p>
          <p className="text-xs text-muted mt-0.5 mb-2">The test still runs once as it is. Each copy runs it again, once for each row of a dataset.</p>
          {copies}
        </div>
      )}
    </li>
  );
}

// Helpers that several tests of the group use: how often each runs in the group. Nothing is chosen for
// you (owner): with no choice a helper runs in every test that uses it, as the tests are written.
function SharedHelpers({ tests, chosen, onChoose }: { tests: SavedBatchTest[]; chosen: Record<string, Choice>; onChoose: (helperId: string, c: Choice) => void }) {
  const used = new Map<string, { title: string; by: string[] }>();
  for (const t of tests) for (const h of t.helpers || []) {
    const e = used.get(h.id) || { title: h.title, by: [] };
    if (!e.by.includes(t.title || 'A test')) e.by.push(t.title || 'A test');
    used.set(h.id, e);
  }
  const shared = [...used].filter(([, h]) => h.by.length > 1);
  if (!shared.length) return null;
  const list = (a: string[]) => a.map(x => `“${x}”`).join(a.length === 2 ? ' and ' : ', ');
  return (
    <div className="px-4 py-3 border-t border-line" data-testid="run-plan-helpers">
      <h3 className="text-xs font-semibold text-ink">Shared helpers</h3>
      <p className="text-xs text-muted mt-0.5">A helper is a set of steps that tests share, such as signing in. More than one test of this group uses the same helper: choose how often it runs. “Once in this group” suits a helper whose effect lasts, such as signing in: the later tests are still signed in.</p>
      {shared.map(([id, h]) => {
        const c = chosen[id];
        const option = (value: Choice, label: string) => (
          <button type="button" role="radio" aria-checked={c === value} onClick={() => onChoose(id, value)}
            className={cx('h-7 px-2.5 text-xs font-medium rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300', 'inline-flex items-center gap-1', c === value ? 'bg-brand-600 text-white border-transparent' : 'bg-card text-ink border-line-strong hover:bg-raised')}>
            {c === value && <Check className="w-3.5 h-3.5" aria-hidden />}{label}
          </button>
        );
        return (
          <div key={id} className="mt-2.5" data-testid="run-plan-helper">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="text-sm font-medium text-ink">{h.title}</span>
              <div role="radiogroup" aria-label={`How often ${h.title} runs in this group`} className="inline-flex gap-1.5">
                {option('once', 'Once in this group')}
                {option('each', 'In every test that uses it')}
              </div>
            </div>
            <p className="text-xs text-muted mt-1">
              {c === 'once' ? <>Runs in “{h.by[0]}” only. {list(h.by.slice(1))} {h.by.length === 2 ? 'skips' : 'skip'} it and {h.by.length === 2 ? 'continues' : 'continue'} in the same browser.</>
                : c === 'each' ? <>Runs every time: in {list(h.by)}.</>
                : <>No choice made: it runs every time, in {list(h.by)}, as each test was recorded.</>}
            </p>
          </div>
        );
      })}
    </div>
  );
}

// A list of tests to tick, in the order they are ticked: for a new group, for a group, or for the plan.
function TestPicker({ title, hint, tests, extra, empty, min = 1, confirmLabel, onConfirm, onCancel }: { title: string; hint: string; tests: Pickable[]; extra?: ReactNode; empty: string; min?: number; confirmLabel: (n: number) => string; onConfirm: (ids: string[]) => void; onCancel: () => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const now = picked.filter(id => tests.some(t => t.id === id));
  const toggle = (id: string) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));
  return (
    <div className="mb-4 p-4 border border-brand-300 rounded-md bg-card shadow-sm" data-testid="run-plan-picker">
      <p className="text-sm font-semibold text-ink">{title}</p>
      <p className="text-xs text-muted mt-0.5 mb-3">{hint}</p>
      {extra}
      {tests.length === 0 ? <p className="text-sm text-muted">{empty}</p> : (
        <ul className="max-h-72 overflow-y-auto border border-line rounded-md divide-y divide-line">
          {tests.map(t => {
            const at = now.indexOf(t.id);
            return (
              <li key={t.id}>
                <label className={cx('flex items-center gap-3 px-3 py-2 text-sm cursor-pointer', at >= 0 ? 'bg-brand-50' : 'hover:bg-raised')}>
                  <input type="checkbox" checked={at >= 0} onChange={() => toggle(t.id)} />
                  <span className="flex-1 min-w-0 truncate text-ink">{t.title}{t.project && <span className="text-xs text-muted"> · {t.project}</span>}</span>
                  {t.helper && <Badge tone="neutral">Helper</Badge>}
                  {at >= 0 && <span className="text-xs font-medium text-brand-700">{at + 1}{now.length > 1 ? ` of ${now.length}` : ''}</span>}
                </label>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex gap-2 mt-3">
        <Button size="sm" disabled={now.length < min} onClick={() => onConfirm(now)}>{now.length >= min ? confirmLabel(now.length) : min > 1 ? `Tick at least ${min} tests` : 'Tick at least one test'}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

// Copies of a group or a test (part 4): the same tests, order and steps, run once for each row of the
// copy's own dataset, in the environments it is for. Only the name and the data are the copy's own.
function Copies({ of, what, copies, datasets, environments, onChange }: { of: string; what: 'group' | 'test'; copies: PlanCopy[]; datasets: Dataset[]; environments: Environment[]; onChange: (next: PlanCopy[]) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const nameOf = (id: string) => datasets.find(d => d.id === id);
  const fresh = (base: string) => { let n = base, k = 2; while (copies.some(c => c.name.toLowerCase() === n.toLowerCase())) n = `${base} ${k++}`; return n; };
  return (
    <div data-testid={`run-plan-copies-${what}`}>
      {copies.length > 0 && (
        <ul className="space-y-2 mb-2">
          {copies.map((c, i) => {
            const d = nameOf(c.datasetId);
            const rows = c.rowIds ? c.rowIds.length : d?.row_count ?? 0;
            return (
              <li key={i} className="p-2.5 rounded-md border border-line bg-card text-xs" data-testid="run-plan-copy">
                <div className="flex items-center gap-2">
                  <Input defaultValue={c.name} key={c.name} aria-label={`Name of the copy ${c.name}`} className="h-7 text-xs max-w-[16rem]"
                    onBlur={e => { const v = e.target.value.trim(); if (v && v !== c.name) onChange(copies.map((x, j) => (j === i ? { ...x, name: v } : x))); }} />
                  <span className="ml-auto flex items-center gap-1 shrink-0">
                    <Button size="sm" variant="secondary" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>{open === i ? 'Done' : 'Choose rows and environments'}</Button>
                    <IconButton size="sm" tone="danger" label={`Remove the copy ${c.name}`} onClick={() => onChange(copies.filter((_, j) => j !== i))}><Trash2 /></IconButton>
                  </span>
                </div>
                {!d ? <p className="mt-1.5 text-warning-fg">Its dataset was removed: this copy does not run. Remove it, or add a new copy.</p>
                  : rows === 0 ? <p className="mt-1.5 text-warning-fg">The dataset “{d.name}” has no rows yet, so this copy does not run. <Link to="/datasets" className="underline">Add rows to it</Link>.</p>
                  : (
                    <p className="mt-1.5 text-muted">
                      Runs {rows} {rows === 1 ? 'time' : 'times'}: once for {c.rowIds ? `${c.rowIds.length} of the ${d.row_count} rows` : rows === 1 ? 'the one row' : `each of the ${rows} rows`} of the dataset <span className="text-ink">{d.name}</span>
                      {c.environmentIds ? `, only in ${c.environmentIds.map(id => environments.find(e => e.id === id)?.name || 'a removed environment').join(', ')}` : ', in every environment'}.
                    </p>
                  )}
                {open === i && <EntryEditor columns entry={{ ...c, rowCount: d?.row_count }} environments={environments} onChange={ne => onChange(copies.map((x, j) => (j === i ? { ...x, rowIds: ne.rowIds, environmentIds: ne.environmentIds } : x)))} />}
              </li>
            );
          })}
        </ul>
      )}
      {datasets.length === 0 ? (
        <p className="text-xs text-muted">You have no dataset yet. <Link to="/datasets" className="underline">Create one</Link>, then come back here.</p>
      ) : (
        <Select value="" aria-label={`Copy ${of} with other data`} className="text-xs w-full sm:w-72 [&>select]:h-8 [&>select]:text-xs"
          onChange={e => { const d = nameOf(e.target.value); if (d) onChange([...copies, { name: fresh(`${of} · ${d.name}`).slice(0, 100), datasetId: d.id, rowIds: null, environmentIds: null }]); }}>
          <option value="">Add a copy with the dataset…</option>
          {datasets.map(d => <option key={d.id} value={d.id}>{d.name} ({d.row_count} {d.row_count === 1 ? 'row' : 'rows'})</option>)}
        </Select>
      )}
    </div>
  );
}
