// The screenshot of the failed step in a Jira bug, and each bug linked to its failed test's execution in
// the Zephyr cycle, end to end: the app in this process, the real database and stand-ins for Atlassian and
// Zephyr. What must never happen, one test each (services/jiraBugService.js createBug and
// failedStepPicture, services/zephyrService.js linkBugs).
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { fakeJira, issue, SITE_A, SITE_B } from './jiraFake.js';
import { fakeZephyr } from './zephyrFake.js';
const shots = fs.mkdtempSync(path.join(os.tmpdir(), 'replayable-shots-'));
process.env.SCREENSHOTS_DIR = shots; delete process.env.S3_BUCKET;
process.env.JIRA_CLIENT_ID = 'client-of-the-tests'; process.env.JIRA_CLIENT_SECRET = 'SECRET-OF-THE-APP';
const { app } = await import('../app.js');
const { query, closePool } = await import('../db/connection.js');
const jira = await import('../services/jiraService.js');
const auto = await import('../services/jiraAutoBugService.js');
const zephyr = await import('../services/zephyrService.js');

const fake = await fakeJira(); jira.useServers({ auth: fake.url, api: fake.url });
const zf = await fakeZephyr(); zephyr.useServer(zf.url);
const server = http.createServer(app); await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`, stamp = Date.now().toString(36), emails = [];
after(async () => {
  await fake.close(); await zf.close(); await new Promise(r => server.close(r));
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]), ids = rows.map(r => r.id);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
  await query('DELETE FROM jira_points'); await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]); await query('DELETE FROM users WHERE id = ANY($1)', [ids]); await closePool();
  fs.rmSync(shots, { recursive: true, force: true });
});
beforeEach(async () => { await query('DELETE FROM jira_points'); fake.next = null; fake.attachAnswer = null; zf.next = null; zf.linkAnswer = null; });
async function api(apiPath, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${base}/api${apiPath}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
let n = 0;
async function workspace(name) {
  const email = `e2e-jzl-${name}-${stamp}-${++n}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name: `Owner ${name}` } }); assert.equal(reg.status, 201, reg.text);
  const me = (await api('/auth/me', { token: reg.data.token })).data; 
  const projectId = (await api('/projects', { method: 'POST', token: reg.data.token, body: { name } })).data.project.id;
  return { token: reg.data.token, orgId: me.org.id, userId: me.user.id, projectId };
}
async function connectJira(p, as) {
  const s = await api('/jira/start', { method: 'POST', token: p.token, body: {} }); assert.equal(s.status, 200, s.text);
  const r = await api('/jira/finish', { method: 'POST', token: p.token, body: { state: new URL(s.data.url).searchParams.get('state'), code: fake.code(as) } }); assert.equal(r.status, 200, r.text);
}
// A Zephyr key as Zephyr makes them: a JWT whose context names its Jira site.
const keyFor = (site) => ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({ context: { baseUrl: site, user: { accountId: 'x' } }, iss: 'com.kanoah.test-manager', sub: crypto.randomUUID() })).toString('base64url'), crypto.randomBytes(16).toString('base64url')].join('.');
const zproject = () => ({ region: 'eu', projects: { TT: { statuses: ['Not Executed', 'Pass', 'Fail', 'Blocked'], cases: ['TT-T1', 'TT-T2'] } } });
async function connectZephyr(ws, key) {
  zf.keys[key] = zproject();
  assert.equal((await api('/zephyr', { method: 'PUT', token: ws.token, body: { region: 'eu', token: key } })).status, 200);
  assert.equal((await api('/zephyr/projects', { method: 'PUT', token: ws.token, body: { projects: ['TT'] } })).status, 200);
  // What finished before is not sent: only what is made in each test.
  await query("UPDATE run_batches SET zephyr = '{\"state\":\"sent\"}' WHERE org_id = $1 AND zephyr IS NULL", [ws.orgId]);
}
async function newTest(ws, title, links) {
  const id = (await api('/sessions', { method: 'POST', token: ws.token, body: { projectId: ws.projectId, title, metadata: { url: 'https://shop.example.com/' } } })).data.session.id;
  const step = (sequence, actionType, value = null) => ({ sequence, actionType, url: 'https://shop.example.com/', locatorType: null, locatorValues: [], inputType: null, value, visualCheckData: null, capturedAt: 1700000000000 + sequence });
  await api(`/sessions/${id}/actions`, { method: 'PUT', token: ws.token, body: { actions: [step(1, 'navigate'), step(2, 'fill', 'hunter2-password'), step(3, 'assert-text-visible', 'Paid')] } });
  await api(`/sessions/${id}/complete`, { method: 'PUT', token: ws.token, body: {} });
  assert.equal((await api(`/sessions/${id}/links`, { method: 'PUT', token: ws.token, body: links })).status, 200);
  return id;
}
const MARK = 'REPLAYABLE-PICTURE-OF-THE-TESTS';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(MARK)]);
fake.pictureMark = MARK;
// A failed run (step 3 failed), in a batch or alone; `shot`: how its picture of step 3 is kept
// ('runner' on the server's disk, 'device', 'expired', 'missing' named but not there, or { of: runId }
// an address of another run's picture).
async function ran(testId, { batch = null, shot = 'runner', by = 'dashboard' } = {}) {
  const { rows: [r] } = await query("INSERT INTO runs (session_id, status, triggered_by, batch_id, started_at, completed_at) VALUES ($1, 'failed', $2, $3, NOW() - interval '30 seconds', NOW()) RETURNING id", [testId, by, batch]);
  const of = typeof shot === 'object' ? shot.of : r.id;
  const storage = typeof shot === 'object' || shot === 'missing' ? 'runner' : shot;
  const url = storage === 'device' ? 'http://127.0.0.1:47321/screenshots/step-3.png' : `/api/screenshots/${of}/step-3.png`;
  // A picture on the computer or no longer kept may still have a copy on the server's disk: it is not sent.
  if (['runner', 'device', 'expired'].includes(shot)) { fs.mkdirSync(path.join(shots, r.id), { recursive: true }); fs.writeFileSync(path.join(shots, r.id, 'step-3.png'), PNG); }
  for (const [seq, st, type, value, err] of [[1, 'passed', 'navigate', null, null], [2, 'passed', 'fill', 'hunter2-password', null], [3, 'failed', 'assert-text-visible', 'Paid', 'Text "Paid" was not visible']]) {
    await query('INSERT INTO run_results (run_id, sequence, status, error_message, page_url, action_snapshot, screenshot_storage, screenshot_url) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
      [r.id, seq, st, err, 'https://shop.example.com/pay', JSON.stringify({ action_type: type, value }), seq === 3 ? storage : 'runner', seq === 3 ? url : null]);
  }
  return r.id;
}
const bug = (ws, testId, runId, { picture, title = `Paying fails ${++n}` } = {}) =>
  api('/jira/bugs', { method: 'POST', token: ws.token, body: { formId: crypto.randomUUID(), sessionId: testId, runId, space: 'TT', typeId: '10004', title, text: 'It failed.', ...(picture !== undefined ? { picture } : {}) } });
async function batchOf(ws, { ask = null } = {}) {
  const { rows: [b] } = await query("INSERT INTO run_batches (org_id, tag, environment_name, status, completed_at, jira_bugs) VALUES ($1, 'nightly', 'staging', 'completed', NOW(), $2) RETURNING id", [ws.orgId, ask ? JSON.stringify(ask) : null]);
  return b.id;
}
const attachments = () => fake.attachments || [];
const keptOf = async (testId, key) => (await query('SELECT issue_id::text AS id, issue_site AS site FROM test_bugs WHERE session_id = $1 AND bug_key = $2', [testId, key])).rows[0];
const executionOf = async (runId) => (await query('SELECT zephyr_execution_id::text AS id FROM runs WHERE id = $1', [runId])).rows[0].id;
const linkPosts = () => zf.asked.filter(a => a.method === 'POST' && /\/links\/issues$/.test(a.path)).length;

fake.people.ann = { sites: [SITE_A], issues: [issue('TT-1', 'Pay with a card'), issue('TT-30', 'Paying works', { type: 'Test' })] };
fake.people.bob = { sites: [SITE_B], issues: [issue('TT-1', 'Pay on the other site')] };
const A = await workspace('alpha'); await connectJira(A, 'ann');
const pay = await newTest(A, 'Pay', { stories: ['TT-1'], testCase: 'TT-T1' });

// ── The screenshot of the failed step ────────────────────────────────────────
test('a bug made by hand carries the screenshot of the failed step when the person leaves it ticked, and only then', async () => {
  const r = await ran(pay), before = attachments().length;
  const made = await bug(A, pay, r, { picture: true }); assert.equal(made.status, 200, made.text);
  assert.equal(made.data.picture, 'attached');
  const a = attachments().slice(before); assert.equal(a.length, 1);
  assert.deepEqual([a[0].key, a[0].by, a[0].name, a[0].type, a[0].picture], [made.data.key, 'ann', 'replayable-failed-step-3.png', 'image/png', true]);
  // Unticked, or an older dashboard that does not say: no picture.
  for (const picture of [false, undefined, 'yes']) {
    const r2 = await ran(pay), was = attachments().length;
    const m2 = await bug(A, pay, r2, { picture }); assert.equal(m2.status, 200, m2.text);
    assert.equal(m2.data.picture, undefined); assert.equal(attachments().length, was, String(picture));
  }
});

test('no screenshot the server does not keep: on the computer, no longer kept, missing, or another run\'s; the bug is made all the same', async () => {
  const other = await ran(pay);
  for (const shot of ['device', 'expired', 'missing', { of: other }]) {
    const r = await ran(pay, { shot }), was = attachments().length, made = fake.created.length;
    const m = await bug(A, pay, r, { picture: true }); assert.equal(m.status, 200, `${JSON.stringify(shot)} ${m.text}`);
    assert.equal(m.data.picture, 'none', JSON.stringify(shot)); assert.equal(attachments().length, was); assert.equal(fake.created.length, made + 1);
  }
});

test('Jira not taking the screenshot is said, and the bug stands, noted on the test', async () => {
  for (const status of [403, 413]) {
    const r = await ran(pay); fake.attachAnswer = status;
    const m = await bug(A, pay, r, { picture: true }); assert.equal(m.status, 200, m.text);
    assert.equal(m.data.picture, 'refused', String(status)); assert.equal(m.data.noted, true);
    assert.ok((await keptOf(pay, m.data.key)), 'noted on the test');
  }
});

test('Jira\'s own number of a bug is kept with its site, for Zephyr', async () => {
  const r = await ran(pay), m = await bug(A, pay, r, { picture: false });
  const made = fake.people.ann.issues.find(i => i.key === m.data.key);
  assert.deepEqual(await keptOf(pay, m.data.key), { id: made.id, site: SITE_A.id });
});

test('bugs asked for when a batch starts carry the screenshot when the person left it ticked; a batch that did not say carries none', async () => {
  const t = await newTest(A, 'Pay in batch', { stories: ['TT-1'] });
  const yes = await batchOf(A, { ask: { by: A.userId, space: 'TT', type: '10004', typeName: 'Bug', picture: true } });
  const ry = await ran(t, { batch: yes, by: 'batch' }), before = attachments().length;
  await auto.bugsOf(A.orgId);
  const mark = (await query('SELECT autobug FROM runs WHERE id = $1', [ry])).rows[0].autobug; assert.match(mark, /^MADE:/);
  const a = attachments().slice(before); assert.equal(a.length, 1); assert.deepEqual([a[0].key, a[0].picture], [mark.slice(5), true]);
  // Asked before the choice existed: no picture.
  const t2 = await newTest(A, 'Pay in older batch', { stories: ['TT-1'] });
  const old = await batchOf(A, { ask: { by: A.userId, space: 'TT', type: '10004', typeName: 'Bug' } });
  await ran(t2, { batch: old, by: 'batch' }); const was = attachments().length;
  await auto.bugsOf(A.orgId); assert.equal(attachments().length, was);
});

// ── Bugs on Zephyr executions ────────────────────────────────────────────────
test('a failed test\'s execution in the cycle gets the bug made from its run, once, whichever came first', async () => {
  await connectZephyr(A, keyFor(SITE_A.url));
  const t = await newTest(A, 'Checkout', { stories: ['TT-1'], testCase: 'TT-T2' });
  const b = await batchOf(A, { ask: { by: A.userId, space: 'TT', type: '10004', typeName: 'Bug', picture: false } });
  const r = await ran(t, { batch: b, by: 'batch' });
  // The execution first: nothing to link yet.
  assert.equal(await zephyr.sendBatch(A.orgId, b), 1);
  const execution = await executionOf(r); assert.equal(execution, String(zf.executions.length), 'the execution Zephyr made is kept');
  assert.equal(zf.executions.at(-1).statusName, 'Fail');
  assert.equal(await zephyr.linkBugs(A.orgId), 0);
  await auto.bugsOf(A.orgId);
  const key = (await query('SELECT autobug FROM runs WHERE id = $1', [r])).rows[0].autobug.slice(5);
  const issueId = Number(fake.people.ann.issues.find(i => i.key === key).id);
  assert.equal(await zephyr.linkBugs(A.orgId), 1);
  assert.deepEqual(zf.links.filter(l => l.execution === Number(execution)), [{ execution: Number(execution), issueId }]);
  const posts = linkPosts(); assert.equal(await zephyr.linkBugs(A.orgId), 0); assert.equal(await zephyr.round(), 0); assert.equal(linkPosts(), posts, 'once');
  // The bug first, the execution after: linked by the round.
  const b2 = await batchOf(A, { ask: { by: A.userId, space: 'TT', type: '10004', typeName: 'Bug', picture: false } });
  const t3 = await newTest(A, 'Refund', { stories: ['TT-1'], testCase: 'TT-T1' });
  const r2 = await ran(t3, { batch: b2, by: 'batch' }); await auto.bugsOf(A.orgId);
  assert.equal(await zephyr.round() >= 1, true);
  const e2 = Number(await executionOf(r2)); assert.equal(zf.links.filter(l => l.execution === e2).length, 1);
});

test('a later failure whose bug is still open gets that bug on its execution too', async () => {
  await connectZephyr(A, keyFor(SITE_A.url));
  const t = await newTest(A, 'Basket', { stories: ['TT-1'], testCase: 'TT-T2' });
  const ask = { by: A.userId, space: 'TT', type: '10004', typeName: 'Bug', picture: false };
  const b1 = await batchOf(A, { ask }); const r1 = await ran(t, { batch: b1, by: 'batch' }); await auto.bugsOf(A.orgId);
  const key = (await query('SELECT autobug FROM runs WHERE id = $1', [r1])).rows[0].autobug.slice(5);
  // Its number not kept (made before this release): asking Jira whether it is open keeps it.
  await query('UPDATE test_bugs SET issue_id = NULL, issue_site = NULL WHERE session_id = $1 AND bug_key = $2', [t, key]);
  const b2 = await batchOf(A, { ask }); const r2 = await ran(t, { batch: b2, by: 'batch' }); await auto.bugsOf(A.orgId);
  assert.equal((await query('SELECT autobug FROM runs WHERE id = $1', [r2])).rows[0].autobug, `STILL_OPEN:${key}`);
  await zephyr.sendBatch(A.orgId, b1); await zephyr.sendBatch(A.orgId, b2);
  assert.equal(await zephyr.linkBugs(A.orgId), 2);
  const issueId = Number(fake.people.ann.issues.find(i => i.key === key).id);
  for (const r of [r1, r2]) { const e = Number(await executionOf(r)); assert.deepEqual(zf.links.filter(l => l.execution === e).map(l => l.issueId), [issueId]); }
});

test('a single run\'s execution gets the bug made by hand from it', async () => {
  await connectZephyr(A, keyFor(SITE_A.url));
  const t = await newTest(A, 'Sign in', { stories: ['TT-1'], testCase: 'TT-T1' });
  const r = await ran(t); const m = await bug(A, t, r, { picture: false }); assert.equal(m.status, 200, m.text);
  await query('UPDATE zephyr_settings SET singles_lock_until = NULL WHERE org_id = $1', [A.orgId]);
  assert.ok(await zephyr.sendSingles(A.orgId) >= 1);
  const e = Number(await executionOf(r)); assert.ok(e > 0);
  await zephyr.linkBugs(A.orgId);
  assert.deepEqual(zf.links.filter(l => l.execution === e).map(l => l.issueId), [Number(fake.people.ann.issues.find(i => i.key === m.data.key).id)]);
});

test('never a link on another Jira site: a Zephyr key of another site, or one that names none, links nothing', async () => {
  for (const key of [keyFor(SITE_B.url), keyFor('http://alpha-trial.atlassian.net'), `zephyr-key-that-names-no-site-${crypto.randomUUID()}`]) {
    await connectZephyr(A, key);
    const t = await newTest(A, `Elsewhere ${++n}`, { stories: ['TT-1'], testCase: 'TT-T1' });
    const r = await ran(t); assert.equal((await bug(A, t, r, { picture: false })).status, 200);
    const b = await batchOf(A); await query('UPDATE runs SET batch_id = $2 WHERE id = $1', [r, b]);
    assert.equal(await zephyr.sendBatch(A.orgId, b), 1); assert.ok(await executionOf(r));
    const posts = linkPosts(); assert.equal(await zephyr.linkBugs(A.orgId), 0); assert.equal(linkPosts(), posts, key.slice(0, 30));
  }
  // A number kept for another site is not used either, with this workspace's own key.
  await connectZephyr(A, keyFor(SITE_A.url));
  const t = await newTest(A, 'Old site', { stories: ['TT-1'], testCase: 'TT-T1' });
  const r = await ran(t); const m = await bug(A, t, r, { picture: false });
  await query('UPDATE test_bugs SET issue_site = $3 WHERE session_id = $1 AND bug_key = $2', [t, m.data.key, SITE_B.id]);
  const b = await batchOf(A); await query('UPDATE runs SET batch_id = $2 WHERE id = $1', [r, b]); await zephyr.sendBatch(A.orgId, b);
  const posts = linkPosts(); await zephyr.linkBugs(A.orgId); assert.equal(linkPosts(), posts);
});

test('an execution made with an earlier Zephyr key is not linked with the new one', async () => {
  await connectZephyr(A, keyFor(SITE_A.url));
  const t = await newTest(A, 'Key change', { stories: ['TT-1'], testCase: 'TT-T1' });
  const r = await ran(t); assert.equal((await bug(A, t, r, { picture: false })).status, 200);
  const b = await batchOf(A); await query('UPDATE runs SET batch_id = $2 WHERE id = $1', [r, b]); await zephyr.sendBatch(A.orgId, b);
  await connectZephyr(A, keyFor(SITE_A.url));
  const posts = linkPosts(); assert.equal(await zephyr.linkBugs(A.orgId), 0); assert.equal(linkPosts(), posts);
});

test('a link whose answer did not come is looked for before it is sent again; one Zephyr refuses is not tried again', async () => {
  await connectZephyr(A, keyFor(SITE_A.url));
  const t = await newTest(A, 'Unsure', { stories: ['TT-1'], testCase: 'TT-T2' });
  const r = await ran(t); const m = await bug(A, t, r, { picture: false });
  const b = await batchOf(A); await query('UPDATE runs SET batch_id = $2 WHERE id = $1', [r, b]); await zephyr.sendBatch(A.orgId, b);
  const e = Number(await executionOf(r));
  // Made, but the answer was an error: looked for, found, not made twice.
  zf.linkAnswer = { status: 503, made: true };
  assert.equal(await zephyr.linkBugs(A.orgId), 0);
  assert.equal((await query('SELECT state FROM zephyr_bug_links WHERE org_id = $1 AND execution_id = $2', [A.orgId, e])).rows[0].state, 'unsure');
  const posts = linkPosts(); assert.equal(await zephyr.linkBugs(A.orgId), 1); assert.equal(linkPosts(), posts, 'not sent again');
  assert.equal(zf.links.filter(l => l.execution === e).length, 1);
  // Not made and the answer did not come: looked for, not there, sent.
  const r2 = await ran(t); await bug(A, t, r2, { picture: false });
  const b2 = await batchOf(A); await query('UPDATE runs SET batch_id = $2 WHERE id = $1', [r2, b2]); await zephyr.sendBatch(A.orgId, b2);
  const e2 = Number(await executionOf(r2));
  zf.linkAnswer = { status: 502, made: false }; await zephyr.linkBugs(A.orgId);
  assert.equal(await zephyr.linkBugs(A.orgId), 1); assert.equal(zf.links.filter(l => l.execution === e2).length, 1);
  // A link left on its way by a process that stopped: taken again after ten minutes, looked for first.
  await query("UPDATE zephyr_bug_links SET state = 'sending', at = NOW() - interval '11 minutes' WHERE org_id = $1 AND execution_id = $2", [A.orgId, e2]);
  const p2 = linkPosts(); assert.equal(await zephyr.linkBugs(A.orgId), 1); assert.equal(linkPosts(), p2);
  // Refused: final for that pair.
  const r3 = await ran(t); await bug(A, t, r3, { picture: false });
  const b3 = await batchOf(A); await query('UPDATE runs SET batch_id = $2 WHERE id = $1', [r3, b3]); await zephyr.sendBatch(A.orgId, b3);
  zf.linkAnswer = { status: 404, made: false }; assert.equal(await zephyr.linkBugs(A.orgId), 0);
  const p3 = linkPosts(); assert.equal(await zephyr.linkBugs(A.orgId), 0); assert.equal(linkPosts(), p3, 'not tried again');
});

test('a bug of another workspace with the same key is never linked', async () => {
  const B = await workspace('beta');
  const tb = (await api('/sessions', { method: 'POST', token: B.token, body: { projectId: B.projectId, title: 'Theirs', metadata: { url: 'https://x.example.com/' } } })).data.session.id;
  await query("INSERT INTO test_bugs (session_id, bug_key, issue_id, issue_site) VALUES ($1, 'TT-777', 99777, $2)", [tb, SITE_A.id]);
  await connectZephyr(A, keyFor(SITE_A.url));
  const t = await newTest(A, 'Ours', { stories: ['TT-1'], testCase: 'TT-T1' });
  const b = await batchOf(A); const r = await ran(t, { batch: b, by: 'batch' });
  await query("UPDATE runs SET autobug = 'STILL_OPEN:TT-777' WHERE id = $1", [r]);
  await zephyr.sendBatch(A.orgId, b);
  await zephyr.linkBugs(A.orgId);
  assert.ok(!zf.links.some(l => l.issueId === 99777));
});

test('Zephyr turned off: nothing linked', async () => {
  await connectZephyr(A, keyFor(SITE_A.url));
  const t = await newTest(A, 'Off', { stories: ['TT-1'], testCase: 'TT-T1' });
  const r = await ran(t); await bug(A, t, r, { picture: false });
  const b = await batchOf(A); await query('UPDATE runs SET batch_id = $2 WHERE id = $1', [r, b]); await zephyr.sendBatch(A.orgId, b);
  await query("UPDATE zephyr_settings SET stopped = 'ZEPHYR_KEY' WHERE org_id = $1", [A.orgId]);
  const posts = linkPosts(); assert.equal(await zephyr.linkBugs(A.orgId), 0); assert.equal(linkPosts(), posts);
});

