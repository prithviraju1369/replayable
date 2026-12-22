// Values a run makes up for itself, so a test that signs up, places an order or books a
// date can run again without anyone editing its data. A step uses one like any variable
// ({{UNIQUE_EMAIL}}); it is made once per run, so every step of the run gets the same one.
// A variable of the same name on the environment, the dataset row or the test itself wins:
// a generated value only fills a name nothing else defines.
// Some names carry their limits: {{RANDOM_NUMBER_1_TO_28}}, {{RANDOM_LETTERS_5}},
// {{TODAY_MINUS_18_YEARS_AND_1_DAY}} (read by madeUpName, the same reading as the file of tests
// brought from code: codeImport/format.js).
import { randomBytes, randomInt } from 'node:crypto';
import { madeUpName, SECRET_FIELD } from './codeImport/format.js';
import { referencedNames, referencedInStep, rememberedByStep } from './variables.js';

// Day names, each also as NAME_MDY (11/27/2026) and NAME_DMY (27/11/2026).
const DAYS = { TODAY: 0, TOMORROW: 1, YESTERDAY: -1, IN_A_WEEK: 7, IN_A_MONTH: 30 };
const DAY_NAME = /^(TODAY|TOMORROW|YESTERDAY|IN_A_WEEK|IN_A_MONTH)(?:_(MDY|DMY))?$/;
const PLAIN = new Set(['UNIQUE_EMAIL', 'UNIQUE_TEXT', 'RANDOM_NUMBER', 'TIMESTAMP']);

// Whose day "today" is: the day where the browser that runs the test is. A browser Replayable starts
// (the cloud, the desktop app) is in the environment's BROWSER_TIMEZONE, New York without one; a
// person's own browser is in the person's own zone, which the recorder says when it asks for the run
// (`timezone` in the request). A recorder from before it said so cannot be asked: the hint says what
// such a run gets.
const TODAY_HINT = 'The day of the run, in the time zone of the browser that runs it. A run in your own browser needs an up-to-date recorder for that: an older one gets the day of the environment\'s time zone, or New York\'s.';
// What the dashboard offers under "Generated" (GET /api/variables/generated).
export const GENERATED_CATALOG = Object.freeze([
  { name: 'UNIQUE_EMAIL', label: 'A new email address', example: 'test.k3x9p2ab@example.com', hint: 'Different in every run. With a variable UNIQUE_EMAIL_BASE (for example qa@yourcompany.com) it becomes qa+k3x9p2ab@yourcompany.com, which reaches that mailbox.' },
  { name: 'UNIQUE_TEXT', label: 'A new short text', example: 'k3x9p2ab', hint: 'Eight letters and digits, different in every run: a user name, a project name.' },
  { name: 'RANDOM_NUMBER', label: 'A random number', example: '483920', hint: 'Six digits, different in every run.' },
  { name: 'TODAY', label: 'Today', example: '2026-11-27', date: true, hint: TODAY_HINT },
  { name: 'TOMORROW', label: 'Tomorrow', example: '2026-11-28', date: true },
  { name: 'YESTERDAY', label: 'Yesterday', example: '2026-11-26', date: true },
  { name: 'IN_A_WEEK', label: 'In a week', example: '2026-12-04', date: true },
  { name: 'IN_A_MONTH', label: 'In 30 days', example: '2026-12-27', date: true },
  { name: 'TIMESTAMP', label: 'The time of the run, in seconds', example: '1795867200', hint: 'Seconds since 1970: different in every run, and later runs are larger.' },
]);
export const DATE_FORMATS = Object.freeze([
  { suffix: '', label: 'Year first', example: '2026-11-27' },
  { suffix: '_MDY', label: 'Month first', example: '11/27/2026' },
  { suffix: '_DMY', label: 'Day first', example: '27/11/2026' },
]);

export function isGeneratedName(name) {
  const n = String(name || '');
  return PLAIN.has(n) || DAY_NAME.test(n) || madeUpName(n) != null;
}

// A name that looks meant as one with its limits in it and is not one (the file reader's
// MADE_UP_LOOK, codeImport/format.js: generatedValues.test.js holds the two to the same names):
// what is wrong with it, in the words of the run's refusal ("RANDOM_NUMBER_10_TO_1 (step 3) is
// written wrong: the first number must be the smaller."), or null.
const LOOKS_MADE_UP = /^(?:RANDOM_NUMBER_|RANDOM_LETTERS_|TODAY_(?:PLUS|MINUS)_)/;
const COUNTED_LOOSE = /^TODAY_(?:PLUS|MINUS)_(\d+)_(DAY|WEEK|MONTH|YEAR)S?(?:_AND_(\d+)_(DAY|WEEK|MONTH|YEAR)S?)?(?:_(?:MDY|DMY))?$/;
const UNIT_ORDER = ['DAY', 'WEEK', 'MONTH', 'YEAR'];
const UNIT_MOST = { DAY: '73050 days', WEEK: '10436 weeks', MONTH: '2400 months', YEAR: '200 years' };
const leadingZero = (...n) => n.some(x => x != null && /^0\d/.test(x));
export function madeUpProblem(name) {
  const n = String(name ?? '');
  if (n.length > 100 || !LOOKS_MADE_UP.test(n) || madeUpName(n)) return null;
  if (n.startsWith('RANDOM_NUMBER_')) {
    const m = /^RANDOM_NUMBER_(\d+)_TO_(\d+)$/.exec(n);
    if (!m) return 'it is written like RANDOM_NUMBER_1_TO_100: the first number, _TO_, then the second';
    if (leadingZero(m[1], m[2])) return 'a number is written without a 0 in front';
    if (m[1].length > 14 || m[2].length > 14) return 'a number has at most 14 digits';
    return 'the first number must be the smaller';
  }
  if (n.startsWith('RANDOM_LETTERS_')) {
    const m = /^RANDOM_LETTERS_(\d+)$/.exec(n);
    if (!m) return 'it is written like RANDOM_LETTERS_8: how many letters, from 1 to 64';
    if (leadingZero(m[1])) return 'a number is written without a 0 in front';
    return 'it takes 1 to 64 letters';
  }
  const m = COUNTED_LOOSE.exec(n);
  if (!m) return 'it is written like TODAY_PLUS_10_DAYS or TODAY_MINUS_18_YEARS_AND_1_DAY: PLUS or MINUS, a number, then DAYS, WEEKS, MONTHS or YEARS';
  if (leadingZero(m[1], m[3])) return 'a number is written without a 0 in front';
  if (Number(m[1]) === 0 || (m[3] != null && Number(m[3]) === 0)) return 'each number is 1 or more';
  if (m[4] && UNIT_ORDER.indexOf(m[4]) >= UNIT_ORDER.indexOf(m[2])) return 'the part after AND must be in smaller units, such as …_1_MONTH_AND_1_DAY';
  const over = [[m[1], m[2]], [m[3], m[4]]].find(([count, unit]) => unit && madeUpName(`TODAY_PLUS_${Number(count)}_${unit}`) == null);
  return over ? `it counts at most ${UNIT_MOST[over[1]]}` : 'it is written like TODAY_MINUS_18_YEARS_AND_1_DAY';
}

// ── What a run keeps of the values it made up (runs.made: the run page's "Made new for this run") ──
// A value is kept and shown unless the run used it as something private; then only its name is
// kept, with why ("hidden"), and its value is kept nowhere. Why, per name (the first that applies):
//   password      typed or set into a password field: input_type password, or a field whose
//                 selectors, or the code's locator, read as one (SECRET_FIELD, codeImport/format.js,
//                 or the word for it in another language: PASSWORD_WORDS).
//   maybePassword typed or set into a field that confirms or repeats something (#confirm, "Re-enter"),
//                 when nothing says what kind of field it is: a step from code or one added on the
//                 test page has no kind (input_type), a password is typed twice and so is an email,
//                 so more is hidden rather than less, and the page says that it is a guess. Where
//                 the recorder kept the kind (text, email), such a field is no password field and
//                 its value is shown. The weakest reason: any other one of the run takes its place.
//   browser       put into a cookie or the browser's storage
//   browserCheck  compared with what a cookie or the storage holds (also inside "either … or …")
//   sent          sent under a name that reads as a password or a sign-in: a key of an API step's
//                 body (as JSON, written as text, or as form fields key=…), a header (Authorization,
//                 Cookie, a token), a part of an address (?password=…), a network check's rule
//   base          UNIQUE_EMAIL made from a UNIQUE_EMAIL_BASE that is secret, or recorded
//   same          UNIQUE_TEXT and UNIQUE_EMAIL are one id: when one of them is hidden for what it
//                 was used for, the other is too
// A name hidden for one step is hidden for the whole run: the same text stands in the others.
const NAME_IN = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;
const namesIn = (text) => (typeof text === 'string' && text.includes('{{') ? [...text.matchAll(NAME_IN)].map(m => m[1]) : []);
const SIGN_IN = (key) => typeof key === 'string' && key.length <= 200 && (SECRET_FIELD.test(key) || /cookie|authori[sz]ation/i.test(key));
// The key just before a value in a text: "password": "…{{NAME}}", password=…{{NAME}}, ?token=…{{NAME}}.
const KEY_BEFORE = /([\w.$[\]-]{1,60})["']?\s{0,4}[:=]\s{0,4}["']?[^"'&,:=\s]*$/;
function sentInText(text, key, out) {
  if (typeof text !== 'string' || !text.includes('{{')) return;
  for (const m of text.matchAll(NAME_IN)) {
    const before = KEY_BEFORE.exec(text.slice(Math.max(0, m.index - 120), m.index));
    if (SIGN_IN(key) || (before && SIGN_IN(before[1]))) out.add(m[1]);
  }
}
function sentIn(node, key, out) {
  if (typeof node === 'string') { sentInText(node, key, out); return; }
  if (Array.isArray(node)) { for (const n of node) sentIn(n, key, out); return; }
  if (!node || typeof node !== 'object') return;
  // A rule about one named part ({ field: 'requestHeader', name: 'Authorization', value }, { path: '$.password' }):
  // what it holds is that part's.
  const about = ['name', 'headerName', 'header', 'path', 'key'].some(k => SIGN_IN(node[k]));
  for (const [k, v] of Object.entries(node)) sentIn(v, about ? 'password' : k, out);
}
// A password field named in another language. (format.js SECRET_FIELD decides what the import refuses:
// it stays as it is.) And a field that confirms or repeats a value (#confirm): only a guess, see above.
const PASSWORD_WORDS = /passwort|kennwort|contrase(?:ñ|n|ny)a|mot[\s_-]?de[\s_-]?passe|motdepasse|\bmdp\b|senha|palavra[\s_-]?passe|wachtwoord|wagwoord|l(?:ö|o)senord|passord|adgangskode|kodeord|salasana|jelsz(?:ó|o)|\bheslo\b|has(?:ł|l)o|parol(?:ă|a)\b|(?:ş|s)ifre|geslo|lozinka|лозинка|пароль|κωδικ|密码|密碼|パスワード|비밀번호|كلمة\s?(?:ال)?مرور|סיסמ|รหัสผ่าน|mật\s?khẩu|kata\s?sandi|kata\s?laluan|\bclave\b/iu;
const CONFIRM_WORDS = /confirm|retype|re-?enter|repeat/i;
const passwordWords = (t) => SECRET_FIELD.test(t) || PASSWORD_WORDS.test(t);
const FILLS = new Set(['fill', 'element']);
const LOCATOR_FIELDS = ['locator_value_1', 'locator_value_2', 'locator_value_3', 'locator_value_4', 'locator_value_5', 'locator_value_6', 'locator_value_7'];
// 'password': the field is one, by its kind or by its words. 'maybePassword': only a word for "type
// it again" says so, on a step that is filled and has no kind. null: neither.
function intoPasswordField(step) {
  const kind = String(step.input_type ?? step.inputType ?? '').trim().toLowerCase();
  if (kind === 'password') return 'password';
  const locator = step.code && typeof step.code === 'object' ? step.code.locator : null;
  const words = [...LOCATOR_FIELDS.map(f => step[f]).filter(t => typeof t === 'string' && t), ...(locator ? [JSON.stringify(locator)] : [])];
  if (words.some(passwordWords)) return 'password';
  if (!kind && FILLS.has(step.action_type ?? step.actionType) && words.some(t => CONFIRM_WORDS.test(t))) return 'maybePassword';
  return null;
}
const specOf = (value) => { try { const s = typeof value === 'string' ? JSON.parse(value) : value; return s && typeof s === 'object' && !Array.isArray(s) ? s : null; } catch { return null; } };
// `out`: name → why it is hidden; `guessed`: the names that went into what may be a password field.
function whyHidden(step, out, guessed) {
  if (!step || typeof step !== 'object') return;
  const type = step.action_type ?? step.actionType;
  const spec = specOf(step.value);
  if (type === 'assert-any') { for (const c of Array.isArray(spec?.checks) ? spec.checks : []) whyHidden(c, out, guessed); return; }
  const put = (names, why) => { for (const n of names) if (!out.has(n)) out.set(n, why); };
  const used = [...referencedInStep(step)];
  const into = type !== 'navigate' ? intoPasswordField(step) : null;
  if (into) {
    const typed = namesIn(typeof step.value === 'string' ? step.value : JSON.stringify(step.value ?? ''));
    if (into === 'password') put(typed, 'password'); else for (const n of typed) guessed.add(n);
  }
  if (type === 'browser' && (!spec || /cookie|storage/i.test(String(spec.do ?? '')))) put(used, 'browser');
  if (type === 'assert-browser' && spec?.what !== 'tabs' && spec?.what !== 'js') put(used, 'browserCheck');
  const sent = new Set();
  if (spec) sentIn(spec, null, sent);
  sentInText(step.url, null, sent);
  sentIn(step.extra_headers, null, sent);
  put(sent, 'sent');
}
const SECRET_SOURCES = new Set(['environment_secret', 'dataset_secret', 'recorded']);
const ONE_ID = ['UNIQUE_TEXT', 'UNIQUE_EMAIL'];
/**
 * What the run page may say of the values a run made up: { shown: { NAME: value }, hidden: { NAME: why } },
 * or null when it made none.
 *   actions    the run's steps, as it is sent out (those of the tests it uses included)
 *   generated  the made-up values the run really carries ({ NAME: value }: what the job is sent)
 *   sources    name → where a value of the run comes from (lib/browserRunSecrets.js layerSources)
 *   also       other names the run made values for: the workspace's dynamic placeholders
 */
export function madeForReader(actions, generated = {}, sources = {}, { also = [] } = {}) {
  const extra = new Set(also || []);
  const names = Object.keys(generated || {}).filter(n => isGeneratedName(n) || extra.has(n));
  if (!names.length) return null;
  const why = new Map(), guessed = new Set();
  for (const a of actions || []) whyHidden(a, why, guessed);
  // A guess never stands in the place of what the run surely did with the value.
  for (const n of guessed) if (!why.has(n)) why.set(n, 'maybePassword');
  const hidden = {};
  for (const n of names) if (why.has(n)) hidden[n] = why.get(n);
  if (names.includes('UNIQUE_EMAIL') && !hidden.UNIQUE_EMAIL && SECRET_SOURCES.has(sources?.UNIQUE_EMAIL_BASE)) hidden.UNIQUE_EMAIL = 'base';
  if (ONE_ID.every(n => names.includes(n))) {
    for (const [one, other] of [ONE_ID, [...ONE_ID].reverse()]) if (hidden[one] && hidden[one] !== 'base' && hidden[one] !== 'same' && !hidden[other]) hidden[other] = 'same';
  }
  const shown = {};
  for (const n of names) if (!hidden[n]) shown[n] = String(generated[n] ?? '');
  return { shown, hidden };
}

// The names a run makes values up for: the generated names the steps use that nothing above
// defines (`defined`: the run's variables, an object). A name with its limits in it that a step
// of the run REMEMBERS is never made up: the engine fills in the job's variables before the
// remembered values, so a made-up one would take the remembered one's place in a test that
// already runs. (The older names are made as they always were.)
export function namesToMake(actions, defined = {}) {
  const remembered = new Set((actions || []).flatMap(a => rememberedByStep(a)));
  return referencedNames(actions).filter(n => !Object.prototype.hasOwnProperty.call(defined || {}, n) && isGeneratedName(n) && !(remembered.has(n) && madeUpName(n)));
}

export const DEFAULT_TIMEZONE = 'America/New_York';   // the run's browser default (runner browserIdentity.js)
function validTimezone(tz) {
  if (typeof tz !== 'string' || !tz.trim()) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz.trim() }); return true; } catch { return false; }
}
/**
 * The time zone a run's days are counted in: the zone of the browser that runs it. `own`: what a
 * person's own browser said its zone is (a run in that browser; anything else than a zone's name
 * counts as not said); `environment`: the environment's BROWSER_TIMEZONE, which sets the zone of a
 * browser Replayable starts and changes nothing in a person's own. null: the default.
 */
export function runTimezone({ own = null, environment = null } = {}) {
  // What a request says is read as a zone's name and nothing longer (Europe/Berlin, Asia/Kolkata).
  if (typeof own === 'string' && own.length <= 64 && validTimezone(own)) return own.trim();
  return validTimezone(environment) ? environment.trim() : null;
}
// The calendar day in `timezone` at `now`, `offset` days on: { y, m, d }.
function dayIn(timezone, now, offset) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (t) => Number(parts.find(p => p.type === t).value);
  const day = new Date(Date.UTC(get('year'), get('month') - 1, get('day') + offset));
  return { y: day.getUTCFullYear(), m: day.getUTCMonth() + 1, d: day.getUTCDate() };
}
// The same day `months` on (on the calendar: that month's last day when it has no such day),
// then `days` on: 2028-02-29 less 18 years is 2010-02-28, 2026-01-31 plus a month 2026-02-28.
function dayCounted(timezone, now, months, days) {
  const { y, m, d } = dayIn(timezone, now, 0);
  const at = y * 12 + (m - 1) + months;
  const year = Math.floor(at / 12), month = at - year * 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = new Date(Date.UTC(year, month, Math.min(d, last) + days));
  return { y: day.getUTCFullYear(), m: day.getUTCMonth() + 1, d: day.getUTCDate() };
}
const two = (n) => String(n).padStart(2, '0');
const written = ({ y, m, d }, format) => (format === 'MDY' ? `${two(m)}/${two(d)}/${y}` : format === 'DMY' ? `${two(d)}/${two(m)}/${y}` : `${y}-${two(m)}-${two(d)}`);

const LETTERS = 'abcdefghjkmnpqrstuvwxyz';           // no i, l, o: they read as digits
const LETTERS_DIGITS = `${LETTERS}23456789`;
function shortId(bytes = randomBytes(8)) {
  let out = LETTERS[bytes[0] % LETTERS.length];
  for (let i = 1; i < 8; i++) out += LETTERS_DIGITS[bytes[i] % LETTERS_DIGITS.length];
  return out;
}
// "qa@yourcompany.com" + id → "qa+id@yourcompany.com"; anything that is not an address → null.
function plusAddress(base, id) {
  const m = String(base || '').trim().match(/^([^@\s+]+)(?:\+[^@\s]*)?@([^@\s]+\.[^@\s]+)$/);
  return m ? `${m[1]}+${id}@${m[2]}` : null;
}

// The generated values for `names` (others are ignored): { NAME: value }.
//   timezone   the run's BROWSER_TIMEZONE; the browser's default when absent or not valid
//   emailBase  the run's UNIQUE_EMAIL_BASE, when it defines one
//   now, id    fixed in tests
//   random     (min, max) → a whole number from min to max - 1 (crypto's randomInt), fixed in tests
export function generateValues(names, { timezone = null, emailBase = null, now = new Date(), id = null, random = randomInt } = {}) {
  const out = {};
  const wanted = [...new Set(names || [])].filter(isGeneratedName);
  if (!wanted.length) return out;
  const tz = validTimezone(timezone) ? timezone.trim() : DEFAULT_TIMEZONE;
  // One id for the whole run: the email and the text of a run belong together.
  const runId = id || shortId();
  for (const name of wanted) {
    if (name === 'UNIQUE_TEXT') out[name] = runId;
    else if (name === 'UNIQUE_EMAIL') out[name] = plusAddress(emailBase, runId) || `test.${runId}@example.com`;
    else if (name === 'RANDOM_NUMBER') out[name] = String(randomInt(100000, 1000000));
    else if (name === 'TIMESTAMP') out[name] = String(Math.floor(now.getTime() / 1000));
    else if (DAY_NAME.test(name)) {
      const [, base, format] = name.match(DAY_NAME);
      out[name] = written(dayIn(tz, now, DAYS[base]), format);
    } else {
      const made = madeUpName(name);
      // Both ends included: randomInt leaves out the upper one.
      if (made.kind === 'number') out[name] = String(random(made.from, made.to + 1));
      else if (made.kind === 'letters') out[name] = Array.from({ length: made.count }, () => LETTERS[random(0, LETTERS.length)]).join('');
      else out[name] = written(dayCounted(tz, now, made.months, made.days), made.format);
    }
  }
  return out;
}
