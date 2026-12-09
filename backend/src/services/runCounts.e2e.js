// One test, every counter of the server (lib/countsFixture.js): the list of tests, the test, the lists
// of runs, the run, the report, the batch and the JUnit file all say 19 steps, 12 actions, 7 checks.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import { ONE_TEST, EXPECTED, EXPECTED_LINE } from '../lib/countsFixture.js';
import { countRun, countsLine, isCheckStep, checkStepSql } from '../lib/runCounts.js';
import { getSessionsByProject, getSessionById } from './sessionService.js';
import { getRunsBySession, getRunsByProject, getRunById } from './runService.js';
import { getRunBatch } from './runBatchService.js';
import { generateReport } from './reportService.js';
import { runJunit } from './traceabilityService.js';

const projects = [], batches = [];
after(async () => {
  if (batches.length) await query('DELETE FROM run_batches WHERE id = ANY($1)', [batches]);
  if (projects.length) await query('DELETE FROM projects WHERE id = ANY($1)', [projects]);
});

test('one test with a spacing check and a design check: every counter gives the same numbers', async () => {
  // in code
  const pure = countRun(ONE_TEST);
  assert.deepEqual({ steps: pure.steps, actions: pure.actions, checks: pure.checks, checksPassed: pure.checksPassed, checksFailed: pure.checksFailed }, { steps: EXPECTED.steps, actions: EXPECTED.actions, checks: EXPECTED.checks, checksPassed: EXPECTED.checksPassed, checksFailed: EXPECTED.checksFailed });
  assert.equal(countsLine(pure), EXPECTED_LINE);

  // the same rule in SQL, step by step
  const { rows: bySql } = await query(`SELECT t.type, ${checkStepSql('t.type', `COALESCE(t.value, '')`)} AS is_check FROM unnest($1::text[], $2::text[]) AS t(type, value)`, [ONE_TEST.map(s => s.action_type), ONE_TEST.map(s => s.value)]);
  bySql.forEach((row, i) => assert.equal(row.is_check, isCheckStep(ONE_TEST[i]), `step ${i + 1} (${row.type})`));

  // the test, as it is stored
  const { rows: [{ id: orgId }] } = await query('SELECT default_org_id() AS id');
  const { rows: [{ id: projectId }] } = await query(`INSERT INTO projects (name) VALUES ('One count everywhere') RETURNING id`);
  projects.push(projectId);
  const { rows: [{ id: sessionId }] } = await query(`INSERT INTO sessions (project_id, title, status) VALUES ($1, 'QA terms', 'completed') RETURNING id`, [projectId]);
  const actionIds = [];
  for (const s of ONE_TEST) {
    const { rows: [a] } = await query('INSERT INTO actions (session_id, sequence, action_type, value, visual_check_data) VALUES ($1, $2, $3, $4, $5) RETURNING id', [sessionId, s.sequence, s.action_type, s.value, s.visual_check_data ? JSON.stringify(s.visual_check_data) : null]);
    actionIds.push(a.id);
  }
  // a batch of one run of it
  const { rows: [{ id: batchId }] } = await query(`INSERT INTO run_batches (tag, environment_name, status, org_id, device_profile) VALUES ('counts', 'As recorded', 'failed', $1, 'desktop') RETURNING id`, [orgId]);
  batches.push(batchId);
  const { rows: [{ id: runId }] } = await query(`INSERT INTO runs (session_id, status, batch_id, started_at, completed_at, expected_steps) VALUES ($1, 'failed', $2, NOW(), NOW(), $3) RETURNING id`, [sessionId, batchId, ONE_TEST.length]);
  for (const [i, s] of ONE_TEST.entries()) {
    await query('INSERT INTO run_results (run_id, action_id, sequence, status, action_snapshot) VALUES ($1, $2, $3, $4, $5)',
      [runId, actionIds[i], s.sequence, s.status, JSON.stringify({ action_type: s.action_type, value: s.value, visual_check_data: s.visual_check_data ?? null })]);
  }

  // the list of tests and the test
  assert.equal((await getSessionsByProject(projectId)).find(s => s.id === sessionId).action_count, EXPECTED.steps, 'the list of tests');
  const one = await getSessionById(sessionId);
  assert.equal(one.action_count ?? one.actions?.length, EXPECTED.steps, 'the test');

  // the lists of runs and the run
  const said = (r, where) => {
    assert.equal(r.result_count, EXPECTED.steps, `${where}: steps`);
    assert.equal(r.check_count, EXPECTED.checks, `${where}: checks`);
    assert.equal(r.check_passed_count, EXPECTED.checksPassed, `${where}: checks passed`);
    assert.equal(r.check_failed_count, EXPECTED.checksFailed, `${where}: checks failed`);
    assert.equal(r.passed_count, EXPECTED.stepsPassed, `${where}: steps passed`);
    assert.equal(r.failed_count, EXPECTED.stepsFailed, `${where}: steps failed`);
  };
  said((await getRunsBySession(sessionId)).find(r => r.id === runId), 'the runs of the test');
  said((await getRunsByProject(projectId)).find(r => r.id === runId), 'the runs of the project');
  said(await getRunById(runId), 'the run');
  // the batch
  said((await getRunBatch(batchId)).runs.find(r => r.id === runId), 'the batch');

  // the report: every step is in its totals
  const report = await generateReport(runId);
  assert.deepEqual([report.total_steps, report.passed_steps, report.failed_steps], [EXPECTED.steps, EXPECTED.stepsPassed, EXPECTED.stepsFailed], 'the report');

  // the JUnit file
  const { xml } = await runJunit(runId);
  const prop = (name) => new RegExp(`<property name="${name}" value="([^"]*)"`).exec(xml)?.[1];
  assert.deepEqual([prop('steps'), prop('actions'), prop('checks'), prop('checks_passed'), prop('checks_failed')].map(Number), [EXPECTED.steps, EXPECTED.actions, EXPECTED.checks, EXPECTED.checksPassed, EXPECTED.checksFailed], 'the JUnit file');
});
