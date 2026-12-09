import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDate, addToDay, dayIn, cleanConfig, makeValue, nameProblem, DATE_PRESETS, KINDS, newRunId } from './placeholderFormat.js';

const DEC_7 = { y: 2026, m: 12, d: 7 };        // a Monday

test('formatDate: every token', () => {
  assert.equal(formatDate(DEC_7, 'YYYY'), '2026');
  assert.equal(formatDate(DEC_7, 'YY'), '26');
  assert.equal(formatDate(DEC_7, 'MMMM'), 'December');
  assert.equal(formatDate(DEC_7, 'MMM'), 'Dec');
  assert.equal(formatDate(DEC_7, 'MM'), '12');
  assert.equal(formatDate(DEC_7, 'M'), '12');
  assert.equal(formatDate(DEC_7, 'DD'), '07');
  assert.equal(formatDate(DEC_7, 'D'), '7');
  assert.equal(formatDate(DEC_7, 'dddd'), 'Monday');
  assert.equal(formatDate(DEC_7, 'ddd'), 'Mon');
  assert.equal(formatDate(DEC_7, 'Do'), '7th');
  assert.equal(formatDate({ y: 2026, m: 1, d: 5 }, 'M/D/YY MM-DD'), '1/5/26 01-05');
  assert.equal(formatDate({ y: 2005, m: 3, d: 9 }, 'YY'), '05');
  assert.equal(formatDate(DEC_7, 'YYYY YY MMMM MMM MM M DD D dddd ddd Do'), '2026 26 December Dec 12 12 07 7 Monday Mon 7th');
  // The real case: a hotel site writes "Mon, Dec 7 - Tue, Dec 8".
  assert.equal(`${formatDate(DEC_7, 'ddd, MMM D')} - ${formatDate(addToDay(DEC_7, 1, 'day'), 'ddd, MMM D')}`, 'Mon, Dec 7 - Tue, Dec 8');
});

test('formatDate: ordinals and weekdays', () => {
  const ord = (d) => formatDate({ y: 2026, m: 1, d }, 'Do');
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 24, 30, 31].map(ord), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '24th', '30th', '31st']);
  assert.deepEqual([6, 7, 8, 9, 10, 11, 12].map((d) => formatDate({ y: 2026, m: 12, d }, 'dddd')), ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);
  assert.equal(formatDate({ y: 2028, m: 2, d: 29 }, 'dddd, MMMM Do, YYYY'), 'Tuesday, February 29th, 2028');
});

test('formatDate: [brackets] are literal, every other character passes through', () => {
  assert.equal(formatDate(DEC_7, '[Week of] MMM D'), 'Week of Dec 7');
  assert.equal(formatDate(DEC_7, '[YYYY-MM-DD] is YYYY-MM-DD'), 'YYYY-MM-DD is 2026-12-07');
  assert.equal(formatDate(DEC_7, '[]D'), '7');
  assert.equal(formatDate(DEC_7, 'D [at] noon!'), '7 at noon!');
  // An opening bracket without a closing one is a character like any other.
  assert.equal(formatDate(DEC_7, '[D'), '[7');
  assert.equal(formatDate(DEC_7, 'D.M.YYYY [(x)]'), '7.12.2026 (x)');
  // A placeholder stored before times existed reads the date tokens only: its letters stay letters.
  assert.equal(formatDate(DEC_7, 'D.M.YYYY (x) at h', { dateOnly: true }), '7.12.2026 (x) at h');
  assert.equal(formatDate(DEC_7, ''), '');
});

test('addToDay: days and weeks either way, across months and years', () => {
  assert.deepEqual(addToDay(DEC_7, 1, 'day'), { y: 2026, m: 12, d: 8 });
  assert.deepEqual(addToDay({ y: 2026, m: 1, d: 1 }, -1, 'day'), { y: 2025, m: 12, d: 31 });
  assert.deepEqual(addToDay(DEC_7, 4, 'week'), { y: 2027, m: 1, d: 4 });
  assert.deepEqual(addToDay(DEC_7, -2, 'week'), { y: 2026, m: 11, d: 23 });
  assert.deepEqual(addToDay(DEC_7, 0, 'day'), DEC_7);
});

test('addToDay: months and years keep the day, or take the month\'s last', () => {
  assert.deepEqual(addToDay({ y: 2026, m: 1, d: 31 }, 1, 'month'), { y: 2026, m: 2, d: 28 });
  assert.deepEqual(addToDay({ y: 2028, m: 1, d: 31 }, 1, 'month'), { y: 2028, m: 2, d: 29 });
  assert.deepEqual(addToDay({ y: 2026, m: 3, d: 31 }, -1, 'month'), { y: 2026, m: 2, d: 28 });
  assert.deepEqual(addToDay({ y: 2026, m: 12, d: 31 }, 2, 'month'), { y: 2027, m: 2, d: 28 });
  assert.deepEqual(addToDay({ y: 2026, m: 1, d: 15 }, -13, 'month'), { y: 2024, m: 12, d: 15 });
  assert.deepEqual(addToDay({ y: 2028, m: 2, d: 29 }, 1, 'year'), { y: 2029, m: 2, d: 28 });
  assert.deepEqual(addToDay({ y: 2028, m: 2, d: 29 }, -18, 'year'), { y: 2010, m: 2, d: 28 });
  assert.deepEqual(addToDay(DEC_7, -18, 'year'), { y: 2008, m: 12, d: 7 });
});

test('dates at midnight: the day of the zone, the placeholder\'s own zone over the run\'s', () => {
  const lateInNewYork = new Date('2026-12-08T04:30:00Z');     // 23:30 on Dec 7 in New York, 10:00 on Dec 8 in Kolkata
  assert.deepEqual(dayIn('America/New_York', lateInNewYork), DEC_7);
  assert.deepEqual(dayIn('Asia/Kolkata', lateInNewYork), { y: 2026, m: 12, d: 8 });
  const config = cleanConfig('date', { offset: { amount: 0, unit: 'day' }, format: 'ddd, MMM D' });
  assert.equal(makeValue('date', config, { timezone: 'America/New_York', now: lateInNewYork }), 'Mon, Dec 7');
  assert.equal(makeValue('date', config, { timezone: 'Asia/Kolkata', now: lateInNewYork }), 'Tue, Dec 8');
  // Without a zone: New York, the browsers' default.
  assert.equal(makeValue('date', config, { now: lateInNewYork }), 'Mon, Dec 7');
  const own = cleanConfig('date', { offset: { amount: 0, unit: 'day' }, format: 'ddd, MMM D', timezone: 'Asia/Kolkata' });
  assert.equal(makeValue('date', own, { timezone: 'America/New_York', now: lateInNewYork }), 'Tue, Dec 8');
  // A minute past midnight in New York: the next day there.
  assert.equal(makeValue('date', config, { timezone: 'America/New_York', now: new Date('2026-12-08T05:01:00Z') }), 'Tue, Dec 8');
  // A negative offset from that day.
  const yesterday = cleanConfig('date', { offset: { amount: -1, unit: 'day' }, format: 'YYYY-MM-DD' });
  assert.equal(makeValue('date', yesterday, { timezone: 'America/New_York', now: lateInNewYork }), '2026-12-06');
  assert.equal(makeValue('date', yesterday, { timezone: 'Asia/Kolkata', now: lateInNewYork }), '2026-12-07');
  const nextMonth = cleanConfig('date', { offset: { amount: 1, unit: 'month' }, format: 'MMM D' });
  assert.equal(makeValue('date', nextMonth, { timezone: 'UTC', now: new Date('2026-01-31T12:00:00Z') }), 'Feb 28');
});

test('cleanConfig: the one form settings are kept in', () => {
  assert.deepEqual(cleanConfig('date', { offset: { amount: '-18', unit: 'year' }, format: 'MM/DD/YYYY', timezone: ' Europe/Berlin ', extra: 1 }), { offset: { amount: -18, unit: 'year' }, format: 'MM/DD/YYYY', timezone: 'Europe/Berlin', language: 'en', then: null });
  assert.deepEqual(cleanConfig('date', { format: 'D' }), { offset: { amount: 0, unit: 'day' }, format: 'D', timezone: null, language: 'en', then: null });
  assert.deepEqual(cleanConfig('random_number', { min: 1, max: 28 }), { min: 1, max: 28 });
  assert.deepEqual(cleanConfig('random_number', { min: 5, max: 5 }), { min: 5, max: 5 });
  assert.deepEqual(cleanConfig('random_number', { min: -10, max: '10' }), { min: -10, max: 10 });
  assert.deepEqual(cleanConfig('random_letters', { length: 1 }), { length: 1 });
  assert.deepEqual(cleanConfig('unique_text', { length: 64 }), { length: 64 });
  assert.deepEqual(cleanConfig('unique_email', {}), { base: null });
  assert.deepEqual(cleanConfig('unique_email', { base: 'qa@yourcompany.com' }), { base: 'qa@yourcompany.com' });
  assert.deepEqual(cleanConfig('timestamp', {}), { unit: 'seconds' });
  assert.deepEqual(cleanConfig('timestamp', { unit: 'milliseconds' }), { unit: 'milliseconds' });
  assert.equal(KINDS.length, 28);
});

test('cleanConfig: what cannot be used is refused in a sentence (400 INVALID)', () => {
  const refused = (kind, config, words) => assert.throws(() => cleanConfig(kind, config), (err) => err.status === 400 && err.code === 'INVALID' && words.test(err.message) && /\.$/.test(err.message));
  refused('weather', {}, /Choose what the placeholder makes/);
  refused('date', { offset: { amount: 1, unit: 'decade' }, format: 'D' }, /days, weeks, months or years/);
  refused('date', { offset: { amount: 1.5, unit: 'day' }, format: 'D' }, /whole number/);
  refused('date', { offset: { amount: 201, unit: 'year' }, format: 'D' }, /at most 200 years/);
  refused('date', { offset: { amount: 1, unit: 'day' } }, /how the date is written/);
  refused('date', { format: 'foo' }, /no part of the date/);
  refused('date', { format: '[YYYY]' }, /no part of the date/);
  refused('date', { format: 'D'.repeat(101) }, /at most 100 characters/);
  refused('date', { format: 'D', timezone: 'Mars/Olympus' }, /not a time zone/);
  refused('random_number', { min: 28, max: 1 }, /must not be larger/);
  refused('random_number', { min: 1 }, /smallest and the largest/);
  refused('random_number', { min: 0, max: 1e15 }, /14 digits/);
  refused('random_letters', { length: 0 }, /from 1 to 64/);
  refused('random_letters', { length: 65 }, /from 1 to 64/);
  refused('unique_text', { length: 3 }, /from 4 to 64/);
  refused('unique_email', { base: 'not an address' }, /email address/);
  refused('timestamp', { unit: 'minutes' }, /seconds or milliseconds/);
});

test('nameProblem: capital letters, digits and underscores, never a built-in name', () => {
  assert.equal(nameProblem('CHECK_IN'), null);
  assert.equal(nameProblem('A1'), null);
  for (const bad of ['', 'A', 'check_in', '1ABC', 'CHECK-IN', 'A'.repeat(65), null]) assert.match(nameProblem(bad), /name/, String(bad));
  for (const builtIn of ['TODAY', 'TOMORROW_MDY', 'UNIQUE_EMAIL', 'RANDOM_NUMBER_1_TO_28', 'RANDOM_LETTERS_5', 'TODAY_PLUS_10_DAYS', 'TIMESTAMP']) {
    assert.match(nameProblem(builtIn), /already makes for every run\. Choose another name/, builtIn);
  }
});

test('makeValue: each kind', () => {
  const now = new Date('2026-12-07T15:00:00.123Z');
  const random = (min, max) => max - 1;          // always the largest
  assert.equal(makeValue('random_number', { min: 1, max: 28 }, { random }), '28');
  assert.equal(makeValue('random_number', { min: -5, max: -5 }, { random }), '-5');
  assert.equal(makeValue('random_number', { min: 1, max: 28 }, { random: () => 0 }), '1');
  for (let i = 0; i < 50; i++) { const n = Number(makeValue('random_number', { min: 3, max: 4 })); assert.ok(n === 3 || n === 4); }
  assert.match(makeValue('random_letters', { length: 12 }), /^[a-z]{12}$/);
  assert.match(makeValue('unique_text', { length: 20 }), /^[a-z][a-z0-9]{19}$/);
  assert.equal(makeValue('unique_email', { base: 'qa@yourcompany.com' }, { id: 'k3x9p2ab' }), 'qa+k3x9p2ab@yourcompany.com');
  assert.equal(makeValue('unique_email', { base: 'qa+old@yourcompany.com' }, { id: 'k3x9p2ab' }), 'qa+k3x9p2ab@yourcompany.com');
  assert.equal(makeValue('unique_email', { base: null }, { id: 'k3x9p2ab' }), 'test.k3x9p2ab@example.com');
  assert.equal(makeValue('timestamp', { unit: 'seconds' }, { now }), String(Math.floor(now.getTime() / 1000)));
  assert.equal(makeValue('timestamp', { unit: 'milliseconds' }, { now }), String(now.getTime()));
  assert.match(newRunId(), /^[a-z][a-z0-9]{7}$/);
});

test('DATE_PRESETS: the thirteen formats, each with a label in words', () => {
  assert.deepEqual(DATE_PRESETS.map((p) => p.format), ['YYYY-MM-DD', 'MM/DD/YYYY', 'DD/MM/YYYY', 'MMM D', 'ddd, MMM D', 'dddd, MMMM D, YYYY', 'MMMM D, YYYY', 'D MMM YYYY', 'DD.MM.YYYY', 'h:mm A', 'HH:mm', 'MMM D, h:mm A', 'YYYY-MM-DD[T]HH:mm:ssZ']);
  for (const p of DATE_PRESETS) assert.ok(typeof p.label === 'string' && p.label.length > 5 && !/[A-Z]{2}/.test(p.label.replace('ISO', '')), p.format);
  const at = { ...DEC_7, H: 22, mi: 5, s: 9 };
  assert.deepEqual(DATE_PRESETS.map((p) => formatDate(at, p.format, { timezone: 'Asia/Kolkata' })), ['2026-12-07', '12/07/2026', '07/12/2026', 'Dec 7', 'Mon, Dec 7', 'Monday, December 7, 2026', 'December 7, 2026', '7 Dec 2026', '07.12.2026', '10:05 PM', '22:05', 'Dec 7, 10:05 PM', '2026-12-07T22:05:09+05:30']);
});

test('a template may not name what decides how a run reaches the site, and a filled one stays under the limit', async () => {
  const { fillTemplate, FILLED_MOST } = await import('./placeholderFormat.js');
  assert.throws(() => cleanConfig('template', { text: 'a {{HEADER_TOKEN}}' }), /HEADER_TOKEN/);
  assert.throws(() => cleanConfig('template', { text: '{{PROXY_URL}} and {{BASE_URL}}' }), /PROXY_URL, BASE_URL/);
  assert.equal(fillTemplate('{{HEADER_X}}', { HEADER_X: 'secret' }), '{{HEADER_X}}');
  assert.throws(() => fillTemplate('{{A}}{{A}}', { A: 'x'.repeat(FILLED_MOST) }), /longer than 10000/);
  assert.equal(fillTemplate('{{A}}', { A: 'x'.repeat(FILLED_MOST) }).length, FILLED_MOST);
});
