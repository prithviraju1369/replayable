import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import router from './agentCloud.js';
import { deps, start } from '../services/agentCloudService.js';

process.env.SECRET_ENCRYPTION_KEY = 'ab'.repeat(32);

// The router behind a stand-in sign-in, with the database replaced by a recorder.
async function withApp(auth, fn) {
  const queries = [];
  deps.query = async (sql, params) => { queries.push({ sql, params }); if (/FROM projects/.test(sql)) return { rows: [{}] }; if (/INSERT INTO agent_cloud_runs/.test(sql)) return { rows: [{ id: 'new-run', created_at: new Date() }] }; return { rows: [], rowCount: 0 }; };
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { req.auth = auth; req.orgId = auth?.orgId || null; req.plan = { id: 'enterprise', features: { agent: true, hostedRuns: true } }; next(); });
  app.use('/', router);
  const server = http.createServer(app); await new Promise(r => server.listen(0, r));
  try { await fn(`http://127.0.0.1:${server.address().port}`, queries); } finally { await new Promise(r => server.close(r)); }
}
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('who a cloud run belongs to is what the caller of start() says, and the route says it from the session only', async () => {
  const queries = [];
  deps.query = async (sql, params) => { queries.push({ sql, params }); if (/FROM projects/.test(sql)) return { rows: [{}] }; if (/INSERT INTO agent_cloud_runs/.test(sql)) return { rows: [{ id: 'new-run', created_at: new Date() }] }; return { rows: [], rowCount: 0 }; };
  // What the route does with a body that tries to name someone else: only four fields are read.
  const body = { instruction: 'x', targetUrl: 'https://shop.example/', projectId: '0b0f6a52-1c1c-4b1a-9d51-3a1f4e7b9c10', orgId: 'victim-org', userId: 'victim', org_id: 'victim-org' };
  const { instruction, targetUrl, projectId, variables } = body;
  await start({ instruction, targetUrl, projectId, variables, orgId: 'my-org', userId: 'me' });
  const insert = queries.find(q => /INSERT INTO agent_cloud_runs/.test(q.sql));
  assert.deepEqual(insert.params.slice(0, 2), ['my-org', 'me']);
  assert.deepEqual(queries.find(q => /FROM projects/.test(q.sql)).params, [projectId, 'my-org'], 'the project must be in the caller\'s own organization');
  assert.ok(!JSON.stringify(queries.map(q => q.params)).includes('victim'));
  await assert.rejects(start({ instruction, targetUrl, projectId }), /Sign in/);
  // and the route file itself never spreads the request into the call
  const src = (await import('node:fs')).readFileSync(new URL('./agentCloud.js', import.meta.url), 'utf8');
  assert.ok(!/\.\.\.\(req\.body/.test(src) && /orgId: req\.orgId, userId: req\.auth\.userId/.test(src));
});

test('the runner routes answer only the system credential', async () => {
  for (const auth of [{ type: 'user', userId: 'me', orgId: 'o', role: 'owner' }, { type: 'apikey', kind: 'org', orgId: 'o' }, { type: 'legacy', orgId: 'o', role: 'owner' }]) {
    await withApp(auth, async (base) => {
      assert.equal((await post(`${base}/claim`, {})).status, 404);
      assert.equal((await post(`${base}/0b0f6a52-1c1c-4b1a-9d51-3a1f4e7b9c10/sync`, { events: [] })).status, 404);
    });
  }
});

test('an API key cannot start a cloud run: a run belongs to a person', async () => {
  await withApp({ type: 'apikey', kind: 'org', orgId: 'o' }, async (base) => { assert.equal((await post(`${base}/`, { instruction: 'x' })).status, 403); });
});
