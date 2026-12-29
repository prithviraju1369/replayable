import { query, withTransaction } from '../db/connection.js';
import { emailConfig } from './emailService.js';
import { newAccess } from '../lib/access.js';
import { signJwt, hashPassword, verifyPassword, generateApiKey, hashToken, generateInviteToken, slugify } from '../lib/tokens.js';

// `viewer`: reads everything, changes nothing, is not an editor (lib/capabilities.js EDITOR_ROLES).
export const ROLES = ['owner', 'admin', 'member', 'viewer'];
export const API_KEY_KINDS = ['org', 'ci', 'worker'];
const INVITE_TTL_DAYS = 7;

const USER_COLS = 'id, email, name, password_hash IS NOT NULL AS has_password, email_verified_at IS NOT NULL AS email_verified, created_at, last_login_at';
// `settings` also holds keys of other services, encrypted (`…_enc`). Encrypted or not, they are for the
// server only: what is read here is sent to every member and every API key.
const ORG_COLS = 'id, name, slug, settings, created_at';
const withOpenSettings = (org) => org && (org.settings && typeof org.settings === 'object' ? { ...org, settings: withoutSecrets(org.settings) } : org);
function withoutSecrets(value) {
  if (Array.isArray(value)) return value.map(withoutSecrets);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([k]) => !/_enc$/.test(k)).map(([k, v]) => [k, withoutSecrets(v)]));
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

async function uniqueSlug(client, name) {
  const base = slugify(name);
  // Two people signing up at the same moment with the same name: the second waits for the first, or it would
  // take the same slug and get an error page.
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`org-slug:${base}`]);
  for (let i = 0; i < 20; i++) {
    const candidate = i === 0 ? base : `${base}-${i + 1}`;
    const { rows } = await client.query('SELECT 1 FROM organizations WHERE slug = $1', [candidate]);
    if (rows.length === 0) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export async function findUserByEmail(email) {
  const { rows } = await query(`SELECT id, email, name, password_hash, created_at FROM users WHERE email = $1`, [normalizeEmail(email)]);
  return rows[0] || null;
}

export async function getUser(userId) {
  const { rows } = await query(`SELECT ${USER_COLS} FROM users WHERE id = $1`, [userId]);
  return rows[0] || null;
}

// ---- a person about themselves (routes/auth.js: profile, password, deletion request) ----

export const USER_NAME_MAX = 120;
function tooLong(value, max, box) {
  if (value != null && String(value).trim().length > max) throw Object.assign(new Error(`${box} can have up to ${max} characters.`), { code: 'BAD_INPUT' });
}
/** The person's own name, as teammates see it. Empty is refused: a name can be changed, not removed. */
export async function updateOwnName(userId, name) {
  const clean = String(name == null ? '' : name).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) throw Object.assign(new Error('Type your name first.'), { code: 'BAD_INPUT' });
  if (clean.length > USER_NAME_MAX) throw Object.assign(new Error(`A name can be up to ${USER_NAME_MAX} characters.`), { code: 'BAD_INPUT' });
  const { rows } = await query(`UPDATE users SET name = $2 WHERE id = $1 RETURNING ${USER_COLS}`, [userId, clean]);
  return rows[0] || null;
}

export const PASSWORD_MIN = 8;
/**
 * The person's own password, changed by someone who knows the current one. The same rule as
 * everywhere a password is chosen (at least 8 characters). Every session issued before
 * `validFromSeconds` is over from then on (the caller hands in the second its own new session
 * starts at, so that one stays). An account without a password (single sign-on) has none
 * to change: NO_PASSWORD.
 */
export async function changeOwnPassword(userId, currentPassword, newPassword, { validFromSeconds = Math.floor(Date.now() / 1000) } = {}) {
  const { rows: [user] } = await query('SELECT id, email, password_hash FROM users WHERE id = $1', [userId]);
  if (!user) throw Object.assign(new Error('Sign in first'), { code: 'FORBIDDEN' });
  if (!user.password_hash) throw Object.assign(new Error("You sign in through your company's sign-in, so your password lives there. Ask your IT person."), { code: 'NO_PASSWORD' });
  if (!currentPassword || !(await verifyPassword(String(currentPassword), user.password_hash))) throw Object.assign(new Error('The current password is not right.'), { code: 'WRONG_PASSWORD' });
  if (!newPassword || String(newPassword).length < PASSWORD_MIN) throw Object.assign(new Error(`Password must be at least ${PASSWORD_MIN} characters`), { code: 'BAD_INPUT' });
  if (String(newPassword) === String(currentPassword)) throw Object.assign(new Error('The new password is the same as the current one. Choose another.'), { code: 'BAD_INPUT' });
  const hash = await hashPassword(String(newPassword));
  await withTransaction(async (client) => {
    await client.query('UPDATE users SET password_hash = $2, sessions_valid_after = to_timestamp($3) WHERE id = $1', [userId, hash, Number(validFromSeconds)]);
    // A reset link mailed earlier would let its holder undo this: it stops working.
    await client.query('UPDATE email_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [userId]);
  });
  return { id: user.id, email: user.email };
}

/** What a deletion request tells support: each workspace of the person, their role in it, and whether they are its only owner. */
export async function ownedWorkspaces(userId) {
  const { rows } = await query(
    `SELECT o.id, o.name, m.role,
            (m.role = 'owner' AND NOT EXISTS (SELECT 1 FROM memberships x WHERE x.org_id = o.id AND x.role = 'owner' AND x.user_id <> $1)) AS only_owner,
            (SELECT COUNT(*)::int FROM memberships x WHERE x.org_id = o.id) AS people
       FROM memberships m JOIN organizations o ON o.id = m.org_id WHERE m.user_id = $1 ORDER BY m.created_at`, [userId]);
  return rows;
}

export async function listOrgsForUser(userId) {
  const { rows } = await query(
    `SELECT o.id, o.name, o.slug, m.role
     FROM memberships m JOIN organizations o ON o.id = m.org_id
     WHERE m.user_id = $1 ORDER BY m.created_at`,
    [userId]
  );
  return rows;
}

export async function getMembership(orgId, userId) {
  const { rows } = await query('SELECT role FROM memberships WHERE org_id = $1 AND user_id = $2', [orgId, userId]);
  return rows[0] || null;
}

export async function getOrg(orgId) {
  const { rows } = await query(`SELECT ${ORG_COLS} FROM organizations WHERE id = $1`, [orgId]);
  return withOpenSettings(rows[0]) || null;
}

// Registration always creates a personal organization so the user lands somewhere.
export async function registerUser({ email, password, name, orgName }) {
  const normalized = normalizeEmail(email);
  if (!normalized || !normalized.includes('@')) throw Object.assign(new Error('A valid email is required'), { code: 'BAD_EMAIL' });
  // What was typed is refused when too long, never cut without a word.
  tooLong(name, USER_NAME_MAX, 'Your name');
  tooLong(orgName, ORG_NAME_MAX, 'The workspace name');
  const passwordHash = password ? await hashPassword(password) : null;
  return withTransaction(async (client) => {
    const existing = await client.query('SELECT id, email_verified_at FROM users WHERE email = $1', [normalized]);
    if (existing.rows.length) {
      // An address nobody has confirmed does not belong to whoever typed it first, so a new
      // registration may take such an account over (new password, every earlier session
      // ended, still unconfirmed until the mailed link is used); otherwise registering
      // someone else's address would lock its owner out for good. That is only safe for an
      // account that could never be used: confirmation must be REQUIRED (an unconfirmed
      // account is then held at the gate), and the account must hold nothing, in case it
      // was used while confirmation was off: no project, no teammate, no other workspace.
      const taken = () => Object.assign(new Error('An account with that email already exists'), { code: 'EMAIL_TAKEN' });
      if (existing.rows[0].email_verified_at || !passwordHash || emailConfig().verification !== 'required') throw taken();
      const { rows: [holds] } = await client.query(
        `SELECT (SELECT COUNT(*) FROM memberships WHERE user_id = $1)::int AS orgs,
                (SELECT COUNT(*) FROM memberships o WHERE o.user_id <> $1 AND o.org_id IN (SELECT org_id FROM memberships WHERE user_id = $1))::int AS teammates,
                (SELECT COUNT(*) FROM projects WHERE org_id IN (SELECT org_id FROM memberships WHERE user_id = $1))::int AS projects,
                (SELECT COUNT(*) FROM invitations WHERE accepted_at IS NULL AND org_id IN (SELECT org_id FROM memberships WHERE user_id = $1))::int AS invites,
                (SELECT COUNT(*) FROM api_keys WHERE org_id IN (SELECT org_id FROM memberships WHERE user_id = $1))::int AS keys`, [existing.rows[0].id]);
      if (holds.orgs > 1 || holds.teammates || holds.projects || holds.invites || holds.keys) throw taken();
      const { rows: [claimed] } = await client.query(
        `UPDATE users SET password_hash = $2, name = COALESCE($3, name), sessions_valid_after = NOW(), last_login_at = NOW() WHERE id = $1 RETURNING ${USER_COLS}`,
        [existing.rows[0].id, passwordHash, name || null]);
      await client.query(`UPDATE email_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL`, [claimed.id]);
      const { rows: [own] } = await client.query(`SELECT ${ORG_COLS.split(', ').map(c => 'o.' + c).join(', ')} FROM organizations o JOIN memberships m ON m.org_id = o.id WHERE m.user_id = $1 AND m.role = 'owner' ORDER BY m.created_at LIMIT 1`, [claimed.id]);
      return { user: claimed, org: withOpenSettings(own) || null, role: 'owner', reclaimed: true };
    }
    const { rows: [user] } = await client.query(
      `INSERT INTO users (email, name, password_hash, last_login_at, access_status) VALUES ($1, $2, $3, NOW(), $4)
       RETURNING ${USER_COLS}`,
      [normalized, name || null, passwordHash, newAccess()]
    );
    const orgLabel = String(orgName || (name ? `${name}'s workspace` : `${normalized.split('@')[0]}'s workspace`)).slice(0, ORG_NAME_MAX);
    const slug = await uniqueSlug(client, orgLabel);
    const { rows: [org] } = await client.query(
      `INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING ${ORG_COLS}`,
      [orgLabel, slug]
    );
    await client.query(`INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, 'owner')`, [org.id, user.id]);
    return { user, org, role: 'owner' };
  });
}

export async function authenticatePassword(email, password) {
  const user = await findUserByEmail(email);
  if (!user || !user.password_hash) return null;
  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) return null;
  await query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]);
  return user;
}

// Organizations that take single sign-on only: "Require SSO" is on.
export async function ssoRequiredOrgIds(orgIds) {
  if (!orgIds?.length) return new Set();
  const { rows } = await query(
    `SELECT c.org_id FROM sso_configs c WHERE c.org_id = ANY($1) AND c.require_sso`, [orgIds]);
  return new Set(rows.map(r => r.org_id));
}

// The organizations a session may be in.
//  - A session that came through an organization's identity provider (`ssoOrgId`) is for
//    THAT organization only. The provider vouched for the address inside one company; it
//    must never open the same person's other workspaces.
//  - Any other session (password) reaches every organization of the person except
//    those that require single sign-on. An OWNER is always let in, so a broken identity
//    provider can be repaired.
export async function reachableOrgs(userId, { ssoOrgId = null } = {}) {
  const all = await listOrgsForUser(userId);
  if (ssoOrgId) return { all, open: all.filter(o => o.id === ssoOrgId) };
  const locked = await ssoRequiredOrgIds(all.map(o => o.id));
  return { all, open: all.filter(o => o.role === 'owner' || !locked.has(o.id)) };
}

const ssoRequired = (org) => Object.assign(new Error(`${org.name} requires single sign-on. Choose "Sign in with SSO" and enter your work email.`), { code: 'SSO_REQUIRED', ssoOrg: org.slug });

// Pick the org a fresh login lands in: the first membership, or a requested one.
export async function issueUserToken(userId, requestedOrgId = null, { ssoOrgId = null } = {}) {
  let { all, open } = await reachableOrgs(userId, { ssoOrgId });
  // Removed from the only workspace they were in: a sign-in of their own gets a workspace of
  // their own, as signing up does. Without one they could never sign in again, not even to
  // accept an invitation back.
  if (all.length === 0 && !ssoOrgId && !requestedOrgId) { await ensureOwnOrg(userId); ({ all, open } = await reachableOrgs(userId, {})); }
  if (all.length === 0) throw Object.assign(new Error('You are no longer in this workspace. Ask for a new invitation.'), { code: 'NO_ORG' });
  const wanted = requestedOrgId ? all.find(o => o.id === requestedOrgId) : null;
  if (requestedOrgId && !wanted) throw Object.assign(new Error('You are not a member of that workspace'), { code: 'FORBIDDEN' });
  if (ssoOrgId && (!open.length || (wanted && wanted.id !== ssoOrgId))) {
    throw Object.assign(new Error('You signed in with single sign-on, which is for one workspace. To use another workspace, sign out and sign in with your own password or Google account.'), { code: 'SSO_SESSION_ORG_ONLY' });
  }
  if (wanted && !open.includes(wanted)) throw ssoRequired(wanted);
  if (!open.length) throw ssoRequired(all[0]);
  const org = wanted || open[0];
  const user = await getUser(userId);
  const token = signJwt({ sub: userId, org: org.id, role: org.role, email: user.email, ...(ssoOrgId ? { sso: ssoOrgId } : {}) });
  return { token, user, org: { id: org.id, name: org.name, slug: org.slug }, role: org.role, orgs: open, ...(ssoOrgId ? { sso: true } : {}) };
}

async function ensureOwnOrg(userId) {
  await withTransaction(async (client) => {
    // The person's row is locked: two sign-ins at once make one workspace.
    const { rows: [u] } = await client.query('SELECT id, email, name FROM users WHERE id = $1 FOR UPDATE', [userId]);
    if (!u || (await client.query('SELECT 1 FROM memberships WHERE user_id = $1 LIMIT 1', [userId])).rows.length) return;
    const label = `${u.name || u.email.split('@')[0]}'s workspace`;
    const { rows: [org] } = await client.query(`INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id`, [label, await uniqueSlug(client, label)]);
    await client.query(`INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, 'owner')`, [org.id, userId]);
  });
}

export async function createOrg(userId, name) {
  if (!name || !String(name).trim()) throw Object.assign(new Error('A workspace needs a name.'), { code: 'BAD_INPUT' });
  tooLong(name, ORG_NAME_MAX, 'The name of the new workspace');
  return withTransaction(async (client) => {
    const slug = await uniqueSlug(client, name);
    const { rows: [org] } = await client.query(`INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING ${ORG_COLS}`, [String(name).trim(), slug]);
    await client.query(`INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, 'owner')`, [org.id, userId]);
    return org;
  });
}

// A name that is given must be a name: an empty or blank one is refused (it used to keep the
// old name without a word, and the page said "Renamed"). No `name` at all changes nothing.
export const ORG_NAME_MAX = 120;
export async function updateOrg(orgId, { name }) {
  if (name !== undefined && name !== null) {
    if (typeof name !== 'string' || !name.trim()) throw Object.assign(new Error('A workspace needs a name. Type one, then press Rename.'), { code: 'BAD_INPUT' });
    if (name.trim().length > ORG_NAME_MAX) throw Object.assign(new Error(`A workspace name can have up to ${ORG_NAME_MAX} characters.`), { code: 'BAD_INPUT' });
  }
  const { rows } = await query(`UPDATE organizations SET name = COALESCE($2, name), updated_at = NOW() WHERE id = $1 RETURNING ${ORG_COLS}`, [orgId, typeof name === 'string' ? name.trim() : null]);
  return withOpenSettings(rows[0]) || null;
}

export async function listMembers(orgId) {
  const { rows } = await query(
    `SELECT u.id, u.email, u.name, m.role, m.created_at, u.access_status AS access
     FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = $1 ORDER BY m.created_at`,
    [orgId]
  );
  return rows;
}

export async function setMemberRole(orgId, userId, role) {
  if (!ROLES.includes(role)) throw Object.assign(new Error('Invalid role'), { code: 'BAD_INPUT' });
  if (role !== 'owner') {
    const { rows } = await query(`SELECT COUNT(*)::int AS n FROM memberships WHERE org_id = $1 AND role = 'owner' AND user_id <> $2`, [orgId, userId]);
    const { rows: cur } = await query(`SELECT role FROM memberships WHERE org_id = $1 AND user_id = $2`, [orgId, userId]);
    if (cur[0]?.role === 'owner' && rows[0].n === 0) throw Object.assign(new Error('A workspace needs at least one owner'), { code: 'LAST_OWNER' });
  }
  const { rows } = await query(`UPDATE memberships SET role = $3 WHERE org_id = $1 AND user_id = $2 RETURNING user_id, role`, [orgId, userId, role]);
  return rows[0] || null;
}

export async function removeMember(orgId, userId) {
  const { rows: cur } = await query(`SELECT role FROM memberships WHERE org_id = $1 AND user_id = $2`, [orgId, userId]);
  if (!cur[0]) return false;
  if (cur[0].role === 'owner') {
    const { rows } = await query(`SELECT COUNT(*)::int AS n FROM memberships WHERE org_id = $1 AND role = 'owner' AND user_id <> $2`, [orgId, userId]);
    if (rows[0].n === 0) throw Object.assign(new Error('A workspace needs at least one owner'), { code: 'LAST_OWNER' });
  }
  await query('DELETE FROM memberships WHERE org_id = $1 AND user_id = $2', [orgId, userId]);
  return { role: cur[0].role };     // truthy; the role is for the audit log
}

export async function createInvitation(orgId, invitedBy, { email, role = 'member' }) {
  const normalized = normalizeEmail(email);
  if (!/^\S+@\S+\.\S+$/.test(normalized)) throw Object.assign(new Error('That is not a whole email address.'), { code: 'BAD_EMAIL' });
  if (!ROLES.includes(role) || role === 'owner') throw Object.assign(new Error('Invite role must be admin, member or viewer'), { code: 'BAD_INPUT' });
  const { rows: already } = await query('SELECT m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = $1 AND u.email = $2', [orgId, normalized]);
  if (already.length) throw Object.assign(new Error(`${normalized} is already in this workspace. Change their role in the list of members.`), { code: 'ALREADY_MEMBER' });
  const { token, hash } = generateInviteToken();
  // One open invitation per address: a new one replaces the one before it (`replaced` says so,
  // and the link of the earlier one stops working).
  const { rowCount: replacedCount } = await query('DELETE FROM invitations WHERE org_id = $1 AND email = $2 AND accepted_at IS NULL', [orgId, normalized]);
  const { rows: [inv] } = await query(
    `INSERT INTO invitations (org_id, email, role, token_hash, invited_by, expires_at)
     VALUES ($1, $2, $3, $4, $5, NOW() + ($6 || ' days')::interval)
     RETURNING id, org_id, email, role, expires_at, created_at`,
    [orgId, normalized, role, hash, invitedBy, String(INVITE_TTL_DAYS)]
  );
  return { invitation: inv, token, replaced: replacedCount > 0 };
}

// The open (not accepted, not expired) invitation of an address in this workspace, or null.
export async function openInvitationFor(orgId, email) {
  const { rows } = await query('SELECT id, role FROM invitations WHERE org_id = $1 AND email = $2 AND accepted_at IS NULL AND expires_at > NOW() LIMIT 1', [orgId, normalizeEmail(email)]);
  return rows[0] || null;
}

export async function listInvitations(orgId) {
  const { rows } = await query(
    `SELECT id, email, role, expires_at, accepted_at, created_at FROM invitations WHERE org_id = $1 AND accepted_at IS NULL ORDER BY created_at DESC`,
    [orgId]
  );
  return rows;
}

export async function revokeInvitation(orgId, id) {
  const { rows } = await query('DELETE FROM invitations WHERE org_id = $1 AND id = $2 AND accepted_at IS NULL RETURNING id, email, role', [orgId, id]);
  return rows[0] || null;
}

export async function previewInvitation(token) {
  const { rows } = await query(
    `SELECT i.id, i.email, i.role, i.expires_at, i.accepted_at, o.name AS org_name, o.id AS org_id
     FROM invitations i JOIN organizations o ON o.id = i.org_id WHERE i.token_hash = $1`,
    [hashToken(token)]
  );
  const inv = rows[0];
  if (!inv || inv.accepted_at || new Date(inv.expires_at) < new Date()) return null;
  return inv;
}

// Accept with an existing account (userId) or by creating one (password + name).
export async function acceptInvitation(token, { userId = null, password = null, name = null } = {}) {
  const inv = await previewInvitation(token);
  if (!inv) throw Object.assign(new Error('Invitation is invalid or expired'), { code: 'INVITE_INVALID' });
  const { rows: [delivery] } = await query('SELECT mailed_only_at FROM invitations WHERE id = $1', [inv.id]);
  const mailedOnly = !!delivery?.mailed_only_at;
  return withTransaction(async (client) => {
    let uid = userId;
    if (uid) {
      // The invitation is for one email address; another signed-in user cannot use it.
      const { rows: [me] } = await client.query('SELECT email FROM users WHERE id = $1', [uid]);
      if (!me || normalizeEmail(me.email) !== normalizeEmail(inv.email)) throw Object.assign(new Error(`This invitation is for ${inv.email}. Sign in with that account to accept it.`), { code: 'INVITE_OTHER_ACCOUNT' });
    }
    if (!uid) {
      const existing = await client.query('SELECT id FROM users WHERE email = $1', [inv.email]);
      if (existing.rows[0]) {
        // Never a session for an existing account from a link alone: whoever created the
        // invitation holds its token, so this would sign them in as the invited person.
        // The owner of the account signs in and joins (acceptInvitation with userId).
        throw Object.assign(new Error('An account with this email already exists. Sign in, then open the invitation link again to join.'), { code: 'ACCOUNT_EXISTS' });
      } else {
        if (!password) throw Object.assign(new Error('Set a password to create your account'), { code: 'PASSWORD_REQUIRED' });
        tooLong(name, USER_NAME_MAX, 'Your name');
        const passwordHash = await hashPassword(password);
        const { rows: [u] } = await client.query(
          `INSERT INTO users (email, name, password_hash, last_login_at, email_verified_at, access_status) VALUES ($1, $2, $3, NOW(), $4, $5) RETURNING id`,
          // The link reached this person's inbox, which confirms the address; with no real
          // mail provider the inviter holds the link, so it confirms nothing.
          [inv.email, name || null, passwordHash, mailedOnly ? new Date() : null, newAccess()] // confirmed only if nobody but the mailbox ever had the link
        );
        uid = u.id;
      }
    }
    // Somebody who is already in keeps the role they have: an invitation lets a person in, it
    // never changes what they may do (an owner was made a viewer by one; review, 2026-11-29).
    await client.query(
      `INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, $3)
       ON CONFLICT (org_id, user_id) DO NOTHING`,
      [inv.org_id, uid, inv.role]
    );
    await client.query('UPDATE invitations SET accepted_at = NOW() WHERE id = $1', [inv.id]);
    const { rows: [now] } = await client.query('SELECT role FROM memberships WHERE org_id = $1 AND user_id = $2', [inv.org_id, uid]);
    return { userId: uid, orgId: inv.org_id, email: inv.email, role: now.role };
  });
}

export async function createApiKey(orgId, createdBy, { name, kind = 'org', scopes = [] }) {
  if (!name || !String(name).trim()) throw Object.assign(new Error('A key needs a name.'), { code: 'BAD_INPUT' });
  tooLong(name, ORG_NAME_MAX, 'The key name');
  if (!API_KEY_KINDS.includes(kind)) throw Object.assign(new Error('kind must be org, ci or worker'), { code: 'BAD_INPUT' });
  const { token, prefix, hash } = generateApiKey(kind);
  const { rows: [key] } = await query(
    `INSERT INTO api_keys (org_id, name, kind, prefix, token_hash, scopes, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, name, kind, prefix, scopes, created_at`,
    [orgId, String(name).trim(), kind, prefix, hash, scopes, createdBy]
  );
  return { key, token };
}

export async function listApiKeys(orgId) {
  const { rows } = await query(
    `SELECT id, name, kind, prefix, scopes, last_used_at, revoked_at, created_at FROM api_keys WHERE org_id = $1 ORDER BY created_at DESC`,
    [orgId]
  );
  return rows;
}

export async function revokeApiKey(orgId, id) {
  const { rows } = await query('UPDATE api_keys SET revoked_at = NOW() WHERE org_id = $1 AND id = $2 AND revoked_at IS NULL RETURNING id, name, kind', [orgId, id]);
  return rows[0] || null;
}

// The invitation's link reached the invited mailbox through a mail provider and was not
// shown to anyone else: accepting it then proves the address.
export async function markInvitationMailedOnly(invitationId) {
  await query('UPDATE invitations SET mailed_only_at = NOW() WHERE id = $1', [invitationId]);
}
