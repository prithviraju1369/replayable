// The tests of a batch plan's group go on in one browser on this computer, each from what the one
// before it ended with, sessionStorage too, through the whole run loop (groupSession.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
process.env.SCREENSHOTS_DIR = path.join(os.tmpdir(), `qa-group-${process.pid}`);
const { executeJob } = await import('./testExecutor.js');
const { keptCount, closeAllKept, keepForNext, takeKept } = await import('./groupSession.js');

let server, base;
before(async () => {
  server = http.createServer((req, res) => {
    const signedIn = /(?:^|; )sid=ok-42/.test(req.headers.cookie || '');
    res.setHeader('Content-Type', 'text/html');
    if (req.url === '/login') { res.setHeader('Set-Cookie', 'sid=ok-42; Path=/; HttpOnly'); res.end(`<p id="order">ORD-7</p><script>sessionStorage.setItem('cart','3 items')</script>`); return; }
    if (req.url === '/account') { res.end(`<p id="who">${signedIn ? 'Signed in' : 'Signed out'}</p><p id="cart"></p><script>document.getElementById('cart').textContent = sessionStorage.getItem('cart') || 'empty'</script>`); return; }
    res.end('<p>home</p>');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://localhost:${server.address().port}`;
});
after(async () => { await closeAllKept(); await new Promise(r => server.close(r)); });

const C = (css) => ({ locator: { css }, key: 'k', shown: 'x', always: true });
const step = (action_type, css, value = null) => ({ action_type, value: value == null || typeof value === 'string' ? value : JSON.stringify(value), ...(css ? { code: C(css) } : {}) });
const says = (css, value) => step('assert-element-has', css, { target: css, rules: [{ kind: 'text', op: 'equals', value }] });
async function run(steps, extra = {}) {
  const actions = steps.map((a, i) => ({ id: `s${i + 1}`, sequence: i + 1, ...a }));
  const results = []; let status = null;
  await executeJob({ runId: `gr-${Math.random().toString(36).slice(2)}`, actions, variables: {}, ...extra }, {
    reporter: { stepResult: async (_r, res) => { results.push(res); }, runStatus: async (_r, s) => { status = s; }, networkLog: async () => {}, handover: async () => { throw new Error('a group hands nothing to the platform'); } },
  });
  return { status, failures: results.filter(r => r.status !== 'passed').map(r => `${r.sequence}: ${r.errorMessage}`) };
}

test('a group: the next test goes on signed in, with session storage, values and the page, even after a failed test', async () => {
  const key = `g-${Date.now()}`;
  const first = await run([{ action_type: 'navigate', url: `${base}/login` }, step('remember', '#order', { name: 'ORDER_ID', from: 'text' })], { keep: { key, pos: 0, last: false } });
  assert.deepEqual(first.failures, []);
  assert.equal(keptCount(), 1, 'the browser stays open for the next test');
  // A failed test of the group: the next one still goes on from it.
  const second = await run([{ action_type: 'navigate', url: `${base}/account` }, says('#who', 'Someone else')], { keep: { key, pos: 1, last: false } });
  assert.equal(second.status, 'failed');
  assert.equal(keptCount(), 1);
  // No "Go to" of its own: it starts on the page the test before ended on.
  const third = await run([says('#who', 'Signed in'), says('#cart', '3 items'), { action_type: 'navigate', url: `${base}/?o={{ORDER_ID}}` }, step('assert-page', null, { what: 'address', op: 'contains', value: 'o=ORD-7' })], { keep: { key, pos: 2, last: true } });
  assert.deepEqual(third.failures, []);
  assert.equal(keptCount(), 0, 'the last test of the group closes the browser');
  // Alone, nothing is carried.
  const alone = await run([{ action_type: 'navigate', url: `${base}/account` }, says('#who', 'Signed out'), says('#cart', 'empty')]);
  assert.deepEqual(alone.failures, []);
});

test('another group never starts from this one', async () => {
  await run([{ action_type: 'navigate', url: `${base}/login` }], { keep: { key: 'group-a', pos: 0, last: false } });
  const other = await run([{ action_type: 'navigate', url: `${base}/account` }, says('#who', 'Signed out')], { keep: { key: 'group-b', pos: 1, last: true } });
  assert.deepEqual(other.failures, []);
  assert.equal(keptCount(), 1);
  await closeAllKept();
});

test('a kept browser nobody comes for is closed after a while', async () => {
  let closed = false;
  keepForNext('idle', { browser: { close: async () => { closed = true; } }, engine: 'chromium', state: null }, { idleMs: 20 });
  await new Promise(r => setTimeout(r, 60));
  assert.equal(closed, true);
  assert.equal(takeKept('idle'), null);
});
