// Whose server a request of a run went to.
//
// A page of a real site asks dozens of other companies' services for things that only
// watch or advertise: analytics, ad and marketing pixels, session replay, error and
// performance monitoring. Those fail all the time in an automated browser (the service
// refuses it, or the site's own tag is broken) and change nothing on the page. A failed
// one must never be shown to a person, or told to a model, as the reason a step failed.
// Seen on production, 2026-11-24: a click on a button the page kept disabled was explained
// by a dropped ad pixel on the run page and by four refused marketing calls in the AI
// summary ("Environment or network"), while every request to the site itself was answered.
//
//   partyOf(url, sites) → 'site'     the tested site itself (the same site as a page the test opened)
//                         'tracker'  a service known to only watch or advertise (the list below)
//                         'other'    anything else: a CDN, a sign-in or payment provider, an API
//                                    on another domain, a tracker this list does not know
//
// 'other' may matter, so it is never hidden: it is named as another company's service.
// The list cannot be complete and does not try to be: it holds services that never decide
// what a page shows. Services that can (consent banners, A/B tests and feature flags,
// personalisation, chat, reviews, sign-in SDKs, forms) are deliberately not on it.
//
// Used by the AI summary's evidence and the assistant's list of network problems
// (lib/runAi.js). The run page needs only the first of the three: its own small `siteOf`
// is in frontend/src/lib/networkLog.ts and must agree with the one here.

const TWO_LEVEL_SUFFIX = /\.(?:co|com|org|net|gov|edu|ac)\.[a-z]{2}$/;

/** The host of an address, or of a bare host; '' when there is none. */
export function hostOf(urlOrHost) {
  const s = String(urlOrHost || '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('://')) { try { return new URL(s).hostname.replace(/\.$/, ''); } catch { return ''; } }
  return s.replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/\.$/, '');
}

/** The site a host belongs to: shop.example.com and api.example.com are both example.com. */
export function siteOf(urlOrHost) {
  const h = hostOf(urlOrHost);
  if (!h || /^[\d.]+$/.test(h) || h.includes(':')) return h;      // an IP address is its own site
  const parts = h.split('.');
  if (parts.length <= 2) return h;
  return parts.slice(TWO_LEVEL_SUFFIX.test(h) ? -3 : -2).join('.');
}

// Sites that only watch or advertise, by the site a host belongs to.
const TRACKER_SITES = new Set([
  // analytics and tag managers
  'google-analytics.com', 'googletagmanager.com', 'googletagservices.com', 'googlesyndication.com', 'googleadservices.com',
  'doubleclick.net', '2mdn.net', 'app-measurement.com', 'segment.io', 'segment.com', 'amplitude.com', 'mixpanel.com', 'heap.io',
  'heapanalytics.com', 'plausible.io', 'matomo.cloud', 'statcounter.com', 'chartbeat.com', 'chartbeat.net', 'parsely.com',
  'quantserve.com', 'quantcount.com', 'scorecardresearch.com', 'omtrdc.net', 'demdex.net', 'everesttech.net', '2o7.net',
  'getclicky.com', 'usefathom.com', 'simpleanalyticscdn.com', 'mparticle.com', 'tiqcdn.com', 'tealiumiq.com', 'ensighten.com',
  // session replay and heatmaps
  'clarity.ms', 'hotjar.com', 'hotjar.io', 'fullstory.com', 'mouseflow.com', 'logrocket.com', 'logrocket.io', 'lr-ingest.io',
  'lr-in.com', 'smartlook.com', 'smartlook.cloud', 'inspectlet.com', 'crazyegg.com', 'luckyorange.com', 'luckyorange.net',
  'contentsquare.net', 'contentsquare.com', 'quantummetric.com', 'decibelinsight.net', 'sessioncam.com',
  // error and performance monitoring
  'sentry.io', 'sentry-cdn.com', 'bugsnag.com', 'rollbar.com', 'newrelic.com', 'nr-data.net', 'datadoghq.com', 'datadoghq.eu',
  'browser-intake-datadoghq.com', 'browser-intake-datadoghq.eu', 'dynatrace.com', 'noibu.com', 'raygun.io', 'raygun.com',
  'trackjs.com', 'go-mpulse.net', 'eum-appdynamics.com', 'appdynamics.com', 'speedcurve.com', 'cloudflareinsights.com',
  'honeybadger.io', 'instana.io', 'pingdom.net',
  // marketing pixels
  'klaviyo.com', 'klaviyomail.com', 'hs-analytics.net', 'hs-banner.com', 'hsadspixel.net', 'hscollectedforms.net', 'marketo.net',
  'mktoresp.com', 'pardot.com', 'attn.tv', 'listrakbi.com', 'simonsignal.com', 'ads-twitter.com', 'sc-static.net', 'tiktokw.us',
  // advertising
  'adsrvr.org', 'adnxs.com', 'rubiconproject.com', 'amazon-adsystem.com', 'criteo.com', 'criteo.net', 'taboola.com',
  'outbrain.com', 'pubmatic.com', 'openx.net', 'casalemedia.com', 'bidswitch.net', 'smartadserver.com', 'adform.net', 'rlcdn.com',
  'agkn.com', 'crwdcntrl.net', 'bluekai.com', 'krxd.net', 'mathtag.com', 'moatads.com', 'doubleverify.com', 'adsafeprotected.com',
  'teads.tv', 'media.net', '33across.com', 'sharethrough.com', 'lijit.com', 'tapad.com', 'liadm.com', 'id5-sync.com', 'adroll.com',
  'yieldmo.com', '3lift.com', 'indexww.com', 'advertising.com', 'adsymptotic.com', 'zemanta.com', 'stackadapt.com', 'bidr.io',
  'simpli.fi', 'exelator.com', 'eyeota.net', 'turn.com', 'contextweb.com', 'gumgum.com', 'sonobi.com', 'spotxchange.com',
  'tremorhub.com', 'adalyser.com', 'tvsquared.com', 'tvspix.com',
  // affiliate and attribution
  'impactcdn.com', 'impactradius-event.com', 'pxf.io', 'ojrq.net', 'awin1.com', 'dwin1.com', 'shareasale.com', 'linksynergy.com',
  'dpbolvw.net', 'anrdoezrs.net', 'jdoqocy.com', 'tkqlhce.com', 'kqzyfj.com', 'emjcd.com', 'prf.hn', 'rmtag.com',
  'skimresources.com', 'viglink.com', 'appsflyer.com', 'adjust.com', 'kochava.com', 'singular.net',
]);

// The same, for companies whose other addresses do real work for a page (Google, Facebook,
// Bing, Pinterest, LinkedIn, X, Reddit, HubSpot, Shopify, Cloudflare): only these paths.
const TRACKER_ADDRESSES = [
  /^https?:\/\/(?:[a-z0-9-]+\.)*google\.(?:com|[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})\/(?:pagead|ads|ccm|gen_204|measurement|rmkt|td)(?:[/?]|$)/,
  /^https?:\/\/adservice\.google\./,
  /^https?:\/\/(?:www\.)?facebook\.com\/tr(?:[/?]|$)/,
  /^https?:\/\/connect\.facebook\.net\/[^?#]*(?:fbevents|\/signals\/)/,
  /^https?:\/\/analytics\.tiktok\.com\//,
  /^https?:\/\/ct\.pinterest\.com\//,
  /^https?:\/\/s\.pinimg\.com\/ct\//,
  /^https?:\/\/(?:bat|c)\.bing\.com\//,
  /^https?:\/\/(?:px|dc)\.ads\.linkedin\.com\//,
  /^https?:\/\/snap\.licdn\.com\//,
  /^https?:\/\/analytics\.twitter\.com\//,
  /^https?:\/\/t\.co\/i\/adsct/,
  /^https?:\/\/tr\.snapchat\.com\//,
  /^https?:\/\/(?:alb|pixel-config)\.reddit\.com\//,
  /^https?:\/\/www\.redditstatic\.com\/ads\//,
  /^https?:\/\/track\.hubspot\.com\//,
  /^https?:\/\/(?:sp\.)?analytics\.yahoo\.com\//,
  /^https?:\/\/monorail-edge\.shopifysvc\.com\//,
  /^https?:\/\/a\.nel\.cloudflare\.com\//,
];

/** A request to a service that only watches or advertises. */
export function isTracker(url) {
  const u = String(url || '').toLowerCase();
  return TRACKER_SITES.has(siteOf(u)) || TRACKER_ADDRESSES.some(re => re.test(u));
}

const asList = (sites) => (Array.isArray(sites) ? sites : sites ? [sites] : []);

/** `sites`: a page address or host of the tested site, or several. The site wins over the
 *  list, so a test of a tracker's own product sees its requests as the site's. */
export function partyOf(url, sites) {
  const mine = siteOf(url);
  if (mine && asList(sites).some(s => siteOf(s) === mine)) return 'site';
  return isTracker(url) ? 'tracker' : 'other';
}

/** The sites a run tested: every page its steps opened or acted on. Takes result rows
 *  (`url`, and `executed_url` where the server keeps it). */
export function testedSites(results) {
  const out = new Set();
  for (const r of results || []) for (const u of [r?.url, r?.executed_url]) { const s = /^https?:\/\//i.test(String(u || '')) ? siteOf(u) : ''; if (s) out.add(s); }
  return [...out];
}

// Kinds of request whose failure can change what a page shows or does. A picture, a font
// or a beacon from another company cannot stop a click.
const ACTIVE_TYPES = new Set(['document', 'script', 'stylesheet', 'xhr', 'fetch', 'eventsource', 'websocket']);

/** Could this request, having failed, be why a step failed? Every request to the tested
 *  site could; a tracker never; another company's only when it carries code or data. */
export function couldAffectPage(entry, sites) {
  const party = partyOf(entry?.url, sites);
  if (party === 'site') return true;
  if (party === 'tracker') return false;
  return ACTIVE_TYPES.has(String(entry?.type || '').toLowerCase());
}
