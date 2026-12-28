// Replayable desktop app: the web dashboard in a window, plus the things only a native
// app can do, all in the background:
//   1. run the local worker (the hosted runner's engine) on this machine,
//   2. keep on-device schedules that trigger runs on an interval or at a time of day,
//   3. sign in through the browser hand-off when the user picks single sign-on,
//   4. live in the tray and auto-update.
// There is no native UI of its own: the dashboard is the UI. The pages learn they are
// inside the app through `window.qaDesktop` (dashboardPreload.cjs) and show the machine's
// state where it belongs (Workers page, sign-in page). The worker is the CLI worker from
// @replayable/cli, launched as a child Node process so a browser crash never takes the
// app down.
import { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, shell, Notification, powerMonitor, dialog, net } from 'electron';
import fs from 'fs';
import { createOpenServer } from './openServer.js';
import { createRunNotices, nextReadIn } from './runNotices.js';
import { staysInApp, isDashboardPage, safeExternal, isOpenLink, hasOpenLink, APP_LINK_SCHEME } from './navigation.js';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { loadSettings, saveSettings } from './settings.js';
import { chooseUserData } from './profile.js';
import { loginItemSupported, loginItemSettings, loginItemQuery, startedAtLogin } from './loginItem.js';
import { parseTimeOfDay } from './nextRun.js';
import { WorkerProcess } from './workerProcess.js';
import { AgentProcess, attentionFor } from './agentProcess.js';
import { createReconnect } from './reconnect.js';
import { Scheduler } from './scheduler.js';
import { ensureBrowsers, browsersPath, runCli, useRelay, relayEnv } from './browsers.js';
import { createNetRelay, chooseApiBase } from './netRelay.js';
import { EngineInstalls } from './engineInstalls.js';
import { sessionState, sessionMessage, decideFiring, couldNotReach, shouldNotify, quitWarning } from './scheduleGuard.js';
import { PlatformApi } from './platformApi.js';
import { schedulesOf, withSchedulesOf, belongsHere, waitingElsewhere, leftBehindMessage } from './workspaceSchedules.js';
import { deriveDashboardUrl, applySession, rememberWorkerKey, signedOut, serverFor, onServer } from './account.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let tray = null;
let window = null;
let worker = null;
let scheduler = null;
let quitAsking = false;        // the "schedules will not run" question is on screen
const runTitles = new Map();   // run id → test name, for runs this app started itself (tray: "Running …")
let settings = null;
let api = null;
let dashboardState = { state: 'idle', error: null };   // idle | loading | ready | failed
let workerKeyError = null;                             // why this machine has no worker key (e.g. member role)
let workerError = null;                                // why the last start failed (shown on the Workers page)
let preparing = false;                                 // first-run browser download in progress
let pausedMeanwhile = false;   // Pause or sign-out while the first browser download ran
// Firefox and WebKit on this computer (engineInstalls.js): what is installed, downloads in progress.
const engines = new EngineInstalls({ run: runCli, onChange: () => broadcast() });
// The sign-in hand-off in progress, if any: { code, secret, state: waiting|failed, error, connectUrl, timer }.
let handoff = null;
let renewFailed = false;                               // the last attempt to renew the session did not work
let renewing = null;                                   // the renewal request in flight, if any
let lastSessionState = null;                           // to notify once when the session state changes
let openServer = null;                                 // src/openServer.js: the extension's way into this window
let relay = null;                                      // src/netRelay.js: the engine's way out, by the app's own network path

function dashboardUrl() { return deriveDashboardUrl(settings.apiUrl, settings.dashboardUrl); }
function cancelHandoff() { if (handoff?.timer) clearTimeout(handoff.timer); handoff = null; }

// Icons ship under src/assets (copied from shared/design/brand) so they are inside the
// packaged app: electron-builder's "files" list takes src/**, and build/ holds only the
// resources it consumes at build time (build/icon.png for the app, DMG and installer icon).
const ASSETS = path.join(__dirname, 'assets');

function iconFor(state) {
  // macOS menu bar: 16 px black-on-transparent template images (idle mark, running mark);
  // the @2x files beside them are picked up by name and the system tints them for light
  // and dark menu bars. Windows and Linux trays want a coloured icon, so they get the
  // brand mark; the tooltip and menu carry the state there.
  const file = process.platform === 'darwin'
    ? path.join(ASSETS, state === 'running' ? 'trayRunningTemplate.png' : 'trayTemplate.png')
    : path.join(ASSETS, 'icon-32.png');
  const img = nativeImage.createFromPath(file);
  if (img.isEmpty()) return nativeImage.createEmpty();
  if (process.platform === 'darwin') img.setTemplateImage(true);
  return img;
}

// macOS takes the window and dock icon from the app bundle; Windows and Linux take the
// window's own (taskbar, alt-tab, dock in dev).
const windowIcon = process.platform === 'darwin' ? undefined : path.join(ASSETS, 'icon-256.png');

function createWindow() {
  if (window) { window.show(); window.focus(); return window; }
  window = new BrowserWindow({
    width: 1280, height: 840, minWidth: 900, minHeight: 600, show: false, title: 'Replayable', icon: windowIcon,
    webPreferences: { preload: path.join(__dirname, 'dashboardPreload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const wc = window.webContents;
  wc.setWindowOpenHandler(({ url }) => { if (safeExternal(url)) shell.openExternal(url); return { action: 'deny' }; });
  // The window has no back button: a page on another site would be a dead end, and it
  // would run with this window's preload. Both a navigation and a server redirect off the
  // dashboard are stopped and handed to the system browser.
  const guard = (event, url) => {
    if (staysInApp(url, dashboardUrl(), { appDir: path.join(__dirname, 'renderer') })) return;
    event.preventDefault();
    if (safeExternal(url)) shell.openExternal(url);
  };
  wc.on('will-navigate', guard);
  wc.on('will-redirect', guard);
  wc.on('did-start-loading', () => setDashboard('loading', null));
  wc.on('did-finish-load', () => { if (dashboardState.state !== 'failed') { setDashboard('ready', null); reconnect.reset(); } });
  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    setDashboard('failed', `${desc || code} at ${url}`);
    window?.loadFile(path.join(__dirname, 'renderer', 'offline.html'), { query: { url: dashboardUrl(), error: desc || String(code) } });
    // Usually a few seconds (the service restarting after an update, a dropped connection):
    // keep trying without making the person press anything.
    reconnect.failed();
  });
  loadDashboard();
  window.once('ready-to-show', () => window.show());
  window.on('close', (e) => { if (!app.isQuitting) { e.preventDefault(); window.hide(); sayStillRunning(); } }); // tray app: closing hides
  window.on('closed', () => { window = null; });
  return window;
}

// Closing the window does not stop the app, and nothing on screen says so: tell the person
// once, the first time they close it.
const TRAY_NAME = process.platform === 'darwin' ? 'menu bar' : 'tray';
function sayStillRunning() {
  if (settings.closeNoticeShown) return;
  settings = { ...settings, closeNoticeShown: true }; saveSettings(settings);
  try { new Notification({ title: 'Replayable', body: `Replayable keeps running in the ${TRAY_NAME}. Quit from its menu.` }).show(); } catch { /* notifications unavailable */ }
}

// Something is waiting for the person (an AI agent run paused or reached review): a system
// notification, and the window comes forward. Clicking the notification shows it too.
let lastAttention = 0;
function attention(message) {
  const body = String(message || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  if (!body || Date.now() - lastAttention < 3000) return;
  lastAttention = Date.now();
  try {
    const n = new Notification({ title: 'Replayable', body });
    n.on('click', () => bringToFront());
    n.show();
  } catch { /* notifications unavailable */ }
  bringToFront();
}

// "Start Replayable when I sign in to this computer" (loginItem.js).
// status() is built on every change (each line the worker logs), and asking the system is
// not free: the answer is kept for half a minute, and dropped when the app changes it.
let loginItemSeen = null;      // { at, value }
function startAtLoginStatus() {
  if (loginItemSeen && Date.now() - loginItemSeen.at < 30_000) return loginItemSeen.value;
  const supported = loginItemSupported({ platform: process.platform, isPackaged: app.isPackaged });
  let enabled = false;
  if (supported) { try { enabled = !!app.getLoginItemSettings(loginItemQuery(process.platform)).openAtLogin; } catch { /* treated as off */ } }
  loginItemSeen = { at: Date.now(), value: { supported, enabled } };
  return loginItemSeen.value;
}
function setStartAtLogin(enabled) {
  if (!loginItemSupported({ platform: process.platform, isPackaged: app.isPackaged })) return { ok: false, error: 'Starting at sign-in is available in the installed app on Windows and Mac.' };
  app.setLoginItemSettings(loginItemSettings(process.platform, !!enabled));
  loginItemSeen = null;
  broadcast();
  return { ok: true, ...startAtLoginStatus() };
}

// Automatic retries while the "Can't reach Replayable" page is showing (reconnect.js).
const reconnect = createReconnect({ load: () => { if (window && dashboardState.state === 'failed') loadDashboard(); } });

function loadDashboard() {
  if (!window) return;
  setDashboard('loading', null);
  window.loadURL(dashboardUrl()).catch((err) => setDashboard('failed', err.message));
}

// A dashboard path the extension asked to open (a saved session, a run): the window is
// shown, focused and navigated. The dashboard origin is ours; the path was validated.
function openDashboardPath(p) {
  const w = createWindow();
  if (w.isMinimized()) w.restore();
  w.show(); w.focus();
  app.focus?.({ steal: true });
  setDashboard('loading', null);
  return w.loadURL(`${dashboardUrl()}${p}`).catch((err) => setDashboard('failed', err.message));
}

function setDashboard(state, error) { dashboardState = { state, error }; broadcast(); }

// The stored session as the schedules see it: { state: none|ok|expiring|expired, expiresAt }.
function currentSession() { return sessionState(settings.token, Date.now()); }

// User sessions last 7 days and the app is meant to stay open for weeks. Inside the
// renewal window, trade the token for a fresh one; the page gets it without a reload.
function renewSessionIfDue() {
  if (renewing) return renewing;
  const token = settings.token;
  if (!currentSession().renewable || !settings.orgId) return Promise.resolve();
  renewing = (async () => {
    try {
      // A separate client: the shared one must keep its token if the user signs out meanwhile.
      const fresh = await new PlatformApi(settings.apiUrl, token).renewSession(settings.orgId);
      if (settings.token !== token || !fresh.token) return;
      settings = { ...settings, token: fresh.token }; saveSettings(settings);
      api = new PlatformApi(settings.apiUrl, settings.token);
      renewFailed = false;
      try { window?.webContents.send('desktop:tokenRenewed', settings.token); } catch { /* window gone */ }
    } catch {
      // API keys and offline spells end up here; the state stays visible in status().
      renewFailed = true;
    } finally { renewing = null; }
  })();
  return renewing;
}

// Runs at start and on a timer: renew when due and say so, once, when the session can
// no longer be used, instead of letting scheduled runs fail quietly.
async function watchSession() {
  await renewSessionIfDue();
  const session = currentSession();
  const key = `${session.state}:${renewFailed}`;
  if (key === lastSessionState) return;
  const first = lastSessionState === null;
  lastSessionState = key;
  const loud = session.state === 'expired' || (session.state === 'expiring' && renewFailed);
  if (loud) new Notification({ title: 'Replayable', body: sessionMessage(session) }).show();
  if (loud || !first) broadcast();
}

// One firing of an on-device schedule. Every outcome is recorded on the schedule
// (`lastOutcome`, shown through status().schedules) and skipped firings say why.
// `lastTry`: false while there is time for another try (scheduler.js); then a computer that is not ready
// yet says nothing, and the schedule stays due.
async function fireSchedule(sessionId, schedule, { lastTry = true } = {}) {
  await renewSessionIfDue();
  const session = currentSession();
  const workerState = preparing ? 'starting' : (worker?.state || 'stopped');
  let previousRunStatus = null;
  if (schedule.lastRunId && session.state !== 'none' && session.state !== 'expired' && workerState === 'running') {
    // Unknown (offline, run deleted) counts as finished: the trigger below reports a real failure.
    try { previousRunStatus = schedule.kind === 'saved-batch' ? await api.batchStatus(schedule.lastRunId) : await api.runStatus(schedule.lastRunId); } catch { previousRunStatus = null; }
  }
  const decision = decideFiring({ session, workerState, previousRunStatus });
  if (decision.again && !lastTry) return { again: true };
  const at = new Date().toISOString();
  let outcome;
  if (!decision.fire) {
    outcome = { state: 'skipped', reason: decision.reason, message: decision.message, runId: null, at };
  } else {
    try {
      if (schedule.kind === 'saved-batch') {
        // `sessionId` holds the saved batch's id; `lastRunId` the batch it last started.
        schedule.lastRunId = await api.startSavedBatch(sessionId);
        outcome = { state: 'queued', reason: null, message: 'Scheduled batch started', runId: null, batchId: schedule.lastRunId, at };
      } else {
      const run = await api.triggerLocalRun(sessionId, { scheduled: true });
      schedule.lastRunId = run?.id || null;
      rememberRun(schedule.lastRunId, schedule.title);
      outcome = { state: 'queued', reason: null, message: 'Scheduled run queued', runId: schedule.lastRunId, at };
      }
    } catch (err) {
      if (!lastTry && couldNotReach(err)) return { again: true };
      outcome = { state: 'failed', reason: 'error', message: `Scheduled run failed: ${err.message}`, runId: null, at };
    }
  }
  if (shouldNotify(schedule.lastOutcome, outcome)) {
    const title = schedule.title ? `${schedule.title}: ` : '';
    new Notification({ title: 'Replayable', body: outcome.state === 'skipped' ? `${title}${outcome.message}` : outcome.message }).show();
  }
  schedule.lastOutcome = outcome;
  belongsHere(schedule, settings.orgId);
  saveSettings(settings); broadcast(); // lastRunAt / lastOutcome moved
  return { skipped: outcome.state === 'skipped' };
}

// The test the worker is running now, or null: { runId, title }. The worker's log names the
// run; its name is known only for runs this app started (a schedule, "Run now").
function rememberRun(runId, title) {
  if (!runId || !title) return;
  runTitles.set(runId, String(title));
  while (runTitles.size > 50) runTitles.delete(runTitles.keys().next().value);
}
function currentJob() {
  const job = worker?.state === 'running' ? worker.job : null;
  return job ? { runId: job.runId, title: runTitles.get(job.runId) || null } : null;
}

// The schedules of the workspace signed in to (workspaceSchedules.js): what is shown and what fires.
function schedulesHere() { return schedulesOf(settings.schedules, settings.orgId); }
function reloadSchedules() { scheduler?.reload(schedulesHere()); }

// Schedules as the pages see them: each with when it fires next.
function schedulesWithNext() {
  return schedulesHere().map((s) => {
    const due = s?.enabled && scheduler ? scheduler.nextRun(s) : null;
    return { ...s, nextRunAt: due === null || due === undefined ? null : new Date(due || Date.now()).toISOString() };
  });
}

// What status().session carries; `message` is set only when the user has to act.
function sessionStatus() {
  const session = currentSession();
  const needsSignIn = session.state === 'expired' || (session.state === 'expiring' && renewFailed);
  return { state: session.state, expiresAt: session.expiresAt, needsSignIn, message: needsSignIn ? sessionMessage(session) : null };
}

// What the dashboard pages read through window.qaDesktop.status().
function status() {
  return {
    version: app.getVersion(),
    platform: process.platform,
    apiUrl: settings.apiUrl,
    dashboardUrl: dashboardUrl(),
    signedIn: !!settings.token,
    session: sessionStatus(),
    orgId: settings.orgId || null,
    hostname: os.hostname(),
    worker: {
      state: preparing ? 'starting' : (worker?.state || 'stopped'),   // stopped | starting | running | crashed
      hasKey: !!settings.workerKey,
      keyError: workerKeyError,
      error: workerError,
      autoStart: !!settings.autoStartWorker,
      evidence: settings.evidence,
      proxyUrl: settings.proxyUrl || null,
      showBrowser: settings.showBrowser === true,
      runNotices: settings.runNotices !== false,
      job: currentJob(),
      browsersReady: settings.browsersReady === true,
      log: worker?.recentLog() || [],
    },
    // Chromium, Firefox, WebKit: { id, label, installed, installing: { percent, total, forRun } | null, error }.
    browsers: engines.snapshot(worker?.download || null),
    schedules: schedulesWithNext(),
    schedulesElsewhere: waitingElsewhere(settings.schedules, settings.orgId, settings.orgs),
    startAtLogin: startAtLoginStatus(),
    // No self-update in the open-source edition: a new version is installed by hand.
    update: { automatic: false, ready: null, available: null, downloadUrl: null },
    handoff: handoff ? { code: handoff.code, state: handoff.state, error: handoff.error, connectUrl: handoff.connectUrl } : null,
    dashboard: dashboardState,
  };
}

function broadcast() {
  try { window?.webContents.send('desktop:status', status()); } catch { /* window gone */ }
  refreshTray();
}

function refreshTray() {
  if (!tray) return;
  const running = worker?.state === 'running';
  const job = currentJob();
  const jobLabel = job ? (job.title ? `Running ${job.title.length > 60 ? `${job.title.slice(0, 59)}…` : job.title}` : 'Running a test') : null;
  tray.setImage(iconFor(running ? 'running' : 'idle'));
  tray.setToolTip(`Replayable ${app.getVersion()} — ${jobLabel ? jobLabel.replace(/^R/, 'r') : running ? 'ready to run tests' : 'paused'}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: jobLabel || (running ? 'This computer is ready to run tests' : 'Test runs on this computer are paused'), enabled: false },
    { label: running ? 'Pause' : 'Resume', enabled: !!settings.token, click: () => (running ? stopWorker() : startWorker()) },
    { type: 'separator' },
    { label: 'Open Replayable', click: () => createWindow() },
    { label: 'Open in browser', click: () => shell.openExternal(dashboardUrl()) },
    { type: 'separator' },
    // Which version this is, where a Windows user looks for it (on a Mac the app menu's About says it,
    // Windows has no such menu, and the dashboard said it only on Where tests run).
    { label: `Version ${app.getVersion()}`, enabled: false },
    { label: 'About Replayable', click: () => app.showAboutPanel() },
    { type: 'separator' },
    // before-quit asks first when schedules are defined.
    { label: 'Quit', click: () => app.quit() },
  ]));
}

// The key this computer runs tests with is plumbing: mint one the first time a user who may
// do so signs in. Members cannot; the Where tests run page then says to ask an admin.
async function ensureWorkerKey() {
  if (settings.workerKey || !settings.token || !settings.canSwitchOrg) return !!settings.workerKey;
  try {
    const { token } = await api.createWorkerKey(`${os.hostname()} (desktop app)`);
    settings = rememberWorkerKey(settings, token); saveSettings(settings);
    workerKeyError = null;
    return true;
  } catch (err) {
    workerKeyError = /403|owner|admin|role/i.test(err.message)
      ? 'Only an owner or admin can allow a computer to run tests for this workspace. Ask one to sign in to Replayable on this computer once; after that it runs tests for everyone who signs in here.'
      : err.message;
    return false;
  }
}

// A test started or ended on a computer, and it concerns the person signed in here (their
// own run, or a run on a computer of theirs): a system notification (runNotices.js), which
// opens the run in this window when it is clicked. The same person may be signed in on
// several computers, so each app reads it from the platform every few seconds instead of
// from its own engine. Shown notifications are kept for a while: one the garbage collector
// took no longer answers a click.
const NOTICE_EVERY_MS = 5000;
const shownNotices = [];
const runNotices = createRunNotices({
  enabled: () => settings?.runNotices !== false,
  thisComputer: () => settings?.workerName || os.hostname(),
  show: ({ title, body, open, silent }) => {
    console.log(`[desktop] notice: ${title} | ${body}`);
    const n = new Notification({ title, body, silent: silent === true });
    if (open) n.on('click', () => { openDashboardPath(open); });
    n.show();
    shownNotices.push(n);
    while (shownNotices.length > 20) shownNotices.shift();
  },
});
let noticeSince = null;      // the platform's clock at the last answer: what is newer is read next
let noticeFor = null;        // whose answers those were (another person or organization starts afresh)
let noticeFailures = 0;
// One chain: each round arranges the next (runNotices.js nextReadIn), so two never overlap.
async function readRunNotices() {
  let status = null;
  try {
    const who = settings?.token && settings.runNotices !== false ? `${settings.orgId}|${settings.userLabel}` : null;
    if (who !== noticeFor) { noticeFor = who; noticeSince = null; noticeFailures = 0; }
    if (who && api) {
      const answer = await api.runNotices(noticeSince);
      const same = who === noticeFor;       // nobody signed out or changed organization meanwhile
      // The first answer only says from when: what happened before the app was open is not news.
      if (same && noticeSince) runNotices.handle(answer.runs);
      if (same && answer.now) noticeSince = new Date(answer.now).toISOString();
      noticeFailures = 0;
    }
  } catch (err) {
    noticeFailures++; status = err?.status ?? null;
  } finally {
    setTimeout(() => { readRunNotices(); }, nextReadIn({ everyMs: NOTICE_EVERY_MS, failures: noticeFailures, status })).unref?.();
  }
}

// Whose computer this is, said to the platform so that this person's runs come here first
// (and, on a plan where computers are not shared, only here). Said after the test engine
// has started, a few times: its registration has to have arrived first, and the answer is
// the same when the platform already knows. Nothing depends on it locally.
const CLAIM_AFTER_MS = [5000, 30000, 120000];
let claimTimers = [];
function claimThisComputer() {
  for (const t of claimTimers) clearTimeout(t);
  claimTimers = CLAIM_AFTER_MS.map(ms => setTimeout(() => {
    if (!settings.token || !settings.workerKey || !api) return;
    api.claimComputer(settings.workerKey, os.hostname()).catch(() => { /* an older server, a viewer, no connection: the computer stays nobody's in particular */ });
  }, ms));
  for (const t of claimTimers) t.unref?.();
}

async function startWorker() {
  if (!settings.token) return { ok: false, error: 'Sign in first' };
  if (preparing) return { ok: true };
  if (!(await ensureWorkerKey())) { broadcast(); return { ok: false, error: workerKeyError || 'This computer is not allowed to run tests for this workspace yet' }; }
  worker = worker || new WorkerProcess({ onChange: broadcast, onDownloadEnd: () => engines.refresh() });
  try {
    // Checked on every start, not once: an app update can bundle a Playwright that
    // expects a newer Chromium, and the directory can be deleted. `browsersReady` only
    // mirrors the result for the Workers page.
    try {
      await ensureBrowsers({
        log: (m) => worker.appendLog(m),
        onInstall: () => { preparing = true; pausedMeanwhile = false; workerError = null; settings.browsersReady = false; broadcast(); },
      });
    } finally { preparing = false; }
    if (!settings.browsersReady) { settings.browsersReady = true; saveSettings(settings); }
    // Paused or signed out while the browser was being downloaded: it stays that way.
    if (pausedMeanwhile) { pausedMeanwhile = false; broadcast(); return { ok: true }; }
    // The engine reaches the platform through the app's own network path (netRelay.js: the
    // system's proxy and certificates, which Node's own networking has neither of). Without
    // the relay it connects by itself, as it always did.
    // Which of the two reaches the platform is asked first (chooseApiBase).
    const way = await chooseApiBase({ relayBase: relay?.apiBase() || null, directBase: settings.apiUrl });
    worker.appendLog(way.via === 'app'
      ? `connecting to Replayable through the app's own connection${way.why ? ` (it is not answering yet: ${way.why})` : ''}`
      : `connecting to Replayable directly${way.why && way.why !== 'no relay' ? ` (the app's own connection did not get there: ${way.why})` : ''}`);
    await worker.start({
      appVersion: app.getVersion(),
      env: { ...process.env, ...relayEnv() },
      apiUrl: way.base, workerKey: settings.workerKey, name: settings.workerName || os.hostname(),
      kind: 'desktop', evidence: settings.evidence, servePort: settings.servePort, proxyUrl: settings.proxyUrl || null,
      headed: settings.showBrowser === true, browsersPath: browsersPath(),
      // A run sent here in Firefox or WebKit downloads that browser the first time (cli/src/engines.js).
      installBrowsers: true,
    });
    engines.refresh();   // Chromium may just have been downloaded
    workerError = null;
    broadcast();
    claimThisComputer();
    return { ok: true };
  } catch (err) {
    // Never silent: the Workers page shows this and offers Resume to try again.
    workerError = `Could not start the test engine: ${err.message}`;
    worker.appendLog(`! ${workerError}`);
    broadcast();
    return { ok: false, error: workerError };
  }
}

// The AI agent ("Create a test with AI" in the dashboard): a child process that drives a
// headless browser on this machine and reports to the page that started it. The page shows
// that browser as a live stream and the person steps in from there (take control, show it),
// as in a cloud run: no second window opens on the screen. It signs in to
// the platform as the person using the app; the model key stays on the server.
let agent = null;
function agentProcess() {
  agent = agent || new AgentProcess({
    onEvent: (e) => {
      try { window?.webContents.send('desktop:agent', e); } catch { /* window gone; the run keeps its history */ }
      // A pause or the review waits for the person, who is rarely looking at this window.
      const needsPerson = attentionFor(e);
      if (needsPerson) attention(needsPerson);
    },
    // The agent died mid-run: close its recording so the test does not stay "recording".
    onOrphan: (sessionId) => { api.call('PUT', `/sessions/${sessionId}/complete`).catch(() => {}); },
  });
  return agent;
}
async function startAgent(cfg) {
  if (!settings.token) return { ok: false, error: 'Sign in first' };
  const a = agentProcess();
  if (a.active) return { ok: false, error: 'The agent is already working on a run. Finish or stop that one first.' };
  // The same check the worker makes: the browser this app version expects must be there.
  // The installer's output goes to the worker log (Workers page) so a failure can be read in full.
  const log = (m) => worker?.appendLog(m);
  try { await ensureBrowsers({ log }); } catch (err) { log(`! Could not prepare the browser for the agent: ${err.message}`); return { ok: false, error: `Could not prepare the browser: ${err.message}` }; }
  const c = cfg || {};
  return a.start({
    apiUrl: settings.apiUrl, token: settings.token, proxy: settings.proxyUrl || null, headless: true,
    instruction: String(c.instruction || ''), targetUrl: String(c.targetUrl || ''), projectId: String(c.projectId || ''),
    variables: c.variables && typeof c.variables === 'object' ? Object.fromEntries(Object.entries(c.variables).slice(0, 30).map(([k, v]) => [String(k), String(v)])) : {},
  }, { browsersPath: browsersPath() });
}

async function stopWorker() {
  if (preparing) pausedMeanwhile = true;
  await worker?.stop();
  broadcast();
  return { ok: true };
}

// Signing out ends the session everywhere: the worker (it leases jobs with this
// organization's key), the dashboard, and the stored token.
async function logout() {
  if (!settings.token) return { ok: true };
  if (preparing) pausedMeanwhile = true;
  await worker?.stop();
  settings = signedOut(settings); saveSettings(settings);
  reloadSchedules();
  api = new PlatformApi(settings.apiUrl, null);
  workerKeyError = null;
  broadcast();
  return { ok: true };
}

// A new session (sign-in, organization switch) re-scopes the stored token and the worker
// key; the worker restarts with the new organization's key. `pushToDashboard` hands the
// token to the page (it reloads signed in); false when the page already holds it.
async function adoptSession(session, { pushToDashboard = true } = {}) {
  const wasRunning = worker?.state === 'running' || worker?.state === 'starting';
  await worker?.stop();
  const from = { id: settings.orgId, name: settings.orgName };
  settings = applySession(settings, session); saveSettings(settings);
  reloadSchedules();
  const stops = leftBehindMessage(settings.schedules, from, { id: settings.orgId, name: settings.orgName });
  if (stops) new Notification({ title: 'Replayable', body: stops }).show();
  api = new PlatformApi(settings.apiUrl, settings.token);
  workerKeyError = null;
  renewFailed = false;
  if (pushToDashboard) window?.webContents.send('desktop:session', settings.token);
  broadcast();
  if ((wasRunning || settings.autoStartWorker)) startWorker().catch(() => {});
  else ensureWorkerKey().then(broadcast).catch(() => {});
}

// The dashboard signed in (password, API key), switched organization or signed out in
// its own UI: follow it so there is one identity across the app.
async function dashboardTokenChanged(token) {
  if (!token) { await logout(); return; }
  if (token === settings.token) return;
  try {
    const probe = new PlatformApi(settings.apiUrl, token);
    const me = await probe.me();
    await adoptSession({ ...me, token }, { pushToDashboard: false });
  } catch { /* unusable token: the page will show its own error */ }
}

// Sign in through the browser hand-off (used for single sign-on, which cannot come back to an embedded window):
// open the dashboard's /connect page in the system browser, poll for the approved session.
async function startHandoff() {
  cancelHandoff();
  try {
    const probe = new PlatformApi(settings.apiUrl, null);
    const h = await probe.startHandoff(`${os.hostname()} (desktop app)`);
    const connectUrl = settings.dashboardUrl ? `${dashboardUrl()}/connect?code=${encodeURIComponent(h.code)}&client=desktop` : h.connectUrl;
    handoff = { code: h.code, secret: h.secret, expiresAt: h.expiresAt, state: 'waiting', error: null, connectUrl, timer: null };
    broadcast();
    shell.openExternal(connectUrl);
    const poll = async () => {
      if (!handoff || handoff.code !== h.code) return;
      try {
        const r = await probe.claimHandoff(h.code, h.secret);
        if (r.status === 'pending') {
          if (new Date(h.expiresAt) < new Date()) { handoff = { ...handoff, state: 'failed', error: 'The sign-in code expired. Try again.' }; broadcast(); return; }
          handoff.timer = setTimeout(poll, (h.pollSeconds || 2) * 1000); return;
        }
        handoff = null;
        await adoptSession(r.session);
        createWindow();
      } catch (err) { handoff = { ...handoff, state: 'failed', error: err.message }; broadcast(); }
    };
    handoff.timer = setTimeout(poll, 1500);
    return { ok: true, code: h.code, connectUrl };
  } catch (err) {
    handoff = null; broadcast();
    return { ok: false, error: err.message };
  }
}

// The session token and every command go only to the dashboard itself: the app's window,
// its main frame, on the dashboard's origin. A page of another origin that ever got loaded
// there (a redirect, a link) gets nothing.
function fromWindow(e) { return !!window && e.sender === window.webContents; }
function fromDashboard(e) {
  if (!fromWindow(e)) return false;
  const url = e.senderFrame?.url || e.sender.getURL();
  return (!e.senderFrame || e.senderFrame === e.sender.mainFrame) && isDashboardPage(url, dashboardUrl());
}
// The app's own offline page (a file in renderer/) may only point the app at another server.
function fromOfflinePage(e) {
  if (!fromWindow(e)) return false;
  const url = e.senderFrame?.url || e.sender.getURL();
  return /^file:/.test(url) && staysInApp(url, dashboardUrl(), { appDir: path.join(__dirname, 'renderer') });
}

function wireIpc() {
  // The preload asks for the token before the web app boots.
  ipcMain.on('desktop:token', (e) => { e.returnValue = fromDashboard(e) && settings.token ? settings.token : null; });
  ipcMain.on('desktop:tokenChanged', (e, token) => { if (fromDashboard(e)) dashboardTokenChanged(token).catch(() => {}); });
  // Synchronous variant used on page unload: a cleared slot must be forgotten before the
  // next load asks for the token, so drop it here and finish the rest asynchronously.
  ipcMain.on('desktop:tokenChangedSync', (e, token) => {
    if (fromDashboard(e)) {
      if (!token) { settings = signedOut(settings); saveSettings(settings); }
      dashboardTokenChanged(token).catch(() => {});
    }
    e.returnValue = true;
  });
  const OFFLINE_PAGE_MAY = new Set(['desktop:status', 'desktop:retry']);
  const handle = (channel, fn) => ipcMain.handle(channel, async (e, ...args) => {
    if (!(fromDashboard(e) || (OFFLINE_PAGE_MAY.has(channel) && fromOfflinePage(e)))) return { ok: false, error: 'not allowed' };
    try { return await fn(...args); } catch (err) { return { ok: false, error: err.message }; }
  });
  handle('desktop:status', () => status());
  handle('desktop:signIn', () => startHandoff());
  handle('desktop:cancelSignIn', () => { cancelHandoff(); broadcast(); return { ok: true }; });
  handle('desktop:signOut', () => logout());
  handle('desktop:worker:start', () => startWorker());
  handle('desktop:worker:stop', () => stopWorker());
  handle('desktop:settings', async (patch) => {
    const allowed = ['evidence', 'proxyUrl', 'autoStartWorker', 'showBrowser', 'runNotices'];
    const next = { ...settings };
    for (const k of allowed) if (k in (patch || {})) next[k] = patch[k];
    if (!['device', 'cloud'].includes(next.evidence)) next.evidence = 'device';
    next.showBrowser = next.showBrowser === true;
    next.runNotices = next.runNotices !== false;
    // The worker takes these at start: a change restarts it (a test in progress is queued again by the platform).
    const restart = (next.evidence !== settings.evidence || (next.proxyUrl || null) !== (settings.proxyUrl || null) || next.showBrowser !== (settings.showBrowser === true)) && worker?.state === 'running';
    settings = next; saveSettings(settings);
    if (restart) { await worker.stop(); await startWorker(); }
    broadcast();
    return { ok: true };
  });
  handle('desktop:schedules', (schedules) => {
    // `nextRunAt` is computed for the page (status()), never stored; a time of day that is not one is dropped.
    const clean = (Array.isArray(schedules) ? schedules : []).filter(s => s && typeof s === 'object').map(({ nextRunAt, atTime, ...s }) => (parseTimeOfDay(atTime) ? { ...s, atTime: String(atTime).trim(), everyMinutes: 1440 } : s));
    settings = { ...settings, schedules: withSchedulesOf(settings.schedules, settings.orgId, clean) }; saveSettings(settings);
    reloadSchedules(); broadcast();
    return { ok: true };
  });
  handle('desktop:runNow', async (sessionId) => {
    const run = await api.triggerLocalRun(sessionId);
    rememberRun(run?.id, (settings.schedules || []).find(s => s.sessionId === sessionId)?.title);
    return { ok: true, run };
  });
  handle('desktop:startAtLogin:get', () => ({ ok: true, ...startAtLoginStatus() }));
  handle('desktop:startAtLogin:set', (enabled) => setStartAtLogin(enabled === true));
  handle('desktop:openExternal', (url) => { if (safeExternal(url)) shell.openExternal(url); return { ok: true }; });
  handle('desktop:retry', () => { reconnect.reset(); loadDashboard(); return { ok: true }; });
  handle('desktop:browsers:install', (engine) => engines.start(String(engine)));
  handle('desktop:browsers:cancel', (engine) => engines.cancel(String(engine)));
  handle('desktop:agent:start', (cfg) => startAgent(cfg));
  handle('desktop:agent:command', (cmd) => agentProcess().command(cmd));
  handle('desktop:agent:state', () => ({ ok: true, ...agentProcess().snapshot() }));
  handle('desktop:agent:shot', (step) => ({ ok: true, shot: agentProcess().shot(step) }));
  handle('desktop:agent:clear', () => agentProcess().clear());
}

// The product name everywhere the OS shows one: userData path, notification titles and
// the dock/taskbar in dev (packaged builds take it from electron-builder's productName).
// Without this, dev runs are named after package.json ("@replayable/desktop").
app.setName('Replayable');
// Windows groups notifications and the taskbar entry under this id (the installer's appId).
if (process.platform === 'win32') app.setAppUserModelId('com.replayable.desktop');
// The installed app and a development run keep separate profiles (see profile.js).
app.setPath('userData', chooseUserData({
  isPackaged: app.isPackaged,
  installedDir: app.getPath('userData'),
  appData: app.getPath('appData'),
  override: process.env.QA_DESKTOP_USER_DATA,
  exists: fs.existsSync,
}));

app.whenReady().then(async () => {
  // An installed app talks to the hosted service and nothing else; `npm start` to the local
  // backend (account.js serverFor). There is no screen to change the server.
  const saved = loadSettings(app.getPath('userData'), { apiUrl: null });
  const apiUrl = serverFor({ envUrl: process.env.QA_API_URL, savedUrl: saved.apiUrl });
  settings = onServer(saved, apiUrl);
  if (settings !== saved) saveSettings(settings);
  PlatformApi.fetch = (url, opts) => net.fetch(url, opts);   // system proxy and certificates (platformApi.js)
  api = new PlatformApi(settings.apiUrl, settings.token);
  // The About box (the app menu on a Mac, "About Replayable" in the tray menu everywhere).
  app.setAboutPanelOptions({ applicationName: 'Replayable', applicationVersion: app.getVersion(), version: '', copyright: 'Replayable', website: '' });
  tray = new Tray(iconFor('idle'));
  tray.setToolTip('Replayable');
  tray.on('click', () => createWindow());
  worker = new WorkerProcess({ onChange: broadcast, onDownloadEnd: () => engines.refresh() });
  engines.refresh();
  scheduler = new Scheduler({ trigger: fireSchedule });
  for (const s of settings.schedules || []) belongsHere(s, settings.orgId);
  reloadSchedules();
  watchSession().catch(() => {});
  setInterval(() => watchSession().catch(() => {}), 15 * 60_000).unref?.();
  wireIpc();
  refreshTray();
  // Started by the system at sign-in: stay in the tray, the person did not ask for a window.
  let atLogin = false;
  try { atLogin = startedAtLogin({ platform: process.platform, argv: process.argv, info: process.platform === 'darwin' ? app.getLoginItemSettings() : null }); } catch { /* an ordinary start */ }
  if (!atLogin) createWindow();
  openServer = createOpenServer({ port: settings.openPort, version: app.getVersion(), dashboardUrl, onOpen: openDashboardPath, log: (m) => console.log(`[desktop] ${m}`) });
  openServer.start().catch(() => {});
  // Before the engine starts: its way to the platform and to the browser builds.
  relay = createNetRelay({ fetch: (url, init) => net.fetch(url, init), apiUrl: () => settings.apiUrl, log: (m) => console.log(`[desktop] ${m}`) });
  await relay.start().then(() => useRelay(relay)).catch((err) => { console.log(`[desktop] no relay (${err.message}): the engine connects by itself`); relay = null; });
  if (settings.token && settings.autoStartWorker) startWorker().catch(() => {});
  readRunNotices();
});

app.on('window-all-closed', (e) => { e?.preventDefault?.(); }); // tray app: keep running
// Schedules only run while the app is open, so quitting with schedules defined asks first.
// Not when an update is being installed (it starts again at once) and not when the system
// is shutting down: both set app.isQuitting before they quit.
app.on('before-quit', (event) => {
  if (!app.isQuitting) {
    if (quitAsking) { event.preventDefault(); return; }
    const warning = settings ? quitWarning(schedulesHere()) : null;
    if (warning) {
      event.preventDefault();
      quitAsking = true;
      const options = { type: 'question', buttons: ['Quit', 'Keep running'], defaultId: 1, cancelId: 1, message: 'Quit Replayable?', detail: warning };
      (window && window.isVisible() ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options))
        .then(({ response }) => { quitAsking = false; if (response === 0) { app.isQuitting = true; app.quit(); } })
        .catch(() => { quitAsking = false; });
      return;
    }
  }
  app.isQuitting = true; agent?.kill(); engines.cancelAll(); worker?.stop(); openServer?.stop().catch(() => {}); relay?.stop().catch(() => {});
});
// Shutting down or restarting the computer must never wait on a question (macOS and Linux
// send this; on Windows before-quit is not sent at shutdown at all).
app.whenReady().then(() => { try { powerMonitor.on('shutdown', () => { app.isQuitting = true; }); } catch { /* not available */ } });
app.on('activate', () => createWindow());

// "Open the desktop app" on the dashboard and the download page is an replayable://open
// link. macOS delivers it here (to the running app, or right after starting it); the link
// only shows the window. Registered at load: the event can arrive before the app is ready,
// and then the window is about to be created anyway.
function bringToFront() {
  if (!app.isReady() || !settings) return;
  const w = createWindow();
  if (w.isMinimized()) w.restore();
  w.show(); w.focus();
  app.focus?.({ steal: true });
}
app.on('open-url', (event, url) => {
  event.preventDefault();
  if (isOpenLink(url)) bringToFront();
});
// Windows and Linux: a link (or a second double-click on the icon) starts a SECOND copy of
// the app with the link as an argument. There must be only one Replayable per profile (one
// worker, one tray icon, one set of schedules), so the second copy hands over and quits,
// and the first shows its window. A second start without a link shows the window too:
// that is what double-clicking the icon of a running tray app should do.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => { if (hasOpenLink(argv) || !argv.some(a => /^[a-z][a-z0-9+.-]*:\/\//i.test(String(a)))) bringToFront(); });
}
// The installer declares the link type (package.json build.protocols); this also claims it
// at run time, which is what Windows needs. Not in development: it would point the link
// type at the bare Electron binary.
if (app.isPackaged) app.setAsDefaultProtocolClient(APP_LINK_SCHEME);
