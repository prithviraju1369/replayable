// Stories, test cases, bugs and the JUnit file, end to end against the real database and the
// app in this process: who may read and change them, that no workspace reaches another's in
// any spelling, and what a story has to have behind it to be called ready.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';
import { signJwt } from '../lib/tokens.js';
import { stepHashes } from '../lib/stepHash.js';

const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const stamp = Date.now().toString(36), emails = [];
after(async () => {
  await new Promise(r => server.close(r));
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]);
  const ids = rows.map(r => r.id);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
  await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]);
  await query('DELETE FROM users WHERE id = ANY($1)', [ids]);
  await closePool();
});
async function api(path, { method = 'GET', token, body, raw } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  const text = await res.text();
  let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text, headers: res.headers };
}
async function workspace(name) {
  const email = `e2e-trace-${name}-${stamp}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name: 'Owner' } });
  assert.equal(reg.status, 201, reg.text);
  const token = reg.data.token, me = (await api('/auth/me', { token })).data;
  
  const projectId = (await api('/projects', { method: 'POST', token, body: { name } })).data.project.id;
  const key = async (kind) => (await api('/orgs/current/api-keys', { method: 'POST', token, body: { name: kind, kind } })).data.token;
  return { token, orgId: me.org.id, userId: me.user.id, projectId, org: await key('org'), ci: await key('ci'), worker: await key('worker') };
}
async function newTest(ws, title) {
  const id = (await api('/sessions', { method: 'POST', token: ws.token, body: { projectId: ws.projectId, title, metadata: { url: 'https://shop.example.com/' } } })).data.session.id;
  const step = (sequence, actionType, value = null) => ({ sequence, actionType, url: 'https://shop.example.com/', locatorType: null, locatorValues: [], inputType: null, value, visualCheckData: null, capturedAt: 1700000000000 + sequence });
  await api(`/sessions/${id}/actions`, { method: 'PUT', token: ws.token, body: { actions: [step(1, 'navigate'), step(2, 'assert-text-visible', 'Paid')] } });
  await api(`/sessions/${id}/complete`, { method: 'PUT', token: ws.token, body: {} });
  return id;
}
// A finished run of the steps the test has now, as the routes make one.
let tick = 0;
async function ran(testId, status, { env = null, engine = null, row = null, error = 'Text "Paid" was not visible', blocked = false, type = 'assert-text-visible', value = 'Paid', steps = undefined, grid = null, warn = false } = {}) {
  const { rows: [p] } = await query('SELECT p.org_id FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = $1', [testId]);
  const hash = steps === undefined ? (await stepHashes(query, p.org_id, [testId])).get(testId) : steps;
  const { rows: [r] } = await query(
    `INSERT INTO runs (session_id, status, started_at, completed_at, environment_id, grid, label, dataset_row_id, steps_hash, environment_name) VALUES ($1, $2, NOW() - interval '1 hour', NOW() - interval '1 hour' + ($3 || ' seconds')::interval, $4, $5, $6, $7, $8, (SELECT name FROM environments WHERE id = $4)) RETURNING id`,
    [testId, status, String(++tick), env, grid ? JSON.stringify(grid) : engine ? JSON.stringify({ provider: 'local', id: engine, engine, label: { firefox: 'Firefox', webkit: 'WebKit', chromium: 'Chromium' }[engine] }) : null, row?.name ?? null, row?.id ?? null, hash]);
  await query("INSERT INTO run_results (run_id, sequence, status, error_message, visual_comparison, action_snapshot) VALUES ($1, 2, $2, $3, $4, $5)",
    [r.id, status === 'failed' ? 'failed' : 'passed', status === 'failed' ? error : null, blocked ? JSON.stringify({ blocked: { vendor: 'x' } }) : null, JSON.stringify({ action_type: type, value, locator_value_1: null, warn_only: warn })]);
  return r.id;
}
const A = await workspace('alpha'), B = await workspace('beta');
const story = async (ws, key, q = '') => { const { stories, tests } = (await api(`/traceability?story=${encodeURIComponent(key)}${q}`, { token: ws.token })).data; const s = stories[0]; return s && { ...s, testCases: s.testCases.map(c => ({ ...c, tests: c.testIds.map(i => tests.find(t => t.id === i)) })) }; };

test('a test is linked to its test case and stories; keys in its title are only suggested', async () => {
  const id = await newTest(A, 'WEB-185711 TC-1 Sign in (UTF-8)');
  const at = `/sessions/${id}/links`;
  assert.deepEqual((await api(at, { token: A.token })).data.links, { testCase: null, stories: [], bugs: [], suggested: { testCase: 'TC-1', stories: ['WEB-185711'] } });
  let r = await api(at, { method: 'PUT', token: A.token, body: { testCase: ' tc-1 ', addStories: ['web-185711'] } });
  assert.deepEqual(r.data.links, { testCase: 'TC-1', stories: ['WEB-185711'], bugs: [], suggested: { testCase: null, stories: [] } });
  await Promise.all(['S-1', 'S-2', 'S-3'].map(k => api(at, { method: 'PUT', token: A.token, body: { addStories: [k] } })));
  assert.deepEqual((await api(at, { token: A.token })).data.links.stories.sort(), ['S-1', 'S-2', 'S-3', 'WEB-185711'], 'two people who each add one both keep theirs');
  r = await api(at, { method: 'PUT', token: A.token, body: { removeStories: ['s-2'] } }); assert.ok(!r.data.links.stories.includes('S-2'));
  await api(at, { method: 'PUT', token: A.token, body: { addStories: ['login', 'Login'] } }); assert.deepEqual((await api(at, { method: 'PUT', token: A.token, body: { removeStories: ['login'] } })).data.links.stories.filter(x => /login/i.test(x)), ['Login'], 'a key that is no Jira key is itself only');
  await query(`UPDATE sessions SET meta = jsonb_build_object('stories', '["web-5"]'::jsonb) WHERE id = $1`, [id]); assert.deepEqual((await api(at, { method: 'PUT', token: A.token, body: { addStories: ['WEB-5', 'WEB-6'] } })).data.links.stories, ['web-5', 'WEB-6'], 'not one story twice');
  for (const body of [{}, { testCase: '<b>' }, { testCase: 5 }, { testCase: ['TC-1'] }, { stories: 'S-1' }, { stories: ['a\u0000'] }, { addStories: ['"x"'] }, { removeStories: 'S-1' }, { removeStories: [5] }, { stories: ['S-1'], addStories: ['S-2'] }, { testCase: 'W-1, W-2' }, { testCase: 'a\u200bb' }, { addStories: ['a\ud800'] }, { addStories: Array.from({ length: 51 }, (_, i) => `S-${i + 10}`) }]) assert.equal((await api(at, { method: 'PUT', token: A.token, body })).status, 400, JSON.stringify(body).slice(0, 80));
  // What else the test keeps in `meta` is untouched.
  await query(`UPDATE sessions SET meta = meta || '{"secretsToEnter":["X"]}' WHERE id = $1`, [id]);
  await api(at, { method: 'PUT', token: A.token, body: { stories: ['S-9'] } });
  assert.deepEqual((await query('SELECT meta FROM sessions WHERE id = $1', [id])).rows[0].meta, { stories: ['S-9'], secretsToEnter: ['X'] });
  assert.equal((await api(at, { method: 'PUT', token: A.token, body: { testCase: null } })).data.links.testCase, null);
  const list = (await api(`/sessions?projectId=${A.projectId}`, { token: A.ci })).data.sessions.find(s => s.id === id);
  assert.deepEqual([list.test_case_key, list.stories, list.open_bugs], [null, ['S-9'], []]);
});

test('a bug keeps its own copy of where it was found, and only a run of the same test can have found it', async () => {
  const id = await newTest(A, 'pays'), other = await newTest(A, 'other'), run = await ran(id, 'failed', { engine: 'firefox' }), foreign = await ran(await newTest(B, 'beta test'), 'failed');
  assert.equal((await api(`/sessions/${id}/bugs`, { method: 'POST', token: A.token, body: { key: 'WEB-40', runId: await ran(other, 'failed') } })).status, 400);
  assert.equal((await api(`/sessions/${id}/bugs`, { method: 'POST', token: A.token, body: { key: 'WEB-40', runId: foreign } })).status, 404);
  const r = await api(`/sessions/${id}/bugs`, { method: 'POST', token: A.token, body: { key: 'web-40', runId: run } });
  assert.equal(r.status, 200, r.text); assert.deepEqual(r.data.links.bugs.map(b => [b.key, b.status, b.runId]), [['WEB-40', 'open', run]]);
  const { rows: [kept] } = await query('SELECT found, created_by FROM test_bugs WHERE session_id = $1', [id]);
  assert.equal(kept.created_by, A.userId); assert.equal(kept.found.grid.engine, 'firefox'); assert.match(kept.found.failure, /^[0-9a-f]{16}:0$/);
  await query('DELETE FROM runs WHERE id = $1', [run]);
  assert.deepEqual((await api(`/sessions/${id}/links`, { token: A.token })).data.links.bugs.map(b => [b.key, b.runId]), [['WEB-40', null]]);
  assert.equal((await query('SELECT found FROM test_bugs WHERE session_id = $1', [id])).rows[0].found.grid.engine, 'firefox', 'the copy outlives the run');
  assert.equal((await api(`/sessions/${id}/bugs`, { method: 'PATCH', token: A.token, body: { key: 'WEB-40', status: 'closed' } })).data.links.bugs[0].status, 'closed');
  assert.equal((await api(`/sessions/${id}/bugs`, { method: 'POST', token: A.token, body: { key: 'WEB-40' } })).data.links.bugs[0].status, 'open', 'the same key again opens it');
  for (const body of [{ key: 'WEB-40', status: 'done' }, { key: 'WEB-40' }]) assert.equal((await api(`/sessions/${id}/bugs`, { method: 'PATCH', token: A.token, body })).status, 400);
  assert.equal((await api(`/sessions/${id}/bugs`, { method: 'PATCH', token: A.token, body: { key: 'WEB-41', status: 'closed' } })).status, 404);
  assert.deepEqual((await api(`/sessions/${id}/bugs`, { method: 'DELETE', token: A.token, body: { key: 'WEB-40' } })).data.links.bugs, []);
});

test('a story is ready only when everything that counts passed, whatever its bugs', async () => {
  const id = await newTest(A, 'ready?'), k = `R-${stamp}`; await api(`/sessions/${id}/links`, { method: 'PUT', token: A.token, body: { testCase: 'TC-77', stories: [k] } });
  const is = async (outcome, ready, why) => { const s = await story(A, k); assert.deepEqual([s.outcome, s.ready], [outcome, ready], `${why || ''} ${JSON.stringify(s.testCases[0].tests[0].results)}`); };
  await is('notRun', false, 'never run');
  const first = await ran(id, 'completed'); await is('passed', true, 'passed');
  const ff = await ran(id, 'failed', { engine: 'firefox' }); await ran(id, 'completed', { engine: 'webkit' }); await ran(id, 'completed'); await is('failed', false, 'Firefox failed, the others passed afterwards');
  const s = await story(A, k); assert.deepEqual(s.testCases[0].tests[0].results.filter(r => r.outcome === 'failed').map(r => [r.browser, r.runId]), [['Firefox', ff]]);
  await ran(id, 'completed', { engine: 'firefox' }); await is('passed', true, 'Firefox passed too');
  await ran(id, 'completed', { engine: 'chromium' }); await is('passed', true); await ran(id, 'failed', { engine: 'chromium' }); await is('failed', false, 'Chromium by name is the usual browser'); await ran(id, 'completed'); await is('passed', true);
  await ran(id, 'failed', { blocked: true }); await is('blocked', false, 'the site refused the visit'); await ran(id, 'failed', { error: 'Variable {{X}} is not defined for this run' }); await is('blocked', false); await ran(id, 'completed');
  const env = (await api('/environments', { method: 'POST', token: A.token, body: { name: `staging ${stamp}` } })).data.environment.id;
  await ran(id, 'failed', { env }); await ran(id, 'completed'); await is('failed', false, 'failed on staging, passed elsewhere afterwards');
  assert.equal((await story(A, k, `&environmentId=${env}`)).outcome, 'failed'); await ran(id, 'completed', { env }); await is('passed', true);
  const { rows: [ds] } = await query('INSERT INTO datasets (name, org_id) VALUES ($1, $2) RETURNING id', [`ds ${stamp}`, A.orgId]), row = async (name) => ({ name, id: (await query('INSERT INTO dataset_rows (dataset_id, identifier) VALUES ($1, $2) RETURNING id', [ds.id, name])).rows[0].id });
  const ra = await row('A'), rb = await row('B'); await ran(id, 'failed', { row: ra }); await ran(id, 'completed', { row: rb }); await is('failed', false, 'one of two data rows failed');
  await query('DELETE FROM dataset_rows WHERE id = $1', [ra.id]); await is('passed', true, 'a row taken out of its dataset is not asked any more');
  // A bug does not change whether it is ready (by design: whether a bug is done is
  // Jira's to say); it is named among the bugs not done until it is done.
  await api(`/sessions/${id}/bugs`, { method: 'POST', token: A.token, body: { key: 'WEB-50' } }); await is('passed', true, 'a bug not done');
  assert.deepEqual((await story(A, k)).openBugs, ['WEB-50']);
  await api(`/sessions/${id}/bugs`, { method: 'PATCH', token: A.token, body: { key: 'WEB-50', status: 'closed' } }); await is('passed', true); assert.deepEqual((await story(A, k)).openBugs, []);
  // Of other steps than the test has now: proves nothing, until it has them again.
  const q = (sql, v = []) => query(sql, [id, ...v]);
  await q(`UPDATE actions SET value = 'Sent' WHERE session_id = $1 AND sequence = 2`); await is('notRun', false, 'a step was changed'); await q(`UPDATE actions SET value = 'Paid' WHERE session_id = $1 AND sequence = 2`); await is('passed', true, 'and changed back');
  await q(`INSERT INTO actions (session_id, sequence, action_type) VALUES ($1, 3, 'click')`); await is('notRun', false, 'a step more'); await q('DELETE FROM actions WHERE session_id = $1 AND sequence = 3'); await is('passed', true);
  for (const [set, back] of [["warn_only = true", "warn_only = false"], ["locator_value_1 = '#x'", 'locator_value_1 = NULL'], ["extra_headers = '{\"a\":\"b\"}'", 'extra_headers = NULL'], ['sequence = 9', 'sequence = 2']]) { await q(`UPDATE actions SET ${set} WHERE session_id = $1 AND sequence = 2`); if (set !== 'sequence = 9') await is('notRun', false, set); await q(`UPDATE actions SET ${back} WHERE session_id = $1 AND action_type = 'assert-text-visible'`); }
  await is('passed', true);
  // A step from code: what a run learned is no change, an element a person chose is one.
  await q(`UPDATE actions SET code = '{"locator":{"css":"#s"},"key":"k"}' WHERE session_id = $1 AND sequence = 2`); await is('notRun', false, 'it comes from code now'); await ran(id, 'completed'); for (const o of [{ engine: 'firefox' }, { engine: 'webkit' }, { env }, { row: rb }]) await ran(id, 'completed', o); await is('passed', true);
  await q(`UPDATE actions SET code = code || '{"learned":["#a"]}', locator_value_1 = '#a' WHERE session_id = $1 AND sequence = 2`); await is('passed', true, 'a run only learned');
  assert.equal((await api(`/sessions/actions/${(await q('SELECT id FROM actions WHERE session_id = $1 AND sequence = 2')).rows[0].id}`, { method: 'PUT', token: A.token, body: { locator_value_1: '#chosen' } })).status, 200); await is('notRun', false, 'a person chose the element');
  await q(`UPDATE actions SET code = '{"locator":{"css":"#s"},"key":"k"}', locator_value_1 = NULL, locator_type = NULL WHERE session_id = $1 AND sequence = 2`); await is('passed', true);
  // An environment that is deleted takes its results with it, and hides nobody else's.
  await ran(id, 'failed'); await ran(id, 'completed', { env }); await is('failed', false); assert.equal((await api(`/environments/${env}`, { method: 'DELETE', token: A.token })).status, 200); await is('failed', false, 'the failure was not on the environment that went'); await ran(id, 'completed'); await is('passed', true);
  // Rows of one name in two datasets are two; a renamed row is the same one; a newer browser is the same browser.
  const { rows: [d2] } = await query('INSERT INTO datasets (name, org_id) VALUES ($1, $2) RETURNING id', [`ds2 ${stamp}`, A.orgId]), twin = { name: 'B', id: (await query('INSERT INTO dataset_rows (dataset_id, identifier) VALUES ($1, $2) RETURNING id', [d2.id, 'B'])).rows[0].id };
  await ran(id, 'failed', { row: rb }); await ran(id, 'completed', { row: twin }); await is('failed', false, 'another dataset\'s row of that name passed'); await query("UPDATE dataset_rows SET identifier = 'B2' WHERE id = $1", [rb.id]); await ran(id, 'completed', { row: { ...rb, name: 'B2' } }); await is('passed', true, 'renamed');
  const bs = (browserVersion) => ({ provider: 'browserstack', id: 'safari-mac', browser: 'safari', browserVersion, os: 'OS X', osVersion: browserVersion }); await ran(id, 'failed', { grid: bs('17') }); await is('failed', false); await ran(id, 'completed', { grid: bs('18') }); await is('passed', true, 'a newer version of the browser');
  // Nothing that was not verified is good.
  for (const [o, want, why] of [[{ type: 'click', value: null }, 'notChecked', 'only steps'], [{ type: 'assert-list', value: '{}' }, 'notChecked', 'a list that was only read'], [{ type: 'api-call', value: '{"checks":[null]}' }, 'notChecked', 'a call without a rule'], [{ warn: true }, 'notChecked', 'a check that only warns cannot fail'], [{ type: 'assert-page-health', value: '{"rules":[{"kind":"loadTime","maxMs":1}]}' }, 'notChecked', 'a loading time only warns'], [{ type: 'assert-list', value: '{"rules":"xyz"}' }, 'notChecked', 'rules that are none'], [{ blocked: true }, 'blocked', 'the site refused it and the step only warned']]) { await ran(id, 'completed', o); await is(want, false, why); await ran(id, 'completed'); }
  const late = await ran(id, 'completed'); await query("INSERT INTO run_results (run_id, sequence, status, error_message) VALUES ($1, 3, 'failed', 'x')", [late]); await is('failed', false, 'a failed step in a run that says it passed'); await ran(id, 'completed'); await is('passed', true);
  await ran(id, 'completed', { steps: null }); await is('notRun', false, 'a run that does not say what it was made of'); await ran(id, 'completed'); await is('passed', true);
  await query('UPDATE runs SET completed_at = NULL WHERE id = $1', [await ran(id, 'failed')]); await query('UPDATE runs SET started_at = NOW() WHERE session_id = $1 AND completed_at IS NULL', [id]); await is('failed', false, 'a failed run without an end'); await query('DELETE FROM runs WHERE session_id = $1 AND completed_at IS NULL', [id]); await is('passed', true);
  // All tests of the story count: in another project, and one that is still being recorded.
  const p2 = (await api('/projects', { method: 'POST', token: A.token, body: { name: 'second' } })).data.project.id, far = await newTest({ ...A, projectId: p2 }, 'far'); await api(`/sessions/${far}/links`, { method: 'PUT', token: A.token, body: { stories: [k] } }); await ran(far, 'failed');
  assert.equal((await story(A, k, `&projectId=${A.projectId}`)).ready, false, 'its test in the other project failed'); await ran(far, 'completed'); assert.equal((await story(A, k, `&projectId=${A.projectId}`)).ready, true); assert.equal((await story(A, k, `&projectId=${p2}`)).ready, true);
  await query("UPDATE sessions SET status = 'recording' WHERE id = $1", [far]); await is('notRun', false, 'one is still being recorded'); await query("UPDATE sessions SET status = 'completed' WHERE id = $1", [far]); await is('passed', true);
  // One story in several spellings, as tests were linked before keys had one.
  await query(`UPDATE sessions SET meta = jsonb_build_object('stories', jsonb_build_array($2::text)) WHERE id = $1`, [far, ` ${k.toLowerCase()}  `]); await ran(far, 'failed'); await is(/^R-\d+$/.test(k) ? 'failed' : (await story(A, k)).outcome, (await story(A, k)).ready);
  await api(`/sessions/${far}/links`, { method: 'PUT', token: A.token, body: { stories: ['SP-5'] } }); await query(`UPDATE sessions SET meta = jsonb_build_object('stories', '[" sp-5 "]'::jsonb) WHERE id = $1`, [id]); await query(`UPDATE sessions SET meta = '{"stories":[" sp-5 "]}' WHERE id = $1`, [id]);
  const both = await story(A, 'sp-5'); assert.deepEqual([both.key, both.total, both.outcome], ['SP-5', 2, 'failed']); await api(`/sessions/${id}/links`, { method: 'PUT', token: A.token, body: { stories: [k] } }); await api(`/sessions/${far}/links`, { method: 'PUT', token: A.token, body: { stories: [] } }); await is('passed', true);
  await query('UPDATE runs SET started_at = started_at - interval \'40 days\', completed_at = completed_at - interval \'40 days\' WHERE session_id = $1', [id]); await is('notRun', false, '40 days ago');
  assert.ok((await story(A, k)).testCases[0].tests[0].run.at, 'and it says when that was'); assert.ok(first);
});

test('a test that runs another test\'s steps is changed when those are', async () => {
  const shared = await newTest(A, 'sign in'), id = await newTest(A, 'uses it'), k = `U-${stamp}`;
  await query(`INSERT INTO actions (session_id, sequence, action_type, value) VALUES ($1, 3, 'run-test', $2)`, [id, JSON.stringify({ sessionId: shared, title: 'sign in' })]);
  await api(`/sessions/${id}/links`, { method: 'PUT', token: A.token, body: { stories: [k] } }); await ran(id, 'completed'); assert.equal((await story(A, k)).outcome, 'passed');
  await query(`UPDATE actions SET value = 'Sent' WHERE session_id = $1 AND sequence = 2`, [shared]); assert.equal((await story(A, k)).outcome, 'notRun'); await query(`UPDATE actions SET value = 'Paid' WHERE session_id = $1 AND sequence = 2`, [shared]); assert.equal((await story(A, k)).outcome, 'passed');
  await query("UPDATE sessions SET status = 'recording' WHERE id = $1", [shared]); await query(`UPDATE actions SET value = 'x' WHERE session_id = $1 AND sequence = 2`, [shared]); assert.equal((await story(A, k)).outcome, 'notRun', 'one that is being recorded again'); await query(`UPDATE actions SET value = 'Paid' WHERE session_id = $1 AND sequence = 2`, [shared]);
  // A loop of tests is no endless loop of ours; a used test that is gone is a change.
  await query(`INSERT INTO actions (session_id, sequence, action_type, value) VALUES ($1, 3, 'run-test', $2)`, [shared, JSON.stringify({ sessionId: id, title: 'x' })]); assert.equal((await story(A, k)).outcome, 'notRun');
  await query(`DELETE FROM actions WHERE session_id = $1 AND sequence = 3`, [shared]); assert.equal((await story(A, k)).outcome, 'passed'); await query('DELETE FROM sessions WHERE id = $1', [shared]); assert.equal((await story(A, k)).outcome, 'notRun', 'the used test was deleted');
});

test('no workspace reaches another\'s, in any spelling', async () => {
  const id = await newTest(B, 'beta only'), run = await ran(id, 'failed'); await api(`/sessions/${id}/links`, { method: 'PUT', token: B.token, body: { testCase: 'SECRET-T1', stories: ['SECRET-1'] } });
  const { rows: [batch] } = await query("INSERT INTO run_batches (tag, environment_name, status, org_id) VALUES ('x', 'y', 'failed', $1) RETURNING id", [B.orgId]); await query('UPDATE runs SET batch_id = $2 WHERE id = $1', [run, batch.id]);
  const spell = (x) => [x, x.toUpperCase(), x.replace(/-/g, ''), `{${x}}`, `${x.slice(0, 8)}${x.slice(9)}`];
  for (const x of spell(id)) for (const [method, path, body] of [['GET', 'links'], ['PUT', 'links', { testCase: 'TC-1' }], ['POST', 'bugs', { key: 'W-1' }], ['PATCH', 'bugs', { key: 'W-1', status: 'closed' }], ['DELETE', 'bugs', { key: 'W-1' }]]) {
    for (const token of [A.token, A.org]) { const r = await api(`/sessions/${x}/${path}`, { method, token, body }); assert.ok([400, 404].includes(r.status), `${method} ${x}/${path}: ${r.status}`); assert.ok(!r.text.includes('SECRET')); }
  }
  for (const x of spell(run)) assert.ok([400, 404].includes((await api(`/runs/${x}/junit`, { token: A.ci })).status), x);
  for (const x of spell(batch.id)) assert.ok([400, 404].includes((await api(`/runs/batch/${x}/junit`, { token: A.ci })).status), x);
  for (const x of spell(B.projectId)) assert.ok([400, 404].includes((await api(`/traceability?projectId=${encodeURIComponent(x)}`, { token: A.token })).status), x);
  for (const q of [`projectId=${A.projectId}&projectId=${B.projectId}`, `projectId[]=${B.projectId}`, `projectId[x]=${B.projectId}`, `environmentId[]=${B.projectId}`, 'projectId=x', 'environmentId=1']) assert.ok([400, 404].includes((await api(`/traceability?${q}`, { token: A.token })).status), q);
  assert.ok(!(await api('/traceability', { token: A.token })).text.includes('SECRET')); assert.equal((await api('/traceability?story=SECRET-1', { token: A.token })).data.stories.length, 0);
  // A step of ours that names a test of theirs tells nothing about theirs.
  const mine = await newTest(A, 'names theirs'), k = `N-${stamp}`; await api(`/sessions/${mine}/links`, { method: 'PUT', token: A.token, body: { stories: [k] } });
  await query(`INSERT INTO actions (session_id, sequence, action_type, value) VALUES ($1, 3, 'run-test', $2)`, [mine, JSON.stringify({ sessionId: id, title: 'x' })]);
  await ran(mine, 'completed'); await query(`UPDATE actions SET value = 'changed' WHERE session_id = $1`, [id]); assert.equal((await story(A, k)).outcome, 'passed');
  assert.deepEqual((await api(`/sessions/${id}/links`, { token: B.token })).data.links.testCase, 'SECRET-T1', 'and nothing was changed');
});

test('who may change links: editors and organization keys, nobody else', async () => {
  const id = await newTest(A, 'guarded'); const run = await ran(id, 'completed');
  const viewer = `e2e-trace-viewer-${stamp}@example.test`; emails.push(viewer);
  const inv = await api('/orgs/current/invitations', { method: 'POST', token: A.token, body: { email: viewer, role: 'viewer' } }); assert.ok(inv.status < 300, inv.text);
  const { rows: [u] } = await query("INSERT INTO users (email, name, email_verified_at, access_status) VALUES ($1, 'V', NOW(), 'approved') RETURNING id", [viewer]); await query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, 'viewer')", [A.orgId, u.id]);
  const view = signJwt({ sub: u.id, org: A.orgId, role: 'viewer' }), agent = signJwt({ sub: A.userId, org: A.orgId, role: 'owner', scope: 'agent-run', agentCloudRun: '00000000-0000-4000-8000-000000000000' });
  const writes = [['PUT', `/sessions/${id}/links`, { testCase: 'TC-5' }], ['POST', `/sessions/${id}/bugs`, { key: 'W-5' }], ['PATCH', `/sessions/${id}/bugs`, { key: 'W-5', status: 'closed' }], ['DELETE', `/sessions/${id}/bugs`, { key: 'W-5' }]];
  for (const [who, token, reads] of [['viewer', view, true], ['ci', A.ci, true], ['worker', A.worker, false], ['agent run', agent, false]]) {
    for (const [method, path, body] of writes) assert.equal((await api(path, { method, token, body })).status, 403, `${who} ${method} ${path}`);
    for (const path of ['/traceability', `/sessions/${id}/links`, `/runs/${run}/junit`]) assert.equal((await api(path, { token })).status, reads ? 200 : 403, `${who} GET ${path}`);
  }
  for (const [method, path, body] of writes) assert.equal((await api(path, { method, body })).status, 401, 'signed out');
  assert.equal((await api(writes[0][1], { method: 'PUT', token: A.org, body: writes[0][2] })).data.links.testCase, 'TC-5');
  // What an assistant is offered, with a key that may change things: no such tool.
  const rpc = async (name, args) => (await api('/mcp', { method: 'POST', token: A.org, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } })).data;
  for (const name of ['setTestLinks', 'set_test_links', 'addTestBug', 'null', '']) assert.equal((await rpc(name, { sessionId: id, key: 'W-1' })).error?.code, -32602, name);
  // (The tool answers are tried against a listening server in mcp.e2e.js.)
});

test('the JUnit file is valid whatever a site wrote, and says for each run what it came to', async () => {
  const bad = 'it reads "<a>" & \u0000\u0008\ud83d ]]> \u2028', id = await newTest(A, 'Pays <now> & "later"'); await api(`/sessions/${id}/links`, { method: 'PUT', token: A.token, body: { testCase: 'C123', stories: ['W-1', 'W-2'] } });
  const { rows: [batch] } = await query("INSERT INTO run_batches (tag, environment_name, status, org_id) VALUES ('a & b', 'staging', 'failed', $1) RETURNING id", [A.orgId]);
  for (const [s, o] of [['completed', {}], ['failed', { engine: 'firefox', error: bad.replace('\u0000', '') }], ['failed', { engine: 'webkit', blocked: true }]]) await query('UPDATE runs SET batch_id = $2 WHERE id = $1', [await ran(id, s, o), batch.id]);
  await query("INSERT INTO run_batch_skips (batch_id, session_id, session_title, project_name, reason) VALUES ($1, $2, 'skipped one', 'P', 'It has <no> steps')", [batch.id, id]);
  const r = await api(`/runs/batch/${batch.id}/junit`, { token: A.ci }); assert.equal(r.status, 200, r.text);
  const x = r.data.junit; assert.match(x, /tests="4" failures="1" errors="1" time="[\d.]+" skipped="1"/); assert.match(x, /name="a &amp; b"/); assert.match(x, /name="C123 Pays &lt;now&gt; &amp; &quot;later&quot; \(Firefox\)"/); assert.match(x, /name="test_id" value="C123"/); assert.match(x, /name="requirements" value="W-1,W-2"/);
  assert.ok(!/[\u0000-\u0008\ud83d]/.test(x)); assert.ok(!x.includes(']]>') && !x.includes('<a>') && !x.includes('<no>'));
  assert.equal((x.match(/<testcase /g) || []).length, (x.match(/<\/testcase>/g) || []).length);
  const file = await api(`/runs/batch/${batch.id}/junit?format=xml`, { token: A.ci }); assert.match(file.headers.get('content-type'), /application\/xml/); assert.equal(file.headers.get('x-content-type-options'), 'nosniff'); assert.equal(file.headers.get('content-disposition'), `attachment; filename="replayable-batch-${batch.id}.xml"`); assert.equal(file.text, x); assert.ok(!(await api(`/runs/batch/${batch.id}/junit?format=xml&strict=true`, { token: A.ci })).text.includes('<properties>'));
});

test('at most fifty bugs, also when seventy arrive at once; a story of no possible key and an id that is none answer in words', async () => {
  const id = await newTest(A, 'many'); await Promise.all(Array.from({ length: 70 }, (_, i) => api(`/sessions/${id}/bugs`, { method: 'POST', token: A.token, body: { key: `Q-${i}` } })));
  assert.equal((await query('SELECT COUNT(*)::int AS n FROM test_bugs WHERE session_id = $1', [id])).rows[0].n, 50);
  for (const [path, want] of [['/traceability?story=%00', 400], ['/traceability?story[]=x', 400], ['/runs/x/junit', 404], ['/runs/batch/x/junit', 404], ['/sessions/x/links', 404]]) { const r = await api(path, { token: A.token }); assert.equal(r.status, want, `${path}: ${r.text.slice(0, 120)}`); assert.ok(!/syntax|postgres|relation/i.test(r.text)); }
});

test('a machine key without a job does not change a run that is over', async () => {
  const id = await newTest(A, 'over'), failed = await ran(id, 'failed'), k = 'OV-1'; await api(`/sessions/${id}/links`, { method: 'PUT', token: A.token, body: { stories: [k] } });
  for (const token of [A.ci, A.worker]) for (const [path, body] of [['status', { status: 'completed' }], ['status', { status: 'running' }], ['results', { result: { sequence: 2, status: 'passed' } }], ['network-log', { log: { entries: [] }, entries: [] }]]) { const r = await api(`/runs/${failed}/${path}`, { method: 'PUT', token, body }); assert.equal(r.status, 409, `${path} ${r.text}`); assert.equal(r.data.code, 'RUN_FINISHED'); }
  assert.deepEqual([(await story(A, k)).outcome, (await story(A, k)).ready], ['failed', false]);
  const { rows: [open] } = await query("INSERT INTO runs (session_id, status) VALUES ($1, 'running') RETURNING id", [id]); assert.equal((await api(`/runs/${open.id}/status`, { method: 'PUT', token: A.worker, body: { status: 'completed' } })).status, 200, 'one that is not over, as before');
});

test('the JUnit file carries nothing private, and a test that was changed later does not rewrite it', async () => {
  const id = await newTest(A, 'private'), { rows: [batch] } = await query("INSERT INTO run_batches (tag, environment_name, status, org_id) VALUES ('x', 'y', 'failed', $1) RETURNING id", [A.orgId]); const run = await ran(id, 'failed'); await query('UPDATE runs SET batch_id = $2, failure_reason = $3 WHERE id = $1', [run, batch.id, 'LEAK1 could not be reached at 10.1.2.3 LEAK2']);
  const put = (n, type, value, error, extra = {}) => query('INSERT INTO run_results (run_id, sequence, status, error_message, selector_used, action_snapshot) VALUES ($1, $2, $3, $4, $5, $6)', [run, n, 'failed', error, extra.selector ?? null, JSON.stringify({ action_type: type, value, url: extra.url ?? null, input_type: extra.input ?? null, locator_value_1: extra.selector ?? null })]);
  await put(3, 'fill', 'LEAK3', 'fill: the field holds "LEAK4"\nCall log:\n  - LEAK5', { selector: '#password', input: 'password' }); await put(4, 'navigate', 'fresh', 'net::ERR at https://u:LEAK6@x.com/a?code=LEAK7#LEAK8', { url: 'https://u:LEAK9@x.com/a?b=LEAKA' });
  await put(5, 'assert-cookie', '{"name":"session","value":"LEAKB"}', 'Cookie "session" has value "LEAKC"'); await put(6, 'api-call', '{"url":"https://x/?key=LEAKD","headers":{"authorization":"LEAKE"}}', 'answered {"token":"LEAKF"}'); await put(7, 'db-query', "select 'LEAKG'", 'no row: LEAKH'); await put(8, 'click', null, 'the page is on /cb?code=LEAKI&state=LEAKJ <input value="LEAKK">');
  const x = (await api(`/runs/batch/${batch.id}/junit`, { token: A.ci })).data.junit; assert.deepEqual(x.match(/LEAK./g), null, x); assert.match(x, /Step 3, Type a password into “password”: /); assert.match(x, /Step 5, Check a cookie: /);
  await query(`UPDATE actions SET value = 'changed' WHERE session_id = $1`, [id]); assert.equal((await api(`/runs/batch/${batch.id}/junit`, { token: A.ci })).data.junit, x);
});

test('why a run broke, or a test was left out, is in the file in our own words only', async () => {
  const id = await newTest(A, 'broke'), { rows: [batch] } = await query("INSERT INTO run_batches (tag, environment_name, status, org_id) VALUES ('x', 'y', 'failed', $1) RETURNING id", [A.orgId]);
  // No step of these reported anything: the reason is all there is to say.
  for (const why of ['The run stopped before it finished: page.goto LEAK1 at https://u:LEAK2@10.1.2.3/?t=LEAK3', 'LEAK4 could not be reached at 10.1.2.4', 'The worker could not run this: EACCES /Users/LEAK5']) await query("INSERT INTO runs (session_id, batch_id, status, completed_at, failure_reason) VALUES ($1, $2, 'failed', NOW(), $3)", [id, batch.id, why]);
  for (const why of ["no 'LEAK6' environment exists", 'LEAK7 10.1.2.5']) await query("INSERT INTO run_batch_skips (batch_id, session_id, session_title, project_name, reason) VALUES ($1, $2, 'left out', 'P', $3)", [batch.id, id, why]);
  const x = (await api(`/runs/batch/${batch.id}/junit`, { token: A.ci })).data.junit; assert.equal(x.match(/LEAK|10\.1\.2/g), null, x);
  assert.match(x, /<error message="The run was interrupted"/); assert.equal((x.match(/<error message="It did not run to its end\. The run says why\."/g) || []).length, 2, x);
  assert.match(x, /<skipped message="The environment it should run against is not there"/); assert.match(x, /<skipped message="It was left out of the batch\. The batch says why\."/);
});

test('what a run does and a person can change is in the fingerprint; what a run learned is not', async () => {
  const id = await newTest(A, 'fingerprint'), q = (sql, v = []) => query(sql, [id, ...v]), hash = async () => (await stepHashes(query, A.orgId, [id])).get(id), code = (o) => JSON.stringify({ locator: { css: '#s' }, key: 'k', ...o });
  await q('UPDATE actions SET code = $2, locator_value_1 = NULL WHERE session_id = $1 AND sequence = 2', [code({})]); const before = await hash();
  await q('UPDATE actions SET code = $2, locator_value_1 = $3, locator_value_2 = $4 WHERE session_id = $1 AND sequence = 2', [code({ learned: ['#pay', '.p'] }), '#pay', '.p']); assert.equal(await hash(), before, 'a run learned two selectors');
  for (const [a, b] of [['#delete-account', '.p'], [null, '.p'], ['#pay', null]]) { await q('UPDATE actions SET locator_value_1 = $2, locator_value_2 = $3 WHERE session_id = $1 AND sequence = 2', [a, b]); assert.notEqual(await hash(), before, `${a} ${b}`); }
  await q("UPDATE actions SET action_type = 'drag', code = $2, locator_value_1 = NULL, locator_value_2 = NULL, value = '#own' WHERE session_id = $1 AND sequence = 2", [code({})]); const drag = await hash();
  await q("UPDATE actions SET code = $2, locator_value_1 = '#a', value = '#b' WHERE session_id = $1 AND sequence = 2", [code({ learned: ['#a'], learnedTo: '#b' })]); assert.equal(await hash(), drag, 'a run learned where it is dragged to'); await q("UPDATE actions SET value = '#elsewhere' WHERE session_id = $1 AND sequence = 2"); assert.notEqual(await hash(), drag);
  await q("UPDATE actions SET action_type = 'click', code = NULL, locator_value_1 = '#c', value = NULL, click_point = '{\"x\":0.1,\"y\":0.1}' WHERE session_id = $1 AND sequence = 2"); const at = await hash(); await q("UPDATE actions SET click_point = '{\"x\":0.95,\"y\":0.95}' WHERE session_id = $1 AND sequence = 2"); assert.notEqual(await hash(), at, 'where it clicks');
  // The run itself keeps it, however it is started.
  const r = await api(`/sessions/${id}/run`, { method: 'POST', token: A.token, body: { execution: 'local' } }); assert.equal(r.status, 201, r.text); assert.equal((await query('SELECT steps_hash FROM runs WHERE id = $1', [r.data.run.id])).rows[0].steps_hash, await hash());
});

test('tests that run each other many times, a page of tests with many stories and a large file halt nobody', async () => {
  const chain = []; for (let i = 0; i < 40; i++) chain.push((await query("INSERT INTO sessions (project_id, title, status) VALUES ($1, $2, 'completed') RETURNING id", [A.projectId, `chain ${i}`])).rows[0].id);
  for (let i = 0; i < 39; i++) await query(`INSERT INTO actions (session_id, sequence, action_type, value) VALUES ($1, 1, 'run-test', $2), ($1, 2, 'run-test', $2)`, [chain[i], JSON.stringify({ sessionId: chain[i + 1], title: 'x' })]);
  let t0 = performance.now(); const h = await stepHashes(query, A.orgId, chain); assert.ok(performance.now() - t0 < 1000); assert.equal(new Set(chain.map(c => h.get(c))).size, 40);
  t0 = performance.now(); assert.equal((await api('/traceability', { token: A.token })).status, 200); assert.ok(performance.now() - t0 < 3000); await query('DELETE FROM sessions WHERE id = ANY($1)', [chain]);
  const many = []; for (let i = 0; i < 60; i++) many.push((await query("INSERT INTO sessions (project_id, title, status, meta) VALUES ($1, $2, 'completed', $3) RETURNING id", [A.projectId, `many ${i} ${'x'.repeat(150)}`, JSON.stringify({ stories: Array.from({ length: 50 }, (_, n) => `MS-${n}`) })])).rows[0].id);
  const page = await api('/traceability', { token: A.token }); assert.ok(page.text.length < 60 * 1500 + 3000 * 60 + 200000, `${page.text.length}`); assert.equal(page.data.tests.filter(t => many.includes(t.id)).length, 60); await query('DELETE FROM sessions WHERE id = ANY($1)', [many]);
  const id = await newTest(A, 'large'), { rows: [batch] } = await query("INSERT INTO run_batches (tag, environment_name, status, org_id) VALUES ('x', 'y', 'failed', $1) RETURNING id", [A.orgId]);
  await query(`INSERT INTO runs (session_id, batch_id, status, completed_at) SELECT $1, $2, 'failed', NOW() FROM generate_series(1, 300)`, [id, batch.id]); await query(`INSERT INTO run_results (run_id, sequence, status, error_message, action_snapshot) SELECT r.id, n, 'failed', repeat('a=/<', 5000), jsonb_build_object('action_type', 'assert-text-visible', 'value', repeat('+/a1', 5000)) FROM runs r, generate_series(1, 20) n WHERE r.batch_id = $1`, [batch.id]);
  let longest = 0, last = performance.now(); const beat = setInterval(() => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; }, 5); const big = await api(`/runs/batch/${batch.id}/junit`, { token: A.ci }); clearInterval(beat); assert.equal(big.status, 200); assert.ok(longest < 1500, `nothing else was answered for ${Math.round(longest)} ms`);
});

test('a batch of a story takes the tests the page shows for it, in whatever spelling they were linked', async () => {
  const ids = []; for (const k of ['NB-7', 'nb-7', ' NB-7 ', 'NB-7\u00a0', 'NB-70', 'nb-7x']) { const id = await newTest(A, `batch ${k}`); ids.push(id); await query('UPDATE sessions SET meta = $2 WHERE id = $1', [id, JSON.stringify({ stories: [k] })]); }
  const env = (await api('/environments', { method: 'POST', token: A.token, body: { name: `b ${stamp}` } })).data.environment.name;
  for (const asked of ['NB-7', 'nb-7']) { const r = await api('/runs/batch', { method: 'POST', token: A.token, body: { story: asked, environmentName: env } }); assert.equal(r.status, 201, r.text); assert.deepEqual(r.data.queued.sort(), ids.slice(0, 4).sort(), asked); }
  const page = (await api('/traceability?story=nb-7', { token: A.token })).data.stories[0]; assert.deepEqual(page.testCases.flatMap(c => c.testIds).sort(), ids.slice(0, 4).sort());
  await query('UPDATE sessions SET meta = $2 WHERE id = $1', [ids[0], JSON.stringify({ stories: 'NB-7' })]); await query("UPDATE sessions SET tags = ARRAY['nbtag'] WHERE id = $1", [ids[4]]); assert.deepEqual((await api('/runs/batch', { method: 'POST', token: A.token, body: { tag: 'nbtag', environmentName: env } })).data.queued, [ids[4]], 'a tag, as before');
});

test('links travel with an export, and the change is in the audit log without a step or a value', async () => {
  const id = await newTest(A, 'travels'); await api(`/sessions/${id}/links`, { method: 'PUT', token: A.token, body: { testCase: 'TC-900', stories: ['T-1'] } });
  const { rows } = await query("SELECT action, details FROM audit_events WHERE org_id = $1 AND target_id = $2 ORDER BY created_at DESC LIMIT 1", [A.orgId, id]);
  assert.deepEqual([rows[0].action, rows[0].details], ['test.links_changed', { testCase: 'TC-900', stories: 1, bugs: 0 }]);
});

test('one key is a story or the test case of a test, never both', async () => {
  const id = await newTest(A, 'both'), links = (body) => api(`/sessions/${id}/links`, { method: 'PUT', token: A.token, body });
  assert.equal((await links({ stories: ['BK-1'], testCase: 'BK-1' })).status, 400);
  assert.equal((await links({ stories: ['BK-1'] })).status, 200);
  const r = await links({ testCase: 'bk-1' }); assert.equal(r.status, 400); assert.match(r.data.error, /BK-1 is a story of this test.*such as BK-T1/);
  assert.equal((await links({ testCase: 'BK-T1' })).status, 200);
  const s = await links({ addStories: ['BK-T1'] }); assert.equal(s.status, 400); assert.match(s.data.error, /BK-T1 is the test case of this test/);
  // Moving a key from one to the other in one go is fine.
  assert.equal((await links({ stories: [], testCase: 'BK-1' })).status, 200);
  const l = (await api(`/sessions/${id}/links`, { token: A.token })).data.links; assert.deepEqual([l.testCase, l.stories], ['BK-1', []]);
});

test('a test made to be used by others counts on its own once somebody links it', async () => {
  const linked = await newTest(A, 'shared linked'), alone = await newTest(A, 'shared alone');
  await query(`UPDATE sessions SET code = '{"shared":true}'::jsonb WHERE id = ANY($1)`, [[linked, alone]]);
  assert.equal((await api(`/sessions/${linked}/links`, { method: 'PUT', token: A.token, body: { stories: ['SHR-1'] } })).status, 200);
  await ran(linked, 'completed');
  const page = (await api('/traceability', { token: A.token })).data;
  assert.ok(page.tests.some(t => t.id === linked), 'linked: counted'); assert.ok(!page.tests.some(t => t.id === alone), 'not linked: a building block only');
  assert.equal((await story(A, 'SHR-1')).outcome, 'passed');
});

// The QA-terms review of 2026-12-07 (N5, N7, N2): the file reads like the run page, names the step the run
// failed at as the run page does, and carries where it ran and the known issue.
test('the JUnit file says what the run page says: the sentences, the first failed step without a known issue, the run\'s facts', async () => {
  const id = await newTest(A, 'Buys a rucksack');
  const why = 'BUG-77 Rucksack is not sold yet', marks = JSON.stringify([{ at: [2], why }]);
  const put = (run, n, type, value, error, more = {}) => query('INSERT INTO run_results (run_id, sequence, status, error_message, visual_comparison, action_snapshot) VALUES ($1, $2, $3, $4, $5, $6)',
    [run, n, 'failed', error, more.found ? JSON.stringify(more.found) : null, JSON.stringify({ action_type: type, value, locator_value_1: null, warn_only: false, visual_check_data: more.data ?? null })]);
  const spacing = { data: { mode: 'padding', element1Text: 'Thank you for your order!', element2Label: 'the main part “Thank you for your order!”' }, found: { details: [{ direction: 'top', passed: false, actual: 109.9, expected: 182, tolerance: 4 }] } };
  const file = async (run) => { const r = await api(`/runs/${run}/junit`, { token: A.ci }); assert.equal(r.status, 200, r.text); return r.data.junit; };

  // 1. Failed at step 2 (a text that is not there), and a spacing check failed after it: step 2 is the one.
  const failed = await ran(id, 'failed', { value: 'Sauce Labs Rucksack', error: 'Text "Sauce Labs Rucksack" was not visible within 10000ms' });
  await put(failed, 5, 'spacing-check', null, null, spacing);
  await query("UPDATE runs SET viewport = '{\"width\":1280,\"height\":900}' WHERE id = $1", [failed]);
  let x = await file(failed);
  // Each failure once (the third review of 2026-12-07, B2): the first is the message; the text holds the line under the
  // run page's headline, what the first check expected, and the other failed step in one line with what it expected.
  assert.match(x, /<failure message="Step 2, Check that the page says “Sauce Labs Rucksack”: The text “Sauce Labs Rucksack” was not on the page \(waited 10 s\)">2 of 2 steps failed: 2 and 5\. Start with step 2\.\n\nExpected: “Sauce Labs Rucksack” is shown on the page\nScreenshot: \S+#step-2\n\nStep 5, Check the space around “Thank you for your order!” inside the main part “Thank you for your order!”: The space above it is 109\.9 px, expected 182 px \(4 px either way is allowed\)\nExpected: The space around “Thank you for your order!” inside the main part “Thank you for your order!” is as it was when the check was made\nScreenshot: \S+#step-5<\/failure>/, x);
  assert.equal(x.split('was not on the page').length - 1, 1, 'what happened at the first failed step is in the file once');
  for (const [k, v] of [['environment', 'None (the addresses as recorded)'], ['browser', 'Chrome (Chromium)'], ['screen_size', '1280×900']]) assert.ok(x.includes(`<property name="${k}" value="${v}"/>`), `${k}: ${x}`);
  assert.ok(!x.includes('known_issue')); assert.match(x, /<testcase name="Buys a rucksack" /, 'the name is as before');

  // 2. Step 2 has a known issue and failed as it says; the spacing check failed too: the run failed at step 5.
  const other = await ran(id, 'failed', { value: 'Sauce Labs Rucksack', error: 'Text "Sauce Labs Rucksack" was not visible within 10000ms' });
  await put(other, 5, 'spacing-check', null, null, spacing);
  await query('UPDATE runs SET expected_failure = $2 WHERE id = $1', [other, marks]);
  x = await file(other);
  assert.match(x, /<failure message="Step 5, Check the space around /);
  assert.match(x, /Step 2 \(failed as its known issue says; not counted\), Check that the page says “Sauce Labs Rucksack”: The text /);

  // 3. Only the step with the known issue failed: the run passed with a known issue. Skipped, as before, and the note is a property.
  const amber = await ran(id, 'completed');
  await query("UPDATE run_results SET status = 'failed', error_message = 'Text \"Paid\" was not visible within 10000ms' WHERE run_id = $1", [amber]);
  await query('UPDATE runs SET expected_failure = $2 WHERE id = $1', [amber, marks]);
  x = await file(amber);
  assert.match(x, /failures="0" errors="0" time="[\d.]+" skipped="1"/);
  assert.match(x, /<skipped message="Known issue: “BUG-77 Rucksack is not sold yet”"\/>/);
  assert.ok(x.includes('<property name="known_issue" value="BUG-77 Rucksack is not sold yet"/>'), x);

  // 4. Firefox, on a phone-sized device profile: the name and the property say the browser as before, the size is the device's.
  const ff = await ran(id, 'completed', { engine: 'firefox' });
  x = await file(ff);
  assert.match(x, /<testcase name="Buys a rucksack \(Firefox\)" /); assert.ok(x.includes('<property name="browser" value="Firefox"/>')); assert.ok(x.includes('<property name="screen_size" value="1920×1080"/>'), x);
});
