// The top of a run's page: the verdict as a sentence (for a failure: the step it failed at,
// in words, and what went wrong), the facts of the run in one line (where, on what screen,
// how long, when, started by), and a strip with one segment per
// step, as long as the step took, that selects the step it is clicked on.
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { CheckCircle2, Loader2, XCircle, AlertTriangle, Clock, Square } from 'lucide-react';
import type { RunGrid, RunResult } from '../../types';
import { cx } from '../../ui';
import { DateTime, Duration } from '../../ui/format';
import { RanOnBadge } from '../RanOnBadge';
import { DeviceBadge } from '../DeviceBadge';
import { GridBadge } from '../GridBadge';
import { plainStep } from '../../lib/stepLabels';
import { formatDuration } from '../../lib/utils';
import type { Verdict } from '../../lib/runTrace';
import { countsLine, COUNT_RULE, type RunCounts } from '../../lib/runCounts';

const DISC: Record<Verdict['tone'], string> = {
  success: 'bg-success-bg text-success-fg ring-success-border',
  danger: 'bg-danger-bg text-danger-fg ring-danger-border',
  warning: 'bg-warning-bg text-warning-fg ring-warning-border',
  info: 'bg-info-bg text-info-fg ring-info-border',
};
const SEGMENT: Record<string, string> = { passed: 'bg-success-solid', failed: 'bg-danger-solid', warned: 'bg-warning-solid', skipped: 'bg-line-strong' };

export function RunHeader({
  verdict, testTitle, sessionId, status, device, grid, execution, computer = null, startedAt, tookMs, triggeredBy, matrixId, batchId,
  results, pending, selected, onSelectStep, actions, legend, nothingChecked = false,
  environment = null, dataRow = null, browser = null, screen = null, counts = null,
}: {
  /** The environment it ran against (its name), or null when it ran on the recorded addresses. */
  environment?: string | null; /** the row of data it ran with */ dataRow?: string | null;
  /** The browser, in words ("Chrome", "Edge · Windows 11": lib/browserNames.ts). */
  browser?: string | null;
  /** The size of the browser window, in words ("1280 × 900"). */
  screen?: string | null;
  /** Steps and checks, counted apart (lib/runCounts.ts). */
  counts?: RunCounts | null;
  /** its steps were done and none of them was a check: nothing is shown in the color of a pass */
  nothingChecked?: boolean;
  verdict: Verdict; testTitle: string | null; sessionId: string | null; status: string;
  device: string | null; grid: RunGrid | null; execution: string | null; computer?: string | null; startedAt: string | null; tookMs: number | null;
  triggeredBy: string | null; matrixId: string | null; batchId: string | null;
  results: RunResult[]; pending: number; selected: number | null; onSelectStep: (seq: number) => void;
  actions: ReactNode; legend: ReactNode;
}) {
  const live = status === 'queued' || status === 'running';
  const Icon = live ? Loader2 : status === 'skipped' && verdict.title === 'Stopped' ? Square : verdict.tone === 'success' ? CheckCircle2 : verdict.tone === 'warning' ? AlertTriangle : XCircle;
  const total = results.reduce((n, r) => n + Math.max(0, r.execution_time_ms || 0), 0) || 1;

  return (
    <header className="qa-fade-up">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-x-6 gap-y-4">
        <div className="flex items-start gap-4 min-w-0 flex-1">
          <span className={cx('grid place-items-center w-10 h-10 sm:w-12 sm:h-12 rounded-full ring-1 shrink-0', DISC[verdict.tone])} aria-hidden>
            <Icon className={cx('w-5 h-5 sm:w-6 sm:h-6', live && 'animate-spin')} />
          </span>
          <div className="min-w-0">
            <div className="text-sm text-muted truncate">
              {sessionId ? <Link to={`/tests/${sessionId}`} className="font-medium text-brand-600 hover:underline" title="Open the test">{testTitle || 'Test'}</Link> : <span className="font-medium text-ink">{testTitle || 'Run results'}</span>}
            </div>
            <h1 className={cx('mt-0.5 text-2xl sm:text-[28px] leading-tight font-semibold tracking-tight', verdict.tone === 'danger' ? 'text-danger-fg' : 'text-ink')}>{verdict.title}</h1>
            {verdict.note && <p className="mt-1 text-[15px] font-medium text-ink" data-testid="failure-note">{verdict.note}</p>}
            {/* A failed run: the step it failed at, in words, then what went wrong there. Pressing it shows that step. */}
            {verdict.step != null && verdict.what ? (
              <button type="button" onClick={() => onSelectStep(verdict.step!)} className="mt-1.5 block text-left rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-brand-300 group/why" data-testid="run-why">
                <span className="block text-[15px] text-ink break-words group-hover/why:underline decoration-line-strong underline-offset-4">{verdict.what}</span>
                {/* What the failed step itself found, when the reason below is about the step before it. */}
                {verdict.found && <span className="mt-0.5 block text-sm text-danger-fg break-words">{verdict.found}</span>}
                {verdict.reason && !verdict.lookAt && <span className="mt-0.5 block text-sm text-danger-fg break-words">{verdict.reason}</span>}
              </button>
            ) : verdict.reason && (
              verdict.step != null
                ? <button type="button" onClick={() => onSelectStep(verdict.step!)} className="mt-1 text-left text-[15px] text-ink hover:underline decoration-line-strong underline-offset-4">{verdict.reason}</button>
                : <p className="mt-1 text-[15px] text-muted">{verdict.reason}</p>
            )}
            {/* The page did not move on after an earlier step: said, with the way to that step's screenshot. */}
            {verdict.lookAt != null && verdict.reason && (
              <p className="mt-2 text-sm text-ink break-words rounded-md border border-warning-border bg-warning-bg px-3 py-2" data-testid="run-wrong-page">
                {verdict.reason}{' '}
                <button type="button" onClick={() => onSelectStep(verdict.lookAt!)} className="font-medium text-brand-600 hover:underline whitespace-nowrap">Show step {verdict.lookAt}</button>
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center sm:justify-end gap-2 sm:max-w-[52%] no-print">{actions}</div>
      </div>

      {/* The run's facts, in one line that wraps: where, on what screen, how long, when, started how. */}
      <ul className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted" aria-label="About this run" data-testid="run-facts">
        <li className="inline-flex items-center min-w-0">{execution ? <RanOnBadge execution={execution} computer={computer} live={live} className="border-0! bg-transparent! px-0! text-sm! text-ink!" /> : <span>Not taken by a browser yet</span>}</li>
        <li data-testid="run-environment"><span className="text-subtle">Environment:</span> <span className="text-ink">{environment || 'None (the addresses as recorded)'}</span></li>
        {dataRow && <li data-testid="run-data-row"><span className="text-subtle">Data:</span> <span className="text-ink">{dataRow}</span></li>}
        {browser && <li data-testid="run-browser"><span className="text-subtle">Browser:</span> <span className="text-ink">{browser}</span></li>}
        {(device || grid || screen) && <li className="inline-flex items-center gap-1.5 min-w-0" data-testid="run-screen"><span className="text-subtle">Device or screen size:</span>{/* One phrase with the numbers in it (lib/screenWords.ts): "1280 × 900 (as recorded)", "Desktop (1920 × 1080)". */}{screen ? <span className="text-ink">{screen}</span> : device && <DeviceBadge id={device} className="border-0! bg-transparent! px-0! text-sm! text-ink!" />}{grid && <GridBadge grid={grid} />}</li>}
        {/* While it runs, the first item says so ("Running in the cloud…"): no second "Running…" beside it. */}
        {tookMs != null && <li className="inline-flex items-center gap-1.5" data-testid="run-took"><Clock className="w-3.5 h-3.5 text-subtle" aria-hidden /><span className="text-subtle">Time taken:</span> <Duration ms={tookMs} className="text-ink tabular-nums" /></li>}
        {startedAt && <li className="text-ink"><DateTime value={startedAt} /></li>}
        {triggeredBy && <li data-testid="run-started-by"><span className="text-subtle">Started by:</span> <span className="text-ink">{triggeredBy}</span></li>}
        {matrixId ? <li><Link to={`/runs/matrix/${matrixId}`} className="text-brand-600 hover:underline no-print">Part of a comparison of several runs</Link></li>
          : batchId ? <li><Link to={`/batches/${batchId}`} className="text-brand-600 hover:underline">Part of a batch</Link></li> : null}
      </ul>

      {/* Steps and checks, counted apart: a run of 8 steps may hold 2 checks. */}
      {counts && counts.steps > 0 && !live && <p className="mt-2 text-sm text-ink" data-testid="run-counts" title={COUNT_RULE}>{countsLine(counts)}</p>}

      {/* One segment per step, as long as the step took */}
      {(results.length > 0 || pending > 0) && (
        <div className="mt-5">
          <div className="flex items-center gap-[3px] h-2.5" role="group" aria-label="Steps by time taken">
            {results.map(r => (
              <button
                key={r.id}
                type="button"
                onClick={() => onSelectStep(r.sequence)}
                title={`Step ${r.sequence} · ${plainStep(r)} · ${formatDuration(r.execution_time_ms || 0)}`}
                aria-label={`Step ${r.sequence}, ${plainStep(r)}, ${r.status}`}
                style={{ flexGrow: Math.max(r.execution_time_ms || 0, total * 0.012) }}
                className={cx('h-full min-w-[6px] rounded-[3px] transition-[transform,opacity] hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300', (nothingChecked && r.status === 'passed' ? 'bg-line-strong' : SEGMENT[r.status]) || 'bg-line-strong', r.sequence === selected ? 'scale-y-[1.6] opacity-100' : 'opacity-75')}
              />
            ))}
            {Array.from({ length: pending }, (_, k) => (
              <span key={k} style={{ flexGrow: total * 0.05 }} className={cx('h-full min-w-[6px] rounded-[3px] bg-raised border border-dashed border-line-strong', live && k === 0 && 'qa-agent-pulse')} aria-hidden />
            ))}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">{legend}</div>
        </div>
      )}
    </header>
  );
}
