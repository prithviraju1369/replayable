// Batch plans (services/savedBatchService.js, owner 2026-12-14), end to end against the real database:
// a plan for a tag, its groups and the tag's other tests, steps left out, and a tag batch that runs
// by its plan in the environment it is started in.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';
import * as jobs from '../services/jobService.js';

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
async function workspace(name) {
  const email = `e2e-plan-${name}-${stamp}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name: 'Owner' } });
  assert.equal(reg.status, 201, reg.text);
  const token = reg.data.token;
  const projectId = (await api('/projects', { method: 'POST', token, body: { name } })).data.project.id;
  const made = (await api('/orgs/current/api-keys', { method: 'POST', token, body: { name: 'PC', kind: 'worker' } })).data;
  const key = made.token || made.key || made.apiKey?.token;
  const pc = (await api('/workers/register', { method: 'POST', token: key, body: { name: `PC-${name}-${stamp}`, kind: 'local', hostname: 'pc', version: '1.1.44', capabilities: { engines: ['chromium'] } } })).data.worker;
  return { token, projectId, key, pcId: pc.id };
}
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: 'https://shop.example.com/', locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
const use = (sequence, sessionId, title) => step(sequence, 'run-test', { url: null, value: JSON.stringify({ sessionId, title }) });
async function newTest(ws, title, steps) {
  const s = await api('/sessions', { method: 'POST', token: ws.token, body: { projectId: ws.projectId, title, metadata: { url: 'https://shop.example.com/' } } });
  const id = s.data.session.id;
  const put = await api(`/sessions/${id}/actions`, { method: 'PUT', token: ws.token, body: { actions: steps } });
  assert.equal(put.status, 200, put.text);
  await api(`/sessions/${id}/complete`, { method: 'PUT', token: ws.token, body: {} });
  return id;
}




const A = await workspace('alpha');
const env = (await api('/environments', { method: 'POST', token: A.token, body: { name: 'Shop' } })).data;
const envId = (env.environment || env).id;
await api('/environments', { method: 'POST', token: A.token, body: { name: 'Staging' } });
const login = await newTest(A, 'Log in', [step(1, 'navigate', { url: 'https://shop.example.com/login' }), step(2, 'click', { locatorType: 'css', locatorValues: ['#go'] })]);
await api(`/sessions/${login}`, { method: 'PATCH', token: A.token, body: { helper: true } });
const order = await newTest(A, 'Makes an order', [use(1, login, 'Log in'), step(2, 'click', { locatorType: 'css', locatorValues: ['#buy'] })]);
const pays = await newTest(A, 'Pays for it', [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#pay'] })]);
const ships = await newTest(A, 'Ships it', [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#ship'] })]);
const browses = await newTest(A, 'Browses', [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#look'] })]);
const other = await newTest(A, 'Not smoke', [step(1, 'navigate')]);
for (const id of [login, order, pays, ships, browses]) await query("UPDATE sessions SET tags = ARRAY['smoke'] WHERE id = $1", [id]);
await query("UPDATE sessions SET tags = ARRAY['sanity'] WHERE id = $1", [other]);
const stepsOf = async (id) => (await query('SELECT id, sequence FROM actions WHERE session_id = $1 ORDER BY sequence', [id])).rows;
const paysNavigate = (await stepsOf(pays))[0].id;
let planId;

test('a plan for a tag: its groups, the tag\'s other tests on their own, one plan per tag', async () => {
  const made = await api('/saved-batches', { method: 'POST', token: A.token, body: { tag: 'smoke', lines: [[order, pays]], groupNames: ['Shopping'], leftOut: { [pays]: [paysNavigate] } } });
  assert.equal(made.status, 201, made.text);
  const p = made.data.savedBatch;
  planId = p.id;
  assert.equal(p.name, 'smoke', 'named after its tag when no name is given');
  assert.equal(p.tag, 'smoke');
  assert.deepEqual(p.group_names, ['Shopping']);
  assert.deepEqual(p.tests.map(l => l.map(t => t.title)), [['Makes an order', 'Pays for it']]);
  assert.deepEqual(p.loose.map(t => t.title).sort(), ['Browses', 'Ships it'], 'the tag\'s tests in no group; the helper is not one of them');
  assert.deepEqual(p.left_out, { [pays]: [paysNavigate] });
  const again = await api('/saved-batches', { method: 'POST', token: A.token, body: { tag: 'smoke', name: 'Second', lines: [] } });
  assert.equal(again.status, 409); assert.equal(again.data.code, 'TAG_TAKEN');
  // A test's helper is never ticked off; a step of another test is not one of this test's.
  const helperStep = (await stepsOf(order))[0].id;
  assert.equal((await api(`/saved-batches/${planId}`, { method: 'PUT', token: A.token, body: { leftOut: { [order]: [helperStep] } } })).data.code, 'HELPER_STEP');
  assert.equal((await api(`/saved-batches/${planId}`, { method: 'PUT', token: A.token, body: { leftOut: { [order]: [paysNavigate] } } })).status, 404);
  const B = await workspace('beta');
  assert.equal((await api(`/saved-batches/${planId}`, { token: B.token })).status, 404, 'another workspace does not see it');
});

test('the Batches form says a tag runs by its plan', async () => {
  const pv = await api(`/runs/batch/preview?tag=smoke&environmentId=${envId}`, { token: A.token });
  assert.equal(pv.status, 200, pv.text);
  assert.equal(pv.data.preview.runPlan.id, planId);
  assert.equal(pv.data.preview.runPlan.groups, 1);
  const none = await api(`/runs/batch/preview?tag=sanity&environmentId=${envId}`, { token: A.token });
  assert.equal(none.data.preview.runPlan, undefined);
});

const jobOf = async (runId) => (await query('SELECT status, payload FROM jobs WHERE run_id = $1 ORDER BY created_at DESC LIMIT 1', [runId])).rows[0];
async function waitFor(fn, ms = 15000) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await new Promise(r => setTimeout(r, 200)); } }

test('a tag batch runs by its plan, in the environment it is started in, with the steps left out', async () => {
  const started = await api('/runs/batch', { method: 'POST', token: A.token, body: { tag: 'smoke', environmentName: 'staging' } });
  assert.equal(started.status, 201, started.text);
  assert.equal(started.data.savedBatch.tag, 'smoke');
  assert.equal(started.data.environmentName, 'Staging', 'the environment chosen now, not the plan\'s own');
  const batchId = started.data.batchId;
  const runs = await waitFor(async () => { const { rows } = await query('SELECT r.id, s.title, r.handover_from, r.left_out, r.environment_id FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.batch_id = $1', [batchId]); return rows.length === 4 && (await Promise.all(rows.map(r => jobOf(r.id)))).every(Boolean) ? rows : null; });
  const by = Object.fromEntries(runs.map(r => [r.title, r]));
  assert.deepEqual(Object.keys(by).sort(), ['Browses', 'Makes an order', 'Pays for it', 'Ships it']);
  assert.equal(by['Pays for it'].handover_from, by['Makes an order'].id, 'the group runs in its order');
  assert.equal(by['Ships it'].handover_from, null, 'a tag test in no group runs on its own');
  assert.deepEqual(by['Pays for it'].left_out, [{ sequence: 1, type: 'navigate' }]);
  assert.equal(by.Browses.left_out, null);
  const hashes = (await query('SELECT s.title, r.steps_hash FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.batch_id = $1', [batchId])).rows;
  assert.match(hashes.find(h => h.title === 'Pays for it').steps_hash, /^plan-/, 'a run with steps left out is no run of the test as it is');
  assert.doesNotMatch(hashes.find(h => h.title === 'Browses').steps_hash, /^plan-/);
  const job = await jobOf(by['Pays for it'].id);
  const sent = job.payload.actions;
  assert.equal(sent.find(a => a.sequence === 1).turned_off, true, 'the left-out step is sent turned off');
  assert.notEqual(sent.find(a => a.sequence === 2).turned_off, true);
  const b = (await query('SELECT tag, saved_batch_name, environment_name FROM run_batches WHERE id = $1', [batchId])).rows[0];
  assert.deepEqual(b, { tag: 'smoke', saved_batch_name: 'smoke', environment_name: 'Staging' });
  await query("UPDATE runs SET status = 'failed' WHERE batch_id = $1", [batchId]);
  // The same test run alone runs every step.
  const alone = await api(`/sessions/${pays}/run`, { method: 'POST', token: A.token, body: { environmentId: envId, execution: 'local' } });
  assert.ok([200, 201, 202].includes(alone.status), alone.text);
  const aloneRun = alone.data.run?.id || alone.data.runId;
  const aj = await waitFor(() => jobOf(aloneRun));
  assert.ok(aj.payload.actions.every(a => a.turned_off !== true), 'alone, nothing is left out');
  await query("UPDATE runs SET status = 'failed' WHERE id = $1", [aloneRun]);
});

test('a test that loses the tag leaves the plan; another tag runs as before', async () => {
  await query("UPDATE sessions SET tags = ARRAY[]::text[] WHERE id = $1", [pays]);
  const p = (await api(`/saved-batches/${planId}`, { token: A.token })).data.savedBatch;
  assert.equal(p.tests[0].find(t => t.id === pays).untagged, true);
  const started = await api('/runs/batch', { method: 'POST', token: A.token, body: { tag: 'smoke', environmentId: envId } });
  assert.equal(started.status, 201, started.text);
  const titles = await waitFor(async () => { const { rows } = await query('SELECT s.title FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.batch_id = $1', [started.data.batchId]); return rows.length === 3 ? rows.map(r => r.title).sort() : null; });
  assert.deepEqual(titles, ['Browses', 'Makes an order', 'Ships it']);
  assert.deepEqual(started.data.skipped.map(x => x.reason), ['it no longer has the tag "smoke"']);
  // The first of a group without the tag: what starts from it is skipped too, said.
  await query("UPDATE sessions SET tags = ARRAY['smoke'] WHERE id = $1", [pays]);
  await query("UPDATE sessions SET tags = ARRAY[]::text[] WHERE id = $1", [order]);
  const cut = await api('/runs/batch', { method: 'POST', token: A.token, body: { tag: 'smoke', environmentId: envId } });
  assert.deepEqual(cut.data.skipped.map(x => x.reason), ['it no longer has the tag "smoke"'], 'said; the rest of the group goes on');
  await waitFor(async () => (await query('SELECT COUNT(*)::int AS n FROM runs WHERE batch_id = $1', [cut.data.batchId])).rows[0].n === 3);
  await query("UPDATE runs SET status = 'failed' WHERE batch_id = $1", [cut.data.batchId]);
  await query("UPDATE runs SET status = 'failed' WHERE batch_id = $1", [started.data.batchId]);
  const plain = await api('/runs/batch', { method: 'POST', token: A.token, body: { tag: 'sanity', environmentId: envId } });
  assert.equal(plain.status, 201, plain.text);
  assert.equal(plain.data.savedBatch, undefined);
  await waitFor(async () => (await query('SELECT COUNT(*)::int AS n FROM runs WHERE batch_id = $1', [plain.data.batchId])).rows[0].n === 1);
  await query("UPDATE runs SET status = 'failed' WHERE batch_id = $1", [plain.data.batchId]);
});

test('a helper chosen "once for this group" runs where it first comes; later tests leave it out, said; another group runs its own', async () => {
  await query("UPDATE sessions SET tags = ARRAY['smoke'] WHERE id = ANY($1::uuid[])", [[order, pays]]);
  const again = await newTest(A, 'Orders again', [step(1, 'navigate'), use(2, login, 'Log in'), step(3, 'click', { locatorType: 'css', locatorValues: ['#again'] })]);
  const third = await newTest(A, 'Orders a third time', [use(1, login, 'Log in'), step(2, 'click', { locatorType: 'css', locatorValues: ['#third'] })]);
  for (const id of [again, third]) await query("UPDATE sessions SET tags = ARRAY['smoke'] WHERE id = $1", [id]);
  const put = await api(`/saved-batches/${planId}`, { method: 'PUT', token: A.token, body: { lines: [[pays, order, again], [third]], groupNames: ['Shopping', 'Alone'], groupHelpers: [{ [login]: 'once' }, { [login]: 'once' }], leftOut: {} } });
  assert.equal(put.status, 200, put.text);
  assert.deepEqual(put.data.savedBatch.group_helpers, [{ [login]: 'once' }, { [login]: 'once' }]);
  assert.deepEqual(put.data.savedBatch.tests[0].map(t => t.helpers.map(h => h.title)), [[], ['Log in'], ['Log in']], 'the page lists the helpers each test runs');
  const started = await api('/runs/batch', { method: 'POST', token: A.token, body: { tag: 'smoke', environmentId: envId } });
  assert.equal(started.status, 201, started.text);
  const runs = await waitFor(async () => { const { rows } = await query('SELECT r.id, s.title, r.left_out FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.batch_id = $1', [started.data.batchId]); return rows.length === 6 && (await Promise.all(rows.map(r => jobOf(r.id)))).every(Boolean) ? rows : null; });
  const by = Object.fromEntries(runs.map(r => [r.title, r]));
  assert.equal(by['Makes an order'].left_out, null, 'the first test that uses it runs it');
  assert.deepEqual(by['Orders again'].left_out, [{ sequence: 2, type: 'run-test', helper: 'Log in', after: 'Makes an order', afterRun: by['Makes an order'].id }]);
  const sent = (await jobOf(by['Orders again'].id)).payload.actions;
  assert.ok(sent.filter(a => JSON.stringify(a).includes('#go')).every(a => a.turned_off === true), 'its helper\'s steps are sent turned off');
  assert.ok(sent.some(a => JSON.stringify(a).includes('#again') && a.turned_off !== true));
  assert.equal(by['Orders a third time'].left_out, null, 'another group runs its own helper');
  // The run's page says why, and whether the first one passed.
  await query("UPDATE runs SET status = 'failed' WHERE id = $1", [by['Makes an order'].id]);
  const page = (await api(`/runs/${by['Orders again'].id}`, { token: A.token })).data.run;
  assert.equal(page.left_out[0].afterStatus, 'failed');
  // Its results, as a computer reports them: the helper's steps left out, the test's own done. The batch
  // counts the helper's steps apart, so its page says the steps the run's page lists.
  for (const a of sent) {
    await query(`INSERT INTO run_results (run_id, sequence, status, visual_comparison, action_snapshot) VALUES ($1, $2, $3, $4, $5)`,
      [by['Orders again'].id, a.sequence, a.turned_off ? 'skipped' : 'passed', a.turned_off ? JSON.stringify({ kind: 'off' }) : null, JSON.stringify({ action_type: a.action_type ?? a.actionType, ...(a.from_test ? { from_test: a.from_test } : {}) })]);
  }
  const listed = (await api(`/runs/batch/${started.data.batchId}`, { token: A.token })).data.runs.find(r => r.id === by['Orders again'].id);
  const ofHelper = sent.filter(a => a.turned_off === true).length;
  assert.ok(ofHelper > 0);
  assert.equal(listed.result_count, sent.length);
  assert.equal(listed.helper_left_count, ofHelper, 'the steps of the helper its group ran already');
  await query("UPDATE runs SET status = 'failed' WHERE batch_id = $1", [started.data.batchId]);
});

test('data lists on a test: datasets per environment, chosen rows; a run alone and a batch use the list', async () => {
  const staging = (await api('/environments', { token: A.token })).data.environments.find(e => e.name === 'Staging').id;
  const mk = async (name, ids) => {
    const d = (await api('/datasets', { method: 'POST', token: A.token, body: { name: `${name} ${stamp}`, columns: [{ name: 'USER' }] } })).data.dataset;
    const rows = [];
    for (const id of ids) rows.push((await api(`/datasets/${d.id}/rows`, { method: 'POST', token: A.token, body: { identifier: id, values: { USER: id } } })).data.row);
    return { id: d.id, rows };
  };
  const shopData = await mk('Shop users', ['ann', 'bob', 'cy']);
  const stagingData = await mk('Staging users', ['test1']);
  const extra = await mk('Admins', ['root']);
  const t = await newTest(A, 'Data test', [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#u'] })]);
  assert.deepEqual((await api(`/sessions/${t}/data`, { token: A.token })).data.entries, []);
  const put = await api(`/sessions/${t}/data`, { method: 'PUT', token: A.token, body: { entries: [
    { datasetId: shopData.id, rowIds: [shopData.rows[0].id, shopData.rows[2].id], environmentIds: [envId] },
    { datasetId: extra.id, rowIds: null, environmentIds: [envId] },
    { datasetId: stagingData.id, rowIds: null, environmentIds: [staging] },
  ] } });
  assert.equal(put.status, 200, put.text);
  assert.deepEqual(put.data.entries.map(e => e.datasetName), [`Shop users ${stamp}`, `Admins ${stamp}`, `Staging users ${stamp}`]);
  // Another workspace's dataset is refused.
  const B = await workspace('gamma');
  const theirs = (await api('/datasets', { method: 'POST', token: B.token, body: { name: 'Theirs', columns: [] } })).data.dataset;
  assert.equal((await api(`/sessions/${t}/data`, { method: 'PUT', token: A.token, body: { entries: [{ datasetId: theirs.id }] } })).status, 404);

  // A run in Shop: two chosen rows of one dataset and every row of the other, labelled by dataset.
  const shopRun = await api(`/sessions/${t}/run`, { method: 'POST', token: A.token, body: { environmentId: envId, execution: 'local' } });
  assert.equal(shopRun.status, 201, shopRun.text);
  assert.deepEqual(shopRun.data.runs.map(r => r.label).sort(), [`Admins ${stamp} · root`, `Shop users ${stamp} · ann`, `Shop users ${stamp} · cy`]);
  // Narrowed to one dataset in the run dialog.
  const narrow = await api(`/sessions/${t}/run`, { method: 'POST', token: A.token, body: { environmentId: envId, execution: 'local', datasets: [extra.id] } });
  assert.deepEqual(narrow.data.runs.map(r => r.label), ['root']);
  // Only some rows, for this run: of one dataset, of both; a row the list does not have refuses the run.
  const someRows = (rows, more = {}) => api(`/sessions/${t}/run`, { method: 'POST', token: A.token, body: { environmentId: envId, execution: 'local', rows, ...more } });
  assert.deepEqual((await someRows([shopData.rows[2].id])).data.runs.map(r => r.label), ['cy']);
  assert.deepEqual((await someRows([shopData.rows[0].id, extra.rows[0].id])).data.runs.map(r => r.label).sort(), [`Admins ${stamp} · root`, `Shop users ${stamp} · ann`]);
  for (const [rows, more] of [[[shopData.rows[1].id]], [[shopData.rows[0].id, stagingData.rows[0].id]], [[]], [[shopData.rows[0].id], { datasets: [extra.id] }]]) {
    const no = await someRows(rows, more);
    assert.equal(no.status, 400, no.text); assert.equal(no.data.code, 'ROW_NOT_IN_LIST');
  }
  assert.equal((await api(`/sessions/${t}/data`, { token: A.token })).data.entries[0].rowIds.length, 2, 'the test keeps its own choice');
  // A helper with variables inside another test: its dataset is offered there, never used by itself.
  const col = (await api('/datasets', { method: 'POST', token: A.token, body: { name: `Logins ${stamp}`, columns: [{ name: 'LOGIN_X' }, { name: 'NICKNAME_X' }] } })).data.dataset;
  const colRow = (await api(`/datasets/${col.id}/rows`, { method: 'POST', token: A.token, body: { identifier: 'zoe', values: { LOGIN_X: 'zoe@example.com' } } })).data.row;
  const signs = await newTest(A, 'Signs in with data', [step(1, 'navigate'), step(2, 'fill', { locatorType: 'css', locatorValues: ['#u'], value: '{{LOGIN_X}}', inputType: 'text' })]);
  await api(`/sessions/${signs}`, { method: 'PATCH', token: A.token, body: { helper: true } });
  const uses = await newTest(A, 'Uses that helper', [use(1, signs, 'Signs in with data'), step(2, 'click', { locatorType: 'css', locatorValues: ['#x'] })]);
  let seen = (await api(`/sessions/${uses}/data`, { token: A.token })).data;
  assert.deepEqual([seen.entries, seen.names, seen.offered.map(o => [o.datasetId, o.helper])], [[], [{ name: 'LOGIN_X', helper: 'Signs in with data' }], [[col.id, null]]]);
  await api(`/sessions/${signs}/data`, { method: 'PUT', token: A.token, body: { entries: [{ datasetId: col.id, rowIds: null, environmentIds: [envId] }] } });
  seen = (await api(`/sessions/${uses}/data`, { token: A.token })).data;
  assert.deepEqual(seen.offered.map(o => [o.datasetId, o.helper, o.environmentIds]), [[col.id, 'Signs in with data', [envId]]]);
  assert.deepEqual(seen.unused[col.id].filter(n => n.endsWith('_X')), ['NICKNAME_X'], 'a column no step names is said');
  const runUses = (token, body) => api(`/sessions/${uses}/run`, { method: 'POST', token, body: { environmentId: envId, execution: 'local', ...body } });
  const noRow = await runUses(A.token, {});
  assert.deepEqual([noRow.data.perRow, noRow.data.helperRun?.status], [undefined, 'failed'], 'nothing chosen: no dataset is used by itself, and the helper says its variable has no value');
  const withRow = await runUses(A.token, { rows: [colRow.id] });
  assert.equal(withRow.status, 201, withRow.text);
  assert.deepEqual(withRow.data.runs.map(r => r.label), ['zoe']);
  // The step that brings the helper in is turned off: the run leaves it out, so nothing asks for its
  // values, in the run window or when a run starts, in this browser included.
  const [bringsIn] = await stepsOf(uses);
  const here = { execution: 'browser', recorder: '1.0.44' };
  const plainStart = await runUses(A.token, here);
  assert.deepEqual([plainStart.status, plainStart.data.code], [422, 'VARIABLES_UNRESOLVED'], plainStart.text);
  assert.equal((await api(`/sessions/actions/${bringsIn.id}`, { method: 'PUT', token: A.token, body: { turned_off: true } })).status, 200);
  seen = (await api(`/sessions/${uses}/data`, { token: A.token })).data;
  assert.deepEqual([seen.names, seen.offered], [[], []]);
  for (const execution of ['browser', 'local']) {
    const off = await runUses(A.token, { ...here, execution });
    assert.equal(off.status, 201, off.text);
    assert.equal(off.data.helperRun ?? null, null, 'a helper that is turned off is not run first either');
    if (execution === 'browser') assert.deepEqual(off.data.job.actions.map(a => a.turned_off === true), [true, true, false]);
  }
  // The test has data of its own, and nothing that runs uses it: this browser runs it once, one row or two.
  const second = (await api(`/datasets/${col.id}/rows`, { method: 'POST', token: A.token, body: { identifier: 'yan', values: { LOGIN_X: 'yan@example.com' } } })).data.row;
  const own = (rowIds) => api(`/sessions/${uses}/data`, { method: 'PUT', token: A.token, body: { entries: [{ datasetId: col.id, rowIds, environmentIds: [envId] }] } });
  for (const rowIds of [[colRow.id], null]) {
    assert.deepEqual((await own(rowIds)).data.inUse, []);
    const off = await runUses(A.token, here);
    assert.equal(off.status, 201, off.text);
  }
  const turned = await api(`/sessions/actions/${bringsIn.id}`, { method: 'PUT', token: A.token, body: { turned_off: false } });
  assert.equal(turned.status, 200, turned.text);
  assert.equal((await api(`/sessions/${uses}/data`, { token: A.token })).data.names.length, 1, 'turned on again, it asks as before');
  // Two rows that a step uses: one browser window runs one test at a time, said with what to do.
  const two = await runUses(A.token, here);
  assert.deepEqual([two.status, two.data.code], [400, 'BROWSER_NOT_SUPPORTED'], two.text);
  assert.match(two.data.error, /each of its 2 rows of data.*Choose a single row/);
  // One row: this browser runs with its values, and the run says which row it was.
  assert.deepEqual((await own([second.id])).data.inUse, [col.id]);
  const withOne = await runUses(A.token, here);
  assert.equal(withOne.status, 201, withOne.text);
  assert.deepEqual(withOne.data.job.actions.map(x => x.value), [null, 'yan@example.com', null]);
  assert.deepEqual((await query('SELECT label, dataset_row_id, execution FROM runs WHERE id = $1', [withOne.data.run.id])).rows, [{ label: 'yan', dataset_row_id: second.id, execution: 'browser' }]);
  // What the run window and the recorder offer for it, and where it goes with those choices.
  await own(null);
  const offer = async (q = '') => (await api(`/sessions/${uses}/browser-options${q}`, { token: A.token })).data;
  let o = await offer(`?environmentId=${envId}`);
  assert.deepEqual(o.rows.map(r => [r.identifier, r.listed]), [['yan', true], ['zoe', true]]);
  assert.equal(o.row, o.rows[0].id, 'the first of the test\'s own rows is suggested');
  assert.ok(o.environments.some(e => e.id === envId && e.name === 'Shop'));
  assert.ok(!JSON.stringify(o).includes('@example.com'), 'names of rows, never their values');
  assert.deepEqual([(await offer('?environmentId=none')).environmentId, (await offer('?environmentId=none')).rows.filter(r => r.listed)], [null, []], 'the rows are for the environment asked about');
  assert.deepEqual(o.sites, ['https://shop.example.com']);
  await api(`/environments/${envId}/variables/BASE_URL`, { method: 'PUT', token: A.token, body: { value: 'https://staging.shop.example' } });
  o = await offer(`?environmentId=${envId}`);
  assert.deepEqual(o.sites, ['https://staging.shop.example'], 'an environment that moves the test says the address it really opens');
  assert.equal((await api(`/sessions/${uses}/browser-options`, { token: B.token })).status, 404);
  // The row chosen of several is the one it runs with.
  const picked = await runUses(A.token, { ...here, rows: [second.id] });
  assert.equal(picked.status, 201, picked.text);
  assert.deepEqual([picked.data.job.actions[1].value, picked.data.job.actions[0].url.startsWith('https://staging.shop.example/')], ['yan@example.com', true]);
  assert.equal((await api(`/runs/${picked.data.run.id}`, { token: A.token })).data.run.dataset_row_id, second.id, 'so that Run again takes the same row');
  assert.equal((await runUses(A.token, { ...here, datasets: [] })).data.code, 'VARIABLES_UNRESOLVED', 'without data, the step still says what it needs');
  await api(`/environments/${envId}/variables/BASE_URL`, { method: 'DELETE', token: A.token });
  await api(`/sessions/${uses}/data`, { method: 'PUT', token: A.token, body: { entries: [] } });
  await api(`/datasets/${col.id}/rows/${second.id}`, { method: 'DELETE', token: A.token });
  // Another workspace's row is never used.
  const theirRow = (await api(`/datasets/${theirs.id}/rows`, { method: 'POST', token: B.token, body: { identifier: 'theirs', values: {} } })).data.row;
  assert.equal((await runUses(A.token, { rows: [theirRow.id] })).data.code, 'ROW_NOT_IN_LIST');
  // Staging: its own dataset.
  const stg = await api(`/sessions/${t}/run`, { method: 'POST', token: A.token, body: { environmentId: staging, execution: 'local' } });
  assert.deepEqual(stg.data.runs.map(r => r.label), ['test1']);
  // No environment: nothing of the list is for it, so it runs once as written.
  const none = await api(`/sessions/${t}/run`, { method: 'POST', token: A.token, body: { environmentId: 'none', execution: 'local' } });
  assert.equal(none.status, 201, none.text);
  assert.equal(none.data.perRow, undefined);

  // A batch of its tag in Staging: one run per row of the Staging list.
  await query("UPDATE sessions SET tags = ARRAY['datatag'] WHERE id = $1", [t]);
  const b = await api('/runs/batch', { method: 'POST', token: A.token, body: { tag: 'datatag', environmentId: staging } });
  assert.equal(b.status, 201, b.text);
  const labels = await waitFor(async () => { const { rows } = await query('SELECT label FROM runs WHERE batch_id = $1', [b.data.batchId]); return rows.length ? rows.map(r => r.label) : null; });
  assert.deepEqual(labels, ['test1']);
  // First in a group: it runs once there, as written (its data is for the group's last test only).
  const plan = await api('/saved-batches', { method: 'POST', token: A.token, body: { name: `data ${stamp}`, environmentId: staging, lines: [[t, pays]] } });
  assert.equal(plan.status, 201, plan.text);
  const pb = await api('/runs/batch', { method: 'POST', token: A.token, body: { savedBatch: plan.data.savedBatch.id } });
  const pr = await waitFor(async () => { const { rows } = await query('SELECT session_id, label FROM runs WHERE batch_id = $1', [pb.data.batchId]); return rows.length === 2 ? rows : null; });
  assert.deepEqual(pr.map(r => r.label), [null, null]);
  await query("UPDATE runs SET status = 'failed' WHERE batch_id = $1", [pb.data.batchId]);
  // An empty list, saved: runs once again.
  assert.deepEqual((await api(`/sessions/${t}/data`, { method: 'PUT', token: A.token, body: { entries: [] } })).data.entries, []);
  const once = await api(`/sessions/${t}/run`, { method: 'POST', token: A.token, body: { environmentId: envId, execution: 'local' } });
  assert.equal(once.data.perRow, undefined);
  await query("UPDATE runs SET status = 'failed' WHERE session_id = $1 AND status IN ('queued','running')", [t]);
});

test('copies of a group or a test, each with its own data: one group run per row, in the environments named', async () => {
  const staging = (await api('/environments', { token: A.token })).data.environments.find(e => e.name === 'Staging').id;
  const d = (await api('/datasets', { method: 'POST', token: A.token, body: { name: `EU shoppers ${stamp}`, columns: [{ name: 'USER' }] } })).data.dataset;
  const r1 = (await api(`/datasets/${d.id}/rows`, { method: 'POST', token: A.token, body: { identifier: 'de', values: { USER: 'hans' } } })).data.row;
  await api(`/datasets/${d.id}/rows`, { method: 'POST', token: A.token, body: { identifier: 'fr', values: { USER: 'anne' } } });
  const body = {
    name: `copies ${stamp}`, environmentId: envId, lines: [[pays, ships], [browses]], groupNames: ['Checkout', ''],
    groupCopies: [[{ name: 'EU', datasetId: d.id, rowIds: null, environmentIds: null, alsoPlain: true }, { name: 'Staging only', datasetId: d.id, rowIds: [r1.id], environmentIds: [staging] }], []],
    testCopies: { [browses]: [{ name: 'Admin', datasetId: d.id, rowIds: [r1.id], environmentIds: null, alsoPlain: true }] },
  };
  const dup = await api('/saved-batches', { method: 'POST', token: A.token, body: { ...body, groupCopies: [[body.groupCopies[0][0], { ...body.groupCopies[0][0] }], []] } });
  assert.equal(dup.data.code, 'COPY_NAME_TAKEN');
  const made = await api('/saved-batches', { method: 'POST', token: A.token, body });
  assert.equal(made.status, 201, made.text);
  assert.deepEqual(made.data.savedBatch.group_copies[0].map(c => c.name), ['EU', 'Staging only']);
  assert.deepEqual(made.data.savedBatch.test_copies[browses].map(c => c.name), ['Admin']);
  const started = await api('/runs/batch', { method: 'POST', token: A.token, body: { savedBatch: made.data.savedBatch.id } });
  assert.equal(started.status, 201, started.text);
  const runs = await waitFor(async () => { const { rows } = await query('SELECT s.title, r.label, r.group_key, r.group_pos, r.dataset_row_id FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.batch_id = $1', [started.data.batchId]); return rows.length === 8 && rows.filter(r => r.group_key).length === 6 ? rows : null; });
  const of = (title) => runs.filter(r => r.title === title).map(r => r.label || '').sort();
  assert.deepEqual(of('Pays for it'), ['', 'EU · de', 'EU · fr'], 'the group, and its copy once per row; the Staging copy not in Shop');
  assert.deepEqual(of('Ships it'), ['', 'EU · de', 'EU · fr']);
  assert.deepEqual(of('Browses'), ['', 'Admin · de']);
  assert.equal(new Set(runs.filter(r => r.group_key).map(r => r.group_key)).size, 3, 'each row of a copy is a group of its own');
  for (const k of new Set(runs.filter(r => r.group_key).map(r => r.group_key))) assert.deepEqual(runs.filter(r => r.group_key === k).map(r => r.group_pos).sort(), [0, 1]);
  assert.ok(runs.filter(r => r.label).every(r => r.dataset_row_id), 'a copy\'s runs carry its row');
  // Removing the group's first test keeps its copies with it (they follow the group).
  const upd = await api(`/saved-batches/${made.data.savedBatch.id}`, { method: 'PUT', token: A.token, body: { lines: [[ships], [browses]], groupNames: ['Checkout', ''] } });
  assert.equal(upd.status, 200, upd.text);
  assert.deepEqual(upd.data.savedBatch.group_copies[0].map(c => c.name), ['EU', 'Staging only']);
  await query("UPDATE runs SET status = 'failed' WHERE batch_id = $1", [started.data.batchId]);
});

test('the batch page shows each group in order; "Run this group again" runs that group or that copy row alone; too many runs are refused', async () => {
  const d = (await api('/datasets', { method: 'POST', token: A.token, body: { name: `Again ${stamp}`, columns: [{ name: 'USER' }] } })).data.dataset;
  const row = (await api(`/datasets/${d.id}/rows`, { method: 'POST', token: A.token, body: { identifier: 'x1', values: { USER: 'x' } } })).data.row;
  await api(`/datasets/${d.id}/rows`, { method: 'POST', token: A.token, body: { identifier: 'x2', values: { USER: 'y' } } });
  const made = (await api('/saved-batches', { method: 'POST', token: A.token, body: { name: `again ${stamp}`, environmentId: envId, lines: [[pays, ships], [browses]], groupNames: ['Pay and ship', ''], groupCopies: [[{ name: 'Rows', datasetId: d.id, rowIds: null, environmentIds: null, alsoPlain: true }], []] } })).data.savedBatch;
  const first = await api('/runs/batch', { method: 'POST', token: A.token, body: { savedBatch: made.id } });
  await waitFor(async () => (await query('SELECT COUNT(*)::int AS n FROM runs WHERE batch_id = $1 AND group_ref IS NOT NULL AND group_key IS NOT NULL', [first.data.batchId])).rows[0].n === 6);
  const page = (await api(`/runs/batch/${first.data.batchId}`, { token: A.token })).data;
  const grouped = page.runs.filter(r => r.group_key);
  assert.equal(new Set(grouped.map(r => r.group_key)).size, 3);
  const copyRun = grouped.find(r => r.label === 'Rows · x1');
  assert.deepEqual(copyRun.group_ref, { name: 'Pay and ship', copy: 'Rows', rowId: row.id, row: 'x1' });
  // Still running: refused.
  assert.equal((await api(`/runs/batch/${first.data.batchId}/rerun-group`, { method: 'POST', token: A.token, body: { group: copyRun.group_key } })).data.code, 'GROUP_RUNNING');
  await query("UPDATE runs SET status = 'failed' WHERE batch_id = $1", [first.data.batchId]);
  // That copy row alone.
  const again = await api(`/runs/batch/${first.data.batchId}/rerun-group`, { method: 'POST', token: A.token, body: { group: copyRun.group_key } });
  assert.equal(again.status, 201, again.text);
  const ar = await waitFor(async () => { const { rows } = await query('SELECT s.title, r.label FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.batch_id = $1', [again.data.batchId]); return rows.length === 2 ? rows : null; });
  assert.deepEqual(ar.map(r => `${r.title}|${r.label}`).sort(), ['Pays for it|Rows · x1', 'Ships it|Rows · x1']);
  // The group itself alone.
  const own = grouped.find(r => !r.label);
  const g = await api(`/runs/batch/${first.data.batchId}/rerun-group`, { method: 'POST', token: A.token, body: { group: own.group_key } });
  const gr = await waitFor(async () => { const { rows } = await query('SELECT label FROM runs WHERE batch_id = $1', [g.data.batchId]); return rows.length === 2 ? rows : null; });
  assert.deepEqual(gr.map(r => r.label), [null, null]);
  // A group renamed since: said.
  await api(`/saved-batches/${made.id}`, { method: 'PUT', token: A.token, body: { groupNames: ['Renamed', ''] } });
  assert.equal((await api(`/runs/batch/${first.data.batchId}/rerun-group`, { method: 'POST', token: A.token, body: { group: own.group_key } })).data.code, 'GROUP_GONE');
  // Too many runs: copies of a big dataset are counted before anything starts.
  const big = (await api('/datasets', { method: 'POST', token: A.token, body: { name: `Big ${stamp}`, columns: [{ name: 'N' }] } })).data.dataset;
  await query(`INSERT INTO dataset_rows (dataset_id, identifier, extra_data) SELECT $1, 'r' || g, '{}'::jsonb FROM generate_series(1, 190) g`, [big.id]);
  await api(`/saved-batches/${made.id}`, { method: 'PUT', token: A.token, body: { groupCopies: [['Big', 'Big 2', 'Big 3'].map(name => ({ name, datasetId: big.id, rowIds: null, environmentIds: null })), []] } });
  const tooMany = await api('/runs/batch', { method: 'POST', token: A.token, body: { savedBatch: made.id } });
  assert.equal(tooMany.data.code, 'TOO_MANY_RUNS', tooMany.text);
  await query("UPDATE runs SET status = 'failed' WHERE batch_id = ANY($1::uuid[])", [[again.data.batchId, g.data.batchId]]);
});

test('a group\'s next test its computer can never take is skipped, said; a group test is not tried again', async () => {
  const made = (await api('/saved-batches', { method: 'POST', token: A.token, body: { name: `pinned ${stamp}`, environmentId: envId, lines: [[pays, ships]], groupNames: ['Pinned'] } })).data.savedBatch;
  const b = await api('/runs/batch', { method: 'POST', token: A.token, body: { savedBatch: made.id } });
  const runs = await waitFor(async () => { const { rows } = await query('SELECT r.id, s.title FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.batch_id = $1 AND r.group_key IS NOT NULL', [b.data.batchId]); return rows.length === 2 && (await Promise.all(rows.map(r => jobOf(r.id)))).every(Boolean) ? rows : null; });
  const by = Object.fromEntries(runs.map(r => [r.title, r]));
  const first = await jobs.leaseNext({ id: A.pcId, org_id: (await query('SELECT org_id FROM workers WHERE id = $1', [A.pcId])).rows[0].org_id }, { runId: by['Pays for it'].id });
  assert.ok(first, 'the first test is leased');
  // Retries: refused for a group test.
  await query('UPDATE jobs SET retries = 2 WHERE id = $1', [first.id]);
  assert.equal(await jobs.retryRun(first.id, A.pcId, first.attempts, { why: 'test' }), null);
  await query("UPDATE jobs SET status = 'completed' WHERE id = $1", [first.id]);
  await query("UPDATE runs SET status = 'completed' WHERE id = $1", [by['Pays for it'].id]);
  const order = await import('../services/runOrderService.js');
  await order.settleAfter(by['Pays for it'].id).catch(() => {});
  await waitFor(async () => (await query('SELECT status FROM jobs WHERE run_id = $1', [by['Ships it'].id])).rows[0]?.status === 'queued');
  // One its computer can take is left alone, whichever kind of computer it is.
  for (const kind of ['local', 'desktop']) {
    await query('UPDATE workers SET kind = $2, version = $3, last_seen_at = NOW() WHERE id = $1', [A.pcId, kind, '1.1.44']);
    await jobs.skipGroupsOfGoneComputers();
    assert.equal((await query('SELECT status FROM runs WHERE id = $1', [by['Ships it'].id])).rows[0].status, 'queued', kind);
  }
  // The next test needs an app newer than the computer has: it can never be taken there.
  await query(`UPDATE jobs SET payload = jsonb_set(payload, '{minApp}', '"9.9.9"'), kind_required = 'local' WHERE run_id = $1`, [by['Ships it'].id]);
  // Another computer of the workspace that is new enough exists: NEW_ENOUGH lets only it take the job.
  const other = (await api('/workers/register', { method: 'POST', token: A.key, body: { name: `New-${stamp}`, kind: 'desktop', hostname: 'n', version: '9.9.9', capabilities: { engines: ['chromium'] } } })).data.worker;
  await query("UPDATE workers SET kind = 'desktop', version = '1.1.44' WHERE id = $1", [A.pcId]);
  await query('UPDATE workers SET last_seen_at = NOW() WHERE id = ANY($1::uuid[])', [[A.pcId, other.id]]);
  await jobs.skipGroupsOfGoneComputers();
  const { rows: [s] } = await query('SELECT status, failure_reason FROM runs WHERE id = $1', [by['Ships it'].id]);
  assert.equal(s.status, 'skipped');
  assert.match(s.failure_reason, /cannot run this test/);
  await query("UPDATE workers SET kind = 'local' WHERE id = $1", [A.pcId]);
  await query('DELETE FROM workers WHERE id = $1', [other.id]);
});

test('a plan for every test of a project, and for a story; a batch of that selection runs by it; how it runs is the plan\'s own', async () => {
  const C = await workspace('omega');
  const one = await newTest(C, 'One', [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#a'] })]);
  const two = await newTest(C, 'Two', [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#b'] })]);
  const three = await newTest(C, 'Three', [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#c'] })]);
  for (const id of [one, two]) await query(`UPDATE sessions SET meta = jsonb_set(COALESCE(meta, '{}'::jsonb), '{stories}', '["SHOP-1"]'::jsonb) WHERE id = $1`, [id]);

  // Every test of the project: two in a group, the third on its own; a phone for all of them.
  const made = await api('/saved-batches', { method: 'POST', token: C.token, body: { scope: { kind: 'all' }, projectIds: [C.projectId], lines: [[one, two]], groupNames: ['Pair'], device: 'pixel-7' } });
  assert.equal(made.status, 201, made.text);
  const plan = made.data.savedBatch;
  assert.equal(plan.selection.kind, 'all');
  assert.equal(plan.name, 'All tests of omega');
  assert.deepEqual(plan.project_names, ['omega']);
  assert.deepEqual(plan.loose.map(t => t.title), ['Three']);
  assert.equal(plan.device, 'pixel-7');
  const twice = await api('/saved-batches', { method: 'POST', token: C.token, body: { scope: { kind: 'all' }, projectIds: [C.projectId] } });
  assert.equal(twice.status, 409, twice.text); assert.equal(twice.data.code, 'SELECTION_TAKEN');
  assert.equal((await api('/saved-batches', { method: 'POST', token: C.token, body: { scope: { kind: 'all' }, device: 'no-such-device' } })).status, 400);

  // "Run all tests of the project" from a pipeline runs by the plan, on the plan's device.
  const ran = await api('/runs/batch', { method: 'POST', token: C.token, body: { all: true, projectIds: [C.projectId], asRecorded: true } });
  assert.equal(ran.status, 201, ran.text);
  assert.equal(ran.data.savedBatch?.id, plan.id, 'the selection\'s plan is used');
  const runs = (await api(`/runs/batch/${ran.data.batchId}`, { token: C.token })).data.runs;
  assert.equal(runs.length, 3, JSON.stringify({ ran: ran.data, runs: runs.map(r => [r.session_title, r.status, r.group_ref]) }));
  assert.equal(runs.filter(r => r.group_ref?.name === 'Pair').length, 2);
  assert.ok(runs.every(r => r.device_profile === 'pixel-7'), 'the plan\'s device');
  // A device named for this run wins over the plan's.
  const named = await api('/runs/batch', { method: 'POST', token: C.token, body: { savedBatch: plan.id, device: 'desktop' } });
  assert.ok((await api(`/runs/batch/${named.data.batchId}`, { token: C.token })).data.runs.every(r => r.device_profile === 'desktop'));

  // A story's plan: the tests linked to it now.
  const story = await api('/saved-batches', { method: 'POST', token: C.token, body: { scope: { kind: 'story', story: 'SHOP-1' } } });
  assert.equal(story.status, 201, story.text);
  assert.equal(story.data.savedBatch.selection.story, 'SHOP-1');
  assert.deepEqual(story.data.savedBatch.loose.map(t => t.title).sort(), ['One', 'Two']);
  const byStory = await api('/runs/batch', { method: 'POST', token: C.token, body: { story: 'SHOP-1', asRecorded: true } });
  assert.equal(byStory.data.savedBatch?.id, story.data.savedBatch.id);
  // A test that is no longer linked leaves the plan.
  await query(`UPDATE sessions SET meta = meta - 'stories' WHERE id = $1`, [two]);
  assert.deepEqual((await api(`/saved-batches/${story.data.savedBatch.id}`, { token: C.token })).data.savedBatch.loose.map(t => t.title), ['One']);

  // A group runs once in each browser, in a browser of its own.
  const phone = await api(`/saved-batches/${plan.id}`, { method: 'PUT', token: C.token, body: { engines: ['chromium', 'firefox'] } });
  assert.equal(phone.status, 400, 'a phone cannot be emulated in Firefox'); assert.match(phone.data.error, /Chromium/);
  const set = await api(`/saved-batches/${plan.id}`, { method: 'PUT', token: C.token, body: { device: null, engines: ['chromium', 'firefox'], aiAnalysis: true } });
  assert.equal(set.status, 200, set.text);
  assert.deepEqual(set.data.savedBatch.engines, ['chromium', 'firefox']);
  assert.equal(set.data.savedBatch.device, null); assert.equal(set.data.savedBatch.ai_analysis, true);
  const both = await api('/runs/batch', { method: 'POST', token: C.token, body: { savedBatch: plan.id } });
  assert.equal(both.status, 201, both.text);
  const all = (await api(`/runs/batch/${both.data.batchId}`, { token: C.token })).data;
  assert.equal(all.runs.length, 6, 'three tests, twice');
  assert.equal(all.batch.ai_analysis, true);
  const grouped = all.runs.filter(r => r.group_ref);
  assert.deepEqual(grouped.map(r => r.group_ref.engine).sort(), ['chromium', 'chromium', 'firefox', 'firefox']);
  assert.ok(grouped.every(r => r.grid?.engine === r.group_ref.engine));
  // "Run this group again" runs it in the browser it ran in.
  await query("UPDATE jobs SET status = 'cancelled' WHERE run_id = ANY($1::uuid[])", [all.runs.map(r => r.id)]);
  await query("UPDATE runs SET status = 'failed' WHERE id = ANY($1::uuid[])", [all.runs.map(r => r.id)]);
  const key = (await query(`SELECT group_key FROM runs WHERE batch_id = $1 AND group_ref->>'engine' = 'firefox' AND group_key IS NOT NULL LIMIT 1`, [both.data.batchId])).rows[0]?.group_key
    || `${both.data.batchId}:0:e1`;
  await query(`UPDATE runs SET group_key = $2 WHERE batch_id = $1 AND group_ref->>'engine' = 'firefox'`, [both.data.batchId, key]);
  const again = await api(`/runs/batch/${both.data.batchId}/rerun-group`, { method: 'POST', token: C.token, body: { group: key } });
  assert.equal(again.status, 201, again.text);
  const re = (await api(`/runs/batch/${again.data.batchId}`, { token: C.token })).data.runs;
  assert.equal(re.length, 2); assert.ok(re.every(r => r.grid?.engine === 'firefox'));
});

test('BrowserStack browsers in a plan: each test and group once in each, driven by the cloud, within the account\'s parallels, and again in the browser it ran in', async () => {
  const G = await workspace('grid');
  const orgId = (await query('SELECT org_id FROM projects WHERE id = $1', [G.projectId])).rows[0].org_id;
  const one = await newTest(G, 'First', [step(1, 'navigate')]), two = await newTest(G, 'Second', [step(1, 'navigate')]), alone = await newTest(G, 'Alone', [step(1, 'navigate')]);
  const plan = (await api('/saved-batches', { method: 'POST', token: G.token, body: { name: `Grid ${stamp}`, lines: [[one, two], [alone]], groupNames: ['Pair', null] } })).data.savedBatch;
  const set = (engines, extra = {}) => api(`/saved-batches/${plan.id}`, { method: 'PUT', token: G.token, body: { engines, ...extra } });
  assert.match((await set(['netscape'])).data.error, /Unknown browser "netscape"/);
  assert.equal((await set(['chromium', 'webkit-mac'], { device: 'pixel-7' })).status, 400, 'a phone cannot be emulated in WebKit there either');
  const saved = await set(['chromium', 'edge-win11']);
  assert.equal(saved.status, 200, saved.text); assert.deepEqual(saved.data.savedBatch.engines, ['chromium', 'edge-win11']);

  // No account connected: nothing starts, and it says why.
  const start = () => api('/runs/batch', { method: 'POST', token: G.token, body: { savedBatch: plan.id } });
  const none = await start();
  assert.equal(none.status, 409, none.text); assert.equal(none.data.code, 'GRID_NOT_CONFIGURED'); assert.match(none.data.error, /Settings/);
  const { encrypt } = await import('../lib/crypto.js');
  await query('UPDATE organizations SET settings = COALESCE(settings, \'{}\'::jsonb) || $2::jsonb WHERE id = $1', [orgId, JSON.stringify({ browserstack_username: 'their-name', browserstack_access_key_enc: encrypt('their-key'), browserstack_plan: { parallelsMax: 1 } })]);

  const ran = await start();
  assert.equal(ran.status, 201, ran.text);
  const jobsOf = async (batchId) => (await query(`SELECT j.id, j.status, j.kind_required, j.payload, j.pinned_worker_id, r.id AS run_id, r.grid, r.group_ref, r.group_pos, s.title FROM jobs j JOIN runs r ON r.id = j.run_id JOIN sessions s ON s.id = r.session_id WHERE r.batch_id = $1 ORDER BY r.group_pos NULLS LAST`, [batchId])).rows;
  let all = [];
  for (let i = 0; i < 50 && all.length < 6; i++) { all = await jobsOf(ran.data.batchId); if (all.length < 6) await new Promise(r => setTimeout(r, 100)); }
  assert.equal(all.length, 6, 'three tests, twice');
  const edge = all.filter(j => j.grid.provider === 'browserstack');
  assert.equal(edge.length, 3);
  assert.ok(edge.every(j => j.kind_required === 'hosted' && j.payload.grid.accessKey === 'their-key' && !j.payload.engine), 'the cloud drives them: the key reaches no computer');
  assert.ok(all.filter(j => j.grid.provider === 'local').every(j => !j.payload.grid && j.kind_required !== 'hosted'));
  assert.ok(!(await api(`/runs/batch/${ran.data.batchId}`, { token: G.token })).text.includes('their-key'));
  const pair = edge.filter(j => j.group_ref).sort((a, b) => a.group_pos - b.group_pos), single = edge.find(j => !j.group_ref);
  assert.deepEqual(pair.map(j => [j.title, j.group_ref.engine, j.payload.keep.pos]), [['First', 'edge-win11', 0], ['Second', 'edge-win11', 1]]);

  // One parallel: a begun group keeps it between its tests, and never waits for itself.
  const { rows: [cloud] } = await query("INSERT INTO workers (name, kind, last_seen_at, org_id) VALUES ($1, 'hosted', NOW(), NULL) RETURNING *", [`cloud-${stamp}`]);
  const take = (j) => jobs.leaseNext(cloud, { runId: j.run_id });
  try {
    assert.ok(await take(pair[0]));
    assert.equal(await take(single), null, 'the one parallel is in use');
    // Its cloud machine lost the first test: it can be taken again although the group's next test is held for that machine.
    await query("UPDATE jobs SET status = 'queued' WHERE id = $1", [pair[0].id]);
    assert.ok(await take(pair[0]), 'the group does not wait for its own session');
    await query("UPDATE jobs SET status = 'done' WHERE id = $1", [pair[0].id]).catch(() => query("UPDATE jobs SET status = 'completed' WHERE id = $1", [pair[0].id]));
    await query("UPDATE jobs SET status = 'queued' WHERE id = $1", [pair[1].id]);
    assert.equal(await take(single), null, 'between two tests of the group its session is still open');
    assert.ok(await take(pair[1]));
    await query("UPDATE jobs SET status = 'cancelled' WHERE id = $1", [pair[1].id]);
    assert.ok(await take(single));
  } finally { await query("UPDATE jobs SET status = 'cancelled' WHERE run_id = ANY($1::uuid[])", [all.map(j => j.run_id)]); await query('UPDATE runs SET worker_id = NULL WHERE worker_id = $1', [cloud.id]); await query('UPDATE jobs SET worker_id = NULL, pinned_worker_id = NULL WHERE worker_id = $1 OR pinned_worker_id = $1', [cloud.id]); await query('DELETE FROM workers WHERE id = $1', [cloud.id]); }

  // The list names both; the group and the whole batch run again where they ran.
  await query("UPDATE runs SET status = 'failed' WHERE batch_id = $1", [ran.data.batchId]);
  await query("UPDATE run_batches SET status = 'failed', completed_at = NOW() WHERE id = $1", [ran.data.batchId]);
  const listed = (await api('/runs/batches', { token: G.token })).data.batches?.find(b => b.id === ran.data.batchId);
  if (listed) assert.deepEqual(listed.browsers, ['chromium', 'edge-win11']);
  const key = (await query('SELECT group_key FROM runs WHERE id = $1', [pair[0].run_id])).rows[0].group_key;
  const again = await api(`/runs/batch/${ran.data.batchId}/rerun-group`, { method: 'POST', token: G.token, body: { group: key } });
  assert.equal(again.status, 201, again.text);
  const re = (await api(`/runs/batch/${again.data.batchId}`, { token: G.token })).data.runs;
  assert.equal(re.length, 2); assert.ok(re.every(r => r.grid.id === 'edge-win11'));
  const whole = await api(`/runs/batch/${ran.data.batchId}/rerun-failed`, { method: 'POST', token: G.token, body: {} });
  assert.equal(whole.status, 201, whole.text);
  assert.equal((await api(`/runs/batch/${whole.data.batchId}`, { token: G.token })).data.runs.filter(r => r.grid.id === 'edge-win11').length, 3);
});

test('a tag by project: the smoke tests of one project are a plan of their own, beside the tag\'s plan for every project', async () => {
  const D = await workspace('sigma');
  const second = (await api('/projects', { method: 'POST', token: D.token, body: { name: 'Second' } })).data.project.id;
  const a1 = await newTest(D, 'A one', [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#a'] })]);
  const a2 = await newTest(D, 'A two', [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#b'] })]);
  const b1 = await newTest({ ...D, projectId: second }, 'B one', [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#c'] })]);
  for (const id of [a1, a2, b1]) await query("UPDATE sessions SET tags = ARRAY['smoke'] WHERE id = $1", [id]);

  const mine = await api('/saved-batches', { method: 'POST', token: D.token, body: { tag: 'smoke', projectIds: [D.projectId], lines: [[a2, a1]], groupNames: ['Pair'] } });
  assert.equal(mine.status, 201, mine.text);
  assert.equal(mine.data.savedBatch.name, 'smoke · sigma');
  assert.deepEqual(mine.data.savedBatch.project_names, ['sigma']);
  assert.deepEqual(mine.data.savedBatch.loose, [], 'the other project\'s smoke test is not this plan\'s');
  assert.equal((await api('/saved-batches', { method: 'POST', token: D.token, body: { tag: 'smoke', projectIds: [D.projectId] } })).data.code, 'TAG_TAKEN');
  // A test of another project cannot be put in its group.
  const whole = await api('/saved-batches', { method: 'POST', token: D.token, body: { tag: 'smoke' } });
  assert.equal(whole.status, 201, whole.text);
  assert.equal(whole.data.savedBatch.name, 'smoke');
  assert.equal(whole.data.savedBatch.loose.length, 3);

  // A batch of the tag for that project runs by the project's plan; for every project, by the tag's own.
  const one = await api('/runs/batch', { method: 'POST', token: D.token, body: { tag: 'smoke', projectIds: [D.projectId], asRecorded: true } });
  assert.equal(one.status, 201, one.text); assert.equal(one.data.savedBatch?.id, mine.data.savedBatch.id);
  const runs = (await api(`/runs/batch/${one.data.batchId}`, { token: D.token })).data.runs;
  assert.deepEqual(runs.map(r => r.session_title).sort(), ['A one', 'A two']); assert.ok(runs.every(r => r.group_ref?.name === 'Pair'));
  const every = await api('/runs/batch', { method: 'POST', token: D.token, body: { tag: 'smoke', asRecorded: true } });
  assert.equal(every.data.savedBatch?.id, whole.data.savedBatch.id); assert.equal(every.data.queued.length, 3);
  // The other project has no plan of its own: the tag's plan for every project serves it, with that project's tests.
  const other = await api('/runs/batch', { method: 'POST', token: D.token, body: { tag: 'smoke', projectIds: [second], asRecorded: true } });
  assert.equal(other.data.savedBatch?.id, whole.data.savedBatch.id); assert.deepEqual(other.data.queued, [b1]);
  // The projects of a plan can be changed; not onto a selection another plan has.
  const clash = await api(`/saved-batches/${whole.data.savedBatch.id}`, { method: 'PUT', token: D.token, body: { projectIds: [D.projectId] } });
  assert.equal(clash.status, 409, clash.text);
  const moved = await api(`/saved-batches/${whole.data.savedBatch.id}`, { method: 'PUT', token: D.token, body: { projectIds: [second] } });
  assert.equal(moved.status, 200, moved.text); assert.deepEqual(moved.data.savedBatch.loose.map(t => t.title), ['B one']);
});

// Owner 2026-12-16: "create copies for current plan for other env's as tabs and let that be edited".
test('a tab per environment: the plan\'s groups, with data and settings of its own; a run in that environment uses it', async () => {
  const staging = (await api('/environments', { token: A.token })).data.environments.find(e => e.name === 'Staging').id;
  const uat = (await api('/environments', { method: 'POST', token: A.token, body: { name: `UAT ${stamp}` } })).data.environment.id;
  const dataset = async (name, rows) => {
    const res = await api('/datasets', { method: 'POST', token: A.token, body: { name: `${name} ${stamp}`, columns: [{ name: 'USER' }] } });
    assert.equal(res.status, 201, res.text);
    const d = res.data.dataset;
    for (const r of rows) await api(`/datasets/${d.id}/rows`, { method: 'POST', token: A.token, body: { identifier: r, values: { USER: r } } });
    return d.id;
  };
  const shopUsers = await dataset('Shop tab users', ['a', 'b']), uatUsers = await dataset('UAT tab users', ['x', 'y', 'z']);
  const copy = (name, datasetId, environmentIds = null) => ({ name, datasetId, rowIds: null, environmentIds });
  const main = (await api('/saved-batches', { method: 'POST', token: A.token, body: {
    name: `tabs ${stamp}`, environmentId: envId, lines: [[pays, ships], [browses]], groupNames: ['Checkout', ''], leftOut: { [pays]: [paysNavigate] },
    groupCopies: [[copy('Users', shopUsers), copy('Only UAT', uatUsers, [uat]), copy('Only Staging', uatUsers, [staging])], []],
  } })).data.savedBatch;
  assert.deepEqual(main.tabs.map(t => [t.main, t.environment_name]), [[true, 'Shop']]);

  const made = await api(`/saved-batches/${main.id}/environments`, { method: 'POST', token: A.token, body: { environmentId: uat } });
  assert.equal(made.status, 201, made.text);
  const tab = made.data.savedBatch;
  assert.equal(tab.parent_id, main.id);
  assert.equal(tab.name, main.name);
  assert.deepEqual(tab.lines, main.lines);
  assert.deepEqual(tab.left_out, main.left_out);
  assert.deepEqual(tab.group_copies[0].map(c => [c.name, c.environmentIds]), [['Users', null], ['Only UAT', null]], 'data only for another environment stays out');
  assert.deepEqual(tab.tabs.map(t => t.environment_name), ['Shop', `UAT ${stamp}`]);
  for (const id of [main.id, tab.id]) assert.equal((await api(`/saved-batches/${id}/environments`, { method: 'POST', token: A.token, body: { environmentId: uat } })).data.code, 'ENVIRONMENT_HAS_TAB');
  assert.equal((await api(`/saved-batches/${main.id}`, { method: 'PUT', token: A.token, body: { environmentId: uat } })).data.code, 'ENVIRONMENT_HAS_TAB');
  assert.equal((await api(`/saved-batches/${tab.id}`, { method: 'PUT', token: A.token, body: { environmentId: null } })).status, 400);
  const B = await workspace('tabs-other');
  assert.equal((await api(`/saved-batches/${main.id}/environments`, { method: 'POST', token: B.token, body: { environmentId: uat } })).status, 404, 'not from another workspace');
  const theirs = (await api('/environments', { method: 'POST', token: B.token, body: { name: 'Theirs' } })).data.environment.id;
  assert.equal((await api(`/saved-batches/${main.id}/environments`, { method: 'POST', token: A.token, body: { environmentId: theirs } })).status, 404, 'not for another workspace\'s environment');

  // The groups and the name are the plan's, changed in any tab; data and left-out steps are the tab's own.
  const put = await api(`/saved-batches/${tab.id}`, { method: 'PUT', token: A.token, body: { name: `tabs renamed ${stamp}`, lines: [[ships, pays], [browses]], groupNames: ['Checkout', ''], leftOut: {}, groupCopies: [[copy('Users', uatUsers, [staging])], []] } });
  assert.equal(put.status, 200, put.text);
  assert.equal(put.data.savedBatch.group_copies[0][0].environmentIds, null, 'a tab\'s data is for its environment');
  const mainNow = (await api(`/saved-batches/${main.id}`, { token: A.token })).data.savedBatch;
  assert.equal(mainNow.name, `tabs renamed ${stamp}`);
  assert.deepEqual(mainNow.lines, [[ships, pays], [browses]]);
  assert.deepEqual(mainNow.group_copies, main.group_copies);
  assert.deepEqual(mainNow.left_out, main.left_out);
  const listed = (await api('/saved-batches', { token: A.token })).data.savedBatches;
  assert.ok(listed.some(p => p.id === main.id) && !listed.some(p => p.id === tab.id), 'the list shows the plan once');

  const runsOf = async (body) => {
    const started = await api('/runs/batch', { method: 'POST', token: A.token, body });
    assert.equal(started.status, 201, started.text);
    // The runs are sent out after the answer: read once each has its place in its group.
    const rows = await waitFor(async () => { const r = (await query('SELECT s.title, r.label, r.group_key, r.group_pos FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.batch_id = $1 ORDER BY r.group_key, r.group_pos', [started.data.batchId])).rows; return r.filter(x => x.title !== 'Browses').every(x => x.group_key) ? r : null; });
    await query("UPDATE runs SET status = 'failed' WHERE batch_id = $1", [started.data.batchId]);
    await query("UPDATE run_batches SET status = 'failed' WHERE id = $1", [started.data.batchId]);
    return { id: started.data.batchId, labels: rows.filter(r => r.title === 'Ships it').map(r => r.label || '').sort(), firstIs: rows.find(r => r.group_pos === 0).title, titles: [...new Set(rows.map(r => r.title))].sort(), env: started.data.environmentName };
  };
  const uatRun = { labels: ['Users · x', 'Users · y', 'Users · z'], firstIs: 'Ships it', titles: ['Browses', 'Pays for it', 'Ships it'], env: `UAT ${stamp}` };
  const byName = await runsOf({ savedBatch: `tabs renamed ${stamp}`, environmentName: `UAT ${stamp}` });
  const { id: uatBatch, ...seen } = byName;
  assert.deepEqual(seen, uatRun, 'CI names the plan and the environment: its tab runs');
  assert.deepEqual((({ id, ...r }) => r)(await runsOf({ savedBatch: tab.id })), uatRun, 'the tab itself, started on its page');
  const shop = await runsOf({ savedBatch: `tabs renamed ${stamp}` });
  assert.deepEqual([shop.labels, shop.firstIs, shop.env], [['Users · a', 'Users · b'], 'Ships it', 'Shop']);
  const st = await runsOf({ savedBatch: tab.id, environmentName: 'Staging' });
  assert.deepEqual([st.labels, st.env], [['Only Staging · x', 'Only Staging · y', 'Only Staging · z', 'Users · a', 'Users · b'], 'Staging'], 'an environment without a tab runs by the main plan');

  const again = await api(`/runs/batch/${uatBatch}/rerun-failed`, { method: 'POST', token: A.token, body: {} });
  if (again.status < 300) assert.equal((await query('SELECT saved_batch_id FROM run_batches WHERE id = $1', [again.data.batchId])).rows[0].saved_batch_id, tab.id, 'run again: the same tab');
  else assert.fail(again.text);

  // The environment goes: the tab keeps its work and says it needs another one.
  await api(`/environments/${uat}`, { method: 'DELETE', token: A.token });
  assert.equal((await api('/runs/batch', { method: 'POST', token: A.token, body: { savedBatch: tab.id } })).status, 409);
  assert.equal((await api(`/saved-batches/${tab.id}`, { method: 'PUT', token: A.token, body: { environmentId: staging } })).data.savedBatch.environment_name, 'Staging');
  // Removing the tab leaves the plan, and its earlier batches with the plan.
  assert.equal((await api(`/saved-batches/${tab.id}`, { method: 'DELETE', token: A.token })).status, 200);
  assert.equal((await query('SELECT saved_batch_id FROM run_batches WHERE id = $1', [uatBatch])).rows[0].saved_batch_id, main.id);
  assert.deepEqual((await api(`/saved-batches/${main.id}`, { token: A.token })).data.savedBatch.tabs.length, 1);
});

test('the groups are the same in every tab: changed in one, each tab keeps its own data and helper choices; a tab from before follows too', async () => {
  const G = await workspace('same-groups');
  const [a, b, c, d] = await Promise.all(['A', 'B', 'C', 'D'].map(t => newTest(G, t, [step(1, 'navigate')])));
  const env = (await api('/environments', { method: 'POST', token: G.token, body: { name: 'prod' } })).data.environment.id;
  const set = (await api('/datasets', { method: 'POST', token: G.token, body: { name: `Users ${stamp}`, columns: [{ name: 'USER' }] } })).data.dataset;
  const row = {}; for (const r of ['ann', 'ben']) row[r] = { datasetId: set.id, rowId: (await api(`/datasets/${set.id}/rows`, { method: 'POST', token: G.token, body: { identifier: r, values: { USER: r } } })).data.row.id };
  const read = async (id) => (await api(`/saved-batches/${id}`, { token: G.token })).data.savedBatch;
  const put = async (id, body) => { const r = await api(`/saved-batches/${id}`, { method: 'PUT', token: G.token, body }); assert.equal(r.status, 200, r.text); return r.data.savedBatch; };
  const main = (await api('/saved-batches', { method: 'POST', token: G.token, body: { name: 'Same groups', lines: [[a, b], [c]], groupNames: ['One', ''] } })).data.savedBatch;
  const tab = (await api(`/saved-batches/${main.id}/environments`, { method: 'POST', token: G.token, body: { environmentId: env } })).data.savedBatch;
  const helper = a;   // any test's id: what is kept is the choice
  await put(tab.id, { groupHelpers: [{ [helper]: 'once' }, {}], groupRows: [[row.ann, null], [null]], groupCopies: [[{ name: 'One · users', datasetId: set.id, rowIds: [row.ben.rowId], environmentIds: null }], []] });
  assert.deepEqual([(await read(main.id)).group_helpers[0], (await read(main.id)).group_copies[0]], [{}, []], 'the first tab has none of it');
  // Changed as recorded: a test in the middle that is there already, one more, another name.
  await put(main.id, { lines: [[a, a, b, d], [c]], groupNames: ['First', ''], from: [[[0, 0], null, [0, 1], null], [[1, 0]]] });
  const t = await read(tab.id);
  assert.deepEqual([t.lines, t.group_names], [[[a, a, b, d], [c]], ['First', '']]);
  assert.deepEqual([t.group_helpers[0], t.group_rows[0], t.group_copies[0].map(x => x.name)], [{ [helper]: 'once' }, [row.ann, null, null, null], ['First · users']]);
  // Changed in the tab: the first tab follows.
  await put(tab.id, { lines: [[d, a, b], [c]], groupNames: ['First', ''], groupRows: [[null, row.ann, null], [null]] });
  assert.deepEqual([(await read(main.id)).lines, (await read(main.id)).group_rows[0]], [[[d, a, b], [c]], [null, null, null]]);
  // A page that still shows the groups from before cannot set data for a wrong one; two tabs changed at once do not lock each other.
  const stale = await api(`/saved-batches/${tab.id}`, { method: 'PUT', token: G.token, body: { groupHelpers: [{ [helper]: 'each' }, {}], seen: { lines: [[a, b], [c]], groupNames: ['One', ''] } } });
  assert.deepEqual([stale.status, stale.data.code], [409, 'GROUPS_CHANGED']);
  await put(tab.id, { groupHelpers: [{ [helper]: 'once' }, {}], seen: { lines: [[d, a, b], [c]], groupNames: ['First', ''] } });
  for (let i = 0; i < 12; i++) {
    const both = await Promise.all([main.id, tab.id].map((id, k) => api(`/saved-batches/${id}`, { method: 'PUT', token: G.token, body: { lines: k ? [[d, a, b], [c]] : [[a, b, d], [c]], groupNames: ['First', ''] } })));
    assert.ok(both.every(r => r.status === 200 || r.data.code === 'GROUPS_CHANGED'), both.map(r => r.text).join(' '));
    assert.deepEqual((await read(main.id)).lines, (await read(tab.id)).lines);
  }
  await put(main.id, { lines: [[d, a, b], [c]], groupNames: ['First', ''] });
  // An older tab whose groups went their own way: the plan's groups, with its settings.
  await query('UPDATE saved_batches SET lines = $2, group_names = $3, group_rows = $4 WHERE id = $1', [tab.id, JSON.stringify([[a, b]]), JSON.stringify(['First']), JSON.stringify([[null, row.ben]])]);
  const old = await read(tab.id);
  assert.deepEqual([old.lines, old.group_rows, old.group_helpers[0]], [[[d, a, b], [c]], [[null, null, row.ben], [null]], { [helper]: 'once' }]);
  const started = await api('/runs/batch', { method: 'POST', token: G.token, body: { savedBatch: tab.id } });
  assert.equal(started.status, 201, started.text);
  const runs = await waitFor(async () => { const r = (await query('SELECT s.title, r.label FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.batch_id = $1 AND r.group_key IS NOT NULL ORDER BY r.group_pos', [started.data.batchId])).rows; return r.length === 3 ? r : null; });
  assert.deepEqual(runs.map(r => r.title), ['D', 'A', 'B']);
  assert.match(runs[2].label, /ben$/);
  await query("UPDATE runs SET status = 'failed' WHERE batch_id = $1", [started.data.batchId]);
});

test('a tag\'s plan with a tab: a tag batch in that environment runs by the tab, and tests that get the tag later join both', async () => {
  const staging = (await api('/environments', { token: A.token })).data.environments.find(e => e.name === 'Staging').id;
  const p = (await api('/saved-batches', { method: 'POST', token: A.token, body: { tag: 'sanity', environmentId: envId, lines: [] } })).data.savedBatch;
  const tab = (await api(`/saved-batches/${p.id}/environments`, { method: 'POST', token: A.token, body: { environmentId: staging } })).data.savedBatch;
  assert.equal(tab.tag, 'sanity');
  await query("UPDATE sessions SET tags = ARRAY['smoke', 'sanity'] WHERE id = $1", [browses]);
  for (const id of [p.id, tab.id]) assert.deepEqual((await api(`/saved-batches/${id}`, { token: A.token })).data.savedBatch.loose.map(t => t.title).sort(), ['Browses', 'Not smoke']);
  const started = await api('/runs/batch', { method: 'POST', token: A.token, body: { tag: 'sanity', environmentName: 'Staging' } });
  assert.equal(started.status, 201, started.text);
  assert.equal((await query('SELECT saved_batch_id FROM run_batches WHERE id = $1', [started.data.batchId])).rows[0].saved_batch_id, tab.id);
  await query("UPDATE runs SET status = 'failed' WHERE batch_id = $1", [started.data.batchId]);
  assert.equal((await api(`/saved-batches/${p.id}`, { method: 'DELETE', token: A.token })).status, 200);
  assert.equal((await api(`/saved-batches/${tab.id}`, { token: A.token })).status, 404, 'the plan goes with its tabs');
});

// Owner 2026-12-16 ("complete everything", after "should a group with a dataset run only its rows?"):
// with data, once per row and no extra run; a test that cannot be sent out keeps its place in its group.
test('a group with data runs its rows only; asked for, once without data too; a test whose value is missing is passed by', async () => {
  const D = await workspace('rows-only');
  const first = await newTest(D, 'First', [step(1, 'navigate')]);
  const city = await newTest(D, 'City', [step(1, 'navigate'), step(2, 'input', { locatorType: 'css', locatorValues: ['#q'], inputType: 'text', value: '{{CITY}}' })]);
  const last = await newTest(D, 'Last', [step(1, 'navigate')]);
  const d = (await api('/datasets', { method: 'POST', token: D.token, body: { name: 'Cities', columns: [{ name: 'CITY' }] } })).data.dataset;
  for (const c of ['Paris', 'Rome']) await api(`/datasets/${d.id}/rows`, { method: 'POST', token: D.token, body: { identifier: c, values: { CITY: c } } });
  const data = (extra = {}) => [[{ name: 'Cities', datasetId: d.id, rowIds: null, environmentIds: null, ...extra }]];
  const plan = (await api('/saved-batches', { method: 'POST', token: D.token, body: { name: 'City plan', lines: [[first, city, last]], groupNames: ['G'], groupCopies: data() } })).data.savedBatch;
  const start = async () => {
    const r = await api('/runs/batch', { method: 'POST', token: D.token, body: { savedBatch: plan.id } });
    assert.equal(r.status, 201, r.text);
    await waitFor(async () => !(await query("SELECT 1 FROM runs r WHERE r.batch_id = $1 AND r.status = 'queued' AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.run_id = r.id)", [r.data.batchId])).rows.length);
    return (await query('SELECT r.id, s.title, r.status, r.label, r.group_key, r.group_pos, r.handover_from, r.failure_reason, (SELECT j.status FROM jobs j WHERE j.run_id = r.id) AS job FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.batch_id = $1 ORDER BY r.label NULLS FIRST, r.group_pos', [r.data.batchId])).rows;
  };
  const rows = await start();
  assert.deepEqual(rows.map(r => [r.title, r.label]), [['First', 'Cities · Paris'], ['City', 'Cities · Paris'], ['Last', 'Cities · Paris'], ['First', 'Cities · Rome'], ['City', 'Cities · Rome'], ['Last', 'Cities · Rome']]);
  assert.ok(rows.every(r => r.status === 'queued'));

  const put = await api(`/saved-batches/${plan.id}`, { method: 'PUT', token: D.token, body: { groupCopies: data({ alsoPlain: true }) } });
  assert.equal(put.data.savedBatch.group_copies[0][0].alsoPlain, true);
  const both = await start();
  assert.equal(both.length, 9);
  const [a, b, c] = both;
  assert.deepEqual([a.title, b.title, c.title], ['First', 'City', 'Last']);
  assert.equal(b.status, 'failed'); assert.match(b.failure_reason, /CITY/);
  assert.deepEqual([b.group_key, b.group_pos], [a.group_key, 1], 'it stands in its group');
  assert.equal(c.status, 'queued'); assert.equal(c.job, 'waiting', 'the last one still waits for the first');
  assert.equal(c.handover_from, a.id, 'and goes on from the test before the one that could not run');

  // More than 200 rows: refused with the reason, for a plan, a batch and a single test; nothing is cut off.
  await query("INSERT INTO dataset_rows (dataset_id, identifier) SELECT $1, 'row ' || n FROM generate_series(1, 200) n", [d.id]);
  const over = await api('/runs/batch', { method: 'POST', token: D.token, body: { savedBatch: plan.id } });
  assert.equal(over.status, 400, over.text); assert.equal(over.data.code, 'TOO_MANY_ROWS'); assert.match(over.data.error, /202 rows; at most 200/);
  await api(`/sessions/${city}/data`, { method: 'PUT', token: D.token, body: { entries: [{ datasetId: d.id, rowIds: null, environmentIds: null }] } });
  const before = (await query('SELECT COUNT(*)::int AS n FROM run_batches WHERE org_id = (SELECT org_id FROM projects WHERE id = $1)', [D.projectId])).rows[0].n;
  const all = await api('/runs/batch', { method: 'POST', token: D.token, body: { all: true, asRecorded: true } });
  assert.equal(all.data.code, 'TOO_MANY_ROWS', all.text);
  assert.equal((await query('SELECT COUNT(*)::int AS n FROM run_batches WHERE org_id = (SELECT org_id FROM projects WHERE id = $1)', [D.projectId])).rows[0].n, before, 'no batch was made');
  assert.equal((await api(`/sessions/${city}/run`, { method: 'POST', token: D.token, body: {} })).data.code, 'TOO_MANY_ROWS');
});

test('inside a group a test can have a row of its own and stand twice; a copied group; a deleted row stops the start', async () => {
  const E = await workspace('own-rows');
  const fill = (k) => step(2, 'fill', { locatorType: 'css', locatorValues: ['#q'], inputType: 'text', value: `{{${k}}}` });
  const signIn = await newTest(E, 'Sign in', [step(1, 'navigate'), fill('USER')]);
  const search = await newTest(E, 'Search', [step(1, 'navigate'), fill('WORD')]);
  const loose = await newTest(E, 'Loose', [step(1, 'navigate')]);
  const dataset = async (name, column, values) => {
    const d = (await api('/datasets', { method: 'POST', token: E.token, body: { name, columns: [{ name: column }] } })).data.dataset;
    const rows = {};
    for (const v of values) rows[v] = (await api(`/datasets/${d.id}/rows`, { method: 'POST', token: E.token, body: { identifier: v, values: { [column]: v } } })).data.row.id;
    return { id: d.id, rows, at: (v) => ({ datasetId: d.id, rowId: rows[v] }) };
  };
  const users = await dataset('Users', 'USER', ['alice', 'bob']), words = await dataset('Words', 'WORD', ['shoes', 'hats', 'bags']);
  const start = async (id, body = {}) => {
    const r = await api('/runs/batch', { method: 'POST', token: E.token, body: { savedBatch: id, ...body } });
    assert.equal(r.status, 201, r.text);
    await waitFor(async () => !(await query("SELECT 1 FROM runs r WHERE r.batch_id = $1 AND r.status = 'queued' AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.run_id = r.id)", [r.data.batchId])).rows.length);
    const { rows } = await query(`SELECT r.id, s.title, r.status, r.label, r.group_key, r.group_pos, r.group_ref, r.handover_from, r.dataset_row_id FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.batch_id = $1 ORDER BY r.group_key, r.group_pos`, [r.data.batchId]);
    return { batchId: r.data.batchId, rows };
  };

  // Alice once, then Search with shoes and again with hats, in one browser.
  const body = { name: 'Own rows', lines: [[signIn, search, search], [loose]], groupNames: ['Shop', ''], groupRows: [[users.at('alice'), words.at('shoes'), words.at('hats')], [null]] };
  const made = await api('/saved-batches', { method: 'POST', token: E.token, body });
  assert.equal(made.status, 201, made.text);
  const plan = made.data.savedBatch;
  assert.deepEqual(plan.tests[0].map(t => `${t.title} ${t.row.dataset}: ${t.row.name}`), ['Sign in Users: alice', 'Search Words: shoes', 'Search Words: hats']);
  const one = await start(plan.id);
  const g = one.rows.filter(r => r.group_key);
  assert.deepEqual(g.map(r => [r.title, r.label, r.group_pos]), [['Sign in', 'Users: alice', 0], ['Search', 'Words: shoes', 1], ['Search', 'Words: hats', 2]]);
  assert.deepEqual(g.map(r => r.dataset_row_id), [users.rows.alice, words.rows.shoes, words.rows.hats]);
  assert.deepEqual([g[1].handover_from, g[2].handover_from], [g[0].id, g[1].id], 'each goes on from the one before, the same test too');
  assert.equal(g[2].group_ref.own, 'Words: hats');
  assert.ok(g.every(r => r.status === 'queued'), 'every value is there');
  assert.equal(one.rows.filter(r => !r.group_key).length, 1);

  // The group looped over users: the tests with a row of their own keep it, Sign in takes the group's.
  const looped = await api(`/saved-batches/${plan.id}`, { method: 'PUT', token: E.token, body: { groupRows: [[null, words.at('shoes'), words.at('hats')], [null]], groupCopies: [[{ name: 'Shop · Users', datasetId: users.id, rowIds: null, environmentIds: null }], []] } });
  assert.equal(looped.status, 200, looped.text);
  const two = (await start(plan.id)).rows.filter(r => r.group_key);
  assert.deepEqual(two.map(r => r.label), ['Shop · Users · alice', 'Shop · Users · alice · Words: shoes', 'Shop · Users · alice · Words: hats', 'Shop · Users · bob', 'Shop · Users · bob · Words: shoes', 'Shop · Users · bob · Words: hats']);
  assert.deepEqual(two.map(r => r.group_ref.row), ['alice', 'alice', 'alice', 'bob', 'bob', 'bob']);

  // "Run this group again": the one pass, with the same rows.
  const batchOf = (await query('SELECT batch_id FROM runs WHERE id = $1', [two[3].id])).rows[0].batch_id;
  await query("UPDATE runs SET status = 'completed' WHERE batch_id = $1", [batchOf]);
  const again = await api(`/runs/batch/${batchOf}/rerun-group`, { method: 'POST', token: E.token, body: { group: two[3].group_key } });
  assert.equal(again.status, 201, again.text);
  assert.deepEqual((await query('SELECT label FROM runs WHERE batch_id = $1 ORDER BY group_pos', [again.data.batchId])).rows.map(r => r.label), two.slice(3).map(r => r.label));

  // The order changed without saying the rows: each keeps its own. A tab takes them along.
  const moved = (await api(`/saved-batches/${plan.id}`, { method: 'PUT', token: E.token, body: { lines: [[search, signIn, search], [loose]], groupCopies: [[], []] } })).data.savedBatch;
  assert.deepEqual(moved.tests[0].map(t => t.row?.name ?? null), ['shoes', null, 'hats']);
  const env = (await api('/environments', { method: 'POST', token: E.token, body: { name: 'UAT' } })).data.environment.id;
  const tab = (await api(`/saved-batches/${plan.id}/environments`, { method: 'POST', token: E.token, body: { environmentId: env } })).data.savedBatch;
  assert.deepEqual(tab.group_rows, moved.group_rows);
  const changed = (await api(`/saved-batches/${tab.id}`, { method: 'PUT', token: E.token, body: { groupRows: [[words.at('bags'), users.at('bob'), null], [null]] } })).data.savedBatch;
  assert.deepEqual(changed.tests[0].map(t => t.row?.name ?? null), ['bags', 'bob', null]);
  assert.deepEqual((await api(`/saved-batches/${plan.id}`, { token: E.token })).data.savedBatch.group_rows, moved.group_rows, 'the first tab stays');
  // A schedule names the tab by its id: the tab runs, in its environment.
  const byTab = await start(tab.id, { triggeredBy: 'schedule' });
  assert.deepEqual(byTab.rows.filter(r => r.group_key).map(r => r.label), ['Words: bags', 'Users: bob', null]);
  assert.equal((await query('SELECT environment_name FROM run_batches WHERE id = $1', [byTab.batchId])).rows[0].environment_name, 'UAT');

  // The same tests in a second group, with other rows; on its own a test stands once; rows of this workspace only.
  const second = await api(`/saved-batches/${plan.id}`, { method: 'PUT', token: E.token, body: { lines: [[signIn, search], [signIn, search], [loose]], groupNames: ['Alice', 'Bob', ''], groupRows: [[users.at('alice'), words.at('shoes')], [users.at('bob'), words.at('hats')], [null]] } });
  assert.equal(second.status, 200, second.text);
  assert.deepEqual((await start(plan.id)).rows.filter(r => r.group_key).map(r => [r.group_ref.name, r.label]), [['Alice', 'Users: alice'], ['Alice', 'Words: shoes'], ['Bob', 'Users: bob'], ['Bob', 'Words: hats']]);
  assert.equal((await api(`/saved-batches/${plan.id}`, { method: 'PUT', token: E.token, body: { lines: [[signIn, search], [search]], groupNames: ['Alice', ''] } })).data.code, 'DUPLICATE_TEST');
  assert.equal((await api(`/saved-batches/${plan.id}`, { method: 'PUT', token: E.token, body: { groupRows: [[{ datasetId: users.id, rowId: words.rows.hats }, null], [null, null], [null]] } })).data.code, 'ROW_NOT_IN_DATASET');
  assert.equal((await api(`/saved-batches/${plan.id}`, { method: 'PUT', token: A.token, body: { groupRows: [] } })).status, 404);

  // A row deleted since: the page says it, another change can still be saved, and the plan does not start.
  await api(`/datasets/${words.id}/rows/${words.rows.hats}`, { method: 'DELETE', token: E.token });
  const gone = (await api(`/saved-batches/${plan.id}`, { method: 'PUT', token: E.token, body: { name: 'Own rows 2' } })).data.savedBatch;
  assert.equal(gone.tests[1][1].row.gone, true);
  const refused = await api('/runs/batch', { method: 'POST', token: E.token, body: { savedBatch: plan.id } });
  assert.equal(refused.status, 409, refused.text); assert.equal(refused.data.code, 'ROW_GONE'); assert.match(refused.data.error, /“Search” in the group “Bob”/);
});
