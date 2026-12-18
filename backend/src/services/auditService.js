// The audit log: writing an event, reading the list, removing what is past its period.
// The rules (which actions exist, what each keeps, the wording) are in lib/audit.js.
//
// Writing happens on EVERY plan, at the route or service where the thing really happens,
// and before the request is answered. It never throws: a row that could not be written is
// logged and the customer's action stands. Reading needs the `auditLog` plan feature
// (routes/auditLog.js). No function here updates a row, and the table refuses it.
import { query } from '../db/connection.js';
import { logger } from '../lib/log.js';
import { capabilities } from '../lib/capabilities.js';
import { ACTIONS, cleanDetails, cleanTarget, actorOf, toEvent, buildFilter, csvRow, CSV_COLUMNS, auditKeepDays } from '../lib/audit.js';

// Injection point for unit tests (no database).
export const deps = { query: (...a) => query(...a), logger };

const first = (sql, params) => deps.query(sql, params).then(r => r.rows[0] || null);

// Who is behind the request. One small read for what the credential does not carry: the
// key's name, the app's name and the person it acts for.
export async function actorFor(req) {
  const auth = req?.auth;
  if (!auth) return actorOf(null);
  const lookups = {};
  try {
    if (auth.type === 'user' && !auth.email && auth.userId) lookups.email = (await first('SELECT email FROM users WHERE id = $1', [auth.userId]))?.email;
    else if (auth.type === 'apikey' && auth.kind === 'mcp') {
      const row = await first(`SELECT c.name AS app, u.email FROM oauth_grants g JOIN oauth_clients c ON c.client_id = g.client_id JOIN users u ON u.id = g.user_id WHERE g.id = $1`, [auth.grantId]);
      lookups.appName = row?.app; lookups.email = row?.email;
    } else if (auth.type === 'apikey' && auth.keyId) lookups.keyName = (await first('SELECT name FROM api_keys WHERE id = $1', [auth.keyId]))?.name;
  } catch { /* the event is still written, with what the credential says */ }
  return actorOf(auth, lookups);
}

// record(req, { action, target?, details?, orgId?, actor? }) → true when a row was written.
// `req` may be null (billing, a sweep): pass `orgId`, and `actor` when it is not the system.
// `actor`: { type: 'user' | 'api_key' | 'app' | 'system' | 'anonymous', userId?, email?, label?, kind? }.
export async function record(req, { action, target = null, details = null, orgId = null, actor = null } = {}) {
  try {
    if (!ACTIONS[action]) throw new Error(`unknown audit action ${action}`);
    const org = orgId || req?.orgId || null;
    if (!org) return false;                       // the system key acts for no organization
    const who = actor ? { type: actor.type || 'system', userId: actor.userId || null, email: actor.email || null, label: actor.label || null, kind: actor.kind || null } : await actorFor(req);
    const t = cleanTarget(target);
    await deps.query(
      `INSERT INTO audit_events (org_id, actor_type, actor_user_id, actor_email, actor_label, actor_kind, action, target_type, target_id, target_name, details, ip)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12)`,
      [org, String(who.type).slice(0, 20), who.userId, who.email ? String(who.email).slice(0, 320) : null, who.label ? String(who.label).slice(0, 200) : null, who.kind ? String(who.kind).slice(0, 20) : null,
        action, t.type, t.id, t.name, JSON.stringify(cleanDetails(action, details)), req?.ip ? String(req.ip).slice(0, 64) : null]);
    return true;
  } catch (err) {
    deps.logger.error('audit event not written', { action, orgId: orgId || req?.orgId || null, error: err.message });
    return false;
  }
}

// The name of a thing about to be deleted, so the row can say what it was.
const NAME_SQL = {
  project: 'SELECT name FROM projects WHERE id = $1',
  test: 'SELECT title AS name FROM sessions WHERE id = $1',
  environment: 'SELECT name FROM environments WHERE id = $1',
  dataset: 'SELECT name FROM datasets WHERE id = $1',
  placeholder: 'SELECT name FROM dynamic_placeholders WHERE id = $1',
  page_element: 'SELECT name FROM page_elements WHERE id = $1',
  user: 'SELECT email AS name FROM users WHERE id = $1',
};
export async function nameOf(type, id) {
  try { return (await first(NAME_SQL[type], [id]))?.name || null; } catch { return null; }
}
// A number for the row ("with 12 tests"); null when it cannot be read.
export async function countOf(sql, params) {
  try { return Number((await first(sql, params))?.n ?? 0); } catch { return null; }
}

// A wrong password for an address that has an account: said in every organization that
// person belongs to (at most 5), since nobody is signed in to say which one was meant.
export async function recordSignInFailure(req, email, { method = 'password' } = {}) {
  try {
    const address = String(email || '').trim().toLowerCase();
    if (!address) return 0;
    const { rows } = await deps.query(
      `SELECT u.id, u.email, m.org_id FROM users u JOIN memberships m ON m.user_id = u.id WHERE u.email = $1 ORDER BY m.created_at LIMIT 5`, [address]);
    for (const r of rows) {
      await record(req, { orgId: r.org_id, action: 'auth.sign_in_failed', actor: { type: 'anonymous' }, target: { type: 'user', id: r.id, name: r.email }, details: { method, reason: 'wrong password' } });
    }
    return rows.length;
  } catch (err) { deps.logger.error('audit event not written', { action: 'auth.sign_in_failed', error: err.message }); return 0; }
}

const COLUMNS = `id, created_at, actor_type, actor_user_id, actor_email, actor_label, actor_kind, action, target_type, target_id, target_name, details, ip,
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '~' || id AS cursor`;
export const PAGE_SIZE = 50, MAX_PAGE_SIZE = 200, EXPORT_MAX_ROWS = 50000;

// One page, newest first. `next` is what to send as `before` for the page after it, null
// when this is the last. Always and only the caller's organization.
export async function list(orgId, filters = {}, { limit = PAGE_SIZE } = {}) {
  if (!orgId) throw new Error('orgId is required');
  const size = Math.max(1, Math.min(MAX_PAGE_SIZE, Math.floor(Number(limit)) || PAGE_SIZE));
  const { where, params } = buildFilter(filters, 2);
  const { rows } = await deps.query(
    `SELECT ${COLUMNS} FROM audit_events WHERE org_id = $1${where.map(w => ` AND ${w}`).join('')} ORDER BY created_at DESC, id DESC LIMIT ${size + 1}`,
    [orgId, ...params]);
  const page = rows.slice(0, size);
  return { events: page.map(toEvent), next: rows.length > size ? page[page.length - 1].cursor : null };
}

// The filtered range as CSV lines, newest first, a page at a time. Returns how many
// entries were written and whether the limit cut it short.
export async function exportCsv(orgId, filters, write, { maxRows = EXPORT_MAX_ROWS } = {}) {
  write(`﻿${CSV_COLUMNS.join(',')}\r\n`);
  let before = filters?.before ?? null, written = 0;
  for (;;) {
    const page = await list(orgId, { ...filters, before }, { limit: MAX_PAGE_SIZE });
    for (const e of page.events) { if (written >= maxRows) break; write(`${csvRow(e)}\r\n`); written++; }
    if (!page.next || written >= maxRows) return { rows: written, truncated: !!page.next && written >= maxRows };
    before = page.next;
  }
}

// Rows past the organization's period (lib/audit.js auditKeepDays). Called from the
// retention sweep, once per organization.
export async function sweepOrg(org, { dryRun = false } = {}) {
  const days = auditKeepDays(capabilities());
  if (days == null) return 0;
  if (dryRun) return countOf(`SELECT COUNT(*)::int AS n FROM audit_events WHERE org_id = $1 AND created_at < NOW() - make_interval(days => $2)`, [org.id, days]);
  const { rowCount } = await deps.query(`DELETE FROM audit_events WHERE org_id = $1 AND created_at < NOW() - make_interval(days => $2)`, [org.id, days]);
  return rowCount || 0;
}
