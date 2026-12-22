// The run's network log, as the dashboard's Network tab shows it: every request the
// browser made during the run, in order, each tied to the step it happened in.
//
// Built once, when the run ends, from what networkCapture.js collected: XHR/fetch/beacon
// calls and WebSocket frames with their bodies (the same entries network checks read) and
// every other request (documents, scripts, images, …) with headers and status only.
//
// What leaves the machine is bounded and scrubbed:
//  - credential headers are already «redacted» by the capture; the run-wide headers of the
//    environment (a bot-manager bypass token) are redacted here by name;
//  - bodies had credential fields and the run's secret values replaced by the capture; the
//    same secret values are replaced in addresses and in header values here;
//  - one body is at most MAX_BODY characters, all bodies together MAX_BODIES_TOTAL, and the
//    log MAX_ENTRIES requests. When requests must be dropped, those without a body
//    (images, fonts, scripts) go first.
import { REDACTED } from './networkCapture.js';
import { redactKnownValues } from './bodyRedaction.js';

export const NETWORK_LOG_VERSION = 1;
export const MAX_ENTRIES = 2500;
export const MAX_BODY = 32 * 1024;
export const MAX_BODIES_TOTAL = 3 * 1024 * 1024;
const MAX_URL = 4096;
const MAX_HEADER_VALUE = 2048;
const MAX_HEADERS = 80;

// The step a moment belongs to: the last one that had started by then. Null = before the
// first step (nothing, in practice) .
export function stepAt(ts, steps = []) {
  let found = null;
  for (const s of steps) { if (s.ts <= ts) found = s.sequence; else break; }
  return found;
}

// Header values get the same treatment as addresses: a run's secret value in a URL comes
// back in the `referer` of the requests that page makes, and in a redirect's `location`.
function cleanHeaders(headers, hide, secrets) {
  const out = {};
  let n = 0;
  for (const [name, value] of Object.entries(headers || {})) {
    if (n++ >= MAX_HEADERS) break;
    const v = hide.has(name.toLowerCase()) ? REDACTED : redactKnownValues(String(value ?? ''), secrets);
    out[name] = v.length > MAX_HEADER_VALUE ? `${v.slice(0, MAX_HEADER_VALUE)}…` : v;
  }
  return out;
}

function cut(text, budget) {
  if (text == null || text === '') return { text: text ?? null };
  const s = String(text);
  if (budget.left <= 0) return { text: null, omitted: true };
  const limit = Math.min(MAX_BODY, budget.left);
  budget.left -= Math.min(s.length, limit);
  return s.length > limit ? { text: s.slice(0, limit), truncated: true } : { text: s };
}

// `log` is the array attachNetworkCapture returned (with `.other` and `.secrets`),
// `steps` = [{ sequence, ts }] in run order, `hideHeaders` = names of the run-wide request
// headers. Pure: nothing here touches the browser.
export function buildNetworkLog(log, { steps = [], hideHeaders = [], startedAt = null } = {}) {
  const secrets = log?.secrets || [];
  const hide = new Set(hideHeaders.map(h => String(h).toLowerCase()));
  const address = (u) => { const s = redactKnownValues(String(u || ''), secrets); return s.length > MAX_URL ? `${s.slice(0, MAX_URL)}…` : s; };
  const calls = (log || []).map(e => ({ e, hasBody: true }));
  const others = (log?.other || []).map(e => ({ e, hasBody: false }));
  let all = [...calls, ...others].sort((a, b) => (a.e.ts ?? 0) - (b.e.ts ?? 0));

  // Over the limit: requests without a body go first, newest first, then the newest calls.
  let dropped = (log?.otherDropped || 0);
  if (all.length > MAX_ENTRIES) {
    let excess = all.length - MAX_ENTRIES;
    dropped += excess;
    const keep = new Set(all);
    for (const group of [others, calls]) {
      for (let i = group.length - 1; i >= 0 && excess > 0; i--) { keep.delete(group[i]); excess--; }
    }
    all = all.filter(x => keep.has(x));
  }

  const budget = { left: MAX_BODIES_TOTAL };
  let bodiesOmitted = 0;
  const entries = all.map(({ e, hasBody }) => {
    const out = {
      ts: e.ts ?? null,
      step: stepAt(e.ts ?? 0, steps),
      method: String(e.method || 'GET'),
      url: address(e.url),
      type: e.kind === 'websocket' ? 'websocket' : String(e.resourceType || 'other'),
      // null = no response arrived before the run ended; 0 = the request failed.
      status: e.status ?? null,
      duration: e.duration ?? null,
      requestHeaders: cleanHeaders(e.requestHeaders, hide, secrets),
      responseHeaders: cleanHeaders(e.responseHeaders, hide, secrets),
    };
    if (e.finalUrl) out.finalUrl = address(e.finalUrl);
    if (e.redirectedFrom) out.redirectedFrom = address(e.redirectedFrom);
    // A live connection that answered and was closed later, by the page or at the end of the run, did not fail.
    const closed = e.status > 0 && /ERR_ABORTED|NS_BINDING_ABORTED|cancell?ed/i.test(e.error || '') && /event-stream/i.test(String(e.responseHeaders?.['content-type'] || ''));
    if (e.error && !closed) out.error = String(e.error).slice(0, 300);
    if (e.direction) out.direction = e.direction;
    if (hasBody) {
      const req = cut(e.requestBody, budget);
      const res = cut(e.responseBody, budget);
      if (req.text != null) out.requestBody = req.text;
      if (res.text != null) out.responseBody = res.text;
      if (req.truncated || e.requestBodyTruncated) out.requestBodyTruncated = true;
      if (res.truncated || e.responseBodyTruncated) out.responseBodyTruncated = true;
      if (req.omitted || res.omitted) { out.bodyOmitted = true; bodiesOmitted++; }
    }
    return out;
  });
  return { version: NETWORK_LOG_VERSION, startedAt, entries, dropped, bodiesOmitted };
}
