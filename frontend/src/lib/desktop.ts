// The desktop app loads this dashboard in its window and exposes `window.qaDesktop`
// (desktop/src/dashboardPreload.cjs). Pages use it to show this machine's state and to
// drive test runs on this computer, its schedules and the browser sign-in hand-off.
// On the web `desktop()` is null and nothing desktop-specific renders.
import { useEffect, useState } from 'react';

/** What the last firing of a schedule did: queued a run, or was skipped and why. */
export interface DesktopScheduleOutcome {
  state: 'queued' | 'skipped' | 'failed' | string;
  reason: 'worker-stopped' | 'previous-run-active' | 'sign-in-again' | 'error' | string | null;
  message: string | null;
  runId?: string | null;
  at?: string | null;
}

/** `atTime` ("09:30", this computer's clock) makes it a daily schedule; without it the schedule repeats every `everyMinutes`. `nextRunAt` is computed by the app, never stored. */
export interface DesktopSchedule { id: string; sessionId: string; /** 'saved-batch': `sessionId` is a saved batch's id (app 1.1.43 and later). */ kind?: 'saved-batch'; title: string; everyMinutes: number; atTime?: string; createdAt?: string; enabled: boolean; nextRunAt?: string | null; lastRunAt?: string | null; lastRunId?: string | null; lastOutcome?: DesktopScheduleOutcome | null }

const INTERVALS: Record<number, string> = { 15: 'Every 15 minutes', 30: 'Every 30 minutes', 60: 'Every hour', 360: 'Every 6 hours', 1440: 'Every 24 hours' };
/** "Every day at 09:30", "Every hour": how often a schedule runs, in words. */
export function scheduleLabel(s: Pick<DesktopSchedule, 'everyMinutes' | 'atTime'>): string {
  if (s.atTime && /^\d{1,2}:\d{2}$/.test(s.atTime)) {
    const [h, m] = s.atTime.split(':').map(Number);
    // The person's own way of writing a time (09:30 or 9:30 AM).
    return `Every day at ${new Date(2000, 0, 1, h, m).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  }
  return INTERVALS[s.everyMinutes] || `Every ${s.everyMinutes} minutes`;
}

/** One browser engine on this computer. `installed` is null until the app has looked; `installing.forRun` is a download a test run started (it cannot be cancelled from the page). */
export interface DesktopBrowser {
  id: 'chromium' | 'firefox' | 'webkit' | string;
  label: string;
  installed: boolean | null;
  installing: { percent: number | null; total: string | null; forRun: boolean } | null;
  error: string | null;
}

export interface DesktopStatus {
  version: string;
  /** 'darwin' | 'win32' | 'linux'. Missing in older desktop app versions. */
  platform?: string;
  apiUrl: string;
  dashboardUrl: string;
  signedIn: boolean;
  orgId: string | null;
  hostname: string;
  worker: {
    state: 'stopped' | 'starting' | 'running' | 'crashed' | string;
    hasKey: boolean;
    keyError: string | null;
    error: string | null;
    autoStart: boolean;
    evidence: 'device' | 'cloud';
    proxyUrl: string | null;
    /** A browser window opens for each test. Missing in older desktop app versions. */
    showBrowser?: boolean;
    /** A system notification when a test starts and ends (the person's own, or one on a computer of theirs). Missing in desktop app versions before 1.1.22, which have none. */
    runNotices?: boolean;
    /** The test being run now; `title` only for runs this app started (a schedule, Run now). Missing in older desktop app versions. */
    job?: { runId: string; title: string | null } | null;
    browsersReady: boolean;
    log: string[];
  };
  /** Chromium, Firefox and WebKit on this computer. Missing in desktop app versions before 1.1.7, which have Chromium only. */
  browsers?: DesktopBrowser[];
  schedules: DesktopSchedule[];
  /** Schedules of the person's other workspaces, which wait until this computer is signed in there again. Missing in desktop app versions before 1.1.62, which show every schedule in every workspace. */
  schedulesElsewhere?: { orgId: string; name: string | null; count: number }[];
  /** "Start Replayable when I sign in to this computer"; `supported` is false in a development run and on Linux. Missing in older desktop app versions. */
  startAtLogin?: { supported: boolean; enabled: boolean };
  /** `ready`: downloaded, installs on quit (Mac). `available`: a newer version to download by hand from `downloadUrl` (Windows). Missing in older desktop app versions. */
  update?: { automatic: boolean; ready: string | null; available: string | null; downloadUrl: string };
  /** The app's own sign-in (a 7-day token it renews itself); `needsSignIn` means schedules have stopped firing. */
  session?: { state: 'none' | 'ok' | 'expiring' | 'expired' | string; expiresAt: string | number | null; needsSignIn: boolean; message: string | null };
  handoff: { code: string; state: 'waiting' | 'failed' | string; error: string | null; connectUrl: string | null } | null;
  dashboard: { state: string; error: string | null };
}

type Result = { ok: boolean; error?: string; code?: string; run?: { id: string } };
type StartAtLoginResult = { ok: boolean; error?: string; supported?: boolean; enabled?: boolean };

export interface DesktopBridge {
  status: () => Promise<DesktopStatus>;
  onStatus: (cb: (s: DesktopStatus) => void) => () => void;
  signInWithBrowser: () => Promise<Result>;
  signOut: () => Promise<Result>;
  cancelSignIn: () => Promise<Result>;
  startWorker: () => Promise<Result>;
  stopWorker: () => Promise<Result>;
  updateSettings: (patch: Partial<{ evidence: 'device' | 'cloud'; proxyUrl: string | null; autoStartWorker: boolean; showBrowser: boolean; runNotices: boolean }>) => Promise<Result>;
  setSchedules: (schedules: DesktopSchedule[]) => Promise<Result>;
  runNow: (sessionId: string) => Promise<Result>;
  openExternal: (url: string) => Promise<Result>;
  /** Missing in older desktop app versions. */
  getStartAtLogin?: () => Promise<StartAtLoginResult>;
  setStartAtLogin?: (enabled: boolean) => Promise<StartAtLoginResult>;
  /** Download Firefox or WebKit to this computer, or stop that download. Missing in desktop app versions before 1.1.7. */
  installBrowser?: (engine: string) => Promise<Result>;
  cancelBrowserInstall?: (engine: string) => Promise<Result>;
  /** The AI agent. Missing in desktop app versions before 1.1.0. */
  agent?: AgentBridge;
}

/** One thing the agent reported: see pages/Agent.tsx for the kinds. */
export interface AgentEvent { type: string; payload: Record<string, any>; seq: number; at?: number }
export interface AgentShot { data_url: string; step: number | null; url: string | null }
export interface AgentRunSnapshot { id: string; startedAt: string; instruction: string; targetUrl: string; projectId: string; variableNames: string[]; active: boolean; ended: string | null; history: AgentEvent[]; lastShot: AgentShot | null }
/** What the person does with a run in the live view (cloud only): x, y are fractions 0–1 of
    the live picture. `show`: a "Show it" click during a pause, the right element for the open item. */
export type AgentInput = { kind: 'click'; x: number; y: number; show?: boolean } | { kind: 'type'; text: string } | { kind: 'key'; key: string } | { kind: 'scroll'; dy: number };
/** Every command a run takes. A run answers a clear refusal for one that does not fit its
    state (an older desktop app: "Unknown command"). */
export type AgentCommand =
  | { cmd: 'stop' | 'reject' | 'undo' | 'takeover' }
  | { cmd: 'resume'; note?: string } | { cmd: 'note'; text: string } | { cmd: 'confirm'; exclude?: string[] }
  | { cmd: 'reopen'; item: number; reason?: string }
  | { cmd: 'rewind'; to: string; note?: string }
  | { cmd: 'continue'; note?: string }
  | { cmd: 'replay'; exclude?: string[] }
  | ({ cmd: 'input' } & AgentInput)
  | { cmd: 'handback'; note?: string };
export interface AgentBridge {
  /** The agent's browser is shown only in the page (cloud, desktop app 1.1.19 and later), so the
      page offers take control and show it. Older desktop apps open a browser window instead. */
  inApp?: boolean;
  /** `startAfter`: a test whose steps run first (then no address is given). The desktop app does it from 1.1.45. */
  start: (config: { instruction: string; targetUrl?: string; projectId: string; variables?: Record<string, string>; startAfter?: string }) => Promise<Result>;
  command: (cmd: AgentCommand) => Promise<Result>;
  state: () => Promise<{ ok: boolean; run: AgentRunSnapshot | null }>;
  shot: (step: number) => Promise<{ ok: boolean; shot: AgentShot | null }>;
  clear: () => Promise<Result>;
  onEvent: (cb: (e: AgentEvent) => void) => () => void;
  /** The live view of a run, where the bridge itself can say where it is (the cloud).
      In the desktop app the run says so in a LIVE event instead (lib/agentRun.ts liveUrl). */
  live?: (runId: string) => import('./agentLive').LiveSource;
}

declare global { interface Window { qaDesktop?: DesktopBridge } }

export function desktop(): DesktopBridge | null {
  return typeof window !== 'undefined' && window.qaDesktop ? window.qaDesktop : null;
}

// The name of the computer this dashboard runs on, inside the desktop app (null on the web
// and until the app has answered). One person can be signed in to the app on several
// computers: a run started here says so (`startedHere`), so that this computer takes it
// first and, when another one does, its screenshots are uploaded to where the person is.
// The name is the one the app's test engine registers under.
let computerName: string | null = null;
// This computer is still getting ready: the app is downloading the test browser (its first
// start, about a minute) and nothing has gone wrong. A run started in that time is held
// for this computer instead of leaving for another one or the cloud (backend lib/runRoute.js
// FROM_COMPUTER_READY_SECONDS), so every request that starts runs says so.
let gettingReady = false;
function noteStatus(s: DesktopStatus | null | undefined) {
  computerName = s?.hostname || null;
  gettingReady = !!s && s.worker?.state === 'starting' && !s.worker.error && !s.worker.keyError;
}
if (typeof window !== 'undefined' && window.qaDesktop) {
  window.qaDesktop.status().then(noteStatus).catch(() => {});
  try { window.qaDesktop.onStatus(noteStatus); } catch { /* nothing to listen to */ }
}
export const thisComputer = (): string | null => computerName;
export const thisComputerGettingReady = (): boolean => !!computerName && gettingReady;
/** The body of a request that starts runs, with the computer it is started on and, while that computer is getting ready, that it is. */
export const startedHere = <T extends object>(body: T): T => (computerName ? { ...body, fromComputer: computerName, ...(gettingReady ? { fromComputerState: 'starting' } : {}) } : body);

export function useDesktopStatus(): DesktopStatus | null {
  const [status, setStatus] = useState<DesktopStatus | null>(null);
  useEffect(() => {
    const d = desktop();
    if (!d) return;
    let alive = true;
    d.status().then(s => { if (alive) setStatus(s); }).catch(() => {});
    const off = d.onStatus(s => { if (alive) setStatus(s); });
    return () => { alive = false; off(); };
  }, []);
  return status;
}
