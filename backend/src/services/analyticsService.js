// Product analytics: writing events and the reports the admin page shows. Rules (what may be
// stored, visitor ids, funnel maths) are in lib/analytics.js. Writing never throws and never
// delays a request: analytics must not be able to break the product.
import { query } from '../db/connection.js';
import { visitorId, uaInfo, isBot, cleanProps, computeFunnel, EVENT_LABELS } from '../lib/analytics.js';
import { staffEmails } from '../lib/staff.js';

export const deps = { query: (...a) => query(...a) };
export const KEEP_DAYS = 400;

const COLS = ['source', 'name', 'visitor_id', 'user_id', 'org_id', 'path', 'referrer', 'utm_source', 'utm_medium', 'utm_campaign', 'browser', 'os', 'screen', 'props'];

export async function record(events) {
  if (!events.length) return 0;
  const values = [], params = [];
  for (const e of events) {
    const row = COLS.map(c => (c === 'props' ? JSON.stringify(e.props || {}) : e[c] ?? null));
    values.push(`(${row.map((_, i) => `$${params.length + i + 1}`).join(', ')})`);
    params.push(...row);
  }
  await deps.query(`INSERT INTO analytics_events (${COLS.join(', ')}) VALUES ${values.join(', ')}`, params);
  return events.length;
}

// Who is asking, as far as analytics may know: a daily visitor id and the browser family.
export function requestContext(req) {
  const ua = req.headers?.['user-agent'] || '';
  return { visitor_id: isBot(ua) ? null : visitorId(req.ip, ua), ...uaInfo(ua), bot: isBot(ua) };
}

// A step of the journey seen by the server. Fire and forget.
export function track({ name, source = 'server', userId = null, orgId = null, props = {}, req = null }) {
  const ctx = req ? requestContext(req) : {};
  return record([{ source, name, user_id: userId, org_id: orgId, props: cleanProps(props), visitor_id: ctx.visitor_id || null, browser: ctx.browser || null, os: ctx.os || null }])
    .catch(err => { console.error('[analytics] track failed:', err.message); return 0; });
}

export async function sweep() {
  const { rowCount } = await deps.query(`DELETE FROM analytics_events WHERE occurred_at < NOW() - make_interval(days => $1)`, [KEEP_DAYS]);
  return rowCount;
}

// ---------- reports ----------
const rows = (sql, params) => deps.query(sql, params).then(r => r.rows);
const clampDays = (d) => Math.min(365, Math.max(1, Number.parseInt(d, 10) || 30));

// The team's own clicking around is not customer behaviour: staff accounts and the
// organizations they own are left out of every report.
async function staffScope() {
  const emails = staffEmails();
  const added = await rows(`SELECT email FROM staff_members`).catch(() => []);
  const all = [...new Set([...emails, ...added.map(r => r.email)])];
  if (!all.length) return { users: [], orgs: [] };
  const users = (await rows(`SELECT id FROM users WHERE LOWER(email) = ANY($1)`, [all])).map(r => r.id);
  const orgs = users.length ? (await rows(`SELECT org_id FROM memberships WHERE user_id = ANY($1) AND role = 'owner'`, [users])).map(r => r.org_id) : [];
  return { users, orgs };
}
// SQL fragment + params that drop staff rows; `n` is the first free parameter number.
const NOT_STAFF = (n, alias = 'e') => `(${alias}.user_id IS NULL OR NOT (${alias}.user_id = ANY($${n}::uuid[]))) AND (${alias}.org_id IS NULL OR NOT (${alias}.org_id = ANY($${n + 1}::uuid[])))`;

export const ACTIVATION_STEPS = [
  { key: 'signed_up', label: 'Signed up', names: ['signed_up'] },
  { key: 'email_confirmed', label: 'Confirmed their email', names: ['email_confirmed'] },
  { key: 'recording_started', label: 'Recorded a first test', names: ['recording_started'] },
  { key: 'check_added', label: 'Added a check', names: ['check_added'] },
  { key: 'run_started', label: 'Ran a test', names: ['run_started', 'batch_started'] },
  { key: 'run_passed', label: 'Had a run pass', names: ['run_passed'] },
  { key: 'teammate_invited', label: 'Invited a teammate', names: ['teammate_invited'] },
];
export const ACQUISITION_STEPS = [
  { key: 'visit', label: 'Visited the site', names: ['site_view'] },
  { key: 'cta', label: 'Clicked Start free or Sign in', names: ['site_cta'] },
  { key: 'app', label: 'Opened the sign-in page', names: ['app_view'] },
  { key: 'signed_up', label: 'Signed up', names: ['signed_up'] },
];

// How many minutes the reader's hours are off the hours of UTC: 30 in India, 45 in Nepal, 0 in
// most places. Worked out here and not by Postgres: Chrome calls India "Asia/Calcutta", an old
// name the database does not know. A zone nobody knows is UTC.
export function minutesOffHour(tz, now = new Date()) {
  try {
    const there = Number(new Intl.DateTimeFormat('en', { timeZone: String(tz || 'UTC'), minute: 'numeric' }).format(now));
    return (there - now.getUTCMinutes() + 60) % 60;
  } catch { return 0; }
}

// The last 24 hours, one row an hour, hours starting on the hour where the reader is. The
// first and the last hour are partial, so the rows cover exactly the same time as the rest of
// the page. Somebody seen in three hours is in three rows: `totals` counts them once.
async function lastDay(staff, tz) {
  const P = [staff.users, staff.orgs];
  const COUNTS = `COUNT(DISTINCT e.visitor_id) FILTER (WHERE e.source = 'site')::int AS visitors,
                  COUNT(DISTINCT e.user_id) FILTER (WHERE e.source IN ('app', 'desktop'))::int AS people,
                  COUNT(*) FILTER (WHERE e.name = 'signed_up')::int AS signups`;
  const [hourly, [totals]] = await Promise.all([
    rows(`SELECT g.hour AS at, ${COUNTS}
          FROM generate_series(date_trunc('hour', NOW() - interval '24 hours' + $3::int * interval '1 minute') - $3::int * interval '1 minute', NOW(), interval '1 hour') AS g(hour)
          LEFT JOIN analytics_events e ON e.occurred_at >= g.hour AND e.occurred_at < g.hour + interval '1 hour'
                                      AND e.occurred_at > NOW() - interval '24 hours' AND ${NOT_STAFF(1)}
          GROUP BY g.hour ORDER BY g.hour`, [...P, minutesOffHour(tz)]),
    rows(`SELECT ${COUNTS} FROM analytics_events e WHERE e.occurred_at > NOW() - interval '24 hours' AND ${NOT_STAFF(1)}`, P),
  ]);
  return { hourly: hourly.map(h => ({ ...h, at: new Date(h.at).toISOString() })), totals };
}

const withSteps = (steps, result) => steps.map((s, i) => ({ key: s.key, label: s.label, ...result[i] }));

export async function report({ days, tz } = {}) {
  const d = clampDays(days);
  const staff = await staffScope();
  const P = [d, staff.users, staff.orgs];           // $1 days, $2 staff users, $3 staff orgs
  const W = `e.occurred_at > NOW() - make_interval(days => $1) AND ${NOT_STAFF(2)}`;
  const [daily, pagesApp, pagesSite, names, referrers, campaigns, browsers, systems, screens, trouble, acq, actOrgs, cohorts, sourcesOfUse, day] = await Promise.all([
    rows(`SELECT to_char(g.day, 'YYYY-MM-DD') AS day,
                 COUNT(DISTINCT e.visitor_id) FILTER (WHERE e.source = 'site')::int AS visitors,
                 COUNT(DISTINCT e.user_id) FILTER (WHERE e.source IN ('app', 'desktop'))::int AS people,
                 COUNT(DISTINCT e.org_id) FILTER (WHERE e.source <> 'site')::int AS orgs,
                 COUNT(*) FILTER (WHERE e.name = 'signed_up')::int AS signups
          FROM generate_series((NOW() AT TIME ZONE 'UTC')::date - ($1::int - 1), (NOW() AT TIME ZONE 'UTC')::date, interval '1 day') AS g(day)
          LEFT JOIN analytics_events e ON (e.occurred_at AT TIME ZONE 'UTC')::date = g.day::date AND ${NOT_STAFF(2)}
          GROUP BY g.day ORDER BY g.day`, P),
    rows(`SELECT e.path, COUNT(*)::int AS views, COUNT(DISTINCT e.user_id)::int AS people FROM analytics_events e
          WHERE ${W} AND e.name = 'page_view' AND e.source IN ('app', 'desktop') AND e.path IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 15`, P),
    rows(`SELECT e.path, COUNT(*)::int AS views, COUNT(DISTINCT e.visitor_id)::int AS people FROM analytics_events e
          WHERE ${W} AND e.name = 'page_view' AND e.source = 'site' AND e.path IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 15`, P),
    rows(`SELECT e.name, COUNT(*)::int AS n, COUNT(DISTINCT COALESCE(e.user_id::text, e.org_id::text, e.visitor_id))::int AS actors FROM analytics_events e
          WHERE ${W} GROUP BY 1 ORDER BY 2 DESC LIMIT 60`, P),
    rows(`SELECT COALESCE(e.referrer, 'Direct or unknown') AS label, COUNT(DISTINCT e.visitor_id)::int AS visitors FROM analytics_events e
          WHERE ${W} AND e.source = 'site' AND e.name = 'page_view' GROUP BY 1 ORDER BY 2 DESC LIMIT 12`, P),
    rows(`SELECT e.utm_source || COALESCE(' / ' || e.utm_campaign, '') AS label, COUNT(DISTINCT e.visitor_id)::int AS visitors FROM analytics_events e
          WHERE ${W} AND e.utm_source IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 12`, P),
    rows(`SELECT COALESCE(e.browser, 'Other') AS label, COUNT(DISTINCT COALESCE(e.user_id::text, e.visitor_id))::int AS people FROM analytics_events e
          WHERE ${W} AND e.name = 'page_view' GROUP BY 1 ORDER BY 2 DESC LIMIT 8`, P),
    rows(`SELECT COALESCE(e.os, 'Other') AS label, COUNT(DISTINCT COALESCE(e.user_id::text, e.visitor_id))::int AS people FROM analytics_events e
          WHERE ${W} AND e.name = 'page_view' GROUP BY 1 ORDER BY 2 DESC LIMIT 8`, P),
    rows(`SELECT e.screen AS label, COUNT(DISTINCT COALESCE(e.user_id::text, e.visitor_id))::int AS people FROM analytics_events e
          WHERE ${W} AND e.name = 'page_view' AND e.screen IS NOT NULL GROUP BY 1 ORDER BY 2 DESC`, P),
    rows(`SELECT e.name, e.source, e.path, COALESCE(e.props->>'label', NULLIF(e.props->>'feature', ''), e.props->>'message', e.props->>'code', '') AS what, COUNT(*)::int AS n,
                 COUNT(DISTINCT COALESCE(e.user_id::text, e.visitor_id))::int AS people, MAX(e.occurred_at) AS last_at
          FROM analytics_events e WHERE ${W} AND e.name IN ('error', 'rage_click', 'plan_limit_hit') GROUP BY 1, 2, 3, 4 ORDER BY 5 DESC LIMIT 25`, P),
    // Getting here: one visitor on one day. Step names are folded into four.
    rows(`SELECT e.visitor_id AS actor, e.occurred_at AS at,
                 CASE WHEN e.name = 'signed_up' THEN 'signed_up' WHEN e.source = 'site' AND e.name = 'cta_click' AND e.props->>'to' IN ('start', 'signin') THEN 'site_cta'
                      WHEN e.source = 'site' AND e.name = 'page_view' THEN 'site_view' WHEN e.source = 'app' AND e.name = 'page_view' THEN 'app_view' END AS name
          FROM analytics_events e WHERE ${W} AND e.visitor_id IS NOT NULL
            AND (e.name = 'signed_up' OR (e.source = 'site' AND e.name IN ('page_view', 'cta_click')) OR (e.source = 'app' AND e.name = 'page_view' AND e.user_id IS NULL))
          ORDER BY e.occurred_at LIMIT 300000`, P),
    // Getting value: organizations that signed up in the period, and everything they did since.
    rows(`SELECT e.org_id AS actor, e.occurred_at AS at,
                 CASE WHEN e.name = 'plan_changed' THEN (CASE WHEN e.props->>'plan' IN ('pro', 'enterprise') THEN 'plan_upgraded' ELSE 'plan_other' END) ELSE e.name END AS name
          FROM analytics_events e
          WHERE e.org_id IN (SELECT s.org_id FROM analytics_events s WHERE s.name = 'signed_up' AND s.org_id IS NOT NULL AND s.occurred_at > NOW() - make_interval(days => $1))
            AND NOT (e.org_id = ANY($3::uuid[])) AND ($2::uuid[] IS NOT NULL)
            AND e.name = ANY($4) ORDER BY e.occurred_at LIMIT 300000`, [...P, [...ACTIVATION_STEPS.flatMap(s => s.names), 'plan_changed']]),
    // Coming back: organizations by the week they signed up, and the weeks they were active in.
    rows(`WITH born AS (SELECT e.org_id, date_trunc('week', MIN(e.occurred_at)) AS week FROM analytics_events e
                        WHERE e.name = 'signed_up' AND e.org_id IS NOT NULL AND NOT (e.org_id = ANY($1::uuid[])) GROUP BY 1
                        HAVING MIN(e.occurred_at) > NOW() - interval '8 weeks'),
               active AS (SELECT DISTINCT e.org_id, date_trunc('week', e.occurred_at) AS week FROM analytics_events e
                          WHERE e.org_id IS NOT NULL AND e.occurred_at > NOW() - interval '9 weeks'
                            AND e.name NOT IN ('signed_up', 'email_confirmed', 'signed_in', 'run_passed', 'run_failed'))
          SELECT to_char(b.week, 'YYYY-MM-DD') AS week, COUNT(DISTINCT b.org_id)::int AS size,
                 (EXTRACT(EPOCH FROM (a.week - b.week)) / 604800)::int AS n, COUNT(DISTINCT a.org_id)::int AS active
          FROM born b LEFT JOIN active a ON a.org_id = b.org_id AND a.week >= b.week GROUP BY b.week, a.week ORDER BY b.week, a.week`, [staff.orgs]),
    rows(`SELECT e.source AS label, COUNT(*)::int AS n FROM analytics_events e WHERE ${W} AND e.source <> 'backfill' GROUP BY 1 ORDER BY 2 DESC`, P),
    d === 1 ? lastDay(staff, tz) : null,
  ]);

  const toMs = (list) => list.map(r => ({ actor: r.actor, name: r.name, at: new Date(r.at).getTime() }));
  const cohortMap = new Map();
  for (const c of cohorts) {
    const row = cohortMap.get(c.week) || { week: c.week, size: 0, weeks: [] };
    if (c.n != null) row.weeks[c.n] = c.active;
    cohortMap.set(c.week, row);
  }
  const sizes = await rows(`SELECT to_char(date_trunc('week', MIN(e.occurred_at)), 'YYYY-MM-DD') AS week, e.org_id FROM analytics_events e
                            WHERE e.name = 'signed_up' AND e.org_id IS NOT NULL AND NOT (e.org_id = ANY($1::uuid[])) GROUP BY e.org_id
                            HAVING MIN(e.occurred_at) > NOW() - interval '8 weeks'`, [staff.orgs]);
  for (const s of sizes) { const row = cohortMap.get(s.week) || { week: s.week, size: 0, weeks: [] }; row.size += 1; cohortMap.set(s.week, row); }

  return {
    at: new Date().toISOString(), days: d,
    daily, ...day,
    acquisition: withSteps(ACQUISITION_STEPS, computeFunnel(toMs(acq), ACQUISITION_STEPS.map(s => s.names))),
    activation: withSteps(ACTIVATION_STEPS, computeFunnel(toMs(actOrgs), ACTIVATION_STEPS.map(s => s.names))),
    retention: [...cohortMap.values()].sort((a, b) => a.week.localeCompare(b.week)).map(r => ({ ...r, weeks: Array.from({ length: r.weeks.length }, (_, i) => r.weeks[i] || 0) })),
    pages: { app: pagesApp, site: pagesSite },
    events: names.map(n => ({ ...n, label: EVENT_LABELS[n.name] || n.name })),
    sources: { referrers, campaigns, surfaces: sourcesOfUse },
    devices: { browsers, systems, screens },
    trouble,
  };
}

// Any ordered list of events, counted per person (signed-in person, else visitor) or per organization.
export async function customFunnel({ steps, days, actor = 'person' }) {
  const list = (Array.isArray(steps) ? steps : []).filter(s => typeof s === 'string' && /^[a-z][a-z0-9_]{1,39}$/.test(s)).slice(0, 8);
  if (list.length < 2) throw Object.assign(new Error('Pick at least two steps'), { code: 'BAD_INPUT' });
  const staff = await staffScope();
  const who = actor === 'org' ? 'e.org_id::text' : 'COALESCE(e.user_id::text, e.visitor_id)';
  const data = await rows(`SELECT ${who} AS actor, e.name, e.occurred_at AS at FROM analytics_events e
                           WHERE e.occurred_at > NOW() - make_interval(days => $1) AND ${NOT_STAFF(2)} AND e.name = ANY($4) AND ${who} IS NOT NULL
                           ORDER BY e.occurred_at LIMIT 300000`, [clampDays(days), staff.users, staff.orgs, list]);
  const result = computeFunnel(data.map(r => ({ actor: r.actor, name: r.name, at: new Date(r.at).getTime() })), list);
  return list.map((name, i) => ({ key: `${i}:${name}`, label: EVENT_LABELS[name] || name, ...result[i] }));
}

// One person's story: who they are, their organizations, and what they did, newest first.
export async function personTimeline(email) {
  const e = String(email || '').trim().toLowerCase();
  if (!e) return null;
  const [user] = await rows(`SELECT id, email, name, created_at, last_login_at, email_verified_at IS NOT NULL AS verified FROM users WHERE LOWER(email) = $1`, [e]);
  if (!user) return null;
  const orgs = await rows(`SELECT o.id, o.name, m.role FROM memberships m JOIN organizations o ON o.id = m.org_id WHERE m.user_id = $1 ORDER BY m.created_at`, [user.id]);
  const events = await rows(
    `SELECT e.id, e.occurred_at, e.source, e.name, e.path, e.props, e.browser, e.os, (e.user_id IS NULL) AS org_level
     FROM analytics_events e WHERE e.user_id = $1 OR (e.user_id IS NULL AND e.org_id = ANY($2::uuid[]))
     ORDER BY e.occurred_at DESC LIMIT 300`, [user.id, orgs.map(o => o.id)]);
  return { user, orgs, events: events.map(ev => ({ ...ev, label: EVENT_LABELS[ev.name] || ev.name })) };
}
