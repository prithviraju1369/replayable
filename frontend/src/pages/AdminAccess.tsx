// The admin page's "Access": who waits to be let in, who is invited, who is in, who was refused.
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '../lib/api';
import { Section, Callout, Badge, Button, Input, Table, THead, TH, TR, TD } from '../ui';
import { DateTime } from '../ui/format';
import { useConfirm } from '../ui/confirm';

interface Person { id: string; email: string; name: string | null; created_at: string; last_login_at: string | null; note: string | null; decided_at: string | null; decided_by: string | null; method: string; teams?: string[] | null; staff?: boolean; cameFrom?: string | null; heard?: string | null }
interface Access { mode: 'invite' | 'open'; canManage: boolean; waiting: Person[]; declined: Person[]; people: Person[]; approved: number; invites: { email: string; created_at: string; invited_by: string | null }[]; done?: { email?: string; emailed?: boolean; approved?: boolean } }

// How the person found Replayable: their own answer, then where the visit came from.
const Found = ({ p }: { p: Person }) => !p.heard && !p.cameFrom ? <span className="text-subtle">Not known</span> : <>
  {p.heard && <span className="block">Says: {p.heard}</span>}
  {p.cameFrom && <span className="block text-xs text-muted">Came from: {p.cameFrom}</span>}
</>;

const Who = ({ p }: { p: Person }) => <><span className="break-all">{p.email}</span>{p.name && <span className="block text-xs text-subtle">{p.name}</span>}</>;

export function AdminAccess({ onChange }: { onChange: () => void }) {
  const confirm = useConfirm();
  const [data, setData] = useState<Access | null>(null);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState('');
  const load = (q: string) => apiFetch<Access>(`/staff/access?q=${encodeURIComponent(q)}`).then(r => { setData(r); setError(''); }).catch(err => setError(err.message || 'Could not load'));
  // Asked again a moment after typing, and once a minute like the rest of the page.
  useEffect(() => { const t = window.setTimeout(() => load(find), data ? 300 : 0); return () => window.clearTimeout(t); }, [find]);
  useEffect(() => { const t = window.setInterval(() => { if (document.visibilityState === 'visible') load(find); }, 60_000); return () => window.clearInterval(t); }, [find]);

  async function act(what: string, body: object, words: (d: NonNullable<Access['done']>) => string, key: string) {
    setBusy(key);
    try { const r = await apiFetch<Access>(`/staff/access/${what}`, { method: 'POST', body: JSON.stringify({ ...body, q: find }) }); setData(r); toast.success(words(r.done || {})); onChange(); return true; }
    catch (err: any) { toast.error(err.message); load(find); return false; }
    finally { setBusy(''); }
  }
  const mailed = (d: { emailed?: boolean }, ok: string) => `${ok}${d.emailed === false ? ', but the email could not be sent' : ''}`;
  const approve = (p: Person) => act('approve', { userId: p.id }, d => mailed(d, `${p.email} can start now`), p.id);
  const decline = async (p: Person) => (await confirm({ title: `Decline ${p.email}?`, message: 'They cannot use Replayable. No email is sent. You can let them in later.', confirmLabel: 'Decline', danger: true })) && act('decline', { userId: p.id }, () => 'Declined', p.id);
  const remove = async (p: Person) => (await confirm({ title: `Remove the access of ${p.email}?`, message: 'At once: they are locked out everywhere, and the API keys, computers and connected apps they set up stop working. Runs that are already going or waiting in the queue finish. Nothing is deleted.', confirmLabel: 'Remove access', danger: true })) && act('decline', { userId: p.id }, () => 'Access removed', p.id);
  async function invite(e: React.FormEvent) {
    e.preventDefault();
    if (await act('invite', { email }, d => d.approved ? mailed(d, `${d.email} already had an account and can start now`) : mailed(d, `${d.email} is invited`), 'invite')) setEmail('');
  }

  if (!data) return error ? <Callout tone="danger" title="Could not load who has access" className="mb-4">{error}</Callout> : null;
  const { canManage } = data;
  return (
    <Section className="mb-4" title={`Access${data.mode === 'invite' ? ` (${data.waiting.length} waiting)` : ''}`} description={data.mode === 'invite'
      ? 'Replayable is invite only: a new account can do nothing until it is approved here, however it was made.'
      : 'Replayable is open: anybody who signs up can use it (server setting ACCESS_MODE).'}>
      {error && <Callout tone="warning" title="The last refresh failed" className="mb-3">{error}</Callout>}
      <div className="space-y-5" data-testid="admin-access">
        {data.waiting.length === 0 ? <p className="text-sm text-muted">Nobody is waiting.</p> : (
          <Table>
            <THead><tr><TH>Waiting</TH><TH>Wants it for</TH><TH>Found us</TH><TH>Signed up with</TH><TH>Since</TH>{canManage && <TH />}</tr></THead>
            <tbody>{data.waiting.map(p => (
              <TR key={p.id}>
                <TD className="max-w-[16rem]"><Who p={p} />{!!p.teams?.length && <span className="block text-xs text-subtle">Invited to the workspace {p.teams.join(', ')}</span>}</TD>
                <TD className="max-w-[22rem] whitespace-pre-wrap break-words">{p.note || <span className="text-subtle">Nothing said</span>}</TD>
                <TD className="max-w-[18rem] break-words"><Found p={p} /></TD>
                <TD className="whitespace-nowrap">{p.method}</TD>
                <TD className="whitespace-nowrap"><DateTime value={p.created_at} /></TD>
                {canManage && <TD align="right"><span className="inline-flex gap-2"><Button size="sm" disabled={busy === p.id} onClick={() => approve(p)} aria-label={`Approve ${p.email}`}>Approve</Button><Button size="sm" variant="secondary" disabled={busy === p.id} onClick={() => decline(p)} aria-label={`Decline ${p.email}`}>Decline</Button></span></TD>}
              </TR>))}
            </tbody>
          </Table>
        )}

        <div>
          <h3 className="text-sm font-medium text-ink mb-1">Invite somebody</h3>
          <p className="text-xs text-muted mb-2">They get an email and can start as soon as their account is confirmed, without waiting.</p>
          {canManage ? (
            <form onSubmit={invite} className="flex flex-wrap items-center gap-2">
              <div className="w-72 max-w-full"><Input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com" aria-label="Email address to invite" /></div>
              <Button type="submit" disabled={busy === 'invite' || !email.trim()}>{busy === 'invite' ? 'Inviting…' : 'Invite'}</Button>
            </form>
          ) : <p className="text-xs text-subtle">Only an administrator can invite and decide.</p>}
          {data.invites.length > 0 && <ul className="mt-2 text-sm text-muted space-y-1">{data.invites.map(i => (
            <li key={i.email} className="flex flex-wrap items-center gap-3"><span className="break-all">{i.email}</span><span className="text-xs text-subtle">invited <DateTime value={i.created_at} />, not joined yet</span>
              {canManage && <button type="button" className="text-danger-fg text-xs hover:underline" onClick={() => act('invite-remove', { email: i.email }, () => 'Invitation withdrawn', i.email)}>Withdraw</button>}</li>))}
          </ul>}
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <h3 className="text-sm font-medium text-ink">People with access ({data.approved})</h3>
            <div className="w-60 max-w-full"><Input value={find} onChange={e => setFind(e.target.value)} placeholder="Find by name or email" aria-label="Find a person with access" /></div>
          </div>
          <Table>
            <THead><tr><TH>Person</TH><TH>Found us</TH><TH>Signed up with</TH><TH>Let in</TH><TH>Last sign-in</TH>{canManage && <TH />}</tr></THead>
            <tbody>{data.people.map(p => (
              <TR key={p.id}>
                <TD className="max-w-[18rem]"><Who p={p} /></TD>
                <TD className="max-w-[18rem] break-words"><Found p={p} /></TD>
                <TD className="whitespace-nowrap">{p.method}</TD>
                <TD className="whitespace-nowrap">{p.decided_at ? <><DateTime value={p.decided_at} />{p.decided_by && <span className="text-subtle"> by {p.decided_by}</span>}</> : <span className="text-subtle">{data.mode === 'open' ? 'Signed up by themselves' : 'Had an account before'}</span>}</TD>
                <TD className="whitespace-nowrap"><DateTime value={p.last_login_at} /></TD>
                {canManage && <TD align="right">{p.staff ? <Badge tone="brand">Admin page</Badge> : <Button size="sm" variant="secondary" disabled={busy === p.id} onClick={() => remove(p)} aria-label={`Remove the access of ${p.email}`}>Remove access</Button>}</TD>}
              </TR>))}
            </tbody>
          </Table>
          {data.approved > data.people.length && <p className="mt-1 text-xs text-subtle">{find ? `${data.people.length} found` : 'The newest 50.'} Search to find anybody else.</p>}
        </div>

        {data.declined.length > 0 && <div>
          <h3 className="text-sm font-medium text-ink mb-2">Declined or removed ({data.declined.length})</h3>
          <Table>
            <THead><tr><TH>Person</TH><TH>Decided</TH>{canManage && <TH />}</tr></THead>
            <tbody>{data.declined.map(p => (
              <TR key={p.id}><TD className="max-w-[18rem]"><Who p={p} /></TD><TD className="whitespace-nowrap"><DateTime value={p.decided_at} />{p.decided_by && <span className="text-subtle"> by {p.decided_by}</span>}</TD>
                {canManage && <TD align="right"><Button size="sm" variant="secondary" disabled={busy === p.id} onClick={() => approve(p)} aria-label={`Let ${p.email} in`}>Let in</Button></TD>}</TR>))}
            </tbody>
          </Table>
        </div>}
      </div>
    </Section>
  );
}
