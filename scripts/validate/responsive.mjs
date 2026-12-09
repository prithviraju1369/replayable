#!/usr/bin/env node
// Layout check at many window widths: nothing may be wider than the window, nothing may be
// cut off, and the header's parts may not run into each other.
//   node scripts/validate/responsive.mjs site                       the product site (serves ./site itself)
//   node scripts/validate/responsive.mjs app http://localhost:3000 <token>   the dashboard, signed in
// Exit code 1 when a page has a problem at some width. `--shots <dir>` saves a picture of
// every page with a problem.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLIC = /^\/(terms|privacy|refunds)(\/|$)/;
export const WIDTHS = [320, 360, 390, 430, 480, 600, 700, 768, 820, 900, 1024, 1180, 1280, 1440, 1920, 2560];
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Runs in the page. Reports what a person would see as broken.
export function inspect() {
  const vw = document.documentElement.clientWidth; const out = [];
  const scrollW = document.documentElement.scrollWidth;
  if (scrollW > vw + 1) out.push(`page scrolls sideways by ${scrollW - vw}px`);
  const label = (el) => { const id = el.id ? `#${el.id}` : ''; const cls = typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).slice(0, 3).join('.')}` : ''; return `${el.tagName.toLowerCase()}${id}${cls}`.slice(0, 90); };
  // An element inside a box that scrolls sideways on purpose (a wide table, a code block) is fine.
  const scrollsOnPurpose = (el) => { for (let p = el; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return true; } return false; };
  const seen = new Set();
  for (const el of document.body.querySelectorAll('*')) {
    const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') continue;
    const r = el.getBoundingClientRect(); if (r.width === 0 || r.height === 0) continue;
    if (r.right <= 0 || r.bottom <= 0) continue;       // wholly off-screen on purpose (a closed drawer, a skip link until it has focus)
    if ((r.right > vw + 1 || r.left < -1) && !scrollsOnPurpose(el.parentElement || el)) {
      const key = label(el); if (seen.has(key)) continue; seen.add(key);
      if (out.length < 8) out.push(`${key} sticks out (${Math.round(r.left)}..${Math.round(r.right)} of ${vw})`);
    }
    // Text cut off inside a box that hides what does not fit, without an ellipsis.
    if ((cs.overflowX === 'hidden' || cs.overflowX === 'clip') && cs.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && el.children.length === 0 && (el.textContent || '').trim()) {
      const key = `cut:${label(el)}`; if (!seen.has(key) && out.length < 8) { seen.add(key); out.push(`${label(el)} text is cut off ("${el.textContent.trim().slice(0, 30)}")`); }
    }
  }
  // A button, link or field that is partly hidden by the edge of its box cannot be used.
  for (const el of document.querySelectorAll('a, button, input, select, textarea, [role="button"]')) {
    const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect(); if (r.width === 0 || r.height === 0 || r.right <= 0 || r.bottom <= 0) continue;
    let left = 0; let right = vw; let scrollable = false;
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX;
      if (o === 'auto' || o === 'scroll') { scrollable = true; break; }   // can be scrolled into view
      if (o === 'hidden' || o === 'clip') { const pr = p.getBoundingClientRect(); left = Math.max(left, pr.left); right = Math.min(right, pr.right); }
    }
    if (scrollable) continue;
    const hidden = Math.max(0, left - r.left) + Math.max(0, r.right - right);
    if (hidden > 6 && out.length < 10) { const key = `clip:${label(el)}`; if (!seen.has(key)) { seen.add(key); out.push(`${label(el)} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 18)}" is partly hidden`); } }
  }
  // A heading squeezed into a sliver next to something else.
  for (const h of document.querySelectorAll('h1, h2, h3')) {
    const cs = getComputedStyle(h); if (cs.display === 'none') continue; const r = h.getBoundingClientRect(); if (!r.width || r.right <= 0) continue;
    const lines = r.height / (parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4);
    if (lines > 5 && r.width < vw * 0.5 && out.length < 10) out.push(`heading "${h.textContent.trim().slice(0, 24)}" is squeezed into ${Math.round(r.width)}px (${Math.round(lines)} lines)`);
  }
  // Parts of one row running into each other (header, toolbars).
  for (const row of document.querySelectorAll('header .wrap, header, [data-row]')) {
    const kids = [...row.children].filter((k) => { const c = getComputedStyle(k); const r = k.getBoundingClientRect(); return c.display !== 'none' && c.position !== 'absolute' && c.position !== 'fixed' && r.width > 0; });
    for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
      const a = kids[i].getBoundingClientRect(); const b = kids[j].getBoundingClientRect();
      const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left); const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (overlapX > 2 && overlapY > 2 && out.length < 8) out.push(`${label(kids[i])} and ${label(kids[j])} overlap by ${Math.round(overlapX)}px`);
    }
  }
  // A link or button whose words wrap onto a second line in the header looks broken.
  for (const a of document.querySelectorAll('header a, header button')) {
    const c = getComputedStyle(a); if (c.display === 'none') continue; const r = a.getBoundingClientRect(); if (!r.width) continue;
    const line = parseFloat(c.lineHeight) || parseFloat(c.fontSize) * 1.5;
    if (!a.querySelector('img, svg') && r.height > line * 1.9 + parseFloat(c.paddingTop) + parseFloat(c.paddingBottom) && out.length < 8) out.push(`header link "${a.textContent.trim().slice(0, 20)}" wraps onto two lines`);
  }
  return out;
}

function serve(dir) {
  const types = { '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain', '.xml': 'text/xml', '.json': 'application/json' };
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
    let file = path.join(dir, p); if (!fs.existsSync(file) && fs.existsSync(`${file}.html`)) file += '.html';
    if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })));
}

async function main() {
  const [mode, base, token] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const shotsAt = process.argv.indexOf('--shots'); const shots = shotsAt > -1 ? process.argv[shotsAt + 1] : null;
  const pagesAt = process.argv.indexOf('--pages'); const extra = pagesAt > -1 ? process.argv[pagesAt + 1].split(',') : [];
  let origin = base; let server = null; let pages;
  if (mode === 'site') { server = await serve(path.join(ROOT, 'site')); origin = server.url; pages = ['/', '/pricing', '/download', '/extension', '/docs', '/faq', '/security', '/status', '/record-tests-without-code', '/selenium-ide-alternative', '/playwright-test-recorder', '/guides', '/check-website-against-figma-design', '/check-api-calls-in-end-to-end-tests', '/run-tests-from-claude-mcp', '/convert-playwright-selenium-cypress-tests', '/bugbug-alternative', '/ghost-inspector-alternative', '/endtest-alternative', '/404']; }
  else if (mode === 'app') pages = extra.length ? extra : ['/'];
  else { console.error('usage: responsive.mjs site | app <url> <token> [--pages /a,/b] [--shots dir]'); process.exit(2); }
  const browser = await chromium.launch(); let problems = 0;
  for (const page of pages) {
    const bad = [];
    for (const width of WIDTHS) {
      const ctx = await browser.newContext({ viewport: { width, height: 900 } });
      if (mode === 'app' && token) await ctx.addInitScript((t) => { try { localStorage.setItem('qa_auth_token', t); } catch { /* not this origin */ } }, token);
      const p = await ctx.newPage();
      await p.goto(origin + page, { waitUntil: 'load' }).catch(() => {});
      // Wait for the page to go quiet, but not forever: a page that keeps a connection open never does.
      if (mode === 'app') { await p.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {}); await p.waitForTimeout(400); }
      // A page that redirects once after loading (the dashboard to its sign-in screen) can
      // replace the document under the first look: look again.
      let found;
      for (let attempt = 0; ; attempt++) {
        try { found = await p.evaluate(inspect); break; }
        catch (err) { if (attempt >= 3) throw err; await p.waitForLoadState('load').catch(() => {}); await p.waitForTimeout(500); }
      }
      // A dashboard page that fell back to the sign-in screen was not checked at all.
      if (mode === 'app' && token && !PUBLIC.test(page) && await p.getByText('Use an API key instead').count()) found.unshift('NOT SIGNED IN: the page showed the sign-in screen');
      if (found.length) { bad.push({ width, found }); if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${mode}${page.replace(/[^a-z0-9]+/gi, '_')}-${width}.png`) }); } }
      await ctx.close();
    }
    if (!bad.length) console.log(`ok    ${page}  (${WIDTHS.length} widths)`);
    else {
      problems += 1; console.log(`FAIL  ${page}`);
      // One line per distinct problem with the widths it shows at (pixel numbers differ by width).
      const byProblem = new Map();
      for (const b of bad) for (const f of b.found) { const key = f.replace(/\(-?\d+\.\.-?\d+ of \d+\)|by \d+px/g, '').trim(); (byProblem.get(key) || byProblem.set(key, []).get(key)).push(b.width); }
      for (const [problem, widths] of byProblem) console.log(`        ${problem}  @ ${widths.length > 3 ? `${widths[0]}-${widths[widths.length - 1]}px (${widths.length} widths)` : widths.map((w) => `${w}px`).join(', ')}`);
    }
  }
  await browser.close(); server?.close();
  process.exit(problems ? 1 : 0);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
