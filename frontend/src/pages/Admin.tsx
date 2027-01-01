// The admin page: the whole service at a glance, for the people who run it (STAFF_EMAILS on
// the server; everyone else gets "page not found" from the API and from this page).
// Read only. Order: what needs a person, the headline numbers, the two trends, then the lists.
import { Fragment, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { tokens } from '../design/tokens';
import { Page, PageHeader, Section, Callout, Badge, StatusDot, Button, Input, Segmented, Table, THead, TH, TR, TD, EmptyState, usePageTitle } from '../ui';
import { DateTime } from '../ui/format';
import { NotFound } from './NotFound';
import { AdminAccess } from './AdminAccess';
import { AdminTabs } from './AdminAnalytics';
import { useConfirm } from '../ui/confirm';
import { toast } from 'sonner';

interface Org { id: string; name: string; slug: string; created_at: string; owner_email: string | null; members: number; projects: number; recordings: number; runs_7d: number; failed_7d: number; last_run_at: string | null; workers_online: number }
interface Person { id: string; email: string; name: string | null; created_at: string; last_login_at: string | null; verified: boolean; method: string; org_name: string | null }
interface RequestRow { id: string; user_email: string | null; subject: string; message: string; page_url: string | null; created_at: string; notified_at: string | null; org_name: string | null }
interface Overview {
  at: string;
  attention: { level: 'danger' | 'warning'; text: string }[];
  totals: { users: number; users_unverified: number; users_24h: number; users_7d: number; users_30d: number; users_signed_in_7d: number; orgs: number; orgs_active_7d: number; recordings_7d: number; recordings: number; runs_7d: number };
  signupsDaily: { day: string; n: number }[];
  runsDaily: { day: string; passed: number; failed: number; other: number }[];
  health: { cloudQueue: { queued: number; oldestSeconds: number }; agentCloud?: { queued: number; running: number; last24h: number; errors24h: number }; jobs: { queued: number; leased: number; running: number; failed7d: number; completed7d: number; oldestQueuedSeconds: number }; workers: Record<string, { total: number; online: number }>; runs24h: Record<string, number>; stuckRuns: number; email: { sent: number; failed: number; logged: number } };
  support: { last_7d: number; not_emailed: number; total: number; requests: RequestRow[] };
  failedRuns: { id: string; started_at: string | null; execution: string | null; failure_reason: string | null; org_name: string }[];
  emailFailures: { id: string; to_email: string; kind: string; subject: string; error: string | null; delivery?: string | null; waiting?: boolean; created_at: string }[];
  organizations: Org[];
  people: Person[];
}

const WORKER_LABEL: Record<string, string> = { hosted: 'Cloud runners', desktop: 'Desktop apps', local: 'Command-line workers', ci: 'CI workers' };
const shortDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });

function Tile({ label, value, hint }: { label: string; value: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="bg-card border border-line rounded-md px-4 py-3 min-w-0">
      <div className="text-xs text-muted">{label}</div>
      <div className="text-2xl font-semibold text-ink tabular-nums mt-0.5">{value}</div>
      {hint && <div className="text-xs text-subtle mt-0.5">{hint}</div>}
    </div>
  );
}

// Grid, axes and the tooltip take the theme's own colours, so they stay quiet in dark mode.
const GRID = 'var(--color-line)';
const axis = { tick: { fontSize: 11, fill: 'var(--color-subtle)' }, tickLine: false, axisLine: { stroke: GRID } };
const tooltipStyle = { fontSize: 12, borderRadius: 6, border: `1px solid ${GRID}`, background: 'var(--color-card)', color: 'var(--color-ink)' };
const RAN_ON: Record<string, string> = { hosted: 'Cloud', desktop: 'Desktop app', browser: 'Browser', local: 'Command line', ci: 'CI', push: 'Cloud' };

function Legend({ items }: { items: { color: string; label: string }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted mb-2">
      {items.map(i => <span key={i.label} className="inline-flex items-center gap-1.5"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: i.color }} aria-hidden />{i.label}</span>)}
    </div>
  );
}

// What the mail provider says became of a message, in words.
function undeliveredWords(d?: string | null): string {
  if (d === 'bounced') return 'Bounced: the mailbox does not exist or refused it.';
  if (d === 'suppressed') return 'Not sent: this address bounced or complained before. Remove it under Suppressions in Resend to try again.';
  if (d === 'complained') return 'Marked as spam by the person who got it.';
  return d ? 'Could not be delivered.' : '—';
}

interface StaffMember { email: string; level: 'admin' | 'viewer'; createdAt: string | null; addedBy: string | null; ready: boolean; lastSignInAt: string | null }

// Who may open this page. Administrators (the server setting) add and remove people;
// people added here can look at the page and nothing else.
function StaffAccess() {
  const confirm = useConfirm();
  const [members, setMembers] = useState<StaffMember[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    apiFetch<{ members: StaffMember[]; canManage: boolean }>('/staff/members').then(r => { setMembers(r.members); setCanManage(r.canManage); }).catch(() => setMembers([]));
  }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await apiFetch<{ members: StaffMember[] }>('/staff/members', { method: 'POST', body: JSON.stringify({ email }) });
      setMembers(r.members); setEmail('');
      toast.success('Access given. They see the Admin link the next time they open the dashboard.');
    } catch (err: any) { toast.error(err.message); }
    finally { setBusy(false); }
  }
  async function remove(m: StaffMember) {
    if (!(await confirm({ title: `Remove ${m.email}?`, message: 'They stop seeing the admin page at once. Their own Replayable account is not affected.', confirmLabel: 'Remove access', danger: true }))) return;
    try {
      const r = await apiFetch<{ members: StaffMember[] }>('/staff/members/remove', { method: 'POST', body: JSON.stringify({ email: m.email }) });
      setMembers(r.members); toast.success('Access removed');
    } catch (err: any) { toast.error(err.message); }
  }

  if (!members) return null;
  return (
    <Section className="mt-4" title="Who can open this page" description={canManage
      ? 'People you add can see everything on this page but cannot add or remove anyone. They sign in to Replayable with the same address.'
      : 'Only an administrator can change this list.'}>
      {canManage && (
        <form onSubmit={add} className="flex flex-wrap items-center gap-2 mb-3">
          <div className="w-72 max-w-full"><Input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com" aria-label="Email address to give access" /></div>
          <Button type="submit" disabled={busy || !email.trim()}>{busy ? 'Adding…' : 'Give access'}</Button>
        </form>
      )}
      <Table>
        <THead><tr><TH>Email</TH><TH>Can</TH><TH>Status</TH><TH>Added</TH><TH>Last sign-in</TH>{canManage && <TH />}</tr></THead>
        <tbody>
          {members.map(m => (
            <TR key={m.email}>
              <TD className="max-w-[18rem] truncate"><span title={m.email}>{m.email}</span></TD>
              <TD className="whitespace-nowrap">{m.level === 'admin' ? <Badge tone="brand" title="Set on the server (STAFF_EMAILS)">View and manage access</Badge> : <Badge>View</Badge>}</TD>
              <TD className="whitespace-nowrap">{m.ready ? <Badge tone="success">Active</Badge> : <Badge tone="warning" title="No confirmed Replayable account with this address yet. Access starts when they sign up and confirm it.">No account yet</Badge>}</TD>
              <TD className="whitespace-nowrap">{m.createdAt ? <><DateTime value={m.createdAt} />{m.addedBy && <span className="text-subtle"> by {m.addedBy}</span>}</> : <span className="text-subtle">Server setting</span>}</TD>
              <TD className="whitespace-nowrap"><DateTime value={m.lastSignInAt} /></TD>
              {canManage && <TD align="right">{m.level === 'viewer' && <Button variant="secondary" size="sm" onClick={() => remove(m)}>Remove</Button>}</TD>}
            </TR>
          ))}
        </tbody>
      </Table>
    </Section>
  );
}

export function Admin() {
  usePageTitle('Admin');
  const { staff } = useAuth();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [find, setFind] = useState('');
  const [openRequest, setOpenRequest] = useState<string | null>(null);
  const [activeOnly, setActiveOnly] = useState<'all' | 'active'>('all');

  async function load() {
    setBusy(true);
    try { const r = await apiFetch<{ overview: Overview }>('/staff/overview'); setData(r.overview); setError(null); }
    catch (err: any) { setError(err.message || 'Could not load'); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    if (!staff) return;
    load();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') load(); }, 60_000);
    return () => window.clearInterval(t);
  }, [staff]);

  const orgs = useMemo(() => {
    const needle = find.trim().toLowerCase();
    return (data?.organizations || []).filter(o =>
      (activeOnly === 'all' || o.runs_7d > 0) &&
      (!needle || o.name.toLowerCase().includes(needle) || (o.owner_email || '').toLowerCase().includes(needle)));
  }, [data, find, activeOnly]);

  if (!staff) return <NotFound />;
  if (!data) return <Page><PageHeader title="Admin" />{error ? <Callout tone="danger" title="Could not load the numbers">{error}</Callout> : <p className="text-sm text-subtle">Loading…</p>}</Page>;

  const { totals: t, health: h } = data;
  const runs24 = h.runs24h;
  const finished24 = (runs24.completed || 0) + (runs24.failed || 0);
  const workerKinds = ['hosted', 'desktop', 'local', 'ci'].filter(k => k === 'hosted' || h.workers[k]);

  return (
    <Page>
      <PageHeader
        title="Admin"
        meta={<>Every organization. Access is decided here; the rest is read only. Updated <DateTime value={data.at} /> and every minute while this page is open.</>}
        actions={<><AdminTabs /><Button variant="secondary" size="sm" onClick={load} disabled={busy}><RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> Refresh</Button></>}
      />
      {error && <Callout tone="warning" title="The last refresh failed" className="mb-4">{error}. The numbers below are from the last one that worked.</Callout>}

      {data.attention.length === 0
        ? <Callout tone="success" title="Nothing needs you right now" className="mb-4">The queue is moving, a cloud runner is online, and email is going out.</Callout>
        : <div className="space-y-2 mb-4">{data.attention.map((a, i) => <Callout key={i} tone={a.level} title={a.level === 'danger' ? 'Needs attention now' : 'Worth a look'}>{a.text}</Callout>)}</div>}

      <AdminAccess onChange={load} />

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4 mb-4">
        <Tile label="People signed up" value={t.users} hint={`${t.users_7d} this week · ${t.users_24h} today · ${t.users_unverified} unconfirmed`} />
        <Tile label="Organizations" value={t.orgs} hint={`${t.orgs_active_7d} ran a test this week`} />
        <Tile label="Test runs, last 7 days" value={t.runs_7d} hint={finished24 ? `last 24 h: ${runs24.completed || 0} passed, ${runs24.failed || 0} failed` : 'none finished in the last 24 h'} />
        <Tile label="Tests recorded" value={t.recordings} hint={`${t.recordings_7d} this week`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2 mb-4">
        <Section title="New sign-ups per day" description="Last 30 days (UTC)">
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={data.signupsDaily} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={GRID} strokeOpacity={0.6} />
              <XAxis dataKey="day" tickFormatter={shortDay} interval={6} {...axis} />
              <YAxis allowDecimals={false} {...axis} axisLine={false} />
              <Tooltip labelFormatter={shortDay} contentStyle={tooltipStyle} cursor={{ fill: GRID, fillOpacity: 0.4 }} />
              <Bar dataKey="n" name="Sign-ups" fill={tokens.brand[500]} radius={[4, 4, 0, 0]} maxBarSize={14} />
            </BarChart>
          </ResponsiveContainer>
        </Section>
        <Section title="Test runs per day" description="Last 30 days (UTC), by how they ended">
          <Legend items={[{ color: tokens.status.success.solid, label: 'Passed' }, { color: tokens.status.danger.solid, label: 'Failed' }, { color: tokens.neutral[400], label: 'Cancelled or unfinished' }]} />
          <ResponsiveContainer width="100%" height={176}>
            <BarChart data={data.runsDaily} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={GRID} strokeOpacity={0.6} />
              <XAxis dataKey="day" tickFormatter={shortDay} interval={6} {...axis} />
              <YAxis allowDecimals={false} {...axis} axisLine={false} />
              <Tooltip labelFormatter={shortDay} contentStyle={tooltipStyle} cursor={{ fill: GRID, fillOpacity: 0.4 }} />
              <Bar dataKey="passed" name="Passed" stackId="r" fill={tokens.status.success.solid} maxBarSize={14} />
              <Bar dataKey="failed" name="Failed" stackId="r" fill={tokens.status.danger.solid} maxBarSize={14} />
              <Bar dataKey="other" name="Cancelled or unfinished" stackId="r" fill={tokens.neutral[400]} maxBarSize={14} />
            </BarChart>
          </ResponsiveContainer>
        </Section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2 mb-4">
        <Section title="Service health">
          <dl className="text-sm space-y-2">
            <div className="flex justify-between gap-3"><dt className="text-muted">Cloud runs waiting</dt><dd className="text-ink tabular-nums">{h.cloudQueue.queued}{h.cloudQueue.queued > 0 && <span className="text-subtle"> · oldest {Math.max(1, Math.round(h.cloudQueue.oldestSeconds / 60))} min</span>}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted" title="Queued for a customer's own computer; they start when it is on">Waiting for a customer's computer</dt><dd className="text-ink tabular-nums">{Math.max(0, h.jobs.queued - h.cloudQueue.queued)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Running now</dt><dd className="text-ink tabular-nums">{h.jobs.running + h.jobs.leased}</dd></div>
            {h.agentCloud && <div className="flex justify-between gap-3"><dt className="text-muted">AI agent in the cloud</dt><dd className="text-ink tabular-nums">{h.agentCloud.running} running · {h.agentCloud.queued} waiting<span className="text-subtle"> · {h.agentCloud.last24h} in 24 h{h.agentCloud.errors24h > 0 ? `, ${h.agentCloud.errors24h} failed` : ''}</span></dd></div>}
            <div className="flex justify-between gap-3"><dt className="text-muted">Running over an hour</dt><dd className="text-ink tabular-nums">{h.stuckRuns}</dd></div>
            {workerKinds.map(k => {
              const w = h.workers[k] || { total: 0, online: 0 };
              return <div key={k} className="flex justify-between gap-3"><dt className="text-muted">{WORKER_LABEL[k]}</dt><dd className="text-ink tabular-nums inline-flex items-center gap-1.5"><StatusDot state={w.online ? 'online' : 'offline'} />{w.online} online of {w.total}</dd></div>;
            })}
          </dl>
        </Section>
        <Section title="Email, last 7 days">
          <dl className="text-sm space-y-2">
            <div className="flex justify-between gap-3"><dt className="text-muted">Sent</dt><dd className="text-ink tabular-nums">{h.email.sent}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Failed</dt><dd className="text-ink tabular-nums">{h.email.failed}</dd></div>
            {h.email.logged > 0 && <div className="flex justify-between gap-3"><dt className="text-muted">Written to the log only (no provider)</dt><dd className="text-ink tabular-nums">{h.email.logged}</dd></div>}
          </dl>
        </Section>
      </div>

      <Section className="mb-4" title={`Requests (${data.support.requests.length})`} description="What people asked of you, newest first: an account to be deleted, or a message sent through the API. Answer from your own mailbox.">
        {data.support.requests.length === 0 ? <EmptyState title="No requests yet" /> : (
          <Table>
            <THead><tr><TH>When</TH><TH>From</TH><TH>Organization</TH><TH>Subject</TH><TH>Emailed to you</TH></tr></THead>
            <tbody>
              {data.support.requests.map(s => (
                <Fragment key={s.id}>
                  <TR>
                    <TD className="whitespace-nowrap"><DateTime value={s.created_at} /></TD>
                    <TD className="whitespace-nowrap">{s.user_email || '—'}</TD>
                    <TD className="whitespace-nowrap">{s.org_name || '—'}</TD>
                    <TD className="min-w-[14rem]"><button type="button" className="text-left text-brand-700 hover:underline" aria-expanded={openRequest === s.id} onClick={() => setOpenRequest(openRequest === s.id ? null : s.id)}>{s.subject}</button></TD>
                    <TD>{s.notified_at ? <Badge tone="success">Yes</Badge> : <Badge tone="warning" title="Stored here, but no email went out (SUPPORT_EMAIL, and a mail provider)">No</Badge>}</TD>
                  </TR>
                  {openRequest === s.id && <tr className="border-t border-line bg-raised/60"><td colSpan={5} className="px-3 py-3 text-sm text-ink whitespace-pre-wrap break-words">{s.message}{s.page_url && <div className="text-xs text-subtle mt-2 break-all">Sent from {s.page_url}</div>}</td></tr>}
                </Fragment>
              ))}
            </tbody>
          </Table>
        )}
      </Section>

      <Section className="mb-4" title={`Organizations (${orgs.length}${orgs.length !== data.organizations.length ? ` of ${data.organizations.length}` : ''})`} description="Newest first"
        actions={<div className="flex flex-wrap items-center gap-2 justify-end">
          <Segmented value={activeOnly} onChange={setActiveOnly} options={[{ value: 'all', label: 'All' }, { value: 'active', label: 'Active this week' }]} />
          <Input value={find} onChange={e => setFind(e.target.value)} placeholder="Find by name or owner" aria-label="Find an organization" className="w-52" />
        </div>}>
        {orgs.length === 0 ? <EmptyState title="No workspace matches" /> : (
          <Table>
            <THead><tr><TH>Organization</TH><TH>Owner</TH><TH align="right">People</TH><TH align="right">Projects</TH><TH align="right">Tests</TH><TH align="right">Runs, 7 days</TH><TH>Last run</TH><TH>Created</TH></tr></THead>
            <tbody>
              {orgs.map(o => (
                <TR key={o.id}>
                  <TD className="max-w-[16rem] truncate"><span title={o.name}>{o.name}</span>{o.workers_online > 0 && <StatusDot state="online" className="ml-2" />}</TD>
                  <TD className="max-w-[14rem] truncate"><span title={o.owner_email || ''}>{o.owner_email || '—'}</span></TD>
                  <TD align="right" className="tabular-nums">{o.members}</TD>
                  <TD align="right" className="tabular-nums">{o.projects}</TD>
                  <TD align="right" className="tabular-nums">{o.recordings}</TD>
                  <TD align="right" className="tabular-nums whitespace-nowrap">{o.runs_7d}{o.failed_7d > 0 && <span className="text-danger-fg"> · {o.failed_7d} failed</span>}</TD>
                  <TD className="whitespace-nowrap"><DateTime value={o.last_run_at} /></TD>
                  <TD className="whitespace-nowrap"><DateTime value={o.created_at} /></TD>
                </TR>
              ))}
            </tbody>
          </Table>
        )}
      </Section>

      <div className="grid gap-4 xl:grid-cols-2 mb-4">
        <Section title="Newest people" description="Last 25 sign-ups">
          <Table>
            <THead><tr><TH>Email</TH><TH>Signed up</TH><TH>How</TH><TH>Last sign-in</TH></tr></THead>
            <tbody>
              {data.people.map(p => (
                <TR key={p.id}>
                  <TD className="max-w-[13rem] truncate"><span title={`${p.email}${p.org_name ? ` · ${p.org_name}` : ''}`}>{p.email}</span></TD>
                  <TD className="whitespace-nowrap"><DateTime value={p.created_at} /></TD>
                  <TD className="whitespace-nowrap capitalize">{p.method}{!p.verified && <Badge tone="warning" className="ml-2 normal-case">unconfirmed</Badge>}</TD>
                  <TD className="whitespace-nowrap"><DateTime value={p.last_login_at} /></TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </Section>
        <Section title="Failed runs, last 7 days" description="Newest 25. A failed run is usually the customer's test finding a problem, not ours; a reason is shown when the run itself broke.">
          {data.failedRuns.length === 0 ? <EmptyState title="No failed runs this week" /> : (
            <Table>
              <THead><tr><TH>When</TH><TH>Organization</TH><TH>Ran on</TH><TH>Reason</TH></tr></THead>
              <tbody>
                {data.failedRuns.map(r => (
                  <TR key={r.id}>
                    <TD className="whitespace-nowrap"><DateTime value={r.started_at} /></TD>
                    <TD className="max-w-[12rem] truncate"><span title={r.org_name}>{r.org_name}</span></TD>
                    <TD className="whitespace-nowrap">{r.execution ? RAN_ON[r.execution] || r.execution : '—'}</TD>
                    <TD className="max-w-[18rem] truncate text-muted"><span title={r.failure_reason || ''}>{r.failure_reason || 'Steps failed'}</span></TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          )}
        </Section>
      </div>

      {data.emailFailures.length > 0 && (
        <Section title="Emails that did not arrive" description="Newest 20. The mail provider is asked every five minutes.">
          <Table>
            <THead><tr><TH>When</TH><TH>To</TH><TH>Kind</TH><TH>What happened</TH></tr></THead>
            <tbody>
              {data.emailFailures.map(e => (
                <TR key={e.id}>
                  <TD className="whitespace-nowrap"><DateTime value={e.created_at} /></TD>
                  <TD className="max-w-[14rem] truncate"><span title={e.to_email}>{e.to_email}</span></TD>
                  <TD className="whitespace-nowrap">{e.kind}</TD>
                  <TD className="max-w-[28rem] text-muted"><span title={e.error || ''}>{e.error || undeliveredWords(e.delivery)}</span>{e.waiting && <span className="block text-warning-fg">Their account is still waiting for it.</span>}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </Section>
      )}
      <StaffAccess />
    </Page>
  );
}
