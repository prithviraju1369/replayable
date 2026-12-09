// Runs inside the dashboard before any page script, in the desktop app's window.
//  1. Hands the app's session token to the web app through the same localStorage slot the
//     web app uses (`qa_auth_token`, frontend/src/lib/api.ts), so it is signed in on first paint,
//     and reports the slot's changes back (the web app's own sign-in, org switch, sign-out).
//  2. Exposes `window.qaDesktop`, the bridge the pages use to show this machine's state and
//     drive test runs on this computer, schedules and the browser sign-in hand-off.
const { contextBridge, ipcRenderer } = require('electron');

let last = null;
try {
  const token = ipcRenderer.sendSync('desktop:token');
  if (token) localStorage.setItem('qa_auth_token', token);
  else { localStorage.removeItem('qa_auth_token'); localStorage.removeItem('qa_dashboard_api_key'); }
  last = token || null;
  // Same-document storage writes fire no event, hence the poll.
  const report = (sync) => {
    const now = localStorage.getItem('qa_auth_token') || null;
    if (now === last) return;
    last = now;
    if (sync) ipcRenderer.sendSync('desktop:tokenChangedSync', now); else ipcRenderer.send('desktop:tokenChanged', now);
  };
  setInterval(() => report(false), 1500);
  // Sign-out clears the slot and navigates at once, before the poll runs; report
  // synchronously on unload so the app does not hand the old token back on the next load.
  window.addEventListener('pagehide', () => report(true));
} catch { /* a non-http page (offline page) has no storage we care about */ }

// A session obtained outside the page (browser hand-off): store it and start over signed in.
ipcRenderer.on('desktop:session', (_e, token) => {
  try { if (token) { localStorage.setItem('qa_auth_token', token); last = token; } } catch { /* ignore */ }
  location.href = '/';
});

// The app renewed the session before it expired: same user and organization, so the page
// keeps running and only its stored token is replaced (`last` too, or the poll above
// would report the app's own token back as a change). Skipped when the page has just
// changed the slot itself (sign-out, organization switch not yet reported): that wins.
ipcRenderer.on('desktop:tokenRenewed', (_e, token) => {
  try { if (token && last && localStorage.getItem('qa_auth_token') === last) { localStorage.setItem('qa_auth_token', token); last = token; } } catch { /* ignore */ }
});

const statusListeners = new Set();
ipcRenderer.on('desktop:status', (_e, s) => { for (const cb of statusListeners) { try { cb(s); } catch { /* listener error */ } } });

const agentListeners = new Set();
ipcRenderer.on('desktop:agent', (_e, event) => { for (const cb of agentListeners) { try { cb(event); } catch { /* listener error */ } } });

contextBridge.exposeInMainWorld('qaDesktop', {
  status: () => ipcRenderer.invoke('desktop:status'),
  onStatus: (cb) => { statusListeners.add(cb); return () => statusListeners.delete(cb); },
  signInWithBrowser: () => ipcRenderer.invoke('desktop:signIn'),
  signOut: () => ipcRenderer.invoke('desktop:signOut'),
  cancelSignIn: () => ipcRenderer.invoke('desktop:cancelSignIn'),
  startWorker: () => ipcRenderer.invoke('desktop:worker:start'),
  stopWorker: () => ipcRenderer.invoke('desktop:worker:stop'),
  updateSettings: (patch) => ipcRenderer.invoke('desktop:settings', patch),
  setSchedules: (schedules) => ipcRenderer.invoke('desktop:schedules', schedules),
  runNow: (sessionId) => ipcRenderer.invoke('desktop:runNow', sessionId),
  openExternal: (url) => ipcRenderer.invoke('desktop:openExternal', url),
  retry: () => ipcRenderer.invoke('desktop:retry'),
  // "Start Replayable when I sign in to this computer": { ok, supported, enabled }.
  getStartAtLogin: () => ipcRenderer.invoke('desktop:startAtLogin:get'),
  setStartAtLogin: (enabled) => ipcRenderer.invoke('desktop:startAtLogin:set', enabled === true),
  // Firefox and WebKit on this computer ('firefox' | 'webkit'); progress arrives in status().browsers.
  installBrowser: (engine) => ipcRenderer.invoke('desktop:browsers:install', String(engine)),
  cancelBrowserInstall: (engine) => ipcRenderer.invoke('desktop:browsers:cancel', String(engine)),
  // The AI agent (desktop/src/agentProcess.js): one run at a time, on this machine.
  agent: {
    // The agent's browser is headless (1.1.19 and later): the page offers take control and
    // show it on the live view, as for a cloud run.
    inApp: true,
    start: (config) => ipcRenderer.invoke('desktop:agent:start', config),
    command: (cmd) => ipcRenderer.invoke('desktop:agent:command', cmd),
    state: () => ipcRenderer.invoke('desktop:agent:state'),
    shot: (step) => ipcRenderer.invoke('desktop:agent:shot', step),
    clear: () => ipcRenderer.invoke('desktop:agent:clear'),
    onEvent: (cb) => { agentListeners.add(cb); return () => agentListeners.delete(cb); },
  },
});
