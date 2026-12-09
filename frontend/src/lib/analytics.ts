// Usage numbers for the people who run Replayable (the Admin page's Analytics tab): pages
// viewed, buttons pressed, errors and repeated clicks. First-party only: POST /api/pulse on
// our own server. No cookie, nothing kept in the browser, and off when the browser asks not
// to be tracked. What is sent about a click is the control's own label (at most 40
// characters), never a field's value or anything on the rest of the page.
import { getAuthToken } from './api';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';
type Props = Record<string, string | number | boolean>;
interface Event { name: string; source: 'app' | 'desktop'; path: string; screen: string; referrer?: string; props: Props }

const nav = typeof navigator !== 'undefined' ? navigator : ({} as Navigator);
const off = () => (nav as any).doNotTrack === '1' || (window as any).doNotTrack === '1' || (nav as any).globalPrivacyControl === true;
const screenClass = () => { const w = window.innerWidth; return w < 480 ? 'xs' : w < 768 ? 'sm' : w < 1024 ? 'md' : w < 1440 ? 'lg' : 'xl'; };

let queue: Event[] = [];
let timer: number | null = null;
let started = false;

function flush() {
  if (timer != null) { window.clearTimeout(timer); timer = null; }
  if (!queue.length) return;
  const events = queue.splice(0, 25);
  const token = getAuthToken();
  // Only a session token says who is using the dashboard; an API key typed into the sign-in page is never sent here.
  const body = JSON.stringify({ events, token: token && token.split('.').length === 3 ? token : undefined });
  try {
    if (!(nav.sendBeacon && nav.sendBeacon(`${API_BASE}/pulse`, new Blob([body], { type: 'text/plain' })))) {
      fetch(`${API_BASE}/pulse`, { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(() => {});
    }
  } catch { /* never break the page */ }
  if (queue.length) timer = window.setTimeout(flush, 1000);
}

export function track(name: string, props: Props = {}) {
  if (!started || off()) return;
  queue.push({ name, source: (window as any).qaDesktop ? 'desktop' : 'app', path: window.location.pathname, screen: screenClass(), props });
  if (queue.length >= 20) flush();
  else if (timer == null) timer = window.setTimeout(flush, 4000);
}

let lastPath = '';
export function pageView() {
  const path = window.location.pathname;
  if (path === lastPath) return;
  const first = lastPath === '';
  lastPath = path;
  track('page_view');
  if (first && document.referrer && queue.length) queue[queue.length - 1].referrer = document.referrer;
}

// What a pressed control is called in the numbers. A link is named by where it leads (ids
// removed by the server), because its text is often a customer's own project or test name;
// a button inside a table row for the same reason is named only by its aria-label.
const text = (s: string | null | undefined) => (s || '').replace(/\s+/g, ' ').trim().slice(0, 40);
function labelOf(el: Element): string {
  const aria = text(el.getAttribute('aria-label'));
  if (el.tagName === 'A') {
    const href = el.getAttribute('href') || '';
    return href.startsWith('/') ? href.split(/[?#]/)[0].replace(/\/(invite|reset-password|verify-email)\/[^/]+/g, '/$1/:token').slice(0, 120) : aria || 'outside link';
  }
  if (el.closest('td, [role="row"]')) return aria || 'row control';
  return aria || text((el as HTMLElement).innerText);
}

export function startAnalytics() {
  if (started || typeof window === 'undefined') return;
  started = true;
  pageView();
  // Route changes: the router calls pageView (routes.tsx); back/forward and signed-out pages land here.
  window.addEventListener('popstate', () => window.setTimeout(pageView, 0));

  let last: { el: Element; at: number; n: number } | null = null;
  document.addEventListener('click', (e) => {
    const el = (e.target as Element | null)?.closest?.('button, a, [role="button"], [role="tab"], [role="menuitem"]');
    if (!el) return;
    const label = labelOf(el);
    const now = Date.now();
    // The same control pressed three times within a second and a half: something is not responding.
    if (last && last.el === el && now - last.at < 1500) { last.n += 1; last.at = now; if (last.n === 3) track('rage_click', { label }); }
    else last = { el, at: now, n: 1 };
    if (label) track('click', { label, kind: el.tagName === 'A' ? 'link' : 'button' });
  }, true);

  window.addEventListener('error', (e) => track('error', { message: String(e.message || 'Error').slice(0, 120), kind: 'script' }));
  window.addEventListener('unhandledrejection', (e) => track('error', { message: String((e.reason && (e.reason.message || e.reason)) || 'Unhandled rejection').slice(0, 120), kind: 'promise' }));
  window.addEventListener('qa:api-error', (e) => {
    const d = (e as CustomEvent).detail || {};
    track('error', { kind: 'api', status: Number(d.status) || 0, message: String(d.request || ''), code: String(d.code || '') });
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  window.addEventListener('pagehide', flush);
}
