import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reencryptValue } from './rotateEncryptionKey.js';
import { decryptWithKey, encryptWithKey } from '../lib/crypto.js';

const OLD_KEY_HEX = 'a'.repeat(64);
const NEW_KEY_HEX = 'b'.repeat(64);

test('reencryptValue: round-trips plaintext across a key change', () => {
  const oldStored = encryptWithKey('my-secret-password', Buffer.from(OLD_KEY_HEX, 'hex'));
  const newStored = reencryptValue(OLD_KEY_HEX, NEW_KEY_HEX, oldStored);
  assert.equal(decryptWithKey(newStored, Buffer.from(NEW_KEY_HEX, 'hex')), 'my-secret-password');
});

test('reencryptValue: the new ciphertext is no longer readable with the old key', () => {
  const oldStored = encryptWithKey('rotate-me', Buffer.from(OLD_KEY_HEX, 'hex'));
  const newStored = reencryptValue(OLD_KEY_HEX, NEW_KEY_HEX, oldStored);
  assert.throws(() => decryptWithKey(newStored, Buffer.from(OLD_KEY_HEX, 'hex')));
});

test('reencryptValue: throws loudly if the stored value was not actually encrypted under oldKeyHex', () => {
  const thirdKeyStored = encryptWithKey('wrong-key-entirely', Buffer.from('c'.repeat(64), 'hex'));
  assert.throws(() => reencryptValue(OLD_KEY_HEX, NEW_KEY_HEX, thirdKeyStored));
});
