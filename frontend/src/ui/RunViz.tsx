// Small pieces for showing runs at a glance: a status dot, a strip of recent results,
// a passed/failed chart by day, and the words for who started a run. Pass and fail are
// the only colours (success / danger tokens); everything else stays neutral.
import { useMemo } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import type { Run } from '../types';
import { cx, runLabel, shownRunStatus } from './index';
import { DAY, runTime } from '../lib/workspaceStats';
import { countsAsPassed, passedWithoutChecks, NO_CHECKS_WHY } from '../lib/passRate';
import { formatRelative } from '../lib/utils';

export function RunDot({ status, className, ring }: { status: string | null | undefined; className?: string; ring?: boolean }) {
  const s = status || '';
  const color = s === 'completed' || s === 'passed' ? 'bg-success-solid' : s === 'failed' ? 'bg-danger-solid' : s === 'warned' ? 'bg-warning-solid' : s === 'running' || s === 'queued' ? 'bg-info-solid animate-pulse' : 'bg-line-strong';
  return <span aria-hidden className={cx('inline-block shrink-0 w-2.5 h-2.5 rounded-full', color, ring && 'ring-4 ring-card', className)} />;
}

// The last few runs, oldest on the left: a row of thin bars. Empty slots are dashed.
export function RunStrip({ runs, slots = 12, className }: { runs: Run[]; slots?: number; className?: string }) {
  const recent = [...runs].sort((a, b) => runTime(b) - runTime(a)).slice(0, slots).reverse();
  const pad = Math.max(0, slots - recent.length);
  const label = recent.length ? `Last ${recent.length} runs: ${recent.filter(countsAsPassed).length} passed, ${recent.filter(r => r.status === 'failed').length} failed` : 'No runs yet';
  return (
    <div className={cx('flex items-end gap-[2px] h-5', className)} role="img" aria-label={label} title={label}>
      {Array.from({ length: pad }).map((_, i) => <span key={`p${i}`} className="w-1 h-2 rounded-sm bg-raised" />)}
      {recent.map(r => (
        <span key={r.id} title={`${runLabel(r)} · ${r.session_title || ''} · ${formatRelative(r.started_at)}`}
          className={cx('w-1 rounded-sm', shownRunStatus(r) === 'completed' ? 'h-5 bg-success-solid' : r.status === 'failed' ? 'h-5 bg-danger-solid' : shownRunStatus(r) === 'warned' ? 'h-5 bg-warning-solid' : r.status === 'skipped' ? 'h-3 bg-line-strong' : 'h-3 bg-info-solid')} />
      ))}
    </div>
  );
}

// "Dashboard", "Schedule", "CI"…: who or what started the run.
const TRIGGER: Record<string, string> = {
  dashboard: 'Dashboard', schedule: 'Schedule', cli: 'Command line', ci: 'CI', batch: 'Batch', extension: 'Recorder',
  manual: 'Manual', desktop: 'Desktop app', dataset: 'Dataset', api: 'API', mcp: 'AI assistant', review: 'Review', smoke: 'Smoke',
};
export function triggerLabel(t: string | null | undefined): string {
  if (!t) return 'Unknown';
  if (TRIGGER[t]) return TRIGGER[t];
  if (t.startsWith('claude')) return 'AI assistant';
  return t.charAt(0).toUpperCase() + t.slice(1).replace(/[_-]/g, ' ');
}

export function runDurationMs(r: Run): number | null {
  if (!r.started_at || !r.completed_at) return null;
  const ms = new Date(r.completed_at).getTime() - new Date(r.started_at).getTime();
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}

export type DayBucket = { day: string; label: string; passed: number; unchecked: number; failed: number };
export function dayBuckets(runs: Run[], days: number): DayBucket[] {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const first = start.getTime() - (days - 1) * DAY;
  const out: DayBucket[] = Array.from({ length: days }, (_, i) => {
    const d = new Date(first + i * DAY);
    return { day: d.toISOString(), label: d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), passed: 0, unchecked: 0, failed: 0 };
  });
  for (const r of runs) {
    const t = runTime(r);
    if (!t || t < first) continue;
    const i = Math.floor((t - first) / DAY);
    if (i < 0 || i >= days) continue;
    // As the pass rate counts them (lib/passRate.ts): passed also with a known issue; a run that checked nothing apart, amber.
    if (passedWithoutChecks(r)) out[i].unchecked++;
    else if (countsAsPassed(r)) out[i].passed++;
    else if (r.status === 'failed') out[i].failed++;
  }
  return out;
}

function ChartTip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  const passed = payload.find((p: any) => p.dataKey === 'passed')?.value ?? 0;
  const failed = payload.find((p: any) => p.dataKey === 'failed')?.value ?? 0;
  const unchecked = payload.find((p: any) => p.dataKey === 'unchecked')?.value ?? 0;
  const total = passed + failed + unchecked;
  return (
    <div className="rounded-lg border border-line bg-card shadow-md px-3 py-2 text-xs min-w-36">
      <div className="font-medium text-ink mb-1">{label}</div>
      <div className="flex items-center justify-between gap-4 text-muted"><span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-success-solid" />Passed</span><span className="tabular-nums text-ink">{passed}</span></div>
      <div className="flex items-center justify-between gap-4 text-muted"><span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-danger-solid" />Failed</span><span className="tabular-nums text-ink">{failed}</span></div>
      {unchecked > 0 && <div className="flex items-center justify-between gap-4 text-muted"><span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-warning-solid" />No checks</span><span className="tabular-nums text-ink">{unchecked}</span></div>}
      {passed + failed > 0 && <div className="mt-1 pt-1 border-t border-line text-subtle">{Math.round((passed / total) * 100)}% passed</div>}
    </div>
  );
}

// Finished runs per day, passed stacked under failed.
export function PassFailChart({ runs, days = 14, height = 180, compact = false }: { runs: Run[]; days?: number; height?: number; compact?: boolean }) {
  const data = useMemo(() => dayBuckets(runs, days), [runs, days]);
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 6, right: 4, left: 0, bottom: 0 }} barCategoryGap={compact ? '18%' : '28%'}>
          {!compact && <CartesianGrid vertical={false} stroke="var(--qa-surface-border)" />}
          <XAxis dataKey="label" hide={compact} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} tick={{ fill: 'var(--qa-surface-textSubtle)', fontSize: 11 }} />
          <YAxis hide={compact} allowDecimals={false} tickLine={false} axisLine={false} width={28} tick={{ fill: 'var(--qa-surface-textSubtle)', fontSize: 11 }} />
          <Tooltip cursor={{ fill: 'var(--qa-surface-raised)' }} content={<ChartTip />} />
          <Bar dataKey="passed" name="Passed" stackId="r" fill="var(--qa-success-solid)" stroke="var(--qa-surface-card)" strokeWidth={1} maxBarSize={22} isAnimationActive={false} />
          <Bar dataKey="unchecked" name="No checks" stackId="r" fill="var(--qa-warning-solid)" stroke="var(--qa-surface-card)" strokeWidth={1} maxBarSize={22} isAnimationActive={false} />
          <Bar dataKey="failed" name="Failed" stackId="r" fill="var(--qa-danger-solid)" stroke="var(--qa-surface-card)" strokeWidth={1} radius={[3, 3, 0, 0]} maxBarSize={22} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** `runs`, `days`: of the chart beside it; "No checks" is explained only while there is such a run in it. */
export function ChartLegend({ className, runs, days = 14 }: { className?: string; runs?: Run[]; days?: number }) {
  const unchecked = useMemo(() => !!runs && dayBuckets(runs, days).some(d => d.unchecked > 0), [runs, days]);
  return (
    <div className={cx('flex items-center gap-3 text-xs text-muted', className)}>
      <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-success-solid" />Passed</span>
      {unchecked && <span className="flex items-center gap-1.5" title={NO_CHECKS_WHY}><span className="w-2 h-2 rounded-sm bg-warning-solid" />No checks</span>}
      <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-danger-solid" />Failed</span>
    </div>
  );
}

// A project's monogram tile, the same everywhere a project appears.
export function ProjectMark({ name, size = 'md', className }: { name: string; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const letters = name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
  return (
    <span aria-hidden className={cx('grid place-items-center shrink-0 rounded-md bg-brand-50 text-brand-700 ring-1 ring-brand-100 font-semibold',
      size === 'sm' ? 'w-5 h-5 text-[9px] rounded' : size === 'lg' ? 'w-11 h-11 text-sm rounded-lg' : 'w-8 h-8 text-[11px]', className)}>{letters}</span>
  );
}
