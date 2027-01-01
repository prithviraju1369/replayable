// Whether the Replayable Recorder is in this browser and signed in to this dashboard's
// backend, from its answer on the page bridge (extensionBridge.ts), kept fresh while the
// person installs or connects it in another tab. Also the one-click connect: the extension
// starts its sign-in hand-off, this signed-in page approves the code, and the extension
// claims the session by itself (the same approval the /connect page makes).
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from './api';
import { detectExtension, startExtensionConnect, type ExtensionInfo } from './extensionBridge';

export type RecorderState =
  | 'checking'      // first ping not answered yet
  | 'unsupported'   // Safari, Firefox or a phone: Chrome extensions do not run here
  | 'missing'       // a Chromium browser without the recorder (or with it disabled)
  | 'signedOut'     // installed, holds no session for this backend
  | 'connected'     // installed and signed in to this backend
  | 'legacy';       // installed, too old to say whether it is signed in or to connect in one click

const CONNECTED_EVENT = 'qa:recorder-connected';
export interface RecorderStatus { state: RecorderState; info: ExtensionInfo | null; recheck: () => Promise<RecorderState> }

/** A phone or a tablet: nothing can be recorded there, whichever browser it is. */
export const onPhone = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Chrome extensions run in desktop Chromium browsers only (Chrome, Edge, Brave, Arc, Opera …). */
export function recorderBrowserSupported(): boolean {
  const ua = navigator.userAgent;
  if (onPhone()) return false;
  const brands: { brand: string }[] | undefined = (navigator as any).userAgentData?.brands;
  if (brands?.some(b => /Chromium|Google Chrome|Microsoft Edge|Brave/i.test(b.brand))) return true;
  return /Chrome\/|Chromium\/|Edg\//.test(ua) && !/Firefox\//.test(ua);
}

function stateOf(info: ExtensionInfo | null): RecorderState {
  if (!info) return recorderBrowserSupported() ? 'missing' : 'unsupported';
  if (info.signedIn === true) return 'connected';
  if (info.signedIn === false && info.features.includes('connect')) return 'signedOut';
  return 'legacy';
}

/** `poll`: keep asking (every 2 s while it is missing, 3 s while it is not connected), and
 *  again whenever the tab comes back into view; 'focus' only rechecks when the tab comes back. */
export function useRecorderStatus({ poll = true }: { poll?: boolean | 'focus' } = {}): RecorderStatus {
  const [info, setInfo] = useState<ExtensionInfo | null>(null);
  const [state, setState] = useState<RecorderState>('checking');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const recheck = useCallback(async () => {
    const found = await detectExtension(true).catch(() => null);
    const next = stateOf(found);
    if (alive.current) { setInfo(found); setState(next); }
    return next;
  }, []);

  useEffect(() => { recheck(); }, [recheck]);
  // Connected from another part of this page: the side menu says so at once, not after a reload.
  useEffect(() => { window.addEventListener(CONNECTED_EVENT, recheck); return () => window.removeEventListener(CONNECTED_EVENT, recheck); }, [recheck]);

  useEffect(() => {
    if (poll !== true || state === 'connected' || state === 'unsupported' || state === 'checking') return;
    const t = setInterval(recheck, state === 'missing' ? 2000 : 3000);
    return () => clearInterval(t);
  }, [poll, state, recheck]);

  useEffect(() => {
    if (!poll) return;
    const onVisible = () => { if (document.visibilityState === 'visible') recheck(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => { document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', onVisible); };
  }, [poll, recheck]);

  return { state, info, recheck };
}

export type ConnectPhase = 'idle' | 'starting' | 'approving' | 'waiting' | 'done' | 'already' | 'error';
export interface ConnectError { message: string; kind: 'missing' | 'outdated' | 'not-user' | 'timeout' | 'failed' }

const SIGN_IN_WAIT_MS = 30_000;

/** The one-click connect. Run it only from an explicit button press: it signs the recorder in
 *  as the person on this page, into `orgId` (the workspace selected in the dashboard). */
export function useConnectRecorder({ orgId, isUser, onConnected }: { orgId: string | null | undefined; isUser: boolean; onConnected?: () => void }) {
  const [phase, setPhase] = useState<ConnectPhase>('idle');
  const [error, setError] = useState<ConnectError | null>(null);
  const busy = phase === 'starting' || phase === 'approving' || phase === 'waiting';

  const connect = useCallback(async () => {
    setError(null);
    const fail = (kind: ConnectError['kind'], message: string) => { setError({ kind, message }); setPhase('error'); };
    if (!isUser) return fail('not-user', 'This page is signed in with an API key. Sign in with your own account to connect the recorder.');
    setPhase('starting');
    const found = await detectExtension(true).catch(() => null);
    if (!found) return fail('missing', 'The recorder is not answering on this page. Check that it is installed and turned on in chrome://extensions, then reload this page.');
    if (found.signedIn === true) { setPhase('already'); onConnected?.(); return; }
    if (!found.features.includes('connect')) return fail('outdated', 'This version of the recorder cannot be connected from here. Build the current version and press Reload on its card in chrome://extensions, or sign in from the recorder’s own window.');
    let started;
    try { started = await startExtensionConnect(); }
    catch (e: any) { return fail('failed', e.message || 'The recorder could not start signing in.'); }
    if ('already' in started) { setPhase('already'); onConnected?.(); return; }
    setPhase('approving');
    try { await apiFetch(`/auth/handoff/${encodeURIComponent(started.code)}/approve`, { method: 'POST', body: JSON.stringify({ orgId: orgId || undefined }) }); }
    catch (e: any) { return fail('failed', e.message || 'Could not approve the sign-in.'); }
    setPhase('waiting');
    const until = Date.now() + SIGN_IN_WAIT_MS;
    while (Date.now() < until) {
      await new Promise(r => setTimeout(r, 1000));
      const now = await detectExtension(true).catch(() => null);
      if (now?.signedIn === true) { setPhase('done'); onConnected?.(); window.dispatchEvent(new Event(CONNECTED_EVENT)); return; }
    }
    fail('timeout', 'The sign-in was approved, but the recorder has not picked it up yet. Open the recorder from the toolbar: it finishes signing in by itself. If it still asks you to sign in, try again.');
  }, [orgId, isUser, onConnected]);

  return { phase, error, busy, connect, reset: () => { setPhase('idle'); setError(null); } };
}

export { siteUrl } from './siteAddress';

const SITE_KEY = 'qa_first_site';
export function rememberedSite(): string { try { return localStorage.getItem(SITE_KEY) || ''; } catch { return ''; } }
export function rememberSite(v: string) { try { localStorage.setItem(SITE_KEY, v); } catch { /* private window */ } }
