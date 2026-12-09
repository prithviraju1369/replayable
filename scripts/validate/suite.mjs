// Shared helpers for the check scripts here: our API, the database, and a small case runner.
import fs from 'fs'; import crypto from 'crypto'; import { execSync } from 'child_process';
export const PLAT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
export const ENV = Object.fromEntries(fs.readFileSync(PLAT + '/.env', 'utf8').split('\n').filter(l => /^[A-Z0-9_]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
export const API = process.env.QA_API_URL || `http://localhost:${ENV.BACKEND_PORT || 5001}`;
export const DASH = (ENV.DASHBOARD_URL || 'http://localhost:3000').replace(/\/$/, '');
export const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export async function api(method, path, body, token, headers = {}) {
  const r = await fetch(API + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
  let data = {}; try { data = await r.json(); } catch { /* no body */ }
  return { http: r.status, okHttp: r.ok, data };
}
export function db(sql) {
  return execSync(`docker exec -i $(cd ${PLAT} && docker compose ps -q postgres) psql -U qa -d replayable -At`, { input: sql, cwd: PLAT }).toString().trim();
}
export const dbRow = (sql) => { const out = db(sql); return out ? out.split('\n')[0].split('|') : null; };

let seq = 0;
export async function newOrg(label = 'org') {
  const stamp = `${Date.now().toString(36)}${(seq++).toString(36)}`;
  const email = `check+${stamp}@example.com`, password = `Check-${stamp}!9`;
  const r = await api('POST', '/auth/register', { email, password, name: `Check ${label}`, orgName: `Check test ${label} ${stamp}` });
  if (!r.okHttp) throw new Error('register failed ' + JSON.stringify(r.data));
  return { email, password, token: r.data.token, orgId: r.data.org.id, userId: r.data.user.id, label };
}
export async function addMember(org, role = 'member') {
  const stamp = `${Date.now().toString(36)}${(seq++).toString(36)}`;
  const inv = await api('POST', '/orgs/current/invitations', { email: `check+m${stamp}@example.com`, role }, org.token);
  if (!inv.okHttp) return { refused: inv };
  const acc = await api('POST', `/auth/invitations/${inv.data.token}/accept`, { password: `Member-${stamp}!9`, name: 'Member' });
  return { token: acc.data.token, http: acc.http };
}

export async function until(fn, { timeout = 30000, every = 1500 } = {}) { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > timeout) return null; await sleep(every); } }

// ---- case runner -----------------------------------------------------------------------
export const results = [];
export async function testCase(id, name, fn) {
  const rec = { id, name, status: 'pass', checks: [], notes: [] };
  const t = { check(label, cond, detail = '') { rec.checks.push({ label, ok: !!cond, detail: cond ? '' : String(detail).slice(0, 300) }); if (!cond) rec.status = 'FAIL'; return !!cond; }, note(text) { rec.notes.push(String(text).slice(0, 400)); }, finding(text) { rec.notes.push('FINDING: ' + String(text).slice(0, 400)); if (rec.status === 'pass') rec.status = 'finding'; } };
  const started = Date.now();
  try { await fn(t); } catch (e) { rec.status = 'FAIL'; rec.checks.push({ label: 'ran without error', ok: false, detail: String(e.message).slice(0, 300) }); }
  rec.ms = Date.now() - started; results.push(rec);
  const mark = rec.status === 'pass' ? '✓' : rec.status === 'finding' ? '◆' : '✗';
  console.log(`${mark} ${id} ${name} (${rec.checks.filter(c => c.ok).length}/${rec.checks.length} checks, ${Math.round(rec.ms / 1000)}s)`);
  for (const c of rec.checks.filter(c => !c.ok)) console.log(`     ✗ ${c.label} :: ${c.detail}`);
  for (const n of rec.notes) console.log(`     · ${n}`);
  return rec;
}
export function finish(file) {
  const by = (s) => results.filter(r => r.status === s).length;
  console.log(`\n${results.length} cases: ${by('pass')} passed, ${by('finding')} with findings, ${by('FAIL')} failed; ${results.reduce((n, r) => n + r.checks.length, 0)} checks`);
  if (file) fs.writeFileSync(file, JSON.stringify(results, null, 1));
  return by('FAIL');
}
export function cleanup() { db(`delete from organizations where name like 'Check test %'; delete from users where email like 'check+%@example.com';`); }


export async function makeSession(org, title = 'check session') {
  const p = await api('POST', '/projects', { name: 'Check ' + Date.now().toString(36) }, org.token);
  if (!p.okHttp) return { refused: p };
  const projectId = (p.data.project || p.data).id;
  const s = await api('POST', '/sessions', { projectId, title }, org.token); const sid = s.data.session.id;
  await api('PUT', `/sessions/${sid}/actions`, { actions: [{ sequence: 1, actionType: 'navigate', url: DASH + '/login', locatorValues: [], capturedAt: Date.now(), arrivalIndex: 1, clientId: crypto.randomUUID() }, { sequence: 2, actionType: 'assert-text-visible', url: DASH + '/login', locatorValues: [], value: 'Sign in', capturedAt: Date.now() + 1, arrivalIndex: 2, clientId: crypto.randomUUID() }] }, org.token);
  await api('PUT', `/sessions/${sid}/complete`, {}, org.token);
  return { projectId, sid };
}
export async function waitRun(org, runId, timeout = 90000) { const t = Date.now(); for (;;) { const r = await api('GET', `/runs/${runId}`, undefined, org.token); const run = r.data.run || r.data; if (['completed', 'failed'].includes(run.status)) return run; if (Date.now() - t > timeout) return run; await sleep(1500); } }
