import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import {
  getDatasets, createDataset, deleteDataset,
  upsertDatasetRow, generateSessionsFromDataset,
} from './datasetService.js';

const cleanupDatasetIds = [];
const cleanupProjectIds = [];

after(async () => {
  if (cleanupDatasetIds.length) await query('DELETE FROM datasets WHERE id = ANY($1)', [cleanupDatasetIds]);
  if (cleanupProjectIds.length) await query('DELETE FROM projects WHERE id = ANY($1)', [cleanupProjectIds]);
});

test('createDataset + getDatasets: round-trips without any project scoping', async () => {
  const created = await createDataset('acct-wide-test-dataset');
  cleanupDatasetIds.push(created.id);
  const all = await getDatasets();
  assert.ok(all.some(d => d.id === created.id && d.name === 'acct-wide-test-dataset'));
});

test('generateSessionsFromDataset: targets an arbitrary project, independent of any "home" project for the dataset', async () => {
  const proj = await query(`INSERT INTO projects (name) VALUES ('Dataset Acct-Wide Target') RETURNING id`);
  cleanupProjectIds.push(proj.rows[0].id);

  const templateProj = await query(`INSERT INTO projects (name) VALUES ('Dataset Acct-Wide Template Owner') RETURNING id`);
  cleanupProjectIds.push(templateProj.rows[0].id);
  const { rows: [template] } = await query(
    `INSERT INTO sessions (project_id, title, status) VALUES ($1, 'Template', 'completed') RETURNING id`,
    [templateProj.rows[0].id]
  );
  await query(
    `INSERT INTO actions (session_id, sequence, action_type, locator_value_1) VALUES ($1, 1, 'click', '#go')`,
    [template.id]
  );

  const dataset = await createDataset('acct-wide-gen-dataset');
  cleanupDatasetIds.push(dataset.id);
  await upsertDatasetRow(dataset.id, { identifier: 'row-1', username: 'user1', password: 'pw1' });

  const created = await generateSessionsFromDataset(template.id, dataset.id, proj.rows[0].id);
  assert.equal(created.length, 1);
  assert.equal(created[0].project_id, proj.rows[0].id);
});

test('deleteDataset: removes it from the account-wide list', async () => {
  const created = await createDataset('acct-wide-delete-test');
  await deleteDataset(created.id);
  const all = await getDatasets();
  assert.ok(!all.some(d => d.id === created.id));
});
