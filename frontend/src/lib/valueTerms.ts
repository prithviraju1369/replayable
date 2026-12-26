// Values the test remembered, set against each other by pointing, never by typing {{NAME}}:
//   - "Compare it with another value" (a step's menu, and the API editor's "Remember from its
//     answer"): a "Compare values" step (`assert-compare`, runner compareCheck.js) such as
//     "Check total after is total before − 1";
//   - "Only if… a remembered value" (a block of steps): "Only if STATUS is “201”" (backend
//     lib/stepBlocks.js, runner engine/conditions.js `when: 'value'`).
// Both build "what it should be" from the same rows: remembered names as chips, each added or
// taken away, and plain numbers. This file is what those screens make of what a person does.
// (Pure, and importing only the engine's own valueCompare.js, so that its test runs as it is.)
import { parseNumber } from './engine/valueCompare.js';

interface StepLike { sequence?: number | null; action_type?: string | null; value?: string | null }

/** One row of "what it should be": a remembered name, a number, or (for a text) a text. */
export type Term = { kind: 'name'; name: string; sign: '+' | '-' } | { kind: 'number' | 'text'; value: string; sign: '+' | '-' };

const NAME = /^[A-Z][A-Z0-9_]*$/;
const REMEMBERING = new Set(['remember', 'assert-network-request', 'api-call', 'db-query', 'email']);

// A field or header that holds a credential, by its name (the runner's bodyRedaction.js
// isSensitiveField, the same words): a value kept from it is not offered, since a failure
// sentence of a comparison says the values it read.
const CREDENTIAL_WORD = /(pass(word|wd|code|phrase)|pwd|secret|token|api[_-]?key|apikey|authorization|one[_-]?time[_-]?code|card[_-]?(number|num|no)|cardnumber|security[_-]?code|ssn|cookie|session)/i;
const CREDENTIAL_SUFFIX = /(pass|otp|cvv|cvc|csc)$/i;
const CREDENTIAL_SHORT = /(^|[^a-z])pin$/i;
const DESCRIBES_ONLY = /(hint|url|uri|type|name|label|length|policy|strength|rules?|enabled|required|expires?(_?(in|at))?|expiry|expiration|ttl|count|santa|placeholder|endpoint)$/i;
export function credentialName(key: string | null | undefined): boolean {
  const k = String(key || '');
  if (!k || DESCRIBES_ONLY.test(k)) return false;
  return CREDENTIAL_WORD.test(k) || CREDENTIAL_SUFFIX.test(k) || CREDENTIAL_SHORT.test(k.replace(/([a-z])([A-Z])/g, '$1_$2'));
}
// The last named part of a JSON path: $.data.access_token → access_token, $.items[0]['api-key'] → api-key.
const lastKey = (path: string) => {
  const parts = String(path || '').match(/[A-Za-z_$][\w$-]*|'[^']*'|"[^"]*"/g) || [];
  const named = parts.map(p => p.replace(/^['"]|['"]$/g, '')).filter(p => p !== '$');
  return named[named.length - 1] || '';
};

/**
 * The names a step remembers that may be compared and shown: not one kept from a cookie, an
 * Authorization or token header, or a password-like field, and not a name that says it is one.
 */
export function comparableNamesOf(step: StepLike): string[] {
  if (!REMEMBERING.has(String(step.action_type))) return [];
  let spec: any = null;
  try { spec = JSON.parse(step.value || ''); } catch { return []; }
  if (!spec || typeof spec !== 'object') return [];
  // The names, as lib/remembered.ts rememberedByStep reads them.
  const kept: any[] = Array.isArray(spec.remember) ? spec.remember : [];
  const said: unknown[] = step.action_type === 'remember' ? [spec.name] : kept.map(r => r?.name);
  const names = said.filter((n): n is string => typeof n === 'string' && NAME.test(n));
  return [...new Set(names)].filter((name: string) => {
    if (credentialName(name)) return false;
    const r = kept.find((x: any) => x?.name === name);
    if (!r) return true;
    if (r.field === 'responseHeader' || r.headerName) return !credentialName(r.headerName) && !/^set-cookie$/i.test(String(r.headerName || ''));
    if (r.path) return !credentialName(lastKey(r.path));
    if (r.column) return !credentialName(r.column);
    return true;
  });
}

/** Every name of the test that may be compared, with the first step that remembers it. */
export function comparableInTest(steps: StepLike[]): { name: string; sequence: number }[] {
  const out: { name: string; sequence: number }[] = [];
  for (const s of [...steps].sort((a, b) => Number(a.sequence ?? 0) - Number(b.sequence ?? 0))) {
    for (const name of comparableNamesOf(s)) if (!out.some(o => o.name === name)) out.push({ name, sequence: Number(s.sequence ?? 0) });
  }
  return out;
}

/** "TOTAL_AFTER" → "total after": how a remembered name reads in a step's sentence. */
export function labelOfName(name: string): string {
  return String(name || '').toLowerCase().replace(/_+/g, ' ').trim();
}

/** What is wrong with the rows, or null. `sums`: numbers and names added up; otherwise one text or one name. */
export function termsProblem(terms: Term[], sums: boolean): string | null {
  if (!terms.length) return sums ? 'Say what it should be: a remembered value, or a number.' : 'Say what it should be.';
  if (!sums && terms.length > 1) return 'A text is compared with one value.';
  for (const t of terms) {
    if (t.kind === 'name') continue;
    if (!String(t.value).trim()) return sums ? 'A number is missing.' : 'Say what it should be.';
    if (sums && parseNumber(String(t.value)) == null) return `“${String(t.value).trim().slice(0, 30)}” is not a number. Write it in figures, such as 201.`;
  }
  return null;
}

/** A comparison holds 12 values at most, the compared one included (runner compareCheck.js COMPARE_MAX_VALUES): said before saving, not by a failed run. */
export const COMPARE_MAX_VALUES = 12;
export function tooManyValues(others: number): string | null {
  return others + 1 > COMPARE_MAX_VALUES ? `A comparison takes at most ${COMPARE_MAX_VALUES} values: the one you compare and ${COMPARE_MAX_VALUES - 1} more. Leave one out.` : null;
}

// ── "Compare it with another value" ─────────────────────────────────────────────────

/** The ways the new comparison may compare (compareCheck.js COMPARE_OPS.number), in its words. */
export const COMPARE_IT_OPS: { op: string; label: string }[] = [
  { op: 'equals', label: 'is' }, { op: 'notEquals', label: 'is not' }, { op: 'gt', label: 'is more than' },
  { op: 'gte', label: 'is at least' }, { op: 'lt', label: 'is less than' }, { op: 'lte', label: 'is at most' },
];

/** The "Compare values" step it makes: `left` is the remembered name, the rows what it should be. */
export const COMPARE_TEXT_OPS: { op: string; label: string }[] = [{ op: 'equals', label: 'is' }, { op: 'notEquals', label: 'is not' }, { op: 'contains', label: 'contains' }];
/** Is what this step remembers a text for certain? Then the comparison starts as one of texts. */
export function remembersText(step: StepLike | undefined): boolean {
  try { const s = JSON.parse(step?.value || '{}'); return step?.action_type === 'remember' && s.from === 'js' && /(^|\.)(title|URL|href|host|hostname|pathname|language|userAgent)$/.test(String(s.js)); } catch { return false; }
}
export function compareSpecOf(left: string, op: string, terms: Term[], as: 'number' | 'text' = 'number') {
  const value = (t: Term) => (t.kind === 'name'
    ? { kind: 'value' as const, label: labelOfName(t.name), value: `{{${t.name}}}`, sign: t.sign }
    : { kind: 'value' as const, label: String(t.value).trim(), value: String(t.value).trim(), sign: t.sign });
  return { left: { kind: 'value' as const, label: labelOfName(left), value: `{{${left}}}` }, op, right: terms.map(value), as };
}

/** The names a comparison or a condition uses. */
export function namesUsed(left: string | null, terms: Term[]): string[] {
  return [...new Set([...(left ? [left] : []), ...terms.flatMap(t => (t.kind === 'name' ? [t.name] : []))])];
}

/**
 * Where a step that uses these names goes: after the last step that remembers one of them
 * (`remembered`: comparableInTest). Null: none of them is remembered by a step (an environment's value).
 */
export function placeAfter(names: string[], remembered: { name: string; sequence: number }[]): number | null {
  const at = names.map(n => remembered.find(r => r.name === n)?.sequence).filter((s): s is number => Number.isFinite(s));
  return at.length ? Math.max(...at) : null;
}

/**
 * Why the step cannot go after step `after` (null: at the very beginning), or null when it can.
 * `what`: "This check", "This block".
 */
export function placeProblem(after: number | null, names: string[], remembered: { name: string; sequence: number }[], what: 'This check' | 'This block' = 'This check'): string | null {
  const late = names.map(n => remembered.find(r => r.name === n)).filter((r): r is { name: string; sequence: number } => !!r && (after == null || r.sequence > after));
  if (!late.length) return null;
  const last = late.reduce((a, b) => (b.sequence > a.sequence ? b : a));
  return `${what} uses ${last.name}, which step ${last.sequence} remembers. ${what === 'This block' ? 'Start it' : 'Put it'} after step ${last.sequence}.`;
}

// ── "Only if… a remembered value" ──────────────────────────────────────────────────

/** How a remembered value can be compared in an "only if" block (backend stepBlocks.js VALUE_CONDITION_OPS), in the words every value check uses. */
// (valueTerms.test.ts holds the words to compareChoices.ts COMPARE_CHOICES.)
export const VALUE_CONDITION_CHOICES: { op: string; label: string }[] = [
  { op: 'equals', label: 'is exactly' }, { op: 'notEquals', label: 'is not' }, { op: 'contains', label: 'contains' },
  { op: 'numEquals', label: 'is the number' }, { op: 'gt', label: 'is more than' }, { op: 'gte', label: 'is at least' },
  { op: 'lt', label: 'is less than' }, { op: 'lte', label: 'is at most' }, { op: 'empty', label: 'is empty' }, { op: 'notEmpty', label: 'is not empty' },
];
const CONDITION_OPS = VALUE_CONDITION_CHOICES.map(c => c.op);
export const SUMS = new Set(['numEquals', 'gt', 'gte', 'lt', 'lte']);
export const NO_VALUE = new Set(['empty', 'notEmpty']);

export interface ValueConditionSpec { kind?: string; when?: string; left?: string; op?: string; value?: string }

/** "{{TOTAL_BEFORE}} - 1 + {{FEE}}" from the rows (the first row is always added). */
export function expressionOf(terms: Term[]): string {
  return terms.map((t, i) => `${i === 0 ? '' : t.sign === '-' ? ' - ' : ' + '}${t.kind === 'name' ? `{{${t.name}}}` : String(t.value).trim()}`).join('');
}

/** The rows of a value as stored: a sum of names and numbers, one name, or a text. */
export function termsOf(value: string | null | undefined, sums: boolean): Term[] {
  const text = String(value ?? '');
  if (!text.trim()) return [];
  const one = text.match(/^\s*\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}\s*$/);
  if (one) return [{ kind: 'name', name: one[1], sign: '+' }];
  if (!sums) return [{ kind: 'text', value: text, sign: '+' }];
  const parts = text.trim().split(/\s+([+-])\s+/);
  const out: Term[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const sign: '+' | '-' = i === 0 ? '+' : parts[i - 1] === '-' ? '-' : '+';
    const name = parts[i].match(/^\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}$/);
    out.push(name ? { kind: 'name', name: name[1], sign } : { kind: 'number', value: parts[i], sign });
  }
  return out;
}

/** The block's spec from what the person chose. */
export function valueConditionOf(name: string, op: string, terms: Term[]): ValueConditionSpec {
  if (NO_VALUE.has(op)) return { kind: 'if', when: 'value', left: `{{${name}}}`, op };
  const value = SUMS.has(op) ? expressionOf(terms) : terms[0]?.kind === 'name' ? `{{${terms[0].name}}}` : String((terms[0] as { value?: string } | undefined)?.value ?? '');
  return { kind: 'if', when: 'value', left: `{{${name}}}`, op, value };
}

/** The name an "only if" looks at ("STATUS"), or null. */
export function conditionName(spec: ValueConditionSpec): string | null {
  return String(spec.left ?? '').match(/^\s*\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}\s*$/)?.[1] ?? null;
}

/** What is wrong with an "only if" on a remembered value, or null (the server's refusals, said before saving). `terms`: the rows being edited, when there are. */
export function valueConditionProblem(spec: ValueConditionSpec, terms?: Term[]): string | null {
  const name = conditionName(spec);
  if (!name || !NAME.test(name)) return 'Choose the value to look at.';
  if (!CONDITION_OPS.includes(String(spec.op))) return `Say how ${name} should compare.`;
  if (NO_VALUE.has(String(spec.op))) return null;
  const sums = SUMS.has(String(spec.op));
  return termsProblem(terms ?? termsOf(spec.value, sums), sums);
}

/** The rows kept when the way of comparing changes between a sum and a text: a name stays, a number or a text carries over as written. */
export function termsFor(terms: Term[], sums: boolean): Term[] {
  if (sums) return terms.map(t => (t.kind === 'text' ? { kind: 'number', value: t.value, sign: t.sign } : t));
  const first = terms[0];
  return first ? [first.kind === 'name' ? { ...first, sign: '+' } : { kind: 'text', value: first.value, sign: '+' }] : [];
}

/** The names an "only if" may look at: those remembered before it, then the environment's that are not secret. */
export function conditionNames(rememberedBefore: string[], environment: string[]): string[] {
  return [...new Set([...rememberedBefore, ...environment])].filter(n => NAME.test(n));
}
