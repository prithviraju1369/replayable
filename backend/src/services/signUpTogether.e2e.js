// Several people sign up at the same moment with the same workspace name: every one gets a workspace of
// their own (the second got an error page, both had taken the same slug).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerUser } from './identityService.js';
import { query, closePool } from '../db/connection.js';

const stamp = Date.now().toString(36);
const emails = Array.from({ length: 8 }, (_, i) => `e2e-together-${i}-${stamp}@example.test`);
after(async () => {
  const { rows } = await query('SELECT m.org_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = ANY($1)', [emails]);
  await query('DELETE FROM organizations WHERE id = ANY($1)', [rows.map(r => r.org_id)]);
  await query('DELETE FROM users WHERE email = ANY($1)', [emails]);
  await closePool();
});

test('eight sign-ups at once with one workspace name', async () => {
  const done = await Promise.allSettled(emails.map(email => registerUser({ email, password: 'a strong password', name: 'Ana', orgName: `Together ${stamp}` })));
  assert.deepEqual(done.filter(d => d.status === 'rejected').map(d => d.reason.message), []);
  const { rows } = await query('SELECT o.slug FROM organizations o JOIN memberships m ON m.org_id = o.id JOIN users u ON u.id = m.user_id WHERE u.email = ANY($1)', [emails]);
  assert.equal(new Set(rows.map(r => r.slug)).size, 8);
});
