// What was deleted, stopped or sent twice at once: no run quietly goes on with another site or other values,
// no batch stays "running" for ever, no file outlives its test, and no change is lost (review of 2026-12-28).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { randomUUID } from 'node:crypto';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';
import * as jobs from '../services/jobService.js';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const SCREENSHOTS_DIR = process.env.SCREENSHOTS_DIR || '/tmp/qa-screenshots';   // as services/storageService.js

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
  const email = `e2e-gone-${name}-${stamp}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name: 'Asha' } });
  assert.equal(reg.status, 201, reg.text);
  const token = reg.data.token;
  const projectId = (await api('/projects', { method: 'POST', token, body: { name } })).data.project.id;
  const made = (await api('/orgs/current/api-keys', { method: 'POST', token, body: { name: 'PC', kind: 'worker' } })).data;
  const key = made.token || made.key || made.apiKey?.token;
  const pc = (await api('/workers/register', { method: 'POST', token: key, body: { name: `PC-${name}-${stamp}`, kind: 'local', hostname: 'pc', version: '1.1.59', capabilities: { engines: ['chromium'] } } })).data.worker;
  return { token, projectId, key, pcId: pc.id, email };
}
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: 'https://shop.example.com/', locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
async function newTest(ws, title) {
  const id = (await api('/sessions', { method: 'POST', token: ws.token, body: { projectId: ws.projectId, title, metadata: { url: 'https://shop.example.com/' } } })).data.session.id;
  const put = await api(`/sessions/${id}/actions`, { method: 'PUT', token: ws.token, body: { actions: [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#go'] })] } });
  assert.equal(put.status, 200, put.text);
  await api(`/sessions/${id}/complete`, { method: 'PUT', token: ws.token, body: {} });
  return id;
}
// The answer comes before the job is made; `now`: do not wait for it.
const start = async (ws, id, now = false) => { const r = await api(`/sessions/${id}/run`, { method: 'POST', token: ws.token, body: { execution: 'local' } }); assert.ok(r.data.run, r.text); if (!now) await until('its job', async () => (await jobsOf(r.data.run.id)).length); return r.data.run; };
const lease = async (ws, runId) => { const l = await api(`/workers/${ws.pcId}/lease`, { method: 'POST', token: ws.key, body: runId ? { runId } : {} }); return l.status === 200 && l.data.job ? { job: l.data.job, fence: { 'X-Job-Id': l.data.job.id, 'X-Job-Attempt': String(l.data.job.attempts) } } : null; };
const begin = async (ws, l) => { const r = await api(`/workers/jobs/${l.job.id}/start`, { method: 'POST', token: ws.key, headers: l.fence, body: {} }); assert.equal(r.status, 200, r.text); };
// A step's result that must be taken.
const done = async (...a) => { const r = await report(...a); assert.equal(r.status, 200, r.text); };
const report = (ws, l, i = 0, status = 'passed') => api(`/runs/${l.job.run_id}/results`, { method: 'PUT', token: ws.key, headers: l.fence, body: { result: { actionId: l.job.payload.actions[i].id, sequence: i + 1, status } } });
const runOf = async (id) => (await query('SELECT * FROM runs WHERE id = $1', [id])).rows[0];
const jobsOf = async (id) => (await query('SELECT * FROM jobs WHERE run_id = $1 ORDER BY created_at', [id])).rows;
const stop = (ws, path) => api(`${path}/stop`, { method: 'POST', token: ws.token });
const until = async (what, fn) => { for (let i = 0; i < 100; i++) { const v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, 50)); } assert.fail(`waited in vain: ${what}`); };


const A = await workspace('alpha');
const ok = (r, status = 200) => { assert.equal(r.status, status, r.text); return r.data; };
const post = (p, body, status = 201) => api(p, { method: 'POST', token: A.token, body }).then(r => ok(r, status));
const put = (p, body, status = 200) => api(p, { method: 'PUT', token: A.token, body }).then(r => ok(r, status));
const del = (p) => api(p, { method: 'DELETE', token: A.token }).then(r => ok(r));
const tagged = async (id, tag) => ok(await api(`/sessions/${id}`, { method: 'PATCH', token: A.token, body: { tags: [tag] } }));
const picture = (runId) => { const dir = path.join(SCREENSHOTS_DIR, runId); mkdirSync(dir, { recursive: true }); writeFileSync(path.join(dir, 'step-1.png'), 'x'); return dir; };
const runsOf = async (batchId) => (await query('SELECT * FROM runs WHERE batch_id = $1 ORDER BY id', [batchId])).rows;
const fail = async (runId) => { const l = await lease(A, runId); await begin(A, l); await report(A, l, 0, 'failed'); ok(await api(`/runs/${runId}/status`, { method: 'PUT', token: A.key, headers: l.fence, body: { status: 'failed' } })); await api(`/workers/jobs/${l.job.id}/complete`, { method: 'POST', token: A.key, headers: l.fence, body: { status: 'failed' } }); };

for (const what of ['test', 'project']) {
  test(`deleting a ${what} takes the pictures and stored network logs of its runs along`, async () => {
    const ws = what === 'project' ? { ...A, projectId: (await post('/projects', { name: 'Goes' })).project.id } : A;
    const id = await newTest(ws, 'Has pictures'), run = await start(ws, id), dir = picture(run.id);
    await del(what === 'project' ? `/projects/${ws.projectId}` : `/sessions/${id}`);
    await until('the pictures are gone', async () => !existsSync(dir));
    // The run was still going: its computer may write one more, so it is looked at once more.
    const { rows: [r] } = await query('SELECT * FROM removed_runs WHERE run_id = $1', [run.id]);
    assert.ok(r.cleaned_at && r.again_after);
    picture(run.id);
    await query("UPDATE removed_runs SET again_after = NOW() - INTERVAL '1 second' WHERE run_id = $1", [run.id]);
    await jobs.reapExpiredLeases();
    assert.equal(existsSync(dir), false);
    assert.equal((await query('SELECT 1 FROM removed_runs WHERE run_id = $1', [run.id])).rowCount, 0);
  });
}

test('a batch whose test is deleted while it runs ends', async () => {
  const id = await newTest(A, 'Doomed'); await tagged(id, `doom-${stamp}`);
  const b = await post('/runs/batch', { tag: `doom-${stamp}`, asRecorded: true });
  await until('its job', async () => (await jobsOf((await runsOf(b.batchId))[0].id)).length);
  await del(`/sessions/${id}`);
  assert.notEqual((await query('SELECT status FROM run_batches WHERE id = $1', [b.batchId])).rows[0].status, 'running');
});

test('a deleted environment: the failed ones and the plan do not run on the recorded address instead', async () => {
  const id = await newTest(A, 'On staging'); await tagged(id, `env-${stamp}`);
  const env = (await post('/environments', { name: `Staging ${stamp}` })).environment;
  await put(`/environments/${env.id}/variables/BASE_URL`, { value: 'https://staging.example.com' });
  const plan = (await post('/saved-batches', { name: `Nightly ${stamp}`, environmentId: env.id, lines: [[id]], groupNames: ['G'] })).savedBatch;
  const b = await post('/runs/batch', { tag: `env-${stamp}`, environmentId: env.id });
  const [run] = await until('the run', async () => { const r = await runsOf(b.batchId); return r.length && (await jobsOf(r[0].id)).length ? r : null; });
  await fail(run.id);
  assert.deepEqual(ok(await api(`/environments/${env.id}/usage`, { token: A.token })).usage.plans, [plan.name]);
  await del(`/environments/${env.id}`);
  const again = await api(`/runs/batch/${b.batchId}/rerun-failed`, { method: 'POST', token: A.token, body: {} });
  assert.equal(again.status, 409); assert.match(again.data.error, /Staging .* was deleted/);
  const started = await api('/runs/batch', { method: 'POST', token: A.token, body: { savedBatch: plan.id } });
  assert.deepEqual([started.status, started.data.code], [409, 'ENVIRONMENT_GONE']);
  assert.equal(ok(await api(`/saved-batches/${plan.id}`, { token: A.token })).savedBatch.environment_gone, env.name);
  // "As recorded", chosen on purpose, is an answer.
  assert.equal((await put(`/saved-batches/${plan.id}`, { environmentId: null })).savedBatch.environment_gone, null);
  await post('/runs/batch', { savedBatch: plan.id });
});

test('deleted data: a run, a plan and the failed ones say so instead of running with other values', async () => {
  const id = await newTest(A, 'With data');
  const ds = (await post('/datasets', { name: `Cities ${stamp}`, columns: [{ name: 'CITY' }] })).dataset;
  const rows = []; for (const n of ['r1', 'r2']) rows.push((await post(`/datasets/${ds.id}/rows`, { identifier: n, values: { CITY: n } })).row.id);
  const plan = (await post('/saved-batches', { name: `Data ${stamp}`, lines: [[id]], groupNames: ['G'], groupCopies: [[{ name: 'one city', datasetId: ds.id, rowIds: [rows[0]] }]] })).savedBatch;
  await tagged(id, `data-${stamp}`);
  await put(`/sessions/${id}/data`, { entries: [{ datasetId: ds.id }] });
  const b = await post('/runs/batch', { tag: `data-${stamp}`, asRecorded: true });
  const made = await until('two runs', async () => { const r = await runsOf(b.batchId); return r.length === 2 && (await jobsOf(r[0].id)).length && (await jobsOf(r[1].id)).length ? r : null; });
  for (const r of made) await fail(r.id);
  await put(`/sessions/${id}/data`, { entries: [{ datasetId: ds.id, rowIds: [rows[0]] }] });
  await del(`/datasets/${ds.id}/rows/${rows[0]}`);
  const single = await api(`/sessions/${id}/run`, { method: 'POST', token: A.token, body: { execution: 'local' } });
  assert.deepEqual([single.status, single.data.code], [409, 'DATA_GONE']);
  const viaPlan = await api('/runs/batch', { method: 'POST', token: A.token, body: { savedBatch: plan.id } });
  assert.equal(viaPlan.status, 409); assert.match(viaPlan.data.error, /one city.*was deleted/);
  const again = await post(`/runs/batch/${b.batchId}/rerun-failed`, {});
  assert.equal(again.started, 1); assert.match(again.skipped[0].reason, /row of data “r1” was deleted/);
});

test('Run the failed ones again: with the helper that failed come the tests that were skipped because of it', async () => {
  const helper = await newTest(A, 'Signs in'), user = await newTest(A, 'Uses it');
  const plan = (await post('/saved-batches', { name: `Helper ${stamp}`, lines: [[helper], [user]] })).savedBatch;
  const b = await post('/runs/batch', { savedBatch: plan.id });
  const made = await until('two runs', async () => { const r = await runsOf(b.batchId); return r.length === 2 && (await jobsOf(r[0].id)).length && (await jobsOf(r[1].id)).length ? r : null; });
  const { skipRun } = await import('../services/runOrderService.js');
  await fail(made.find(r => r.session_id === helper).id);
  await skipRun(made.find(r => r.session_id === user).id, 'Skipped: “Signs in” failed.');
  assert.equal((await post(`/runs/batch/${b.batchId}/rerun-failed`, {})).started, 2);
});

test('rerunOf: every test of that batch again and no other, by a key that may only start batches; one group again as that group', async () => {
  const x = await newTest(A, 'Again one'), y = await newTest(A, 'Again two'), later = await newTest(A, 'Tagged later'), tag = `again-${stamp}`;
  await tagged(x, tag); await tagged(y, tag);
  const b = await post('/runs/batch', { tag, asRecorded: true });
  const made = await until('two runs', async () => { const r = await runsOf(b.batchId); return r.length === 2 && (await jobsOf(r[0].id)).length && (await jobsOf(r[1].id)).length ? r : null; });
  const start = (body, token = A.token) => api('/runs/batch', { method: 'POST', token, body });
  const early = await start({ rerunOf: b.batchId }); assert.equal(early.data.code, 'BATCH_RUNNING', early.text);
  await fail(made[0].id); await query("UPDATE runs SET status = 'completed', completed_at = NOW() WHERE id = $1", [made[1].id]);
  await query("UPDATE run_batches SET status = 'failed', completed_at = NOW() WHERE id = $1", [b.batchId]);
  await tagged(later, tag);
  const again = await start({ rerunOf: b.batchId }); assert.equal(again.status, 201, again.text);
  assert.deepEqual((await runsOf(again.data.batchId)).map(r => r.session_id).sort(), [x, y].sort(), 'the one that passed too, and not the test tagged since');
  assert.equal((await start({ rerunOf: b.batchId, tag })).data.code, 'MATCH_AMBIGUOUS'); assert.equal((await start({ rerunOf: 'x' })).status, 400);
  const plan = (await post('/saved-batches', { name: `Groups ${stamp}`, lines: [[x], [y]], groupNames: ['G1', 'G2'] })).savedBatch;
  const whole = await post('/runs/batch', { savedBatch: plan.id });
  const all = await until('two groups', async () => { const { rows } = await query('SELECT id, session_id, group_key, group_ref FROM runs WHERE batch_id = $1', [whole.batchId]); return rows.length === 2 && (await jobsOf(rows[0].id)).length && (await jobsOf(rows[1].id)).length ? rows : null; });
  for (const r of all) await fail(r.id);
  const key = all.find(r => r.group_ref)?.group_key;
  if (key) {
    const group = await post(`/runs/batch/${whole.batchId}/rerun-group`, { group: key }), n = (await until('its runs', async () => { const r = await runsOf(group.batchId); return r.length && (await jobsOf(r[0].id)).length ? r : null; }));
    for (const r of n) await fail(r.id);
    const third = await post('/runs/batch', { rerunOf: group.batchId }); assert.deepEqual((await until('again', async () => { const r = await runsOf(third.batchId); return r.length ? r : null; })).map(r => r.session_id), n.map(r => r.session_id));
  } else assert.fail('no group ran');
  await query('UPDATE run_batches SET saved_batch_id = NULL WHERE id = $1', [whole.batchId]);
  assert.equal((await start({ rerunOf: whole.batchId })).data.code, 'SAVED_BATCH_GONE');
});

test('a run that was never sent out (the server was restarted) is ended, with its batch', async () => {
  const id = await newTest(A, 'Left over');
  const { rows: [b] } = await query("INSERT INTO run_batches (org_id, tag, environment_name, status, created_at) SELECT org_id, 'left', 'As recorded', 'running', NOW() - INTERVAL '2 hours' FROM projects WHERE id = $1 RETURNING id", [A.projectId]);
  const { rows: [r] } = await query("INSERT INTO runs (session_id, status, batch_id) VALUES ($1, 'queued', $2) RETURNING id", [id, b.id]);
  await jobs.reapExpiredLeases();
  const row = await runOf(r.id);
  assert.equal(row.status, 'failed'); assert.match(row.failure_reason, /restarted/);
  assert.notEqual((await query('SELECT status FROM run_batches WHERE id = $1', [b.id])).rows[0].status, 'running');
});

test('two changes of one plan at the same moment are both kept; a refused one changes nothing', async () => {
  const [x, y] = [await newTest(A, 'One'), await newTest(A, 'Two')];
  const plan = (await post('/saved-batches', { name: `Both ${stamp}`, lines: [[x, y]], groupNames: ['G'] })).savedBatch, at = `/saved-batches/${plan.id}`;
  const stepId = (await query('SELECT id FROM actions WHERE session_id = $1 ORDER BY sequence DESC LIMIT 1', [x])).rows[0].id;
  for (let i = 0; i < 5; i++) {
    await put(at, { aiAnalysis: false, leftOut: {}, device: null });
    await Promise.all([put(at, { aiAnalysis: true }), put(at, { leftOut: { [x]: [stepId] } }), put(at, { name: `Both ${stamp} ${i}` })]);
    const now = ok(await api(at, { token: A.token })).savedBatch;
    assert.deepEqual([now.ai_analysis, now.left_out[x], now.name], [true, [stepId], `Both ${stamp} ${i}`]);
  }
  const env = (await post('/environments', { name: `Tab ${stamp}` })).environment;
  const tab = (await post(`${at}/environments`, { environmentId: env.id })).savedBatch;
  const refused = await api(`/saved-batches/${tab.id}`, { method: 'PUT', token: A.token, body: { name: 'Half saved', leftOut: { [x]: [randomUUID()] } } });
  assert.ok(refused.status >= 400);
  assert.equal(ok(await api(at, { token: A.token })).savedBatch.name, `Both ${stamp} 4`);
});

test("saving a test's data twice at once leaves one list", async () => {
  const id = await newTest(A, 'Saved twice'), ds = (await post('/datasets', { name: `Twice ${stamp}`, columns: [{ name: 'CITY' }] })).dataset;
  await Promise.all([1, 2, 3, 4].map(() => put(`/sessions/${id}/data`, { entries: [{ datasetId: ds.id }] })));
  assert.equal((await query('SELECT 1 FROM session_data WHERE session_id = $1', [id])).rowCount, 1);
});

test('keys of other services are sent to nobody, not even encrypted', async () => {
  const { rows: [{ org_id }] } = await query('SELECT org_id FROM projects WHERE id = $1', [A.projectId]);
  await query(`UPDATE organizations SET settings = COALESCE(settings, '{}'::jsonb) || '{"agent_openai_key_enc":"v1:zzz","deep":{"token_enc":"v1:zzz","open":1}}'::jsonb WHERE id = $1`, [org_id]);
  for (const [at, token] of [['/orgs/current', A.token], ['/auth/me', A.token], ['/auth/me', A.key]]) {
    const r = await api(at, { token }); assert.equal(r.status, 200, r.text);
    assert.equal(r.text.includes('_enc'), false, at);
  }
});

test('odd input is refused in words: an id, a body, where to run, a run that is over', async () => {
  const id = await newTest(A, 'Odd');
  const bad = await api('/runs/abc', { token: A.token }); assert.equal(bad.status, 400); assert.doesNotMatch(bad.text, /uuid/);
  const raw = await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${A.token}` }, body: '{x' });
  assert.equal(raw.status, 400);
  assert.equal((await api(`/sessions/${id}/run`, { method: 'POST', token: A.token, body: { execution: 'locl' } })).data.code, 'BAD_EXECUTION');
  const run = await start(A, id), l = await lease(A, run.id); await begin(A, l);
  const nul = await api(`/runs/${run.id}/results`, { method: 'PUT', token: A.key, headers: l.fence, body: { result: { sequence: 1, status: 'failed', errorMessage: 'PK\u0000file' } } });
  assert.equal(nul.status, 200, nul.text);
  assert.equal((await query('SELECT error_message FROM run_results WHERE run_id = $1', [run.id])).rows[0].error_message, 'PKfile');
  await stop(A, `/runs/${run.id}`);
  await query("UPDATE runs SET status = 'completed', stopped_at = NULL WHERE id = $1", [run.id]);
  assert.equal((await api(`/runs/${run.id}/status`, { method: 'PUT', token: A.token, body: { status: 'running' } })).status, 409);
});

test('a computer that is removed: what was held for it alone is skipped, not given to another one; and it is never "cloud"', async () => {
  const w = ok(await api('/workers/register', { method: 'POST', token: A.key, body: { name: `ci-${stamp}`, kind: 'hosted' } }), 201).worker;
  assert.equal(w.kind, 'local');
  const run = await start(A, await newTest(A, 'Held'));
  await query('UPDATE jobs SET pinned_worker_id = $2 WHERE run_id = $1', [run.id, w.id]);
  ok(await api(`/workers/${w.id}/deregister`, { method: 'POST', token: A.key, body: {} }));
  assert.equal((await runOf(run.id)).status, 'skipped');
  assert.equal(await lease(A, run.id), null);
});

test('a plan and a group run again keep the screen size of the batch, and one group does not speak for the plan', async () => {
  const [x, y] = [await newTest(A, 'Sized one'), await newTest(A, 'Sized two')];
  await query(`UPDATE sessions SET viewport = '{"width":1280,"height":900}'::jsonb WHERE id = ANY($1::uuid[])`, [[x, y]]);
  const plan = (await post('/saved-batches', { name: `Sized ${stamp}`, lines: [[x, y]], groupNames: ['G'] })).savedBatch;
  const sizes = async (id) => { const r = await until('its runs', async () => { const l = await runsOf(id); return l.length === 2 ? l : null; }); return r.map(q => q.viewport?.width); };
  const first = await post('/runs/batch', { savedBatch: plan.id });
  assert.deepEqual(await sizes(first.batchId), [1280, 1280]);
  ok(await stop(A, `/runs/batch/${first.batchId}`));
  await put(`/saved-batches/${plan.id}`, { device: 'laptop' });   // since then: what is run again is that batch
  const whole = await post(`/runs/batch/${first.batchId}/rerun-failed`, {});
  assert.deepEqual(await sizes(whole.batchId), [1280, 1280]);
  ok(await stop(A, `/runs/batch/${whole.batchId}`));
  const key = (await runsOf(whole.batchId))[0].group_key;
  const group = await api(`/runs/batch/${whole.batchId}/rerun-group`, { method: 'POST', token: A.token, body: { group: key } });
  assert.equal(group.status, 201, group.text);
  assert.deepEqual(await sizes(group.data.batchId), [1280, 1280]);
  assert.equal(ok(await api(`/saved-batches/${plan.id}`, { token: A.token })).savedBatch.last_batch_id, whole.batchId);
  await stop(A, `/runs/batch/${group.data.batchId}`);
});

test('a refused run names the steps as the test page numbers them, behind another test\'s steps too', async () => {
  const other = await newTest(A, 'Brought in'), id = await newTest(A, 'Brings');
  await put(`/sessions/${id}/actions`, { actions: [step(1, 'navigate'), step(2, 'run-test', { url: null, value: JSON.stringify({ sessionId: other, title: 'Brought in' }) }), step(3, 'fill', { locatorType: 'css', locatorValues: ['#a'], value: '{{NOBODY}}' })] });
  const own = (await query('SELECT sequence, action_type FROM actions WHERE session_id = $1 ORDER BY sequence', [id])).rows;
  assert.deepEqual(own.map(o => o.action_type), ['navigate', 'click', 'navigate', 'run-test', 'fill']);   // six in the run
  const r = await api(`/sessions/${id}/run`, { method: 'POST', token: A.token, body: { execution: 'local' } });
  assert.deepEqual([r.status, r.data.variables], [422, [{ name: 'NOBODY', steps: [5] }]], r.text);
});
