// A batch held for a pipeline's own machine (`replayable-runner run-batch --here`, routes/runs.js
// `onWorker`), against the real database: only that computer takes its runs, never another
// computer of the organization nor the cloud; that computer takes nothing else when it asks
// for its own runs only; and runs it never took are skipped, said plainly, once it is gone.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import * as jobs from './jobService.js';
import { PIPELINE_GONE, COMPUTER_GONE } from './runOrderService.js';
import { GROUP_GONE_SECONDS } from './jobService.js';

const stamp = Date.now().toString(36);
const orgIds = [], hostedIds = [];

async function makeOrg(label) {
  const { rows: [org] } = await query(`INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id`, [label, `e2e-here-${label}-${stamp}`]);
  orgIds.push(org.id);
  const { rows: [project] } = await query(`INSERT INTO projects (name, org_id) VALUES ($1, $2) RETURNING id`, [`${label} project`, org.id]);
  const { rows: [session] } = await query(`INSERT INTO sessions (project_id, title, status) VALUES ($1, 's', 'completed') RETURNING id`, [project.id]);
  return { org, project, session };
}
const computer = (ctx, name, kind = 'desktop') => jobs.registerWorker({ orgId: ctx.org.id, kind, name, hostname: name, capabilities: { jobEvidence: true } });
async function job(ctx, { pinned = null, kind = 'any' } = {}) {
  const { rows: [run] } = await query(`INSERT INTO runs (session_id, status) VALUES ($1, 'queued') RETURNING id`, [ctx.session.id]);
  return jobs.enqueue({ orgId: ctx.org.id, runId: run.id, payload: { runId: run.id }, kindRequired: kind, pinnedWorkerId: pinned });
}

after(async () => {
  if (hostedIds.length) await query('DELETE FROM workers WHERE id = ANY($1)', [hostedIds]);
  if (orgIds.length) await query('DELETE FROM organizations WHERE id = ANY($1)', [orgIds]);
});

test('a run held for the pipeline machine goes there only: not to a desktop app, not to the cloud', async () => {
  const ctx = await makeOrg('only');
  const pipeline = await computer(ctx, `ci-${stamp}`, 'ci');
  const desk = await computer(ctx, `desk-${stamp}`);
  const cloud = await jobs.registerWorker({ orgId: null, kind: 'hosted', name: `cloud-here-${stamp}` }); hostedIds.push(cloud.id);
  const held = await job(ctx, { pinned: pipeline.id, kind: 'local' });
  assert.equal(held.kind_required, 'local');
  assert.equal(await jobs.leaseNext(desk), null, 'the desktop app leaves it alone');
  assert.equal(await jobs.leaseNext(cloud, { runId: held.run_id }), null, 'the cloud leaves it alone');
  assert.equal((await jobs.leaseNext(pipeline, { pinnedOnly: true })).id, held.id);
});

test('asking for its own runs only, the pipeline machine takes nothing else of the organization', async () => {
  const ctx = await makeOrg('own');
  const pipeline = await computer(ctx, `ci2-${stamp}`, 'ci');
  const other = await job(ctx);                 // an ordinary run of a teammate
  assert.equal(await jobs.leaseNext(pipeline, { pinnedOnly: true }), null);
  const desk = await computer(ctx, `desk2-${stamp}`);
  assert.equal((await jobs.leaseNext(desk)).id, other.id, 'the ordinary run is still there for the others');
});

test('two pipelines on one organization never take each other\'s runs', async () => {
  const ctx = await makeOrg('two');
  const a = await computer(ctx, `ci-a-${stamp}`, 'ci'), b = await computer(ctx, `ci-b-${stamp}`, 'ci');
  const ofA = await job(ctx, { pinned: a.id, kind: 'local' });
  assert.equal(await jobs.leaseNext(b, { pinnedOnly: true }), null);
  assert.equal((await jobs.leaseNext(a, { pinnedOnly: true })).id, ofA.id);
});

test('a pipeline machine that went away: its runs are skipped with a reason about the pipeline, a group\'s with its own', async () => {
  const ctx = await makeOrg('gone');
  const pipeline = await computer(ctx, `ci3-${stamp}`, 'ci');
  const held = await job(ctx, { pinned: pipeline.id, kind: 'local' });
  await query(`UPDATE workers SET last_seen_at = NOW() - make_interval(secs => $2::int) WHERE id = $1`, [pipeline.id, GROUP_GONE_SECONDS + 30]);
  await jobs.skipGroupsOfGoneComputers();
  const { rows: [run] } = await query('SELECT status, failure_reason FROM runs WHERE id = $1', [held.run_id]);
  assert.equal(run.status, 'skipped');
  assert.equal(run.failure_reason, PIPELINE_GONE);
  assert.notEqual(PIPELINE_GONE, COMPUTER_GONE);
});

test('held for one computer: a run that goes on from another is taken before an older new one (a group finishes first)', async () => {
  const ctx = await makeOrg('order');
  const pipeline = await computer(ctx, `ci4-${stamp}`, 'ci');
  const older = await job(ctx, { pinned: pipeline.id, kind: 'local' });
  const before = await job(ctx, { pinned: pipeline.id, kind: 'local' });
  const goesOn = await job(ctx, { pinned: pipeline.id, kind: 'local' });
  await query('UPDATE runs SET group_key = $2, group_pos = 1, handover_from = $3 WHERE id = $1', [goesOn.run_id, `g-${stamp}`, before.run_id]);
  await query(`UPDATE jobs SET created_at = NOW() - interval '1 minute' WHERE id = $1`, [older.id]);
  assert.equal((await jobs.leaseNext(pipeline, { pinnedOnly: true })).id, goesOn.id);
  assert.equal((await jobs.leaseNext(pipeline, { pinnedOnly: true })).id, older.id);
});
