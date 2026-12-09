export interface KnownFault {
    why: string;
    mayPass?: boolean;
    fromCode?: boolean;
}
/** What a finished run that passed on a known fault carries (backend services/codeChecks.js). */
export interface RunKnownFault {
    at: number[];
    why: string;
}
export declare const WHY_LEAST = 8, WHY_MOST = 200;
/** The known fault of a step, or of a step of a run (its snapshot); null when it has none. */
export declare function faultOf(s: {
    known_fault?: KnownFault | null;
} | null | undefined): KnownFault | null;
/** Why the words a person typed cannot be a known fault (as the server says it); null when they can. */
export declare function faultWordsProblem(raw: string): string | null;
export declare const MARK_LABEL = "A known issue: let the run pass until it is fixed";
export declare const FIELD_LABEL = "Why is this a known issue?";
export declare const FIELD_PLACEHOLDER = "Sorting does nothing for problem_user (BUG-123)";
export declare const FIELD_HINT = "Name the bug, with its ID if it has one. The run passes while this step fails. On the day this step passes, the run fails, so you hear that the issue is fixed. Any other step that fails still fails the run.";
export declare const TAG = "Known issue";
/** A step of a run that failed as its known issue says it would: never a bare "Failed" (review 2026-12-07). */
export declare const FAILED_KNOWN_LABEL = "Failed (known issue)";
/** The details line of a step that has one. */
export declare const detailsLine: (f: KnownFault) => string;
/**
 * The step menu's line for a step's own warn-only switch, or null while the step has a known fault (two
 * ways to let a run pass on one step read as the same; the known fault says when it is fixed, so it is
 * the one shown). A step that is warn-only already keeps the line that undoes it.
 */
export declare const WARN_ONLY_LABEL = "If this step fails, carry on (the run still passes)";
export declare function warnOnlyLabel(s: {
    warn_only?: boolean | null;
    known_fault?: KnownFault | null;
}): string | null;
/** The menu line that takes it off: from this step, or from every step that has the same fault. */
export declare function removeLabel(steps: {
    known_fault?: KnownFault | null;
}[], f: KnownFault): {
    label: string;
    all: boolean;
};
/** The verdict of a run that passed over a failed step with a known issue (the usability review of
 *  2026-12-06, C5: such a run had no verdict of its own). One wording for the headline, lists and tabs. */
export declare const KNOWN_ISSUE_VERDICT = "Passed with a known issue";
/**
 * A reason the server or an older app wrote with the earlier word ("known fault"), as a person reads it
 * now ("known issue"). Only for showing: what is stored and what the patterns below read stays as written.
 */
export declare function issueWords<T extends string | null | undefined>(text: T): T;
export interface FixedIssue {
    /** "Failed: a known issue no longer happens (step 11 passed)" */
    title: string;
    /** "a known issue no longer happens (step 11 passed)", for a sentence that already says "failed" */
    why: string;
    /** "To clear it, remove the known issue from step 11: on the test’s page, open the step’s menu and choose “This is fixed: remove the known issue”." */
    clear: string;
    /** The known issue in the words of whoever marked the step ("BUG-77 Rucksack is not sold yet"); null when the reason does not hold them. */
    issue: string | null;
}
/** A run that failed only because the step(s) with a known issue passed; null for every other run. `failure_reason` as the server wrote it. */
export declare function fixedIssue(run: {
    status?: string | null;
    failure_reason?: string | null;
} | null | undefined): FixedIssue | null;
type Step = {
    status?: string;
    sequence?: number;
    known_fault?: KnownFault | null;
};
export type FaultVerdict = {
    tone: 'warning' | 'danger';
    title: string;
    reason: string | null;
    step: number | null;
};
/**
 * The run's headline when it was judged by a known fault; null when the usual one says it (no known
 * fault, another step that failed, a run that did not get through). `knownFault`: what the run carries
 * when it passed on one; `said(r)`: what a step that did not hold found.
 */
export declare function knownFaultVerdict(o: {
    status: string;
    results: Step[];
    failureReason: string | null;
    knownFault?: RunKnownFault | null;
    said: (r: Step) => string;
}): FaultVerdict | null;
/** The first step with a known fault that must fail and passed: the one a red "Passed, but…" run is about. */
export declare function passedFault<T extends Step>(results: T[] | null | undefined): T | undefined;
/** The step a failed run is said to have failed at: the first that failed without a known fault. */
export declare function firstRealFailure<T extends Step>(results: T[]): T | undefined;
/**
 * The failed step "Report a bug" writes about, or null when there is none to report: a run that passed on
 * its known fault has no new bug (the fault is the bug, already known); a run that failed reports the
 * first step that failed without a known fault.
 */
export declare function bugStepOf<T extends Step>(status: string, results: T[], knownFault: RunKnownFault | null | undefined): T | null;
export declare const KNOWN_FAULT_WHY = "It passed because the only steps that failed have a known issue. It turns red on the day they pass.";
export declare const KNOWN_FAULT_MAY_PASS_WHY = "It passed because the only steps that failed have a known issue. A pass is fine too, as the code this test came from says: it stays green on the day they pass.";
export declare function knownFaultWhy(run: {
    known_fault?: unknown;
} | null | undefined): string;
export {};
