import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router';
import { Crumbs, crumbsOf } from '../components/Crumbs';
import { fetchReport, fetchRun, fetchRunResults } from '../lib/api';
import { PieChart, Pie, Cell, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';
import { formatPercent } from '../lib/utils';
import type { Report as ReportType } from '../types';
import { runVerdict, stepOutcome, startedByLabel } from '../lib/runTrace';
import type { RunResult } from '../types';
import { plainStep } from '../lib/stepLabels';
import { countRun, countsLine, checksPassedWords, COUNT_RULE } from '../lib/runCounts';
import { faultOf } from '../lib/knownFault';
import { browserOfRun, DEVICE_LABEL } from '../lib/browserNames';
import { runScreen } from '../lib/screenWords';

import { tokens } from '../design/tokens';
import { Callout, NOTHING_CHECKED, NOTHING_CHECKED_WHY, KNOWN_FAULT, knownFaultWhy, usePageTitle } from '../ui';
const COLORS: Record<string, string> = { Passed: tokens.status.success.solid, Failed: tokens.status.danger.solid, 'Not run': tokens.neutral[400], 'Turned off': tokens.neutral[400] };

// The report of one run. Since the usability review of 2026-12-06 (B10, C1, C4, C9) it says what the run
// page says: the same verdict and step number, each failed step with its number and name (linked to the
// step on the run page), steps and checks counted apart, and where, in what and by whom it ran. The
// design cards show only for a run that had design checks.
export function ReportPage() {
  const { runId } = useParams();
  const [run, setRun] = useState<any>(null);
  const [results, setResults] = useState<RunResult[]>([]);
  useEffect(() => { if (runId) fetchRun(runId).then(d => setRun(d.run)).catch(() => {}); }, [runId]);
  useEffect(() => { if (runId) fetchRunResults(runId).then(d => setResults((d.results || []) as RunResult[])).catch(() => {}); }, [runId]);
  usePageTitle(run?.session_title ? `${run.session_title} · Report` : 'Report');
  const [report, setReport] = useState<ReportType | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!runId) return;
    fetchReport(runId).then(data => setReport(data.report)).catch(console.error).finally(() => setLoading(false));
  }, [runId]);

  if (loading) return <div className="text-muted">Loading the report…</div>;
  if (!report) return <div className="space-y-2"><div className="text-danger-fg">This report is not available.</div><Link to="/projects" className="text-brand-600 hover:underline">Go to projects</Link></div>;


  const mismatchData = report.summary.visualMismatches.slice(0, 10);
  const hasDesign = Number(report.visual_checks_count) > 0;
  // Every step of the run, design and spacing checks among them: each is a step and a check on every
  // screen (review 2026-12-07: the report said 18 steps where the run page said 19).
  const steps = results;
  const counts = countRun(steps);
  const failed = steps.filter(r => r.status === 'failed');
  // The ring and the "Steps" tile count the same steps the same way: a step that passed with a warning passed.
  const passedSteps = steps.length ? steps.filter(r => r.status === 'passed' || r.status === 'warned').length : report.passed_steps;
  const failedSteps = steps.length ? failed.length : report.failed_steps;
  const allSteps = steps.length || report.total_steps;
  const pieData = [
    { name: 'Passed', value: passedSteps },
    { name: 'Failed', value: failedSteps },
    // A step that is turned off on the test is said in the run page's words ("turned off"), apart from one that was not run.
    { name: 'Not run', value: allSteps - passedSteps - failedSteps - (steps.length ? counts.turnedOff ?? 0 : 0) },
    { name: 'Turned off', value: steps.length ? counts.turnedOff ?? 0 : 0 },
  ].filter(d => d.value > 0);
  // Stopped before its first step: the verdict is all there is to say; the figures would call the test empty.
  // The same for a run that has not finished a step yet: zero checks would read as a test without any.
  const unfinished = run?.status === 'queued' || run?.status === 'running';
  const nothingToCount = (!!run?.stopped_at || unfinished) && !steps.length;
  const verdict = run && (steps.length || run.stopped_at || run.status === 'queued' || run.status === 'running') ? runVerdict({ waitingFor: run.waiting_for_computer ?? null, status: run.status, results, expectedSteps: run.expected_steps ?? null, failureReason: run.failure_reason ?? null, noChecks: !!run.no_checks, knownFault: run.known_fault ?? null, stopped: run.stopped_at ? { by: run.stopped_by_name ?? null } : null }) : null;
  const facts: [string, string | null][] = run ? [
    ['Environment', run.environment_name || 'None (the addresses as recorded)'],
    ['Browser', browserOfRun(run.grid)],
    [DEVICE_LABEL, runScreen(run)],
    ['Started by', startedByLabel(run.triggered_by, run.started_by_name)],
  ] : [];
  const stepLink = (n: number) => `/runs/${runId}/results#step-${n}`;

  return (
    <div>
      <Crumbs projectId={run?.project_id} items={crumbsOf({ projectId: run?.project_id, projectName: run?.project_name, sessionId: run?.session_id, testTitle: run?.session_title, runId, here: 'Report' })} />
      <h2 className="text-xl font-semibold text-ink mb-2">{run?.session_title ? `Report: ${run.session_title}` : 'Test report'}</h2>
      {verdict && (
        <p className="mb-2 text-sm" data-testid="report-verdict">
          <span className={verdict.tone === 'danger' ? 'font-semibold text-danger-fg' : verdict.tone === 'warning' ? 'font-semibold text-warning-fg' : verdict.tone === 'info' ? 'font-semibold text-info-fg' : 'font-semibold text-success-fg'}>{verdict.title}</span>
          {/* The line under the run page's headline ("16 of 20 steps failed after it: they ran on the wrong page."), then what to do. */}
          {verdict.note && <span className="text-ink" data-testid="report-verdict-note"> · {verdict.note}</span>}
          {verdict.reason && <span className="text-ink"> · {verdict.reason}</span>}
        </p>
      )}
      {facts.length > 0 && (
        <dl className="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-sm" data-testid="report-facts">
          {facts.filter(([, v]) => v).map(([k, v]) => <div key={k} className="flex gap-1.5"><dt className="text-subtle">{k}:</dt><dd className="text-ink">{v}</dd></div>)}
        </dl>
      )}
      {steps.length > 0 && <p className="mb-1 text-sm text-ink" data-testid="report-counts">{countsLine(counts)}</p>}
      {!nothingToCount && <p className="mb-6 text-xs text-muted" data-testid="report-count-rule">How this is counted: {COUNT_RULE.charAt(0).toLowerCase() + COUNT_RULE.slice(1)}</p>}
      {run?.known_fault && run.status === 'completed' ? <div className="mb-6"><Callout tone="warning" title={KNOWN_FAULT}>{knownFaultWhy(run)}</Callout></div>
        : run?.no_checks && run.status === 'completed' && <div className="mb-6"><Callout tone="warning" title={NOTHING_CHECKED}>{NOTHING_CHECKED_WHY}</Callout></div>}
      {!nothingToCount && <><div className={`grid grid-cols-2 ${hasDesign ? 'lg:grid-cols-4' : 'lg:grid-cols-2 max-w-2xl'} gap-4 mb-8`}>
        <div className="bg-card border rounded-lg p-4" data-testid="report-checks-passed"><div className="text-sm text-muted">Checks passed</div><div className="text-2xl font-semibold text-ink">{counts.checks ? checksPassedWords(counts) : <span className="text-muted text-base font-normal">This test has no checks</span>}</div></div>
        <div className="bg-card border rounded-lg p-4"><div className="text-sm text-muted">Steps</div><div className="text-2xl font-semibold text-ink">{steps.length || report.total_steps}</div><div className="text-xs text-muted">{steps.length ? `${counts.actions} ${counts.actions === 1 ? 'action' : 'actions'}, ${counts.checks} ${counts.checks === 1 ? 'check' : 'checks'} · ${passedSteps} passed` : `${formatPercent(report.functional_pass_rate)} passed`}</div></div>
        {hasDesign && <div className="bg-card border rounded-lg p-4"><div className="text-sm text-muted">Looks like the design</div><div className="text-2xl font-semibold text-ink">{formatPercent(report.visual_match_score)}</div></div>}
        {hasDesign && <div className="bg-card border rounded-lg p-4"><div className="text-sm text-muted">Design checks</div><div className="text-2xl font-semibold text-brand-700">{report.visual_checks_count}</div></div>}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-card border rounded-lg p-5">
          <h3 className="font-semibold text-ink mb-4">Step results</h3>
          <ResponsiveContainer width="100%" height={250}>
            <PieChart margin={{ left: 40, right: 40 }}><Pie data={pieData} cx="50%" cy="50%" innerRadius={60} outerRadius={90} dataKey="value" label={({ name, value }) => `${name}: ${value}`}>
              {pieData.map((d, i) => <Cell key={i} fill={COLORS[d.name]} />)}
            </Pie></PieChart>
          </ResponsiveContainer>
        </div>
        {mismatchData.length > 0 && (
          <div className="bg-card border rounded-lg p-5">
            <h3 className="font-semibold text-ink mb-4">What differs most from the design</h3>
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={mismatchData} layout="vertical"><XAxis type="number" /><YAxis type="category" dataKey="property" width={100} tick={{ fontSize: 12 }} /><Tooltip /><Bar dataKey="count" fill={tokens.brand[500]} radius={[0, 4, 4, 0]} /></BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div></>}
      {(failed.length > 0 || report.summary.topFailures.length > 0) && (
        <div className="mt-6 bg-card border rounded-lg p-5" data-testid="report-failures">
          <h3 className="font-semibold text-ink mb-1">Failed steps</h3>
          <p className="text-xs text-muted mb-3">Press a step to open it on the run’s page, with its screenshot.</p>
          {failed.length > 0 ? (
            <ol className="space-y-2">
              {failed.map(r => (
                <li key={r.sequence} className="text-sm">
                  <Link to={stepLink(r.sequence)} className="font-medium text-brand-600 hover:underline">Step {r.sequence}, {plainStep(r)}</Link>
                  {faultOf(r) && <>{' '}<span className="text-xs text-warning-fg">(known issue)</span></>}
                  <div className="text-danger-fg break-words">{stepOutcome(r).summary}</div>
                </li>
              ))}
            </ol>
          ) : <p className="text-sm text-muted">The run’s page lists them: <Link to={`/runs/${runId}/results`} className="text-brand-600 hover:underline">open the run</Link>.</p>}
        </div>
      )}
    </div>
  );
}
