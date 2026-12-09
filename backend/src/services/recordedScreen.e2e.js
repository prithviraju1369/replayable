// The screen size a test was recorded at goes with every copy of it (the third look of 2026-12-07, N5:
// "Duplicate test" made a copy without "Recorded at 1280 × 900", so the copy ran at 1920 × 1080).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import { copySteps } from './copyStepsService.js';
import { splitSession, mergeSessions } from './splitMergeService.js';
import { buildExportBundle, executeImportBundle } from './exportImportService.js';
import { createRun, getRunById, getRunsBySession, screenOf } from './runService.js';

const SIZE = { width: 1280, height: 900 };
const projects = [];
async function project(name) {
  const { rows: [p] } = await query(`INSERT INTO projects (name) VALUES ($1) RETURNING id`, [`${name} ${Date.now().toString(36)}`]);
  projects.push(p.id);
  return p.id;
}
async function recorded(projectId, title, viewport = SIZE, steps = 4) {
  const { rows: [s] } = await query(`INSERT INTO sessions (project_id, title, status, completed_at, viewport) VALUES ($1, $2, 'completed', NOW(), $3) RETURNING id`, [projectId, title, viewport ? JSON.stringify(viewport) : null]);
  for (let i = 1; i <= steps; i++) await query(`INSERT INTO actions (session_id, sequence, action_type, locator_value_1) VALUES ($1, $2, 'click', $3)`, [s.id, i, `#b${i}`]);
  return s.id;
}
const sizeOf = async (id) => (await query('SELECT viewport FROM sessions WHERE id = $1', [id])).rows[0].viewport;
const stepIds = async (id) => (await query('SELECT id FROM actions WHERE session_id = $1 ORDER BY sequence', [id])).rows.map(r => r.id);

after(async () => {
  // Imports make projects of their own: found by the tests they hold.
  await query(`DELETE FROM projects WHERE id = ANY($1) OR name LIKE 'Recorded size export %'`, [projects]);
});

test('"Duplicate test" and "Copy steps into a new test" keep the recorded screen size; a run of the copy takes it', async () => {
  const p = await project('Recorded size copy');
  const source = await recorded(p, 'Shop checkout');
  const { session } = await copySteps(source, await stepIds(source), { mode: 'new', projectId: p, title: 'Shop checkout (copy)' });
  assert.deepEqual(await sizeOf(session.id), SIZE);
  assert.deepEqual(session.viewport, SIZE, 'the answer says it too');
  // A run that names no device replays at that size, as a run of the original does.
  const run = await createRun(session.id, 'dashboard', null, null, 'desktop', null, { recordedSize: true });
  assert.deepEqual(run.viewport, SIZE);
  assert.deepEqual((await getRunById(run.id)).screen, SIZE);
  // Lists of runs say the screen too (an added field).
  assert.deepEqual((await getRunsBySession(session.id))[0].screen, SIZE);
  // A test with no recorded size: its copy has none either, and runs as before (the desktop size).
  const bare = await recorded(p, 'No size', null);
  const { session: bareCopy } = await copySteps(bare, await stepIds(bare), { mode: 'new', projectId: p, title: 'No size (copy)' });
  assert.equal(await sizeOf(bareCopy.id), null);
  const bareRun = await createRun(bareCopy.id, 'dashboard', null, null, 'desktop', null, { recordedSize: true });
  assert.equal(bareRun.viewport, null);
  assert.deepEqual(screenOf(bareRun), { width: 1920, height: 1080 });
});

test('each part of a split test keeps the recorded screen size; a merged test takes that of its first part', async () => {
  const p = await project('Recorded size split');
  const whole = await recorded(p, 'Whole', SIZE, 4);
  const { children } = await splitSession(whole, [2]);
  assert.equal(children.length, 2);
  for (const c of children) assert.deepEqual(await sizeOf(c.id), SIZE);
  const other = await recorded(p, 'Other', { width: 1440, height: 800 }, 2);
  const { session } = await mergeSessions([whole, other], p, 'Merged');
  assert.deepEqual(await sizeOf(session.id), SIZE);
});

test('an export says the recorded screen size and an import keeps it; a size no browser has is left out', async () => {
  const p = await project('Recorded size export');
  const id = await recorded(p, 'Exported');
  const bundle = await buildExportBundle({ projectIds: [p] });
  const said = bundle.projects[0].sessions.find(s => s.title === 'Exported');
  assert.deepEqual(said.viewport, SIZE);
  // A second test in the file with a size that cannot be: imported without one.
  bundle.projects[0].sessions.push({ ...said, sourceId: undefined, title: 'Odd size', viewport: { width: 5, height: 99999 } });
  await executeImportBundle(JSON.parse(JSON.stringify(bundle)));
  const { rows } = await query(`SELECT s.title, s.viewport FROM sessions s WHERE s.title IN ('Exported', 'Odd size') AND s.id <> $1 AND s.project_id IN (SELECT id FROM projects WHERE name LIKE 'Recorded size export %') ORDER BY s.created_at DESC`, [id]);
  assert.deepEqual(rows.find(r => r.title === 'Exported').viewport, SIZE);
  assert.equal(rows.find(r => r.title === 'Odd size').viewport, null);
});
