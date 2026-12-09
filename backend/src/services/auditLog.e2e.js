// The audit log end to end, against the real database and the app in this process:
// every recorded action leaves its row, no secret value is ever in a row, only an owner
// or admin of the organization reads it, paging and CSV.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import crypto from 'crypto';
import { app } from '../app.js';
import { query } from '../db/connection.js';
import { deps as llmDeps } from './agentLlm.js';
import { sweepRetention } from './retentionService.js';
import { ACTION_NAMES } from '../lib/audit.js';


const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const stamp = Date.now().toString(36);
const emails = [];

// The two outside services a settings save asks first. Stood in for here; everything else
// goes to the real network stack (which is only this process).
const realLlmFetch = llmDeps.fetch, realFetch = globalThis.fetch;
llmDeps.fetch = async () => new Response('{}', { status: 200 });
globalThis.fetch = async (url, init) => (String(url).includes('browserstack.com')
  ? new Response(JSON.stringify({ automate_plan: 'Automate Pro', parallel_sessions_max_allowed: 5, parallel_sessions_running: 0, queued_sessions_max_allowed: 5 }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  : realFetch(url, init));

after(async () => {
  llmDeps.fetch = realLlmFetch; globalThis.fetch = realFetch;
  await new Promise(r => server.close(r));
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]);
  const ids = rows.map(r => r.id);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
  await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]);
  await query('DELETE FROM users WHERE id = ANY($1)', [ids]);
});

async function api(path, { method = 'GET', token, body, raw = false } = {}) {
  const res = await realFetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (raw) return { status: res.status, text: await res.text(), headers: res.headers };
  return { status: res.status, data: await res.json().catch(() => ({})), headers: res.headers };
}
const PASSWORD = 'a strong password';
async function freshOrg(label) {
  const email = `e2e-audit-${label}-${stamp}@example.test`; emails.push(email);
  const r = await api('/auth/register', { method: 'POST', body: { email, password: PASSWORD, orgName: `Audit ${label}` } });
  assert.equal(r.status, 201);
  return { token: r.data.token, org: r.data.org, user: r.data.user, email };
}
const rowsOf = (orgId) => query('SELECT * FROM audit_events WHERE org_id = $1 ORDER BY id', [orgId]).then(r => r.rows);
const find = (rows, action, pred = () => true) => rows.find(r => r.action === action && pred(r));
// Invite an address and accept it with a password: a second person in the organization.
async function join(ownerToken, label, role) {
  const email = `e2e-audit-${label}-${stamp}@example.test`; emails.push(email);
  const inv = await api('/orgs/current/invitations', { method: 'POST', token: ownerToken, body: { email, role } });
  assert.equal(inv.status, 201, JSON.stringify(inv.data));
  const acc = await api(`/auth/invitations/${inv.data.token}/accept`, { method: 'POST', body: { password: PASSWORD, name: label } });
  assert.equal(acc.status, 200, JSON.stringify(acc.data));
  return { token: acc.data.token, user: acc.data.user, email, invitationId: inv.data.invitation.id };
}

// Values that must never reach a row.
const SECRETS = {
  openai: `sk-${crypto.randomBytes(18).toString('hex')}`,
  slack: `https://hooks.slack.com/services/T${stamp}/B${stamp}/${crypto.randomBytes(12).toString('hex')}`,
  bsKey: `bs${crypto.randomBytes(10).toString('hex')}`,
  variable: `var-secret-${crypto.randomBytes(8).toString('hex')}`,
  plainVariable: `https://staging-${crypto.randomBytes(6).toString('hex')}.example.test`,
  header: `bypass-${crypto.randomBytes(8).toString('hex')}`,
  recorded: `recorded-${crypto.randomBytes(8).toString('hex')}`,
  dataset: `row-secret-${crypto.randomBytes(8).toString('hex')}`,
};

let A;          // the organization everything is done in
let apiKeyToken, memberSession, viewerSession;

test('every recorded action leaves a row at the moment it happens', async () => {
  A = await freshOrg('a');
  const t = A.token;
  const ok = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.data)); return r.data; };

  // Sign-in: a wrong password, then the right one.
  assert.equal((await api('/auth/login', { method: 'POST', body: { email: A.email, password: 'not the password' } })).status, 401);
  assert.equal((await api('/auth/login', { method: 'POST', body: { email: `nobody-${stamp}@example.test`, password: 'x' } })).status, 401);
  ok(await api('/auth/login', { method: 'POST', body: { email: A.email, password: PASSWORD } }));

  // People.
  memberSession = await join(t, 'member', 'member');
  viewerSession = await join(t, 'viewer', 'viewer');
  const gone = await join(t, 'gone', 'member');
  ok(await api(`/orgs/current/members/${gone.user.id}`, { method: 'PATCH', token: t, body: { role: 'admin' } }));
  ok(await api(`/orgs/current/members/${gone.user.id}`, { method: 'DELETE', token: t }));
  const pending = ok(await api('/orgs/current/invitations', { method: 'POST', token: t, body: { email: `pending-${stamp}@example.test`, role: 'member' } }), 201);
  ok(await api(`/orgs/current/invitations/${pending.invitation.id}`, { method: 'DELETE', token: t }));
  ok(await api('/orgs/current', { method: 'PATCH', token: t, body: { name: `Audit a renamed ${stamp}` } }));

  // Keys.
  const key = ok(await api('/orgs/current/api-keys', { method: 'POST', token: t, body: { name: 'Office laptop', kind: 'org' } }), 201);
  apiKeyToken = key.token;
  const spare = ok(await api('/orgs/current/api-keys', { method: 'POST', token: t, body: { name: 'Spare', kind: 'worker' } }), 201);
  ok(await api(`/orgs/current/api-keys/${spare.key.id}`, { method: 'DELETE', token: t }));

  // Settings: Slack, AI, BrowserStack.
  ok(await api('/orgs/current/settings/integrations', { method: 'PATCH', token: t, body: { slackWebhookUrl: SECRETS.slack, slackNotify: 'all' } }));
  ok(await api('/orgs/current/settings/integrations', { method: 'PATCH', token: t, body: { slackWebhookUrl: null } }));
  ok(await api('/orgs/current/settings/agent', { method: 'PATCH', token: t, body: { openaiApiKey: SECRETS.openai, aiAnalysis: 'failures', monthlyRunCap: 20 } }));
  ok(await api('/orgs/current/settings/agent', { method: 'PATCH', token: t, body: { openaiApiKey: null } }));
  ok(await api('/orgs/current/settings/browserstack', { method: 'PATCH', token: t, body: { username: 'bs_user', accessKey: SECRETS.bsKey } }));
  ok(await api('/orgs/current/settings/browserstack', { method: 'DELETE', token: t }));

  // Projects, tests, request headers, a recorded secret. One project is made with the key.
  const kept = ok(await api('/projects', { method: 'POST', token: apiKeyToken, body: { name: 'Web shop' } }), 201).project;
  const project = ok(await api('/projects', { method: 'POST', token: t, body: { name: 'To delete' } }), 201).project;
  ok(await api(`/projects/${kept.id}/request-headers`, { method: 'PUT', token: t, body: { headers: { 'X-Bypass-Token': SECRETS.header } } }));
  ok(await api(`/projects/${kept.id}/request-headers/x-bypass-token`, { method: 'DELETE', token: t }));
  const s1 = ok(await api('/sessions', { method: 'POST', token: t, body: { projectId: kept.id, title: 'Checkout' } }), 201).session;
  const s2 = ok(await api('/sessions', { method: 'POST', token: t, body: { projectId: project.id, title: 'Inside the project' } }), 201).session;
  const s3 = ok(await api('/sessions', { method: 'POST', token: t, body: { projectId: kept.id, title: 'One of a selection' } }), 201).session;
  ok(await api(`/sessions/${s1.id}/secrets/LOGIN_PASSWORD`, { method: 'PUT', token: t, body: { value: SECRETS.recorded } }));
  ok(await api('/export', { method: 'POST', token: t, body: { projectIds: [kept.id] } }));
  const xport = await api(`/sessions/${s1.id}/export?format=json`, { token: t }); assert.equal(xport.status, 200);
  ok(await api(`/sessions/${s1.id}`, { method: 'DELETE', token: t }));
  ok(await api(`/sessions/${s3.id}?bulk=1`, { method: 'DELETE', token: t }));
  ok(await api(`/projects/${project.id}`, { method: 'DELETE', token: t }));
  assert.ok(s2.id);

  // Environments and variables, a dataset.
  const env = ok(await api('/environments', { method: 'POST', token: t, body: { name: `Staging ${stamp}` } }), 201).environment;
  ok(await api(`/environments/${env.id}/variables/API_TOKEN`, { method: 'PUT', token: t, body: { value: SECRETS.variable } }));
  ok(await api(`/environments/${env.id}/variables/BASE_ADDRESS`, { method: 'PUT', token: t, body: { value: SECRETS.plainVariable } }));
  ok(await api(`/environments/${env.id}/variables/BASE_ADDRESS`, { method: 'PATCH', token: t, body: { key: 'SITE_ADDRESS', isSecret: true } }));
  ok(await api(`/environments/${env.id}/variables/SITE_ADDRESS`, { method: 'DELETE', token: t }));
  ok(await api(`/environments/${env.id}`, { method: 'PATCH', token: t, body: { name: `Stage ${stamp}` } }));
  const copy = ok(await api(`/environments/${env.id}/duplicate`, { method: 'POST', token: t, body: { name: `Copy ${stamp}` } }), 201).environment;
  ok(await api(`/environments/${copy.id}`, { method: 'DELETE', token: t }));
  const ds = ok(await api('/datasets', { method: 'POST', token: t, body: { name: `Customers ${stamp}`, columns: [{ name: 'CARD', secret: true }] } }), 201).dataset;
  ok(await api(`/datasets/${ds.id}/rows`, { method: 'POST', token: t, body: { identifier: 'first', values: { CARD: SECRETS.dataset } } }), 201);
  ok(await api(`/datasets/${ds.id}`, { method: 'DELETE', token: t }));

  const rows = await rowsOf(A.org.id);
  const has = (action, pred, why) => { const r = find(rows, action, pred); assert.ok(r, `${action}${why ? `: ${why}` : ''}`); return r; };

  has('organization.created', r => r.actor_email === A.email && r.target_id === A.org.id);
  const failed = has('auth.sign_in_failed');
  assert.equal(failed.actor_type, 'anonymous'); assert.equal(failed.target_name, A.email);
  assert.equal(rows.filter(r => r.action === 'auth.sign_in_failed').length, 1, 'an address without an account belongs to nobody');
  has('auth.signed_in', r => r.details.method === 'password' && r.actor_user_id === A.user.id);

  has('member.invited', r => r.target_name === memberSession.email && r.details.role === 'member');
  has('member.invited', r => r.target_name === viewerSession.email && r.details.role === 'viewer');
  has('member.joined', r => r.actor_user_id === memberSession.user.id && r.details.role === 'member' && r.actor_email === memberSession.email);
  has('member.role_changed', r => r.target_id === gone.user.id && r.details.from === 'member' && r.details.to === 'admin' && r.target_name === gone.email);
  has('member.removed', r => r.target_id === gone.user.id && r.details.role === 'admin');
  has('member.invitation_revoked', r => r.target_name === `pending-${stamp}@example.test`);
  has('organization.renamed', r => r.details.to === `Audit a renamed ${stamp}` && r.details.from === 'Audit a');

  has('api_key.created', r => r.target_name === 'Office laptop' && r.details.kind === 'org');
  has('api_key.revoked', r => r.target_name === 'Spare' && r.details.kind === 'worker');

  has('settings.slack_changed', r => r.details.webhook === 'saved' && r.details.notify === 'all');
  has('settings.slack_changed', r => r.details.webhook === 'removed');
  has('settings.ai_key_saved'); has('settings.ai_key_removed');
  has('settings.ai_analysis_changed', r => r.details.from === 'off' && r.details.to === 'failures');
  has('settings.ai_limits_changed', r => r.details.monthlyRunCap === 20);
  has('settings.browserstack_saved'); has('settings.browserstack_removed');


  const byKey = has('project.created', r => r.target_name === 'Web shop');
  assert.equal(byKey.actor_type, 'api_key'); assert.equal(byKey.actor_label, 'Office laptop'); assert.equal(byKey.actor_kind, 'org'); assert.equal(byKey.actor_user_id, null);
  has('project.created', r => r.target_name === 'To delete' && r.actor_type === 'user');
  has('project.deleted', r => r.target_id === project.id && r.target_name === 'To delete' && r.details.tests === 1);
  has('project.request_headers_changed', r => JSON.stringify(r.details.added) === '["x-bypass-token"]' || JSON.stringify(r.details.added) === '["X-Bypass-Token"]');
  has('project.request_headers_changed', r => Array.isArray(r.details.removed) && r.details.removed.length === 1);
  has('test.secret_replaced', r => r.details.variable === 'LOGIN_PASSWORD' && r.target_name === 'Checkout');
  has('test.deleted', r => r.target_id === s1.id && r.target_name === 'Checkout' && r.details.project === 'Web shop' && r.details.bulk === undefined);
  has('test.deleted', r => r.target_id === s3.id && r.details.bulk === true);
  has('data.exported', r => r.details.format === 'bundle' && r.details.projects === 1 && r.details.tests === 2);
  has('data.exported', r => r.details.format === 'json' && r.target_id === s1.id);

  has('environment.created', r => r.target_id === env.id && !r.details.copiedFrom);
  has('environment.variable_set', r => r.details.variable === 'API_TOKEN' && r.details.isSecret === true && r.details.isNew === true);
  has('environment.variable_set', r => r.details.variable === 'BASE_ADDRESS' && r.details.isSecret === false);
  has('environment.variable_changed', r => r.details.variable === 'BASE_ADDRESS' && r.details.renamedTo === 'SITE_ADDRESS' && r.details.madeSecret === true);
  has('environment.variable_deleted', r => r.details.variable === 'SITE_ADDRESS');
  has('environment.renamed', r => r.details.from === `Staging ${stamp}` && r.details.to === `Stage ${stamp}`);
  has('environment.created', r => r.target_id === copy.id && r.details.copiedFrom === `Stage ${stamp}`);
  has('environment.deleted', r => r.target_id === copy.id && JSON.stringify(r.details.variables) === '["API_TOKEN"]', 'variable names only');
  has('dataset.deleted', r => r.target_id === ds.id && r.target_name === `Customers ${stamp}`);

  for (const r of rows) {
    assert.ok(ACTION_NAMES.includes(r.action), r.action);
    if (r.actor_type !== 'system') assert.ok(r.ip, `${r.action}: the address the request came from`);
  }
});

test('a connected app approved and removed, a sign-in from an app, coming in from another workspace', async () => {
  // The standard sign-in: an app registers, the person allows it, the app exchanges the code.
  const redirect = 'http://localhost:8765/callback';
  const reg = await realFetch(`${base}/api/oauth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Sample assistant', redirect_uris: [redirect] }) }).then(r => r.json());
  assert.ok(reg.client_id);
  const connect = async () => {
    const verifier = crypto.randomBytes(32).toString('base64url');
    const request = { client_id: reg.client_id, redirect_uri: redirect, response_type: 'code', code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', state: 's' };
    const allowed = await api('/oauth/authorize', { method: 'POST', token: A.token, body: { request, decision: 'allow' } });
    assert.equal(allowed.status, 200, JSON.stringify(allowed.data));
    const code = new URL(allowed.data.redirect).searchParams.get('code');
    const tokens = await realFetch(`${base}/api/oauth/token`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ grant_type: 'authorization_code', client_id: reg.client_id, code, redirect_uri: redirect, code_verifier: verifier }) }).then(r => r.json());
    assert.ok(tokens.access_token, JSON.stringify(tokens));
    return tokens;
  };
  const first = await connect();
  const viaApp = await api('/orgs/current/audit-log', { token: first.access_token });
  assert.equal(viaApp.status, 403); assert.equal(viaApp.data.code, 'KEY_SCOPE', 'a connected app never reads the audit log');
  const denied = await api('/oauth/authorize', { method: 'POST', token: A.token, body: { request: { client_id: reg.client_id, redirect_uri: redirect, response_type: 'code', code_challenge: 'x'.repeat(43), code_challenge_method: 'S256' }, decision: 'deny' } });
  assert.equal(denied.status, 200);
  // Removed by the person in Settings …
  const grants = (await api('/oauth/grants', { token: A.token })).data.apps;
  assert.equal(grants.length, 1);
  assert.equal((await api(`/oauth/grants/${grants[0].id}/revoke`, { method: 'POST', token: A.token })).status, 200);
  // … and, for a second connection, by the app itself.
  const second = await connect();
  const revoked = await realFetch(`${base}/api/oauth/revoke`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: reg.client_id, token: second.access_token }) });
  assert.equal(revoked.status, 200);

  // The desktop app's hand-off: the session it claims is a sign-in.
  const start = await api('/auth/handoff/start', { method: 'POST', body: { client: 'desktop' } });
  assert.equal(start.status, 201, JSON.stringify(start.data));
  assert.equal((await api(`/auth/handoff/${start.data.code}/approve`, { method: 'POST', token: A.token })).status, 200);
  assert.equal((await api(`/auth/handoff/${start.data.code}/claim`, { method: 'POST', body: { secret: start.data.secret } })).status, 200);

  // A second workspace of the same person: created, then come back from it. Renewing the
  // session of the workspace one is already in is not an event.
  const other = await api('/orgs', { method: 'POST', token: A.token, body: { name: `Audit second ${stamp}` } });
  assert.equal(other.status, 201);
  const there = await api('/auth/switch-org', { method: 'POST', token: A.token, body: { orgId: other.data.org.id } });
  assert.equal(there.status, 200);
  assert.equal((await api('/auth/switch-org', { method: 'POST', token: there.data.token, body: { orgId: other.data.org.id } })).status, 200);
  assert.equal((await api('/auth/switch-org', { method: 'POST', token: there.data.token, body: { orgId: A.org.id } })).status, 200);

  const rows = await rowsOf(A.org.id);
  const approved = rows.filter(r => r.action === 'app.approved');
  assert.equal(approved.length, 2, 'the two approvals; a refusal is not one');
  assert.equal(approved[0].target_name, 'Sample assistant'); assert.equal(approved[0].target_id, reg.client_id); assert.equal(approved[0].actor_user_id, A.user.id);
  const removed = rows.filter(r => r.action === 'app.removed');
  assert.equal(removed.length, 2);
  assert.equal(removed[0].actor_type, 'user'); assert.equal(removed[0].details.connectedBy, A.email);
  assert.equal(removed[1].actor_type, 'app'); assert.equal(removed[1].actor_label, 'Sample assistant'); assert.equal(removed[1].actor_email, A.email);
  assert.ok(find(rows, 'auth.signed_in', r => r.details.method === 'app' && r.details.client === 'desktop' && r.actor_user_id === A.user.id));
  assert.equal(rows.filter(r => r.action === 'auth.signed_in' && r.details.method === 'switch').length, 1, 'coming back to A');
  const stored = JSON.stringify(rows);
  for (const secret of [first.access_token, first.refresh_token, second.access_token, start.data.secret, there.data.token]) assert.equal(stored.includes(secret), false);

  const rowsOther = await rowsOf(other.data.org.id);
  assert.ok(find(rowsOther, 'organization.created', r => r.actor_user_id === A.user.id));
  assert.equal(rowsOther.filter(r => r.action === 'auth.signed_in' && r.details.method === 'switch').length, 1, 'going there once; the renewal is not counted');
});

test('no secret value is in any row: the stored JSON and every other column', async () => {
  const rows = await rowsOf(A.org.id);
  assert.ok(rows.length > 35);
  const stored = JSON.stringify(rows);
  for (const [what, value] of Object.entries(SECRETS)) assert.equal(stored.includes(value), false, `the ${what} value is in the audit log`);
  assert.equal(stored.includes(PASSWORD), false);
  assert.equal(stored.includes(apiKeyToken), false, 'an API key is shown once and never logged');
  assert.equal(stored.includes('bs_user'), false);
  // Nothing that even looks like a credential: an OpenAI key, a Slack webhook, a product key, a session token.
  assert.doesNotMatch(stored, /sk-[A-Za-z0-9_-]{16,}|hooks\.slack\.com|qa_(org|ci|worker|mcp)_[A-Za-z0-9]{8,}|eyJ[A-Za-z0-9_-]{10,}\./);
});

test('reading: owner and admin only, in person; another organization never', async () => {
  const mine = await api('/orgs/current/audit-log?limit=10', { token: A.token });
  assert.equal(mine.status, 200);
  assert.equal(mine.data.events.length, 10, 'a page');
  assert.ok(mine.data.next);
  assert.ok(mine.data.actions.find(g => g.group === 'People'));
  const e = mine.data.events[0];
  assert.deepEqual(Object.keys(e).sort(), ['action', 'actionLabel', 'actor', 'at', 'details', 'group', 'id', 'ip', 'summary', 'target', 'who']);
  assert.equal(e.summary, 'Signed in by switching workspace'); assert.equal(e.who, A.email);
  assert.ok(mine.data.events.some(x => x.summary === 'Removed the connected app "Sample assistant"'));
  const whole = (await api('/orgs/current/audit-log?limit=200', { token: A.token })).data.events;
  assert.ok(whole.some(x => x.summary === `Deleted the dataset "Customers ${stamp}" with 1 row`));

  for (const [who, token, code] of [['a member', memberSession.token, 'ROLE_REQUIRED'], ['a viewer', viewerSession.token, 'ROLE_REQUIRED'], ['an organization key', apiKeyToken, 'PERSON_REQUIRED']]) {
    for (const path of ['/orgs/current/audit-log', '/orgs/current/audit-log/export.csv']) {
      const r = await api(path, { token });
      assert.equal(r.status, 403, `${who} ${path}`); assert.equal(r.data.code, code, `${who} ${path}`); assert.equal(r.data.events, undefined);
    }
  }
  const ci = (await api('/orgs/current/api-keys', { method: 'POST', token: A.token, body: { name: 'Pipeline', kind: 'ci' } })).data.token;
  const worker = (await api('/orgs/current/api-keys', { method: 'POST', token: A.token, body: { name: 'Runner', kind: 'worker' } })).data.token;
  for (const token of [ci, worker]) { const r = await api('/orgs/current/audit-log', { token }); assert.equal(r.status, 403); assert.equal(r.data.code, 'KEY_SCOPE'); }
  assert.equal((await api('/orgs/current/audit-log')).status, 401);
  if (process.env.QA_DASHBOARD_KEY) { const r = await api('/orgs/current/audit-log', { token: process.env.QA_DASHBOARD_KEY }); assert.equal(r.status, 403, 'the legacy server key is a key'); }
  if (process.env.RUNNER_KEY) assert.equal((await api('/orgs/current/audit-log', { token: process.env.RUNNER_KEY })).status, 403, 'the system key has no organization');

  // An admin reads it.
  await query(`UPDATE memberships SET role = 'admin' WHERE org_id = $1 AND user_id = $2`, [A.org.id, memberSession.user.id]);
  assert.equal((await api('/orgs/current/audit-log', { token: memberSession.token })).status, 200);
  await query(`UPDATE memberships SET role = 'member' WHERE org_id = $1 AND user_id = $2`, [A.org.id, memberSession.user.id]);

  // Another organization sees its own rows and none of A's, whatever it sends.
  const B = await freshOrg('b');
  const idsOfA = new Set((await rowsOf(A.org.id)).map(r => String(r.id)));
  for (const qs of ['', `?actor=${encodeURIComponent(A.email)}`, `?actor=${A.user.id}`, `?orgId=${A.org.id}&org_id=${A.org.id}`, '?action=member', '?from=2000-01-01&limit=200']) {
    const r = await api(`/orgs/current/audit-log${qs}`, { token: B.token });
    assert.equal(r.status, 200, qs);
    for (const ev of r.data.events) assert.equal(idsOfA.has(ev.id), false, `organization B read a row of A with "${qs}"`);
    assert.equal(JSON.stringify(r.data.events).includes(A.email), false, qs);
  }
  const csvB = await api('/orgs/current/audit-log/export.csv', { token: B.token, raw: true });
  assert.equal(csvB.status, 200); assert.equal(csvB.text.includes(A.email), false); assert.equal(csvB.text.includes('Web shop'), false);
  const onlyB = (await api('/orgs/current/audit-log?limit=200', { token: B.token })).data.events;
  assert.ok(onlyB.length >= 1 && onlyB.some(ev => ev.action === 'organization.created'));
});

test('every workspace records and reads its audit log', async () => {
  const F = await freshOrg('any');
  assert.equal((await api('/projects', { method: 'POST', token: F.token, body: { name: 'Recorded' } })).status, 201);
  assert.ok(find(await rowsOf(F.org.id), 'project.created', r => r.target_name === 'Recorded'));
  const ent = (await api('/orgs/current/entitlements', { token: F.token })).data.entitlements;
  assert.equal(ent.features.auditLog, true);
  for (const path of ['/orgs/current/audit-log', '/orgs/current/audit-log/export.csv']) assert.equal((await api(path, { token: F.token })).status, 200, path);
  const r = await api('/orgs/current/audit-log', { token: F.token });
  assert.ok(r.data.events.some(ev => ev.action === 'project.created' && ev.target.name === 'Recorded'));
});

test('paging by cursor walks every row once, newest first; filters; a bad filter is a 400', async () => {
  const all = await rowsOf(A.org.id);
  const seen = [];
  let before = '', pages = 0;
  for (;;) {
    const r = await api(`/orgs/current/audit-log?limit=7${before ? `&before=${encodeURIComponent(before)}` : ''}`, { token: A.token });
    assert.equal(r.status, 200);
    assert.ok(r.data.events.length <= 7);
    seen.push(...r.data.events); pages++;
    if (!r.data.next) break;
    before = r.data.next;
    assert.ok(pages < 100);
  }
  assert.deepEqual(seen.map(e => e.id), all.map(r => String(r.id)).reverse(), 'every row once, newest first');
  assert.ok(pages >= 6);

  const people = (await api('/orgs/current/audit-log?action=member&limit=200', { token: A.token })).data.events;
  assert.ok(people.length >= 7 && people.every(e => e.action.startsWith('member.')));
  const invited = (await api('/orgs/current/audit-log?action=member.invited&limit=200', { token: A.token })).data.events;
  assert.equal(invited.length, 4); assert.ok(invited.every(e => e.action === 'member.invited'));
  const byMember = (await api(`/orgs/current/audit-log?actor=${encodeURIComponent(memberSession.email)}`, { token: A.token })).data.events;
  assert.ok(byMember.length >= 1 && byMember.every(e => e.actor.email === memberSession.email));
  const byKey = (await api('/orgs/current/audit-log?actor=Office%20laptop', { token: A.token })).data.events;
  assert.ok(byKey.length >= 1 && byKey.every(e => e.actor.type === 'api_key'));
  const byId = (await api(`/orgs/current/audit-log?actor=${memberSession.user.id}`, { token: A.token })).data.events;
  assert.ok(byId.length >= 1 && byId.every(e => e.actor.userId === memberSession.user.id));
  assert.equal((await api('/orgs/current/audit-log?actor=%25', { token: A.token })).data.events.length, 0, 'a wildcard is only a character');
  const today = new Date().toISOString().slice(0, 10);
  assert.equal((await api(`/orgs/current/audit-log?from=${today}&to=${today}&limit=200`, { token: A.token })).data.events.length, Math.min(200, all.length + 0));
  assert.equal((await api('/orgs/current/audit-log?to=2020-01-01', { token: A.token })).data.events.length, 0);
  assert.equal((await api('/orgs/current/audit-log?from=2999-01-01', { token: A.token })).data.events.length, 0);
  for (const qs of ['?action=DROP%20TABLE', '?from=yesterday', '?before=x', '?to=14/11/2026']) {
    for (const path of ['/orgs/current/audit-log', '/orgs/current/audit-log/export.csv']) {
      const r = await api(`${path}${qs}`, { token: A.token });
      assert.equal(r.status, 400, `${path}${qs}`); assert.equal(r.data.code, 'BAD_FILTER');
    }
  }
});

test('CSV: the filtered range, one line an entry, and taking it out is itself recorded', async () => {
  const before = await rowsOf(A.org.id);
  const r = await api('/orgs/current/audit-log/export.csv', { token: A.token, raw: true });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^text\/csv/);
  assert.match(r.headers.get('content-disposition'), /^attachment; filename="audit-log-\d{4}-\d{2}-\d{2}\.csv"$/);
  const lines = r.text.replace(/^﻿/, '').trimEnd().split('\r\n');
  assert.equal(lines[0], 'When (UTC),Who,Kind of sign-in,Action,What happened,On,Name,Id,Details,IP address');
  assert.equal(lines.length - 1, before.length, 'more than one page, every entry');
  assert.ok(lines.some(l => l.includes('member.role_changed') && l.includes('from Member to Admin')));
  assert.ok(lines.some(l => l.includes('API key ""Office laptop""')));
  for (const value of Object.values(SECRETS)) assert.equal(r.text.includes(value), false);

  const filtered = await api('/orgs/current/audit-log/export.csv?action=api_key', { token: A.token, raw: true });
  const rowsCsv = filtered.text.trimEnd().split('\r\n').slice(1);
  assert.equal(rowsCsv.length, before.filter(x => x.action.startsWith('api_key.')).length);
  assert.ok(rowsCsv.every(l => l.includes(',api_key.')));

  const after = await rowsOf(A.org.id);
  const exports = after.filter(x => x.action === 'audit_log.exported');
  assert.equal(exports.length, 2);
  assert.equal(exports[0].details.rows, before.length);
  assert.equal(exports[0].actor_user_id, A.user.id);
});

test('append-only: the table refuses an update, and no route changes or deletes an entry', async () => {
  const [row] = await rowsOf(A.org.id);
  await assert.rejects(() => query(`UPDATE audit_events SET action = 'x.y' WHERE id = $1`, [row.id]), /append-only/);
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    for (const path of ['/orgs/current/audit-log', `/orgs/current/audit-log/${row.id}`]) {
      const r = await api(path, { method, token: A.token, body: method === 'DELETE' ? undefined : { action: 'x.y' } });
      assert.equal(r.status, 404, `${method} ${path}`);
    }
  }
  assert.equal((await rowsOf(A.org.id))[0].action, row.action);
});

test('the retention sweep: entries are kept while results are kept for ever, and a year at least once KEEP_RESULTS_DAYS is set', async () => {
  const old = (orgId, days) => query(
    `INSERT INTO audit_events (org_id, created_at, actor_type, action) VALUES ($1, NOW() - make_interval(days => $2), 'system', 'project.created') RETURNING id`, [orgId, days]).then(r => r.rows[0].id);
  const quiet = { log() {}, error() {} };
  const left = async (id) => (await query('SELECT 1 FROM audit_events WHERE id = $1', [id])).rows.length;
  const F = await freshOrg('sweep');
  const before = process.env.KEEP_RESULTS_DAYS;
  try {
    delete process.env.KEEP_RESULTS_DAYS;
    const ancient = await old(F.org.id, 4000);
    await sweepRetention({ log: quiet });
    assert.equal(await left(ancient), 1, 'results kept for ever: the log too');
    process.env.KEEP_RESULTS_DAYS = '30';
    const [past, recent] = [await old(F.org.id, 400), await old(F.org.id, 200)];
    const dry = await sweepRetention({ dryRun: true, log: quiet });
    assert.equal(dry.find(s => s.orgId === F.org.id)?.keep.auditLog, 365);
    await sweepRetention({ log: quiet });
    assert.equal(await left(past), 0, 'past a year');
    assert.equal(await left(recent), 1, 'inside the year (results 30 days, the log a year)');
  } finally { if (before === undefined) delete process.env.KEEP_RESULTS_DAYS; else process.env.KEEP_RESULTS_DAYS = before; }
});

