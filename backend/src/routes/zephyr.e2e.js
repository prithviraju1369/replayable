// Results to Zephyr, end to end: the app in this process, the real database and a stand-in for
// Zephyr's API. What must never happen, one test each (the list is in services/zephyrService.js).
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { fakeZephyr } from './zephyrFake.js';
const { app } = await import('../app.js');
const { query, closePool } = await import('../db/connection.js');
const { signJwt } = await import('../lib/tokens.js');
const zephyr = await import('../services/zephyrService.js');

const fake = await fakeZephyr(); zephyr.useServer(fake.url);
const server = http.createServer(app); await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`, stamp = Date.now().toString(36), emails = [], answers = [];
after(async () => {
  await fake.close(); await new Promise(r => server.close(r));
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]), ids = rows.map(r => r.id);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
  await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]); await query('DELETE FROM users WHERE id = ANY($1)', [ids]); await closePool();
});
beforeEach(() => { Object.assign(fake, { next: null, dieAfter: null, slow: 0, slowCycles: 0, failOnce: null }); zephyr.TIMES.answer = 10_000; });
async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); answers.push(text); let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
let n = 0;
async function workspace(name) {
  const email = `e2e-zephyr-${name}-${stamp}-${++n}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name: `Owner ${name}` } }); assert.equal(reg.status, 201, reg.text);
  const me = (await api('/auth/me', { token: reg.data.token })).data; 
  const projectId = (await api('/projects', { method: 'POST', token: reg.data.token, body: { name } })).data.project.id;
  const ci = (await api('/orgs/current/api-keys', { method: 'POST', token: reg.data.token, body: { name: 'ci', kind: 'ci' } })).data.token;
  return { token: reg.data.token, orgId: me.org.id, userId: me.user.id, projectId, ci };
}
async function person(ws, role = 'member') {
  const email = `e2e-zephyr-p-${stamp}-${++n}@example.test`; emails.push(email);
  const { rows: [u] } = await query("INSERT INTO users (email, name, email_verified_at, access_status) VALUES ($1, 'Kim', NOW(), 'approved') RETURNING id", [email]);
  await query('INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, $3)', [ws.orgId, u.id, role]);
  return { userId: u.id, token: signJwt({ sub: u.id, org: ws.orgId, role, email }) };
}
async function newTest(ws, title, testCase) {
  const id = (await api('/sessions', { method: 'POST', token: ws.token, body: { projectId: ws.projectId, title, metadata: { url: 'https://shop.example.com/' } } })).data.session.id;
  const step = (sequence, actionType, value = null) => ({ sequence, actionType, url: 'https://shop.example.com/', locatorType: null, locatorValues: [], inputType: null, value, visualCheckData: null, capturedAt: 1700000000000 + sequence });
  await api(`/sessions/${id}/actions`, { method: 'PUT', token: ws.token, body: { actions: [step(1, 'navigate'), step(2, 'assert-text-visible', 'Paid')] } });
  await api(`/sessions/${id}/complete`, { method: 'PUT', token: ws.token, body: {} });
  if (testCase) assert.equal((await api(`/sessions/${id}/links`, { method: 'PUT', token: ws.token, body: { testCase } })).status, 200);
  return id;
}
// A finished batch: [testId, outcome] each a run of it. outcome: passed | failed | blocked | nothing (checked nothing)
async function batch(ws, runs, { finished = "NOW()" } = {}) {
  const { rows: [b] } = await query(`INSERT INTO run_batches (tag, environment_name, status, org_id, completed_at) VALUES ('smoke', 'staging', 'completed', $1, ${finished}) RETURNING id`, [ws.orgId]);
  // Runs in the order given (by their ids), so that "the last one" is known.
  const prefix = b.id.slice(0, 24);
  for (const [i, [testId, outcome]] of runs.entries()) {
    const status = outcome === 'passed' || outcome === 'nothing' ? 'completed' : 'failed';
    const { rows: [r] } = await query("INSERT INTO runs (id, session_id, batch_id, status, started_at, completed_at) VALUES ($4::uuid, $1, $2, $3, NOW() - interval '42 seconds', NOW()) RETURNING id", [testId, b.id, status, `${prefix}${String(i).padStart(12, '0')}`]);
    await query('INSERT INTO run_results (run_id, sequence, status, error_message, visual_comparison, action_snapshot) VALUES ($1, 2, $2, $3, $4, $5)',
      [r.id, outcome === 'passed' ? 'passed' : outcome === 'nothing' ? 'passed' : 'failed', outcome === 'failed' || outcome === 'blocked' ? 'Text "Paid" was not visible' : null, outcome === 'blocked' ? JSON.stringify({ blocked: { vendor: 'x' } }) : null,
        JSON.stringify(outcome === 'nothing' ? { action_type: 'click', value: null } : { action_type: 'assert-text-visible', value: 'Paid' })]);
  }
  return b.id;
}
const connect = (p, region, token) => api('/zephyr', { method: 'PUT', token: p.token, body: { region, token } });

const KEY = 'zephyr-key-of-the-tests-0123456789abcdef', OTHER = 'zephyr-key-of-another-site-0123456789ab';
const fresh = () => ({ region: 'eu', projects: { TT: { statuses: ['Not Executed', 'In Progress', 'Pass', 'Fail', 'Blocked'], cases: ['TT-T1', 'TT-T2', 'TT-T3', 'TT-T4'] }, QA: { statuses: ['Pass', 'Fail'], cases: ['QA-T1'] }, SEC: { statuses: ['Pass', 'Fail'], cases: ['SEC-T1'] } } });
fake.keys[KEY] = fresh();
const A = await workspace('alpha');
const choose = (p, projects) => api('/zephyr/projects', { method: 'PUT', token: p.token, body: { projects } });
// Back to a known state: key A, projects TT and QA, nothing waiting.
async function ready() {
  fake.keys[KEY] = fresh(); assert.equal((await connect(A, 'eu', KEY)).status, 200); assert.equal((await choose(A, ['QA', 'TT'])).status, 200);
  await query("UPDATE run_batches SET zephyr = '{\"state\":\"sent\"}' WHERE org_id = $1 AND (zephyr IS NULL OR zephyr->>'state' = 'sending')", [A.orgId]);
}
const later = (b) => query(`UPDATE run_batches SET zephyr = jsonb_set(zephyr, '{at}', to_jsonb((NOW() - interval '1 hour')::text)) WHERE id = $1`, [b]);
const marks = async (b) => (await query('SELECT s.title, r.zephyr_execution FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.batch_id = $1 ORDER BY s.title, r.id', [b])).rows.map(r => [r.title, r.zephyr_execution]);

test('only an owner or admin connects Zephyr, with a key Zephyr takes in that region, and chooses the projects; the key is never said again', async () => {
  const member = await person(A);
  assert.equal((await connect(member, 'eu', KEY)).status, 403);
  assert.equal((await api('/zephyr', { method: 'PUT', token: A.ci, body: { region: 'eu', token: KEY } })).status, 403);
  for (const [region, token, code] of [['eu', 'too short', 'ZEPHYR_KEY'], ['eu', 'not-a-key-of-anybody-000000000000', 'ZEPHYR_KEY'], ['mars', KEY, 'ZEPHYR_REGION'], ['eu', `${KEY}\nX-Header: 1`, 'ZEPHYR_KEY']]) {
    const r = await connect(A, region, token); assert.equal(r.status, 400, `${region} ${r.text}`); assert.equal(r.data.code, code);
  }
  assert.equal((await query('SELECT count(*)::int AS n FROM zephyr_settings WHERE org_id = $1', [A.orgId])).rows[0].n, 0, 'nothing kept of a refusal');
  // One region not answering does not end the search; the key is still found where it belongs.
  fake.down = ['us'];
  try { const past = await connect(A, 'us', KEY); assert.equal(past.status, 200, past.text); assert.equal(past.data.zephyr.region, 'eu'); } finally { fake.down = null; }
  // Asked in the US, the key is Europe's: Replayable finds it there and keeps that region.
  const ok = await connect(A, 'us', KEY); assert.equal(ok.status, 200, ok.text); assert.deepEqual([ok.data.zephyr.region, ok.data.zephyr.on], ['eu', false], 'on only once projects are chosen');
  const { rows: [z] } = await query('SELECT token_enc FROM zephyr_settings WHERE org_id = $1', [A.orgId]); assert.ok(!z.token_enc.includes(KEY), 'kept encrypted');
  await newTest(A, 'linked', 'TT-T1');
  const list = await api('/zephyr/projects', { token: A.token }); assert.deepEqual(list.data.projects, [{ key: 'QA', testCases: 0, chosen: false }, { key: 'SEC', testCases: 0, chosen: false }, { key: 'TT', testCases: 1, chosen: false }]);
  assert.equal((await api('/zephyr/projects', { token: member.token })).status, 403);
  assert.equal((await choose(member, ['TT'])).status, 403);
  for (const bad of [['NOPE'], ['tt'], 'TT']) assert.equal((await choose(A, bad)).status, 400, JSON.stringify(bad));
  const c = await choose(A, ['TT', 'QA']); assert.equal(c.status, 200, c.text); assert.deepEqual([c.data.zephyr.on, c.data.zephyr.projects], [true, ['QA', 'TT']]);
  const ci = (await api('/zephyr', { token: A.ci })).data.zephyr; assert.deepEqual([ci.on, ci.region, ci.by], [true, 'eu', undefined]);
  assert.ok(!answers.some(a => a.includes(KEY)), 'the key is in no answer');
  const { rows } = await query("SELECT action FROM audit_events WHERE org_id = $1 AND action LIKE 'zephyr.%' ORDER BY created_at", [A.orgId]); assert.deepEqual(rows.map(r => r.action), ['zephyr.connected', 'zephyr.connected', 'zephyr.projects']);
});

test('a finished batch: one cycle per chosen project, one execution per test case, Pass only for what passed, the worst of several runs', async () => {
  await ready();
  const t1 = await newTest(A, 'one', 'TT-T1'), t1b = await newTest(A, 'one firefox', 'TT-T1'), t2 = await newTest(A, 'two', 'TT-T2'), t3 = await newTest(A, 'three', 'TT-T3'), t4 = await newTest(A, 'four', 'TT-T4');
  const plain = await newTest(A, 'no case'), jira = await newTest(A, 'jira case', 'TT-30'), sec = await newTest(A, 'secret', 'SEC-T1');
  const before = fake.executions.length, cyclesBefore = fake.cycles.length;
  // TT-T1 failed in one run and passed in the next: one execution, Fail (not the last one's Pass).
  const b = await batch(A, [[t1b, 'failed'], [t1, 'passed'], [t2, 'failed'], [t3, 'blocked'], [t4, 'nothing'], [plain, 'passed'], [jira, 'passed'], [sec, 'passed']]);
  assert.equal(await zephyr.sendBatch(A.orgId, b), 4);
  const made = fake.cycles.slice(cyclesBefore); assert.deepEqual(made.map(c => c.projectKey), ['TT']); assert.match(made[0].name, /^Replayable: smoke, \d{4}-\d\d-\d\d \d\d:\d\d UTC$/);
  const sent = fake.executions.slice(before), byCase = Object.fromEntries(sent.map(e => [e.testCaseKey, e]));
  assert.equal(sent.length, 4, 'one execution per test case');
  assert.deepEqual(Object.fromEntries(Object.entries(byCase).map(([k, e]) => [k, e.statusName])), { 'TT-T1': 'Fail', 'TT-T2': 'Fail', 'TT-T3': 'Blocked', 'TT-T4': 'Not Executed' });
  assert.match(byCase['TT-T1'].comment, /^Run by Replayable, 2 runs of this test case .*: 1 failed a check; 1 passed\. The worst counts here\. The batch: .*\/batches\//);
  assert.match(byCase['TT-T2'].comment, /^Run by Replayable: it failed a check\. The run: .*\/runs\/[0-9a-f-]{36}\/results$/);
  assert.ok(sent.every(e => e.testCycleKey === made[0].key && e.automated === true));
  assert.ok(!JSON.stringify([sent, made]).match(/no case|jira case|three|four|secret/), 'no test name goes to Zephyr');
  assert.deepEqual(await marks(b), [['four', 'SENT'], ['jira case', null], ['no case', null], ['one', 'SENT'], ['one firefox', 'SENT'], ['secret', 'NOT_CHOSEN'], ['three', 'SENT'], ['two', 'SENT']]);
  const again = fake.executions.length; assert.equal(await zephyr.sendBatch(A.orgId, b), 0); assert.equal(await zephyr.round(), 0); assert.equal(fake.executions.length, again, 'sent once');
});

test('a status the project lacks is not guessed; a project Zephyr does not know gets nothing, for good', async () => {
  await ready();
  const q1 = await newTest(A, 'qa one', 'QA-T1'), x = await newTest(A, 'unknown', 'XX-T9'), q2 = await newTest(A, 'qa blocked', 'QA-T2');
  fake.keys[KEY].projects.QA.cases.push('QA-T2');
  await query("UPDATE zephyr_settings SET projects = '{QA,TT,XX}' WHERE org_id = $1", [A.orgId]);
  const b = await batch(A, [[q1, 'passed'], [q2, 'blocked'], [x, 'passed']]);
  const before = fake.executions.length; assert.equal(await zephyr.sendBatch(A.orgId, b), 1);
  assert.deepEqual(fake.executions.slice(before).map(e => [e.testCaseKey, e.statusName]), [['QA-T1', 'Pass']]);
  assert.deepEqual(await marks(b), [['qa blocked', 'NO_STATUS'], ['qa one', 'SENT'], ['unknown', 'NO_PROJECT']]);
});

test('a passing error is tried again later, not lost; an answer that never came is looked for before it is sent again', async () => {
  await ready();
  const t1 = await newTest(A, 'flaky one', 'TT-T1'), t2 = await newTest(A, 'flaky two', 'TT-T2');
  // A 503 on the statuses: nothing marked, the batch waits.
  fake.failOnce = { path: '/statuses', status: 503 };
  const b = await batch(A, [[t1, 'passed'], [t2, 'failed']]), before = fake.executions.length;
  assert.equal(await zephyr.sendBatch(A.orgId, b), 0); assert.deepEqual(await marks(b), [['flaky one', null], ['flaky two', null]]);
  assert.equal(await zephyr.round(), 0, 'not before ten minutes');
  await later(b); assert.equal(await zephyr.round(), 2); assert.equal(fake.executions.length, before + 2);
  // No answer in time for the cycle: Zephyr made it all the same; it is found by its name, not made twice.
  zephyr.TIMES.answer = 300; fake.slowCycles = 600;
  const c = await batch(A, [[t1, 'passed'], [t2, 'passed']]), cyclesBefore = fake.cycles.length, at = fake.executions.length;
  await zephyr.sendBatch(A.orgId, c); await new Promise(r => setTimeout(r, 800));
  zephyr.TIMES.answer = 10_000; fake.slowCycles = 0;
  await later(c); await zephyr.round();
  assert.equal(fake.cycles.length, cyclesBefore + 1, 'one cycle, found by its name');
  assert.deepEqual(fake.executions.slice(at).map(e => e.testCaseKey).sort(), ['TT-T1', 'TT-T2']);
  // No answer in time for the executions: Zephyr made them; they are found, not sent again.
  zephyr.TIMES.answer = 300; fake.slow = 600;
  const d = await batch(A, [[t1, 'passed'], [t2, 'passed']]), at2 = fake.executions.length;
  await zephyr.sendBatch(A.orgId, d); await new Promise(r => setTimeout(r, 1500));
  assert.deepEqual(await marks(d), [['flaky one', 'UNSURE'], ['flaky two', 'UNSURE']]);
  zephyr.TIMES.answer = 10_000; fake.slow = 0;
  await later(d); await zephyr.round();
  assert.deepEqual(fake.executions.slice(at2).map(e => e.testCaseKey).sort(), ['TT-T1', 'TT-T2'], 'each once');
  assert.deepEqual(await marks(d), [['flaky one', 'SENT'], ['flaky two', 'SENT']]);
});

test('a key Zephyr stops taking stops the sending and says so; a key of another site gets cycles of its own', async () => {
  await ready();
  const t1 = await newTest(A, 'again one', 'TT-T1'), t2 = await newTest(A, 'again two', 'TT-T2');
  fake.dieAfter = fake.executions.length + 1;
  const b = await batch(A, [[t1, 'passed'], [t2, 'passed']]), before = fake.executions.length;
  await zephyr.sendBatch(A.orgId, b); assert.equal(fake.executions.length, before + 1);
  const s = (await api('/zephyr', { token: A.token })).data.zephyr; assert.equal(s.on, false); assert.equal(s.stopped.code, 'ZEPHYR_KEY');
  // Another site's key: TT there is another TT. Its cycle is made anew, and only what was not sent goes.
  fake.dieAfter = null; fake.keys[OTHER] = { region: 'eu', projects: { TT: { statuses: ['Pass', 'Fail'], cases: ['TT-T1', 'TT-T2'] } } };
  const cycles = fake.cycles.length; assert.equal((await connect(A, 'eu', OTHER)).status, 200);
  await later(b); assert.equal(await zephyr.round(), 1);
  assert.equal(fake.cycles.length, cycles + 1, 'a cycle of the new key'); assert.equal(fake.executions.at(-1).testCycleKey, fake.cycles.at(-1).key);
  assert.equal(fake.executions.length, before + 2);
});

test('a key that is dead before the batch stops the sending at its first call', async () => {
  await ready();
  const t = await newTest(A, 'dead first', 'TT-T1'); const b = await batch(A, [[t, 'passed']]);
  delete fake.keys[KEY]; const before = fake.executions.length;
  assert.equal(await zephyr.round(), 0); assert.equal(fake.executions.length, before);
  assert.equal((await api('/zephyr', { token: A.token })).data.zephyr.stopped.code, 'ZEPHYR_KEY');
  assert.deepEqual(await marks(b), [['dead first', null]], 'nothing marked: it is sent with the next key');
});

test('two sends of one batch at once: each test case once', async () => {
  await ready();
  const runs = []; for (let i = 1; i <= 3; i++) runs.push([await newTest(A, `twice ${i}`, `TT-T${i}`), 'passed']);
  const b = await batch(A, runs), before = fake.executions.length;
  fake.slow = 150;
  await Promise.all([zephyr.sendBatch(A.orgId, b), zephyr.sendBatch(A.orgId, b)]);
  assert.equal(fake.executions.length, before + 3);
});

test('nothing from before Zephyr was connected, nothing of another workspace, nothing where no project is chosen', async () => {
  await ready();
  const t1 = await newTest(A, 'old', 'TT-T1'); const old = await batch(A, [[t1, 'passed']], { finished: "(SELECT created_at - interval '1 minute' FROM zephyr_settings WHERE org_id = '" + A.orgId + "')" });
  const B = await workspace('beta'); const tb = await newTest(B, 'theirs', 'TT-T1'); const theirs = await batch(B, [[tb, 'passed']]);
  const before = fake.executions.length; await zephyr.round();
  assert.equal(fake.executions.length, before);
  const { rows } = await query('SELECT id, zephyr FROM run_batches WHERE id = ANY($1)', [[old, theirs]]); assert.ok(rows.every(r => r.zephyr === null));
  await query("UPDATE zephyr_settings SET projects = '{}' WHERE org_id = $1", [A.orgId]);
  const t2 = await newTest(A, 'unchosen', 'TT-T2'); const u = await batch(A, [[t2, 'passed']]); assert.equal(await zephyr.sendBatch(A.orgId, u), 0);
  assert.deepEqual(await marks(u), [['unchosen', null]], 'nothing chosen: nothing taken, nothing marked');
  assert.equal((await api('/zephyr', { token: A.token })).data.zephyr.on, false);
});

test('disconnecting stops it; only an owner or admin may', async () => {
  await ready();
  const member = await person(A); assert.equal((await api('/zephyr', { method: 'DELETE', token: member.token })).status, 403);
  const r = await api('/zephyr', { method: 'DELETE', token: A.token }); assert.equal(r.status, 200); assert.equal(r.data.removed, true);
  assert.equal((await api('/zephyr', { token: A.token })).data.zephyr.on, false);
  const t = await newTest(A, 'after', 'TT-T1'); const b = await batch(A, [[t, 'passed']]); assert.equal(await zephyr.sendBatch(A.orgId, b), 0);
});

// A finished single run (no batch).
async function single(testId, outcome) {
  const status = outcome === 'passed' ? 'completed' : 'failed';
  const { rows: [r] } = await query("INSERT INTO runs (session_id, status, started_at, completed_at) VALUES ($1, $2, NOW() - interval '12 seconds', NOW()) RETURNING id", [testId, status]);
  await query('INSERT INTO run_results (run_id, sequence, status, error_message, action_snapshot) VALUES ($1, 2, $2, $3, $4)', [r.id, outcome === 'passed' ? 'passed' : 'failed', outcome === 'passed' ? null : 'Text "Paid" was not visible', JSON.stringify({ action_type: 'assert-text-visible', value: 'Paid' })]);
  return r.id;
}
const today = () => new Date().toISOString().slice(0, 10);

test('a single run is an execution of its own in the cycle of its day: one cycle a day and project, Pass only for what passed, once', async () => {
  await ready();
  const t1 = await newTest(A, 'single one', 'TT-T1'), t2 = await newTest(A, 'single two', 'TT-T2'), sec = await newTest(A, 'single secret', 'SEC-T1');
  const r1 = await single(t1, 'passed'), r2 = await single(t2, 'failed'), rs = await single(sec, 'passed');
  const cycles = fake.cycles.length, before = fake.executions.length;
  assert.equal(await zephyr.sendSingles(A.orgId), 2);
  const made = fake.cycles.slice(cycles); assert.deepEqual(made.map(c => [c.projectKey, c.name]), [['TT', `Replayable: single runs, ${today()}`]]);
  const sent = fake.executions.slice(before); assert.deepEqual(sent.map(e => [e.testCaseKey, e.statusName, e.testCycleKey]), [['TT-T1', 'Pass', made[0].key], ['TT-T2', 'Fail', made[0].key]]);
  assert.match(sent[0].comment, new RegExp(`/runs/${r1}/results$`)); assert.match(sent[1].comment, new RegExp(`/runs/${r2}/results$`));
  assert.equal((await query('SELECT zephyr_execution FROM runs WHERE id = $1', [rs])).rows[0].zephyr_execution, 'NOT_CHOSEN');
  assert.equal(await zephyr.sendSingles(A.orgId), 0, 'once');
  // Another run the same day: the same cycle.
  await single(t1, 'failed'); assert.equal(await zephyr.sendSingles(A.orgId), 1);
  assert.equal(fake.cycles.length, cycles + 1); assert.deepEqual(fake.executions.at(-1).statusName, 'Fail');
  // A round sends them too.
  await single(t2, 'passed'); const n = fake.executions.length; await zephyr.round(); assert.equal(fake.executions.length, n + 1);
  // A run of a batch is the batch's, never a single run.
  const b = await batch(A, [[t1, 'passed']]); await query("UPDATE run_batches SET zephyr = '{\"state\":\"sent\"}' WHERE id = $1", [b]);
  const m = fake.executions.length; assert.equal(await zephyr.sendSingles(A.orgId), 0); assert.equal(fake.executions.length, m);
  assert.deepEqual((await marks(b)).map(x => x[1]), [null]);
});

test('a single run whose answer never came is found by its own address in Zephyr, not sent again; a dead key stops it', async () => {
  await ready();
  const t = await newTest(A, 'single slow', 'TT-T3');
  zephyr.TIMES.answer = 300; fake.slow = 600;
  const r = await single(t, 'passed'), before = fake.executions.length;
  await zephyr.sendSingles(A.orgId); await new Promise(x => setTimeout(x, 800));
  assert.equal((await query('SELECT zephyr_execution FROM runs WHERE id = $1', [r])).rows[0].zephyr_execution, 'UNSURE');
  zephyr.TIMES.answer = 10_000; fake.slow = 0;
  assert.equal(await zephyr.sendSingles(A.orgId), 1); assert.equal(fake.executions.length, before + 1, 'not twice');
  assert.equal((await query('SELECT zephyr_execution FROM runs WHERE id = $1', [r])).rows[0].zephyr_execution, 'SENT');
  // The key dies between the first call and the result: stopped there.
  fake.dieAfter = fake.executions.length; const late = await single(t, 'passed');
  await zephyr.sendSingles(A.orgId); assert.equal((await api('/zephyr', { token: A.token })).data.zephyr.stopped.code, 'ZEPHYR_KEY');
  assert.equal((await query('SELECT zephyr_execution FROM runs WHERE id = $1', [late])).rows[0].zephyr_execution, null, 'not marked: sent with the next key');
  fake.dieAfter = null;
  // Dead from the first call.
  await ready(); delete fake.keys[KEY]; await single(t, 'passed');
  await zephyr.sendSingles(A.orgId); assert.equal((await api('/zephyr', { token: A.token })).data.zephyr.stopped.code, 'ZEPHYR_KEY');
});

test('the test cases with no test yet: read from Zephyr at most every few minutes, a key put on a test leaves at once, nothing of it to another workspace', async () => {
  const W = await workspace('record'), WK = 'zephyr-key-of-the-record-list-0123456789';
  fake.keys[WK] = { region: 'us', projects: { RC: { statuses: ['Pass', 'Fail'], cases: [...Array.from({ length: 150 }, (_, i) => `RC-T${i + 1}`), 'OT-T9'], names: { 'RC-T1': 'Pay with a card\u0007' } }, OT: { statuses: ['Pass'], cases: ['OT-T1'] } } };
  let r = await api('/zephyr/to-record', { token: W.token }); assert.equal(r.status, 200, r.text); assert.equal(r.data.toRecord.on, false, 'not connected');
  assert.equal((await connect(W, 'us', WK)).status, 200); assert.equal((await choose(W, ['RC'])).status, 200);
  zephyr.forgetRead(); const reads = fake.caseReads || 0;
  r = await api('/zephyr/to-record', { token: W.token }); assert.equal(r.status, 200, r.text);
  const t = r.data.toRecord;
  assert.deepEqual([t.on, t.cases.length, t.more], [true, 150, false]); assert.deepEqual(t.cases[0], { key: 'RC-T1', name: 'Pay with a card' });
  assert.ok(!t.cases.some(c => c.key.startsWith('OT-')), 'only the chosen projects, even when Zephyr answers with another project\'s'); assert.equal(fake.caseReads, reads + 2, 'two pages');
  // Linked on a test: gone from the list at once, and Zephyr is not asked again for it.
  await newTest(W, 'Pay', 'rc-t1');
  r = await api('/zephyr/to-record', { token: W.token }); assert.equal(r.data.toRecord.cases.length, 149); assert.ok(!r.data.toRecord.cases.some(c => c.key === 'RC-T1'));
  assert.equal(fake.caseReads, reads + 2, 'read from what was kept');
  // Whoever reads the workspace sees it; another workspace sees nothing of it.
  const viewer = await person(W, 'viewer');
  for (const tok of [viewer.token, W.ci]) assert.equal((await api('/zephyr/to-record', { token: tok })).data.toRecord.cases.length, 149);
  const B = await workspace('nosy'); assert.equal((await api('/zephyr/to-record', { token: B.token })).data.toRecord.on, false);
  // More than is read: it says there are more.
  zephyr.TO_RECORD.perProject = 100; zephyr.forgetRead();
  try { r = await api('/zephyr/to-record', { token: W.token }); assert.deepEqual([r.data.toRecord.cases.length, r.data.toRecord.more], [99, true]); } finally { zephyr.TO_RECORD.perProject = 1000; }
  // The key stopped working: it says so, and nothing of Zephyr's answer is in it.
  delete fake.keys[WK]; zephyr.forgetRead();
  r = await api('/zephyr/to-record', { token: W.token }); assert.equal(r.status, 409); assert.equal(r.data.code, 'ZEPHYR_KEY');
});

