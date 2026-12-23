// The columns that make a step what it is. Everything that derives a session from another
// (copy steps, split, merge, generate from a dataset, export/import) copies exactly this
// list, so a column added here is carried everywhere at once. Leaving one out is not
// cosmetic: without `warn_only` a warn-only step becomes a hard failure in the copy, and
// without `extra_headers` a step loses the headers it needs.
// Not copied on purpose: id, session_id, sequence (the copy's own), created_at, client_id
// (the recorder's idempotency key belongs to the original upload), and the provenance
// columns, which each caller sets (`extra`).
export const ACTION_STEP_COLUMNS = [
  'action_type', 'url', 'locator_type',
  'locator_value_1', 'locator_value_2', 'locator_value_3', 'locator_value_4',
  'locator_value_5', 'locator_value_6', 'locator_value_7',
  'input_type', 'value', 'visual_check_data', 'warn_only', 'extra_headers',
  // Where the step happened when it was recorded inside an iframe (lib/frameChain.js).
  'frame_chain',
  // Where in the element a recorded click landed (sessionService sanitizeClickPoint).
  'click_point',
  // Of what kind its element is, for a page that shows other data (migration 020, lib/byKind.js).
  'by_kind',
  // Run the step only when its element shows up (migration 094).
  'only_if_shown',
  // A fill whose text was entered with the keyboard: replayed key by key (migration 102).
  'typed',
  // A typed fill that types over what the field holds instead of emptying it first (migration 130).
  'typed_over',
  // A step a run leaves out until it is switched on again (migration 131, runner engine/turnedOff.js).
  'turned_off',
  // Found by its first selector or not at all (migration 021, lib/firstSelectorOnly.js).
  'first_selector_only',
  // What the code a step came from says about it (migration 108, lib/codeImport/stepCode.js).
  'code',
  // A known fault: the run passes while this step fails (migration 128, lib/expectedFailure.js).
  'known_fault',
];

const BOOLEAN_COLUMNS = new Set(['warn_only', 'only_if_shown', 'typed', 'typed_over', 'turned_off', 'first_selector_only']);
const JSON_COLUMNS = new Set(['visual_check_data', 'extra_headers', 'frame_chain', 'click_point', 'by_kind', 'code', 'known_fault']);

function columnValue(column, row) {
  const v = row[column];
  if (BOOLEAN_COLUMNS.has(column)) return !!v;
  if (v === undefined || v === null) return null;
  // node-postgres would turn an array into a Postgres array literal; jsonb wants JSON text.
  if (JSON_COLUMNS.has(column)) return typeof v === 'string' ? v : JSON.stringify(v);
  return v;
}

// Multi-row INSERT for copies of steps. Each item is { src, extra }: `src` is an action row
// (snake_case); `extra` holds the copy's own columns (session_id, sequence, and whichever of
// captured_at / arrival_index / source_session_id / source_action_id the caller keeps) and
// may override a step column (a rewritten `value`, a re-based `url`). Every item must use
// the same `extra` keys.
export function buildActionsInsert(items, { returning = 'id' } = {}) {
  if (!items.length) throw new Error('buildActionsInsert needs at least one action');
  const extraKeys = Object.keys(items[0].extra);
  const columns = [...extraKeys.filter(k => !ACTION_STEP_COLUMNS.includes(k)), ...ACTION_STEP_COLUMNS];
  const params = [];
  const tuples = items.map(({ src, extra }) => {
    const merged = { ...src, ...extra };
    return `(${columns.map(c => { params.push(ACTION_STEP_COLUMNS.includes(c) ? columnValue(c, merged) : (merged[c] ?? null)); return `$${params.length}`; }).join(', ')})`;
  });
  return {
    sql: `INSERT INTO actions (${columns.join(', ')}) VALUES ${tuples.join(', ')}${returning ? ` RETURNING ${returning}` : ''}`,
    params,
  };
}

// camelCase ↔ snake_case for the export bundle, derived from the same list.
const camel = (c) => c.replace(/_([a-z0-9])/g, (_, ch) => ch.toUpperCase());
export const ACTION_EXPORT_KEYS = ACTION_STEP_COLUMNS.map(column => ({ column, key: camel(column) }));
