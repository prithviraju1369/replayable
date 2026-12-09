// Queue semantics against the real database: org isolation of leases, hosted pool
// takes only hosted/any jobs, heartbeat, completion, and lease reaping.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import * as jobs from './jobService.js';

const stamp = Date.now().toString(36);
const orgIds = [];

async function makeOrgWithRun(label) {
  const { rows: [org] } = await query(`INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id`, [label, `e2e-${label}-${stamp}`]);
  orgIds.push(org.id);
  const { rows: [project] } = await query(`INSERT INTO projects (name, org_id) VALUES ($1, $2) RETURNING id`, [`${label} project`, org.id]);
  const { rows: [session] } = await query(`INSERT INTO sessions (project_id, title, status) VALUES ($1, 's', 'completed') RETURNING id`, [project.id]);
  const { rows: [run] } = await query(`INSERT INTO runs (session_id, status) VALUES ($1, 'queued') RETURNING id, session_id`, [session.id]);
  return { org, project, session, run };
}

after(async () => {
  if (orgIds.length) await query('DELETE FROM organizations WHERE id = ANY($1)', [orgIds]);
});

test('an org worker leases only its own org\'s jobs; the hosted pool leases hosted/any jobs from anyone', async () => {
  const a = await makeOrgWithRun('alpha');
  const b = await makeOrgWithRun('beta');
  const wa = await jobs.registerWorker({ orgId: a.org.id, kind: 'local', name: 'alpha laptop' });
  const hosted = await jobs.registerWorker({ orgId: null, kind: 'hosted', name: 'pool-1' });

  const ja = await jobs.enqueue({ orgId: a.org.id, runId: a.run.id, payload: { runId: a.run.id }, kindRequired: 'local' });
  const jb = await jobs.enqueue({ orgId: b.org.id, runId: b.run.id, payload: { runId: b.run.id }, kindRequired: 'hosted' });

  const hostedFirst = await jobs.leaseNext(hosted);
  assert.equal(hostedFirst.id, jb.id, 'hosted pool must skip the local-only job');
  const hostedAgain = await jobs.leaseNext(hosted);
  assert.equal(hostedAgain, null);

  const leased = await jobs.leaseNext(wa);
  assert.equal(leased.id, ja.id);
  assert.equal(leased.status, 'leased');
  assert.equal(leased.attempts, 1);
  const { rows: [run] } = await query('SELECT worker_id, execution FROM runs WHERE id = $1', [a.run.id]);
  assert.equal(run.worker_id, wa.id);
  assert.equal(run.execution, 'local');

  const running = await jobs.markRunning(ja.id, wa.id);
  assert.equal(running.status, 'running');
  assert.ok(await jobs.heartbeat(ja.id, wa.id));
  assert.equal(await jobs.heartbeat(ja.id, hosted.id), null, 'another worker cannot heartbeat it');
  const done = await jobs.complete(ja.id, wa.id, { status: 'completed' });
  assert.equal(done.status, 'completed');
  assert.ok(done.completed_at);
});

test('hasOnlineLocalWorker and listWorkers reflect recent heartbeats', async () => {
  const c = await makeOrgWithRun('gamma');
  assert.equal(await jobs.hasOnlineLocalWorker(c.org.id), false);
  const w = await jobs.registerWorker({ orgId: c.org.id, kind: 'desktop', name: 'desk' });
  assert.equal(await jobs.hasOnlineLocalWorker(c.org.id), true);
  await query(`UPDATE workers SET last_seen_at = NOW() - interval '10 minutes' WHERE id = $1`, [w.id]);
  assert.equal(await jobs.hasOnlineLocalWorker(c.org.id), false);
  const listed = await jobs.listWorkers(c.org.id);
  assert.equal(listed.length, 1);
  assert.equal(listed[0].online, false);
  await jobs.touchWorker(w.id);
  assert.equal((await jobs.listWorkers(c.org.id))[0].online, true);
});

test('reaper: an expired lease is requeued, then failed (with its run) once attempts run out', async () => {
  const d = await makeOrgWithRun('delta');
  const w = await jobs.registerWorker({ orgId: d.org.id, kind: 'ci', name: 'ci-1' });
  const j = await jobs.enqueue({ orgId: d.org.id, runId: d.run.id, payload: {}, kindRequired: 'any' });
  await jobs.leaseNext(w);
  await query(`UPDATE jobs SET lease_expires_at = NOW() - interval '1 minute' WHERE id = $1`, [j.id]);
  await jobs.reapExpiredLeases();
  let cur = await jobs.getJob(j.id);
  assert.equal(cur.status, 'queued');
  assert.equal(cur.worker_id, null);

  await jobs.leaseNext(w); // attempt 2 of max 2
  await query(`UPDATE jobs SET lease_expires_at = NOW() - interval '1 minute' WHERE id = $1`, [j.id]);
  await jobs.reapExpiredLeases();
  cur = await jobs.getJob(j.id);
  assert.equal(cur.status, 'failed');
  const { rows: [run] } = await query('SELECT status FROM runs WHERE id = $1', [d.run.id]);
  assert.equal(run.status, 'failed');
});

test('hosted pool honours the per-org cap (CLOUD_RUNS_AT_ONCE) and moves on to other orgs', async () => {
  const before = process.env.CLOUD_RUNS_AT_ONCE;
  process.env.CLOUD_RUNS_AT_ONCE = '2';
  try {
    const busy = await makeOrgWithRun('cap-busy');
    const quiet = await makeOrgWithRun('cap-quiet');
    const anotherRun = async (o) => (await query(`INSERT INTO runs (session_id, status) VALUES ($1, 'queued') RETURNING id`, [o.session.id])).rows[0];
    const pool = [];
    for (const n of ['a', 'b', 'c', 'd']) pool.push(await jobs.registerWorker({ orgId: null, kind: 'hosted', name: `pool-${n}` }));

    const b = [await jobs.enqueue({ orgId: busy.org.id, runId: busy.run.id, payload: {}, kindRequired: 'hosted' })];
    for (let i = 0; i < 2; i++) b.push(await jobs.enqueue({ orgId: busy.org.id, runId: (await anotherRun(busy)).id, payload: {}, kindRequired: 'hosted' }));
    const q = await jobs.enqueue({ orgId: quiet.org.id, runId: quiet.run.id, payload: {}, kindRequired: 'hosted' });

    assert.equal((await jobs.leaseNext(pool[0])).id, b[0].id);
    assert.equal((await jobs.leaseNext(pool[1])).id, b[1].id, 'two in flight are allowed');
    assert.equal((await jobs.leaseNext(pool[2])).id, q.id, 'the third job of the busy org waits: the pool moves on to the other org');
    assert.equal(await jobs.leaseNext(pool[3]), null);

    await jobs.complete(b[0].id, pool[0].id, { status: 'completed' });
    assert.equal((await jobs.leaseNext(pool[3])).id, b[2].id, 'the slot frees up when a job completes');
  } finally {
    if (before === undefined) delete process.env.CLOUD_RUNS_AT_ONCE; else process.env.CLOUD_RUNS_AT_ONCE = before;
  }
});

test('attempt fencing: once the job is leased again, the first attempt can no longer start, heartbeat or complete it', async () => {
  const e = await makeOrgWithRun('fence');
  const w = await jobs.registerWorker({ orgId: e.org.id, kind: 'local', name: 'sleepy laptop' });
  const j = await jobs.enqueue({ orgId: e.org.id, runId: e.run.id, payload: {}, kindRequired: 'any' });
  const first = await jobs.leaseNext(w);
  assert.equal(first.attempts, 1);
  assert.ok(await jobs.markRunning(j.id, w.id, 1));
  // The laptop sleeps past its lease; the reaper requeues and the same worker row leases it again.
  await query(`UPDATE jobs SET lease_expires_at = NOW() - interval '1 minute' WHERE id = $1`, [j.id]);
  await jobs.reapExpiredLeases();
  assert.equal(jobs.isCurrentAttempt(await jobs.getJob(j.id), { attempt: 1, runId: e.run.id }), false, 'requeued: nobody holds it');
  const second = await jobs.leaseNext(w);
  assert.equal(second.attempts, 2);
  assert.equal(await jobs.markRunning(j.id, w.id, 1), null);
  assert.equal(await jobs.heartbeat(j.id, w.id, 1), null);
  assert.equal(await jobs.complete(j.id, w.id, { status: 'completed', attempt: 1 }), null);
  assert.equal(jobs.isCurrentAttempt(await jobs.getJob(j.id), { attempt: 2, runId: e.run.id }), true);
  assert.ok(await jobs.heartbeat(j.id, w.id, 2));
  // A job that fails without the run having finished fails the run with the reason.
  assert.ok(await jobs.complete(j.id, w.id, { status: 'failed', error: 'browser crashed', attempt: 2 }));
  const { rows: [run] } = await query('SELECT status, failure_reason FROM runs WHERE id = $1', [e.run.id]);
  assert.equal(run.status, 'failed');
  assert.match(run.failure_reason, /browser crashed/);
});

test('lease by run id: a one-shot worker takes only the run it asked for and leaves the rest queued', async () => {
  const f = await makeOrgWithRun('oneshot');
  const { rows: [other] } = await query(`INSERT INTO runs (session_id, status) VALUES ($1, 'queued') RETURNING id`, [f.session.id]);
  const w = await jobs.registerWorker({ orgId: f.org.id, kind: 'ci', name: 'cli-oneshot' });
  const older = await jobs.enqueue({ orgId: f.org.id, runId: f.run.id, payload: {}, kindRequired: 'local' });
  const mine = await jobs.enqueue({ orgId: f.org.id, runId: other.id, payload: {}, kindRequired: 'local' });
  const leased = await jobs.leaseNext(w, { runId: other.id });
  assert.equal(leased.id, mine.id);
  assert.equal(await jobs.leaseNext(w, { runId: other.id }), null);
  assert.equal((await jobs.getJob(older.id)).status, 'queued');
});

// ── BrowserStack jobs: parallels, and secrets never outliving a job ─────────────────────
const SECRET_PAYLOAD = (runId, extra = {}) => ({
  runId, actions: [{ id: 'a', sequence: 1, action_type: 'wait' }], variables: { PASSWORD: 'hunter2' }, basicAuth: { username: 'u', password: 'p' },
  requestHeaders: { 'x-bypass': 't' }, figmaConfig: { token: 'f' }, proxy: { server: 'http://p:1', password: 'pp' },
  grid: { provider: 'browserstack', id: 'edge-win11', username: 'bs_user', accessKey: 'bs_key' }, ...extra,
});
async function payloadOf(jobId) { return (await query('SELECT payload, status FROM jobs WHERE id = $1', [jobId])).rows[0]; }
function assertScrubbed(payload) {
  for (const k of ['variables', 'basicAuth', 'requestHeaders', 'figmaConfig', 'proxy']) assert.equal(payload[k], undefined, k);
  assert.equal(payload.grid.accessKey, undefined); assert.equal(payload.grid.username, undefined);
  assert.equal(payload.grid.provider, 'browserstack', 'the target stays');
  assert.ok(Array.isArray(payload.actions), 'the steps stay (the matrix reads them)');
}
async function addRun(o) {
  return (await query(`INSERT INTO runs (session_id, status) VALUES ($1, 'queued') RETURNING id, session_id`, [o.session.id])).rows[0];
}

test('BrowserStack jobs are leased only up to the organization\'s parallels (1 when unknown); other jobs are not held back', async () => {
  const o = await makeOrgWithRun('gridcap');
  const w = await jobs.registerWorker({ orgId: o.org.id, kind: 'local', name: 'gridcap laptop' });
  const r2 = await addRun(o); const r3 = await addRun(o); const r4 = await addRun(o);
  const g1 = await jobs.enqueue({ orgId: o.org.id, runId: o.run.id, payload: SECRET_PAYLOAD(o.run.id), kindRequired: 'local' });
  const g2 = await jobs.enqueue({ orgId: o.org.id, runId: r2.id, payload: SECRET_PAYLOAD(r2.id), kindRequired: 'local' });
  const plain = await jobs.enqueue({ orgId: o.org.id, runId: r3.id, payload: { runId: r3.id }, kindRequired: 'local' });
  const g3 = await jobs.enqueue({ orgId: o.org.id, runId: r4.id, payload: SECRET_PAYLOAD(r4.id), kindRequired: 'local' });

  assert.equal((await jobs.leaseNext(w)).id, g1.id);
  assert.equal((await jobs.leaseNext(w)).id, plain.id, 'the second BrowserStack job waits; an ordinary job behind it does not');
  assert.equal(await jobs.leaseNext(w), null, 'no parallel is free');
  // The stored BrowserStack account says two parallels: one more may start, not two.
  await query(`UPDATE organizations SET settings = settings || '{"browserstack_plan":{"parallelsMax":2}}'::jsonb WHERE id = $1`, [o.org.id]);
  assert.equal((await jobs.leaseNext(w)).id, g2.id);
  assert.equal(await jobs.leaseNext(w), null);
  // A finished session frees its parallel.
  await jobs.complete(g1.id, w.id, { status: 'completed' });
  assert.equal((await jobs.leaseNext(w)).id, g3.id);
  assertScrubbed((await payloadOf(g1.id)).payload);
});

test('the payload is scrubbed in every way a job ends: reaped, never taken, and left behind by a failed run', async () => {
  // Reaped after the allowed attempts.
  const a = await makeOrgWithRun('scrub-reap');
  const wa = await jobs.registerWorker({ orgId: a.org.id, kind: 'local', name: 'scrub-reap laptop' });
  const ja = await jobs.enqueue({ orgId: a.org.id, runId: a.run.id, payload: SECRET_PAYLOAD(a.run.id), kindRequired: 'local' });
  await query('UPDATE jobs SET max_attempts = 1 WHERE id = $1', [ja.id]);
  await jobs.leaseNext(wa);
  await query(`UPDATE jobs SET lease_expires_at = NOW() - interval '1 second' WHERE id = $1`, [ja.id]);
  await jobs.reapExpiredLeases();
  const reaped = await payloadOf(ja.id);
  assert.equal(reaped.status, 'failed'); assertScrubbed(reaped.payload);

  // Never taken by any worker: ended after the allowed time, with its run and the reason.
  const b = await makeOrgWithRun('scrub-stale');
  const jb = await jobs.enqueue({ orgId: b.org.id, runId: b.run.id, payload: SECRET_PAYLOAD(b.run.id), kindRequired: 'local' });
  const fresh = await addRun(b);
  const jfresh = await jobs.enqueue({ orgId: b.org.id, runId: fresh.id, payload: SECRET_PAYLOAD(fresh.id), kindRequired: 'local' });
  await query(`UPDATE jobs SET created_at = NOW() - interval '25 hours' WHERE id = $1`, [jb.id]);
  assert.equal(await jobs.expireStaleQueuedJobs({ hours: 0 }), 0, '0 = never');
  await jobs.expireStaleQueuedJobs({ hours: 24 });
  const stale = await payloadOf(jb.id);
  assert.equal(stale.status, 'failed'); assertScrubbed(stale.payload);
  const { rows: [staleRun] } = await query('SELECT status, failure_reason FROM runs WHERE id = $1', [b.run.id]);
  assert.equal(staleRun.status, 'failed'); assert.match(staleRun.failure_reason, /No worker picked this run up within 24 hours/);
  const untouched = await payloadOf(jfresh.id);
  assert.equal(untouched.status, 'queued'); assert.equal(untouched.payload.grid.accessKey, 'bs_key', 'a job still waiting keeps what its worker needs');

  // A run failed some other way (could not be queued properly, given up on): its waiting job ends with it.
  await jobs.failRunIfUnfinished(fresh.id, 'The run could not be queued: test');
  const left = await payloadOf(jfresh.id);
  assert.equal(left.status, 'failed'); assertScrubbed(left.payload);
  const w = await jobs.registerWorker({ orgId: b.org.id, kind: 'local', name: 'scrub-stale laptop' });
  assert.equal(await jobs.leaseNext(w), null, 'no worker picks up a run that is over');
});
