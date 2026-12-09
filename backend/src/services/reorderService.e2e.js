// replayable/backend/src/services/reorderService.e2e.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import { reorderSessionActions } from './reorderService.js';

let projectId;

async function seedCompletedSession(actionSpecs) {
  const { rows: [session] } = await query(
    `INSERT INTO sessions (project_id, title, status, completed_at)
     VALUES ($1, 'Reorder Test', 'completed', NOW()) RETURNING id`,
    [projectId]
  );
  let seq = 1;
  for (const spec of actionSpecs) {
    await query(
      `INSERT INTO actions (session_id, sequence, action_type, url, value, visual_check_data)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [session.id, seq++, spec.type, spec.url ?? null, spec.value ?? null, spec.visual_check_data ?? null]
    );
  }
  return session.id;
}

async function loadActions(sessionId) {
  const { rows } = await query(
    'SELECT id, sequence, action_type, value FROM actions WHERE session_id = $1 ORDER BY sequence ASC',
    [sessionId]
  );
  return rows;
}

before(async () => {
  const proj = await query(`INSERT INTO projects (name) VALUES ('Reorder Test Project') RETURNING id`);
  projectId = proj.rows[0].id;
});

after(async () => {
  await query('DELETE FROM projects WHERE id = $1', [projectId]);
});

test('reorderSessionActions: renumbers sequence to match the posted order, leaves non-network values untouched', async () => {
  const sessionId = await seedCompletedSession([
    { type: 'navigate' }, { type: 'click' }, { type: 'fill', value: 'some plain text' },
  ]);
  const before = await loadActions(sessionId);
  const [a, b, c] = before;
  await reorderSessionActions(sessionId, [c.id, a.id, b.id]);
  const after = await loadActions(sessionId);
  assert.deepEqual(after.map(x => x.id), [c.id, a.id, b.id]);
  assert.deepEqual(after.map(x => x.sequence), [1, 2, 3]);
  assert.equal(after.find(x => x.id === c.id).value, 'some plain text');
});

test('reorderSessionActions: rewrites anchorStep to follow its trigger step', async () => {
  const sessionId = await seedCompletedSession([
    { type: 'click' }, // trigger, seq 1
    { type: 'click' }, // other, seq 2
    { type: 'assert-network-request', value: JSON.stringify({ urlPattern: '*/api/x*', anchorStep: 1 }) }, // seq 3
  ]);
  const [trigger, other, assertion] = await loadActions(sessionId);
  // New order: assertion first, other second, trigger last
  await reorderSessionActions(sessionId, [assertion.id, other.id, trigger.id]);
  const after = await loadActions(sessionId);
  const movedAssertion = after.find(a => a.id === assertion.id);
  assert.equal(JSON.parse(movedAssertion.value).anchorStep, 3);
});

test('reorderSessionActions: rejects a non-completed session', async () => {
  const { rows: [recording] } = await query(
    `INSERT INTO sessions (project_id, title, status) VALUES ($1, 'rec', 'recording') RETURNING id`,
    [projectId]
  );
  await query(`INSERT INTO actions (session_id, sequence, action_type) VALUES ($1, 1, 'navigate')`, [recording.id]);
  const [a] = await loadActions(recording.id);
  await assert.rejects(reorderSessionActions(recording.id, [a.id]), (err) => err.code === 'SESSION_NOT_COMPLETED');
  await query('DELETE FROM sessions WHERE id = $1', [recording.id]);
});

test('reorderSessionActions: visual-check actions are appended after the reordered functional ones', async () => {
  const sessionId = await seedCompletedSession([
    { type: 'navigate' },
    { type: 'visual-check', visual_check_data: { figmaNodeId: 'node-1' } },
    { type: 'click' },
  ]);
  const [nav, vc, click] = await loadActions(sessionId);
  await reorderSessionActions(sessionId, [click.id, nav.id]); // functional subset only, reversed
  const after = await loadActions(sessionId);
  assert.deepEqual(after.map(x => x.id), [click.id, nav.id, vc.id]);
});

test('reorderSessionActions: does not touch run_results attribution', async () => {
  const sessionId = await seedCompletedSession([{ type: 'navigate' }, { type: 'click' }]);
  const [a, b] = await loadActions(sessionId);
  const { rows: [run] } = await query(
    `INSERT INTO runs (session_id, status) VALUES ($1, 'completed') RETURNING id`,
    [sessionId]
  );
  await query(
    `INSERT INTO run_results (run_id, action_id, sequence, status) VALUES ($1, $2, $3, 'passed')`,
    [run.id, a.id, 1]
  );
  await reorderSessionActions(sessionId, [b.id, a.id]);
  const { rows: resultRows } = await query('SELECT action_id FROM run_results WHERE run_id = $1', [run.id]);
  assert.equal(resultRows[0].action_id, a.id); // still points at the same action, regardless of its new sequence
});
