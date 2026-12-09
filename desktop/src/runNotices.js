// System notifications for tests that run on a computer: one when a test starts, one when
// it ends, with how it went.
//
// Why: the platform picks where a run goes (backend lib/runRoute.js), so a test can start on
// a computer without anybody at it having pressed anything there: started on the web, by an
// AI assistant, by a schedule, by a teammate. It runs out of sight (no browser window).
//
// One person can be signed in on several computers, and the run they start at one may be
// put on another. So nothing here is read from this computer's own engine: every open app
// reads the same answer from the platform (GET /runs/notices: the runs this person asked
// for, on a computer or in the cloud, and the runs on a computer of theirs) and says it
// once. The app on the computer that runs the test says "this computer", the others name
// it; a run the cloud took is "in the cloud" everywhere.
//
// A batch, or a comparison across browsers, is many runs in a row: one notice at its first
// test and one with the count when the last has ended (nothing more of it for `quietMs`),
// instead of two per test.
//
// No Electron in here: main.js gives `show` (the notification) and feeds `handle`.

const TITLE_MAX = 80;
const short = (s) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > TITLE_MAX ? `${t.slice(0, TITLE_MAX - 1)}…` : t; };
const steps = (n) => `${n} ${n === 1 ? 'step' : 'steps'}`;
const tests = (n) => `${n} ${n === 1 ? 'test' : 'tests'}`;
const sameName = (a, b) => !!a && !!b && String(a).toLowerCase() === String(b).toLowerCase();

// The runs that belong together, or null for a run on its own.
export function groupOf(run) {
  if (run?.batch_id) return { id: `batch:${run.batch_id}`, kind: 'batch', open: `/batches/${run.batch_id}` };
  if (run?.matrix_id) return { id: `matrix:${run.matrix_id}`, kind: 'matrix', open: `/runs/matrix/${run.matrix_id}` };
  return null;
}

// A test from code that has no check left is never said to have passed (`no_checks`), nor one that
// passed because the only steps that failed carry a known fault (`known_fault`, backend lib/expectedFailure.js).
export const verdictOf = (run) => (run?.status === 'completed' ? (run.known_fault ? 'knownFault' : run.no_checks ? 'unchecked' : 'passed') : 'failed');

// Where it runs, as the words after the verb: "on this computer" on the computer that runs
// it, "on <its name>" everywhere else, "in the cloud" for a run the cloud took.
const here = (run, thisComputer) => !run?.cloud && sameName(run?.computer, thisComputer);
const place = (run, thisComputer) => (run?.cloud ? 'in the cloud' : here(run, thisComputer) ? 'on this computer' : run?.computer ? `on ${short(run.computer)}` : 'on a computer of yours');
// Somebody else asked for it (a teammate's run on a computer of mine): say who.
const startedBy = (run) => (run?.mine === false && run?.requested_by_name ? short(run.requested_by_name) : null);

export function startNotice(run, { thisComputer = null } = {}) {
  const name = short(run?.session_title) || 'A test';
  const by = startedBy(run);
  return { title: `Test started ${place(run, thisComputer)}`, body: by ? `${name} (started by ${by})` : name, open: `/runs/${run.id}/results`, silent: true };
}

export function endNotice(run, { thisComputer = null } = {}) {
  const name = short(run?.session_title) || 'The test';
  const where = here(run, thisComputer) ? null : `Ran ${place(run, thisComputer)}.`;
  const by = startedBy(run) ? `Started by ${startedBy(run)}.` : null;
  const more = [where, by].filter(Boolean).map(s => ` ${s}`).join('');
  const open = `/runs/${run.id}/results`;
  if (verdictOf(run) === 'knownFault') {
    const at = (Array.isArray(run.known_fault.at) ? run.known_fault.at : []).map(Number).filter(Number.isInteger);
    const which = at.length > 1 ? `steps ${at.slice(0, 4).join(', ')} failed` : at.length ? `step ${at[0]} failed` : 'a step failed';
    return { title: 'Known issue', body: `${name}: ${which}, as expected while the issue is not fixed.${more}`, open, silent: false };
  }
  if (verdictOf(run) === 'unchecked') return { title: 'Nothing checked', body: `${name}: every step could be done, but none of them is a check.${more}`, open, silent: false };
  if (verdictOf(run) === 'passed') {
    const passed = Number(run?.passed_count) || 0, warned = Number(run?.warned_count) || 0;
    const body = warned ? `${name}: passed, ${steps(warned)} with a warning.` : passed ? `${name}: all ${steps(passed)} passed.` : `${name}: every step passed.`;
    return { title: 'Test passed', body: body + more, open, silent: false };
  }
  const failed = Number(run?.failed_count) || 0, expected = Number(run?.expected_steps) || 0;
  const reason = String(run?.failure_reason || '').replace(/\s+/g, ' ').trim();
  const why = reason.length > 160 ? `${reason.slice(0, 159)}…` : reason;
  const body = failed ? `${name}: ${expected > 1 ? `${failed} of ${steps(expected)}` : steps(failed)} failed.`
    : why ? `${name}: ${/[.!?…]$/.test(why) ? why : `${why}.`}`
    : `${name}: the run did not finish. Open it to see why.`;
  return { title: 'Test failed', body: body + more, open, silent: false };
}

export function groupStartNotice(group, run, { thisComputer = null } = {}) {
  return {
    title: `Tests started ${place(run, thisComputer)}`,
    body: group.kind === 'matrix' ? 'A comparison across browsers is running. One notice follows when it is done.' : 'A batch of tests is running. One notice follows when it is done.',
    open: group.open, silent: true,
  };
}

// `computers`: the names of the computers its tests ran on; `cloud`: some ran in the cloud.
export function groupEndNotice(group, { passed = 0, failed = 0, unchecked = 0, knownFault = 0, computers = [], cloud = false } = {}, { thisComputer = null } = {}) {
  const what = group.kind === 'matrix' ? 'Comparison' : 'Batch';
  const total = passed + failed + unchecked + knownFault;
  const empty = `${unchecked ? ` ${unchecked} checked nothing.` : ''}${knownFault ? ` ${knownFault} ${knownFault === 1 ? 'has a known issue' : 'have a known issue'}.` : ''}`;
  const where = cloud ? (computers.length ? 'on computers and in the cloud' : 'in the cloud')
    : computers.length > 1 ? `on ${computers.length} computers` : place({ computer: computers[0] }, thisComputer);
  return {
    title: failed ? `${what} finished: ${failed} failed` : unchecked ? `${what} finished: ${unchecked} checked nothing` : knownFault ? `${what} finished: ${knownFault} known ${knownFault === 1 ? 'issue' : 'issues'}` : `${what} finished: all passed`,
    body: failed ? `Of the ${tests(total)} that ran ${where}, ${passed} passed and ${failed} failed.${empty}` : unchecked || knownFault ? `Of the ${tests(total)} that ran ${where}, ${passed} passed.${empty}` : `${tests(total)} ran ${where}, and ${total === 1 ? 'it' : 'all'} passed.`,
    open: group.open, silent: false,
  };
}

// `show({ title, body, open, silent })` puts the notification up. `thisComputer()` is the
// name this computer's engine is registered under. `enabled()` is the person's switch, read
// at each notice. `handle(runs)` takes the rows of GET /runs/notices, in any order and as
// often as they come: each run's start and end are said once.
export function createRunNotices({ show, thisComputer = () => null, enabled = () => true, quietMs = 12_000, remember = 600, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  const said = new Set();     // `${run id}:started|ended`, the last `remember` of them
  const groups = new Map();   // group id → { group, passed, failed, unchecked, knownFault, running, counted, computers, cloud, timer }

  const once = (key) => {
    if (said.has(key)) return false;
    said.add(key);
    while (said.size > remember) said.delete(said.values().next().value);
    return true;
  };
  const put = (notice) => { if (!notice || !enabled()) return; try { show(notice); } catch { /* notifications unavailable */ } };
  const when = (run) => Date.parse(run.ended_at || run.started_at || 0) || 0;

  function inGroup(group, run, ended) {
    const here = { thisComputer: thisComputer() };
    let g = groups.get(group.id);
    if (!g) {
      g = { group, passed: 0, failed: 0, unchecked: 0, knownFault: 0, running: new Set(), counted: new Set(), computers: new Set(), cloud: false, timer: null };
      groups.set(group.id, g);
      put(groupStartNotice(group, run, here));
    }
    if (g.timer) { clearTimer(g.timer); g.timer = null; }
    if (run.cloud) g.cloud = true; else if (run.computer) g.computers.add(run.computer);
    if (ended) {
      g.running.delete(run.id);
      if (!g.counted.has(run.id)) { g.counted.add(run.id); g[verdictOf(run)]++; }
    } else if (!g.counted.has(run.id)) {
      g.running.add(run.id);
    }
    if (g.running.size === 0) {
      g.timer = setTimer(() => {
        groups.delete(group.id);
        if (g.passed + g.failed + g.unchecked + g.knownFault > 0) put(groupEndNotice(g.group, { passed: g.passed, failed: g.failed, unchecked: g.unchecked, knownFault: g.knownFault, computers: [...g.computers], cloud: g.cloud }, { thisComputer: thisComputer() }));
      }, quietMs);
      g.timer?.unref?.();
    }
  }

  function handle(runs) {
    for (const run of [...(Array.isArray(runs) ? runs : [])].filter(r => r && r.id).sort((a, b) => when(a) - when(b))) {
      const ended = !!run.ended_at;
      // A run first heard of when it is already over is told by its end alone.
      const fresh = once(`${run.id}:${ended ? 'ended' : 'started'}`);
      if (ended) once(`${run.id}:started`);
      if (!fresh) continue;
      const group = groupOf(run);
      if (group) { inGroup(group, run, ended); continue; }
      put((ended ? endNotice : startNotice)(run, { thisComputer: thisComputer() }));
    }
  }

  return { handle };
}

// When to read again. Every `everyMs` while it works; after a failure a growing pause (the
// platform is restarting, the connection is down, the sign-in ran out and is being renewed),
// and a long one when the answer says this sign-in is nobody to tell (an organization key)
// or the platform does not know the question.
export function nextReadIn({ everyMs = 5000, failures = 0, status = null } = {}) {
  if (status === 403 || status === 404) return 10 * 60_000;
  if (failures <= 0) return everyMs;
  return Math.min(60_000, everyMs * 2 ** Math.min(failures, 4));
}
