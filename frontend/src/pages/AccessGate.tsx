import { useEffect, useState } from 'react';
import { BrandMark, BRAND_NAME } from '../ui/Brand';
import { apiFetch } from '../lib/api';
import { signOut } from '../lib/auth';
import { Button, Input, Select, Textarea } from '../ui';

// "How did you hear about Replayable?" (owner 2026-12-16); the keys are the server's (backend lib/signupSource.js HEARD).
const HEARD: [string, string, string][] = [
  ['search', 'A search engine', 'Which words did you search for?'],
  ['ai', 'An AI assistant (ChatGPT, Claude, …)', 'Which one?'],
  ['linkedin', 'LinkedIn', ''],
  ['producthunt', 'Product Hunt', ''],
  ['friend', 'A friend or colleague', ''],
  ['community', 'A community or forum', 'Which one?'],
  ['other', 'Somewhere else', 'Where?'],
];

// Invite only: what a person sees, on every page, until an administrator has let them in.
// The server refuses everything else too (backend middleware/access.js). It asks again by
// itself, so the page continues where it was as soon as the account is approved.
export function AccessGate({ email, access, note, heard, onCheck }: { email?: string; access: 'pending' | 'declined'; note: string | null; heard?: { from: string; detail: string | null } | null; onCheck: () => Promise<void> }) {
  const [text, setText] = useState(note || '');
  const [from, setFrom] = useState(heard?.from || '');
  const [detail, setDetail] = useState(heard?.detail || '');
  const ask = HEARD.find(h => h[0] === from)?.[2];
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState('');
  useEffect(() => {
    if (access !== 'pending') return;
    const look = () => { if (document.visibilityState === 'visible') onCheck(); };
    const t = window.setInterval(look, 30_000);
    window.addEventListener('focus', look);
    return () => { window.clearInterval(t); window.removeEventListener('focus', look); };
  }, [access]);

  // Let in: this page is gone by the time the answer is here. Still here: say so.
  async function checkNow() {
    setChecking(true); setChecked('');
    try { await onCheck(); setChecked('Checked just now: still waiting.'); }
    finally { setChecking(false); }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setSaid('');
    try { await apiFetch('/auth/access-note', { method: 'PUT', body: JSON.stringify({ note: text, heardFrom: from || null, heardDetail: ask ? detail : null }) }); setSaid('Sent. Thank you.'); }
    catch (err: any) { setSaid(err.message || 'That did not work. Try again.'); }
    finally { setBusy(false); }
  }
  return (
    <div className="min-h-screen flex items-center justify-center qa-auth-bg px-4 py-10" data-testid="access-gate">
      <div className="bg-card border border-line rounded-xl shadow-lg p-7 w-full max-w-sm space-y-4">
        <div>
          <BrandMark size={36} className="mb-3" />
          <h1 className="text-xl font-semibold text-ink">{access === 'declined' ? 'No access' : 'Waiting for approval'}</h1>
        </div>
        {access === 'declined' ? (
          <p className="text-sm text-muted"><strong className="text-ink break-all">{email}</strong> does not have access to {BRAND_NAME}. If you think that is a mistake, ask the person who runs this installation.</p>
        ) : (
          <>
            <p className="text-sm text-muted">{BRAND_NAME} is invite only for now. We look at each new account and email <strong className="text-ink break-all">{email}</strong> as soon as you can start. You can close this page.</p>
            <form onSubmit={save} className="space-y-2">
              <label className="block text-sm text-ink" htmlFor="access-heard">How did you hear about {BRAND_NAME}? <span className="text-subtle">(optional)</span></label>
              <Select id="access-heard" value={from} onChange={e => setFrom(e.target.value)} data-testid="access-heard">
                <option value="">Choose one</option>
                {HEARD.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </Select>
              {ask && <Input aria-label={ask} placeholder={ask} maxLength={120} value={detail} onChange={e => setDetail(e.target.value)} />}
              <label className="block text-sm text-ink pt-1" htmlFor="access-note">What would you like to test? <span className="text-subtle">(optional)</span></label>
              <Textarea id="access-note" rows={3} maxLength={500} value={text} onChange={e => setText(e.target.value)} placeholder="For example: the sign-up and checkout of our web shop" />
              <div className="flex items-center gap-3">
                <Button type="submit" variant="secondary" size="sm" disabled={busy || (!text.trim() && !from)}>{busy ? 'Sending…' : 'Send'}</Button>
                {said && <span className="text-xs text-muted" role="status">{said}</span>}
              </div>
            </form>
          </>
        )}
        <div className="flex items-center justify-between text-xs pt-1">
          {access === 'pending' && <button type="button" disabled={checking} onClick={checkNow} className="text-brand-700 hover:underline disabled:opacity-60 disabled:no-underline">{checking ? 'Checking…' : 'Check again'}</button>}
          <button type="button" onClick={() => signOut()} className="text-muted hover:text-ink">Use a different account</button>
        </div>
        {access === 'pending' && <p className="text-xs text-muted empty:hidden" role="status">{checked}</p>}
      </div>
    </div>
  );
}
