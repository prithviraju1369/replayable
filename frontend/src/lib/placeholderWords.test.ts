import test from 'node:test';
import assert from 'node:assert/strict';
import { describePlaceholder, offsetWords, emptyForm, formProblems, formOk, configFrom, formFrom, typedName, bracedName, firstProblem, THEN, UNITS, PATTERN_KEY, KINDS, kindGroups, LANGUAGES, COUNTRIES, languagesOf, countriesOf, oneOfValues, TEXT_STYLES, BRANDS, OUTCOMES, IBAN_COUNTRIES, currenciesOf, numberLanguagesOf, type DatePreset } from './placeholderWords.ts';

const presets: DatePreset[] = [{ format: 'ddd, MMM D', label: 'Weekday, month day', example: 'Mon, Dec 8' }, { format: 'YYYY-MM-DD', label: 'Year first', example: '2026-12-07' }];

test('what a placeholder is, in words', () => {
  const date = (amount: number, unit: string, format = 'ddd, MMM D', timezone: string | null = null) => describePlaceholder({ kind: 'date', config: { offset: { amount, unit }, format, timezone } }, presets);
  assert.equal(date(1, 'day'), 'Today + 1 day, written as weekday, month day');
  assert.equal(date(0, 'day', 'YYYY-MM-DD'), 'Today, written as year first');
  assert.equal(date(-2, 'week'), 'Today - 2 weeks, written as weekday, month day');
  assert.equal(date(3, 'month', 'DD/MM/YYYY', 'Europe/London'), 'Today + 3 months, written with your pattern DD/MM/YYYY, in the time zone Europe/London');
  assert.equal(offsetWords({ amount: -1, unit: 'year' }), 'Today - 1 year');
  assert.equal(describePlaceholder({ kind: 'random_number', config: { min: 1, max: 28 } }), 'A random whole number from 1 to 28');
  assert.equal(describePlaceholder({ kind: 'random_letters', config: { length: 1 } }), '1 random letter');
  assert.equal(describePlaceholder({ kind: 'random_letters', config: { length: 5 } }), '5 random letters');
  assert.equal(describePlaceholder({ kind: 'unique_email', config: { base: 'qa@acme.com' } }), 'A new email address that reaches qa@acme.com');
  assert.equal(describePlaceholder({ kind: 'unique_email', config: { base: null } }), 'A new email address, different in every run');
  assert.equal(describePlaceholder({ kind: 'unique_text', config: { length: 8 } }), 'A new text of 8 letters and digits, different in every run');
  assert.equal(describePlaceholder({ kind: 'timestamp', config: { unit: 'milliseconds' } }), 'The time of the run, in milliseconds');
  assert.equal(describePlaceholder({ kind: 'timestamp', config: { unit: 'seconds' } }), 'The time of the run, in seconds');
  for (const t of [date(1, 'day'), date(1, 'week', 'x')]) assert.ok(!/—/.test(t), 'no em dash');
});

test('the name is typed into capitals and shown in braces', () => {
  assert.equal(typedName('check in'), 'CHECK_IN');
  assert.equal(typedName('check-out'), 'CHECK_OUT');
  assert.equal(bracedName('CHECK_IN'), '{{CHECK_IN}}');
  assert.equal(bracedName(''), '{{NAME}}');
});

test('the form says what is wrong, where it is wrong', () => {
  const f = emptyForm('ddd, MMM D');
  assert.equal(formProblems(f).name, 'Type a name first.');
  assert.equal(firstProblem(f), 'Type a name first.');
  assert.equal(formProblems({ ...f, name: '1ST' }).name, 'Start the name with a capital letter.');
  assert.match(formProblems({ ...f, name: 'MY.NAME' }).name!, /capital letters, digits and _/);
  assert.equal(formProblems({ ...f, name: 'CHECK_IN' }).name, undefined);
  assert.ok(formOk({ ...f, name: 'CHECK_IN' }));
  assert.ok(formProblems({ ...f, name: 'A', amount: '1.5' }).amount);
  assert.ok(formProblems({ ...f, name: 'A', amount: '' }).amount);
  assert.ok(formOk({ ...f, name: 'A', amount: '-7' }));
  assert.ok(formProblems({ ...f, name: 'A', amount: '99999' }).amount);
  assert.ok(formProblems({ ...f, name: 'A', ownPattern: true, pattern: ' ' }).pattern);
  assert.ok(formProblems({ ...f, name: 'A', timezone: 'New York' }).timezone);
  assert.ok(formOk({ ...f, name: 'A', timezone: 'Europe/London' }));
  const num = { ...f, name: 'A', kind: 'random_number' as const };
  assert.ok(formProblems({ ...num, min: '5', max: '2' }).max);
  assert.ok(formProblems({ ...num, min: 'x' }).min);
  assert.ok(formOk({ ...num, min: '-5', max: '5' }));
  const letters = { ...f, name: 'A', kind: 'random_letters' as const };
  assert.ok(formProblems({ ...letters, length: '0' }).length);
  assert.ok(formProblems({ ...letters, length: '500' }).length);
  assert.ok(formOk({ ...letters, length: '5' }));
  const mail = { ...f, name: 'A', kind: 'unique_email' as const };
  assert.ok(formOk(mail));
  assert.ok(formProblems({ ...mail, base: 'nope' }).base);
  assert.ok(formOk({ ...mail, base: 'qa@yourcompany.com' }));
  assert.ok(formOk({ ...f, name: 'A', kind: 'timestamp' }));
});

test('the form becomes the config the server takes, and back', () => {
  const f = { ...emptyForm('ddd, MMM D'), name: 'CHECK_IN', amount: ' 2 ', unit: 'week' as const };
  assert.deepEqual(configFrom(f), { offset: { amount: 2, unit: 'week' }, format: 'ddd, MMM D', timezone: null });
  assert.deepEqual(configFrom({ ...f, ownPattern: true, pattern: 'DD/MM/YYYY', timezone: 'Europe/London' }), { offset: { amount: 2, unit: 'week' }, format: 'DD/MM/YYYY', timezone: 'Europe/London' });
  assert.deepEqual(configFrom({ ...f, kind: 'random_number', min: '1', max: '28' }), { min: 1, max: 28 });
  assert.deepEqual(configFrom({ ...f, kind: 'unique_text', length: '8' }), { length: 8 });
  assert.deepEqual(configFrom({ ...f, kind: 'unique_email', base: '' }), { base: null });
  assert.deepEqual(configFrom({ ...f, kind: 'timestamp', stampUnit: 'milliseconds' }), { unit: 'milliseconds' });
  const back = formFrom({ id: '1', name: 'X', kind: 'date', config: { offset: { amount: -3, unit: 'month' }, format: 'DD.MM.YY', timezone: 'Asia/Tokyo' } }, presets);
  assert.equal(back.ownPattern, true);
  assert.equal(back.pattern, 'DD.MM.YY');
  assert.deepEqual(configFrom(back), { offset: { amount: -3, unit: 'month' }, format: 'DD.MM.YY', timezone: 'Asia/Tokyo' });
  const preset = formFrom({ id: '1', name: 'X', kind: 'date', config: { offset: { amount: 1, unit: 'day' }, format: 'YYYY-MM-DD', timezone: null } }, presets);
  assert.equal(preset.ownPattern, false);
  assert.equal(preset.format, 'YYYY-MM-DD');
});

test('new date options in words and in the config', () => {
  const c = { offset: { amount: 2, unit: 'working_day' }, format: 'ddd, MMM D', timezone: null, then: 'next_monday', language: 'de' };
  assert.equal(describePlaceholder({ kind: 'date', config: c }, presets, {}), 'Today + 2 working days, then the next Monday, written as weekday, month day in German');
  assert.equal(describePlaceholder({ kind: 'date', config: { ...c, then: null, language: 'en', offset: { amount: 1, unit: 'working_day' } } }, presets), 'Today + 1 working day, written as weekday, month day');
  assert.equal(describePlaceholder({ kind: 'date', config: { ...c, then: 'skip_weekend', language: 'xx', offset: { amount: -3, unit: 'hour' } } }, presets, { languages: [{ code: 'xx', label: 'Klingon' }] }),
    'Today - 3 hours, then Monday, if it falls on a weekend, written as weekday, month day in Klingon');
  assert.equal(offsetWords({ amount: 30, unit: 'minute' }), 'Today + 30 minutes');
  for (const t of THEN) if (t.value) {
    const f = { ...emptyForm(), name: 'A', then: t.value };
    assert.equal(configFrom(f).then, t.value);
    assert.ok(describePlaceholder({ kind: 'date', config: configFrom(f) }, presets).includes(`then ${t.words}`));
    assert.equal(configFrom(formFrom({ id: '1', name: 'A', kind: 'date', config: configFrom(f) }, presets)).then, t.value);
  }
  assert.deepEqual(configFrom(emptyForm('ddd, MMM D')), { offset: { amount: 1, unit: 'day' }, format: 'ddd, MMM D', timezone: null });
  const g = { ...emptyForm('ddd, MMM D'), unit: 'working_day' as const, then: 'end_of_month' as const, language: 'ja' };
  assert.deepEqual(configFrom(g), { offset: { amount: 1, unit: 'working_day' }, format: 'ddd, MMM D', timezone: null, then: 'end_of_month', language: 'ja' });
  const back = formFrom({ id: '1', name: 'X', kind: 'date', config: configFrom(g) }, presets);
  assert.equal(back.unit, 'working_day'); assert.equal(back.then, 'end_of_month'); assert.equal(back.language, 'ja');
  assert.deepEqual(configFrom(back), configFrom(g));
  assert.ok(formOk({ ...g, name: 'A', unit: 'minute', amount: '90' }));
  assert.ok(formProblems({ ...g, name: 'A', unit: 'working_day', amount: '99999999' }).amount);
  assert.ok(PATTERN_KEY.some(k => k.part === 'hh') && PATTERN_KEY.some(k => k.part === 'A'));
  assert.deepEqual(UNITS.find(u => u.value === 'working_day')!.option, 'working days (Monday to Friday)');
});

test('made-up people and IDs: words, config, round trip', () => {
  const kinds: [string, string][] = [['username', 'A user name'], ['company', 'A company name'], ['job_title', 'A job title'], ['website', 'A website address'], ['state', 'A state or region'], ['country_name', 'A country name'],['first_name', 'A first name'], ['last_name', 'A last name'], ['full_name', 'A full name'], ['phone', 'A phone number'],
    ['street_address', 'A street address'], ['city', 'A city'], ['postcode', 'A postcode']];
  for (const [kind, words] of kinds) {
    assert.equal(describePlaceholder({ kind: kind as any, config: { country: 'GB' } }), `${words} from the United Kingdom`);
    const f = { ...emptyForm(), name: 'P', kind: kind as any, country: 'IN' };
    assert.deepEqual(configFrom(f), { country: 'IN' });
    assert.ok(formOk(f));
    const back = formFrom({ id: '1', name: 'P', kind: kind as any, config: { country: 'DE' } });
    assert.equal(back.country, 'DE');
    assert.deepEqual(configFrom(back), { country: 'DE' });
    assert.equal(formFrom({ id: '1', name: 'P', kind: kind as any, config: {} }).country, 'US');
    assert.ok(KINDS.find(k => k.value === kind)!.group === 'people');
  }
  assert.equal(describePlaceholder({ kind: 'full_name', config: { country: 'FR' } }, [], { countries: [{ code: 'FR', label: 'La France' }] }), 'A full name from La France');
  assert.equal(describePlaceholder({ kind: 'city', config: { country: 'ZZ' } }), 'A city from ZZ');
  assert.equal(describePlaceholder({ kind: 'uuid', config: {} }), 'An ID');
  assert.deepEqual(configFrom({ ...emptyForm(), name: 'ID', kind: 'uuid' }), {});
  assert.ok(formOk({ ...emptyForm(), name: 'ID', kind: 'uuid' }));
  assert.deepEqual(kindGroups().map(g => g.label), ['Dates and times', 'Made-up people and companies', 'Text', 'Numbers and choices', 'Payments (test only)']);
  assert.ok(kindGroups().find(g => g.label === 'Made-up people and companies')!.kinds.length >= 13);
  assert.deepEqual(LANGUAGES.map(l => l.code), ['en', 'de', 'fr', 'es', 'it', 'nl', 'pt', 'ja']);
  assert.deepEqual(COUNTRIES.map(l => l.code), ['US', 'GB', 'IN', 'DE', 'FR', 'CA', 'AU']);
  assert.equal(countriesOf({ countries: [] }), COUNTRIES);
  assert.equal(languagesOf({ languages: [{ code: 'sv', label: 'Swedish' }] })[0]!.code, 'sv');
  assert.ok(!/—/.test(THEN.map(t => t.label + t.words).join()));
});

const round = (f: any) => configFrom(formFrom({ id: '1', name: 'X', kind: f.kind, config: configFrom(f) }, presets));
const base = { ...emptyForm('ddd, MMM D'), name: 'X' };

test('server kinds and currencies come first, built-in lists until then', () => {
  const g = kindGroups({ kinds: [{ kind: 'text', group: 'text', label: 'A text!' }, { kind: 'mystery', group: 'text', label: 'Unknown' }, { kind: 'amount', group: 'values', label: 'Money' }] });
  assert.deepEqual(g.map(x => x.label), ['Text', 'Numbers and choices']);
  assert.equal(g[0]!.kinds[0]!.label, 'A text!');
  assert.equal(g[0]!.kinds.length, 1);
  assert.equal(currenciesOf({}).length, 7);
  assert.equal(currenciesOf({ currencies: [{ code: 'SEK', label: 'Krona' }] })[0]!.code, 'SEK');
  assert.ok(numberLanguagesOf({}).some(l => l.code === 'en-IN' && /1,23,456/.test(l.label)));
  assert.equal(numberLanguagesOf({}).filter(l => l.code === 'en-IN').length, 1);
});

test('date: more pattern parts and more ways to move', () => {
  for (const part of ['Z', 'W', 'Q', 'X', 'x']) assert.ok(PATTERN_KEY.some(k => k.part === part), part);
  for (const [v, w] of [['start_of_day', 'the start of the day'], ['round_up_5m', 'up to the next 5 minutes'], ['round_up_15m', 'up to the next 15 minutes'], ['round_up_30m', 'up to the next 30 minutes'], ['round_up_hour', 'up to the next full hour']]) {
    const t = THEN.find(x => x.value === v)!; assert.equal(t.words, w);
    assert.equal(round({ ...base, then: v }).then, v);
    assert.ok(describePlaceholder({ kind: 'date', config: configFrom({ ...base, then: v as any }) }, presets).includes(`then ${w}`));
  }
  assert.equal(THEN.find(x => x.value === 'start_of_day')!.label, 'The start of the day');
  assert.equal(THEN.find(x => x.value === 'round_up_hour')!.label, 'Up to the next full hour');
});

test('amount: words, problems, round trip', () => {
  const f = { ...base, kind: 'amount' as const, numFrom: '10', numTo: '500.50', decimals: '2', currency: 'EUR', numLanguage: 'de', thousands: false };
  assert.deepEqual(configFrom(f), { min: 10, max: 500.5, decimals: 2, currency: 'EUR', language: 'de', grouping: false });
  assert.deepEqual(round(f), configFrom(f));
  assert.equal(describePlaceholder({ kind: 'amount', config: configFrom(f) }), 'An amount from 10 to 500.5 in EUR, with 2 decimals, written as in German, without thousand separators');
  const g = { ...base, kind: 'amount' as const, decimals: '0', numLanguage: 'en-IN' };
  assert.equal(describePlaceholder({ kind: 'amount', config: configFrom(g) }), 'A number from 1 to 100, with 0 decimals, written as in English (India)');
  assert.equal(describePlaceholder({ kind: 'amount', config: { ...configFrom(g), decimals: 1, language: 'en' } }), 'A number from 1 to 100, with 1 decimal');
  assert.equal(formFrom({ id: '1', name: 'X', kind: 'amount', config: { min: 1, max: 2, decimals: 2, currency: null, language: 'en' } }).currency, '');
  assert.ok(formOk(f)); assert.ok(formOk(g));
  assert.ok(formProblems({ ...f, decimals: '5' }).decimals);
  assert.ok(formProblems({ ...f, numFrom: 'abc' }).numFrom);
  assert.ok(formProblems({ ...f, numFrom: '9', numTo: '3' }).numTo);
});

test('text: words, problems, round trip', () => {
  const f = { ...base, kind: 'text' as const, textLength: '256', textUnit: 'characters' as const, textStyle: 'with_symbols' };
  assert.deepEqual(configFrom(f), { mode: 'characters', count: 256, style: 'with_symbols' });
  assert.deepEqual(round(f), configFrom(f));
  assert.equal(describePlaceholder({ kind: 'text', config: configFrom(f) }), 'A text of exactly 256 characters with symbols');
  assert.equal(describePlaceholder({ kind: 'text', config: { mode: 'characters', count: 1, style: 'sentence' } }), 'A text of exactly 1 character');
  assert.equal(describePlaceholder({ kind: 'text', config: { mode: 'words', count: 5, style: 'sentence' } }), 'A text of 5 words');
  assert.equal(describePlaceholder({ kind: 'text', config: { mode: 'words', count: 3, style: 'emoji' } }), 'A text of 3 words with emoji');
  for (const t of TEXT_STYLES) { assert.equal(round({ ...f, textStyle: t.value }).style, t.value); assert.ok(describePlaceholder({ kind: 'text', config: { mode: 'words', count: 4, style: t.value } }).startsWith('A text of 4 words')); }
  assert.equal(TEXT_STYLES.length, 7);
  assert.ok(formOk(f)); assert.ok(formProblems({ ...f, textLength: '0' }).textLength); assert.ok(formProblems({ ...f, textLength: 'x' }).textLength);
});

test('password: words, problems, round trip', () => {
  const f = { ...base, kind: 'password' as const, pwLength: '16', pwSymbols: false };
  assert.deepEqual(configFrom(f), { length: 16, upper: true, lower: true, digits: true, symbols: false });
  assert.deepEqual(round(f), configFrom(f));
  assert.equal(describePlaceholder({ kind: 'password', config: configFrom(f) }), 'A password of 16 characters with capital letters, small letters and digits');
  assert.equal(describePlaceholder({ kind: 'password', config: { length: 8, upper: false, lower: true, digits: false, symbols: false } }), 'A password of 8 characters with small letters');
  assert.ok(formProblems({ ...f, pwLength: '7' }).pwLength); assert.ok(formProblems({ ...f, pwLength: '65' }).pwLength); assert.ok(formOk({ ...f, pwLength: '64' }));
  assert.ok(formProblems({ ...f, pwUpper: false, pwLower: false, pwDigits: false, pwSymbols: false }).pwKinds);
});

test('one of a list: words, problems, round trip', () => {
  const f = { ...base, kind: 'one_of' as const, oneOf: 'red\n green \n\nblue\r\n' };
  assert.deepEqual(oneOfValues(f.oneOf), ['red', 'green', 'blue']);
  assert.deepEqual(configFrom(f), { values: ['red', 'green', 'blue'] });
  assert.equal(describePlaceholder({ kind: 'one_of', config: configFrom(f) }), 'One of: red, green, blue');
  assert.equal(describePlaceholder({ kind: 'one_of', config: { values: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] } }), 'One of: a, b, c, d, e, f and 2 more');
  assert.equal(formFrom({ id: '1', name: 'X', kind: 'one_of', config: { values: ['a', 'b'] } }).oneOf, 'a\nb');
  assert.deepEqual(round(f), configFrom(f));
  assert.ok(formOk(f)); assert.ok(formProblems({ ...f, oneOf: ' \n ' }).oneOf);
  assert.ok(formOk({ ...f, oneOf: Array.from({ length: 100 }, (_, i) => `v${i}`).join('\n') }));
  assert.ok(formProblems({ ...f, oneOf: Array.from({ length: 101 }, (_, i) => `v${i}`).join('\n') }).oneOf);
});

test('text built from other values: words, problems, round trip', () => {
  const f = { ...base, kind: 'template' as const, template: ' QA-{{UNIQUE_TEXT}}-{{TODAY}} ' };
  assert.deepEqual(configFrom(f), { text: 'QA-{{UNIQUE_TEXT}}-{{TODAY}}' });
  assert.equal(describePlaceholder({ kind: 'template', config: configFrom(f) }), 'QA-{{UNIQUE_TEXT}}-{{TODAY}}');
  assert.deepEqual(round(f), configFrom(f));
  assert.ok(formOk(f)); assert.ok(formProblems({ ...f, template: '  ' }).template);
});

test('a number that goes up every run: words, problems, round trip', () => {
  const f = { ...base, kind: 'counter' as const, start: '1000', step: '1', pad: '0' };
  assert.deepEqual(configFrom(f), { start: 1000, step: 1, padding: 0 });
  assert.equal(describePlaceholder({ kind: 'counter', config: configFrom(f) }), 'A number that goes up by 1 every run, from 1000');
  assert.equal(describePlaceholder({ kind: 'counter', config: { start: 42, step: 5, padding: 4 } }), 'A number that goes up by 5 every run, from 42, written with at least 4 digits');
  assert.deepEqual(round({ ...f, pad: '4', step: '5' }), { start: 1000, step: 5, padding: 4 });
  assert.ok(formOk(f)); assert.ok(formProblems({ ...f, start: '-1' }).start); assert.ok(formProblems({ ...f, step: '0' }).step);
  assert.ok(formProblems({ ...f, pad: '13' }).pad); assert.ok(formOk({ ...f, pad: '12' }));
});

test('payment test card and IBAN: words, round trip', () => {
  const f = { ...base, kind: 'test_card' as const, brand: 'visa', outcome: 'declined' };
  assert.deepEqual(configFrom(f), { brand: 'visa', outcome: 'declined' });
  assert.equal(describePlaceholder({ kind: 'test_card', config: configFrom(f) }), 'A Visa test card that is declined');
  assert.equal(describePlaceholder({ kind: 'test_card', config: { brand: 'amex', outcome: 'success' } }), 'An American Express test card that works');
  assert.equal(describePlaceholder({ kind: 'test_card', config: { brand: 'mastercard', outcome: 'success' } }), 'A Mastercard test card that works');
  for (const b of BRANDS) for (const o of OUTCOMES) assert.deepEqual(round({ ...f, brand: b.code, outcome: o.value }), { brand: b.code, outcome: o.value });
  assert.deepEqual(BRANDS.map(b => b.label), ['Visa', 'Mastercard', 'American Express', 'Discover']);
  assert.deepEqual(OUTCOMES.map(o => o.label), ['Payment works', 'Payment is declined']);
  const i = { ...base, kind: 'iban' as const, ibanCountry: 'NL' };
  assert.deepEqual(configFrom(i), { country: 'NL' });
  assert.equal(describePlaceholder({ kind: 'iban', config: { country: 'GB' } }), 'A bank account number (IBAN) from the United Kingdom');
  assert.equal(describePlaceholder({ kind: 'iban', config: { country: 'DE' } }), 'A bank account number (IBAN) from Germany');
  assert.equal(emptyForm().ibanCountry, 'DE');
  assert.deepEqual(IBAN_COUNTRIES.map(c => c.code), ['DE', 'GB', 'FR', 'NL', 'ES', 'IT']);
  for (const c of IBAN_COUNTRIES) assert.deepEqual(round({ ...i, ibanCountry: c.code }), { country: c.code });
});
