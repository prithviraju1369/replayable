// Product review follow-ups against the real database: the batch size cap and the paged
// batch list, the dataset copy guard and CSV download, a comparison column run again for a
// dataset row, and the remembered BrowserStack refusal.
process.env.EXECUTION_MODE = 'push';
process.env.RUNNER_URL = 'http://127.0.0.1:1'; // nothing listens: a dispatched run fails at once
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import { encrypt } from '../lib/crypto.js';
import { createEnvironment } from './environmentService.js';
import { createRunBatch, listRunBatchesPage, listRunBatches, previewRunBatch } from './runBatchService.js';
import { createDataset, upsertDatasetRow, setColumns, generateSessionsFromDataset, generateSessionsFromMultipleDatasets, existingCopies, exportCsv } from './datasetService.js';
import { runDataset } from './datasetRunService.js';
import { createRun, updateRunStatus, getMatrix, noteGridCredentials } from './runService.js';

const stamp = Date.now().toString(36);
const orgIds = [];
after(async () => { await query('DELETE FROM organizations WHERE id = ANY($1)', [orgIds]); });

async function org(label, settings = {}) {
  const { rows: [o] } = await query(`INSERT INTO organizations (name, slug, settings) VALUES ($1, $2, $3) RETURNING id`, [`Review ${label}`, `review-${label}-${stamp}`, JSON.stringify(settings)]);
  orgIds.push(o.id);
  return o.id;
}
async function project(orgId, name = 'P') {
  return (await query(`INSERT INTO projects (name, org_id) VALUES ($1, $2) RETURNING id`, [name, orgId])).rows[0].id;
}
async function testIn(projectId, title, tags = []) {
  const { rows: [s] } = await query(`INSERT INTO sessions (project_id, title, status, completed_at, tags) VALUES ($1, $2, 'completed', NOW(), $3) RETURNING id`, [projectId, title, tags]);
  await query(`INSERT INTO actions (session_id, sequence, action_type, url) VALUES ($1, 1, 'navigate', 'https://example.com')`, [s.id]);
  return s.id;
}
const settingsOf = async (orgId) => (await query('SELECT settings FROM organizations WHERE id = $1', [orgId])).rows[0].settings;

test('batch size: a batch of any size starts', async () => {
  const orgId = await org('cap');
  const projectId = await project(orgId);
  await createEnvironment('staging', orgId);
  for (let i = 0; i < 11; i++) await testIn(projectId, `t${i}`, ['big']);
  const started = await createRunBatch('big', 'staging', 'cli', null, null, orgId);
  assert.equal(started.queued.length, 11);
});

test('batch list: pages of the newest first reach every batch once, also across batches started in the same instant', async () => {
  const orgId = await org('paging');
  const other = await org('paging-other');
  // 120 batches, in groups of 7 sharing one start time (the id decides inside a group).
  await query(
    `INSERT INTO run_batches (tag, environment_name, status, org_id, created_at)
     SELECT 'b' || g, 'staging', 'completed', $1, NOW() - make_interval(mins => (g / 7)) FROM generate_series(1, 120) g`, [orgId]);
  await query(`INSERT INTO run_batches (tag, environment_name, status, org_id) VALUES ('theirs', 'staging', 'completed', $1)`, [other]);

  const seen = [];
  let before; let pages = 0;
  for (;;) {
    const page = await listRunBatchesPage(orgId, { before });
    pages += 1;
    seen.push(...page.batches);
    assert.ok(!('cursor_at' in (page.batches[0] || {})), 'the cursor column is not part of a batch');
    if (!page.next) break;
    assert.equal(page.batches.length, 50);
    before = page.next;
  }
  assert.equal(pages, 3);
  assert.equal(seen.length, 120);
  assert.equal(new Set(seen.map(b => b.id)).size, 120, 'no batch twice');
  assert.ok(seen.every(b => b.tag !== 'theirs'), 'another organization never appears');
  const times = seen.map(b => new Date(b.created_at).getTime());
  assert.deepEqual(times, [...times].sort((a, b) => b - a), 'newest first throughout');

  const small = await listRunBatchesPage(orgId, { limit: '10' });
  assert.equal(small.batches.length, 10);
  assert.deepEqual(small.batches.map(b => b.id), seen.slice(0, 10).map(b => b.id));
  assert.ok(small.next);
  assert.equal((await listRunBatchesPage(orgId, { limit: 100, before: (await listRunBatchesPage(orgId, { limit: 100 })).next })).batches.length, 20);
  assert.equal((await listRunBatches(orgId)).length, 50, 'the older call still gives the newest 50');
  await assert.rejects(listRunBatchesPage(orgId, { before: 'nonsense' }), (e) => e.code === 'BAD_CURSOR' && e.status === 400);
  await assert.rejects(listRunBatchesPage(orgId, { limit: 'many' }), (e) => e.code === 'BAD_LIMIT');
});

test('datasets: a second "copy per row" is refused with the number that exist, until asked for; the CSV carries no secret', async () => {
  const orgId = await org('datasets');
  const projectId = await project(orgId);
  const template = await testIn(projectId, 'Sign in');
  const dataset = await createDataset(`people-${stamp}`, orgId);
  await setColumns(dataset.id, [{ name: 'IDENTIFIER' }, { name: 'USERNAME' }, { name: 'PASSWORD', secret: true }, { name: 'PLAN' }, { name: 'CARD', secret: true }]);
  await upsertDatasetRow(dataset.id, { identifier: 'gold', values: { USERNAME: 'ada@example.com', PASSWORD: 'hunter2-secret', PLAN: 'Gold, yearly', CARD: '4111111111111111' } });
  await upsertDatasetRow(dataset.id, { identifier: 'silver', values: { USERNAME: 'bob@example.com', PASSWORD: 'correct-horse', PLAN: 'Silver' } });

  assert.equal(await existingCopies(template, [dataset.id]), 0);
  const first = await generateSessionsFromDataset(template, dataset.id, projectId);
  assert.equal(first.length, 2);
  assert.equal(await existingCopies(template, [dataset.id]), 2);
  for (const make of [() => generateSessionsFromDataset(template, dataset.id, projectId), () => generateSessionsFromMultipleDatasets(template, [dataset.id], projectId)]) {
    await assert.rejects(make(), (e) => e.code === 'COPIES_EXIST' && e.status === 409 && e.existing === 2);
  }
  assert.equal(await existingCopies(template, [dataset.id]), 2, 'a refusal made nothing');
  const more = await generateSessionsFromMultipleDatasets(template, [dataset.id], projectId, undefined, {}, { allowDuplicates: true });
  assert.equal(more.length, 2);
  assert.equal(await existingCopies(template, [dataset.id]), 4);
  // A copy made before copies remembered their origin is recognised by its name and row.
  await query(`UPDATE sessions SET meta = '{}' WHERE id = $1`, [first[0].id]);
  assert.equal(await existingCopies(template, [dataset.id]), 4);
  // Another test's copies for the same dataset are not this test's.
  const otherTemplate = await testIn(projectId, 'Checkout');
  assert.equal(await existingCopies(otherTemplate, [dataset.id]), 0);

  const out = await exportCsv(dataset.id);
  assert.deepEqual(out.secretColumns, ['PASSWORD', 'CARD']);
  assert.equal(out.rows, 2);
  assert.equal(out.csv, 'IDENTIFIER,USERNAME,PASSWORD,PLAN,CARD\r\ngold,ada@example.com,,"Gold, yearly",\r\nsilver,bob@example.com,,Silver,\r\n');
  for (const secret of ['hunter2', 'correct-horse', '4111']) assert.ok(!out.csv.includes(secret));
});

test('comparison by dataset row: one row is run again into the same comparison; a row or comparison of another test is refused', async () => {
  const orgId = await org('rerun');
  const projectId = await project(orgId);
  const sessionId = await testIn(projectId, 'Sign in');
  const dataset = await createDataset(`rows-${stamp}`, orgId);
  const a = await upsertDatasetRow(dataset.id, { identifier: 'a', values: { USERNAME: 'a' } });
  await upsertDatasetRow(dataset.id, { identifier: 'b', values: { USERNAME: 'b' } });
  await query(`INSERT INTO workers (org_id, name, kind) VALUES ($1, 'w', 'local')`, [orgId]).catch(() => {});
  const system = { type: 'system' };
  const firstRun = await runDataset({ sessionId, datasetId: dataset.id, orgId, auth: system });
  assert.equal(firstRun.runs.length, 2);

  const again = await runDataset({ sessionId, rowIds: [a.id], matrixId: firstRun.matrixId, orgId, auth: system });
  assert.equal(again.matrixId, firstRun.matrixId);
  assert.equal(again.runs.length, 1);
  assert.equal(again.runs[0].label, 'a');
  const matrix = await getMatrix(firstRun.matrixId);
  assert.equal(matrix.runs.length, 3);
  assert.equal(matrix.runs.filter(r => r.dataset_row_id === a.id).length, 2);
  assert.ok(matrix.runs.every(r => 'queued_at' in r));

  const otherTest = await testIn(projectId, 'Other');
  await assert.rejects(runDataset({ sessionId: otherTest, rowIds: [a.id], matrixId: firstRun.matrixId, orgId, auth: system }), (e) => e.status === 404 && e.body.code === 'MATRIX_NOT_FOUND');
  const stranger = await upsertDatasetRow((await createDataset(`rows2-${stamp}`, orgId)).id, { identifier: 'z', values: {} });
  await assert.rejects(runDataset({ sessionId, rowIds: [stranger.id], matrixId: firstRun.matrixId, orgId, auth: system }), (e) => e.status === 400 && e.body.code === 'ROW_NOT_IN_COMPARISON');
  await assert.rejects(runDataset({ sessionId, matrixId: firstRun.matrixId, orgId, auth: system }), (e) => e.body.code === 'ROW_REQUIRED');
  await assert.rejects(runDataset({ sessionId, rowIds: [a.id], matrixId: 'x', orgId, auth: system }), (e) => e.body.code === 'MATRIX_NOT_FOUND');
});

test('BrowserStack: a run refused for its credentials is remembered on the organization, and forgotten when a session opens', async () => {
  const orgId = await org('grid', { browserstack_username: 'u', browserstack_access_key_enc: encrypt('key-1234'), browserstack_key_last4: '1234' });
  const bare = await org('grid-bare');
  const sessionId = await testIn(await project(orgId), 'Edge');
  const bareSession = await testIn(await project(bare), 'Edge');
  const grid = { provider: 'browserstack', id: 'edge-win11', label: 'Edge' };
  const refusal = 'BrowserStack refused the saved key. Check the username and access key under Settings → BrowserStack.';

  // Busy parallels say nothing about the key.
  const busy = await createRun(sessionId, 'dashboard', null, null, 'desktop', null, { grid });
  await updateRunStatus(busy.id, 'failed', { failureReason: 'Every parallel of your BrowserStack plan was busy. Run it again when a session is free.' });
  assert.equal(await noteGridCredentials({ ...busy, status: 'failed', failure_reason: 'Every parallel of your BrowserStack plan was busy.' }), null);
  assert.equal((await settingsOf(orgId)).browserstack_refused_at, undefined);

  const refused = await createRun(sessionId, 'dashboard', null, null, 'desktop', null, { grid });
  const done = await updateRunStatus(refused.id, 'failed', { failureReason: refusal });
  assert.equal(await noteGridCredentials(done), 'refused');
  const at = (await settingsOf(orgId)).browserstack_refused_at;
  assert.ok(at && !Number.isNaN(new Date(at).getTime()), 'a time is stored');
  // A second refusal keeps the first time; the key itself is untouched.
  await noteGridCredentials(done);
  const s = await settingsOf(orgId);
  assert.equal(s.browserstack_refused_at, at);
  assert.equal(s.browserstack_key_last4, '1234');

  // A plain Chromium run that failed changes nothing.
  const plain = await createRun(sessionId, 'dashboard', null);
  assert.equal(await noteGridCredentials({ ...plain, status: 'failed', failure_reason: refusal }), null);

  // A session opens with the stored key: the refusal no longer applies.
  const ok = await createRun(sessionId, 'dashboard', null, null, 'desktop', null, { grid });
  const running = await updateRunStatus(ok.id, 'running', { grid: { sessionId: 'abc123', sessionUrl: 'https://automate.browserstack.com/s/abc123' } });
  assert.equal(await noteGridCredentials(running), 'accepted');
  assert.equal((await settingsOf(orgId)).browserstack_refused_at, undefined);

  // An organization with no stored credentials is never flagged.
  const stray = await createRun(bareSession, 'dashboard', null, null, 'desktop', null, { grid });
  await noteGridCredentials({ ...stray, status: 'failed', failure_reason: refusal });
  assert.equal((await settingsOf(bare)).browserstack_refused_at, undefined);
});
