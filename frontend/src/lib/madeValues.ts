// The run page's "Made new for this run": which values a run made up for itself ({{UNIQUE_EMAIL}},
// {{RANDOM_NUMBER_1_TO_28}}, {{TODAY_MINUS_18_YEARS}}), said under each step that used one, so a
// failure can be repeated with the same data. The server decides what may be shown (backend
// lib/generatedValues.js madeForReader, kept on the run as `made`); this only picks the lines of
// one step and words them. A hidden value is never here: only its name and why.

/** As GET /runs/:id gives it: { shown: { NAME: value }, hidden: { NAME: why } }; null on older runs. */
export interface MadeValues { shown?: Record<string, string> | null; hidden?: Record<string, string> | null }

/** A step of a run as the page has it (its own text, before the run's values were put in). */
export interface MadeStep {
  value?: string | null; url?: string | null; code?: unknown;
  locator_value_1?: string | null; locator_value_2?: string | null; locator_value_3?: string | null; locator_value_4?: string | null;
  locator_value_5?: string | null; locator_value_6?: string | null; locator_value_7?: string | null;
}

/** One line: a value that is shown, or the name of one that is not and why. */
export type MadeLine = { name: string; value: string; why?: undefined } | { name: string; value?: undefined; why: string };

const NAME_IN = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;
// UNIQUE_TEXT and UNIQUE_EMAIL are made from one id: k3x9p2ab and test.k3x9p2ab@example.com.
const ONE_ID: Record<string, string> = { UNIQUE_TEXT: 'UNIQUE_EMAIL', UNIQUE_EMAIL: 'UNIQUE_TEXT' };
// What the run did with it, after "It" (and after "which" for the other of one id).
// `maybePassword`: a guess, said as one. The field confirms or repeats something (a password is typed
// twice, and so is an email) and nothing says what kind of field it is.
const DONE: Record<string, string> = {
  password: 'went into a password field',
  maybePassword: 'went into a field that may be a password field',
  browser: 'went into a cookie or a stored value',
  browserCheck: 'is compared with a cookie or a stored value',
  sent: 'is sent to a server as a password or a sign-in',
};

/** Why a made value is not shown, as the sentence after "NAME was made new for this run." */
export function hiddenWords(name: string, made: MadeValues | null | undefined): string {
  const hidden = made?.hidden || {};
  const why = hidden[name];
  if (why === 'base') return 'It is made from UNIQUE_EMAIL_BASE, which is a secret, so it is not shown.';
  if (why === 'same' && ONE_ID[name]) {
    const other = ONE_ID[name], done = DONE[hidden[other]];
    return done ? `It holds the same letters as ${other}, which ${done}, so it is not shown.` : `It holds the same letters as ${other}, so it is not shown.`;
  }
  return DONE[why] ? `It ${DONE[why]}, so it is not shown.` : 'It is not shown.';
}

const own = (o: Record<string, string> | null | undefined, k: string) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);

/** The lines under one step: each made-up name the step's own text uses, in the order it uses them. */
export function madeLines(step: MadeStep, made: MadeValues | null | undefined): MadeLine[] {
  if (!made || typeof made !== 'object') return [];
  const texts = [step.value, step.url, step.locator_value_1, step.locator_value_2, step.locator_value_3, step.locator_value_4, step.locator_value_5, step.locator_value_6, step.locator_value_7,
    step.code && typeof step.code === 'object' ? JSON.stringify(step.code) : null];
  const out: MadeLine[] = [];
  for (const text of texts) {
    if (typeof text !== 'string' || !text.includes('{{')) continue;
    for (const m of text.matchAll(NAME_IN)) {
      const name = m[1];
      if (out.some(l => l.name === name)) continue;
      // Hidden wins: a name the server hid is never shown, whatever else the answer holds.
      if (own(made.hidden, name)) out.push({ name, why: hiddenWords(name, made) });
      else if (own(made.shown, name) && typeof made.shown![name] === 'string') out.push({ name, value: made.shown![name] });
    }
  }
  return out;
}
