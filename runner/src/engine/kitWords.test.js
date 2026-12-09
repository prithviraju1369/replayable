// What the migration kit's pages tell a converter (scripts/migration-kit), asked of a run: each
// sentence is read from its page, then the steps it speaks of are brought in as a file's steps
// and run on a page of this test's own.
// From the review of 2026-12-06. Three sentences led to a check that passes where the code
// fails, or fails where it passes: a text of the page source (Selenium), what a scrolling box
// cuts off (Cypress), a path with its query (Capybara). Others left out what a step does: a
// dialog step and its kind, a second one, where an upload's file goes, how spaces count, a
// point of the window. The format's side is in backend/src/lib/codeImport/kit.test.js.
// Tested where they are built, and not again here: a password field that is never read
// (elementFacts.test.js), a box with no file field in it (codeLocator.test.js), the date that
// stands still while timers run (browserSteps.test.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { executeJob } from './testExecutor.js';
import { compileSteps, habitsOf } from '../../../backend/src/lib/codeImport/compile.js';
import { HABITS, problemsOf } from '../../../backend/src/lib/codeImport/format.js';
import { unrollBlocks } from '../../../backend/src/lib/stepBlocks.js';

const kit = (n) => fs.readFileSync(new URL(`../../../scripts/migration-kit/${n}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');
const reference = kit('REFERENCE.md');

const SHOP = `<!doctype html><html><head><title>Shop</title><style>
body { margin: 0; height: 3000px } #corner { position: fixed; left: 0; top: 0; width: 30px; height: 30px }
#box { width: 120px; height: 40px; overflow: hidden } #box p { height: 40px; margin: 0 } #y { position: fixed; top: 0; left: 200px }
</style></head><body>
<div id="corner"></div><p id="where">nowhere</p><p id="y">0</p>
<p id="banner" style="display:none">Cookie banner text</p>
<input type="hidden" name="csrf" value="token-abc">
<a href="/orders">My orders</a>
<div id="box"><p>first</p><button id="far">far</button></div>
<div id="clear" style="opacity:0">clear</div>
<input id="name" value="  maya   lee ">
<button id="one" onclick="alert('One  moment')">one</button>
<button id="two" onclick="if (confirm('Delete?')) document.getElementById('where').textContent = confirm('Really  delete?\\nAll of it') ? 'deleted' : 'kept'">two</button>
<button id="late" onclick="setTimeout(() => alert('Late'), 5000)">late</button>
<label for="f1" id="lab">Browse</label><input type="file" id="f1" style="display:none" onchange="document.getElementById('got').textContent = this.files[0].name">
<div id="zone"><button type="button">Choose a file</button><input type="file" style="display:none" onchange="document.getElementById('got').textContent = 'zone ' + this.files[0].name"></div>
<p id="got"></p>
<script>
document.getElementById('corner').addEventListener('mouseenter', () => { document.getElementById('where').textContent = 'corner'; });
addEventListener('scroll', () => { document.getElementById('y').textContent = String(Math.round(scrollY)); });
</script></body></html>`;

let server, base;
before(async () => {
  server = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/html'); res.end(SHOP); });
  await new Promise(r => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(async () => { await new Promise(r => server.close(r)); });

// The steps as a file from that framework says them, read by the format, brought in and run.
let runs = 0;
async function run(framework, steps) {
  const file = { format: 'replayable-migration/1', source: { framework }, settings: [{ name: 'BASE', value: base }], pieces: [], notConverted: [], tests: [{ id: 't', title: 'T', from: [{ file: 'a', test: 'b' }], steps }] };
  assert.deepEqual(problemsOf(file).map(p => p.what), [], 'the format reads these steps');
  const { rows } = compileSteps(steps, { habits: habitsOf(framework, { habits: HABITS }), settings: { BASE: base } });
  const actions = unrollBlocks(rows.map((r, i) => ({ id: `s${i + 1}`, ...r, pieces: undefined }))).actions;
  const results = [];
  await executeJob({ runId: `kit-${++runs}`, actions, variables: {}, figmaConfig: null, basicAuth: null }, { reporter: { stepResult: async (_r, x) => results.push(x), runStatus: async () => {} }, slot: false });
  return results.map(r => ({ status: r.status, said: r.errorMessage || '', ms: r.executionTimeMs }));
}
const statuses = (results) => results.map(r => r.status);
const open = (path = '/') => ({ open: `{{BASE}}${path}` });

test('Selenium: a text that is only in the page source is not a text on the page', async () => {
  assert.match(kit('frameworks/selenium.md'), /`getPageSource\(\)\.contains\("x"\)` is `textOnPage` only when the page shows the text: one in the markup alone \(hidden, a field's value, a link's address\) is listed/);
  // Hidden text, the value of a hidden field, the address in a link: all three are in the source.
  const inSource = ['Cookie banner text', 'token-abc', '/orders'];
  for (const text of inSource) assert.ok(SHOP.includes(text), text);
  const r = await run('selenium', [open(), ...inSource.map(text => ({ check: 'textNotOnPage', text })), { check: 'textOnPage', text: 'My orders' }]);
  assert.deepEqual(statuses(r), ['passed', 'passed', 'passed', 'passed', 'passed'], JSON.stringify(r));
});

test('Cypress: a button its scrolling box cuts off is shown here; a transparent one is hidden, as for Cypress', async () => {
  assert.match(kit('frameworks/cypress.md'), /What is transparent is hidden here too\. What its scrolling box cuts off is hidden for Cypress but shown here: a `not\.be\.visible` that means it is listed/);
  const r = await run('cypress', [open(), { check: 'shown', on: { css: '#far' } }, { check: 'notShown', on: { css: '#clear' } }]);
  assert.deepEqual(statuses(r), ['passed', 'passed', 'passed'], JSON.stringify(r));
});

test('Capybara: the path alone lets a query pass; the two checks the page writes do not, and leave the hash aside', async () => {
  assert.match(kit('frameworks/capybara.md'), /`have_current_path "\/x"` compares the path and the query together, so it is two checks: `address` with `"part": "path"`, and `\{ "check": "address", "part": "search", "empty": true \}`/);
  const path = { check: 'address', part: 'path', is: '/cart' }, noQuery = { check: 'address', part: 'search', empty: true };
  const r = await run('capybara', [open('/cart?coupon=none'), path, noQuery, { check: 'address', part: 'search', is: '?coupon=none' }, open('/cart#top'), path, noQuery]);
  assert.deepEqual(statuses(r), ['passed', 'passed', 'failed', 'passed', 'passed', 'passed', 'passed'], JSON.stringify(r));
  assert.match(r[2].said, /The search of the page address should be empty \(it is “\?coupon=none”\)/);
});

test('a dialog step: its kind, a second one, none in time and a longer wait; spaces in what it says and in what a field holds', async () => {
  assert.match(reference, /It fails when none opens \(the code waits longer than 3 seconds: `within`\)\. A second one answers the dialog the first answer opens\./);
  assert.match(reference, /`"kind"` \(`alert`, `confirm`, `prompt`: a check, another kind fails\)/);
  assert.match(reference, /Spaces and line breaks count as one space and none at the ends, in `value` and a dialog's `saysExactly` too/);
  const r = await run('playwright', [open(),
    { click: { css: '#one' } }, { dialog: 'accept', saysExactly: 'One moment' },                       // 2: the alert says "One  moment"
    { click: { css: '#one' } }, { dialog: 'accept', kind: 'confirm' },                                  // 4: it is an alert
    { click: { css: '#two' } }, { dialog: 'accept', kind: 'confirm', says: 'Delete?' },
    { dialog: 'accept', saysExactly: 'Really delete? All of it' },                                      // 7: left alone, a confirm is dismissed
    { check: 'text', on: { css: '#where' }, is: 'deleted' },
    { check: 'value', on: { css: '#name' }, is: 'maya lee' },                                           // 9: it holds "  maya   lee "
    { click: { css: '#late' } }, { dialog: 'accept', within: 8000 },                                    // 11: it opens after 5 seconds
    { click: { css: '#late' } }, { dialog: 'accept' },                                                  // 13: the same, without the longer wait
  ]);
  assert.deepEqual(statuses(r), ['passed', 'passed', 'passed', 'passed', 'failed', 'passed', 'passed', 'passed', 'passed', 'passed', 'passed', 'passed', 'passed', 'failed'], JSON.stringify(r));
  assert.match(r[4].said, /Expected a confirm dialog after the previous step, but an alert dialog appeared/);
  assert.match(r[13].said, /Expected a dialog after the previous step, but none appeared/);
});

test('a point of the window, a file for a label or a box around the field, and a scroll to a place', async () => {
  assert.match(reference, /A point of the window \(`mouse\.move\(5, 5\)`\) is a `hover` on `\{ "css": "html" \}` with `"at"`, while the page is not scrolled/);
  assert.match(reference, /`into`: the file field, its label or a box around the one file field, also when the code answers a file dialog/);
  assert.match(reference, /`"top"`, or a place: `\{ "x": 0, "y": 400 \}`/);
  const r = await run('playwright', [open(),
    { hover: { css: 'html' }, at: { x: 5, y: 5 } }, { check: 'text', on: { css: '#where' }, is: 'corner' },
    { upload: ['a.pdf'], into: { css: '#lab' } }, { check: 'text', on: { css: '#got' }, is: 'a.pdf' },
    { upload: ['b.pdf'], into: { css: '#zone' } }, { check: 'text', on: { css: '#got' }, is: 'zone b.pdf' },
    { scroll: { x: 0, y: 400 } }, { scroll: { x: 0, y: 400 } }, { check: 'text', on: { css: '#y' }, is: '400' },
  ]);
  // An upload without the file's content is done with a stand-in, and says so.
  assert.deepEqual(statuses(r), ['passed', 'passed', 'passed', 'warned', 'passed', 'warned', 'passed', 'passed', 'passed', 'passed'], JSON.stringify(r));
});
