// Jira, as one person sees it: their sign-in at Atlassian, their tokens, what they search and
// the names of the issues tests are linked to. The pure rules are in lib/jira.js, the routes in
// routes/jira.js.
//
// What must never happen, and what prevents it:
//  1. A sign-in finished by somebody else. The state is kept as a hash beside the person and the
//     workspace that started it; the one who brings it back must be the same, signed in.
//  2. A person seeing a project through somebody else's connection. Every call uses the asker's
//     own row; nothing read from Jira is kept in the database, and what is kept in memory for
//     some minutes belongs to that row and that pair of tokens.
//  3. A connection that outlives a membership. The row hangs on the membership in the database.
//  4. An address from outside being called. There are two, below; the site's id is a UUID
//     Atlassian gave us, the paths are ours, and a redirect is an error.
//  5. One person, workspace or site using up what Atlassian allows all of them (`take`), or Jira's
//     part holding what the rest of the product needs (`gate`, the time limits).
import crypto from 'crypto';
import { query, withTransaction } from '../db/connection.js';
import { encrypt, decrypt } from '../lib/crypto.js';
import { logger } from '../lib/log.js';
import { authorizeUrl, FIELDS, isIssueKey, itemOf, keysOf, linkedTo, saysOver, searchJql, sitesOf } from '../lib/jira.js';

export const STATE_SECONDS = 15 * 60;
const REFRESH_LEASE_SECONDS = 30, MOST_BYTES = 3_000_000, KEEP_MS = 5 * 60_000, MOST_KEPT = 5_000;
/** Points an hour (Atlassian: 65,000 for all customers together; a read is 1, and 1 for each issue). */
export const LIMITS = { person: 1_000, lines: 1_000, bugs: 600, workspace: 3_000, site: 6_000, everybody: 50_000 };
export const TIMES = { answer: 10_000, lock: 1_000, pause: 10_000 };
const EVERYBODY = '00000000-0000-0000-0000-000000000000';

const fail = (status, code, message, more = {}) => Object.assign(new Error(message), { status, code, ...more });
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const gone = () => fail(409, 'JIRA_NOT_CONNECTED', 'You are not connected to Jira. Connect it under Settings.');
const ended = () => fail(409, 'JIRA_ENDED', 'Your Jira connection has ended. Connect again under Settings.');
const down = () => fail(502, 'JIRA_DOWN', 'Jira does not answer at the moment. Try again in a minute.');

// Fixed addresses. Others only on a developer's own computer, for the tests.
let servers = { auth: 'https://auth.atlassian.com', api: 'https://api.atlassian.com' };
export function useServers(s) {
  if (process.env.NODE_ENV === 'production') throw new Error('not in production');
  for (const u of [s.auth, s.api]) if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(u)) throw new Error('only an address of this computer');
  servers = { auth: s.auth, api: s.api };
}
if (process.env.JIRA_TEST_SERVER && process.env.NODE_ENV !== 'production') useServers({ auth: process.env.JIRA_TEST_SERVER, api: process.env.JIRA_TEST_SERVER });

const app = () => ({ id: (process.env.JIRA_CLIENT_ID || '').trim(), secret: (process.env.JIRA_CLIENT_SECRET || '').trim() });
/** Without the two values of our Atlassian app there is no Jira here, and no page says there is. */
export const available = () => !!(app().id && app().secret);
/** Jira is there in every workspace once the server has its Atlassian app (JIRA_CLIENT_ID, JIRA_CLIENT_SECRET). */
export async function availableTo(orgId) {
  return available() && !!orgId;
}
const off = () => fail(404, 'JIRA_OFF', 'Jira is not available here.');
const redirectUri = () => `${(process.env.DASHBOARD_URL || 'http://localhost:3000').replace(/\/+$/, '')}/jira/connected`;

// ── Asking Atlassian ─────────────────────────────────────────────────────────
// Nothing of an answer or a request is ever logged: both hold tokens or a customer's words.
async function ask(url, { method = 'GET', token = null, body = null, form = null } = {}) {
  const abort = new AbortController();
  // The time limit is waited for beside every read: an abort alone does not reach a body that is
  // being read once the collector has run (seen with Node 20 and 22).
  let timer; const late = new Promise((_, no) => { timer = setTimeout(() => { no(down()); abort.abort(); }, TIMES.answer); }); late.catch(() => {});
  const within = (p) => { p.catch?.(() => {}); return Promise.race([p, late]); };
  let reader = null;
  try {
    // `form`: a file sent as Jira takes one (multipart, with the header Jira asks for, or it refuses it).
    const res = await within(fetch(url, { method, redirect: 'error', signal: abort.signal, headers: { Accept: 'application/json', ...(body && !form ? { 'Content-Type': 'application/json' } : {}), ...(form ? { 'X-Atlassian-Token': 'no-check' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: form || (body ? JSON.stringify(body) : undefined) }));
    const parts = []; let size = 0;
    reader = res.body?.getReader() ?? null;
    for (let r; reader && !(r = await within(reader.read())).done;) { size += r.value.length; if (size > MOST_BYTES) throw down(); parts.push(r.value); }
    reader = null;
    let data = null; try { data = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { /* not JSON: nothing to read */ }
    return { status: res.status, data, retryAfter: Number(res.headers.get('retry-after')) || null };
  } catch (err) {
    abort.abort(); reader?.cancel().catch(() => {});
    throw err.code === 'JIRA_DOWN' ? err : down();
  } finally { clearTimeout(timer); }
}

// Counting the points takes a connection of the database: never more than a few of the pool's,
// and not for long, whatever holds the rows.
let busy = 0; const waiting = [];
async function gate(fn) {
  if (busy >= 3) { if (waiting.length >= 200) throw down(); await new Promise(r => waiting.push(r)); } else busy += 1;
  try { return await fn(); } finally { const next = waiting.shift(); if (next) next(); else busy -= 1; }
}
// The shares in one order, the one all have in common last: it is held the shortest, and two that
// take at once never wait for each other in a ring.
// What is written by itself (the lines on stories) has a share of its own inside the workspace's, a
// third of it: the person it is written as, and everybody else, keep the rest for their own asking.
// What is done by itself has shares of its own: the lines on stories, and the reading of bugs' state.
const autoShare = (name, orgId) => { const h = crypto.createHash('sha256').update(`${name}:${orgId}`).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`; };
const linesShare = (orgId) => autoShare('lines', orgId), bugsShare = (orgId) => autoShare('bugs', orgId);
const sharesOf = ({ userId, orgId, siteId, automatic = false }) => [automatic ? [automatic === 'bugs' ? 'bugs' : 'lines', autoShare(automatic === 'bugs' ? 'bugs' : 'lines', orgId)] : ['person', userId], ['workspace', orgId], ['site', siteId], ['everybody', EVERYBODY]];
const OVER = {
  person: 'You have asked Jira a lot in the last hour.', lines: 'The lines on stories have asked Jira a lot in the last hour.', bugs: 'Reading the state of bugs has asked Jira a lot in the last hour.', workspace: 'This workspace has asked Jira a lot in the last hour.', site: 'This Jira site was asked a lot in the last hour.',
  everybody: 'Replayable has asked Jira a lot in the last hour, for all its customers together.',
};
const locked = (c) => c.query(`SET LOCAL lock_timeout = ${Number(TIMES.lock)}`);
/** What a call can cost at most is taken before it, from every share or from none. → the hour it was taken in */
async function take(who, points) {
  let over = null, hour = null;
  try {
    await gate(() => withTransaction(async (c) => {
      await locked(c);
      hour = (await c.query("SELECT date_trunc('hour', NOW()) AS hour")).rows[0].hour;
      for (const [name, share] of sharesOf(who)) {
        const { rowCount } = await c.query(
          `INSERT INTO jira_points (share, hour, points) SELECT $1, $4, $2 WHERE $2 <= $3::int
           ON CONFLICT (share, hour) DO UPDATE SET points = jira_points.points + $2 WHERE jira_points.points + $2 <= $3`, [share, points, LIMITS[name], hour]);
        if (!rowCount) { over = name; throw new Error('over'); }
      }
    }));
  } catch (err) { if (!over) throw err.code === '55P03' ? down() : err; }
  if (over) throw fail(429, 'JIRA_LIMIT', `${OVER[over]} It works again at the next full hour.`);
  return hour;
}
/** What it did not cost goes back. If that fails, the shares were a little too careful this hour. */
async function giveBack(who, points, hour) {
  if (points <= 0) return;
  await gate(() => withTransaction(async (c) => {
    await locked(c);
    for (const [, share] of sharesOf(who)) await c.query('UPDATE jira_points SET points = GREATEST(points - $2, 0) WHERE share = $1 AND hour = $3', [share, points, hour]);
  })).catch(() => {});
}
// One person's many questions at once wait for nobody else's: at most this many each, in this process.
const MOST_AT_ONCE = 8, asking = new Map();
async function inTurn(userId, fn) {
  const n = asking.get(userId) || 0;
  if (n >= MOST_AT_ONCE) throw fail(429, 'JIRA_BUSY', 'You asked Jira many things at once. Try again in a moment.');
  asking.set(userId, n + 1);
  try { return await fn(); } finally { const m = (asking.get(userId) || 1) - 1; if (m > 0) asking.set(userId, m); else asking.delete(userId); }
}
// And the calls those questions make, however many each makes: at most 4 at a time for a person, the
// next ones wait their turn. So one person never holds more than a few of the places all share.
const CALLS_AT_ONCE = 4, calling = new Map();
async function calls(userId, fn) {
  let u = calling.get(userId);
  if (!u) calling.set(userId, u = { busy: 0, waiting: [] });
  if (u.busy >= CALLS_AT_ONCE) { if (u.waiting.length >= 40) throw fail(429, 'JIRA_BUSY', 'You asked Jira many things at once. Try again in a moment.'); await new Promise(r => u.waiting.push(r)); }
  else u.busy += 1;
  try { return await fn(); } finally { const next = u.waiting.shift(); if (next) next(); else if (--u.busy <= 0) calling.delete(userId); }
}
// Whoever asked us to wait (a site, or Atlassian's sign-in for one connection) is left alone until then.
const pauses = new Map();
const pause = (id, ms) => { const now = Date.now(); if (pauses.size > 500) for (const [k, t] of pauses) if (t < now) pauses.delete(k); if (pauses.size > 5_000) pauses.clear(); pauses.set(id, now + ms); };
const pausedFor = (id) => Math.max(0, (pauses.get(id) || 0) - Date.now());
const waitOf = (seconds) => Math.min(Math.max(seconds || 30, 1), 3600) * 1000;

// ── Tokens ───────────────────────────────────────────────────────────────────
async function tokenFrom(body) {
  const { id, secret } = app();
  const r = await ask(`${servers.auth}/oauth/token`, { method: 'POST', body: { ...body, client_id: id, client_secret: secret } });
  if (r.status === 200 && typeof r.data?.access_token === 'string' && typeof r.data?.refresh_token === 'string') {
    // Never counted as valid for less than our own margin: it would be renewed at every look.
    return { access: r.data.access_token, refresh: r.data.refresh_token, seconds: Math.min(Math.max(Number(r.data.expires_in) || 3600, 180), 86_400) };
  }
  if (saysOver(r.status, r.data)) throw fail(400, 'JIRA_REFUSED', 'Atlassian did not complete the sign-in. Start again.');
  // Our own mistake or theirs: said in the log by its number alone, and nobody's connection ends by it.
  logger.warn('atlassian did not give a token', { status: r.status, grant: body.grant_type });
  throw Object.assign(down(), { wait: r.status === 429 && r.retryAfter ? waitOf(r.retryAfter) : TIMES.pause });
}
const rowOf = async (orgId, userId) => (await query('SELECT *, access_expires_at > NOW() + interval \'60 seconds\' AS fresh FROM jira_connections WHERE org_id = $1 AND user_id = $2', [orgId, userId])).rows[0] || null;
const same = (a, b) => !!a && a.id === b.id && a.version === b.version;

// Each refresh ends the token before it: one process at a time does it, the others wait for what
// it brings. `not`: the row whose token Jira has just refused.
async function tokenOf(orgId, userId, not = null) {
  for (let i = 0, renewed = 0; i < 60; i++) {
    const row = await rowOf(orgId, userId);
    if (!row) throw gone();
    if (row.ended_at) throw ended();
    if (row.fresh && !same(not, row)) return { row, token: decrypt(row.access_enc) };
    if (pausedFor(row.id) || renewed >= 2) throw down();
    const { rowCount } = await query(
      `UPDATE jira_connections SET refreshing_until = NOW() + ($3 || ' seconds')::interval
        WHERE id = $1 AND version = $2 AND ended_at IS NULL AND (refreshing_until IS NULL OR refreshing_until < NOW())`, [row.id, row.version, String(REFRESH_LEASE_SECONDS)]);
    if (!rowCount) { await new Promise(r => setTimeout(r, 200)); continue; }
    renewed += 1;
    try {
      const t = await tokenFrom({ grant_type: 'refresh_token', refresh_token: decrypt(row.refresh_enc) });
      // Somebody disconnected or connected again meanwhile: then what came is not theirs any more.
      await query(
        `UPDATE jira_connections SET access_enc = $3, refresh_enc = $4, access_expires_at = NOW() + ($5 || ' seconds')::interval, version = version + 1, refreshing_until = NULL
          WHERE id = $1 AND version = $2`, [row.id, row.version, encrypt(t.access), encrypt(t.refresh), String(t.seconds)]);
    } catch (err) {
      const over = err.code === 'JIRA_REFUSED';
      if (!over) pause(row.id, err.wait || TIMES.pause);
      const { rowCount: mine } = await query(`UPDATE jira_connections SET refreshing_until = NULL${over ? ', ended_at = NOW()' : ''} WHERE id = $1 AND version = $2`, [row.id, row.version]);
      // Somebody else renewed it, or connected anew, while this one was on its way: look again.
      if (over && !mine) continue;
      if (over) { logger.info('jira connection ended', { orgId }); throw ended(); }
      throw err;
    }
  }
  throw down();
}

// One call of Jira as this person. `path` is ours; what is asked for goes into the body. `most`:
// the most it can cost; `cost(answer)`: what it did cost.
const call = (orgId, userId, how) => calls(how.automatic ? `auto:${orgId}` : userId, () => callOf(orgId, userId, how));
/** A call made by itself, as the person an admin named (services/jiraLinesService.js). */
export const callAutomatic = (orgId, userId, how) => call(orgId, userId, { ...how, automatic: how.share === 'bugs' ? 'bugs' : 'lines' });
/** A call for a person who is asking now. */
export const callFor = (orgId, userId, how) => inTurn(userId, () => call(orgId, userId, how));
async function callOf(orgId, userId, { method = 'GET', path, body = null, form = null, most = 1, cost = () => 1, automatic = false }) {
  if (!(await availableTo(orgId))) throw off();
  for (let tried = 0, not = null; ; tried++) {
    const { row, token } = await tokenOf(orgId, userId, not);
    const wait = pausedFor(row.cloud_id);
    if (wait) throw fail(429, 'JIRA_BUSY', `Jira asked us to wait. Try again in ${Math.ceil(wait / 1000)} seconds.`);
    const who = { userId, orgId, siteId: row.cloud_id, automatic }, hour = await take(who, most);
    let r;
    try { r = await ask(`${servers.api}/ex/jira/${row.cloud_id}${path}`, { method, token, body, form: typeof form === 'function' ? form() : form }); }
    catch (err) { await giveBack(who, most - 1, hour); throw err; }
    await giveBack(who, most - Math.min(Math.max(r.status === 200 ? cost(r.data) : 1, 1), most), hour);
    if (r.status === 401 && !tried) { not = row; continue; }
    if (r.status === 429) { pause(row.cloud_id, waitOf(r.retryAfter)); throw fail(429, 'JIRA_BUSY', 'Jira asked us to wait. Try again in a moment.'); }
    if (r.status >= 500) throw down();
    if (r.status === 401 || r.status === 403) throw fail(403, 'JIRA_FORBIDDEN', 'Jira does not let you do this. Your Jira admin can say why.');
    return { ...r, row };
  }
}

// ── Connecting ───────────────────────────────────────────────────────────────
const siteRow = async (orgId, c = { query }) => (await c.query('SELECT cloud_id, url, name FROM jira_sites WHERE org_id = $1', [orgId])).rows[0] || null;
const mayChoose = (role) => role === 'owner' || role === 'admin';

/** What the Settings page and the API say. Never a token, never who else is connected. */
export async function state(orgId, { userId = null, role = null } = {}) {
  if (!(await availableTo(orgId))) return { available: false, site: null, you: null, canChooseSite: false };
  const site = await siteRow(orgId), mine = userId ? await rowOf(orgId, userId) : null;
  return {
    available: true, site: site ? { url: site.url, name: site.name } : null,
    you: userId ? { connected: !!mine && !mine.ended_at, ended: !!mine?.ended_at, since: mine?.created_at ?? null } : null,
    canChooseSite: mayChoose(role),
  };
}

export async function begin(orgId, userId, role) {
  if (!(await availableTo(orgId))) throw off();
  if (!(await siteRow(orgId)) && !mayChoose(role)) throw fail(403, 'JIRA_ASK_ADMIN', 'An owner or admin of this workspace connects Jira first.');
  const value = crypto.randomBytes(32).toString('base64url');
  await sweep();
  await query(`INSERT INTO jira_attempts (state_hash, org_id, user_id, expires_at) VALUES ($1, $2, $3, NOW() + ($4 || ' seconds')::interval)`, [sha(value), orgId, userId, String(STATE_SECONDS)]);
  return { url: authorizeUrl(servers.auth, { clientId: app().id, redirectUri: redirectUri(), state: value }) };
}

/** What nobody finished or chose goes, with the tokens it held; run hourly and at each sign-in. */
export async function sweep() {
  await query('DELETE FROM jira_attempts WHERE expires_at < NOW()');
  await query("DELETE FROM jira_points WHERE hour < NOW() - interval '2 days'");
}

const notThis = () => fail(400, 'JIRA_STATE', 'This sign-in was not started by you here, was already used, or took too long. Start again under Settings.');
// Asked first and spent after: what somebody else brings back uses nothing up.
async function attemptOf(orgId, userId, value) {
  const { rows: [a] } = await query('SELECT * FROM jira_attempts WHERE state_hash = $1', [sha(value)]);
  if (!a || a.user_id !== userId) throw notThis();
  if (a.org_id !== orgId) throw fail(409, 'JIRA_OTHER_WORKSPACE', 'You started this in another of your workspaces. Switch to it here, then connect again.');
  return a;
}

async function keep(orgId, userId, site, tokens) {
  return withTransaction(async (c) => {
    // What the person is now, not what they were before they went to Atlassian.
    const { rows: [m] } = await c.query('SELECT role FROM memberships WHERE org_id = $1 AND user_id = $2 FOR SHARE', [orgId, userId]);
    if (!m) throw notThis();
    if (mayChoose(m.role)) await c.query('INSERT INTO jira_sites (org_id, cloud_id, url, name, chosen_by) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (org_id) DO NOTHING', [orgId, site.id, site.url, site.name, userId]);
    const { rows: [now] } = await c.query('SELECT cloud_id, url, name FROM jira_sites WHERE org_id = $1 FOR UPDATE', [orgId]);
    if (!now) throw fail(403, 'JIRA_ASK_ADMIN', 'An owner or admin of this workspace connects Jira first.');
    if (now.cloud_id !== site.id) throw otherSite(now);
    // Atlassian names a site anew now and then: the one who connects brings its name of today.
    await c.query('UPDATE jira_sites SET url = $2, name = $3 WHERE org_id = $1', [orgId, site.url, site.name]);
    await c.query(
      `INSERT INTO jira_connections (org_id, user_id, cloud_id, access_enc, refresh_enc, access_expires_at) VALUES ($1, $2, $3, $4, $5, NOW() + ($6 || ' seconds')::interval)
       ON CONFLICT (org_id, user_id) DO UPDATE SET cloud_id = $3, access_enc = $4, refresh_enc = $5, access_expires_at = NOW() + ($6 || ' seconds')::interval,
         version = jira_connections.version + 1, refreshing_until = NULL, ended_at = NULL, created_at = NOW()`,
      [orgId, userId, site.id, encrypt(tokens.access), encrypt(tokens.refresh), String(tokens.seconds)]);
    // The lines on stories written as this person, stopped when their connection ended, go on.
    await c.query("UPDATE jira_sites SET lines_stopped = NULL, lines_due_at = NOW() WHERE org_id = $1 AND lines_by = $2 AND lines_stopped IN ('JIRA_ENDED', 'JIRA_NOT_CONNECTED')", [orgId, userId]);
    return { connected: true, site: { url: site.url, name: site.name } };
  });
}
const otherSite = (site) => fail(409, 'JIRA_OTHER_SITE', `This workspace uses ${site.name} (${site.url}). Connect again and choose that site at Atlassian.`);

/** The person is back from Atlassian → { connected, site } or { choose: [{ id, name, url }] } */
export async function finish(orgId, userId, role, { state: value, code, error } = {}) {
  if (!(await availableTo(orgId))) throw off();
  if (typeof value !== 'string' || !value || value.length > 200) throw notThis();
  await attemptOf(orgId, userId, value);
  const { rowCount } = await query('UPDATE jira_attempts SET used_at = NOW() WHERE state_hash = $1 AND user_id = $2 AND org_id = $3 AND used_at IS NULL AND expires_at > NOW()', [sha(value), userId, orgId]);
  if (!rowCount) throw notThis();
  if (error || typeof code !== 'string' || !code || code.length > 4000) throw fail(400, 'JIRA_DENIED', 'Nothing was connected: Atlassian did not get your agreement.');
  const tokens = await tokenFrom({ grant_type: 'authorization_code', code, redirect_uri: redirectUri() });
  const r = await ask(`${servers.api}/oauth/token/accessible-resources`, { token: tokens.access });
  if (r.status !== 200) throw down();
  const sites = sitesOf(r.data), site = await siteRow(orgId);
  if (!sites.length) throw fail(409, 'JIRA_NO_SITE', 'Atlassian named no Jira site that Replayable may read. Your Jira admin may have to allow the app.');
  if (site) { const same = sites.find(s => s.id === site.cloud_id); if (!same) throw otherSite(site); return keep(orgId, userId, same, tokens); }
  if (!mayChoose(role)) throw fail(403, 'JIRA_ASK_ADMIN', 'An owner or admin of this workspace connects Jira first.');
  if (sites.length === 1) return keep(orgId, userId, sites[0], tokens);
  await query('UPDATE jira_attempts SET choose_enc = $2 WHERE state_hash = $1', [sha(value), encrypt(JSON.stringify({ tokens, sites }))]);
  return { choose: sites };
}

/** One of several sites. Once, by the same person, while the attempt lives. */
export async function choose(orgId, userId, role, { state: value, siteId } = {}) {
  if (!(await availableTo(orgId))) throw off();
  if (typeof value !== 'string' || !value) throw notThis();
  await attemptOf(orgId, userId, value);
  const { rows: [a] } = await query(
    `WITH old AS (SELECT state_hash, choose_enc FROM jira_attempts WHERE state_hash = $1 AND user_id = $2 AND org_id = $3 AND choose_enc IS NOT NULL AND expires_at > NOW() FOR UPDATE)
     UPDATE jira_attempts a SET choose_enc = NULL FROM old WHERE a.state_hash = old.state_hash RETURNING old.choose_enc`, [sha(value), userId, orgId]);
  if (!a) throw notThis();
  const { tokens, sites } = JSON.parse(decrypt(a.choose_enc)), site = sites.find(s => s.id === siteId);
  if (!site) throw fail(400, 'JIRA_NO_SITE', 'That site was not among those Atlassian named. Start again.');
  return keep(orgId, userId, site, tokens);
}

export async function disconnect(orgId, userId) {
  // A sign-in that is on its way ends as well.
  await query('DELETE FROM jira_attempts WHERE org_id = $1 AND user_id = $2', [orgId, userId]);
  const { rowCount } = await query('DELETE FROM jira_connections WHERE org_id = $1 AND user_id = $2', [orgId, userId]);
  return { removed: rowCount > 0 };
}
/** The site, and with it everybody's connection. */
export async function removeSite(orgId) {
  await query('DELETE FROM jira_attempts WHERE org_id = $1', [orgId]);
  const { rows: [s] } = await query('DELETE FROM jira_sites WHERE org_id = $1 RETURNING name', [orgId]);
  return { removed: !!s, name: s?.name ?? null };
}

// ── Reading ──────────────────────────────────────────────────────────────────
// What one person read, for some minutes, in this process only. It hangs on their connection and
// the version of its tokens: connecting again, or another site, starts with nothing. The oldest go
// first when there are many, whoever's they are.
const kept = new Map();
const nameOf = (row, k) => `${row.id}:${row.version}:${k}`;
function had(row, k) {
  const e = kept.get(nameOf(row, k));
  return e && e.at > Date.now() - KEEP_MS ? e.item : null;
}
function remember(row, k, item) {
  const n = nameOf(row, k); kept.delete(n); kept.set(n, { at: Date.now(), item });
  while (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value);
}
export const keptNow = () => kept.size;
export { rowOf as connectionOf, siteRow, mayChoose, linesShare, bugsShare };

const listOf = (data) => (Array.isArray(data?.issues) ? data.issues.slice(0, 100) : []);
const costOf = (data) => 1 + listOf(data).length;
const bulk = (orgId, userId, keys, fields = FIELDS) => call(orgId, userId, { method: 'POST', path: '/rest/api/3/issue/bulkfetch', body: { issueIdsOrKeys: keys, fields }, most: 1 + keys.length, cost: costOf });

export const search = (orgId, userId, text) => inTurn(userId, () => searchOf(orgId, userId, text));
async function searchOf(orgId, userId, text) {
  if (!(await availableTo(orgId))) throw off();
  const jql = searchJql(text);
  if (!jql) { if (!(await rowOf(orgId, userId))) throw gone(); return []; }
  const r = await call(orgId, userId, { method: 'POST', path: '/rest/api/3/search/jql', body: { jql, maxResults: 10, fields: FIELDS }, most: 11, cost: costOf });
  // Asked for a key that is none, or that this person may not see, Jira refuses the question.
  if (r.status === 400 && jql.startsWith('issuekey')) return [];
  if (r.status !== 200 || !Array.isArray(r.data?.issues)) throw down();
  const site = await siteRow(orgId);
  return listOf(r.data).map(i => itemOf(i, site?.url || '')).filter(Boolean).slice(0, 10);
}

/**
 * What this person sees behind these keys, one for each: `found: true` with its name (`now`: the
 * key it has today, when it was moved), `found: false` when Jira shows them no such issue, `found:
 * null` when Jira could not say. `detail`: one of them whose links about testing are wanted.
 */
export const items = (orgId, userId, list, detail = null) => inTurn(userId, () => itemsOf(orgId, userId, list, detail));
async function itemsOf(orgId, userId, list, detail = null) {
  if (!(await availableTo(orgId))) throw off();
  const keys = keysOf(list);
  const row = await rowOf(orgId, userId);
  if (!row) throw gone();
  if (row.ended_at) throw ended();
  if (!keys.length) return [];
  const site = await siteRow(orgId), full = keysOf(detail, 1).filter(k => keys.includes(k))[0] || null;
  let out = await readAll(orgId, userId, row, keys, site);
  // Connected anew while it was on its way: then nothing of before may stand in the answer.
  if (!out) { const now = await rowOf(orgId, userId); if (!now) throw gone(); out = await readAll(orgId, userId, now, keys, site); if (!out) throw down(); }
  // Its links are a little more: when they cannot be read, the names stay and the links are not said.
  if (full && out.get(full)?.found) {
    try {
      const r = await bulk(orgId, userId, [full], ['summary', 'status', 'issuetype', 'issuelinks']);
      const one = r.status === 200 ? listOf(r.data).find(i => isIssueKey(i?.key)) : null;
      if (one) out.set(full, { ...out.get(full), linked: linkedTo(one) });
    } catch { /* the names as they are */ }
  }
  return keys.map(k => out.get(k));
}
async function readAll(orgId, userId, row, keys, site) {
  const out = new Map(), missing = [];
  for (const k of keys) { const i = had(row, k); if (i) out.set(k, i); else missing.push(k); }
  if (!missing.length) return out;
  const some = out.size > 0;
  const put = (from, k, item, keep = true) => { out.set(k, item); if (keep) remember(from, k, item); };
  const r = await bulk(orgId, userId, missing);
  // Connected anew before or while it was asked: the answer is of the other account.
  if (!same(row, r.row) && some) return null;
  if (!same(await rowOf(orgId, userId), r.row)) return null;
  // An answer that is not a list of issues says nothing about any of them.
  if (r.status !== 200 || !Array.isArray(r.data?.issues)) throw down();
  const got = new Map(listOf(r.data).map(i => itemOf(i, site?.url || '')).filter(Boolean).map(i => [i.key.toUpperCase(), i]));
  const seen = (k, i) => ({ ...i, key: k, found: true, ...(i.key.toUpperCase() !== k ? { now: i.key } : {}) });
  // An issue that was moved comes back under the key it has today, and may be asked for by both.
  const left = missing.filter(k => { if (!got.has(k)) return true; put(r.row, k, seen(k, got.get(k))); return false; });
  const moved = [...got.values()].filter(i => !missing.includes(i.key.toUpperCase()));
  // Jira names what it could not read just now, but not by the key it was asked for.
  const unsure = Array.isArray(r.data?.issueErrors) && r.data.issueErrors.length > 0;
  if (unsure) { for (const k of left) put(r.row, k, { key: k, found: null }, false); return out; }
  if (moved.length === 1 && left.length === 1) { put(r.row, left[0], seen(left[0], moved[0])); return out; }
  // Nothing came back at all: none of them is there. Something came back: each that is missing may
  // be an issue that was moved (also when its new key was asked too), asked for alone.
  if (!got.size) { for (const k of left) put(r.row, k, { key: k, found: false }); return out; }
  const one = await Promise.all(left.slice(0, 10).map(k => bulk(orgId, userId, [k]).then(a => ({ k, a }), () => ({ k, a: null }))));
  for (const { k, a } of one) {
    if (a && !same(r.row, a.row)) return null;
    const i = a?.status === 200 && Array.isArray(a.data?.issues) ? listOf(a.data).map(x => itemOf(x, site?.url || '')).filter(Boolean)[0] : null;
    if (i) put(r.row, k, seen(k, i)); else if (a?.status === 200 && Array.isArray(a.data?.issues)) put(r.row, k, { key: k, found: false }); else put(r.row, k, { key: k, found: null }, false);
  }
  for (const k of left.slice(10)) put(r.row, k, { key: k, found: null }, false);
  return out;
}
