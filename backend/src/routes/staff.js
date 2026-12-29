// The admin page's API: the whole service at a glance, for the people who run it.
//   GET  /staff/overview        → sign-ups, organizations, runs, queue and runners, email, support
//   GET  /staff/members         → who may open the page
//   POST /staff/members         { email } add a person (administrators only)
//   POST /staff/members/remove  { email } remove an added person (administrators only)
// Customer data is read only. Mounted before orgScope on purpose: it is the one place that looks across
// organizations, so the gate below is strict:
//   - a signed-in person only (no API key, no runner key, no legacy key);
//   - the address is read from the users table on every request, not from the token;
//   - the address must be confirmed and either listed in STAFF_EMAILS (an administrator)
//     or added from the page by an administrator (table staff_members, can only look).
// Everyone else gets 404, the same answer as a path that does not exist.
import { Router } from 'express';
import { query } from '../db/connection.js';
import { isStaffEmail, staffEmails } from '../lib/staff.js';
import { isEmailAddress } from '../services/emailService.js';
import { overview } from '../services/staffService.js';
import * as analytics from '../services/analyticsService.js';
import { EVENT_LABELS } from '../lib/analytics.js';
import { accessMode } from '../lib/access.js';
import * as access from '../services/accessService.js';

export const deps = { query: (...a) => query(...a), overview: (...a) => overview(...a) };

// 'admin' = named in STAFF_EMAILS (may also add and remove people); 'viewer' = added from
// the page (table staff_members); null = not staff. Both need a confirmed address.
export async function staffLevel(auth, env = process.env) {
  // Never a cut-down session, and never one that came through a customer's identity provider:
  // reading across organizations must not rest on what an outside provider asserts.
  if (auth?.type !== 'user' || !auth.userId || auth.scope || auth.ssoOrgId) return null;
  const { rows } = await deps.query(
    `SELECT u.email, u.email_verified_at IS NOT NULL AS verified,
            EXISTS (SELECT 1 FROM staff_members s WHERE s.email = LOWER(u.email)) AS added
     FROM users u WHERE u.id = $1`, [auth.userId]);
  if (!rows[0]?.verified) return null;
  if (isStaffEmail(rows[0].email, env)) return 'admin';
  return rows[0].added === true ? 'viewer' : null;
}
export const isStaff = async (auth, env) => (await staffLevel(auth, env)) !== null;

export async function requireStaff(req, res, next) {
  try {
    req.staffLevel = await staffLevel(req.auth);
    if (req.staffLevel) return next();
    return res.status(404).json({ ok: false, error: 'Not found' });
  } catch (err) {
    console.error('staff check failed:', err.message);
    return res.status(500).json({ ok: false, error: 'Could not check access' });
  }
}

const router = Router();
router.use(requireStaff);

router.get('/overview', async (req, res) => {
  try {
    console.log(`[staff] overview read by user ${req.auth.userId}`);
    res.set('Cache-Control', 'no-store').json({ ok: true, overview: await deps.overview() });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

// Product analytics (services/analyticsService.js): journeys, funnels, pages, one person's story.
router.get('/analytics', async (req, res) => {
  try { res.set('Cache-Control', 'no-store').json({ ok: true, analytics: await analytics.report({ days: req.query.days, tz: req.query.tz }), eventLabels: EVENT_LABELS }); }
  catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});
router.post('/analytics/funnel', async (req, res) => {
  try { res.json({ ok: true, funnel: await analytics.customFunnel({ steps: req.body?.steps, days: req.body?.days, actor: req.body?.actor === 'org' ? 'org' : 'person' }) }); }
  catch (err) { res.status(err.code === 'BAD_INPUT' ? 400 : 500).json({ ok: false, error: err.message }); }
});
router.post('/analytics/person', async (req, res) => {
  try {
    const person = await analytics.personTimeline(req.body?.email);
    if (!person) return res.status(404).json({ ok: false, error: 'Nobody has signed up with that address' });
    console.log(`[staff] activity of user ${person.user.id} read by user ${req.auth.userId}`);
    res.set('Cache-Control', 'no-store').json({ ok: true, person });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

// Who may open the page. Administrators come from the setting and are shown, not editable.
export async function listMembers(env = process.env) {
  const admins = staffEmails(env);
  const { rows: added } = await deps.query(
    `SELECT s.email, s.created_at, a.email AS added_by FROM staff_members s LEFT JOIN users a ON a.id = s.added_by ORDER BY s.created_at`);
  const all = [...admins.map(email => ({ email, level: 'admin', createdAt: null, addedBy: null })),
    ...added.filter(r => !admins.includes(r.email)).map(r => ({ email: r.email, level: 'viewer', createdAt: r.created_at, addedBy: r.added_by }))];
  const { rows: users } = await deps.query(
    `SELECT LOWER(email) AS email, email_verified_at IS NOT NULL AS verified, last_login_at FROM users WHERE LOWER(email) = ANY($1)`, [all.map(m => m.email)]);
  const byEmail = new Map(users.map(u => [u.email, u]));
  // "ready" = has an account with this address confirmed; until then the person sees nothing.
  return all.map(m => ({ ...m, ready: byEmail.get(m.email)?.verified === true, lastSignInAt: byEmail.get(m.email)?.last_login_at || null }));
}

const adminsOnly = (req, res, next) => req.staffLevel === 'admin' ? next() : res.status(403).json({ ok: false, error: 'Only an administrator of the admin page can change who has access' });
const emailOf = (req) => String(req.body?.email || '').trim().toLowerCase();

router.get('/members', async (req, res) => {
  try { res.set('Cache-Control', 'no-store').json({ ok: true, members: await listMembers(), canManage: req.staffLevel === 'admin' }); }
  catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

router.post('/members', adminsOnly, async (req, res) => {
  try {
    const email = emailOf(req);
    if (!isEmailAddress(email)) return res.status(400).json({ ok: false, error: 'Enter a full email address' });
    if (isStaffEmail(email)) return res.status(409).json({ ok: false, error: 'That address is already an administrator' });
    const { rows } = await deps.query(`INSERT INTO staff_members (email, added_by) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING RETURNING email`, [email, req.auth.userId]);
    if (!rows[0]) return res.status(409).json({ ok: false, error: 'That address already has access' });
    console.log(`[staff] access given to ${email} by user ${req.auth.userId}`);
    res.status(201).json({ ok: true, members: await listMembers() });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

router.post('/members/remove', adminsOnly, async (req, res) => {
  try {
    const email = emailOf(req);
    if (isStaffEmail(email)) return res.status(409).json({ ok: false, error: 'Administrators come from the server setting STAFF_EMAILS and cannot be removed here' });
    const { rows } = await deps.query(`DELETE FROM staff_members WHERE email = $1 RETURNING email`, [email]);
    if (!rows[0]) return res.status(404).json({ ok: false, error: 'That address is not on the list' });
    console.log(`[staff] access removed from ${email} by user ${req.auth.userId}`);
    res.json({ ok: true, members: await listMembers() });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

// Invite only: who waits to be let in, who is in, who was refused, who is invited
// (services/accessService.js). Looking is for everybody here; deciding for administrators.
const accessFail = (res, err) => res.status({ BAD_INPUT: 400, NOT_FOUND: 404, NOT_WAITING: 409, ALREADY: 409, STAFF: 409 }[err.code] || 500).json({ ok: false, error: err.code ? err.message : 'That did not work. Try again.' });
const isId = (v) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(v || ''));
const seen = async (req) => ({ ok: true, mode: accessMode(), canManage: req.staffLevel === 'admin', ...(await access.overview({ q: req.query.q || req.body?.q })) });
router.get('/access', async (req, res) => {
  try { res.set('Cache-Control', 'no-store').json(await seen(req)); } catch (err) { accessFail(res, err); }
});
const decide = (what, act) => router.post(`/access/${what}`, adminsOnly, async (req, res) => {
  try {
    if (!what.startsWith('invite') && !isId(req.body?.userId)) throw Object.assign(new Error('There is no such person'), { code: 'NOT_FOUND' });
    const done = await act(req);
    console.log(`[staff] access ${what} ${done?.email || emailOf(req)} by user ${req.auth.userId}`);
    res.json({ ...(await seen(req)), done: done || {} });
  } catch (err) { if (!err.code) console.error('[staff] access:', err.message); accessFail(res, err); }
});
decide('approve', (req) => access.approve(req.body.userId, req.auth.userId));
decide('decline', (req) => access.decline(req.body.userId, req.auth.userId));
decide('invite', (req) => access.invite(emailOf(req), req.auth.userId));
decide('invite-remove', (req) => access.withdrawInvite(emailOf(req)));

export default router;
