import { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Login } from './Login';
import { Select } from '../ui';

// /oauth/authorize?client_id=…&redirect_uri=…&code_challenge=…
// Where an assistant app (Claude, ChatGPT, Cursor …) sends a person to connect it to
// Replayable through the standard sign-in. The person signs in exactly as on the web,
// sees which app is asking, where they will be sent back to and what the app may do, and
// allows or cancels. The app's name is whatever the app called itself, so the address it
// sends the person back to is shown as the thing to check.
interface Seen {
  valid: boolean; error?: string; returnTo?: string;
  client?: { name: string; uri: string | null };
  redirect?: { kind: 'web' | 'device' | 'app'; label: string };
}
const FIELDS = ['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource'];

export function OAuthAuthorize() {
  const request = useMemo(() => {
    const q = new URLSearchParams(window.location.search), out: Record<string, string> = {};
    for (const k of FIELDS) { const v = q.get(k); if (v != null) out[k] = v; }
    return out;
  }, []);
  const { ready, authed, refresh, user, org, orgs, switchOrg, type } = useAuth();
  const [seen, setSeen] = useState<Seen | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'' | 'allow' | 'deny'>('');

  useEffect(() => {
    apiFetch<Seen>(`/oauth/authorize/check?${new URLSearchParams(request)}`, { auth: false })
      .then(setSeen)
      .catch(e => setSeen({ valid: false, error: e.message || 'This connection request could not be read.' }));
  }, [request]);

  async function answer(decision: 'allow' | 'deny') {
    setBusy(decision); setError('');
    try {
      const r = await apiFetch<{ redirect: string }>('/oauth/authorize', { method: 'POST', body: JSON.stringify({ request, decision }) });
      window.location.assign(r.redirect);
    } catch (e: any) { setError(e.message || 'Could not finish. Try again.'); setBusy(''); }
  }

  const card = 'bg-card border border-line rounded-xl shadow-lg p-7 w-full max-w-md min-w-0 space-y-4 [overflow-wrap:anywhere]';
  const shell = (body: React.ReactNode) => <div className="min-h-screen flex items-center justify-center qa-auth-bg px-4 py-10 py-8"><div className={card}>{body}</div></div>;

  if (!ready || !seen) return <div className="h-screen flex items-center justify-center text-sm text-subtle">Loading…</div>;

  if (!seen.valid) {
    return shell(<>
      <h1 className="text-xl font-semibold text-ink">This app could not be connected</h1>
      <p className="text-sm text-danger-fg bg-danger-bg border border-danger-border rounded px-3 py-2">{seen.error}</p>
      {seen.returnTo
        ? <a href={seen.returnTo} className="block text-center text-sm font-medium text-brand-700 hover:underline">Go back to {seen.client?.name || 'the app'}</a>
        : <p className="text-xs text-muted">Close this tab and start again from the app.</p>}
    </>);
  }

  const app = seen.client?.name || 'An app';
  if (!authed) {
    return (
      <div>
        <div className="bg-brand-50 border-b border-brand-200 text-sm text-brand-800 text-center px-4 py-2">
          Sign in to connect <strong>{app}</strong> to Replayable
        </div>
        <Login onAuthed={refresh} />
      </div>
    );
  }

  if (type !== 'user') {
    return shell(<>
      <h1 className="text-xl font-semibold text-ink">Sign in with your own account</h1>
      <p className="text-sm text-muted">This browser is signed in with an API key. Connecting an app needs a person: sign out in the dashboard, sign in with your account, then start again from the app.</p>
      <a href="/" className="block text-center text-xs text-muted hover:text-ink">Go to the dashboard</a>
    </>);
  }

  return shell(<>
    <div>
      <h1 className="text-xl font-semibold text-ink">Connect {app} to Replayable?</h1>
      <p className="text-sm text-muted mt-1">Signed in as <strong>{user?.email}</strong>.</p>
    </div>

    <div className="rounded border border-line bg-raised px-3 py-3 text-sm space-y-1">
      <div className="text-xs uppercase text-subtle">After you allow, you are sent back to</div>
      <div className="font-medium text-ink break-all">{seen.redirect?.label}</div>
      {seen.client?.uri && <div className="text-xs text-muted break-all">The app says its site is {seen.client.uri}</div>}
    </div>
    <p className="text-xs text-warning-fg bg-warning-bg border border-warning-border rounded px-2 py-1.5">
      Any app can call itself "{app}". Allow only if you started this yourself, just now, in that app, and the address above is where you expect to return.
    </p>

    <div className="text-sm">
      <div className="text-ink font-medium">It will be able to</div>
      <ul className="mt-1 space-y-0.5 text-muted list-disc pl-5">
        <li>See your projects, tests, runs and results</li>
        <li>Start runs and batches of your tests</li>
      </ul>
      <div className="text-ink font-medium mt-3">It will not be able to</div>
      <ul className="mt-1 space-y-0.5 text-muted list-disc pl-5">
        <li>Change or delete tests, projects or settings</li>
        <li>See or invite people or see keys</li>
      </ul>
    </div>

    {orgs.length > 1 ? (
      <label className="block text-sm">
        <span className="text-muted">Workspace</span>
        <Select value={org?.id || ''} onChange={e => switchOrg(e.target.value)} className="mt-1 w-full">
          {orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
        </Select>
      </label>
    ) : <p className="text-sm text-muted">Workspace: <strong>{org?.name}</strong></p>}

    {error && <div className="text-sm text-danger-fg bg-danger-bg border border-danger-border rounded px-3 py-2">{error}</div>}
    <div className="flex gap-2">
      <button onClick={() => answer('deny')} disabled={!!busy} className="flex-1 border border-line-strong text-ink rounded py-2 text-sm font-medium hover:bg-raised disabled:opacity-50">
        {busy === 'deny' ? 'Cancelling…' : 'Cancel'}
      </button>
      <button onClick={() => answer('allow')} disabled={!!busy} className="flex-1 bg-brand-600 text-white rounded py-2 text-sm font-medium hover:bg-brand-hover disabled:opacity-50">
        {busy === 'allow' ? 'Connecting…' : 'Allow'}
      </button>
    </div>
    <p className="text-xs text-subtle">You can remove a connected app at any time under Settings, Connected apps.</p>
  </>);
}
