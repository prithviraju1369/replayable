// Who may open a run's picture, against the real database and the running backend (BACKEND_PORT).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import { generateApiKey } from '../lib/tokens.js';
import { putScreenshot, deleteRunScreenshots } from '../services/storageService.js';

const ORIGIN = `http://localhost:${process.env.BACKEND_PORT || 5000}`;
const stamp = Date.now().toString(36), orgIds = [], runIds = [];
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('picture')]);
const get = (path, key) => fetch(ORIGIN + path, { headers: key ? { Authorization: `Bearer ${key}` } : {}, redirect: 'manual' });

async function makeOrg(label) {
  const { rows: [org] } = await query(`INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id`, [label, `pics-${label}-${stamp}`]);
  orgIds.push(org.id);
  const { rows: [project] } = await query('INSERT INTO projects (name, org_id) VALUES ($1, $2) RETURNING id', [label, org.id]);
  const { rows: [session] } = await query(`INSERT INTO sessions (project_id, title, status) VALUES ($1, 's', 'completed') RETURNING id`, [project.id]);
  const { rows: [run] } = await query(`INSERT INTO runs (session_id, status, matrix_id) VALUES ($1, 'failed', gen_random_uuid()) RETURNING id, matrix_id`, [session.id]);
  runIds.push(run.id);
  await putScreenshot(run.id, 'step-001.png', png);
  const keys = {};
  for (const kind of ['org', 'worker']) {
    const k = generateApiKey(kind); keys[kind] = k.token;
    await query('INSERT INTO api_keys (org_id, kind, name, prefix, token_hash) VALUES ($1, $2, $3, $4, $5)', [org.id, kind, kind, k.prefix, k.hash]);
  }
  return { run, keys };
}
const report = (runId, sequence, path, storage = 'runner', url = null) => query(
  `INSERT INTO run_results (run_id, sequence, status, screenshot_path, screenshot_storage, screenshot_url) VALUES ($1, $2, 'failed', $3, $4, $5)`, [runId, sequence, path, storage, url]);

after(async () => {
  for (const id of runIds) await deleteRunScreenshots(id).catch(() => {});
  if (orgIds.length) await query('DELETE FROM organizations WHERE id = ANY($1)', [orgIds]);
});

test('a run id opens no picture: a sign-in or key of its workspace does, and the link given with the results', async () => {
  const mine = await makeOrg('mine'), other = await makeOrg('other');
  const bare = `/api/screenshots/${mine.run.id}/step-001.png`;
  assert.equal((await get(bare)).status, 401, 'nobody');
  assert.equal((await get(bare, other.keys.org)).status, 404, 'another workspace');
  assert.equal((await get(bare.replace('/api/screenshots', '/api/Screenshots'), other.keys.org)).status, 404, 'another workspace, other letters');
  assert.equal((await get(bare, mine.keys.worker)).status, 403, 'a computer\'s key reads no pictures');
  const own = await get(bare, mine.keys.org);
  assert.equal(own.status, 200); assert.deepEqual(Buffer.from(await own.arrayBuffer()), png);

  // As a hosted run reports it, as an uploaded picture is reported, and one that names another run's picture.
  await report(mine.run.id, 1, `${mine.run.id}/step-001.png`);
  await report(mine.run.id, 2, `${mine.run.id}/step-001.png`, 'cloud', bare);
  await report(mine.run.id, 3, `${other.run.id}/step-001.png`);
  await report(mine.run.id, 4, null, 'cloud', `/api/screenshots/${other.run.id}/step-001.png`);
  // A computer's key reads the results and is given no link either.
  const asWorker = await (await get(`/api/runs/${mine.run.id}/results`, mine.keys.worker)).json();
  assert.equal(asWorker.results.length, 4); assert.ok(!JSON.stringify(asWorker).includes('sig='));
  for (const where of [`/api/runs/${mine.run.id}/results`, `/api/runs/matrix/${mine.run.matrix_id}`]) {
    const { results } = await (await get(where, mine.keys.org)).json();
    const [hosted, uploaded, foreign, foreignUrl] = results;
    for (const r of [hosted, uploaded]) {
      const open = await get(r.screenshot_link);
      assert.equal(open.status, 200, where); assert.deepEqual(Buffer.from(await open.arrayBuffer()), png);
      assert.match(open.headers.get('content-security-policy') || '', /sandbox/); assert.equal(open.headers.get('x-content-type-options'), 'nosniff');
    }
    assert.equal(uploaded.screenshot_url, uploaded.screenshot_link);
    assert.equal(foreign.screenshot_link, undefined); assert.equal(foreignUrl.screenshot_link, undefined);
    // Changed in any way, the link opens nothing.
    const link = hosted.screenshot_link;
    assert.equal((await get(link.replace(mine.run.id, other.run.id))).status, 401, 'another run');
    assert.equal((await get(link.replace('step-001', 'step-002'))).status, 401, 'another step');
    assert.equal((await get(link.replace(/until=\d+/, (m) => `until=${Number(m.slice(6)) + 3600}`))).status, 401, 'a later end');
    assert.equal((await get(link.replace(/sig=.*/, 'sig=x'))).status, 401, 'a made-up signature');
  }
});
