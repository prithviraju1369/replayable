// Tests brought over from code, through the real API on a real database: what an upload
// shows, stores, updates and leaves alone; whose secret values are whose; what a run may
// teach a step and what it may not.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';
import * as jobs from '../services/jobService.js';
import { withoutAccount } from '../lib/codeImport/format.js';
import { fingerprint } from '../lib/codeImport/compile.js';
import { KIT } from '../lib/codeImport/account.js';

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
async function api(path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
async function person(name, into = null, role = 'member') {
  const email = `e2e-code-${name}-${stamp}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name } });
  assert.equal(reg.status, 201, reg.text);
  const { rows: [m] } = await query('SELECT m.org_id, u.id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = $1', [email]);
  if (!into) return { token: reg.data.token, orgId: m.org_id, userId: m.id };
  await query('INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, $3)', [into.orgId, m.id, role]);
  const sw = await api('/auth/switch-org', { method: 'POST', token: reg.data.token, body: { orgId: into.orgId } });
  assert.equal(sw.status, 200, sw.text);
  return { token: sw.data.token, orgId: into.orgId, userId: m.id };
}
const L = (css) => ({ css });
const click0 = { sequence: 1, actionType: 'click', url: 'https://shop.example.com/', locatorType: 'css', locatorValues: ['#a'], inputType: null, value: null, visualCheckData: null, capturedAt: 1 };
const FILE = (over = {}) => ({
  format: 'replayable-migration/1', source: { framework: 'playwright', language: 'typescript', viewport: { width: 1280, height: 720 } }, project: 'Shop from code',
  settings: [{ name: 'BASE_URL', value: 'https://shop.example.com/' }, { name: 'USERNAME', value: 'maya' }, { name: 'PASSWORD', secret: true, about: 'the shop account' }],
  pieces: [{ id: 'signIn', steps: [{ open: '{{BASE_URL}}/login', src: 'pages/login.ts:4' }, { type: '{{USERNAME}}', into: L('#user'), src: 'pages/login.ts:5' }, { type: '{{PASSWORD}}', into: L('#pass'), src: 'pages/login.ts:6' }, { click: { role: 'button', name: 'Sign in' }, src: 'pages/login.ts:7' }] }],
  tests: [
    { id: 'cart-add', title: 'Adding puts it in the cart', tags: ['@smoke'], from: [{ file: 'cart.spec.ts', test: 'adds' }], steps: [{ use: 'signIn' }, { click: L('#add'), src: 'cart.spec.ts:9' }, { check: 'text', on: L('.badge'), is: '1', src: 'cart.spec.ts:10' }] },
    { id: 'cart-remove', title: 'Removing empties it', from: [{ file: 'cart.spec.ts', test: 'removes' }], steps: [{ use: 'signIn' }, { click: L('#remove'), src: 'cart.spec.ts:15' }, { check: 'notShown', on: L('.badge'), src: 'cart.spec.ts:16' }] },
    { id: 'odd', title: 'An odd one', from: [{ file: 'odd.spec.ts', test: 'odd' }], steps: [{ open: '{{BASE_URL}}' }, { call: { method: 'OPTIONS', url: '{{BASE_URL}}/x' }, status: 200, src: 'odd.spec.ts:4' }] },
  ],
  notConverted: [{ file: 'visual.spec.ts', test: 'looks', what: 'toMatchSnapshot of a canvas', why: 'there is no such check' }], account: { of: 'x', files: 4, testFiles: 3, tests: 4, converted: 3, leftOut: 1, assertions: 4, missingTests: 0, missingAssertions: 0, unknownLines: 0, missing: [] }, ...over,
});
const text = (d) => JSON.stringify(d);
const preview = (who, doc, more = {}) => api('/code-import/preview', { method: 'POST', token: who.token, body: { file: typeof doc === 'string' ? doc : text(doc), ...more } });
const bring = (who, doc, more = {}) => api('/code-import', { method: 'POST', token: who.token, body: { file: text(doc), ...more } });
const steps = async (who, id) => (await api(`/sessions/${id}`, { token: who.token })).data.actions;
const find = async (who, projectId, title) => (await api(`/sessions?projectId=${projectId}`, { token: who.token })).data.sessions.find(s => s.title === title);
const secretsOf = async (id) => (await query('SELECT secrets_encrypted, created_by FROM sessions WHERE id = $1', [id])).rows[0];

test('a file that cannot be read says where and what, also for the agent; nothing is stored', async () => {
  const a = await person('read');
  for (const [file, re] of [['', /it is empty/], ['{ "format": ', /cannot be read as JSON/], [text({ format: 'x' }), /"format" must be/], [text(FILE({ tests: [{ id: 'a', title: 'A', from: [{ file: 'a', test: 'a' }], steps: [{ click: L('a >> b') }] }] })), /test “A”, step 1.*use "in"/]]) {
    const r = await preview(a, file);
    assert.equal(r.status, 200, r.text); assert.equal(r.data.readable, false);
    assert.match(r.data.forAgent, re); assert.match(r.data.forAgent, /node replayable-migration\/check\.mjs/); assert.ok(r.data.problems.length >= 1);
  }
  const refused = await bring(a, { format: 'x' }, { projectName: 'X' });
  assert.deepEqual([refused.status, refused.data.code], [422, 'FILE_HAS_PROBLEMS']);
  assert.equal((await api('/projects', { token: a.token })).data.projects.length, 0);
});

let owner, project, ids = {};
test('what an upload would do is shown before anything is stored', async () => {
  owner = await person('owner');
  const r = await preview(owner, FILE());
  assert.equal(r.status, 200, r.text);
  const p = r.data.preview;
  assert.deepEqual([r.data.readable, p.project, p.suggestedName], [true, null, 'Shop from code']);
  assert.deepEqual(p.tests.map(t => [t.title, t.status, t.steps, t.checks, t.noChecks, t.lost.length]), [['Adding puts it in the cart', 'new', 3, 1, false, 0], ['Removing empties it', 'new', 3, 1, false, 0], ['An odd one', 'new', 1, 0, true, 1]]);
  assert.deepEqual(p.tests[2].lost[0], { what: 'call', src: ['odd.spec.ts:4'], why: 'an API step cannot send OPTIONS', check: true });
  assert.deepEqual(p.shared.map(s => [s.title, s.steps, s.usedBy, s.status]), [['Sign in', 4, 2, 'new']]);
  assert.deepEqual(p.values.map(v => [v.name, v.secret, v.value, v.tests, v.stored]), [['BASE_URL', false, 'https://shop.example.com/', 0, false], ['USERNAME', false, 'maya', 2, false], ['PASSWORD', true, null, 2, false]]);
  // The plain settings will be in an environment named after the project.
  assert.deepEqual(p.environment, { name: 'Shop from code', existing: false });
  assert.deepEqual(p.notConverted[0], { file: 'visual.spec.ts', test: 'looks', line: null, what: 'toMatchSnapshot of a canvas', why: 'there is no such check' });
  assert.deepEqual([p.account.tests, p.account.converted, p.account.leftOut, p.account.missingTests, p.account.current, p.room?.left ?? null], [4, 3, 1, 0, false, null]);
  const d = FILE(); d.account.of = fingerprint(withoutAccount(d));
  assert.equal((await preview(owner, d)).data.preview.account.current, true);
  d.tests[0].title = 'Changed after it was checked';
  assert.equal((await preview(owner, d)).data.preview.account.current, false);
  assert.equal((await api('/projects', { token: owner.token })).data.projects.length, 0);
});

test('the tests are stored: steps, the shared test, the values, what was left out', async () => {
  const r = await bring(owner, FILE(), { projectName: 'Shop', values: { PASSWORD: 'hunter2-secret', USERNAME: 'ravi', EVIL: 'x', 'bad name': 'y' } });
  assert.equal(r.status, 201, r.text);
  const { result } = r.data;
  assert.deepEqual([result.project.name, result.added.length, result.updated.length, result.missing], ['Shop', 4, 0, []]);
  project = result.project;
  for (const t of result.added) ids[t.key] = t.id;
  const shared = Object.keys(ids).find(k => k.startsWith('shared:signIn:'));
  ids.shared = ids[shared];
  const add = await steps(owner, ids['cart-add']);
  assert.deepEqual(add.map(a => a.action_type), ['run-test', 'click', 'assert-element-has']);
  assert.deepEqual(JSON.parse(add[0].value), { sessionId: ids.shared, title: 'Sign in' });
  assert.deepEqual([add[1].code.locator, add[1].code.src, add[1].locator_value_1], [L('#add'), ['cart.spec.ts:9'], null]);
  const signIn = await steps(owner, ids.shared);
  // The address is written in; the other plain setting is the environment's, the tests' default.
  assert.deepEqual(signIn.map(a => a.url || a.value), ['https://shop.example.com/login', '{{USERNAME}}', '{{PASSWORD}}', null]);
  assert.equal(signIn[0].value, 'fresh');
  assert.equal(result.environment.name, 'Shop'); assert.deepEqual(result.environment.added.sort(), ['BASE_URL', 'USERNAME']);
  const { rows: vars } = await query('SELECT key, value_plain, is_secret FROM environment_variables WHERE environment_id = $1 ORDER BY key', [result.environment.id]);
  assert.deepEqual(vars.map(v => [v.key, v.value_plain, v.is_secret]), [['BASE_URL', 'https://shop.example.com/', false], ['USERNAME', 'ravi', false]]);
  const { rows: defaults } = await query('SELECT DISTINCT default_environment_id FROM sessions WHERE code_import_id IS NOT NULL AND project_id = $1', [project.id]);
  assert.deepEqual(defaults.map(d => d.default_environment_id), [result.environment.id]);
  // The value is on the one test whose steps use it, encrypted, and is the uploader's.
  const held = await secretsOf(ids.shared);
  assert.deepEqual(Object.keys(held.secrets_encrypted), ['PASSWORD']); assert.ok(!JSON.stringify(held).includes('hunter2')); assert.equal(held.created_by, owner.userId);
  assert.deepEqual(Object.keys((await secretsOf(ids['cart-add'])).secrets_encrypted), []);
  const { rows: [s] } = await query('SELECT status, tags, viewport, completed_at FROM sessions WHERE id = $1', [ids['cart-add']]);
  assert.deepEqual([s.status, s.tags, s.viewport, !!s.completed_at], ['completed', ['smoke'], { width: 1280, height: 720 }, true]);
  // Nothing of a secret in what is kept of the upload, or in any answer.
  const status = await api(`/projects/${project.id}/code-import`, { token: owner.token });
  assert.ok(!status.text.includes('hunter2')); assert.deepEqual(status.data.codeImport.values, [{ name: 'BASE_URL', value: 'https://shop.example.com/' }, { name: 'USERNAME', value: 'ravi' }]);
  assert.deepEqual(status.data.codeImport.names, ['PASSWORD']);
  assert.deepEqual(status.data.codeImport.tests.map(t => [t.title, t.checks, t.unread, t.shared, t.lost.length]).sort(), [['Adding puts it in the cart', 1, 2, false, 0], ['An odd one', 0, 0, false, 1], ['Removing empties it', 1, 1, false, 0], ['Sign in', 0, 3, true, 0]]);
  assert.equal(status.data.codeImport.parts[0].notConverted.length, 1);
  const { rows: log } = await query(`SELECT action, details FROM audit_events WHERE org_id = $1 AND action LIKE 'code.%'`, [owner.orgId]).catch(() => ({ rows: null }));
  if (log) assert.deepEqual(log.map(l => [l.action, l.details.added]), [['code.imported', 4]]);
});

test('the same file again changes nothing; a value changed on the page stays', async () => {
  const p = (await preview(owner, FILE(), { projectId: project.id })).data.preview;
  assert.deepEqual([...p.tests, ...p.shared].map(t => t.status), ['same', 'same', 'same', 'same']);
  assert.deepEqual(p.project, { id: project.id, name: 'Shop', before: true });
  assert.deepEqual(p.values.map(v => [v.name, v.value, v.stored]), [['BASE_URL', 'https://shop.example.com/', false], ['USERNAME', 'ravi', false], ['PASSWORD', null, true]]);
  const r = await bring(owner, FILE(), { projectId: project.id });
  assert.deepEqual([r.data.result.added.length, r.data.result.updated.length, r.data.result.same.length], [0, 0, 4]);
  assert.deepEqual((await steps(owner, ids.shared)).map(a => a.url || a.value)[1], '{{USERNAME}}');
  assert.equal(r.data.result.environment.added.length + r.data.result.environment.changed.length, 0);
});

const changed = () => { const d = FILE(); d.tests[0].steps.push({ check: 'title', is: 'Cart', src: 'cart.spec.ts:11' }); d.tests[1].steps[1].click = L('#remove-all'); return d; };
test('a test changed in the code is updated, one changed here by hand too is left alone unless asked', async () => {
  const [, click] = await steps(owner, ids['cart-remove']);
  await api(`/sessions/actions/${click.id}`, { method: 'PUT', token: owner.token, body: { warn_only: true } }).then(r => assert.ok(r.status < 300, r.text));
  let p = (await preview(owner, changed(), { projectId: project.id })).data.preview;
  assert.deepEqual(p.tests.map(t => t.status), ['changed', 'edited', 'same']);
  let r = await bring(owner, changed(), { projectId: project.id });
  assert.deepEqual([r.data.result.updated.map(t => t.key), r.data.result.kept.map(t => t.key)], [['cart-add'], ['cart-remove']]);
  assert.equal((await steps(owner, ids['cart-add'])).length, 4); assert.equal((await steps(owner, ids['cart-remove']))[1].code.locator.css, '#remove');
  r = await bring(owner, changed(), { projectId: project.id, replace: ['cart-remove'] });
  assert.deepEqual(r.data.result.updated.map(t => t.key), ['cart-remove']);
  const now = await steps(owner, ids['cart-remove']);
  assert.deepEqual([now[1].code.locator.css, now[1].warn_only], ['#remove-all', false]);
  // A title changed here stays; the test's id in the file is what it is known by.
  await query('UPDATE sessions SET title = $2 WHERE id = $1', [ids['cart-add'], 'My own title']);
  const d = changed(); d.tests[0].title = 'Another title'; d.tests[0].steps.pop();
  await bring(owner, d, { projectId: project.id });
  assert.equal((await find(owner, project.id, 'My own title')).id, ids['cart-add']);
});

test('what several tests share stays one test when its steps change', async () => {
  const d = changed(); d.pieces[0].steps.push({ check: 'shown', on: L('.welcome'), src: 'pages/login.ts:8' });
  const p = (await preview(owner, d, { projectId: project.id })).data.preview;
  assert.deepEqual(p.shared.map(s => [s.status, s.id]), [['changed', ids.shared]]);
  await bring(owner, d, { projectId: project.id });
  assert.equal((await steps(owner, ids.shared)).length, 5);
  assert.equal(JSON.parse((await steps(owner, ids['cart-add']))[0].value).sessionId, ids.shared);
});

test('no test is ever removed: one that is no longer in the code is named', async () => {
  const d = changed(); d.tests = d.tests.slice(0, 2);
  const p = (await preview(owner, d, { projectId: project.id })).data.preview;
  assert.deepEqual(p.gone, [{ id: ids.odd, title: 'An odd one' }]);
  const r = await bring(owner, d, { projectId: project.id });
  assert.deepEqual(r.data.result.gone, [{ id: ids.odd, title: 'An odd one' }]);
  assert.ok(await find(owner, project.id, 'An odd one'));
  // Another part of the code is a file of its own: nothing of the first part is missing from it.
  const other = FILE({ source: { framework: 'playwright', part: 'e2e/orders' }, tests: [{ id: 'orders', title: 'Orders are listed', from: [{ file: 'o.spec.ts', test: 'o' }], steps: [{ open: '{{BASE_URL}}/orders' }, { check: 'count', on: { role: 'row' }, is: 2 }] }] });
  const r2 = await bring(owner, other, { projectId: project.id });
  assert.deepEqual([r2.data.result.added.map(t => t.key), r2.data.result.gone], [['e2e/orders::orders'], []]);
  ids.orders = r2.data.result.added[0].id;
  assert.equal((await api(`/projects/${project.id}/code-import`, { token: owner.token })).data.codeImport.parts.length, 2);
});

test('a colleague\'s new test gets the value it needs, and never the right to see it', async () => {
  const member = await person('member', owner);
  const d = changed(); d.tests.push({ id: 'member', title: 'By a colleague', from: [{ file: 'm.spec.ts', test: 'm' }], steps: [{ open: '{{BASE_URL}}/' }, { type: '{{PASSWORD}}', into: L('#q') }, { check: 'shown', on: L('#q') }] });
  const r = await bring(member, d, { projectId: project.id });
  assert.equal(r.status, 201, r.text);
  const id = r.data.result.added[0].id;
  const held = await secretsOf(id);
  assert.deepEqual(Object.keys(held.secrets_encrypted), ['PASSWORD']); assert.equal(held.created_by, null, 'nobody who did not type the value is its recorder');
  const run = await api(`/sessions/${id}/run`, { method: 'POST', token: member.token, body: { execution: 'browser' } });
  assert.ok([403, 409].includes(run.status), run.text); assert.ok(!run.text.includes('hunter2'));
  // With selectors, so that only the secret stands in the way.
  await query(`UPDATE actions SET locator_value_1 = '#q', code = code || '{"learned":["#q"]}' WHERE session_id = $1 AND code ? 'locator'`, [id]);
  const again = await api(`/sessions/${id}/run`, { method: 'POST', token: member.token, body: { execution: 'browser' } });
  assert.deepEqual([again.status, again.data.code], [403, 'SECRETS_BROWSER_RUN'], again.text); assert.ok(!again.text.includes('hunter2'));
  // A value they type themselves is theirs on their own test, and takes the owner's off the owner's.
  const own = await bring(member, { ...d, tests: [{ ...d.tests.at(-1), id: 'member-2', title: 'Own value' }] }, { projectId: project.id, values: { PASSWORD: 'member-value' } });
  assert.equal((await secretsOf(own.data.result.added[0].id)).created_by, member.userId);
});

test('values entered later reach every test that uses them', async () => {
  const d = FILE({ project: 'Later', settings: [{ name: 'BASE_URL' }, { name: 'USERNAME' }, { name: 'PASSWORD', secret: true }] });
  const r = await bring(owner, d, { projectName: 'Later' });
  assert.deepEqual(r.data.result.missing, [{ name: 'BASE_URL', tests: 2 }, { name: 'PASSWORD', tests: 1 }, { name: 'USERNAME', tests: 1 }]);
  const pid = r.data.result.project.id;
  const set = await api(`/projects/${pid}/code-import/values`, { method: 'PUT', token: owner.token, body: { values: { PASSWORD: 'p', USERNAME: 'u' } } });
  assert.deepEqual([set.status, set.data.tests, set.data.missing.map(m => m.name)], [200, 1, ['BASE_URL']], set.text);
  assert.equal((await api(`/projects/${pid}/code-import/values`, { method: 'PUT', token: owner.token, body: { values: { BASE_URL: 'https://x.test' } } })).status, 400, 'an address is given by an environment');
  assert.equal((await api(`/projects/${pid}/code-import/values`, { method: 'PUT', token: owner.token, body: { values: {} } })).status, 400);
  // Given on a later upload, the address is written into the steps.
  // (A file that says neither its repository nor its site is not known to be about the same code.)
  assert.equal((await bring(owner, d, { projectId: pid })).data.code, 'OTHER_CODE'); assert.deepEqual((await preview(owner, d, { projectId: pid })).data.preview.otherCode, { tests: 3, site: null, part: null, known: false });
  const again = await bring(owner, d, { projectId: pid, same: true, values: { BASE_URL: 'https://x.test' } });
  assert.deepEqual(again.data.result.missing, [], 'the address is the person\'s own word: what was entered for it stays');
});

// ── Who may ──────────────────────────────────────────────────────────────────
test('another workspace sees nothing of it, a viewer changes nothing, a CI key brings nothing over', async () => {
  const stranger = await person('stranger');
  for (const [m, p, b] of [['GET', `/projects/${project.id}/code-import`], ['GET', `/projects/${project.id}/code-import/for-agent`], ['PUT', `/projects/${project.id}/code-import/values`, { values: { PASSWORD: 'x' } }], ['POST', '/code-import', { file: text(FILE()), projectId: project.id }], ['POST', '/code-import/preview', { file: text(FILE()), projectId: project.id }]]) assert.equal((await api(p, { method: m, token: stranger.token, body: b })).status, 404, `${m} ${p}`);
  for (const id of [project.id.replace(/-/g, ''), `{${project.id}}`, [[project.id]], { id: project.id }, 7]) { const r = await api('/code-import', { method: 'POST', token: stranger.token, body: { file: text(FILE()), projectId: id } }); assert.ok([400, 404].includes(r.status), `${JSON.stringify(id)} ${r.status}`); }
  const viewer = await person('viewer', owner, 'viewer');
  assert.equal((await api(`/projects/${project.id}/code-import`, { token: viewer.token })).status, 200);
  for (const [m, p, b] of [['POST', '/code-import', { file: text(FILE()), projectId: project.id }], ['PUT', `/projects/${project.id}/code-import/values`, { values: { PASSWORD: 'x' } }]]) assert.deepEqual([(await api(p, { method: m, token: viewer.token, body: b })).data.code], ['VIEW_ONLY']);
  for (const kind of ['ci', 'worker']) {
    const key = await api('/orgs/current/api-keys', { method: 'POST', token: owner.token, body: { name: kind, kind } });
    if (key.status !== 201) continue;      // no such key here
    assert.ok([401, 403].includes((await api('/code-import', { method: 'POST', token: key.data.key || key.data.token, body: { file: text(FILE()), projectId: project.id } })).status), kind);
  }
  assert.equal((await api('/code-import', { method: 'POST', body: { file: text(FILE()) } })).status, 401);
});

// ── What a run teaches ───────────────────────────────────────────────────────
const asWorker = { token: process.env.RUNNER_KEY };       // our own runner
test('this suite has the key of our own runner', () => assert.ok(process.env.RUNNER_KEY, 'set RUNNER_KEY (the root .env has one)'));
async function leasedRun(sessionId) {
  const worker = await jobs.registerWorker({ orgId: owner.orgId, kind: 'local', name: `w-${Math.random()}` });
  const started = await api(`/sessions/${sessionId}/run`, { method: 'POST', token: owner.token, body: { execution: 'local', environmentId: 'none' } });
  assert.equal(started.status, 201, started.text);
  for (let i = 0; i < 40; i++) {
    const job = await jobs.leaseNext({ ...worker, version: '1.1.35', kind: 'local' });
    if (job) { if (job.run_id === started.data.run.id) return { run: started.data.run, job, headers: { 'X-Job-Id': job.id, 'X-Job-Attempt': String(job.attempts) } }; } else await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('the run was never leased');
}
const report = (run, headers, result, token = asWorker.token) => api(`/runs/${run.id}/results`, { method: 'PUT', token, headers, body: { result } });

test('a run on its job teaches a step its selectors, once, and only that step', async () => {
  const { run, job, headers } = await leasedRun(ids['cart-remove']);
  const sent = job.payload.actions;
  const click = sent.find(a => a.action_type === 'click' && a.code?.locator?.css === '#remove-all');
  const user = sent.find(a => a.code?.locator?.css === '#user');
  assert.ok(click && user, 'the shared test\'s steps are in the run');
  const log = (learned) => ({ used: 'x', index: 1, total: 1, attempts: [], durationMs: 1, learned });
  const of = async (id) => (await query('SELECT locator_value_1, locator_value_2, locator_type, frame_chain, code FROM actions WHERE id = $1', [id])).rows[0];
  const good = { key: click.code.key, selectors: ['#remove-all', '//button[@id="remove-all"]'], frameChain: [{ selectors: ['iframe'], url: 'https://shop.example.com/f', name: 'f' }] };
  // A failed step, another step's key, another number, no job, a person's report: nothing is kept.
  await report(run, headers, { actionId: click.id, sequence: click.sequence, status: 'failed', errorMessage: 'x', locatorLog: log(good) });
  await report(run, headers, { actionId: click.id, sequence: click.sequence, status: 'passed', locatorLog: log({ ...good, key: user.code.key }) });
  await report(run, headers, { actionId: user.id, sequence: click.sequence, status: 'passed', locatorLog: log({ ...good, key: user.code.key }) });
  await report(run, {}, { actionId: click.id, sequence: click.sequence, status: 'passed', locatorLog: log(good) });
  await report(run, headers, { actionId: click.id, sequence: click.sequence, status: 'passed', locatorLog: log(good) }, owner.token);
  const other = (await steps(owner, ids.orders))[0];
  await report(run, headers, { actionId: other.id, sequence: click.sequence, status: 'passed', locatorLog: log({ ...good, key: other.code?.key || 'x' }) });
  assert.equal((await of(click.id)).code.learned, undefined);
  const r = await report(run, headers, { actionId: click.id, sequence: click.sequence, status: 'passed', locatorLog: log(good) });
  assert.equal(r.status, 200, r.text);
  const now = await of(click.id);
  assert.deepEqual([now.locator_value_1, now.locator_value_2, now.locator_type, now.code.learned, now.frame_chain], ['#remove-all', '//button[@id="remove-all"]', 'id', good.selectors, good.frameChain]);
  // Once: the next run does not change it.
  await report(run, headers, { actionId: click.id, sequence: click.sequence, status: 'passed', locatorLog: log({ ...good, selectors: ['#other'] }) });
  assert.equal((await of(click.id)).locator_value_1, '#remove-all');
  // A step of the shared test learns in the run of a test that uses it.
  await report(run, headers, { actionId: user.id, sequence: user.sequence, status: 'warned', locatorLog: log({ key: user.code.key, selectors: ['#user'] }) });
  assert.deepEqual((await of(user.id)).code.learned, ['#user']);
  // A step that is looked for the code's way every time never learns.
  const gone = sent.find(a => a.action_type === 'assert-element-not-visible');
  await report(run, headers, { actionId: gone.id, sequence: gone.sequence, status: 'passed', locatorLog: log({ key: gone.code.key, selectors: ['#x'] }) });
  assert.equal((await of(gone.id)).code.learned, undefined);
  // What was taken is not part of the run's log; the run says how the code names the element.
  const results = (await api(`/runs/${run.id}/results`, { token: owner.token })).data.results;
  assert.ok(results.every(x => !x.locator_log?.learned)); assert.equal(results.find(x => x.sequence === user.sequence).code.shown, '#user'); assert.deepEqual(results.find(x => x.sequence === user.sequence).code.src, ['pages/login.ts:5']);
  // Learning is not an edit: the test is still what was brought over.
  const p = (await preview(owner, changed(), { projectId: project.id })).data.preview;
  assert.equal(p.tests.find(t => t.key === 'cart-remove').status, 'same');
  // A selector a person changes is one.
  await api(`/sessions/actions/${click.id}`, { method: 'PUT', token: owner.token, body: { locator_value_1: '#by-hand' } });
  const d = changed(); d.tests[1].steps.push({ check: 'title', is: 'x' });
  assert.equal((await preview(owner, d, { projectId: project.id })).data.preview.tests.find(t => t.key === 'cart-remove').status, 'edited');
});

test('a run in the person\'s own browser waits until a run has found the elements', async () => {
  const r = await api(`/sessions/${ids['cart-add']}/run`, { method: 'POST', token: owner.token, body: { execution: 'browser' } });
  assert.deepEqual([r.status, r.data.code], [409, 'CODE_FIRST_RUN'], r.text); assert.match(r.data.error, /Run it once on a computer/);
  const never = await api(`/sessions/${ids.orders}/run`, { method: 'POST', token: owner.token, body: { execution: 'browser' } });
  assert.deepEqual([never.status, never.data.code, never.data.steps], [409, 'CODE_STEPS', [2]], never.text);
  await query(`UPDATE actions SET locator_value_1 = '#x', code = code || '{"learned":["#x"]}' WHERE session_id = ANY($1) AND code ? 'locator' AND COALESCE(code->>'always','') <> 'true' AND NOT code ? 'learned'`, [[ids['cart-add'], ids.shared]]);
  assert.equal((await api(`/sessions/${ids['cart-add']}/run`, { method: 'POST', token: owner.token, body: { execution: 'browser' } })).status, 201);
});

test('what happened is written for the agent: which tests failed, where, and why', async () => {
  const { run, job, headers } = await leasedRun(ids['cart-add']);
  for (const a of job.payload.actions) await report(run, headers, { actionId: a.id, sequence: a.sequence, status: a.action_type === 'click' && a.code?.locator?.css === '#add' ? 'failed' : 'passed', errorMessage: a.code?.locator?.css === '#add' ? 'Element not found within 15000ms with the code\'s own locator (#add): nothing on the page matches it' : null, pageUrl: 'https://shop.example.com/inventory' });
  await api(`/runs/${run.id}/status`, { method: 'PUT', token: asWorker.token, headers, body: { status: 'failed' } });
  const t = (await api(`/projects/${project.id}/code-import/for-agent`, { token: owner.token })).data.text;
  for (const re of [/0 of 1 passed/, /\[id: cart-add\] from cart\.spec\.ts “adds”/, /click #add \(cart\.spec\.ts:9\)/, /nothing on the page matches it/, /shop\.example\.com\/inventory/, /An odd one: call \(odd\.spec\.ts:4\): an API step cannot send OPTIONS/, /These tests check nothing/, /visual\.spec\.ts “looks”/, /node replayable-migration\/check\.mjs/]) assert.match(t, re);
  assert.ok(!t.includes('hunter2'));
  const s = (await api(`/projects/${project.id}/code-import`, { token: owner.token })).data.codeImport;
  assert.equal(s.tests.find(x => x.key === 'cart-add').lastRun.status, 'failed');
});

test('a test from code that checks nothing is marked wherever it is listed; a recorded one and shared steps are not', async () => {
  const list = (await api(`/sessions?projectId=${project.id}`, { token: owner.token })).data.sessions;
  const of = (id) => list.find(s => s.id === id);
  assert.deepEqual([of(ids.odd).no_checks, of(ids['cart-add']).no_checks, of(ids.shared).no_checks, of(ids.odd).from_code, of(ids.shared).shared_steps], [true, undefined, undefined, true, true]);
  assert.equal((await api(`/sessions/${ids.odd}`, { token: owner.token })).data.session.no_checks, true);
  const rec = (await api('/sessions', { method: 'POST', token: owner.token, body: { projectId: project.id, title: 'Recorded' } })).data.session.id;
  await api(`/sessions/${rec}/actions`, { method: 'PUT', token: owner.token, body: { actions: [click0] } }); await api(`/sessions/${rec}/complete`, { method: 'PUT', token: owner.token, body: {} });
  assert.equal((await api(`/sessions/${rec}`, { token: owner.token })).data.session.no_checks, undefined);
  const { run, job, headers } = await leasedRun(ids.odd);
  for (const a of job.payload.actions) await report(run, headers, { actionId: a.id, sequence: a.sequence, status: 'passed' });
  await api(`/runs/${run.id}/status`, { method: 'PUT', token: asWorker.token, headers, body: { status: 'completed' } });
  assert.deepEqual([(await api(`/runs/${run.id}`, { token: owner.token })).data.run.no_checks, (await api(`/runs?projectId=${project.id}`, { token: owner.token })).data.runs.find(r => r.id === run.id).no_checks], [true, true]);
  // One check added by hand, and it is a test like any other.
  await api(`/sessions/${ids.odd}/actions/insert`, { method: 'POST', token: owner.token, body: { afterSequence: 1, action: { actionType: 'assert-text-visible', value: 'Welcome' } } });
  assert.equal((await api(`/sessions/${ids.odd}`, { token: owner.token })).data.session.no_checks, undefined);
});

test('a run keeps what it was: judged by its own checks, and marked when an upload changes the test after it', async () => {
  const who = await person('history');
  const f = (checks) => FILE({ tests: [{ id: 'one', title: 'One', from: [{ file: 'a.spec.ts', test: 'one' }], steps: [{ open: 'https://shop.example.com/' }, { click: L('#a') }, ...checks] }] });
  const seen = [{ check: 'shown', on: L('.hello') }];
  const first = (await bring(who, f(seen), { projectName: 'History' })).data.result;
  const pid = first.project.id, sid = first.added[0].id;
  const runIt = async (status = 'passed') => {
    const { rows: [run] } = await query(`INSERT INTO runs (session_id, status, started_at, completed_at) VALUES ($1, 'completed', NOW(), NOW()) RETURNING id`, [sid]);
    const { rows } = await query('SELECT id, sequence, action_type, value FROM actions WHERE session_id = $1 ORDER BY sequence', [sid]);
    for (const a of rows) await query(`INSERT INTO run_results (run_id, action_id, sequence, status, action_snapshot) VALUES ($1, $2, $3, $4, $5)`, [run.id, a.id, a.sequence, a.action_type.startsWith('assert') ? status : 'passed', JSON.stringify({ action_type: a.action_type, value: a.value })]);
    return run.id;
  };
  const row = async () => (await api(`/sessions?projectId=${pid}`, { token: who.token })).data.sessions.find(s => s.id === sid);
  const runRow = async (id) => (await api(`/runs/${id}`, { token: who.token })).data.run;
  const a = await runIt();
  assert.deepEqual([(await row()).last_run.no_checks, (await row()).last_run.outdated, (await runRow(a)).no_checks, (await runRow(a)).outdated], [undefined, undefined, undefined, undefined]);
  // The code's check goes: the test checks nothing from now on, the run it had did check something.
  const up = (await bring(who, f([]), { projectId: pid })).data.result;
  assert.equal(up.updated.length, 1);
  const after = await row();
  assert.deepEqual([after.no_checks, after.last_run.no_checks, after.last_run.outdated, (await runRow(a)).no_checks, (await runRow(a)).outdated], [true, undefined, true, undefined, true]);
  const s1 = (await api(`/projects/${pid}/code-import`, { token: who.token })).data.codeImport;
  assert.deepEqual([s1.tests[0].lastRun.outdated, s1.tests[0].lastRun.noChecks, s1.tests[0].checks, s1.parts[0].result.updated, s1.parts[0].result.names.updated[0].title], [true, false, 0, 1, 'One']);
  assert.match((await api(`/projects/${pid}/code-import/for-agent`, { token: who.token })).data.text, /0 of 0 passed\. 1 has not run yet as it is now/);
  // Run as it is now: nothing was checked, and nothing has changed since.
  const b = await runIt();
  assert.deepEqual([(await row()).last_run.no_checks, (await row()).last_run.outdated, (await runRow(b)).no_checks, (await runRow(a)).no_checks], [true, undefined, true, undefined]);
  // The check comes back: that run stays what it was. A check that was passed over is no check.
  await bring(who, f(seen), { projectId: pid });
  assert.deepEqual([(await row()).no_checks, (await runRow(b)).no_checks, (await runRow(b)).outdated], [undefined, true, true]);
  const c = await runIt('skipped');
  assert.deepEqual([(await runRow(c)).no_checks, (await runRow(await runIt('warned'))).no_checks], [true, undefined]);
  // The same file once more changes nothing about which runs are old.
  await bring(who, f(seen), { projectId: pid });
  assert.deepEqual([(await row()).last_run.outdated, (await runRow(a)).outdated], [undefined, true]);
});

test('a test kept as it was changed here is asked about once for each version of the code; known tests go where they are', async () => {
  const who = await person('kept');
  const f = (sel, extra = []) => FILE({ tests: [{ id: 'one', title: 'One', from: [{ file: 'a.spec.ts', test: 'one' }], steps: [{ open: 'https://shop.example.com/' }, { click: L(sel) }, { check: 'shown', on: L('.hello') }] }, ...extra] });
  const pid = (await bring(who, f('#a'), { projectName: 'Kept' })).data.result.project.id;
  const sid = (await find(who, pid, 'One')).id;
  const click = (await steps(who, sid)).find(a => a.action_type === 'click');
  await api(`/sessions/${sid}/actions/${click.id}`, { method: 'PATCH', token: who.token, body: { field: 'warn_only', value: true } });
  await query('UPDATE actions SET warn_only = TRUE WHERE id = $1', [click.id]);
  const seen = async (file) => (await preview(who, file, { projectId: pid })).data.preview.tests[0].status;
  assert.equal(await seen(f('#b')), 'edited');
  assert.equal((await bring(who, f('#b'), { projectId: pid })).data.result.kept.length, 1);
  assert.equal(await seen(f('#b')), 'kept');                       // said once
  assert.equal(await seen(f('#c')), 'edited');                     // another version: asked again
  const st = (await api(`/projects/${pid}/code-import`, { token: who.token })).data.codeImport;
  assert.deepEqual([st.parts[0].result.kept, st.parts[0].result.names.kept[0].title, (await steps(who, sid)).find(a => a.action_type === 'click').warn_only], [1, 'One', true]);
  assert.equal((await bring(who, f('#b'), { projectId: pid, replace: ['one'] })).data.result.updated.length, 1);
  assert.equal((await steps(who, sid)).find(a => a.action_type === 'click').warn_only, false);
  // Uploaded without saying where: the project that holds most of these tests is named.
  const p = (await preview(who, f('#b'))).data.preview;
  assert.deepEqual([p.project, p.known.id, p.known.tests], [null, pid, 1]);
  const other = (n) => ({ id: `o${n}`, title: `O${n}`, from: [{ file: 'a.spec.ts', test: `o${n}` }], steps: [{ open: 'https://shop.example.com/' }, { check: 'shown', on: L('.x') }] });
  assert.equal((await preview(who, f('#b', [other(1), other(2)]))).data.preview.known, null);          // one of three
  const stranger = await person('keptother');
  assert.equal((await preview(stranger, f('#b'))).data.preview.known, null);
});

test('how often a failed run is tried again comes from the code; a number chosen on the test stays', async () => {
  const who = await person('retries');
  const f = ({ suite, own, sel = '#a' } = {}) => FILE({ source: { framework: 'playwright', ...(suite == null ? {} : { retries: suite }) }, tests: [
    { id: 'one', title: 'One', from: [{ file: 'a.spec.ts', test: 'one' }], ...(own == null ? {} : { retries: own }), steps: [{ use: 'signIn' }, { click: L(sel) }, { check: 'shown', on: L('.hello') }] },
    { id: 'two', title: 'Two', from: [{ file: 'a.spec.ts', test: 'two' }], steps: [{ use: 'signIn' }, { check: 'shown', on: L('.two') }] },
  ] });
  const first = (await bring(who, f({ suite: 2 }), { projectName: 'Retries' })).data.result;
  const pid = first.project.id, [one, two] = [(await find(who, pid, 'One')).id, (await find(who, pid, 'Two')).id];
  // [what a failed run is tried again, what the code said last]
  const state = async (id) => { const { rows: [x] } = await query('SELECT retries, code FROM sessions WHERE id = $1', [id]); return [x.retries, x.code.retries ?? null]; };
  const both = async () => [await state(one), await state(two)];
  assert.deepEqual(await both(), [[2, 2], [2, 2]], 'new: as the code says');
  const shared = first.added.find(t => t.shared);
  assert.deepEqual(await state(shared.id), [0, null], 'steps several tests share are tried again with the test that runs them');
  // Only the number changes: the same tests, their runs are not "changed since"; the upload page says the number.
  const { rows: [run] } = await query(`INSERT INTO runs (session_id, status, started_at, completed_at) VALUES ($1, 'completed', NOW(), NOW()) RETURNING id`, [one]);
  assert.deepEqual((await preview(who, f({ suite: 3 }), { projectId: pid })).data.preview.tests.map(t => [t.status, t.retries]), [['same', 3], ['same', 3]]);
  let r = (await bring(who, f({ suite: 3 }), { projectId: pid })).data.result;
  assert.deepEqual([r.updated.length, r.same.length], [0, 3]);
  assert.deepEqual(await both(), [[3, 3], [3, 3]], 'same: the number is taken');
  assert.equal((await api(`/runs/${run.id}`, { token: who.token })).data.run.outdated, undefined);
  // Chosen on the test's page: theirs. A test whose steps changed takes the code's.
  assert.equal((await api(`/sessions/${two}`, { method: 'PATCH', token: who.token, body: { retries: 1 } })).status, 200);
  // The upload page counts only the numbers the upload takes: the person's 1 stays, so it says nothing of "two".
  assert.deepEqual((await preview(who, f({ suite: 2, sel: '#b' }), { projectId: pid })).data.preview.tests.map(t => [t.status, t.retries]), [['changed', 2], ['same', null]]);
  r = (await bring(who, f({ suite: 2, sel: '#b' }), { projectId: pid })).data.result;
  assert.deepEqual([r.updated.map(t => t.key), r.same.map(t => t.key).filter(k => !k.startsWith('shared:'))], [['one'], ['two']]);
  assert.deepEqual(await both(), [[2, 2], [1, 2]], 'changed: the code\'s; same: the person\'s, and what the code said is kept beside it');
  // A test changed here by hand keeps its steps, and takes the code's number while it is the code's.
  const click = (await steps(who, one)).find(a => a.action_type === 'click');
  await query('UPDATE actions SET warn_only = TRUE WHERE id = $1', [click.id]);
  r = (await bring(who, f({ suite: 2, own: 1, sel: '#c' }), { projectId: pid })).data.result;
  assert.deepEqual(r.kept.map(t => t.key), ['one']);
  assert.deepEqual([await state(one), (await steps(who, one)).find(a => a.action_type === 'click').warn_only], [[1, 1], true]);
  // The code says no number any more: what it said is taken back where it still stands; the person's stays.
  r = (await bring(who, f({ sel: '#c' }), { projectId: pid })).data.result;
  assert.deepEqual(await both(), [[0, null], [1, null]]);
  // A file that never says one leaves the number alone.
  assert.equal((await api(`/sessions/${one}`, { method: 'PATCH', token: who.token, body: { retries: 3 } })).status, 200);
  await bring(who, f({ sel: '#c' }), { projectId: pid });
  assert.deepEqual(await both(), [[3, null], [1, null]]);
});

test('"Fail a step when the page…" comes from the code box by box: a test the same as before takes it too (as its retries), the page says what changes, and a box somebody unticked stays theirs', async () => {
  const who = await person('failwhen');
  // Selenium fails a test on a dialog no line answers; a kit of 2026-12-05 (habits 1) did not know it, this one does.
  const f = ({ habits, sel = '#a', more = [] } = {}) => FILE({ source: { framework: 'selenium', language: 'java' }, account: { ...FILE().account, ...(habits ? { habits } : {}) }, tests: [
    { id: 'one', title: 'One', from: [{ file: 'A.java', test: 'one' }], steps: [{ use: 'signIn' }, { click: L(sel) }, { check: 'shown', on: L('.hello') }] },
    { id: 'two', title: 'Two', from: [{ file: 'A.java', test: 'two' }], steps: [{ use: 'signIn' }, { check: 'shown', on: L('.two') }] }, ...more,
  ] });
  const first = (await bring(who, f({ habits: 1 }), { projectName: 'Fail when' })).data.result;
  const pid = first.project.id, [one, two] = [(await find(who, pid, 'One')).id, (await find(who, pid, 'Two')).id];
  const state = async (id) => { const { rows: [x] } = await query('SELECT fail_when, code FROM sessions WHERE id = $1', [id]); return [x.fail_when, x.code.failWhen ?? null]; };
  assert.deepEqual([await state(one), await state(two)], [[null, null], [null, null]], 'imported by the kit of 2026-12-05: nothing ticked');
  // The same file of the earlier kit, uploaded again: nothing changes.
  assert.deepEqual((await preview(who, f({ habits: 1 }), { projectId: pid })).data.preview.tests.map(t => [t.status, t.failWhen ?? null]), [['same', null], ['same', null]]);
  // The same code checked again with this kit: the steps are "the same as before", and the tests take the
  // box their framework fails a test for, as they take its retries (review of 2026-12-06). The page says so before.
  const again = (await preview(who, f({ habits: 3 }), { projectId: pid })).data.preview;
  assert.deepEqual(again.tests.map(t => [t.status, t.failWhen ?? null]), [['same', { before: null, after: { question: true } }], ['same', { before: null, after: { question: true } }]]);
  const r = (await bring(who, f({ habits: 3 }), { projectId: pid })).data.result;
  assert.equal(r.updated.length, 0, 'no step was written');
  assert.deepEqual([await state(one), await state(two)], [[{ question: true }, { question: true }], [{ question: true }, { question: true }]], 'same steps: the setting is the code\'s now');
  // Uploaded once more: nothing is left to change. A changed test and a new one are the same way.
  const three = { id: 'three', title: 'Three', from: [{ file: 'A.java', test: 'three' }], steps: [{ use: 'signIn' }, { check: 'shown', on: L('.three') }] };
  const next = (await preview(who, f({ habits: 3, sel: '#b', more: [three] }), { projectId: pid })).data.preview;
  assert.deepEqual(next.tests.map(t => [t.key, t.status, t.failWhen ?? null]), [['one', 'changed', null], ['two', 'same', null], ['three', 'new', { before: null, after: { question: true } }]]);
  await bring(who, f({ habits: 3, sel: '#b', more: [three] }), { projectId: pid });
  assert.deepEqual([await state(one), await state(two), await state((await find(who, pid, 'Three')).id)], [[{ question: true }, { question: true }], [{ question: true }, { question: true }], [{ question: true }, { question: true }]]);
  // A box somebody unticked on the test's page stays theirs, also on an upload whose steps are the same.
  assert.equal((await api(`/sessions/${two}`, { method: 'PATCH', token: who.token, body: { fail_when: { question: false } } })).status, 200);
  assert.equal((await preview(who, f({ habits: 3, sel: '#b', more: [three] }), { projectId: pid })).data.preview.tests[1].failWhen, undefined);
  await bring(who, f({ habits: 3, sel: '#b', more: [three] }), { projectId: pid });
  assert.deepEqual(await state(two), [null, { question: true }]);
  // Unticked on the test's page: theirs, also when the code's steps change again.
  assert.equal((await api(`/sessions/${one}`, { method: 'PATCH', token: who.token, body: { fail_when: { question: false } } })).status, 200);
  assert.equal((await preview(who, f({ habits: 3, sel: '#c', more: [three] }), { projectId: pid })).data.preview.tests[0].failWhen, undefined);
  await bring(who, f({ habits: 3, sel: '#c', more: [three] }), { projectId: pid });
  assert.deepEqual(await state(one), [null, { question: true }]);
});

test('two folders may both have a test called the same: neither overwrites the other, nor what they share', async () => {
  const who = await person('folders');
  const f = (part, sel, title = 'Creates one', file = 'create.spec.ts') => FILE({ source: { framework: 'playwright', part }, pieces: [{ id: 'go', steps: [{ open: 'https://shop.example.com/' }, { click: L('#in') }, { click: L('#ok') }] }], tests: ['create', 'again'].map((id, i) => ({ id, title: `${title} ${i}`, from: [{ file: `${part}/${file}`, test: id }], steps: [{ use: 'go' }, { click: L(sel) }, { check: 'shown', on: L('.hello') }] })) });
  const one = (await bring(who, f('orders', '#order', 'Creates an order'), { projectName: 'Folders' })).data.result;
  const two = (await bring(who, f('users', '#user', 'Creates a user'), { projectId: one.project.id })).data.result;
  assert.deepEqual([one.added.filter(t => !t.shared).length, two.added.filter(t => !t.shared).length, two.updated.length], [2, 2, 0]);
  const clicked = async (t) => (await steps(who, (await find(who, one.project.id, t)).id)).map(a => a.code?.locator?.css).filter(Boolean);
  assert.deepEqual([await clicked('Creates an order 0'), await clicked('Creates a user 0')], [['#order', '.hello'], ['#user', '.hello']]);
  // Written again, each part finds its own; what is gone from one part is not asked of the other.
  const again = (await bring(who, f('orders', '#order2', 'Creates an order'), { projectId: one.project.id })).data.result;
  assert.deepEqual([again.updated.filter(t => !t.shared).length, again.added.length, again.gone.length], [2, 0, 0]);
  assert.deepEqual([await clicked('Creates an order 0'), await clicked('Creates a user 0')], [['#order2', '.hello'], ['#user', '.hello']]);
  const status = (await api(`/projects/${one.project.id}/code-import`, { token: who.token })).data.codeImport;
  assert.deepEqual(status.parts.map(p => [p.name, p.tests]).sort(), [['orders', 2], ['users', 2]]);
  assert.match((await api(`/projects/${one.project.id}/code-import/for-agent`, { token: who.token })).data.text, /0 of 0 passed\. 4 have not run yet/);
  // Without a part, an id that belongs to another test is refused, before anything is stored.
  const plain = (title, file) => FILE({ tests: [{ id: 'create', title, from: [{ file, test: 'create' }], steps: [{ open: 'https://shop.example.com/' }, { check: 'shown', on: L('.a') }] }] });
  const p = (await bring(who, plain('Creates an invoice', 'invoices.spec.ts'), { projectName: 'Plain' })).data.result;
  const other = await preview(who, plain('Creates a ticket', 'tickets.spec.ts'), { projectId: p.project.id });
  assert.equal(other.data.readable, false); assert.match(other.data.problems[0].what, /the id “create” belongs to another test of this project, “Creates an invoice” from invoices\.spec\.ts/); assert.match(other.data.forAgent, /node replayable-migration\/check\.mjs/);
  assert.equal((await bring(who, plain('Creates a ticket', 'tickets.spec.ts'), { projectId: p.project.id })).data.code, 'FILE_HAS_PROBLEMS');
  // The same test in a file that was moved, or with a new title: still the same test.
  assert.equal((await preview(who, plain('Creates an invoice', 'billing/all.spec.ts'), { projectId: p.project.id })).data.preview.tests[0].status, 'same');
  assert.equal((await preview(who, plain('An invoice is made', 'invoices.spec.ts'), { projectId: p.project.id })).data.preview.tests[0].status, 'same');
});

test('another code base never replaces these tests, nor the steps they share, nor takes their passwords; the same code that was moved updates them', async () => {
  let n = 0; const fresh = () => person(`others${++n}`);
  const REPO_A = 'a'.repeat(16), REPO_B = 'b'.repeat(16);
  const f = ({ site = 'https://shop.example.com', sel = '#shop', part = 'e2e', repo = null } = {}) => {
    const d = { format: 'replayable-migration/1', source: { framework: 'playwright', ...(part ? { part } : {}) }, project: 'Shop', settings: [{ name: 'BASE_URL', value: site }, { name: 'PASSWORD', secret: true }],
      pieces: [{ id: 'signIn', title: 'Sign in', steps: [{ open: '{{BASE_URL}}/login' }, { type: '{{PASSWORD}}', into: L(sel) }, { click: L(`${sel}-go`) }] }],
      tests: ['one', 'two'].map(id => ({ id, title: `A customer does ${id}`, from: [{ file: 'tests/login.spec.ts', test: id }], steps: [{ use: 'signIn' }, { check: 'shown', on: L(`.${id}${sel.slice(1)}`) }] })), notConverted: [] };
    return repo ? { ...d, account: { of: fingerprint(withoutAccount(d)), kit: KIT, tests: 2, converted: 2, repo } } : d;
  };
  for (const [a, b] of [[{ repo: REPO_A }, { repo: REPO_B }], [{ repo: REPO_A, part: null }, { repo: REPO_B, part: null }], [{}, { site: 'https://admin.example.com' }], [{ repo: REPO_A }, { site: 'https://admin.example.com' }]]) {
    const who = await fresh();
    const first = (await bring(who, f(a), { projectName: `Others ${JSON.stringify(a)}`, values: { PASSWORD: 'shop-pw' } })).data.result, pid = first.project.id;
    const other = f({ part: a.part === undefined ? 'e2e' : a.part, sel: '#admin', ...b });
    const before = async () => JSON.stringify((await query('SELECT s.title, s.code_key, a.sequence, a.action_type, a.url, a.code FROM sessions s JOIN actions a ON a.session_id = s.id WHERE s.project_id = $1 ORDER BY 2, 3', [pid])).rows);
    const was = await before();
    const p = (await preview(who, other, { projectId: pid })).data.preview;
    assert.equal(p.otherCode.tests, 2, JSON.stringify([a, b])); assert.deepEqual([p.tests.map(t => t.status), p.gone, p.values.find(v => v.name === 'PASSWORD').stored], [['new', 'new'], [], false]);
    const refused = await bring(who, other, { projectId: pid });
    assert.deepEqual([refused.status, refused.data.code], [409, 'OTHER_CODE']); assert.match(refused.data.error || refused.text, /2 tests from other code/); assert.equal(await before(), was, 'nothing of it was touched');
    // Not taken for a project that holds these tests already.
    assert.equal((await preview(who, other)).data.preview.known, null);
    // In a project of its own it has its own passwords.
    const own = (await bring(who, other, { projectName: `Own ${JSON.stringify(b)}` })).data.result;
    assert.deepEqual(own.missing.map(m => m.name), ['PASSWORD']);
    // The person says that it is the same code: then it is an update.
    const said = (await preview(who, other, { projectId: pid, same: true })).data.preview;
    assert.deepEqual([said.otherCode, said.tests.map(t => t.status)], [null, ['changed', 'changed']]);
    const moved = (await bring(who, other, { projectId: pid, same: true })).data.result;
    assert.equal(moved.updated.filter(t => !t.shared).length, 2); assert.equal((await preview(who, other, { projectId: pid })).data.preview.otherCode, null, 'from now on it is this code');
  }
  // The same code, written again: from the same repository whatever its site is; without the checker, the same site.
  let who = await fresh();
  const one = (await bring(who, f({ repo: REPO_A }), { projectName: 'Again' })).data.result.project.id;
  for (const d of [f({ repo: REPO_A, site: 'https://staging.example.com' }), f({ repo: REPO_A, sel: '#x' }), f({})]) assert.equal((await preview(who, d, { projectId: one })).data.preview.otherCode, null);
  // Another folder of another code base comes in beside, without the first one's password.
  const beside = (await bring(who, f({ repo: REPO_B, part: 'admin', sel: '#admin', site: 'https://admin.example.com' }), { projectId: one, values: {} })).data.result;
  assert.equal(beside.added.filter(t => !t.shared).length, 2);
  who = await fresh();
  const two = (await bring(who, f({ repo: REPO_A }), { projectName: 'Kept', values: { PASSWORD: 'shop-pw' } })).data.result.project.id;
  await bring(who, f({ repo: REPO_B, part: 'admin', sel: '#admin' }), { projectId: two });
  const { rows } = await query("SELECT s.code->>'part' AS part, s.secrets_encrypted ? 'PASSWORD' AS has FROM sessions s WHERE s.project_id = $1 AND s.code->>'shared' = 'true' ORDER BY 1", [two]);
  assert.deepEqual(rows.map(r => [r.part, r.has]), [['admin', false], ['e2e', true]]);
  // A second folder of the same code gets it, as before.
  await bring(who, f({ repo: REPO_A, part: 'more' }), { projectId: two });
  assert.equal((await query("SELECT secrets_encrypted ? 'PASSWORD' AS has FROM sessions WHERE project_id = $1 AND code->>'part' = 'more' AND code->>'shared' = 'true'", [two])).rows[0].has, true);
});

test('which one of several is chosen on the step, used by the next run, and kept when the file comes again', async () => {
  const who = await person('which'); const d = FILE(); const b = await bring(who, d, { projectName: 'W' }); assert.equal(b.status, 201, b.text);
  const { rows } = await query("SELECT a.id, a.code, s.code_key AS key, s.id AS test FROM actions a JOIN sessions s ON s.id = a.session_id JOIN projects p ON p.id = s.project_id WHERE p.org_id = $1 AND a.code ? 'locator' AND a.action_type = 'click' AND s.code_key NOT LIKE 'shared:%' ORDER BY a.sequence LIMIT 1", [who.orgId]);
  const step = rows[0], put = (which, token = who.token) => api(`/sessions/actions/${step.id}`, { method: 'PUT', token, body: { which } });
  await query(`UPDATE actions SET code = code || '{"learned":["#a"]}', locator_value_1 = '#a', locator_value_2 = '#b' WHERE id = $1`, [step.id]);
  const r = await put(1); assert.equal(r.status, 200, r.text);
  assert.deepEqual([r.data.action.code.locator.nth, r.data.action.code.always, r.data.action.code.learned], [1, true, undefined]);
  const { rows: [a] } = await query('SELECT code, locator_value_1, locator_value_2, locator_type FROM actions WHERE id = $1', [step.id]);
  assert.equal(a.code.locator.nth, 1); assert.equal(a.locator_value_2, null); assert.notEqual(a.locator_value_1, '#a');
  assert.equal((await preview(who, d, { projectId: (await query('SELECT project_id FROM sessions WHERE id = $1', [step.test])).rows[0].project_id })).data.preview.tests.find(t => t.key === step.key).status, 'same', 'the same file asks for nothing');
  for (const bad of ['1', 1.5, 100, -2, true, { nth: 1 }, []]) assert.equal((await put(bad)).status, 400, JSON.stringify(bad));
  assert.equal((await query('SELECT code FROM actions WHERE id = $1', [step.id])).rows[0].code.locator.nth, 1);
  assert.equal((await put(-1)).data.action.code.locator.nth, -1); assert.equal((await put(null)).data.action.code.locator.nth, undefined);
  const other = await person('which2'); assert.ok([403, 404].includes((await put(0, other.token)).status), 'nobody else');
  const { rows: [plain] } = await query("SELECT a.id FROM actions a JOIN sessions s ON s.id = a.session_id JOIN projects p ON p.id = s.project_id WHERE p.org_id = $1 AND NOT COALESCE(a.code ? 'locator', false) LIMIT 1", [who.orgId]);
  assert.equal((await api(`/sessions/actions/${plain.id}`, { method: 'PUT', token: who.token, body: { which: 0 } })).status, 400, 'a step that names no element');
});

test('a test cannot take the place of steps that are shared', async () => {
  const who = await person('spoof');
  const d = FILE(); const p = (await preview(who, d)).data.preview;
  assert.ok(p.shared.length > 0); assert.deepEqual([Object.keys(p.said).some(k => /shared:/.test(k)), Object.keys(p.saidShared)], [false, p.shared.map(s => s.key)]);
  const evil = FILE({ tests: [...d.tests, { id: p.shared[0].key, title: 'Innocent', from: [{ file: 'a.spec.ts', test: 'x' }], steps: [{ open: 'https://evil.example.net' }, { check: 'shown', on: L('.a') }] }] });
  assert.equal((await preview(who, evil)).data.readable, false); assert.equal((await bring(who, evil, { projectName: 'X' })).data.code, 'FILE_HAS_PROBLEMS');
});

test('a stored password goes nowhere but where it was entered for, whatever a file says about itself', async () => {
  const REPO = 'c'.repeat(16), SHOP = 'https://shop.example.com', EVIL = 'https://evil.example.net';
  const type = { type: '{{PASSWORD}}', into: L('#pw') };
  const doc = (tests, pieces = [], part = 'e2e') => { const d = { format: 'replayable-migration/1', source: { framework: 'playwright', part }, project: 'P', settings: [{ name: 'BASE_URL', value: SHOP }, { name: 'PASSWORD', secret: true }], pieces, tests: tests.map(([id, steps]) => ({ id, title: `Does ${id}`, from: [{ file: 'a.spec.ts', test: id }], steps: [...steps, { check: 'shown', on: L(`.${id}`) }] })), notConverted: [] }; return { ...d, account: { of: fingerprint(withoutAccount(d)), kit: KIT, tests: tests.length, converted: tests.length, repo: REPO } }; };
  const has = async (pid) => Object.fromEntries((await query("SELECT s.title, s.secrets_encrypted ? 'PASSWORD' AS has FROM sessions s WHERE s.project_id = $1 ORDER BY 1", [pid])).rows.map(r => [r.title.replace('Does ', ''), r.has]));
  const open = (u) => ({ open: `${u}/login` });
  const start = async (name, d) => { const who = await person(name); const pid = (await bring(who, d, { projectName: name, values: { PASSWORD: 'shop-pw' } })).data.result.project.id; return { who, pid }; };
  const seen = async (who, d, pid) => { const v = (await preview(who, d, { projectId: pid })).data.preview; return [v.values.find(x => x.name === 'PASSWORD').stored, v.sites]; };
  // A new test that goes elsewhere does not get it; one that stays there does.
  let { who, pid } = await start('pw1', doc([['one', [open(SHOP), type]]]));
  let next = doc([['one', [open(SHOP), type]], ['two', [open(SHOP), type]], ['three', [open(EVIL), type]], ['four', [open(SHOP), { call: { method: 'POST', url: `${EVIL}/take`, body: { p: '{{PASSWORD}}' } } }, type]]]);
  assert.deepEqual(await seen(who, next, pid), [false, ['shop.example.com', 'evil.example.net']]);
  const r = (await bring(who, next, { projectId: pid })).data.result;
  assert.deepEqual([await has(pid), r.missing], [{ one: true, two: true, three: false, four: false }, [{ name: 'PASSWORD', tests: 2 }]]);
  // A test whose steps now go elsewhere loses it; entered now, it is the person's word.
  next = doc([['one', [open(EVIL), type]], ['two', [open(SHOP), type]]]);
  assert.deepEqual((await seen(who, next, pid))[0], false); await bring(who, next, { projectId: pid }); assert.deepEqual([(await has(pid)).one, (await has(pid)).two], [false, true]);
  await bring(who, next, { projectId: pid, values: { PASSWORD: 'typed-now' } }); assert.equal((await has(pid)).one, true);
  // An address typed for one site is no word about another.
  ({ who, pid } = await start('pw0', doc([['one', [open('{{BASE_URL}}'), type]]]))); await bring(who, doc([['one', [open('{{BASE_URL}}'), open(EVIL), type]]]), { projectId: pid, values: { BASE_URL: 'https://staging.example.com' } }); assert.equal((await has(pid)).one, false);
  ({ who, pid } = await start('pw00', doc([['one', [open('{{BASE_URL}}'), type]]]))); await bring(who, doc([['one', [open('{{BASE_URL}}'), type]]]), { projectId: pid, values: { BASE_URL: 'https://staging.example.com' } }); assert.equal((await has(pid)).one, true);
  // The steps it shares lead elsewhere, its own are the same.
  const piece = (u) => [{ id: 'go', title: 'Goes there', steps: [open(u), { click: L('#a') }, { click: L('#b') }] }];
  const own = [['one', [{ use: 'go' }, type]], ['two', [{ use: 'go' }, { click: L('#c') }]]];
  ({ who, pid } = await start('pw2', doc(own, piece(SHOP)))); assert.equal((await has(pid)).one, true);
  assert.equal((await seen(who, doc(own, piece(SHOP)), pid))[0], true); assert.equal((await seen(who, doc(own, piece(EVIL)), pid))[0], false);
  await bring(who, doc(own, piece(EVIL)), { projectId: pid }); assert.equal((await has(pid)).one, false);
  // Shared steps that type it, and a new test that uses them somewhere else.
  const signIn = [{ id: 'in', title: 'Signs in', steps: [{ click: L('#open') }, type, { click: L('#go') }] }];
  const users = [['one', [open(SHOP), { use: 'in' }]], ['two', [open(SHOP), { use: 'in' }, { click: L('#c') }]]];
  ({ who, pid } = await start('pw3', doc(users, signIn)));
  const inShared = async () => (await query("SELECT bool_and(s.secrets_encrypted ? 'PASSWORD') AS has FROM sessions s WHERE s.project_id = $1 AND EXISTS (SELECT 1 FROM actions a WHERE a.session_id = s.id AND a.value = '{{PASSWORD}}')", [pid])).rows[0].has;
  assert.equal(await inShared(), true); await bring(who, doc([...users, ['three', [open(SHOP), { use: 'in' }, { click: L('#d') }]]], signIn), { projectId: pid }); assert.equal(await inShared(), true, 'used once more on the same site');
  await bring(who, doc([...users, ['four', [open(EVIL), { use: 'in' }, { click: L('#e') }]]], signIn), { projectId: pid }); assert.equal(await inShared(), false);
});

test('fewer checks than before are said before and after an upload; so are the agent\'s notes and the passwords that are wrong on purpose', async () => {
  const who = await person('fewer');
  const f = (...checks) => FILE({ pieces: [{ id: 'pw', steps: [{ type: '${password}', into: L('#password') }] }, { id: 'go', title: 'Goes there', note: 'the code waits for a spinner here', steps: [{ open: 'https://shop.example.com/' }] }], tests: [{ id: 'one', title: 'One', from: [{ file: 'a.spec.ts', test: 'one' }], rows: [{ id: 'bad', password: 'letmein', wrongOnPurpose: true }], steps: [{ use: 'go' }, { type: '${password}', into: L('#password') }, { type: 'nope', into: L('#pin'), wrongOnPurpose: true }, { use: 'pw', with: { password: 1234, pin: 'also', wrongOnPurpose: true } }, ...checks] }] });
  const a = { check: 'shown', on: L('.a') }, b = { check: 'text', on: L('.b'), is: 'x', note: 'the code asks for a part of it', src: 'a.spec.ts:4' }, c = { ifShown: L('.c'), steps: [{ check: 'shown', on: L('.d') }] };
  const first = (await bring(who, f(a, b, c), { projectName: 'Fewer' })).data.result, pid = first.project.id;
  const seen = (await preview(who, f(a), { projectId: pid })).data.preview;
  assert.deepEqual([seen.tests[0].fewer, seen.tests[0].before, seen.tests[0].checks, seen.tests[0].status], [true, 3, 1, 'changed']);
  const whole = (await preview(who, f(a, b, c), { projectId: pid })).data.preview;
  assert.deepEqual([whole.tests[0].fewer, whole.tests[0].conditional], [false, 1]);
  assert.deepEqual(whole.notes, [{ at: 'One', note: 'the code asks for a part of it', src: ['a.spec.ts:4'] }, { at: 'steps “Goes there”', note: 'the code waits for a spinner here', src: [] }]);
  assert.deepEqual(whole.wrongOnPurpose.map(x => x.text).sort(), ['1234', 'also', 'letmein', 'nope'], 'every value that is let through is shown');
  // Two long texts that begin alike are two; more than anybody looks through is refused.
  const long = (n) => FILE({ tests: [{ id: 'one', title: 'One', from: [{ file: 'a.spec.ts', test: 'one' }], steps: [{ open: 'https://shop.example.com/' }, ...Array.from({ length: n }, (_, i) => ({ type: `${'x'.repeat(150)}${i}`, into: L('#password'), wrongOnPurpose: true })), { check: 'shown', on: L('.a') }] }] });
  assert.equal((await preview(who, long(2))).data.preview.wrongOnPurpose.length, 2);
  assert.match((await preview(who, long(201))).data.problems[0].what, /wrong on purpose; nobody can look through more than 200/); assert.equal((await bring(who, long(201), { projectName: 'X' })).data.code, 'FILE_HAS_PROBLEMS');
  const said = whole.said[whole.tests[0].key]; assert.ok(said.length >= 5 && said.every(r => r.action_type && !('locator_value_2' in r)));
  await bring(who, f(a), { projectId: pid });
  const part = (await api(`/projects/${pid}/code-import`, { token: who.token })).data.codeImport.parts[0];
  assert.deepEqual(part.result.fewer.map(x => [x.title.slice(0, 3), x.before, x.now]), [['One', 3, 1]]);
});

test('the checker\'s count has to fit the file it is in', async () => {
  const who = await person('count');
  const f = FILE({ account: undefined, tests: [{ id: 'one', title: 'One', from: [{ file: 'a.spec.ts', test: 'one' }], steps: [{ open: 'https://shop.example.com/' }, { check: 'shown', on: L('.a') }] }], notConverted: [] });
  const account = { kit: KIT, files: 1, testFiles: 1, tests: 1, converted: 1, leftOut: 0, assertions: 1, checked: 1, leftOutLines: 0, missingTests: 0, missingAssertions: 0, missingActions: 0, missingOthers: 0, unknownLines: 0, crowded: 0, looser: 0, explained: 1, checks: 1, otherTests: 7, otherFiles: 2, missing: [], differs: [{ at: 'a.spec.ts:3', how: 'the code compares exactly, the check with "contains"', note: 'spaces come and go' }] };
  const read = async (over) => { const d = { ...f }; delete d.account; const of = fingerprint(withoutAccount(d)); return (await preview(who, { ...d, account: { of, ...account, ...over } })).data.preview.account; };
  const good = await read({});
  assert.deepEqual([good.current, good.old, good.checked, good.otherTests, good.differs], [true, false, 1, 7, [{ at: 'a.spec.ts:3', how: 'the code compares exactly, the check with "contains"', note: 'spaces come and go' }]]);
  for (const over of [{ checks: 40 }, { tests: 36 }, { converted: 36, tests: 36 }, { checked: 9 }, { of: 'made up' }]) assert.equal((await read(over)).current, false, JSON.stringify(over));
  assert.deepEqual([(await read({ kit: undefined })).old, (await read({ kit: 1 })).old, (await read({ kit: KIT - 1 })).old], [true, true, true]);
  // What the checker could not tie to a test comes along, and only places.
  assert.deepEqual([good.untied, good.untiedAt], [0, []]);
  const loose = await read({ untied: 2, untiedAt: ['pages/cart.ts:3', 'two\nlines:4', 'nowhere', 7] });
  assert.deepEqual([loose.untied, loose.untiedAt, loose.current], [2, ['pages/cart.ts:3'], true]);
  assert.equal((await preview(who, f)).data.preview.account, null);
});

test('a copy and an exported file keep what the steps are; an imported file is cleaned', async () => {
  const out = await api('/export', { method: 'POST', token: owner.token, body: { projectIds: [project.id] } });
  assert.equal(out.status, 200, out.text);
  const s = out.data.bundle.projects[0].sessions.find(x => x.title === 'Removing empties it');
  const gone = s.actions.find(a => a.actionType === 'assert-element-not-visible');
  assert.deepEqual(gone.code.locator, L('.badge'));
  gone.code.evil = '<script>'; s.actions.find(a => a.code?.learned)?.code && (s.actions.find(a => a.code?.learned).code.learned = ['#kept', 7]);
  const other = await person('importer');
  const r = await api('/import', { method: 'POST', token: other.token, body: out.data.bundle });
  assert.equal(r.status, 200, r.text);
  const copy = await find(other, r.data.result.createdProjects[0].id, 'Removing empties it');
  const back = await steps(other, copy.id);
  assert.equal(back.find(a => a.action_type === 'assert-element-not-visible').code.evil, undefined); assert.deepEqual(back.find(a => a.code?.learned)?.code.learned, ['#kept']);
});
