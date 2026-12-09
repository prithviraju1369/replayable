// Home's checklist (GET /orgs/current/onboarding; review round three, D11): "Record a test" is ticked once a
// test holds a step done after its page was opened, not for a test that holds only its opening "Go to".
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';

const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const email = `e2e-onb-${Date.now().toString(36)}@example.test`;
after(async () => {
  await new Promise(r => server.close(r));
  await query('DELETE FROM organizations WHERE id IN (SELECT m.org_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = $1)', [email]);
  await query('DELETE FROM users WHERE email = $1', [email]);
  await closePool();
});
const api = async (path, { method = 'GET', token, body } = {}) => {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => ({})) };
};

test('"Record a test" is ticked only once a test has a step after its opening one', async () => {
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: 'Onboarding e2e', name: 'Ona' } });
  assert.equal(reg.status, 201);
  const token = reg.data.token;
  const seen = async () => (await api('/orgs/current/onboarding', { token })).data.onboarding;
  const { rows: [p] } = await query(`INSERT INTO projects (name, org_id) VALUES ('Shop', $1) RETURNING id`, [reg.data.org.id]);
  const { rows: [s] } = await query(`INSERT INTO sessions (project_id, title, status) VALUES ($1, 'First', 'recording') RETURNING id`, [p.id]);
  assert.equal((await seen()).hasSession, false, 'a test without steps');
  await query(`INSERT INTO actions (session_id, sequence, action_type, url, value) VALUES ($1, 1, 'navigate', 'https://www.saucedemo.com/', 'https://www.saucedemo.com/')`, [s.id]);
  assert.deepEqual([(await seen()).hasProject, (await seen()).hasSession], [true, false], 'only its opening "Go to"');
  await query(`INSERT INTO actions (session_id, sequence, action_type, url, locator_type, locator_value_1) VALUES ($1, 2, 'click', 'https://www.saucedemo.com/', 'id', '#login-button')`, [s.id]);
  assert.equal((await seen()).hasSession, true, 'a step after opening the page');
});
