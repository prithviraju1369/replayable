// Jira, end to end: the app in this process, the real database, and a stand-in for Atlassian.
// What must never happen, one test each (the list is in services/jiraService.js).
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { fakeJira, issue, SITE_A, SITE_B } from './jiraFake.js';
process.env.JIRA_CLIENT_ID = 'client-of-the-tests'; process.env.JIRA_CLIENT_SECRET = 'SECRET-OF-THE-APP';
const { app } = await import('../app.js');
const { query, closePool } = await import('../db/connection.js');
const { signJwt } = await import('../lib/tokens.js');
const jira = await import('../services/jiraService.js');

// Everything this process writes, to look for tokens in.
let written = ''; for (const s of [process.stdout, process.stderr]) { const w = s.write.bind(s); s.write = (c, ...r) => { written += String(c); return w(c, ...r); }; }
const fake = await fakeJira(); jira.useServers({ auth: fake.url, api: fake.url });
const server = http.createServer(app); await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`, stamp = Date.now().toString(36), emails = [];
after(async () => {
  await fake.close(); await new Promise(r => server.close(r));
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]), ids = rows.map(r => r.id);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
  await query('DELETE FROM jira_points'); await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]); await query('DELETE FROM users WHERE id = ANY($1)', [ids]); await closePool();
});
jira.TIMES.pause = 150;
beforeEach(async () => { await query('DELETE FROM jira_points'); Object.assign(fake, { next: null, refreshAnswer: null, refreshDelay: 0, tokenDelay: 0, sites: null, expiresIn: 3600 }); Object.assign(jira.TIMES, { answer: 10_000, lock: 1_000 }); });
const answers = [];
async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); answers.push(text); let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text, headers: res.headers };
}
let n = 0;
async function workspace(name) {
  const email = `e2e-jira-${name}-${stamp}-${++n}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name: 'Owner' } }); assert.equal(reg.status, 201, reg.text);
  const me = (await api('/auth/me', { token: reg.data.token })).data; 
  const key = async (kind) => (await api('/orgs/current/api-keys', { method: 'POST', token: reg.data.token, body: { name: kind, kind } })).data.token;
  return { token: reg.data.token, orgId: me.org.id, userId: me.user.id, org: await key('org'), ci: await key('ci'), worker: await key('worker') };
}
// Another person of a workspace.
async function person(ws, role = 'member') {
  const email = `e2e-jira-p-${stamp}-${++n}@example.test`; emails.push(email);
  const { rows: [u] } = await query("INSERT INTO users (email, name, email_verified_at, access_status) VALUES ($1, 'P', NOW(), 'approved') RETURNING id", [email]);
  await query('INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, $3)', [ws.orgId, u.id, role]);
  return { userId: u.id, orgId: ws.orgId, token: signJwt({ sub: u.id, org: ws.orgId, role, email }) };
}
const start = async (p) => { const r = await api('/jira/start', { method: 'POST', token: p.token, body: {} }); assert.equal(r.status, 200, r.text); return new URL(r.data.url).searchParams.get('state'); };
const finish = (p, state, body) => api('/jira/finish', { method: 'POST', token: p.token, body: { state, ...body } });
const connect = async (p, as) => { const r = await finish(p, await start(p), { code: fake.code(as) }); assert.equal(r.status, 200, r.text); return r.data; };
const search = (p, q) => api('/jira/search', { method: 'POST', token: p.token, body: { q } });
const points = async (share) => (await query('SELECT COALESCE(SUM(points), 0)::int AS n FROM jira_points WHERE share = $1', [share])).rows[0].n;
const pause = () => new Promise(r => setTimeout(r, 200));
const items = (p, keys) => api(`/jira/items?keys=${encodeURIComponent(keys)}`, { token: p.token });
const rows = async (p) => (await query('SELECT * FROM jira_connections WHERE org_id = $1 AND user_id = $2', [p.orgId, p.userId])).rows;
const age = (p) => query("UPDATE jira_connections SET access_expires_at = NOW() - interval '1 minute' WHERE org_id = $1 AND user_id = $2", [p.orgId, p.userId]);

fake.people.ann = { sites: [SITE_A], issues: [issue('TT-1', 'Pay with a card'), issue('TT-2', 'See my orders', { status: 'Done', done: true }), issue('HR-1', 'Salary of everybody')] };
fake.people.bob = { sites: [SITE_A], issues: [issue('TT-1', 'Pay with a card')] };
fake.people.eve = { sites: [SITE_B], issues: [issue('EV-1', 'Of another company')] };
fake.people.two = { sites: [SITE_A, SITE_B], issues: [issue('TT-1', 'Pay with a card')] };
const A = await workspace('alpha'), B = await workspace('beta');

test('a person connects, searches and sees what they can see in Jira', async () => {
  let s = (await api('/jira', { token: A.token })).data; assert.deepEqual([s.available, s.site, s.you.connected, s.canChooseSite], [true, null, false, true]);
  for (const r of [await search(A, 'card'), await search(A, 'c'), await items(A, 'TT-1')]) { assert.equal(r.status, 409); assert.equal(r.data.code, 'JIRA_NOT_CONNECTED'); }
  assert.deepEqual(await connect(A, 'ann'), { ok: true, connected: true, site: { url: SITE_A.url, name: SITE_A.name } });
  s = (await api('/jira', { token: A.token })).data; assert.equal(s.you.connected, true); assert.equal(s.site.name, 'alpha-trial');
  assert.deepEqual((await search(A, 'card')).data.items, [{ key: 'TT-1', title: 'Pay with a card', type: 'Story', status: 'To Do', done: false, url: 'https://alpha-trial.atlassian.net/browse/TT-1' }]);
  assert.deepEqual((await search(A, 'ord se')).data.items.map(i => i.key), ['TT-2']); assert.deepEqual((await search(A, 'tt-2')).data.items.map(i => i.key), ['TT-2']); assert.deepEqual((await search(A, 'tt-99')).data.items, []); assert.deepEqual((await search(A, 'x')).data.items, []);
  assert.deepEqual((await items(A, 'tt-1,TT-2,TT-404')).data.items.map(i => [i.key, i.found, i.done ?? null]), [['TT-1', true, false], ['TT-2', true, true], ['TT-404', false, null]]);
  const before = fake.counts.api; await items(A, 'TT-1,TT-2,TT-404'); assert.equal(fake.counts.api, before, 'what was just read is not read again');
  assert.equal((await search(A, 'card')).headers.get('cache-control'), 'no-store');
});

test('a sign-in is finished only by the person who started it, in that workspace, once and in time', async () => {
  const mate = await person(A), state = await start(A);
  const tokens = fake.counts.token;
  // Somebody else brings it back: a colleague, a stranger, the same person in another workspace, nobody's key.
  for (const p of [mate, B]) { const r = await finish(p, state, { code: fake.code('bob') }); assert.equal(r.status, 400); assert.equal(r.data.code, 'JIRA_STATE'); }
  await query('INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, $3)', [B.orgId, A.userId, 'owner']);
  const inB = { token: signJwt({ sub: A.userId, org: B.orgId, role: 'owner', email: emails[0] }) }; assert.equal((await finish(inB, state, { code: fake.code('bob') })).data.code, 'JIRA_OTHER_WORKSPACE'); await query('DELETE FROM memberships WHERE org_id = $1 AND user_id = $2', [B.orgId, A.userId]);
  for (const token of [A.org, A.ci, A.worker, process.env.RUNNER_KEY, process.env.QA_DASHBOARD_KEY, signJwt({ sub: A.userId, org: A.orgId, role: 'owner', email: emails[0], scope: 'agent-run' })]) for (const [m, path] of [['POST', 'start'], ['POST', 'finish'], ['POST', 'choose'], ['DELETE', 'connection'], ['DELETE', 'site'], ['POST', 'search'], ['GET', 'items?keys=TT-1']]) { const r = await api(`/jira/${path}`, { method: m, token, body: m === 'GET' ? undefined : { state, code: 'x', q: 'card' } }); assert.equal(r.status, 403, `${m} ${path} ${r.text}`); }
  assert.equal((await api('/jira/finish', { method: 'POST', body: { state, code: 'x' } })).status, 401);
  for (const bad of [undefined, '', null, 1, {}, ['x'], 'x'.repeat(300), state + 'x', state.toLowerCase()]) assert.equal((await finish(A, bad, { code: fake.code('ann') })).data.code, 'JIRA_STATE', JSON.stringify(bad));
  assert.equal(fake.counts.token, tokens, 'no code was exchanged for any of them'); assert.equal((await rows(mate)).length, 0);
  // None of that used it up; then it works, once.
  assert.equal((await finish(A, state, { code: fake.code('ann') })).status, 200); assert.equal((await finish(A, state, { code: fake.code('ann') })).data.code, 'JIRA_STATE');
  const twice = await start(A), both = await Promise.all([1, 2, 3, 4].map(() => finish(A, twice, { code: fake.code('ann') }))); assert.deepEqual(both.map(r => r.status).sort(), [200, 400, 400, 400]);
  const late = await start(A); await query("UPDATE jira_attempts SET expires_at = NOW() - interval '1 second' WHERE user_id = $1 AND used_at IS NULL", [A.userId]); assert.equal((await finish(A, late, { code: fake.code('ann') })).data.code, 'JIRA_STATE');
  const no = await start(A); assert.equal((await finish(A, no, { error: 'access_denied' })).data.code, 'JIRA_DENIED'); assert.equal((await finish(A, no, { code: fake.code('ann') })).data.code, 'JIRA_STATE');
  assert.equal((await finish(A, await start(A), { code: 'made up' })).data.code, 'JIRA_REFUSED'); assert.equal((await api('/jira', { token: A.token })).data.you.connected, true, 'what was there stays');
});

test('nobody sees a project through somebody else: each has their own connection, also what was just read', async () => {
  const bob = await person(A), none = await person(A); await connect(A, 'ann'); await connect(bob, 'bob');
  assert.deepEqual((await items(A, 'HR-1,TT-1')).data.items.map(i => [i.key, i.found]), [['HR-1', true], ['TT-1', true]]);
  assert.deepEqual((await items(bob, 'HR-1,TT-1')).data.items.map(i => [i.key, i.found, i.title ?? null]), [['HR-1', false, null], ['TT-1', true, 'Pay with a card']]); assert.deepEqual((await search(bob, 'salary')).data.items, []); assert.deepEqual((await search(bob, 'HR-1')).data.items, []);
  for (const r of [await items(none, 'HR-1'), await search(none, 'salary')]) { assert.equal(r.status, 409); assert.ok(!/Salary/.test(r.text)); }
  // Connecting as somebody else starts with nothing that was read before.
  await connect(A, 'bob'); assert.deepEqual((await items(A, 'HR-1')).data.items, [{ key: 'HR-1', found: false }]); await connect(A, 'ann');
  // Nothing read from Jira is in the database, and what a key may see says nothing about people.
  for (const t of ['jira_sites', 'jira_connections', 'jira_attempts', 'audit_events', 'sessions']) assert.ok(!/Salary|Pay with a card/.test(JSON.stringify((await query(`SELECT * FROM ${t}`)).rows)), t);
  for (const token of [A.org, A.ci]) { const r = await api('/jira', { token }); assert.equal(r.status, 200); assert.equal(r.data.you, null); assert.equal(r.data.canChooseSite, false); }
  assert.equal((await api('/jira', { token: A.worker })).status, 403);
});

test('a connection goes with the membership, whoever ends it, and does not come back with it', async () => {
  const p = await person(A); await connect(p, 'bob'); assert.equal((await rows(p)).length, 1);
  assert.equal((await api(`/orgs/current/members/${p.userId}`, { method: 'DELETE', token: A.token })).status, 200); assert.equal((await rows(p)).length, 0); assert.equal((await items(p, 'TT-1')).status, 401);
  await query('INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, $3)', [A.orgId, p.userId, 'member']); assert.equal((await items(p, 'TT-1')).data.code, 'JIRA_NOT_CONNECTED');
  // An attempt of theirs that was on its way ends as well.
  const state = await start(p); await query('DELETE FROM memberships WHERE org_id = $1 AND user_id = $2', [A.orgId, p.userId]); await query('INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, $3)', [A.orgId, p.userId, 'member']); assert.equal((await finish(p, state, { code: fake.code('bob') })).data.code, 'JIRA_STATE');
  await connect(p, 'bob'); assert.equal((await api('/jira/connection', { method: 'DELETE', token: p.token })).data.removed, true); assert.equal((await items(p, 'TT-1')).data.code, 'JIRA_NOT_CONNECTED'); assert.equal((await rows(A)).length, 1, 'another person\'s stays');
});

test('a token is in no answer, no log, no audit event, no export, and in the database only encrypted', async () => {
  await connect(A, 'ann'); await items(A, 'TT-1'); await age(A); await items(A, 'TT-2,HR-1'); fake.revoke('ann'); await age(A); await items(A, 'TT-77'); await connect(A, 'ann');
  const all = JSON.stringify(await Promise.all(['jira_sites', 'jira_connections', 'jira_attempts', 'audit_events', 'jobs'].map(t => query(`SELECT * FROM ${t}`).then(r => r.rows))));
  for (const [where, text] of [['answers', answers.join('\n')], ['log', written], ['database', all]]) assert.ok(!/ACCESS-[0-9a-f]|REFRESH-[0-9a-f]|SECRET-OF-THE-APP/.test(text), where);
  assert.equal((await query("SELECT COUNT(*)::int AS n FROM audit_events WHERE org_id = $1 AND action = 'jira.connected'", [A.orgId])).rows[0].n > 0, true);
});

test('a token is renewed once however many ask at the same time, and its end is said in words', async () => {
  await connect(A, 'ann'); await age(A); fake.refreshDelay = 150; let before = fake.counts.refresh;
  const all = await Promise.all(Array.from({ length: 8 }, (_, i) => items(A, `TT-${100 + i}`))); assert.deepEqual([...new Set(all.map(r => r.status))], [200], all.find(r => r.status !== 200)?.text); assert.equal(fake.counts.refresh - before, 1);
  // Atlassian does not answer: the connection stays. It refuses: it has ended, until connected again.
  await age(A); fake.refreshAnswer = 503; assert.equal((await items(A, 'TT-201')).data.code, 'JIRA_DOWN'); assert.equal((await api('/jira', { token: A.token })).data.you.connected, true); await pause(); fake.refreshAnswer = 429; assert.equal((await items(A, 'TT-201')).data.code, 'JIRA_DOWN'); fake.refreshAnswer = null; await pause(); assert.equal((await items(A, 'TT-201')).status, 200);
  // After a failed renewal Atlassian is left alone for a moment, however many ask.
  await age(A); fake.refreshAnswer = 503; let before2 = fake.counts.refresh; await Promise.all(Array.from({ length: 30 }, (_, i) => items(A, `TT-${300 + i}`))); assert.ok(fake.counts.refresh - before2 <= 2, String(fake.counts.refresh - before2)); fake.refreshAnswer = null; await pause();
  // Our own secret mistyped: nobody's connection ends by it, and all work again once it is right.
  const mates = await Promise.all([1, 2, 3].map(() => person(A))); for (const m of mates) await connect(m, 'bob'); for (const m of [A, ...mates]) await age(m);
  const secret = process.env.JIRA_CLIENT_SECRET; process.env.JIRA_CLIENT_SECRET = 'mistyped';
  try { for (const m of [A, ...mates]) assert.equal((await items(m, 'TT-501')).data.code, 'JIRA_DOWN', 'nothing kept: it has to renew'); } finally { process.env.JIRA_CLIENT_SECRET = secret; }
  await pause(); for (const m of [A, ...mates]) { const again = await items(m, 'TT-501'); assert.equal(again.status, 200, again.text); assert.equal((await rows(m))[0].ended_at, null); }
  for (const answer of [400, 404, 408, 425]) { fake.refreshAnswer = answer; await age(A); assert.equal((await items(A, `TT-${answer}`)).data.code, 'JIRA_DOWN', String(answer)); await pause(); } fake.refreshAnswer = null; assert.equal((await rows(A))[0].ended_at, null);
  // A token Atlassian says is good for less than a minute does not make a renewal at every look.
  fake.expiresIn = 30; await connect(A, 'ann'); before2 = fake.counts.refresh; for (let i = 0; i < 5; i++) assert.equal((await items(A, `TT-${400 + i}`)).status, 200); assert.equal(fake.counts.refresh, before2); fake.expiresIn = 3600; await connect(A, 'ann');
  // A token Jira refuses before its time is renewed once, not again and again.
  fake.expire('ann'); before = fake.counts.refresh; assert.equal((await items(A, 'TT-202')).status, 200); assert.equal(fake.counts.refresh - before, 1);
  fake.next = { status: 401, keep: true }; before = fake.counts.refresh; assert.equal((await items(A, 'TT-203')).data.code, 'JIRA_FORBIDDEN'); assert.equal(fake.counts.refresh - before, 1); fake.next = null; assert.equal((await items(A, 'TT-203')).status, 200, 'refused once is not ended');
  fake.revoke('ann'); await age(A); const r = await items(A, 'TT-204'); assert.equal(r.status, 409); assert.equal(r.data.code, 'JIRA_ENDED'); const s = (await api('/jira', { token: A.token })).data; assert.deepEqual([s.you.connected, s.you.ended], [false, true]); before = fake.counts.token; await items(A, 'TT-205'); assert.equal((await search(A, 'card')).data.code, 'JIRA_ENDED'); assert.equal(fake.counts.token, before, 'an ended one is not asked again'); await connect(A, 'ann'); assert.equal((await items(A, 'TT-204')).status, 200);
  // The lease ran out while Atlassian was slow, and another renewed meanwhile: the first one's refusal does not end it.
  await age(A); fake.refreshDelay = 300; const slow = items(A, 'TT-620'); await new Promise(x => setTimeout(x, 60)); await query('UPDATE jira_connections SET refreshing_until = NOW() - interval \'1 second\' WHERE org_id = $1 AND user_id = $2', [A.orgId, A.userId]); const quick = items(A, 'TT-621');
  const both = await Promise.all([slow, quick]); assert.deepEqual(both.map(x => x.status), [200, 200], both.map(x => x.text).join()); assert.equal((await rows(A))[0].ended_at, null); fake.refreshDelay = 0;
  // Disconnected, or connected anew, while a renewal is on its way: what comes back is nobody's.
  await age(A); fake.refreshDelay = 400; let late = items(A, 'TT-206'); await new Promise(x => setTimeout(x, 120)); await api('/jira/connection', { method: 'DELETE', token: A.token }); assert.equal((await late).data.code, 'JIRA_NOT_CONNECTED'); assert.equal((await rows(A)).length, 0);
  fake.refreshDelay = 0; await connect(A, 'ann'); assert.equal((await items(A, 'HR-1')).data.items[0].found, true); fake.next = { status: 200, body: { issues: [], issueErrors: [] }, wait: 400 }; late = items(A, 'HR-1,TT-610'); await new Promise(x => setTimeout(x, 120)); await connect(A, 'bob'); assert.deepEqual((await late).data.items.map(i => [i.key, i.found]), [['HR-1', false], ['TT-610', false]], 'what the other account saw is not in the answer'); await connect(A, 'ann');
  await age(A); fake.refreshDelay = 400; late = items(A, 'HR-1'); await new Promise(x => setTimeout(x, 120)); await connect(A, 'bob'); assert.deepEqual((await late).data.items, [{ key: 'HR-1', found: false }]); fake.refreshDelay = 0; assert.deepEqual((await items(A, 'HR-1')).data.items, [{ key: 'HR-1', found: false }]); await connect(A, 'ann');
});

test('no address from outside is called, no redirect followed, and a broken answer breaks nothing', async () => {
  const C = await workspace('gamma');
  for (const sites of [[], null, 'x', { id: SITE_A.id }, [{ ...SITE_A, id: '../../admin', scopes: ['x'] }], [{ ...SITE_A, url: 'http://169.254.169.254', scopes: (await import('../lib/jira.js')).NEEDED }], [{ ...SITE_A, scopes: ['read:issue:jira'] }]]) { fake.sites = sites === null ? 'null' : sites; const r = await finish(C, await start(C), { code: fake.code('ann') }); assert.equal(r.data.code, 'JIRA_NO_SITE', `${JSON.stringify(sites)} ${r.text}`); }
  fake.sites = null; assert.equal((await rows(C)).length, 0); await connect(C, 'ann');
  let other = 0; const elsewhere = http.createServer((q, s) => { other++; s.end('{}'); }); await new Promise(r => elsewhere.listen(0, '127.0.0.1', r)); const to = `http://127.0.0.1:${elsewhere.address().port}/x`;
  for (const status of [301, 302, 303, 307, 308]) { fake.next = { status, headers: { Location: to } }; assert.equal((await items(C, `TT-${status}`)).data.code, 'JIRA_DOWN'); } assert.equal(other, 0); elsewhere.close();
  for (const body of ['', 'null', '[]', '{"issues":5}', '<html>', '['.repeat(100000) + ']'.repeat(100000), '{"issues":{"__proto__":{"x":1}}}']) { fake.next = { status: 200, body }; const r = await items(C, `TT-${body.length % 97}`); assert.equal(r.data.code, 'JIRA_DOWN', body.slice(0, 20)); fake.next = { status: 200, body }; assert.equal((await search(C, 'card')).data.code, 'JIRA_DOWN'); }
  for (const body of ['{"issues":[null,1,{"key":5},{"key":"<b>"},{"key":"TT-2","fields":{"summary":{"toString":1},"status":[["x"]],"issuetype":"Bug"}}]}']) { fake.next = { status: 200, body }; const r = await items(C, 'TT-2,TT-3'); assert.equal(r.status, 200); assert.deepEqual(r.data.items, [{ key: 'TT-2', title: '', type: '', status: '', done: false, url: 'https://alpha-trial.atlassian.net/browse/TT-2', found: true }, { key: 'TT-3', found: false }]); assert.ok(!{}.x); }
  // A body that comes slowly is cut at the time limit, also when the collector runs meanwhile.
  const v8 = await import('v8'), vm = await import('vm'); v8.setFlagsFromString('--expose-gc'); const gc = vm.runInNewContext('gc');
  // However many questions a person asks and however many calls each makes, at most 4 reach Jira at a time.
  fake.most = 0; fake.next = { status: 200, body: { issues: [issue('TT-1', 'x')] }, wait: 100, keep: true };
  const fan = await Promise.all(Array.from({ length: 8 }, (_, n) => items(C, Array.from({ length: 12 }, (_, k) => `F${n}-${k + 1}`).join(',')))); fake.next = null;
  assert.deepEqual([...new Set(fan.map(x => x.status))], [200]); assert.ok(fake.most <= 4, `${fake.most} at a time`);
  // A call that never came back costs one question.
  await query('DELETE FROM jira_points'); jira.TIMES.answer = 300; fake.next = { trickle: 5_000 }; assert.equal((await items(C, 'TT-61,TT-62,TT-63')).data.code, 'JIRA_DOWN'); assert.equal(await points(C.orgId), 1);
  jira.TIMES.answer = 600; for (let i = 0; i < 3; i++) { fake.next = { trickle: 20_000 }; const t0 = Date.now(), r = items(C, `TT-${50 + i}`); await new Promise(x => setTimeout(x, 250)); gc(); const a = await r; assert.equal(a.data.code, 'JIRA_DOWN'); assert.ok(Date.now() - t0 < 2500, `${Date.now() - t0} ms`); } jira.TIMES.answer = 10_000;
  fake.next = { status: 200, body: JSON.stringify({ issues: [issue('TT-5', 'x'.repeat(3_100_000))] }) }; assert.equal((await items(C, 'TT-5')).data.code, 'JIRA_DOWN', 'a body over 3 MB is not read'); fake.next = { status: 200, body: JSON.stringify({ issues: [issue('TT-5', 'x'.repeat(2_000_000))] }) }; assert.equal((await items(C, 'TT-5')).data.items[0].found, true, 'one under it is'); fake.next = { status: 500, body: 'SECRET inside' }; const r = await items(C, 'TT-66'); assert.equal(r.data.code, 'JIRA_DOWN'); assert.ok(!/SECRET inside/.test(r.text)); fake.next = { status: 403 }; assert.equal((await items(C, 'TT-67')).data.code, 'JIRA_FORBIDDEN');
  // What is typed reaches Jira only as words or a key.
  for (const t of ['x" OR project = HR', 'TT-1" OR key = "HR-1', '\\', 'a"b\\"c']) await search(C, t);
  for (const a of fake.asked.filter(x => x.path.endsWith('/search/jql'))) assert.match(a.body.jql, /^(?:issuekey = "[A-Z][A-Z0-9_]*-\d+"|summary ~ "[\p{L}\p{N}]+\*"(?: AND summary ~ "[\p{L}\p{N}]+\*")* ORDER BY updated DESC)$/u);
  for (const a of fake.asked) assert.ok(a.path === '/oauth/token' || a.path === '/oauth/token/accessible-resources' || /^\/ex\/jira\/[0-9a-f-]{36}\/rest\/api\/3\/(issue\/bulkfetch|search\/jql)$/.test(a.path), a.path);
  fake.next = { status: 429, headers: { 'Retry-After': '1' } }; assert.equal((await items(C, 'TT-6')).data.code, 'JIRA_BUSY'); const asked = fake.counts.api; assert.equal((await items(C, 'TT-6')).data.code, 'JIRA_BUSY'); assert.equal(fake.counts.api, asked, 'a site that asked us to wait is left alone'); await new Promise(x => setTimeout(x, 1100)); assert.equal((await items(C, 'TT-6')).status, 200);
});

test('nobody uses up what Atlassian allows all: a person, a workspace and a site each have a share, and a call costs what Jira did', async () => {
  const P = await workspace('pi'), Q = await workspace('rho'); await connect(P, 'ann'); await connect(Q, 'ann');
  // What a call cost: 1 for the question and 1 for each issue that came back, not what it could have.
  await search(P, 'orders'); assert.equal(await points(P.orgId), 2); await items(P, Array.from({ length: 100 }, (_, n) => `ZZ-${n + 1}`).join(',')); assert.equal(await points(P.orgId), 3, 'keys that are none cost one question');
  for (const share of [P.userId, SITE_A.id, '00000000-0000-0000-0000-000000000000']) assert.ok(await points(share) >= 3, share);
  const hour = "date_trunc('hour', NOW())", set = (share, n) => query(`INSERT INTO jira_points (share, hour, points) VALUES ($1, ${hour}, $2) ON CONFLICT (share, hour) DO UPDATE SET points = $2`, [share, n]);
  // One person over many workspaces: their own share ends, not the others'.
  await set(Q.userId, jira.LIMITS.person - 5); let r = await search(Q, 'orders'); assert.equal(r.data.code, 'JIRA_LIMIT'); assert.match(r.data.error, /^You have asked Jira a lot/); const mate = await person(Q); await connect(mate, 'bob'); assert.equal((await search(mate, 'pay')).status, 200);
  await set(Q.orgId, jira.LIMITS.workspace); assert.match((await search(mate, 'pay')).data.error, /^This workspace has/); await set(Q.orgId, 0);
  await set(SITE_A.id, jira.LIMITS.site); assert.match((await search(mate, 'pay')).data.error, /^This Jira site was asked a lot/); await set(SITE_A.id, 0);
  await set('00000000-0000-0000-0000-000000000000', jira.LIMITS.everybody); r = await search(mate, 'pay'); assert.match(r.data.error, /for all its customers together/); assert.equal((await api('/projects', { token: Q.token })).status, 200, 'the rest of the product does not notice'); await set('00000000-0000-0000-0000-000000000000', 0);
  // Many at the same moment: no share is overrun, and what was refused is taken from none.
  await set(mate.userId, jira.LIMITS.person - 40); const before = await points(SITE_A.id), many = await Promise.all(Array.from({ length: 8 }, () => search(mate, 'pay'))), done = many.filter(x => x.status === 200).length;
  assert.ok(done >= 3 && done < 8, String(done)); assert.deepEqual([...new Set(many.filter(x => x.status !== 200).map(x => x.data.code))], ['JIRA_LIMIT']); assert.ok(await points(mate.userId) <= jira.LIMITS.person); assert.equal(await points(SITE_A.id) - before, done * 2, 'the refused cost nothing');
  // A row somebody holds stops Jira's part for a moment, and never the rest.
  jira.TIMES.lock = 3_000; const c = await (await import('../db/connection.js')).getPool().connect(); await c.query('BEGIN'); await c.query("SELECT * FROM jira_points WHERE share = '00000000-0000-0000-0000-000000000000' FOR UPDATE");
  try {
    const t0 = Date.now(), held = Promise.all(Array.from({ length: 30 }, () => search(mate, 'pay'))); await new Promise(x => setTimeout(x, 150)); const t1 = Date.now(), other = await api('/projects', { token: Q.token }); assert.equal(other.status, 200); assert.ok(Date.now() - t1 < 600, `the product waited ${Date.now() - t1} ms`);
    const codes = (await held).map(x => x.data.code); assert.ok(codes.includes('JIRA_DOWN') && codes.every(c => c === 'JIRA_DOWN' || c === 'JIRA_BUSY'), codes.join()); assert.ok(Date.now() - t0 < 40_000);
  } finally { await c.query('ROLLBACK'); c.release(); }
  assert.equal((await search(mate, 'pay')).status, 200);
  // One person's burst: they wait for their own questions, nobody else does.
  const other = await person(Q); await connect(other, 'bob'); await query('DELETE FROM jira_points');
  const burst = Promise.all(Array.from({ length: 300 }, () => search(mate, 'pay'))), theirs = await Promise.all(Array.from({ length: 8 }, (_, i) => search(other, i % 2 ? 'pay' : 'card')));
  assert.deepEqual([...new Set(theirs.map(x => x.status))], [200], theirs.find(x => x.status !== 200)?.text); const mine = await burst; assert.ok(mine.filter(x => x.status === 200).length >= 8); assert.ok(mine.filter(x => x.data.code === 'JIRA_BUSY').length > 200);
});

test('a moved issue is found under its new key, what Jira could not say is not called missing, and a large page is cheap', async () => {
  const M = await workspace('mu'); fake.people.mia = { sites: [SITE_A], issues: [issue('NEW-5', 'Moved here', { movedFrom: ['OLD-1'] }), issue('NEW-6', 'Moved too', { movedFrom: ['OLD-2'] }), issue('TT-1', 'Pay with a card', { links: Array.from({ length: 400 }, (_, n) => ({ type: { name: 'Test' }, outwardIssue: issue(`LK-${n + 1}`, 'x'.repeat(200)) })) }), ...Array.from({ length: 100 }, (_, n) => issue(`BIG-${n + 1}`, 'y'.repeat(250), { links: Array.from({ length: 200 }, (_, k) => ({ type: { name: 'Test' }, outwardIssue: issue(`LK-${k + 1}`, 'z'.repeat(250)) })) }))] }; await connect(M, 'mia');
  let asked = fake.counts.api; assert.deepEqual((await items(M, 'OLD-1')).data.items.map(i => [i.key, i.found, i.now, i.title]), [['OLD-1', true, 'NEW-5', 'Moved here']]); assert.equal(fake.counts.api - asked, 1, 'one moved issue: one question');
  assert.deepEqual((await items(M, 'OLD-2,TT-1,OLD-3,NEW-5')).data.items.map(i => [i.key, i.found, i.now ?? null]), [['OLD-2', true, 'NEW-6'], ['TT-1', true, null], ['OLD-3', false, null], ['NEW-5', true, null]]);
  assert.deepEqual((await items(M, 'OLD-1,NEW-5')).data.items.map(i => [i.key, i.found, i.now ?? null]), [['OLD-1', true, 'NEW-5'], ['NEW-5', true, null]], 'old and new key on one page');
  // The links of a test case cannot be read: the names stay.
  await items(M, 'TT-1,NEW-6'); for (const status of [403, 429, 500]) { fake.next = { status, headers: status === 429 ? { 'Retry-After': '1' } : {} }; const r = await api('/jira/items?keys=TT-1,NEW-6&links=TT-1', { token: M.token }); assert.equal(r.status, 200, `${status} ${r.text}`); assert.deepEqual(r.data.items.map(i => [i.key, i.found, 'linked' in i]), [['TT-1', true, false], ['NEW-6', true, false]]); await new Promise(x => setTimeout(x, status === 429 ? 1100 : 0)); }
  fake.next = { status: 200, body: { issues: [], issueErrors: [{ id: '10001', errorMessage: 'Retry later' }] } }; assert.deepEqual((await items(M, 'TT-77')).data.items, [{ key: 'TT-77', found: null }]); assert.deepEqual((await items(M, 'TT-77')).data.items, [{ key: 'TT-77', found: false }], 'and asked again');
  const big = await items(M, Array.from({ length: 100 }, (_, n) => `BIG-${n + 1}`).join(',')); assert.equal(big.status, 200); assert.equal(big.data.items.length, 100); assert.ok(!('linked' in big.data.items[0]));
  const one = await api('/jira/items?keys=TT-1,BIG-1&links=TT-1', { token: M.token }); assert.equal(one.data.items[0].linked.length, 5); assert.ok(!('linked' in one.data.items[1]));
  // Many keys over many looks: what is kept stays bounded, and every answer is whole.
  for (let n = 0; n < 70; n++) { const r = await items(M, Array.from({ length: 100 }, (_, k) => `Q${n}-${k + 1}`).join(',')); assert.equal(r.data.items.length, 100); } assert.ok(jira.keptNow() <= 5000, String(jira.keptNow()));
});

test('somebody demoted, removed or disconnected while Atlassian answers keeps nothing they may not', async () => {
  const H = await workspace('eta'), admin = await person(H, 'admin');
  fake.tokenDelay = 300; let s = await start(admin), late = finish(admin, s, { code: fake.code('ann') }); await new Promise(x => setTimeout(x, 100)); await query("UPDATE memberships SET role = 'member' WHERE org_id = $1 AND user_id = $2", [H.orgId, admin.userId]);
  assert.equal((await late).data.code, 'JIRA_ASK_ADMIN'); assert.equal((await api('/jira', { token: H.token })).data.site, null);
  await connect(H, 'ann'); const m = await person(H); s = await start(m); late = finish(m, s, { code: fake.code('bob') }); await new Promise(x => setTimeout(x, 100)); await query('DELETE FROM memberships WHERE org_id = $1 AND user_id = $2', [H.orgId, m.userId]);
  const r = await late; assert.ok([400, 403].includes(r.status), r.text); assert.ok(!/\d{5}|violat|constraint|relation/i.test(r.text), r.text); fake.tokenDelay = 0;
  // Several sites, and then not chosen: the tokens go with a Disconnect, and when the attempt is over.
  await connect(H, 'ann'); await api('/jira/site', { method: 'DELETE', token: H.token }); s = await start(H); assert.ok((await finish(H, s, { code: fake.code('two') })).data.choose);
  const waiting = async () => (await query('SELECT COUNT(*)::int AS n FROM jira_attempts WHERE org_id = $1 AND choose_enc IS NOT NULL', [H.orgId])).rows[0].n; assert.equal(await waiting(), 1);
  await api('/jira/connection', { method: 'DELETE', token: H.token }); assert.equal(await waiting(), 0); assert.equal((await api('/jira/choose', { method: 'POST', token: H.token, body: { state: s, siteId: SITE_A.id } })).data.code, 'JIRA_STATE');
  s = await start(H); await finish(H, s, { code: fake.code('two') }); await query("UPDATE jira_attempts SET expires_at = NOW() - interval '1 second' WHERE org_id = $1", [H.orgId]); await jira.sweep(); assert.equal(await waiting(), 0);
});

test('one site a workspace: an owner or admin chooses it, nobody else, and another one is refused', async () => {
  const D = await workspace('delta'), member = await person(D), admin = await person(D, 'admin'), viewer = await person(D, 'viewer');
  for (const p of [member, viewer]) { const r = await api('/jira/start', { method: 'POST', token: p.token, body: {} }); assert.equal(r.data.code, 'JIRA_ASK_ADMIN', r.text); }
  // Several sites: the person says which, once; nobody else does, and no other than those named.
  const state = await start(admin), r = await finish(admin, state, { code: fake.code('two') }); assert.deepEqual(r.data.choose.map(s => s.name), ['alpha-trial', 'beta-trial']); assert.equal((await rows(admin)).length, 0);
  const pick = (p, siteId, s = state) => api('/jira/choose', { method: 'POST', token: p.token, body: { state: s, siteId } });
  for (const p of [D, member, A]) assert.equal((await pick(p, SITE_A.id)).data.code, 'JIRA_STATE'); for (const bad of ['', 'x', null]) assert.equal((await pick(admin, SITE_A.id, bad)).data.code, 'JIRA_STATE');
  assert.equal((await pick(admin, SITE_A.id)).status, 200); assert.equal((await pick(admin, SITE_B.id)).data.code, 'JIRA_STATE'); assert.equal((await api('/jira', { token: D.token })).data.site.name, 'alpha-trial');
  const s2 = await start(admin); await query('DELETE FROM jira_sites WHERE org_id = $1', [D.orgId]); assert.ok((await finish(admin, s2, { code: fake.code('two') })).data.choose); assert.equal((await pick(admin, '00000000-0000-4000-8000-000000000000', s2)).data.code, 'JIRA_NO_SITE'); assert.equal((await pick(admin, SITE_A.id, s2)).data.code, 'JIRA_STATE', 'it was spent'); await connect(D, 'ann');
  // With the site there, members and viewers connect their own; one who reaches another site cannot.
  await connect(member, 'bob'); await connect(viewer, 'bob'); assert.equal((await items(viewer, 'TT-1')).status, 200); assert.deepEqual((await search(viewer, 'card')).data.items.map(i => i.key), ['TT-1'], 'a viewer searches too'); await connect(admin, 'two');
  const eve = await finish(member, await start(member), { code: fake.code('eve') }); assert.equal(eve.data.code, 'JIRA_OTHER_SITE'); assert.match(eve.data.error, /alpha-trial/); assert.ok(!/beta/.test(eve.text)); assert.equal((await items(member, 'TT-1')).status, 200);
  // Two admins choose different sites at the same moment: one site, and no deadlock.
  await query('DELETE FROM jira_sites WHERE org_id = $1', [D.orgId]); const [x, y] = [await start(D), await start(admin)]; const both = await Promise.all([finish(D, x, { code: fake.code('ann') }), finish(admin, y, { code: fake.code('eve') })]); assert.deepEqual(both.map(q => q.status).sort(), [200, 409], both.map(q => q.text).join()); assert.equal((await query('SELECT COUNT(*)::int AS n FROM jira_connections WHERE org_id = $1', [D.orgId])).rows[0].n, 1);
  for (const p of [member, viewer]) assert.equal((await api('/jira/site', { method: 'DELETE', token: p.token })).status, 403); assert.equal((await api('/jira/site', { method: 'DELETE', token: admin.token })).data.removed, true); assert.equal((await query('SELECT COUNT(*)::int AS n FROM jira_connections WHERE org_id = $1', [D.orgId])).rows[0].n, 0);
  // Somebody demoted while they were at Atlassian, or while they were choosing, chooses nothing any more.
  const s4 = await start(admin); assert.ok((await finish(admin, s4, { code: fake.code('two') })).data.choose); await query("UPDATE memberships SET role = 'member' WHERE org_id = $1 AND user_id = $2", [D.orgId, admin.userId]); assert.equal((await pick(admin, SITE_A.id, s4)).data.code, 'JIRA_ASK_ADMIN'); assert.equal((await api('/jira', { token: D.token })).data.site, null); await query("UPDATE memberships SET role = 'admin' WHERE org_id = $1 AND user_id = $2", [D.orgId, admin.userId]);
  const s3 = await start(admin); await query("UPDATE memberships SET role = 'member' WHERE org_id = $1 AND user_id = $2", [D.orgId, admin.userId]); assert.equal((await finish(admin, s3, { code: fake.code('ann') })).data.code, 'JIRA_ASK_ADMIN'); assert.equal((await api('/jira', { token: D.token })).data.site, null);
});

test('many people connect at the same moment, and none waits for another', async () => {
  const G = await workspace('zeta'); await connect(G, 'ann'); const people = await Promise.all(Array.from({ length: 12 }, () => person(G)));
  for (let round = 0; round < 4; round++) { const states = await Promise.all(people.map(start)), all = await Promise.all(people.map((p, i) => finish(p, states[i], { code: fake.code('bob') }))); assert.deepEqual([...new Set(all.map(r => r.status))], [200], all.find(r => r.status !== 200)?.text); }
  assert.equal((await query('SELECT COUNT(*)::int AS n FROM jira_connections WHERE org_id = $1', [G.orgId])).rows[0].n, 13);
  // What goes wrong inside is said as that, and not how.
  await query("UPDATE jira_connections SET access_enc = 'not what it was' WHERE org_id = $1 AND user_id = $2", [G.orgId, G.userId]); const r = await items(G, 'TT-1'); assert.equal(r.status, 500); assert.deepEqual(r.data, { ok: false, code: 'JIRA_FAILED', error: 'Something went wrong. Try again.' });
});

test('a site that is removed while somebody is at Atlassian ends their sign-in, or a workspace that is deleted, leaves nothing behind', async () => {
  const E = await workspace('epsilon'), m = await person(E); await connect(E, 'ann'); const state = await start(m); await api('/jira/site', { method: 'DELETE', token: E.token });
  assert.equal((await finish(m, state, { code: fake.code('bob') })).data.code, 'JIRA_STATE', 'a sign-in on its way ends with the site'); await connect(E, 'ann'); await connect(m, 'bob'); await start(E);
  await query('DELETE FROM organizations WHERE id = $1', [E.orgId]); for (const t of ['jira_sites', 'jira_connections', 'jira_attempts']) assert.equal((await query(`SELECT COUNT(*)::int AS n FROM ${t} WHERE org_id = $1`, [E.orgId])).rows[0].n, 0, t);
});

test('without the values of our Atlassian app there is no Jira', async () => {
  const id = process.env.JIRA_CLIENT_ID; process.env.JIRA_CLIENT_ID = '';
  try {
    assert.deepEqual((await api('/jira', { token: A.token })).data, { ok: true, available: false, site: null, you: null, canChooseSite: false });
    for (const [m, p, b] of [['POST', 'start', {}], ['POST', 'finish', { state: 'x', code: 'y' }], ['POST', 'search', { q: 'card' }], ['GET', 'items?keys=TT-909']]) assert.equal((await api(`/jira/${p}`, { method: m, token: A.token, body: b })).data.code, 'JIRA_OFF', p);
  } finally { process.env.JIRA_CLIENT_ID = id; }
  assert.throws(() => jira.useServers({ auth: 'https://evil.example', api: 'https://evil.example' })); const env = process.env.NODE_ENV; process.env.NODE_ENV = 'production'; try { assert.throws(() => jira.useServers({ auth: fake.url, api: fake.url })); } finally { if (env === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = env; }
});
