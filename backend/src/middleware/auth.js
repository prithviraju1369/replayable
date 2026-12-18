import crypto from 'crypto';
// Three credential kinds, one `req.auth` shape:
//   user   — JWT issued by /api/auth/*; carries the user and the organization in use
//   apikey — `qa_<kind>_…` organization key (kind org | ci | worker) looked up by hash
//   system — RUNNER_KEY: trusted infrastructure (hosted runner callbacks); not tied to an org
// Legacy QA_DASHBOARD_KEY / QA_CI_KEY still work but are scoped to the Default org so
// existing installs keep running until they create real accounts.
import { query } from '../db/connection.js';
import { verifyJwt, looksLikeJwt, looksLikeApiKey, hashToken } from '../lib/tokens.js';

// Same text as services/oauthService.js ACCESS_PREFIX (not imported: this file loads without a database in tests).
export const OAUTH_ACCESS_PREFIX = 'qa_mcp_';

// Injection point for unit tests (no database): override query / defaultOrgId.
export const deps = { query: (...a) => query(...a), defaultOrgId: (...a) => defaultOrgId(...a) };

let defaultOrgCache = { id: null, at: 0 };
const LAST_USED_THROTTLE_MS = 60_000;
const lastUsedStamp = new Map();

export async function defaultOrgId() {
  if (defaultOrgCache.id && Date.now() - defaultOrgCache.at < 300_000) return defaultOrgCache.id;
  const { rows } = await query(`SELECT id FROM organizations WHERE slug = 'default'`);
  defaultOrgCache = { id: rows[0]?.id || null, at: Date.now() };
  return defaultOrgCache.id;
}

function bearer(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : null;
}

// Constant-time comparison of two secrets of any length.
function sameSecret(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

export async function resolveAuth(token) {
  if (!token) return null;

  if (looksLikeJwt(token)) {
    const payload = verifyJwt(token);
    if (!payload || !payload.sub || !payload.org) return null;
    // The token says who and which organization; the ROLE is read from the membership
    // on every request. A member who was removed or demoted yesterday holds a token that
    // is valid for a week, and it must stop working (or lose its role) at once.
    const { rows } = await deps.query(
      `SELECT m.role, u.access_status, u.email_verified_at IS NOT NULL AS email_verified, EXTRACT(EPOCH FROM u.sessions_valid_after) AS valid_after,
              EXISTS (SELECT 1 FROM sso_configs c WHERE c.org_id = m.org_id AND c.require_sso) AS sso_required
       FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.user_id = $1 AND m.org_id = $2`, [payload.sub, payload.org]);
    if (!rows[0]) return null;
    // Sessions issued before a password reset (or before the account was claimed again)
    // are over, however long the token itself would still be valid.
    if (rows[0].valid_after != null && Number(payload.iat) < Math.floor(Number(rows[0].valid_after))) return null;
    // Single sign-on (services/ssoService.js). A session that came through an organization's
    // identity provider carries `sso` = that organization and is good for it alone. Where
    // an organization requires single sign-on, any other session is refused at once, also
    // one issued before the switch was turned on; an owner is let in so a broken provider
    // can be repaired, and so is a run-only session the server itself cut for a person.
    if (payload.sso && payload.sso !== payload.org) return null;
    if (!payload.sso && !payload.scope && rows[0].sso_required && rows[0].role !== 'owner') return null;
    // `scope` marks a session cut down to one job (the cloud agent's runner: 'agent-run');
    // middleware/keyScope.js holds it to that job's routes.
    return { type: 'user', userId: payload.sub, orgId: payload.org, role: rows[0].role || 'member', email: payload.email, emailVerified: rows[0].email_verified !== false, access: rows[0].access_status, ...(payload.sso ? { ssoOrgId: String(payload.sso) } : {}), ...(payload.scope ? { scope: String(payload.scope), scopeRun: payload.run || null } : {}) };
  }

  // A token an assistant app got through the standard sign-in (services/oauthService.js).
  // It acts for one person in one organization and stops at once when the connection is
  // removed, the person leaves the organization, or the person resets their password
  // (a connection approved before `sessions_valid_after` is over, like a session from then). Treated as a machine key of kind 'mcp':
  // middleware/keyScope.js holds it to reading and starting runs.
  if (token.startsWith(OAUTH_ACCESS_PREFIX)) {
    const { rows } = await deps.query(
      `SELECT g.id, g.org_id, g.user_id, m.role AS person_role, u.access_status FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id
         JOIN memberships m ON m.user_id = g.user_id AND m.org_id = g.org_id
         JOIN users u ON u.id = g.user_id
       WHERE t.token_hash = $1 AND t.kind = 'access' AND t.expires_at > NOW() AND g.revoked_at IS NULL
         AND (u.sessions_valid_after IS NULL OR u.sessions_valid_after <= g.created_at)`, [hashToken(token)]);
    const grant = rows[0];
    if (!grant) return null;
    const stamp = lastUsedStamp.get(grant.id) || 0;
    if (Date.now() - stamp > LAST_USED_THROTTLE_MS) {
      lastUsedStamp.set(grant.id, Date.now());
      Promise.resolve(deps.query('UPDATE oauth_grants SET last_used_at = NOW() WHERE id = $1', [grant.id])).catch(() => {});
    }
    // `forUserId`, not `userId`: nothing that asks "is a person signed in" may say yes.
    return { type: 'apikey', keyId: null, grantId: grant.id, forUserId: grant.user_id, orgId: grant.org_id, kind: 'mcp', scopes: [], role: 'member',
      // What the person who connected the app is NOW: an app acts for them and may do no
      // more than they may (a viewer's app only reads, middleware/viewOnly.js).
      personRole: grant.person_role || 'member', access: grant.access_status };
  }

  if (looksLikeApiKey(token)) {
    const { rows } = await deps.query(
      // A key is as good as the person who made it and the workspace it is for: it stops with
      // its maker's access, and when nobody of the workspace is let in (middleware/access.js).
      `SELECT k.id, k.org_id, k.kind, k.scopes,
              CASE WHEN c.id IS NOT NULL AND c.access_status <> 'approved' THEN c.access_status
                   -- Everybody of the workspace removed: 'declined', so the key stops also while sign-up is open.
                   WHEN EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = k.org_id)
                        AND NOT EXISTS (SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = k.org_id AND u.access_status <> 'declined') THEN 'declined'
                   WHEN EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = k.org_id)
                        AND NOT EXISTS (SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = k.org_id AND u.access_status = 'approved') THEN 'pending'
                   ELSE 'approved' END AS access_status
       FROM api_keys k LEFT JOIN users c ON c.id = k.created_by WHERE k.token_hash = $1 AND k.revoked_at IS NULL`,
      [hashToken(token)]
    );
    const key = rows[0];
    if (!key) return null;
    const stamp = lastUsedStamp.get(key.id) || 0;
    if (Date.now() - stamp > LAST_USED_THROTTLE_MS) {
      lastUsedStamp.set(key.id, Date.now());
      Promise.resolve(deps.query('UPDATE api_keys SET last_used_at = NOW() WHERE id = $1', [key.id])).catch(() => {});
    }
    return { type: 'apikey', keyId: key.id, orgId: key.org_id, kind: key.kind, scopes: key.scopes || [], role: key.kind === 'worker' ? 'worker' : 'member', access: key.access_status };
  }

  if (process.env.RUNNER_KEY && sameSecret(token, process.env.RUNNER_KEY)) {
    return { type: 'system', orgId: null, role: 'system' };
  }

  const legacy = [process.env.QA_DASHBOARD_KEY, process.env.QA_CI_KEY].filter(Boolean);
  if (legacy.some(k => sameSecret(token, k))) {
    const orgId = await deps.defaultOrgId();
    if (!orgId) return null;
    return { type: 'legacy', orgId, role: 'owner' };
  }

  return null;
}

export async function requireAuth(req, res, next) {
  try {
    const auth = await resolveAuth(bearer(req));
    // `hint` is for a program or an agent reading the answer: how to authenticate, in words.
    // An MCP app reads this header to find out how a person signs in (RFC 9728).
    if (!auth && String(req.originalUrl || '').split('?')[0].replace(/\/+$/, '') === '/api/mcp') {
      const base = (process.env.DASHBOARD_URL || 'http://localhost:3000').replace(/\/+$/, '');
      res.set('WWW-Authenticate', `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/api/mcp"${bearer(req) ? ', error="invalid_token"' : ''}`);
    }
    if (!auth) return res.status(401).json({ ok: false, error: 'Unauthorized', hint: 'Send "Authorization: Bearer <API key or session token>". Keys are created under Settings, API keys. See http://localhost:3000/docs' });
    req.auth = auth;
    req.orgId = auth.orgId;
    return next();
  } catch (err) {
    console.error('auth error:', err.message);
    return res.status(500).json({ ok: false, error: 'Authentication failed' });
  }
}

// Routes that manage the organization itself (members, keys, billing).
export function requireRole(...roles) {
  return (req, res, next) => {
    if (req.auth?.type === 'legacy') return next();
    if (req.auth?.type !== 'user') return res.status(403).json({ ok: false, error: 'Sign in as a user to do this' });
    if (!roles.includes(req.auth.role)) return res.status(403).json({ ok: false, error: `Requires role: ${roles.join(' or ')}` });
    return next();
  };
}

export function requireOrg(req, res, next) {
  if (!req.orgId) return res.status(403).json({ ok: false, error: 'This credential is not tied to a workspace' });
  return next();
}

// Where verification is required, an account whose address is not confirmed can sign in,
// see who it is and ask for the link again, and nothing else: it cannot record, run,
// invite, create keys or pay until the address is proven to be its owner's.
const UNVERIFIED_MAY = [/^\/auth\/me$/, /^\/auth\/verify-email\/resend$/];
export function requireVerifiedEmail(isRequired) {
  return (req, res, next) => {
    if (req.auth?.type !== 'user' || req.auth.emailVerified !== false || !isRequired()) return next();
    if (UNVERIFIED_MAY.some(re => re.test(req.path))) return next();
    return res.status(403).json({ ok: false, code: 'EMAIL_UNVERIFIED', error: 'Confirm your email address to continue. We sent you a link; you can ask for a new one.' });
  };
}
