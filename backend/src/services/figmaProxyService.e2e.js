import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import { getNodeData, getNodeImage, getNodeImages, fetchContentChildren } from './figmaProxyService.js';

let projectWithFigma, projectWithoutFigma;

before(async () => {
  const a = await query(`INSERT INTO projects (name, figma_file_key, figma_token) VALUES ('Proxy Test With Figma', 'file123', 'tok123') RETURNING id`);
  const b = await query(`INSERT INTO projects (name) VALUES ('Proxy Test Without Figma') RETURNING id`);
  projectWithFigma = a.rows[0].id;
  projectWithoutFigma = b.rows[0].id;
});

after(async () => {
  await query('DELETE FROM projects WHERE id = ANY($1)', [[projectWithFigma, projectWithoutFigma]]);
});

test('getNodeData: throws PROJECT_NOT_FOUND for a nonexistent project', async () => {
  await assert.rejects(
    getNodeData('00000000-0000-0000-0000-000000000000', 'n1'),
    (err) => err.code === 'PROJECT_NOT_FOUND'
  );
});

test('getNodeData: throws FIGMA_NOT_CONFIGURED when the project has no figma_token/figma_file_key', async () => {
  await assert.rejects(
    getNodeData(projectWithoutFigma, 'n1'),
    (err) => err.code === 'FIGMA_NOT_CONFIGURED'
  );
});

test('getNodeData: a token brought by the caller is never used (the override path is gone)', async () => {
  await assert.rejects(
    getNodeData('00000000-0000-0000-0000-000000000000', 'n1', { figmaToken: 'adhoc-tok', figmaFileKey: 'adhoc-file' }),
    (err) => err.code === 'PROJECT_NOT_FOUND'
  );
  await assert.rejects(
    getNodeData(projectWithoutFigma, 'n1', { figmaToken: 'adhoc-tok', figmaFileKey: 'adhoc-file' }),
    (err) => err.code === 'FIGMA_NOT_CONFIGURED'
  );
});

test('getNodeImages: returns {} immediately for an empty nodeIds array without resolving any config', async () => {
  const result = await getNodeImages(projectWithoutFigma, []);
  assert.deepEqual(result, {});
});
