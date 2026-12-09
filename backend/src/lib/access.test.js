import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accessMode, inviteOnly, newAccess } from './access.js';

test('only "open" opens the door; the live service is closed without a word, and so is a mistake', () => {
  assert.equal(accessMode({}), 'open', 'a developer\'s machine');
  for (const env of [{ NODE_ENV: 'production' }, { ACCESS_MODE: 'invite' }, { ACCESS_MODE: 'opne' }, { NODE_ENV: 'production', ACCESS_MODE: '' }, { ACCESS_MODE: 'false' }]) { assert.equal(accessMode(env), 'invite', JSON.stringify(env)); assert.equal(inviteOnly(env), true); assert.equal(newAccess(env), 'pending'); }
  for (const env of [{ ACCESS_MODE: ' Open ' }, { NODE_ENV: 'production', ACCESS_MODE: 'open' }]) { assert.equal(accessMode(env), 'open'); assert.equal(newAccess(env), 'approved'); }
});
