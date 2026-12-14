// The tests of a Jira sprint or version: which sprints and versions the stories linked in this
// workspace are in, read as the person who asks sees them in Jira, and the tests of one of them
// for a batch (routes/runs.js). Nothing of Jira's is kept but for some minutes in this process,
// on that person's connection; a batch keeps the kind and the keys of its stories, never a name.
//
// What must never happen, and what prevents it:
//  1. Somebody sees a sprint, a version or a story through somebody else's connection. Every
//     question is the asker's, and what is kept hangs on their connection and its tokens.
//  2. A text of Jira's becomes part of a question to Jira. Keys are Jira's own form, field ids are
//     checked, and nothing is asked with a query language.
//  3. Many stories use up the person's share of Atlassian's limit. At most MOST_STORIES are asked,
//     in pieces of 100; the answer is kept for KEEP_MS and starting a batch uses it (one read for
//     choosing and starting); two questions at once wait for one answer.
import { query } from '../db/connection.js';
import { isIssueKey } from '../lib/jira.js';
import { storyKey } from '../lib/traceability.js';
import * as jira from './jiraService.js';

export const MOST_STORIES = 200, KEEP_MS = 10 * 60_000, MOST_LISTED = 30;
const fail = (status, code, message) => Object.assign(new Error(message), { status, code });
const down = () => fail(502, 'JIRA_DOWN', 'Jira does not answer at the moment. Try again in a minute.');
const natural = (a, b) => a.localeCompare(b, 'en', { numeric: true });
const plain = (v) => (typeof v === 'string' ? v : '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
const list = (v) => (Array.isArray(v) ? v.slice(0, 100) : []);
const idOf = (v) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? String(v) : typeof v === 'string' && /^\d{1,12}$/.test(v) ? v : null);

/** The Jira keys of the stories linked to finished tests here (those a batch can run) → their tests. */
export async function linked(orgId) {
  const { rows } = await query(
    `SELECT s.id, s.meta->'stories' AS stories FROM sessions s JOIN projects p ON p.id = s.project_id
      WHERE p.org_id = $1 AND s.status = 'completed' AND jsonb_typeof(s.meta->'stories') = 'array'`, [orgId]);
  const tests = new Map();
  for (const r of rows) for (const raw of list(r.stories)) {
    const key = typeof raw === 'string' ? storyKey(raw) : null;
    if (!isIssueKey(key)) continue;
    if (!tests.has(key)) tests.set(key, new Set());
    tests.get(key).add(r.id);
  }
  return tests;
}

// The id of the Sprint field differs from site to site; once found it is kept for an hour. Jira names
// a field only to somebody who may see a project that uses it: not finding it is nobody else's answer.
const fieldOf = new Map();
async function sprintField(orgId, userId, cloudId) {
  const k = fieldOf.get(cloudId);
  if (k && k.at > Date.now() - 60 * 60_000) return k.id;
  const r = await jira.callFor(orgId, userId, { path: '/rest/api/3/field', most: 1 });
  if (r.status !== 200 || !Array.isArray(r.data)) throw down();
  const f = r.data.find(x => x?.schema?.custom === 'com.pyxis.greenhopper.jira:gh-sprint' && typeof x.id === 'string' && /^customfield_\d{1,9}$/.test(x.id));
  if (fieldOf.size > 1000) fieldOf.clear();
  if (f) fieldOf.set(cloudId, { at: Date.now(), id: f.id });
  return f?.id ?? null;
}

const kept = new Map(), asking = new Map();
/**
 * The sprints and versions the stories linked here are in, as this person sees them in Jira:
 * { sprints: [{ id, name, state, stories, tests }], versions: [{ id, name, released, stories, tests }],
 *   partial? } — active and unreleased first.
 */
export async function plans(orgId, userId) {
  if (!(await jira.availableTo(orgId))) throw fail(404, 'JIRA_OFF', 'Jira is not available here.');
  const row = await jira.connectionOf(orgId, userId);
  if (!row) throw fail(409, 'JIRA_NOT_CONNECTED', 'You are not connected to Jira. Connect it under Settings.');
  if (row.ended_at) throw fail(409, 'JIRA_ENDED', 'Your Jira connection has ended. Connect again under Settings.');
  const mine = `${orgId}:${userId}:${row.id}:${row.version}`, had = kept.get(mine);
  if (had && had.at > Date.now() - KEEP_MS) return had.plans;
  if (asking.has(mine)) return asking.get(mine);
  const p = read(orgId, userId, row, mine).finally(() => asking.delete(mine));
  asking.set(mine, p);
  return p;
}
async function read(orgId, userId, row, mine) {
  const tests = await linked(orgId), keys = [...tests.keys()].sort(natural);
  const asked = keys.slice(0, MOST_STORIES), sprints = new Map(), versions = new Map();
  const add = (m, id, what, key) => { if (!m.has(id)) m.set(id, { id, ...what, stories: new Set() }); m.get(id).stories.add(key); };
  const field = asked.length ? await sprintField(orgId, userId, row.cloud_id) : null;
  for (let i = 0; i < asked.length; i += 100) {
    const chunk = asked.slice(i, i + 100);
    const r = await jira.callFor(orgId, userId, { method: 'POST', path: '/rest/api/3/issue/bulkfetch', body: { issueIdsOrKeys: chunk, fields: ['fixVersions', ...(field ? [field] : [])] }, most: 1 + chunk.length, cost: (d) => 1 + (Array.isArray(d?.issues) ? Math.min(d.issues.length, chunk.length) : 0) });
    if (r.status !== 200 || !Array.isArray(r.data?.issues)) throw down();
    for (const issue of r.data.issues.slice(0, chunk.length)) {
      // Only a story under the key it is linked by: one moved since is not this workspace's story by that key.
      const key = typeof issue?.key === 'string' ? issue.key.toUpperCase() : null;
      if (!key || !tests.has(key)) continue;
      for (const v of list(issue.fields?.fixVersions)) { const id = idOf(v?.id); if (id) add(versions, id, { name: plain(v.name) || `Version ${id}`, released: v.released === true }, key); }
      for (const s of field ? list(issue.fields?.[field]) : []) { const id = idOf(s?.id); if (id) add(sprints, id, { name: plain(s.name) || `Sprint ${id}`, state: ['active', 'future'].includes(s.state) ? s.state : 'closed' }, key); }
    }
  }
  const out = (m, first) => [...m.values()].map(x => { const stories = [...x.stories].sort(natural); return { ...x, stories, tests: new Set(stories.flatMap(k => [...tests.get(k)])).size }; })
    .sort((a, b) => first(b) - first(a) || Number(b.id) - Number(a.id));
  const allSprints = out(sprints, (s) => (s.state === 'active' ? 2 : s.state === 'future' ? 1 : 0)), allVersions = out(versions, (v) => (v.released ? 0 : 1));
  const result = {
    sprints: allSprints.slice(0, MOST_LISTED), versions: allVersions.slice(0, MOST_LISTED),
    // The oldest ones beyond the list are said, not left out silently.
    ...(allSprints.length > MOST_LISTED || allVersions.length > MOST_LISTED ? { notListed: { sprints: Math.max(0, allSprints.length - MOST_LISTED), versions: Math.max(0, allVersions.length - MOST_LISTED) } } : {}),
    ...(keys.length > asked.length ? { partial: { asked: asked.length, linked: keys.length } } : {}),
  };
  if (kept.size > 2000) kept.clear();
  kept.set(mine, { at: Date.now(), plans: result });
  return result;
}

/** One sprint or version (by Jira's id) → { kind, stories, testIds }, as this person sees it now. */
export async function scopeOf(orgId, userId, { sprint = null, version = null } = {}) {
  if ((sprint == null) === (version == null)) throw fail(400, 'JIRA_SCOPE', 'Choose one Jira sprint or one version.');
  const kind = sprint != null ? 'sprint' : 'version', id = idOf(sprint ?? version);
  if (!id) throw fail(400, 'JIRA_SCOPE', `That is not the id of a Jira ${kind}.`);
  const p = await plans(orgId, userId);
  const it = (kind === 'sprint' ? p.sprints : p.versions).find(x => x.id === id);
  if (!it) throw fail(404, 'JIRA_SCOPE', `No story linked here is in that ${kind}, as Jira shows it to you.`);
  const tests = await linked(orgId);
  return { kind, stories: it.stories, testIds: [...new Set(it.stories.flatMap(k => [...(tests.get(k) || [])]))] };
}
