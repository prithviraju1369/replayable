// Single sign-on end to end: the real Express app and database, a local OpenID Connect
// provider that signs real RS256 tokens (testing/mockOidcProvider.js), and DNS answers
// supplied by the test. No real identity provider (Okta, Entra ID, Google Workspace) is used.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import crypto from 'crypto';

process.env.SSO_ALLOW_INSECURE_ISSUER = 'true';
const { app } = await import('../app.js');
const { query } = await import('../db/connection.js');
const oidc = await import('../lib/sso.js');
const sso = await import('../services/ssoService.js');
const { startMockProvider } = await import('../testing/mockOidcProvider.js');

const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
process.env.SSO_CALLBACK_URL = `${base}/api/auth/sso/callback`;
const idp = await startMockProvider();
idp.redirectUris = [process.env.SSO_CALLBACK_URL];
oidc.deps.jwksCooldownMs = 0;
// DNS as the test says it is: name → TXT values.
const txt = new Map();
oidc.deps.resolveTxt = async (name) => { if (!txt.has(name)) throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' }); return txt.get(name).map(v => [v]); };

const stamp = Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
const emails = [];
const orgIds = [];
const PASSWORD = 'correct horse battery';

after(async () => {
  await new Promise(r => server.close(r));
  await idp.close();
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]);
  await query('DELETE FROM organizations WHERE id = ANY($1)', [orgIds]);
  await query('DELETE FROM users WHERE id = ANY($1)', [rows.map(r => r.id)]);
});

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const mail = (name, domain) => { const e = `${name}@${domain}`.toLowerCase(); emails.push(e); return e; };
async function register(label, email = mail(`sso-${label}-${stamp}`, 'people.test')) {
  if (!emails.includes(email)) emails.push(email);
  const r = await api('/auth/register', { method: 'POST', body: { email, password: PASSWORD, name: label, orgName: `${label} ${stamp}` } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  orgIds.push(r.data.org.id);
  return { email, token: r.data.token, org: r.data.org, user: r.data.user };
}
const login = (email, orgId) => api('/auth/login', { method: 'POST', body: { email, password: PASSWORD, ...(orgId ? { orgId } : {}) } });
const userByEmail = async (email) => (await query('SELECT id, password_hash, email_verified_at FROM users WHERE email = $1', [email])).rows[0] || null;
const hop = (url, headers = {}) => fetch(url, { redirect: 'manual', headers });
const hashOf = (location) => Object.fromEntries(new URLSearchParams(new URL(location).hash.slice(1)));

// A workspace with a saved provider and one proven domain.
async function ssoOrg(label, { verify = true } = {}) {
  const owner = await register(label);
  const domain = `${label}-${stamp}.test`;
  const saved = await api('/orgs/current/settings/sso', { method: 'PUT', token: owner.token, body: { issuer: idp.issuer, clientId: idp.clientId, clientSecret: idp.clientSecret } });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  const added = await api('/orgs/current/settings/sso/domains', { method: 'POST', token: owner.token, body: { domain } });
  assert.equal(added.status, 201, JSON.stringify(added.data));
  const d = added.data.domains[0];
  if (verify) {
    txt.set(d.recordName, [d.recordValue]);
    const checked = await api(`/orgs/current/settings/sso/domains/${d.id}/check`, { method: 'POST', token: owner.token });
    assert.equal(checked.data.check.verified, true, JSON.stringify(checked.data));
  }
  return { owner, domain, domainId: d.id, record: d };
}

// The browser's part of a sign-in, hop by hop. Returns what the dashboard page would get.
async function signIn({ email, org, as = email, tamper = null, next = '/', exchange = true } = {}) {
  idp.tamper = tamper;
  idp.user = { sub: `sub-${as}`, email: as, email_verified: true, name: 'Sso Person' };
  if (as && !emails.includes(as.toLowerCase())) emails.push(as.toLowerCase());
  const verifier = crypto.randomBytes(32).toString('base64url');
  const q = new URLSearchParams({ cc: oidc.s256(verifier), next, ...(email ? { email } : {}), ...(org ? { org } : {}) });
  const started = await hop(`${base}/api/auth/sso/start?${q}`);
  const toIdp = started.headers.get('location');
  if (!toIdp.startsWith(idp.issuer)) return { hash: hashOf(toIdp), started: false };
  const cookie = started.headers.get('set-cookie').split(';')[0];
  const callbackUrl = (await hop(toIdp)).headers.get('location');
  const done = await hop(callbackUrl, { Cookie: cookie });
  idp.tamper = null;
  const hash = hashOf(done.headers.get('location'));
  const out = { started: true, hash, cookie, callbackUrl, verifier, authorizeUrl: new URL(toIdp), landing: done.headers.get('location') };
  if (exchange && hash.code) out.session = await api('/auth/sso/exchange', { method: 'POST', body: { code: hash.code, verifier } });
  return out;
}

test('single sign-on is there for every workspace; API keys cannot read its settings', async () => {
  const a = await register('any');
  const view = await api('/orgs/current/settings/sso', { token: a.token });
  assert.equal(view.status, 200);
  assert.equal(view.data.feature, true);
  assert.equal(view.data.configured, false);
  const key = await api('/orgs/current/api-keys', { method: 'POST', token: a.token, body: { name: 'k', kind: 'org' } });
  assert.equal((await api('/orgs/current/settings/sso', { token: key.data.token })).status, 403, 'an API key is not an owner or admin');
  const config = await api('/auth/config');
  assert.equal(config.data.sso, true);
});

test('saving the provider reads its discovery document; the client secret is stored encrypted and never returned', async () => {
  const owner = await register('save');
  const put = (body) => api('/orgs/current/settings/sso', { method: 'PUT', token: owner.token, body });
  const dead = await put({ issuer: 'http://127.0.0.1:9', clientId: idp.clientId, clientSecret: idp.clientSecret });
  assert.equal(dead.status, 400);
  assert.equal(dead.data.code, 'SSO_ISSUER_UNREACHABLE');
  assert.equal((await put({ issuer: `${base}/api`, clientId: idp.clientId, clientSecret: idp.clientSecret })).data.code, 'SSO_DISCOVERY_FAILED', 'an address without a discovery document');
  assert.equal((await put({ issuer: idp.issuer, clientId: idp.clientId })).status, 400, 'the secret is required');
  const saved = await put({ issuer: `${idp.issuer}/`, clientId: idp.clientId, clientSecret: idp.clientSecret });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.issuer, idp.issuer);
  assert.equal(saved.data.clientSecretLast4, idp.clientSecret.slice(-4));
  assert.equal(saved.data.redirectUrl, process.env.SSO_CALLBACK_URL);
  assert.ok(!JSON.stringify(saved.data).includes(idp.clientSecret), 'the secret is not in the answer');
  const { rows: [row] } = await query('SELECT client_secret_enc FROM sso_configs WHERE org_id = $1', [owner.org.id]);
  assert.ok(row.client_secret_enc && !row.client_secret_enc.includes(idp.clientSecret), 'not stored in the clear');
  assert.ok(!JSON.stringify((await api('/orgs/current/settings/sso', { token: owner.token })).data).includes(idp.clientSecret));
  // Pointing the stored secret somewhere else needs the secret again.
  const moved = await put({ issuer: idp.issuer, clientId: 'another-client' });
  assert.equal(moved.status, 400);
  assert.match(moved.data.error, /secret again/);
  assert.equal((await put({ issuer: idp.issuer, clientId: idp.clientId })).status, 200, 'nothing changed: no secret needed');
});

test('a domain must be proven by a DNS record; public mail domains are refused; one organization per proven domain', async () => {
  const a = await ssoOrg('dom', { verify: false });
  const tokenA = a.owner.token;
  for (const d of ['gmail.com', 'outlook.com']) assert.equal((await api('/orgs/current/settings/sso/domains', { method: 'POST', token: tokenA, body: { domain: d } })).data.code, 'PUBLIC_DOMAIN');
  assert.equal((await api('/orgs/current/settings/sso/domains', { method: 'POST', token: tokenA, body: { domain: 'not a domain' } })).data.code, 'BAD_DOMAIN');
  assert.equal(a.record.recordName, `_replayable-challenge.${a.domain}`);
  assert.match(a.record.recordValue, /^replayable-verify=[A-Za-z0-9_-]{20,}$/);
  // Not proven: nobody is sent to the provider for this domain, by address or by organization.
  assert.equal((await signIn({ email: `ada@${a.domain}` })).hash.error, 'SSO_NOT_AVAILABLE');
  assert.equal((await signIn({ org: a.owner.org.slug, as: `ada@${a.domain}` })).hash.error, 'SSO_NOT_AVAILABLE');
  const check = () => api(`/orgs/current/settings/sso/domains/${a.domainId}/check`, { method: 'POST', token: tokenA });
  let r = await check();
  assert.equal(r.data.check.verified, false);
  txt.set(a.record.recordName, ['replayable-verify=somebody-elses-value']);
  r = await check();
  assert.equal(r.data.check.verified, false, 'another value at the name proves nothing');
  // A second organization claims the same domain while it is unproven: allowed, with its own value.
  const b = await register('dom-b');
  const claimB = await api('/orgs/current/settings/sso/domains', { method: 'POST', token: b.token, body: { domain: a.domain } });
  assert.equal(claimB.status, 201);
  assert.notEqual(claimB.data.domains[0].recordValue, a.record.recordValue);
  txt.set(a.record.recordName, ['v=other', a.record.recordValue]);
  r = await check();
  assert.equal(r.data.check.verified, true);
  assert.equal(r.data.domains[0].verified, true);
  // Now it is A's. B cannot prove it (even with its own record in DNS) nor claim it afresh.
  txt.set(a.record.recordName, [a.record.recordValue, claimB.data.domains[0].recordValue]);
  const bCheck = await api(`/orgs/current/settings/sso/domains/${claimB.data.domains[0].id}/check`, { method: 'POST', token: b.token });
  assert.equal(bCheck.status, 409);
  assert.equal(bCheck.data.code, 'DOMAIN_TAKEN');
  const c = await register('dom-c');
  assert.equal((await api('/orgs/current/settings/sso/domains', { method: 'POST', token: c.token, body: { domain: a.domain } })).data.code, 'DOMAIN_TAKEN');
  // Another organization's settings and domains are out of reach.
  const bView = await api('/orgs/current/settings/sso', { token: b.token });
  assert.equal(bView.data.configured, false);
  assert.ok(!JSON.stringify(bView.data).includes(a.record.recordValue), 'B never sees A\'s challenge');
  assert.equal((await api(`/orgs/current/settings/sso/domains/${a.domainId}/check`, { method: 'POST', token: b.token })).status, 404);
  assert.equal((await api(`/orgs/current/settings/sso/domains/${a.domainId}`, { method: 'DELETE', token: b.token })).status, 404);
  assert.equal((await api('/orgs/current/settings/sso', { token: tokenA })).data.domains.length, 1);
});

test('the happy path: authorization code + PKCE + state + nonce, a new person becomes a member, the session is for this organization only', async () => {
  const a = await ssoOrg('happy');
  const email = `Grace@${a.domain}`;
  const r = await signIn({ email, as: email, next: '/runs?x=1' });
  const sent = r.authorizeUrl.searchParams;
  assert.equal(sent.get('response_type'), 'code');
  assert.equal(sent.get('redirect_uri'), process.env.SSO_CALLBACK_URL);
  assert.equal(sent.get('code_challenge_method'), 'S256');
  assert.ok(sent.get('state').length >= 40 && sent.get('nonce').length >= 40 && sent.get('code_challenge').length >= 43);
  assert.equal(sent.get('login_hint'), email.toLowerCase());
  assert.match(r.cookie, /^al_sso_[0-9a-f]{16}=/);
  assert.ok(r.landing.startsWith(`${sso.dashboardUrl()}/sso/complete#code=`), r.landing);
  assert.equal(r.session.status, 200, JSON.stringify(r.session.data));
  const s = r.session.data;
  assert.equal(s.returnTo, '/runs?x=1');
  assert.equal(s.user.email, email.toLowerCase());
  assert.equal(s.org.id, a.owner.org.id);
  assert.equal(s.role, 'member');
  assert.equal(s.sso, true);
  assert.deepEqual(s.orgs.map(o => o.id), [a.owner.org.id], 'no personal workspace is made for a single sign-on account');
  const me = await api('/auth/me', { token: s.token });
  assert.equal(me.status, 200);
  assert.equal(me.data.sso, true);
  assert.equal(me.data.user.email_verified, true);
  assert.equal(me.data.user.has_password, false);
  assert.equal((await api('/projects', { method: 'POST', token: s.token, body: { name: 'From SSO' } })).status, 201, 'the dashboard\'s normal session');
  // Signing in again is the same account, still a member.
  const again = await signIn({ org: a.owner.org.slug, as: email });
  assert.equal(again.session.data.user.id, s.user.id);
  assert.equal((await query('SELECT COUNT(*)::int AS n FROM memberships WHERE org_id = $1', [a.owner.org.id])).rows[0].n, 2);
  // A single sign-on session cannot create another organization.
  assert.equal((await api('/orgs', { method: 'POST', token: s.token, body: { name: 'Side door' } })).data.code, 'SSO_SESSION_ORG_ONLY');
});

test('a bad ID token signs nobody in: wrong audience, issuer or nonce, expired, unsigned, HMAC-signed, unpublished key, no email, unverified email, provider refusal', async () => {
  const a = await ssoOrg('token');
  const cases = { aud: 'SSO_TOKEN_AUDIENCE', iss: 'SSO_TOKEN_ISSUER', nonce: 'SSO_TOKEN_NONCE', expired: 'SSO_TOKEN_EXPIRED', stale: 'SSO_TOKEN_EXPIRED', unsigned: 'SSO_TOKEN_INVALID',
    hs256: 'SSO_TOKEN_INVALID', 'foreign-key': 'SSO_TOKEN_INVALID', 'no-email': 'SSO_NO_EMAIL', 'email-unverified': 'SSO_EMAIL_UNVERIFIED', deny: 'SSO_PROVIDER_REFUSED' };
  for (const [tamper, code] of Object.entries(cases)) {
    const email = `victim-${tamper}@${a.domain}`;
    const r = await signIn({ email, as: email, tamper });
    assert.equal(r.hash.error, code, tamper);
    assert.equal(r.hash.code, undefined, tamper);
    assert.equal(await userByEmail(email), null, `${tamper}: no account was made`);
  }
  // The provider rotates its keys: the next sign-in still works.
  await idp.rotateKeys();
  const ok = await signIn({ email: `after-rotation@${a.domain}` });
  assert.equal(ok.session.status, 200, JSON.stringify(ok.hash));
});

test('the provider is believed only inside the proven domain', async () => {
  const a = await ssoOrg('scope');
  const other = await register('scope-victim', mail(`ceo-${stamp}`, 'elsewhere.test'));
  // The organization's provider asserts an address outside its domain: an existing account
  // of somebody else, and an address at a look-alike domain.
  for (const as of [other.email, `eve@evil-${a.domain}`, `eve@sub.${a.domain}`, `eve@${a.domain}.evil.test`]) {
    const r = await signIn({ org: a.owner.org.slug, as });
    assert.equal(r.hash.error, 'SSO_EMAIL_DOMAIN', as);
  }
  assert.equal((await query('SELECT COUNT(*)::int AS n FROM memberships WHERE org_id = $1', [a.owner.org.id])).rows[0].n, 1, 'nobody joined');
  assert.equal((await query('SELECT COUNT(*)::int AS n FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = $1', [other.email])).rows[0].n, 1, 'the other account is untouched');
  // Unknown organization or domain: one answer, whether or not anything exists.
  assert.equal((await signIn({ email: `x@unknown-${stamp}.test` })).hash.error, 'SSO_NOT_AVAILABLE');
  assert.equal((await signIn({ email: other.email })).hash.error, 'SSO_NOT_AVAILABLE');
  assert.equal((await signIn({ org: 'no-such-organization' })).hash.error, 'SSO_NOT_AVAILABLE');
});

test('nothing can be used twice or in another browser: state, callback, the one-time code; and no redirect off the dashboard', async () => {
  const a = await ssoOrg('replay');
  const email = `rita@${a.domain}`;
  const r = await signIn({ email, exchange: false });
  assert.ok(r.hash.code);
  // The callback again (same state, same cookie): refused.
  assert.equal(hashOf((await hop(r.callbackUrl, { Cookie: r.cookie })).headers.get('location')).error, 'SSO_STATE_INVALID');
  // The one-time code: wrong page secret refused (and it burns the code), then the right one is too late.
  assert.equal((await api('/auth/sso/exchange', { method: 'POST', body: { code: r.hash.code, verifier: 'x'.repeat(43) } })).status, 410);
  assert.equal((await api('/auth/sso/exchange', { method: 'POST', body: { code: r.hash.code, verifier: r.verifier } })).status, 410);
  const second = await signIn({ email });
  assert.equal(second.session.status, 200);
  const replay = await api('/auth/sso/exchange', { method: 'POST', body: { code: second.hash.code, verifier: second.verifier } });
  assert.equal(replay.status, 410);
  assert.equal(replay.data.code, 'SSO_CODE_INVALID');
  assert.equal((await api('/auth/sso/exchange', { method: 'POST', body: {} })).status, 410);

  // A callback arriving in a browser that did not start the attempt (no cookie, or another
  // attempt's cookie) is refused and does NOT spend the attempt.
  idp.user = { sub: 'sub-rita', email, email_verified: true };
  const verifier = crypto.randomBytes(32).toString('base64url');
  const started = await hop(`${base}/api/auth/sso/start?${new URLSearchParams({ email, cc: oidc.s256(verifier) })}`);
  const cookie = started.headers.get('set-cookie').split(';')[0];
  assert.match(started.headers.get('set-cookie'), /HttpOnly/);
  assert.match(started.headers.get('set-cookie'), /SameSite=Lax/);
  const callbackUrl = (await hop(started.headers.get('location'))).headers.get('location');
  assert.equal(hashOf((await hop(callbackUrl)).headers.get('location')).error, 'SSO_STATE_INVALID');
  assert.equal(hashOf((await hop(callbackUrl, { Cookie: `${cookie.split('=')[0]}=forged` })).headers.get('location')).error, 'SSO_STATE_INVALID');
  assert.equal(hashOf((await hop(callbackUrl, { Cookie: r.cookie })).headers.get('location')).error, 'SSO_STATE_INVALID');
  assert.ok(hashOf((await hop(callbackUrl, { Cookie: cookie })).headers.get('location')).code, 'the rightful browser still completes');
  // A made-up state.
  assert.equal(hashOf((await hop(`${base}/api/auth/sso/callback?code=abc&state=made-up`, { Cookie: cookie })).headers.get('location')).error, 'SSO_STATE_INVALID');
  // An expired attempt.
  const late = await hop(`${base}/api/auth/sso/start?${new URLSearchParams({ email, cc: oidc.s256(verifier) })}`);
  const lateCookie = late.headers.get('set-cookie').split(';')[0];
  const lateCallback = (await hop(late.headers.get('location'))).headers.get('location');
  await query(`UPDATE sso_states SET expires_at = NOW() - interval '1 second' WHERE state_hash = $1`, [oidc.sha256(new URL(lateCallback).searchParams.get('state'))]);
  assert.equal(hashOf((await hop(lateCallback, { Cookie: lateCookie })).headers.get('location')).error, 'SSO_STATE_INVALID');
  // Without the page's challenge no attempt starts.
  assert.equal(hashOf((await hop(`${base}/api/auth/sso/start?email=${encodeURIComponent(email)}`)).headers.get('location')).error, 'SSO_FAILED');
  // `next` is a path on the dashboard or nothing.
  for (const next of ['//evil.test/x', 'https://evil.test', '/\\evil.test', 'javascript:alert(1)']) {
    const out = await signIn({ email, next });
    assert.equal(out.session.data.returnTo, '/', next);
    assert.ok(out.landing.startsWith(`${sso.dashboardUrl()}/sso/complete#`), 'always the dashboard\'s own page');
  }
});

test('an existing account with the same address: linked to THIS organization only; its other workspaces stay out of the provider\'s reach', async () => {
  const a = await ssoOrg('link');
  // Bob already has an account (confirmed) with his own workspace, registered with his work address.
  const bobEmail = mail(`bob-${stamp}`, a.domain);
  const bob = await register('bob', bobEmail);
  await query('UPDATE users SET email_verified_at = NOW() WHERE id = $1', [bob.user.id]);
  await api('/projects', { method: 'POST', token: bob.token, body: { name: 'Bob private' } });
  const r = await signIn({ email: bobEmail });
  const s = r.session.data;
  assert.equal(s.user.id, bob.user.id, 'the same account');
  assert.equal(s.org.id, a.owner.org.id);
  assert.equal(s.role, 'member');
  assert.deepEqual(s.orgs.map(o => o.id), [a.owner.org.id], 'the session lists only this organization');
  // Whoever controls the provider can be Bob HERE, and nowhere else.
  const sw = await api('/auth/switch-org', { method: 'POST', token: s.token, body: { orgId: bob.org.id } });
  assert.equal(sw.status, 403);
  assert.equal(sw.data.code, 'SSO_SESSION_ORG_ONLY');
  assert.deepEqual((await api('/orgs', { token: s.token })).data.orgs.map(o => o.id), [a.owner.org.id]);
  assert.deepEqual((await api('/auth/me', { token: s.token })).data.orgs.map(o => o.id), [a.owner.org.id]);
  const projects = await api('/projects', { token: s.token });
  assert.ok(!projects.data.projects.some(p => p.name === 'Bob private'));
  // A forged token claiming the pin for one organization and the session for another is refused.
  const { signJwt } = await import('../lib/tokens.js');
  assert.equal((await api('/auth/me', { token: signJwt({ sub: bob.user.id, org: bob.org.id, role: 'owner', sso: a.owner.org.id }) })).status, 401);
  // Renewing within the organization keeps the pin.
  const renewed = await api('/auth/switch-org', { method: 'POST', token: s.token, body: { orgId: a.owner.org.id } });
  assert.equal(renewed.status, 200);
  assert.equal((await api('/auth/switch-org', { method: 'POST', token: renewed.data.token, body: { orgId: bob.org.id } })).data.code, 'SSO_SESSION_ORG_ONLY');
  // An invitation to a third organization cannot be accepted from the single sign-on session.
  const third = await register('link-third');
  const inv = await api('/orgs/current/invitations', { method: 'POST', token: third.token, body: { email: bobEmail, role: 'member' } });
  const join = await api(`/auth/invitations/${inv.data.token}/join`, { method: 'POST', token: s.token });
  assert.equal(join.status, 403);
  assert.equal(join.data.code, 'SSO_SESSION_ORG_ONLY');
  assert.equal((await query('SELECT COUNT(*)::int AS n FROM memberships WHERE org_id = $1', [third.org.id])).rows[0].n, 1);
  // Bob's own password still works and reaches both (this organization does not require SSO).
  const own = await login(bobEmail);
  assert.equal(own.status, 200);
  assert.equal(own.data.org.id, bob.org.id);
  assert.deepEqual(own.data.orgs.map(o => o.id).sort(), [a.owner.org.id, bob.org.id].sort());
  assert.ok((await userByEmail(bobEmail)).password_hash, 'a confirmed account keeps its password');

  // Carol's address was registered by someone and never confirmed: that password is removed
  // and its sessions ended when the provider vouches for the real Carol.
  const carolEmail = mail(`carol-${stamp}`, a.domain);
  const squatter = await register('carol-squat', carolEmail);
  assert.equal((await userByEmail(carolEmail)).email_verified_at, null);
  await new Promise(res => setTimeout(res, 1100));
  const c = await signIn({ email: carolEmail });
  assert.equal(c.session.status, 200);
  const after = await userByEmail(carolEmail);
  assert.equal(after.password_hash, null);
  assert.ok(after.email_verified_at);
  assert.equal((await login(carolEmail)).status, 401, 'the old password no longer signs in');
  assert.equal((await api('/auth/me', { token: squatter.token })).status, 401, 'the session opened with it is over');
  assert.equal((await api('/auth/me', { token: c.session.data.token })).status, 200);
});

test('a pending invitation decides the role; without one the person joins as a member; an admin cannot change which provider is believed', async () => {
  const a = await ssoOrg('seat');
  const invited = mail(`invited-${stamp}`, a.domain);
  await api('/orgs/current/invitations', { method: 'POST', token: a.owner.token, body: { email: invited, role: 'admin' } });
  const viaInvite = await signIn({ email: invited });
  assert.equal(viaInvite.session.data.role, 'admin');
  // An admin may look at the configuration but never change which provider is believed:
  // otherwise they could point it at their own and sign in as the owner's address.
  const adminToken = viaInvite.session.data.token;
  assert.equal((await api('/orgs/current/settings/sso', { token: adminToken })).status, 200);
  for (const [method, path, body] of [['PUT', '', { issuer: 'https://evil.example', clientId: 'x', clientSecret: 'y' }], ['DELETE', '', undefined], ['PATCH', '/require', { require: true }], ['POST', '/domains', { domain: 'evil.example' }]]) {
    assert.equal((await api(`/orgs/current/settings/sso${path}`, { method, token: adminToken, body })).status, 403, `${method} ${path || '/'} is the owner's`);
  }
  assert.equal((await api('/orgs/current/invitations', { token: a.owner.token })).data.invitations.length, 0, 'the invitation is used up');
  // Without an invitation the person joins as a member; an existing member keeps their role.
  const v = await sso.provision({ orgId: a.owner.org.id, email: mail(`late-${stamp}`, a.domain), subject: 's1' });
  assert.equal(v.role, 'member');
  assert.equal((await sso.provision({ orgId: a.owner.org.id, email: invited, subject: 's4' })).role, 'admin');
});

test('require SSO: needs a proven domain and a working test sign-in; then passwords stop opening the organization, except for its owner', async () => {
  const a = await ssoOrg('req');
  const tokenA = a.owner.token;
  const require = (on, token = tokenA) => api('/orgs/current/settings/sso/require', { method: 'PATCH', token, body: { require: on } });
  // A member with a password whose ONLY organization is this one, and one who also has their own.
  const only = mail(`only-${stamp}`, a.domain);
  const inv = await api('/orgs/current/invitations', { method: 'POST', token: tokenA, body: { email: only, role: 'member' } });
  const accepted = await api(`/auth/invitations/${inv.data.token}/accept`, { method: 'POST', body: { password: PASSWORD, name: 'Only' } });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.data));
  const both = await register('req-both', mail(`both-${stamp}`, a.domain));
  const inv2 = await api('/orgs/current/invitations', { method: 'POST', token: tokenA, body: { email: both.email, role: 'admin' } });
  const joined = await api(`/auth/invitations/${inv2.data.token}/join`, { method: 'POST', token: both.token });
  assert.equal(joined.status, 200, JSON.stringify(joined.data));
  const bothInA = joined.data.token;
  // Both confirmed their address (an unconfirmed account would lose its password on its first single sign-on).
  await query('UPDATE users SET email_verified_at = NOW() WHERE email = ANY($1)', [[only, both.email]]);

  // Not before a test sign-in has worked with the current configuration.
  let r = await require(true);
  assert.equal(r.status, 409);
  assert.equal(r.data.code, 'SSO_NOT_READY');
  assert.match(r.data.error, /Test sign-in/);
  // "Test sign-in": the whole round trip, nobody signed in, nothing created.
  const t = await api('/orgs/current/settings/sso/test', { method: 'POST', token: tokenA });
  assert.equal(t.status, 200);
  const probe = `probe-${stamp}@${a.domain}`;
  const runTest = async (url, { tamper = null, as = probe } = {}) => {
    idp.tamper = tamper; idp.user = { sub: 'probe', email: as, email_verified: true };
    const started = await hop(url.replace(sso.dashboardUrl(), base));
    const location = started.headers.get('location');
    if (!location.startsWith(idp.issuer)) return hashOf(location);
    const cb = (await hop(location)).headers.get('location');
    const done = await hop(cb, { Cookie: started.headers.get('set-cookie').split(';')[0] });
    idp.tamper = null;
    return hashOf(done.headers.get('location'));
  };
  const failed = await runTest(t.data.url, { tamper: 'aud' });
  assert.deepEqual(failed, { test: 'failed', error: 'SSO_TOKEN_AUDIENCE' });
  let view = await api('/orgs/current/settings/sso', { token: tokenA });
  assert.equal(view.data.lastTest.ok, false);
  assert.match(view.data.lastTest.error, /SSO_TOKEN_AUDIENCE/);
  assert.equal(view.data.canRequire, false);
  const t2 = await api('/orgs/current/settings/sso/test', { method: 'POST', token: tokenA });
  assert.deepEqual(await runTest(t2.data.url), { test: 'ok' });
  assert.equal(await userByEmail(probe), null, 'a test creates no account');
  view = await api('/orgs/current/settings/sso', { token: tokenA });
  assert.equal(view.data.lastTest.ok, true);
  assert.equal(view.data.lastTest.email, probe);
  assert.equal(view.data.canRequire, true);
  // A test ticket is not a session, and a session is not a test ticket.
  assert.equal((await api('/auth/me', { token: new URL(t2.data.url).searchParams.get('test') })).status, 401);
  assert.deepEqual(await runTest(`${base}/api/auth/sso/start?test=${encodeURIComponent(tokenA)}`), { error: 'SSO_STATE_INVALID', test: 'failed' });

  r = await require(true);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.requireSso, true);

  // The member whose only way in was a password: no session, and the one they held stops.
  const refused = await login(only);
  assert.equal(refused.status, 403);
  assert.equal(refused.data.code, 'SSO_REQUIRED');
  assert.equal(refused.data.ssoOrg, a.owner.org.slug);
  assert.equal((await api('/auth/me', { token: accepted.data.token })).status, 401, 'a session from before the switch is refused at once');
  assert.equal((await login(only, a.owner.org.id)).data.code, 'SSO_REQUIRED');
  assert.equal((await login(only.toUpperCase().replace(/@.*/, '') + '@nowhere.test')).status, 401, 'an unknown address gets the usual answer');
  assert.equal((await api('/auth/login', { method: 'POST', body: { email: only, password: 'wrong password' } })).status, 401, 'a wrong password learns nothing about SSO');
  // The member with a workspace of their own: lands there, and cannot step into this one.
  const b = await login(both.email);
  assert.equal(b.status, 200);
  assert.equal(b.data.org.id, both.org.id);
  assert.deepEqual(b.data.orgs.map(o => o.id), [both.org.id], 'the SSO-only organization is not offered');
  const step = await api('/auth/switch-org', { method: 'POST', token: b.data.token, body: { orgId: a.owner.org.id } });
  assert.equal(step.status, 403);
  assert.equal(step.data.code, 'SSO_REQUIRED');
  assert.equal((await login(both.email, a.owner.org.id)).data.code, 'SSO_REQUIRED');
  assert.equal((await api('/auth/me', { token: bothInA })).status, 401, 'the admin\'s password session for this organization is over too');
  // An invitation here can no longer be accepted with a password.
  const inv3 = await api('/orgs/current/invitations', { method: 'POST', token: tokenA, body: { email: mail(`newcomer-${stamp}`, 'people.test'), role: 'member' } });
  const viaPassword = await api(`/auth/invitations/${inv3.data.token}/accept`, { method: 'POST', body: { password: PASSWORD } });
  assert.equal(viaPassword.data.code, 'SSO_REQUIRED');
  assert.equal(await userByEmail(`newcomer-${stamp}@people.test`), null);

  // Single sign-on is the way in, for both.
  const viaSso = await signIn({ email: only });
  assert.equal(viaSso.session.status, 200);
  assert.equal(viaSso.session.data.role, 'member');
  assert.equal((await api('/projects', { token: viaSso.session.data.token })).status, 200);
  const adminSso = await signIn({ email: both.email });
  assert.equal(adminSso.session.data.role, 'admin');

  // The apps that sign in through the dashboard inherit it: a hand-off approved from a
  // single sign-on session gives the app a session held to the same organization.
  const h = await api('/auth/handoff/start', { method: 'POST', body: { client: 'desktop' } });
  assert.equal((await api(`/auth/handoff/${h.data.code}/approve`, { method: 'POST', token: viaSso.session.data.token, body: {} })).status, 200);
  const claimed = await api(`/auth/handoff/${h.data.code}/claim`, { method: 'POST', body: { secret: h.data.secret } });
  assert.equal(claimed.status, 200, JSON.stringify(claimed.data));
  assert.equal((await api('/auth/me', { token: claimed.data.token })).data.sso, true);
  assert.equal((await api('/auth/switch-org', { method: 'POST', token: claimed.data.token, body: { orgId: a.owner.org.id } })).status, 200, 'the desktop app renews its session this way');
  // …and a password session cannot approve one for this organization.
  const h2 = await api('/auth/handoff/start', { method: 'POST', body: { client: 'extension' } });
  const sneak = await api(`/auth/handoff/${h2.data.code}/approve`, { method: 'POST', token: b.data.token, body: { orgId: a.owner.org.id } });
  assert.equal(sneak.status, 403);
  assert.equal(sneak.data.code, 'SSO_REQUIRED');

  // The escape hatch: the OWNER still signs in with a password and can repair or switch it off.
  const owner = await login(a.owner.email);
  assert.equal(owner.status, 200);
  assert.equal(owner.data.org.id, a.owner.org.id);
  assert.equal((await api('/auth/me', { token: tokenA })).status, 200);
  assert.equal((await api('/orgs/current/settings/sso', { token: owner.data.token })).status, 200);
  // The only proven domain cannot be removed while single sign-on is required.
  assert.equal((await api(`/orgs/current/settings/sso/domains/${a.domainId}`, { method: 'DELETE', token: owner.data.token })).data.code, 'SSO_NOT_READY');
  // Changing the provider un-requires it until it has been tested again.
  const changed = await api('/orgs/current/settings/sso', { method: 'PUT', token: owner.data.token, body: { issuer: idp.issuer, clientId: idp.clientId, clientSecret: idp.clientSecret } });
  assert.equal(changed.data.requireSso, false);
  assert.equal(changed.data.canRequire, false);
  assert.equal((await login(only)).status, 200, 'passwords work again');
  assert.equal((await require(true)).data.code, 'SSO_NOT_READY');

  assert.equal((await require(false)).status, 200, 'switching it off is always allowed');
  assert.equal((await api('/orgs/current/settings/sso', { method: 'DELETE', token: tokenA })).data.configured, false);
});
