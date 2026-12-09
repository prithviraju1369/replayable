// "Browsers on this computer": Playwright's own Firefox and WebKit, downloaded only when
// the person asks here or a run started for this computer needs one (the worker does that
// download itself and says so in its log, see cli/src/engines.js). Chromium is not handled
// here: every worker start checks it (browserInstall.js).
//
// Free of Electron and of real processes (both injected), so the rules test. The actual
// work is the bundled command-line runner: `browsers --json` says what is installed (asked
// of the same Playwright that launches, so an app update that expects a newer build shows
// it as missing) and `browsers install <engine>` downloads with one progress line per tenth.
export const EXTRA_ENGINES = ['firefox', 'webkit'];
// WebKit is the engine Safari is built on, in Playwright's build, on every system. Never "Safari".
export const ENGINE_LABELS = { chromium: 'Chromium', firefox: 'Firefox', webkit: "WebKit (Safari's engine)" };
const ALL = ['chromium', 'firefox', 'webkit'];

// "   40% of 95.3 MiB" → { percent: 40, total: '95.3 MiB' }, anything else null.
export function progressFromLine(line) {
  const m = /(\d{1,3})% of ([\d.]+\s*[KMG]i?B)/i.exec(String(line || ''));
  if (!m) return null;
  const percent = Number(m[1]);
  return percent <= 100 ? { percent, total: m[2].replace(/\s+/g, ' ') } : null;
}

// What the worker's own log says about a download it started for a run:
//   "[worker] downloading firefox: this run needs Firefox…" / "…: 40% of 95.3 MiB"
//   "[worker] downloaded firefox: …" / "[worker] download of firefox failed|stopped…"
// → the download in progress ({ engine, percent, total }) or null.
export function downloadFromLog(line, current = null) {
  const text = String(line || '');
  const going = /\[worker\] downloading (chromium|firefox|webkit): (.*)$/.exec(text);
  if (going) {
    const p = progressFromLine(going[2]);
    return { engine: going[1], percent: p ? p.percent : (current?.engine === going[1] ? current.percent : null), total: p ? p.total : (current?.engine === going[1] ? current.total : null) };
  }
  if (/\[worker\] (downloaded|download of) (chromium|firefox|webkit)\b/.test(text)) return null;
  if (/worker exited with code/.test(text)) return null;
  return current;
}

// One readable line from what the installer command wrote before it stopped.
export function errorFromOutput(output, code) {
  const lines = String(output || '').split(/[\r\n]+/).map(l => l.trim()).filter(Boolean);
  const said = lines.filter(l => /could not be installed/i.test(l)).pop();
  if (said) return said.replace(/^.*could not be installed:\s*/i, '').slice(0, 300);
  return (lines.filter(l => !progressFromLine(l)).pop() || `the download stopped (code ${code})`).slice(0, 300);
}

export class EngineInstalls {
  //   run(args)        → child process of the command-line runner (stdout/stderr piped)
  //   onChange()       → something a page shows has changed
  constructor({ run, onChange = () => {} }) {
    this.run = run;
    this.onChange = onChange;
    this.installed = null;        // null until the first answer: nothing is claimed before it
    this.active = new Map();      // engine → { percent, total, child, cancelled }
    this.errors = new Map();      // engine → why the last download did not finish
    this.listing = null;
  }

  // Asks which engines can be launched. Never throws; an unanswered question keeps the last answer.
  refresh() {
    if (this.listing) return this.listing;
    this.listing = new Promise((resolve) => {
      let out = '';
      let child;
      const done = () => {
        this.listing = null;
        try {
          const answer = JSON.parse(out.trim().split('\n').pop() || '{}');
          if (Array.isArray(answer.installed)) { this.installed = ALL.filter(e => answer.installed.includes(e)); this.onChange(); }
        } catch { /* keep what we knew */ }
        resolve(this.installed);
      };
      try { child = this.run(['browsers', '--json']); } catch { return done(); }
      child.stdout?.on('data', d => { out += String(d); });
      child.on('error', done);
      child.on('exit', done);
    });
    return this.listing;
  }

  isInstalled(engine) { return !!this.installed?.includes(engine); }

  // Starts a download the person asked for. One per engine at a time.
  start(engine) {
    if (!EXTRA_ENGINES.includes(engine)) return { ok: false, error: 'Only Firefox and WebKit are installed from here' };
    if (this.active.has(engine)) return { ok: true };
    let child;
    try { child = this.run(['browsers', 'install', engine]); }
    catch (err) { this.errors.set(engine, err.message); this.onChange(); return { ok: false, error: err.message }; }
    const state = { percent: 0, total: null, child, cancelled: false };
    this.active.set(engine, state);
    this.errors.delete(engine);
    let output = '';
    const read = (d) => {
      const text = String(d);
      output = (output + text).slice(-4000);
      for (const line of text.split(/[\r\n]+/)) {
        const p = progressFromLine(line);
        if (p && (p.percent !== state.percent || p.total !== state.total)) { state.percent = p.percent; state.total = p.total; this.onChange(); }
      }
    };
    child.stdout?.on('data', read);
    child.stderr?.on('data', read);
    let ended = false;
    const end = (code, err) => {
      if (ended) return;
      ended = true;
      this.active.delete(engine);
      if (code !== 0 && !state.cancelled) this.errors.set(engine, err ? err.message : errorFromOutput(output, code));
      this.onChange();
      this.refresh();
    };
    child.on('error', (err) => end(1, err));
    child.on('exit', (code) => end(code));
    this.onChange();
    return { ok: true };
  }

  // Stops a download the person started here. What was fetched so far is not kept as an
  // installed browser (Playwright marks a folder complete only at the end).
  cancel(engine) {
    const state = this.active.get(engine);
    if (!state) return { ok: true };
    state.cancelled = true;
    try { state.child.kill('SIGTERM'); } catch { /* already gone */ }
    return { ok: true };
  }

  cancelAll() { for (const engine of [...this.active.keys()]) this.cancel(engine); }

  // What status().browsers carries. `workerDownload` is the download the worker is making
  // for a run ({ engine, percent, total }), shown the same way but not cancellable here.
  snapshot(workerDownload = null) {
    return ALL.map((id) => {
      const mine = this.active.get(id);
      const theirs = !mine && workerDownload?.engine === id ? workerDownload : null;
      const busy = mine || theirs;
      return {
        id,
        label: ENGINE_LABELS[id],
        installed: this.installed ? this.installed.includes(id) : null,
        installing: busy ? { percent: busy.percent ?? null, total: busy.total ?? null, forRun: !!theirs } : null,
        error: busy ? null : (this.errors.get(id) || null),
      };
    });
  }
}
