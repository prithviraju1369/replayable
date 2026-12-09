import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import { formatMinutes, formatNumber } from '../ui/format';

// What GET /orgs/current/entitlements answers (counts and usage only: nothing is limited or priced).
export interface WorkspaceUsage {
  counts: { projects: number; sessions: number; seats: number; viewers?: number };
  usage: { hostedMinutes: number; storageGb: number; storage?: { screenshotsBytes: number; networkLogsBytes: number; wholePagesBytes?: number }; agentRuns: number; agentSteps: number; agentTokens?: number; gridMinutes?: number };
}

export function fetchWorkspaceUsage(): Promise<WorkspaceUsage> {
  return apiFetch<WorkspaceUsage & { entitlements?: WorkspaceUsage }>('/orgs/current/entitlements').then(r => r.entitlements ?? r);
}

const size = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${(bytes / 1e6).toFixed(1)} MB`);

// Settings → Usage: what this workspace used this month, and what it keeps. For the people who run it.
export function UsageSection({ usage }: { usage: WorkspaceUsage | null }) {
  if (!usage) return null;
  const u = usage.usage;
  const rows: [string, string][] = [
    ['Minutes run in the cloud', formatMinutes(u.hostedMinutes)],
    ['Minutes run on BrowserStack', formatMinutes(u.gridMinutes ?? 0)],
    ['Storage kept', `${formatNumber(u.storageGb)} GB`],
    ['Tests created with AI', `${formatNumber(u.agentRuns)} (${formatNumber(u.agentSteps)} steps)`],
    ['AI tokens', formatNumber(u.agentTokens ?? 0)],
  ];
  return (
    <section className="space-y-2" id="usage">
      <h2 className="font-medium text-ink">Usage this month</h2>
      <dl className="text-sm space-y-1.5 max-w-xl" data-testid="settings-usage">
        {rows.map(([label, value]) => <div key={label} className="flex justify-between gap-3"><dt className="text-muted">{label}</dt><dd className="text-ink tabular-nums">{value}</dd></div>)}
      </dl>
      {u.storage && <p className="text-xs text-muted">Storage: screenshots {size(u.storage.screenshotsBytes)} · what pages sent and received {size(u.storage.networkLogsBytes)}{u.storage.wholePagesBytes ? ` · pictures of whole pages ${size(u.storage.wholePagesBytes)}` : ''}</p>}
    </section>
  );
}
