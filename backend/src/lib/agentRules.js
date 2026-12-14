// COPY of runner/src/agent/rules.js. Do not edit: change the original and run
// `node scripts/sync-agent-rules.mjs`.
// The AI agent's small rules, in ONE place: what a private value may be called, which
// addresses it may open, what a run needs to start, the commands a person may send, and
// what is kept of each thing the agent reports. Pure, no imports, so the runner, the CLI,
// the desktop app, the backend and the dashboard can all use the very same text.
//
// This file is the original. backend/src/lib/agentRules.js and
// frontend/src/lib/agentRules.js are copies (those packages cannot import this one);
// runner/src/agent/rules.test.js fails when a copy differs. Change it here, then run
// `node scripts/sync-agent-rules.mjs`.

export const VARIABLE_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
export const isVariableName = (name) => typeof name === 'string' && VARIABLE_NAME.test(name);
export const VARIABLE_NAME_HELP = 'use capital letters, digits and underscores, starting with a letter (LOGIN_PASSWORD)';
export const MAX_VARIABLES = 30;
export const MAX_INSTRUCTION = 4000;

// An address the agent may open: a web page and nothing else (file:, chrome:, data: and
// javascript: are refused; the model chooses where to navigate). Returns the address as
// the browser will use it; throws with a sentence a person can read.
export function webAddress(raw) {
  let url;
  try { url = new URL(String(raw ?? '').trim()); } catch { throw new Error('That is not a full web address. It should look like https://your-site.example/page'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(`The agent only opens web pages, so the address must begin with http:// or https:// (not ${url.protocol})`);
  return url.href;
}

// What a run needs before it can start, cleaned. Throws with a sentence a person can read.
export function cleanStart(input) {
  const c = input && typeof input === 'object' ? input : {};
  const instruction = String(c.instruction ?? '').trim().slice(0, MAX_INSTRUCTION);
  if (!instruction) throw new Error('Tell the agent what to do');
  // "Start after a test": that test's steps run first in the assistant's browser and the run goes on
  // from the page they end on, so no address is asked (its first step opens one).
  const startAfter = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(c.startAfter ?? '')) ? String(c.startAfter).toLowerCase() : null;
  const targetUrl = startAfter ? null : webAddress(c.targetUrl);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(c.projectId ?? ''))) throw new Error('Choose a project to save the test in');
  const given = c.variables && typeof c.variables === 'object' && !Array.isArray(c.variables) ? Object.entries(c.variables) : [];
  const variables = {};
  for (const [name, value] of given.filter(([, v]) => v != null && String(v) !== '').slice(0, MAX_VARIABLES)) {
    if (!isVariableName(name)) throw new Error(`"${name}" cannot be used as a name: ${VARIABLE_NAME_HELP}`);
    variables[name] = String(value).slice(0, 2000);
  }
  return { instruction, targetUrl, projectId: String(c.projectId), variables, ...(startAfter ? { startAfter } : {}) };
}

// What the person watching may tell a run, cleaned; null for anything else.
//   stop | resume {note?} | note {text} | confirm {exclude?} | reject      (from the start)
//   undo                         take the last recorded step (and its turn's others) out
//   reopen {item, reason?}       a ticked checklist item is open again
//   rewind {to, note?}           this step and every later one are wrong: back to before it
//   continue {note?}             after the review: the agent goes on with the steps kept
//   replay {exclude?}            in the review: replay the kept steps in a fresh browser
//   takeover | handback {note?}  the person drives the browser, then gives it back
//   input {kind: click {x, y, show?} | type {text} | key {key} | scroll {dy}}
//                                x, y: fractions 0–1 of the live picture
export const COMMANDS = ['stop', 'resume', 'note', 'confirm', 'reject', 'undo', 'reopen', 'rewind', 'continue', 'replay', 'takeover', 'handback', 'input'];
export const INPUT_KEYS = ['Enter', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace'];
export const MAX_TYPED = 500;
const CLIENT_ID = /^[0-9a-f]{32}$/;
const clientIds = (v) => (Array.isArray(v) ? v : []).filter(x => typeof x === 'string' && CLIENT_ID.test(x)).slice(0, 2000);
export function cleanCommand(c) {
  if (!c || typeof c !== 'object' || !COMMANDS.includes(c.cmd)) return null;
  const text = (v, n = 1000) => String(v ?? '').trim().slice(0, n);
  const withNote = (cmd, v) => { const t = text(v); return t ? { cmd, note: t } : { cmd }; };
  switch (c.cmd) {
    case 'note': { const t = text(c.text); return t ? { cmd: 'note', text: t } : null; }
    case 'resume': case 'continue': case 'handback': return withNote(c.cmd, c.note);
    case 'confirm': return { cmd: 'confirm', exclude: clientIds(c.exclude) };
    case 'replay': return { cmd: 'replay', exclude: clientIds(c.exclude) };
    case 'reopen': {
      const item = Number(c.item);
      if (!Number.isInteger(item) || item < 1 || item > 99) return null;
      const reason = text(c.reason, 300);
      return reason ? { cmd: 'reopen', item, reason } : { cmd: 'reopen', item };
    }
    case 'rewind': return typeof c.to === 'string' && CLIENT_ID.test(c.to) ? { ...withNote('rewind', c.note), to: c.to } : null;
    case 'input': return cleanInput(c);
    default: return { cmd: c.cmd };
  }
}
function cleanInput(c) {
  const fraction = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 ? v : null);
  switch (c.kind) {
    case 'click': {
      const x = fraction(c.x), y = fraction(c.y);
      return x == null || y == null ? null : { cmd: 'input', kind: 'click', x, y, ...(c.show === true ? { show: true } : {}) };
    }
    case 'type': {
      // Typed as it is (spaces count), without control characters, and not too much at once.
      const t = typeof c.text === 'string' ? c.text.replace(/[\u0000-\u001f\u007f]/g, '') : '';
      return t && t.length <= MAX_TYPED ? { cmd: 'input', kind: 'type', text: t } : null;
    }
    case 'key': return INPUT_KEYS.includes(c.key) ? { cmd: 'input', kind: 'key', key: c.key } : null;
    case 'scroll': {
      const dy = Math.trunc(Number(c.dy));
      return Number.isFinite(dy) && dy !== 0 ? { cmd: 'input', kind: 'scroll', dy: Math.max(-5000, Math.min(5000, dy)) } : null;
    }
    default: return null;
  }
}

// Where a run is, as its events tell it: starting, running, paused (the agent waits for the
// person), takeover (the person drives), review, ended. The run itself is the authority on
// whether a command fits; this is the same rule, read from the events, so a place that only
// sees the events (the platform, the desktop app) can answer a refusal at once.
export function phaseAfter(phase, type, payload = {}) {
  switch (type) {
    case 'RUN_STARTED': return 'starting';
    case 'THINKING': case 'EXECUTING': case 'RESUMED': case 'CONTINUED': return 'running';
    case 'HITL_MID': return payload?.kind === 'takeover' ? 'takeover' : 'paused';
    case 'HITL_REVIEW': return 'review';
    case 'SAVING': case 'COMMITTED': case 'DISCARDED': case 'ERROR': return 'ended';
    default: return phase;
  }
}
export const PHASE_EVENTS = ['RUN_STARTED', 'THINKING', 'EXECUTING', 'RESUMED', 'CONTINUED', 'HITL_MID', 'HITL_REVIEW', 'SAVING', 'COMMITTED', 'DISCARDED', 'ERROR'];
// The phases each newer command fits in; the first five fit wherever they always did.
export const COMMAND_PHASES = {
  undo: ['running', 'paused', 'takeover', 'review'],
  reopen: ['running', 'paused', 'takeover', 'review'],
  rewind: ['running', 'paused', 'takeover', 'review'],
  continue: ['review'],
  replay: ['review'],
  takeover: ['running', 'paused'],
  handback: ['takeover'],
  input: ['takeover', 'paused'],
};
export const commandFits = (cmd, phase) => !COMMAND_PHASES[cmd] || COMMAND_PHASES[cmd].includes(phase);
// The sentence for a command that does not fit now.
export function refusalFor(cmd, phase) {
  if (phase === 'ended') return 'The run is over.';
  if (phase === 'starting' || phase === 'queued') return 'The agent has not started working yet. Try again in a moment.';
  switch (cmd) {
    case 'continue': case 'replay': return 'That can be done once the agent has finished and its steps are ready for review.';
    case 'takeover': return phase === 'takeover' ? 'You already have control of the browser.' : 'The agent has finished. Continue it first to take control.';
    case 'handback': return 'You do not have control of the browser.';
    case 'input': return 'Take control of the browser first.';
    default: return 'That cannot be done right now.';
  }
}

// After one of these a run is over.
export const TERMINAL_EVENTS = ['COMMITTED', 'DISCARDED', 'ERROR'];
export const isTerminal = (type) => TERMINAL_EVENTS.includes(type);

// What to keep of one reported event. Pictures are large and are kept apart (the latest,
// and one per turn); everything else is kept in order, without any picture it carried.
//   turn     the run's current turn after this event
//   picture  { data_url, step, url } to keep, or null
//   stored   { type, payload } for the history, or null (a bare picture is not history)
//   sessionId  the test this run is filling, when the event says so
const PICTURE = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;
const THUMB = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
export const MAX_THUMB = 90000;      // characters of a data URL: about 65 KB of JPEG
export function sortEvent(event, turn = 0) {
  if (!event || typeof event.type !== 'string' || !/^[A-Z_]{2,30}$/.test(event.type)) return { turn, picture: null, stored: null, terminal: false, sessionId: null };
  const payload = event.payload && typeof event.payload === 'object' ? { ...event.payload } : {};
  if (event.type === 'THINKING' && Number(payload.step) > 0) turn = Number(payload.step);
  const raw = event.type === 'SCREENSHOT' ? payload.data_url : payload.screenshot;
  const picture = typeof raw === 'string' && raw.length < 3000000 && PICTURE.test(raw)
    ? { data_url: raw, step: Number(payload.step) || turn || null, url: event.type === 'SCREENSHOT' ? (payload.url || null) : null } : null;
  delete payload.screenshot;
  // A step's thumbnail (ACTION_LOGGED, REPLAY_STEP) stays with its event when it is a small JPEG.
  if ('shot' in payload && !(typeof payload.shot === 'string' && payload.shot.length <= MAX_THUMB && THUMB.test(payload.shot))) delete payload.shot;
  return {
    turn, picture,
    stored: event.type === 'SCREENSHOT' ? null : { type: event.type, payload },
    terminal: isTerminal(event.type),
    sessionId: event.type === 'SESSION' && typeof payload.session_id === 'string' ? payload.session_id : null,
  };
}
