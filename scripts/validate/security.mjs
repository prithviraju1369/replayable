// Attack-style checks against the live backend for the holes found in the November 2026
// security review. Each one is the attack itself; it must fail.
import { api, newOrg, addMember, makeSession, db, dbRow, testCase, finish, cleanup, ENV, API } from './suite.mjs';
const raw = (method, path, token, body) => fetch(API + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }).then(async r => ({ http: r.status, data: await r.json().catch(() => ({})), headers: r.headers }));

const victim = await newOrg('victim'), attacker = await newOrg('attacker');
const vs = await makeSession(victim, 'victim session'); const as = await makeSession(attacker, 'attacker session');
const env = await api('POST', '/environments', { name: 'victim-env' }, victim.token); const envId = (env.data.environment || env.data).id;
await api('PUT', `/environments/${envId}/variables/API_TOKEN`, { value: 'victim-secret-value' }, victim.token);

await testCase('S1', 'Invitation cannot be used to sign in as an existing user', async (t) => {
  const inv = await api('POST', '/orgs/current/invitations', { email: victim.email, role: 'member' }, attacker.token);
  t.check('attacker can invite the victim\'s address (normal)', inv.http === 201 && !!inv.data.token, JSON.stringify(inv.data).slice(0, 120));
  const acc = await api('POST', `/auth/invitations/${inv.data.token}/accept`, { password: 'whatever-123', name: 'x' });
  t.check('accepting it without being signed in gives NO session for the existing account', acc.http === 409 && !acc.data.token, `${acc.http} ${JSON.stringify(acc.data).slice(0, 160)}`);
  const join = await api('POST', `/auth/invitations/${inv.data.token}/join`, {}, attacker.token);
  t.check('another signed-in user cannot use it either', join.http === 403, `${join.http} ${JSON.stringify(join.data).slice(0, 120)}`);
  const real = await api('POST', `/auth/invitations/${inv.data.token}/join`, {}, victim.token);
  t.check('the invited person, signed in, can join', real.http === 200, `${real.http} ${JSON.stringify(real.data).slice(0, 120)}`);
  const fresh = await api('POST', '/orgs/current/invitations', { email: `check+new${Date.now()}@example.com`, role: 'member' }, attacker.token);
  if (fresh.http === 201) { const a2 = await api('POST', `/auth/invitations/${fresh.data.token}/accept`, { password: 'a-good-password-1', name: 'New' }); t.check('a brand-new address still creates its account from the link', a2.http === 200 && !!a2.data.token, a2.http); }
});

await testCase('S2', 'Tenant isolation holds for odd-cased, encoded and malformed paths', async (t) => {
  const enc = (id) => '%' + id.charCodeAt(0).toString(16) + id.slice(1);
  const tries = [
    ['GET', `/api/Projects/${vs.projectId}`], ['GET', `/api/PROJECTS/${vs.projectId}`], ['GET', `/api/projects/${enc(vs.projectId)}`],
    ['GET', `/api/Sessions/${vs.sid}`], ['GET', `/api/sessions/${enc(vs.sid)}`], ['GET', `/api/sessions//${vs.sid}`], ['GET', `/api/sessions/./${vs.sid}`],
    ['POST', `/api/Sessions/${vs.sid}/run`, { execution: 'browser' }], ['DELETE', `/api/Projects/${vs.projectId}`], ['GET', `/api/Environments/${envId}/variables`],
  ];
  for (const [m, p, b] of tries) { const r = await raw(m, p, attacker.token, b); t.check(`${m} ${p.replace(/[0-9a-f-]{36}/, ':id').slice(0, 40)} → ${r.http}`, [400, 404].includes(r.http) && !JSON.stringify(r.data).includes('victim'), JSON.stringify(r.data).slice(0, 140)); }
  t.check('victim\'s project and session still exist', dbRow(`select count(*) from projects where id='${vs.projectId}'`)[0] === '1' && (await api('GET', `/sessions/${vs.sid}`, undefined, victim.token)).okHttp);
  const wkey = (await api('POST', '/orgs/current/api-keys', { name: 'w', kind: 'worker' }, attacker.token)).data.token;
  const w = await raw('GET', `/api/Runs/${vs.sid}`, wkey); t.check('a worker key gets nothing from odd-cased paths', [400, 403, 404].includes(w.http), w.http);
});

await testCase('S3', 'Ids hidden in the request body are checked too', async (t) => {
  const a = await api('PATCH', `/sessions/${as.sid}`, { default_environment_id: envId }, attacker.token);
  t.check('cannot attach another organization\'s environment to my session', a.http === 404, `${a.http} ${JSON.stringify(a.data).slice(0, 100)}`);
  const run = await api('POST', `/sessions/${as.sid}/run`, { execution: 'browser', environmentId: envId }, attacker.token);
  t.check('cannot run with another organization\'s environment (its secrets stay put)', run.http === 404 && !JSON.stringify(run.data).includes('victim-secret-value'), `${run.http} ${JSON.stringify(run.data).slice(0, 120)}`);
  const acts = (await api('GET', `/sessions/${as.sid}`, undefined, attacker.token)).data; const ids = (acts.actions || acts.session?.actions || []).map(x => x.id);
  const copy = await api('POST', `/sessions/${as.sid}/copy-steps`, { actionIds: ids.slice(0, 1), target: { mode: 'existing', sessionId: vs.sid } }, attacker.token);
  t.check('cannot copy steps into another organization\'s session', copy.http === 404, `${copy.http} ${JSON.stringify(copy.data).slice(0, 120)}`);
  const copy2 = await api('POST', `/sessions/${as.sid}/copy-steps`, { actionIds: ids.slice(0, 1), target: { mode: 'new', projectId: vs.projectId, title: 'x' } }, attacker.token);
  t.check('cannot copy steps into another organization\'s project', copy2.http === 404, `${copy2.http} ${JSON.stringify(copy2.data).slice(0, 120)}`);
  const split = await api('POST', `/sessions/${as.sid}/split`, { cutPoints: [1], targetProjectIds: [vs.projectId, vs.projectId] }, attacker.token);
  t.check('cannot split into another organization\'s project', split.http === 404, `${split.http} ${JSON.stringify(split.data).slice(0, 120)}`);
});

await testCase('S5', 'Evidence uploads are images only and nothing uploaded can run as a page', async (t) => {
  const wkey = (await api('POST', '/orgs/current/api-keys', { name: 'w2', kind: 'worker' }, attacker.token)).data.token;
  const reg = await api('POST', '/workers/register', { name: 'sec', kind: 'local', hostname: 'sec', version: '1' }, wkey);
  const run = await api('POST', `/sessions/${as.sid}/run`, { execution: 'local' }, attacker.token);
  const lease = await api('POST', `/workers/${reg.data.worker.id}/lease`, { runId: run.data.run?.id }, wkey); const job = lease.data.job;
  if (!t.check('set-up: a job of my own is leased', !!job, JSON.stringify(lease.data).slice(0, 160))) return;
  const up = (name, bytes, type) => fetch(`${API}/api/workers/jobs/${job.id}/screenshots/${name}`, { method: 'POST', headers: { Authorization: `Bearer ${wkey}`, 'Content-Type': type, 'X-Job-Id': job.id, 'X-Job-Attempt': String(job.attempts) }, body: bytes }).then(async r => ({ http: r.status, data: await r.json().catch(() => ({})) }));
  const html = Buffer.from('<html><script>alert(document.domain)</script></html>');
  t.check('an .html upload is refused', (await up('x.html', html, 'image/png')).http === 400);
  t.check('an .svg upload is refused', (await up('x.svg', Buffer.from('<svg onload="alert(1)"/>'), 'image/png')).http === 400);
  t.check('HTML renamed to .png is refused by its content', (await up('x.png', html, 'image/png')).http === 400);
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex'); const ok = await up('step-001.png', png, 'image/png');
  t.check('a real PNG is accepted', ok.http === 201, `${ok.http} ${JSON.stringify(ok.data).slice(0, 120)}`);
  t.check('a picture does not open by its bare address', (await fetch(`${API}/api/screenshots/${job.run_id}/step-001.png`)).status === 401);
  const served = await fetch(`${API}/api/screenshots/${job.run_id}/step-001.png`, { headers: { Authorization: `Bearer ${attacker.token}` } });
  t.check('evidence is served with nosniff and a sandboxing policy', served.headers.get('x-content-type-options') === 'nosniff' && /sandbox/.test(served.headers.get('content-security-policy') || ''), `${served.status} ${served.headers.get('content-security-policy')}`);
  t.check('nothing but images is served from the evidence path', (await fetch(`${API}/api/screenshots/${job.run_id}/x.html`, { headers: { Authorization: `Bearer ${attacker.token}` } })).status === 404);
  await api('POST', `/workers/jobs/${job.id}/complete`, { status: 'failed', error: 'security check' }, wkey, { 'X-Job-Id': job.id, 'X-Job-Attempt': String(job.attempts) });
  const payload = dbRow(`select payload::text from jobs where id='${job.id}'`)[0];
  t.check('after the job ends its row no longer holds variables, headers or credentials', !/"variables"|"basicAuth"|"requestHeaders"|"figmaConfig"/.test(payload), payload.slice(0, 200));
});

await testCase('S6', 'A removed or demoted member loses access at once', async (t) => {
  const m = await addMember(victim); t.check('member can work', (await api('GET', '/projects', undefined, m.token)).okHttp);
  const me = await api('GET', '/auth/me', undefined, m.token); const uid = me.data.user.id;
  const promote = await api('PATCH', `/orgs/current/members/${uid}`, { role: 'admin' }, victim.token); t.check('promoted to admin', promote.okHttp, JSON.stringify(promote.data).slice(0, 100));
  t.check('the same token now carries the new role (can list API keys)', (await api('GET', '/orgs/current/api-keys', undefined, m.token)).okHttp);
  await api('PATCH', `/orgs/current/members/${uid}`, { role: 'member' }, victim.token);
  t.check('demoted: the same token can no longer manage keys', (await api('GET', '/orgs/current/api-keys', undefined, m.token)).http === 403);
  await api('DELETE', `/orgs/current/members/${uid}`, undefined, victim.token);
  t.check('removed: the same token is refused entirely', (await api('GET', '/projects', undefined, m.token)).http === 401);
});

await testCase('S7', 'Headers and sign-in limits', async (t) => {
  const r = await fetch(`${API}/api/auth/config`);
  t.check('nosniff, frame denial and no x-powered-by', r.headers.get('x-content-type-options') === 'nosniff' && r.headers.get('x-frame-options') === 'DENY' && !r.headers.get('x-powered-by'), JSON.stringify([...r.headers].filter(([k]) => /^x-/.test(k))));
  const login = await fetch(`${API}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'nobody@example.com', password: 'x' }) });
  t.check('sign-in routes carry their own rate limit', !!login.headers.get('ratelimit-limit') || !!login.headers.get('ratelimit'), JSON.stringify([...login.headers].filter(([k]) => /ratelimit/.test(k))));
});

const failed = finish(); if (!process.argv.includes('--keep')) cleanup(); process.exit(failed ? 1 : 0);
