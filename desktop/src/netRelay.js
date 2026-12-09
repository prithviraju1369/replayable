// A relay on this computer's own loopback address, through which the test engine and the
// browser download reach the internet.
//
// Why: both are separate Node programs, and Node's own networking uses neither the system
// proxy (PAC files, a proxy that wants the Windows sign-in) nor the certificates of the
// operating system. On a company computer whose encrypted traffic is inspected (Netskope,
// Zscaler and the like put their own root certificate into Windows or macOS), every
// connection Node opens is refused before it leaves the computer: the engine never
// registers, the test browser never downloads, and nothing arrives at the platform that
// could say why. Seen on a company's virtual desktop: the app signed in, created its key
// and read its notices, and its engine never sent one request. The app's window works
// there because Chromium's network stack uses the system's proxy and certificates, so
// the engine's requests are now made by that same stack: it calls this relay over plain
// loopback HTTP, and the relay makes the real request (`fetch` = Electron's net.fetch).
//
// Not an open proxy. It answers only on 127.0.0.1, only under a path that starts with a
// secret made at each start, and it only ever calls two places:
//   /<secret>/api/…   the platform's API (`apiUrl()`), any method
//   /<secret>/pw/…    Playwright's browser builds (GET and HEAD), from its mirrors in turn
//
// No Electron in here (the fetch is given), so it is tested as it is.
import http from 'http';
import { randomBytes } from 'crypto';
import { Readable } from 'stream';

// Where Playwright itself looks, in its order (playwright-core PLAYWRIGHT_CDN_MIRRORS).
export const PLAYWRIGHT_MIRRORS = [
  'https://cdn.playwright.dev/dbazure/download/playwright',
  'https://playwright.download.prss.microsoft.com/dbazure/download/playwright',
  'https://cdn.playwright.dev',
];

// On an answer of the relay's own: the app's network path did not get to the platform at
// all (as opposed to an answer the platform gave).
export const UNREACHABLE = 'x-replayable-relay-unreachable';

// A screenshot is at most 15 MB (the platform's own limit); results and logs are text.
export const MAX_BODY_BYTES = 64 * 1024 * 1024;

// Headers that belong to one connection, or that the sending side sets itself.
const HOP = new Set(['host', 'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'content-length', 'accept-encoding', 'expect']);
// The fetch has already undone the response's compression: its length and encoding are stale.
const NOT_BACK = new Set([...HOP, 'content-encoding']);
// What goes ON to the platform: who is asking, what the body is, and the platform's own
// headers (the job's `X-Job-Id` / `X-Job-Attempt`). Nothing else: Node's fetch adds
// `sec-fetch-mode` by itself, and Chromium's network stack refuses a request that carries
// a `Sec-` header it did not write (net::ERR_INVALID_ARGUMENT), which made every request fail.
const ONWARD = (name) => name === 'authorization' || name === 'content-type' || name === 'accept' || name.startsWith('x-');

function readBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(Object.assign(new Error('request body too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(chunks.length ? Buffer.concat(chunks) : null));
    req.on('error', reject);
  });
}

// The reason a request failed, as Node and Electron give it (often only in `cause`).
export function failureReason(err) {
  const cause = err?.cause;
  const detail = cause?.code || cause?.message || '';
  const text = String(err?.message || err || 'unknown error');
  return detail && !text.includes(detail) ? `${text} (${detail})` : text;
}

export function createNetRelay({ fetch, apiUrl, mirrors = PLAYWRIGHT_MIRRORS, secret = randomBytes(18).toString('hex'), log = () => {} } = {}) {
  let server = null;
  let port = 0;
  const prefix = `/${secret}/`;

  async function send(res, upstream, { head = false } = {}) {
    const headers = {};
    upstream.headers.forEach((value, name) => { if (!NOT_BACK.has(name.toLowerCase())) headers[name] = value; });
    // A browser build is unpacked against its size: keep it where the fetch left it untouched.
    const length = upstream.headers.get('content-length');
    if (length && !upstream.headers.get('content-encoding')) headers['content-length'] = length;
    res.writeHead(upstream.status, headers);
    if (head || !upstream.body) { res.end(); return; }
    await new Promise((resolve) => {
      const body = Readable.fromWeb(upstream.body);
      body.on('error', () => { res.destroy(); resolve(); });
      res.on('close', () => { body.destroy(); resolve(); });
      body.pipe(res);
    });
  }

  const refuse = (res, status, error, extra = {}) => { if (res.headersSent) { res.destroy(); return; } res.writeHead(status, { 'content-type': 'application/json', ...extra }); res.end(JSON.stringify({ ok: false, error })); };

  async function toPlatform(req, res, rest) {
    const base = String(apiUrl() || '').replace(/\/$/, '');
    if (!/^https?:\/\//i.test(base)) return refuse(res, 502, 'The desktop app does not know which Replayable server to use');
    const headers = {};
    for (const [name, value] of Object.entries(req.headers)) if (ONWARD(name.toLowerCase()) && typeof value === 'string') headers[name] = value;
    const body = ['GET', 'HEAD'].includes(req.method) ? null : await readBody(req);
    let upstream;
    try { upstream = await fetch(`${base}/${rest}`, { method: req.method, headers, ...(body ? { body } : {}), redirect: 'manual' }); }
    catch (err) { return refuse(res, 502, `The desktop app could not reach Replayable: ${failureReason(err)}`, { [UNREACHABLE]: '1' }); }
    await send(res, upstream, { head: req.method === 'HEAD' });
  }

  async function toBrowserBuilds(req, res, rest) {
    if (!['GET', 'HEAD'].includes(req.method)) return refuse(res, 405, 'Only GET and HEAD');
    if (rest.includes('..') || !/^[A-Za-z0-9._\/%-]+(\?[A-Za-z0-9._=&%-]*)?$/.test(rest)) return refuse(res, 400, 'Not a browser build');
    let last = 'no mirror answered';
    for (const mirror of mirrors) {
      try {
        const upstream = await fetch(`${mirror}/${rest}`, { method: req.method, redirect: 'follow' });
        if (upstream.ok) return send(res, upstream, { head: req.method === 'HEAD' });
        last = `${new URL(mirror).host} answered ${upstream.status}`;
        try { await upstream.body?.cancel(); } catch { /* nothing to drop */ }
      } catch (err) { last = `${new URL(mirror).host}: ${failureReason(err)}`; }
    }
    log(`browser build ${rest} could not be fetched: ${last}`);
    refuse(res, 502, `The browser download failed: ${last}`);
  }

  function handle(req, res) {
    const url = String(req.url || '');
    // Anything that does not carry the secret gets nothing, not even a hint of what this is.
    if (!url.startsWith(prefix)) { res.writeHead(404); res.end(); return; }
    const rest = url.slice(prefix.length);
    const done = (p) => p.catch((err) => refuse(res, err.status || 502, failureReason(err)));
    if (rest === 'api' || rest.startsWith('api/') || rest.startsWith('api?')) return done(toPlatform(req, res, rest));
    if (rest.startsWith('pw/')) return done(toBrowserBuilds(req, res, rest.slice(3)));
    res.writeHead(404); res.end();
  }

  return {
    // Listens on a free port of the loopback address. Resolves to the port.
    start() {
      if (server) return Promise.resolve(port);
      return new Promise((resolve, reject) => {
        const s = http.createServer(handle);
        s.on('clientError', (_err, socket) => { try { socket.destroy(); } catch { /* already closed */ } });
        s.once('error', reject);
        s.listen(0, '127.0.0.1', () => { server = s; port = s.address().port; s.unref?.(); resolve(port); });
      });
    },
    stop() { return new Promise((resolve) => { if (!server) return resolve(); const s = server; server = null; port = 0; s.close(() => resolve()); s.closeAllConnections?.(); }); },
    get running() { return !!server; },
    // What the engine is given as its `--api-url`: it adds `/api/…` itself.
    apiBase() { return server ? `http://127.0.0.1:${port}/${secret}` : null; },
    // What Playwright is given as PLAYWRIGHT_DOWNLOAD_HOST: it adds `/<build path>` itself.
    downloadHost() { return server ? `http://127.0.0.1:${port}/${secret}/pw` : null; },
  };
}

// The environment for a program that downloads browser builds: through the relay, and
// never through a proxy on the way to the relay itself.
export function downloadEnv(relay) {
  const host = relay?.downloadHost?.();
  if (!host) return {};
  return { PLAYWRIGHT_DOWNLOAD_HOST: host, NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' };
}

// Which way the engine takes to the platform, asked once before it starts: the app's own
// network path when that reaches the platform; the engine's own connection when only that
// does (so a computer on which the relay does not work is no worse off than before); and
// the app's path when neither does, because its failures say why in the engine's log.
// → { base, via: 'app' | 'direct', why }
export async function chooseApiBase({ relayBase = null, directBase, fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  const direct = String(directBase || '').replace(/\/$/, '');
  if (!relayBase) return { base: direct, via: 'direct', why: 'no relay' };
  const ask = async (base) => {
    try {
      const res = await fetchImpl(`${base}/api/auth/config`, { signal: AbortSignal.timeout(timeoutMs) });
      const failed = res.headers.get(UNREACHABLE) === '1';
      const why = failed ? String((await res.json().catch(() => ({}))).error || 'no answer') : null;
      try { await res.body?.cancel(); } catch { /* read already */ }
      return { ok: !failed, why };
    } catch (err) { return { ok: false, why: failureReason(err) }; }
  };
  const viaApp = await ask(relayBase);
  if (viaApp.ok) return { base: relayBase, via: 'app', why: null };
  if ((await ask(direct)).ok) return { base: direct, via: 'direct', why: viaApp.why };
  return { base: relayBase, via: 'app', why: viaApp.why };
}

