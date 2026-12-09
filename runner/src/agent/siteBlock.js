// Does the site refuse, or hide its page from, the agent's browser? Two signs, both read
// from the page and neither specific to one site:
//  - a bot-protection notice (Akamai, Cloudflare, PerimeterX, Imperva, DataDome): the same
//    recognition the replay engine uses (engine/blockDetection.js);
//  - a cover: the page has content, but nearly everything a person would see below the top
//    is one positioned element holding no words (seen on a hotel site that shows our cloud
//    browser its header and a dotted layer over the rest).
// The honest ways forward are the site's own (allow the address, or a bypass header) or a
// run on the person's own connection; nothing here tries to get past it.
import { probeBlockPage } from '../engine/blockDetection.js';

// In the page: the share of sample points (lower 3/4 of the window) that land on one
// element with no words of its own, positioned over the page, covering most of the window.
export function coverProbe() {
  const W = window.innerWidth, H = window.innerHeight;
  if (!W || !H) return null;
  const hits = new Map(); let total = 0;
  for (const fy of [0.3, 0.45, 0.6, 0.75, 0.9]) for (const fx of [0.15, 0.35, 0.5, 0.65, 0.85]) {
    const el = document.elementFromPoint(W * fx, H * fy); total++;
    if (el && el !== document.body && el !== document.documentElement) hits.set(el, (hits.get(el) || 0) + 1);
  }
  let top = null, n = 0;
  for (const [el, c] of hits) if (c > n) { top = el; n = c; }
  if (!top || n / total < 0.8) return null;
  const r = top.getBoundingClientRect();
  if ((r.width * r.height) / (W * H) < 0.6) return null;
  if ((top.innerText || '').replace(/\s+/g, '').length > 4) return null;      // a real page, a dialog with words
  if (top.querySelector('a[href], button, input, select, textarea, [role=button]')) return null;
  let positioned = false;
  for (let n2 = top; n2 && n2 !== document.body; n2 = n2.parentElement) { const p = getComputedStyle(n2).position; if (p === 'fixed' || p === 'absolute' || p === 'sticky') { positioned = true; break; } }
  if (!positioned) return null;
  if ((document.body.innerText || '').replace(/\s+/g, ' ').trim().length < 300) return null;  // a page with nothing behind it is just empty
  return { covered: true, share: Math.round((n / total) * 100) };
}

export async function checkSiteBlock(page) {
  if (!page) return null;
  const hit = await probeBlockPage(page, { settle: true }).catch(() => null);
  if (hit) return { kind: 'refused', vendor: hit.vendor || 'bot protection', reference: hit.reference || null };
  const cover = await page.evaluate(coverProbe).catch(() => null);
  return cover ? { kind: 'covered', vendor: null, reference: null } : null;
}

export function siteBlockMessage(block, { remote }) {
  const where = remote ? 'our cloud browser' : 'the browser on this computer';
  const what = block.kind === 'refused'
    ? `The site refused ${where}: ${block.vendor}${block.reference ? ` (reference ${block.reference})` : ''}.`
    : `The site is showing ${where} a cover instead of its page, which is what bot protection does with an automated browser.`;
  const ways = remote
    ? "The site's security team can let these runs in by allowing Replayable's cloud address (shown here, with a message to send them) or by giving you a bypass header for Environments. Or run this from the desktop app, on your own connection."
    : "The site's security team can let these runs in by allowing the address this computer uses, or by giving you a bypass header for Environments. Or record it in your own Chrome with the Replayable Recorder.";
  return `${what} ${ways} You can also continue: the agent may still manage parts of the page.`;
}
