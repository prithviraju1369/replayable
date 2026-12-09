import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judge, agentRunScope, deps } from './agentRunScope.js';

const A = '0b0f6a52-1c1c-4b1a-9d51-3a1f4e7b9c10', S = '11111111-1111-4111-8111-111111111111', P = '22222222-2222-4222-8222-222222222222', OTHER = '99999999-9999-4999-8999-999999999999';
const fresh = { id: 'r', status: 'running', session_id: null, agent_run_id: null, project_id: P };
const going = { ...fresh, session_id: S, agent_run_id: A };

test('a run-only session reaches its own run, its own test and its own project, and nothing else', () => {
  assert.equal(judge(fresh, 'POST', '/agent/runs/start'), null);
  assert.match(judge(going, 'POST', '/agent/runs/start'), /already started/);
  assert.equal(judge(going, 'POST', `/agent/runs/${A}/plan`), null);
  assert.match(judge(going, 'POST', `/agent/runs/${OTHER}/plan`), /another agent run/);
  assert.equal(judge(fresh, 'POST', '/sessions'), null);
  assert.match(judge(going, 'POST', '/sessions'), /already has its test/);
  for (const [m, p] of [['PUT', `/sessions/${S}/actions`], ['PUT', `/sessions/${S}/complete`], ['PATCH', `/sessions/${S}`], ['DELETE', `/sessions/${S}`]]) assert.equal(judge(going, m, p), null, `${m} ${p}`);
  for (const [m, p] of [['PUT', `/sessions/${OTHER}/actions`], ['DELETE', `/sessions/${OTHER}`], ['PATCH', `/sessions/${OTHER}`]]) assert.match(judge(going, m, p), /another test/, `${m} ${p}`);
  assert.equal(judge(going, 'DELETE', `/sessions/actions/${OTHER}`, { actionSession: S }), null);
  assert.match(judge(going, 'DELETE', `/sessions/actions/${OTHER}`, { actionSession: OTHER }), /another test's step/);
  assert.match(judge(going, 'DELETE', `/sessions/actions/${OTHER}`, { actionSession: null }), /another test's step/);
  assert.equal(judge(going, 'GET', `/projects/${P}/figma/nodes/12:3`), null);
  assert.match(judge(going, 'GET', `/projects/${OTHER}/figma/nodes/12:3`), /another project/);
  assert.match(judge({ ...going, status: 'ended' }, 'PUT', `/sessions/${S}/actions`), /over/);
  assert.equal(judge({ ...going, status: 'ended' }, 'POST', `/agent/runs/${A}/steps`), null, 'the closing reports of its own run are still taken');
  assert.match(judge({ ...going, status: 'ended' }, 'POST', `/agent/runs/${A}/plan`), /over/);
  assert.match(judge({ ...going, status: 'ended' }, 'POST', `/agent/runs/${OTHER}/finish`), /over/);
  assert.match(judge(null, 'POST', '/sessions'), /no such run/);
  assert.match(judge(fresh, 'PUT', `/sessions/${OTHER}/actions`), /another test/, 'before it has a test it has none to touch');
});

function call({ auth, method, path, body, row, actionRow }) {
  const seen = [];
  deps.query = async (sql, params) => { seen.push({ sql, params }); if (/FROM agent_cloud_runs/.test(sql)) return { rows: row ? [row] : [] }; if (/FROM actions/.test(sql)) return { rows: actionRow ? [actionRow] : [] }; return { rows: [] }; };
  return new Promise((resolve) => {
    const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b, passed: false, seen }); return this; } };
    agentRunScope({ auth, method, path, body }, res, () => resolve({ passed: true, res, seen }));
  });
}
const scoped = { type: 'user', userId: 'u', orgId: 'o', scope: 'agent-run', scopeRun: A };

test('the middleware: ordinary sessions pass untouched; a scoped one is judged; what it creates becomes its own', async () => {
  assert.equal((await call({ auth: { type: 'user', userId: 'u', orgId: 'o' }, method: 'DELETE', path: `/sessions/${OTHER}` })).passed, true);
  assert.equal((await call({ auth: { type: 'apikey' }, method: 'GET', path: '/projects' })).passed, true);
  assert.equal((await call({ auth: { ...scoped, scopeRun: null }, method: 'POST', path: '/sessions', row: fresh })).status, 403);
  assert.equal((await call({ auth: scoped, method: 'DELETE', path: `/sessions/${OTHER}`, row: going })).status, 403);
  assert.equal((await call({ auth: scoped, method: 'POST', path: '/sessions', body: { projectId: OTHER }, row: fresh })).status, 403, 'a test only in the project the run was asked for');
  const ok = await call({ auth: scoped, method: 'POST', path: '/sessions', body: { projectId: P }, row: fresh });
  assert.equal(ok.passed, true);
  ok.res.json({ ok: true, session: { id: S } }); await new Promise(r => setImmediate(r));
  const stored = ok.seen.find(q => /UPDATE agent_cloud_runs SET session_id/.test(q.sql));
  assert.deepEqual(stored.params, ['r', S]);
  const q = (await call({ auth: scoped, method: 'PUT', path: `/sessions/${S}/actions`, row: going })).seen[0];
  assert.deepEqual(q.params, [A, 'o', 'u'], 'the run is looked up for this person in this organization');
  assert.equal((await call({ auth: scoped, method: 'DELETE', path: `/sessions/actions/${OTHER}`, row: going, actionRow: { session_id: OTHER } })).status, 403);
  assert.equal((await call({ auth: scoped, method: 'DELETE', path: `/sessions/actions/${OTHER}`, row: going, actionRow: { session_id: S } })).passed, true);
});
