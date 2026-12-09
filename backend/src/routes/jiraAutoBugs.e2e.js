// Jira bugs for the failed tests of a batch whose starter asked for them, end to end: the app in this
// process, the real database and a stand-in for Atlassian. What must never happen, one test each
// (services/jiraAutoBugService.js).
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { fakeJira, issue, SITE_A } from './jiraFake.js';
process.env.JIRA_CLIENT_ID = 'client-of-the-tests'; process.env.JIRA_CLIENT_SECRET = 'SECRET-OF-THE-APP';
const { app } = await import('../app.js');
const { query, closePool } = await import('../db/connection.js');
const { signJwt } = await import('../lib/tokens.js');
const jira = await import('../services/jiraService.js');
const auto = await import('../services/jiraAutoBugService.js');

const fake = await fakeJira(); jira.useServers({ auth: fake.url, api: fake.url });
const server = http.createServer(app); await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`, stamp = Date.now().toString(36), emails = [];
after(async () => {
  await fake.close(); await new Promise(r => server.close(r));
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]), ids = rows.map(r => r.id);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
  await query('DELETE FROM jira_points'); await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]); await query('DELETE FROM users WHERE id = ANY($1)', [ids]); await closePool();
});
beforeEach(async () => { await query('DELETE FROM jira_points'); fake.next = null; auto.MOST.perHour = 20; auto.MOST.perBatch = 10; auto.MOST.perScheduleDay = 5; });
async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
let n = 0;
async function workspace(name) {
  const email = `e2e-jauto-${name}-${stamp}-${++n}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name: `Owner ${name}` } }); assert.equal(reg.status, 201, reg.text);
  const me = (await api('/auth/me', { token: reg.data.token })).data;
  const projectId = (await api('/projects', { method: 'POST', token: reg.data.token, body: { name } })).data.project.id;
  const ci = (await api('/orgs/current/api-keys', { method: 'POST', token: reg.data.token, body: { name: 'ci', kind: 'ci' } })).data.token;
  const env = (await api('/environments', { method: 'POST', token: reg.data.token, body: { name: `staging ${stamp}` } })).data.environment;
  return { token: reg.data.token, orgId: me.org.id, userId: me.user.id, projectId, ci, env };
}
async function person(ws, role = 'member') {
  const email = `e2e-jauto-p-${stamp}-${++n}@example.test`; emails.push(email);
  const { rows: [u] } = await query("INSERT INTO users (email, name, email_verified_at, access_status) VALUES ($1, 'Kim', NOW(), 'approved') RETURNING id", [email]);
  await query('INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, $3)', [ws.orgId, u.id, role]);
  return { userId: u.id, token: signJwt({ sub: u.id, org: ws.orgId, role, email }) };
}
async function connect(p, as) {
  const s = await api('/jira/start', { method: 'POST', token: p.token, body: {} }); assert.equal(s.status, 200, s.text);
  const r = await api('/jira/finish', { method: 'POST', token: p.token, body: { state: new URL(s.data.url).searchParams.get('state'), code: fake.code(as) } }); assert.equal(r.status, 200, r.text);
}
async function newTest(ws, title, links) {
  const id = (await api('/sessions', { method: 'POST', token: ws.token, body: { projectId: ws.projectId, title, metadata: { url: 'https://shop.example.com/' } } })).data.session.id;
  const step = (sequence, actionType, value = null) => ({ sequence, actionType, url: 'https://shop.example.com/', locatorType: null, locatorValues: [], inputType: null, value, visualCheckData: null, capturedAt: 1700000000000 + sequence });
  await api(`/sessions/${id}/actions`, { method: 'PUT', token: ws.token, body: { actions: [step(1, 'navigate'), step(2, 'fill', 'hunter2-password'), step(3, 'assert-text-visible', 'Paid')] } });
  await api(`/sessions/${id}/complete`, { method: 'PUT', token: ws.token, body: {} });
  if (links) assert.equal((await api(`/sessions/${id}/links`, { method: 'PUT', token: ws.token, body: links })).status, 200);
  return id;
}
// A finished run of a batch: `how` is the step that failed (2: the fill, 3: the check), or 'blocked', or
// 'passed'; on a site of its own test unless `site` says otherwise.
async function ran(testId, how, { by = 'batch', batch = null, site = `t${testId.slice(0, 8)}.example.com` } = {}) {
  const status = how === 'passed' ? 'completed' : 'failed';
  const { rows: [r] } = await query("INSERT INTO runs (session_id, status, triggered_by, batch_id, started_at, completed_at) VALUES ($1, $2, $3, $4, NOW(), NOW()) RETURNING id", [testId, status, by, batch]);
  const rows = [[1, 'passed', 'navigate', null, null], [2, how === 2 ? 'failed' : 'passed', 'fill', 'hunter2-password', how === 2 ? 'Element not found within 15000ms' : null], [3, how === 3 || how === 'blocked' ? 'failed' : how === 2 ? 'skipped' : 'passed', 'assert-text-visible', 'Paid', how === 3 ? 'Text "Paid, Jane Doe card 4111" was not visible' : how === 'blocked' ? 'The site blocked the automated browser' : null]];
  for (const [seq, st, type, value, err] of rows) await query('INSERT INTO run_results (run_id, sequence, status, error_message, page_url, visual_comparison, action_snapshot) VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [r.id, seq, st, err, `https://${site}/pay?session=abc`, how === 'blocked' && seq === 3 ? JSON.stringify({ blocked: { vendor: 'x' } }) : null, JSON.stringify({ action_type: type, value, locator_value_1: type === 'fill' ? '#password' : null })]);
  return r.id;
}
// A batch whose starter asked for bugs (or not: `ask` false), as `p`, in TT as Bug.
async function batchOf(ws, p = ws, { ask = true } = {}) {
  const { rows: [b] } = await query("INSERT INTO run_batches (org_id, tag, environment_name, status, jira_bugs) VALUES ($1, 'nightly', 'none', 'completed', $2) RETURNING id",
    [ws.orgId, ask ? JSON.stringify({ by: p.userId, space: 'TT', type: '10004', typeName: 'Bug' }) : null]);
  return b.id;
}
const markOf = async (runId) => (await query('SELECT autobug FROM runs WHERE id = $1', [runId])).rows[0].autobug;
const stoppedOf = async (batchId) => (await query('SELECT jira_bugs_stopped FROM run_batches WHERE id = $1', [batchId])).rows[0].jira_bugs_stopped;
const pause = () => new Promise(r => setTimeout(r, 15));

fake.people.ann = { sites: [SITE_A], issues: [issue('TT-1', 'Pay with a card'), issue('TT-30', 'Paying works', { type: 'Test' })] };
const A = await workspace('alpha'); await connect(A, 'ann');
const pay = await newTest(A, 'Pay (auto)', { stories: ['TT-1'], testCase: 'TT-30' });
await query("UPDATE sessions SET tags = ARRAY['paytag'] WHERE id = $1", [pay]);

test('asked for when the batch starts: by a person signed in, for a kind Jira lets them create', async () => {
  const start = (p, jiraBugs) => api('/runs/batch', { method: 'POST', token: p.token, body: { tag: 'paytag', environmentId: A.env.id, jiraBugs } });
  const ci = await start({ token: A.ci }, { space: 'TT', typeId: '10004' }); assert.equal(ci.status, 403, ci.text); assert.equal(ci.data.code, 'JIRA_BUGS_PERSON');
  const bad = await start(A, { space: 'TT', typeId: '99999' }); assert.equal(bad.status, 400); assert.equal(bad.data.code, 'JIRA_TYPE');
  const noSpace = await start(A, { space: 'not a space!', typeId: '10004' }); assert.equal(noSpace.status, 400); assert.equal(noSpace.data.code, 'JIRA_SPACE');
  const member = await person(A); const m = await start(member, { space: 'TT', typeId: '10004' }); assert.notEqual(m.status, 201, 'a person not connected to Jira cannot ask');
  const { rows: [{ n: before }] } = await query('SELECT count(*)::int AS n FROM run_batches WHERE org_id = $1', [A.orgId]);
  assert.equal(before, 0, 'nothing started by a refused ask');
  const ok = await start(A, { space: 'TT', typeId: '10004' }); assert.equal(ok.status, 201, ok.text);
  const { rows: [b] } = await query('SELECT jira_bugs FROM run_batches WHERE id = $1', [ok.data.batchId]);
  assert.deepEqual(b.jira_bugs, { by: A.userId, space: 'TT', type: '10004', typeName: 'Bug', picture: false });
  const plain = await start(A, undefined); assert.equal(plain.status, 201); assert.equal((await query('SELECT jira_bugs FROM run_batches WHERE id = $1', [plain.data.batchId])).rows[0].jira_bugs, null, 'not asked: none');
  const seen = (await api(`/runs/batch/${ok.data.batchId}`, { token: A.token })).data.batch.jira_bugs; assert.deepEqual(seen, { space: 'TT', kind: 'Bug', by: 'Owner alpha', picture: false, stopped: null });
  const { rows } = await query("SELECT action FROM audit_events WHERE org_id = $1 AND action = 'jira.batch_bugs'", [A.orgId]); assert.equal(rows.length, 1);
  // With the screenshot only when asked for in so many words.
  for (const [picture, kept] of [[true, true], ['yes', false], [1, false]]) {
    const p = await start(A, { space: 'TT', typeId: '10004', picture }); assert.equal(p.status, 201, p.text);
    assert.equal((await query('SELECT jira_bugs FROM run_batches WHERE id = $1', [p.data.batchId])).rows[0].jira_bugs.picture, kept, String(picture));
    await query("UPDATE runs SET autobug = 'TEST_SETUP' WHERE batch_id = $1", [p.data.batchId]);
  }
  // Its failed tests run again as a batch of their own: that one did not ask.
  await query("UPDATE runs SET status = 'failed', completed_at = NOW() WHERE batch_id = $1", [ok.data.batchId]); await query("UPDATE run_batches SET status = 'completed', completed_at = NOW() WHERE id = $1", [ok.data.batchId]);
  const again = await api(`/runs/batch/${ok.data.batchId}/rerun-failed`, { method: 'POST', token: A.token, body: {} }); assert.equal(again.status, 201, again.text);
  assert.equal((await query('SELECT jira_bugs FROM run_batches WHERE id = $1', [again.data.batchId])).rows[0].jira_bugs, null);
  await query("UPDATE runs SET autobug = 'TEST_SETUP' WHERE batch_id = ANY($1::uuid[])", [[ok.data.batchId, plain.data.batchId, again.data.batchId]]);
});

test('a failed test of a batch that asked gets a bug: as the person who asked, related to its story, noted on the test, nothing typed or answered in it', async () => {
  const b = await batchOf(A); const r = await ran(pay, 3, { batch: b }), before = fake.created.length;
  assert.equal(await auto.bugsOf(A.orgId), 1);
  const made = fake.created.slice(before); assert.equal(made.length, 1); assert.equal(made[0].by, 'ann');
  const words = JSON.stringify(made[0].body.fields);
  for (const secret of ['hunter2', 'Jane Doe', '4111']) assert.ok(!words.includes(secret), secret);
  assert.match(made[0].body.fields.summary, /^Pay \(auto\): /); assert.match(words, /Made by Replayable from a failed run/);
  assert.equal(await markOf(r), `MADE:${made[0].key}`);
  assert.ok(fake.issueLinks.some(l => l.inwardIssue.key === made[0].key && l.outwardIssue.key === 'TT-1'), 'related to its story');
  const links = (await api(`/sessions/${pay}/links`, { token: A.token })).data.links; assert.ok(links.bugs.some(b => b.key === made[0].key));
  assert.equal(await auto.bugsOf(A.orgId), 0, 'once');
  const page = (await api(`/runs/batch/${b}`, { token: A.token })).data; assert.equal(page.runs.find(x => x.id === r).jira_bug, `MADE:${made[0].key}`);
});

test('nobody asked: no bug, for a batch that did not ask or a run of no batch', async () => {
  const before = fake.created.length;
  const quiet = await ran(pay, 3, { batch: await batchOf(A, A, { ask: false }) }), single = await ran(pay, 3, { by: 'dashboard' }), sched = await ran(pay, 3, { by: 'schedule' });
  await auto.bugsOf(A.orgId);
  assert.equal(fake.created.length, before); for (const r of [quiet, single, sched]) assert.equal(await markOf(r), null);
});

const issueOf = (key) => fake.people.ann.issues.find(i => i.key === key);
const doneInJira = (key, done = true) => { issueOf(key).fields.status.statusCategory.key = done ? 'done' : 'indeterminate'; };

test('one bug for one failure in a batch; another failure its own; none for a run that did not really fail', async () => {
  const t = await newTest(A, 'Once (auto)', { stories: ['TT-1'] });
  const b = await batchOf(A), before = fake.created.length;
  const first = await ran(t, 3, { batch: b }); await pause();
  const same = await ran(t, 3, { batch: b }); await pause();
  const other = await ran(t, 2, { batch: b }), blocked = await ran(t, 'blocked', { batch: b }), passed = await ran(t, 'passed', { batch: b });
  assert.equal(await auto.bugsOf(A.orgId), 2);
  const key = (await markOf(first)).slice(5);
  assert.equal(await markOf(same), `DUPLICATE:${key}`); assert.match(await markOf(other), /^MADE:TT-\d+$/); assert.equal(await markOf(blocked), 'NOT_A_FAILURE'); assert.equal(await markOf(passed), null);
  assert.equal(fake.created.length, before + 2);
});

test('a later batch: no new bug while the earlier one for the same failure is open in Jira; done and failing again is a new bug', async () => {
  auto.MOST.perHour = 1000;
  const t = await newTest(A, 'Again (auto)');
  const r1 = await ran(t, 3, { batch: await batchOf(A) }); await auto.bugsOf(A.orgId); const key = (await markOf(r1)).slice(5);
  // The next batch fails the same way: Jira says the bug is open (in progress): that bug's, no new one.
  doneInJira(key, false);
  const r2 = await ran(t, 3, { batch: await batchOf(A) }), before = fake.created.length;
  await auto.bugsOf(A.orgId); assert.equal(await markOf(r2), `STILL_OPEN:${key}`); assert.equal(fake.created.length, before);
  // Another failure of the same test is not that bug's.
  const r3 = await ran(t, 2, { batch: await batchOf(A) }); await auto.bugsOf(A.orgId); assert.match(await markOf(r3), /^MADE:/);
  // Done in Jira, and failing the same way again: a regression, a new bug.
  doneInJira(key);
  const r4 = await ran(t, 3, { batch: await batchOf(A) }); await auto.bugsOf(A.orgId);
  const key4 = (await markOf(r4)).slice(5); assert.match(key4, /^TT-\d+$/); assert.notEqual(key4, key);
  // The newest bug of that failure is the one asked about: open, so the next failure is its.
  const r5 = await ran(t, 3, { batch: await batchOf(A) }); await auto.bugsOf(A.orgId); assert.equal(await markOf(r5), `STILL_OPEN:${key4}`);
  const page = (await api(`/runs/batch/${(await query('SELECT batch_id FROM runs WHERE id = $1', [r5])).rows[0].batch_id}`, { token: A.token })).data;
  assert.equal(page.runs.find(x => x.id === r5).jira_bug, `STILL_OPEN:${key4}`);
});

test('the earlier bug: one Jira does not show any more means a new one; an answer that cannot be read waits', async () => {
  auto.MOST.perHour = 1000;
  const t = await newTest(A, 'Gone (auto)');
  const r1 = await ran(t, 3, { batch: await batchOf(A) }); await auto.bugsOf(A.orgId); const key = (await markOf(r1)).slice(5);
  // Removed in Jira (or out of the person's sight): a new one they can see.
  const kept = fake.people.ann.issues; fake.people.ann.issues = kept.filter(i => i.key !== key);
  try { const r2 = await ran(t, 3, { batch: await batchOf(A) }), n = fake.created.length; await auto.bugsOf(A.orgId); assert.match(await markOf(r2), /^MADE:/); assert.equal(fake.created.length, n + 1, 'a new one'); }
  finally { fake.people.ann.issues = [...fake.people.ann.issues, ...kept.filter(i => i.key === key)]; }
  // Jira answers without a status: nothing made, the run waits for the next round.
  const t2 = await newTest(A, 'Unsure (auto)');
  const q1 = await ran(t2, 3, { batch: await batchOf(A) }); await auto.bugsOf(A.orgId); const k2 = (await markOf(q1)).slice(5);
  const status = issueOf(k2).fields.status; delete issueOf(k2).fields.status;
  const q2 = await ran(t2, 3, { batch: await batchOf(A) }), before = fake.created.length;
  try { await auto.bugsOf(A.orgId); assert.equal(await markOf(q2), null, 'waits'); assert.equal(fake.created.length, before); }
  finally { issueOf(k2).fields.status = status; }
  await auto.bugsOf(A.orgId); assert.equal(await markOf(q2), `STILL_OPEN:${k2}`);
});

test('a bug made by hand from a run counts as the earlier bug of its failure', async () => {
  auto.MOST.perHour = 1000;
  const t = await newTest(A, 'By hand (auto)');
  const hand = await ran(t, 3, { by: 'dashboard' });
  const made = await api('/jira/bugs', { method: 'POST', token: A.token, body: { formId: crypto.randomUUID(), sessionId: t, runId: hand, space: 'TT', typeId: '10004', title: 'Made by hand', text: 'Seen failing' } });
  assert.equal(made.status, 200, made.text);
  const r = await ran(t, 3, { batch: await batchOf(A) }); await auto.bugsOf(A.orgId); assert.equal(await markOf(r), `STILL_OPEN:${made.data.key}`);
});

test('many tests of a batch failing alike are one bug; at most so many from one batch', async () => {
  auto.MOST.perHour = 1000;
  const b = await batchOf(A);
  const x = await newTest(A, 'Down one (auto)'), y = await newTest(A, 'Down two (auto)');
  const rx = await ran(x, 3, { batch: b, site: 'down.example.com' }); await pause(); const ry = await ran(y, 3, { batch: b, site: 'down.example.com' });
  await auto.bugsOf(A.orgId);
  const key = (await markOf(rx)).slice(5); assert.equal(await markOf(ry), `SAME_AS:${key}`);
  // The same cause in another batch that asked, in a test with no bug of its own yet: its own bug.
  const rz = await ran(y, 3, { batch: await batchOf(A), site: 'down.example.com' }); await auto.bugsOf(A.orgId); assert.match(await markOf(rz), /^MADE:/);
  auto.MOST.perBatch = 2;
  const c = await batchOf(A), runs = [];
  for (const name of ['B1', 'B2', 'B3']) { runs.push(await ran(await newTest(A, `${name} (auto)`), 3, { batch: c })); await pause(); }
  await auto.bugsOf(A.orgId);
  assert.deepEqual((await Promise.all(runs.map(markOf))).map(m => m.split(':')[0]), ['MADE', 'MADE', 'BATCH_FULL']);
});

test('at most so many an hour; two rounds at once make each bug once', async () => {
  auto.MOST.perHour = (await query("SELECT count(*)::int AS n FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id WHERE p.org_id = $1 AND r.autobug LIKE 'MADE:%' AND r.autobug_at > NOW() - interval '1 hour'", [A.orgId])).rows[0].n + 1;
  const b = await batchOf(A), t2 = await newTest(A, 'Other (auto)', { stories: ['TT-1'] }), t3 = await newTest(A, 'Third (auto)');
  const a = await ran(t2, 3, { batch: b }), c = await ran(t3, 3, { batch: b }), before = fake.created.length;
  await Promise.all([auto.bugsOf(A.orgId), auto.bugsOf(A.orgId)]);
  assert.equal(fake.created.length, before + 1, 'one, then the hour is full'); assert.equal([await markOf(a), await markOf(c)].filter(x => x === null).length, 1, 'the other waits, unmarked');
  auto.MOST.perHour = 20; await auto.bugsOf(A.orgId); assert.equal(fake.created.length, before + 2);
});

test('it stops for that batch, and says why, when the person who asked cannot act any more; other batches go on', async () => {
  auto.MOST.perHour = 1000;
  const kim = await person(A, 'member'); await connect(kim, 'ann');
  const mine = await batchOf(A), kims = await batchOf(A, kim);
  fake.revoke('ann'); await query("UPDATE jira_connections SET access_expires_at = NOW() - interval '1 minute' WHERE org_id = $1 AND user_id = $2", [A.orgId, A.userId]);
  const t = await newTest(A, 'Fourth (auto)');
  const r1 = await ran(t, 3, { batch: mine }); await pause();
  await connect(kim, 'ann'); const r2 = await ran(t, 3, { batch: kims });
  await auto.bugsOf(A.orgId);
  assert.equal(await stoppedOf(mine), 'JIRA_ENDED'); assert.equal(await markOf(r1), null);
  assert.match(await markOf(r2), /^MADE:/, 'made as Kim'); assert.equal(await stoppedOf(kims), null);
  const page = (await api(`/runs/batch/${mine}`, { token: A.token })).data.batch.jira_bugs; assert.equal(page.stopped.code, 'JIRA_ENDED'); assert.match(page.stopped.words, /connect again/);
  await connect(A, 'ann');
  // A viewer now: nothing in their name.
  const v = await batchOf(A, kim); await query("UPDATE memberships SET role = 'viewer' WHERE org_id = $1 AND user_id = $2", [A.orgId, kim.userId]);
  const r3 = await ran(t, 2, { batch: v }), before = fake.created.length; await auto.bugsOf(A.orgId);
  assert.equal(fake.created.length, before); assert.equal(await stoppedOf(v), 'NOT_A_MEMBER');
  // Signed out everywhere since asking.
  const s = await batchOf(A); await query("UPDATE users SET sessions_valid_after = NOW() + interval '1 second' WHERE id = $1", [A.userId]);
  await ran(t, 2, { batch: s }); await auto.bugsOf(A.orgId); assert.equal(await stoppedOf(s), 'SIGNED_OUT');
  await query('UPDATE users SET sessions_valid_after = NULL WHERE id = $1', [A.userId]);
});

test('a run Jira refuses for its own reasons is noted and does not hold the others back', async () => {
  auto.MOST.perHour = 1000;
  const b = await batchOf(A), t1 = await newTest(A, 'Refused (auto)'), t2 = await newTest(A, 'Next (auto)');
  const first = await ran(t1, 3, { batch: b }); await pause(); const second = await ran(t2, 3, { batch: b });
  fake.refuseTitle = /^Refused \(auto\)/; const before = fake.created.length;
  try { await auto.bugsOf(A.orgId); } finally { fake.refuseTitle = null; }
  assert.equal(await markOf(first), 'NOT_MADE:JIRA_REFUSED'); assert.match(await markOf(second), /^MADE:/); assert.equal(fake.created.length, before + 1);
  assert.equal(await stoppedOf(b), null, 'the batch goes on');
});

test('somebody who knows a run id cannot take its bug form first', async () => {
  const t = await newTest(A, 'Taken (auto)'); const r = await ran(t, 3, { batch: await batchOf(A) });
  const h = (await import('crypto')).createHash('sha256').update(`autobug:${r}`).digest('hex');
  const plain = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
  const F = await workspace('other'); await query("INSERT INTO jira_bug_forms (form_id, org_id, user_id, space, state) VALUES ($1, $2, $3, 'TT', 'making')", [plain, F.orgId, F.userId]);
  await auto.bugsOf(A.orgId); assert.match(await markOf(r), /^MADE:/);
});

test('a run whose bug is on its way waits, and the others go on', async () => {
  auto.MOST.perHour = 1000;
  const b = await batchOf(A), t1 = await newTest(A, 'On its way (auto)'), t2 = await newTest(A, 'Behind it (auto)');
  const r1 = await ran(t1, 3, { batch: b }); await pause(); const r2 = await ran(t2, 3, { batch: b });
  await query("INSERT INTO jira_bug_forms (form_id, org_id, user_id, space, state) VALUES ($1, $2, $3, 'TT', 'making')", [auto.formOf(A.orgId, r1), A.orgId, A.userId]);
  await auto.bugsOf(A.orgId);
  assert.equal(await markOf(r1), null, 'waits'); assert.match(await markOf(r2), /^MADE:/);
  await query('DELETE FROM jira_bug_forms WHERE form_id = $1', [auto.formOf(A.orgId, r1)]);
  await auto.bugsOf(A.orgId); assert.match(await markOf(r1), /^MADE:/);
});

test('a round gives back only its own turn, and takes one left behind', async () => {
  const other = '00000000-0000-4000-8000-000000000001';
  await query("UPDATE jira_sites SET autobugs_round = $2, autobugs_round_until = NOW() + interval '5 minutes' WHERE org_id = $1", [A.orgId, other]);
  const t = await newTest(A, 'Turn (auto)'); const r = await ran(t, 3, { batch: await batchOf(A) });
  assert.equal(await auto.bugsOf(A.orgId), 0); assert.equal(await markOf(r), null);
  const { rows: [kept] } = await query('SELECT autobugs_round FROM jira_sites WHERE org_id = $1', [A.orgId]); assert.equal(kept.autobugs_round, other, 'not given back by a round that did not have it');
  await query("UPDATE jira_sites SET autobugs_round_until = NOW() - interval '1 second' WHERE org_id = $1", [A.orgId]);
  auto.MOST.perHour = 1000; await auto.round(); assert.match(await markOf(r), /^MADE:/);
  const { rows: [after] } = await query('SELECT autobugs_round, autobugs_checked_at FROM jira_sites WHERE org_id = $1', [A.orgId]); assert.equal(after.autobugs_round, null); assert.ok(after.autobugs_checked_at);
});

test('whatever goes wrong with one run is noted on it, and the others go on', async () => {
  auto.MOST.perHour = 1000;
  const b = await batchOf(A), t1 = await newTest(A, 'Breaks (auto)'), t2 = await newTest(A, 'After it (auto)');
  const r1 = await ran(t1, 3, { batch: b }); await pause(); const r2 = await ran(t2, 3, { batch: b });
  auto.each.run = (run, real) => (run.id === r1 ? Promise.reject(Object.assign(new Error('the database went away'), { code: 'ECONNRESET' })) : real(run));
  try { await auto.bugsOf(A.orgId); } finally { auto.each.run = null; }
  assert.equal(await markOf(r1), 'NOT_MADE:ERROR'); assert.match(await markOf(r2), /^MADE:/);
});

test('a round whose turn another took on its way stops before the next run, and leaves that turn alone', async () => {
  auto.MOST.perHour = 1000;
  const b = await batchOf(A), t1 = await newTest(A, 'Long round (auto)'), t2 = await newTest(A, 'Not this round (auto)');
  const r1 = await ran(t1, 3, { batch: b }); await pause(); const r2 = await ran(t2, 3, { batch: b });
  const other = '00000000-0000-4000-8000-000000000002';
  auto.each.run = async (run, real) => {
    const x = await real(run);
    if (run.id === r1) await query("UPDATE jira_sites SET autobugs_round = $2, autobugs_round_until = NOW() + interval '5 minutes' WHERE org_id = $1", [A.orgId, other]);
    return x;
  };
  try { await auto.bugsOf(A.orgId); } finally { auto.each.run = null; }
  assert.match(await markOf(r1), /^MADE:/); assert.equal(await markOf(r2), null, 'the turn is another round\'s now');
  const { rows: [kept] } = await query('SELECT autobugs_round FROM jira_sites WHERE org_id = $1', [A.orgId]); assert.equal(kept.autobugs_round, other);
  await query('UPDATE jira_sites SET autobugs_round = NULL, autobugs_round_until = NULL WHERE org_id = $1', [A.orgId]);
  await auto.bugsOf(A.orgId); assert.match(await markOf(r2), /^MADE:/);
});

test('the old workspace switch is gone', async () => {
  assert.equal((await api('/jira/autobugs', { token: A.token })).status, 404);
  assert.equal((await api('/jira/autobugs', { method: 'PUT', token: A.token, body: { space: 'TT', typeId: '10004' } })).status, 404);
});

// ── Scheduled tests ──────────────────────────────────────────────────────────
// A run a schedule started: the desktop app asks for it with the person's own sign-in, so its job names them.
async function scheduled(testId, how, p, { at = null } = {}) {
  const r = await ran(testId, how, { by: 'schedule' });
  await query("INSERT INTO jobs (org_id, run_id, payload, status, kind_required, requested_by) VALUES ($1, $2, '{}', 'completed', 'local', $3)", [A.orgId, r, p.userId]);
  if (at) await query('UPDATE runs SET completed_at = $2, started_at = $2 WHERE id = $1', [r, at]);
  return r;
}
const scheduleAsk = (p, testId, body = { space: 'TT', typeId: '10004', picture: false }) => api(`/jira/schedule-bugs/${testId}`, { method: 'PUT', token: p.token, body });

test('a scheduled test: asked by a person signed in, for a test of this workspace, a kind Jira lets them create; theirs alone', async () => {
  const t = await newTest(A, 'Sched ask', { stories: ['TT-1'] });
  assert.equal((await scheduleAsk({ token: A.ci }, t)).status, 403, 'not with a key');
  assert.equal((await scheduleAsk(A, t, { space: 'TT', typeId: '99999' })).data.code, 'JIRA_TYPE');
  const B = await workspace('beta'); await connect(B, 'ann');
  const theirs = await newTest(B, 'Theirs', { stories: ['TT-1'] });
  const other = await scheduleAsk(A, theirs); assert.equal(other.status, 404, other.text); assert.equal(other.data.code, 'JIRA_NO_TEST');
  assert.equal((await scheduleAsk(A, 'not-an-id')).status, 404);
  const ok = await scheduleAsk(A, t, { space: 'TT', typeId: '10004', picture: true }); assert.equal(ok.status, 200, ok.text);
  assert.deepEqual(ok.data.ask, { sessionId: t, space: 'TT', typeId: '10004', kind: 'Bug', picture: true, stopped: null });
  assert.deepEqual((await api('/jira/schedule-bugs', { token: A.token })).data.asks.map(a => a.sessionId), [t]);
  const member = await person(A); await connect(member, 'ann');
  assert.deepEqual((await api('/jira/schedule-bugs', { token: member.token })).data.asks, [], 'another person sees none of it');
  assert.equal((await api(`/jira/schedule-bugs/${t}`, { method: 'DELETE', token: member.token })).data.removed, false, 'nor ends it');
  const { rows } = await query("SELECT action FROM audit_events WHERE org_id = $1 AND action = 'jira.schedule_bugs'", [A.orgId]); assert.equal(rows.length, 1);
  assert.equal((await api(`/jira/schedule-bugs/${t}`, { method: 'DELETE', token: A.token })).data.removed, true);
  assert.deepEqual((await api('/jira/schedule-bugs', { token: A.token })).data.asks, []);
});

test('a failed scheduled run gets a bug only when the schedule of the person who asked started it, after they asked', async () => {
  auto.MOST.perHour = 1000; // the earlier tests of this file used this hour's
  const t = await newTest(A, 'Sched runs', { stories: ['TT-1'] });
  const before = await scheduled(t, 3, A, { at: new Date(Date.now() - 60_000).toISOString() });
  assert.equal((await scheduleAsk(A, t)).status, 200);
  const member = await person(A);
  const theirs = await scheduled(t, 3, member), byHand = await ran(t, 3, { by: 'desktop' });
  await query("INSERT INTO jobs (org_id, run_id, payload, status, kind_required, requested_by) VALUES ($1, $2, '{}', 'completed', 'local', $3)", [A.orgId, byHand, A.userId]);
  const mine = await scheduled(t, 3, A), made = fake.created.length;
  await auto.round();
  assert.equal(fake.created.length, made + 1); assert.equal(fake.created.at(-1).by, 'ann');
  assert.match(await markOf(mine), /^MADE:TT-/);
  for (const r of [before, theirs, byHand]) assert.equal(await markOf(r), null);
  await query('DELETE FROM schedule_jira_bugs WHERE session_id = $1', [t]);
});

test('a scheduled test failing again: none while its bug is open, a new one once done; at most so many a day', async () => {
  auto.MOST.perHour = 1000; // the earlier tests of this file used this hour's
  const t = await newTest(A, 'Sched again', { stories: ['TT-1'] });
  assert.equal((await scheduleAsk(A, t)).status, 200);
  const r1 = await scheduled(t, 3, A); await auto.bugsOf(A.orgId);
  const key = (await markOf(r1)).slice(5);
  const r2 = await scheduled(t, 3, A); await auto.bugsOf(A.orgId);
  assert.equal(await markOf(r2), `STILL_OPEN:${key}`);
  doneInJira(key);
  const r3 = await scheduled(t, 3, A); await auto.bugsOf(A.orgId);
  assert.match(await markOf(r3), /^MADE:/); assert.notEqual((await markOf(r3)).slice(5), key);
  auto.MOST.perScheduleDay = 2;
  const r4 = await scheduled(t, 2, A); await auto.bugsOf(A.orgId);
  assert.equal(await markOf(r4), 'SCHEDULE_FULL');
  await query('DELETE FROM schedule_jira_bugs WHERE session_id = $1', [t]);
});

test('a person who cannot act any more stops that test\'s bugs, says why, and asking again starts them', async () => {
  auto.MOST.perHour = 1000; // the earlier tests of this file used this hour's
  const t = await newTest(A, 'Sched stop', { stories: ['TT-1'] });
  const member = await person(A, 'admin'); await connect(member, 'ann');
  assert.equal((await scheduleAsk(member, t)).status, 200);
  await query("UPDATE memberships SET role = 'viewer' WHERE org_id = $1 AND user_id = $2", [A.orgId, member.userId]);
  const r = await scheduled(t, 3, member); await auto.bugsOf(A.orgId);
  assert.equal(await markOf(r), null);
  const seen = (await api('/jira/schedule-bugs', { token: member.token })).data.asks[0].stopped;
  assert.equal(seen.code, 'NOT_A_MEMBER'); assert.match(seen.words, /can no longer make changes/);
  await query("UPDATE memberships SET role = 'admin' WHERE org_id = $1 AND user_id = $2", [A.orgId, member.userId]);
  assert.equal((await scheduleAsk(member, t)).data.ask.stopped, null);
  // Asked again: from now on; the run before it stays as it was.
  const r2 = await scheduled(t, 3, member); await auto.bugsOf(A.orgId);
  assert.match(await markOf(r2), /^MADE:/); assert.equal(await markOf(r), null);
  await query('DELETE FROM schedule_jira_bugs WHERE session_id = $1', [t]);
});
