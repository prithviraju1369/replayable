// COPY of frontend/src/lib/pageAddress.js. Do not edit: change the original and run
// `node scripts/sync-run-page-words.mjs`.
// Was the run on another page than the one the step was recorded on? Paths only: the host may
// be the environment's, and what follows ? or # is not kept. Numbers and ids differ between
// runs (/orders/1041), and a step that goes somewhere ends where it ends.
const MOVES = new Set(['navigate', 'wait-for-url', 'switch-tab', 'close-tab', 'history', 'api-call']);
const shape = (url) => {
  try { return new URL(url.replace(/…$/, '')).pathname.replace(/\/+$/, '').toLowerCase().split('/').map(p => (/\d|•/.test(p) || p.length > 30 ? '*' : p)).join('/') || '/'; } catch { return null; }
};
export function onAnotherPage(r) {
  if (r.status !== 'failed' || !r.url || !r.page_url || MOVES.has(String(r.action_type))) return false;
  const was = shape(r.url)?.split('/'), is = shape(r.page_url)?.split('/');
  if (!was || !is) return false;
  // A part that is hidden, or differs between runs, says nothing about the page.
  return was.length !== is.length || was.some((p, i) => p !== is[i] && p !== '*' && is[i] !== '*');
}

/**
 * Whether the run page has a picture box for this step: not for one that did not look at the page and
 * has no picture ("Only if STATUS is 201" compares a remembered value), where an empty box would only
 * say that there is none.
 */
export function pictureBoxFor(r, hasPicture) {
  if (hasPicture) return true;
  return !(r.visual_comparison?.kind === 'condition' && r.visual_comparison.when === 'value');
}
