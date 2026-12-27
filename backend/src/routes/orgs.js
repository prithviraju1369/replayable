import { Router } from 'express';
import { sendEmail } from '../services/emailService.js';
import * as identity from '../services/identityService.js';
import { requireRole, requireOrg } from '../middleware/auth.js';
import * as usageService from '../services/usageService.js';
import { query } from '../db/connection.js';
import * as audit from '../services/auditService.js';

function fail(res, err) {
  const map = { BAD_EMAIL: 400, BAD_INPUT: 400, LAST_OWNER: 409, ALREADY_MEMBER: 409, FORBIDDEN: 403 };
  const status = map[err.code] || 500;
  if (status === 500) console.error('org route error:', err);
  res.status(status).json({ ok: false, error: status === 500 ? 'Internal server error' : err.message });
}

const MANAGE = requireRole('owner', 'admin');

const router = Router();

// An id that is no id names nothing here: "not found", not a database error.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const needsUuid = (what) => (req, res, next, value) => (UUID.test(value) ? next() : res.status(404).json({ ok: false, error: `${what} not found` }));
router.param('userId', needsUuid('Member'));
router.param('id', needsUuid('Item'));

// The caller's organizations and the one in use
router.get('/', async (req, res) => {
  try {
    if (req.auth.type !== 'user') {
      const org = req.orgId ? await identity.getOrg(req.orgId) : null;
      return res.json({ ok: true, orgs: org ? [{ ...org, role: req.auth.role }] : [], currentOrgId: req.orgId });
    }
    res.json({ ok: true, orgs: (await identity.reachableOrgs(req.auth.userId, { ssoOrgId: req.auth.ssoOrgId || null })).open, currentOrgId: req.orgId });
  } catch (err) { fail(res, err); }
});

router.post('/', async (req, res) => {
  try {
    if (req.auth.type !== 'user') return res.status(403).json({ ok: false, error: 'Sign in with your own account to create a workspace' });
    // A single sign-on session belongs to one organization and could never open the new one.
    if (req.auth.ssoOrgId) return res.status(403).json({ ok: false, code: 'SSO_SESSION_ORG_ONLY', error: 'Sign in with your own password or Google account to create another workspace.' });
    const org = await identity.createOrg(req.auth.userId, req.body?.name);
    await audit.record(req, { orgId: org.id, action: 'organization.created', target: { type: 'organization', id: org.id, name: org.name } });
    res.status(201).json({ ok: true, org });
  } catch (err) { fail(res, err); }
});

router.get('/current', requireOrg, async (req, res) => {
  try { res.json({ ok: true, org: await identity.getOrg(req.orgId), role: req.auth.role }); } catch (err) { fail(res, err); }
});

router.patch('/current', requireOrg, MANAGE, async (req, res) => {
  try {
    const before = await identity.getOrg(req.orgId);
    const org = await identity.updateOrg(req.orgId, { name: req.body?.name });
    if (org && before && org.name !== before.name) await audit.record(req, { action: 'organization.renamed', target: { type: 'organization', id: org.id, name: org.name }, details: { from: before.name, to: org.name } });
    res.json({ ok: true, org });
  } catch (err) { fail(res, err); }
});

router.get('/current/members', requireOrg, async (req, res) => {
  try { res.json({ ok: true, members: await identity.listMembers(req.orgId) }); } catch (err) { fail(res, err); }
});

router.patch('/current/members/:userId', requireOrg, MANAGE, async (req, res, next) => {
  try {
    const { rows } = await query('SELECT role FROM memberships WHERE org_id = $1 AND user_id = $2', [req.orgId, req.params.userId]);
    const from = rows[0]?.role, to = req.body?.role;
    req.roleBefore = from || null;
    if (req.auth.role !== 'owner' && (from === 'owner' || to === 'owner') && from !== to) return res.status(403).json({ ok: false, code: 'ROLE_REQUIRED', error: 'Only an owner can make someone an owner or change an owner\'s role.' });
    return next();
  } catch (err) { fail(res, err); }
}, async (req, res) => {
  try {
    const member = await identity.setMemberRole(req.orgId, req.params.userId, req.body?.role);
    if (!member) return res.status(404).json({ ok: false, error: 'Member not found' });
    if (member.role !== req.roleBefore) await audit.record(req, { action: 'member.role_changed', target: { type: 'user', id: member.user_id, name: await audit.nameOf('user', member.user_id) }, details: { from: req.roleBefore, to: member.role } });
    res.json({ ok: true, member });
  } catch (err) { fail(res, err); }
});

router.delete('/current/members/:userId', requireOrg, MANAGE, async (req, res) => {
  try {
    const { rows: [target] } = await query('SELECT role FROM memberships WHERE org_id = $1 AND user_id = $2', [req.orgId, req.params.userId]);
    if (target?.role === 'owner' && req.auth.role !== 'owner') return res.status(403).json({ ok: false, code: 'ROLE_REQUIRED', error: 'Only an owner can remove an owner.' });
    const removed = await identity.removeMember(req.orgId, req.params.userId);
    if (!removed) return res.status(404).json({ ok: false, error: 'Member not found' });
    await audit.record(req, { action: 'member.removed', target: { type: 'user', id: req.params.userId, name: await audit.nameOf('user', req.params.userId) }, details: { role: removed.role } });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// Invitations: no email delivery yet — the response carries the accept URL for the
// admin to share. Wire an email provider here later without changing the client.
router.get('/current/invitations', requireOrg, MANAGE, async (req, res) => {
  try { res.json({ ok: true, invitations: await identity.listInvitations(req.orgId) }); } catch (err) { fail(res, err); }
});

router.post('/current/invitations', requireOrg, MANAGE, async (req, res) => {
  try {
    // `replaced`: an invitation for this address was already open; this one takes its place.
    const { invitation, token, replaced } = await identity.createInvitation(req.orgId, req.auth.userId || null, req.body || {});
    const base = (process.env.DASHBOARD_URL || '').replace(/\/$/, '');
    const acceptUrl = `${base}/invite/${token}`;
    // Mailed to the invited person; the link is still returned so the inviter can pass it
    // on by hand when no mail provider is configured (or the message did not arrive).
    const [inviter, org] = await Promise.all([req.auth.userId ? identity.getUser(req.auth.userId) : null, identity.getOrg(req.orgId)]);
    const mail = await sendEmail('invite', invitation.email, { url: acceptUrl, orgName: org?.name || 'a workspace', inviterName: inviter?.name || inviter?.email || null, inviterEmail: inviter?.name ? inviter.email : null, role: invitation.role, days: 7 });
    // Once the invitation really went to the invited mailbox, the link is theirs alone:
    // accepting it is what proves the address, so the inviter must not be able to use it.
    const emailed = mail.status === 'sent';
    if (emailed) await identity.markInvitationMailedOnly(invitation.id);
    await audit.record(req, { action: 'member.invited', target: { type: 'invitation', id: invitation.id, name: invitation.email }, details: { role: invitation.role, emailed } });
    // `delivery`: 'sent', 'logged' (this server has no mail provider) or 'failed' (the provider refused it).
    res.status(201).json(emailed ? { ok: true, invitation, emailed, replaced, delivery: mail.status } : { ok: true, invitation, token, acceptUrl, emailed, replaced, delivery: mail.status });
  } catch (err) { fail(res, err); }
});

router.delete('/current/invitations/:id', requireOrg, MANAGE, async (req, res) => {
  try {
    const gone = await identity.revokeInvitation(req.orgId, req.params.id);
    if (!gone) return res.status(404).json({ ok: false, error: 'Invitation not found' });
    await audit.record(req, { action: 'member.invitation_revoked', target: { type: 'invitation', id: gone.id, name: gone.email }, details: { role: gone.role } });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// What the workspace may do (everything) and what it used this month: Settings shows it.
router.get('/current/entitlements', requireOrg, async (req, res) => {
  try { res.json({ ok: true, entitlements: await usageService.entitlements(req.orgId) }); } catch (err) { fail(res, err); }
});

router.get('/current/usage', requireOrg, async (req, res) => {
  try {
    const year = req.query.year ? Number(req.query.year) : undefined;
    const month = req.query.month ? Number(req.query.month) : undefined;
    res.json({ ok: true, usage: await usageService.monthlyUsage(req.orgId, { year, month }) });
  } catch (err) { fail(res, err); }
});

// API keys: the plaintext token is returned exactly once, on creation.
router.get('/current/api-keys', requireOrg, MANAGE, async (req, res) => {
  try { res.json({ ok: true, keys: await identity.listApiKeys(req.orgId) }); } catch (err) { fail(res, err); }
});

router.post('/current/api-keys', requireOrg, MANAGE, async (req, res) => {
  try {
    const { key, token } = await identity.createApiKey(req.orgId, req.auth.userId || null, req.body || {});
    await audit.record(req, { action: 'api_key.created', target: { type: 'api_key', id: key.id, name: key.name }, details: { kind: key.kind } });
    res.status(201).json({ ok: true, key, token });
  } catch (err) { fail(res, err); }
});

router.delete('/current/api-keys/:id', requireOrg, MANAGE, async (req, res) => {
  try {
    const key = await identity.revokeApiKey(req.orgId, req.params.id);
    if (!key) return res.status(404).json({ ok: false, error: 'Key not found or already revoked' });
    await audit.record(req, { action: 'api_key.revoked', target: { type: 'api_key', id: key.id, name: key.name }, details: { kind: key.kind } });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

export default router;
