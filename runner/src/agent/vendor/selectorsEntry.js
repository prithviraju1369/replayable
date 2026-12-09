// The recorder's selector code alone, for a step that came from code (engine/codeLocator.js):
// the selectors a recording would take of one element. Built into selectors_page.js (next
// to this file) by scripts/build-agent-bundle.mjs, as one function that needs nothing but
// its arguments: it is handed to the page as it is and leaves nothing behind in it.
import { generateSelectors } from '../../../../../replayable-recorder/src/selectors/SelectorGenerator.js';
import { queryDeep } from '../../../../../replayable-recorder/src/selectors/shadowQuery.js';

// `own`: a selector the code itself uses. It comes first when it names this element and no
// other; one that names several is no better than the ones below it, and is left out.
export function selectorsOf(el, options) {
  const own = options && options.own ? String(options.own) : '';
  let chain = [];
  try { chain = generateSelectors(el) || []; } catch { chain = []; }
  let first = [];
  if (own) {
    try { const found = queryDeep(own); if (found.length === 1 && found[0] === el) first = [own]; } catch { first = []; }
  }
  return { here: el.isConnected, selectors: [...first, ...chain.filter(s => !first.includes(s))].slice(0, 7) };
}
