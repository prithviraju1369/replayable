import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNumber, evalNumberExpression, sameNumber, addNumbers, exactNumber, exactExpression, compareNumbers, showExact, showNumber, parseDate, compareDates, showDate, parseColor, showColor, sameStyleValue, compareValue, opWords, opShould, patternOf } from './valueCompare.js';

test('parseNumber reads prices, percentages and both ways of writing thousands', () => {
  const cases = [
    ['42', 42], ['$1,234.50', 1234.5], ['1.234,50 €', 1234.5], ['12 %', 12], ['Total: $0.99', 0.99],
    ['1,234', 1234], ['1,5', 1.5], ['12,50', 12.5], ['1,234,567', 1234567], ['1.234.567', 1234567],
    ['1 234,50', 1234.5], ["1'234.50", 1234.5], ['-5', -5], ['−7.25', -7.25], ['-$12.00', -12],
    ['3 items', 3], ['Qty 10.', 10], ['0,5', 0.5], ['1.234', 1.234], ['₹ 1,00,000', 100000],
  ];
  for (const [text, want] of cases) assert.equal(parseNumber(text), want, text);
  assert.equal(parseNumber('no digits'), null);
  assert.equal(parseNumber(''), null);
  assert.equal(parseNumber(null), null);
});

test('parseNumber does not take a dash between words as a minus', () => {
  assert.equal(parseNumber('Order A-1023'), 1023);
  assert.equal(parseNumber('3 - 5 days'), 3);
});

test('evalNumberExpression reads one number or a sum written with spaces', () => {
  assert.equal(evalNumberExpression('42'), 42);
  assert.equal(evalNumberExpression('$12.00 + $3.36'), 15.36);
  assert.ok(sameNumber(evalNumberExpression('0.1 + 0.2'), 0.3));
  assert.equal(evalNumberExpression('40 - 5'), 35);
  assert.equal(evalNumberExpression('(4 + 1) * 2'), 10);
  assert.equal(evalNumberExpression('10 / 4'), 2.5);
  assert.equal(evalNumberExpression('2 + 3 * 4'), 14);
  assert.equal(evalNumberExpression('3 × 4'), 12);
  assert.equal(evalNumberExpression('-5'), -5);
  assert.equal(evalNumberExpression('1,234.50'), 1234.5);
  assert.equal(evalNumberExpression(''), null);
  assert.equal(evalNumberExpression('abc'), null);
  assert.equal(evalNumberExpression('4 + '), null);
  assert.equal(evalNumberExpression('(4 + 1'), null);
  assert.equal(evalNumberExpression('1 / 0'), null);
});

test('parseDate reads ISO, month names and numeric dates by order', () => {
  assert.equal(parseDate('2026-11-27').day, 20261127);
  assert.equal(parseDate('2026/11/27').day, 20261127);
  assert.equal(parseDate('Delivered on Nov 27, 2026').day, 20261127);
  assert.equal(parseDate('27 November 2026').day, 20261127);
  assert.equal(parseDate('27th of November, 2026').day, 20261127);
  assert.equal(parseDate('Sept 3, 2026').day, 20260903);
  assert.equal(parseDate('11/27/2026').day, 20261127);          // 27 cannot be a month
  assert.equal(parseDate('27/11/2026').day, 20261127);
  assert.equal(parseDate('03/04/2026').day, 20260304);          // mdy by default
  assert.equal(parseDate('03/04/2026', 'dmy').day, 20260403);
  assert.equal(parseDate('27.11.26', 'dmy').day, 20261127);
  assert.equal(parseDate('2026-02-30'), null);                  // no such day
  assert.equal(parseDate('yesterday'), null);
  assert.equal(parseDate('May be 3 items'), null);
});

test('parseDate reads a time next to the date', () => {
  const a = parseDate('2026-11-27T14:05:09Z');
  assert.deepEqual([a.hasTime, a.h, a.min, a.s], [true, 14, 5, 9]);
  const b = parseDate('Nov 27, 2026 2:05 PM');
  assert.deepEqual([b.hasTime, b.h, b.min], [true, 14, 5]);
  const c = parseDate('27 Nov 2026 12:10 am');
  assert.deepEqual([c.hasTime, c.h, c.min], [true, 0, 10]);
  assert.equal(parseDate('Nov 27, 2026').hasTime, false);
  assert.equal(showDate(b), '27 Nov 2026 14:05');
  assert.equal(showDate(parseDate('2026-01-05')), '5 Jan 2026');
});

test('compareDates goes by the second only when both carry a time', () => {
  assert.equal(compareDates(parseDate('2026-11-27 10:00'), parseDate('2026-11-27 12:00')), -1);
  assert.equal(compareDates(parseDate('2026-11-27 10:00'), parseDate('2026-11-27')), 0);
  assert.equal(compareDates(parseDate('2026-11-28'), parseDate('2026-11-27 23:59')), 1);
});

test('colours compare whatever way they are written', () => {
  assert.deepEqual(parseColor('#d32f2f'), [211, 47, 47, 1]);
  assert.deepEqual(parseColor('#FFF'), [255, 255, 255, 1]);
  assert.deepEqual(parseColor('rgb(211, 47, 47)'), [211, 47, 47, 1]);
  assert.deepEqual(parseColor('rgba(0, 0, 0, 0.5)'), [0, 0, 0, 0.5]);
  assert.deepEqual(parseColor('rgb(0 0 0 / 50%)'), [0, 0, 0, 0.5]);
  assert.equal(parseColor('16px'), null);
  assert.equal(showColor('rgb(211, 47, 47)'), '#d32f2f');
  assert.equal(showColor('rgba(0, 0, 0, 0.5)'), '#00000080');
  assert.equal(showColor('16px'), '16px');
  assert.ok(sameStyleValue('rgb(211, 47, 47)', '#D32F2F'));
  assert.ok(!sameStyleValue('rgb(211, 47, 48)', '#D32F2F'));
  assert.ok(sameStyleValue('16px', ' 16PX '));
  assert.ok(!sameStyleValue('16px', '18px'));
});

test('compareValue: text', () => {
  assert.equal(compareValue('equals', '  Order   confirmed ', 'Order confirmed').passed, true);
  assert.equal(compareValue('equals', 'order confirmed', 'Order confirmed').passed, false);
  assert.equal(compareValue('contains', 'Order CONFIRMED today', 'confirmed').passed, true);
  assert.equal(compareValue('notContains', 'Order confirmed', 'error').passed, true);
  assert.equal(compareValue('notContains', 'An Error happened', 'error').passed, false);
  assert.equal(compareValue('matches', '24 items', '^\\d+ items$').passed, true);
  assert.equal(compareValue('matches', 'TOTAL 5', '/total/i').passed, true);
  assert.equal(compareValue('matches', 'x', '(').passed, false);
  assert.match(compareValue('matches', 'x', '(').note, /not valid/);
  assert.equal(compareValue('empty', '   ', null).passed, true);
  assert.equal(compareValue('notEmpty', 'a', null).passed, true);
  assert.ok(patternOf('/a/zz'));
});

test('compareValue: numbers, with a sum on the expected side', () => {
  assert.equal(compareValue('numEquals', 'Total: $15.36', '12.00 + 3.36').passed, true);
  assert.equal(compareValue('numEquals', '$15.37', '12.00 + 3.36').passed, false);
  assert.equal(compareValue('gt', '6 items', '5').passed, true);
  assert.equal(compareValue('gt', '5 items', '5').passed, false);
  assert.equal(compareValue('gte', '5 items', '5').passed, true);
  assert.equal(compareValue('lt', '$49.99', '50').passed, true);
  assert.equal(compareValue('lte', '0.30', '0.1 + 0.2').passed, true);
  assert.match(compareValue('gt', 'none', '5').note, /“none” does not read as a number/);
  assert.match(compareValue('gt', '5', 'lots').note, /“lots” does not read as a number/);
});

test('compareValue: dates', () => {
  assert.equal(compareValue('dateAfter', 'Arrives Nov 30, 2026', '2026-11-27').passed, true);
  assert.equal(compareValue('dateBefore', 'Arrives Nov 30, 2026', '2026-11-27').passed, false);
  assert.equal(compareValue('dateEquals', '27/11/2026 10:15', '2026-11-27').passed, true);
  assert.equal(compareValue('dateEquals', '03/04/2026', '2026-04-03', { dateOrder: 'dmy' }).passed, true);
  assert.equal(compareValue('dateEquals', '03/04/2026', '2026-04-03').passed, false);
  assert.match(compareValue('dateAfter', 'soon', '2026-11-27').note, /“soon” does not read as a date/);
});

test('the comparison in words', () => {
  assert.equal(opWords('equals', 'Paid'), 'is “Paid”');
  assert.equal(opWords('gt', '5'), 'is more than 5');
  assert.equal(opWords('numEquals', '12.00 + 3.36'), 'is the number 12.00 + 3.36');
  assert.equal(opWords('dateBefore', '2026-11-27'), 'is before 2026-11-27');
  assert.equal(opShould('equals', 'Paid'), 'should be “Paid”');
  assert.equal(opShould('contains', 'x'), 'should contain “x”');
  assert.equal(opShould('notContains', 'x'), 'should not contain “x”');
  assert.equal(opShould('matches', '^a$'), 'should match the pattern ^a$');
  assert.equal(opShould('lte', '5'), 'should be at most 5');
  assert.equal(opShould('empty'), 'should be empty');
  assert.equal(opShould('notEmpty'), 'should not be empty');
});

// Until 2026-12-06 two numbers were the same when they differed by less than a millionth of
// their size: from one million upward a difference of 1 was not seen (review of 2026-12-06).
test('two whole numbers are the same only when every digit is, however large they are', () => {
  const is = (op, a, b) => compareValue(op, a, b).passed;
  assert.equal(is('numEquals', 'Order 10000235', '10000234'), false, 'an order id that is one more is another order');
  assert.equal(is('numEquals', '1,000,001', '1000000'), false);
  assert.equal(is('numEquals', '2500000', '2500000 + 1'), false, 'nothing was added');
  assert.equal(is('numEquals', '2500001', '2500000 + 1'), true);
  assert.equal(is('gt', '1700000000000', '1699999000000'), true, 'a time in milliseconds that is later is more');
  assert.equal(is('gte', '1699999000000', '1700000000000'), false);
  assert.equal(is('lt', '10000234', '10000235'), true);
  assert.equal(is('lte', '10000235', '10000234'), false);
  // Past 9007199254740992 JavaScript itself rounds a whole number: read as written.
  assert.equal(is('numEquals', '9007199254740993', '9007199254740992'), false);
  assert.equal(is('gt', '9007199254740993', '9007199254740992'), true);
  assert.equal(is('numEquals', '12345678901234567890', '12345678901234567889 + 1'), true);
  assert.equal(is('numEquals', '12345678901234567890', '12345678901234567891'), false);
  assert.equal(showExact(exactNumber('id 12345678901234567890')), '12345678901234567890', 'and shown with every digit');
  assert.equal(sameNumber(1000000, 1000001), false);
  assert.equal(sameNumber(1000000, 1000000), true);
  assert.equal(showNumber(1700000000001), '1700000000001');
});

test('numbers with a point are the same when they are written the same, sums included', () => {
  const is = (op, a, b) => compareValue(op, a, b).passed;
  assert.equal(is('numEquals', '$1,234,567.89', '1234567.00'), false, '89 cents are a difference at any size');
  assert.equal(is('numEquals', '0.0000001', '0.0000002'), false, 'small numbers are not all the same');
  assert.equal(is('lt', '0.0000001', '0.0000002'), true);
  assert.equal(is('numEquals', '3.1415927', '3.14159265'), false);
  // What a check adds up, it adds up as a person does: no binary arithmetic in between.
  assert.equal(is('numEquals', '$43.35', '40.10 + 3.25'), true);
  assert.equal(is('numEquals', '0.10', '100000.10 - 100000.00'), true);
  assert.equal(is('numEquals', '59.97', '19.99 * 3'), true);
  assert.equal(is('numEquals', '3', '0.3 / 0.1'), true);
  assert.equal(evalNumberExpression('0.1 + 0.2'), 0.3);
  assert.equal(showExact(exactExpression('10 / 3')), '3.333333');
  assert.equal(addNumbers(0.1, 0.2), 0.3);
  assert.equal([0.1, 0.2, -0.3].reduce((a, b) => addNumbers(a, b), 0), 0);
  // What a SITE's own binary arithmetic leaves behind is not a difference: it shows 0.1 + 0.2 like this.
  assert.equal(is('numEquals', '0.30000000000000004', '0.3'), true);
  assert.equal(is('gt', '0.30000000000000004', '0.3'), false);
  assert.equal(sameNumber(0.1 + 0.2, 0.3), true);
  assert.equal(sameNumber(1234567.89, 1234567), false);
  assert.equal(compareNumbers(exactNumber('1.50'), exactNumber('1.5')), 0);
  assert.equal(compareNumbers(exactNumber('-2'), exactNumber('1.5')), -1);
});

test('a number written the way JavaScript writes a very small or a very large one is read whole', () => {
  assert.equal(parseNumber('1e-7'), 1e-7);
  assert.equal(parseNumber('1.5e+21'), 1.5e21);
  assert.equal(parseNumber('-2E3'), -2000);
  assert.equal(compareValue('numEquals', '1e-7', '1').passed, false, '0.0000001 is not 1');
  assert.equal(compareValue('numEquals', '1e-7', '0.0000001').passed, true);
  assert.equal(compareValue('lt', '1e-7', '0.001').passed, true);
  // Only a text that is such a number as a whole: words keep reading as before.
  assert.equal(parseNumber('2e édition'), 2);
  assert.equal(parseNumber('Model 3e'), 3);
  assert.equal(parseNumber('1e99999'), null);
});
