// A click the code makes by script (`code.how.script`, 2026-12-06): the element's own click(), as
// executeScript("arguments[0].click()") or dispatchEvent("click") do it. No mouse is in it, so a
// layer over the element takes nothing and an element that is in the page but not shown is clicked.
// A forced click stays what it was: a real click at the element's place, which a layer over it gets.
// A step without the word clicks as before.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium } from 'playwright';
import { handleClick } from './actionHandlers.js';
import { clickInPage, isScripted } from './browserSteps.js';
import { executeJob } from './testExecutor.js';
import { compileSteps, habitsOf } from '../../../backend/src/lib/codeImport/compile.js';
import { HABITS } from '../../../backend/src/lib/codeImport/format.js';

// A button with a layer over all of it; one that is in the page and not shown; three of a kind; a
// shape that has no click() of its own; a link.
const PAGE = `<!doctype html><html><head><title>Shop</title></head><body style="margin:0">
<button id="save" style="position:absolute;left:20px;top:20px;width:120px;height:40px">Save</button>
<div id="layer" style="position:absolute;left:0;top:0;width:400px;height:200px;background:rgba(0,0,0,.3)"></div>
<button id="hidden" style="display:none">Hidden</button>
<div style="position:absolute;top:220px"><button class="row">1</button><button class="row">2</button><button class="row" style="display:none">3</button></div>
<svg style="position:absolute;top:260px" width="40" height="40"><circle id="dot" cx="20" cy="20" r="18"></circle></svg>
<a id="next" href="/next" style="position:absolute;top:320px">Next</a>
<p id="log" style="position:absolute;top:360px"></p>
<script>
  const log = [];
  const say = (what) => { log.push(what); document.getElementById('log').textContent = log.join(', '); window.said = log; };
  for (const id of ['save', 'layer', 'hidden', 'dot']) document.getElementById(id).addEventListener('click', (e) => say(id + (e.isTrusted ? ' by the mouse' : ' by script')));
  for (const b of document.querySelectorAll('.row')) b.addEventListener('click', () => say('row ' + b.textContent));
  // Presses only. A move is not counted: Chromium sends one of its own when the page changes under the
  // place its pointer stands at (on Linux that place is the page's corner, under the layer here).
  window.presses = 0; for (const kind of ['pointerdown', 'mousedown', 'mouseup']) document.addEventListener(kind, () => { window.presses++; }, true);
</script></body></html>`;

let server, base, browser;
before(async () => {
  server = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/html'); res.end(req.url.startsWith('/next') ? '<!doctype html><title>Next</title><h1 id="there">Next</h1>' : PAGE); });
  await new Promise(r => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await new Promise(r => server.close(r)); });
const onPage = async (work) => { const page = await browser.newPage(); try { await page.goto(base); return await work(page); } finally { await page.close(); } };
const click = (css, how) => ({ id: 'a', sequence: 1, action_type: 'click', code: { locator: { css }, key: 'k', shown: css, always: true, ...(how ? { how } : {}) } });
const said = (page) => page.evaluate(() => window.said || []);

test('a click by script reaches a button that a layer covers; a forced click is the mouse\'s, and the layer gets it', async () => onPage(async (page) => {
  assert.equal(isScripted(click('#save', { script: true })), true);
  assert.equal(isScripted(click('#save', { force: true })), false);
  await handleClick(page, click('#save', { script: true }));
  assert.deepEqual(await said(page), ['save by script']);
  assert.equal(await page.evaluate(() => window.presses), 0, 'no mouse was pressed');
  await handleClick(page, click('#save', { force: true }));
  assert.deepEqual(await said(page), ['save by script', 'layer by the mouse'], 'forced: a real click at its place, as before');
  assert.equal(await page.evaluate(() => window.presses), 3, 'and that one is a press of the mouse: pointer down, mouse down, mouse up');
}));

test('by script an element that is in the page and not shown is clicked; one that is not in the page fails the step', async () => onPage(async (page) => {
  await handleClick(page, click('#hidden', { script: true }));
  assert.deepEqual(await said(page), ['hidden by script']);
  const gone = { ...click('#nowhere', { script: true }) };
  gone.code.within = 1000;
  await assert.rejects(handleClick(page, gone), /nothing on the page matches it/);
}));

test('each of them by script, in their order, the one not shown too; a shape without a click() of its own is sent the click', async () => onPage(async (page) => {
  await handleClick(page, click('.row', { script: true, all: true }));
  assert.deepEqual(await said(page), ['row 1', 'row 2', 'row 3']);
  assert.equal(await page.evaluate(() => typeof document.getElementById('dot').click), 'undefined', 'the case: an SVG shape has no click()');
  await handleClick(page, click('#dot', { script: true }));
  assert.equal((await said(page)).at(-1), 'dot by script');
  // The function by itself, as the page runs it.
  await page.evaluate(clickInPage, await page.$('#hidden'));
  assert.equal((await said(page)).at(-1), 'hidden by script');
}));

test('a click by script on a link goes where the link goes', async () => onPage(async (page) => {
  await handleClick(page, click('#next', { script: true }));
  await page.waitForURL('**/next');
  assert.equal(await page.title(), 'Next');
}));

test('from a file: { "click": …, "script": true } is that click in a run, for every framework; "force" compiles as it did', async () => {
  const rows = (framework, step) => compileSteps([{ open: `${base}/` }, step, { check: 'text', on: { css: '#log' }, is: 'save by script' }], { habits: habitsOf(framework, { habits: HABITS }) }).rows;
  for (const framework of ['selenium', 'cypress', 'playwright']) {
    const made = rows(framework, { click: { css: '#save' }, script: true, src: 'a.test:3', note: 'a JavaScript click' });
    assert.deepEqual(made[1].code.how, { script: true }, framework);
    const results = [];
    await executeJob({ runId: `script-${framework}`, actions: made.map((r, i) => ({ id: String(i), ...r })), variables: {}, figmaConfig: null, basicAuth: null }, { reporter: { stepResult: async (_r, x) => results.push(x), runStatus: async () => {} }, slot: false });
    assert.deepEqual(results.map(r => `${r.sequence}:${r.status}`), ['1:passed', '2:passed', '3:passed'], `${framework}: ${results.map(r => r.errorMessage).filter(Boolean).join(' | ')}`);
  }
  assert.deepEqual(rows('selenium', { click: { css: '#save' }, force: true })[1].code.how, { force: true });
});
