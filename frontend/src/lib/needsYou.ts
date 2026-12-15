// Ask Replayable waits for a person: make that hard to miss. The owner lost a run on
// 2026-12-15 because it paused with a question while they were in another window, and
// nobody answered. Three signals: a short sound, a notification of the browser when this
// tab is not the one in front, and a tab title that blinks.

export type NeedsYou = 'question' | 'review' | null;

// Which kind of waiting this is. Being in control of the browser is not waiting: the
// person is already here.
export function needsYouKind(phase: string, inControl: boolean): NeedsYou {
  if (phase === 'paused' && !inControl) return 'question';
  if (phase === 'review') return 'review';
  return null;
}

export function needsYouWords(kind: Exclude<NeedsYou, null>, name: string, reason?: string | null) {
  const said = (reason || '').replace(/\s+/g, ' ').trim();
  return kind === 'question'
    ? { title: `${name} is waiting for you`, body: said ? (said.length > 160 ? `${said.slice(0, 159)}…` : said) : 'It has a question and goes on when you answer.' }
    : { title: `${name} is done: check the steps`, body: 'Nothing is saved until you save the test.' };
}

const KEY = 'agent-needs-you-sound';
export const soundOn = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
export const setSoundOn = (on: boolean) => { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode */ } };

// Two soft notes. A browser that has not been clicked in yet refuses sound: then nothing.
export function chime() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const at = ctx.currentTime;
    [[660, 0], [880, 0.18]].forEach(([freq, start]) => {
      const osc = ctx.createOscillator(); const gain = ctx.createGain();
      osc.type = 'sine'; osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, at + start);
      gain.gain.exponentialRampToValueAtTime(0.18, at + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + start + 0.32);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at + start); osc.stop(at + start + 0.34);
    });
    setTimeout(() => { void ctx.close().catch(() => {}); }, 900);
  } catch { /* no sound is not an error */ }
}

// Asked once, at the click on Start (a browser only asks after a click). "No" stays no.
export function askToNotify() {
  try { if (typeof Notification !== 'undefined' && Notification.permission === 'default') void Notification.requestPermission(); } catch { /* not offered here */ }
}

// Only when this tab is not in front: on the screen itself the band at the top says it.
export function notify(title: string, body: string): (() => void) | null {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || !document.hidden) return null;
    const n = new Notification(title, { body, tag: 'agent-needs-you', requireInteraction: true });
    n.onclick = () => { window.focus(); n.close(); };
    return () => n.close();
  } catch { return null; }
}
