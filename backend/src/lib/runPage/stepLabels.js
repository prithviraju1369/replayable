// COPY of frontend/src/lib/stepLabels.js. Do not edit: change the original and run
// `node scripts/sync-run-page-words.mjs`.
// What a step is called and how it reads in one line, for every place the dashboard lists
// steps (session table, run results, cross-browser matrix, copy / split / merge, add step).
// The recorder and both replay engines define the types; this file only names them.

import { spacingSentence as wordsSpacingSentence, stepSentence, capturedName, callRulesWords, timesWords, savedValueWords, elementHasSentence, accessibilitySentence, targetName, pageSentence, rememberSentence, listSentence, healthSentence, downloadSentence, apiSentence, describeStep as wordsOf, addressOf, looksSentence, emailSentence, compareSentence, callWords, callRuleWords, designSentence, codeWords, codeShown, ordinal, keyWords } from './stepWords.js';

/** Short sentence-case name of a step type (the badge text). */
export const STEP_LABELS = {
  navigate: 'Open a page', click: 'Click', dblclick: 'Double-click', rightclick: 'Right-click',
  fill: 'Type', select: 'Select', wait: 'Wait', scroll: 'Scroll', 'set-offline': 'Offline or online', download: 'Download', 'api-call': 'API call', 'run-test': 'Other test', 'force-response': 'Forced answer', 'db-query': 'Database', email: 'Email', 'block-start': 'Block', 'block-end': 'Block', condition: 'Condition',
  press: 'Press key', hover: 'Point at', check: 'Checkbox', upload: 'Upload',
  dialog: 'Dialog', 'wait-for-url': 'Wait for page',
  drag: 'Drag', 'drag-offset': 'Drag by offset',
  'assert-element-visible': 'Is shown', 'assert-element-not-visible': 'Is not shown',
  'assert-element-has': 'Check', 'assert-accessible': 'Accessible',
  'assert-text-visible': 'Page says', 'assert-text-not-visible': 'Page does not say',
  'assert-url-contains': 'Page address', 'assert-page': 'Page check', 'assert-list': 'Values', 'assert-compare': 'Compare', 'assert-page-health': 'Page health', 'assert-looks-same': 'Looks the same',
  'remember': 'Remember',
  'assert-network-request': 'Sent or received', 'assert-network-not-called': 'Never sent',
  'visual-check': 'Visual', 'spacing-check': 'Spacing',
  'storage-snapshot': 'Note', 'assert-cookie': 'Cookie', 'assert-storage': 'Saved in the browser',
  browser: 'Browser', element: 'Do', 'assert-browser': 'Browser check', 'assert-any': 'Either … or',
  'switch-tab': 'Switch tab', 'close-tab': 'Close tab', history: 'Back, forward or reload',
};

export function stepLabel(actionType) {
  if (!actionType) return 'Step';
  return STEP_LABELS[actionType] ?? actionType;
}

/** Step types whose badge colour follows an existing family of the design tokens. */
export const STEP_FAMILY_ALIAS = {
  dblclick: 'click', rightclick: 'click', hover: 'click', press: 'click',
  check: 'fill', upload: 'fill', dialog: 'wait', 'wait-for-url': 'navigate', scroll: 'wait',
  remember: 'storage', history: 'navigate',
};

/** A page load that happens even when the page is open already: 'reload' was recorded as
 *  one, 'fresh' came from code (runner actionHandlers.js LOADS_AGAIN). */
export const LOADS_AGAIN = new Set(['reload', 'fresh']);

function parse(value) {
  if (!value) return null;
  try { return JSON.parse(value); } catch { return null; }
}
// The part a "Looks the same as last time" step keeps a picture of, as it reads; '' when
// the step has no element and the picture is of the page.
function looksPart(step) {
  const s = step;
  const locators = [1, 2, 3, 4, 5, 6, 7].map(i => s[`locator_value_${i}`]).filter((v) => typeof v === 'string' && v.trim() !== '');
  if (locators.length) return targetName(locators) || 'this part';
  return typeof s.selector_used === 'string' && s.selector_used ? 'this part' : '';
}

/** The files of an upload step, as its value keeps them, and whether they were dropped onto the page. */
export function uploadFiles(value) {
  const spec = parse(value) || {};
  const names = (Array.isArray(spec.files) ? spec.files : []).map((f) => f?.name).filter((n) => typeof n === 'string' && n !== '');
  return { names, dropped: spec.dropped === true };
}
/** "Upload a.pdf (a stand-in file of that name is used)"; a drop: "Drop evening.png and 2 more onto “Drop files here” (…)". */
function uploadSentence(value, on) {
  const { names, dropped } = uploadFiles(value);
  const what = names.length === 0 ? 'a file' : names.length <= 2 ? names.join(', ') : `${names[0]} and ${names.length - 1} more`;
  const used = names.length > 1 ? '(stand-in files of those names are used)' : '(a stand-in file of that name is used)';
  return dropped ? `Drop ${what} onto ${on || 'the page'} ${used}` : `Upload ${what} ${used}`;
}
/** A scroll made with "Add step → Scroll" ({ direction, amount }): what it does. `by` (written from
 *  desktop 1.1.39 on): by so many pixels from where the page stands; stored without it: to the top,
 *  which is what every engine has done with it. null for a recorded scroll ({ x, y }). */
export function scrollMade(value) {
  const spec = parse(value);
  if (!spec || typeof spec !== 'object' || (spec.direction !== 'down' && spec.direction !== 'up')) return null;
  const amount = Number(spec.amount);
  return { direction: spec.direction, amount: Number.isFinite(amount) && amount >= 0 ? amount : 300, by: spec.by === true };
}
/** The value "Add step → Scroll" and a scroll step's details save: always with `by`, so the step does
 *  what its fields say. An amount that is no number is 300 pixels. */
export function scrollValue(direction, amount) {
  const n = typeof amount === 'number' ? Math.round(amount) : parseInt(String(amount), 10);
  return JSON.stringify({ direction: direction === 'up' ? 'up' : 'down', amount: Number.isFinite(n) && n >= 0 ? n : 300, by: true });
}
function scrollSentence(value, the) {
  const made = scrollMade(value);
  if (!made) return null;
  if (!made.by) return the ? `Scroll ${the} to the top` : 'Scroll to the top of the page';
  return `Scroll ${the || 'the page'} ${made.direction} ${made.amount} px`;
}

/**
 * One readable line for the step types whose stored `value` is not self-explanatory
 * ("Press Enter", "Tick checkbox", "Upload a.pdf (a stand-in file of that name is used)",
 * "Accept confirm dialog", "Wait for /orders/*"). null for the types the pages already
 * render from their url / locator / value.
 */
export function describeStep(step) {
  const value = step.value ?? null;
  switch (step.action_type) {
    case 'press': return value ? `Press ${keyWords(value)}` : 'Press a key';
    case 'hover': return 'Hover';
    case 'dblclick': return 'Double-click';
    case 'rightclick': return 'Right-click';
    case 'check': return value === 'false' ? 'Untick checkbox' : 'Tick checkbox';
    case 'upload': { const name = looksPart(step); return uploadSentence(value, name && name !== 'this part' ? quoted(name) : null); }
    case 'scroll': return scrollSentence(value, null);
    case 'dialog': {
      const d = parse(value) || {};
      if (typeof d.says === 'string' && d.says.trim()) return `${d.accepted === false ? 'Dismiss' : 'Accept'} the dialog that says “${d.says.length > 60 ? `${d.says.slice(0, 59)}…` : d.says}”${d.promptText ? ` with "${d.promptText}"` : ''}`;
      if (d.type === 'any') return d.promptText ? `Answer the dialog with "${d.promptText}"` : `${d.accepted === false ? 'Dismiss' : 'Accept'} the dialog`;
      const type = ['alert', 'confirm', 'prompt'].includes(d.type) ? d.type : 'browser';
      if (type === 'prompt' && d.accepted !== false) return d.promptText ? `Answer prompt dialog with "${d.promptText}"` : 'Accept prompt dialog';
      return `${d.accepted === false ? 'Dismiss' : 'Accept'} ${type} dialog`;
    }
    case 'wait-for-url': return `Wait for the page ${value || step.url || ''}${step.url ? ' (automatic)' : ''}`.replace('  ', ' ');
    case 'assert-element-has': { const spec = parse(value); return spec ? elementHasSentence(spec) : null; }
    case 'assert-accessible': { const s = accessibilitySentence(parse(value) || {}).replace(/^of /, ''); return s.charAt(0).toUpperCase() + s.slice(1); }
    case 'assert-page': { const spec = parse(value); if (!spec) return null; const s = pageSentence(spec); return s.charAt(0).toUpperCase() + s.slice(1); }
    case 'remember': { const spec = parse(value); return spec ? rememberSentence(spec) : null; }
    case 'assert-list': { const spec = parse(value); if (!spec) return null; const s = listSentence(spec); return s.charAt(0).toUpperCase() + s.slice(1); }
    case 'assert-page-health': { const spec = parse(value); if (!spec) return null; const s = healthSentence(spec); return s.charAt(0).toUpperCase() + s.slice(1); }
    case 'assert-looks-same': { const s = looksSentence(parse(value) || {}, looksPart(step)); return s.charAt(0).toUpperCase() + s.slice(1); }
    case 'assert-compare': { const s = compareSentence(parse(value) || {}); return s.charAt(0).toUpperCase() + s.slice(1); }
    case 'download': { const s = downloadSentence(parse(value) || {}); return s.charAt(0).toUpperCase() + s.slice(1); }
    case 'api-call': { const spec = parse(value); return spec ? apiSentence(spec) : null; }
    default: return null;
  }
}

/** The line shown next to the badge in step lists: the description when there is one,
 *  with the element it acts on, else the locator / URL / value as before. */
export function stepSummary(step) {
  const described = describeStep(step);
  if (described) {
    const bare = ['hover', 'dblclick', 'rightclick'].includes(step.action_type || '');
    if (step.locator_value_1) return bare ? step.locator_value_1 : `${described} · ${step.locator_value_1}`;
    return described;
  }
  return step.locator_value_1 || codeShown(step) || step.url || step.value || '—';
}

// ---- A step in plain words (the test page) ----
// The people who read a test are QA and product people: a step is said as what it does on
// the page ("Type {{USER_EMAIL}} into “email”", "Check that “Welcome back” is shown"), and
// how the recorder found the element (selectors, raw values, request rules) stays in the
// step's details. Same verbs as the recorder's own list (stepWords.js); this adds what the
// step acts on.

const quoted = (s) => `“${s}”`;
const short = (s, n = 48) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const pageOf = (url) => { try { const u = new URL(String(url || '')); return u.pathname === '/' ? u.host : u.host + u.pathname; } catch { return String(url || ''); } };

/** The element a step acts on, in words a person can match to the page: its text or label
 *  when the recording has one, else its test id or id (without the "#"). null when the
 *  recording only has the element's place in the page structure. */
export function plainTarget(step) {
  const chain = [step.locator_value_1, step.locator_value_2, step.locator_value_3, step.locator_value_4, step.locator_value_5, step.locator_value_6, step.locator_value_7].filter(Boolean);
  // A step that came from code: its locator's own words, until (and unless) a run has found better.
  const name = targetName(chain) || codeWords(step);
  return name ? name.replace(/^#/, '') : null;
}

/** Whether the step names an element to find (a recorded way, or its code's): a step of the whole page has none. */
export function hasElement(step) {
  return [step.locator_value_1, step.locator_value_2, step.locator_value_3, step.locator_value_4, step.locator_value_5, step.locator_value_6, step.locator_value_7].some(v => typeof v === 'string' && v.trim() !== '') || !!step.code?.locator;
}

/** The words on a clicked element, when the step's value holds them: short, not a variable, not a number of pixels. */
function clickedWords(step) {
  const v = String(step.value ?? '').replace(/\s+/g, ' ').trim();
  if (!v || v.length > 40 || /\{\{/.test(v) || /^[\d.,\s-]+$/.test(v) || v.startsWith('{') || v.startsWith('[')) return null;
  return v;
}

// A name whose value every run makes up for itself ({{UNIQUE_TEXT}}, {{RANDOM_LETTERS_8}},
// {{TODAY_MINUS_18_YEARS}}): never a saved password, even typed into a password field. Read by how it
// begins, as the server knows one that is meant as made up (backend codeImport/format.js MADE_UP_LOOK).
const MADE_UP = /^\{\{\s*(?:UNIQUE_(?:EMAIL|TEXT)|RANDOM_NUMBER|TIMESTAMP|(?:TODAY|TOMORROW|YESTERDAY|IN_A_WEEK|IN_A_MONTH)(?:_(?:MDY|DMY))?|RANDOM_NUMBER_\w+|RANDOM_LETTERS_\w+|TODAY_(?:PLUS|MINUS)_\w+)\s*\}\}$/;

/** What a step types: a {{VARIABLE}} as it is, a password never, anything else quoted. */
function typedValue(step) {
  const v = String(step.value ?? '').trim();
  if (MADE_UP.test(v)) return v;
  // A password that was recorded and is kept encrypted: said as that, not as a name in braces.
  // The name in braces is for the technical view only ("Type the saved password into “password”").
  if (/^\{\{\s*[A-Za-z_][A-Za-z0-9_]*\s*\}\}$/.test(v)) return step.input_type === 'password' || /PASSWORD|PASSCODE|SECRET/i.test(v) ? savedValueWords(v) || 'the saved password' : v;
  if (step.input_type === 'password') return 'a password';
  return v ? quoted(short(v, 40)) : 'nothing';
}

/** What the page sent or received: "Check that the page sends “orders” to the server and it works (code 201)". */
function networkSentence(step) {
  const spec = parse(step.value) || {};
  // With the page the step was recorded on, a message to another site reads as that: "to another site (name)".
  if (step.action_type === 'assert-network-not-called') return `Check it never happens that ${callWords(spec, step.url)}`;
  const rules = networkRuleWords(spec);
  return `Check that ${callWords(spec, step.url)}${whichCall(spec)}${timesWords(spec)}${rules.length ? ` and ${rules[0]}${rules.length > 1 ? `, and ${rules.length - 1} more` : ''}` : ''}`;
}
/** Which of several requests a check that came from code reads (", the 2nd time"); '' for any
 *  other, so a recorded check reads as it always did (it says it under "When and how often"). */
export function whichCall(spec) {
  const n = spec?.glob === 'code' && Number.isInteger(spec.occurrence) && (spec.occurrence > 0 || spec.occurrence === -1) ? spec.occurrence : null;
  return n == null ? '' : n === -1 ? ', the last time' : `, the ${ordinal(n)} time`;
}
/** Every rule of such a check, in words. */
export function networkRuleWords(spec) {
  const s = spec || {};
  const checks = Array.isArray(s.checks) ? s.checks : [];
  const ordered = [...checks.filter(c => c?.field === 'status'), ...checks.filter(c => c?.field !== 'status')];
  // "It works" is saved as two rules (an answer came: at least 200; a success: less than 300) and said once.
  const out = callRulesWords(ordered);
  if (s.expectedStatus != null && !checks.some(c => c?.field === 'status')) out.unshift(callRuleWords({ field: 'status', op: 'equals', value: s.expectedStatus }));
  if (s.responseBodyContains != null) out.push(callRuleWords({ field: 'responseBody', op: 'contains', value: s.responseBodyContains }));
  if (s.requestBodyContains != null) out.push(callRuleWords({ field: 'requestBody', op: 'contains', value: s.requestBodyContains }));
  return out;
}

/** A step that read values and checked nothing (a selection saved without rules): it
 *  passes, and "Passed" alone would read as if something had been verified. */
export function nothingChecked(step) {
  if (step.action_type !== 'assert-list' || (step.status && step.status !== 'passed')) return false;
  const spec = parse(step.value);
  return !!spec && (!Array.isArray(spec.rules) || spec.rules.length === 0);
}

/** A spacing check in one sentence: the recorder's own words (stepWords.js), so the test page, the
 *  Spacing tab and the recorder's popup name the measured box the same way. */
export const spacingSentence = wordsSpacingSentence;

/** The step in one plain sentence. `options.timeZone`: the time zone of the test's environment, where the
 *  page knows it (the test page): the moment of a clock step is written in it, as its picker shows it. */
export function plainStep(step, options) {
  const type = step.action_type || '';
  const value = String(step.value ?? '');
  const name = plainTarget(step);
  // Nothing but a locator as code wrote it is still more than "something on the page".
  const the = name ? quoted(name) : codeShown(step);
  switch (type) {
    case 'navigate': return `${value === 'reload' ? 'Reload' : 'Go to'} ${addressOf(/^https?:/.test(value) ? value : step.url) || 'a page'}`;
    case 'history': return wordsOf(step).verb;
    case 'wait-for-url': return `Wait for the page ${value === '/' ? 'the start page' : value || pageOf(step.url) || ''}${step.url ? ' (automatic)' : ''}`.replace('  ', ' ').replace('the page the start page', 'the start page');
    // The words on what was clicked, when the recording kept them (a button's own label),
    // say more than a name read from its selectors.
    // A click recorded since 2026-12-07 keeps the words on the button and the item it sits in
    // (capturedName: "“Add to cart” in “Sauce Labs Backpack”"), never a name from the code.
    case 'click': { const kept = capturedName(step); if (kept) return `Click ${kept}`; const words = clickedWords(step); return words ? `Click ${quoted(words)}` : the ? `Click ${the}` : 'Click something on the page'; }
    case 'dblclick': { const kept = capturedName(step); return kept ? `Double-click ${kept}` : the ? `Double-click ${the}` : 'Double-click something on the page'; }
    case 'rightclick': { const kept = capturedName(step); return kept ? `Right-click ${kept}` : the ? `Right-click ${the}` : 'Right-click something on the page'; }
    case 'hover': { const kept = capturedName(step); return kept ? `Point at ${kept}` : the ? `Point at ${the}` : 'Point at something on the page'; }
    case 'fill': return the ? `Type ${typedValue(step)} into ${the}` : `Type ${typedValue(step)}`;
    // A list found by the option itself (a step added by hand) has no name of its own: not said twice.
    case 'select': return the && name !== short(value, 32) && name !== value ? `Choose ${quoted(short(value, 40))} in ${the}` : `Choose ${quoted(short(value, 40))} from a list`;
    case 'check': return `${value === 'false' ? 'Untick' : 'Tick'} ${the || 'a checkbox'}`;
    case 'press': return value ? `Press ${keyWords(value)}` : 'Press a key';
    case 'scroll': return scrollSentence(value, the) || (the ? `Scroll to ${the}` : 'Scroll the page');
    case 'drag': case 'drag-offset': return the ? `Drag ${the}` : 'Drag something on the page';
    // "Wait 2 seconds": the same words as the step's value on the test page (lib/waitWords.ts says the same).
    case 'wait': { const ms = Number(value), secs = Math.round(ms / 100) / 10; return Number.isFinite(ms) && ms > 0 ? (secs >= 60 ? `Wait ${Math.floor(secs / 60)} ${Math.floor(secs / 60) === 1 ? 'minute' : 'minutes'}${Math.round(secs % 60) ? ` ${Math.round(secs % 60)} ${Math.round(secs % 60) === 1 ? 'second' : 'seconds'}` : ''}` : `Wait ${secs} ${secs === 1 ? 'second' : 'seconds'}`) : 'Wait'; }
    case 'set-offline': return String(value ?? 'on').trim().toLowerCase() === 'off' ? 'Go back online' : 'Go offline';
    case 'download': return `Check that ${downloadSentence(parse(value) || {})}`;
    case 'block-start': case 'condition': case 'block-end': { const d = wordsOf(step); return d.detail ? `${d.verb} ${d.detail}` : d.verb; }
    case 'email': {
      const spec = parse(value) || {};
      const n = Array.isArray(spec.checks) ? spec.checks.length : 0;
      const kept = Array.isArray(spec.remember) ? spec.remember.map((r) => r?.name).filter(Boolean) : [];
      return `Wait for ${emailSentence(spec)}${n ? ` (and check ${n} ${n === 1 ? 'thing' : 'things'} about it)` : ''}${kept.length ? `, remembering ${kept.join(', ')}` : ''}`;
    }
    case 'db-query': {
      const spec = parse(value) || {};
      const n = Array.isArray(spec.checks) ? spec.checks.length : 0;
      const kept = Array.isArray(spec.remember) ? spec.remember.map((r) => r?.name).filter(Boolean) : [];
      const q = short(String(spec.query || 'a query').replace(/\s+/g, ' '), 70);
      return `${spec.write ? 'Change the database' : 'Ask the database'}: ${q}${n ? ` (and check ${n} ${n === 1 ? 'thing' : 'things'} about the answer)` : ''}${kept.length ? `, remembering ${kept.join(', ')}` : ''}`;
    }
    case 'force-response': {
      const spec = parse(value) || {};
      const what = `${spec.method ? `${String(spec.method).toUpperCase()} ` : ''}${short(String(spec.urlPattern || 'a request'), 60)}`;
      if (spec.answer === 'off') return `Let requests to ${what} reach the server again`;
      if (spec.answer === 'fail') return `From here on, make requests to ${what} fail${spec.times ? ` (the first ${spec.times})` : ''}`;
      return `From here on, answer requests to ${what} with ${spec.status == null || spec.status === '' ? 200 : spec.status}${spec.times ? ` (the first ${spec.times})` : ''}`;
    }
    case 'run-test': { const spec = parse(value) || {}; return spec.title ? `Run the steps of ${quoted(short(String(spec.title), 60))}` : 'Run the steps of another test'; }
    case 'api-call': { const spec = parse(value) || {}; const n = Array.isArray(spec.checks) ? spec.checks.length : 0; const kept = Array.isArray(spec.remember) ? spec.remember.map((r) => r?.name).filter(Boolean) : []; return `Call ${apiSentence(spec)}${n ? ` and check ${n} ${n === 1 ? 'thing' : 'things'} about the answer` : ''}${kept.length ? `${n ? ',' : ''} remembering ${kept.join(', ')}` : ''}`; }
    case 'upload': return uploadSentence(step.value, the || null);
    case 'dialog': return describeStep(step) || stepLabel(type);
    case 'switch-tab': return 'Switch to the other tab';
    case 'close-tab': return 'Close the tab';
    // The text of a "visible" check is the element's own words: the best name it has.
    case 'assert-element-visible': return `Check that ${value ? quoted(short(value, 40)) : the || 'something on the page'} is shown`;
    case 'assert-element-not-visible': return `Check that ${value ? quoted(short(value, 40)) : the || 'something on the page'} is not shown`;
    // The recorder's card says "The page says" / "does not say": the step uses the same verb.
    case 'assert-text-visible': return `Check that the page says ${quoted(short(value, 60))}`;
    case 'assert-text-not-visible': return `Check that the page does not say ${quoted(short(value, 60))}`;
    case 'assert-url-contains': return `Check that the address contains ${value}`;
    case 'browser': case 'element': case 'assert-browser': case 'assert-any': return stepSentence(step, options);
    case 'assert-page': { const spec = parse(value); return spec ? `Check that ${pageSentence(spec, { the: true })}` : 'Check the page'; }
    case 'remember': { const spec = parse(value); return spec ? `Remember ${rememberSentence(spec)}` : 'Remember a value'; }
    case 'assert-list': { const spec = parse(value); return spec ? `Check ${listSentence(spec)}` : 'Check a list'; }
    // Every rule is said ("no errors on the page and every image loaded"): "and 1 more" hid what the step checks (review 2026-12-07).
    case 'assert-page-health': { const spec = parse(value); return spec ? `Check that ${healthSentence(spec, { all: true })}` : 'Check that the page is healthy'; }
    case 'assert-looks-same': return `Check that ${looksSentence(parse(value) || {}, looksPart(step))}`;
    case 'assert-compare': return `Check that ${compareSentence(parse(value) || {})}`;
    case 'assert-network-request': case 'assert-network-not-called': return networkSentence(step);
    case 'assert-element-has': { const spec = parse(value); return spec ? `Check that ${elementHasSentence(spec)}` : 'Check something on the page'; }
    // The plain name says what is scanned; the standard ("WCAG 2.1 AA") and "and its frames" are settings, read in the step's details.
    case 'assert-accessible': return `Check the accessibility ${accessibilitySentence(parse(value) || {}, { all: false })}`;
    case 'spacing-check': return spacingSentence(step.visual_check_data);
    case 'visual-check': return designSentence(step.visual_check_data);   // the same words as the recorder's own list (stepWords.js)
    default: return stepLabel(type);
  }
}
