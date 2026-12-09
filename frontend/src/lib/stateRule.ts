// A state a person chooses for a rule of "Element has…" on the test page (ElementHasEditor).
// "Is hidden" means hidden as a person sees it, so a toast faded to nothing counts as hidden
// (`seen`, read by the engine of desktop app 1.1.39: runner elementFacts.js). Any other choice,
// "is visible" too, means what it always did, so touching an old test does not hold it to the
// newer app. A rule nobody changes keeps what it has (this is called only on a change).
import type { ElementRule } from './stepWords.js';

export function withState(rule: ElementRule, name: string): ElementRule {
  const { seen: _was, ...rest } = rule;
  return name === 'hidden' ? { ...rest, name, seen: true } : { ...rest, name };
}
