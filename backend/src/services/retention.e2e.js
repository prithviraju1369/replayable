// What a server keeps, against the real database: the KEEP_…_DAYS settings take away old runs,
// network logs and pictures, each on its own period, never a test; and what the workspace is
// said to keep (Settings → Usage) goes down with them.
process.env.KEEP_RESULTS_DAYS = '30'; process.env.KEEP_NETWORK_LOGS_DAYS = '7'; process.env.KEEP_SCREENSHOTS_DAYS = '7';
process.env.AUTH_RATE_LIMIT = '100000';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import zlib from 'node:zlib';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';
import { sweepRetention } from './retentionService.js';
import * as usage from './usageService.js';
import * as networkLogs from './networkLogService.js';

const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const stamp = Date.now().toString(36);
const orgs = [], emails = [];
const quiet = { log() {}, error() {} };
const GB = 1024 ** 3;

// Only the test's own workspace is swept: others in this database belong to other tests.
const sweep = (orgId, options = {}) => sweepRetention({ log: quiet, ...options, only: [orgId] });

after(async () => {
  await new Promise(r => server.close(r));
  await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs]);
  await query('DELETE FROM users WHERE email = ANY($1)', [emails]);
  await closePool();
});

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
async function workspace(label) {
  const email = `e2e-keep-${label}-${stamp}@example.test`; emails.push(email);
  const r = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: label } });
  assert.equal(r.status, 201, JSON.stringify(r.data)); orgs.push(r.data.org.id);
  const token = r.data.token;
  const project = (await api('/projects', { method: 'POST', token, body: { name: 'p' } })).data.project;
  const session = (await api('/sessions', { method: 'POST', token, body: { projectId: project.id, title: 'old test' } })).data.session;
  return { token, org: r.data.org, session };
}
const runAt = async (sessionId, days) => (await query(`INSERT INTO runs (session_id, status, started_at, completed_at) VALUES ($1, 'completed', NOW() - ($2 || ' days')::interval, NOW() - ($2 || ' days')::interval) RETURNING id`, [sessionId, String(days)])).rows[0].id;
const entitlements = async (token) => (await api('/orgs/current/entitlements', { token })).data.entitlements;
const logOf = (n) => ({ entries: Array.from({ length: n }, (_, i) => ({ url: `https://example.com/api/${i}`, method: 'GET', status: 200, type: 'fetch', responseBody: 'x'.repeat(2000) })) });

test('a test is never removed by age; old runs, network logs and pictures are, each on its own period; usage sums by month', async () => {
  const { token, org, session } = await workspace('retention');
  await query(`UPDATE sessions SET created_at = NOW() - interval '400 days' WHERE id = $1`, [session.id]);
  const [ancient, tenDays, today] = [await runAt(session.id, 45), await runAt(session.id, 10), await runAt(session.id, 0)];
  for (const id of [ancient, tenDays, today]) {
    await query(`INSERT INTO run_results (run_id, sequence, status, screenshot_url, screenshot_storage) VALUES ($1, 1, 'passed', 'data:image/jpeg;base64,AAAA', 'device')`, [id]);
    await query(`INSERT INTO run_results (run_id, sequence, status, screenshot_url, screenshot_storage) VALUES ($1, 2, 'passed', 'http://localhost:4711/x/step-2.png', 'device')`, [id]);
    await query(`INSERT INTO run_network_logs (run_id, log, entry_count) VALUES ($1, '{"entries":[]}', 0)`, [id]);
  }
  const [mine] = await sweep(org.id, { dryRun: true });
  assert.deepEqual([mine.runs, mine.networkLogs, mine.screenshotRuns], [1, 2, 2], 'dry run counts: the 45-day run; the logs and pictures of it and the 10-day run');
  assert.equal((await query('SELECT COUNT(*)::int AS n FROM runs WHERE session_id = $1', [session.id])).rows[0].n, 3, 'a dry run removes nothing');

  await sweep(org.id);
  assert.equal((await api(`/sessions/${session.id}`, { token })).status, 200, 'the test itself stays, however old');
  const left = (await query('SELECT id FROM runs WHERE session_id = $1', [session.id])).rows.map(r => r.id).sort();
  assert.deepEqual(left, [tenDays, today].sort(), 'only the run past 30 days is gone');
  const logs = (await query('SELECT run_id FROM run_network_logs WHERE run_id = ANY($1)', [[ancient, tenDays, today]])).rows.map(r => r.run_id);
  assert.deepEqual(logs, [today], 'network logs past 7 days are gone');
  const pics = (await query('SELECT sequence, screenshot_url, screenshot_storage FROM run_results WHERE run_id = $1 ORDER BY sequence', [tenDays])).rows;
  assert.deepEqual(pics[0], { sequence: 1, screenshot_url: null, screenshot_storage: 'expired' }, 'the inline picture expired');
  assert.equal(pics[1].screenshot_url, 'http://localhost:4711/x/step-2.png', 'a picture on a person’s own computer is not ours to expire');
  assert.equal((await query('SELECT screenshot_url FROM run_results WHERE run_id = $1 AND sequence = 1', [today])).rows[0].screenshot_url, 'data:image/jpeg;base64,AAAA');

  await usage.record(org.id, 'hosted_minutes', 2.5);
  await usage.record(org.id, 'evidence_bytes', 1024 * 1024);
  const u = await api('/orgs/current/usage', { token });
  assert.equal(u.data.usage.totals.hosted_minutes, 2.5); assert.equal(u.data.usage.totals.evidence_bytes, 1048576);
  assert.equal((await entitlements(token)).usage.hostedMinutes, 2.5);
});

test('storage: network logs count next to pictures, as they are kept, and the sweep gives the space back', async () => {
  const { token, org, session } = await workspace('storage');
  const [old, tenDays, today] = [await runAt(session.id, 45), await runAt(session.id, 10), await runAt(session.id, 0)];
  assert.equal((await entitlements(token)).usage.storageGb, 0);

  // A log kept in the database counts at the size of its text.
  const sizes = {};
  for (const id of [old, tenDays, today]) {
    await networkLogs.saveNetworkLog(id, logOf(40));
    sizes[id] = Number((await query('SELECT stored_bytes FROM run_network_logs WHERE run_id = $1', [id])).rows[0].stored_bytes);
    assert.ok(sizes[id] > 80000);
  }
  const all = () => sizes[old] + sizes[tenDays] + sizes[today];
  assert.deepEqual(await usage.storedBytes(org.id), { screenshots: 0, networkLogs: all(), wholePages: 0, total: all() });

  // Kept in object storage it counts at the compressed size (the stand-in keeps the object).
  const real = { ...networkLogs.deps };
  let object = null;
  Object.assign(networkLogs.deps, { isS3Configured: () => true, putObject: async (key, buffer) => { object = { key, buffer }; } });
  try { await networkLogs.saveNetworkLog(today, logOf(40)); } finally { Object.assign(networkLogs.deps, real); }
  const row = (await query('SELECT bytes, stored_bytes, log FROM run_network_logs WHERE run_id = $1', [today])).rows[0];
  assert.equal(object.key, `network-logs/${today}.json.gz`);
  assert.equal(Number(row.stored_bytes), object.buffer.length); assert.equal(row.log, null);
  assert.equal(Number(row.bytes), zlib.gunzipSync(object.buffer).length, '`bytes` stays the size of the text');
  sizes[today] = object.buffer.length;
  assert.equal((await usage.storedBytes(org.id)).networkLogs, all(), 'a later log replaces the earlier size, it is not added');
  await query('UPDATE run_network_logs SET storage_key = NULL WHERE run_id = $1', [today]);      // the stand-in's object is nowhere to be deleted

  // Pictures: uploads (one row per run), and a run's pictures measured on the disk.
  for (const id of [old, tenDays, today]) {
    await query(`INSERT INTO run_results (run_id, sequence, status, screenshot_path, screenshot_storage) VALUES ($1, 1, 'passed', $2, 'cloud')`, [id, `${id}/step-1.png`]);
    await usage.record(org.id, 'evidence_bytes', 300000, { runId: id });
    await usage.record(org.id, 'evidence_bytes', 200000, { runId: id });
  }
  await usage.keepForRun(today, { screenshotBytesAtLeast: 450000 });
  assert.equal((await usage.storedBytes(org.id)).screenshots, 1500000, 'a measure below what was uploaded changes nothing');
  await usage.keepForRun(today, { screenshotBytesAtLeast: 700000 });
  assert.equal((await usage.storedBytes(org.id)).screenshots, 1700000, 'pictures the server’s own runner wrote to the disk are counted at their size');
  assert.equal((await entitlements(token)).usage.storageGb, Number(((1700000 + all()) / GB).toFixed(3)));

  // The sweep: the 45-day run goes whole, the 10-day run loses its log and its pictures.
  await sweep(org.id);
  assert.deepEqual((await query('SELECT run_id FROM run_storage WHERE org_id = $1', [org.id])).rows.map(r => r.run_id), [today], 'nothing is counted for what is no longer kept');
  assert.deepEqual(await usage.storedBytes(org.id), { screenshots: 700000, networkLogs: sizes[today], wholePages: 0, total: 700000 + sizes[today] });
  assert.equal((await entitlements(token)).usage.storage.screenshotsBytes, 700000, 'the figure in Settings went down');

  // Deleting the test removes its runs, and their storage with them.
  await query('DELETE FROM sessions WHERE id = $1', [session.id]);
  assert.equal((await usage.storedBytes(org.id)).total, 0);
});

test('a request to you is listed on the admin page and called out while nobody was emailed', async () => {
  const { overview } = await import('./staffService.js');
  const { token, org } = await workspace('asks');
  const before = (await overview()).support.total;
  assert.equal((await api('/support', { method: 'POST', token, body: { subject: `Hello ${stamp}`, message: 'Please look at run 7' } })).status, 201);
  const seen = await overview(), mine = seen.support.requests.find(r => r.subject === `Hello ${stamp}`);
  assert.equal(mine.org_name, org.name); assert.equal(mine.message, 'Please look at run 7');
  assert.ok(seen.support.total > before || seen.support.total >= 1);
  if (!mine.notified_at) assert.ok(seen.attention.some(a => /nobody was emailed/.test(a.text)));
  await query('DELETE FROM support_requests WHERE id = $1', [mine.id]);
});
