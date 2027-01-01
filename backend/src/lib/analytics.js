// Product analytics, first-party: the pure rules. What may be stored about an event, how a
// signed-out visitor is told apart without storing who they are, and the names used.
import crypto from 'crypto';

export const SOURCES = ['site', 'app', 'desktop', 'extension', 'server', 'api'];
const NAME = /^[a-z][a-z0-9_]{1,39}$/;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const BOT = /bot|crawl|spider|slurp|headless|lighthouse|pingdom|uptime|monitor|curl|wget|python-requests|node-fetch|axios|go-http|facebookexternalhit|preview/i;

// What the journey steps are called for people, in the order a customer meets them. The
// admin page lists these first; any other recorded name can still be picked for a funnel.
export const EVENT_LABELS = {
  page_view: 'Viewed a page', cta_click: 'Clicked a call to action on the site', click: 'Clicked a button', rage_click: 'Clicked the same thing repeatedly', error: 'Saw an error',
  signed_up: 'Signed up', email_confirmed: 'Confirmed their email', signed_in: 'Signed in', app_connected: 'Connected the recorder or desktop app',
  org_created: 'Created another organization', project_created: 'Created a project', recording_started: 'Started recording a test', recording_finished: 'Finished recording a test',
  check_added: 'Added a check', run_started: 'Ran a test', run_passed: 'Had a run pass', run_failed: 'Had a run fail', batch_started: 'Ran a batch',
  worker_started: 'Started the desktop app or a command-line worker', teammate_invited: 'Invited a teammate', invitation_accepted: 'Joined through an invitation',
  api_key_created: 'Created an API key', mcp_called: 'Used the MCP server', agent_run_started: 'Started an AI agent run',
  support_requested: 'Wrote to support',
};

// The same person on the same day gets the same id; tomorrow a different one. Built from the
// address and the browser's name, neither of which is kept, with a secret only we hold.
export function visitorId(ip, userAgent, { day = new Date().toISOString().slice(0, 10), secret = process.env.AUTH_JWT_SECRET || 'dev-analytics' } = {}) {
  if (!ip) return null;
  return crypto.createHmac('sha256', String(secret)).update(`${day}|${ip}|${userAgent || ''}`).digest('hex').slice(0, 24);
}

export function isBot(userAgent) { return !userAgent || BOT.test(userAgent); }

export function uaInfo(userAgent = '') {
  const ua = String(userAgent);
  const browser = /Electron\//.test(ua) ? 'Desktop app' : /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Other';
  const os = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux|CrOS/.test(ua) ? 'Linux' : 'Other';
  return { browser, os };
}

// One of our own long page names, such as record-tests-without-code: three or more short words of
// small letters. An id or a secret of that length has digits, capitals or no hyphens.
const PAGE_NAME = /^[a-z]{1,12}(-[a-z]{1,12}){2,}$/;

// A path without anything that names a customer's thing: no query, ids replaced.
export function normalizePath(path) {
  if (typeof path !== 'string' || !path.startsWith('/')) return null;
  return path.split(/[?#]/)[0].replace(UUID, ':id').replace(/\/(invite|reset-password|verify-email)\/[^/]+/g, '/$1/:token').replace(/\/([A-Za-z0-9_-]{24,})(?=\/|$)/g, (all, part) => (PAGE_NAME.test(part) ? all : '/:id')).slice(0, 160) || '/';
}

export function hostOf(url) {
  try { return new URL(String(url)).hostname.replace(/^www\./, '').slice(0, 120) || null; } catch { return null; }
}

// Anything in a stored text that could be a secret or name a customer's thing: ids, the
// code in an invitation / hand-off / reset / confirmation address, and any long random part.
export function scrub(text) {
  return String(text)
    .replace(UUID, ':id')
    .replace(/\/(invitations|invite|handoff|reset-password|verify-email|secrets)\/[^/\s?#]+/gi, '/$1/:token')
    .replace(/\b(qa_[a-z]+_)[A-Za-z0-9_-]+/g, '$1:key')
    .replace(/[A-Za-z0-9_-]{20,}/g, ':id');
}

const short = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);

// Small, flat, and never long enough to carry a recording: up to 12 short values.
export function cleanProps(props) {
  if (!props || typeof props !== 'object' || Array.isArray(props)) return {};
  const out = {};
  for (const [k, v] of Object.entries(props).slice(0, 12)) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,29}$/.test(k)) continue;
    if (typeof v === 'string') out[k] = scrub(v).slice(0, 120);
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v;
  }
  return out;
}

// One event as a browser sent it → the row we keep, or null when it is not acceptable.
// This server's own address: a visit from one of its own pages is not a referrer.
const ownHost = () => hostOf(process.env.DASHBOARD_URL || 'http://localhost:3000');

export function sanitizeEvent(raw, { allowedSources = ['site', 'app', 'desktop'] } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.name !== 'string' || !NAME.test(raw.name)) return null;
  const source = allowedSources.includes(raw.source) ? raw.source : null;
  if (!source) return null;
  const screen = ['xs', 'sm', 'md', 'lg', 'xl'].includes(raw.screen) ? raw.screen : null;
  const ref = raw.referrer ? hostOf(raw.referrer) : null;
  return {
    source, name: raw.name, path: normalizePath(raw.path), screen,
    referrer: ref && ref !== ownHost() && ref !== 'localhost' ? ref : null,
    utm_source: short(raw.utm_source, 60), utm_medium: short(raw.utm_medium, 60), utm_campaign: short(raw.utm_campaign, 60),
    props: cleanProps(raw.props),
  };
}

// Steps, in order, over each actor's events (sorted by time): how many reached each step
// having done every step before it, and how long the step took them (median seconds).
// `events` = [{ actor, name, at (ms) }]. A step may list several names (any of them counts).
export function computeFunnel(events, steps) {
  const byActor = new Map();
  for (const e of events) { if (e.actor == null) continue; let l = byActor.get(e.actor); if (!l) byActor.set(e.actor, l = []); l.push(e); }
  const reached = steps.map(() => 0), gaps = steps.map(() => []);
  for (const list of byActor.values()) {
    list.sort((a, b) => a.at - b.at);
    let after = -Infinity, prev = null;
    for (let i = 0; i < steps.length; i++) {
      const names = Array.isArray(steps[i]) ? steps[i] : [steps[i]];
      const hit = list.find(e => names.includes(e.name) && e.at >= after);
      if (!hit) break;
      reached[i] += 1;
      if (prev != null) gaps[i].push((hit.at - prev) / 1000);
      after = hit.at; prev = hit.at;
    }
  }
  const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.floor((s.length - 1) / 2)]); };
  return steps.map((_, i) => ({ reached: reached[i], ofFirst: reached[0] ? reached[i] / reached[0] : 0, ofPrevious: i === 0 ? 1 : (reached[i - 1] ? reached[i] / reached[i - 1] : 0), medianSeconds: median(gaps[i]) }));
}
