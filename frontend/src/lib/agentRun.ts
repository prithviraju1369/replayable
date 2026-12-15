// The state of one AI agent run as the page shows it, built only from the events the agent
// reports (desktop/src/agentProcess.js keeps them, so a reloaded page replays them and
// arrives at the same picture). Pure: `applyEvent(state, event)`.
import type { AgentEvent } from './desktop';
import { foldChecklist, describeSkill, type ChecklistItem } from './agentChecklist';      // [agent-guide]
import { describeStep } from './stepLabels';

export type Phase = 'starting' | 'working' | 'paused' | 'review' | 'saving' | 'saved' | 'discarded' | 'error';
export interface RecordedStep {
  clientId: string; sequence: number; actionType: string; value: string | null; url: string | null; selector: string | null; capturedAt: number;
  /** Every selector the step carries, best first (shown only behind "Details"). */
  selectors?: string[];
  /** The element's name, from the event or the turn that recorded it ("Email", "Search"). */
  label?: string | null;
  /** The turn that recorded it (for its picture when the event carried none). */
  turn?: number | null;
  /** A small picture of the page right after the step (ACTION_LOGGED `shot`), when sent. */
  shot?: string | null;
  /** Done by the person (take control, show it) rather than the agent. */
  byPerson?: boolean;
}
/** Putting the browser back to before a step (rewind). */
export interface RewindState { status: 'rewinding' | 'rewound' | 'failed'; to: string; position: number | null; kept: number | null; error: string | null }
/** A replay of the kept steps in a fresh browser, before saving. */
export interface ReplayResult { status: 'passed' | 'failed'; error: string | null; shot: string | null }
export interface ReplayState { status: 'running' | 'done' | 'failed' | 'cancelled'; results: Record<string, ReplayResult>; passed: number; failed: number; total: number | null; error: string | null }
export interface Turn { step: number; plan: string; reasoning: string; doing: { type: string; element: string; value: string | null } | null; recorded: RecordedStep[]; done: boolean }
// What the agent is doing right now, said on the picture of its browser. `since` is when
// it began (this computer's clock), for "Thinking… 4 s".
export interface Caption { kind: 'opening' | 'thinking' | 'doing' | 'checking' | 'waiting' | 'looking'; text: string; since: number }
export interface AgentRunState {
  phase: Phase;
  caption: Caption | null;
  /** Desktop app: where this run's live view is served on this computer (lib/agentLive.ts). */
  liveUrl: string | null;
  stepLimit: number | null;
  turns: Turn[];
  steps: RecordedStep[];                 // everything recorded, in the order it will replay
  /** "Start after a test": the test whose steps ran first in this browser, and how far they are. */
  startAfter?: { title: string; steps: number; done: number; status: 'running' | 'done'; url?: string | null } | null;
  notes: string[];
  notices: string[];
  pause: { reason: string; kind: string } | null;
  /** The site refused the agent's browser or hid its page from it (SITE_BLOCKED). */
  siteBlock?: { kind: 'refused' | 'covered'; vendor: string | null; reference: string | null; url: string } | null;
  summary: { ended: string; step_count: number; action_count: number; elapsed_ms: number; tokens?: number } | null;
  result: { session_id: string; session_url: string | null; saved_steps: number; removed_steps: number } | null;
  error: string | null;
  /** The test the run fills as it works (SESSION): what a run that ended in an error leaves behind, to keep or delete. null: the run removed it (it never got to a first turn); undefined: the run did not say. */
  sessionId?: string | null;
  tokens: number | null;
  lastSeq: number;
  checklist: ChecklistItem[];            // [agent-guide] the instruction as items, ticked on evidence
  rewind?: RewindState | null;
  replay?: ReplayState | null;
  /** The last thing a person's input did not do (INPUT_FAILED), said beside the controls. */
  inputError?: string | null;
  /** A command the run refused after taking it (COMMAND_REFUSED), said beside its control. */
  refused?: { cmd: string; message: string } | null;
}

export const emptyRun = (): AgentRunState => ({ phase: 'starting', caption: null, liveUrl: null, stepLimit: null, turns: [], steps: [], notes: [], notices: [], pause: null, summary: null, result: null, error: null, tokens: null, lastSeq: 0, checklist: [], rewind: null, replay: null, inputError: null, refused: null });

function turnFor(turns: Turn[], step: number): [Turn[], Turn] {
  const found = turns.find(t => t.step === step);
  if (found) return [turns, found];
  const t: Turn = { step, plan: '', reasoning: '', doing: null, recorded: [], done: false };
  return [[...turns, t], t];
}
const replace = (turns: Turn[], next: Turn) => turns.map(t => (t.step === next.step ? next : t));

// The live view of a desktop run is served by the agent on this computer and nowhere else:
// only a loopback address with the run's ticket in its path is ever taken from an event.
const LOOPBACK_LIVE = /^http:\/\/127\.0\.0\.1:\d{2,5}\/live\/[0-9a-f]{16,128}$/;
const hostOf = (url: unknown) => { try { return new URL(String(url)).host; } catch { return ''; } };

// A picture an event carries: a data URL, or an object with one. Anything else is ignored.
function pictureOf(v: unknown): string | null {
  const url = typeof v === 'string' ? v : v && typeof v === 'object' ? (v as any).data_url ?? (v as any).dataUrl ?? (v as any).url : null;
  return typeof url === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(url) ? url : null;
}
const idsOf = (p: Record<string, any>): string[] => {
  const list = p.clientIds ?? p.removed ?? p.client_ids ?? (p.clientId != null ? [p.clientId] : null);
  return Array.isArray(list) ? list.map(String) : [];
};
function withoutSteps(s: AgentRunState, gone: Set<string>): Pick<AgentRunState, 'steps' | 'turns'> {
  if (gone.size === 0) return { steps: s.steps, turns: s.turns };
  return { steps: s.steps.filter(x => !gone.has(x.clientId)), turns: s.turns.map(t => (t.recorded.some(r => gone.has(r.clientId)) ? { ...t, recorded: t.recorded.filter(r => !gone.has(r.clientId)) } : t)) };
}
// The run is moving again after the review (continue) or a pause: what the review knew is old.
const moving = (s: AgentRunState): Partial<AgentRunState> => (s.phase === 'review' ? { phase: 'working', summary: null, replay: null } : s.phase === 'starting' ? { phase: 'working' } : {});

// `receivedAt`: when this page heard the event (live events). An event replayed from the
// run's history carries its own time instead.
export function applyEvent(s: AgentRunState, e: AgentEvent, receivedAt?: number): AgentRunState {
  if (e.seq && e.seq <= s.lastSeq) return s;          // already seen (a replay overlapping live events)
  const p = e.payload || {};
  // A refusal is old news once the run does something the person asked for.
  const progressed = ['REWINDING', 'CONTINUED', 'RUN_CONTINUED', 'REPLAY_STARTED', 'HITL_MID', 'RESUMED', 'ACTIONS_REMOVED', 'ACTION_REMOVED', 'CHECKLIST', 'HITL_REVIEW', 'SAVING'].includes(e.type);
  const base = { ...s, lastSeq: e.seq || s.lastSeq, ...(progressed && s.refused ? { refused: null } : {}) };
  const since = receivedAt ?? e.at ?? Date.now();
  const say = (kind: Caption['kind'], text: string): Caption => ({ kind, text, since });
  switch (e.type) {
    case 'RUN_STARTED': { const host = hostOf(p.target_url); return { ...base, phase: 'working', stepLimit: p.step_limit ?? null, caption: say('opening', p.start_after ? `Running “${String(p.start_after)}” first…` : host ? `Opening ${host}…` : 'Opening the page…') }; }
    // "Start after a test": its steps run first in the assistant's browser, then the assistant goes on.
    case 'PRETEST_STARTED': return { ...base, phase: 'working', startAfter: { title: String(p.title || 'a test'), steps: Number(p.steps) || 0, done: 0, status: 'running' }, caption: say('opening', `Running “${String(p.title || 'a test')}” first…`) };
    case 'PRETEST_STEP': {
      const at = s.startAfter || { title: 'a test', steps: Number(p.of) || 0, done: 0, status: 'running' as const };
      const done = Math.max(at.done, Number(p.n) || 0);
      return { ...base, startAfter: { ...at, done }, caption: say('opening', `Running “${at.title}” first: step ${done} of ${Number(p.of) || at.steps}`) };
    }
    case 'PRETEST_DONE': return { ...base, startAfter: { title: String(p.title || s.startAfter?.title || 'a test'), steps: Number(p.steps) || s.startAfter?.steps || 0, done: Number(p.steps) || s.startAfter?.steps || 0, status: 'done', url: typeof p.url === 'string' ? p.url : null }, caption: say('thinking', 'Reading the page and deciding the next step…') };
    case 'LIVE': return { ...base, liveUrl: typeof p.url === 'string' && LOOPBACK_LIVE.test(p.url) ? p.url : s.liveUrl };
    // Said by the agent for the person watching: it is asking the model, or checking that a step worked.
    // Each thing the assistant waits for has its own words, so the page never shows one sentence
    // through a long silence ("Opening…" used to stand through the first look and the checklist).
    case 'STATUS': {
      const text = p.state === 'thinking' ? say('thinking', 'Deciding the next step…')
        : p.state === 'checking' ? say('checking', 'Checking it worked')
          : p.state === 'reading' ? say('looking', 'Reading the page…')
            : p.state === 'planning' ? say('thinking', 'Making a checklist from your instruction…')
              : p.state === 'loading' ? say('looking', 'Waiting for the page to load…') : null;
      return text ? { ...base, caption: text } : base;
    }
    case 'CHECKLIST': return { ...base, checklist: foldChecklist(p) };      // [agent-guide]
    case 'NOTICE': return { ...base, notices: [...s.notices, String(p.text || '')] };
    case 'SESSION': return { ...base, sessionId: typeof p.session_id === 'string' ? p.session_id : s.sessionId };
    case 'THINKING': {
      const [turns, t] = turnFor(s.turns, Number(p.step) || s.turns.length + 1);
      return { ...base, ...moving(s), rewind: s.rewind?.status === 'failed' ? null : s.rewind, stepLimit: p.step_limit ?? s.stepLimit, tokens: p.tokens ?? s.tokens, turns: replace(turns, { ...t, plan: String(p.plan || ''), reasoning: String(p.reasoning || '') }) };
    }
    case 'EXECUTING': {
      const [turns, t] = turnFor(s.turns, Number(p.step) || s.turns.length || 1);
      const doing = { type: String(p.action_type || ''), element: String(p.element_text || ''), value: p.value == null ? null : String(p.value) };
      return { ...base, ...moving(s), caption: say('doing', describeDoing(doing)), turns: replace(turns, { ...t, doing }) };
    }
    case 'ACTION_LOGGED': {
      const current = s.turns[s.turns.length - 1];
      const open = current && !current.done ? current : null;
      const named = p.elementText ?? p.element_text ?? p.label ?? (open?.doing && open.doing.type === p.actionType ? open.doing.element : null);
      const selectors = Array.isArray(p.locatorValues) ? p.locatorValues.map(String) : [];
      const step: RecordedStep = {
        clientId: String(p.clientId), sequence: Number(p.sequence), actionType: String(p.actionType), value: p.value == null ? null : String(p.value), url: p.url ?? null, selector: selectors[0] ?? null, capturedAt: Number(p.capturedAt) || 0,
        selectors, label: named ? String(named).replace(/\s+/g, ' ').trim() || null : null, turn: open?.step ?? null,
        shot: pictureOf(p.shot ?? p.thumbnail), byPerson: ['person', 'operator', 'human', 'you'].includes(String(p.source || p.by || '')),
      };
      if (s.steps.some(x => x.clientId === step.clientId)) return base;      // sent again
      // Replay order is capture time (how the platform sorts), not arrival.
      const steps = [...s.steps, step].sort((a, b) => a.capturedAt - b.capturedAt || a.sequence - b.sequence);
      const turns = open ? replace(s.turns, { ...open, recorded: [...open.recorded, step] }) : s.turns;
      return { ...base, steps, turns, inputError: step.byPerson ? null : s.inputError, rewind: s.rewind?.status === 'rewound' ? null : s.rewind };
    }
    // Steps taken out of the recording (undo; a platform that says which). Without ids, an
    // undo takes the steps of the last turn that recorded any.
    case 'ACTION_REMOVED': case 'ACTIONS_REMOVED': case 'STEPS_REMOVED': case 'ACTION_DELETED': case 'UNDONE': {
      let gone = idsOf(p);
      if (gone.length === 0 && e.type === 'UNDONE') {
        const last = [...s.turns].reverse().find(t => t.recorded.length > 0);
        gone = last ? last.recorded.map(r => r.clientId) : s.steps.length > 1 ? [s.steps[s.steps.length - 1].clientId] : [];
      }
      return { ...base, ...withoutSteps(s, new Set(gone)), replay: null };
    }
    case 'REWINDING': {
      const to = String(p.to ?? '');
      const at = s.steps.findIndex(x => x.clientId === to);
      return { ...base, caption: say('opening', 'Putting the browser back…'), rewind: { status: 'rewinding', to, position: at >= 0 ? at + 1 : null, kept: p.kept == null ? (at >= 0 ? at : null) : Number(p.kept), error: null } };
    }
    case 'REWOUND': {
      const to = String(p.to ?? s.rewind?.to ?? '');
      let gone = idsOf(p);
      if (gone.length === 0) {
        const at = s.steps.findIndex(x => x.clientId === to);
        const from = at >= 0 ? at : p.kept != null ? Number(p.kept) : -1;
        gone = from >= 0 ? s.steps.slice(from).map(x => x.clientId) : [];
      }
      const position = s.rewind?.position ?? null;
      return { ...base, ...withoutSteps(s, new Set(gone)), replay: null, caption: say('looking', 'Continuing from there'), rewind: { status: 'rewound', to, position, kept: p.kept == null ? s.rewind?.kept ?? null : Number(p.kept), error: null } };
    }
    case 'REWIND_FAILED': return { ...base, caption: s.phase === 'paused' ? say('waiting', 'Waiting for you') : s.caption, rewind: { ...(s.rewind || { to: String(p.to ?? ''), position: null, kept: null }), status: 'failed', error: String(p.message || p.reason || p.error || 'The browser could not be put back') } };
    case 'REPLAY_STARTED': return { ...base, replay: { status: 'running', results: {}, passed: 0, failed: 0, total: p.total != null ? Number(p.total) : p.steps != null ? Number(p.steps) : null, error: null } };
    case 'REPLAY_STEP': {
      const r = s.replay || { status: 'running' as const, results: {}, passed: 0, failed: 0, total: null, error: null };
      const id = String(p.clientId ?? '');
      if (!id) return base;
      const status = p.status === 'failed' ? 'failed' : 'passed';
      const results = { ...r.results, [id]: { status, error: p.error ? String(p.error) : null, shot: pictureOf(p.shot) } as ReplayResult };
      const all = Object.values(results);
      return { ...base, replay: { ...r, results, passed: all.filter(x => x.status === 'passed').length, failed: all.filter(x => x.status === 'failed').length } };
    }
    case 'REPLAY_DONE': {
      const r = s.replay || { status: 'running' as const, results: {}, passed: 0, failed: 0, total: null, error: null };
      return { ...base, replay: { ...r, status: p.cancelled ? 'cancelled' : 'done', passed: p.passed != null ? Number(p.passed) : r.passed, failed: p.failed != null ? Number(p.failed) : r.failed } };
    }
    case 'REPLAY_CANCELLED': return s.replay ? { ...base, replay: { ...s.replay, status: 'cancelled' } } : base;
    case 'REPLAY_FAILED': return { ...base, replay: { ...(s.replay || { results: {}, passed: 0, failed: 0, total: null }), status: 'failed', error: String(p.message || p.reason || p.error || 'The replay could not run') } };
    // The person took control of the agent's browser (cloud): a pause of its own kind.
    case 'TAKEOVER': case 'TAKEN_OVER': return { ...base, phase: 'paused', caption: say('waiting', 'You are in control'), pause: { reason: String(p.reason || ''), kind: 'takeover' } };
    case 'HANDBACK': case 'HANDED_BACK': return { ...base, phase: 'working', pause: null, caption: say('looking', 'Continuing') };
    case 'COMMAND_REFUSED': return { ...base, refused: { cmd: String(p.cmd || ''), message: String(p.message || p.reason || p.error || 'The agent did not take that') } };
    case 'INPUT_DONE': return { ...base, inputError: null };
    case 'INPUT_FAILED': case 'INPUT_REFUSED': return { ...base, inputError: String(p.message || p.reason || p.error || 'That did not reach the page') };
    case 'CONTINUED': case 'RUN_CONTINUED': return { ...base, ...moving(s), phase: 'working', caption: say('looking', 'Continuing'), stepLimit: p.step_limit ?? s.stepLimit };
    case 'STEP_DONE': {
      const t = s.turns.find(x => x.step === Number(p.step));
      const next = { ...base, caption: s.phase === 'working' ? say('looking', 'Looking at the page') : s.caption };
      return t ? { ...next, turns: replace(s.turns, { ...t, done: true }) } : next;
    }
    case 'SITE_BLOCKED': return { ...base, siteBlock: { kind: p.kind === 'refused' ? 'refused' : 'covered', vendor: p.vendor ? String(p.vendor) : null, reference: p.reference ? String(p.reference) : null, url: String(p.url || '') } };
    case 'HITL_MID': {
      const kind = [p.kind, p.reason, p.reason_code].includes('takeover') ? 'takeover' : String(p.kind || 'blocked');
      return { ...base, phase: 'paused', caption: say('waiting', kind === 'takeover' ? 'You are in control' : 'Waiting for you'), pause: { reason: kind === 'takeover' && p.reason === 'takeover' ? '' : String(p.reason || ''), kind } };
    }
    // A resume after Stop never leaves the review it led to.
    case 'RESUMED': return s.phase === 'review' && p.stopped ? base : { ...base, ...moving(s), phase: 'working', pause: null, caption: p.stopped ? null : say('looking', 'Continuing') };
    case 'OPERATOR_NOTE': return { ...base, notes: [...s.notes, String(p.text || '')] };
    case 'HITL_REVIEW': return { ...base, phase: 'review', caption: null, pause: null, rewind: null, replay: s.replay?.status === 'running' ? null : s.replay, summary: p.summary || null, tokens: p.summary?.tokens ?? s.tokens };
    case 'SAVING': return { ...base, phase: 'saving', caption: null };
    case 'COMMITTED': return { ...base, phase: 'saved', caption: null, result: p as AgentRunState['result'] };
    case 'DISCARDED': return { ...base, phase: 'discarded', caption: null };
    // An error while the browser is put back or the steps are replayed ends only that: the
    // run stays where it was (paused, or in review) with its steps as they were.
    case 'ERROR':
      if (p.fatal !== true && s.rewind?.status === 'rewinding') return { ...base, caption: s.phase === 'paused' ? say('waiting', 'Waiting for you') : s.caption, rewind: { ...s.rewind, status: 'failed', error: String(p.message || p.reason || 'The browser could not be put back') } };
      if (p.fatal !== true && s.replay?.status === 'running') return { ...base, replay: { ...s.replay, status: 'failed', error: String(p.message || p.reason || 'The replay could not run') } };
      // `session_id`: the test the steps are in; null when the run removed it (it never got to a first turn).
      return { ...base, phase: 'error', caption: null, pause: null, error: String(p.message || 'The run stopped with an error'), sessionId: 'session_id' in p ? (typeof p.session_id === 'string' ? p.session_id : null) : s.sessionId };
    default: return base;
  }
}

export const PHASE_LABEL: Record<Phase, string> = { starting: 'Starting', working: 'Working', paused: 'Needs you', review: 'Ready for review', saving: 'Saving', saved: 'Saved', discarded: 'Discarded', error: 'Stopped with an error' };

// What the agent is doing this moment, for the caption on the picture of its browser:
// the Activity card's sentence (describeIntent, below) as something happening now, and
// short. A typed value is never part of it: where the text goes is enough, and the
// picture shows the rest.
export function describeDoing(d: Turn['doing']): string {
  if (!d) return 'Deciding what to do';
  const name = d.element.replace(/\s+/g, ' ').trim();
  const el = name ? (name.length > 40 ? `${name.slice(0, 40)}…` : name) : 'the page';
  const host = (v: string | null) => { try { return new URL(String(v)).host; } catch { return ''; } };
  switch (d.type) {
    case 'navigate': return `Opening ${host(d.value) || 'a page'}…`;
    case 'click': return `Clicking ${el}`;
    case 'dblclick': return `Double-clicking ${el}`;
    case 'rightclick': return `Right-clicking ${el}`;
    case 'hover': return `Pointing at ${el}`;
    case 'fill': return `Typing into ${el}`;
    case 'select': return `Choosing in ${el}`;
    case 'check': return `${d.value === 'false' ? 'Unticking' : 'Ticking'} ${el}`;
    case 'press': return `Pressing ${d.value || 'a key'}`;
    case 'scroll': return name ? `Scrolling ${el}` : 'Scrolling the page';
    case 'upload': return `Attaching a file to ${el}`;
    case 'drag': case 'drag-offset': return `Dragging ${el}`;
    case 'wait': return 'Waiting a moment';
    case 'switch-tab': return 'Switching to another tab';
    case 'close-tab': return 'Closing a tab';
    case 'spacing-check': return `Measuring the spacing around ${el}`;
    case 'visual-check': return `Comparing ${el} with the design`;
    default: return d.type.startsWith('assert-') ? 'Checking the page' : describeIntent(d);
  }
}

// What the agent is about to do, in words a person reads at a glance.
export function describeIntent(d: Turn['doing']): string {
  if (!d) return 'Deciding what to do';
  const el = d.element ? `"${d.element.slice(0, 60)}"` : 'the page';
  const v = d.value ? `"${String(d.value).slice(0, 60)}"` : '';
  switch (d.type) {
    case 'navigate': return `Go to ${d.value || 'an address'}`;
    case 'click': return `Click ${el}`;
    case 'dblclick': return `Double-click ${el}`;
    case 'rightclick': return `Right-click ${el}`;
    case 'hover': return `Point at ${el}`;
    case 'fill': return d.value === '[MASKED]' ? `Type a private value into ${el}` : `Type ${v} into ${el}`;
    case 'select': return `Choose ${v} in ${el}`;
    case 'check': return `${d.value === 'false' ? 'Untick' : 'Tick'} ${el}`;
    case 'press': return `Press ${d.value || 'a key'}${d.element ? ` in ${el}` : ''}`;
    case 'scroll': return `Scroll ${d.element ? el : 'the page'}`;
    case 'upload': return `Attach ${d.value || 'a file'} to ${el}`;
    case 'drag': case 'drag-offset': return `Drag ${el}`;
    case 'wait': return 'Wait a moment';
    case 'assert-text-visible': return `Check that ${v} is shown`;
    case 'assert-text-not-visible': return `Check that ${v} is not shown`;
    case 'assert-element-visible': return `Check that ${el} is shown`;
    case 'assert-element-not-visible': return 'Check that something is gone';
    case 'assert-url-contains': return `Check the address contains ${v}`;
    case 'assert-network-request': return 'Check that an API call was made';
    case 'assert-network-not-called': return `Check that no call was made to ${d.value || 'an address'}`;
    case 'spacing-check': return `Record the spacing around ${el}`;
    case 'visual-check': return `Compare ${el} with the design`;
    case 'switch-tab': return 'Switch to another tab';
    case 'close-tab': return 'Close a tab';
    default: return describeSkill(d) || d.type;      // [agent-guide] set-counter, pick-date, choose-option, dismiss-layer
  }
}

// A recorded step in words, for the agent page's step lists (live and review): the element
// by its name, never its selector (that is behind "Details"). The same sentences as the
// Activity card where the step type has one, stepLabels.ts for the rest.
export function describeRecorded(step: RecordedStep): string {
  const t = step.actionType;
  if (t === 'storage-snapshot') return 'Note what the site saved in the browser (does nothing when the test runs)';
  if (t === 'navigate') return `Go to ${step.url || step.value || 'the page'}`;
  if (t === 'run-test') return `Run the steps of “${step.label || 'another test'}” first`;
  const own = describeStep({ action_type: t, value: step.value, url: step.url });
  const name = step.label ? `"${step.label.length > 60 ? `${step.label.slice(0, 60)}…` : step.label}"` : '';
  if (own) return ['hover', 'dblclick', 'rightclick'].includes(t) ? `${own} ${name || 'an element'}` : name && !['dialog', 'upload', 'wait-for-url'].includes(t) ? `${own} in ${name}` : own;
  const said = describeIntent({ type: t, element: step.label || '', value: t === 'fill' && step.value == null ? '[MASKED]' : step.value });
  // No name and no words of its own: say what kind of element, not "the page".
  return !step.label && /the page$/.test(said) && !['scroll', 'press'].includes(t) ? said.replace(/the page$/, 'an element') : said;
}
