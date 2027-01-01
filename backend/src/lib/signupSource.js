// How a person found Replayable: where the visit that made their account came from
// (carried in the link from a site of your own and frontend/src/lib/cameFrom.ts)
// and their own answer to "How did you hear about Replayable?" on the waiting page.
// Shown next to each person on the Admin page (services/accessService.js).

export const HEARD = {
  search: 'A search engine',
  ai: 'An AI assistant',
  linkedin: 'LinkedIn',
  producthunt: 'Product Hunt',
  friend: 'A friend or colleague',
  community: 'A community or forum',
  other: 'Somewhere else',
};

// This server's own address (DASHBOARD_URL): a visit from one of its own pages says nothing.
const LOCAL = /^localhost$|^127\.0\.0\.1$/;
const isOwn = (h) => { if (LOCAL.test(h)) return true; try { return h === new URL(process.env.DASHBOARD_URL || '').hostname.toLowerCase().replace(/^www\./, ''); } catch { return false; } };
const host = (v) => {
  let h = String(v || '').trim().toLowerCase();
  if (!h) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//.test(h)) { try { h = new URL(h).hostname; } catch { return null; } }
  h = h.replace(/^www\./, '');
  return /^[a-z0-9.-]{1,120}$/.test(h) && !isOwn(h) ? h : null;
};
const path = (v) => {
  const p = String(v || '').trim().split(/[?#]/)[0];
  return p.startsWith('/') && p.length <= 120 && !/[\s<>"']/.test(p) ? p : null;
};
const word = (v, n = 60) => { const s = String(v || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n); return s || null; };

/** What a client sent as `source` → the object kept with the account, or null. */
export function cleanSource(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = { ref: host(raw.ref), land: path(raw.land), page: path(raw.page), utm_source: word(raw.utm_source), utm_medium: word(raw.utm_medium), utm_campaign: word(raw.utm_campaign) };
  for (const k of Object.keys(out)) if (out[k] == null) delete out[k];
  return Object.keys(out).length ? out : null;
}

// Google's own pages come before "Google search".
const SITES = [
  [/(^|\.)gemini\.google\.com$/, 'Gemini'], [/(^|\.)chromewebstore\.google\.com$|(^|\.)chrome\.google\.com$/, 'Chrome Web Store'],
  [/(^|\.)google\.[a-z.]+$|^com\.google\.android\.googlequicksearchbox$/, 'Google search'],
  [/(^|\.)bing\.com$/, 'Bing search'], [/(^|\.)duckduckgo\.com$/, 'DuckDuckGo search'], [/(^|\.)yahoo\.com$/, 'Yahoo search'],
  [/(^|\.)yandex\.[a-z]+$/, 'Yandex search'], [/(^|\.)ecosia\.org$/, 'Ecosia search'], [/(^|\.)brave\.com$/, 'Brave search'],
  [/(^|\.)chatgpt\.com$|(^|\.)openai\.com$/, 'ChatGPT'], [/(^|\.)claude\.ai$/, 'Claude'], [/(^|\.)perplexity\.ai$/, 'Perplexity'],
  [/(^|\.)copilot\.microsoft\.com$/, 'Copilot'],
  [/(^|\.)linkedin\.com$|^lnkd\.in$/, 'LinkedIn'], [/(^|\.)producthunt\.com$/, 'Product Hunt'],
  [/(^|\.)reddit\.com$/, 'Reddit'], [/(^|\.)x\.com$|(^|\.)twitter\.com$|^t\.co$/, 'X (Twitter)'], [/(^|\.)youtube\.com$/, 'YouTube'],
  [/(^|\.)facebook\.com$/, 'Facebook'], [/(^|\.)github\.com$/, 'GitHub'], [/(^|\.)news\.ycombinator\.com$/, 'Hacker News'],
  [/(^|\.)alternativeto\.net$/, 'AlternativeTo'], [/(^|\.)g2\.com$/, 'G2'], [/(^|\.)npmjs\.com$/, 'npm'],
  [/(^|\.)cursor\.directory$/, 'cursor.directory'],
];

/** The site that linked to us, by its everyday name. */
export function siteName(h) {
  if (!h) return null;
  for (const [re, name] of SITES) if (re.test(h)) return name;
  return h;
}

/** One line for the Admin page: where the visit came from, and its first page. */
export function cameFromText(src) {
  if (!src) return null;
  const parts = [];
  const where = siteName(src.ref);
  const campaign = src.utm_campaign || src.utm_source ? `campaign ${[src.utm_campaign, [src.utm_source, src.utm_medium].filter(Boolean).join(' / ')].filter(Boolean).join(', ')}` : null;
  parts.push(where || (campaign ? null : 'No link to follow (typed the address, a bookmark, or an app or email)'));
  if (campaign) parts.push(campaign);
  const text = parts.filter(Boolean).join(', ');
  const first = src.land && src.land !== '/' ? src.land : src.land === '/' ? 'the home page' : null;
  return first ? `${text}; first read ${first}` : text;
}

/** The person's answer as the Admin page shows it. */
export function heardText(from, detail) {
  const label = HEARD[from];
  if (!label) return null;
  return detail ? `${label}: ${detail}` : label;
}
