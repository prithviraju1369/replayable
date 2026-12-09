// Playwright's Chromium is downloaded on first run into the app's data directory so the
// installer stays small and the engine always matches the bundled Playwright version.
import { spawn } from 'child_process';
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { app, session } from 'electron';
import { ensureBrowsersInstalled, proxyFromResolved, installFailure } from './browserInstall.js';
import { downloadEnv } from './netRelay.js';

const require = createRequire(import.meta.url);

export function browsersPath() {
  return path.join(app.getPath('userData'), 'browsers');
}

// The playwright-core the engine launches with: the runner's own copy. In a workspace
// that can be a different copy (and version) than the one next to this package, and the
// browser revision must match the copy that launches. Falls back to our own playwright.
export function playwrightCoreDir() {
  try {
    const runner = createRequire(require.resolve('@replayable/runner/package.json'));
    const playwright = createRequire(runner.resolve('playwright/package.json'));
    return path.dirname(playwright.resolve('playwright-core/package.json'));
  } catch {
    const playwright = createRequire(require.resolve('playwright/package.json'));
    return path.dirname(playwright.resolve('playwright-core/package.json'));
  }
}

// The package exports do not expose cli.js; resolve it from the package root.
export function playwrightCli() {
  return path.join(playwrightCoreDir(), 'cli.js');
}

function browsersJson() {
  try { return JSON.parse(fs.readFileSync(path.join(playwrightCoreDir(), 'browsers.json'), 'utf8')); } catch { return null; }
}

// The download runs on Node's networking, which ignores the system proxy (and PAC files) a
// company laptop relies on. Ask Chromium's network stack which proxy the download host
// takes and hand it to Playwright's downloader, unless one is already set.
async function proxyEnv() {
  if (process.env.HTTPS_PROXY || process.env.https_proxy) return {};
  try {
    const proxy = proxyFromResolved(await session.defaultSession.resolveProxy('https://cdn.playwright.dev'));
    return proxy ? { HTTPS_PROXY: proxy, HTTP_PROXY: proxy } : {};
  } catch { return {}; }
}

// The relay through which downloads use the app's own network path (netRelay.js: the
// system's proxy and certificates). main.js hands it over once it listens.
let relay = null;
export function useRelay(r) { relay = r; }
// For every program this app starts that may download a browser build.
export const relayEnv = () => downloadEnv(relay);

function playwrightInstall({ log, extra, how }) {
  const cli = playwrightCli();
  const dir = browsersPath();
  return new Promise((resolve, reject) => {
    log(`installing Chromium into ${dir}…${how}`);
    let output = '';
    const keep = d => { output = (output + String(d)).slice(-8000); log(String(d).trim()); };
    const child = spawn(process.execPath, [cli, 'install', 'chromium'], { env: { ...process.env, ...extra, ELECTRON_RUN_AS_NODE: '1', PLAYWRIGHT_BROWSERS_PATH: dir }, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', reject);
    child.on('exit', code => (code === 0 ? resolve() : reject(installFailure(code, output))));
  });
}

// First through the app's own network path, which is the one that is known to work on this
// computer (the window got here by it). Should that fail, the download as it always was:
// Node's own connection, through the proxy Chromium names. Both reasons are said.
async function installChromium({ log }) {
  const viaApp = relayEnv();
  let first = null;
  if (viaApp.PLAYWRIGHT_DOWNLOAD_HOST) {
    try { return await playwrightInstall({ log, extra: viaApp, how: " (through the app's own connection)" }); }
    catch (err) { first = err; log(`! ${err.message}; trying a direct download`); }
  }
  const proxy = await proxyEnv();
  try { return await playwrightInstall({ log, extra: proxy, how: proxy.HTTPS_PROXY ? ` (through ${proxy.HTTPS_PROXY})` : ' (direct)' }); }
  catch (err) { throw first ? new Error(`${first.message}; and directly: ${err.message.replace(/^the browser download failed: /, '')}`) : err; }
}

// Called before every worker start: checks the directory itself (never a stored flag) and
// downloads when the Chromium this Playwright expects is not there. `onInstall` fires
// only when a download is about to start. Resolves to { installed, missing }.
// One check at a time: the worker's start and "Create a test with AI" both call this, and a
// second `playwright install` into the same folder while the first is downloading fails
// ("Download failure, code=1"). A caller that arrives meanwhile waits for the running one.
let inFlight = null;
export function ensureBrowsers(opts = {}) {
  if (!inFlight) inFlight = checkBrowsers(opts).finally(() => { inFlight = null; });
  return inFlight;
}

function checkBrowsers({ log = () => {}, onInstall = () => {} } = {}) {
  return ensureBrowsersInstalled({
    dir: browsersPath(),
    browsersJson: browsersJson(),
    exists: fs.existsSync,
    install: () => installChromium({ log }),
    onInstall,
    log,
  });
}

// The bundled command-line runner, run with Electron acting as Node, against the app's
// own browsers folder: `browsers --json` (what can be launched) and `browsers install
// <engine>` (Firefox, WebKit). See engineInstalls.js, which drives it.
export function runCli(args) {
  const cli = require.resolve('@replayable/cli/src/index.js');
  return spawn(process.execPath, [cli, ...args], { env: { ...process.env, ...relayEnv(), ELECTRON_RUN_AS_NODE: '1', PLAYWRIGHT_BROWSERS_PATH: browsersPath() }, stdio: ['ignore', 'pipe', 'pipe'] });
}
