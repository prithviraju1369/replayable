import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resourcesInPath, resourcesInParams, ownsAll, orgScope } from './scope.js';

const P = '11111111-1111-4111-8111-111111111111';
const S = '22222222-2222-4222-8222-222222222222';

test('resourcesInPath: maps every id-bearing route family, ignores non-uuid segments', () => {
  assert.deepEqual(resourcesInPath(`/projects/${P}/figma/nodes/1:2`), [{ type: 'project', id: P }]);
  assert.deepEqual(resourcesInPath(`/sessions/${S}/actions/reorder`), [{ type: 'session', id: S }]);
  assert.deepEqual(resourcesInPath(`/sessions/actions/${S}`), [{ type: 'action', id: S }]);
  assert.deepEqual(resourcesInPath('/sessions/tags'), []);
  assert.deepEqual(resourcesInPath('/sessions/merge/validate'), []);
  assert.deepEqual(resourcesInPath(`/runs/${S}/results`), [{ type: 'run', id: S }]);
  assert.deepEqual(resourcesInPath(`/runs/batch/${S}`), [{ type: 'batch', id: S }]);
  assert.deepEqual(resourcesInPath('/runs/batch'), []);
  assert.deepEqual(resourcesInPath(`/environments/${S}/variables/KEY`), [{ type: 'environment', id: S }]);
  assert.deepEqual(resourcesInPath(`/datasets/${S}/rows`), [{ type: 'dataset', id: S }]);
  assert.deepEqual(resourcesInPath('/orgs/current/members'), []);
});

test('resourcesInParams: picks known id fields from query/body, arrays included, skips junk', () => {
  const found = resourcesInParams({ projectId: P, sessionIds: [S, 'nope'], environmentId: 'x', other: S });
  assert.deepEqual(found, [{ type: 'project', id: P }, { type: 'session', id: S }]);
  assert.deepEqual(resourcesInParams(null), []);
});

test('ownsAll: every resource must match the org', async () => {
  const seen = [];
  const queryImpl = async (sql, params) => { seen.push(params); return { rows: params[0] === P ? [{}] : [] }; };
  assert.equal(await ownsAll('org', [{ type: 'project', id: P }], { queryImpl }), true);
  assert.equal(await ownsAll('org', [{ type: 'project', id: P }, { type: 'session', id: S }], { queryImpl }), false);
  assert.equal(seen.length, 3);
});

test('orgScope: system credentials bypass; missing org is 403; no ids passes through', async () => {
  const run = async (req) => {
    const res = { status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    let nexted = false;
    await orgScope(req, res, () => { nexted = true; });
    return { nexted, res };
  };
  assert.equal((await run({ auth: { type: 'system' }, path: `/runs/${S}/results`, query: {}, body: {} })).nexted, true);
  const r403 = await run({ auth: { type: 'user' }, orgId: null, path: '/projects', query: {}, body: {} });
  assert.equal(r403.res.code, 403);
  assert.equal((await run({ auth: { type: 'user' }, orgId: 'o', path: '/projects', query: {}, body: {} })).nexted, true);
});

// Postgres reads a uuid in other forms than the one this guard knows; each used to pass it
// unasked and reach another organization's row (2026-11-30).
const forms = (id) => [`{${id}}`, id.replace(/-/g, ''), `{${id.replace(/-/g, '')}}`, id.replace(/-/g, '').replace(/(.{4})(?=.)/g, '$1-'), id.toUpperCase().replace(/-/g, '')];

test('an id written in any other form Postgres would read is refused, in the path and in every id field', async () => {
  for (const odd of forms(P)) {
    for (const path of [`/projects/${odd}`, `/projects/${encodeURIComponent(odd)}`, `/sessions/${odd}/run`, `/sessions/actions/${odd}`, `/runs/batch/${odd}`, `/runs/${S}/looks/${odd}`, `/environments/${odd}/variables`, `/datasets/${odd}/rows`]) {
      assert.equal(resourcesInPath(path), null, path);
    }
    for (const body of [{ projectId: odd }, { projectIds: [P, odd] }, { target: { sessionId: odd } }, { items: [{ actionIds: [odd] }] }, { environmentId: odd }, { rowIds: [odd] }, { datasetRowId: odd }, { matrixId: odd }]) {
      const found = resourcesInParams(body);
      assert.ok(found.some(r => r.type === 'malformed'), JSON.stringify(body));
      assert.equal(await ownsAll('org', found, { queryImpl: async () => ({ rows: [{}] }) }), false);
    }
  }
});

test('what is not an id is left alone: "none", names, and 32 hex digits a step types', () => {
  assert.deepEqual(resourcesInParams({ environmentId: 'none' }), []);
  assert.deepEqual(resourcesInParams({ actions: [{ value: 'd41d8cd98f00b204e9800998ecf8427e', clientId: 'd41d8cd98f00b204e9800998ecf8427e' }] }), []);
  assert.deepEqual(resourcesInPath('/environments/11111111-1111-4111-8111-111111111111/variables/API_KEY'), [{ type: 'environment', id: P }]);
});

test('an id field holds an id or a flat list of them; anything else in it is refused', async () => {
  for (const body of [{ sessionId: [[S]] }, { sessionId: { 0: S } }, { projectIds: [[P]] }, { projectIds: [P, [S]] }, { projectIds: [{ id: P }] }, { environmentId: { $ne: 1 } }, { rowIds: [[S]] }, { projectId: 5 }, { target: { projectId: [[P]] } }]) {
    const found = resourcesInParams(body);
    assert.ok(found.some(r => r.type === 'malformed'), JSON.stringify(body));
    assert.equal(await ownsAll('org', found, { queryImpl: async () => ({ rows: [{}] }) }), false);
  }
  assert.deepEqual(resourcesInParams({ projectIds: null, sessionIds: [null, S], environmentId: undefined, sessionId: '' }), [{ type: 'session', id: S }]);
});
