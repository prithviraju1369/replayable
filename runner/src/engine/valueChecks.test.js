// The value checks in a real browser, through the whole run loop: what an element shows and
// holds, its colour and focus, the page's address and title, and a value remembered in one
// step and used in the ones after it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
process.env.SCREENSHOTS_DIR = path.join(os.tmpdir(), `qa-value-checks-${process.pid}`);
const { executeJob } = await import('./testExecutor.js');

const PAGE = `<!doctype html><title>Order confirmed · Linen Shop</title>
<style>.error { color: #d32f2f; font-weight: 700 } #late { min-height: 1em }</style>
<h1 id="order">Order #A-1023 confirmed</h1>
<p id="when">Arrives 30 Nov 2026</p>
<table>
  <tr><td>Subtotal</td><td id="subtotal">$1,200.00</td></tr>
  <tr><td>Tax</td><td id="tax">$96.36</td></tr>
  <tr><td>Total</td><td id="total">$1,296.36</td></tr>
</table>
<p id="count">Showing 24 results</p>
<p class="error" id="err">Card declined</p>
<p id="late"></p>
<input id="search" placeholder="Search orders">
<input id="pass" type="password" value="hunter2">
<select id="country"><option value="us">United States</option><option value="in" selected>India</option></select>
<p id="empty"></p>
<a id="self" href="/orders/A-1023">Order page</a>
<script>setTimeout(() => { document.getElementById('late').textContent = 'Ref 77-XY'; }, 600);</script>`;

let server, base;
before(async () => {
  server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise(r => server.close(r)));

const has = (sel, rules, extra = {}) => ({ action_type: 'assert-element-has', locator_value_1: sel, value: JSON.stringify({ target: sel, rules, timeoutMs: 300, ...extra }) });
const remember = (sel, spec) => ({ action_type: 'remember', locator_value_1: sel, value: JSON.stringify({ target: sel, timeoutMs: 300, ...spec }) });
const pageIs = (what, op, value) => ({ action_type: 'assert-page', value: JSON.stringify({ what, op, value }) });
async function run(steps, variables = {}) {
  const actions = [{ action_type: 'navigate', url: `${base}/orders/A-1023?tab=summary` }, ...steps].map((a, i) => ({ id: `s${i + 1}`, sequence: i + 1, ...a }));
  const results = [];
  const out = await executeJob({ runId: `values-${Math.random().toString(36).slice(2)}`, actions, variables }, {
    reporter: { stepResult: async (_r, res) => { results.push(res); }, runStatus: async () => {}, networkLog: async () => {} },
  });
  return { out, results, byStep: (n) => results.find(r => r.sequence === n) };
}

test('text, number, date, current value, colour and focus rules hold on a real page', async () => {
  const { out, results } = await run([
    has('#order', [{ kind: 'text', op: 'equals', value: 'Order #A-1023 confirmed' }, { kind: 'text', op: 'contains', value: 'CONFIRMED' }, { kind: 'text', op: 'matches', value: '^Order #[A-Z]-\\d{4} confirmed$' }, { kind: 'text', op: 'notContains', value: 'cancelled' }]),
    has('#count', [{ kind: 'text', op: 'gt', value: '20' }, { kind: 'text', op: 'lte', value: '24' }, { kind: 'text', op: 'numEquals', value: '12 + 12' }]),
    has('#when', [{ kind: 'text', op: 'dateAfter', value: '2026-11-27' }, { kind: 'text', op: 'dateEquals', value: '30/11/2026' }]),
    has('#total', [{ kind: 'text', op: 'numEquals', value: '$1,200.00 + $96.36' }]),
    has('#err', [{ kind: 'style', name: 'color', value: '#D32F2F' }, { kind: 'style', name: 'font-weight', value: '700' }]),
    has('#empty', [{ kind: 'text', op: 'empty' }]),
    has('#country', [{ kind: 'value', op: 'equals', value: 'India', of: 'option' }]),
    { action_type: 'fill', locator_value_1: '#search', value: 'linen shirt' },
    has('#search', [{ kind: 'value', op: 'equals', value: 'linen shirt' }, { kind: 'value', op: 'contains', value: 'SHIRT' }, { kind: 'state', name: 'focused' }]),
    has('#order', [{ kind: 'state', name: 'notFocused' }]),
    has('#late', [{ kind: 'text', op: 'contains', value: '77-XY' }], { timeoutMs: 3000 }),   // arrives 600 ms after the page
    pageIs('title', 'contains', 'order confirmed'),
    pageIs('title', 'equals', 'Order confirmed · Linen Shop'),
    pageIs('address', 'contains', '/orders/A-1023'),
    pageIs('address', 'matches', '/orders/[A-Z]-\\d+\\?tab=summary$'),
    pageIs('address', 'notContains', '/cart'),
    pageIs('text', 'matches', 'Order #[A-Z]-\\d{4} confirmed'),
    pageIs('text', 'matches', 'Ref \\d\\d-[A-Z]{2}'),          // drawn 600 ms after the page loaded
    pageIs('text', 'matches', '/CARD DECLINED/i'),
  ]);
  assert.deepEqual(results.filter(r => r.status !== 'passed').map(r => `${r.sequence}: ${r.errorMessage}`), []);
  assert.equal(out.failed, false);
});

test('each rule fails with what was there instead', async () => {
  const { out, byStep } = await run([
    has('#order', [{ kind: 'text', op: 'equals', value: 'Order #A-1024 confirmed' }]),
    has('#count', [{ kind: 'text', op: 'gt', value: '24' }]),
    has('#order', [{ kind: 'text', op: 'dateAfter', value: '2026-11-27' }]),
    has('#err', [{ kind: 'style', name: 'color', value: '#000000' }]),
    has('#order', [{ kind: 'value', op: 'equals', value: 'x' }]),
    has('#pass', [{ kind: 'value', op: 'equals', value: 'hunter2' }]),
    has('#search', [{ kind: 'value', op: 'notEmpty' }, { kind: 'state', name: 'focused' }]),
    pageIs('title', 'equals', 'Cart'),
    pageIs('address', 'contains', '/checkout'),
    pageIs('text', 'matches', 'Order #B-\\d{4}'),
    pageIs('text', 'contains', 'Order'),
    pageIs('text', 'matches', 'hunter\\d'),                    // what a password field holds is not what the page shows
  ]);
  assert.equal(out.failed, true);
  assert.equal(byStep(11).errorMessage, 'A text on the page should match the pattern Order #B-\\d{4} (nothing the page shows does)');
  assert.match(byStep(12).errorMessage, /does not say what the page address or title should be/, 'a plain text is the older step: this form does not exist');
  assert.equal(byStep(13).errorMessage, 'A text on the page should match the pattern hunter\\d (nothing the page shows does)');
  assert.equal(byStep(2).errorMessage, '#order: text should be “Order #A-1024 confirmed” (it reads “Order #A-1023 confirmed”)');
  assert.equal(byStep(3).errorMessage, '#count: text should be more than 24 (it reads “Showing 24 results”)');
  assert.equal(byStep(4).errorMessage, '#order: text should be after 2026-11-27 (“Order #A-1023 confirmed” does not read as a date)');
  assert.equal(byStep(5).errorMessage, '#err: text colour should be “#000000” (it is “#d32f2f”)');
  assert.equal(byStep(6).errorMessage, '#order: current value should be “x” (it is not a field that holds a value)');
  assert.equal(byStep(7).errorMessage, '#pass: current value should be “hunter2” (a password field is never read)');
  assert.equal(byStep(8).errorMessage, '#search: current value should not be empty (it is empty); it should have keyboard focus (it does not have keyboard focus)');
  assert.equal(byStep(9).errorMessage, 'The page title should be “Cart” (it is “Order confirmed · Linen Shop”)');
  assert.match(byStep(10).errorMessage, /^The page address should contain “\/checkout” \(it is “http:\/\/127\.0\.0\.1:\d+\/orders\/A-1023\?tab=summary”\)$/);
  assert.equal(byStep(2).visualComparison.kind, 'element');
  assert.equal(byStep(9).visualComparison.kind, 'page');
});

test('a remembered value is used by the steps after it: typed, compared and added up', async () => {
  const { out, results, byStep } = await run([
    remember('#order', { name: 'ORDER_NUMBER', from: 'text', pattern: '#([A-Z]-\\d+)' }),
    remember('#subtotal', { name: 'SUBTOTAL', from: 'text' }),
    remember('#tax', { name: 'TAX', from: 'text' }),
    remember('#country', { name: 'COUNTRY', from: 'value' }),
    remember('#self', { name: 'ORDER_LINK', from: 'attribute', attribute: 'href' }),
    remember('#late', { name: 'REF', from: 'text', pattern: 'Ref (.+)', timeoutMs: 3000 }),
    { action_type: 'fill', locator_value_1: '#search', value: '{{ORDER_NUMBER}} in {{COUNTRY}}' },
    has('#search', [{ kind: 'value', op: 'equals', value: 'A-1023 in India' }]),
    has('#total', [{ kind: 'text', op: 'numEquals', value: '{{SUBTOTAL}} + {{TAX}}' }]),
    has('#order', [{ kind: 'text', op: 'contains', value: '{{ORDER_NUMBER}}' }]),
    pageIs('address', 'contains', '{{ORDER_LINK}}'),
    has('#late', [{ kind: 'text', op: 'equals', value: 'Ref {{REF}}' }]),
    has('#order', [{ kind: 'text', op: 'contains', value: '{{STAGE}} {{ORDER_NUMBER}}' }]),   // a run variable and a remembered one together
  ], { STAGE: 'Order' });
  // "Order A-1023" is not in "Order #A-1023 confirmed": the last step is the one failure.
  assert.deepEqual(results.filter(r => r.status !== 'passed').map(r => r.sequence), [14]);
  assert.equal(byStep(14).errorMessage, '#order: text should contain “Order A-1023” (it reads “Order #A-1023 confirmed”)');
  assert.deepEqual(byStep(2).visualComparison, { kind: 'remember', name: 'ORDER_NUMBER', value: 'A-1023', target: '#order' });
  assert.equal(byStep(3).visualComparison.value, '$1,200.00');
  assert.equal(byStep(5).visualComparison.value, 'India');
  assert.equal(byStep(6).visualComparison.value, '/orders/A-1023');
  assert.equal(byStep(7).visualComparison.value, '77-XY');
  assert.equal(out.failed, true);
});

test('a value that is not there is not remembered, and a step that needs it says so', async () => {
  const { byStep } = await run([
    remember('#empty', { name: 'NOTHING', from: 'text' }),
    remember('#order', { name: 'CODE', from: 'text', pattern: 'Invoice (\\d+)' }),
    remember('#pass', { name: 'SECRET', from: 'value' }),
    { action_type: 'fill', locator_value_1: '#search', value: '{{NOTHING}}' },
    { action_type: 'fill', locator_value_1: '#search', value: '{{LATER}}' },
    remember('#order', { name: 'LATER', from: 'text' }),
  ]);
  assert.equal(byStep(2).errorMessage, 'Nothing to remember as NOTHING: #empty: it shows no text');
  assert.equal(byStep(3).errorMessage, 'Nothing to remember as CODE: #order: the pattern Invoice (\\d+) was not found in “Order #A-1023 confirmed”');
  assert.equal(byStep(4).errorMessage, 'Nothing to remember as SECRET: #pass: a password field is never read');
  assert.equal(byStep(5).errorMessage, 'Variable {{NOTHING}} is not defined for this run');
  assert.equal(byStep(6).errorMessage, 'Variable {{LATER}} is not defined for this run', 'a name remembered LATER is not there yet');
  assert.equal(byStep(7).status, 'passed');
});

test('a secret value of the run is not in what a step reports: a remembered value, a failure sentence, what a check found', async () => {
  // The page shows "Order #A-1023 confirmed"; this run's secret token happens to be that
  // order number, as a page that shows an API key would.
  const { results, byStep } = await run([
    remember('#order', { name: 'SHOWN', from: 'text', pattern: '#([A-Z]-\\d+)' }),
    has('#order', [{ kind: 'text', op: 'equals', value: 'Token {{API_TOKEN}}' }]),
    { action_type: 'fill', locator_value_1: '#search', value: '{{SHOWN}}' },
    has('#search', [{ kind: 'value', op: 'equals', value: '{{API_TOKEN}}' }]),
  ], { API_TOKEN: 'A-1023' });
  const all = JSON.stringify(results.map(r => [r.errorMessage, r.visualComparison]));
  assert.equal(all.includes('A-1023'), false, all);
  assert.equal(byStep(2).visualComparison.value, '«redacted»');
  assert.equal(byStep(3).errorMessage, '#order: text should be “Token «redacted»” (it reads “Order #«redacted» confirmed”)');
  // The value itself was still used by the steps after it: the field holds the real one.
  assert.equal(byStep(5).status, 'passed');
});
