import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { query, closePool } from '../db/connection.js';

const BASE = `http://localhost:${process.env.BACKEND_PORT || 5000}/api`;
const AUTH = { Authorization: `Bearer ${process.env.QA_CI_KEY}` };

async function api(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...AUTH },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

let projectId;

before(async () => {
  const { data } = await api('POST', '/projects', { name: 'Figma Redact Test', figmaFileKey: 'abc123', figmaToken: 'secret-token-value' });
  projectId = data.project.id;
});

const stamp = Date.now().toString(36);
const emails = [];
after(async () => {
  await api('DELETE', `/projects/${projectId}`);
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]);
  const ids = rows.map(r => r.id);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1) AND role = $2', [ids, 'owner']);
  await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]);
  await query('DELETE FROM users WHERE id = ANY($1)', [ids]);
  await closePool();
});

// A person with a workspace of their own, or a member of someone else's (`into`) with a role.
async function as(token, method, path, body) {
  const res = await fetch(`${BASE}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
async function person(name, into = null, role = 'member') {
  const email = `e2e-projects-${name}-${stamp}@example.test`; emails.push(email);
  const reg = await as('', 'POST', '/auth/register', { email, password: 'a strong password', orgName: `${name} ${stamp}`, name });
  assert.equal(reg.status, 201, JSON.stringify(reg.data));
  const { rows: [m] } = await query('SELECT m.org_id, u.id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = $1', [email]);
  if (!into) return { token: reg.data.token, orgId: m.org_id };
  await query('INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, $3)', [into.orgId, m.id, role]);
  const sw = await as(reg.data.token, 'POST', '/auth/switch-org', { orgId: into.orgId });
  assert.equal(sw.status, 200, JSON.stringify(sw.data));
  return { token: sw.data.token, orgId: into.orgId };
}

test('POST /projects: response omits figma_token but keeps figma_file_key', async () => {
  const { data } = await api('GET', `/projects/${projectId}`);
  assert.equal(data.project.figma_file_key, 'abc123');
  assert.equal('figma_token' in data.project, false);
});

test('GET /projects: list response also omits figma_token for every project', async () => {
  const { data } = await api('GET', '/projects');
  const found = data.projects.find(p => p.id === projectId);
  assert.ok(found);
  assert.equal('figma_token' in found, false);
});

test('a token sent on create or on the plain update is ignored: nothing is stored from it', async () => {
  await api('PUT', `/projects/${projectId}`, { figmaToken: 'another-secret-token', figmaFileKey: 'zzz999' });
  const { data } = await api('GET', `/projects/${projectId}`);
  assert.equal(data.project.has_figma_token, false);
  assert.equal(data.project.figma.tokenSaved, false);
  assert.equal(data.project.figma_file_key, 'abc123');
  assert.doesNotMatch(JSON.stringify(data), /secret-token/);
});

test('PUT /projects/:id: response omits figma_token', async () => {
  const { data } = await api('PUT', `/projects/${projectId}`, { name: 'Figma Redact Test Renamed' });
  assert.equal('figma_token' in data.project, false);
});

test('renaming a project: the name is tidied, a blank one is refused in words, and nothing else changes', async () => {
  const renamed = await api('PUT', `/projects/${projectId}`, { name: '  Web   shop  ' });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.data.project.name, 'Web shop');
  for (const name of ['', '   ', 'x'.repeat(121), 42]) {
    const r = await api('PUT', `/projects/${projectId}`, { name });
    assert.equal(r.status, 400, JSON.stringify(name));
    assert.equal(r.data.code, 'NAME_REQUIRED');
    assert.match(r.data.error, /Give the project a name/);
  }
  // a change that names no name keeps it
  assert.equal((await api('PUT', `/projects/${projectId}`, { description: 'The shop' })).data.project.name, 'Web shop');
  assert.equal((await api('GET', `/projects/${projectId}`)).data.project.name, 'Web shop');
  // creating one without a name is refused the same way
  const made = await api('POST', '/projects', { name: '   ' });
  assert.deepEqual([made.status, made.data.code], [400, 'NAME_REQUIRED']);
});

test('renaming a project: a member may, a viewer may not, another workspace cannot reach it', async () => {
  const owner = await person('owner');
  const made = await as(owner.token, 'POST', '/projects', { name: 'Shop' });
  assert.equal(made.status, 201, JSON.stringify(made.data));
  const id = made.data.project.id;
  const member = await person('member', owner, 'member');
  assert.equal((await as(member.token, 'PUT', `/projects/${id}`, { name: 'Shop, by a member' })).data.project?.name, 'Shop, by a member');
  const viewer = await person('viewer', owner, 'viewer');
  const refused = await as(viewer.token, 'PUT', `/projects/${id}`, { name: 'Shop, by a viewer' });
  assert.deepEqual([refused.status, refused.data.code], [403, 'VIEW_ONLY']);
  const stranger = await person('stranger');
  const other = await as(stranger.token, 'PUT', `/projects/${id}`, { name: 'Taken over' });
  assert.ok([403, 404].includes(other.status), `another workspace got ${other.status}`);
  assert.equal((await as(owner.token, 'GET', `/projects/${id}`)).data.project.name, 'Shop, by a member');
  // the rename is in the workspace's history, in words
  const { rows } = await query(`SELECT details FROM audit_events WHERE org_id = $1 AND action = 'project.renamed'`, [owner.orgId]);
  assert.deepEqual(rows.map(r => [r.details.from, r.details.to]), [['Shop', 'Shop, by a member']]);
});
