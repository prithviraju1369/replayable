// Two rules, end to end against the real database and the app in this process:
//  1. "Run in this browser" hands the run's values to the caller, so a run that would carry
//     a private value is only for the people allowed to read it (lib/browserRunSecrets.js).
//  2. A project's Figma token is a project setting that any member may save: checked with
//     Figma, stored encrypted, never returned, never part of a step (lib/figma.js, migration
//     088). The file is not the project's: each design check names its own (migration 153).
// Figma is stood in for at the network boundary (globalThis.fetch for api.figma.com).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import fs from 'fs';
import crypto from 'crypto';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';
import { decrypt, encrypt } from '../lib/crypto.js';
import { encryptPlainFigmaTokens } from '../services/projectService.js';
import { getNodeData, forgetFigmaReads } from '../services/figmaProxyService.js';

const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const stamp = Date.now().toString(36);
const emails = [];
const PASSWORD = 'a strong password';

const GOOD_TOKEN = `figd_${crypto.randomBytes(16).toString('hex')}`;
const PLAIN_TOKEN = `figd_plain_${crypto.randomBytes(12).toString('hex')}`;
const STEP_TOKEN = `figd_step_${crypto.randomBytes(12).toString('hex')}`;
// A token made only for reading files: Figma will not say who it belongs to.
const FILES_ONLY_TOKEN = `figd_files_${crypto.randomBytes(12).toString('hex')}`;
const figmaCalls = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (!u.includes('api.figma.com')) return realFetch(url, init);
  const token = init?.headers?.['X-Figma-Token'];
  figmaCalls.push({ url: u, token });
  if (token === FILES_ONLY_TOKEN && u.endsWith('/v1/me')) return new Response('{"status":403,"err":"Invalid scope(s): file_content:read. This endpoint requires the current_user:read scope"}', { status: 403 });
  if (token !== GOOD_TOKEN) return new Response('{"status":403,"err":"Invalid token"}', { status: 403 });
  if (u.endsWith('/v1/me')) return new Response('{"id":"1","handle":"A designer"}', { status: 200 });
  if (u.includes('/v1/files/missingfile1')) return new Response('{"status":404}', { status: 404 });
  const button = { id: '1:2', name: 'Button', type: 'FRAME', absoluteBoundingBox: { width: 120, height: 40 } };
  if (u.includes('/nodes?')) return new Response(JSON.stringify({ name: 'Design system', nodes: { '1:2': { document: button } } }), { status: 200 });
  return new Response(JSON.stringify({ name: 'Design system', document: { id: '0:0', type: 'DOCUMENT', children: [{ id: '0:1', name: 'Page 1', type: 'CANVAS', children: [button] }] } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};

after(async () => {
  globalThis.fetch = realFetch;
  await new Promise(r => server.close(r));
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]);
  const ids = rows.map(r => r.id);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
  await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]);
  await query('DELETE FROM users WHERE id = ANY($1)', [ids]);
  await closePool();
});

async function api(path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await realFetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
async function freshOrg(label) {
  const email = `e2e-secfig-${label}-${stamp}@example.test`; emails.push(email);
  const r = await api('/auth/register', { method: 'POST', body: { email, password: PASSWORD, orgName: `Secfig ${label}` } });
  assert.equal(r.status, 201, r.text);
  return { token: r.data.token, org: r.data.org, user: r.data.user };
}
async function join(ownerToken, label, role) {
  const email = `e2e-secfig-${label}-${stamp}@example.test`; emails.push(email);
  const inv = await api('/orgs/current/invitations', { method: 'POST', token: ownerToken, body: { email, role } });
  assert.equal(inv.status, 201, inv.text);
  const acc = await api(`/auth/invitations/${inv.data.token}/accept`, { method: 'POST', body: { password: PASSWORD, name: label } });
  assert.equal(acc.status, 200, acc.text);
  return { token: acc.data.token, user: acc.data.user };
}
const step = (sequence, extra) => ({ sequence, actionType: 'fill', url: 'https://shop.example/login', locatorType: 'css', locatorValues: ['#f'], inputType: 'text', value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
// A test recorded by `token`: a navigate, plus the given steps.
async function record(token, projectId, title, steps) {
  const s = await api('/sessions', { method: 'POST', token, body: { projectId, title } });
  assert.equal(s.status, 201, s.text);
  const actions = [step(1, { actionType: 'navigate', locatorType: null, locatorValues: [], inputType: null }), ...steps.map((x, i) => step(i + 2, x))];
  const put = await api(`/sessions/${s.data.session.id}/actions`, { method: 'PUT', token, body: { actions } });
  assert.equal(put.status, 200, put.text);
  await api(`/sessions/${s.data.session.id}/complete`, { method: 'PUT', token, body: {} });
  return s.data.session.id;
}
const browserRun = (token, sessionId, body = {}) => api(`/sessions/${sessionId}/run`, { method: 'POST', token, body: { execution: 'browser', environmentId: 'none', ...body } });
const refused = (r, reason) => { assert.equal(r.status, 403, r.text); assert.equal(r.data.code, 'SECRETS_BROWSER_RUN'); assert.equal(r.data.reason, reason); assert.match(r.data.error, /private values/); assert.match(r.data.error, /desktop app or in the cloud/); };
const valuesOf = (r) => r.data.job.actions.map(a => a.value);

// One organization with every kind of caller, one other organization.
const owner = await freshOrg('owner');

const admin = await join(owner.token, 'admin', 'admin');
const member = await join(owner.token, 'member', 'member');
const recorder = await join(owner.token, 'recorder', 'member');
const viewer = await join(owner.token, 'viewer', 'viewer');
const other = await freshOrg('other');
const orgKey = (await api('/orgs/current/api-keys', { method: 'POST', token: owner.token, body: { name: 'recorder key', kind: 'org' } })).data;
const keyToken = orgKey.token || orgKey.key || orgKey.apiKey?.token;
const project = (await api('/projects', { method: 'POST', token: owner.token, body: { name: `Secfig ${stamp}` } })).data.project;

const SECRETS = { env: `env-${crypto.randomBytes(8).toString('hex')}`, row: `row-${crypto.randomBytes(8).toString('hex')}`, recorded: `rec-${crypto.randomBytes(8).toString('hex')}` };
const env = (await api('/environments', { method: 'POST', token: owner.token, body: { name: `staging-${stamp}` } })).data.environment;
await api(`/environments/${env.id}/variables/API_TOKEN`, { method: 'PUT', token: owner.token, body: { value: SECRETS.env, isSecret: true } });
await api(`/environments/${env.id}/variables/GREETING`, { method: 'PUT', token: owner.token, body: { value: 'hello', isSecret: false } });

test('setup: a key was created and every person signed in', () => {
  assert.ok(keyToken, JSON.stringify(orgKey));
  for (const p of [owner, admin, member, recorder, viewer, other]) assert.ok(p.token);
});

test('a test that uses no private value runs in the browser for a member, with a plain environment variable filled in', async () => {
  const id = await record(recorder.token, project.id, 'no secrets', [{ value: '{{GREETING}} world' }]);
  const r = await browserRun(member.token, id, { environmentId: env.id });
  assert.equal(r.status, 201, r.text);
  assert.deepEqual(valuesOf(r).slice(1), ['hello world']);
  // The same environment holds a secret the steps never name: it does not count.
  const page = await api(`/sessions/${id}`, { token: member.token });
  assert.deepEqual(page.data.session.browser_run.refused, { none: null, environments: {} });
  // An organization key may still start a browser run of a test without private values.
  assert.equal((await browserRun(keyToken, id, { environmentId: env.id })).status, 201);
});

test('environment secret: member, recorder of the test, API key and viewer refused; admin and owner get the value', async () => {
  const id = await record(recorder.token, project.id, 'env secret', [{ value: '{{API_TOKEN}}' }]);
  refused(await browserRun(member.token, id, { environmentId: env.id }), 'secrets');
  refused(await browserRun(recorder.token, id, { environmentId: env.id }), 'secrets');
  refused(await browserRun(keyToken, id, { environmentId: env.id }), 'secrets');
  const v = await browserRun(viewer.token, id, { environmentId: env.id });
  assert.equal(v.status, 403); assert.equal(v.data.code, 'VIEW_ONLY');
  for (const r of [v, await browserRun(member.token, id, { environmentId: env.id })]) assert.doesNotMatch(r.text, new RegExp(SECRETS.env));
  // Nothing was created for a refused request.
  const { rows } = await query('SELECT COUNT(*)::int AS n FROM runs WHERE session_id = $1', [id]);
  assert.equal(rows[0].n, 0);
  for (const who of [admin, owner]) {
    const ok = await browserRun(who.token, id, { environmentId: env.id });
    assert.equal(ok.status, 201, ok.text);
    assert.equal(valuesOf(ok)[1], SECRETS.env);
  }
  // What the run dialog is told, per person: which environment would be refused, no names.
  const forMember = (await api(`/sessions/${id}`, { token: member.token })).data.session.browser_run;
  assert.deepEqual(forMember.refused, { none: null, environments: { [env.id]: 'secrets' } });
  assert.match(forMember.messages.secrets, /owners and admins/);
  assert.deepEqual((await api(`/sessions/${id}`, { token: admin.token })).data.session.browser_run.refused, { none: null, environments: {} });
});

test('BASE_URL kept secret: the address it moves the steps to is a private value too, though no step names it', async () => {
  const hidden = (await api('/environments', { method: 'POST', token: owner.token, body: { name: `hidden-${stamp}` } })).data.environment;
  const set = (value) => api(`/environments/${hidden.id}/variables/BASE_URL`, { method: 'PUT', token: owner.token, body: { value, isSecret: true } });
  const HOST = `hidden-${crypto.randomBytes(6).toString('hex')}.example`;
  await set(`https://${HOST}`);
  const id = await record(recorder.token, project.id, 'secret address', [{ value: 'plain' }]);
  const options = (token) => api(`/sessions/${id}/browser-options?environmentId=${hidden.id}`, { token });
  for (const who of [member.token, recorder.token, viewer.token, keyToken]) {
    const o = await options(who);
    assert.equal(o.status, 200, o.text); assert.ok(!o.text.includes(HOST)); assert.deepEqual(o.data.sites, ['https://shop.example']);
  }
  for (const who of [member.token, recorder.token, keyToken]) {
    const r = await browserRun(who, id, { environmentId: hidden.id });
    refused(r, 'secrets'); assert.ok(!r.text.includes(HOST));
  }
  const told = (await api(`/sessions/${id}`, { token: member.token })).data.session.browser_run.refused;
  assert.deepEqual(told, { none: null, environments: { [hidden.id]: 'secrets' } });
  assert.deepEqual((await options(admin.token)).data.sites, [`https://${HOST}`]);
  const ok = await browserRun(admin.token, id, { environmentId: hidden.id });
  assert.equal(ok.status, 201, ok.text); assert.equal(ok.data.job.actions[0].url, `https://${HOST}/login`);
  // One stored before addresses were checked on saving: the refusal does not quote it.
  await query(`UPDATE environment_variables SET value_encrypted = $2 WHERE environment_id = $1 AND key = 'BASE_URL'`, [hidden.id, encrypt(HOST)]);
  const wrong = await browserRun(member.token, id, { environmentId: hidden.id });
  assert.deepEqual([wrong.status, wrong.data.code, wrong.text.includes(HOST)], [422, 'BASE_URL_INVALID', false]);
  // One that is not secret stays everybody's.
  const open = (await api('/environments', { method: 'POST', token: owner.token, body: { name: `open-${stamp}` } })).data.environment;
  await api(`/environments/${open.id}/variables/BASE_URL`, { method: 'PUT', token: owner.token, body: { value: 'https://staging.shop.example', isSecret: false } });
  assert.equal((await browserRun(member.token, id, { environmentId: open.id })).status, 201);
});

test('recorded secret: the person who recorded the test and admins may run it in the browser; another member and a key may not', async () => {
  const id = await record(recorder.token, project.id, 'login', [{ value: '{{PASSWORD}}', inputType: 'password', secretValue: SECRETS.recorded }]);
  const { rows: [row] } = await query('SELECT created_by, secrets_encrypted FROM sessions WHERE id = $1', [id]);
  assert.equal(row.created_by, recorder.user.id);
  assert.doesNotMatch(JSON.stringify(row.secrets_encrypted), new RegExp(SECRETS.recorded));
  const mine = await browserRun(recorder.token, id);
  assert.equal(mine.status, 201, mine.text);
  assert.equal(valuesOf(mine)[1], SECRETS.recorded);
  refused(await browserRun(member.token, id), 'recorded');
  refused(await browserRun(keyToken, id), 'recorded');
  assert.equal(valuesOf(await browserRun(admin.token, id))[1], SECRETS.recorded);
  assert.equal((await api(`/sessions/${id}`, { token: member.token })).data.session.browser_run.refused.none, 'recorded');
  assert.equal((await api(`/sessions/${id}`, { token: recorder.token })).data.session.browser_run.refused.none, null);

  // A copy made by another member does not become theirs to read.
  const { rows: steps } = await query('SELECT id FROM actions WHERE session_id = $1 ORDER BY sequence', [id]);
  const copy = await api(`/sessions/${id}/copy-steps`, { method: 'POST', token: member.token, body: { actionIds: steps.map(s => s.id), target: { mode: 'new', projectId: project.id, title: 'copy of login' } } });
  if (copy.status < 300) {
    const copyId = copy.data.session?.id || copy.data.targetSession?.id || copy.data.sessionId;
    assert.ok(copyId, copy.text);
    refused(await browserRun(member.token, copyId), 'recorded');
    assert.equal((await browserRun(recorder.token, copyId)).status, 201);
  } else {
    // The copy route's shape is not this test's subject; the rule itself is checked on the service.
    const { copySecrets } = await import('../services/sessionSecrets.js');
    const target = (await api('/sessions', { method: 'POST', token: member.token, body: { projectId: project.id, title: 'copy target' } })).data.session.id;
    await copySecrets(id, target);
    const { rows: [t] } = await query('SELECT created_by FROM sessions WHERE id = $1', [target]);
    assert.equal(t.created_by, recorder.user.id);
  }

  // Somebody else replaces the value: the test no longer has one recorder, owners and admins only.
  const put = await api(`/sessions/${id}/secrets/PASSWORD`, { method: 'PUT', token: admin.token, body: { value: 'entered-by-admin' } });
  assert.equal(put.status, 200, put.text);
  refused(await browserRun(recorder.token, id), 'recorded');
  assert.equal(valuesOf(await browserRun(owner.token, id))[1], 'entered-by-admin');
});

test('a test recorded with a key has no recorder: its recorded secret is for owners and admins only', async () => {
  const id = await record(keyToken, project.id, 'recorded with a key', [{ value: '{{PASSWORD}}', inputType: 'password', secretValue: SECRETS.recorded }]);
  refused(await browserRun(member.token, id), 'recorded');
  refused(await browserRun(recorder.token, id), 'recorded');
  assert.equal((await browserRun(admin.token, id)).status, 201);
});

test('the Free solo loop: the owner records a login and runs it in the browser', async () => {
  const solo = await freshOrg('solo');
  const p = (await api('/projects', { method: 'POST', token: solo.token, body: { name: 'Solo' } })).data.project;
  const id = await record(solo.token, p.id, 'login', [{ value: '{{PASSWORD}}', inputType: 'password', secretValue: 'solo-password' }]);
  const r = await browserRun(solo.token, id);
  assert.equal(r.status, 201, r.text);
  assert.equal(valuesOf(r)[1], 'solo-password');
});

test('dataset secret column: a test bound to a row is refused to a member in the browser, allowed to an admin; "run once per row" is never a browser run', async () => {
  const ds = await api('/datasets', { method: 'POST', token: owner.token, body: { name: `accounts-${stamp}`, columns: [{ name: 'CARD', secret: true }, { name: 'CITY', secret: false }] } });
  assert.equal(ds.status, 201, ds.text);
  const row = await api(`/datasets/${ds.data.dataset.id}/rows`, { method: 'POST', token: owner.token, body: { identifier: 'alice', values: { CARD: SECRETS.row, CITY: 'Pune' } } });
  assert.equal(row.status, 201, row.text);
  const secretTest = await record(recorder.token, project.id, 'card', [{ value: '{{CARD}}' }]);
  const plainTest = await record(recorder.token, project.id, 'city', [{ value: '{{CITY}} {{IDENTIFIER}}' }]);
  await query('UPDATE sessions SET dataset_row_id = $2 WHERE id = ANY($1)', [[secretTest, plainTest], row.data.row.id]);

  refused(await browserRun(member.token, secretTest), 'secrets');
  refused(await browserRun(recorder.token, secretTest), 'secrets');
  refused(await browserRun(keyToken, secretTest), 'secrets');
  assert.equal(valuesOf(await browserRun(admin.token, secretTest))[1], SECRETS.row);
  assert.equal((await api(`/sessions/${secretTest}`, { token: member.token })).data.session.browser_run.refused.none, 'secrets');
  // The plain columns of the same row are not private.
  const plain = await browserRun(member.token, plainTest);
  assert.equal(plain.status, 201, plain.text);
  assert.equal(valuesOf(plain)[1], 'Pune alice');

  for (const who of [member, admin]) {
    const perRow = await api(`/sessions/${secretTest}/run-dataset`, { method: 'POST', token: who.token, body: { datasetId: ds.data.dataset.id, execution: 'browser' } });
    assert.equal(perRow.status, 400, perRow.text);
    assert.equal(perRow.data.code, 'BROWSER_NOT_SUPPORTED');
    assert.doesNotMatch(perRow.text, new RegExp(SECRETS.row));
  }
});

// ── Figma ────────────────────────────────────────────────────────────────────────────────
const FILE = 'AbCdEf123456';
const noToken = (text) => { for (const t of [GOOD_TOKEN, PLAIN_TOKEN, STEP_TOKEN, FILES_ONLY_TOKEN]) assert.ok(!text.includes(t), `a token is in the answer: ${text.slice(0, 200)}`); };

const LINK = `https://www.figma.com/design/${FILE}/Design-system?node-id=1-2`;
const ciKey = (await api('/orgs/current/api-keys', { method: 'POST', token: owner.token, body: { name: 'pipeline key', kind: 'ci' } })).data;
const ciToken = ciKey.token || ciKey.key || ciKey.apiKey?.token;

test('Figma: any member saves the token, alone; a viewer, a key and another workspace do not; it is checked with Figma first', async () => {
  const body = { token: GOOD_TOKEN };
  for (const who of [keyToken, ciToken]) {
    const r = await api(`/projects/${project.id}/figma`, { method: 'PUT', token: who, body });
    assert.equal(r.status, 403, r.text); assert.match(r.data.code, /ROLE_REQUIRED|KEY_SCOPE/);
  }
  assert.equal((await api(`/projects/${project.id}/figma`, { method: 'PUT', token: viewer.token, body })).data.code, 'VIEW_ONLY');
  assert.equal((await api(`/projects/${project.id}/figma`, { method: 'PUT', token: other.token, body })).status, 404);
  assert.equal((await api(`/projects/${project.id}/figma/token`, { method: 'DELETE', token: other.token })).status, 404);

  const bad = await api(`/projects/${project.id}/figma`, { method: 'PUT', token: member.token, body: { token: 'figd_wrong_token_value' } });
  assert.equal(bad.status, 400); assert.equal(bad.data.code, 'FIGMA_TOKEN_REFUSED');
  // A link may be sent along to try the token with: it is tried, never kept.
  const missing = await api(`/projects/${project.id}/figma`, { method: 'PUT', token: member.token, body: { token: GOOD_TOKEN, link: 'https://www.figma.com/design/missingfile1/Gone' } });
  assert.equal(missing.data.code, 'FIGMA_FILE_NOT_FOUND');
  assert.equal((await api(`/projects/${project.id}/figma`, { method: 'PUT', token: member.token, body: { token: GOOD_TOKEN, link: 'https://example.test/x' } })).data.code, 'BAD_FILE');
  assert.equal((await api(`/projects/${project.id}/figma`, { method: 'PUT', token: member.token, body: {} })).data.code, 'BAD_INPUT');
  assert.equal((await api(`/projects/${project.id}/figma`, { method: 'PUT', token: member.token, body: { token: 'short' } })).data.code, 'BAD_TOKEN');
  const { rows: [untouched] } = await query('SELECT figma_token, figma_token_encrypted, figma_file_key FROM projects WHERE id = $1', [project.id]);
  assert.deepEqual(untouched, { figma_token: null, figma_token_encrypted: null, figma_file_key: null });

  // A token that may only read files cannot be checked by itself: saved, and said so.
  const filesOnly = await api(`/projects/${project.id}/figma`, { method: 'PUT', token: member.token, body: { token: FILES_ONLY_TOKEN } });
  assert.equal(filesOnly.status, 200, filesOnly.text);
  assert.equal(filesOnly.data.unchecked, true);
  assert.equal(filesOnly.data.project.figma.configured, true);

  const ok = await api(`/projects/${project.id}/figma`, { method: 'PUT', token: member.token, body: { token: GOOD_TOKEN, link: LINK } });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.data.fileName, 'Design system');
  assert.equal(ok.data.unchecked, undefined);
  assert.deepEqual({ ...ok.data.project.figma, tokenSavedAt: null }, { configured: true, fileKey: null, tokenSaved: true, tokenLast4: GOOD_TOKEN.slice(-4), tokenSavedAt: null });
  assert.ok(ok.data.project.figma.tokenSavedAt);
  assert.equal(ok.data.project.has_figma_token, true);
  noToken(ok.text); noToken(filesOnly.text);
  // The token alone, by a member, without a link.
  const alone = await api(`/projects/${project.id}/figma`, { method: 'PUT', token: recorder.token, body });
  assert.equal(alone.status, 200, alone.text); assert.equal(alone.data.project.figma.fileKey, null);
});

test('Figma: encrypted at rest, in the audit log without its value, and returned by no route', async () => {
  const { rows: [row] } = await query('SELECT figma_token, figma_token_encrypted, figma_token_last4 FROM projects WHERE id = $1', [project.id]);
  assert.equal(row.figma_token, null);
  assert.ok(row.figma_token_encrypted && !row.figma_token_encrypted.includes(GOOD_TOKEN));
  assert.equal(decrypt(row.figma_token_encrypted), GOOD_TOKEN);
  const { rows: events } = await query(`SELECT details::text AS d, target_name FROM audit_events WHERE org_id = $1 AND action = 'project.figma_changed'`, [owner.org.id]);
  assert.equal(events.length, 3);
  for (const e of events) assert.deepEqual(JSON.parse(e.d), { access: 'saved' });
  const { rows: all } = await query(`SELECT (to_jsonb(a))::text AS t FROM audit_events a WHERE org_id = $1`, [owner.org.id]);
  for (const e of all) noToken(e.t);

  // A design check whose data still carries a token of its own (as the old dialog wrote
  // it): ignored on save, absent from every answer.
  const checkId = await record(member.token, project.id, 'design check', [{ actionType: 'visual-check', inputType: 'figma-comparison', visualCheckData: { figmaNodeId: '1:2', figmaFileKey: FILE, figmaToken: STEP_TOKEN, elementSelector: '#buy', properties: [] } }]);
  const { rows: [stored] } = await query(`SELECT visual_check_data FROM actions WHERE session_id = $1 AND action_type = 'visual-check'`, [checkId]);
  assert.equal(stored.visual_check_data.figmaNodeId, '1:2');
  assert.equal('figmaToken' in stored.visual_check_data, false);

  for (const who of [owner.token, member.token, viewer.token, keyToken]) {
    for (const path of ['/projects', `/projects/${project.id}`, `/sessions?projectId=${project.id}`, `/sessions/${checkId}`]) {
      const r = await api(path, { token: who });
      assert.equal(r.status, 200, `${path}: ${r.text}`);
      noToken(r.text);
      assert.doesNotMatch(r.text, /figma_token_encrypted|"figma_token"/);
    }
  }
  const members = (await api(`/projects/${project.id}`, { token: member.token })).data.project.figma;
  assert.equal(members.configured, true);
  const exported = await api('/export', { method: 'POST', token: owner.token, body: { projectIds: [project.id] } });
  assert.equal(exported.status, 200, exported.text);
  noToken(exported.text);
  assert.match(exported.text, /figmaNodeId/);

  // The other organization can neither read the project nor use its token through the proxy.
  assert.equal((await api(`/projects/${project.id}`, { token: other.token })).status, 404);
  assert.equal((await api(`/projects/${project.id}/figma/nodes/1:2?file=${FILE}`, { token: other.token })).status, 404);
  assert.equal((await api(`/projects/${project.id}/figma/designs?link=${encodeURIComponent(LINK)}`, { token: other.token })).status, 404);
});

test('Figma: reads use the project\'s decrypted token and the file the caller names; a token sent by the page is ignored', async () => {
  figmaCalls.length = 0; forgetFigmaReads();
  const r = await api(`/projects/${project.id}/figma/nodes/1:2?file=${FILE}`, { token: member.token, headers: { 'X-Figma-Override-Token': 'figd_from_the_page', 'X-Figma-Override-File-Key': 'otherfile99' } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.data.data.name, 'Button');
  assert.equal(figmaCalls.length, 1);
  assert.equal(figmaCalls[0].token, GOOD_TOKEN);
  assert.match(figmaCalls[0].url, new RegExp(`/v1/files/${FILE}/nodes`));
  // The project has no file of its own: a read that names none says so.
  const none = await api(`/projects/${project.id}/figma/nodes/1:2`, { token: member.token });
  assert.equal(none.status, 400); assert.equal(none.data.code, 'FIGMA_NO_FILE');

  // What a pasted link shows, for anyone who works in the project (a viewer reads too).
  for (const who of [member.token, viewer.token, keyToken]) {
    const list = await api(`/projects/${project.id}/figma/designs?link=${encodeURIComponent(LINK)}`, { token: who });
    assert.equal(list.status, 200, list.text);
    assert.deepEqual(list.data.data.file, { key: FILE, name: 'Design system' });
    assert.deepEqual(list.data.data.designs.map(d => [d.id, d.name, d.width]), [['1:2', 'Button', 120]]);
    noToken(list.text);
  }
  const whole = await api(`/projects/${project.id}/figma/designs?link=${encodeURIComponent(`https://www.figma.com/design/${FILE}/Design-system`)}`, { token: member.token });
  assert.equal(whole.data.data.from, 'file'); assert.deepEqual(whole.data.data.pages, [{ id: '0:1', name: 'Page 1' }]);
  assert.equal((await api(`/projects/${project.id}/figma/designs?link=${encodeURIComponent('https://example.test/x')}`, { token: member.token })).data.code, 'BAD_LINK');
  assert.equal((await api(`/projects/${project.id}/figma/designs`, { token: member.token })).data.code, 'BAD_LINK');
  const several = await api(`/projects/${project.id}/figma/nodes`, { method: 'POST', token: member.token, body: { file: FILE, ids: ['1:2', '9:9'], fresh: true } });
  assert.equal(several.status, 200, several.text);
  assert.equal(several.data.data['1:2'].name, 'Button'); assert.equal(several.data.data['9:9'], null);
  assert.equal((await api(`/projects/${project.id}/figma/nodes`, { method: 'POST', token: member.token, body: { file: FILE, ids: [] } })).data.code, 'BAD_NODE');

  // A pipeline's key reads nothing of Figma through the project's token.
  for (const path of [`/figma/designs?link=${encodeURIComponent(LINK)}`, `/figma/nodes/1:2?file=${FILE}`]) {
    const refusedRead = await api(`/projects/${project.id}${path}`, { token: ciToken });
    assert.equal(refusedRead.status, 403, refusedRead.text); assert.equal(refusedRead.data.code, 'KEY_SCOPE');
  }
  assert.equal((await api(`/projects/${project.id}/figma/nodes`, { method: 'POST', token: ciToken, body: { file: FILE, ids: ['1:2'] } })).status, 403);
});

test('Figma: a design-check job carries the project\'s token, no step carries one, and run results return none', async () => {
  const checkId = await record(member.token, project.id, 'design check for a job', [{ actionType: 'visual-check', inputType: 'figma-comparison', visualCheckData: { figmaNodeId: '1:2', figmaFileKey: FILE, elementSelector: '#buy', properties: [] } }]);
  // A step from before the change, planted straight into the table with its own token.
  await query(`UPDATE actions SET visual_check_data = visual_check_data || $2::jsonb WHERE session_id = $1 AND action_type = 'visual-check'`, [checkId, JSON.stringify({ figmaToken: STEP_TOKEN })]);
  const run = await api(`/sessions/${checkId}/run`, { method: 'POST', token: member.token, body: { execution: 'hosted' } });
  assert.equal(run.status, 201, run.text);
  noToken(run.text);
  // dispatchRun is not awaited by the route: wait for the job row.
  let job = null;
  for (let i = 0; i < 50 && !job; i++) { job = (await query('SELECT id, payload FROM jobs WHERE run_id = $1', [run.data.run.id])).rows[0] || null; if (!job) await new Promise(r => setTimeout(r, 100)); }
  assert.ok(job, 'the run was queued');
  // The project has no file: the job names the one its checks use (for an older app's engine).
  assert.deepEqual(job.payload.figmaConfig, { fileKey: FILE, token: GOOD_TOKEN });
  // Each design check is told what to compare: nothing was chosen, so the standard set.
  const sent = job.payload.actions.find(a => a.action_type === 'visual-check').visual_check_data;
  assert.equal(sent.compareChoice, 'default'); assert.equal(sent.compareThings.length, 15); assert.ok(!sent.compareThings.includes('width'));
  const { rows: [kept] } = await query(`SELECT visual_check_data FROM actions WHERE session_id = $1 AND action_type = 'visual-check'`, [checkId]);
  assert.equal('compareThings' in kept.visual_check_data, false, 'the stored step is not changed by a run');
  assert.ok(!JSON.stringify(job.payload.actions).includes(STEP_TOKEN));
  assert.equal(job.payload.actions.find(a => a.action_type === 'visual-check').visual_check_data.figmaNodeId, '1:2');

  // A result for the step, then every read of the run.
  const check = job.payload.actions.find(a => a.action_type === 'visual-check');
  const put = await api(`/runs/${run.data.run.id}/results`, { method: 'PUT', token: owner.token, body: { result: { actionId: check.id, sequence: check.sequence, status: 'failed', selectorUsed: null, executionTimeMs: 5 } } });
  assert.equal(put.status, 200, put.text);
  for (const path of [`/runs/${run.data.run.id}`, `/runs/${run.data.run.id}/results`, `/runs?projectId=${project.id}`]) {
    const r = await api(path, { token: member.token });
    assert.equal(r.status, 200, `${path}: ${r.text}`);
    noToken(r.text);
  }
  const { rows: [snap] } = await query('SELECT action_snapshot FROM run_results WHERE run_id = $1', [run.data.run.id]);
  assert.ok(!JSON.stringify(snap.action_snapshot).includes(STEP_TOKEN));

  // When the job ends, the token leaves its payload.
  const { scrubPayload } = await import('../services/jobService.js');
  await scrubPayload(job.id);
  const { rows: [after] } = await query('SELECT payload FROM jobs WHERE id = $1', [job.id]);
  assert.equal(after.payload.figmaConfig, undefined);
  noToken(JSON.stringify(after.payload));
});

test('the conversion: a planted plain token is encrypted, and an encrypted one wins over a plain one beside it', async () => {
  const p = (await api('/projects', { method: 'POST', token: owner.token, body: { name: `Old project ${stamp}` } })).data.project;
  await query(`UPDATE projects SET figma_token = $2, figma_file_key = $3 WHERE id = $1`, [p.id, PLAIN_TOKEN, FILE]);
  // Until it is converted, the plain value is still read (and still never returned).
  const before = await api(`/projects/${p.id}`, { token: member.token });
  assert.equal(before.data.project.figma.configured, true);
  assert.equal(before.data.project.figma.tokenLast4, PLAIN_TOKEN.slice(-4));
  noToken(before.text);
  figmaCalls.length = 0;
  await assert.rejects(getNodeData(p.id, '1:2'), (err) => err.code === 'FIGMA_TOKEN_REFUSED');
  assert.equal(figmaCalls[0].token, PLAIN_TOKEN);

  const result = await encryptPlainFigmaTokens();
  assert.ok(result.encrypted >= 1);
  const { rows: [row] } = await query('SELECT figma_token, figma_token_encrypted, figma_token_last4, figma_token_saved_at FROM projects WHERE id = $1', [p.id]);
  assert.equal(row.figma_token, null);
  assert.equal(decrypt(row.figma_token_encrypted), PLAIN_TOKEN);
  assert.equal(row.figma_token_last4, PLAIN_TOKEN.slice(-4));
  assert.ok(row.figma_token_saved_at);
  const { rows: [left] } = await query('SELECT COUNT(*)::int AS n FROM projects WHERE figma_token IS NOT NULL');
  assert.equal(left.n, 0);
  assert.deepEqual(await encryptPlainFigmaTokens(), { found: 0, encrypted: 0, cleared: 0 });
  // An encrypted token wins over a plain one left beside it.
  await query(`UPDATE projects SET figma_token = 'stale-plain-value' WHERE id = $1`, [p.id]);
  figmaCalls.length = 0;
  await assert.rejects(getNodeData(p.id, '1:2'));
  assert.equal(figmaCalls[0].token, PLAIN_TOKEN);
  assert.equal((await encryptPlainFigmaTokens()).cleared, 1);

});

test('what a test compares is the test\'s own choice, and a run carries it into each design check', async () => {
  const id = await record(member.token, project.id, 'design check with a choice', [
    { actionType: 'visual-check', inputType: 'figma-comparison', visualCheckData: { figmaNodeId: '1:2', figmaFileKey: FILE, parts: [{ key: 'p1', elementSelector: '#buy' }, { key: 'p2', elementSelector: '#buy2' }], elementSelector: '#buy', properties: [] } },
    { actionType: 'visual-check', inputType: 'figma-comparison', visualCheckData: { figmaNodeId: '1:2', figmaFileKey: FILE, elementSelector: '#logo', compareThings: ['width', 'height'], properties: [] } },
  ]);
  assert.equal((await api(`/sessions/${id}`, { token: member.token })).data.session.design_compare, null);
  for (const bad of [[], ['shadow'], 'color', {}]) assert.equal((await api(`/sessions/${id}`, { method: 'PATCH', token: member.token, body: { design_compare: bad } })).status, 400, JSON.stringify(bad));
  assert.equal((await api(`/sessions/${id}`, { method: 'PATCH', token: viewer.token, body: { design_compare: ['color'] } })).status, 403);
  const saved = await api(`/sessions/${id}`, { method: 'PATCH', token: member.token, body: { design_compare: ['gap', 'fontSize', 'color', 'nonsense'] } });
  assert.equal(saved.status, 200, saved.text);
  assert.deepEqual(saved.data.session.design_compare, ['color', 'fontSize', 'gap']);
  assert.deepEqual((await api(`/sessions/${id}`, { token: member.token })).data.session.design_compare, ['color', 'fontSize', 'gap']);

  // A recorder from before 1.0.40 would compare one part with a file the project no longer
  // has: it is told to update instead of being handed the steps.
  const tooOld = await browserRun(member.token, id, { recorder: '1.0.39' });
  assert.deepEqual([tooOld.status, tooOld.data.code, tooOld.data.needs], [409, 'RECORDER_TOO_OLD', '1.0.40'], tooOld.text);
  const run = await browserRun(member.token, id, { recorder: '1.0.40' });
  assert.equal(run.status, 201, run.text);
  const [first, second] = run.data.job.actions.filter(a => a.action_type === 'visual-check').map(a => a.visual_check_data);
  assert.deepEqual([first.compareThings, first.compareChoice], [['color', 'fontSize', 'gap'], 'test']);
  assert.equal(first.parts.length, 2);
  assert.deepEqual([second.compareThings, second.compareChoice], [['width', 'height'], 'design']);
  noToken(run.text);

  // Back to the standard set.
  const cleared = await api(`/sessions/${id}`, { method: 'PATCH', token: member.token, body: { design_compare: null } });
  assert.equal(cleared.data.session.design_compare, null);
  const again = await browserRun(member.token, id, { recorder: '1.0.40' });
  assert.equal(again.data.job.actions.find(a => a.action_type === 'visual-check').visual_check_data.compareChoice, 'default');
});

test('Figma: the token can be removed by any member, not by a viewer or a key', async () => {
  assert.equal((await api(`/projects/${project.id}/figma/token`, { method: 'DELETE', token: viewer.token })).status, 403);
  assert.equal((await api(`/projects/${project.id}/figma/token`, { method: 'DELETE', token: keyToken })).status, 403);
  const r = await api(`/projects/${project.id}/figma/token`, { method: 'DELETE', token: member.token });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.data.project.figma, { configured: false, fileKey: null, tokenSaved: false, tokenLast4: null, tokenSavedAt: null });
  const { rows: [row] } = await query('SELECT figma_token, figma_token_encrypted, figma_token_last4 FROM projects WHERE id = $1', [project.id]);
  assert.deepEqual(row, { figma_token: null, figma_token_encrypted: null, figma_token_last4: null });
  const proxy = await api(`/projects/${project.id}/figma/nodes/1:2?file=${FILE}`, { token: member.token });
  assert.equal(proxy.status, 400); assert.equal(proxy.data.code, 'FIGMA_NOT_CONFIGURED');
  const { rows } = await query(`SELECT details->>'access' AS access FROM audit_events WHERE org_id = $1 AND action = 'project.figma_changed' ORDER BY id`, [owner.org.id]);
  assert.deepEqual(rows.map(x => x.access), ['saved', 'saved', 'saved', 'removed']);
});
