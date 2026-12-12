// Two-way traceability, as testers know it: story ↔ test case ↔ test ↔ run ↔ bug. Pure: what a
// key looks like, what a run came to in standard words, and how the rows become one page.
//
// Each fact has one home. The story, the test case and the bug live in the team's own tool
// and are only named here by their keys; what happened lives in the run.

import { ALARM } from './expectedFailure.js';
import { shareable } from './shareable.js';

export const MAX_KEY = 60, MAX_STORIES = 50, MAX_BUGS = 50;
const JIRA_KEY = /^[A-Za-z][A-Za-z0-9_]{0,19}-[Tt]?\d{1,9}$/;

/** A key as it is kept: one line, a Jira-like one in capitals; null when it is none. */
export function cleanKey(raw) {
  if (typeof raw !== 'string') return null;
  // One key, in characters that can be seen: not several in a list, nothing invisible, nothing
  // that turns the line around, no half of a character.
  const key = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (key.length > MAX_KEY || !/^[\p{L}\p{Nd}][\p{L}\p{Nd} _.\-#:+@()]*$/u.test(key) || /[\u115f\u1160\u3164\uffa0]/.test(key)) return null;
  if ((key.match(/[A-Za-z][A-Za-z0-9_]{0,19}-[Tt]?\d+/g) || []).length > 1) return null;
  return JIRA_KEY.test(key) ? key.toUpperCase() : key;
}

export const isJiraKey = (k) => typeof k === 'string' && JIRA_KEY.test(k.trim());
/** One spelling of a story that is stored as somebody once typed it: a Jira key in capitals, any other as it is. */
export const storyKey = (k) => { const s = String(k ?? '').replace(/\s+/g, ' ').trim(); return JIRA_KEY.test(s) ? s.toUpperCase() : s; };
// Standards and algorithms are written like keys.
const NOT_KEYS = new Set(['UTF', 'ISO', 'SHA', 'RFC', 'HTTP', 'HTTPS', 'WCAG', 'AES', 'RSA', 'MD', 'IE', 'MP', 'A', 'COVID', 'IPV', 'TLS', 'SSL', 'ES', 'H', 'V', 'PCI', 'FIPS', 'IEC', 'EN', 'CVE', 'CWE', 'GPT']);
/** The keys a test's title names: { testCase, stories }. Only ever a suggestion. */
export function keysInTitle(title) {
  const found = [...new Set([...String(title ?? '').slice(0, 500).matchAll(/(?<![A-Za-z0-9_-])([A-Z][A-Z0-9_]{0,19})-(T?\d{1,9})(?![A-Za-z0-9_-])/g)].filter(m => !NOT_KEYS.has(m[1])).map(m => `${m[1]}-${m[2]}`))];
  // "WEB-T12" is how Zephyr names a test case, "TC-1" how people do.
  const isCase = (k) => /-T\d+$/.test(k) || /^TC-/.test(k);
  return { testCase: found.find(isCase) || null, stories: found.filter(k => !isCase(k)).slice(0, MAX_STORIES) };
}

// ── What a run came to ───────────────────────────────────────────────────────
// passed | failed | blocked (it could not be judged: a bot block, no computer, a missing
// variable) | notChecked (it ran and verified nothing) | knownFault (it passed because the only steps
// that failed carry a known fault, lib/expectedFailure.js) | running | notRun
export const OUTCOMES = ['failed', 'blocked', 'notRun', 'notChecked', 'knownFault', 'running', 'passed'];
export const RESULT_DAYS = 30;
const NOT_JUDGED = /^Variable \{\{\w+\}\} is not defined for this run/;
// The steps with a known fault passed (lib/expectedFailure.js ALARM): no step failed, and the run is a
// judged failure, as the code's own runner says of it. (One that did not get through, or whose marked
// step was not checked, could not be judged: blocked.)
export function outcomeOf(run) {
  if (!run || !run.status) return 'notRun';
  if (run.outdated) return 'notRun';
  // Skipped: what it starts from did not pass (services/runOrderService.js). It was not run.
  if (run.status === 'skipped') return 'notRun';
  if (run.status !== 'completed' && run.status !== 'failed') return 'running';
  // A site that refused the visit was not tested, also where the step that met it only warns.
  if (run.blocked) return 'blocked';
  const failed = Number(run.failed_count) || 0;
  // `verified`: at least one check was made. Doing steps verifies nothing, whoever wrote the test.
  if (run.status === 'completed' && !failed) return run.verified === true && !run.no_checks ? 'passed' : 'notChecked';
  // Passed with steps that failed, each with a known fault (`known_fault`, services/codeChecks.js).
  if (run.status === 'completed' && run.known_fault) return 'knownFault';
  if (!failed) return ALARM.test(String(run.failure_reason ?? '')) ? 'failed' : 'blocked';
  return NOT_JUDGED.test(String(run.first_error ?? '')) ? 'blocked' : 'failed';
}
/** Several together are as good as the worst of them. */
export const worst = (outcomes) => OUTCOMES.find(o => outcomes.includes(o)) || 'notRun';

/**
 * What a test came to. `results`: the newest result of each environment, browser, device and
 * data row within RESULT_DAYS. The test is as good as the worst of them: one that passed in
 * Chrome and failed in Firefox failed, whichever ran last.
 */
export function testOutcome(results) {
  return results.length ? worst(results.map(r => r.outcome)) : 'notRun';
}

// ── The same failure ─────────────────────────────────────────────────────────
// What tells one failure of a test from another: the kind of step, what it looks for and what
// it expects, as recorded ({{NAMES}} in place), and which of several equal steps it is. Not
// its number or id (a step put in before it moves one, a new upload of the code the other),
// and not what the page answered: two wrong answers to one check are one bug.
const stepText = (s) => JSON.stringify([s?.action_type ?? '', s?.value ?? '', s?.action_type === 'navigate' ? s?.url ?? '' : '', s?.code?.shown ?? s?.locator_value_1 ?? '', s?.visual_check_data?.figmaNodeId ?? s?.visual_check_data?.label ?? '', s?.from_test?.id ?? '']);
export function failureKey(steps, failed) {
  const own = stepText(failed), before = (steps || []).filter(x => Number(x.sequence) < Number(failed.sequence) && stepText(x.step) === own).length;
  let h = 0xcbf29ce484222325n;
  for (const c of Buffer.from(own, 'utf8')) h = ((h ^ BigInt(c)) * 0x100000001b3n) & 0xffffffffffffffffn;
  return `${h.toString(16).padStart(16, '0')}:${before}`;
}

// ── The page ─────────────────────────────────────────────────────────────────
const natural = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true });
/**
 * tests: [{ id, title, project, testCase, stories, outcome, results, bugs: [{ key, status }] }]
 * → { stories: [{ key, outcome, passed, total, openBugs, ready, testCases: [{ key, outcome, testIds }] }],
 *     tests (each once), noStory: [id], summary }
 * A test without a test case stands for itself (key null).
 */
export function buildTraceability(tests) {
  const byStory = new Map(), noStory = [];
  for (const t of tests) {
    const keys = [...new Set((Array.isArray(t.stories) ? t.stories : []).filter(s => typeof s === 'string' && s.trim()).map(storyKey))];
    if (!keys.length) { noStory.push(t.id); continue; }
    for (const k of keys) { if (!byStory.has(k)) byStory.set(k, []); byStory.get(k).push(t); }
  }
  const stories = [...byStory].sort(([a], [b]) => natural(a, b)).map(([key, list]) => {
    const cases = new Map();
    for (const t of list) { const k = t.testCase || `\u0000${t.id}`; if (!cases.has(k)) cases.set(k, []); cases.get(k).push(t); }
    const testCases = [...cases].map(([k, own]) => ({ key: k.startsWith('\u0000') ? null : k, outcome: worst(own.map(t => t.outcome)), testIds: own.map(t => t.id), first: own[0].title }))
      .sort((a, b) => (a.key === null) - (b.key === null) || natural(a.key ?? a.first, b.key ?? b.first)).map(({ first: _first, ...c }) => c);
    const openBugs = [...new Set(list.flatMap(t => (t.bugs || []).filter(b => b.status === 'open').map(b => b.key)))].sort(natural);
    const passed = testCases.filter(c => c.outcome === 'passed').length;
    // Ready is the tests' own: whether a bug is done is Jira's to say.
    // `openBugs` lists those not done (in Jira, or not closed through the API for another tool).
    return { key, outcome: worst(testCases.map(c => c.outcome)), passed, total: testCases.length, openBugs, ready: passed === testCases.length, testCases };
  });
  return {
    tests, stories, noStory,
    summary: {
      stories: stories.length, ready: stories.filter(s => s.ready).length, tests: tests.length,
      withoutStory: noStory.length, withoutTestCase: tests.filter(t => !t.testCase).length,
      openBugs: new Set(tests.flatMap(t => (t.bugs || []).filter(b => b.status === 'open').map(b => b.key))).size,
      outcomes: Object.fromEntries(OUTCOMES.map(o => [o, tests.filter(t => t.outcome === o).length])),
    },
  };
}

/** The known issue alone, in the same cleaned words, for the file's `known_issue` property; null when the run keeps none. */
export function knownFaultNote(fault) {
  const why = typeof fault?.why === 'string' ? shareable(fault.why, 200) : '';
  return why || null;
}
/**
 * Why a run that passed on a known fault is skipped, in a file people outside the run read (JUnit):
 * the fault in whoever marked the step's words, cleaned as every word of a test is there (lib/shareable.js
 * rule 2: an address's query, a name or password in it, an email, a token or code is left out).
 */
export function knownFaultReason(fault) {
  const why = typeof fault?.why === 'string' ? shareable(fault.why, 200) : '';
  return why ? `Known issue: “${why}”` : 'Known issue';
}
