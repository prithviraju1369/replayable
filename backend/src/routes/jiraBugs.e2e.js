// A bug made in Jira from a failed run, end to end: the app in this process, the real database and
// a stand-in for Atlassian. What must never happen, one test each (the list is in
// services/jiraBugService.js).
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { randomUUID } from 'crypto';
import { fakeJira, issue, SITE_A } from './jiraFake.js';
process.env.JIRA_CLIENT_ID = 'client-of-the-tests'; process.env.JIRA_CLIENT_SECRET = 'SECRET-OF-THE-APP';
const { app } = await import('../app.js');
const { query, closePool } = await import('../db/connection.js');
const { signJwt } = await import('../lib/tokens.js');
const { stepHashes } = await import('../lib/stepHash.js');
const jira = await import('../services/jiraService.js');
const bugService = await import('../services/jiraBugService.js');

const fake = await fakeJira(); jira.useServers({ auth: fake.url, api: fake.url });
const server = http.createServer(app); await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`, stamp = Date.now().toString(36), emails = [];
after(async () => {
  await fake.close(); await new Promise(r => server.close(r));
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]), ids = rows.map(r => r.id);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
  await query('DELETE FROM jira_points'); await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]); await query('DELETE FROM users WHERE id = ANY($1)', [ids]); await closePool();
});
beforeEach(async () => { await query('DELETE FROM jira_points'); Object.assign(fake, { next: null, createAnswer: null, extraRequired: null, linkTypes: null, types: null, createDelay: 0, noDescription: false }); jira.TIMES.answer = 10_000; });
async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
let n = 0;
async function workspace(name) {
  const email = `e2e-jbugs-${name}-${stamp}-${++n}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name: `Owner ${name}` } }); assert.equal(reg.status, 201, reg.text);
  const me = (await api('/auth/me', { token: reg.data.token })).data; 
  const projectId = (await api('/projects', { method: 'POST', token: reg.data.token, body: { name } })).data.project.id;
  const ci = (await api('/orgs/current/api-keys', { method: 'POST', token: reg.data.token, body: { name: 'ci', kind: 'ci' } })).data.token;
  return { token: reg.data.token, orgId: me.org.id, userId: me.user.id, projectId, ci };
}
async function person(ws, role = 'member') {
  const email = `e2e-jbugs-p-${stamp}-${++n}@example.test`; emails.push(email);
  const { rows: [u] } = await query("INSERT INTO users (email, name, email_verified_at, access_status) VALUES ($1, 'Kim', NOW(), 'approved') RETURNING id", [email]);
  await query('INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, $3)', [ws.orgId, u.id, role]);
  return { userId: u.id, orgId: ws.orgId, token: signJwt({ sub: u.id, org: ws.orgId, role, email }) };
}
async function connect(p, as) {
  const s = await api('/jira/start', { method: 'POST', token: p.token, body: {} }); assert.equal(s.status, 200, s.text);
  const r = await api('/jira/finish', { method: 'POST', token: p.token, body: { state: new URL(s.data.url).searchParams.get('state'), code: fake.code(as) } }); assert.equal(r.status, 200, r.text);
}
async function newTest(ws, title, links) {
  const id = (await api('/sessions', { method: 'POST', token: ws.token, body: { projectId: ws.projectId, title, metadata: { url: 'https://shop.example.com/' } } })).data.session.id;
  const step = (sequence, actionType, value = null) => ({ sequence, actionType, url: 'https://shop.example.com/', locatorType: null, locatorValues: [], inputType: null, value, visualCheckData: null, capturedAt: 1700000000000 + sequence });
  await api(`/sessions/${id}/actions`, { method: 'PUT', token: ws.token, body: { actions: [step(1, 'navigate'), step(2, 'assert-text-visible', 'Paid')] } });
  await api(`/sessions/${id}/complete`, { method: 'PUT', token: ws.token, body: {} });
  assert.equal((await api(`/sessions/${id}/links`, { method: 'PUT', token: ws.token, body: links })).status, 200);
  return id;
}
async function ran(ws, testId, status, { blocked = false } = {}) {
  const hash = (await stepHashes(query, ws.orgId, [testId])).get(testId);
  const { rows: [r] } = await query("INSERT INTO runs (session_id, status, started_at, completed_at, steps_hash) VALUES ($1, $2, NOW(), NOW(), $3) RETURNING id", [testId, status, hash]);
  await query('INSERT INTO run_results (run_id, sequence, status, error_message, visual_comparison, action_snapshot) VALUES ($1, 2, $2, $3, $4, $5)',
    [r.id, status === 'failed' ? 'failed' : 'passed', status === 'failed' ? 'Text "Paid" was not visible' : null, blocked ? JSON.stringify({ blocked: { vendor: 'x' } }) : null, JSON.stringify({ action_type: 'assert-text-visible', value: 'Paid' })]);
  return r.id;
}
const report = (p, b) => api('/jira/bugs', { method: 'POST', token: p.token, body: { formId: randomUUID(), space: 'TT', typeId: '10004', title: 'Checkout: "Paid" is not shown', text: 'Steps\n1. Open the shop\n<b>not bold</b> [not a link](https://evil.example)', ...b } });

fake.people.ann = { sites: [SITE_A], issues: [issue('TT-1', 'Pay with a card'), issue('TT-30', 'Paying works', { type: 'Test' }), issue('HR-1', 'Salaries')] };
const A = await workspace('alpha'); await connect(A, 'ann');
const pay = await newTest(A, 'Pay', { stories: ['TT-1', 'WEB checkout'], testCase: 'TT-30' });
const failedRun = await ran(A, pay, 'failed');

test('the spaces and kinds of issue as Jira shows them to the person, Bug first', async () => {
  const s = await api('/jira/bug-spaces', { token: A.token }); assert.equal(s.status, 200, s.text); assert.deepEqual(s.data.spaces.map(x => x.key).sort(), ['HR', 'TT']);
  const asked = fake.counts.api; await api('/jira/bug-spaces', { token: A.token }); assert.equal(fake.counts.api, asked, 'kept a while: opening the dialog again asks Jira nothing');
  const t = await api('/jira/bug-types?space=TT', { token: A.token }); assert.deepEqual([t.data.types.map(x => x.name), t.data.bug], [['Story', 'Bug'], '10004']);
  assert.equal((await api('/jira/bug-types?space=NOPE', { token: A.token })).status, 404);
  assert.equal((await api('/jira/bug-types?space=TT%22%20OR', { token: A.token })).status, 400);
  const lee = await person(A); assert.equal((await api('/jira/bug-spaces', { token: lee.token })).data.code, 'JIRA_NOT_CONNECTED');
  assert.equal((await api('/jira/bug-spaces', { token: A.ci })).status, 403);
});

test('a bug from a failed run: as the person, in plain text, related to the story and test case, a link to the run, noted on the test', async () => {
  const r = await report(A, { sessionId: pay, runId: failedRun }); assert.equal(r.status, 200, r.text);
  assert.match(r.data.key, /^TT-\d+$/); assert.equal(r.data.url, `${SITE_A.url}/browse/${r.data.key}`);
  assert.deepEqual([r.data.related.sort(), r.data.notRelated, r.data.linkedRun, r.data.noted], [['TT-1', 'TT-30'], [], true, true]);
  const made = fake.created.find(c => c.key === r.data.key);
  assert.equal(made.by, 'ann'); assert.equal(made.body.fields.summary, 'Checkout: "Paid" is not shown'); assert.deepEqual(made.body.fields.issuetype, { id: '10004' });
  // Every line a paragraph of plain text: nothing becomes bold or a link.
  const nodes = made.body.fields.description.content.flatMap(p => p.content);
  assert.ok(nodes.every(x => x.type === 'text' && !x.marks)); assert.ok(nodes.some(x => x.text === '<b>not bold</b> [not a link](https://evil.example)'));
  assert.ok(fake.issueLinks.filter(l => l.inwardIssue.key === r.data.key).every(l => l.type.name === 'Relates'));
  assert.match(Object.values(fake.links[SITE_A.id][r.data.key])[0].object.url, new RegExp(`/runs/${failedRun}/results$`));
  const links = (await api(`/sessions/${pay}/links`, { token: A.token })).data.links; assert.ok(links.bugs.some(b => b.key === r.data.key && b.status === 'open' && b.runId === failedRun));
  const { rows } = await query("SELECT details FROM audit_events WHERE org_id = $1 AND action = 'jira.bug_created'", [A.orgId]); assert.deepEqual(rows.map(x => x.details.bug), [r.data.key]);
});

test('one form, one bug: two clicks, a retry after it was made', async () => {
  const formId = randomUUID(), before = fake.created.length;
  fake.createDelay = 300;
  const [a, b] = await Promise.all([report(A, { formId, sessionId: pay, runId: failedRun }), report(A, { formId, sessionId: pay, runId: failedRun })]);
  assert.equal(fake.created.length, before + 1, 'one bug');
  const ok = [a, b].find(x => x.status === 200), other = [a, b].find(x => x !== ok);
  assert.ok(other.status === 409 && other.data.code === 'JIRA_BUSY' || other.data.key === ok.data.key, other.text);
  fake.createDelay = 0;
  const again = await report(A, { formId, sessionId: pay, runId: failedRun }); assert.equal(again.data.key, ok.data.key); assert.equal(again.data.again, true); assert.equal(again.data.noted, true); assert.equal(fake.created.length, before + 1);
  // Another person, or another workspace, cannot use the form's id to learn the key.
  const kim = await person(A); await connect(kim, 'ann');
  const theirs = await report(kim, { formId, sessionId: pay, runId: failedRun }); assert.equal(theirs.status, 409); assert.equal(theirs.data.key, undefined);
});

test('no bug for a run that did not fail a check, nor for another workspace\'s run', async () => {
  const passed = await ran(A, pay, 'completed'), blocked = await ran(A, pay, 'failed', { blocked: true }), before = fake.created.length;
  for (const runId of [passed, blocked]) { const r = await report(A, { sessionId: pay, runId }); assert.equal(r.status, 409, r.text); assert.equal(r.data.code, 'JIRA_NOT_A_FAILURE'); }
  const B = await workspace('beta'); await connect(B, 'ann'); const theirs = await newTest(B, 'theirs', { stories: ['TT-1'] }), theirRun = await ran(B, theirs, 'failed');
  for (const [sessionId, runId] of [[theirs, theirRun], [pay, theirRun], [theirs, failedRun]]) assert.equal((await report(A, { sessionId, runId })).status, 404);
  // Also asked of the service itself, behind the check every request passes.
  for (const [sessionId, runId] of [[theirs, theirRun], [pay, theirRun]]) await assert.rejects(bugService.createBug(A.orgId, A.userId, { formId: randomUUID(), sessionId, runId, space: 'TT', typeId: '10004', title: 'x', text: '' }), { code: 'JIRA_NO_RUN' });
  assert.equal((await report(A, { sessionId: pay, runId: failedRun, space: 'tt' })).status, 400);
  assert.equal((await report(A, { sessionId: pay, runId: failedRun, typeId: '1 OR 1' })).status, 400);
  assert.equal((await report(A, { sessionId: pay, runId: failedRun, title: '   ' })).status, 400);
  assert.equal(fake.created.length, before, 'nothing made');
  const viewer = await person(A, 'viewer'); await connect(viewer, 'ann').catch(() => {});
  assert.equal((await report(viewer, { sessionId: pay, runId: failedRun })).status, 403);
  assert.equal((await api('/jira/bugs', { method: 'POST', token: A.ci, body: { formId: randomUUID(), sessionId: pay, runId: failedRun, space: 'TT', typeId: '10004', title: 'x', text: '' } })).status, 403);
});

test('a field Jira needs that nobody fills is named and nothing is made; a refusal leaves the form free to try again', async () => {
  const formId = randomUUID(), before = fake.created.length;
  fake.extraRequired = [{ fieldId: 'customfield_10011', name: 'Epic Name', required: true, hasDefaultValue: false }, { fieldId: 'customfield_10012', name: 'Team', required: true, hasDefaultValue: true }];
  const r = await report(A, { formId, sessionId: pay, runId: failedRun }); assert.equal(r.status, 409); assert.equal(r.data.code, 'JIRA_FIELDS'); assert.match(r.data.error, /Epic Name/); assert.doesNotMatch(r.data.error, /Team/);
  fake.extraRequired = null; fake.createAnswer = 400;
  const x = await report(A, { formId, sessionId: pay, runId: failedRun }); assert.equal(x.data.code, 'JIRA_REFUSED');
  fake.createAnswer = null;
  const ok = await report(A, { formId, sessionId: pay, runId: failedRun }); assert.equal(ok.status, 200, ok.text);
  assert.equal(fake.created.length, before + 1);
});

test('the bug stands when it cannot be related: what is missing is said', async () => {
  fake.linkTypes = [{ id: '1', name: 'Blocks', inward: 'is blocked by', outward: 'blocks' }];
  const r = await report(A, { sessionId: pay, runId: failedRun }); assert.equal(r.status, 200, r.text);
  assert.deepEqual([r.data.related, r.data.notRelated.sort()], [[], ['TT-1', 'TT-30']]);
});

test('Jira does not answer in time: the bug may have been made, and the next try finds it instead of making a second one', async () => {
  const formId = randomUUID(), before = fake.created.length;
  jira.TIMES.answer = 300; fake.createDelay = 700;
  const first = await report(A, { formId, sessionId: pay, runId: failedRun });
  assert.equal(first.status, 502, first.text); assert.equal(first.data.code, 'JIRA_UNSURE');
  await new Promise(r => setTimeout(r, 800)); assert.equal(fake.created.length, before + 1, 'Jira did make it');
  jira.TIMES.answer = 10_000; fake.createDelay = 0;
  const again = await report(A, { formId, sessionId: pay, runId: failedRun }); assert.equal(again.status, 200, again.text);
  assert.equal(again.data.key, fake.created.at(-1).key); assert.equal(again.data.found, true); assert.equal(fake.created.length, before + 1, 'no second bug');
  assert.ok((await api(`/sessions/${pay}/links`, { token: A.token })).data.links.bugs.some(b => b.key === again.data.key), 'and it is noted on the test');
});

test('a try that stopped on its way is looked for, then made once; one that is on its way now is not touched', async () => {
  const stuck = randomUUID(), busy = randomUUID(), before = fake.created.length;
  await query("INSERT INTO jira_bug_forms (form_id, org_id, user_id, state, space, created_at) VALUES ($1, $2, $3, 'making', 'TT', NOW() - interval '5 minutes'), ($4, $2, $3, 'making', 'TT', NOW())", [stuck, A.orgId, A.userId, busy]);
  const r = await report(A, { formId: stuck, sessionId: pay, runId: failedRun, title: 'A title nobody used before' }); assert.equal(r.status, 200, r.text);
  assert.equal(fake.created.length, before + 1); assert.equal(r.data.found, undefined, 'looked for, not there: made, and not called found');
  const b = await report(A, { formId: busy, sessionId: pay, runId: failedRun }); assert.equal(b.status, 409); assert.equal(b.data.code, 'JIRA_BUSY');
  assert.equal(fake.created.length, before + 1);
});

test('a kind of issue without a description gets its title, and the answer says the text is not in it', async () => {
  fake.noDescription = true;
  const r = await report(A, { sessionId: pay, runId: failedRun }); assert.equal(r.status, 200, r.text); assert.equal(r.data.textNotSent, true);
  assert.equal(fake.created.at(-1).body.fields.description, undefined);
});
