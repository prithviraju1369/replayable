import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { requireAuth, resolveAuth, requireRole, deps } from './auth.js';
import { signJwt, generateApiKey, hashToken } from '../lib/tokens.js';

process.env.QA_DASHBOARD_KEY = 'dash-key';
process.env.QA_CI_KEY = 'ci-key';
process.env.RUNNER_KEY = 'runner-key';
process.env.AUTH_JWT_SECRET = 'unit-secret';

const DEFAULT_ORG = '00000000-0000-4000-8000-00000000d0d0';
const KEY_ORG = '00000000-0000-4000-8000-00000000a0a0';
const live = generateApiKey('org');
const revoked = generateApiKey('ci');

beforeEach(() => {
  deps.defaultOrgId = async () => DEFAULT_ORG;
  deps.query = async (sql, params) => {
    if (sql.includes('FROM api_keys') && params[0] === hashToken(live.token)) return { rows: [{ id: 'k1', org_id: KEY_ORG, kind: 'org', scopes: [] }] };
    if (sql.includes('FROM api_keys')) return { rows: [] };
    if (sql.includes('FROM memberships')) return params[0] === 'u1' && params[1] === 'o1' ? { rows: [{ role: globalThis.__role ?? 'member', email_verified: true, valid_after: globalThis.__validAfter ?? null, sso_required: !!globalThis.__ssoRequired }] } : { rows: [] };
    return { rows: [] };
  };
});

function mockReqRes(authHeader) {
  const req = { headers: authHeader ? { authorization: authHeader } : {} };
  let statusCode, jsonBody;
  const res = { status(code) { statusCode = code; return this; }, json(body) { jsonBody = body; return this; } };
  let nextCalled = false;
  const next = () => { nextCalled = true; };
  return { req, res, next, getResult: () => ({ statusCode, jsonBody, nextCalled }) };
}

test('legacy QA_DASHBOARD_KEY / QA_CI_KEY resolve to the Default org as an owner', async () => {
  for (const header of ['Bearer dash-key', 'Bearer ci-key']) {
    const { req, res, next, getResult } = mockReqRes(header);
    await requireAuth(req, res, next);
    assert.equal(getResult().nextCalled, true, header);
    assert.equal(req.auth.type, 'legacy');
    assert.equal(req.orgId, DEFAULT_ORG);
    assert.equal(req.auth.role, 'owner');
  }
});

test('RUNNER_KEY is a system credential with no organization', async () => {
  const { req, res, next, getResult } = mockReqRes('Bearer runner-key');
  await requireAuth(req, res, next);
  assert.equal(getResult().nextCalled, true);
  assert.equal(req.auth.type, 'system');
  assert.equal(req.orgId, null);
});

test('user JWT carries user, org and role; expired or forged tokens are rejected', async () => {
  const token = signJwt({ sub: 'u1', org: 'o1', role: 'admin', email: 'a@b.c' });
  const auth = await resolveAuth(token);
  // The role is the membership's today ('member'), not the one the week-old token claims.
  assert.deepEqual(auth, { type: 'user', userId: 'u1', orgId: 'o1', role: 'member', email: 'a@b.c', emailVerified: true, access: undefined });
  globalThis.__validAfter = Math.floor(Date.now() / 1000) + 60; // a password reset a minute "after" this token was issued
  assert.equal(await resolveAuth(token), null, 'sessions from before a password reset are over');
  globalThis.__validAfter = Math.floor(Date.now() / 1000) - 60;
  assert.ok(await resolveAuth(token), 'a token issued after the reset works');
  globalThis.__validAfter = null;
  assert.equal(await resolveAuth(signJwt({ sub: 'removed-user', org: 'o1', role: 'owner' })), null, 'no membership any more: the token stops working');
  assert.equal(await resolveAuth(signJwt({ sub: 'u1', org: 'o1' }, { ttlSeconds: -1 })), null);
  assert.equal(await resolveAuth(token.slice(0, -2) + 'zz'), null);
});

test('organization API keys resolve by hash; unknown or revoked keys are rejected', async () => {
  const auth = await resolveAuth(live.token);
  assert.equal(auth.type, 'apikey');
  assert.equal(auth.orgId, KEY_ORG);
  assert.equal(auth.kind, 'org');
  assert.equal(await resolveAuth(revoked.token), null);
});

test('rejects missing header, non-Bearer header, empty bearer and wrong token with 401', async () => {
  for (const header of [null, 'dash-key', 'Bearer ', 'Bearer not-a-real-key']) {
    const { req, res, next, getResult } = mockReqRes(header);
    await requireAuth(req, res, next);
    const r = getResult();
    assert.equal(r.nextCalled, false, String(header));
    assert.equal(r.statusCode, 401, String(header));
    assert.equal(r.jsonBody.ok, false);
  }
});

test('requireRole: legacy passes, api keys are refused, user roles are checked', () => {
  const run = (auth) => {
    const { req, res, next, getResult } = mockReqRes('Bearer x');
    req.auth = auth;
    requireRole('owner', 'admin')(req, res, next);
    return getResult();
  };
  assert.equal(run({ type: 'legacy' }).nextCalled, true);
  assert.equal(run({ type: 'apikey', role: 'member' }).statusCode, 403);
  assert.equal(run({ type: 'user', role: 'member' }).statusCode, 403);
  assert.equal(run({ type: 'user', role: 'admin' }).nextCalled, true);
});

test('single sign-on: a session from the provider is held to its organization; where it is required other sessions are refused, except an owner\'s', async () => {
  const plain = signJwt({ sub: 'u1', org: 'o1', role: 'member' });
  const viaSso = signJwt({ sub: 'u1', org: 'o1', role: 'member', sso: 'o1' });
  assert.equal((await resolveAuth(viaSso)).ssoOrgId, 'o1');
  assert.equal(await resolveAuth(signJwt({ sub: 'u1', org: 'o1', role: 'member', sso: 'another-org' })), null, 'a pin for one organization never opens another');
  try {
    globalThis.__ssoRequired = true;
    assert.equal(await resolveAuth(plain), null, 'a password session where single sign-on is required');
    assert.ok(await resolveAuth(viaSso));
    assert.ok(await resolveAuth(signJwt({ sub: 'u1', org: 'o1', role: 'member', scope: 'agent-run', run: 'r1' })), 'the run-only session the server cuts for a person');
    globalThis.__role = 'owner';
    assert.ok(await resolveAuth(plain), 'an owner can always get in to repair the provider');
    globalThis.__role = 'member'; globalThis.__ssoRequired = false;
    assert.ok(await resolveAuth(plain), 'with the requirement off a password session works');
  } finally { globalThis.__ssoRequired = false; globalThis.__role = null; }
});
