// What the run's browser says about itself: which build is launched, and the locale and
// timezone of the context. Shared by the replay engine and the agent's browser, so a test
// is recorded and replayed as the same browser.
//
// The user agent is never overridden for a desktop run: the browser states its own, which
// for headless bundled Chromium is "HeadlessChrome". A replaced string only contradicted
// the browser's other signals (the sec-ch-ua header and navigator.userAgentData kept
// saying HeadlessChrome). A site that refuses that name is reported as it is. An installed
// Chrome (RUNNER_BROWSER_CHANNEL) run headless says "HeadlessChrome" too; only a headed
// run says "Chrome".

// Installed browser builds Playwright can drive instead of its bundled Chromium.
const CHANNELS = new Set(['chrome', 'chrome-beta', 'chrome-dev', 'chrome-canary', 'msedge', 'msedge-beta', 'msedge-dev', 'msedge-canary']);

// RUNNER_BROWSER_CHANNEL=chrome launches the machine's own Google Chrome. Meant for local
// and desktop workers, where Chrome is installed; the hosted image ships only Chromium.
export function browserChannel(env = process.env) {
  const raw = String(env.RUNNER_BROWSER_CHANNEL || '').trim().toLowerCase();
  return CHANNELS.has(raw) ? raw : null;
}

export const DEFAULT_LOCALE = 'en-US';
export const DEFAULT_TIMEZONE = 'America/New_York';

export function isValidLocale(value) {
  if (typeof value !== 'string' || !/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(value)) return false;
  try { return Intl.getCanonicalLocales(value).length === 1; } catch { return false; }
}

export function isValidTimezone(value) {
  if (typeof value !== 'string' || !value || value.length > 64) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return true; } catch { return false; }
}

// Locale and timezone of the context, from the job (the environment's BROWSER_LOCALE and
// BROWSER_TIMEZONE) or the defaults. An invalid value falls back instead of failing the
// context: Playwright rejects an unknown timezone outright.
// What the run's browser is given beyond its language and time zone (the environment's
// BROWSER_LOCATION and BROWSER_ALLOW, backend lib/requestHeaders.js): where it says it is,
// and what the site may do without asking. A browser of a run has no location and allows
// nothing otherwise.
//   → { geolocation? } for the context's options, `permissions`: the names to grant one
//     by one AFTER the context exists (a browser engine that does not know a name refuses
//     the whole list when it is passed at once), `fakeMedia`: the camera or the microphone
//     is allowed, so the browser needs a stand-in device to give (Chromium only).
const PERMISSIONS_OF = {
  location: ['geolocation'],
  notifications: ['notifications'],
  clipboard: ['clipboard-read', 'clipboard-write'],
  camera: ['camera'],
  microphone: ['microphone'],
};
export const ALLOW_WORDS = { location: 'its location', notifications: 'notifications', clipboard: 'the clipboard', camera: 'the camera', microphone: 'the microphone' };
export function siteAllowances(settings) {
  const allow = Array.isArray(settings?.allow) ? settings.allow.filter(a => Object.prototype.hasOwnProperty.call(PERMISSIONS_OF, a)) : [];
  const g = settings?.geolocation;
  const valid = g && Number.isFinite(g.latitude) && Number.isFinite(g.longitude) && Math.abs(g.latitude) <= 90 && Math.abs(g.longitude) <= 180;
  return {
    ...(valid ? { geolocation: { latitude: g.latitude, longitude: g.longitude, accuracy: 20 } } : {}),
    allow,
    fakeMedia: allow.includes('camera') || allow.includes('microphone'),
  };
}
// Grants what the environment allows, one name at a time. → the allowances this browser
// could not be given (['clipboard'] on Firefox), for the note on the run.
export async function grantAllowances(context, allow = []) {
  const refused = [];
  for (const a of allow) {
    for (const name of PERMISSIONS_OF[a] || []) {
      try { await context.grantPermissions([name]); } catch { if (!refused.includes(a)) refused.push(a); }
    }
  }
  return refused;
}
// "This browser could not be given the clipboard and the camera, which the environment allows."
export function refusedAllowancesNote(refused = []) {
  if (!refused.length) return null;
  const words = refused.map(a => ALLOW_WORDS[a] || a);
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
  return `This browser could not be given ${list}, which the environment allows. Chrome can.`;
}

export function localeOptions(settings) {
  const locale = isValidLocale(settings?.locale) ? settings.locale : DEFAULT_LOCALE;
  const timezoneId = isValidTimezone(settings?.timezoneId) ? settings.timezoneId : DEFAULT_TIMEZONE;
  return { locale, timezoneId };
}
