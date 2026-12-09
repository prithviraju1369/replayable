// "Page is healthy…" in a real browser, through the whole run loop: errors the page's
// scripts log, an image that did not load, links that lead nowhere, and how long the page
// took to load.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
process.env.SCREENSHOTS_DIR = path.join(os.tmpdir(), `qa-health-checks-${process.pid}`);
const { executeJob } = await import('./testExecutor.js');

const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
// /sick: three errors from its scripts, a console line of the browser's own (a script
// that is not there), a broken image, and links of every kind. /well: nothing wrong.
// /slow: answers after 700 ms.
const sick = `<!doctype html><title>Sick page</title>
<h1>Shop</h1>
<img id="good" src="${PIXEL}" alt="fine"><img id="bad" src="/img/hero.png" alt="Hero"><img id="lazy" loading="lazy" style="position:absolute;top:9000px" src="/img/far.png">
<p><a href="/ok">Fine</a> <a href="/missing">Old page</a> <a href="/ok#top">Fine again</a> <a href="/error">Report</a> <a href="/logout">Sign out</a> <a href="/nohead">No head</a>
<a href="https://elsewhere.example/x">Elsewhere</a> <a href="#here">Here</a> <a href="mailto:a@b.co">Mail</a> <a href="/hidden-missing" style="display:none">Hidden</a></p>
<script src="/js/not-there.js"></script>
<script>
  console.error('Widget failed to load', { code: 7 });
  console.warn('just a warning');
  setTimeout(() => { throw new TypeError('cart is undefined'); }, 10);
  Promise.reject(new Error('profile request failed'));
</script>`;
const well = `<!doctype html><title>Well page</title><h1>Fine</h1><img src="${PIXEL}" alt="fine"><a href="/ok">Fine</a><script>console.log('hello'); console.warn('careful');</script>`;
const hits = [];
let server, base;
before(async () => {
  server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    hits.push(`${req.method} ${u.pathname}`);
    const html = (body, status = 200) => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }); res.end(req.method === 'HEAD' ? '' : body); };
    if (u.pathname === '/sick') return html(sick);
    if (u.pathname === '/well') return html(well);
    if (u.pathname === '/slow') return setTimeout(() => html(well), 700);
    if (u.pathname === '/ok') return html('ok');
    if (u.pathname === '/error') return html('boom', 500);
    if (u.pathname === '/nohead') return req.method === 'HEAD' ? html('', 405) : html('ok');
    if (u.pathname === '/logout') return html('signed out');
    return html('not found', 404);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise(r => server.close(r)));

const health = (rules) => ({ action_type: 'assert-page-health', value: JSON.stringify({ rules }) });
async function run(pathname, steps) {
  const actions = [{ action_type: 'navigate', url: `${base}${pathname}` }, ...steps].map((a, i) => ({ id: `s${i + 1}`, sequence: i + 1, ...a }));
  const results = [];
  const out = await executeJob({ runId: `health-${Math.random().toString(36).slice(2)}`, actions }, { reporter: { stepResult: async (_r, res) => { results.push(res); }, runStatus: async () => {}, networkLog: async () => {} } });
  return { out, results, byStep: (n) => results.find(r => r.sequence === n) };
}

test('a page with nothing wrong passes every rule', async () => {
  const { results, byStep } = await run('/well', [health([{ kind: 'errors' }, { kind: 'images' }, { kind: 'links' }, { kind: 'loadTime', maxMs: 20000, warnOnly: false }])]);
  assert.deepEqual(results.filter(r => r.status !== 'passed').map(r => `${r.sequence}: ${r.errorMessage}`), []);
  assert.equal(byStep(2).visualComparison.kind, 'pageHealth');
  assert.equal(byStep(2).visualComparison.linksChecked, 1);
  assert.equal(typeof byStep(2).visualComparison.times.loadMs, 'number');
});

test('errors: what the page\'s scripts logged, not the browser\'s own lines; a known one is set aside', async () => {
  const { byStep } = await run('/sick', [
    health([{ kind: 'errors' }]),
    health([{ kind: 'errors', known: ['widget failed to load', 'profile request failed'] }]),
    health([{ kind: 'errors', known: ['widget failed to load', 'profile request failed', 'cart is undefined'] }]),
  ]);
  const found = byStep(2).visualComparison.results[0].findings.map(f => f.text).sort();
  assert.equal(found.length, 3, found.join(' | '));
  assert.ok(found.some(t => /^Widget failed to load/.test(t)), found.join(' | '));
  assert.ok(found.some(t => /TypeError: cart is undefined/.test(t)));
  assert.ok(found.some(t => /profile request failed/.test(t)));
  assert.equal(found.some(t => /Failed to load resource|not-there|warning/.test(t)), false, 'a script that is not there is the browser\'s line, a warning is not an error');
  assert.match(byStep(2).errorMessage, /^The page: 3 errors were logged: “.+”, and 2 more$/);
  assert.match(byStep(3).errorMessage, /^The page: 1 error was logged: “TypeError: cart is undefined”$/);
  assert.equal(byStep(4).status, 'passed', byStep(4).errorMessage);
});

test('images and links: the one that did not load, the ones that lead nowhere; nothing risky is asked, nothing is opened', async () => {
  hits.length = 0;
  const { byStep } = await run('/sick', [health([{ kind: 'images' }]), health([{ kind: 'links' }])]);
  assert.equal(byStep(2).errorMessage, 'The page: 1 image did not load: /img/hero.png');
  assert.deepEqual(byStep(2).visualComparison.results[0].findings, [{ src: `${base}/img/hero.png`, alt: 'Hero' }]);
  const links = byStep(3).visualComparison.results[0];
  assert.deepEqual(links.findings.map(f => `${new URL(f.url).pathname} ${f.status}`).sort(), ['/error 500', '/missing 404']);
  assert.match(byStep(3).errorMessage, /^The page: 2 links are broken: \/(missing \(404\)|error \(500\)), and 1 more$/);
  assert.equal(byStep(3).visualComparison.linksChecked, 3, 'ok, missing, error (the one that does not answer HEAD is not counted)');
  assert.equal(byStep(3).visualComparison.linksLeftOut, 1, 'the sign-out link');
  const asked = hits.filter(h => h.startsWith('HEAD ')).map(h => h.slice(5)).sort();
  assert.deepEqual(asked, ['/error', '/missing', '/nohead', '/ok'], 'each link once, with HEAD; not the one to sign out, the hidden one, the other site or the one to this page');
  assert.equal(hits.some(h => h === 'GET /logout' || h === 'GET /missing' || h === 'GET /ok'), false, 'no link was opened');
});

test('times: a miss warns, or fails when the rule says so; errors of the page before do not count on this one', async () => {
  const { byStep } = await run('/slow', [
    health([{ kind: 'loadTime', maxMs: 100 }]),
    health([{ kind: 'loadTime', maxMs: 100, warnOnly: false }]),
    health([{ kind: 'loadTime', maxMs: 30000, warnOnly: false }, { kind: 'shownTime', maxMs: 30000 }]),
  ]);
  assert.equal(byStep(2).status, 'warned');
  assert.match(byStep(2).errorMessage, /^The page: it should load within 0\.1 s \(it took \d+(\.\d)? s\) \(warn only\)$/);
  assert.equal(byStep(3).status, 'failed');
  assert.match(byStep(3).errorMessage, /^The page: it should load within 0\.1 s \(it took \d+(\.\d)? s\)$/);
  assert.equal(byStep(4).status, 'passed', byStep(4).errorMessage);

  const moved = await run('/sick', [health([{ kind: 'errors' }]), { action_type: 'navigate', url: `${base}/well` }, health([{ kind: 'errors' }])]);
  assert.equal(moved.byStep(2).status, 'failed');
  assert.equal(moved.byStep(4).status, 'passed', moved.byStep(4).errorMessage);
});
