// Which of Playwright's engines this computer can launch right now, and getting one that
// is missing. Used by local workers (command-line runner, the desktop app's worker): they
// tell the platform which engines they have (`capabilities.engines`), so the run dialog
// offers Firefox and WebKit for "On my computer" only where they exist or can be fetched.
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { chromium, firefox, webkit } from 'playwright';
import { ENGINE_IDS, ENGINE_NAMES, installEngine } from './browserDownload.js';

const require = createRequire(import.meta.url);
const TYPES = { chromium, firefox, webkit };

// Playwright answers with where the build it expects WOULD be; the file is there only
// once its installer finished. Read every time (never remembered): a browser can be
// installed or deleted while the worker runs.
export function isEngineInstalled(engine, { types = TYPES, exists = fs.existsSync } = {}) {
  try {
    const file = types[engine]?.executablePath();
    return !!file && exists(file);
  } catch { return false; }
}

export function installedEngines(options = {}) {
  return ENGINE_IDS.filter(e => isEngineInstalled(e, options));
}

// cli.js of the playwright-core this engine launches with (the package exports hide it).
export function playwrightCliPath() {
  const playwright = createRequire(require.resolve('playwright/package.json'));
  return path.join(path.dirname(playwright.resolve('playwright-core/package.json')), 'cli.js');
}

// Downloads one engine into the folder this process launches from (PLAYWRIGHT_BROWSERS_PATH
// when set, Playwright's own cache otherwise). Inside the desktop app `process.execPath` is
// Electron running as Node, and ELECTRON_RUN_AS_NODE is already in the environment.
export function downloadEngine(engine, options = {}) {
  return installEngine(engine, { cliPath: playwrightCliPath(), ...options });
}

export { ENGINE_IDS, ENGINE_NAMES };
