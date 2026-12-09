// Words of a step's menu on the test page that the guide repeats (review 2026-12-07, N10 and N11). Pure; imports nothing.

/** Always in a step's menu, not only after the step has failed once: opens the field that asks what the known issue is. */
export const MARK_MENU_LABEL = 'Mark as a known issue…';
/** On a check that follows another check: the two become one step that passes when either is true. */
export const EITHER_MENU_LABEL = 'Pass if either this check or the one before it holds…';
/** The question that follows, with the two steps' numbers. */
export const eitherTitle = (before: number, own: number): string => `Combine step ${before} and step ${own} into one check that passes when either is true?`;
export const EITHER_CONFIRM = 'Combine the two checks';
