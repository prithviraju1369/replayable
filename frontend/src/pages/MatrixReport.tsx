import { useEffect, useRef, useState } from 'react';
import { useParams, Link } from 'react-router';
import { toast } from 'sonner';
import { ExternalLink, RotateCw, Square, Video } from 'lucide-react';
import { fetchMatrix, stopMatrix, triggerRun } from '../lib/api';
import { runDataset, NO_ENVIRONMENT } from '../lib/envData';
import { StepBadge } from '../components/StepBadge';
import { gridLabel, isBrowserStack, safeLink } from '../components/GridBadge';
import { useAuth } from '../context/AuthContext';
import { hadEnded, stopBatchConfirm, stoppedAfter } from '../lib/runWords';
import { StopBatchCount } from '../components/StopBatchCount';
import { Button, Callout, StatusBadge, usePageTitle, runLabel, shownRunStatus } from '../ui';
import { useConfirm } from '../ui/confirm';
import type { Run, RunGrid } from '../types';
import { describeStep, stepLabel } from '../lib/stepLabels';
import { screenshotRef, isDeviceSrc } from '../lib/screenshots';
import { DeviceScreenshotNote } from '../components/DeviceScreenshotNote';
import { humanizeStepError } from '../lib/stepErrors';
import { toastError } from '../lib/planToast';

interface MatrixRun extends Run { grid?: RunGrid | null; session_title?: string; label?: string | null; dataset_row_id?: string | null; queued_at?: string | null }
interface MatrixStep { id: string | null; sequence: number; action_type: string; value: string | null; url: string | null }
interface MatrixResult {
  run_id: string; sequence: number; status: string; error_message: string | null; action_id: string | null; action_type: string; url: string | null;
  screenshot_path: string | null; screenshot_storage: 'runner' | 'cloud' | 'device'; screenshot_url: string | null;
}
interface MatrixData { session: { id: string; title: string; projectId: string }; runs: MatrixRun[]; steps: MatrixStep[]; results: MatrixResult[] }

const CELL: Record<string, { cls: string; mark: string; title: string }> = {
  passed: { cls: 'bg-success-bg text-success-fg', mark: '✓', title: 'Passed' },
  warned: { cls: 'bg-warning-bg text-warning-fg', mark: '!', title: 'Passed with warnings' },
  failed: { cls: 'bg-danger-bg text-danger-fg', mark: '✗', title: 'Failed' },
  skipped: { cls: 'bg-raised text-muted', mark: '–', title: 'Not checked in this browser' },
  pending: { cls: 'bg-card text-subtle', mark: '·', title: 'Not run yet' },
  notReached: { cls: 'bg-card text-subtle', mark: '–', title: 'Not run: the run ended before this step' },
  missing: { cls: 'bg-card text-danger-fg border border-danger-border', mark: '?', title: 'No result was reported for this step' },
};

const isDone = (r: Run) => r.status === 'completed' || r.status === 'failed' || r.status === 'skipped';

// A column is "a run with a label". Today the label is a browser (a built-in engine or a
// BrowserStack target); a run that carries its own `label` (a dataset row, …) shows that
// instead. A column run again keeps its place: the newest attempt is shown, the earlier
// ones stay one click away.
interface Column { key: string; title: string; run: MatrixRun; earlier: MatrixRun[] }
export function matrixColumns(runs: MatrixRun[]): Column[] {
  const groups = new Map<string, MatrixRun[]>();
  runs.forEach((r, i) => {
    // A dataset row run again is another run of the same row: same column.
    const key = Number.isInteger(r.grid?.matrixIndex) ? `i${r.grid!.matrixIndex}` : r.dataset_row_id ? `d${r.dataset_row_id}` : `r${i}`;
    groups.set(key, [...(groups.get(key) || []), r]);
  });
  return [...groups.entries()].map(([key, group], i) => {
    const byAttempt = [...group].sort((a, b) => (a.grid?.matrixAttempt || 1) - (b.grid?.matrixAttempt || 1));
    const run = byAttempt[byAttempt.length - 1];
    return { key, run, earlier: byAttempt.slice(0, -1), title: run.label || gridLabel(run.grid) || `Run ${i + 1}` };
  });
}

function ScreenshotModal({ src, caption, onClose }: { src: string; caption: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 qa-backdrop z-50 flex items-center justify-center p-4 sm:p-8" onClick={onClose}>
      <div className="relative max-w-5xl max-h-full" onClick={e => e.stopPropagation()}>
        <button onClick={onClose} aria-label="Close" className="absolute -top-3 -right-3 w-8 h-8 bg-card rounded-full shadow flex items-center justify-center text-muted hover:text-ink text-lg font-bold">×</button>
        <img src={src} alt={caption} className="max-w-full max-h-[80vh] rounded-lg shadow-2xl"
          onError={e => { const el = e.currentTarget; el.style.display = 'none'; const msg = el.nextElementSibling as HTMLElement | null; if (msg) msg.style.display = 'block'; }} />
        <div style={{ display: 'none' }} className="bg-card rounded-lg p-6 text-sm text-ink max-w-md">{isDeviceSrc(src) ? <DeviceScreenshotNote /> : 'The screenshot could not be loaded. Reload the page to try again.'}</div>
        <div className="mt-2 text-xs text-white text-center">{caption}</div>
      </div>
    </div>
  );
}

// One test run several times side by side: steps as rows, runs as columns. The sentence
// this page exists for is "step 7 fails only in WebKit".
export function MatrixReport() {
  usePageTitle('Comparison');
  const { matrixId } = useParams();
  const confirm = useConfirm();
  const [data, setData] = useState<MatrixData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shots, setShots] = useState(true);
  const [open, setOpen] = useState<{ src: string; caption: string } | null>(null);
  const [rerunning, setRerunning] = useState<string | null>(null);
  const { viewOnly } = useAuth();
  const [stopping, setStopping] = useState(false);
  const [refresh, setRefresh] = useState(0);   // restarts the polling after "Run again"
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!matrixId) return;
    async function poll() {
      try {
        const d = await fetchMatrix(matrixId!);
        setData(d as MatrixData);
        if (d.runs.every((r: Run) => isDone(r)) && timer.current) clearInterval(timer.current);
      } catch (e: any) { setError(e.message); if (timer.current) clearInterval(timer.current); }
    }
    poll();
    timer.current = setInterval(poll, 3000);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [matrixId, refresh]);

  if (error) return <Callout tone="danger" title="Could not load this comparison">{error}</Callout>;
  if (!data) return <div className="text-muted">Loading…</div>;

  const { session, runs, steps, results } = data;
  const columns = matrixColumns(runs);
  const byRun = new Map<string, Map<number, MatrixResult>>();
  for (const r of results) {
    if (!byRun.has(r.run_id)) byRun.set(r.run_id, new Map());
    byRun.get(r.run_id)!.set(r.sequence, r);
  }
  const running = columns.filter(c => !isDone(c.run)).length;
  const counts = useRef({ running: 0, of: 0 });   // what this page read last, for the question that is open over it
  counts.current = { running, of: columns.length };
  const stoppedRuns = columns.filter(c => c.run.stopped_at).length;
  const stoppedBy = columns.find(c => c.run.stopped_at)?.run.stopped_by_name;
  const browsers = columns.every(c => !c.run.label && c.run.grid);
  const noun = browsers ? 'browser' : 'run';
  const onBrowserStack = columns.some(c => isBrowserStack(c.run.grid));
  // Steps that fail somewhere but not everywhere: what differs between the columns.
  const divergent = steps.filter(st => {
    const statuses = columns.map(c => byRun.get(c.run.id)?.get(st.sequence)?.status).filter(Boolean);
    return statuses.includes('failed') && statuses.some(s => s === 'passed' || s === 'warned');
  });
  const notChecked = columns.reduce((n, c) => n + [...(byRun.get(c.run.id)?.values() || [])].filter(r => r.status === 'skipped').length, 0);
  const anyShot = results.some(r => screenshotRef(r));

  async function stop() {
    if (!matrixId || stopping || (running > 1 && !(await confirm({ ...stopBatchConfirm(columns.length - running, columns.length, 'runs'), message: <StopBatchCount what="runs" done={columns.length - running} of={columns.length} read={async () => { const n = counts.current; return { done: n.of - n.running, of: n.of }; }} /> })))) return;
    setStopping(true);
    try {
      const out = await stopMatrix(matrixId);
      if (out.already) toast.info(hadEnded('runs')); else toast.success(`${out.stopped} ${out.stopped === 1 ? 'run is' : 'runs are'} stopped`);
      setRefresh(x => x + 1);
    } catch (e: any) { toast.error(e.message || 'The runs could not be stopped', { duration: 8000 }); }
    finally { setStopping(false); }
  }

  async function runAgain(col: Column, index: number) {
    const g = col.run.grid;
    const rowId = !g ? col.run.dataset_row_id : null;
    if ((!g && !rowId) || !matrixId) return;
    const ok = await confirm({
      title: `Run ${col.title} again?`,
      message: isBrowserStack(g) ? 'A new session opens on your BrowserStack account. This column then shows the new run; the earlier one stays linked.' : 'This column then shows the new run; the earlier one stays linked.',
      confirmLabel: 'Run again',
    });
    if (!ok) return;
    setRerunning(col.key);
    try {
      if (!g) {
        // A dataset row's column: the same test with that row's values, into this comparison.
        await runDataset(session.id, { matrixId, rowIds: [rowId!], environmentId: col.run.environment_id || NO_ENVIRONMENT, ...(col.run.device_profile ? { device: col.run.device_profile } : {}) });
      } else {
        await triggerRun(session.id, {
          ...(col.run.environment_id ? { environmentId: col.run.environment_id } : {}),
          ...(col.run.device_profile ? { device: col.run.device_profile } : {}),
          ...(isBrowserStack(g) ? { grid: { browsers: [g.id] } } : { engines: [g.engine || g.id] }),
          matrixId, matrixIndex: Number.isInteger(g.matrixIndex) ? g.matrixIndex! : index,
        });
      }
      toast.success(`${col.title} is running again`);
      setRefresh(x => x + 1);
    } catch (e: any) {
      toastError(e, 'Could not start the run', { duration: 8000 });
    } finally { setRerunning(null); }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-xl font-semibold text-ink">Comparison</h2>
          <p className="text-sm text-muted">
            <Link to={`/tests/${session.id}`} className="text-brand-600 hover:underline">{session.title}</Link> in {columns.length} {columns.length === 1 ? noun : `${noun}s`}
            {onBrowserStack ? ', some on your BrowserStack account' : ''}{running > 0 ? ` · ${running} still running` : ''}{stoppedRuns > 0 ? ` · ${stoppedRuns} stopped${stoppedBy ? ` by ${stoppedBy}` : ''}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-3 no-print">
          {anyShot && (
            <label className="inline-flex items-center gap-2 text-xs text-muted cursor-pointer">
              <input type="checkbox" checked={shots} onChange={e => setShots(e.target.checked)} /> Screenshots
            </label>
          )}
          {running > 0 && !viewOnly && <Button variant="secondary" data-testid="stop-matrix" onClick={stop} disabled={stopping} title="Ends the runs that are not over. The ones that have finished keep their results."><Square className="w-3.5 h-3.5" aria-hidden /> {stopping ? 'Stopping…' : running === 1 ? 'Stop the run' : 'Stop all runs'}</Button>}
          <Button variant="secondary" onClick={() => window.print()}>Export PDF</Button>
        </div>
      </div>

      {divergent.length > 0 && (
        <Callout tone="warning" title={`${divergent.length} ${divergent.length === 1 ? 'step fails' : 'steps fail'} only in some ${noun}s`} className="mb-4">
          <ul className="list-disc ml-5 space-y-0.5">
            {divergent.map(st => {
              const failing = columns.filter(c => byRun.get(c.run.id)?.get(st.sequence)?.status === 'failed').map(c => c.title);
              return <li key={st.sequence}>Step {st.sequence} ({stepLabel(st.action_type)}) fails in {failing.join(', ')}.</li>;
            })}
          </ul>
        </Callout>
      )}
      {notChecked > 0 && (
        <p className="text-xs text-muted mb-3">{notChecked} network {notChecked === 1 ? 'check was' : 'checks were'} not made in Firefox or Safari: they need Chrome or Edge. They count as neither passed nor failed.</p>
      )}

      <div className="overflow-x-auto bg-card rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-raised">
            <tr>
              <th className="text-left px-3 py-2 font-medium text-muted w-10 align-top">#</th>
              <th className="text-left px-3 py-2 font-medium text-muted align-top">Step</th>
              {columns.map((c, index) => {
                const r = c.run;
                const reported = byRun.get(r.id)?.size ?? 0;
                const expected = r.expected_steps ?? null;
                const done = isDone(r);
                const sessionLink = isBrowserStack(r.grid) ? safeLink(r.grid?.publicUrl || r.grid?.sessionUrl) : null;
                const video = isBrowserStack(r.grid) ? safeLink(r.grid?.videoUrl) : null;
                // A column that never started (or stopped early) says why, in the worker's words.
                const reason = r.status === 'failed' && r.failure_reason && !/steps? reported a result/.test(r.failure_reason) ? r.failure_reason : null;
                return (
                  <th key={c.key} className="px-3 py-2 font-medium text-muted text-center min-w-[10rem] align-top">
                    <Link to={`/runs/${r.id}/results`} className="block text-ink hover:underline">{c.title}</Link>
                    {/* A labelled column (a dataset row) still says which browser it used. */}
                    {r.label && r.grid && <div className="text-[11px] font-normal text-muted">{gridLabel(r.grid)}</div>}
                    <StatusBadge status={shownRunStatus(r)} label={runLabel(r)} className="mt-1" />
                    {done && !r.stopped_at && expected != null && reported < expected && reported > 0 && (
                      <div className="mt-1 text-[11px] font-normal text-danger-fg">{reported} of {expected} steps reported</div>
                    )}
                    {reason && <div className="mt-1 text-[11px] font-normal text-danger-fg text-left whitespace-normal max-w-[16rem] mx-auto">{reason}</div>}
                    {r.stopped_at ? <div className="mt-1 text-[11px] font-normal text-muted">{stoppedAfter(reported, expected)}</div> : !reason && done && reported === 0 && <div className="mt-1 text-[11px] font-normal text-danger-fg">No step reported a result</div>}
                    {r.grid?.note && <div className="mt-1 text-[11px] font-normal text-muted text-left whitespace-normal max-w-[16rem] mx-auto">{r.grid.note}</div>}
                    {(sessionLink || video) && (
                      <div className="mt-1 flex items-center justify-center gap-2 text-[11px] font-normal no-print">
                        {sessionLink && <a href={sessionLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-brand-600 hover:underline" title="Open this session on BrowserStack (video and logs)">BrowserStack <ExternalLink className="w-3 h-3" /></a>}
                        {video && <a href={video} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-brand-600 hover:underline" title="The session's video, kept by BrowserStack"><Video className="w-3 h-3" /> Video</a>}
                      </div>
                    )}
                    {c.earlier.length > 0 && (
                      <div className="mt-1 text-[11px] font-normal text-muted">
                        Earlier: {c.earlier.map((e, i) => <span key={e.id}>{i > 0 ? ', ' : ''}<Link to={`/runs/${e.id}/results`} className="underline">{shownRunStatus(e) === 'warned' ? runLabel(e).toLowerCase() : e.status === 'completed' ? 'passed' : e.status}</Link></span>)}
                      </div>
                    )}
                    {done && (r.grid || r.dataset_row_id) && (
                      <div className="mt-1.5 no-print">
                        <Button variant="ghost" size="sm" disabled={rerunning !== null} onClick={() => runAgain(c, index)}>
                          <RotateCw className={`w-3 h-3 ${rerunning === c.key ? 'animate-spin' : ''}`} /> Run again
                        </Button>
                      </div>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {steps.map(st => (
              <tr key={st.sequence} className="border-t">
                <td className="px-3 py-2 text-muted align-top">{st.sequence}</td>
                <td className="px-3 py-2 align-top">
                  <div className="flex items-center gap-2"><StepBadge actionType={st.action_type} /><span className="text-xs text-muted truncate max-w-md" title={st.url || st.value || ''}>{describeStep(st) || st.url || st.value || ''}</span></div>
                </td>
                {columns.map(c => {
                  const r = c.run;
                  const res = byRun.get(r.id)?.get(st.sequence);
                  const cell = CELL[res?.status || (r.status === 'skipped' ? 'notReached' : isDone(r) ? 'missing' : 'pending')] || CELL.pending;
                  const why = res?.error_message ? humanizeStepError(res.error_message, res)?.summary || res.error_message.split('\n')[0] : null;
                  const shot = shots && res ? screenshotRef(res) : null;
                  const caption = `Step ${st.sequence} · ${c.title}`;
                  return (
                    <td key={c.key} className="px-3 py-2 text-center align-top">
                      <div className="inline-flex flex-col items-center gap-1">
                        {/* The mark opens that step on the run's own page. */}
                        <Link to={`/runs/${r.id}/results#step-${st.sequence}`} className={`inline-flex items-center justify-center w-7 h-7 rounded font-semibold ${cell.cls}`} title={why ? `${cell.title}: ${why}` : cell.title} aria-label={`${caption}: ${cell.title}`}>{cell.mark}</Link>
                        {shot && (
                          <button type="button" onClick={() => setOpen({ src: shot.src, caption })} className="block rounded border border-line overflow-hidden hover:border-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300" title="Open the screenshot full size">
                            <img src={shot.src} alt={caption} loading="lazy" className="w-28 h-16 object-cover object-top bg-raised"
                              onError={e => { const b = e.currentTarget.parentElement; if (b) b.style.display = 'none'; }} />
                          </button>
                        )}
                        {res?.status === 'failed' && why && <div className="text-[11px] text-danger-fg max-w-[11rem] whitespace-normal line-clamp-2" title={res.error_message || undefined}>{why}</div>}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && <ScreenshotModal src={open.src} caption={open.caption} onClose={() => setOpen(null)} />}
    </div>
  );
}
