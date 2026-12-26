// Page elements (migration 151; the rules in words: lib/pageElements.js). An element belongs to one
// workspace and is used by the steps of any project, on any website (`site` is where it was first seen). Each step keeps its own copy of the
// selectors, which is what a run, an export and an installed app read. So:
//   linkSteps   gives every step that has selectors its element: one with exactly the same selectors,
//               or a new one. It never changes a step's selectors. It is asked for
//               whenever elements are read or a step was saved, so no way of making steps (recording,
//               copying, importing, a run that learned an element) needs to know about it. A step whose
//               selectors were changed on their own moves to the element that has them.
//   change      changes an element in all its steps, or gives some of them an element of their own.
// Everything that writes takes one lock per workspace, so two requests never make the same element twice.
import crypto from 'node:crypto';
import { query, withTransaction } from '../db/connection.js';
import { LOCATOR_COLUMNS, MOST_LOCATORS, SHARED_SQL, siteOf, pageOf, locatorsOf, fingerprintOf, sameFrame, cleanLocators, cleanName, nameFor, looksAlike, saidOf, sayIn, wordsFor } from '../lib/pageElements.js';
import { sanitizeFrameChain } from '../lib/frameChain.js';
import { kindOfSelector } from '../lib/codeImport/stepCode.js';
import { selectorNames } from '../lib/selectorVariables.js';
import { isGeneratedName } from '../lib/generatedValues.js';
import { rememberedByStep } from '../lib/variables.js';
import { plainStep } from '../lib/runPage/stepLabels.js';
import { columnsOf } from './datasetService.js';
import { listFor } from './testDataService.js';

const refuse = (status, code, message, more = {}) => Object.assign(new Error(message), { status, code, ...more });
// Who changes something waits for the workspace's lock; who only reads does not (a page that waits holds a
// connection of the pool), and shows what is linked so far. While rows are changed, no wait for a row is
// longer than Postgres needs to see two requests waiting for each other: ours gives way and tries again,
// never the person who moves a step.
const lock = async (db, orgId) => { await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`page-elements:${orgId}`]); await db.query("SET LOCAL lock_timeout = '600ms'"); };
const tryLock = async (db, orgId) => (await db.query('SELECT pg_try_advisory_xact_lock(hashtext($1)) AS got', [`page-elements:${orgId}`])).rows[0].got;
async function writing(fn) {
  for (let i = 1; ; i++) {
    try { return await withTransaction(fn); } catch (err) {
      if (!['40P01', '55P03'].includes(err.code)) throw err;
      if (i === 6) throw refuse(409, 'BUSY', 'These tests are being changed by someone else right now. Try again in a moment.');
      await new Promise((r) => setTimeout(r, 40 * i + Math.random() * 60));
    }
  }
}
const BATCH = 1000;

const OWN = `array_remove(ARRAY[${LOCATOR_COLUMNS.map((c) => `NULLIF(a.${c}, '')`).join(', ')}]::text[], NULL)`;
const HAS = `(NULLIF(a.locator_value_1, '') IS NOT NULL AND ${SHARED_SQL})`;
const OF_ORG = 'FROM actions a JOIN sessions s ON s.id = a.session_id JOIN projects p ON p.id = s.project_id LEFT JOIN page_elements e ON e.id = a.element_id';
// A step without its element: none yet, one whose selectors are no longer the step's, or one it should not have.
const LOOSE = `CASE WHEN ${HAS} THEN (a.element_id IS NULL OR e.locators IS DISTINCT FROM ${OWN} OR e.frame_chain IS DISTINCT FROM NULLIF(a.frame_chain, 'null'::jsonb)) ELSE a.element_id IS NOT NULL END`;

// At most BATCH steps in one go. A step someone is changing at this moment is left for the next time
// (SKIP LOCKED), so this never waits for a person, nor a person long for this. → the steps it took.
async function linkWithin(db, orgId, sessionIds) {
  const { rows } = await db.query(
    `SELECT a.id, a.session_id, a.sequence, a.action_type, a.url, a.value, a.code, a.frame_chain, a.element_id, ${LOCATOR_COLUMNS.map((c) => `a.${c}`).join(', ')}, ${HAS} AS has,
            e.name AS had_name, e.kept AS had_kept, (SELECT b.element_id FROM actions b WHERE b.id = a.source_action_id) AS source_element,
            CASE WHEN a.url ~* '^https?://' THEN a.url ELSE COALESCE(
              (SELECT b.url FROM actions b WHERE b.session_id = a.session_id AND b.sequence < a.sequence AND b.url ~* '^https?://' ORDER BY b.sequence DESC LIMIT 1),
              (SELECT b.url FROM actions b WHERE b.session_id = a.session_id AND b.url ~* '^https?://' ORDER BY b.sequence LIMIT 1)) END AS address
       ${OF_ORG}
      WHERE p.org_id = $1 ${sessionIds ? 'AND a.session_id = ANY($2::uuid[])' : ''} AND ${LOOSE}
      ORDER BY s.created_at, a.session_id, a.sequence LIMIT ${BATCH} FOR NO KEY UPDATE OF a SKIP LOCKED`, sessionIds ? [orgId, sessionIds] : [orgId]);
  if (!rows.length) return [];
  const out = rows.filter((r) => !r.has).map((r) => r.id);
  if (out.length) await db.query('UPDATE actions SET element_id = NULL WHERE id = ANY($1::uuid[])', [out]);
  const steps = rows.filter((r) => r.has).map((r) => {
    const locators = locatorsOf(r), site = siteOf(r.address);
    return { ...r, locators, site, fingerprint: fingerprintOf(locators, r.frame_chain) };
  });
  const prints = [...new Set(steps.map((r) => r.fingerprint))];
  const { rows: known } = prints.length ? await db.query('SELECT id, fingerprint FROM page_elements WHERE org_id = $1 AND fingerprint = ANY($2::text[]) ORDER BY created_at, id', [orgId, prints]) : { rows: [] };
  const by = new Map();
  for (const k of known) by.set(k.fingerprint, [...(by.get(k.fingerprint) || []), k.id]);
  const made = [], pairs = [];
  for (const r of steps) {
    let ids = by.get(r.fingerprint);
    if (!ids) {
      // The name a person gave goes along with a step that leaves its element.
      const name = r.had_kept && r.had_name ? r.had_name : nameFor(r);
      const id = crypto.randomUUID();
      made.push({ id, site: r.site, page: pageOf(r.address), name, locators: r.locators, frame: r.frame_chain ?? null, fingerprint: r.fingerprint });
      ids = [id]; by.set(r.fingerprint, ids);
    }
    // A copy of a step belongs where the step it was copied from does.
    pairs.push({ step: r.id, element: ids.includes(r.source_element) ? r.source_element : ids[0] });
  }
  if (made.length) await db.query(
    `INSERT INTO page_elements (id, org_id, site, page, name, locators, frame_chain, fingerprint)
     SELECT (m->>'id')::uuid, $1, m->>'site', m->>'page', m->>'name', ARRAY(SELECT l FROM jsonb_array_elements_text(m->'locators') WITH ORDINALITY t(l, n) ORDER BY n), NULLIF(m->'frame', 'null'::jsonb), m->>'fingerprint'
       FROM jsonb_array_elements($2::jsonb) m`, [orgId, JSON.stringify(made)]);
  if (pairs.length) await db.query('UPDATE actions a SET element_id = x.element FROM unnest($1::uuid[], $2::uuid[]) AS x(step, element) WHERE a.id = x.step', [pairs.map((x) => x.step), pairs.map((x) => x.element)]);
  return rows.map((r) => r.id);
}

/** Gives every step of the workspace (or of these tests) its element. → how many were without one. */
export async function linkSteps(orgId, sessionIds = null, { wait = true } = {}) {
  if (!orgId) return 0;
  const seen = new Set();
  for (;;) {
    const { rows } = await query(`SELECT 1 ${OF_ORG} WHERE p.org_id = $1 ${sessionIds ? 'AND a.session_id = ANY($2::uuid[])' : ''} AND ${LOOSE} LIMIT 1`, sessionIds ? [orgId, sessionIds] : [orgId]);
    if (!rows.length) break;
    const took = await withTransaction(async (db) => {
      if (wait) await lock(db, orgId); else if (!(await tryLock(db, orgId))) return [];
      return linkWithin(db, orgId, sessionIds);
    });
    const before = seen.size;
    for (const id of took) seen.add(id);
    if (took.length < BATCH || seen.size === before) break;
  }
  return seen.size;
}
// Reading goes on with what is linked already when linking cannot be done now.
const linkForReading = (orgId, sessionIds) => linkSteps(orgId, sessionIds, { wait: false }).catch((err) => { console.error('page elements, linking:', err.message); return 0; });
// Inside a change, under the lock: a step edited or recorded a moment ago counts as it is now.
async function linkNow(db, orgId) { while ((await linkWithin(db, orgId, null)).length === BATCH); }
/** The tests recorded before page elements existed: once at start, one workspace at a time. */
export async function linkEveryWorkspace() {
  const { rows } = await query('SELECT id FROM organizations ORDER BY created_at');
  let n = 0;
  // One that fails is linked when someone opens it; the rest go on.
  for (const r of rows) n += await linkSteps(r.id).catch((err) => { console.error('page elements, linking:', err.message); return 0; });
  return n;
}

// The websites its steps are on; where it was first seen when none of them says.
const sitesOf = (e) => { const s = [...new Set((e.origins || []).map(siteOf).filter(Boolean))].sort(); return s.length ? s : e.site ? [e.site] : []; };
const siteOfStep = (a, e) => siteOf(a.url) || e.site;
const shape = (e) => ({
  id: e.id, name: e.name, site: e.site, sites: sitesOf(e), page: e.page, locators: e.locators, frameChain: e.frame_chain ?? null, version: e.version,
  steps: e.steps ?? 0, tests: e.tests ?? 0, inTest: e.in_test ?? null, projects: e.projects ?? 0, changedAt: e.changed_at, changedBy: e.changed_by_name ?? null, createdAt: e.created_at,
});
const ELEMENT = `SELECT e.*, COALESCE(NULLIF(u.name, ''), u.email) AS changed_by_name, n.steps, n.tests, n.projects, n.origins, n.in_test
  FROM page_elements e LEFT JOIN users u ON u.id = e.changed_by
  LEFT JOIN LATERAL (SELECT count(*)::int AS steps, count(DISTINCT a.session_id)::int AS tests, count(DISTINCT s.project_id)::int AS projects, min(s.title) AS in_test,
                            array_remove(array_agg(DISTINCT substring(a.url from '^https?://[^/?#]+')), NULL) AS origins
                       FROM actions a JOIN sessions s ON s.id = a.session_id WHERE a.element_id = e.id) n ON true`;

// For the elements `only` (or all), the ones each may be the same as: not those a person said are not.
// A selector that very many elements share ("the button") says nothing about two of them.
const TOO_COMMON = 20;
function alikeMap(rows, different, only = null) {
  const no = new Set(different.map((d) => `${d.a_id}:${d.b_id}`));
  const bySelector = new Map(), out = new Map();
  for (const e of rows) for (const l of new Set(e.locators)) { const at = bySelector.get(l); if (at) at.push(e); else bySelector.set(l, [e]); }
  for (const e of rows) {
    if (only && !only.has(e.id)) continue;
    const near = new Set();
    for (const l of e.locators) { const at = bySelector.get(l); if (at.length <= TOO_COMMON) for (const o of at) near.add(o); }
    near.delete(e);
    const same = [...near].filter((o) => !no.has(e.id < o.id ? `${e.id}:${o.id}` : `${o.id}:${e.id}`) && looksAlike(e, o));
    if (same.length) out.set(e.id, same.map((o) => ({ id: o.id, name: o.name, version: o.version, locators: o.locators, changedAt: o.changed_at })));
  }
  return out;
}
// … each with one of its tests, to tell two "Sign in button" apart.
async function withTests(alike) {
  const ids = [...new Set([...alike.values()].flat().map((o) => o.id))];
  if (!ids.length) return alike;
  const { rows } = await query('SELECT a.element_id, min(s.title) AS title, count(DISTINCT s.id)::int AS n FROM actions a JOIN sessions s ON s.id = a.session_id WHERE a.element_id = ANY($1::uuid[]) GROUP BY a.element_id', [ids]);
  const by = new Map(rows.map((r) => [r.element_id, r]));
  for (const list of alike.values()) for (const o of list) { o.inTest = by.get(o.id)?.title ?? null; o.tests = by.get(o.id)?.n ?? 0; }
  return alike;
}
// The elements that have a selector in common with these.
async function nearTo(orgId, elements) {
  const selectors = [...new Set(elements.flatMap((e) => e.locators))];
  if (!selectors.length) return new Map();
  const { rows } = await query('SELECT id, name, locators, frame_chain, version, changed_at FROM page_elements WHERE org_id = $1 AND locators && $2::text[]', [orgId, selectors]);
  return withTests(alikeMap(rows, await differentOf({ query }, orgId), new Set(elements.map((e) => e.id))));
}
const differentOf = async (db, orgId) => (await db.query('SELECT d.a_id, d.b_id FROM page_element_different d JOIN page_elements e ON e.id = d.a_id WHERE e.org_id = $1', [orgId])).rows;

/** Every element of the workspace. One nobody named and no test uses any more is taken away first. */
export async function list(orgId) {
  await linkForReading(orgId, null);
  await withTransaction(async (db) => { if (await tryLock(db, orgId)) await db.query('DELETE FROM page_elements e WHERE e.org_id = $1 AND NOT e.kept AND NOT EXISTS (SELECT 1 FROM actions a WHERE a.element_id = e.id)', [orgId]); });
  const { rows } = await query(`${ELEMENT} WHERE e.org_id = $1 ORDER BY e.site, lower(e.name), e.created_at`, [orgId]);
  const alike = await withTests(alikeMap(rows, await differentOf({ query }, orgId)));
  return rows.map((e) => ({ ...shape(e), alike: alike.get(e.id) || [] }));
}

async function usesOf(db, e) {
  const { rows } = await db.query(
    `SELECT a.*, s.title, s.is_helper, p.id AS project_id, p.name AS project_name FROM actions a JOIN sessions s ON s.id = a.session_id JOIN projects p ON p.id = s.project_id
      WHERE a.element_id = $1 ORDER BY p.name, s.title, s.id, a.sequence`, [e.id]);
  return rows.map((r) => ({ actionId: r.id, site: siteOfStep(r, e), sequence: r.sequence, words: wordsOf(r), actionType: r.action_type, sessionId: r.session_id, test: r.title, helper: !!r.is_helper, projectId: r.project_id, project: r.project_name }));
}
const wordsOf = (a) => { try { return String(plainStep(a) || ''); } catch { return ''; } };

const IS_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
async function own(db, orgId, id, forUpdate = false) {
  if (!IS_ID.test(String(id || ''))) throw refuse(404, 'NOT_FOUND', 'That element is no longer here');
  const { rows: [e] } = await db.query(`SELECT * FROM page_elements WHERE id = $1 AND org_id = $2 ${forUpdate ? 'FOR UPDATE' : ''}`, [id, orgId]);
  if (!e) throw refuse(404, 'NOT_FOUND', 'That element is no longer here');
  return e;
}

/** One element: where it is used, what it was before, and which others may be the same. */
export async function get(orgId, id) {
  await linkForReading(orgId, null);
  const { rows: [e] } = await query(`${ELEMENT} WHERE e.org_id = $1 AND e.id = $2`, [orgId, id]);
  if (!e) throw refuse(404, 'NOT_FOUND', 'That element is no longer here');
  const { rows: before } = await query(
    `SELECT v.id, v.locators, v.frame_chain, v.replaced_at, COALESCE(NULLIF(u.name, ''), u.email) AS by FROM page_element_versions v LEFT JOIN users u ON u.id = v.replaced_by
      WHERE v.element_id = $1 AND NOT COALESCE(v.steps->0 ? 'movedFrom', false) ORDER BY v.replaced_at DESC, v.id LIMIT 20`, [id]);
  return {
    ...shape(e), alike: (await nearTo(orgId, [e])).get(id) || [], uses: await usesOf({ query }, e),
    earlier: before.map((v) => ({ id: v.id, locators: v.locators, frameChain: v.frame_chain, replacedAt: v.replaced_at, replacedBy: v.by })),
  };
}

/** The elements of a test's steps: { actionId: element }. */
export async function ofTest(orgId, sessionId) {
  await linkForReading(orgId, null); // all of them: "used in 8 steps" is the same number on every page
  const { rows } = await query(`SELECT a.id AS action_id, x.* FROM actions a JOIN (${ELEMENT} WHERE e.org_id = $1) x ON x.id = a.element_id WHERE a.session_id = $2`, [orgId, sessionId]);
  const alike = await nearTo(orgId, rows);
  return Object.fromEntries(rows.map((r) => [r.action_id, { ...shape(r), alike: alike.get(r.id) || [] }]));
}

export async function rename(orgId, id, name) {
  const { rows: [e] } = await query('UPDATE page_elements SET name = $3, kept = true WHERE id = $1 AND org_id = $2 RETURNING id', [id, orgId, cleanName(name)]);
  if (!e) throw refuse(404, 'NOT_FOUND', 'That element is no longer here');
  return (await query(`${ELEMENT} WHERE e.id = $1`, [id])).rows.map(shape)[0];
}

// The steps get these selectors. What else goes with them, as when one step is edited by hand
// (sessionService.updateAction): a step from code is from now on found here, not by the code's own
// locator; and the accepted pictures of a "Looks the same" step that looks at something else are forgotten.
async function writeSteps(db, ids, locators, frameChain) {
  if (!ids.length) return;
  const { rows: before } = await db.query(`SELECT session_id, frame_chain, ${LOCATOR_COLUMNS.join(', ')} FROM actions WHERE id = ANY($1::uuid[])`, [ids]);
  await db.query(`DELETE FROM step_looks l USING actions a WHERE a.id = ANY($1::uuid[]) AND l.action_id::text = a.id::text AND a.action_type = 'assert-looks-same' AND a.locator_value_1 IS DISTINCT FROM $2`, [ids, locators[0]]);
  await db.query(
    `UPDATE actions SET ${LOCATOR_COLUMNS.map((c, i) => `${c} = $${i + 2}`).join(', ')}, locator_type = $9, frame_chain = $10::jsonb,
            code = CASE WHEN code ? 'locator' THEN (code - 'always') || '{"learned":["edited"]}'::jsonb ELSE code END
      WHERE id = ANY($1::uuid[])`,
    [ids, ...LOCATOR_COLUMNS.map((_, i) => locators[i] ?? null), kindOfSelector(locators[0]), frameChain ? JSON.stringify(frameChain) : null]);
  await followOthers(db, before, locators, frameChain);
}
// A check against one of these elements, or a gap to one (`other`, runner elementValues.js), holds its selectors itself: it
// finds it the new way too, in every test where no step uses the old ones any more.
async function followOthers(db, before, locators, frameChain) {
  const { rows } = await db.query(
    `SELECT id, session_id, value FROM actions WHERE session_id = ANY($1::uuid[]) AND action_type IN ('assert-element-has', 'assert-any', 'remember') AND value LIKE '%"other"%' FOR NO KEY UPDATE`, [[...new Set(before.map((r) => r.session_id))]]);
  for (const r of rows) {
    let value;
    try { value = JSON.parse(r.value); } catch { continue; }
    const followed = [];
    const look = (v) => {
      if (!v || typeof v !== 'object') return;
      const o = v.other;
      if (Array.isArray(o?.locatorValues) && before.some((b) => b.session_id === r.session_id && JSON.stringify(locatorsOf(b)) === JSON.stringify(o.locatorValues) && sameFrame(b.frame_chain, o.frameChain ?? null))) followed.push(o);
      for (const x of Object.values(v)) look(x);
    };
    look(value);
    if (!followed.length) continue;
    const { rows: [still] } = await db.query(`SELECT 1 FROM actions WHERE session_id = $1 AND to_jsonb(ARRAY_REMOVE(ARRAY[${LOCATOR_COLUMNS.join(', ')}]::text[], NULL)) = $2::jsonb LIMIT 1`, [r.session_id, JSON.stringify(followed[0].locatorValues)]);
    if (still) continue;
    for (const o of followed) { o.locatorValues = [...locators]; o.locatorType = kindOfSelector(locators[0]); delete o.code; if (frameChain) o.frameChain = frameChain; else delete o.frameChain; }
    await db.query('UPDATE actions SET value = $2 WHERE id = $1', [r.id, JSON.stringify(value)]);
  }
}

// Tests among `steps` in which a variable the new selectors name has no value that we can see.
async function withoutValue(orgId, locators, sessionIds) {
  const names = [...new Set(locators.flatMap(selectorNames))].filter((n) => !isGeneratedName(n));
  if (!names.length || !sessionIds.length) return [];
  const { rows: wide } = await query(
    `SELECT name FROM dynamic_placeholders WHERE org_id = $1 AND name = ANY($2::text[])
     UNION SELECT v.key FROM environment_variables v JOIN environments e ON e.id = v.environment_id WHERE e.org_id = $1 AND v.key = ANY($2::text[])`, [orgId, names]);
  const left = names.filter((n) => !wide.some((w) => w.name === n));
  if (!left.length) return [];
  const { rows: tests } = await query('SELECT id, title, secrets_encrypted FROM sessions WHERE id = ANY($1::uuid[]) ORDER BY title', [sessionIds]);
  const { rows: steps } = await query("SELECT session_id, action_type, value FROM actions WHERE session_id = ANY($1::uuid[]) AND action_type IN ('remember', 'assert-network-request', 'api-call', 'db-query', 'email')", [sessionIds]);
  const { rows: sets } = await query('SELECT * FROM datasets WHERE org_id = $1', [orgId]);
  const out = [];
  for (const t of tests) {
    const has = new Set([...Object.keys(t.secrets_encrypted || {}), ...steps.filter((s) => s.session_id === t.id).flatMap(rememberedByStep)]);
    const listed = new Set(((await listFor(t.id)) || []).map((d) => d.datasetId));
    for (const d of sets) if (listed.has(d.id)) for (const c of columnsOf(d)) has.add(c.name);
    const missing = left.filter((n) => !has.has(n));
    if (missing.length) out.push({ sessionId: t.id, test: t.title, names: missing });
  }
  return out;
}

/** Before a change is saved: where the element is used, and the tests a variable in it has no value in. */
export async function preview(orgId, { pageElementId, locators, frameChain }) {
  await linkForReading(orgId, null);
  const e = await own({ query }, orgId, pageElementId);
  const uses = await usesOf({ query }, e);
  const list = locators ? cleanLocators(locators) : e.locators;
  // What it would be called today, to offer when the button now says something else.
  const called = list.length ? nameFor({ action_type: uses[0]?.actionType, ...Object.fromEntries(list.map((l, i) => [LOCATOR_COLUMNS[i], l])) }) : null;
  // An element that has these selectors already: steps that are changed on their own will use that one.
  const frame = frameChain === undefined ? e.frame_chain : frameChain === null ? null : sanitizeFrameChain(frameChain);
  const { rows: [has] } = list.length ? await query(`${ELEMENT} WHERE e.org_id = $1 AND e.fingerprint = $2 AND e.id <> $3 ORDER BY e.created_at LIMIT 1`, [orgId, fingerprintOf(list, frame), e.id]) : { rows: [] };
  const already = has ? { id: has.id, name: has.name, steps: has.steps, tests: has.tests } : null;
  return { version: e.version, uses, called, already, withoutValue: await withoutValue(orgId, list, [...new Set(uses.map((u) => u.sessionId))]) };
}

// An element's steps, held until the change is saved. One whose selectors were edited on their own a moment
// ago is not among them: it is another element's now, and gets its own the next time elements are read.
async function stepsOf(db, e) {
  const { rows } = await db.query(
    `SELECT a.id, a.session_id, a.action_type, a.input_type, a.value, a.visual_check_data, a.url, a.locator_type, a.code, a.frame_chain, ${LOCATOR_COLUMNS.map((c) => `a.${c}`).join(', ')} FROM actions a
      WHERE a.element_id = $1 ORDER BY a.session_id, a.sequence, a.id FOR NO KEY UPDATE OF a`, [e.id]);
  return rows.filter((r) => JSON.stringify(locatorsOf(r)) === JSON.stringify(e.locators) && sameFrame(r.frame_chain, e.frame_chain));
}
// Some steps exactly as they were: the places of their selectors, the kind of the first, and what their
// code said (unless the code was imported anew since). `named`: the change gave the element another name
// ({ from, to }), so what each step called it is kept too.
const asStored = (rows, named = null, movedFrom = null) => rows.map((r) => ({ id: r.id, locators: LOCATOR_COLUMNS.map((c) => r[c] ?? null), type: r.locator_type ?? null, code: r.code ?? null, ...(named ? { said: saidOf(r), named } : {}), ...(movedFrom ? { movedFrom } : {}) }));
// Steps say other words for their element: `wordsOf(step)` gives them, null leaves the step as it is.
async function say(db, rows, wordsOf) {
  for (const r of rows) {
    const now = sayIn(r, wordsOf(r));
    if (now?.value !== undefined) await db.query('UPDATE actions SET value = $2 WHERE id = $1', [r.id, now.value]);
    if (now?.visual_check_data) await db.query('UPDATE actions SET visual_check_data = $2 WHERE id = $1', [r.id, JSON.stringify(now.visual_check_data)]);
  }
}
const putBack = (db, ids, steps) => db.query(
  `UPDATE actions a SET ${LOCATOR_COLUMNS.map((c, i) => `${c} = x.locators->>${i}`).join(', ')}, locator_type = x.type,
          code = CASE WHEN a.code - 'learned' - 'always' = x.code - 'learned' - 'always' THEN x.code ELSE a.code END
     FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, locators jsonb, type text, code jsonb) WHERE a.id = x.id AND a.id = ANY($1::uuid[])`, [ids, JSON.stringify(steps)]);

/**
 * Changes an element's selectors. `scope`:
 *   everywhere  in every step that uses it
 *   tests       in the steps of `sessionIds`        (the rest keep what they have)
 *   site        in the steps on the website `site`
 *   step        in the step `actionId`
 * Chosen steps get an element of their own (or the one that already has these selectors), unless they are
 * all there is: then it is the element itself that changes. `version`: the one the person was looking at.
 * `name`: what it is called from now on, when the person says it is another thing; the changed steps say it too.
 */
export async function change(orgId, id, { locators, frameChain, scope = 'everywhere', sessionIds = [], actionId = null, site = null, version = null, name = null } = {}, { userId = null } = {}) {
  const next = cleanLocators(locators);
  const called = name == null ? null : cleanName(name);
  const frame = frameChain === undefined ? undefined : frameChain === null ? null : sanitizeFrameChain(frameChain);
  if (frameChain && !frame) throw refuse(400, 'BAD_INPUT', 'The frame this element is in could not be read. Copy the element again.');
  if (!['everywhere', 'tests', 'site', 'step'].includes(scope)) throw refuse(400, 'BAD_INPUT', 'scope is everywhere, tests, site or step');
  if (scope === 'tests' && !Array.isArray(sessionIds)) throw refuse(400, 'BAD_INPUT', 'sessionIds is a list of tests');
  return apply(orgId, id, { next, frame, scope, sessionIds, actionId, site, version, userId, called });
}
// `back`: the earlier version being gone back to, taken as it was.
async function apply(orgId, id, { next, frame, scope, sessionIds, actionId, site, version, userId, back = null, called = null }) {
  await linkSteps(orgId);
  return writing(async (db) => {
    await lock(db, orgId);
    await linkNow(db, orgId);
    const e = await own(db, orgId, id, true);
    if (version != null && Number(version) !== e.version) {
      const { rows: [u] } = await db.query("SELECT COALESCE(NULLIF(name, ''), email) AS name FROM users WHERE id = $1", [e.changed_by]);
      throw refuse(409, 'ELEMENT_CHANGED', back ? `${u?.name || 'Someone'} has changed this element since. Nothing was changed back. Open it to see how it is now.`
        : `${u?.name || 'Someone'} changed this element while you were editing it. Close this, look at it again, and make your change on top.`);
    }
    const chain = frame === undefined ? e.frame_chain : frame;
    const all = await stepsOf(db, e);
    const chosen = scope === 'everywhere' ? all : scope === 'site' ? all.filter((a) => siteOfStep(a, e) === site) : scope === 'step' ? all.filter((a) => a.id === actionId) : all.filter((a) => sessionIds.includes(a.session_id));
    if (scope !== 'everywhere' && !chosen.length) throw refuse(400, 'BAD_INPUT', 'None of the chosen tests uses this element any more');
    const tests = new Set(chosen.map((a) => a.session_id)).size;
    if (JSON.stringify(next) === JSON.stringify(e.locators) && sameFrame(chain, e.frame_chain)) return { element: await shaped(db, id), changedSteps: 0, changedTests: 0, before: null, separate: false };
    const print = fingerprintOf(next, chain);
    // Another name, or (going back) the one it had before such a change, unless it was renamed again since.
    const undone = back?.steps?.[0]?.named || null;
    const name = called && called !== e.name ? called : undone && undone.to === e.name ? undone.from : null;
    const named = name ? { from: e.name, to: name } : null;
    if (chosen.length === all.length) {
      const v = await keepVersion(db, id, e, userId, all, named);
      await db.query('UPDATE page_elements SET locators = $2, frame_chain = $3, fingerprint = $4, version = version + 1, kept = true, changed_by = $5, changed_at = NOW() WHERE id = $1', [id, next, chain ? JSON.stringify(chain) : null, print, userId]);
      await writeSteps(db, all.map((a) => a.id), next, chain);
      if (back?.steps?.length) await putBack(db, all.map((a) => a.id), back.steps);
      if (name) await db.query('UPDATE page_elements SET name = $2 WHERE id = $1', [id, name]);
      if (undone) { const said = new Map(back.steps.map((s) => [s.id, s.said])); await say(db, all, (a) => said.get(a.id)); }
      else if (name) await say(db, all, (a) => wordsFor(a, name));
      const twin = back ? await twinOf(db, orgId, id, print) : null;
      if (twin) {
        // "Only in this test" taken back: the steps are again where they came from.
        await db.query('UPDATE actions SET element_id = $1 WHERE id = ANY($2::uuid[])', [twin, all.map((a) => a.id)]);
        await copyVersions(db, id, twin);
        await db.query('DELETE FROM page_elements WHERE id = $1', [id]);
        await db.query('UPDATE page_elements SET version = version + 1 WHERE id = $1', [twin]);
        return { element: await shaped(db, twin), changedSteps: all.length, changedTests: tests, before: null, separate: false };
      }
      return { element: await shaped(db, id), changedSteps: all.length, changedTests: tests, before: v.id, separate: false };
    }
    const ids = chosen.map((a) => a.id);
    const { rows: [has] } = await db.query('SELECT id, name FROM page_elements WHERE org_id = $1 AND fingerprint = $2 ORDER BY created_at LIMIT 1', [orgId, print]);
    const target = has?.id || (await db.query(
      `INSERT INTO page_elements (org_id, site, page, name, locators, frame_chain, fingerprint, kept, changed_by, changed_at) VALUES ($1, $2, $3, $4, $5, $6, $7, true, $8, NOW()) RETURNING id`,
      [orgId, scope === 'site' ? site : e.site, e.page, name || e.name, next, chain ? JSON.stringify(chain) : null, print, userId])).rows[0].id;
    // The steps of an element that was there already say that one's name, as its other steps do.
    const says = has && called && !/^Unnamed /.test(has.name) ? has.name : name;
    // Made of this one: what these steps had, and what it was before that, stay to go back to. Moved to one
    // that was there: only what these steps had, for Undo, since that one itself did not change.
    let before = null;
    if (has) before = (await keepVersion(db, target, e, userId, chosen, says ? { from: e.name, to: says } : null, id)).id;
    else { await copyVersions(db, id, target); before = (await keepVersion(db, target, e, userId, chosen, named)).id; }
    await writeSteps(db, ids, next, chain);
    if (says) await say(db, chosen, (a) => wordsFor(a, says));
    await db.query('UPDATE actions SET element_id = $1 WHERE id = ANY($2::uuid[])', [target, ids]);
    // The two are apart because a person said so: not asked again whether they are the same.
    await different(db, id, target);
    return { element: await shaped(db, target), changedSteps: ids.length, changedTests: tests, before, separate: true, from: id };
  });
}
// Every version is kept; the page shows the last twenty.
const keepVersion = async (db, id, e, userId, steps = [], named = null, movedFrom = null) => (await db.query(
  'INSERT INTO page_element_versions (element_id, locators, frame_chain, steps, replaced_by, replaced_at) VALUES ($1, $2, $3, $4, $5, clock_timestamp()) RETURNING id',
  [id, e.locators, e.frame_chain ? JSON.stringify(e.frame_chain) : null, JSON.stringify(asStored(steps, named, movedFrom)), userId])).rows[0];
const copyVersions = (db, from, to) => db.query('INSERT INTO page_element_versions (element_id, locators, frame_chain, steps, replaced_by, replaced_at) SELECT $2, locators, frame_chain, steps, replaced_by, replaced_at FROM page_element_versions WHERE element_id = $1', [from, to]);
// The element this one was split from (kept apart from it by a person), when both are the same again.
const twinOf = async (db, orgId, id, print) => (await db.query(
  `SELECT e.id FROM page_elements e JOIN page_element_different d ON (d.a_id = $2 AND d.b_id = e.id) OR (d.b_id = $2 AND d.a_id = e.id)
    WHERE e.org_id = $1 AND e.fingerprint = $3 ORDER BY e.created_at LIMIT 1`, [orgId, id, print])).rows[0]?.id || null;
const shaped = async (db, id) => shape((await db.query(`${ELEMENT} WHERE e.id = $1`, [id])).rows[0]);
const different = (db, a, b) => (a === b ? null : db.query('INSERT INTO page_element_different (a_id, b_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', a < b ? [a, b] : [b, a]));

/** Back to what the element was before one of its changes, in every step that uses it. `version`: as the
 *  person saw it, since what someone else changed in the meantime must not be lost unseen. */
export async function restore(orgId, id, versionId, { userId = null, version = null } = {}) {
  const e = await own({ query }, orgId, id);
  if (version == null || !Number.isInteger(Number(version))) throw refuse(400, 'BAD_INPUT', 'version is the version of the element you are looking at');
  const { rows: [v] } = IS_ID.test(String(versionId || '')) ? await query('SELECT * FROM page_element_versions WHERE id = $1 AND element_id = $2', [versionId, id]) : { rows: [] };
  if (!v) throw refuse(404, 'NOT_FOUND', 'That earlier version is no longer here');
  if (v.steps?.[0]?.movedFrom) return moveBack(orgId, id, v, version);
  return apply(orgId, e.id, { next: v.locators, frame: v.frame_chain, scope: 'everywhere', version, userId, back: v });
}

// Undo of steps that went to an element that was there already: they alone go back, its other steps stay.
const moveBack = (orgId, id, v, version) => writing(async (db) => {
  await lock(db, orgId);
  await linkNow(db, orgId);
  const e = await own(db, orgId, id, true);
  if (Number(version) !== e.version) throw refuse(409, 'ELEMENT_CHANGED', 'Someone has changed this element since. Nothing was changed back. Open it to see how it is now.');
  const was = new Map(v.steps.map((s) => [s.id, s]));
  const rows = (await stepsOf(db, e)).filter((r) => was.has(r.id)), ids = rows.map((r) => r.id);
  if (!rows.length) throw refuse(409, 'ELEMENT_CHANGED', 'These steps were changed since. Nothing was changed back.');
  await writeSteps(db, ids, v.locators, v.frame_chain);
  await putBack(db, ids, v.steps);
  await say(db, rows, (a) => was.get(a.id).said);
  const { rows: [from] } = await db.query('SELECT id FROM page_elements WHERE id = $1 AND org_id = $2 AND fingerprint = $3', [v.steps[0].movedFrom, orgId, fingerprintOf(v.locators, v.frame_chain)]);
  await db.query('UPDATE actions SET element_id = $1 WHERE id = ANY($2::uuid[])', [from?.id ?? null, ids]);
  await linkNow(db, orgId); // the one they came from is gone or was changed: one with their selectors
  const { rows: [now] } = await db.query('SELECT element_id FROM actions WHERE id = $1', [ids[0]]);
  return { element: await shaped(db, now.element_id), changedSteps: ids.length, changedTests: new Set(rows.map((r) => r.session_id)).size, before: null, separate: false };
});

/** "The same element": the steps of both get the selectors of both (this one's first, at most seven), and
 *  `otherId` is gone. What each was stays to go back to. */
export async function join(orgId, id, otherId, { userId = null, version = null, otherVersion = null } = {}) {
  if (id === otherId) throw refuse(400, 'BAD_INPUT', 'Choose two different elements');
  await linkSteps(orgId);
  return writing(async (db) => {
    await lock(db, orgId);
    await linkNow(db, orgId);
    const e = await own(db, orgId, id, true), o = await own(db, orgId, otherId, true);
    if ((version != null && Number(version) !== e.version) || (otherVersion != null && Number(otherVersion) !== o.version)) throw refuse(409, 'ELEMENT_CHANGED', 'One of the two was changed since you opened this page. Look at them again first.');
    const mine = await stepsOf(db, e), rows = await stepsOf(db, o), ids = rows.map((r) => r.id);
    const both = [...new Set([...e.locators, ...o.locators])].slice(0, MOST_LOCATORS);
    const more = JSON.stringify(both) !== JSON.stringify(e.locators);
    await writeSteps(db, more ? [...mine.map((r) => r.id), ...ids] : ids, both, e.frame_chain);
    await db.query('UPDATE actions SET element_id = $1 WHERE id = ANY($2::uuid[])', [id, ids]);
    // What the other one was stays to go back to.
    await copyVersions(db, otherId, id);
    if (JSON.stringify(o.locators) !== JSON.stringify(e.locators)) await keepVersion(db, id, o, userId, rows);
    if (more) await keepVersion(db, id, e, userId, mine);
    await db.query('DELETE FROM page_elements WHERE id = $1', [otherId]);
    await db.query('UPDATE page_elements SET locators = $3, fingerprint = $4, kept = true, version = version + 1, changed_by = $2, changed_at = NOW() WHERE id = $1', [id, userId, both, fingerprintOf(both, e.frame_chain)]);
    const touched = more ? [...mine, ...rows] : rows;
    return { element: await shaped(db, id), changedSteps: touched.length, changedTests: new Set(touched.map((r) => r.session_id)).size, joined: o.name };
  });
}

/** "Not the same": the two are not offered to be joined again. */
export async function keepApart(orgId, id, otherId) {
  await own({ query }, orgId, id); await own({ query }, orgId, otherId);
  await different({ query }, id, otherId);
}

/** Only one that no test uses. */
export async function remove(orgId, id) {
  await linkSteps(orgId);
  return writing(async (db) => {
    await lock(db, orgId);
    const e = await own(db, orgId, id);
    const { rowCount } = await db.query('DELETE FROM page_elements e WHERE e.id = $1 AND NOT EXISTS (SELECT 1 FROM actions a WHERE a.element_id = e.id)', [id]);
    if (!rowCount) throw refuse(409, 'ELEMENT_IN_USE', 'Tests use this element, so it cannot be deleted');
    return e;
  });
}
export { MOST_LOCATORS };
