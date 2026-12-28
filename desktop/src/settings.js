import fs from 'fs';
import path from 'path';

export const DEFAULTS = {
  apiUrl: 'http://localhost:5001',
  dashboardUrl: null,      // explicit dashboard origin; derived from apiUrl when null
  token: null,
  orgId: null,
  orgName: null,
  orgPlan: null,
  userLabel: null,
  orgs: [],                // [{ id, name, role }] the user can switch between
  canSwitchOrg: false,
  workerKeys: {},          // { orgId: workerKey } — a key belongs to one organization
  workerKey: null,         // the key for the active organization
  workerName: null,
  evidence: 'device',      // device | cloud
  proxyUrl: null,          // optional http(s)/socks5 proxy the run browser goes through (e.g. a US endpoint)
  servePort: 4711,
  openPort: 4712,          // localhost endpoint the extension uses to open pages in this app
  autoStartWorker: true,
  showBrowser: false,      // show the browser window while tests run (the worker's --headed)
  runNotices: true,        // a system notification when a test starts and ends on this computer
  closeNoticeShown: false, // the one-time "keeps running in the tray" notice was shown
  browsersReady: false,
  schedules: [],           // [{ id, orgId (its workspace: workspaceSchedules.js), sessionId, title, everyMinutes, atTime?: 'HH:MM', createdAt, enabled, lastRunAt }]
};

let file = null;

// `defaults` lets the caller choose the server a fresh install talks to (main.js: the
// production service in a packaged app, the local backend in development).
export function loadSettings(userDataDir, defaults = {}) {
  file = path.join(userDataDir, 'settings.json');
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { ...DEFAULTS, ...defaults, ...raw };
  } catch {
    return { ...DEFAULTS, ...defaults };
  }
}

export function saveSettings(settings) {
  if (!file) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // 0600: the file holds the session token and the worker key.
  fs.writeFileSync(file, JSON.stringify(settings, null, 2), { mode: 0o600 });
}
