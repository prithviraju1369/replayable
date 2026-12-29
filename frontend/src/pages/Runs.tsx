import { retriedMark } from '../lib/retried';
import { useState, useEffect, useMemo } from 'react';
import { useParams, Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Search, FileText, Layers3, Columns3, ChevronRight, Clock, Trash2, Info, Square } from 'lucide-react';
import { fetchRuns, deleteRun, stopRun } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../ui/confirm';
import { startedByFilter } from '../lib/startedBy';
import { checksLine, countsOfRun, COUNT_RULE } from '../lib/runCounts';
import { DELETE_RUN_CONFIRM, hadEnded } from '../lib/runWords';
import { issueWords, fixedIssue } from '../lib/knownFault';
import { PASS_RATE_RULE, passRateLine, NO_CHECKS, NO_CHECKS_WHY, passedWithoutChecks } from '../lib/passRate';
import type { Run } from '../types';
import { DeviceBadge } from '../components/DeviceBadge';
import { GridBadge } from '../components/GridBadge';
import { RanOnBadge } from '../components/RanOnBadge';
import { DateTime, Duration } from '../ui/format';
import { usePageTitle, Select, Input, Card, EmptyState, Pager, usePaging, IconButton, runLabel, runWhy, shownRunStatus, cx } from '../ui';
import { PassFailChart, ChartLegend, RunDot, triggerLabel, runDurationMs } from '../ui/RunViz';
import { DAY, passRate, runOrder, runTime } from '../lib/workspaceStats';
import { RUN_TABS, runTab, runTabCounts, type RunTab } from '../lib/runTabs';
import { formatDuration } from '../lib/utils';

type StatusFilter = RunTab;
type Sort = 'newest' | 'oldest';

function dayLabel(r: Run): string {
  const at = r.started_at || r.stopped_at;   // stopped before it started: the day it was stopped
  if (!at) return 'Not started yet';
  const d = new Date(at); const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.floor((today.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / DAY);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
}

// Passed / failed / not reached, as one thin bar.
function StepBar({ r }: { r: Run }) {
  const passed = r.passed_count ?? 0, failed = r.failed_count ?? 0, warned = r.warned_count ?? 0;
  const total = Math.max(r.expected_steps ?? 0, r.result_count ?? 0, passed + failed + warned);
  if (!total) return <span className="text-xs text-subtle">–</span>;
  const pct = (n: number) => `${(n / total) * 100}%`;
  return (
    <div className="w-full" title={`${passed} passed, ${failed} failed${warned ? `, ${warned} with warnings` : ''} of ${total} steps`}>
      <div className="flex h-1.5 rounded-full bg-raised overflow-hidden gap-px">
        {passed + warned > 0 && <span className="bg-success-solid" style={{ width: pct(passed + warned) }} />}
        {failed > 0 && <span className="bg-danger-solid" style={{ width: pct(failed) }} />}
      </div>
      <div className="mt-1 text-[11px] text-muted tabular-nums">{passed + warned}/{total} steps{failed ? <span className="text-danger-fg"> · {failed} failed</span> : ''}</div>
      {/* Its checks, counted apart from its other steps (lib/runCounts.ts). */}
      {countsOfRun(r as any) && <div className="text-[11px] text-muted tabular-nums" data-testid="run-row-checks" title={COUNT_RULE}>{checksLine(countsOfRun(r as any)!)}</div>}
    </div>
  );
}

// Who or what started it, after "Started by" ("a person, from the dashboard", "a schedule", "CI (a pipeline)").
const startedBySaid = (trigger: string | null | undefined) => startedByFilter(trigger).replace(/^(A|An|The) /, m => m.toLowerCase());

function RunRow({ r, last, onDelete, onStop }: { r: Run; last: boolean; /** offered for a run that is not over */ onStop?: (r: Run) => void; /** offered for a run that is over, to a person who may change things */ onDelete?: (r: Run) => void }) {
  const incomplete = (r.status === 'completed' || r.status === 'failed') && r.expected_steps != null && (r.result_count ?? 0) < r.expected_steps;
  // Red while every step passed: the row says why and how to clear it (lib/knownFault.ts fixedIssue).
  const fixed = fixedIssue(r);
  return (
    <li className="relative pl-8 group">
      {/* the timeline: a line through every dot of the day */}
      {!last && <span aria-hidden className="absolute left-[11px] top-7 -bottom-1 w-px bg-line" />}
      <span className="absolute left-[6px] top-[22px]"><RunDot status={shownRunStatus(r)} ring /></span>
      <div className="rounded-lg border border-transparent group-hover:border-line group-hover:bg-raised/40 transition-colors px-3 py-3 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_9rem_6rem_auto] md:items-center gap-x-5 gap-y-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <Link to={`/runs/${r.id}/results`} className="text-sm font-medium text-ink hover:text-brand-700 truncate">{r.session_title || r.session_id}</Link>
            {r.label && <span className="text-xs text-muted truncate" data-testid="run-row-data">{r.label}</span>}
            <span className={cx('shrink-0 text-xs font-medium', r.status === 'failed' ? 'text-danger-fg' : shownRunStatus(r) === 'completed' ? 'text-success-fg' : shownRunStatus(r) === 'warned' ? 'text-warning-fg' : r.status === 'running' || r.status === 'queued' ? 'text-info-fg' : 'text-muted')} title={r.failure_reason || runWhy(r)} data-testid="run-row-verdict">{fixed ? fixed.title : runLabel(r)}</span>
            {/* It passed and checked nothing: said beside "Passed", as the batch page does. */}
            {passedWithoutChecks(r) && !r.no_checks && <span className="shrink-0 text-xs text-warning-fg" title={NO_CHECKS_WHY} data-testid="run-row-no-checks">{NO_CHECKS}</span>}
            {retriedMark(r.retried, r.status) && <span className="shrink-0 text-xs text-warning-fg" title="This test asks for a failed run to be tried again">{retriedMark(r.retried, r.status)}</span>}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
            <span title="Who or what started this run">Started by {startedBySaid(r.triggered_by)}</span>
            <span className="text-subtle">·</span>
            <RanOnBadge execution={r.execution} short />
            <DeviceBadge id={r.device_profile} run={r} />
            {r.grid && <GridBadge grid={r.grid} link={false} />}
            {r.stories && r.stories.length > 0 && <span className="text-subtle truncate">· {r.stories.join(', ')}</span>}
          </div>
          {fixed
            ? <div className="mt-1 text-xs text-danger-fg line-clamp-2" title={issueWords(r.failure_reason) || undefined} data-testid="run-row-fixed-issue">{fixed.issue ? `The known issue: “${fixed.issue}”. ` : ''}{fixed.clear}</div>
            // The run page's own headline in one sentence: the first cause, the same on every screen (lib/runTrace failureLine).
            : r.status === 'failed' && r.failure_line ? <div className="mt-1 text-xs text-danger-fg line-clamp-2" title={r.failure_line} data-testid="run-row-failure-line">{r.failure_line}</div>
            : r.status === 'failed' && r.failure_reason && <div className="mt-1 text-xs text-danger-fg line-clamp-1" title={issueWords(r.failure_reason)}>{issueWords(r.failure_reason)}</div>}
          {incomplete && <div className="mt-0.5 text-xs text-danger-fg">{r.result_count ?? 0} of {r.expected_steps} steps reported</div>}
        </div>
        <StepBar r={r} />
        <div className="flex md:flex-col md:items-end gap-x-3 text-xs">
          <span className="text-ink"><DateTime value={r.started_at || r.stopped_at || null} /></span>
          <span className="inline-flex items-center gap-1 text-subtle tabular-nums"><Clock className="w-3 h-3" aria-hidden /><Duration ms={runDurationMs(r)} /></span>
        </div>
        <div className="flex flex-wrap items-center gap-1 md:justify-end">
          <Link to={`/runs/${r.id}/results`} className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-line bg-card text-xs font-medium text-ink hover:bg-raised shadow-sm">Results <ChevronRight className="w-3 h-3" /></Link>
          <Link to={`/runs/${r.id}/report`} className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-xs text-muted hover:text-ink hover:bg-raised" title="Report"><FileText className="w-3.5 h-3.5" /> Report</Link>
          {r.batch_id && <Link to={`/batches/${r.batch_id}`} className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-xs text-muted hover:text-ink hover:bg-raised" title="Part of a batch"><Layers3 className="w-3.5 h-3.5" /> Batch</Link>}
          {r.matrix_id && <Link to={`/runs/matrix/${r.matrix_id}`} className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-xs text-muted hover:text-ink hover:bg-raised" title="Compare browsers"><Columns3 className="w-3.5 h-3.5" /> Compare</Link>}
          {onStop && (r.status === 'running' || r.status === 'queued') && <IconButton size="sm" label="Stop this run" onClick={() => onStop(r)}><Square /></IconButton>}
          {onDelete && (r.status === 'completed' || r.status === 'failed' || r.status === 'skipped') && <IconButton size="sm" tone="danger" label="Delete this run" onClick={() => onDelete(r)}><Trash2 /></IconButton>}
        </div>
      </div>
    </li>
  );
}

export function Runs() {
  usePageTitle('Runs');
  const { projectId } = useParams();
  const [runs, setRuns] = useState<Run[]>([]);
  const [loading, setLoading] = useState(true);
  const { viewOnly } = useAuth();
  const confirm = useConfirm();
  // One run, deleted for good (review 2026-12-06, B20): asked first, and only for a run that is over.
  async function removeRun(r: Run) {
    if (!(await confirm({ ...DELETE_RUN_CONFIRM, title: `Delete this run of “${r.session_title || 'the test'}”?` }))) return;
    try { await deleteRun(r.id); setRuns(prev => prev.filter(x => x.id !== r.id)); toast.success('The run is deleted'); }
    catch (err: any) { toast.error(err.message || 'The run could not be deleted'); }
  }
  async function stop(r: Run) {
    try {
      const out = await stopRun(r.id);
      if (out.already) toast.info(hadEnded('run')); else toast.success('The run is stopped');
      setRuns((await fetchRuns(projectId!)).runs);
    } catch (err: any) { toast.error(err.message || 'The run could not be stopped'); }
  }
  const [params] = useSearchParams();
  const [search, setSearch] = useState(params.get('test') || '');   // "All runs of this test" on a test's page
  const [status, setStatus] = useState<StatusFilter>('all');
  const [trigger, setTrigger] = useState('all');
  const [sort, setSort] = useState<Sort>('newest');

  useEffect(() => {
    if (!projectId) return;
    setLoading(true);
    fetchRuns(projectId).then(data => setRuns(data.runs)).catch(err => toast.error(err.message || 'Could not load the runs')).finally(() => setLoading(false));
  }, [projectId]);

  // Grouped by what is shown: two stored values may be said the same way ("a person, from the dashboard").
  const triggers = useMemo(() => [...new Set(runs.map(r => startedBySaid(r.triggered_by)))].sort(), [runs]);
  // Each amber kind has a tab of its own, called as the run's verdict calls it (lib/runTabs.ts).
  const counts = useMemo(() => runTabCounts(runs), [runs]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = runs.filter(r => (!q || (r.session_title || '').toLowerCase().includes(q)) && (status === 'all' || runTab(r) === status) && (trigger === 'all' || startedBySaid(r.triggered_by) === trigger));
    // A queued run has not started yet: it is the newest thing there is.
    const time = runOrder;
    rows.sort((a, b) => sort === 'newest' ? time(b) - time(a) : time(a) - time(b));
    return rows;
  }, [runs, search, status, trigger, sort]);
  const paging = usePaging(visible, `${projectId}|${search}|${status}|${trigger}|${sort}`);

  const groups = useMemo(() => {
    const out: { label: string; rows: Run[] }[] = [];
    for (const r of paging.rows) {
      const l = dayLabel(r);
      if (out.length && out[out.length - 1].label === l) out[out.length - 1].rows.push(r);
      else out.push({ label: l, rows: [r] });
    }
    return out;
  }, [paging.rows]);

  const since = Date.now() - 14 * DAY;
  const recent = runs.filter(r => runTime(r) >= since && (r.status === 'completed' || r.status === 'failed'));
  const rate = passRate(runs, since), rateLine = passRateLine(recent, rate);
  const durations = recent.map(runDurationMs).filter((x): x is number => x != null).sort((a, b) => a - b);
  const median = durations.length ? durations[Math.floor(durations.length / 2)] : null;

  if (loading) return <div className="space-y-3"><div className="h-28 rounded-xl bg-raised animate-pulse" /><div className="h-64 rounded-xl bg-raised animate-pulse" /></div>;

  if (runs.length === 0) {
    return (
      <Card>
        <EmptyState title="No runs yet" hint="Open a test and press Run tests, or use Run all above. Each run shows up here with its steps, where it ran and how long it took." action={<Link to={`/projects/${projectId}/tests`} className="text-sm text-brand-600 hover:text-brand-800">Go to tests</Link>} />
      </Card>
    );
  }

  return (
    <div>
      <section aria-label="Last 14 days" className="rounded-xl border border-line bg-card shadow-sm grid grid-cols-1 md:grid-cols-[18rem_1fr] mb-5 overflow-hidden">
        <div className="p-5 border-b md:border-b-0 md:border-r border-line">
          <div className="text-xs font-medium text-muted inline-flex items-center gap-1">Pass rate, last 14 days <span tabIndex={0} role="img" aria-label={PASS_RATE_RULE} title={PASS_RATE_RULE} data-testid="pass-rate-rule" className="inline-flex text-subtle hover:text-ink cursor-help"><Info className="w-3.5 h-3.5" aria-hidden /></span></div>
          <div className="mt-1 text-3xl font-semibold tracking-tight text-ink tabular-nums">{rate == null ? '–' : `${rate}%`}</div>
          {/* How it is counted, printed (the third look of 2026-12-07, N13: it was only in the tooltip). */}
          {rateLine && <p className="mt-1 text-xs text-muted" data-testid="pass-rate-line">{rateLine.text}{rateLine.addCheck && <> <Link to="/guide#checks" className="underline hover:text-ink">How to add a check</Link></>}</p>}
          <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
            <div><dt className="text-muted">Runs</dt><dd className="text-ink font-medium tabular-nums">{recent.length}</dd></div>
            <div><dt className="text-muted">Failed</dt><dd className={cx('font-medium tabular-nums', recent.some(r => r.status === 'failed') ? 'text-danger-fg' : 'text-ink')}>{recent.filter(r => r.status === 'failed').length}</dd></div>
            <div><dt className="text-muted">Median</dt><dd className="text-ink font-medium tabular-nums">{median == null ? '–' : formatDuration(median)}</dd></div>
          </dl>
        </div>
        <div className="p-4 pb-3">
          <div className="flex items-center justify-between mb-1 px-1"><span className="text-xs font-medium text-muted">Finished runs per day</span><ChartLegend runs={runs} days={14} /></div>
          <PassFailChart runs={runs} days={14} height={110} />
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="inline-flex p-0.5 bg-raised border border-line rounded-lg overflow-x-auto max-w-full" role="radiogroup" aria-label="Filter by status">
          {RUN_TABS.filter(o => o.always || (counts[o.value] || 0) > 0 || status === o.value).map(o => (
            <button key={o.value} type="button" role="radio" aria-checked={status === o.value} onClick={() => setStatus(o.value)}
              className={cx('inline-flex items-center gap-1.5 px-2.5 h-7 text-xs font-medium rounded-md whitespace-nowrap transition-colors', status === o.value ? 'bg-card text-ink shadow-sm ring-1 ring-line' : 'text-muted hover:text-ink')}>
              {o.dot && <RunDot status={o.dot} className="!w-1.5 !h-1.5 !animate-none" />}{o.label}<span className="text-subtle tabular-nums">{counts[o.value] || 0}</span>
            </button>
          ))}
        </div>
        <Select value={trigger} onChange={e => setTrigger(e.target.value)} aria-label="Filter by who or what started the run" className="w-72 max-w-full">
          <option value="all">Started by: anyone or anything</option>
          {triggers.map(t => <option key={t} value={t}>Started by: {t}</option>)}
        </Select>
        <div className="relative flex-1 min-w-44 max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-subtle pointer-events-none" aria-hidden />
          <Input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search runs by test name" aria-label="Search runs by test name" className="pl-9" />
        </div>
        <Select value={sort} onChange={e => setSort(e.target.value as Sort)} aria-label="Sort runs" className="w-36 ml-auto">
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </Select>
      </div>

      {visible.length === 0 ? (
        <p className="text-sm text-muted text-center py-12 rounded-xl border border-dashed border-line">No runs match the search and filters.</p>
      ) : (
        <div className="space-y-5">
          {groups.map(g => (
            <section key={g.label} aria-label={g.label}>
              <h3 className="flex items-center gap-2 text-xs font-medium text-muted mb-1 pl-1">{g.label}<span className="text-subtle">· {g.rows.length} {g.rows.length === 1 ? 'run' : 'runs'}</span></h3>
              <ul>{g.rows.map((r, i) => <RunRow key={r.id} r={r} last={i === g.rows.length - 1} onDelete={viewOnly ? undefined : removeRun} onStop={viewOnly ? undefined : stop} />)}</ul>
            </section>
          ))}
        </div>
      )}
      <Pager paging={paging} noun="runs" className="mt-5" />
    </div>
  );
}
