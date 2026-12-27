// {{VAR}} placeholders in recorded steps are resolved from the environment (and
// dataset row) variables the backend attaches to the job. The backend already
// resolved and decrypted them (environmentService.resolveVariables); this is the
// only place they are applied. Unknown placeholders are left intact here and the step
// that still carries one is failed before it runs (unresolvedVariable below) instead of
// silently typing an empty string or the literal placeholder.
import { fillNode, fillSettings, fillPlaces, placeNames, fillSelector, emptiedName } from './selectorVariables.js';

const PLACEHOLDER = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

const SUBSTITUTED_FIELDS = ['value', 'url'];

export function substituteString(text, variables) {
  if (typeof text !== 'string' || !text.includes('{{')) return text;
  return text.replace(PLACEHOLDER, (match, key) =>
    Object.prototype.hasOwnProperty.call(variables, key) ? String(variables[key] ?? '') : match
  );
}

// Network checks keep their spec as JSON in `value`; substituting into the raw text would
// break the JSON when a variable holds a quote or a backslash, so placeholders inside the
// spec are resolved field by field and the spec is re-serialised. The same for every other
// step whose value is a JSON spec ("Element has…", page address or title, a list check).
// Several options of one list are kept as a JSON list of their words.
const isSpec = (type, value) => JSON_SPEC_TYPES.has(type) || (type === 'select' && /^\s*\[/.test(String(value ?? '')));
const JSON_SPEC_TYPES = new Set(['assert-network-request', 'assert-network-not-called', 'assert-element-has', 'assert-page', 'assert-list', 'assert-page-health', 'download', 'api-call', 'force-response', 'db-query', 'block-start', 'condition', 'email', 'assert-compare', 'browser', 'element', 'assert-browser', 'assert-looks-same', 'assert-accessible', 'dialog', 'upload']);
// A step that DEFINES a name: its own spec is never read as using it.
const DEFINING_TYPES = new Set(['remember']);
// A selector inside the settings is filled in as a selector (selectorVariables.js).
const substituteDeep = (node, variables) => fillNode(node, variables, substituteString);
export function substituteSpecValue(value, variables) {
  if (typeof value !== 'string' || !value.includes('{{')) return value;
  try { return JSON.stringify(fillSettings(JSON.parse(value), variables, substituteString)); }
  catch { return substituteString(value, variables); }
}

// Of a dialog step only the answer it types is the person's; the rest is what the page said.
const dialogAnswer = (value) => { try { return JSON.parse(value)?.promptText ?? null; } catch { return null; } };

// "Either … or …" holds whole steps, each with a spec of its own inside: every one of them is
// filled in as the step it is.
function checksOf(value) {
  try { const spec = JSON.parse(value); return Array.isArray(spec?.checks) ? spec : null; } catch { return null; }
}

// What of a step's `code` is looked for on the page: its locator and where it drags to.
function codeParts(action) {
  const c = action && action.code;
  if (!c || typeof c !== 'object' || (!c.locator && !c.to && !c.how)) return null;
  return { ...(c.how ? { how: c.how } : {}), ...(c.locator ? { locator: c.locator } : {}), ...(c.to ? { to: c.to } : {}) };
}

export function substituteVariables(actions, variables = {}) {
  if (!variables || Object.keys(variables).length === 0) return actions;
  return actions.map(action => {
    const out = { ...action };
    const type = action.action_type ?? action.actionType;
    for (const field of SUBSTITUTED_FIELDS) {
      if (field === 'value' && DEFINING_TYPES.has(type)) continue;
      out[field] = substituteString(action[field], variables);
    }
    const any = type === 'assert-any' ? checksOf(action.value) : null;
    if (any) out.value = JSON.stringify({ ...any, checks: substituteVariables(any.checks, variables) });
    else if (isSpec(type, action.value)) out.value = substituteSpecValue(action.value, variables);
    // Where a drag lets go is a selector.
    else if (type === 'drag') out.value = fillSelector(action.value, variables);
    // "It says …" with a variable that is empty in this run: marked, so that it does not pass unread.
    if (type === 'assert-element-visible' && emptiedName(action.value, out.value)) out.emptied = { value: emptiedName(action.value, out.value) };
    // What the step looks for on the page, its frames, its headers.
    Object.assign(out, fillPlaces(action, variables));
    // The locator of a step that came from code may hold a value of the run.
    if (codeParts(action)) out.code = { ...action.code, ...substituteDeep(codeParts(action), variables) };
    return out;
  });
}

// A placeholder that is still unresolved when the step is about to run means the run has
// no such variable. Typing the literal "{{PASSWORD}}" into a field (or navigating to it)
// would exercise the page with garbage and can even pass, so the step is failed up front
// with this message instead of being executed. The extension's in-browser replay has the
// same check (replay/variables.js) so both paths give the same verdict.
//
// Only the placeholder form `{{ IDENT }}` counts: JSON specs and values that merely contain
// braces (`{"a":{"b":1}}`, a regex, a Handlebars expression with dots) are left alone.
// Network specs are inspected per JSON string field, like substitution. A `dialog` step's
// value is text the page produced, not input, so it is never inspected.
const NOT_INSPECTED = new Set(['dialog']);
function firstUnresolved(text, variables) {
  if (typeof text !== 'string' || !text.includes('{{')) return null;
  for (const m of text.matchAll(PLACEHOLDER)) {
    if (!Object.prototype.hasOwnProperty.call(variables, m[1])) return m[1];
  }
  return null;
}
function firstUnresolvedDeep(node, variables) {
  if (typeof node === 'string') return firstUnresolved(node, variables);
  if (Array.isArray(node)) { for (const n of node) { const u = firstUnresolvedDeep(n, variables); if (u) return u; } return null; }
  if (node && typeof node === 'object') { for (const v of Object.values(node)) { const u = firstUnresolvedDeep(v, variables); if (u) return u; } }
  return null;
}
// The name of the first placeholder in the step's value or url that `variables` does not
// define, or null. Call it with the step as recorded and the run's variables (the runner),
// or with an already-substituted step and no variables (the extension: the backend
// substituted, whatever is left is undefined).
export function unresolvedVariable(action, variables = {}) {
  if (!action) return null;
  const vars = variables || {};
  const type = action.action_type ?? action.actionType;
  const inCode = firstUnresolvedDeep(codeParts(action), vars);
  if (inCode) return inCode;
  for (const name of placeNames(action)) if (!Object.prototype.hasOwnProperty.call(vars, name)) return name;
  if (type === 'dialog') { const u = firstUnresolved(dialogAnswer(action.value), vars); if (u) return u; }
  if (NOT_INSPECTED.has(type) || DEFINING_TYPES.has(type)) return firstUnresolved(action.url, vars);
  const any = type === 'assert-any' ? checksOf(action.value) : null;
  if (any) { for (const c of any.checks) { const u = unresolvedVariable(c, vars); if (u) return u; } return null; }
  let inValue = null;
  if (isSpec(type, action.value) && typeof action.value === 'string' && action.value.includes('{{')) {
    try { inValue = firstUnresolvedDeep(JSON.parse(action.value), vars); }
    catch { inValue = firstUnresolved(action.value, vars); }
  } else {
    inValue = firstUnresolved(action.value, vars);
  }
  return inValue || firstUnresolved(action.url, vars);
}
export function unresolvedVariableMessage(name) { return `Variable {{${name}}} is not defined for this run`; }
