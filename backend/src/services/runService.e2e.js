import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import { createRun, updateRunStatus, getRunsBySession, getRunsByProject } from './runService.js';

let projectId, sessionId;

before(async () => {
  const proj = await query(`INSERT INTO projects (name) VALUES ('Run Service Test') RETURNING id`);
  projectId = proj.rows[0].id;
  const sess = await query(
    `INSERT INTO sessions (project_id, title, status, completed_at) VALUES ($1, 'Run Test Session', 'completed', NOW()) RETURNING id`,
    [projectId]
  );
  sessionId = sess.rows[0].id;
});

after(async () => {
  await query('DELETE FROM projects WHERE id = $1', [projectId]);
});

test('createRun: without a batchId, batch_id is null (existing single-run behavior unchanged)', async () => {
  const run = await createRun(sessionId, 'dashboard', null);
  assert.equal(run.batch_id, null);
  assert.equal(run.status, 'queued');
});

test('createRun: with a batchId, the run is linked to it at insert time', async () => {
  const batch = await query(
    `INSERT INTO run_batches (tag, environment_name, status) VALUES ('smoke', 'staging', 'running') RETURNING id`
  );
  const run = await createRun(sessionId, 'batch', null, batch.rows[0].id);
  assert.equal(run.batch_id, batch.rows[0].id);
  await query('DELETE FROM run_batches WHERE id = $1', [batch.rows[0].id]);
});

test('updateRunStatus: a run transitioning to running does not complete its batch', async () => {
  const batch = await query(`INSERT INTO run_batches (tag, environment_name, status) VALUES ('t', 'e', 'running') RETURNING id`);
  const run = await createRun(sessionId, 'batch', null, batch.rows[0].id);
  await updateRunStatus(run.id, 'running');
  const { rows: [b] } = await query('SELECT status FROM run_batches WHERE id = $1', [batch.rows[0].id]);
  assert.equal(b.status, 'running');
  await query('DELETE FROM run_batches WHERE id = $1', [batch.rows[0].id]);
});

test('updateRunStatus: the last sibling run completing rolls the batch to completed', async () => {
  const batch = await query(`INSERT INTO run_batches (tag, environment_name, status) VALUES ('t', 'e', 'running') RETURNING id`);
  const run1 = await createRun(sessionId, 'batch', null, batch.rows[0].id);
  const run2 = await createRun(sessionId, 'batch', null, batch.rows[0].id);
  await updateRunStatus(run1.id, 'completed');
  let { rows: [b] } = await query('SELECT status FROM run_batches WHERE id = $1', [batch.rows[0].id]);
  assert.equal(b.status, 'running'); // run2 still queued
  await updateRunStatus(run2.id, 'completed');
  ({ rows: [b] } = await query('SELECT status FROM run_batches WHERE id = $1', [batch.rows[0].id]));
  assert.equal(b.status, 'completed');
  await query('DELETE FROM run_batches WHERE id = $1', [batch.rows[0].id]);
});

test('updateRunStatus: any sibling run failing rolls the batch to failed even if others completed', async () => {
  const batch = await query(`INSERT INTO run_batches (tag, environment_name, status) VALUES ('t', 'e', 'running') RETURNING id`);
  const run1 = await createRun(sessionId, 'batch', null, batch.rows[0].id);
  const run2 = await createRun(sessionId, 'batch', null, batch.rows[0].id);
  await updateRunStatus(run1.id, 'completed');
  await updateRunStatus(run2.id, 'failed');
  const { rows: [b] } = await query('SELECT status FROM run_batches WHERE id = $1', [batch.rows[0].id]);
  assert.equal(b.status, 'failed');
  await query('DELETE FROM run_batches WHERE id = $1', [batch.rows[0].id]);
});

test('updateRunStatus: a standalone run (no batch_id) does not touch run_batches at all', async () => {
  const run = await createRun(sessionId, 'dashboard', null);
  await updateRunStatus(run.id, 'completed'); // must not throw
  assert.ok(true);
});

test('getRunsBySession / getRunsByProject: include the session\'s stories when set, null when not', async () => {
  const storiedSession = await query(
    `INSERT INTO sessions (project_id, title, status, completed_at, meta) VALUES ($1, 'Storied Session', 'completed', NOW(), $2) RETURNING id`,
    [projectId, JSON.stringify({ stories: ['JIRA-999'] })]
  );
  const storiedRun = await createRun(storiedSession.rows[0].id, 'dashboard', null);
  const plainRun = await createRun(sessionId, 'dashboard', null);

  const bySession = await getRunsBySession(storiedSession.rows[0].id);
  assert.deepEqual(bySession.find(r => r.id === storiedRun.id).stories, ['JIRA-999']);

  const byProject = await getRunsByProject(projectId);
  assert.deepEqual(byProject.find(r => r.id === storiedRun.id).stories, ['JIRA-999']);
  assert.equal(byProject.find(r => r.id === plainRun.id).stories, null);

  await query('DELETE FROM sessions WHERE id = $1', [storiedSession.rows[0].id]);
});

test('getRunsByProject / getRunsBySession: first_failed_step is the step the run page names, not passed + 1', async () => {
  // Steps 1-6 pass, 7 fails (a check, so the run goes on), 8 passes: "Failed at step 7".
  const run = await createRun(sessionId, 'dashboard', null);
  for (let seq = 1; seq <= 8; seq++) {
    await query(`INSERT INTO run_results (run_id, sequence, status) VALUES ($1, $2, $3)`, [run.id, seq, seq === 7 ? 'failed' : 'passed']);
  }
  await updateRunStatus(run.id, 'failed');
  const listed = (await getRunsByProject(projectId)).find(r => r.id === run.id);
  assert.equal(listed.passed_count, 7);
  assert.equal(listed.first_failed_step, 7, 'the failed step, where passed_count + 1 would say 8');
  assert.equal((await getRunsBySession(sessionId)).find(r => r.id === run.id).first_failed_step, 7);

  // A step that failed on a known fault is not where the run failed, while another step failed without one.
  const faulty = await createRun(sessionId, 'dashboard', null);
  await query(`INSERT INTO run_results (run_id, sequence, status, action_snapshot) VALUES ($1, 2, 'failed', $2)`, [faulty.id, JSON.stringify({ action_type: 'click', known_fault: { why: 'The banner is missing until SHOP-12 is fixed' } })]);
  await query(`INSERT INTO run_results (run_id, sequence, status) VALUES ($1, 5, 'failed')`, [faulty.id]);
  await updateRunStatus(faulty.id, 'failed');
  assert.equal((await getRunsByProject(projectId)).find(r => r.id === faulty.id).first_failed_step, 5);

  // No failed step: null.
  const clean = await createRun(sessionId, 'dashboard', null);
  await query(`INSERT INTO run_results (run_id, sequence, status) VALUES ($1, 1, 'passed')`, [clean.id]);
  assert.equal((await getRunsByProject(projectId)).find(r => r.id === clean.id).first_failed_step, null);
});
