// "Start clean" for a run in a person's own browser. That browser still remembers the recording: the
// person is signed in, the cart is full. A test that signs in then finds no sign-in form and fails with
// nothing wrong. The recorder can make the browser forget the
// tested site first; this says which site that is, and whether the test needs it. The person decides.

// Sites many people are signed in to for everything else: never suggested, only offered.
const EVERYDAY = new Set(['google.com', 'youtube.com', 'microsoft.com', 'microsoftonline.com', 'live.com', 'office.com', 'apple.com', 'icloud.com', 'okta.com', 'auth0.com', 'github.com', 'facebook.com', 'linkedin.com', 'amazon.com']);
// Hosts where every customer has a name of their own: two of them are not one site.
const SHARED = /(^|\.)(vercel\.app|netlify\.app|herokuapp\.com|github\.io|gitlab\.io|pages\.dev|workers\.dev|web\.app|firebaseapp\.com|azurewebsites\.net|onrender\.com|fly\.dev|cloudfront\.net|amazonaws\.com|myshopify\.com|ngrok\.io|ngrok-free\.app|surge\.sh|replit\.app|lovable\.app)$/;

const hostOf = (url) => { try { const u = new URL(String(url)); return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname.toLowerCase() : null; } catch { return null; } };

/** The part of a host its cookies are shared under: "acme.com" of "shop.acme.com", "acme.co.uk" of "www.acme.co.uk". */
export function siteOf(host) {
  const h = String(host || '').toLowerCase();
  if (!h || /^[\d.]+$/.test(h) || h.includes(':') || SHARED.test(h)) return h;
  const parts = h.split('.');
  const two = parts.length > 2 && parts.at(-1).length === 2 && /^(com?|org|net|gov|edu|ac)$/.test(parts.at(-2));
  return parts.slice(two ? -3 : -2).join('.');
}

/** `steps` in their order, `sites` the origins the run opens.
 * → { host, site, origins, advised } or null when the test opens no web page.
 *   host: the address as a person knows it; site: what its cookies are shared under */
export function cleanStart(steps, sites, own = null) {
  const start = (steps || []).map(s => s.url).find(hostOf);
  if (!start || (hostOf(own) && new URL(start).origin === new URL(own).origin)) return null;   // `own`: the dashboard, which must stay signed in
  const first = hostOf(start);
  const site = siteOf(first), here = (url) => siteOf(hostOf(url)) === site;
  const signsIn = (steps || []).some(s => s.input_type === 'password' && here(s.url));
  return { host: first.replace(/^www\./, ''), site, origins: (sites || []).filter(here), advised: signsIn && !EVERYDAY.has(site) };
}
