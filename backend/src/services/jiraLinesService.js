// One line on each story in Jira, kept up to date: how many of its test cases passed, whether it is
// ready; and one on each test case that is an issue of Jira: where it passed and where it did not.
// An owner or admin turns it on as themselves, for the Jira spaces they choose; a round every half
// minute writes what changed. What the line says is in lib/jiraLines.js.
//
// What must never happen, and what prevents it:
//  1. A run waits for Jira or fails because of it. Nothing here is called when a run ends: a round
//     looks afterwards at what finished.
//  2. A line on a story of a space nobody chose. Only the chosen spaces get one, whoever linked the
//     story; a space can be chosen only when Jira names it to the person choosing; and before a line
//     about tests is written, Jira is asked where the story is now: one moved elsewhere gets none.
//  3. Lines that go on after the person they are written as left, lost their rights, their access
//     to Replayable or their connection. Each round asks again; then the lines stop and Settings
//     says why.
//  4. Jira asked again and again, or the workspace's searching stopped by it. Only a line that
//     changed is written (there is no date in it), at most MOST.writes tries a round and for at most
//     TIMES.roundMs, from a share of its own (a third of the workspace's); one Jira would not take is
//     tried again only when it changes, or a day later, and one that only said goodbye never.
//  5. Anything a site or a test says in Jira. The line is our sentence with counts.
//  6. A page that says something Jira does not show: what could not be changed is said as such.
import { query } from '../db/connection.js';
import { logger } from '../lib/log.js';
import { inviteOnly } from '../lib/access.js';
import { isSpace, lineOf, remoteLink, sentText, spaceOf, wanted } from '../lib/jiraLines.js';
import { RESULT_DAYS, storyKey } from '../lib/traceability.js';
import * as jira from './jiraService.js';
import { settle } from './accessService.js';
import { getTraceability } from './traceabilityService.js';
import { dashboardUrl } from './notificationService.js';

export const TIMES = { every: 30_000, roundMs: 120_000 };
export const MOST = { writes: 50, spaces: 20, forbiddenInARow: 3 };
const fail = (status, code, message) => Object.assign(new Error(message), { status, code });

const STOPPED = {
  JIRA_ENDED: (by) => `${by}'s Jira connection has ended. They connect again under Settings, or another owner or admin turns the lines on as themselves.`,
  JIRA_NOT_CONNECTED: (by) => `${by} is not connected to Jira any more.`,
  NOT_ADMIN: (by) => `${by} is no longer an owner or admin of this workspace.`,
  NO_ACCESS: (by) => `${by} no longer has access to Replayable.`,
  JIRA_LIMIT: () => 'The lines on stories asked Jira a lot in the last hour. They are written again in the next hour.',
  JIRA_OFF: () => 'Jira is not available here.',
};
const NOT_WRITTEN = {
  NOT_FOUND: 'Jira does not show it under this key: it may have been moved or deleted, or the person the lines are written as may not see it.',
  MOVED: 'Jira has it under another key now, or in a space that is not chosen. Link the test to the key it has now.',
  JIRA_FORBIDDEN: 'Jira does not let the person the lines are written as link issues there.',
  REFUSED: 'Jira did not take the line.',
};

// ── Settings ─────────────────────────────────────────────────────────────────
/**
 * Whether lines are written, where, and since when they were checked. Owners and admins also see
 * whose connection writes them and which stories Jira would not take.
 */
export async function linesState(orgId, { userId = null, role = null } = {}) {
  const { rows: [s] } = await query(
    `SELECT j.lines_by, j.lines_spaces, j.lines_checked_at, j.lines_stopped, u.name, u.email FROM jira_sites j LEFT JOIN users u ON u.id = j.lines_by WHERE j.org_id = $1`, [orgId]);
  const admin = jira.mayChoose(role), by = s?.name || s?.email || 'The person who turned them on';
  const refused = async () => (await query('SELECT kind, story_key, failed FROM jira_lines WHERE org_id = $1 AND failed IS NOT NULL ORDER BY failed_at DESC LIMIT 20', [orgId])).rows.map(b => ({ key: b.story_key, kind: b.kind, why: NOT_WRITTEN[b.failed] || 'Jira answered with an error.' }));
  // Off: owners and admins still see the lines Jira would not let us change; they stay as they were.
  if (!s?.lines_by) return { on: false, closing: false, spaces: [], checkedAt: null, stopped: null, ...(s && admin ? { notWritten: await refused() } : {}) };
  const out = {
    on: s.lines_spaces.length > 0, closing: s.lines_spaces.length === 0, spaces: s.lines_spaces, checkedAt: s.lines_checked_at,
    // Why they stopped names a person: owners and admins only.
    stopped: !s.lines_stopped ? null : admin || s.lines_stopped === 'JIRA_LIMIT' ? { code: s.lines_stopped, words: (STOPPED[s.lines_stopped] || STOPPED.JIRA_OFF)(by) } : { code: 'STOPPED', words: 'The lines stopped. An owner or admin sees why under Settings, Jira.' },
  };
  if (!admin) return out;
  // A line that only says results are no longer sent is no line about tests.
  const { rows: [c] } = await query(`SELECT COUNT(*) FILTER (WHERE sent IS NOT NULL AND NOT final AND kind = 'story')::int AS stories, COUNT(*) FILTER (WHERE sent IS NOT NULL AND NOT final AND kind = 'case')::int AS cases FROM jira_lines WHERE org_id = $1`, [orgId]);
  return { ...out, by: { name: by, you: s.lines_by === userId }, written: c.stories + c.cases, writtenOn: { stories: c.stories, testCases: c.cases }, notWritten: await refused() };
}

/** The spaces of the stories and test cases linked in this workspace, as Jira names them to this person. */
export async function spacesToChoose(orgId, userId) {
  const { rows } = await query(
    `SELECT DISTINCT 'story' AS kind, jsonb_array_elements_text(s.meta->'stories') AS k FROM sessions s JOIN projects p ON p.id = s.project_id
      WHERE p.org_id = $1 AND jsonb_typeof(s.meta->'stories') = 'array'
     UNION SELECT DISTINCT 'case', s.test_case_key FROM sessions s JOIN projects p ON p.id = s.project_id WHERE p.org_id = $1 AND s.test_case_key IS NOT NULL`, [orgId]);
  const count = new Map(), of = (sp) => { if (!count.has(sp)) count.set(sp, { story: 0, case: 0 }); return count.get(sp); };
  for (const r of rows) { const sp = spaceOf(storyKey(r.k)); if (sp) of(sp)[r.kind] += 1; }
  const { rows: [site] } = await query('SELECT lines_spaces FROM jira_sites WHERE org_id = $1', [orgId]);
  for (const sp of site?.lines_spaces || []) of(sp);
  const keys = [...count.keys()].sort().slice(0, 50);
  if (!keys.length) return [];
  const qs = keys.map(k => `keys=${encodeURIComponent(k)}`).join('&');
  const r = await jira.callFor(orgId, userId, { path: `/rest/api/3/project/search?maxResults=50&${qs}`, most: 1 + keys.length, cost: (d) => 1 + (Array.isArray(d?.values) ? d.values.length : 0) });
  if (r.status !== 200 || !Array.isArray(r.data?.values)) throw fail(502, 'JIRA_DOWN', 'Jira does not answer at the moment. Try again in a minute.');
  const named = new Map(r.data.values.filter(v => isSpace(v?.key)).map(v => [v.key, typeof v.name === 'string' ? v.name.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').trim().slice(0, 120) : v.key]));
  const chosen = new Set(site?.lines_spaces || []);
  // A space Jira does not name to this person cannot be chosen by them: they would write where they cannot see.
  return keys.map(k => ({ key: k, name: named.get(k) ?? null, stories: count.get(k).story, testCases: count.get(k).case, chosen: chosen.has(k) }));
}

/** Lines on, as this person, for these spaces (the whole list). */
export async function turnOn(orgId, userId, role, spaces) {
  if (!jira.mayChoose(role)) throw fail(403, 'JIRA_ADMIN_ONLY', 'An owner or admin of this workspace turns this on.');
  if (!Array.isArray(spaces) || !spaces.length || spaces.length > MOST.spaces || !spaces.every(isSpace)) throw fail(400, 'JIRA_SPACES', `Choose between 1 and ${MOST.spaces} Jira spaces.`);
  const row = await jira.connectionOf(orgId, userId);
  if (!row || row.ended_at) throw fail(409, 'JIRA_NOT_CONNECTED', 'Connect your Jira account first: the lines are written as you.');
  const can = new Set((await spacesToChoose(orgId, userId)).filter(s => s.name !== null).map(s => s.key));
  const not = spaces.filter(s => !can.has(s));
  if (not.length) throw fail(400, 'JIRA_SPACES', `Jira does not show you ${not.join(', ')}, or no test is linked to a story there.`);
  const { rowCount } = await query(
    `UPDATE jira_sites SET lines_by = $2, lines_spaces = $3, lines_stopped = NULL, lines_due_at = NOW() WHERE org_id = $1`, [orgId, userId, [...new Set(spaces)].sort()]);
  if (!rowCount) throw fail(409, 'JIRA_NOT_CONNECTED', 'Connect Jira first.');
  return linesState(orgId, { userId, role });
}

/**
 * Lines off. Each line already written says once that results are no longer sent, then nothing is
 * written. Lines that had stopped cannot be changed any more (nobody's connection may write them):
 * they stay in Jira as they are, and the answer says so (`leftAsTheyAre`).
 */
export async function turnOff(orgId, userId, role) {
  if (!jira.mayChoose(role)) throw fail(403, 'JIRA_ADMIN_ONLY', 'An owner or admin of this workspace turns this off.');
  const { rows: [r] } = await query(
    `UPDATE jira_sites SET lines_spaces = '{}', lines_due_at = NOW(),
        lines_by = CASE WHEN lines_stopped IS NOT NULL AND lines_stopped NOT IN ('JIRA_LIMIT') THEN NULL ELSE lines_by END,
        lines_stopped = CASE WHEN lines_stopped IS NOT NULL AND lines_stopped <> 'JIRA_LIMIT' THEN NULL ELSE lines_stopped END
      WHERE org_id = $1 AND lines_by IS NOT NULL RETURNING lines_by IS NULL AS left`, [orgId]);
  return { ...(await linesState(orgId, { userId, role })), ...(r?.left ? { leftAsTheyAre: true } : {}) };
}

/** Something a line depends on changed (a link, a bug): look soon. Never fails whoever calls it. */
export const nudge = (orgId) => query('UPDATE jira_sites SET lines_due_at = NOW() WHERE org_id = $1 AND lines_by IS NOT NULL', [orgId]).catch(() => {});

// ── The rounds ───────────────────────────────────────────────────────────────
// Due: a link changed, a run finished since the last look, an hour passed (results grow old), or
// lines are being closed. Never sooner than a minute after the last look; one that stopped, an hour.
const DUE = `j.lines_by IS NOT NULL AND (j.lines_lock_until IS NULL OR j.lines_lock_until < NOW())
  AND (j.lines_checked_at IS NULL OR j.lines_checked_at < NOW() - interval '60 seconds')
  AND (j.lines_stopped IS NULL OR j.lines_checked_at < NOW() - interval '1 hour')
  AND (j.lines_checked_at IS NULL OR j.lines_due_at <= NOW() OR j.lines_checked_at < NOW() - interval '1 hour'
       OR EXISTS (SELECT 1 FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id
                   WHERE p.org_id = j.org_id AND r.completed_at > j.lines_checked_at))`;

let busy = false;
/** One round over every workspace that is due. → how many lines were written */
export async function round() {
  if (busy) return 0;
  busy = true;
  try {
    const { rows } = await query(`SELECT j.org_id FROM jira_sites j WHERE ${DUE} ORDER BY j.lines_checked_at NULLS FIRST LIMIT 20`);
    let written = 0;
    for (const { org_id } of rows) written += await linesOf(org_id).catch((err) => { logger.warn('jira lines failed', { orgId: org_id, error: err.code || err.name }); return 0; });
    return written;
  } finally { busy = false; }
}

/** Compares a workspace's stories with what Jira has, and writes what changed. → how many writes were tried */
export async function linesOf(orgId) {
  const { rows: [s] } = await query(
    `UPDATE jira_sites SET lines_lock_until = NOW() + interval '10 minutes' WHERE org_id = $1 AND lines_by IS NOT NULL AND (lines_lock_until IS NULL OR lines_lock_until < NOW())
     RETURNING lines_by, lines_spaces, NOW() AS now`, [orgId]);
  if (!s) return 0;
  const closing = s.lines_spaces.length === 0, began = Date.now();
  let stopped = null, more = false, tried = 0;
  // What Jira or our shares said: some stop the lines, the rest wait for the next round.
  const stopOn = (err) => { if (err.code in STOPPED) { stopped = err.code; if (err.code === 'JIRA_ENDED' || err.code === 'JIRA_NOT_CONNECTED') more = true; } else more = true; };
  try {
    const { rows: [m] } = await query('SELECT m.role, u.access_status FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = $1 AND m.user_id = $2', [orgId, s.lines_by]);
    if (!m || !jira.mayChoose(m.role)) { stopped = 'NOT_ADMIN'; return 0; }
    if (m.access_status === 'declined' || (inviteOnly() && m.access_status !== 'approved' && (await settle(s.lines_by)) !== 'approved')) { stopped = 'NO_ACCESS'; return 0; }
    const page = closing ? { stories: [], tests: [], days: RESULT_DAYS } : await getTraceability(orgId);
    const { rows: had } = await query('SELECT kind, story_key, sent, tried, failed, failed_at, final FROM jira_lines WHERE org_id = $1', [orgId]);
    const id = (kind, key) => `${kind} ${key}`, by = new Map(had.map(h => [id(h.kind, h.story_key), h])), dayAgo = Date.now() - 24 * 60 * 60_000;
    // A story opens on the traceability page, a test case on the page of (the first of) its tests.
    const urlOf = (kind, key, testIds) => (kind === 'story' ? `${dashboardUrl()}/traceability?story=${encodeURIComponent(key)}` : testIds?.length ? `${dashboardUrl()}/sessions/${testIds[0]}` : `${dashboardUrl()}/traceability`);
    const withBody = (kind, key, line, testIds) => ({ kind, key, line, testIds, body: remoteLink({ orgId, kind, key, line, url: urlOf(kind, key, testIds) }) });
    // A line Jira would not take: again when it changes; one about tests also a day later.
    const due = (w) => { const h = by.get(id(w.kind, w.key)), text = sentText(w.body); return h?.sent !== text && !(h?.failed && h.tried === text && (w.line.final || new Date(h.failed_at).getTime() > dayAgo)); };
    const all = wanted({ stories: page.stories, tests: page.tests || [], sent: had.filter(h => h.sent).map(h => ({ kind: h.kind, key: h.story_key })), spaces: s.lines_spaces, on: !closing, days: page.days, partial: !!page.truncated })
      .map(w => withBody(w.kind, w.key, w.line, w.testIds)).filter(due);
    const todo = all.slice(0, MOST.writes);
    more = all.length > todo.length;
    // Where each story is now. Jira answers an old key with the issue it became: only a story that is
    // still under its own key, in a chosen space, gets a line about tests.
    // now: key → { space, moved } for each that Jira named. An issue that was moved comes back under
    // its new key; which key it was asked by is found by asking for the missing ones one by one.
    const ask = [...new Set(todo.filter(w => !w.line.final).map(w => w.key))], now = new Map(), unsure = new Set();
    const where = async (keys) => {
      const r = await jira.callAutomatic(orgId, s.lines_by, { method: 'POST', path: '/rest/api/3/issue/bulkfetch', body: { issueIdsOrKeys: keys, fields: ['project'] }, most: 1 + keys.length, cost: (d) => 1 + (Array.isArray(d?.issues) ? Math.min(d.issues.length, keys.length) : 0) });
      if (r.status !== 200 || !Array.isArray(r.data?.issues)) return null;
      return r.data.issues.slice(0, keys.length).filter(i => typeof i?.key === 'string').map(i => ({ key: i.key.toUpperCase(), space: typeof i.fields?.project?.key === 'string' ? i.fields.project.key.toUpperCase() : null }));
    };
    if (ask.length) {
      let got;
      try { got = await where(ask); } catch (err) { stopOn(err); return 0; }
      if (!got) { more = true; return 0; }
      for (const i of got) if (ask.includes(i.key)) now.set(i.key, { space: i.space, moved: false });
      const missing = ask.filter(k => !now.has(k)), extra = got.filter(i => !ask.includes(i.key));
      if (missing.length === 1 && extra.length === 1) now.set(missing[0], { space: extra[0].space, moved: true });
      else if (missing.length && extra.length) {
        for (const k of missing.slice(0, 10)) {
          let one; try { one = await where([k]); } catch (err) { stopOn(err); return 0; }
          if (one?.[0]) now.set(k, { space: one[0].space, moved: one[0].key !== k });
        }
        // Not asked yet: not judged either. The next round asks them (those judged now are not due then).
        for (const k of missing.slice(10)) unsure.add(k);
      }
    }
    let forbidden = 0;
    for (let w of todo) {
      if (Date.now() - began > TIMES.roundMs) { more = true; break; }
      let moved = null;
      if (unsure.has(w.key)) { more = true; continue; }
      if (!w.line.final) {
        // None: Jira did not name it (deleted, or not to be seen by the person the lines are written as).
        const at = now.get(w.key);
        if (!at || at.moved || at.space !== spaceOf(w.key) || !s.lines_spaces.includes(at.space)) {
          const h = by.get(id(w.kind, w.key));
          await notTaken(orgId, w, at ? 'MOVED' : 'NOT_FOUND');
          // A line of ours went with it when it was moved: that line, our own, says once that
          // results are no longer sent. Nothing new is written where it went.
          if (!at || !h?.sent || h.final) continue;
          moved = w; w = withBody(w.kind, w.key, lineOf(null, { closed: true, kind: w.kind }));
        }
      }
      tried += 1;
      let r;
      try { r = await jira.callAutomatic(orgId, s.lines_by, { method: 'POST', path: `/rest/api/3/issue/${encodeURIComponent(w.key)}/remotelink`, body: w.body }); }
      catch (err) {
        // A refused goodbye after a move is noted on the line about tests: that one is not due again for a day.
        if (err.code === 'JIRA_FORBIDDEN') { await notTaken(orgId, moved || w, moved ? 'MOVED' : 'JIRA_FORBIDDEN'); if (++forbidden >= MOST.forbiddenInARow) { more = true; break; } continue; }
        stopOn(err); break;
      }
      forbidden = 0;
      if (r.status === 200 || r.status === 201) {
        await query(
          `INSERT INTO jira_lines (org_id, kind, story_key, sent, sent_at, final) VALUES ($1, $5, $2, $3, NOW(), $4)
           ON CONFLICT (org_id, kind, story_key) DO UPDATE SET sent = $3, sent_at = NOW(), final = $4, tried = NULL, failed = NULL, failed_at = NULL`, [orgId, w.key, sentText(w.body), w.line.final, w.kind]);
        // Still said to admins: the story is not where its key says.
        if (moved) await notTaken(orgId, moved, 'MOVED');
      } else await notTaken(orgId, moved || w, moved ? 'MOVED' : r.status === 404 ? 'NOT_FOUND' : r.status === 400 ? 'REFUSED' : `HTTP_${r.status}`);
    }
    return tried;
  } catch (err) { more = true; throw err; }
  finally {
    // Closing ends once every line said so, or when it cannot be said any more.
    const done = closing && ((!more && !stopped) || (!!stopped && stopped !== 'JIRA_LIMIT'));
    // Each column asks the row as it is now (an UPDATE reads the newest version of the row it
    // changes): changed meanwhile in Settings, only the lock goes and it is looked at again. A
    // connection made again while this round ran is not called ended.
    await query(
      `UPDATE jira_sites SET lines_lock_until = NULL,
          lines_checked_at = CASE WHEN lines_by = $6::uuid AND lines_spaces = $7::text[] THEN $2::timestamptz ELSE lines_checked_at END,
          lines_due_at = CASE WHEN lines_by = $6::uuid AND lines_spaces = $7::text[] AND NOT $3::boolean THEN NULL ELSE NOW() END,
          lines_stopped = CASE WHEN lines_by = $6::uuid AND lines_spaces = $7::text[]
              AND NOT COALESCE($4::varchar IN ('JIRA_ENDED', 'JIRA_NOT_CONNECTED') AND EXISTS (SELECT 1 FROM jira_connections c WHERE c.org_id = $1 AND c.user_id = $6::uuid AND c.ended_at IS NULL AND c.created_at > $2::timestamptz), false)
            THEN $4::varchar ELSE lines_stopped END,
          lines_by = CASE WHEN lines_by = $6::uuid AND lines_spaces = $7::text[] AND $5::boolean THEN NULL ELSE lines_by END
        WHERE org_id = $1`, [orgId, s.now, more, done ? null : stopped, done, s.lines_by, s.lines_spaces]).catch((err) => logger.warn('jira lines not noted', { orgId, error: err.code || err.name }));
  }
}
async function notTaken(orgId, w, why) {
  await query(
    `INSERT INTO jira_lines (org_id, kind, story_key, tried, failed, failed_at) VALUES ($1, $5, $2, $3, $4, NOW())
     ON CONFLICT (org_id, kind, story_key) DO UPDATE SET tried = $3, failed = $4, failed_at = NOW()`, [orgId, w.key, sentText(w.body), why, w.kind]);
}

export function startJiraLines() {
  if (!jira.available()) return;
  setInterval(() => { round().catch((err) => logger.warn('jira lines round failed', { error: err.name })); }, TIMES.every).unref();
}
