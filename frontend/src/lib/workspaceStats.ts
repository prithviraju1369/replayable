// The numbers Home and Projects show: every project's runs and tests, loaded once per
// project and kept for a short while so moving between the two pages is instant.
// (One request per project for now; a workspace summary endpoint can replace it later.)
import { useEffect, useState } from 'react';
import { fetchRuns, fetchSessions } from './api';
import type { Project, Run, Session } from '../types';
import { passRateOf, passedWithoutChecks } from './passRate';

export type ProjectStats = {
  runs: Run[];
  sessions: Session[];
  /** the newest run, finished or not */
  latest: Run | null;
  /** passed share of the finished runs in the last 7 days (0-100), null when none finished */
  passRate7: number | null;
  /** newest activity: a run's start or a test's creation */
  lastActivity: string | null;
  /** tests whose latest finished run failed */
  failing: { session: { id: string; title: string }; run: Run }[];
};

const TTL = 30_000;
const cache = new Map<string, { at: number; value: ProjectStats }>();

export const DAY = 86_400_000;
export function runTime(r: Run): number {
  // A run stopped before it started happened when it was stopped; one that did not start at all
  // ("Did not start") happened when it ended. Neither has a start.
  const at = r.started_at || r.stopped_at || (r.status === 'failed' || r.status === 'completed' ? r.completed_at : null);
  const t = at ? new Date(at).getTime() : NaN;
  return Number.isNaN(t) ? 0 : t;
}
/** For sorting: a run that waits to start is the newest thing there is. */
export const runOrder = (r: Run): number => runTime(r) || Number.MAX_SAFE_INTEGER;
export const isFinished = (r: Run) => r.status === 'completed' || r.status === 'failed';

// What counts as passed is one rule, said in lib/passRate.ts: a run that passed with a known issue
// does, a run that checked nothing does not.
export function passRate(runs: Run[], from: number, to: number = Date.now()): number | null {
  return passRateOf(runs.filter(r => isFinished(r) && runTime(r) >= from && runTime(r) < to));
}

// The latest finished run of each test; the tests whose latest one failed.
export function failingTests(runs: Run[]): ProjectStats['failing'] {
  const latest = new Map<string, Run>();
  for (const r of runs) {
    if (!isFinished(r)) continue;
    const prev = latest.get(r.session_id);
    if (!prev || runTime(r) > runTime(prev)) latest.set(r.session_id, r);
  }
  return [...latest.values()].filter(r => r.status === 'failed').sort((a, b) => runTime(b) - runTime(a))
    .map(run => ({ session: { id: run.session_id, title: run.session_title || 'Untitled test' }, run }));
}

// The tests whose latest finished run did every step and checked nothing (lib/passRate.ts passedWithoutChecks): they
// cannot fail when the page is wrong, so Home lists them under "Needs attention" (the third look of 2026-12-07, A1).
export function uncheckedTests(runs: Run[]): ProjectStats['failing'] {
  const latest = new Map<string, Run>();
  for (const r of runs) {
    if (!isFinished(r)) continue;
    const prev = latest.get(r.session_id);
    if (!prev || runTime(r) > runTime(prev)) latest.set(r.session_id, r);
  }
  return [...latest.values()].filter(passedWithoutChecks).sort((a, b) => runTime(b) - runTime(a))
    .map(run => ({ session: { id: run.session_id, title: run.session_title || 'Untitled test' }, run }));
}
/** The tests whose newest run a person stopped: that run says nothing about them, so Home does not call them passed. */
export function stoppedTests(runs: Run[]): ProjectStats['failing'] {
  const latest = new Map<string, Run>();
  for (const r of runs) { const prev = latest.get(r.session_id); if (!prev || runOrder(r) > runOrder(prev)) latest.set(r.session_id, r); }
  return [...latest.values()].filter(r => r.stopped_at).map(run => ({ session: { id: run.session_id, title: run.session_title || 'Untitled test' }, run }));
}
/** How many tests have a finished run among these. */
export const testsThatRan = (runs: Run[]): number => new Set(runs.filter(isFinished).map(r => r.session_id)).size;

function summarise(runs: Run[], sessions: Session[]): ProjectStats {
  const sorted = [...runs].sort((a, b) => runOrder(b) - runOrder(a));
  const times = [...runs.map(runTime), ...sessions.map(s => new Date(s.created_at).getTime() || 0)].filter(Boolean);
  const newest = times.length ? Math.max(...times) : 0;
  return {
    runs: sorted,
    sessions,
    latest: sorted[0] || null,
    passRate7: passRate(runs, Date.now() - 7 * DAY),
    lastActivity: newest ? new Date(newest).toISOString() : null,
    failing: failingTests(runs),
  };
}

export async function loadProjectStats(projectId: string, force = false): Promise<ProjectStats> {
  const hit = cache.get(projectId);
  if (!force && hit && Date.now() - hit.at < TTL) return hit.value;
  let failed = false;
  const [r, s] = await Promise.all([
    fetchRuns(projectId).catch(() => { failed = true; return { runs: [] as Run[] }; }),
    fetchSessions(projectId).catch(() => { failed = true; return { sessions: [] as Session[] }; }),
  ]);
  // A refused or failed request keeps the last good numbers and is not remembered.
  if (failed && hit) return hit.value;
  const value = summarise(r.runs || [], s.sessions || []);
  if (!failed) cache.set(projectId, { at: Date.now(), value });
  return value;
}

export function peekProjectStats(projectId: string): ProjectStats | undefined {
  return cache.get(projectId)?.value;
}

// Stats for every project; `null` for a project still loading.
export function useWorkspaceStats(projects: Project[]) {
  const [stats, setStats] = useState<Record<string, ProjectStats | null>>(() => Object.fromEntries(projects.map(p => [p.id, peekProjectStats(p.id) || null])));
  const [loading, setLoading] = useState(true);
  const key = projects.map(p => p.id).join(',');
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setStats(Object.fromEntries(projects.map(p => [p.id, peekProjectStats(p.id) || null])));
    Promise.all(projects.map(p => loadProjectStats(p.id).then(v => { if (alive) setStats(prev => ({ ...prev, [p.id]: v })); })))
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { stats, loading };
}
