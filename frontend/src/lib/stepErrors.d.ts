/** `next`: what a person can do about it, when there is something to do (said under "What happened"). */
export interface HumanError {
    summary: string;
    detail: string;
    next?: string;
}
/** The step a message is about: what the run's result or the test's step holds (all optional). */
export interface ErrorStep {
    action_type?: string | null;
    value?: unknown;
    input_type?: string | null;
    code?: unknown;
    visual_check_data?: unknown;
    locator_value_1?: string | null;
    locator_value_2?: string | null;
    locator_value_3?: string | null;
    locator_value_4?: string | null;
    locator_value_5?: string | null;
    locator_value_6?: string | null;
    locator_value_7?: string | null;
}
/** "The button “Add to cart”", "The text “Welcome back”", "The badge “2”"; null when the step names nothing a person could look for. */
export declare function missingName(step: ErrorStep | null | undefined): string | null;
/** What to do about something that was not on the page. A check is changed; an action may need recording again. */
export declare const NOT_THERE_NEXT = "What to do: look at the screenshot. If the page has changed, press \u201CChange this step\u201D. If the way through the site has changed, record this part again (on the test\u2019s page: the step\u2019s menu, \u201CRecord steps after this\u201D).";
export declare const TEXT_NOT_THERE_NEXT = "What to do: look at the screenshot to see what the page said. If the wording has changed, press \u201CChange this step\u201D and write the new words.";
export declare function elementStateError(text: string): string | null;
/** The rule that did not hold, and what was there: " In the answer, “status” should be “paid”, but it was “failed”." */
export declare function missWords(r: {
    field?: string;
    op?: string;
    expected?: unknown;
    actual?: unknown;
    path?: string | null;
    name?: string | null;
}): string;
export declare function humanizeStepError(raw: string | null | undefined, of?: ErrorStep | null): HumanError | null;
