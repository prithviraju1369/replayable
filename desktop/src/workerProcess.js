// Runs the CLI worker as a child Node process. Electron's own binary acts as Node when
// ELECTRON_RUN_AS_NODE=1, so no separate Node install is needed on the user's machine.
import { spawn } from 'child_process';
import { createRequire } from 'module';
import { downloadFromLog } from './engineInstalls.js';

const require = createRequire(import.meta.url);
const MAX_LOG = 200;
const MAX_RESTARTS = 5;
// A worker that stayed up this long has recovered; later crashes get a fresh allowance.
export const STABLE_UPTIME_MS = 60_000;

// What the worker is doing, read from its own log lines (runner/src/worker.js): the app
// shows "Running a test" while a job is leased. `current` is the job so far, or null.
export function jobFromLog(line, current = null) {
  const text = String(line || '');
  const leased = /\[worker\] leased job (\S+) \(run ([^,)\s]+)/.exec(text);
  if (leased) return { jobId: leased[1], runId: leased[2] };
  const ended = /\[worker\] job (\S+) (?:completed|failed|abandoned)/.exec(text);
  if (ended && (!current || current.jobId === ended[1])) return null;
  return current;
}

export class WorkerProcess {
  constructor({ onChange = () => {}, onDownloadEnd = () => {}, spawnFn = spawn, setTimer = setTimeout, clearTimer = clearTimeout, stableUptimeMs = STABLE_UPTIME_MS } = {}) {
    this.onChange = onChange;
    this.onDownloadEnd = onDownloadEnd;   // a browser download the worker made for a run is over
    this.spawnFn = spawnFn;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.stableUptimeMs = stableUptimeMs;
    this.child = null;
    this.state = 'stopped';     // stopped | starting | running | crashed
    this.job = null;            // { jobId, runId } while the worker is running a test
    this.download = null;       // { engine, percent, total } while the worker downloads Firefox or WebKit for a run
    this.log = [];
    this.restarts = 0;
    this.stableTimer = null;
    this.restartTimer = null;
  }

  recentLog() { return this.log.slice(-60); }

  appendLog(line) {
    this.job = jobFromLog(line, this.job);
    const before = this.download;
    this.download = downloadFromLog(line, before);
    this.log.push(`${new Date().toISOString().slice(11, 19)} ${line}`.trimEnd());
    if (this.log.length > MAX_LOG) this.log.splice(0, this.log.length - MAX_LOG);
    this.onChange();
    if (before && !this.download) { try { this.onDownloadEnd(); } catch { /* the listener's problem */ } }
  }

  clearTimers() {
    if (this.stableTimer) { this.clearTimer(this.stableTimer); this.stableTimer = null; }
    if (this.restartTimer) { this.clearTimer(this.restartTimer); this.restartTimer = null; }
  }

  async start({ apiUrl, workerKey, name, kind = 'desktop', evidence = 'device', servePort = 4711, proxyUrl = null, headed = false, installBrowsers = false, browsersPath = null, appVersion = null, execPath = process.execPath, env = process.env }) {
    if (this.child) return;
    this.clearTimers();
    this.state = 'starting'; this.onChange();
    const cliEntry = require.resolve('@replayable/cli/src/index.js');
    const args = [cliEntry, 'worker', '--worker-key', workerKey, '--api-url', apiUrl, '--name', name, '--kind', kind, '--evidence', evidence, '--serve-port', String(servePort), ...(proxyUrl ? ['--proxy', proxyUrl] : []), ...(headed ? ['--headed'] : []), ...(installBrowsers ? ['--install-browsers'] : [])];
    // The caller's browsers directory wins: the app installs Chromium there, and an
    // empty value would send Playwright to its default cache, where nothing was installed.
    const child = this.spawnFn(execPath, args, {
      env: { ...env, ELECTRON_RUN_AS_NODE: '1', ...(appVersion ? { QA_APP_VERSION: appVersion } : {}), PLAYWRIGHT_BROWSERS_PATH: browsersPath || env.PLAYWRIGHT_BROWSERS_PATH || env.QA_BROWSERS_PATH || '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.child = child;
    child.stdout.on('data', d => String(d).split('\n').filter(Boolean).forEach(l => this.appendLog(l)));
    child.stderr.on('data', d => String(d).split('\n').filter(Boolean).forEach(l => this.appendLog(`! ${l}`)));
    child.on('spawn', () => {
      this.state = 'running'; this.onChange();
      // The restart allowance is for a crash loop, not for the app's whole lifetime.
      this.stableTimer = this.setTimer(() => { this.stableTimer = null; if (this.child === child) this.restarts = 0; }, this.stableUptimeMs);
      this.stableTimer?.unref?.();
    });
    child.on('exit', (code) => {
      this.appendLog(`worker exited with code ${code}`);
      if (this.stableTimer) { this.clearTimer(this.stableTimer); this.stableTimer = null; }
      this.child = null;
      this.job = null;
      if (this.state !== 'stopping' && code !== 0) {
        this.state = 'crashed'; this.onChange();
        // Back off and restart up to 5 times in a row; a persistent failure is shown in the window.
        if (this.restarts < MAX_RESTARTS) {
          this.restarts++;
          this.restartTimer = this.setTimer(() => {
            this.restartTimer = null;
            this.start({ apiUrl, workerKey, name, kind, evidence, servePort, proxyUrl, headed, installBrowsers, browsersPath, appVersion, execPath, env }).catch(() => {});
          }, 5000 * this.restarts);
        }
      } else {
        this.state = 'stopped'; this.onChange();
      }
    });
  }

  async stop() {
    // A pending restart must not bring the worker back after the user paused it.
    this.clearTimers();
    if (!this.child) { this.state = 'stopped'; this.restarts = 0; return; }
    this.state = 'stopping'; this.onChange();
    const child = this.child;
    child.kill('SIGTERM');
    await new Promise(r => { const t = setTimeout(() => { child.kill('SIGKILL'); r(); }, 5000); child.once('exit', () => { clearTimeout(t); r(); }); });
    this.child = null; this.job = null; this.state = 'stopped'; this.restarts = 0; this.onChange();
  }
}
