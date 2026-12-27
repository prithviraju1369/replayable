import { useEffect, useState } from 'react';
import { previewInvitation, acceptInvitation, joinInvitation, storeSession, hasToken, fetchMe, ROLE_MAY } from '../lib/auth';
import { clearAuthToken } from '../lib/api';
import { desktop } from '../lib/desktop';
import { Login } from './Login';

// Public route /invite/:token — rendered outside the auth gate.
export function Invite({ token }: { token: string }) {
  const [info, setInfo] = useState<{ email: string; role: string; orgName: string; hasAccount?: boolean } | null>(null);
  const [error, setError] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const signedIn = hasToken();
  // The link does not work (bad, used or expired): nothing to join, only a way on.
  const [dead, setDead] = useState(false);
  // Who is signed in here: their address, '' for a key or an unknown one, null while asking.
  const [me, setMe] = useState<string | null>(null);
  useEffect(() => { if (signedIn) fetchMe().then(r => setMe(r.type === 'user' ? r.user?.email || '' : '')).catch(() => setMe('')); }, [signedIn]);
  const otherAccount = !!info && signedIn && me !== null && me.toLowerCase() !== info.email.toLowerCase();

  async function signOutForInvite() {
    clearAuthToken();
    try { await desktop()?.signOut(); } catch { /* as lib/auth signOut */ }
    window.location.reload();   // stays on the invitation's address
  }

  useEffect(() => {
    previewInvitation(token).then(r => setInfo(r.invitation)).catch(e => { setError(e.message); setDead(e.status === 410 || e.status === 404); });
  }, [token]);

  async function accept(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const session = signedIn ? await joinInvitation(token) : await acceptInvitation(token, { password, name: name || undefined });
      storeSession(session);
      window.location.href = '/';
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const input = 'w-full border border-line-strong rounded px-3 py-2 text-sm';
  // "as a member" / "as an admin", and what that role may do.
  const asRole = info ? `as ${/^[aeiou]/.test(info.role) ? 'an' : 'a'} ${info.role}` : '';
  const may = info ? ROLE_MAY[info.role] || '' : '';

  // An address with an account: its owner signs in right here, and the page goes on to Join.
  if (info && !signedIn && info.hasAccount) {
    return <Login initialMode="signin" onAuthed={() => window.location.reload()} note={`You were invited to ${info.orgName} ${asRole}. ${may} You already have an account for ${info.email}: sign in to join.`} />;
  }

  return (
    <div className="min-h-screen flex items-center justify-center qa-auth-bg px-4 py-10">
      <div className="bg-card border border-line rounded-xl shadow-lg p-7 w-full max-w-sm space-y-4">
        <h1 className="text-xl font-semibold text-ink">Join a workspace</h1>
        {error && <div className="text-sm text-danger-fg bg-danger-bg border border-danger-border rounded px-3 py-2">{error}</div>}
        {!info && error && (
          <div className="space-y-3">
            {dead && <p className="text-sm text-muted">Ask the person who invited you for a new invitation.</p>}
            <a href="/" className="block text-center text-sm font-medium text-brand-700 hover:underline">Go to the sign-in page</a>
          </div>
        )}
        {info && (
          <>
            <p className="text-sm text-muted [overflow-wrap:anywhere]">
              You were invited to the workspace <strong>{info.orgName}</strong> {asRole.replace(info.role, '')}<strong>{info.role}</strong> ({info.email}).
            </p>
            {may && <p className="text-sm text-ink" data-testid="invite-role-may">{may}</p>}
            {signedIn && me === null ? <p className="text-sm text-muted">Checking who is signed in…</p> : otherAccount ? (
              <div className="space-y-3" data-testid="invite-other-account">
                <p className="text-sm text-ink [overflow-wrap:anywhere]">{me ? <>You are signed in as <strong>{me}</strong>.</> : 'This browser is signed in with an API key.'} This invitation is for <strong>{info.email}</strong>.</p>
                <button type="button" onClick={signOutForInvite} className="w-full bg-brand-600 text-white rounded py-2 px-3 text-sm font-medium hover:bg-brand-hover [overflow-wrap:anywhere]">Sign out and use {info.email}</button>
              </div>
            ) : !signedIn && info.hasAccount ? (
              // An existing account is never signed in from a link: its owner signs in first.
              <div className="space-y-3">
                <p className="text-sm text-ink">You already have an account for {info.email}. Sign in, then open this invitation link again to join.</p>
                <a href="/" className="block w-full text-center bg-brand-600 text-white rounded py-2 text-sm font-medium hover:bg-brand-hover">Sign in</a>
              </div>
            ) : (
              <form onSubmit={accept} className="space-y-3">
                {!signedIn && (
                  <>
                    <input placeholder="Your name" aria-label="Your name" maxLength={120} value={name} onChange={e => setName(e.target.value)} className={input} />
                    <input type="password" placeholder="Choose a password (8 characters or more)" aria-label="Choose a password" value={password} onChange={e => setPassword(e.target.value)} className={input} minLength={8} required />
                  </>
                )}
                <button type="submit" disabled={busy} className="w-full bg-brand-600 text-white rounded py-2 text-sm font-medium hover:bg-brand-hover disabled:opacity-50">
                  {busy ? 'Joining…' : signedIn ? 'Join workspace' : 'Create account and join'}
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
