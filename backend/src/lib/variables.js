// {{VAR}} placeholders in recorded steps, resolved from environment / dataset variables.
// The runner has the same helper (runner/src/engine/variables.js) for jobs it executes;
// this copy serves runs the backend hands to the Chrome extension, which replays in the
// user's own browser and must never receive the unresolved environment.
import { fillNode, fillSettings, fillPlaces, placeNames, fillSelector, emptiedName, writtenWrong, LOCATOR_FIELDS } from './selectorVariables.js';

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
// spec are resolved field by field and the spec is re-serialised (same as the runner's
// substituteSpecValue: a browser run must check the same thing a worker run does). The same
// for every other step whose value is a JSON spec.
// Several options of one list are kept as a JSON list of their words.
const isSpec = (type, value) => JSON_SPEC_TYPES.has(type) || (type === 'select' && /^\s*\[/.test(String(value ?? '')));
const JSON_SPEC_TYPES = new Set(['assert-network-request', 'assert-network-not-called', 'assert-element-has', 'assert-page', 'assert-list', 'assert-page-health', 'download', 'api-call', 'force-response', 'db-query', 'block-start', 'condition', 'email', 'assert-compare', 'browser', 'element', 'assert-browser', 'assert-looks-same', 'assert-accessible', 'dialog', 'upload']);
// A step that DEFINES a name ("Remember a value"): its own spec is never read as using one.
const DEFINING_TYPES = new Set(['remember']);
const NAME = /^[A-Z][A-Z0-9_]*$/;
// The names a step gives a value to while the run is going: a `remember` step's name, and
// the `remember` list of a network check. Steps AFTER it may use them as {{NAME}}; the
// replay engines fill them in when each step starts (runner testExecutor `remembered`).
export function rememberedByStep(action) {
  const type = action?.action_type ?? action?.actionType;
  if (type !== 'remember' && type !== 'assert-network-request' && type !== 'api-call' && type !== 'db-query' && type !== 'email') return [];
  let spec;
  try { spec = typeof action.value === 'string' ? JSON.parse(action.value) : action.value; } catch { return []; }
  if (!spec || typeof spec !== 'object') return [];
  const names = type === 'remember' ? [spec.name] : (Array.isArray(spec.remember) ? spec.remember.map(r => r?.name) : []);
  return names.filter(n => typeof n === 'string' && NAME.test(n));
}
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

// What of a step that came from code is looked for on the page, and may hold a value of the
// run (the runner has the same): its locator, and where it drags to.
function codeParts(action) {
  const c = action && action.code;
  if (!c || typeof c !== 'object' || (!c.locator && !c.to && !c.how)) return null;
  return { ...(c.how ? { how: c.how } : {}), ...(c.locator ? { locator: c.locator } : {}), ...(c.to ? { to: c.to } : {}) };
}

// Placeholders without a value are left intact on purpose: the replay engines fail such a
// step with "Variable {{NAME}} is not defined for this run" instead of typing nothing.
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
    if (codeParts(action)) out.code = { ...action.code, ...substituteDeep(codeParts(action), variables) };
    return out;
  });
}

// ── Rules shared by environments, datasets and runs ─────────────────────────────────────

// A variable name: what the pages accept for a new variable or dataset column.
export const VARIABLE_KEY = /^[A-Z][A-Z0-9_]*$/;
export function isValidKey(key) { return typeof key === 'string' && key.length <= 100 && VARIABLE_KEY.test(key); }
// "my-key" → "MY_KEY": the fix offered for a name that is not valid.
export function normalizeKey(raw) {
  let k = String(raw ?? '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (/^[0-9]/.test(k)) k = `VAR_${k}`;
  return k;
}

// HEADER_* and PROXY_URL are how a run travels (request headers, the proxy), not something
// a step types or opens. They are never substituted into a step for any run: a browser run
// returns its steps to the caller, and a step saying {{HEADER_X}} would hand the secret out.
export function isTransportKey(key) { return /^HEADER_/.test(String(key)) || key === 'PROXY_URL'; }
// Keys only an ENVIRONMENT may supply (owner/admin only): they decide where a run goes and
// how it gets there. A dataset column, a dataset row value or a recorded secret of one of
// these names is refused or ignored; otherwise any member who can edit a dataset could
// add request headers, route a run through their own proxy, or point it at another host.
const ENVIRONMENT_ONLY = new Set(['PROXY_URL', 'BASE_URL', 'BROWSER_LOCALE', 'BROWSER_TIMEZONE', 'BROWSER_LOCATION', 'BROWSER_ALLOW']);
export function isEnvironmentOnlyKey(key) { return /^HEADER_/.test(String(key)) || ENVIRONMENT_ONLY.has(String(key)); }
export function withoutEnvironmentOnly(variables = {}) {
  const out = {};
  for (const [k, v] of Object.entries(variables || {})) if (!isEnvironmentOnlyKey(k)) out[k] = v;
  return out;
}
export function stepVariables(variables = {}) {
  const out = {};
  for (const [k, v] of Object.entries(variables || {})) if (!isTransportKey(k)) out[k] = v;
  return out;
}

// The default of the "Secret" checkbox for a new variable or column, guessed from the name.
// A person can always tick it; nothing but the default depends on this guess.
const SECRET_SEGMENT = /^(PASS(WORD|WD|CODE|PHRASE)?|PWD|OTP|PIN|CARD(NUMBER|NO|NUM)?|CVV|CVC|SSN|(API)?KEY|SECRET|TOKEN)$/;
export function guessSecret(key) {
  const k = String(key ?? '').toUpperCase();
  if (isTransportKey(k)) return true;
  if (/_(URL|HOST|PATH|NAME)$/.test(k)) return false;   // TOKEN_URL is an address, not a token
  return k.split('_').some(seg => SECRET_SEGMENT.test(seg));
}

// The website address of an environment (BASE_URL) as it should be stored, or null when the
// text is not an address. "staging.example.com" is completed to https:// (a localhost one to
// http://); a single word without a scheme ("myshop") or anything with a space is refused.
// The dashboard has the same function (frontend/src/lib/envData.ts `cleanWebAddress`).
export const WEB_ADDRESS_EXAMPLE = 'Enter a web address, like https://staging.example.com';
export function cleanWebAddress(raw) {
  const text = String(raw ?? '').trim();
  if (!text || /\s/.test(text)) return null;
  const hasScheme = /^https?:\/\//i.test(text);
  if (!hasScheme && /^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return null;
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?([/?#]|$)/i.test(text);
  const full = hasScheme ? text : `${local ? 'http' : 'https'}://${text}`;
  let host;
  try { const u = new URL(full); if (!/^https?:$/.test(u.protocol)) return null; host = u.hostname; } catch { return null; }
  if (!host) return null;
  if (!hasScheme && !local && !/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#]|$)/i.test(text)) return null;
  return full;
}

// The origin of a full http(s) address, or null.
function originOf(text) {
  if (typeof text !== 'string' || !/^https?:\/\//i.test(text.trim())) return null;
  try { const u = new URL(text.trim()); return /^https?:$/.test(u.protocol) ? u.origin : null; } catch { return null; }
}
// Everything after scheme://authority, exactly as written (the path is not normalised).
function afterAuthority(text) { return text.trim().replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, ''); }

// The new tab of a "browser" step, and the checks of an "either … or", hold addresses too.
function swapTabSpec(value, swap) {
  try { const spec = JSON.parse(value); if (!['newTab', 'reopen'].includes(spec?.do) || typeof spec.url !== 'string') return value; const url = swap(spec.url); return url === spec.url ? value : JSON.stringify({ ...spec, url }); } catch { return value; }
}
const URL_VALUE_TYPES = new Set(['wait-for-url', 'assert-url-contains']);
// "Page address or title" keeps its address inside a JSON spec: { what: 'address', value }.
function swapPageSpec(value, swap) {
  if (typeof value !== 'string') return value;
  let spec;
  try { spec = JSON.parse(value); } catch { return value; }
  if (!spec || spec.what !== 'address' || typeof spec.value !== 'string') return value;
  const next = swap(spec.value);
  return next === spec.value ? value : JSON.stringify({ ...spec, value: next });
}

// Address switching, the ONE rule: when the run's environment defines BASE_URL, every step
// address whose origin (scheme, host, port) is the origin of the test's FIRST navigate step
// is rewritten to BASE_URL's origin; path, query and hash are kept as recorded. The values
// of wait-for-url / assert-url-contains steps that are full addresses get the same
// treatment. Addresses on any other origin (a payment page, a sign-in provider) and
// addresses holding a placeholder ({{BASE_URL}}/x) are left alone.
// Returns { actions, from, to, rewritten }; `actions` is the same array when nothing changed.
export function rewriteBaseUrl(actions, baseUrl) {
  const list = Array.isArray(actions) ? actions : [];
  const none = { actions: list, from: null, to: null, rewritten: 0 };
  if (baseUrl == null || String(baseUrl).trim() === '') return none;
  const to = originOf(String(baseUrl));
  if (!to) throw Object.assign(new Error(`BASE_URL is not a full web address ("${String(baseUrl).slice(0, 80)}"). It must look like https://staging.example-shop.com.`), { code: 'BASE_URL_INVALID' });
  const first = [...list].sort((a, b) => Number(a.sequence ?? 0) - Number(b.sequence ?? 0)).find(a => (a.action_type ?? a.actionType) === 'navigate' && originOf(a.url));
  const from = first ? originOf(first.url) : null;
  if (!from || from === to) return { ...none, from, to };
  let rewritten = 0;
  const swap = (text) => (originOf(text) === from ? to + afterAuthority(text) : text);
  const one = (action) => {
    const url = swap(action.url);
    const type = action.action_type ?? action.actionType;
    const any = type === 'assert-any' ? checksOf(action.value) : null;
    const checks = any ? any.checks.map(one) : null;
    const value = any ? (checks.some((c, i) => c !== any.checks[i]) ? JSON.stringify({ ...any, checks }) : action.value)
      : URL_VALUE_TYPES.has(type) ? swap(action.value) : type === 'assert-page' ? swapPageSpec(action.value, swap) : type === 'browser' ? swapTabSpec(action.value, swap) : action.value;
    return url === action.url && value === action.value ? action : { ...action, url, value };
  };
  const out = list.map(action => { const next = one(action); if (next !== action) rewritten += 1; return next; });
  return { actions: rewritten ? out : list, from, to, rewritten };
}

// Which placeholders no layer defines, and in which steps. The same reading as the replay
// engines (runner/src/engine/variables.js `unresolvedVariable`): value and url only, a
// network spec field by field, a dialog step's value never. Returns [{ name, steps: [n] }].
const NOT_INSPECTED = new Set(['dialog']);
function namesIn(text, out) {
  if (typeof text !== 'string' || !text.includes('{{')) return;
  for (const m of text.matchAll(PLACEHOLDER)) out.add(m[1]);
}
function namesInDeep(node, out) {
  if (typeof node === 'string') namesIn(node, out);
  else if (Array.isArray(node)) node.forEach(n => namesInDeep(n, out));
  else if (node && typeof node === 'object') Object.values(node).forEach(v => namesInDeep(v, out));
}
export function referencedInStep(action) {
  const names = new Set();
  if (!action) return names;
  const type = action.action_type ?? action.actionType;
  namesIn(action.url, names);
  namesInDeep(codeParts(action), names);
  for (const n of placeNames(action)) names.add(n);
  if (type === 'dialog') namesIn(dialogAnswer(action.value), names);
  if (NOT_INSPECTED.has(type) || DEFINING_TYPES.has(type)) return names;
  const any = type === 'assert-any' ? checksOf(action.value) : null;
  if (any) { for (const c of any.checks) for (const n of referencedInStep(c)) names.add(n); return names; }
  if (isSpec(type, action.value) && typeof action.value === 'string' && action.value.includes('{{')) {
    try { namesInDeep(JSON.parse(action.value), names); } catch { namesIn(action.value, names); }
  } else namesIn(action.value, names);
  return names;
}
// A step that is turned off on the test (runner engine/turnedOff.js; lib/stepVersions.js `turnedOff`, the
// same rule): a run leaves it out, so it needs no value and is sent none. Written here because the CLI
// has a copy of this file.
const leftOut = (a) => !!a && (a.turned_off === true || a.turnedOff === true) && (a.action_type ?? a.actionType) !== 'condition';
export const stepsThatRun = (actions) => (actions || []).filter(a => !leftOut(a));
// A name an EARLIER step remembers is defined for the steps after it (a use before it, or
// in the very step that remembers it, is still unresolved).
export function unresolvedVariables(actions, variables = {}) {
  const byName = new Map();
  const remembered = new Set();
  const ordered = (actions || []).map((action, i) => ({ action, n: Number(action?.sequence ?? i + 1) })).sort((a, b) => a.n - b.n);
  for (const { action, n } of ordered) {
    if (!leftOut(action)) for (const name of referencedInStep(action)) {
      if (Object.prototype.hasOwnProperty.call(variables || {}, name) || remembered.has(name)) continue;
      if (!byName.has(name)) byName.set(name, []);
      byName.get(name).push(n);
    }
    for (const name of rememberedByStep(action)) remembered.add(name);
  }
  return [...byName.entries()].map(([name, steps]) => ({ name, steps }));
}
// The names a step of this run remembers for certain, and that no step uses before it does: from
// that step on the name is the remembered value, also when the environment, the dataset row or the
// recording has one of the same name (its value would be put into the steps before the run starts,
// so the remembered one was never used: found 2026-12-28). Not one that may not be remembered (in
// a block, only if shown, a step whose failure is let pass): then the given value is what is left.
export function rememberedForSure(actions) {
  const used = new Set(), sure = new Set();
  let depth = 0;
  const ordered = (actions || []).map((action, i) => ({ action, n: Number(action?.sequence ?? i + 1) })).sort((a, b) => a.n - b.n);
  for (const { action: a } of ordered) {
    const type = a?.action_type ?? a?.actionType;
    if (type === 'block-start') depth++;
    if (type === 'block-end') depth--;
    if (leftOut(a)) continue;
    for (const name of referencedInStep(a)) used.add(name);
    if (depth > 0 || a?.when_keys?.length || a?.only_if_shown || a?.onlyIfShown || a?.warn_only || a?.warnOnly) continue;
    for (const name of rememberedByStep(a)) if (!used.has(name)) sure.add(name);
  }
  return [...sure];
}
// A variable written so that the run would type its letters, or look for them: {{USERNAME}), {{{{DAY}}}}
// (selectorVariables.js writtenWrong). Every place of a step, but not what a page said (a dialog's
// message) and not the label of a remembered value. → [{ step, text, name, doubled }]
export function variablesWrittenWrong(actions) {
  const out = [];
  (actions || []).forEach((a, i) => {
    if (!a) return;
    const type = a.action_type ?? a.actionType;
    const said = type === 'dialog' ? dialogAnswer(a.value) : type === 'remember' ? null : a.value;
    const json = (v) => (v && typeof v === 'object' ? JSON.stringify(v) : v);
    for (const text of [a.url, said, ...LOCATOR_FIELDS.map(f => a[f]), json(a.frame_chain), json(a.extra_headers)]) {
      const wrong = writtenWrong(text);
      if (wrong) { out.push({ step: Number(a.sequence ?? i + 1), ...wrong }); break; }
    }
  });
  return out;
}
// Every name the steps use, whatever defines it.
export function referencedNames(actions) {
  const names = new Set();
  for (const action of actions || []) for (const name of referencedInStep(action)) names.add(name);
  return [...names];
}
