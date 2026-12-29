// The last 24 hours of the analytics page, against the real database. Everything happens in
// one transaction that is taken back, so nothing of the local data is touched.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { deps, report, record, minutesOffHour } from './analyticsService.js';
import { getPool, closePool } from '../db/connection.js';

const client = await getPool().connect();
const before = deps.query;
let turn = Promise.resolve();   // one connection answers one question at a time
deps.query = (...a) => (turn = turn.catch(() => {}).then(() => client.query(...a)));
await client.query('BEGIN');
await client.query('DELETE FROM analytics_events');
after(async () => { await client.query('ROLLBACK'); client.release(); deps.query = before; await closePool(); });

const at = async (event, ago) => {
  await record([event]);
  await client.query(`UPDATE analytics_events SET occurred_at = NOW() - $1::interval WHERE id = (SELECT MAX(id) FROM analytics_events)`, [ago]);
};
const visit = (visitor_id) => ({ source: 'site', name: 'page_view', visitor_id, path: '/', utm_source: 'producthunt' });

test('each hour has its visitors, and the total counts a person once', async () => {
  const { rows: [user] } = await client.query(`INSERT INTO users (email) VALUES ('day-view@example.test') RETURNING id`);
  await at(visit('anna'), '5 hours'); await at(visit('anna'), '3 hours'); await at(visit('anna'), '0 seconds');
  await at(visit('ben'), '5 hours');
  await at(visit('old'), '24 hours 1 minute');
  await at({ source: 'server', name: 'signed_up', visitor_id: 'ben', user_id: user.id }, '4 hours');
  await at({ source: 'app', name: 'page_view', visitor_id: 'ben', user_id: user.id, path: '/' }, '4 hours');

  const r = await report({ days: '1', tz: 'Asia/Kolkata' });
  assert.equal(r.days, 1);
  assert.deepEqual(r.totals, { visitors: 2, people: 1, signups: 1 }, 'the visit from before the 24 hours is not counted');
  const sum = (k) => r.hourly.reduce((n, h) => n + h[k], 0);
  assert.deepEqual([sum('visitors'), sum('people'), sum('signups')], [4, 1, 1], 'anna is in three hours');
  assert.equal(r.hourly.at(-1).visitors, 1, 'a visit of this moment is in the last hour');
  assert.ok(r.hourly.length >= 24 && r.hourly.length <= 25, `${r.hourly.length} hours`);
  assert.equal(r.sources.campaigns.find(c => c.label === 'producthunt').visitors, 2, 'the rest of the page covers the same time');
});

test('hours start on the hour where the reader is', async () => {
  const minutes = async (tz) => new Set((await report({ days: 1, tz })).hourly.map(h => new Date(h.at).getUTCMinutes()));
  assert.deepEqual([...await minutes('Asia/Kolkata')], [30], 'India is half an hour off');
  assert.deepEqual([...await minutes('Asia/Calcutta')], [30], 'the old name, which Chrome gives');
  assert.deepEqual([...await minutes('America/Los_Angeles')], [0]);
  assert.deepEqual([...await minutes("x'; DROP TABLE users")], [0], 'an unknown zone is UTC');
  assert.deepEqual(['Asia/Kathmandu', 'Asia/Calcutta', 'Not/AZone', undefined].map((z) => minutesOffHour(z)), [45, 30, 0, 0]);
  assert.equal(minutesOffHour('Asia/Calcutta', new Date('2027-01-12T08:47:00Z')), 30, 'also when the hour turns over');
});

test('a longer period stays one row a day', async () => {
  const r = await report({ days: 7 });
  assert.equal(r.daily.length, 7);
  assert.equal(r.hourly, undefined);
  assert.equal(r.totals, undefined);
});
