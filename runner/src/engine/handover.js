// What one run hands to the next (helpers and batch order, part 2, owner 2026-12-12): the
// values it remembered (`remember` steps) and the site's sign-in state, its cookies and the
// values it stored in the browser (localStorage), so that a test that runs after a "Sign in"
// helper starts signed in and can use {{ORDER_ID}}. Only what belongs to the tested sites is
// kept, both when it is taken and when it is given: never another site's cookies.
// The backend keeps it encrypted, for the next run only (services/handoverService.js).
import { siteOf } from './requestHeaderScope.js';

export const HANDOVER_LIMITS = { values: 100, valueChars: 10_000, cookies: 300, origins: 20, itemsPerOrigin: 300, bytes: 1_000_000 };

const cookieSite = (c) => siteOf(String(c?.domain || '').replace(/^\./, ''));
const originSite = (o) => { try { const u = new URL(String(o?.origin)); return /^https?:$/.test(u.protocol) ? siteOf(u.hostname) : null; } catch { return null; } };

/** A browser's state (Playwright's storageState) cut down to the sites given (a Set of siteOf names). */
export function stateForSites(state, sites) {
  const mine = (site) => !!site && sites.has(site);
  const cookies = (Array.isArray(state?.cookies) ? state.cookies : []).filter(c => c && typeof c.name === 'string' && mine(cookieSite(c))).slice(0, HANDOVER_LIMITS.cookies);
  const origins = (Array.isArray(state?.origins) ? state.origins : []).filter(o => mine(originSite(o)))
    .map(o => ({ origin: String(o.origin), localStorage: (Array.isArray(o.localStorage) ? o.localStorage : []).filter(i => i && typeof i.name === 'string' && typeof i.value === 'string').slice(0, HANDOVER_LIMITS.itemsPerOrigin) }))
    .slice(0, HANDOVER_LIMITS.origins);
  return { cookies, origins };
}

/** The remembered values that can be handed on: names and text, within the limits. */
export function valuesToHand(remembered) {
  const out = {};
  for (const [k, v] of Object.entries(remembered || {})) {
    if (Object.keys(out).length >= HANDOVER_LIMITS.values) break;
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(k) || v == null || typeof v === 'object') continue;
    out[k] = String(v).slice(0, HANDOVER_LIMITS.valueChars);
  }
  return out;
}

// The page a run ended on, when it is a web page of the tested sites.
function pageOf(url, sites) {
  try { const u = new URL(String(url)); return /^https?:$/.test(u.protocol) && sites.has(siteOf(u.hostname)) ? u.href.slice(0, 2048) : null; } catch { return null; }
}

/** What a run hands on at its end: also the page it ended on (`url`), which the next test opens
 * first when it does not start with "Go to" (a test recorded after a helper starts where it ended). */
export function takeHandover({ state, remembered, sites, url = null }) {
  const page = url ? pageOf(url, sites) : null;
  return { values: valuesToHand(remembered), ...stateForSites(state, sites), ...(page ? { url: page } : {}) };
}

/** What a run starts with, from what the run before it handed on: the context's storageState
 * (only the sites of this test) and the values to put into its steps. */
export function startFrom(handover, sites) {
  if (!handover || typeof handover !== 'object') return { storageState: null, values: {}, url: null };
  const state = stateForSites(handover, sites);
  return { storageState: state.cookies.length || state.origins.length ? state : null, values: valuesToHand(handover.values), url: handover.url ? pageOf(handover.url, sites) : null };
}
