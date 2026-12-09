export interface NoteStep {
    sequence: number;
    status: string;
    action_type?: string;
    visual_comparison?: any;
    error_message?: string | null;
    known_fault?: {
        why?: string;
    } | null;
}
export declare function failureNote(results: NoteStep[], expectedSteps?: number | null): string | null;
/** "The page did not move on after step 4 (Click “Login”)"; with `signIn`: "Sign-in did not work: the page did not move on after step 4 (Click “Login”)". */
export declare const wrongPageHeadline: (beforeStep: number, sentence: string, signIn?: boolean) => string;
/** Was a saved password typed just before that step (among the four steps that did something up to it)? */
export declare function typedSavedPassword(results: {
    sequence: number;
    action_type?: string | null;
    input_type?: string | null;
    value?: string | null;
}[], upTo: number): boolean;
/** What to do, in a list or a file: "Check the saved password under “Recorded secrets”." */
export declare const SAVED_PASSWORD_NEXT: string;
/** What to do, on the run's page: the saved password when one was typed, else that step's screenshot. */
export declare const wrongPageAdvice: (beforeStep: number, savedPassword?: boolean) => string;
/** The line under such a headline: "16 of 20 steps failed after it: they ran on the wrong page." */
export declare function afterWrongPageNote(results: NoteStep[], beforeStep: number, expectedSteps?: number | null): string;
/** What the step after which the page did not move on says of itself. */
export declare const DID_NOT_MOVE_ON: string;
