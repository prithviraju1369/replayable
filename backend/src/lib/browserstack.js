// BrowserStack Automate as a bring-your-own-account browser grid. The organization stores
// its own username and access key (encrypted, organizations.settings); the runner connects
// Playwright to BrowserStack's CDP endpoint with those credentials and the browser target
// chosen for the run. Nothing is billed by us: the minutes are the customer's plan.
//
// Catalogue of browser targets a run can pick. `cdp` says whether the remote browser speaks
// the Chrome DevTools Protocol: the network capture (CDP Fetch domain) and so the network
// assertions only work there; on Firefox and WebKit those steps are reported "not checked".
// `engine` is the rendering engine behind the target (device emulation rules follow it).
// `suggested: false` marks the two Chrome targets: the same engine as the built-in Chromium
// every run can use for free, so they are selectable but never preselected or listed first.
// The Mac target is Playwright's WebKit build, the engine Safari is built on, NOT Safari
// itself: every label says "WebKit (Safari's engine)", never "Safari" alone.
export const WEBKIT_LABEL = "WebKit (Safari's engine)";
export const GRID_BROWSERS = [
  { id: 'edge-win11', label: 'Edge', os: 'Windows', osVersion: '11', browser: 'edge', browserVersion: 'latest', cdp: true, engine: 'chromium', suggested: true },
  { id: 'firefox-win11', label: 'Firefox', os: 'Windows', osVersion: '11', browser: 'playwright-firefox', browserVersion: 'latest', cdp: false, engine: 'firefox', suggested: true },
  { id: 'webkit-mac', label: WEBKIT_LABEL, os: 'OS X', osVersion: 'Sonoma', browser: 'playwright-webkit', browserVersion: 'latest', cdp: false, engine: 'webkit', suggested: true },
  { id: 'chrome-win11', label: 'Chrome', os: 'Windows', osVersion: '11', browser: 'chrome', browserVersion: 'latest', cdp: true, engine: 'chromium', suggested: false },
  { id: 'chrome-mac', label: 'Chrome', os: 'OS X', osVersion: 'Sonoma', browser: 'chrome', browserVersion: 'latest', cdp: true, engine: 'chromium', suggested: false },
];

export const DEFAULT_GRID_BROWSERS = ['edge-win11'];

// ── Built-in engines: Playwright's own Chromium, Firefox and WebKit ─────────────────────
// Run by our own runner, no BrowserStack account and no BrowserStack minutes. Only Chromium
// speaks CDP, so network checks are "not checked" on the other two (same handling as a
// BrowserStack Firefox/WebKit session).
export const LOCAL_ENGINES = [
  { id: 'chromium', label: 'Chromium', cdp: true },
  { id: 'firefox', label: 'Firefox', cdp: false },
  { id: 'webkit', label: WEBKIT_LABEL, cdp: false },
];
export const DEFAULT_ENGINE = 'chromium';

export function localEngine(id) {
  return LOCAL_ENGINES.find(e => e.id === id) || null;
}

// Normalizes `engines` of a run or batch request: null when absent (an ordinary Chromium
// run), else the list of engines, or a 400-style error.
export function requireEngines(engines) {
  if (engines === undefined || engines === null) return null;
  if (!Array.isArray(engines)) throw Object.assign(new Error('engines must be a list, for example ["chromium", "firefox", "webkit"]'), { status: 400 });
  const unique = [...new Set(engines.map(e => String(e).toLowerCase()))];
  if (unique.length === 0) throw Object.assign(new Error('Pick at least one browser engine'), { status: 400 });
  return unique.map(id => {
    const e = localEngine(id);
    if (!e) throw Object.assign(new Error(`Unknown engine "${id}". Known: ${LOCAL_ENGINES.map(x => x.id).join(', ')}`), { status: 400 });
    return e;
  });
}

// ── The browsers of a batch plan ────────────────────────────
// A plan keeps one list of ids (saved_batches.engines): built-in engines ("chromium") and BrowserStack
// browsers ("edge-win11") side by side, as the "Run test" window offers them. No id is in both lists.
export function planBrowser(id) {
  const key = String(id ?? '').toLowerCase();
  return localEngine(key) || gridBrowser(key);
}
export const isGridBrowser = (b) => !!b && !!gridBrowser(b.id);
export function requirePlanBrowsers(list) {
  if (list === undefined || list === null) return null;
  if (!Array.isArray(list)) throw Object.assign(new Error('engines must be a list, for example ["chromium", "firefox", "edge-win11"]'), { status: 400 });
  const unique = [...new Set(list.map(x => String(x).toLowerCase()))];
  if (!unique.length) throw Object.assign(new Error('Pick at least one browser'), { status: 400 });
  return unique.map(id => {
    const b = planBrowser(id);
    if (!b) throw Object.assign(new Error(`Unknown browser "${id.slice(0, 60)}". Known: ${[...LOCAL_ENGINES, ...GRID_BROWSERS].map(x => x.id).join(', ')}`), { status: 400 });
    return b;
  });
}

// Whether a list of engines is more than the plain Chromium run every plan has: it then
// needs the `crossBrowser` plan feature, like a BrowserStack run.
export function enginesNeedCrossBrowser(engines) {
  return !!engines && (engines.length > 1 || engines.some(e => e.id !== DEFAULT_ENGINE));
}

// What is stored on runs.grid for a built-in engine (the same column a BrowserStack target
// uses, told apart by `provider`).
export function engineRunColumn(engine) {
  return { provider: 'local', id: engine.id, engine: engine.id, label: engine.label, networkChecks: !!engine.cdp };
}

export function isBrowserStackGrid(g) {
  return !!g && typeof g === 'object' && g.provider === 'browserstack';
}

export function gridBrowser(id) {
  return GRID_BROWSERS.find(b => b.id === id) || null;
}

// Normalizes the `grid` part of a run request into a list of browser targets, or throws a
// 400-style error. Accepts `{ browsers: ['chrome-win11', ...] }` or `{ browser: 'chrome-win11' }`.
export function requireGridTargets(grid) {
  if (!grid || typeof grid !== 'object') return null;
  const ids = Array.isArray(grid.browsers) ? grid.browsers : grid.browser ? [grid.browser] : DEFAULT_GRID_BROWSERS;
  const unique = [...new Set(ids.map(String))];
  if (unique.length === 0) throw Object.assign(new Error('Pick at least one browser for the cross-browser run'), { status: 400 });
  if (unique.length > GRID_BROWSERS.length) throw Object.assign(new Error('Too many browsers in one run'), { status: 400 });
  return unique.map(id => {
    const b = gridBrowser(id);
    if (!b) throw Object.assign(new Error(`Unknown browser "${id}". Known: ${GRID_BROWSERS.map(x => x.id).join(', ')}`), { status: 400 });
    return b;
  });
}

// Human label for a target or a run's stored grid: "Chrome latest · Windows 11".
export function gridLabel(g) {
  if (!g) return '';
  const version = g.browserVersion && g.browserVersion !== 'latest' ? ` ${g.browserVersion}` : '';
  // Runs stored before the relabel say "Safari (WebKit)": the engine decides the name.
  const webkit = g.browser === 'playwright-webkit' || g.engine === 'webkit';
  const name = webkit ? WEBKIT_LABEL : g.label || gridBrowser(g.id)?.label || localEngine(g.engine)?.label || g.browser || '';
  if (g.provider === 'local' || !g.os) return `${name}${version}`.trim();
  return `${name}${version} · ${g.os} ${g.osVersion}`.trim();
}

// What goes into the job payload for the runner (credentials included: the job is the
// only place they travel, like basicAuth and secret variables).
export function gridJobPayload(target, { username, accessKey, sessionName, buildName, projectName }) {
  return {
    provider: 'browserstack',
    id: target.id, label: target.label,
    browser: target.browser, browserVersion: target.browserVersion, os: target.os, osVersion: target.osVersion,
    cdp: !!target.cdp, engine: target.engine || (target.cdp ? 'chromium' : 'firefox'),
    username, accessKey,
    sessionName: String(sessionName || '').slice(0, 255), buildName: String(buildName || '').slice(0, 255), projectName: String(projectName || '').slice(0, 255),
  };
}

// What is stored on runs.grid at creation (no credentials).
export function gridRunColumn(target) {
  return { provider: 'browserstack', id: target.id, label: target.label, browser: target.browser, browserVersion: target.browserVersion, os: target.os, osVersion: target.osVersion, engine: target.engine || null, networkChecks: !!target.cdp };
}

// ── Sites BrowserStack cannot reach ───────────────────────────────────────────
// A BrowserStack browser runs in their data centre: an address on the customer's own
// machine or network does not exist there (we do not run a BrowserStack Local tunnel).
export const GRID_PRIVATE_ADDRESS_MESSAGE = "BrowserStack's browsers cannot reach a site on your own network. Run it on this computer with Firefox or WebKit instead.";

export function isPrivateAddress(raw) {
  let host;
  try { host = new URL(String(raw || '').trim()).hostname.toLowerCase(); } catch { return false; }
  host = host.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return false;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  if (host.includes(':')) return host === '::1' || host === '::' || /^f[cd][0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host) || /^::ffff:(10|127|192\.168|172\.(1[6-9]|2\d|3[01])|169\.254)\./.test(host);
  return false;
}

// The first address a test opens (its first step with a web address), variables resolved
// by the caller. null when the test opens none.
export function firstAddress(actions = []) {
  for (const a of actions) {
    const url = typeof a?.url === 'string' ? a.url.trim() : '';
    if (a?.action_type === 'navigate' && /^https?:\/\//i.test(url)) return url;
  }
  return null;
}

// How many BrowserStack sessions an organization may have open at once: the parallels of
// its plan as read when the key was saved (organizations.settings.browserstack_plan), 1
// when that is unknown. jobService.leaseNext holds grid jobs to it.
export function gridParallels(settings) {
  const n = Number(settings?.browserstack_plan?.parallelsMax);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

// ── BrowserStack REST API (Automate) ─────────────────────────────────────────
const API = 'https://api.browserstack.com/automate';

function authHeader(username, accessKey) {
  return 'Basic ' + Buffer.from(`${username}:${accessKey}`).toString('base64');
}

// Verifies the credentials and returns the account's parallel capacity.
export async function fetchPlan(username, accessKey, { fetchImpl = fetch } = {}) {
  const res = await fetchImpl(`${API}/plan.json`, { headers: { Authorization: authHeader(username, accessKey) } });
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error('BrowserStack rejected the username or access key'), { status: 400, code: 'GRID_AUTH_FAILED' });
  if (!res.ok) throw Object.assign(new Error(`BrowserStack answered ${res.status}`), { status: 502 });
  const plan = await res.json();
  return {
    plan: plan.automate_plan || null,
    parallelsMax: plan.parallel_sessions_max_allowed ?? null,
    parallelsRunning: plan.parallel_sessions_running ?? null,
    queuedMax: plan.queued_sessions_max_allowed ?? null,
  };
}

// Session details after a run: the dashboard links to the session page and video.
export async function fetchSession(username, accessKey, sessionId, { fetchImpl = fetch } = {}) {
  const res = await fetchImpl(`${API}/sessions/${encodeURIComponent(sessionId)}.json`, { headers: { Authorization: authHeader(username, accessKey) } });
  if (!res.ok) throw new Error(`BrowserStack session lookup answered ${res.status}`);
  const s = (await res.json()).automation_session || {};
  return {
    sessionUrl: s.browser_url || null,
    publicUrl: s.public_url || null,
    videoUrl: s.video_url || null,
    remoteStatus: s.status || null,
    durationSeconds: s.duration ?? null,
    browserVersion: s.browser_version || null,
  };
}

// Marks the session passed/failed so the customer's BrowserStack dashboard agrees with ours.
export async function markSession(username, accessKey, sessionId, { status, reason }, { fetchImpl = fetch } = {}) {
  const res = await fetchImpl(`${API}/sessions/${encodeURIComponent(sessionId)}.json`, {
    method: 'PUT',
    headers: { Authorization: authHeader(username, accessKey), 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: status === 'failed' ? 'failed' : 'passed', reason: String(reason || '').slice(0, 255) }),
  });
  return res.ok;
}

// A run's failure reason that means BrowserStack turned the stored username and key away
// (the runner's sentences: engine/grid.js startFailureReason and connectGrid). The
// organization then remembers it (settings.browserstack_refused_at) until credentials are
// saved again or a session opens with them.
export function isGridCredentialRefusal(reason) {
  return /BrowserStack (refused the saved key|rejected the account credentials)/i.test(String(reason || ''));
}

// What a run on BrowserStack says about the stored credentials: 'refused', 'accepted' (a
// session opened, or the run passed) or null (nothing either way: busy parallels, a run
// still waiting, a run that is not on BrowserStack).
export function gridCredentialOutcome(run) {
  if (!run || !isBrowserStackGrid(run.grid)) return null;
  if (run.status === 'failed' && isGridCredentialRefusal(run.failure_reason)) return 'refused';
  if (run.grid.sessionId || run.status === 'completed') return 'accepted';
  return null;
}
