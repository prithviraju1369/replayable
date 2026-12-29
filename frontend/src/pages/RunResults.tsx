import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useParams, Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Bug, FileCode2, FileDown, RotateCw, BarChart3, Loader2, ListTree, Table2, Eye, Ruler, ScanSearch, Network as NetworkIcon, ShieldAlert, Square, Trash2 } from 'lucide-react';
import { deleteRun, stopRun, downloadJunit, fetchRunResults, fetchRun, fetchSession, triggerRun, fetchRunProtection, type ProtectionRefusal } from '../lib/api';
import { useConfirm } from '../ui/confirm';
import { countRun } from '../lib/runCounts';
import { requestSentence } from '../lib/stepWords.js';
import { DELETE_RUN_CONFIRM, hadEnded } from '../lib/runWords';
import type { FailWhen } from '../lib/failWhen';
import { runInBrowser } from '../lib/extensionBridge';
import { FunctionalResultsTable } from '../components/FunctionalResultsTable';
import { LocatorLogTable } from '../components/LocatorLogTable';
import { NetworkInspector } from '../components/NetworkInspector';
import { CloudAddressNote } from '../components/CloudAddressNote';
import { RunAiPanel } from '../components/RunAiPanel';
import { VisualComparisonCard } from '../components/VisualComparisonCard';
import { SpacingCheckCard } from '../components/SpacingCheckCard';
import { RunHeader } from '../components/runResults/RunHeader';
import { StepTimeline } from '../components/runResults/StepTimeline';
import { StepDetail } from '../components/runResults/StepDetail';
import type { MadeValues } from '../lib/madeValues';
import { ScreenshotViewer } from '../components/runResults/ScreenshotViewer';
import { VisualGroups } from '../components/runResults/VisualGroups';
import { DesignReportSummary } from '../components/runResults/DesignReport';
import { FOUND_ANOTHER_WAY, foundAnotherWay, locatorSummary, locatorPosition } from '../lib/locatorLog';
import { useAuth } from '../context/AuthContext';
import { browserOfRun } from '../lib/browserNames';
import { runScreen } from '../lib/screenWords';
import { ReportBugDialog } from '../components/ReportBugDialog';
import { withRemembered, stepExpectation, stepOutcome, runVerdict, COMPUTER_WAIT_TITLE, initialStep, stepTimes, startedByLabel, isNotShown, isLeftOut } from '../lib/runTrace';
import { reroutedSaying, type Rerouted } from '../lib/rerouted';
import { humanizeStepError } from '../lib/stepErrors';
import { retriedSaying, type RetriedTry } from '../lib/retried';
import { screenshotRef } from '../lib/screenshots';
import { plainStep } from '../lib/stepLabels';
import { useTechnicalDetails } from '../lib/technicalDetails';
import { TechnicalSwitch } from '../components/TechnicalSwitch';
import { useRunNetworkLog } from '../lib/useRunNetworkLog';
import { testedSites } from '../lib/networkLog';
import { Crumbs, crumbsOf } from '../components/Crumbs';
import { useDesktopStatus } from '../lib/desktop';
import { queuedSaying } from '../lib/runRoute';
import type { RunResult, RunGrid } from '../types';
import { bugStepOf, faultOf, type RunKnownFault } from '../lib/knownFault';
import { Callout, Button, EmptyState, IconButton, Segmented, usePageTitle, cx } from '../ui';
import { toastError } from '../lib/planToast';

type ResultsTab = 'all' | 'functional' | 'visual' | 'spacing' | 'locators' | 'network';
type StepFilter = 'all' | 'functional' | 'problems';   // 'problems' is shown as "Failed steps"

const isCheck = (r: RunResult) => r.action_type === 'visual-check' || r.action_type === 'spacing-check';
// "Failed steps": the steps that failed, and those that only warned. With "Technical details" also a step
// that was found another way than recorded (it passed, and is worth a look). The filter's name says what it
// lists: "Failed steps" when every one of them failed, "Failed or warned" when one only warned (review 2026-12-07).
const isFailedStep = (r: RunResult) => r.status === 'failed' || r.status === 'warned';
const isProblemStep = (r: RunResult, technical = false) => isFailedStep(r) || (technical && locatorPosition(r).kind === 'fallback');

export function RunResults() {
  const { runId } = useParams();
  const navigate = useNavigate();
  const [testTitle, setTestTitle] = useState<string | null>(null);
  // The test's "Fail a step when the page…" as it is now: a failed step's line about the error page
  // before it is not shown once the box is ticked (lib/failWhen.ts).
  const [testFailWhen, setTestFailWhen] = useState<FailWhen>(null);
  const [reporting, setReporting] = useState(false);
  const [project, setProject] = useState<{ id: string; name: string } | null>(null);
  const [notFound, setNotFound] = useState(false);
  usePageTitle(testTitle ? `${testTitle} · Run results` : 'Run results');
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [completedAt, setCompletedAt] = useState<string | null>(null);
  const [noChecks, setNoChecks] = useState(false);
  const [knownFault, setKnownFault] = useState<RunKnownFault | null>(null);
  const [environmentId, setEnvironmentId] = useState<string | null>(null);
  const [dataRowId, setDataRowId] = useState<string | null>(null);
  const [environmentName, setEnvironmentName] = useState<string | null>(null);
  const [rowLabel, setRowLabel] = useState<string | null>(null);
  // The values the run made up for itself, said under the steps that used them (lib/madeValues.ts).
  const [made, setMade] = useState<MadeValues | null>(null);
  const { viewOnly } = useAuth();
  const [rerunning, setRerunning] = useState(false);
  // Inside the desktop app: what this computer's test engine is doing, for a run that waits.
  const desktopStatus = useDesktopStatus();
  // Every result the run reported; `results` (below) is what the page shows of them.
  const [allResults, setResults] = useState<RunResult[]>([]);
  const [runStatus, setRunStatus] = useState<string>('queued');
  const [waitingFor, setWaitingFor] = useState<string | null>(null);
  const queued = waitingFor ? { title: 'No steps yet', hint: 'Steps appear here once it runs. This page updates by itself.' } : queuedSaying(desktopStatus ? desktopStatus.worker : null);
  // The run it waits for and starts from (a helper's run: backend services/runOrderService.js).
  const [startsFrom, setStartsFrom] = useState<{ id: string; title: string; status: string; group?: boolean } | null>(null);
  // Steps its batch plan left out (shown "turned off" in the steps): said here with the plan's name.
  const [planLeftOut, setPlanLeftOut] = useState<{ steps: number[]; plan: string | null; helpers: { sequence: number; helper: string; after: string; afterRun: string; afterStatus: string | null }[] } | null>(null);
  const [device, setDevice] = useState<string | null>(null);
  const [execution, setExecution] = useState<string | null>(null);
  const [technical, chooseTechnical] = useTechnicalDetails();
  const [workerAddress, setWorkerAddress] = useState<string | null>(null);
  const [workerName, setWorkerName] = useState<string | null>(null);
  const [refusedCalls, setRefusedCalls] = useState<ProtectionRefusal[]>([]);
  const [grid, setGrid] = useState<RunGrid | null>(null);
  const [matrixId, setMatrixId] = useState<string | null>(null);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [triggeredBy, setTriggeredBy] = useState<string | null>(null);
  // The person who asked for the run, when a person did (the run's job knows).
  const [startedByName, setStartedByName] = useState<string | null>(null);
  const [viewport, setViewport] = useState<{ width?: number; height?: number } | null>(null);
  // The run took the size the test was recorded at (no device was named): "Run again" must not name one either, or the next run is at the device's own size.
  const [atRecordedSize, setAtRecordedSize] = useState(false);
  const confirm = useConfirm();
  const [deleting, setDeleting] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [expectedAll, setExpectedSteps] = useState<number | null>(null);
  // A helper its group ran already (batch plans, "once in this group"): its steps were not done in this
  // run, so they are not listed (owner 2026-12-14); the note above the steps says which and where it ran.
  // A step the plan or the test turns off stays listed as "Left out".
  const helperAt = useMemo(() => new Set((planLeftOut?.helpers || []).map(h => Number(h.sequence))), [planLeftOut]);
  const results = useMemo(() => withRemembered(helperAt.size ? allResults.filter(r => !(isLeftOut(r) && r.from_test?.at != null && helperAt.has(Number(r.from_test.at)))) : allResults), [allResults, helperAt]);
  const hiddenOf = (at: number) => allResults.filter(r => isLeftOut(r) && Number(r.from_test?.at) === at).map(r => r.sequence);
  const expectedSteps = expectedAll != null ? Math.max(0, expectedAll - (allResults.length - results.length)) : null;
  const [failureReason, setFailureReason] = useState<string | null>(null);
  // A person stopped it: neither passed nor failed (backend services/stopService.js).
  const [stopped, setStopped] = useState<{ by: string | null } | null>(null);
  const [stopping, setStopping] = useState(false);
  // A site refused the run on a computer and the cloud then took it (backend lib/blockedReroute.js).
  const [rerouted, setRerouted] = useState<Rerouted | null>(null);
  // The test asks for a failed run to be tried again, and this run was (backend lib/runRetry.js).
  const [retried, setRetried] = useState<RetriedTry[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ResultsTab>('all');
  const [filter, setFilter] = useState<StepFilter>('all');
  // The step the person chose (null = follow the run: the first failure, or the latest step while it runs).
  const [picked, setPicked] = useState<number | null>(() => { const m = /^#step-(\d+)$/.exec(window.location.hash); return m ? Number(m[1]) : null; });
  const [viewer, setViewer] = useState(false);
  const [networkStep, setNetworkStep] = useState<number | 'all'>('all');
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [pollAgain, setPollAgain] = useState(0);   // reads the run at once after Stop
  const detailRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!runId) return;

    async function poll() {
      try {
        const [runData, resultsData] = await Promise.all([
          fetchRun(runId!),
          fetchRunResults(runId!),
        ]);
        setRunStatus(runData.run.status);
        setWaitingFor(runData.run.waiting_for_computer || null);
        setNoChecks(!!runData.run.no_checks);
        setKnownFault(runData.run.known_fault ?? null);
        setDevice(runData.run.device_profile || null);
        setExecution(runData.run.execution || null);
        setWorkerAddress(runData.run.worker_address || null);
        setWorkerName(runData.run.worker_name || null);
        // Requests the site's bot protection refused at any step (not only the first page).
        if (['completed', 'failed'].includes(runData.run.status) && runData.run.execution !== 'browser') fetchRunProtection(runData.run.id).then(r => setRefusedCalls(r.refused || [])).catch(() => {});
        setGrid(runData.run.grid || null);
        setMatrixId(runData.run.matrix_id || null);
        setBatchId(runData.run.batch_id || null);
        setTriggeredBy(runData.run.triggered_by || null);
        setStartedByName(runData.run.started_by_name || null);
        // `screen`: the window the run had, said for every run that knows it (backend runService.screenOf); `viewport` only for a run at the recorded size.
        setAtRecordedSize(!!runData.run.viewport && runData.run.execution !== 'browser');
        { const size = runData.run.screen && typeof runData.run.screen === 'object' ? runData.run.screen : runData.run.viewport; setViewport(size && typeof size === 'object' ? size : null); }
        setSessionId(runData.run.session_id || null);
        if (runData.run.project_id) setProject(old => (old?.id === runData.run.project_id ? old : { id: runData.run.project_id, name: runData.run.project_name || 'Project' }));
        setExpectedSteps(runData.run.expected_steps ?? null);
        setFailureReason(runData.run.failure_reason || null);
        setStopped(runData.run.stopped_at ? { by: runData.run.stopped_by_name || null } : null);
        setStartsFrom(runData.run.starts_from && typeof runData.run.starts_from === 'object' ? { ...runData.run.starts_from, group: !!runData.run.group_key } : null);
        setPlanLeftOut(Array.isArray(runData.run.left_out) && runData.run.left_out.length
          ? { steps: runData.run.left_out.filter((s: any) => !s.helper).map((s: any) => Number(s.sequence)).filter(Number.isFinite), helpers: runData.run.left_out.filter((s: any) => s.helper), plan: runData.run.run_plan?.tag ? `the batch plan of the tag “${runData.run.run_plan.tag}”` : runData.run.run_plan?.name ? `the batch plan “${runData.run.run_plan.name}”` : null }
          : null);
        setRerouted(runData.run.rerouted || null);
        setRetried(Array.isArray(runData.run.retried) && runData.run.retried.length ? runData.run.retried : null);
        setStartedAt(runData.run.started_at || null);
        setCompletedAt(runData.run.completed_at || null);
        setEnvironmentId(runData.run.environment_id || null);
        setDataRowId(runData.run.dataset_row_id || null);
        setEnvironmentName(runData.run.environment_name || null);
        setRowLabel(runData.run.label || null);
        setMade(runData.run.made && typeof runData.run.made === 'object' ? runData.run.made : null);
        setResults(resultsData.results);
        if (runData.run.status === 'completed' || runData.run.status === 'failed' || runData.run.status === 'skipped') {
          if (intervalRef.current) clearInterval(intervalRef.current);
        }
      } catch (err: any) {
        // A run that does not exist (or is not this workspace's): said, not waited for.
        if ([400, 403, 404].includes(err?.status) || /invalid input syntax/i.test(String(err?.message))) { setNotFound(true); if (intervalRef.current) clearInterval(intervalRef.current); }
        else console.error(err);
      } finally {
        setLoading(false);
      }
    }

    setNotFound(false);
    intervalRef.current = setInterval(poll, 2000);
    poll();
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [runId, pollAgain]);

  // The test's name for the header (the run row carries only its id).
  useEffect(() => {
    if (!sessionId) return;
    let live = true;
    fetchSession(sessionId).then(d => { if (live) { setTestTitle(d.session?.title || null); setTestFailWhen(d.session?.fail_when ?? null); } }).catch(() => {});
    return () => { live = false; };
  }, [sessionId]);

  const finished = runStatus === 'completed' || runStatus === 'failed';
  const network = useRunNetworkLog(runId!, finished, !loading);
  const sites = useMemo(() => testedSites(results), [results]);

  // The same test again, on the same screen size, the same environment and the same
  // BrowserStack browser. A run in this browser runs here again; for any other the
  // platform chooses the place again (lib/runRoute.ts), as it did the first time.
  async function runAgain() {
    if (!sessionId || rerunning) return;
    setRerunning(true);
    try {
      if (execution === 'browser') {
        const { runId: next } = await runInBrowser(sessionId, { environmentId: environmentId || 'none', row: dataRowId || 'none' });
        navigate(`/runs/${next}/results`);
        return;
      }
      const data = await triggerRun(sessionId, {
        execution: 'auto',
        ...(device && !atRecordedSize ? { device } : {}),
        ...(environmentId ? { environmentId } : {}),
        ...(grid?.id ? { grid: { browsers: [grid.id] } } : {}),
      });
      // A test with a dataset of its own runs once per row: the page of all its rows.
      navigate(data.matrixId ? `/runs/matrix/${data.matrixId}` : `/runs/${data.run.id}/results`);
    } catch (err: any) {
      toastError(err, 'Could not start the run', { duration: 8000 });
    } finally {
      setRerunning(false);
    }
  }

  const running = runStatus === 'running' || runStatus === 'queued';
  const shown = filter === 'functional' ? results.filter(r => !isCheck(r)) : filter === 'problems' ? results.filter(r => isProblemStep(r, technical)) : results;
  const auto = running && results.length ? results[results.length - 1].sequence : initialStep(results);
  const selected = picked != null && results.some(r => r.sequence === picked) ? picked : auto;
  const selIndex = results.findIndex(r => r.sequence === selected);
  const selResult = selIndex >= 0 ? results[selIndex] : null;

  // The step the person picks: remembered in the address (#step-7, the link the browser
  // comparison's cells use) so the page can be shared open on it.
  const select = useCallback((seq: number, opts: { reveal?: boolean } = {}) => {
    setPicked(seq);
    setTab('all');
    window.history.replaceState(window.history.state, '', `#step-${seq}`);
    if (opts.reveal && window.matchMedia('(max-width: 1023px)').matches) {
      window.setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
    }
  }, []);

  // Up and down (or k and j) walk the steps shown in the timeline.
  const move = useCallback((dir: 1 | -1) => {
    if (shown.length === 0) return;
    const at = shown.findIndex(r => r.sequence === selected);
    const next = at < 0 ? shown[0] : shown[Math.min(shown.length - 1, Math.max(0, at + dir))];
    if (next) select(next.sequence);
  }, [shown, selected, select]);
  const onKeyNav = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); e.stopPropagation(); move(1); }
    else if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); e.stopPropagation(); move(-1); }
    else if (e.key === 'Home' && shown[0]) { e.preventDefault(); select(shown[0].sequence); }
    else if (e.key === 'End' && shown.length) { e.preventDefault(); select(shown[shown.length - 1].sequence); }
    else if (e.key === 'Enter' && selResult && screenshotRef(selResult)) { e.preventDefault(); setViewer(true); }
  };
  useEffect(() => {
    if (tab !== 'all' || viewer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="alertdialog"], [role="listbox"]'))) return;
      if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab, viewer, move]);

  if (loading) {
    return (
      <div className="animate-pulse" aria-busy="true" aria-label="Loading results">
        <div className="flex gap-4"><div className="w-12 h-12 rounded-full bg-raised" /><div className="space-y-2 flex-1"><div className="h-3 w-40 rounded bg-raised" /><div className="h-7 w-72 rounded bg-raised" /></div></div>
        <div className="mt-6 h-16 rounded-lg bg-raised" />
        <div className="mt-6 grid lg:grid-cols-[340px_1fr] gap-6"><div className="h-80 rounded-xl bg-raised" /><div className="h-80 rounded-xl bg-raised" /></div>
      </div>
    );
  }

  const visualResults = results.filter(r => r.action_type === 'visual-check');
  const spacingResults = results.filter(r => r.action_type === 'spacing-check');
  const functionalResults = results.filter(r => !isCheck(r));
  const passed = results.filter(r => r.status === 'passed').length;
  const warned = results.filter(r => r.status === 'warned').length;
  const failed = results.filter(r => r.status === 'failed').length;
  // Network checks the engine could not make on this browser (no CDP on Firefox/WebKit sessions).
  // "Only if shown" steps whose element did not appear: skipped on purpose, said apart.
  const notShown = results.filter(isNotShown).length;
  // Steps that are turned off on the test: left out of the run, said apart.
  const leftOut = results.filter(isLeftOut).length;
  const notChecked = results.filter(r => r.status === 'skipped').length - notShown - leftOut;
  const passedSpacing = spacingResults.filter(r => r.status === 'passed').length;
  const locators = locatorSummary(results);
  // A bot-protection block page recognised by the engine (runner/src/engine/blockDetection.js).
  const blocked = results.map(r => r.visual_comparison?.blocked).find(b => b && !b.skipped) || null;
  // An earlier try's failure in the same plain words a failed step gets.
  const triedAgain = retriedSaying(retried ? retried.map(t => ({ ...t, error: humanizeStepError(t.error)?.summary || t.error })) : null, runStatus);
  const movedToCloud = reroutedSaying(rerouted, { running: runStatus === 'queued' || runStatus === 'running', blockedAgain: !!blocked });
  // Steps the run was sent out with that never reported: the page must not read as if the
  // run were only as long as its results.
  // What "Report a bug" writes about: never a known fault (lib/knownFault.ts bugStepOf).
  const failedStep = bugStepOf(runStatus, results, knownFault);
  const missing = expectedSteps != null ? Math.max(0, expectedSteps - results.length) : 0;
  const tookMs = startedAt && completedAt ? Math.max(0, new Date(completedAt).getTime() - new Date(startedAt).getTime()) : null;
  const fallbackSteps = locators.healed + locators.unmatched;
  const anotherWay = results.filter(foundAnotherWay);
  const verdict = runVerdict({ status: runStatus, results, expectedSteps, failureReason, noChecks, knownFault, stopped, waitingFor });
  const { rows: times } = stepTimes(results);
  const problemSteps = results.filter(r => isProblemStep(r, technical));
  const problemCount = problemSteps.length;
  const problemsLabel = problemSteps.some(r => r.status !== 'failed') ? 'Failed or warned' : 'Failed steps';
  // Steps that failed as their known issue says (lib/knownFault.ts): told apart from a failure nobody expected.
  const failedKnown = results.filter(r => r.status === 'failed' && faultOf(r)).length;
  const counts = countRun(results);

  // Stop: over at once here; its browser closes with the step it is at. No question first: one test is quickly run again.
  async function stop() {
    if (stopping) return;
    setStopping(true);
    try {
      const out = await stopRun(runId!);
      if (out.already) toast.info(hadEnded('run')); else toast.success('The run is stopped');
      setPollAgain(n => n + 1);
    } catch (err: any) { toast.error(err.message || 'The run could not be stopped', { duration: 8000 }); }
    finally { setStopping(false); }
  }

  // One run, deleted for good: its steps' results, screenshots and what the page sent and received.
  async function removeRun() {
    if (deleting || !(await confirm(DELETE_RUN_CONFIRM))) return;
    setDeleting(true);
    try { await deleteRun(runId!); toast.success('The run is deleted'); navigate(sessionId ? `/tests/${sessionId}` : '/projects'); }
    catch (err: any) { toast.error(err.message || 'The run could not be deleted', { duration: 8000 }); setDeleting(false); }
  }

  // Tabs with nothing in them are not shown. What happened is in Steps (and the design
  // checks). The table of selectors, the locator log and the network log are for digging
  // into HOW the run found things and what it requested: they show with "Technical
  // details", and while one of them is the open tab (a link elsewhere on the page led there).
  const resultTabs: { id: ResultsTab; label: string; icon: React.ReactNode; count?: number }[] = [
    { id: 'all', label: 'Steps', icon: <ListTree />, count: results.length || undefined },
    ...(visualResults.length > 0 ? [{ id: 'visual' as const, label: 'Design checks', icon: <Eye />, count: visualResults.length }] : []),
    ...(spacingResults.length > 0 ? [{ id: 'spacing' as const, label: 'Spacing', icon: <Ruler />, count: spacingResults.length }] : []),
    // "Sent and received" is for everyone (Help, the guide and a step's own panel point to it), so it does not
    // wait for "Technical details" (review 2026-12-07: a tester never found the tab). A run without a log says why there.
    ...(finished ? [{ id: 'network' as const, label: 'Sent and received', icon: <NetworkIcon />, count: network.log?.entries.length || undefined }] : []),
  ];
  const technicalTabs: { id: ResultsTab; label: string; icon: React.ReactNode; count?: number }[] = [
    { id: 'functional', label: 'Table', icon: <Table2 /> },
    { id: 'locators', label: 'How things were found (locators)', icon: <ScanSearch />, count: fallbackSteps || undefined },
    ...(finished ? [] : [{ id: 'network' as const, label: 'Sent and received', icon: <NetworkIcon />, count: network.log?.entries.length || undefined }]),
  ];
  const showTechnicalTabs = technical || technicalTabs.some(t => t.id === tab);
  const allTabs = showTechnicalTabs ? [...resultTabs, ...technicalTabs] : resultTabs;
  const tabButton = (t: typeof allTabs[number]) => (
    <button key={t.id} type="button" role="tab" id={`results-tab-${t.id}`} aria-selected={tab === t.id} aria-controls="results-panel" tabIndex={tab === t.id ? 0 : -1}
      onClick={() => { setTab(t.id); if (t.id === 'network') setNetworkStep('all'); }}
      className={cx('relative inline-flex items-center gap-1.5 h-10 px-1 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 rounded-sm [&>svg]:w-4 [&>svg]:h-4',
        tab === t.id ? 'text-ink after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-brand-600' : 'text-muted hover:text-ink')}>
      {t.icon}{t.label}
      {t.count ? <span className={cx('ml-0.5 rounded-full px-1.5 text-[11px] leading-[18px] tabular-nums', tab === t.id ? 'bg-brand-50 text-brand-700' : 'bg-raised text-muted')}>{t.count}</span> : null}
    </button>
  );
  // Left and right arrows move between tabs, as a tab list is expected to.
  function onTabKey(e: React.KeyboardEvent) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const ids = allTabs.map(t => t.id);
    const next = ids[(ids.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : ids.length - 1)) % ids.length];
    setTab(next);
    window.setTimeout(() => document.getElementById(`results-tab-${next}`)?.focus(), 0);
  }

  const shotSteps = results.filter(r => screenshotRef(r));
  const shotAt = selResult ? shotSteps.findIndex(r => r.id === selResult.id) : -1;

  const legend = (
    <>
      {expectedSteps != null && results.length !== expectedSteps && (
        <span className={cx('font-medium', finished ? 'text-danger-fg' : 'text-ink')} title="Steps that have reported a result, of the steps this run was started with">{results.length} of {expectedSteps} steps reported</span>
      )}
      {failed - failedKnown > 0 && <span className="inline-flex items-center gap-1.5 font-medium text-danger-fg"><span className="w-2 h-2 rounded-full bg-danger-solid" aria-hidden />{failed - failedKnown} failed</span>}
      {failedKnown > 0 && <span className="inline-flex items-center gap-1.5 font-medium text-warning-fg" data-testid="failed-known" title="These steps failed, as their known issue says they would. The run passes while they fail."><span className="w-2 h-2 rounded-full bg-warning-solid" aria-hidden />{failedKnown} failed as expected (known issue)</span>}
      <span className="inline-flex items-center gap-1.5"><span className={cx('w-2 h-2 rounded-full', noChecks ? 'bg-line-strong' : 'bg-success-solid')} aria-hidden />{passed} {noChecks ? 'done' : 'passed'}</span>
      {warned > 0 && <span className="inline-flex items-center gap-1.5 text-warning-fg"><span className="w-2 h-2 rounded-full bg-warning-solid" aria-hidden />{warned} warned</span>}
      {notChecked > 0 && <span className="inline-flex items-center gap-1.5" title="These steps could not be checked in the browser that ran them, so they count as neither passed nor failed. Each step says why."><span className="w-2 h-2 rounded-full bg-line-strong" aria-hidden />{notChecked} not checked</span>}
      {notShown > 0 && <span className="inline-flex items-center gap-1.5" title="Steps that run only if their element shows up, and it did not appear this time. They count as neither passed nor failed."><span className="w-2 h-2 rounded-full bg-line-strong" aria-hidden />{notShown} not shown, skipped</span>}
      {leftOut > 0 && <span className="inline-flex items-center gap-1.5" data-testid="left-out" title="These steps are turned off on the test, so the run left them out. They count as neither passed nor failed."><span className="w-2 h-2 rounded-full bg-line-strong" aria-hidden />{leftOut} turned off (left out)</span>}
      {visualResults.length > 0 && <button type="button" onClick={() => setTab('visual')} className="hover:text-ink">{visualResults.length} design check{visualResults.length === 1 ? '' : 's'}</button>}
      {spacingResults.length > 0 && <button type="button" onClick={() => setTab('spacing')} className="hover:text-ink">Spacing {passedSpacing}/{spacingResults.length}</button>}
      {!technical && anotherWay.length > 0 && (
        <button type="button" onClick={() => { setTab('all'); setFilter('all'); select(anotherWay[0].sequence, { reveal: true }); }} data-testid="found-another-way-count" className="inline-flex items-center gap-1 text-warning-fg hover:underline" title={FOUND_ANOTHER_WAY}>
          Page changed at {anotherWay.length} step{anotherWay.length === 1 ? '' : 's'}, still found
        </button>
      )}
      {technical && fallbackSteps > 0 && (
        <button type="button" onClick={() => setTab('locators')} className="inline-flex items-center gap-1 text-warning-fg hover:underline" title="The first locator recorded for each of these steps no longer matched the page, so another recorded locator was used or nothing matched. Open “How things were found (locators)” for the detail.">
          {fallbackSteps} step{fallbackSteps === 1 ? '' : 's'} needed a fallback
        </button>
      )}
      <span className="ml-auto hidden md:inline text-subtle">Steps sized by time taken</span>
    </>
  );

  if (notFound) return <EmptyState title="This run was not found" hint="It may have been deleted, or it belongs to another workspace." action={<Link to="/projects" className="text-brand-600 hover:underline">Go to projects</Link>} />;

  const actions = (
    <>
      {sessionId && <Link to={`/tests/${sessionId}`} data-testid="open-test" className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-line-strong text-sm font-medium text-ink hover:bg-raised">Open the test</Link>}
      {finished && results.length > 0 && (
        <Link to={`/runs/${runId}/report`} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md text-sm font-medium text-muted hover:text-ink hover:bg-raised"><BarChart3 className="w-4 h-4" aria-hidden /> View report</Link>
      )}
      {/* A failure of the site is worth a bug: not a run the site refused, and not one that broke off. */}
      {finished && sessionId && failedStep && !blocked && !viewOnly && (
        <Button variant="secondary" onClick={() => setReporting(true)} data-testid="report-bug"><Bug className="w-4 h-4" aria-hidden /> Report a bug</Button>
      )}
      {finished && (
        <Button variant="secondary" data-testid="download-junit" title="A results file in the JUnit format, which Zephyr, Xray, TestRail and most CI servers read" onClick={() => downloadJunit('run', runId!).catch(err => toast.error(err.message))}><FileCode2 className="w-4 h-4" aria-hidden /> Results file for other tools <span className="text-[11px] font-normal text-subtle">(JUnit)</span></Button>
      )}
      {results.length > 0 && (
        <Button variant="secondary" onClick={() => window.print()}><FileDown className="w-4 h-4" aria-hidden /> Export PDF</Button>
      )}
      {running && !loading && !viewOnly && (
        <Button variant="secondary" data-testid="stop-run" onClick={stop} disabled={stopping} title="Ends this run now. The steps it has done stay."><Square className="w-3.5 h-3.5" aria-hidden /> {stopping ? 'Stopping…' : 'Stop'}</Button>
      )}
      {sessionId && (finished || stopped) && (
        <Button onClick={runAgain} disabled={rerunning} title="Start this test again with the same screen size, environment and place to run"><RotateCw className="w-4 h-4" aria-hidden /> {rerunning ? 'Starting…' : 'Run again'}</Button>
      )}
      {(finished || runStatus === 'skipped') && !viewOnly && (
        <Button variant="ghost" data-testid="delete-run" disabled={deleting} onClick={removeRun} title="Delete this run and its screenshots. The test stays."><Trash2 className="w-4 h-4" aria-hidden /> Delete run</Button>
      )}
    </>
  );

  return (
    <div className="max-w-[1400px] mx-auto">
      {reporting && sessionId && failedStep && (
        <ReportBugDialog sessionId={sessionId} runId={runId!} onClose={() => setReporting(false)} input={{
          test: testTitle || 'A test', results, failed: failedStep, sentence: plainStep, expected: stepExpectation, happened: r => stepOutcome(r).summary,
          cause: verdict.lookAt != null && verdict.step === failedStep.sequence && results.some(r => r.sequence === verdict.lookAt) ? { step: results.find(r => r.sequence === verdict.lookAt)!, signIn: !!verdict.signIn, expectedSteps } : null,
          environment: environmentName, browser: browserOfRun(grid), device: device && device !== 'desktop' ? device : null, row: rowLabel, runUrl: `${window.location.origin}/runs/${runId}/results`,
        }} />
      )}
      <Crumbs projectId={project?.id} items={crumbsOf({ projectId: project?.id, projectName: project?.name, sessionId, testTitle, here: 'Run' })} />
      <RunHeader
        verdict={verdict} nothingChecked={noChecks} testTitle={testTitle} sessionId={sessionId} status={runStatus}
        device={device} grid={grid} execution={execution} computer={workerName} startedAt={startedAt} tookMs={tookMs}
        triggeredBy={startedByLabel(triggeredBy, startedByName)} matrixId={matrixId} batchId={batchId}
        environment={environmentName} dataRow={dataRowId ? rowLabel : null} browser={browserOfRun(grid)} screen={runScreen({ device_profile: device, viewport: atRecordedSize || execution === 'browser' ? viewport : null, screen: viewport, execution })} counts={counts}
        results={results} pending={missing} selected={tab === 'all' ? selected : null} onSelectStep={seq => select(seq, { reveal: true })}
        actions={actions} legend={legend}
      />

      {/* What stopped the run, said once, near the verdict. The full advice for a blocked
          page sits on the step that hit it. */}
      <div className="mt-5 space-y-3 empty:hidden">
        {triedAgain && (
          <Callout tone={triedAgain.tone} title={triedAgain.title}>
            <div data-testid="retried" className="space-y-1">
              {triedAgain.lines.map((line, i) => <p key={i}>{line}</p>)}
              <p className="text-muted">{triedAgain.note}</p>
            </div>
          </Callout>
        )}
        {movedToCloud && (
          <Callout tone="info" title={movedToCloud.title} className="no-print"><p data-testid="rerouted">{movedToCloud.detail}</p></Callout>
        )}
        {blocked && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-danger-border bg-danger-bg px-4 py-2.5 text-sm text-danger-fg no-print">
            <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden />
            <span className="flex-1 min-w-0"><span className="font-semibold">This site blocked the automated browser ({blocked.vendor})</span> at step {blocked.atStep}; later steps were not attempted.</span>
            {!(tab === 'all' && selected === blocked.atStep) && <Button size="sm" variant="secondary" onClick={() => select(blocked.atStep, { reveal: true })}>What to do</Button>}
          </div>
        )}
        {refusedCalls.length > 0 && !blocked && (
          <Callout tone="danger" title={`The site's bot protection refused ${refusedCalls.length === 1 ? 'something the page asked its server for' : `${refusedCalls.length} things the page asked its server for`} during this run (${refusedCalls[0].vendor})`} className="no-print">
            <p>The pages loaded, but these were answered with the protection's block page instead of the site's answer, so what depends on them did not happen:</p>
            <ul className="list-disc ml-5 mt-1 space-y-0.5">
              {refusedCalls.slice(0, 5).map((c, i) => <li key={i}>{technical ? <><span className="font-mono">{c.method} {c.address}</span> → {c.status}</> : <span title={`${c.method} ${c.address} → ${c.status}`}>{requestSentence(c.method, c.address)}</span>}{c.step != null ? <> at <button type="button" className="underline" onClick={() => select(c.step!, { reveal: true })}>step {c.step}</button></> : null}{c.reference ? <>, reference <span className="font-mono">{c.reference}</span></> : null}</li>)}
              {refusedCalls.length > 5 && <li>and {refusedCalls.length - 5} more (see “Sent and received”)</li>}
            </ul>
            <p className="mt-2">If this is your own site, ask its security team for a bypass header (add it under <Link to="/environments" className="underline">Environments → the environment → Advanced → Request headers</Link>) or to allow the address below. Or run it in your own browser with the Replayable Recorder.</p>
            {execution === 'hosted' ? <CloudAddressNote /> : workerAddress ? <CloudAddressNote own={workerAddress} /> : null}
          </Callout>
        )}
        {/* A run that starts from another (a helper's run): waits for it, was skipped because of it, or started from it. */}
        {planLeftOut && planLeftOut.helpers.length > 0 && (
          <Callout tone={planLeftOut.helpers.some(h => h.afterStatus === 'failed') ? 'warning' : 'info'} className="no-print" title="A helper was left out: its group ran it already">
            <span data-testid="run-plan-helper-left-out">
              {planLeftOut.helpers.map(h => (
                <span key={h.sequence} className="block">
                  “{h.helper}”: {h.afterStatus === 'failed' ? <>it failed in </> : <>it already ran in </>}<Link to={`/runs/${h.afterRun}/results`} className="underline">“{h.after}”</Link>, and runs once for this group. This test went on in the same browser.{(() => { const n = hiddenOf(Number(h.sequence)); return n.length ? ` Its ${n.length === 1 ? `step (${n[0]}) is` : `${n.length} steps (${n[0]} to ${n[n.length - 1]}) are`} not listed below.` : ''; })()}
                </span>
              ))}
            </span>
          </Callout>
        )}
        {planLeftOut && planLeftOut.steps.length > 0 && (
          <Callout tone="info" className="no-print" title={`${planLeftOut.steps.length} ${planLeftOut.steps.length === 1 ? 'step was' : 'steps were'} left out in this batch`}>
            <span data-testid="run-plan-left-out">{planLeftOut.plan ? `${planLeftOut.plan[0].toUpperCase()}${planLeftOut.plan.slice(1)}` : 'Its batch plan'} leaves out step{planLeftOut.steps.length === 1 ? '' : 's'} {planLeftOut.steps.join(', ')}, so {planLeftOut.steps.length === 1 ? 'it shows' : 'they show'} as turned off below. The test run on its own does every step.</span>
          </Callout>
        )}
        {startsFrom?.group && (
          <Callout tone={runStatus === 'skipped' ? 'warning' : 'info'} className="no-print" title={stopped ? 'This test was stopped' : runStatus === 'skipped' ? 'This test was skipped' : runStatus === 'queued' ? `Waiting for “${startsFrom.title}”, the test before it in its group` : `Went on from “${startsFrom.title}”`}>
            <span data-testid="run-group-from">
              {runStatus === 'skipped' ? (failureReason || 'The test before it in its group did not run.')
                : runStatus === 'queued' ? <>Its group runs in order on one computer, in one browser. It starts when “{startsFrom.title}” has ended, on the same computer.</>
                : <>It ran on the same computer and in the same browser as “{startsFrom.title}”, the test before it in its group, starting where that one ended.</>}
              {' '}<Link to={`/runs/${startsFrom.id}/results`} className="underline">Open that run</Link>
            </span>
          </Callout>
        )}
        {startsFrom && !startsFrom.group && (
          <Callout tone={runStatus === 'skipped' ? 'warning' : 'info'} className="no-print" title={stopped ? 'This test was stopped' : runStatus === 'skipped' ? 'This test was skipped' : runStatus === 'queued' ? `Waiting for “${startsFrom.title}”` : `Started from “${startsFrom.title}”`}>
            <p data-testid="starts-from">
              {runStatus === 'skipped' ? (failureReason || `“${startsFrom.title}” did not pass, and this test starts from it.`)
                : runStatus === 'queued' ? <>This test starts where the helper “{startsFrom.title}” leaves off: signed in, with the values it remembered. It runs once that helper has passed.</>
                : <>It began where the helper “{startsFrom.title}” left off: signed in, with the values it remembered.</>}
              {' '}<Link to={`/runs/${startsFrom.id}/results`} className="underline">Open the helper's run</Link>
            </p>
          </Callout>
        )}
        {/* The verdict already says why a run that did not start or stopped early failed;
            this is for a run with a failed step that also lost steps or carries a reason. */}
        {finished && failed > 0 && (missing > 0 || failureReason) && (
          <Callout tone="danger" title={missing > 0 ? `${results.length} of ${expectedSteps} steps reported` : 'This run did not finish normally'}>
            <p>
              {missing > 0 && <>{missing} {missing === 1 ? 'step has' : 'steps have'} no result, so the run is not counted as passed. </>}
              {failureReason && !/steps? reported a result/.test(failureReason) ? failureReason : missing > 0 ? 'The worker stopped or lost its connection before every step was reported. Run it again.' : null}
            </p>
          </Callout>
        )}
      </div>

      {/* What happened, in a few sentences, and a chat about it (services/runAiService.js). */}
      {finished && <div className="mt-5"><RunAiPanel runId={runId!} finished={finished} status={runStatus} /></div>}

      {/* What the run's design checks found, with a way to the first design that differs. */}
      <div className="mt-5 empty:hidden"><DesignReportSummary results={results} onSelect={seq => { setTab('all'); select(seq, { reveal: true }); }} /></div>

      {/* Views of the run */}
      <div className="mt-6 flex items-end gap-x-6 border-b border-line overflow-x-auto no-print" role="tablist" aria-label="Run results" onKeyDown={onTabKey}>
        <div className="flex gap-5">{resultTabs.map(tabButton)}</div>
        {showTechnicalTabs && <div role="group" aria-label="Technical details" className="flex gap-5 pl-5 border-l border-line my-2.5 [&>button]:-my-2.5">{technicalTabs.map(tabButton)}</div>}
        {/* The same switch as on the test page: selectors, the engine's messages, the locator and network logs. */}
        <TechnicalSwitch on={technical} onChange={(on) => { chooseTechnical(on); if (!on && technicalTabs.some(t => t.id === tab)) setTab('all'); }}
          title="For technical people: how the run found each thing on the page, and everything the page sent and received" className="ml-auto self-center pl-3" />
      </div>

      <div id="results-panel" role="tabpanel" aria-labelledby={`results-tab-${tab}`} className="mt-5 no-print">
        {tab === 'all' && (
          results.length === 0 ? (
            <div className="rounded-xl border border-line bg-card">
              {running
                ? <EmptyState icon={<Loader2 className="animate-spin" />} title={runStatus === 'queued' ? queued.title : 'Starting the browser'} hint={runStatus === 'queued' ? queued.hint : 'Steps appear here as they run. This page updates by itself.'} />
                : <EmptyState icon={<ListTree />} title="No step reported a result" hint={failureReason || 'The run ended before its first step. Run it again.'} />}
            </div>
          ) : (
            <div className="grid gap-5 lg:grid-cols-[minmax(280px,340px)_minmax(0,1fr)] items-start">
              <aside className="lg:sticky lg:-top-4 rounded-xl border border-line bg-card shadow-sm overflow-hidden">
                <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-line">
                  <span className="text-sm font-semibold text-ink pl-1">{shown.length === results.length ? `${results.length} ${results.length === 1 ? 'step' : 'steps'}` : `${shown.length} of ${results.length}`}</span>
                  <Segmented<StepFilter>
                    value={filter}
                    onChange={setFilter}
                    options={[
                      { value: 'all', label: 'All' },
                      ...(visualResults.length + spacingResults.length > 0 ? [{ value: 'functional' as const, label: 'Without design checks' }] : []),
                      { value: 'problems', label: <span data-testid="problems-filter">{problemsLabel}{problemCount ? <span className="ml-1 tabular-nums text-subtle">{problemCount}</span> : null}</span> },
                    ]}
                  />
                </div>
                <div className="max-h-[42vh] lg:max-h-[calc(100vh-170px)] overflow-y-auto">
                  {shown.length === 0
                    ? <p className="px-4 py-8 text-center text-sm text-muted">{filter === 'problems' ? 'No step failed or warned.' : 'No step to show.'}</p>
                    : <StepTimeline results={shown} pending={filter === 'all' ? missing : 0} running={running} selected={selected} onSelect={seq => select(seq, { reveal: true })} onKeyNav={onKeyNav} technical={technical} stuckStep={verdict.lookAt ?? null} />}
                </div>
                <div className="hidden lg:flex items-center gap-1.5 px-4 py-2 border-t border-line text-[11px] text-subtle">
                  <kbd className="px-1 rounded border border-line bg-raised font-sans">↑</kbd><kbd className="px-1 rounded border border-line bg-raised font-sans">↓</kbd> move
                  <span className="mx-1">·</span><kbd className="px-1 rounded border border-line bg-raised font-sans">Enter</kbd> zoom screenshot
                </div>
              </aside>
              <div ref={detailRef} className="min-w-0 scroll-mt-4 rounded-xl border border-line bg-card shadow-sm p-4 sm:p-6">
                {selResult && (
                  <StepDetail
                    computer={workerName}
                    key={selResult.id}
                    result={selResult}
                    prevSequence={selIndex > 0 ? results[selIndex - 1].sequence : null}
                    index={selIndex}
                    count={Math.max(results.length, expectedSteps ?? 0)}
                    lastStep={allResults.length !== results.length ? Math.max(allResults.length, expectedAll ?? 0) : undefined}
                    startMs={times[selIndex]?.start ?? 0}
                    execution={execution}
                    network={network}
                    sites={sites}
                    refusedCalls={refusedCalls}
                    blocked={blocked}
                    sessionId={sessionId}
                    failWhen={testFailWhen}
                    workerAddress={workerAddress}
                    made={made}
                    onPrev={selIndex > 0 ? () => select(results[selIndex - 1].sequence) : undefined}
                    onNext={selIndex < results.length - 1 ? () => select(results[selIndex + 1].sequence) : undefined}
                    onOpenViewer={() => setViewer(true)}
                    onOpenNetwork={seq => { setNetworkStep(seq); setTab('network'); }}
                    onOpenLocators={() => setTab('locators')}
                    technical={technical}
                    cause={verdict.lookAt != null && selResult.sequence === verdict.step ? results.find(r => r.sequence === verdict.lookAt) ?? null : null}
                    didNotMoveOn={verdict.lookAt != null && selResult.sequence === verdict.lookAt}
                    onSelectStep={select}
                  />
                )}
              </div>
            </div>
          )
        )}
        {tab === 'functional' && <div className="bg-card rounded-xl border border-line overflow-hidden"><FunctionalResultsTable results={functionalResults} execution={execution} /></div>}
        {tab === 'visual' && visualResults.length > 0 && <VisualGroups results={visualResults} />}
        {tab === 'spacing' && spacingResults.length > 0 && <div className="space-y-4">{spacingResults.map(r => <SpacingCheckCard key={r.id} result={r} />)}</div>}
        {tab === 'locators' && <div className="bg-card rounded-xl border border-line overflow-hidden"><LocatorLogTable runId={runId!} results={results} /></div>}
        {/* Every request the run's browser made (runner/src/engine/networkInspector.js). */}
        {tab === 'network' && <div className="bg-card rounded-xl border border-line overflow-hidden"><NetworkInspector runId={runId!} results={results} finished={finished} execution={execution} source={network} initialStep={networkStep} /></div>}
      </div>

      {viewer && selResult && screenshotRef(selResult) && (
        <ScreenshotViewer
          computer={workerName}
          src={screenshotRef(selResult)!.src}
          title={`Step ${selResult.sequence} · ${plainStep(selResult)}`}
          onClose={() => setViewer(false)}
          onPrev={shotAt > 0 ? () => select(shotSteps[shotAt - 1].sequence) : undefined}
          onNext={shotAt >= 0 && shotAt < shotSteps.length - 1 ? () => select(shotSteps[shotAt + 1].sequence) : undefined}
        />
      )}

      {/* Print: every step, then the checks */}
      <div className="hidden print:block mt-6">
        <div className="bg-card rounded-lg border mb-6"><FunctionalResultsTable results={results} execution={execution} /></div>
        {visualResults.length > 0 && (
          <div className="space-y-4 mt-6">
            <h3 className="text-lg font-semibold text-ink">Design checks</h3>
            {visualResults.map(r => <VisualComparisonCard key={r.id} result={r} />)}
          </div>
        )}
        {spacingResults.length > 0 && (
          <div className="space-y-4 mt-6">
            <h3 className="text-lg font-semibold text-ink">Spacing checks</h3>
            {spacingResults.map(r => <SpacingCheckCard key={r.id} result={r} />)}
          </div>
        )}
      </div>
    </div>
  );
}
