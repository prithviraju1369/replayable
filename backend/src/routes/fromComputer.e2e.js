// One person signed in to the desktop app on two computers, end to end against the real
// database and the app in this process: a run started inside the app on one of them goes
// to that computer first, and when the other takes it, its pictures are uploaded so that
// the person sees them where they are.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';
import * as jobs from '../services/jobService.js';
import { FROM_COMPUTER_GRACE_SECONDS, FROM_COMPUTER_READY_SECONDS } from '../lib/runRoute.js';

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

async function api(path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
async function person(label, ownerToken = null) {
  const email = `e2e-from-${label}-${stamp}@example.test`; emails.push(email);
  if (!ownerToken) {
    const r = await api('/auth/register', { method: 'POST', body: { email, password: PASSWORD, orgName: `From ${label}`, name: label } });
    assert.equal(r.status, 201, r.text);
    return { token: r.data.token, org: r.data.org, user: r.data.user };
  }
  const inv = await api('/orgs/current/invitations', { method: 'POST', token: ownerToken, body: { email, role: 'member' } });
  const acc = await api(`/auth/invitations/${inv.data.token}/accept`, { method: 'POST', body: { password: PASSWORD, name: label } });
  assert.equal(acc.status, 200, acc.text);
  return { token: acc.data.token, user: acc.data.user };
}
async function computer(whose, name) {
  const made = (await api('/orgs/current/api-keys', { method: 'POST', token: owner.token, body: { name: `${name} (desktop app)`, kind: 'worker' } })).data;
  const key = made.token || made.key || made.apiKey?.token;
  const reg = await api('/workers/register', { method: 'POST', token: key, body: { name, kind: 'desktop', hostname: name, version: '1.1.23', capabilities: { evidence: 'device', jobEvidence: true, engines: ['chromium'] } } });
  assert.equal(reg.status, 201, reg.text);
  assert.deepEqual((await api('/workers/claim', { method: 'POST', token: whose.token, body: { hostname: name, workerKey: key } })).data, { ok: true, claimed: 1 });
  return { id: reg.data.worker.id, key, name };
}
const lease = (pc) => api(`/workers/${pc.id}/lease`, { method: 'POST', token: pc.key, body: {} });
const online = (pc, yes) => query(`UPDATE workers SET last_seen_at = NOW() - make_interval(secs => $2) WHERE id = $1`, [pc.id, yes ? 0 : 600]);
// Starts a run and waits until its job is in the queue.
async function start(who, body) {
  const run = await api(`/sessions/${testId}/run`, { method: 'POST', token: who.token, body });
  assert.equal(run.status, 201, run.text);
  let job = null;
  for (let i = 0; i < 60 && !job; i++) { job = await jobs.getJobForRun(run.data.run.id); if (!job) await new Promise(r => setTimeout(r, 50)); }
  assert.ok(job, 'queued');
  return job;
}
const done = (pc, job) => jobs.complete(job.id, pc.id, { status: 'completed' });

const owner = await person('owner');

const mate = await person('mate', owner.token);
const projectId = (await api('/projects', { method: 'POST', token: owner.token, body: { name: 'From' } })).data.project.id;
const s = await api('/sessions', { method: 'POST', token: owner.token, body: { projectId, title: 'public', metadata: { url: 'https://example.com/' } } });
const testId = s.data.session.id;
await api(`/sessions/${testId}/actions`, { method: 'PUT', token: owner.token, body: { actions: [{ sequence: 1, actionType: 'navigate', url: 'https://example.com/', locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() }] } });
await api(`/sessions/${testId}/complete`, { method: 'PUT', token: owner.token, body: {} });
const laptop = await computer(owner, `Laptop-${stamp}`);
const desk = await computer(owner, `Desk-${stamp}`);
const mates = await computer(mate, `Mates-${stamp}`);

test('started inside the app on the laptop: the laptop takes it, the person\'s other computer leaves it alone, and the pictures are kept online (the default)', async () => {
  await online(mates, false);
  const job = await start(owner, { execution: 'local', fromComputer: laptop.name.toUpperCase() });
  assert.equal(job.from_worker_id, laptop.id, 'the name is matched whatever its case');
  assert.equal((await lease(desk)).status, 204, 'the other computer of the same person waits');
  const got = await lease(laptop);
  assert.equal(got.status, 200, got.text);
  assert.equal(got.data.job.id, job.id);
  assert.equal(got.data.job.evidence, 'cloud', 'screenshots are kept online by default, also for the person at the computer');
  await done(laptop, job);
});

test('the laptop is busy: after its chance the other computer takes it, and uploads the pictures, because the person is not there', async () => {
  const job = await start(owner, { execution: 'local', fromComputer: laptop.name });
  assert.equal((await lease(desk)).status, 204);
  await query(`UPDATE jobs SET created_at = NOW() - make_interval(secs => $2) WHERE id = $1`, [job.id, FROM_COMPUTER_GRACE_SECONDS + 1]);
  const got = await lease(desk);
  assert.equal(got.status, 200, got.text);
  assert.equal(got.data.job.id, job.id);
  assert.equal(got.data.job.evidence, 'cloud');
  await done(desk, job);
});

test('the laptop\'s test engine is not online (it could not start): the other computer takes it at once, and uploads the pictures', async () => {
  await online(laptop, false);
  const job = await start(owner, { execution: 'local', fromComputer: laptop.name });
  assert.equal(job.from_worker_id, laptop.id);
  const got = await lease(desk);
  assert.equal(got.status, 200, got.text);
  assert.equal(got.data.job.id, job.id);
  assert.equal(got.data.job.evidence, 'cloud');
  await done(desk, job);
  await online(laptop, true);
});

test('started inside the app on a computer the platform has never seen (its engine never connected): another computer takes it at once and uploads the pictures', async () => {
  const job = await start(owner, { execution: 'local', fromComputer: 'CPC-never-connected' });
  assert.deepEqual({ worker: job.from_worker_id, name: job.from_computer }, { worker: null, name: 'CPC-never-connected' });
  const got = await lease(desk);
  assert.equal(got.status, 200, got.text);
  assert.equal(got.data.job.id, job.id);
  assert.equal(got.data.job.evidence, 'cloud', 'the person is at the other computer');
  await done(desk, job);
  // The name of somebody else's computer gives no first pick: any of the person's own takes it at once.
  const named = await start(owner, { execution: 'local', fromComputer: mates.name });
  assert.equal(named.from_worker_id, null);
  assert.equal((await lease(laptop)).data.job.id, named.id);
  await done(laptop, named);
});

test('started on the web, or with something that is not a name: nothing changes', async () => {
  for (const body of [{ execution: 'local' }, { execution: 'local', fromComputer: '   ' }, { execution: 'local', fromComputer: { not: 'a name' } }]) {
    const job = await start(owner, body);
    assert.deepEqual({ worker: job.from_worker_id, name: job.from_computer }, { worker: null, name: null }, JSON.stringify(body));
    const got = await lease(desk);
    assert.equal(got.status, 200, got.text);
    assert.equal(got.data.job.id, job.id);
    assert.equal(got.data.job.evidence, 'cloud', 'online by default');
    await done(desk, job);
  }
  // A run nobody in particular asked for (an organization key) carries no computer either.
  const key = (await api('/orgs/current/api-keys', { method: 'POST', token: owner.token, body: { name: 'pipeline', kind: 'org' } })).data;
  const keyed = await api(`/sessions/${testId}/run`, { method: 'POST', token: key.token || key.key || key.apiKey?.token, body: { execution: 'local', fromComputer: laptop.name } });
  assert.equal(keyed.status, 201, keyed.text);
  let job = null;
  for (let i = 0; i < 60 && !job; i++) { job = await jobs.getJobForRun(keyed.data.run.id); if (!job) await new Promise(r => setTimeout(r, 50)); }
  assert.deepEqual({ worker: job.from_worker_id, name: job.from_computer }, { worker: null, name: null });
  const got = await lease(desk);
  assert.equal(got.data.job.id, job.id);
  await done(desk, job);
});

test('what the dashboard says beforehand names the computer the run is started on', async () => {
  const route = async (qs) => (await api(`/run-route${qs}`, { token: owner.token })).data.route;
  assert.equal((await route(`?from=${encodeURIComponent(desk.name)}`)).computer.name, desk.name);
  assert.equal((await route(`?from=${encodeURIComponent(laptop.name)}`)).computer.name, laptop.name);
  // Its engine is not online: one of the person's other computers is named instead.
  await online(laptop, false);
  const other = await route(`?from=${encodeURIComponent(laptop.name)}`);
  assert.deepEqual({ place: other.place, name: other.computer.name, mine: other.computer.mine }, { place: 'computer', name: desk.name, mine: true });
  await online(laptop, true);
});

// Seen: the app on a person's second computer was still downloading the test browser when
// they pressed "Run again"; their first computer took the run a second later.
test('started on a computer that is still getting ready: nothing else takes the run while it waits, and that computer runs it when it connects', async () => {
  
  for (const pc of [laptop, desk, mates]) await online(pc, true);
  const name = `New-${stamp}`;
  const job = await start(owner, { fromComputer: name, fromComputerState: 'starting' });
  assert.equal(job.kind_required, 'any', 'the cloud may take it too, later');
  const left = (new Date(job.from_hold_until) - Date.now()) / 1000;
  assert.ok(left > FROM_COMPUTER_READY_SECONDS - 10 && left <= FROM_COMPUTER_READY_SECONDS + 1, `held for about ${FROM_COMPUTER_READY_SECONDS} s, got ${left}`);
  // Neither the person's other computers, nor a teammate's, nor the cloud, however long ago it was queued.
  await query(`UPDATE jobs SET created_at = NOW() - interval '60 seconds' WHERE id = $1`, [job.id]);
  for (const pc of [laptop, desk, mates]) assert.equal((await lease(pc)).status, 204, pc.name);
  // (A cloud lease narrowed to this run, so a job another suite left in the queue is never taken here.)
  const pool = await jobs.registerWorker({ orgId: null, kind: 'hosted', name: `pool-${stamp}` });
  assert.equal(await jobs.leaseNext(pool, { runId: job.run_id }), null, 'the cloud waits too');
  // The new computer registers: for a few seconds it is nobody's in particular, then the app claims it.
  const made = (await api('/orgs/current/api-keys', { method: 'POST', token: owner.token, body: { name: `${name} (desktop app)`, kind: 'worker' } })).data;
  const key = made.token || made.key || made.apiKey?.token;
  const reg = await api('/workers/register', { method: 'POST', token: key, body: { name, kind: 'desktop', hostname: name, version: '1.1.24', capabilities: { evidence: 'device', jobEvidence: true, engines: ['chromium'] } } });
  assert.equal(reg.status, 201, reg.text);
  const fresh = { id: reg.data.worker.id, key, name };
  assert.equal((await api('/workers/claim', { method: 'POST', token: owner.token, body: { hostname: name, workerKey: key } })).data.claimed, 1);
  const got = await lease(fresh);
  assert.equal(got.status, 200, got.text);
  assert.equal(got.data.job.id, job.id);
  assert.equal(got.data.job.evidence, 'cloud', 'online by default');
  await done(fresh, job);
  await online(fresh, false);
  await query('DELETE FROM workers WHERE id = $1', [pool.id]);
});

test('held for a computer that never gets ready: when the time is up the usual order applies again', async () => {
  const job = await start(owner, { fromComputer: `Never-${stamp}`, fromComputerState: 'starting' });
  assert.ok(job.from_hold_until);
  assert.equal((await lease(desk)).status, 204);
  await query(`UPDATE jobs SET from_hold_until = NOW() - interval '1 second' WHERE id = $1`, [job.id]);
  const got = await lease(desk);
  assert.equal(got.status, 200, got.text);
  assert.equal(got.data.job.id, job.id);
  assert.equal(got.data.job.evidence, 'cloud', 'the person is at the other computer: the pictures are uploaded');
  await done(desk, job);
});

test('no hold without the app\'s word, for a computer the platform sees online, for an organization key, or for a run only the cloud takes', async () => {
  // Started in the app on a computer that is simply not connected (no "getting ready"): as before, at once.
  const plain = await start(owner, { fromComputer: `Never-${stamp}` });
  assert.equal(plain.from_hold_until, null);
  assert.equal((await lease(desk)).data.job.id, plain.id);
  await done(desk, plain);
  // The app's word is older than the platform's: the computer is online, so it simply goes first.
  const seen = await start(owner, { fromComputer: laptop.name, fromComputerState: 'starting' });
  assert.equal(seen.from_hold_until, null);
  assert.equal((await lease(laptop)).data.job.id, seen.id);
  await done(laptop, seen);
  // A run only the cloud takes.
  const hosted = await start(owner, { execution: 'hosted', fromComputer: `Never-${stamp}`, fromComputerState: 'starting' });
  assert.deepEqual([hosted.kind_required, hosted.from_hold_until], ['hosted', null]);
  await query(`UPDATE jobs SET status = 'failed', completed_at = NOW() WHERE id = $1`, [hosted.id]);
  // An organization key has no computer of its own.
  const key = (await api('/orgs/current/api-keys', { method: 'POST', token: owner.token, body: { name: 'pipeline 2', kind: 'org' } })).data;
  const keyed = await api(`/sessions/${testId}/run`, { method: 'POST', token: key.token || key.key || key.apiKey?.token, body: { fromComputer: `Never-${stamp}`, fromComputerState: 'starting' } });
  assert.equal(keyed.status, 201, keyed.text);
  let job = null;
  for (let i = 0; i < 60 && !job; i++) { job = await jobs.getJobForRun(keyed.data.run.id); if (!job) await new Promise(r => setTimeout(r, 50)); }
  assert.equal(job.from_hold_until, null);
  assert.equal((await lease(desk)).data.job.id, job.id);
  await done(desk, job);
});

test('what the dashboard says beforehand: how long the run would wait for the computer that is getting ready, and where it goes after that', async () => {
  const route = async (qs) => (await api(`/run-route${qs}`, { token: owner.token })).data.route;
  const waiting = await route(`?from=${encodeURIComponent(`New2-${stamp}`)}&fromState=starting`);
  assert.deepEqual({ hold: waiting.hold, place: waiting.place, mine: waiting.computer.mine }, { hold: FROM_COMPUTER_READY_SECONDS, place: 'computer', mine: true });
  assert.equal((await route(`?from=${encodeURIComponent(`New2-${stamp}`)}`)).hold, 0);
  assert.equal((await route(`?from=${encodeURIComponent(laptop.name)}&fromState=starting`)).hold, 0, 'it is online');
  assert.equal((await route('')).hold, 0);
});

// Screenshots are kept online by default; a computer can be set to keep them to itself.
test('a computer set to keep its screenshots to itself: nothing is uploaded from it, whoever asked, and it is not a place for a teammate\'s run', async () => {
  
  for (const pc of [laptop, desk, mates]) await online(pc, true);
  // Only its own person, an owner or an admin may set it; and it is true or false.
  assert.equal((await api(`/workers/${laptop.id}`, { method: 'PUT', token: mate.token, body: { keepScreenshotsLocal: true } })).status, 403);
  assert.equal((await api(`/workers/${laptop.id}`, { method: 'PUT', token: owner.token, body: { keepScreenshotsLocal: 'yes' } })).status, 400);
  assert.equal((await api(`/workers/${laptop.id}`, { method: 'PUT', token: owner.token, body: {} })).status, 400);
  const set = await api(`/workers/${laptop.id}`, { method: 'PUT', token: owner.token, body: { keepScreenshotsLocal: true } });
  assert.deepEqual([set.status, set.data.worker.keep_screenshots_local, set.data.worker.shared], [200, true, true], 'the other switch is left as it was');
  assert.equal((await api('/workers', { token: owner.token })).data.workers.find(w => w.id === laptop.id).keep_screenshots_local, true);
  // The person's own run on it.
  const own = await start(owner, { execution: 'local', fromComputer: laptop.name });
  const got = await lease(laptop);
  assert.deepEqual([got.data.job.id, got.data.job.evidence], [own.id, 'device']);
  await done(laptop, own);
  // Started on the other computer while that one is offline: the laptop takes it and still keeps the pictures.
  await online(desk, false);
  const elsewhere = await start(owner, { execution: 'local', fromComputer: desk.name });
  const got2 = await lease(laptop);
  assert.deepEqual([got2.data.job.id, got2.data.job.evidence], [elsewhere.id, 'device']);
  await done(laptop, elsewhere);
  // A teammate's run: such a computer is no place for it (its pictures would not reach them); the teammate's own takes it.
  await online(desk, false);
  const theirs = await start(mate, { execution: 'local' });
  await query(`UPDATE jobs SET created_at = NOW() - interval '60 seconds' WHERE id = $1`, [theirs.id]);
  assert.equal((await lease(laptop)).status, 204, 'not the computer that keeps its screenshots');
  const got3 = await lease(mates);
  assert.deepEqual([got3.data.job.id, got3.data.job.evidence], [theirs.id, 'cloud']);
  await done(mates, theirs);
  // Switched back: online by default again.
  assert.equal((await api(`/workers/${laptop.id}`, { method: 'PUT', token: owner.token, body: { keepScreenshotsLocal: false } })).data.worker.keep_screenshots_local, false);
  const again = await start(owner, { execution: 'local', fromComputer: laptop.name });
  assert.equal((await lease(laptop)).data.job.evidence, 'cloud');
  await done(laptop, again);
  await online(desk, true);
});
