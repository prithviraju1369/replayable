import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signJwt, verifyJwt, looksLikeJwt, generateApiKey, hashToken, looksLikeApiKey, hashPassword, verifyPassword, slugify } from './tokens.js';

const secret = 'test-secret';

test('jwt: round-trips a payload and rejects tampering, wrong secret and expiry', () => {
  const token = signJwt({ sub: 'u1', org: 'o1' }, { secret });
  assert.ok(looksLikeJwt(token));
  const payload = verifyJwt(token, { secret });
  assert.equal(payload.sub, 'u1');
  assert.equal(payload.org, 'o1');
  assert.equal(verifyJwt(token + 'x', { secret }), null);
  assert.equal(verifyJwt(token, { secret: 'other' }), null);
  const expired = signJwt({ sub: 'u1' }, { secret, ttlSeconds: -10 });
  assert.equal(verifyJwt(expired, { secret }), null);
});

test('api keys: prefixed, hashed, and recognisable', () => {
  const { token, prefix, hash } = generateApiKey('org');
  assert.ok(token.startsWith('qa_org_'));
  assert.ok(looksLikeApiKey(token));
  assert.equal(prefix, token.slice(0, 12));
  assert.equal(hash, hashToken(token));
  assert.notEqual(generateApiKey('org').token, token);
  assert.ok(!looksLikeApiKey('eyJabc.def.ghi'));
});

test('passwords: scrypt hash verifies, wrong password fails, short password refused', async () => {
  const stored = await hashPassword('correct horse');
  assert.ok(stored.startsWith('scrypt$'));
  assert.equal(await verifyPassword('correct horse', stored), true);
  assert.equal(await verifyPassword('wrong', stored), false);
  assert.equal(await verifyPassword('x', null), false);
  await assert.rejects(hashPassword('short'), /at least 8/);
});

test('slugify: url-safe, bounded, never empty', () => {
  assert.equal(slugify('Acme QA Team!'), 'acme-qa-team');
  assert.equal(slugify('   '), 'org');
  assert.ok(slugify('a'.repeat(100)).length <= 60);
});
