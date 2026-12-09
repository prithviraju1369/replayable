import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { numberName, lettersName, dayName, smallerUnits, isDateField, takesADay, dateFormatFor, fieldTakes, generatedFor, madeWithFieldsFor, GENERATED, DATE_FIELD_TAKES, isGeneratedName, MADE_WITH_FIELDS, type DayFields } from './generatedValues.ts';

const vector = JSON.parse(fs.readFileSync(new URL('./madeNames.vector.json', import.meta.url), 'utf8'));
const build = (kind: string, f: any) => (kind === 'number' ? numberName(f.from, f.to) : kind === 'letters' ? lettersName(f.count) : dayName(f as DayFields));

test('the small fields build the names a run makes values up for (the vector the server reads too)', () => {
  assert.ok(vector.built.length >= 10);
  for (const c of vector.built) assert.deepEqual(build(c.kind, c.fields), { name: c.name, problem: null }, c.name);
});

test('fields that build no name say why; an empty field says nothing yet', () => {
  for (const c of vector.refused) assert.deepEqual(build(c.kind, c.fields), { name: null, problem: c.problem }, JSON.stringify(c.fields));
});

test('"from" larger than "to" reads as the design says', () => {
  assert.equal(numberName('100', '1').problem, 'The first number must be the smaller.');
  assert.equal(numberName('100', '1').name, null);
});

test('the "and" part offers only units smaller than the first', () => {
  assert.deepEqual(smallerUnits('YEAR'), ['DAY', 'WEEK', 'MONTH']);
  assert.deepEqual(smallerUnits('MONTH'), ['DAY', 'WEEK']);
  assert.deepEqual(smallerUnits('WEEK'), ['DAY']);
  assert.deepEqual(smallerUnits('DAY'), []);
});

test('one, not ones: 1 DAY, 2 DAYS', () => {
  assert.equal(dayName({ count: '1', unit: 'DAY', before: true }).name, 'TODAY_MINUS_1_DAY');
  assert.equal(dayName({ count: '2', unit: 'DAY', before: true }).name, 'TODAY_MINUS_2_DAYS');
});

test('the three rows, in the words of the panel; the reader of "Remember a value" names stays on the older names', () => {
  assert.deepEqual(MADE_WITH_FIELDS.map(r => r.label), ['A number between two numbers', 'New letters (no digits)', 'A day counted from today']);
  for (const n of ['RANDOM_NUMBER_1_TO_100', 'RANDOM_LETTERS_8', 'TODAY_MINUS_18_YEARS']) assert.equal(isGeneratedName(n), false, n);
});

test('a date or time field is known by the kind of field the step keeps; a day counted from today is then written year first', () => {
  assert.equal(dayName({ count: '18', unit: 'YEAR', before: true, format: dateFormatFor('date', '_MDY') }).name, 'TODAY_MINUS_18_YEARS');
  assert.equal(dayName({ count: '18', unit: 'YEAR', before: true, format: dateFormatFor('text', '_MDY') }).name, 'TODAY_MINUS_18_YEARS_MDY');
  for (const t of ['date', 'time', 'datetime-local', 'month', 'week', 'DATE']) assert.equal(isDateField(t), true, t);
  for (const t of ['text', 'email', 'number', '', null, undefined]) assert.equal(isDateField(t), false, String(t));
});

// A date field takes a date only written year first (APP-SIDE.md features 2 and 8): "Use a variable"
// on a step into one puts in no other form, whatever the Dates choice says. (A time, date and time,
// month or week field is offered no day at all: the test after this one.)
test('a step into a date or time field is offered the year-first form only', () => {
  for (const kind of ['date', 'time', 'datetime-local', 'month', 'week', 'DATE']) {
    assert.equal(isDateField(kind), true, kind);
    assert.equal(dateFormatFor(kind, '_MDY'), '', kind);
    assert.equal(dateFormatFor(kind, '_DMY'), '', kind);
  }
  for (const kind of ['text', 'email', 'search', '', null, undefined]) {
    assert.equal(isDateField(kind), false, String(kind));
    assert.equal(dateFormatFor(kind, '_MDY'), '_MDY', String(kind));
    assert.equal(dateFormatFor(kind, ''), '', String(kind));
  }
  assert.equal(DATE_FIELD_TAKES, 'A date field always takes 2026-11-27');
});

// A time, date and time, month or week field takes no day in any form (review 2026-12-06, VPS-5 and
// F5): the panel said "A date field always takes 2026-11-27" there and offered Today, Tomorrow and
// the rest, which the run then refused. It now says what that field takes and offers no day.
test('a step into a time, date and time, month or week field is offered no made-up day, and is told what its field takes', () => {
  const days = GENERATED.filter(g => g.date).map(g => g.name);
  assert.deepEqual(days, ['TODAY', 'TOMORROW', 'YESTERDAY', 'IN_A_WEEK', 'IN_A_MONTH']);
  for (const kind of ['time', 'datetime-local', 'month', 'week', 'TIME']) {
    assert.equal(takesADay(kind), false, kind);
    assert.deepEqual(generatedFor(kind).map(g => g.name), ['UNIQUE_EMAIL', 'UNIQUE_TEXT', 'RANDOM_NUMBER', 'TIMESTAMP'], kind);
    assert.deepEqual(madeWithFieldsFor(kind).map(r => r.kind), ['number', 'letters'], kind);
    assert.notEqual(fieldTakes(kind), DATE_FIELD_TAKES, kind);
  }
  assert.equal(fieldTakes('time'), 'A time field takes a time written 09:30, so no made-up day fits it');
  assert.equal(fieldTakes('datetime-local'), 'A date and time field takes a date and time written 2026-12-05T09:30, so no made-up day fits it');
  assert.equal(fieldTakes('month'), 'A month field takes a month written 2026-12, so no made-up day fits it');
  assert.equal(fieldTakes('week'), 'A week field takes a week written 2026-W49, so no made-up day fits it');
  // A date field, and every field that is no date or time field, are offered the days as before.
  for (const kind of ['date', 'DATE', 'text', 'email', '', null, undefined]) {
    assert.equal(takesADay(kind), true, String(kind));
    assert.deepEqual(generatedFor(kind), GENERATED, String(kind));
    assert.deepEqual(madeWithFieldsFor(kind), MADE_WITH_FIELDS, String(kind));
  }
  assert.equal(fieldTakes('date'), DATE_FIELD_TAKES);
  for (const kind of ['text', 'email', '', null, undefined]) assert.equal(fieldTakes(kind), null, String(kind));
});

test('each form the panel names is the form a failed run names for that kind of field (runner dateFieldWords.js)', () => {
  const words = fs.readFileSync(new URL('../../../runner/src/engine/dateFieldWords.js', import.meta.url), 'utf8');
  for (const [kind, form] of [['time', 'a time written 09:30'], ['datetime-local', 'a date and time written 2026-12-05T09:30'], ['month', 'a month written 2026-12'], ['week', 'a week written 2026-W49']] as const) {
    assert.ok(fieldTakes(kind)!.includes(`takes ${form},`), kind);
    assert.ok(words.includes(`field takes ${form} (`), `the run's sentence for ${kind}`);
  }
});

test('the "Use a variable" panel lists the days and the day row only where a day fits, and says what the field takes', () => {
  const panel = fs.readFileSync(new URL('../components/SessionVariables.tsx', import.meta.url), 'utf8');
  assert.match(panel, /\{generatedFor\(fieldKind\)\.map\(g =>/);
  assert.match(panel, /\{madeWithFieldsFor\(fieldKind\)\.map\(row =>/);
  assert.ok(!/\{GENERATED\.map\(|\{MADE_WITH_FIELDS\.map\(/.test(panel), 'no list of made-up values that leaves the field out');
  assert.match(panel, /data-testid="date-field-form">\{fieldTakes\(fieldKind\)\}/);
  assert.ok(!panel.includes('DATE_FIELD_TAKES'), 'the sentence of a date field is not said of every date or time field');
});

test('the "Use a variable" panel writes made-up dates through dateFormatFor, with the step\'s field', () => {
  const panel = fs.readFileSync(new URL('../components/SessionVariables.tsx', import.meta.url), 'utf8');
  assert.match(panel, /dateFormatFor\(fieldKind, dateFormat\)/);
  assert.ok(!/\$\{g\.name\}\$\{dateFormat\}/.test(panel), 'no made-up date is written with the chosen form alone');
  // The row "A day counted from today" takes the same form (one rule for both).
  assert.match(panel, /<MadeFields [^\n]*dateFormat=\{dates\}/);
  assert.ok(!/<MadeFields [^\n]*dateFormat=\{dateFormat\}/.test(panel));
  const page = fs.readFileSync(new URL('../pages/SessionDetail.tsx', import.meta.url), 'utf8');
  assert.match(page, /<StepValueCell [^\n]*fieldKind=\{a\.action_type === 'fill' \? a\.input_type : null\}/);
});
