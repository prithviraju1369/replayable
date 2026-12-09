// replayable/backend/src/services/mergeValidator.e2e.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import { validateMerge } from './mergeValidator.js';

let projectId, sessionA, sessionB;

before(async () => {
  const proj = await query(`INSERT INTO projects (name) VALUES ('Validator Test') RETURNING id`);
  projectId = proj.rows[0].id;

  const sA = await query(
    `INSERT INTO sessions (project_id, title, status, completed_at) VALUES ($1, 'Session A', 'completed', NOW()) RETURNING id`,
    [projectId]
  );
  sessionA = sA.rows[0].id;
  await query(`INSERT INTO actions (session_id, sequence, action_type, url) VALUES ($1, 1, 'navigate', 'https://a.com/login')`, [sessionA]);

  const sB = await query(
    `INSERT INTO sessions (project_id, title, status, completed_at) VALUES ($1, 'Session B', 'completed', NOW()) RETURNING id`,
    [projectId]
  );
  sessionB = sB.rows[0].id;
  await query(`INSERT INTO actions (session_id, sequence, action_type, url) VALUES ($1, 1, 'navigate', 'https://b.com/dashboard')`, [sessionB]);
});

after(async () => {
  await query('DELETE FROM projects WHERE id = $1', [projectId]);
});

test('validateMerge: canMerge true for two valid completed sessions', async () => {
  const result = await validateMerge([sessionA, sessionB], projectId);
  assert.equal(result.canMerge, true);
  assert.deepEqual(result.blockers, []);
});

test('validateMerge: blocker when session does not exist', async () => {
  const result = await validateMerge(['00000000-0000-0000-0000-000000000000', sessionB], projectId);
  assert.equal(result.canMerge, false);
  assert.ok(result.blockers.length > 0);
});

test('validateMerge: blocker when duplicate sessionId in list', async () => {
  const result = await validateMerge([sessionA, sessionA], projectId);
  assert.equal(result.canMerge, false);
  assert.ok(result.blockers.some(b => b.reason.includes('more than once')));
});

test('validateMerge: warning for url_gap when domains differ', async () => {
  const result = await validateMerge([sessionA, sessionB], projectId);
  assert.ok(result.warnings.some(w => w.type === 'url_gap'));
});
