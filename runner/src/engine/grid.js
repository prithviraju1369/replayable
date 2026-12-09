// BrowserStack as a remote browser. The job carries the customer's own credentials and the
// target (backend lib/browserstack.js gridJobPayload); this module turns them into
// BrowserStack's Playwright capabilities, connects with retries while the account's
// parallel sessions are all busy, and speaks the `browserstack_executor` protocol for the
// session details and the final pass/fail mark.
import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import { installHint } from './browserDownload.js';

const require = createRequire(import.meta.url);
const PLAYWRIGHT_VERSION = (() => { try { return require('playwright/package.json').version; } catch { return null; } })();

export const GRID_ENDPOINT = 'wss://cdp.browserstack.com/playwright';

export function buildCapabilities(grid, { playwrightVersion = PLAYWRIGHT_VERSION } = {}) {
  const caps = {
    browser: grid.browser,
    browser_version: grid.browserVersion || 'latest',
    os: grid.os,
    os_version: grid.osVersion,
    name: grid.sessionName || 'Replayable run',
    build: grid.buildName || 'Replayable',
    project: grid.projectName || 'Replayable',
    'browserstack.username': grid.username,
    'browserstack.accessKey': grid.accessKey,
    'browserstack.local': grid.local === true ? 'true' : 'false',
  };
  if (playwrightVersion) caps['client.playwrightVersion'] = playwrightVersion;
  return caps;
}

export function connectUrl(grid, opts) {
  return `${GRID_ENDPOINT}?caps=${encodeURIComponent(JSON.stringify(buildCapabilities(grid, opts)))}`;
}

// BrowserStack refuses a new session while every parallel of the plan is in use (and the
// queue is full). The message has varied across versions; match the idea, not one text.
export function isParallelLimitError(err) {
  const text = String(err?.message || err || '');
  return /parallel/i.test(text) || /queue.*(full|exceed)/i.test(text) || /BROWSERSTACK_QUEUE_SIZE_EXCEEDED/i.test(text) || /sessions? limit/i.test(text);
}

// On a small plan an extra session is not refused but QUEUED by BrowserStack: the connect
// simply never answers and Playwright gives up after its timeout. That is the same
// situation as a busy parallel, so it is waited out the same way.
export function isConnectTimeout(err) {
  const text = String(err?.message || err || '');
  return /timeout|timed out/i.test(text);
}

export function isRetryableConnectError(err) {
  return isParallelLimitError(err) || isConnectTimeout(err);
}

export function isAuthError(err) {
  const text = String(err?.message || err || '');
  return /401|unauthori[sz]ed|invalid (username|access ?key)|authentication/i.test(text);
}

// Playwright quotes the address it connected to in its errors, and that address carries
// the capabilities, access key included. Nothing built from such an error may keep it.
export function redactGridSecrets(text, grid) {
  let out = String(text ?? '').replace(/caps=[^\s'"]+/gi, 'caps=…');
  for (const secret of [grid?.accessKey, grid?.username]) {
    if (secret && String(secret).length >= 4) out = out.split(String(secret)).join('…');
  }
  return out;
}

const firstLine = (err) => String(err?.message || err || '').split('\n')[0].trim();

// Connects, waiting for a free parallel: the run is already leased and visible as
// "running", so waiting here (instead of failing) is what a queued BrowserStack session
// would do anyway. Credentials errors are not retried. The errors thrown carry `code`
// (GRID_AUTH | GRID_BUSY | GRID_CONNECT) for the run's failure reason and never the key.
export async function connectGrid(grid, { runId = '', log = console, connect = (url, o) => chromium.connect(url, o), attempts = 8, waitMs = 15000, timeoutMs = 120000, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  if (!grid?.username || !grid?.accessKey) throw Object.assign(new Error('BrowserStack credentials are missing from the job'), { code: 'GRID_AUTH' });
  const url = connectUrl(grid);
  let lastErr = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await connect(url, { timeout: timeoutMs });
    } catch (err) {
      lastErr = err;
      if (isAuthError(err)) throw Object.assign(new Error(`BrowserStack rejected the account credentials: ${redactGridSecrets(firstLine(err), grid)}`), { code: 'GRID_AUTH' });
      if (!isRetryableConnectError(err) || attempt === attempts) break;
      log.log(`[run ${runId}] BrowserStack has no free parallel session (attempt ${attempt}/${attempts}); waiting ${Math.round(waitMs / 1000)} s`);
      await sleep(waitMs);
    }
  }
  const busy = isRetryableConnectError(lastErr);
  const hint = busy ? ' All parallel sessions of your BrowserStack plan stayed busy.' : '';
  throw Object.assign(new Error(`Could not open a BrowserStack session: ${redactGridSecrets(firstLine(lastErr), grid)}.${hint}`), { code: busy ? 'GRID_BUSY' : 'GRID_CONNECT' });
}

// ── Why a run never got a browser ────────────────────────────────────────────
export const ENGINE_LABELS = { chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit' };

// Playwright's launch error when the engine was never downloaded on this machine.
export function isMissingBrowserError(err) {
  const text = String(err?.message || err || '');
  return /Executable doesn't exist|playwright install|browser(Type)?\.launch: Failed to find/i.test(text);
}

export function missingBrowserMessage(engine) {
  return `${ENGINE_LABELS[engine] || 'The browser'} is not installed on this computer`;
}

// One short sentence for `runs.failure_reason` when the browser could not be started, in
// words the run page can show as they are. Never contains the BrowserStack key.
export function startFailureReason(err, { grid = null, engine = 'chromium' } = {}) {
  const detail = redactGridSecrets(firstLine(err), grid).slice(0, 300);
  if (grid) {
    if (err?.code === 'GRID_AUTH' || isAuthError(err)) return 'BrowserStack refused the saved key. Check the username and access key under Settings → BrowserStack.';
    if (err?.code === 'GRID_BUSY' || isRetryableConnectError(err)) return 'Every parallel of your BrowserStack plan was busy. Run it again when a session is free.';
    return `The browser could not be started: ${detail}`;
  }
  if (isMissingBrowserError(err)) return `${missingBrowserMessage(engine)}. ${installHint(engine)}`;
  return `The browser could not be started: ${detail}`;
}

export const SESSION_ENDED = 'The BrowserStack session ended';
export const BROWSER_CLOSED = 'The browser closed unexpectedly';
export const PROXY_NOTE = 'The proxy is not used on BrowserStack: its browsers leave from BrowserStack\'s own network.';

// The `browserstack_executor` protocol: a page.evaluate whose argument string is read by
// BrowserStack, not by the page.
function executorCommand(action, args) {
  return `browserstack_executor: ${JSON.stringify(args ? { action, arguments: args } : { action })}`;
}

export function parseSessionDetails(raw) {
  if (!raw) return null;
  let obj = raw;
  if (typeof raw === 'string') { try { obj = JSON.parse(raw); } catch { return null; } }
  if (!obj || typeof obj !== 'object') return null;
  return {
    sessionId: obj.hashed_id || obj.hashedId || obj.session_id || null,
    sessionUrl: obj.browser_url || obj.browserUrl || null,
    publicUrl: obj.public_url || obj.publicUrl || null,
    videoUrl: obj.video_url || obj.videoUrl || null,
  };
}

export async function gridSessionDetails(page) {
  const raw = await page.evaluate(() => {}, executorCommand('getSessionDetails'));
  return parseSessionDetails(raw);
}

export async function setGridSessionStatus(page, status, reason = '') {
  await page.evaluate(() => {}, executorCommand('setSessionStatus', { status: status === 'failed' ? 'failed' : 'passed', reason: String(reason || '').slice(0, 255) }));
}

export function notCheckedMessage(grid) {
  const name = grid?.label || grid?.browser || ENGINE_LABELS[grid?.engine] || 'this browser';
  return `Not checked: network checks need Chromium, Chrome or Edge (CDP); this run used ${name}. The step was neither passed nor failed.`;
}
