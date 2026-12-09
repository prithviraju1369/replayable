// "Looks the same as last time": the accepted look of a step and the pictures runs offer
// (services/lookService.js), end to end against the real database and the app in this
// process. A worker reads and offers only for its own run's steps, the first picture is
// accepted by itself, a later one only when a person says so, and never across workspaces.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import zlib from 'node:zlib';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';
import * as jobs from '../services/jobService.js';
import * as usageService from '../services/usageService.js';

const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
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
async function api(path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
// A real PNG of one colour, w × h.
function png(w, h, [r, g, b]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body)); return Buffer.concat([len, body, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3).map((_, i) => [r, g, b][i % 3])]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}
async function workspace(name, looksSteps = null) {
  const email = `e2e-looks-${name}-${stamp}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name: 'Owner' } });
  assert.equal(reg.status, 201, reg.text);
  const token = reg.data.token;
  const projectId = (await api('/projects', { method: 'POST', token, body: { name } })).data.project.id;
  const made = (await api('/orgs/current/api-keys', { method: 'POST', token, body: { name: 'PC', kind: 'worker' } })).data;
  const key = made.token || made.key || made.apiKey?.token;
  const pc = (await api('/workers/register', { method: 'POST', token: key, body: { name: `PC-${name}-${stamp}`, kind: 'desktop', hostname: 'pc', version: '1.1.29', capabilities: { engines: ['chromium'] } } })).data.worker;
  const s = await api('/sessions', { method: 'POST', token, body: { projectId, title: 'Home page', metadata: { url: 'https://shop.example.com/' } } });
  const testId = s.data.session.id;
  const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: 'https://shop.example.com/', locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
  await api(`/sessions/${testId}/actions`, { method: 'PUT', token, body: { actions: [step(1, 'navigate'), ...(looksSteps ? looksSteps.map((v, i) => step(i + 2, 'assert-looks-same', v)) : [step(2, 'assert-looks-same', { locatorType: 'css', locatorValues: ['#hero'], value: JSON.stringify({ target: 'the hero' }) })])] } });
  await api(`/sessions/${testId}/complete`, { method: 'PUT', token, body: {} });
  return { token, key, pcId: pc.id, testId };
}
// Starts a run and has the workspace's computer take it.
async function runOn(ws) {
  const started = await api(`/sessions/${ws.testId}/run`, { method: 'POST', token: ws.token, body: { execution: 'local' } });
  assert.equal(started.status, 201, started.text);
  // The job of a run is stored just after the answer: ask until it is there.
  let leased;
  for (let i = 0; i < 50; i++) { leased = await api(`/workers/${ws.pcId}/lease`, { method: 'POST', token: ws.key, body: { runId: started.data.run.id } }); if (leased.status !== 204) break; await new Promise(r => setTimeout(r, 100)); }
  assert.equal(leased.status, 200, leased.text);
  const job = leased.data.job;
  const fence = { 'X-Job-Id': job.id, 'X-Job-Attempt': String(job.attempts) };
  await api(`/runs/${job.run_id}/status`, { method: 'PUT', token: ws.key, headers: fence, body: { status: 'running' } });
  const end = async (status) => { await api(`/runs/${job.run_id}/status`, { method: 'PUT', token: ws.key, headers: fence, body: { status } }); await jobs.complete(job.id, ws.pcId, { status: 'completed' }); };
  return { runId: job.run_id, fence, action: job.payload.actions[1], end };
}
const A = await workspace('alpha');
const grey = png(8, 4, [200, 200, 200]), red = png(8, 4, [220, 30, 30]);
const where = { engine: 'chromium', platform: 'darwin' };

test('the first picture a run takes is the accepted look; the next run reads it back', async () => {
  const first = await runOn(A);
  const none = await api(`/runs/${first.runId}/looks/${first.action.id}?engine=chromium&platform=darwin`, { token: A.key, headers: first.fence });
  assert.deepEqual([none.status, none.data.look], [200, null]);
  const offered = await api(`/runs/${first.runId}/looks/${first.action.id}`, { method: 'PUT', token: A.key, headers: first.fence, body: { sequence: 2, ...where, png: grey.toString('base64') } });
  assert.deepEqual([offered.status, offered.data.first, offered.data.width, offered.data.height], [200, true, 8, 4], offered.text);
  await first.end('completed');
  const second = await runOn(A);
  const got = await api(`/runs/${second.runId}/looks/${second.action.id}?engine=chromium&platform=darwin`, { token: A.key, headers: second.fence });
  assert.deepEqual([got.data.look.width, got.data.look.height, Buffer.from(got.data.look.png, 'base64').equals(grey)], [8, 4, true]);
  // Another platform has its own look: a Mac's letters are not Linux's.
  assert.equal((await api(`/runs/${second.runId}/looks/${second.action.id}?engine=chromium&platform=linux`, { token: A.key, headers: second.fence })).data.look, null);
  // So has the same computer with the browser's window shown: Chrome draws form controls differently there.
  assert.equal((await api(`/runs/${second.runId}/looks/${second.action.id}?engine=chromium&platform=darwin&headed=1`, { token: A.key, headers: second.fence })).data.look, null);
  assert.equal(Buffer.from((await api(`/runs/${second.runId}/looks/${second.action.id}?engine=chromium&platform=darwin&headed=0`, { token: A.key, headers: second.fence })).data.look.png, 'base64').equals(grey), true);
  await second.end('completed');
});

test('a picture that differs is this run\'s offer: the accepted look stays until a person accepts the new one', async () => {
  const run = await runOn(A);
  const offered = await api(`/runs/${run.runId}/looks/${run.action.id}`, { method: 'PUT', token: A.key, headers: run.fence, body: { sequence: 2, ...where, png: red.toString('base64') } });
  assert.equal(offered.data.first, false);
  const still = await api(`/runs/${run.runId}/looks/${run.action.id}?engine=chromium&platform=darwin`, { token: A.key, headers: run.fence });
  assert.equal(Buffer.from(still.data.look.png, 'base64').equals(grey), true, 'a run cannot replace the accepted look by itself');
  await run.end('failed');
  const page = await api(`/runs/${run.runId}/looks-of/2`, { token: A.token });
  assert.deepEqual([page.status, page.data.looks.same, page.data.looks.where.platform, page.data.looks.where.headed, page.data.looks.taken.width], [200, false, 'darwin', false, 8]);
  assert.equal(page.data.looks.taken.dataUrl, `data:image/png;base64,${red.toString('base64')}`);
  assert.equal(page.data.looks.accepted.dataUrl, `data:image/png;base64,${grey.toString('base64')}`);
  // A worker's key does not decide how a page should look.
  const byKey = await api(`/runs/${run.runId}/looks-of/2/accept`, { method: 'POST', token: A.key, body: {} });
  assert.equal(byKey.status, 403, byKey.text);
  const accepted = await api(`/runs/${run.runId}/looks-of/2/accept`, { method: 'POST', token: A.token, body: {} });
  assert.deepEqual([accepted.status, accepted.data.accepted.platform], [200, 'darwin'], accepted.text);
  const next = await runOn(A);
  const now = await api(`/runs/${next.runId}/looks/${next.action.id}?engine=chromium&platform=darwin`, { token: A.key, headers: next.fence });
  assert.equal(Buffer.from(now.data.look.png, 'base64').equals(red), true);
  assert.equal((await api(`/runs/${run.runId}/looks-of/2`, { token: A.token })).data.looks.same, true, 'accepted: nothing left to accept');
  await next.end('completed');
  assert.equal((await api(`/runs/${next.runId}/looks-of/2`, { token: A.token })).data.looks, null, 'a run that took no picture has none to show');
});

test('refused: what is not a picture, a picture too large, a step that is not this run\'s, a late attempt, another workspace', async () => {
  const run = await runOn(A);
  const put = (body, headers = run.fence, token = A.key, runId = run.runId, actionId = run.action.id) => api(`/runs/${runId}/looks/${actionId}`, { method: 'PUT', token, headers, body });
  assert.deepEqual([(await put({ sequence: 2, ...where, png: Buffer.from('<html>not a picture</html>').toString('base64') })).data.code], ['NOT_A_PICTURE']);
  assert.equal((await put({ sequence: 2, ...where })).status, 400);
  assert.equal((await put({ sequence: 2, ...where, png: 'A'.repeat(3 * 1024 * 1024) })).status, 413);
  assert.deepEqual([(await put({ sequence: 2, ...where, png: grey.toString('base64') }, run.fence, A.key, run.runId, '00000000-0000-4000-8000-000000000000')).data.code], ['NOT_THIS_RUNS_STEP']);
  // A small file that claims an enormous picture, and an interlaced one, are refused by their own header.
  const huge = Buffer.from(grey); huge.writeUInt32BE(20000, 16); huge.writeUInt32BE(20000, 20);
  assert.deepEqual([(await put({ sequence: 2, ...where, png: huge.toString('base64') })).data.code], ['PICTURE_TOO_LARGE']);
  const interlaced = Buffer.from(grey); interlaced[28] = 1;
  assert.deepEqual([(await put({ sequence: 2, ...where, png: interlaced.toString('base64') })).data.code], ['NOT_A_PICTURE']);
  // Only the worker doing the run: not a person's sign-in, not the worker's key without its job.
  assert.deepEqual([(await put({ sequence: 2, ...where, png: red.toString('base64') }, {}, A.token)).data.code], ['WORKER_ONLY']);
  assert.deepEqual([(await put({ sequence: 2, ...where, png: red.toString('base64') }, {}, A.key)).data.code], ['WORKER_ONLY']);
  assert.equal((await api(`/runs/${run.runId}/looks/${run.action.id}?engine=chromium&platform=darwin`, { token: A.token })).data.code, 'WORKER_ONLY');
  // Where it was taken comes from a fixed list: a word nobody offers counts as the plain
  // default, so a worker cannot make a new accepted picture by making up a place.
  const places = async () => (await query('SELECT engine, platform, headed FROM step_looks WHERE action_id = $1 ORDER BY platform, engine', [run.action.id])).rows.map(r => `${r.engine}/${r.platform}/${r.headed}`);
  const before = await places();
  for (const made of [{ engine: "chromium'; drop table step_looks; --", platform: '../../etc' }, { engine: 'p1', platform: 'p1' }, { engine: 'p2', platform: 'p2' }, { engine: 'chromium', platform: 'browserstack-' + 'x'.repeat(60) }]) {
    assert.equal((await put({ sequence: 2, ...made, png: grey.toString('base64') })).status, 200);
  }
  assert.deepEqual((await places()).filter(p => !before.includes(p)), ['chromium/linux/false'], 'four made-up places are one: the default');
  const grid = await put({ sequence: 2, engine: 'Edge', platform: 'browserstack-windows-11', headed: true, png: grey.toString('base64') });
  assert.deepEqual([grid.status, grid.data.first, (await places()).includes('edge/browserstack-windows-11/true')], [200, true, true]);
  // A run hands in a picture only for a step its job holds, at that step's own number: never a
  // row per made-up number, never for the step before it (which is not a picture step).
  assert.deepEqual([(await put({ sequence: 7, ...where, png: grey.toString('base64') })).data.code, (await put({ sequence: 2147483647, ...where, png: grey.toString('base64') })).data.code, (await put({ sequence: 'x', ...where, png: grey.toString('base64') })).data.code], ['NOT_THIS_RUNS_STEP', 'BAD_INPUT', 'BAD_INPUT']);
  const navId = (await query('SELECT id FROM actions WHERE session_id = $1 AND sequence = 1', [A.testId])).rows[0].id;
  assert.equal((await put({ sequence: 1, ...where, png: grey.toString('base64') }, run.fence, A.key, run.runId, navId)).data.code, 'NOT_THIS_RUNS_STEP');
  assert.equal((await query('SELECT COUNT(*)::int AS n FROM run_look_offers WHERE run_id = $1', [run.runId])).rows[0].n, 1);
  // More than 8 bits a channel is refused by the header (twice the memory to decode).
  const deep = Buffer.from(grey); deep[24] = 16;
  assert.equal((await put({ sequence: 2, ...where, png: deep.toString('base64') })).data.code, 'NOT_A_PICTURE');
  // A person's routes take a step's number and nothing else.
  assert.deepEqual([(await api(`/runs/${run.runId}/looks-of/abc`, { token: A.token })).status, (await api(`/runs/${run.runId}/looks-of/99999999999/accept`, { method: 'POST', token: A.token, body: {} })).status], [400, 400]);
  const stale = { 'X-Job-Id': run.fence['X-Job-Id'], 'X-Job-Attempt': '99' };
  assert.equal((await put({ sequence: 2, ...where, png: grey.toString('base64') }, stale)).status, 409);
  // Another workspace: its worker cannot read or offer for this run, its people cannot see or accept.
  const B = await workspace('beta');
  const theirs = await runOn(B);
  assert.equal((await api(`/runs/${run.runId}/looks/${run.action.id}?engine=chromium&platform=darwin`, { token: B.key, headers: theirs.fence })).status >= 400, true);
  assert.equal((await put({ sequence: 2, ...where, png: red.toString('base64') }, theirs.fence, B.key)).status >= 400, true);
  assert.equal((await api(`/runs/${run.runId}/looks-of/2`, { token: B.token })).status >= 400, true);
  assert.equal((await api(`/runs/${run.runId}/looks-of/2/accept`, { method: 'POST', token: B.token, body: {} })).status >= 400, true);
  // And a step of ANOTHER workspace's test offered through one's own run is not this run's.
  assert.equal((await api(`/runs/${theirs.runId}/looks/${run.action.id}`, { method: 'PUT', token: B.key, headers: theirs.fence, body: { sequence: 2, ...where, png: red.toString('base64') } })).data.code, 'NOT_THIS_RUNS_STEP');
  await theirs.end('completed'); await run.end('completed');
});

test('editing WHAT the picture is of forgets the accepted pictures; how strict it is does not', async () => {
  const C = await workspace('gamma');
  const first = await runOn(C);
  await api(`/runs/${first.runId}/looks/${first.action.id}`, { method: 'PUT', token: C.key, headers: first.fence, body: { sequence: 2, ...where, png: grey.toString('base64') } });
  await first.end('completed');
  const count = async () => (await query('SELECT COUNT(*)::int AS n FROM step_looks WHERE action_id = $1', [first.action.id])).rows[0].n;
  assert.equal(await count(), 1);
  const stricter = await api(`/sessions/actions/${first.action.id}`, { method: 'PUT', token: C.token, body: { value: JSON.stringify({ target: 'the hero', strictness: 'exact' }) } });
  assert.deepEqual([stricter.status, stricter.data.looksForgotten, await count()], [200, undefined, 1]);
  const leftOut = await api(`/sessions/actions/${first.action.id}`, { method: 'PUT', token: C.token, body: { value: JSON.stringify({ target: 'the hero', strictness: 'exact', ignore: ['#clock'] }) } });
  assert.deepEqual([leftOut.status, leftOut.data.looksForgotten, await count()], [200, true, 0]);
  // The next run's picture is a first picture again.
  const next = await runOn(C);
  const offered = await api(`/runs/${next.runId}/looks/${next.action.id}`, { method: 'PUT', token: C.key, headers: next.fence, body: { sequence: 2, ...where, png: red.toString('base64') } });
  assert.equal(offered.data.first, true);
  await next.end('completed');
});

test('the store has an end: a step keeps accepted pictures for a bounded number of places, a workspace a bounded amount in all', async () => {
  const { LOOK_MAX_PLACES, LOOK_ORG_MAX_BYTES } = await import('../services/lookService.js');
  const D = await workspace('delta');
  const run = await runOn(D);
  const put = (extra) => api(`/runs/${run.runId}/looks/${run.action.id}`, { method: 'PUT', token: D.key, headers: run.fence, body: { sequence: 2, engine: 'chromium', platform: 'darwin', png: grey.toString('base64'), ...extra } });
  assert.equal((await put({})).data.first, true);
  // Fill the step's places directly (as many real places as that would take many computers).
  await query(`INSERT INTO step_looks (action_id, device, engine, platform, headed, width, height, bytes, image)
               SELECT $1, 'device-' || n, 'chromium', 'linux', false, 8, 4, $3, $2 FROM generate_series(1, $4::int) n`, [run.action.id, grey, grey.length, LOOK_MAX_PLACES - 1]);
  const over = await put({ platform: 'win32' });
  assert.deepEqual([over.status, over.data.code], [409, 'TOO_MANY_PLACES'], over.text);
  assert.equal((await put({})).status, 200, 'a place that already has its picture is still compared and offered');
  // The workspace's total: one row that says it holds nearly all of it.
  await query('DELETE FROM step_looks WHERE action_id = $1 AND device LIKE $2', [run.action.id, 'device-%']);
  await query('UPDATE step_looks SET bytes = $2 WHERE action_id = $1', [run.action.id, LOOK_ORG_MAX_BYTES - 10]);
  const full = await put({ platform: 'win32' });
  assert.deepEqual([full.status, full.data.code], [409, 'LOOKS_FULL'], full.text);
  // Another workspace is not affected by this one being full.
  const E = await workspace('epsilon');
  const theirs = await runOn(E);
  assert.equal((await api(`/runs/${theirs.runId}/looks/${theirs.action.id}`, { method: 'PUT', token: E.key, headers: theirs.fence, body: { sequence: 2, engine: 'chromium', platform: 'darwin', png: grey.toString('base64') } })).data.first, true);
  await theirs.end('completed'); await run.end('completed');
});

// Pictures of the whole page, top to bottom,
// are counted in what the workspace keeps. The window's picture and a part's do not (the 300 MB alone).
test('pictures of the whole page are counted in what the workspace keeps, each once', async () => {
  const W = await workspace('whole', [{ value: JSON.stringify({ target: '', ignore: [], strictness: 'normal', whole: true }) }, { value: JSON.stringify({ target: '', ignore: [], strictness: 'normal' }) }]);
  const orgId = (await query('SELECT p.org_id FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = $1', [W.testId])).rows[0].org_id;
  const tall = png(8, 40, [200, 200, 200]), changed = png(8, 40, [220, 30, 30]);
  const offer = (r, n, picture) => api(`/runs/${r.runId}/looks/${r.actions[n - 1].id}`, { method: 'PUT', token: W.key, headers: r.fence, body: { sequence: n, ...where, png: picture.toString('base64') } });
  const run = async () => { const r = await runOn(W); const { rows: [j] } = await query('SELECT payload FROM jobs WHERE run_id = $1', [r.runId]); return { ...r, actions: j.payload.actions }; };
  const wholePages = async () => (await usageService.storedBytes(orgId)).wholePages;
  assert.equal(await wholePages(), 0);

  const first = await run();
  assert.equal((await offer(first, 2, tall)).data.first, true);
  assert.equal((await offer(first, 3, grey)).data.first, true);
  // The first picture is the accepted one and this run's: counted once. The window's is not counted.
  assert.equal(await wholePages(), tall.length);
  const stored = await usageService.storedBytes(orgId);
  assert.equal(stored.total, stored.screenshots + stored.networkLogs + tall.length);
  await first.end('completed');

  // A picture that differs is this run's offer: kept with the run, counted; accepted, it is counted once.
  const second = await run();
  await offer(second, 2, changed);
  assert.equal(await wholePages(), tall.length + changed.length);
  assert.equal((await api(`/runs/${second.runId}/looks-of/2/accept`, { method: 'POST', token: W.token, body: {} })).status, 200);
  assert.equal(await wholePages(), changed.length + tall.length, 'the first run still keeps its picture; the second is the accepted one, once');
  await second.end('failed');
});
