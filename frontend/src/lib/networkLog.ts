// The network log of a run, as the runner saved it (runner/src/engine/networkInspector.js)
// and GET /runs/:id/network-log returns it.
export interface NetworkEntry {
  ts: number | null;
  step: number | null;
  method: string;
  url: string;
  type: string;
  status: number | null;     // null = no response before the run ended, 0 = the request failed
  duration: number | null;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  requestBody?: string;
  responseBody?: string;
  requestBodyTruncated?: boolean;
  responseBodyTruncated?: boolean;
  bodyOmitted?: boolean;
  finalUrl?: string;
  redirectedFrom?: string;
  error?: string;
  direction?: 'sent' | 'received';
}

export interface NetworkLog {
  version: number;
  startedAt: number | null;
  entries: NetworkEntry[];
  dropped: number;
  bodiesOmitted: number;
  savedAt?: string;
}

export type NetworkKind = 'all' | 'calls' | 'document' | 'other';
export const isCall = (e: NetworkEntry) => e.type === 'xhr' || e.type === 'fetch' || e.type === 'ping' || e.type === 'websocket';
// A request that did not get a good answer: failed outright, or answered 4xx / 5xx.
export const isProblem = (e: NetworkEntry) => e.status === 0 || !!e.error || (e.status != null && e.status >= 400);


// The site a host belongs to: shop.example.com and api.example.com are both example.com.
// The same rule as the backend's lib/requestParty.js `siteOf` (the AI summary uses that one).
export function siteOf(urlOrHost: string | null | undefined): string {
  let h = String(urlOrHost || '').trim().toLowerCase();
  if (!h) return '';
  if (h.includes('://')) { try { h = new URL(h).hostname; } catch { return ''; } }
  else h = h.replace(/[/?#].*$/, '').replace(/:\d+$/, '');
  h = h.replace(/\.$/, '');
  if (!h || /^[\d.]+$/.test(h) || h.includes(':')) return h;
  const parts = h.split('.');
  if (parts.length <= 2) return h;
  return parts.slice(/\.(?:co|com|org|net|gov|edu|ac)\.[a-z]{2}$/.test(h) ? -3 : -2).join('.');
}
/** The sites a run tested: every page its steps opened or acted on. */
export function testedSites(results: { url?: string | null }[]): string[] {
  const out = new Set<string>();
  for (const r of results) { const s = /^https?:\/\//i.test(r.url || '') ? siteOf(r.url) : ''; if (s) out.add(s); }
  return [...out];
}
// A request to the tested site itself. Next to a failed step only these are named: a page
// of a real site has failed requests to other companies on every run (ad pixels, analytics,
// monitoring), and one of those shown as "a request failed just before it" reads as the
// reason for a failure it has nothing to do with (a run of 2026-11-24: a dropped ad pixel
// beside a click on a button the page had kept disabled).
export const isSiteRequest = (e: NetworkEntry, sites: string[]) => { const s = siteOf(e.url); return !!s && sites.includes(s); };

// ── Messages to other sites (the usability review of 2026-12-06, B11) ──
// A real shop's page talks to analytics and tracking companies on every run, and an automated browser is
// often refused there ("Not signed in", "No answer"). Listed beside a failed test they read as its cause.
// So "Sent and received" tells them apart: a message to a site the test did not open is "From another
// site, not part of the test", is not counted in "went wrong", and is folded until asked for.
export const OTHER_SITE_LABEL = 'From another site, not part of the test';
/** The site an address pattern of a check names ("https://api.example.com/orders*", "*://stats.example.net/*"); '' when it names none (a path only). */
export function patternSite(pattern: string | null | undefined): string {
  const m = /^(?:\*|https?|wss?):\/\/([^/*?#\s]+)/i.exec(String(pattern || '').trim());
  return m ? siteOf(m[1].replace(/^\*\./, '')) : '';
}
/** The sites a run is about: every page its steps were on, and every site one of its own steps names (a check of what the page sent, an API step, a pretended answer). */
export function sitesOfRun(results: { url?: string | null; page_url?: string | null; action_type?: string | null; value?: string | null; visual_comparison?: { urlPattern?: string } | null }[]): string[] {
  const out = new Set(testedSites(results));
  for (const r of results) {
    const page = /^https?:\/\//i.test(r.page_url || '') ? siteOf(r.page_url) : '';
    if (page) out.add(page);
    if (!/^(assert-network|api-call$|force-response$)/.test(String(r.action_type || ''))) continue;
    let named = r.visual_comparison?.urlPattern || '';
    if (!named) { try { const spec = JSON.parse(r.value || '{}'); named = String(spec.urlPattern || spec.url || ''); } catch { /* names none */ } }
    const s = patternSite(named);
    if (s) out.add(s);
  }
  return [...out];
}
/** A message to a site the run is not about. With no site known (a run without a page), nothing is another site. */
export const isOtherSite = (e: Pick<NetworkEntry, 'url'>, sites: string[]) => { const s = siteOf(e.url); return sites.length > 0 && !!s && !sites.includes(s); };
/** A check of what the page sent names a site the run was never on: when it did not happen, that is usually why. */
export const namesOtherSite = (pattern: string | null | undefined, sites: string[]) => { const s = patternSite(pattern); return !!s && sites.length > 0 && !sites.includes(s); };
export const OTHER_SITE_CHECK_LINE = 'This is a message to another site, not to the site under test. This usually means it did not happen on the computer that ran the test: such sites often answer an automated browser differently, or not at all.';

export interface NetworkFilter { text: string; kind: NetworkKind; onlyProblems: boolean; step: number | 'all' }

export function filterEntries(entries: NetworkEntry[], f: NetworkFilter): NetworkEntry[] {
  const needle = f.text.trim().toLowerCase();
  return entries.filter(e => {
    if (f.kind === 'calls' && !isCall(e)) return false;
    if (f.kind === 'document' && e.type !== 'document') return false;
    if (f.kind === 'other' && (isCall(e) || e.type === 'document')) return false;
    if (f.onlyProblems && !isProblem(e)) return false;
    if (f.step !== 'all' && e.step !== f.step) return false;
    if (needle && !`${e.method} ${e.url} ${e.finalUrl || ''} ${e.status ?? ''}`.toLowerCase().includes(needle)) return false;
    return true;
  });
}

export function statusText(e: NetworkEntry): string {
  if (e.type === 'websocket') return e.direction === 'sent' ? 'sent' : 'received';
  if (e.status === 0 || (e.status == null && e.error)) return 'failed';
  if (e.status == null) return 'no response';
  return String(e.status);
}

export function statusTone(e: NetworkEntry): 'success' | 'danger' | 'warning' | 'neutral' {
  if (isProblem(e)) return 'danger';
  if (e.status == null) return 'warning';
  if (e.status >= 300 && e.status < 400) return 'neutral';
  return 'success';
}

// Host and path apart, so a long address can show its end (the part that differs).
export function splitUrl(url: string): { host: string; path: string } {
  try { const u = new URL(url); return { host: u.host, path: `${u.pathname}${u.search}` || '/' }; }
  catch { return { host: '', path: url }; }
}

// JSON is shown indented; anything else as it came.
export function prettyBody(text: string | undefined): string {
  if (!text) return '';
  const t = text.trim();
  if (!(t.startsWith('{') || t.startsWith('['))) return text;
  try { return JSON.stringify(JSON.parse(t), null, 2); } catch { return text; }
}

export function networkLogAsJson(runId: string, log: NetworkLog): string {
  return JSON.stringify({ runId, ...log }, null, 2);
}

// ---- Requests grouped by the step that caused them ----
// The log ties a request to the last step that had STARTED, which can be a check, a wait
// or an arrival: steps that only observe what an earlier step caused. Replay scopes a
// network check the same way (runner `isTriggerStep`, the extension's copy in
// replay/networkAssert.js), and the recorder's network panel groups by it
// (extension services/networkSteps.js). Keep the three in step.
export function isTriggerType(actionType: string | null | undefined): boolean {
  if (!actionType) return true;   // a step without a recorded type counts, as in the runner
  if (/^(assert-|visual-check$|spacing-check$|remember$)/.test(actionType)) return false;
  return !['wait', 'wait-for-url', 'dialog', 'download', 'api-call', 'force-response', 'set-offline', 'db-query', 'condition', 'email', 'block-start', 'block-end'].includes(actionType);
}

/** The step a request is listed under: walk back from `step` over steps that only observe. */
export function triggerStepOf(step: number | null, typeOf: (sequence: number) => string | null | undefined): number | null {
  if (step == null) return null;
  let n = step;
  // Stop at a step that can cause a request, at one the run has no row for, or at step 1.
  while (n > 1 && typeOf(n) !== undefined && !isTriggerType(typeOf(n))) n--;
  return n;
}

export interface StepGroup<T> { step: number | null; rows: T[] }

/** Groups in step order (requests before any step first); rows keep their order. */
export function groupByTriggerStep<T extends { e: NetworkEntry }>(rows: T[], typeOf: (sequence: number) => string | null | undefined): StepGroup<T>[] {
  const groups = new Map<number | null, StepGroup<T>>();
  for (const row of rows) {
    const step = triggerStepOf(row.e.step, typeOf);
    let g = groups.get(step);
    if (!g) { g = { step, rows: [] }; groups.set(step, g); }
    g.rows.push(row);
  }
  return [...groups.values()].sort((a, b) => (a.step ?? -1) - (b.step ?? -1));
}

// ── A file by what it is and its real name (review 2026-12-07, N8) ──
// The row of a script read "Asked for “assets index yrel qxa js”": the address turned into words, which
// is right for a call ("Asked for “orders”") and gibberish for a file. A file is named by what it is and
// the name it has: "A script: index-_YRElQXA.js", "An image: sauce-backpack-1200x1500.jpg".
const FILE_KIND: Record<string, string> = { script: 'A script', stylesheet: 'A stylesheet', image: 'An image', font: 'A font', media: 'A video or sound', document: 'A page', manifest: 'The site’s own details', texttrack: 'Subtitles' };
const BY_ENDING: [RegExp, string][] = [
  [/\.(?:m?js|jsx)$/i, 'A script'], [/\.css$/i, 'A stylesheet'], [/\.(?:png|jpe?g|gif|webp|avif|svg|ico|bmp)$/i, 'An image'],
  [/\.(?:woff2?|ttf|otf|eot)$/i, 'A font'], [/\.(?:mp4|webm|mp3|ogg|wav|m4a|mov)$/i, 'A video or sound'], [/\.html?$/i, 'A page'],
];
/** "A script: index-_YRElQXA.js" for a file the page loaded; null for a call, which is named by what it asked for. */
export function fileMessageName(e: Pick<NetworkEntry, 'url' | 'type'>): string | null {
  if (isCall(e as NetworkEntry)) return null;
  let path = '';
  try { path = new URL(e.url).pathname; } catch { path = String(e.url || '').split(/[?#]/)[0]; }
  let name = path.split('/').filter(Boolean).pop() || '';
  try { name = decodeURIComponent(name); } catch { /* as written */ }
  const kind = FILE_KIND[e.type] || BY_ENDING.find(([re]) => re.test(name))?.[1];
  if (!kind) return null;
  if (!name) return kind === 'A page' ? 'A page: the site’s first page' : kind;
  return `${kind}: ${name.length > 64 ? `${name.slice(0, 40)}…${name.slice(-20)}` : name}`;
}

/** The heading over the list, which says the same number as the tab: "18 messages: 10 with the site under test, 8 to other sites" · "10 messages with the site under test". */
export function messagesLine(total: number, other: number): string {
  const own = Math.max(0, total - other);
  if (!other) return `${total} ${total === 1 ? 'message' : 'messages'} with the site under test`;
  return `${total} ${total === 1 ? 'message' : 'messages'}: ${own} with the site under test, ${other} to other sites`;
}
