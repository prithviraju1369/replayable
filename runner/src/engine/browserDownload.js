// Downloading Playwright's own Firefox and WebKit to a computer of the customer's: the
// command-line runner (`replayable-runner browsers install`), a local worker that was started with
// --install-browsers, and the desktop app's "Browsers on this computer".
//
// No Playwright import here on purpose: the desktop app's main process uses this file and
// must not load the engine. The download itself is Playwright's own installer
// (`playwright-core/cli.js install <engine>`), so the build always matches the Playwright
// that launches it. These are Playwright's builds on every system (WebKit on Windows and
// Linux too); it is Safari's engine, never Safari itself.
import { spawn } from 'child_process';

export const ENGINE_IDS = ['chromium', 'firefox', 'webkit'];
// The engines a computer does not get by default, and what the person reads for each.
export const EXTRA_ENGINES = ['firefox', 'webkit'];
export const ENGINE_NAMES = { chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit' };

export function isEngineId(id) {
  return ENGINE_IDS.includes(id);
}

// Playwright's installer prints, without a terminal, one line per tenth:
//   "|■■■■■■■■                    |  10% of 95.3 MiB"
// and "Firefox 141.0 (playwright build v1489) downloaded to /path" at the end.
// → { percent, total } or null for any other line.
export function parseInstallProgress(line) {
  const m = /(\d{1,3})% of ([\d.]+\s*[KMG]i?B)/i.exec(String(line || ''));
  if (!m) return null;
  const percent = Number(m[1]);
  return percent >= 0 && percent <= 100 ? { percent, total: m[2].replace(/\s+/g, ' ') } : null;
}

// The last line of the installer that says something, without the path noise, for a
// sentence a person reads.
export function installErrorLine(output) {
  const lines = String(output || '').split('\n').map(l => l.trim()).filter(l => l && !parseInstallProgress(l) && !/^\|/.test(l) && !/^at /.test(l));
  const failed = lines.filter(l => /error|failed|ENOTFOUND|ECONN|ETIMEDOUT|EACCES|ENOSPC|getaddrinfo/i.test(l)).pop();
  return (failed || lines.pop() || '').replace(/^Error:\s*/i, '').slice(0, 300);
}

// Runs the installer for one engine. Resolves when it is installed, rejects with one
// readable line otherwise (`err.cancelled` when `signal` aborted it).
//   cliPath      playwright-core's cli.js (the copy the engine launches with)
//   execPath/env how to run it: Node itself, or Electron with ELECTRON_RUN_AS_NODE=1
//   browsersPath PLAYWRIGHT_BROWSERS_PATH; empty = Playwright's own cache folder
//   onProgress   ({ percent, total }) once per change
export function installEngine(engine, { cliPath, execPath = process.execPath, env = process.env, browsersPath = null, onProgress = () => {}, log = () => {}, signal = null, spawnFn = spawn } = {}) {
  if (!isEngineId(engine)) return Promise.reject(new Error(`Unknown browser "${engine}". Known: ${ENGINE_IDS.join(', ')}`));
  if (!cliPath) return Promise.reject(new Error('The browser installer was not found'));
  if (signal?.aborted) return Promise.reject(Object.assign(new Error('The download was cancelled'), { cancelled: true }));
  return new Promise((resolve, reject) => {
    const child = spawnFn(execPath, [cliPath, 'install', engine], {
      env: { ...env, ...(browsersPath ? { PLAYWRIGHT_BROWSERS_PATH: browsersPath } : {}) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    let last = -1;
    let cancelled = false;
    const read = (chunk) => {
      const text = String(chunk);
      output = (output + text).slice(-4000);
      // The installer redraws its bar with carriage returns when it thinks it has a terminal.
      for (const line of text.split(/[\r\n]+/)) {
        const progress = parseInstallProgress(line);
        if (progress) { if (progress.percent !== last) { last = progress.percent; onProgress(progress); } }
        else if (line.trim()) log(line.trim());
      }
    };
    child.stdout?.on('data', read);
    child.stderr?.on('data', read);
    const onAbort = () => { cancelled = true; try { child.kill('SIGTERM'); } catch { /* already gone */ } };
    signal?.addEventListener?.('abort', onAbort, { once: true });
    child.on('error', (err) => { signal?.removeEventListener?.('abort', onAbort); reject(err); });
    child.on('exit', (code) => {
      signal?.removeEventListener?.('abort', onAbort);
      if (cancelled) return reject(Object.assign(new Error('The download was cancelled'), { cancelled: true }));
      if (code === 0) return resolve();
      reject(new Error(installErrorLine(output) || `the installer stopped with code ${code}`));
    });
  });
}

// The sentence after "Firefox is not installed on this computer": where this kind of
// worker gets it. `where` is QA_BROWSER_INSTALL_HINT, set by the command-line runner
// ('cli') and by the desktop app's worker ('desktop'); anything else keeps the wording
// workers always had.
export function installHint(engine, where = process.env.QA_BROWSER_INSTALL_HINT) {
  if (where === 'desktop') return `Install it in the desktop app under Where tests run → Browsers on this computer, or run it in the cloud.`;
  if (where === 'cli') return `Install it with "${process.env.QA_CLI_NAME || 'replayable-runner'} browsers install ${engine}", or run it in the cloud.`;
  return `Run it in the cloud, or install it with "npx playwright install ${engine}".`;
}
