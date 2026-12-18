// The kinds and options added to dynamic placeholders after the first release: times of day, day rules,
// languages, made-up people, ids, amounts, texts, passwords, lists, templates, counters and payment
// details for tests (lib/placeholderFormat.js, lib/fakePeople.js, lib/madeUpText.js, lib/testPayments.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDate, addToDay, applyThen, cleanConfig, makeValue, momentIn, instantOf, isoWeek, KINDS, KIND_DETAILS, THEN_RULES,
  namesInTemplate, fillTemplate, counterText, LANGUAGES, AMOUNT_LANGUAGES, CURRENCIES, COUNTRIES,
} from './placeholderFormat.js';
import { PEOPLE_KINDS, LISTS, plainLetters } from './fakePeople.js';
import { ibanValid, testCard } from './testPayments.js';
import { cycleProblem } from '../services/dynamicPlaceholderService.js';

const DEC_7 = { y: 2026, m: 12, d: 7 };        // a Monday
const at = (H, mi = 0, s = 0, day = DEC_7) => ({ ...day, H, mi, s, ms: 0 });
const date = (config, opts) => makeValue('date', cleanConfig('date', config), opts);
const refused = (kind, config, words) => assert.throws(() => cleanConfig(kind, config), (err) => err.status === 400 && err.code === 'INVALID' && words.test(err.message) && /\.$/.test(err.message), `${kind} ${JSON.stringify(config)}`);

test('time tokens: H HH h hh mm ss A a', () => {
  const t = at(9, 5, 3);
  assert.equal(formatDate(t, 'H HH h hh mm ss A a'), '9 09 9 09 05 03 AM am');
  assert.equal(formatDate(at(21, 45, 59), 'H HH h hh mm ss A a'), '21 21 9 09 45 59 PM pm');
  assert.equal(formatDate(DEC_7, 'HH:mm'), '00:00', 'a day alone is at midnight');
});

test('12-hour clock around midnight and noon', () => {
  const twelve = (H, mi) => formatDate(at(H, mi), 'h:mm A');
  assert.deepEqual([twelve(0, 0), twelve(0, 30), twelve(11, 59), twelve(12, 0), twelve(12, 1), twelve(13, 0), twelve(23, 59)],
    ['12:00 AM', '12:30 AM', '11:59 AM', '12:00 PM', '12:01 PM', '1:00 PM', '11:59 PM']);
  assert.equal(formatDate(at(0, 0), 'hh a'), '12 am');
  assert.equal(formatDate(at(12, 0), 'hh a'), '12 pm');
});

test('Q, W, Z, X and x', () => {
  assert.deepEqual([1, 3, 4, 6, 7, 9, 10, 12].map((m) => formatDate({ y: 2026, m, d: 1 }, 'Q')), ['1', '1', '2', '2', '3', '3', '4', '4']);
  // ISO weeks: 2026-01-01 is a Thursday (week 1); 2027-01-01 a Friday (week 53 of 2026); 2024-12-30 is week 1 of 2025.
  assert.equal(isoWeek({ y: 2026, m: 1, d: 1 }), 1);
  assert.equal(isoWeek({ y: 2027, m: 1, d: 1 }), 53);
  assert.equal(isoWeek({ y: 2024, m: 12, d: 30 }), 1);
  assert.equal(formatDate(DEC_7, '[week] W'), 'week 50');
  const now = new Date('2026-12-07T15:04:05.123Z');
  assert.equal(date({ format: 'Z' }, { timezone: 'Asia/Kolkata', now }), '+05:30');
  assert.equal(date({ format: 'Z' }, { timezone: 'America/New_York', now }), '-05:00');
  assert.equal(date({ format: 'Z' }, { timezone: 'America/New_York', now: new Date('2026-07-01T12:00:00Z') }), '-04:00', 'summer time');
  assert.equal(date({ format: 'Z' }, { timezone: 'UTC', now }), '+00:00');
  assert.equal(date({ format: 'X' }, { timezone: 'Asia/Kolkata', now }), String(Math.floor(now.getTime() / 1000)));
  assert.equal(date({ format: 'x' }, { timezone: 'America/New_York', now }), String(now.getTime()));
  // A day later is that much later (24 hours here; no change of clocks in between).
  assert.equal(date({ format: 'x', offset: { amount: 1, unit: 'day' } }, { timezone: 'Asia/Kolkata', now }), String(now.getTime() + 86400000));
  assert.equal(instantOf(momentIn('Europe/Berlin', now), 'Europe/Berlin'), now.getTime());
  assert.equal(date({ format: 'YYYY-MM-DD[T]HH:mm:ssZ' }, { timezone: 'Asia/Kolkata', now }), '2026-12-07T20:34:05+05:30');
});

test('minute and hour offsets across a change of day', () => {
  const late = new Date('2026-12-08T04:30:00Z');      // 23:30 on Mon Dec 7 in New York
  assert.equal(date({ format: 'ddd D HH:mm', offset: { amount: 45, unit: 'minute' } }, { timezone: 'America/New_York', now: late }), 'Tue 8 00:15');
  assert.equal(date({ format: 'ddd D HH:mm', offset: { amount: 2, unit: 'hour' } }, { timezone: 'America/New_York', now: late }), 'Tue 8 01:30');
  assert.equal(date({ format: 'ddd D HH:mm', offset: { amount: -24, unit: 'hour' } }, { timezone: 'America/New_York', now: late }), 'Sun 6 23:30');
  const early = new Date('2026-12-07T05:10:00Z');     // 00:10 on Dec 7 in New York
  assert.equal(date({ format: 'D h:mm A', offset: { amount: -15, unit: 'minute' } }, { timezone: 'America/New_York', now: early }), '6 11:55 PM');
  // Across the night the clocks go back (Nov 1 2026, 2:00 → 1:00 in New York): 3 hours of real time.
  assert.equal(date({ format: 'HH:mm', offset: { amount: 3, unit: 'hour' } }, { timezone: 'America/New_York', now: new Date('2026-11-01T04:30:00Z') }), '02:30');
  refused('date', { format: 'D', offset: { amount: 105192001, unit: 'minute' } }, /at most 105192000 minutes/);
  refused('date', { format: 'D', offset: { amount: 1.5, unit: 'hour' } }, /How many hours .* whole number/);
});

test('working days skip Saturday and Sunday, either way', () => {
  const FRI = { y: 2026, m: 12, d: 11 }, SAT = { y: 2026, m: 12, d: 12 }, SUN = { y: 2026, m: 12, d: 13 }, MON = { y: 2026, m: 12, d: 14 };
  assert.deepEqual(addToDay(FRI, 1, 'working_day'), MON);
  assert.deepEqual(addToDay(SAT, 1, 'working_day'), MON);
  assert.deepEqual(addToDay(SUN, 1, 'working_day'), MON);
  assert.deepEqual(addToDay(MON, -1, 'working_day'), FRI);
  assert.deepEqual(addToDay(SUN, -1, 'working_day'), FRI);
  assert.deepEqual(addToDay(SAT, 0, 'working_day'), SAT, 'none: the day itself');
  assert.deepEqual(addToDay(DEC_7, 5, 'working_day'), MON);
  assert.deepEqual(addToDay(SAT, 5, 'working_day'), { y: 2026, m: 12, d: 18 }, 'Saturday + 5 = the Friday after');
  assert.deepEqual(addToDay(FRI, 3, 'working_day'), { y: 2026, m: 12, d: 16 });
  assert.deepEqual(addToDay(DEC_7, -6, 'working_day'), { y: 2026, m: 11, d: 27 });
  // The same as counting one by one, for every start of a fortnight and up to 23 either way.
  for (let start = 0; start < 14; start++) {
    const from = addToDay(DEC_7, start, 'day');
    for (const n of [-23, -11, -7, -5, -4, -1, 1, 4, 5, 6, 10, 23]) {
      let d = from, left = Math.abs(n);
      while (left > 0) { d = addToDay(d, Math.sign(n), 'day'); const w = new Date(Date.UTC(d.y, d.m - 1, d.d)).getUTCDay(); if (w !== 0 && w !== 6) left--; }
      assert.deepEqual(addToDay(from, n, 'working_day'), d, `${JSON.stringify(from)} ${n}`);
    }
  }
  assert.equal(date({ format: 'ddd, MMM D', offset: { amount: 1, unit: 'working_day' } }, { timezone: 'UTC', now: new Date('2026-12-11T12:00:00Z') }), 'Mon, Dec 14');
});

test('then: each rule', () => {
  const t = at(10, 7, 30);                       // Mon Dec 7 2026, 10:07:30
  const day = (rule, from = t) => { const r = applyThen(from, rule); return `${formatDate(r, 'ddd YYYY-MM-DD HH:mm:ss')}`; };
  assert.equal(day('next_monday'), 'Mon 2026-12-14 10:07:30', 'on a Monday: the one after');
  assert.equal(day('next_tuesday'), 'Tue 2026-12-08 10:07:30');
  assert.equal(day('next_wednesday'), 'Wed 2026-12-09 10:07:30');
  assert.equal(day('next_thursday'), 'Thu 2026-12-10 10:07:30');
  assert.equal(day('next_friday'), 'Fri 2026-12-11 10:07:30');
  assert.equal(day('next_saturday'), 'Sat 2026-12-12 10:07:30');
  assert.equal(day('next_sunday'), 'Sun 2026-12-13 10:07:30');
  assert.equal(day('next_friday', at(9, 0, 0, { y: 2026, m: 12, d: 11 })), 'Fri 2026-12-18 09:00:00', 'on a Friday: the one after');
  assert.equal(day('start_of_month'), 'Tue 2026-12-01 10:07:30');
  assert.equal(day('end_of_month'), 'Thu 2026-12-31 10:07:30');
  assert.equal(day('end_of_month', at(8, 0, 0, { y: 2028, m: 2, d: 10 })), 'Tue 2028-02-29 08:00:00', 'February of a leap year');
  assert.equal(day('end_of_month', at(8, 0, 0, { y: 2026, m: 2, d: 10 })), 'Sat 2026-02-28 08:00:00');
  assert.equal(day('start_of_next_month'), 'Fri 2027-01-01 10:07:30');
  assert.equal(day('start_of_next_month', at(8, 0, 0, { y: 2026, m: 1, d: 31 })), 'Sun 2026-02-01 08:00:00');
  assert.equal(day('skip_weekend', at(8, 0, 0, { y: 2026, m: 12, d: 12 })), 'Mon 2026-12-14 08:00:00', 'Saturday');
  assert.equal(day('skip_weekend', at(8, 0, 0, { y: 2026, m: 12, d: 13 })), 'Mon 2026-12-14 08:00:00', 'Sunday');
  assert.equal(day('skip_weekend'), 'Mon 2026-12-07 10:07:30', 'a weekday stays');
  assert.equal(day('start_of_day'), 'Mon 2026-12-07 00:00:00');
  assert.equal(day('round_up_5m'), 'Mon 2026-12-07 10:10:00');
  assert.equal(day('round_up_15m'), 'Mon 2026-12-07 10:15:00');
  assert.equal(day('round_up_30m'), 'Mon 2026-12-07 10:30:00');
  assert.equal(day('round_up_hour'), 'Mon 2026-12-07 11:00:00');
  assert.equal(day('round_up_15m', at(10, 15, 0)), 'Mon 2026-12-07 10:15:00', 'already on the slot');
  assert.equal(day('round_up_15m', at(10, 15, 1)), 'Mon 2026-12-07 10:30:00', 'a second past it');
  assert.equal(day('round_up_hour', at(23, 30, 0)), 'Tue 2026-12-08 00:00:00', 'into the next day');
  assert.equal(day('round_up_30m', at(23, 59, 59, { y: 2026, m: 12, d: 31 })), 'Fri 2027-01-01 00:00:00');
  assert.equal(applyThen(t, null), t);
  // After the offset, in the placeholder's zone: Friday 23:30 in New York + 1 day → Saturday → Monday.
  const friLate = new Date('2026-12-12T04:30:00Z');
  assert.equal(date({ format: 'ddd D HH:mm', offset: { amount: 1, unit: 'day' }, then: 'skip_weekend' }, { timezone: 'America/New_York', now: friLate }), 'Mon 14 23:30');
  assert.equal(date({ format: 'ddd D HH:mm', offset: { amount: 1, unit: 'day' }, then: 'skip_weekend', timezone: 'Asia/Kolkata' }, { timezone: 'America/New_York', now: friLate }), 'Mon 14 10:00');
  assert.equal(date({ format: 'h:mm A', then: 'round_up_15m' }, { timezone: 'UTC', now: new Date('2026-12-07T10:07:30Z') }), '10:15 AM');
  assert.equal(THEN_RULES.length, 16);
  refused('date', { format: 'D', then: 'next_holiday' }, /After counting/);
});

test('languages: German and French names, Do as a number, AM/PM in English', () => {
  const t = at(15, 0);
  assert.equal(formatDate(t, 'dddd, D. MMMM YYYY', { language: 'de' }), 'Montag, 7. Dezember 2026');
  assert.equal(formatDate(t, 'ddd D MMM', { language: 'de' }), 'Mo 7 Dez', 'Intl\'s own short names, as they stand alone');
  assert.equal(formatDate(t, 'dddd D MMMM YYYY', { language: 'fr' }), 'lundi 7 décembre 2026');
  assert.equal(formatDate(t, 'ddd D MMM', { language: 'fr' }), 'lun. 7 déc.');
  assert.equal(formatDate(t, 'Do MMMM', { language: 'de' }), '7 Dezember');
  assert.equal(formatDate(t, 'Do MMMM', { language: 'en' }), '7th December');
  assert.equal(formatDate(t, 'h A a', { language: 'fr' }), '3 PM pm');
  assert.equal(formatDate({ y: 2026, m: 3, d: 2 }, 'MMMM', { language: 'es' }), 'marzo');
  assert.equal(formatDate({ y: 2026, m: 3, d: 2 }, 'MMMM', { language: 'it' }), 'marzo');
  assert.equal(formatDate({ y: 2026, m: 3, d: 2 }, 'MMMM', { language: 'nl' }), 'maart');
  assert.equal(formatDate({ y: 2026, m: 3, d: 2 }, 'MMMM', { language: 'pt' }), 'março');
  assert.equal(formatDate({ y: 2026, m: 3, d: 2 }, 'MMMM', { language: 'ja' }), '3月');
  assert.equal(date({ format: 'dddd D MMMM', language: 'de' }, { timezone: 'UTC', now: new Date('2026-12-07T12:00:00Z') }), 'Montag 7 Dezember');
  assert.deepEqual(LANGUAGES.map((l) => l.code), ['en', 'de', 'fr', 'es', 'it', 'nl', 'pt', 'ja']);
  refused('date', { format: 'D', language: 'xx' }, /names of months and days in English, German/);
});

test('a date stored before languages and times existed is written as it was', () => {
  const stored = { offset: { amount: 0, unit: 'day' }, format: 'ddd, MMM D h', timezone: null };   // no language
  assert.equal(makeValue('date', stored, { timezone: 'UTC', now: new Date('2026-12-07T15:00:00Z') }), 'Mon, Dec 7 h');
  assert.equal(makeValue('date', cleanConfig('date', stored), { timezone: 'UTC', now: new Date('2026-12-07T15:00:00Z') }), 'Mon, Dec 7 3');
});

const PEOPLE_SHAPES = {
  phone: { US: /^\(\d{3}\) 555-01\d{2}$/, CA: /^\(\d{3}\) 555-01\d{2}$/, GB: /^07700 900\d{3}$/, IN: /^\+91 9\d{4} \d{5}$/, DE: /^030 23125\d{3}$/, FR: /^06 39 98 \d{2} \d{2}$/, AU: /^\(0[2378]\) 5550 \d{4}$/ },
  postcode: { US: /^\d{5}$/, CA: /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z] \d[ABCEGHJ-NPRSTV-Z]\d$/, GB: /^[A-Z]{1,2}\d{1,2} \d[A-Z]{2}$/, IN: /^[1-8]\d{5}$/, DE: /^\d{5}$/, FR: /^\d{5}$/, AU: /^[2-7]\d{3}$/ },
  street_address: { US: /^\d{1,4} [A-Z][\w' -]+$/, CA: /^\d{1,4} \S.+$/, AU: /^\d{1,4} [A-Z].+$/, GB: /^\d{1,3} [A-Z].+$/, IN: /^\d{1,3}, [A-Z].+$/, DE: /^\S.+ \d{1,3}$/, FR: /^\d{1,3} (rue|avenue|boulevard|place|allée|chemin) .+$/ },
};
const NAME = /^[\p{L}][\p{L}' -]*$/u;
test('people: each kind for each country, in the country\'s form', () => {
  for (const { code } of COUNTRIES) {
    for (let i = 0; i < 30; i++) {
      const v = (kind) => makeValue(kind, cleanConfig(kind, { country: code }));
      assert.match(v('first_name'), NAME, code);
      assert.match(v('last_name'), NAME, code);
      assert.match(v('full_name'), /^[\p{L}' -]+ [\p{L}' -]+$/u, code);
      assert.match(v('username'), /^[a-z]+[._][a-z]+\d{2,4}$/, code);
      assert.match(v('city'), /^[\p{L}][\p{L} .-]+$/u, code);
      assert.match(v('state'), /^[\p{L}][\p{L}' -]+$/u, code);
      assert.equal(v('country_name'), COUNTRIES.find((c) => c.code === code).label);
      assert.match(v('company'), /^[\p{L}' -]+ [A-Z][a-z]+ (Inc\.|LLC|Co\.|Ltd\.?|Pty Ltd|Pvt Ltd|GmbH|AG|SARL|SAS)$/u, code);
      assert.match(v('job_title'), /^[A-Z][A-Za-z ]+$/, code);
      assert.match(v('website'), /^https:\/\/(www\.[a-z]+-[a-z]+\.example|[a-z]+-[a-z]+\.example\.com)$/, code);
      for (const kind of ['phone', 'postcode', 'street_address']) assert.match(v(kind), PEOPLE_SHAPES[kind][code], `${kind} ${code}`);
    }
    assert.ok(LISTS.NAMES[code].first.length >= 40 && LISTS.NAMES[code].last.length >= 40 && LISTS.STREETS[code].length >= 20 && LISTS.CITIES[code].length >= 15, code);
  }
  assert.deepEqual(cleanConfig('city', {}), { country: 'US' });
  assert.equal(plainLetters("D'Souza Müller Straße"), 'dsouzamullerstrasse');
  refused('phone', { country: 'XX' }, /Choose the country: United States, United Kingdom, India/);
  // Made once per run like the others: each value is the random's.
  const first = (min) => min;           // always the first of each list
  assert.equal(makeValue('full_name', { country: 'GB' }, { random: first }), 'Oliver Smith');
  assert.equal(makeValue('phone', { country: 'GB' }, { random: first }), '07700 900000');
});

test('uuid', () => {
  assert.deepEqual(cleanConfig('uuid', { anything: 1 }), {});
  const a = makeValue('uuid', {}), b = makeValue('uuid', {});
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(a, b);
});

test('amount: a number between two, written as the language writes money', () => {
  const amount = (config, random = (min) => min) => makeValue('amount', cleanConfig('amount', config), { random });
  assert.equal(amount({ min: 1234.56, max: 1234.56, currency: 'USD' }), '$1,234.56');
  assert.equal(amount({ min: 1234.56, max: 1234.56, currency: 'EUR', language: 'de' }), '1.234,56 €');
  assert.equal(amount({ min: 123456, max: 123456, currency: 'INR', language: 'en-IN' }), '₹1,23,456.00');
  assert.equal(amount({ min: 1234567.5, max: 1234567.5, language: 'en-IN', decimals: 1 }), '12,34,567.5');
  assert.equal(amount({ min: 1234.5, max: 1234.5, grouping: false }), '1234.50');
  assert.equal(amount({ min: 5, max: 5, decimals: 0, currency: 'JPY', language: 'ja' }), '￥5');
  assert.equal(amount({ min: 10, max: 20, decimals: 0 }, (min, max) => max - 1), '20', 'both ends included');
  assert.equal(amount({ min: 0.01, max: 0.05, decimals: 2 }, (min, max) => max - 1), '0.05');
  for (let i = 0; i < 50; i++) { const n = Number(amount({ min: 1.5, max: 2.25, decimals: 2, grouping: false }, undefined)); assert.ok(n >= 1.5 && n <= 2.25, String(n)); }
  assert.deepEqual(cleanConfig('amount', { min: '1', max: '9.5' }), { min: 1, max: 9.5, decimals: 2, language: 'en', grouping: true, currency: null });
  assert.deepEqual(AMOUNT_LANGUAGES.map((l) => l.code).slice(-1), ['en-IN']);
  assert.deepEqual(CURRENCIES.map((c) => c.code), ['USD', 'EUR', 'GBP', 'INR', 'JPY', 'AUD', 'CAD']);
  refused('amount', { min: 9, max: 1 }, /must not be larger/);
  refused('amount', { min: 1 }, /smallest and the largest amount/);
  refused('amount', { min: 1, max: 2, decimals: 5 }, /0 to 4 decimals/);
  refused('amount', { min: 1.1, max: 1.12, decimals: 0 }, /no amount with 0 decimals/);
  refused('amount', { min: 1, max: 2, currency: 'BTC' }, /currency is US dollar/);
  refused('amount', { min: 1, max: 2, grouping: 'yes' }, /on or off/);
  refused('amount', { min: 1, max: 2, language: 'xx' }, /Write the amount as in English/);
});

test('text: words, or exactly so many characters, in each style', () => {
  const text = (config) => makeValue('text', cleanConfig('text', config));
  const chars = (s) => [...s].length;
  for (const style of ['sentence', 'letters', 'letters_digits', 'with_symbols', 'unicode', 'emoji', 'spaces_around']) {
    for (const count of [1, 2, 3, 7, 11, 64, 255, 5000]) assert.equal(chars(text({ mode: 'characters', count, style })), count, `${style} ${count}`);
    assert.equal(text({ mode: 'words', count: 6, style }).trim().split(/\s+/).length, 6, style);
  }
  assert.match(text({ mode: 'words', count: 4 }), /^[A-Z][a-z]*( [a-z]+){3}\.$/); // "a" may come first: "A talk river over."
  assert.match(text({ mode: 'characters', count: 30 }), /^[A-Z][a-z ]{28}[a-z]$/);
  assert.match(text({ mode: 'characters', count: 20, style: 'letters' }), /^[A-Za-z]{20}$/);
  assert.match(text({ mode: 'characters', count: 20, style: 'letters_digits' }), /^[A-Za-z0-9]{20}$/);
  const symbols = text({ mode: 'characters', count: 11, style: 'with_symbols' });
  for (const s of '!@#$%&*\'"<>') assert.ok(symbols.includes(s), `${s} in ${symbols}`);
  const other = text({ mode: 'characters', count: 12, style: 'unicode' });
  for (const s of ['é', 'ü', 'ß', 'ç', '中', '文']) assert.ok(other.includes(s), `${s} in ${other}`);
  assert.match(other, /\p{Script=Arabic}/u);
  const emoji = text({ mode: 'characters', count: 9, style: 'emoji' });
  assert.match(emoji, /\p{Extended_Pictographic}/u);
  assert.ok(!/[‍️]/.test(emoji), 'no joined emoji');
  assert.match(text({ mode: 'words', count: 3, style: 'spaces_around' }), /^ \S.*\S $/);
  assert.equal(text({ mode: 'characters', count: 2, style: 'spaces_around' }), '  ');
  assert.match(text({ mode: 'characters', count: 10, style: 'spaces_around' }), /^ [^ ].{6}[^ ] $/);
  assert.deepEqual(cleanConfig('text', { count: 3 }), { mode: 'words', count: 3, style: 'sentence' });
  refused('text', { mode: 'words', count: 201 }, /words is a whole number from 1 to 200/);
  refused('text', { mode: 'characters', count: 5001 }, /characters is a whole number from 1 to 5000/);
  refused('text', { mode: 'characters', count: 0 }, /from 1 to 5000/);
  refused('text', { mode: 'lines', count: 3 }, /words or in characters/);
  refused('text', { count: 3, style: 'shouting' }, /what the text is made of/);
});

test('password: the length asked, each kind of character chosen at least once', () => {
  for (let i = 0; i < 100; i++) {
    const p = makeValue('password', cleanConfig('password', { length: 8 }));
    assert.equal(p.length, 8);
    assert.match(p, /[A-Z]/); assert.match(p, /[a-z]/); assert.match(p, /\d/); assert.match(p, /[^A-Za-z0-9]/);
  }
  assert.match(makeValue('password', cleanConfig('password', { length: 64, upper: false, symbols: false })), /^[a-z0-9]{64}$/);
  assert.match(makeValue('password', cleanConfig('password', { digits: false, lower: false, upper: false })), /^[^A-Za-z0-9]{16}$/);
  assert.deepEqual(cleanConfig('password', {}), { length: 16, upper: true, lower: true, digits: true, symbols: true });
  refused('password', { length: 7 }, /8 to 64 characters/);
  refused('password', { length: 65 }, /8 to 64 characters/);
  refused('password', { upper: false, lower: false, digits: false, symbols: false }, /at least one kind of character/);
  refused('password', { upper: 'no' }, /Capital letters is on or off/);
});

test('one_of: one of the values, picked at random', () => {
  assert.deepEqual(cleanConfig('one_of', { values: ['Standard', 'Deluxe', 3] }), { values: ['Standard', 'Deluxe', '3'] });
  assert.equal(makeValue('one_of', { values: ['a', 'b', 'c'] }, { random: (min, max) => max - 1 }), 'c');
  const seen = new Set();
  for (let i = 0; i < 200; i++) seen.add(makeValue('one_of', { values: ['a', 'b', 'c'] }));
  assert.deepEqual([...seen].sort(), ['a', 'b', 'c']);
  refused('one_of', { values: [] }, /from 1 to 100 values/);
  refused('one_of', { values: Array(101).fill('x') }, /from 1 to 100 values/);
  refused('one_of', { values: ['x'.repeat(501)] }, /at most 500 characters/);
  refused('one_of', { values: [{}] }, /is a text/);
});

test('template: its names, filled; a circle refused naming the names', () => {
  assert.deepEqual(namesInTemplate('Order {{ FULL_NAME }} on {{CHECK_IN}} for {{FULL_NAME}}'), ['FULL_NAME', 'CHECK_IN']);
  assert.equal(fillTemplate('Hi {{NAME}}, {{MISSING}}', { NAME: 'Ana' }), 'Hi Ana, {{MISSING}}');
  assert.deepEqual(cleanConfig('template', { text: 'Ref-{{COUNTER}}' }), { text: 'Ref-{{COUNTER}}' });
  assert.equal(makeValue('template', { text: 'Ref-{{COUNTER}}' }), 'Ref-{{COUNTER}}');
  refused('template', { text: ' ' }, /Write the text/);
  refused('template', { text: 'x'.repeat(1001) }, /at most 1000 characters/);
  const t = (name, text) => ({ name, kind: 'template', config: { text } });
  assert.equal(cycleProblem([t('A', '{{B}}'), t('B', '{{TODAY}}'), { name: 'C', kind: 'date', config: {} }]), null);
  assert.match(cycleProblem([t('A', 'x {{A}}')]), /^A uses itself/);
  assert.match(cycleProblem([t('A', '{{B}}'), t('B', '{{C}}'), t('C', '{{A}}')]), /in a circle, so none of them can be made: A uses B, B uses C, C uses A\./);
});

test('counter: the number a run takes, with leading zeros', () => {
  assert.deepEqual(cleanConfig('counter', {}), { start: 1, step: 1, padding: 0 });
  assert.deepEqual(cleanConfig('counter', { start: '1000', step: -5, padding: 6 }), { start: 1000, step: -5, padding: 6 });
  assert.equal(makeValue('counter', { start: 7, step: 1, padding: 4 }), '0007', 'without a number taken: its start');
  assert.equal(makeValue('counter', { start: 7, step: 1, padding: 4 }, { counter: '12' }), '0012');
  assert.equal(counterText(-42, 4), '-0042');
  assert.equal(counterText('123456', 3), '123456');
  refused('counter', { step: 0 }, /not 0/);
  refused('counter', { padding: 13 }, /0 to 12 digits/);
  refused('counter', { start: 1.5 }, /first number is a whole number/);
});

test('test cards: only the published test numbers', () => {
  const card = (brand, outcome) => makeValue('test_card', cleanConfig('test_card', { brand, outcome }));
  assert.equal(card('visa'), '4242 4242 4242 4242');
  assert.equal(card('mastercard'), '5555 5555 5555 4444');
  assert.equal(card('amex'), '3782 822463 10005');
  assert.equal(card('discover'), '6011 1111 1111 1117');
  assert.equal(card('visa', 'declined'), '4000 0000 0000 0002');
  assert.deepEqual(cleanConfig('test_card', {}), { brand: 'visa', outcome: 'success' });
  assert.equal(testCard('amex', 'declined'), null);
  refused('test_card', { brand: 'amex', outcome: 'declined' }, /published for Visa only/);
  refused('test_card', { brand: 'jcb' }, /Visa, Mastercard, American Express or Discover/);
  // Every one passes the card check (Luhn), as a test number must.
  const luhn = (n) => [...n.replace(/\s/g, '')].reverse().reduce((s, ch, i) => { let d = Number(ch); if (i % 2) { d *= 2; if (d > 9) d -= 9; } return s + d; }, 0) % 10 === 0;
  for (const n of ['4242 4242 4242 4242', '5555 5555 5555 4444', '3782 822463 10005', '6011 1111 1111 1117', '4000 0000 0000 0002']) assert.ok(luhn(n), n);
});

test('IBAN: correctly formed, in groups of four, for each country', () => {
  const shape = { DE: /^DE\d{2}( \d{4}){4} \d{2}$/, GB: /^GB\d{2} NWBK( \d{4}){3} \d{2}$/, FR: /^FR\d{2}( \d{4}){5} \d{3}$/, NL: /^NL\d{2} ABNA( \d{4}){2} \d{2}$/, ES: /^ES\d{2}( \d{4}){5}$/, IT: /^IT\d{2} [A-Z]\d{3}( \d{4}){4} \d{3}$/ };
  for (const [country, re] of Object.entries(shape)) {
    for (let i = 0; i < 20; i++) {
      const iban = makeValue('iban', cleanConfig('iban', { country }));
      assert.match(iban, re, iban);
      assert.ok(ibanValid(iban), iban);
    }
  }
  assert.ok(ibanValid('GB29 NWBK 6016 1331 9268 19'));
  assert.ok(!ibanValid('GB28 NWBK 6016 1331 9268 19'));
  refused('iban', { country: 'US' }, /Germany, United Kingdom, France/);
});

test('KINDS: one list, each kind with a group and a label in words', () => {
  assert.equal(new Set(KINDS).size, KINDS.length);
  for (const k of KIND_DETAILS) {
    assert.ok(['dates', 'people', 'values', 'payments', 'text'].includes(k.group), k.kind);
    assert.ok(k.label.length > 3, k.kind);
    // Every kind has settings it can be made with (or none needed).
    const sample = { date: { format: 'D' }, random_number: { min: 1, max: 2 }, random_letters: { length: 3 }, unique_text: { length: 8 }, text: { count: 2 }, one_of: { values: ['x'] }, template: { text: 'x' }, amount: { min: 1, max: 2 } }[k.kind] || {};
    assert.equal(typeof makeValue(k.kind, cleanConfig(k.kind, sample)), 'string', k.kind);
  }
  for (const kind of PEOPLE_KINDS) assert.ok(KINDS.includes(kind), kind);
});
