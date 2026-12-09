// Who takes a run, against the real database (migration 095, lib/runRoute.js): the
// asker's own computer first, a teammate's after its grace, the cloud when no computer
// can, and the rules that keep a run off a computer or out of the cloud altogether.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import * as jobs from './jobService.js';
import * as runService from './runService.js';
import { OWN_COMPUTER_GRACE_SECONDS, CLOUD_GRACE_SECONDS } from '../lib/runRoute.js';

const stamp = Date.now().toString(36);
const orgIds = [], userIds = [], hostedIds = [];

async function makeOrg(label) {
  const { rows: [org] } = await query(`INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id`, [label, `e2e-route-${label}-${stamp}`]);
  orgIds.push(org.id);
  const { rows: [project] } = await query(`INSERT INTO projects (name, org_id) VALUES ($1, $2) RETURNING id`, [`${label} project`, org.id]);
  const { rows: [session] } = await query(`INSERT INTO sessions (project_id, title, status) VALUES ($1, 's', 'completed') RETURNING id`, [project.id]);
  return { org, project, session };
}
async function makeUser(label) {
  const { rows: [u] } = await query(`INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id`, [`route-${label}-${stamp}@example.test`, label]);
  userIds.push(u.id);
  return u.id;
}
async function makeRun(ctx) {
  const { rows: [run] } = await query(`INSERT INTO runs (session_id, status) VALUES ($1, 'queued') RETURNING id, session_id, device_profile`, [ctx.session.id]);
  return run;
}
// A current desktop app by default: it uploads the pictures of a teammate's run (`jobEvidence`).
async function computer(ctx, name, { userId = null, shared = true, capabilities = {}, kind = 'desktop' } = {}) {
  const w = await jobs.registerWorker({ orgId: ctx.org.id, kind, name, hostname: name, capabilities: { jobEvidence: true, ...capabilities } });
  await query('UPDATE workers SET user_id = $2, shared = $3 WHERE id = $1', [w.id, userId, shared]);
  return jobs.getWorker(w.id);
}
async function cloudRunner(name) {
  const w = await jobs.registerWorker({ orgId: null, kind: 'hosted', name: `${name}-${stamp}` });
  hostedIds.push(w.id);
  return w;
}
const job = async (ctx, opts = {}) => { const run = await makeRun(ctx); return jobs.enqueue({ orgId: ctx.org.id, runId: run.id, payload: { runId: run.id, ...(opts.payload || {}) }, kindRequired: opts.kind || 'any', requestedBy: opts.requestedBy || null, ownOnly: opts.ownOnly === true }); };
const offline = (w) => query(`UPDATE workers SET last_seen_at = NOW() - interval '10 minutes' WHERE id = $1`, [w.id]);
const aged = (j, seconds) => query(`UPDATE jobs SET created_at = NOW() - make_interval(secs => $2) WHERE id = $1`, [j.id, seconds]);
// A cloud lease narrowed to one run, so a job another suite left in the queue is never taken here.
const cloudTakes = async (runner, j) => (await jobs.leaseNext(runner, { runId: j.run_id }))?.id === j.id;

after(async () => {
  if (hostedIds.length) await query('DELETE FROM workers WHERE id = ANY($1)', [hostedIds]);
  if (orgIds.length) await query('DELETE FROM organizations WHERE id = ANY($1)', [orgIds]);
  if (userIds.length) await query('DELETE FROM users WHERE id = ANY($1)', [userIds]);
});

test('my run goes to my own computer; a teammate\'s computer leaves it alone while mine is online', async () => {
  const ctx = await makeOrg('own');
  const me = await makeUser('me1'), mate = await makeUser('mate1');
  const mine = await computer(ctx, 'mine', { userId: me }), mates = await computer(ctx, 'mates', { userId: mate });
  const j = await job(ctx, { requestedBy: me });
  assert.equal(j.requested_by, me);
  assert.equal(await jobs.leaseNext(mates), null, 'the teammate waits for my computer');
  assert.equal((await jobs.leaseNext(mine)).id, j.id);
});

test('a teammate\'s computer takes my run when mine is offline, or once mine has had its chance', async () => {
  const ctx = await makeOrg('mate');
  const me = await makeUser('me2'), mate = await makeUser('mate2');
  const mine = await computer(ctx, 'mine', { userId: me }), mates = await computer(ctx, 'mates', { userId: mate });
  const waited = await job(ctx, { requestedBy: me });
  await aged(waited, OWN_COMPUTER_GRACE_SECONDS + 1);
  assert.equal((await jobs.leaseNext(mates)).id, waited.id, 'my computer was busy: the teammate takes it after the grace');
  await jobs.complete(waited.id, mates.id, { status: 'completed' });
  await offline(mine);
  const fresh = await job(ctx, { requestedBy: me });
  assert.equal((await jobs.leaseNext(mates)).id, fresh.id, 'mine is offline: no waiting');
});

test('a computer that does not share takes only its own person\'s runs; an own-only run stays off teammates\' computers', async () => {
  const ctx = await makeOrg('private');
  const me = await makeUser('me3'), mate = await makeUser('mate3');
  const closed = await computer(ctx, 'closed', { userId: mate, shared: false });
  const open = await computer(ctx, 'open', { userId: mate });
  const mineJob = await job(ctx, { requestedBy: me });
  await aged(mineJob, 60);
  assert.equal(await jobs.leaseNext(closed), null, 'not shared');
  const keyJob = await job(ctx, {});
  assert.equal(await jobs.leaseNext(closed), null, 'a run nobody in particular asked for is a teammate\'s run too');
  assert.equal((await jobs.leaseNext(open)).id, mineJob.id);
  assert.equal((await jobs.leaseNext(open)).id, keyJob.id);
  const localhost = await job(ctx, { requestedBy: me, ownOnly: true, kind: 'local' });
  await aged(localhost, 600);
  assert.equal(await jobs.leaseNext(open), null, 'own only: never a teammate\'s computer, however long it waits');
  const nobodys = await computer(ctx, 'cli', { kind: 'local' });
  assert.equal((await jobs.leaseNext(nobodys)).id, localhost.id, 'a computer that is nobody\'s in particular still takes it, as it always did');
});

test('a computer runs its own person\'s run before a teammate\'s that waited longer', async () => {
  const ctx = await makeOrg('order');
  const me = await makeUser('me4'), mate = await makeUser('mate4');
  const mine = await computer(ctx, 'mine', { userId: me });
  const theirs = await job(ctx, { requestedBy: mate });
  await aged(theirs, 120);
  const own = await job(ctx, { requestedBy: me });
  assert.equal((await jobs.leaseNext(mine)).id, own.id);
  await jobs.complete(own.id, mine.id, { status: 'completed' });
  assert.equal((await jobs.leaseNext(mine)).id, theirs.id);
});

test('the cloud takes a run at once when no computer can, and after its grace when the computers are busy', async () => {
  const ctx = await makeOrg('cloud');
  const me = await makeUser('me5');
  const runner = await cloudRunner('pool-route');
  const none = await job(ctx, { requestedBy: me });
  assert.equal(await cloudTakes(runner, none), true, 'no computer online: no waiting');
  await jobs.complete(none.id, runner.id, { status: 'completed' });

  const mine = await computer(ctx, 'mine', { userId: me });
  const j = await job(ctx, { requestedBy: me });
  assert.equal(await cloudTakes(runner, j), false, 'a computer that may take it is online: the cloud waits');
  await aged(j, CLOUD_GRACE_SECONDS + 1);
  assert.equal(await cloudTakes(runner, j), true, 'still there after the grace: the computers are busy');
  await jobs.complete(j.id, runner.id, { status: 'completed' });

  // A run only computers may take is never the cloud's, however long it waits.
  const local = await job(ctx, { requestedBy: me, kind: 'local' });
  await aged(local, 3600);
  assert.equal(await cloudTakes(runner, local), false);
  assert.equal((await jobs.leaseNext(mine)).id, local.id);
});

test('the cloud does not wait for a computer that may not take the run', async () => {
  const ctx = await makeOrg('cloud2');
  const me = await makeUser('me6'), mate = await makeUser('mate6');
  const runner = await cloudRunner('pool-route2');
  await computer(ctx, 'closed', { userId: mate, shared: false });
  const j = await job(ctx, { requestedBy: me });
  assert.equal(await cloudTakes(runner, j), true);
});

test('Firefox: a run either side may take goes to a computer only when Firefox is there', async () => {
  const ctx = await makeOrg('engine');
  const me = await makeUser('me7');
  const runner = await cloudRunner('pool-route3');
  const plain = await computer(ctx, 'plain', { userId: me, capabilities: { engines: ['chromium'], installsEngines: true } });
  const j = await job(ctx, { requestedBy: me, payload: { engine: 'firefox' } });
  assert.equal(await jobs.leaseNext(plain), null, 'no download nobody asked for');
  assert.equal(await cloudTakes(runner, j), true, 'and the cloud does not wait for that computer');
  await jobs.complete(j.id, runner.id, { status: 'completed' });
  const fox = await computer(ctx, 'fox', { userId: me, capabilities: { engines: ['chromium', 'firefox'] } });
  const j2 = await job(ctx, { requestedBy: me, payload: { engine: 'firefox' } });
  assert.equal(await cloudTakes(runner, j2), false);
  assert.equal((await jobs.leaseNext(fox)).id, j2.id);
  // Asked for a computer on purpose: one that fetches the engine takes it, as before.
  const j3 = await job(ctx, { requestedBy: me, kind: 'local', payload: { engine: 'webkit' } });
  await offline(fox);
  assert.equal((await jobs.leaseNext(plain)).id, j3.id);
});

test('claimWorker: only with the worker key that computer registered with; the share switch; what the router reads', async () => {
  const ctx = await makeOrg('claim');
  const me = await makeUser('me8'), mate = await makeUser('mate8');
  const { generateApiKey, hashToken } = await import('../lib/tokens.js');
  const key = async (kind = 'worker', orgId = ctx.org.id) => {
    const made = generateApiKey(kind); const token = made.token;
    const { rows: [k] } = await query(`INSERT INTO api_keys (org_id, name, kind, prefix, token_hash) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [orgId, `key-${kind}`, kind, made.prefix, hashToken(token)]);
    return { id: k.id, token };
  };
  const deskKey = await key(), otherKey = await key(), ciKey = await key('ci');
  const w = await jobs.registerWorker({ orgId: ctx.org.id, apiKeyId: deskKey.id, kind: 'desktop', name: 'Desk-Mac.local', hostname: 'Desk-Mac.local', capabilities: { engines: ['chromium', 'webkit'], installsEngines: true } });
  const cli = await jobs.registerWorker({ orgId: ctx.org.id, apiKeyId: otherKey.id, kind: 'local', name: 'ci-box', hostname: 'Desk-Mac.local' });
  assert.equal((await jobs.getWorker(w.id)).user_id, null);
  // A name proves nothing (a teammate reads it in the list): no key, a wrong key, another
  // computer's key, a key of another kind or of another organization claim nothing.
  assert.deepEqual(await jobs.claimWorker({ orgId: ctx.org.id, userId: mate, hostname: 'Desk-Mac.local' }), []);
  assert.deepEqual(await jobs.claimWorker({ orgId: ctx.org.id, userId: mate, workerKey: generateApiKey('worker').token, hostname: 'Desk-Mac.local' }), []);
  assert.deepEqual(await jobs.claimWorker({ orgId: ctx.org.id, userId: mate, workerKey: otherKey.token, hostname: 'Desk-Mac.local' }), [], 'the command-line runner\'s key: not this computer, and not a desktop app');
  assert.deepEqual(await jobs.claimWorker({ orgId: ctx.org.id, userId: mate, workerKey: ciKey.token }), []);
  const elsewhere = await makeOrg('claim-other');
  assert.deepEqual(await jobs.claimWorker({ orgId: elsewhere.org.id, userId: mate, workerKey: deskKey.token }), [], 'the key is not of that organization');
  assert.equal((await jobs.getWorker(w.id)).user_id, null);
  // The app on that computer: the person signed in there, with the computer's own key.
  assert.deepEqual(await jobs.claimWorker({ orgId: ctx.org.id, userId: me, workerKey: deskKey.token, hostname: 'desk-mac.LOCAL' }), [w.id]);
  assert.deepEqual(await jobs.claimWorker({ orgId: ctx.org.id, userId: me, workerKey: deskKey.token }), [], 'already theirs');
  assert.deepEqual(await jobs.claimWorker({ orgId: ctx.org.id, userId: me, workerKey: deskKey.token, hostname: 'another-name' }), []);
  assert.equal((await jobs.getWorker(cli.id)).user_id, null);
  // Another person signs in on the same computer: it is theirs from then on.
  assert.deepEqual(await jobs.claimWorker({ orgId: ctx.org.id, userId: mate, workerKey: deskKey.token }), [w.id]);
  assert.deepEqual(await jobs.claimWorker({ orgId: ctx.org.id, userId: me, workerKey: deskKey.token }), [w.id]);
  // A key that was revoked claims nothing more.
  await query('UPDATE api_keys SET revoked_at = NOW() WHERE id = $1', [deskKey.id]);
  assert.deepEqual(await jobs.claimWorker({ orgId: ctx.org.id, userId: mate, workerKey: deskKey.token }), []);
  // Registering again (every start of the app) keeps whose it is.
  await jobs.registerWorker({ orgId: ctx.org.id, kind: 'desktop', name: 'Desk-Mac.local', hostname: 'Desk-Mac.local', workerId: w.id });
  assert.equal((await jobs.getWorker(w.id)).user_id, me);
  assert.equal((await jobs.setWorkerShared(ctx.org.id, w.id, false)).shared, false);
  assert.equal(await jobs.setWorkerShared(orgIds[0], w.id, true), null, 'another organization cannot');
  const computers = await jobs.listComputers(ctx.org.id);
  const mine = computers.find(c => c.id === w.id);
  assert.deepEqual({ userId: mine.userId, shared: mine.shared, online: mine.online, busy: mine.busy, ownerName: mine.ownerName, engines: mine.engines, uploads: mine.uploadsPictures }, { userId: me, shared: false, online: true, busy: false, ownerName: 'me8', engines: ['chromium'], uploads: false });
  assert.equal(await jobs.hasComputerOnlineFor(ctx.org.id, { requestedBy: me }), true);
  assert.equal(await jobs.hasComputerOnlineFor(ctx.org.id, { requestedBy: null, ownOnly: false }), true, 'the command-line runner is nobody\'s in particular');
  assert.equal(await jobs.hasComputerOnlineFor(ctx.org.id, { requestedBy: me, engine: 'firefox' }), false);
});

test('dispatchRun: what a run is queued as, by the site it opens', async () => {
  const pro = await makeOrg('dpro');
  const me = await makeUser('me9');
  const open = [{ id: null, sequence: 1, action_type: 'navigate', url: 'https://example.com/' }];
  const queued = async (ctx, actions, opts = {}) => {
    const run = await makeRun(ctx);
    const j = await runService.dispatchRun(run, actions, null, null, {}, { orgId: ctx.org.id, requestedBy: me, ...opts });
    return { kind: j.kind_required, ownOnly: j.own_only, by: j.requested_by };
  };
  assert.deepEqual(await queued(pro, open), { kind: 'any', ownOnly: false, by: me });
  assert.deepEqual(await queued(pro, open, { requestedBy: null }), { kind: 'any', ownOnly: false, by: null });
  assert.deepEqual(await queued(pro, open, { execution: 'hosted' }), { kind: 'hosted', ownOnly: false, by: me });
  assert.deepEqual(await queued(pro, open, { execution: 'local' }), { kind: 'local', ownOnly: false, by: me });
  assert.deepEqual(await queued(pro, [{ sequence: 1, action_type: 'navigate', url: 'http://localhost:3000/' }]), { kind: 'local', ownOnly: true, by: me });
  assert.deepEqual(await queued(pro, [{ sequence: 1, action_type: 'navigate', url: 'http://192.168.1.10/' }]), { kind: 'local', ownOnly: false, by: me });
  // Not only the first address: a test that goes on to the person's own machine needs that machine.
  assert.deepEqual(await queued(pro, [...open, { sequence: 2, action_type: 'click', url: 'http://localhost:8080/admin' }]), { kind: 'local', ownOnly: true, by: me });
  assert.deepEqual(await queued(pro, [{ sequence: 1, action_type: 'navigate', url: 'http://192.168.1.10/' }], { proxy: 'http://proxy.example:8080' }), { kind: 'any', ownOnly: false, by: me });
  // Someone who is not a person of this platform (a stale id) is nobody, not an error.
  assert.deepEqual(await queued(pro, open, { requestedBy: '99999999-9999-4999-8999-999999999999' }), { kind: 'any', ownOnly: false, by: null });
});

test('a teammate\'s older app keeps its pictures to itself: it leaves my run alone, and the cloud does not wait for it', async () => {
  const ctx = await makeOrg('oldapp');
  const me = await makeUser('me10'), mate = await makeUser('mate10');
  const runner = await cloudRunner('pool-route4');
  const old = await computer(ctx, 'old-app', { userId: mate, capabilities: { jobEvidence: false, evidence: 'device' } });
  const mineJob = await job(ctx, { requestedBy: me });
  await aged(mineJob, 10);
  assert.equal(await jobs.leaseNext(old), null, 'my pictures would stay on its disk');
  assert.equal(await cloudTakes(runner, mineJob), true, 'so nothing of the organization\'s can take it: the cloud at once');
  await jobs.complete(mineJob.id, runner.id, { status: 'completed' });
  // Its own person's runs, and runs nobody in particular asked for, as before.
  const theirs = await job(ctx, { requestedBy: mate });
  assert.equal((await jobs.leaseNext(old)).id, theirs.id);
  await jobs.complete(theirs.id, old.id, { status: 'completed' });
  const keyJob = await job(ctx, {});
  assert.equal((await jobs.leaseNext(old)).id, keyJob.id);
  await jobs.complete(keyJob.id, old.id, { status: 'completed' });
  // The same app set to keep its pictures online is a place for my run.
  const online = await computer(ctx, 'old-app', { userId: mate, capabilities: { jobEvidence: false, evidence: 'cloud' } });
  const again = await job(ctx, { requestedBy: me });
  assert.equal((await jobs.leaseNext(online)).id, again.id);
});

test('an own-only run whose asker is gone is anybody\'s again, not stuck', async () => {
  const ctx = await makeOrg('gone');
  const mate = await makeUser('mate11');
  const { rows: [leaver] } = await query(`INSERT INTO users (email, name) VALUES ($1, 'leaver') RETURNING id`, [`route-leaver-${stamp}@example.test`]);
  const mates = await computer(ctx, 'mates', { userId: mate });
  const j = await job(ctx, { requestedBy: leaver.id, ownOnly: true, kind: 'local' });
  await aged(j, 60);
  assert.equal(await jobs.leaseNext(mates), null, 'own only while the asker exists');
  await query('DELETE FROM users WHERE id = $1', [leaver.id]);
  assert.equal((await jobs.leaseNext(mates)).id, j.id);
});

test('Firefox on my own computer only: a teammate\'s computer that has Firefox is nobody to wait for', async () => {
  const ctx = await makeOrg('enginelock');
  const me = await makeUser('me12'), mate = await makeUser('mate12');
  const mine = await computer(ctx, 'mine', { userId: me, capabilities: { engines: ['chromium'] } });
  const mates = await computer(ctx, 'mates', { userId: mate, capabilities: { engines: ['chromium', 'firefox'] } });
  const j = await job(ctx, { requestedBy: me, ownOnly: true, kind: 'local', payload: { engine: 'firefox' } });
  await aged(j, 60);
  assert.equal(await jobs.leaseNext(mates), null, 'own only');
  // Mine takes it and ends it with "Firefox is not installed on this computer", instead of
  // both leaving it to the other for ever.
  assert.equal((await jobs.leaseNext(mine)).id, j.id);
});

test('a computer whose app is too old leaves the run to a newer one, or to the cloud; never to nobody', async () => {
  const ctx = await makeOrg('old');
  const me = await makeUser('me-old');
  const old = await computer(ctx, 'old mac', { userId: me }), fresh = await computer(ctx, 'new mac', { userId: me });
  await query(`UPDATE workers SET version = '1.0.0' WHERE id = $1`, [old.id]); await query(`UPDATE workers SET version = '1.1.40' WHERE id = $1`, [fresh.id]);
  const payload = { minApp: '1.1.33' };
  const a = await job(ctx, { requestedBy: me, payload });
  assert.equal(await jobs.leaseNext(old), null, 'too old');
  assert.equal((await jobs.leaseNext(fresh))?.id, a.id);
  await jobs.complete(a.id, fresh.id, { status: 'completed' });
  // Only the old one online: the cloud takes it at once, without the grace.
  await offline(fresh);
  assert.equal(await jobs.hasComputerOnlineFor(ctx.org.id, { requestedBy: me, minApp: '1.1.33' }), false);
  assert.equal(await jobs.hasComputerOnlineFor(ctx.org.id, { requestedBy: me }), true);
  const b = await job(ctx, { requestedBy: me, payload });
  assert.equal(await jobs.leaseNext(old), null);
  assert.equal(await cloudTakes(await cloudRunner('old-app'), b), true);
  // Only computers may take it and only the old one is there: it does, and the run says so.
  const c = await job(ctx, { requestedBy: me, kind: 'local', payload });
  assert.equal((await jobs.leaseNext(old))?.id, c.id);
  await jobs.complete(c.id, old.id, { status: 'completed' });
  // A test that needs nothing new, and a broken version, change nothing.
  const d = await job(ctx, { requestedBy: me });
  assert.equal((await jobs.leaseNext(old))?.id, d.id);
  await jobs.complete(d.id, old.id, { status: 'completed' });
  await query(`UPDATE workers SET version = 'dev' WHERE id = $1`, [old.id]);
  const e = await job(ctx, { requestedBy: me, payload });
  assert.equal(await jobs.leaseNext(old), null);
  assert.equal(await cloudTakes(await cloudRunner('old-app2'), e), true);
});
