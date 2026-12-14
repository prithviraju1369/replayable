import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useApp } from '../context/AppContext';
import { fetchTags, fetchStories, fetchEnvironments, createRunBatch, listRunBatches, previewRunBatch, fetchDevices, fetchGridBrowsers, type DeviceProfile, type LocalEngine } from '../lib/api';
import type { RunBatchSummary, RunBatchPreview } from '../lib/api';
import type { Environment } from '../types';
import { DateTime } from '../ui/format';
import { jiraBugSpaces, jiraBugTypes, jiraPlans, jiraScopeLabel, useJira, type JiraPlans } from '../lib/jira';
import { Button, StatusBadge, Page, PageHeader, Select, Field, Segmented, Callout, usePageTitle, Table, THead, TH, TR, TD, ListToolbar, Pager, usePaging } from '../ui';

import { RunPlans } from '../components/RunPlans';
import { engineName, DEVICE_LABEL, ENGINE_SMALL_PRINT } from '../lib/browserNames';
import { deviceChoice, EACH_AS_RECORDED } from '../lib/screenWords';
type BatchStatusFilter = 'all' | 'running' | 'completed' | 'unchecked' | 'failed';
// A finished batch in which some tests ran and check nothing: amber, with the sentence of its own page, never "Passed" (round three, D2).
const checksNothing = (b: RunBatchSummary) => b.status === 'completed' && (b.unchecked_count ?? 0) > 0;
type MatchBy = 'all' | 'tag' | 'story' | 'jira';

// The browsers by one list of names, the same on every screen (lib/browserNames.ts).
const tests = (n: number) => `${n} ${n === 1 ? 'test' : 'tests'}`;

// "4 tests will run." and which ones are left out, from what the server counted.
function willRun(p: RunBatchPreview, browsers: number) {
  const left = [p.noSteps ? `${p.noSteps} ${p.noSteps === 1 ? 'has' : 'have'} no steps yet` : '', p.recording ? `${p.recording} ${p.recording === 1 ? 'is' : 'are'} still being recorded` : ''].filter(Boolean).join(' and ');
  return `${tests(p.canRun)} will run${browsers > 1 ? `, once in each of the ${browsers} browsers` : ''}.${left ? ` Left out: ${left}.` : ''}`;
}

export function Batches() {
  usePageTitle('Batches');
  const navigate = useNavigate();
  const { projects } = useApp();
  const [batches, setBatches] = useState<RunBatchSummary[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [stories, setStories] = useState<string[]>([]);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // Why the batch could not be started, shown beside the button (the list's own problems stay under it).
  const [startError, setStartError] = useState('');

  // Which tests: every test of the chosen projects needs no tag, so a new workspace can start one at once.
  // /batches?tag=smoke (the search opens a tag this way): the form starts on that tag.
  const tagAsked = new URLSearchParams(window.location.search).get('tag') || '';
  const [matchBy, setMatchBy] = useState<MatchBy>(tagAsked ? 'tag' : 'all');
  const [tag, setTag] = useState(tagAsked);
  const [openPlan, setOpenPlan] = useState<{ id: string } | null>(null);
  const [story, setStory] = useState('');
  // A Jira sprint or version ("sprint:5", "version:10001"), read as this person sees Jira.
  const jira = useJira();
  const jiraOn = !!jira?.you?.connected;
  const [plans, setPlans] = useState<JiraPlans | null>(null);
  const [plansProblem, setPlansProblem] = useState('');
  const [jiraPick, setJiraPick] = useState('');
  const chosen = matchBy === 'all' ? 'all' : matchBy === 'tag' ? tag.trim() : matchBy === 'story' ? story.trim() : jiraPick;
  const chooseJira = () => {
    if (plans) return;
    setPlansProblem('');
    jiraPlans().then(setPlans, (e: any) => setPlansProblem(e.message || 'Jira could not be asked'));
  };
  // '' = as recorded: each test opens the address it was recorded on (or its own environment).
  const [environmentId, setEnvironmentId] = useState('');
  const [devices, setDevices] = useState<DeviceProfile[]>([]);
  // '' = no device named: each test runs at the screen size it was recorded at (the default; review 2026-12-07, N5:
  // a batch ran everything at 1920 × 1080 while the same tests run alone at their recorded size).
  const [device, setDevice] = useState('');
  const [aiAnalysis, setAiAnalysis] = useState(false);
  // A Jira bug for each test that really fails, made as the person starting it: asked each time, in the
  // space and kind chosen here (the last ones used are offered first).
  const [askBugs, setAskBugs] = useState(false);
  const [bugSpaces, setBugSpaces] = useState<{ key: string; name: string }[] | null>(null);
  const [bugSpace, setBugSpace] = useState('');
  const [bugTypes, setBugTypes] = useState<{ id: string; name: string }[] | null>(null);
  const [bugTypeId, setBugTypeId] = useState('');
  const [bugProblem, setBugProblem] = useState('');
  const lastBugs = (): { space?: string; typeId?: string; picture?: boolean } => { try { return JSON.parse(localStorage.getItem('replayable.batchBugs') || '{}') || {}; } catch { return {}; } };
  const tickBugs = (on: boolean) => {
    setAskBugs(on);
    if (!on || bugSpaces) return;
    setBugProblem('');
    jiraBugSpaces().then(list => { setBugSpaces(list); const last = lastBugs().space; setBugSpace(last && list.some(x => x.key === last) ? last : list.length === 1 ? list[0].key : ''); }, (e: any) => setBugProblem(e.message || 'Jira could not be asked'));
  };
  useEffect(() => {
    if (!bugSpace) return;
    let live = true; setBugTypes(null); setBugTypeId('');
    jiraBugTypes(bugSpace).then(t => {
      if (!live) return;
      const last = lastBugs();
      setBugTypes(t.types); setBugTypeId(last.space === bugSpace && last.typeId && t.types.some(x => x.id === last.typeId) ? last.typeId : t.bug || '');
    }, (e: any) => { if (live) setBugProblem(e.message || 'Jira could not be asked'); });
    return () => { live = false; };
  }, [bugSpace]);
  const bugsChosen = !askBugs || (!!bugSpace && !!bugTypeId);
  // The picture of the failed step goes with each bug unless the person last chose otherwise.
  const [bugPicture, setBugPicture] = useState(() => lastBugs().picture !== false);
  // Browser engines: every test of the batch runs once per engine picked. Chromium alone is
  // the ordinary batch.
  const [engines, setEngines] = useState<LocalEngine[]>([]);
  const [enginePick, setEnginePick] = useState<string[]>(['chromium']);
  const extraEngines = enginePick.some(e => e !== 'chromium');
  const noMobile = extraEngines && !!devices.find(d => d.id === device)?.playwright;
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  // Past batches arrive a page at a time, newest first (`next` = there are older ones);
  // search, filter and sort work on the ones loaded so far.
  const [next, setNext] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<BatchStatusFilter>('all');
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');

  async function load() {
    try {
      const [batchesData, tagsData, storiesData, envsData] = await Promise.all([
        listRunBatches(), fetchTags(), fetchStories(), fetchEnvironments(),
      ]);
      setBatches(batchesData.batches);
      setNext(batchesData.next ?? null);
      setTags(tagsData.tags);
      setStories(storiesData.stories);
      setEnvironments(envsData.environments);
    } catch (err: any) {
      setError(err.message || 'Failed to load batches');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    fetchDevices().then(d => { setDevices(d.devices); }).catch(() => {});
    fetchGridBrowsers().then(d => { setEngines(d.engines || []); }).catch(() => {});
  }, []);

  // What starting would do, asked while the form is filled in: how many tests will run, and why none can.
  // A Jira sprint or version is counted in its own list (Jira is read as this person).
  const [preview, setPreview] = useState<{ key: string; data: RunBatchPreview } | null>(null);
  const previewKey = matchBy === 'jira' || (matchBy !== 'all' && !chosen) ? '' : JSON.stringify([matchBy, chosen, selectedProjectIds, environmentId]);
  useEffect(() => {
    if (!previewKey) return;
    let live = true;
    const t = setTimeout(() => {
      previewRunBatch(matchBy === 'all' ? { all: true } : matchBy === 'tag' ? { tag: chosen } : { story: chosen }, selectedProjectIds, environmentId || null)
        .then(data => { if (live) setPreview({ key: previewKey, data }); }, () => { /* the start itself says what is wrong */ });
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [previewKey]);
  const counted = previewKey && preview?.key === previewKey ? preview.data : null;

  async function loadOlder() {
    if (!next || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await listRunBatches(next);
      setBatches(prev => [...prev, ...page.batches.filter(b => !prev.some(p => p.id === b.id))]);
      setNext(page.next ?? null);
    } catch (err: any) {
      setError(err.message || 'Failed to load older batches');
    } finally {
      setLoadingOlder(false);
    }
  }

  function toggleEngine(id: string) {
    setEnginePick(p => {
      const next = p.includes(id) ? p.filter(x => x !== id) : engines.map(e => e.id).filter(e => e === id || p.includes(e));
      return next.length ? next : p; // at least one engine
    });
  }

  function toggleProject(id: string) {
    setSelectedProjectIds(prev => prev.includes(id) ? prev.filter(p => p !== id) : [...prev, id]);
  }

  async function start() {
    if (blocked || submitting) return;
    const [kind, id] = chosen.split(':');
    setSubmitting(true);
    setStartError('');
    try {
      const made = await createRunBatch(
        matchBy === 'all' ? { all: true } : matchBy === 'tag' ? { tag: chosen } : matchBy === 'story' ? { story: chosen } : kind === 'version' ? { jiraVersion: id } : { jiraSprint: id },
        environmentId ? { id: environmentId } : null,
        selectedProjectIds,
        device,
        aiAnalysis,
        extraEngines || enginePick.length > 1 ? enginePick : undefined,
        askBugs && bugSpace && bugTypeId ? { space: bugSpace, typeId: bugTypeId, picture: bugPicture } : undefined
      );
      if (askBugs) { try { localStorage.setItem('replayable.batchBugs', JSON.stringify({ space: bugSpace, typeId: bugTypeId, picture: bugPicture })); } catch { /* not kept */ } }
      // Nothing could run after all (a test was changed meanwhile): say why here; the list below keeps it.
      if (made.status === 'failed' && made.queued.length === 0) {
        setStartError(made.failureReason || 'No test of this batch could run.');
        setPreview(null);
        await load();
        return;
      }
      navigate(`/batches/${made.batchId}`);
    } catch (err: any) {
      setStartError(err.message || 'The batch could not be started. Try again.');
    } finally {
      setSubmitting(false);
    }
  }

  function projectLabel(batch: RunBatchSummary) {
    if (!batch.project_ids || batch.project_ids.length === 0) return 'All projects';
    if (batch.project_names && batch.project_names.length > 0) return batch.project_names.join(', ');
    return `${batch.project_ids.length} project(s)`;
  }

  function matchLabel(batch: RunBatchSummary) {
    return `${batch.saved_batch_name ? (batch.tag ? `Tag: ${batch.tag} (run plan)` : `Run plan: ${batch.saved_batch_name}`) : batch.jira_scope ? jiraScopeLabel(batch.jira_scope) : batch.story ? `Story: ${batch.story}` : batch.tag ? `Tag: ${batch.tag}` : 'All tests'}${batch.triggered_by === 'rerun' ? (batch.saved_batch_name ? ' (again)' : ' (the failed ones again)') : ''}`;
  }

  const visibleBatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = batches.filter(b => (statusFilter === 'all' || (statusFilter === 'unchecked' ? checksNothing(b) : statusFilter === 'completed' ? b.status === 'completed' && !checksNothing(b) : b.status === statusFilter))
      && (!q || [b.tag, b.story, b.environment_name, !b.tag && !b.story && !b.jira_scope ? 'All tests' : '', ...(b.project_names || []), ...(b.jira_scope?.stories || [])].some(v => (v || '').toLowerCase().includes(q))));
    const time = (b: RunBatchSummary) => new Date(b.created_at).getTime() || 0;
    rows.sort((x, y) => sort === 'newest' ? time(y) - time(x) : time(x) - time(y));
    return rows;
  }, [batches, search, statusFilter, sort]);
  const paging = usePaging(visibleBatches, `${search}|${statusFilter}|${sort}`);

  // Why "Start batch" is greyed, in words beside it (never only on hover).
  const what = matchBy === 'tag' ? 'tag' : matchBy === 'story' ? 'story' : 'sprint or version';
  const blocked = matchBy !== 'all' && !chosen ? `Choose a ${what} first.`
    : counted?.reason ? counted.reason
    : noMobile ? 'Choose a desktop screen size to run in Firefox or Safari.'
    : !bugsChosen ? 'Choose the Jira space and the kind of issue for the bugs.' : '';
  const heading = 'text-sm font-semibold text-ink mb-1';
  const label = 'block text-xs font-medium text-muted mb-1';
  const chip = (on: boolean, locked = false) => `inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border ${locked ? 'opacity-60 cursor-not-allowed bg-raised text-muted border-line' : on ? 'cursor-pointer bg-brand-100 text-brand-700 border-brand-300' : 'cursor-pointer bg-raised text-muted border-line'}`;

  return (
    <Page width="narrow">
      <PageHeader title="Batches" meta="Run several tests together and get one result for all of them." />

      <RunPlans environments={environments} tags={tags} openId={openPlan} />

      <section aria-label="New batch" data-testid="batch-form" className="mb-8 p-4 border border-line rounded-md bg-card">
        <h2 className="text-sm font-semibold text-ink">New batch</h2>
        <p className="text-sm text-muted mt-1 mb-4" data-testid="batch-intro">Run several tests together. 1. Choose which tests. 2. Choose where they run.</p>

        <h3 className={heading}>1. Which tests</h3>
        <Segmented<MatchBy> value={matchBy} onChange={v => { setMatchBy(v); if (v === 'jira') chooseJira(); }} className="mb-2"
          options={[{ value: 'all', label: 'All tests of a project' }, { value: 'tag', label: 'By tag' }, { value: 'story', label: 'By story' }, ...(jiraOn ? [{ value: 'jira' as MatchBy, label: 'Jira sprint or version' }] : [])]} />
        <p className="text-xs text-muted mb-2" data-testid="batch-which-help">
          {matchBy === 'all' ? 'Every recorded test of the projects you choose below. No tag is needed.'
            : matchBy === 'tag' ? <>A tag is a label you put on tests, such as smoke. You add tags on a test's page.{tags.length === 0 && !loading && ' No test has a tag yet.'}</>
            : matchBy === 'story' ? <>A story is the ticket a test belongs to, such as SHOP-12. You link stories on a test's page.{stories.length === 0 && !loading && ' No test is linked to a story yet.'}</>
            : 'The tests linked to the stories of a sprint or version, as Jira shows them to you.'}
        </p>
        {matchBy !== 'all' && (
          <div className="mb-3 sm:max-w-sm">
            {matchBy === 'tag' ? (
              <Select value={tag} aria-label="Tag" onChange={e => setTag(e.target.value)} className="w-full text-sm">
                <option value="">Choose a tag…</option>
                {tags.map(t => <option key={t} value={t}>{t}</option>)}
              </Select>
            ) : matchBy === 'jira' ? (
              <Select value={jiraPick} aria-label="Jira sprint or version" disabled={!plans} onChange={e => setJiraPick(e.target.value)} className="w-full text-sm">
                <option value="">{plans ? 'Choose a sprint or version…' : plansProblem ? 'Jira could not be asked' : 'Asking Jira…'}</option>
                {!!plans?.sprints.length && (
                  <optgroup label="Sprints">
                    {plans.sprints.map(s => <option key={s.id} value={`sprint:${s.id}`}>{s.name}{s.state === 'active' ? ' (active)' : s.state === 'future' ? ' (next)' : ' (closed)'} · {s.tests} {s.tests === 1 ? 'test' : 'tests'}</option>)}
                  </optgroup>
                )}
                {!!plans?.versions.length && (
                  <optgroup label="Versions">
                    {plans.versions.map(v => <option key={v.id} value={`version:${v.id}`}>{v.name}{v.released ? ' (released)' : ''} · {v.tests} {v.tests === 1 ? 'test' : 'tests'}</option>)}
                  </optgroup>
                )}
              </Select>
            ) : (
              <Select value={story} aria-label="Story" onChange={e => setStory(e.target.value)} className="w-full text-sm">
                <option value="">Choose a story…</option>
                {stories.map(s => <option key={s} value={s}>{s}</option>)}
              </Select>
            )}
          </div>
        )}
        {matchBy === 'jira' && (
          <p className="text-xs text-muted mb-3" data-testid="batch-jira">
            {plansProblem || (plans && !plans.sprints.length && !plans.versions.length
              ? 'No story linked to a test here is in a sprint or version that Jira shows you.'
              : 'Runs the recorded tests linked to the stories of that sprint or version, in the projects chosen below.')}
            {plans?.partial && <> Only the first {plans.partial.asked} of {plans.partial.linked} linked stories were asked.</>}
            {plans?.notListed && <> The oldest {plans.notListed.sprints + plans.notListed.versions} sprints and versions are not listed.</>}
          </p>
        )}
        <div className="mb-3">
          <span className={label}>Projects (choose none for every project)</span>
          <div className="flex flex-wrap gap-1.5">
            {projects.map(p => (
              <button key={p.id} type="button" aria-pressed={selectedProjectIds.includes(p.id)} onClick={() => toggleProject(p.id)} className={chip(selectedProjectIds.includes(p.id))}>
                {p.name}
              </button>
            ))}
          </div>
        </div>
        {counted && !counted.reason && <p className="text-sm text-ink mb-4" data-testid="batch-count">{willRun(counted, enginePick.length)}</p>}
        {matchBy === 'tag' && counted?.runPlan && (
          <p className="text-xs text-muted -mt-3 mb-4" data-testid="batch-run-plan">
            {extraEngines || enginePick.length > 1
              ? <>This tag has a run plan, but in other or several browsers at once its groups and left-out steps are not used: every test runs on its own.</>
              : <>Runs by the tag's run plan: {counted.runPlan.groups} {counted.runPlan.groups === 1 ? 'group' : 'groups'} in order, the other tests side by side, steps left out as set. <button type="button" className="underline" onClick={() => { setOpenPlan({ id: counted.runPlan!.id }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Open the plan</button></>}
          </p>
        )}
        {counted?.reason && (
          <Callout tone="warning" className="mb-4"><span data-testid="batch-count">{counted.reason}</span>{counted.matched === 0 && matchBy === 'all' && <> <Link to="/projects" className="underline">Record a test first</Link>.</>}</Callout>
        )}

        <h3 className={`${heading} mt-1`}>2. Where they run</h3>
        <div className="grid sm:grid-cols-2 gap-3 mb-3">
          <Field label="Environment" hint="The website address the tests open, such as Staging. As recorded: each test opens the address it was recorded on, or its own environment when it has one.">
            <Select value={environmentId} onChange={e => setEnvironmentId(e.target.value)} className="w-full text-sm">
              <option value="">As recorded</option>
              {environments.map(env => <option key={env.id} value={env.id}>{env.name}</option>)}
            </Select>
          </Field>
          <Field label={DEVICE_LABEL} hint="As recorded: each test runs at the screen size it was recorded at (a test with no recorded size runs at Desktop, 1920 × 1080). Or choose one device or size for every test.">
            <Select value={device} onChange={e => setDevice(e.target.value)} className="w-full text-sm">
              <option value="">{EACH_AS_RECORDED}</option>
              {devices.map(d => <option key={d.id} value={d.id} disabled={extraEngines && !!d.playwright}>{deviceChoice(d)}</option>)}
            </Select>
          </Field>
        </div>
        {!loading && (
          <p className="text-xs text-muted -mt-1 mb-3" data-testid="batch-environments-link">
            {environments.length === 0 ? <>This workspace has no environment yet, so the tests run as recorded. To run them on another address, <Link to="/environments" className="underline">create an environment</Link>.</>
              : <>You create and change environments under <Link to="/environments" className="underline">Environments</Link>.</>}
          </p>
        )}
        {engines.length > 0 && (
          <div className="mb-3">
            <span className={label}>Browser (every test runs once in each one you tick)</span>
            <div className="flex flex-wrap gap-1.5">
              {engines.map(e => (
                <label key={e.id} className={chip(enginePick.includes(e.id))}>
                  <input type="checkbox" checked={enginePick.includes(e.id)} onChange={() => toggleEngine(e.id)} /> {engineName(e.id) || e.label}
                </label>
              ))}
            </div>
            {extraEngines && <p className="text-xs text-muted mt-1.5">Firefox and Safari run on a computer of yours that is online and already has them (desktop app 1.1.7 or later: Where tests run, then Browsers on this computer), otherwise in the cloud. Checks on what the page sent and received are made in Chrome only. Phones and tablets need Chrome.</p>}
            {extraEngines && <p className="text-[11px] text-subtle mt-1" data-testid="engine-small-print">{ENGINE_SMALL_PRINT}</p>}
          </div>
        )}
        <label className="flex items-start gap-2 text-sm text-ink mb-3 cursor-pointer">
          <input type="checkbox" className="mt-0.5" checked={aiAnalysis} onChange={e => setAiAnalysis(e.target.checked)} />
          <span>AI summary for every run of this batch<span className="block text-xs text-muted">Failed runs are explained and grouped by cause on the batch page; passing runs get a note of what they covered. It uses an AI key of your own (a Claude, OpenAI or Gemini key), which you add in Settings under AI. Without this, each test follows its own setting.</span></span>
        </label>
        {jira?.site && (
          <div className="mb-3" data-testid="batch-jira-bugs">
            <label className={`flex items-start gap-2 text-sm text-ink ${jiraOn ? 'cursor-pointer' : 'opacity-60'}`}>
              <input type="checkbox" className="mt-0.5" disabled={!jiraOn} checked={askBugs} onChange={e => tickBugs(e.target.checked)} />
              <span>Create a Jira bug for each failed test<span className="block text-xs text-muted">
                {!jiraOn ? <>Connect your Jira account in Settings first: the bugs are made as you.</>
                  : <>Made as you, related to the test's stories and linked to the run. Not for a test the site refused or that checked nothing; tests failing the same way get one bug, and a failure whose earlier bug is still open in Jira gets none. At most 10 from one batch. What was typed into the site is left out. Only for this batch.</>}
              </span></span>
            </label>
            {askBugs && (
              <div className="flex flex-col sm:flex-row gap-2 mt-2 ml-6">
                <Select aria-label="Jira space for the bugs" value={bugSpace} disabled={!bugSpaces} onChange={e => setBugSpace(e.target.value)} className="flex-1 text-sm">
                  <option value="" disabled>{bugSpaces ? 'Choose a space' : 'Asking Jira…'}</option>
                  {bugSpaces?.map(x => <option key={x.key} value={x.key}>{x.key} · {x.name}</option>)}
                </Select>
                <Select aria-label="Kind of issue for the bugs" value={bugTypeId} disabled={!bugTypes} onChange={e => setBugTypeId(e.target.value)} className="flex-1 text-sm">
                  {!bugTypes ? <option value="">{bugSpace ? 'Asking Jira…' : 'Choose a space first'}</option> : <option value="" disabled>Choose a kind</option>}
                  {bugTypes?.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </Select>
              </div>
            )}
            {askBugs && (
              <label className="flex items-start gap-2 text-sm text-ink mt-2 ml-6 cursor-pointer">
                <input type="checkbox" className="mt-0.5" checked={bugPicture} onChange={e => setBugPicture(e.target.checked)} data-testid="batch-jira-bug-picture" />
                <span>Add the screenshot of the step that failed<span className="block text-xs text-muted">It shows the page as the test saw it, with whatever was on it. Only when Replayable keeps it online: a computer set to keep its screenshots sends none.</span></span>
              </label>
            )}
            {askBugs && bugProblem && <p className="text-xs text-danger-fg mt-1 ml-6">{bugProblem}</p>}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button onClick={start} disabled={submitting || !!blocked}>{submitting ? 'Starting…' : 'Start batch'}</Button>
          {!submitting && blocked && <span className="text-sm text-muted" data-testid="batch-blocked" role="status">{blocked}</span>}
        </div>
        {startError && <Callout tone="danger" className="mt-3"><span data-testid="batch-start-error" role="alert">{startError}</span></Callout>}
        {/* Where a batch runs is the platform's choice, test by test (lib/runRoute.ts). */}
        <p className="text-xs text-muted mt-3" data-testid="batch-where">Replayable shares the tests out: your own computer takes them first, then teammates' computers that are free, and our cloud takes the ones no computer gets to within a few seconds.</p>
      </section>

      {error && <div className="text-danger-fg text-sm mb-4">{error}</div>}

      {loading ? (
        <div className="text-sm text-subtle">Loading…</div>
      ) : batches.length === 0 ? (
        <p className="text-sm text-muted">No batches yet. Start one above.</p>
      ) : (
        <>
          <h2 className="text-sm font-semibold text-ink mb-3">Past batches</h2>
          <ListToolbar search={search} onSearch={setSearch} placeholder="Search by tag, story, project or environment">
            <Select value={statusFilter} onChange={e => setStatusFilter(e.target.value as BatchStatusFilter)} aria-label="Filter by status" className="w-52">
              <option value="all">All statuses</option>
              <option value="running">Running</option>
              <option value="completed">Passed</option>
              {(statusFilter === 'unchecked' || batches.some(checksNothing)) && <option value="unchecked">Some tests check nothing</option>}
              <option value="failed">Failed</option>
            </Select>
            <Select value={sort} onChange={e => setSort(e.target.value as 'newest' | 'oldest')} aria-label="Sort batches" className="w-40">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </Select>
          </ListToolbar>
          <Table>
            <THead>
              <tr>
                <TH>Selection</TH>
                <TH>Environment</TH>
                <TH>Projects</TH>
                <TH>Status</TH>
                <TH>Started</TH>
                <TH></TH>
              </tr>
            </THead>
            <tbody>
              {paging.rows.map(b => (
                <TR key={b.id}>
                  <TD>{matchLabel(b)}</TD>
                  <TD className="text-muted">{b.environment_name}</TD>
                  <TD className="text-muted">{projectLabel(b)}</TD>
                  <TD className="max-w-xs">
                    {/* A batch that started no run did not fail a test: it says why it did not run. */}
                    {b.status === 'failed' && b.failure_reason
                      ? <><StatusBadge status="not-run" label="Did not run" /><span className="block text-xs text-muted mt-1 whitespace-normal" data-testid="batch-reason">{b.failure_reason}</span></>
                      : checksNothing(b)
                      ? <span className="block text-xs font-medium text-warning-fg whitespace-normal" data-testid="batch-row-verdict" title="A test without a check passes whenever its steps can be done, even when the page is wrong.">{b.verdict_line}</span>
                      : <><StatusBadge status={b.status === 'completed' && (b.known_issue_count ?? 0) > 0 ? 'warned' : b.status} label={b.status === 'completed' && (b.known_issue_count ?? 0) > 0 ? 'Passed with a known issue' : undefined} />{b.verdict_line && <span className="block text-xs text-muted mt-1 whitespace-normal" data-testid="batch-row-verdict">{b.verdict_line}</span>}</>}
                  </TD>
                  <TD className="text-muted whitespace-nowrap"><DateTime value={b.created_at} /></TD>
                  <TD align="right"><Link to={`/batches/${b.id}`} className="text-brand-600 hover:underline whitespace-nowrap" aria-label={`View batch ${matchLabel(b)}`}>View →</Link></TD>
                </TR>
              ))}
            </tbody>
          </Table>
          {visibleBatches.length === 0 && <p className="text-sm text-muted text-center py-8">No batches match the search and filter.</p>}
          <Pager paging={paging} noun="batches" />
          {next && (
            <div className="flex flex-wrap items-center gap-3 mt-3 text-xs text-muted">
              <Button size="sm" variant="secondary" disabled={loadingOlder} onClick={loadOlder}>{loadingOlder ? 'Loading…' : 'Older'}</Button>
              <span>Showing the newest {batches.length} batches. Search and filters look at these; Older loads the next ones.</span>
            </div>
          )}
        </>
      )}
    </Page>
  );
}
