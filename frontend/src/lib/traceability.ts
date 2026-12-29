// Story ↔ linked test case ↔ test ↔ run ↔ bug, as the server tells it (backend lib/traceability.js):
// the words for what a test came to, the table for a spreadsheet, and the text of a bug.
import type { RunResult } from '../types';
import { isClosed, closedWords, mayTell, shareable, shareableAddress, shareableError } from './shareable.js';
import { wrongPageHeadline, afterWrongPageNote } from './failureNote.js';

export type Outcome = 'passed' | 'failed' | 'blocked' | 'notRun' | 'notChecked' | 'knownFault' | 'running';
export interface TraceResult { outcome: Outcome; runId: string; at: string; environment: string | null; browser: string; device: string | null; row: string | null; /** of other steps than the test has now; `before`: from before that was kept */ outdated?: boolean; before?: boolean; /** checks this browser could not make */ notMade?: number }
export interface TraceTest {
  id: string; title: string; projectId: string; project: string; testCase: string | null; stories: string[];
  bugs: { key: string; status: 'open' | 'closed'; runId: string | null }[];
  outcome: Outcome; /** it is not finished yet */ recording?: boolean; run: { id: string; at: string } | null; results: TraceResult[]; moreResults: number;
}
export interface TraceCase { key: string | null; outcome: Outcome; testIds: string[] }
export interface TraceStory { key: string; outcome: Outcome; passed: number; total: number; openBugs: string[]; ready: boolean; testCases: TraceCase[] }
export interface Trace { /** each once; stories and `noStory` name them by id */ tests: TraceTest[]; stories: TraceStory[]; noStory: string[]; days: number; truncated?: number; summary: { stories: number; ready: number; tests: number; withoutStory: number; withoutTestCase: number; openBugs: number; outcomes: Record<Outcome, number> } }
export interface TestLinks { testCase: string | null; stories: string[]; bugs: { key: string; status: 'open' | 'closed'; runId: string | null; foundAt: string; closedAt: string | null; closedInJira?: boolean; ranAgain?: string }[]; suggested: { testCase: string | null; stories: string[] } }

// `label` is what a TEST came to ("Last run passed"); `short` is the same word where the
// sentence already says whose it is (a story's badge, "failed on Staging").
export const OUTCOME: Record<Outcome, { label: string; short: string; tone: 'success' | 'danger' | 'warning' | 'neutral' | 'info'; why: string }> = {
  passed: { label: 'Last run passed', short: 'Passed', tone: 'success', why: 'The newest result on every environment, browser, screen size and data row passed.' },
  failed: { label: 'Last run failed', short: 'Failed', tone: 'danger', why: 'At least one of the newest results failed.' },
  blocked: { label: 'Could not be judged', short: 'Could not be judged', tone: 'warning', why: 'A run ended without telling whether the site is right: the site refused the visit, no computer took it, or a value it uses was missing.' },
  notChecked: { label: 'Nothing checked', short: 'Nothing checked', tone: 'warning', why: 'It ran to the end, but it has no check, so it cannot fail when the page is wrong.' },
  knownFault: { label: 'Passed with a known issue', short: 'Known issue', tone: 'warning', why: 'It passed because the only steps that failed are marked as a known issue.' },
  notRun: { label: 'Not run yet', short: 'Not run yet', tone: 'neutral', why: 'There is no result that counts.' },
  running: { label: 'Running', short: 'Running', tone: 'info', why: 'It has not finished.' },
};
/**
 * Why a story is not verified, said after its "Not verified" so the two read as one sentence ("Not verified" "because a
 * test failed"): a bare "Failed" beside "Not verified" did not say which of the two was the story's and which the tests'.
 */
export const STORY_BECAUSE: Record<Outcome, string> = {
  passed: '',
  failed: 'because a test failed',
  blocked: 'because a test could not be judged',
  notChecked: 'because a test checks nothing',
  knownFault: 'because a test passed with a known issue',
  notRun: 'because a test has not run yet',
  running: 'because a test is still running',
};
/** "Not run yet", the one way to say a test has never run. */
export const NOT_RUN_YET = 'Not run yet';

/** Why a test without a result that counts has none. */
export function notRunWhy(t: Pick<TraceTest, 'run' | 'results' | 'recording'>, days: number): string {
  if (t.recording) return 'Still being recorded';
  if (t.results.some(r => r.outdated && !r.before)) return 'Its steps were changed after the last run';
  // Runs keep what they were made of since the release of 2 December 2026 (00:24 in India).
  if (t.results.some(r => r.before)) return t.results.some(r => r.before && Date.parse(r.at) >= Date.UTC(2026, 11, 1, 18, 54)) ? 'Run it again: its last run did not note its steps' : "Run it again: runs from before 2 December don't count";
  return t.run ? `Not run in the last ${days} days` : NOT_RUN_YET;
}
/** Where a result was: only what is not the ordinary (Chromium, desktop, no data row). */
export function whereOf(r: TraceResult): string {
  return [r.environment, r.browser !== 'Chromium' ? r.browser : null, r.device, r.row].filter(Boolean).join(', ');
}

/**
 * Whether the summary shows how many tests have no linked test case. The figure means something only to a team
 * that keeps test cases in a test management tool: one is connected (Zephyr), or some test already carries a key.
 */
export function showsTestCaseTile(summary: Pick<Trace['summary'], 'tests' | 'withoutTestCase'>, toolConnected: boolean): boolean {
  return toolConnected || summary.withoutTestCase < summary.tests;
}

export function testsById(trace: Pick<Trace, 'tests'>) { const by = new Map(trace.tests.map(t => [t.id, t])); return (ids: string[]) => ids.map(id => by.get(id)).filter((t): t is TraceTest => !!t); }

// ── For a spreadsheet ────────────────────────────────────────────────────────
// A cell that begins like a formula is text all the same: a story's name may come from anywhere.
const cell = (v: unknown) => { const s = String(v ?? ''); const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
export function traceCsv(trace: Trace): string {
  const rows: unknown[][] = [['Story', 'Story verified', 'Linked test case', 'Test', 'Project', 'Result', 'Where it did not pass', 'Last run', 'Open bugs']];
  const line = (story: string, ready: string, key: string | null, t: TraceTest) => rows.push([story, ready, key ?? '', t.title, t.project, OUTCOME[t.outcome].label, t.results.filter(r => r.outcome !== 'passed').map(r => whereOf(r) || r.browser).join('; '), t.run?.at ?? '', t.bugs.filter(b => b.status === 'open').map(b => b.key).join(', ')]);
  const of = testsById(trace);
  for (const s of trace.stories) for (const c of s.testCases) for (const t of of(c.testIds)) line(s.key, s.ready ? 'yes' : 'no', c.key, t);
  for (const t of of(trace.noStory)) line('', '', t.testCase, t);
  return rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

// ── A bug, in words ──────────────────────────────────────────────────────────
const MAX_STEPS = 60;
export interface BugInput {
  test: string; testCase: string | null; stories: string[]; results: RunResult[]; failed: RunResult;
  sentence: (r: RunResult) => string; expected: (r: RunResult) => string; happened: (r: RunResult) => string;
  environment: string | null; browser: string; device: string | null; row: string | null; runUrl: string;
  /**
   * The run's first cause when the failed step ran on the wrong page (lib/runTrace runVerdict `lookAt`): the step after
   * which the page did not move on, and whether a saved password was typed just before it. The bug is then about
   * THAT step, in the run page's own headline (the third review of 2026-12-07, B1).
   */
  cause?: { step: RunResult; signIn: boolean; expectedSteps?: number | null } | null;
}
/** What the run page says of a run without an environment. */
export const NO_ENVIRONMENT = 'None (the addresses as recorded)';
// A step about what is private is named and no more; of the others, what is said of them without what
// may open a door (lib/shareable.js). What was typed or chosen is said (the person reads the text before
// it goes anywhere, and "Type “…” into “username”" told the reader of the bug nothing: review 2026-12-07),
// unless it is a secret: typed into a password field, a saved value ({{NAME}}), or into a field whose name
// says it keeps one. The bug Replayable writes by itself (backend lib/bugWords.js) still says none of it.
const quoted = /“[^”]*”/;
// {{NAME}} alone says which column or saved value it is, never what it holds: it stays, so the reader of the bug
// can look the value up in the data row.
const ONLY_NAMES = /^(?:\{\{\s*[\w.:+-]+\s*\}\}\s*)+$/;
const blank = (words: string) => words.replace(/“([^”]*)”/g, (q, inside) => (ONLY_NAMES.test(inside) ? q : '“…”'));
const KEEPS_SECRET = /pass(?:word|wd|code|phrase)|pwd|secret|token|api[-_ ]?key|otp|\bpin\b|cvv|cvc|card|iban|ssn|security (?:code|answer)/i;
/** Whether what this step typed or chose is a secret, so a bug text does not say it. */
export function typedSecret(r: Pick<RunResult, 'action_type' | 'value' | 'input_type'>, words: string): boolean {
  return r.input_type === 'password' || /\{\{/.test(String(r.value ?? '')) || KEEPS_SECRET.test(words.replace(quoted, ''));
}
// The sentence without what was typed: the value where the sentence quotes it; a sentence that already
// says only "the saved password" stays as it is (its one quoted part is the field's name).
function withoutTyped(r: RunResult, words: string): string {
  const typed = String(r.value ?? '');
  if (ONLY_NAMES.test(typed) && words.includes(typed)) return words;
  if (typed && words.includes(`“${typed}”`)) return words.replace(`“${typed}”`, '“…”');
  return /^Type (?:the|a) saved /.test(words) ? words : words.replace(quoted, '“…”');
}
function said(r: RunResult, words: string): string {
  if (isClosed(r.action_type)) return closedWords(r.action_type);
  if (r.action_type === 'fill' || r.action_type === 'select') return shareable(typedSecret(r, words) ? withoutTyped(r, words) : words, 300);
  return shareable(r.action_type === 'element' || /\{\{/.test(String(r.value ?? '')) ? blank(words) : words, 300);
}
/** A bug's title and text, made of what the run shows. The person sees and edits it before it goes anywhere. */
export function bugText(b: BugInput): { title: string; text: string } {
  const say = (r: RunResult) => said(r, b.sentence(r)), page = shareableAddress(b.failed.page_url);
  // The page did not move on after an earlier step: the bug is about that step, so the steps end there.
  const cause = b.cause && b.cause.step.sequence < b.failed.sequence ? b.cause : null, last = cause ? cause.step.sequence : b.failed.sequence;
  const before = b.results.filter(r => r.sequence <= last && r.status !== 'skipped'), shown = before.slice(-MAX_STEPS), left = before.length - shown.length;
  const headline = cause ? wrongPageHeadline(cause.step.sequence, say(cause.step), cause.signIn) : null;
  // What was found is said only of what the page shows to everybody; the rest stays in the run. That something
  // was not on the page is made of the test's own name for it ("The list “Sort” was not on the page (waited 15 s)").
  const tell = mayTell(b.failed), found = b.happened(b.failed), notThere = !isClosed(b.failed.action_type) && !/\{\{/.test(String(b.failed.value ?? '')) && / was not on the page(?: \(waited \d+ s\))?$/.test(found);
  const happened = cause
    ? `${headline}. ${afterWrongPageNote(b.results, cause.step.sequence, cause.expectedSteps ?? null)}${cause.signIn ? ' The saved password may be wrong: check it under “Recorded secrets” on the test’s page.' : ''}`
    : ((tell || notThere) && shareable(found)) || shareableError(b.failed).replace(/^The element was not found$/, 'It was not on the page') || 'It was not as the step expects. The run says what there was.';
  // Never "See the run": a step that may not say what it expected is named, as the run page names it.
  const expected = cause ? `The page moves on after step ${cause.step.sequence} (${say(cause.step)})` : (tell && shareable(b.expected(b.failed))) || say(b.failed);
  // A step of which only the kind is said ("Look something up in the database") did not say that it failed.
  const title = `${b.test}: ${headline || (isClosed(b.failed.action_type) ? `step ${b.failed.sequence} failed, ${say(b.failed)}` : say(b.failed))}`;
  return {
    title: title.length > 200 ? `${title.slice(0, 199)}…` : title,
    text: [
      `Test: ${b.test}${b.testCase ? ` (${b.testCase})` : ''}`, ...(b.stories.length ? [`Story: ${b.stories.join(', ')}`] : []),
      '', 'Steps', ...(left > 0 ? [`(${left} ${left === 1 ? 'step' : 'steps'} before these are in the run)`] : []), ...shown.map(r => `${r.sequence}. ${say(r)}`),
      '', 'Expected', expected, '', 'What happened', happened, ...(page ? ['', `Page: ${page}`] : []),
      '', `Environment: ${b.environment || NO_ENVIRONMENT}`, `Browser: ${b.browser}${b.device ? `, ${b.device}` : ''}`, ...(b.row ? [`Data row: ${b.row}`] : []), `Run: ${b.runUrl}`,
    ].join('\n'),
  };
}
