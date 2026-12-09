// replayable/backend/src/services/splitMergeService.e2e.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import { splitSession, mergeSessions, getSessionLineage } from './splitMergeService.js';

let projectId, completedSession;

async function seedCompletedSession(projectId, actionCount) {
  const { rows: [session] } = await query(
    `INSERT INTO sessions (project_id, title, status, completed_at)
     VALUES ($1, 'Test Session', 'completed', NOW()) RETURNING id`,
    [projectId]
  );
  for (let i = 1; i <= actionCount; i++) {
    await query(
      `INSERT INTO actions (session_id, sequence, action_type, url, source_session_id)
       VALUES ($1, $2, 'navigate', $3, NULL)`,
      [session.id, i, `https://app.com/step-${i}`]
    );
  }
  return session.id;
}

before(async () => {
  const proj = await query(`INSERT INTO projects (name) VALUES ('Split Test') RETURNING id`);
  projectId = proj.rows[0].id;
  completedSession = await seedCompletedSession(projectId, 10);
});

after(async () => {
  // session_lineage_parents.parent_session_id is ON DELETE RESTRICT, so lineage
  // rows must be removed before the parent sessions (and therefore the project) can be deleted.
  await query(
    `DELETE FROM session_lineage_parents
     WHERE parent_session_id IN (SELECT id FROM sessions WHERE project_id = $1)`,
    [projectId]
  );
  await query('DELETE FROM projects WHERE id = $1', [projectId]);
});

// --- splitSession tests ---

test('splitSession: rejects non-completed session', async () => {
  const { rows: [recording] } = await query(
    `INSERT INTO sessions (project_id, title, status) VALUES ($1, 'recording', 'recording') RETURNING id`,
    [projectId]
  );
  await assert.rejects(splitSession(recording.id, [3]), /not completed/i);
  await query('DELETE FROM sessions WHERE id = $1', [recording.id]);
});

test('splitSession: rejects invalid cut point (out of range)', async () => {
  await assert.rejects(splitSession(completedSession, [0]), /invalid cut point/i);
  await assert.rejects(splitSession(completedSession, [10]), /invalid cut point/i);
});

test('splitSession: splits 10-action session at [3, 7] into 3 children', async () => {
  const { children } = await splitSession(completedSession, [3, 7]);
  assert.equal(children.length, 3);

  const counts = await Promise.all(
    children.map(c => query('SELECT COUNT(*)::integer AS n FROM actions WHERE session_id = $1', [c.id]).then(r => r.rows[0].n))
  );
  assert.deepEqual(counts, [3, 4, 3]);
});

test('splitSession: child actions have sequences renumbered 1..N', async () => {
  const { children } = await splitSession(completedSession, [5]);
  const child2Actions = await query('SELECT sequence FROM actions WHERE session_id = $1 ORDER BY sequence ASC', [children[1].id]);
  const seqs = child2Actions.rows.map(r => r.sequence);
  assert.deepEqual(seqs, [1, 2, 3, 4, 5]);
});

test('splitSession: child actions carry source_session_id of original', async () => {
  const { children } = await splitSession(completedSession, [5]);
  const { rows } = await query('SELECT DISTINCT source_session_id FROM actions WHERE session_id = $1', [children[0].id]);
  assert.equal(rows[0].source_session_id, completedSession);
});

test('splitSession: child actions carry source_action_id of their exact original action', async () => {
  const { children } = await splitSession(completedSession, [5]);
  const { rows: originals } = await query(
    'SELECT id, sequence FROM actions WHERE session_id = $1 ORDER BY sequence ASC',
    [completedSession]
  );
  const { rows: childActions } = await query(
    'SELECT sequence, source_action_id FROM actions WHERE session_id = $1 ORDER BY sequence ASC',
    [children[0].id]
  );
  // child[0]'s sequence 1..5 maps to original's sequence 1..5
  for (let i = 0; i < childActions.length; i++) {
    assert.equal(childActions[i].source_action_id, originals[i].id);
  }
});

test('splitSession: original session is unchanged', async () => {
  await splitSession(completedSession, [5]);
  const { rows } = await query('SELECT COUNT(*)::integer AS n FROM actions WHERE session_id = $1', [completedSession]);
  assert.equal(rows[0].n, 10);
});

test('splitSession: writes lineage rows correctly', async () => {
  const { lineageIds } = await splitSession(completedSession, [3, 7]);
  assert.equal(lineageIds.length, 3);
  const { rows } = await query('SELECT * FROM session_lineage WHERE id = ANY($1::uuid[])', [lineageIds]);
  assert.ok(rows.every(r => r.operation === 'split'));
});

test('splitSession: auto-generates child titles when none provided', async () => {
  const { children } = await splitSession(completedSession, [5]);
  assert.ok(children[0].title.includes('[1/2]'));
  assert.ok(children[1].title.includes('[2/2]'));
});

// --- mergeSessions tests ---

test('mergeSessions: rejects when any session is not completed', async () => {
  const { rows: [recording] } = await query(
    `INSERT INTO sessions (project_id, title, status) VALUES ($1, 'rec', 'recording') RETURNING id`,
    [projectId]
  );
  await assert.rejects(mergeSessions([completedSession, recording.id], projectId, 'Bad Merge'), /not completed/i);
  await query('DELETE FROM sessions WHERE id = $1', [recording.id]);
});

test('mergeSessions: merges two sessions sequentially into target project', async () => {
  const proj2 = await query(`INSERT INTO projects (name) VALUES ('Target') RETURNING id`);
  const targetId = proj2.rows[0].id;

  const s1 = await seedCompletedSession(projectId, 5);
  const s2 = await seedCompletedSession(projectId, 8);

  const { session } = await mergeSessions([s1, s2], targetId, 'Full Flow');
  assert.equal(session.project_id, targetId);
  assert.equal(session.title, 'Full Flow');

  const { rows } = await query('SELECT COUNT(*)::integer AS n FROM actions WHERE session_id = $1', [session.id]);
  assert.equal(rows[0].n, 13);

  await query('DELETE FROM projects WHERE id = $1', [targetId]);
});

test('mergeSessions: merged actions have contiguous sequence 1..N', async () => {
  const s1 = await seedCompletedSession(projectId, 3);
  const s2 = await seedCompletedSession(projectId, 4);
  const { session } = await mergeSessions([s1, s2], projectId, 'Seq Test');

  const { rows } = await query('SELECT sequence FROM actions WHERE session_id = $1 ORDER BY sequence ASC', [session.id]);
  const seqs = rows.map(r => r.sequence);
  assert.deepEqual(seqs, [1, 2, 3, 4, 5, 6, 7]);
});

test('mergeSessions: source_session_id correct per action', async () => {
  const s1 = await seedCompletedSession(projectId, 2);
  const s2 = await seedCompletedSession(projectId, 2);
  const { session } = await mergeSessions([s1, s2], projectId, 'Provenance Test');

  const { rows } = await query('SELECT sequence, source_session_id FROM actions WHERE session_id = $1 ORDER BY sequence ASC', [session.id]);
  assert.equal(rows[0].source_session_id, s1);
  assert.equal(rows[1].source_session_id, s1);
  assert.equal(rows[2].source_session_id, s2);
  assert.equal(rows[3].source_session_id, s2);
});

test('mergeSessions: source_action_id correct per action', async () => {
  const s1 = await seedCompletedSession(projectId, 2);
  const s2 = await seedCompletedSession(projectId, 2);
  const { rows: s1Actions } = await query('SELECT id, sequence FROM actions WHERE session_id = $1 ORDER BY sequence', [s1]);
  const { rows: s2Actions } = await query('SELECT id, sequence FROM actions WHERE session_id = $1 ORDER BY sequence', [s2]);
  const { session } = await mergeSessions([s1, s2], projectId, 'Provenance Action Test');
  const { rows } = await query('SELECT sequence, source_action_id FROM actions WHERE session_id = $1 ORDER BY sequence ASC', [session.id]);
  assert.equal(rows[0].source_action_id, s1Actions[0].id);
  assert.equal(rows[1].source_action_id, s1Actions[1].id);
  assert.equal(rows[2].source_action_id, s2Actions[0].id);
  assert.equal(rows[3].source_action_id, s2Actions[1].id);
});

test('mergeSessions: writes lineage record with ordered parents', async () => {
  const s1 = await seedCompletedSession(projectId, 2);
  const s2 = await seedCompletedSession(projectId, 3);
  const { session, lineageId } = await mergeSessions([s1, s2], projectId, 'Lineage Test');

  const { rows: parents } = await query(
    'SELECT parent_session_id, position FROM session_lineage_parents WHERE lineage_id = $1 ORDER BY position ASC',
    [lineageId]
  );
  assert.equal(parents.length, 2);
  assert.equal(parents[0].parent_session_id, s1);
  assert.equal(parents[0].position, 0);
  assert.equal(parents[1].parent_session_id, s2);
  assert.equal(parents[1].position, 1);
});

test('mergeSessions: source sessions are unchanged', async () => {
  const s1 = await seedCompletedSession(projectId, 3);
  const s2 = await seedCompletedSession(projectId, 4);
  await mergeSessions([s1, s2], projectId, 'Immutable Test');

  const c1 = await query('SELECT COUNT(*)::integer AS n FROM actions WHERE session_id = $1', [s1]);
  const c2 = await query('SELECT COUNT(*)::integer AS n FROM actions WHERE session_id = $1', [s2]);
  assert.equal(c1.rows[0].n, 3);
  assert.equal(c2.rows[0].n, 4);
});

test('mergeSessions: cycle blocker prevents merge (split child merged back into parent)', async () => {
  const original = await seedCompletedSession(projectId, 6);
  const { children } = await splitSession(original, [3]);
  const child = children[0].id;

  await assert.rejects(mergeSessions([original, child], projectId, 'Cycle Test'), /cycle|blocked/i);
});

// --- getSessionLineage tests ---

test('getSessionLineage: shows split parent as ancestor', async () => {
  const original = await seedCompletedSession(projectId, 6);
  const { children } = await splitSession(original, [3]);
  const child = children[0].id;

  const lineage = await getSessionLineage(child);
  assert.equal(lineage.ancestors.length, 1);
  assert.equal(lineage.ancestors[0].sessionId, original);
  assert.equal(lineage.ancestors[0].operation, 'split');
});

test('getSessionLineage: shows split children as descendants', async () => {
  const original = await seedCompletedSession(projectId, 6);
  const { children } = await splitSession(original, [3]);

  const lineage = await getSessionLineage(original);
  const childIds = lineage.descendants.map(d => d.sessionId);
  assert.ok(childIds.includes(children[0].id));
  assert.ok(childIds.includes(children[1].id));
});

test('getSessionLineage: returns empty arrays for standalone session', async () => {
  const standalone = await seedCompletedSession(projectId, 3);
  const lineage = await getSessionLineage(standalone);
  assert.deepEqual(lineage.ancestors, []);
  assert.deepEqual(lineage.descendants, []);
});
