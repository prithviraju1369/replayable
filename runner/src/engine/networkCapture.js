import { redactBodyText as redactFields, redactKnownValues, isSensitiveField } from './bodyRedaction.js';

// The secret values of a run (recorded passwords, secret variables): removed from the
// bodies it captures whatever the field is called. Kept on the run's own log, so two runs
// in one process do not share them.
export function secretValuesOf(variables = {}) {
  return Object.entries(variables || {}).filter(([k, v]) => typeof v === 'string' && v.length >= 4 && isSensitiveField(k)).map(([, v]) => v);
}
const redactBody = (log, text) => redactKnownValues(redactFields(text), log?.secrets || []);
// Attaches request/response listeners to a Playwright page and accumulates
// XHR/fetch events into an in-memory log for the run. Assertion handlers
// look up entries in this log within a specific step-window.
//
// Body capture strategy (layered):
//  1. CDP Fetch domain — intercepts at the network transport layer, works for
//     all XHR/fetch regardless of service workers. Pauses each response briefly
//     to read the body, then continues. Most reliable.
//  2. CDP Network.getResponseBody — used as status/header source; body from #1.
//  3. JS fetch + XHR wrapper — fallback for requests not caught by CDP Fetch.

const MAX_BODY_BYTES = 100 * 1024;
const MAX_OTHER_ENTRIES = 4000;

// Credentials are kept out of the log (and so out of run results shown in the dashboard).
// Same list as the extension's networkInterceptorHelpers.js, so a rule written against a
// recording sees the same values at replay.
export const SENSITIVE_HEADERS = /^(authorization|proxy-authorization|cookie|cookie2|set-cookie|set-cookie2|x-api-key|api-key|apikey|x-auth-token|x-access-token|x-refresh-token|x-id-token|x-csrf-token|x-xsrf-token|csrf-token|x-amz-security-token|x-goog-api-key)$/i;
export const REDACTED = '«redacted»';
export function redactHeaders(headers) {
  if (!headers) return {};
  const out = {};
  for (const [k, v] of Object.entries(headers)) out[k] = SENSITIVE_HEADERS.test(k) ? REDACTED : v;
  return out;
}

// One log for the whole browser context: pages the test opens later (a click with
// target=_blank, a popup, the agent's switch-tab) are attached as they appear, so their
// requests can be asserted too.
export async function attachNetworkCapture(page, { secrets = [] } = {}) {
  const log = [];
  log.secrets = secrets;
  log.bodyReads = new Set();
  log.drains = [];
  // Everything that is not an XHR/fetch call (documents, scripts, images, …): headers and
  // status only, never a body, and never looked at by a network check. Kept apart from
  // the log itself so checks count and match exactly the calls they always did; the run's
  // network inspector shows both (networkInspector.js).
  log.other = [];
  const context = page.context();
  const attached = new Set();
  const attach = (p) => { if (attached.has(p)) return Promise.resolve(); attached.add(p); return attachPage(p, log).catch(() => {}); };
  // Let Playwright's body reads and in-flight CDP Fetch handlers finish (bounded), then
  // run every page's fallback body assignment.
  log.drain = async () => {
    await Promise.race([Promise.allSettled([...log.bodyReads]), new Promise(r => setTimeout(r, 1500))]);
    await new Promise(resolve => setTimeout(resolve, 500));
    for (const d of log.drains) await d();
  };
  log.pages = () => [...attached].filter(p => !p.isClosed());
  // The pages that exist now are attached before this returns: the listeners go on after
  // two awaits (the CDP session, the init script), and a first navigation started in the
  // meantime used to be missed.
  await attach(page);
  for (const p of context.pages()) await attach(p);
  context.on('page', attach);
  return log;
}

// Reading a paused answer holds it back until its last byte, and nothing can let it go in
// between. A live connection (text/event-stream) has no last byte: the page got nothing at all,
// not even the status (a chat stayed silent, 2026-12-22). So only an answer a page reads whole
// is held: one that says its length, or JSON. The rest goes straight to the page; Playwright's
// own read still has its body once it ends.
export function arrivesInParts(headers) {
  const get = (n) => (headers || []).find(h => String(h.name).toLowerCase() === n)?.value || '';
  const type = get('content-type').split(';')[0].trim().toLowerCase();
  if (/event-stream|ndjson|jsonl|json-seq|json-lines|stream\+json|x-mixed-replace|grpc|connect\+/.test(type)) return true;
  return !get('content-length') && !/^application\/(?:[\w.-]+\+)?json$/.test(type);
}

async function attachPage(page, log) {
  const pending = new Map();   // Playwright request object → log entry (in flight)
  const otherPending = new Map(); // the same for requests that are not XHR/fetch (log.other)
  const entries = new Map();   // Playwright request object → log entry (kept for redirects)
  const cdpBodies = new Map(); // requestId → { url, body } (from CDP Fetch domain)
  const bodyReads = log.bodyReads; // in-flight response.text() reads (primary body source)

  // ── CDP Fetch domain ─────────────────────────────────────────────────────
  // Intercepts XHR + fetch responses at the transport layer. The body is fully
  // buffered before Fetch.requestPaused fires in Response stage.
  let client;
  try {
    client = await page.context().newCDPSession(page);
    await client.send('Fetch.enable', {
      patterns: [
        { requestStage: 'Response', resourceType: 'XHR' },
        { requestStage: 'Response', resourceType: 'Fetch' },
      ],
    });

    client.on('Fetch.requestPaused', async (evt) => {
      const { requestId, request, responseStatusCode } = evt;
      if (arrivesInParts(evt.responseHeaders)) { await client.send('Fetch.continueResponse', { requestId }).catch(() => {}); return; }
      try {
        const result = await client.send('Fetch.getResponseBody', { requestId });
        const text = result.base64Encoded
          ? Buffer.from(result.body, 'base64').toString('utf8')
          : result.body;
        // Keyed by requestId (not URL) so multiple calls to the same endpoint
        // don't overwrite each other. Includes ts for log entry matching.
        cdpBodies.set(requestId, { url: request.url, method: request.method, body: text, ts: Date.now(), status: responseStatusCode });
      } catch {
        // body unavailable — ignore, fallback layers will handle it
      } finally {
        await client.send('Fetch.continueResponse', { requestId }).catch(() => {});
      }
    });
  } catch {
    // CDPSession might fail in some environments — the rest still works
  }

  // ── JS-level fetch + XHR wrapper (fallback) ──────────────────────────────
  // Captures bodies that the CDP Fetch domain might miss (e.g., requests from
  // Web Workers, iframes, or exotic environments). Persisted in sessionStorage
  // so it survives same-origin hash navigations.
  await page.addInitScript(() => {
    let prev = [];
    try { prev = JSON.parse(sessionStorage.getItem('__netCapture') || '[]'); } catch {}
    window.__netCapture = prev;

    function push(url, method, status, body) {
      const entry = { ts: Date.now(), url, method, status, body };
      window.__netCapture.push(entry);
      try { sessionStorage.setItem('__netCapture', JSON.stringify(window.__netCapture)); } catch {}
    }

    // Wrap fetch
    const origFetch = window.fetch;
    window.fetch = async function (input, init) {
      const resp = await origFetch.call(this, input, init);
      const clone = resp.clone();
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      clone.text()
        .then(body => push(url, ((init && init.method) || 'GET').toUpperCase(), resp.status, body))
        .catch(() => {});
      return resp;
    };

    // Wrap XHR
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
      this._ncMethod = (method || 'GET').toUpperCase();
      this._ncUrl = typeof url === 'string' ? url : String(url);
      return origOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function () {
      this.addEventListener('load', function () {
        let text = '';
        try { text = (!this.responseType || this.responseType === 'text') ? (this.responseText || '') : this.responseType === 'json' ? JSON.stringify(this.response) : ''; } catch {}
        push(this._ncUrl, this._ncMethod, this.status, text);
      });
      return origSend.apply(this, arguments);
    };
  });

  // ── Playwright network events (metadata + URL matching) ──────────────────
  page.on('request', (request) => {
    const type = request.resourceType();
    if (type !== 'xhr' && type !== 'fetch' && type !== 'ping') { // 'ping' = navigator.sendBeacon
      if (log.other.length >= MAX_OTHER_ENTRIES) { log.otherDropped = (log.otherDropped || 0) + 1; return; }
      const other = {
        ts: Date.now(), url: request.url(), method: request.method(), resourceType: type, status: null,
        requestHeaders: redactHeaders(request.headers()), responseHeaders: {}, error: null,
        ...(request.redirectedFrom() ? { redirectedFrom: request.redirectedFrom().url() } : {}),
      };
      log.other.push(other);
      otherPending.set(request, other);
      return;
    }
    // A redirect hop is the same logical call: the page (and the extension's recording)
    // sees one request with the original URL and the final status. Reuse its entry and
    // remember where it ended up, so either URL matches a pattern.
    const from = request.redirectedFrom();
    const prev = from ? entries.get(from) : null;
    if (prev) {
      prev.finalUrl = request.url();
      prev.redirects = (prev.redirects || 0) + 1;
      prev.status = null;
      entries.set(request, prev);
      pending.set(request, prev);
      return;
    }
    const req = safeSlice(request.postData());
    const entry = {
      ts: Date.now(),
      url: request.url(),
      method: request.method(),
      status: null,
      requestHeaders: redactHeaders(request.headers()),
      requestBody: redactBody(log, req.text),
      ...(req.truncated ? { requestBodyTruncated: true } : {}),
      responseHeaders: {},
      responseBody: null,
      error: null,
      resourceType: type,
    };
    log.push(entry);
    pending.set(request, entry);
    entries.set(request, entry);
  });

  page.on('response', (response) => {
    const other = otherPending.get(response.request());
    if (other) {
      other.status = response.status();
      other.responseHeaders = redactHeaders(response.headers());
      other.duration = Date.now() - other.ts;
      return;
    }
    const entry = pending.get(response.request());
    if (!entry) return;
    entry.status = response.status();
    entry.responseHeaders = redactHeaders(response.headers());
    entry.duration = Date.now() - entry.ts; // for "response time" checks
    // Primary body source: Playwright's own per-request body. It can never be confused
    // between overlapping calls to the same endpoint; the CDP and JS captures below are
    // fallbacks for responses Playwright cannot read (service workers, exotic cases).
    const read = response.text()
      .then(text => { if (entry.responseBody === null && !entry.error) { const r = safeSlice(text); entry.responseBody = redactBody(log, r.text); if (r.truncated) entry.responseBodyTruncated = true; entry._bodyDebug = `pw:ok:${text.length}b`; } })
      .catch(() => {});
    bodyReads.add(read);
    read.finally(() => bodyReads.delete(read));
  });

  page.on('requestfinished', (request) => {
    pending.delete(request);
    otherPending.delete(request);
  });

  // WebSocket frames: each text frame is an entry with method "WS" (sent → requestBody,
  // received → responseBody), so the same rules apply to them as to HTTP calls.
  page.on('websocket', (ws) => {
    const url = ws.url();
    const frame = (direction, payload) => {
      const text = typeof payload === 'string' ? payload : `[binary ${payload?.length ?? '?'} bytes]`;
      const body = safeSlice(text);
      log.push({ ts: Date.now(), url, method: 'WS', status: 101, kind: 'websocket', direction,
        requestHeaders: {}, requestBody: direction === 'sent' ? redactBody(log, body.text) : null,
        responseHeaders: {}, responseBody: direction === 'received' ? redactBody(log, body.text) : null, error: null, duration: 0,
        ...(body.truncated ? (direction === 'sent' ? { requestBodyTruncated: true } : { responseBodyTruncated: true }) : {}) });
    };
    ws.on('framesent', (f) => frame('sent', f.payload));
    ws.on('framereceived', (f) => frame('received', f.payload));
  });

  page.on('requestfailed', (request) => {
    const other = otherPending.get(request);
    if (other) {
      other.error = request.failure()?.errorText || 'request failed';
      if (other.status == null) other.status = 0;
      otherPending.delete(request);
      return;
    }
    const entry = pending.get(request);
    if (!entry) return;
    entry.error = request.failure()?.errorText || 'request failed';
    // The extension records a failed request as status 0; keep the same shape so a rule
    // written against a recorded failure can match.
    if (entry.status == null) entry.status = 0;
    pending.delete(request);
  });

  // ── per-page part of drain() ─────────────────────────────────────────────
  log.drains.push(async () => {
    // CDP Fetch bodies for entries Playwright could not read.
    assignBodies(log, [...cdpBodies.values()], 'cdp-fetch');

    // JS fallback for entries still missing a body.
    const needsFallback = log.filter(e => e.responseBody === null && !e.error);
    if (needsFallback.length === 0) return;
    if (page.isClosed()) return;

    let jsCaptured = [];
    try {
      jsCaptured = await page.evaluate(() => window.__netCapture || []);
    } catch {
      return;
    }
    assignBodies(log, jsCaptured, 'js');
    for (const entry of log) {
      if (entry.responseBody === null && !entry.error && !entry._bodyDebug) {
        const urls = jsCaptured.slice(0, 5).map(c => c.url.slice(-35)).join('|');
        entry._bodyDebug = `js:0/${jsCaptured.length}[${urls}]`;
      }
    }
  });
}

// Gives captured bodies to log entries that still lack one. Exact URL (query included)
// and method first, then the same path without query; within a group bodies are handed
// out first-in-first-out by time and each body is used once, so two overlapping calls to
// the same endpoint cannot swap bodies.
export function assignBodies(log, bodies, source = 'cdp-fetch') {
  const used = new Set();
  const group = (keyOf, from = bodies) => {
    const m = new Map();
    for (const b of from) { const k = keyOf(b); if (!m.has(k)) m.set(k, []); m.get(k).push(b); }
    for (const list of m.values()) list.sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0));
    return m;
  };
  const exact = group(b => `${(b.method || '').toUpperCase()} ${b.url}`);
  // The browser's own question before a call to another site (OPTIONS) is no answer to that call.
  const answers = bodies.filter(b => (b.method || '').toUpperCase() !== 'OPTIONS');
  const anyMethod = group(b => b.url, answers);
  const loose = group(b => normalizeUrl(b.url), answers);
  const pick = (list, entry) => {
    if (!list) return null;
    return list.find(b => !used.has(b) && (b.ts ?? 0) >= (entry.ts ?? 0)) || list.find(b => !used.has(b)) || null;
  };
  const entries = log.filter(e => e.responseBody === null && !e.error).sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0));
  for (const entry of entries) {
    const best = pick(exact.get(`${(entry.method || '').toUpperCase()} ${entry.url}`), entry)
      || pick(anyMethod.get(entry.url), entry)
      || pick(loose.get(normalizeUrl(entry.url)), entry);
    if (!best || typeof best.body !== 'string') continue;
    used.add(best);
    const r = safeSlice(best.body);
    entry.responseBody = redactBody(log, r.text);
    if (r.truncated) entry.responseBodyTruncated = true;
    entry._bodyDebug = `${source}:ok:${best.body.length}b`;
  }
  return log;
}

// Strip query string + fragment for URL matching so minor differences don't cause misses.
function normalizeUrl(url) {
  try { return new URL(url).origin + new URL(url).pathname; } catch { return url; }
}

// Bodies over the cap are cut, and the cut is recorded as a flag rather than appended as
// text: an appended marker made every truncated JSON body unparseable for field rules.
export function safeSlice(text) {
  if (text == null || typeof text !== 'string') return { text: null, truncated: false };
  if (text.length <= MAX_BODY_BYTES) return { text, truncated: false };
  return { text: text.slice(0, MAX_BODY_BYTES), truncated: true };
}

export function globToRegex(pattern) {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return pattern.startsWith('http') ? new RegExp(`^${escaped}$`) : new RegExp(escaped);
}

// Is this address the one a step's `urlPattern` is about? → (address) => true | false.
// globToRegex decides, unless the step carries `glob: 'code'`: then the pattern is read as
// Cypress and Playwright read theirs. `**` is anything, `*` anything but a slash, every other
// character itself, and
//   /transactions*           is the path and query, from its start to its end
//   https://shop.test/a/*    the whole address, from its start to its end
//   **/transactions          the whole address, from any place to its end
//   transactions             a part of the address
// A query is part of it ("/transactions" is not "/transactions?limit=5"), as it is for both.
// "/a/**/b" is "/a/b" as well.
//
// Read without a backtracking engine: what a pattern costs is its length times the address's,
// whatever is in either of them, and each address is asked about once.
const MAX_PATTERN = 1000, MAX_ADDRESS = 100000, MAX_WORK = 8000000, MAX_KEPT = 1000000;
const CHAR = 0, PART = 1, ANY = 2, ANY_WITH_SLASH = 3;      // a character; but a slash; anything; "anything/" or nothing
function tokensOf(pattern, code) {
  const out = [];
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i] !== '*') { out.push([CHAR, pattern[i]]); continue; }
    if (!code) { if (out[out.length - 1]?.[0] !== ANY) out.push([ANY]); continue; }
    if (pattern[i + 1] !== '*') { out.push([PART]); continue; }
    const inside = pattern[i - 1] === '/' && pattern[i + 2] === '/';
    if (inside) { out.push([ANY_WITH_SLASH]); i += 2; } else { if (out[out.length - 1]?.[0] !== ANY) out.push([ANY]); i += 1; }
  }
  return out;
}
// `start`, `end`: tied to the beginning and the end of the text.
function matchesText(tokens, text, { start, end }) {
  const n = tokens.length;
  let now = new Uint8Array(n + 1), next = new Uint8Array(n + 1);
  // What takes nothing is passed at once.
  const open = (s) => { for (let j = 0; j < n; j++) if (s[j] && tokens[j][0] !== CHAR) s[j + 1] = 1; };
  now[0] = 1; open(now);
  for (let i = 0; i < text.length; i++) {
    if (now[n] && !end) return true;
    next.fill(0);
    let alive = false;
    for (let j = 0; j < n; j++) {
      if (!now[j]) continue;
      const [kind, c] = tokens[j], ch = text[i];
      if (kind === CHAR) { if (c === ch) { next[j + 1] = 1; alive = true; } }
      else if (kind === PART) { if (ch !== '/') { next[j] = 1; alive = true; } }
      else { next[j] = 1; alive = true; }
    }
    if (!start) { next[0] = 1; alive = true; }
    if (!alive) return false;
    // "/**/": whatever it takes, it ends with a slash; taking nothing it ends where it began.
    for (let j = 0; j < n; j++) if (next[j] && (tokens[j][0] === PART || tokens[j][0] === ANY || (tokens[j][0] === ANY_WITH_SLASH && (text[i] === '/' || (!start && j === 0))))) next[j + 1] = 1;
    [now, next] = [next, now];
  }
  return now[n] === 1;
}
export function addressMatcher(pattern, glob) {
  const text = String(pattern), code = glob === 'code';
  if (code && text.length > MAX_PATTERN) throw new Error(`The address of the request is longer than ${MAX_PATTERN} characters`);
  const tokens = tokensOf(text, code);
  const how = !code ? { start: text.startsWith('http'), end: text.startsWith('http') }
    : /^(?:\/|http|\*\*)/.test(text) ? { start: true, end: true } : { start: false, end: false };
  // What was asked before, for as long as this matcher is used (one step, one forced answer).
  const asked = new Map();
  let kept = 0;
  return (address) => {
    const a = String(address);
    if (asked.has(a)) return asked.get(a);
    // What holds its own content is no address of a server.
    if (/^(?:data|blob):/i.test(a)) return false;
    // Never decided on a part of it: "was not called" would pass on an address it has not read.
    if ((code && a.length > MAX_ADDRESS) || a.length * tokens.length > MAX_WORK) throw new Error(`A request of the page has an address of ${a.length} characters, which is too long to compare`);
    let of = code && how.start ? a.split('#')[0] : a, yes = false;
    if (code && text.startsWith('/')) { try { const u = new URL(a); of = u.pathname + u.search; } catch { of = null; } }
    if (of != null) yes = matchesText(tokens, of, how);
    if ((kept += a.length) > MAX_KEPT) { asked.clear(); kept = a.length; }
    asked.set(a, yes);
    return yes;
  };
}
