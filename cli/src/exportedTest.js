// What `replayable-runner run --file` runs: the tests of a file, as the engine takes them. Three
// files are read: the one Export writes (projects and tests), one test's steps as JSON
// (the test page's download), and a list of steps as the database holds them. A test that
// runs another test's steps finds it in the same file, and blocks are unrolled, by the
// platform's own rules (mirror/ holds the two files, compared by a test).
import { expandIncludedTests, parseRunTest } from './mirror/includedTests.js';
import { unrollBlocks } from './mirror/stepBlocks.js';
import { rememberedForSure } from './mirror/variables.js';

const FIELDS = ['action_type', 'url', 'locator_type', 'locator_value_1', 'locator_value_2', 'locator_value_3', 'locator_value_4', 'locator_value_5', 'locator_value_6', 'locator_value_7',
  'input_type', 'value', 'visual_check_data', 'warn_only', 'extra_headers', 'frame_chain', 'click_point', 'only_if_shown', 'typed', 'code',
  // What Export also writes of a step, and a run here would otherwise do differently than on the
  // platform: typed over what the field holds (the engine reads it with `typed`), and a known fault
  // (the run is judged by it: knownFault.js).
  'typed_over', 'known_fault', 'by_kind', 'first_selector_only'];
const camel = (c) => c.replace(/_([a-z0-9])/g, (_, ch) => ch.toUpperCase());
const isList = Array.isArray;

// One step with the names the engine uses, whichever names the file has.
export function engineStep(step, index) {
  const out = { id: typeof step?.id === 'string' ? step.id : `step-${index + 1}`, sequence: Number.isFinite(Number(step?.sequence)) ? Number(step.sequence) : index + 1 };
  for (const f of FIELDS) out[f] = step?.[f] ?? step?.[camel(f)] ?? null;
  if (isList(step?.locatorValues)) step.locatorValues.slice(0, 7).forEach((v, i) => { out[`locator_value_${i + 1}`] = v ?? null; });
  for (const f of ['warn_only', 'only_if_shown', 'typed', 'typed_over', 'first_selector_only']) out[f] = out[f] === true;
  // "Use only selector 1" (the platform's lib/firstSelectorOnly.js).
  const alone = (o) => { if (o.first_selector_only && o.locator_value_1) { for (let n = 2; n <= 7; n++) o[`locator_value_${n}`] = null; o.by_kind = null; } return o; };
  if (out.value != null && typeof out.value === 'object') out.value = JSON.stringify(out.value);
  return alone(out);
}

// The test's own "Fail a step when the page…" (More settings on its page), as Export writes it:
// { "errorPage": true }. The engine reads its ticked boxes (pageWentWrong.js failWhenOf).
const failWhenIn = (v) => (v && typeof v === 'object' && !isList(v) ? v : null);
const test = (title, steps, id = null, failWhen = null) => ({ id: id ? String(id).toLowerCase() : null, title: String(title || 'Test'), failWhen: failWhenIn(failWhen), actions: (steps || []).map(engineStep).sort((a, b) => a.sequence - b.sequence) });

/** The tests a file holds: [{ id, title, failWhen, actions }]. Throws, in words, for a file that holds none. */
export function testsInFile(raw) {
  let tests = [];
  if (isList(raw)) tests = [test('Test', raw)];
  else if (raw && typeof raw === 'object') {
    if (isList(raw.projects) || isList(raw.standaloneSessions)) {
      const sessions = [...(raw.projects || []).flatMap(p => (isList(p?.sessions) ? p.sessions : [])), ...(raw.standaloneSessions || [])];
      tests = sessions.filter(s => isList(s?.actions)).map(s => test(s.title, s.actions, s.sourceId, s.failWhen ?? s.fail_when));
    } else if (isList(raw.actions)) tests = [test(raw.title, raw.actions, raw.sourceId || raw.id, raw.failWhen ?? raw.fail_when)];
  }
  if (!tests.length || tests.every(t => !t.actions.length)) throw new Error('This file holds no test. Choose a .json file made with Export, or a test\'s steps downloaded as JSON from its page.');
  return tests;
}

/** The test a person asked for by its title or its number in the file, or all of them. */
export function chosenTests(tests, wanted) {
  if (wanted == null || wanted === '') return tests;
  const n = Number(wanted);
  if (Number.isInteger(n) && n >= 1 && n <= tests.length) return [tests[n - 1]];
  const same = tests.filter(t => t.title.toLowerCase() === String(wanted).trim().toLowerCase());
  if (same.length) return same;
  throw new Error(`There is no test “${wanted}” in this file. It holds: ${tests.slice(0, 20).map((t, i) => `${i + 1}. ${t.title}`).join('; ')}${tests.length > 20 ? `; and ${tests.length - 20} more` : ''}.`);
}

/** The flat list a run is made of: used tests put in place, blocks unrolled. */
export async function stepsToRun(test, tests) {
  const byId = new Map(tests.filter(t => t.id).map(t => [t.id, t]));
  for (const a of test.actions) {
    const uses = parseRunTest(a);
    if (uses?.sessionId && !byId.has(uses.sessionId)) throw new Error(`It runs the steps of “${uses.title || 'another test'}”, which is not in this file. Export the two together, or run it with its test id.`);
  }
  const whole = await expandIncludedTests(test.id || 'file', test.actions, async (id) => byId.get(id) || null);
  return unrollBlocks(whole.actions).actions;
}

/**
 * The job the engine is given for one test of a file (`plan`: { actions, failWhen }): its steps, the
 * values of the command line, and the test's own "Fail a step when the page…" when the file has it,
 * so the page going wrong by itself fails a step here as it does on the platform.
 */
export function jobOf(plan, variables = null, runId = `local-${Date.now()}`) {
  // A name a step remembers is that step's from then on, also when the command line gives one (as on the platform).
  const given = { ...(variables || {}) };
  for (const name of rememberedForSure(plan.actions)) delete given[name];
  return { runId, actions: plan.actions, figmaConfig: null, basicAuth: null, variables: given, ...(plan.failWhen ? { failWhen: plan.failWhen } : {}) };
}

/** The {{NAME}}s the steps use that neither the command line nor an earlier step gives a value to. */
export function namesWithoutValue(actions, given = {}) {
  const remembered = new Set();
  for (const a of actions) {
    if (!['remember', 'assert-network-request', 'api-call', 'db-query', 'email'].includes(a.action_type)) continue;
    try { const s = JSON.parse(a.value); for (const n of [a.action_type === 'remember' ? s?.name : null, ...(isList(s?.remember) ? s.remember.map(r => r?.name) : [])]) if (n) remembered.add(n); } catch { /* the engine says so */ }
  }
  const names = new Set();
  for (const a of actions) for (const text of [a.url, a.action_type === 'dialog' ? null : a.value, a.code ? JSON.stringify(a.code) : null]) for (const m of String(text ?? '').matchAll(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g)) if (!Object.prototype.hasOwnProperty.call(given, m[1]) && !remembered.has(m[1])) names.add(m[1]);
  return [...names];
}
