// A batch plan on its own page.
// Two parts, top to bottom: the groups (tests in order, in one browser) and the tests on their own.
// Tests are put in a group by ticking them in the order they run. Every change is saved at once
// (no draft): what you see is what runs, here, in CI and on schedules.
// A plan may have a tab per environment, on this same page at its own address. The
// groups are the plan's, the same in every tab; the data, helper choices, left-out steps and how it
// runs are the tab's own.
import { Picker, PickMany, FindBox, matches } from '../ui/Picker';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { Check, ChevronDown, ChevronUp, Database, ListChecks, Pencil, Play, Plus, Repeat, CopyPlus, Trash2, X } from 'lucide-react';
import { Page, PageHeader, usePageTitle, Button, IconButton, Field, Input, Select, Callout, Badge, cx } from '../ui';
import { useConfirm } from '../ui/confirm';
import { useApp } from '../context/AppContext';
import { CLI_COMMAND, onlyOnServer, serverOption } from '../lib/commandLine';
import { fetchSavedBatch, updateSavedBatch, deleteSavedBatch, addPlanEnvironment, readJiraForPlan, fetchSession, fetchDatasets, fetchEnvironments, fetchDevices, fetchGridBrowsers, type SavedBatch, type SavedBatchTest, type SavedBatchInput, type PlanCopy, type OwnRow, fetchDatasetRows, type DeviceProfile, type LocalEngine, type GridBrowser , apiFetch } from '../lib/api';
import { EntryEditor } from '../components/TestDataList';
import { CopyButton, Prompt } from '../components/fromCode/parts';
import { shellWord } from '../lib/shellWord';
import { harnessPipeline } from '../lib/pipelineFile';
import { isGroup, planIsEmpty, usePlanStarter, follows, planTests, planPath, tabName } from '../components/RunPlans';
import { engineName, engineNames, browserWords, GRID_NAMES, DEVICE_LABEL, ENGINE_SMALL_PRINT } from '../lib/browserNames';
import { deviceChoice, EACH_AS_RECORDED } from '../lib/screenWords';
import { useJira } from '../lib/jira';
import { DateTime } from '../ui/format';
import { useProjectTests } from '../components/RunTestEditor';
import { stepSentence } from '../lib/stepWords.js';
import type { Environment } from '../types';
import { toastError } from '../lib/planToast';

const BLOCK = new Set(['block-start', 'block-end', 'condition']);
type Choice = 'once' | 'each';
type Dataset = { id: string; name: string; row_count: number };
type Pickable = { id: string; title: string; helper?: boolean; project?: string; /** Where it is already: adding it here leaves it there too. */ note?: string };

export function RunPlan() {
  const { planId = '' } = useParams();
  const [plan, setPlan] = useState<SavedBatch | null>(null);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [loadError, setLoadError] = useState('');
  usePageTitle(plan?.name || 'Batch plan');
  // The tab that is open now: an answer about another tab (a change saved just before the tab was
  // switched) must not bring that tab back.
  const open = useRef(planId);
  open.current = planId;
  const show = (p: SavedBatch) => { if (p.id === open.current) setPlan(p); };
  const load = () => {
    setLoadError('');
    fetchSavedBatch(planId).then(d => {
      show(d.savedBatch);
      // A sprint's or version's stories, read again as the person who opens the plan (quietly: the last reading stays when Jira cannot be asked).
      if (d.savedBatch.selection.kind === 'jira') readJiraForPlan(planId).then(r => show(r.savedBatch), () => {});
    }).catch((err: any) => planId === open.current && setLoadError(err?.status === 404 ? 'This batch plan does not exist. It may have been deleted.' : err?.message || 'The batch plan could not be read'));
    fetchEnvironments().then(d => setEnvironments(d.environments)).catch(() => {});
  };
  useEffect(load, [planId]);

  if (loadError) return (
    <Page width="narrow">
      <PageHeader title="Batch plan" breadcrumb={<Link to="/batches" className="hover:underline">Batches</Link>} />
      <Callout tone="danger">{loadError} <button type="button" className="underline" onClick={load}>Try again</button> · <Link to="/batches" className="underline">Back to Batches</Link></Callout>
    </Page>
  );
  if (!plan) return <Page width="narrow"><p className="text-sm text-muted">Loading…</p></Page>;
  return <PlanEditor key={plan.id} plan={plan} environments={environments} onSaved={show} />;
}

/** A test at its place in a line, with the dataset row it has there. */
/** `at`: where it stood when the page was read; a place made since has none. The other tabs' data follows by it. */
type Place = { id: string; row: OwnRow | null; at?: [number, number] };
type NamedRow = OwnRow & { dataset: string | null; name: string | null };
const place = (id: string): Place => ({ id, row: null });
const groupsOf = (p: SavedBatch) => ({ lines: p.lines, groupNames: p.group_names });

function PlanEditor({ plan, environments, onSaved }: { plan: SavedBatch; environments: Environment[]; onSaved: (p: SavedBatch) => void }) {
  const { projects } = useApp();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [projectId, setProjectId] = useState('');
  // The plan's tests are found by what it is for (a tag, a story, a project, a sprint), or picked by hand.
  const found = follows(plan);
  const theTests = planTests(plan);
  // The projects may arrive after this page does (opened by its address): the first one until another is chosen.
  const chosenProject = projectId || projects[0]?.id || '';
  const projectTests = useProjectTests(found ? null : chosenProject, null);
  const [name, setName] = useState(plan.name);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const starter = usePlanStarter();
  const starting = starter.starting !== null;
  const [renaming, setRenaming] = useState(false);
  // Which list of tests to tick is open: for a new group, for a group (its place), or for the plan itself.
  const [picking, setPicking] = useState<'new' | 'plan' | number | null>(null);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  // How many tests one batch may have on this server (null = no limit, or not known: the server decides).
  const [batchLimit, setBatchLimit] = useState<number | null>(null);
  useEffect(() => { apiFetch<{ entitlements: { caps: { batchSize?: number | null } } }>('/orgs/current/entitlements').then(r => setBatchLimit(r.entitlements.caps.batchSize ?? null)).catch(() => {}); }, []);
  useEffect(() => setName(plan.name), [plan.name]);
  useEffect(() => { fetchDatasets().then(r => setDatasets(r.datasets)).catch(() => {}); }, []);

  // Changes show at once and are saved in order: only the newest answer is shown, and a refusal puts
  // back the plan as the server last had it.
  const seq = useRef(0);
  const good = useRef(plan);
  // One after the other: a second change must not reach the server before the first.
  const shown = useRef(groupsOf(plan));
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  async function save(change: SavedBatchInput) {
    const mine = ++seq.current;
    setSaving(true); setError('');
    // Data and choices are said by place: `seen` is the groups this change was made on, so it is refused
    // when they were changed meanwhile in another tab of the browser or by somebody else.
    const on = shown.current;
    if (change.lines) shown.current = { lines: change.lines, groupNames: change.groupNames || [] };
    try {
      const before = queue.current;
      const sent = before.catch(() => {}).then(() => updateSavedBatch(plan.id, { ...change, seen: on }));
      queue.current = sent;
      const saved = (await sent).savedBatch;
      good.current = saved;
      if (mine === seq.current) { shown.current = groupsOf(saved); onSaved(saved); }
      return true;
    } catch (err: any) {
      if (err.code === 'GROUPS_CHANGED') await fetchSavedBatch(plan.id).then(d => { good.current = d.savedBatch; }, () => {});
      setError(err.message || 'It could not be saved');
      if (mine === seq.current) { shown.current = groupsOf(good.current); onSaved(good.current); setName(good.current.name); }
      return false;
    } finally { if (mine === seq.current) setSaving(false); }
  }
  // A removed test leaves the plan with the next change (the server refuses an id that is no test).
  // A test may stand in groups several times, each place with a dataset row of its own.
  const lines: Place[][] = plan.tests.map((l, i) => l.map((t, j) => ({ gone: t.gone, id: t.id, row: t.row ? { datasetId: t.row.datasetId, rowId: t.row.rowId } : null, at: [i, j] as [number, number] })).filter(p => !p.gone).map(({ gone: _gone, ...p }) => p));
  const names = lines.map((_, i) => plan.group_names[i] ?? '');
  // Each line keeps its name, its helper choices and its copies by place.
  const saveLines = (l: Place[][], n: string[], h: Record<string, Choice>[] = plan.group_helpers || [], c: PlanCopy[][] = plan.group_copies || []) => {
    // Lines that became empty go, with their names, choices and copies.
    const keep = l.map((x, i) => [x, n[i] ?? '', h[i] || {}, c[i] || []] as const).filter(([x]) => x.length);
    return save({ lines: keep.map(([x]) => x.map(p => p.id)), from: keep.map(([x]) => x.map(p => p.at || null)), groupRows: keep.map(([x]) => x.map(p => p.row)), groupNames: keep.map(([, nm]) => nm), groupHelpers: keep.map(([, , hc]) => hc), groupCopies: keep.map(([, , , cc]) => cc) });
  };
  // Data and helper choices alone, in this tab: the groups are not sent, so a page opened before somebody
  // else changed them does not put them back for every tab. (A removed test has to leave its line first.)
  const anyGone = plan.tests.some(l => l.some(t => t.gone));
  const groupIdx = plan.tests.map((_, i) => i).filter(i => isGroup(plan, i));
  const groupName = (gi: number) => names[gi] || `Group ${groupIdx.indexOf(gi) + 1}`;
  const looseTests: SavedBatchTest[] = found ? plan.loose : plan.tests.filter((_, i) => !isGroup(plan, i)).map(l => l[0]).filter(Boolean);
  const used = new Set([...lines.flat().map(p => p.id), ...(found ? plan.loose.map(t => t.id) : [])]);
  // A test on its own that goes into a group leaves its own line (a tag's are in no line at all).
  const without = (ids: string[]) => lines.map((x, i) => (!isGroup(plan, i) ? x.filter(p => !ids.includes(p.id)) : x));

  function setGroupCopies(gi: number, next: PlanCopy[]) {
    const c = lines.map((_, i) => (i === gi ? next : (plan.group_copies || [])[i] || []));
    onSaved({ ...plan, group_copies: c });
    if (anyGone) saveLines(lines, names, plan.group_helpers || [], c); else save({ groupCopies: c });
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
    if (anyGone) saveLines(lines, names, h); else save({ groupHelpers: h });
  }
  function move(gi: number, ti: number, by: number) {
    const l = [...lines[gi]]; const to = ti + by;
    if (to < 0 || to >= l.length) return;
    [l[ti], l[to]] = [l[to], l[ti]];
    saveLines(lines.map((x, i) => i === gi ? l : x), names);
  }
  // Out of its group: a tag's test runs on its own again; a picked test gets a line of its own. One that
  // stands in a group somewhere else too only leaves this place.
  const elsewhere = (l: Place[][], id: string) => l.some(x => x.some(p => p.id === id));
  async function takeOut(gi: number, ti: number) {
    const id = lines[gi][ti].id;
    const others = plan.tabs.filter(t => t.id !== plan.id && t.own_rows?.includes(id)).map(tabName);
    if (others.length && !(await confirm({ title: `Take “${plan.tests[gi].find(t => t.id === id)?.title || 'this test'}” out in every tab?`, message: `The groups are the same in every tab. ${others.join(' and ')} ${others.length === 1 ? 'has' : 'have'} a row of data for this test in a group: that choice is deleted with it.`, confirmLabel: 'Take out', danger: true }))) return;
    const l = lines.map((x, i) => i === gi ? x.filter((_, j) => j !== ti) : x);
    if (!found && !elsewhere(l, id)) return saveLines([...l, [place(id)]], [...names, '']);
    return saveLines(l, names);
  }
  // The same test once more, right after this place: it goes on where this one ends.
  function repeat(gi: number, ti: number) {
    return saveLines(lines.map((x, i) => i === gi ? [...x.slice(0, ti + 1), place(x[ti].id), ...x.slice(ti + 1)] : x), names);
  }
  function setOwnRow(gi: number, ti: number, named: NamedRow | null) {
    const row = named && { datasetId: named.datasetId, rowId: named.rowId };
    // Shown at once: a second choice made before the answer must not be built on the plan without this one.
    onSaved({ ...plan, tests: plan.tests.map((l, i) => (i === gi ? l.map((t, j) => (j === ti ? { ...t, row: named || undefined } : t)) : l)) });
    const next = lines.map((x, i) => i === gi ? x.map((p, j) => (j === ti ? { ...p, row } : p)) : x);
    return anyGone ? saveLines(next, names) : save({ groupRows: next.map(x => x.map(p => p.row)) });
  }
  // A second group with the same tests, order, helper choices and data, changed on its own from here on.
  function copyGroup(gi: number) {
    const old = groupName(gi);
    let n = 2; while (names.some(x => x.toLowerCase() === `${old} ${n}`.toLowerCase())) n++;
    const name = `${old.slice(0, 76)} ${n}`;
    const after = <T,>(list: T[], one: T) => [...list.slice(0, gi + 1), one, ...list.slice(gi + 1)];
    const h = lines.map((_, i) => (plan.group_helpers || [])[i] || {}), c = lines.map((_, i) => (plan.group_copies || [])[i] || []);
    const data = c[gi].map(x => (x.name.startsWith(`${old} · `) ? { ...x, name: `${name} · ${x.name.slice(old.length + 3)}`.slice(0, 100) } : x));
    saveLines(after(lines, lines[gi]), after(names, name), after(h, h[gi]), after(c, data)).then(ok => { if (ok) toast.success(`Added “${name}”, a copy of “${old}”`); });
  }
  function addTo(gi: number, ids: string[]) {
    const l = without(ids);
    l[gi] = [...l[gi], ...ids.map(place)];
    saveLines(l, names);
  }
  function newGroup(ids: string[]) {
    let n = groupIdx.length + 1;
    while (names.some(x => x.toLowerCase() === `group ${n}`)) n++;
    saveLines([...without(ids), ids.map(place)], [...names, `Group ${n}`]);
  }
  async function removeGroup(gi: number) {
    const l = lines.map((x, i) => i === gi ? [] : x);
    // Those in no other group run on their own again.
    const freed = [...new Set(lines[gi].map(p => p.id))].filter(id => !elsewhere(l, id)), count = freed.length;
    const stay = !count ? 'Its tests are also in other groups, so they stay in the plan.' : found ? `${count === 1 ? 'One test runs' : `${count} tests run`} on ${count === 1 ? 'its' : 'their'} own again.` : `${count === 1 ? 'One test stays' : `${count} tests stay`} in the plan and ${count === 1 ? 'runs on its' : 'run on their'} own.`;
    if (!(await confirm({ title: `Remove the group “${groupName(gi)}”?`, message: `${tabbed ? 'It is removed from every tab of this plan. ' : ''}${stay} ${tabbed ? 'The data and helper choices of every tab for this group are' : 'What you set for this group (its data, and how often a shared helper runs) is'} deleted too. The datasets themselves stay.`, confirmLabel: 'Remove the group', danger: true }))) return;
    if (found) return saveLines(l, names);
    return saveLines([...l, ...freed.map(id => [place(id)])], [...names, ...freed.map(() => '')]);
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
  const mainTab = plan.tabs.find(t => t.main)!;
  const tabbed = plan.tabs.length > 1;
  const here = plan.environment_name || (plan.parent_id ? null : 'as recorded');
  // A tab or plan whose environment was deleted cannot run until another one is chosen for it.
  const noEnvironment = !plan.environment_id && (!!plan.parent_id || !!plan.environment_gone);
  async function removePlan() {
    const copies = plan.tabs.filter(t => !t.main).map(tabName);
    if (!(await confirm({ title: `Delete the batch plan “${plan.name}”?`, message: `${copies.length ? `The whole plan goes, with its ${copies.length === 1 ? 'tab' : 'tabs'} for ${copies.join(', ')}. ` : ''}Its tests stay. Results of earlier runs stay under Past batches.`, confirmLabel: 'Delete', danger: true }))) return;
    try { await deleteSavedBatch(mainTab.id); toast.success('The batch plan is deleted'); navigate('/batches'); }
    catch (err: any) { toast.error(err.message || 'It could not be deleted'); }
  }

  // What can be ticked: the tests on their own, and for a plan of picked tests also the project's other tests.
  const looseNow: Pickable[] = looseTests.filter(t => !t.gone).map(t => ({ id: t.id, title: t.title || 'A test', helper: !!t.helper, project: projects.length > 1 ? t.project : undefined }));
  const fromProject: Pickable[] = found ? [] : (projectTests || []).filter(t => !used.has(t.id)).map(t => ({ id: t.id, title: t.title, helper: !!t.helper }));
  // A test may stand in several groups: those in another group can be ticked too (more of it in the same group is "Repeat").
  const inGroups = (except: number | null): Pickable[] => {
    const here = new Set(except == null ? [] : lines[except].map(p => p.id)), out = new Map<string, Pickable>();
    for (const gi of groupIdx) for (const t of plan.tests[gi]) if (!t.gone && !t.untagged && !here.has(t.id) && !out.has(t.id)) out.set(t.id, { id: t.id, title: t.title || 'A test', helper: !!t.helper, project: projects.length > 1 ? t.project : undefined, note: `also in “${groupName(gi)}”` });
    return [...out.values()];
  };
  const projectChoice = !found && projects.length > 1 ? (
    <Field label="Show tests of the project" className="mb-2">
      <Picker value={chosenProject} onChange={setProjectId} label="Show tests of the project" className="sm:!max-w-sm" items={projects.map(p => ({ value: p.id, label: p.name }))} searchPlaceholder="Find a project" recentKey="project" />
    </Field>
  ) : null;
  const nothingToTick = found ? `All of ${theTests} are in this plan already.` : 'This project has no other test. Record one first.';

  // How many tests one start runs, its data included, when that can be said from here (the rows of a
  // dataset kept on a test itself are not known on this page).
  const rowsIn = (cs: PlanCopy[]) => cs.filter(c => plan.parent_id || !c.environmentIds || (!!plan.environment_id && c.environmentIds.includes(plan.environment_id)))
    .reduce((sum, c) => sum + (c.rowIds ? c.rowIds.length : datasets.find(d => d.id === c.datasetId)?.row_count || 0), 0);
  const timesOf = (cs: PlanCopy[]) => { const r = rowsIn(cs); return r ? r + (cs.some(c => c.alsoPlain) ? 1 : 0) : 1; };
  const units = [
    ...groupIdx.map(gi => { const cs = (plan.group_copies || [])[gi] || [], l = plan.tests[gi].filter(t => !t.gone && !t.untagged), r = rowsIn(cs); return { tests: l.length, times: timesOf(cs), rows: r, known: !l[l.length - 1]?.data || !!l[l.length - 1]?.row || (r > 0 && !cs.some(c => c.alsoPlain)) }; }),
    ...looseTests.filter(t => !t.helper && !t.gone).map(t => { const cs = (plan.test_copies || {})[t.id] || [], r = rowsIn(cs); return { tests: 1, times: timesOf(cs), rows: r, known: !t.data || (r > 0 && !cs.some(c => c.alsoPlain)) }; }),
  ];
  const inAll = units.reduce((sum, u) => sum + u.tests * u.times, 0) * Math.max(1, plan.engines?.length || 1);
  const withRows = units.some(u => u.rows > 0);
  const groups = groupIdx.length;
  const alone = looseTests.filter(t => !t.helper && !t.gone).length;
  const starts = groups + alone;

  return (
    <Page width="narrow">
      <PageHeader
        breadcrumb={<Link to="/batches" className="hover:underline">Batches</Link>}
        title={renaming ? (
          <Input autoFocus value={name} onChange={e => setName(e.target.value)} aria-label="Name of the batch plan" className="h-10 text-xl font-semibold max-w-md"
            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setName(plan.name); setRenaming(false); } }}
            onBlur={() => { setRenaming(false); if (name.trim() && name !== plan.name) save({ name: name.trim() }); else setName(plan.name); }} />
        ) : (
          <span className="whitespace-normal break-words">{plan.name} <IconButton size="sm" label="Rename the batch plan" className="align-middle" onClick={() => setRenaming(true)}><Pencil /></IconButton></span>
        )}
        meta={<span data-testid="run-plan-for">Batch plan for {theTests}{found ? '. Tests that match later join by themselves.' : ''}</span>}
        actions={<>
          <span className="text-xs text-muted" aria-live="polite" data-testid="run-plan-saved">{saving ? 'Saving…' : 'Every change is saved'}</span>
          <Button onClick={run} disabled={starting || planIsEmpty(plan) || noEnvironment}><Play aria-hidden /> {starting ? 'Starting…' : !tabbed || noEnvironment ? 'Run this plan' : here === 'as recorded' ? 'Run as recorded' : `Run in ${here}`}</Button>
        </>}
      />
      <div data-testid="run-plan-view">
        <EnvironmentTabs plan={plan} environments={environments} />
        {error && <Callout tone="danger" className="mb-4">{error}</Callout>}
        {!plan.parent_id && !plan.environment_id && plan.environment_gone && (
          <Callout tone="warning" className="mb-4">The environment “{plan.environment_gone}” this plan ran in was deleted, so the plan does not start. Choose another one under “How it runs”, or “As recorded”.</Callout>
        )}

        <p className="mb-5 px-4 py-3 rounded-md bg-raised text-sm text-ink" data-testid="run-plan-how">
          {starts === 0 ? 'This plan has no test yet.' : <>
            When this plan runs, <strong className="font-semibold">{groups > 0 && `${groups} ${groups === 1 ? 'group' : 'groups'}`}{groups > 0 && alone > 0 && ' and '}{alone > 0 && `${alone} ${alone === 1 ? 'test' : 'tests'} on ${alone === 1 ? 'its' : 'their'} own`}</strong> {starts === 1 ? 'starts, in its own browser.' : 'start at the same time, each in its own browser.'}
            {groups > 0 && ' A group runs its tests one after another in the same browser.'}
            {withRows && ' A group or test with a dataset runs once for each row.'}
            {(plan.engines?.length || 0) > 1 ? ` All of it runs once in each of ${engineNames(plan.engines!)}.` : plan.engines?.length === 1 && plan.engines[0] !== 'chromium' && ` All of it runs in ${engineName(plan.engines[0])}.`}
            {inAll > 1 && <> That is {units.every(u => u.known) ? '' : 'at least '}<strong className="font-semibold">{inAll} {inAll === 1 ? 'test run' : 'test runs'}</strong> in all.</>}
          </>}
        </p>
        {batchLimit != null && inAll > batchLimit && (
          <Callout tone="warning" className="mb-5">This cannot start as it is: this server runs up to {batchLimit} tests in one batch, and this would be {inAll}. Choose fewer rows or tests.</Callout>
        )}

        {found && projects.length > 1 && (
          <section aria-label="Projects" className="mb-5 px-4 py-3 border border-line rounded-md bg-card" data-testid="run-plan-projects">
            <span className="block text-xs font-medium text-muted mb-1.5">Only tests of these projects (none ticked = every project){tabbed && '. The same in every tab.'}</span>
            <PickMany label="Projects of the plan" items={projects.map(pr => ({ value: pr.id, label: pr.name }))} chosen={plan.project_ids || []}
              onToggle={id => { const ids = plan.project_ids || []; save({ projectIds: ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id] }); }} />
          </section>
        )}

        <HowItRuns plan={plan} environments={environments} save={save} onRead={onSaved} />

        {/* ---------- Groups ---------- */}
        <section aria-label="Groups" className="mb-8">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-ink">Groups</h2>
            {picking !== 'new' && <Button size="sm" onClick={() => setPicking('new')} data-testid="run-plan-new-group"><Plus className="w-3.5 h-3.5" aria-hidden /> New group</Button>}
          </div>
          <p className="text-sm text-muted mt-0.5 mb-3">Put tests in a group when they must run in order. Each test continues where the one before it stopped, for example still signed in, with the cart filled.{tabbed && <span className="text-ink" data-testid="run-plan-groups-shared"> The groups are the same in every tab: a change here changes them all.</span>}</p>

          {picking === 'new' && (
            <TestPicker title="New group" hint="Tick the tests in the order they should run. You can change the order later."
              min={2} confirmLabel={n => `Make a group of ${n} tests`} tests={[...looseNow.filter(t => !t.helper), ...fromProject.filter(t => !t.helper), ...inGroups(null).filter(t => !t.helper)]}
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
              <GroupCard key={`${lines[gi][0]?.id || gi}:${groupIdx.slice(0, n).filter(x => lines[x][0]?.id === lines[gi][0]?.id).length}`} plan={plan} gi={gi} name={groupName(gi)} number={n + 1} datasets={datasets} environments={environments}
                onRename={v => {
                  const old = groupName(gi);
                  const c = lines.map((_, i) => ((plan.group_copies || [])[i] || []).map(x => (i === gi && x.name.startsWith(`${old} · `) ? { ...x, name: `${v} · ${x.name.slice(old.length + 3)}`.slice(0, 100) } : x)));
                  saveLines(lines, names.map((x, i) => i === gi ? v : x), plan.group_helpers || [], c);
                }}
                onRemove={() => removeGroup(gi)} onMove={(ti, by) => move(gi, ti, by)} onTakeOut={ti => takeOut(gi, ti)} onRepeat={ti => repeat(gi, ti)} onOwnRow={(ti, row) => setOwnRow(gi, ti, row)} onCopyGroup={() => copyGroup(gi)} onToggleStep={toggleStep}
                onChooseHelper={(hid, c) => chooseHelper(gi, hid, c)} onCopies={next => setGroupCopies(gi, next)}
                picker={picking === gi ? (
                  <TestPicker title={`Add tests to “${groupName(gi)}”`} hint="They are added at the end of the group, in the order you tick them. Move them with the arrows afterwards."
                    confirmLabel={k => `Add ${k} ${k === 1 ? 'test' : 'tests'}`} tests={[...looseNow, ...fromProject, ...inGroups(gi)]} extra={projectChoice} empty={nothingToTick}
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
              onCancel={() => setPicking(null)} onConfirm={ids => { setPicking(null); saveLines([...lines, ...ids.map(id => [place(id)])], [...names, ...ids.map(() => '')]); }} />
          )}
          {looseTests.length === 0 ? (
            <p className="px-4 py-4 border border-dashed border-line-strong rounded-md text-sm text-muted">{found ? (planIsEmpty(plan) ? `None yet: there are no ${theTests.replace(/^(the|every) /, '')} now. They join this plan by themselves when there are.` : 'None: every test of this plan is in a group.') : 'None.'}</p>
          ) : (
            <ul className="border border-line rounded-md bg-card divide-y divide-line">
              {looseTests.map(t => (
                <TestLine key={t.id} only={onlyHere(plan)} test={t} first leftOut={plan.left_out?.[t.id] || []} onToggle={toggleStep}
                  copies={<Copies plan={plan} of={t.title || 'This test'} what="test" copies={(plan.test_copies || {})[t.id] || []} datasets={datasets} environments={environments} onChange={next => setTestCopies(t.id, next)} />}
                  copyCount={((plan.test_copies || {})[t.id] || []).length}
                  actions={<>
                    {!t.gone && groupIdx.length > 0 && (
                      <Select value="" aria-label={`Move ${t.title} to a group`} className="text-xs w-40 [&>select]:h-7 [&>select]:text-xs"
                        onChange={e => { if (e.target.value) addTo(Number(e.target.value), [t.id]); }}>
                        <option value="">Move to a group…</option>
                        {groupIdx.map(gi => <option key={gi} value={gi}>{groupName(gi)}</option>)}
                      </Select>
                    )}
                    {!found && <IconButton size="sm" label={`Remove ${t.title || 'this test'} from the plan`} onClick={() => saveLines(lines.map(x => x.filter(p => p.id !== t.id)), names)}><X /></IconButton>}
                  </>} />
              ))}
            </ul>
          )}
        </section>

        <div className="pt-4 border-t border-line">
          <Button size="sm" variant="ghost" onClick={removePlan}><Trash2 className="w-3.5 h-3.5" aria-hidden /> Delete this batch plan</Button>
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
  // The browsers of the workspace's own BrowserStack account, the same list as in the "Run test" window.
  const [grid, setGrid] = useState<GridBrowser[]>([]);
  const [connected, setConnected] = useState(false);
  const jira = useJira();
  const [reading, setReading] = useState(false);
  useEffect(() => {
    fetchDevices().then(d => setDevices(d.devices)).catch(() => {});
    fetchGridBrowsers().then(d => { setEngines(d.engines || []); setGrid(d.browsers || []); setConnected(!!d.configured); }).catch(() => {});
  }, []);
  const picked = plan.engines?.length ? plan.engines : ['chromium'];
  const extra = picked.some(e => e === 'firefox' || e === 'webkit');
  const remote = picked.filter(e => GRID_NAMES[e]);
  // A phone's or tablet's screen needs Chrome's engine, which Edge has too.
  const chromes = (id: string) => id === 'chromium' || grid.find(b => b.id === id)?.engine === 'chromium';
  const other = picked.some(e => !chromes(e));
  const phone = !!devices.find(d => d.id === plan.device)?.playwright;
  function toggleEngine(id: string) {
    const next = picked.includes(id) ? picked.filter(x => x !== id) : [...engines, ...grid].map(e => e.id as string).filter(e => e === id || picked.includes(e));
    if (!next.length) { toast('At least one browser stays ticked. Tick another one first.'); return; }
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
      <h2 className="text-base font-semibold text-ink">How it runs{onlyHere(plan)}</h2>
      <p className="text-sm text-muted mt-0.5 mb-3">{plan.tabs.length > 1 ? 'Used every time this tab runs' : 'Kept with the plan and used every time it runs'}: here, on a schedule and from your pipeline.</p>
      <div className="grid sm:grid-cols-2 gap-3">
        {plan.parent_id && plan.environment_id ? (
          <div data-testid="run-plan-tab-environment">
            <span className="block text-xs font-medium text-muted mb-1">Environment</span>
            <p className="h-9 flex items-center text-sm text-ink">{plan.environment_name}</p>
            <span className="block text-xs text-subtle mt-1">This tab is for {plan.environment_name}. For another environment, add a tab at the top.</span>
          </div>
        ) : <Field label="Environment" hint="The website address the tests open, such as Staging.">
          <Select value={plan.environment_id || (!plan.parent_id && plan.environment_gone ? 'gone' : '')} onChange={e => save({ environmentId: e.target.value || null })} className="w-full text-sm" aria-label="Environment">
            {!plan.parent_id && !plan.environment_id && plan.environment_gone && <option value="gone" disabled>{plan.environment_gone} (deleted)</option>}
            {!plan.parent_id ? <option value="">As recorded (each test where it was recorded)</option> : !plan.environment_id && <option value="" disabled>Choose an environment…</option>}
            {environments.map(env => {
              const taken = plan.tabs.some(t => t.id !== plan.id && t.environment_id === env.id);
              return <option key={env.id} value={env.id} disabled={taken}>{env.name}{taken ? ' (has its own tab)' : ''}</option>;
            })}
          </Select>
        </Field>}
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
          {phone && !other ? <p className="text-xs text-muted mt-1.5">Phones and tablets run in Chrome{connected || remote.length > 0 ? ' and Edge' : ''} only. Choose a desktop screen size to add Firefox or Safari.</p>
            : extra && <p className="text-xs text-muted mt-1.5">Firefox and Safari run on a computer of yours that is online and has them (desktop app: Where tests run, then Browsers on this computer), otherwise in the cloud.</p>}
          {extra && <p className="text-[11px] text-subtle mt-1" data-testid="engine-small-print">{ENGINE_SMALL_PRINT}</p>}
          {grid.length > 0 && (
            <div className="mt-3" data-testid="run-plan-grid">
              <span className="block text-xs font-medium text-muted mb-1">More browsers, on real computers (BrowserStack)</span>
              {(connected || remote.length > 0) && (
                <div className="flex flex-wrap gap-1.5 mb-1.5">
                  {grid.filter(b => connected || picked.includes(b.id)).map(b => {
                    const locked = !picked.includes(b.id) && phone && !chromes(b.id);
                    return (
                      <label key={b.id} className={chip(picked.includes(b.id), locked)}>
                        <input type="checkbox" disabled={locked} checked={picked.includes(b.id)} onChange={() => toggleEngine(b.id)} /> <span>{browserWords(b.label)} <span className="text-muted">· {b.os} {b.osVersion}</span></span>
                      </label>
                    );
                  })}
                </div>
              )}
              {!connected
                ? remote.length > 0
                  ? <p className="text-xs text-danger-fg" data-testid="run-plan-grid-missing">This plan cannot start: no BrowserStack account is connected. Connect it in <Link to="/settings#browserstack" className="underline">Settings</Link>, or untick {remote.length === 1 ? 'this browser' : 'these browsers'}.</p>
                  : <p className="text-xs text-muted">To add real Edge on Windows and other browsers, connect your BrowserStack account in <Link to="/settings#browserstack" className="underline">Settings</Link>.</p>
                : remote.length > 0
                  ? <p className="text-xs text-muted">These run on your BrowserStack account and BrowserStack bills them. Only as many run at once as your BrowserStack plan allows; the others wait their turn. They cannot open a site on your own network.</p>
                  : <p className="text-xs text-muted">Tick one to run this plan on your own BrowserStack account too.</p>}
            </div>
          )}
          {picked.length > 1 && <p className="text-xs text-muted mt-2">A group runs once in each browser, from its first test to its last.</p>}
          {picked.some(e => !chromes(e)) && <p className="text-xs text-muted mt-1">Checks on what the page sent and received are made in Chrome and Edge only; in Firefox and Safari they are reported as not checked.</p>}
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
      <div className="mt-3 pt-3 border-t border-line" data-testid="run-plan-pipeline">
        <p className="text-xs font-medium text-ink mb-1">From your pipeline, on the pipeline’s own machine</p>
        <Prompt>{`${CLI_COMMAND} run-batch --here ${serverOption(window.location.origin)} --plan ${shellWord(plan.name)}${plan.parent_id && plan.environment_name ? ` --env ${shellWord(plan.environment_name)}` : ''} --junit results.xml`}</Prompt>
        <p className="text-xs text-muted mt-1">That machine needs Node.js 20, the command-line runner and its test browser (<Link to="/workers" className="underline">Where tests run</Link> says how to install them, under “Advanced”), and a pipeline key in its secrets, as QA_CI_KEY. You create the key in <Link to="/settings" className="underline">Settings</Link> under API keys.{remote.length > 0 && ' The BrowserStack browsers are opened from the server’s runner, not from that machine.'}{onlyOnServer(window.location.origin) && ' The address in the command is this computer’s own: for another machine, put the address under which it reaches this server.'}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2" data-testid="run-plan-harness">
          <CopyButton size="sm" label="Copy pipeline for Harness" done="Copied: paste it in Harness" text={async () => harnessPipeline({ plan: plan.name, environment: plan.environment_name || null, environments: environments.map(e => e.name), server: window.location.origin })} />
          <span className="text-xs text-muted">In Harness: open the pipeline, choose YAML and paste it over everything. Its first lines say what it needs. Starting it asks for the plan, the environment and how many browsers run at once.</span>
        </div>
      </div>
      <p className="text-xs text-muted mt-3" data-testid="run-plan-elsewhere">
        {sel.kind === 'tag' ? <>A batch of the tag “{sel.tag}”{only} started from your pipeline, the command line or a schedule runs by this plan.</>
          : sel.kind === 'story' ? <>A batch of the story “{sel.story}”{only} started from your pipeline or the command line runs by this plan.</>
          : sel.kind === 'all' ? (plan.project_names?.length === 1 ? <>“Run all” on the page of the project {plan.project_names[0]}, and a batch of all its tests started from your pipeline, run by this plan.</>
            : <>A batch of all tests of {plan.project_names?.length ? 'these projects' : 'every project'} started from your pipeline or the command line runs by this plan.</>)
          : <>Your pipeline, the command line and schedules start this plan by its name.</>} {plan.tabs.length > 1 ? 'When an environment is named there, its tab runs; for a schedule, choose the tab on Where tests run. An environment without a tab uses the tests and data of the first tab, on its own website address. A device or browsers named there are used instead of these.' : 'An environment, device or browsers named there are used instead of these.'}
      </p>
    </section>
  );
}

// One group: its tests in order, how its shared helpers run, and its data.
function GroupCard({ plan, gi, name, number, datasets, environments, picker, onRename, onRemove, onMove, onTakeOut, onRepeat, onOwnRow, onCopyGroup, onToggleStep, onChooseHelper, onCopies, onAdd }: {
  plan: SavedBatch; gi: number; name: string; number: number; datasets: Dataset[]; environments: Environment[]; picker: ReactNode;
  onRename: (v: string) => void; onRemove: () => void; onMove: (ti: number, by: number) => void; onTakeOut: (ti: number) => void; onRepeat: (ti: number) => Promise<boolean>; onOwnRow: (ti: number, row: NamedRow | null) => void; onCopyGroup: () => void; onToggleStep: (testId: string, stepId: string) => void;
  onChooseHelper: (helperId: string, c: Choice) => void; onCopies: (next: PlanCopy[]) => void; onAdd: () => void;
}) {
  const tests = plan.tests[gi];
  const copies = (plan.group_copies || [])[gi] || [];
  const [dataOpen, setDataOpen] = useState(copies.length > 0);
  const chosen = (plan.group_helpers || [])[gi] || {};
  // The place whose data opens by itself: the one just added by "Repeat".
  const [openAt, setOpenAt] = useState<number | null>(null);
  const times = (ti: number) => tests.slice(0, ti + 1).filter(t => t.id === tests[ti].id).length;
  // For the test at `ti`: the helpers chosen "once" that an earlier test of the group already ran.
  const ranBefore = (ti: number) => {
    const m = new Map<string, string>();
    for (const t of tests.slice(0, ti)) for (const h of t.helpers || []) if (chosen[h.id] === 'once' && !m.has(h.id)) m.set(h.id, t.title || 'an earlier test');
    return m;
  };
  return (
    <div className="border border-line rounded-md bg-card shadow-sm" data-testid="saved-batch-edit-line">
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-line bg-raised/60 rounded-t-md">
        <Input defaultValue={name} key={name} aria-label={`Name of group ${number}`} className="h-8 text-sm font-semibold max-w-xs" onKeyDown={saveOnEnter}
          onBlur={e => { const v = e.target.value.trim(); if (!v) { e.target.value = name; return; } if (v !== name) onRename(v); }} />
        <span className="text-xs text-muted">{tests.length === 1 ? '1 test. Add another: a group is for tests that run in order.' : `${tests.length} tests, in this order, in one browser`}{plan.tabs.length > 1 && ' · the same in every tab'}</span>
        <IconButton size="sm" tone="danger" className="ml-auto" label={`Remove the group ${name}`} onClick={onRemove}><Trash2 /></IconButton>
      </div>

      <ol className="divide-y divide-line">
        {tests.map((t, ti) => (
          <TestLine key={`${t.id}:${times(ti)}`} only={onlyHere(plan)} places={plan.tests.flat().filter(x => x.id === t.id).length} test={t} n={ti + 1} first={ti === 0} leftOut={plan.left_out?.[t.id] || []} onToggle={onToggleStep} ranBefore={ranBefore(ti)}
            dataNote={t.data && !t.row ? copies.length > 0 && !copies.some(c => c.alsoPlain) ? 'Has a dataset of its own. Here it uses the row of the group’s dataset.' : (ti < tests.length - 1 ? 'Has a data list, but only the last test of a group runs once per row. This one runs once.' : 'Runs once for each row of its data list.') : null}
            own={{ row: t.row || null, again: times(ti) > 1, groupData: copies.length > 0, datasets, openNow: openAt === ti, onChange: row => onOwnRow(ti, row) }}
            actions={<>
              <Button size="sm" variant="ghost" aria-label={`Run ${t.title} once more after this`} title="Adds the same test again right after this one, for example with another row of data" onClick={() => { setOpenAt(null); onRepeat(ti).then(ok => { if (ok) setOpenAt(ti + 1); }); }}><Repeat className="w-3.5 h-3.5" aria-hidden /> Repeat</Button>
              <IconButton size="sm" label={`Move ${t.title} up`} disabled={ti === 0} onClick={() => { setOpenAt(null); onMove(ti, -1); }}><ChevronUp /></IconButton>
              <IconButton size="sm" label={`Move ${t.title} down`} disabled={ti === tests.length - 1} onClick={() => { setOpenAt(null); onMove(ti, 1); }}><ChevronDown /></IconButton>
              <Button size="sm" variant="ghost" aria-label={`Take ${t.title} out of the group`} title={tests.filter(x => x.id === t.id).length > 1 ? 'The test stays in its other places' : 'It stays in the plan and runs on its own'} onClick={() => { setOpenAt(null); onTakeOut(ti); }}>Take out</Button>
            </>} />
        ))}
      </ol>

      <div className="px-4 py-2.5 border-t border-line flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={onAdd}><Plus className="w-3.5 h-3.5" aria-hidden /> Add tests</Button>
        <Button size="sm" variant="ghost" aria-expanded={dataOpen} onClick={() => setDataOpen(!dataOpen)}><Database className="w-3.5 h-3.5" aria-hidden /> Run the group with data{copies.length > 0 && ` (${copies.length})`}</Button>
        <Button size="sm" variant="ghost" onClick={onCopyGroup} title="Adds a second group with the same tests, to give it other data"><CopyPlus className="w-3.5 h-3.5" aria-hidden /> Copy this group</Button>
      </div>
      {picker && <div className="px-4 pb-3">{picker}</div>}

      <SharedHelpers tests={tests} chosen={chosen} onChoose={onChooseHelper} only={onlyHere(plan)} />

      {dataOpen && (
        <div className="px-4 py-3 border-t border-line">
          <h3 className="text-xs font-semibold text-ink">Data for this group{onlyHere(plan)}</h3>
          <p className="text-xs text-muted mt-0.5 mb-2">With a dataset, the whole group runs once for each row, every time in a fresh browser. Without one it runs once, as it is.</p>
          {copies.length > 0 && tests.some(t => t.row && !t.row.gone) && (
            <Callout tone="info" className="mb-2">{[...new Set(tests.filter(t => t.row && !t.row.gone).map(t => `“${t.title}” always uses ${t.row!.dataset}: ${t.row!.name}`))].join('; ')}. The rows below are for the other tests. To use them there too, open “Data” on that test and choose “The group’s data”.</Callout>
          )}
          <Copies plan={plan} of={name} what="group" copies={copies} datasets={datasets} environments={environments} onChange={onCopies} />
        </div>
      )}
    </div>
  );
}

// A test of the plan. "Steps" opens its steps to tick: an unticked step is left out in this plan only.
// " · for prod only" after the name of a setting that is the open tab's own, when the plan has several tabs.
const onlyHere = (plan: SavedBatch): ReactNode => plan.tabs.length > 1 ? <span className="font-normal text-muted"> · for {tabName(plan.tabs.find(t => t.id === plan.id)!)} only</span> : null;
const saveOnEnter = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') e.currentTarget.blur(); };

function TestLine({ only, test, n, first, leftOut, onToggle, actions, copies, copyCount = 0, dataNote, ranBefore, own, places = 1 }: { /** "for prod only", when the plan has several tabs. */ only: ReactNode; test: SavedBatchTest; n?: number; first: boolean; leftOut: string[]; onToggle: (testId: string, stepId: string) => void; actions: ReactNode; /** How often the test is in the plan. */ places?: number; /** In a group: the dataset row of its own this test has at this place. */ own?: { row: SavedBatchTest['row'] | null; again: boolean; groupData: boolean; datasets: Dataset[]; openNow: boolean; onChange: (row: NamedRow | null) => void }; copies?: ReactNode; copyCount?: number; dataNote?: string | null; /** Helpers chosen "once" that an earlier test of the group runs: helper id → that test's title. */ ranBefore?: Map<string, string> }) {
  const hasCopies = copyCount > 0;
  const showProject = useApp().projects.length > 1;
  const [open, setOpen] = useState(false);
  const [dataOpen, setDataOpen] = useState(!!hasCopies);
  const [ownOpen, setOwnOpen] = useState(false);
  useEffect(() => { if (own?.openNow) setOwnOpen(true); }, [own?.openNow]);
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
            {own?.row && <Badge tone={own.row.gone ? 'danger' : 'info'}>{own.row.gone ? 'Its row was deleted' : `${own.row.dataset}: ${own.row.name}`}</Badge>}
            {leftOut.length > 0 && <Badge tone="warning">{leftOut.length} {leftOut.length === 1 ? 'step' : 'steps'} left out</Badge>}
          </div>
          {test.helper && n == null && <p className="text-xs text-muted mt-0.5">A helper does not run on its own: it runs inside the tests that use it.</p>}
          {test.untagged && <p className="text-xs text-warning-fg mt-0.5">No longer has the tag: it does not run in this plan.</p>}
          {dataNote && <p className="text-xs text-muted mt-0.5">{dataNote}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {!test.gone && <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}><ListChecks className="w-3.5 h-3.5" aria-hidden /> {open ? 'Hide steps' : 'Steps'}</Button>}
          {own && !test.gone && <Button size="sm" variant="ghost" aria-expanded={ownOpen} aria-label={`Data of ${title} in this group`} onClick={() => setOwnOpen(!ownOpen)}><Database className="w-3.5 h-3.5" aria-hidden /> {ownOpen ? 'Hide data' : 'Data'}</Button>}
          {copies && !test.gone && !test.helper && <Button size="sm" variant="ghost" aria-expanded={dataOpen} onClick={() => setDataOpen(!dataOpen)}><Database className="w-3.5 h-3.5" aria-hidden /> Run with data{hasCopies ? ` (${copyCount})` : ''}</Button>}
          {actions}
        </div>
      </div>
      {open && (
        <div className={cx('mr-4 mb-3 p-3 rounded-md border border-line bg-raised/50', n != null ? 'ml-[3.25rem]' : 'ml-4')} data-testid="run-plan-steps">
          {!steps ? <p className="text-xs text-muted">Reading the steps…</p> : steps.length === 0 ? <p className="text-xs text-muted">This test has no steps.</p> : (
            <>
              <p className="text-xs font-semibold text-ink">Steps that run in this plan{only}</p>
              <p className="text-xs text-muted mb-2">Untick a step to skip it when this {only ? 'tab' : 'plan'} runs, for example a “Go to” the group does not need. The test itself does not change.{places > 1 && only ? ' It is skipped at every place this test has in this tab.' : ' It is skipped everywhere this test is in the plan.'}</p>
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
      {own && ownOpen && !test.gone && (
        <div className="mr-4 mb-3 ml-[3.25rem] p-3 rounded-md border border-line bg-raised/50" data-testid="run-plan-own-row">
          <p className="text-xs font-semibold text-ink">Data for this test, here{only}</p>
          <p className="text-xs text-muted mt-0.5 mb-2">{own.groupData ? 'It uses the row the group runs with. To give it another one, choose a row: it then uses that row every time.' : 'Choose the row of a dataset it runs with at this place. The other tests of the group are not changed.'}
            {own.again && ' It runs again where the test before it ended, in the same browser. If it needs a fresh start, use “Copy this group” instead.'}</p>
          <OwnRowPicker row={own.row} datasets={own.datasets} of={title || 'this test'} none={own.groupData ? 'The group’s data' : 'No data of its own'} onChange={own.onChange} />
        </div>
      )}
      {copies && dataOpen && !test.gone && !test.helper && (
        <div className="mx-4 mb-3 p-3 rounded-md border border-line bg-raised/50">
          <p className="text-xs font-semibold text-ink">Data for this test{only}</p>
          <p className="text-xs text-muted mt-0.5 mb-2">With a dataset, the test runs once for each row. Without one it runs once, as it is.</p>
          {copies}
        </div>
      )}
    </li>
  );
}

// One row of one dataset, for one test at its place in a group.
function OwnRowPicker({ row, datasets, of, none, onChange }: { row: SavedBatchTest['row'] | null; datasets: Dataset[]; of: string; none: string; onChange: (row: NamedRow | null) => void }) {
  const [datasetId, setDatasetId] = useState(row?.datasetId || '');
  const [rows, setRows] = useState<{ id: string; identifier: string }[] | null>(null);
  const [rowsError, setRowsError] = useState('');
  useEffect(() => setDatasetId(row?.datasetId || ''), [row?.datasetId]);
  useEffect(() => {
    let mine = true;
    setRows(null); setRowsError('');
    if (datasetId) fetchDatasetRows(datasetId).then(r => mine && setRows(r.rows), (err: any) => mine && setRowsError(err?.message || 'The rows could not be read'));
    return () => { mine = false; };
  }, [datasetId]);
  if (!datasets.length) return <p className="text-xs text-muted">You have no dataset yet. <Link to="/datasets" className="underline">Create one</Link>, then come back here.</p>;
  const chosen = row && row.datasetId === datasetId && rows?.some(r => r.id === row.rowId) ? row.rowId : '';
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Dataset">
        <Select value={datasets.some(d => d.id === datasetId) ? datasetId : ''} aria-label={`Dataset of ${of} in this group`} className="text-xs w-56 [&>select]:h-8 [&>select]:text-xs"
          onChange={e => { setDatasetId(e.target.value); if (!e.target.value && row) onChange(null); }}>
          <option value="">{none}</option>
          {datasets.map(d => <option key={d.id} value={d.id}>{d.name} ({d.row_count} {d.row_count === 1 ? 'row' : 'rows'})</option>)}
        </Select>
      </Field>
      {datasetId && (rowsError ? <p className="text-xs text-danger-fg">{rowsError}</p> : !rows ? <p className="text-xs text-muted pb-2">Loading rows…</p>
        : rows.length === 0 ? <p className="text-xs text-warning-fg pb-2">This dataset has no rows yet. <Link to="/datasets" className="underline">Add rows to it</Link>.</p> : (
          <Field label="Row">
            <Select value={chosen} aria-label={`Row of ${of} in this group`} className="text-xs w-56 [&>select]:h-8 [&>select]:text-xs" onChange={e => { const r = rows.find(x => x.id === e.target.value); if (r) onChange({ datasetId, rowId: r.id, dataset: datasets.find(d => d.id === datasetId)?.name || null, name: r.identifier }); }}>
              {!chosen && <option value="" disabled>Choose a row…</option>}
              {rows.map(r => <option key={r.id} value={r.id}>{r.identifier}</option>)}
            </Select>
          </Field>
        ))}
      {datasetId && !!rows?.length && !chosen && <p className="text-xs text-warning-fg pb-2">Not used until you choose a row.</p>}
    </div>
  );
}

// Helpers that several tests of the group use: how often each runs in the group. Nothing is chosen for
// you (owner): with no choice a helper runs in every test that uses it, as the tests are written.
function SharedHelpers({ tests, chosen, onChoose, only }: { /** "for prod only", when the plan has several tabs. */ only: ReactNode; tests: SavedBatchTest[]; chosen: Record<string, Choice>; onChoose: (helperId: string, c: Choice) => void }) {
  const used = new Map<string, { title: string; by: string[] }>();
  for (const [ti, t] of tests.entries()) for (const h of t.helpers || []) {
    const e = used.get(h.id) || { title: h.title, by: [] };
    const nth = tests.slice(0, ti + 1).filter(x => x.id === t.id).length;
    const name = `${t.title || 'A test'}${nth > 1 ? ` (time ${nth})` : ''}`;
    if (!e.by.includes(name)) e.by.push(name);
    used.set(h.id, e);
  }
  const shared = [...used].filter(([, h]) => h.by.length > 1);
  if (!shared.length) return null;
  const list = (a: string[]) => a.map(x => `“${x}”`).join(a.length === 2 ? ' and ' : ', ');
  return (
    <div className="px-4 py-3 border-t border-line" data-testid="run-plan-helpers">
      <h3 className="text-xs font-semibold text-ink">Shared helpers{only}</h3>
      <p className="text-xs text-muted mt-0.5">A helper is a set of steps that tests share, such as signing in. It is used more than once in this group: choose how often it runs. Choose “Once in this group” for steps like signing in: the later tests stay signed in.</p>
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
  const [find, setFind] = useState('');
  const listed = tests.filter(t => matches({ value: t.id, label: t.title, group: t.project, note: t.note, keywords: t.helper ? 'helper' : undefined }, find));
  return (
    <div className="mb-4 p-4 border border-brand-300 rounded-md bg-card shadow-sm" data-testid="run-plan-picker">
      <p className="text-sm font-semibold text-ink">{title}</p>
      <p className="text-xs text-muted mt-0.5 mb-3">{hint}</p>
      {extra}
      {tests.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <FindBox value={find} onChange={setFind} count={tests.length} placeholder={tests.some(t => t.project) ? 'Find a test or project' : 'Find a test'} className="w-64 max-w-full" />
          {tests.length > 8 && <span className="text-xs text-muted">{now.length ? `${now.length} ticked` : 'None ticked'}{find ? ` · ${listed.length} of ${tests.length} shown` : ''}</span>}
        </div>
      )}
      {tests.length === 0 ? <p className="text-sm text-muted">{empty}</p> : (
        <ul className="max-h-72 overflow-y-auto border border-line rounded-md divide-y divide-line">
          {!listed.length && <li className="px-3 py-2 text-sm text-muted">Nothing matches what you typed.</li>}
          {listed.map(t => {
            const at = now.indexOf(t.id);
            return (
              <li key={t.id}>
                <label className={cx('flex items-center gap-3 px-3 py-2 text-sm cursor-pointer', at >= 0 ? 'bg-brand-50' : 'hover:bg-raised')}>
                  <input type="checkbox" checked={at >= 0} onChange={() => toggle(t.id)} />
                  <span className="flex-1 min-w-0 truncate text-ink">{t.title}{(t.project || t.note) && <span className="text-xs text-muted"> · {[t.project, t.note].filter(Boolean).join(' · ')}</span>}</span>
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

// The data of a group or a test (the server calls each a copy): the same tests, order and steps, run once
// for each row of the dataset, in the environments it is for; without data only when that is ticked.
// In an environment's tab the data is for that environment, so no environment is asked there.
function Copies({ plan, of, what, copies, datasets, environments, onChange }: { plan: SavedBatch; of: string; what: 'group' | 'test'; copies: PlanCopy[]; datasets: Dataset[]; environments: Environment[]; onChange: (next: PlanCopy[]) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const nameOf = (id: string) => datasets.find(d => d.id === id);
  const inTab = !!plan.parent_id;
  // Environments with a tab of their own: the main plan's data is not used there.
  const ownTab = (id: string) => plan.tabs.some(t => !t.main && t.environment_id === id);
  // Another dataset for a copy: all its rows; the name follows when it was the one given to it.
  function changeDataset(i: number, id: string) {
    const c = copies[i], d = nameOf(id), was = nameOf(c.datasetId);
    if (!d || id === c.datasetId) return;
    const others = copies.filter((_, j) => j !== i);
    let name = c.name;
    if (!was || c.name === `${of} · ${was.name}`.slice(0, 100)) { const base = `${of} · ${d.name}`.slice(0, 96); name = base; for (let k = 2; others.some(x => x.name.toLowerCase() === name.toLowerCase()); k++) name = `${base} ${k}`; }
    onChange(copies.map((x, j) => (j === i ? { ...x, name, datasetId: id, rowIds: null } : x)));
  }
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
                  <Input defaultValue={c.name} key={c.name} aria-label={`Name shown in the results for ${c.name}`} className="h-7 text-xs max-w-[16rem]" onKeyDown={saveOnEnter}
                    onBlur={e => { const v = e.target.value.trim(); if (v && v !== c.name) onChange(copies.map((x, j) => (j === i ? { ...x, name: v } : x))); }} />
                  <span className="ml-auto flex items-center gap-1 shrink-0">
                    <Button size="sm" variant="secondary" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>{open === i ? 'Done' : inTab ? 'Change data' : 'Change data and environments'}</Button>
                    <IconButton size="sm" tone="danger" label={`Remove ${c.name}`} onClick={() => onChange(copies.filter((_, j) => j !== i))}><Trash2 /></IconButton>
                  </span>
                </div>
                {!d ? <p className="mt-1.5 text-warning-fg">Its dataset was deleted, so this does not run. Remove it, or choose another dataset.</p>
                  : rows === 0 ? <p className="mt-1.5 text-warning-fg">The dataset “{d.name}” has no rows yet, so this does not run. <Link to="/datasets" className="underline">Add rows to it</Link>.</p>
                  : (
                    <p className="mt-1.5 text-muted">
                      Runs {rows} {rows === 1 ? 'time' : 'times'}: once for {c.rowIds ? `${c.rowIds.length} of the ${d.row_count} rows` : rows === 1 ? 'the one row' : `each of the ${rows} rows`} of the dataset <span className="text-ink">{d.name}</span>
                      {inTab ? '' : c.environmentIds ? `, only in ${c.environmentIds.map(id => environments.find(e => e.id === id)?.name || 'a removed environment').join(', ')}` : plan.tabs.length > 1 ? ', in every environment without a tab of its own' : ', in every environment'}.
                      {!inTab && c.environmentIds?.every(ownTab) && <span className="text-warning-fg"> Not used: {c.environmentIds.length === 1 ? 'that environment has its own tab' : 'those environments have their own tabs'}. Set its data there.</span>}
                    </p>
                  )}
                {open === i && (
                  <Field label="Dataset" className="mt-2">
                    <Select value={d ? c.datasetId : ''} aria-label={`Dataset of ${c.name}`} className="text-xs w-full sm:w-72 [&>select]:h-8 [&>select]:text-xs" onChange={e => changeDataset(i, e.target.value)}>
                      {!d && <option value="" disabled>Choose a dataset…</option>}
                      {datasets.map(x => <option key={x.id} value={x.id}>{x.name} ({x.row_count} {x.row_count === 1 ? 'row' : 'rows'})</option>)}
                    </Select>
                  </Field>
                )}
                {open === i && d && <EntryEditor columns={!inTab} noEnvironments={inTab} elsewhere={environments.filter(e => ownTab(e.id)).map(e => e.id)} key={c.datasetId} entry={{ ...c, rowCount: d?.row_count }} environments={environments} onChange={ne => onChange(copies.map((x, j) => (j === i ? { ...x, rowIds: ne.rowIds, environmentIds: ne.environmentIds } : x)))} />}
              </li>
            );
          })}
        </ul>
      )}
      {copies.length > 0 && (
        <label className="flex items-start gap-2 text-xs text-ink mb-2 cursor-pointer" data-testid="run-plan-also-plain">
          <input type="checkbox" className="mt-0.5" checked={copies.some(c => c.alsoPlain)} onChange={e => onChange(copies.map(({ alsoPlain: _was, ...c }) => (e.target.checked ? { ...c, alsoPlain: true } : c)))} />
          <span>Also run once without a dataset<span className="block text-muted">Only when the steps work without one, for example with values from the environment.</span></span>
        </label>
      )}
      {datasets.length === 0 ? (
        <p className="text-xs text-muted">You have no dataset yet. <Link to="/datasets" className="underline">Create one</Link>, then come back here.</p>
      ) : (
        <Select value="" aria-label={`Add a dataset to ${of}`} className="text-xs w-full sm:w-72 [&>select]:h-8 [&>select]:text-xs"
          onChange={e => { const d = nameOf(e.target.value); if (d) onChange([...copies, { ...(copies.some(c => c.alsoPlain) ? { alsoPlain: true } : {}), name: fresh(`${of} · ${d.name}`).slice(0, 100), datasetId: d.id, rowIds: null, environmentIds: null }]); }}>
          <option value="">{copies.length ? 'Add another dataset…' : 'Choose a dataset…'}</option>
          {datasets.map(d => <option key={d.id} value={d.id}>{d.name} ({d.row_count} {d.row_count === 1 ? 'row' : 'rows'})</option>)}
        </Select>
      )}
    </div>
  );
}

// The plan's environments as tabs: the main plan first, then a copy of the plan per environment. Each
// is the whole page below, changed on its own. A new tab starts as a copy of the tab that is open.
function EnvironmentTabs({ plan, environments }: { plan: SavedBatch; environments: Environment[] }) {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const main = plan.tabs.find(t => t.main)!;
  const free = environments.filter(e => !plan.tabs.some(t => t.environment_id === e.id));
  const now = plan.tabs.find(t => t.id === plan.id)!;
  async function add(environmentId: string) {
    if (busy) return;
    setBusy(true);
    try {
      const made = (await addPlanEnvironment(plan.id, environmentId)).savedBatch;
      toast.success(`Added ${made.environment_name}. It starts with the data and helper choices of ${tabName(now)}; change them here.`);
      navigate(planPath(made.id));
    } catch (err: any) { toastError(err, 'The tab could not be added', undefined, err.summary); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!(await confirm({ title: `Remove the tab ${tabName(now)}?`, message: `Its data, helper choices, left-out steps and “How it runs” are deleted. The groups and the other tabs stay. ${now.environment_name ? `Runs in ${now.environment_name} then use everything set in ${tabName(main)}, on the ${now.environment_name} website address. ` : ''}A schedule set for this tab no longer starts: choose another tab for it in the desktop app.`, confirmLabel: 'Remove the tab', danger: true }))) return;
    try { await deleteSavedBatch(plan.id); toast.success('The tab is removed'); navigate(planPath(main.id)); }
    catch (err: any) { toast.error(err.message || 'It could not be removed'); }
  }
  // No environment to choose from: "How it runs" says how to make one.
  if (!environments.length && plan.tabs.length === 1) return null;
  return (
    <section aria-label="Environments of this plan" className="mb-5" data-testid="run-plan-tabs">
      <div className="flex flex-wrap items-end gap-x-1 gap-y-2 border-b border-line">
        <nav aria-label="Environments" className="flex flex-wrap gap-1">
          {plan.tabs.map(t => (
            <Link key={t.id} to={planPath(t.id)} aria-current={t.id === plan.id ? 'page' : undefined}
              className={cx('px-3 py-2 -mb-px text-sm border-b-2 transition-colors', t.id === plan.id ? 'border-brand-600 text-ink font-semibold' : 'border-transparent text-muted hover:text-ink hover:border-line-strong')}>
              {tabName(t)}
            </Link>
          ))}
        </nav>
        {free.length > 0 && (
          <Select value="" disabled={busy} aria-label="Add an environment" className="ml-1 mb-1.5 w-48 [&>select]:h-8 [&>select]:text-xs" onChange={e => { if (e.target.value) add(e.target.value); }}>
            <option value="">{busy ? 'Adding…' : '+ Add environment…'}</option>
            {free.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
          </Select>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
        <p className="text-sm text-muted" data-testid="run-plan-tab-note">
          {plan.tabs.length === 1 ? 'Does another environment need other data, or run a shared helper another way? Add it here. The groups stay the same everywhere.'
            : plan.parent_id && !plan.environment_id ? 'The environment of this tab was deleted. Choose another one under “How it runs”, or remove the tab.'
            : <>Data, helper choices, left-out steps and “How it runs” are for <strong className="font-semibold text-ink">{tabName(now)}</strong> only. The groups are the same in every tab.{!plan.parent_id && ' An environment without a tab uses what is set here, on its own website address.'}</>}
        </p>
        {plan.parent_id && <Button size="sm" variant="ghost" onClick={remove}><X className="w-3.5 h-3.5" aria-hidden /> Remove this tab</Button>}
      </div>
    </section>
  );
}
