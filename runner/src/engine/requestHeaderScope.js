// A run's own request headers go to the site under test, and to nothing else.
//
// The headers: what a project keeps from its recordings (a header the recording browser
// added by itself), an environment's HEADER_* variables (typically the token a site's
// security team issued to let test traffic past its bot manager), and the basic-auth
// header sent ahead of a challenge.
//
// They used to be the browser context's `extraHTTPHeaders`: on EVERY request, to every
// domain a page talks to. Two things were wrong with that.
//   1. A header the browser itself adds makes each request to ANOTHER domain a "non-simple"
//      one: the browser first asks that domain whether the header is allowed (the CORS
//      preflight), the domain says no, and the request fails. Seen on a real
//      site: a header kept from a recording went with every request of a hotel
//      site's test; all 17 fonts (on its font host) and the calls to five other
//      domains failed, the page never finished loading, step 1 timed out after 30 s and
//      every later step failed on the page that was thrown away. Reproduced with one font
//      file: 200 without the header, "blocked by CORS policy: response to preflight
//      request" with it. Cloud runs never showed it, because the egress guard routes every
//      request there, and Playwright answers preflights itself while a route is active.
//   2. The token of one site was sent to every advertising and analytics domain its pages load.
//
// Now the headers are added on the way out (a route), where no preflight is asked for
// them, and only for requests to the SITES of the test: the registrable domain of each
// address its steps are on (a test on www.example.com covers api.example.com and
// cdn.example.com, never example-cdn.net). A header the request already carries is left
// as the page set it.
//
// Not covered: a BrowserStack session keeps the old way (a route there would send every
// request around the world and back; testExecutor.js), and a request a service worker
// makes by itself does not pass a route.
import { getDomain } from 'tldts';

// The site a host belongs to: its registrable domain ("www.example.co.uk" → "example.co.uk";
// each "name.github.io" is its own). A host that has none (an IP address, "localhost", a
// name without a dot) is its own site.
export function siteOf(hostname) {
  const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return null;
  let domain = null;
  try { domain = getDomain(host, { allowPrivateDomains: true }); } catch { domain = null; }
  return domain || host;
}

const hostOf = (url) => { try { const u = new URL(String(url)); return /^https?:$/.test(u.protocol) ? u.hostname : null; } catch { return null; } };

// The sites of a test: of every address its steps are on (variables already filled in).
export function sitesOfActions(actions = []) {
  const sites = new Set();
  for (const a of actions || []) {
    const host = hostOf(a?.url);
    const site = host && siteOf(host);
    if (site) sites.add(site);
  }
  return sites;
}

// What a run adds: its request headers, and the basic-auth header ahead of a challenge.
export function runHeaders({ requestHeaders = null, basicAuth = null } = {}) {
  const headers = {};
  if (requestHeaders && typeof requestHeaders === 'object') {
    for (const [name, value] of Object.entries(requestHeaders)) if (name && typeof value === 'string' && value) headers[name] = value;
  }
  if (basicAuth?.username && basicAuth?.password) {
    headers.Authorization = `Basic ${Buffer.from(`${basicAuth.username}:${basicAuth.password}`).toString('base64')}`;
  }
  return headers;
}

// The headers of one request with the run's own added, or null when nothing is to be
// added (another site, or the request carries them all already). `own` is the request's
// headers as Playwright gives them (names in lower case).
export function headersForRequest(url, own = {}, { headers = {}, sites = new Set() } = {}) {
  const host = hostOf(url);
  if (!host || !sites.has(siteOf(host))) return null;
  const has = new Set(Object.keys(own || {}).map(n => n.toLowerCase()));
  const add = Object.entries(headers).filter(([name]) => !has.has(name.toLowerCase()));
  if (!add.length) return null;
  return { ...own, ...Object.fromEntries(add) };
}

// Every request of every page of the context passes here. `fallback`, not `continue`: a
// route registered before this one (the cloud's egress guard) still sees the request.
// Attach it AFTER such a route, because the last one registered runs first.
// → true when a route was put on the context.
export async function attachRunHeaders(context, { headers = {}, sites = new Set() } = {}) {
  if (!Object.keys(headers).length || !sites.size) return false;
  await context.route('**/*', async (route) => {
    let next = null;
    try { next = headersForRequest(route.request().url(), route.request().headers(), { headers, sites }); } catch { next = null; }
    await (next ? route.fallback({ headers: next }) : route.fallback()).catch(() => {});
  });
  return true;
}
