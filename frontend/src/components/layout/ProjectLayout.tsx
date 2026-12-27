// A project as a workspace: its header (name, numbers, the main actions) and the
// Tests | Runs tabs above whichever of the two pages is open.
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate, useParams, useLocation } from 'react-router';
import { Play, Sparkles, ChevronRight, Layers, History, FileCode2 } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { createRunBatch, previewRunBatch } from '../../lib/api';
import { loadProjectStats, peekProjectStats, uncheckedTests } from '../../lib/workspaceStats';
import { PASS_RATE_LINE } from '../../lib/passRate';
import type { ProjectStats } from '../../lib/workspaceStats';
import { useConfirm } from '../../ui/confirm';
import { Button, cx, runLabel, shownRunStatus } from '../../ui';
import { DateTime } from '../../ui/format';
import { ProjectMark, RunDot, RunStrip } from '../../ui/RunViz';
import { RecordMenu } from '../RecordMenu';
import { ProjectTitle } from '../ProjectRename';
import { firstStuck } from '../../lib/stuckRun';
import { useDesktopStatus } from '../../lib/desktop';

export function ProjectLayout() {
  const { projectId = '' } = useParams();
  const { projects, isLoading } = useApp();
  const { viewOnly } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const confirm = useConfirm();
  const desktopStatus = useDesktopStatus();
  const project = projects.find(p => p.id === projectId);
  const [stats, setStats] = useState<ProjectStats | undefined>(() => peekProjectStats(projectId));
  const [starting, setStarting] = useState(false);

  // Reloaded on tab changes (kept for 30 s), and at once after Run all.
  useEffect(() => {
    let alive = true;
    setStats(peekProjectStats(projectId));
    loadProjectStats(projectId).then(s => { if (alive) setStats(s); });
    return () => { alive = false; };
  }, [projectId, location.pathname]);
  // Tests were deleted on this page: the counts follow at once.
  useEffect(() => {
    const on = () => { loadProjectStats(projectId, true).then(setStats); };
    window.addEventListener('qa:tests-changed', on);
    return () => window.removeEventListener('qa:tests-changed', on);
  }, [projectId]);

  // Steps that other tests start with run in those tests, and a helper runs for the tests that use it: they are
  // no test of their own to run (the batch counts the same way).
  const recorded = (stats?.sessions || []).filter(s => s.status === 'completed' && !s.shared_steps);
  const ready = recorded.filter(s => !s.is_helper), helpers = recorded.length - ready.length;

  // "Run all" is ONE batch: every recorded test of this project, as recorded (each test on its own
  // environment and at its own screen size), and the batch page shows them together.
  async function runAll() {
    if (ready.length === 0) return;
    // Asked before the box opens, so the box can say what will happen (nothing is started by asking).
    const before = await previewRunBatch({ all: true }, [projectId]).catch(() => null);
    const noSteps = before ? before.noSteps : 0;
    const willRun = before ? before.canRun : ready.length;
    if (before && willRun === 0) { toast.error(before.reason || 'No test of this project can run yet.'); return; }
    // Said in the question, not in its way: the batch starts and waits until the app is open.
    const stuck = await firstStuck(ready, desktopStatus ? desktopStatus.worker : null);
    if (!(await confirm({
      title: willRun === 1 ? 'Run the test?' : `Run all ${willRun} tests?`,
      message: <><p>{`They run together as one batch, and you get one page with every result. Each test runs as it was recorded: on its own environment and at its own screen size.${noSteps ? ` ${noSteps === 1 ? '1 test has' : `${noSteps} tests have`} no steps yet and ${noSteps === 1 ? 'is' : 'are'} left out.` : ''}${helpers ? ' A helper that these tests start with runs first, and is listed with them.' : ''}`}</p>{stuck && <p className="mt-2 text-warning-fg">“{stuck.test.title}” cannot run yet. {stuck.saying.detail} Started now, it waits until then.</p>}</>,
      confirmLabel: willRun === 1 ? 'Run test' : `Run ${willRun} tests`,
    }))) return;
    setStarting(true);
    try {
      const made = await createRunBatch({ all: true }, null, [projectId]);
      if (made.status === 'failed' && made.queued.length === 0) { toast.error(made.failureReason || 'No test of this project could run.', { duration: 8000 }); return; }
      loadProjectStats(projectId, true).then(setStats);
      navigate(`/batches/${made.batchId}`);
    } catch (err: any) {
      toast.error('The tests could not be started', { description: err.message, duration: 8000 });
    } finally {
      setStarting(false);
    }
  }

  const tab = ({ isActive }: { isActive: boolean }) => cx(
    'relative inline-flex items-center gap-2 h-10 px-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 rounded-sm [&>svg]:w-4 [&>svg]:h-4',
    isActive ? 'text-ink after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-brand-600' : 'text-muted hover:text-ink');
  const count = (n: number | undefined) => <span className="min-w-5 px-1.5 rounded-full bg-raised text-[11px] font-medium text-muted tabular-nums text-center">{n ?? '–'}</span>;
  const latest = stats?.latest;
  const unchecked = stats ? uncheckedTests(stats.runs).length : 0;

  return (
    <div className="max-w-7xl mx-auto">
      <div className="qa-fade-up">
        <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs text-muted mb-3">
          <Link to="/projects" className="hover:text-ink">Projects</Link>
          <ChevronRight className="w-3 h-3 text-subtle" aria-hidden />
          <span className="text-ink truncate">{project?.name || (isLoading ? '…' : 'Project')}</span>
        </nav>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <ProjectMark name={project?.name || '?'} size="lg" />
            <div className="min-w-0">
              <ProjectTitle project={project} fallback={isLoading ? 'Loading…' : 'Project not found'} mayEdit={!viewOnly} />
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                {project?.description && <span className="truncate max-w-md" title={project.description}>{project.description}</span>}
                {latest ? (
                  <Link to={`/runs/${latest.id}/results`} className="inline-flex items-center gap-1.5 hover:text-ink"><RunDot status={shownRunStatus(latest)} className="!w-2 !h-2" />Last run{shownRunStatus(latest) === 'warned' ? ':' : ''} {runLabel(latest).toLowerCase()} <DateTime value={latest.started_at || latest.stopped_at || null} /></Link>
                ) : stats ? <span>No runs yet</span> : null}
                {stats?.passRate7 != null && <span>{stats.passRate7}% passed this week</span>}
                {/* Tests whose last run passed and checked nothing: said here, where "100% passed" used to be the whole story. */}
                {unchecked > 0 && <span className="text-warning-fg" data-testid="project-no-checks">{unchecked} {unchecked === 1 ? 'test checks' : 'tests check'} nothing yet</span>}
                {stats && stats.runs.length > 0 && <RunStrip runs={stats.runs} slots={16} className="hidden sm:flex !h-4" />}
              </div>
              {/* How "% passed" is counted, printed (not only in a tooltip). */}
              {stats?.passRate7 != null && <p className="mt-1 text-xs text-subtle" data-testid="pass-rate-line">{PASS_RATE_LINE}</p>}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* The reason a greyed "Run all" is greyed, in sight (a tooltip is not seen on a phone or by keyboard). */}
            {!viewOnly && stats && ready.length === 0 && <span className="text-xs text-muted" data-testid="run-all-why">“Run all” works once a test is recorded.</span>}
            {!viewOnly && <Button variant="ghost" onClick={() => navigate('/agent')} aria-label="Create a test with Ask Replayable" title="Describe a test in words and Ask Replayable builds its steps"><Sparkles /> <span className="hidden sm:inline">Ask Replayable</span></Button>}
            {!viewOnly && <Button variant="secondary" onClick={runAll} disabled={starting || ready.length === 0} title={ready.length === 0 ? 'No test of this project is recorded yet' : `Run the ${ready.length === 1 ? 'recorded test' : `${ready.length} recorded tests`} of this project together, as one batch`}><Play /> {starting ? 'Starting…' : 'Run all'}</Button>}
            <RecordMenu projectName={project?.name} />
          </div>
        </div>
        <nav className="mt-5 flex items-center gap-6 border-b border-line" aria-label="Project sections">
          <NavLink to={`/projects/${projectId}/tests`} className={tab}><Layers /> Tests {count(stats?.sessions.filter(s => !s.shared_steps).length)}</NavLink>
          <NavLink to={`/projects/${projectId}/runs`} className={tab}><History /> Runs {count(stats?.runs.length)}</NavLink>
          {(stats?.sessions || []).some(s => s.from_code) && <NavLink to={`/projects/${projectId}/from-code`} className={tab}><FileCode2 /> From code</NavLink>}
        </nav>
      </div>
      <div className="pt-6">
        <Outlet />
      </div>
    </div>
  );
}
