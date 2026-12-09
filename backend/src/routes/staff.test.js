import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isStaff, staffLevel, requireStaff, deps } from './staff.js';
import { staffEmails, isStaffEmail } from '../lib/staff.js';

const env = { STAFF_EMAILS: ' Owner@Example.com, second@example.com ' };
const withUser = (row) => { deps.query = async () => ({ rows: row ? [row] : [] }); };

test('the list is trimmed and lower-cased; an empty setting names nobody', () => {
  assert.deepEqual(staffEmails(env), ['owner@example.com', 'second@example.com']);
  assert.equal(isStaffEmail('OWNER@example.com', env), true);
  assert.equal(isStaffEmail('', {}), false);
  assert.equal(isStaffEmail('', { STAFF_EMAILS: ',' }), false);
  assert.equal(isStaffEmail('owner@example.com', {}), false);
});

test('only a signed-in person with a confirmed, listed address is staff', async () => {
  withUser({ email: 'owner@example.com', verified: true });
  assert.equal(await isStaff({ type: 'user', userId: 'u1' }, env), true);
  // The address comes from the database, whatever the token claims.
  withUser({ email: 'customer@example.com', verified: true });
  assert.equal(await isStaff({ type: 'user', userId: 'u2', email: 'owner@example.com', role: 'owner' }, env), false);
  withUser({ email: 'owner@example.com', verified: false });
  assert.equal(await isStaff({ type: 'user', userId: 'u1' }, env), false);
  withUser(null);
  assert.equal(await isStaff({ type: 'user', userId: 'gone' }, env), false);
});

test('keys are never staff: API key, runner key, legacy key, nothing', async () => {
  withUser({ email: 'owner@example.com', verified: true });
  for (const auth of [{ type: 'apikey', kind: 'org', role: 'member' }, { type: 'system', role: 'system' }, { type: 'legacy', role: 'owner' }, null, undefined]) {
    assert.equal(await isStaff(auth, env), false);
  }
});

test('everyone else is answered 404, as if the path did not exist', async () => {
  withUser({ email: 'customer@example.com', verified: true });
  let status = 0, body = null, passed = false;
  const res = { status(c) { status = c; return this; }, json(b) { body = b; return this; } };
  await requireStaff({ auth: { type: 'user', userId: 'u2', role: 'owner' } }, res, () => { passed = true; });
  assert.equal(passed, false); assert.equal(status, 404); assert.equal(body.ok, false);
});

test('a person added from the page may look; an administrator comes only from the setting', async () => {
  withUser({ email: 'helper@example.com', verified: true, added: true });
  assert.equal(await staffLevel({ type: 'user', userId: 'u3' }, env), 'viewer');
  withUser({ email: 'helper@example.com', verified: false, added: true });
  assert.equal(await staffLevel({ type: 'user', userId: 'u3' }, env), null);
  withUser({ email: 'owner@example.com', verified: true, added: false });
  assert.equal(await staffLevel({ type: 'user', userId: 'u1' }, env), 'admin');
  withUser({ email: 'helper@example.com', verified: true, added: true });
  assert.equal(await staffLevel({ type: 'apikey', kind: 'org' }, env), null);
});
