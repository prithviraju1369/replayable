// Admin → Analytics: how people find Replayable, how far they get, whether they come back,
// and what one person did. Everything is from our own database (analytics_events); the
// team's own accounts are left out. Read only.
import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { tokens } from '../design/tokens';
import { Page, PageHeader, Section, Callout, Badge, Button, Input, Select, Segmented, Table, THead, TH, TR, TD, EmptyState, usePageTitle } from '../ui';
import { DateTime, formatClock } from '../ui/format';
import { NotFound } from './NotFound';

interface Step { key: string; label: string; reached: number; ofFirst: number; ofPrevious: number; medianSeconds: number | null }
interface Labelled { label: string; visitors?: number; people?: number; n?: number }
interface Report {
  at: string; days: number;
  daily: { day: string; visitors: number; people: number; orgs: number; signups: number }[];
  // Only for the last 24 hours: one row an hour, and each person counted once.
  hourly?: { at: string; visitors: number; people: number; signups: number }[];
  totals?: { visitors: number; people: number; signups: number };
  acquisition: Step[]; activation: Step[];
  retention: { week: string; size: number; weeks: number[] }[];
  pages: { app: { path: string; views: number; people: number }[]; site: { path: string; views: number; people: number }[] };
  events: { name: string; label: string; n: number; actors: number }[];
  sources: { referrers: Labelled[]; campaigns: Labelled[]; surfaces: Labelled[] };
  devices: { browsers: Labelled[]; systems: Labelled[]; screens: Labelled[] };
  trouble: { name: string; source: string; path: string | null; what: string; n: number; people: number; last_at: string }[];
}
interface Person {
  user: { id: string; email: string; name: string | null; created_at: string; last_login_at: string | null; verified: boolean };
  orgs: { id: string; name: string; role: string }[];
  events: { id: string; occurred_at: string; source: string; name: string; label: string; path: string | null; props: Record<string, any>; org_level: boolean }[];
}

const GRID = 'var(--color-line)';
const axis = { tick: { fontSize: 11, fill: 'var(--color-subtle)' }, tickLine: false, axisLine: { stroke: GRID } };
const tooltipStyle = { fontSize: 12, borderRadius: 6, border: `1px solid ${GRID}`, background: 'var(--color-card)', color: 'var(--color-ink)' };
const shortDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const hourSpan = (at: string) => `${formatClock(at)} to ${formatClock(Date.parse(at) + 3600_000)}`;
const pct = (v: number) => `${v >= 0.995 || v === 0 ? Math.round(v * 100) : (v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;
const SURFACE: Record<string, string> = { site: 'Product site', app: 'Web app', desktop: 'Desktop app', extension: 'Chrome recorder', api: 'API, CLI and runners', server: 'Server' };
const SCREEN: Record<string, string> = { xs: 'Phone (under 480 px)', sm: 'Large phone (480 to 767)', md: 'Tablet (768 to 1023)', lg: 'Laptop (1024 to 1439)', xl: 'Large screen (1440 and up)' };
const TROUBLE: Record<string, string> = { error: 'Error', rage_click: 'Repeated clicks' };

export function humanTime(seconds: number | null): string {
  if (seconds == null) return '—';
  if (seconds < 90) return `${Math.max(1, Math.round(seconds))} sec`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
  if (seconds < 172800) return `${Math.round(seconds / 3600)} h`;
  return `${Math.round(seconds / 86400)} days`;
}

// One tab strip for the two admin screens.
export function AdminTabs() {
  const navigate = useNavigate();
  const path = useLocation().pathname;
  const here = path.startsWith('/admin/analytics') ? 'analytics' : 'overview';
  return <Segmented value={here} onChange={(v) => navigate(v === 'analytics' ? '/admin/analytics' : '/admin')} options={[{ value: 'overview', label: 'Overview' }, { value: 'analytics', label: 'Analytics' }]} />;
}

// A funnel as rows: the bar is the share of the first step that got this far.
function Funnel({ steps, unit }: { steps: Step[]; unit: string }) {
  if (!steps.length || steps[0].reached === 0) return <EmptyState title="Nothing in this period yet" hint="The steps fill in as people use the product." />;
  return (
    <ol className="space-y-2">
      {steps.map((s, i) => (
        <li key={s.key}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
            <span className="text-ink"><span className="text-subtle tabular-nums mr-1.5">{i + 1}.</span>{s.label}</span>
            <span className="tabular-nums text-ink">{s.reached} <span className="text-subtle">{unit}{s.reached === 1 ? '' : 's'} · {pct(s.ofFirst)}</span></span>
          </div>
          <div className="h-2.5 rounded-sm bg-raised mt-1 overflow-hidden" role="img" aria-label={`${pct(s.ofFirst)} of those who started`}>
            <div className="h-full rounded-sm bg-brand-500" style={{ width: `${Math.max(s.reached ? 1 : 0, s.ofFirst * 100)}%` }} />
          </div>
          {i > 0 && (
            <div className="text-xs text-subtle mt-0.5">
              {pct(s.ofPrevious)} of the step before{steps[i - 1].reached - s.reached > 0 && <> · <span className="text-danger-fg">{steps[i - 1].reached - s.reached} dropped off</span></>}
              {s.medianSeconds != null && <> · typically {humanTime(s.medianSeconds)} later</>}
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}

function SimpleList({ rows, unit }: { rows: Labelled[]; unit: string }) {
  const total = Math.max(1, ...rows.map(r => r.visitors ?? r.people ?? r.n ?? 0));
  if (!rows.length) return <p className="text-sm text-subtle">Nothing yet.</p>;
  return (
    <ul className="space-y-1.5 text-sm">
      {rows.map(r => {
        const v = r.visitors ?? r.people ?? r.n ?? 0;
        return (
          <li key={r.label} className="relative flex justify-between gap-3 px-2 py-1 rounded-sm overflow-hidden">
            <span className="absolute inset-y-0 left-0 bg-brand-50" style={{ width: `${(v / total) * 100}%` }} aria-hidden />
            <span className="relative truncate text-ink" title={r.label}>{r.label}</span>
            <span className="relative tabular-nums text-muted whitespace-nowrap">{v} {v === 1 ? unit.replace(/s$/, '').replace(/people$/, 'person') : unit}</span>
          </li>
        );
      })}
    </ul>
  );
}

function PerTime({ data, dataKey, name }: { data: Report; dataKey: 'visitors' | 'people'; name: string }) {
  const hours = data.hourly;
  const rows: object[] = hours || data.daily;
  const label = hours ? formatClock : shortDay;
  return (
    <ResponsiveContainer width="100%" height={180}>
      <BarChart data={rows} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} strokeOpacity={0.6} />
        <XAxis dataKey={hours ? 'at' : 'day'} tickFormatter={label} interval={Math.max(0, Math.floor(rows.length / 5) - 1)} {...axis} />
        <YAxis allowDecimals={false} {...axis} axisLine={false} />
        <Tooltip labelFormatter={hours ? hourSpan : shortDay} contentStyle={tooltipStyle} cursor={{ fill: GRID, fillOpacity: 0.4 }} />
        <Bar dataKey={dataKey} name={name} fill={tokens.brand[500]} radius={[4, 4, 0, 0]} maxBarSize={14} />
      </BarChart>
    </ResponsiveContainer>
  );
}

function CustomFunnel({ events, days }: { events: Report['events']; days: number }) {
  const [steps, setSteps] = useState<string[]>(['signed_up', 'recording_started', 'run_started']);
  const [actor, setActor] = useState<'person' | 'org'>('org');
  const [result, setResult] = useState<Step[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const names = Array.from(new Map([...events.map(e => [e.name, e.label] as const), ...steps.map(s => [s, events.find(e => e.name === s)?.label || s] as const)])).sort((a, b) => a[1].localeCompare(b[1]));
  async function run() {
    setBusy(true); setError(null);
    try { const r = await apiFetch<{ funnel: Step[] }>('/staff/analytics/funnel', { method: 'POST', body: JSON.stringify({ steps, days, actor }) }); setResult(r.funnel); }
    catch (err: any) { setError(err.message); setResult(null); }
    finally { setBusy(false); }
  }
  return (
    <Section title="Build your own funnel" description="Pick any steps in the order they should happen. Someone counts for a step only after doing every step before it.">
      <div className="space-y-2 mb-3">
        {steps.map((s, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="text-xs text-subtle tabular-nums w-4">{i + 1}.</span>
            <div className="w-80 max-w-full min-w-0"><Select value={s} aria-label={`Step ${i + 1}`} onChange={e => setSteps(steps.map((x, j) => (j === i ? e.target.value : x)))}>{names.map(([n, l]) => <option key={n} value={n}>{l}</option>)}</Select></div>
            {steps.length > 2 && <Button variant="secondary" size="sm" onClick={() => setSteps(steps.filter((_, j) => j !== i))}>Remove</Button>}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {steps.length < 8 && <Button variant="secondary" size="sm" onClick={() => setSteps([...steps, names[0]?.[0] || 'page_view'])}>Add a step</Button>}
        <Segmented value={actor} onChange={setActor} options={[{ value: 'org', label: 'Count organizations' }, { value: 'person', label: 'Count people' }]} />
        <Button size="sm" onClick={run} disabled={busy}>{busy ? 'Counting…' : 'Show funnel'}</Button>
      </div>
      {error && <Callout tone="danger">{error}</Callout>}
      {result && <Funnel steps={result} unit={actor === 'org' ? 'organization' : 'person'} />}
    </Section>
  );
}

function PersonStory() {
  const [email, setEmail] = useState('');
  const [person, setPerson] = useState<Person | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function find(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try { const r = await apiFetch<{ person: Person }>('/staff/analytics/person', { method: 'POST', body: JSON.stringify({ email }) }); setPerson(r.person); }
    catch (err: any) { setError(err.message); setPerson(null); }
    finally { setBusy(false); }
  }
  const detail = (p: Record<string, any>) => Object.entries(p || {}).filter(([, v]) => v !== '' && v !== false).map(([k, v]) => `${k}: ${v}`).join(' · ');
  return (
    <Section title="One person's activity" description="Everything a person and their organization did, newest first. Type the address they sign in with.">
      <form onSubmit={find} className="flex flex-wrap items-center gap-2 mb-3">
        <div className="w-72 max-w-full"><Input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com" aria-label="Email address to look up" /></div>
        <Button type="submit" disabled={busy || !email.trim()}>{busy ? 'Looking…' : 'Show activity'}</Button>
      </form>
      {error && <Callout tone="warning">{error}</Callout>}
      {person && (
        <>
          <p className="text-sm text-muted mb-3">
            <span className="text-ink font-medium">{person.user.email}</span> · signed up <DateTime value={person.user.created_at} /> · last sign-in <DateTime value={person.user.last_login_at} />
            {person.orgs.map(o => <Badge key={o.id} className="ml-2" tone="neutral">{o.name} · {o.role}</Badge>)}
          </p>
          {person.events.length === 0 ? <EmptyState title="No activity recorded yet" /> : (
            <Table>
              <THead><tr><TH>When</TH><TH>What</TH><TH>Where</TH><TH>Details</TH></tr></THead>
              <tbody>
                {person.events.map(ev => (
                  <TR key={ev.id}>
                    <TD className="whitespace-nowrap"><DateTime value={ev.occurred_at} /></TD>
                    <TD className="whitespace-nowrap">{ev.label}{ev.org_level && <span className="text-subtle" title="Recorded for the organization, not for one person"> (organization)</span>}</TD>
                    <TD className="whitespace-nowrap text-muted">{SURFACE[ev.source] || (ev.source === 'backfill' ? 'From records' : ev.source)}{ev.path && <span className="font-mono text-xs ml-2">{ev.path}</span>}</TD>
                    <TD className="max-w-[24rem] truncate text-muted"><span title={detail(ev.props)}>{detail(ev.props) || '—'}</span></TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          )}
        </>
      )}
    </Section>
  );
}

export function AdminAnalytics() {
  usePageTitle('Analytics');
  const { staff } = useAuth();
  const [days, setDays] = useState<'1' | '7' | '30' | '90'>('30');
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!staff) return;
    let live = true;
    const tz = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
    const load = () => apiFetch<{ analytics: Report }>(`/staff/analytics?days=${days}&tz=${tz}`).then(r => { if (live) { setData(r.analytics); setError(null); } }).catch(err => live && setError(err.message));
    load();
    // The last 24 hours are watched as they happen (a launch day): read again every minute while the page is in view.
    const timer = days === '1' ? setInterval(() => { if (!document.hidden) load(); }, 60_000) : undefined;
    return () => { live = false; clearInterval(timer); };
  }, [staff, days]);

  if (!staff) return <NotFound />;
  const header = (
    <PageHeader title="Admin" meta="How people find Replayable, how far they get, and whether they come back. Your own team's accounts are left out."
      actions={<><AdminTabs /><Segmented value={days} onChange={setDays} options={[{ value: '1', label: '24 hours' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }]} /></>} />
  );
  if (!data) return <Page>{header}{error ? <Callout tone="danger" title="Could not load the numbers">{error}</Callout> : <p className="text-sm text-subtle">Loading…</p>}</Page>;

  const sum = (k: 'visitors' | 'people' | 'signups') => data.daily.reduce((a, d) => a + d[k], 0);
  const maxWeeks = Math.max(0, ...data.retention.map(r => r.weeks.length));
  const total = data.totals || { visitors: sum('visitors'), people: 0, signups: sum('signups') };
  const period = data.hourly ? '24 hours' : `${data.days} days`;
  const per = data.hourly ? 'hour' : 'day';

  return (
    <Page>
      {header}
      {error && <Callout tone="warning" className="mb-4">{error}</Callout>}

      <div className="grid gap-4 lg:grid-cols-2 mb-4">
        <Section title="Getting here" description={`From the product site to a new account, last ${period}. One visitor is one browser on one day.`}>
          <Funnel steps={data.acquisition} unit="visitor" />
        </Section>
        <Section title="Getting value" description={`Organizations that signed up in the last ${period}, and how far each has got since.`}>
          <Funnel steps={data.activation} unit="organization" />
        </Section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2 mb-4">
        <Section title={`Site visitors per ${per}`} description={<>{total.visitors} in {period}{data.hourly ? '' : ' (UTC)'}, counting one browser once a day · {total.signups} sign-up{total.signups === 1 ? '' : 's'}{data.hourly && <> · updated {formatClock(data.at)}, again every minute</>}</>}>
          <PerTime data={data} dataKey="visitors" name="Visitors" />
        </Section>
        <Section title={`People using the app per ${per}`} description={data.hourly ? `${total.people} signed-in ${total.people === 1 ? 'person' : 'people'} opened the web app or the desktop app in 24 hours` : 'Signed-in people who opened the web app or the desktop app (UTC)'}>
          <PerTime data={data} dataKey="people" name="People" />
        </Section>
      </div>

      <div className="mb-4"><CustomFunnel events={data.events} days={data.days} /></div>

      <Section className="mb-4" title="Do they come back?" description="Organizations by the week they signed up (last 8 weeks). Each cell: the share that did something in the product that many weeks later.">
        {data.retention.length === 0 ? <EmptyState title="No sign-ups in the last 8 weeks" /> : (
          <Table>
            <THead><tr><TH>Signed up, week of</TH><TH align="right">Organizations</TH>{Array.from({ length: maxWeeks }, (_, i) => <TH key={i} align="center">{i === 0 ? 'Same week' : `+${i} wk`}</TH>)}</tr></THead>
            <tbody>
              {data.retention.map(r => (
                <TR key={r.week}>
                  <TD className="whitespace-nowrap">{shortDay(r.week)}</TD>
                  <TD align="right" className="tabular-nums">{r.size}</TD>
                  {Array.from({ length: maxWeeks }, (_, i) => {
                    if (i >= r.weeks.length) return <TD key={i} />;
                    const share = r.size ? r.weeks[i] / r.size : 0;
                    return <TD key={i} align="center" className="tabular-nums p-0"><span className="block mx-0.5 my-0.5 px-2 py-1 rounded-sm" title={`${r.weeks[i]} of ${r.size}`} style={{ background: `color-mix(in srgb, var(--color-brand-500) ${Math.round(share * 55)}%, transparent)` }}>{pct(share)}</span></TD>;
                  })}
                </TR>
              ))}
            </tbody>
          </Table>
        )}
      </Section>

      <div className="grid gap-4 lg:grid-cols-3 mb-4">
        <Section title="Where visitors come from" description="The site that linked to this dashboard"><SimpleList rows={data.sources.referrers} unit="visitors" /></Section>
        <Section title="Campaigns" description="Links tagged with utm_source">{data.sources.campaigns.length ? <SimpleList rows={data.sources.campaigns} unit="visitors" /> : <p className="text-sm text-subtle">No tagged links were used. Add <span className="font-mono text-xs">?utm_source=newsletter</span> to a link you share to see it here.</p>}</Section>
        <Section title="Which part of Replayable" description="Recorded actions by surface"><SimpleList rows={data.sources.surfaces.map(s => ({ ...s, label: SURFACE[s.label] || s.label }))} unit="actions" /></Section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2 mb-4">
        <Section title="Most used pages in the app">
          {data.pages.app.length === 0 ? <p className="text-sm text-subtle">Nothing yet.</p> : (
            <Table><THead><tr><TH>Page</TH><TH align="right">Views</TH><TH align="right">People</TH></tr></THead>
              <tbody>{data.pages.app.map(p => <TR key={p.path}><TD mono>{p.path}</TD><TD align="right" className="tabular-nums">{p.views}</TD><TD align="right" className="tabular-nums">{p.people}</TD></TR>)}</tbody></Table>
          )}
        </Section>
        <Section title="Most read pages on the site">
          {data.pages.site.length === 0 ? <p className="text-sm text-subtle">Nothing yet.</p> : (
            <Table><THead><tr><TH>Page</TH><TH align="right">Views</TH><TH align="right">Visitors</TH></tr></THead>
              <tbody>{data.pages.site.map(p => <TR key={p.path}><TD mono>{p.path}</TD><TD align="right" className="tabular-nums">{p.views}</TD><TD align="right" className="tabular-nums">{p.people}</TD></TR>)}</tbody></Table>
          )}
        </Section>
      </div>

      <Section className="mb-4" title="Where people struggle" description="Errors people saw and controls pressed repeatedly because nothing seemed to happen.">
        {data.trouble.length === 0 ? <EmptyState title="Nothing recorded in this period" /> : (
          <Table>
            <THead><tr><TH>Kind</TH><TH>What</TH><TH>Page</TH><TH align="right">Times</TH><TH align="right">People</TH><TH>Last seen</TH></tr></THead>
            <tbody>
              {data.trouble.map((t, i) => (
                <TR key={i}>
                  <TD className="whitespace-nowrap"><Badge tone={t.name === 'error' ? 'danger' : 'warning'}>{TROUBLE[t.name] || t.name}</Badge></TD>
                  <TD className="max-w-[22rem] truncate"><span title={t.what}>{t.what || '—'}</span></TD>
                  <TD mono className="whitespace-nowrap">{t.path || '—'}</TD>
                  <TD align="right" className="tabular-nums">{t.n}</TD>
                  <TD align="right" className="tabular-nums">{t.people}</TD>
                  <TD className="whitespace-nowrap"><DateTime value={t.last_at} /></TD>
                </TR>
              ))}
            </tbody>
          </Table>
        )}
      </Section>

      <div className="grid gap-4 lg:grid-cols-3 mb-4">
        <Section title="Browsers"><SimpleList rows={data.devices.browsers} unit="people" /></Section>
        <Section title="Systems"><SimpleList rows={data.devices.systems} unit="people" /></Section>
        <Section title="Screen sizes"><SimpleList rows={data.devices.screens.map(s => ({ ...s, label: SCREEN[s.label] || s.label }))} unit="people" /></Section>
      </div>

      <Section className="mb-4" title="Everything recorded" description={`Each kind of action in the last ${period}, most frequent first`}>
        {data.events.length === 0 ? <EmptyState title="Nothing yet" /> : (
          <Table><THead><tr><TH>Action</TH><TH align="right">Times</TH><TH align="right">People or organizations</TH></tr></THead>
            <tbody>{data.events.map(e => <TR key={e.name}><TD>{e.label}</TD><TD align="right" className="tabular-nums">{e.n}</TD><TD align="right" className="tabular-nums">{e.actors}</TD></TR>)}</tbody></Table>
        )}
      </Section>

      <PersonStory />
    </Page>
  );
}
