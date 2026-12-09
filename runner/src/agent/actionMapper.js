// Maps an agent step (what the planner decided + what the executor resolved) onto the
// platform's action object. The shape is what the Chrome extension's ActionBuilder emits,
// because the same backend columns and the same engine replay both:
//   sequence, actionType, url, locatorType, locatorValues (≤7, best first), inputType,
//   value, visualCheckData, capturedAt, arrivalIndex, clientId
// Ported from the Python agent (action_mapper.py).
import crypto from 'node:crypto';
import { VARIABLE_NAME } from './rules.js';

const STORAGE_ACTIONS = ['storage-snapshot', 'assert-cookie', 'assert-storage'];
const TAB_ACTIONS = ['switch-tab', 'close-tab'];
// Steps whose `value` is a JSON spec handed over in step._payload.
const SPEC_ACTIONS = new Set([...STORAGE_ACTIONS, ...TAB_ACTIONS, 'dialog', 'assert-network-request', 'assert-network-not-called']);
// Steps recorded on an element, with its selector chain.
const ELEMENT_ACTIONS = new Set(['click', 'dblclick', 'rightclick', 'hover', 'fill', 'select', 'check', 'upload', 'drag', 'drag-offset', 'assert-element-visible', 'assert-element-not-visible']);
// `press` carries the focused element's chain when there is one; `scroll` the scrollable element's.
const OPTIONAL_ELEMENT_ACTIONS = new Set(['press', 'scroll']);
// The extension records no inputType for these even when they sit on an element.
const NO_INPUT_TYPE = new Set(['hover', 'scroll', 'drag', 'drag-offset', 'assert-element-visible', 'assert-element-not-visible', 'assert-text-visible', 'assert-text-not-visible', 'assert-url-contains']);
// Steps that never carry a value.
const NO_VALUE = new Set(['hover', 'dblclick', 'rightclick', 'navigate']);
// Design checks: everything is in visualCheckData, built in the page by the extension's code.
export const DESIGN_CHECKS = { 'spacing-check': 'spacing-comparison', 'visual-check': 'figma-comparison' };
export const MAX_LOCATORS = 7;
export const TEXT_ASSERT_MAX_LEN = 200;
// The kinds of <input> a step keeps by name, as the recorder's detectInputType keeps them (its
// ValueExtractor.js): a time, date and time, month or week field is kept as what it is, so the test
// page offers a step into one no made-up day (frontend lib/generatedValues.ts takesADay).
const TYPED_INPUTS = new Set(['email', 'password', 'number', 'tel', 'date', 'time', 'datetime-local', 'month', 'week', 'url']);
// {{NAME}} with a name the shared rule accepts (rules.js VARIABLE_NAME).
export const VARIABLE = new RegExp(`^\\{\\{\\s*(${VARIABLE_NAME.source.slice(1, -1)})\\s*\\}\\}$`);

export const nowMs = () => Date.now();

// SelectorGenerator.detectLocatorType, applied to locatorValues[0].
export function detectLocatorType(selector) {
  if (!selector) return null;
  if (selector.includes(' >> ')) return 'css';          // Playwright chain (shadow DOM); CSS parts
  if (selector.startsWith('text=')) return 'css';
  if (selector.startsWith('//') || selector.startsWith('(//') || selector.startsWith('/html')) return 'xpath';
  if (selector.startsWith('#')) return 'id';
  if (selector.startsWith('.')) return 'class';
  return 'css';
}

// A secret is never a step's value: the step carries a {{VARIABLE}} placeholder named
// after the field so it is recognisable in the dashboard, e.g. {{PASSWORD}}.
export function secretPlaceholder(hint) {
  let key = String(hint || '').trim().replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase();
  if (!key || !/[A-Z]/.test(key)) key = 'PASSWORD';
  return `{{${key.slice(0, 40)}}}`;
}

// The planner marked the value as a credential, the field itself is a secret field
// (password, card number, one-time code: the extension's secretFieldName), or the value is
// one of the operator's variables (step.variable, set by the loop).
export const isSecretStep = (step, element) => !!step?.masked || !!step?.variable || !!element?.secret_name;

// The typed secret of a fill. It travels next to the step as `secretValue` (once, to the
// platform, which keeps it encrypted on the test) and is never part of the action object
// the agent keeps, shows or hands to the model. `typed` is what was really typed when the
// step named a variable.
export function secretValueFor(step, element, typed = undefined) {
  if (step?.type !== 'fill' || !isSecretStep(step, element)) return null;
  const value = typed !== undefined ? typed : step.value;
  return value == null || value === '' ? null : String(value);
}

export function inferInputType(actionType, element, masked) {
  if (NO_INPUT_TYPE.has(actionType)) return null;
  if (element && 'input_type' in element) return element.input_type;   // the page answered with the extension's own detectInputType
  if (masked) return 'password';
  if (!element) return null;
  const tag = String(element.tag || '').toLowerCase(), etype = String(element.type || '').toLowerCase(), role = String(element.role || '').toLowerCase();
  if (tag === 'select' || role === 'listbox' || role === 'combobox') return 'select';
  if (tag === 'button' || role === 'button' || etype === 'submit') return 'button';
  if (tag === 'a') return 'link';
  if (tag === 'input') return TYPED_INPUTS.has(etype) || ['checkbox', 'radio', 'file'].includes(etype) ? etype : 'text';
  if (tag === 'textarea') return 'text';
  return null;
}

function locators(step, selectors) {
  if (selectors?.length) return [...new Set(selectors.filter(Boolean))].slice(0, MAX_LOCATORS);
  return step.locator_value ? [step.locator_value] : [];
}

function hintFromElement(element) {
  if (!element) return null;
  for (const k of ['name', 'id', 'aria_label', 'placeholder', 'text']) if (element[k]) return String(element[k]);
  return null;
}

function valueOf(step, actionType, element, secretHint) {
  if (SPEC_ACTIONS.has(actionType)) {
    let payload = step._payload || {};
    if (TAB_ACTIONS.includes(actionType) && !('tab_index' in payload) && step.tab_index != null) payload = { ...payload, tab_index: step.tab_index };
    return JSON.stringify(payload);
  }
  if (NO_VALUE.has(actionType)) return null;
  if (actionType === 'press') return String(step.value || '').trim() || null;      // the key, also on a secret field
  if (isSecretStep(step, element)) {
    // Only the fill names the secret; any other step on that field carries nothing.
    if (actionType !== 'fill') return null;
    if (step.variable) return `{{${step.variable}}}`;
    return element?.secret_name ? `{{${element.secret_name}}}` : secretPlaceholder(secretHint || hintFromElement(element));
  }
  const value = step.value;
  if (actionType === 'check') return String(value).trim().toLowerCase() === 'false' ? 'false' : 'true';
  if (actionType === 'assert-text-visible' || actionType === 'assert-text-not-visible') return String(value || '').replace(/\s+/g, ' ').trim().slice(0, TEXT_ASSERT_MAX_LEN);
  if (['wait', 'wait-for-url', 'assert-url-contains'].includes(actionType) && value != null) return String(value).trim();
  return value ?? null;
}

// step      – planner action (type, value, masked, variable, tab_index, storage_*, optional _payload)
// url       – the page the step happened on (navigate / wait-for-url: the destination)
// selectors – verified selectors for the resolved element, best first
// element   – the resolved entry of the element list
export function mapAction(step, { sequence, url, selectors = null, element = null, capturedAt = null, secretHint = null, visualCheckData = null }) {
  const actionType = step.type;
  const masked = isSecretStep(step, element);
  const takesElement = ELEMENT_ACTIONS.has(actionType) || OPTIONAL_ELEMENT_ACTIONS.has(actionType);
  const locatorValues = takesElement ? locators(step, selectors) : [];
  const design = actionType in DESIGN_CHECKS;
  return {
    sequence,
    actionType,
    url,
    locatorType: locatorValues.length ? detectLocatorType(locatorValues[0]) : null,
    locatorValues,
    inputType: design ? DESIGN_CHECKS[actionType] : (takesElement ? inferInputType(actionType, element, masked) : null),
    value: design ? null : valueOf(step, actionType, element, secretHint),
    visualCheckData: design ? visualCheckData : null,
    capturedAt: capturedAt ?? nowMs(),
    // Session-wide position and a once-only id, as the extension stamps them: the backend
    // orders by (capturedAt, arrivalIndex) and inserts a clientId once, so a step sent
    // again after a failed request is not stored twice.
    arrivalIndex: sequence,
    clientId: crypto.randomUUID().replace(/-/g, ''),
    source: 'agent',
  };
}
