import { test } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import { getEnvironmentByName, createEnvironment, getEnvironments } from './environmentService.js';

test('createEnvironment + getEnvironmentByName: round-trips without any project scoping', async () => {
  const created = await createEnvironment('acct-wide-test-env');
  const found = await getEnvironmentByName('acct-wide-test-env');
  assert.equal(found.id, created.id);
  assert.equal(found.name, 'acct-wide-test-env');
  await query('DELETE FROM environments WHERE id = $1', [created.id]);
});

test('getEnvironmentByName: returns null when no environment with that name exists', async () => {
  const found = await getEnvironmentByName('does-not-exist-anywhere');
  assert.equal(found, null);
});

test('getEnvironments: the same environment is visible regardless of which project references it', async () => {
  const projA = await query(`INSERT INTO projects (name) VALUES ('Env Acct-Wide Test A') RETURNING id`);
  const projB = await query(`INSERT INTO projects (name) VALUES ('Env Acct-Wide Test B') RETURNING id`);
  const env = await createEnvironment('shared-across-projects-env');

  await query(`INSERT INTO sessions (project_id, title, status, default_environment_id) VALUES ($1, 'S1', 'completed', $2)`, [projA.rows[0].id, env.id]);
  await query(`INSERT INTO sessions (project_id, title, status, default_environment_id) VALUES ($1, 'S2', 'completed', $2)`, [projB.rows[0].id, env.id]);

  const all = await getEnvironments();
  assert.ok(all.some(e => e.id === env.id));

  const { rows } = await query(
    `SELECT DISTINCT default_environment_id FROM sessions WHERE project_id = ANY($1)`,
    [[projA.rows[0].id, projB.rows[0].id]]
  );
  assert.equal(rows.length, 1, 'both projects\' sessions must resolve to the exact same environment row');
  assert.equal(rows[0].default_environment_id, env.id);

  await query('DELETE FROM projects WHERE id = ANY($1)', [[projA.rows[0].id, projB.rows[0].id]]);
  await query('DELETE FROM environments WHERE id = $1', [env.id]);
});

// The website address (BASE_URL): what is not an address is refused before it is stored, an
// address without https:// is completed, and the page is told when a name already existed.
test('the website address of an environment must be a web address, in the service and through the API', async () => {
  const { upsertVariable, getVariables } = await import('./environmentService.js');
  const env = await createEnvironment(`web-address-${Date.now()}`);
  try {
    await assert.rejects(() => upsertVariable(env.id, 'BASE_URL', 'my shop'), (e) => e.status === 400 && e.code === 'INVALID_WEB_ADDRESS' && e.message === 'Enter a web address, like https://staging.example.com.');
    assert.deepEqual(await getVariables(env.id), [], 'nothing was stored');
    assert.equal((await upsertVariable(env.id, 'BASE_URL', 'staging.example.com')).value, 'https://staging.example.com');
    assert.equal((await upsertVariable(env.id, 'SHOP_NAME', 'my shop')).value, 'my shop', 'any other value is free text');

    const api = async (key, value) => { const r = await fetch(`http://localhost:${process.env.BACKEND_PORT || 5000}/api/environments/${env.id}/variables/${key}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.QA_DASHBOARD_KEY || process.env.QA_CI_KEY}` }, body: JSON.stringify({ value }) }); return { status: r.status, data: await r.json() }; };
    const refused = await api('BASE_URL', 'not an address');
    assert.equal(refused.status, 400); assert.equal(refused.data.code, 'INVALID_WEB_ADDRESS'); assert.equal(refused.data.error, 'Enter a web address, like https://staging.example.com.');
    const again = await api('BASE_URL', 'https://live.example.com');
    assert.equal(again.status, 200); assert.equal(again.data.existed, true, 'the name was there: its value was changed'); assert.equal(again.data.variable.value, 'https://live.example.com');
    const fresh = await api('USERNAME', 'ada@example.com');
    assert.equal(fresh.data.existed, false);
  } finally { await query('DELETE FROM environments WHERE id = $1', [env.id]); }
});
