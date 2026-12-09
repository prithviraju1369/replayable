// Environment variables named HEADER_<NAME> become HTTP request headers that the runner
// sends with every request of a run (e.g. a bot-manager bypass header agreed with the
// site's security team). Underscores in the name become hyphens:
//   HEADER_X_QA_BYPASS = abc123   →   X-QA-BYPASS: abc123
// Mark them secret so the value is stored encrypted and never shown in the dashboard.
export const HEADER_VAR_PREFIX = 'HEADER_';

export function headersFromVariables(variables = {}) {
  const headers = {};
  for (const [key, value] of Object.entries(variables)) {
    if (!key.startsWith(HEADER_VAR_PREFIX)) continue;
    const name = key.slice(HEADER_VAR_PREFIX.length).replace(/_/g, '-').trim();
    if (!name || value == null || value === '') continue;
    headers[name] = String(value);
  }
  return headers;
}

// Validates a { name: value } map sent by the extension or the dashboard: header-name
// syntax, no credentials or hop-by-hop headers, bounded size.
const FORBIDDEN = /^(authorization|proxy-authorization|cookie|cookie2|host|content-length|connection|transfer-encoding|x-forwarded-.*|forwarded|proxy-.*)$/i;
export function sanitizeHeaders(input, { max = 20 } = {}) {
  const out = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [name, value] of Object.entries(input)) {
    if (Object.keys(out).length >= max) break;
    if (!/^[A-Za-z0-9-]{1,100}$/.test(name) || FORBIDDEN.test(name)) continue;
    if (typeof value !== 'string' || !value || value.length > 4096 || /[\r\n]/.test(value)) continue;
    out[name] = value;
  }
  return out;
}

// PROXY_URL in an environment routes the run's browser through that proxy, e.g. a US
// endpoint when the target site serves regions differently. http://user:pass@host:port
// or socks5://host:port. Credentials, if any, are passed to the browser separately.
export function proxyFromVariables(variables = {}) {
  const raw = variables.PROXY_URL;
  if (!raw || typeof raw !== 'string') return null;
  try {
    const u = new URL(raw.trim());
    if (!/^(https?|socks5?):$/.test(u.protocol)) return null;
    const server = `${u.protocol}//${u.hostname}${u.port ? `:${u.port}` : ''}`;
    const out = { server };
    if (u.username) out.username = decodeURIComponent(u.username);
    if (u.password) out.password = decodeURIComponent(u.password);
    return out;
  } catch { return null; }
}

// BROWSER_LOCALE and BROWSER_TIMEZONE in an environment set the run browser's language
// and timezone (en-US and America/New_York otherwise), so a run that leaves through a
// proxy in another region, or tests a localized site, looks like a browser from there.
// Invalid values are dropped and the run uses the defaults.
export function browserSettingsFromVariables(variables = {}) {
  const out = {};
  const locale = typeof variables.BROWSER_LOCALE === 'string' ? variables.BROWSER_LOCALE.trim() : '';
  if (/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(locale)) {
    try { out.locale = Intl.getCanonicalLocales(locale)[0]; } catch { /* not a locale */ }
  }
  const tz = typeof variables.BROWSER_TIMEZONE === 'string' ? variables.BROWSER_TIMEZONE.trim() : '';
  if (tz && tz.length <= 64) {
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); out.timezoneId = tz; } catch { /* not a timezone */ }
  }
  // BROWSER_LOCATION: where the run's browser says it is, "latitude, longitude" in decimal
  // degrees ("12.9716, 77.5946"). BROWSER_ALLOW: what the site may do without asking, a
  // list of location, notifications, clipboard, camera, microphone. A run's browser has
  // no location and allows none of them otherwise. A location is of no use to a site that
  // may not read it, so setting one allows it.
  const geolocation = locationOf(variables.BROWSER_LOCATION);
  const allow = allowOf(variables.BROWSER_ALLOW);
  if (geolocation) { out.geolocation = geolocation; if (!allow.includes('location')) allow.unshift('location'); }
  if (allow.length) out.allow = allow;
  return Object.keys(out).length ? out : null;
}

// "12.9716, 77.5946" (also with a space or a semicolon between, and N/S/E/W letters left
// out) → { latitude, longitude }, or null for what is not a place on the globe.
export function locationOf(raw) {
  if (typeof raw !== 'string') return null;
  const m = raw.trim().match(/^(-?\d{1,2}(?:\.\d{1,8})?)\s*[,; ]\s*(-?\d{1,3}(?:\.\d{1,8})?)$/);
  if (!m) return null;
  const latitude = Number(m[1]), longitude = Number(m[2]);
  if (!(latitude >= -90 && latitude <= 90) || !(longitude >= -180 && longitude <= 180)) return null;
  return { latitude, longitude };
}
// What a site may be allowed, in the order written here; anything else in the list is dropped.
export const ALLOWABLE = ['location', 'notifications', 'clipboard', 'camera', 'microphone'];
export function allowOf(raw) {
  if (typeof raw !== 'string') return [];
  const asked = new Set(raw.toLowerCase().split(/[\s,;]+/).map(w => (w === 'geolocation' ? 'location' : w === 'notification' ? 'notifications' : w === 'mic' ? 'microphone' : w)).filter(Boolean));
  return ALLOWABLE.filter(a => asked.has(a));
}

// Headers the extension captured while recording, shaped { host: { name: value } }. Only
// hosts the session actually recorded on count (a header seen on some other site opened
// mid-recording must not be sent to this one); a flat `requestHeaders` map is accepted
// for older extensions. `actions` are the session's rows (url column).
export function capturedHeadersForSession(body, actions = []) {
  if (!body || typeof body !== 'object') return {};
  const hosts = new Set();
  for (const a of actions) { try { hosts.add(new URL(a.url).hostname.toLowerCase()); } catch { /* no url */ } }
  const out = {};
  const byHost = body.requestHeadersByHost;
  if (byHost && typeof byHost === 'object' && !Array.isArray(byHost)) {
    for (const [host, headers] of Object.entries(byHost)) {
      if (!hosts.has(String(host).toLowerCase())) continue;
      Object.assign(out, sanitizeHeaders(headers));
    }
  }
  if (!Object.keys(out).length && body.requestHeaders) Object.assign(out, sanitizeHeaders(body.requestHeaders));
  return out;
}
