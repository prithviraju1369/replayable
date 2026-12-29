// The run's steps as a vertical trace: status, what each step did in plain words, and how
// long it took. One step is selected; the
// arrow keys (or j / k) move the selection, handled by the page so they work anywhere.
import { forwardRef, useEffect, useRef } from 'react';
import { AlertTriangle, CheckCircle2, Circle, Loader2, MinusCircle, XCircle } from 'lucide-react';
import type { RunResult } from '../../types';
import { cx } from '../../ui';
import { plainStep, nothingChecked } from '../../lib/stepLabels';
import { stepTarget, stepSeconds, isNotShown, NOT_SHOWN_LABEL, isLeftOut, LEFT_OUT_LABEL } from '../../lib/runTrace';
import { locatorPosition, foundAnotherWay, FOUND_ANOTHER_WAY, FOUND_ANOTHER_WAY_TAG } from '../../lib/locatorLog';
import { anotherItemLine, tookAnother, ANOTHER_ITEM_TAG } from '../../lib/anotherItem';
import { faultOf, FAILED_KNOWN_LABEL } from '../../lib/knownFault';
import { DID_NOT_MOVE_ON } from '../../lib/failureNote';

export function StepStatusIcon({ status, className, notShown, label }: { status: RunResult['status'] | 'running' | 'waiting'; className?: string; notShown?: boolean; /** said instead of "Passed with a warning" (a step that failed as its known issue says) */ label?: string }) {
  const c = cx('w-4 h-4 shrink-0', className);
  if (status === 'passed') return <CheckCircle2 className={cx(c, 'text-success-fg')} aria-label="Passed" />;
  if (status === 'failed') return <XCircle className={cx(c, 'text-danger-fg')} aria-label="Failed" />;
  if (status === 'warned') return <AlertTriangle className={cx(c, 'text-warning-fg')} aria-label={label || 'Passed with a warning'} />;
  if (status === 'skipped') return <MinusCircle className={cx(c, 'text-subtle')} aria-label={notShown ? NOT_SHOWN_LABEL : label || 'Not checked'} />;
  if (status === 'running') return <Loader2 className={cx(c, 'text-info-fg animate-spin')} aria-label="Running" />;
  return <Circle className={cx(c, 'text-line-strong')} aria-label="Waiting" />;
}

export interface TimelineProps {
  results: RunResult[];
  /** Steps the run was started with that have not reported yet (live runs and runs that stopped). */
  pending: number;
  running: boolean;
  selected: number | null;
  onSelect: (sequence: number) => void;
  onKeyNav: (e: React.KeyboardEvent) => void;
  /** "Technical details" is on: the selector a step used and whether it needed a fallback show too. */
  technical?: boolean;
  /** The step after which the page did not move on (the run's first cause, lib/runTrace didNotMoveOnStep): amber, and said in words. */
  stuckStep?: number | null;
}

export const StepTimeline = forwardRef<HTMLDivElement, TimelineProps>(function StepTimeline({ results, pending, running, selected, onSelect, onKeyNav, technical = false, stuckStep = null }, ref) {
  const listRef = useRef<HTMLUListElement | null>(null);
  const lastSeq = results.length ? results[results.length - 1].sequence : 0;

  // Keep the selected step in view when the keyboard moves it.
  useEffect(() => {
    if (selected == null) return;
    // Only what a person chose moves the page: otherwise it stays at its top, where the verdict is.
    if (!window.location.hash && !listRef.current?.contains(document.activeElement)) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-seq="${selected}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  return (
    <div ref={ref} className="min-w-0">
      <ul
        ref={listRef}
        role="listbox"
        aria-label="Steps of this run"
        aria-activedescendant={selected != null ? `trace-step-${selected}` : undefined}
        tabIndex={0}
        onKeyDown={onKeyNav}
        className="py-1 outline-none focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:ring-inset rounded-b-lg"
      >
        {results.map((r) => {
          const isSel = r.sequence === selected;
          const fallback = locatorPosition(r).kind === 'fallback';
          const target = technical ? stepTarget(r) : '';
          const sentence = plainStep(r);
          // Failed as its known issue says it would: amber, and said in words ("Failed (known issue)").
          const known = r.status === 'failed' && !!faultOf(r);
          // Done, but the page did not move on after it: where the run went wrong, so never a green tick.
          const stuck = stuckStep != null && r.sequence === stuckStep && r.status === 'passed';
          return (
            <li
              key={r.id}
              id={`trace-step-${r.sequence}`}
              data-seq={r.sequence}
              role="option"
              aria-selected={isSel}
              onClick={() => onSelect(r.sequence)}
              className={cx(
                'group relative cursor-pointer select-none px-3 py-2.5 mx-1.5 my-0.5 rounded-md transition-colors',
                isSel
                  ? known ? 'bg-warning-bg ring-1 ring-warning-border' : r.status === 'failed' ? 'bg-danger-bg ring-1 ring-danger-border' : 'bg-brand-50 ring-1 ring-brand-200'
                  : known ? 'bg-warning-bg/50 hover:bg-warning-bg' : r.status === 'failed' ? 'bg-danger-bg/50 hover:bg-danger-bg' : 'hover:bg-raised',
              )}
            >
              <div className="flex items-start gap-2.5">
                <StepStatusIcon status={known || stuck ? 'warned' : r.status} notShown={isNotShown(r)} className="mt-0.5" label={known ? FAILED_KNOWN_LABEL : stuck ? DID_NOT_MOVE_ON : isLeftOut(r) ? LEFT_OUT_LABEL : undefined} />
                <span className="w-5 shrink-0 text-xs tabular-nums text-subtle mt-0.5 text-right">{r.sequence}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2">
                    {/* The step as it reads on the test page; how it found its element is for "Technical details". */}
                    <span className={cx('min-w-0 flex-1 text-sm break-words line-clamp-2', known || stuck ? 'text-warning-fg font-medium' : r.status === 'failed' ? 'text-danger-fg font-medium' : 'text-ink')} title={sentence}>{sentence}</span>
                    {nothingChecked(r) && <span className="shrink-0 text-xs text-subtle" title="This step read the values and checked nothing. Add what should be true on the test's page.">nothing checked</span>}
                    <span className="shrink-0 mt-0.5 text-xs tabular-nums text-muted">{stepSeconds(r.execution_time_ms)}</span>
                  </div>
                  {(r.step_deleted || known || stuck || tookAnother(r) || foundAnotherWay(r) || (technical && fallback)) && (
                    <div className="mt-0.5 flex items-center gap-2">
                      {known && <span className="text-xs text-warning-fg" data-testid="step-failed-known">{FAILED_KNOWN_LABEL}</span>}
                      {stuck && <span className="text-xs text-warning-fg" data-testid="step-did-not-move-on">{DID_NOT_MOVE_ON}</span>}
                      {tookAnother(r) && <span className="text-xs text-muted" title={anotherItemLine(r)!}>{ANOTHER_ITEM_TAG}</span>}
                      {foundAnotherWay(r) && !technical && <span className="text-xs text-warning-fg" data-testid="step-found-another-way" title={FOUND_ANOTHER_WAY}>{FOUND_ANOTHER_WAY_TAG}</span>}
                      {technical && fallback && <span className="text-[10px] font-semibold uppercase tracking-wide text-warning-fg" title={locatorPosition(r).title}>Fallback</span>}
                      {r.step_deleted && <span className="text-[10px] text-subtle" title="The step has since been removed from the test">Removed from the test</span>}
                    </div>
                  )}
                  {technical && target && <div className="text-xs text-muted truncate mt-0.5 font-mono" title={target}>{target}</div>}
                </div>
              </div>
            </li>
          );
        })}
        {Array.from({ length: pending }, (_, k) => {
          const seq = lastSeq + k + 1;
          const live = running && k === 0;
          return (
            <li key={`pending-${seq}`} role="option" aria-selected={false} aria-disabled className="px-3 py-2.5 mx-1.5 my-0.5 rounded-md">
              <div className="flex items-center gap-2.5">
                <StepStatusIcon status={live ? 'running' : 'waiting'} />
                <span className="w-5 shrink-0 text-xs tabular-nums text-subtle text-right">{seq}</span>
                <span className={cx('text-sm', live ? 'text-ink' : 'text-subtle')}>{live ? 'Running…' : running ? 'Waiting' : 'No result'}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
});
