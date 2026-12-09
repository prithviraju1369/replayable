// Single sign-on (OpenID Connect) for an organization: its configuration, the email domains
// it has proven, one sign-in attempt from start to session, and who gets an account.
// The protocol itself is lib/sso.js. Routes: routes/sso.js.
//
// The rules that keep this from becoming a way into somebody else's account:
//  1. An organization chooses its own identity provider, so the provider can assert any
//     address. It is believed ONLY for addresses in a domain the organization proved it
//     runs (a DNS TXT record), never for a public mail domain, and a domain can be proven
//     by one organization at a time.
//  2. A sign-in through the provider gives a session for THAT organization and no other
//     (the session carries `sso`; identityService.issueUserToken and middleware/auth.js
//     hold it there). A person with the same address in another workspace keeps reaching
//     that one with their own password or Google account, and the provider cannot.
//  3. An existing account is linked by its address. If nobody ever confirmed that address,
//     its password is removed and its sessions ended first (the same rule as a first
//     Google sign-in): whoever typed the address at registration does not get to keep a
//     way into the account the real owner now uses.
import { newAccess } from '../lib/access.js';
import { query, withTransaction } from '../db/connection.js';
import { encrypt, decrypt } from '../lib/crypto.js';
import { issueUserToken } from './identityService.js';
import * as oidc from '../lib/sso.js';
import { ssoError, randomToken, sha256, s256, sameString } from '../lib/sso.js';

export const STATE_TTL_SECONDS = 10 * 60;      // from the redirect to the provider until it sends the person back
export const RESULT_TTL_SECONDS = 60;          // from the callback until the dashboard collects the session
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function dashboardUrl() {
  return (process.env.DASHBOARD_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

// The ONE redirect address, the same for every organization; the provider must hold exactly
// this. The dashboard's origin serves /api (nginx in production, Vite's proxy in
// development), which is also what lets the browser cookie of an attempt come back.
export function redirectUri() {
  return (process.env.SSO_CALLBACK_URL || `${dashboardUrl()}/api/auth/sso/callback`).trim();
}

async function configRow(orgId) {
  const { rows } = await query(
    `SELECT c.*, o.slug, o.name AS org_name FROM sso_configs c JOIN organizations o ON o.id = c.org_id WHERE c.org_id = $1`, [orgId]);
  return rows[0] || null;
}

const domainView = (d) => ({
  id: d.id, domain: d.domain, verified: !!d.verified_at, verifiedAt: d.verified_at, lastCheckedAt: d.last_checked_at,
  recordType: 'TXT', recordName: oidc.challengeName(d.domain), recordValue: oidc.challengeValue(d.challenge),
});

export async function listDomains(orgId) {
  const { rows } = await query('SELECT * FROM sso_domains WHERE org_id = $1 ORDER BY created_at', [orgId]);
  return rows.map(domainView);
}

async function verifiedDomains(orgId) {
  const { rows } = await query('SELECT domain FROM sso_domains WHERE org_id = $1 AND verified_at IS NOT NULL', [orgId]);
  return rows.map(r => r.domain);
}

// What the settings page shows. The client secret never leaves: only its last four characters.
export async function summary(orgId) {
  const [c, domains] = await Promise.all([configRow(orgId), listDomains(orgId)]);
  const tested = !!(c && c.last_test_ok && c.last_test_at && new Date(c.last_test_at) >= new Date(c.config_changed_at));
  const hasVerified = domains.some(d => d.verified);
  return {
    configured: !!c,
    issuer: c?.issuer || null, clientId: c?.client_id || null, clientSecretLast4: c?.client_secret_last4 || null,
    requireSso: !!c?.require_sso,
    redirectUrl: redirectUri(), scopes: oidc.SCOPES,
    domains,
    lastTest: c?.last_test_at ? { at: c.last_test_at, ok: !!c.last_test_ok, error: c.last_test_error || null, email: c.last_test_email || null, current: new Date(c.last_test_at) >= new Date(c.config_changed_at) } : null,
    // "Require SSO" may be switched on once a domain is proven and a test sign-in worked
    // with the configuration as it is now.
    canRequire: !!c && hasVerified && tested,
    cannotRequireReason: !c ? 'Save the identity provider first.' : !hasVerified ? 'Verify an email domain first.' : !tested ? 'Run "Test sign-in" successfully first.' : null,
  };
}

// Save the provider. The issuer's discovery document is read first, so a wrong address
// fails here and not on somebody's first sign-in. Changing the issuer or the client id
// needs the secret typed again: otherwise an admin could point the stored secret, which
// they cannot read, at a server of their own.
export async function saveConfig(orgId, { issuer, clientId, clientSecret } = {}) {
  const cid = String(clientId || '').trim();
  const secret = String(clientSecret || '').trim();
  if (!cid || cid.length > 300) throw ssoError('BAD_INPUT', 'The client id is required.');
  const existing = await configRow(orgId);
  const discovery = await oidc.discover(issuer, { fresh: true });
  const changesIdentity = !existing || existing.issuer !== discovery.issuer || existing.client_id !== cid;
  if (changesIdentity && !secret) throw ssoError('BAD_INPUT', existing ? 'Enter the client secret again when the issuer or the client id changes.' : 'The client secret is required.');
  if (secret.length > 2000) throw ssoError('BAD_INPUT', 'The client secret is too long.');
  if (!existing) {
    await query(
      `INSERT INTO sso_configs (org_id, issuer, client_id, client_secret_enc, client_secret_last4) VALUES ($1, $2, $3, $4, $5)`,
      [orgId, discovery.issuer, cid, encrypt(secret), secret.slice(-4)]);
  } else if (changesIdentity || secret) {
    // A changed provider has not been tested: single sign-on stops being required until it has.
    await query(
      `UPDATE sso_configs SET issuer = $2, client_id = $3, client_secret_enc = COALESCE($4, client_secret_enc), client_secret_last4 = COALESCE($5, client_secret_last4),
              require_sso = false, config_changed_at = NOW(), updated_at = NOW() WHERE org_id = $1`,
      [orgId, discovery.issuer, cid, secret ? encrypt(secret) : null, secret ? secret.slice(-4) : null]);
  }
  return summary(orgId);
}

export async function deleteConfig(orgId) {
  await query('DELETE FROM sso_configs WHERE org_id = $1', [orgId]);
  await query('DELETE FROM sso_states WHERE org_id = $1', [orgId]);
  return summary(orgId);
}

export async function setRequire(orgId, on) {
  if (on) {
    const s = await summary(orgId);
    if (!s.canRequire) throw ssoError('SSO_NOT_READY', s.cannotRequireReason);
  }
  await query('UPDATE sso_configs SET require_sso = $2, updated_at = NOW() WHERE org_id = $1', [orgId, !!on]);
  return summary(orgId);
}

export async function addDomain(orgId, input) {
  const domain = oidc.normalizeDomain(input);
  const { rows: taken } = await query('SELECT 1 FROM sso_domains WHERE domain = $1 AND verified_at IS NOT NULL AND org_id <> $2', [domain, orgId]);
  if (taken.length) throw ssoError('DOMAIN_TAKEN', `${domain} is already verified by another workspace.`);
  await query(
    `INSERT INTO sso_domains (org_id, domain, challenge) VALUES ($1, $2, $3) ON CONFLICT (org_id, domain) DO NOTHING`,
    [orgId, domain, randomToken(24)]);
  return listDomains(orgId);
}

// The "Check" button: look for our value in the domain's DNS and, when it is there, mark
// the domain as proven. One organization per proven domain (unique index).
export async function checkDomain(orgId, id) {
  if (!UUID.test(String(id))) throw ssoError('NOT_FOUND', 'Domain not found');
  const { rows } = await query('SELECT * FROM sso_domains WHERE id = $1 AND org_id = $2', [id, orgId]);
  const d = rows[0];
  if (!d) throw ssoError('NOT_FOUND', 'Domain not found');
  const result = await oidc.domainHasChallenge(d.domain, oidc.challengeValue(d.challenge));
  if (!result.found) {
    // A record that is gone does not un-prove a domain by itself; removing the domain does.
    await query('UPDATE sso_domains SET last_checked_at = NOW() WHERE id = $1', [id]);
    return { verified: !!d.verified_at, found: false, reason: result.reason, domains: await listDomains(orgId) };
  }
  try {
    await query('UPDATE sso_domains SET verified_at = COALESCE(verified_at, NOW()), last_checked_at = NOW() WHERE id = $1', [id]);
  } catch (err) {
    if (err.code === '23505') throw ssoError('DOMAIN_TAKEN', `${d.domain} is already verified by another workspace.`);
    throw err;
  }
  return { verified: true, found: true, domains: await listDomains(orgId) };
}

export async function removeDomain(orgId, id) {
  if (!UUID.test(String(id))) throw ssoError('NOT_FOUND', 'Domain not found');
  const { rows } = await query('SELECT * FROM sso_domains WHERE id = $1 AND org_id = $2', [id, orgId]);
  const d = rows[0];
  if (!d) throw ssoError('NOT_FOUND', 'Domain not found');
  if (d.verified_at) {
    const { rows: [state] } = await query(
      `SELECT (SELECT require_sso FROM sso_configs WHERE org_id = $1) AS required,
              (SELECT COUNT(*)::int FROM sso_domains WHERE org_id = $1 AND verified_at IS NOT NULL) AS verified`, [orgId]);
    if (state.required && state.verified <= 1) throw ssoError('SSO_NOT_READY', 'Single sign-on is required here and this is the only verified domain. Turn off "Require SSO" first.');
  }
  await query('DELETE FROM sso_domains WHERE id = $1 AND org_id = $2', [id, orgId]);
  return listDomains(orgId);
}

const notAvailable = () => ssoError('SSO_NOT_AVAILABLE', 'Single sign-on is not set up for this address.');

// Which organization a sign-in is for: the one that proved the address's domain, or one
// named by its short name or id. The answer depends on the domain only, never on whether
// the address has an account.
async function orgForStart({ email, org }) {
  if (org) {
    const key = String(org).trim().toLowerCase();
    const { rows } = await query(`SELECT id FROM organizations WHERE ${UUID.test(key) ? 'id = $1' : 'slug = $1'}`, [key]);
    return rows[0]?.id || null;
  }
  const address = String(email || '').trim().toLowerCase();
  const at = address.lastIndexOf('@');
  if (at < 1) return null;
  const { rows } = await query('SELECT org_id FROM sso_domains WHERE domain = $1 AND verified_at IS NOT NULL', [address.slice(at + 1)]);
  return rows[0]?.org_id || null;
}

// A path on the dashboard to go back to after signing in. Never an address: "//host" and
// "/\host" are how a path turns into one.
export function safeReturnPath(value) {
  const s = String(value || '');
  if (!s.startsWith('/') || s.startsWith('//') || s.includes('\\') || /[\u0000-\u001f]/.test(s) || s.length > 2000) return '/';
  return s;
}

// Start an attempt: remember state, nonce and the PKCE secret on the server, tie the attempt
// to this browser with a cookie value, and answer where to send the person.
export async function begin({ email = null, org = null, pageChallenge = null, returnTo = '/', purpose = 'login' } = {}) {
  const orgId = await orgForStart({ email, org });
  const c = orgId ? await configRow(orgId) : null;
  if (!c) throw notAvailable();
  if (purpose === 'login') {
    if (!(await verifiedDomains(orgId)).length) throw notAvailable();
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(String(pageChallenge || ''))) throw ssoError('BAD_INPUT', 'Start the sign-in from the sign-in page.');
  }
  const discovery = await oidc.discover(c.issuer);
  const state = randomToken(32), nonce = randomToken(32), codeVerifier = randomToken(48), browser = randomToken(32);
  await query(`DELETE FROM sso_states WHERE expires_at < NOW() - interval '1 day'`);
  await query(
    `INSERT INTO sso_states (state_hash, browser_hash, org_id, purpose, nonce, code_verifier, issuer, client_id, page_challenge, return_to, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW() + ($11 || ' seconds')::interval)`,
    [sha256(state), sha256(browser), orgId, purpose, nonce, codeVerifier, c.issuer, c.client_id, purpose === 'login' ? pageChallenge : null, safeReturnPath(returnTo), String(STATE_TTL_SECONDS)]);
  const loginHint = email && /^[^\s@]+@[^\s@]+$/.test(String(email).trim()) ? String(email).trim().toLowerCase() : null;
  return {
    url: oidc.authorizationUrl(discovery, { clientId: c.client_id, redirectUri: redirectUri(), state, nonce, codeVerifier, loginHint }),
    cookieName: cookieNameFor(state), cookieValue: browser, maxAge: STATE_TTL_SECONDS,
  };
}

// Each attempt has its own cookie, so two tabs signing in at once do not undo each other.
export const cookieNameFor = (state) => `al_sso_${sha256(state).slice(0, 16)}`;

async function recordTest(orgId, { ok, error = null, email = null }) {
  await query('UPDATE sso_configs SET last_test_at = NOW(), last_test_ok = $2, last_test_error = $3, last_test_email = $4 WHERE org_id = $1', [orgId, ok, error, email]);
}

// The provider sent the person back. Everything is checked here; on success a sign-in gets
// a one-time code for the dashboard to exchange, a test only records that it worked.
// Returns { purpose, ok, error?, resultCode?, returnTo? } and never throws for a refusal.
export async function finish({ state, code, providerError = null, cookieValue = null }) {
  const refused = (purpose, err) => ({ purpose, ok: false, error: err.code?.startsWith?.('SSO_') ? err.code : 'SSO_FAILED', message: err.message });
  const { rows } = state ? await query('SELECT * FROM sso_states WHERE state_hash = $1', [sha256(state)]) : { rows: [] };
  const attempt = rows[0];
  // An unknown state, or a state arriving in a browser that did not start it: nothing is
  // used up, so a link sent to somebody else cannot spend (or complete) a person's attempt.
  if (!attempt || !cookieValue || !sameString(sha256(cookieValue), attempt.browser_hash)) return refused('login', ssoError('SSO_STATE_INVALID', 'This sign-in link is not valid in this browser. Start again.'));
  const { rowCount } = await query('UPDATE sso_states SET used_at = NOW() WHERE id = $1 AND used_at IS NULL AND expires_at > NOW()', [attempt.id]);
  if (!rowCount) return refused(attempt.purpose, ssoError('SSO_STATE_INVALID', 'This sign-in attempt was already used or has expired. Start again.'));
  const { purpose, org_id: orgId } = attempt;
  try {
    if (providerError || !code) throw ssoError('SSO_PROVIDER_REFUSED', 'The identity provider did not complete the sign-in.');
    const c = await configRow(orgId);
    if (!c) throw notAvailable();
    // The provider was changed while this attempt was on its way: it does not count.
    if (c.issuer !== attempt.issuer || c.client_id !== attempt.client_id) throw ssoError('SSO_STATE_INVALID', 'The single sign-on settings changed during this attempt. Start again.');
    const discovery = await oidc.discover(c.issuer);
    const { idToken } = await oidc.exchangeCode(discovery, { clientId: c.client_id, clientSecret: decrypt(c.client_secret_enc), code: String(code), redirectUri: redirectUri(), codeVerifier: attempt.code_verifier });
    const claims = await oidc.verifyIdToken(idToken, { issuer: discovery.issuer, clientId: c.client_id, jwksUri: discovery.jwksUri, nonce: attempt.nonce });
    const who = oidc.emailFromClaims(claims);
    const domains = await verifiedDomains(orgId);
    if (!domains.includes(who.domain)) {
      throw ssoError('SSO_EMAIL_DOMAIN', domains.length
        ? 'The identity provider signed in an address outside the email domains this workspace has verified.'
        : 'This workspace has not verified an email domain yet.', { email: who.email });
    }
    if (purpose === 'test') {
      await recordTest(orgId, { ok: true, email: who.email });
      return { purpose, ok: true };
    }
    const { userId } = await provision({ orgId, email: who.email, name: who.name, subject: who.subject });
    const resultCode = randomToken(32);
    await query(
      `UPDATE sso_states SET result_code_hash = $2, result_user_id = $3, result_expires_at = NOW() + ($4 || ' seconds')::interval WHERE id = $1`,
      [attempt.id, sha256(resultCode), userId, String(RESULT_TTL_SECONDS)]);
    return { purpose, ok: true, resultCode, returnTo: attempt.return_to || '/' };
  } catch (err) {
    if (!err.code?.startsWith?.('SSO_')) console.error('sso callback error:', err);
    if (purpose === 'test') await recordTest(orgId, { ok: false, error: `${err.code?.startsWith?.('SSO_') ? err.code : 'SSO_FAILED'}: ${err.code?.startsWith?.('SSO_') ? err.message : 'Unexpected error'}`, email: err.email || null }).catch(() => {});
    return refused(purpose, err);
  }
}

// The dashboard collects its session: the one-time code from the callback, plus the value
// only the page that started the attempt holds (so a code in a link sent to someone else
// signs nobody in). The session is for the organization of the attempt, and only that one.
export async function exchange({ code, verifier }) {
  const invalid = () => ssoError('SSO_CODE_INVALID', 'This sign-in has expired or was already completed. Start again.');
  if (!code || !verifier) throw invalid();
  const { rows } = await query(
    `UPDATE sso_states SET result_used_at = NOW() WHERE result_code_hash = $1 AND result_used_at IS NULL AND result_expires_at > NOW()
     RETURNING org_id, result_user_id, page_challenge, return_to`, [sha256(String(code))]);
  const done = rows[0];
  if (!done || !done.page_challenge || !sameString(s256(String(verifier)), done.page_challenge)) throw invalid();
  const session = await issueUserToken(done.result_user_id, done.org_id, { ssoOrgId: done.org_id });
  return { session, returnTo: safeReturnPath(done.return_to) };
}

// Who the person is here. Just-in-time: the first sign-in of an address in a proven domain
// creates the account and the membership.
//  - A pending invitation of this organization to the same address decides the role (the
//    provider has now shown who holds the address, as the emailed link would have).
//  - Otherwise `member`.
//  - An existing member keeps the role they have.
export async function provision({ orgId, email, name = null, subject = null }) {
  return withTransaction(async (client) => {
    // One sign-in at a time per organization decides about seats.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`sso-seat:${orgId}`]);
    let created = false;
    let { rows: [user] } = await client.query('SELECT id, email_verified_at FROM users WHERE email = $1 FOR UPDATE', [email]);
    if (!user) {
      ({ rows: [user] } = await client.query(
        `INSERT INTO users (email, name, last_login_at, email_verified_at, access_status) VALUES ($1, $2, NOW(), NOW(), $3) RETURNING id, email_verified_at`, [email, name, newAccess()]));
      created = true;
    } else if (!user.email_verified_at) {
      // Nobody ever confirmed this address: whatever password is on the account may be a
      // stranger's. It goes, with every session it opened; the provider has now vouched.
      await client.query(
        `UPDATE users SET password_hash = NULL, email_verified_at = NOW(), sessions_valid_after = NOW(), last_login_at = NOW(), name = COALESCE(name, $2) WHERE id = $1`, [user.id, name]);
      await client.query('UPDATE email_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [user.id]);
    } else {
      await client.query('UPDATE users SET last_login_at = NOW(), name = COALESCE(name, $2) WHERE id = $1', [user.id, name]);
    }
    const { rows: [member] } = await client.query('SELECT role FROM memberships WHERE org_id = $1 AND user_id = $2', [orgId, user.id]);
    if (member) {
      await client.query('UPDATE memberships SET sso_subject = $3, sso_last_login_at = NOW() WHERE org_id = $1 AND user_id = $2', [orgId, user.id, subject]);
      return { userId: user.id, role: member.role, created, joined: false };
    }
    let role;
    const { rows: [invited] } = await client.query(
      `SELECT id, role FROM invitations WHERE org_id = $1 AND email = $2 AND accepted_at IS NULL AND expires_at > NOW() ORDER BY created_at DESC LIMIT 1`, [orgId, email]);
    if (invited) {
      role = invited.role;
      await client.query('UPDATE invitations SET accepted_at = NOW() WHERE org_id = $1 AND email = $2 AND accepted_at IS NULL', [orgId, email]);
    } else {
      role = 'member';
    }
    await client.query(
      `INSERT INTO memberships (org_id, user_id, role, sso_subject, sso_last_login_at) VALUES ($1, $2, $3, $4, NOW())`, [orgId, user.id, role, subject]);
    return { userId: user.id, role, created, joined: true };
  });
}
