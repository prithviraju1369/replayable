// "Force a server's answer" (`force-response` step). From this step on, a request the page makes to the
// address the step names is not sent: the browser gets the answer the step holds instead
// (or the request fails), until a later step turns it off. For what a test cannot make a
// real server do on demand: an error page, an empty list, a payment that is declined, a
// slow answer.
//
// The rule "the engine puts no machinery of its own around the tested site's requests"
// (2026-11-24) stands: this is not the engine's doing but a step a person wrote, shown in
// the test like any other step and said on the run.
//
// Spec (JSON in action.value):
//   { urlPattern: '/api/orders*' | 'https://api.shop.test/orders/*',   the network checks' pattern
//     glob: 'code' (as Cypress and Playwright read the pattern; left out: as everywhere here),
//     method: 'GET' | … | '' (any),
//     answer: 'respond' | 'fail' | 'off',
//     status: 200, contentType: 'application/json', body: '…', headers: { name: value },
//     delayMs: 0, times: null | n (only the first n requests) }
// 'off' takes away every forced answer for that address (and method).
import { addressMatcher } from './networkCapture.js';

export const FORCED_MAX_RULES = 50;
export const FORCED_BODY_MAX = 1024 * 1024;
export const FORCED_MAX_DELAY_MS = 30000;
const METHODS = ['', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,100}$/;

export function parseForcedSpec(value) {
  let spec = value;
  if (typeof value === 'string') {
    try { spec = JSON.parse(value); } catch { throw new Error('The settings of this step cannot be read (its value is not valid JSON)'); }
  }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new Error('This step does not say which requests to answer');
  const urlPattern = String(spec.urlPattern == null ? '' : spec.urlPattern).trim();
  if (!urlPattern) throw new Error('This step does not say which address it is about');
  const method = String(spec.method || '').toUpperCase();
  if (!METHODS.includes(method)) throw new Error(`This step names the method “${String(spec.method).slice(0, 20)}”, which is not one a browser sends`);
  const answer = spec.answer === 'fail' || spec.answer === 'off' ? spec.answer : 'respond';
  const status = spec.status == null || spec.status === '' ? 200 : Number(spec.status);
  if (answer === 'respond' && !(Number.isInteger(status) && status >= 200 && status <= 599)) throw new Error('The status of a forced answer is a number from 200 to 599');
  const body = spec.body == null ? '' : (typeof spec.body === 'string' ? spec.body : JSON.stringify(spec.body));
  if (body.length > FORCED_BODY_MAX) throw new Error('The body of a forced answer can be at most 1 MB');
  const headers = {};
  if (spec.headers && typeof spec.headers === 'object' && !Array.isArray(spec.headers)) {
    for (const [name, v] of Object.entries(spec.headers)) {
      const n = String(name).trim();
      if (HEADER_NAME.test(n) && v != null && !/[\r\n]/.test(String(v))) headers[n] = String(v);
    }
  }
  const delay = Number(spec.delayMs);
  const times = Number(spec.times);
  return {
    urlPattern, method, answer, status,
    ...(spec.glob === 'code' ? { glob: 'code' } : {}),
    contentType: typeof spec.contentType === 'string' && spec.contentType.trim() && !/[\r\n]/.test(spec.contentType) ? spec.contentType.trim().slice(0, 200) : null,
    body, headers,
    delayMs: Number.isFinite(delay) && delay > 0 ? Math.min(delay, FORCED_MAX_DELAY_MS) : 0,
    times: Number.isInteger(times) && times > 0 ? times : null,
  };
}

// A body with no content type of its own is JSON when it reads as JSON, else text.
export function contentTypeFor(spec) {
  if (spec.contentType) return spec.contentType;
  if (Object.keys(spec.headers).some(k => k.toLowerCase() === 'content-type')) return null;
  const t = spec.body.trim();
  if ((t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'))) { try { JSON.parse(t); return 'application/json'; } catch { /* text */ } }
  return 'text/plain; charset=utf-8';
}
// What the browser is given. A page that reads an answer from ANOTHER origin needs the
// answer to allow it, as the real server does: added when the step sets none, for the
// page that asked.
export function answerHeaders(spec, requestHeaders = {}) {
  const headers = { ...spec.headers };
  const has = (name) => Object.keys(headers).some(k => k.toLowerCase() === name);
  const origin = requestHeaders.origin || requestHeaders.Origin;
  if (origin && !has('access-control-allow-origin')) { headers['Access-Control-Allow-Origin'] = origin; headers['Access-Control-Allow-Credentials'] = 'true'; }
  return headers;
}
export function forcedWords(spec) {
  const what = `${spec.method ? `${spec.method} ` : ''}${spec.urlPattern}`;
  if (spec.answer === 'off') return `requests to ${what} go to the server again`;
  if (spec.answer === 'fail') return `requests to ${what} fail${spec.times ? ` (the first ${spec.times})` : ''}`;
  return `requests to ${what} are answered with ${spec.status}${spec.delayMs ? ` after ${Math.round(spec.delayMs / 100) / 10} s` : ''}${spec.times ? ` (the first ${spec.times})` : ''}`;
}

// The forced answers of one run. One route on the context, put there with the first rule
// and after the cloud's destination check and the run's headers, so it is asked first; a
// request no rule is about goes on to those as before.
export function createForcedResponses(context) {
  const rules = [];
  let routed = false;
  let answered = 0;
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const matches = (rule, request) => (!rule.spec.method || request.method() === rule.spec.method) && rule.meant(request.url()) && (rule.left == null || rule.left > 0);
  async function handle(route) {
    const request = route.request();
    // An address that cannot be compared (it is too long) is not let through past the rules.
    let rule;
    try { rule = rules.find(r => matches(r, request)); } catch { return route.abort('failed').catch(() => {}); }
    if (!rule) return route.fallback().catch(() => {});
    if (rule.left != null) rule.left -= 1;
    rule.used += 1; answered += 1;
    try {
      if (rule.spec.delayMs) await sleep(rule.spec.delayMs);
      if (rule.spec.answer === 'fail') return await route.abort('failed');
      const contentType = contentTypeFor(rule.spec);
      return await route.fulfill({ status: rule.spec.status, headers: answerHeaders(rule.spec, request.headers()), ...(contentType ? { contentType } : {}), body: rule.spec.body });
    } catch { /* the page went away under the request */ }
  }
  return {
    async set(spec) {
      const same = (r) => r.spec.urlPattern === spec.urlPattern && (spec.method === '' || r.spec.method === spec.method);
      if (spec.answer === 'off') {
        const before = rules.length;
        for (let i = rules.length - 1; i >= 0; i--) if (same(rules[i])) rules.splice(i, 1);
        return { removed: before - rules.length, active: rules.length };
      }
      if (rules.length >= FORCED_MAX_RULES) throw new Error(`A run can hold ${FORCED_MAX_RULES} forced answers at once; turn some off first`);
      // A newer step about the same address and method takes the older one's place.
      for (let i = rules.length - 1; i >= 0; i--) if (rules[i].spec.urlPattern === spec.urlPattern && rules[i].spec.method === spec.method) rules.splice(i, 1);
      rules.unshift({ spec, meant: addressMatcher(spec.urlPattern, spec.glob), left: spec.times, used: 0 });
      if (!routed) { await context.route('**/*', handle); routed = true; }
      return { removed: 0, active: rules.length };
    },
    count: () => rules.length,
    answered: () => answered,
    usedBy: (spec) => { const r = rules.find(x => x.spec === spec); return r ? r.used : 0; },
  };
}

export async function handleForceResponse(_page, action, context = {}) {
  const spec = parseForcedSpec(action.value);
  if (!context.forced) throw new Error('Forced answers are not available in this way of running');
  const out = await context.forced.set(spec);
  return { selectorUsed: null, visualComparison: { kind: 'forced', answer: spec.answer, urlPattern: spec.urlPattern, method: spec.method || null, ...(spec.answer === 'respond' ? { status: spec.status } : {}), active: out.active, ...(spec.answer === 'off' ? { removed: out.removed } : {}) } };
}
