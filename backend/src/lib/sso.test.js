// The OpenID Connect part of single sign-on, against a local provider that signs real
// RS256 tokens (testing/mockOidcProvider.js). No database.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as oidc from './sso.js';
import { startMockProvider } from '../testing/mockOidcProvider.js';

process.env.SSO_ALLOW_INSECURE_ISSUER = 'true';
delete process.env.NODE_ENV;
const idp = await startMockProvider();
const REDIRECT = 'http://localhost:3105/api/auth/sso/callback';
after(() => idp.close());
beforeEach(() => { idp.tamper = null; idp.autoApprove = true; oidc.deps.jwksCooldownMs = 0; idp.user = { sub: 'u1', email: 'Ada@Corp.Test', email_verified: true, name: 'Ada' }; });

// One trip through the provider: authorization request → code → tokens.
async function idTokenFor(nonce = 'nonce-1') {
  const discovery = await oidc.discover(idp.issuer);
  const codeVerifier = oidc.randomToken(48);
  const url = oidc.authorizationUrl(discovery, { clientId: idp.clientId, redirectUri: REDIRECT, state: 'state-1', nonce, codeVerifier });
  const res = await fetch(url, { redirect: 'manual' });
  const back = new URL(res.headers.get('location'));
  assert.equal(back.searchParams.get('state'), 'state-1');
  const { idToken } = await oidc.exchangeCode(discovery, { clientId: idp.clientId, clientSecret: idp.clientSecret, code: back.searchParams.get('code'), redirectUri: REDIRECT, codeVerifier });
  return { idToken, discovery, code: back.searchParams.get('code'), codeVerifier };
}
const verify = (idToken, discovery, nonce = 'nonce-1') => oidc.verifyIdToken(idToken, { issuer: discovery.issuer, clientId: idp.clientId, jwksUri: discovery.jwksUri, nonce });
const refuses = (p, code) => assert.rejects(p, (err) => { assert.equal(err.code, code, err.message); return true; });

test('discovery: reads the document, accepts a pasted discovery address, refuses a document that names another issuer', async () => {
  const d = await oidc.discover(idp.issuer + '/');
  assert.equal(d.issuer, idp.issuer);
  assert.equal(d.tokenEndpoint, `${idp.issuer}/token`);
  assert.equal((await oidc.discover(`${idp.issuer}/.well-known/openid-configuration`)).jwksUri, `${idp.issuer}/jwks`);
  const realFetch = oidc.deps.fetch;
  oidc.deps.fetch = async () => new Response(JSON.stringify({ issuer: 'http://127.0.0.1:1/other', authorization_endpoint: 'http://127.0.0.1:1/a', token_endpoint: 'http://127.0.0.1:1/t', jwks_uri: 'http://127.0.0.1:1/j' }));
  try { await refuses(oidc.discover('http://127.0.0.1:9', { fresh: true }), 'SSO_DISCOVERY_FAILED'); }
  finally { oidc.deps.fetch = realFetch; }
  await refuses(oidc.discover('http://127.0.0.1:9', { fresh: true }), 'SSO_ISSUER_UNREACHABLE');
  await refuses(oidc.discover('not an address'), 'SSO_BAD_ISSUER');
  await refuses(oidc.discover(`${idp.issuer}?x=1`), 'SSO_BAD_ISSUER');
});

test('the happy path: a signed token for this client, this issuer and this attempt is accepted', async () => {
  const { idToken, discovery } = await idTokenFor();
  const claims = await verify(idToken, discovery);
  assert.deepEqual(oidc.emailFromClaims(claims), { email: 'ada@corp.test', domain: 'corp.test', name: 'Ada', subject: 'u1' });
});

test('a token is refused for a wrong audience, issuer or nonce, when expired or issued long ago, unsigned, HMAC-signed, or signed by an unpublished key', async () => {
  for (const [tamper, code] of [['aud', 'SSO_TOKEN_AUDIENCE'], ['iss', 'SSO_TOKEN_ISSUER'], ['nonce', 'SSO_TOKEN_NONCE'], ['expired', 'SSO_TOKEN_EXPIRED'],
    ['stale', 'SSO_TOKEN_EXPIRED'], ['unsigned', 'SSO_TOKEN_INVALID'], ['hs256', 'SSO_TOKEN_INVALID'], ['foreign-key', 'SSO_TOKEN_INVALID']]) {
    idp.tamper = tamper;
    const { idToken, discovery } = await idTokenFor();
    await refuses(verify(idToken, discovery), code);
  }
  await refuses(verify('not-a-token', await oidc.discover(idp.issuer)), 'SSO_TOKEN_INVALID');
});

test('a token altered after signing is refused', async () => {
  const { idToken, discovery } = await idTokenFor();
  const [h, p, s] = idToken.split('.');
  const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
  payload.email = 'ceo@corp.test';
  await refuses(verify(`${h}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${s}`, discovery), 'SSO_TOKEN_INVALID');
});

test('key rotation: a token signed with a new key is accepted after the key set is read again, and not more often than the cooldown', async () => {
  const first = await idTokenFor();
  await verify(first.idToken, first.discovery);
  await idp.rotateKeys();
  const before = idp.counts.jwks;
  const second = await idTokenFor();
  await verify(second.idToken, second.discovery);
  assert.equal(idp.counts.jwks, before + 1, 'the key set was fetched once more');
  await refuses(verify(first.idToken, first.discovery), 'SSO_TOKEN_INVALID');   // the retired key is gone
  // Within the cooldown an unknown key does not cause another fetch.
  oidc.deps.jwksCooldownMs = 60_000;
  await idp.rotateKeys();
  const third = await idTokenFor();
  const count = idp.counts.jwks;
  await refuses(verify(third.idToken, third.discovery), 'SSO_TOKEN_INVALID');
  assert.equal(idp.counts.jwks, count);
});

test('the code exchange: a wrong secret, a wrong PKCE proof and a second use of the code are refused by the provider', async () => {
  const discovery = await oidc.discover(idp.issuer);
  const { code, codeVerifier } = await idTokenFor();
  await refuses(oidc.exchangeCode(discovery, { clientId: idp.clientId, clientSecret: idp.clientSecret, code, redirectUri: REDIRECT, codeVerifier }), 'SSO_TOKEN_EXCHANGE');
  const url = oidc.authorizationUrl(discovery, { clientId: idp.clientId, redirectUri: REDIRECT, state: 's', nonce: 'n', codeVerifier: 'the-real-verifier-the-real-verifier-the-real-verifier' });
  const fresh = async () => new URL((await fetch(url, { redirect: 'manual' })).headers.get('location')).searchParams.get('code');
  await refuses(oidc.exchangeCode(discovery, { clientId: idp.clientId, clientSecret: 'wrong', code: await fresh(), redirectUri: REDIRECT, codeVerifier: 'the-real-verifier-the-real-verifier-the-real-verifier' }), 'SSO_TOKEN_EXCHANGE');
  await refuses(oidc.exchangeCode(discovery, { clientId: idp.clientId, clientSecret: idp.clientSecret, code: await fresh(), redirectUri: REDIRECT, codeVerifier: 'another-verifier-another-verifier-another-verifier-x' }), 'SSO_TOKEN_EXCHANGE');
});

test('the email claim: missing is refused, email_verified false is refused, an absent email_verified is accepted', () => {
  assert.throws(() => oidc.emailFromClaims({ sub: 's' }), { code: 'SSO_NO_EMAIL' });
  assert.throws(() => oidc.emailFromClaims({ sub: 's', email: 'a@b.test', email_verified: false }), { code: 'SSO_EMAIL_UNVERIFIED' });
  assert.throws(() => oidc.emailFromClaims({ sub: 's', email: 'a@b.test', email_verified: 'false' }), { code: 'SSO_EMAIL_UNVERIFIED' });
  assert.equal(oidc.emailFromClaims({ sub: 's', email: 'A@B.test' }).email, 'a@b.test');
  assert.equal(oidc.emailFromClaims({ sub: 's', email: 'a@b.test', email_verified: 'true' }).domain, 'b.test');
});

test('addresses the server would call: https only in production, never a private or metadata address', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.9', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', 'nonsense']) assert.equal(oidc.isPrivateAddress(ip), true, ip);
  for (const ip of ['8.8.8.8', '52.1.2.3', '2606:4700::1111', '::ffff:8.8.8.8']) assert.equal(oidc.isPrivateAddress(ip), false, ip);
  assert.equal(oidc.insecureIssuerAllowed({ SSO_ALLOW_INSECURE_ISSUER: 'true', NODE_ENV: 'production' }), false, 'ignored in production');
  process.env.SSO_ALLOW_INSECURE_ISSUER = 'false';
  const realLookup = oidc.deps.lookup;
  try {
    await refuses(oidc.assertPublicUrl('http://idp.corp.test'), 'SSO_BAD_ISSUER');
    await refuses(oidc.assertPublicUrl('https://user:pw@idp.corp.test'), 'SSO_BAD_ISSUER');
    await refuses(oidc.assertPublicUrl('https://169.254.169.254/latest'), 'SSO_BAD_ISSUER');
    await refuses(oidc.assertPublicUrl('https://[::1]/'), 'SSO_BAD_ISSUER');
    oidc.deps.lookup = async () => [{ address: '10.0.0.5', family: 4 }];
    await refuses(oidc.assertPublicUrl('https://internal.corp.test'), 'SSO_BAD_ISSUER');
    oidc.deps.lookup = async () => [{ address: '52.1.2.3', family: 4 }, { address: '127.0.0.1', family: 4 }];
    await refuses(oidc.assertPublicUrl('https://mixed.corp.test'), 'SSO_BAD_ISSUER');
    oidc.deps.lookup = async () => [{ address: '52.1.2.3', family: 4 }];
    assert.equal((await oidc.assertPublicUrl('https://idp.corp.test/x')).hostname, 'idp.corp.test');
  } finally { process.env.SSO_ALLOW_INSECURE_ISSUER = 'true'; oidc.deps.lookup = realLookup; }
});

test('domains: normalised, public mail services refused, and the DNS challenge is an exact match on the TXT value', async () => {
  assert.equal(oidc.normalizeDomain(' Corp.Example.IO. '), 'corp.example.io');
  assert.equal(oidc.normalizeDomain('someone@acme.co.uk'), 'acme.co.uk');
  for (const bad of ['', 'localhost', 'a b.com', 'http://x.com', '-x.com', 'x..com', '10.0.0.1']) assert.throws(() => oidc.normalizeDomain(bad), { code: 'BAD_DOMAIN' }, bad);
  for (const pub of ['gmail.com', 'Outlook.com', 'yahoo.com', 'icloud.com', 'proton.me']) assert.throws(() => oidc.normalizeDomain(pub), { code: 'PUBLIC_DOMAIN' }, pub);
  assert.equal(oidc.challengeName('acme.io'), '_replayable-challenge.acme.io');
  const real = oidc.deps.resolveTxt;
  try {
    const asked = [];
    oidc.deps.resolveTxt = async (name) => { asked.push(name); return [['v=spf1 -all'], ['replayable-verify=', 'abc123']]; };
    assert.deepEqual(await oidc.domainHasChallenge('acme.io', 'replayable-verify=abc123'), { found: true });   // chunks of one record are joined
    assert.deepEqual(asked, ['_replayable-challenge.acme.io']);
    assert.equal((await oidc.domainHasChallenge('acme.io', 'replayable-verify=abc12')).found, false);
    oidc.deps.resolveTxt = async () => { throw Object.assign(new Error('nx'), { code: 'ENOTFOUND' }); };
    assert.equal((await oidc.domainHasChallenge('acme.io', 'x')).found, false);
    oidc.deps.resolveTxt = async () => { throw Object.assign(new Error('timeout'), { code: 'ETIMEOUT' }); };
    assert.match((await oidc.domainHasChallenge('acme.io', 'x')).reason, /could not be read/);
  } finally { oidc.deps.resolveTxt = real; }
});

test('an answer larger than the limit is refused while it is being read, not after', async () => {
  const { readCapped } = await import('./sso.js');
  assert.equal(await readCapped(new Response('{"a":1}'), 100), '{"a":1}');
  await assert.rejects(readCapped(new Response('x'.repeat(50), { headers: { 'content-length': '5000' } }), 100), { code: 'SSO_ISSUER_UNREACHABLE' });
  let pulled = 0;
  const endless = new ReadableStream({ pull(c) { pulled++; c.enqueue(new Uint8Array(64)); } });
  await assert.rejects(readCapped(new Response(endless), 200), { code: 'SSO_ISSUER_UNREACHABLE' });
  assert.ok(pulled < 20, `stopped reading early (${pulled} chunks)`);
});
