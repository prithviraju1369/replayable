// One run of the AI agent: open the address, then turn by turn look at the page, ask the
// planner for the next action, do it, check it worked, and record it as a test step, until
// the planner says the instruction is done, a limit is reached or the operator stops it.
// Then wait for the operator to save or discard. Ported from the Python agent (loop.py).
//
// The planner is passed in ({ plan(input), validate(input) }): in the product it asks the
// platform, which makes the model call with a key this machine never sees.
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { AgentBrowser, thumbnailOf } from './browser.js';
import { mapAction, nowMs, isSecretStep, secretValueFor, VARIABLE } from './actionMapper.js';
import * as net from './networkLog.js';
import { webAddress, commandFits, refusalFor } from './rules.js';
import { createGuide } from './guide.js';
import { firstOpen } from './checklist.js';
import { replaySteps, isCheck } from './replay.js';
import { engineReason } from './feedback.js';
import { checkSiteBlock, siteBlockMessage } from './siteBlock.js';      // [agent-guide] checklist, observation with state, feedback, stall control, skills
export { webAddress };      // addresses on the person's own network are allowed on purpose; only web pages, though

const NEEDS_ELEMENT = new Set(['click', 'dblclick', 'rightclick', 'hover', 'fill', 'select', 'check', 'upload', 'drag', 'drag-offset', 'assert-element-visible']);
// Checks on the page; the agent verifies each one holds before recording it.
const PAGE_ASSERTIONS = new Set(['assert-element-visible', 'assert-element-not-visible', 'assert-text-visible', 'assert-text-not-visible', 'assert-url-contains']);
const DESIGN_CHECKS = new Set(['spacing-check', 'visual-check']);
// Step kinds that can cause a page load. A load one of them causes is recorded as
// `wait-for-url`, not as a `navigate`: replaying an absolute address there would skip what
// the click does and pin the test to recorded ids.
const LOAD_CAUSING = new Set(['click', 'press', 'fill', 'select', 'check', 'dblclick']);
export const POST_LOAD_WAIT_MS = 2000;       // the pause the extension records after every page load
const FAILURE_WORDS = {
  element_not_found: 'The agent could not find or use the element it chose.',
  captcha_mfa: 'The page is asking for a captcha or a sign-in code.',
  unexpected_state: 'The action did not have the effect the agent expected.',
  action_failed: 'The agent could not carry out the step.',
};
// The turn a piece of work belongs to: { cut, group }. A turn that was cut short (Stop, the
// person taking control, a rewind) keeps running in the background until its model call
// returns; whatever it does after the cut is neither recorded nor shown. `group` ties each
// recorded step to the turn (or the person's input) that made it, for undo.
const turnStore = new AsyncLocalStorage();
const MAIN = Object.freeze({ cut: false, group: null });
// Steps that get no picture of their own in the review (nothing on the page changes).
const NO_SHOT = new Set(['storage-snapshot', 'wait']);
const PLAIN = { click: 'click', dblclick: 'double-click', rightclick: 'right-click', hover: 'point at', fill: 'type into', select: 'choose in', check: 'tick', press: 'press', scroll: 'scroll', navigate: 'open', upload: 'attach a file to', drag: 'drag', 'drag-offset': 'drag', 'wait-for-url': 'wait for the page', 'switch-tab': 'switch tab', 'close-tab': 'close tab' };
const firstLine = (v, n = 300) => { const s = String(v ?? '').split('\n').map(x => x.trim()).find(Boolean) || ''; return s.length > n ? `${s.slice(0, n)}…` : s; };

// Which of the sentences above fits an action that threw.
export function classifyError(message) {
  const m = String(message || '').toLowerCase();
  if (CAPTCHA_WORDS.some(w => m.includes(w))) return 'captcha_mfa';
  return /not found|no element|not visible|locator|selector|timeout|timed out/.test(m) ? 'element_not_found' : 'action_failed';
}

// What the person is told when a step did not work: the short sentence, then the REAL
// reason behind it. Both used to be thrown away (every thrown error became "could not find
// the element", and what the checking model saw was only used to pick a sentence), so a
// pause said that something went wrong and never what. `scrub` replaces private values.
export function failureMessage({ failure, error = '', observation = '' }, scrub = (t) => t) {
  const parts = [FAILURE_WORDS[failure] || FAILURE_WORDS.unexpected_state];
  const said = firstLine(scrub(String(error || '')));
  const seen = firstLine(scrub(String(observation || '')));
  if (said) parts.push(`The browser reported: ${said}${/[.!?…]$/.test(said) ? '' : '.'}`);
  if (seen) parts.push(`What the agent saw afterwards: ${seen}${/[.!?…]$/.test(seen) ? '' : '.'}`);
  return parts.join(' ');
}
const CAPTCHA_WORDS = ['captcha', 'recaptcha', 'verify you', 'mfa', 'two-factor', 'authentication code', 'sms code'];

// Something one side sets and the other waits for (resume, stop, save, discard).
export class Signal {
  constructor() { this.isSet = false; this.waiters = []; }
  set() { this.isSet = true; for (const w of this.waiters.splice(0)) w(); }
  clear() { this.isSet = false; }
  wait() { return this.isSet ? Promise.resolve() : new Promise(r => this.waiters.push(r)); }
}

// A Figma node id from what the instruction gave: the id itself ("12:345"), the form a URL
// carries ("12-345"), or a whole Figma URL with ?node-id=…
export function figmaNodeId(raw) {
  let text = String(raw || '').trim();
  try { text = decodeURIComponent(text); } catch { /* keep as typed */ }
  if (!text) return null;
  const m = /[?&]node-id=([^&#\s]+)/.exec(text);
  if (m) text = m[1];
  else if (/^https?:\/\//.test(text)) return null;
  return text.replace(/^(\d+)-(\d+)$/, '$1:$2');
}

// The Figma file a link names (figma.com/design/<key>/…, also /file/ and a branch), or null:
// a design check names its own file since 2026-12-21, a project keeps only the token.
export function figmaFileKey(raw) {
  const m = /figma\.com\/(?:design|file)\/([A-Za-z0-9]+)(?:\/branch\/([A-Za-z0-9]+))?/.exec(String(raw || ''));
  return m ? (m[2] || m[1]) : null;
}

const isCheckable = (elem) => !!elem && elem.tag === 'input' && (elem.type === 'checkbox' || elem.type === 'radio');

// The extension records a toggled checkbox / radio as `check` with the state it ended in,
// and everything else that is clicked as `click`. The planner may say either.
export function normalise(action, elem) {
  if (action.type === 'click' && isCheckable(elem)) return { ...action, type: 'check', value: (elem.type === 'radio' ? true : !elem.checked) ? 'true' : 'false' };
  if (action.type === 'check') {
    if (!isCheckable(elem)) return { ...action, type: 'click', value: null };
    const want = String(action.value).trim().toLowerCase() !== 'false';
    return { ...action, value: want || elem.type === 'radio' ? 'true' : 'false' };
  }
  return action;
}

// What a planner that is shown selectors (the first protocol) reads for an element the list
// names only by its place: its id or name, which say more than the place does. A hint for
// the model only; nothing is ever done with it.
const shownAs = (e) => (!e.quick ? e.selector : e.id ? `#${e.id}` : e.name ? `${e.tag}[name="${e.name}"]` : e.selector);

// The planner picks elements by index from the live list.
export function resolveElement(index, elements) {
  const i = Number.parseInt(index, 10);
  return index == null || !Number.isInteger(i) || !elements || i < 0 || i >= elements.length ? null : elements[i];
}

export function classifyFailure(observation) {
  const o = String(observation || '').toLowerCase();
  if (CAPTCHA_WORDS.some(w => o.includes(w))) return 'captcha_mfa';
  if (['not found', 'does not exist', 'no element'].some(w => o.includes(w))) return 'element_not_found';
  return 'unexpected_state';
}

// What the planner is told about the steps so far: enough to know what happened, never a
// cookie or stored value (a storage snapshot's contents stay out of the model's sight).
// The name of the test a `run-test` step runs ("start after a test"), quoted.
const runTestTitle = (a) => { try { return `"${String(JSON.parse(a.value).title || 'another test').slice(0, 100)}"`; } catch { return 'another test'; } };
export function historyForPlanner(actions) {
  return actions.map(a => ({
    sequence: a.sequence, actionType: a.actionType, url: a.url,
    ...(a.locatorValues?.[0] ? { selector: String(a.locatorValues[0]).slice(0, 200) } : {}),
    ...(a.actionType === 'run-test' ? { value: `already done before you started: the steps of the test ${runTestTitle(a)}` }
      : a.value != null && a.actionType !== 'storage-snapshot' ? { value: String(a.value).slice(0, 200) } : {}),
  }));
}

// Dates the planner may need ("book next weekend"), in the words date pickers use.
export function calendar(now = new Date()) {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const toFriday = ((5 - day.getDay() + 7) % 7) || 7;
  const friday = new Date(day); friday.setDate(day.getDate() + toFriday);
  const sunday = new Date(friday); sunday.setDate(friday.getDate() + 2);
  const long = (d) => d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  return { today: iso, next_weekend_checkin: long(friday), next_weekend_checkout: long(sunday) };
}

// A page can echo a private value back ("Signed in as ada@…"), and a selector built from
// that text would carry it into the recorded test. Such selectors are dropped from the
// chain (the others still find the element); names are shown with the value replaced.
// Positions are kept: the planner picks elements by their place in this list.
export function cleanElements(elements, scrub) {
  return elements.map((e) => {
    const all = Array.isArray(e.selectors) && e.selectors.length ? e.selectors : [e.selector];
    const clean = all.filter(sel => typeof sel === 'string' && !scrub.mentions(sel));
    // Every other text the page gave about the element (name, id, label, placeholder …) is
    // shown and can become a step's name, so each has the values replaced.
    const out = {};
    for (const [k, v] of Object.entries(e)) out[k] = typeof v === 'string' ? scrub(v) : v;
    // Nothing clean left: the element cannot be named safely, so it cannot be acted on.
    return { ...out, selectors: clean, selector: clean[0] || null };
  });
}

// Every private value of the run, replaced by its {{NAME}} wherever it would otherwise be
// kept or shown: a field's text read back for a check, the page outline, element names.
export function scrubber(variables) {
  const pairs = Object.entries(variables || {}).map(([name, value]) => [name, String(value)]).filter(([, v]) => v.length >= 3).sort((a, b) => b[1].length - a[1].length);
  const scrub = (text) => (typeof text !== 'string' || !pairs.length ? text : pairs.reduce((t, [name, value]) => t.split(value).join(`{{${name}}}`), text));
  // Whether a selector was built from a private value, in any of the forms selector
  // generators write it: as it is, CSS-escaped (ada\@example\.test), in another case, or
  // cut short (the first 8 characters are enough to count). Dropping a selector that only
  // looks like it is harmless: the chain has others.
  const bare = (t) => String(t).replace(/\\(.)/g, '$1').toLowerCase();
  const needles = pairs.flatMap(([, value]) => { const v = bare(value); return v.length > 8 ? [v, v.slice(0, 8)] : [v]; });
  scrub.mentions = (selector) => { const s = bare(selector); return needles.some(n => s.includes(n)); };
  return scrub;
}

// Runs the step. Returns the step's recorded value when only the page can tell it (where a
// scroll ended, which file an upload set, what a drag was dropped on).
// `privately`: the value is a private one (given by name, or a field the page marks as
// secret). It is set in one go, never shown being typed (browser.js fill).
async function execute(browser, action, elem, elements, typed, privately = false) {
  const t = action.type;
  const selector = elem ? elem.selector : null;
  if (NEEDS_ELEMENT.has(t) && !selector) throw new Error(`${t} requires element_index`);
  switch (t) {
    case 'navigate': await browser.navigate(webAddress(action.value)); return null;
    case 'click': await browser.click(elem); return null;
    case 'dblclick': await browser.dblclick(elem); return null;
    case 'rightclick': await browser.rightclick(elem); return null;
    case 'hover': await browser.hover(elem); return null;
    case 'check': await browser.check(elem, String(action.value).trim().toLowerCase() !== 'false'); return null;
    case 'fill': await browser.fill(elem, typed ?? String(action.value ?? ''), { atOnce: privately || typed != null }); return null;
    case 'select': await browser.select(elem, String(action.value ?? '')); return null;
    case 'press': {
      const key = String(action.value || '').trim();
      if (!key) throw new Error('press requires a key in value (Enter, Escape, ArrowDown, Control+a)');
      await browser.press(key, elem); return null;
    }
    case 'scroll': {
      const raw = String(action.value || '').trim().toLowerCase();
      const amount = raw === 'top' || raw === 'bottom' ? raw : Math.trunc(Number(raw || '600')) || 0;
      return JSON.stringify(await browser.scroll(amount, elem));
    }
    case 'upload': {
      const name = String(action.value || '').trim();
      if (!name) throw new Error('upload requires a file name in value (e.g. invoice.pdf)');
      return JSON.stringify(await browser.upload(elem, name));
    }
    case 'drag': {
      const target = resolveElement(action.target_index, elements);
      if (!target) throw new Error('drag requires target_index (the element to drop on); use drag-offset to move by pixels');
      await browser.drag(elem, target);
      return target.selector;      // the target is one selector in value, as the extension records it
    }
    case 'drag-offset': {
      const dx = Math.trunc(Number(action.delta_x) || 0), dy = Math.trunc(Number(action.delta_y) || 0);
      if (!dx && !dy) throw new Error('drag-offset requires delta_x / delta_y in pixels');
      await browser.dragBy(elem, dx, dy);
      return JSON.stringify({ deltaX: dx, deltaY: dy });
    }
    case 'wait': await browser.wait(Math.min(15000, Math.max(0, Math.trunc(Number(action.value || 500)) || 500))); return null;
    case 'switch-tab': await browser.switchToTab(Number(action.tab_index) || 0); return null;
    case 'close-tab': await browser.closeTab(action.tab_index != null ? Number(action.tab_index) : browser.currentTabIndex); return null;
    default: throw new Error(`The agent does not know the action "${t}"`);
  }
}

export async function runAgent({
  instruction, targetUrl, planner, emit = async () => {},
  resume = new Signal(), confirm = new Signal(), reject = new Signal(), stop = new Signal(),
  notes = [], variables = {}, maxSteps = 25, maxRetries = 3, maxDurationMs = 30 * 60 * 1000,
  onAction = null, onStep = null, figmaNode = null, browser = null, browserOptions = {},
  // `control`: where the person's newer commands reach this run (commands.js
  // createRunControls → signals.control); `onRemove(clientIds)`: steps taken out of the
  // recording (undo, rewind), for the platform's copy; `stepShots`: each recorded step's event
  // carries a small picture of the page right after it.
  control = null, onRemove = null, stepShots = true,
  // "Start after a test" (owner 2026-12-14): { sessionId, title, steps, variables, privateNames } from
  // the platform. Its steps are run first in this browser by the replay engine and the run goes on
  // from the page they end on; the test keeps ONE step for it (`run-test`), then only its own steps.
  startAfter = null,
}) {
  const pre = startAfter && Array.isArray(startAfter.steps) && startAfter.steps.length ? startAfter : null;
  let preStep = null;
  // Its private values (a saved password): typed by the replay, never shown to the model or the person.
  const prePrivate = pre ? Object.fromEntries((pre.privateNames || []).filter(n => pre.variables?.[n] != null).map(n => [n, String(pre.variables[n])])) : {};
  // Its values travel with its steps only (replay.js withExpanded): never in the run's own named values.
  const expandFor = () => (pre && preStep ? { [preStep.clientId]: { title: pre.title, steps: pre.steps, variables: pre.variables || {} } } : null);
  // What the model is asked to do: the instruction, and that the first part is done already.
  const task = pre ? `${instruction}\n\n[Already done in this browser before you started: the ${pre.steps.length} steps of the existing test "${pre.title}" were run, and the page is as they left it. Do NOT do those steps again (do not open the start address again, do not sign in again). Do and check only what the instruction asks beyond that, starting from the page as it is now.]` : instruction;
  // After Stop (or the person taking control, or a rewind), the turn that was cut short keeps
  // running in the background until its model call returns: it must neither act on the page
  // nor show anything more (`cut`, the turn's own flag, see turnStore).
  const cut = () => !!turnStore.getStore()?.cut;
  const rawEmit = emit;
  emit = async (type, payload) => { if (cut()) return; return rawEmit(type, payload); };
  const actions = [];
  // ── what the person can do while the run goes on (undo, reopen, rewind, continue, replay,
  // take control): see `handler` below. `phase`: where the run is (rules.js phaseAfter).
  let phase = 'starting';
  const interrupt = new Signal(), handback = new Signal();
  let interruptReq = null, replaying = null, personCount = 0, personLog = null;
  const groupOf = new Map(), labelOf = new Map(), byPerson = new Set();
  const secrets = {};      // the private values typed into secret fields, by their {{NAME}}: a replay types them
  const agentNotices = []; // for a planner without the checklist protocol: said once among its operator notes
  let topSeq = 0;
  // A headless browser is the cloud's (the desktop app's is visible): it decides which honest ways
  // forward a refused site is told about.
  const remoteBrowser = browserOptions?.headless === true;
  let siteChecked = null;      // the address whose page was last looked at for a refusal or a cover
  let turn = 0, done = false, tokens = 0;
  const started = Date.now();
  // Actions the planner was sure of beyond the first ("then"), carried out without asking it
  // again while the page goes as expected (`takeQueued`). Anything else empties it: a pause,
  // a note from the person, an interrupt, an action that did not cleanly succeed, a new page,
  // a panel opening or closing, an element no longer there.
  let queued = null;
  const layerSig = (v) => (v?.layer ? `${v.layer.kind}|${v.layer.label || ''}|${v.layer.modal ? 1 : 0}` : '');
  function takeQueued(pin, seen, elements) {
    const q = queued; queued = null;
    if (!q || !q.actions.length || notes.length !== q.notes || (pin.notices || []).length) return null;
    if (b.currentUrl !== q.url || layerSig(seen) !== q.layer || !/^[^\n]*: succeeded\./.test(String(pin.lastResult || ''))) return null;
    const [next, ...rest] = q.actions;
    let action = next.action;
    if (next.selector) {
      const at = elements.findIndex(e => e.selector === next.selector);
      if (at < 0) return null;
      action = { ...action, element_index: at };
    }
    if (next.target) {
      const at = elements.findIndex(e => e.selector === next.target);
      if (at < 0) return null;
      action = { ...action, target_index: at };
    }
    if (rest.length) queued = { ...q, actions: rest };
    return { reasoning: '', plan: `Planned with the previous action: ${action.type}.`, item: q.item, action, done: !rest.length && q.done, hitl_required: false, hitl_reason: null, queued: true, tokens: 0 };
  }
  const timeLeft = () => Date.now() - started < maxDurationMs;
  const b = browser || new AgentBrowser({ ...browserOptions, onScreenshot: (shot) => emit('SCREENSHOT', { data_url: shot, source: 'action' }) });
  // Never a number twice, even after steps were taken out (a check names a step by it).
  const map = (step, extra = {}) => mapAction(step, { sequence: Math.max(actions.length, topSeq) + 1, ...extra });
  const scrub = scrubber({ ...prePrivate, ...variables });
  // Selectors of fields that were given a private value: nothing read back from them is kept.
  const privateFields = new Set();

  // `mapped` is what the run keeps, shows and feeds back to the model. A typed secret rides
  // only on the copy sent to the platform (`secretValue`, as the extension sends it), which
  // stores it encrypted on the test and strips it from the step.
  // `group`: what made the step (undo takes a group out together); `label`: the element's
  // name as shown; `by`: 'person' for a step the person did while in control. The event
  // also carries `shot`, a small picture of the page right after the step (the review).
  async function log(mapped, secret = null, { final = false, group = null, label = null, by = null } = {}) {
    if (cut() && !final) return;
    actions.push(mapped);
    topSeq = Math.max(topSeq, Number(mapped.sequence) || 0);
    groupOf.set(mapped.clientId, group || turnStore.getStore()?.group || 'main');
    if (label) labelOf.set(mapped.clientId, String(label).slice(0, 80));
    if (by) byPerson.add(mapped.clientId);
    if (secret != null) { const m = VARIABLE.exec(String(mapped.value || '')); if (m) secrets[m[1]] = String(secret); }
    if (onAction) { try { await onAction(secret ? { ...mapped, secretValue: secret } : mapped); } catch { /* the caller queues and retries; the run keeps its copy */ } }
    const shot = stepShots && !NO_SHOT.has(mapped.actionType) ? await b.thumbnail().catch(() => null) : null;
    await emit('ACTION_LOGGED', { ...mapped, ...(label ? { label: labelOf.get(mapped.clientId) } : {}), ...(by ? { by } : {}), ...(shot ? { shot } : {}) });
  }

  // A recorded step in a few plain words, for what the planner is told ("click on "Sign in"").
  const describeStep = (a) => {
    const label = labelOf.get(a.clientId);
    const shown = a.value != null && !/^\{\{/.test(String(a.value)) && ['fill', 'select', 'press', 'navigate', 'assert-text-visible', 'assert-url-contains'].includes(a.actionType) ? ` (${String(a.value).slice(0, 60)})` : '';
    return `${PLAIN[a.actionType] || a.actionType}${label ? ` "${label}"` : ''}${a.actionType === 'navigate' ? ` ${String(a.url || '').slice(0, 80)}` : shown}`;
  };
  // Said to the planner on its next turn (the checklist protocol's notices, else once among its operator notes).
  const notify = (text) => { if (guide) guide.notify(text); else agentNotices.push(text); };
  const sayNote = (text) => { if (control?.say) control.say(text); else { notes.push(text); rawEmit('OPERATOR_NOTE', { text }); } };

  // Steps taken out of the recording, here and on the platform. `silent`: the event that
  // says so is the caller's (REWOUND).
  async function removeSteps(ids, reason, { silent = false } = {}) {
    if (!ids.length) return;
    const gone = new Set(ids);
    for (let k = actions.length - 1; k >= 0; k--) if (gone.has(actions[k].clientId)) actions.splice(k, 1);
    if (onRemove) { try { await onRemove([...ids]); } catch { /* the platform keeps it; the save removes what the run does not have */ } }
    if (!silent) await rawEmit('ACTIONS_REMOVED', { clientIds: [...ids], reason });
  }

  // A step the page or the agent itself produced (no element, no planner).
  async function record(step, url, at = null) {
    const last = actions.length ? actions[actions.length - 1].capturedAt : 0;
    await log(map(step, { url, capturedAt: Math.max(at ?? nowMs(), last + 1) }));
  }

  // The agent cannot go on by itself and hands over to the operator. `kind` says why:
  // blocked (captcha, MFA, something the planner will not guess), step_failed, check (a check
  // that is not true now). The operator continues (optionally after a note the planner reads
  // on its next turn) or stops the run and reviews what is recorded.
  // → { acted }: the person did steps themselves during the pause (showed the agent an element).
  // A takeover or a rewind asked for during the pause ends it; what follows is theirs to say.
  async function pause(reason, kind) {
    queued = null;
    if (cut()) return { acted: false };
    let shot = null; try { shot = await b.screenshot(); } catch { /* page gone */ }
    // Cleared BEFORE the operator is told: an answer that arrives while the event is still
    // being delivered must not be wiped.
    resume.clear();
    const was = phase, before = personCount;
    phase = 'paused';
    await emit('HITL_MID', { reason: reason || 'The agent needs your help to continue.', kind, step: turn + 1, screenshot: shot });
    await Promise.race([resume.wait(), stop.wait(), interrupt.wait()]);
    if (phase === 'paused') phase = was;
    if (interruptReq && !resume.isSet && !stop.isSet) return { acted: personCount > before };
    await inputsIdle();
    await emit('RESUMED', { stopped: stop.isSet });
    return { acted: personCount > before };
  }
  const sentence = (why) => why.charAt(0).toUpperCase() + why.slice(1);

  async function storageSnapshot(checkpoint, opts = {}) {
    const snap = { ...(await b.storageSnapshot()), checkpoint };
    await log(map({ type: 'storage-snapshot', _payload: snap }, { url: b.currentUrl }), null, opts);
  }

  // The selector chain of an element that should no longer be shown. It is not in the
  // current element list (that only holds what is visible), so the planner points at the
  // recorded step that last touched it (ref_sequence). Only the selectors that NAME the
  // element are kept: a positional one would point at whatever took its place.
  async function goneChain(action, elem) {
    let chain = [];
    if (action.ref_sequence != null) for (const a of actions) if (a.sequence === Number(action.ref_sequence) && a.locatorValues?.length) chain = [...a.locatorValues];
    if (!chain.length && elem) chain = [...(elem.selectors || [])];
    return chain.length ? b.namingSelectors(chain) : [];
  }

  // Whether a page check is true right now, judged by the replay engine itself, and the
  // engine's own sentence when it is not.
  async function assertionHolds(action, elem) {
    const text = String(action.value || '').replace(/\s+/g, ' ').trim();
    switch (action.type) {
      case 'assert-element-not-visible': {
        const chain = await goneChain(action, elem);
        if (!chain.length) return [false, 'assert-element-not-visible requires ref_sequence: a recorded step on an element that a test attribute, id, label or text identifies'];
        return b.elementNotVisible(chain);
      }
      case 'assert-text-not-visible': return text ? b.textNotVisible(text) : [false, 'assert-text-not-visible requires the text in value'];
      case 'assert-element-visible': return elem ? b.elementVisible(elem) : [false, 'assert-element-visible requires element_index'];
      case 'assert-text-visible': return text ? b.textVisible(text) : [false, 'assert-text-visible requires the text in value'];
      default: {
        const fragment = String(action.value || '').trim();
        return fragment ? b.urlContains(fragment) : [false, 'assert-url-contains requires the URL fragment in value'];
      }
    }
  }

  // The step for a network check, or why it cannot be recorded. Like every check it is only
  // recorded when it is true now.
  async function networkCheck(action, calls) {
    let spec, anchor;
    if (action.type === 'assert-network-request') {
      const call = Number.isInteger(action.request_index) ? calls[action.request_index] : null;
      const event = call ? b.network.event(call.event_id) : null;
      if (!event) return [null, 'assert-network-request requires request_index (a line of NETWORK CALLS)'];
      const status = await b.waitForStatus(event);
      if (status == null) return [null, `no response yet for ${event.method} ${call.url_pattern}`];
      const expected = action.expected_status != null ? Number(action.expected_status) : null;
      if (expected != null && expected !== status) return [null, `${event.method} ${call.url_pattern} answered ${status}, not ${expected}`];
      anchor = net.anchorFor(event.started_at, actions);
      spec = net.requestSpec(call, event, anchor, expected);
    } else {
      const pattern = String(action.value || '').trim();
      if (!pattern) return [null, 'assert-network-not-called requires a URL pattern in value (e.g. */api/orders*)'];
      anchor = net.latestTrigger(actions);
      const made = b.network.calledSince(pattern, action.method, anchor ? anchor.capturedAt : 0);
      if (made.length) return [null, `${made[0].method} ${pattern} was called (${made.length}×) since step ${anchor ? anchor.sequence : 1}`];
      spec = net.notCalledSpec(pattern, action.method, anchor);
    }
    return [map({ type: action.type, _payload: spec }, { url: b.currentUrl, capturedAt: net.checkCapturedAt(anchor, actions) }), ''];
  }

  // The step for a spacing or Figma check, or why it cannot be recorded.
  async function designCheck(action, elem, elements) {
    if (!elem) return [null, `${action.type} requires element_index`];
    let built;
    if (action.type === 'spacing-check') {
      const other = resolveElement(action.target_index, elements);
      if (!other || other === elem) return [null, 'spacing-check requires target_index: the second element to measure to'];
      built = await b.spacingCheck(elem.selector, other.selector);
    } else {
      const nodeId = figmaNodeId(action.value);
      if (!nodeId) return [null, 'visual-check requires the Figma link of the design in value (figma.com/design/…?node-id=12-345)'];
      if (!figmaNode) return [null, 'design checks need the platform: no Figma lookup is available for this run'];
      // The file comes from the link; an id alone is read from the file the project had before
      // designs were named by link, and the platform says so when it has none.
      const fileKey = figmaFileKey(action.value);
      let node;
      try { node = await figmaNode(nodeId, fileKey); } catch (err) { return [null, `Figma design ${nodeId} could not be read for this project: ${err.message}${fileKey ? '' : ' Give the whole Figma link of the design (figma.com/design/…?node-id=…), not the id alone.'}`]; }
      built = await b.visualCheck(nodeId, node?.name || node?.document?.name || null, elem.selector, fileKey);
    }
    return [map({ type: action.type }, { url: b.currentUrl, visualCheckData: built.visualCheckData }), ''];
  }

  // What the page did in answer to the step just logged, in the order the extension records
  // it: the native dialogs the step opened, then the page load it caused.
  async function recordPageReactions(causedLoad) {
    for (const d of b.consumeDialogs()) { const { at, ...payload } = d; await record({ type: 'dialog', _payload: payload }, b.currentUrl, at); }
    const committedAt = b.consumePageLoadTime();
    const loaded = b.consumePageLoad();
    if (loaded && causedLoad) {
      await record({ type: 'wait-for-url', value: await b.pathPattern(loaded) }, loaded, Number.isInteger(committedAt) ? committedAt : null);
      await record({ type: 'wait', value: String(POST_LOAD_WAIT_MS) }, loaded);
    }
  }

  // Did the step do something? A changed address or a page load says yes without asking
  // anyone; otherwise the validator model looks at the page, up to `maxRetries` times.
  // → [worked, kind of failure, what the validator saw]. The observation is kept: it is
  // the only account of WHY, and the pause shows it to the person.
  async function worked(shown, urlBefore) {
    let observation = '';
    for (let i = 0; i < maxRetries; i++) {
      if (b.currentUrl !== urlBefore || b.loadedUrl) return [true, null, ''];
      if (i === 0) await emit('STATUS', { state: 'checking', step: turn + 1 });      // said on the live view; not a step
      const r = await planner.validate({ intendedAction: shown, screenshot: await b.screenshot(), pageOutline: scrub(await b.outline()) });
      tokens += r.tokens || 0;
      if (r.success) return [true, null, ''];
      observation = r.observation || '';
      if (i < maxRetries - 1) await b.wait(600);
    }
    return b.currentUrl !== urlBefore ? [true, null, ''] : [false, classifyFailure(observation), observation];
  }

  // ── [agent-guide] begin ──
  // One primitive step done and recorded the way the branch at the end of `oneTurn` records
  // it, for the guide and its skills: no model is asked and nothing pauses here. `verify`
  // (optional) answers a reason when the step had no effect; the step is then not recorded.
  // The list names an element nothing was done with yet by its place in the page, which
  // costs nothing to work out (vendor/entry.js). A step is taken and recorded with the full
  // selector chain, exactly as the extension records it: worked out here, for the one
  // element the step is about, BEFORE the step (after it the element may be gone). A selector
  // that spells out a private value is dropped, as cleanElements does for the list. An
  // element that is no longer on the page is marked `moved`: nothing is done on a guess.
  async function withChain(elem) {
    if (!elem || !elem.quick) return elem;
    const chain = await b.chainOf(elem);
    const clean = (chain || []).filter(sel => typeof sel === 'string' && !scrub.mentions(sel));
    if (clean.length) { elem.selectors = clean; elem.selector = clean[0]; } else if (!chain) elem.moved = true;
    elem.quick = false;
    return elem;
  }
  const MOVED = 'the page changed and that element is no longer where it was';

  // Waits for a page the step may have opened. Said to the person only when it lasts: most
  // clicks open nothing and are over in a third of a second.
  async function settled() {
    const said = setTimeout(() => { emit('STATUS', { state: 'loading', step: turn + 1 }).catch(() => {}); }, 1200);
    try { await b.settle(); } finally { clearTimeout(said); }
  }
  async function perform(action, elem, elements, typed = undefined, verify = null, { by = null } = {}) {
    // a turn cut short (Stop, a takeover, a rewind) does nothing more on the page
    if (cut()) return { ok: false, error: 'The run was stopped.' };
    await withChain(elem); await withChain(resolveElement(action.target_index, elements));
    if (elem?.moved) return { ok: false, error: MOVED };
    const t = action.type, urlBefore = b.currentUrl, capturedAt = nowMs(), tabBefore = b.currentTabIndex;
    let recordedValue = null;
    try { recordedValue = await execute(b, action, elem, elements, typed, isSecretStep(action, elem)); } catch (err) { return { ok: false, error: String(err?.message || err || '') }; }
    if (LOAD_CAUSING.has(t)) await settled();
    const why = verify ? await verify() : null;
    if (why) { b.consumeDialogs(); b.consumePageLoad(); return { ok: false, noEffect: true, error: why }; }
    const step = { ...action };
    if (recordedValue != null) step.value = recordedValue;
    if (t === 'switch-tab' || t === 'close-tab') { const to = action.tab_index != null ? Number(action.tab_index) : b.currentTabIndex; step._payload = { from_tab_index: tabBefore, to_tab_index: to, tab_index: to, url: b.currentUrl, reason: t }; }
    if (isSecretStep(action, elem) && elem) privateFields.add(elem.selector);
    await log(map(step, { url: t === 'navigate' ? (action.value || urlBefore) : urlBefore, selectors: elem ? elem.selectors : null, element: elem, capturedAt }), secretValueFor(action, elem, typed), { label: elem?.text || null, by });
    await recordPageReactions(LOAD_CAUSING.has(t));
    return { ok: true };
  }
  // Only with a platform that speaks protocol 2 (its planner has `goals`); otherwise the run is exactly as before.
  let guide = null;
  // ── [agent-guide] end ──

  let limit = maxSteps;      // the turn budget; `continue` after the review raises it

  // A tab the page opened is followed, and recorded as the extension records it.
  async function followNewTab() {
    const [tabOpened, tabUrl] = b.consumeNewTabFlag();
    if (!tabOpened) return;
    const from = b.currentTabIndex, to = b.tabCount - 1;
    await b.switchToTab(to);
    await log(map({ type: 'switch-tab', tab_index: to, _payload: { from_tab_index: from, to_tab_index: to, tab_index: to, url: tabUrl || '', reason: 'opened' } }, { url: b.currentUrl }));
  }
  async function snapshotOnNavigation() { if (b.currentUrl !== prevUrl) { await storageSnapshot('navigation'); prevUrl = b.currentUrl; } }

  // ── The person's corrections ──────────────────────────────────────────────────────────
  // Commands arrive at any moment (commands.js passes the newer ones to `handler.handle`).
  // Undo and reopen are done at once, one after another; taking control and rewinding are
  // asked of the loop (`interruptReq`), which cuts the turn going on and does them between
  // turns; continue and a rewind from the review leave the review; a replay runs beside the
  // review and any other command cancels it. Each answers a refusal when it does not fit.
  const refuse = (c, message) => rawEmit(c.cmd === 'input' ? 'INPUT_REFUSED' : 'COMMAND_REFUSED', { cmd: c.cmd, ...(c.kind ? { kind: c.kind } : {}), message });
  let commandChain = Promise.resolve(), inputChain = Promise.resolve(), inputsWaiting = 0;
  const recentInputs = [];
  const serial = (fn) => { const p = commandChain.then(fn); commandChain = p.catch(() => {}); return p; };
  function inputsIdle() { return inputChain; }
  const requestInterrupt = (req) => { interruptReq = req; interrupt.set(); };
  const replayVariables = () => ({ ...secrets, ...variables });
  // Every private value the run knows, including those typed by the person during take control.
  const privateValues = () => ({ ...prePrivate, ...secrets, ...variables });
  const scrubAll = (text) => scrubber(privateValues())(text);
  const readable = (err) => engineReason(String(err?.message || err || '')).replace(/\.$/, '');

  const handler = {
    // A resume while the person drives the browser hands it back.
    takes: (c) => c.cmd === 'resume' && phase === 'takeover',
    // Any command but another replay cancels the replay going on.
    any: (c) => { if (replaying && c.cmd !== 'replay') replaying.abort(); },
    handle: (c) => turnStore.run(MAIN, () => dispatch(c)),
  };
  function dispatch(c) {
    const cmd = c.cmd === 'resume' ? 'handback' : c.cmd;
    if (phase === 'busy') return refuse(c, 'Wait a moment: the browser is being put back.');
    if (!commandFits(cmd, phase)) return refuse(c, refusalFor(cmd, phase));
    switch (cmd) {
      case 'undo': return serial(undo);
      case 'reopen': return serial(() => reopen(c));
      case 'takeover': case 'rewind':
        if (interruptReq) return refuse(c, 'Wait a moment: the last thing you asked for is still being done.');
        return requestInterrupt({ ...c, kind: cmd });
      case 'continue':
        if (interruptReq) return refuse(c, 'Wait a moment: the last thing you asked for is still being done.');
        if (!timeLeft()) return refuse(c, "The run's time limit is reached, so it cannot go on. Save or discard the steps.");
        return requestInterrupt({ kind: 'continue', note: c.note || null });
      case 'replay':
        if (replaying) return refuse(c, 'A replay is already going.');
        return startReplay(c);
      case 'handback': if (c.note) sayNote(c.note); handback.set(); return null;
      case 'input': return queueInput(c);
      default: return refuse(c, 'Unknown command');
    }
  }
  const detach = control?.attach ? control.attach(handler) : null;

  // undo: the last recorded step goes, with every step the same turn (or the same input of
  // the person) produced. The opening steps cannot be undone; the page stays as it is.
  async function undo() {
    let i = actions.length - 1;
    while (i >= 0 && groupOf.get(actions[i].clientId) === 'end') i -= 1;
    const group = i >= 0 ? groupOf.get(actions[i].clientId) : 'start';
    if (group === 'start') return refuse({ cmd: 'undo' }, 'There is no step to undo: the first steps open the page.');
    const gone = actions.filter(a => groupOf.get(a.clientId) === group);
    await removeSteps(gone.map(a => a.clientId), 'undo');
    const main = gone.find(a => !['storage-snapshot', 'wait', 'wait-for-url', 'dialog'].includes(a.actionType)) || gone[0];
    notify(`The person undid your last step (${describeStep(main)}): it is not in the test. Do it differently or redo it correctly. The page was not changed back: look at it as it is now.`);
    if (guide) await guide.recount();
    return null;
  }

  async function reopen(c) {
    if (!guide || !guide.items().length) return refuse(c, 'This run has no checklist.');
    const why = await guide.reopen(c.item, c.reason || '');
    return why ? refuse(c, why) : null;
  }

  // rewind: the step `req.to` and every later one are wrong. The kept steps are replayed by
  // the replay engine in a fresh context and the agent goes on there; on failure nothing
  // changes (the steps and the page are as they were). → true when it was put back.
  async function rewind(req) {
    const idx = actions.findIndex(a => a.clientId === req.to);
    if (idx < 0) { await refuse({ cmd: 'rewind' }, 'That step is not in the recording.'); return false; }
    if (idx === 0) { await refuse({ cmd: 'rewind' }, preStep ? `The first step runs the test “${pre.title}” the run starts after: rewind to a later step, or discard the run.` : 'The first step opens the page: rewind to a later step, or discard the run.'); return false; }
    const kept = actions.slice(0, idx), dropped = actions.slice(idx);
    const was = phase;
    phase = 'busy';
    await rawEmit('REWINDING', { to: req.to, kept: kept.length });
    let restored = null, why = '';
    try {
      restored = await replaySteps(kept, { browser: b.browser, variables: replayVariables(), keep: true, viewport: b.options?.viewport || null, onContext: b.onContext, follow: (p) => b.live?.follow(p).catch(() => {}), expand: expandFor() });
      const typeOf = new Map(kept.map(a => [a.clientId, a]));
      const bad = restored.results.find(r => r.status === 'failed' && !isCheck(typeOf.get(r.clientId)?.actionType));
      if (bad) {
        const at = kept.findIndex(a => a.clientId === bad.clientId);
        why = preStep && bad.clientId === preStep.clientId ? `the test “${pre.title}” it starts after did not replay (${bad.error || 'it failed'})` : `step ${at + 1} (${describeStep(kept[at])}) did not replay: ${bad.error || 'it failed'}`;
        await restored.context?.close().catch(() => {});
        restored = null;
      }
    } catch (err) { restored = null; why = readable(err); }
    if (!restored) {
      b.live?.follow(b.page).catch(() => {});
      phase = was;
      await rawEmit('REWIND_FAILED', { to: req.to, message: scrubAll(`The browser could not be put back: ${why}. The steps are as they were.`) });
      return false;
    }
    await b.adopt(restored.context, restored.page);
    await removeSteps(dropped.map(a => a.clientId), 'rewind', { silent: true });
    siteChecked = null; prevUrl = b.currentUrl;
    if (req.note) sayNote(req.note);
    notify(`The person rewound the test: step ${idx + 1} (${describeStep(dropped[0])}) was wrong, so it and everything after it are no longer in the test. The browser was put back to the state before that step by replaying the ${kept.length} kept steps.${req.note ? ' Read OPERATOR NOTES for what to do instead.' : ''} Continue from the page as it is now.`);
    if (guide) await guide.rewound();
    phase = was === 'review' ? 'review' : 'running';
    await rawEmit('REWOUND', { to: req.to, kept: kept.length, clientIds: dropped.map(a => a.clientId), url: b.currentUrl });
    try { await rawEmit('SCREENSHOT', { data_url: await b.screenshot(), url: b.currentUrl }); } catch { /* the next turn shows it */ }
    return true;
  }

  // What the loop was asked to do between turns.
  async function handleInterrupt() {
    queued = null;
    const req = interruptReq; interruptReq = null; interrupt.clear();
    if (!req) return;
    if (req.kind === 'takeover') return takeover();
    if (req.kind === 'rewind' && !(await rewind(req)) && !stop.isSet) {
      // The run stays paused with its steps as they were; the person decides.
      await pause('The browser could not be put back to that step (see above), so nothing changed. Continue to let the agent go on from the page as it is, take control, or stop and review.', 'rewind_failed');
    }
    return null;
  }

  // takeover: the agent waits; what the person clicks and types (input) is recorded as steps.
  async function takeover() {
    phase = 'takeover'; handback.clear(); resume.clear();
    const did = []; personLog = did;
    let shot = null; try { shot = await b.screenshot(); } catch { /* page gone */ }
    await emit('HITL_MID', { reason: 'You have control of the browser. What you click and type is recorded as steps of the test. Hand back to let the agent go on.', kind: 'takeover', step: turn + 1, screenshot: shot });
    await Promise.race([handback.wait(), stop.wait(), interrupt.wait()]);
    await inputsIdle();
    personLog = null;
    phase = 'running';
    await emit('RESUMED', { stopped: stop.isSet, kind: 'takeover' });
    if (did.length) notify(`The person took control of the browser and did these steps themselves (they are recorded in the test): ${did.map((w, i) => `${i + 1}) ${w}`).join('; ')}. Continue from the page as it is now; do not repeat them.`);
    else notify('The person took control of the browser for a while and handed it back without recording anything. Look at the page as it is now.');
  }

  function queueInput(c) {
    const now = Date.now();
    while (recentInputs.length && now - recentInputs[0] > 1000) recentInputs.shift();
    if (recentInputs.length >= 10 || inputsWaiting >= 20) return refuse(c, 'Too much at once: wait for the browser to catch up.');
    recentInputs.push(now); inputsWaiting += 1;
    inputChain = inputChain.then(() => personInput(c)).catch(() => {}).finally(() => { inputsWaiting -= 1; });
    return null;
  }

  // One input of the person, done and recorded through the same path as the agent's steps
  // (perform → log), on the element under the point / with the keyboard, with the
  // recorder's selector chain. During an agent's pause (not a takeover) a click shows the
  // agent the right element ("show me").
  async function personInput(c) {
    if (phase !== 'takeover' && phase !== 'paused') return refuse(c, refusalFor('input', phase));
    const showMe = phase === 'paused' || c.show === true;
    const n = ++personCount;
    let r;
    try { r = await turnStore.run({ cut: false, group: `person:${n}` }, () => doInput(c)); } catch (err) { r = { ok: false, message: readable(err) }; }
    if (!r.ok) return rawEmit('INPUT_FAILED', { kind: c.kind, message: r.message });
    await rawEmit('INPUT_DONE', { kind: c.kind, what: r.what });
    if (personLog) personLog.push(r.what);
    if (showMe && r.element) {
      const item = guide ? firstOpen(guide.items()) : null;
      notify(`The person did ${r.what}: that is the right element for ${item ? `item ${item.id} "${String(item.text).slice(0, 80)}"` : 'what you were trying to do'}.`);
    }
    return null;
  }

  async function doInput(c) {
    const named = (el) => `"${String(el.text || el.aria_label || el.placeholder || el.tag || 'the element').slice(0, 60)}"`;
    const done = async (r, what, element = null) => {
      if (!r.ok) return { ok: false, message: `That did not work: ${readable(r.error)}.` };
      await followNewTab();
      await snapshotOnNavigation();
      return { ok: true, what, element };
    };
    if (c.kind === 'click') {
      // The live picture is the whole window, scaled: a fraction of it is that fraction of the window.
      const vp = b.viewport();
      const hit = await b.elementAt(Math.round(c.x * vp.width), Math.round(c.y * vp.height));
      if (!hit) return { ok: false, message: 'There is nothing there a step can be recorded on.' };
      if (hit.frame) return { ok: false, message: 'That is inside an embedded frame, which cannot be recorded yet.' };
      const [elem] = cleanElements([hit], scrub);
      if (!elem.selector) return { ok: false, message: 'That element can only be named by a private value, so it cannot be recorded.' };
      const action = normalise({ type: 'click' }, elem);
      return done(await perform(action, elem, [elem], undefined, null, { by: 'person' }), `${action.type === 'check' ? (action.value === 'false' ? 'untick' : 'tick') : 'click'} ${named(elem)}`, elem);
    }
    if (c.kind === 'scroll') return done(await perform({ type: 'scroll', value: String(c.dy) }, null, [], undefined, null, { by: 'person' }), `scroll ${c.dy > 0 ? 'down' : 'up'}`);
    const f = await b.focusedElement();
    const [elem] = f && !f.frame ? cleanElements([f], scrub) : [null];
    const field = elem?.selector && f.editable ? elem : null;
    if (c.kind === 'type' || (c.kind === 'key' && c.key === 'Backspace' && field)) {
      if (!field) return { ok: false, message: f?.frame ? 'The field is inside an embedded frame, which cannot be recorded yet.' : 'Click the field to type in first.' };
      const before = String(f.value ?? '');
      // An ordinary field that holds a private value (filled with a {{NAME}}) is never
      // the base of a step in clear text: the person clears it and types the whole value, or
      // leaves it to the agent.
      const privates = Object.values(privateValues()).map(v => String(v ?? '')).filter(v => v.length >= 3);
      // (A password box is fine: its value is recorded as {{NAME}} and kept only as the step's secret.)
      if (!field.secret_name && (privateFields.has(field.selector) || privates.some(v => before.includes(v))))
        return { ok: false, message: 'That field holds a private value, so typing into it from here is not recorded. Leave it to the agent, or use a {{NAME}} value in the instruction.' };
      const value = c.kind === 'type' ? before + c.text : before.slice(0, -1);
      // Typing into the same field again: one fill with the whole value, as the recorder keeps it.
      const last = actions[actions.length - 1];
      if (last && last.actionType === 'fill' && byPerson.has(last.clientId) && (last.locatorValues || [])[0] === field.selector) await removeSteps([last.clientId], 'merged');
      const variable = Object.entries(variables).find(([, v]) => String(v) === value)?.[0];
      const action = { type: 'fill', value, ...(variable ? { variable } : {}) };
      return done(await perform(action, field, [field], variable ? value : undefined, null, { by: 'person' }), `typed into ${named(field)}`, field);
    }
    const target = elem?.selector ? elem : null;
    return done(await perform({ type: 'press', value: c.key }, target, target ? [target] : [], undefined, null, { by: 'person' }), `press ${c.key}${target ? ` in ${named(target)}` : ''}`, target);
  }

  // replay (in the review): the kept steps in a fresh context, as a saved test runs them.
  function startReplay(c) {
    const ac = new AbortController();
    const left = new Set(c.exclude || []);
    const kept = actions.filter(a => !left.has(a.clientId));
    let passed = 0, failed = 0;
    const job = (async () => {
      await rawEmit('REPLAY_STARTED', { total: kept.length });
      try {
        await replaySteps(kept, { browser: b.browser, variables: replayVariables(), keep: false, signal: ac.signal, onContext: b.onContext, expand: expandFor(),
          follow: (p) => b.live?.follow(p).catch(() => {}), thumbnail: (p) => thumbnailOf(p, { scale: 0.3 }),
          onStep: async (r) => {
            if (ac.signal.aborted) return;
            if (r.status === 'failed') failed += 1; else if (r.status === 'passed') passed += 1;
            await rawEmit('REPLAY_STEP', { clientId: r.clientId, status: r.status, ...(r.error ? { error: scrubAll(r.error) } : {}), ...(r.shot ? { shot: r.shot } : {}) });
          } });
        await rawEmit('REPLAY_DONE', { passed, failed, ...(ac.signal.aborted ? { cancelled: true } : {}) });
      } catch (err) {
        if (ac.signal.aborted) await rawEmit('REPLAY_DONE', { passed, failed, cancelled: true });
        else await rawEmit('REPLAY_FAILED', { message: `The replay could not run: ${scrubAll(readable(err))}.` });
      } finally {
        if (phase !== 'ended') b.live?.follow(b.page).catch(() => {});
      }
    })();
    replaying = { abort: () => ac.abort(), done: job };
    job.finally(() => { if (replaying?.done === job) replaying = null; });
    return null;
  }
  async function stopReplay() { const r = replaying; if (r) { r.abort(); await r.done.catch(() => {}); } }

  // "Start after a test": its steps are run here first, as a run of the saved test will run them (the
  // replay engine, in a context of this browser), and the run goes on in that context. The recording's
  // first step is the one step that names it. A step of it that fails, a check included (the page is
  // not where that test says it should be, and a run of the new test would fail there too), ends
  // the run before anything is recorded, with the step and the reason.
  async function startAfterTest() {
    await emit('PRETEST_STARTED', { title: pre.title, session_id: pre.sessionId, steps: pre.steps.length });
    preStep = {
      sequence: 1, actionType: 'run-test', url: null, locatorType: null, locatorValues: [], inputType: null,
      value: JSON.stringify({ sessionId: pre.sessionId, title: pre.title }), visualCheckData: null,
      capturedAt: nowMs(), arrivalIndex: 1, clientId: randomUUID().replace(/-/g, ''), source: 'agent',
    };
    const ac = new AbortController();
    const onStop = () => ac.abort();
    const watchStop = setInterval(() => { if (stop.isSet) onStop(); }, 300);
    let failed = null, restored = null;
    try {
      restored = await replaySteps([preStep], {
        browser: b.browser, variables: replayVariables(), keep: true, viewport: b.options?.viewport || null, onContext: b.onContext, signal: ac.signal,
        follow: (p) => b.live?.follow(p).catch(() => {}), expand: expandFor(),
        onPart: async (r) => {
          if (r.status === 'failed' && !failed) { failed = { k: r.k, error: r.error, check: r.check }; ac.abort(); }
          await rawEmit('PRETEST_STEP', { n: r.k, of: r.of, status: r.status });
        },
      });
    } catch (err) {
      if (!failed && !stop.isSet) failed = { k: null, error: readable(err) };
    } finally { clearInterval(watchStop); }
    if (stop.isSet && !failed) { await restored?.context?.close().catch(() => {}); throw new Error(`Stopped while “${pre.title}” was running first. Nothing was recorded.`); }
    if (failed || !restored?.page) {
      await restored?.context?.close().catch(() => {});
      const where = failed?.k ? `its ${failed.check ? 'check at step' : 'step'} ${failed.k} ${failed.check ? 'was not true' : 'did not work'} (${scrubAll(failed.error || 'it failed')})` : scrubAll(failed?.error || 'its steps did not finish');
      throw new Error(`The test “${pre.title}” did not get through, so nothing was recorded: ${where}. Run that test on its own to see why, or choose another start.`);
    }
    await b.adopt(restored.context, restored.page);
    await log(preStep, null, { group: 'start', label: pre.title });
    await emit('PRETEST_DONE', { title: pre.title, steps: pre.steps.length, url: b.currentUrl });
  }

  let launched = false, prevUrl = null;
  try {
    await emit('RUN_STARTED', { instruction, target_url: targetUrl, step_limit: maxSteps, max_duration_seconds: Math.round(maxDurationMs / 1000), ...(pre ? { start_after: pre.title } : {}) });
    if (!browser) await b.launch();
    launched = true;

    // The opening navigation is a recorded step, exactly like the extension's first
    // `navigate`: the replay starts on a blank page otherwise.
    if (pre) await startAfterTest();
    else {
      targetUrl = webAddress(targetUrl);
      const nav = map({ type: 'navigate', value: targetUrl }, { url: targetUrl, capturedAt: nowMs() });
      await b.navigate(targetUrl);
      await log(nav, null, { group: 'start' });
    }
    b.consumePageLoad(); b.consumeDialogs();      // a dialog raised while the first page loads has no step to follow
    await storageSnapshot('start', { group: 'start' });
    prevUrl = b.currentUrl;
    await emit('SCREENSHOT', { data_url: await b.screenshot() });
    // [agent-guide] the instruction becomes a checklist before the first turn
    if (typeof planner.goals === 'function') { guide = createGuide({ b, planner, emit, pause, scrub, privateFields, cleanElements, perform, addTokens: (n) => { tokens += n; }, instruction: task, notes, variables, actions, stop, startUrl: b.currentUrl, calendar, isCut: cut }); await guide.begin(); }

    // One turn. Returns 'done' when the planner says the instruction is fulfilled, 'stop'
    // when the operator ended a pause by stopping.
    const oneTurn = async () => {
      const loggedBefore = actions.length;
      await followNewTab();

      // Is the site refusing or hiding its page from this browser? Checked once per address,
      // said to the person with the honest ways forward, and they decide whether to go on.
      if (b.currentUrl && b.currentUrl !== siteChecked) {
        siteChecked = b.currentUrl;
        const block = await checkSiteBlock(b.page);
        if (block) {
          await emit('SITE_BLOCKED', { ...block, url: b.currentUrl, remote: !!remoteBrowser });
          await pause(siteBlockMessage(block, { remote: !!remoteBrowser }), 'site_blocked');
          if (stop.isSet || cut()) return 'stop';
        }
      }
      // Listing a large page takes seconds: the person watching is told what is going on.
      await emit('STATUS', { state: 'reading', step: turn + 1 });
      const screenshot = await b.screenshot();
      // Cleaned once, here, so the planner, the events and the recorded step all get the same:
      // names with private values replaced, and no selector that spells one out.
      const elements = cleanElements(await b.elements(), scrub);
      const seen = guide ? await guide.look(elements) : null;      // [agent-guide] the same elements with their state
      const snap = await b.storageSnapshot();
      const calls = b.network.recent(actions);
      await emit('SCREENSHOT', { data_url: screenshot, step: turn + 1, url: b.currentUrl });
      // The model call can take a long while, and nothing moves on the page meanwhile: the
      // person watching is told that the agent is thinking (the live view's caption).
      await emit('STATUS', { state: 'thinking', step: turn + 1 });

      const pin = guide ? guide.planInput(seen) : {};      // [agent-guide] observation, checklist, result of the last action
      const response = (guide && takeQueued(pin, seen, elements)) || await planner.plan({
        instruction: task, screenshot, elements: elements.map(e => ({ index: e.index, tag: e.tag, type: e.type, text: scrub(e.text), selector: shownAs(e), checked: e.checked, kind: e.kind, secret_name: e.secret_name })),
        history: historyForPlanner(actions), networkCalls: calls, operatorNotes: [...notes, ...agentNotices.splice(0)], variables: Object.keys(variables),
        storageContext: { cookies: snap.cookies.map(c => ({ name: c.name, domain: c.domain })), local_storage_keys: Object.keys(snap.local_storage) },
        activeTab: { index: b.currentTabIndex, url: b.currentUrl, tab_count: b.tabCount, ...calendar() },
        ...pin, ...(guide ? { canQueue: true } : {}),
      });
      tokens += response.tokens || 0;
      // The actions after the first: kept with the selector of their element, so they are found
      // again in the next turn's list (its numbers can differ).
      if (!response.queued && Array.isArray(response.then) && response.then.length && !response.hitl_required) {
        const sel = (i) => (Number.isInteger(Number(i)) ? elements[Number(i)]?.selector || null : null);
        const acts = response.then.map(a => ({ action: a, selector: a.element_index != null ? sel(a.element_index) : null, target: a.target_index != null ? sel(a.target_index) : null }));
        if (acts.every(a => (a.action.element_index == null || a.selector) && (a.action.target_index == null || a.target))) {
          queued = { actions: acts, url: b.currentUrl, layer: layerSig(seen), item: response.item ?? null, done: response.done === true, notes: notes.length };
          response.done = false;      // done once the queue is through
        }
      }
      // The answer came after this turn was cut short: it is not acted on.
      if (cut()) return null;
      await emit('THINKING', { reasoning: response.reasoning, plan: response.plan, step: turn + 1, step_limit: limit, tokens });
      if (onStep) { try { await onStep(); } catch { /* metering is best-effort */ } }

      if (response.hitl_required) {
        const { acted } = await pause(response.hitl_reason || '', 'blocked');
        if (stop.isSet || cut()) return 'stop';
        // The person showed the agent what to do meanwhile: the planned action is out of date.
        if (acted) { turn += 1; await emit('STEP_DONE', { step: turn, recorded: actions.length - loggedBefore }); return null; }
      }

      // An element with no selector left (see cleanElements) counts as not chosen: the step
      // then fails in the open and the operator decides.
      const picked = await withChain(resolveElement(response.action.element_index, elements));
      await withChain(resolveElement(response.action.target_index, elements));
      if (picked?.moved && guide) {
        guide.notify(`Nothing was done this turn: ${MOVED} (element ${response.action.element_index}). Choose again from ELEMENTS as it is now.`);
        turn += 1; await emit('STEP_DONE', { step: turn, recorded: actions.length - loggedBefore });
        return null;
      }
      const elem = picked && picked.selector ? picked : null;
      let action = normalise(response.action, elem);
      // A value the operator supplied by name: the real text is typed, the step keeps {{NAME}}.
      let typed;
      const named = action.type === 'fill' ? VARIABLE.exec(String(action.value || '')) : null;
      if (named) {
        if (Object.hasOwn(variables, named[1])) { typed = String(variables[named[1]]); action = { ...action, variable: named[1] }; }
        else { await pause(`The agent wanted to type {{${named[1]}}}, but no value with that name was given for this run. Stop and start again with it, or tell the agent what to do instead.`, 'blocked'); if (cut()) return null; turn += 1; await emit('STEP_DONE', { step: turn, recorded: actions.length - loggedBefore }); return null; }
      }
      const secret = isSecretStep(action, elem);
      await emit('EXECUTING', { step: turn + 1, action_type: action.type, element_index: action.element_index ?? null, selector: elem ? elem.selector : '', element_text: elem ? elem.text : '', value: secret ? '[MASKED]' : (action.value ?? null) });

      // The extension records the URL the interaction happened on, not where it led.
      const urlBefore = b.currentUrl, capturedAt = nowMs(), tabBefore = b.currentTabIndex;
      const t = action.type;

      // [agent-guide] skills and plain interactions are done (and recorded) by the guide; checks stay below
      const guided = guide ? await guide.act({ response, action, elem, elements, typed, secret }) : false;
      if (guided) { /* done, or refused and said so to the planner */ } else
      if (t === 'assert-cookie' || t === 'assert-storage') {
        const scope = action.storage_scope || 'localStorage';
        const exists = t === 'assert-cookie' ? await b.cookieIs(action.storage_key, action.expected_value ?? null) : await b.storageIs(scope, action.storage_key, action.expected_value ?? null);
        const payload = t === 'assert-cookie' ? { name: action.storage_key, exists, expectedValue: action.expected_value ?? null } : { scope, key: action.storage_key, exists, expectedValue: action.expected_value ?? null };
        await log(map({ ...action, _payload: payload }, { url: urlBefore, capturedAt }));
      } else if (net.NETWORK_CHECKS.has(t) || DESIGN_CHECKS.has(t)) {
        let mapped, why;
        try { [mapped, why] = net.NETWORK_CHECKS.has(t) ? await networkCheck(action, calls) : await designCheck(action, elem, elements); } catch (err) { mapped = null; why = String(err.message || err); }
        if (mapped) await log(mapped); else await pause(sentence(why), 'check');
      } else if (PAGE_ASSERTIONS.has(t)) {
        // A check is only worth recording when it is true now: one that fails here would
        // fail every replay. The operator decides what happens next.
        const [holds, why] = await assertionHolds(action, elem);
        if (!holds) await pause(scrub(sentence(why)), 'check');
        else {
          const step = { ...action, ...(typeof action.value === 'string' ? { value: scrub(action.value) } : {}) };
          let chain = null;
          const onElement = t === 'assert-element-visible';
          // What the extension stores is the element's value or text; never a secret's, and
          // never a private value that happens to be showing in it.
          if (onElement) { step.value = elem.secret_name || privateFields.has(elem.selector) ? null : scrub(await b.elementText(elem)); chain = elem.selectors; }
          else if (t === 'assert-element-not-visible') { step.value = null; chain = await goneChain(action, elem); }
          await log(map(step, { url: urlBefore, selectors: chain, element: onElement ? elem : null, capturedAt }));
        }
      } else {
        let recordedValue = null, ok = true, failure = null, error = '', observation = '';
        // The real error is kept: "could not find the element" was said for every
        // failure, an address the agent may not open included.
        if (cut()) return null;
        try { recordedValue = await execute(b, action, elem, elements, typed, secret); } catch (err) { ok = false; error = String(err?.message || err || ''); failure = classifyError(error); }
        if (ok) {
          if (LOAD_CAUSING.has(t)) await settled();
          // The validator model never sees a credential.
          [ok, failure, observation] = await worked(secret ? { ...action, value: '[MASKED]' } : action, urlBefore);
        }
        if (!ok) {
          b.consumeDialogs(); b.consumePageLoad();
          // A typed private value can be quoted back in an error: both texts are scrubbed.
          const clean = (text) => { const out = scrub(text); return secret && typed ? String(out).split(String(typed)).join('[MASKED]') : out; };
          await pause(failureMessage({ failure, error, observation }, clean), 'step_failed');
        } else {
          const step = { ...action };
          if (recordedValue != null) step.value = recordedValue;
          if (t === 'switch-tab' || t === 'close-tab') {
            const to = action.tab_index != null ? Number(action.tab_index) : b.currentTabIndex;
            step._payload = { from_tab_index: tabBefore, to_tab_index: to, tab_index: to, url: b.currentUrl, reason: t };
          }
          // navigate records its destination, like the extension's navigate action
          if (secret && elem) privateFields.add(elem.selector);
          const mapped = map(step, { url: t === 'navigate' ? (action.value || urlBefore) : urlBefore, selectors: elem ? elem.selectors : null, element: elem, capturedAt });
          await log(mapped, secretValueFor(action, elem, typed), { label: elem?.text || null });
          await recordPageReactions(LOAD_CAUSING.has(t));
        }
      }

      if (cut()) return null;
      await snapshotOnNavigation();
      turn += 1;
      await emit('STEP_DONE', { step: turn, recorded: actions.length - loggedBefore });
      return response.done ? 'done' : null;
    };

    // Stop is obeyed at once, not at the end of the turn: a turn can spend a long time
    // waiting for the model or for a page, and the person pressing Stop must not have to.
    // The turn that was cut short records nothing more (its `cut`); what it had already
    // recorded stays for the review. Taking control and rewinding cut the turn the same way,
    // and are done between turns. After the review the person may let the run go on
    // (`continue`, or a rewind from the review): the loop starts again with the steps kept.
    const STOPPED = Symbol('stopped'), INTERRUPTED = Symbol('interrupted');
    let ended;
    for (;;) {
      phase = 'running';
      while (turn < limit && timeLeft() && !stop.isSet) {
        if (interruptReq) { await handleInterrupt(); continue; }
        if (interrupt.isSet) interrupt.clear();
        const ctx = { cut: false, group: `turn:${turn + 1}` };
        const running = turnStore.run(ctx, oneTurn);
        const outcome = await Promise.race([running, stop.wait().then(() => STOPPED), interrupt.wait().then(() => INTERRUPTED)]);
        if (outcome === STOPPED || outcome === INTERRUPTED) { ctx.cut = true; running.catch(() => {}); if (outcome === STOPPED) break; continue; }
        if (outcome === 'done') { done = true; break; }
        if (outcome === 'stop') break;
      }

      ended = stop.isSet ? 'stopped' : !timeLeft() ? 'time' : done ? 'done' : 'step_limit';
      phase = 'review';
      await storageSnapshot('end', { final: true, group: 'end' }).catch(() => {});
      if (guide) await guide.finish().catch(() => {});      // [agent-guide] the checklist as it ended, for the review
      await emit('HITL_REVIEW', { summary: { step_count: turn, action_count: actions.length, elapsed_ms: Date.now() - started, ended, step_limit: limit, tokens } });

      // The operator saves or discards (a discard wins when both arrive), or lets it go on.
      let again = null;
      while (!again) {
        const r = await Promise.race([reject.wait().then(() => 'reject'), confirm.wait().then(() => 'confirm'), interrupt.wait().then(() => 'again')]);
        if (r !== 'again') break;
        const req = interruptReq; interruptReq = null; interrupt.clear();
        if (!req || (req.kind !== 'continue' && req.kind !== 'rewind')) continue;
        await stopReplay();
        if (req.kind === 'rewind' && !(await rewind(req))) { phase = 'review'; continue; }
        again = req;
      }
      if (!again) break;
      // Going on: the closing snapshot was not the end after all.
      await removeSteps(actions.filter(a => groupOf.get(a.clientId) === 'end').map(a => a.clientId), 'continue');
      if (again.kind === 'continue') {
        if (again.note) sayNote(again.note);
        notify(`The person looked at the recorded steps and asked you to go on${again.note ? ' (read OPERATOR NOTES)' : ''}. The steps so far are kept in the test: do not repeat them.`);
      }
      stop.clear(); resume.clear(); done = false;
      limit = turn + Math.max(limit - turn, 10);
      phase = 'running';
      await emit('CONTINUED', { step_limit: limit, steps_left: limit - turn, step: turn });
    }
    phase = 'ended';
    await stopReplay();
    return { saved: !reject.isSet, actions, turns: turn, ended, tokens };
  } finally {
    phase = 'ended';
    detach?.();
    await stopReplay().catch(() => {});
    if (launched || browser) await b.close();
  }
}
