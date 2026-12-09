import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateValues, isGeneratedName, namesToMake, GENERATED_CATALOG, DATE_FORMATS, madeForReader, madeUpProblem, runTimezone } from './generatedValues.js';
import { problemsOf, madeUpName } from './codeImport/format.js';

const NOON_UTC = new Date('2026-11-27T12:00:00Z');

test('only the names asked for are made, and only names that are generated ones', () => {
  assert.deepEqual(generateValues(['PASSWORD', 'ORDER_NUMBER']), {});
  assert.deepEqual(Object.keys(generateValues(['TODAY', 'PASSWORD', 'TODAY'], { now: NOON_UTC })), ['TODAY']);
  for (const n of ['UNIQUE_EMAIL', 'UNIQUE_TEXT', 'RANDOM_NUMBER', 'TIMESTAMP', 'TODAY', 'TOMORROW_MDY', 'IN_A_MONTH_DMY']) assert.ok(isGeneratedName(n), n);
  for (const n of ['TODAY_XYZ', 'today', 'UNIQUE', 'EMAIL', '']) assert.ok(!isGeneratedName(n), n);
});

test('days are the run\'s days: in the browser\'s timezone, in three ways of writing', () => {
  const v = generateValues(['TODAY', 'TOMORROW', 'YESTERDAY', 'IN_A_WEEK', 'IN_A_MONTH', 'TODAY_MDY', 'TODAY_DMY', 'TOMORROW_DMY'], { now: NOON_UTC, timezone: 'America/New_York' });
  assert.deepEqual(v, { TODAY: '2026-11-27', TOMORROW: '2026-11-28', YESTERDAY: '2026-11-26', IN_A_WEEK: '2026-12-04', IN_A_MONTH: '2026-12-27', TODAY_MDY: '11/27/2026', TODAY_DMY: '27/11/2026', TOMORROW_DMY: '28/11/2026' });
  // 02:30 UTC on the 28th is still the 27th in New York and already the 28th in Kolkata.
  const late = new Date('2026-11-28T02:30:00Z');
  assert.equal(generateValues(['TODAY'], { now: late }).TODAY, '2026-11-27', 'the browser default timezone');
  assert.equal(generateValues(['TODAY'], { now: late, timezone: 'Asia/Kolkata' }).TODAY, '2026-11-28');
  assert.equal(generateValues(['TODAY'], { now: late, timezone: 'Not/AZone' }).TODAY, '2026-11-27', 'a timezone that is not one falls back');
  assert.equal(generateValues(['TOMORROW'], { now: new Date('2026-12-31T15:00:00Z') }).TOMORROW, '2027-01-01');
});

test('one run, one id: the email and the text belong together, and differ between runs', () => {
  const a = generateValues(['UNIQUE_EMAIL', 'UNIQUE_TEXT', 'RANDOM_NUMBER', 'TIMESTAMP'], { now: NOON_UTC });
  assert.match(a.UNIQUE_TEXT, /^[a-z][a-z2-9]{7}$/);
  assert.equal(a.UNIQUE_EMAIL, `test.${a.UNIQUE_TEXT}@example.com`);
  assert.match(a.RANDOM_NUMBER, /^\d{6}$/);
  assert.equal(a.TIMESTAMP, String(Math.floor(NOON_UTC.getTime() / 1000)));
  const b = generateValues(['UNIQUE_TEXT']);
  assert.notEqual(a.UNIQUE_TEXT, b.UNIQUE_TEXT);
});

test('UNIQUE_EMAIL_BASE makes an address that reaches a real mailbox', () => {
  assert.equal(generateValues(['UNIQUE_EMAIL'], { emailBase: 'qa@yourcompany.com', id: 'k3x9p2ab' }).UNIQUE_EMAIL, 'qa+k3x9p2ab@yourcompany.com');
  assert.equal(generateValues(['UNIQUE_EMAIL'], { emailBase: 'qa+old@yourcompany.com', id: 'k3x9p2ab' }).UNIQUE_EMAIL, 'qa+k3x9p2ab@yourcompany.com');
  assert.equal(generateValues(['UNIQUE_EMAIL'], { emailBase: 'not an address', id: 'k3x9p2ab' }).UNIQUE_EMAIL, 'test.k3x9p2ab@example.com');
});

test('the catalogue the dashboard offers names only values that can be made', () => {
  for (const g of GENERATED_CATALOG) {
    assert.ok(isGeneratedName(g.name), g.name);
    if (g.date) for (const f of DATE_FORMATS) assert.ok(isGeneratedName(g.name + f.suffix), g.name + f.suffix);
  }
});

// "Today" is the day where the browser that runs the test is. A person's own browser is in the
// person's zone, whatever the environment sets for the browsers Replayable starts.
test('the days of a run are the days of the browser that runs it: a person\'s own browser says its zone', () => {
  // 02:30 UTC: still the 5th in New York, already the 6th in India.
  const now = new Date('2026-12-06T02:30:00Z');
  const day = (zones) => generateValues(['TODAY', 'TODAY_MINUS_18_YEARS'], { timezone: runTimezone(zones), now });
  assert.deepEqual(day({}), { TODAY: '2026-12-05', TODAY_MINUS_18_YEARS: '2008-12-05' }, 'a browser Replayable starts, no environment setting: New York');
  assert.deepEqual(day({ environment: 'Asia/Kolkata' }), { TODAY: '2026-12-06', TODAY_MINUS_18_YEARS: '2008-12-06' });
  assert.deepEqual(day({ own: 'Asia/Kolkata' }), { TODAY: '2026-12-06', TODAY_MINUS_18_YEARS: '2008-12-06' }, 'a run in a browser in India');
  assert.deepEqual(day({ own: 'Asia/Kolkata', environment: 'America/Los_Angeles' }).TODAY, '2026-12-06', 'the environment does not move a person\'s own browser');
  assert.equal(day({ own: ' Europe/Berlin ' }).TODAY, '2026-12-06');
  // What is no zone's name counts as not said: the environment's, then the default, as before.
  for (const own of [null, undefined, '', 'Mars/Olympus', 42, {}, ['Asia/Kolkata'], `Asia/Kolkata${' '.repeat(80)}`]) {
    assert.equal(runTimezone({ own, environment: 'Asia/Tokyo' }), 'Asia/Tokyo', JSON.stringify(own));
    assert.equal(runTimezone({ own }), null, JSON.stringify(own));
  }
  assert.equal(runTimezone({ own: 'Asia/Kolkata', environment: 'nowhere' }), 'Asia/Kolkata');
  assert.equal(runTimezone(), null);
});

test('the hint of "Today" says whose day it is, in the dashboard\'s copy too', async () => {
  const fs = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const hint = GENERATED_CATALOG.find(g => g.name === 'TODAY').hint;
  assert.match(hint, /in the time zone of the browser that runs it/);
  assert.match(hint, /your own browser needs an up-to-date recorder/);
  assert.doesNotMatch(hint, /timezone the run's browser uses/, 'the sentence that was untrue of a run in the person\'s own browser');
  const text = fs.readFileSync(fileURLToPath(new URL('../../../frontend/src/lib/generatedValues.ts', import.meta.url)), 'utf8');
  assert.ok(text.includes(`hint: ${JSON.stringify(hint)} }`), 'frontend/src/lib/generatedValues.ts says the same of TODAY');
});

// The dashboard cannot import the backend: frontend/src/lib/generatedValues.ts repeats the
// catalogue for the "Use a variable" list. This fails when the two drift apart.
test('the dashboard offers exactly the values this file generates', async () => {
  const fs = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const text = fs.readFileSync(fileURLToPath(new URL('../../../frontend/src/lib/generatedValues.ts', import.meta.url)), 'utf8');
  const names = [...text.matchAll(/\{ name: '([A-Z_]+)', label: '((?:[^'\\]|\\.)*)', example: '([^']*)'/g)].map(m => ({ name: m[1], label: m[2], example: m[3] }));
  assert.deepEqual(names, GENERATED_CATALOG.map(g => ({ name: g.name, label: g.label, example: g.example })));
  const suffixes = [...text.matchAll(/\{ suffix: '([A-Z_]*)', label: '([^']*)', example: '([^']*)' \}/g)].map(m => ({ suffix: m[1], label: m[2], example: m[3] }));
  assert.deepEqual(suffixes, DATE_FORMATS.map(f => ({ ...f })));
});

// ── Names with their limits in them (2026-12-05): {{RANDOM_NUMBER_1_TO_28}}, {{RANDOM_LETTERS_5}},
// {{TODAY_MINUS_18_YEARS_AND_1_DAY}}. Made by the server like the others: no app knows of them.

test('a number between two numbers has both ends, and no 0 in front', () => {
  const seen = new Set();
  for (let i = 0; i < 3000; i++) {
    const v = generateValues(['RANDOM_NUMBER_1_TO_28']).RANDOM_NUMBER_1_TO_28;
    assert.match(v, /^[1-9]\d?$/); assert.ok(Number(v) >= 1 && Number(v) <= 28, v);
    seen.add(Number(v));
  }
  assert.ok(seen.has(1) && seen.has(28), 'the lower and the upper end both come');
  // 14 digits: written as digits (never 1e+14), and within what crypto's randomInt takes.
  const lowest = (min) => min, highest = (min, max) => max - 1;
  assert.equal(generateValues(['RANDOM_NUMBER_0_TO_99999999999999'], { random: lowest }).RANDOM_NUMBER_0_TO_99999999999999, '0');
  assert.equal(generateValues(['RANDOM_NUMBER_0_TO_99999999999999'], { random: highest }).RANDOM_NUMBER_0_TO_99999999999999, '99999999999999');
  assert.match(generateValues(['RANDOM_NUMBER_0_TO_99999999999999']).RANDOM_NUMBER_0_TO_99999999999999, /^(?:0|[1-9]\d{0,13})$/);
  assert.equal(generateValues(['RANDOM_NUMBER_1000000000_TO_9999999999'], { random: highest }).RANDOM_NUMBER_1000000000_TO_9999999999, '9999999999');
});

test('letters of a length are that many of the letters UNIQUE_TEXT uses, and nothing else', () => {
  for (const n of [1, 3, 64]) {
    const v = generateValues([`RANDOM_LETTERS_${n}`])[`RANDOM_LETTERS_${n}`];
    assert.equal(v.length, n); assert.match(v, /^[abcdefghjkmnpqrstuvwxyz]+$/);
  }
  assert.equal(generateValues(['RANDOM_LETTERS_3'], { random: (min) => min }).RANDOM_LETTERS_3, 'aaa');
  assert.equal(generateValues(['RANDOM_LETTERS_3'], { random: (min, max) => max - 1 }).RANDOM_LETTERS_3, 'zzz');
});

test('names that do not fit are no names, and nothing is made for them; the older names stay what they are', () => {
  for (const n of ['RANDOM_NUMBER_28_TO_1', 'RANDOM_NUMBER_5_TO_5', 'RANDOM_NUMBER_01_TO_5', 'RANDOM_NUMBER_1_TO_100000000000000', 'RANDOM_NUMBER_1_TO', 'RANDOM_NUMBER_1_TO_28_DMY',
    'RANDOM_LETTERS_0', 'RANDOM_LETTERS_65', 'RANDOM_LETTERS_05', 'RANDOM_LETTERS',
    'TODAY_MINUS_0_DAYS', 'TODAY_MINUS_18', 'TODAY_MINUS_1_DAY_AND_1_YEAR', 'TODAY_MINUS_2_YEARS_AND_3_YEARS', 'TODAY_PLUS_201_YEARS', 'TODAY_PLUS_2401_MONTHS', 'TODAY_PLUS_10437_WEEKS', 'TODAY_PLUS_73051_DAYS', 'TODAY_BEFORE_3_DAYS', 'TODAY_PLUS_03_DAYS', 'TODAY_PLUS_3_DAYS_YMD', 'TOMORROW_PLUS_1_DAY']) {
    assert.ok(!isGeneratedName(n), n);
    assert.deepEqual(generateValues([n]), {}, n);
  }
  for (const n of ['RANDOM_NUMBER_0_TO_1', 'RANDOM_LETTERS_64', 'TODAY_PLUS_200_YEARS', 'TODAY_MINUS_2400_MONTHS', 'TODAY_PLUS_10436_WEEKS', 'TODAY_MINUS_73050_DAYS', 'TODAY_PLUS_1_DAYS', 'TODAY_MINUS_1_YEAR_AND_2_WEEKS_MDY']) assert.ok(isGeneratedName(n), n);
  const v = generateValues(['RANDOM_NUMBER', 'UNIQUE_TEXT', 'RANDOM_NUMBER_1_TO_2', 'RANDOM_NUMBER_1_TO_2']);
  assert.match(v.RANDOM_NUMBER, /^\d{6}$/); assert.match(v.UNIQUE_TEXT, /^[a-z][a-z2-9]{7}$/);
  assert.deepEqual(Object.keys(v).sort(), ['RANDOM_NUMBER', 'RANDOM_NUMBER_1_TO_2', 'UNIQUE_TEXT'], 'a name asked twice is one value');
});

test('a day counted from today: on the calendar for months and years, then days', () => {
  const at = (iso, names, timezone = 'UTC') => generateValues(names, { now: new Date(iso), timezone });
  assert.deepEqual(at('2026-11-27T12:00:00Z', ['TODAY_MINUS_18_YEARS', 'TODAY_MINUS_18_YEARS_AND_1_DAY', 'TODAY_MINUS_18_YEARS_AND_1_DAY_DMY', 'TODAY_PLUS_3_MONTHS_MDY', 'TODAY_PLUS_2_WEEKS_AND_1_DAY']),
    { TODAY_MINUS_18_YEARS: '2008-11-27', TODAY_MINUS_18_YEARS_AND_1_DAY: '2008-11-26', TODAY_MINUS_18_YEARS_AND_1_DAY_DMY: '26/11/2008', TODAY_PLUS_3_MONTHS_MDY: '02/27/2027', TODAY_PLUS_2_WEEKS_AND_1_DAY: '2026-12-12' });
  // 29 February less 18 years is the 28th (JavaScript's own reckoning goes on to 1 March).
  assert.equal(at('2028-02-29T12:00:00Z', ['TODAY_MINUS_18_YEARS']).TODAY_MINUS_18_YEARS, '2010-02-28');
  assert.deepEqual(at('2026-01-31T12:00:00Z', ['TODAY_PLUS_1_MONTH', 'TODAY_PLUS_30_DAYS', 'TODAY_MINUS_2_MONTHS']), { TODAY_PLUS_1_MONTH: '2026-02-28', TODAY_PLUS_30_DAYS: '2026-03-02', TODAY_MINUS_2_MONTHS: '2025-11-30' });
  assert.equal(at('2026-12-31T12:00:00Z', ['TODAY_PLUS_1_DAY']).TODAY_PLUS_1_DAY, '2027-01-01');
  // 02:30 UTC: still the 27th in New York, the 28th in Kolkata; each the day {{TODAY}} gives there.
  const late = '2026-11-28T02:30:00Z';
  assert.deepEqual(at(late, ['TODAY', 'TODAY_MINUS_18_YEARS'], 'America/New_York'), { TODAY: '2026-11-27', TODAY_MINUS_18_YEARS: '2008-11-27' });
  assert.deepEqual(at(late, ['TODAY', 'TODAY_MINUS_18_YEARS'], 'Asia/Kolkata'), { TODAY: '2026-11-28', TODAY_MINUS_18_YEARS: '2008-11-28' });
  assert.equal(generateValues(['TODAY_MINUS_18_YEARS'], { now: new Date(late) }).TODAY_MINUS_18_YEARS, '2008-11-27', 'the browser default timezone');
});

test('a day counted from today is the day the older names give, on every day of the year', () => {
  const nows = ['2026-03-08T06:30:00Z', '2026-03-08T07:30:00Z', '2026-03-29T00:30:00Z', '2026-03-29T01:30:00Z', '2026-10-25T00:30:00Z', '2026-10-25T01:30:00Z', '2026-11-01T05:30:00Z', '2026-11-01T06:30:00Z', '2026-02-28T23:59:59Z', '2028-02-28T12:00:00Z', '2026-12-31T23:30:00Z', '2027-01-01T04:59:00Z'];
  for (const iso of nows) for (const timezone of ['America/New_York', 'Europe/Berlin', 'Asia/Kolkata', 'Pacific/Auckland']) {
    const v = generateValues(['TOMORROW', 'YESTERDAY', 'IN_A_WEEK', 'IN_A_MONTH', 'TODAY_PLUS_1_DAY', 'TODAY_MINUS_1_DAY', 'TODAY_PLUS_7_DAYS', 'TODAY_PLUS_1_WEEK', 'TODAY_PLUS_30_DAYS', 'IN_A_WEEK_DMY', 'TODAY_PLUS_1_WEEK_DMY'], { now: new Date(iso), timezone });
    const at = `${iso} ${timezone}`;
    assert.equal(v.TODAY_PLUS_1_DAY, v.TOMORROW, at); assert.equal(v.TODAY_MINUS_1_DAY, v.YESTERDAY, at);
    assert.equal(v.TODAY_PLUS_7_DAYS, v.IN_A_WEEK, at); assert.equal(v.TODAY_PLUS_1_WEEK, v.IN_A_WEEK, at); assert.equal(v.TODAY_PLUS_30_DAYS, v.IN_A_MONTH, at);
    assert.equal(v.TODAY_PLUS_1_WEEK_DMY, v.IN_A_WEEK_DMY, at);
  }
});

test('a name with its limits in it that a step remembers is never made up; the older names are, as before', () => {
  const steps = [
    { sequence: 1, action_type: 'fill', value: '{{RANDOM_NUMBER_1_TO_9}} {{TODAY_PLUS_1_DAY}} {{RANDOM_LETTERS_4}}' },
    { sequence: 2, action_type: 'remember', value: JSON.stringify({ name: 'RANDOM_NUMBER_1_TO_5', from: 'text' }) },
    { sequence: 3, action_type: 'fill', value: '{{RANDOM_NUMBER_1_TO_5}}' },
    { sequence: 4, action_type: 'api-call', value: JSON.stringify({ method: 'GET', url: 'https://x.test/', remember: [{ name: 'TODAY_PLUS_1_DAY', field: 'responseBody' }] }) },
    { sequence: 5, action_type: 'remember', value: JSON.stringify({ name: 'TODAY', from: 'text' }) },
    { sequence: 6, action_type: 'fill', value: '{{TODAY}} {{PASSWORD}} {{RANDOM_LETTERS_4}}' },
  ];
  assert.deepEqual(namesToMake(steps).sort(), ['RANDOM_LETTERS_4', 'RANDOM_NUMBER_1_TO_9', 'TODAY']);
  assert.deepEqual(namesToMake(steps, { RANDOM_LETTERS_4: 'given', TODAY: 'given' }), ['RANDOM_NUMBER_1_TO_9'], 'a defined name is not made');
});

// The file of tests brought from code (codeImport/format.js) and the run read the same names: a
// file the upload takes is one every run can fill in, and a name the upload refuses is made by none.
test('the names a file may use without a setting are exactly the names a run makes up', () => {
  const file = (name) => ({ format: 'replayable-migration/1', source: { framework: 'playwright' }, settings: [], pieces: [], notConverted: [],
    tests: [{ id: 't', title: 'A test', from: [{ file: 'a.spec.ts', test: 'a' }], steps: [{ open: 'https://x.test/' }, { type: `{{${name}}}`, into: { css: '#a' } }, { check: 'shown', on: { css: '#a' } }] }] });
  const names = ['UNIQUE_TEXT', 'UNIQUE_EMAIL', 'RANDOM_NUMBER', 'TIMESTAMP', 'TODAY', 'IN_A_MONTH_DMY', 'RANDOM_NUMBER_1_TO_28', 'RANDOM_NUMBER_0_TO_99999999999999', 'RANDOM_LETTERS_5', 'RANDOM_LETTERS_64',
    'TODAY_MINUS_18_YEARS_AND_1_DAY', 'TODAY_PLUS_3_MONTHS_DMY', 'TODAY_PLUS_1_WEEK_AND_2_DAYS_MDY', 'TODAY_MINUS_200_YEARS',
    'RANDOM_NUMBER_28_TO_1', 'RANDOM_NUMBER_01_TO_5', 'RANDOM_LETTERS_0', 'RANDOM_LETTERS_65', 'TODAY_MINUS_0_DAYS', 'TODAY_MINUS_1_DAY_AND_1_YEAR', 'TODAY_PLUS_201_YEARS', 'TODAY_XYZ', 'ORDER_NUMBER'];
  for (const n of names) {
    const made = Object.prototype.hasOwnProperty.call(generateValues([n], { now: NOON_UTC }), n);
    assert.equal(problemsOf(file(n)).length === 0, made, `${n}: ${made ? 'made by a run' : 'made by none'}`);
    assert.equal(isGeneratedName(n), made, n);
  }
});

// ── What a run keeps of the values it made up (runs.made, the run page's "Made new for this run") ──

const ID = 'k3x9p2ab';
const EMAIL = `test.${ID}@example.com`;
const fill = (sequence, value, more = {}) => ({ sequence, action_type: 'fill', value, ...more });
const leak = (made, ...values) => { const text = JSON.stringify(made); for (const v of values) assert.ok(!text.includes(v), `${v} is in ${text}`); };

test('made: the values a run made up are kept as the job carries them, by name', () => {
  const made = madeForReader([fill(1, '{{UNIQUE_EMAIL}}', { locator_value_1: '#email' }), fill(2, '{{RANDOM_NUMBER_1_TO_28}}')], { UNIQUE_EMAIL: EMAIL, RANDOM_NUMBER_1_TO_28: '17' });
  assert.deepEqual(made, { shown: { UNIQUE_EMAIL: EMAIL, RANDOM_NUMBER_1_TO_28: '17' }, hidden: {} });
  assert.equal(madeForReader([fill(1, 'Janet')], {}), null, 'a run that made none up keeps nothing');
  assert.equal(madeForReader([fill(1, '{{PASSWORD}}')], { PASSWORD: 'not made' }), null, 'only names a run makes up are ever kept');
});

test('made: the text typed into a password field hides itself and UNIQUE_EMAIL, its one id (the converted selenide test)', () => {
  // suites/selenide-automationexercise: {{UNIQUE_EMAIL}} into the sign-up email, {{UNIQUE_TEXT}} into //input[@id='password'], and into the name too.
  const steps = [fill(1, '{{UNIQUE_EMAIL}}', { locator_value_1: "//input[@data-qa='signup-email']" }), fill(2, '{{UNIQUE_TEXT}}', { locator_value_1: "//input[@id='password']" }), fill(3, 'First {{UNIQUE_TEXT}}', { locator_value_1: '#first_name' })];
  const made = madeForReader(steps, { UNIQUE_EMAIL: EMAIL, UNIQUE_TEXT: ID });
  assert.deepEqual(made, { shown: {}, hidden: { UNIQUE_TEXT: 'password', UNIQUE_EMAIL: 'same' } });
  leak(made, ID);
  // The other way round, the same.
  assert.deepEqual(madeForReader([fill(1, '{{UNIQUE_EMAIL}}', { input_type: 'password' }), fill(2, '{{UNIQUE_TEXT}}', { input_type: 'text' })], { UNIQUE_EMAIL: EMAIL, UNIQUE_TEXT: ID }).hidden, { UNIQUE_EMAIL: 'password', UNIQUE_TEXT: 'same' });
  // Only one of the two made: nothing else to hide.
  assert.deepEqual(madeForReader([fill(1, '{{UNIQUE_TEXT}}', { input_type: 'password' })], { UNIQUE_TEXT: ID }), { shown: {}, hidden: { UNIQUE_TEXT: 'password' } });
});

test('made: a password field is known by its kind, its selectors, or the code\'s own locator; the whole run is hidden, not one step', () => {
  for (const step of [fill(2, '{{RANDOM_LETTERS_12}}', { input_type: 'password' }), fill(2, 'Aa1!{{RANDOM_LETTERS_12}}', { locator_value_3: 'input[name="userPassword"]' }),
    { sequence: 2, action_type: 'element', value: JSON.stringify({ do: 'setValue', value: '{{RANDOM_LETTERS_12}}' }), code: { locator: { css: '#pwd' } } },
    fill(2, '{{RANDOM_LETTERS_12}}', { code: { locator: { label: 'Password' } } })]) {
    const made = madeForReader([fill(1, '{{RANDOM_LETTERS_12}}', { locator_value_1: '#username' }), step], { RANDOM_LETTERS_12: 'qwertyuiopas' });
    assert.deepEqual(made, { shown: {}, hidden: { RANDOM_LETTERS_12: 'password' } }, JSON.stringify(step));
    leak(made, 'qwertyuiopas');
  }
  // A field that only sounds like one is not.
  assert.deepEqual(madeForReader([fill(1, '{{RANDOM_LETTERS_8}}', { locator_value_1: '#passenger-name' }), fill(2, '{{RANDOM_LETTERS_8}}', { locator_value_1: '.spinner input' })], { RANDOM_LETTERS_8: 'abcdefgh' }).shown, { RANDOM_LETTERS_8: 'abcdefgh' });
  // The page address the step was recorded on is not what is typed.
  assert.deepEqual(madeForReader([{ sequence: 1, action_type: 'navigate', url: 'https://x.test/u/{{UNIQUE_TEXT}}', input_type: 'password' }], { UNIQUE_TEXT: ID }).shown, { UNIQUE_TEXT: ID });
});

test('made: a value put into a cookie or the storage, or compared with one, is not kept', () => {
  const v = { UNIQUE_TEXT: ID };
  assert.deepEqual(madeForReader([{ sequence: 1, action_type: 'browser', value: JSON.stringify({ do: 'setCookie', name: 'session', value: '{{UNIQUE_TEXT}}' }) }], v).hidden, { UNIQUE_TEXT: 'browser' });
  assert.deepEqual(madeForReader([{ sequence: 1, action_type: 'browser', value: JSON.stringify({ do: 'setStorage', area: 'local', name: 'jwt', value: '{{UNIQUE_TEXT}}' }) }], v).hidden, { UNIQUE_TEXT: 'browser' });
  assert.deepEqual(madeForReader([{ sequence: 1, action_type: 'assert-browser', value: JSON.stringify({ what: 'cookie', name: 'session', op: 'equals', value: '{{UNIQUE_TEXT}}' }) }], v).hidden, { UNIQUE_TEXT: 'browserCheck' });
  // Inside "either … or …" too.
  assert.deepEqual(madeForReader([{ sequence: 1, action_type: 'assert-any', value: JSON.stringify({ checks: [{ action_type: 'assert-text-visible', value: 'Hi' }, { action_type: 'assert-browser', value: JSON.stringify({ what: 'localStorage', name: 'id', op: 'equals', value: '{{UNIQUE_TEXT}}' }) }] }) }], v).hidden, { UNIQUE_TEXT: 'browserCheck' });
  // A new tab's address or a check of the tabs holds nothing private.
  assert.deepEqual(madeForReader([{ sequence: 1, action_type: 'browser', value: JSON.stringify({ do: 'newTab', url: 'https://x.test/{{UNIQUE_TEXT}}' }) }, { sequence: 2, action_type: 'assert-browser', value: JSON.stringify({ what: 'tabs', op: 'contains', value: '{{UNIQUE_TEXT}}' }) }], v).shown, v);
});

test('made: a value sent under a password-like name is not kept: an API body (JSON, text, form fields), a header, an address, a network check', () => {
  const v = { UNIQUE_TEXT: ID, UNIQUE_EMAIL: EMAIL };
  const api = (spec) => [{ sequence: 1, action_type: 'api-call', value: JSON.stringify({ method: 'POST', url: 'https://api.test/users', ...spec }) }];
  for (const spec of [{ body: { email: '{{UNIQUE_EMAIL}}', password: '{{UNIQUE_TEXT}}' } }, { body: { user: { email: '{{UNIQUE_EMAIL}}', confirm_password: 'x{{UNIQUE_TEXT}}' } } },
    { body: '{"email": "{{UNIQUE_EMAIL}}", "password": "{{UNIQUE_TEXT}}"}' }, { body: 'email={{UNIQUE_EMAIL}}&password={{UNIQUE_TEXT}}' }, { bodyAs: 'form', body: { email: '{{UNIQUE_EMAIL}}', pwd: '{{UNIQUE_TEXT}}' } },
    { headers: { Authorization: 'Bearer {{UNIQUE_TEXT}}' }, body: { email: '{{UNIQUE_EMAIL}}' } }, { headers: { 'X-Api-Key': '{{UNIQUE_TEXT}}' }, body: { email: '{{UNIQUE_EMAIL}}' } },
    { url: 'https://api.test/login?email={{UNIQUE_EMAIL}}&token={{UNIQUE_TEXT}}' }]) {
    const made = madeForReader(api(spec), v);
    assert.deepEqual(made, { shown: {}, hidden: { UNIQUE_TEXT: 'sent', UNIQUE_EMAIL: 'same' } }, JSON.stringify(spec));
    leak(made, ID);
  }
  const check = (rule) => [{ sequence: 1, action_type: 'assert-network-request', value: JSON.stringify({ urlPattern: '/api/login', checks: [rule] }) }];
  assert.deepEqual(madeForReader(check({ field: 'requestBody', path: '$.password', op: 'equals', value: '{{UNIQUE_TEXT}}' }), { UNIQUE_TEXT: ID }).hidden, { UNIQUE_TEXT: 'sent' });
  assert.deepEqual(madeForReader(check({ field: 'requestHeader', name: 'Cookie', op: 'contains', value: '{{UNIQUE_TEXT}}' }), { UNIQUE_TEXT: ID }).hidden, { UNIQUE_TEXT: 'sent' });
  // A name of the person, an email, a note: shown.
  assert.deepEqual(madeForReader(api({ body: { name: 'First {{UNIQUE_TEXT}}', email: '{{UNIQUE_EMAIL}}', note: 'pw {{UNIQUE_TEXT}}' } }), v).shown, v);
  assert.deepEqual(madeForReader(check({ field: 'requestBody', path: '$.email', op: 'equals', value: '{{UNIQUE_EMAIL}}' }), { UNIQUE_EMAIL: EMAIL }).shown, { UNIQUE_EMAIL: EMAIL });
});

test('made: UNIQUE_EMAIL made from a UNIQUE_EMAIL_BASE that is secret or recorded is not kept; from a plain one it is', () => {
  const steps = [fill(1, '{{UNIQUE_EMAIL}}'), fill(2, '{{UNIQUE_TEXT}}')];
  const v = { UNIQUE_EMAIL: `qa+${ID}@yourcompany.com`, UNIQUE_TEXT: ID };
  for (const source of ['environment_secret', 'dataset_secret', 'recorded']) {
    const made = madeForReader(steps, v, { UNIQUE_EMAIL_BASE: source });
    assert.deepEqual(made, { shown: { UNIQUE_TEXT: ID }, hidden: { UNIQUE_EMAIL: 'base' } }, source);
    leak(made, 'yourcompany');
  }
  for (const source of ['environment', 'dataset', undefined]) assert.deepEqual(madeForReader(steps, v, { UNIQUE_EMAIL_BASE: source }).shown, v, String(source));
});

test('made: a field that confirms or repeats something is no password field when its kind is known, and a guess when it is not', () => {
  const v = { UNIQUE_EMAIL: EMAIL, UNIQUE_TEXT: ID };
  // As the recorder stores a sign-up form: the kind of each field is on the step. "Confirm email" is an email field.
  const recorded = [fill(1, '{{UNIQUE_EMAIL}}', { input_type: 'email', locator_value_1: '#email' }), fill(2, '{{UNIQUE_EMAIL}}', { input_type: 'email', locator_value_1: 'input[name=confirm_email]' }), fill(3, '{{UNIQUE_TEXT}}', { input_type: 'text', locator_value_1: '#username' })];
  assert.deepEqual(madeForReader(recorded, v), { shown: v, hidden: {} }, 'which user a failed sign-up used can be read');
  for (const selector of ['#repeat-name', '#retype_phone', 'input[name="re-enter-city"]', '#reenterEmail']) assert.deepEqual(madeForReader([fill(1, '{{UNIQUE_TEXT}}', { input_type: 'text', locator_value_1: selector })], { UNIQUE_TEXT: ID }).shown, { UNIQUE_TEXT: ID }, selector);
  // A password typed twice is a password field twice: by its kind, whatever it is called, and by its name.
  assert.deepEqual(madeForReader([fill(1, '{{UNIQUE_TEXT}}', { input_type: 'password', locator_value_1: '#confirm' })], { UNIQUE_TEXT: ID }).hidden, { UNIQUE_TEXT: 'password' });
  assert.deepEqual(madeForReader([fill(1, '{{UNIQUE_TEXT}}', { input_type: 'text', locator_value_1: '#confirm-password' })], { UNIQUE_TEXT: ID }).hidden, { UNIQUE_TEXT: 'password' });
  // No kind (a step from code, one added on the test page): hidden, as what MAY be a password; its other half with it.
  for (const step of [fill(1, '{{UNIQUE_TEXT}}', { locator_value_1: '#confirm' }), fill(1, '{{UNIQUE_TEXT}}', { input_type: '', code: { locator: { label: 'Re-enter it' } } }),
    { sequence: 1, action_type: 'element', value: JSON.stringify({ do: 'setValue', value: '{{UNIQUE_TEXT}}' }), code: { locator: { css: '#repeat' } } }]) {
    const made = madeForReader([step, fill(2, '{{UNIQUE_EMAIL}}', { locator_value_1: '#email' })], v);
    assert.deepEqual(made, { shown: {}, hidden: { UNIQUE_TEXT: 'maybePassword', UNIQUE_EMAIL: 'same' } }, JSON.stringify(step));
    leak(made, ID);
  }
  // What the run surely did with the value is said instead of the guess, wherever in the run it did it.
  const twice = [fill(1, '{{UNIQUE_TEXT}}', { locator_value_1: '#confirm' }), fill(2, '{{UNIQUE_TEXT}}', { locator_value_1: '#password' })];
  assert.deepEqual(madeForReader(twice, { UNIQUE_TEXT: ID }).hidden, { UNIQUE_TEXT: 'password' });
  assert.deepEqual(madeForReader([twice[0], { sequence: 2, action_type: 'browser', value: JSON.stringify({ do: 'setCookie', name: 'id', value: '{{UNIQUE_TEXT}}' }) }], { UNIQUE_TEXT: ID }).hidden, { UNIQUE_TEXT: 'browser' });
  // A click or a check of something called "confirm" types nothing.
  assert.deepEqual(madeForReader([{ sequence: 1, action_type: 'click', locator_value_1: '#confirm-{{UNIQUE_TEXT}}' }], { UNIQUE_TEXT: ID }).shown, { UNIQUE_TEXT: ID });
});

// ── A made-up name written slightly wrong: the run's refusal says what is wrong ──

test('a name written slightly wrong is told what is wrong with it', () => {
  assert.equal(madeUpProblem('RANDOM_NUMBER_10_TO_1'), 'the first number must be the smaller');
  assert.equal(madeUpProblem('RANDOM_NUMBER_5_TO_5'), 'the first number must be the smaller');
  assert.equal(madeUpProblem('TODAY_PLUS_1_DAY_AND_1_MONTH'), 'the part after AND must be in smaller units, such as …_1_MONTH_AND_1_DAY');
  assert.equal(madeUpProblem('TODAY_MINUS_2_YEARS_AND_3_YEARS'), 'the part after AND must be in smaller units, such as …_1_MONTH_AND_1_DAY');
  assert.equal(madeUpProblem('RANDOM_NUMBER_1_TO100'), 'it is written like RANDOM_NUMBER_1_TO_100: the first number, _TO_, then the second');
  assert.equal(madeUpProblem('RANDOM_NUMBER_01_TO_5'), 'a number is written without a 0 in front');
  assert.equal(madeUpProblem('RANDOM_NUMBER_1_TO_100000000000000'), 'a number has at most 14 digits');
  assert.equal(madeUpProblem('RANDOM_LETTERS_65'), 'it takes 1 to 64 letters');
  assert.equal(madeUpProblem('RANDOM_LETTERS_0'), 'it takes 1 to 64 letters');
  assert.equal(madeUpProblem('TODAY_PLUS_201_YEARS'), 'it counts at most 200 years');
  assert.equal(madeUpProblem('TODAY_MINUS_0_DAYS'), 'each number is 1 or more');
  assert.equal(madeUpProblem('TODAY_PLUS_3_DAYS_YMD'), 'it is written like TODAY_PLUS_10_DAYS or TODAY_MINUS_18_YEARS_AND_1_DAY: PLUS or MINUS, a number, then DAYS, WEEKS, MONTHS or YEARS');
  for (const n of ['RANDOM_NUMBER_1_TO_28', 'RANDOM_LETTERS_8', 'TODAY_MINUS_18_YEARS_AND_1_DAY', 'UNIQUE_TEXT', 'TODAY', 'ORDER_NUMBER', 'TODAY_XYZ', 'RANDOM_NUMBER']) assert.equal(madeUpProblem(n), null, n);
});

// The run's words and the file reader's (codeImport/format.js MADE_UP_LOOK) find the same names wrong.
test('a name the run calls written wrong is one the file reader calls no value a run makes up, and back', () => {
  const file = (name) => ({ format: 'replayable-migration/1', source: { framework: 'playwright' }, settings: [], pieces: [], notConverted: [],
    tests: [{ id: 't', title: 'A test', from: [{ file: 'a.spec.ts', test: 'a' }], steps: [{ open: 'https://x.test/' }, { type: `{{${name}}}`, into: { css: '#a' } }, { check: 'shown', on: { css: '#a' } }] }] });
  for (const n of ['RANDOM_NUMBER_10_TO_1', 'RANDOM_NUMBER_1_TO100', 'RANDOM_NUMBER_01_TO_5', 'RANDOM_LETTERS_65', 'RANDOM_LETTERS_X', 'TODAY_PLUS_1_DAY_AND_1_MONTH', 'TODAY_PLUS_201_YEARS', 'TODAY_MINUS_0_DAYS', 'TODAY_PLUS_3_DAYS_YMD',
    'RANDOM_NUMBER_1_TO_28', 'RANDOM_LETTERS_8', 'TODAY_MINUS_18_YEARS_AND_1_DAY', 'TODAY_XYZ', 'TODAY', 'ORDER_NUMBER', 'RANDOM_NUMBER']) {
    const fileSays = problemsOf(file(n)).some(p => /is no value a run makes up/.test(JSON.stringify(p)));
    assert.equal(madeUpProblem(n) != null, fileSays, n);
  }
});

// The dashboard builds these names from its small fields (frontend/src/lib/generatedValues.ts); every
// one it builds is a name a run makes a value up for, meaning what its fields say.
test('the names the dashboard\'s small fields build are made by a run, and mean what the fields say', async () => {
  const fs = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const vector = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../../frontend/src/lib/madeNames.vector.json', import.meta.url)), 'utf8'));
  assert.ok(vector.built.length >= 10);
  for (const c of vector.built) {
    assert.deepEqual(madeUpName(c.name), c.means, c.name);
    assert.ok(isGeneratedName(c.name), c.name);
    assert.equal(Object.keys(generateValues([c.name], { now: NOON_UTC })).length, 1, c.name);
  }
});

test('made: a password field named in another language, or one that repeats it, is hidden too', () => {
  // Steps from code and fills added on the test page have no kind (input_type): the words are all there is.
  const email = fill(1, '{{UNIQUE_EMAIL}}', { input_type: null, code: { locator: { label: 'E-Mail' } } });
  for (const step of [fill(2, '{{RANDOM_LETTERS_12}}', { input_type: null, typed: true, code: { locator: { label: 'Kennwort' } } }),
    fill(2, '{{RANDOM_LETTERS_12}}', { input_type: null, code: { locator: { placeholder: 'Contraseña' } } }),
    fill(2, '{{RANDOM_LETTERS_12}}', { input_type: null, code: { locator: { label: 'Mot de passe' } } }),
    fill(2, '{{RANDOM_LETTERS_12}}', { input_type: null, locator_value_1: '#passwort' }),
    fill(2, '{{RANDOM_LETTERS_12}}', { input_type: null, locator_value_1: 'input[name="senha"]' }),
    // One that only repeats something, of a kind nobody noted: hidden as well, and said as the guess it is.
    [fill(2, '{{RANDOM_LETTERS_12}}', { input_type: null, locator_value_1: '#confirm' }), 'maybePassword']]) {
    const [s, why] = Array.isArray(step) ? step : [step, 'password'];
    const made = madeForReader([email, s, { sequence: 3, action_type: 'click', code: { locator: { role: 'button', name: 'Konto erstellen' } } }], { UNIQUE_EMAIL: EMAIL, RANDOM_LETTERS_12: 'xbdberbrhsax' });
    assert.deepEqual(made, { shown: { UNIQUE_EMAIL: EMAIL }, hidden: { RANDOM_LETTERS_12: why } }, JSON.stringify(s));
    leak(made, 'xbdberbrhsax');
  }
  // The field after a password field is what its own words say (a birth date, a name); a check of a "confirmation" is no password.
  assert.deepEqual(madeForReader([fill(1, '{{RANDOM_LETTERS_12}}', { input_type: null, code: { locator: { label: 'Passwort' } } }), fill(2, '{{RANDOM_LETTERS_8}}', { input_type: null, locator_value_1: '#nachname' })], { RANDOM_LETTERS_12: 'x', RANDOM_LETTERS_8: 'abcdefgh' }).shown, { RANDOM_LETTERS_8: 'abcdefgh' });
  assert.deepEqual(madeForReader([email, { sequence: 2, action_type: 'assert-element-has', locator_value_1: '#confirmation', value: JSON.stringify({ rules: [{ kind: 'text', op: 'contains', value: '{{UNIQUE_EMAIL}}' }] }) }], { UNIQUE_EMAIL: EMAIL }).shown, { UNIQUE_EMAIL: EMAIL });
});
