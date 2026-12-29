// When the recorder asks again before a changed test runs in the person's own browser: whenever anything but that
// person can change its steps. Against the real database.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { query, closePool } from '../db/connection.js';
import { generateApiKey } from '../lib/tokens.js';
import { keyMayCall } from '../middleware/keyScope.js';
import { othersCanEdit } from './browserOptionsService.js';

const stamp = Date.now().toString(36);
let orgId; const users = [];
after(async () => {
  if (orgId) await query('DELETE FROM organizations WHERE id = $1', [orgId]);
  if (users.length) await query('DELETE FROM users WHERE id = ANY($1)', [users]);
  await closePool();
});
const member = async (name, role) => {
  const { rows: [u] } = await query('INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id', [`${name}-${stamp}@example.test`, name]);
  users.push(u.id);
  await query('INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, $3)', [orgId, u.id, role]);
};
const key = async (kind, used) => {
  const k = generateApiKey(kind);
  const { rows: [row] } = await query('INSERT INTO api_keys (org_id, kind, name, prefix, token_hash, last_used_at) VALUES ($1, $2, $2, $3, $4, $5) RETURNING id', [orgId, kind, k.prefix, k.hash, used ? new Date() : null]);
  return row.id;
};

test('one editor alone is not asked again; a second editor or a workspace key that was used is a reason to ask', async () => {
  ({ rows: [{ id: orgId }] } = await query('INSERT INTO organizations (name, slug) VALUES ($1, $1) RETURNING id', [`others-${stamp}`]));
  await member('owner', 'owner');
  assert.equal(await othersCanEdit(orgId), false, 'one person');
  await member('viewer', 'viewer');
  await key('worker', true); await key('ci', true); await key('org', false);
  assert.equal(await othersCanEdit(orgId), false, 'a viewer, a worker key, a CI key and a workspace key never used change nothing');
  const inUse = await key('org', true);
  assert.equal(await othersCanEdit(orgId), true, 'a workspace key in use');
  await query('UPDATE api_keys SET revoked_at = NOW() WHERE id = $1', [inUse]);
  assert.equal(await othersCanEdit(orgId), true, 'switched off since: it may have changed a test before');
  await query('DELETE FROM api_keys WHERE id = $1', [inUse]);
  const event = (action, details) => query(`INSERT INTO audit_events (org_id, actor_type, action, details) VALUES ($1, 'user', $2, $3)`, [orgId, action, details]);
  await event('member.removed', { role: 'viewer' }); await event('member.role_changed', { from: 'owner', to: 'admin' });
  assert.equal(await othersCanEdit(orgId), false, 'a viewer who left, an owner who became an admin');
  await event('member.removed', { role: 'member' });
  assert.equal(await othersCanEdit(orgId), true, 'an editor who left');
  await query('DELETE FROM audit_events WHERE org_id = $1', [orgId]);
  await event('member.role_changed', { from: 'member', to: 'viewer' });
  assert.equal(await othersCanEdit(orgId), true, 'an editor who only reads now');
  await query('DELETE FROM audit_events WHERE org_id = $1', [orgId]);
  await member('second', 'member');
  assert.equal(await othersCanEdit(orgId), true, 'a second editor');
  assert.equal(await othersCanEdit(null), true, 'not known: ask');
});

test('of the keys and connected apps only a workspace key may edit steps', () => {
  const change = (kind) => [['PUT', '/sessions/1/actions'], ['PUT', '/sessions/actions/1'], ['PATCH', '/sessions/1'], ['DELETE', '/sessions/actions/1']].some(([m, p]) => keyMayCall(kind, m, p));
  assert.deepEqual(['org', 'worker', 'ci', 'mcp'].map(change), [true, false, false, false]);
});
