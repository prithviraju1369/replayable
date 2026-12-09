// The address a step ended on, as the run page shows it beside the step's picture: where the
// page was, without what may be private. Nothing that follows ? or #, no name and password.
// Of the path a part is shown only when it is KNOWN not to be private: it stands in one of
// the addresses the test was recorded with (which the platform has anyway), or it is a common
// word for a page. Everything else is hidden, so a code in a link never has to be recognised.
// '' when there is no address to show.
export const HIDDEN = '•••';
const MAX = 1000;
const COMMON = new Set(['login', 'log-in', 'signin', 'sign-in', 'signup', 'sign-up', 'register', 'logout', 'sign-out', 'error', 'errors', 'not-found', '404', '403', '500', 'denied',
  'access-denied', 'forbidden', 'unauthorized', 'maintenance', 'blocked', 'captcha', 'challenge', 'verify', 'reset', 'forgot-password', 'reset-password', 'home', 'index.html', 'index.php',
  'dashboard', 'account', 'profile', 'settings', 'cart', 'basket', 'checkout', 'orders', 'order', 'search', 'products', 'product', 'category', 'help', 'contact', 'about', 'oauth', 'authorize', 'sso', 'auth', 'en', 'en-us', 'en-gb', 'app', 'admin']);

function decoded(text) {
  let out = String(text);
  for (let i = 0; i < 3; i++) {
    let next;
    try { next = decodeURIComponent(out); } catch { next = out.replace(/%([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))); }
    if (next === out) break;
    out = next;
  }
  return out;
}
const plain = (text) => decoded(text).replace(/\+/g, ' ').toLowerCase();
// A key, a code, an id: long without being words, letters and digits mixed, or an email address.
export function looksPrivate(segment) {
  const s = decoded(segment);
  if (/@/.test(s) || /^\d{6,}$/.test(s) || /^[0-9a-f]{8,}$/i.test(s) && /\d/.test(s) || s.length > 48) return true;
  if (/[.~]/.test(s) && s.split(/[.~]/).some(p => p.length > 16 && looksPrivate(p))) return true;
  const runs = s.split(/[-_. ]/);
  return runs.some(p => (p.length >= 10 && /\d/.test(p) && /[a-z]/i.test(p)) || (p.length >= 16 && /[a-z]/.test(p) && /[A-Z]/.test(p)) || p.length >= 24 || /^\d{6,}$/.test(p)) || /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s);
}

// The parts of the addresses a test was recorded with, as written there: a {{NAME}} in one is
// a placeholder, and its value is never among them.
export function knownParts(actions = []) {
  const out = new Set();
  for (const a of actions) for (const raw of [a?.url, ['navigate', 'wait-for-url'].includes(a?.action_type) ? a?.value : null]) {
    if (typeof raw !== 'string') continue;
    const path = raw.replace(/^https?:\/\/[^/?#]*/i, '').split(/[?#]/)[0];
    for (const part of path.split('/')) if (part && part !== '*' && !/[{}]/.test(part)) out.add(part);
  }
  return out;
}

// `known`: knownParts of the test; null where there is no test to ask (the server, which only
// judges again what a worker sends). `values`: every value of the run's variables and every
// value ever remembered in it; a part that holds one is hidden even when it is known.
// `hostValues`: those that may not be in the host's name either.
export function pageAddress(raw, { known = null, values = [], hostValues = values } = {}) {
  let u;
  try { u = new URL(String(raw || '')); } catch { return ''; }
  if (!/^https?:$/.test(u.protocol)) return '';
  const all = [...values].map(v => plain(String(v ?? '').trim())).filter(Boolean);
  const holds = (text) => all.some(s => (s.length < 4 ? text === s : text.includes(s)));
  if ([...hostValues].some(v => { const s = plain(String(v ?? '').trim()); return s.length >= 4 && plain(u.host).includes(s); })) return '';
  const shown = (p) => !holds(plain(p)) && (known ? known.has(p) || COMMON.has(p.toLowerCase()) : !looksPrivate(p));
  const path = u.pathname.split('/').map(p => (!p ? '' : decoded(p) === HIDDEN || !shown(p) ? HIDDEN : p)).join('/');
  const text = `${u.origin}${path}`;
  return (text.length > MAX ? text.slice(0, MAX) : text) + (u.search || u.hash || text.length > MAX ? '…' : '');
}
