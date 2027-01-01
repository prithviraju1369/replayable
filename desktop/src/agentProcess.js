// One run of the AI agent as a child process (`replayable-runner agent`, cli/src/agent.js), and
// what a dashboard page needs to show it: every event so far, the latest picture, the
// picture of each turn. A run outlives the page: reload the window and it is still there.
// One run at a time.
import { spawn } from 'child_process';
import { createRequire } from 'module';

import { sortEvent, cleanCommand, phaseAfter, commandFits, refusalFor } from '@replayable/runner/src/agent/rules.js';

const require = createRequire(import.meta.url);
const MARK = '@@agent ';
const MAX_HISTORY = 3000, MAX_SHOTS = 60;

// The moments an agent run waits for the person, as the text of a system notification
// (null for every other event). The person is usually looking at the agent's browser or at
// something else entirely, not at the Replayable window.
export function attentionFor(event) {
  if (event?.type === 'HITL_MID') {
    const reason = String(event.payload?.reason || '').replace(/\s+/g, ' ').trim();
    return `The AI agent has paused and needs you${reason ? `: ${reason.slice(0, 140)}` : '.'}`;
  }
  if (event?.type === 'HITL_REVIEW') return 'The AI agent has finished. Review the steps it recorded and choose which to keep.';
  return null;
}

export class AgentProcess {
  // `onOrphan(sessionId)`: the agent died while its test was still open; the caller closes
  // the recording so it does not stay "recording" in the project.
  constructor({ onEvent = () => {}, onOrphan = () => {}, spawnFn = spawn } = {}) {
    this.onEvent = onEvent; this.onOrphan = onOrphan; this.spawnFn = spawnFn;
    this.child = null; this.run = null;
  }

  get active() { return !!this.child; }

  // What a page that has just loaded needs to rebuild the run it missed.
  snapshot() {
    if (!this.run) return { run: null };
    const { meta, history, lastShot, ended } = this.run;
    return { run: { ...meta, active: this.active, ended, history, lastShot } };
  }

  shot(step) { return this.run?.shots.get(Number(step)) || null; }

  start(config, { execPath = process.execPath, env = process.env, browsersPath = '' } = {}) {
    if (this.child) return { ok: false, error: 'The agent is already working on a run. Finish or stop that one first.' };
    const { token, variables, ...shown } = config;
    this.run = {
      meta: { id: `run_${Date.now().toString(36)}`, startedAt: new Date().toISOString(), instruction: shown.instruction, targetUrl: shown.targetUrl || null, projectId: shown.projectId, ...(shown.startAfter ? { startAfter: shown.startAfter } : {}), variableNames: Object.keys(variables || {}) },
      history: [], lastShot: null, shots: new Map(), seq: 0, ended: null, turn: 0, sessionId: null, recordingClosed: false,
    };
    const run = this.run;
    const cliEntry = require.resolve('@replayable/cli/src/index.js');
    const child = this.spawnFn(execPath, [cliEntry, 'agent'], {
      env: { ...env, ELECTRON_RUN_AS_NODE: '1', PLAYWRIGHT_BROWSERS_PATH: browsersPath || env.PLAYWRIGHT_BROWSERS_PATH || '' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child = child;
    let buffer = '', errors = '';
    child.stdout.on('data', (d) => {
      buffer += String(d);
      let i;
      while ((i = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, i); buffer = buffer.slice(i + 1);
        if (!line.startsWith(MARK)) continue;
        try { this.take(run, JSON.parse(line.slice(MARK.length))); } catch { /* a broken line is not an event */ }
      }
    });
    child.stderr.on('data', (d) => { errors = (errors + String(d)).slice(-2000); });
    child.on('error', (err) => { if (this.child === child) { this.child = null; this.take(run, { type: 'ERROR', payload: { message: `The agent could not be started: ${err.message}` } }); } });
    child.on('exit', (code) => {
      if (this.child === child) this.child = null;
      // The process went away without saying how the run ended.
      if (!run.ended && run.sessionId && !run.recordingClosed) { try { this.onOrphan(run.sessionId); } catch { /* best effort */ } }
      if (!run.ended) this.take(run, { type: 'ERROR', payload: { message: `The agent stopped unexpectedly${code != null ? ` (code ${code})` : ''}.${errors ? ` ${errors.trim().split('\n').pop().slice(0, 300)}` : ''}` } });
      else this.onEvent({ type: 'CLOSED', payload: {}, seq: ++run.seq });
    });
    // Configuration goes over stdin: the token and the values never appear in a process list.
    child.stdin.on('error', () => {});
    child.stdin.write(`${JSON.stringify(config)}\n`);
    return { ok: true, run: run.meta };
  }

  // Keeps what a later viewer needs and passes the event on. Pictures are large: only the
  // latest and one per turn are kept, and none in the history.
  take(run, event) {
    // What to keep of an event is the shared rule (the cloud keeps the same): rules.js sortEvent.
    const kept = sortEvent(event, run.turn);
    if (!kept.stored && !kept.picture) return;
    run.turn = kept.turn;
    run.phase = phaseAfter(run.phase || 'starting', event.type, event.payload || {});
    if (kept.sessionId) run.sessionId = kept.sessionId;
    if (event.type === 'HITL_REVIEW') run.recordingClosed = true;      // the run closes its recording there
    const seq = ++run.seq, at = Date.now();
    if (kept.picture) {
      run.lastShot = kept.picture;
      const step = kept.picture.step;
      if (step) { run.shots.delete(step); run.shots.set(step, run.lastShot); while (run.shots.size > MAX_SHOTS) run.shots.delete(run.shots.keys().next().value); }
    }
    if (kept.stored) {
      run.history.push({ ...kept.stored, seq, at });
      if (run.history.length > MAX_HISTORY) run.history.splice(0, run.history.length - MAX_HISTORY);
      if (kept.terminal) run.ended = kept.stored.type;
    }
    // The page gets the event as it came (a pause carries its picture).
    this.onEvent({ type: event.type, payload: event.payload || {}, seq, at });
  }

  // Every command of the shared rule (rules.js cleanCommand), from the page: stop, resume,
  // note, confirm, reject, and undo, reopen, rewind, continue, replay, takeover, input,
  // handback. One that does not fit where the run is (read from its events, the same rule
  // the cloud uses) is refused at once; the agent itself has the last word.
  command(raw) {
    if (!this.child || !raw || typeof raw.cmd !== 'string') return { ok: false, error: 'No run is in progress' };
    const cmd = cleanCommand(raw);
    if (!cmd) return { ok: false, error: raw.cmd === 'note' ? 'The note is empty' : 'Unknown command' };
    const phase = this.run?.phase || 'starting';
    if (!commandFits(cmd.cmd, phase)) return { ok: false, code: 'NOT_NOW', error: refusalFor(cmd.cmd, phase) };
    try { this.child.stdin.write(`${JSON.stringify(cmd)}\n`); return { ok: true }; } catch (err) { return { ok: false, error: err.message }; }
  }

  // Forget a finished run (the page's "Start another").
  clear() { if (this.child) return { ok: false, error: 'The run is still going' }; this.run = null; return { ok: true }; }

  // The app is quitting: closing stdin tells the child to end the run and keep nothing.
  async kill() {
    const child = this.child;
    if (!child) return;
    try { child.stdin.end(); } catch { /* already closed */ }
    await new Promise(r => { const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } r(); }, 4000); child.once('exit', () => { clearTimeout(t); r(); }); });
  }
}
