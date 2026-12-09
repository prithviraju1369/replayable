// "Fail a step when the page…" (the test page's More settings; backend lib/failWhen.js; runner
// engine/pageWentWrong.js): the words a person reads about the test's setting. Each box is off until
// it is ticked; only ticked boxes are stored (`sessions.fail_when`, e.g. { "errorPage": true }).

export type FailWhenKey = 'errorPage' | 'scriptError' | 'question';
export type FailWhen = Partial<Record<FailWhenKey, boolean>> | null | undefined;

export const FAIL_WHEN_HEADING = 'Fail a step when the page…';
export const FAIL_WHEN_HINT = 'Each one is off until you tick it. The step in which it happens fails, and the run goes on. The check “It has no errors” looks once, at its own step; these watch every step. A run in your own browser cannot watch for these yet.';

export const FAIL_WHEN_BOXES: { key: FailWhenKey; label: string; says: string; short: string }[] = [
  // label: beside the box; says: after "fails a step when the page"; short: after "fails on" (the closed panel).
  { key: 'errorPage', label: 'shows an error page (such as “Page not found” or “Server error”)', says: 'shows an error page', short: 'an error page' },
  { key: 'scriptError', label: 'has a hidden error: something in the page broke although it looks fine (also in parts from other sites, such as visitor counters)', says: 'has a hidden error (something in it broke although it looks fine)', short: 'a hidden error' },
  { key: 'question', label: 'opens a pop-up question (such as “Leave this page?”) that no step answers', says: 'opens a pop-up question that no step answers', short: 'a pop-up question no step answers' },
];
const boxOf = (key: FailWhenKey) => FAIL_WHEN_BOXES.find(b => b.key === key)!;

/** The ticked boxes, in their order on the page. */
export const tickedOf = (v: FailWhen): FailWhenKey[] => FAIL_WHEN_BOXES.filter(b => v?.[b.key] === true).map(b => b.key);

const listed = (parts: string[]) => (parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);

/** What the closed "More settings" says beside its title when a box is ticked ('' when none is). */
export function failWhenSummary(v: FailWhen): string {
  const on = tickedOf(v);
  return on.length ? `fails on ${listed(on.map(k => boxOf(k).short))}` : '';
}

/** The toast after a box is ticked or unticked on this test. */
export const tickedToast = (key: FailWhenKey, on: boolean) => `This test ${on ? 'now fails' : 'no longer fails'} a step when the page ${boxOf(key).says}`;

/**
 * The one-time question when a box is ticked for the first time in a project (no other test of it has
 * that box ticked): copy it to the others too, or not. It is a copy, not a project default.
 */
export function tickForAllQuestion(key: FailWhenKey, others: number) {
  return {
    title: 'Tick this for the other tests of this project too?',
    message: `${others} other ${others === 1 ? 'test' : 'tests'} would also fail a step when the page ${boxOf(key).says}.`,
    confirmLabel: `Tick for all ${others + 1}`,
    cancelLabel: 'Only this test',
  };
}
export const tickedForAllToast = (key: FailWhenKey, tests: number) => `${tests === 1 ? 'This test now fails' : `All ${tests} tests of this project now fail`} a step when the page ${boxOf(key).says}`;

/**
 * Whether to ask: the box is being ticked, other tests exist, none of them has it ticked yet, and the
 * question was not asked already on this visit of the page (once is enough: ticking the next box asks
 * nothing, and each box says in its toast which tests it is on).
 */
export const asksForAll = (key: FailWhenKey, on: boolean, project: { others: number; ticked: Partial<Record<FailWhenKey, number>> } | null | undefined, askedThisVisit = false) =>
  on && !askedThisVisit && !!project && project.others > 0 && !(project.ticked?.[key] ?? 0);

/**
 * The line under a failed step on the run page, when the page before it came as an error page and the
 * test does not fail a step for that (the step's result carries `errorPageBefore`). The verdict is the same.
 */
export const errorPageBeforeLine = (status: number) => `The page before this showed an error page (${status}). To fail right there next time: More settings → ${FAIL_WHEN_HEADING}`;
export const OPEN_THAT_SETTING = 'Open that setting';
/** Where the link goes: the test page, with More settings open at the setting. */
export const failWhenSettingHref = (sessionId: string) => `/tests/${sessionId}?settings=fail-when`;
// The sentences a step fails with when the test's own setting made it fail (runner engine/pageWentWrong.js),
// known by how the message begins (stepErrors.ts PAGE_WENT_WRONG says the same).
const WENT_WRONG: [FailWhenKey, RegExp][] = [
  ['errorPage', /^The site showed an error page here \(it answered \d{3}\)/],
  ['scriptError', /^The page's scripts had (?:an error|\d+ errors) that nothing caught/],
  ['question', /^The page asked (?:“|a question)/],
];
/**
 * Which box of the test's setting failed a step: its message begins with that box's sentence (a step
 * that failed for a reason of its own begins with that reason, and the page's is added after it). null
 * when the step did not fail for the setting.
 */
export function pageWentWrongOf(message: string | null | undefined): FailWhenKey | null {
  const first = String(message ?? '').trimStart();
  return WENT_WRONG.find(([, re]) => re.test(first))?.[0] ?? null;
}
/** Said under such a failure (run page and test page): that the test's own setting made the step fail. */
export const ownSettingLine = (key: FailWhenKey) => `This test fails a step when the page ${boxOf(key).says}: the step itself did what it should.`;

/** The status the line speaks of, from a step's result, or null when there is no line to show. */
export function errorPageBeforeOf(result: { status?: string | null; visual_comparison?: any } | null | undefined, failWhen: FailWhen): number | null {
  if (!result || result.status !== 'failed' || failWhen?.errorPage === true) return null;
  const s = Number(result.visual_comparison?.errorPageBefore?.status);
  return Number.isInteger(s) && s >= 400 && s <= 599 ? s : null;
}

/**
 * What an upload of tests from code does to "Fail a step when the page…" (the preview's `failWhen` of each
 * test it will write: before and after), in a line or two for the upload page; null when it changes nothing.
 * `all`: how many tests come over, so that "these tests" is said only of all of them.
 */
export function codeFailWhenSaying(tests: { failWhen?: { before: FailWhen; after: FailWhen } }[], all: number): string | null {
  const changed = tests.filter(t => t.failWhen);
  if (!changed.length) return null;
  const lines: string[] = [];
  for (const on of [true, false]) {
    const keys = FAIL_WHEN_BOXES.filter(b => changed.some(t => (t.failWhen!.after?.[b.key] === true) === on && (t.failWhen!.before?.[b.key] === true) !== on)).map(b => b.key);
    if (!keys.length) continue;
    const n = changed.filter(t => keys.some(k => (t.failWhen!.after?.[k] === true) === on && (t.failWhen!.before?.[k] === true) !== on)).length;
    const which = n === all ? (n === 1 ? 'This test' : 'These tests') : `${n} of these tests`;
    lines.push(on
      ? `${which} will fail a step when the page ${listed(keys.map(k => boxOf(k).says))}, as ${n === 1 ? 'it does' : 'they do'} in your code. Each can be unticked on its page, under More settings.`
      : `${which} will no longer fail a step when the page ${listed(keys.map(k => boxOf(k).says))}: your code does not any more.`);
  }
  return lines.join(' ');
}

// One "Go to" may say that an error page is meant there: a test that opens a "not found" page on
// purpose (backend lib/failWhen.js mayBeErrorPage; the engine's pageWentWrong.js has the same word; the
// import writes it for a visit the code allows any answer for). Such a step never fails for the error
// page it opens, by neither rule: the test's box "shows an error page", or the visit's own rule of a
// test that came from Cypress.
export const MAY_BE_ERROR_PAGE = 'may-be-error-page';
type GoTo = { action_type?: string | null; input_type?: string | null; code?: object | null } | null | undefined;
export const mayBeErrorPage = (a: GoTo): boolean => a?.action_type === 'navigate' && a?.input_type === MAY_BE_ERROR_PAGE;
/**
 * Is the choice offered in this step's menu? Only on a "Go to", and only where a rule would fail it for
 * an error page (the test's box is ticked, or the visit has its own rule); always where it is set, so
 * that it can be taken off. Everywhere else it would be a choice that changes nothing.
 */
export const offersMayBeErrorPage = (a: GoTo, failWhen: FailWhen): boolean =>
  a?.action_type === 'navigate' && (mayBeErrorPage(a) || failWhen?.errorPage === true || (a?.code as { status?: unknown } | null | undefined)?.status === 'ok');
export const mayBeErrorPageLabel = (on: boolean) => (on ? 'This page must not be an error page' : 'This page may be an error page');
export const MAY_BE_ERROR_PAGE_LINE = 'May be an error page: this step does not fail for it';
export const mayBeErrorPageToast = (on: boolean) => (on ? 'This step no longer fails when its page is an error page' : 'This step fails again when its page is an error page');
