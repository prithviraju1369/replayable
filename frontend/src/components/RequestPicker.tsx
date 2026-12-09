// The requests a test's page made in its last run, to choose one from instead of typing
// its address: "Force a server's answer" is about a request the page already makes.
// Read once from the last run's network log; nothing is shown when there is none.
import { useEffect, useState } from 'react';
import { Select } from '../ui';
import { fetchRunNetworkLog } from '../lib/api';
import { isCall, type NetworkEntry } from '../lib/networkLog';

export interface PickedRequest { method: string; pattern: string }
// A request's address as a pattern for "requests like this one": its path, with the parts
// that are an id (a number, a long code) left open.
export function patternOf(url: string): string {
  let path = url;
  try { path = new URL(url, 'http://x').pathname; } catch { /* as written */ }
  const parts = path.split('/').map(p => (/^\d+$/.test(p) || /^[0-9a-f]{8}-[0-9a-f-]{20,}$/i.test(p) || (/\d/.test(p) && p.length >= 16) ? '*' : p));
  return parts.join('/') || '/';
}

export function RequestPicker({ runId, onPick }: { runId: string | null | undefined; onPick: (request: PickedRequest) => void }) {
  const [calls, setCalls] = useState<{ method: string; pattern: string; status: number | null }[]>([]);
  useEffect(() => {
    let live = true;
    if (!runId) { setCalls([]); return; }
    fetchRunNetworkLog(runId).then(({ log }) => {
      if (!live) return;
      const seen = new Map<string, { method: string; pattern: string; status: number | null }>();
      for (const e of ((log?.entries || []) as NetworkEntry[])) {
        if (!isCall(e)) continue;
        const method = String(e.method || 'GET').toUpperCase(), pattern = patternOf(e.url);
        const key = `${method} ${pattern}`;
        if (!seen.has(key)) seen.set(key, { method, pattern, status: typeof e.status === 'number' ? e.status : null });
      }
      setCalls([...seen.values()].slice(0, 60));
    }).catch(() => { if (live) setCalls([]); });
    return () => { live = false; };
  }, [runId]);
  if (!calls.length) return null;
  return (
    <Select value="" onChange={e => { const c = calls[Number(e.target.value)]; if (c) onPick({ method: c.method, pattern: c.pattern }); e.target.value = ''; }} aria-label="Pick from the requests of the last run" className="!w-auto max-w-full text-xs" data-testid="request-picker">
      <option value="">Pick from the requests of the last run…</option>
      {calls.map((c, i) => <option key={i} value={String(i)}>{c.method} {c.pattern}{c.status ? ` (answered ${c.status})` : ''}</option>)}
    </Select>
  );
}
