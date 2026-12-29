import { useEffect, useRef, useState } from 'react';
import { BrandMark, BRAND_NAME } from '../ui/Brand';
import { fetchMe, requestPasswordReset, resetPassword, verifyEmail, resendVerification, signOut } from '../lib/auth';

// Password reset and email confirmation: the pages the links in our messages open, and the
// screen an account sees until its address is confirmed.
const input = 'w-full border border-line-strong rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-300';
const primary = 'w-full bg-brand-600 text-white rounded py-2 text-sm font-medium hover:bg-brand-hover disabled:opacity-50';
const errorBox = 'text-sm text-danger-fg bg-danger-bg border border-danger-border rounded px-3 py-2';
const okBox = 'text-sm text-success-fg bg-success-bg border border-success-border rounded px-3 py-2';

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center qa-auth-bg px-4 py-10">
      <div className="bg-card border border-line rounded-xl shadow-lg p-7 w-full max-w-sm space-y-4">
        <div>
          <BrandMark size={36} className="mb-3" />
          <h1 className="text-xl font-semibold text-ink">{title}</h1>
        </div>
        {children}
      </div>
    </div>
  );
}
const tokenFromUrl = () => new URLSearchParams(window.location.search).get('token') || '';

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try { const r = await requestPasswordReset(email); setDone(r.message); }
    catch (err: any) { setError(err.message || 'Something went wrong'); }
    finally { setBusy(false); }
  }
  return (
    <Card title="Reset your password">
      {done ? (
        <>
          <div className={okBox}>{done}</div>
          <p className="text-xs text-muted">The link works for 1 hour. Check your spam folder if it does not arrive.</p>
        </>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <p className="text-sm text-muted">Enter the email address of your {BRAND_NAME} account and we will send you a link to choose a new password.</p>
          <input type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} className={input} required autoFocus />
          {error && <div className={errorBox}>{error}</div>}
          <button type="submit" disabled={busy} className={primary}>{busy ? 'Sending…' : 'Send reset link'}</button>
        </form>
      )}
      <a href="/" className="block text-center text-xs text-muted hover:text-ink">Back to sign in</a>
    </Card>
  );
}

export function ResetPassword() {
  const token = tokenFromUrl();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState(token ? '' : 'This link is missing its code. Open the link from the message again.');
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError('');
    if (password !== again) { setError('The two passwords are not the same.'); return; }
    setBusy(true);
    try { await resetPassword(token, password); setDone(true); }
    catch (err: any) { setError(err.message || 'Something went wrong'); }
    finally { setBusy(false); }
  }
  return (
    <Card title="Choose a new password">
      {done ? (
        <>
          <div className={okBox}>Your password is changed. You were signed out everywhere else.</div>
          <a href="/" className={`${primary} block text-center`}>Sign in</a>
        </>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <input type="password" placeholder="New password (8+ characters)" value={password} onChange={e => setPassword(e.target.value)} className={input} minLength={8} required autoFocus autoComplete="new-password" />
          <input type="password" placeholder="Repeat the new password" value={again} onChange={e => setAgain(e.target.value)} className={input} minLength={8} required autoComplete="new-password" />
          {error && <div className={errorBox}>{error} {/no longer valid/.test(error) && <a href="/forgot-password" className="underline">Send a new link</a>}</div>}
          <button type="submit" disabled={busy || !token} className={primary}>{busy ? 'Saving…' : 'Set new password'}</button>
        </form>
      )}
    </Card>
  );
}

export function VerifyEmail() {
  const [state, setState] = useState<'working' | 'done' | 'failed'>('working');
  const [message, setMessage] = useState('');
  const [already, setAlready] = useState(false);
  const sent = useRef(false); // the link works once: never post it twice (React runs effects twice in development)
  useEffect(() => {
    if (sent.current) return; sent.current = true;
    const token = tokenFromUrl();
    if (!token) { setState('failed'); setMessage('This link is missing its code. Open the link from the message again.'); return; }
    verifyEmail(token).then(r => { setState('done'); setAlready(!!r.already); setMessage(r.email); }).catch((err: any) => { setState('failed'); setMessage(err.message || 'Something went wrong'); });
  }, []);
  return (
    <Card title="Confirm your email">
      {state === 'working' && <p className="text-sm text-muted">Confirming…</p>}
      {state === 'done' && (<><div className={okBox}>{message} is {already ? 'already ' : ''}confirmed.</div><a href="/" className={`${primary} block text-center`}>Continue to {BRAND_NAME}</a></>)}
      {state === 'failed' && (<><div className={errorBox}>{message}</div><a href="/" className="block text-center text-sm text-brand-700 hover:underline">Sign in to send a new link</a></>)}
    </Card>
  );
}

// Signed in, address not confirmed, confirmation required: nothing else is available yet.
/** Waiting for the link in the message to be opened, often in another tab or on a phone: asks by itself
 *  every few seconds while this page is in view, and answers the button when it is pressed too early. */
export function useWaitForConfirm(onVerified: () => void | Promise<void>) {
  const [early, setEarly] = useState(false);
  const [asking, setAsking] = useState(false);
  const go = useRef(onVerified); go.current = onVerified;
  const confirmed = async () => { const me = await fetchMe(); if (me.user?.email_verified === false) return false; await go.current(); return true; };
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') confirmed().catch(() => {}); };
    const t = setInterval(look, 5000);
    window.addEventListener('focus', look);
    return () => { clearInterval(t); window.removeEventListener('focus', look); };
  }, []);
  async function pressed() {
    setAsking(true); setEarly(false);
    try { if (!(await confirmed())) setEarly(true); } catch { await go.current(); }
    finally { setAsking(false); }
  }
  return { early, asking, pressed };
}
export const NOT_CONFIRMED_YET = 'Not confirmed yet. Open the message we sent and press the link in it. No message? Look in the spam folder, or send the link again.';

export function VerifyGate({ email, onVerified }: { email: string; onVerified: () => void | Promise<void> }) {
  const { early, asking, pressed } = useWaitForConfirm(onVerified);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  async function resend() {
    setBusy(true); setNote('');
    try {
      const r = await resendVerification();
      if (r.alreadyVerified) { onVerified(); return; }
      setNote(r.throttled ? 'We sent a link a moment ago. Give it a minute before asking again.' : r.sent ? 'A new link is on its way.' : 'We could not send the message. Try again shortly.');
    } catch (err: any) { setNote(err.message || 'Something went wrong'); }
    finally { setBusy(false); }
  }
  return (
    <Card title="Check your inbox">
      <p className="text-sm text-muted">We sent a confirmation link to <strong className="text-ink">{email}</strong>. Open it to start using {BRAND_NAME}; this page then goes on by itself. Nothing there? Look in the spam folder. The link works for 24 hours.</p>
      {(early || note) && <div role="status" className="text-sm text-ink bg-raised border border-line rounded px-3 py-2">{early ? NOT_CONFIRMED_YET : note}</div>}
      <button onClick={() => { setNote(''); pressed(); }} disabled={asking} className={primary}>{asking ? 'Checking…' : 'I have confirmed it'}</button>
      <div className="flex items-center justify-between text-xs">
        <button onClick={resend} disabled={busy} className="text-brand-700 hover:underline disabled:opacity-50">{busy ? 'Sending…' : 'Send the link again'}</button>
        <button onClick={() => signOut()} className="text-muted hover:text-ink">Use a different account</button>
      </div>
    </Card>
  );
}

// Confirmation is optional here (no mail provider): a reminder, not a wall.
// It says what not confirming costs (each is a rule of the server): our messages go to this
// address (accountEmailService).
export function VerifyReminder({ email }: { email?: string }) {
  const [note, setNote] = useState('');
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <div className="bg-warning-bg border-b border-warning-border text-warning-fg text-xs px-4 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="verify-reminder">
      <span>Your email address{email ? <> (<b>{email}</b>)</> : null} is not confirmed yet. If it is wrong, a password reset link will never reach you.</span>
      <button className="underline" onClick={async () => { try { const r = await resendVerification(); setNote(r.sent ? 'Link sent. Open it in your inbox.' : r.throttled ? 'Sent a moment ago.' : 'Could not send.'); } catch (e: any) { setNote(e.message); } }}>Send confirmation link</button>
      {note && <span>{note}</span>}
      <button className="ml-auto" aria-label="Hide" onClick={() => setHidden(true)}>×</button>
    </div>
  );
}
