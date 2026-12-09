// Dynamic placeholders: values a WORKSPACE defines once ("CHECK_IN = today, written like Mon, Dec 7")
// and any of its tests uses as {{CHECK_IN}} in a typed value or a check. Made once per run, like the
// built-in values (lib/generatedValues.js), and kept on the run with them (runs.made).
// This file has no database: the kinds, what each kind's settings may be, the date format, and the
// value a placeholder makes. services/dynamicPlaceholderService.js stores them, services/runVariables.js
// fills them into a run (a counter's number and a template's other names are filled there).
//
// Date format tokens:
//   YYYY 2026   YY 26   MMMM December   MMM Dec   MM 12   M 12   DD 07   D 7   Do 7th
//   dddd Monday   ddd Mon   Q 4 (quarter)   W 50 (ISO week)
//   HH 09 / H 9 (24-hour)   hh 09 / h 9 (12-hour)   mm 05   ss 03   A AM / a am
//   Z +05:30 (the zone's offset)   X seconds since 1970   x milliseconds since 1970
// Month and weekday names in the placeholder's language (Intl); Do is English only, in another
// language it writes the plain number; A and a stay AM/PM. Anything in [square brackets] is written as
// it is ("[Week of] MMM D"); every other character too.
// A date placeholder stored before languages and times existed (its config has no `language`) knows
// only the date tokens it was made with, so a letter such as the "a" in "[Day] D a" it wrote as it is
// keeps being written so.
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { isGeneratedName, DEFAULT_TIMEZONE } from './generatedValues.js';
import { COUNTRIES, COUNTRY_CODES, PEOPLE_KINDS, makePersonValue } from './fakePeople.js';
import { TEXT_MODES, TEXT_STYLES, TEXT_MOST, makeText, makePassword } from './madeUpText.js';
import { CARD_BRANDS, CARD_OUTCOMES, testCard, IBAN_COUNTRIES, IBAN_COUNTRY_CODES, makeIban } from './testPayments.js';

export { COUNTRIES, IBAN_COUNTRIES };
export const NAME_RULE = /^[A-Z][A-Z0-9_]{1,63}$/;

// Every kind, its group and its name in plain words, in the order the page lists them.
export const KIND_DETAILS = Object.freeze([
  { kind: 'date', group: 'dates', label: 'A date or time' },
  { kind: 'timestamp', group: 'dates', label: 'The time of the run as a number' },
  { kind: 'first_name', group: 'people', label: 'First name' },
  { kind: 'last_name', group: 'people', label: 'Last name' },
  { kind: 'full_name', group: 'people', label: 'Full name' },
  { kind: 'username', group: 'people', label: 'Username' },
  { kind: 'unique_email', group: 'people', label: 'A new email address' },
  { kind: 'phone', group: 'people', label: 'Phone number' },
  { kind: 'street_address', group: 'people', label: 'Street address' },
  { kind: 'city', group: 'people', label: 'City' },
  { kind: 'state', group: 'people', label: 'State or region' },
  { kind: 'postcode', group: 'people', label: 'Postcode' },
  { kind: 'country_name', group: 'people', label: 'Country' },
  { kind: 'company', group: 'people', label: 'Company name' },
  { kind: 'job_title', group: 'people', label: 'Job title' },
  { kind: 'website', group: 'people', label: 'Website address' },
  { kind: 'random_number', group: 'values', label: 'A random number' },
  { kind: 'amount', group: 'values', label: 'An amount or a decimal number' },
  { kind: 'counter', group: 'values', label: 'A number that goes up every run' },
  { kind: 'one_of', group: 'values', label: 'One of a list' },
  { kind: 'uuid', group: 'values', label: 'A unique id (UUID)' },
  { kind: 'unique_text', group: 'values', label: 'A new text no other run has' },
  { kind: 'text', group: 'text', label: 'Text of a set length' },
  { kind: 'random_letters', group: 'text', label: 'Random letters' },
  { kind: 'password', group: 'text', label: 'A password' },
  { kind: 'template', group: 'text', label: 'Text made from other values' },
  { kind: 'test_card', group: 'payments', label: 'A test card number' },
  { kind: 'iban', group: 'payments', label: 'A bank account number (IBAN)' },
].map(Object.freeze));
export const KINDS = Object.freeze(KIND_DETAILS.map((k) => k.kind));
// A value that is a secret wherever the run's values are shown.
export const SECRET_KINDS = Object.freeze(['password']);

export const DATE_UNITS = Object.freeze(['minute', 'hour', 'day', 'working_day', 'week', 'month', 'year']);
// As far as a built-in date name counts (generatedValues.js UNIT_MOST): 200 years either way.
const UNIT_MOST = { minute: 105192000, hour: 1753200, day: 73050, working_day: 52180, week: 10436, month: 2400, year: 200 };
const UNIT_WORDS = { minute: 'minutes', hour: 'hours', day: 'days', working_day: 'working days', week: 'weeks', month: 'months', year: 'years' };
const WEEKDAY_RULES = ['next_monday', 'next_tuesday', 'next_wednesday', 'next_thursday', 'next_friday', 'next_saturday', 'next_sunday'];
export const THEN_RULES = Object.freeze([...WEEKDAY_RULES, 'start_of_month', 'end_of_month', 'start_of_next_month', 'skip_weekend',
  'start_of_day', 'round_up_5m', 'round_up_15m', 'round_up_30m', 'round_up_hour']);
export const LANGUAGES = Object.freeze([
  { code: 'en', label: 'English' }, { code: 'de', label: 'German' }, { code: 'fr', label: 'French' }, { code: 'es', label: 'Spanish' },
  { code: 'it', label: 'Italian' }, { code: 'nl', label: 'Dutch' }, { code: 'pt', label: 'Portuguese' }, { code: 'ja', label: 'Japanese' },
].map(Object.freeze));
const LANGUAGE_CODES = LANGUAGES.map((l) => l.code);
// An amount is written as the language writes numbers; en-IN groups by lakh (1,23,456.00).
export const AMOUNT_LANGUAGES = Object.freeze([...LANGUAGES, Object.freeze({ code: 'en-IN', label: 'English (India)' })]);
const AMOUNT_LANGUAGE_CODES = AMOUNT_LANGUAGES.map((l) => l.code);
const NUMBER_LOCALE = { en: 'en-US', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', it: 'it-IT', nl: 'nl-NL', pt: 'pt-BR', ja: 'ja-JP', 'en-IN': 'en-IN' };
export const CURRENCIES = Object.freeze([
  { code: 'USD', label: 'US dollar' }, { code: 'EUR', label: 'Euro' }, { code: 'GBP', label: 'British pound' }, { code: 'INR', label: 'Indian rupee' },
  { code: 'JPY', label: 'Japanese yen' }, { code: 'AUD', label: 'Australian dollar' }, { code: 'CAD', label: 'Canadian dollar' },
].map(Object.freeze));
const CURRENCY_CODES = CURRENCIES.map((c) => c.code);

const MOST_NUMBER = 1e14;          // 14 digits, as RANDOM_NUMBER_a_TO_b
const MOST_AMOUNT = 1e10;          // with 4 decimals still within what randomInt takes at once
const MOST_COUNTER_START = 1e15;
const MOST_COUNTER_STEP = 1e9;
const FORMAT_MOST = 100;
const TEMPLATE_MOST = 1000;
const ONE_OF_MOST = 100, ONE_OF_LENGTH = 500;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const two = (n) => String(n).padStart(2, '0');
function ordinal(n) {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th'}`;
}
const weekday = ({ y, m, d }) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
// Names in another language, from Intl (cached: a run may write many).
const nameCache = new Map();
function localName(language, what, width, t) {
  const key = `${language}|${what}|${width}|${what === 'month' ? t.m : weekday(t)}`;
  if (!nameCache.has(key)) {
    const at = new Date(Date.UTC(t.y, t.m - 1, t.d, 12));
    nameCache.set(key, new Intl.DateTimeFormat(language, { [what]: width, timeZone: 'UTC' }).format(at));
  }
  return nameCache.get(key);
}
const monthName = (t, o, width) => (o.language && o.language !== 'en' ? localName(o.language, 'month', width, t) : width === 'long' ? MONTHS[t.m - 1] : MONTHS[t.m - 1].slice(0, 3));
const weekdayName = (t, o, width) => (o.language && o.language !== 'en' ? localName(o.language, 'weekday', width, t) : width === 'long' ? WEEKDAYS[weekday(t)] : WEEKDAYS[weekday(t)].slice(0, 3));
/** The ISO week of a day (weeks start on Monday; week 1 holds the year's first Thursday). */
export function isoWeek({ y, m, d }) {
  const at = new Date(Date.UTC(y, m - 1, d));
  const day = at.getUTCDay() || 7;
  at.setUTCDate(at.getUTCDate() + 4 - day);
  const yearStart = Date.UTC(at.getUTCFullYear(), 0, 1);
  return Math.ceil(((at.getTime() - yearStart) / 86400000 + 1) / 7);
}
const hour12 = (t) => (t.H ?? 0) % 12 || 12;
function offsetText(minutes) {
  const sign = minutes < 0 ? '-' : '+';
  const a = Math.abs(minutes);
  return `${sign}${two(Math.floor(a / 60))}:${two(a % 60)}`;
}

// Longest first, so MMMM is not read as MM MM, and DD before Do before D.
const DATE_TOKENS = [
  ['YYYY', (t) => String(t.y).padStart(4, '0')],
  ['YY', (t) => two(t.y % 100)],
  ['MMMM', (t, o) => monthName(t, o, 'long')],
  ['MMM', (t, o) => monthName(t, o, 'short')],
  ['MM', (t) => two(t.m)],
  ['M', (t) => String(t.m)],
  ['dddd', (t, o) => weekdayName(t, o, 'long')],
  ['ddd', (t, o) => weekdayName(t, o, 'short')],
  ['DD', (t) => two(t.d)],
  ['Do', (t, o) => (o.language && o.language !== 'en' ? String(t.d) : ordinal(t.d))],
  ['D', (t) => String(t.d)],
];
const TIME_TOKENS = [
  ['HH', (t) => two(t.H ?? 0)],
  ['H', (t) => String(t.H ?? 0)],
  ['hh', (t) => two(hour12(t))],
  ['h', (t) => String(hour12(t))],
  ['mm', (t) => two(t.mi ?? 0)],
  ['ss', (t) => two(t.s ?? 0)],
  ['A', (t) => ((t.H ?? 0) < 12 ? 'AM' : 'PM')],
  ['a', (t) => ((t.H ?? 0) < 12 ? 'am' : 'pm')],
  ['Q', (t) => String(Math.ceil(t.m / 3))],
  ['W', (t) => String(isoWeek(t))],
  ['Z', (t, o) => offsetText(o.timezone ? zoneOffsetMinutes(o.timezone, instantOf(t, o.timezone)) : 0)],
  ['X', (t, o) => String(Math.floor(instantOf(t, o.timezone) / 1000))],
  ['x', (t, o) => String(instantOf(t, o.timezone))],
];
const ALL_TOKENS = [...DATE_TOKENS, ...TIME_TOKENS];

// The format read into parts: [{ token } | { text }].
function partsOf(format, tokens = ALL_TOKENS) {
  const parts = [];
  const s = String(format ?? '');
  let i = 0;
  while (i < s.length) {
    if (s[i] === '[') {
      const end = s.indexOf(']', i + 1);
      if (end !== -1) { parts.push({ text: s.slice(i + 1, end) }); i = end + 1; continue; }
    }
    const token = tokens.find(([t]) => s.startsWith(t, i));
    if (token) { parts.push({ token: token[0], write: token[1] }); i += token[0].length; continue; }
    parts.push({ text: s[i] }); i++;
  }
  return parts;
}

/**
 * A moment ({ y, m, d } with m 1–12, and H, mi, s, ms for the time of day; 00:00 without them)
 * written in `format`.
 *   language   'en' (the default) or one of LANGUAGES: month and weekday names
 *   timezone   the zone the moment is in, for Z, X and x (UTC without one)
 *   dateOnly   only the date tokens (a placeholder stored before times existed)
 */
export function formatDate(day, format, { language = 'en', timezone = null, dateOnly = false } = {}) {
  const o = { language, timezone };
  return partsOf(format, dateOnly ? DATE_TOKENS : ALL_TOKENS).map((p) => (p.token ? p.write(day, o) : p.text)).join('');
}
const hasToken = (format) => partsOf(format).some((p) => p.token);

/** The calendar day in `timezone` at `now`. */
export function dayIn(timezone, now = new Date()) {
  const { y, m, d } = momentIn(timezone, now);
  return { y, m, d };
}
/** The day and the time of day on the clocks of `timezone` at `now`: { y, m, d, H, mi, s, ms }. */
export function momentIn(timezone, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  return { y: get('year'), m: get('month'), d: get('day'), H: get('hour') % 24, mi: get('minute'), s: get('second'), ms: ((now.getTime() % 1000) + 1000) % 1000 };
}
const wallClock = (t) => Date.UTC(t.y, t.m - 1, t.d, t.H ?? 0, t.mi ?? 0, t.s ?? 0, t.ms ?? 0);
/** How far `timezone` is ahead of UTC at the instant `ms`, in minutes (+330 for Asia/Kolkata). */
export function zoneOffsetMinutes(timezone, ms) {
  return Math.round((wallClock(momentIn(timezone, new Date(ms))) - ms) / 60000);
}
/** The instant (milliseconds since 1970) a moment on the clocks of `timezone` is; UTC without a zone. */
export function instantOf(t, timezone = null) {
  const wall = wallClock(t);
  if (!timezone) return wall;
  const first = wall - zoneOffsetMinutes(timezone, wall) * 60000;
  return wall - zoneOffsetMinutes(timezone, first) * 60000;
}

const fromUtc = (at) => ({ y: at.getUTCFullYear(), m: at.getUTCMonth() + 1, d: at.getUTCDate() });
/**
 * `day` moved by `amount` `unit`s. Months and years keep the day of the month where that month has
 * it, else take its last day: Jan 31 + 1 month = Feb 28 (29 in a leap year). Working days count
 * Monday to Friday only: a Friday + 1 is the Monday after, a Saturday + 1 the Monday too.
 */
export function addToDay({ y, m, d }, amount = 0, unit = 'day') {
  const n = Number(amount) || 0;
  if (unit === 'working_day') return addWorkingDays({ y, m, d }, n);
  if (unit === 'day' || unit === 'week') return fromUtc(new Date(Date.UTC(y, m - 1, d + n * (unit === 'week' ? 7 : 1))));
  const months = unit === 'year' ? n * 12 : n;
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12), month = index - year * 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return { y: year, m: month + 1, d: Math.min(d, last) };
}
const isWeekend = (t) => { const w = weekday(t); return w === 0 || w === 6; };
export function addWorkingDays(day, n) {
  if (!n) return { y: day.y, m: day.m, d: day.d };
  const dir = n > 0 ? 1 : -1;
  let at = new Date(Date.UTC(day.y, day.m - 1, day.d));
  // From a weekend day, count as from the working day before it (forwards) or after it (backwards):
  // Saturday + 1 = Friday + 1 = Monday.
  while (isWeekend(fromUtc(at))) at.setUTCDate(at.getUTCDate() - dir);
  const left = Math.abs(n);
  at.setUTCDate(at.getUTCDate() + dir * 7 * Math.floor(left / 5));
  for (let r = left % 5; r > 0;) {
    at.setUTCDate(at.getUTCDate() + dir);
    if (!isWeekend(fromUtc(at))) r--;
  }
  return fromUtc(at);
}

/** A moment after one of THEN_RULES (null: as it is). The time of day stays unless the rule is about it. */
export function applyThen(t, rule) {
  if (!rule) return t;
  const keep = (day) => ({ ...t, ...day });
  const w = WEEKDAY_RULES.indexOf(rule);
  if (w !== -1) {
    const want = (w + 1) % 7;                       // next_monday → 1 … next_sunday → 0
    const ahead = ((want - weekday(t) + 7) % 7) || 7;
    return keep(addToDay(t, ahead, 'day'));
  }
  if (rule === 'start_of_month') return keep({ y: t.y, m: t.m, d: 1 });
  if (rule === 'end_of_month') return keep({ y: t.y, m: t.m, d: new Date(Date.UTC(t.y, t.m, 0)).getUTCDate() });
  if (rule === 'start_of_next_month') return keep({ ...addToDay({ y: t.y, m: t.m, d: 1 }, 1, 'month') });
  if (rule === 'skip_weekend') { const wd = weekday(t); return wd === 6 ? keep(addToDay(t, 2, 'day')) : wd === 0 ? keep(addToDay(t, 1, 'day')) : t; }
  if (rule === 'start_of_day') return { ...t, H: 0, mi: 0, s: 0, ms: 0 };
  const step = { round_up_5m: 5, round_up_15m: 15, round_up_30m: 30, round_up_hour: 60 }[rule];
  if (step) {
    const minutes = (t.H ?? 0) * 60 + (t.mi ?? 0) + ((t.s ?? 0) > 0 || (t.ms ?? 0) > 0 ? 1 : 0);
    const up = Math.ceil(minutes / step) * step;
    const day = up >= 1440 ? addToDay(t, 1, 'day') : { y: t.y, m: t.m, d: t.d };
    const left = up % 1440;
    return { ...t, ...day, H: Math.floor(left / 60), mi: left % 60, s: 0, ms: 0 };
  }
  return t;
}

export function validTimezone(tz) {
  if (typeof tz !== 'string' || !tz.trim() || tz.length > 64) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz.trim() }); return true; } catch { return false; }
}

// What the form offers to start from. Labels in plain words; the example is made at the time of asking.
export const DATE_PRESETS = Object.freeze([
  { format: 'YYYY-MM-DD', label: 'Year, month, day with dashes' },
  { format: 'MM/DD/YYYY', label: 'Month first, with slashes' },
  { format: 'DD/MM/YYYY', label: 'Day first, with slashes' },
  { format: 'MMM D', label: 'Short month and day' },
  { format: 'ddd, MMM D', label: 'Short weekday, month and day' },
  { format: 'dddd, MMMM D, YYYY', label: 'Weekday, month, day and year in full' },
  { format: 'MMMM D, YYYY', label: 'Month, day and year' },
  { format: 'D MMM YYYY', label: 'Day, short month and year' },
  { format: 'DD.MM.YYYY', label: 'Day first, with dots' },
  { format: 'h:mm A', label: 'Time, 12-hour' },
  { format: 'HH:mm', label: 'Time, 24-hour' },
  { format: 'MMM D, h:mm A', label: 'Short date and time' },
  { format: 'YYYY-MM-DD[T]HH:mm:ssZ', label: 'Date and time for systems (ISO)' },
].map(Object.freeze));

function invalid(message) {
  return Object.assign(new Error(message), { status: 400, code: 'INVALID' });
}
const isObject = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const wholeNumber = (v) => (typeof v === 'number' && Number.isSafeInteger(v) ? v : typeof v === 'string' && /^-?\d{1,15}$/.test(v.trim()) ? Number(v.trim()) : null);
const decimalNumber = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^-?\d{1,15}(\.\d{1,10})?$/.test(v.trim()) ? Number(v.trim()) : null);
const unset = (v) => v == null || v === '';
const flag = (v, fallback, what) => {
  if (v == null) return fallback;
  if (typeof v !== 'boolean') throw invalid(`${what} is on or off (true or false).`);
  return v;
};
const list = (words) => (words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`);
// "qa@yourcompany.com" + id → "qa+id@yourcompany.com" (the same rule as UNIQUE_EMAIL with UNIQUE_EMAIL_BASE).
const BASE = /^([^@\s+]+)(?:\+[^@\s]*)?@([^@\s]+\.[^@\s]+)$/;
const NAME_IN = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;
/** The {{NAMES}} a template's text uses, each once, in order. */
export const namesInTemplate = (text) => [...new Set([...String(text ?? '').matchAll(NAME_IN)].map((m) => m[1]))];
/** A template's text with its names filled from `values`; a name it has no value for stays as {{NAME}}. */
// Names only an environment may hold (lib/variables.js isEnvironmentOnlyKey: request headers, the proxy,
// the site's address and the browser's settings). A step cannot write them; a template must not either,
// or a member could copy a header secret or the proxy's password into a value a run types and shows.
const RESERVED_FOR_RUNS = new Set(['PROXY_URL', 'BASE_URL', 'BROWSER_LOCALE', 'BROWSER_TIMEZONE', 'BROWSER_LOCATION', 'BROWSER_ALLOW']);
export const isReservedForRuns = (name) => /^HEADER_/.test(String(name)) || RESERVED_FOR_RUNS.has(String(name));
// The longest a filled template may be. Templates may use other templates, so without a limit a few
// short ones could fill to an enormous text ({{B}}{{B}}{{B}} in A, {{C}}{{C}}{{C}} in B, …).
export const FILLED_MOST = 10000;
export const tooLongError = (name) => Object.assign(new Error(`${name ? `${name} ` : 'The text '}would be longer than ${FILLED_MOST} characters once its values are put in.`), { tooLong: true });
/** A template's text with its names filled from `values`; a name it has no value for stays as {{NAME}}.
 *  Throws (`tooLong`) when the result would pass FILLED_MOST characters. */
export function fillTemplate(text, values = {}, { name = null } = {}) {
  let size = 0;
  const out = String(text ?? '').replace(NAME_IN, (all, n) => {
    const v = Object.prototype.hasOwnProperty.call(values, n) && !isReservedForRuns(n) ? String(values[n]) : all;
    size += v.length;
    if (size > FILLED_MOST) throw tooLongError(name);
    return v;
  });
  if (out.length > FILLED_MOST) throw tooLongError(name);
  return out;
}

/** A name a placeholder may have, or the reason in a sentence (null when it may). */
export function nameProblem(name) {
  if (typeof name !== 'string' || !name.trim()) return 'Give the placeholder a name, such as CHECK_IN.';
  const n = name.trim();
  if (!NAME_RULE.test(n)) return 'A name is 2 to 64 capital letters, digits and underscores, and starts with a letter, such as CHECK_IN.';
  if (isGeneratedName(n)) return `${n} is a value Replayable already makes for every run. Choose another name, such as MY_${n}.`.slice(0, 300);
  return null;
}

function cleanDate(c) {
  const offset = isObject(c.offset) ? c.offset : {};
  const amount = unset(offset.amount) ? 0 : wholeNumber(offset.amount);
  const unit = offset.unit == null ? 'day' : offset.unit;
  if (!DATE_UNITS.includes(unit)) throw invalid('Count the date in minutes, hours, days, working days, weeks, months or years.');
  if (amount == null) throw invalid(`How many ${UNIT_WORDS[unit]} from the time of the run is a whole number, such as 1 or -18.`);
  if (Math.abs(amount) > UNIT_MOST[unit]) throw invalid(`A date is at most ${UNIT_MOST[unit]} ${UNIT_WORDS[unit]} from the time of the run.`);
  if (typeof c.format !== 'string' || !c.format.trim()) throw invalid('Say how the date is written, such as ddd, MMM D.');
  if (c.format.length > FORMAT_MOST) throw invalid(`A date's format is at most ${FORMAT_MOST} characters.`);
  if (!hasToken(c.format)) throw invalid('The format has no part of the date or time in it. Use YYYY, MMM, D, h:mm A and the like; text in [square brackets] is written as it is.');
  const tz = unset(c.timezone) ? null : c.timezone;
  if (tz != null && !validTimezone(tz)) throw invalid(`${String(tz).slice(0, 64)} is not a time zone. Use a name such as Europe/Berlin or America/New_York, or none for the run's own.`);
  const language = unset(c.language) ? 'en' : c.language;
  if (!LANGUAGE_CODES.includes(language)) throw invalid(`Write the names of months and days in ${list(LANGUAGES.map((l) => l.label))}.`);
  const then = unset(c.then) ? null : c.then;
  if (then != null && !THEN_RULES.includes(then)) throw invalid('After counting, the date can move to the next Monday (or another weekday), the start or end of its month, the start of the next month, off a weekend, the start of its day, or up to the next 5, 15 or 30 minutes or hour. Or stay as it is.');
  return { offset: { amount, unit }, format: c.format, timezone: tz == null ? null : tz.trim(), language, then };
}

function cleanAmount(c) {
  const min = decimalNumber(c.min), max = decimalNumber(c.max);
  if (min == null || max == null) throw invalid('Give the smallest and the largest amount, as numbers such as 10 or 99.95.');
  if (Math.abs(min) > MOST_AMOUNT || Math.abs(max) > MOST_AMOUNT) throw invalid('An amount is at most 10,000,000,000 either way.');
  if (min > max) throw invalid('The smallest amount must not be larger than the largest.');
  const decimals = unset(c.decimals) ? 2 : wholeNumber(c.decimals);
  if (decimals == null || decimals < 0 || decimals > 4) throw invalid('An amount has 0 to 4 decimals.');
  const [lo, hi] = amountRange(min, max, decimals);
  if (lo > hi) throw invalid(`There is no amount with ${decimals} decimals between ${min} and ${max}.`);
  const language = unset(c.language) ? 'en' : c.language;
  if (!AMOUNT_LANGUAGE_CODES.includes(language)) throw invalid(`Write the amount as in ${list(AMOUNT_LANGUAGES.map((l) => l.label))}.`);
  const grouping = flag(c.grouping, true, 'Separating thousands');
  const currency = unset(c.currency) ? null : c.currency;
  if (currency != null && !CURRENCY_CODES.includes(currency)) throw invalid(`The currency is ${list(CURRENCIES.map((x) => `${x.label} (${x.code})`))}, or none for a plain number.`);
  return { min, max, decimals, language, grouping, currency };
}
// The amounts as whole numbers of the smallest step (cents for 2 decimals), both ends included.
function amountRange(min, max, decimals) {
  const f = 10 ** decimals;
  return [Math.ceil(Number((min * f).toFixed(6))), Math.floor(Number((max * f).toFixed(6)))];
}

/**
 * The settings of a placeholder of `kind`, checked and in the one form they are kept in. Throws 400
 * INVALID with what is wrong, in a sentence.
 */
export function cleanConfig(kind, config) {
  if (!KINDS.includes(kind)) throw invalid('Choose what the placeholder makes, such as a date, a name, a number or a text.');
  const c = isObject(config) ? config : {};
  if (kind === 'date') return cleanDate(c);
  if (kind === 'random_number') {
    const min = wholeNumber(c.min), max = wholeNumber(c.max);
    if (min == null || max == null) throw invalid('Give the smallest and the largest number, as whole numbers.');
    if (Math.abs(min) > MOST_NUMBER || Math.abs(max) > MOST_NUMBER) throw invalid('A number has at most 14 digits.');
    if (min > max) throw invalid('The smallest number must not be larger than the largest.');
    return { min, max };
  }
  if (kind === 'random_letters' || kind === 'unique_text') {
    const [low, high] = kind === 'random_letters' ? [1, 64] : [4, 64];
    const length = wholeNumber(c.length);
    if (length == null || length < low || length > high) throw invalid(`The length is a whole number from ${low} to ${high}.`);
    return { length };
  }
  if (kind === 'unique_email') {
    const base = unset(c.base) ? null : String(c.base).trim();
    if (base != null && (base.length > 254 || !BASE.test(base))) throw invalid('The base is an email address, such as qa@yourcompany.com, or none for an address at example.com.');
    return { base };
  }
  if (kind === 'timestamp') {
    const unit = c.unit == null ? 'seconds' : c.unit;
    if (unit !== 'seconds' && unit !== 'milliseconds') throw invalid('The time of the run is counted in seconds or milliseconds.');
    return { unit };
  }
  if (PEOPLE_KINDS.includes(kind)) {
    const country = unset(c.country) ? 'US' : c.country;
    if (!COUNTRY_CODES.includes(country)) throw invalid(`Choose the country: ${list(COUNTRIES.map((x) => x.label))}.`);
    return { country };
  }
  if (kind === 'uuid') return {};
  if (kind === 'amount') return cleanAmount(c);
  if (kind === 'text') {
    const mode = unset(c.mode) ? 'words' : c.mode;
    if (!TEXT_MODES.includes(mode)) throw invalid('Count the text in words or in characters.');
    const count = wholeNumber(c.count);
    if (count == null || count < 1 || count > TEXT_MOST[mode]) throw invalid(`The number of ${mode} is a whole number from 1 to ${TEXT_MOST[mode]}.`);
    const style = unset(c.style) ? 'sentence' : c.style;
    if (!TEXT_STYLES.includes(style)) throw invalid('Choose what the text is made of: plain words, letters, letters and digits, with symbols, other alphabets, emoji, or with a space before and after.');
    return { mode, count, style };
  }
  if (kind === 'password') {
    const length = unset(c.length) ? 16 : wholeNumber(c.length);
    if (length == null || length < 8 || length > 64) throw invalid('A password is 8 to 64 characters long.');
    const classes = {
      upper: flag(c.upper, true, 'Capital letters'), lower: flag(c.lower, true, 'Small letters'),
      digits: flag(c.digits, true, 'Digits'), symbols: flag(c.symbols, true, 'Symbols'),
    };
    if (!Object.values(classes).some(Boolean)) throw invalid('Choose at least one kind of character: capital letters, small letters, digits or symbols.');
    return { length, ...classes };
  }
  if (kind === 'one_of') {
    if (!Array.isArray(c.values) || c.values.length < 1 || c.values.length > ONE_OF_MOST) throw invalid(`Give from 1 to ${ONE_OF_MOST} values to pick from.`);
    const values = c.values.map((v) => {
      if (typeof v === 'number' && Number.isFinite(v)) return String(v);
      if (typeof v !== 'string') throw invalid('Each value to pick from is a text.');
      if (v.length > ONE_OF_LENGTH) throw invalid(`Each value to pick from is at most ${ONE_OF_LENGTH} characters.`);
      return v;
    });
    return { values };
  }
  if (kind === 'template') {
    if (typeof c.text !== 'string' || !c.text.trim()) throw invalid('Write the text, with the values to put in it as {{NAME}}, such as Order for {{FULL_NAME}} on {{CHECK_IN}}.');
    if (c.text.length > TEMPLATE_MOST) throw invalid(`The text is at most ${TEMPLATE_MOST} characters.`);
    const reserved = namesInTemplate(c.text).filter(isReservedForRuns);
    if (reserved.length) throw invalid(`${reserved.join(', ')} ${reserved.length === 1 ? 'decides' : 'decide'} how a run reaches the site and cannot be put into a text.`);
    return { text: c.text };
  }
  if (kind === 'counter') {
    const start = unset(c.start) ? 1 : wholeNumber(c.start);
    if (start == null || Math.abs(start) > MOST_COUNTER_START) throw invalid('The first number is a whole number, such as 1 or 1000, of at most 15 digits.');
    const step = unset(c.step) ? 1 : wholeNumber(c.step);
    if (step == null || step === 0 || Math.abs(step) > MOST_COUNTER_STEP) throw invalid('Each run moves the number by a whole number that is not 0, such as 1 or -1, of at most 9 digits.');
    const padding = unset(c.padding) ? 0 : wholeNumber(c.padding);
    if (padding == null || padding < 0 || padding > 12) throw invalid('The number is written with 0 to 12 digits at least (leading zeros fill it up).');
    return { start, step, padding };
  }
  if (kind === 'test_card') {
    const brand = unset(c.brand) ? 'visa' : c.brand;
    if (!CARD_BRANDS.includes(brand)) throw invalid('The card is a Visa, Mastercard, American Express or Discover test card.');
    const outcome = unset(c.outcome) ? 'success' : c.outcome;
    if (!CARD_OUTCOMES.includes(outcome)) throw invalid('The test card is one that pays or one that is declined.');
    if (!testCard(brand, outcome)) throw invalid('A card that is declined is published for Visa only (4000 0000 0000 0002). Choose Visa, or a card that pays.');
    return { brand, outcome };
  }
  // iban
  const country = unset(c.country) ? 'DE' : c.country;
  if (!IBAN_COUNTRY_CODES.includes(country)) throw invalid(`The bank account is in ${list(IBAN_COUNTRIES.map((x) => x.label))}.`);
  return { country };
}

const LETTERS = 'abcdefghjkmnpqrstuvwxyz';           // no i, l, o: they read as digits (as generatedValues.js)
const LETTERS_DIGITS = `${LETTERS}23456789`;
function shortId(length, bytes = randomBytes(length)) {
  let out = LETTERS[bytes[0] % LETTERS.length];
  for (let i = 1; i < length; i++) out += LETTERS_DIGITS[bytes[i] % LETTERS_DIGITS.length];
  return out;
}

/** The one id of a run (UNIQUE_TEXT, and the part of a new email address that changes). */
export const newRunId = () => shortId(8);

/** A counter's number as it is written: at least `padding` digits, the sign before them. */
export function counterText(value, padding = 0) {
  const s = String(value);
  const negative = s.startsWith('-');
  const digits = negative ? s.slice(1) : s;
  return `${negative ? '-' : ''}${digits.padStart(padding || 0, '0')}`;
}

/** A date placeholder's value: the run's moment, counted, moved by `then`, written. */
function dateValue(c, { timezone, now }) {
  const tz = validTimezone(c.timezone) ? c.timezone.trim() : validTimezone(timezone) ? timezone.trim() : DEFAULT_TIMEZONE;
  const amount = c.offset?.amount ?? 0, unit = c.offset?.unit ?? 'day';
  let at;
  if (unit === 'minute' || unit === 'hour') {
    at = momentIn(tz, new Date(now.getTime() + amount * (unit === 'minute' ? 60000 : 3600000)));
  } else {
    const here = momentIn(tz, now);
    at = { ...here, ...addToDay(here, amount, unit) };
  }
  at = applyThen(at, c.then);
  // Stored before languages and times existed: the date tokens only, as it was written then.
  const dateOnly = !Object.prototype.hasOwnProperty.call(c, 'language');
  return formatDate(at, c.format, { language: c.language || 'en', timezone: tz, dateOnly });
}

/**
 * The value one placeholder makes (a text). `config` is a cleaned one (cleanConfig).
 *   timezone  the run's own zone (runTimezone); the placeholder's own wins; New York without either
 *   now, id   fixed in tests; `id` is the run's one id (UNIQUE_TEXT), which a new email address uses
 *   random    (min, max) → a whole number from min to max - 1, fixed in tests
 *   counter   the number a counter takes for this run (services/runVariables.js takes it); its start
 *             without one
 * A template is filled by the caller, which knows the other values (fillTemplate); alone, it is its text.
 */
export function makeValue(kind, config, { timezone = null, now = new Date(), id = null, random = randomInt, counter = null } = {}) {
  const c = config || {};
  if (kind === 'date') return dateValue(c, { timezone, now });
  if (kind === 'random_number') {
    // Both ends included. At most 2·10^14 + 1 numbers, within what randomInt takes at once (2^48).
    return String(c.min + random(0, c.max - c.min + 1));
  }
  if (kind === 'random_letters') return Array.from({ length: c.length }, () => LETTERS[random(0, LETTERS.length)]).join('');
  if (kind === 'unique_text') return shortId(c.length);
  if (kind === 'unique_email') {
    const runId = id || shortId(8);
    const m = c.base ? BASE.exec(c.base) : null;
    return m ? `${m[1]}+${runId}@${m[2]}` : `test.${runId}@example.com`;
  }
  if (kind === 'timestamp') return String(c.unit === 'milliseconds' ? now.getTime() : Math.floor(now.getTime() / 1000));
  if (PEOPLE_KINDS.includes(kind)) return makePersonValue(kind, c.country, random);
  if (kind === 'uuid') return randomUUID();
  if (kind === 'amount') {
    const [lo, hi] = amountRange(c.min, c.max, c.decimals ?? 2);
    const value = (lo + random(0, hi - lo + 1)) / 10 ** (c.decimals ?? 2);
    const options = { minimumFractionDigits: c.decimals ?? 2, maximumFractionDigits: c.decimals ?? 2, useGrouping: c.grouping !== false };
    if (c.currency) Object.assign(options, { style: 'currency', currency: c.currency });
    return new Intl.NumberFormat(NUMBER_LOCALE[c.language] || 'en-US', options).format(value);
  }
  if (kind === 'text') return makeText(c, random);
  if (kind === 'password') return makePassword(c, random);
  if (kind === 'one_of') return String(c.values?.[random(0, c.values.length)] ?? '');
  if (kind === 'template') return String(c.text ?? '');
  if (kind === 'counter') return counterText(counter ?? c.start ?? 1, c.padding);
  if (kind === 'test_card') return testCard(c.brand, c.outcome) ?? '';
  if (kind === 'iban') return makeIban(c.country, random);
  return '';
}
