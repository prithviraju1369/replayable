// The tests of a Jira sprint or version as a batch, end to end: the app in this process, the real
// database and a stand-in for Atlassian. What must never happen, one test each (the list is in
// services/jiraPlanService.js).
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { fakeJira, issue, SITE_A, SITE_B } from './jiraFake.js';
process.env.JIRA_CLIENT_ID = 'client-of-the-tests'; process.env.JIRA_CLIENT_SECRET = 'SECRET-OF-THE-APP';
const { app } = await import('../app.js');
const { query, closePool } = await import('../db/connection.js');
const { signJwt } = await import('../lib/tokens.js');
const jira = await import('../services/jiraService.js');
const plan = await import('../services/jiraPlanService.js');
const { batchMatch, batchName } = await import('../lib/batchName.js');
const runBatch = await import('../services/runBatchService.js');

const fake = await fakeJira(); jira.useServers({ auth: fake.url, api: fake.url });
const server = http.createServer(app); await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`, stamp = Date.now().toString(36), emails = [];
after(async () => {
  await fake.close(); await new Promise(r => server.close(r));
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]), ids = rows.map(r => r.id);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
  await query('DELETE FROM jira_points'); await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]); await query('DELETE FROM users WHERE id = ANY($1)', [ids]); await closePool();
});
beforeEach(async () => { await query('DELETE FROM jira_points'); fake.next = null; fake.noSprints = false; });
async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
let n = 0;
async function workspace(name) {
  const email = `e2e-jplans-${name}-${stamp}-${++n}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name: `Owner ${name}` } }); assert.equal(reg.status, 201, reg.text);
  const me = (await api('/auth/me', { token: reg.data.token })).data; 
  const projectId = (await api('/projects', { method: 'POST', token: reg.data.token, body: { name } })).data.project.id;
  const ci = (await api('/orgs/current/api-keys', { method: 'POST', token: reg.data.token, body: { name: 'ci', kind: 'ci' } })).data.token;
  const env = (await api('/environments', { method: 'POST', token: reg.data.token, body: { name: `staging ${stamp}` } })).data.environment;
  return { token: reg.data.token, orgId: me.org.id, userId: me.user.id, projectId, ci, env };
}
async function person(ws, role = 'member') {
  const email = `e2e-jplans-p-${stamp}-${++n}@example.test`; emails.push(email);
  const { rows: [u] } = await query("INSERT INTO users (email, name, email_verified_at, access_status) VALUES ($1, 'Kim', NOW(), 'approved') RETURNING id", [email]);
  await query('INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, $3)', [ws.orgId, u.id, role]);
  return { userId: u.id, orgId: ws.orgId, token: signJwt({ sub: u.id, org: ws.orgId, role, email }) };
}
async function connect(p, as) {
  const s = await api('/jira/start', { method: 'POST', token: p.token, body: {} }); assert.equal(s.status, 200, s.text);
  const r = await api('/jira/finish', { method: 'POST', token: p.token, body: { state: new URL(s.data.url).searchParams.get('state'), code: fake.code(as) } }); assert.equal(r.status, 200, r.text);
}
async function newTest(ws, title, stories) {
  const id = (await api('/sessions', { method: 'POST', token: ws.token, body: { projectId: ws.projectId, title, metadata: { url: 'https://shop.example.com/' } } })).data.session.id;
  const step = (sequence, actionType, value = null) => ({ sequence, actionType, url: 'https://shop.example.com/', locatorType: null, locatorValues: [], inputType: null, value, visualCheckData: null, capturedAt: 1700000000000 + sequence });
  await api(`/sessions/${id}/actions`, { method: 'PUT', token: ws.token, body: { actions: [step(1, 'navigate'), step(2, 'assert-text-visible', 'Paid')] } });
  await api(`/sessions/${id}/complete`, { method: 'PUT', token: ws.token, body: {} });
  assert.equal((await api(`/sessions/${id}/links`, { method: 'PUT', token: ws.token, body: { stories } })).status, 200);
  return id;
}
const plansOf = (p) => api('/jira/plans', { token: p.token });
const runOf = (p, body) => api('/runs/batch', { method: 'POST', token: p.token, body });
const brief = (list) => list.map(x => [x.id, x.name, x.state ?? (x.released ? 'released' : 'unreleased'), x.stories.join(' '), x.tests]);

const S5 = { id: 5, name: 'Sprint 5', state: 'active' }, S6 = { id: 6, name: 'Sprint 6', state: 'future' }, S4 = { id: 4, name: 'Sprint 4', state: 'closed' }, V1 = { id: '10001', name: '1.0' };
fake.people.sam = { sites: [SITE_A], issues: [issue('TT-1', 'Pay', { sprints: [S5], versions: [V1] }), issue('TT-2', 'Orders', { sprints: [S4, S5] }), issue('TT-3', 'Refunds', { sprints: [S6] }), issue('HR-1', 'Salaries', { sprints: [S5] })] };
// On another site, one without the Sprint field.
fake.people.vic = { sites: [SITE_B], issues: [issue('TT-1', 'Pay', { versions: [V1] })] };
fake.people.vic2 = { sites: [SITE_B], issues: [issue('TT-1', 'Pay', { sprints: [S5], versions: [V1] })] };
fake.people.many = { sites: [SITE_A], issues: [issue('TT-1', 'Pay', { sprints: Array.from({ length: 32 }, (_, i) => ({ id: 100 + i, name: `S${100 + i}`, state: 'closed' })) })] };
fake.people.kim = { sites: [SITE_A], issues: [issue('TT-1', 'Pay', { sprints: [S5], versions: [V1] }), issue('TT-2', 'Orders', { sprints: [S4, S5] })] };
const A = await workspace('alpha'); await connect(A, 'sam');
const t1 = await newTest(A, 'one', ['TT-1']), t2 = await newTest(A, 'two', ['TT-2', 'TT-3']), t3 = await newTest(A, 'three', ['HR-1']), t4 = await newTest(A, 'four', ['TT-99']);
// One still being recorded: it cannot run, so it is not counted.
const recording = (await api('/sessions', { method: 'POST', token: A.token, body: { projectId: A.projectId, title: 'still recording', metadata: { url: 'https://shop.example.com/' } } })).data.session.id;
await query('UPDATE sessions SET meta = $2 WHERE id = $1', [recording, JSON.stringify({ stories: ['TT-1', 'TT-3'] })]);

test('the sprints and versions of the linked stories, as Jira shows them to the person who asks', async () => {
  const r = await plansOf(A); assert.equal(r.status, 200, r.text);
  assert.deepEqual(brief(r.data.sprints), [['5', 'Sprint 5', 'active', 'HR-1 TT-1 TT-2', 3], ['6', 'Sprint 6', 'future', 'TT-3', 1], ['4', 'Sprint 4', 'closed', 'TT-2', 1]]);
  assert.deepEqual(brief(r.data.versions), [['10001', '1.0', 'unreleased', 'TT-1', 1]]);
  // Kim sees no HR in Jira: the same sprint, without HR-1.
  const kim = await person(A); await connect(kim, 'kim');
  assert.deepEqual(brief((await plansOf(kim)).data.sprints).map(x => x.slice(0, 4)), [['5', 'Sprint 5', 'active', 'TT-1 TT-2'], ['4', 'Sprint 4', 'closed', 'TT-2']]);
  // Kept for a while: asked again, Jira is not.
  const asked = fake.counts.api; await plansOf(A); assert.equal(fake.counts.api, asked);
  // Not connected; a key; an assistant: nothing.
  const lee = await person(A); const x = await plansOf(lee); assert.equal(x.status, 409); assert.equal(x.data.code, 'JIRA_NOT_CONNECTED');
  assert.equal((await api('/jira/plans', { token: A.ci })).status, 403);
});

test('a sprint or version runs the tests of its stories that the person sees, and the batch keeps keys, never names', async () => {
  const asked = fake.counts.api;
  const r = await runOf(A, { jiraSprint: '5', environmentId: A.env.id }); assert.equal(r.status, 201, r.text);
  assert.equal(fake.counts.api, asked, 'what was read for the list is what starts it: Jira is not asked again');
  assert.deepEqual(r.data.queued.sort(), [t1, t2, t3].sort());
  const { rows: [b] } = await query('SELECT * FROM run_batches WHERE id = $1', [r.data.batchId]);
  assert.deepEqual([b.tag, b.story, b.jira_scope], [null, null, { kind: 'sprint', stories: ['HR-1', 'TT-1', 'TT-2'] }]);
  assert.ok(!JSON.stringify(b).includes('Sprint 5'), 'no name of Jira is kept');
  const listed = (await api('/runs/batch', { token: A.token })).data.batches.find(x => x.id === b.id); assert.deepEqual(listed.jira_scope, b.jira_scope);
  const one = (await api(`/runs/batch/${b.id}`, { token: A.token })).data.batch; assert.deepEqual(one.jira_scope, b.jira_scope);
  // Kim: HR-1 is not hers to see, so its test is not hers to start by this sprint.
  const kim = await person(A); await connect(kim, 'kim');
  assert.deepEqual((await runOf(kim, { jiraSprint: 5, environmentId: A.env.id })).data.queued.sort(), [t1, t2].sort());
  assert.deepEqual((await runOf(A, { jiraVersion: '10001', environmentId: A.env.id })).data.queued, [t1]);
  assert.deepEqual((await runOf(A, { jiraSprint: '6', environmentId: A.env.id })).data.queued, [t2]);
});

test('what cannot be a sprint or version is refused, and only a person in their own session may start one', async () => {
  for (const [body, status, code] of [[{ jiraSprint: '999' }, 404, 'JIRA_SCOPE'], [{ jiraSprint: 'abc' }, 400, 'JIRA_SCOPE'], [{ jiraSprint: '5', jiraVersion: '10001' }, 400, 'JIRA_SCOPE'], [{ jiraSprint: '5 OR 1=1' }, 400, 'JIRA_SCOPE'], [{ jiraSprint: { id: 5 } }, 400, 'JIRA_SCOPE']]) {
    const r = await runOf(A, { ...body, environmentId: A.env.id }); assert.equal(r.status, status, `${JSON.stringify(body)} ${r.text}`); assert.equal(r.data.code, code);
  }
  const fresh = await person(A); await connect(fresh, 'kim'); const before = fake.counts.api;
  assert.equal((await runOf(fresh, { jiraSprint: '5', tag: 'smoke', environmentId: A.env.id })).status, 400, 'not with a tag as well');
  assert.equal(fake.counts.api, before, 'refused before Jira is asked');
  const ci = await api('/runs/batch', { method: 'POST', token: A.ci, body: { jiraSprint: '5', environmentId: A.env.id } }); assert.equal(ci.status, 403); assert.equal(ci.data.code, 'PERSON_ONLY');
  const { rows } = await query("SELECT count(*)::int AS n FROM run_batches WHERE org_id = $1 AND jira_scope IS NULL AND tag IS NULL AND story IS NULL", [A.orgId]); assert.equal(rows[0].n, 0, 'no batch of nothing');
});

test('a site without sprints still has its versions; a server without Jira set up has neither', async () => {
  const B = await workspace('beta'); await connect(B, 'vic'); await newTest(B, 'b1', ['TT-1']);
  fake.noSprints = true;
  const r = await plansOf(B); assert.equal(r.status, 200, r.text); assert.deepEqual([r.data.sprints, r.data.versions.map(v => v.id)], [[], ['10001']]);
  // Somebody else on that site may see a project with sprints: Vic's answer is not kept for them.
  fake.noSprints = false; const other = await person(B); await connect(other, 'vic2');
  assert.deepEqual((await plansOf(other)).data.sprints.map(x => x.id), ['5']);
  // Many sprints: the oldest beyond the list are said.
  const C = await workspace('gamma'); await connect(C, 'many'); await newTest(C, 'c1', ['TT-1']);
  const c = (await plansOf(C)).data; assert.equal(c.sprints.length, 30); assert.deepEqual(c.notListed, { sprints: 2, versions: 0 });
  const id = process.env.JIRA_CLIENT_ID; process.env.JIRA_CLIENT_ID = '';
  try { const x = await plansOf(B); assert.equal(x.status, 404); assert.equal(x.data.code, 'JIRA_OFF'); }
  finally { process.env.JIRA_CLIENT_ID = id; }
});

test('the batch is named by its keys wherever it is named, and its failed ones run again as the same sprint', async () => {
  const b = { jira_scope: { kind: 'sprint', stories: ['TT-1', 'TT-2', 'TT-3', 'TT-4', 'TT-5', 'TT-6', 'TT-7'] } };
  assert.equal(batchMatch(b), 'Jira sprint (TT-1, TT-2, TT-3, TT-4, TT-5 and 2 more)'); assert.equal(batchName(b), 'Jira sprint');
  assert.equal(batchMatch({ jira_scope: { kind: 'version', stories: ['TT-1'] } }), 'Jira version (TT-1)'); assert.equal(batchMatch({ story: 'WEB-1' }), 'story "WEB-1"'); assert.equal(batchName({ tag: 'smoke' }), 'smoke');
  const r = await runOf(A, { jiraVersion: '10001', environmentId: A.env.id });
  await query("UPDATE runs SET status = 'failed', completed_at = NOW() WHERE batch_id = $1", [r.data.batchId]); await query("UPDATE run_batches SET status = 'failed', completed_at = NOW() WHERE id = $1", [r.data.batchId]);
  const again = await runBatch.rerunFailed(r.data.batchId, A.orgId);
  const { rows: [b2] } = await query('SELECT jira_scope FROM run_batches WHERE id = $1', [again.batchId]); assert.deepEqual(b2.jira_scope, { kind: 'version', stories: ['TT-1'] });
  const junit = await api(`/runs/batch/${r.data.batchId}/junit?format=xml`, { token: A.token }); assert.match(junit.text, /name="Jira version"/);
});

test('a batch plan for a sprint: made as a person, it keeps the stories as read and runs anywhere by that reading', async () => {
  const byKey = await api('/saved-batches', { method: 'POST', token: A.ci, body: { jira: { sprint: '5' } } });
  assert.equal(byKey.status, 403, byKey.text); // a key makes no plans at all (KEY_SCOPE)
  // Stories sent by hand are not taken: only what Jira shows the person.
  const forged = await api('/saved-batches', { method: 'POST', token: A.token, body: { name: 'Forged', scope: { kind: 'jira', of: 'sprint', id: '5', stories: ['TT-99'] } } });
  assert.equal(forged.status, 201, forged.text); assert.equal(forged.data.savedBatch.selection.kind, 'picked');
  const made = await api('/saved-batches', { method: 'POST', token: A.token, body: { jira: { sprint: '5' } } });
  assert.equal(made.status, 201, made.text);
  const p = made.data.savedBatch;
  assert.equal(p.name, 'Sprint 5');
  assert.deepEqual([p.selection.kind, p.selection.of, p.selection.id, p.selection.stories], ['jira', 'sprint', '5', ['HR-1', 'TT-1', 'TT-2']]);
  assert.deepEqual(p.loose.map(t => t.title).sort(), ['one', 'three', 'two']);
  assert.equal((await api('/saved-batches', { method: 'POST', token: A.token, body: { jira: { sprint: '5' } } })).status, 409);
  // A pipeline starts it by name and runs the last reading; reading again is a person's.
  const ran = await api('/runs/batch', { method: 'POST', token: A.ci, body: { savedBatch: 'Sprint 5', environmentId: A.env.id } });
  assert.equal(ran.status, 201, ran.text); assert.deepEqual(ran.data.queued.sort(), [t1, t2, t3].sort());
  assert.equal((await api(`/saved-batches/${p.id}/read-jira`, { method: 'POST', token: A.ci, body: {} })).status, 403);
  const again = await api(`/saved-batches/${p.id}/read-jira`, { method: 'POST', token: A.token, body: {} });
  assert.equal(again.status, 200, again.text); assert.deepEqual(again.data.savedBatch.selection.stories, ['HR-1', 'TT-1', 'TT-2']);
  // The stories of a plan cannot be set through an ordinary change.
  const put = await api(`/saved-batches/${p.id}`, { method: 'PUT', token: A.token, body: { jiraStories: ['TT-99'] } });
  assert.equal(put.status, 200, put.text); assert.deepEqual(put.data.savedBatch.selection.stories, ['HR-1', 'TT-1', 'TT-2']);
});
