import { useEffect, useState, useRef, type ReactNode } from 'react';
import { batchBugWords, jiraScopeLabel, jiraUrl, useJira } from '../lib/jira';
import { useParams, useNavigate, Link } from 'react-router';
import { downloadJunit, fetchRunBatch, stopBatch, rerunFailedOfBatch, rerunGroupOfBatch } from '../lib/api';
import type { RunBatchSummary, RunBatchRunRow, RunBatchSkipRow } from '../lib/api';
import { groupByCause } from '../lib/runAi';
import { FileCode2, RotateCw, Sparkles, Square } from 'lucide-react';
import { Button, Badge, StatusBadge, Callout, usePageTitle, runLabel, runWhy, shownRunStatus } from '../ui';
import { toast } from 'sonner';
import { plainStep } from '../lib/stepLabels';
import { stepOutcome, computerWaitWords, COMPUTER_WAIT_TITLE } from '../lib/runTrace';
import { checksLine, countsOfRun, COUNT_RULE } from '../lib/runCounts';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../ui/confirm';
import { hadEnded, stoppedAfter, stopBatchConfirm, stoppedBatchLine, NOTHING_RAN, NO_CHECKS_MEANS, ranButCheckedNothing, ranWithoutChecksLine, testsPassedLine } from '../lib/runWords';
import { issueWords } from '../lib/knownFault';
import { formatDuration } from '../lib/utils';
import { runTookMs, runsTookMs } from '../lib/runTime';
import { gridLabel } from '../components/GridBadge';
import { batchScreen, runScreen, EACH_AS_RECORDED } from '../lib/screenWords';
import { DEVICE_LABEL, engineName } from '../lib/browserNames';
import { toastError } from '../lib/planToast';
import { StopBatchCount, overOf } from '../components/StopBatchCount';

/** What became of a failed run in a batch that asked for Jira bugs: its bug, the bug of the same failure, or why none. */
function BugOf({ mark, stopped, siteUrl }: { mark: string | null | undefined; stopped: boolean; siteUrl?: string }) {
  const w = batchBugWords(mark);
  if (!w) return mark || stopped ? null : <div className="text-xs text-subtle">Jira bug on its way…</div>;
  const href = w.key && siteUrl ? jiraUrl(`${siteUrl.replace(/\/$/, '')}/browse/${w.key}`) : undefined;
  return <div className="text-xs text-muted">{w.text}{w.key && <> {href ? <a href={href} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">{w.key}</a> : w.key}</>}</div>;
}

export function BatchReport() {
  usePageTitle('Batch');
  const { batchId } = useParams();
  const navigate = useNavigate();
  const [starting, setStarting] = useState(false);
  const { viewOnly } = useAuth();
  const confirm = useConfirm();
  const [stopping, setStopping] = useState(false);
  const [readAgain, setReadAgain] = useState(0);   // reads the batch at once after Stop
  const [batch, setBatch] = useState<RunBatchSummary | null>(null);
  const site = useJira()?.site;
  const [runs, setRuns] = useState<RunBatchRunRow[]>([]);
  const [skipped, setSkipped] = useState<RunBatchSkipRow[]>([]);
  const [error, setError] = useState('');
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!batchId) return;
    const currentBatchId = batchId;
    const openedAt = Date.now();
    let cancelled = false;

    async function load() {
      try {
        const data = await fetchRunBatch(currentBatchId);
        if (cancelled) return;
        setBatch(data.batch);
        setRuns(data.runs);
        setSkipped(data.skipped);
        // Jira bugs asked for are made within a minute or so of a run failing: kept being read until
        // each failed run says its bug (for five minutes at most).
        const bugsComing = !!data.batch.jira_bugs && !data.batch.jira_bugs.stopped && data.runs.some(r => r.status === 'failed' && !r.jira_bug) && Date.now() - openedAt < 5 * 60_000;
        if (data.batch.status !== 'running' && !bugsComing && intervalRef.current) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }
      } catch (err: any) {
        if (!cancelled) setError(err.message || 'Failed to load batch');
      }
    }

    load();
    intervalRef.current = setInterval(load, 2000);
    return () => {
      cancelled = true;
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [batchId, readAgain]);

  // Stop: what has finished keeps its result, what is going ends, what waits never starts.
  async function stop(done: number) {
    if (!batchId || stopping || !(await confirm({ ...stopBatchConfirm(done, runs.length), message: <StopBatchCount done={done} of={runs.length} read={() => fetchRunBatch(batchId).then(d => overOf(d.runs))} /> }))) return;
    setStopping(true);
    try {
      const out = await stopBatch(batchId);
      if (out.already) toast.info(hadEnded('batch')); else toast.success('The batch is stopped');
      setReadAgain(n => n + 1);
    } catch (err: any) { toast.error(err.message || 'The batch could not be stopped', { duration: 8000 }); }
    finally { setStopping(false); }
  }

  // The failed tests again, as a batch of their own; this one keeps its results.
  async function rerunFailed() {
    if (!batchId || starting) return;
    setStarting(true);
    try {
      const next = await rerunFailedOfBatch(batchId);
      toast.success(`${next.started} ${next.started === 1 ? 'run was' : 'runs were'} started again${next.skipped.length ? `; ${next.skipped.length} left out` : ''}`);
      setBatch(null); setRuns([]); setSkipped([]);
      navigate(`/batches/${next.batchId}`);
    } catch (err: any) {
      toastError(err, 'The runs could not be started', { duration: 8000 });
    } finally {
      setStarting(false);
    }
  }

  // "Run this group again" (batch plans): that group alone, as a new batch.
  async function rerunGroup(key: string) {
    if (!batchId || starting) return;
    setStarting(true);
    try {
      const next = await rerunGroupOfBatch(batchId, key);
      toast.success(`The group was started again: ${next.started} ${next.started === 1 ? 'test' : 'tests'}`);
      setBatch(null); setRuns([]); setSkipped([]);
      navigate(`/batches/${next.batchId}`);
    } catch (err: any) {
      toastError(err, 'The group could not be started', { duration: 8000 });
    } finally {
      setStarting(false);
    }
  }

  if (error) return <div className="p-6 text-danger-fg">{error}</div>;
  if (!batch) return <div className="p-6 text-subtle">Loading…</div>;

  // The steps its page lists: without those of a helper its group ran already.
  const stepsOf = (r: RunBatchRunRow) => Math.max(0, (r.result_count || 0) - (r.helper_left_count || 0));
  // How one run went, said the same wherever the run is listed (in its group, or in the list of tests on
  // their own): the verdict, its steps and checks, and for a failure the step it failed at.
  const outcome = (r: RunBatchRunRow, verdict = true) => (
    <>
                {verdict && <StatusBadge status={shownRunStatus(r)} label={runLabel(r)} title={runWhy(r)} />}
                {r.stopped_at && <span className="text-xs text-muted" data-testid="batch-run-stopped-after"> {stoppedAfter(r.result_count || 0, r.expected_steps)}</span>}
                {(r.status === 'completed' || r.status === 'failed') && countsOfRun(r) && <span className="text-xs text-muted" title={COUNT_RULE}>{verdict ? ' ' : ''}{stepsOf(r)} {stepsOf(r) === 1 ? 'step' : 'steps'} · <span className={ranButCheckedNothing(r) ? 'text-warning-fg font-medium' : undefined}>{checksLine(countsOfRun(r)!)}</span></span>}
                {(r.status === 'completed' || r.status === 'failed') && runTookMs(r) != null && <span className="text-xs text-muted tabular-nums" data-testid="batch-run-took">{countsOfRun(r) ? ' · ' : ' '}Took {formatDuration(runTookMs(r))}</span>}
                {/* The sentence the run's own page leads with: the step it failed at and what happened there. */}
                {r.status === 'failed' && r.failure_line ? (
                  <div className="text-xs text-danger-fg max-w-md break-words" data-testid="batch-failing-sentence">
                    <Link to={`/runs/${r.id}/results${r.first_failure ? `#step-${r.first_failure.sequence}` : ''}`} className="hover:underline">{r.failure_line}</Link>
                  </div>
                ) : r.status === 'failed' && r.first_failure && (
                  <div className="text-xs text-danger-fg max-w-md break-words" data-testid="batch-failing-sentence">
                    <Link to={`/runs/${r.id}/results#step-${r.first_failure.sequence}`} className="hover:underline">Failed at step {r.first_failure.sequence}, {plainStep(r.first_failure)}</Link>: {stepOutcome(r.first_failure).summary}
                  </div>
                )}
                {r.status === 'failed' && r.failure_reason && !r.failure_line && <div className="text-xs text-danger-fg">{issueWords(r.failure_reason)}</div>}
                {r.status === 'failed' && batch.jira_bugs && <BugOf mark={r.jira_bug} stopped={!!batch.jira_bugs.stopped} siteUrl={site?.url} />}
                {r.ai_status === 'ready' && r.ai_headline && <div className="text-xs text-muted max-w-md" title="From this run's AI summary">{r.ai_headline}</div>}
                {(r.ai_status === 'queued' || r.ai_status === 'working') && <div className="text-xs text-subtle">Writing the AI summary…</div>}
    </>
  );

  const causes = groupByCause(runs);
  // Runs of one test in several engines, grouped (only when the batch was run per engine).
  const tests: { session_id: string; session_title: string; project_name: string; runs: RunBatchRunRow[] }[] = [];
  if (runs.some(r => r.grid)) {
    for (const r of runs) {
      let t = tests.find(x => x.session_id === r.session_id);
      if (!t) { t = { session_id: r.session_id, session_title: r.session_title, project_name: r.project_name, runs: [] }; tests.push(t); }
      t.runs.push(r);
    }
  }
  // A batch plan's batch: the runs of its groups are shown in their group, and only there; the others under them.
  const grouped = runs.some(r => r.group_key);
  const alone = runs.filter(r => !r.group_key);
  // Run once per browser: the figures count runs, and say so.
  const inBrowsers = new Set(runs.filter(r => r.grid).map(r => gridLabel(r.grid))).size;
  const aloneTests = new Set(alone.map(r => `${r.session_id}|${r.label || ''}`)).size;
  const failedCount = runs.filter(r => r.status === 'failed').length;
  // Tests that did their steps and checked nothing (a recorded test without a check, or one from code): they
  // passed with nothing checked; the headline says so in amber ("2 of 6 tests passed. 1 of those has no checks") and links to how a check is added.
  const emptyCount = runs.filter(ranButCheckedNothing).length;
  const faultCount = runs.filter(r => r.status === 'completed' && r.known_fault).length;
  // A test passed when its run completed with its checks holding: not one that checked nothing, not one that passed over a known issue.
  const passedCount = runs.filter(r => r.status === 'completed' && !ranButCheckedNothing(r) && !r.known_fault).length;
  const finishedCount = runs.filter(r => r.status === 'completed' || r.status === 'failed' || r.status === 'skipped').length;
  // Stopped by a person: `ended` had their result by then.
  const stoppedCount = runs.filter(r => r.stopped_at).length;
  const againWhat = [failedCount ? 'failed' : '', stoppedCount ? 'stopped' : ''].filter(Boolean).join(' and ');
  const ended = runs.filter(r => r.status === 'completed' || r.status === 'failed').length;
  const nothingRan = batch.status !== 'running' && runs.length === 0;
  const anyStory = runs.some(r => r.stories && r.stories.length > 0);
  const statusColor = nothingRan || (batch.stopped_at && !failedCount) ? 'text-warning-fg' : batch.status === 'completed' ? (emptyCount || faultCount ? 'text-warning-fg' : 'text-success-fg') : batch.status === 'failed' ? 'text-danger-fg' : 'text-warning-fg';

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <nav aria-label="Breadcrumb" className="text-sm mb-3"><Link to="/batches" className="text-brand-600 hover:underline">Batches</Link></nav>
      <h1 className="text-xl font-semibold text-ink mb-1">
        {batch.saved_batch_name ? 'Batch plan' : 'Batch'}: {batch.saved_batch_name ? batch.saved_batch_name : batch.jira_scope ? jiraScopeLabel(batch.jira_scope) : batch.story ? `Story: ${batch.story}` : batch.tag ? `Tag: ${batch.tag}` : 'All tests'} · {batch.environment_name}{batch.triggered_by === 'rerun' ? (batch.saved_batch_name ? ' · run again' : ' · the failed ones again') : ''}
      </h1>
      {batch.saved_batch_id && <p className="text-xs text-muted mb-1" data-testid="batch-plan-link"><Link to={`/batches/plans/${batch.saved_batch_id}`} className="text-brand-600 hover:underline">Open the batch plan</Link> to change which tests run, their order, or how they run.</p>}
      {/* The screen the tests ran on, by its numbers (review 2026-12-07, N5/N6): one size when every run had it, "as recorded" when each test took its own. */}
      {batchScreen(runs, batch.device_profile) && <p className="text-xs text-muted mb-1" data-testid="batch-screen">{DEVICE_LABEL}: <span className="text-ink">{batchScreen(runs, batch.device_profile)}</span></p>}
      {/* One line that says how it went (the usability review of 2026-12-06, B10): how many tests passed and how long
          it took. A batch in which nothing could run is not "Failed": nothing was tested, and the box below says why. */}
      <p className={`text-sm font-medium mb-1 ${statusColor}`} data-testid="batch-headline">
        {batch.status === 'running' ? `${batch.waiting_for_computer ? 'Waiting' : 'Running'}: ${finishedCount} of ${runs.length} ${new Set(runs.map(r => r.session_id)).size < runs.length ? 'test runs have' : runs.length === 1 ? 'test has' : 'tests have'} finished`
          : nothingRan ? NOTHING_RAN
          : batch.stopped_at ? stoppedBatchLine(batch.stopped_by_name, ended, runs.length, passedCount + emptyCount + faultCount, emptyCount)
          : [emptyCount ? ranWithoutChecksLine(passedCount + emptyCount, runs.length, emptyCount) : inBrowsers > 1 ? `${passedCount} of ${runs.length} runs passed (${tests.length} ${tests.length === 1 ? 'test' : 'tests'}, each in ${inBrowsers} browsers)` : testsPassedLine(passedCount, runs.length)].filter(Boolean).join(' · ')}
      </p>
      {batch.status !== 'running' && emptyCount > 0 && (
        <p className="text-sm text-warning-fg mb-1" data-testid="batch-no-checks">{NO_CHECKS_MEANS} <Link to="/guide#checks" className="underline hover:text-ink">How to add a check</Link></p>
      )}
      <p className={`text-xs text-muted ${batch.took_ms != null ? 'mb-1' : 'mb-6'}`} data-testid="batch-breakdown">
        {nothingRan ? 'No test was run, so nothing passed and nothing failed.'
          : [failedCount ? `${failedCount} failed` : '', stoppedCount ? `${stoppedCount} stopped` : '', faultCount ? `${faultCount} passed with a known issue` : '', skipped.length ? `${skipped.length} left out (see below)` : ''].filter(Boolean).join(' · ')
            || (batch.status === 'running' ? 'This page follows the batch as it goes.' : emptyCount || batch.stopped_at ? '' : 'Every test passed.')}
      </p>
      {batch.took_ms != null && <p className="text-sm text-muted mb-6" data-testid="batch-took" title="From the start of the first test to the end of the last one. Tests that ran at the same time are not added up.">Time taken: <span className="text-ink tabular-nums">{formatDuration(batch.took_ms)}</span></p>}
      {/* Said once, here, not on each row: nothing can take the runs that wait until the app is open. */}
      {batch.status === 'running' && batch.waiting_for_computer && <div className="mb-4" data-testid="batch-waiting-computer"><Callout tone="warning" title={COMPUTER_WAIT_TITLE}><p>{computerWaitWords(batch.waiting_for_computer, true)}</p></Callout></div>}
      {/* A batch that started no run says why (run_batches.failure_reason): no test failed, none could run. */}
      {runs.length === 0 && batch.failure_reason && <div className="mb-6" data-testid="batch-did-not-run"><Callout tone="warning" title="Why nothing ran"><p>{batch.failure_reason}</p></Callout></div>}
      {batch.jira_bugs && (
        <div className="mb-6" data-testid="batch-jira-bugs">
          <p className="text-sm text-muted">A Jira bug for each failed test{batch.jira_bugs.space ? <> in {batch.jira_bugs.space}{batch.jira_bugs.kind ? <> as {batch.jira_bugs.kind}</> : null}</> : null}{batch.jira_bugs.by ? <>, made as {batch.jira_bugs.by}</> : null}: asked for when this batch started. Each failed run below says its bug.</p>
          {batch.jira_bugs.stopped && <Callout tone="warning" title="No more Jira bugs are made for this batch"><p>{batch.jira_bugs.stopped.words}</p></Callout>}
        </div>
      )}
      {batch.status === 'running' && !viewOnly && (
        <div className="mb-6"><Button variant="secondary" data-testid="stop-batch" onClick={() => stop(finishedCount)} disabled={stopping} title="Ends the batch now. The tests that have finished keep their results."><Square className="w-3.5 h-3.5" aria-hidden /> {stopping ? 'Stopping…' : 'Stop batch'}</Button></div>
      )}
      {batch.status !== 'running' && (failedCount > 0 || stoppedCount > 0) && !viewOnly && (
        <div className="mb-6"><Button data-testid="batch-run-again" onClick={rerunFailed} disabled={starting} title={batch.saved_batch_name ? 'The whole batch plan runs again, as a new batch; to run one group, use “Run this group again” on it. This one keeps its results.' : `Starts the ${againWhat} ones again as a new batch. This one keeps its results.`}><RotateCw className="w-4 h-4" aria-hidden /> {starting ? 'Starting…' : batch.saved_batch_name ? 'Run the plan again' : `Run the ${againWhat} ones again`}</Button></div>
      )}

      {batch.status !== 'running' && runs.length > 0 && (
        <div className="mb-6"><Button variant="secondary" data-testid="batch-junit" title="A results file in the JUnit format (XML), which Zephyr, Xray, TestRail and most build servers read. Xray refuses a file that names a test case it does not know." onClick={() => downloadJunit('batch', batchId!).catch(err => toast.error(err.message))}><FileCode2 className="w-4 h-4" aria-hidden /> Download results for other tools <span className="text-[11px] font-normal text-subtle">(JUnit)</span></Button></div>
      )}
      {causes.length > 0 && (
        <div className="bg-card border rounded-lg p-4 mb-6">
          <h2 className="text-sm font-semibold text-ink mb-2 flex items-center gap-1.5"><Sparkles className="w-4 h-4 text-brand-600" /> Why runs failed</h2>
          {/* A group is a kind of cause and a count. Each run keeps its OWN sentence: two
              runs under one label can have failed for different reasons. */}
          <ul className="space-y-3">
            {causes.map(g => (
              <li key={g.category} className="text-sm">
                <div className="font-medium text-ink">{g.label} <span className="font-normal text-muted">· {g.count} of {failedCount} failed {failedCount === 1 ? 'run' : 'runs'}</span></div>
                <ul className="mt-1 space-y-1">
                  {g.runs.map(r => (
                    <li key={r.id} className="text-[13px] leading-snug">
                      <Link to={`/runs/${r.id}/results`} className="text-brand-600 hover:underline">{r.session_title}</Link>
                      {r.ai_headline && <span className="text-muted">: {r.ai_headline}</span>}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          <p className="text-xs text-subtle mt-3">Grouped by the kind of cause in each run's AI summary; the sentence beside a run is that run's own. Open a run to read it in full.</p>
        </div>
      )}

      {/* A batch run once per browser engine: one row per test, one mark per engine. */}
      {tests.length > 0 && (
        <>
          <h2 className="text-sm font-semibold text-ink">At a glance: each test in each browser ({tests.length} {tests.length === 1 ? 'test' : 'tests'})</h2>
          <p className="text-xs text-muted mt-0.5 mb-2">Every test of this batch, in a group or not. Why a run failed is said below.</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm mb-8 border-collapse">
              <thead>
                <tr className="text-left text-muted border-b">
                  <th className="py-2">Test</th>
                  <th className="py-2">Project</th>
                  <th className="py-2">Browsers</th>
                </tr>
              </thead>
              <tbody>
                {tests.map(t => (
                  <tr key={t.session_id} className="border-b">
                    <td className="py-2"><Link to={`/tests/${t.session_id}`} className="text-brand-600 hover:underline">{t.session_title}</Link></td>
                    <td className="py-2 text-subtle">{t.project_name}</td>
                    <td className="py-2">
                      <div className="flex flex-wrap gap-1.5">
                        {t.runs.map(r => {
                          const empty = shownRunStatus(r) === 'warned';
                          const tone = empty ? 'bg-warning-bg text-warning-fg border-warning-border' : r.status === 'completed' ? 'bg-success-bg text-success-fg border-success-border' : r.status === 'failed' ? 'bg-danger-bg text-danger-fg border-danger-border' : 'bg-warning-bg text-warning-fg border-warning-border';
                          const word = empty ? runLabel(r).toLowerCase() : r.status === 'completed' ? 'passed' : r.stopped_at ? 'stopped' : r.status;
                          return (
                            <Link key={r.id} to={`/runs/${r.id}/results`} title={r.status === 'failed' && r.failure_reason ? r.failure_reason : `${gridLabel(r.grid)}: ${word}`}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-xs font-medium hover:underline ${tone}`}>
                              <span aria-hidden="true">{empty ? '!' : r.status === 'completed' ? '✓' : r.status === 'failed' ? '✗' : '·'}</span> {gridLabel(r.grid)}<span className="sr-only">: {word}</span>
                            </Link>
                          );
                        })}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <PlanGroups runs={runs} starting={starting} onRerun={rerunGroup} outcome={outcome} alone={aloneTests} />

      <h2 className={alone.length ? 'text-sm font-semibold text-ink' : 'hidden'} data-testid="batch-tests-heading">{grouped ? `Tests on their own (${aloneTests})` : `Tests in this batch (${aloneTests})`}</h2>
      {alone.length > 0 && (grouped || inBrowsers > 1) && <p className="text-xs text-muted mt-0.5">{grouped ? 'Not in a group: each ran by itself in a fresh browser' : 'Each ran by itself in a fresh browser'}{inBrowsers > 1 ? `, once in each of the ${inBrowsers} browsers (${alone.length} runs).` : '.'}</p>}
      <div className={alone.length ? 'overflow-x-auto mt-2' : 'hidden'}>
      {/* On a phone each test is a block of lines: side by side its name was squashed and "Open the run" cut off. */}
      <table className="w-full text-sm mb-8 border-collapse">
        <thead className="max-sm:hidden">
          <tr className="text-left text-muted border-b">
            <th className="py-2">Test</th>
            <th className="py-2 pr-6">Project</th>
            {anyStory && <th className="py-2">Story</th>}
            <th className="py-2">Result</th>
            <th className="py-2"></th>
          </tr>
        </thead>
        <tbody>
          {alone.map(r => (
            <tr key={r.id} className="border-b max-sm:block max-sm:py-2">
              <td className="py-2 max-sm:block max-sm:py-0.5"><Link to={`/tests/${r.session_id}`} className="text-brand-600 hover:underline">{r.session_title}</Link>{r.label && <span className="text-xs text-muted"> · {r.label}</span>}{r.grid && <span className="text-xs text-muted"> · {gridLabel(r.grid)}</span>}{batchScreen(runs, batch.device_profile) === EACH_AS_RECORDED && runScreen(r) && <span className="block text-xs text-muted" data-testid="batch-run-screen">{runScreen(r)}</span>}</td>
              <td className="py-2 pr-6 text-subtle whitespace-nowrap max-sm:block max-sm:py-0.5 max-sm:text-xs">{r.project_name}</td>
              {anyStory && <td className={`py-2 text-subtle max-sm:py-0.5 max-sm:text-xs ${r.stories?.length ? 'max-sm:block' : 'max-sm:hidden'}`}>{r.stories && r.stories.length > 0 ? r.stories.join(', ') : 'None'}</td>}
              <td className="py-2 max-sm:block max-sm:py-0.5">{outcome(r)}</td>
              <td className="py-2 whitespace-nowrap max-sm:block max-sm:py-0.5"><Link to={`/runs/${r.id}/results`} className="text-brand-600 hover:underline">Open the run →</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>

      {skipped.length > 0 && (
        <>
          <h2 className="text-sm font-semibold text-ink mb-2">Left out ({skipped.length})</h2>
          <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="text-left text-muted border-b">
                <th className="py-2">Test</th>
                <th className="py-2">Project</th>
                <th className="py-2">Reason</th>
              </tr>
            </thead>
            <tbody>
              {skipped.map(s => (
                <tr key={s.session_id} className="border-b">
                  <td className="py-2"><Link to={`/tests/${s.session_id}`} className="text-brand-600 hover:underline">{s.session_title}</Link></td>
                  <td className="py-2 text-subtle">{s.project_name}</td>
                  <td className="py-2 text-warning-fg">{s.reason === 'session has no steps' ? 'It has no steps yet' : s.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </>
      )}
    </div>
  );
}

// The groups of a batch plan's batch (batch plans, part 5): each group's tests in their order, on one computer,
// what the plan left out of each, why one did not run, and "Run this group again".
function PlanGroups({ runs, starting, onRerun, outcome, alone }: { runs: RunBatchRunRow[]; starting: boolean; onRerun: (key: string) => void; outcome: (r: RunBatchRunRow, verdict?: boolean) => ReactNode; alone: number }) {
  const groups = new Map<string, RunBatchRunRow[]>();
  for (const r of runs) if (r.group_key) groups.set(r.group_key, [...(groups.get(r.group_key) || []), r]);
  // A group run in several browsers is one group, with a card per browser.
  const distinct = new Set([...groups.keys()].map(k => k.replace(/:e\d+$/, ''))).size;
  if (!groups.size) return null;
  return (
    <section className="mb-6" aria-label="Groups" data-testid="batch-groups">
      <h2 className="text-sm font-semibold text-ink">Groups ({distinct}){groups.size > distinct ? `, each run once in every browser` : ''}</h2>
      <p className="text-xs text-muted mt-0.5 mb-3">Each group ran its tests one after another in the same browser, also after a failure.{alone > 0 ? ` The ${alone === 1 ? 'test' : `${alone} tests`} that ran on ${alone === 1 ? 'its' : 'their'} own ${alone === 1 ? 'is' : 'are'} listed under the groups.` : ''}</p>
      <div className="space-y-3">
        {[...groups].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).map(([key, list]) => {
          const ordered = [...list].sort((a, b) => (a.group_pos ?? 0) - (b.group_pos ?? 0));
          const ref = ordered[0].group_ref;
          // A copy's runs are labelled "<copy> · <row>": the heading is the copy, the badge its row.
          const label = ref?.copy ? ordered[0].label || '' : '';
          const row = ref?.row ?? (ref?.copy && label.startsWith(`${ref.copy} · `) ? label.slice(ref.copy.length + 3) : null);
          const busy = ordered.some(r => r.status === 'queued' || r.status === 'running');
          return (
            <div key={key} className="border border-line rounded-md bg-card" data-testid="batch-group">
              <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-line bg-raised/60 rounded-t-md">
                <span className="text-sm font-semibold text-ink">{ref?.copy || ref?.name || 'Group'}</span>
                {ref?.engine && <Badge tone="neutral" title="The plan runs in several browsers: this group ran once in each, from its first test to its last.">{engineName(ref.engine)}</Badge>}
                {ref?.copy && <Badge tone="info" title={`The group “${ref.name}” with a row of its dataset`}>{row ? `Data row: ${row}` : 'With data'}</Badge>}
                {!busy && runsTookMs(ordered) != null && <span className="text-xs text-muted tabular-nums" data-testid="batch-group-took">Took {formatDuration(runsTookMs(ordered))}</span>}
                <Button size="sm" variant="ghost" className="ml-auto" disabled={busy || starting} title={busy ? 'It is still running' : 'Runs this group alone again, as a new batch. This one keeps its results.'} onClick={() => onRerun(key)}>
                  <RotateCw className="w-3.5 h-3.5" aria-hidden /> Run this group again
                </Button>
              </div>
              <ol className="divide-y divide-line">
                {ordered.map((r, i) => {
                  const helpers = (r.left_out || []).filter(x => x.helper);
                  const steps = (r.left_out || []).filter(x => !x.helper);
                  return (
                    <li key={r.id} className="flex max-sm:flex-wrap items-start gap-3 max-sm:gap-y-1 px-3 py-2.5 text-sm" data-testid="batch-group-run">
                      <span className="grid place-items-center w-6 h-6 shrink-0 rounded-full bg-raised border border-line text-xs font-medium text-muted" aria-hidden>{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <Link to={`/tests/${r.session_id}`} className="text-brand-600 hover:underline">{r.session_title}</Link>
                          {r.group_ref?.own && <Badge tone="info" title="This test ran with a dataset row of its own in this group">{r.group_ref.own}</Badge>}
                          {/* The data row, when the heading does not say it (a test's own Data list). */}
                          {!ref?.copy && r.label && r.label !== r.group_ref?.own && <span className="text-xs text-muted" data-testid="batch-group-row">{r.label}</span>}
                          <StatusBadge status={shownRunStatus(r)} label={runLabel(r)} title={runWhy(r)} />
                          {steps.length > 0 && <Badge tone="warning">{steps.length === 1 ? `Step ${steps[0].sequence} left out by the plan` : `Steps ${steps.map(x => x.sequence).join(', ')} left out by the plan`}</Badge>}
                          {helpers.map(h => <Badge key={h.sequence} tone="neutral">“{h.helper}” skipped: it ran in “{h.after}”</Badge>)}
                        </div>
                        <div className="mt-0.5">{outcome(r, false)}</div>
                        {r.status === 'skipped' && r.failure_reason && <span className="block text-xs text-warning-fg">{r.failure_reason}</span>}
                      </div>
                      {(r.status !== 'skipped' || (r.stopped_at && r.started_at)) && <Link to={`/runs/${r.id}/results`} className="shrink-0 whitespace-nowrap max-sm:w-full max-sm:pl-9 text-brand-600 hover:underline">Open the run →</Link>}
                    </li>
                  );
                })}
              </ol>
            </div>
          );
        })}
      </div>
    </section>
  );
}
