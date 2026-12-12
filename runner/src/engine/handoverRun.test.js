// A run hands on its sign-in and remembered values, and the next run starts from them, in a
// real browser through the whole run loop (handover.js, part 2 of helpers and batch order).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
process.env.SCREENSHOTS_DIR = path.join(os.tmpdir(), `qa-handover-${process.pid}`);
const { executeJob } = await import('./testExecutor.js');

let server, base;
before(async () => {
  server = http.createServer((req, res) => {
    const signedIn = /(?:^|; )sid=ok-42/.test(req.headers.cookie || '');
    res.setHeader('Content-Type', 'text/html');
    if (req.url === '/login') { res.setHeader('Set-Cookie', 'sid=ok-42; Path=/; HttpOnly'); res.end(`<p id="order">ORD-7</p><script>localStorage.setItem('theme','dark')</script>`); return; }
    if (req.url === '/account') { res.end(`<p id="who">${signedIn ? 'Signed in' : 'Signed out'}</p><p id="theme"></p><script>document.getElementById('theme').textContent = localStorage.getItem('theme') || 'none'</script>`); return; }
    res.end('<p>home</p>');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://localhost:${server.address().port}`;
});
after(() => new Promise(r => server.close(r)));

const C = (css) => ({ locator: { css }, key: 'k', shown: 'x', always: true });
const step = (action_type, css, value = null) => ({ action_type, value: value == null || typeof value === 'string' ? value : JSON.stringify(value), ...(css ? { code: C(css) } : {}) });
const says = (css, value) => step('assert-element-has', css, { target: css, rules: [{ kind: 'text', op: 'equals', value }] });
async function run(steps, extra = {}) {
  const actions = steps.map((a, i) => ({ id: `s${i + 1}`, sequence: i + 1, ...a }));
  const results = []; let handed = null; let status = null;
  await executeJob({ runId: `ho-${Math.random().toString(36).slice(2)}`, actions, variables: {}, ...extra }, {
    reporter: { stepResult: async (_r, res) => { results.push(res); }, runStatus: async (_r, s) => { status = s; }, networkLog: async () => {}, handover: async (_r, h) => { handed = h; } },
  });
  return { status, handed, failures: results.filter(r => r.status !== 'passed').map(r => `${r.sequence}: ${r.errorMessage}`) };
}

test('a passed run hands on; the next run starts signed in with its values', async () => {
  const first = await run([{ action_type: 'navigate', url: `${base}/login` }, step('remember', '#order', { name: 'ORDER_ID', from: 'text' })], { handOn: true });
  assert.deepEqual(first.failures, []);
  assert.equal(first.status, 'completed');
  assert.deepEqual(first.handed.values, { ORDER_ID: 'ORD-7' });
  assert.deepEqual(first.handed.cookies.map(c => c.name), ['sid']);
  assert.equal(first.handed.origins[0].localStorage[0].value, 'dark');

  const next = await run([{ action_type: 'navigate', url: `${base}/account` }, says('#who', 'Signed in'), says('#theme', 'dark'), says('#who', 'Signed in'), { action_type: 'navigate', url: `${base}/?o={{ORDER_ID}}` }, step('assert-page', null, { what: 'address', op: 'contains', value: 'o=ORD-7' })], { handover: first.handed });
  assert.deepEqual(next.failures, []);
  assert.equal(next.handed, null, 'a run asked for nothing hands on nothing');

  const alone = await run([{ action_type: 'navigate', url: `${base}/account` }, says('#who', 'Signed out')]);
  assert.deepEqual(alone.failures, [], 'without a handover the run starts signed out');
});

test('a failed run hands on nothing', async () => {
  const out = await run([{ action_type: 'navigate', url: `${base}/login` }, says('#order', 'something else')], { handOn: true });
  assert.equal(out.status, 'failed');
  assert.equal(out.handed, null);
});

test('a test recorded after a helper, with no "Go to" of its own, continues on the page the helper ended on', async () => {
  const helper = await run([{ action_type: 'navigate', url: `${base}/login` }, { action_type: 'navigate', url: `${base}/account` }, says('#who', 'Signed in')], { handOn: true });
  assert.deepEqual(helper.failures, []);
  assert.equal(helper.handed.url, `${base}/account`);
  // Its steps carry the page they were recorded on, as recorded steps do.
  const next = await run([{ ...says('#who', 'Signed in'), url: `${base}/account` }, { ...says('#theme', 'dark'), url: `${base}/account` }], { handover: helper.handed });
  assert.deepEqual(next.failures, []);
});
