// A mark of what a test does, for a run in a person's own browser: the recorder starts a test it knows
// without asking, but not after somebody changed its steps (replay/knownTests.js there). Keyed, so that
// nothing of a step can be guessed from it.
import { createHmac } from 'node:crypto';

const PARTS = ['action_type', 'url', 'input_type', 'value', 'typed', 'code', 'extra_headers', 'frame_chain', 'click_point', 'only_if_shown', 'turned_off', 'first_selector_only', 'by_kind', 'typed_over', ...[1, 2, 3, 4, 5, 6, 7].map(i => `locator_value_${i}`)];

export function stepsVersion(actions, key = process.env.AUTH_JWT_SECRET || '') {
  const steps = (actions || []).map(a => PARTS.map(p => a[p] ?? null));
  return createHmac('sha256', `steps:${key}`).update(JSON.stringify(steps)).digest('base64url').slice(0, 22);
}
