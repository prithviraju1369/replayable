// Values a run makes up for itself ({{UNIQUE_EMAIL}}, {{TODAY}}), as the "Use a variable"
// list offers them. The backend makes them (backend/src/lib/generatedValues.js, the truth:
// its test reads this file and fails when a name here is not one it generates).
export interface GeneratedValue { name: string; label: string; example: string; hint?: string; date?: boolean }

export const GENERATED: GeneratedValue[] = [
  { name: 'UNIQUE_EMAIL', label: 'A new email address', example: 'test.k3x9p2ab@example.com', hint: 'Different in every run. With a variable UNIQUE_EMAIL_BASE (for example qa@yourcompany.com) it becomes qa+k3x9p2ab@yourcompany.com, which reaches that mailbox.' },
  { name: 'UNIQUE_TEXT', label: 'A new short text', example: 'k3x9p2ab', hint: 'Eight letters and digits, different in every run: a user name, a project name.' },
  { name: 'RANDOM_NUMBER', label: 'A random number', example: '483920', hint: 'Six digits, different in every run.' },
  { name: 'TODAY', label: 'Today', example: '2026-11-27', date: true, hint: "The day of the run, in the time zone of the browser that runs it. A run in your own browser needs an up-to-date recorder for that: an older one gets the day of the environment's time zone, or New York's." },
  { name: 'TOMORROW', label: 'Tomorrow', example: '2026-11-28', date: true },
  { name: 'YESTERDAY', label: 'Yesterday', example: '2026-11-26', date: true },
  { name: 'IN_A_WEEK', label: 'In a week', example: '2026-12-04', date: true },
  { name: 'IN_A_MONTH', label: 'In 30 days', example: '2026-12-27', date: true },
  { name: 'TIMESTAMP', label: 'The time of the run, in seconds', example: '1795867200', hint: 'Seconds since 1970: different in every run, and later runs are larger.' },
];

export const DATE_FORMATS: { suffix: string; label: string; example: string }[] = [
  { suffix: '', label: 'Year first', example: '2026-11-27' },
  { suffix: '_MDY', label: 'Month first', example: '11/27/2026' },
  { suffix: '_DMY', label: 'Day first', example: '27/11/2026' },
];

// A date field takes a date only written year first (2026-11-27), whatever the browser shows
// (11/27/2026): a step into one (its `input_type` is stored) is offered no other way. A time, date
// and time, month or week field takes no day in any form (it takes 09:30, 2026-12-05T09:30, 2026-12,
// 2026-W49, and a run fails anything else in plain words: runner engine/dateFieldWords.js), so a
// step into one is offered no made-up day and is told what its field takes.
const DATE_FIELD_KINDS = new Set(['date', 'time', 'datetime-local', 'month', 'week']);
const kindOf = (inputType: string | null | undefined): string => String(inputType ?? '').toLowerCase();
/** Is the step's field a date or time field? (`input_type` of a fill, as the recorder stored it.) */
export const isDateField = (inputType: string | null | undefined): boolean => DATE_FIELD_KINDS.has(kindOf(inputType));
/** Does a made-up day fit the step's field? Every field but a time, date and time, month or week field. */
export const takesADay = (inputType: string | null | undefined): boolean => !isDateField(inputType) || kindOf(inputType) === 'date';
/** How a made-up date is written into this step: the person's choice, or year first for a date or time field. */
export const dateFormatFor = (inputType: string | null | undefined, chosen: string): string => (isDateField(inputType) ? '' : chosen);
export const DATE_FIELD_TAKES = 'A date field always takes 2026-11-27';
// The forms are the ones a failed run names (dateFieldWords.js), so a person reads one form in both places.
const FIELD_TAKES: Record<string, string> = {
  date: DATE_FIELD_TAKES,
  time: 'A time field takes a time written 09:30, so no made-up day fits it',
  'datetime-local': 'A date and time field takes a date and time written 2026-12-05T09:30, so no made-up day fits it',
  month: 'A month field takes a month written 2026-12, so no made-up day fits it',
  week: 'A week field takes a week written 2026-W49, so no made-up day fits it',
};
/** What the step's date or time field takes, as "Use a variable" says it; null for any other field. */
export const fieldTakes = (inputType: string | null | undefined): string | null => (isDateField(inputType) ? FIELD_TAKES[kindOf(inputType)] : null);
/** The made-up values "Use a variable" lists for a step into this kind of field: the days only where a day fits. */
export const generatedFor = (inputType: string | null | undefined): GeneratedValue[] => (takesADay(inputType) ? GENERATED : GENERATED.filter(g => !g.date));

const DAY_NAME = /^(TODAY|TOMORROW|YESTERDAY|IN_A_WEEK|IN_A_MONTH)(?:_(MDY|DMY))?$/;
/** Whether a run fills this name in by itself. */
export function isGeneratedName(name: string): boolean {
  return ['UNIQUE_EMAIL', 'UNIQUE_TEXT', 'RANDOM_NUMBER', 'TIMESTAMP'].includes(name) || DAY_NAME.test(name);
}

// ── Made-up values whose limits a person chooses ("Made new for every run": three rows with small
// fields). Clicking a row opens its fields; the name is built from them and shown beside them, so
// nothing is typed into a name. The server reads the name (backend lib/codeImport/format.js
// madeUpName, the same reading as a file of tests from code); madeNames.vector.json holds both
// sides to the same names (this file's test and backend lib/generatedValues.test.js read it).
// isGeneratedName above stays on the older names: a "Remember a value" step may take one of these.
export type MadeKind = 'number' | 'letters' | 'day';
export const MADE_WITH_FIELDS: { kind: MadeKind; label: string }[] = [
  { kind: 'number', label: 'A number between two numbers' },
  { kind: 'letters', label: 'New letters (no digits)' },
  { kind: 'day', label: 'A day counted from today' },
];
/** The rows with small fields for a step into this kind of field: "A day counted from today" only where a day fits. */
export const madeWithFieldsFor = (inputType: string | null | undefined) => (takesADay(inputType) ? MADE_WITH_FIELDS : MADE_WITH_FIELDS.filter(row => row.kind !== 'day'));
export type DayUnit = 'DAY' | 'WEEK' | 'MONTH' | 'YEAR';
/** Smallest first. `most`: what one part may count (the server's own limits). */
export const DAY_UNITS: { unit: DayUnit; one: string; many: string; most: number }[] = [
  { unit: 'DAY', one: 'day', many: 'days', most: 73050 },
  { unit: 'WEEK', one: 'week', many: 'weeks', most: 10436 },
  { unit: 'MONTH', one: 'month', many: 'months', most: 2400 },
  { unit: 'YEAR', one: 'year', many: 'years', most: 200 },
];
/** The units the "and …" part may take: smaller than the first part's. */
export function smallerUnits(unit: DayUnit): DayUnit[] {
  return DAY_UNITS.slice(0, Math.max(0, DAY_UNITS.findIndex(u => u.unit === unit))).map(u => u.unit);
}
/** A name built from the fields, or why there is none (both null: a field is still empty). */
export interface BuiltName { name: string | null; problem: string | null }
const WHOLE = /^\s*\d+\s*$/;
const none = (problem: string | null = null): BuiltName => ({ name: null, problem });
const digits = (s: string) => s.trim().replace(/^0+(?=\d)/, '');

/** "from [1] to [100]" → RANDOM_NUMBER_1_TO_100: a whole number from the one to the other, both included. */
export function numberName(from: string, to: string): BuiltName {
  if (!String(from ?? '').trim() || !String(to ?? '').trim()) return none();
  if (!WHOLE.test(from) || !WHOLE.test(to)) return none('Write whole numbers, such as 1 and 100.');
  const a = digits(from), b = digits(to);
  if (a.length > 14 || b.length > 14) return none('A number has at most 14 digits.');
  if (Number(a) >= Number(b)) return none('The first number must be the smaller.');
  return { name: `RANDOM_NUMBER_${a}_TO_${b}`, problem: null };
}

/** "[8] letters" → RANDOM_LETTERS_8: so many small letters, 1 to 64. */
export function lettersName(count: string): BuiltName {
  if (!String(count ?? '').trim()) return none();
  const n = WHOLE.test(count) ? Number(count) : NaN;
  if (!(n >= 1 && n <= 64)) return none('From 1 to 64 letters.');
  return { name: `RANDOM_LETTERS_${n}`, problem: null };
}

export interface DayFields { count: string; unit: DayUnit; before: boolean; andCount?: string; andUnit?: DayUnit; format?: string }
/** "[18] [years] [before] today, and [1] [days]" → TODAY_MINUS_18_YEARS_AND_1_DAY (and _MDY or _DMY at the end). */
export function dayName({ count, unit, before, andCount = '', andUnit, format = '' }: DayFields): BuiltName {
  const part = (c: string, u: DayUnit): BuiltName => {
    const info = DAY_UNITS.find(d => d.unit === u);
    const n = WHOLE.test(c) ? Number(c) : NaN;
    if (!info) return none();
    if (!(n >= 1 && n <= info.most)) return none(`From 1 to ${info.most} ${info.many}.`);
    return { name: `${n}_${n === 1 ? u : `${u}S`}`, problem: null };
  };
  if (!String(count ?? '').trim()) return none();
  const first = part(count, unit);
  if (!first.name) return first;
  let second = '';
  // An empty "and" field, or 0, is no second part.
  if (String(andCount ?? '').trim() && !/^\s*0+\s*$/.test(andCount)) {
    if (!andUnit || !smallerUnits(unit).includes(andUnit)) return none('The part after “and” is in smaller units.');
    const more = part(andCount, andUnit);
    if (!more.name) return more;
    second = `_AND_${more.name}`;
  }
  const suffix = format === '_MDY' || format === '_DMY' ? format : '';
  return { name: `TODAY_${before ? 'MINUS' : 'PLUS'}_${first.name}${second}${suffix}`, problem: null };
}
