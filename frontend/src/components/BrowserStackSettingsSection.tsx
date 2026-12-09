import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { Callout } from '../ui';
import { DateTime } from '../ui/format';
import { fetchBrowserStackSettings, saveBrowserStackSettings, removeBrowserStackSettings, type BrowserStackSettings } from '../lib/api';

const input = 'border border-line-strong rounded px-3 py-1.5 text-sm';
const btn = 'px-3 py-1.5 rounded text-sm font-medium';

// Bring your own BrowserStack: the organization's username and access key. Runs then open
// sessions on the customer's account; we never bill for them.
export function BrowserStackSettingsSection() {
  const { canManage, org } = useAuth();
  const [s, setS] = useState<BrowserStackSettings | null>(null);
  const [username, setUsername] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    try { setS(await fetchBrowserStackSettings()); } catch (e: any) { toast.error(e.message); }
  }
  useEffect(() => { load(); }, [org?.id]);

  async function save() {
    setBusy(true);
    try { setS(await saveBrowserStackSettings(username.trim(), key.trim())); setKey(''); setUsername(''); toast.success('BrowserStack account connected'); }
    catch (e: any) { toast.error(e.message || 'Could not verify the BrowserStack credentials', { duration: 8000 }); }
    finally { setBusy(false); }
  }
  async function remove() {
    try { setS(await removeBrowserStackSettings()); toast.success('BrowserStack account removed'); }
    catch (e: any) { toast.error(e.message); }
  }

  if (!canManage) return null;
  // Why the button is grey, in sight (every other grey button of Settings says it; the second review of 2026-12-06, N7).
  const why = busy ? null
    : !username.trim() && !key.trim() ? 'Type the username and the access key first.'
    : !username.trim() ? 'Type the username too.'
    : !key.trim() ? 'Type the access key too.' : null;
  return (
    <section className="space-y-2" id="browserstack">
      <h2 className="font-medium text-ink">BrowserStack</h2>
      <p className="text-sm text-muted">Run your tests on more browsers, such as Edge on Windows, with your own BrowserStack account.</p>
      <p className="text-xs text-muted">
        You do not need it for Firefox and WebKit (Safari's engine): both are built in when you start a run. Type the username and access key from your BrowserStack account settings (BrowserStack Automate). The runs open on your account and BrowserStack bills you. The key is stored encrypted and never shown again.
      </p>
      {s?.configured && s.refusedAt ? (
        <Callout tone="danger" title="BrowserStack refused this username and key">
          BrowserStack refused this username and key on <DateTime value={s.refusedAt} relative={false} />; enter them again. Runs on BrowserStack fail until then. The access key may have been reset in your BrowserStack account.
        </Callout>
      ) : null}
      {s?.configured ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-ink">Connected as <span className="font-mono">{s.username}</span>{s.keyLast4 ? <span className="text-muted"> · key ending {s.keyLast4}</span> : null}</span>
          {s.plan && <span className="text-xs text-muted">{s.plan.plan ? `${s.plan.plan} plan` : 'Automate'}{s.plan.parallelsMax != null ? ` · ${s.plan.parallelsMax} parallel ${s.plan.parallelsMax === 1 ? 'session' : 'sessions'}` : ''}</span>}
          <button className={`${btn} border border-line-strong text-ink`} onClick={remove}>Remove</button>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2 items-center">
        <input className={`${input} w-48`} placeholder="BrowserStack username" value={username} onChange={e => setUsername(e.target.value)} autoComplete="off" />
        <input className={`${input} flex-1 min-w-[12rem]`} type="password" placeholder={s?.configured ? 'New access key (replaces the stored one)' : 'Access key'} value={key} onChange={e => setKey(e.target.value)} autoComplete="new-password" />
        <button className={`${btn} bg-brand-600 text-white hover:bg-brand-hover disabled:opacity-50`} disabled={busy || !username.trim() || !key.trim()} aria-describedby={why ? 'browserstack-why' : undefined} onClick={save}>{busy ? 'Verifying…' : s?.configured ? 'Replace' : 'Connect'}</button>
      </div>
      {why && <p id="browserstack-why" className="text-xs text-muted" data-testid="browserstack-why">{why}</p>}
      <p className="text-xs text-subtle">The username and key are checked with BrowserStack before they are saved. Checks on what the page sent and received work on Chrome and Edge; on Firefox and WebKit (Safari's engine) they are reported as not checked. A site on your own network (localhost, a private address) cannot be reached from BrowserStack. Only as many tests run at once as your BrowserStack plan allows; the rest wait their turn.</p>
    </section>
  );
}
