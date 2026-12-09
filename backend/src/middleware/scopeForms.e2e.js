// Another organization's things are never reached, however its id is written (2026-11-30:
// an id in braces or without its hyphens passed the guard and Postgres read it).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';

const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}/api`;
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
async function call(method, path, token, body) {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, text: await res.text() };
}
async function workspace(name) {
  const email = `e2e-forms-${name}-${stamp}@example.test`; emails.push(email);
  const res = await fetch(`${base}/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'a strong password', orgName: `${name} ${stamp}`, name }) });
  return (await res.json()).token;
}
const A = await workspace('alpha'), B = await workspace('beta');
const json = async (p) => JSON.parse((await p).text);
const projectId = (await json(call('POST', '/projects', A, { name: 'Of alpha' }))).project.id;
const sessionId = (await json(call('POST', '/sessions', A, { projectId, title: 'Of alpha' }))).session.id;
await call('PUT', `/sessions/${sessionId}/actions`, A, { actions: [{ actionType: 'navigate', url: 'https://alpha.example/' }] });
await call('PUT', `/sessions/${sessionId}/complete`, A, {});
const actionId = (await json(call('GET', `/sessions/${sessionId}`, A))).actions[0].id;
const environmentId = (await json(call('POST', '/environments', A, { name: 'Of alpha' }))).environment.id;
const datasetId = (await json(call('POST', '/datasets', A, { name: `Of alpha ${stamp}` }))).dataset.id;
const forms = [(id) => id, (id) => id.toUpperCase(), (id) => `{${id}}`, (id) => id.replace(/-/g, ''), (id) => `{${id.replace(/-/g, '')}}`, (id) => id.replace(/-/g, '').replace(/(.{4})(?=.)/g, '$1-')];

for (const [i, form] of forms.entries()) {
  test(`form ${i + 1}: ${form('11111111-2222-4333-8444-555555555555')}`, async () => {
    const e = (id) => encodeURIComponent(form(id));
    const tries = [
      ['GET', `/projects/${e(projectId)}`], ['PUT', `/projects/${e(projectId)}`, { name: 'taken' }], ['DELETE', `/projects/${e(projectId)}`],
      ['GET', `/sessions?projectId=${e(projectId)}`], ['GET', `/sessions/${e(sessionId)}`], ['PATCH', `/sessions/${e(sessionId)}`, { title: 'taken' }], ['DELETE', `/sessions/${e(sessionId)}`],
      ['POST', `/sessions/${e(sessionId)}/run`, {}], ['POST', '/sessions', { projectId: form(projectId), title: 'planted' }], ['PUT', `/sessions/actions/${e(actionId)}`, { value: 'taken' }], ['DELETE', `/sessions/actions/${e(actionId)}`],
      ['GET', `/environments/${e(environmentId)}/variables`], ['PUT', `/environments/${e(environmentId)}/variables/CITY`, { value: 'x' }], ['DELETE', `/environments/${e(environmentId)}`],
      ['GET', `/datasets/${e(datasetId)}`], ['DELETE', `/datasets/${e(datasetId)}`], ['GET', `/runs?projectId=${e(projectId)}`], ['GET', `/sessions/${e(sessionId)}/export?format=json`],
      ['POST', '/export', { projectIds: [form(projectId)] }], ['POST', '/export', { sessionIds: [form(sessionId)] }], ['POST', '/runs/batch', { tag: 'x', environmentId: form(environmentId) }],
      ['POST', `/sessions/${e(sessionId)}/copy-steps`, { actionIds: [form(actionId)], target: { projectId: form(projectId), title: 'x' } }],
    ];
    for (const [method, path, body] of tries) {
      const r = await call(method, path, B, body);
      assert.ok(r.status === 404 || r.status === 400, `${method} ${path} answered ${r.status}: ${r.text.slice(0, 120)}`);
    }
    // Nothing of alpha's was changed, and nothing planted.
    const project = await json(call('GET', `/projects/${projectId}`, A));
    const list = (await json(call('GET', `/sessions?projectId=${projectId}`, A))).sessions;
    assert.deepEqual([project.project.name, list.map(s => s.title)], ['Of alpha', ['Of alpha']]);
    assert.equal((await json(call('GET', `/environments/${environmentId}/variables`, A))).variables.length, 0);
  });
}

test('an id inside a list in a list, or an object, reaches nothing either', async () => {
  const tries = [
    ['GET', `/run-route?sessionId[0][0]=${sessionId}`], ['GET', `/run-route?sessionId[a]=${sessionId}`], ['GET', `/sessions?projectId[0][0]=${projectId}`], ['GET', `/runs?projectId[x]=${projectId}`], ['GET', `/runs?sessionId[0][0]=${sessionId}`],
    ['POST', '/export', { projectIds: [[projectId]] }], ['POST', '/export', { sessionIds: [[[sessionId]]] }], ['POST', '/runs/batch', { tag: 'x', environmentName: 'x', projectIds: [[projectId]] }],
    ['POST', '/sessions', { projectId: [projectId, [projectId]], title: 'planted' }], ['POST', '/sessions/merge', { sessionIds: [[sessionId, sessionId]], targetProjectId: [[projectId]], title: 'x' }],
  ];
  for (const [method, path, body] of tries) {
    const r = await call(method, path, B, body);
    assert.ok(r.status === 404 || r.status === 400, `${method} ${path} answered ${r.status}: ${r.text.slice(0, 120)}`);
  }
});

test('their owner still uses them, in the ordinary form', async () => {
  for (const path of [`/projects/${projectId}`, `/sessions/${sessionId}`, `/sessions/${sessionId.toUpperCase()}`, `/environments/${environmentId}/variables`, `/datasets/${datasetId}`]) assert.equal((await call('GET', path, A)).status, 200, path);
  assert.equal((await call('POST', '/export', A, { projectIds: [projectId] })).status, 200);
});
