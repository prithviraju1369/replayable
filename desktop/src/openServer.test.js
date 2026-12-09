import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOpenServer, isSafePath, isTrustedOrigin } from './openServer.js';

const EXT = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';

test('isSafePath accepts dashboard paths and refuses URLs, protocol-relative and traversal', () => {
  assert.equal(isSafePath('/sessions/1b51232c'), true);
  assert.equal(isSafePath('/runs/x/results?tab=spacing'), true);
  for (const bad of ['https://evil.test/', '//evil.test', '/\\evil', 'sessions/1', '/a/../b', '/a b', '', null, '/'.padEnd(2001, 'a')]) assert.equal(isSafePath(bad), false, String(bad));
});

test('isTrustedOrigin only accepts a Chrome extension origin', () => {
  assert.equal(isTrustedOrigin(EXT), true);
  for (const bad of ['http://localhost:3000', 'https://evil.test', 'chrome-extension://short', undefined, '']) assert.equal(isTrustedOrigin(bad), false, String(bad));
});

test('the endpoint answers health to anyone, opens only for the extension, and validates the path', async () => {
  const opened = [];
  const srv = createOpenServer({ port: 0, version: '1.2.3', dashboardUrl: () => 'http://localhost:3000', onOpen: (p) => opened.push(p) });
  const port = await srv.start();
  const base = `http://127.0.0.1:${port}`;
  const health = await (await fetch(`${base}/health`)).json();
  assert.deepEqual(health, { ok: true, app: 'Replayable', version: '1.2.3', dashboardUrl: 'http://localhost:3000' });
  const asGet = await fetch(`${base}/open?path=/sessions/1`, { headers: { Origin: EXT } });
  assert.equal(asGet.status, 404, 'GET never opens: Chrome sends no Origin on GET, so it cannot be trusted');
  const refused = await fetch(`${base}/open?path=/sessions/1`, { method: 'POST', headers: { Origin: 'https://evil.test' } });
  assert.equal(refused.status, 403);
  assert.equal(refused.headers.get('access-control-allow-origin'), null);
  const bad = await fetch(`${base}/open?path=https://evil.test`, { method: 'POST', headers: { Origin: EXT } });
  assert.equal(bad.status, 400);
  const ok = await fetch(`${base}/open?path=/sessions/1`, { method: 'POST', headers: { Origin: EXT } });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('access-control-allow-origin'), EXT);
  assert.deepEqual(opened, ['/sessions/1']);
  await srv.stop();
});
