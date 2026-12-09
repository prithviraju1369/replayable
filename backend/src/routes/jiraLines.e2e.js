// The line on each story in Jira, end to end: the app in this process, the real database and a
// stand-in for Atlassian. What must never happen, one test each (the list is in
// services/jiraLinesService.js).
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { fakeJira, issue, SITE_A } from './jiraFake.js';
process.env.JIRA_CLIENT_ID = 'client-of-the-tests'; process.env.JIRA_CLIENT_SECRET = 'SECRET-OF-THE-APP';
const { app } = await import('../app.js');
const { query, closePool } = await import('../db/connection.js');
const { signJwt } = await import('../lib/tokens.js');
const { stepHashes } = await import('../lib/stepHash.js');
const jira = await import('../services/jiraService.js');
const lines = await import('../services/jiraLinesService.js');
const trace = await import('../services/traceabilityService.js');

const fake = await fakeJira(); jira.useServers({ auth: fake.url, api: fake.url });
const server = http.createServer(app); await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`, stamp = Date.now().toString(36), emails = [];
after(async () => {
  await fake.close(); await new Promise(r => server.close(r));
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]), ids = rows.map(r => r.id);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
  await query('DELETE FROM jira_points'); await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]); await query('DELETE FROM users WHERE id = ANY($1)', [ids]); await closePool();
});
beforeEach(async () => { await query('DELETE FROM jira_points'); fake.next = null; lines.MOST.writes = 50; jira.LIMITS.lines = 1_000; });
async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
let n = 0;
async function workspace(name) {
  const email = `e2e-jlines-${name}-${stamp}-${++n}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name: `Owner ${name}` } }); assert.equal(reg.status, 201, reg.text);
  const me = (await api('/auth/me', { token: reg.data.token })).data; 
  const projectId = (await api('/projects', { method: 'POST', token: reg.data.token, body: { name } })).data.project.id;
  const ci = (await api('/orgs/current/api-keys', { method: 'POST', token: reg.data.token, body: { name: 'ci', kind: 'ci' } })).data.token;
  return { token: reg.data.token, orgId: me.org.id, userId: me.user.id, projectId, ci, role: 'owner' };
}
async function person(ws, role = 'member') {
  const email = `e2e-jlines-p-${stamp}-${++n}@example.test`; emails.push(email);
  const { rows: [u] } = await query("INSERT INTO users (email, name, email_verified_at, access_status) VALUES ($1, 'Pat', NOW(), 'approved') RETURNING id", [email]);
  await query('INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, $3)', [ws.orgId, u.id, role]);
  return { userId: u.id, orgId: ws.orgId, projectId: ws.projectId, role, token: signJwt({ sub: u.id, org: ws.orgId, role, email }) };
}
async function connect(p, as) {
  const s = await api('/jira/start', { method: 'POST', token: p.token, body: {} }); assert.equal(s.status, 200, s.text);
  const r = await api('/jira/finish', { method: 'POST', token: p.token, body: { state: new URL(s.data.url).searchParams.get('state'), code: fake.code(as) } }); assert.equal(r.status, 200, r.text);
}
async function newTest(ws, title, stories) {
  const id = (await api('/sessions', { method: 'POST', token: ws.token, body: { projectId: ws.projectId, title, metadata: { url: 'https://shop.example.com/' } } })).data.session.id;
  const step = (sequence, actionType, value = null) => ({ sequence, actionType, url: 'https://shop.example.com/', locatorType: null, locatorValues: [], inputType: null, value, visualCheckData: null, capturedAt: 1700000000000 + sequence });
  await api(`/sessions/${id}/actions`, { method: 'PUT', token: ws.token, body: { actions: [step(1, 'navigate'), step(2, 'assert-text-visible', 'Paid')] } });
  await api(`/sessions/${id}/complete`, { method: 'PUT', token: ws.token, body: {} });
  const l = await api(`/sessions/${id}/links`, { method: 'PUT', token: ws.token, body: { stories } }); assert.equal(l.status, 200, l.text);
  return id;
}
// A finished run of the steps the test has now.
async function ran(ws, testId, status, { when = "NOW() - interval '1 hour'", engine = null } = {}) {
  const hash = (await stepHashes(query, ws.orgId, [testId])).get(testId);
  const grid = engine ? JSON.stringify({ provider: 'local', id: engine, engine, label: { firefox: 'Firefox', webkit: 'WebKit', chromium: 'Chromium' }[engine] }) : null;
  const { rows: [r] } = await query(`INSERT INTO runs (session_id, status, started_at, completed_at, steps_hash, grid) VALUES ($1, $2, ${when}, ${when}, $3, $4) RETURNING id`, [testId, status, hash, grid]);
  await query('INSERT INTO run_results (run_id, sequence, status, error_message, action_snapshot) VALUES ($1, 2, $2, $3, $4)',
    [r.id, status === 'failed' ? 'failed' : 'passed', status === 'failed' ? 'Text "Paid" was not visible' : null, JSON.stringify({ action_type: 'assert-text-visible', value: 'Paid' })]);
  return r.id;
}
const site = async (ws) => (await query('SELECT * FROM jira_sites WHERE org_id = $1', [ws.orgId])).rows[0];
const onJira = (key) => Object.values(fake.links[SITE_A.id]?.[key] || {});
const onJiraOf = onJira;
const titles = (key) => onJira(key).map(l => l.object.title);
const state = async (p) => (await api('/jira/lines', { token: p.token })).data.lines;
const turnOn = (p, spaces) => api('/jira/lines', { method: 'PUT', token: p.token, body: { spaces } });
// Runs a workspace's lines now, as a round would when it is due.
const runLines = async (ws) => { await query('UPDATE jira_sites SET lines_checked_at = NULL, lines_lock_until = NULL WHERE org_id = $1', [ws.orgId]); return lines.linesOf(ws.orgId); };

fake.people.ann = { sites: [SITE_A], issues: [issue('TT-1', 'Pay with a card'), issue('TT-2', 'See my orders'), issue('HR-1', 'Salaries'), issue('TT-30', 'Paying works', { type: 'Test' })], names: { TT: 'Team trial', HR: 'People' } };
fake.people.mover = { sites: [SITE_A], issues: [issue('SEC-3', 'Moved early', { movedFrom: ['TT-7'] }), issue('TT-8', 'Moved later')] };
fake.people.nolink = { sites: [SITE_A], issues: [1, 2, 3, 4, 5, 6].map(i => issue(`TT-${i}`, `n${i}`)), noLinking: true };
for (const [who, n] of [['refuser', 8], ['mover2', 4], ['renamer', 12]]) fake.people[who] = { sites: [SITE_A], issues: Array.from({ length: n }, (_, i) => issue(`TT-${i + 1}`, `${who} ${i + 1}`)) };
fake.people.pat = { sites: [SITE_A], issues: [issue('TT-1', 'Pay with a card'), issue('TT-2', 'See my orders'), issue('SEC-1', 'Secret')] };
const A = await workspace('alpha');
await connect(A, 'ann');
const pay = await newTest(A, 'Pay with a card (secret words of the test)', ['TT-1', 'SEC-1', 'TT-404']), orders = await newTest(A, 'See my orders', ['TT-2']), salaries = await newTest(A, 'Salaries', ['HR-1']);
await ran(A, pay, 'completed'); await ran(A, orders, 'completed'); await ran(A, salaries, 'completed');

test('only an owner or admin, connected, turns the lines on, for spaces Jira shows them', async () => {
  const member = await person(A), admin = await person(A, 'admin');
  assert.equal((await turnOn(member, ['TT'])).status, 403);
  // Also asked of the service itself, whoever calls it.
  await connect(member, 'ann'); await assert.rejects(lines.turnOn(A.orgId, member.userId, 'member', ['TT']), { code: 'JIRA_ADMIN_ONLY' }); await assert.rejects(lines.turnOff(A.orgId, member.userId, 'member'), { code: 'JIRA_ADMIN_ONLY' });
  for (const k of [A.ci]) assert.equal((await api('/jira/lines', { method: 'PUT', token: k, body: { spaces: ['TT'] } })).status, 403);
  const r = await turnOn(admin, ['TT']); assert.equal(r.status, 409); assert.equal(r.data.code, 'JIRA_NOT_CONNECTED');
  // Ann sees TT and HR; SEC is linked by somebody who sees it, Ann does not: she cannot choose it.
  const spaces = (await api('/jira/spaces', { token: A.token })).data.spaces;
  assert.deepEqual(spaces, [{ key: 'HR', name: 'People', stories: 1, testCases: 0, chosen: false }, { key: 'SEC', name: null, stories: 1, testCases: 0, chosen: false }, { key: 'TT', name: 'Team trial', stories: 3, testCases: 0, chosen: false }]);
  assert.equal((await api('/jira/spaces', { token: member.token })).status, 403);
  for (const bad of [['SEC'], ['XX'], [], ['tt'], 'TT', Array(21).fill('TT')]) { const x = await turnOn(A, bad); assert.equal(x.status, 400, JSON.stringify(bad)); assert.equal(x.data.code, 'JIRA_SPACES'); }
  assert.equal((await site(A)).lines_by, null, 'nothing was turned on by a refusal');
  const ok = await turnOn(A, ['TT']); assert.equal(ok.status, 200, ok.text);
  assert.deepEqual([ok.data.lines.on, ok.data.lines.spaces, ok.data.lines.by.you], [true, ['TT'], true]);
  const { rows } = await query("SELECT action FROM audit_events WHERE org_id = $1 AND action LIKE 'jira.lines%'", [A.orgId]); assert.deepEqual(rows.map(r => r.action), ['jira.lines_on']);
});

test('a line on each story of the chosen spaces, never elsewhere, in our words only, written again only when it changes', async () => {
  const before = await jira.connectionOf(A.orgId, A.userId), points = async (share) => (await query('SELECT COALESCE(SUM(points), 0)::int AS n FROM jira_points WHERE share = $1', [share])).rows[0].n;
  assert.equal(await runLines(A), 2, 'TT-1 and TT-2 were written; TT-404 is not in Jira, so nothing was tried there');
  assert.deepEqual(titles('TT-1'), ['Ready, its test case passed']); assert.deepEqual(titles('TT-2'), ['Ready, its test case passed']);
  assert.deepEqual(onJira('SEC-1'), [], 'a space nobody chose gets nothing'); assert.deepEqual(onJira('HR-1'), [], 'also one Jira would take');
  const line = onJira('TT-1')[0];
  assert.equal(line.by, 'ann'); assert.equal(line.relationship, 'tested by'); assert.match(line.object.url, /\/traceability\?story=TT-1$/);
  assert.ok(!JSON.stringify(fake.links).includes('secret words'), 'no test name goes to Jira');
  assert.equal(await points(A.userId), 0, 'the person it is written as keeps their own share');
  assert.equal(await points(jira.linesShare(A.orgId)), await points(A.orgId), 'the lines take from a share of their own inside the workspace\'s'); assert.ok(await points(A.orgId) >= 4, 'where the stories are, and the lines');
  // Nothing changed: nothing is written.
  const asked = fake.counts.api; assert.equal(await runLines(A), 0); assert.equal(fake.counts.api, asked);
  // A run fails: that story's line, and only it, changes.
  await ran(A, pay, 'failed', { when: 'NOW()' });
  assert.equal(await runLines(A), 1, 'only TT-1: TT-404 of the same test is looked for again, and not written');
  assert.deepEqual(titles('TT-1'), ['0 of 1 test case passed · 1 failed'], 'changed, not added'); assert.deepEqual(titles('TT-2'), ['Ready, its test case passed']);
  assert.equal((await jira.connectionOf(A.orgId, A.userId)).version, before.version);
});

test('what Jira does not take is said to admins and not asked again until it changes', async () => {
  await runLines(A);
  const s = await state(A); assert.deepEqual(s.notWritten.map(x => x.key), ['TT-404']); assert.match(s.notWritten[0].why, /does not show it under this key/);
  const asked = fake.counts.api; await runLines(A); assert.equal(fake.counts.api, asked, 'TT-404 is not asked again');
  await query("UPDATE jira_lines SET failed_at = NOW() - interval '25 hours' WHERE org_id = $1 AND story_key = 'TT-404'", [A.orgId]);
  await runLines(A); assert.equal(fake.counts.api, asked + 1, 'a day later it is looked for again');
  const member = await person(A); const m = await state(member);
  assert.deepEqual([m.on, m.spaces, m.by, m.notWritten], [true, ['TT'], undefined, undefined], 'a member sees that it is on, not whose or which keys');
  const ci = (await api('/jira/lines', { token: A.ci })).data.lines; assert.equal(ci.by, undefined);
});

test('a story no test is linked to any more says so once', async () => {
  assert.equal((await api(`/sessions/${orders}/links`, { method: 'PUT', token: A.token, body: { stories: [] } })).status, 200);
  assert.ok((await site(A)).lines_due_at, 'a change of links makes the lines due');
  await runLines(A);
  assert.deepEqual(titles('TT-2'), ['No tests are linked to this story any more']);
  const asked = fake.counts.api; await runLines(A); await runLines(A);
  assert.equal(fake.counts.api, asked, 'not written again');
  assert.ok(!/\d{4}-\d\d-\d\d/.test(JSON.stringify(fake.links)), 'no date in any line: nothing is written again because a day passed');
});

test('the lines stop when the person they are written as is gone, demoted or disconnected, and Settings says why', async () => {
  // Ended at Atlassian.
  fake.revoke('ann'); await query("UPDATE jira_connections SET access_expires_at = NOW() - interval '1 minute' WHERE org_id = $1 AND user_id = $2", [A.orgId, A.userId]);
  await ran(A, pay, 'completed', { when: 'NOW()' }); await runLines(A);
  let s = await state(A); assert.equal(s.stopped.code, 'JIRA_ENDED'); assert.match(s.stopped.words, /^Owner alpha's Jira connection has ended/);
  const member = await person(A); assert.deepEqual((await state(member)).stopped, { code: 'STOPPED', words: 'The lines stopped. An owner or admin sees why under Settings, Jira.' }, 'whose and why is for admins');
  // Connected again: they go on by themselves.
  await connect(A, 'ann'); assert.equal((await site(A)).lines_stopped, null);
  await runLines(A); assert.deepEqual(titles('TT-1'), ['Ready, its test case passed']);
  // Demoted.
  const admin = await person(A, 'admin'); await connect(admin, 'pat');
  assert.equal((await turnOn(admin, ['TT'])).status, 200); await query("UPDATE memberships SET role = 'member' WHERE org_id = $1 AND user_id = $2", [A.orgId, admin.userId]);
  const asked = fake.counts.api; await ran(A, pay, 'failed', { when: 'NOW()' }); await runLines(A);
  s = await state(A); assert.equal(s.stopped.code, 'NOT_ADMIN'); assert.equal(fake.counts.api, asked, 'nothing written as somebody who is no longer an admin');
  // Removed from the workspace: their connection goes with the membership.
  await query("UPDATE memberships SET role = 'admin' WHERE org_id = $1 AND user_id = $2", [A.orgId, admin.userId]);
  await query('UPDATE jira_sites SET lines_stopped = NULL WHERE org_id = $1', [A.orgId]);
  await query('DELETE FROM memberships WHERE org_id = $1 AND user_id = $2', [A.orgId, admin.userId]);
  await runLines(A); assert.equal((await state(A)).stopped.code, 'NOT_ADMIN'); assert.equal(fake.counts.api, asked);
  assert.equal((await turnOn(A, ['TT'])).status, 200, 'another admin turns them on as themselves');
  await runLines(A); assert.equal((await state(A)).stopped, null); assert.equal(onJira('TT-1')[0].by, 'ann');
});

test('turned off, each line says once that results are no longer sent, then nothing is written', async () => {
  const member = await person(A); assert.equal((await api('/jira/lines', { method: 'DELETE', token: member.token })).status, 403);
  const off = await api('/jira/lines', { method: 'DELETE', token: A.token }); assert.equal(off.status, 200, off.text); assert.equal(off.data.lines.closing, true);
  await runLines(A);
  for (const k of ['TT-1', 'TT-2']) assert.deepEqual(titles(k), ['Results are no longer sent here'], k);
  assert.equal((await site(A)).lines_by, null); assert.deepEqual((await state(A)).on, false);
  const asked = fake.counts.api; await ran(A, pay, 'completed', { when: 'NOW()' }); assert.equal(await lines.linesOf(A.orgId), 0); assert.equal(fake.counts.api, asked);
  // On again: the real lines come back.
  assert.equal((await turnOn(A, ['TT'])).status, 200); await runLines(A); assert.deepEqual(titles('TT-1'), ['Ready, its test case passed']);
});

test('a round takes only workspaces that are due, and at most a number of writes each', async () => {
  const B = await workspace('beta'); await connect(B, 'ann');
  const t = [], keys = ['TT-1', 'TT-2', 'HR-1']; for (const k of keys) { const id = await newTest(B, `b ${k}`, [k]); t.push(id); await ran(B, id, 'completed'); }
  assert.equal((await turnOn(B, ['TT', 'HR'])).status, 200);
  lines.MOST.writes = 2;
  assert.ok(await lines.round() >= 2); assert.equal((await site(B)).lines_due_at !== null, true, 'more to write: due again');
  // Not sooner than a minute after the last look.
  assert.equal(await lines.round(), 0);
  await query("UPDATE jira_sites SET lines_checked_at = NOW() - interval '2 minutes' WHERE org_id = $1", [B.orgId]);
  assert.equal(await lines.round(), 1); assert.equal((await site(B)).lines_due_at, null);
  // Two workspaces, one story: two lines, each its own.
  assert.equal(onJira('TT-1').length, 2);
  // Nothing new: not due. A run that finished since: due.
  await query("UPDATE jira_sites SET lines_checked_at = NOW() - interval '2 minutes' WHERE org_id = ANY($1)", [[A.orgId, B.orgId]]);
  const asked = fake.counts.api; assert.equal(await lines.round(), 0); assert.equal(fake.counts.api, asked);
  await query("UPDATE jira_sites SET lines_checked_at = NOW() - interval '2 minutes' WHERE org_id = ANY($1)", [[A.orgId, B.orgId]]);
  await ran(B, t[0], 'failed', { when: 'NOW()' });
  assert.equal(await lines.round(), 1); assert.match(titles('TT-1').find(x => x.includes('failed')) || '', /1 failed/);
});

test('a story moved in Jira out of the chosen spaces gets no line about tests; the line it took along says goodbye once', async () => {
  const W = await workspace('moves'); await connect(W, 'mover');
  const t7 = await newTest(W, 'seven', ['TT-7']), t8 = await newTest(W, 'eight', ['TT-8']); await ran(W, t7, 'completed'); await ran(W, t8, 'completed');
  assert.equal((await turnOn(W, ['TT'])).status, 200);
  await runLines(W);
  // TT-7 was moved to SEC before the first line: nothing goes to SEC.
  assert.deepEqual(Object.values(fake.links[SITE_A.id]?.['SEC-3'] || {}), []);
  assert.deepEqual(titles('TT-8'), ['Ready, its test case passed']);
  // TT-8 had a line, then was moved to SEC-4: the line went with it and says goodbye once; nothing about tests is written there.
  const it = fake.people.mover.issues.find(i => i.key === 'TT-8'); it.key = 'SEC-4'; it.movedFrom = ['TT-8']; it.fields.project = { key: 'SEC' };
  fake.links[SITE_A.id]['SEC-4'] = fake.links[SITE_A.id]['TT-8']; delete fake.links[SITE_A.id]['TT-8'];
  await ran(W, t8, 'failed', { when: 'NOW()' }); await runLines(W);
  assert.deepEqual(Object.values(fake.links[SITE_A.id]['SEC-4']).filter(l => l.by === 'mover').map(l => l.object.title), ['Results are no longer sent here']);
  const s = await state(W); assert.deepEqual(s.notWritten.map(x => x.key).sort(), ['TT-7', 'TT-8']); assert.ok(s.notWritten.every(x => /another key|not chosen|does not show/.test(x.why)));
  // And never again.
  const asked = fake.counts.api; await runLines(W); await runLines(W); assert.equal(fake.counts.api, asked);
});

test('Jira refusing every line costs at most a round\'s tries, and the workspace\'s searching goes on when the lines reach their share', async () => {
  const W = await workspace('refused'); await connect(W, 'nolink');
  for (let i = 1; i <= 6; i++) { const id = await newTest(W, `r${i}`, [`TT-${i}`]); await ran(W, id, 'completed'); }
  assert.equal((await turnOn(W, ['TT'])).status, 200);
  lines.MOST.writes = 5; const asked = fake.counts.api; await runLines(W);
  assert.ok(fake.counts.api - asked <= 1 + lines.MOST.forbiddenInARow, `${fake.counts.api - asked} calls`);
  assert.ok((await state(W)).notWritten.every(x => /link issues/.test(x.why)));
  // Its own share used up: the lines stop for the hour, a person still searches.
  fake.people.nolink.noLinking = false; await query("UPDATE jira_lines SET failed = NULL, tried = NULL WHERE org_id = $1", [W.orgId]);
  jira.LIMITS.lines = 1; await runLines(W);
  assert.equal((await site(W)).lines_stopped, 'JIRA_LIMIT'); assert.match((await state(W)).stopped.words, /next hour/);
  const r = await api('/jira/search', { method: 'POST', token: W.token, body: { q: 'card' } }); assert.equal(r.status, 200, r.text);
});

test('lines stop for a person whose access to Replayable was taken away', async () => {
  const W = await workspace('declined'); await connect(W, 'ann'); const id = await newTest(W, 'd', ['TT-1']); await ran(W, id, 'completed');
  assert.equal((await turnOn(W, ['TT'])).status, 200);
  await query("UPDATE users SET access_status = 'declined' WHERE id = $1", [W.userId]);
  const before = process.env.ACCESS_MODE; process.env.ACCESS_MODE = 'invite';
  try { const asked = fake.counts.api; await runLines(W); assert.equal(fake.counts.api, asked, 'nothing written as them'); }
  finally { if (before === undefined) delete process.env.ACCESS_MODE; else process.env.ACCESS_MODE = before; await query("UPDATE users SET access_status = 'approved' WHERE id = $1", [W.userId]); }
  assert.equal((await site(W)).lines_stopped, 'NO_ACCESS');
});

test('turned off while stopped, the page says the lines stay as they are; another admin with fewer spaces cannot change the others\' lines, and says so', async () => {
  const W = await workspace('narrow'); await connect(W, 'ann');
  for (const k of ['TT-1', 'HR-1']) { const id = await newTest(W, k, [k]); await ran(W, id, 'completed'); }
  assert.equal((await turnOn(W, ['HR', 'TT'])).status, 200); await runLines(W);
  const mine = (k) => onJiraOf(k).filter(l => l.globalId.includes(':story:') && Object.entries(fake.links[SITE_A.id][k]).some(([g, x]) => x === l && g === l.globalId)).length;
  assert.ok(mine('HR-1') >= 1);
  // Pat, an admin who does not see HR, takes the lines over with TT only: HR-1's line cannot be changed by Pat.
  const pat = await person(W, 'admin'); await connect(pat, 'pat'); assert.equal((await turnOn(pat, ['TT'])).status, 200);
  await runLines(W);
  const s = await state(W); assert.ok(s.notWritten.some(x => x.key === 'HR-1'), JSON.stringify(s.notWritten));
  await query("UPDATE jira_lines SET failed_at = NOW() - interval '2 days' WHERE org_id = $1 AND story_key = 'HR-1'", [W.orgId]);
  const asked = fake.counts.api; await runLines(W); assert.equal(fake.counts.api, asked, 'a goodbye Jira would not take is not tried again, not even days later');
  // Pat is demoted; the lines stop; turned off now, nothing can change them, and the page says so.
  await query("UPDATE memberships SET role = 'member' WHERE org_id = $1 AND user_id = $2", [W.orgId, pat.userId]); await runLines(W);
  assert.equal((await state(W)).stopped.code, 'NOT_ADMIN');
  const off = await api('/jira/lines', { method: 'DELETE', token: W.token }); assert.equal(off.status, 200);
  assert.deepEqual([off.data.lines.leftAsTheyAre, off.data.lines.on, off.data.lines.closing], [true, false, false]);
});

test('Settings changed while a round runs: the round does not undo it, and it is looked at again', async () => {
  const W = await workspace('race'); await connect(W, 'ann'); const id = await newTest(W, 'r', ['TT-1', 'HR-1']); await ran(W, id, 'completed');
  assert.equal((await turnOn(W, ['TT'])).status, 200);
  await query('UPDATE jira_sites SET lines_checked_at = NULL, lines_lock_until = NULL WHERE org_id = $1', [W.orgId]);
  fake.next = { wait: 400, status: 200, body: { issues: [] } };
  const round = lines.linesOf(W.orgId);
  await new Promise(r => setTimeout(r, 100));
  assert.equal((await turnOn(W, ['HR', 'TT'])).status, 200);
  await round;
  const x = await site(W); assert.deepEqual(x.lines_spaces, ['HR', 'TT']); assert.ok(x.lines_due_at, 'due again'); assert.equal(x.lines_checked_at, null, 'not counted as looked at'); assert.equal(x.lines_lock_until, null);
});

// Moves an issue in the stand-in as Jira does: a new key, the old one still answers, our lines go along.
const move = (who, from, to) => {
  const it = fake.people[who].issues.find(i => i.key === from); it.key = to; it.movedFrom = [...it.movedFrom, from]; it.fields.project = { key: to.split('-')[0] };
  const l = fake.links[SITE_A.id]; if (l?.[from]) { l[to] = { ...(l[to] || {}), ...l[from] }; delete l[from]; }
};
const linesOn = async (who, n, name) => {
  const W = await workspace(name); await connect(W, who); const ids = [];
  for (let i = 1; i <= n; i++) { const id = await newTest(W, `${name} ${i}`, [`TT-${i}`]); await ran(W, id, 'completed'); ids.push(id); }
  assert.equal((await turnOn(W, ['TT'])).status, 200); await runLines(W);
  return { W, ids };
};
const rounds = async (W, most = 6) => { for (let i = 0; i < most; i++) { await runLines(W); if (!(await site(W))?.lines_due_at) return i + 1; } return most; };

test('turning off goes on past goodbyes Jira refuses, until each line was tried, and says which stayed', async () => {
  const { W } = await linesOn('refuser', 8, 'refuser');
  fake.people.refuser.noLinkingIn = ['TT'];
  assert.equal((await api('/jira/lines', { method: 'DELETE', token: W.token })).status, 200);
  await runLines(W); assert.ok((await site(W)).lines_by, 'not done after the first refusals'); assert.ok((await site(W)).lines_due_at, 'and due again');
  await rounds(W);
  const { rows } = await query('SELECT COUNT(*) FILTER (WHERE failed IS NOT NULL)::int AS refused FROM jira_lines WHERE org_id = $1', [W.orgId]);
  assert.equal(rows[0].refused, 8, 'every goodbye was tried'); assert.equal((await site(W)).lines_by, null, 'then it is off');
  const s = await state(W); assert.equal(s.on, false); assert.equal(s.notWritten.length, 8, 'the page names the lines that stayed');
});

test('a moved story whose goodbye Jira refuses does not hold up the other stories', async () => {
  const { W, ids } = await linesOn('mover2', 4, 'mover2');
  for (const i of [1, 2, 3]) move('mover2', `TT-${i}`, `SEC-${i}`);
  fake.people.mover2.noLinkingIn = ['SEC'];
  await ran(W, ids[3], 'failed', { when: 'NOW()' });
  // Every test changed: each line about tests is due.
  for (const id of ids.slice(0, 3)) await ran(W, id, 'failed', { when: 'NOW()' });
  await rounds(W);
  assert.deepEqual(titles('TT-4').filter(t => t.includes('failed')), ['0 of 1 test case passed · 1 failed'], 'TT-4 is up to date');
  const asked = fake.counts.api; await runLines(W); await runLines(W); assert.equal(fake.counts.api, asked, 'the moved ones are not asked about every round');
  assert.ok((await state(W)).notWritten.filter(x => /another key|not chosen/.test(x.why)).length === 3);
});

test('many stories moved at once (a space renamed): each line says goodbye, also after the tenth', async () => {
  const { W, ids } = await linesOn('renamer', 12, 'renamer');
  for (let i = 1; i <= 12; i++) move('renamer', `TT-${i}`, `TEAM-${i}`);
  for (const id of ids) await ran(W, id, 'failed', { when: 'NOW()' });
  await rounds(W);
  for (let i = 1; i <= 12; i++) assert.deepEqual(Object.values(fake.links[SITE_A.id][`TEAM-${i}`]).filter(l => l.by === 'renamer').map(l => l.object.title), ['Results are no longer sent here'], `TEAM-${i}`);
});

test('a test case that is a Jira issue gets its own line: where it passed and where not; it opens its test', async () => {
  const W = await workspace('cases'); await connect(W, 'ann');
  const id = await newTest(W, 'Pay (secret name)', ['TT-1']);
  assert.equal((await api(`/sessions/${id}/links`, { method: 'PUT', token: W.token, body: { testCase: 'TT-30' } })).status, 200);
  await ran(W, id, 'completed', { engine: 'chromium' }); await ran(W, id, 'failed', { engine: 'firefox' });
  const sp = (await api('/jira/spaces', { token: W.token })).data.spaces; assert.deepEqual(sp.map(x => [x.key, x.stories, x.testCases]), [['TT', 1, 1]]);
  assert.equal((await turnOn(W, ['TT'])).status, 200); await runLines(W);
  const mine = (key, kind) => Object.values(fake.links[SITE_A.id]?.[key] || {}).filter(l => l.by === 'ann' && l.globalId.startsWith(`replayable:${kind}:`));
  const caseLine = mine('TT-30', 'case');
  assert.equal(caseLine.length, 1); assert.equal(caseLine[0].object.title, 'Failed: Firefox · Passed: Chromium'); assert.match(caseLine[0].object.url, new RegExp(`/sessions/${id}$`));
  assert.equal(mine('TT-30', 'story').length, 0, 'TT-30 is no story: no story line');
  assert.ok(!JSON.stringify(caseLine).includes('secret'));
  const s = await state(W); assert.deepEqual(s.writtenOn, { stories: 1, testCases: 1 });
  // Passed in Firefox too: the line changes, once.
  await ran(W, id, 'completed', { engine: 'firefox', when: 'NOW()' }); await runLines(W);
  assert.deepEqual(mine('TT-30', 'case').map(l => l.object.title), ['Passed: Chromium, Firefox']);
  const asked = fake.counts.api; await runLines(W); assert.equal(fake.counts.api, asked);
  // The test case taken off the test: its line says so once.
  assert.equal((await api(`/sessions/${id}/links`, { method: 'PUT', token: W.token, body: { testCase: null } })).status, 200); await runLines(W);
  assert.deepEqual(mine('TT-30', 'case').map(l => l.object.title), ['No tests are linked to this test case any more']);
});

test('when not every test could be looked at, no test case line is written or told goodbye', async () => {
  const W = await workspace('partial'); await connect(W, 'ann');
  const a = await newTest(W, 'a', ['TT-1']), b = await newTest(W, 'b', ['TT-2']);
  for (const id of [a, b]) { assert.equal((await api(`/sessions/${id}/links`, { method: 'PUT', token: W.token, body: { testCase: 'TT-30' } })).status, 200); await ran(W, id, 'completed'); }
  assert.equal((await turnOn(W, ['TT'])).status, 200); await runLines(W);
  const caseLine = () => Object.values(fake.links[SITE_A.id]['TT-30']).filter(l => l.by === 'ann' && l.globalId.startsWith('replayable:case:') && (l.object.url.endsWith(`/sessions/${a}`) || l.object.url.endsWith(`/sessions/${b}`))).map(l => l.object.title);
  assert.deepEqual(caseLine(), ['Passed: Chromium']);
  trace.LIMITS.tests = 1;
  try {
    // The one test still looked at ('a', first by name) fails: written from it alone, the line would say only that.
    await ran(W, a, 'failed', { when: 'NOW()' });
    const asked = fake.counts.api; await runLines(W);
    assert.deepEqual(caseLine(), ['Passed: Chromium'], 'the test case keeps its line: half of its tests would say something untrue');
    assert.ok(fake.counts.api >= asked);
  } finally { trace.LIMITS.tests = trace.MAX_TESTS; }
});

