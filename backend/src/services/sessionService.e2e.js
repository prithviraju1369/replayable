import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import { getDistinctTags, getDistinctStories, updateAction, getSessionsByProject, getSessionById } from './sessionService.js';

const cleanupProjectIds = [];

after(async () => {
  if (cleanupProjectIds.length) await query('DELETE FROM projects WHERE id = ANY($1)', [cleanupProjectIds]);
});

test('getDistinctTags: returns each distinct tag once, across all projects, sorted', async () => {
  const proj = await query(`INSERT INTO projects (name) VALUES ('Tags Distinct Test') RETURNING id`);
  cleanupProjectIds.push(proj.rows[0].id);

  await query(
    `INSERT INTO sessions (project_id, title, status, tags) VALUES
     ($1, 'S1', 'completed', $2),
     ($1, 'S2', 'completed', $3),
     ($1, 'S3', 'completed', $4)`,
    [proj.rows[0].id, ['zzz-distinct-tag-b', 'zzz-distinct-tag-a'], ['zzz-distinct-tag-a'], []]
  );

  const tags = await getDistinctTags();
  const ours = tags.filter(t => t.startsWith('zzz-distinct-tag-'));
  assert.deepEqual(ours, ['zzz-distinct-tag-a', 'zzz-distinct-tag-b']);
});

test('getDistinctTags: a session with no tags contributes nothing (no null/empty entries)', async () => {
  const tags = await getDistinctTags();
  assert.ok(!tags.includes(null));
  assert.ok(!tags.includes(''));
});

test('getDistinctStories: returns each distinct story once, across all projects, sorted', async () => {
  const proj = await query(`INSERT INTO projects (name) VALUES ('Stories Distinct Test') RETURNING id`);
  cleanupProjectIds.push(proj.rows[0].id);

  await query(
    `INSERT INTO sessions (project_id, title, status, meta) VALUES
     ($1, 'S1', 'completed', $2),
     ($1, 'S2', 'completed', $3),
     ($1, 'S3', 'completed', $4),
     ($1, 'S4', 'completed', '{}'::jsonb)`,
    [
      proj.rows[0].id,
      JSON.stringify({ stories: ['ZZZ-distinct-story-b', 'ZZZ-distinct-story-a'] }),
      JSON.stringify({ stories: ['ZZZ-distinct-story-a'] }),
      JSON.stringify({ other: 'field', stories: [] }),
    ]
  );

  const stories = await getDistinctStories();
  const ours = stories.filter(s => s.startsWith('ZZZ-distinct-story-'));
  assert.deepEqual(ours, ['ZZZ-distinct-story-a', 'ZZZ-distinct-story-b']);
});

test('getDistinctStories: a session with no meta.stories key at all contributes nothing (no crash)', async () => {
  const stories = await getDistinctStories();
  assert.ok(!stories.includes(null));
  assert.ok(!stories.includes(''));
});

test('updateAction: can set input_type, used to toggle assert-element-visible between assert/validate mode', async () => {
  const proj = await query(`INSERT INTO projects (name) VALUES ('UpdateAction InputType Test') RETURNING id`);
  cleanupProjectIds.push(proj.rows[0].id);
  const session = await query(
    `INSERT INTO sessions (project_id, title, status) VALUES ($1, 'S1', 'completed') RETURNING id`,
    [proj.rows[0].id]
  );
  const action = await query(
    `INSERT INTO actions (session_id, sequence, action_type, locator_value_1, value)
     VALUES ($1, 1, 'assert-element-visible', '//h2/span[1]', 'Expected Text') RETURNING id`,
    [session.rows[0].id]
  );

  const updated = await updateAction(action.rows[0].id, { input_type: 'validate' });
  assert.equal(updated.input_type, 'validate');

  const { rows } = await query('SELECT input_type FROM actions WHERE id = $1', [action.rows[0].id]);
  assert.equal(rows[0].input_type, 'validate');
});

// The owner, 2026-12-16: every one of a step's seven locators can be changed, not the first alone.
test('updateAction: each of the seven locators is saved, emptied and given back', async () => {
  const proj = await query(`INSERT INTO projects (name) VALUES ('Seven locators') RETURNING id`);
  cleanupProjectIds.push(proj.rows[0].id);
  const { rows: [s] } = await query(`INSERT INTO sessions (project_id, title, status) VALUES ($1, 'S1', 'completed') RETURNING id`, [proj.rows[0].id]);
  const { rows: [a] } = await query(`INSERT INTO actions (session_id, sequence, action_type, locator_value_1, locator_value_2) VALUES ($1, 1, 'click', '#a', '#b') RETURNING id`, [s.id]);
  const saved = await updateAction(a.id, { locator_value_3: '#c{{DAY}}', locator_value_7: '#g' });
  assert.deepEqual([1, 2, 3, 4, 7].map(i => saved[`locator_value_${i}`]), ['#a', '#b', '#c{{DAY}}', null, '#g']);
  const emptied = await updateAction(a.id, { locator_value_2: '' });
  assert.deepEqual([emptied.locator_value_1, emptied.locator_value_2, emptied.locator_value_3], ['#a', null, '#c{{DAY}}']);
  await assert.rejects(updateAction(a.id, { locator_value_4: { no: 1 } }), /A locator is a text/);
});

// Review of 2026-12-07: the tests list showed "78 steps" for a test of 26 after it was copied three
// times. Each copy writes a lineage row that names the test as its parent, and the list counted the
// steps over those joined rows.
test('getSessionsByProject: the step count of a test stays the same however often it was copied or run', async () => {
  const proj = await query(`INSERT INTO projects (name) VALUES ('Step count after copies') RETURNING id`);
  const projectId = proj.rows[0].id;
  cleanupProjectIds.push(projectId);
  const make = async (title) => (await query(`INSERT INTO sessions (project_id, title, status) VALUES ($1, $2, 'completed') RETURNING id`, [projectId, title])).rows[0].id;
  const original = await make('Shop checkout');
  for (let i = 1; i <= 4; i++) await query(`INSERT INTO actions (session_id, sequence, action_type, value) VALUES ($1, $2, 'click', 'x')`, [original, i]);
  const count = async (id) => (await getSessionsByProject(projectId)).find(s => s.id === id).action_count;
  assert.equal(await count(original), 4);

  // three copies, as "Duplicate test" and "Copy steps" record them, and one split
  for (const op of ['copy', 'copy', 'copy', 'split']) {
    const child = await make(`Shop checkout (${op})`);
    await query(`INSERT INTO actions (session_id, sequence, action_type, value) VALUES ($1, 1, 'click', 'x')`, [child]);
    const lineage = await query(`INSERT INTO session_lineage (child_session_id, operation) VALUES ($1, $2) RETURNING id`, [child, op]);
    await query(`INSERT INTO session_lineage_parents (lineage_id, parent_session_id, position, seq_from, seq_to, action_count) VALUES ($1, $2, 0, 1, 4, 4)`, [lineage.rows[0].id, original]);
  }
  // and three runs
  for (let i = 0; i < 3; i++) await query(`INSERT INTO runs (session_id, status, started_at, completed_at) VALUES ($1, 'completed', NOW(), NOW())`, [original]);

  const list = await getSessionsByProject(projectId);
  const row = list.find(s => s.id === original);
  assert.equal(row.action_count, 4, 'the list says what the test page says');
  assert.equal((await getSessionById(original)).action_count, 4);
  assert.equal(row.lineage.hasSplitChildren, true, 'what the joins are there for is still told');
  assert.ok(row.last_run, 'and the last run');
  assert.equal(row.last_run.check_count, 0, 'with how many of its steps were checks: none, it kept no results');
  for (const s of list.filter(s => s.id !== original)) assert.equal(s.action_count, 1);
});
