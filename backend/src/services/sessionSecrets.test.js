import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignName, cleanName, PLACEHOLDER } from './sessionSecrets.js';

test('names are upper snake case, with a fallback', () => {
  assert.equal(cleanName('password'), 'PASSWORD');
  assert.equal(cleanName('confirm-password'), 'CONFIRM_PASSWORD');
  assert.equal(cleanName('user[pass word]'), 'USER_PASS_WORD');
  assert.equal(cleanName('   '), 'PASSWORD');
  assert.equal(cleanName('2fa code'), 'S_2FA_CODE');
});
test('the same value keeps one name; a different value under a taken name gets a suffix', () => {
  assert.equal(assignName('PASSWORD', 's3cret', {}), 'PASSWORD');
  assert.equal(assignName('PASSWORD', 's3cret', { PASSWORD: 's3cret' }), 'PASSWORD', 'typed again: same secret');
  assert.equal(assignName('CONFIRM_PASSWORD', 's3cret', { PASSWORD: 's3cret' }), 'PASSWORD', 'the confirmation field holds the same password');
  assert.equal(assignName('PASSWORD', 'other', { PASSWORD: 's3cret' }), 'PASSWORD_2');
  assert.equal(assignName('PASSWORD', 'third', { PASSWORD: 'a', PASSWORD_2: 'b' }), 'PASSWORD_3');
});
test('placeholder shape', () => {
  assert.equal('{{PASSWORD}}'.match(PLACEHOLDER)[1], 'PASSWORD');
  assert.equal('hello {{PASSWORD}}'.match(PLACEHOLDER), null);
});
