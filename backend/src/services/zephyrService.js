// Results to Zephyr: an owner or admin gives the workspace's key for Zephyr's API (made under their
// profile picture in Jira, "Zephyr API keys") and its region, and chooses the Zephyr projects results
// go to. Each batch that finishes afterwards becomes a test cycle in each chosen project its tests
// belong to, with one execution for each test case ("TT-T12") it ran: the worst of its runs (several
// browsers, devices or data rows are one execution). A single run (no batch) is an execution of its
// own in a cycle of the day of its project ("Replayable: single runs, <date>"). The rules are in
// lib/zephyr.js.
//
// What must never happen, and what prevents it:
//  1. "Pass" for anything that did not pass. The status is decided by the runs' outcomes as the
//     traceability page judges them (lib/traceability.js), the worst of them, never by the absence
//     of a failure: a test case that failed in Firefox and passed in Chromium is "Fail".
//  2. A result on the wrong test case, project or cycle, or in a project nobody chose. The test case
//     is the test's own key, the project is that key's and must be chosen; the cycles belong to the
//     key they were made with: another key (another site) gets cycles of its own.
//  3. A result sent twice. A batch is taken by one process at a time; each run is marked when sent;
//     a call whose end is not known (no answer) is looked for in Zephyr before it is made again.
//  4. A result lost to a passing error. Only Zephyr's refusal (400, 404) is final; anything else
//     leaves the batch to be taken up again ten minutes later.
//  5. The key in an answer, a log or an export. It is kept encrypted and said to nobody.
//  6. An address from outside called. The four regions are Zephyr's; a redirect is an error.
//  7. A test case made or changed. We create cycles and executions only.
import crypto from 'crypto';
import { query } from '../db/connection.js';
import { encrypt, decrypt } from '../lib/crypto.js';
import { logger } from '../lib/log.js';
import { REGIONS, commentOf, commentOfMany, cycleName, isCaseKey, isProject, isToken, projectOf, statusFor, worstOf } from '../lib/zephyr.js';
import { batchName } from '../lib/batchName.js';
import { runOutcome } from './traceabilityService.js';
import { dashboardUrl } from './notificationService.js';

export const TIMES = { every: 60_000, answer: 10_000, retryMinutes: 10, sendMs: 5 * 60_000 };
const MOST_BYTES = 2_000_000, CASE_KEY = '^[A-Z][A-Z0-9_]{0,19}-T[0-9]{1,9}$';
const fail = (status, code, message) => Object.assign(new Error(message), { status, code });
const down = () => fail(502, 'ZEPHYR_DOWN', 'Zephyr does not answer at the moment. Try again in a minute.');
const mayChoose = (role) => role === 'owner' || role === 'admin';
const keyIdOf = (region, token) => crypto.createHash('sha256').update(`${region}:${token}`).digest('hex').slice(0, 16);

/** Zephyr is there in every workspace (each connects with its own Zephyr key). */
export async function availableTo(orgId) {
  return !!orgId;
}

// Fixed addresses; another only on a developer's own computer, for the tests.
let bases = REGIONS;
export function useServer(url) {
  if (process.env.NODE_ENV === 'production') throw new Error('not in production');
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) throw new Error('only an address of this computer');
  bases = Object.fromEntries(Object.keys(REGIONS).map(r => [r, `${url}/${r}/v2`]));
}
if (process.env.ZEPHYR_TEST_SERVER && process.env.NODE_ENV !== 'production') useServer(process.env.ZEPHYR_TEST_SERVER);

/** One call of Zephyr. Nothing of a request or an answer is logged: both may hold a customer's words. */
async function ask(region, token, path, { method = 'GET', body = null } = {}) {
  const abort = new AbortController(), timer = setTimeout(() => abort.abort(), TIMES.answer);
  try {
    const res = await fetch(`${bases[region]}${path}`, { method, redirect: 'error', signal: abort.signal, headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    if (text.length > MOST_BYTES) throw down();
    let data = null; try { data = JSON.parse(text); } catch { /* none */ }
    return { status: res.status, data };
  } catch (err) { throw err.code === 'ZEPHYR_DOWN' ? err : down(); }
  finally { clearTimeout(timer); }
}
// What an answer means for what was asked: done, refused for good, the key is over, or not known yet.
const verdict = (status) => (status === 200 || status === 201 ? 'ok' : status === 400 || status === 404 ? 'refused' : status === 401 || status === 403 ? 'key' : 'later');

// ── Settings ─────────────────────────────────────────────────────────────────
/** Whether results go to Zephyr, where, to which projects, and why not. Never the key. */
export async function state(orgId, { role = null } = {}) {
  if (!(await availableTo(orgId))) return { available: false, on: false };
  const { rows: [s] } = await query('SELECT z.region, z.created_at, z.stopped, z.sent_at, z.projects, u.name, u.email FROM zephyr_settings z LEFT JOIN users u ON u.id = z.set_by WHERE z.org_id = $1', [orgId]);
  if (!s) return { available: true, on: false, canChange: mayChoose(role) };
  return {
    available: true, on: !s.stopped && s.projects.length > 0, region: s.region, since: s.created_at, sentAt: s.sent_at, projects: s.projects, canChange: mayChoose(role),
    stopped: s.stopped ? { code: s.stopped, words: 'Zephyr did not take the key any more. An owner or admin gives a new one; what finished meanwhile (up to 30 days) is sent then.' } : null,
    ...(mayChoose(role) ? { by: s.name || s.email || null } : {}),
  };
}

const WHERE_KEY = 'In Jira: Settings, General settings, Apps, Zephyr API Access Tokens (or your profile picture, Zephyr API Access Tokens), then Create access token.';
/**
 * The key, checked with Zephyr before it is kept. The region asked first is `region`; a key it does not
 * take is tried in the other three, and the one that takes it is kept (a key belongs to one region).
 * The projects chosen stay.
 */
export async function save(orgId, userId, role, { region, token } = {}) {
  if (!mayChoose(role)) throw fail(403, 'ZEPHYR_ADMIN_ONLY', 'An owner or admin of this workspace connects Zephyr.');
  if (!(await availableTo(orgId))) throw fail(404, 'ZEPHYR_OFF', 'Zephyr is not available here.');
  if (region != null && !Object.hasOwn(REGIONS, region)) throw fail(400, 'ZEPHYR_REGION', 'Choose where your Zephyr data lives: US, EU, Australia or Germany.');
  if (!isToken(token)) throw fail(400, 'ZEPHYR_KEY', `Paste the access token from Zephyr. ${WHERE_KEY}`);
  // A region that does not answer is passed over: the key may be another's. Only when none took it and
  // one did not answer is it Zephyr that is down.
  let found = null, silent = false;
  for (const r of [region || 'us', ...Object.keys(REGIONS).filter(x => x !== (region || 'us'))]) {
    const a = await ask(r, token.trim(), '/projects?maxResults=1').catch((err) => { if (err.code === 'ZEPHYR_DOWN') return { status: 0 }; throw err; });
    if (a.status === 200) { found = r; break; }
    if (a.status !== 401 && a.status !== 403) silent = true;
  }
  if (!found && silent) throw down();
  if (!found) throw fail(400, 'ZEPHYR_KEY', `Zephyr did not take this token in any region. Check that it is a Zephyr API access token, copied whole. ${WHERE_KEY}`);
  region = found;
  // A new key keeps the time Zephyr was first connected: what waited while the old one failed is sent now.
  await query(
    `INSERT INTO zephyr_settings (org_id, region, token_enc, set_by) VALUES ($1, $2, $3, $4)
     ON CONFLICT (org_id) DO UPDATE SET region = $2, token_enc = $3, set_by = $4, stopped = NULL`, [orgId, region, encrypt(token.trim()), userId]);
  return state(orgId, { role });
}

/** The Zephyr projects the key reaches, with how many test cases of each the tests here are linked to. */
export async function projectsToChoose(orgId, role) {
  if (!mayChoose(role)) throw fail(403, 'ZEPHYR_ADMIN_ONLY', 'An owner or admin of this workspace chooses the projects.');
  const { rows: [z] } = await query('SELECT region, token_enc, projects FROM zephyr_settings WHERE org_id = $1', [orgId]);
  if (!z) throw fail(409, 'ZEPHYR_NOT_CONNECTED', 'Connect Zephyr first.');
  const r = await ask(z.region, decrypt(z.token_enc), '/projects?maxResults=100');
  if (r.status === 401 || r.status === 403) throw fail(409, 'ZEPHYR_KEY', 'Zephyr did not take the key. Give a new one.');
  if (r.status !== 200 || !Array.isArray(r.data?.values)) throw down();
  const { rows } = await query(
    `SELECT upper(trim(s.test_case_key)) AS k, count(*)::int AS n FROM sessions s JOIN projects p ON p.id = s.project_id
      WHERE p.org_id = $1 AND upper(trim(s.test_case_key)) ~ '${CASE_KEY}' GROUP BY 1`, [orgId]);
  const linked = new Map(); for (const x of rows) { const p = projectOf(x.k); linked.set(p, (linked.get(p) || 0) + 1); }
  const chosen = new Set(z.projects);
  return r.data.values.map(v => v?.key).filter(isProject).slice(0, 100).sort().map(k => ({ key: k, testCases: linked.get(k) || 0, chosen: chosen.has(k) }));
}

/** The projects results go to (the whole list): only ones the key reaches. */
export async function chooseProjects(orgId, role, projects) {
  if (!Array.isArray(projects) || projects.length > 50 || !projects.every(isProject)) throw fail(400, 'ZEPHYR_PROJECTS', 'Choose up to 50 Zephyr projects.');
  const can = new Set((await projectsToChoose(orgId, role)).map(p => p.key)), not = projects.filter(p => !can.has(p));
  if (not.length) throw fail(400, 'ZEPHYR_PROJECTS', `Zephyr does not show ${not.join(', ')} with this key.`);
  await query('UPDATE zephyr_settings SET projects = $2 WHERE org_id = $1', [orgId, [...new Set(projects)].sort()]);
  return state(orgId, { role });
}

export async function remove(orgId, role) {
  if (!mayChoose(role)) throw fail(403, 'ZEPHYR_ADMIN_ONLY', 'An owner or admin of this workspace disconnects Zephyr.');
  const { rowCount } = await query('DELETE FROM zephyr_settings WHERE org_id = $1', [orgId]);
  return { removed: rowCount > 0 };
}

// ── Test cases with no test yet ──────────────────────────────────────────────
// The test cases of the chosen projects that no test of this workspace has as its own: what is left to
// record. Zephyr is read at most every few minutes a workspace (the list is kept in memory, never
// stored); what is linked is looked at each time, so a key put on a test leaves the list at once.
export const TO_RECORD = { keepMs: 5 * 60_000, perProject: 1000, page: 100, most: 2000 };
const read = new Map(); // orgId → { sig, at, cases: [{ key, name }], more }
const nameOf = (v) => (typeof v === 'string' ? v.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').trim().slice(0, 200) : '');
export async function toRecord(orgId) {
  if (!(await availableTo(orgId))) throw fail(404, 'ZEPHYR_OFF', 'Zephyr is not available here.');
  const { rows: [z] } = await query('SELECT region, token_enc, projects FROM zephyr_settings WHERE org_id = $1', [orgId]);
  if (!z || !z.projects?.length) return { on: false, cases: [], more: false };
  const token = decrypt(z.token_enc), sig = `${keyIdOf(z.region, token)}|${z.projects.join(',')}`;
  let got = read.get(orgId);
  if (!got || got.sig !== sig || got.at < Date.now() - TO_RECORD.keepMs) {
    const cases = []; let more = false;
    for (const project of z.projects) {
      for (let at = 0; ; at += TO_RECORD.page) {
        if (at >= TO_RECORD.perProject) { more = true; break; }
        const r = await ask(z.region, token, `/testcases?projectKey=${encodeURIComponent(project)}&maxResults=${TO_RECORD.page}&startAt=${at}`);
        if (r.status === 401 || r.status === 403) throw fail(409, 'ZEPHYR_KEY', 'Zephyr did not take the key. An owner or admin gives a new one under Settings, Zephyr.');
        if (r.status === 400 || r.status === 404) break; // a project gone from Zephyr: nothing of it to record
        if (r.status !== 200 || !Array.isArray(r.data?.values)) throw down();
        for (const v of r.data.values) {
          const key = typeof v?.key === 'string' ? v.key.trim().toUpperCase() : '';
          if (isCaseKey(key) && projectOf(key) === project) cases.push({ key, name: nameOf(v.name) });
        }
        if (r.data.isLast !== false || r.data.values.length < TO_RECORD.page) break;
      }
    }
    got = { sig, at: Date.now(), cases, more };
    read.set(orgId, got);
  }
  const { rows } = await query(
    `SELECT DISTINCT upper(trim(s.test_case_key)) AS k FROM sessions s JOIN projects p ON p.id = s.project_id WHERE p.org_id = $1 AND s.test_case_key IS NOT NULL`, [orgId]);
  const linked = new Set(rows.map(x => x.k));
  const left = got.cases.filter(c => !linked.has(c.key));
  return { on: true, projects: z.projects, cases: left.slice(0, TO_RECORD.most), more: got.more || left.length > TO_RECORD.most, checkedAt: new Date(got.at).toISOString() };
}
/** For the tests: Zephyr is read again on the next ask. */
export const forgetRead = () => read.clear();

// ── Sending ──────────────────────────────────────────────────────────────────
let busy = false;
/** One round: batches that finished since Zephyr was connected and are not sent yet. → how many executions were sent */
export async function round() {
  if (busy) return 0;
  busy = true;
  try {
    const { rows } = await query(
      `SELECT b.id, b.org_id FROM run_batches b JOIN zephyr_settings z ON z.org_id = b.org_id JOIN organizations o ON o.id = b.org_id
        WHERE z.stopped IS NULL AND cardinality(z.projects) > 0 AND b.status IN ('completed', 'failed') AND b.stopped_at IS NULL AND b.completed_at > z.created_at AND b.completed_at > NOW() - interval '30 days'
          AND (b.zephyr IS NULL OR (b.zephyr->>'state' = 'sending' AND (b.zephyr->>'at')::timestamptz < NOW() - ($1 || ' minutes')::interval))
        ORDER BY b.completed_at LIMIT 10`, [String(TIMES.retryMinutes)]);
    let sent = 0;
    for (const b of rows) sent += await sendBatch(b.org_id, b.id).catch((err) => { logger.warn('zephyr batch not sent', { batchId: b.id, error: err.code || err.name }); return 0; });
    const { rows: orgs } = await query(
      'SELECT z.org_id FROM zephyr_settings z JOIN organizations o ON o.id = z.org_id WHERE z.stopped IS NULL AND cardinality(z.projects) > 0 AND (z.singles_lock_until IS NULL OR z.singles_lock_until < NOW()) LIMIT 50');
    for (const { org_id } of orgs) sent += await sendSingles(org_id).catch((err) => { logger.warn('zephyr single runs not sent', { orgId: org_id, error: err.code || err.name }); return 0; });
    const { rows: linking } = await query(
      `SELECT DISTINCT z.org_id FROM zephyr_settings z JOIN organizations o ON o.id = z.org_id JOIN projects p ON p.org_id = z.org_id JOIN sessions s ON s.project_id = p.id JOIN runs r ON r.session_id = s.id
        WHERE z.stopped IS NULL AND cardinality(z.projects) > 0 AND r.zephyr_execution_id IS NOT NULL AND r.completed_at > NOW() - interval '7 days' LIMIT 50`);
    for (const { org_id } of linking) await linkBugs(org_id).catch((err) => logger.warn('zephyr bug links not made', { orgId: org_id, error: err.code || err.name }));
    return sent;
  } finally { busy = false; }
}

const mark = (runIds, what) => query(`UPDATE runs SET zephyr_execution = $2 WHERE id = ANY($1::uuid[]) AND (zephyr_execution IS NULL OR zephyr_execution = 'UNSURE')`, [runIds, what]);
// The execution the runs became, and the key it was made with: their bugs are linked to it (linkBugs).
const sentAs = (runIds, id, keyId) => (/^\d{1,18}$/.test(String(id ?? '')) ? query('UPDATE runs SET zephyr_execution_id = $2, zephyr_key_id = $3 WHERE id = ANY($1::uuid[])', [runIds, String(id), keyId]) : null);

/** One finished batch to Zephyr. → how many executions were sent */
export async function sendBatch(orgId, batchId) {
  if (!(await availableTo(orgId))) return 0;
  const { rows: [z] } = await query('SELECT region, token_enc, stopped, projects FROM zephyr_settings WHERE org_id = $1', [orgId]);
  if (!z || z.stopped || !z.projects.length) return 0;
  // Taken by one process: one not being sent, or whose sending has not moved for ten minutes.
  const { rows: [b] } = await query(
    `UPDATE run_batches SET zephyr = jsonb_build_object('state', 'sending', 'at', NOW(), 'cycles', COALESCE(zephyr->'cycles', '{}'::jsonb), 'keyId', zephyr->'keyId')
      WHERE id = $1 AND org_id = $2 AND status IN ('completed', 'failed')
        AND (zephyr IS NULL OR (zephyr->>'state' = 'sending' AND (zephyr->>'at')::timestamptz < NOW() - ($3 || ' minutes')::interval))
      RETURNING id, tag, story, jira_scope, saved_batch_name, created_at, zephyr`, [batchId, orgId, String(TIMES.retryMinutes)]);
  if (!b) return 0;
  const token = decrypt(z.token_enc), keyId = keyIdOf(z.region, token), began = Date.now();
  // Cycles made with another key (another site, another region) are not this one's.
  const cycles = b.zephyr?.keyId === keyId ? { ...(b.zephyr?.cycles || {}) } : {};
  const save = () => query(`UPDATE run_batches SET zephyr = jsonb_build_object('state', 'sending', 'at', NOW(), 'cycles', $2::jsonb, 'keyId', $3::text) WHERE id = $1`, [b.id, JSON.stringify(cycles), keyId]);
  await save();
  let sent = 0, later = false, stopped = null;
  try {
    const { rows: runs } = await query(
      `SELECT r.id, r.started_at, r.completed_at, upper(trim(s.test_case_key)) AS case_key, r.zephyr_execution FROM runs r JOIN sessions s ON s.id = r.session_id
        WHERE r.batch_id = $1 AND r.status IN ('completed', 'failed') AND upper(trim(s.test_case_key)) ~ '${CASE_KEY}'
          AND (r.zephyr_execution IS NULL OR r.zephyr_execution = 'UNSURE') ORDER BY r.id LIMIT 20000`, [b.id]);
    const cases = new Map();
    for (const r of runs) { if (!cases.has(r.case_key)) cases.set(r.case_key, []); cases.get(r.case_key).push(r); }
    const ids = (list) => list.map(r => r.id);
    for (const project of [...new Set([...cases.keys()].map(projectOf))].sort()) {
      const own = [...cases].filter(([k]) => projectOf(k) === project);
      if (!z.projects.includes(project)) { for (const [, list] of own) await mark(ids(list), 'NOT_CHOSEN'); continue; }
      // The project's own names for the statuses: one that is not there is not guessed.
      const st = await ask(z.region, token, `/statuses?projectKey=${encodeURIComponent(project)}&statusType=TEST_EXECUTION&maxResults=50`).catch(() => ({ status: 0 }));
      const sv = verdict(st.status);
      if (sv === 'key') { stopped = 'ZEPHYR_KEY'; break; }
      if (sv === 'refused') { for (const [, list] of own) await mark(ids(list), 'NO_PROJECT'); continue; }
      if (sv === 'later' || !Array.isArray(st.data?.values)) { later = true; continue; }
      const names = st.data.values.map(v => v?.name).filter(n => typeof n === 'string');
      // The cycle: made once; one whose making was not answered is looked for by its name first.
      // (Until 2026-12-29 a batch plan's cycle had the name of its tag or "All tests": one in the making then is still found.)
      const name = cycleName(batchName(b), b.created_at), before = cycleName(batchName({ ...b, saved_batch_name: null }), b.created_at);
      if (cycles[project] === 'UNSURE') {
        let found = null;
        for (let at = 0; at < 500 && !found; at += 100) {
          const l = await ask(z.region, token, `/testcycles?projectKey=${encodeURIComponent(project)}&maxResults=100&startAt=${at}`).catch(() => ({ status: 0 }));
          if (l.status !== 200 || !Array.isArray(l.data?.values)) { later = true; break; }
          found = l.data.values.find(c => (c?.name === name || c?.name === before) && typeof c.key === 'string')?.key ?? null;
          if (l.data.values.length < 100 || l.data.isLast) break;
        }
        if (later) continue;
        if (found) cycles[project] = found; else delete cycles[project];
        await save();
      }
      if (!cycles[project]) {
        let c;
        try { c = await ask(z.region, token, '/testcycles', { method: 'POST', body: { projectKey: project, name, description: `Batch ${dashboardUrl()}/batches/${b.id}` } }); }
        catch { cycles[project] = 'UNSURE'; await save(); later = true; continue; }
        const cv = verdict(c.status);
        if (cv === 'key') { stopped = 'ZEPHYR_KEY'; break; }
        if (cv === 'refused') { for (const [, list] of own) await mark(ids(list), 'NO_CYCLE'); continue; }
        const key = cv === 'ok' && typeof c.data?.key === 'string' && /^[A-Z][A-Z0-9_]*-R\d+$/.test(c.data.key) ? c.data.key : null;
        if (!key) { cycles[project] = 'UNSURE'; await save(); later = true; continue; }
        cycles[project] = key; await save();
      }
      for (const [caseKey, list] of own) {
        if (Date.now() - began > TIMES.sendMs) { later = true; break; }
        await save();
        const outcomes = []; for (const r of list) outcomes.push(await runOutcome(r.id));
        const worst = worstOf(outcomes), statusName = statusFor(worst, names);
        if (!statusName) { await mark(ids(list), 'NO_STATUS'); continue; }
        // One that may have been sent already: looked for first.
        if (list.some(r => r.zephyr_execution === 'UNSURE')) {
          const l = await ask(z.region, token, `/testexecutions?projectKey=${encodeURIComponent(project)}&testCycle=${encodeURIComponent(cycles[project])}&testCase=${encodeURIComponent(caseKey)}&maxResults=1`).catch(() => ({ status: 0 }));
          if (l.status !== 200 || !Array.isArray(l.data?.values)) { later = true; continue; }
          if (l.data.values.length) { await mark(ids(list), 'SENT'); await sentAs(ids(list), l.data.values[0]?.id, keyId); sent += 1; continue; }
        }
        const starts = list.map(r => r.started_at && new Date(r.started_at).getTime()).filter(Boolean), ends = list.map(r => r.completed_at && new Date(r.completed_at).getTime()).filter(Boolean);
        const ms = list.length === 1 && starts.length && ends.length ? Math.max(0, ends[0] - starts[0]) : undefined;
        const comment = list.length === 1 ? commentOf(worst, `${dashboardUrl()}/runs/${list[0].id}/results`) : commentOfMany(outcomes, `${dashboardUrl()}/batches/${b.id}`);
        let e;
        try { e = await ask(z.region, token, '/testexecutions', { method: 'POST', body: { projectKey: project, testCaseKey: caseKey, testCycleKey: cycles[project], statusName, automated: true, ...(ms !== undefined ? { executionTime: ms } : {}), ...(ends.length ? { actualEndDate: new Date(Math.max(...ends)).toISOString() } : {}), comment } }); }
        catch { await mark(ids(list), 'UNSURE'); later = true; continue; }
        const ev = verdict(e.status);
        if (ev === 'key') { stopped = 'ZEPHYR_KEY'; break; }
        if (ev === 'ok') { await mark(ids(list), 'SENT'); await sentAs(ids(list), e.data?.id, keyId); sent += 1; }
        else if (ev === 'refused') await mark(ids(list), 'REFUSED');
        else { await mark(ids(list), 'UNSURE'); later = true; }
      }
      if (stopped) break;
    }
  } catch (err) { later = true; throw err; }
  finally {
    if (stopped) await query('UPDATE zephyr_settings SET stopped = $2 WHERE org_id = $1', [orgId, stopped]).catch(() => {});
    // Done: 'sent'. Stopped, or anything to try again: 'sending', taken up again ten minutes later.
    const state = stopped || later ? 'sending' : 'sent';
    await query(`UPDATE run_batches SET zephyr = jsonb_build_object('state', $2::text, 'at', NOW(), 'cycles', $3::jsonb, 'keyId', $4::text) WHERE id = $1`, [b.id, state, JSON.stringify(cycles), keyId]).catch(() => {});
    if (sent) await query('UPDATE zephyr_settings SET sent_at = NOW() WHERE org_id = $1', [orgId]).catch(() => {});
  }
  return sent;
}

// ── Single runs ──────────────────────────────────────────────────────────────
/** The cycle of the day of a project for single runs: its key, 'KEY' (the key is over), 'REFUSED', or null (later). */
async function dayCycle(orgId, keyId, region, token, project, day) {
  const keep = (cycle) => query(
    `INSERT INTO zephyr_cycles (org_id, key_id, project, day, cycle) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (org_id, key_id, project, day) DO UPDATE SET cycle = $5`, [orgId, keyId, project, day, cycle]);
  const { rows: [c] } = await query('SELECT cycle FROM zephyr_cycles WHERE org_id = $1 AND key_id = $2 AND project = $3 AND day = $4', [orgId, keyId, project, day]);
  if (c && c.cycle !== 'UNSURE') return c.cycle;
  const name = `Replayable: single runs, ${day}`;
  // One whose making was not answered: looked for by its name before another is made.
  if (c?.cycle === 'UNSURE') {
    for (let at = 0; at < 500; at += 100) {
      const l = await ask(region, token, `/testcycles?projectKey=${encodeURIComponent(project)}&maxResults=100&startAt=${at}`).catch(() => ({ status: 0 }));
      if (l.status !== 200 || !Array.isArray(l.data?.values)) return null;
      const found = l.data.values.find(x => x?.name === name && typeof x.key === 'string')?.key;
      if (found) { await keep(found); return found; }
      if (l.data.values.length < 100 || l.data.isLast) break;
    }
  }
  let r;
  try { r = await ask(region, token, '/testcycles', { method: 'POST', body: { projectKey: project, name, description: `Single runs of Replayable tests on ${day} (UTC)` } }); }
  catch { await keep('UNSURE'); return null; }
  const v = verdict(r.status);
  if (v === 'key') return 'KEY';
  if (v === 'refused') return 'REFUSED';
  const key = v === 'ok' && typeof r.data?.key === 'string' && /^[A-Z][A-Z0-9_]*-R\d+$/.test(r.data.key) ? r.data.key : null;
  await keep(key || 'UNSURE');
  return key;
}

/** Single runs of Zephyr test cases, each an execution in the cycle of its day. → how many were sent */
export async function sendSingles(orgId) {
  if (!(await availableTo(orgId))) return 0;
  // One process at a time for a workspace's single runs.
  const { rows: [z] } = await query(
    `UPDATE zephyr_settings SET singles_lock_until = NOW() + interval '10 minutes'
      WHERE org_id = $1 AND stopped IS NULL AND cardinality(projects) > 0 AND (singles_lock_until IS NULL OR singles_lock_until < NOW())
      RETURNING region, token_enc, projects, created_at`, [orgId]);
  if (!z) return 0;
  const token = decrypt(z.token_enc), keyId = keyIdOf(z.region, token), began = Date.now();
  let sent = 0, stopped = null;
  try {
    const { rows } = await query(
      `SELECT r.id, r.started_at, r.completed_at, upper(trim(s.test_case_key)) AS case_key, r.zephyr_execution
         FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id
        WHERE p.org_id = $1 AND r.batch_id IS NULL AND r.status IN ('completed', 'failed') AND r.completed_at > $2 AND r.completed_at > NOW() - interval '30 days'
          AND upper(trim(s.test_case_key)) ~ '${CASE_KEY}' AND (r.zephyr_execution IS NULL OR r.zephyr_execution = 'UNSURE')
        ORDER BY r.completed_at LIMIT 100`, [orgId, z.created_at]);
    // The project's own status names, once a round: null when Zephyr does not know the project, undefined to try later.
    const names = new Map();
    for (const r of rows) {
      if (Date.now() - began > TIMES.sendMs) break;
      const project = projectOf(r.case_key);
      if (!z.projects.includes(project)) { await mark([r.id], 'NOT_CHOSEN'); continue; }
      if (!names.has(project)) {
        const st = await ask(z.region, token, `/statuses?projectKey=${encodeURIComponent(project)}&statusType=TEST_EXECUTION&maxResults=50`).catch(() => ({ status: 0 }));
        const sv = verdict(st.status);
        if (sv === 'key') { stopped = 'ZEPHYR_KEY'; break; }
        names.set(project, sv === 'refused' ? null : sv === 'ok' && Array.isArray(st.data?.values) ? st.data.values.map(v => v?.name).filter(n => typeof n === 'string') : undefined);
      }
      const known = names.get(project);
      if (known === null) { await mark([r.id], 'NO_PROJECT'); continue; }
      if (known === undefined) continue;
      const cycle = await dayCycle(orgId, keyId, z.region, token, project, new Date(r.completed_at).toISOString().slice(0, 10));
      if (cycle === 'KEY') { stopped = 'ZEPHYR_KEY'; break; }
      if (cycle === 'REFUSED') { await mark([r.id], 'NO_CYCLE'); continue; }
      if (!cycle) continue;
      const outcome = await runOutcome(r.id), statusName = statusFor(outcome, known);
      if (!statusName) { await mark([r.id], 'NO_STATUS'); continue; }
      const url = `${dashboardUrl()}/runs/${r.id}/results`;
      // One that may have been sent already: its comment holds this run's own address.
      if (r.zephyr_execution === 'UNSURE') {
        const l = await ask(z.region, token, `/testexecutions?projectKey=${encodeURIComponent(project)}&testCycle=${encodeURIComponent(cycle)}&testCase=${encodeURIComponent(r.case_key)}&maxResults=100`).catch(() => ({ status: 0 }));
        if (l.status !== 200 || !Array.isArray(l.data?.values)) continue;
        const was = l.data.values.find(e => typeof e?.comment === 'string' && e.comment.includes(`/runs/${r.id}/results`));
        if (was) { await mark([r.id], 'SENT'); await sentAs([r.id], was.id, keyId); sent += 1; continue; }
      }
      const ms = r.started_at && r.completed_at ? Math.max(0, new Date(r.completed_at) - new Date(r.started_at)) : undefined;
      let e;
      try { e = await ask(z.region, token, '/testexecutions', { method: 'POST', body: { projectKey: project, testCaseKey: r.case_key, testCycleKey: cycle, statusName, automated: true, ...(ms !== undefined ? { executionTime: ms } : {}), ...(r.completed_at ? { actualEndDate: new Date(r.completed_at).toISOString() } : {}), comment: commentOf(outcome, url) } }); }
      catch { await mark([r.id], 'UNSURE'); continue; }
      const ev = verdict(e.status);
      if (ev === 'key') { stopped = 'ZEPHYR_KEY'; break; }
      if (ev === 'ok') { await mark([r.id], 'SENT'); await sentAs([r.id], e.data?.id, keyId); sent += 1; } else if (ev === 'refused') await mark([r.id], 'REFUSED'); else await mark([r.id], 'UNSURE');
    }
  } finally {
    await query(`UPDATE zephyr_settings SET singles_lock_until = NULL${stopped ? ', stopped = $2' : ''}${sent ? ', sent_at = NOW()' : ''} WHERE org_id = $1`, stopped ? [orgId, stopped] : [orgId]).catch(() => {});
  }
  return sent;
}

// ── Bugs on executions ───────────────────────────────────────────────────────
// Each Jira bug of a failed test is linked to that test's execution in the cycle, so the cycle shows the
// failure with its bug: one made from the run (by hand, or asked for when its batch started), and the
// open one a run was found to fail by again (still open, the same failure or the same cause). Zephyr
// links an issue by Jira's own number, which Replayable keeps for the bugs it makes or asks Jira about.
//  1. A link twice. Each pair is taken once (zephyr_bug_links); one whose sending did not end clearly is
//     looked for in Zephyr before it is sent again.
//  2. A link to another site's execution. Only executions made with the key the workspace has now.
//  3. A bug of another workspace. The bug's test is in the same workspace as the run's.
//  4. A bug of another Jira site: Jira's numbers are a site's own, so the same number on another site
//     is another issue. Linked only when Zephyr's key names the site Replayable's Jira is connected to
//     (a Zephyr key is a JWT whose context names its site; seen so on a real key 2026-12-03).
export const LINKS = { most: 50, days: 7 };
export function siteOfKey(token) {
  try {
    const p = JSON.parse(Buffer.from(String(token).split('.')[1] || '', 'base64url').toString('utf8'));
    const u = new URL(p?.context?.baseUrl);
    return u.protocol === 'https:' ? u.host.toLowerCase() : null;
  } catch { return null; }
}
export async function linkBugs(orgId) {
  if (!(await availableTo(orgId))) return 0;
  const { rows: [z] } = await query('SELECT region, token_enc, stopped, projects FROM zephyr_settings WHERE org_id = $1', [orgId]);
  if (!z || z.stopped || !z.projects.length) return 0;
  const token = decrypt(z.token_enc), keyId = keyIdOf(z.region, token);
  const { rows: [site] } = await query('SELECT url, cloud_id FROM jira_sites WHERE org_id = $1', [orgId]);
  let jiraHost = null; try { jiraHost = new URL(site?.url).host.toLowerCase(); } catch { /* no site */ }
  if (!jiraHost || siteOfKey(token) !== jiraHost) return 0;
  const { rows } = await query(
    `SELECT DISTINCT r.zephyr_execution_id AS execution, b.issue_id AS issue, l.state
       FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id
       JOIN test_bugs b ON b.issue_id IS NOT NULL AND b.issue_site = $5 AND (b.run_id = r.id OR (r.autobug ~ '^(STILL_OPEN|DUPLICATE|SAME_AS):' AND b.bug_key = substring(r.autobug from position(':' in r.autobug) + 1)))
       JOIN sessions bs ON bs.id = b.session_id JOIN projects bp ON bp.id = bs.project_id AND bp.org_id = p.org_id
       LEFT JOIN zephyr_bug_links l ON l.org_id = p.org_id AND l.key_id = $2 AND l.execution_id = r.zephyr_execution_id AND l.issue_id = b.issue_id
      WHERE p.org_id = $1 AND r.zephyr_execution_id IS NOT NULL AND r.zephyr_key_id = $2 AND r.completed_at > NOW() - ($4 || ' days')::interval
        AND (l.state IS NULL OR l.state = 'unsure' OR (l.state = 'sending' AND l.at < NOW() - interval '10 minutes'))
      LIMIT $3`, [orgId, keyId, LINKS.most, String(LINKS.days), site.cloud_id]);
  let linked = 0;
  const keep = (x, state) => query('UPDATE zephyr_bug_links SET state = $5, at = NOW() WHERE org_id = $1 AND key_id = $2 AND execution_id = $3 AND issue_id = $4', [orgId, keyId, x.execution, x.issue, state]);
  for (const x of rows) {
    // Taken by one process: a new pair, or one that did not end clearly.
    const { rowCount } = x.state == null
      ? await query("INSERT INTO zephyr_bug_links (org_id, key_id, execution_id, issue_id) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", [orgId, keyId, x.execution, x.issue])
      : await query("UPDATE zephyr_bug_links SET state = 'sending', at = NOW() WHERE org_id = $1 AND key_id = $2 AND execution_id = $3 AND issue_id = $4 AND (state = 'unsure' OR (state = 'sending' AND at < NOW() - interval '10 minutes'))", [orgId, keyId, x.execution, x.issue]);
    if (!rowCount) continue;
    if (x.state != null) {
      const g = await ask(z.region, token, `/testexecutions/${x.execution}/links`).catch(() => ({ status: 0 }));
      if (g.status !== 200 || !Array.isArray(g.data?.issues)) { await keep(x, 'unsure'); continue; }
      if (g.data.issues.some(i => String(i?.issueId) === String(x.issue))) { await keep(x, 'linked'); linked += 1; continue; }
    }
    let r;
    try { r = await ask(z.region, token, `/testexecutions/${x.execution}/links/issues`, { method: 'POST', body: { issueId: Number(x.issue) } }); }
    catch { await keep(x, 'unsure'); continue; }
    // Not allowed for this execution or this issue (403), or either is gone: that pair only, for good.
    if (r.status === 401) { await keep(x, 'unsure'); await query("UPDATE zephyr_settings SET stopped = 'ZEPHYR_KEY' WHERE org_id = $1", [orgId]).catch(() => {}); break; }
    const state = r.status === 200 || r.status === 201 ? 'linked' : [400, 403, 404].includes(r.status) ? 'refused' : 'unsure';
    await keep(x, state); if (state === 'linked') linked += 1;
  }
  return linked;
}

export function startZephyr() {
  setInterval(() => { round().catch((err) => logger.warn('zephyr round failed', { error: err.name })); }, TIMES.every).unref();
}
