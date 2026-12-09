// A tiny localhost endpoint the Chrome extension uses to open a dashboard page inside this
// app instead of a browser tab: GET /health says the app is running, GET /open?path=…
// focuses the window and navigates it. Bound to 127.0.0.1 only; /open is POST only (Chrome
// attaches an extension's Origin header to POST, not GET), accepts dashboard paths only
// (never a full URL) and only from a Chrome extension origin, so a web page cannot drive
// the app. Plain node:http so it is testable without Electron.
import http from 'http';

export const DEFAULT_OPEN_PORT = 4712;

// A path inside the dashboard: starts with one slash, no scheme, no protocol-relative
// `//host`, no control characters or back-paths.
export function isSafePath(p) {
  if (typeof p !== 'string' || p.length > 2000) return false;
  if (!p.startsWith('/') || p.startsWith('//') || p.startsWith('/\\')) return false;
  if (/[\u0000-\u001f\s]/.test(p) || p.includes('..')) return false;
  return true;
}

// Only the extension's service worker may navigate the app. Its fetches carry a
// chrome-extension:// origin; a page's fetch carries http(s) and is refused.
export function isTrustedOrigin(origin) {
  return typeof origin === 'string' && /^chrome-extension:\/\/[a-p]{32}$/.test(origin);
}

export function createOpenServer({ port = DEFAULT_OPEN_PORT, version = '0.0.0', dashboardUrl, onOpen, log = () => {} } = {}) {
  const server = http.createServer((req, res) => {
    const origin = req.headers.origin;
    const cors = (allowed) => {
      if (allowed && origin) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
      res.setHeader('Cache-Control', 'no-store');
    };
    const json = (code, body, allowed = true) => { cors(allowed); res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    let url;
    try { url = new URL(req.url, 'http://127.0.0.1'); } catch { return json(400, { ok: false, error: 'Bad request' }); }
    if (req.method === 'OPTIONS') { cors(isTrustedOrigin(origin)); res.writeHead(204); return res.end(); }
    if (url.pathname === '/health' && req.method === 'GET') {
      return json(200, { ok: true, app: 'Replayable', version, dashboardUrl: typeof dashboardUrl === 'function' ? dashboardUrl() : dashboardUrl });
    }
    if (url.pathname === '/open' && req.method === 'POST') {
      if (!isTrustedOrigin(origin)) return json(403, { ok: false, error: 'Only the Replayable extension may open pages here' }, false);
      const p = url.searchParams.get('path');
      if (!isSafePath(p)) return json(400, { ok: false, error: 'path must be a dashboard path such as /sessions/<id>' });
      try { Promise.resolve(onOpen?.(p)).catch((err) => log(`open failed: ${err.message}`)); } catch (err) { log(`open failed: ${err.message}`); }
      return json(200, { ok: true, path: p });
    }
    json(404, { ok: false, error: 'Not found' });
  });
  server.on('error', (err) => log(`open server error: ${err.message}`));
  return {
    server,
    start: () => new Promise((resolve) => { server.listen(port, '127.0.0.1', () => { log(`open endpoint on http://127.0.0.1:${port}`); resolve(server.address().port); }); server.once('error', () => resolve(null)); }),
    stop: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
