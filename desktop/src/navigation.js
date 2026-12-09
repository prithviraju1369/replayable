// Which navigations of the dashboard window stay in the app, and which pages may talk to
// the app. The window has no address bar and no back button, so a page on another site
// (a link in a report) would strand the user there: those open
// in the system browser instead. Framed content is not a
// navigation of the window.
import path from 'path';
import { fileURLToPath } from 'url';

const sameOrigin = (url, base) => { try { return new URL(String(url)).origin === new URL(String(base)).origin; } catch { return false; } };

// `appDir`: the app's own renderer directory, the only place a file: page may come from
// (the offline page). Anything that cannot be parsed does not stay.
export function staysInApp(url, dashboardUrl, { appDir = null } = {}) {
  let target;
  try { target = new URL(String(url)); } catch { return false; }
  if (target.protocol === 'about:' || target.protocol === 'devtools:') return true;
  if (target.protocol === 'file:') {
    if (!appDir) return false;
    // Windows paths are compared without regard to case (the drive letter arrives as c: or C:).
    const same = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
    try { const file = path.normalize(fileURLToPath(target)); return same(file).startsWith(same(path.normalize(appDir) + path.sep)); } catch { return false; }
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') return false; // mailto:, tel:, custom schemes
  return sameOrigin(target, dashboardUrl);
}

// The dashboard itself: the only page that gets the session token and the full bridge.
export function isDashboardPage(url, dashboardUrl) {
  try { const u = new URL(String(url)); return (u.protocol === 'http:' || u.protocol === 'https:') && sameOrigin(u, dashboardUrl); } catch { return false; }
}

// What may be handed to the operating system to open: web pages and mail, nothing else.
// file:, smb:, custom protocol handlers and the like are a known route to running code.
export function safeExternal(url) {
  try { return ['http:', 'https:', 'mailto:'].includes(new URL(String(url)).protocol); } catch { return false; }
}

// `replayable://open`: the link a web page (the dashboard, the download page) uses to bring
// the installed app to the front. It carries nothing: any path, query or other host is
// ignored by refusing the link, so a web page can show the app but never navigate it.
export const APP_LINK_SCHEME = 'replayable';
export function isOpenLink(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === `${APP_LINK_SCHEME}:` && u.host === 'open' && (u.pathname === '' || u.pathname === '/') && !u.search && !u.hash && !u.username && !u.password && !u.port;
  } catch { return false; }
}

// Windows and Linux hand a link to the app as a command-line argument (to a second copy of
// the app when one is already running), where macOS sends an event. True when the
// arguments carry the open link and nothing else that looks like one.
export function hasOpenLink(argv) {
  return Array.isArray(argv) && argv.some(a => typeof a === 'string' && isOpenLink(a));
}
