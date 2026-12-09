// "List or table…" checks in a real browser, through the whole run loop: a column that is
// sorted by a click, every item of a filtered list, duplicates, a row found by another
// column, and a list that goes on over several pages (drawn again in place, and loaded as
// new pages).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
process.env.SCREENSHOTS_DIR = path.join(os.tmpdir(), `qa-list-checks-${process.pid}`);
const { executeJob } = await import('./testExecutor.js');

const ORDERS = [
  ['A-1021', 'Paid', '$12.00', '27 Nov 2026'], ['A-1022', 'Pending', '$9.50', '28 Nov 2026'], ['A-1023', 'Paid', '$1,200.00', '26 Nov 2026'],
  ['A-1024', 'Paid', '$40.00', '1 Dec 2026'], ['A-1025', 'Refunded', '$40.00', '30 Nov 2026'],
];
// /orders: a table whose "Total" header sorts it (low to high, then high to low), a filter
// box, and a late-filled list. /catalog: 7 products, 3 a page, with a Next button that
// draws the next three in place. /pages?page=N: the same seven, each page a page load.
const PRODUCTS = ['Apron', 'Blanket', 'Cushion', 'Duvet', 'Eiderdown', 'Flannel', 'Gown'];
const ordersPage = `<!doctype html><title>Orders</title>
<input id="filter" placeholder="Filter by status">
<table id="orders"><thead><tr><th>Order</th><th>Status</th><th id="byTotal">Total</th><th>Placed</th></tr></thead><tbody></tbody></table>
<ul id="late"></ul>
<script>
  const rows = ${JSON.stringify(ORDERS)};
  let dir = 0, filter = '';
  const money = (s) => Number(s.replace(/[$,]/g, ''));
  function draw() {
    let list = rows.filter(r => !filter || r[1].toLowerCase().includes(filter));
    if (dir) list = [...list].sort((a, b) => dir * (money(a[2]) - money(b[2])));
    document.querySelector('#orders tbody').innerHTML = list.map(r => '<tr>' + r.map(c => '<td>' + c + '</td>').join('') + '</tr>').join('');
  }
  document.getElementById('byTotal').addEventListener('click', () => { dir = dir === 1 ? -1 : 1; setTimeout(draw, 300); });   // sorted a moment later, as a page that asks its server
  document.getElementById('filter').addEventListener('input', (e) => { filter = e.target.value.toLowerCase(); draw(); });
  draw();
  setTimeout(() => { document.getElementById('late').innerHTML = '<li>one</li><li>two</li>'; }, 500);
</script>`;
const catalogPage = `<!doctype html><title>Catalog</title>
<ul id="products"></ul><button id="next">Next</button>
<script>
  const all = ${JSON.stringify(PRODUCTS)}; let page = 0;
  function draw() {
    document.getElementById('products').innerHTML = all.slice(page * 3, page * 3 + 3).map(p => '<li class="product">' + p + '</li>').join('');
    document.getElementById('next').disabled = (page + 1) * 3 >= all.length;
  }
  document.getElementById('next').addEventListener('click', () => { page++; setTimeout(draw, 200); });
  draw();
</script>`;
const loadedPage = (n, list = PRODUCTS) => `<!doctype html><title>Page ${n}</title>
<ul id="products">${list.slice((n - 1) * 3, n * 3).map(p => `<li class="product">${p}</li>`).join('')}</ul>
${n * 3 < list.length ? `<a id="next" href="?page=${n + 1}">Next</a>` : '<span id="next" class="disabled" aria-disabled="true">Next</span>'}`;
// A "Next" that stays pressable on the last page and shows the same items again.
const stuckPage = `<!doctype html><ul id="products"><li class="product">Apron</li><li class="product">Blanket</li></ul><button id="next">Next</button>`;

let server, base;
before(async () => {
  server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    if (u.pathname === '/catalog') res.end(catalogPage);
    else if (u.pathname === '/pages') res.end(loadedPage(Number(u.searchParams.get('page') || 1)));
    else if (u.pathname === '/shuffled') res.end(loadedPage(Number(u.searchParams.get('page') || 1), ['Apron', 'Cushion', 'Blanket', 'Duvet', 'Apron', 'Flannel', 'Gown']));
    else if (u.pathname === '/stuck') res.end(stuckPage);
    else res.end(ordersPage);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise(r => server.close(r)));

const column = (n, label) => ({ items: { selector: ':scope > tbody > tr' }, part: { selector: `:scope > td:nth-child(${n})`, label } });
const list = (sel, spec, rules, extra = {}) => ({ action_type: 'assert-list', locator_value_1: sel, value: JSON.stringify({ target: spec.target || sel, timeoutMs: 400, ...spec, rules, ...extra }) });
const products = (rules, extra = {}) => list('#products', { target: 'list “Products”', items: { selector: ':scope > li.product' } }, rules, extra);
async function run(pathname, steps, variables = {}) {
  const actions = [{ action_type: 'navigate', url: `${base}${pathname}` }, ...steps].map((a, i) => ({ id: `s${i + 1}`, sequence: i + 1, ...a }));
  const results = [];
  const out = await executeJob({ runId: `lists-${Math.random().toString(36).slice(2)}`, actions, variables }, { reporter: { stepResult: async (_r, res) => { results.push(res); }, runStatus: async () => {}, networkLog: async () => {} } });
  return { out, results, byStep: (n) => results.find(r => r.sequence === n) };
}

test('a column is sorted after the click that sorts it, the other way after the next; every row, duplicates, how many', async () => {
  const total = { target: 'column “Total”', ...column(3, 'Total') };
  const { results, byStep } = await run('/orders', [
    list('#orders', total, [{ kind: 'count', op: 'equals', value: 5 }, { kind: 'every', op: 'gt', value: '0' }, { kind: 'none', op: 'gt', value: '5000' }, { kind: 'some', op: 'numEquals', value: '9.50' }]),
    { action_type: 'click', locator_value_1: '#byTotal' },
    list('#orders', total, [{ kind: 'sorted', by: 'number', direction: 'asc' }], { timeoutMs: 3000 }),     // sorted 300 ms after the click
    { action_type: 'click', locator_value_1: '#byTotal' },
    list('#orders', total, [{ kind: 'sorted', by: 'number', direction: 'desc' }], { timeoutMs: 3000 }),
    list('#orders', { target: 'column “Order”', ...column(1, 'Order') }, [{ kind: 'unique' }, { kind: 'every', op: 'matches', value: '^A-\\d{4}$' }]),
    list('#orders', { target: 'column “Placed”', ...column(4, 'Placed') }, [{ kind: 'every', op: 'dateAfter', value: '2026-11-25' }]),
    { action_type: 'fill', locator_value_1: '#filter', value: 'paid', typed: true },
    list('#orders', { target: 'column “Status”', ...column(2, 'Status') }, [{ kind: 'every', op: 'equals', value: 'Paid' }, { kind: 'count', op: 'equals', value: 3 }], { timeoutMs: 3000 }),
    list('#late', { target: 'list', items: { selector: ':scope > li' } }, [{ kind: 'count', op: 'equals', value: 2 }, { kind: 'sorted', by: 'text', direction: 'asc' }], { timeoutMs: 3000 }),   // filled 500 ms after the page
  ]);
  assert.deepEqual(results.filter(r => r.status !== 'passed').map(r => `${r.sequence}: ${r.errorMessage}`), []);
  assert.deepEqual(byStep(6).visualComparison.sample, ['$1,200.00', '$40.00', '$40.00', '$12.00', '$9.50']);
  assert.equal(byStep(6).visualComparison.kind, 'list');
  assert.equal(byStep(6).visualComparison.count, 5);
});

test('each rule fails with what was there instead', async () => {
  const { out, byStep } = await run('/orders', [
    list('#orders', { target: 'column “Total”', ...column(3, 'Total') }, [{ kind: 'sorted', by: 'number', direction: 'asc' }]),
    list('#orders', { target: 'column “Total”', ...column(3, 'Total') }, [{ kind: 'unique' }, { kind: 'count', op: 'gte', value: 10 }]),
    list('#orders', { target: 'column “Status”', ...column(2, 'Status') }, [{ kind: 'every', op: 'equals', value: 'Paid' }, { kind: 'none', op: 'equals', value: 'Refunded' }]),
    list('#orders', { target: 'column “Nothing”', items: { selector: ':scope > tbody > tr.gone' } }, [{ kind: 'sorted', by: 'text', direction: 'asc' }]),
    list('#orders', { target: 'table', items: { selector: ':scope > tr[' } }, [{ kind: 'unique' }]),
  ]);
  assert.equal(out.failed, true);
  assert.equal(byStep(2).errorMessage, 'Column “Total”: should be sorted low to high, but “$12.00” (1st) comes before “$9.50” (2nd)');
  assert.equal(byStep(3).errorMessage, 'Column “Total”: no two should be the same, but “$40.00” is there twice (4th and 5th); there should be at least 10 items, but there are 5');
  assert.equal(byStep(4).errorMessage, 'Column “Status”: every item should be “Paid”, but the 2nd is “Pending”, and 1 more; no item should be “Refunded”, but the 5th is “Refunded”');
  assert.equal(byStep(5).errorMessage, 'Column “Nothing”: should be sorted A to Z, but the list is empty', 'an empty list is never "sorted"');
  assert.match(byStep(6).errorMessage, /the items could not be looked for/);
  assert.deepEqual(byStep(2).visualComparison.results.map(r => r.passed), [false]);
});

test('a row found by another column, also by a value remembered earlier in the run', async () => {
  const status = { target: 'table “Orders”', ...column(2, 'Status') };
  const row = (order, value) => ({ kind: 'row', where: { selector: ':scope > td:nth-child(1)', label: 'Order', op: 'equals', value: order }, op: 'equals', value });
  const { byStep } = await run('/orders', [
    { action_type: 'remember', locator_value_1: '#orders tbody tr:nth-child(3) td:nth-child(1)', value: JSON.stringify({ name: 'ORDER_NUMBER', from: 'text', target: 'cell' }) },
    list('#orders', status, [row('{{ORDER_NUMBER}}', 'Paid')]),
    list('#orders', status, [row('A-1022', 'Paid')]),
    list('#orders', status, [row('A-9999', 'Paid')]),
    list('#orders', { target: 'table “Orders”', ...column(3, 'Total') }, [{ kind: 'row', where: { selector: ':scope > td:nth-child(2)', label: 'Status', op: 'equals', value: 'Refunded' }, op: 'numEquals', value: '{{PRICE}} * 2' }]),
  ], { PRICE: '20' });
  assert.equal(byStep(3).status, 'passed', byStep(3).errorMessage);
  assert.equal(byStep(4).errorMessage, 'Table “Orders”: in the row where Order is “A-1022”, Status should be “Paid” (it reads “Pending”)');
  assert.equal(byStep(5).errorMessage, 'Table “Orders”: there should be a row where Order is “A-9999”, but there is no row where Order is “A-9999” among 5');
  assert.equal(byStep(6).status, 'passed', byStep(6).errorMessage);
});

test('a list over several pages: drawn again in place, and loaded as new pages', async () => {
  const pages = (max) => ({ pages: { next: ['#next'], ...(max ? { max } : {}) } });
  const all = [{ kind: 'count', op: 'equals', value: 7 }, { kind: 'sorted', by: 'text', direction: 'asc' }, { kind: 'unique' }];
  const inPlace = await run('/catalog', [products(all, pages()), products([{ kind: 'count', op: 'equals', value: 1 }])]);
  assert.equal(inPlace.byStep(2).status, 'passed', inPlace.byStep(2).errorMessage);
  assert.deepEqual([inPlace.byStep(2).visualComparison.count, inPlace.byStep(2).visualComparison.pages], [7, 3]);
  assert.equal(inPlace.byStep(3).status, 'passed', 'the check leaves the list on the last page it read');

  const loaded = await run('/pages', [products(all, pages())]);
  assert.equal(loaded.byStep(2).status, 'passed', loaded.byStep(2).errorMessage);
  assert.deepEqual([loaded.byStep(2).visualComparison.count, loaded.byStep(2).visualComparison.pages], [7, 3]);

  // Without "also the next pages" the same rules see the first page only.
  const first = await run('/pages', [products([{ kind: 'count', op: 'equals', value: 3 }])]);
  assert.equal(first.byStep(2).status, 'passed');
  // No more pages than the step's own number.
  const two = await run('/pages', [products([{ kind: 'count', op: 'equals', value: 6 }], pages(2))]);
  assert.equal(two.byStep(2).status, 'passed', two.byStep(2).errorMessage);
  assert.equal(two.byStep(2).visualComparison.pages, 2);
});

test('across pages a break in the order or a repeat on a later page is found; a Next that shows the same items is the end', async () => {
  const pages = { pages: { next: ['#next'] } };
  const shuffled = await run('/shuffled', [products([{ kind: 'sorted', by: 'text', direction: 'asc' }, { kind: 'unique' }], pages)]);
  assert.equal(shuffled.byStep(2).errorMessage, 'List “Products”: should be sorted A to Z, but “Cushion” (2nd) comes before “Blanket” (3rd); no two should be the same, but “Apron” is there twice (1st and 5th)');
  const stuck = await run('/stuck', [products([{ kind: 'count', op: 'equals', value: 2 }], pages)]);
  assert.equal(stuck.byStep(2).status, 'passed', stuck.byStep(2).errorMessage);
  assert.equal(stuck.byStep(2).visualComparison.pages, 1);
});
