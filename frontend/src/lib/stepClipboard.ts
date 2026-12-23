// The step clipboard: steps copied in the Replayable Recorder (or anywhere that writes this
// format) and pasted into a test on its page. Plain text, so it survives any clipboard:
//
//   Replayable step: Click “Accept all cookies”        one readable line per step
//   replayable-steps:v1:<base64url of JSON>            the data
//
// JSON: { "v": 1, "steps": [ <action>, … ], "from": { "url", "title" } }. An <action> is the
// object the recorder sends to the backend (camelCase), without ids, sequence, clientId,
// timestamps and never with a secret value: a typed private value keeps its {{NAME}}
// placeholder. `inLayer: true` says its element sat in a dialog / banner / overlay, which
// pre-ticks "Only if shown".
//
// The recorder has its own copy of this format (replayable-recorder
// src/services/stepClipboard.js); both sides test against the same sample,
// stepClipboard.vector.json: decoding its `text` gives its `payload`, encoding the payload
// gives a last line equal to its `dataLine`. Only the data line has to be identical.
//
// One import only, a plain JavaScript file with its extension (stepWords.js, mirrored from the
// extension): the test runs this file directly with node --experimental-strip-types, which
// cannot resolve TypeScript paths or extensionless imports.
import { stepSentence } from './stepWords.js';

export const CLIPBOARD_PREFIX = 'replayable-steps:';
export const CLIPBOARD_VERSION = 1;
export const LABEL_PREFIX = 'Replayable step: ';
export const MAX_STEPS = 50;
export const MAX_BYTES = 200 * 1024;

export interface ClipboardStep {
  actionType: string;
  url: string | null;
  locatorType: string | null;
  locatorValues: string[];
  inputType: string | null;
  value: unknown;
  visualCheckData: unknown;
  frameChain?: unknown[];
  clickPoint?: Record<string, unknown>;
  byKind?: Record<string, unknown>;
  /** A fill entered with the keyboard: replayed key by key. */
  typed?: true;
  /** A typed fill that types over what the field holds instead of emptying it first. */
  typedOver?: true;
  inLayer?: true;
  /** what the code the step came from says about it (tests brought over from code) */
  code?: Record<string, unknown>;
}

export interface DecodedSteps {
  steps: ClipboardStep[];
  from: { url: string; title: string };
  /** The readable "Replayable step: …" lines, one per step when the text had them all. */
  labels: (string | null)[];
}

export type ClipboardErrorCode = 'NOT_STEPS' | 'VERSION' | 'TOO_LARGE' | 'TOO_MANY' | 'BAD_DATA' | 'EMPTY';
export class ClipboardError extends Error {
  code: ClipboardErrorCode;
  constructor(code: ClipboardErrorCode, message: string) { super(message); this.code = code; }
}

const DROPPED_DATA_KEY = /^(checkKey|stepToken)$|token|secret|password/i;
const PLACEHOLDER = /^\{\{\s*[A-Za-z_][\w.]*\s*\}\}$/;
const DATA_LINE = /replayable-steps:v(\d+):([A-Za-z0-9_-]*)/;

const isObj = (v: unknown): v is Record<string, any> => v != null && typeof v === 'object' && !Array.isArray(v);

function cleanData(data: unknown): unknown {
  if (!isObj(data)) return data ?? null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) if (!DROPPED_DATA_KEY.test(k)) out[k] = v;
  return out;
}

/** A step as the clipboard holds it, from a recorder action (camelCase) or a step row of
 *  GET /sessions/:id (snake_case). Fixed key order, so one step always encodes the same. */
export function clipboardStep(a: Record<string, any> = {}, opts: { inLayer?: boolean } = {}): ClipboardStep {
  const camel = 'actionType' in a;
  const locators: unknown[] = camel ? (Array.isArray(a.locatorValues) ? a.locatorValues : [])
    : [1, 2, 3, 4, 5, 6, 7].map(i => a[`locator_value_${i}`]);
  const step: ClipboardStep = {
    actionType: String((camel ? a.actionType : a.action_type) || ''),
    url: (a.url ?? null) || null,
    locatorType: (camel ? a.locatorType : a.locator_type) ?? null,
    locatorValues: locators.filter((v): v is string => typeof v === 'string' && !!v).slice(0, 7),
    inputType: (camel ? a.inputType : a.input_type) ?? null,
    value: a.value ?? null,
    visualCheckData: cleanData(camel ? a.visualCheckData : a.visual_check_data),
  };
  // A secret field keeps only its {{NAME}} placeholder, never what was typed.
  if (step.inputType === 'password' && step.value != null && !PLACEHOLDER.test(String(step.value))) step.value = null;
  const frameChain = camel ? a.frameChain : a.frame_chain;
  if (Array.isArray(frameChain) && frameChain.length) step.frameChain = frameChain;
  const clickPoint = camel ? a.clickPoint : a.click_point;
  if (isObj(clickPoint)) step.clickPoint = clickPoint;
  // Of what kind its element is, for a page that shows other data (backend lib/byKind.js cleans it).
  const byKind = camel ? a.byKind : a.by_kind;
  if (isObj(byKind)) step.byKind = byKind;
  // A fill entered with the keyboard (replayed key by key). The same key in both shapes.
  if (step.actionType === 'fill' && a.typed === true) step.typed = true;
  // And typed over what the field holds (`typed_over` on a row): only with `typed`, as every engine reads it.
  if (step.typed && (camel ? a.typedOver : a.typed_over ?? a.typedOver) === true) step.typedOver = true;
  // A step that came from code is found with the code's own locator until a run has read its
  // element: without it a copy would have nothing to look for.
  if (isObj(a.code)) step.code = a.code as Record<string, unknown>;
  const layer = opts.inLayer ?? a.inLayer;
  if (layer === true) step.inLayer = true;
  return step;
}

function utf8ToBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUtf8(b64: string): string {
  const std = b64.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(std + '='.repeat((4 - (std.length % 4)) % 4));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

/** A readable line for one clipboard step: the same words the recorder writes (stepWords.js). */
export function clipboardLabel(step: ClipboardStep): string {
  return stepSentence(step);
}

/** The text written to a clipboard for these steps. */
export function encodeSteps(steps: Record<string, any>[], from: { url?: string; title?: string } = {}): string {
  const list = (steps || []).map(s => clipboardStep(s));
  if (!list.length) throw new ClipboardError('EMPTY', 'There is no step to copy');
  if (list.length > MAX_STEPS) throw new ClipboardError('TOO_MANY', `At most ${MAX_STEPS} steps can be copied at once`);
  const payload = { v: CLIPBOARD_VERSION, steps: list, from: { url: String(from.url || ''), title: String(from.title || '') } };
  const text = [...list.map(s => LABEL_PREFIX + clipboardLabel(s)), `${CLIPBOARD_PREFIX}v${CLIPBOARD_VERSION}:${utf8ToBase64Url(JSON.stringify(payload))}`].join('\n');
  if (text.length > MAX_BYTES) throw new ClipboardError('TOO_LARGE', 'These steps are too large to copy; copy fewer at a time');
  return text;
}

/** Cheap check for a paste handler: does this text hold steps at all? */
export function looksLikeSteps(text: unknown): text is string {
  return typeof text === 'string' && text.includes(CLIPBOARD_PREFIX);
}

/** Steps from pasted text, or throws a ClipboardError: NOT_STEPS (no data line), VERSION
 *  (not v1), TOO_LARGE (over 200 KB), TOO_MANY (over 50 steps), BAD_DATA. Every step goes
 *  through clipboardStep again, so nothing a hand-edited text adds (an id, a secret) survives. */
export function decodeSteps(text: unknown): DecodedSteps {
  if (typeof text !== 'string' || !text.includes(CLIPBOARD_PREFIX)) throw new ClipboardError('NOT_STEPS', 'The clipboard does not hold Replayable steps. Copy a step in the Replayable Recorder first.');
  if (text.length > MAX_BYTES) throw new ClipboardError('TOO_LARGE', 'The pasted steps are larger than 200 KB');
  const m = text.match(DATA_LINE);
  if (!m) throw new ClipboardError('BAD_DATA', 'The pasted steps are incomplete');
  if (Number(m[1]) !== CLIPBOARD_VERSION) throw new ClipboardError('VERSION', `These steps were copied by a version of Replayable this page cannot read (format v${m[1]}). Reload this page and try again.`);
  let payload: any;
  try {
    const json = base64UrlToUtf8(m[2]);
    if (json.length > MAX_BYTES) throw new ClipboardError('TOO_LARGE', 'The pasted steps are larger than 200 KB');
    payload = JSON.parse(json);
  } catch (err) {
    if (err instanceof ClipboardError) throw err;
    throw new ClipboardError('BAD_DATA', 'The pasted steps are damaged. Copy them again.');
  }
  if (!isObj(payload) || payload.v !== CLIPBOARD_VERSION || !Array.isArray(payload.steps)) {
    throw new ClipboardError(isObj(payload) && payload.v !== CLIPBOARD_VERSION ? 'VERSION' : 'BAD_DATA', 'The pasted steps are not in a format this page can read');
  }
  if (payload.steps.length > MAX_STEPS) throw new ClipboardError('TOO_MANY', `At most ${MAX_STEPS} steps can be pasted at once`);
  if (!payload.steps.length) throw new ClipboardError('BAD_DATA', 'The pasted text holds no steps');
  const steps = payload.steps.map((s: unknown) => {
    if (!isObj(s) || typeof s.actionType !== 'string' || !s.actionType || (s.locatorValues != null && !Array.isArray(s.locatorValues))) {
      throw new ClipboardError('BAD_DATA', 'A pasted step is not readable');
    }
    return clipboardStep(s);
  });
  const from = isObj(payload.from) ? { url: String(payload.from.url || ''), title: String(payload.from.title || '') } : { url: '', title: '' };
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l.startsWith(LABEL_PREFIX)).map(l => l.slice(LABEL_PREFIX.length).trim());
  const labels = lines.length === steps.length ? lines.map(l => l || null) : steps.map(() => null);
  return { steps, from, labels };
}

/** Step kinds that act on one element: the only ones "Only if shown" means anything for
 *  (the runner's onlyIfShown.js has the same list). */
export const ELEMENT_STEP_KINDS = new Set([
  'click', 'element', 'fill', 'select', 'scroll', 'drag', 'drag-offset', 'press', 'hover', 'dblclick',
  'rightclick', 'check', 'upload', 'assert-element-visible', 'assert-text-visible',
]);

/** Can this step be marked "Only if shown"? An element kind with at least one locator. */
export function canBeOnlyIfShown(step: { actionType?: string; action_type?: string | null; locatorValues?: string[]; locator_value_1?: string | null; code?: { locator?: unknown } | null }): boolean {
  const type = step.actionType ?? step.action_type ?? '';
  if (!ELEMENT_STEP_KINDS.has(type)) return false;
  const locators = step.locatorValues ?? [step.locator_value_1];
  return locators.some(l => typeof l === 'string' && l.trim() !== '') || !!(step.code && step.code.locator);
}

/** A stored step row (GET /sessions/:id) as the insert-many endpoint takes it. */
export function rowToInsertAction(row: Record<string, any>): Record<string, any> {
  const step = clipboardStep(row);
  delete step.inLayer;
  return { ...step, ...(row.warn_only ? { warnOnly: true } : {}), ...(row.only_if_shown ? { onlyIfShown: true } : {}), ...(row.first_selector_only ? { firstSelectorOnly: true } : {}) };
}

/** Parses `?added=4-6` (the recorder's "record into" Stop) into a first and last step number. */
export function parseAddedRange(raw: string | null | undefined): { first: number; last: number } | null {
  const m = String(raw ?? '').trim().match(/^(\d{1,5})(?:-(\d{1,5}))?$/);
  if (!m) return null;
  const first = Number(m[1]);
  const last = m[2] != null ? Number(m[2]) : first;
  if (first < 1 || last < first || last - first > 500) return null;
  return { first, last };
}
