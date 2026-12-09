import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Download, ScrollText } from 'lucide-react';
import { apiFetch, apiDownload } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { DateTime } from '../ui/format';
import { usePageTitle, Page, PageHeader, Table, THead, TH, TR, TD, ListToolbar, Select, Input, Button, Callout, EmptyState, Badge } from '../ui';

// Settings → Audit log: who did what to the workspace's people, keys, settings and
// data. Read by an owner or admin.
interface AuditEvent {
  id: string; at: string; who: string; summary: string; action: string; actionLabel: string; group: string;
  actor: { type: string; email: string | null; label: string | null; kind: string | null };
  target: { type: string | null; id: string | null; name: string | null };
  ip: string | null;
}
interface ActionGroup { group: string; prefix: string; actions: { name: string; label: string }[] }
interface PageAnswer { events: AuditEvent[]; next: string | null; actions: ActionGroup[] }

const ACTOR_KIND: Record<string, string> = { api_key: 'API key', app: 'Connected app', system: 'Automatic', anonymous: 'Not signed in' };
const TARGET_KIND: Record<string, string> = {
  user: 'Person', invitation: 'Invitation', api_key: 'API key', app: 'Connected app', settings: 'Settings',
  project: 'Project', test: 'Test', environment: 'Environment', dataset: 'Dataset', organization: 'Workspace', export: 'Export',
};
const PAGE = 50;
// A day picked in the person's own time zone, as the instants the server filters on.
const dayStart = (d: string) => new Date(`${d}T00:00:00`).toISOString();
const dayEnd = (d: string) => new Date(`${d}T23:59:59.999`).toISOString();

export function AuditLog() {
  usePageTitle('Audit log');
  const { org, canManage, type } = useAuth();
  const mayRead = canManage && type === 'user';
  const [actor, setActor] = useState('');
  const [actorQuery, setActorQuery] = useState('');
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  // The cursors of the pages opened so far: '' is the newest page.
  const [cursors, setCursors] = useState<string[]>(['']);
  const [data, setData] = useState<PageAnswer | null>(null);
  const [groups, setGroups] = useState<ActionGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const asked = useRef(0);

  // Typing in the search box asks once the person pauses.
  useEffect(() => { const t = window.setTimeout(() => setActorQuery(actor.trim()), 300); return () => window.clearTimeout(t); }, [actor]);
  useEffect(() => { setCursors(['']); }, [actorQuery, action, from, to, org?.id]);

  const filters = () => {
    const q = new URLSearchParams();
    if (actorQuery) q.set('actor', actorQuery);
    if (action) q.set('action', action);
    if (from) q.set('from', dayStart(from));
    if (to) q.set('to', dayEnd(to));
    return q;
  };
  const before = cursors[cursors.length - 1];

  useEffect(() => {
    if (!mayRead) return;
    const q = filters();
    q.set('limit', String(PAGE));
    if (before) q.set('before', before);
    const mine = ++asked.current;
    setLoading(true);
    apiFetch<PageAnswer>(`/orgs/current/audit-log?${q}`)
      .then(r => { if (mine !== asked.current) return; setData(r); if (r.actions?.length) setGroups(r.actions); })
      .catch(e => { if (mine === asked.current) toast.error(e.message); })
      .finally(() => { if (mine === asked.current) setLoading(false); });
  }, [mayRead, actorQuery, action, from, to, before, org?.id]);

  async function exportCsv() {
    setExporting(true);
    try { await apiDownload(`/orgs/current/audit-log/export.csv?${filters()}`, `audit-log-${new Date().toISOString().slice(0, 10)}.csv`); }
    catch (e: any) { toast.error(e.message); }
    finally { setExporting(false); }
  }

  const header = (actions?: React.ReactNode) => (
    <PageHeader title="Audit log" breadcrumb={<Link to="/settings" className="hover:underline">Settings</Link>} actions={actions}
      meta="Who did what in this workspace: sign-ins, people and roles, API keys, connected apps, settings, and deleted or exported data." />
  );

  if (!mayRead) {
    return <Page width="narrow">{header()}<Callout tone="info" title="For owners and admins">Only an owner or admin of the workspace can read the audit log, signed in as themselves (not with an API key).</Callout></Page>;
  }
  const events = data?.events || [];
  const filtered = !!(actorQuery || action || from || to);
  const pageNumber = cursors.length;

  return (
    <Page>
      {header(<Button variant="secondary" onClick={exportCsv} disabled={exporting}><Download className="w-4 h-4" aria-hidden />{exporting ? 'Exporting…' : 'Export CSV'}</Button>)}

      <ListToolbar search={actor} onSearch={setActor} placeholder="Search by person, key or app">
        <Select className="w-64" aria-label="Kind of event" value={action} onChange={e => setAction(e.target.value)}>
          <option value="">All events</option>
          {groups.map(g => (
            <optgroup key={g.group} label={g.group}>
              {g.actions.length > 1 && <option value={g.prefix}>{g.group}: all</option>}
              {g.actions.map(a => <option key={a.name} value={a.name}>{a.label}</option>)}
            </optgroup>
          ))}
        </Select>
        <label className="flex items-center gap-1.5 text-xs text-muted">From <Input type="date" className="w-40" aria-label="From date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} /></label>
        <label className="flex items-center gap-1.5 text-xs text-muted">To <Input type="date" className="w-40" aria-label="To date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} /></label>
        {filtered && <Button variant="ghost" size="sm" onClick={() => { setActor(''); setAction(''); setFrom(''); setTo(''); }}>Clear filters</Button>}
      </ListToolbar>

      {data && events.length === 0 ? (
        <EmptyState icon={<ScrollText />} title={filtered ? 'Nothing matches these filters' : 'Nothing recorded yet'}
          hint={filtered ? 'Try a wider date range or another kind of event.' : 'Events appear here as people sign in and change things in this workspace.'} />
      ) : (
        <Table className={loading ? 'opacity-60' : undefined}>
          <THead><tr><TH>When</TH><TH>Who</TH><TH>What happened</TH><TH>On</TH><TH>IP address</TH></tr></THead>
          <tbody>
            {events.map(e => (
              <TR key={e.id}>
                <TD className="whitespace-nowrap text-muted"><DateTime value={e.at} /></TD>
                <TD className="min-w-48">
                  <span className="[overflow-wrap:anywhere]">{e.actor.type === 'user' ? e.who : e.actor.type === 'app' ? (e.actor.label || 'A connected app') : e.actor.type === 'anonymous' ? 'Somebody not signed in' : e.actor.label || 'Replayable'}</span>
                  {ACTOR_KIND[e.actor.type] && <Badge className="ml-2" tone="neutral">{ACTOR_KIND[e.actor.type]}</Badge>}
                  {e.actor.type === 'app' && e.actor.email && <div className="text-xs text-subtle [overflow-wrap:anywhere]">for {e.actor.email}</div>}
                </TD>
                <TD><div>{e.summary}</div><div className="text-xs text-subtle">{e.actionLabel}</div></TD>
                <TD>{e.target.type ? <><div className="[overflow-wrap:anywhere]">{e.target.name || '—'}</div><div className="text-xs text-subtle">{TARGET_KIND[e.target.type] || e.target.type}</div></> : '—'}</TD>
                <TD mono className="text-muted whitespace-nowrap">{e.ip || '—'}</TD>
              </TR>
            ))}
          </tbody>
        </Table>
      )}

      {data && (events.length > 0 || pageNumber > 1) && (
        <nav className="flex flex-wrap items-center justify-between gap-2 mt-3 text-xs text-muted" aria-label="Audit log pages">
          <span>{events.length} {events.length === 1 ? 'entry' : 'entries'} on this page, newest first</span>
          <span className="flex items-center gap-2">
            <Button size="sm" variant="secondary" disabled={pageNumber === 1 || loading} onClick={() => setCursors(c => c.slice(0, -1))}>Newer</Button>
            <span>Page {pageNumber}</span>
            <Button size="sm" variant="secondary" disabled={!data.next || loading} onClick={() => data.next && setCursors(c => [...c, data.next as string])}>Older</Button>
          </span>
        </nav>
      )}
    </Page>
  );
}
