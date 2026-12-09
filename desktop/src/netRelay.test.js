import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { randomBytes } from 'crypto';
import { createNetRelay, downloadEnv, failureReason, chooseApiBase, UNREACHABLE, PLAYWRIGHT_MIRRORS } from './netRelay.js';
import { createApi } from '@replayable/runner/src/worker.js';

// A stand-in for the platform or a browser-build mirror: answers by `handler`, remembers what came.
async function upstream(handler) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => { const got = { method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) }; seen.push(got); handler(got, res); });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, seen, close: () => new Promise(r => { server.close(r); server.closeAllConnections?.(); }) };
}
const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };

test('the engine\'s requests reach the platform through the relay as they were sent, and its answers come back as they are', async () => {
  const platform = await upstream((got, res) => {
    if (got.url.startsWith('/api/workers/register')) return json(res, 201, { ok: true, worker: { id: 'w1', kind: 'desktop', name: 'pc', org_id: 'o1' } });
    if (got.url.includes('/lease')) { res.writeHead(204); return res.end(); }
    if (got.url.includes('/screenshots/')) return json(res, 201, { ok: true, key: 'r/step-001.png', url: '/api/screenshots/r/step-001.png', bytes: got.body.length });
    if (got.url.startsWith('/api/echo')) return json(res, 200, { ok: true, url: got.url, auth: got.headers.authorization, type: got.headers['content-type'] });
    json(res, 404, { ok: false, error: 'Not found here' });
  });
  // What the relay itself hands on (Node's fetch, which stands in for the app's network
  // stack here, adds headers of its own after that).
  const handedOn = [];
  const relay = createNetRelay({ fetch: (url, init) => { handedOn.push(Object.keys(init.headers).map(h => h.toLowerCase()).sort()); return fetch(url, init); }, apiUrl: () => `${platform.url}/`, secret: 's3cret' });
  const port = await relay.start();
  try {
    assert.equal(relay.apiBase(), `http://127.0.0.1:${port}/s3cret`);
    // The engine's own client, as it is used: register, lease (nothing to do), a picture.
    const api = createApi(relay.apiBase(), 'qa_worker_key');
    const reg = await api.register({ name: 'pc', kind: 'desktop', hostname: 'pc', capabilities: { engines: ['chromium'] } });
    assert.equal(reg.worker.id, 'w1');
    assert.equal(await api.lease('w1'), null, 'a 204 stays a 204');
    const picture = randomBytes(1024 * 1024);
    const up = await api.uploadScreenshot('j1', 'step-001.png', picture, 'image/png');
    assert.equal(up.bytes, picture.length);
    const sent = platform.seen.find(s => s.url.includes('/screenshots/'));
    assert.ok(sent.body.equals(picture), 'a picture arrives byte for byte');
    assert.deepEqual([sent.method, sent.url, sent.headers.authorization, sent.headers['content-type']], ['POST', '/api/workers/jobs/j1/screenshots/step-001.png', 'Bearer qa_worker_key', 'image/png']);
    assert.equal(platform.seen[0].url, '/api/workers/register');
    // Only what the platform needs goes on. Node's fetch adds `sec-fetch-mode`, which the
    // app's network stack refuses to send for anybody else (the first build of this failed on it).
    assert.deepEqual(handedOn[0], ['accept', 'authorization', 'content-type']);
    const fenced = await fetch(`${relay.apiBase()}/api/echo`, { method: 'POST', headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json', 'X-Job-Id': 'j1', 'X-Job-Attempt': '2', Cookie: 'a=b', 'Sec-Fetch-Site': 'none' }, body: '{}' });
    assert.equal(fenced.status, 200);
    assert.deepEqual(handedOn.at(-1), ['accept', 'authorization', 'content-type', 'x-job-attempt', 'x-job-id']);
    const last = platform.seen.at(-1).headers;
    assert.deepEqual([last['x-job-id'], last['x-job-attempt'], last.cookie], ['j1', '2', undefined]);
    assert.deepEqual(JSON.parse(platform.seen[0].body).capabilities, { engines: ['chromium'] });
    // The query goes along, and the platform's own refusal comes back as its own.
    const echo = await (await fetch(`${relay.apiBase()}/api/echo?since=2026-11-23T10%3A00%3A00Z&cloud=1`, { headers: { Authorization: 'Bearer t' } })).json();
    assert.equal(echo.url, '/api/echo?since=2026-11-23T10%3A00%3A00Z&cloud=1');
    const missing = await fetch(`${relay.apiBase()}/api/nothing`);
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).error, 'Not found here');
    await assert.rejects(api.heartbeatWorker('w1', {}), /Not found here/);
  } finally { await relay.stop(); await platform.close(); }
});

test('it is not an open door: no secret, nothing; and it calls the platform and the browser builds only', async () => {
  const platform = await upstream((got, res) => json(res, 200, { ok: true }));
  const relay = createNetRelay({ fetch, apiUrl: () => platform.url, secret: 'abc', mirrors: [platform.url] });
  const port = await relay.start();
  try {
    for (const p of ['/', '/api/workers', '/wrong/api/workers', '/abcd/api/workers', '/abc', '/abc/other/thing', '/abc/apiary']) {
      const r = await fetch(`http://127.0.0.1:${port}${p}`);
      assert.equal(r.status, 404, p);
      assert.equal(await r.text(), '', p);
    }
    assert.equal(platform.seen.length, 0, 'nothing of that went anywhere');
    assert.equal((await fetch(`http://127.0.0.1:${port}/abc/pw/builds/x.zip`, { method: 'POST', body: 'x' })).status, 405);
    assert.equal((await fetch(`http://127.0.0.1:${port}/abc/pw/builds/%2e%2e/secret`)).status, 200, 'an encoded path stays a path on the mirror');
    assert.equal((await fetch(`http://127.0.0.1:${port}/abc/pw/builds/x.zip;rm`)).status, 400, 'not the shape of a build path');
    assert.equal(relay.downloadHost(), `http://127.0.0.1:${port}/abc/pw`);
    assert.deepEqual(downloadEnv(relay), { PLAYWRIGHT_DOWNLOAD_HOST: `http://127.0.0.1:${port}/abc/pw`, NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' });
  } finally { await relay.stop(); await platform.close(); }
  assert.equal(relay.apiBase(), null);
  assert.deepEqual(downloadEnv(relay), {});
  assert.deepEqual(downloadEnv(null), {});
  assert.equal(PLAYWRIGHT_MIRRORS.length, 3);
});

test('a browser build comes from the first mirror that has it, whole and with its size', async () => {
  const build = randomBytes(3 * 1024 * 1024);
  const empty = await upstream((got, res) => { res.writeHead(404); res.end('no'); });
  const full = await upstream((got, res) => {
    if (got.url !== '/builds/chromium/1234/chromium-win64.zip') { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'application/zip', 'content-length': build.length });
    res.end(got.method === 'HEAD' ? undefined : build);
  });
  const relay = createNetRelay({ fetch, apiUrl: () => 'http://127.0.0.1:1', mirrors: ['http://127.0.0.1:1', empty.url, full.url] });
  await relay.start();
  try {
    const r = await fetch(`${relay.downloadHost()}/builds/chromium/1234/chromium-win64.zip`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-length'), String(build.length));
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(build));
    assert.equal(empty.seen.length, 1); assert.equal(full.seen.length, 1);
    const head = await fetch(`${relay.downloadHost()}/builds/chromium/1234/chromium-win64.zip`, { method: 'HEAD' });
    assert.deepEqual([head.status, head.headers.get('content-length')], [200, String(build.length)]);
    // Nowhere to be had: the reason of the last place asked is said.
    const none = await fetch(`${relay.downloadHost()}/builds/firefox/1/firefox.zip`);
    assert.equal(none.status, 502);
    assert.match((await none.json()).error, /^The browser download failed: 127\.0\.0\.1:\d+ answered 404$/);
  } finally { await relay.stop(); await empty.close(); await full.close(); }
});

test('the platform cannot be reached: the engine is told why, in words it logs', async () => {
  const relay = createNetRelay({ fetch: async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'SELF_SIGNED_CERT_IN_CHAIN' } }); }, apiUrl: () => 'https://app.example.test' });
  await relay.start();
  try {
    const api = createApi(relay.apiBase(), 'k');
    await assert.rejects(api.register({ name: 'pc', kind: 'desktop' }), /The desktop app could not reach Replayable: fetch failed \(SELF_SIGNED_CERT_IN_CHAIN\)/);
  } finally { await relay.stop(); }
  const unset = createNetRelay({ fetch, apiUrl: () => null });
  await unset.start();
  try { assert.equal((await fetch(`${unset.apiBase()}/api/x`)).status, 502); } finally { await unset.stop(); }
  assert.equal(failureReason(new Error('boom')), 'boom');
  assert.equal(failureReason(Object.assign(new Error('fetch failed'), { cause: new Error('net::ERR_PROXY_CONNECTION_FAILED') })), 'fetch failed (net::ERR_PROXY_CONNECTION_FAILED)');
});

test('which way the engine takes: the app\'s own when it reaches the platform, its own when only that does, the app\'s when neither', async () => {
  const platform = await upstream((got, res) => json(res, got.url === '/api/auth/config' ? 200 : 404, { ok: true }));
  const good = createNetRelay({ fetch, apiUrl: () => platform.url });
  const broken = createNetRelay({ fetch: async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ERR_INVALID_ARGUMENT' } }); }, apiUrl: () => platform.url });
  await good.start(); await broken.start();
  try {
    assert.deepEqual(await chooseApiBase({ relayBase: good.apiBase(), directBase: `${platform.url}/` }), { base: good.apiBase(), via: 'app', why: null });
    // The relay answers, but its own way out fails: the engine connects as it always did.
    const direct = await chooseApiBase({ relayBase: broken.apiBase(), directBase: platform.url });
    assert.deepEqual([direct.base, direct.via], [platform.url, 'direct']);
    assert.match(direct.why, /could not reach Replayable: fetch failed \(ERR_INVALID_ARGUMENT\)/);
    // Nothing reaches the platform (a company network that stops Node, and the app's path down too):
    // the app's path, whose failures are worded for the log.
    const neither = await chooseApiBase({ relayBase: broken.apiBase(), directBase: 'http://127.0.0.1:1', timeoutMs: 2000 });
    assert.deepEqual([neither.base, neither.via], [broken.apiBase(), 'app']);
    assert.deepEqual(await chooseApiBase({ relayBase: null, directBase: platform.url }), { base: platform.url, via: 'direct', why: 'no relay' });
    // The platform's own 502 (a restart behind its front door) is an answer of the platform: the app's path stands.
    const restarting = await upstream((got, res) => json(res, 502, { ok: false }));
    const through = createNetRelay({ fetch, apiUrl: () => restarting.url });
    await through.start();
    try {
      assert.equal((await fetch(`${through.apiBase()}/api/auth/config`)).headers.get(UNREACHABLE), null);
      assert.equal((await chooseApiBase({ relayBase: through.apiBase(), directBase: restarting.url })).via, 'app');
    } finally { await through.stop(); await restarting.close(); }
  } finally { await good.stop(); await broken.stop(); await platform.close(); }
});
