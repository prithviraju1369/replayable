import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { siteOf, sitesOfActions, runHeaders, headersForRequest, attachRunHeaders } from './requestHeaderScope.js';
process.env.SCREENSHOTS_DIR = path.join(os.tmpdir(), `qa-header-scope-test-${process.pid}`);
const { executeJob } = await import('./testExecutor.js');

test('the site of a host is its registrable domain; a host without one is its own site', () => {
  assert.equal(siteOf('www.hotel.com'), 'hotel.com');
  assert.equal(siteOf('cache.hotel.com'), 'hotel.com');
  assert.equal(siteOf('WWW.Example.CO.UK.'), 'example.co.uk');
  assert.equal(siteOf('example.co.uk'), 'example.co.uk', 'never the suffix every .co.uk site shares');
  assert.notEqual(siteOf('one.github.io'), siteOf('two.github.io'), 'each name on a hosting domain is somebody else');
  assert.equal(siteOf('localhost'), 'localhost');
  assert.equal(siteOf('127.0.0.1'), '127.0.0.1');
  assert.equal(siteOf('[::1]'), '::1');
  assert.equal(siteOf('intranet'), 'intranet');
  assert.equal(siteOf(''), null);
});

test('the sites of a test: of every address its steps are on', () => {
  const sites = sitesOfActions([
    { action_type: 'navigate', url: 'https://www.example.com/start' },
    { action_type: 'click', url: 'https://shop.example.com/cart' },
    { action_type: 'click', url: 'https://login.other-idp.net/authorize' },
    { action_type: 'wait', url: null }, { action_type: 'click', url: '{{BASE_URL}}/x' }, { action_type: 'click', url: 'about:blank' },
  ]);
  assert.deepEqual([...sites].sort(), ['example.com', 'other-idp.net']);
  assert.equal(sitesOfActions(null).size, 0);
});

test('what a run adds: its request headers and basic auth ahead of a challenge', () => {
  assert.deepEqual(runHeaders({ requestHeaders: { 'X-Bypass': 'abc', Empty: '', Odd: 5 }, basicAuth: { username: 'u', password: 'p' } }), { 'X-Bypass': 'abc', Authorization: `Basic ${Buffer.from('u:p').toString('base64')}` });
  assert.deepEqual(runHeaders({}), {});
  assert.deepEqual(runHeaders({ basicAuth: { username: 'u' } }), {});
});

test('a request to the site under test gets the headers; another site gets nothing; what the page set itself is kept', () => {
  const scope = { headers: { 'X-Bypass': 'abc', Authorization: 'Basic dTpw' }, sites: new Set(['example.com']) };
  assert.deepEqual(headersForRequest('https://www.example.com/', { accept: '*/*' }, scope), { accept: '*/*', 'X-Bypass': 'abc', Authorization: 'Basic dTpw' });
  assert.deepEqual(headersForRequest('https://api.example.com/v1', { authorization: 'Bearer own' }, scope), { authorization: 'Bearer own', 'X-Bypass': 'abc' }, 'the page\'s own sign-in is not replaced');
  assert.equal(headersForRequest('https://cdn.example-cdn.net/a.woff2', {}, scope), null);
  assert.equal(headersForRequest('https://ads.tracker.com/p', {}, scope), null);
  assert.equal(headersForRequest('https://www.example.com/', { 'x-bypass': 'page', authorization: 'x' }, scope), null, 'nothing left to add');
  assert.equal(headersForRequest('data:text/plain,hi', {}, scope), null);
  assert.equal(headersForRequest('not a url', {}, scope), null);
});

// Three servers: the site under test, a second origin of the SAME site (another port of
// the same host, like api.example.com next to www.example.com) and ANOTHER site
// ("localhost" next to 127.0.0.1). The last two answer a plain request for anybody and
// refuse to be asked about unknown headers, which is how other people's servers behave.
async function threeServers() {
  const seen = { site: [], same: [], other: [] };
  const record = (list) => (req, res) => {
    list.push({ method: req.method, url: req.url, bypass: req.headers['x-qa-bypass'] || null, auth: req.headers.authorization || null });
    if (req.method === 'OPTIONS') { res.writeHead(403); res.end(); return; }
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end('{"ok":true}');
  };
  const same = http.createServer(record(seen.same)); await new Promise(r => same.listen(0, '127.0.0.1', r));
  const other = http.createServer(record(seen.other)); await new Promise(r => other.listen(0, '127.0.0.1', r));
  const page = `<!doctype html><title>t</title><p id="same">…</p><p id="other">…</p><script>
    const ask = (id, url) => fetch(url).then(r => r.json()).then(() => 'ok', () => 'failed').then(t => { document.getElementById(id).textContent = t; });
    ask('same', 'http://127.0.0.1:${same.address().port}/data'); ask('other', 'http://localhost:${other.address().port}/data');
  </script>`;
  const site = http.createServer((req, res) => { seen.site.push({ method: req.method, url: req.url, bypass: req.headers['x-qa-bypass'] || null, auth: req.headers.authorization || null }); res.writeHead(200, { 'content-type': 'text/html' }); res.end(page); });
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  return { seen, url: `http://127.0.0.1:${site.address().port}/`, close: () => Promise.all([site, same, other].map(s => new Promise(r => s.close(r)))) };
}
const settled = async (page) => { await page.waitForFunction(() => !document.body.textContent.includes('…'), null, { timeout: 10000 }); return { same: await page.textContent('#same'), other: await page.textContent('#other') }; };

test('real browser: as the browser\'s own extra header it breaks the page\'s requests to other origins; added on the way out it does not, and stays on the site', async () => {
  const browser = await chromium.launch();
  try {
    // The old way, kept here as the reason for the new one.
    const before = await threeServers();
    const old = await browser.newContext({ extraHTTPHeaders: { 'X-QA-Bypass': 'token' } });
    const p1 = await old.newPage();
    await p1.goto(before.url);
    assert.deepEqual(await settled(p1), { same: 'failed', other: 'failed' }, 'each origin is asked first, and says no');
    assert.deepEqual(before.seen.other.map(r => r.method), ['OPTIONS']);
    await old.close(); await before.close();

    const now = await threeServers();
    const context = await browser.newContext();
    assert.equal(await attachRunHeaders(context, { headers: { 'X-QA-Bypass': 'token' }, sites: new Set(['127.0.0.1']) }), true);
    const p2 = await context.newPage();
    await p2.goto(now.url);
    assert.deepEqual(await settled(p2), { same: 'ok', other: 'ok' });
    assert.equal(now.seen.site[0].bypass, 'token', 'the page itself');
    assert.deepEqual(now.seen.same.filter(r => r.url === '/data').map(r => [r.method, r.bypass]), [['GET', 'token']], 'another origin of the same site, with no question asked first');
    assert.deepEqual(now.seen.other.filter(r => r.url === '/data').map(r => [r.method, r.bypass]), [['GET', null]], 'another site never sees the token');
    await context.close(); await now.close();
  } finally { await browser.close(); }
});

test('nothing to add, or no site to add it for, puts no route on the context', async () => {
  let routed = 0;
  const context = { route: async () => { routed++; } };
  assert.equal(await attachRunHeaders(context, { headers: {}, sites: new Set(['example.com']) }), false);
  assert.equal(await attachRunHeaders(context, { headers: { a: 'b' }, sites: new Set() }), false);
  assert.equal(routed, 0);
});

test('a whole run: the project\'s header and basic auth reach the tested site and its own origins, not another site, and the page loads', async () => {
  const s = await threeServers();
  const results = []; let log = null;
  const reporter = { stepResult: async (_r, res) => { results.push(res); }, runStatus: async () => {}, networkLog: async (_r, l) => { log = l; } };
  try {
    // With the network log on, as in every real run: its recording and the route live together.
    const out = await executeJob({
      runId: `hdr-${process.pid}`,
      actions: [{ id: 'a1', sequence: 1, action_type: 'navigate', url: s.url }],
      requestHeaders: { 'X-QA-Bypass': 'token' }, basicAuth: { username: 'u', password: 'p' },
    }, { reporter, launchBrowser: () => chromium.launch(), slot: false });
    assert.deepEqual({ failed: out.failed, step: results[0]?.status }, { failed: false, step: 'passed' }, JSON.stringify(results[0]));
    assert.ok((log?.entries || []).some(e => String(e.url).endsWith('/data') && e.status === 200), 'the network log still records the page\'s calls');
    assert.equal(JSON.stringify(log).includes('token'), false, 'and never the token itself');
    const basic = `Basic ${Buffer.from('u:p').toString('base64')}`;
    assert.deepEqual({ bypass: s.seen.site[0].bypass, auth: s.seen.site[0].auth }, { bypass: 'token', auth: basic });
    const same = s.seen.same.find(r => r.url === '/data'); const other = s.seen.other.find(r => r.url === '/data');
    assert.deepEqual({ method: same.method, bypass: same.bypass, auth: same.auth }, { method: 'GET', bypass: 'token', auth: basic });
    assert.deepEqual({ method: other.method, bypass: other.bypass, auth: other.auth }, { method: 'GET', bypass: null, auth: null }, 'neither the token nor the password leaves the site');
    assert.equal(s.seen.same.concat(s.seen.other).some(r => r.method === 'OPTIONS'), false);
  } finally { await s.close(); }
});
