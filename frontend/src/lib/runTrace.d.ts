import type { RunResult } from '../types';
import { type RunKnownFault } from './knownFault';
import { startedByWords } from './startedBy';
/** What to do about a check that did not hold. */
export declare const CHECK_FAILED_NEXT = "What to do: look at the screenshot. If the page is wrong, press \u201CReport a bug\u201D. If the page is right and the check is out of date, press \u201CChange this step\u201D.";
/** The value a step typed, with passwords hidden. */
export declare function shownValue(r: Pick<RunResult, 'input_type' | 'value'>): string;
/** What the step acted on, in one short line for the timeline. */
export declare function stepTarget(r: RunResult): string;
/** What the step was meant to do, as a sentence. */
export declare function stepExpectation(r: RunResult): string;
/** A step marked "Only if shown" whose element did not appear this time (runner onlyIfShown.js). */
export declare const NOT_SHOWN_LABEL = "Not shown, left out";
export declare function isNotShown(r: Pick<RunResult, 'status' | 'visual_comparison'> & {
    only_if_shown?: boolean;
    error_message?: string | null;
}): boolean;
/** A step that is turned off on the test ("Turn this step off" in its menu): the run left it out (the engine's turnedOff.js). Never passed, never failed. */
export declare const LEFT_OUT_LABEL = "Left out (turned off)";
export declare function isLeftOut(r: Pick<RunResult, 'status' | 'visual_comparison'>): boolean;
/** `next`: what a person can do about it, when the failure says so (stepErrors.ts). */
export interface StepOutcome {
    tone: 'success' | 'danger' | 'warning' | 'neutral';
    summary: string;
    detail: string | null;
    next?: string;
}
/** A step of a block that was left out because the block's condition did not hold this time (runner: "Not run this time: …"). */
export declare const SKIPPED_LABEL = "Skipped";
export declare function isSkippedByCondition(r: Pick<RunResult, 'status'> & {
    error_message?: string | null;
}): boolean;
/** What happened at the step, in plain words, with the engine's raw message when it said one. */
export declare function stepOutcome(r: RunResult, about?: { /** the page did not move on after this step (runVerdict `lookAt`) */ didNotMoveOn?: boolean } | null): StepOutcome;
/** Where each step starts and how long it took, against the sum of the steps' own times. */
export declare function stepTimes(results: RunResult[]): {
    rows: {
        start: number;
        ms: number;
    }[];
    total: number;
};
/** The step the page opens on: the first failure, else the first warning, else the last step. */
export declare function initialStep(results: RunResult[]): number | null;
export declare function triggeredByLabel(v: string | null | undefined): string | null;
/** "Started by" of a run's header and report: the person's name when a person asked for it, else "Schedule", "CI", "Batch" (lib/startedBy.ts). */
export declare const startedByLabel: typeof startedByWords;
/**
 * The first failed step ran on another page than the one it was recorded on (a wrong password: the
 * sign-in did not go through, and the next step looked for the shop on the sign-in page). The cause is
 * the last step before it that did something: the one whose screenshot shows what the site said.
 * → that step, or null when the failed step was on its own page.
 */
export declare function stepBeforeWrongPage(results: RunResult[], failed: RunResult | null | undefined): RunResult | null;
/** The headline of such a run names the cause first: "The page did not move on after step 4 (Click “Login”)" (lib/failureNote.ts). */
export declare const wrongPageTitle: (before: RunResult, signIn?: boolean) => string;
/** `what`: the step the verdict is about, as a plain sentence ("Check that “Welcome back” is shown"). */
export interface Verdict {
    tone: 'success' | 'danger' | 'warning' | 'info';
    title: string;
    reason: string | null;
    step: number | null;
    what?: string | null; /** how much failed and what the later steps are worth (failureNote.ts) */
    note?: string | null; /** the step before the failed one, when the page did not move on after it: where to look first */
    lookAt?: number | null; /** what the failed step itself found, when `reason` is about the step before it */
    found?: string | null;
    /** a saved password was typed just before the step the page did not move on after: the sign-in did not work */
    signIn?: boolean;
}
/** How long a step took, as a person says it: "0.3 s", "12 s", "1 min 5 s". */
export declare function stepSeconds(ms: number | null | undefined): string;
/** What a run used in place of the recorded items: how many steps, and which. */
export declare function otherItems(results: { status?: string; locator_log?: unknown }[] | null | undefined): { steps: number; names: string[] };
export declare const COMPUTER_WAIT_TITLE: string;
export declare function computerWaitWords(why: string, many?: boolean): string;
export declare function runVerdict(o: {
  waitingFor?: string | null;
    status: string;
    results: RunResult[];
    expectedSteps: number | null;
    failureReason: string | null;
    noChecks?: boolean;
    knownFault?: RunKnownFault | null;
    /** A person stopped the run (`by`: their name): neither passed nor failed. */
    stopped?: { by: string | null } | null;
}): Verdict;
/** A failed run in one sentence, as its page's headline says it; null for a run that did not fail. */
export declare function failureLine(o: Parameters<typeof runVerdict>[0]): string | null;
/** The step after which the page did not move on in this run (its number), or null. */
export declare function didNotMoveOnStep(results: RunResult[] | null | undefined): number | null;

/** The remembered values put into the plain texts a run checked. */
export declare function withRemembered<T extends { action_type?: string | null; status?: string | null; value?: string | null }>(results: T[]): T[];
