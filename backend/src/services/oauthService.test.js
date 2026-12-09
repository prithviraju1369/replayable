import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { cleanRedirectUri, redirectAllowed, describeRedirect, pkceMatches, resourceAccepted, serverMetadata, resourceMetadata, backTo } from './oauthService.js';
import { keyMayCall } from '../middleware/keyScope.js';

test('where an app may be sent back to', () => {
  for (const ok of ['https://claude.ai/api/mcp/auth_callback', 'http://localhost:3334/cb', 'http://127.0.0.1/cb', 'http://[::1]:9/cb', 'cursor://anysphere.cursor-retrieval/oauth/callback', 'vscode://vendor.ext/cb', 'https://a.example/cb?x=1'])
    assert.equal(cleanRedirectUri(ok), ok, ok);
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'http://example.com/cb', 'http://localhost.evil.example/cb', 'https://a.example/cb#frag', 'https://user:pw@a.example/cb', 'https://a.example/c b', 'not a url', '', null, 'x'.repeat(700), 'blob:https://a/b', 'about:blank'])
    assert.equal(cleanRedirectUri(bad), null, String(bad).slice(0, 40));
});

test('a redirect must be the registered one; only a local port may differ', () => {
  const reg = ['https://app.example/cb', 'http://127.0.0.1:5000/callback'];
  assert.equal(redirectAllowed(reg, 'https://app.example/cb'), true);
  assert.equal(redirectAllowed(reg, 'http://127.0.0.1:61234/callback'), true);
  assert.equal(redirectAllowed(reg, 'http://127.0.0.1:61234/other'), false);
  assert.equal(redirectAllowed(reg, 'http://localhost:5000/callback'), false);
  assert.equal(redirectAllowed(reg, 'https://app.example/cb?x=1'), false);
  assert.equal(redirectAllowed(reg, 'https://app.example:8443/cb'), false);
  assert.equal(redirectAllowed(reg, 'https://app.example.evil.test/cb'), false);
  assert.equal(redirectAllowed(reg, undefined), false);
});

test('what the approval page says about the way back', () => {
  assert.equal(describeRedirect('https://claude.ai/cb').label, 'claude.ai');
  assert.equal(describeRedirect('http://localhost:1/cb').kind, 'device');
  assert.match(describeRedirect('cursor://x/cb').label, /cursor:\/\//);
});

test('PKCE proof', () => {
  const v = crypto.randomBytes(40).toString('base64url'), c = crypto.createHash('sha256').update(v).digest('base64url');
  assert.equal(pkceMatches(v, c), true);
  assert.equal(pkceMatches(v + 'x', c), false);
  assert.equal(pkceMatches(c, c), false);
  assert.equal(pkceMatches('short', c), false);
  assert.equal(pkceMatches(undefined, c), false);
});

test('tokens are only for this server', () => {
  const env = { DASHBOARD_URL: 'http://localhost:3000/' };
  for (const ok of [undefined, '', 'http://localhost:3000', 'http://localhost:3000/api/mcp', 'http://localhost:3000/api/mcp/']) assert.equal(resourceAccepted(ok, env), true, String(ok));
  for (const bad of ['https://evil.example/api/mcp', 'http://localhost:3000.evil.example', 'http://localhost:3000/other']) assert.equal(resourceAccepted(bad, env), false, bad);
});

test('metadata documents', () => {
  const env = { DASHBOARD_URL: 'http://localhost:3000' };
  const s = serverMetadata(env), r = resourceMetadata(env);
  assert.equal(s.issuer, 'http://localhost:3000');
  assert.equal(s.authorization_endpoint, 'http://localhost:3000/oauth/authorize');
  assert.equal(s.token_endpoint, 'http://localhost:3000/api/oauth/token');
  assert.deepEqual(s.code_challenge_methods_supported, ['S256']);
  assert.equal(r.resource, 'http://localhost:3000/api/mcp');
  assert.deepEqual(r.authorization_servers, [s.issuer]);
});

test('the way back keeps the app\'s own query and adds ours', () => {
  const u = new URL(backTo('https://a.example/cb?keep=1', { code: 'abc', state: 's t', empty: '' }));
  assert.equal(u.searchParams.get('keep'), '1');
  assert.equal(u.searchParams.get('code'), 'abc');
  assert.equal(u.searchParams.get('state'), 's t');
  assert.equal(u.searchParams.has('empty'), false);
  assert.ok(u.searchParams.get('iss'));
});

test('a connected app reads and starts runs, nothing else', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  for (const [m, p] of [['POST', '/mcp'], ['GET', '/auth/me'], ['GET', '/projects'], ['GET', `/sessions/${id}`], ['POST', `/sessions/${id}/run`], ['POST', '/runs/batch'], ['GET', `/runs/${id}/results`], ['GET', '/environments'], ['GET', '/devices'], ['GET', '/orgs/current/entitlements']])
    assert.equal(keyMayCall('mcp', m, p), true, `${m} ${p}`);
  for (const [m, p] of [['POST', '/projects'], ['DELETE', `/projects/${id}`], ['PUT', `/sessions/${id}/actions`], ['DELETE', `/sessions/${id}`], ['GET', '/orgs/current/members'], ['GET', '/orgs/current/api-keys'], ['GET', '/orgs/current/settings/agent'], ['POST', '/workers/register'], ['GET', '/workers'], ['PUT', `/runs/${id}/results`], ['PUT', `/runs/${id}/status`], ['POST', '/agent/runs/start'], ['GET', '/agent/cloud'], ['POST', '/oauth/authorize'], ['POST', `/oauth/grants/${id}/revoke`], ['POST', '/orgs/current/invitations'], ['GET', '/support'], ['GET', '/Projects/../orgs/current/members']])
    assert.equal(keyMayCall('mcp', m, p), false, `${m} ${p}`);
});
