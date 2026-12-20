// In-page half of the agent, built from the Chrome extension's own source so the agent
// records an element exactly as the extension would: the same selector chain
// (src/selectors), the same input type and secret-field rules (recorder/ValueExtractor)
// and the same path pattern for a page load (services/NetworkCapture).
// Bundled into extension_page.js (next to this file) by scripts/build-agent-bundle.mjs;
// never edit the bundle, rebuild it.
import { generateSelectors } from '../../../../../replayable-recorder/src/selectors/SelectorGenerator.js';
import { withSelectorPass } from '../../../../../replayable-recorder/src/selectors/selectorPass.js';
import { generateAbsoluteXpath } from '../../../../../replayable-recorder/src/selectors/strategies/absoluteXpath.js';
import { resolvesTo } from '../../../../../replayable-recorder/src/selectors/uniquenessResolver.js';
import { selectorKind } from '../../../../../replayable-recorder/src/selectors/scoring.js';
import { allElementsDeep, queryDeep } from '../../../../../replayable-recorder/src/selectors/shadowQuery.js';
import { buildSpacingCheckAction, buildDesignCheckAction, elementSummary, describeElement, resolveClickTarget } from '../../../../../replayable-recorder/src/recorder/ActionBuilder.js';
import { detectInputType, secretFieldName } from '../../../../../replayable-recorder/src/recorder/ValueExtractor.js';
import { urlToPathPattern } from '../../../../../replayable-recorder/src/services/NetworkCapture.js';
import { placeholderFile } from '../../../../../replayable-recorder/src/replay/placeholderFiles.js';

const QUERY = [
  'a[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea', 'summary',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="button"]', '[role="link"]', '[role="checkbox"]', '[role="radio"]', '[role="switch"]',
  '[role="tab"]', '[role="menuitem"]', '[role="combobox"]', '[role="option"]',
  '[role="gridcell"]', 'td[data-date]', '[data-date]',
  '[draggable="true"]', '[role="slider"]',
].join(', ');
// Where a dragged element can be dropped is not something markup announces. These are the
// conventions that do, plus (dropTargets below) the containers that hold draggable items.
const DROP_QUERY = '[aria-dropeffect], [data-droppable], [data-rbd-droppable-id], [class*="dropzone" i], [class*="droppable" i]';

function dropTargets() {
  const out = new Set();
  try { for (const el of document.querySelectorAll(DROP_QUERY)) out.add(el); } catch { /* selector support */ }
  for (const item of document.querySelectorAll('[draggable="true"]')) {
    const holder = item.parentElement;
    if (!holder || holder === document.body) continue;
    out.add(holder);
    // Sibling containers of the same kind (the other columns of a board), empty ones included.
    for (const sib of holder.parentElement?.children || []) if (sib.tagName === holder.tagName && sib.className === holder.className) out.add(sib);
  }
  return out;
}

// What a design, spacing or visibility check may be about besides controls: headings,
// images, text blocks, landmarks, anything carrying a test attribute, and any element that
// holds text of its own. Only what is on screen now (the planner sees a screenshot of the
// viewport), and no more than MAX_CONTENT, so the list stays readable.
const CONTENT_QUERY = [
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'img', 'picture', 'figure', 'svg', 'p', 'label', 'li', 'td', 'th', 'dt', 'dd',
  'blockquote', 'nav', 'header', 'footer', 'main', 'aside', 'section', 'article',
  '[role="img"]', '[role="alert"]', '[role="status"]', '[role="dialog"]', '[role="heading"]',
  '[data-testid]', '[data-qa]', '[data-test]', '[data-cy]',
].join(', ');
const MAX_CONTENT = 60;
const NEVER_CONTENT = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HTML', 'BODY', 'HEAD', 'BR', 'HR']);

function onScreen(el) {
  const r = el.getBoundingClientRect();
  return r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth && r.width >= 4 && r.height >= 4;
}
function hasOwnText(el) {
  for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim()) return true;
  return false;
}
function isContent(el) {
  if (NEVER_CONTENT.has(el.tagName) || el.ownerSVGElement) return false;
  let hit = false;
  try { hit = el.matches(CONTENT_QUERY); } catch { hit = false; }
  return hit || hasOwnText(el);
}

function labelText(el) {
  const viaFor = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
  const label = viaFor || el.closest('label');
  return (label?.innerText || '').trim();
}

function visible(el) {
  const r = el.getBoundingClientRect();
  const cs = window.getComputedStyle(el);
  return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
}

// The agent's own cursor / highlight nodes (agent/ai_overlay.py) are not part of the page.
function isAgentUi(el) { return typeof el.id === 'string' && el.id.startsWith('__qaa_'); }

// Visible interactive elements, open shadow roots included, each with the selector chain
// the extension would record for it (best first, every entry verified to resolve to this
// element). An element nothing can address is left out: a step on it could not be replayed.
function describe(el, kind, selectors) {
  const type = (el.getAttribute('type') || '').toLowerCase();
  const checkable = el.tagName === 'INPUT' && (type === 'checkbox' || type === 'radio');
  const isFile = kind === 'file';
  // A secret field's content and a checkbox's "on" are not a name for the element.
  // A form control is known by its label (what a person would call it), then by what it
  // holds; `name` is the last resort so the planner and the operator never see a blank.
  const isControl = el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA';
  const text = ((isFile ? labelText(el) || el.getAttribute('name') || 'file upload' : '') || (isControl ? labelText(el) : el.innerText)
    || el.getAttribute('aria-label') || el.getAttribute('placeholder')
    || (secretFieldName(el) || checkable || isFile ? '' : el.value) || el.getAttribute('alt')
    || (isControl ? el.getAttribute('name') : '') || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  return {
    tag: el.tagName.toLowerCase(),
    type,
    role: el.getAttribute('role') || '',
    name: el.getAttribute('name') || '',
    id: el.id || '',
    aria_label: el.getAttribute('aria-label') || '',
    placeholder: el.getAttribute('placeholder') || '',
    text,
    checked: checkable ? !!el.checked : null,
    // What else the element is for, when its tag does not say: 'file' (upload target),
    // 'draggable', 'slider', 'drop-target', 'content' (not a control: for checks).
    kind,
    input_type: detectInputType(el),
    secret_name: secretFieldName(el),
    selector: selectors[0],
    selectors,
  };
}

// Building an element's selector chain checks every candidate against the whole page, which
// on a large page (a hotel site: ~180 controls) took ~37 s per scan in the cloud, and a turn
// scans two or three times. An element seen before keeps its chain while its first selector
// still finds exactly that element; only new or changed elements are worked out again. The
// cache lives in the page and is gone with it on a navigation.
const SELECTOR_CACHE = Symbol.for('replayable.agent.selectors');
function selectorsFor(el) {
  const cache = (window[SELECTOR_CACHE] ||= new WeakMap());
  const known = cache.get(el);
  if (known && known.length) {
    try { const found = queryDeep(String(known[0])); if (found.length === 1 && found[0] === el) return known; } catch { /* worked out again below */ }
  }
  let selectors = [];
  try { selectors = generateSelectors(el) || []; } catch { selectors = []; }
  if (selectors.length) cache.set(el, selectors); else cache.delete(el);
  return selectors;
}

// The LIST gives an element nothing was done with yet only its place in the page, which
// takes no time to work out. The full chain costs up to half a second an element on a large
// page (every candidate is checked against the whole page), and a list has hundreds: the
// first look at a hotel site's home page took 26 s, a furniture shop's 216 s, with nothing
// to see meanwhile. The chain is worked out for the ONE element a step is about, when the
// step is taken (`chainOf` below; loop.js asks before it acts or records), and an element
// that has one keeps it, so it is listed under the same name from then on.
// An element inside a web component has no such place (XPath does not reach in): its chain
// is worked out at once, as before.
function placeOf(el) {
  try { const at = generateAbsoluteXpath(el); return at && resolvesTo(at, el) ? at : null; } catch { return null; }
}
// The same element is known again by a number the list gives it, however the page moves
// around it in the seconds the AI takes to decide (a place alone would then name its
// neighbour: the "Add" button of the row above).
const ELEMENT_IDS = Symbol.for('replayable.agent.elements');
function idOf(el) {
  const known = (window[ELEMENT_IDS] ||= { next: 1, ids: new WeakMap(), byId: new Map() });
  let id = known.ids.get(el);
  if (!id) {
    id = known.next++;
    known.ids.set(el, id); known.byId.set(id, new WeakRef(el));
    if (known.byId.size > 20000) for (const [k, ref] of known.byId) if (!ref.deref()) known.byId.delete(k);
  }
  return id;
}
function listedAs(el) {
  const cache = window[SELECTOR_CACHE];
  if (!(cache && cache.has(el))) { const at = placeOf(el); if (at) return { selectors: [at], quick: { quick: true, uid: idOf(el) } }; }
  return { selectors: selectorsFor(el), quick: null };
}
// The full chain of an element of the list: the very element the list saw (by its number),
// or, when the page has drawn it anew, what now stands at the same place if it is the same
// kind of thing with the same name. null when it is gone: nothing is then done on a guess.
export function chainOf({ uid = null, selector = '', tag = '', text = '', kind = null } = {}) {
  let el = uid != null ? window[ELEMENT_IDS]?.byId.get(uid)?.deref() || null : null;
  if (!(el && el.isConnected)) {
    let found = [];
    try { found = queryDeep(String(selector)); } catch { found = []; }
    el = found.length === 1 ? found[0] : null;
    // a name that had a private value replaced ({{NAME}}) cannot be compared: the tag decides
    if (el && (el.tagName.toLowerCase() !== tag || (!String(text).includes('{{') && describe(el, kind, []).text !== text))) el = null;
  }
  if (!el) return null;
  const chain = selectorsFor(el);
  return chain.length ? chain : null;
}

// One pass: the page cannot change while the list is made, so what was asked of it once is
// not asked again (selectorPass.js).
export function listElements() { return withSelectorPass(listAll); }
function listAll() {
  const out = [];
  const listed = new Set();
  const listedControls = new Set();
  const drops = dropTargets();
  const all = allElementsDeep(document);
  for (const el of all) {
    let hit = false;
    try { hit = el.matches(QUERY); } catch { hit = false; }
    const isFile = el.tagName === 'INPUT' && (el.getAttribute('type') || '').toLowerCase() === 'file';
    const isDrop = drops.has(el);
    if (!(hit || isDrop) || isAgentUi(el)) continue;
    // A file input is usually hidden behind a styled button; it is still what an upload targets.
    if (!isFile && !visible(el)) continue;
    const { selectors, quick } = listedAs(el);
    if (selectors.length === 0) continue;
    const type = (el.getAttribute('type') || '').toLowerCase();
    const kind = isFile ? 'file' : el.getAttribute('draggable') === 'true' ? 'draggable'
      : (el.getAttribute('role') === 'slider' || type === 'range') ? 'slider' : (isDrop && !hit) ? 'drop-target' : null;
    listed.add(el);
    if (kind !== 'drop-target') listedControls.add(el);
    out.push({ index: out.length, ...describe(el, kind, selectors), ...(quick || {}) });
  }
  let content = 0;
  for (const el of all) {
    if (content >= MAX_CONTENT) break;
    if (listed.has(el) || isAgentUi(el) || !isContent(el) || !visible(el) || !onScreen(el)) continue;
    // Text inside a listed control is that control's caption, not an element of its own.
    let inControl = false;
    for (let cur = el.parentElement; cur && !inControl; cur = cur.parentElement) inControl = listedControls.has(cur);
    if (inControl) continue;
    const { selectors, quick } = listedAs(el);
    if (selectors.length === 0) continue;
    listed.add(el);
    content++;
    out.push({ index: out.length, ...describe(el, 'content', selectors), ...(quick || {}) });
  }
  return out;
}

// The element under a point of the window (CSS pixels), as the recorder would take a click
// there: the innermost element through open shadow roots, then the actionable element it
// belongs to (resolveClickTarget: the button around an icon, the link around a word).
// Same shape as a listElements entry plus `rect`; { frame: true } for a point inside an
// embedded frame (not recordable yet); null for nothing there or nothing that names it.
export function elementAt({ x, y }) {
  let el = document.elementFromPoint(x, y);
  for (let depth = 0; el && el.shadowRoot && depth < 20; depth++) {
    const inner = el.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === el) break;
    el = inner;
  }
  if (!el || isAgentUi(el) || el === document.documentElement || el === document.body) return null;
  if (el.tagName === 'IFRAME' || el.tagName === 'FRAME') return { frame: true };
  const target = resolveClickTarget(el);
  return described(target);
}

// The element that has the keyboard (through open shadow roots), as a listElements entry
// plus `editable` (text can be typed into it) and `value` (what it holds now); null when
// nothing on the page has the focus.
export function focusedElement() {
  let el = document.activeElement;
  for (let depth = 0; el && el.shadowRoot && el.shadowRoot.activeElement && depth < 20; depth++) el = el.shadowRoot.activeElement;
  if (!el || el === document.body || el === document.documentElement || isAgentUi(el)) return null;
  if (el.tagName === 'IFRAME' || el.tagName === 'FRAME') return { frame: true };
  const out = described(el);
  if (!out) return null;
  const type = (el.getAttribute('type') || 'text').toLowerCase();
  const textInput = el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && ['text', 'search', 'email', 'url', 'tel', 'password', 'number'].includes(type));
  const editable = !el.disabled && !el.readOnly && (textInput || el.isContentEditable);
  return { ...out, editable, value: editable ? (textInput ? el.value : el.innerText) : null };
}

function described(el) {
  if (!el || isAgentUi(el)) return null;
  const selectors = selectorsFor(el);
  if (!selectors.length) return null;
  const type = (el.getAttribute('type') || '').toLowerCase();
  const kind = el.tagName === 'INPUT' && type === 'file' ? 'file' : el.getAttribute('draggable') === 'true' ? 'draggable' : (el.getAttribute('role') === 'slider' || type === 'range') ? 'slider' : null;
  const r = el.getBoundingClientRect();
  return { index: -1, ...describe(el, kind, selectors), rect: { x: r.x, y: r.y, width: r.width, height: r.height } };
}

function resolve(selector) {
  const found = queryDeep(String(selector));
  if (!found.length) throw new Error(`no element for ${selector}`);
  return found[0];
}

// ElementInspector.getTreeSelector: the nth-of-type path from <body> a design check stores
// as `elementSelector` (older readers; the replay finds the element through the chain).
function treeSelector(el) {
  const parts = [];
  let current = el;
  while (current && current !== document.body) {
    const tag = current.tagName.toLowerCase();
    const parent = current.parentElement;
    if (!parent) break;
    const siblings = Array.from(parent.children).filter(c => c.tagName === current.tagName);
    parts.unshift(`${tag}${siblings.length > 1 ? `:nth-of-type(${siblings.indexOf(current) + 1})` : ''}`);
    current = parent;
  }
  return parts.join(' > ');
}

// A spacing check between two elements, built by the extension's own ActionBuilder from
// the measurement its SpacingMeasurer takes (gaps between the two boxes, in each direction).
export function spacingCheck({ first, second }) {
  const el1 = resolve(first), el2 = resolve(second);
  const rect1 = el1.getBoundingClientRect(), rect2 = el2.getBoundingClientRect();
  const spacing = { left: rect2.left - rect1.right, right: rect1.left - rect2.right, top: rect2.top - rect1.bottom, bottom: rect1.top - rect2.bottom };
  const end = (el) => ({ tag: el.tagName.toLowerCase(), id: el.id, text: String(el.innerText ?? el.textContent ?? '').slice(0, 200), node: el });
  const action = buildSpacingCheckAction({ element1: end(el1), element2: end(el2), spacing });
  return { inputType: action.inputType, visualCheckData: action.visualCheckData };
}

// A design check: this element is the page's rendering of that Figma design. The file is
// named when the caller knows it; without one the platform uses the file the project had
// before designs were named by link.
export function visualCheck({ figmaNodeId, figmaNodeName, figmaFileKey, figmaFileName, selector }) {
  const el = resolve(selector);
  const action = buildDesignCheckAction(
    { fileKey: figmaFileKey || null, fileName: figmaFileName || null, nodeId: figmaNodeId, nodeName: figmaNodeName || null },
    [{ node: el, selector: treeSelector(el), label: describeElement(elementSummary(el)) }],
  );
  return { inputType: action.inputType, visualCheckData: action.visualCheckData };
}

// The selectors of a chain that say WHAT the element is (a test attribute, an id, a label,
// its text) rather than WHERE it sits. A check that an element is gone can only stand on
// these: once the element is removed, a positional path points at whatever moved into its
// place, and the replay counts a visible match through any selector of the chain.
const STRUCTURAL = new Set(['positional', 'absolute', 'tag']);
export function namingSelectors(chain) {
  return (chain || []).filter(s => !/^\(.*\)\[\d+\]$/.test(String(s).trim()) && !STRUCTURAL.has(selectorKind(s)));
}

export { urlToPathPattern, placeholderFile };
