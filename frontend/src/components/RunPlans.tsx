// Batch plans on the Batches page (owner 2026-12-14): the one way to run several tests. The list of
// plans, making one (for every test of a project, a tag, a story, a Jira sprint or version, or tests
// picked by hand), and starting one. A plan is opened and changed on its own page (pages/RunPlan.tsx).
import { PickMany } from '../ui/Picker';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { ListOrdered, Play, Plus, Trash2, X } from 'lucide-react';
import { Button, IconButton, Field, Input, Select, StatusBadge, Callout, Badge, EmptyState, useDialog, cx } from '../ui';
import { useConfirm } from '../ui/confirm';
import { useApp } from '../context/AppContext';
import { listSavedBatches, createSavedBatch, deleteSavedBatch, runSavedBatch, readJiraForPlan, previewRunBatch, fetchTags, fetchStories, type SavedBatch, type SavedBatchInput, type PlanTab } from '../lib/api';
import { jiraBugSpaces, jiraBugTypes, jiraPlans, useJira, type JiraPlans } from '../lib/jira';
import { engineNames } from '../lib/browserNames';
import { toastError } from '../lib/planToast';
import { VIEW_ONLY_WHY } from '../lib/viewOnly';
import { useAuth } from '../context/AuthContext';

export const isGroup = (plan: SavedBatch, i: number) => !!plan.group_names[i] || (plan.tests[i]?.length || 0) > 1;
export const planPath = (id: string) => `/batches/plans/${id}`;
/** A plan whose tests are found when it runs (a tag, a story, a project, a sprint), not picked by hand. */
export const follows = (plan: SavedBatch) => plan.selection.kind !== 'picked';
const projectsOf = (plan: SavedBatch) => (plan.project_names?.length ? plan.project_names.join(', ') : null);

/** What the plan is for, short: "Tag: smoke", "All tests of Shop", "Story: SHOP-12". */
export function planFor(plan: SavedBatch): string {
  const s = plan.selection;
  const inProjects = projectsOf(plan) ? ` · ${projectsOf(plan)}` : '';
  if (s.kind === 'tag') return `Tag: ${s.tag}${inProjects}`;
  if (s.kind === 'story') return `Story: ${s.story}${inProjects}`;
  if (s.kind === 'jira') return `Jira ${s.of}: ${s.name || s.id}${inProjects}`;
  if (s.kind === 'all') return projectsOf(plan) ? `All tests of ${projectsOf(plan)}` : 'All tests of every project';
  return 'Tests you picked';
}
/** Its tests in a sentence: "the tests with the tag “smoke”", "every test of the project Shop". */
export function planTests(plan: SavedBatch): string {
  const s = plan.selection;
  const inProjects = projectsOf(plan) ? ` in ${plan.project_names!.length === 1 ? 'the project' : 'the projects'} ${projectsOf(plan)}` : '';
  if (s.kind === 'tag') return `the tests with the tag “${s.tag}”${inProjects}`;
  if (s.kind === 'story') return `the tests linked to the story “${s.story}”${inProjects}`;
  if (s.kind === 'jira') return `the tests linked to the stories of the Jira ${s.of} “${s.name || s.id}”${inProjects}`;
  if (s.kind === 'all') return projectsOf(plan) ? `every test of ${plan.project_names!.length === 1 ? 'the project' : 'the projects'} ${projectsOf(plan)}` : 'every test of every project';
  return 'tests you picked';
}

// "2 groups · 3 tests on their own · 1 step left out"
export function planSummary(plan: SavedBatch): string {
  const here = (l: { gone?: boolean }[]) => l.some(t => !t.gone);
  const groups = plan.tests.filter((l, i) => isGroup(plan, i) && here(l)).length;
  const alone = follows(plan) ? plan.loose.filter(t => !t.gone).length : plan.tests.filter((l, i) => !isGroup(plan, i) && here(l)).length;
  const out = Object.values(plan.left_out || {}).reduce((n, l) => n + l.length, 0);
  const parts = [`${groups} ${groups === 1 ? 'group' : 'groups'}`, `${alone} ${alone === 1 ? 'test' : 'tests'} on ${alone === 1 ? 'its' : 'their'} own`];
  if (out > 0) parts.push(`${out} ${out === 1 ? 'step' : 'steps'} left out`);
  const copies = (plan.group_copies || []).reduce((n, c) => n + (c?.length || 0), 0) + Object.values(plan.test_copies || {}).reduce((n, c) => n + c.length, 0);
  const ownRows = (plan.group_rows || []).flat().filter(Boolean).length;
  if (copies > 0) parts.push(`${copies} ${copies === 1 ? 'dataset' : 'datasets'}`);
  if (ownRows > 0) parts.push(`${ownRows} ${ownRows === 1 ? 'test' : 'tests'} with a row of ${ownRows === 1 ? 'its' : 'their'} own`);
  return parts.join(' · ');
}
/** Where and in what it runs: "runs in Staging · Chrome and Firefox". */
export function planHow(plan: SavedBatch): string {
  return [`runs in ${plan.environment_name || 'the environment each test was recorded in'}`, ...(plan.engines?.length ? [engineNames(plan.engines)] : [])].join(' · ');
}
/** What a tab of a plan is called: its environment. */
export const tabName = (t: PlanTab) => t.environment_name || (t.main ? 'As recorded' : 'Deleted environment');
// A test that was removed is no test: a plan of only those is empty.
export const planIsEmpty = (p: SavedBatch) => ![...p.tests.flat(), ...p.loose].some(t => !t.gone);

type Bugs = { space: string; typeId: string; picture: boolean };
// Starts the plan and answers with where its results are, or null (said in a toast) when it could not start.
export async function startPlan(p: SavedBatch, jiraBugs?: Bugs): Promise<string | null> {
  try {
    // A sprint's stories are read again as this person; when Jira cannot be asked, the last reading runs.
    if (p.selection.kind === 'jira') await readJiraForPlan(p.id).catch(() => {});
    const made = await runSavedBatch(p.id, jiraBugs);
    if (made.status === 'failed' && made.queued.length === 0) { toast.error(made.failureReason || 'No test of this plan could run.'); return null; }
    return `/batches/${made.batchId}`;
  } catch (err: any) { toastError(err, 'The plan could not be started', undefined, err.summary); return null; }
}

/** Starting a plan from a button. With Jira connected, the one thing asked at that moment is whether
 * failures become Jira bugs (the person who starts it decides, each time); otherwise it starts at once.
 * `run(plan)` on the button; `{dialog}` somewhere in the page; `starting` = the id being started. */
export function usePlanStarter() {
  const navigate = useNavigate();
  const jira = useJira();
  const [starting, setStarting] = useState<string | null>(null);
  const [asking, setAsking] = useState<SavedBatch | null>(null);
  const hasJira = !!jira?.site;
  const canAsk = hasJira && !!jira?.you?.connected;
  async function go(p: SavedBatch, bugs?: Bugs) {
    if (starting) return;
    setStarting(p.id);
    const to = await startPlan(p, bugs);
    setStarting(null);
    if (to) { setAsking(null); toast.success(`Started “${p.name}”: ${planHow(p)}`); navigate(to); }
  }
  const run = (p: SavedBatch) => { if (starting) return; if (canAsk) setAsking(p); else go(p); };
  const dialog = asking ? <StartDialog plan={asking} busy={starting !== null} onCancel={() => { if (!starting) setAsking(null); }} onStart={bugs => go(asking, bugs)} /> : null;
  return { run, starting, dialog };
}

const lastBugs = (): Partial<Bugs> => { try { return JSON.parse(localStorage.getItem('replayable.batchBugs') || '{}') || {}; } catch { return {}; } };
function StartDialog({ plan, busy, onCancel, onStart }: { plan: SavedBatch; busy: boolean; onCancel: () => void; onStart: (bugs?: Bugs) => void }) {
  const ref = useDialog(onCancel);
  const [ask, setAsk] = useState(false);
  const [spaces, setSpaces] = useState<{ key: string; name: string }[] | null>(null);
  const [space, setSpace] = useState('');
  const [types, setTypes] = useState<{ id: string; name: string }[] | null>(null);
  const [typeId, setTypeId] = useState('');
  const [picture, setPicture] = useState(() => lastBugs().picture !== false);
  const [problem, setProblem] = useState('');
  const tick = (on: boolean) => {
    setAsk(on);
    if (!on || spaces) return;
    setProblem('');
    jiraBugSpaces().then(list => { setSpaces(list); const last = lastBugs().space; setSpace(last && list.some(x => x.key === last) ? last : list.length === 1 ? list[0].key : ''); }, (e: any) => setProblem(e.message || 'Jira could not be asked'));
  };
  useEffect(() => {
    if (!space) return;
    let live = true; setTypes(null); setTypeId('');
    jiraBugTypes(space).then(t => {
      if (!live) return;
      const last = lastBugs();
      setTypes(t.types); setTypeId(last.space === space && last.typeId && t.types.some(x => x.id === last.typeId) ? last.typeId : t.bug || '');
    }, (e: any) => { if (live) setProblem(e.message || 'Jira could not be asked'); });
    return () => { live = false; };
  }, [space]);
  const ready = !ask || (!!space && !!typeId);
  function start() {
    if (!ready || busy) return;
    if (ask) { try { localStorage.setItem('replayable.batchBugs', JSON.stringify({ space, typeId, picture })); } catch { /* not kept */ } }
    onStart(ask ? { space, typeId, picture } : undefined);
  }
  return (
    <div className="fixed inset-0 qa-backdrop z-50 flex items-center justify-center p-4" onClick={onCancel}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="start-plan-title" data-testid="start-plan"
        className="bg-card rounded-xl shadow-2xl w-full max-w-lg outline-none" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-4 border-b border-line flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="start-plan-title" className="text-lg font-semibold text-ink">Run “{plan.name}”</h3>
            <p className="text-sm text-muted mt-1">{planSummary(plan)} · {planHow(plan)}</p>
          </div>
          <button type="button" onClick={onCancel} aria-label="Close" className="p-1 text-subtle hover:text-ink shrink-0"><X className="w-5 h-5" /></button>
        </div>
        <div className="px-6 py-5" data-testid="batch-jira-bugs">
          <label className="flex items-start gap-2 text-sm text-ink cursor-pointer">
            <input type="checkbox" className="mt-0.5" checked={ask} onChange={e => tick(e.target.checked)} />
            <span>Create a Jira bug for each failed test<span className="block text-xs text-muted mt-0.5">Made as you, related to the test's stories and linked to the run. Tests failing the same way get one bug, and a failure whose earlier bug is still open in Jira gets none. At most 10 from one batch. Only for this run.</span></span>
          </label>
          {ask && (
            <div className="flex flex-col sm:flex-row gap-2 mt-3 ml-6">
              <Select aria-label="Jira space for the bugs" value={space} disabled={!spaces} onChange={e => setSpace(e.target.value)} className="flex-1 text-sm">
                <option value="" disabled>{spaces ? 'Choose a space' : 'Asking Jira…'}</option>
                {spaces?.map(x => <option key={x.key} value={x.key}>{x.key} · {x.name}</option>)}
              </Select>
              <Select aria-label="Kind of issue for the bugs" value={typeId} disabled={!types} onChange={e => setTypeId(e.target.value)} className="flex-1 text-sm">
                {!types ? <option value="">{space ? 'Asking Jira…' : 'Choose a space first'}</option> : <option value="" disabled>Choose a kind</option>}
                {types?.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </div>
          )}
          {ask && (
            <label className="flex items-start gap-2 text-sm text-ink mt-3 ml-6 cursor-pointer">
              <input type="checkbox" className="mt-0.5" checked={picture} onChange={e => setPicture(e.target.checked)} data-testid="batch-jira-bug-picture" />
              <span>Add the screenshot of the step that failed<span className="block text-xs text-muted mt-0.5">Only when Replayable keeps it online: a computer set to keep its screenshots sends none.</span></span>
            </label>
          )}
          {ask && problem && <p className="text-xs text-danger-fg mt-2 ml-6" role="alert">{problem}</p>}
        </div>
        <div className="px-6 py-4 border-t border-line flex flex-wrap items-center justify-end gap-2">
          {ask && !ready && !problem && <span className="text-xs text-muted mr-auto">Choose the Jira space and the kind of issue.</span>}
          <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button onClick={start} disabled={busy || !ready}><Play aria-hidden /> {busy ? 'Starting…' : 'Run now'}</Button>
        </div>
      </div>
    </div>
  );
}

/** `askedTag`: /batches?tag=smoke (the search opens a tag this way): its plan opens, or making one is offered. */
export function RunPlans({ askedTag = '' }: { askedTag?: string }) {
  const [plans, setPlans] = useState<SavedBatch[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [making, setMaking] = useState(false);
  const navigate = useNavigate();
  const confirm = useConfirm();
  const { viewOnly } = useAuth();
  const starter = usePlanStarter();
  const load = () => { setLoadError(''); return listSavedBatches().then(d => { setPlans(d.savedBatches); return d.savedBatches; }).catch((err: any) => { setLoadError(err?.message || 'The batch plans could not be read'); return null; }); };
  useEffect(() => { load(); }, []);
  // The search opens a tag as /batches?tag=…, also while this page is open already: the tag's plan
  // opens, or making one for it is offered.
  useEffect(() => {
    if (!askedTag || !plans) return;
    const has = plans.find(p => p.tag?.toLowerCase() === askedTag.toLowerCase());
    if (has) navigate(planPath(has.id), { replace: true }); else setMaking(true);
  }, [askedTag, plans === null]);

  async function remove(p: SavedBatch) {
    if (!(await confirm({ title: `Delete the batch plan “${p.name}”?`, message: `${p.tabs.length > 1 ? `Its copies for ${p.tabs.filter(t => !t.main).map(tabName).join(', ')} go with it. ` : ''}Its tests stay. Results of earlier runs stay under Past batches.`, confirmLabel: 'Delete', danger: true }))) return;
    try { await deleteSavedBatch(p.id); toast.success('The batch plan is deleted'); load(); }
    catch (err: any) { toast.error(err.message || 'It could not be deleted'); }
  }

  return (
    <section aria-label="Batch plans" data-testid="saved-batches" className="mb-8 border border-line rounded-md bg-card">
      <div className="flex max-sm:flex-col items-start justify-between gap-3 p-4">
        <div>
          <h2 className="text-sm font-semibold text-ink">Batch plans</h2>
          <p className="text-sm text-muted mt-1">A batch plan says which tests run together and how: the environment, the screen size and the browsers. Make it once, then run it here, on a schedule or from your pipeline. Open a plan to change how it runs.</p>
        </div>
        {!making && !!plans?.length && <Button size="sm" disabled={viewOnly} title={viewOnly ? VIEW_ONLY_WHY : undefined} onClick={() => setMaking(true)} data-testid="saved-batch-new"><Plus className="w-3.5 h-3.5" aria-hidden /> New batch plan</Button>}
      </div>

      {loadError && <Callout tone="danger" className="mx-4 mb-4">{loadError} <button type="button" className="underline" onClick={() => load()}>Try again</button></Callout>}
      {making && !viewOnly && plans && <NewPlan key={askedTag} plans={plans} askedTag={askedTag} onCancel={() => setMaking(false)} onMade={(p) => navigate(planPath(p.id))} />}

      {plans && plans.length > 0 && (
        <ul className="border-t border-line divide-y divide-line">
          {plans.map(p => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-testid="saved-batch">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={planPath(p.id)} className="text-sm font-medium text-ink hover:underline">{p.name}</Link>
                  <Badge tone={follows(p) ? 'brand' : 'neutral'}>{planFor(p)}</Badge>
                  {p.last_status && (p.last_batch_id
                    ? <Link to={`/batches/${p.last_batch_id}`} title="Open the last run of this plan"><StatusBadge status={p.last_status} /></Link>
                    : <StatusBadge status={p.last_status} />)}
                </div>
                <p className="text-xs text-muted mt-0.5" data-testid="saved-batch-line">{planSummary(p)} · {planHow(p)}</p>
                {p.tabs.length > 1 && <p className="text-xs text-muted mt-0.5" data-testid="saved-batch-tabs">Also has its own copy for {p.tabs.filter(t => !t.main).map((t, i) => <span key={t.id}>{i > 0 && ', '}<Link to={planPath(t.id)} className="underline">{tabName(t)}</Link></span>)}</p>}
              </div>
              <Button size="sm" onClick={() => starter.run(p)} disabled={viewOnly || starter.starting !== null || planIsEmpty(p)} title={viewOnly ? VIEW_ONLY_WHY : planIsEmpty(p) ? 'This plan has no test yet' : undefined}><Play className="w-3.5 h-3.5" aria-hidden /> {starter.starting === p.id ? 'Starting…' : p.tabs.length > 1 && p.environment_name ? `Run in ${p.environment_name}` : 'Run'}</Button>
              <Button size="sm" variant="secondary" onClick={() => navigate(planPath(p.id))}>Open</Button>
              {!viewOnly && <IconButton size="sm" tone="danger" label={`Delete the batch plan ${p.name}`} onClick={() => remove(p)}><Trash2 /></IconButton>}
            </li>
          ))}
        </ul>
      )}
      {plans && plans.length === 0 && !making && (
        <div className="border-t border-line" data-testid="run-plans-empty">
          <EmptyState className="py-8" icon={<ListOrdered />} title="No batch plan yet"
            hint="To run several tests together, make a batch plan: choose the tests (a whole project, a tag, a story, or tests you pick), then press Run."
            action={<Button size="sm" disabled={viewOnly} title={viewOnly ? VIEW_ONLY_WHY : undefined} onClick={() => setMaking(true)}><Plus className="w-3.5 h-3.5" aria-hidden /> New batch plan</Button>} />
        </div>
      )}
      {starter.dialog}
    </section>
  );
}

type Kind = 'all' | 'tag' | 'story' | 'jira' | 'picked';
function NewPlan({ plans, askedTag, onCancel, onMade }: { plans: SavedBatch[]; askedTag: string; onCancel: () => void; onMade: (p: SavedBatch) => void }) {
  const { projects } = useApp();
  const jira = useJira();
  const jiraOn = !!jira?.you?.connected;
  const [kind, setKind] = useState<Kind>(askedTag ? 'tag' : 'all');
  const [tags, setTags] = useState<string[] | null>(null);
  const [stories, setStories] = useState<string[] | null>(null);
  const [tag, setTag] = useState(askedTag);
  const [story, setStory] = useState('');
  const [name, setName] = useState('');
  const [chosenProjects, setProjectIds] = useState<string[]>([]);
  // A workspace with one project: a plan for "every test" is for that project (its “Run all” then runs
  // by this plan); a tag, story or sprint needs no project there.
  const projectIds = kind === 'picked' ? [] : projects.length === 1 ? (kind === 'all' ? [projects[0].id] : []) : chosenProjects;
  const [sprints, setSprints] = useState<JiraPlans | null>(null);
  const [sprintsProblem, setSprintsProblem] = useState('');
  const [jiraPick, setJiraPick] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetchTags().then(d => setTags(d.tags)).catch(() => setTags([]));
    fetchStories().then(d => setStories(d.stories)).catch(() => setStories([]));
  }, []);
  const choose = (k: Kind) => {
    setKind(k); setError('');
    if (k === 'jira' && !sprints) { setSprintsProblem(''); jiraPlans().then(setSprints, (e: any) => setSprintsProblem(e.message || 'Jira could not be asked')); }
  };
  // One plan per tag, story, sprint, or "every test" of the same projects: the one that exists is offered instead.
  const same = (a: string[] | null, b: string[]) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...b].sort());
  const taken = plans.find(p => {
    const s = p.selection;
    // A tag, story or sprint may have one plan per set of projects ("smoke" of one project, of every project).
    if (kind !== 'picked' && !same(p.project_ids, projectIds)) return false;
    if (kind === 'tag') return !!tag && s.kind === 'tag' && s.tag === tag;
    if (kind === 'story') return !!story && s.kind === 'story' && s.story.toLowerCase() === story.toLowerCase();
    if (kind === 'jira') return !!jiraPick && s.kind === 'jira' && `${s.of}:${s.id}` === jiraPick;
    if (kind === 'all') return s.kind === 'all' && same(p.project_ids, projectIds);
    return false;
  });
  // How many tests the choice names now (a tag, a story or every test; a sprint is read when the plan is made).
  const [matches, setMatches] = useState<number | null>(null);
  const projectKey = projectIds.join(',');
  useEffect(() => {
    setMatches(null);
    const what = kind === 'tag' && tag ? { tag } : kind === 'story' && story ? { story } : kind === 'all' ? { all: true } : null;
    if (!what) return;
    let live = true;
    previewRunBatch(what, projectKey ? projectKey.split(',') : undefined).then(p => { if (live) setMatches(p.matched); }).catch(() => {});
    return () => { live = false; };
  }, [kind, tag, story, projectKey]);
  const chosenNames = projects.filter(p => projectIds.includes(p.id)).map(p => p.name);
  const where = chosenNames.length ? ` in ${chosenNames.join(', ')}` : projects.length > 1 ? ' in every project' : '';
  const ready = kind === 'all' ? true : kind === 'tag' ? !!tag : kind === 'story' ? !!story : kind === 'jira' ? !!jiraPick : !!name.trim();
  async function make() {
    if (busy || !ready || taken) return;
    setError(''); setBusy(true);
    const [of, id] = jiraPick.split(':');
    const only = projectIds.length ? { projectIds } : {};
    const body: SavedBatchInput = kind === 'tag' ? { tag, ...only, lines: [] }
      : kind === 'story' ? { scope: { kind: 'story', story }, ...only, lines: [] }
      : kind === 'jira' ? { jira: of === 'version' ? { version: id } : { sprint: id }, ...only, lines: [] }
      : kind === 'all' ? { scope: { kind: 'all' }, projectIds: projectIds.length ? projectIds : null, lines: [] }
      : { name: name.trim(), lines: [] };
    try { onMade((await createSavedBatch(body)).savedBatch); }
    catch (err: any) { setError(err.summary || err.message || 'It could not be made'); }
    finally { setBusy(false); }
  }
  const kinds: { value: Kind; label: string; hint: string }[] = [
    projects.length === 1
      ? { value: 'all', label: `Every test of the project ${projects[0].name}`, hint: 'All its recorded tests. Tests recorded later join by themselves.' }
      : { value: 'all', label: 'Every test of a project', hint: 'All recorded tests of the projects you choose below. Tests recorded later join by themselves.' },
    { value: 'tag', label: 'The tests with a tag', hint: `For example every test tagged smoke${projects.length > 1 ? ', of every project or of the projects you choose' : ''}. A test that gets the tag later joins by itself.` },
    { value: 'story', label: 'The tests of a story', hint: 'The tests linked to one story, such as SHOP-12.' },
    ...(jiraOn ? [{ value: 'jira' as Kind, label: 'A Jira sprint or version', hint: 'The tests linked to the stories of a sprint or version, as Jira shows them to you.' }] : []),
    { value: 'picked', label: 'Tests I pick myself', hint: 'You choose the tests one by one on the next page. Nothing joins by itself.' },
  ];
  const chip = (on: boolean) => cx('inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border cursor-pointer', on ? 'bg-brand-100 text-brand-700 border-brand-300' : 'bg-raised text-muted border-line');
  let detail: ReactNode = null;
  // Which projects: for every kind that finds its tests (not for tests picked one by one).
  const projectChoice = kind !== 'picked' && projects.length > 1 ? (
    <div className={kind === 'all' ? '' : 'mt-3'} data-testid="new-plan-projects">
      <span className="block text-xs font-medium text-muted mb-1">{kind === 'all' ? 'Which projects? (choose none for every project)' : 'Only in these projects (choose none for every project)'}</span>
      <PickMany label="Projects of the plan" items={projects.map(p => ({ value: p.id, label: p.name }))} chosen={projectIds} onClear={() => setProjectIds([])}
        onToggle={id => setProjectIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])} />
      {kind === 'tag' && <p className="text-xs text-muted mt-1">A tag can have one plan for each project, for example the smoke tests of one project only.</p>}
    </div>
  ) : null;
  if (kind === 'all') detail = null;
  else if (kind === 'tag') detail = (
    <Field label="Tag" hint={tags && !tags.length ? 'No test has a tag yet. You add tags on a test’s page, under “Tags and links”.' : undefined}>
      <Select value={tag} onChange={e => setTag(e.target.value)} className="w-full text-sm sm:max-w-sm" aria-label="Tag">
        <option value="">{tags ? 'Choose a tag…' : 'Loading…'}</option>
        {[...new Set([...(tags || []), ...(askedTag ? [askedTag] : [])])].map(t => <option key={t} value={t}>{t}</option>)}
      </Select>
    </Field>
  );
  else if (kind === 'story') detail = (
    <Field label="Story" hint={stories && !stories.length ? 'No test is linked to a story yet. You link stories on a test’s page, under “Tags and links”.' : undefined}>
      <Select value={story} onChange={e => setStory(e.target.value)} className="w-full text-sm sm:max-w-sm" aria-label="Story">
        <option value="">{stories ? 'Choose a story…' : 'Loading…'}</option>
        {(stories || []).map(s => <option key={s} value={s}>{s}</option>)}
      </Select>
    </Field>
  );
  else if (kind === 'jira') detail = (
    <Field label="Sprint or version" hint={sprintsProblem || (sprints && !sprints.sprints.length && !sprints.versions.length ? 'No story linked to a test here is in a sprint or version that Jira shows you.' : 'The plan follows the sprint: its stories are read from Jira again each time you open or run the plan.')}>
      <Select value={jiraPick} aria-label="Jira sprint or version" disabled={!sprints} onChange={e => setJiraPick(e.target.value)} className="w-full text-sm sm:max-w-sm">
        <option value="">{sprints ? 'Choose a sprint or version…' : sprintsProblem ? 'Jira could not be asked' : 'Asking Jira…'}</option>
        {!!sprints?.sprints.length && <optgroup label="Sprints">{sprints.sprints.map(s => <option key={s.id} value={`sprint:${s.id}`}>{s.name}{s.state === 'active' ? ' (active)' : s.state === 'future' ? ' (next)' : ' (closed)'} · {s.tests} {s.tests === 1 ? 'test' : 'tests'}</option>)}</optgroup>}
        {!!sprints?.versions.length && <optgroup label="Versions">{sprints.versions.map(v => <option key={v.id} value={`version:${v.id}`}>{v.name}{v.released ? ' (released)' : ''} · {v.tests} {v.tests === 1 ? 'test' : 'tests'}</option>)}</optgroup>}
      </Select>
    </Field>
  );
  else detail = (
    <Field label="Name of the plan" hint="Your pipeline and the command line start it by this name.">
      <Input value={name} onChange={e => setName(e.target.value)} placeholder="Checkout flow" className="w-full text-sm sm:max-w-sm" aria-label="Name" />
    </Field>
  );
  return (
    <div className="mx-4 mb-4 p-4 border border-line rounded-md bg-raised/60" data-testid="saved-batch-editor">
      <p className="text-sm font-semibold text-ink">New batch plan</p>
      {askedTag && <p className="text-sm text-muted mt-1" data-testid="run-plan-asked-tag">The tag “{askedTag}” has no batch plan yet. Make one to run its tests together.</p>}
      <p className="text-xs font-medium text-muted mt-3 mb-1.5" id="new-plan-which">Which tests should it run?</p>
      <div role="radiogroup" aria-labelledby="new-plan-which" className="grid sm:grid-cols-2 gap-2 mb-3">
        {kinds.map(k => (
          <label key={k.value} data-testid={`new-plan-${k.value}`} className={cx('flex items-start gap-2 p-2.5 rounded-md border cursor-pointer', kind === k.value ? 'border-brand-500 bg-brand-50' : 'border-line bg-card hover:border-line-strong')}>
            <input type="radio" name="new-plan-kind" className="mt-0.5" checked={kind === k.value} onChange={() => choose(k.value)} />
            <span className="text-sm text-ink">{k.label}<span className="block text-xs text-muted mt-0.5">{k.hint}</span></span>
          </label>
        ))}
      </div>
      {detail}
      {projectChoice}
      {matches != null && ready && !taken && (
        <p className={cx('text-xs mt-3', matches === 0 ? 'text-warning-fg' : 'text-muted')} data-testid="new-plan-matches">
          {matches === 0 ? `No test matches right now${where}. The plan stays empty until one does.` : `Right now that is ${matches} ${matches === 1 ? 'test' : 'tests'}${where}.`}
        </p>
      )}
      {taken && <Callout tone="info" className="mt-3"><span data-testid="new-plan-taken">There is a batch plan for this already: <Link to={planPath(taken.id)} className="underline font-medium">{taken.name}</Link>. Open it to run or change it.</span></Callout>}
      {error && <Callout tone="danger" className="mt-3">{error}</Callout>}
      <div className="flex flex-wrap items-center gap-2 mt-3">
        <Button size="sm" onClick={make} disabled={busy || !ready || !!taken}>{busy ? 'Making…' : 'Make the plan'}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        <span className="text-xs text-muted" data-testid="new-plan-next">{taken ? '' : !ready ? (kind === 'tag' ? 'Choose a tag first.' : kind === 'story' ? 'Choose a story first.' : kind === 'jira' ? 'Choose a sprint or version first.' : 'Type a name for the plan first.') : 'Next you choose where it runs, and press Run.'}</span>
      </div>
    </div>
  );
}
