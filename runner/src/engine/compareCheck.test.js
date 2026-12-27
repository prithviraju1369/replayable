// "Compare values…" and values clicked one by one, in a real browser through the whole
// run loop: every value is found by its own selectors, read where it is, and the relation
// (or the rules about them as a group) is judged, in words.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
process.env.SCREENSHOTS_DIR = path.join(os.tmpdir(), `qa-compare-${process.pid}`);
const { executeJob } = await import('./testExecutor.js');
const { parseCompareSpec, judgeCompare, compareWords, compareFailureMessage, valuesOf, detectCompareKind } = await import('./compareCheck.js');

let page = {};
const PAGE = () => `<!doctype html><title>Basket</title><body style="font:15px Arial">
<p id="found">${page.found ?? 3} results</p>
<ul id="cards">${Array.from({ length: Number(page.cards ?? 3) }, (_, i) => `<li class="card"><span class="name">Shirt ${i + 1}</span> <span class="price">$${(10 + i * 5).toFixed(2)}</span></li>`).join('')}</ul>
<table id="sums"><tr><td>Subtotal</td><td id="subtotal">$45.00</td></tr><tr><td>Discount</td><td id="discount">$5.00</td></tr><tr><td>Tax</td><td id="tax">$3.25</td></tr><tr><td>Total</td><td id="total">${page.total ?? '$43.25'}</td></tr></table>
<p>Ordered <span id="ordered">27 Nov 2026</span>, arrives <span id="arrives">${page.arrives ?? '30 Nov 2026'}</span></p>
<p><span id="name-top">Ana Lopez</span> / <input id="name-field" value="${page.name ?? 'Ana Lopez'}"> <input id="pw" type="password" value="hunter22"></p>
<p>Basket: <b id="count">${page.count ?? 2}</b> <button id="add" onclick="var c=document.getElementById('count');c.textContent=Number(c.textContent)+1">Add</button> <span id="late"></span></p>
<script>setTimeout(function(){document.getElementById('late').textContent='43.25'},700)</script></body>`;
let server, base;
before(async () => {
  server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/__set') { page = Object.fromEntries(u.searchParams); res.end('ok'); return; }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE());
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise(r => server.close(r)));
const set = (q = '') => fetch(`${base}/__set?${q}`);
const el = (label, selector, extra = {}) => ({ kind: 'element', label, locators: [selector], ...extra });
const compare = (spec) => ({ action_type: 'assert-compare', locator_value_1: spec.left.locators?.[0] || null, value: JSON.stringify(spec) });
const values = (each, rules, extra = {}) => ({ action_type: 'assert-list', locator_value_1: each[0].locators[0], value: JSON.stringify({ target: `${each.length} values`, each, rules, ...extra }) });
async function run(steps, variables = {}) {
  const actions = [{ action_type: 'navigate', url: `${base}/` }, ...steps].map((a, i) => ({ id: `s${i + 1}`, sequence: i + 1, ...a }));
  const results = [];
  const out = await executeJob({ runId: `cmp-${Math.random().toString(36).slice(2)}`, actions, variables }, { reporter: { stepResult: async (_r, res) => { results.push(res); }, runStatus: async () => {}, networkLog: async () => {} } });
  return { out, results, at: (n) => results.find(r => r.sequence === n) };
}

test('the rules by themselves: what a comparison says, how it is judged, what it refuses', () => {
  const spec = parseCompareSpec({ left: el('Total', '#total'), op: 'equals', as: 'number', right: [{ ...el('Subtotal', '#subtotal'), sign: '+' }, { ...el('Discount', '#discount'), sign: '-' }, { ...el('Tax', '#tax') }] });
  assert.equal(compareWords(spec), 'Total is Subtotal − Discount + Tax');
  assert.equal(valuesOf(spec).length, 4);
  const ok = judgeCompare(spec, [{ text: '$43.25' }, { text: '$45.00' }, { text: '$5.00' }, { text: '$3.25' }]);
  assert.deepEqual([ok.passed, ok.total, ok.left.shown], [true, '43.25', '43.25']);
  const off = judgeCompare(spec, [{ text: '$44.00' }, { text: '$45.00' }, { text: '$5.00' }, { text: '$3.25' }]);
  assert.equal(compareFailureMessage(spec, off), 'Total should be Subtotal − Discount + Tax, which is 43.25, but it is 44 (Subtotal 45, Discount 5, Tax 3.25)');
  const unread = judgeCompare(spec, [{ text: 'Free' }, { text: '$45.00' }, { text: '$5.00' }, { text: '$3.25' }]);
  assert.equal(compareFailureMessage(spec, unread), 'Total should be Subtotal − Discount + Tax, but Total does not read as a number (it reads “Free”)');
  const gone = judgeCompare(spec, [{ text: '$43.25' }, { missing: 'it was not found on the page' }, { text: '$5.00' }, { text: '$3.25' }]);
  assert.match(compareFailureMessage(spec, gone), /but Subtotal could not be read: it was not found on the page$/);
  // A list as one value: how many there are, or all of them added up.
  const count = parseCompareSpec({ left: el('Results', '#found'), op: 'equals', right: [{ kind: 'list', label: 'cards', agg: 'count', locators: ['#cards'], items: { selector: ':scope > li' } }] });
  assert.equal(compareWords(count), 'Results is how many cards there are');
  assert.equal(judgeCompare(count, [{ text: '3 results' }, { texts: ['a', 'b', 'c'] }]).passed, true);
  const sum = parseCompareSpec({ left: el('Subtotal', '#subtotal'), op: 'equals', right: [{ kind: 'list', label: 'prices', agg: 'sum', locators: ['#cards'], items: { selector: ':scope > li' }, part: { selector: '.price' } }] });
  assert.equal(judgeCompare(sum, [{ text: '$45.00' }, { texts: ['$10.00', '$15.00', '$20.00'] }]).passed, true);
  assert.match(compareFailureMessage(sum, judgeCompare(sum, [{ text: '$45.00' }, { texts: ['$10.00', 'Sold out'] }])), /the sum of prices could not be added up: item 2, “Sold out”, does not read as a number$/);
  // Dates and text are between two values.
  const date = parseCompareSpec({ left: el('Arrival', '#arrives'), op: 'after', as: 'date', right: [el('Order date', '#ordered')] });
  assert.equal(compareWords(date), 'Arrival is after Order date');
  assert.equal(judgeCompare(date, [{ text: '30 Nov 2026' }, { text: '27 Nov 2026' }]).passed, true);
  assert.equal(compareFailureMessage(date, judgeCompare(date, [{ text: '26 Nov 2026' }, { text: '27 Nov 2026' }])), 'Arrival should be after Order date, but it is 26 Nov 2026 and Order date is 27 Nov 2026');
  const text = parseCompareSpec({ left: el('Name on top', '#name-top'), op: 'equals', as: 'text', right: [el('Name in the form', '#name-field', { from: 'value' })] });
  assert.equal(judgeCompare(text, [{ text: 'Ana  Lopez' }, { text: 'Ana Lopez' }]).passed, true, 'spaces are not a difference');
  // A remembered value or a plain number is a value too: "one more than it was".
  const more = parseCompareSpec({ left: el('Basket', '#count'), op: 'equals', right: [{ kind: 'value', label: 'what it was', value: '2' }, { kind: 'value', label: '1', value: '1' }] });
  assert.equal(compareWords(more), 'Basket is what it was + 1');
  assert.equal(judgeCompare(more, [{ text: '3' }]).passed, true);
  assert.throws(() => parseCompareSpec({ left: el('A', '#a'), op: 'equals', right: [] }), /nothing to compare its value with/);
  assert.throws(() => parseCompareSpec({ left: el('A', '#a'), op: 'after', as: 'date', right: [el('B', '#b'), el('C', '#c')] }), /A comparison of dates is between two values/);
  assert.throws(() => parseCompareSpec({ left: el('A', '#a'), op: 'contains', as: 'number', right: [el('B', '#b')] }), /a rule this version cannot check/);
  assert.throws(() => parseCompareSpec({ left: { kind: 'element', label: 'A' }, op: 'equals', right: [el('B', '#b')] }), /without saying where it is on the page/);
  assert.deepEqual([detectCompareKind(['$40.00', '3.25']), detectCompareKind(['27 Nov 2026', '2026-11-30']), detectCompareKind(['Ana', '12'])], ['number', 'date', 'text']);
});

test('in a browser: a total against its parts, a count against a list, a sum of a column, dates, a field against a text', async () => {
  await set();
  const total = { left: el('Total', '#total'), op: 'equals', as: 'number', right: [{ ...el('Subtotal', '#subtotal') }, { ...el('Discount', '#discount'), sign: '-' }, { ...el('Tax', '#tax') }] };
  const steps = [
    compare(total),
    compare({ left: el('Results', '#found'), op: 'equals', right: [{ kind: 'list', label: 'cards', agg: 'count', locators: ['#cards'], items: { selector: ':scope > li.card' } }] }),
    compare({ left: el('Subtotal', '#subtotal'), op: 'equals', right: [{ kind: 'list', label: 'prices', agg: 'sum', locators: ['#cards'], items: { selector: ':scope > li.card' }, part: { selector: '.price' } }] }),
    compare({ left: el('Arrival', '#arrives'), op: 'after', as: 'date', right: [el('Order date', '#ordered')] }),
    compare({ left: el('Name on top', '#name-top'), op: 'equals', as: 'text', right: [el('Name in the form', '#name-field', { from: 'value' })] }),
    // A value a script fills in a moment later is waited for.
    compare({ left: el('Late total', '#late'), op: 'equals', right: [el('Total', '#total')] }),
  ];
  const good = await run(steps);
  assert.deepEqual(good.results.map(r => r.status), ['passed', 'passed', 'passed', 'passed', 'passed', 'passed', 'passed']);
  assert.deepEqual([good.at(2).visualComparison.kind, good.at(2).visualComparison.words, good.at(2).visualComparison.total, good.at(2).selectorUsed], ['compare', 'Total is Subtotal − Discount + Tax', '43.25', '#total']);
  await set('total=%2444.00&found=4&arrives=26+Nov+2026&name=Ana+Lopes');
  const bad = await run(steps.slice(0, 5).map(s => ({ ...s, value: JSON.stringify({ ...JSON.parse(s.value), timeoutMs: 300 }) })));
  assert.deepEqual(bad.results.slice(1).map(r => r.errorMessage), [
    'Total should be Subtotal − Discount + Tax, which is 43.25, but it is 44 (Subtotal 45, Discount 5, Tax 3.25)',
    'Results should be how many cards there are, but it is 4 and how many cards there are is 3',
    undefined,
    'Arrival should be after Order date, but it is 26 Nov 2026 and Order date is 27 Nov 2026',
    'Name on top should say the same as Name in the form, but it is “Ana Lopez” and Name in the form is “Ana Lopes”',
  ]);
});

test('one more than it was: a remembered value and a number are values of a comparison; a password is never one', async () => {
  await set('count=2');
  const out = await run([
    { action_type: 'remember', locator_value_1: '#count', value: JSON.stringify({ name: 'BASKET_BEFORE', from: 'text', target: 'Basket' }) },
    { action_type: 'click', locator_value_1: '#add' },
    compare({ left: el('Basket', '#count'), op: 'equals', right: [{ kind: 'value', label: 'what it was before', value: '{{BASKET_BEFORE}}' }, { kind: 'value', label: '1', value: '1' }] }),
    compare({ left: el('Basket', '#count'), op: 'gt', timeoutMs: 300, right: [{ kind: 'value', label: 'what it was before', value: '{{BASKET_BEFORE}}' }, { kind: 'value', label: '5', value: '5' }] }),
    compare({ left: el('Password', '#pw', { from: 'value' }), op: 'equals', as: 'text', timeoutMs: 300, right: [el('Name', '#name-top')] }),
  ]);
  assert.deepEqual(out.results.map(r => r.status), ['passed', 'passed', 'passed', 'passed', 'failed', 'failed']);
  assert.equal(out.at(5).errorMessage, 'Basket should be more than what it was before + 5, which is 7, but it is 3 (what it was before 2, 5 5)');
  assert.match(out.at(6).errorMessage, /Password could not be read: a password field is never read$/);
  assert.equal(JSON.stringify(out.results).includes('hunter22'), false);
});

test('values clicked one by one are a list: the rules are about them together, each named by its label', async () => {
  await set();
  const each = [{ label: 'Subtotal', locators: ['#subtotal'] }, { label: 'Tax', locators: ['#tax'] }, { label: 'Total', locators: ['#total'] }];
  const prices = [1, 2, 3].map(n => ({ label: `price ${n}`, locators: [`#cards li:nth-child(${n}) .price`] }));
  const out = await run([
    values(prices, [{ kind: 'sorted', by: 'number', direction: 'asc' }, { kind: 'sequence', step: 5 }, { kind: 'every', op: 'matches', value: '^\\$\\d+\\.\\d{2}$' }, { kind: 'unique' }, { kind: 'count', op: 'equals', value: 3 }, { kind: 'sum', op: 'equals', value: '45' }]),
    values([...each.slice(0, 2), { label: 'Discount', locators: ['#discount'] }, each[2]], [{ kind: 'pair', a: 4, op: 'lt', b: 1 }]),
    values(each, []),                                   // selected, nothing to check yet: passes when the values can be read
    values(each, [{ kind: 'total', which: 'last' }], { timeoutMs: 300 }),   // 45 + 3.25 is not 43.25 (the discount is missing)
    values([each[0], { label: 'Shipping', locators: ['#no-such-value'] }], [{ kind: 'same' }], { timeoutMs: 300 }),
  ]);
  assert.deepEqual(out.results.map(r => r.status), ['passed', 'passed', 'passed', 'passed', 'failed', 'failed']);
  assert.deepEqual([out.at(2).visualComparison.kind, out.at(2).visualComparison.each, out.at(2).visualComparison.count, out.at(2).visualComparison.results.length], ['list', true, 3, 6]);
  assert.equal(out.at(5).errorMessage, '3 values: Total should be the sum of the others, but it is 43.25 and the others add up to 48.25');
  assert.equal(out.at(6).errorMessage, '2 values: Shipping was not found on the page');
});

// Until 2026-12-06 two numbers were the same when they differed by less than a millionth of
// their size, so from one million upward a difference of 1 was not seen (review of 2026-12-06).
test('values a run remembered: a whole number that is one more is another number, however large', () => {
  const kept = (value, label) => ({ kind: 'value', label, value });
  const judge = (left, op, right) => judgeCompare(parseCompareSpec({ left: kept(left, 'after'), op, right: right.map(([v, sign = '+']) => ({ ...kept(v, v), sign })), as: 'number' }), []);
  assert.equal(judge('10000235', 'notEquals', [['10000234']]).passed, true, 'an order id that is one more is not the same order');
  assert.equal(judge('10000235', 'equals', [['10000234']]).passed, false);
  const same = judge('2500000', 'equals', [['2500000'], ['1']]);
  assert.deepEqual([same.passed, same.total, same.left.shown], [false, '2500001', '2500000'], 'nothing was added: the total after is not the total before + 1');
  assert.equal(judge('2500001', 'equals', [['2500000'], ['1']]).passed, true);
  assert.equal(judge('1700000000000', 'gt', [['1699999000000']]).passed, true, 'a time in milliseconds');
  assert.equal(judge('1699999000000', 'lt', [['1700000000000']]).passed, true);
  assert.equal(judge('10000234', 'gte', [['10000235']]).passed, false);
  assert.equal(judge('10000235', 'lte', [['10000234']]).passed, false);
  // Past 9007199254740992 JavaScript rounds a whole number; a comparison reads it as written.
  const long = judge('9007199254740993', 'equals', [['9007199254740992']]);
  assert.deepEqual([long.passed, long.left.shown, long.terms[0].shown], [false, '9007199254740993', '9007199254740992']);
  assert.equal(judge('9007199254740993', 'equals', [['9007199254740992'], ['1']]).passed, true);
  assert.equal(judge('1234567.89', 'equals', [['1234567.00']]).passed, false, 'nor do 89 cents go unseen');
  assert.equal(judge('1e-7', 'equals', [['1']]).passed, false, 'the way JavaScript writes 0.0000001 is not 1');
});

test('a sum is added up as a person adds it: what binary arithmetic leaves behind is no difference', () => {
  const spec = { left: { kind: 'value', label: 'Total', value: '0.30' }, op: 'equals', as: 'number', right: [{ kind: 'list', label: 'prices', agg: 'sum', locators: ['#cards'], items: { selector: '.card' }, part: { selector: '.price' }, sign: '+' }] };
  const total = (value) => parseCompareSpec({ ...spec, left: { ...spec.left, value } });
  const ok = judgeCompare(total('0.30'), [null, { texts: ['$0.10', '$0.20'] }]);
  assert.deepEqual([ok.passed, ok.total, ok.terms[0].shown], [true, '0.3', '0.3']);
  const many = judgeCompare(total('100.00'), [null, { texts: Array.from({ length: 1000 }, () => '0.10') }]);
  assert.deepEqual([many.passed, many.total], [true, '100']);
  assert.equal(judgeCompare(total('0.31'), [null, { texts: ['$0.10', '$0.20'] }]).passed, false);
  // A site that adds 0.1 and 0.2 its own way shows this for 0.3.
  assert.equal(judgeCompare(total('0.30000000000000004'), [null, { texts: ['$0.10', '$0.20'] }]).passed, true);
});

test('a typed value may be a sum: it is worked out, never read up to its first number', async () => {
  const { readingOf } = await import('./compareCheck.js');
  const n = (value) => { const r = readingOf({ kind: 'value', value }, null, 'number'); return r.ok ? r.n : null; };
  assert.deepEqual(['1,234.50 + 100', '5 + 1', '7', '$12.00', '3 items', '4 +', '5 + x'].map(n), [1334.5, 6, 7, 12, 3, null, null]);
});
