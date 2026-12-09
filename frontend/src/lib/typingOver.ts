// How a fill typed key by key treats what the field already holds, as the test page says it: it
// empties the field first, or types over the text (so the field is never empty on the way).
// A recorded or edited step says "over" in its own mark (`typed_over`); a step brought over from code
// says it in the code's own words (`code.how.existing`), and every engine obeys either (runner
// actionHandlers.js handleFill). The page reads both, so its line is what a run does; the server
// takes the code's word away together with the mark (backend sessionService.js updateAction).

/** A step as the test page has it. */
export interface TypedStep { action_type?: string | null; typed?: boolean | null; typed_over?: boolean | null; code?: unknown }

const codeSaysOver = (code: unknown): boolean => {
  if (!code || typeof code !== 'object') return false;
  const how = (code as { how?: unknown }).how;
  return !!how && typeof how === 'object' && (how as { existing?: unknown }).existing === 'typedOver';
};

/** Does a run type this step's text over what the field holds? Only a fill typed key by key can. */
export function typesOver(step: TypedStep | null | undefined): boolean {
  if (!step || step.action_type !== 'fill' || step.typed !== true) return false;
  return step.typed_over === true || codeSaysOver(step.code);
}

/** The line under "Typing" in a typed fill's details. */
export const typingLine = (step: TypedStep): string => (typesOver(step) ? 'Over what the field holds' : 'Empties the field first, then types');

/** The menu line that changes it: always the other way than the step types now. */
/** The step menu's tick box (review 2026-12-06, B8: one line with a tick that shows the state, instead of two commands). */
export const TYPE_OVER_LABEL = 'Type over what the field holds (do not empty it first)';
export const typingSwitch = (step: TypedStep): string => (typesOver(step) ? 'Empty the field before typing' : "Type over the field's text (never empty it)");
