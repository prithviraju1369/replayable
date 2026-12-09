// The live view of a cloud agent run, through the real app and the real database: who may
// get a ticket, what a ticket opens and what it does not, who may send pictures, what is
// refused, and that the held events request answers when the runner reports.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app, isFrameTraffic } from '../app.js';
import { query } from '../db/connection.js';
import { relay, liveKeyFor, isJpeg } from './agentLive.js';
import * as cloud from './agentCloudService.js';

const RUNNER_KEY = process.env.RUNNER_KEY;

const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const stamp = Date.now().toString(36);
const emails = [], streams = [];

after(async () => {
  for (const s of streams) s.destroy();
  await new Promise(r => { server.close(r); server.closeAllConnections?.(); });
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]);
  const ids = rows.map(r => r.id);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
  await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]);
  await query('DELETE FROM users WHERE id = ANY($1)', [ids]);
});

async function api(path, { method = 'GET', token, body, headers = {}, raw = null } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { ...(raw ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: raw || (body ? JSON.stringify(body) : undefined) });
  return { status: res.status, data: await res.json().catch(() => ({})), headers: res.headers };
}
const PASSWORD = 'a strong password';
async function freshOrg(label, plan = 'pro') {
  const email = `e2e-live-${label}-${stamp}@example.test`; emails.push(email);
  const r = await api('/auth/register', { method: 'POST', body: { email, password: PASSWORD, orgName: `Live ${label} ${stamp}` } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const p = await api('/projects', { method: 'POST', token: r.data.token, body: { name: 'Shop' } });
  return { token: r.data.token, org: r.data.org, user: r.data.user, email, projectId: (p.data.project || p.data).id };
}
async function join(org, label, role) {
  const email = `e2e-live-${label}-${stamp}@example.test`; emails.push(email);
  const inv = await api('/orgs/current/invitations', { method: 'POST', token: org.token, body: { email, role } });
  assert.equal(inv.status, 201, JSON.stringify(inv.data));
  const acc = await api(`/auth/invitations/${inv.data.token}/accept`, { method: 'POST', body: { password: PASSWORD, name: label } });
  assert.equal(acc.status, 200, JSON.stringify(acc.data));
  return { token: acc.data.token, email };
}
const jpeg = (size = 3000, mark = 7) => { const b = Buffer.alloc(size, mark); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[size - 2] = 0xff; b[size - 1] = 0xd9; return b; };
const frame = (runId, body, { key = RUNNER_KEY, liveKey = liveKeyFor(runId), type = 'image/jpeg', extra = {} } = {}) =>
  api(`/agent/cloud/${runId}/frame`, { method: 'POST', token: key, raw: body, headers: { 'Content-Type': type, ...(liveKey ? { 'X-Live-Key': liveKey } : {}), ...extra } });

// Opens the stream like an <img> would (no sign-in header) and collects the pictures.
function watch(runId, ticket) {
  return new Promise((resolve) => {
    const req = http.get(`${base}/api/agent/cloud/${runId}/live?ticket=${encodeURIComponent(ticket)}`, (res) => {
      const seen = { status: res.statusCode, type: res.headers['content-type'], buffering: res.headers['x-accel-buffering'], cache: res.headers['cache-control'], pictures: [], ended: false, req };
      let buf = Buffer.alloc(0);
      res.on('data', (d) => {
        buf = Buffer.concat([buf, d]);
        for (;;) {
          const head = buf.indexOf('\r\n\r\n'); if (head < 0) break;
          const m = /Content-Length: (\d+)/.exec(buf.subarray(0, head).toString()); if (!m) { buf = buf.subarray(head + 4); continue; }
          const start = head + 4, end = start + Number(m[1]); if (buf.length < end) break;
          seen.pictures.push(Buffer.from(buf.subarray(start, end))); buf = buf.subarray(end);
        }
      });
      res.on('end', () => { seen.ended = true; }); res.on('close', () => { seen.ended = true; });
      if (res.statusCode !== 200) res.resume();
      resolve(seen);
    });
    streams.push(req);
    req.on('error', () => {});
  });
}
const until = async (fn, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise(r => setTimeout(r, 20)); } return false; };

let ada, runId, bob, grace;
test('setup: a person starts a cloud run and a runner has taken it', async () => {
  assert.ok(RUNNER_KEY, 'RUNNER_KEY is set for this suite');
  ada = await freshOrg('ada');
  const started = await api('/agent/cloud', { method: 'POST', token: ada.token, body: { instruction: 'Buy a hat', targetUrl: 'https://shop.example/', projectId: ada.projectId } });
  assert.equal(started.status, 201, JSON.stringify(started.data));
  runId = started.data.run.id;
  // Taken directly, not through POST /claim: that hands out the OLDEST waiting run of the
  // whole database, which on a shared one could be somebody else's.
  await query(`UPDATE agent_cloud_runs SET status = 'running', claimed_at = NOW(), last_seen_at = NOW(), worker = 'e2e' WHERE id = $1`, [runId]);
});

test('the answer to a claim carries the key to send that run\'s pictures, and nobody else\'s', async () => {
  const realQuery = cloud.deps.query, realClaim = cloud.deps.claimQuery;
  const id = '5e0c2a11-93b7-4d6f-a1b2-0c9d8e7f6a55';
  cloud.deps.claimQuery = async () => ({ rows: [{ id, org_id: ada.org.id, user_id: ada.user.id, project_id: ada.projectId, instruction: 'x', target_url: 'https://shop.example/', vars: null }] });
  cloud.deps.query = async (sql, params) => (/FROM users u JOIN memberships/.test(sql) ? { rows: [{ email: ada.email, role: 'owner' }] } : realQuery(sql, params));
  try {
    const run = await cloud.claim('e2e');
    assert.equal(run.liveKey, liveKeyFor(id));
    assert.notEqual(run.liveKey, liveKeyFor(runId));
  } finally { cloud.deps.query = realQuery; cloud.deps.claimQuery = realClaim; }
});

test('the person the run belongs to gets a ticket, and the stream it opens carries the runner\'s pictures', async () => {
  const t = await api(`/agent/cloud/${runId}/view-ticket`, { method: 'POST', token: ada.token });
  assert.equal(t.status, 200); assert.match(t.data.ticket, /^qa_view_/); assert.equal(t.data.expiresIn, 30);
  assert.equal(t.headers.get('cache-control'), 'no-store');
  assert.equal((await frame(runId, jpeg(3000, 1))).status, 204);
  const seen = await watch(runId, t.data.ticket);
  assert.equal(seen.status, 200);
  assert.match(seen.type, /^multipart\/x-mixed-replace; boundary=/);
  assert.equal(seen.buffering, 'no'); assert.match(seen.cache, /no-store/);
  assert.ok(await until(() => seen.pictures.length === 1), 'the picture already there arrives at once');
  const sent = await frame(runId, jpeg(4000, 2));
  assert.equal(sent.status, 204); assert.equal(sent.headers.get('x-live'), 'relayed');
  assert.ok(await until(() => seen.pictures.length === 2), 'and the next one as it comes');
  assert.ok(seen.pictures.every(isJpeg)); assert.equal(seen.pictures[1].length, 4000); assert.equal(seen.pictures[1][10], 2);
  // the page learns its stream is alive from the events call it already makes
  const ev = await api(`/agent/cloud/${runId}/events?after=0&viewer=${t.data.viewer}`, { token: ada.token });
  assert.deepEqual(ev.data.live, { on: true, connected: true });
  // the same ticket a second time: no
  assert.equal((await watch(runId, t.data.ticket)).status, 403);
  seen.req.destroy();
  assert.ok(await until(async () => (await api(`/agent/cloud/${runId}/events?after=0&viewer=${t.data.viewer}`, { token: ada.token })).data.live.connected === false));
});

test('nobody else gets a ticket: another organization, a viewer of another organization, a teammate, any key, the runner\'s own session', async () => {
  bob = await freshOrg('bob');
  grace = await join(bob, 'grace', 'viewer');
  const teammate = await join(ada, 'tess', 'member');
  const ask = (token) => api(`/agent/cloud/${runId}/view-ticket`, { method: 'POST', token });
  assert.equal((await ask(bob.token)).status, 404, 'an owner of another organization');
  assert.ok([403, 404].includes((await ask(grace.token)).status), 'a viewer of another organization');
  assert.equal((await ask(teammate.token)).status, 404, 'a run belongs to the person who started it, as its events do');
  assert.equal((await api(`/agent/cloud/${runId}/events?after=0`, { token: teammate.token })).status, 404, '(the events route says the same)');
  assert.equal((await ask(null)).status, 401, 'nobody');

  for (const kind of ['org', 'ci', 'worker']) {
    const k = await api('/orgs/current/api-keys', { method: 'POST', token: ada.token, body: { name: `live ${kind}`, kind } });
    assert.equal(k.status, 201, JSON.stringify(k.data));
    const r = await ask(k.data.token);
    assert.equal(r.status, 403, `a ${kind} key of the same organization: ${JSON.stringify(r.data)}`);
  }
  assert.equal((await ask(RUNNER_KEY)).status, 403, 'the system key is not a person');
  assert.equal((await ask(process.env.QA_DASHBOARD_KEY)).status, 403, 'nor is a legacy key');
  // the session the runner holds for this very run may report the run, not watch it
  const { signJwt } = await import('../lib/tokens.js');
  const scoped = signJwt({ sub: ada.user.id, org: ada.org.id, role: 'owner', email: ada.email, scope: 'agent-run', run: runId }, { ttlSeconds: 600 });
  const s = await ask(scoped);
  assert.equal(s.status, 403); assert.equal(s.data.code, 'KEY_SCOPE');
});

test('a ticket is a key to that one stream and nothing else', async () => {
  const t = (await api(`/agent/cloud/${runId}/view-ticket`, { method: 'POST', token: ada.token })).data.ticket;
  // not a session: no route that asks who you are knows it
  for (const path of [`/agent/cloud/${runId}/events?after=0`, '/agent/cloud/current', '/auth/me', '/projects', `/agent/cloud/${runId}/shot/1`]) {
    assert.equal((await api(path, { token: t })).status, 401, path);
    assert.equal((await api(`${path}${path.includes('?') ? '&' : '?'}ticket=${encodeURIComponent(t)}`)).status, 401, `${path} with the ticket in the address`);
  }
  assert.equal((await api(`/agent/cloud/${runId}/command`, { method: 'POST', token: t, body: { cmd: 'stop' } })).status, 401);
  // still good for its own stream after all that (it was never used up by being shown elsewhere)
  const ok = await watch(runId, t); assert.equal(ok.status, 200); ok.req.destroy();

  // for another run: refused, and used up by the attempt
  const bobRun = await api('/agent/cloud', { method: 'POST', token: bob.token, body: { instruction: 'Look', targetUrl: 'https://shop.example/', projectId: bob.projectId } });
  assert.equal(bobRun.status, 201, JSON.stringify(bobRun.data));
  const mine = (await api(`/agent/cloud/${runId}/view-ticket`, { method: 'POST', token: ada.token })).data.ticket;
  assert.equal((await watch(bobRun.data.run.id, mine)).status, 403, 'a ticket for one run does not open another');
  assert.equal((await watch(runId, mine)).status, 403, 'and it is gone');
  // made up, empty, mangled
  for (const bad of ['', 'qa_view_made-up', t.slice(0, -2), 'null']) assert.equal((await watch(runId, bad)).status, 403);
  assert.equal((await watch('not-a-run', t)).status, 403);
  await api(`/agent/cloud/${bobRun.data.run.id}/command`, { method: 'POST', token: bob.token, body: { cmd: 'stop' } });
});

test('a ticket is good for thirty seconds', async () => {
  const t = (await api(`/agent/cloud/${runId}/view-ticket`, { method: 'POST', token: ada.token })).data.ticket;
  const real = Date.now;
  Date.now = () => real() + 31000;
  try { assert.equal((await watch(runId, t)).status, 403, 'expired'); } finally { Date.now = real; }
  assert.equal((await watch(runId, t)).status, 403, 'and not good again afterwards');
});

test('only the runner that took the run sends pictures: the system key AND the run\'s own key', async () => {
  assert.equal((await frame(runId, jpeg(), { key: ada.token })).status, 404, 'the person the run belongs to');
  assert.equal((await frame(runId, jpeg(), { key: null })).status, 401, 'nobody');
  assert.equal((await frame(runId, jpeg(), { key: process.env.QA_DASHBOARD_KEY })).status, 404, 'a legacy key');
  assert.equal((await frame(runId, jpeg(), { liveKey: null })).status, 403, 'the system key without the run\'s key');
  assert.equal((await frame(runId, jpeg(), { liveKey: liveKeyFor('7c1d3e90-5a44-4f0e-8a6b-2f9d1c0e4b77') })).status, 403, 'the key of another run');
  // a run that is not being done: no pictures, even with the right keys
  const idle = '7c1d3e90-5a44-4f0e-8a6b-2f9d1c0e4b77';
  assert.equal((await frame(idle, jpeg())).status, 410);
});

test('a picture that is too large, or is not a JPEG, is refused; too many a second are dropped', async () => {
  const before = relay.stats(runId).frames;
  assert.equal((await frame(runId, jpeg(relay.limits.maxFrameBytes + 1))).status, 413);
  assert.equal((await frame(runId, Buffer.alloc(3 * 1024 * 1024, 1))).status, 413);
  assert.equal((await frame(runId, Buffer.from('<svg onload=alert(1)>'.repeat(20)))).status, 415, 'JPEG by name only');
  assert.equal((await frame(runId, JSON.stringify({ data_url: 'data:image/jpeg;base64,AAAA' }), { type: 'application/json' })).status, 415);
  assert.equal((await frame(runId, Buffer.from('GIF89a'.repeat(100)), { type: 'image/gif' })).status, 415);
  assert.equal(relay.stats(runId).frames, before, 'none of them was relayed');
  await new Promise(r => setTimeout(r, 1050));
  const answers = await Promise.all(Array.from({ length: 40 }, (_, i) => frame(runId, jpeg(2000, i + 1))));
  assert.ok(answers.every(a => a.status === 204));
  const relayed = answers.filter(a => a.headers.get('x-live') === 'relayed').length;
  assert.equal(relayed, relay.limits.maxFps, `${relayed} of 40 in one second were relayed`);
  assert.equal(answers.filter(a => a.headers.get('x-live') === 'dropped').length, 40 - relay.limits.maxFps);
  assert.equal(relay.stats(runId).held, 2000, 'and one picture is held, not forty');
});

test('pictures do not count against the API limit, and only the runner key on that one route is let past it', () => {
  const req = (path, method, token) => ({ path, method, headers: { authorization: token ? `Bearer ${token}` : '' } });
  const p = `/agent/cloud/${runId}/frame`;
  assert.equal(isFrameTraffic(req(p, 'POST', 'RK'), ['RK']), true);
  assert.equal(isFrameTraffic(req(p, 'POST', 'someone'), ['RK']), false);
  assert.equal(isFrameTraffic(req(p, 'POST', ''), ['RK']), false);
  assert.equal(isFrameTraffic(req(p, 'GET', 'RK'), ['RK']), false);
  assert.equal(isFrameTraffic(req(`/agent/cloud/${runId}/sync`, 'POST', 'RK'), ['RK']), false);
  assert.equal(isFrameTraffic(req(`/agent/cloud/${runId}/live`, 'POST', 'RK'), ['RK']), false);
  assert.equal(isFrameTraffic(req(p, 'POST', 'RK'), [undefined]), false);
});

test('no picture of the live view is ever in the database', async () => {
  const run = (await query('SELECT * FROM agent_cloud_runs WHERE id = $1', [runId])).rows[0];
  assert.equal(run.last_shot, null, 'the still picture of the run is a different thing and none was sent');
  assert.equal((await query('SELECT COUNT(*)::int AS n FROM agent_cloud_shots WHERE run_id = $1', [runId])).rows[0].n, 0);
  assert.equal((await query('SELECT COUNT(*)::int AS n FROM agent_cloud_events WHERE run_id = $1', [runId])).rows[0].n, 0);
  assert.ok(JSON.stringify(run).length < 3000, 'and the run\'s row holds nothing of that size');
});

test('the events request waits for news: it answers when the runner reports, not at the next poll', async () => {
  const sync = (events) => api(`/agent/cloud/${runId}/sync`, { method: 'POST', token: RUNNER_KEY, body: { events } });
  const t0 = Date.now();
  const asked = api(`/agent/cloud/${runId}/events?after=0&wait=10`, { token: ada.token });
  await new Promise(r => setTimeout(r, 300));
  const said = Date.now();
  await sync([{ type: 'STATUS', payload: { state: 'thinking', step: 1 } }]);
  const r = await asked;
  const late = Date.now() - said;
  assert.equal(r.status, 200); assert.equal(r.data.waited, true);
  assert.deepEqual(r.data.events.map(e => [e.type, e.payload.state]), [['STATUS', 'thinking']]);
  assert.ok(Date.now() - t0 >= 300 && late < 250, `answered ${late} ms after the runner said it`);
  // with nothing new it comes back empty when the time is up; without `wait` at once, as before
  const t1 = Date.now();
  const none = await api(`/agent/cloud/${runId}/events?after=${r.data.events[0].seq}&wait=1`, { token: ada.token });
  assert.deepEqual(none.data.events, []); assert.ok(Date.now() - t1 >= 900);
  const t2 = Date.now();
  const old = await api(`/agent/cloud/${runId}/events?after=${r.data.events[0].seq}`, { token: ada.token });
  assert.equal(old.data.waited, false); assert.ok(Date.now() - t2 < 500);
  // a stream that came or went is news too
  const t3 = Date.now();
  const flip = await api(`/agent/cloud/${runId}/events?after=${r.data.events[0].seq}&wait=10&ls=00`, { token: ada.token });
  assert.equal(flip.data.live.on, true); assert.ok(Date.now() - t3 < 500, 'the page thought the stream was off; it is told at once that it is on');
});

test('when the run ends its viewers are let go and no more pictures are taken', async () => {
  const t = (await api(`/agent/cloud/${runId}/view-ticket`, { method: 'POST', token: ada.token })).data.ticket;
  const seen = await watch(runId, t);
  assert.equal(seen.status, 200);
  await api(`/agent/cloud/${runId}/sync`, { method: 'POST', token: RUNNER_KEY, body: { events: [{ type: 'DISCARDED', payload: {} }] } });
  assert.ok(await until(() => seen.ended), 'the stream closes');
  assert.equal((await frame(runId, jpeg())).status, 410);
  assert.equal((await api(`/agent/cloud/${runId}/view-ticket`, { method: 'POST', token: ada.token })).status, 404, 'no ticket for a run that is over');
  assert.equal(await cloud.isRunning(runId), false);
});
