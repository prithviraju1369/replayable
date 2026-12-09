// A workspace's dynamic placeholders (table dynamic_placeholders, migration 133; the kinds and the
// date format: lib/placeholderFormat.js). Every read and write is by organization: an id of another
// workspace is not found. A run fills them in services/runVariables.js.
import { query } from '../db/connection.js';
import { KINDS, KIND_DETAILS, nameProblem, cleanConfig, makeValue, DATE_PRESETS, formatDate, momentIn, LANGUAGES, AMOUNT_LANGUAGES, COUNTRIES, CURRENCIES, IBAN_COUNTRIES, namesInTemplate, fillTemplate } from '../lib/placeholderFormat.js';
import { GENERATED_CATALOG, generateValues, isGeneratedName, DEFAULT_TIMEZONE } from '../lib/generatedValues.js';

const DESCRIPTION_MOST = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function refuse(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

// The examples are made now, in the zone the browsers Replayable starts are in when nothing says
// otherwise (the workspace has no zone of its own; an environment's BROWSER_TIMEZONE sets a run's).
export const EXAMPLE_TIMEZONE = DEFAULT_TIMEZONE;
// A counter's example is the number the next run takes; a template's is its text with the examples
// of the other values in it (`others`: name → example; a name with none stays as {{NAME}}).
export function exampleOf(kind, config, { now = new Date(), counter = null, others = {} } = {}) {
  try {
    const made = makeValue(kind, config, { timezone: EXAMPLE_TIMEZONE, now, counter });
    return kind === 'template' ? fillTemplate(made, others) : made;
  } catch { return ''; }
}

const nextOf = (r) => (r.next_value == null ? null : r.next_value);
const shape = (r, now, others = {}) => ({
  id: r.id, name: r.name, kind: r.kind, config: r.config, description: r.description ?? null,
  example: exampleOf(r.kind, r.config, { now, counter: nextOf(r), others }), createdAt: r.created_at, updatedAt: r.updated_at,
});

// The examples a template's text is filled with: the workspace's other placeholders (templates
// in them filled in turn, as deep as they go) and the values every run makes.
function examplesFor(rows, { now = new Date() } = {}) {
  const out = {};
  for (const r of rows) if (r.kind !== 'template') out[r.name] = exampleOf(r.kind, r.config, { now, counter: nextOf(r) });
  const templates = rows.filter((r) => r.kind === 'template');
  const wanted = [...new Set(templates.flatMap((r) => namesInTemplate(r.config?.text)))].filter((n) => !(n in out) && isGeneratedName(n));
  Object.assign(out, generateValues(wanted, { timezone: EXAMPLE_TIMEZONE, now }));
  for (let round = 0; round <= templates.length; round++) {
    for (const r of templates) {
      try { out[r.name] = fillTemplate(r.config?.text, out, { name: r.name }); } catch (err) {
        if (!err.tooLong) throw err;
        out[r.name] = `(${err.message})`;
      }
    }
  }
  return out;
}
async function workspaceRows(orgId) {
  return (await query('SELECT * FROM dynamic_placeholders WHERE org_id = $1 ORDER BY name', [orgId])).rows;
}
async function shapeWithin(orgId, r, now = new Date()) {
  if (r.kind !== 'template') return shape(r, now);
  return shape(r, now, examplesFor(await workspaceRows(orgId), { now }));
}

/**
 * A template that would use itself, by itself or through other templates, in a sentence (null when
 * none would). `rows`: the workspace's placeholders as they would be ({ name, kind, config }).
 */
export function cycleProblem(rows) {
  const uses = new Map(rows.filter((r) => r.kind === 'template').map((r) => [r.name, namesInTemplate(r.config?.text)]));
  const state = new Map();
  const path = [];
  function visit(name) {
    state.set(name, 'open'); path.push(name);
    for (const next of uses.get(name) || []) {
      if (!uses.has(next)) continue;
      if (state.get(next) === 'open') return path.slice(path.indexOf(next)).concat(next);
      if (!state.has(next)) { const found = visit(next); if (found) return found; }
    }
    state.set(name, 'done'); path.pop();
    return null;
  }
  for (const name of uses.keys()) {
    if (state.has(name)) continue;
    const loop = visit(name);
    if (!loop) continue;
    if (loop.length === 2) return `${loop[0]} uses itself ({{${loop[0]}}} is in its own text). Take it out of the text.`;
    const steps = loop.slice(0, -1).map((n, i) => `${n} uses ${loop[i + 1]}`).join(', ');
    return `These placeholders use each other in a circle, so none of them can be made: ${steps}. Take one of them out of the other's text.`;
  }
  return null;
}
// Only a template uses other names, so only a template can close a circle.
async function refuseCycles(orgId, saved, replacingId = null) {
  if (saved.kind !== 'template') return;
  const rows = (await workspaceRows(orgId)).filter((r) => r.id !== replacingId);
  const problem = cycleProblem([...rows, saved]);
  if (problem) throw refuse(400, 'INVALID', problem);
}

// What the page lists beside the workspace's own: the values every run can make already.
const PATTERNS = [
  { name: 'TODAY_PLUS_n_DAYS', label: 'A day counted from today', sample: 'TODAY_PLUS_10_DAYS', hint: 'Also TODAY_MINUS_…, in DAYS, WEEKS, MONTHS or YEARS (TODAY_MINUS_18_YEARS), and with _MDY or _DMY at the end for the way it is written.' },
  { name: 'RANDOM_NUMBER_a_TO_b', label: 'A random number between two', sample: 'RANDOM_NUMBER_1_TO_28', hint: 'Both numbers included, such as RANDOM_NUMBER_1_TO_28.' },
  { name: 'RANDOM_LETTERS_n', label: 'Random letters', sample: 'RANDOM_LETTERS_8', hint: 'From 1 to 64 small letters, such as RANDOM_LETTERS_8.' },
];
export function builtInCatalog({ now = new Date() } = {}) {
  const made = generateValues([...GENERATED_CATALOG.map((g) => g.name), ...PATTERNS.map((p) => p.sample)], { timezone: EXAMPLE_TIMEZONE, now });
  return [
    ...GENERATED_CATALOG.map((g) => ({ name: g.name, label: g.label, example: made[g.name] ?? g.example, hint: g.hint ?? null })),
    ...PATTERNS.map((p) => ({ name: p.name, label: p.label, example: made[p.sample] ?? '', hint: p.hint })),
  ];
}
export function datePresets({ now = new Date() } = {}) {
  const at = momentIn(EXAMPLE_TIMEZONE, now);
  return DATE_PRESETS.map((p) => ({ format: p.format, label: p.label, example: formatDate(at, p.format, { timezone: EXAMPLE_TIMEZONE }) }));
}
// The lists the page's choices come from (GET /dynamic-placeholders).
export const choices = () => ({
  kinds: KIND_DETAILS.map((k) => ({ ...k })),
  languages: LANGUAGES.map((l) => ({ ...l })),
  amountLanguages: AMOUNT_LANGUAGES.map((l) => ({ ...l })),
  countries: COUNTRIES.map((c) => ({ ...c })),
  ibanCountries: IBAN_COUNTRIES.map((c) => ({ ...c })),
  currencies: CURRENCIES.map((c) => ({ ...c })),
});

/** The value settings that are not kept would make now (the form's preview). */
export async function preview(orgId, kind, config, { now = new Date() } = {}) {
  const clean = cleanConfig(kind, config);
  if (kind !== 'template') return exampleOf(kind, clean, { now });
  return exampleOf(kind, clean, { now, others: examplesFor(await workspaceRows(orgId), { now }) });
}

function cleanDescription(d) {
  if (d == null || d === '') return null;
  if (typeof d !== 'string') throw refuse(400, 'INVALID', 'The description is a text.');
  const t = d.trim();
  if (t.length > DESCRIPTION_MOST) throw refuse(400, 'INVALID', `The description is at most ${DESCRIPTION_MOST} characters.`);
  return t || null;
}
function cleanName(name) {
  const problem = nameProblem(name);
  if (problem) throw refuse(400, 'INVALID', problem);
  return name.trim();
}
const nameTaken = (name) => refuse(409, 'NAME_TAKEN', `There is already a placeholder called ${name} in this workspace. Choose another name, or change that one.`);

export async function list(orgId, { now = new Date() } = {}) {
  const rows = await workspaceRows(orgId);
  const others = rows.some((r) => r.kind === 'template') ? examplesFor(rows, { now }) : {};
  return rows.map((r) => shape(r, now, others));
}

export async function get(orgId, id) {
  if (!UUID.test(String(id))) return null;
  const { rows: [r] } = await query('SELECT * FROM dynamic_placeholders WHERE id = $1 AND org_id = $2', [id, orgId]);
  return r ? shapeWithin(orgId, r) : null;
}

export async function create(orgId, { name, kind, config, description } = {}, { userId = null } = {}) {
  const n = cleanName(name);
  const c = cleanConfig(kind, config);
  const d = cleanDescription(description);
  await refuseCycles(orgId, { name: n, kind, config: c });
  try {
    const { rows: [r] } = await query(
      `INSERT INTO dynamic_placeholders (org_id, name, kind, config, description, created_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`, [orgId, n, kind, JSON.stringify(c), d, userId]);
    return shapeWithin(orgId, r);
  } catch (err) {
    if (err.code === '23505') throw nameTaken(n);
    throw err;
  }
}

// Only what is given changes. A new kind needs its settings (the old ones are another kind's).
export async function update(orgId, id, body = {}) {
  if (!UUID.test(String(id))) throw refuse(404, 'NOT_FOUND', 'Not found');
  const { rows: [was] } = await query('SELECT * FROM dynamic_placeholders WHERE id = $1 AND org_id = $2', [id, orgId]);
  if (!was) throw refuse(404, 'NOT_FOUND', 'Not found');
  const name = body.name !== undefined ? cleanName(body.name) : was.name;
  const kind = body.kind !== undefined ? body.kind : was.kind;
  if (body.kind !== undefined && !KINDS.includes(kind)) cleanConfig(kind, {});
  if (kind !== was.kind && body.config === undefined) throw refuse(400, 'INVALID', 'Give the settings of the new kind as well.');
  const config = cleanConfig(kind, body.config !== undefined ? body.config : was.config);
  const description = body.description !== undefined ? cleanDescription(body.description) : was.description;
  await refuseCycles(orgId, { name, kind, config }, id);
  // A counter starts again from its (new) start when the start changes, or when it becomes a counter.
  const restart = kind !== 'counter' || was.kind !== 'counter' || String(was.config?.start) !== String(config.start);
  try {
    const { rows: [r] } = await query(
      `UPDATE dynamic_placeholders SET name = $3, kind = $4, config = $5, description = $6, updated_at = NOW(),
              next_value = CASE WHEN $7 THEN NULL ELSE next_value END
        WHERE id = $1 AND org_id = $2 RETURNING *`, [id, orgId, name, kind, JSON.stringify(config), description, restart]);
    return { placeholder: await shapeWithin(orgId, r), before: { name: was.name, kind: was.kind } };
  } catch (err) {
    if (err.code === '23505') throw nameTaken(name);
    throw err;
  }
}

// How many tests of the workspace still write {{NAME}} in a step (its address, value or code).
export async function usedBy(orgId, name) {
  const pattern = `\\{\\{\\s*${name}\\s*\\}\\}`;
  const { rows: [r] } = await query(
    `SELECT COUNT(DISTINCT a.session_id)::int AS n
       FROM actions a JOIN sessions s ON s.id = a.session_id JOIN projects p ON p.id = s.project_id
      WHERE p.org_id = $1 AND (a.url ~ $2 OR a.value ~ $2 OR a.code::text ~ $2)`, [orgId, pattern]);
  return r?.n ?? 0;
}

/** Deletes it: { name, usedBy } (the tests that still mention it), or null when there is none. */
export async function remove(orgId, id) {
  if (!UUID.test(String(id))) return null;
  const { rows: [r] } = await query('DELETE FROM dynamic_placeholders WHERE id = $1 AND org_id = $2 RETURNING name', [id, orgId]);
  if (!r) return null;
  return { name: r.name, usedBy: await usedBy(orgId, r.name) };
}

/**
 * The number a run takes from a counter, and the counter moved on by its step, in one statement: two
 * runs at once never take the same number. null when the placeholder is gone.
 */
export async function takeCounter(id) {
  const { rows: [r] } = await query(
    `UPDATE dynamic_placeholders
        SET next_value = COALESCE(next_value, (config->>'start')::bigint) + (config->>'step')::bigint
      WHERE id = $1 AND kind = 'counter'
      RETURNING (next_value - (config->>'step')::bigint)::text AS value`, [id]);
  return r ? r.value : null;
}

/** The workspace's placeholder names (for the checks of names that have no value). */
export async function namesOf(orgId) {
  if (!orgId) return new Set();
  const { rows } = await query('SELECT name FROM dynamic_placeholders WHERE org_id = $1', [orgId]);
  return new Set(rows.map((r) => r.name));
}
