// replayable/backend/src/services/locatorPropagationService.e2e.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import { updateAction } from './sessionService.js';
import { splitSession } from './splitMergeService.js';
import { copySteps } from './copyStepsService.js';
import { getPropagationCandidates, propagateLocator } from './locatorPropagationService.js';

let projectId;

async function seedCompletedSession(actionSpecs) {
  const { rows: [session] } = await query(
    `INSERT INTO sessions (project_id, title, status, completed_at)
     VALUES ($1, 'Propagation Test', 'completed', NOW()) RETURNING id`,
    [projectId]
  );
  let seq = 1;
  for (const spec of actionSpecs) {
    await query(
      `INSERT INTO actions (session_id, sequence, action_type, locator_value_1)
       VALUES ($1, $2, $3, $4)`,
      [session.id, seq++, spec.type ?? 'click', spec.locator ?? null]
    );
  }
  return session.id;
}

async function loadActions(sessionId) {
  const { rows } = await query(
    'SELECT id, sequence, locator_value_1, source_action_id, locator_edited_independently FROM actions WHERE session_id = $1 ORDER BY sequence ASC',
    [sessionId]
  );
  return rows;
}

before(async () => {
  const proj = await query(`INSERT INTO projects (name) VALUES ('Locator Propagation Test') RETURNING id`);
  projectId = proj.rows[0].id;
});

after(async () => {
  await query(
    `DELETE FROM session_lineage_parents WHERE parent_session_id IN (SELECT id FROM sessions WHERE project_id = $1)`,
    [projectId]
  );
  await query('DELETE FROM projects WHERE id = $1', [projectId]);
});

test('getPropagationCandidates: finds a direct copy produced by splitSession', async () => {
  const sourceId = await seedCompletedSession([{ locator: '#old' }, { locator: '#other' }]);
  const source = await loadActions(sourceId);
  const { children } = await splitSession(sourceId, [1]);
  const child = await loadActions(children[0].id);

  const candidates = await getPropagationCandidates(source[0].id);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].actionId, child[0].id);
  assert.equal(candidates[0].currentValue, '#old');
  assert.equal(candidates[0].diverged, false);
});

test('getPropagationCandidates: finds a direct copy produced by copySteps', async () => {
  const sourceId = await seedCompletedSession([{ locator: '#submit' }]);
  const source = await loadActions(sourceId);
  const result = await copySteps(sourceId, [source[0].id], { mode: 'new', projectId, title: 'Copy Target' });
  const copied = await loadActions(result.session.id);

  const candidates = await getPropagationCandidates(source[0].id);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].actionId, copied[0].id);
});

test('getPropagationCandidates: returns empty array when nothing links to this action', async () => {
  const sourceId = await seedCompletedSession([{ locator: '#lonely' }]);
  const source = await loadActions(sourceId);
  const candidates = await getPropagationCandidates(source[0].id);
  assert.deepEqual(candidates, []);
});

test('getPropagationCandidates: does not surface a grandchild when editing the grandparent', async () => {
  const sourceId = await seedCompletedSession([{ locator: '#a' }, { locator: '#b' }]);
  const source = await loadActions(sourceId);
  const { children } = await splitSession(sourceId, [1]); // child[0] = copy of source[0]
  const childActions = await loadActions(children[0].id);
  // Now copy from the CHILD into a grandchild
  await copySteps(children[0].id, [childActions[0].id], { mode: 'new', projectId, title: 'Grandchild' });

  const candidates = await getPropagationCandidates(source[0].id);
  assert.equal(candidates.length, 1); // only the direct child, not the grandchild
  assert.equal(candidates[0].actionId, childActions[0].id);
});

test('updateAction: sets locator_edited_independently on a copy, never on an original', async () => {
  const sourceId = await seedCompletedSession([{ locator: '#x' }]);
  const source = await loadActions(sourceId);

  // Editing the ORIGINAL's own locator must never flag it (source_action_id IS NULL)
  await updateAction(source[0].id, { locator_value_1: '#x-edited' });
  const [reloadedSource] = await loadActions(sourceId);
  assert.equal(reloadedSource.locator_edited_independently, false);

  // Editing a COPY's own locator must flag it (source_action_id IS NOT NULL)
  const copyResult = await copySteps(sourceId, [source[0].id], { mode: 'new', projectId, title: 'Flag Test Copy' });
  const [copiedAction] = await loadActions(copyResult.session.id);
  await updateAction(copiedAction.id, { locator_value_1: '#manually-fixed' });
  const [reloadedCopy] = await loadActions(copyResult.session.id);
  assert.equal(reloadedCopy.locator_edited_independently, true);
});

test('propagateLocator: writes the new value to selected candidates and skips diverged ones', async () => {
  const sourceId = await seedCompletedSession([{ locator: '#submit' }]);
  const source = await loadActions(sourceId);
  const copyA = await copySteps(sourceId, [source[0].id], { mode: 'new', projectId, title: 'Copy A' });
  const copyB = await copySteps(sourceId, [source[0].id], { mode: 'new', projectId, title: 'Copy B' });
  const [actionA] = await loadActions(copyA.session.id);
  const [actionB] = await loadActions(copyB.session.id);

  // Independently edit copy B's locator — it should diverge and become ineligible
  await updateAction(actionB.id, { locator_value_1: '#already-fixed-by-hand' });

  const result = await propagateLocator(source[0].id, '#submit-new', [actionA.id, actionB.id]);
  assert.deepEqual(result.updated, [actionA.id]);

  const [reloadedA] = await loadActions(copyA.session.id);
  const [reloadedB] = await loadActions(copyB.session.id);
  assert.equal(reloadedA.locator_value_1, '#submit-new');
  assert.equal(reloadedA.locator_edited_independently, false); // propagation never sets this
  assert.equal(reloadedB.locator_value_1, '#already-fixed-by-hand'); // untouched
});

test('propagateLocator: ignores a targetActionIds entry that is not a real candidate', async () => {
  const sourceId = await seedCompletedSession([{ locator: '#submit' }]);
  const source = await loadActions(sourceId);
  const unrelatedId = '00000000-0000-0000-0000-000000000000';
  const result = await propagateLocator(source[0].id, '#new', [unrelatedId]);
  assert.deepEqual(result.updated, []);
});

test('getPropagationCandidates: throws ACTION_NOT_FOUND for a nonexistent actionId', async () => {
  await assert.rejects(
    getPropagationCandidates('00000000-0000-0000-0000-000000000000'),
    (err) => err.code === 'ACTION_NOT_FOUND'
  );
});

test('propagateLocator: throws ACTION_NOT_FOUND for a nonexistent actionId', async () => {
  await assert.rejects(
    propagateLocator('00000000-0000-0000-0000-000000000000', '#new', []),
    (err) => err.code === 'ACTION_NOT_FOUND'
  );
});
