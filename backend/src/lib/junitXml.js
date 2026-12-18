// The results of runs as JUnit XML, the file most test tools write and test management tools
// read (Zephyr, Xray, TestRail, CI servers). A test's keys are in it twice: in its name,
// where Zephyr looks, and as properties, where Xray looks (`test_key`, `requirements`). The
// strict schema some servers check against knows no properties inside a test: `strict` leaves
// them out, and the key in the name stays.
//
//   passed → nothing beside it · failed → <failure> · could not run → <error> ·
//   a known issue, or not run → <skipped>: it never reads as passed.
//   ran and passed, but the test has no check → a passed test with the property `checks="0"` and a
//   line of output that says so (by design: something that ran is never `skipped`;
//   until then it was written as skipped, "The test ran and checks nothing").
//
// A run that passed with a known issue is `skipped`, with the property `known_issue` (the QA-terms
// review of 2026-12-07, N5). The format has no word of its own for "it failed, as expected": pytest
// writes its expected failure (xfail) as `skipped` too, and the tools that read the file know it so.
// The step did run; the message and the property say what it is.
//
// A failure is written ONCE (the third review of 2026-12-07, B2: the same lines stood in the message and
// again in the text, one copy with "Expected: The step can be done"): the `message` is the run page's
// headline in one sentence, the text holds what the headline does not say: the line under it, what a
// failed check expected, and the other steps that failed, each in one line.

// XML 1.0 has no way to write most control characters, nor half of a surrogate pair.
const clean = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
export const xml = (s) => clean(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;').replace(/[\r\n\t]/g, c => `&#${c.charCodeAt(0)};`);
const body = (s) => clean(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const secs = (ms) => (Number.isFinite(ms) && ms > 0 ? ms / 1000 : 0).toFixed(3);
const between = (a, b) => (a && b ? new Date(b) - new Date(a) : 0);
const holdsKey = (title, key) => new RegExp(`(^|[^A-Za-z0-9])${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9])`).test(title);

/**
 * cases: [{ title, project, outcome, testCase, stories, started_at, completed_at, url, browser (null: the usual one), device, row, environment, reason,
 *           problems: [{ step, text, error, expected?, known? }], headline?, note?, moreProblems?, counts?: { steps, actions, checks, checksPassed, checksFailed, turnedOff? }, startedBy?,
 *           browserName?, screenSize?, knownIssue? }]
 * Since 2026-12-06 (the QA-terms review, C9) a failure says the step's number and name, what was expected and what
 * happened, and each test carries how many steps and checks it had and who or what started it. Since 2026-12-07 (N5,
 * N7): `browser` is there for the usual browser too (`browserName`), `screen_size` and `known_issue` are new, and the
 * headline names the first failed step that has no known issue (`known`: it failed as its known issue says).
 * Properties are added, never renamed: `test_key`, `requirements`, `environment`, `browser`, `device`, `data row`,
 * `url` are as before. The test's NAME keeps `browser` only when it is not the usual one, as before: tools know a
 * test by its name.
 */
export function junitXml({ name, cases, timestamp = new Date(), strict = false }) {
  const count = (o) => cases.filter(c => o.includes(c.outcome)).length;
  const total = cases.reduce((n, c) => n + Math.max(0, between(c.started_at, c.completed_at) || 0), 0);
  const attrs = `tests="${cases.length}" failures="${count(['failed'])}" errors="${count(['blocked'])}" time="${secs(total)}"`, skipped = `skipped="${count(['knownFault', 'notRun', 'running'])}"`;
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>', `<testsuites name="${xml(name)}" ${attrs}>`, `  <testsuite name="${xml(name)}" ${attrs} ${skipped} timestamp="${new Date(timestamp).toISOString().slice(0, 19)}">`];
  for (const c of cases) {
    const apart = [c.row, c.device, c.browser].filter(Boolean).join(', ');
    const title = `${c.testCase && !holdsKey(c.title, c.testCase) ? `${c.testCase} ` : ''}${c.title}${apart ? ` (${apart})` : ''}`;
    lines.push(`    <testcase name="${xml(title)}" classname="${xml(c.project || 'Replayable')}" time="${secs(between(c.started_at, c.completed_at))}">`);
    // `test_id` is TestRail's, for its own form only: Xray reads one as something else and prefers it.
    const props = strict ? [] : [['test_key', c.testCase], ['test_id', /^C\d+$/.test(c.testCase || '') ? c.testCase : null], ['requirements', (c.stories || []).join(',')], ['environment', c.environment], ['browser', c.browser || c.browserName], ['device', c.device], ['screen_size', c.screenSize], ['data row', c.row], ['url', c.url],
      ['started_by', c.startedBy], ['known_issue', c.knownIssue], ...(c.counts ? [['steps', String(c.counts.steps)], ['actions', String(c.counts.actions)], ['checks', String(c.counts.checks)], ['checks_passed', String(c.counts.checksPassed)], ['checks_failed', String(c.counts.checksFailed)],
        // Steps that are turned off on the test (left out of the run), only when there are any.
        ['steps_turned_off', c.counts.turnedOff ? String(c.counts.turnedOff) : null]] : c.outcome === 'notChecked' ? [['checks', '0']] : [])].filter(([, v]) => v);
    if (props.length) lines.push('      <properties>', ...props.map(([k, v]) => `        <property name="${k}" value="${xml(v)}"/>`), '      </properties>');
    // Each failed step in one line, as the run page says it: "Step 14, Click “Proceed to payment”: The button or link
    // “Proceed to payment” was not on the page (waited 15 s)". One that failed as its known issue says is told
    // apart, and is not the step the test is said to have failed at.
    const list = c.problems || [];
    const line = (p) => `Step ${p.step}${p.known ? ' (failed as its known issue says; not counted)' : ''}${p.text ? `, ${p.text}` : ''}: ${(p.error || 'It failed').split('\n')[0]}`;
    const first = list.find(p => !p.known) || list[0];
    // The one line most tools show: the run's first cause (`headline`, when the page did not move on after an
    // earlier step), else the first failed step.
    const headline = (c.headline || (first ? line(first) : c.reason || 'A step failed')).split('\n')[0];
    // A CI server shows this text and no pictures (Harness, owner 2026-12-17): each failed step links to the run
    // page opened at that step (#step-N), where its screenshot is. The page asks for sign-in, so nothing is exposed.
    const shot = (n) => (c.url && Number.isInteger(n) ? `Screenshot: ${c.url}#step-${n}` : null);
    const told = (p) => [line(p), ...(p.expected ? [`Expected: ${p.expected}`] : []), ...(shot(p.step) ? [shot(p.step)] : [])].join('\n');
    const more = Number(c.moreProblems) > 0 ? `${c.moreProblems} more failed ${Number(c.moreProblems) === 1 ? 'step is' : 'steps are'} in the run${c.url ? `: ${c.url}` : '.'}` : null;
    // The headline's own step (the first cause, else the first failed step) comes first, with its screenshot.
    const lead = c.headline ? shot(c.headlineStep) : first ? [first.expected ? `Expected: ${first.expected}` : null, shot(first.step)].filter(Boolean).join('\n') || null : null;
    const runLink = !list.length && c.url ? `The run: ${c.url}` : null;
    const problems = [c.note, lead, ...list.filter(p => c.headline || p !== first).map(told), more, runLink].filter(Boolean).join('\n\n');
    if (c.outcome === 'failed') lines.push(`      <failure message="${xml(headline.slice(0, 300))}">${body(problems)}</failure>`);
    else if (c.outcome === 'blocked') lines.push(`      <error message="${xml((c.reason || (first ? line(first) : '') || 'The run could not be judged').split('\n')[0].slice(0, 300))}">${body(list.map(told).join('\n\n') || c.reason || '')}</error>`);
    // Ran and passed with no check in it: a passed test, and the file says in words that nothing was verified.
    else if (c.outcome === 'notChecked') lines.push(`      <system-out>${body(c.reason || 'The test ran and passed, but it has no check: it passes whenever its steps can be done.')}</system-out>`);
    else if (c.outcome !== 'passed') lines.push(`      <skipped message="${xml(c.reason || { knownFault: 'Known issue', running: 'The run is not finished', notRun: 'The test was not run' }[c.outcome] || c.outcome)}"/>`);
    lines.push('    </testcase>');
  }
  lines.push('  </testsuite>', '</testsuites>', '');
  return lines.join('\n');
}
