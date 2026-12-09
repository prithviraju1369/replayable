// Dynamic placeholders: values a run works out for itself ({{CHECK_IN}} = today + 1 day, written like Mon, Dec 8).
// Pure words and checks for the page (pages/DynamicPlaceholders.tsx); the server is the truth for what a name may be
// and for every example, this file only says it in plain words and stops the plain slips before the request.

export type PersonKind = 'first_name' | 'last_name' | 'full_name' | 'phone' | 'street_address' | 'city' | 'postcode'
  | 'username' | 'company' | 'job_title' | 'website' | 'state' | 'country_name';
export type PlaceholderKind = 'date' | 'random_number' | 'random_letters' | 'unique_email' | 'unique_text' | 'timestamp' | 'uuid' | 'amount' | 'text' | 'password' | 'one_of' | 'template' | 'counter' | 'test_card' | 'iban' | PersonKind;
export type DateUnit = 'minute' | 'hour' | 'day' | 'working_day' | 'week' | 'month' | 'year';
export type DateThen = '' | 'next_monday' | 'next_tuesday' | 'next_wednesday' | 'next_thursday' | 'next_friday' | 'next_saturday' | 'next_sunday'
  | 'start_of_month' | 'end_of_month' | 'start_of_next_month' | 'skip_weekend'
  | 'start_of_day' | 'round_up_5m' | 'round_up_15m' | 'round_up_30m' | 'round_up_hour';
export interface CodeLabel { code: string; label: string }

export interface Placeholder { id: string; name: string; kind: PlaceholderKind; config: any; description?: string | null; example?: string; createdAt?: string; updatedAt?: string }
export interface BuiltIn { name: string; label: string; example: string; hint?: string }
export interface DatePreset { format: string; label: string; example: string }
/** What the server lists besides the placeholders: the languages and countries a form offers. */
export interface KindInfo { kind: string; group: string; label: string }
export interface Choices { languages?: CodeLabel[]; countries?: CodeLabel[]; currencies?: CodeLabel[]; kinds?: KindInfo[] }

// Until the server answers with its own lists, the same codes built in.
export const LANGUAGES: CodeLabel[] = [
  { code: 'en', label: 'English' }, { code: 'de', label: 'German' }, { code: 'fr', label: 'French' }, { code: 'es', label: 'Spanish' },
  { code: 'it', label: 'Italian' }, { code: 'nl', label: 'Dutch' }, { code: 'pt', label: 'Portuguese' }, { code: 'ja', label: 'Japanese' },
];
export const COUNTRIES: CodeLabel[] = [
  { code: 'US', label: 'United States' }, { code: 'GB', label: 'United Kingdom' }, { code: 'IN', label: 'India' }, { code: 'DE', label: 'Germany' },
  { code: 'FR', label: 'France' }, { code: 'CA', label: 'Canada' }, { code: 'AU', label: 'Australia' },
];
export const CURRENCIES: CodeLabel[] = [
  { code: 'USD', label: 'US dollar' }, { code: 'EUR', label: 'Euro' }, { code: 'GBP', label: 'British pound' }, { code: 'INR', label: 'Indian rupee' },
  { code: 'JPY', label: 'Japanese yen' }, { code: 'CAD', label: 'Canadian dollar' }, { code: 'AUD', label: 'Australian dollar' },
];
export const IBAN_COUNTRIES: CodeLabel[] = [
  { code: 'DE', label: 'Germany' }, { code: 'GB', label: 'United Kingdom' }, { code: 'FR', label: 'France' },
  { code: 'NL', label: 'Netherlands' }, { code: 'ES', label: 'Spain' }, { code: 'IT', label: 'Italy' },
];
export const INDIA_ENGLISH: CodeLabel = { code: 'en-IN', label: 'English (India): 1,23,456' };
export const currenciesOf = (c?: Choices): CodeLabel[] => (c?.currencies?.length ? c.currencies : CURRENCIES);
/** The languages a number can be written in: the date languages, plus Indian grouping. */
export const numberLanguagesOf = (c?: Choices): CodeLabel[] => { const l = languagesOf(c); return l.some(x => x.code === INDIA_ENGLISH.code) ? l : [...l, INDIA_ENGLISH]; };
export const BRANDS: CodeLabel[] = [{ code: 'visa', label: 'Visa' }, { code: 'mastercard', label: 'Mastercard' }, { code: 'amex', label: 'American Express' }, { code: 'discover', label: 'Discover' }];
export const OUTCOMES: { value: string; label: string; words: string }[] = [
  { value: 'success', label: 'Payment works', words: 'that works' }, { value: 'declined', label: 'Payment is declined', words: 'that is declined' },
];
export const TEXT_STYLES: { value: string; label: string; words: string }[] = [
  { value: 'sentence', label: 'Plain words', words: '' },
  { value: 'letters', label: 'Letters', words: 'made of letters only' },
  { value: 'letters_digits', label: 'Letters and digits', words: 'made of letters and digits' },
  { value: 'with_symbols', label: `With symbols (! @ # < > ' ")`, words: 'with symbols' },
  { value: 'unicode', label: 'Letters from other languages (é, ü, 中文)', words: 'with letters from other languages' },
  { value: 'emoji', label: 'Emoji', words: 'with emoji' },
  { value: 'spaces_around', label: 'With a space before and after', words: 'with a space before and after' },
];
export const DEFAULT_LANGUAGE = 'en';
export const DEFAULT_COUNTRY = 'US';
export const languagesOf = (c?: Choices): CodeLabel[] => (c?.languages?.length ? c.languages : LANGUAGES);
export const countriesOf = (c?: Choices): CodeLabel[] => (c?.countries?.length ? c.countries : COUNTRIES);
const the = (place: string) => (/^United /.test(place) ? 'the ' : '') + place;
const labelOf = (list: CodeLabel[], code: string) => list.find(x => x.code === code)?.label || code;

export const PERSON_KINDS: PersonKind[] = ['first_name', 'last_name', 'full_name', 'phone', 'street_address', 'city', 'postcode', 'username', 'company', 'job_title', 'website', 'state', 'country_name'];
export const isPersonKind = (k: string): k is PersonKind => (PERSON_KINDS as string[]).includes(k);

export const GROUPS: { id: string; label: string }[] = [
  { id: 'dates', label: 'Dates and times' }, { id: 'people', label: 'Made-up people and companies' }, { id: 'text', label: 'Text' },
  { id: 'values', label: 'Numbers and choices' }, { id: 'payments', label: 'Payments (test only)' },
];
export const KINDS: { value: PlaceholderKind; label: string; group: string }[] = [
  { value: 'date', label: 'Date', group: 'dates' },
  { value: 'first_name', label: 'A first name', group: 'people' },
  { value: 'last_name', label: 'A last name', group: 'people' },
  { value: 'full_name', label: 'A full name', group: 'people' },
  { value: 'username', label: 'A user name', group: 'people' },
  { value: 'phone', label: 'A phone number', group: 'people' },
  { value: 'street_address', label: 'A street address', group: 'people' },
  { value: 'city', label: 'A city', group: 'people' },
  { value: 'state', label: 'A state or region', group: 'people' },
  { value: 'postcode', label: 'A postcode', group: 'people' },
  { value: 'country_name', label: 'A country name', group: 'people' },
  { value: 'company', label: 'A company name', group: 'people' },
  { value: 'job_title', label: 'A job title', group: 'people' },
  { value: 'website', label: 'A website address (example addresses only)', group: 'people' },
  { value: 'unique_email', label: 'New email address', group: 'people' },
  { value: 'text', label: 'A text', group: 'text' },
  { value: 'template', label: 'Text built from other values', group: 'text' },
  { value: 'password', label: 'A password', group: 'text' },
  { value: 'random_letters', label: 'Random letters', group: 'text' },
  { value: 'unique_text', label: 'New short text', group: 'text' },
  { value: 'uuid', label: 'An ID (long, unique)', group: 'text' },
  { value: 'amount', label: 'An amount of money or a number', group: 'values' },
  { value: 'random_number', label: 'Random number', group: 'values' },
  { value: 'counter', label: 'A number that goes up every run', group: 'values' },
  { value: 'one_of', label: 'One of a list', group: 'values' },
  { value: 'timestamp', label: 'Time of the run', group: 'values' },
  { value: 'test_card', label: 'A payment test card number', group: 'payments' },
  { value: 'iban', label: 'A bank account number (IBAN)', group: 'payments' },
];
/** The kinds, grouped in the order the list shows them. The server's own list (labels and groups) wins once it answers; a kind this form cannot fill in is left out. */
export function kindGroups(c?: Choices): { label: string; kinds: { value: PlaceholderKind; label: string }[] }[] {
  const known = new Map(KINDS.map(k => [k.value as string, k]));
  const fromServer = (c?.kinds || []).filter(k => known.has(k.kind));
  const list = fromServer.length ? fromServer.map(k => ({ value: k.kind as PlaceholderKind, label: k.label || known.get(k.kind)!.label, group: GROUPS.some(g => g.id === k.group) ? k.group : known.get(k.kind)!.group }))
    : KINDS;
  return GROUPS.map(g => ({ label: g.label, kinds: list.filter(k => k.group === g.id).map(k => ({ value: k.value, label: k.label })) })).filter(g => g.kinds.length);
}
export const THEN: { value: DateThen; label: string; words: string }[] = [
  { value: '', label: 'Nothing more', words: '' },
  { value: 'next_monday', label: 'The next Monday', words: 'the next Monday' },
  { value: 'next_tuesday', label: 'The next Tuesday', words: 'the next Tuesday' },
  { value: 'next_wednesday', label: 'The next Wednesday', words: 'the next Wednesday' },
  { value: 'next_thursday', label: 'The next Thursday', words: 'the next Thursday' },
  { value: 'next_friday', label: 'The next Friday', words: 'the next Friday' },
  { value: 'next_saturday', label: 'The next Saturday', words: 'the next Saturday' },
  { value: 'next_sunday', label: 'The next Sunday', words: 'the next Sunday' },
  { value: 'start_of_month', label: 'The first day of its month', words: 'the first day of its month' },
  { value: 'end_of_month', label: 'The last day of its month', words: 'the last day of its month' },
  { value: 'start_of_next_month', label: 'The first day of the next month', words: 'the first day of the next month' },
  { value: 'skip_weekend', label: 'Monday, if it falls on a weekend', words: 'Monday, if it falls on a weekend' },
  { value: 'start_of_day', label: 'The start of the day', words: 'the start of the day' },
  { value: 'round_up_5m', label: 'Up to the next 5 minutes', words: 'up to the next 5 minutes' },
  { value: 'round_up_15m', label: 'Up to the next 15 minutes', words: 'up to the next 15 minutes' },
  { value: 'round_up_30m', label: 'Up to the next 30 minutes', words: 'up to the next 30 minutes' },
  { value: 'round_up_hour', label: 'Up to the next full hour', words: 'up to the next full hour' },
];
export const UNITS: { value: DateUnit; one: string; many: string; option?: string }[] = [
  { value: 'minute', one: 'minute', many: 'minutes' },
  { value: 'hour', one: 'hour', many: 'hours' },
  { value: 'day', one: 'day', many: 'days' },
  { value: 'working_day', one: 'working day', many: 'working days', option: 'working days (Monday to Friday)' },
  { value: 'week', one: 'week', many: 'weeks' },
  { value: 'month', one: 'month', many: 'months' },
  { value: 'year', one: 'year', many: 'years' },
];
/** The key under "My own pattern": what each part of a pattern becomes. */
export const PATTERN_KEY: { part: string; example: string }[] = [
  { part: 'YYYY', example: '2026' }, { part: 'MMM', example: 'Dec' }, { part: 'MMMM', example: 'December' }, { part: 'D', example: '7' },
  { part: 'DD', example: '07' }, { part: 'ddd', example: 'Mon' }, { part: 'dddd', example: 'Monday' }, { part: 'Do', example: '7th' },
  { part: 'H', example: '15 (24-hour)' }, { part: 'HH', example: '15 (24-hour)' }, { part: 'h', example: '3 (12-hour)' }, { part: 'hh', example: '03 (12-hour)' },
  { part: 'mm', example: '05 (minutes)' }, { part: 'ss', example: '09 (seconds)' }, { part: 'A', example: 'PM' },
  { part: 'Z', example: '+05:30 (time zone)' }, { part: 'W', example: '50 (week number)' }, { part: 'Q', example: '4 (quarter)' },
  { part: 'X', example: '1796000000 (seconds since 1970)' }, { part: 'x', example: '1796000000000 (milliseconds)' },
  { part: '[text]', example: 'kept as written' },
];
// The server's limits (backend/src/lib/placeholderFormat.js): a name of 2 to 64 characters, letters 1 to 64,
// a short text 4 to 64, a date at most 200 years from the run in any unit.
export const NAME_MAX = 64;
export const LETTERS_MAX = 64;
export const AMOUNT_MOST: Record<string, number> = { minute: 105192000, hour: 1753200, day: 73050, working_day: 52170, week: 10436, month: 2400, year: 200 };

export const bracedName = (name: string): string => `{{${String(name || 'NAME').trim() || 'NAME'}}}`;
/** A name as it is typed: "check in" becomes CHECK_IN while the person types. */
export const typedName = (raw: string): string => String(raw ?? '').toUpperCase().replace(/[\s-]+/g, '_');

const plural = (n: number, one: string, many: string) => (Math.abs(n) === 1 ? one : many);
const unitWord = (u: string, n: number) => { const x = UNITS.find(v => v.value === u); return x ? plural(n, x.one, x.many) : u; };

/** "Today", "Today + 1 day", "Today - 2 weeks" */
export function offsetWords(offset: { amount: number; unit: string } | null | undefined): string {
  const amount = Number(offset?.amount) || 0;
  if (!amount) return 'Today';
  return `Today ${amount > 0 ? '+' : '-'} ${Math.abs(amount)} ${unitWord(offset!.unit, amount)}`;
}

/** What a placeholder is, in words: "Today + 1 day, written like Mon, Dec 8". `presets` (from the server) name the way a date is written. */
export function describePlaceholder(p: Pick<Placeholder, 'kind' | 'config'>, presets: DatePreset[] = [], choices: Choices = {}): string {
  const c = p.config || {};
  if (isPersonKind(p.kind)) {
    const what = KINDS.find(k => k.value === p.kind)!.label.replace(/ \(.*\)$/, '');
    const place = labelOf(countriesOf(choices), c.country || DEFAULT_COUNTRY);
    return `${what} from ${the(place)}`;
  }
  switch (p.kind) {
    case 'date': {
      const preset = presets.find(x => x.format === c.format);
      const written = preset ? `written as ${preset.label.charAt(0).toLowerCase()}${preset.label.slice(1)}` : c.format ? `written with your pattern ${c.format}` : '';
      const zone = c.timezone ? `, in the time zone ${c.timezone}` : '';
      const then = THEN.find(x => x.value === (c.then || ''))?.words;
      const lang = c.language && c.language !== DEFAULT_LANGUAGE ? ` in ${labelOf(languagesOf(choices), c.language)}` : '';
      return `${offsetWords(c.offset)}${then ? `, then ${then}` : ''}${written ? `, ${written}` : ''}${lang}${zone}`;
    }
    case 'random_number': return `A random whole number from ${c.min} to ${c.max}`;
    case 'random_letters': return `${c.length} random ${plural(Number(c.length), 'letter', 'letters')}`;
    case 'unique_email': return c.base ? `A new email address that reaches ${c.base}` : 'A new email address, different in every run';
    case 'unique_text': return `A new text of ${c.length} letters and digits, different in every run`;
    case 'uuid': return 'An ID';
    case 'amount': {
      const d = Number(c.decimals) || 0;
      const lang = c.language && c.language !== DEFAULT_LANGUAGE ? `, written as in ${labelOf(numberLanguagesOf(choices), c.language).replace(/:.*$/, '')}` : '';
      return `${c.currency ? 'An amount' : 'A number'} from ${c.min} to ${c.max}${c.currency ? ` in ${c.currency}` : ''}, with ${d} ${plural(d, 'decimal', 'decimals')}${lang}${c.grouping === false ? ', without thousand separators' : ''}`;
    }
    case 'text': {
      const chars = c.mode === 'characters', n = Number(c.count);
      const style = TEXT_STYLES.find(x => x.value === (c.style || 'sentence'))?.words;
      return `A text of ${chars ? 'exactly ' : ''}${n} ${chars ? plural(n, 'character', 'characters') : plural(n, 'word', 'words')}${style ? ` ${style}` : ''}`;
    }
    case 'password': {
      const parts = [c.upper && 'capital letters', c.lower && 'small letters', c.digits && 'digits', c.symbols && 'symbols'].filter(Boolean) as string[];
      const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] || '';
      return `A password of ${c.length} characters${list ? ` with ${list}` : ''}`;
    }
    case 'one_of': {
      const v: string[] = Array.isArray(c.values) ? c.values : [];
      return `One of: ${v.slice(0, 6).join(', ')}${v.length > 6 ? ` and ${v.length - 6} more` : ''}`;
    }
    case 'template': return String(c.text || '');
    case 'counter': {
      const step = Number(c.step) || 1;
      return `A number that goes up by ${step} every run, from ${c.start}${Number(c.padding) > 0 ? `, written with at least ${c.padding} digits` : ''}`;
    }
    case 'test_card': {
      const brand = BRANDS.find(b => b.code === c.brand)?.label || 'Visa';
      return `${/^[AEIOU]/.test(brand) ? 'An' : 'A'} ${brand} test card ${OUTCOMES.find(o => o.value === (c.outcome || 'success'))!.words}`;
    }
    case 'iban': return `A bank account number (IBAN) from ${the(labelOf(IBAN_COUNTRIES, c.country || 'DE'))}`;
    case 'timestamp': return c.unit === 'milliseconds' ? 'The time of the run, in milliseconds' : 'The time of the run, in seconds';
    default: return '';
  }
}

// ── The form ─────────────────────────────────────────────────────────────────

export interface PlaceholderForm {
  name: string; kind: PlaceholderKind; description: string;
  amount: string; unit: DateUnit; format: string; ownPattern: boolean; pattern: string; timezone: string;
  min: string; max: string; length: string; base: string; stampUnit: 'seconds' | 'milliseconds';
  then: DateThen; language: string; country: string;
  numFrom: string; numTo: string; decimals: string; currency: string; numLanguage: string; thousands: boolean;
  textLength: string; textUnit: 'words' | 'characters'; textStyle: string;
  pwLength: string; pwUpper: boolean; pwLower: boolean; pwDigits: boolean; pwSymbols: boolean;
  oneOf: string; template: string; start: string; step: string; pad: string;
  brand: string; outcome: string; ibanCountry: string;
}
export const OWN = '__own__';

export function emptyForm(firstFormat = 'ddd, MMM D'): PlaceholderForm {
  return { name: '', kind: 'date', description: '', amount: '1', unit: 'day', format: firstFormat, ownPattern: false, pattern: '', timezone: '',
    min: '1', max: '28', length: '5', base: '', stampUnit: 'seconds', then: '', language: DEFAULT_LANGUAGE, country: DEFAULT_COUNTRY,
    numFrom: '1', numTo: '100', decimals: '2', currency: '', numLanguage: DEFAULT_LANGUAGE, thousands: true,
    textLength: '5', textUnit: 'words', textStyle: 'sentence',
    pwLength: '12', pwUpper: true, pwLower: true, pwDigits: true, pwSymbols: true,
    oneOf: '', template: '', start: '1', step: '1', pad: '0', brand: 'visa', outcome: 'success', ibanCountry: 'DE' };
}

export function formFrom(p: Placeholder, presets: DatePreset[] = []): PlaceholderForm {
  const c = p.config || {}, f = emptyForm(presets[0]?.format);
  const out: PlaceholderForm = { ...f, name: p.name, kind: p.kind, description: p.description || '' };
  if (p.kind === 'date') {
    const known = presets.some(x => x.format === c.format);
    Object.assign(out, { amount: String(c.offset?.amount ?? 0), unit: (c.offset?.unit || 'day') as DateUnit, timezone: c.timezone || '',
      then: (c.then || '') as DateThen, language: c.language || DEFAULT_LANGUAGE,
      format: known ? c.format : (presets[0]?.format || f.format), ownPattern: !known, pattern: known ? '' : String(c.format || '') });
  }
  if (p.kind === 'random_number') Object.assign(out, { min: String(c.min), max: String(c.max) });
  if (p.kind === 'random_letters' || p.kind === 'unique_text') out.length = String(c.length);
  if (p.kind === 'amount') Object.assign(out, { numFrom: String(c.min), numTo: String(c.max), decimals: String(c.decimals ?? 0), currency: c.currency || '', numLanguage: c.language || DEFAULT_LANGUAGE, thousands: c.grouping !== false });
  if (p.kind === 'text') Object.assign(out, { textLength: String(c.count), textUnit: c.mode === 'characters' ? 'characters' : 'words', textStyle: c.style || 'sentence' });
  if (p.kind === 'password') Object.assign(out, { pwLength: String(c.length), pwUpper: !!c.upper, pwLower: !!c.lower, pwDigits: !!c.digits, pwSymbols: !!c.symbols });
  if (p.kind === 'one_of') out.oneOf = (Array.isArray(c.values) ? c.values : []).join('\n');
  if (p.kind === 'template') out.template = String(c.text || '');
  if (p.kind === 'counter') Object.assign(out, { start: String(c.start), step: String(c.step), pad: String(c.padding ?? 0) });
  if (p.kind === 'test_card') Object.assign(out, { brand: c.brand || 'visa', outcome: c.outcome || 'success' });
  if (p.kind === 'iban') out.ibanCountry = c.country || 'DE';
  if (isPersonKind(p.kind)) out.country = c.country || DEFAULT_COUNTRY;
  if (p.kind === 'unique_email') out.base = c.base || '';
  if (p.kind === 'timestamp') out.stampUnit = c.unit === 'milliseconds' ? 'milliseconds' : 'seconds';
  return out;
}

/** The list a person typed, one value to a line; empty lines are dropped. */
export const oneOfValues = (raw: string): string[] => String(raw ?? '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
export const ONE_OF_MOST = 100;
export const TEXT_MOST: Record<string, number> = { words: 200, characters: 5000 };  // the server's (madeUpText.js)
const DECIMAL = /^-?\d+(\.\d+)?$/;
const WHOLE = /^-?\d+$/;
const whole = (s: string) => WHOLE.test(String(s).trim());

/** The config the server takes, from what the form holds. Call only on a form with no problems. */
export function configFrom(f: PlaceholderForm): any {
  switch (f.kind) {
    case 'date': return { offset: { amount: Number(f.amount.trim()), unit: f.unit }, format: f.ownPattern ? f.pattern.trim() : f.format, timezone: f.timezone.trim() || null,
      ...(f.then ? { then: f.then } : {}), ...(f.language && f.language !== DEFAULT_LANGUAGE ? { language: f.language } : {}) };
    case 'random_number': return { min: Number(f.min.trim()), max: Number(f.max.trim()) };
    case 'random_letters': return { length: Number(f.length.trim()) };
    case 'unique_text': return { length: Number(f.length.trim()) };
    case 'unique_email': return { base: f.base.trim() || null };
    case 'timestamp': return { unit: f.stampUnit };
    case 'uuid': return {};
    case 'amount': return { min: Number(f.numFrom.trim()), max: Number(f.numTo.trim()), decimals: Number(f.decimals.trim()), currency: f.currency || null, language: f.numLanguage || DEFAULT_LANGUAGE, grouping: f.thousands };
    case 'text': return { mode: f.textUnit, count: Number(f.textLength.trim()), style: f.textStyle };
    case 'password': return { length: Number(f.pwLength.trim()), upper: f.pwUpper, lower: f.pwLower, digits: f.pwDigits, symbols: f.pwSymbols };
    case 'one_of': return { values: oneOfValues(f.oneOf) };
    case 'template': return { text: f.template.trim() };
    case 'counter': return { start: Number(f.start.trim()), step: Number(f.step.trim()), padding: Number(f.pad.trim()) };
    case 'test_card': return { brand: f.brand, outcome: f.outcome };
    case 'iban': return { country: f.ibanCountry };
    default: return { country: f.country || DEFAULT_COUNTRY };
  }
}

export type FormProblems = Partial<Record<'name' | 'amount' | 'pattern' | 'timezone' | 'min' | 'max' | 'length' | 'base' | 'description' | 'numFrom' | 'numTo' | 'decimals' | 'textLength' | 'pwLength' | 'pwKinds' | 'outcome' | 'oneOf' | 'template' | 'start' | 'step' | 'pad', string>>;

/** What is wrong with the form, said where it is wrong. Empty when the request may go out. */
export function formProblems(f: PlaceholderForm): FormProblems {
  const p: FormProblems = {};
  const name = f.name.trim();
  if (!name) p.name = 'Type a name first.';
  else if (!/^[A-Z]/.test(name)) p.name = 'Start the name with a capital letter.';
  else if (!/^[A-Z][A-Z0-9_]*$/.test(name)) p.name = 'Use capital letters, digits and _ only, for example CHECK_IN.';
  else if (name.length > NAME_MAX) p.name = `Use at most ${NAME_MAX} characters.`;
  if (f.kind === 'date') {
    if (!whole(f.amount)) p.amount = 'Type a whole number, for example 1, 0 or -7.';
    else if (Math.abs(Number(f.amount)) > (AMOUNT_MOST[f.unit] ?? 73050)) p.amount = `Use a number between -${AMOUNT_MOST[f.unit] ?? 73050} and ${AMOUNT_MOST[f.unit] ?? 73050}.`;
    if (f.ownPattern && !f.pattern.trim()) p.pattern = 'Type a pattern, for example DD/MM/YYYY.';
    if (f.timezone.trim() && /\s/.test(f.timezone.trim())) p.timezone = 'A time zone is written like Europe/London, with no spaces.';
  }
  if (f.kind === 'random_number') {
    if (!whole(f.min)) p.min = 'Type a whole number.';
    if (!whole(f.max)) p.max = 'Type a whole number.';
    if (!p.min && !p.max && Number(f.min) > Number(f.max)) p.max = 'The last number must not be smaller than the first.';
  }
  if (f.kind === 'random_letters' || f.kind === 'unique_text') {
    const least = f.kind === 'unique_text' ? 4 : 1;
    if (!/^\d+$/.test(f.length.trim()) || Number(f.length) < least || Number(f.length) > LETTERS_MAX) p.length = `Type how many, from ${least} to ${LETTERS_MAX}.`;
  }
  if (f.kind === 'unique_email' && f.base.trim() && !/^[^\s@+]+@[^\s@]+\.[^\s@]+$/.test(f.base.trim())) p.base = 'Type an address like qa@yourcompany.com, or leave this empty.';
  if (f.kind === 'amount') {
    if (!DECIMAL.test(f.numFrom.trim())) p.numFrom = 'Type a number, for example 10 or 9.99.';
    if (!DECIMAL.test(f.numTo.trim())) p.numTo = 'Type a number, for example 500.';
    if (!p.numFrom && !p.numTo && Number(f.numFrom) > Number(f.numTo)) p.numTo = 'The last number must not be smaller than the first.';
    if (!/^[0-4]$/.test(f.decimals.trim())) p.decimals = 'Type how many decimals, from 0 to 4.';
  }
  if (f.kind === 'text') {
    const most = TEXT_MOST[f.textUnit] ?? 10000;
    if (!/^\d+$/.test(f.textLength.trim()) || Number(f.textLength) < 1 || Number(f.textLength) > most) p.textLength = `Type how many, from 1 to ${most}.`;
  }
  if (f.kind === 'password') {
    if (!/^\d+$/.test(f.pwLength.trim()) || Number(f.pwLength) < 8 || Number(f.pwLength) > 64) p.pwLength = 'Type how long, from 8 to 64.';
    if (!f.pwUpper && !f.pwLower && !f.pwDigits && !f.pwSymbols) p.pwKinds = 'Tick at least one kind of character.';
  }
  if (f.kind === 'one_of') {
    const n = oneOfValues(f.oneOf).length;
    if (n < 1) p.oneOf = 'Type at least one value, one on each line.';
    else if (n > ONE_OF_MOST) p.oneOf = `Use at most ${ONE_OF_MOST} values. This list has ${n}.`;
  }
  if (f.kind === 'template' && !f.template.trim()) p.template = 'Type the text, for example QA-{{UNIQUE_TEXT}}-{{TODAY}}.';
  if (f.kind === 'counter') {
    if (!/^\d+$/.test(f.start.trim())) p.start = 'Type a whole number, 0 or more.';
    if (!/^-?\d+$/.test(f.step.trim()) || Number(f.step) === 0) p.step = 'Type a whole number that is not 0, such as 1, or -1 to count down.';
    if (!/^\d+$/.test(f.pad.trim()) || Number(f.pad) > 12) p.pad = 'Type how many digits, from 0 to 12.';
  }
  // Payment providers publish a declined test number for Visa only (the server's testPayments.js).
  if (f.kind === 'test_card' && f.outcome === 'declined' && f.brand !== 'visa') p.outcome = 'A declined test number exists for Visa only. Choose Visa, or "Payment works".';
  return p;
}
export const formOk = (f: PlaceholderForm): boolean => Object.keys(formProblems(f)).length === 0;

/** The line under the form while it is incomplete: why "Save" cannot be pressed yet. */
export function firstProblem(f: PlaceholderForm): string | null { const v = Object.values(formProblems(f)); return v.length ? v[0]! : null; }

/** The same words for the endings a built-in date takes, and the three names with a number in them. */
export const ENDINGS_LINE = 'Any date name ends in _MDY (month first, 11/27/2026) or _DMY (day first, 27/11/2026): TODAY_MDY, TOMORROW_DMY. A number in a name works too: TODAY_PLUS_3_DAYS, RANDOM_NUMBER_1_TO_28, RANDOM_LETTERS_5.';
