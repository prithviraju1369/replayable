import { fetchFigmaNodeProperties } from '../services/figmaService.js';
import { compareProperties } from '../services/comparisonService.js';
import { findElement } from './selfHealingLocator.js';
import { readElementStyles } from './pageStyles.js';
import { spacingTextMismatch } from './spacingChecker.js';

// A design check locates its element the way a click does: over the recorded chain
// (`elementSelectors`, by consensus, waiting for it to appear), or by polling for the
// single `elementSelector` of a check recorded before chains were kept. A bare
// document.querySelector, once, failed the check on any page still rendering and could
// read the styles of a hidden lookalike. The extension's replay does the same
// (replay/stepExecutor.js visualCheck).
const VISUAL_TIMEOUT_MS = 15000;

export function visualSelectors(vcd) {
  const chain = Array.isArray(vcd?.elementSelectors) ? vcd.elementSelectors.filter(Boolean) : [];
  return chain.length ? chain : [vcd?.elementSelector].filter(Boolean);
}

const failure = (property, expected, actual, extra = {}) => ({ matchScore: 0, mismatches: [{ property, expected, actual }], propertiesCompared: [], passed: false, ...extra });

export async function checkVisual(page, action, figmaConfig, { timeoutMs = VISUAL_TIMEOUT_MS, fetchFigma = fetchFigmaNodeProperties } = {}) {
  const vcd = action.visual_check_data;
  const selectors = visualSelectors(vcd);
  if (!vcd || !vcd.figmaNodeId || !selectors.length) return failure('mapping', 'visual check data', 'missing');

  // The token is the project's, sent with the job (figmaConfig). A token inside a step
  // (old "Add visual check" data) is never used. The FILE is the project's too: the token
  // can usually open every file of the person who made it, so a check that could name any
  // file would let whoever writes a step read designs the project was never given.
  const token = figmaConfig?.token;
  const fileKey = figmaConfig?.fileKey;
  if (!token || !fileKey) return failure('config', 'Figma config', 'missing');
  if (vcd.figmaFileKey && vcd.figmaFileKey !== fileKey) {
    return failure('config', "the project's Figma file", 'this check points at a different Figma file. Set that file on the project (Projects, Figma), or pick the design again.');
  }

  const figmaStyles = await fetchFigma(token, fileKey, vcd.figmaNodeId);

  const pseudo = Object.fromEntries(selectors.slice(0, 7).map((sel, i) => [`locator_value_${i + 1}`, sel]));
  let found;
  try {
    found = await findElement(page, pseudo, { timeoutMs });
  } catch (err) {
    if (!/^(?:Element not found|Not found on the page)/.test(err.message)) throw err;
    return failure('element', selectors[0], 'not found', { locatorLog: err.locatorLog ?? null });
  }
  const target = found.handle || found.locator;
  const identity = { selectorUsed: found.selectorUsed, locatorLog: found.locatorLog };

  // Same identity check as a spacing check: the recorder stored a sample of the element's
  // text, and a selector that now lands on a different element must not be compared.
  if (vcd.elementText) {
    const text = await target.evaluate(el => el.innerText ?? el.textContent ?? '').catch(() => '');
    const mismatch = spacingTextMismatch(vcd.elementText, text);
    if (mismatch) {
      return failure('element', `text "${mismatch.expected}"`, `a different element with text "${mismatch.actual}"`, {
        ...identity, errorMessage: `The design check found something other than what was recorded: it read “${mismatch.expected}” then and reads “${mismatch.actual}” now`,
      });
    }
  }

  const webStyles = await target.evaluate(readElementStyles);
  if (!webStyles) return failure('element', selectors[0], 'not found', identity);

  // `compareGroups`: the person's choice of what this check compares (absent = everything).
  return { ...compareProperties(figmaStyles, webStyles, { groups: vcd.compareGroups }), ...identity };
}
