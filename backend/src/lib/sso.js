// OpenID Connect, the protocol part of single sign-on: reading an identity provider's
// discovery document, exchanging the authorization code, and verifying the ID token.
// Signatures and claims are verified by `jose`; nothing here does its own cryptography
// beyond hashing and random values. No database: services/ssoService.js holds the rules
// about organizations, domains and accounts.
//
// SAML is not supported. Okta, Microsoft Entra ID, Google Workspace, Auth0 and OneLogin
// all speak OpenID Connect.
import crypto from 'crypto';
import dns from 'dns';
import net from 'net';
import { jwtVerify, createLocalJWKSet, errors as joseErrors } from 'jose';

// Injection points for tests: network and DNS.
export const deps = {
  fetch: (...a) => fetch(...a),
  resolveTxt: (name) => dns.promises.resolveTxt(name),
  lookup: (host) => dns.promises.lookup(host, { all: true }),
  // A provider's keys are asked for again (an unknown key id = the provider rotated its
  // keys) at most this often, so a stream of bad tokens cannot make us hammer it.
  jwksCooldownMs: 30_000,
};

export const SCOPES = 'openid email profile';
// Asymmetric algorithms only. Never `none`, never HS*: with a shared-secret algorithm the
// "public" key material would be enough to forge a token.
export const ID_TOKEN_ALGS = ['RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'ES512', 'EdDSA'];
const DISCOVERY_TTL_MS = 10 * 60_000;
const JWKS_TTL_MS = 60 * 60_000;
const FETCH_TIMEOUT_MS = 8000;
const MAX_BODY = 512 * 1024;

export function ssoError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra });
}

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
export const s256 = (value) => crypto.createHash('sha256').update(String(value)).digest('base64url');
export function sameString(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

// http:// issuers (a provider on localhost) are for development and the test suites only.
export function insecureIssuerAllowed(env = process.env) {
  return env.SSO_ALLOW_INSECURE_ISSUER === 'true' && env.NODE_ENV !== 'production';
}

const PRIVATE_V4 = new net.BlockList();
for (const [net4, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) PRIVATE_V4.addSubnet(net4, bits, 'ipv4');
const PRIVATE_V6 = new net.BlockList();
for (const [net6, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96]]) PRIVATE_V6.addSubnet(net6, bits, 'ipv6');

export function isPrivateAddress(address) {
  const ip = String(address || '').replace(/^\[|\]$/g, '');
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return PRIVATE_V4.check(mapped[1], 'ipv4');
  if (net.isIPv4(ip)) return PRIVATE_V4.check(ip, 'ipv4');
  if (net.isIPv6(ip)) return PRIVATE_V6.check(ip, 'ipv6') || /^::ffff:/i.test(ip);
  return true; // not an address at all
}

// The addresses in a configuration come from a customer and the server then calls them:
// https only, no credentials in the address, and never a private, loopback, link-local or
// metadata address (or a name that resolves to one). A name can change between this check
// and the request, so the hosts' network rules remain the real barrier.
export async function assertPublicUrl(value, what = 'The address') {
  let url;
  try { url = new URL(String(value)); } catch { throw ssoError('SSO_BAD_ISSUER', `${what} is not a valid address.`); }
  const insecure = insecureIssuerAllowed();
  if (url.protocol !== 'https:' && !(insecure && url.protocol === 'http:')) throw ssoError('SSO_BAD_ISSUER', `${what} must start with https://.`);
  if (url.username || url.password) throw ssoError('SSO_BAD_ISSUER', `${what} must not contain a user name or password.`);
  if (insecure) return url;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  let addresses;
  if (net.isIP(host)) addresses = [host];
  else {
    try { addresses = (await deps.lookup(host)).map(a => a.address); }
    catch { throw ssoError('SSO_ISSUER_UNREACHABLE', `${what} could not be found (${url.hostname}).`); }
  }
  if (!addresses.length || addresses.some(isPrivateAddress)) throw ssoError('SSO_BAD_ISSUER', `${what} points to a private network address, which is not allowed.`);
  return url;
}

// The answer's text, never more than MAX_BODY of it in memory: the address is one a
// customer typed, so its size is not ours to trust. Stops reading (and drops the
// connection) at the limit instead of measuring after everything arrived.
export async function readCapped(res, max = MAX_BODY) {
  const tooLarge = () => ssoError('SSO_ISSUER_UNREACHABLE', 'The answer is too large.');
  if (Number(res.headers?.get?.('content-length')) > max) { await res.body?.cancel?.().catch(() => {}); throw tooLarge(); }
  if (!res.body?.getReader) { const t = await res.text(); if (Buffer.byteLength(t) > max) throw tooLarge(); return t; }
  const reader = res.body.getReader();
  const chunks = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel().catch(() => {}); throw tooLarge(); }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function fetchJson(address, { method = 'GET', headers = {}, body, what = 'The identity provider' } = {}) {
  const url = await assertPublicUrl(address, what);
  let res, text;
  try {
    res = await deps.fetch(url, { method, headers: { Accept: 'application/json', ...headers }, body, redirect: 'error', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    text = await readCapped(res);
  } catch (err) {
    if (err.code === 'SSO_ISSUER_UNREACHABLE') throw ssoError(err.code, `${what} sent an answer that is too large.`);
    throw ssoError('SSO_ISSUER_UNREACHABLE', `${what} did not answer at ${url.origin}${url.pathname}.`, { detail: err.message });
  }
  let json = null;
  try { json = JSON.parse(text); } catch { /* judged by the caller */ }
  return { status: res.status, ok: res.ok, json };
}

// What a person may paste: the issuer, with or without the trailing slash, or the whole
// address of the discovery document.
export function issuerBase(input) {
  const raw = String(input || '').trim().replace(/\/\.well-known\/openid-configuration\/?$/i, '');
  let url;
  try { url = new URL(raw); } catch { throw ssoError('SSO_BAD_ISSUER', 'The issuer must be an address such as https://your-company.okta.com.'); }
  if (url.search || url.hash) throw ssoError('SSO_BAD_ISSUER', 'The issuer must not contain "?" or "#".');
  return raw.replace(/\/+$/, '');
}

const discoveryCache = new Map();
export function forgetProvider(issuer) {
  if (issuer == null) { discoveryCache.clear(); jwksCache.clear(); return; }
  discoveryCache.delete(issuerBase(issuer));
}

// The provider's discovery document, checked: it must name the issuer it was asked as
// (OpenID Connect Discovery 4.3), and every address the server will call must be public.
export async function discover(issuerInput, { fresh = false } = {}) {
  const base = issuerBase(issuerInput);
  const hit = discoveryCache.get(base);
  if (hit && !fresh && Date.now() - hit.at < DISCOVERY_TTL_MS) return hit.value;
  const { ok, json } = await fetchJson(`${base}/.well-known/openid-configuration`, { what: 'The issuer' });
  if (!ok || !json || typeof json !== 'object') throw ssoError('SSO_DISCOVERY_FAILED', `No OpenID Connect configuration was found at ${base}/.well-known/openid-configuration. Check the issuer address.`);
  if (typeof json.issuer !== 'string' || json.issuer.replace(/\/+$/, '') !== base) throw ssoError('SSO_DISCOVERY_FAILED', `The configuration at that address names a different issuer (${String(json.issuer).slice(0, 200)}). Enter the issuer exactly as your identity provider shows it.`);
  for (const key of ['authorization_endpoint', 'token_endpoint', 'jwks_uri']) {
    if (typeof json[key] !== 'string') throw ssoError('SSO_DISCOVERY_FAILED', `The identity provider's configuration has no ${key}.`);
    await assertPublicUrl(json[key], `The identity provider's ${key}`);
  }
  if (Array.isArray(json.response_types_supported) && !json.response_types_supported.includes('code')) throw ssoError('SSO_DISCOVERY_FAILED', 'The identity provider does not offer the authorization code flow.');
  if (Array.isArray(json.id_token_signing_alg_values_supported) && !json.id_token_signing_alg_values_supported.some(a => ID_TOKEN_ALGS.includes(a))) throw ssoError('SSO_DISCOVERY_FAILED', 'The identity provider signs with an algorithm that is not accepted (an asymmetric one such as RS256 is needed).');
  const value = {
    issuer: json.issuer,                       // exactly as the provider writes it: the `iss` of its tokens
    authorizationEndpoint: json.authorization_endpoint,
    tokenEndpoint: json.token_endpoint,
    jwksUri: json.jwks_uri,
    tokenAuthMethods: Array.isArray(json.token_endpoint_auth_methods_supported) ? json.token_endpoint_auth_methods_supported : ['client_secret_basic'],
  };
  discoveryCache.set(base, { at: Date.now(), value });
  return value;
}

export function authorizationUrl(discovery, { clientId, redirectUri, state, nonce, codeVerifier, loginHint = null }) {
  const url = new URL(discovery.authorizationEndpoint);
  const set = (k, v) => url.searchParams.set(k, v);
  set('response_type', 'code'); set('client_id', clientId); set('redirect_uri', redirectUri); set('scope', SCOPES);
  set('state', state); set('nonce', nonce); set('code_challenge', s256(codeVerifier)); set('code_challenge_method', 'S256');
  if (loginHint) set('login_hint', loginHint);
  return url.toString();
}

// The code for the tokens, with our secret and the PKCE proof. Only the ID token is used.
export async function exchangeCode(discovery, { clientId, clientSecret, code, redirectUri, codeVerifier }) {
  const form = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: codeVerifier });
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  if (discovery.tokenAuthMethods.includes('client_secret_basic')) {
    const enc = (s) => new URLSearchParams({ v: s }).toString().slice(2);   // form encoding, as RFC 6749 2.3.1 asks
    headers.Authorization = `Basic ${Buffer.from(`${enc(clientId)}:${enc(clientSecret)}`).toString('base64')}`;
  } else {
    form.set('client_id', clientId); form.set('client_secret', clientSecret);
  }
  const { ok, status, json } = await fetchJson(discovery.tokenEndpoint, { method: 'POST', headers, body: form.toString() });
  if (!ok || !json || typeof json.id_token !== 'string') {
    const reason = json && typeof json.error === 'string' ? json.error.slice(0, 80) : `HTTP ${status}`;
    throw ssoError('SSO_TOKEN_EXCHANGE', `The identity provider refused the sign-in code (${reason}). Check the client id and the client secret.`);
  }
  return { idToken: json.id_token };
}

const jwksCache = new Map();
async function keysFor(jwksUri, { refresh = false } = {}) {
  const hit = jwksCache.get(jwksUri);
  if (hit && !refresh && Date.now() - hit.at < JWKS_TTL_MS) return hit;
  if (hit && refresh && Date.now() - hit.at < deps.jwksCooldownMs) return hit;
  const { ok, json } = await fetchJson(jwksUri, { what: "The identity provider's keys" });
  if (!ok || !json || !Array.isArray(json.keys)) throw ssoError('SSO_ISSUER_UNREACHABLE', "The identity provider's signing keys could not be read.");
  // Public signing keys only: a symmetric key ("oct") in a key set is never trusted.
  const keys = json.keys.filter(k => k && typeof k === 'object' && k.kty !== 'oct' && (k.use == null || k.use === 'sig'));
  const entry = { at: Date.now(), set: createLocalJWKSet({ keys }) };
  jwksCache.set(jwksUri, entry);
  return entry;
}

// Signature against the provider's published keys (fetched again once when the token names
// a key we have not seen: the provider rotated), then issuer, audience, expiry, age, the
// nonce of THIS attempt and, with several audiences, the authorized party.
export async function verifyIdToken(idToken, { issuer, clientId, jwksUri, nonce, now = new Date() }) {
  if (typeof idToken !== 'string' || idToken.split('.').length !== 3) throw ssoError('SSO_TOKEN_INVALID', 'The identity provider did not send a signed ID token.');
  const options = { issuer, audience: clientId, algorithms: ID_TOKEN_ALGS, clockTolerance: 60, maxTokenAge: 600, requiredClaims: ['iss', 'sub', 'aud', 'exp', 'iat'], currentDate: now };
  let payload;
  for (let attempt = 0; ; attempt++) {
    const keys = await keysFor(jwksUri, { refresh: attempt > 0 });
    try { ({ payload } = await jwtVerify(idToken, keys.set, options)); break; }
    catch (err) {
      if (attempt === 0 && err instanceof joseErrors.JWKSNoMatchingKey) continue;
      if (err instanceof joseErrors.JWTExpired) throw ssoError('SSO_TOKEN_EXPIRED', 'The ID token from the identity provider has expired.');
      if (err instanceof joseErrors.JWTClaimValidationFailed && err.claim === 'iss') throw ssoError('SSO_TOKEN_ISSUER', 'The ID token was issued by a different issuer than the one configured.');
      if (err instanceof joseErrors.JWTClaimValidationFailed && err.claim === 'aud') throw ssoError('SSO_TOKEN_AUDIENCE', 'The ID token was issued for a different application (client id).');
      if (err?.code?.startsWith?.('SSO_')) throw err;
      throw ssoError('SSO_TOKEN_INVALID', 'The ID token from the identity provider could not be verified.', { detail: err.code || err.message });
    }
  }
  if (typeof payload.nonce !== 'string' || !sameString(payload.nonce, nonce)) throw ssoError('SSO_TOKEN_NONCE', 'The ID token does not belong to this sign-in attempt.');
  if (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== clientId) throw ssoError('SSO_TOKEN_AUDIENCE', 'The ID token was issued for a different application (client id).');
  if (payload.azp != null && payload.azp !== clientId) throw ssoError('SSO_TOKEN_AUDIENCE', 'The ID token was issued for a different application (client id).');
  return payload;
}

// The address the provider vouches for. `email_verified: false` is a refusal; a provider
// that does not send the claim at all (Microsoft Entra ID) is taken at its word, which is
// safe only because the address must also be in a domain the organization proved.
export function emailFromClaims(claims) {
  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw ssoError('SSO_NO_EMAIL', 'The identity provider did not send an email address. Add the "email" claim (scope "email") to the application.');
  if ('email_verified' in claims && claims.email_verified !== true && claims.email_verified !== 'true') throw ssoError('SSO_EMAIL_UNVERIFIED', 'The identity provider says this email address is not verified.');
  const name = typeof claims.name === 'string' && claims.name.trim() ? claims.name.trim().slice(0, 200) : null;
  return { email, domain: email.slice(email.lastIndexOf('@') + 1), name, subject: String(claims.sub).slice(0, 255) };
}

// ── Domains ─────────────────────────────────────────────────────────────────

// Mail providers where anybody can have an address: nobody may claim these.
export const PUBLIC_MAIL_DOMAINS = new Set(['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'hotmail.co.uk', 'live.com', 'msn.com', 'yahoo.com',
  'yahoo.co.uk', 'yahoo.co.in', 'yahoo.fr', 'yahoo.de', 'ymail.com', 'rocketmail.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com',
  'pm.me', 'gmx.com', 'gmx.net', 'gmx.de', 'web.de', 'mail.com', 'zoho.com', 'zohomail.com', 'yandex.com', 'yandex.ru', 'mail.ru', 'fastmail.com', 'fastmail.fm',
  'hey.com', 'tutanota.com', 'tuta.io', 'qq.com', '163.com', '126.com', 'sina.com', 'rediffmail.com', 'naver.com', 'hanmail.net', 'daum.net', 'comcast.net',
  'verizon.net', 'att.net', 'sbcglobal.net', 'btinternet.com', 'orange.fr', 'wanadoo.fr', 'free.fr', 'laposte.net', 't-online.de', 'libero.it', 'duck.com',
  'mailinator.com', 'guerrillamail.com', 'example.com', 'example.org', 'example.net']);

export function normalizeDomain(input) {
  const d = String(input || '').trim().toLowerCase().replace(/^.*@/, '').replace(/\.$/, '');
  if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(d)) throw ssoError('BAD_DOMAIN', 'Enter a domain such as your-company.com.');
  if (PUBLIC_MAIL_DOMAINS.has(d)) throw ssoError('PUBLIC_DOMAIN', `${d} is a public mail service: anybody can have an address there, so no workspace can claim it.`);
  return d;
}

export const CHALLENGE_LABEL = '_replayable-challenge';
export const challengeName = (domain) => `${CHALLENGE_LABEL}.${domain}`;
export const challengeValue = (token) => `replayable-verify=${token}`;

// Does the domain's DNS hold our value? Only the people who run a domain can add a record.
export async function domainHasChallenge(domain, expected) {
  let records;
  try { records = await deps.resolveTxt(challengeName(domain)); }
  catch (err) {
    if (['ENOTFOUND', 'ENODATA', 'NXDOMAIN'].includes(err.code)) return { found: false, reason: 'No TXT record was found at that name yet. A new record can take a few minutes to appear.' };
    return { found: false, reason: 'The domain\'s DNS could not be read just now. Try again in a moment.' };
  }
  const values = (records || []).map(chunks => (Array.isArray(chunks) ? chunks.join('') : String(chunks)).trim());
  if (values.some(v => sameString(v, expected))) return { found: true };
  return { found: false, reason: values.length ? 'A TXT record exists at that name but its value is different.' : 'No TXT record was found at that name yet.' };
}
