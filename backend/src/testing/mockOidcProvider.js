// A small OpenID Connect identity provider for the test suites and scripts/validate/sso.mjs.
// NOT part of the product: nothing in the application imports it. It serves a discovery
// document and a key set, runs the authorization code flow with PKCE, and signs real RS256
// ID tokens, so the application's verification is exercised for real. `tamper` makes it
// misbehave the ways a hostile or broken provider could.
import http from 'http';
import crypto from 'crypto';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';

async function newKey() {
  const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
  const kid = crypto.randomBytes(6).toString('hex');
  return { kid, privateKey, jwk: { ...(await exportJWK(publicKey)), kid, alg: 'RS256', use: 'sig' } };
}

export async function startMockProvider({ clientId = 'replayable-test-client', clientSecret = 'mock-secret-' + crypto.randomBytes(8).toString('hex'), port = 0 } = {}) {
  let key = await newKey();
  let oldKeys = [];
  const codes = new Map();
  const idp = {
    clientId, clientSecret, issuer: null,
    // Who signs in. `autoApprove` answers the authorization request at once (API tests);
    // without it a page with an email box is shown (a person or a driven browser).
    user: { sub: 'user-1', email: 'someone@example.test', email_verified: true, name: 'Test Person' },
    autoApprove: true,
    // null | 'aud' | 'iss' | 'nonce' | 'expired' | 'unsigned' | 'hs256' | 'stale' | 'foreign-key' | 'no-email' | 'email-unverified' | 'deny'
    tamper: null,
    counts: { discovery: 0, jwks: 0, token: 0, authorize: 0 },
    redirectUris: null,                       // when set, only these are accepted (exact match)
    async rotateKeys({ keepOld = false } = {}) { oldKeys = keepOld ? [key, ...oldKeys] : []; key = await newKey(); },
    close: () => new Promise(r => server.close(r)),
  };

  async function idToken({ nonce }) {
    const t = idp.tamper;
    const now = Math.floor(Date.now() / 1000);
    const claims = { nonce: t === 'nonce' ? 'some-other-attempt' : nonce, name: idp.user.name };
    if (t !== 'no-email') claims.email = idp.user.email;
    if (idp.user.email_verified !== undefined) claims.email_verified = t === 'email-unverified' ? false : idp.user.email_verified;
    const header = { alg: 'RS256', kid: key.kid };
    const payload = {
      iss: t === 'iss' ? 'https://evil.example.test' : idp.issuer, aud: t === 'aud' ? 'another-client' : clientId, sub: idp.user.sub,
      iat: t === 'expired' ? now - 7200 : t === 'stale' ? now - 3600 : now, exp: t === 'expired' ? now - 3600 : now + 300, ...claims,
    };
    if (t === 'unsigned') {
      const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
      return `${b({ alg: 'none', typ: 'JWT' })}.${b(payload)}.`;
    }
    if (t === 'hs256') {
      // The classic confusion attack: an HMAC "signature" keyed with public material.
      return new SignJWT(payload).setProtectedHeader({ alg: 'HS256', kid: key.kid }).sign(new TextEncoder().encode(JSON.stringify(key.jwk)));
    }
    if (t === 'foreign-key') {
      const other = await newKey();           // a key the provider never published, under the published key id
      return new SignJWT(payload).setProtectedHeader(header).sign(other.privateKey);
    }
    return new SignJWT(payload).setProtectedHeader(header).sign(key.privateKey);
  }

  const send = (res, status, body, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
  const esc = (s) => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, idp.issuer);
      if (url.pathname === '/.well-known/openid-configuration') {
        idp.counts.discovery++;
        return send(res, 200, {
          issuer: idp.issuer, authorization_endpoint: `${idp.issuer}/authorize`, token_endpoint: `${idp.issuer}/token`, jwks_uri: `${idp.issuer}/jwks`,
          response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'],
          token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'], code_challenge_methods_supported: ['S256'],
          scopes_supported: ['openid', 'email', 'profile'],
        });
      }
      if (url.pathname === '/jwks') { idp.counts.jwks++; return send(res, 200, { keys: [key.jwk, ...oldKeys.map(k => k.jwk)] }); }
      if (url.pathname === '/authorize') {
        idp.counts.authorize++;
        const q = Object.fromEntries(url.searchParams);
        const bad = (why) => send(res, 400, `<h1>Mock identity provider</h1><p id="idp-error">${esc(why)}</p>`, { 'Content-Type': 'text/html' });
        if (q.client_id !== clientId) return bad('unknown client_id');
        if (!q.redirect_uri || (idp.redirectUris && !idp.redirectUris.includes(q.redirect_uri))) return bad('redirect_uri is not registered');
        if (q.response_type !== 'code' || !/\bopenid\b/.test(q.scope || '')) return bad('response_type=code and scope openid are required');
        if (!q.code_challenge || q.code_challenge_method !== 'S256') return bad('PKCE (S256) is required');
        if (!q.state || !q.nonce) return bad('state and nonce are required');
        const back = new URL(q.redirect_uri);
        back.searchParams.set('state', q.state);
        if (idp.tamper === 'deny') { back.searchParams.set('error', 'access_denied'); res.writeHead(302, { Location: back.toString() }); return res.end(); }
        const approve = (email) => {
          const code = crypto.randomBytes(16).toString('hex');
          codes.set(code, { challenge: q.code_challenge, redirectUri: q.redirect_uri, nonce: q.nonce, email });
          back.searchParams.set('code', code);
          res.writeHead(302, { Location: back.toString() }); res.end();
        };
        if (url.searchParams.has('idp_email')) return approve(url.searchParams.get('idp_email'));
        if (idp.autoApprove) return approve(null);
        const hidden = [...url.searchParams].map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('');
        return send(res, 200, `<!doctype html><title>Mock identity provider</title><h1>Mock identity provider</h1>
<p>Signing in to client <code>${esc(clientId)}</code>.</p>
<form method="GET" action="/authorize">${hidden}
<label>Email <input name="idp_email" type="email" value="${esc(q.login_hint || '')}" required></label>
<button type="submit">Sign in</button></form>`, { 'Content-Type': 'text/html' });
      }
      if (url.pathname === '/token' && req.method === 'POST') {
        idp.counts.token++;
        let raw = ''; for await (const chunk of req) raw += chunk;
        const form = new URLSearchParams(raw);
        let id = form.get('client_id'), secret = form.get('client_secret');
        const basic = /^Basic (.+)$/.exec(req.headers.authorization || '');
        if (basic) { const [a, b] = Buffer.from(basic[1], 'base64').toString().split(':'); id = decodeURIComponent(a); secret = decodeURIComponent(b); }
        if (id !== clientId || secret !== clientSecret) return send(res, 401, { error: 'invalid_client' });
        const entry = codes.get(form.get('code'));
        codes.delete(form.get('code'));       // a code works once
        if (!entry || form.get('grant_type') !== 'authorization_code') return send(res, 400, { error: 'invalid_grant' });
        if (entry.redirectUri !== form.get('redirect_uri')) return send(res, 400, { error: 'invalid_grant', error_description: 'redirect_uri mismatch' });
        if (crypto.createHash('sha256').update(form.get('code_verifier') || '').digest('base64url') !== entry.challenge) return send(res, 400, { error: 'invalid_grant', error_description: 'PKCE mismatch' });
        const saved = idp.user;
        if (entry.email) idp.user = { ...saved, email: entry.email, sub: `sub-${entry.email}` };
        const token = await idToken({ nonce: entry.nonce });
        idp.user = saved;
        return send(res, 200, { access_token: crypto.randomBytes(16).toString('hex'), token_type: 'Bearer', expires_in: 300, id_token: token });
      }
      send(res, 404, { error: 'not_found' });
    } catch (err) { send(res, 500, { error: 'server_error', error_description: err.message }); }
  });
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  idp.issuer = `http://127.0.0.1:${server.address().port}`;
  return idp;
}
