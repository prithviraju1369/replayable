import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { readListItems, parseListSpec, listReadOptions, listPageLimit, sameItems, detectListKind, orderOf, orderWords, listRuleWords, evaluateListRule, evaluateListRules, listFailureMessage, listSummary, ordinalWord, whereSelectorsOf, LIST_MAX_PAGES } from './listCheck.js';

const doc = () => new JSDOM(`<!doctype html><body>
  <table id="orders"><thead><tr><th>Order</th><th>Status</th><th>Total</th></tr></thead><tbody>
    <tr><td>A-1021</td><td>Paid</td><td>$12.00</td></tr>
    <tr><td>A-1022</td><td>Pending</td><td>$9.50</td></tr>
    <tr style="display:none"><td>A-0000</td><td>Hidden</td><td>$1.00</td></tr>
    <tr><td>A-1023</td><td>Paid</td><td>$1,200.00</td></tr>
    <tr class="divider"><td colspan="3"><hr></td></tr>
  </tbody></table>
  <ul id="cards"><li class="card"><h3>Linen shirt</h3><span class="price">$40.00</span><input class="qty" value="2"></li><li class="card"><h3>Mug</h3><span class="price">$8.00</span><input class="qty" value="1"></li><li class="ad">Ad</li></ul>
</body>`).window.document;

test('reading a list: the items a person can see, one part of each, and the parts rows are found by', () => {
  const d = doc();
  const rows = readListItems(d.getElementById('orders'), { items: { selector: ':scope > tbody > tr' }, part: { selector: ':scope > td:nth-child(3)' }, wheres: [':scope > td:nth-child(1)'] });
  assert.deepEqual(rows.items, [{ text: '$12.00', where: ['A-1021'] }, { text: '$9.50', where: ['A-1022'] }, { text: '$1,200.00', where: ['A-1023'] }], 'the hidden row and the divider (it has no third cell) are not items');
  assert.equal(rows.total, 5);
  const cards = readListItems(d.getElementById('cards'), { items: { selector: ':scope > li.card' } });
  // (jsdom has no rendered text: a browser reads "Linen shirt $40.00", with the break between the heading and the price.)
  assert.deepEqual(cards.items.map(i => i.text), ['Linen shirt$40.00', 'Mug$8.00']);
  assert.deepEqual(readListItems(d.getElementById('cards'), { items: { selector: ':scope > li.card' }, part: { selector: '.qty' } }).items.map(i => i.text), ['2', '1'], 'a field says what it holds');
  assert.deepEqual(readListItems(d.getElementById('cards'), { items: { selector: ':scope > li[' } }), { items: [], total: 0, invalid: true });
});

test('the spec must say which items and hold rules', () => {
  assert.throws(() => parseListSpec('{bad'), /its value is not valid JSON/);
  assert.throws(() => parseListSpec(JSON.stringify({ rules: [{ kind: 'unique' }] })), /which items/);
  // No rules is a selection saved in the recorder with its validations still to be added on the platform.
  assert.deepEqual(parseListSpec(JSON.stringify({ items: { selector: 'li' }, rules: [] })).rules, []);
  assert.deepEqual(parseListSpec(JSON.stringify({ items: { selector: 'li' } })).rules, []);
  assert.throws(() => parseListSpec(JSON.stringify({ items: { selector: 'li' }, rules: [{ kind: 'rhymes' }] })), /a rule this version cannot check/);
  // The wait is the step's own, within a minute.
  assert.equal(parseListSpec(JSON.stringify({ items: { selector: 'li' }, timeoutMs: 1e12 })).timeoutMs, 60000);
  assert.equal(parseListSpec(JSON.stringify({ items: { selector: 'li' }, timeoutMs: 300 })).timeoutMs, 300);
  assert.equal(parseListSpec(JSON.stringify({ items: { selector: 'li' }, timeoutMs: 'soon' })).timeoutMs, undefined);
  // Values clicked one by one need no list to sit in; each needs its own selectors.
  const each = parseListSpec(JSON.stringify({ each: [{ label: 'Total', locators: ['#t', ''], from: 'value' }, { label: 'No place' }], rules: [] }));
  assert.deepEqual(each.each, [{ label: 'Total', locators: ['#t'], from: 'value' }]);
  assert.throws(() => parseListSpec(JSON.stringify({ each: [{ label: 'x' }], rules: [] })), /names no values to look at/);
  const spec = parseListSpec(JSON.stringify({ items: { selector: 'tr' }, part: { selector: 'td:nth-child(2)', label: 'Status' }, rules: [{ kind: 'row', where: { selector: 'td:nth-child(1)', label: 'Order', op: 'equals', value: 'A-1' }, op: 'equals', value: 'Paid' }, { kind: 'unique' }] }));
  assert.deepEqual(listReadOptions(spec), { items: { selector: 'tr' }, part: { selector: 'td:nth-child(2)' }, wheres: ['td:nth-child(1)'] });
  assert.deepEqual(whereSelectorsOf(spec.rules), ['td:nth-child(1)']);
});

test('pages: one unless the step names a button; its own number within the engine\'s limit', () => {
  assert.equal(listPageLimit({}), 1);
  assert.equal(listPageLimit({ pages: { next: [], max: 5 } }), 1);
  assert.equal(listPageLimit({ pages: { next: ['#next'] } }), 10);
  assert.equal(listPageLimit({ pages: { next: ['#next'], max: 3 } }), 3);
  assert.equal(listPageLimit({ pages: { next: ['#next'], max: 999 } }), LIST_MAX_PAGES);
  assert.equal(sameItems([{ text: 'a' }, { text: 'b' }], [{ text: 'a' }, { text: 'b' }]), true);
  assert.equal(sameItems([{ text: 'a' }], [{ text: 'b' }]), false);
  assert.equal(sameItems([{ text: 'a' }], [{ text: 'a' }, { text: 'b' }]), false);
});

test('what a list reads as, and how it is ordered now', () => {
  assert.equal(detectListKind(['$12.00', '$9.50', '$1,200.00']), 'number');
  assert.equal(detectListKind(['12 items', '3 items']), 'number');
  assert.equal(detectListKind(['27 Nov 2026', '2026-11-28', 'Dec 1, 2026']), 'date');
  assert.equal(detectListKind(['Linen shirt', 'Mug']), 'text');
  assert.equal(detectListKind(['Room 12 with a view of the three lakes', 'Room 3']), 'text');
  assert.equal(detectListKind(['A-1021', 'A-1022']), 'number', 'short codes read as their numbers');
  assert.equal(detectListKind([]), 'text');
  assert.equal(orderOf(['$9.50', '$12.00', '$1,200.00'], 'number'), 'asc');
  assert.equal(orderOf(['$1,200.00', '$12.00', '$9.50'], 'number'), 'desc');
  assert.equal(orderOf(['$12.00', '$9.50', '$1,200.00'], 'number'), null);
  assert.equal(orderOf(['$5', '$5'], 'number'), 'both');
  assert.equal(orderOf(['apple', 'Banana', 'cherry'], 'text'), 'asc', 'capital and small letters together');
  assert.equal(orderOf(['2026-11-28', '27 Nov 2026'], 'date'), 'desc');
  assert.equal(orderOf(['a', 'x'], 'number'), null, 'not numbers at all');
  assert.equal(orderWords('number', 'asc'), 'low to high');
  assert.equal(orderWords('date', 'desc'), 'newest first');
  assert.equal(orderWords('text', 'asc'), 'A to Z');
  assert.equal(ordinalWord(3), '3rd'); assert.equal(ordinalWord(11), '11th'); assert.equal(ordinalWord(22), '22nd');
});

const items = (...texts) => texts.map(t => ({ text: t, where: [] }));

test('sorted: by number, text or date; equal neighbours are in order; an item that does not read fails', () => {
  assert.equal(evaluateListRule({ kind: 'sorted', by: 'number', direction: 'asc' }, items('$9.50', '$12.00', '$12.00', '$1,200.00')).passed, true);
  const bad = evaluateListRule({ kind: 'sorted', by: 'number', direction: 'asc' }, items('$9.50', '$12.00', '$9.99', '$20'));
  assert.deepEqual(bad, { passed: false, actual: '“$12.00” (2nd) comes before “$9.99” (3rd)' });
  assert.equal(evaluateListRule({ kind: 'sorted', by: 'number', direction: 'desc' }, items('30', '20', '10')).passed, true);
  assert.equal(evaluateListRule({ kind: 'sorted', by: 'text', direction: 'asc' }, items('apple', 'Banana', 'cherry')).passed, true);
  assert.equal(evaluateListRule({ kind: 'sorted', by: 'text', direction: 'desc' }, items('apple', 'Banana')).passed, false);
  assert.equal(evaluateListRule({ kind: 'sorted', by: 'date', direction: 'desc' }, items('Dec 1, 2026', '27 Nov 2026', '2026-11-01')).passed, true);
  assert.equal(evaluateListRule({ kind: 'sorted', by: 'date', direction: 'asc', dateOrder: 'dmy' }, items('03/04/2026', '02/05/2026')).passed, true, '3 April, then 2 May');
  assert.equal(evaluateListRule({ kind: 'sorted', by: 'date', direction: 'asc' }, items('03/04/2026', '02/05/2026')).passed, false, 'read month first: 4 March comes after 5 February');
  assert.deepEqual(evaluateListRule({ kind: 'sorted', by: 'number', direction: 'asc' }, items('5', 'free', '7')), { passed: false, actual: 'the 2nd, “free”, does not read as a number' });
  assert.deepEqual(evaluateListRule({ kind: 'sorted', by: 'number', direction: 'asc' }, []), { passed: false, actual: 'the list is empty' });
});

test('every, none, some: each item, no item, at least one', () => {
  const list = items('Linen shirt', 'Cotton shirt', 'Linen trousers');
  assert.equal(evaluateListRule({ kind: 'every', op: 'contains', value: 'linen' }, items('Linen shirt', 'Linen trousers')).passed, true);
  assert.deepEqual(evaluateListRule({ kind: 'every', op: 'contains', value: 'shirt' }, list), { passed: false, actual: 'the 3rd is “Linen trousers”' });
  assert.deepEqual(evaluateListRule({ kind: 'every', op: 'lt', value: '50' }, items('$40', '$60', '$70')), { passed: false, actual: 'the 2nd is “$60”, and 1 more' });
  assert.match(evaluateListRule({ kind: 'every', op: 'lt', value: '50' }, items('$40', 'free')).actual, /“free” does not read as a number/);
  assert.equal(evaluateListRule({ kind: 'every', op: 'matches', value: '^[A-Z]-\\d{4}$' }, items('A-1021', 'B-0007')).passed, true);
  assert.equal(evaluateListRule({ kind: 'none', op: 'contains', value: 'out of stock' }, list).passed, true);
  assert.deepEqual(evaluateListRule({ kind: 'none', op: 'contains', value: 'trousers' }, list), { passed: false, actual: 'the 3rd is “Linen trousers”' });
  assert.equal(evaluateListRule({ kind: 'none', op: 'contains', value: 'x' }, []).passed, true, 'an empty list has no such item');
  assert.equal(evaluateListRule({ kind: 'some', op: 'equals', value: 'Cotton shirt' }, list).passed, true);
  assert.deepEqual(evaluateListRule({ kind: 'some', op: 'equals', value: 'Wool hat' }, list), { passed: false, actual: 'none of the 3 does' });
  assert.deepEqual(evaluateListRule({ kind: 'every', op: 'contains', value: 'x' }, []), { passed: false, actual: 'the list is empty' });
});

test('unique and count', () => {
  assert.equal(evaluateListRule({ kind: 'unique' }, items('A-1', 'A-2', 'A-3')).passed, true);
  assert.deepEqual(evaluateListRule({ kind: 'unique' }, items('A-1', 'A-2', 'A-1')), { passed: false, actual: '“A-1” is there twice (1st and 3rd)' });
  assert.equal(evaluateListRule({ kind: 'count', op: 'equals', value: 3 }, items('a', 'b', 'c')).passed, true);
  assert.deepEqual(evaluateListRule({ kind: 'count', op: 'gte', value: 5 }, items('a', 'b', 'c')), { passed: false, actual: 'there are 3' });
  assert.equal(evaluateListRule({ kind: 'count', op: 'equals', value: 0 }, []).passed, true, 'a list that should be empty');
  assert.equal(evaluateListRule({ kind: 'count', op: 'lte', value: 2 }, items('a')).passed, true);
});

test('a row found by another part: the order just placed has the status it should', () => {
  const spec = { items: { selector: 'tr' }, part: { selector: 'td:nth-child(2)', label: 'Status' }, rules: [{ kind: 'row', where: { selector: 'td:nth-child(1)', label: 'Order', op: 'equals', value: 'A-1022' }, op: 'equals', value: 'Paid' }] };
  const rows = [{ text: 'Paid', where: ['A-1021'] }, { text: 'Pending', where: ['A-1022'] }, { text: 'Paid', where: ['A-1023'] }];
  const [missed] = evaluateListRules(spec, rows);
  assert.equal(missed.passed, false);
  assert.equal(missed.words, 'in the row where Order is “A-1022”, Status is “Paid”');
  assert.equal(listFailureMessage('table “Orders”', [missed], spec), 'Table “Orders”: in the row where Order is “A-1022”, Status should be “Paid” (it reads “Pending”)');
  spec.rules[0].where.value = 'A-1023';
  assert.equal(evaluateListRules(spec, rows)[0].passed, true);
  spec.rules[0].where.value = 'A-9999';
  const [none] = evaluateListRules(spec, rows);
  assert.equal(listFailureMessage('table “Orders”', [none], spec), 'Table “Orders”: there should be a row where Order is “A-9999”, but there is no row where Order is “A-9999” among 3');
});

test('rules in words, and the failure sentence', () => {
  const spec = { part: { label: 'Price' } };
  assert.equal(listRuleWords({ kind: 'sorted', by: 'number', direction: 'asc' }), 'sorted low to high');
  assert.equal(listRuleWords({ kind: 'every', op: 'contains', value: 'shirt' }), 'every item contains “shirt”');
  assert.equal(listRuleWords({ kind: 'none', op: 'equals', value: 'Out of stock' }), 'no item is “Out of stock”');
  assert.equal(listRuleWords({ kind: 'some', op: 'gt', value: '100' }), 'at least one item is more than 100');
  assert.equal(listRuleWords({ kind: 'unique' }), 'no two are the same');
  assert.equal(listRuleWords({ kind: 'count', op: 'gte', value: 5 }), 'at least 5 items');
  assert.equal(listRuleWords({ kind: 'count', op: 'equals', value: 1 }), '1 item');
  const results = evaluateListRules({ ...spec, rules: [{ kind: 'sorted', by: 'number', direction: 'asc' }, { kind: 'unique' }, { kind: 'count', op: 'gte', value: 5 }, { kind: 'none', op: 'gt', value: '100' }, { kind: 'every', op: 'lt', value: '10' }] }, items('$12.00', '$9.50', '$12.00', '$1,200.00'));
  assert.equal(listFailureMessage('column “Price”', results, spec), 'Column “Price”: should be sorted low to high, but “$12.00” (1st) comes before “$9.50” (2nd); no two should be the same, but “$12.00” is there twice (1st and 3rd); there should be at least 5 items, but there are 4; no item should be more than 100, but the 4th is “$1,200.00”; every item should be less than 10, but the 1st is “$12.00”, and 2 more');
  assert.deepEqual(listSummary(items('a', 'b'), 2), { count: 2, pages: 2, sample: ['a', 'b'] });
});

test('sorted as a program sorts unasked: by characters, capitals first', () => {
  const list = (...texts) => texts.map(text => ({ text }));
  const rule = (by, direction = 'asc') => ({ kind: 'sorted', by, direction });
  const passes = (by, texts, d) => evaluateListRule(rule(by, d), list(...texts), { rules: [] }).passed;
  assert.deepEqual([passes('code', ['Banana', 'Zebra', 'apple']), passes('text', ['Banana', 'Zebra', 'apple'])], [true, false]);
  assert.deepEqual([passes('code', ['apple', 'Banana', 'Zebra']), passes('text', ['apple', 'Banana', 'Zebra'])], [false, true]);
  assert.equal(passes('code', ['apple', 'Zebra', 'Banana'], 'desc'), true);
  assert.equal(orderWords('code', 'asc'), 'A to Z, capitals first'); assert.equal(listRuleWords(rule('code', 'desc'), {}), 'sorted Z to A, capitals last');
  // What a program gives for the same list is what it accepts.
  for (const texts of [['b', 'A', 'a', 'B', 'é', 'z', 'Z', '10', '9', ' x'], ['Sauce Labs Onesie', 'Sauce Labs Bolt T-Shirt', 'Test.allTheThings() T-Shirt (Red)']]) assert.equal(passes('code', [...texts].sort()), true, texts.join());
});

// valueCompare.js sameNumber, until 2026-12-06: the same within a millionth of their size.
test('large whole numbers in a list: one more is not the same, and prices add up as written', () => {
  const items = (...texts) => texts.map(text => ({ text }));
  assert.equal(evaluateListRule({ kind: 'sequence' }, items('10000234', '10000235', '10000236')).passed, true);
  assert.equal(evaluateListRule({ kind: 'sequence' }, items('10000234', '10000236')).passed, false, 'order 10000236 does not follow 10000234');
  assert.equal(evaluateListRule({ kind: 'pair', a: 1, b: 2, op: 'equals' }, items('1700000000000', '1700000000001')).passed, false);
  assert.equal(evaluateListRule({ kind: 'pair', a: 2, b: 1, op: 'gt' }, items('1700000000000', '1700000000001')).passed, true);
  assert.equal(evaluateListRule({ kind: 'sum', op: 'equals', value: '2000001' }, items('1000000', '1000000')).passed, false);
  assert.equal(evaluateListRule({ kind: 'total', which: 'last' }, items('1,000,000', '1,000,000', '2,000,001')).passed, false);
  // A long list of prices adds up to what a person adds it up to (in binary it is 99.9999999999986).
  const tenths = items(...Array.from({ length: 1000 }, () => '$0.10'));
  assert.deepEqual(evaluateListRule({ kind: 'sum', op: 'equals', value: '100' }, tenths), { passed: true, actual: 'they add up to 100' });
  assert.equal(evaluateListRule({ kind: 'total', which: 'last' }, [...tenths, { text: '$100.00' }]).passed, true);
  assert.equal(evaluateListRule({ kind: 'total', which: 'last' }, items('0.10', '0.20', '-0.30', '0.00')).passed, true, 'what cancels out is 0');
  assert.equal(evaluateListRule({ kind: 'sequence', step: 0.1 }, items('0.1', '0.2', '0.3', '0.4')).passed, true);
});
