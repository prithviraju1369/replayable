// "Call an API" at replay (apiCallSpec.js has the step in words). The request is sent by
// the browser's own context (`as: 'browser'`): it carries the cookies the test's browser
// has, and a cookie the answer sets is the browser's from then on, so a test can sign in
// through the API and go on signed in. `as: 'plain'` is a request with no cookies at all.
//
// Three things a page's request gets from the run apply here too, because this request
// does not pass the page's routes:
//   - the cloud's destination check (egressGuard.js): never a private, local or metadata
//     address, checked again at every redirect, which is why redirects are followed here
//     and not by the browser;
//   - the run's own headers for the tested site (requestHeaderScope.js): a bypass header;
//   - what is reported is redacted: credential headers and credential fields of a body.
import { request as playwrightRequest } from 'playwright';
import { evaluate, resolveSubject } from './networkAssertEvaluator.js';
import { checkDestination, egressGuardEnabled, EGRESS_BLOCK_HINT } from './egressGuard.js';
import { headersForRequest } from './requestHeaderScope.js';
import { redactBodyText, isSensitiveField, REDACTED_VALUE } from './bodyRedaction.js';
import { SENSITIVE_HEADERS } from './networkCapture.js';
import { parseApiSpec, resolveApiUrl, apiHeadersFor, apiRedirect, apiNoAnswerMessage, apiNoAnswerDetails, judgeApiCall, redactApiResults, resolvedKeysBy, headersAcrossOrigin, describeApiCall as describeCall, API_MAX_REDIRECTS, API_BODY_MAX } from './apiCallSpec.js';

const firstLine = (s) => String(s == null ? '' : s).split('\n')[0];
const TOOLS = { redactBodyText, isSensitiveField, sensitiveHeader: SENSITIVE_HEADERS, REDACTED: REDACTED_VALUE };
// `call`: the answer the results are about. Which fields a value came from is asked of the
// rules' own reader on that call; without the call nothing read by a path is shown.
export const redactResults = (results, call = null) => redactApiResults(results, { ...TOOLS, resolvedKeys: call ? resolvedKeysBy(resolveSubject, call) : undefined });
export const describeApiCall = (call, results) => describeCall(call, results, TOOLS);

// Sends the call. → the call as the network rules read one:
//   { url, finalUrl?, method, status, ts, endTs, duration, requestHeaders, requestBody, bodyAs?, responseHeaders, responseBody, responseBodyTruncated? }
export async function sendApiCall(page, spec, { guard = egressGuardEnabled(), runHeaders = null, proxy = null, newContext = (options) => playwrightRequest.newContext(options) } = {}) {
  const first = resolveApiUrl(spec.url, page.url());
  let step = { url: first, method: spec.method, body: spec.body };
  const baseHeaders = apiHeadersFor(spec);
  const plain = spec.as === 'plain' ? await newContext({ ...(proxy ? { proxy } : {}) }) : null;
  const api = plain || page.context().request;
  const ts = Date.now();
  const deadline = ts + spec.timeoutMs;
  let sentFirst = null;
  try {
    for (let hop = 0; ; hop++) {
      if (guard) {
        const verdict = await checkDestination(step.url);
        if (verdict.blocked) throw Object.assign(new Error(`${verdict.reason}. ${EGRESS_BLOCK_HINT}`), { refused: true });
      }
      // A hop that leaves the origin the step named does not carry the step's credentials.
      const own = headersAcrossOrigin(baseHeaders, first, step.url, SENSITIVE_HEADERS);
      const withRun = runHeaders ? headersForRequest(step.url, own, runHeaders) : null;
      const headers = withRun || own;
      const left = Math.max(1000, deadline - Date.now());
      if (hop === 0) sentFirst = headers;
      const res = await api.fetch(step.url, { method: step.method, headers, ...(step.body != null ? { data: step.body } : {}), timeout: left, failOnStatusCode: false, maxRedirects: 0 });
      const responseHeaders = res.headers();
      const next = hop < API_MAX_REDIRECTS ? apiRedirect({ status: res.status(), location: responseHeaders.location, url: step.url, method: step.method, body: step.body }) : null;
      if (next) { await res.dispose().catch(() => {}); step = next; continue; }
      const bytes = await res.body().catch(() => Buffer.alloc(0));
      await res.dispose().catch(() => {});
      const endTs = Date.now();
      const truncated = bytes.length > API_BODY_MAX;
      return {
        url: first, ...(step.url !== first ? { finalUrl: step.url } : {}), method: spec.method, status: res.status(),
        ts, endTs, duration: endTs - ts,
        requestHeaders: sentFirst || headers, requestBody: spec.body, ...(spec.bodyAs === 'form' ? { bodyAs: 'form' } : {}),
        responseHeaders, responseBody: (truncated ? bytes.subarray(0, API_BODY_MAX) : bytes).toString('utf8'),
        ...(truncated ? { responseBodyTruncated: true } : {}),
      };
    }
  } finally {
    if (plain) await plain.dispose().catch(() => {});
  }
}

export async function handleApiCall(page, action, context = {}) {
  const spec = parseApiSpec(action.value);
  let call;
  try {
    call = await sendApiCall(page, spec, { runHeaders: context.runHeaders || null, proxy: context.proxy || null, ...(context.apiOptions || {}) });
  } catch (err) {
    if (/^(The address|An API step|“)/.test(String(err.message))) throw err;       // the step itself is wrong: said as it is
    throw Object.assign(new Error(apiNoAnswerMessage(spec, firstLine(err.message).replace(/^apiRequestContext\.fetch:\s*/, ''))), { details: apiNoAnswerDetails(spec) });
  }
  return judgeApiCall(spec, call, { evaluate, resolveSubject, tools: TOOLS });
}
