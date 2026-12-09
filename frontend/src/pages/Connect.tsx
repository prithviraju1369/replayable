import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Login } from './Login';
import { Select } from '../ui';

// /connect?code=K7PQ-3M2X&client=desktop|extension
// The one sign-in surface for native clients: the desktop app and the Chrome extension open
// this page in the browser; the user signs in here exactly as on the web (password or
// single sign-on), confirms the code the client is showing, and the client claims the session.
// Every sentence names the client that is really connecting (`client` in the address,
// then the hand-off's own record of it), never a generic "the app".
interface Handoff { code: string; client: 'desktop' | 'extension' | string; label: string | null; status: 'pending' | 'approved' | 'claimed' | 'expired'; expiresAt: string }

const CLIENT_NAMES: Record<string, string> = { desktop: 'the desktop app', extension: 'the Replayable Recorder' };
const nameOf = (client: string | null | undefined) => CLIENT_NAMES[client || ''] || 'the app';

export function Connect() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code') || '';
  const clientParam = params.get('client');
  const { ready, authed, refresh, user, org, orgs, switchOrg } = useAuth();
  const [handoff, setHandoff] = useState<Handoff | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!code) { setError(`This link is missing its sign-in code. Start again from ${nameOf(clientParam)}.`); return; }
    apiFetch<{ handoff: Handoff }>(`/auth/handoff/${encodeURIComponent(code)}`, { auth: false })
      .then(r => setHandoff(r.handoff))
      .catch(e => setError(e.message || 'Unknown sign-in code'));
  }, [code, clientParam]);

  async function approve() {
    setBusy(true); setError('');
    try {
      await apiFetch(`/auth/handoff/${encodeURIComponent(code)}/approve`, { method: 'POST', body: JSON.stringify({ orgId: org?.id }) });
      setDone(true);
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }

  const clientName = nameOf(handoff?.client || clientParam);
  const card = 'bg-card border border-line rounded-xl shadow-lg p-7 w-full max-w-sm space-y-4';

  if (!ready) return <div className="h-screen flex items-center justify-center text-sm text-subtle">Loading…</div>;

  if (error && !handoff) {
    return <div className="min-h-screen flex items-center justify-center qa-auth-bg px-4 py-10"><div className={card}><h1 className="text-xl font-semibold text-ink">Connect an app</h1><p className="text-sm text-danger-fg">{error}</p></div></div>;
  }

  if (!authed) {
    // Same component as the web sign-in, with a banner saying why we are here.
    return (
      <div>
        <div className="bg-brand-50 border-b border-brand-200 text-sm text-brand-800 text-center px-4 py-2">
          Sign in to connect {clientName}{handoff ? <> · code <strong className="font-mono">{handoff.code}</strong></> : null}
        </div>
        <Login onAuthed={refresh} />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center qa-auth-bg px-4 py-10">
      <div className={card}>
        <div>
          <h1 className="text-xl font-semibold text-ink">Connect {clientName}</h1>
          <p className="text-sm text-muted mt-1">Signed in as <strong>{user?.email}</strong>.</p>
        </div>

        {handoff && handoff.status !== 'pending' && !done && (
          <p className="text-sm text-danger-fg bg-danger-bg border border-danger-border rounded px-3 py-2">
            {handoff.status === 'expired' ? `This sign-in code has expired. Start again from ${clientName}.` : `This sign-in code was already used. If ${clientName} is not signed in, start again from there.`}
          </p>
        )}

        {done ? (
          (handoff?.client || clientParam) === 'extension' ? (
            <div className="space-y-4">
              <p className="text-sm text-success-fg bg-success-bg border border-success-border rounded px-3 py-2">Connected to <strong>{org?.name || 'your workspace'}</strong>. The recorder signs itself in within a few seconds.</p>
              <div>
                <div className="text-sm font-medium text-ink">Next: record your first test</div>
                <ol className="mt-2 space-y-2 text-[13px] text-ink leading-snug">
                  {[<>The Replayable icon in your toolbar shows a check for a few seconds.</>, <>Open the site you want to test in a new tab.</>, <>Click the Replayable icon and press <strong className="font-medium">Record this site</strong>.</>].map((t, i) => (
                    <li key={i} className="flex gap-2.5"><span className="grid place-items-center w-5 h-5 shrink-0 rounded-full bg-raised ring-1 ring-line text-[10px] font-semibold text-muted">{i + 1}</span><span>{t}</span></li>
                  ))}
                </ol>
              </div>
              <a href="/welcome?step=record" className="flex items-center justify-center h-9 rounded-md bg-brand-600 text-white text-sm font-medium hover:bg-brand-hover qa-btn-primary">Open my site to record</a>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-sm text-success-fg bg-success-bg border border-success-border rounded px-3 py-2">Connected. {clientName.charAt(0).toUpperCase() + clientName.slice(1)} signs in by itself within a few seconds; switch back to it to carry on.</p>
              <p className="text-xs text-subtle">You can close this tab.</p>
            </div>
          )
        ) : handoff?.status === 'pending' ? (
          <>
            <div className="rounded border border-line bg-raised px-3 py-3 text-center">
              <div className="text-xs uppercase text-subtle">Code shown in {clientName}</div>
              <div className="text-2xl font-mono font-semibold tracking-widest text-ink">{handoff.code}</div>
              {handoff.label && <div className="text-xs text-muted mt-1">{handoff.label}</div>}
            </div>
            <p className="text-xs text-muted">Only continue if this code matches the one {clientName} is showing.</p>
            <p className="text-xs text-warning-fg bg-warning-bg border border-warning-border rounded px-2 py-1.5">
              Continue only if you started this sign-in yourself, just now, on this device. If someone sent you this link, close this tab: connecting would give them access to your account.
            </p>
            {orgs.length > 1 && (
              <label className="block text-sm">
                <span className="text-muted">Workspace</span>
                <Select value={org?.id || ''} onChange={e => switchOrg(e.target.value)} className="mt-1 w-full">
                  {orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                </Select>
              </label>
            )}
            {orgs.length <= 1 && <p className="text-sm text-muted">Workspace: <strong>{org?.name}</strong></p>}
            {error && <div className="text-sm text-danger-fg bg-danger-bg border border-danger-border rounded px-3 py-2">{error}</div>}
            <button onClick={approve} disabled={busy} className="w-full bg-brand-600 text-white rounded py-2 text-sm font-medium hover:bg-brand-hover disabled:opacity-50">
              {busy ? 'Connecting…' : `Connect to ${org?.name || 'this workspace'}`}
            </button>
          </>
        ) : null}

        <a href="/" className="block text-center text-xs text-muted hover:text-ink">{done ? 'Go to the dashboard' : 'Go to the dashboard instead'}</a>
      </div>
    </div>
  );
}
