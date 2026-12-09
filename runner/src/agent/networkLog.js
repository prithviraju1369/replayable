// The page's API calls during an agent run, and the network checks built from them.
//   assert-network-request     value = { urlPattern, method, anchorStep, checks: [...] }
//   assert-network-not-called  value = { urlPattern, method, anchorStep }
// A check belongs to the step that was current when the request STARTED (its trigger). The
// backend orders a test by capture time and then points every check at the nearest real
// step before it, so the check is stamped just after its trigger (and after the `dialog`
// steps that answer it). Ported from the Python agent (network_log.py).

// NetworkCapture.NOISE_PATTERNS in the extension.
const NOISE = [/\/favicon\.ico$/i, /google-analytics\.com/i, /googletagmanager\.com/i, /\.hotjar\.com/i, /doubleclick\.net/i, /segment\.io/i, /amplitude\.com/i, /sentry\.io\/api\/\d+\/(envelope|store)/i];
const CAPTURED_TYPES = new Set(['xhr', 'fetch', 'ping']);
export const NETWORK_CHECKS = new Set(['assert-network-request', 'assert-network-not-called']);
// Steps that cannot have caused a request.
const NOT_A_TRIGGER = /^(assert-|visual-check$|spacing-check$|wait$|wait-for-url$|dialog$|storage-snapshot$)/;
// NetworkCapture.ID_SEGMENT: path segments that look like an id become `*`.
const ID_SEGMENT = /^(\d+|\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,}|[A-Za-z0-9_-]{24,})$/i;
const MAX_EVENTS = 1000;
export const MAX_SHOWN = 30;

export const isTrigger = (actionType) => !!actionType && !NOT_A_TRIGGER.test(actionType);

// `*<path with ids wildcarded>*`, never the query string.
export function urlPattern(url) {
  let path;
  try { path = new URL(url).pathname; } catch { return url; }
  if (!path) return url;
  return `*${path.split('/').map(seg => (ID_SEGMENT.test(seg) ? '*' : seg)).join('/')}*`;
}

// `*` is anything; a pattern starting with http matches the whole URL.
export function globToRegex(pattern) {
  const escaped = String(pattern).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(String(pattern).startsWith('http') ? `^${escaped}$` : escaped);
}

// Calls to a GraphQL endpoint share one URL; the operation name tells them apart.
export function graphqlOperation(url, postData) {
  try { if (!/\/graphql\/?$/i.test(new URL(url).pathname)) return null; } catch { return null; }
  if (!postData || !/^\s*[{[]/.test(postData)) return null;
  let doc;
  try { doc = JSON.parse(postData); } catch { return null; }
  if (Array.isArray(doc)) doc = doc[0];
  if (!doc || typeof doc !== 'object') return null;
  if (typeof doc.operationName === 'string' && doc.operationName) return doc.operationName;
  const m = /^\s*(?:query|mutation|subscription)\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(String(doc.query || ''));
  return m ? m[1] : null;
}

// The recorded step that was current when a request started: the last trigger step at or before it.
export function anchorFor(startedAt, actions) {
  let found = null;
  for (const a of actions) {
    if (NETWORK_CHECKS.has(a.actionType) || !isTrigger(a.actionType)) continue;
    if (a.capturedAt <= startedAt && (!found || a.capturedAt >= found.capturedAt)) found = a;
  }
  return found;
}
export const latestTrigger = (actions) => anchorFor(Number.MAX_SAFE_INTEGER, actions);

// Just after the trigger and the dialog steps that directly follow it.
export function checkCapturedAt(anchor, actions, now = Date.now()) {
  if (!anchor) return now;
  let base = anchor.capturedAt;
  const after = actions.filter(a => a.capturedAt > anchor.capturedAt && !NETWORK_CHECKS.has(a.actionType)).sort((a, b) => a.capturedAt - b.capturedAt);
  for (const a of after) { if (a.actionType !== 'dialog') break; base = a.capturedAt; }
  return base + 1;
}

// Requests of every page of the browser context, oldest first.
export class NetworkLog {
  constructor() { this.events = []; this.byRequest = new Map(); this.nextId = 1; }

  attach(context) {
    context.on('request', (r) => this.onRequest(r));
    context.on('response', (r) => { const e = this.byRequest.get(r.request()); if (e) e.status = r.status(); });
    context.on('requestfailed', (r) => { const e = this.byRequest.get(r); if (e && e.status == null) e.status = 0; });   // a failed request has status 0
  }

  onRequest(request) {
    try {
      if (!CAPTURED_TYPES.has(request.resourceType())) return;
      const prior = request.redirectedFrom();
      if (prior && this.byRequest.has(prior)) { this.byRequest.set(request, this.byRequest.get(prior)); return; }   // a redirect chain is one call
      let post = null; try { post = request.postData(); } catch { /* not readable */ }
      const event = this.add(request.url(), request.method(), { postData: post });
      if (event) this.byRequest.set(request, event);
    } catch { /* never break the run over the log */ }
  }

  add(url, method, { status = null, startedAt = null, postData = null } = {}) {
    if (!/^https?:\/\//.test(url) || NOISE.some(p => p.test(url))) return null;
    const event = { id: this.nextId++, url, method: String(method).toUpperCase(), status, started_at: startedAt ?? Date.now(), operation: graphqlOperation(url, postData) };
    this.events.push(event);
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    return event;
  }

  // What the planner is shown: the latest calls, each with the step that triggered it.
  // Identical calls of one step are one line with a count. Query strings and bodies are
  // never shown: a pattern is all a check needs.
  recent(actions, limit = MAX_SHOWN) {
    const lines = new Map();
    for (const e of this.events) {
      const anchor = anchorFor(e.started_at, actions);
      const pattern = urlPattern(e.url);
      const key = JSON.stringify([e.method, pattern, e.operation, e.status, anchor?.sequence ?? null]);
      const line = lines.get(key);
      if (line) { line.count += 1; continue; }
      lines.set(key, { method: e.method, url_pattern: pattern, operation: e.operation, status: e.status, anchor_sequence: anchor?.sequence ?? null, anchor_type: anchor?.actionType ?? null, count: 1, event_id: e.id });
    }
    return [...lines.values()].slice(-limit).map((line, index) => ({ ...line, index }));
  }

  event(id) { return this.events.find(e => e.id === id) || null; }

  calledSince(pattern, method, sinceMs) {
    const regex = globToRegex(pattern), wanted = String(method || '').toUpperCase() || null;
    return this.events.filter(e => e.started_at >= sinceMs && regex.test(e.url) && (!wanted || e.method === wanted));
  }
}

// The stored spec of an assert-network-request for one captured call: its status, and for
// GraphQL the operation name (the extension's default first rule).
export function requestSpec(call, event, anchor, expectedStatus = null) {
  const checks = [];
  if (event.operation) checks.push({ field: 'requestBody', op: 'equals', value: event.operation, path: '$.operationName' });
  checks.push({ field: 'status', op: 'equals', value: String(expectedStatus ?? event.status) });
  return { urlPattern: call.url_pattern, method: event.method, anchorStep: anchor?.sequence ?? null, checks };
}

export const notCalledSpec = (pattern, method, anchor) => ({ urlPattern: pattern, method: String(method || '').toUpperCase() || null, anchorStep: anchor?.sequence ?? null });
