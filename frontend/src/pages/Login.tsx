import { BrandMark, BRAND_NAME } from '../ui/Brand';
import { useEffect, useState } from 'react';
import { fetchAuthConfig, login, register, storeSession } from '../lib/auth';
import { setAuthToken, apiFetch, SESSION_ENDED_KEY } from '../lib/api';
import { desktop, useDesktopStatus } from '../lib/desktop';
import { startSso } from '../lib/sso';
import { Chrome, ExternalLink } from 'lucide-react';
import { EXTENSION_INSTALL_URL } from '../lib/links';
import { recorderBrowserSupported } from '../lib/useRecorderStatus';
import { usePublicPageHead } from '../ui';

type Mode = 'signin' | 'signup' | 'apikey' | 'sso';
const KEY_REFUSED = 'That key does not work. Check that you copied all of it, or that it was not revoked.';

// Help that works signed out (the Support page itself needs a sign-in).

/** The mode a page opens the sign-in in: /signup and ?mode=signup open "Create account". */
export function requestedAuthMode(): 'signin' | 'signup' {
  return window.location.pathname === '/signup' || new URLSearchParams(window.location.search).get('mode') === 'signup' ? 'signup' : 'signin';
}

// `note` replaces the subtitle (the invitation page says which address was invited).
// `embedded`: only the form, for a page that has its own heading and card (/welcome).
export function Login({ onAuthed, note, initialMode, embedded = false }: { onAuthed: () => void; note?: string; initialMode?: 'signin' | 'signup'; embedded?: boolean }) {
  const [mode, setMode] = useState<Mode>(() => initialMode || requestedAuthMode());
  const [email, setEmail] = useState(() => (/^[^\s@]+@[^\s@]+$/.test(new URLSearchParams(window.location.search).get('email') || '') ? new URLSearchParams(window.location.search).get('email')!.slice(0, 254) : ''));
  // Invite only: a new account waits for approval. An invited address (the link of our email) does not.
  const [inviteOnly, setInviteOnly] = useState(false);
  const [invited] = useState(() => new URLSearchParams(window.location.search).has('email'));
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [orgName, setOrgName] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Said once after a session ended by itself (lib/api.ts leaves the note); read here, taken away after.
  const [ended] = useState(() => { try { return sessionStorage.getItem(SESSION_ENDED_KEY) === '1'; } catch { return false; } });
  useEffect(() => { try { sessionStorage.removeItem(SESSION_ENDED_KEY); } catch { /* ignore */ } }, []);
  // Set when a password sign-in was refused because the organization takes single sign-on only.
  const [ssoOrg, setSsoOrg] = useState<string | null>(null);
  // Inside the desktop app single sign-on hands off to the system browser (the /connect
  // page); the app signs itself in when that completes.
  const inDesktop = !!desktop();
  const desktopStatus = useDesktopStatus();
  const handoff = desktopStatus?.handoff || null;
  usePublicPageHead(
    mode === 'signup' ? 'Create a free account' : 'Sign in',
    mode === 'signup'
      ? 'Create a free Replayable account: record end-to-end tests of your web app in Chrome, without code, and run them again whenever you like.'
      : 'Sign in to Replayable to see your recorded end-to-end tests, their runs and results.',
    !embedded,
  );

  useEffect(() => {
    fetchAuthConfig().then(c => setInviteOnly(c.access === 'invite')).catch(() => {});
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      if (mode === 'sso') {
        // Leaves this page for the organization's identity provider and comes back on
        // /sso/complete, then on the page the person was on (also /connect and /oauth/authorize).
        if (!email.trim() && !ssoOrg) throw new Error('Enter your work email');
        await startSso({ email, org: ssoOrg || undefined });
        return;
      } else if (mode === 'apikey') {
        if (!apiKey.trim()) throw new Error('Paste an API key');
        // Asked before it is kept: a refused key must say so here, not reload into an empty form.
        const key = apiKey.trim();
        if (!/^[\x21-\x7e]+$/.test(key)) throw new Error(KEY_REFUSED);
        await apiFetch('/auth/me', { auth: false, headers: { Authorization: `Bearer ${key}` } })
          .catch((e: any) => { throw e.status === 401 || e.status === 403 ? new Error(KEY_REFUSED) : e; });
        setAuthToken(key);
      } else if (mode === 'signin') {
        storeSession(await login({ email, password }));
      } else {
        storeSession(await register({ email, password, name: name || undefined, orgName: orgName || undefined }));
      }
      onAuthed();
    } catch (err: any) {
      setError(err.message || 'Something went wrong');
      if (err.code === 'SSO_REQUIRED') { setSsoOrg(err.ssoOrg || null); setMode('sso'); }
    } finally {
      setBusy(false);
    }
  }

  const input = 'w-full h-10 bg-card text-ink border border-line-strong rounded-md px-3 text-sm shadow-sm placeholder:text-subtle transition-[border-color,box-shadow] focus:outline-none focus:border-brand-500 focus:ring-[3px] focus:ring-brand-glow';

  const body = (
      <>
        {!embedded && <div>
          <BrandMark size={36} className="mb-4" />
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{mode === 'signup' ? (inviteOnly && !invited ? 'Ask for access' : 'Create your account') : `Welcome to ${BRAND_NAME}`}</h1>
          <p className="text-sm text-muted mt-1">
            {mode !== 'apikey' && mode !== 'sso' && note}
            {mode === 'sso' && 'Sign in with your company\'s single sign-on'}
            {!note && mode === 'signin' && 'Sign in to your workspace'}
            {!note && mode === 'signup' && (inviteOnly && !invited ? `${BRAND_NAME} is invite only for now. Create your account, and we email you when it is approved.` : 'Create your account and workspace')}
            {mode === 'apikey' && 'Use an API key of your workspace'}
          </p>
        </div>}

        {ended && !error && <div role="status" data-testid="session-ended" className="text-sm text-ink bg-warning-bg border border-warning-border rounded px-3 py-2">You were signed out because your session ended. Sign in again.</div>}

        {mode !== 'sso' && <div className="grid grid-cols-2 p-0.5 bg-raised border border-line rounded-lg text-xs" role="tablist">
          {(['signin', 'signup'] as Mode[]).map(m => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setError(''); }}
              className={`h-8 rounded-md font-medium transition-colors ${mode === m ? 'bg-card text-ink shadow-sm ring-1 ring-line' : 'text-muted hover:text-ink'}`}>
              {m === 'signin' ? 'Sign in' : inviteOnly && !invited ? 'Ask for access' : 'Create account'}
            </button>
          ))}
        </div>}

        <form onSubmit={submit} className="space-y-3">
          {mode === 'sso' ? (
            <input type="email" placeholder="Work email" aria-label="Work email" value={email} onChange={e => setEmail(e.target.value)} className={input} required={!ssoOrg} autoFocus />
          ) : mode === 'apikey' ? (
            <input type="password" placeholder="qa_org_…" value={apiKey} onChange={e => setApiKey(e.target.value)} className={input} autoFocus />
          ) : (
            <>
              {mode === 'signup' && (
                <input placeholder="Your name" maxLength={120} value={name} onChange={e => setName(e.target.value)} className={input} />
              )}
              <input type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} className={input} required autoFocus />
              <input type="password" placeholder={mode === 'signup' ? 'Password (8+ characters)' : 'Password'} value={password}
                onChange={e => setPassword(e.target.value)} className={input} required minLength={mode === 'signup' ? 8 : undefined} />
              {mode === 'signup' && (
                <input placeholder="Company or team (optional)" title="It becomes the name of your workspace. A workspace holds your projects, your tests and the people you invite." maxLength={120} value={orgName} onChange={e => setOrgName(e.target.value)} className={input} />
              )}
              {mode === 'signin' && (
                <div className="text-right -mt-1"><a href="/forgot-password" className="text-xs text-muted hover:text-ink">Forgot your password?</a></div>
              )}
            </>
          )}
          {error && <div className="text-sm text-danger-fg bg-danger-bg border border-danger-border rounded px-3 py-2">{error}</div>}
          <button type="submit" disabled={busy}
            className="w-full h-10 bg-brand-600 text-white rounded-md text-sm font-medium hover:bg-brand-hover disabled:opacity-50 shadow-sm transition-colors">
            {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : mode === 'signup' ? (inviteOnly && !invited ? 'Ask for access' : 'Create account') : mode === 'sso' ? 'Continue with SSO' : 'Continue'}
          </button>
        </form>

        {/* Inside the desktop app a sign-in cannot leave for the identity provider and come
            back to the same window, so it goes through the browser. */}
        {(mode === 'signin' || mode === 'signup') && (
          <button type="button" disabled={busy} className="w-full h-10 bg-card border border-line-strong rounded-md text-sm font-medium text-ink hover:bg-raised disabled:opacity-50 shadow-sm transition-colors"
            onClick={async () => {
              setError('');
              if (!inDesktop) { setMode('sso'); return; }
              const r = await desktop()!.signInWithBrowser(); if (!r.ok) setError(r.error || 'Could not start sign-in');
            }}>
            {inDesktop ? 'Sign in with SSO (opens your browser)' : 'Sign in with SSO'}
          </button>
        )}
        {inDesktop && handoff?.state === 'waiting' && (
          <div className="rounded border border-line bg-raised px-3 py-3 text-center space-y-2">
            <div className="text-xs text-muted">Finish signing in in your browser, then confirm this code there:</div>
            <div className="text-2xl font-mono font-semibold tracking-widest text-ink">{handoff.code}</div>
          </div>
        )}

        {/* An API key cannot connect the recorder, so the embedded form (/welcome) offers only the way back. */}
        {(!embedded || mode === 'apikey' || mode === 'sso') && <button type="button" onClick={() => { setMode(mode === 'apikey' || mode === 'sso' ? 'signin' : 'apikey'); setSsoOrg(null); setError(''); }}
          className="w-full text-xs text-muted hover:text-ink">
          {mode === 'apikey' || mode === 'sso' ? 'Back to sign in' : 'Use an API key instead'}
        </button>}
      </>
  );
  if (embedded) return <div className="space-y-4">{body}</div>;
  return (
    <div className="min-h-screen grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] bg-surface">
      <LoginShowcase />
      <div className="flex items-center justify-center qa-auth-bg px-4 py-10">
      <div className="w-full max-w-sm space-y-4">
      <div className="bg-card border border-line rounded-xl shadow-lg p-7 w-full space-y-5 qa-fade-up">
        {body}
      </div>
      {!inDesktop && recorderBrowserSupported() && (
        <a href={EXTENSION_INSTALL_URL} target="_blank" rel="noopener noreferrer"
          className="flex items-center gap-3 rounded-xl border border-line bg-card/80 px-4 py-3 text-left shadow-sm hover:border-brand-300 transition-colors">
          <span className="grid place-items-center w-8 h-8 shrink-0 rounded-lg bg-brand-50 text-brand-600 ring-1 ring-brand-200"><Chrome className="w-4 h-4" aria-hidden /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-medium text-ink">Tests are recorded with the Chrome recorder</span>
            <span className="block text-xs text-muted">Load it into Chrome, then sign in from its icon.</span>
          </span>
          <ExternalLink className="w-3.5 h-3.5 text-subtle shrink-0" aria-hidden />
        </a>
      )}
      </div>
      </div>
    </div>
  );
}

// The left half of the sign-in page on wide screens: what the product does, in four lines
// that match what it really does (recorder, checks, where runs happen, the AI agent).
function LoginShowcase() {
  const points = [
    { title: 'Record a flow once', text: 'Click through your app with the Chrome recorder; every step becomes a replayable test.' },
    { title: 'Check what matters', text: 'Check that the right text, prices and pages show, and that the page matches your design.' },
    { title: 'Run it anywhere', text: 'In your browser, on your own computer with the desktop app, on the server\'s runners or from your build system (CI).' },
    { title: 'Know why it failed', text: 'Every failed run points at the step, shows the page and says what went wrong in plain words.' },
  ];
  return (
    <aside className="hidden lg:flex relative overflow-hidden flex-col justify-between p-12 bg-brand-950 text-white">
      <div aria-hidden className="absolute inset-0 opacity-90 [background:radial-gradient(700px_420px_at_10%_0%,var(--qa-brand-600),transparent_65%),radial-gradient(520px_380px_at_100%_100%,var(--qa-brand-800),transparent_70%)]" />
      <div aria-hidden className="absolute inset-0 opacity-[0.07] [background-image:linear-gradient(var(--qa-neutral-0)_1px,transparent_1px),linear-gradient(90deg,var(--qa-neutral-0)_1px,transparent_1px)] [background-size:40px_40px]" />
      <div className="relative flex items-center gap-2.5 font-semibold text-lg"><BrandMark size={30} /> {BRAND_NAME}</div>
      <div className="relative max-w-md">
        <h2 className="text-4xl font-semibold tracking-tight leading-[1.1]">Record a test once.<br />Trust every run after it.</h2>
        <ul className="mt-10 space-y-5">
          {points.map(p => (
            <li key={p.title} className="flex gap-3">
              <span className="mt-1 grid place-items-center w-5 h-5 shrink-0 rounded-full bg-white/15 ring-1 ring-white/25"><svg viewBox="0 0 16 16" className="w-3 h-3" aria-hidden><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
              <span><span className="block font-medium">{p.title}</span><span className="block text-sm text-white/70 mt-0.5">{p.text}</span></span>
            </li>
          ))}
        </ul>
      </div>
      <a href={EXTENSION_INSTALL_URL} target="_blank" rel="noopener noreferrer" className="relative inline-flex w-fit items-center gap-2 rounded-lg bg-white/10 ring-1 ring-white/20 px-3.5 py-2 text-sm font-medium hover:bg-white/15 transition-colors">
        <Chrome className="w-4 h-4" aria-hidden /> Get the recorder for Chrome <ExternalLink className="w-3.5 h-3.5 opacity-70" aria-hidden />
      </a>
    </aside>
  );
}
