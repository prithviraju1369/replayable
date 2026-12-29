// "Stop" (services/stopService.js) against the real database: a run, a comparison and a batch end at
// once, the computer that was busy is told so, nothing brings a stopped run back, and what waits for it
// says why it did not run.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { randomUUID } from 'node:crypto';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';
import * as jobs from '../services/jobService.js';
import { stopBatch, endSilentBrowserRuns, BROWSER_GONE } from '../services/stopService.js';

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
  const email = `e2e-stop-${name}-${stamp}@example.test`; emails.push(email);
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

const A = await workspace('alpha'), B = await workspace('beta');
const t1 = await newTest(A, 'Buys'), t2 = await newTest(A, 'Returns'), t3 = await newTest(A, 'Browses');

test('a run that is going: over at once, its steps stay, and its computer is told at its next word', async () => {
  const run = await start(A, t1), l = await lease(A, run.id);
  await begin(A, l);
  await done(A, l);
  const out = await stop(A, `/runs/${run.id}`);
  assert.deepEqual([out.status, out.data.stopped, out.data.already], [200, 1, false], out.text);
  const row = await runOf(run.id);
  assert.equal(row.status, 'skipped'); assert.ok(row.stopped_at && row.completed_at);
  const [job] = await jobsOf(run.id);
  assert.equal(job.status, 'failed'); assert.equal(job.payload.variables, undefined, 'nothing it carried in the clear stays');
  for (const r of [await report(A, l, 1), await api(`/workers/jobs/${l.job.id}/heartbeat`, { method: 'POST', token: A.key, headers: l.fence, body: {} }), await api(`/runs/${run.id}/status`, { method: 'PUT', token: A.key, headers: l.fence, body: { status: 'completed' } })])
    assert.deepEqual([r.status, r.data.code], [409, 'STALE_ATTEMPT'], r.text);
  const seen = (await api(`/runs/${run.id}`, { token: A.token })).data.run;
  assert.deepEqual([seen.status, seen.stopped_by_name, seen.passed_count], ['skipped', 'Asha', 1]);
  assert.equal(await lease(A, run.id), null, 'nobody gets it again');
});

test('a run that waits never starts; Stop twice changes nothing; one that ended is left alone; a stopped run can be deleted', async () => {
  const run = await start(A, t1);
  assert.equal((await stop(A, `/runs/${run.id}`)).data.stopped, 1);
  const first = await runOf(run.id);
  assert.match(first.failure_reason, /before it started/);
  const again = await stop(A, `/runs/${run.id}`);
  assert.deepEqual([again.status, again.data.already], [200, true]);
  assert.equal(+(await runOf(run.id)).stopped_at, +first.stopped_at);
  assert.equal(await lease(A, run.id), null);
  assert.equal((await api(`/runs/${run.id}`, { method: 'DELETE', token: A.token })).status, 200);
  const over = await start(A, t1), l = await lease(A, over.id);
  await begin(A, l); await done(A, l); await done(A, l, 1);
  assert.equal((await api(`/runs/${over.id}/status`, { method: 'PUT', token: A.key, headers: l.fence, body: { status: 'completed' } })).status, 200);
  assert.equal((await stop(A, `/runs/${over.id}`)).data.already, true);
  assert.equal((await runOf(over.id)).status, 'completed');
});

test('who may: not another workspace, not a viewer, not a key', async () => {
  const run = await start(A, t1);
  assert.equal((await stop(B, `/runs/${run.id}`)).status, 404);
  assert.equal((await api(`/runs/${run.id}/stop`, { method: 'POST', token: A.key })).status, 403);
  await query(`UPDATE memberships SET role = 'viewer' WHERE user_id = (SELECT id FROM users WHERE email = $1)`, [A.email]);
  const refused = await stop(A, `/runs/${run.id}`);
  await query(`UPDATE memberships SET role = 'owner' WHERE user_id = (SELECT id FROM users WHERE email = $1)`, [A.email]);
  assert.equal(refused.status, 403);
  assert.equal((await runOf(run.id)).status, 'queued');
  await stop(A, `/runs/${run.id}`);
});

test('a run in the person’s own browser (no job): the next result is refused and it cannot come back', async () => {
  const { rows: [run] } = await query(`INSERT INTO runs (session_id, status, triggered_by, execution, started_at) VALUES ($1, 'running', 'extension', 'browser', NOW()) RETURNING id`, [t1]);
  await stop(A, `/runs/${run.id}`);
  const put = await api(`/runs/${run.id}/results`, { method: 'PUT', token: A.token, body: { result: { sequence: 1, status: 'passed' } } });
  assert.deepEqual([put.status, put.data.code], [409, 'RUN_STOPPED'], put.text);
  const st = await api(`/runs/${run.id}/status`, { method: 'PUT', token: A.token, body: { status: 'failed' } });
  assert.deepEqual([st.status, st.data.code], [409, 'RUN_STOPPED'], st.text);
  assert.equal((await runOf(run.id)).status, 'skipped');
});

test('a run stopped before it is sent out gets no job', async () => {
  const { rows: [run] } = await query(`INSERT INTO runs (session_id, status, triggered_by, stopped_at) VALUES ($1, 'skipped', 'dashboard', NOW()) RETURNING id, session_id`, [t1]);
  const { rows: [{ org_id }] } = await query('SELECT p.org_id FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = $1', [t1]);
  await assert.rejects(jobs.enqueue({ runId: run.id, orgId: org_id, execution: 'local', payload: { actions: [] } }), { code: 'RUN_STOPPED' });
  assert.equal((await jobsOf(run.id)).length, 0);
});

test('Stop right after the start, before the job is made: it stays stopped and nothing is left in the queue', async () => {
  for (let i = 0; i < 10; i++) {
    const run = await start(A, t1, true);
    assert.equal((await stop(A, `/runs/${run.id}`)).data.stopped, 1);
    await new Promise(r => setTimeout(r, 60));
    const row = await runOf(run.id);
    assert.deepEqual([row.status, !!row.stopped_at], ['skipped', true]); assert.match(row.failure_reason, /before it started/);
    assert.ok((await jobsOf(run.id)).every(j => j.status === 'failed'));
  }
});

test('a comparison: every run of it that is not over', async () => {
  const matrixId = randomUUID(), runs = [await start(A, t1), await start(A, t1), await start(A, t1)];
  await query('UPDATE runs SET matrix_id = $2 WHERE id = ANY($1)', [runs.map(r => r.id), matrixId]);
  await query(`UPDATE runs SET status = 'completed' WHERE id = $1`, [runs[0].id]);
  assert.equal((await stop(B, `/runs/matrix/${matrixId}`)).status, 404);
  assert.equal((await stop(A, `/runs/matrix/${matrixId}`)).data.stopped, 2);
  assert.deepEqual((await Promise.all(runs.map(r => runOf(r.id)))).map(r => r.status), ['completed', 'skipped', 'skipped']);
});

async function batchOf(ws, n) {
  const { rows: [{ org_id }] } = await query('SELECT org_id FROM projects WHERE id = $1', [ws.projectId]);
  const { rows: [batch] } = await query(`INSERT INTO run_batches (environment_name, status, triggered_by, org_id) VALUES ('As recorded', 'running', 'manual', $1) RETURNING id`, [org_id]);
  const runs = [];
  for (let i = 0; i < n; i++) { const r = await start(ws, [t1, t2, t3][i % 3]); await query('UPDATE runs SET batch_id = $2 WHERE id = $1', [r.id, batch.id]); runs.push(r); }
  return { id: batch.id, runs };
}

test('a batch: over now, what ended keeps its result, the rest stops, and its page counts it so', async () => {
  const b = await batchOf(A, 4), l = await lease(A, b.runs[0].id), going = await lease(A, b.runs[1].id);
  await begin(A, l); await done(A, l); await done(A, l, 1);
  assert.equal((await api(`/runs/${b.runs[0].id}/status`, { method: 'PUT', token: A.key, headers: l.fence, body: { status: 'completed' } })).status, 200);
  if (going) await begin(A, going);
  assert.equal((await stop(B, `/runs/batch/${b.id}`)).status, 404);
  const out = await stop(A, `/runs/batch/${b.id}`);
  assert.deepEqual([out.status, out.data.stopped], [200, 3], out.text);
  const { batch, runs } = (await api(`/runs/batch/${b.id}`, { token: A.token })).data;
  assert.deepEqual([batch.status, batch.stopped_by_name, !!batch.stopped_at, !!batch.completed_at], ['failed', 'Asha', true, true]);
  assert.deepEqual(runs.map(r => r.status).sort(), ['completed', 'skipped', 'skipped', 'skipped']);
  const row = (await api('/runs/batch', { token: A.token })).data.batches.find(x => x.id === b.id);
  assert.equal(row.stopped_count, 3); assert.equal(row.skipped_count, 0); assert.match(row.verdict_line, /3 stopped/); assert.doesNotMatch(row.verdict_line, /did not pass/);
  assert.equal((await stop(A, `/runs/batch/${b.id}`)).data.already, true);
  if (going) assert.equal((await report(A, going)).data.code, 'STALE_ATTEMPT');
});

test('a stopped batch can be run again: the stopped ones, as a new batch', async () => {
  const b = await batchOf(A, 3);
  assert.equal((await stop(A, `/runs/batch/${b.id}`)).data.stopped, 3);
  const again = await api(`/runs/batch/${b.id}/rerun-failed`, { method: 'POST', token: A.token, body: {} });
  assert.deepEqual([again.status, again.data.started], [201, 3], again.text);
  assert.equal((await stop(A, `/runs/batch/${again.data.batchId}`)).status, 200);
});

test('one test of a group is stopped: the next says so, and the batch still ends', async () => {
  const b = await batchOf(A, 2), [one, two] = b.runs;
  await query(`UPDATE runs SET group_key = 'g', group_pos = CASE WHEN id = $1 THEN 0 ELSE 1 END, handover_from = CASE WHEN id = $2 THEN $1::uuid END WHERE batch_id = $3`, [one.id, two.id, b.id]);
  await query(`UPDATE jobs SET status = 'waiting' WHERE run_id = $1`, [two.id]);
  const out = await stop(A, `/runs/${one.id}`);
  assert.deepEqual([out.status, out.data.stopped], [200, 1], out.text);
  const next = await runOf(two.id);
  assert.equal(next.status, 'skipped'); assert.match(next.failure_reason, /was stopped/); assert.equal(next.stopped_at, null);
  assert.equal((await query('SELECT status FROM run_batches WHERE id = $1', [b.id])).rows[0].status, 'failed');
});

test('a big batch stops in a moment, also while its computers are asking for work', async () => {
  const b = await batchOf(A, 1);
  await query(`INSERT INTO runs (session_id, status, triggered_by, batch_id) SELECT $1, 'queued', 'batch', $2 FROM generate_series(1, 999)`, [t1, b.id]);
  await query(`INSERT INTO jobs (run_id, org_id, kind_required, payload, status) SELECT r.id, b.org_id, 'any', '{"actions":[],"variables":{"PASSWORD":"x"}}', 'queued' FROM runs r JOIN run_batches b ON b.id = r.batch_id WHERE b.id = $1 AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.run_id = r.id)`, [b.id]);
  const { rows: [me] } = await query('SELECT id FROM users WHERE email = $1', [A.email]);
  const t = Date.now();
  const [out] = await Promise.all([stopBatch(b.id, me.id), ...Array.from({ length: 8 }, () => lease(A))]);
  const took = Date.now() - t;
  assert.equal(out.stopped, 1000);
  assert.ok(took < 5000, `took ${took} ms`);
  console.log(`1000 runs stopped in ${took} ms`);
  const { rows: [left] } = await query(`SELECT COUNT(*) FILTER (WHERE j.status IN ('waiting','queued','leased','running'))::int AS jobs, COUNT(*) FILTER (WHERE r.status <> 'skipped')::int AS runs, COUNT(*) FILTER (WHERE j.payload ? 'variables')::int AS clear FROM runs r JOIN jobs j ON j.run_id = r.id WHERE r.batch_id = $1`, [b.id]);
  assert.deepEqual(left, { jobs: 0, runs: 0, clear: 0 });
});

test('Stop and the end of the run in the same moment: one of the two, never a mix', async () => {
  const seen = new Set();
  for (let i = 0; i < 12; i++) {
    const run = await start(A, t1), l = await lease(A, run.id);
    await begin(A, l); await done(A, l); await done(A, l, 1);
    const stopping = () => stop(A, `/runs/${run.id}`), ending = () => api(`/runs/${run.id}/status`, { method: 'PUT', token: A.key, headers: l.fence, body: { status: 'completed' } });
    const [x, y] = await Promise.all([ending(), new Promise(r => setTimeout(r, i % 4)).then(stopping)]);
    for (const a of [x, y]) assert.ok([200, 409].includes(a.status), a.text);
    const row = await runOf(run.id);
    assert.ok(row.stopped_at ? row.status === 'skipped' : row.status === 'completed', `${row.status} ${row.stopped_at}`);
    seen.add(row.status);
  }
  console.log(`ended as: ${[...seen].join(', ')}`);
});

test('a run in the person\'s own browser that is silent for an hour ends as stopped; one that still reports, and any other run, does not', async () => {
  const t = await newTest(A, 'Own browser');
  const { rows: steps } = await query('SELECT id, sequence FROM actions WHERE session_id = $1 ORDER BY sequence', [t]);
  const own = async () => {
    const r = await api(`/sessions/${t}/run`, { method: 'POST', token: A.token, body: { execution: 'browser' } }); assert.ok(r.data.run, r.text);
    const id = r.data.run.id;
    assert.equal((await api(`/runs/${id}/status`, { method: 'PUT', token: A.token, body: { status: 'running' } })).status, 200);
    return id;
  };
  const says = (id, i) => api(`/runs/${id}/results`, { method: 'PUT', token: A.token, body: { result: { actionId: steps[i].id, sequence: steps[i].sequence, status: 'passed' } } });
  const ago = (id, start, step) => query(`WITH a AS (UPDATE run_results SET created_at = NOW() - make_interval(mins => $3) WHERE run_id = $1) UPDATE runs SET started_at = NOW() - make_interval(mins => $2) WHERE id = $1`, [id, start, step]);

  const gone = await own(), mute = await own(), slow = await own(), fresh = await own();
  for (const id of [gone, slow]) assert.equal((await says(id, 0)).status, 200);
  await ago(gone, 63, 61);          // its last word was 61 minutes ago
  await ago(mute, 61, 0);           // never reported a step
  await ago(slow, 300, 59);         // long, but it reported 59 minutes ago
  const other = await start(A, t1), l = await lease(A, other.id); await begin(A, l);
  await query("UPDATE runs SET status = 'running', started_at = NOW() - interval '5 hours' WHERE id = $1", [other.id]);   // on a computer: its lease watches it

  await jobs.reapExpiredLeases();
  for (const id of [gone, mute]) {
    const row = await runOf(id);
    assert.deepEqual([row.status, row.failure_reason, row.stopped_by], ['skipped', BROWSER_GONE, null]); assert.ok(row.stopped_at);
  }
  for (const id of [slow, fresh, other.id]) assert.equal((await runOf(id)).status, 'running');
  const row = await runOf(gone);
  assert.equal(Math.round((row.completed_at - row.started_at) / 60000), 2, 'the time it took is the test\'s, not the silence');
  assert.equal((await query('SELECT COUNT(*)::int AS n FROM run_results WHERE run_id = $1', [gone])).rows[0].n, 1, 'its steps stay');
  const late = await says(gone, 1);
  assert.equal(late.status, 409, 'a recorder that comes back is told, and ends it');
  assert.equal((await runOf(gone)).status, 'skipped');
  assert.equal(await endSilentBrowserRuns(), 0, 'once');
  for (const id of [slow, fresh, other.id]) await stop(A, `/runs/${id}`);
});
