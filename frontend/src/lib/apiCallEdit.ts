// What the "Call an API" editor (components/ApiCallEditor.tsx) makes of what a person does, apart
// from the screen: the body as it is shown and saved, the rule a field of the last answer becomes
// when a person points at it, and the ways a rule can compare in its list.

export interface PointedField { path: string; value: string; kind: string; count?: number }
export interface PointedRule { field: string; op: string; value?: string; path?: string }

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The body as the editor shows it: a text as it is, an object as JSON. */
export function bodyText(body: unknown): string {
  return typeof body === 'string' ? body : body == null ? '' : JSON.stringify(body, null, 2);
}

/**
 * The body as the editor saves it. One stored as an object stays an object while the text still
 * reads as one: the run fills in its values one by one, so a quote in a value cannot break it, and
 * form fields stay fields. Form fields (`form`, sentAsForm) are saved as an object as soon as the
 * text reads as one, for the same reason. Any other body is saved as the text that was written, as always.
 */
export function bodyToSave(stored: unknown, text: string, hasBody: boolean, form = false): unknown {
  if (!hasBody || !text.trim()) return null;
  if (isObject(stored) || form) {
    try { const now = JSON.parse(text); if (isObject(now)) return now; } catch { /* saved as written */ }
  }
  return text;
}

// A value that is a variable without quotes ({{QTY}}) is not JSON until the run puts it in.
const FILLED = /\{\{\s*[A-Za-z_][A-Za-z0-9_]*\s*\}\}/g;

// ── Form fields (`bodyAs: 'form'`, runner apiCallSpec.js) ────────────────────
// The step's own header decides, as it does for a step from code (backend codeImport/format.js
// sentAsForm): Content-Type application/x-www-form-urlencoded and a body written { "name": "value" }.
const FORM_TYPE = /^\s*application\/x-www-form-urlencoded/i;
type Headers = [string, string][] | Record<string, string>;
/** Does a header of the step say that its body is a form? */
export function saysForm(headers: Headers): boolean {
  const list = Array.isArray(headers) ? headers : Object.entries(headers || {});
  return list.some(([k, v]) => String(k).trim().toLowerCase() === 'content-type' && FORM_TYPE.test(String(v ?? '')));
}
const startsAsJson = (t: string) => /^\s*[{[]/.test(t);
/**
 * Does the step go out with its body as form fields? Decided only in a save in which the person
 * changed the headers or the body (`changed`): otherwise the step keeps what it has (`stored`, its
 * `bodyAs`), so a step of today goes out byte for byte as before.
 */
export function sentAsForm({ stored, headers, text, hasBody, changed }: { stored: unknown; headers: Headers; text: string; hasBody: boolean; changed: boolean }): boolean {
  if (!changed) return stored === 'form';
  return hasBody && saysForm(headers) && startsAsJson(text) && bodyProblem(text, true, true) === null;
}
/**
 * Must the body, as written, be form fields? When the step goes out as a form, or when the header
 * says form and the person writes the body as JSON (turning it into fields). A text such as
 * `a=1&b=2` under that header stays a text and goes out as it always did.
 */
export function mustBeFields({ stored, headers, text, hasBody, changed }: { stored: unknown; headers: Headers; text: string; hasBody: boolean; changed: boolean }): boolean {
  return changed ? hasBody && saysForm(headers) && startsAsJson(text) : stored === 'form';
}
const FILLED_ONE = /\{\{\s*[A-Za-z_][A-Za-z0-9_]*\s*\}\}/;
/**
 * The line under a body written as form text (`email={{EMAIL}}&password=x`) under the form header,
 * when it holds a value filled in by the run: such a value may hold + or & and break the text. null otherwise.
 */
export function formTextHint(headers: Headers, text: string, hasBody: boolean): string | null {
  const t = text.trim();
  if (!hasBody || !t || startsAsJson(t) || !saysForm(headers) || !/^[^=&\s]+=/.test(t)) return null;
  const pairs = t.split('&').map(p => { const at = p.indexOf('='); return at < 0 ? [p, ''] : [p.slice(0, at), p.slice(at + 1)]; });
  const hit = pairs.find(([, v]) => FILLED_ONE.test(v)) ?? pairs.find(([k]) => FILLED_ONE.test(k));
  if (!hit) return null;
  const name = (FILLED_ONE.exec(hit[1]) ?? FILLED_ONE.exec(hit[0]))![0];
  return `A value filled in from ${name} may hold + or &, which breaks this text. Write the fields as { ${JSON.stringify(hit[0])}: ${JSON.stringify(hit[1])} } and each one is sent safely.`;
}
/**
 * What is wrong with the body as written, or null. A text that starts as JSON must be JSON; form
 * fields (`bodyAs: 'form'`, a step from code) are an object of texts and numbers, or the run
 * cannot read them (runner apiCallSpec.js formBody), so `a=1&b=2` is refused here, not on every run.
 */
export function bodyProblem(text: string, hasBody: boolean, form = false): string | null {
  const t = text.trim();
  if (!hasBody || !t || (!form && !(t.startsWith('{') || t.startsWith('[')))) return null;
  const formWords = 'Form fields are written as { "name": "value" }, each a text or a number.';
  let v: unknown;
  try { v = JSON.parse(t.replace(FILLED, '0')); } catch (e: any) { return form ? formWords : `This reads as JSON but is not valid: ${String(e.message).replace(/^JSON\.parse: /, '')}`; }
  return form && !(isObject(v) && Object.values(v).every(x => ['string', 'number', 'boolean'].includes(typeof x))) ? formWords : null;
}

/** The rule a field of the last answer becomes: what that answer shows of it. */
export function ruleForField(leaf: PointedField): PointedRule {
  if (leaf.kind === 'list') return { field: 'responseBody', path: leaf.path, op: 'lengthEquals', value: String(leaf.count ?? 0) };
  // "Is there" means there and not null: on a field that holds nothing it would fail on this very answer.
  if (leaf.kind === 'null') return { field: 'responseBody', path: leaf.path, op: 'typeIs', value: 'null' };
  if (leaf.kind === 'blanked') return { field: 'responseBody', path: leaf.path, op: 'exists' };
  return { field: 'responseBody', path: leaf.path, op: 'equals', value: leaf.value };
}

/** The ways a rule can compare: those of what it is about, and its own when they lack it (a rule that came from code). */
export function opsFor(ops: string[], op: string | undefined): string[] {
  return !op || ops.includes(op) ? ops : [...ops, op];
}
