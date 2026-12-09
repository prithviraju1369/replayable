// Cypress's be.visible on a step that came from a Cypress file (`code.seen`, 2026-12-05): an element that
// is transparent (opacity 0), or inside one that is, is not shown. 0.01 is. The walk goes out of a shadow
// root and stops before the body. The same steps without the word come out as before.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium } from 'playwright';
import { findByCode, anyShown, everyShown, transparent, handlesOf } from './codeLocator.js';
import { assertElementVisible, assertElementNotVisible } from './assertHandlers.js';
import { executeJob } from './testExecutor.js';
import { compileSteps, habitsOf } from '../../../backend/src/lib/codeImport/compile.js';
import { HABITS } from '../../../backend/src/lib/codeImport/format.js';
import { unrollBlocks } from '../../../backend/src/lib/stepBlocks.js';

const PAGE = `<!doctype html><html><head><title>Shop</title><style>.box { width: 80px; height: 20px }</style></head><body>
<h1 id="title">Shop</h1>
<div id="zero" class="box" style="opacity:0">Zero</div>
<div id="wrap" style="opacity:0"><div id="child" class="box">Child</div></div>
<div id="faint" class="box" style="opacity:0.01">Faint</div>
<div class="pair box" data-n="1" style="opacity:0">One</div><div class="pair box" data-n="2">Two</div>
<div class="ghost box" style="opacity:0">G1</div><div class="ghost box" style="opacity:0">G2</div>
<div id="fade" class="box" style="opacity:0">Fade</div>
<div id="toast" class="box" style="opacity:0">Saved</div>
<div id="host" style="opacity:0"></div>
<script>document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<button id="deep">Deep</button>';</script>
</body></html>`;
// A snippet that keeps the page transparent while it loads (anti-flicker): nothing in it is hidden.
const LOADING = '<!doctype html><html style="opacity:0"><body style="opacity:0"><p id="p">Hello</p></body></html>';

let server, base, browser;
before(async () => {
  server = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/html'); res.end(req.url.startsWith('/loading') ? LOADING : PAGE); });
  await new Promise(r => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await new Promise(r => server.close(r)); });
const onPage = async (fn, path = '/') => { const page = await browser.newPage(); try { await page.goto(base + path); return await fn(page); } finally { await page.close(); } };

const step = (css, more = {}) => ({ action_type: 'assert-element-visible', code: { locator: { css }, key: 'k', shown: css, always: true, seen: true, ...more } });
const plain = (css, more = {}) => { const s = step(css, more); delete s.code.seen; return s; };
const found = (page, s, ms = 600) => findByCode(page, s, { timeoutMs: ms }).then(f => f.handle.evaluate(el => el.id || el.dataset.n), e => e.message);

test('an element at opacity 0, or inside one, cannot be seen; at 0.01 it can; without the word all are shown as before', async () => onPage(async (page) => {
  assert.equal(await found(page, step('#zero')), 'Element not found within 600ms with the code\'s own locator (#zero): it is on the page but cannot be seen: it is transparent');
  assert.match(await found(page, step('#child')), /it is on the page but cannot be seen: it is transparent$/, 'its parent is transparent');
  assert.match(await found(page, step('#deep')), /it is on the page but cannot be seen: it is transparent$/, 'the host of its shadow root is transparent');
  assert.equal(await found(page, step('#faint')), 'faint');
  assert.equal(await found(page, step('#title')), 'title');
  for (const css of ['#zero', '#child', '#deep', '#faint']) assert.equal(await found(page, plain(css)), css.slice(1), `${css} without the word`);
  const [zero] = await handlesOf(page, { css: '#zero' }, step('#zero'));
  assert.equal(await transparent(zero), true);
  await page.evaluate(() => document.getElementById('zero').remove());
  assert.equal(await transparent(zero), false, 'an element that went away');
}));

test('of several, the first that can be seen is taken; when none can, it says so', async () => onPage(async (page) => {
  assert.equal(await found(page, step('.pair')), '2');
  assert.equal(await found(page, plain('.pair')), '1', 'without the word, the first on the screen as before');
  assert.match(await found(page, step('.ghost')), /\(\.ghost\): 2 are on the page and none can be seen: they are transparent$/);
  await page.evaluate(() => { document.querySelector('.ghost').style.display = 'none'; });
  assert.match(await found(page, step('.ghost')), /\(\.ghost\): 2 are on the page and none can be seen: 1 of them is transparent$/);
  // Each of them: a transparent one is one that is not shown.
  assert.match(await everyShown(page, step('.pair', { each: true }), 400).then(() => null, e => e.message), /finds 2 elements, and 1 of them is not shown: each of them should be$/);
  assert.equal(await everyShown(page, plain('.pair', { each: true }), 400).then(() => null, e => e.message), null);
}));

test('what fades in is waited for, within the check\'s one time', async () => onPage(async (page) => {
  await page.evaluate(() => setTimeout(() => { document.getElementById('fade').style.opacity = '1'; }, 300));
  const t = Date.now();
  const r = await assertElementVisible(page, step('#fade'));
  assert.ok(Date.now() - t >= 250, 'it waited');
  assert.equal(r.selectorUsed, '#fade');
  // One that never comes fails once the check's ten seconds are up, not after a lookup and a wait.
  const t2 = Date.now();
  await assert.rejects(assertElementVisible(page, step('#zero')), /\(#zero\): it is on the page but cannot be seen: it is transparent$/);
  assert.ok(Date.now() - t2 < 12000, `${Date.now() - t2} ms`);
}));

test('not shown: a transparent toast that stays in the page is not shown; without the word it is, as before', async () => onPage(async (page) => {
  await assertElementNotVisible(page, step('#toast'));
  assert.deepEqual(await anyShown(page, { css: '#toast' }, step('#toast')), { shown: false, matches: 1 });
  assert.deepEqual(await anyShown(page, { css: '#toast' }, plain('#toast')), { shown: true, matches: 1 });
  assert.deepEqual(await anyShown(page, { css: '.pair' }, step('.pair')), { shown: true, matches: 2 }, 'one of them can be seen');
}));

test('a page kept transparent while it loads hides nothing: the walk stops before the body', async () => onPage(async (page) => {
  assert.equal(await found(page, step('#p')), 'p');
  assert.deepEqual(await anyShown(page, { css: '#p' }, step('#p')), { shown: true, matches: 1 });
}, '/loading'));

// ── Whole tests, through the engine ──────────────────────────────────────────
let runs = 0;
const run = async (steps, framework) => {
  // A file checked by this kit (an earlier kit's file keeps the steps it had: backend seen.test.js).
  const { rows, lost } = compileSteps(steps, { habits: habitsOf(framework, { habits: HABITS }), settings: { BASE: base } });
  assert.deepEqual(lost, []);
  const actions = unrollBlocks(rows.map((r, i) => ({ id: `s${i + 1}`, ...r, pieces: undefined }))).actions;
  const results = [];
  await executeJob({ runId: `seen-${++runs}`, actions, variables: {}, figmaConfig: null, basicAuth: null }, { reporter: { stepResult: async (_r, x) => results.push(x), runStatus: async () => {} }, slot: false });
  return results.slice(1).map(x => (x.status === 'failed' ? x.errorMessage : x.status));
};

test('a test from a Cypress file judges transparent as Cypress does; the same test from Playwright as before', async () => {
  const steps = [{ open: '{{BASE}}/' }, { check: 'shown', on: { css: '#zero' } }, { check: 'notShown', on: { css: '#toast' } }, { check: 'shown', on: { css: '.pair' } },
    { check: 'anyOf', checks: [{ check: 'shown', on: { css: '#child' } }, { check: 'title', is: 'Nope' }] }, { ifShown: { css: '#zero' }, steps: [{ check: 'shown', on: { css: '#title' } }] }];
  const [cypress, playwright] = await Promise.all([run(steps, 'cypress'), run(steps, 'playwright')]);
  assert.match(cypress[0], /\(#zero\): it is on the page but cannot be seen: it is transparent$/);
  assert.deepEqual(cypress.slice(1, 3), ['passed', 'passed']);
  assert.match(cypress[3], /^None of the 2 is so: \(1\) .*cannot be seen: it is transparent; \(2\) /);
  // A condition is jQuery's, which does not look at opacity: the check in it runs.
  assert.deepEqual(cypress.slice(4).filter(x => x !== 'passed'), []);
  assert.ok(cypress.length >= 6);
  assert.equal(playwright[0], 'passed');
  assert.match(playwright[1], /^It is shown on the page, but it should not be$/);
  // Playwright's own rule: a locator that finds two is refused.
  assert.match(playwright[2], /\(\.pair\) finds 2 elements, and the code would refuse that/);
  assert.deepEqual(playwright.slice(3).filter(x => x !== 'passed'), []);
});
