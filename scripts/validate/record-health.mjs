// "Page is healthy…" checks, from the recorder to every replay: errors the page's scripts
// log, an image that did not load, a link that leads nowhere, and the time to load.
// Records with the built extension through the toolbar's menu on its own page, replays on
// the hosted runner, the CLI worker and in the browser, then makes the page sick three ways
// (a script throws, an image is gone, a link answers 404) and expects each replay to fail
// on exactly that, in words. A second test is recorded on a page whose chat widget always
// logs one error: accepted as known in the panel, it must stay accepted in every engine
// (each prints the error's value its own way), while a new error still fails.
//   node record-health.mjs [hosted,cli,browser]     needs the dev stack and the extension built for it (README.md)
import http from 'node:http';
import { launchExt, startRecording, stopRecording, addCheck, getSession, fmt, runHosted, runCli, runBrowser, summary, sleep } from './lib.mjs';

const PORT = Number(process.env.QA_HEALTH_PORT || 8952);
const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
// What is wrong with the shop, switched between runs: GET /__bug?set=error | image | link | (nothing).
let bug = '';
const shop = (noisy) => `<!doctype html><html lang="en-US"><head><title>Linen Shop</title><style>body{font:15px system-ui;padding:32px;max-width:640px} img{width:48px;height:48px;border:1px solid #ccc}</style></head><body>
<h1>Linen Shop</h1>
<p><img id="logo" src="/img/logo.gif" alt="Logo"> <img id="hero" src="/img/${bug === 'image' ? 'gone' : 'hero'}.gif" alt="Hero"></p>
<p><a href="/about">About us</a> · <a href="/${bug === 'link' ? 'moved' : 'delivery'}">Delivery</a> · <a href="/logout">Sign out</a> · <a href="https://elsewhere.example/">Partner</a></p>
<script>
  ${noisy ? "console.error('Chat widget failed to start', { code: 7, at: Date.now() });" : ''}
  ${bug === 'error' ? "setTimeout(() => { throw new TypeError('cart is undefined'); }, 20);" : ''}
</script></body></html>`;
const hits = [];
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__bug') { bug = u.searchParams.get('set') || ''; res.end('ok'); return; }
  hits.push(`${req.method} ${u.pathname}`);
  if (u.pathname === '/img/logo.gif' || u.pathname === '/img/hero.gif') { res.writeHead(200, { 'content-type': 'image/gif', 'cache-control': 'no-store' }); res.end(PIXEL); return; }
  const html = (body, status = 200) => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(req.method === 'HEAD' ? '' : body); };
  if (u.pathname === '/shop') return html(shop(false));
  if (u.pathname === '/noisy') return html(shop(true));
  if (u.pathname === '/about' || u.pathname === '/delivery' || u.pathname === '/logout') return html('<!doctype html><title>Page</title><p>Fine</p>');
  return html('not found', 404);
}).listen(PORT);
const setBug = (name) => fetch(`http://localhost:${PORT}/__bug?set=${name}`);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const O = '#qa-capture-overlay';
const panel = (p) => p.locator(`${O} [role=dialog]`);
const tick = async (p, text) => { await p.locator(`${O} label`).filter({ hasText: text }).first().locator('input[type=checkbox]').check(); await sleep(200); };
const addIt = async (p) => { await p.locator(`${O} button`).filter({ hasText: /^Add check$/ }).last().click(); await sleep(600); };
const spec = (a) => { try { return JSON.parse(a.value); } catch { return null; } };

const x = await launchExt();
try {
  // ── A page with nothing wrong ──
  const p = await x.ctx.newPage();
  await p.goto(`http://localhost:${PORT}/shop`);
  await startRecording(x, p, 'page health ' + Date.now());
  await addCheck(p, 'Page is healthy');
  await sleep(1800);
  check(await panel(p).count() === 1 && /None since recording started on this page/.test(await panel(p).innerText()) && /Reload the page to hear them/.test(await panel(p).innerText()), 'the menu entry opens the panel with no click on the page; on a page that was open before recording it says from when it has listened');
  check(/All of them loaded/.test(await panel(p).innerText()), 'the panel sees that every image loaded');
  hits.length = 0;
  await tick(p, 'No broken links');
  await p.locator(`${O} button`).filter({ hasText: 'See how they answer now' }).click(); await sleep(2500);
  check(/2 links asked, 1 left out \(it signs out, removes something or downloads a file, or there were too many\): all answered/.test(await panel(p).innerText()), `asking for the links says how they answer (${((await panel(p).innerText()).match(/\d+ links? asked[^\n]*/) || [''])[0]})`);
  check(hits.filter(h => h.startsWith('HEAD ')).map(h => h.slice(5)).sort().join() === '/about,/delivery' && !hits.some(h => h.includes('/logout')), `the links were asked with HEAD, the one to sign out was not (${hits.join(', ')})`);
  await tick(p, 'Loads within…');
  await p.locator(`${O} input[aria-label="Seconds the page may take to load"]`).fill('20');
  await addIt(p);
  const { sessionId } = await stopRecording(x, p);
  const acts = await getSession(sessionId);
  console.log(fmt(acts));
  const health = acts.filter(a => a.action_type === 'assert-page-health').map(spec);
  check(health.length === 1 && JSON.stringify(health[0].rules) === JSON.stringify([{ kind: 'errors' }, { kind: 'images' }, { kind: 'links' }, { kind: 'loadTime', maxMs: 20000 }]), `recorded: one page health step with the four rules (${JSON.stringify(health[0]?.rules)})`);
  await p.close();

  // ── A page whose chat widget always logs an error ──
  // Opened DURING the recording, as a person gets to a page: the recorder then hears the
  // page from its start. (A page that was already open when recording began is heard only
  // from then on, and the panel says so; that is checked on the first page above.)
  const n = await x.ctx.newPage();
  await n.goto(`http://localhost:${PORT}/shop`);
  await startRecording(x, n, 'page health, a known error ' + Date.now());
  await n.goto(`http://localhost:${PORT}/noisy`); await sleep(3200);
  await addCheck(n, 'Page is healthy');
  await sleep(1800);
  check(/Chat widget failed to start/.test(await panel(n).innerText()) && /✗ not now/.test(await panel(n).innerText()), 'the panel lists the error the page logged, and the rule is not true now');
  await n.locator(`${O} button`).filter({ hasText: /^Known$/ }).first().click(); await sleep(400);
  check(/✓ true now/.test((await panel(n).innerText()).split('Every image loaded')[0]), 'accepted as known, the rule is true now');
  await addIt(n);
  const noisy = await stopRecording(x, n);
  const known = (await getSession(noisy.sessionId)).filter(a => a.action_type === 'assert-page-health').map(spec)[0];
  check(JSON.stringify(known?.rules?.[0]) === JSON.stringify({ kind: 'errors', known: ['Chat widget failed to start'] }), `recorded: the known error by its words, without the value after them (${JSON.stringify(known?.rules?.[0])})`);
  await n.close();

  const all = (process.argv[2] || 'hosted,cli,browser').split(',');
  const run = (sid) => ({ hosted: () => runHosted(sid), cli: () => runCli(sid), browser: () => runBrowser(x, sid) });
  const failures = (out) => out.results.filter(r => r.status === 'failed').map(r => r.error_message || '');
  for (const w of all) {
    await setBug('');
    const good = await run(sessionId)[w]();
    console.log(`${w}, the page as recorded: ${summary(good)}`);
    check(good.run.status === 'completed', `${w}: the healthy page passes`);
    const kept = await run(noisy.sessionId)[w]();
    console.log(`${w}, the page with its known error: ${summary(kept)}`);
    check(kept.run.status === 'completed', `${w}: the error accepted as known stays accepted (this engine prints its value its own way)`);

    await setBug('error');
    const thrown = await run(sessionId)[w]();
    console.log(`${w}, a script that throws: ${summary(thrown)}`);
    check(thrown.run.status === 'failed' && failures(thrown).length === 1 && failures(thrown)[0] === 'The page: 1 error was logged: “TypeError: cart is undefined”', `${w}: fails on the error, in words (${failures(thrown)[0]})`);
    const both = await run(noisy.sessionId)[w]();
    check(both.run.status === 'failed' && failures(both)[0] === 'The page: 1 error was logged: “TypeError: cart is undefined”', `${w}: with a known error set aside, a NEW error still fails (${failures(both)[0]})`);

    await setBug('image');
    const image = await run(sessionId)[w]();
    console.log(`${w}, an image that is gone: ${summary(image)}`);
    check(image.run.status === 'failed' && failures(image)[0] === 'The page: 1 image did not load: /img/gone.gif', `${w}: fails on the image (${failures(image)[0]})`);

    await setBug('link');
    const link = await run(sessionId)[w]();
    console.log(`${w}, a link that leads nowhere: ${summary(link)}`);
    check(link.run.status === 'failed' && failures(link)[0] === 'The page: 1 link is broken: /moved (404)', `${w}: fails on the link (${failures(link)[0]})`);
  }
  await setBug('');
} finally { await x.ctx.close().catch(() => {}); server.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
