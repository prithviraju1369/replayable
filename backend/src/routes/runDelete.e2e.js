// One run, deleted by a person (DELETE /runs/:id; the usability review of 2026-12-06, B20), and what a
// run says of itself since that review: its checks counted apart from its other steps and the name of
// the person who started it. End to end against the real database and the app in this process.
//   - an owner or member deletes a run that is over: its results go with it, the test and its other runs stay;
//   - a viewer changes nothing, another workspace finds nothing, a key deletes nothing;
//   - a run that is still going is not deleted;
//   - the audit log says who deleted a run of which test.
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
const emails = []; const pools = [];
const PASSWORD = 'a strong password';

after(async () => {
  await new Promise(r => server.close(r));
  if (pools.length) await query('DELETE FROM workers WHERE id = ANY($1)', [pools]);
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
async function workspace(label, name) {
  const email = `e2e-rundel-${label}-${stamp}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: PASSWORD, orgName: `Run delete ${label} ${stamp}`, name } });
  assert.equal(reg.status, 201, reg.text);
  
  return { token: reg.data.token, org: reg.data.org, user: reg.data.user };
}
async function join(ownerToken, label, role) {
  const email = `e2e-rundel-${label}-${stamp}@example.test`; emails.push(email);
  const inv = await api('/orgs/current/invitations', { method: 'POST', token: ownerToken, body: { email, role } });
  assert.equal(inv.status, 201, inv.text);
  const acc = await api(`/auth/invitations/${inv.data.token}/accept`, { method: 'POST', body: { password: PASSWORD, name: label } });
  assert.equal(acc.status, 200, acc.text);
  return { token: acc.data.token, user: acc.data.user };
}

const owner = await workspace('a', 'Ana Rao');
const other = await workspace('b', 'Someone Else');
const pool = await jobs.registerWorker({ orgId: null, kind: 'hosted', name: `pool-rundel-${stamp}` }); pools.push(pool.id);
const projectId = (await api('/projects', { method: 'POST', token: owner.token, body: { name: 'Shop' } })).data.project.id;
const step = (sequence, actionType, value = null, locatorValues = ['#x']) => ({ sequence, actionType, url: 'https://shop.example.com/cart', locatorType: actionType === 'navigate' ? null : 'css', locatorValues: actionType === 'navigate' ? [] : locatorValues, inputType: null, value, visualCheckData: null, capturedAt: Date.now() + sequence });
const sessionId = (await api('/sessions', { method: 'POST', token: owner.token, body: { projectId, title: 'Cart shows two items', metadata: { url: 'https://shop.example.com/' } } })).data.session.id;
assert.equal((await api(`/sessions/${sessionId}/actions`, { method: 'PUT', token: owner.token, body: { actions: [
  step(1, 'navigate'), step(2, 'click', null, ['#add']),
  step(3, 'assert-element-has', JSON.stringify({ target: 'badge “2”', rules: [{ kind: 'text', op: 'equals', value: '2' }, { kind: 'visible' }] }), ['.badge']),
  step(4, 'assert-url-contains', '/cart'),
] } })).status, 200);
await api(`/sessions/${sessionId}/complete`, { method: 'PUT', token: owner.token, body: {} });

// A run in the person's own browser, reported step by step as the recorder does: over in one call.
async function finishedRun(statuses = ['passed', 'passed', 'passed', 'passed']) {
  const started = await api(`/sessions/${sessionId}/run`, { method: 'POST', token: owner.token, body: { execution: 'browser', triggeredBy: 'extension' } });
  assert.equal(started.status, 201, started.text);
  const id = started.data.run.id;
  await api(`/runs/${id}/status`, { method: 'PUT', token: owner.token, body: { status: 'running' } });
  for (const [i, a] of started.data.job.actions.entries()) {
    const r = await api(`/runs/${id}/results`, { method: 'PUT', token: owner.token, body: { result: { actionId: a.id, sequence: a.sequence, status: statuses[i], selectorUsed: null, executionTimeMs: 5, ...(statuses[i] === 'failed' ? { errorMessage: 'badge “2”: text should be “2” (it reads “3”)' } : {}) } } });
    assert.equal(r.status, 200, r.text);
  }
  const done = await api(`/runs/${id}/status`, { method: 'PUT', token: owner.token, body: { status: statuses.includes('failed') ? 'failed' : 'completed' } });
  assert.equal(done.status, 200, done.text);
  return id;
}

test('a run says how many of its steps were checks and how those did: one check per check step, whatever rules it holds', async () => {
  const id = await finishedRun(['passed', 'passed', 'failed', 'passed']);
  const { data } = await api(`/runs/${id}`, { token: owner.token });
  assert.equal(data.run.result_count, 4);
  assert.equal(data.run.check_count, 2, 'the check with two rules counts once');
  assert.equal(data.run.check_passed_count, 1); assert.equal(data.run.check_failed_count, 1);
  // The same figures on the list of the test's runs and of the project's.
  for (const path of [`/runs?sessionId=${sessionId}`, `/runs?projectId=${projectId}`]) {
    const row = (await api(path, { token: owner.token })).data.runs.find(r => r.id === id);
    assert.ok(row, path);
    assert.deepEqual([row.check_count, row.check_passed_count, row.check_failed_count], [2, 1, 1], path);
    // A failed run in the sentence its own page leads with (`failure_line`, added 2026-12-07).
    assert.match(row.failure_line, /^Failed at step 3, Check [^:]*: .+\.$/, `${path}: ${row.failure_line}`);
  }
  // The results file for other tools says the step's number and name, and the counts.
  const junit = await api(`/runs/${id}/junit`, { token: owner.token });
  assert.equal(junit.status, 200, junit.text);
  const xml = junit.data.junit;
  // Written once (the third review of 2026-12-07, B2): the step and what happened are the message; the text holds the line under the run page's headline.
  assert.match(xml, /<failure message="Step 3, Check [^"]*: [^"]+">1 of 4 steps failed\. [^<]*<\/failure>/, xml);
  assert.ok(!/The step can be done|What happened:/.test(xml), xml);
  // The run's environment, browser and window size are in the file too (the QA-terms review of 2026-12-07, N7).
  for (const k of ['environment', 'browser', 'screen_size']) assert.match(xml, new RegExp(`<property name="${k}" value="[^"]+"/>`), k);
  for (const [k, v] of [['steps', 4], ['actions', 2], ['checks', 2], ['checks_passed', 1], ['checks_failed', 1]]) assert.ok(xml.includes(`<property name="${k}" value="${v}"/>`), `${k}: ${xml}`);
});

test('a run in the person\'s own browser names the person who started it, in its page and its results file (round three, D12)', async () => {
  const id = await finishedRun(['passed', 'passed', 'failed', 'passed']);
  const { rows: [{ n }] } = await query('SELECT COUNT(*)::int AS n FROM jobs WHERE run_id = $1', [id]);
  assert.equal(n, 0, 'such a run has no job to read the name from');
  assert.equal((await api(`/runs/${id}`, { token: owner.token })).data.run.started_by_name, 'Ana Rao');
  const xml = (await api(`/runs/${id}/junit`, { token: owner.token })).data.junit;
  assert.match(xml, /<property name="started_by" value="Ana Rao"\/>/, xml.slice(0, 900));
  // A key starts one: no person, as before.
  const key = (await api('/orgs/current/api-keys', { method: 'POST', token: owner.token, body: { name: 'starter', kind: 'org' } })).data.token;
  const byKey = await api(`/sessions/${sessionId}/run`, { method: 'POST', token: key, body: { execution: 'browser' } });
  if (byKey.status === 201) assert.equal((await api(`/runs/${byKey.data.run.id}`, { token: owner.token })).data.run.started_by_name ?? null, null);
});

test('a run started on a computer or in the cloud names the person who asked for it', async () => {
  const started = await api(`/sessions/${sessionId}/run`, { method: 'POST', token: owner.token, body: { execution: 'hosted' } });
  assert.equal(started.status, 201, started.text);
  // The job is written just after the answer: read until it is there.
  let name = null;
  for (let i = 0; i < 40 && !name; i++) { name = (await api(`/runs/${started.data.run.id}`, { token: owner.token })).data.run.started_by_name; if (!name) await new Promise(r => setTimeout(r, 100)); }
  assert.equal(name, 'Ana Rao');
  // Still queued: not deleted, and it says why.
  const refused = await api(`/runs/${started.data.run.id}`, { method: 'DELETE', token: owner.token });
  assert.equal(refused.status, 409, refused.text); assert.equal(refused.data.code, 'RUN_GOING');
  assert.equal((await api(`/runs/${started.data.run.id}`, { token: owner.token })).status, 200, 'it is still there');
  await query(`UPDATE jobs SET status = 'cancelled' WHERE run_id = $1`, [started.data.run.id]);
  await query(`UPDATE runs SET status = 'failed', completed_at = NOW() WHERE id = $1`, [started.data.run.id]);
});

test('a viewer deletes nothing, another workspace finds nothing, and nobody deletes without signing in', async () => {
  const id = await finishedRun();
  const viewer = await join(owner.token, 'viewer', 'viewer');
  const asViewer = await api(`/runs/${id}`, { method: 'DELETE', token: viewer.token });
  assert.equal(asViewer.status, 403, asViewer.text); assert.equal(asViewer.data.code, 'VIEW_ONLY');
  const elsewhere = await api(`/runs/${id}`, { method: 'DELETE', token: other.token });
  assert.equal(elsewhere.status, 404, elsewhere.text);
  assert.equal((await api(`/runs/${id}`, { method: 'DELETE' })).status, 401);
  // A key of the workspace (the recorder's kind) reads and reports runs; it does not delete them.
  const key = await api('/orgs/current/api-keys', { method: 'POST', token: owner.token, body: { name: `k-${stamp}`, kind: 'org' } });
  if (key.status === 201 && key.data.key) assert.ok([401, 403].includes((await api(`/runs/${id}`, { method: 'DELETE', token: key.data.key })).status), 'a key deletes nothing');
  assert.equal((await api(`/runs/${id}`, { token: owner.token })).status, 200, 'the run is still there');
});

test('a member deletes a run that is over: its results go, the test and its other runs stay, and the audit log says so', async () => {
  const keep = await finishedRun(), gone = await finishedRun();
  const member = await join(owner.token, 'member', 'member');
  const del = await api(`/runs/${gone}`, { method: 'DELETE', token: member.token });
  assert.equal(del.status, 200, del.text); assert.equal(del.data.ok, true);
  assert.equal((await api(`/runs/${gone}`, { token: owner.token })).status, 404);
  assert.equal((await query('SELECT COUNT(*)::int AS n FROM run_results WHERE run_id = $1', [gone])).rows[0].n, 0);
  assert.equal((await api(`/runs/${keep}`, { token: owner.token })).status, 200);
  assert.equal((await api(`/sessions/${sessionId}`, { token: owner.token })).status, 200, 'the test stays');
  // Deleting it again finds nothing.
  assert.equal((await api(`/runs/${gone}`, { method: 'DELETE', token: member.token })).status, 404);
  const { rows } = await query(`SELECT action, target_name, actor_email FROM audit_events WHERE org_id = $1 AND action = 'run.deleted'`, [owner.org.id]);
  assert.equal(rows.length, 1); assert.equal(rows[0].target_name, 'Cart shows two items');
});
