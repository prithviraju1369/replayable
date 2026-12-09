// "Run the failed ones again" of a batch, against the real database.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import { rerunFailed } from './runBatchService.js';

const stamp = Date.now().toString(36); const orgs = [];
after(async () => { await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs]); });
const org = async (n) => { const { rows: [o] } = await query(`INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id`, [n, `rerun-${n}-${stamp}`]); orgs.push(o.id); return o.id; };

test('only the failed runs, with their environment and size, as a batch of their own', async () => {
  const o = await org('a'), other = await org('b');
  const { rows: [p] } = await query(`INSERT INTO projects (name, org_id) VALUES ('p', $1) RETURNING id`, [o]);
  const { rows: [e] } = await query(`INSERT INTO environments (name, org_id) VALUES ('Staging', $1) RETURNING id`, [o]);
  const mk = async (t) => { const { rows: [s] } = await query(`INSERT INTO sessions (project_id, title, status) VALUES ($1, $2, 'completed') RETURNING id`, [p.id, t]); await query(`INSERT INTO actions (session_id, sequence, action_type, url) VALUES ($1, 1, 'navigate', 'https://example.com/')`, [s.id]); return s.id; };
  const good = await mk('good'), bad = await mk('bad'), fox = await mk('fox');
  const { rows: [b] } = await query(`INSERT INTO run_batches (tag, environment_name, status, org_id, device_profile) VALUES ('smoke', 'Staging', 'failed', $1, 'desktop') RETURNING *`, [o]);
  const run = (s, status, grid = null) => query(`INSERT INTO runs (session_id, status, batch_id, environment_id, device_profile, grid) VALUES ($1, $2, $3, $4, 'desktop', $5)`, [s, status, b.id, e.id, grid]);
  await run(good, 'completed'); await run(bad, 'failed'); await run(fox, 'failed', JSON.stringify({ provider: 'local', engine: 'firefox' }));
  await assert.rejects(rerunFailed(b.id, other), (x) => x.status === 404, 'another organization never sees it');
  const got = await rerunFailed(b.id, o);
  assert.equal(got.started, 2); assert.deepEqual(got.skipped, [], 'the Firefox run is run again too');
  const { rows } = await query('SELECT session_id, environment_id, device_profile FROM runs WHERE batch_id = $1', [got.batchId]);
  assert.deepEqual(rows.sort((x, y) => x.session_id.localeCompare(y.session_id)), [{ session_id: bad, environment_id: e.id, device_profile: 'desktop' }, { session_id: fox, environment_id: e.id, device_profile: 'desktop' }].sort((x, y) => x.session_id.localeCompare(y.session_id)));
  const { rows: [nb] } = await query('SELECT tag, environment_name, org_id FROM run_batches WHERE id = $1', [got.batchId]);
  assert.deepEqual(nb, { tag: 'smoke', environment_name: 'Staging', org_id: o });
  assert.equal((await query('SELECT count(*)::int n FROM runs WHERE batch_id = $1', [b.id])).rows[0].n, 3, 'the first batch is as it was');
  for (let i = 0; i < 40 && !(await query('SELECT 1 FROM jobs j JOIN runs r ON r.id = j.run_id WHERE r.batch_id = $1', [got.batchId])).rows.length; i++) await new Promise(r => setTimeout(r, 50));
  assert.ok((await query('SELECT count(*)::int n FROM jobs j JOIN runs r ON r.id = j.run_id WHERE r.batch_id = $1', [got.batchId])).rows[0].n >= 1);
  await assert.rejects(rerunFailed(got.batchId, o), (x) => x.code === 'BATCH_RUNNING');
  await query(`UPDATE runs SET status = 'completed' WHERE batch_id = $1`, [b.id]);
  await assert.rejects(rerunFailed(b.id, o), (x) => x.code === 'NOTHING_FAILED');
  await new Promise(r => setTimeout(r, 400));
});

test('a failed run that had no environment (as recorded) is run again, not left out as "its environment was deleted"', async () => {
  const o = await org('c');
  const { rows: [p] } = await query(`INSERT INTO projects (name, org_id) VALUES ('p', $1) RETURNING id`, [o]);
  const { rows: [s] } = await query(`INSERT INTO sessions (project_id, title, status) VALUES ($1, 'as recorded', 'completed') RETURNING id`, [p.id]);
  await query(`INSERT INTO actions (session_id, sequence, action_type, url) VALUES ($1, 1, 'navigate', 'https://example.com/')`, [s.id]);
  const { rows: [b] } = await query(`INSERT INTO run_batches (environment_name, status, org_id, device_profile) VALUES ('As recorded', 'failed', $1, 'desktop') RETURNING *`, [o]);
  await query(`INSERT INTO runs (session_id, status, batch_id, environment_id, device_profile) VALUES ($1, 'failed', $2, NULL, 'desktop')`, [s.id, b.id]);
  const got = await rerunFailed(b.id, o);
  assert.equal(got.started, 1); assert.deepEqual(got.skipped, []);
  const { rows } = await query('SELECT session_id, environment_id FROM runs WHERE batch_id = $1', [got.batchId]);
  assert.deepEqual(rows, [{ session_id: s.id, environment_id: null }]);
  const { rows: [nb] } = await query('SELECT tag, story, environment_name FROM run_batches WHERE id = $1', [got.batchId]);
  assert.deepEqual(nb, { tag: null, story: null, environment_name: 'As recorded' });
  await new Promise(r => setTimeout(r, 400));
});
