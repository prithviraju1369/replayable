// The audit log (mounted at /orgs/current/audit-log). Read only: there is no route that
// writes, changes or deletes an entry.
//   GET /            ?before=&actor=&action=&from=&to=&limit=  → { events, next, actions }
//   GET /export.csv  the same filters                           → the whole filtered range
// Who: an owner or admin, signed in as a person. No key of any kind (organization, CI,
// runner, a connected app, the legacy server key), no viewer or member, no run-only
// session. Plan: the `auditLog` feature (403 PLAN_REQUIRED otherwise); the events are
// recorded on every plan all the same. Only the caller's own organization is ever read:
// the organization comes from the session, never from the request.
// Not part of the published API (lib/apiReference.js).
import { Router } from 'express';
import { requireOrg } from '../middleware/auth.js';
import * as audit from '../services/auditService.js';
import { actionCatalog } from '../lib/audit.js';

const router = Router();

function requireManagerInPerson(req, res, next) {
  const a = req.auth;
  if (a?.type !== 'user' || a.scope) return res.status(403).json({ ok: false, code: 'PERSON_REQUIRED', error: 'Sign in as an owner or admin to read the audit log. A key cannot read it.' });
  if (a.role !== 'owner' && a.role !== 'admin') return res.status(403).json({ ok: false, code: 'ROLE_REQUIRED', error: 'Only an owner or admin of the workspace can read the audit log.' });
  return next();
}
const GUARDS = [requireOrg, requireManagerInPerson];

const filtersOf = (q) => ({ before: one(q.before), actor: one(q.actor), action: one(q.action), from: one(q.from), to: one(q.to) });
const one = (v) => (typeof v === 'string' ? v : undefined);       // ?a=1&a=2 or ?a[b]=1 is not a filter

function fail(res, err) {
  if (err.status === 400) return res.status(400).json({ ok: false, code: err.code, error: err.message });
  console.error('audit log route error:', err);
  return res.status(500).json({ ok: false, error: 'Internal server error' });
}

router.get('/', ...GUARDS, async (req, res) => {
  try {
    const page = await audit.list(req.orgId, filtersOf(req.query), { limit: one(req.query.limit) });
    res.set('Cache-Control', 'no-store').json({ ok: true, ...page, actions: actionCatalog() });
  } catch (err) { fail(res, err); }
});

router.get('/export.csv', ...GUARDS, async (req, res) => {
  try {
    const filters = filtersOf(req.query);
    // The first page is read before any header goes out, so a bad filter is still a 400.
    await audit.list(req.orgId, filters, { limit: 1 });
    res.status(200).set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="audit-log-${new Date().toISOString().slice(0, 10)}.csv"`, 'Cache-Control': 'no-store' });
    const done = await audit.exportCsv(req.orgId, filters, (line) => res.write(line));
    // Taking the log out is itself an event.
    await audit.record(req, { action: 'audit_log.exported', details: { rows: done.rows } });
    res.end();
  } catch (err) {
    if (res.headersSent) { console.error('audit log export failed:', err.message); return res.end(); }
    fail(res, err);
  }
});

export default router;
