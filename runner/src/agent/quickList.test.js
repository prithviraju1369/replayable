// The list of a page names an element nothing was done with yet by its place, which costs
// nothing to work out; the selector chain a step is recorded with is worked out for the one
// element the step is about (vendor/entry.js `listedAs` / `chainOf`, loop.js `withChain`).
// Before, the full chain was worked out for every element of every new page: 20 s on a hotel
// site's home page, 70 s on a code host's, with nothing to see meanwhile.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { AgentBrowser } from './browser.js';
import { look } from './observe.js';
import { runAgent, Signal } from './loop.js';
import { selectorsOf } from './vendor/selectors_page.js';

const ROW = (name) => `<div class="row"><span>${name}</span><button class="add">Add</button></div>`;
const PAGES = {
  '/': `<h1>Shop</h1><input id="q" name="q" placeholder="Search"><div id="rows">${ROW('Canvas backpack')}${ROW('Steel bottle')}${ROW('Trail socks')}</div>
        <button id="buy" data-testid="buy">Buy now</button>`,
  // the "Buy now" button leaves the page when the test says so (the page asks every 50 ms)
  '/goes': `<h1>Shop</h1><button id="buy">Buy now</button><button id="other">Other</button>
        <script>const t = setInterval(async () => { if (await (await fetch('/gone')).text() === 'yes') { clearInterval(t); document.getElementById('buy').remove(); } }, 50)</script>`,
};
let server, base, b, gone = false;
before(async () => {
  server = http.createServer((req, res) => { if (req.url === '/gone') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end(gone ? 'yes' : 'no'); return; } const body = PAGES[req.url.split('?')[0]]; res.writeHead(body ? 200 : 404, { 'content-type': 'text/html' }); res.end(`<!doctype html><title>t</title><body>${body || 'missing'}</body>`); });
  await new Promise(r => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
  b = new AgentBrowser({ headless: true, overlay: false }); await b.launch();
});
after(async () => { await b.close(); await new Promise(r => server.close(r)); });
const named = (v, text, n = 0) => v.elements.filter(e => e.text === text)[n];
// the recorder's own chain for an element of the page, as the extension would record it
const recorderChain = (js) => b.page.evaluateHandle(js).then(h => h.evaluate(selectorsOf, {})).then(r => r.selectors);

test('the list names an unused element by its place; the chain worked out for it is the recorder\'s own', async () => {
  await b.navigate(`${base}/`);
  const v = await look(b);
  const buy = named(v, 'Buy now');
  assert.equal(buy.quick, true);
  assert.ok(Number.isInteger(buy.uid));
  assert.match(buy.selector, /^\/html\//);
  assert.deepEqual(buy.selectors, [buy.selector]);
  for (const e of v.elements) assert.ok(e.selector, `every listed element has an address (${e.tag} ${e.text})`);
  const chain = await b.chainOf(buy);
  assert.deepEqual(chain, await recorderChain('document.getElementById("buy")'));
  assert.ok(chain.length > 1 && !chain[0].startsWith('/html/'), chain[0]);
  // the second "Add" of three: the chain is the one of that row's button
  const add = named(v, 'Add', 1);
  assert.deepEqual(await b.chainOf(add), await recorderChain('document.querySelectorAll(".add")[1]'));
});

test('an element that has its chain is listed under it from then on', async () => {
  await b.navigate(`${base}/`);
  let v = await look(b);
  const chain = await b.chainOf(named(v, 'Buy now'));
  v = await look(b);
  const buy = named(v, 'Buy now');
  assert.equal(buy.quick, undefined);
  assert.deepEqual(buy.selectors, chain);
  assert.equal(buy.selector, chain[0]);
  assert.equal(named(v, 'Add').quick, true, 'the others are still listed by their place');
});

test('the page moves while the AI decides: the chain is that of the element the list saw, not of what stands in its place now', async () => {
  await b.navigate(`${base}/`);
  const v = await look(b);
  const add = named(v, 'Add', 1);      // the button of "Steel bottle"
  // a row is put in above: the same place now holds the button of "Canvas backpack"
  await b.page.evaluate(() => { document.getElementById('rows').insertAdjacentHTML('afterbegin', '<div class="row"><span>New arrival</span><button class="add">Add</button></div>'); });
  const chain = await b.chainOf(add);
  const found = await b.page.evaluate((sel) => { const r = document.evaluate(sel, document, null, 9, null).singleNodeValue || document.querySelector(sel); return r && r.closest('.row').querySelector('span').textContent; }, chain[0]);
  assert.equal(found, 'Steel bottle', chain[0]);
});

test('an element drawn anew at the same place counts when it is the same thing; anything else there, or nothing, does not', async () => {
  await b.navigate(`${base}/`);
  let v = await look(b);
  let buy = named(v, 'Buy now');
  await b.page.evaluate(() => { const old = document.getElementById('buy'); old.replaceWith(old.cloneNode(true)); });
  assert.deepEqual(await b.chainOf(buy), await recorderChain('document.getElementById("buy")'), 'the same button, drawn anew');
  await b.navigate(`${base}/`);
  v = await look(b); buy = named(v, 'Buy now');
  await b.page.evaluate(() => { document.getElementById('buy').outerHTML = '<button id="buy">Delete account</button>'; });
  assert.equal(await b.chainOf(buy), null, 'another button stands there now');
  await b.page.evaluate(() => { document.getElementById('buy').remove(); });
  assert.equal(await b.chainOf(buy), null, 'nothing stands there now');
});

// One run with a scripted "AI".
async function run({ path, turns }) {
  const events = [], seen = [];
  const confirm = new Signal();
  const planner = {
    async plan(input) { seen.push(input); const { done, wait, ...action } = await turns[Math.min(seen.length, turns.length) - 1](input); return { reasoning: 'r', plan: 'p', action, done: done ?? seen.length >= turns.length, hitl_required: false }; },
    async validate() { return { success: true, observation: 'ok' }; },
    async goals() { return { items: [], questions: [] }; },
  };
  const result = await runAgent({ instruction: 'test', targetUrl: `${base}${path}`, planner, confirm, maxSteps: 6, browserOptions: { headless: true, overlay: false },
    emit: async (type, payload) => { events.push({ type, payload }); if (type === 'HITL_REVIEW') confirm.set(); } });
  return { ...result, events, seen };
}
const index = (input, text) => input.elements.find(e => e.text === text).index;

test('a step is recorded with the full chain, though the list gave only the place', async () => {
  const r = await run({ path: '/', turns: [(i) => ({ type: 'click', element_index: index(i, 'Buy now') }), () => ({ type: 'none', done: true })] });
  const click = r.actions.find(a => a.actionType === 'click');
  assert.ok(click, 'the click was recorded');
  assert.ok(click.locatorValues.length > 1, JSON.stringify(click.locatorValues));
  assert.ok(!String(click.locatorValues[0]).startsWith('/html/'), click.locatorValues[0]);
  assert.ok(click.locatorValues.some(s => /buy/.test(s)), JSON.stringify(click.locatorValues));
  // a planner that is shown selectors reads the id, which says more than the place
  assert.equal(r.seen[0].elements.find(e => e.text === 'Buy now').selector, '#buy');
});

test('the element left the page while the AI was deciding: nothing is done, nothing recorded, and the AI is told', async () => {
  const r = await run({ path: '/goes', turns: [
    async (i) => { const at = index(i, 'Buy now'); gone = true; await new Promise(res => setTimeout(res, 600)); return { type: 'click', element_index: at }; },
    () => ({ type: 'none', done: true }),
  ] });
  assert.equal(r.actions.filter(a => a.actionType === 'click').length, 0);
  assert.equal(r.events.filter(e => e.type === 'HITL_MID').length, 0, 'the run did not stop for the person');
  assert.match((r.seen[1].notices || []).join(' '), /no longer where it was/);
});
