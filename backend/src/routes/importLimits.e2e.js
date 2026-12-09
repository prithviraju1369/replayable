// Import takes nothing silently: only an owner
// or admin adds environments, a step that cannot run is said before it is stored, and a
// test that runs another test's steps runs the copy that came with it.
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

after(async () => {
  await new Promise(r => server.close(r));
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]);
  const ids = rows.map(r => r.id);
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
async function workspace(name) {
  const email = `e2e-imp-${name}-${stamp}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name: 'Owner' } });
  assert.equal(reg.status, 201, reg.text);
  const { rows: [m] } = await query('SELECT m.org_id, u.id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = $1', [email]);
  return { token: reg.data.token, orgId: m.org_id, userId: m.id };
}
const setRole = (ws, role) => query('UPDATE memberships SET role = $3 WHERE org_id = $1 AND user_id = $2', [ws.orgId, ws.userId, role]);
const click = (o = {}) => ({ sequence: 1, actionType: 'click', locatorValue1: '#a', ...o });
const bundle = (projects, extra = {}) => ({ formatVersion: 1, projects, standaloneSessions: [], environments: [], datasets: [], ...extra });
const project = (name, ...tests) => ({ name, sessions: tests.length ? tests : [{ title: `${name} test`, actions: [click()] }] });
async function newTest(ws, projectId, title, actions) {
  const id = (await api('/sessions', { method: 'POST', token: ws.token, body: { projectId, title } })).data.session.id;
  await api(`/sessions/${id}/actions`, { method: 'PUT', token: ws.token, body: { actions } });
  await api(`/sessions/${id}/complete`, { method: 'PUT', token: ws.token, body: {} });
  return id;
}
const uses = (sessionId, title, sequence = 1) => ({ sequence, actionType: 'run-test', value: JSON.stringify({ sessionId, title }) });
const stepsOf = async (ws, id) => (await api(`/sessions/${id}`, { token: ws.token })).data.actions;

test('a step that cannot run is said first, and taken only when the person says so', async () => {
  const ws = await workspace('steps');
  const file = bundle([project('Shop', { title: 'Good', actions: [click()] }, { title: 'Broken', actions: [click(), click({ sequence: 2, actionType: 'make-coffee' }), click({ sequence: 3, actionType: 'assert-element-has', value: 'not json' })] }, { title: 'Empty', actions: [] })]);
  const { data: { summary } } = await api('/import/preview', { method: 'POST', token: ws.token, body: file });
  assert.deepEqual(summary.problems.map(p => [p.test, p.step]), [['Broken', 2], ['Broken', 3]]);
  assert.equal(summary.emptyTests, 1);
  const refused = await api('/import', { method: 'POST', token: ws.token, body: file });
  assert.deepEqual([refused.status, refused.data.code, refused.data.problems.length], [409, 'IMPORT_HAS_PROBLEMS', 2]);
  assert.equal((await api('/projects', { token: ws.token })).data.projects.length, 0);
  assert.equal((await api('/import?acceptProblems=1', { method: 'POST', token: ws.token, body: file })).status, 200);
});

test('a file that is not readable is refused, never an error of ours', async () => {
  const ws = await workspace('shape');
  for (const body of [bundle([{ sessions: [] }]), bundle('x'), bundle([project('P', 'not a test')]), bundle([], { environments: [{ variables: [] }] }), bundle([], { datasets: [{ name: 'D', rows: [{}] }] }), bundle([], { environments: [{ name: 'E', variables: [{ value: 'x' }] }] })]) {
    for (const path of ['/import/preview', '/import']) assert.equal((await api(path, { method: 'POST', token: ws.token, body })).status, 400, JSON.stringify(body));
  }
  // Odd but readable: no title, no tags, steps with no or doubled numbers.
  const ok = await api('/import', { method: 'POST', token: ws.token, body: bundle([{ name: 'Odd', sessions: [{ tags: ['a', 5], meta: 'x', actions: [click({ sequence: undefined }), click({ sequence: 1, locatorValue1: '#b' })] }] }]) });
  assert.equal(ok.status, 200, ok.text);
  const list = (await api(`/sessions?projectId=${ok.data.result.createdProjects[0].id}`, { token: ws.token })).data.sessions;
  assert.deepEqual([list[0].title, list[0].tags], ['Untitled test', ['a']]);
  assert.deepEqual((await stepsOf(ws, list[0].id)).map(a => [a.sequence, a.locator_value_1]), [[1, '#a'], [2, '#b']]);
});

test('only an owner or admin adds environments; a header or the proxy is a secret whatever the file says', async () => {
  const ws = await workspace('env');
  const file = bundle([project('P', { title: 'T', defaultEnvironmentName: 'Staging', actions: [click()] })], { environments: [{ name: 'Staging', variables: [
    { key: 'HEADER_X_BYPASS', value: 'letmein', isSecret: false }, { key: 'PROXY_URL', value: 'http://proxy.example:1', isSecret: false }, { key: 'BASE_URL', value: 'https://s.example.com', isSecret: false }, { key: 'PASSWORD', value: null, isSecret: true }, { key: 'not a name', value: 'x' }] }] });
  await setRole(ws, 'member');
  const asMember = (await api('/import/preview', { method: 'POST', token: ws.token, body: file })).data.summary;
  assert.deepEqual([asMember.environmentsLeftOut, asMember.environments.length, asMember.droppedEnvironmentRefs], [1, 0, 1]);
  assert.equal((await api('/import', { method: 'POST', token: ws.token, body: file })).status, 200);
  assert.equal((await api('/environments', { token: ws.token })).data.environments.length, 0, 'a member added no environment');
  await setRole(ws, 'owner');
  const refused = await api('/import', { method: 'POST', token: ws.token, body: file });
  assert.equal(refused.data.code, 'IMPORT_HAS_PROBLEMS');
  assert.match(refused.data.problems[0].problem, /not a valid name/);
  const done = await api('/import?acceptProblems=1', { method: 'POST', token: ws.token, body: file });
  assert.equal(done.status, 200, done.text);
  const env = (await api('/environments', { token: ws.token })).data.environments[0];
  const vars = (await api(`/environments/${env.id}/variables`, { token: ws.token })).data.variables;
  assert.deepEqual(vars.map(v => [v.key, v.value, v.is_secret, v.secret_set]), [['BASE_URL', 'https://s.example.com', false, false], ['HEADER_X_BYPASS', null, true, true], ['PASSWORD', null, true, false], ['PROXY_URL', null, true, true]]);
});

test('a viewer imports nothing', async () => {
  const ws = await workspace('viewer');
  
  await setRole(ws, 'viewer');
  assert.equal((await api('/import', { method: 'POST', token: ws.token, body: bundle([project('P')]) })).status, 403);
});

test('a test that uses another keeps using it: the copy that came along, here and in another workspace', async () => {
  const a = await workspace('a'), b = await workspace('b');
  const p1 = (await api('/projects', { method: 'POST', token: a.token, body: { name: 'Shop' } })).data.project.id;
  const p2 = (await api('/projects', { method: 'POST', token: a.token, body: { name: 'Shared' } })).data.project.id;
  const cookies = await newTest(a, p2, 'Accept cookies', [{ sequence: 1, actionType: 'navigate', url: 'https://shop.example.com/' }]);
  const signIn = await newTest(a, p2, 'Sign in', [uses(cookies, 'Accept cookies'), { sequence: 2, actionType: 'click', locatorValues: ['#go'] }]);
  const buy = await newTest(a, p1, 'Buy', [uses(signIn, 'Sign in'), { sequence: 2, actionType: 'click', locatorValues: ['#buy'] }]);
  // Only the project that uses them is chosen: the tests it uses come along, and are named.
  const out = await api('/export', { method: 'POST', token: a.token, body: { projectIds: [p1] } });
  assert.deepEqual(out.data.added, ['Sign in', 'Accept cookies']);
  assert.deepEqual(out.data.bundle.projects[0].sessions.map(s => [s.title, !!s.addedBecauseUsed]), [['Buy', false], ['Sign in', true], ['Accept cookies', true]]);
  assert.equal('added' in out.data.bundle, false);
  for (const ws of [b, a]) {
    if (ws === a) await api(`/projects/${p2}`, { method: 'DELETE', token: a.token }).catch(() => {});
    const preview = (await api('/import/preview', { method: 'POST', token: ws.token, body: out.data.bundle })).data.summary;
    assert.deepEqual([preview.missingTests, preview.problems], [[], []]);
    const made = await api('/import', { method: 'POST', token: ws.token, body: out.data.bundle });
    assert.equal(made.status, 200, made.text);
    const list = (await api(`/sessions?projectId=${made.data.result.createdProjects[0].id}`, { token: ws.token })).data.sessions;
    const byTitle = Object.fromEntries(list.map(s => [s.title, s.id]));
    assert.equal(JSON.parse((await stepsOf(ws, byTitle.Buy))[0].value).sessionId, byTitle['Sign in']);
    assert.equal(JSON.parse((await stepsOf(ws, byTitle['Sign in']))[0].value).sessionId, byTitle['Accept cookies']);
    assert.notEqual(byTitle['Sign in'], signIn);
  }
  // The same file again: the project is added beside the one that is there, and that is said.
  
  const again = (await api('/import/preview', { method: 'POST', token: b.token, body: out.data.bundle })).data.summary;
  assert.deepEqual(again.besideExisting, [{ name: 'Shop', addedAs: 'Shop (imported)' }]);
  // A test whose other test did not come along and is not here either is named.
  const alone = bundle([{ name: 'Alone', sessions: out.data.bundle.projects[0].sessions.filter(s => s.title === 'Buy') }]);
  assert.deepEqual((await api('/import/preview', { method: 'POST', token: b.token, body: alone })).data.summary.missingTests, [{ test: 'Buy', uses: 'Sign in' }]);
  void buy;
});

test('names without a value are said, not refused: the workspace may define them', async () => {
  const ws = await workspace('names');
  const file = bundle([project('P', { title: 'T', secretNames: ['PASSWORD'], actions: [click({ actionType: 'fill', value: '{{NOBODY}}' }), click({ sequence: 2, actionType: 'fill', value: '{{PASSWORD}} {{UNIQUE_EMAIL}} {{FROM_ENV}}' }), click({ sequence: 3, actionType: 'remember', value: JSON.stringify({ name: 'TOTAL', from: 'text' }) }), click({ sequence: 4, actionType: 'fill', value: '{{TOTAL}}' })] })],
    { environments: [{ name: 'E', variables: [{ key: 'FROM_ENV', value: '1', isSecret: false }] }] });
  assert.deepEqual((await api('/import/preview', { method: 'POST', token: ws.token, body: file })).data.summary.noValue, [{ name: 'NOBODY', tests: 1 }]);
  assert.equal((await api('/import', { method: 'POST', token: ws.token, body: file })).status, 200);
});

test('a variable the file does not call secret or readable is judged by its name, like on the page', async () => {
  const ws = await workspace('secrecy');
  const file = bundle([project('P')], { environments: [{ name: 'E', variables: [{ key: 'PASSWORD', value: 'hunter2' }, { key: 'CITY', value: 'Paris' }, { key: 'API_TOKEN', value: 'x', isSecret: false }] }] });
  assert.equal((await api('/import', { method: 'POST', token: ws.token, body: file })).status, 200);
  const env = (await api('/environments', { token: ws.token })).data.environments[0];
  assert.deepEqual((await api(`/environments/${env.id}/variables`, { token: ws.token })).data.variables.map(v => [v.key, v.value, v.is_secret]), [['API_TOKEN', 'x', false], ['CITY', 'Paris', false], ['PASSWORD', null, true]]);
});

test('a file is of a size, whatever is accepted; many at the same moment each make one project or are told it is busy', async () => {
  const ws = await workspace('size');
  const many = bundle([{ name: 'Many', sessions: Array.from({ length: 5001 }, (_, i) => ({ title: `T${i}`, actions: [] })) }]);
  const long = bundle([{ name: 'Long', sessions: [{ title: 'L', actions: Array.from({ length: 3001 }, () => click()) }] }]);
  const names = bundle(Array.from({ length: 501 }, () => project('Same')));
  for (const body of [many, long, names, bundle([], { environments: Array.from({ length: 501 }, () => ({ name: 'E', variables: [] })) })]) for (const path of ['/import/preview', '/import?acceptProblems=1']) assert.equal((await api(path, { method: 'POST', token: ws.token, body })).status, 400);
  // More at once than the database pool has connections (10): none may wait on the others for one.
  const both = await Promise.all([...Array.from({ length: 20 }, (_, i) => api('/import', { method: 'POST', token: ws.token, body: bundle([project(`Race ${i}`)]) })), ...Array.from({ length: 10 }, (_, i) => api('/projects', { method: 'POST', token: ws.token, body: { name: `By hand ${i}` } }))]);
  const made = both.filter(r => r.status === 200 || r.status === 201).length;
  assert.ok(made >= 1);
  assert.deepEqual([...new Set(both.filter(r => r.status > 299).map(r => `${r.status} ${r.data.code}`))].filter(x => x !== '409 WORKSPACE_BUSY'), [], 'busy is the only refusal');
  assert.equal((await api('/projects', { token: ws.token })).data.projects.length, made, 'each answer that said yes made exactly one project');
});

test('another workspace\'s project or test is not exported, whatever asks for it', async () => {
  const a = await workspace('owner'), b = await workspace('other');
  const pid = (await api('/projects', { method: 'POST', token: a.token, body: { name: 'Private' } })).data.project.id;
  const sid = await newTest(a, pid, 'Private test', [{ sequence: 1, actionType: 'navigate', url: 'https://a.example/' }]);
  const { buildExportBundle } = await import('../services/exportImportService.js');
  const bundleOfB = await buildExportBundle({ projectIds: [pid], sessionIds: [sid] }, b.orgId);
  assert.deepEqual([bundleOfB.projects.length, bundleOfB.standaloneSessions.length], [0, 0]);
  assert.equal((await buildExportBundle({ projectIds: [pid] }, a.orgId)).projects.length, 1);
});

test('a large test comes over whole, in order', async () => {
  const ws = await workspace('large');
  const r = await api('/import', { method: 'POST', token: ws.token, body: bundle([project('Large', { title: 'L', actions: Array.from({ length: 450 }, (_, i) => click({ sequence: i + 1, locatorValue1: `#n${i + 1}` })) })]) });
  assert.equal(r.status, 200, r.text);
  const [s] = (await api(`/sessions?projectId=${r.data.result.createdProjects[0].id}`, { token: ws.token })).data.sessions;
  assert.deepEqual((await stepsOf(ws, s.id)).map(a => a.locator_value_1), Array.from({ length: 450 }, (_, i) => `#n${i + 1}`));
});
