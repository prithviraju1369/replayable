// "Run another test's steps" (`run-test` step):
// a test names another test and its steps run in that place. For what many tests share:
// signing in, making an order, cleaning up. Change the shared test once and every test
// that uses it follows.
//
// The SERVER does it, when a run is made: the step is replaced by the other test's steps
// and the whole run is one flat list, numbered 1..N. So no engine knows of it, and every
// engine in people's hands runs it. The rules, with nothing here touching the database:
//
//   - A shared test may itself use another (three levels in all), never itself, directly
//     or in a circle.
//   - Only a test of the SAME organization. The one that loads tests (`loadTest`) is given
//     the organization and answers null for anything else: a step that names another
//     organization's test is the same as one that names a test that does not exist.
//   - A step that came from another test says so (`from_test`: its id and name, and the
//     number of the step in the test being run that brought it), kept with its result, so
//     the run page can say whose step failed.
//   - Step numbers a network check carries (`anchorStep`: the step that caused the request)
//     are numbers of ITS OWN test: they are moved to where those steps are in the run.
//   - A value the shared test remembers, or a variable it uses, is the run's like any other.
export const MAX_DEPTH = 3;
export const MAX_RUN_STEPS = 3000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NETWORK_TYPES = new Set(['assert-network-request', 'assert-network-not-called']);
const typeOf = (a) => a?.action_type ?? a?.actionType ?? '';

export function refuse(code, message) { return Object.assign(new Error(message), { status: 422, code }); }

// What a `run-test` step names: { sessionId, title } or null for a value that is not one.
export function parseRunTest(action) {
  if (typeOf(action) !== 'run-test') return null;
  let spec = action.value;
  if (typeof spec === 'string') { try { spec = JSON.parse(spec); } catch { spec = null; } }
  const sessionId = spec && typeof spec.sessionId === 'string' && UUID.test(spec.sessionId) ? spec.sessionId.toLowerCase() : null;
  return { sessionId, title: spec && typeof spec.title === 'string' ? spec.title.slice(0, 200) : '' };
}
export const usesOtherTests = (actions) => (actions || []).some(a => typeOf(a) === 'run-test');

// The ids of the tests a list of steps names directly.
export function namedTests(actions) {
  return [...new Set((actions || []).map(parseRunTest).filter(s => s && s.sessionId).map(s => s.sessionId))];
}

// A network check's anchor, moved to where its step is in the run.
function moveAnchor(action, map) {
  if (!NETWORK_TYPES.has(typeOf(action)) || typeof action.value !== 'string' || !action.value.includes('anchorStep')) return action;
  try {
    const spec = JSON.parse(action.value);
    const moved = map.get(Number(spec.anchorStep));
    if (spec.anchorStep == null || moved == null || moved === spec.anchorStep) return action;
    return { ...action, value: JSON.stringify({ ...spec, anchorStep: moved }) };
  } catch { return action; }
}

// → { actions, includedSessionIds, expanded }. `actions` is the same array when the test
// uses no other test. `loadTest(sessionId)` → { id, title, actions } or null.
export async function expandIncludedTests(rootSessionId, rootActions, loadTest) {
  const root = Array.isArray(rootActions) ? rootActions : [];
  if (!usesOtherTests(root)) return { actions: root, includedSessionIds: [], expanded: false };
  const included = new Set();
  const cache = new Map();
  const get = async (id) => { if (!cache.has(id)) cache.set(id, await loadTest(id)); return cache.get(id); };
  let count = 0;

  // The steps of one test in run order, with the steps of the tests it uses in their
  // places. `trail`: the tests we are inside, outermost first. `via`: the number, in the
  // test being run, of the step that brought these steps (null for its own steps).
  // `off`: the step that brought them is turned off, so a run leaves every one of them out.
  async function flatten(sessionId, actions, trail, via, from, off = false) {
    const out = [];            // { action, ownSequence | null }
    const ordered = [...actions].sort((a, b) => Number(a.sequence ?? 0) - Number(b.sequence ?? 0));
    for (const a of ordered) {
      const named = parseRunTest(a);
      if (!named) {
        if (++count > MAX_RUN_STEPS) throw refuse('INCLUDED_TOO_LONG', `With the tests it uses, this test has more than ${MAX_RUN_STEPS} steps. Use fewer or shorter tests in it.`);
        out.push({ action: from ? { ...a, from_test: { id: from.id, title: from.title, at: via }, ...(off ? { turned_off: true } : {}) } : a, own: sessionId, sequence: Number(a.sequence) });
        continue;
      }
      const at = via ?? Number(a.sequence);
      const where = trail.length === 1 ? `Step ${a.sequence}` : `Step ${a.sequence} of “${from?.title || 'a test it uses'}”`;
      if (!named.sessionId) throw refuse('INCLUDED_TEST_MISSING', `${where} does not say which test's steps to run. Choose the test on the step, or remove the step.`);
      if (trail.includes(named.sessionId)) throw refuse('INCLUDED_TEST_LOOP', `${where} runs the steps of “${named.title || 'a test'}”, which is already being run at that point: a test cannot use itself, directly or through another test.`);
      if (trail.length >= MAX_DEPTH) throw refuse('INCLUDED_TOO_DEEP', `${where} uses a test inside a test inside a test inside a test: at most ${MAX_DEPTH} levels are run. Put the steps of the innermost one into the test that uses it.`);
      const other = await get(named.sessionId);
      if (!other) throw refuse('INCLUDED_TEST_MISSING', `${where} runs the steps of “${named.title || 'a test'}”, which no longer exists in this workspace. Choose another test on the step, or remove the step.`);
      const steps = Array.isArray(other.actions) ? other.actions : [];
      if (!steps.length) throw refuse('INCLUDED_TEST_EMPTY', `${where} runs the steps of “${other.title || named.title || 'a test'}”, which has no steps.`);
      included.add(other.id);
      const inner = await flatten(other.id, steps, [...trail, other.id], at, { id: other.id, title: other.title || named.title || '' }, off || a.turned_off === true);
      // Each use of a test is a block of its own: anchors inside it are moved within it.
      out.push({ block: inner });
    }
    return out;
  }
  const tree = await flatten(rootSessionId, root, [rootSessionId], null, null);

  // Number the run 1..N and move each network check's anchor within its own block.
  const actions = [];
  let n = 0;
  const number = (nodes) => {
    const map = new Map();       // this block's own step number → its number in the run
    const mine = [];
    for (const node of nodes) {
      if (node.block) { number(node.block); continue; }
      n += 1;
      map.set(node.sequence, n);
      const placed = { ...node.action, sequence: n };
      actions.push(placed);
      mine.push(actions.length - 1);
    }
    for (const i of mine) actions[i] = moveAnchor(actions[i], map);
  };
  number(tree);
  return { actions, includedSessionIds: [...included], expanded: true };
}
