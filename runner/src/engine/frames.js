// Steps recorded inside an iframe. Such a step carries `frame_chain`: the frames from the
// top page down to the one holding the element, each hop
//   { selectors: [...], url, name }
// where `selectors` find the <iframe> element in its parent document (the same kind of
// chain a click gets) and `url` is the frame's address when it was recorded.
//
// One rule in both replay engines (the extension's BrowserRunner.resolveFrameTarget is the
// other copy):
//  1. the hop's selectors are resolved in the parent document like any element, with the
//     same vote and the same heal grace (selfHealingLocator.findElement);
//  2. only when they have found no frame for FRAME_URL_GRACE_MS is the recorded address
//     used: the one child frame at exactly that address, else the one child frame with
//     the same origin and path. Two candidates are not an answer;
//  3. this repeats until the step timeout, then the step fails with a sentence that says
//     which frame was not found. A step is never run on the page instead.
// Same-origin and cross-origin frames are the same here: Playwright reaches both.
import { findElement, HEAL_GRACE_MS } from './selfHealingLocator.js';

export const FRAME_TIMEOUT_MS = 15000;
export const FRAME_URL_GRACE_MS = HEAL_GRACE_MS;
const POLL_MS = 200;

// The step's frame chain, or null for a step on the page itself (every step recorded
// before frames were, and most steps since).
export function frameChainOf(action) {
  let chain = action?.frame_chain ?? null;
  if (typeof chain === 'string') { try { chain = JSON.parse(chain); } catch { return null; } }
  if (!Array.isArray(chain) || chain.length === 0) return null;
  return chain.filter(h => h && typeof h === 'object').map(h => ({
    selectors: (Array.isArray(h.selectors) ? h.selectors : []).filter(s => typeof s === 'string' && s.trim()).slice(0, 7),
    url: typeof h.url === 'string' && h.url ? h.url : null,
    name: typeof h.name === 'string' && h.name ? h.name : null,
  }));
}

// ── shared with the extension (src/replay/frameMatch.js keeps the same two functions) ──
// How well a frame's present address matches the recorded one: 2 = the same address
// (fragment ignored), 1 = same origin and path (the query differs: a session id, a
// cache-buster), 0 = another document.
export function frameUrlMatch(recorded, actual) {
  if (!recorded || !actual) return 0;
  const strip = (u) => String(u).split('#')[0];
  if (strip(recorded) === strip(actual)) return 2;
  try {
    const a = new URL(recorded), b = new URL(actual);
    return a.origin === b.origin && a.pathname === b.pathname ? 1 : 0;
  } catch { return 0; }
}
// The index of the one candidate address that matches, exact matches first; -1 when none
// or several do.
export function pickFrameByUrl(recorded, candidates) {
  for (const level of [2, 1]) {
    const hits = [];
    candidates.forEach((url, i) => { if (frameUrlMatch(recorded, url) >= level) hits.push(i); });
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) return -1;
  }
  return -1;
}
export function describeHop(hop, index, total) {
  const what = hop.name ? `"${hop.name}"` : hop.url ? hop.url.slice(0, 120) : (hop.selectors[0] || 'frame');
  return total > 1 ? `frame ${index + 1} of ${total} (${what})` : `the frame ${what}`;
}
export function frameNotFoundMessage(hop, index, total, timeoutMs) {
  return `This step was recorded inside a frame, and ${describeHop(hop, index, total)} was not found on the page within ${timeoutMs}ms`;
}
// ── end shared ──

const hopAction = (hop) => Object.fromEntries(hop.selectors.map((s, i) => [`locator_value_${i + 1}`, s]));

async function frameOfElement(found) {
  try {
    const handle = found.handle || await found.locator.elementHandle({ timeout: 1000 });
    return handle ? await handle.contentFrame() : null;
  } catch { return null; }
}

// Resolves the chain to a Playwright Frame. `page` is the page the step runs on.
// Resolves to { frame, hops: [{ via: 'selector' | 'url', selectorUsed, url }] }.
export async function resolveFrame(page, chain, { timeoutMs = FRAME_TIMEOUT_MS, urlGraceMs = FRAME_URL_GRACE_MS } = {}) {
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;
  let scope = page.mainFrame();
  const hops = [];
  for (let i = 0; i < chain.length; i++) {
    const hop = chain[i];
    const hopStart = Date.now();
    let next = null;
    for (;;) {
      const remaining = deadline - Date.now();
      if (hop.selectors.length && remaining > 0) {
        const found = await findElement(scope, hopAction(hop), { timeoutMs: Math.max(POLL_MS, Math.min(remaining, urlGraceMs)) }).catch(() => null);
        if (found) {
          const frame = await frameOfElement(found);
          if (frame) { next = { frame, via: 'selector', selectorUsed: found.selectorUsed }; break; }
        }
      }
      // The selectors have had their time (or there are none): the recorded address.
      if (hop.url && (!hop.selectors.length || Date.now() - hopStart >= urlGraceMs)) {
        let children = [];
        try { children = scope.childFrames(); } catch { children = []; }
        const k = pickFrameByUrl(hop.url, children.map(f => { try { return f.url(); } catch { return ''; } }));
        if (k >= 0) { next = { frame: children[k], via: 'url', selectorUsed: null }; break; }
      }
      if (Date.now() >= deadline) break;
      await new Promise(r => setTimeout(r, POLL_MS));
    }
    if (!next) throw new Error(frameNotFoundMessage(hop, i, chain.length, timeoutMs));
    scope = next.frame;
    hops.push({ via: next.via, selectorUsed: next.selectorUsed, url: (() => { try { return scope.url(); } catch { return null; } })() });
  }
  // The frame's own document may still be loading; the step's lookup waits for the element.
  await scope.waitForLoadState('domcontentloaded', { timeout: Math.max(500, Math.min(5000, deadline - Date.now())) }).catch(() => {});
  return { frame: scope, hops };
}

// What a handler is given instead of the page for a step inside a frame: everything that
// looks into a document (evaluate, locator, getByText, waitForTimeout, url) is the
// frame's; what belongs to the page (keyboard, mouse, context) stays the page's. Handlers
// are written against `page` and need no knowledge of frames.
export function frameScope(page, frame) {
  return new Proxy(frame, {
    get(target, prop) {
      const owner = prop in target ? target : page;
      const value = owner[prop];
      return typeof value === 'function' ? value.bind(owner) : value;
    },
  });
}

// The scope a step's handler runs in: the page, or the frame the step was recorded in.
// Resolves to { scope, frames } where `frames` (null on the page) says how each frame was
// found, for the step's locator log.
export async function scopeForStep(page, action, options = {}) {
  const chain = frameChainOf(action);
  if (!chain) return { scope: page, frames: null };
  const { frame, hops } = await resolveFrame(page, chain, options);
  return { scope: frameScope(page, frame), frames: hops };
}
