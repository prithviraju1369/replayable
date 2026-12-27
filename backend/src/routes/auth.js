import { Router } from 'express';
import * as accountEmail from '../services/accountEmailService.js';
import { emailConfig } from '../services/emailService.js';
import * as identity from '../services/identityService.js';
import * as handoff from '../services/handoffService.js';
import { staffLevel } from './staff.js';
import { accessMode } from '../lib/access.js';
import { setNote, noteOf, recordSource, setHeard, heardOf } from '../services/accessService.js';
import * as audit from '../services/auditService.js';
import { createSupportRequest } from '../services/supportService.js';
import { query } from '../db/connection.js';

// A sign-in, for the audit log of the organization the session lands in. There is no
// req.auth on these routes: the person is the one the session was just issued to.
const signedIn = (req, session, method, extra = {}) => audit.record(req, {
  orgId: session.org?.id, action: 'auth.signed_in', actor: { type: 'user', userId: session.user?.id, email: session.user?.email },
  details: { method, ...extra },
});

function fail(res, err) {
  const map = { BAD_EMAIL: 400, BAD_INPUT: 400, EMAIL_TAKEN: 409, PASSWORD_REQUIRED: 400, INVITE_INVALID: 410, FORBIDDEN: 403, NO_ORG: 403,
    GOOGLE_NOT_CONFIGURED: 501, GOOGLE_INVALID: 401, HANDOFF_INVALID: 410, HANDOFF_GONE: 410, ACCOUNT_EXISTS: 409, NO_PASSWORD: 409, WRONG_PASSWORD: 400, INVITE_OTHER_ACCOUNT: 403, TOKEN_INVALID: 410, SSO_REQUIRED: 403, SSO_SESSION_ORG_ONLY: 403 };
  const status = map[err.code] || (/at least 8/.test(err.message) ? 400 : 500);
  if (status === 500) console.error('auth route error:', err);
  // The sign-in page reads these: it offers single sign-on for the named organization.
  const sso = err.code === 'SSO_REQUIRED' || err.code === 'SSO_SESSION_ORG_ONLY' ? { code: err.code, ...(err.ssoOrg ? { ssoOrg: err.ssoOrg } : {}) } : err.code === 'NO_PASSWORD' || err.code === 'WRONG_PASSWORD' ? { code: err.code } : {};
  res.status(status).json({ ok: false, ...sso, error: status === 500 ? 'Internal server error' : err.message });
}

// Public: no bearer token required.
export const publicAuthRouter = Router();

publicAuthRouter.post('/register', async (req, res) => {
  try {
    const { email, password, name, orgName } = req.body || {};
    if (!password) return res.status(400).json({ ok: false, error: 'password is required' });
    const { user } = await identity.registerUser({ email, password, name, orgName });
    await recordSource(user.id, req.body?.source);
    const session = await identity.issueUserToken(user.id);
    const mail = await accountEmail.sendVerification(user);
    await audit.record(req, { orgId: session.org?.id, action: 'organization.created', actor: { type: 'user', userId: session.user?.id, email: session.user?.email }, target: { type: 'organization', id: session.org?.id, name: session.org?.name } });
    res.status(201).json({ ok: true, ...session, emailVerification: emailConfig().verification, verificationSent: !!mail.sent });
  } catch (err) { fail(res, err); }
});

publicAuthRouter.post('/login', async (req, res) => {
  try {
    const { email, password, orgId } = req.body || {};
    const user = await identity.authenticatePassword(email, password);
    if (!user) {
      await audit.recordSignInFailure(req, email);       // only when the address has an account
      return res.status(401).json({ ok: false, error: 'Invalid email or password' });
    }
    const session = await identity.issueUserToken(user.id, orgId || null);
    await signedIn(req, session, 'password');
    res.json({ ok: true, ...session });
  } catch (err) { fail(res, err); }
});

// What a client needs before anyone signs in: where the dashboard lives, so native clients can open its /connect page.
// Where cloud runs leave from (CLOUD_EGRESS_ADDRESSES, comma separated): what a customer
// gives a site's security team to allowlist. Public on purpose: it is an address, not a secret.
export function cloudEgressAddresses(env = process.env) {
  return String(env.CLOUD_EGRESS_ADDRESSES || '').split(',').map(s => s.trim())
    .filter(a => /^(\d{1,3}\.){3}\d{1,3}$/.test(a) || /^[0-9a-f:]+$/i.test(a) && a.includes(':')).slice(0, 8);
}
publicAuthRouter.get('/config', (req, res) => {
  res.json({ ok: true, cloudEgress: cloudEgressAddresses(), dashboardUrl: dashboardUrl(), emailVerification: emailConfig().verification, access: accessMode(), sso: true });
});

function dashboardUrl() {
  return (process.env.DASHBOARD_URL || 'http://localhost:3000').replace(/\/$/, '');
}

// Sign-in hand-off for the desktop app and the Chrome extension (handoffService).
publicAuthRouter.post('/handoff/start', async (req, res) => {
  try {
    const { client, label } = req.body || {};
    const h = await handoff.start(client, { label });
    const connectUrl = `${dashboardUrl()}/connect?code=${encodeURIComponent(h.code)}&client=${encodeURIComponent(client)}`;
    res.status(201).json({ ok: true, ...h, connectUrl, pollSeconds: 2 });
  } catch (err) { fail(res, err); }
});

publicAuthRouter.get('/handoff/:code', async (req, res) => {
  try {
    const h = await handoff.get(req.params.code);
    if (!h) return res.status(404).json({ ok: false, error: 'Unknown sign-in code' });
    res.json({ ok: true, handoff: h });
  } catch (err) { fail(res, err); }
});

publicAuthRouter.post('/handoff/:code/claim', async (req, res) => {
  try {
    const r = await handoff.claim(req.params.code, req.body?.secret);
    if (r.status === 'pending') return res.status(202).json({ ok: true, status: 'pending' });
    await signedIn(req, r.session, 'app', { client: r.client });
    res.json({ ok: true, status: 'approved', ...r.session });
  } catch (err) { fail(res, err); }
});

// The link from the confirmation message.
publicAuthRouter.post('/verify-email', async (req, res) => {
  try { const u = await accountEmail.verifyEmail(req.body?.token); res.json({ ok: true, email: u.email, ...(u.already ? { already: true } : {}) }); }
  catch (err) { fail(res, err); }
});

// Always the same answer, whether or not the address has an account.
publicAuthRouter.post('/password/forgot', async (req, res) => {
  try { await accountEmail.requestPasswordReset(req.body?.email); } catch (err) { console.error('password reset request failed:', err.message); }
  res.json({ ok: true, message: 'If that address has an account, we sent it a link to choose a new password.' });
});

publicAuthRouter.post('/password/reset', async (req, res) => {
  try { const u = await accountEmail.resetPassword(req.body?.token, req.body?.password); res.json({ ok: true, email: u.email }); }
  catch (err) { fail(res, err); }
});

publicAuthRouter.get('/invitations/:token', async (req, res) => {
  try {
    const inv = await identity.previewInvitation(req.params.token);
    if (!inv) return res.status(410).json({ ok: false, error: 'Invitation is invalid or expired' });
    const existing = await identity.findUserByEmail(inv.email);
    res.json({ ok: true, invitation: { email: inv.email, role: inv.role, orgName: inv.org_name, hasAccount: !!existing } });
  } catch (err) { fail(res, err); }
});

publicAuthRouter.post('/invitations/:token/accept', async (req, res) => {
  try {
    const { password, name } = req.body || {};
    // Where single sign-on is required a password account could never get in: say so before one is made.
    const inv = await identity.previewInvitation(req.params.token);
    if (inv && (await identity.ssoRequiredOrgIds([inv.org_id])).has(inv.org_id)) {
      return res.status(403).json({ ok: false, code: 'SSO_REQUIRED', error: `${inv.org_name} requires single sign-on. Choose "Sign in with SSO" on the sign-in page and enter your work email.` });
    }
    const { userId, orgId, email, role } = await identity.acceptInvitation(req.params.token, { password, name });
    const session = await identity.issueUserToken(userId, orgId);
    await audit.record(req, { orgId, action: 'member.joined', actor: { type: 'user', userId, email }, target: { type: 'user', id: userId, name: email }, details: { role } });
    res.json({ ok: true, ...session });
  } catch (err) { fail(res, err); }
});

// Protected: mounted after requireAuth.
export const protectedAuthRouter = Router();

protectedAuthRouter.post('/verify-email/resend', async (req, res) => {
  try {
    if (req.auth.type !== 'user') return res.status(403).json({ ok: false, error: 'Sign in first' });
    const user = await identity.getUser(req.auth.userId);
    if (user.email_verified) return res.json({ ok: true, alreadyVerified: true });
    const r = await accountEmail.sendVerification(user);
    res.json({ ok: true, sent: !!r.sent, throttled: !!r.throttled });
  } catch (err) { fail(res, err); }
});

protectedAuthRouter.get('/me', async (req, res) => {
  try {
    if (req.auth.type === 'user') {
      // `staff` appears only for the people who run the service; it shows the Admin link.
      const level = await staffLevel(req.auth).catch(() => null);
      const staff = level !== null;
      // `orgs` = where this session may go: a single sign-on session stays in its organization,
      // any other session does not see the ones that require single sign-on.
      const [user, org, reach] = await Promise.all([identity.getUser(req.auth.userId), identity.getOrg(req.orgId), identity.reachableOrgs(req.auth.userId, { ssoOrgId: req.auth.ssoOrgId || null })]);
      return res.json({ ok: true, type: 'user', user, org, role: req.auth.role, orgs: reach.open, ...(req.auth.ssoOrgId ? { sso: true } : {}), ...(staff ? { staff: true } : {}), ...(req.access ? { access: req.access, accessNote: await noteOf(req.auth.userId), accessHeard: await heardOf(req.auth.userId) } : {}) });
    }
    const org = req.orgId ? await identity.getOrg(req.orgId) : null;
    res.json({ ok: true, type: req.auth.type, user: null, org, role: req.auth.role, orgs: org ? [{ ...org, role: req.auth.role }] : [] });
  } catch (err) { fail(res, err); }
});

// ---- A person about themselves: their name, their password, asking for their account to be deleted ----
// Each is for the signed-in PERSON only (a session of a person in a browser or app): an API key, a
// connected app and a session cut down to one job are refused, and nothing here takes anybody's id,
// so nobody can change another person. A viewer may (middleware/viewOnly.js lets /auth/* through:
// it is their own account). All three are under /api/auth and so under its tight rate limit.
const ownSession = (req, res) => {
  if (req.auth?.type === 'user' && !req.auth.scope) return true;
  res.status(403).json({ ok: false, code: 'PERSON_ONLY', error: 'Only a signed-in person can change their own account. A key or a connected app cannot.' });
  return false;
};

// PUT /auth/profile { name } → { user }: the person's own name.
protectedAuthRouter.put('/profile', async (req, res) => {
  try {
    if (!ownSession(req, res)) return;
    const user = await identity.updateOwnName(req.auth.userId, req.body?.name);
    res.json({ ok: true, user });
  } catch (err) { fail(res, err); }
});

// POST /auth/password/change { currentPassword, newPassword } → a new session for this browser.
// Every other session of the person ends (other devices, the recorder, connected apps), as after a reset.
protectedAuthRouter.post('/password/change', async (req, res) => {
  try {
    if (!ownSession(req, res)) return;
    if (req.auth.ssoOrgId) return res.status(409).json({ ok: false, code: 'NO_PASSWORD', error: "You signed in through your company's single sign-on, so your password lives there. Ask your IT person." });
    const validFromSeconds = Math.floor(Date.now() / 1000);
    await identity.changeOwnPassword(req.auth.userId, req.body?.currentPassword, req.body?.newPassword, { validFromSeconds });
    const session = await identity.issueUserToken(req.auth.userId, req.orgId);
    await audit.record(req, { action: 'account.password_changed', target: { type: 'user', id: req.auth.userId, name: req.auth.email } });
    res.json({ ok: true, ...session });
  } catch (err) { fail(res, err); }
});

// POST /auth/account/deletion-request { reason? } → { id, already, requestedAt }.
// A REQUEST, never a deletion: it goes to support the way the Help and
// support form does, naming the account and its workspaces, and is written to the audit log. Nothing
// is deleted here. While a request is open a second one is not possible: it answers with the first
// and sends nothing. The open request is the person's latest one that was not withdrawn (its row in
// support_requests keeps status 'open'; a withdrawn one says 'withdrawn'), so Settings shows it after
// a reload too (third look of 2026-12-07: the page forgot the request, and one could ask twice).
const DELETION_SUBJECT = 'Account deletion request';
const WITHDRAWN_SUBJECT = 'Account deletion request withdrawn';
const openDeletionRequest = async (email) => (await query(
  `SELECT id, created_at FROM support_requests WHERE user_email = $1 AND subject = $2 AND status = 'open' ORDER BY created_at DESC LIMIT 1`, [email, DELETION_SUBJECT])).rows[0] || null;

// GET /auth/account/deletion-request → { request: { id, requestedAt } | null }: the person's own open request.
protectedAuthRouter.get('/account/deletion-request', async (req, res) => {
  try {
    if (!ownSession(req, res)) return;
    const user = await identity.getUser(req.auth.userId);
    if (!user) return res.status(403).json({ ok: false, error: 'Sign in first' });
    const open = await openDeletionRequest(user.email);
    res.json({ ok: true, request: open ? { id: open.id, requestedAt: open.created_at } : null });
  } catch (err) { fail(res, err); }
});

// POST /auth/account/deletion-request/withdraw → { withdrawn, id }.
// Takes the person's own open request back: its row is marked withdrawn, support gets a second message
// that says so (the first is already in their mailbox), and the audit log gets an entry. 409 when no request is open.
protectedAuthRouter.post('/account/deletion-request/withdraw', async (req, res) => {
  try {
    if (!ownSession(req, res)) return;
    const user = await identity.getUser(req.auth.userId);
    if (!user) return res.status(403).json({ ok: false, error: 'Sign in first' });
    // Marked in one statement, so two presses at once send one message.
    const { rows: [taken] } = await query(
      `UPDATE support_requests SET status = 'withdrawn'
        WHERE id = (SELECT id FROM support_requests WHERE user_email = $1 AND subject = $2 AND status = 'open' ORDER BY created_at DESC LIMIT 1) AND status = 'open'
        RETURNING id, created_at`, [user.email, DELETION_SUBJECT]);
    if (!taken) return res.status(409).json({ ok: false, code: 'NO_OPEN_REQUEST', error: 'There is no open request to withdraw.' });
    // An older request that was never withdrawn is closed with it: one press takes everything back.
    await query(`UPDATE support_requests SET status = 'withdrawn' WHERE user_email = $1 AND subject = $2 AND status = 'open'`, [user.email, DELETION_SUBJECT]);
    const lines = [
      `${user.email}${user.name ? ` (${user.name})` : ''} has withdrawn their request to delete their Replayable account.`,
      `The request was sent on ${new Date(taken.created_at).toISOString().slice(0, 10)} (support request ${taken.id}).`,
      '',
      'Do NOT delete the account. Nothing was deleted by the app.',
    ];
    await createSupportRequest({ orgId: req.orgId, accountEmail: user.email, statedEmail: null, subject: WITHDRAWN_SUBJECT, message: lines.join('\n'), pageUrl: null });
    await audit.record(req, { action: 'account.deletion_withdrawn', target: { type: 'user', id: req.auth.userId, name: user.email } });
    res.json({ ok: true, withdrawn: true, id: taken.id });
  } catch (err) { fail(res, err); }
});

protectedAuthRouter.post('/account/deletion-request', async (req, res) => {
  try {
    if (!ownSession(req, res)) return;
    const user = await identity.getUser(req.auth.userId);
    if (!user) return res.status(403).json({ ok: false, error: 'Sign in first' });
    const earlier = await openDeletionRequest(user.email);
    if (earlier) return res.json({ ok: true, id: earlier.id, already: true, requestedAt: earlier.created_at });
    const reason = String(req.body?.reason || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, 2000);
    const spaces = await identity.ownedWorkspaces(req.auth.userId);
    const here = spaces.find(w => w.id === req.orgId);
    const lines = [
      `${user.email}${user.name ? ` (${user.name})` : ''} asks for their Replayable account to be deleted.`,
      `Asked from the workspace: ${here ? `${here.name} (${here.id})` : req.orgId}`,
      '',
      'Their workspaces:',
      ...spaces.map(w => `- ${w.name} (${w.id}): ${w.role}, ${w.people} ${w.people === 1 ? 'person' : 'people'}${w.only_owner ? ', ONLY OWNER: the workspace goes with the account' : ''}`),
      '',
      reason ? `Their reason: ${reason}` : 'No reason given.',
      '',
      'Nothing was deleted by the app. Delete by hand and confirm to them by email.',
    ];
    const row = await createSupportRequest({ orgId: req.orgId, accountEmail: user.email, statedEmail: null, subject: DELETION_SUBJECT, message: lines.join('\n'), pageUrl: null });
    await audit.record(req, { action: 'account.deletion_requested', target: { type: 'user', id: req.auth.userId, name: user.email }, details: { reasonGiven: !!reason, onlyOwner: !!here?.only_owner } });
    res.status(201).json({ ok: true, id: row.id, already: false, requestedAt: row.createdAt });
  } catch (err) { fail(res, err); }
});

// What a person who waits for approval says they want it for (services/accessService.js).
protectedAuthRouter.put('/access-note', async (req, res) => {
  try {
    if (req.auth.type !== 'user') return res.status(403).json({ ok: false, error: 'Sign in first' });
    // `heardFrom` (with `heardDetail`): "How did you hear about Replayable?", added 2026-12-16.
    if (req.body?.note !== undefined) await setNote(req.auth.userId, req.body.note);
    if (req.body?.heardFrom !== undefined) await setHeard(req.auth.userId, req.body.heardFrom, req.body.heardDetail);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// The signed-in user approves a hand-off code for one of their organizations.
protectedAuthRouter.post('/handoff/:code/approve', async (req, res) => {
  try {
    if (req.auth.type !== 'user') return res.status(403).json({ ok: false, error: 'Sign in as a user to connect an app' });
    const r = await handoff.approve(req.params.code, req.auth.userId, req.body?.orgId || req.orgId || null, { ssoOrgId: req.auth.ssoOrgId || null });
    res.json({ ok: true, ...r });
  } catch (err) { fail(res, err); }
});

protectedAuthRouter.post('/switch-org', async (req, res) => {
  try {
    if (req.auth.type !== 'user') return res.status(403).json({ ok: false, error: 'Only a signed-in person can switch workspace' });
    const { orgId } = req.body || {};
    const session = await identity.issueUserToken(req.auth.userId, orgId, { ssoOrgId: req.auth.ssoOrgId || null });
    // Coming into another organization is a sign-in to it. The same call also renews a
    // session for the organization it already has (the desktop app does): not an event.
    if (session.org?.id && session.org.id !== req.orgId) await signedIn(req, session, 'switch');
    res.json({ ok: true, ...session });
  } catch (err) { fail(res, err); }
});

protectedAuthRouter.post('/invitations/:token/join', async (req, res) => {
  try {
    if (req.auth.type !== 'user') return res.status(403).json({ ok: false, error: 'Sign in first' });
    // A single sign-on session is one organization's: it cannot be used to join another.
    if (req.auth.ssoOrgId) {
      const inv = await identity.previewInvitation(req.params.token);
      if (inv && inv.org_id !== req.auth.ssoOrgId) return res.status(403).json({ ok: false, code: 'SSO_SESSION_ORG_ONLY', error: 'You signed in with single sign-on, which is for one workspace. Sign out and sign in with your own password or Google account to accept this invitation.' });
    }
    const { orgId, email, role } = await identity.acceptInvitation(req.params.token, { userId: req.auth.userId });
    const session = await identity.issueUserToken(req.auth.userId, orgId, { ssoOrgId: req.auth.ssoOrgId || null });
    await audit.record(req, { orgId, action: 'member.joined', actor: { type: 'user', userId: req.auth.userId, email }, target: { type: 'user', id: req.auth.userId, name: email }, details: { role } });
    res.json({ ok: true, ...session });
  } catch (err) { fail(res, err); }
});
