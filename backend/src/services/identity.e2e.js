// Identity + tenancy end to end against the real database and the Express app.
// Two organizations must never see each other's projects, sessions, environments
// or datasets, through user tokens or org API keys.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app } from '../app.js';
import { query } from '../db/connection.js';

const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const stamp = Date.now().toString(36);
const createdUserEmails = [];

after(async () => {
  await new Promise(r => server.close(r));
  if (createdUserEmails.length) {
    const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [createdUserEmails]);
    const ids = rows.map(r => r.id);
    const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
    await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]);
    await query('DELETE FROM users WHERE id = ANY($1)', [ids]);
  }
});

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}

async function register(label) {
  const email = `e2e-${label}-${stamp}@example.test`;
  createdUserEmails.push(email);
  const r = await api('/auth/register', { method: 'POST', body: { email, password: 'correct horse battery', name: label, orgName: `${label} org` } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return { email, token: r.data.token, org: r.data.org, user: r.data.user };
}

test('register → me → project is private to its organization', async () => {
  const a = await register('alpha');
  const b = await register('beta');

  const me = await api('/auth/me', { token: a.token });
  assert.equal(me.data.user.email, a.email);
  assert.equal(me.data.org.id, a.org.id);
  assert.equal(me.data.role, 'owner');

  const created = await api('/projects', { method: 'POST', token: a.token, body: { name: 'Alpha project' } });
  assert.equal(created.status, 201);
  const projectId = created.data.project.id;

  const aList = await api('/projects', { token: a.token });
  assert.ok(aList.data.projects.some(p => p.id === projectId));
  const bList = await api('/projects', { token: b.token });
  assert.ok(!bList.data.projects.some(p => p.id === projectId), 'other org must not list the project');

  const bRead = await api(`/projects/${projectId}`, { token: b.token });
  assert.equal(bRead.status, 404, 'cross-org read is a 404, not 403');
  const bSessions = await api(`/sessions?projectId=${projectId}`, { token: b.token });
  assert.equal(bSessions.status, 404);
  const bCreateSession = await api('/sessions', { method: 'POST', token: b.token, body: { projectId, title: 'x' } });
  assert.equal(bCreateSession.status, 404, 'body ids are checked too');

  const aSession = await api('/sessions', { method: 'POST', token: a.token, body: { projectId, title: 'Alpha session' } });
  assert.equal(aSession.status, 201);
  const bSession = await api(`/sessions/${aSession.data.session.id}`, { token: b.token });
  assert.equal(bSession.status, 404);
});

test('login issues a token; wrong password is 401; unknown token is 401', async () => {
  const a = await register('gamma');
  const ok = await api('/auth/login', { method: 'POST', body: { email: a.email.toUpperCase(), password: 'correct horse battery' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.org.id, a.org.id);
  const bad = await api('/auth/login', { method: 'POST', body: { email: a.email, password: 'nope nope nope' } });
  assert.equal(bad.status, 401);
  const anon = await api('/projects', { token: 'eyJnot.a.token' });
  assert.equal(anon.status, 401);
});

test('environments and datasets are per organization, names may repeat across orgs', async () => {
  const a = await register('delta');
  const b = await register('epsilon');
  const ea = await api('/environments', { method: 'POST', token: a.token, body: { name: 'staging' } });
  const eb = await api('/environments', { method: 'POST', token: b.token, body: { name: 'staging' } });
  assert.equal(ea.status, 201); assert.equal(eb.status, 201);
  assert.notEqual(ea.data.environment.id, eb.data.environment.id);
  const listA = await api('/environments', { token: a.token });
  assert.deepEqual(listA.data.environments.map(e => e.id), [ea.data.environment.id]);
  const cross = await api(`/environments/${ea.data.environment.id}/variables`, { token: b.token });
  assert.equal(cross.status, 404);
  const da = await api('/datasets', { method: 'POST', token: a.token, body: { name: 'users' } });
  const db = await api('/datasets', { method: 'POST', token: b.token, body: { name: 'users' } });
  assert.equal(da.status, 201); assert.equal(db.status, 201);
});

test('org API keys act for the organization; revoked keys stop working; members only can\'t mint keys', async () => {
  const a = await register('zeta');
  const made = await api('/orgs/current/api-keys', { method: 'POST', token: a.token, body: { name: 'extension', kind: 'org' } });
  assert.equal(made.status, 201);
  assert.ok(made.data.token.startsWith('qa_org_'));
  const viaKey = await api('/auth/me', { token: made.data.token });
  assert.equal(viaKey.data.type, 'apikey');
  assert.equal(viaKey.data.org.id, a.org.id);
  const proj = await api('/projects', { method: 'POST', token: made.data.token, body: { name: 'From key' } });
  assert.equal(proj.status, 201);
  const noMint = await api('/orgs/current/api-keys', { method: 'POST', token: made.data.token, body: { name: 'x' } });
  assert.equal(noMint.status, 403);
  const listed = await api('/orgs/current/api-keys', { token: a.token });
  assert.ok(listed.data.keys.every(k => !('token_hash' in k)));
  const revoked = await api(`/orgs/current/api-keys/${made.data.key.id}`, { method: 'DELETE', token: a.token });
  assert.equal(revoked.status, 200);
  const after = await api('/projects', { token: made.data.token });
  assert.equal(after.status, 401);
});

test('renaming a workspace to nothing is refused with a sentence; a real name is trimmed and kept', async () => {
  const a = await register('rename');
  for (const name of ['', '   ']) {
    const r = await api('/orgs/current', { method: 'PATCH', token: a.token, body: { name } });
    assert.equal(r.status, 400, JSON.stringify(r.data));
    assert.match(r.data.error, /workspace needs a name/i);
  }
  assert.equal((await api('/orgs/current', { token: a.token })).data.org.name, 'rename org', 'the old name stays');
  const ok = await api('/orgs/current', { method: 'PATCH', token: a.token, body: { name: '  Corner shop  ' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.org.name, 'Corner shop');
  // No name at all changes nothing (a caller that sends other fields later).
  const none = await api('/orgs/current', { method: 'PATCH', token: a.token, body: {} });
  assert.equal(none.status, 200);
  assert.equal(none.data.org.name, 'Corner shop');
});

test('inviting an address that already has an open invitation says so: the new link replaces the old one', async () => {
  const a = await register('twice');
  const email = `e2e-twice-guest-${stamp}@example.test`;
  const first = await api('/orgs/current/invitations', { method: 'POST', token: a.token, body: { email, role: 'member' } });
  assert.equal(first.status, 201, JSON.stringify(first.data));
  assert.equal(first.data.replaced, false);
  const second = await api('/orgs/current/invitations', { method: 'POST', token: a.token, body: { email, role: 'member' } });
  assert.equal(second.status, 201);
  assert.equal(second.data.replaced, true);
  assert.equal(second.data.delivery, 'logged', 'no mail provider here: the link is handed to the inviter');
  assert.equal((await api(`/auth/invitations/${first.data.token}`)).status, 410, 'the first link no longer works');
  assert.equal((await api(`/auth/invitations/${second.data.token}`)).status, 200);
  const open = await api('/orgs/current/invitations', { token: a.token });
  assert.equal(open.data.invitations.filter(i => i.email === email).length, 1);
});

test('invitations: admin invites, invitee accepts with a password, lands in the org as member', async () => {
  const a = await register('eta');
  
  const inviteeEmail = `e2e-invitee-${stamp}@example.test`;
  createdUserEmails.push(inviteeEmail);
  const inv = await api('/orgs/current/invitations', { method: 'POST', token: a.token, body: { email: inviteeEmail, role: 'member' } });
  assert.equal(inv.status, 201);
  const preview = await api(`/auth/invitations/${inv.data.token}`);
  assert.equal(preview.data.invitation.orgName, 'eta org');
  const accepted = await api(`/auth/invitations/${inv.data.token}/accept`, { method: 'POST', body: { password: 'another good password', name: 'Invitee' } });
  assert.equal(accepted.status, 200);
  assert.equal(accepted.data.org.id, a.org.id);
  assert.equal(accepted.data.role, 'member');
  const members = await api('/orgs/current/members', { token: a.token });
  assert.ok(members.data.members.some(m => m.email === inviteeEmail && m.role === 'member'));
  const again = await api(`/auth/invitations/${inv.data.token}`);
  assert.equal(again.status, 410, 'single use');
  const memberCannotInvite = await api('/orgs/current/invitations', { method: 'POST', token: accepted.data.token, body: { email: 'x@y.z' } });
  assert.equal(memberCannotInvite.status, 403);
  const lastOwner = await api(`/orgs/current/members/${a.user.id}`, { method: 'PATCH', token: a.token, body: { role: 'member' } });
  assert.equal(lastOwner.status, 409);
});

test('switch-org: a user with two organizations gets a token scoped to the chosen one', async () => {
  const a = await register('theta');
  const second = await api('/orgs', { method: 'POST', token: a.token, body: { name: 'Second org' } });
  assert.equal(second.status, 201);
  const switched = await api('/auth/switch-org', { method: 'POST', token: a.token, body: { orgId: second.data.org.id } });
  assert.equal(switched.data.org.id, second.data.org.id);
  const projects = await api('/projects', { token: switched.data.token });
  assert.deepEqual(projects.data.projects, []);
  const notMine = await api('/auth/switch-org', { method: 'POST', token: a.token, body: { orgId: '00000000-0000-4000-8000-000000000000' } });
  assert.equal(notMine.status, 403);
});

test('legacy dashboard key still works and maps to the Default organization', async () => {
  const legacy = process.env.QA_DASHBOARD_KEY;
  if (!legacy) return;
  const me = await api('/auth/me', { token: legacy });
  assert.equal(me.status, 200);
  assert.equal(me.data.type, 'legacy');
  assert.equal(me.data.org.slug, 'default');
});

test('sign-in hand-off: start → approve in the dashboard → claim once with the secret', async () => {
  const email = `e2e-handoff-${stamp}@example.test`; createdUserEmails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: 'Handoff Co' } });
  const token = reg.data.token;
  const start = await api('/auth/handoff/start', { method: 'POST', body: { client: 'desktop', label: 'laptop' } });
  assert.equal(start.status, 201);
  assert.match(start.data.code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.match(start.data.connectUrl, new RegExp(`/connect\\?code=${start.data.code.replace('-', '%2D')}|/connect\\?code=${start.data.code}`));
  const preview = await api(`/auth/handoff/${start.data.code}`);
  assert.equal(preview.data.handoff.status, 'pending'); assert.equal(preview.data.handoff.client, 'desktop'); assert.equal(preview.data.handoff.label, 'laptop');

  const pending = await api(`/auth/handoff/${start.data.code}/claim`, { method: 'POST', body: { secret: start.data.secret } });
  assert.equal(pending.status, 202); assert.equal(pending.data.status, 'pending');
  const wrong = await api(`/auth/handoff/${start.data.code}/claim`, { method: 'POST', body: { secret: 'nope' } });
  assert.equal(wrong.status, 403);
  assert.equal((await api(`/auth/handoff/${start.data.code}/approve`, { method: 'POST', body: {} })).status, 401, 'approving needs a signed-in user');

  const approve = await api(`/auth/handoff/${start.data.code.toLowerCase()}/approve`, { method: 'POST', token, body: {} });
  assert.equal(approve.status, 200); assert.equal(approve.data.org.name, 'Handoff Co');
  const claim = await api(`/auth/handoff/${start.data.code}/claim`, { method: 'POST', body: { secret: start.data.secret } });
  assert.equal(claim.status, 200); assert.equal(claim.data.status, 'approved');
  assert.ok(claim.data.token); assert.equal(claim.data.user.email, email); assert.equal(claim.data.org.name, 'Handoff Co');
  const me = await api('/auth/me', { token: claim.data.token });
  assert.equal(me.status, 200); assert.equal(me.data.type, 'user');
  const again = await api(`/auth/handoff/${start.data.code}/claim`, { method: 'POST', body: { secret: start.data.secret } });
  assert.equal(again.status, 410, 'a claimed code cannot be replayed');
  assert.equal((await api(`/auth/handoff/${start.data.code}/approve`, { method: 'POST', token, body: {} })).status, 410, 'nor re-approved');
  const config = await api('/auth/config');
  assert.ok(config.data.dashboardUrl);
});
