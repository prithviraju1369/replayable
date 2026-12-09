// A bug made in Jira from a failed run, by the person who saw the run, through their own connection:
// the title and text they read and edited, related to the test's story and test case, a link back
// to the run, and noted on the test (services/traceabilityService.js addBug).
//
// What must never happen, and what prevents it:
//  1. Two bugs from one form (two clicks, a retry, a try Jira did not answer). A form has an id;
//     the first to take it makes the bug, every other answer is that bug, and a try whose end is
//     not known is looked for in Jira before another is made. (Two dialogs are two forms.)
//  2. A bug for a run that was not a failure: one the site refused, that no computer ran, that
//     missed a variable or checked nothing. Only a run the traceability page calls failed gives one.
//  3. Another workspace's test or run. Both are looked up within the asker's workspace.
//  4. Text of a site becoming markup or a link in Jira. The text goes as plain paragraphs (adfOf).
//  5. A field Jira demands left out, so that Jira refuses it after all. Jira is asked first which
//     fields this kind of issue needs; one Replayable cannot fill is named, and nothing is made.
//  6. An issue moved, closed, edited or deleted by us. We create one issue, links and one remote link.
import { query } from '../db/connection.js';
import { adfOf, isIssueKey } from '../lib/jira.js';
import { isSpace } from '../lib/jiraLines.js';
import * as jira from './jiraService.js';
import { addBug, runOutcome } from './traceabilityService.js';
import { dashboardUrl } from './notificationService.js';
import { nudge } from './jiraLinesService.js';
import { readScreenshot } from './storageService.js';

const fail = (status, code, message) => Object.assign(new Error(message), { status, code });
const down = () => fail(502, 'JIRA_DOWN', 'Jira does not answer at the moment. Try again in a minute.');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const plain = (v, n = 120) => (typeof v === 'string' ? v : '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
// What Replayable fills itself, or Jira fills for the person.
const OURS = new Set(['summary', 'description', 'project', 'issuetype', 'reporter']);

/** The spaces this person may create issues in, as Jira names them to them (at most 50), kept ten minutes on their connection. */
const spacesKept = new Map();
export async function bugSpaces(orgId, userId) {
  const row = await jira.connectionOf(orgId, userId), mine = row ? `${orgId}:${userId}:${row.id}:${row.version}` : null, had = mine && spacesKept.get(mine);
  if (had && had.at > Date.now() - 10 * 60_000) return had.spaces;
  const spaces = await askSpaces(orgId, userId);
  if (spacesKept.size > 2000) spacesKept.clear();
  if (mine) spacesKept.set(mine, { at: Date.now(), spaces });
  return spaces;
}
async function askSpaces(orgId, userId) {
  const r = await jira.callFor(orgId, userId, { path: '/rest/api/3/project/search?action=create&maxResults=50&orderBy=key', most: 51, cost: (d) => 1 + (Array.isArray(d?.values) ? Math.min(d.values.length, 50) : 0) });
  if (r.status !== 200 || !Array.isArray(r.data?.values)) throw down();
  return r.data.values.filter(v => isSpace(v?.key)).slice(0, 50).map(v => ({ key: v.key, name: plain(v.name) || v.key }));
}

/** The kinds of issue this person may create in a space; `bug`: the one called so, the usual choice. */
export async function bugTypes(orgId, userId, space) {
  if (!isSpace(space)) throw fail(400, 'JIRA_SPACE', 'Choose a Jira space.');
  const r = await jira.callFor(orgId, userId, { path: `/rest/api/3/issue/createmeta/${encodeURIComponent(space)}/issuetypes?maxResults=50` });
  if (r.status === 404 || r.status === 400) throw fail(404, 'JIRA_SPACE', 'Jira does not let you create issues in that space.');
  const list = r.status === 200 ? (Array.isArray(r.data?.issueTypes) ? r.data.issueTypes : Array.isArray(r.data?.values) ? r.data.values : null) : null;
  if (!list) throw down();
  const types = list.filter(t => /^\d{1,12}$/.test(String(t?.id ?? '')) && !t.subtask).slice(0, 50).map(t => ({ id: String(t.id), name: plain(t.name) || `Type ${t.id}` }));
  return { types, bug: (types.find(t => /^bug$/i.test(t.name)) || types.find(t => /bug|defect|fehler|bogue|error/i.test(t.name)))?.id ?? null };
}

/**
 * Makes the bug. → { key, url, related: [keys], notRelated: [keys], linkedRun, noted, again? }
 * `formId`: the form's own id, the same for every try of one form.
 */
/**
 * The picture of the step that failed in a run, when the server keeps it (a run on a computer that keeps
 * its pictures, or one no longer kept, has none here). → { buffer, name, type } | null
 */
export async function failedStepPicture(runId) {
  const { rows: [r] } = await query(
    `SELECT sequence, screenshot_storage, screenshot_url, screenshot_path FROM run_results WHERE run_id = $1 AND status = 'failed' ORDER BY sequence LIMIT 1`, [runId]);
  if (!r || ['device', 'expired', 'full'].includes(r.screenshot_storage)) return null;
  const where = String(r.screenshot_url || r.screenshot_path || '');
  // Only a picture of this run: an address naming another run is not followed.
  const named = /\/api\/screenshots\/([0-9a-f-]{36})\//i.exec(where);
  if (named && named[1].toLowerCase() !== String(runId).toLowerCase()) return null;
  const file = where.split(/[\\/]/).pop();
  const buffer = await readScreenshot(runId, file);
  if (!buffer) return null;
  const jpeg = /\.jpe?g$/i.test(file);
  return { buffer, name: `replayable-failed-step-${r.sequence}.${jpeg ? 'jpg' : 'png'}`, type: jpeg ? 'image/jpeg' : 'image/png' };
}

// `picture`: the picture of the failed step is added to the bug, when the server keeps it.
export async function createBug(orgId, userId, { formId, sessionId, runId, space, typeId, title, text, picture = false } = {}) {
  if (typeof formId !== 'string' || !UUID.test(formId)) throw fail(400, 'JIRA_FORM', 'Open the form again.');
  if (typeof sessionId !== 'string' || !UUID.test(sessionId) || typeof runId !== 'string' || !UUID.test(runId)) throw fail(404, 'JIRA_NO_RUN', 'There is no such run of this test.');
  if (!isSpace(space)) throw fail(400, 'JIRA_SPACE', 'Choose a Jira space.');
  if (typeof typeId !== 'string' || !/^\d{1,12}$/.test(typeId)) throw fail(400, 'JIRA_TYPE', 'Choose the kind of issue.');
  const summary = plain(title, 250);
  if (!summary) throw fail(400, 'JIRA_TITLE', 'Give the bug a title.');
  if (typeof text !== 'string' || text.length > 30_000) throw fail(400, 'JIRA_TEXT', 'The text is too long for one bug.');
  // The test and the run, within this workspace only.
  const { rows: [t] } = await query(
    `SELECT s.id, s.test_case_key, s.meta->'stories' AS stories FROM sessions s JOIN projects p ON p.id = s.project_id JOIN runs r ON r.session_id = s.id
      WHERE s.id = $1 AND r.id = $2 AND p.org_id = $3`, [sessionId, runId, orgId]);
  if (!t) throw fail(404, 'JIRA_NO_RUN', 'There is no such run of this test.');
  if ((await runOutcome(runId)) !== 'failed') throw fail(409, 'JIRA_NOT_A_FAILURE', 'This run did not fail a check: the site refused it, nothing ran, a variable was missing or nothing was checked. A bug needs a run that failed.');

  // One form, one bug. A try that did not end clearly (Jira did not answer, or the process stopped
  // on its way) leaves the form "unsure": the next try with it looks in Jira first.
  let lookIn = null;
  // The test it is made from and the site it is made on: only that test's run again is told on it.
  const site = await jira.siteRow(orgId);
  const { rowCount } = await query('INSERT INTO jira_bug_forms (form_id, org_id, user_id, space, session_id, cloud_id) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (form_id) DO NOTHING', [formId, orgId, userId, space, sessionId, site?.cloud_id ?? null]);
  if (!rowCount) {
    // Taken up again only by its own person, and only when no try of it is on its way.
    const { rows: [f] } = await query(
      `UPDATE jira_bug_forms SET state = 'making', created_at = NOW() WHERE form_id = $1 AND org_id = $2 AND user_id = $3 AND issue_key IS NULL
         AND (state = 'unsure' OR (state = 'making' AND created_at < NOW() - interval '2 minutes')) RETURNING space`, [formId, orgId, userId]);
    if (f) lookIn = isSpace(f.space) ? f.space : space;
    else {
      const { rows: [g] } = await query('SELECT issue_key, org_id, user_id FROM jira_bug_forms WHERE form_id = $1', [formId]);
      if (g?.issue_key && g.org_id === orgId && g.user_id === userId) {
        const site = await jira.siteRow(orgId), { rowCount: noted } = await query('SELECT 1 FROM test_bugs WHERE session_id = $1 AND bug_key = $2', [sessionId, g.issue_key]);
        return { key: g.issue_key, url: site ? `${site.url}/browse/${g.issue_key}` : null, again: true, related: [], notRelated: [], noted: noted > 0 };
      }
      throw fail(409, 'JIRA_BUSY', 'This bug is being made already. Wait a moment.');
    }
  }
  let key = null, unsure = false, described = true, found = false, issueId = null, issueSite = null;
  const idOf = (v) => (/^\d{1,18}$/.test(String(v ?? '')) ? String(v) : null);
  try {
    // An earlier try may have made it: this person's issue of that space with this title, made just now.
    if (lookIn) {
      unsure = true;
      const r = await jira.callFor(orgId, userId, { method: 'POST', path: '/rest/api/3/search/jql', body: { jql: `project = "${lookIn}" AND reporter = currentUser() AND created >= -30m ORDER BY created DESC`, maxResults: 20, fields: ['summary'] }, most: 21, cost: (d) => 1 + (Array.isArray(d?.issues) ? Math.min(d.issues.length, 20) : 0) });
      if (r.status !== 200 || !Array.isArray(r.data?.issues)) throw down();
      const hit = r.data.issues.slice(0, 20).find(i => isIssueKey(i?.key) && plain(i.fields?.summary, 250) === summary);
      key = hit ? hit.key.toUpperCase() : null;
      issueId = hit ? idOf(hit.id) : null; issueSite = r.row?.cloud_id ?? null;
      found = !!key; unsure = false;
    }
    if (!key) {
      // Fields this kind of issue needs that nobody fills: named, and nothing is made.
      const m = await jira.callFor(orgId, userId, { path: `/rest/api/3/issue/createmeta/${encodeURIComponent(space)}/issuetypes/${typeId}?maxResults=200` });
      const fields = m.status === 200 ? (Array.isArray(m.data?.fields) ? m.data.fields : Array.isArray(m.data?.values) ? m.data.values : null) : null;
      if (m.status === 404 || m.status === 400) throw fail(404, 'JIRA_TYPE', 'Jira does not let you create that kind of issue in that space.');
      if (!fields) throw down();
      const id = (f) => String(f?.fieldId ?? f?.key ?? '');
      const missing = fields.filter(f => f?.required === true && !f.hasDefaultValue && !OURS.has(id(f))).map(f => plain(f.name, 60) || 'a field').slice(0, 10);
      if (missing.length) throw fail(409, 'JIRA_FIELDS', `Jira needs ${missing.join(', ')} for this kind of issue, which Replayable cannot fill. Choose another kind, or copy the text and create it in Jira.`);
      // A kind of issue without a description: the bug is made with its title, and the answer says so.
      described = fields.some(f => id(f) === 'description');
      let c;
      try { c = await jira.callFor(orgId, userId, { method: 'POST', path: '/rest/api/3/issue', body: { fields: { project: { key: space }, issuetype: { id: typeId }, summary, ...(described ? { description: adfOf(text) } : {}) } } }); }
      // No answer: it may have been made.
      catch (err) { if (err.code === 'JIRA_DOWN') unsure = true; throw err; }
      if (c.status === 400 || c.status === 404) throw fail(409, 'JIRA_REFUSED', 'Jira did not create it. Copy the text and create it in Jira.');
      if (c.status !== 201 && c.status !== 200) { unsure = true; throw down(); }
      key = typeof c.data?.key === 'string' && isIssueKey(c.data.key) ? c.data.key.toUpperCase() : null;
      if (!key) { unsure = true; throw down(); }
      issueId = idOf(c.data?.id); issueSite = c.row?.cloud_id ?? null;
    }
    await query("UPDATE jira_bug_forms SET issue_key = $2, state = 'made' WHERE form_id = $1", [formId, key]).catch(() => {});
  } catch (err) {
    if (!key && unsure) {
      await query("UPDATE jira_bug_forms SET state = 'unsure' WHERE form_id = $1 AND issue_key IS NULL", [formId]).catch(() => {});
      throw fail(502, 'JIRA_UNSURE', 'Jira did not answer in time, so the bug may have been made. Try again: Replayable looks for it in Jira first, and makes it only if it is not there.');
    }
    // Nothing was made: the same form may try again.
    if (!key) await query('DELETE FROM jira_bug_forms WHERE form_id = $1 AND issue_key IS NULL', [formId]).catch(() => {});
    throw err;
  }
  // The bug is made: what follows only adds to it, and what fails of it is said, never undone.
  const related = [], notRelated = [];
  const others = [...new Set([...(Array.isArray(t.stories) ? t.stories : []), t.test_case_key].filter(k => typeof k === 'string').map(k => k.trim().toUpperCase()).filter(isIssueKey))].filter(k => k !== key).slice(0, 10);
  if (others.length) {
    let type = null;
    try {
      const lt = await jira.callFor(orgId, userId, { path: '/rest/api/3/issueLinkType' });
      const list = lt.status === 200 && Array.isArray(lt.data?.issueLinkTypes) ? lt.data.issueLinkTypes : [];
      // "Relates" says the same both ways: no direction to get wrong.
      type = list.find(x => /^relates$/i.test(plain(x?.name))) || list.find(x => /relates to/i.test(plain(x?.outward)) && /relates to/i.test(plain(x?.inward))) || null;
    } catch { /* said below */ }
    for (const k of others) {
      if (!type?.name) { notRelated.push(k); continue; }
      try {
        const l = await jira.callFor(orgId, userId, { method: 'POST', path: '/rest/api/3/issueLink', body: { type: { name: type.name }, inwardIssue: { key }, outwardIssue: { key: k } } });
        (l.status === 201 || l.status === 200 ? related : notRelated).push(k);
      } catch { notRelated.push(k); }
    }
  }
  // The picture of the failed step, on a bug made just now (one an earlier try made may have it already).
  let pictured = null;
  if (picture === true && !found) {
    const p = await failedStepPicture(runId).catch(() => null);
    if (!p) pictured = 'none';
    else {
      try {
        const r = await jira.callFor(orgId, userId, { method: 'POST', path: `/rest/api/3/issue/${encodeURIComponent(key)}/attachments`, form: () => { const f = new FormData(); f.append('file', new Blob([p.buffer], { type: p.type }), p.name); return f; } });
        pictured = r.status === 200 ? 'attached' : 'refused';
      } catch (err) { pictured = err.code === 'JIRA_FORBIDDEN' ? 'refused' : 'failed'; }
    }
  }
  let linkedRun = false;
  try {
    const url = `${dashboardUrl()}/runs/${runId}/results`;
    const r = await jira.callFor(orgId, userId, { method: 'POST', path: `/rest/api/3/issue/${encodeURIComponent(key)}/remotelink`, body: { globalId: `replayable:run:${runId}`, application: { type: 'com.replayable', name: 'Replayable' }, relationship: 'found by', object: { url, title: 'The run that found it' } } });
    linkedRun = r.status === 200 || r.status === 201;
  } catch { /* said in the answer */ }
  // Noted on the test (a test names at most 50 bugs): the bug in Jira stands either way. The lines on
  // its story and test case count it soon.
  let noted = true;
  try { await addBug(sessionId, { key, runId, userId }); await nudge(orgId); } catch { noted = false; }
  // Jira's own number of it: Zephyr links an issue by it (services/zephyrService.js linkBugs).
  if (noted && issueId && issueSite) await query('UPDATE test_bugs SET issue_id = $3, issue_site = $4 WHERE session_id = $1 AND bug_key = $2', [sessionId, key, issueId, issueSite]).catch(() => {});
  return { key, url: site ? `${site.url}/browse/${key}` : null, related, notRelated, linkedRun, noted, ...(described ? {} : { textNotSent: true }), ...(found ? { found: true } : {}), ...(pictured ? { picture: pictured } : {}) };
}
