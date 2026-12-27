import { useAuth } from '../context/AuthContext';
import { cleanTag } from '../lib/tags';
// The tests of one project (the route and the API still say "sessions"). Rich rows: what
// the test is, its recent runs as a strip of dots, and its actions on hover.
import { useState, useEffect, useMemo, useRef } from 'react';
import { useParams, useNavigate, Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { fetchSessions, fetchRuns, deleteSession, usedByWarning, triggerRun, patchSession, fetchSession, copySteps } from '../lib/api';
import { copyName, sharedNames } from '../lib/testNames';
import { stuckSaying, firstStuck } from '../lib/stuckRun';
import { useDesktopStatus } from '../lib/desktop';
import { EXTENSION_INSTALL_URL } from '../lib/links';
import { MergeSessionDrawer } from '../components/MergeSessionDrawer';
import { deviceLabel } from '../components/DeviceBadge';
import { runScreen } from '../lib/screenWords';
import {
  Trash2, GitMerge, Scissors, GitBranch, Play, Tag, Layers, ExternalLink, Search, MoreHorizontal,
  ArrowUpRight, Copy, CircleCheck, CircleAlert, CircleX, CircleDashed, FileCode2, Plus, Sparkles, Chrome, X, ListChecks, Monitor, Smartphone, Tablet, CircleStop
} from 'lucide-react';
import type { Session } from '../types';
import { useConfirm } from '../ui/confirm';
import { DateTime } from '../ui/format';
import { countsAsPassed, passedWithoutChecks, NO_CHECKS, NO_CHECKS_WHY } from '../lib/passRate';
import { usePageTitle, Button, IconButton, Input, Select, Badge, Card, Pager, usePaging, Segmented, runLabel, runWhy, shownRunStatus, PASSED_WITH_WARNINGS, NOTHING_CHECKED, NOTHING_CHECKED_WHY, KNOWN_FAULT, cx } from '../ui';
import { RunHistory, Menu, MenuItem, MenuDivider, type HistoryRun } from '../ui/TestsKit';
import { toastError } from '../lib/planToast';

type StatusFilter = 'all' | 'failing' | 'passing' | 'never' | 'stopped' | 'live' | 'helpers';
type Sort = 'newest' | 'oldest' | 'name' | 'recent-run';

interface ProjectRun extends HistoryRun { session_id: string; device_profile?: string | null }

// `latest`: its newest run. A test that has no result because that run was stopped is not called "Not run yet".
const onlyStopped = (s: Session, latest?: ProjectRun) => !s.last_run && !!latest?.stopped_at;
function matchesStatus(s: Session, f: StatusFilter, latest?: ProjectRun) {
  // Helpers are listed apart, on their own tab: they run at the start of other tests.
  if (f === 'helpers') return !!s.is_helper;
  if (s.is_helper) return false;
  switch (f) {
    case 'failing': return s.last_run?.status === 'failed' && !s.last_run.outdated;
    case 'passing': return s.last_run?.status === 'completed' && !s.last_run.no_checks && !s.last_run.known_fault && !s.last_run.outdated;
    // Steps that other tests start with are no test of their own to run.
    case 'never': return (!s.last_run || !!s.last_run.outdated) && s.status === 'completed' && !s.shared_steps && !onlyStopped(s, latest);
    case 'stopped': return onlyStopped(s, latest);
    case 'live': return s.status === 'recording' || s.status === 'paused';
    default: return true;
  }
}

// A recording that was started and has captured nothing: an empty test, whatever its status says.
const noSteps = (s: Session) => s.status !== 'completed' && !s.action_count;
const NO_STEPS_WHY = 'Nothing was recorded for this test yet. Open your site, click the Replayable icon and press Record this site; or delete this test.';
const RECORDING_WHY = 'The recording of this test was not stopped yet. Press Stop in the recorder to finish it; then it can run.';

// The big state icon at the start of a row: recording beats the last result.
function RowState({ s, latest }: { s: Session; latest?: ProjectRun }) {
  // A test without a step is not "being recorded": nothing was captured for it (yet).
  if (noSteps(s)) return <CircleDashed className="w-5 h-5 shrink-0 text-subtle" aria-label="No steps yet" />;
  if (s.status === 'recording') return <span className="grid place-items-center w-5 h-5 shrink-0" title="Recording: not stopped yet"><span className="w-2.5 h-2.5 rounded-full bg-recording animate-pulse ring-4 ring-danger-bg" /></span>;
  if (s.status === 'paused') return <span className="grid place-items-center w-5 h-5 shrink-0" title="Recording paused"><span className="w-2.5 h-2.5 rounded-full bg-warning-solid ring-4 ring-warning-bg" /></span>;
  if (latest && (latest.status === 'running' || latest.status === 'queued')) return <span className="grid place-items-center w-5 h-5 shrink-0" title={latest.status === 'running' ? 'Running now' : 'Queued'}><span className="w-2.5 h-2.5 rounded-full bg-info-solid animate-pulse ring-4 ring-info-bg" /></span>;
  if (s.last_run?.outdated) return <CircleDashed className="w-5 h-5 shrink-0 text-subtle" aria-label="Not run since it was changed" />;
  if (s.last_run?.status === 'failed') return <CircleX className="w-5 h-5 shrink-0 text-danger-fg" aria-label="Last run failed" />;
  if (s.last_run?.status === 'completed' && s.last_run.known_fault) return <CircleAlert className="w-5 h-5 shrink-0 text-warning-fg" aria-label={`${KNOWN_FAULT} in the last run`} />;
  if (s.last_run?.status === 'completed' && (s.last_run.no_checks || passedWithoutChecks(s.last_run))) return <CircleAlert className="w-5 h-5 shrink-0 text-warning-fg" aria-label={`${NOTHING_CHECKED} in the last run`} />;
  if (s.last_run?.status === 'completed' && (s.last_run.warned_count ?? 0) > 0) return <CircleAlert className="w-5 h-5 shrink-0 text-warning-fg" aria-label={`${PASSED_WITH_WARNINGS}: the last run`} />;
  if (s.last_run?.status === 'completed') return <CircleCheck className="w-5 h-5 shrink-0 text-success-fg" aria-label="Last run passed" />;
  if (onlyStopped(s, latest)) return <CircleStop className="w-5 h-5 shrink-0 text-muted" aria-label="Stopped before it finished" />;
  return <CircleDashed className="w-5 h-5 shrink-0 text-subtle" aria-label="Not run yet" />;
}

function DeviceIcon({ id }: { id?: string | null }) {
  const Icon = id?.startsWith('ipad') ? Tablet : id && id !== 'desktop' && id !== 'laptop' ? Smartphone : Monitor;
  return <Icon className="w-3.5 h-3.5" aria-hidden />;
}

function EmptyTests({ projectId }: { projectId?: string }) {
  return (
    <Card className="overflow-hidden">
      <div className="px-6 pt-10 pb-6 text-center border-b border-line bg-raised/40">
        <div className="mx-auto mb-4 grid place-items-center w-12 h-12 rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100"><ListChecks className="w-6 h-6" aria-hidden /></div>
        <h2 className="text-lg font-semibold text-ink">Your first test is one recording away</h2>
        <p className="mt-1 text-sm text-muted max-w-lg mx-auto">A test is a list of steps replayed in a real browser, with checks that fail when the page breaks. Record one by using your site, describe it and let Ask Replayable build it, or bring the tests you have in code.</p>
      </div>
      <div className="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-line">
        <div className="p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-ink"><Chrome className="w-4 h-4 text-brand-600" aria-hidden /> Record in your browser</div>
          <ol className="mt-4 space-y-3">
            {['Press Add to Chrome below: it adds the Replayable Recorder, a small free add-on.', 'Open the site you test, click the Replayable icon, pick this project and press Record this site.', 'Use the site as a customer would, add checks, then press Stop. The test shows up here.'].map((t, i) => (
              <li key={i} className="flex gap-3 text-sm text-muted">
                <span className="grid place-items-center w-6 h-6 shrink-0 rounded-full bg-brand-50 text-brand-700 text-xs font-semibold ring-1 ring-brand-100">{i + 1}</span>
                <span className="pt-0.5">{t}</span>
              </li>
            ))}
          </ol>
          <a href={EXTENSION_INSTALL_URL} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md bg-brand-600 text-white text-sm font-medium hover:bg-brand-hover qa-btn-primary">
            Add to Chrome <ExternalLink className="w-3.5 h-3.5" aria-hidden />
          </a>
        </div>
        <div className="p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-ink"><Sparkles className="w-4 h-4 text-brand-600" aria-hidden /> Describe it to Ask Replayable</div>
          <p className="mt-4 text-sm text-muted">Write what a person would do and what they should see. Ask Replayable opens your site, works out the steps and saves them as a test you can edit.</p>
          <div className="mt-3 rounded-lg border border-line bg-raised/60 px-3 py-2.5 text-sm text-ink">
            <span className="text-subtle">For example: </span>sign in as a returning customer, add a product to the cart and check that the total updates.
          </div>
          <Link to="/agent" className="mt-5 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md border border-line bg-card text-ink text-sm font-medium hover:bg-raised shadow-sm">
            <Sparkles className="w-4 h-4" aria-hidden /> Open Ask Replayable
          </Link>
        </div>
      </div>
      <div className="border-t border-line px-6 py-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
        <FileCode2 className="w-4 h-4 text-brand-600 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 basis-72">Already have tests in Playwright, Selenium, Cypress or another framework? Your coding agent can bring them over.</span>
        <Link to={`/from-code?project=${projectId}`} className="font-medium text-brand-700 hover:underline">Bring tests from code</Link>
      </div>
    </Card>
  );
}

const storiesOf = (s: { stories?: string[] }) => s.stories || [];

// One way to start a test, with a line saying what happens.
function NewTestWay({ icon, to, title, hint }: { icon: React.ReactNode; to: string; title: string; hint: string }) {
  return (
    <Link role="menuitem" to={to} className="flex items-start gap-2.5 px-3 py-2 hover:bg-raised [&>svg]:w-4 [&>svg]:h-4 [&>svg]:shrink-0 [&>svg]:mt-0.5 [&>svg]:text-brand-600">
      {icon}
      <span className="min-w-0"><span className="block text-sm font-medium text-ink">{title}</span><span className="block text-xs text-muted">{hint}</span></span>
    </Link>
  );
}

export function Sessions() {
  usePageTitle('Tests');
  const confirm = useConfirm();
  const desktopStatus = useDesktopStatus();
  const { projectId } = useParams();
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [runs, setRuns] = useState<ProjectRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showMerge, setShowMerge] = useState(false);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  // In the address, so it is still set after a test was opened and Back was pressed.
  const [params, setParams] = useSearchParams();
  const tagFilter = params.get('filter') || '';
  const setTagFilter = (v: string) => setParams(p => { const n = new URLSearchParams(p); if (v) n.set('filter', v); else n.delete('filter'); return n; }, { replace: true });
  const { viewOnly } = useAuth();
  const [sort, setSort] = useState<Sort>('newest');
  const [busy, setBusy] = useState(false);
  const [tagOpen, setTagOpen] = useState(false);
  const [tag, setTag] = useState('');
  const [startingId, setStartingId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  function load() {
    if (!projectId) return Promise.resolve();
    // The runs only add the history strip: the list still shows when they cannot be read.
    fetchRuns(projectId).then(d => setRuns(d.runs || [])).catch(() => {});
    return fetchSessions(projectId).then(data => setSessions(data.sessions)).catch(err => toast.error(err.message || 'Could not load the tests'));
  }
  useEffect(() => {
    setLoading(true);
    setSelected(new Set());
    load().finally(() => setLoading(false));
  }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  // "/" jumps to the search box, as in most list tools.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key !== '/' || e.metaKey || e.ctrlKey || t.closest('input, textarea, select, [contenteditable="true"]')) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Each test's runs, newest first (the API already orders them by start).
  const runsBySession = useMemo(() => {
    const m = new Map<string, ProjectRun[]>();
    for (const r of runs) { const list = m.get(r.session_id); if (list) list.push(r); else m.set(r.session_id, [r]); }
    return m;
  }, [runs]);

  const allTags = useMemo(() => {
    const tags = new Set<string>(); const stories = new Set<string>();
    for (const s of sessions) { (s.tags || []).forEach(t => tags.add(t)); storiesOf(s).forEach(t => stories.add(t)); }
    return { tags: [...tags].sort(), stories: [...stories].sort() };
  }, [sessions]);

  const counts = useMemo(() => ({
    all: sessions.filter(s => !s.shared_steps && !s.is_helper).length,
    helpers: sessions.filter(s => s.is_helper).length,
    failing: sessions.filter(s => matchesStatus(s, 'failing')).length,
    passing: sessions.filter(s => matchesStatus(s, 'passing')).length,
    never: sessions.filter(s => matchesStatus(s, 'never', runsBySession.get(s.id)?.[0])).length,
    stopped: sessions.filter(s => matchesStatus(s, 'stopped', runsBySession.get(s.id)?.[0])).length,
    live: sessions.filter(s => matchesStatus(s, 'live')).length,
  }), [sessions, runsBySession]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const [kind, value] = tagFilter ? [tagFilter.slice(0, tagFilter.indexOf(':')), tagFilter.slice(tagFilter.indexOf(':') + 1)] : ['', ''];
    const rows = sessions.filter(s => {
      if (q && !(s.title || '').toLowerCase().includes(q) && !(s.tags || []).some(t => t.toLowerCase().includes(q)) && !(s.test_case_key || '').toLowerCase().includes(q) && !storiesOf(s).some(t => t.toLowerCase().includes(q))) return false;
      if (kind === 'tag' && !(s.tags || []).includes(value)) return false;
      if (kind === 'story' && !storiesOf(s).includes(value)) return false;
      return matchesStatus(s, status, runsBySession.get(s.id)?.[0]);
    });
    const time = (s: Session) => new Date(s.created_at).getTime() || 0;
    const ran = (s: Session) => new Date(runsBySession.get(s.id)?.[0]?.started_at || s.last_run?.at || 0).getTime() || 0;
    if (sort === 'name') rows.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    else if (sort === 'recent-run') rows.sort((a, b) => ran(b) - ran(a));
    else rows.sort((a, b) => sort === 'newest' ? time(b) - time(a) : time(a) - time(b));
    return rows;
  }, [sessions, search, status, sort, tagFilter, runsBySession]);
  const paging = usePaging(visible, `${projectId}|${search}|${status}|${sort}|${tagFilter}`);

  const selectedSessions = sessions.filter(s => selected.has(s.id));
  const selectedReady = selectedSessions.filter(s => s.status === 'completed');
  const canMerge = selectedReady.length >= 2 && selectedReady.length === selectedSessions.length;
  const notRunnable = selectedSessions.length - selectedReady.length;
  const twins = useMemo(() => sharedNames(sessions.filter(s => !s.shared_steps)), [sessions]);
  const pageIds = paging.rows.map(s => s.id);
  const allOnPage = pageIds.length > 0 && pageIds.every(id => selected.has(id));
  const filtered = !!(search.trim() || tagFilter || status !== 'all');

  function toggleSelect(id: string) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function togglePage() {
    setSelected(prev => {
      const next = new Set(prev);
      for (const id of pageIds) { if (allOnPage) next.delete(id); else next.add(id); }
      return next;
    });
  }

  async function handleDelete(id: string, title: string) {
    const uses = await usedByWarning([id]);
    if (!(await confirm({ title: `Delete "${title}"?`, message: `Its runs and results will be deleted too. This cannot be undone.${uses}`, confirmLabel: 'Delete test', danger: true }))) return;
    try {
      await deleteSession(id);
      setSessions(prev => prev.filter(s => s.id !== id));
      setSelected(prev => { const next = new Set(prev); next.delete(id); return next; });
      toast.success('Test deleted');
      window.dispatchEvent(new Event('qa:tests-changed'));
    } catch (err: any) {
      toast.error(err.message || 'Could not delete the test');
    }
  }

  // A copy of a test in the same project: every step, design and spacing checks too, with its recorded
  // secrets, accepted screenshots, what fails a step and the retries (the copy route), then its tags and environment. Named so that no two tests share a name.
  async function handleDuplicate(s: Session) {
    setBusy(true);
    try {
      const { actions } = await fetchSession(s.id);
      const ids = actions.map((a: any) => a.id);
      if (ids.length === 0) { toast.error('This test has no steps to copy'); return; }
      const title = copyName(s.title, sessions.map(x => x.title));
      const made = await copySteps(s.id, ids, { mode: 'new', projectId: s.project_id, title });
      if ((s.tags || []).length || s.default_environment_id) await patchSession(made.session.id, { tags: s.tags || [], default_environment_id: s.default_environment_id || null }).catch(() => {});
      toast.success(`Copied as “${title}”`, { description: 'The copy has the same steps and starts with no runs. The runs so far, and the links to a test case or a story, stay with the first test.', action: { label: 'Open the copy', onClick: () => navigate(`/tests/${made.session.id}`) } });
      await load();
      window.dispatchEvent(new Event('qa:tests-changed'));
    } catch (err: any) {
      toast.error(err.message || 'Could not copy the test');
    } finally { setBusy(false); }
  }

  // One test, started with its own defaults; the results page shows it as it runs.
  async function handleRunOne(s: Session) {
    setStartingId(s.id);
    try {
      // Nothing can take it now: the test's page says why, and what to do, in its run window.
      if (await stuckSaying(s.id, desktopStatus ? desktopStatus.worker : null)) { navigate(`/tests/${s.id}?run=1`); return; }
      const data = await triggerRun(s.id);
      // A test with a dataset of its own runs once per row: the page of all its rows.
      navigate(data.matrixId ? `/runs/matrix/${data.matrixId}` : `/runs/${data.run.id}/results`);
    } catch (err: any) {
      toastError(err, 'Could not start the run', { duration: 8000 });
    } finally {
      setStartingId(null);
    }
  }

  async function handleBulkRun() {
    if (selectedReady.length === 0) return;
    setBusy(true);
    const stuck = await firstStuck(selectedReady, desktopStatus ? desktopStatus.worker : null);
    if (stuck && !(await confirm({ title: `Run ${selectedReady.length === 1 ? 'this test' : `these ${selectedReady.length} tests`} now?`, message: `“${stuck.test.title}” cannot run yet. ${stuck.saying.detail} Started now, it waits until then.`, confirmLabel: selectedReady.length === 1 ? 'Start anyway' : `Start all ${selectedReady.length} anyway` }))) { setBusy(false); return; }
    const results = await Promise.allSettled(selectedReady.map(s => triggerRun(s.id)));
    setBusy(false);
    const started = results.filter(r => r.status === 'fulfilled').length;
    const refused = results.find(r => r.status === 'rejected') as PromiseRejectedResult | undefined;
    const skipped = selectedSessions.length - selectedReady.length;
    if (started > 0) {
      toast.success(`${started} ${started === 1 ? 'run' : 'runs'} started`, {
        description: skipped > 0 ? `${skipped} not started: still being recorded, or no steps yet.` : undefined,
        action: { label: 'See runs', onClick: () => navigate(`/projects/${projectId}/runs`) },
      });
      setSelected(new Set());
    }
    if (refused) toast.error(`${results.length - started} could not be started`, { description: refused.reason?.message, duration: 8000 });
  }

  async function handleBulkTag(e: React.FormEvent) {
    e.preventDefault();
    const value = cleanTag(tag);
    if (!value || selectedSessions.length === 0) return;
    setBusy(true);
    const results = await Promise.allSettled(selectedSessions.map(s => (s.tags || []).includes(value) ? Promise.resolve(null) : patchSession(s.id, { tags: [...(s.tags || []), value] })));
    setBusy(false);
    const failed = results.filter(r => r.status === 'rejected').length;
    if (failed) toast.error(`The tag could not be added to ${failed} ${failed === 1 ? 'test' : 'tests'}`);
    else toast.success(`Tag "${value}" added to ${selectedSessions.length} ${selectedSessions.length === 1 ? 'test' : 'tests'}`);
    setTag(''); setTagOpen(false);
    await load();
  }

  async function handleBulkDelete() {
    const n = selectedSessions.length;
    if (n === 0) return;
    const uses = await usedByWarning(selectedSessions.map(s => s.id));
    if (!(await confirm({ title: `Delete ${n} ${n === 1 ? 'test' : 'tests'}?`, message: `Their runs and results will be deleted too. This cannot be undone.${uses}`, confirmLabel: n === 1 ? 'Delete test' : `Delete ${n} tests`, danger: true }))) return;
    setBusy(true);
    const ids = selectedSessions.map(s => s.id);
    const results = await Promise.allSettled(ids.map(id => deleteSession(id, { bulk: ids.length > 1 })));
    setBusy(false);
    const gone = new Set(ids.filter((_, i) => results[i].status === 'fulfilled'));
    setSessions(prev => prev.filter(s => !gone.has(s.id)));
    setSelected(prev => new Set([...prev].filter(id => !gone.has(id))));
    if (gone.size < n) toast.error(`${n - gone.size} could not be deleted`);
    if (gone.size > 0) window.dispatchEvent(new Event('qa:tests-changed'));
    if (gone.size > 0) toast.success(`${gone.size} ${gone.size === 1 ? 'test' : 'tests'} deleted`);
  }

  if (loading) {
    return (
      <div className="space-y-2" aria-busy="true" aria-label="Loading tests">
        <div className="h-9 w-full max-w-md rounded-md bg-raised animate-pulse" />
        {[0, 1, 2, 3].map(i => <div key={i} className="h-16 rounded-lg bg-raised animate-pulse" />)}
      </div>
    );
  }

  const newTestMenu = viewOnly ? null : (
    <Menu label="New test" align="right" width="w-80"
      buttonClassName="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-line bg-card text-sm font-medium text-ink shadow-sm hover:bg-raised focus-visible:ring-2 focus-visible:ring-brand-300"
      trigger={<><Plus className="w-4 h-4 text-muted" aria-hidden /> New test</>}>
      {/* A test is not typed in here: it starts as a recording of your own clicks, a description, or code you have. */}
      <p className="px-3 pt-1.5 pb-2 text-xs text-muted border-b border-line mb-1">A test starts in one of three ways. There is no empty test to fill in by hand: steps are added to a test once it exists.</p>
      <NewTestWay icon={<Chrome />} to="/welcome?step=record" title="Record it in your browser" hint="Use your site once with the Replayable Recorder; every click and typed word becomes a step." />
      <NewTestWay icon={<Sparkles />} to="/agent" title="Describe it to Ask Replayable" hint="Write what a customer does and should see; the assistant builds the steps." />
      <NewTestWay icon={<FileCode2 />} to={`/from-code?project=${projectId}`} title="Bring tests from code" hint="For tests you already have in Playwright, Selenium or Cypress." />
    </Menu>
  );

  return (
    <div className="pb-24">
      {showMerge && canMerge && (
        <MergeSessionDrawer
          sessions={selectedReady}
          onClose={() => { setShowMerge(false); setSelected(new Set()); }}
        />
      )}

      {sessions.length === 0 ? (
        <>
          <div className="flex items-center justify-between gap-3 mb-4">
            <h1 className="text-base font-semibold text-ink">Tests</h1>
            {newTestMenu}
          </div>
          <EmptyTests projectId={projectId} />
        </>
      ) : (
        <>
          {/* Toolbar: search and the one primary action, then the filters. */}
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-subtle pointer-events-none" aria-hidden />
              <input ref={searchRef} type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search tests and tags" aria-label="Search tests and tags"
                className="w-full h-9 pl-9 pr-9 text-sm bg-card text-ink border border-line-strong rounded-md shadow-sm placeholder:text-subtle transition-[border-color,box-shadow] duration-150 focus:outline-none focus:border-brand-500 focus:ring-[3px] focus:ring-brand-glow" />
              <kbd className="hidden sm:block absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-subtle border border-line rounded px-1.5 leading-4 pointer-events-none">/</kbd>
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <Link to="/batches" className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-line bg-card text-sm font-medium text-ink hover:bg-raised shadow-sm" title="Run several tests together: all tests of a project, or the ones that share a tag or a story"><Layers className="w-4 h-4 text-muted" aria-hidden /> <span className="hidden sm:inline">Run a batch</span><span className="sm:hidden">Batch</span></Link>
              {newTestMenu}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 mb-3">
            <div className="max-w-full overflow-x-auto">
              <Segmented<StatusFilter> value={status} onChange={setStatus} options={[
                { value: 'all', label: <span className="whitespace-nowrap">All <span className="text-subtle tabular-nums">{counts.all}</span></span> },
                { value: 'failing', label: <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full bg-danger-solid" aria-hidden />Last run failed <span className="text-subtle tabular-nums">{counts.failing}</span></span> },
                { value: 'passing', label: <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full bg-success-solid" aria-hidden />Last run passed <span className="text-subtle tabular-nums">{counts.passing}</span></span> },
                { value: 'never', label: <span className="whitespace-nowrap">Not run yet <span className="text-subtle tabular-nums">{counts.never}</span></span> },
                ...(counts.stopped > 0 || status === 'stopped' ? [{ value: 'stopped' as StatusFilter, label: <span className="whitespace-nowrap" title="Their only runs were stopped before they finished">Stopped, no result <span className="text-subtle tabular-nums">{counts.stopped}</span></span> }] : []),
                ...(counts.helpers > 0 || status === 'helpers' ? [{ value: 'helpers' as StatusFilter, label: <span className="whitespace-nowrap" title="Tests made to be reused at the start of other tests: signing in, making a user">Helpers <span className="text-subtle tabular-nums">{counts.helpers}</span></span> }] : []),
                { value: 'live', label: <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><span className={cx('w-1.5 h-1.5 rounded-full bg-recording', counts.live > 0 && 'animate-pulse')} aria-hidden /><span title="Tests whose recording was started and not stopped yet, or that have no steps yet. Press Stop in the recorder to finish one; then it can run.">Recording not finished</span> <span className="text-subtle tabular-nums">{counts.live}</span></span> },
              ]} />
            </div>
            {(allTags.tags.length > 0 || allTags.stories.length > 0) && (
              <Select value={tagFilter} onChange={e => setTagFilter(e.target.value)} aria-label="Filter by tag or story" className="w-44">
                <option value="">All tags and stories</option>
                {allTags.tags.length > 0 && <optgroup label="Tags">{allTags.tags.map(t => <option key={t} value={`tag:${t}`}>{t}</option>)}</optgroup>}
                {allTags.stories.length > 0 && <optgroup label="Stories">{allTags.stories.map(t => <option key={t} value={`story:${t}`}>{t}</option>)}</optgroup>}
              </Select>
            )}
            <Select value={sort} onChange={e => setSort(e.target.value as Sort)} aria-label="Sort tests" className="w-40 sm:ml-auto">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="recent-run">Recently run</option>
              <option value="name">Name A to Z</option>
            </Select>
          </div>

          <Card className="overflow-hidden">
            <div className="flex items-center gap-3 px-4 h-9 border-b border-line bg-raised/50 text-xs text-muted">
              <input type="checkbox" hidden={viewOnly} checked={allOnPage} onChange={togglePage} aria-label="Select every test on this page" className="rounded border-line-strong text-brand-600 focus:ring-brand-300" />
              <span className="flex-1">{visible.length === sessions.length ? `${counts.all} ${counts.all === 1 ? 'test' : 'tests'}${sessions.length > counts.all ? `, ${sessions.length - counts.all} shared` : ''}` : `${visible.length} of ${sessions.length} tests`}</span>
              <span className="hidden lg:block w-[132px]">Last 10 runs</span>
              <span className="hidden lg:block w-[120px]">Last run</span>
              <span className="hidden lg:block w-[128px]" />
            </div>
            <ul className="divide-y divide-line">
              {paging.rows.map(s => {
                const history = runsBySession.get(s.id) || [];
                const latest = history[0];
                const finished = history.filter(r => r.status === 'completed' || r.status === 'failed').slice(0, 10);
                const passed = finished.filter(countsAsPassed).length;
                const stories = storiesOf(s);
                const live = s.status === 'recording' || s.status === 'paused';
                const isSel = selected.has(s.id);
                return (
                  <li key={s.id} data-testid="test-row"
                    className={cx('group relative flex flex-wrap lg:flex-nowrap items-center gap-x-3 gap-y-2 px-4 py-3 transition-colors', isSel ? 'bg-brand-50' : 'hover:bg-raised')}>
                    <input type="checkbox" hidden={viewOnly} checked={isSel} onChange={() => toggleSelect(s.id)} aria-label={`Select ${s.title}`}
                      className="relative z-10 rounded border-line-strong text-brand-600 focus:ring-brand-300" />
                    <RowState s={s} latest={latest} />
                    <div className="min-w-0 flex-1 basis-[calc(100%-80px)] lg:basis-auto">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {/* The whole row opens the test; the controls sit above this link. */}
                        <Link to={`/tests/${s.id}`} className="text-sm font-medium text-ink truncate hover:text-brand-700 after:absolute after:inset-0 focus-visible:outline-none focus-visible:underline">{s.title}</Link>
                        {s.lineage?.isSplitChild && <span title="Split from another test" className="shrink-0"><Scissors className="w-3.5 h-3.5 text-brand-400" aria-label="Split from another test" /></span>}
                        {s.lineage?.isMergeChild && <span title="Made by merging tests" className="shrink-0"><GitMerge className="w-3.5 h-3.5 text-brand-400" aria-label="Made by merging tests" /></span>}
                        {(s.lineage?.hasSplitChildren || s.lineage?.hasMergeChildren) && <span title="Other tests were made from this one" className="shrink-0"><GitBranch className="w-3.5 h-3.5 text-subtle" aria-label="Other tests were made from this one" /></span>}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                        {s.is_helper && <Badge tone="brand" title="A helper test: other tests start with it. Change it once, and every test that uses it follows.">Helper{typeof s.helper_used_by === 'number' ? ` · used by ${s.helper_used_by} ${s.helper_used_by === 1 ? 'test' : 'tests'}` : ''}</Badge>}
                        {s.shared_steps && <Badge title="Other tests start with these steps: change them here and every test that uses them follows">Shared steps</Badge>}
                        {s.no_checks && <Badge tone="warning" title={NOTHING_CHECKED_WHY}>No checks</Badge>}
                        {noSteps(s) ? <Badge title={NO_STEPS_WHY}>No steps yet</Badge>
                          : live && <Badge tone={s.status === 'recording' ? 'danger' : 'warning'} pill title={RECORDING_WHY}>{s.status === 'recording' ? 'Recording' : 'Recording paused'}</Badge>}
                        {twins.has(s.id) && <Badge tone="warning" title="Another test in this project has the same name. Open one of them and rename it, so that results and batches say which is which.">Same name as another test</Badge>}
                        {(s.tags || []).map(t => (
                          <button key={t} type="button" onClick={() => setTagFilter(`tag:${t}`)} title={`Show tests tagged ${t}`}
                            className="relative z-10 inline-flex items-center gap-1 px-1.5 py-px rounded border border-line bg-raised text-[11px] font-medium text-muted hover:text-ink hover:border-line-strong">
                            <Tag className="w-2.5 h-2.5 shrink-0" aria-hidden /><span className="truncate max-w-[180px]">{t}</span>
                          </button>
                        ))}
                        {stories.map(t => (
                          <button key={t} type="button" onClick={() => setTagFilter(`story:${t}`)} title={`Show tests for story ${t}`}
                            className="relative z-10 px-1.5 py-px rounded border border-brand-200 bg-brand-50 font-mono text-[11px] text-brand-700 hover:border-brand-300 truncate max-w-[200px]">{t}</button>
                        ))}
                        {s.test_case_key && <span title="Linked test case: the key of this test in Zephyr, Xray or TestRail" className="px-1.5 py-px rounded border border-line bg-raised font-mono text-[11px] text-ink truncate max-w-[160px]">{s.test_case_key}</span>}
                        {(s.open_bugs || []).slice(0, 2).map(k => <Badge key={k} tone="danger" title="An open bug found with this test">{k}</Badge>)}
                        {(s.open_bugs || []).length > 2 && <Badge tone="danger" title={(s.open_bugs || []).slice(2).join(', ')}>+{(s.open_bugs || []).length - 2}</Badge>}
                        {!noSteps(s) && <span className="tabular-nums">{s.action_count} {s.action_count === 1 ? 'step' : 'steps'}</span>}
                        {latest?.device_profile && <span className="inline-flex items-center gap-1" title="The screen the last run imitated"><DeviceIcon id={latest.device_profile} />{runScreen(latest) ?? deviceLabel(latest.device_profile)}</span>}
                        <span className="text-subtle">Created <DateTime value={s.created_at} /></span>
                      </div>
                    </div>

                    {/* Recent runs and the last result; under the title on a phone. */}
                    <div className="flex items-center gap-3 pl-[56px] lg:pl-0 w-full lg:w-auto">
                      <div className="relative z-10 lg:w-[132px] flex flex-col gap-0.5">
                        <RunHistory runs={history} />
                        {finished.length > 0 && <span className="text-[11px] text-subtle tabular-nums">{passed} of {finished.length} passed</span>}
                      </div>
                      <div className="hidden sm:block lg:w-[120px] text-xs min-w-0 whitespace-nowrap">
                        {latest ? (
                          <Link to={`/runs/${latest.id}/results`} className="relative z-10 block hover:underline">
                            <span title={latest.outdated ? `It was changed after this run (${runLabel(latest).toLowerCase()})` : undefined} className={cx('font-medium', latest.outdated ? 'text-muted' : latest.status === 'failed' ? 'text-danger-fg' : shownRunStatus(latest) === 'completed' ? 'text-success-fg' : shownRunStatus(latest) === 'warned' ? 'text-warning-fg' : latest.status === 'skipped' ? 'text-muted' : 'text-info-fg')}>
                              {latest.outdated ? 'Changed,' : runLabel(latest)}
                            </span>
                            {/* It passed and checked nothing: said beside "Passed", as the batch page does. */}
                            {!latest.outdated && passedWithoutChecks(latest) && !latest.no_checks && <span className="ml-1 text-warning-fg" title={NO_CHECKS_WHY} data-testid="row-no-checks">{NO_CHECKS}</span>}
                            {latest.outdated ? <span className="ml-1 lg:ml-0 lg:block text-muted">not run yet</span> : <DateTime value={latest.started_at || latest.stopped_at || null} className="ml-1 lg:ml-0 lg:block text-subtle" />}
                          </Link>
                        ) : s.last_run ? (
                          <Link to={`/runs/${s.last_run.id}/results`} className="relative z-10 block hover:underline">
                            <span className={cx('font-medium', s.last_run.outdated ? 'text-muted' : s.last_run.status === 'failed' ? 'text-danger-fg' : shownRunStatus(s.last_run) === 'warned' ? 'text-warning-fg' : 'text-success-fg')} title={s.last_run.outdated ? undefined : runWhy(s.last_run)}>{s.last_run.outdated ? 'Changed,' : runLabel(s.last_run)}</span>
                            {!s.last_run.outdated && passedWithoutChecks(s.last_run) && !s.last_run.no_checks && <span className="ml-1 text-warning-fg" title={NO_CHECKS_WHY} data-testid="row-no-checks">{NO_CHECKS}</span>}
                            {s.last_run.outdated ? <span className="ml-1 lg:ml-0 lg:block text-muted">not run yet</span> : <DateTime value={s.last_run.at} className="ml-1 lg:ml-0 lg:block text-subtle" />}
                          </Link>
                        ) : <span className="text-subtle" title={noSteps(s) ? NO_STEPS_WHY : live ? RECORDING_WHY : undefined}>{noSteps(s) ? 'No steps yet' : live ? 'Recording' : s.shared_steps ? 'Runs in its tests' : 'Not run yet'}</span>}
                      </div>
                      {/* Quick actions: always there on touch screens, on hover or focus with a mouse. */}
                      <div className="relative z-10 ml-auto lg:w-[128px] flex items-center justify-end gap-0.5 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100 transition-opacity">
                        {s.status === 'completed' && !viewOnly && (
                          <Button size="sm" variant="secondary" disabled={startingId === s.id} onClick={() => handleRunOne(s)} aria-label={`Run test ${s.title}`} title="Run this test with its own environment and screen size">
                            <Play className="w-3 h-3" aria-hidden /> {startingId === s.id ? 'Starting' : 'Run test'}
                          </Button>
                        )}
                        <Menu label={`More actions for ${s.title}`} width="w-64"
                          buttonClassName="inline-flex items-center justify-center w-7 h-7 rounded-md text-muted hover:text-ink hover:bg-raised focus-visible:ring-2 focus-visible:ring-brand-300"
                          trigger={<MoreHorizontal className="w-4 h-4" aria-hidden />}>
                          <MenuItem icon={<ArrowUpRight />} to={`/tests/${s.id}`}>Open test</MenuItem>
                          {latest && <MenuItem icon={<ListChecks />} to={`/runs/${latest.id}/results`}>Latest run</MenuItem>}
                          {s.status === 'completed' && !viewOnly && <MenuItem icon={<Scissors />} note="Cut this test at a step you choose: the steps before it stay one test, the rest become another" to={`/tests/${s.id}?split=true`}>Split into two tests</MenuItem>}
                          {s.status === 'completed' && s.action_count > 0 && !viewOnly && <MenuItem icon={<Copy />} disabled={busy} onClick={() => handleDuplicate(s)}>Duplicate test</MenuItem>}
                          {!viewOnly && <><MenuItem icon={<Tag />} onClick={() => { setSelected(new Set([s.id])); setTagOpen(true); }}>Add tag</MenuItem>
                          <MenuDivider />
                          <MenuItem icon={<Trash2 />} danger onClick={() => handleDelete(s.id, s.title)}>Delete test</MenuItem></>}
                        </Menu>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            {visible.length === 0 && (
              <div className="py-12 text-center">
                <p className="text-sm text-ink font-medium">No tests match</p>
                <p className="text-xs text-muted mt-1">Try another search or filter.</p>
                {filtered && <Button size="sm" variant="secondary" className="mt-3" onClick={() => { setSearch(''); setTagFilter(''); setStatus('all'); }}>Clear filters</Button>}
              </div>
            )}
          </Card>
          <Pager paging={paging} noun="tests" />

          {/* Bulk actions float at the bottom while tests are selected. */}
          {selected.size > 0 && !viewOnly && (
            <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 pointer-events-none">
              <div className="pointer-events-auto flex flex-wrap items-center gap-2 max-w-full px-3 py-2 rounded-xl border border-line bg-card shadow-lg qa-fade-up" role="region" aria-label="Actions for the selected tests">
                <span className="text-sm font-medium text-ink px-1 tabular-nums">{selected.size} selected</span>
                <span className="w-px h-5 bg-line" aria-hidden />
                <Button size="sm" disabled={busy || selectedReady.length === 0} onClick={handleBulkRun} title={selectedReady.length === 0 ? 'None of the selected tests can run yet' : 'Start each selected test with its own environment and screen size'}><Play className="w-3.5 h-3.5" aria-hidden /> {selectedReady.length === 1 ? 'Run test' : 'Run tests'}</Button>
                {tagOpen ? (
                  <form onSubmit={handleBulkTag} className="flex items-center gap-1.5">
                    <Input value={tag} onChange={e => setTag(e.target.value)} placeholder="Tag, for example smoke" aria-label="Tag to add" autoFocus className="h-7 w-44 text-xs" />
                    <Button size="sm" type="submit" disabled={busy || !tag.trim()}>Add</Button>
                    <Button size="sm" variant="ghost" onClick={() => { setTagOpen(false); setTag(''); }}>Cancel</Button>
                  </form>
                ) : (
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => setTagOpen(true)}><Tag className="w-3.5 h-3.5" aria-hidden /> Add tag</Button>
                )}
                <Button size="sm" variant="secondary" disabled={busy || !canMerge} onClick={() => setShowMerge(true)} title={canMerge ? 'Join the selected tests into one new test' : 'Select two or more tests whose recording is finished'}><GitMerge className="w-3.5 h-3.5" aria-hidden /> Merge</Button>
                <Button size="sm" variant="danger" disabled={busy} onClick={handleBulkDelete}><Trash2 className="w-3.5 h-3.5" aria-hidden /> Delete</Button>
                <IconButton size="sm" label="Clear selection" onClick={() => { setSelected(new Set()); setTagOpen(false); }}><X /></IconButton>
                {/* Why a button here is grey, in sight and not only on hover. */}
                {(notRunnable > 0 || (selectedSessions.length === 1 && !tagOpen)) && (
                  <p className="basis-full px-1 text-xs text-muted" data-testid="bulk-why">
                    {notRunnable > 0 && <>{notRunnable === selectedSessions.length ? (notRunnable === 1 ? 'This test cannot run or be merged yet: ' : 'These tests cannot run or be merged yet: ') : `${notRunnable} of them cannot run or be merged yet: `}still being recorded, or no steps. </>}
                    {notRunnable === 0 && selectedSessions.length === 1 && 'Merge joins two or more tests into one: select another test.'}
                  </p>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
