// The browser's own sign-in box (HTTP 401) is no bot protection, although Akamai shows the same page for
// both; and a shortcut is pressed with the key of the computer the browser is on. In a real browser.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium } from 'playwright';
import { executeJob } from './testExecutor.js';
import { handlePress, keyHere } from './actionHandlers.js';

const DENIED = '<HTML><HEAD><TITLE>Access Denied</TITLE></HEAD><BODY><H1>Access Denied</H1>You don\'t have permission to access "http://x/" on this server.<P>Reference #18.25392017.1797922422.4f18086</BODY></HTML>';
const RIGHT = `Basic ${Buffer.from('qa:right').toString('base64')}`;
let server, base, n = 0;
before(async () => {
  server = http.createServer((q, r) => {
    const inside = q.headers.authorization === RIGHT || q.url === '/open';
    if (q.url === '/refused') r.writeHead(403, { 'Content-Type': 'text/html' });
    else if (!inside) r.writeHead(401, { 'Content-Type': 'text/html', 'WWW-Authenticate': 'Basic realm="Secure Area"' });
    else r.writeHead(200, { 'Content-Type': 'text/html' });
    r.end(q.url === '/plain' && !inside ? '<title>Sign in</title><p>Who are you?</p>' : inside && q.url !== '/refused' ? '<title>In</title><p>Welcome</p>' : DENIED);
  });
  await new Promise(r => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
});
after(() => server.close());
const go = (path) => ({ action_type: 'navigate', url: base + path }), sees = (value) => ({ action_type: 'assert-text-visible', value, code: { waitMs: 300 } });
async function run(steps, extra = {}) {
  const results = [];
  await executeJob({ runId: `si-${++n}`, actions: steps.map((s, i) => ({ id: String(i), sequence: i + 1, ...s })), variables: {}, figmaConfig: null, basicAuth: null, ...extra }, { reporter: { stepResult: async (_r, x) => results.push(x), runStatus: async () => {} }, slot: false });
  return results;
}

test('a site that asks for a name and password says so, is not called bot protection, and is let in with them', async () => {
  const [none, wrong, box, header, refused] = await Promise.all([
    run([go('/'), sees('Welcome')]), run([go('/'), sees('Welcome')], { basicAuth: { username: 'qa', password: 'wrong' } }),
    run([go('/'), sees('Welcome')], { basicAuth: { username: 'qa', password: 'right' } }), run([go('/'), sees('Welcome')], { requestHeaders: { AUTHORIZATION: RIGHT } }), run([go('/refused'), sees('Welcome')]),
  ]);
  assert.match(none[0].errorMessage, /^This site asks for a name and password .*\(it answered 401\).*Request headers/);
  assert.deepEqual(none[0].visualComparison.signInAsked, { scheme: 'basic', sent: false, atStep: 1 });
  assert.equal(none[1].errorMessage, 'Not attempted: the site asked for a name and password at step 1.');
  assert.match(wrong[0].errorMessage, /^This site did not accept the name and password/);
  // `blocked` is what sends a run from a computer to the cloud.
  for (const r of [...none, ...wrong]) { assert.equal(r.status, 'failed'); assert.equal(r.visualComparison?.blocked, undefined); assert.ok(!/automated browser|Akamai/.test(r.errorMessage)); }
  for (const r of [...box, ...header]) assert.equal(r.status, 'passed', r.errorMessage);
  assert.equal(refused[0].visualComparison.blocked.vendor, 'Akamai Bot Manager');
  assert.match(refused[1].errorMessage, /^Not attempted: the site blocked/);
});
test('an ordinary 401 page still opens; a step that fails on it says why, and the run goes on', async () => {
  const r = await run([go('/plain'), sees('Who are you?'), sees('Welcome'), go('/open'), sees('Welcome')]);
  assert.deepEqual(r.map(x => x.status), ['passed', 'passed', 'failed', 'passed', 'passed']);
  assert.match(r[2].errorMessage, /^This site asks for a name and password/);
});
test('a shortcut is Cmd on a Mac and Ctrl on Windows and Linux; other keys and steps from code stay as they are', async () => {
  for (const [key, mac, off] of [['ControlOrMeta+k', 'Meta+k', 'Control+k'], ['Meta+k', 'Meta+k', 'Control+k'], ['Ctrl+Shift+k', 'Meta+Shift+k', 'Control+Shift+k'], ['Control+k', 'Control+k', 'Control+k'], ['Control+Meta+f', 'Control+Meta+f', 'Control+Meta+f'], ['Shift+Enter', 'Shift+Enter', 'Shift+Enter']]) {
    assert.equal(keyHere(key, true), mac, key); assert.equal(keyHere(key, false), off, key);
  }
  const b = await chromium.launch();
  try {
    const pressed = async (platform, action) => {
      const p = await b.newPage();
      if (platform) await p.addInitScript((v) => Object.defineProperty(Navigator.prototype, 'platform', { get: () => v }), platform);
      await p.goto(`${base}/open`); await p.evaluate(() => { window.got = []; addEventListener('keydown', e => { if (e.key.length === 1) got.push(`${e.metaKey ? 'cmd ' : ''}${e.ctrlKey ? 'ctrl ' : ''}${e.key}`); }); });
      await handlePress(p, { action_type: 'press', ...action });
      const got = await p.evaluate(() => window.got[0]); await p.close(); return got;
    };
    for (const value of ['ControlOrMeta+k', 'Meta+k']) {
      for (const platform of ['Linux x86_64', 'Win32']) assert.equal(await pressed(platform, { value }), 'ctrl k', `${value} on ${platform}`);
      assert.equal(await pressed('MacIntel', { value }), 'cmd k');
    }
    assert.equal(await pressed('Linux x86_64', { value: 'Meta+k', code: { src: ['a:1'] } }), 'cmd k');
    // On this very computer the shortcut does its work: all the text is selected.
    const p = await b.newPage(); await p.setContent('<input id="i" value="hello">'); await p.focus('#i'); await p.evaluate(() => i.setSelectionRange(0, 0));
    await handlePress(p, { action_type: 'press', value: 'ControlOrMeta+a' });
    assert.equal(await p.evaluate(() => i.selectionEnd - i.selectionStart), 5);
  } finally { await b.close(); }
});
