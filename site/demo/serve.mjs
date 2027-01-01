// Serves the practice shop on this computer: pages without ".html", the shop's small API,
// the site's 404 page. Nothing but Node itself is needed:
//
//   node site/demo/serve.mjs            → http://localhost:4400/demo           (the LIVE copy)
//                                         http://staging.localhost:4400/demo   (a STAGING copy)
//   PORT=5050 node site/demo/serve.mjs
//
// `npm run dev` and docker-compose.yml start it. It has a port of its own because the recorder does
// not record the dashboard's own address.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 4400);
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8' };

// The shop's API: [method, path pattern, status, body].
export const API = [
  ['GET', /^\/demo\/api\/products$/, 200, 'file:/demo/api/products.json'],
  ['GET', /^\/demo\/api\/products\/([1-6])$/, 200, 'file:/demo/api/products/$1.json'],
  ['GET', /^\/demo\/api\/products\/[^/]+$/, 404, '{"error":"No such product"}'],
  ['GET', /^\/demo\/api\/stores$/, 200, 'file:/demo/api/stores.json'],
  ['POST', /^\/demo\/api\/session$/, 200, '{"ok":true}'],
  ['POST', /^\/demo\/api\/orders$/, 201, '{"status":"placed","message":"Order received. Nothing is charged in the practice shop."}'],
  ['GET', /^\/demo\/api\/orders\/(AL-[0-9]{5})$/, 200, '{"id":"$1","status":"placed","message":"Packed by hand and on its way soon."}'],
  ['POST', /^\/demo\/api\/subscribe$/, 200, '{"subscribed":true}'],
  ['POST', /^\/demo\/api\/contact$/, 200, '{"received":true}'],
  ['POST', /^\/demo\/api\/drafts$/, 200, '{"saved":true}'],
  ['POST', /^\/demo\/api\/track$/, 204, ''],
  ['GET', /^\/demo\/api\/health$/, 200, '{"status":"ok"}'],
  ['GET', /^\/demo\/api\/broken$/, 500, '{"error":"Something broke on the server"}'],
];

async function fileIfThere(path) {
  try { const s = await stat(path); return s.isFile() ? path : null; } catch { return null; }
}

async function answer(req, res) {
  const url = new URL(req.url, 'http://x');
  const path = decodeURIComponent(url.pathname);
  const headers = {
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Robots-Tag': 'noindex',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'",
    'Cache-Control': 'no-cache',
  };
  if (path === '/' ) { res.writeHead(302, { Location: '/demo' }); return res.end(); }
  if (path.startsWith('/demo/api/')) {
    let wrongMethod = false;
    for (const [method, pattern, status, body] of API) {
      const m = path.match(pattern);
      if (!m) continue;
      if (req.method !== method) { wrongMethod = true; continue; }
      req.resume();
      let text = body.replace(/\$1/g, m[1] ?? '');
      if (text.startsWith('file:')) text = await readFile(join(SITE, text.slice(5)), 'utf8');
      res.writeHead(status, { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(status === 204 ? undefined : text);
    }
    req.resume();
    res.writeHead(wrongMethod ? 405 : 404, { ...headers, 'Content-Type': 'application/json' });
    return res.end(wrongMethod ? '{"error":"Use POST"}' : '{"error":"Not found"}');
  }
  // Static files: $uri, $uri.html, $uri/index.html, as nginx's try_files.
  const safe = normalize(path).replace(/^(\.\.[/\\])+/, '');
  if (!safe.startsWith('/demo') && !safe.startsWith('/assets/') && safe !== '/favicon.svg' && safe !== '/favicon.ico') { res.writeHead(404, headers); return res.end('Not here: this server only serves the practice shop.'); }
  const base = join(SITE, safe);
  if (!base.startsWith(SITE)) { res.writeHead(400, headers); return res.end(); }
  const file = (await fileIfThere(base)) || (await fileIfThere(base + '.html')) || (await fileIfThere(join(base, 'index.html')));
  if (!file) {
    res.writeHead(404, { ...headers, 'Content-Type': TYPES['.html'] });
    return res.end(await readFile(join(SITE, '404.html')));
  }
  res.writeHead(200, { ...headers, 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
  res.end(await readFile(file));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  createServer((req, res) => answer(req, res).catch(() => { res.writeHead(500); res.end(); })).listen(PORT, () => {
    console.log(`Practice shop: http://localhost:${PORT}/demo (live copy), http://staging.localhost:${PORT}/demo (staging copy)`);
  });
}
export { answer };
