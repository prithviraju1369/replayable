import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { notOpenable } from './openableAddress.js';
import { checkDestination, attachEgressGuard } from './egressGuard.js';
import { executeJob } from './testExecutor.js';

const REFUSED = ['file:///etc/passwd', ' file:///etc/passwd', '\tFILE:///etc/passwd', 'fi\nle:///etc/passwd', 'file:/etc/passwd', 'file://localhost/etc/passwd', 'view-source:file:///etc/passwd', 'view-source:https://x.test/', 'chrome://version', 'javascript:alert(1)', 'filesystem:http://x.test/a', 'ftp://x.test/', 'C:\\Windows\\win.ini', 'about:config', 'resource://gre/', 'jar:file:///a!/b', 'intent://x', 'ws://x.test', 'file://[bad', ' \u0001file://[bad', 'fi\tle://[bad', 'view-source:http://[bad', 'javascript://%'];
const OPENED = ['https://shop.test/', 'HTTP://shop.test', ' https://shop.test/a?b#c', 'about:blank', 'data:text/html,hi', 'blob:https://x.test/1', '{{BASE_URL}}/cart', 'http://[bad', 'https://a b/', '/cart', 'shop.test', '', null, undefined];

test('a step opens web pages and nothing else', () => {
  for (const u of REFUSED) assert.match(String(notOpenable(u)), /A test opens web pages/, JSON.stringify(u));
  for (const u of OPENED) assert.equal(notOpenable(u), null, JSON.stringify(u));
  // The sentence says nothing of the address, which may hold a secret value of the run.
  for (const u of ['hunter2:secret-value', 'file:///secret-value', 'secret-value:x', `${'x'.repeat(200)}:secret-value`]) { const said = notOpenable(u); assert.ok(said && !/hunter2|secret|xxx/.test(said), said); }
});

test('the cloud\'s guard lets nothing but web requests, and what is in the browser itself, through', async () => {
  for (const u of ['file:///etc/passwd', 'ftp://x.test/', 'view-source:file:///a', 'filesystem:http://x/a', 'chrome://version', 'not an address']) assert.equal((await checkDestination(u)).blocked, true, u);
  for (const u of ['data:text/html,a', 'blob:https://x.test/1', 'about:blank', 'chrome-error://chromewebdata/']) assert.equal((await checkDestination(u)).blocked, false, u);
});

let dir, file, server, base;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openable-')); file = path.join(dir, 'note.txt'); fs.writeFileSync(file, 'what is on this computer');
  server = http.createServer((q, r) => { if (q.url === '/redirect') { r.writeHead(302, { Location: String(pathToFileURL(file)) }); return r.end(); } r.setHeader('Content-Type', 'text/html'); r.end(`<a id="a" href="${pathToFileURL(file)}">x</a><a id="b" target="_blank" href="${pathToFileURL(file)}">y</a><iframe src="${pathToFileURL(file)}"></iframe><button id="go" onclick="location.href='${pathToFileURL(file)}'">go</button>`); });
  await new Promise(r => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
});
after(async () => { fs.rmSync(dir, { recursive: true, force: true }); await new Promise(r => server.close(r)); });

const run = async (steps) => {
  const out = [];
  await executeJob({ runId: `openable-${Math.random()}`, variables: { WHERE: String(pathToFileURL(file)) }, figmaConfig: null, basicAuth: null, actions: steps.map((a, i) => ({ id: `s${i}`, sequence: i + 1, ...a })) }, { slot: false, reporter: { stepResult: async (_r, x) => out.push(x), runStatus: async () => {} } });
  return out;
};
test('no way of writing the address, and no step before it, makes a run show a file', async () => {
  const url = String(pathToFileURL(file));
  const read = { action_type: 'assert-text-visible', value: 'what is on this computer' };
  for (const a of [url, `  ${url.toUpperCase().replace(/^FILE:.*/, m => m.replace(/^FILE:/, 'FILE:'))}`.replace(/ ?FILE:.*/, ` FILE:${url.slice(5)}`), `view-source:${url}`, '{{WHERE}}']) {
    const out = await run([{ action_type: 'navigate', url: `${base}/` }, { action_type: 'navigate', url: a }, read]);
    assert.deepEqual(out.map(o => o.status), ['passed', 'failed', 'failed'], a);
    assert.match(out[1].errorMessage, /A test opens web pages/);
    assert.ok(!JSON.stringify(out).includes('what is on this computer is'), a);
  }
  // A page cannot lead there either.
  for (const first of [{ action_type: 'click', locator_value_1: '#a' }, { action_type: 'click', locator_value_1: '#go' }]) {
    const out = await run([{ action_type: 'navigate', url: `${base}/` }, first, read]);
    assert.equal(out[2].status, 'failed');
  }
  assert.equal((await run([{ action_type: 'navigate', url: `${base}/redirect` }, read]))[1].status, 'failed');
});

test('with the guard on, a browser that is told to open a file is stopped too', async () => {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext(); await attachEgressGuard(context, { log: { warn() {} } });
    const page = await context.newPage();
    await assert.rejects(page.goto(String(pathToFileURL(file))), /ERR_BLOCKED_BY_CLIENT/);
    const other = await context.newPage();
    await other.goto('data:text/html,<b>fine</b>'); assert.equal(await other.textContent('b'), 'fine');
  } finally { await browser.close(); }
});

test('the server\'s copy is the same text', () => {
  const own = fs.readFileSync(new URL('./openableAddress.js', import.meta.url), 'utf8');
  const server = new URL('../../../backend/src/lib/openableAddress.js', import.meta.url);
  if (fs.existsSync(server)) assert.equal(fs.readFileSync(server, 'utf8'), own);
});
