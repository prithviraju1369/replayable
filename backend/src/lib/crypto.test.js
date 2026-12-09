import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encrypt, decrypt, encryptWithKey, decryptWithKey } from './crypto.js';

const KEY_A = Buffer.from('a'.repeat(64), 'hex');
const KEY_B = Buffer.from('b'.repeat(64), 'hex');

test('encryptWithKey/decryptWithKey: round-trips plaintext under an explicit key', () => {
  const stored = encryptWithKey('hello world', KEY_A);
  assert.equal(decryptWithKey(stored, KEY_A), 'hello world');
});

test('decryptWithKey: fails when given the wrong key', () => {
  const stored = encryptWithKey('secret value', KEY_A);
  assert.throws(() => decryptWithKey(stored, KEY_B));
});

test('encrypt/decrypt: existing env-based API is unaffected by the refactor', () => {
  process.env.SECRET_ENCRYPTION_KEY = 'c'.repeat(64);
  const stored = encrypt('still works');
  assert.equal(decrypt(stored), 'still works');
});
