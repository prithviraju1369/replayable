// The tabs of a project's run list (pages/Runs.tsx). A run that passed with a known issue, or that
// checked nothing, has a tab of its own, amber, shown only while there is such a run, and each is
// called what the run's own verdict says ("Passed with a known issue": the QA-terms review of
// 2026-12-07, N9, found the filter called "Known issue" beside a verdict of another name). The pass
// rate above the list counts the first as passed and the second not (lib/passRate.ts). Pure; imports nothing.

export type RunTab = 'all' | 'completed' | 'knownFault' | 'nothing' | 'warnings' | 'failed' | 'running' | 'queued' | 'stopped';
type TabRun = { status: string; known_fault?: unknown; no_checks?: boolean | null; warned_count?: number | null; stopped_at?: string | null };

/** The tab a run is listed under (besides "All"). */
export function runTab(r: TabRun): Exclude<RunTab, 'all'> | string {
  if (r.stopped_at) return 'stopped';
  if (r.status === 'completed' && r.known_fault) return 'knownFault';
  if (r.status === 'completed' && r.no_checks) return 'nothing';
  // A step that only warns failed: the run's page says "Passed with warnings", so it is not under "Passed" (round three, D1).
  if (r.status === 'completed' && (r.warned_count ?? 0) > 0) return 'warnings';
  return r.status;
}

/** The tabs in their order; `dot`: the status whose colour the tab's dot has. `always`: shown at 0 too. */
export const RUN_TABS: { value: RunTab; label: string; dot: string | null; always: boolean }[] = [
  { value: 'all', label: 'All', dot: null, always: true },
  { value: 'completed', label: 'Passed', dot: 'completed', always: true },
  { value: 'knownFault', label: 'Passed with a known issue', dot: 'warned', always: false },
  { value: 'nothing', label: 'Nothing checked', dot: 'warned', always: false },
  { value: 'warnings', label: 'Passed with warnings', dot: 'warned', always: false },
  { value: 'failed', label: 'Failed', dot: 'failed', always: true },
  { value: 'running', label: 'Running', dot: 'running', always: true },
  { value: 'queued', label: 'Queued', dot: 'queued', always: true },
  { value: 'stopped', label: 'Stopped', dot: 'skipped', always: false },
];

/** How many runs each tab lists. */
export function runTabCounts(runs: TabRun[]): Record<string, number> {
  const c: Record<string, number> = { all: runs.length };
  for (const r of runs) { const t = runTab(r); c[t] = (c[t] || 0) + 1; }
  return c;
}
