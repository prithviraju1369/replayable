// Run plans (saved batches, helpers and batch order part 4, owner 2026-12-12; run plans 2026-12-14):
// a name, an environment and the tests in lines (groups). A group runs its tests in order on ONE
// computer, in one browser kept open between them, each going on where the one before it ended,
// also after a failure; groups run side by side on whatever computers are free, sharing nothing.
//   - `group_helpers`: per group { helperTestId: 'once' | 'each' }; no choice = as each test is written.
//   - A plan is for a TAG (`tag`): its tests are the tag's tests when it runs; a test of the tag in
//     no group runs on its own, side by side with the rest. Or it is for tests picked by hand.
//   - `group_names`: a name per line ('' = a test on its own, not in a group).
//   - `left_out`: { testId: [stepId] }: the test's own steps that do not run in this plan. A test run
//     alone, or in another plan, runs every step.
import * as testData from './testDataService.js';
import { query } from '../db/connection.js';

export const MAX_LINES = 200, MAX_PER_LINE = 20, MAX_TAG = 100;
const bad = (message, code = 'INVALID', status = 400) => Object.assign(new Error(message), { status, code });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The lines as given, checked: tests of this organization, each once. */
async function cleanLines(orgId, raw) {
  if (!Array.isArray(raw)) throw bad('lines must be a list of lists of test ids');
  const lines = raw.map(l => (Array.isArray(l) ? l : [l]).map(String)).filter(l => l.length);
  if (lines.length > MAX_LINES) throw bad(`A saved batch holds up to ${MAX_LINES} lines`);
  if (lines.some(l => l.length > MAX_PER_LINE)) throw bad(`A line holds up to ${MAX_PER_LINE} tests`);
  const ids = lines.flat();
  if (ids.some(id => !UUID.test(id))) throw bad('Every test must be a test id');
  if (new Set(ids).size !== ids.length) throw bad('A test is in this batch twice: each test runs once in a saved batch', 'DUPLICATE_TEST');
  if (ids.length) {
    const { rows } = await query('SELECT s.id, s.title FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ANY($1::uuid[]) AND p.org_id = $2', [ids, orgId]);
    if (rows.length !== ids.length) throw bad('A test of this batch is not one of this workspace\'s tests', 'NOT_FOUND', 404);
    // A test with a data list may be anywhere in a group: before the group's last test it runs once,
    // as written (nothing can go on from several runs), and the plan says so (`dataNotUsed`).
    // A group runs with data as a copy of the group (part 4).
  }
  return lines;
}
async function cleanEnvironment(orgId, environmentId) {
  if (environmentId == null || environmentId === '') return null;
  if (!UUID.test(String(environmentId))) throw bad('environmentId must be an environment id');
  const { rows } = await query('SELECT id FROM environments WHERE id = $1 AND org_id = $2', [environmentId, orgId]);
  if (!rows.length) throw bad('There is no environment with that id', 'ENVIRONMENT_NOT_FOUND', 404);
  return environmentId;
}
const cleanName = (name) => {
  const n = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : '';
  if (!n || n.length > 120) throw bad('Give the batch a name of 1 to 120 characters');
  return n;
};

const cleanTag = (tag) => {
  if (tag == null || tag === '') return null;
  const t = typeof tag === 'string' ? tag.trim() : '';
  if (!t || t.length > MAX_TAG) throw bad(`Give a tag of 1 to ${MAX_TAG} characters`);
  return t;
};
const cleanGroupNames = (raw, lines) => {
  const names = Array.isArray(raw) ? raw : [];
  // A line of several tests is a group and has a name; a line of one test may be "not in a group" ('').
  return lines.map((l, i) => {
    const n = typeof names[i] === 'string' ? names[i].replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    return n || (l.length > 1 ? `Group ${i + 1}` : '');
  });
};
/** Per group (same place as its line): { helperTestId: 'once' | 'each' }. A helper with no choice runs
 * as each test is written (owner 2026-12-14: nothing is chosen for you). */
const cleanGroupHelpers = (raw, lines) => {
  const list = Array.isArray(raw) ? raw : [];
  return lines.map((_, i) => {
    const g = list[i];
    if (!g || typeof g !== 'object' || Array.isArray(g)) return {};
    const out = {};
    for (const [id, v] of Object.entries(g)) if (UUID.test(id) && (v === 'once' || v === 'each')) out[id] = v;
    return out;
  });
};
/** Copies of a group or a test (part 4): [{ name, datasetId, rowIds, environmentIds }], up to 20, names unique. */
const MAX_COPIES = 20;
async function cleanCopyList(orgId, raw, of) {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw bad('Copies are a list');
  if (raw.length > MAX_COPIES) throw bad(`Up to ${MAX_COPIES} copies of ${of}`);
  const out = [];
  for (const c of raw) {
    const name = String(c?.name ?? '').replace(/\s+/g, ' ').trim();
    if (!name || name.length > 100) throw bad('Give each copy a name of 1 to 100 characters');
    if (out.some(x => x.name.toLowerCase() === name.toLowerCase())) throw bad(`Two copies of ${of} are called “${name}”`, 'COPY_NAME_TAKEN');
    out.push({ name, ...(await testData.cleanEntry(orgId, c)) });
  }
  return out;
}
async function cleanGroupCopies(orgId, raw, lines) {
  const list = Array.isArray(raw) ? raw : [];
  const out = [];
  for (const [i] of lines.entries()) out.push(await cleanCopyList(orgId, list[i], `group ${i + 1}`));
  return out;
}
async function cleanTestCopies(orgId, raw) {
  if (raw == null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw bad('testCopies is { testId: [copy] }');
  const out = {};
  const keys = Object.keys(raw);
  if (keys.length > MAX_LINES) throw bad(`Copies of up to ${MAX_LINES} tests`);
  if (keys.some(id => !UUID.test(id))) throw bad('testCopies is { testId: [copy] }');
  if (keys.length) {
    const { rows } = await query('SELECT s.id FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ANY($1::uuid[]) AND p.org_id = $2', [keys, orgId]);
    if (rows.length !== keys.length) throw bad('A copied test is not one of this workspace\'s tests', 'NOT_FOUND', 404);
  }
  for (const [id, list] of Object.entries(raw)) {
    const c = await cleanCopyList(orgId, list, 'a test');
    if (c.length) out[id] = c;
  }
  return out;
}
/** { testId: [stepId] }: steps of tests of this organization, never a test's leading helper step
 * (the helper follows the plan's helper choice, not a tick). */
async function cleanLeftOut(orgId, raw) {
  if (raw == null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw bad('leftOut must be { testId: [stepId, …] }');
  const out = {};
  const entries = Object.entries(raw).filter(([, v]) => Array.isArray(v) && v.length);
  if (entries.length > 500) throw bad('Too many tests with left-out steps');
  for (const [testId, steps] of entries) {
    if (!UUID.test(testId)) throw bad('Every test must be a test id');
    const ids = [...new Set(steps.map(String))];
    if (ids.some(id => !UUID.test(id))) throw bad('Every left-out step must be a step id');
    const { rows } = await query(
      `SELECT a.id, a.sequence, a.action_type FROM actions a JOIN sessions s ON s.id = a.session_id JOIN projects p ON p.id = s.project_id
        WHERE a.session_id = $1 AND p.org_id = $2 AND a.id = ANY($3::uuid[])`, [testId, orgId, ids]);
    if (rows.length !== ids.length) throw bad('A left-out step is not a step of that test', 'NOT_FOUND', 404);
    if (rows.some(r => ['block-start', 'block-end', 'condition'].includes(r.action_type))) throw bad('A block cannot be left out: leave out the steps inside it', 'BLOCK_STEP');
    const helper = await (await import('./runOrderService.js')).leadingHelper(testId);
    if (helper && ids.includes(helper.stepId)) throw bad('A test\'s helper cannot be left out: it follows the helper choice', 'HELPER_STEP');
    out[testId] = ids;
  }
  return out;
}

const COLS = `b.id, b.org_id, b.name, b.tag, b.environment_id, e.name AS environment_name, b.lines, b.group_names, b.group_helpers, b.group_copies, b.test_copies, b.left_out, b.created_at, b.updated_at,
  (SELECT r.id FROM run_batches r WHERE r.saved_batch_id = b.id ORDER BY r.created_at DESC LIMIT 1) AS last_batch_id,
  (SELECT r.status FROM run_batches r WHERE r.saved_batch_id = b.id ORDER BY r.created_at DESC LIMIT 1) AS last_status`;

/** With the tests' names and projects, for the page: lines of { id, title, project, helper }. */
// A tag's plan also lists its tests in no group (`loose`), as they run now; and a group's test that
// lost the tag is marked `untagged` (it no longer runs in this plan).
async function withTests(rows) {
  const out = [];
  for (const r of rows) {
    const tagged = r.tag ? (await query(
      `SELECT s.id FROM sessions s JOIN projects p ON p.id = s.project_id WHERE p.org_id = $1 AND $2 = ANY(s.tags) AND NOT s.is_helper ORDER BY lower(p.name), s.created_at`,
      [r.org_id, r.tag])).rows.map(x => x.id) : [];
    const placed = new Set((r.lines || []).flat());
    const loose = tagged.filter(id => !placed.has(id));
    const ids = [...new Set([...(r.lines || []).flat(), ...loose])];
    const { rows: tests } = ids.length ? await query('SELECT s.id, s.title, s.is_helper, s.tags, p.name AS project FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ANY($1::uuid[])', [ids]) : { rows: [] };
    const by = new Map(tests.map(t => [t.id, t]));
    // The helper tests each test runs (its "Run another test's steps" steps naming a helper), in order.
    const { rows: uses } = ids.length ? await query(
      `SELECT a.session_id, h.id, h.title FROM actions a JOIN sessions h ON h.is_helper AND a.value LIKE '%"' || h.id::text || '"%'
         JOIN sessions s ON s.id = a.session_id AND s.project_id = h.project_id
        WHERE a.session_id = ANY($1::uuid[]) AND a.action_type = 'run-test' ORDER BY a.session_id, a.sequence`, [ids]) : { rows: [] };
    const helpersOf = new Map();
    for (const u of uses) { const l = helpersOf.get(u.session_id) || []; if (!l.some(x => x.id === u.id)) l.push({ id: u.id, title: u.title || 'Helper' }); helpersOf.set(u.session_id, l); }
    const withData = await testData.hasData(ids);
    const one = (id) => by.get(id)
      ? { id, title: by.get(id).title, project: by.get(id).project, helper: by.get(id).is_helper, helpers: helpersOf.get(id) || [], ...(withData.has(id) ? { data: true } : {}), ...(r.tag && !(by.get(id).tags || []).includes(r.tag) ? { untagged: true } : {}) }
      : { id, title: null, gone: true };
    const { org_id, ...rest } = r;
    out.push({ ...rest, group_names: cleanGroupNames(r.group_names, r.lines || []), group_helpers: cleanGroupHelpers(r.group_helpers, r.lines || []), group_copies: (r.lines || []).map((_, i) => (r.group_copies || [])[i] || []), test_copies: r.test_copies || {}, tests: (r.lines || []).map(l => l.map(one)), loose: loose.map(one) });
  }
  return out;
}

export async function list(orgId) {
  const { rows } = await query(`SELECT ${COLS} FROM saved_batches b LEFT JOIN environments e ON e.id = b.environment_id WHERE b.org_id = $1 ORDER BY lower(b.name)`, [orgId]);
  return withTests(rows);
}
export async function get(orgId, id) {
  if (!UUID.test(String(id))) return null;
  const { rows } = await query(`SELECT ${COLS} FROM saved_batches b LEFT JOIN environments e ON e.id = b.environment_id WHERE b.org_id = $1 AND b.id = $2`, [orgId, id]);
  return rows[0] ? (await withTests(rows))[0] : null;
}
/** By id or by name (any case): how CI and the command line name one. */
export async function find(orgId, idOrName) {
  const key = String(idOrName || '').trim();
  if (!key) return null;
  if (UUID.test(key)) return get(orgId, key);
  const { rows } = await query('SELECT id FROM saved_batches WHERE org_id = $1 AND lower(name) = lower($2)', [orgId, key]);
  return rows[0] ? get(orgId, rows[0].id) : null;
}
const taken = (err) => {
  if (err.code === '23505') return /tag/.test(err.constraint || err.message || '') ? bad('This tag has a run plan already', 'TAG_TAKEN', 409) : bad('A run plan with this name exists already', 'NAME_TAKEN', 409);
  return err;
};
export async function create(orgId, { name, environmentId, lines, tag, groupNames, groupHelpers, groupCopies, testCopies, leftOut }, userId = null) {
  const t = cleanTag(tag);
  const n = cleanName(name ?? t), env = await cleanEnvironment(orgId, environmentId), l = await cleanLines(orgId, lines ?? []);
  const g = cleanGroupNames(groupNames, l), gh = cleanGroupHelpers(groupHelpers, l), lo = await cleanLeftOut(orgId, leftOut);
  const gc = await cleanGroupCopies(orgId, groupCopies, l), tc = await cleanTestCopies(orgId, testCopies);
  try {
    const { rows: [b] } = await query('INSERT INTO saved_batches (org_id, name, environment_id, lines, created_by, tag, group_names, left_out, group_helpers, group_copies, test_copies) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id', [orgId, n, env, JSON.stringify(l), userId, t, JSON.stringify(g), JSON.stringify(lo), JSON.stringify(gh), JSON.stringify(gc), JSON.stringify(tc)]);
    return get(orgId, b.id);
  } catch (err) { throw taken(err); }
}
export async function update(orgId, id, { name, environmentId, lines, groupNames, groupHelpers, groupCopies, testCopies, leftOut }) {
  const before = await get(orgId, id);
  if (!before) return null;
  const n = name === undefined ? before.name : cleanName(name);
  const env = environmentId === undefined ? before.environment_id : await cleanEnvironment(orgId, environmentId);
  const l = lines === undefined ? before.lines : await cleanLines(orgId, lines);
  // Names follow their lines: new lines without names given keep the names they had, by position.
  const g = cleanGroupNames(groupNames === undefined ? before.group_names : groupNames, l);
  const gh = cleanGroupHelpers(groupHelpers === undefined ? before.group_helpers : groupHelpers, l);
  const lo = leftOut === undefined ? before.left_out : await cleanLeftOut(orgId, leftOut);
  const gc = groupCopies === undefined ? (before.group_copies || []).slice(0, l.length).concat(Array(Math.max(0, l.length - (before.group_copies || []).length)).fill([])) : await cleanGroupCopies(orgId, groupCopies, l);
  const tc = testCopies === undefined ? (before.test_copies || {}) : await cleanTestCopies(orgId, testCopies);
  try {
    await query('UPDATE saved_batches SET name = $3, environment_id = $4, lines = $5, group_names = $6, left_out = $7, group_helpers = $8, group_copies = $9, test_copies = $10, updated_at = NOW() WHERE id = $1 AND org_id = $2', [id, orgId, n, env, JSON.stringify(l), JSON.stringify(g), JSON.stringify(lo), JSON.stringify(gh), JSON.stringify(gc), JSON.stringify(tc)]);
  } catch (err) { throw taken(err); }
  return get(orgId, id);
}
/** The plan of a tag, or null. */
export async function forTag(orgId, tag) {
  const t = typeof tag === 'string' ? tag.trim() : '';
  if (!t) return null;
  const { rows } = await query('SELECT id FROM saved_batches WHERE org_id = $1 AND tag = $2', [orgId, t]);
  return rows[0] ? get(orgId, rows[0].id) : null;
}
/** The tests a plan runs now, in lines: a tag's plan takes the tag's tests at this moment; a tag test
 * in no group is a line of its own (helper tests are not run on their own). A test of a group that no
 * longer has the tag, or is not of `projectIds`, stays in its line with the reason it cannot run
 * (`notNow`): the tests after it started from it, so the rest of its line is skipped, said.
 * → { lines, names, notNow: Map<testId, reason> } */
export async function linesNow(orgId, plan, { projectIds = null } = {}) {
  const scoped = projectIds && projectIds.length ? projectIds : null;
  const notNow = new Map();
  const isGroup = (l, nm) => l.length > 1 || !!nm;
  const copiesOf = (l, i, nm) => (isGroup(l, nm) ? (plan.group_copies || [])[i] || [] : (plan.test_copies || {})[l[0]] || []);
  if (!plan.tag && !scoped) {
    const names = cleanGroupNames(plan.group_names, plan.lines || []);
    return { lines: plan.lines || [], names, helpers: cleanGroupHelpers(plan.group_helpers, plan.lines || []), copies: (plan.lines || []).map((l, i) => copiesOf(l, i, names[i])), notNow };
  }
  const { rows } = await query(
    `SELECT s.id, s.is_helper, s.project_id, ($2::text IS NULL OR $2 = ANY(s.tags)) AS tagged FROM sessions s JOIN projects p ON p.id = s.project_id
      WHERE p.org_id = $1 AND (s.id = ANY($3::uuid[]) OR ($2::text IS NOT NULL AND $2 = ANY(s.tags)))
      ORDER BY lower(p.name), s.created_at`, [orgId, plan.tag || null, (plan.lines || []).flat()]);
  const by = new Map(rows.map(r => [r.id, r]));
  const inScope = (r) => !scoped || scoped.includes(r.project_id);
  const lines = [], names = [], helpers = [], copies = [];
  const choices = cleanGroupHelpers(plan.group_helpers, plan.lines || []);
  (plan.lines || []).forEach((l, i) => {
    // A line whose tests are all out (none of the tag, none of these projects) is not this batch's.
    if (!l.some(id => by.get(id)?.tagged && inScope(by.get(id)))) return;
    for (const id of l) {
      const r = by.get(id);
      if (r && !r.tagged) notNow.set(id, `it no longer has the tag "${plan.tag}"`);
      else if (r && !inScope(r)) notNow.set(id, 'it is not in the projects chosen for this batch');
    }
    const nm = (plan.group_names || [])[i] || (l.length > 1 ? `Group ${i + 1}` : '');
    lines.push(l); names.push(nm); helpers.push(choices[i]); copies.push(copiesOf(l, i, nm));
  });
  if (plan.tag) {
    const placed = new Set((plan.lines || []).flat());
    for (const r of rows) if (r.tagged && !placed.has(r.id) && !r.is_helper && inScope(r)) { lines.push([r.id]); names.push(''); helpers.push({}); copies.push((plan.test_copies || {})[r.id] || []); }
  }
  return { lines, names, helpers, copies, notNow };
}
export async function remove(orgId, id) {
  if (!UUID.test(String(id))) return false;
  const { rowCount } = await query('DELETE FROM saved_batches WHERE id = $1 AND org_id = $2', [id, orgId]);
  return rowCount > 0;
}
