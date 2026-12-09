// An invitation lets a person in and never changes what they may do; a removed person can
// come back; only an owner makes or unmakes an owner.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import * as identity from './identityService.js';
import { buildExportBundle, previewImport, executeImportBundle } from './exportImportService.js';
import { encrypt } from '../lib/crypto.js';

const stamp = Date.now().toString(36); const mail = (n) => `ir-${n}-${stamp}@example.test`;
after(async () => {
  await query(`DELETE FROM organizations WHERE id IN (SELECT m.org_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email LIKE $1)`, [`ir-%-${stamp}@example.test`]);
  await query('DELETE FROM users WHERE email LIKE $1', [`ir-%-${stamp}@example.test`]);
});
const person = async (n) => (await identity.registerUser({ email: mail(n), password: 'a-long-password-1', name: n }));
const roleIn = async (org, u) => (await identity.getMembership(org, u))?.role;

test('a member cannot be invited again; an older open invitation never changes a role', async () => {
  const a = await person('a'), b = await person('b');
  await assert.rejects(identity.createInvitation(a.org.id, a.user.id, { email: mail('a'), role: 'viewer' }), e => e.code === 'ALREADY_MEMBER');
  // Two invitations for one address: the first is replaced.
  const one = await identity.createInvitation(a.org.id, a.user.id, { email: mail('b'), role: 'viewer' });
  const two = await identity.createInvitation(a.org.id, a.user.id, { email: mail('b'), role: 'viewer' });
  await assert.rejects(identity.acceptInvitation(one.token, { userId: b.user.id }), e => e.code === 'INVITE_INVALID');
  // They came in another way, as an owner: the link leaves that as it is.
  await query(`INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, 'owner')`, [a.org.id, b.user.id]);
  const joined = await identity.acceptInvitation(two.token, { userId: b.user.id });
  assert.equal(joined.role, 'owner'); assert.equal(await roleIn(a.org.id, b.user.id), 'owner');
});

test('the last owner cannot be demoted by an invitation written straight into the table', async () => {
  const a = await person('sole');
  const { hash, token } = await import('../lib/tokens.js').then(t => t.generateInviteToken());
  await query(`INSERT INTO invitations (org_id, email, role, token_hash, expires_at) VALUES ($1, $2, 'viewer', $3, NOW() + interval '1 day')`, [a.org.id, mail('sole'), hash]);
  await identity.acceptInvitation(token, { userId: a.user.id });
  assert.equal(await roleIn(a.org.id, a.user.id), 'owner');
});

test('a removed person signs in to a workspace of their own, and can be invited back', async () => {
  const a = await person('boss');
  const inv = await identity.createInvitation(a.org.id, a.user.id, { email: mail('leaver'), role: 'member' });
  const { userId } = await identity.acceptInvitation(inv.token, { password: 'a-long-password-2', name: 'Leaver' });
  await identity.removeMember(a.org.id, userId);
  // Two sign-ins at once make one workspace.
  const [x, y] = await Promise.all([identity.issueUserToken(userId), identity.issueUserToken(userId)]);
  assert.equal(x.org.id, y.org.id); assert.notEqual(x.org.id, a.org.id); assert.equal(x.role, 'owner');
  await assert.rejects(identity.issueUserToken(userId, a.org.id), e => e.code === 'FORBIDDEN', 'never back into the one they left');
  const again = await identity.createInvitation(a.org.id, a.user.id, { email: mail('leaver'), role: 'viewer' });
  const back = await identity.acceptInvitation(again.token, { userId });
  assert.equal(back.role, 'viewer');
  // A single sign-on session gets nothing of its own.
  const lone = await person('sso'); await query('DELETE FROM memberships WHERE user_id = $1', [lone.user.id]);
  await assert.rejects(identity.issueUserToken(lone.user.id, null, { ssoOrgId: a.org.id }));
  await query('DELETE FROM organizations WHERE id = $1', [lone.org.id]);
});

test('export and import: columns, names of secrets, no value of any secret, plain or encrypted', async () => {
  const a = await person('exp'), o = a.org.id, cipher = encrypt('hunter2');
  const { rows: [p] } = await query(`INSERT INTO projects (name, org_id) VALUES ('Shop', $1) RETURNING id`, [o]);
  const { rows: [s] } = await query(`INSERT INTO sessions (project_id, title, status, secrets_encrypted) VALUES ($1, 'login', 'completed', $2) RETURNING id`, [p.id, JSON.stringify({ PASSWORD: cipher })]);
  await query(`INSERT INTO actions (session_id, sequence, action_type, value) VALUES ($1, 1, 'fill', '{{PASSWORD}}')`, [s.id]);
  const { rows: [d] } = await query(`INSERT INTO datasets (name, org_id, columns) VALUES ('Users', $1, $2) RETURNING id`, [o, JSON.stringify([{ name: 'IDENTIFIER', secret: false }, { name: 'USER', secret: false }, { name: 'PASS', secret: true }])]);
  await query(`INSERT INTO dataset_rows (dataset_id, identifier, extra_data) VALUES ($1, 'r1', $2)`, [d.id, JSON.stringify({ USER: 'ann', PASS: { enc: cipher } })]);
  const bundle = JSON.parse(JSON.stringify(await buildExportBundle({ projectIds: [p.id], datasetNames: ['Users'] }, o)));
  const text = JSON.stringify(bundle);
  assert.ok(!text.includes(cipher) && !text.includes('hunter2') && !text.includes('"enc"'));
  const pre = await previewImport(bundle, o);
  assert.deepEqual(pre.secretsToEnter, [{ where: 'Dataset "Users (imported)"', names: ['PASS'] }, { where: 'Test "login"', names: ['PASSWORD'] }]);
  assert.deepEqual(pre.projects, ['Shop (imported)']);
  // The import below is a second project beside the ones this workspace has: room for it.
  
  const r = await executeImportBundle(bundle, o);
  const { rows: [nd] } = await query(`SELECT d.columns, r.extra_data FROM datasets d JOIN dataset_rows r ON r.dataset_id = d.id WHERE d.org_id = $1 AND d.name = 'Users (imported)'`, [o]);
  assert.deepEqual(nd.columns.map(c => [c.name, c.secret]), [['IDENTIFIER', false], ['USER', false], ['PASS', true]]); assert.deepEqual(nd.extra_data, { USER: 'ann' });
  const { rows: [ns] } = await query('SELECT meta, secrets_encrypted FROM sessions WHERE project_id = $1', [r.createdProjects[0].id]);
  assert.deepEqual(ns.meta.secretsToEnter, ['PASSWORD']); assert.deepEqual(ns.secrets_encrypted, {});
  // A file that smuggles an encrypted cell into a readable column, and one from before columns travelled.
  bundle.datasets[0].columns[2].secret = false; bundle.datasets[0].rows[0].extraData.PASS = { enc: cipher };
  await executeImportBundle(bundle, o);
  const { rows: [sm] } = await query(`SELECT r.extra_data FROM datasets d JOIN dataset_rows r ON r.dataset_id = d.id WHERE d.org_id = $1 AND d.name = 'Users (imported 2)'`, [o]);
  assert.deepEqual(sm.extra_data, { USER: 'ann' });
  await executeImportBundle({ formatVersion: 1, datasets: [{ name: 'Old', rows: [{ identifier: 'x', username: 'u', extraData: { CITY: 'Rome' }, hasPassword: false }] }] }, o);
  const { rows: [od] } = await query(`SELECT columns FROM datasets WHERE org_id = $1 AND name = 'Old'`, [o]); assert.ok(od.columns.some(c => c.name === 'CITY'));
  for (const bad of [{}, [], null, 'a', { formatVersion: 9 }]) await assert.rejects(previewImport(bad, o), e => /Replayable/.test(e.message));
});
