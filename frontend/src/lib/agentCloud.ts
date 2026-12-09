// The AI agent in the cloud, as the same bridge the desktop app offers (lib/desktop.ts
// AgentBridge), so pages/Agent.tsx shows both with one screen. Here the run is done by a
// hosted runner; this side asks the platform what happened since the last time it asked.
//
// The asking is a held request (`wait`): the platform answers the moment the runner
// reports something, so what the agent says it is doing ("Thinking…") is on the page when
// it is said, not up to a second later. A platform from before this answers at once and
// is then asked once a second, as it always was.
//
// The live view (`live`): the platform relays the browser's pictures as a stream. An <img>
// cannot send the sign-in, so the page first asks for a ticket (one run, one connection,
// 30 seconds) and puts it in the stream's address. Whether the stream is alive comes back
// with the same held request.
import { apiFetch, API_BASE } from './api';
import type { AgentBridge, AgentEvent, AgentRunSnapshot, AgentShot } from './desktop';
import type { LiveSource, LiveStatus } from './agentLive';

const POLL_MS = 1000;
const WAIT_SECONDS = 15;
type Result = { ok: boolean; error?: string; code?: string };
const tried = async <T extends object>(fn: () => Promise<T>): Promise<T & Result | Result> => {
  try { return { ok: true, ...(await fn()) }; } catch (err: any) { return { ok: false, error: err.message, code: err.code }; }
};

export function createCloudAgent(): AgentBridge {
  let runId: string | null = null, lastSeq = 0, shotAt = 0, active = false;
  const listeners = new Set<(e: AgentEvent) => void>();
  let looping = false, generation = 0;
  // `viewer`: this page's place at the stream (from its ticket). `statusFor`: the viewer the
  // last answer about the stream was for; an answer from before the ticket says nothing
  // about this page's connection. `asking`: the held request, cut short when that changes.
  let viewer: string | null = null, statusFor: string | null = null, liveStatus: LiveStatus = { on: false, connected: false };
  let asking: AbortController | null = null, cut = false;
  const tell = (e: AgentEvent) => { for (const cb of listeners) { try { cb(e); } catch { /* listener error */ } } };
  const sleep = (ms: number) => new Promise<void>(r => window.setTimeout(r, ms));

  // → how long to leave before asking again.
  async function poll(): Promise<number> {
    if (!runId || !active) return POLL_MS;
    if (document.visibilityState === 'hidden' && Math.random() < 0.7) return POLL_MS;   // a hidden tab asks less often
    const mine = runId, asked = viewer;
    asking = new AbortController(); cut = false;
    try {
      const ls = `${liveStatus.on ? 1 : 0}${liveStatus.connected ? 1 : 0}`;
      const r = await apiFetch<{ events: AgentEvent[]; shot: (AgentShot & { at?: number }) | null; active: boolean; waited?: boolean; live?: LiveStatus }>(
        `/agent/cloud/${mine}/events?after=${lastSeq}&shotAt=${shotAt}&wait=${document.visibilityState === 'hidden' ? 0 : WAIT_SECONDS}&ls=${asked === statusFor ? ls : 'new'}${asked ? `&viewer=${encodeURIComponent(asked)}` : ''}`, { signal: asking.signal });
      if (runId !== mine) return 0;
      if (r.live) { liveStatus = { on: r.live.on === true, connected: r.live.connected === true }; statusFor = asked; }
      if (r.shot) { shotAt = r.shot.at || Date.now(); tell({ type: 'SCREENSHOT', payload: { data_url: r.shot.data_url, step: r.shot.step, url: r.shot.url }, seq: 0 }); }
      for (const e of r.events) { lastSeq = Math.max(lastSeq, e.seq); tell(e); }
      if (!r.active) { active = false; liveStatus = { on: false, connected: false }; tell({ type: 'CLOSED', payload: {}, seq: 0 }); }
      // A platform that held the request has already done the waiting.
      return r.waited ? 60 : POLL_MS;
    } catch { return cut ? 0 : POLL_MS; /* a missed beat; the next one catches up */ }
    finally { asking = null; }
  }
  async function loop(mine: number) {
    while (mine === generation && listeners.size > 0) await sleep(await poll());
    if (mine === generation) looping = false;
  }
  function watch() { if (!looping) { looping = true; generation += 1; loop(generation); } }
  function unwatch() { if (listeners.size === 0) { generation += 1; looping = false; } }
  const forget = () => { viewer = null; statusFor = null; liveStatus = { on: false, connected: false }; };

  const liveFor = (id: string): LiveSource => ({
    key: id,
    open: async () => {
      if (runId !== id || !active) return null;
      const t = await apiFetch<{ ticket: string; viewer: string }>(`/agent/cloud/${id}/view-ticket`, { method: 'POST' });
      viewer = t.viewer;
      cut = true; asking?.abort();      // ask again, now about this page's own connection
      return `${API_BASE}/agent/cloud/${id}/live?ticket=${encodeURIComponent(t.ticket)}`;
    },
    status: () => (runId === id && active ? { on: liveStatus.on, connected: viewer && statusFor === viewer ? liveStatus.connected : null } : { on: false, connected: false }),
  });

  return {
    start: (config) => tried(async () => { const r = await apiFetch<{ run: { id: string } }>('/agent/cloud', { method: 'POST', body: JSON.stringify(config) }); runId = r.run.id; lastSeq = 0; shotAt = 0; active = true; forget(); return {}; }),
    command: (cmd) => (runId ? tried(() => apiFetch<object>(`/agent/cloud/${runId}/command`, { method: 'POST', body: JSON.stringify(cmd) })) : Promise.resolve({ ok: false, error: 'No run is in progress' })),
    state: async () => {
      const r = await apiFetch<{ run: (AgentRunSnapshot & { lastShot: (AgentShot & { at?: number }) | null }) | null }>('/agent/cloud/current');
      if (r.run) { if (runId !== r.run.id) forget(); runId = r.run.id; lastSeq = r.run.history.reduce((m, e) => Math.max(m, e.seq), 0); shotAt = r.run.lastShot?.at || 0; active = r.run.active; }
      else { runId = null; active = false; forget(); }
      return { ok: true, run: r.run };
    },
    shot: async (step) => { if (!runId) return { ok: false, shot: null }; try { const r = await apiFetch<{ shot: AgentShot | null }>(`/agent/cloud/${runId}/shot/${step}`); return { ok: true, shot: r.shot }; } catch { return { ok: false, shot: null }; } },
    clear: () => (runId ? tried(async () => { await apiFetch(`/agent/cloud/${runId}/clear`, { method: 'POST' }); runId = null; active = false; forget(); return {}; }) : Promise.resolve({ ok: true })),
    onEvent: (cb) => { listeners.add(cb); watch(); return () => { listeners.delete(cb); unwatch(); }; },
    live: (id) => liveFor(id),
  };
}
