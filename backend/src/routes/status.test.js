import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createStatusRouter, currentStatus, resetStatusCache, deps, CACHE_MS } from './status.js';

const realQuery = deps.query, realNow = deps.now;
const reset = () => { resetStatusCache(); deps.query = realQuery; deps.now = realNow; };

async function serve(fn, options) {
  const app = express();
  app.use('/api/status', createStatusRouter(options));
  const server = app.listen(0);
  try { return await fn(`http://127.0.0.1:${server.address().port}/api/status`); } finally { server.close(); }
}

test('public, and exactly four fields: three words and a time', async () => {
  reset();
  let asked = null;
  deps.query = async (sql, params) => { asked = { sql, params }; return { rows: [{ runner: true }] }; };
  await serve(async (url) => {
    const res = await fetch(url);                      // no credential of any kind
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(Object.keys(body).sort(), ['api', 'checkedAt', 'cloudRuns', 'database']);
    assert.deepEqual({ api: body.api, database: body.database, cloudRuns: body.cloudRuns }, { api: 'ok', database: 'ok', cloudRuns: 'ok' });
    assert.ok(!Number.isNaN(Date.parse(body.checkedAt)));
    assert.match(res.headers.get('cache-control'), /public, max-age=15/);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.equal(res.headers.get('ratelimit-limit'), null, 'the limit is not advertised');
  });
  // The one question asked of the database is yes/no about cloud runners: no counts, no names.
  assert.match(asked.sql, /SELECT EXISTS/);
  assert.match(asked.sql, /kind = 'hosted'/);
  assert.doesNotMatch(asked.sql, /COUNT|org_id|name|version|hostname/i);
  reset();
});

test('no cloud runner checked in lately: cloud runs are degraded, the rest is fine', async () => {
  reset();
  deps.query = async () => ({ rows: [{ runner: false }] });
  assert.deepEqual({ ...(await currentStatus()), checkedAt: 0 }, { api: 'ok', database: 'ok', cloudRuns: 'degraded', checkedAt: 0 });
  reset();
});

test('the database not answering is said in one word, with nothing of the error', async () => {
  reset();
  deps.query = async () => { throw new Error('connect ECONNREFUSED 10.0.3.7:5432 password authentication failed for user "replayable"'); };
  await serve(async (url) => {
    const res = await fetch(url);
    const text = await res.text();
    assert.equal(res.status, 200);
    assert.deepEqual({ ...JSON.parse(text), checkedAt: 0 }, { api: 'ok', database: 'down', cloudRuns: 'down', checkedAt: 0 });
    assert.doesNotMatch(text, /ECONNREFUSED|10\.0\.3\.7|replayable|password/);
  });
  reset();
});

test('the database is asked at most once per cache period however many people ask', async () => {
  reset();
  let calls = 0, clock = 1_800_000_000_000;
  deps.now = () => clock;
  deps.query = async () => { calls += 1; return { rows: [{ runner: true }] }; };
  const first = await currentStatus();
  for (let i = 0; i < 50; i++) await currentStatus();
  assert.equal(calls, 1);
  clock += CACHE_MS + 1;
  const later = await currentStatus();
  assert.equal(calls, 2);
  assert.notEqual(later.checkedAt, first.checkedAt);
  reset();
});

test('it has its own request limit, and only GET is answered', async () => {
  reset();
  deps.query = async () => ({ rows: [{ runner: true }] });
  await serve(async (url) => {
    assert.equal((await fetch(url)).status, 200);
    assert.equal((await fetch(url)).status, 200);
    assert.equal((await fetch(url)).status, 429);
  }, { limit: 2 });
  await serve(async (url) => { assert.equal((await fetch(url, { method: 'POST' })).status, 405); });
  reset();
});
