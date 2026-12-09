import { type StepCode, type StepWordsOptions } from './stepWords.js';
/** Short sentence-case name of a step type (the badge text). */
export declare const STEP_LABELS: Record<string, string>;
export declare function stepLabel(actionType: string | null | undefined): string;
/** Step types whose badge colour follows an existing family of the design tokens. */
export declare const STEP_FAMILY_ALIAS: Record<string, string>;
/** A page load that happens even when the page is open already: 'reload' was recorded as
 *  one, 'fresh' came from code (runner actionHandlers.js LOADS_AGAIN). */
export declare const LOADS_AGAIN: Set<string>;
interface StepLike {
    action_type: string | null;
    value?: string | null;
    url?: string | null;
    code?: StepCode | null;
}
/** The files of an upload step, as its value keeps them, and whether they were dropped onto the page. */
export declare function uploadFiles(value: string | null | undefined): {
    names: string[];
    dropped: boolean;
};
/** A scroll made with "Add step → Scroll" ({ direction, amount }): what it does. `by` (written from
 *  desktop 1.1.39 on): by so many pixels from where the page stands; stored without it: to the top,
 *  which is what every engine has done with it. null for a recorded scroll ({ x, y }). */
export declare function scrollMade(value: string | null | undefined): {
    direction: 'down' | 'up';
    amount: number;
    by: boolean;
} | null;
/** The value "Add step → Scroll" and a scroll step's details save: always with `by`, so the step does
 *  what its fields say. An amount that is no number is 300 pixels. */
export declare function scrollValue(direction: 'down' | 'up', amount: string | number): string;
/**
 * One readable line for the step types whose stored `value` is not self-explanatory
 * ("Press Enter", "Tick checkbox", "Upload a.pdf (a stand-in file of that name is used)",
 * "Accept confirm dialog", "Wait for /orders/*"). null for the types the pages already
 * render from their url / locator / value.
 */
export declare function describeStep(step: StepLike): string | null;
/** The line shown next to the badge in step lists: the description when there is one,
 *  with the element it acts on, else the locator / URL / value as before. */
export declare function stepSummary(step: StepLike & {
    locator_value_1?: string | null;
}): string;
interface PlainStepLike extends StepLike {
    input_type?: string | null;
    visual_check_data?: any;
    locator_value_1?: string | null;
    locator_value_2?: string | null;
    locator_value_3?: string | null;
    locator_value_4?: string | null;
    locator_value_5?: string | null;
    locator_value_6?: string | null;
    locator_value_7?: string | null;
}
/** The element a step acts on, in words a person can match to the page: its text or label
 *  when the recording has one, else its test id or id (without the "#"). null when the
 *  recording only has the element's place in the page structure. */
export declare function plainTarget(step: PlainStepLike): string | null;
/** Whether the step names an element to find (a recorded way, or its code's): a step of the whole page has none. */
export declare function hasElement(step: {
    locator_value_1?: string | null;
    locator_value_2?: string | null;
    locator_value_3?: string | null;
    locator_value_4?: string | null;
    locator_value_5?: string | null;
    locator_value_6?: string | null;
    locator_value_7?: string | null;
    code?: {
        locator?: unknown;
    } | null;
}): boolean;
/** Which of several requests a check that came from code reads (", the 2nd time"); '' for any
 *  other, so a recorded check reads as it always did (it says it under "When and how often"). */
export declare function whichCall(spec: any): string;
/** Every rule of such a check, in words. */
export declare function networkRuleWords(spec: any): string[];
/** A step that read values and checked nothing (a selection saved without rules): it
 *  passes, and "Passed" alone would read as if something had been verified. */
export declare function nothingChecked(step: PlainStepLike & {
    status?: string | null;
}): boolean;
/** A spacing check in one sentence: "Check the space between “Remove” and “Add to cart”"; a padding
 *  check (the space inside a box around something): "Check the space around “Thank you” inside “order box”". */
export declare function spacingSentence(data: any): string;
/** The step in one plain sentence. `options.timeZone`: the time zone of the test's environment, where the
 *  page knows it (the test page): the moment of a clock step is written in it, as its picker shows it. */
export declare function plainStep(step: PlainStepLike, options?: StepWordsOptions | null): string;
export {};
