// Invite only, end to end against the real database and the app in this process: every way
// to get an account, and every credential, is held at the gate until an administrator decides.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import crypto from 'crypto';

process.env.ACCESS_MODE = 'invite';
process.env.EMAIL_VERIFICATION = 'required';
process.env.AUTH_RATE_LIMIT = '100000'; process.env.API_RATE_LIMIT = '1000000';
const stamp = Date.now().toString(36);
const BOSS = `boss-${stamp}@example.test`;
process.env.STAFF_EMAILS = BOSS;

const { app } = await import('../app.js');
const { query } = await import('../db/connection.js');
const access = await import('./accessService.js');
const identity = await import('./identityService.js');
const { hashToken } = await import('../lib/tokens.js');
const { provision } = await import('./ssoService.js');

const mails = [];
access.deps.sendEmail = async (kind, to, data) => { mails.push({ kind, to, data }); return { ok: true }; };
const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
after(async () => {
  await query('DELETE FROM organizations WHERE id IN (SELECT m.org_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email LIKE $1)', [`%-${stamp}@example.test`]).catch(() => {});
  await query('DELETE FROM access_invites WHERE email LIKE $1', [`%-${stamp}@example.test`]);
  await query('DELETE FROM users WHERE email LIKE $1', [`%-${stamp}@example.test`]).catch(() => {});
  server.closeAllConnections(); server.close(); setTimeout(() => process.exit(), 200).unref();
});
async function api(path, { method = 'GET', token, body, headers } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await res.text(); let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
const mail = (n) => `${n}-${stamp}@example.test`;
const confirm = (email) => query('UPDATE users SET email_verified_at = NOW() WHERE email = $1', [email]);
async function person(name, { confirmed = true, source } = {}) {
  const email = mail(name), r = await api('/auth/register', { method: 'POST', body: { email, password: 'a long password', name, source } });
  assert.equal(r.status, 201, r.text);
  if (confirmed) await confirm(email);
  return { email, id: r.data.user.id, org: r.data.org.id, token: r.data.token };
}
const refused = async (token, why = 'pending') => {
  for (const [method, path, body] of [['GET', '/projects'], ['POST', '/projects', { name: 'x' }], ['GET', '/orgs/current/members'], ['POST', '/orgs', { name: 'x' }], ['POST', '/orgs/current/api-keys', { name: 'k' }], ['POST', '/orgs/current/invitations', { email: mail('other') }],
    ['POST', '/workers/register', { name: 'w' }], ['POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'initialize' }], ['GET', '/billing'], ['GET', '/staff/overview'], ['POST', '/support', { subject: 'x', message: 'y' }], ['POST', '/auth/switch-org', {}], ['POST', '/oauth/authorize', {}], ['GET', '/nothing']]) {
    const r = await api(path, { method, token, body });
    assert.deepEqual([r.status, r.data.code, r.data.access], [403, 'ACCESS_REQUIRED', why], `${method} ${path} ${r.text.slice(0, 120)}`);
  }
};
const boss = await person('boss');

test('a new account can do nothing, sees that it waits, and the administrators are told once', async () => {
  const p = await person('ann', { confirmed: false });
  assert.equal((await api('/projects', { token: p.token })).data.code, 'EMAIL_UNVERIFIED', 'the address first');
  const early = await api('/auth/me', { token: p.token }); assert.deepEqual([early.status, early.data.access], [200, undefined]); await api('/auth/verify-email/resend', { method: 'POST', token: p.token });
  assert.equal((await api('/auth/access-note', { method: 'PUT', token: p.token, body: { note: 'x' } })).data.code, 'EMAIL_UNVERIFIED');
  assert.equal(mails.filter(m => m.kind === 'access-request' && m.data.email === p.email).length, 0, 'nobody is told before that');
  await confirm(p.email);
  await refused(p.token);
  const me = await api('/auth/me', { token: p.token });
  assert.deepEqual([me.status, me.data.access, me.data.accessNote], [200, 'pending', null]);
  assert.deepEqual(mails.filter(m => m.kind === 'access-request' && m.data.email === p.email).map(m => m.to), [BOSS]);
  assert.equal((await api('/auth/access-note', { method: 'PUT', token: p.token, body: { note: ' our shop ' } })).status, 200);
  assert.equal((await api('/auth/me', { token: p.token })).data.accessNote, 'our shop');
  // Signing in again changes nothing.
  const again = await api('/auth/login', { method: 'POST', body: { email: p.email, password: 'a long password' } });
  await refused(again.data.token);
  const list = (await api('/staff/access', { token: boss.token })).data;
  assert.ok(list.waiting.some(w => w.id === p.id && w.note === 'our shop')); assert.equal(list.mode, 'invite');
  assert.equal(list.waiting.find(w => w.id === p.id).cameFrom, null, 'nothing carried, nothing made up');
  assert.ok((await api('/staff/overview', { token: boss.token })).data.overview.attention.some(a => /for access/.test(a.text)));
  // Approved: the same session works, and the person is told.
  const done = await api('/staff/access/approve', { method: 'POST', token: boss.token, body: { userId: p.id } });
  assert.equal(done.status, 200, done.text); assert.ok(!done.data.waiting.some(w => w.id === p.id));
  assert.deepEqual(mails.filter(m => m.to === p.email).map(m => m.kind), ['access-granted']);
  assert.equal((await api('/projects', { token: p.token })).status, 200); assert.equal((await api('/auth/me', { token: p.token })).data.access, undefined);
  assert.equal((await api('/staff/access/approve', { method: 'POST', token: boss.token, body: { userId: p.id } })).status, 409, 'once');
});

test('every other way to an account ends at the same gate', async () => {
  // A teammate's invitation, as a new account and joined by an account that waits.
  const { token } = await identity.createInvitation(boss.org, boss.id, { email: mail('team') });
  await query('UPDATE invitations SET mailed_only_at = NOW() WHERE token_hash = $1', [hashToken(token)]);
  const t = await api(`/auth/invitations/${token}/accept`, { method: 'POST', body: { password: 'a long password', name: 'T' } });
  assert.equal(t.status, 200, t.text); await refused(t.data.token);
  const waiting = (await api('/staff/access', { token: boss.token })).data.waiting;
  assert.ok(waiting.find(w => w.email === mail('team')).teams.length === 1, 'the administrator sees who invited them');
  assert.equal((await api('/orgs/current/members', { token: boss.token })).data.members.find(m => m.email === mail('team')).access, 'pending');
  const j = await person('join'), inv = await identity.createInvitation(boss.org, boss.id, { email: j.email });
  assert.equal((await api(`/auth/invitations/${inv.token}/join`, { method: 'POST', token: j.token })).data.code, 'ACCESS_REQUIRED');
  // The desktop app and the recorder: a hand-off cannot be approved, and one approved before gives a session that waits.
  for (const client of ['desktop', 'extension']) {
    const h = (await api('/auth/handoff/start', { method: 'POST', body: { client } })).data;
    assert.equal((await api(`/auth/handoff/${h.code}/approve`, { method: 'POST', token: j.token, body: {} })).data.code, 'ACCESS_REQUIRED', client);
    const handoff = await import('./handoffService.js'); await handoff.approve(h.code, j.id);
    const c = await api(`/auth/handoff/${h.code}/claim`, { method: 'POST', body: { secret: h.secret } });
    assert.equal(c.status, 200, c.text); await refused(c.data.token);
  }
  // A company's single sign-on.
  
  const s = await provision({ orgId: boss.org, email: mail('sso'), name: 'S', subject: 's' });
  await refused((await identity.issueUserToken(s.userId, boss.org, { ssoOrgId: boss.org })).token);
  // A password reset is no way in.
  await query('UPDATE users SET sessions_valid_after = NULL WHERE id = $1', [j.id]);
  await refused((await identity.issueUserToken(j.id)).token);
  // Any row nobody decided about waits: that is what the database gives by itself.
  const { rows: [raw] } = await query('INSERT INTO users (email, email_verified_at) VALUES ($1, NOW()) RETURNING id, access_status', [mail('raw')]);
  assert.equal(raw.access_status, 'pending'); await refused((await identity.issueUserToken(raw.id)).token);
});

test('taking access away stops sessions, keys, computers and connected apps at once', async () => {
  const p = await person('gone'); await access.approve(p.id, boss.id);
  const key = async (kind) => (await identity.createApiKey(p.org, p.id, { name: kind, kind })).token;
  const tokens = { org: await key('org'), ci: await key('ci'), worker: await key('worker') };
  const app1 = `qa_mcp_${crypto.randomBytes(24).toString('base64url')}`;
  const { rows: [client] } = await query(`INSERT INTO oauth_clients (client_id, name, redirect_uris) VALUES ($1, 'App', '["https://a.example/cb"]') RETURNING client_id`, [`c-${stamp}`]);
  {
    const { rows: [g] } = await query('INSERT INTO oauth_grants (client_id, org_id, user_id) VALUES ($1, $2, $3) RETURNING id', [client.client_id, p.org, p.id]);
    await query(`INSERT INTO oauth_tokens (grant_id, kind, token_hash, expires_at) VALUES ($1, 'access', $2, NOW() + interval '1 hour')`, [g.id, hashToken(app1)]);
  }
  const { signJwt } = await import('../lib/tokens.js');
  const cut = signJwt({ sub: p.id, org: p.org, role: 'owner', email: p.email, scope: 'agent-run', run: crypto.randomUUID() });
  assert.equal((await api('/projects', { token: tokens.org })).status, 200); assert.equal((await api('/projects', { token: app1 })).status, 200);
  assert.notEqual((await api('/workers/register', { method: 'POST', token: tokens.worker, body: { name: 'w', kind: 'local' } })).status, 403);
  // A key made by somebody who stays, in the same workspace.
  const mate = await person('mate'); await access.approve(mate.id, boss.id);
  await query(`INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, 'admin')`, [p.org, mate.id]);
  const mates = (await identity.createApiKey(p.org, mate.id, { name: 'm', kind: 'org' })).token;
  const { rows: [nobodys] } = await query(`SELECT id FROM api_keys WHERE token_hash = $1`, [hashToken((await identity.createApiKey(p.org, null, { name: 'n', kind: 'org' })).token)]);
  assert.ok(nobodys);
  const d = await api('/staff/access/decline', { method: 'POST', token: boss.token, body: { userId: p.id } });
  assert.equal(d.status, 200, d.text); assert.ok(d.data.declined.some(x => x.id === p.id));
  await refused(p.token, 'declined');
  for (const [k, token] of Object.entries(tokens)) assert.deepEqual([k, (await api('/projects', { token })).data.code], [k, 'ACCESS_REQUIRED']);
  assert.equal((await api('/auth/me', { token: tokens.worker })).status, 403, 'a key sees nothing at all');
  assert.equal((await api('/auth/me', { token: cut })).data.code, 'ACCESS_REQUIRED');
  assert.equal((await api('/projects', { token: app1 })).data.code, 'ACCESS_REQUIRED');
  assert.equal((await api('/projects', { token: mates })).status, 200, 'the workspace of the others goes on');
  assert.equal((await api('/projects', { token: mate.token })).status, 200);
  // Nobody of the workspace is let in any more: no key of it works, also one that is nobody's.
  await access.decline(mate.id, boss.id);
  const free = (await identity.createApiKey(p.org, null, { name: 'n2', kind: 'org' })).token;
  for (const t of [mates, free]) assert.equal((await api('/projects', { token: t })).data.code, 'ACCESS_REQUIRED');
  // A declined person does not ask again, and signing up again is not a way around.
  await api('/auth/me', { token: p.token }); assert.equal(mails.filter(m => m.kind === 'access-request' && m.data.email === mate.email).length, 0);
  assert.equal((await api('/auth/register', { method: 'POST', body: { email: p.email, password: 'another password' } })).status, 409);
  // Let in again.
  await access.approve(p.id, boss.id); assert.equal((await api('/projects', { token: p.token })).status, 200); assert.equal((await api('/projects', { token: tokens.org })).status, 200);
});

test('an invited address is let in once it is confirmed, and only then', async () => {
  const email = mail('guest');
  const r = await api('/staff/access/invite', { method: 'POST', token: boss.token, body: { email: ` ${email.toUpperCase()} ` } });
  assert.equal(r.status, 200, r.text); assert.ok(r.data.invites.some(i => i.email === email));
  assert.match(mails.find(m => m.kind === 'access-invite' && m.to === email).data.url, /\/signup\?email=guest/);
  const p = await person('guest', { confirmed: false });
  assert.equal((await api('/projects', { token: p.token })).data.code, 'EMAIL_UNVERIFIED', 'whoever types the address is not its owner');
  assert.equal(await access.settle(p.id), 'pending');
  await confirm(email);
  assert.equal((await api('/projects', { token: p.token })).status, 200);
  assert.ok(!(await api('/staff/access', { token: boss.token })).data.invites.some(i => i.email === email));
  // Access taken away: the old invitation does not bring it back.
  await access.decline(p.id, boss.id); await refused(p.token, 'declined');
  // Withdrawn before it was used.
  await access.invite(mail('late'), boss.id); assert.equal((await api('/staff/access/invite-remove', { method: 'POST', token: boss.token, body: { email: mail('late') } })).status, 200);
  await refused((await person('late')).token);
  // Somebody who waits already is let in by the invitation; an account whose address was never confirmed is not.
  const w = await person('waits'); assert.equal((await access.invite(w.email, boss.id)).approved, true); assert.equal((await api('/projects', { token: w.token })).status, 200);
  const u = await person('unconf', { confirmed: false }); assert.equal((await access.invite(u.email, boss.id)).approved, false);
  assert.equal((await query('SELECT access_status FROM users WHERE id = $1', [u.id])).rows[0].access_status, 'pending');
  await assert.rejects(access.approve(u.id, boss.id), /not waiting/);
  for (const bad of ['x', 'a@b', 'a b@c.de', '']) assert.equal((await api('/staff/access/invite', { method: 'POST', token: boss.token, body: { email: bad } })).status, 400, bad);
});

test('a decision taken in the same moment is never overwritten', async () => {
  for (let i = 0; i < 12; i++) {
    const p = await person(`race${i}`); await query('INSERT INTO access_invites (email) VALUES ($1)', [p.email]);
    await Promise.all([access.settle(p.id), access.decline(p.id, boss.id), access.settle(p.id)]);
    assert.equal((await query('SELECT access_status FROM users WHERE id = $1', [p.id])).rows[0].access_status, 'declined', `round ${i}`);
    assert.equal(await access.settle(p.id), 'declined');
  }
  // Held by a transaction that declines: the automatic approval waits for it and sees it.
  const p = await person('held'); await query('INSERT INTO access_invites (email) VALUES ($1)', [p.email]);
  const { withTransaction } = await import('../db/connection.js'); let late;
  await withTransaction(async (c) => { await c.query(`UPDATE users SET access_status = 'declined' WHERE id = $1`, [p.id]); late = access.settle(p.id); await new Promise(r => setTimeout(r, 200)); await c.query('DELETE FROM access_invites WHERE email = $1', [p.email]); });
  assert.equal(await late, 'declined');
});

test('only an administrator decides; nobody locks the administrators out', async () => {
  const p = await person('plain'); await access.approve(p.id, boss.id);
  const target = await person('target');
  for (const what of ['approve', 'decline', 'invite', 'invite-remove']) assert.equal((await api(`/staff/access/${what}`, { method: 'POST', token: p.token, body: { userId: target.id, email: mail('zz') } })).status, 404, what);
  assert.equal((await api('/staff/access', { token: p.token })).status, 404);
  const v = await person('viewer'); await query('INSERT INTO staff_members (email, added_by) VALUES ($1, $2)', [v.email, boss.id]);
  assert.equal((await api('/projects', { token: v.token })).status, 200, 'whoever may open the admin page is in');
  assert.equal((await api('/staff/access', { token: v.token })).data.canManage, false);
  for (const what of ['approve', 'decline', 'invite', 'invite-remove']) assert.equal((await api(`/staff/access/${what}`, { method: 'POST', token: v.token, body: { userId: target.id, email: mail('zz') } })).status, 403, what);
  for (const id of [boss.id, v.id]) assert.equal((await api('/staff/access/decline', { method: 'POST', token: boss.token, body: { userId: id } })).status, 409);
  await query('DELETE FROM staff_members WHERE email = $1', [v.email]);
  for (const id of ['x', null, "' OR 1=1", crypto.randomUUID()]) assert.ok([404, 409].includes((await api('/staff/access/decline', { method: 'POST', token: boss.token, body: { userId: id } })).status));
  const key = (await identity.createApiKey(boss.org, boss.id, { name: 'k', kind: 'org' })).token;
  assert.equal((await api('/staff/access/approve', { method: 'POST', token: key, body: { userId: target.id } })).status, 404, 'no key decides');
  for (const q of ['%', '_', "'", 'target']) assert.equal((await api(`/staff/access?q=${encodeURIComponent(q)}`, { token: boss.token })).status, 200);
});

test('open: nobody waits, and what was made while open keeps access when it is closed', async () => {
  process.env.ACCESS_MODE = 'open';
  const p = await person('open'); assert.equal((await api('/projects', { token: p.token })).status, 200);
  process.env.ACCESS_MODE = 'invite'; assert.equal((await api('/projects', { token: p.token })).status, 200);
  assert.equal((await api('/auth/config')).data.access, 'invite');
  // Open, a person an administrator removed stays out, with their keys.
  process.env.ACCESS_MODE = 'open';
  const gone = await person('removed-while-open'); const goneKey = (await identity.createApiKey(gone.org, gone.id, { name: 'k', kind: 'org' })).token;
  assert.equal((await api('/projects', { token: gone.token })).status, 200);
  await access.decline(gone.id, boss.id);
  for (const t of [gone.token, goneKey]) { const r = await api('/projects', { token: t }); assert.equal(r.status, 403); assert.equal(r.data.access, 'declined'); }
  // A workspace key with no maker stops too once everybody of its workspace was removed.
  const orphan = (await identity.createApiKey(gone.org, null, { name: 'nobody', kind: 'org' })).token;
  { const r = await api('/projects', { token: orphan }); assert.equal(r.status, 403); assert.equal(r.data.access, 'declined'); }
  process.env.ACCESS_MODE = 'invite';
  // The runner key is nobody's account.
  process.env.RUNNER_KEY = 'runner-key-for-this-test-only-0000'; assert.notEqual((await api('/workers/register', { method: 'POST', token: process.env.RUNNER_KEY, body: { name: 'h', kind: 'hosted' } })).data.code, 'ACCESS_REQUIRED');
});

test('how a person found Replayable: the carried visit, kept once, and their own answer', async () => {
  const p = await person('finder', { source: { ref: 'https://www.linkedin.com/feed/', land: '/playwright-test-recorder', page: '/pricing', utm_campaign: 'dec', junk: 'x' } });
  await api('/auth/access-note', { method: 'PUT', token: p.token, body: { heardFrom: 'ai', heardDetail: ' Claude ' } });
  assert.deepEqual((await api('/auth/me', { token: p.token })).data.accessHeard, { from: 'ai', detail: 'Claude' });
  assert.equal((await api('/auth/access-note', { method: 'PUT', token: p.token, body: { heardFrom: 'made-up' } })).status, 200);
  assert.equal((await api('/auth/me', { token: p.token })).data.accessHeard, null, 'an unknown answer is not kept');
  await api('/auth/access-note', { method: 'PUT', token: p.token, body: { heardFrom: 'friend', heardDetail: 'a colleague' } });
  const w = (await api('/staff/access', { token: boss.token })).data.waiting.find(x => x.id === p.id);
  assert.equal(w.cameFrom, 'LinkedIn, campaign dec; first read /playwright-test-recorder');
  assert.equal(w.heard, 'A friend or colleague: a colleague');
  assert.equal(w.note, null, 'the answer does not touch the note');
  assert.equal(w.signup_source, undefined, 'only the words go to the page');
});
