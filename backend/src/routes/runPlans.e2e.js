// Run plans (services/savedBatchService.js, owner 2026-12-14), end to end against the real database:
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
    groupCopies: [[{ name: 'EU', datasetId: d.id, rowIds: null, environmentIds: null }, { name: 'Staging only', datasetId: d.id, rowIds: [r1.id], environmentIds: [staging] }], []],
    testCopies: { [browses]: [{ name: 'Admin', datasetId: d.id, rowIds: [r1.id], environmentIds: null }] },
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
  const made = (await api('/saved-batches', { method: 'POST', token: A.token, body: { name: `again ${stamp}`, environmentId: envId, lines: [[pays, ships], [browses]], groupNames: ['Pay and ship', ''], groupCopies: [[{ name: 'Rows', datasetId: d.id, rowIds: null, environmentIds: null }], []] } })).data.savedBatch;
  const first = await api('/runs/batch', { method: 'POST', token: A.token, body: { savedBatch: made.id } });
  await waitFor(async () => (await query('SELECT COUNT(*)::int AS n FROM runs WHERE batch_id = $1 AND group_ref IS NOT NULL AND group_key IS NOT NULL', [first.data.batchId])).rows[0].n === 6);
  const page = (await api(`/runs/batch/${first.data.batchId}`, { token: A.token })).data;
  const grouped = page.runs.filter(r => r.group_key);
  assert.equal(new Set(grouped.map(r => r.group_key)).size, 3);
  const copyRun = grouped.find(r => r.label === 'Rows · x1');
  assert.deepEqual(copyRun.group_ref, { name: 'Pay and ship', copy: 'Rows', rowId: row.id });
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
  await query(`INSERT INTO dataset_rows (dataset_id, identifier, extra_data) SELECT $1, 'r' || g, '{}'::jsonb FROM generate_series(1, 600) g`, [big.id]);
  await api(`/saved-batches/${made.id}`, { method: 'PUT', token: A.token, body: { groupCopies: [[{ name: 'Big', datasetId: big.id, rowIds: null, environmentIds: null }], []] } });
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
