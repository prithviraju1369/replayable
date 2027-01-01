// Where the visit that makes an account came from: the site that linked to
// us, a campaign, the first page read on a site of your own and the page of the sign-up link.
// Such a site carries these in the link (came_ref, came_land, came_page and
// utm_*); a link straight to the dashboard gives its referrer. Kept in memory only, never in
// the browser's storage (the privacy policy says so), and sent once with the sign-up
// (backend lib/signupSource.js). Off when the browser asks not to be tracked.

export interface CameFrom { ref?: string; land?: string; page?: string; utm_source?: string; utm_medium?: string; utm_campaign?: string }

const KEYS = ['came_ref', 'came_land', 'came_page', 'utm_source', 'utm_medium', 'utm_campaign'];
// This dashboard's own address counts as no referrer, and so does a page on this computer.
const LOCAL = /^localhost$|^127\.0\.0\.1$/;

/** The address's parameters and the referrer → what to send, or null. */
export function readCameFrom(search: string, referrer: string, path: string, own = ''): CameFrom | null {
  const q = new URLSearchParams(search);
  const get = (k: string) => (q.get(k) || '').trim().slice(0, 120) || undefined;
  let refHost: string | undefined;
  try { const h = referrer ? new URL(referrer).hostname.toLowerCase() : ''; refHost = h && h !== own.toLowerCase() && !LOCAL.test(h) ? h : undefined; } catch { /* not an address */ }
  const fromSite = !!(get('came_ref') || get('came_land') || get('came_page'));
  const out: CameFrom = fromSite
    ? { ref: get('came_ref'), land: get('came_land'), page: get('came_page') }
    : refHost ? { ref: refHost, land: path } : {};
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign'] as const) { const v = get(k); if (v) out[k] = v; }
  for (const k of Object.keys(out) as (keyof CameFrom)[]) if (!out[k]) delete out[k];
  return Object.keys(out).length ? out : null;
}

let kept: CameFrom | null = null;

/** Once, as the dashboard opens: reads the address and takes the parameters out of it. */
export function noteCameFrom() {
  const nav = navigator as any;
  if (nav.doNotTrack === '1' || (window as any).doNotTrack === '1' || nav.globalPrivacyControl === true) return;
  kept = readCameFrom(window.location.search, document.referrer, window.location.pathname, window.location.hostname);
  const url = new URL(window.location.href);
  if (KEYS.some(k => url.searchParams.has(k))) {
    for (const k of KEYS) url.searchParams.delete(k);
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }
}

/** What goes with the sign-up request. */
export const cameFrom = (): CameFrom | undefined => kept || undefined;
