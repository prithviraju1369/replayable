// What the organization's computers allow for a run: which browsers can be
// ticked, whether BrowserStack is offered, whether a run can be slowed down. WHERE a run
// goes is no longer chosen here: the platform decides and the dashboard says it
// (runRoute.ts, useRunRoute.ts).
import { useEffect, useState } from 'react';
import { apiFetch } from './api';
import { engineNames } from './browserNames';

export type Execution = 'browser' | 'auto' | 'local' | 'hosted';

export interface RunTargets {
  loading: boolean;
  /** false when workers could not be read; every option is then offered and the backend decides. */
  known: boolean;
  workersRegistered: number;
  workersOnline: number;
  /** BrowserStack credentials are stored for this organization */
  gridConfigured: boolean;
  /** Firefox / WebKit on the organization's own computers: 'installed' on one of them, 'installable' when one downloads it for a run that needs it; absent when no computer can run it. */
  localEngines: LocalEngineSupport;
}

/** What a registered computer says about its browsers. A desktop app before 1.1.7 or an older command-line runner says nothing: it has Chromium only. */
export type LocalEngineState = 'installed' | 'installable';
export type LocalEngineSupport = Partial<Record<string, LocalEngineState>>;
export const EXTRA_ENGINES = ['firefox', 'webkit'];
/** The first desktop app version that can install Firefox and WebKit. */
export const DESKTOP_ENGINES_VERSION = '1.1.7';

export function localEngineSupport(workers: { capabilities?: Record<string, unknown> | null }[]): LocalEngineSupport {
  const out: LocalEngineSupport = {};
  for (const id of EXTRA_ENGINES) {
    if (workers.some(w => Array.isArray(w.capabilities?.engines) && (w.capabilities!.engines as unknown[]).includes(id))) out[id] = 'installed';
    else if (workers.some(w => w.capabilities?.installsEngines === true)) out[id] = 'installable';
  }
  return out;
}

export const UNKNOWN_TARGETS: RunTargets = { loading: true, known: false, workersRegistered: 0, workersOnline: 0, gridConfigured: false, localEngines: {} };

export async function loadRunTargets(): Promise<RunTargets> {
  const [ws, grid] = await Promise.allSettled([
    apiFetch<{ workers: { online: boolean; capabilities?: Record<string, unknown> | null }[] }>('/workers'),
    apiFetch<{ configured: boolean; feature: boolean }>('/grid/browsers'),
  ]);
  if (ws.status !== 'fulfilled') return { ...UNKNOWN_TARGETS, loading: false };
  const workers = ws.value.workers || [];
  return {
    loading: false,
    known: true,
    workersRegistered: workers.length,
    workersOnline: workers.filter(w => w.online).length,
    gridConfigured: grid.status === 'fulfilled' && !!grid.value.configured,
    localEngines: localEngineSupport(workers),
  };
}

// `refreshKey` re-reads the targets when it changes (the desktop app's worker coming online).
export function useRunTargets(refreshKey: string | number = 0): RunTargets {
  const [targets, setTargets] = useState<RunTargets>(UNKNOWN_TARGETS);
  useEffect(() => {
    let alive = true;
    loadRunTargets().then(t => { if (alive) setTargets(t); }).catch(() => { if (alive) setTargets({ ...UNKNOWN_TARGETS, loading: false }); });
    return () => { alive = false; };
  }, [refreshKey]);
  return targets;
}

// "This browser" hands the run's values to the person's own browser, so the server refuses
// it when the run would carry a private value this person may not read (backend
// lib/browserRunSecrets.js). `access` is what GET /sessions/:id says for this person;
// `environmentId` the dialog's choice ('' = the test's default, 'none' = no environment).
// Returns the reason to show, or null when the run may be started. The server decides.
export function browserRunRefusal(access: import('../types').BrowserRunAccess | null | undefined, environmentId: string, defaultEnvironmentId: string | null | undefined): string | null {
  if (!access?.refused) return null;
  const used = environmentId === 'none' ? null : environmentId || defaultEnvironmentId || null;
  const reason = used ? access.refused.environments?.[used] ?? null : access.refused.none;
  return reason ? access.messages?.[reason] || 'This test uses private values, so a run in your own browser is for owners and admins. Run it on a computer with the desktop app or in the cloud instead.' : null;
}

const listNames = (ids: string[]) => engineNames(ids);

// What to say under the browsers once Firefox or WebKit is ticked: a download that this
// run will start, where an automatic run goes, or how to get the engine onto a computer.
export function engineNote(t: RunTargets, picked: string[], execution: Execution | ''): string | null {
  const extra = picked.filter(e => e !== 'chromium');
  if (!t.known || extra.length === 0) return null;
  const toFetch = extra.filter(e => t.localEngines[e] === 'installable');
  const missing = extra.filter(e => !t.localEngines[e]);
  const verb = (ids: string[]) => (ids.length > 1 ? 'are' : 'is');
  if (execution === 'local' && toFetch.length) return `${listNames(toFetch)} ${verb(toFetch)} not on your computer yet. It is downloaded there when this run starts (a few hundred MB, once), and the test runs when the download is done.`;
  if (execution === 'auto' && toFetch.length) return `${listNames(toFetch)} ${verb(toFetch)} not on your computer yet, so this run goes to the cloud. To run ${toFetch.length > 1 ? 'them' : 'it'} on your computer, install ${toFetch.length > 1 ? 'them' : 'it'} there first: in the desktop app, Where tests run → Browsers on this computer.`;
  if (missing.length) return `To run ${listNames(missing)} on a computer of yours: in the desktop app (version ${DESKTOP_ENGINES_VERSION} or later), open Where tests run → Browsers on this computer; from the command line, "replayable-runner browsers install ${missing.join(' ')}".`;
  return null;
}

// Whether the BrowserStack section is offered at all, and why not.
export function gridHint(t: RunTargets): TargetHint | null {
  if (!t.known) return null;
  if (!t.gridConfigured) return { text: "Connect your BrowserStack account to run tests in real Edge on Windows and other browsers on BrowserStack's machines.", to: '/settings#browserstack', linkLabel: 'Settings' };
  return null;
}

/** `to` is a dashboard path, or a full https address for a page outside the dashboard (the router's Link opens both). */
export interface TargetHint { text: string; to?: string; linkLabel?: string }

// Replay speed: slowing a run down so a person can watch it. Offered only where the time
// is the person's own: a run explicitly on their computer ("local"), where the backend
// accepts `stepDelayMs` (lib/stepDelay.js refuses it for anything that may run in the
// cloud, "auto" included, and for BrowserStack and the cloud-only engines), and "this
// browser" when the extension says it can (`replay-speed` in its features), which also
// offers step by step. An empty list means the choice is not shown at all.
export type RunSpeed = 'normal' | 'slow' | 'step';
export const SLOW_STEP_DELAY_MS = 1000;
export interface SpeedOption { value: RunSpeed; label: string }
export function speedOptions(execution: Execution | '', { extensionFeatures = [], cloudBrowsers = false }: { extensionFeatures?: string[]; cloudBrowsers?: boolean } = {}): SpeedOption[] {
  const normal: SpeedOption = { value: 'normal', label: 'Normal' };
  const slow: SpeedOption = { value: 'slow', label: 'Slow: a one-second pause after each step' };
  if (execution === 'browser') {
    return extensionFeatures.includes('replay-speed') ? [normal, slow, { value: 'step', label: 'Step by step: you press Next step on the page' }] : [];
  }
  if (execution === 'local' && !cloudBrowsers) return [normal, slow];
  return [];
}
// Why the choice is missing, where saying so helps.
export function speedHint(execution: Execution | '', { extensionFeatures = [], cloudBrowsers = false }: { extensionFeatures?: string[]; cloudBrowsers?: boolean } = {}): string | null {
  if (execution === 'browser') return extensionFeatures.includes('replay-speed') ? null : 'Update the Replayable Recorder extension to slow a run down or go through it step by step.';
  if (execution === 'auto') return 'A run on your own computer or in this browser can be slowed down so that you can watch it. In the cloud and on a teammate\'s computer, runs go at normal speed.';
  void cloudBrowsers;
  return null;
}
/** What to send with a run on the person's computer for a speed. */
export function stepDelayFor(speed: RunSpeed): number {
  return speed === 'slow' ? SLOW_STEP_DELAY_MS : 0;
}

// The same rule as the backend's (lib/browserstack.js isPrivateAddress): an address on the
// person's own machine or network, which a browser in BrowserStack's data centre cannot
// open. An address still holding a {{VARIABLE}} is unknown here; the backend decides.
export const GRID_PRIVATE_ADDRESS_MESSAGE = "BrowserStack's browsers cannot reach a site on your own network. Run it on this computer with Firefox or Safari instead.";
export function isPrivateAddress(raw: string | null | undefined): boolean {
  let host: string;
  try { host = new URL(String(raw || '').trim()).hostname.toLowerCase(); } catch { return false; }
  host = host.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return false;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const a = Number(v4[1]), b = Number(v4[2]);
    return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  if (host.includes(':')) return host === '::1' || host === '::' || /^f[cd][0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host);
  return false;
}
