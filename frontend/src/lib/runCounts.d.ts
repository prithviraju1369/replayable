type StepLike = {
    action_type?: string | null;
    value?: unknown;
};
type ResultLike = StepLike & {
    status?: string | null;
    visual_comparison?: unknown;
};
/** Is this step a check (see the rule above)? */
export declare function isCheckStep(s: StepLike | null | undefined): boolean;
export interface StepCounts {
    steps: number;
    actions: number;
    checks: number;
}
export interface RunCounts extends StepCounts {
    checksPassed: number;
    checksFailed: number;
    checksWarned: number;
    checksNotRun: number;
    turnedOff?: number;
    /** how many of the turned-off steps are checks */
    checksTurnedOff?: number;
}
/** Is this result of a step that is turned off on the test (left out of the run; the engine's turnedOff.js)? */
export declare function isTurnedOff(r: ResultLike | null | undefined): boolean;
/** The steps of a test (or of a run), counted. */
export declare function countSteps(steps: StepLike[] | null | undefined): StepCounts;
/** The results of a run, counted: how its checks did. A check that only warns counts as warned, one that was left out as not run. */
export declare function countRun(results: ResultLike[] | null | undefined): RunCounts;
/** "8 steps (6 actions, 2 checks)" */
export declare function stepsLine(c: StepCounts): string;
/** "checks: 2 passed" · "checks: 1 passed, 1 failed" · "no checks" */
export declare function checksLine(c: Pick<RunCounts, 'checks' | 'checksPassed' | 'checksFailed'> & Partial<Pick<RunCounts, 'checksWarned' | 'checksNotRun' | 'turnedOff'>>): string;
/** "8 steps (6 actions, 2 checks) · checks: 2 passed" */
export declare const countsLine: (c: RunCounts) => string;
/** The counts a list of runs carries from the server (`check_count`…), or null for an answer without them. */
export declare function countsOfRun(run: {
    result_count?: number | null;
    check_count?: number | null;
    check_passed_count?: number | null;
    check_failed_count?: number | null;
    check_warned_count?: number | null;
} | null | undefined): Pick<RunCounts, 'checks' | 'checksPassed' | 'checksFailed' | 'checksWarned'> | null;
/** Said once where a report explains its figures. */
export declare const COUNT_RULE = "A check is a step that looks at the page and decides. A check with several rules counts as one check; its rules are shown inside the step. Every other step is an action.";
export {};
/** "5 of 5 that ran (1 turned off)" · "5 of 6": how many of a run's checks passed, of those that ran. */
export declare function checksPassedWords(c: Pick<RunCounts, 'checks' | 'checksPassed' | 'checksTurnedOff'>): string;
