import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapActionToExport, mapSessionToExport, mapEnvironmentToExport, mapDatasetToExport, planImport } from './exportImportService.js';

test('mapActionToExport: maps snake_case columns to camelCase export shape', () => {
  const row = {
    sequence: 1, action_type: 'click', url: 'https://example.com', locator_type: 'css',
    locator_value_1: '#btn', locator_value_2: null, locator_value_3: null, locator_value_4: null,
    locator_value_5: null, locator_value_6: null, locator_value_7: null,
    input_type: 'button', value: null, visual_check_data: null,
  };
  const result = mapActionToExport(row);
  assert.equal(result.sequence, 1);
  assert.equal(result.actionType, 'click');
  assert.equal(result.locatorValue1, '#btn');
  assert.equal(result.visualCheckData, null);
});

test('mapActionToExport: strips figmaToken from visualCheckData, keeps everything else', () => {
  const row = {
    sequence: 2, action_type: 'visual-check', url: null, locator_type: null,
    locator_value_1: null, locator_value_2: null, locator_value_3: null, locator_value_4: null,
    locator_value_5: null, locator_value_6: null, locator_value_7: null,
    input_type: 'figma-comparison', value: null,
    visual_check_data: { figmaNodeId: '1:1', elementSelector: '.hero', properties: ['fill'], figmaFileKey: 'file123', figmaToken: 'secret-pasted-token' },
  };
  const result = mapActionToExport(row);
  assert.equal(result.visualCheckData.figmaNodeId, '1:1');
  assert.equal(result.visualCheckData.figmaFileKey, 'file123');
  assert.equal('figmaToken' in result.visualCheckData, false);
});

test('mapActionToExport: visualCheckData with no figmaToken passes through unchanged', () => {
  const row = {
    sequence: 3, action_type: 'visual-check', url: null, locator_type: null,
    locator_value_1: null, locator_value_2: null, locator_value_3: null, locator_value_4: null,
    locator_value_5: null, locator_value_6: null, locator_value_7: null,
    input_type: 'figma-comparison', value: null,
    visual_check_data: { figmaNodeId: '1:1', elementSelector: '.hero', properties: [] },
  };
  const result = mapActionToExport(row);
  assert.deepEqual(result.visualCheckData, { figmaNodeId: '1:1', elementSelector: '.hero', properties: [] });
});

test('mapSessionToExport: maps fields, defaultEnvironmentName and datasetRowRef both null when there is no dataset row', () => {
  const sessionRow = { id: 's1', title: 'Sign in', tags: ['smoke'], meta: { stories: ['J-1'] }, default_environment_name: null, dataset_row_identifier: null, dataset_name: null };
  const result = mapSessionToExport(sessionRow, []);
  assert.equal(result.sourceId, 's1');
  assert.equal(result.title, 'Sign in');
  assert.deepEqual(result.tags, ['smoke']);
  assert.deepEqual(result.meta, { stories: ['J-1'] });
  assert.equal(result.defaultEnvironmentName, null);
  assert.equal(result.datasetRowRef, null);
});

test('mapSessionToExport: datasetRowRef carries the dataset name and row identifier together', () => {
  const sessionRow = { id: 's2', title: 'Checkout', tags: [], meta: {}, default_environment_name: 'prod', dataset_row_identifier: 'user1', dataset_name: 'users' };
  const result = mapSessionToExport(sessionRow, []);
  assert.equal(result.defaultEnvironmentName, 'prod');
  assert.deepEqual(result.datasetRowRef, { datasetName: 'users', identifier: 'user1' });
});

test('mapSessionToExport: includes mapped actions in order', () => {
  const sessionRow = { id: 's3', title: 'T', tags: [], meta: {}, default_environment_name: null, dataset_row_identifier: null, dataset_name: null };
  const actionRows = [
    { sequence: 1, action_type: 'navigate', url: 'https://x.com', locator_type: null, locator_value_1: null, locator_value_2: null, locator_value_3: null, locator_value_4: null, locator_value_5: null, locator_value_6: null, locator_value_7: null, input_type: null, value: null, visual_check_data: null },
  ];
  const result = mapSessionToExport(sessionRow, actionRows);
  assert.equal(result.actions.length, 1);
  assert.equal(result.actions[0].actionType, 'navigate');
});

test('mapEnvironmentToExport: non-secret variable keeps its value', () => {
  const result = mapEnvironmentToExport({ name: 'prod' }, [{ key: 'API_URL', value_plain: 'https://api.example.com', is_secret: false }]);
  assert.equal(result.name, 'prod');
  assert.deepEqual(result.variables, [{ key: 'API_URL', value: 'https://api.example.com', isSecret: false }]);
});

test('mapEnvironmentToExport: secret variable carries its key but value is null', () => {
  const result = mapEnvironmentToExport({ name: 'prod' }, [{ key: 'API_TOKEN', value_plain: null, is_secret: true }]);
  assert.deepEqual(result.variables, [{ key: 'API_TOKEN', value: null, isSecret: true }]);
});

test('mapDatasetToExport: row with a password carries hasPassword true and no password field at all', () => {
  const result = mapDatasetToExport({ name: 'users' }, [{ identifier: 'user1', username: 'alice', extra_data: { role: 'admin' }, has_password: true }]);
  assert.equal(result.name, 'users');
  assert.deepEqual(result.rows, [{ identifier: 'user1', username: 'alice', extraData: { role: 'admin' }, hasPassword: true, secretColumns: ['PASSWORD'] }]);
  assert.equal('password' in result.rows[0], false);
});

test('planImport: throws UNSUPPORTED_FORMAT_VERSION for a bundle with the wrong version', () => {
  assert.throws(() => planImport({ formatVersion: 2 }), (err) => err.code === 'UNSUPPORTED_FORMAT_VERSION');
});

test('planImport: environment name with no collision keeps its original name', () => {
  const bundle = { formatVersion: 1, environments: [{ name: 'prod', variables: [] }], datasets: [], projects: [], standaloneSessions: [] };
  const plan = planImport(bundle, [], []);
  assert.equal(plan.environments[0].finalName, 'prod');
});

test('planImport: environment name collision suffixes as "(imported)"', () => {
  const bundle = { formatVersion: 1, environments: [{ name: 'prod', variables: [] }], datasets: [], projects: [], standaloneSessions: [] };
  const plan = planImport(bundle, ['prod'], []);
  assert.equal(plan.environments[0].finalName, 'prod (imported)');
});

test('planImport: Review Focus — re-importing the same bundle twice suffixes against names the FIRST import already created, not just pre-existing names', () => {
  const bundle = { formatVersion: 1, environments: [{ name: 'prod', variables: [] }], datasets: [], projects: [], standaloneSessions: [] };
  // Simulates: target already has "prod" (original) AND "prod (imported)" (from a first import run).
  const plan = planImport(bundle, ['prod', 'prod (imported)'], []);
  assert.equal(plan.environments[0].finalName, 'prod (imported 2)');
});

test('planImport: two datasets with the same name in one bundle each get their own suffix, not the same one twice', () => {
  const bundle = { formatVersion: 1, environments: [], datasets: [{ name: 'users', rows: [] }, { name: 'users', rows: [] }], projects: [], standaloneSessions: [] };
  const plan = planImport(bundle, [], ['users']);
  assert.equal(plan.datasets[0].finalName, 'users (imported)');
  assert.equal(plan.datasets[1].finalName, 'users (imported 2)');
});

test('planImport: groups standalone sessions sharing the same sourceProjectName into one project, not one per session', () => {
  const bundle = {
    formatVersion: 1, environments: [], datasets: [], projects: [],
    standaloneSessions: [
      { sourceId: 'a', sourceProjectName: 'Checkout', title: 'S1', tags: [], meta: {}, defaultEnvironmentName: null, datasetRowRef: null, actions: [] },
      { sourceId: 'b', sourceProjectName: 'Checkout', title: 'S2', tags: [], meta: {}, defaultEnvironmentName: null, datasetRowRef: null, actions: [] },
      { sourceId: 'c', sourceProjectName: 'Other', title: 'S3', tags: [], meta: {}, defaultEnvironmentName: null, datasetRowRef: null, actions: [] },
    ],
  };
  const plan = planImport(bundle, [], []);
  assert.equal(plan.groupedStandaloneProjects.length, 2);
  const checkout = plan.groupedStandaloneProjects.find(p => p.name === 'Checkout');
  assert.equal(checkout.sessions.length, 2);
});

test('planImport: a session\'s defaultEnvironmentName resolves to the final (possibly suffixed) environment name when that environment is in the bundle', () => {
  const bundle = {
    formatVersion: 1, datasets: [],
    environments: [{ name: 'prod', variables: [] }],
    projects: [{ sourceId: 'p1', name: 'Proj', description: null, figmaFileKey: null, sessions: [
      { sourceId: 's1', title: 'S1', tags: [], meta: {}, defaultEnvironmentName: 'prod', datasetRowRef: null, actions: [] },
    ] }],
    standaloneSessions: [],
  };
  const plan = planImport(bundle, ['prod'], []); // "prod" collides, becomes "prod (imported)"
  assert.equal(plan.projects[0].sessions[0].resolvedDefaultEnvironmentName, 'prod (imported)');
  assert.equal(plan.droppedEnvironmentRefs, 0);
});

test('planImport: a session\'s defaultEnvironmentName is dropped (counted, not linked) when that environment is not part of the bundle', () => {
  const bundle = {
    formatVersion: 1, datasets: [], environments: [],
    projects: [{ sourceId: 'p1', name: 'Proj', description: null, figmaFileKey: null, sessions: [
      { sourceId: 's1', title: 'S1', tags: [], meta: {}, defaultEnvironmentName: 'staging', datasetRowRef: null, actions: [] },
    ] }],
    standaloneSessions: [],
  };
  const plan = planImport(bundle, [], []);
  assert.equal(plan.projects[0].sessions[0].resolvedDefaultEnvironmentName, null);
  assert.equal(plan.droppedEnvironmentRefs, 1);
});

test('planImport: a session\'s datasetRowRef is dropped (counted) when that dataset is not part of the bundle', () => {
  const bundle = {
    formatVersion: 1, datasets: [], environments: [],
    projects: [{ sourceId: 'p1', name: 'Proj', description: null, figmaFileKey: null, sessions: [
      { sourceId: 's1', title: 'S1', tags: [], meta: {}, defaultEnvironmentName: null, datasetRowRef: { datasetName: 'users', identifier: 'user1' }, actions: [] },
    ] }],
    standaloneSessions: [],
  };
  const plan = planImport(bundle, [], []);
  assert.equal(plan.projects[0].sessions[0].resolvedDatasetRowRef, null);
  assert.equal(plan.droppedDatasetRefs, 1);
});

test('planImport: throws INVALID_BUNDLE_SHAPE when a project is missing its sessions array', () => {
  const bundle = { formatVersion: 1, environments: [], datasets: [], projects: [{ sourceId: 'p', name: 'Proj', sessions: 'not-an-array' }], standaloneSessions: [] };
  assert.throws(() => planImport(bundle), (err) => err.code === 'INVALID_BUNDLE_SHAPE');
});

test('planImport: throws INVALID_BUNDLE_SHAPE when a session (inside a project) is missing its actions array', () => {
  const bundle = { formatVersion: 1, environments: [], datasets: [], projects: [{ sourceId: 'p', name: 'Proj', sessions: [{ sourceId: 's', title: 'S1' }] }], standaloneSessions: [] };
  assert.throws(() => planImport(bundle), (err) => err.code === 'INVALID_BUNDLE_SHAPE');
});

test('planImport: throws INVALID_BUNDLE_SHAPE when a standalone session is missing its actions array', () => {
  const bundle = { formatVersion: 1, environments: [], datasets: [], projects: [], standaloneSessions: [{ sourceId: 's', sourceProjectName: 'Proj', title: 'S1' }] };
  assert.throws(() => planImport(bundle), (err) => err.code === 'INVALID_BUNDLE_SHAPE');
});

// "Fail a step when the page…" (the test's More settings, sessions.fail_when) goes with the test.
test('a test\'s "Fail a step when the page…" is exported when a box is ticked, and imported with only its ticked boxes', () => {
  const row = { id: 's4', title: 'T', tags: [], meta: {}, default_environment_name: null, dataset_row_identifier: null, dataset_name: null };
  assert.deepEqual(mapSessionToExport({ ...row, fail_when: { errorPage: true, question: true } }, []).failWhen, { errorPage: true, question: true });
  for (const fail_when of [null, {}, { errorPage: false }]) assert.equal('failWhen' in mapSessionToExport({ ...row, fail_when }, []), false, JSON.stringify(fail_when));
  const session = (failWhen) => ({ sourceId: 's4', title: 'T', tags: [], meta: {}, actions: [], ...(failWhen !== undefined ? { failWhen } : {}) });
  const bundle = { formatVersion: 1, environments: [], datasets: [], projects: [{ name: 'P', sessions: [session({ scriptError: true, errorPage: 'yes', other: true }), session(undefined), session({ question: false })] }], standaloneSessions: [session({ question: true })] };
  const plan = planImport(bundle, [], [], []);
  assert.deepEqual(plan.projects[0].sessions.map(s => s.failWhen ?? null), [{ scriptError: true }, null, null]);
  assert.deepEqual(plan.groupedStandaloneProjects.flatMap(p => p.sessions).map(s => s.failWhen ?? null), [{ question: true }]);
});
