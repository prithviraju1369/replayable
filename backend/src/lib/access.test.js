import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accessMode, inviteOnly, newAccess } from './access.js';

test('open to everybody, also on the live service; only "invite" closes the door', () => {
  for (const env of [{}, { NODE_ENV: 'production' }, { ACCESS_MODE: ' Open ' }, { NODE_ENV: 'production', ACCESS_MODE: '' }, { ACCESS_MODE: 'opne' }]) { assert.equal(accessMode(env), 'open', JSON.stringify(env)); assert.equal(inviteOnly(env), false); assert.equal(newAccess(env), 'approved'); }
  for (const env of [{ ACCESS_MODE: 'invite' }, { NODE_ENV: 'production', ACCESS_MODE: ' Invite ' }]) { assert.equal(accessMode(env), 'invite'); assert.equal(newAccess(env), 'pending'); }
});
