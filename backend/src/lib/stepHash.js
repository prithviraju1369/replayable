// What the steps of a test ARE, in one short text: two runs with the same one were of the same
// steps. Read by the database (a test may have thousands), put together here with the steps
// of the tests it uses. What a run learns about finding an element of a step from code is no
// change; an element a person chose is one.
import crypto from 'node:crypto';
import { parseRunTest } from './includedTests.js';

const LOCATORS = `a.locator_value_1, a.locator_value_2, a.locator_value_3, a.locator_value_4, a.locator_value_5, a.locator_value_6, a.locator_value_7, a.frame_chain`;
const SAID = `a.action_type, a.url, a.input_type, a.warn_only, a.only_if_shown, a.typed, a.extra_headers, a.visual_check_data, a.click_point`;
// The selectors of a step from code are what a run learned as long as they are the ones it
// noted: any other were chosen by a person (here, or for every test that has the step).
const CHOSEN = `(a.code ? 'learned' AND a.code->'learned' IS DISTINCT FROM to_jsonb(array_remove(ARRAY[a.locator_value_1, a.locator_value_2, a.locator_value_3, a.locator_value_4, a.locator_value_5, a.locator_value_6, a.locator_value_7], NULL)))`;
// What came later is added only when it is set, so the hash of every step without it stays what it
// was (an earlier run does not read as outdated): typed over what the field holds (migration 130).
// A step that is turned off (migration 131) is left out of a run: a changed test.
const LATER = `CASE WHEN a.typed_over THEN '["over"]'::jsonb ELSE '[]'::jsonb END || CASE WHEN a.turned_off THEN '["off"]'::jsonb ELSE '[]'::jsonb END || CASE WHEN a.by_kind->>'only' = 'true' THEN '["only"]'::jsonb ELSE '[]'::jsonb END || CASE WHEN a.first_selector_only THEN '["first"]'::jsonb ELSE '[]'::jsonb END`;
const STEP = `(CASE WHEN a.code ? 'locator'
  THEN jsonb_build_array(${SAID}, a.code - 'learned' - 'learnedTo', CASE WHEN a.action_type = 'drag' AND (NOT (a.code ? 'learned') OR a.value IS NOT DISTINCT FROM a.code->>'learnedTo') THEN NULL ELSE a.value END,
         CASE WHEN ${CHOSEN} THEN jsonb_build_array(${LOCATORS}) END)
  ELSE jsonb_build_array(${SAID}, a.value, a.code, ${LOCATORS}) END) || ${LATER}`;
// A known fault on a step (migration 128, lib/expectedFailure.js) decides how a run of it is judged: a
// test whose step takes one, or gives it up, is a changed test. Added only to a step that has one, so
// that no hash stored before moves.
const JUDGED = `(${STEP}) || CASE WHEN a.known_fault IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object('knownFault', a.known_fault)) END`;
const SQL = `SELECT s.id, (SELECT md5(string_agg(md5((${JUDGED})::text), '' ORDER BY a.sequence, a.id)) FROM actions a WHERE a.session_id = s.id) AS own,
         ARRAY(SELECT a.value FROM actions a WHERE a.session_id = s.id AND a.action_type = 'run-test' ORDER BY a.sequence, a.id) AS used
    FROM sessions s JOIN projects p ON p.id = s.project_id
   WHERE s.id = ANY($1::uuid[]) AND p.org_id IS NOT DISTINCT FROM $2`;

const MAX_USED = 200;
/** Map of test id → its hash (null: it has none), for tests of one organization. Used tests of another one are tests that do not exist. */
export async function stepHashes(query, orgId, ids) {
  const own = new Map(), uses = new Map();
  let ask = [...new Set(ids)];
  // As deep as a run goes, and one more to notice what is too deep.
  for (let depth = 0; ask.length && depth < 6; depth++) {
    const { rows } = await query(SQL, [ask, orgId ?? null]);
    for (const r of rows) { own.set(r.id, r.own || ''); uses.set(r.id, r.used.map(v => parseRunTest({ action_type: 'run-test', value: v })?.sessionId ?? '?')); }
    ask = [...new Set(rows.flatMap(r => uses.get(r.id)))].filter(id => id !== '?' && !own.has(id));
  }
  // The tests it runs, and those they run, each once however often it is used: its steps say
  // how often and where. More than a run could ever hold has no fingerprint at all.
  const of = (root) => {
    const seen = new Set([root]), line = [root];
    for (let i = 0; i < line.length; i++) for (const u of uses.get(line[i]) || []) if (!seen.has(u)) { if (seen.size >= MAX_USED) return null; seen.add(u); line.push(u); }
    if (!own.has(root)) return null;
    return crypto.createHash('sha256').update(line.map(id => `${id === root ? '' : id}:${own.get(id) ?? 'missing'}`).join('\n')).digest('hex');
  };
  return new Map(ids.map(id => [id, of(id)]));
}
