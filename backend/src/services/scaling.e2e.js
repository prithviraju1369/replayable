// Runners on their own servers, against the real database and the running backend
// (BACKEND_PORT): handing a job back, deregistering, pictures uploaded with the system key,
// and the scaling signal. Each test makes its own organizations and removes them.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import * as jobs from './jobService.js';
import { collectScalingSignal } from './scalingService.js';

const BASE = `http://localhost:${process.env.BACKEND_PORT || 5000}/api`;
const KEY = process.env.RUNNER_KEY;
const stamp = Date.now().toString(36);
const orgIds = [], workerIds = [];

async function makeOrg(label) {
  const { rows: [org] } = await query(`INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id`, [label, `scale-${label}-${stamp}`]);
  orgIds.push(org.id);
  const { rows: [project] } = await query(`INSERT INTO projects (name, org_id) VALUES ($1, $2) RETURNING id`, [`${label} project`, org.id]);
  const { rows: [session] } = await query(`INSERT INTO sessions (project_id, title, status) VALUES ($1, 's', 'completed') RETURNING id`, [project.id]);
  return { org, project, session };
}
async function queueRun(o, kind = 'hosted') {
  const { rows: [run] } = await query(`INSERT INTO runs (session_id, status) VALUES ($1, 'queued') RETURNING id`, [o.session.id]);
  const job = await jobs.enqueue({ orgId: o.org.id, runId: run.id, payload: { runId: run.id, variables: { A: '1' } }, kindRequired: kind });
  return { run, job };
}
async function hostedWorker(name, capabilities = {}) {
  const w = await jobs.registerWorker({ orgId: null, kind: 'hosted', name: `${name}-${stamp}`, hostname: name, capabilities });
  workerIds.push(w.id); return w;
}
// Leases until it gets THIS organization's job (other suites' jobs may sit in the same queue).
async function leaseFor(worker, runId) { return jobs.leaseNext(worker, { runId }); }
const call = async (method, path, { body, headers = {}, raw = null, key = KEY } = {}) => {
  const res = await fetch(BASE + path, { method, headers: { Authorization: `Bearer ${key}`, ...(raw ? {} : { 'Content-Type': 'application/json' }), ...headers }, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
  return { status: res.status, data: await res.json().catch(() => ({})) };
};
const fence = (job) => ({ 'X-Job-Id': job.id, 'X-Job-Attempt': String(job.attempts) });

after(async () => {
  if (workerIds.length) await query('DELETE FROM workers WHERE id = ANY($1)', [workerIds]);
  if (orgIds.length) await query('DELETE FROM organizations WHERE id = ANY($1)', [orgIds]);
});

test('release: a job in flight goes back to the queue at once, keeps its try, and the old attempt is fenced out', async () => {
  const o = await makeOrg('release');
  const { run, job } = await queueRun(o);
  const w1 = await hostedWorker('rel-a'), w2 = await hostedWorker('rel-b');
  const first = await leaseFor(w1, run.id);
  assert.equal(first.id, job.id); assert.equal(first.attempts, 1);
  await jobs.markRunning(first.id, w1.id, 1);
  await query(`INSERT INTO run_results (run_id, sequence, status) VALUES ($1, 1, 'passed')`, [run.id]);

  // No fence, or another attempt's fence: refused.
  assert.equal((await call('POST', `/workers/jobs/${job.id}/release`, { body: {} })).status, 400);
  const wrong = await call('POST', `/workers/jobs/${job.id}/release`, { body: {}, headers: { 'X-Job-Id': job.id, 'X-Job-Attempt': '7' } });
  assert.equal(wrong.status, 409); assert.equal(wrong.data.code, 'STALE_ATTEMPT');

  const rel = await call('POST', `/workers/jobs/${job.id}/release`, { body: { reason: 'stopping' }, headers: fence(first) });
  assert.equal(rel.status, 200); assert.equal(rel.data.job.status, 'queued');
  assert.equal(rel.data.job.attempts, 1); assert.equal(rel.data.job.max_attempts, 3, 'the try it used is given back');
  const { rows: [row] } = await query('SELECT status, worker_id, lease_expires_at, payload FROM jobs WHERE id = $1', [job.id]);
  assert.equal(row.status, 'queued'); assert.equal(row.worker_id, null); assert.equal(row.lease_expires_at, null);
  assert.deepEqual(row.payload.variables, { A: '1' }, 'the payload is still whole for the next worker');
  const { rows: [r] } = await query('SELECT status FROM runs WHERE id = $1', [run.id]);
  assert.equal(r.status, 'queued', 'the run is not failed by a hand-back');

  // The old holder can do nothing more with it.
  for (const path of ['heartbeat', 'complete', 'release']) {
    const again = await call('POST', `/workers/jobs/${job.id}/${path}`, { body: { status: 'completed' }, headers: fence(first) });
    assert.equal(again.status, 409, path);
  }
  const lateResult = await call('PUT', `/runs/${run.id}/results`, { body: { result: { sequence: 2, status: 'passed' } }, headers: fence(first) });
  assert.equal(lateResult.status, 409);

  // Another runner takes it as attempt 2 and starts from a clean slate.
  const second = await leaseFor(w2, run.id);
  assert.equal(second.id, job.id); assert.equal(second.attempts, 2);
  const { rows: results } = await query('SELECT 1 FROM run_results WHERE run_id = $1', [run.id]);
  assert.equal(results.length, 0);
  assert.ok(await jobs.complete(second.id, w2.id, { status: 'completed', attempt: 2 }));
});

test('release: a job handed back again and again is ended with its run instead of going round for ever', async () => {
  const o = await makeOrg('bounce');
  const { run, job } = await queueRun(o);
  const w = await hostedWorker('bounce');
  let last;
  for (let i = 1; i <= jobs.HAND_BACK_ATTEMPT_LIMIT; i++) {
    const leased = await leaseFor(w, run.id);
    assert.ok(leased, `attempt ${i} is leased`);
    last = await jobs.release(job.id, w.id, leased.attempts);
  }
  assert.equal(last.status, 'failed');
  const { rows: [r] } = await query('SELECT status, failure_reason FROM runs WHERE id = $1', [run.id]);
  assert.equal(r.status, 'failed'); assert.match(r.failure_reason, /stopped several times/);
  const { rows: [j] } = await query('SELECT payload FROM jobs WHERE id = $1', [job.id]);
  assert.equal(j.payload.variables, undefined, 'the ended job keeps no secrets');
  assert.equal(await leaseFor(w, run.id), null);
});

test('deregister: refused while the worker holds a job, then removes its row; a draining worker is flagged; vanished hosted workers are pruned', async () => {
  const o = await makeOrg('dereg');
  const { run } = await queueRun(o);
  const reg = await call('POST', '/workers/register', { body: { name: `dereg-${stamp}`, hostname: 'dereg', capabilities: { runner: `dereg-${stamp}`, slots: 1 } } });
  assert.equal(reg.status, 201); const w = reg.data.worker; workerIds.push(w.id);
  const leased = await leaseFor(w, run.id);
  const busy = await call('POST', `/workers/${w.id}/deregister`);
  assert.equal(busy.status, 409); assert.equal(busy.data.code, 'WORKER_BUSY');
  assert.equal((await call('POST', `/workers/${w.id}/heartbeat`, { body: { draining: true } })).status, 200);
  const { rows: [flag] } = await query('SELECT capabilities FROM workers WHERE id = $1', [w.id]);
  assert.equal(flag.capabilities.draining, true); assert.equal(flag.capabilities.slots, 1);
  await jobs.release(leased.id, w.id, leased.attempts);
  assert.equal((await call('POST', `/workers/${w.id}/deregister`)).status, 200);
  assert.equal(await jobs.getWorker(w.id), null);
  assert.equal((await call('POST', `/workers/${w.id}/deregister`)).status, 404);
  // Registering again under the same name clears nothing it should not: a fresh row, not draining.
  const back = await call('POST', '/workers/register', { body: { name: `dereg-${stamp}`, hostname: 'dereg', capabilities: { slots: 1 } } });
  workerIds.push(back.data.worker.id); assert.equal(back.data.worker.capabilities.draining, undefined);

  const gone = await hostedWorker('gone'), recent = await hostedWorker('recent');
  await query(`UPDATE workers SET last_seen_at = NOW() - interval '2 days' WHERE id = $1`, [gone.id]);
  await jobs.pruneHostedWorkers();
  assert.equal(await jobs.getWorker(gone.id), null); assert.ok(await jobs.getWorker(recent.id));
  // An organization's own worker is never pruned, however long it has been away.
  const own = await jobs.registerWorker({ orgId: o.org.id, kind: 'local', name: 'laptop' });
  await query(`UPDATE workers SET last_seen_at = NOW() - interval '30 days' WHERE id = $1`, [own.id]);
  await jobs.pruneHostedWorkers();
  assert.ok(await jobs.getWorker(own.id));
});

test('a hosted runner uploads its pictures with the system key: stored, served by the API, not counted as the organization\'s storage', async () => {
  const o = await makeOrg('shots');
  const { run, job } = await queueRun(o);
  const w = await hostedWorker('shots');
  const leased = await leaseFor(w, run.id);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('picture')]);
  const up = await call('POST', `/workers/jobs/${job.id}/screenshots/step-001.png`, { raw: png, headers: { ...fence(leased), 'Content-Type': 'image/png' } });
  assert.equal(up.status, 201); assert.equal(up.data.key, `${run.id}/step-001.png`);
  const notImage = await call('POST', `/workers/jobs/${job.id}/screenshots/step-002.png`, { raw: Buffer.from('<html>'), headers: { ...fence(leased), 'Content-Type': 'image/png' } });
  assert.equal(notImage.status, 400);
  const stale = await call('POST', `/workers/jobs/${job.id}/screenshots/step-003.png`, { raw: png, headers: { 'X-Job-Id': job.id, 'X-Job-Attempt': '9', 'Content-Type': 'image/png' } });
  assert.equal(stale.status, 409);
  // Reported the way a runner on the shared disk reports it; the run page loads it from the API.
  const res = await call('PUT', `/runs/${run.id}/results`, { body: { result: { sequence: 1, status: 'passed', screenshotPath: up.data.key } }, headers: fence(leased) });
  assert.equal(res.status, 200);
  const { rows: [rr] } = await query('SELECT screenshot_path, screenshot_storage FROM run_results WHERE run_id = $1', [run.id]);
  assert.deepEqual(rr, { screenshot_path: `${run.id}/step-001.png`, screenshot_storage: 'runner' });
  // The bare address opens nothing without a sign-in; the link in the results does.
  assert.equal((await fetch(`${BASE}/screenshots/${run.id}/step-001.png`)).status, 401);
  const link = (await call('GET', `/runs/${run.id}/results`)).data.results[0].screenshot_link;
  const got = await fetch(`${BASE.replace(/\/api$/, '')}${link}`, { redirect: 'follow' });
  assert.equal(got.status, 200); assert.deepEqual(Buffer.from(await got.arrayBuffer()), png);
  const { rows: usage } = await query(`SELECT 1 FROM usage_events WHERE org_id = $1 AND kind = 'evidence_bytes'`, [o.org.id]);
  assert.equal(usage.length, 0);
  await jobs.complete(job.id, w.id, { status: 'failed', error: 'test over', attempt: leased.attempts });
});

test('scaling signal: queued, running, wait, runners and slots; only the system key reads it; Prometheus carries the totals', async () => {
  const was = process.env.CLOUD_RUNS_AT_ONCE; process.env.CLOUD_RUNS_AT_ONCE = '2';
  const before = await collectScalingSignal();
  const big = await makeOrg('sig-big'), mid = await makeOrg('sig-mid'), small = await makeOrg('sig-small');
  const proRuns = []; for (let i = 0; i < 5; i++) proRuns.push(await queueRun(big));
  for (let i = 0; i < 3; i++) await queueRun(mid);
  await queueRun(small);
  await queueRun(big, 'local');                                       // for the team's own computer: not ours to scale for
  await query(`UPDATE jobs SET created_at = NOW() - interval '5 minutes' WHERE id = $1`, [proRuns[0].job.id]);
  const name = `sig-${stamp}`;
  const slots = [await hostedWorker(`${name}-1`, { runner: name, slots: 2, evidence: 'upload', agentSlots: 1 }), await hostedWorker(`${name}-2`, { runner: name, slots: 2, evidence: 'upload', agentSlots: 1 })];

  let s = await collectScalingSignal();
  assert.equal(s.jobs.queued - before.jobs.queued, 9, 'hosted jobs waiting, the local one left out');
  assert.equal(s.demandSlots - before.demandSlots, 2 + 2 + 1, 'every workspace is held to the limit of 2; the small one wants 1');
  assert.ok(s.jobs.oldestWaitSeconds >= 299);
  const mine = s.runners.list.find(r => r.name === name);
  assert.deepEqual(mine, { name, slots: 2, busy: 0, draining: false, evidence: 'upload', agentSlots: 1 });
  assert.equal(s.runners.live - before.runners.live, 1); assert.equal(s.runners.slots - before.runners.slots, 2);

  const leased = await leaseFor(slots[0], proRuns[0].run.id);
  s = await collectScalingSignal();
  assert.equal(s.jobs.running - before.jobs.running, 1);
  assert.equal(s.runners.list.find(r => r.name === name).busy, 1);
  assert.equal(s.demandSlots - before.demandSlots, 5, 'a job that moved from waiting to running is the same demand');

  // With no limit set, every waiting run is demand: 5 + 3 + 1 instead of 2 + 2 + 1.
  const limited = s.demandSlots; delete process.env.CLOUD_RUNS_AT_ONCE;
  assert.equal((await collectScalingSignal()).demandSlots - limited, 4, 'no limit: nothing held back');
  process.env.CLOUD_RUNS_AT_ONCE = '2';

  // A cloud agent run waiting counts too.
  const { rows: [user] } = await query(`INSERT INTO users (email, name) VALUES ($1, 'Sig') RETURNING id`, [`sig-${stamp}@example.com`]);
  await query(`INSERT INTO agent_cloud_runs (org_id, user_id, project_id, instruction, target_url) VALUES ($1, $2, $3, 'x', 'https://example.com/')`, [mid.org.id, user.id, mid.project.id]);
  s = await collectScalingSignal();
  assert.equal(s.agent.queued - before.agent.queued, 1);

  // Draining: still listed, no longer capacity.
  for (const w of slots) await jobs.markWorkerDraining(w.id);
  s = await collectScalingSignal();
  assert.equal(s.runners.list.find(r => r.name === name).draining, true);
  assert.equal(s.runners.live, before.runners.live);

  const api = await call('GET', '/metrics/scaling');
  assert.equal(api.status, 200); assert.ok(api.data.scaling.runners.list.some(r => r.name === name));
  assert.equal(typeof api.data.scaling.backlogPerRunner, 'number'); assert.equal(typeof api.data.scaling.desiredRunners, 'number');
  if (process.env.QA_DASHBOARD_KEY) assert.equal((await call('GET', '/metrics/scaling', { key: process.env.QA_DASHBOARD_KEY })).status, 403);
  const prom = await fetch(`${BASE}/metrics/prometheus`, { headers: { Authorization: `Bearer ${KEY}` } });
  const text = await prom.text();
  for (const line of ['qa_hosted_jobs_queued', 'qa_hosted_jobs_running', 'qa_hosted_jobs_oldest_wait_seconds', 'qa_hosted_runners_live', 'qa_hosted_runner_slots', 'qa_agent_cloud_runs_queued', 'qa_hosted_backlog_per_runner', 'qa_hosted_desired_runners', 'qa_jobs_queued']) assert.match(text, new RegExp(`^${line} [0-9.]+$`, 'm'));

  if (was === undefined) delete process.env.CLOUD_RUNS_AT_ONCE; else process.env.CLOUD_RUNS_AT_ONCE = was;
  await jobs.release(leased.id, slots[0].id, leased.attempts);
  await query(`DELETE FROM agent_cloud_runs WHERE user_id = $1`, [user.id]); await query('DELETE FROM users WHERE id = $1', [user.id]);
});
