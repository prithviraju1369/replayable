// Where a run goes, end to end against the real database and the app in this process:
// the answer the dashboard reads (GET /run-route), whose computer a worker is (claim, the
// share switch), what a started run is queued as, the "upload its pictures" hint a
// teammate's computer gets with a lease, and a picture's removal being limited to its own run.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';
import * as jobs from '../services/jobService.js';
import { CLOUD_GRACE_SECONDS } from '../lib/runRoute.js';

const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const stamp = Date.now().toString(36);
const emails = [];
const PASSWORD = 'a strong password';

after(async () => {
  await new Promise(r => server.close(r));
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]);
  const ids = rows.map(r => r.id);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
  await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]);
  await query('DELETE FROM users WHERE id = ANY($1)', [ids]);
  await closePool();
});

async function api(path, { method = 'GET', token, body, headers = {}, raw = null } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: raw || (body ? JSON.stringify(body) : undefined) });
  const text = await res.text();
  let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
async function freshOrg(label) {
  const email = `e2e-route-${label}-${stamp}@example.test`; emails.push(email);
  const r = await api('/auth/register', { method: 'POST', body: { email, password: PASSWORD, orgName: `Route ${label}` } });
  assert.equal(r.status, 201, r.text);
  return { token: r.data.token, org: r.data.org, user: r.data.user };
}
async function join(ownerToken, label, role) {
  const email = `e2e-route-${label}-${stamp}@example.test`; emails.push(email);
  const inv = await api('/orgs/current/invitations', { method: 'POST', token: ownerToken, body: { email, role } });
  assert.equal(inv.status, 201, inv.text);
  const acc = await api(`/auth/invitations/${inv.data.token}/accept`, { method: 'POST', body: { password: PASSWORD, name: label } });
  assert.equal(acc.status, 200, acc.text);
  return { token: acc.data.token, user: acc.data.user };
}
async function record(token, projectId, title, url) {
  const s = await api('/sessions', { method: 'POST', token, body: { projectId, title, metadata: { url } } });
  assert.equal(s.status, 201, s.text);
  const id = s.data.session.id;
  await api(`/sessions/${id}/actions`, { method: 'PUT', token, body: { actions: [{ sequence: 1, actionType: 'navigate', url, locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() }] } });
  await api(`/sessions/${id}/complete`, { method: 'PUT', token, body: {} });
  return id;
}
const route = async (token, qs = '') => { const r = await api(`/run-route${qs}`, { token }); assert.equal(r.status, 200, r.text); return r.data.route; };
const HOST = `Desk-${stamp}.local`;

const owner = await freshOrg('owner');
const mate = await join(owner.token, 'mate', 'member');
const projectId = (await api('/projects', { method: 'POST', token: owner.token, body: { name: 'Routing' } })).data.project.id;
const publicTest = await record(owner.token, projectId, 'public', 'https://example.com/');
const localTest = await record(owner.token, projectId, 'local', 'http://localhost:3000/');
let computer;

test('nothing connected: the run goes to the cloud', async () => {
  const r = await route(owner.token);
  assert.deepEqual({ place: r.place, reason: r.reason, computers: r.computers, hostedFeature: r.hostedFeature, kind: r.kind }, { place: 'cloud', reason: 'no-computer', computers: 0, hostedFeature: true, kind: 'any' });
});

test('a desktop app is nobody\'s until the app says who is signed in, with its own worker key; then it is "mine"', async () => {
  // The app's test engine registers with the worker key minted for that computer.
  const made = (await api('/orgs/current/api-keys', { method: 'POST', token: owner.token, body: { name: `${HOST} (desktop app)`, kind: 'worker' } })).data;
  const deskKey = made.token || made.key || made.apiKey?.token;
  const reg = await api('/workers/register', { method: 'POST', token: deskKey, body: { name: HOST, kind: 'desktop', hostname: HOST, version: '1.1.21', capabilities: { evidence: 'device', jobEvidence: true, engines: ['chromium'] } } });
  assert.equal(reg.status, 201, reg.text);
  computer = reg.data.worker;
  let r = await route(owner.token);
  assert.deepEqual({ place: r.place, reason: r.reason, mine: r.computer.mine }, { place: 'computer', reason: 'shared', mine: false });
  // A teammate who only knows its name (it is in the list) cannot make it theirs.
  assert.equal((await api('/workers/claim', { method: 'POST', token: mate.token, body: { hostname: HOST } })).status, 400);
  assert.deepEqual((await api('/workers/claim', { method: 'POST', token: mate.token, body: { hostname: HOST, workerKey: 'qa_worker_guess' } })).data, { ok: true, claimed: 0 });
  assert.equal((await api('/workers/claim', { method: 'POST', token: deskKey, body: { hostname: HOST, workerKey: deskKey } })).status, 403, 'a key is not a person');
  assert.equal((await api('/workers', { token: owner.token })).data.workers.find(x => x.id === computer.id).user_id, null);
  const claim = await api('/workers/claim', { method: 'POST', token: owner.token, body: { hostname: HOST, workerKey: deskKey } });
  assert.deepEqual(claim.data, { ok: true, claimed: 1 });
  r = await route(owner.token);
  assert.deepEqual({ place: r.place, reason: r.reason, mine: r.computer.mine, name: r.computer.name, count: r.mine }, { place: 'computer', reason: 'own', mine: true, name: HOST, count: 1 });
  const list = await api('/workers', { token: owner.token });
  const w = list.data.workers.find(x => x.id === computer.id);
  assert.deepEqual({ mine: w.mine, shared: w.shared, user: w.user_id }, { mine: true, shared: true, user: owner.user.id });
  assert.equal((await api('/workers', { token: mate.token })).data.workers.find(x => x.id === computer.id).mine, false);
});

test('a teammate\'s computer is a place for my run, by name, and the cloud is behind it', async () => {
  const r = await route(mate.token);
  assert.deepEqual({ place: r.place, reason: r.reason, kind: r.kind, sharing: r.sharing, ownOnly: r.ownOnly }, { place: 'computer', reason: 'teammate', kind: 'any', sharing: true, ownOnly: false });
  assert.equal(r.computer.mine, false); assert.ok(r.computer.ownerName);
});

test('the share switch: its own person or an admin, never another member; off means the cloud for teammates', async () => {
  const no = await api(`/workers/${computer.id}`, { method: 'PUT', token: mate.token, body: { shared: false } });
  assert.equal(no.status, 403);
  assert.equal((await api(`/workers/${computer.id}`, { method: 'PUT', token: owner.token, body: { shared: 'no' } })).status, 400);
  const off = await api(`/workers/${computer.id}`, { method: 'PUT', token: owner.token, body: { shared: false } });
  assert.equal(off.status, 200); assert.equal(off.data.worker.shared, false);
  const r = await route(mate.token);
  assert.deepEqual({ place: r.place, reason: r.reason }, { place: 'cloud', reason: 'no-computer' });
  assert.equal((await route(owner.token)).reason, 'own', 'still the place for its own person');
  await api(`/workers/${computer.id}`, { method: 'PUT', token: owner.token, body: { shared: true } });
  const other = await freshOrg('other');
  assert.equal((await api(`/workers/${computer.id}`, { method: 'PUT', token: other.token, body: { shared: false } })).status, 404, 'another organization');
});

test('a test of a site on my own machine: my computer or nowhere, never a teammate\'s and never the cloud', async () => {
  const mine = await route(owner.token, `?sessionId=${localTest}`);
  assert.deepEqual({ place: mine.place, reason: mine.reason, scope: mine.scope, kind: mine.kind }, { place: 'computer', reason: 'own', scope: 'loopback', kind: 'local' });
  const theirs = await route(mate.token, `?sessionId=${localTest}`);
  assert.deepEqual({ place: theirs.place, reason: theirs.reason, cloud: theirs.cloud }, { place: 'none', reason: 'localhost', cloud: 'localhost' });
  const other = await freshOrg('other2');
  assert.equal((await api(`/run-route?sessionId=${localTest}`, { token: other.token })).status, 404, 'a test of another organization');
});

test('Firefox: the cloud unless a computer has it; BrowserStack: the cloud drives it', async () => {
  const fox = await route(owner.token, '?engines=firefox');
  assert.deepEqual({ place: fox.place, reason: fox.reason }, { place: 'cloud', reason: 'engine-missing' }, 'the computer is online: what it lacks is the browser');
  await jobs.registerWorker({ orgId: owner.org.id, kind: 'desktop', name: HOST, hostname: HOST, workerId: computer.id, capabilities: { evidence: 'device', jobEvidence: true, engines: ['chromium', 'firefox'] } });
  assert.equal((await route(owner.token, '?engines=firefox')).place, 'computer');
  const grid = await route(owner.token, '?grid=1');
  assert.deepEqual({ place: grid.place, kind: grid.kind }, { place: 'cloud', kind: 'hosted' });
});

test('a started run is queued for either side, in the asker\'s name; a teammate\'s computer is told to upload its pictures', async () => {
  const run = await api(`/sessions/${publicTest}/run`, { method: 'POST', token: mate.token, body: {} });
  assert.equal(run.status, 201, run.text);
  let job;
  for (let i = 0; i < 40 && !job; i++) { job = await jobs.getJobForRun(run.data.run.id); if (!job) await new Promise(r => setTimeout(r, 50)); }
  assert.deepEqual({ kind: job.kind_required, by: job.requested_by, ownOnly: job.own_only }, { kind: 'any', by: mate.user.id, ownOnly: false });
  // The owner's computer takes it (the asker has none online), through the worker's own lease call.
  const key = (await api('/orgs/current/api-keys', { method: 'POST', token: owner.token, body: { name: 'desk', kind: 'worker' } })).data;
  const workerToken = key.token || key.key || key.apiKey?.token;
  const lease = await api(`/workers/${computer.id}/lease`, { method: 'POST', token: workerToken, body: {} });
  assert.equal(lease.status, 200, lease.text);
  assert.equal(lease.data.job.id, job.id);
  assert.equal(lease.data.job.evidence, 'cloud', 'the asker is somebody else: pictures are uploaded');
  await jobs.complete(job.id, computer.id, { status: 'completed' });
  // The computer's own person: pictures are uploaded by default too.
  const own = await api(`/sessions/${publicTest}/run`, { method: 'POST', token: owner.token, body: {} });
  let ownJob;
  for (let i = 0; i < 40 && !ownJob; i++) { ownJob = await jobs.getJobForRun(own.data.run.id); if (!ownJob) await new Promise(r => setTimeout(r, 50)); }
  const lease2 = await api(`/workers/${computer.id}/lease`, { method: 'POST', token: workerToken, body: {} });
  assert.equal(lease2.data.job.id, ownJob.id); assert.equal(lease2.data.job.evidence, 'cloud');
  const page = await api(`/runs/${own.data.run.id}`, { token: owner.token });
  assert.equal(page.data.run.worker_name, HOST, 'the run says which computer took it');
  await jobs.complete(ownJob.id, computer.id, { status: 'completed' });
  assert.ok(CLOUD_GRACE_SECONDS > 0);
});

test('a batch is queued test by test in the asker\'s name, for either side (queue mode)', async () => {
  const tag = `route-${stamp}`;
  await query(`UPDATE sessions SET tags = ARRAY[$2]::text[] WHERE id = $1`, [publicTest, tag]);
  const env = await api('/environments', { method: 'POST', token: owner.token, body: { name: `route-env-${stamp}` } });
  const batch = await api('/runs/batch', { method: 'POST', token: mate.token, body: { tag, environmentId: env.data.environment.id } });
  assert.equal(batch.status, 201, batch.text);
  let rows = [];
  for (let i = 0; i < 60 && rows.length === 0; i++) {
    ({ rows } = await query(`SELECT j.kind_required, j.requested_by, r.status, r.failure_reason FROM runs r LEFT JOIN jobs j ON j.run_id = r.id WHERE r.batch_id = $1`, [batch.data.batchId]));
    if (!rows.length || rows.some(r => !r.kind_required && r.status === 'queued')) { rows = []; await new Promise(r => setTimeout(r, 100)); }
  }
  assert.ok(rows.length >= 1, 'the batch has runs');
  for (const r of rows) assert.deepEqual({ kind: r.kind_required, by: r.requested_by, failure: r.failure_reason }, { kind: 'any', by: mate.user.id, failure: null });
  await query(`UPDATE jobs SET status = 'failed', completed_at = NOW() WHERE run_id IN (SELECT id FROM runs WHERE batch_id = $1)`, [batch.data.batchId]);
});

test('a worker\'s picture is kept, and only a plain file of its own run can be removed, never another run\'s', async () => {
  const run = await api(`/sessions/${publicTest}/run`, { method: 'POST', token: owner.token, body: {} });
  const runId = run.data.run.id;
  let job;
  for (let i = 0; i < 40 && !job; i++) { job = await jobs.getJobForRun(runId); if (!job) await new Promise(r => setTimeout(r, 50)); }
  const key = (await api('/orgs/current/api-keys', { method: 'POST', token: owner.token, body: { name: 'desk2', kind: 'worker' } })).data;
  const workerToken = key.token || key.key || key.apiKey?.token;
  const lease = await api(`/workers/${computer.id}/lease`, { method: 'POST', token: workerToken, body: {} });
  assert.equal(lease.data.job.id, job.id);
  const fence = { 'X-Job-Id': job.id, 'X-Job-Attempt': String(lease.data.job.attempts), 'Content-Type': 'image/png' };
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
  assert.equal((await api(`/workers/jobs/${job.id}/screenshots/step-001.png`, { method: 'POST', token: workerToken, headers: fence, raw: png })).status, 201, 'kept');

  // Only a picture of the run being acted on is removed, and only a plain image file name.
  const storage = await import('../services/storageService.js');
  const fs = await import('fs'); const path = await import('path');
  const dir = process.env.SCREENSHOTS_DIR || '/tmp/qa-screenshots';
  const other = (await api(`/sessions/${publicTest}/run`, { method: 'POST', token: owner.token, body: {} })).data.run.id;
  await storage.putScreenshot(other, 'step-001.png', png);
  await storage.putScreenshot(runId, 'step-003.png', png);
  const otherFile = path.join(dir, other, 'step-001.png'), ownFile = path.join(dir, runId, 'step-003.png');
  if (!storage.isS3Configured()) assert.equal(fs.existsSync(otherFile) && fs.existsSync(ownFile), true);
  assert.equal(await storage.removeScreenshot(runId, `${other}/step-001.png`), false);
  assert.equal(await storage.removeScreenshot(runId, `../${other}/step-001.png`), false);
  assert.equal(await storage.removeScreenshot(runId, '..'), false);
  assert.equal(await storage.removeScreenshot(runId, '../x.png'), false);
  assert.equal(await storage.removeScreenshot('not-a-run', 'step-001.png'), false);
  if (!storage.isS3Configured()) assert.equal(fs.existsSync(otherFile), true, 'another run\'s picture is untouched');
  assert.equal(await storage.removeScreenshot(runId, 'step-003.png'), true);
  if (!storage.isS3Configured()) assert.equal(fs.existsSync(ownFile), false, 'this run\'s own picture is the one removed');
  assert.equal(await storage.removeScreenshot(other, 'step-001.png'), true);
  await query(`UPDATE jobs SET status = 'failed', completed_at = NOW() WHERE run_id = $1 AND status = 'queued'`, [other]);
  await jobs.complete(job.id, computer.id, { status: 'completed' });
});

test('nothing that can take a run: refused with the reason, and no run is left behind', async () => {
  const o = await freshOrg('nowhere');
  const p = await api('/projects', { method: 'POST', token: o.token, body: { name: 'Nowhere', baseUrl: 'https://example.com' } }); assert.equal(p.status, 201, p.text);
  const local = await record(o.token, p.data.project.id, 'On this computer', 'http://localhost:9/'), open = await record(o.token, p.data.project.id, 'Anywhere', 'https://example.com/');
  const start = (id, body = {}) => api(`/sessions/${id}/run`, { method: 'POST', token: o.token, body });
  const a = await start(local); assert.deepEqual([a.status, a.data.code], [409, 'NO_WORKER'], a.text); assert.match(a.data.error, /localhost/);
  // The server's own runner is not there (this process decides, so the setting of the test server is put aside).
  const was = process.env.RUNNERS_ON_DEMAND; delete process.env.RUNNERS_ON_DEMAND;
  const { deps } = await import('../services/runnerPresence.js'), ask = deps.query; deps.query = async () => ({ rows: [{ online: false }] });
  try {
    const r = await route(o.token, `?sessionId=${open}`); assert.deepEqual([r.place, r.reason], ['none', 'runner-off']);
    for (const x of [await start(open), await start(open, { execution: 'hosted' }), await api('/runs/batch', { method: 'POST', token: o.token, body: { all: true, projectIds: [p.data.project.id] } })]) {
      assert.deepEqual([x.status, x.data.code], [409, 'NO_WORKER'], x.text); assert.match(x.data.error, /runner is not running/);
    }
  } finally { deps.query = ask; if (was !== undefined) process.env.RUNNERS_ON_DEMAND = was; }
  assert.equal((await query('SELECT COUNT(*)::int AS n FROM runs WHERE session_id = ANY($1)', [[local, open]])).rows[0].n, 0);
  // A computer that is known but closed: the run for it waits, and the answer says so.
  await query("INSERT INTO workers (org_id, name, kind, last_seen_at) VALUES ($1, $2, 'desktop', NOW() - interval '1 day')", [o.org.id, `Closed-${stamp}`]);
  assert.equal((await start(local)).status, 201);
});
