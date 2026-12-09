import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { Badge, Button, Callout, Field, Input } from '../ui';
import { DateTime } from '../ui/format';
import { BRAND_NAME } from '../ui/Brand';
import { useConfirm } from '../ui/confirm';
import {
  fetchSsoSettings, saveSsoProvider, removeSsoProvider, setSsoRequired, addSsoDomain, checkSsoDomain, removeSsoDomain, startSsoTest, ssoErrorText,
  type SsoSettings, type SsoDomain,
} from '../lib/sso';

// Settings → Single sign-on (owner or admin). Four steps in the
// order they have to happen: the address to give the identity provider, the provider's
// details, proof of the email domain, a test sign-in; then single sign-on can be required.
export function SsoSettingsSection() {
  // Owner only: whoever chooses the identity provider can sign in as anybody it names,
  // the owner included, so the server refuses an admin's change and the section is the owner's.
  const { role, org, type } = useAuth();
  const canManage = role === 'owner';
  const confirm = useConfirm();
  const [s, setS] = useState<SsoSettings | null>(null);
  const [issuer, setIssuer] = useState('');
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');
  const [domain, setDomain] = useState('');
  const [busy, setBusy] = useState('');
  const [checkNote, setCheckNote] = useState<Record<string, string>>({});
  // What the last action said, shown in the section itself (the dashboard mounts no toast
  // container today, so a toast alone would be invisible).
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const say = (ok: boolean, text: string) => { setNote({ ok, text }); (ok ? toast.success : toast.error)(text); };

  const show = (next: SsoSettings) => { setS(next); setIssuer(next.issuer || ''); setClientId(next.clientId || ''); };
  async function load() {
    try { show(await fetchSsoSettings()); } catch { /* not an owner or admin: the section stays hidden */ }
  }
  useEffect(() => { if (canManage && type === 'user') load(); }, [org?.id, canManage, type]);
  // The test runs in another tab: read its result when this one is looked at again.
  useEffect(() => {
    const onFocus = () => { if (canManage && type === 'user') fetchSsoSettings().then(next => setS(next)).catch(() => {}); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [canManage, type]);

  const act = (name: string, fn: () => Promise<SsoSettings | void>, done?: string) => async () => {
    setBusy(name); setNote(null);
    try { const next = await fn(); if (next) show(next); if (done) say(true, done); }
    catch (e: any) { say(false, e.message || 'That did not work'); }
    finally { setBusy(''); }
  };
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => say(true, 'Copied'), () => say(false, 'Could not copy'));

  if (!canManage || type !== 'user' || !s) return null;

  const identityChanged = s.configured && (issuer.trim().replace(/\/+$/, '') !== (s.issuer || '').replace(/\/+$/, '') || clientId.trim() !== s.clientId);
  const canSave = !!issuer.trim() && !!clientId.trim() && (s.configured && !identityChanged ? true : !!secret.trim());

  async function check(d: SsoDomain) {
    setBusy(`check:${d.id}`); setNote(null);
    try {
      const next = await checkSsoDomain(d.id);
      show(next);
      setCheckNote(n => ({ ...n, [d.id]: next.check?.verified ? '' : next.check?.reason || 'The record was not found.' }));
      if (next.check?.verified) say(true, `${d.domain} is verified`);
    } catch (e: any) { say(false, e.message); }
    finally { setBusy(''); }
  }

  async function test() {
    setBusy('test'); setNote(null);
    try { const { url } = await startSsoTest(); window.open(url, '_blank'); }
    catch (e: any) { say(false, e.message); }
    finally { setBusy(''); }
  }

  async function toggleRequire(on: boolean) {
    if (on && !(await confirm({
      title: 'Require single sign-on?',
      message: 'Members and admins will no longer get into this workspace with a password or a Google account, including sessions that are open now. People whose address is not in a verified domain will not be able to sign in at all. Owners can still sign in the usual way, so a broken identity provider can be repaired.',
      confirmLabel: 'Require SSO',
    }))) return;
    await act('require', () => setSsoRequired(on), on ? 'Single sign-on is now required' : 'Single sign-on is no longer required')();
  }

  return (
    <section className="space-y-3" id="sso">
      <h2 className="font-medium text-ink">Single sign-on</h2>
      <p className="text-sm text-muted" data-testid="sso-who">Only if your company signs in through Okta, Entra or Google Workspace. Your IT person fills this in.</p>
      <p className="text-xs text-muted">People then sign in with your company's sign-in instead of a password of their own here.</p>
      <p className="text-xs text-muted">
        Technical name: OpenID Connect (Okta, Microsoft Entra ID, Google Workspace, Auth0, OneLogin and others). SAML is not supported. The first time someone with an address in a verified domain signs in, they join this workspace as a member. The person who looks after your company's sign-in can fill in the four steps below.
      </p>

      {note && <div role="status"><Callout tone={note.ok ? 'success' : 'danger'}>{note.text}</Callout></div>}

      <div className="space-y-5">
        <div className="space-y-1.5">
          <h3 className="text-sm font-medium text-ink">1. Add {BRAND_NAME} to your company's sign-in (identity provider)</h3>
          <p className="text-xs text-muted">Create an OpenID Connect web application there and give it this sign-in redirect address, exactly as written. Scopes: <code className="font-mono">{s.scopes}</code>.</p>
          <div className="flex gap-2 items-center">
            <Input readOnly aria-label="Redirect address" value={s.redirectUrl} className="font-mono text-xs" onFocus={e => e.currentTarget.select()} />
            <Button variant="secondary" onClick={() => copy(s.redirectUrl)}>Copy</Button>
          </div>
        </div>

        <div className="space-y-2">
          <h3 className="text-sm font-medium text-ink">2. The details it gives you</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="Issuer address" hint="For example https://your-company.okta.com. It is checked when you save." className="md:col-span-2">
              <Input value={issuer} onChange={e => setIssuer(e.target.value)} placeholder="https://" autoComplete="off" spellCheck={false} />
            </Field>
            <Field label="Client ID">
              <Input value={clientId} onChange={e => setClientId(e.target.value)} autoComplete="off" spellCheck={false} />
            </Field>
            <Field label="Client secret" hint={s.configured ? `Saved, ending ${s.clientSecretLast4 || '····'}. Stored encrypted and never shown again.` : 'Stored encrypted and never shown again.'}>
              <Input type="password" value={secret} onChange={e => setSecret(e.target.value)} autoComplete="new-password"
                placeholder={s.configured ? (identityChanged ? 'Enter the secret again' : 'Leave empty to keep the saved one') : ''} />
            </Field>
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <Button disabled={!canSave || !!busy}
              onClick={act('save', async () => { const next = await saveSsoProvider({ issuer: issuer.trim(), clientId: clientId.trim(), ...(secret.trim() ? { clientSecret: secret.trim() } : {}) }); setSecret(''); return next; }, 'Identity provider saved')}>
              {busy === 'save' ? 'Checking…' : s.configured ? 'Save changes' : 'Save'}
            </Button>
            {s.configured && (
              <Button variant="ghost" disabled={!!busy} onClick={async () => {
                if (!(await confirm({ title: 'Remove single sign-on?', message: 'Nobody will be able to sign in through your identity provider any more. People who have no password or Google sign-in will need an invitation or a password reset to get back in.', confirmLabel: 'Remove', danger: true }))) return;
                await act('remove', removeSsoProvider, 'Single sign-on removed')();
              }}>Remove</Button>
            )}
            {!canSave && !busy && <span className="text-xs text-subtle">{!issuer.trim() || !clientId.trim() ? 'Fill in the issuer address and the client ID first.' : 'Type the client secret too.'}</span>}
            {identityChanged && <span className="text-xs text-muted">Changing the issuer or the client ID needs the secret again and a new test sign-in.</span>}
          </div>
        </div>

        <div className="space-y-2">
          <h3 className="text-sm font-medium text-ink">3. Email domains</h3>
          <p className="text-xs text-muted">Only addresses in a domain you have proven you run can sign in. Add the TXT record below to the domain's DNS, then press Check. A domain can be verified by one workspace.</p>
          {s.domains.map(d => (
            <div key={d.id} className="border border-line rounded-md p-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-ink">{d.domain}</span>
                <Badge tone={d.verified ? 'success' : 'warning'}>{d.verified ? 'Verified' : 'Not verified'}</Badge>
                {d.lastCheckedAt && !d.verified && <span className="text-xs text-subtle">checked <DateTime value={d.lastCheckedAt} /></span>}
                <span className="flex-1" />
                {!d.verified && <Button size="sm" disabled={!!busy} onClick={() => check(d)}>{busy === `check:${d.id}` ? 'Checking…' : 'Check'}</Button>}
                <Button size="sm" variant="ghost" disabled={!!busy} aria-label={`Remove ${d.domain}`} onClick={async () => {
                  if (!(await confirm({ title: `Remove ${d.domain}?`, message: d.verified ? 'People with an address in this domain will no longer be able to sign in through your identity provider.' : 'The pending verification is discarded.', confirmLabel: 'Remove domain', danger: true }))) return;
                  await act(`rm:${d.id}`, () => removeSsoDomain(d.id), 'Domain removed')();
                }}>Remove</Button>
              </div>
              {!d.verified && (
                <div className="overflow-x-auto">
                  <table className="text-xs w-full">
                    <tbody>
                      <tr><td className="text-muted pr-3 py-0.5 whitespace-nowrap">Type</td><td className="font-mono">{d.recordType}</td><td /></tr>
                      <tr><td className="text-muted pr-3 py-0.5 whitespace-nowrap">Name</td><td className="font-mono break-all">{d.recordName}</td><td className="text-right"><Button size="sm" variant="ghost" onClick={() => copy(d.recordName)}>Copy</Button></td></tr>
                      <tr><td className="text-muted pr-3 py-0.5 whitespace-nowrap">Value</td><td className="font-mono break-all">{d.recordValue}</td><td className="text-right"><Button size="sm" variant="ghost" onClick={() => copy(d.recordValue)}>Copy</Button></td></tr>
                    </tbody>
                  </table>
                </div>
              )}
              {checkNote[d.id] && !d.verified && <p className="text-xs text-warning-fg">{checkNote[d.id]}</p>}
            </div>
          ))}
          <div className="flex gap-2">
            <Input className="flex-1" placeholder="your-company.com" aria-label="Email domain to add" value={domain} onChange={e => setDomain(e.target.value)} autoComplete="off" spellCheck={false} />
            <Button variant="secondary" disabled={!domain.trim() || !!busy} onClick={act('domain', async () => { const next = await addSsoDomain(domain.trim()); setDomain(''); return next; })}>Add domain</Button>
          </div>
          {!domain.trim() && <p className="text-xs text-subtle">Type the part of your email addresses after the @ first, for example your-company.com.</p>}
        </div>

        <div className="space-y-2">
          <h3 className="text-sm font-medium text-ink">4. Test sign-in</h3>
          <p className="text-xs text-muted">Opens your identity provider in a new tab and checks its answer the way a real sign-in does. Nobody is signed in and nothing is created.</p>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" disabled={!s.configured || !!busy} onClick={test}>Test sign-in</Button>
            {!s.configured && <span className="text-xs text-subtle">Save step 2 first.</span>}
            {s.lastTest && (
              <span className="text-xs text-muted">
                Last test <DateTime value={s.lastTest.at} />: {s.lastTest.ok ? <span className="text-success-fg font-medium">worked</span> : <span className="text-danger-fg font-medium">did not work</span>}
                {s.lastTest.ok && s.lastTest.email ? ` (${s.lastTest.email})` : ''}{!s.lastTest.current ? ' · before the last change to the provider' : ''}
              </span>
            )}
          </div>
          {s.lastTest && !s.lastTest.ok && <Callout tone="danger">{ssoErrorText((s.lastTest.error || '').split(':')[0])}{s.lastTest.email ? ` The provider signed in ${s.lastTest.email}.` : ''}</Callout>}
        </div>

        <div className="space-y-2">
          <h3 className="text-sm font-medium text-ink">Require single sign-on</h3>
          <label className="flex items-start gap-2 text-sm text-ink">
            <input type="checkbox" className="mt-0.5" checked={s.requireSso} disabled={!!busy || (!s.requireSso && !s.canRequire)} onChange={e => toggleRequire(e.target.checked)} />
            <span>Members and admins must sign in through the identity provider
              <span className="block text-xs text-muted">Passwords and Google accounts then no longer open this workspace. Owners can still sign in the usual way to repair a broken provider. API keys and connected apps keep working.</span>
            </span>
          </label>
          {!s.requireSso && !s.canRequire && s.cannotRequireReason && <p className="text-xs text-subtle">{s.cannotRequireReason}</p>}
        </div>
      </div>
    </section>
  );
}
