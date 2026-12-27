// Batch plans (saved batches, helpers and batch order part 4, owner 2026-12-12; batch plans 2026-12-14):
// a name, an environment and the tests in lines (groups). A group runs its tests in order on ONE
// computer, in one browser kept open between them, each going on where the one before it ended,
// also after a failure; groups run side by side on whatever computers are free, sharing nothing.
//   - `group_helpers`: per group { helperTestId: 'once' | 'each' }; no choice = as each test is written.
//   - A plan is for a TAG (`tag`): its tests are the tag's tests when it runs; a test of the tag in
//     no group runs on its own, side by side with the rest. Or it is for tests picked by hand.
//   - `group_names`: a name per line ('' = a test on its own, not in a group).
//   - `left_out`: { testId: [stepId] }: the test's own steps that do not run in this plan. A test run
//     alone, or in another plan, runs every step.
//   - A tag (or story) may have a plan per set of projects (migration 012): "smoke" of one project.
//   - A plan is the one way to run several tests (owner 2026-12-14, migration 145). Besides a tag or
//     picked tests it may be for every test of some projects, the tests of a story, or the stories of
//     a Jira sprint or version (`scope`), limited to `project_ids`; and it says how it runs: `device`
//     (null = each test at its recorded size), `engines` (every test and group once per browser) and
//     `ai_analysis`. `selection` in what is returned says which of these it is, in one shape.
//   - A plan may have a TAB per environment: a row of its own with
//     `parent_id`. The name, what the plan is for and its GROUPS
//     (which tests, in which groups and order) are the plan's, the same in every tab: a tab reads them
//     from the main plan, and a change made in any tab is made there. Its data, helper choices, left-out
//     steps and how it runs are its own (lib/planLayout.js carries them when the groups change). A batch in an environment that has a tab runs by the tab (`forEnvironment`).
//   - A test may stand in groups several times, also twice in one group; on its own
//     it stands once. `group_rows`, by place: a dataset row of its own for that test there, used
//     instead of the row the group runs with. Its left-out steps are the same wherever it stands.
import * as testData from './testDataService.js';
import { query, withTransaction } from '../db/connection.js';
import { carryLayout, originsOf, sameLayout } from '../lib/planLayout.js';
import { getDeviceProfile, requireDeviceForEngines } from '../lib/devices.js';
import { requirePlanBrowsers, enginesNeedCrossBrowser } from '../lib/browserstack.js';

export const MAX_LINES = 200, MAX_PER_LINE = 20, MAX_TAG = 100;
const bad = (message, code = 'INVALID', status = 400) => Object.assign(new Error(message), { status, code });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The lines as given, checked: tests of this organization. In groups a test may stand several times; a test
 * on its own (a line of one test with no name) stands in the plan once. */
async function cleanLines(orgId, raw, groupNames) {
  if (!Array.isArray(raw)) throw bad('lines must be a list of lists of test ids');
  const lines = raw.map(l => (Array.isArray(l) ? l : [l]).map(String)).filter(l => l.length);
  if (lines.length > MAX_LINES) throw bad(`A saved batch holds up to ${MAX_LINES} lines`);
  if (lines.some(l => l.length > MAX_PER_LINE)) throw bad(`A line holds up to ${MAX_PER_LINE} tests`);
  const ids = lines.flat();
  if (ids.some(id => !UUID.test(id))) throw bad('Every test must be a test id');
  const named = (i) => typeof groupNames?.[i] === 'string' && !!groupNames[i].trim();
  for (const [i, l] of lines.entries()) if (l.length === 1 && !named(i) && ids.filter(id => id === l[0]).length > 1) throw bad('A test that runs on its own is in this plan once: to run it again, put it in a group', 'DUPLICATE_TEST');
  if (ids.length) {
    const unique = [...new Set(ids)];
    const { rows } = await query('SELECT s.id, s.title FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ANY($1::uuid[]) AND p.org_id = $2', [unique, orgId]);
    if (rows.length !== unique.length) throw bad('A test of this batch is not one of this workspace\'s tests', 'NOT_FOUND', 404);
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
/** What a plan is for, in one shape: { kind: 'tag' | 'story' | 'all' | 'jira' | 'picked', … }. */
export function selectionOf(plan) {
  // A plan as this service returns it carries it already.
  if (plan.selection?.kind) return plan.selection;
  if (plan.tag) return { kind: 'tag', tag: plan.tag };
  const sc = plan.scope && typeof plan.scope === 'object' ? plan.scope : null;
  if (sc?.kind === 'all') return { kind: 'all' };
  if (sc?.kind === 'story' && sc.story) return { kind: 'story', story: sc.story };
  if (sc?.kind === 'jira') return { kind: 'jira', of: sc.of === 'version' ? 'version' : 'sprint', id: String(sc.id), name: sc.name || null, stories: Array.isArray(sc.stories) ? sc.stories : [], readAt: sc.readAt || null };
  return { kind: 'picked' };
}
/** Why a test placed in a group is not the plan's now. */
const outWords = (sel) => sel.kind === 'tag' ? `it no longer has the tag "${sel.tag}"` : sel.kind === 'story' ? `it is no longer linked to the story "${sel.story}"`
  : sel.kind === 'jira' ? `it is not linked to a story of this Jira ${sel.of}` : 'it is not a test of the projects this plan is for';
/** The tests a plan's selection names now, helpers included (they never run on their own):
 * [{ id, is_helper, project_id }] in the order they run; null for picked tests. */
export async function matching(orgId, plan) {
  const sel = selectionOf(plan);
  if (sel.kind === 'picked') return null;
  let ids = null;
  if (sel.kind === 'story') ids = await (await import('./traceabilityService.js')).testsOfStory(orgId, sel.story);
  if (sel.kind === 'jira') { const tests = await (await import('./jiraPlanService.js')).linked(orgId); ids = [...new Set(sel.stories.flatMap(k => [...(tests.get(k) || [])]))]; }
  const projects = Array.isArray(plan.project_ids) && plan.project_ids.length ? plan.project_ids : null;
  const { rows } = await query(
    `SELECT s.id, s.is_helper, s.project_id FROM sessions s JOIN projects p ON p.id = s.project_id
      WHERE p.org_id = $1 AND ($2::uuid[] IS NULL OR s.project_id = ANY($2::uuid[]))
        AND (($3::text IS NOT NULL AND $3 = ANY(s.tags)) OR ($4::uuid[] IS NOT NULL AND s.id = ANY($4::uuid[]))
             OR ($5::boolean AND (s.code->>'shared' = 'true') IS NOT TRUE AND NOT s.is_helper))
      ORDER BY lower(p.name), s.created_at`, [orgId, projects, sel.kind === 'tag' ? sel.tag : null, ids, sel.kind === 'all']);
  return rows;
}
const cleanStory = (story) => {
  const t = typeof story === 'string' ? story.trim() : '';
  if (!t || t.length > 200) throw bad('Give the story of 1 to 200 characters');
  return t;
};
/** `scope` as the page sends it: { kind: 'all' } or { kind: 'story', story }. A Jira sprint or version
 * arrives already read as the person (routes/savedBatches.js): { kind: 'jira', of, id, name, stories }. */
function cleanScope(raw) {
  if (raw == null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw bad('scope must be { kind: "all" | "story" | "jira" }');
  if (raw.kind === 'all') return { kind: 'all' };
  if (raw.kind === 'story') return { kind: 'story', story: cleanStory(raw.story) };
  if (raw.kind === 'jira' && Array.isArray(raw.stories)) return { kind: 'jira', of: raw.of === 'version' ? 'version' : 'sprint', id: String(raw.id).slice(0, 40), name: String(raw.name || '').slice(0, 200), stories: raw.stories.map(String).slice(0, 500), readAt: new Date().toISOString() };
  throw bad('scope must be { kind: "all" | "story" | "jira" }');
}
async function cleanProjects(orgId, raw) {
  if (raw == null || (Array.isArray(raw) && !raw.length)) return null;
  if (!Array.isArray(raw) || raw.length > 100 || raw.some(id => !UUID.test(String(id)))) throw bad('projectIds must be a list of project ids');
  const ids = [...new Set(raw.map(String))];
  const { rows } = await query('SELECT id FROM projects WHERE id = ANY($1::uuid[]) AND org_id = $2', [ids, orgId]);
  if (rows.length !== ids.length) throw bad('A project of this plan is not one of this workspace\'s projects', 'NOT_FOUND', 404);
  return ids;
}
/** How it runs: the device (null = each test at its recorded size), the browsers, BrowserStack's included (null = Chromium). */
function cleanRunSettings(device, engines) {
  const d = device == null || device === '' ? null : String(device);
  if (d && !getDeviceProfile(d)) throw bad(`There is no device or screen size called “${d.slice(0, 60)}”`);
  const list = engines == null || (Array.isArray(engines) && !engines.length) ? null : requirePlanBrowsers(engines);
  const e = enginesNeedCrossBrowser(list) ? list : null;
  if (e && d) requireDeviceForEngines(getDeviceProfile(d), e);
  return { device: d, engines: e ? e.map(x => x.id) : null };
}
/** One plan per selection: a tag, a story, a sprint, or "every test" of the same projects. */
async function selectionFree(orgId, { tag, scope, projectIds }, exceptId = null) {
  if (!tag && !scope) return;
  const { rows } = await query('SELECT id, tag, scope, project_ids FROM saved_batches WHERE org_id = $1 AND (tag IS NOT NULL OR scope IS NOT NULL) AND ($2::uuid IS NULL OR id <> $2)', [orgId, exceptId]);
  const same = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort());
  const where = projectIds ? ' for these projects' : '';
  for (const r of rows) {
    if (!same(r.project_ids, projectIds)) continue;
    if (tag) { if (r.tag === tag) throw bad(`This tag has a batch plan${where} already`, 'TAG_TAKEN', 409); continue; }
    const o = r.scope || {};
    if (r.tag || o.kind !== scope.kind) continue;
    if (scope.kind === 'all') throw bad(projectIds ? 'These projects have a batch plan for all their tests already' : 'There is a batch plan for every test of the workspace already', 'SELECTION_TAKEN', 409);
    if (scope.kind === 'story' && String(o.story).toLowerCase() === scope.story.toLowerCase()) throw bad(`This story has a batch plan${where} already`, 'SELECTION_TAKEN', 409);
    if (scope.kind === 'jira' && o.of === scope.of && String(o.id) === scope.id) throw bad(`This Jira ${scope.of} has a batch plan${where} already`, 'SELECTION_TAKEN', 409);
  }
}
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
/** Copies of a group or a test (part 4): [{ name, datasetId, rowIds, environmentIds }], up to 20, names unique.
 * With data, the group or test runs once per row only; `alsoPlain` on any of its copies: once without data too. */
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
    out.push({ name, ...(await testData.cleanEntry(orgId, c)), ...(c.alsoPlain === true ? { alsoPlain: true } : {}) });
  }
  return out;
}
async function cleanGroupCopies(orgId, raw, lines) {
  const list = Array.isArray(raw) ? raw : [];
  const out = [];
  for (const [i] of lines.entries()) out.push(await cleanCopyList(orgId, list[i], `group ${i + 1}`));
  return out;
}
/** By place, as the lines: { datasetId, rowId } or null. `known`: what the plan has already (a row deleted
 * since must not stop another change from being saved; the page says it, and the plan does not start with it). */
async function cleanGroupRows(orgId, raw, lines, names, known = []) {
  if (raw != null && !Array.isArray(raw)) throw bad('groupRows is a list with one list per line');
  const had = new Set(known.flat().filter(Boolean).map(r => `${r.datasetId}:${r.rowId}`));
  const out = [];
  for (const [i, l] of lines.entries()) {
    const line = [];
    for (const [j] of l.entries()) {
      const r = raw?.[i]?.[j];
      if (r == null || !names[i]) { line.push(null); continue; }
      const one = { datasetId: String(r.datasetId), rowId: String(r.rowId) };
      if (!had.has(`${one.datasetId}:${one.rowId}`)) await testData.cleanEntry(orgId, { datasetId: one.datasetId, rowIds: [one.rowId] });
      line.push(one);
    }
    out.push(line);
  }
  return out;
}
/** New lines without `groupRows`: each test keeps the row it had in its line. */
const carryRows = (before, lines) => lines.map((l, i) => {
  const was = (before.lines[i] || []).map((id, j) => ({ id, row: before.group_rows?.[i]?.[j] || null }));
  return l.map(id => { const at = was.findIndex(w => w.id === id); return at < 0 ? null : was.splice(at, 1)[0].row; });
});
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

// `m`: the main plan (the row itself when it is no tab): the name and what the plan is for are its.
const COLS = `b.id, b.org_id, b.parent_id, m.lines AS plan_lines, m.group_names AS plan_names, m.name, m.tag, m.scope, m.project_ids, b.device, b.engines, b.ai_analysis,
  (SELECT array_agg(p.name ORDER BY lower(p.name)) FROM projects p WHERE p.id = ANY(m.project_ids)) AS project_names,
  (SELECT json_agg(json_build_object('id', t.id, 'main', t.parent_id IS NULL, 'environment_id', t.environment_id, 'environment_name', te.name, 'lines', t.lines, 'rows', t.group_rows) ORDER BY t.parent_id IS NOT NULL, t.created_at)
     FROM saved_batches t LEFT JOIN environments te ON te.id = t.environment_id WHERE t.id = m.id OR t.parent_id = m.id) AS tabs,
  b.environment_id, e.name AS environment_name, CASE WHEN b.environment_id IS NULL THEN b.environment_gone END AS environment_gone, b.lines, b.group_names, b.group_helpers, b.group_copies, b.group_rows, b.test_copies, b.left_out, b.created_at, b.updated_at,
  (SELECT r.id FROM run_batches r WHERE NOT r.one_group AND (r.saved_batch_id = b.id OR r.saved_batch_id IN (SELECT t.id FROM saved_batches t WHERE t.parent_id = b.id)) ORDER BY r.created_at DESC LIMIT 1) AS last_batch_id,
  (SELECT r.status FROM run_batches r WHERE NOT r.one_group AND (r.saved_batch_id = b.id OR r.saved_batch_id IN (SELECT t.id FROM saved_batches t WHERE t.parent_id = b.id)) ORDER BY r.created_at DESC LIMIT 1) AS last_status`;
const FROM = 'FROM saved_batches b JOIN saved_batches m ON m.id = COALESCE(b.parent_id, b.id) LEFT JOIN environments e ON e.id = b.environment_id';

/** With the tests' names and projects, for the page: lines of { id, title, project, helper }. */
// A tag's plan also lists its tests in no group (`loose`), as they run now; and a group's test that
// lost the tag is marked `untagged` (it no longer runs in this plan).
/** What a row keeps by place, as it was stored. */
const layoutOf = (r) => { const lines = r.lines || []; return { lines, names: cleanGroupNames(r.group_names, lines), helpers: cleanGroupHelpers(r.group_helpers, lines), copies: lines.map((_, i) => (r.group_copies || [])[i] || []), rows: lines.map((l, i) => l.map((_, j) => (r.group_rows || [])[i]?.[j] || null)) }; };
/** A tab with the plan's groups: its own settings, at the places the groups have now. */
function withPlanGroups({ plan_lines, plan_names, ...r }) {
  if (!r.parent_id) return r;
  const now = { lines: plan_lines || [], names: cleanGroupNames(plan_names, plan_lines || []) }, own = layoutOf(r);
  if (sameLayout(own, now)) return r;
  const c = carryLayout(own, now);
  return { ...r, lines: now.lines, group_names: now.names, group_helpers: c.helpers, group_copies: c.copies, group_rows: c.rows };
}
async function withTests(rows) {
  const out = [];
  for (const stored of rows) {
    const r = withPlanGroups(stored);
    const sel = selectionOf(r);
    const match = await matching(r.org_id, r);
    const inSelection = match ? new Set(match.map(x => x.id)) : null;
    const placed = new Set((r.lines || []).flat());
    const loose = match ? match.filter(x => !x.is_helper && !placed.has(x.id)).map(x => x.id) : [];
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
    const ownRows = (r.group_rows || []).flat().filter(Boolean);
    const { rows: rowNames } = ownRows.length ? await query('SELECT r.id, r.identifier, d.name FROM dataset_rows r JOIN datasets d ON d.id = r.dataset_id WHERE d.org_id = $1 AND r.id = ANY($2::uuid[])', [r.org_id, ownRows.map(x => x.rowId)]) : { rows: [] };
    const rowOf = new Map(rowNames.map(x => [x.id, x]));
    const atPlace = (id, own) => ({ ...one(id), ...(own ? { row: { ...own, dataset: rowOf.get(own.rowId)?.name || null, name: rowOf.get(own.rowId)?.identifier || null, ...(rowOf.has(own.rowId) ? {} : { gone: true }) } } : {}) });
    const one = (id) => by.get(id)
      ? { id, title: by.get(id).title, project: by.get(id).project, helper: by.get(id).is_helper, helpers: helpersOf.get(id) || [], ...(withData.has(id) ? { data: true } : {}), ...(inSelection && !inSelection.has(id) ? { untagged: true } : {}) }
      : { id, title: null, gone: true };
    const { org_id, scope, ...rest } = r;
    // Which tests have a row of their own in each tab: the page asks before one is taken out for every tab.
    const tabs = (r.tabs || []).map(({ lines, rows: rs, ...t }) => ({ ...t, own_rows: [...new Set((lines || []).flatMap((l, i) => l.filter((_, j) => rs?.[i]?.[j])))] }));
    out.push({ ...rest, tabs, selection: sel, project_ids: r.project_ids || null, project_names: r.project_names || null, engines: Array.isArray(r.engines) && r.engines.length ? r.engines : null, group_names: cleanGroupNames(r.group_names, r.lines || []), group_helpers: cleanGroupHelpers(r.group_helpers, r.lines || []), group_copies: (r.lines || []).map((_, i) => (r.group_copies || [])[i] || []), test_copies: r.test_copies || {}, group_rows: (r.lines || []).map((l, i) => l.map((_, j) => r.group_rows?.[i]?.[j] || null)), tests: (r.lines || []).map((l, i) => l.map((id, j) => atPlace(id, r.group_rows?.[i]?.[j]))), loose: loose.map(one) });
  }
  return out;
}

export async function list(orgId) {
  const { rows } = await query(`SELECT ${COLS} ${FROM} WHERE b.org_id = $1 AND b.parent_id IS NULL ORDER BY lower(b.name)`, [orgId]);
  return withTests(rows);
}
export async function get(orgId, id) {
  if (!UUID.test(String(id))) return null;
  const { rows } = await query(`SELECT ${COLS} ${FROM} WHERE b.org_id = $1 AND b.id = $2`, [orgId, id]);
  return rows[0] ? (await withTests(rows))[0] : null;
}
/** By id or by name (any case): how CI and the command line name one. */
export async function find(orgId, idOrName) {
  const key = String(idOrName || '').trim();
  if (!key) return null;
  if (UUID.test(key)) return get(orgId, key);
  const { rows } = await query('SELECT id FROM saved_batches WHERE org_id = $1 AND parent_id IS NULL AND lower(name) = lower($2)', [orgId, key]);
  return rows[0] ? get(orgId, rows[0].id) : null;
}
const tabTaken = () => bad('This environment has a tab in this plan already', 'ENVIRONMENT_HAS_TAB', 409);
const taken = (err) => {
  if (err.code === '23505' && err.constraint === 'saved_batches_parent_env') return tabTaken();
  if (err.code === '23505') return /tag/.test(err.constraint || err.message || '') ? bad('This tag has a batch plan already', 'TAG_TAKEN', 409) : bad('A batch plan with this name exists already', 'NAME_TAKEN', 409);
  return err;
};
export async function create(orgId, { name, environmentId, lines, tag, scope, projectIds, device, engines, aiAnalysis, groupNames, groupHelpers, groupCopies, groupRows, testCopies, leftOut }, userId = null) {
  const t = cleanTag(tag);
  const sc = t ? null : cleanScope(scope), pr = t || sc ? await cleanProjects(orgId, projectIds) : null;
  const how = cleanRunSettings(device, engines);
  await selectionFree(orgId, { tag: t, scope: sc, projectIds: pr });
  // Named by what it is for; with projects, by them too ("smoke · Shop"), so two plans of a tag differ.
  const names = pr ? (await query('SELECT name FROM projects WHERE id = ANY($1::uuid[]) ORDER BY lower(name)', [pr])).rows.map(x => x.name) : [];
  const inProjects = (what) => (names.length ? `${what} · ${names.join(', ')}` : what).slice(0, 120);
  let fallback = t ? inProjects(t) : null;
  if (!t && sc) fallback = sc.kind === 'story' ? inProjects(sc.story) : sc.kind === 'jira' ? inProjects(sc.name || `Jira ${sc.of} ${sc.id}`) : names.length ? `All tests of ${names.join(', ')}`.slice(0, 120) : 'All tests';
  const n = cleanName(name ?? fallback), env = await cleanEnvironment(orgId, environmentId), l = await cleanLines(orgId, lines ?? [], groupNames);
  const g = cleanGroupNames(groupNames, l), gh = cleanGroupHelpers(groupHelpers, l), lo = await cleanLeftOut(orgId, leftOut);
  const gc = await cleanGroupCopies(orgId, groupCopies, l), tc = await cleanTestCopies(orgId, testCopies), gr = await cleanGroupRows(orgId, groupRows, l, g);
  try {
    const { rows: [b] } = await query('INSERT INTO saved_batches (org_id, name, environment_id, lines, created_by, tag, group_names, left_out, group_helpers, group_copies, test_copies, scope, project_ids, device, engines, ai_analysis, group_rows) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING id', [orgId, n, env, JSON.stringify(l), userId, t, JSON.stringify(g), JSON.stringify(lo), JSON.stringify(gh), JSON.stringify(gc), JSON.stringify(tc), sc ? JSON.stringify(sc) : null, pr, how.device, how.engines ? JSON.stringify(how.engines) : null, aiAnalysis === true, JSON.stringify(gr)]);
    return get(orgId, b.id);
  } catch (err) { throw taken(err); }
}
const groupsChanged = () => bad('The groups of this plan were changed in another tab or by somebody else. They are shown as they are now: make your change again.', 'GROUPS_CHANGED', 409);
// Everything is checked first and then written at once, or nothing is. Two people changing one plan at the
// same moment both keep their change: whoever comes second starts again from what the first one saved.
const CHANGED = Symbol('changed meanwhile');
export async function update(orgId, id, change) {
  for (let tries = 1; ; tries++) {
    try { return await updateOnce(orgId, id, change); }
    catch (err) { if (err !== CHANGED) throw err; if (tries >= 8) throw bad('This batch plan is being changed by somebody else right now. Try again in a moment.', 'PLAN_BUSY', 409); }
  }
}
// What a row of the plan is now (its version, which every write of it changes).
const versions = async (run, ids) => (await run('SELECT id, xmin::text AS v FROM saved_batches WHERE id = ANY($1::uuid[]) ORDER BY id', [ids])).rows.map(r => `${r.id}:${r.v}`).join();
async function updateOnce(orgId, id, { name, environmentId, lines, groupNames, groupHelpers, groupCopies, groupRows, testCopies, leftOut, device, engines, aiAnalysis, jiraStories, projectIds, from, seen }) {
  if (!UUID.test(String(id))) return null;
  const { rows: [own] } = await query('SELECT parent_id FROM saved_batches WHERE id = $1 AND org_id = $2', [id, orgId]);
  if (!own) return null;
  const mainId = own.parent_id || id, rowIds = [...new Set([mainId, id])];
  const version = await versions(query, rowIds);
  const before = await get(orgId, id);
  if (!before) return null;
  // Data, helper choices and rows are said by place: a page that shows other groups than the plan has now
  // (changed in another tab, or by somebody else) would set them for the wrong group. `seen`: its groups.
  if (seen && Array.isArray(seen.lines) && !sameLayout({ lines: seen.lines, names: cleanGroupNames(seen.groupNames, seen.lines) }, { lines: before.lines, names: before.group_names })) throw groupsChanged();
  // A tab's name, projects and Jira stories are the whole plan's: changed there, for every tab.
  const forPlan = {};      // column → value, written to the main plan's row
  // One tab per environment; a tab is always for one (a run as recorded is the main plan's).
  if (environmentId !== undefined && (environmentId || null) !== before.environment_id) {
    if (before.parent_id && !environmentId) throw bad('A tab is for an environment: choose one');
    if (environmentId && before.tabs.some(t => t.id !== id && t.environment_id === environmentId)) throw tabTaken();
  }
  const n = name === undefined ? before.name : cleanName(name);
  if (name !== undefined) forPlan.name = n;
  const env = environmentId === undefined ? before.environment_id : await cleanEnvironment(orgId, environmentId);
  const l = lines === undefined ? before.lines : await cleanLines(orgId, lines, groupNames === undefined ? before.group_names : groupNames);
  // Names follow their lines: new lines without names given keep the names they had, by position.
  const g = cleanGroupNames(groupNames === undefined ? before.group_names : groupNames, l);
  const gh = cleanGroupHelpers(groupHelpers === undefined ? before.group_helpers : groupHelpers, l);
  const lo = leftOut === undefined ? before.left_out : await cleanLeftOut(orgId, leftOut);
  const gc = groupCopies === undefined ? (before.group_copies || []).slice(0, l.length).concat(Array(Math.max(0, l.length - (before.group_copies || []).length)).fill([])) : await cleanGroupCopies(orgId, groupCopies, l);
  const tc = testCopies === undefined ? (before.test_copies || {}) : await cleanTestCopies(orgId, testCopies);
  const gr = await cleanGroupRows(orgId, groupRows === undefined ? carryRows(before, l) : groupRows, l, g, before.group_rows || []);
  if (before.parent_id) for (const c of [...gc, ...Object.values(tc)].flat()) c.environmentIds = null;
  // How it runs: what is not given stays as it was.
  const how = cleanRunSettings(device === undefined ? before.device : device, engines === undefined ? before.engines : engines);
  const ai = aiAnalysis === undefined ? before.ai_analysis === true : aiAnalysis === true;
  // Which projects' tests (a plan that finds its tests; picked tests are named one by one): one plan per
  // selection and project set still holds.
  if (projectIds !== undefined && before.selection.kind !== 'picked') {
    const pr = await cleanProjects(orgId, projectIds);
    const sel = before.selection;
    await selectionFree(orgId, { tag: before.tag, scope: before.tag ? null : sel.kind === 'jira' ? { kind: 'jira', of: sel.of, id: sel.id } : sel, projectIds: pr }, mainId);
    forPlan.project_ids = pr;
  }
  // A Jira sprint's stories, read again as a person (the route reads them): the plan follows the sprint.
  if (Array.isArray(jiraStories) && before.selection.kind === 'jira') {
    const { kind: _k, ...sel } = before.selection;
    forPlan.scope = JSON.stringify({ kind: 'jira', ...sel, stories: jiraStories.map(String).slice(0, 500), readAt: new Date().toISOString() });
  }
  try {
    await withTransaction(async (client) => {
    // The main plan's row first, whichever tab is changed: two changes at once wait for each other.
    const { rows: [main] } = await client.query('SELECT lines, group_names FROM saved_batches WHERE id = $1 AND org_id = $2 FOR UPDATE', [mainId, orgId]);
    if (!main) throw bad('This batch plan was deleted', 'NOT_FOUND', 404);
    if (await versions((t, p) => client.query(t, p), rowIds) !== version) throw CHANGED;
    for (const [column, value] of Object.entries(forPlan)) await client.query(`UPDATE saved_batches SET ${column} = $3, updated_at = NOW() WHERE id = $1 AND org_id = $2`, [mainId, orgId, value]);
    if (!sameLayout({ lines: main.lines || [], names: cleanGroupNames(main.group_names, main.lines || []) }, { lines: before.lines, names: before.group_names })) throw groupsChanged();
    await client.query('UPDATE saved_batches SET device = $3, engines = $4, ai_analysis = $5 WHERE id = $1 AND org_id = $2', [id, orgId, how.device, how.engines ? JSON.stringify(how.engines) : null, ai]);
    await client.query('UPDATE saved_batches SET name = $3, environment_id = $4, lines = $5, group_names = $6, left_out = $7, group_helpers = $8, group_copies = $9, test_copies = $10, group_rows = $11, environment_gone = CASE WHEN $12 THEN NULL ELSE environment_gone END, updated_at = NOW() WHERE id = $1 AND org_id = $2', [id, orgId, n, env, JSON.stringify(l), JSON.stringify(g), JSON.stringify(lo), JSON.stringify(gh), JSON.stringify(gc), JSON.stringify(tc), JSON.stringify(gr), environmentId !== undefined]);
    // The groups are the plan's: changed in one tab, they change in every tab, and what each has set for
    // them goes along. `from` says where each place stood before (two places of one test look the same).
    const was = { lines: before.lines, names: before.group_names }, now = { lines: l, names: g };
    if (!sameLayout(was, now)) {
      const said = originsOf(from, was.lines, l);
      const { rows: others } = await client.query('SELECT id, lines, group_names, group_helpers, group_copies, group_rows FROM saved_batches WHERE org_id = $1 AND id <> $2 AND (id = $3 OR parent_id = $3) ORDER BY id FOR UPDATE', [orgId, id, mainId]);
      for (const o of others) {
        const own = layoutOf(o), there = sameLayout(own, was) ? own : { ...was, ...carryLayout(own, was) };
        const c = carryLayout(there, now, said);
        await client.query('UPDATE saved_batches SET lines = $2, group_names = $3, group_helpers = $4, group_copies = $5, group_rows = $6, updated_at = NOW() WHERE id = $1', [o.id, JSON.stringify(l), JSON.stringify(g), JSON.stringify(c.helpers), JSON.stringify(c.copies), JSON.stringify(c.rows)]);
      }
    }
    });
  } catch (err) { throw err === CHANGED ? err : taken(err); }
  return get(orgId, id);
}
/** A tab for another environment: the plan's groups, with the data, helper choices, left-out steps and
 * settings of the plan (or of the tab `id`) as they are now, changed on their own from here on. Data that is only for other environments stays out of the copy. */
export async function addEnvironment(orgId, id, environmentId, userId = null) {
  const from = await get(orgId, id);
  if (!from) return null;
  const env = await cleanEnvironment(orgId, environmentId);
  if (!env) throw bad('Choose the environment the tab is for');
  if (from.tabs.some(t => t.environment_id === env)) throw tabTaken();
  const forIt = (list) => (list || []).filter(c => !c.environmentIds || c.environmentIds.includes(env)).map(c => ({ ...c, environmentIds: null }));
  const tc = Object.fromEntries(Object.entries(from.test_copies || {}).map(([t, l]) => [t, forIt(l)]).filter(([, l]) => l.length));
  try {
    const { rows: [b] } = await query(
      `INSERT INTO saved_batches (org_id, parent_id, name, environment_id, created_by, lines, group_names, left_out, group_helpers, device, engines, ai_analysis, group_rows, group_copies, test_copies)
       SELECT org_id, COALESCE(parent_id, id), name, $3, $4, $7, $8, left_out, $9, device, engines, ai_analysis, $10, $5, $6 FROM saved_batches WHERE id = $1 AND org_id = $2 RETURNING id`,
      [id, orgId, env, userId, JSON.stringify((from.group_copies || []).map(forIt)), JSON.stringify(tc), JSON.stringify(from.lines), JSON.stringify(from.group_names), JSON.stringify(from.group_helpers), JSON.stringify(from.group_rows)]);
    return get(orgId, b.id);
  } catch (err) { throw taken(err); }
}
/** The plan a batch in this environment runs by: the environment's tab, else the main plan.
 * `environment` null = as recorded: the main plan. */
export async function forEnvironment(orgId, plan, environment) {
  if (environment && plan.environment_id === environment.id) return plan;
  const tabs = plan.tabs || [];
  const at = (environment && tabs.find(t => !t.main && t.environment_id === environment.id)) || tabs.find(t => t.main);
  return !at || at.id === plan.id ? plan : (await get(orgId, at.id)) || plan;
}
/** The plan of a tag: the one for exactly these projects, else the tag's plan for every project; or null. */
export async function forTag(orgId, tag, projectIds = null) {
  const t = typeof tag === 'string' ? tag.trim() : '';
  if (!t) return null;
  return forSelection(orgId, { tag: t, projectIds });
}
/** The plan of a selection a batch is started with (`tag`, `story`, or `all` of `projectIds`), or null:
 * a batch of that selection runs by it everywhere (the page, CI, schedules). The plan for exactly the
 * projects asked comes first; a tag's or story's plan for every project serves any projects (the batch
 * then runs its tests of those projects); "all" is only the plan of the same projects. */
export async function forSelection(orgId, { tag = null, story = null, all = false, projectIds = null } = {}) {
  if (!tag && !story && !all) return null;
  const { rows } = await query('SELECT id, tag, scope, project_ids FROM saved_batches WHERE org_id = $1 AND (tag IS NOT NULL OR scope IS NOT NULL) ORDER BY created_at', [orgId]);
  const asked = JSON.stringify([...(projectIds || [])].sort());
  const of = rows.filter(r => {
    const o = r.scope || {};
    if (tag) return r.tag === String(tag).trim();
    if (r.tag) return false;
    return story ? o.kind === 'story' && String(o.story).toLowerCase() === String(story).trim().toLowerCase() : o.kind === 'all';
  });
  const exact = of.find(r => JSON.stringify([...(r.project_ids || [])].sort()) === asked);
  const whole = all ? null : of.find(r => !(r.project_ids || []).length);
  const pick = exact || whole;
  return pick ? get(orgId, pick.id) : null;
}
/** The tests a plan runs now, in lines: a tag's plan takes the tag's tests at this moment; a tag test
 * in no group is a line of its own (helper tests are not run on their own). A test of a group that no
 * longer has the tag, or is not of `projectIds`, stays in its line with the reason it cannot run
 * (`notNow`): the tests after it started from it, so the rest of its line is skipped, said.
 * → { lines, names, helpers, copies, rows (by place), notNow: Map<testId, reason> } */
export async function linesNow(orgId, plan, { projectIds = null } = {}) {
  const scoped = projectIds && projectIds.length ? projectIds : null;
  const notNow = new Map();
  const isGroup = (l, nm) => l.length > 1 || !!nm;
  const copiesOf = (l, i, nm) => (isGroup(l, nm) ? (plan.group_copies || [])[i] || [] : (plan.test_copies || {})[l[0]] || []);
  const sel = selectionOf(plan);
  if (sel.kind === 'picked' && !scoped) {
    const names = cleanGroupNames(plan.group_names, plan.lines || []);
    return { lines: plan.lines || [], names, helpers: cleanGroupHelpers(plan.group_helpers, plan.lines || []), copies: (plan.lines || []).map((l, i) => copiesOf(l, i, names[i])), rows: plan.group_rows || [], notNow };
  }
  const match = await matching(orgId, plan);
  const inSelection = match ? new Set(match.map(x => x.id)) : null;
  const placedIds = (plan.lines || []).flat();
  const { rows: placedRows } = placedIds.length ? await query('SELECT s.id, s.project_id FROM sessions s JOIN projects p ON p.id = s.project_id WHERE p.org_id = $1 AND s.id = ANY($2::uuid[])', [orgId, placedIds]) : { rows: [] };
  const by = new Map([...placedRows, ...(match || [])].map(r => [r.id, { ...r, tagged: !inSelection || inSelection.has(r.id) }]));
  const inScope = (r) => !scoped || scoped.includes(r.project_id);
  const lines = [], names = [], helpers = [], copies = [], rows = [];
  const choices = cleanGroupHelpers(plan.group_helpers, plan.lines || []);
  (plan.lines || []).forEach((l, i) => {
    // A line whose tests are all out (none of the selection, none of these projects) is not this batch's.
    if (!l.some(id => by.get(id)?.tagged && inScope(by.get(id)))) return;
    for (const id of l) {
      const r = by.get(id);
      if (r && !r.tagged) notNow.set(id, outWords(sel));
      else if (r && !inScope(r)) notNow.set(id, 'it is not in the projects chosen for this batch');
    }
    const nm = (plan.group_names || [])[i] || (l.length > 1 ? `Group ${i + 1}` : '');
    lines.push(l); names.push(nm); helpers.push(choices[i]); copies.push(copiesOf(l, i, nm)); rows.push((plan.group_rows || [])[i] || []);
  });
  if (match) {
    const placed = new Set(placedIds);
    for (const r of match) if (!placed.has(r.id) && !r.is_helper && inScope(r)) { lines.push([r.id]); names.push(''); helpers.push({}); copies.push((plan.test_copies || {})[r.id] || []); rows.push([]); }
  }
  return { lines, names, helpers, copies, rows, notNow };
}
export async function remove(orgId, id) {
  if (!UUID.test(String(id))) return false;
  // A tab's earlier batches stay the plan's.
  await query('UPDATE run_batches SET saved_batch_id = t.parent_id FROM saved_batches t WHERE run_batches.saved_batch_id = t.id AND t.id = $1 AND t.org_id = $2 AND t.parent_id IS NOT NULL', [id, orgId]);
  const { rowCount } = await query('DELETE FROM saved_batches WHERE id = $1 AND org_id = $2', [id, orgId]);
  return rowCount > 0;
}
