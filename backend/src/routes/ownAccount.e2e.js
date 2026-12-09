// A person about their own account (review round three, D5): PUT /auth/profile, POST /auth/password/change,
// POST /auth/account/deletion-request, and (third look of 2026-12-07) GET /auth/account/deletion-request and
// POST /auth/account/deletion-request/withdraw. End to end against the real database and the app in this process.
//   - each changes only the person who is signed in: there is no id to hand in, and a teammate's name,
//     password and account stay as they were ("another person");
//   - a viewer may (it is their own account), and still changes nothing of the workspace;
//   - a key is refused on all three, whatever its kind;
//   - a changed password ends the person's other sessions and keeps the one that asked;
//   - a deletion request deletes NOTHING: it lands with support and in the audit log.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';

const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const stamp = Date.now().toString(36);
const emails = [];
const PASSWORD = 'a strong password';

after(async () => {
  await new Promise(r => server.close(r));
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]);
  const ids = rows.map(r => r.id);
  await query('DELETE FROM support_requests WHERE user_email = ANY($1)', [emails]);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
  await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]);
  await query('DELETE FROM users WHERE id = ANY($1)', [ids]);
  await closePool();
});

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
const mail = (label) => { const e = `e2e-own-${label}-${stamp}@example.test`; emails.push(e); return e; };
async function workspace(label, name) {
  const email = mail(label);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: PASSWORD, orgName: `Own account ${label} ${stamp}`, name } });
  assert.equal(reg.status, 201, reg.text);
  
  return { token: reg.data.token, org: reg.data.org, user: reg.data.user, email };
}
async function join(owner, label, role, name) {
  const email = mail(label);
  const inv = await api('/orgs/current/invitations', { method: 'POST', token: owner.token, body: { email, role } });
  assert.equal(inv.status, 201, inv.text);
  const acc = await api(`/auth/invitations/${inv.data.token}/accept`, { method: 'POST', body: { password: PASSWORD, name } });
  assert.equal(acc.status, 200, acc.text);
  return { token: acc.data.token, user: acc.data.user, email };
}
const key = async (owner, kind) => (await api('/orgs/current/api-keys', { method: 'POST', token: owner.token, body: { name: `own ${kind}`, kind } })).data.token;
const userRow = async (email) => (await query('SELECT id, name, password_hash, sessions_valid_after FROM users WHERE email = $1', [email])).rows[0];

const owner = await workspace('owner', 'Olga Owner');
const mate = await join(owner, 'mate', 'member', 'Mia Member');
const viewer = await join(owner, 'viewer', 'viewer', 'Vik Viewer');

test('a name: the person changes their own, a teammate\'s stays, an empty one is refused', async () => {
  const before = await userRow(mate.email);
  const r = await api('/auth/profile', { method: 'PUT', token: owner.token, body: { name: '  Olga   Ownerova ' } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.data.user.name, 'Olga Ownerova');
  assert.equal((await api('/auth/me', { token: owner.token })).data.user.name, 'Olga Ownerova');
  // Another person: nothing in the request can name them. An id or an address in the body is ignored.
  const sly = await api('/auth/profile', { method: 'PUT', token: owner.token, body: { name: 'Changed by Olga', userId: before.id, id: before.id, email: mate.email } });
  assert.equal(sly.status, 200);
  assert.equal((await userRow(mate.email)).name, 'Mia Member');
  assert.equal((await userRow(owner.email)).name, 'Changed by Olga');
  for (const bad of ['', '   ', 'x'.repeat(121)]) assert.equal((await api('/auth/profile', { method: 'PUT', token: owner.token, body: { name: bad } })).status, 400);
});

test('a viewer may change their own name and password, and still nothing of the workspace', async () => {
  const r = await api('/auth/profile', { method: 'PUT', token: viewer.token, body: { name: 'Viktor Viewer' } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.data.user.name, 'Viktor Viewer');
  const pw = await api('/auth/password/change', { method: 'POST', token: viewer.token, body: { currentPassword: PASSWORD, newPassword: 'another strong one' } });
  assert.equal(pw.status, 200, pw.text);
  assert.equal((await api('/auth/me', { token: pw.data.token })).data.role, 'viewer');
  const rename = await api('/orgs/current', { method: 'PATCH', token: pw.data.token, body: { name: 'Taken over' } });
  assert.equal(rename.status, 403);
  viewer.token = pw.data.token;
});

test('a key is refused on all three, whatever its kind, and so is nobody', async () => {
  for (const kind of ['org', 'ci', 'worker']) {
    const token = await key(owner, kind);
    assert.ok(token, kind);
    for (const [method, path, body] of [['PUT', '/auth/profile', { name: 'A key' }], ['POST', '/auth/password/change', { currentPassword: PASSWORD, newPassword: 'made by a key 1' }], ['POST', '/auth/account/deletion-request', { reason: 'a key asks' }], ['GET', '/auth/account/deletion-request'], ['POST', '/auth/account/deletion-request/withdraw', {}]]) {
      const r = await api(path, { method, token, body });
      assert.equal(r.status, 403, `${kind} ${path}: ${r.text}`);
    }
  }
  for (const [method, path] of [['PUT', '/auth/profile'], ['POST', '/auth/password/change'], ['POST', '/auth/account/deletion-request'], ['GET', '/auth/account/deletion-request'], ['POST', '/auth/account/deletion-request/withdraw']]) {
    assert.equal((await api(path, { method, ...(method === 'GET' ? {} : { body: { name: 'x' } }) })).status, 401, path);
  }
  assert.equal((await userRow(owner.email)).name, 'Changed by Olga');
  const { rows } = await query('SELECT 1 FROM support_requests WHERE org_id = $1', [owner.org.id]);
  assert.equal(rows.length, 0);
});

test('a password: the current one is needed, the rules are the server\'s, other sessions end, a teammate\'s is untouched', async () => {
  const mateBefore = await userRow(mate.email);
  // A second session of the same person (another device).
  const other = await api('/auth/login', { method: 'POST', body: { email: owner.email, password: PASSWORD } });
  assert.equal(other.status, 200, other.text);
  const wrong = await api('/auth/password/change', { method: 'POST', token: owner.token, body: { currentPassword: 'not it', newPassword: 'a new strong password' } });
  assert.equal(wrong.status, 400); assert.equal(wrong.data.code, 'WRONG_PASSWORD');
  const short = await api('/auth/password/change', { method: 'POST', token: owner.token, body: { currentPassword: PASSWORD, newPassword: 'short' } });
  assert.equal(short.status, 400); assert.match(short.data.error, /at least 8/);
  const same = await api('/auth/password/change', { method: 'POST', token: owner.token, body: { currentPassword: PASSWORD, newPassword: PASSWORD } });
  assert.equal(same.status, 400);
  // The other session must be older than the second the change happens in.
  await new Promise(r => setTimeout(r, 1100));
  const ok = await api('/auth/password/change', { method: 'POST', token: owner.token, body: { currentPassword: PASSWORD, newPassword: 'a new strong password' } });
  assert.equal(ok.status, 200, ok.text);
  assert.ok(ok.data.token && ok.data.token !== owner.token);
  // The session that asked goes on with its new token; the old token and the other device are signed out.
  assert.equal((await api('/auth/me', { token: ok.data.token })).status, 200);
  assert.equal((await api('/auth/me', { token: other.data.token })).status, 401);
  assert.equal((await api('/auth/me', { token: owner.token })).status, 401);
  // The new password signs in, the old one does not.
  assert.equal((await api('/auth/login', { method: 'POST', body: { email: owner.email, password: PASSWORD } })).status, 401);
  assert.equal((await api('/auth/login', { method: 'POST', body: { email: owner.email, password: 'a new strong password' } })).status, 200);
  // Another person: their password and their sessions are as they were.
  const mateAfter = await userRow(mate.email);
  assert.equal(mateAfter.password_hash, mateBefore.password_hash);
  assert.equal(String(mateAfter.sessions_valid_after), String(mateBefore.sessions_valid_after));
  assert.equal((await api('/auth/me', { token: mate.token })).status, 200);
  owner.token = ok.data.token;
  // The audit log says it, without any password.
  const log = await api('/orgs/current/audit-log?action=account.password_changed', { token: owner.token });
  assert.equal(log.status, 200, log.text);
  assert.ok(log.data.events.some(e => e.actor.email === owner.email && /Changed their own password/.test(e.summary)), JSON.stringify(log.data.events));
  assert.ok(!JSON.stringify(log.data.events).includes('a new strong password'));
});

test('an account without a password (single sign-on) is told where its password lives', async () => {
  const g = await workspace('nopass', 'Nora No-password');
  await query('UPDATE users SET password_hash = NULL WHERE email = $1', [g.email]);
  const s = await api('/auth/password/change', { method: 'POST', token: g.token, body: { currentPassword: PASSWORD, newPassword: 'a new strong password' } });
  assert.equal(s.status, 409); assert.equal(s.data.code, 'NO_PASSWORD'); assert.match(s.data.error, /company's sign-in/);
});

test('asking for deletion deletes nothing: it reaches support with the account and workspace named, and the audit log', async () => {
  const counts = async () => (await query(`SELECT (SELECT COUNT(*)::int FROM users WHERE email = ANY($1)) AS users, (SELECT COUNT(*)::int FROM memberships WHERE org_id = $2) AS members, (SELECT COUNT(*)::int FROM organizations WHERE id = $2) AS orgs`, [emails, owner.org.id])).rows[0];
  const before = await counts();
  const r = await api('/auth/account/deletion-request', { method: 'POST', token: mate.token, body: { reason: 'We moved to another tool', userId: (await userRow(owner.email)).id, email: owner.email } });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.data.already, false);
  assert.deepEqual(await counts(), before);
  assert.equal((await api('/auth/me', { token: mate.token })).status, 200);
  const { rows: [req] } = await query('SELECT user_email, subject, message, org_id FROM support_requests WHERE id = $1', [r.data.id]);
  // It is about the person who asked, whoever the body names.
  assert.equal(req.user_email, mate.email);
  assert.equal(req.subject, 'Account deletion request');
  assert.equal(req.org_id, owner.org.id);
  assert.ok(req.message.includes(mate.email) && !req.message.includes(owner.email), req.message);
  assert.ok(req.message.includes(`Own account owner ${stamp}`) && req.message.includes('We moved to another tool') && req.message.includes('Nothing was deleted by the app'), req.message);
  assert.ok(!/ONLY OWNER/.test(req.message), 'a member owns no workspace');
  // Asked again while it is open: the first is in hand, nothing new is sent.
  const again = await api('/auth/account/deletion-request', { method: 'POST', token: mate.token, body: {} });
  assert.equal(again.status, 200); assert.equal(again.data.already, true); assert.equal(again.data.id, r.data.id);
  assert.equal((await query('SELECT COUNT(*)::int AS n FROM support_requests WHERE user_email = $1', [mate.email])).rows[0].n, 1);
  // The only owner: support is told the workspace goes with the account.
  const own = await api('/auth/account/deletion-request', { method: 'POST', token: owner.token, body: {} });
  assert.equal(own.status, 201, own.text);
  const { rows: [mine] } = await query('SELECT message FROM support_requests WHERE id = $1', [own.data.id]);
  assert.match(mine.message, /ONLY OWNER/); assert.match(mine.message, /No reason given/);
  assert.deepEqual(await counts(), before);
  // A viewer may ask too: it is their own account.
  assert.equal((await api('/auth/account/deletion-request', { method: 'POST', token: viewer.token, body: {} })).status, 201);
  const log = await api('/orgs/current/audit-log?action=account.deletion_requested', { token: owner.token });
  assert.equal(log.status, 200, log.text);
  const said = log.data.events.map(e => `${e.actor.email}: ${e.summary}`);
  assert.ok(said.some(x => x.startsWith(mate.email) && /Asked support to delete their account\. Nothing was deleted by the app/.test(x)), said.join('\n'));
  assert.ok(said.some(x => x.startsWith(owner.email) && /only owner/.test(x)), said.join('\n'));
  assert.ok(!JSON.stringify(log.data.events).includes('We moved to another tool'), 'the reason\'s words stay out of the audit log');
});

test('an open deletion request is shown again, cannot be made twice, and can be withdrawn: support hears of it and the audit log too', async () => {
  const p = await workspace('withdraw', 'Wim Withdraw');
  const other = await workspace('withdraw-other', 'Otto Other');
  const mine = () => query('SELECT id, subject, status, message FROM support_requests WHERE user_email = $1 ORDER BY created_at', [p.email]);
  // Nothing asked yet: nothing open, nothing to withdraw.
  const none = await api('/auth/account/deletion-request', { token: p.token });
  assert.equal(none.status, 200, none.text); assert.equal(none.data.request, null);
  const early = await api('/auth/account/deletion-request/withdraw', { method: 'POST', token: p.token, body: {} });
  assert.equal(early.status, 409); assert.equal(early.data.code, 'NO_OPEN_REQUEST');
  assert.equal((await mine()).rows.length, 0);
  // Asked: the open request is there on every later read (a reload), with its date.
  const asked = await api('/auth/account/deletion-request', { method: 'POST', token: p.token, body: { reason: 'Trying it' } });
  assert.equal(asked.status, 201, asked.text); assert.ok(asked.data.requestedAt);
  const open = await api('/auth/account/deletion-request', { token: p.token });
  assert.equal(open.data.request.id, asked.data.id);
  assert.ok(Math.abs(new Date(open.data.request.requestedAt) - Date.now()) < 60_000);
  // An old request stays open however long ago it was made: a second one is not possible.
  await query(`UPDATE support_requests SET created_at = NOW() - INTERVAL '9 days' WHERE id = $1`, [asked.data.id]);
  const again = await api('/auth/account/deletion-request', { method: 'POST', token: p.token, body: {} });
  assert.equal(again.status, 200); assert.equal(again.data.already, true); assert.equal(again.data.id, asked.data.id);
  assert.equal((await mine()).rows.length, 1);
  // Another person sees nothing of it and cannot withdraw it; a body that names it changes nothing.
  assert.equal((await api('/auth/account/deletion-request', { token: other.token })).data.request, null);
  const sly = await api('/auth/account/deletion-request/withdraw', { method: 'POST', token: other.token, body: { id: asked.data.id, email: p.email, userId: p.user.id } });
  assert.equal(sly.status, 409);
  assert.equal((await mine()).rows[0].status, 'open');
  // Withdrawn: the request is closed, support gets a second message, nothing is deleted.
  const back = await api('/auth/account/deletion-request/withdraw', { method: 'POST', token: p.token, body: {} });
  assert.equal(back.status, 200, back.text); assert.equal(back.data.withdrawn, true); assert.equal(back.data.id, asked.data.id);
  const { rows } = await mine();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].status, 'withdrawn');
  assert.equal(rows[1].subject, 'Account deletion request withdrawn');
  assert.ok(rows[1].message.includes(p.email) && /has withdrawn their request/.test(rows[1].message) && /Do NOT delete the account/.test(rows[1].message) && rows[1].message.includes(asked.data.id), rows[1].message);
  assert.equal((await api('/auth/account/deletion-request', { token: p.token })).data.request, null);
  assert.equal((await api('/auth/me', { token: p.token })).status, 200);
  // Withdrawn twice: there is nothing open, and no third message.
  assert.equal((await api('/auth/account/deletion-request/withdraw', { method: 'POST', token: p.token, body: {} })).status, 409);
  assert.equal((await mine()).rows.length, 2);
  const log = await api('/orgs/current/audit-log?action=account.deletion_withdrawn', { token: p.token });
  assert.equal(log.status, 200, log.text);
  assert.ok(log.data.events.some(e => e.actor.email === p.email && /Withdrew their request to delete their account/.test(e.summary)), JSON.stringify(log.data.events));
  // After a withdrawal the person can ask again: a new request, a new message.
  const anew = await api('/auth/account/deletion-request', { method: 'POST', token: p.token, body: {} });
  assert.equal(anew.status, 201, anew.text); assert.notEqual(anew.data.id, asked.data.id);
  assert.equal((await api('/auth/account/deletion-request', { token: p.token })).data.request.id, anew.data.id);
});

test('a viewer may read and withdraw their own request', async () => {
  const open = await api('/auth/account/deletion-request', { token: viewer.token });
  assert.equal(open.status, 200, open.text); assert.ok(open.data.request, 'the viewer asked in the test before');
  assert.equal((await api('/auth/account/deletion-request/withdraw', { method: 'POST', token: viewer.token, body: {} })).status, 200);
  assert.equal((await api('/auth/account/deletion-request', { token: viewer.token })).data.request, null);
});

// Found by the automatic security review of 2026-12-07: the open request is found by email and subject,
// and the support form lets a key state any email. A message from that form must never count as one.
test('a message from the support form that names a teammate and the deletion subject is not their deletion request', async () => {
  const k = await key(owner, 'org');
  const other = await join(owner, 'other', 'member', 'Otto Other');
  const sent = await api('/support', { method: 'POST', token: k, body: { subject: 'Account deletion request', message: 'not theirs', email: other.email } });
  assert.equal(sent.status, 201, sent.text);
  assert.equal((await api('/auth/account/deletion-request', { token: other.token })).data.request, null, 'the teammate has no open request');
  const { rows } = await query('SELECT subject FROM support_requests WHERE id = $1', [sent.data.id]);
  assert.match(rows[0].subject, /^From the support form: /);
});
