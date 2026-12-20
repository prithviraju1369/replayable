import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import { buildExportBundle, previewImport, executeImportBundle } from './exportImportService.js';

const cleanupProjectIds = [];
const cleanupEnvNames = [];
const cleanupDatasetNames = [];

after(async () => {
  if (cleanupProjectIds.length) await query('DELETE FROM projects WHERE id = ANY($1)', [cleanupProjectIds]);
  if (cleanupEnvNames.length) await query('DELETE FROM environments WHERE name = ANY($1)', [cleanupEnvNames]);
  if (cleanupDatasetNames.length) await query('DELETE FROM datasets WHERE name = ANY($1)', [cleanupDatasetNames]);
});

test('buildExportBundle: throws EMPTY_SELECTION when nothing is selected', async () => {
  await assert.rejects(buildExportBundle({}), (err) => err.code === 'EMPTY_SELECTION');
});

test('buildExportBundle: a whole-project selection includes the project and all its sessions', async () => {
  const proj = await query(`INSERT INTO projects (name) VALUES ('zzz-export-test-project') RETURNING id`);
  cleanupProjectIds.push(proj.rows[0].id);
  const session = await query(
    `INSERT INTO sessions (project_id, title, status) VALUES ($1, 'S1', 'completed') RETURNING id`,
    [proj.rows[0].id]
  );
  await query(
    `INSERT INTO actions (session_id, sequence, action_type, url) VALUES ($1, 1, 'navigate', 'https://x.com')`,
    [session.rows[0].id]
  );

  const bundle = await buildExportBundle({ projectIds: [proj.rows[0].id] });
  assert.equal(bundle.formatVersion, 1);
  assert.equal(bundle.projects.length, 1);
  assert.equal(bundle.projects[0].name, 'zzz-export-test-project');
  assert.equal(bundle.projects[0].sessions.length, 1);
  assert.equal(bundle.projects[0].sessions[0].actions.length, 1);
  assert.equal(bundle.standaloneSessions.length, 0);
});

test('buildExportBundle: a standalone session selection carries sourceProjectName', async () => {
  const proj = await query(`INSERT INTO projects (name) VALUES ('zzz-export-test-standalone') RETURNING id`);
  cleanupProjectIds.push(proj.rows[0].id);
  const session = await query(
    `INSERT INTO sessions (project_id, title, status) VALUES ($1, 'S2', 'completed') RETURNING id`,
    [proj.rows[0].id]
  );

  const bundle = await buildExportBundle({ sessionIds: [session.rows[0].id] });
  assert.equal(bundle.projects.length, 0);
  assert.equal(bundle.standaloneSessions.length, 1);
  assert.equal(bundle.standaloneSessions[0].sourceProjectName, 'zzz-export-test-standalone');
});

test('buildExportBundle: Review Focus — a session reachable via both project and sessionIds selection appears exactly once', async () => {
  const proj = await query(`INSERT INTO projects (name) VALUES ('zzz-export-test-dedup') RETURNING id`);
  cleanupProjectIds.push(proj.rows[0].id);
  const session = await query(
    `INSERT INTO sessions (project_id, title, status) VALUES ($1, 'S3', 'completed') RETURNING id`,
    [proj.rows[0].id]
  );

  const bundle = await buildExportBundle({ projectIds: [proj.rows[0].id], sessionIds: [session.rows[0].id] });
  assert.equal(bundle.projects[0].sessions.length, 1);
  assert.equal(bundle.standaloneSessions.length, 0, 'must not also appear as a standalone session');
});

test('buildExportBundle: environment variables are stripped of secret values, dataset rows round-trip extraData', async () => {
  await query(`INSERT INTO environments (name) VALUES ('zzz-export-test-env')`);
  cleanupEnvNames.push('zzz-export-test-env');
  const env = await query(`SELECT id FROM environments WHERE name = 'zzz-export-test-env'`);
  await query(
    `INSERT INTO environment_variables (environment_id, key, value_plain, is_secret) VALUES ($1, 'PLAIN', 'visible', false)`,
    [env.rows[0].id]
  );
  await query(
    `INSERT INTO environment_variables (environment_id, key, value_encrypted, is_secret) VALUES ($1, 'SECRET', 'encrypted-garbage', true)`,
    [env.rows[0].id]
  );

  await query(`INSERT INTO datasets (name) VALUES ('zzz-export-test-dataset')`);
  cleanupDatasetNames.push('zzz-export-test-dataset');
  const ds = await query(`SELECT id FROM datasets WHERE name = 'zzz-export-test-dataset'`);
  await query(
    `INSERT INTO dataset_rows (dataset_id, identifier, extra_data) VALUES ($1, 'row1', $2::jsonb)`,
    [ds.rows[0].id, JSON.stringify({ nested: { a: [1, 2, 3] } })]
  );

  const bundle = await buildExportBundle({ environmentNames: ['zzz-export-test-env'], datasetNames: ['zzz-export-test-dataset'] });
  const plainVar = bundle.environments[0].variables.find(v => v.key === 'PLAIN');
  const secretVar = bundle.environments[0].variables.find(v => v.key === 'SECRET');
  assert.equal(plainVar.value, 'visible');
  assert.equal(secretVar.value, null);
  assert.deepEqual(bundle.datasets[0].rows[0].extraData, { nested: { a: [1, 2, 3] } });
});

test('previewImport: counts new projects/sessions and flags a colliding environment name', async () => {
  await query(`INSERT INTO environments (name) VALUES ('zzz-preview-test-env')`);
  cleanupEnvNames.push('zzz-preview-test-env');

  const bundle = {
    formatVersion: 1,
    environments: [{ name: 'zzz-preview-test-env', variables: [{ key: 'TOKEN', value: null, isSecret: true }] }],
    datasets: [],
    projects: [{ sourceId: 'p1', name: 'Proj', description: null, figmaFileKey: null, sessions: [
      { sourceId: 's1', title: 'S1', tags: [], meta: {}, defaultEnvironmentName: null, datasetRowRef: null, actions: [] },
    ] }],
    standaloneSessions: [],
  };

  const summary = await previewImport(bundle);
  assert.equal(summary.newProjectCount, 1);
  assert.equal(summary.newSessionCount, 1);
  assert.equal(summary.environments[0].originalName, 'zzz-preview-test-env');
  assert.equal(summary.environments[0].finalName, 'zzz-preview-test-env (imported)');
  assert.equal(summary.secretsNeedingReentry, 1);
});

test('executeImportBundle: creates a new project, session, and action with new ids', async () => {
  const bundle = {
    formatVersion: 1, environments: [], datasets: [],
    projects: [{ sourceId: 'src-p1', name: 'zzz-exec-test-project', description: 'd', figmaFileKey: null, sessions: [
      { sourceId: 'src-s1', title: 'S1', tags: ['t1'], meta: {}, defaultEnvironmentName: null, datasetRowRef: null, actions: [
        { sequence: 1, actionType: 'navigate', url: 'https://x.com', locatorType: null, locatorValue1: null, locatorValue2: null, locatorValue3: null, locatorValue4: null, locatorValue5: null, locatorValue6: null, locatorValue7: null, inputType: null, value: null, visualCheckData: null },
      ] },
    ] }],
    standaloneSessions: [],
  };

  const result = await executeImportBundle(bundle);
  cleanupProjectIds.push(...result.createdProjects.map(p => p.id));
  assert.equal(result.createdProjects.length, 1);
  assert.notEqual(result.createdProjects[0].id, 'src-p1');
  assert.equal(result.createdProjects[0].name, 'zzz-exec-test-project', 'createdProjects must carry the name so the UI can link to it, not just a bare id');

  const { rows: [session] } = await query('SELECT id FROM sessions WHERE project_id = $1', [result.createdProjects[0].id]);
  assert.ok(session);
  const { rows: actions } = await query('SELECT action_type, url FROM actions WHERE session_id = $1', [session.id]);
  assert.equal(actions.length, 1);
  assert.equal(actions[0].action_type, 'navigate');
});

test('executeImportBundle: two sequential imports of the same bundle each get their own suffixed environment, not colliding', async () => {
  const bundle = {
    formatVersion: 1, datasets: [], projects: [], standaloneSessions: [],
    environments: [{ name: 'zzz-exec-test-env', variables: [{ key: 'K', value: 'v', isSecret: false }] }],
  };

  const first = await executeImportBundle(bundle);
  const second = await executeImportBundle(bundle);
  cleanupEnvNames.push('zzz-exec-test-env', 'zzz-exec-test-env (imported)', 'zzz-exec-test-env (imported 2)');

  assert.equal(first.environments[0].finalName, 'zzz-exec-test-env');
  assert.equal(second.environments[0].finalName, 'zzz-exec-test-env (imported)');
});

test('executeImportBundle: a session\'s resolved environment/dataset references link to the newly-created rows', async () => {
  const bundle = {
    formatVersion: 1,
    environments: [{ name: 'zzz-exec-test-linkenv', variables: [] }],
    datasets: [{ name: 'zzz-exec-test-linkds', rows: [{ identifier: 'row1', username: 'alice', extraData: {}, hasPassword: false }] }],
    projects: [{ sourceId: 'p', name: 'zzz-exec-test-linkproj', description: null, figmaFileKey: null, sessions: [
      { sourceId: 's', title: 'S1', tags: [], meta: {}, defaultEnvironmentName: 'zzz-exec-test-linkenv', datasetRowRef: { datasetName: 'zzz-exec-test-linkds', identifier: 'row1' }, actions: [] },
    ] }],
    standaloneSessions: [],
  };

  const result = await executeImportBundle(bundle);
  cleanupProjectIds.push(...result.createdProjects.map(p => p.id));
  cleanupEnvNames.push('zzz-exec-test-linkenv');
  cleanupDatasetNames.push('zzz-exec-test-linkds');

  const { rows: [session] } = await query(
    `SELECT default_environment_id, dataset_row_id FROM sessions WHERE project_id = $1`,
    [result.createdProjects[0].id]
  );
  assert.ok(session.default_environment_id, 'session must link to the newly-created environment');
  assert.ok(session.dataset_row_id, 'session must link to the newly-created dataset row');
});

test('executeImportBundle: a failure partway through rolls back everything (nothing partially created)', async () => {
  const bundle = {
    formatVersion: 1, environments: [], datasets: [],
    projects: [
      // Project 1 is fully valid and, within the transaction, gets inserted
      // (project + session) before project 2 is processed.
      { sourceId: 'p', name: 'zzz-exec-test-rollback-1', description: null, figmaFileKey: null, sessions: [
        { sourceId: 's', title: 'S1', tags: [], meta: {}, defaultEnvironmentName: null, datasetRowRef: null, actions: [] },
      ] },
      // Project 2's action has actionType: null, which violates the actions
      // table's `action_type VARCHAR(50) NOT NULL` constraint — a real
      // DB-level failure that happens *inside* the transaction, after
      // project 1's insert has already run. This is what actually proves
      // the whole transaction (including project 1) rolls back, not just
      // that a pre-transaction validation error prevents any writes.
      { sourceId: 'p2', name: 'zzz-exec-test-rollback-2', description: null, figmaFileKey: null, sessions: [
        { sourceId: 's2', title: 'S2', tags: [], meta: {}, defaultEnvironmentName: null, datasetRowRef: null, actions: [
          { sequence: 1, actionType: null, url: null, locatorType: null, locatorValue1: null, locatorValue2: null, locatorValue3: null, locatorValue4: null, locatorValue5: null, locatorValue6: null, locatorValue7: null, inputType: null, value: null, visualCheckData: null },
        ] },
      ] },
    ],
    standaloneSessions: [],
  };

  await assert.rejects(executeImportBundle(bundle));

  const { rows } = await query(`SELECT id FROM projects WHERE name IN ('zzz-exec-test-rollback-1', 'zzz-exec-test-rollback-2')`);
  assert.equal(rows.length, 0, 'neither project should exist — project 1 was inserted first but must be rolled back along with project 2\'s failure');
});

test('executeImportBundle: Review Focus — a dataset row\'s nested extraData round-trips byte-for-byte through a real export → import run', async () => {
  // Goes through buildExportBundle (not a hand-built bundle) so this exercises
  // the actual export → import path the spec's Review Focus calls out, including
  // the JSON stringify/parse edge cases (nested arrays, nested objects, explicit
  // null) a hand-constructed bundle in the other tests doesn't exercise.
  await query(`INSERT INTO datasets (name) VALUES ('zzz-exec-test-nested-ds')`);
  cleanupDatasetNames.push('zzz-exec-test-nested-ds', 'zzz-exec-test-nested-ds (imported)');
  const ds = await query(`SELECT id FROM datasets WHERE name = 'zzz-exec-test-nested-ds'`);
  const nested = { nested: { a: [1, 2, 3], b: null, c: { d: 'e' } } };
  await query(
    `INSERT INTO dataset_rows (dataset_id, identifier, extra_data) VALUES ($1, 'row1', $2::jsonb)`,
    [ds.rows[0].id, JSON.stringify(nested)]
  );

  const bundle = await buildExportBundle({ datasetNames: ['zzz-exec-test-nested-ds'] });
  const result = await executeImportBundle(bundle);

  const { rows: [importedDs] } = await query('SELECT id FROM datasets WHERE name = $1', [result.datasets[0].finalName]);
  const { rows: [importedRow] } = await query(
    'SELECT extra_data FROM dataset_rows WHERE dataset_id = $1 AND identifier = $2',
    [importedDs.id, 'row1']
  );
  assert.deepEqual(importedRow.extra_data, nested);
});

test('a helper test stays a helper through export and import; other tests carry no mark', async () => {
  const proj = await query(`INSERT INTO projects (name) VALUES ('zzz-export-helper-project') RETURNING id`);
  cleanupProjectIds.push(proj.rows[0].id);
  for (const [title, helper] of [['Sign in', true], ['Buys', false]]) {
    const s = await query(`INSERT INTO sessions (project_id, title, status, is_helper) VALUES ($1, $2, 'completed', $3) RETURNING id`, [proj.rows[0].id, title, helper]);
    await query(`INSERT INTO actions (session_id, sequence, action_type, url) VALUES ($1, 1, 'navigate', 'https://x.com')`, [s.rows[0].id]);
  }
  const bundle = await buildExportBundle({ projectIds: [proj.rows[0].id] });
  const sessions = bundle.projects[0].sessions;
  assert.equal(sessions.find(s => s.title === 'Sign in').helper, true);
  assert.equal('helper' in sessions.find(s => s.title === 'Buys'), false);
  bundle.projects[0].name = 'zzz-export-helper-copy';
  // Only `true` makes a helper: anything else a file says is not one.
  bundle.projects[0].sessions.find(s => s.title === 'Buys').helper = 'yes';
  const result = await executeImportBundle(bundle);
  cleanupProjectIds.push(...result.createdProjects.map(p => p.id));
  const { rows } = await query('SELECT title, is_helper FROM sessions WHERE project_id = $1 ORDER BY title', [result.createdProjects[0].id]);
  assert.deepEqual(rows.map(r => [r.title, r.is_helper]), [['Buys', false], ['Sign in', true]]);
});

test('what a test\'s design checks compare goes with the test through export and import, with the file each check names', async () => {
  const proj = await query(`INSERT INTO projects (name) VALUES ('zzz-export-design-project') RETURNING id`);
  cleanupProjectIds.push(proj.rows[0].id);
  const check = { figmaFileKey: 'AbCdEf123456', figmaNodeId: '3:2', parts: [{ key: 'p1', elementSelector: '#a' }, { key: 'p2', elementSelector: '#b', off: true }], elementSelector: '#a' };
  for (const [title, choice] of [['Looks', JSON.stringify(['color', 'fontSize'])], ['Plain', null]]) {
    const s = await query(`INSERT INTO sessions (project_id, title, status, design_compare) VALUES ($1, $2, 'completed', $3::jsonb) RETURNING id`, [proj.rows[0].id, title, choice]);
    await query(`INSERT INTO actions (session_id, sequence, action_type, url) VALUES ($1, 1, 'navigate', 'https://x.com')`, [s.rows[0].id]);
    await query(`INSERT INTO actions (session_id, sequence, action_type, visual_check_data) VALUES ($1, 2, 'visual-check', $2::jsonb)`, [s.rows[0].id, JSON.stringify(check)]);
  }
  const bundle = await buildExportBundle({ projectIds: [proj.rows[0].id] });
  const sessions = bundle.projects[0].sessions;
  assert.deepEqual(sessions.find(s => s.title === 'Looks').designCompare, ['color', 'fontSize']);
  assert.equal('designCompare' in sessions.find(s => s.title === 'Plain'), false);
  bundle.projects[0].name = 'zzz-export-design-copy';
  // A file's own list is cleaned like one sent to the API: unknown things are dropped.
  sessions.find(s => s.title === 'Plain').designCompare = ['gap', 'made-up'];
  const result = await executeImportBundle(bundle);
  cleanupProjectIds.push(...result.createdProjects.map(p => p.id));
  const { rows } = await query(
    `SELECT s.title, s.design_compare, a.visual_check_data FROM sessions s JOIN actions a ON a.session_id = s.id AND a.action_type = 'visual-check' WHERE s.project_id = $1 ORDER BY s.title`, [result.createdProjects[0].id]);
  assert.deepEqual(rows.map(r => [r.title, r.design_compare]), [['Looks', ['color', 'fontSize']], ['Plain', ['gap']]]);
  for (const r of rows) assert.deepEqual(r.visual_check_data, check);
});
