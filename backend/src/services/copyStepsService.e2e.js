// replayable/backend/src/services/copyStepsService.e2e.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import { copySteps } from './copyStepsService.js';

let projectId, otherProjectId;

async function seedCompletedSession(projId, actionSpecs) {
  const { rows: [session] } = await query(
    `INSERT INTO sessions (project_id, title, status, completed_at)
     VALUES ($1, 'Copy Test', 'completed', NOW()) RETURNING id`,
    [projId]
  );
  let seq = 1;
  for (const spec of actionSpecs) {
    await query(
      `INSERT INTO actions (session_id, sequence, action_type, url, value)
       VALUES ($1, $2, $3, $4, $5)`,
      [session.id, seq++, spec.type, spec.url ?? null, spec.value ?? null]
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
  const p1 = await query(`INSERT INTO projects (name) VALUES ('Copy Test Project A') RETURNING id`);
  projectId = p1.rows[0].id;
  const p2 = await query(`INSERT INTO projects (name) VALUES ('Copy Test Project B') RETURNING id`);
  otherProjectId = p2.rows[0].id;
});

after(async () => {
  await query('DELETE FROM projects WHERE id = ANY($1::uuid[])', [[projectId, otherProjectId]]);
});

test('copySteps: into a new session, correct actions/order/sequence/lineage', async () => {
  const sourceId = await seedCompletedSession(projectId, [
    { type: 'navigate' }, { type: 'click' }, { type: 'fill' }, { type: 'click' },
  ]);
  const source = await loadActions(sourceId);
  const picked = [source[2].id, source[0].id]; // selected out of order: fill, then navigate

  const result = await copySteps(sourceId, picked, { mode: 'new', projectId: otherProjectId, title: 'Copied Flow' });

  assert.equal(result.session.project_id, otherProjectId);
  assert.equal(result.session.title, 'Copied Flow');
  assert.deepEqual(result.warnings, []);

  const copied = await loadActions(result.session.id);
  assert.equal(copied.length, 2);
  assert.deepEqual(copied.map(a => a.sequence), [1, 2]);
  assert.equal(copied[0].action_type, 'fill');
  assert.equal(copied[1].action_type, 'navigate');

  const { rows: lineageRows } = await query(
    `SELECT sl.operation, slp.parent_session_id, slp.action_count, slp.source_action_ids
     FROM session_lineage sl JOIN session_lineage_parents slp ON slp.lineage_id = sl.id
     WHERE sl.child_session_id = $1`,
    [result.session.id]
  );
  assert.equal(lineageRows.length, 1);
  assert.equal(lineageRows[0].operation, 'copy');
  assert.equal(lineageRows[0].parent_session_id, sourceId);
  assert.equal(lineageRows[0].action_count, 2);
  assert.deepEqual(new Set(lineageRows[0].source_action_ids), new Set(picked));
});

test('copySteps: anchorStep rewritten when trigger also selected, nulled with warning when not', async () => {
  const sourceId = await seedCompletedSession(projectId, [
    { type: 'click' },                                                                          // seq 1: trigger
    { type: 'click' },                                                                           // seq 2: other trigger
    { type: 'assert-network-request', value: JSON.stringify({ urlPattern: '*/api/a*', anchorStep: 1 }) }, // seq 3
    { type: 'assert-network-request', value: JSON.stringify({ urlPattern: '*/api/b*', anchorStep: 2 }) }, // seq 4
  ]);
  const source = await loadActions(sourceId);
  // Select: trigger(seq1), assertion-on-1(seq3), assertion-on-2(seq4) — but NOT other-trigger(seq2).
  const picked = [source[0].id, source[2].id, source[3].id];

  const result = await copySteps(sourceId, picked, { mode: 'new', projectId, title: 'Anchor Test' });
  assert.equal(result.warnings.length, 1);
  assert.equal(result.warnings[0].type, 'orphaned_anchor');

  const copied = await loadActions(result.session.id);
  const assertionOn1 = copied.find(a => a.value?.includes('/api/a*'));
  const assertionOn2 = copied.find(a => a.value?.includes('/api/b*'));
  assert.equal(JSON.parse(assertionOn1.value).anchorStep, 1); // trigger copied as seq 1 in the new session
  assert.equal(JSON.parse(assertionOn2.value).anchorStep, null); // its trigger wasn't selected
});

test('copySteps: into an existing session at the start, middle, and end', async () => {
  const sourceId = await seedCompletedSession(projectId, [{ type: 'click' }, { type: 'fill' }]);
  const source = await loadActions(sourceId);
  const picked = [source[0].id];

  const targetId = await seedCompletedSession(projectId, [
    { type: 'navigate' }, { type: 'click' }, { type: 'click' },
  ]);

  // Insert at the start (insertAfterSequence: null)
  await copySteps(sourceId, picked, { mode: 'existing', sessionId: targetId, insertAfterSequence: null });
  let targetAfter = await loadActions(targetId);
  assert.equal(targetAfter.length, 4);
  assert.deepEqual(targetAfter.map(a => a.sequence), [1, 2, 3, 4]);
  assert.equal(targetAfter[0].action_type, 'click'); // the copied step, now first

  // Insert after the (now) 2nd step
  await copySteps(sourceId, picked, { mode: 'existing', sessionId: targetId, insertAfterSequence: 2 });
  targetAfter = await loadActions(targetId);
  assert.equal(targetAfter.length, 5);
  assert.deepEqual(targetAfter.map(a => a.sequence), [1, 2, 3, 4, 5]);

  // Insert at the end
  const lastSeq = targetAfter[targetAfter.length - 1].sequence;
  await copySteps(sourceId, picked, { mode: 'existing', sessionId: targetId, insertAfterSequence: lastSeq });
  targetAfter = await loadActions(targetId);
  assert.equal(targetAfter.length, 6);
  assert.deepEqual(targetAfter.map(a => a.sequence), [1, 2, 3, 4, 5, 6]);
});

test('copySteps: inserting into an existing target re-anchors a pre-existing assertion whose position shifts', async () => {
  const sourceId = await seedCompletedSession(projectId, [{ type: 'click' }]);
  const source = await loadActions(sourceId);
  const picked = [source[0].id];

  const targetId = await seedCompletedSession(projectId, [
    { type: 'click' },                                                                           // seq 1: trigger
    { type: 'assert-network-request', value: JSON.stringify({ urlPattern: '*/api/c*', anchorStep: 1 }) }, // seq 2
  ]);

  // Insert after seq 1 (before the assertion) — assertion shifts from seq 2 to seq 3; its
  // anchor (the seq-1 trigger, unmoved) must still resolve correctly post-shift.
  await copySteps(sourceId, picked, { mode: 'existing', sessionId: targetId, insertAfterSequence: 1 });
  const after = await loadActions(targetId);
  const assertion = after.find(a => a.value?.includes('/api/c*'));
  assert.equal(assertion.sequence, 3);
  assert.equal(JSON.parse(assertion.value).anchorStep, 1);
});

test('copySteps: design and spacing checks are copied like any step, so a duplicate has as many steps (round three, D4)', async () => {
  const sourceId = await seedCompletedSession(projectId, [{ type: 'navigate', url: 'https://shop.example/' }, { type: 'click' }]);
  const { rows: [vc] } = await query(
    `INSERT INTO actions (session_id, sequence, action_type, visual_check_data) VALUES ($1, 3, 'visual-check', $2::jsonb) RETURNING id`,
    [sourceId, JSON.stringify({ figmaNodeId: 'node-1', label: 'Header' })]);
  const { rows: [sp] } = await query(
    `INSERT INTO actions (session_id, sequence, action_type, locator_value_1, visual_check_data) VALUES ($1, 4, 'spacing-check', '#a', $2::jsonb) RETURNING id`,
    [sourceId, JSON.stringify({ element1Selector: '#a', element2Selector: '#b', gap: 12 })]);
  const all = await loadActions(sourceId);
  const made = await copySteps(sourceId, all.map(a => a.id), { mode: 'new', projectId, title: 'Copy Test (copy)' });
  const { rows: copied } = await query('SELECT sequence, action_type, visual_check_data, source_action_id FROM actions WHERE session_id = $1 ORDER BY sequence', [made.session.id]);
  assert.deepEqual(copied.map(a => a.action_type), ['navigate', 'click', 'visual-check', 'spacing-check']);
  assert.deepEqual(copied[2].visual_check_data, { figmaNodeId: 'node-1', label: 'Header' });
  assert.deepEqual(copied[3].visual_check_data, { element1Selector: '#a', element2Selector: '#b', gap: 12 });
  assert.deepEqual([copied[2].source_action_id, copied[3].source_action_id], [vc.id, sp.id]);
  // What the test's design checks compare goes with a new test made of its steps.
  assert.equal((await query('SELECT design_compare FROM sessions WHERE id = $1', [made.session.id])).rows[0].design_compare, null);
  await query(`UPDATE sessions SET design_compare = '["color","gap"]'::jsonb WHERE id = $1`, [sourceId]);
  const chosen = await copySteps(sourceId, all.map(a => a.id), { mode: 'new', projectId, title: 'Copy Test (copy 2)' });
  assert.deepEqual((await query('SELECT design_compare FROM sessions WHERE id = $1', [chosen.session.id])).rows[0].design_compare, ['color', 'gap']);
  // A step of another test is still refused.
  const otherId = await seedCompletedSession(projectId, [{ type: 'click' }]);
  const [foreign] = await loadActions(otherId);
  await assert.rejects(copySteps(sourceId, [foreign.id], { mode: 'new', projectId, title: 'No' }), (err) => err.code === 'UNKNOWN_ACTION_ID');
});

test('copySteps: the accepted screenshot of a copied step goes with a copy in the same project, never into another project', async () => {
  const sourceId = await seedCompletedSession(projectId, [{ type: 'navigate', url: 'https://shop.example/' }, { type: 'assert-looks-same' }]);
  const [, look] = await loadActions(sourceId);
  await query(`INSERT INTO step_looks (action_id, device, engine, platform, headed, width, height, bytes, image) VALUES ($1, 'desktop', 'chromium', 'linux', false, 10, 10, 4, $2)`, [look.id, Buffer.from('abcd')]);
  const same = await copySteps(sourceId, [look.id], { mode: 'new', projectId, title: 'Same project' });
  const { rows: kept } = await query(`SELECT l.device, l.bytes, l.image FROM step_looks l JOIN actions a ON a.id = l.action_id WHERE a.session_id = $1`, [same.session.id]);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].image.toString(), 'abcd');
  const other = await copySteps(sourceId, [look.id], { mode: 'new', projectId: otherProjectId, title: 'Other project' });
  const { rows: none } = await query(`SELECT 1 FROM step_looks l JOIN actions a ON a.id = l.action_id WHERE a.session_id = $1`, [other.session.id]);
  assert.equal(none.length, 0);
});

test('copySteps: an anchor relationship within the copied block resolves correctly against a non-empty target', async () => {
  const sourceId = await seedCompletedSession(projectId, [
    { type: 'click' },                                                                           // seq 1: trigger
    { type: 'assert-network-request', value: JSON.stringify({ urlPattern: '*/api/d*', anchorStep: 1 }) }, // seq 2
  ]);
  const source = await loadActions(sourceId);
  const picked = [source[0].id, source[1].id]; // trigger, then its assertion

  // Target already has 3 actions — maxSeq is 3, not 0, so the copy's internal block
  // positions (1, 2) must be offset correctly, not confused with the target's own seq 1-3.
  const targetId = await seedCompletedSession(projectId, [
    { type: 'navigate' }, { type: 'click' }, { type: 'click' },
  ]);

  await copySteps(sourceId, picked, { mode: 'existing', sessionId: targetId, insertAfterSequence: null });
  const after = await loadActions(targetId);
  assert.equal(after.length, 5);

  const copiedTrigger = after[0]; // inserted at the start, so it's the new first step
  const copiedAssertion = after.find(a => a.value?.includes('/api/d*'));
  assert.equal(copiedTrigger.action_type, 'click');
  assert.ok(copiedAssertion);
  assert.equal(JSON.parse(copiedAssertion.value).anchorStep, copiedTrigger.sequence);
});

test('copySteps: cross-project copy transfers functional action fields verbatim', async () => {
  const sourceId = await seedCompletedSession(projectId, [
    { type: 'click', url: 'https://app.example.com/step-a' },
  ]);
  const source = await loadActions(sourceId);
  await query(
    `UPDATE actions SET locator_value_1 = $1, input_type = $2 WHERE id = $3`,
    ['#submit-button', 'button', source[0].id]
  );

  const result = await copySteps(sourceId, [source[0].id], { mode: 'new', projectId: otherProjectId, title: 'Cross Project Copy' });
  assert.equal(result.session.project_id, otherProjectId);

  const copied = await loadActions(result.session.id);
  const { rows: [full] } = await query('SELECT * FROM actions WHERE id = $1', [copied[0].id]);
  assert.equal(full.url, 'https://app.example.com/step-a');
  assert.equal(full.locator_value_1, '#submit-button');
  assert.equal(full.input_type, 'button');
});

test('copySteps: rejects a non-completed source', async () => {
  const { rows: [recording] } = await query(
    `INSERT INTO sessions (project_id, title, status) VALUES ($1, 'rec', 'recording') RETURNING id`,
    [projectId]
  );
  await query(`INSERT INTO actions (session_id, sequence, action_type) VALUES ($1, 1, 'click')`, [recording.id]);
  const [a] = await loadActions(recording.id);
  await assert.rejects(
    copySteps(recording.id, [a.id], { mode: 'new', projectId, title: 'x' }),
    (err) => err.code === 'SOURCE_NOT_COMPLETED'
  );
  await query('DELETE FROM sessions WHERE id = $1', [recording.id]);
});

test('copySteps: rejects a non-completed existing target', async () => {
  const sourceId = await seedCompletedSession(projectId, [{ type: 'click' }]);
  const source = await loadActions(sourceId);
  const { rows: [recording] } = await query(
    `INSERT INTO sessions (project_id, title, status) VALUES ($1, 'rec', 'recording') RETURNING id`,
    [projectId]
  );
  await assert.rejects(
    copySteps(sourceId, [source[0].id], { mode: 'existing', sessionId: recording.id, insertAfterSequence: null }),
    (err) => err.code === 'TARGET_NOT_COMPLETED'
  );
  await query('DELETE FROM sessions WHERE id = $1', [recording.id]);
});

test('copySteps: rejects empty, duplicate, and foreign actionIds', async () => {
  const sourceId = await seedCompletedSession(projectId, [{ type: 'click' }, { type: 'click' }]);
  const source = await loadActions(sourceId);
  await assert.rejects(
    copySteps(sourceId, [], { mode: 'new', projectId, title: 'x' }),
    (err) => err.code === 'INVALID_ACTION_IDS'
  );
  await assert.rejects(
    copySteps(sourceId, [source[0].id, source[0].id], { mode: 'new', projectId, title: 'x' }),
    (err) => err.code === 'INVALID_ACTION_IDS'
  );
  await assert.rejects(
    copySteps(sourceId, ['00000000-0000-0000-0000-000000000000'], { mode: 'new', projectId, title: 'x' }),
    (err) => err.code === 'UNKNOWN_ACTION_ID'
  );
});

test('copySteps: rejects an invalid insertAfterSequence', async () => {
  const sourceId = await seedCompletedSession(projectId, [{ type: 'click' }]);
  const source = await loadActions(sourceId);
  const targetId = await seedCompletedSession(projectId, [{ type: 'click' }]);
  await assert.rejects(
    copySteps(sourceId, [source[0].id], { mode: 'existing', sessionId: targetId, insertAfterSequence: 999 }),
    (err) => err.code === 'INVALID_INSERT_POSITION'
  );
});

test('copySteps: copied actions carry source_action_id of their exact original action', async () => {
  const sourceId = await seedCompletedSession(projectId, [{ type: 'click' }, { type: 'fill' }]);
  const source = await loadActions(sourceId);
  const result = await copySteps(sourceId, [source[1].id, source[0].id], { mode: 'new', projectId, title: 'Provenance Test' });
  const { rows: copied } = await query(
    'SELECT sequence, source_action_id FROM actions WHERE session_id = $1 ORDER BY sequence ASC',
    [result.session.id]
  );
  assert.equal(copied[0].source_action_id, source[1].id); // selected first: 'fill'
  assert.equal(copied[1].source_action_id, source[0].id); // selected second: 'click'
});
