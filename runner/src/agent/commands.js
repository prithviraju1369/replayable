// A run's controls, and what a command from the person watching does to them. The same
// whether commands arrive on stdin (desktop app) or from the platform (cloud).
import { Signal } from './loop.js';
import { cleanCommand } from './rules.js';

// Commands the running loop itself answers (loop.js `runAgent` attaches to `signals.control`):
// they need to know where the run is (a takeover, the review) and act on the browser.
const LOOP_COMMANDS = new Set(['undo', 'reopen', 'rewind', 'continue', 'replay', 'takeover', 'handback', 'input']);

// → { signals, notes, excluded, apply(command) }. `tell(type, payload)` reports a note back
// so every viewer sees what was said to the agent.
export function createRunControls(tell = () => {}) {
  const signals = { resume: new Signal(), confirm: new Signal(), reject: new Signal(), stop: new Signal() };
  const notes = [], excluded = [];
  const say = (text) => { notes.push(text); tell('OPERATOR_NOTE', { text }); };
  // The loop's own handler, while a loop is running: `handle(command)` → true when it took
  // the command (a newer one, or a resume that ends a takeover); `any(command)` is told of
  // every command first (any command cancels a replay that is going).
  let loop = null;
  signals.control = { attach(handler) { loop = handler; return () => { if (loop === handler) loop = null; }; }, say };
  function apply(raw) {
    const c = cleanCommand(raw);
    if (!c) return false;
    try { loop?.any?.(c); } catch { /* never lose the command over it */ }
    if (LOOP_COMMANDS.has(c.cmd) || (c.cmd === 'resume' && loop?.takes?.(c))) {
      if (loop) { loop.handle(c); return true; }
      tell('COMMAND_REFUSED', { cmd: c.cmd, message: 'The agent has not started working yet. Try again in a moment.' });
      return true;
    }
    switch (c.cmd) {
      case 'stop': signals.stop.set(); return true;
      case 'note': say(c.text); return true;
      case 'resume': if (c.note) say(c.note); signals.resume.set(); return true;
      case 'confirm': excluded.splice(0, excluded.length, ...c.exclude); signals.confirm.set(); return true;
      case 'reject': signals.reject.set(); return true;
      default: return false;
    }
  }
  // The person is gone (the app quit, the platform is unreachable): end and keep nothing.
  const abandon = () => { signals.stop.set(); signals.reject.set(); };
  return { signals, notes, excluded, apply, abandon };
}

export function parseCommand(line) { try { return JSON.parse(line); } catch { return null; } }
