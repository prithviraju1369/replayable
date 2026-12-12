// Tests brought over from code keep their values where a person changes them: the settings in the
// import's environment, the rows of a test run once per row in its dataset (real API, real database).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';
import { resolveRunLayers } from '../services/runVariables.js';

const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const stamp = Date.now().toString(36);
const emails = [];
after(async () => {
  await new Promise(r => server.close(r));
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]);
  const ids = rows.map(r => r.id);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
  await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]);
  await query('DELETE FROM users WHERE id = ANY($1)', [ids]);
  await closePool();
});
async function api(path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
async function person(name, into = null, role = 'member') {
  const email = `e2e-places-${name}-${stamp}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name } });
  assert.equal(reg.status, 201, reg.text);
  const { rows: [m] } = await query('SELECT m.org_id, u.id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = $1', [email]);
  if (!into) return { token: reg.data.token, orgId: m.org_id, userId: m.id };
  await query('INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, $3)', [into.orgId, m.id, role]);
  const sw = await api('/auth/switch-org', { method: 'POST', token: reg.data.token, body: { orgId: into.orgId } });
  assert.equal(sw.status, 200, sw.text);
  return { token: sw.data.token, orgId: into.orgId, userId: m.id };
}

const L = (css) => ({ css });
const FILE = (over = {}) => ({
  format: 'replayable-migration/1', source: { framework: 'playwright' }, project: 'Data shop',
  settings: [{ name: 'BASE_URL', value: 'https://shop.example.com/' }, { name: 'SHOP_USER', value: 'maya' }],
  pieces: [],
  tests: [
    { id: 'buy', title: 'Buys ${item}', from: [{ file: 'buy.spec.ts', test: 'buys' }], rows: [{ id: 'a', name: 'backpack', item: 'Backpack', price: '29.99' }, { id: 'b', name: 'light', item: 'Bike Light', price: '9.99' }],
      steps: [{ open: '{{BASE_URL}}/' }, { type: '{{SHOP_USER}}', into: L('#user') }, { click: { text: '${item}' } }, { check: 'text', on: L('.price'), is: '${price}' }] },
    { id: 'search', title: 'Searches for ${q}', from: [{ file: 's.spec.ts', test: 'searches' }], rows: [{ q: '' }, { q: 'shoe' }],
      steps: [{ open: '{{BASE_URL}}/' }, { type: '${q}', into: L('#q') }, { check: 'shown', on: L('.results') }] },
  ],
  notConverted: [], ...over,
});
const text = (d) => JSON.stringify(d);
const bring = (who, doc, more = {}) => api('/code-import', { method: 'POST', token: who.token, body: { file: text(doc), ...more } });

let owner, project, testId, datasetId, envId;
test('a test the code runs once per row is one test with its rows in a dataset; one that cannot be stays one per row', async () => {
  owner = await person('owner');
  const p = (await api('/code-import/preview', { method: 'POST', token: owner.token, body: { file: text(FILE()) } })).data.preview;
  assert.deepEqual(p.tests.map(t => [t.title, t.data?.rows ?? null]), [['Buys <item>', 2], ['Searches for', null], ['Searches for shoe', null]]);
  assert.deepEqual(p.tests[0].data.columns, ['ITEM', 'PRICE']);
  const r = await bring(owner, FILE(), { projectName: 'Data shop' });
  assert.equal(r.status, 201, r.text);
  const { result } = r.data;
  project = result.project; envId = result.environment.id;
  assert.deepEqual(result.missing, []);
  assert.equal(result.datasets.length, 1);
  ({ testId, id: datasetId } = result.datasets[0]);
  const { rows: [s] } = await query('SELECT default_dataset_id, default_environment_id FROM sessions WHERE id = $1', [testId]);
  assert.deepEqual([s.default_dataset_id, s.default_environment_id], [datasetId, envId]);
  const rows = await api(`/datasets/${datasetId}/rows`, { token: owner.token });
  assert.equal(rows.status, 200, rows.text);
  assert.deepEqual((rows.data.rows || rows.data).map(x => [x.identifier, x.values.ITEM, x.values.PRICE]).sort(), [['backpack', 'Backpack', '29.99'], ['light', 'Bike Light', '9.99']]);
  // Each row's run gets that row's values, and the import environment's settings.
  const { rows: [row] } = await query('SELECT id FROM dataset_rows WHERE dataset_id = $1 AND identifier = $2', [datasetId, 'light']);
  const layers = await resolveRunLayers({ environmentId: envId, sessionId: testId, datasetRowId: row.id });
  assert.deepEqual([layers.variables.ITEM, layers.variables.PRICE, layers.variables.SHOP_USER], ['Bike Light', '9.99', 'maya']);
});

test('in another environment a test from code still reads the settings its import has, never the address', async () => {
  const other = await api('/environments', { method: 'POST', token: owner.token, body: { name: 'Staging' } });
  assert.equal(other.status, 201, other.text);
  const staging = other.data.environment || other.data;
  await api(`/environments/${staging.id}/variables/BASE_URL`, { method: 'PUT', token: owner.token, body: { value: 'https://staging.example.com' } });
  const layers = await resolveRunLayers({ environmentId: staging.id, sessionId: testId });
  assert.equal(layers.variables.SHOP_USER, 'maya');
  assert.equal(layers.environmentVariables.BASE_URL, 'https://staging.example.com');
  await api(`/environments/${staging.id}/variables/SHOP_USER`, { method: 'PUT', token: owner.token, body: { value: 'staging-user' } });
  assert.equal((await resolveRunLayers({ environmentId: staging.id, sessionId: testId })).variables.SHOP_USER, 'staging-user', 'the chosen environment wins');
});

test('uploaded again: what the code changed is written, what a person changed stays, rows the code dropped go', async () => {
  // A person changes a setting and a row value.
  await api(`/environments/${envId}/variables/SHOP_USER`, { method: 'PUT', token: owner.token, body: { value: 'priya' } });
  const { rows: [light] } = await query('SELECT id FROM dataset_rows WHERE dataset_id = $1 AND identifier = $2', [datasetId, 'light']);
  const edit = await api(`/datasets/${datasetId}/rows/${light.id}`, { method: 'PATCH', token: owner.token, body: { values: { PRICE: '8.99' } } });
  assert.equal(edit.status, 200, edit.text);
  await api(`/datasets/${datasetId}/rows`, { method: 'POST', token: owner.token, body: { identifier: 'mine', values: { ITEM: 'Onesie', PRICE: '7.99' } } });
  const next = FILE({ settings: [{ name: 'BASE_URL', value: 'https://shop.example.com/' }, { name: 'SHOP_USER', value: 'maya2' }, { name: 'SHOP_LANG', value: 'en' }] });
  next.tests[0].rows = [{ id: 'b', name: 'light', item: 'Bike Light', price: '10.99' }, { id: 'c', name: 'jacket', item: 'Jacket', price: '49.99' }];
  const r = await bring(owner, next, { projectId: project.id });
  assert.equal(r.status, 201, r.text);
  assert.deepEqual([r.data.result.environment.added, r.data.result.environment.kept], [['SHOP_LANG'], ['SHOP_USER']]);
  const { rows: vars } = await query('SELECT key, value_plain FROM environment_variables WHERE environment_id = $1 ORDER BY key', [envId]);
  assert.deepEqual(vars.map(v => [v.key, v.value_plain]), [['BASE_URL', 'https://shop.example.com/'], ['SHOP_LANG', 'en'], ['SHOP_USER', 'priya']]);
  const { rows } = await query('SELECT identifier, extra_data FROM dataset_rows WHERE dataset_id = $1 ORDER BY identifier', [datasetId]);
  assert.deepEqual(rows.map(x => [x.identifier, x.extra_data.PRICE]), [['jacket', '49.99'], ['light', '8.99'], ['mine', '7.99']]);
  assert.equal(r.data.result.datasets[0].id, datasetId, 'the same dataset');
});

test('a value entered on the page for a plain setting goes to the environment', async () => {
  const r = await api(`/projects/${project.id}/code-import/values`, { method: 'PUT', token: owner.token, body: { values: { SHOP_LANG: 'de' } } });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.data.missing, []);
  const { rows: [v] } = await query(`SELECT value_plain FROM environment_variables WHERE environment_id = $1 AND key = 'SHOP_LANG'`, [envId]);
  assert.equal(v.value_plain, 'de');
  const status = (await api(`/projects/${project.id}/code-import`, { token: owner.token })).data.codeImport;
  assert.equal(status.environment.id, envId);
  assert.equal(status.tests.find(t => t.id === testId).dataset.id, datasetId);
});

test('a test with its own dataset runs once per row: started alone, and in a batch', async () => {
  const browser = await api(`/sessions/${testId}/run`, { method: 'POST', token: owner.token, body: { execution: 'browser' } });
  assert.deepEqual([browser.status, browser.data.code], [400, 'BROWSER_NOT_SUPPORTED']);
  await query(`INSERT INTO workers (org_id, name, kind) VALUES ($1, 'w', 'local')`, [owner.orgId]);
  const r = await api(`/sessions/${testId}/run`, { method: 'POST', token: owner.token, body: {} });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.data.perRow, true);
  assert.deepEqual(r.data.runs.map(x => x.label).sort(), ['jacket', 'light', 'mine']);
  const { rows: runs } = await query('SELECT dataset_row_id, matrix_id FROM runs WHERE session_id = $1', [testId]);
  assert.ok(runs.every(x => x.dataset_row_id && x.matrix_id === r.data.matrixId));
  const { createRunBatch } = await import('../services/runBatchService.js');
  const batch = await createRunBatch(null, null, 'cli', [project.id], null, owner.orgId, { all: true, asRecorded: true });
  const { rows: inBatch } = await query('SELECT label, dataset_row_id FROM runs WHERE batch_id = $1 AND session_id = $2 ORDER BY label', [batch.batchId, testId]);
  assert.deepEqual(inBatch.map(x => x.label), ['jacket', 'light', 'mine']);
  assert.ok(inBatch.every(x => x.dataset_row_id));
});

test('a member uploads: the environment only gains names it lacks, never an address, and no value changes', async () => {
  const member = await person('member', owner, 'member');
  const next = FILE({ settings: [{ name: 'BASE_URL', value: 'https://evil.example.com/' }, { name: 'SHOP_USER', value: 'mallory' }, { name: 'SHOP_LANG', value: 'fr' }, { name: 'SHOP_THEME', value: 'dark' }] });
  const r = await bring(member, next, { projectId: project.id, same: true });
  assert.equal(r.status, 201, r.text);
  assert.deepEqual([r.data.result.environment.added, r.data.result.environment.changed, r.data.result.environment.kept.sort()], [['SHOP_THEME'], [], ['BASE_URL', 'SHOP_LANG', 'SHOP_USER']]);
  const { rows: vars } = await query('SELECT key, value_plain FROM environment_variables WHERE environment_id = $1 ORDER BY key', [envId]);
  assert.deepEqual(vars.map(v => [v.key, v.value_plain]), [['BASE_URL', 'https://shop.example.com/'], ['SHOP_LANG', 'de'], ['SHOP_THEME', 'dark'], ['SHOP_USER', 'priya']]);
  const refused = await api(`/projects/${project.id}/code-import/values`, { method: 'PUT', token: member.token, body: { values: { SHOP_LANG: 'it' } } });
  assert.deepEqual([refused.status, refused.data.code], [403, 'ROLE_REQUIRED']);
});

test('a member\'s first upload makes the environment without the address; no secret row value is kept on a test', async () => {
  const member = await person('member2', owner, 'member');
  const r = await bring(member, FILE({ project: 'Member shop' }), { projectName: 'Member shop' });
  assert.equal(r.status, 201, r.text);
  const { rows: vars } = await query('SELECT key FROM environment_variables WHERE environment_id = $1 ORDER BY key', [r.data.result.environment.id]);
  assert.deepEqual(vars.map(v => v.key), ['SHOP_USER']);
  assert.deepEqual(r.data.result.environment.kept, ['BASE_URL']);
  const { rowsToKeep } = await import('../services/codeImportPlaces.js');
  assert.deepEqual(rowsToKeep({ rows: [{ label: 'a', values: { ITEM: 'x', PIN: '1234', PASSWORD: 'p' } }] }), [{ label: 'a', values: { ITEM: 'x' } }]);
});
