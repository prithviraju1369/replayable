// Standard sign-in (OAuth 2.1 with PKCE) for the MCP server, the way assistant apps expect
// it: the app is given only https://<dashboard>/api/mcp, gets a 401 that points at the
// metadata, registers itself, sends the person to /oauth/authorize in the dashboard, and
// exchanges the code it gets back for tokens. What a token may do is decided where every
// other credential is judged: middleware/auth.js (kind 'mcp') and middleware/keyScope.js.
//
// Rules that matter here:
//  - Anybody can register an app, under any name. The approval page therefore shows where
//    the person will be sent back to, and a redirect address must match the registration
//    exactly (only the port of an address on the person's own machine may differ).
//  - A code is used once, within 5 minutes, by the app it was issued to, with the PKCE
//    proof. A second use ends the connection the first use made.
//  - Access tokens last an hour. A refresh token is used once and replaced; using an old
//    one again (beyond a short allowance for a retry) ends the connection.
//  - Only hashes are stored.
import crypto from 'crypto';
import { query as dbQuery, withTransaction } from '../db/connection.js';
import { hashToken } from '../lib/tokens.js';

export const deps = { query: (...a) => dbQuery(...a) };
const query = (...a) => deps.query(...a);

export const ACCESS_PREFIX = 'qa_mcp_';
export const REFRESH_PREFIX = 'qa_mcpr_';
export const SCOPE = 'mcp';
export const ACCESS_TTL_S = 3600;
export const REFRESH_TTL_S = 90 * 24 * 3600;
export const CODE_TTL_S = 300;
const REFRESH_RETRY_GRACE_S = 60;

export class OAuthError extends Error {
  constructor(error, description, status = 400) { super(description || error); this.error = error; this.description = description || error; this.status = status; }
}

export const issuer = (env = process.env) => (env.DASHBOARD_URL || 'http://localhost:3000').replace(/\/+$/, '');
export const resourceUrl = (env = process.env) => `${issuer(env)}/api/mcp`;
export const resourceMetadataUrl = (env = process.env) => `${issuer(env)}/.well-known/oauth-protected-resource/api/mcp`;

export function serverMetadata(env = process.env) {
  const base = issuer(env);
  return {
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/api/oauth/token`,
    registration_endpoint: `${base}/api/oauth/register`,
    revocation_endpoint: `${base}/api/oauth/revoke`,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    revocation_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    scopes_supported: [SCOPE],
    authorization_response_iss_parameter_supported: true,
    service_documentation: 'http://localhost:3000/docs',
  };
}

export function resourceMetadata(env = process.env) {
  return {
    resource: resourceUrl(env),
    authorization_servers: [issuer(env)],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ['header'],
    resource_name: 'Replayable',
    resource_documentation: 'http://localhost:3000/docs',
  };
}

// ---- pure rules ---------------------------------------------------------------------

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
// Schemes a browser would run or open as a document: never a place to send a code.
const REFUSED_SCHEMES = new Set(['javascript:', 'data:', 'file:', 'vbscript:', 'blob:', 'about:', 'chrome:', 'view-source:', 'ws:', 'wss:', 'ftp:', 'mailto:', 'tel:', 'sms:']);

// Where an app may ask to be sent back to: an https address, an address on the person's
// own machine, or the app's own link type (cursor://…, vscode://…). Returns the address
// in one form, or null.
export function cleanRedirectUri(value) {
  if (typeof value !== 'string' || value.length > 600 || /[\s<>"\\^`{|}]/.test(value) || /[\u0000-\u001f\u007f]/.test(value)) return null;
  let u;
  try { u = new URL(value); } catch { return null; }
  if (u.hash || u.username || u.password) return null;
  if (REFUSED_SCHEMES.has(u.protocol)) return null;
  if (u.protocol === 'https:') return u.hostname ? value : null;
  if (u.protocol === 'http:') return LOOPBACK.has(u.hostname) ? value : null;
  // An app's own link type. A dot or a hyphen is not required: cursor:// has neither.
  return /^[a-z][a-z0-9+.-]{1,40}:$/.test(u.protocol) ? value : null;
}

const isLoopback = (u) => u.protocol === 'http:' && LOOPBACK.has(u.hostname);

// Exactly a registered address; for an address on the person's own machine the port may
// differ (native apps listen on whatever port is free, RFC 8252).
export function redirectAllowed(registered, requested) {
  if (typeof requested !== 'string' || !Array.isArray(registered)) return false;
  if (registered.includes(requested)) return true;
  let want;
  try { want = new URL(requested); } catch { return false; }
  if (!isLoopback(want) || cleanRedirectUri(requested) == null) return false;
  return registered.some((r) => {
    try { const have = new URL(r); return isLoopback(have) && have.hostname === want.hostname && have.pathname === want.pathname && have.search === want.search; } catch { return false; }
  });
}

// What the approval page says about where the person goes next.
export function describeRedirect(uri) {
  try {
    const u = new URL(uri);
    if (isLoopback(u)) return { kind: 'device', label: 'an app on this computer' };
    if (u.protocol === 'https:') return { kind: 'web', label: u.host };
    return { kind: 'app', label: `the app that opens ${u.protocol}// links` };
  } catch { return { kind: 'web', label: 'an unknown address' }; }
}

const cleanText = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export function pkceMatches(verifier, challenge) {
  if (typeof verifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  const made = crypto.createHash('sha256').update(verifier).digest('base64url');
  const a = Buffer.from(made), b = Buffer.from(String(challenge || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// `resource` names what the token is for. Ours are only ever for this server.
export function resourceAccepted(resource, env = process.env) {
  if (resource == null || resource === '') return true;
  const base = issuer(env), r = String(resource).replace(/\/+$/, '');
  return r === base || r === `${base}/api/mcp` || r === `${base}/api`;
}

const mint = (prefix) => { const token = `${prefix}${crypto.randomBytes(32).toString('base64url')}`; return { token, hash: hashToken(token) }; };

// ---- registration -------------------------------------------------------------------

export async function registerClient(body = {}) {
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris : null;
  if (!uris || uris.length === 0 || uris.length > 10) throw new OAuthError('invalid_redirect_uri', 'redirect_uris must list 1 to 10 addresses');
  const clean = uris.map(cleanRedirectUri);
  if (clean.some((u) => u == null)) throw new OAuthError('invalid_redirect_uri', 'Each redirect address must be https, an http address on localhost, or the app\'s own link type, without a fragment');
  const grants = Array.isArray(body.grant_types) ? body.grant_types : ['authorization_code', 'refresh_token'];
  if (!grants.includes('authorization_code') || grants.some((g) => g !== 'authorization_code' && g !== 'refresh_token')) throw new OAuthError('invalid_client_metadata', 'Only the authorization_code and refresh_token grants are offered');
  if (Array.isArray(body.response_types) && body.response_types.some((t) => t !== 'code')) throw new OAuthError('invalid_client_metadata', 'Only the code response type is offered');
  const method = body.token_endpoint_auth_method ?? 'none';
  if (!['none', 'client_secret_post', 'client_secret_basic'].includes(method)) throw new OAuthError('invalid_client_metadata', 'token_endpoint_auth_method must be none, client_secret_post or client_secret_basic');
  const name = cleanText(body.client_name, 80) || 'An app';
  let clientUri = null;
  if (typeof body.client_uri === 'string') { try { const u = new URL(body.client_uri); if (u.protocol === 'https:') clientUri = u.href.slice(0, 300); } catch { /* not kept */ } }

  const clientId = `mcp_${crypto.randomBytes(18).toString('base64url')}`;
  const secret = method === 'none' ? null : crypto.randomBytes(32).toString('base64url');
  await query(`INSERT INTO oauth_clients (client_id, name, redirect_uris, client_uri, secret_hash) VALUES ($1, $2, $3::jsonb, $4, $5)`,
    [clientId, name, JSON.stringify(clean), clientUri, secret ? hashToken(secret) : null]);
  return {
    client_id: clientId, client_id_issued_at: Math.floor(Date.now() / 1000),
    ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
    client_name: name, redirect_uris: clean, ...(clientUri ? { client_uri: clientUri } : {}),
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
    token_endpoint_auth_method: method, scope: SCOPE,
  };
}

export async function findClient(clientId) {
  if (typeof clientId !== 'string' || !/^[A-Za-z0-9_-]{4,80}$/.test(clientId)) return null;
  const { rows } = await query(`SELECT client_id, name, redirect_uris, client_uri, secret_hash FROM oauth_clients WHERE client_id = $1`, [clientId]);
  return rows[0] || null;
}

// ---- the approval -------------------------------------------------------------------

// Judges an authorization request. Answers what the approval page needs, or how it fails:
// `returnTo` is set only when the app and its address are known, because only then may the
// person (and the reason) be sent back to it.
export async function inspectRequest(p = {}) {
  const client = await findClient(p.client_id);
  if (!client) return { valid: false, error: 'This app is not known here. Start the connection again from the app.' };
  if (!redirectAllowed(client.redirect_uris, p.redirect_uri)) return { valid: false, error: 'The address this app wants to send you back to is not one it registered. Nothing was connected.' };
  const base = { client: { name: client.name, uri: client.client_uri }, redirect: describeRedirect(p.redirect_uri) };
  const refuse = (error, description) => ({ ...base, valid: false, error: description, returnTo: backTo(p.redirect_uri, { error, error_description: description, state: p.state }) });
  if (p.response_type !== 'code') return refuse('unsupported_response_type', 'This app asked for a kind of sign-in that is not offered.');
  if (typeof p.code_challenge !== 'string' || !/^[A-Za-z0-9_-]{43,128}$/.test(p.code_challenge) || (p.code_challenge_method ?? 'plain') !== 'S256') return refuse('invalid_request', 'This app did not send the proof (PKCE, S256) that keeps the sign-in safe.');
  if (!resourceAccepted(p.resource)) return refuse('invalid_target', 'This app asked for access to a different service.');
  if (p.state != null && String(p.state).length > 2000) return refuse('invalid_request', 'The request is too long.');
  return { ...base, valid: true };
}

export function backTo(redirectUri, params) {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') u.searchParams.set(k, String(v));
  u.searchParams.set('iss', issuer());
  return u.href;
}

// The signed-in person's answer. Returns where to send the browser.
export async function decide({ params = {}, allow, userId, orgId }) {
  const seen = await inspectRequest(params);
  if (!seen.valid) { const e = new OAuthError('invalid_request', seen.error); e.returnTo = seen.returnTo || null; throw e; }
  if (!allow) return { redirect: backTo(params.redirect_uri, { error: 'access_denied', error_description: 'The person did not allow the connection.', state: params.state }) };
  const { token: code, hash } = mint('');
  await query(`INSERT INTO oauth_codes (code_hash, client_id, user_id, org_id, redirect_uri, code_challenge, scope, expires_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, NOW() + ($8 || ' seconds')::interval)`,
    [hash, params.client_id, userId, orgId, params.redirect_uri, params.code_challenge, SCOPE, String(CODE_TTL_S)]);
  return { redirect: backTo(params.redirect_uri, { code, state: params.state }), approved: { clientId: params.client_id, app: seen.client?.name || null, returnsTo: seen.redirect?.label || null } };
}

// ---- tokens -------------------------------------------------------------------------

async function authenticateClient(clientId, clientSecret) {
  const client = await findClient(clientId);
  if (!client) throw new OAuthError('invalid_client', 'Unknown client', 401);
  if (client.secret_hash) {
    const given = Buffer.from(hashToken(clientSecret || '')), kept = Buffer.from(client.secret_hash);
    if (!clientSecret || given.length !== kept.length || !crypto.timingSafeEqual(given, kept)) throw new OAuthError('invalid_client', 'Wrong client secret', 401);
  }
  return client;
}

// `run` is the statement runner (a transaction's client inside one); `parentHash` is the
// refresh token the pair comes from.
async function issueTokens(grantId, { run = query, parentHash = null } = {}) {
  const access = mint(ACCESS_PREFIX), refresh = mint(REFRESH_PREFIX);
  await run(`INSERT INTO oauth_tokens (token_hash, grant_id, kind, expires_at, parent_hash) VALUES
                 ($1, $3, 'access', NOW() + ($4 || ' seconds')::interval, $6),
                 ($2, $3, 'refresh', NOW() + ($5 || ' seconds')::interval, $6)`,
    [access.hash, refresh.hash, grantId, String(ACCESS_TTL_S), String(REFRESH_TTL_S), parentHash]);
  return { access_token: access.token, token_type: 'Bearer', expires_in: ACCESS_TTL_S, refresh_token: refresh.token, scope: SCOPE };
}

const endGrant = (grantId) => query(`UPDATE oauth_grants SET revoked_at = COALESCE(revoked_at, NOW()) WHERE id = $1`, [grantId])
  .then(() => query(`DELETE FROM oauth_tokens WHERE grant_id = $1`, [grantId]));

export async function exchangeCode({ code, client_id, client_secret, redirect_uri, code_verifier }) {
  const client = await authenticateClient(client_id, client_secret);
  if (typeof code !== 'string' || !code) throw new OAuthError('invalid_request', 'code is required');
  const hash = hashToken(code);
  // Used once: the statement that reads the code is the one that spends it.
  const { rows } = await query(`UPDATE oauth_codes SET used_at = NOW() WHERE code_hash = $1 AND used_at IS NULL AND expires_at > NOW() RETURNING *`, [hash]);
  const row = rows[0];
  if (!row) {
    // A code presented twice was seen by somebody else too: end what its first use made.
    const again = await query(`SELECT grant_id FROM oauth_codes WHERE code_hash = $1 AND used_at IS NOT NULL`, [hash]);
    if (again.rows[0]?.grant_id) await endGrant(again.rows[0].grant_id);
    throw new OAuthError('invalid_grant', 'This code is not valid any more. Start the connection again.');
  }
  if (row.client_id !== client.client_id) throw new OAuthError('invalid_grant', 'This code was issued to a different app.');
  if (row.redirect_uri !== redirect_uri) throw new OAuthError('invalid_grant', 'redirect_uri does not match the one the code was issued for.');
  if (!pkceMatches(code_verifier, row.code_challenge)) throw new OAuthError('invalid_grant', 'The code_verifier does not match.');
  // Still a member of the organization, now.
  // … and has not reset their password (or had the account claimed again) since approving.
  const member = await query(`SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id
    WHERE m.user_id = $1 AND m.org_id = $2 AND (u.sessions_valid_after IS NULL OR u.sessions_valid_after <= $3)`, [row.user_id, row.org_id, row.created_at]);
  if (!member.rows[0]) throw new OAuthError('invalid_grant', 'This approval is not valid any more. Start the connection again.');
  // The connection is dated from the APPROVAL, not from this exchange: every later check
  // compares that moment with the person's last password reset, so a reset between the
  // approval and the exchange (or racing the check above) still ends it.
  const grant = await query(`INSERT INTO oauth_grants (client_id, user_id, org_id, scope, created_at) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [row.client_id, row.user_id, row.org_id, row.scope, row.created_at]);
  const grantId = grant.rows[0].id;
  await query(`UPDATE oauth_codes SET grant_id = $2 WHERE code_hash = $1`, [hash, grantId]);
  return issueTokens(grantId);
}

export async function refreshTokens({ refresh_token, client_id, client_secret }) {
  const client = await authenticateClient(client_id, client_secret);
  const gone = () => new OAuthError('invalid_grant', 'This refresh token is not valid any more. Connect again.');
  if (typeof refresh_token !== 'string' || !refresh_token.startsWith(REFRESH_PREFIX)) throw gone();
  const hash = hashToken(refresh_token);
  // One at a time per refresh token (the row is locked), so two requests with the same
  // token can never both be "the first".
  const out = await withTransaction(async (tx) => {
    const run = (text, params) => tx.query(text, params);
    const { rows } = await run(
      `SELECT t.used_at, t.expires_at > NOW() AS live, EXTRACT(EPOCH FROM (NOW() - t.used_at)) AS used_ago, t.grant_id
       FROM oauth_tokens t WHERE t.token_hash = $1 AND t.kind = 'refresh' FOR UPDATE`, [hash]);
    const row = rows[0];
    if (!row) return { refuse: true };
    const g = (await run(
      `SELECT g.client_id, g.revoked_at,
              EXISTS (SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.user_id = g.user_id AND m.org_id = g.org_id
                        AND (u.sessions_valid_after IS NULL OR u.sessions_valid_after <= g.created_at)) AS entitled
       FROM oauth_grants g WHERE g.id = $1`, [row.grant_id])).rows[0];
    if (!g || g.client_id !== client.client_id || g.revoked_at || !row.live) return { refuse: true };
    // Left the organization, or reset their password since approving: the connection is over.
    if (!g.entitled) return { refuse: true, end: row.grant_id };
    if (row.used_at) {
      // A spent token coming back. Within a minute it is the app asking again because our
      // answer never arrived: the pair of the first attempt is withdrawn and replaced, so
      // one refresh token never leads to two working pairs. Later, it was copied: the
      // connection ends for everybody holding a token of it.
      if (Number(row.used_ago) > REFRESH_RETRY_GRACE_S) return { refuse: true, end: row.grant_id };
      // … unless the first attempt's pair has itself been refreshed since: then the app did
      // get our answer and went on, and whoever is asking now is somebody else.
      // The replacement rows are locked before they are judged, so a refresh of one of
      // them running at this moment is either finished (and seen) or waits and finds it gone.
      const children = await run(`SELECT used_at FROM oauth_tokens WHERE parent_hash = $1 FOR UPDATE`, [hash]);
      if (children.rows.some((c) => c.used_at)) return { refuse: true, end: row.grant_id };
      await run(`DELETE FROM oauth_tokens WHERE parent_hash = $1`, [hash]);
    } else {
      // Kept for a day so that a late reuse is recognised as one.
      await run(`UPDATE oauth_tokens SET used_at = NOW(), expires_at = LEAST(expires_at, NOW() + INTERVAL '1 day') WHERE token_hash = $1`, [hash]);
    }
    return { tokens: await issueTokens(row.grant_id, { run, parentHash: hash }) };
  });
  if (out.end) await endGrant(out.end);
  if (out.refuse) throw gone();
  return out.tokens;
}

// RFC 7009: always succeeds from the caller's point of view.
export async function revokeToken({ token, client_id, client_secret }) {
  const client = await authenticateClient(client_id, client_secret);
  if (typeof token !== 'string' || !token) return;
  const { rows } = await query(`SELECT g.id, g.client_id, g.org_id, g.user_id, g.revoked_at, u.email FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id JOIN users u ON u.id = g.user_id WHERE t.token_hash = $1`, [hashToken(token)]);
  if (!rows[0] || rows[0].client_id !== client.client_id) return null;
  await endGrant(rows[0].id);
  // For the audit log: the app ended its own connection.
  return rows[0].revoked_at ? null : { grantId: rows[0].id, orgId: rows[0].org_id, clientId: client.client_id, app: client.name, userId: rows[0].user_id, email: rows[0].email };
}

// ---- connected apps (Settings) ------------------------------------------------------

// A person sees the apps they connected; an owner or admin sees everybody's in the organization.
export async function listGrants({ orgId, userId, manages }) {
  const { rows } = await query(
    `SELECT g.id, c.name AS app, c.client_uri AS app_uri, c.redirect_uris->>0 AS first_redirect, u.email, g.user_id = $2 AS mine, g.created_at, g.last_used_at
     FROM oauth_grants g JOIN oauth_clients c ON c.client_id = g.client_id JOIN users u ON u.id = g.user_id
     WHERE g.org_id = $1 AND g.revoked_at IS NULL AND ($3 OR g.user_id = $2)
       AND EXISTS (SELECT 1 FROM oauth_tokens t WHERE t.grant_id = g.id AND t.expires_at > NOW())
     ORDER BY g.created_at DESC LIMIT 200`, [orgId, userId, !!manages]);
  return rows.map((r) => ({ id: r.id, app: r.app, appUri: r.app_uri, sendsTo: describeRedirect(r.first_redirect).label, email: r.email, mine: r.mine, createdAt: r.created_at, lastUsedAt: r.last_used_at }));
}

export async function revokeGrant({ id, orgId, userId, manages }) {
  const { rows } = await query(
    `SELECT g.id, g.client_id, c.name AS app, u.email FROM oauth_grants g JOIN oauth_clients c ON c.client_id = g.client_id JOIN users u ON u.id = g.user_id
     WHERE g.id = $1 AND g.org_id = $2 AND g.revoked_at IS NULL AND ($4 OR g.user_id = $3)`, [id, orgId, userId, !!manages]);
  if (!rows[0]) return false;
  await endGrant(id);
  return { clientId: rows[0].client_id, app: rows[0].app, email: rows[0].email };     // truthy; the names are for the audit log
}

// Daily: spent codes, dead tokens, connections with nothing left, apps nobody approved.
export async function sweep() {
  await query(`DELETE FROM oauth_codes WHERE expires_at < NOW() - INTERVAL '1 day'`);
  await query(`DELETE FROM oauth_tokens WHERE expires_at < NOW() - INTERVAL '1 day'`);
  await query(`DELETE FROM oauth_grants g WHERE g.created_at < NOW() - INTERVAL '1 day' AND NOT EXISTS (SELECT 1 FROM oauth_tokens t WHERE t.grant_id = g.id)`);
  const { rowCount } = await query(`DELETE FROM oauth_clients c WHERE c.created_at < NOW() - INTERVAL '2 days'
    AND NOT EXISTS (SELECT 1 FROM oauth_grants g WHERE g.client_id = c.client_id) AND NOT EXISTS (SELECT 1 FROM oauth_codes o WHERE o.client_id = c.client_id)`);
  return rowCount || 0;
}
