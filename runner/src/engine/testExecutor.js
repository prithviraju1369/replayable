import { handleBrowser, handleElement, assertBrowser, assertAny, rememberPageValue, remembersPageValue } from './browserSteps.js';
import { parseRememberSpec } from './elementFacts.js';
import { pageAddress, knownParts } from './pageAddress.js';
import { chromium, firefox, webkit } from 'playwright';
import {
  handleNavigate, handleClick, handleFill, handleSelect, handleWait, handleDrag, handleDragOffset, handleScroll,
  handlePress, handleHover, handleDblclick, handleRightclick, handleCheck, handleUpload, handleDialog, handleWaitForUrl, handleHistory,
} from './actionHandlers.js';
import {
  assertElementVisible,
  assertElementHas, assertPage, assertList, assertPageHealth, handleRemember,
  assertAccessible,
  assertElementNotVisible,
  assertTextVisible,
  assertTextNotVisible,
  assertUrlContains,
  assertNetworkRequest,
  assertNetworkNotCalled, assertCompare,
} from './assertHandlers.js';
import { captureScreenshot } from './screenshotCapture.js';
import { reportStepResult, reportRunStatus, reportNetworkLog } from './resultReporter.js';
import { probeBlockPage, blockedMessage, notAttemptedMessage, signInMessage, signInNotAttempted } from './blockDetection.js';
import { attachEgressGuard, egressGuardEnabled, EGRESS_BLOCK_HINT } from './egressGuard.js';
import { attachNetworkCapture, secretValuesOf } from './networkCapture.js';
import { redactKnownValues } from './bodyRedaction.js';
import { withPatternBudget } from './safePattern.js';
import { createPageErrorLog } from './pageErrors.js';
import { failWhenOf, createPageLoads, createWatch } from './pageWentWrong.js';
import { handleStorageSnapshot, assertCookie, assertStorage, handleSwitchTab, handleCloseTab } from './agentHandlers.js';
import { substituteVariables, unresolvedVariable, unresolvedVariableMessage } from './variables.js';
import { runHeaders, sitesOfActions, attachRunHeaders } from './requestHeaderScope.js';
import { takeHandover, startFrom } from './handover.js';
import { takeKept, keepForNext, restoreSessionStorage, stateToKeep } from './groupSession.js';
import { createDialogManager, dialogLookahead, acceptsDialogs } from './dialogs.js';
import { fromCode, waitOf } from './codeLocator.js';
import { createDownloadLog, readDownload } from './downloads.js';
import { notOpenable } from './openableAddress.js';
import { handleApiCall } from './apiCall.js';
import { createForcedResponses, handleForceResponse } from './forcedResponses.js';
import { handleDbQuery } from './dbQuery.js';
import { handleLooksSame, lookPlace } from './looksSame.js';
import { handleEmail } from './emailCheck.js';
import { parseConditionSpec, unmetConditions, conditionHolds, conditionWords, lastRoundWarning, judgeValueCondition, CONDITION_NOT_MET, CONDITION_WAIT_MS } from './conditions.js';
import { compareValue, parseNumber, evalNumberExpression } from './valueCompare.js';
import { findVisibleTextInPage } from './textMatch.js';
import { parseDownloadSpec, downloadTimeoutOf, evaluateDownloadRules, downloadFailureMessage, noDownloadMessage, downloadFailedMessage } from './downloadCheck.js';
import { contextOptionsForDevice } from './devices.js';
import { connectGrid, gridSessionDetails, setGridSessionStatus, notCheckedMessage, startFailureReason, redactGridSecrets, ENGINE_LABELS, SESSION_ENDED, BROWSER_CLOSED, PROXY_NOTE } from './grid.js';
import { browserChannel, localeOptions, siteAllowances, grantAllowances, refusedAllowancesNote } from './browserIdentity.js';
import { buildNetworkLog } from './networkInspector.js';
import { scopeForStep, frameChainOf } from './frames.js';
import { countsTime, watchShown } from './elementValues.js';
import { onlyIfShownApplies, probeShown, notShownResult } from './onlyIfShown.js';
import { isTurnedOff, turnedOffResult, withoutTurnedOff } from './turnedOff.js';

// The browser a test runs in is an ordinary, honest Chromium:
//  - nothing disguises that it is automated (no stealth plugin, no replaced user
//    agent: headless Chromium says "HeadlessChrome"). A site that refuses
//    automated browsers says so, the run reports the block (blockDetection.js), and the
//    ways through are the site's own bypass header or the user's own browser;
//  - web security stays on. With it off a test passes where a real visitor's browser
//    would have refused a cross-origin request, and a page could read other origins;
//  - the Chromium sandbox stays on. It can only be switched off where the operating
//    environment cannot provide it (a container running as root): RUNNER_NO_SANDBOX=1,
//    set in runner/Dockerfile. Never on a customer's machine.
export function launchArgs(env = process.env) {
  return env.RUNNER_NO_SANDBOX === '1' ? ['--no-sandbox'] : [];
}

// The engine a job asks for: Playwright's own Chromium (default), Firefox or WebKit, all
// launched by this same runner. A BrowserStack job has its browser chosen by its target.
// The Chromium sandbox flag, the installed-browser channel and CDP belong to Chromium only.
const ENGINES = { chromium, firefox, webkit };
export function jobEngine(job) {
  const asked = String(job?.engine || '').toLowerCase();
  return Object.prototype.hasOwnProperty.call(ENGINES, asked) ? asked : 'chromium';
}
// Playwright closes every browser it launched the moment the process gets SIGTERM, SIGINT
// or SIGHUP. For a person's Ctrl-C that is right. A hosted runner told to stop must first
// finish or hand back its runs (runner/src/index.js sets RUNNER_GRACEFUL_STOP=1): found in
// the first local proof, where a stopped runner's runs all "failed" at their next step
// because their browsers were gone. The browsers still die with the process.
export function signalOptions(env = process.env) {
  return env.RUNNER_GRACEFUL_STOP === '1' ? { handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false } : {};
}
// `fakeMedia`: the environment allows the camera or the microphone, so Chromium gets a
// stand-in device (a moving test picture, a tone) and gives it without the browser's own
// question. Only for a run that asks: every other run's browser starts as it always did.
export const FAKE_MEDIA_ARGS = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
export function launchOptionsFor(engine, { headless = true, proxy = null, env = process.env, fakeMedia = false } = {}) {
  const options = { headless, ...(proxy ? { proxy } : {}), ...signalOptions(env) };
  if (engine !== 'chromium') return options;
  const channel = browserChannel(env);
  return { ...options, args: [...launchArgs(env), ...(fakeMedia ? FAKE_MEDIA_ARGS : [])], ...(channel ? { channel } : {}) };
}

// "Go offline" / "Go back online" (`set-offline`, value 'on' | 'off'): the browser of the
// run loses its network, every tab of it, until a later step gives it back. For what a
// site shows without a connection, and that it recovers. The page already loaded stays.
export async function handleSetOffline(page, action) {
  const offline = String(action.value ?? 'on').trim().toLowerCase() !== 'off';
  await page.context().setOffline(offline);
  return { selectorUsed: null, visualComparison: { kind: 'offline', offline } };
}

// "A file is downloaded" (`download`): the file the step before made the browser download
// (downloads.js keeps them in order), judged by the step's rules (downloadCheck.js).
export async function handleDownload(_page, action, context = {}) {
  const spec = parseDownloadSpec(action.value);
  const timeoutMs = downloadTimeoutOf(spec);
  const download = context.downloads ? await context.downloads.next(timeoutMs) : null;
  if (!download) throw new Error(noDownloadMessage(timeoutMs));
  const facts = await readDownload(download);
  const base = { kind: 'download', fileName: facts.fileName, size: facts.size ?? null, isText: typeof facts.text === 'string' };
  if (facts.failure) throw Object.assign(new Error(downloadFailedMessage(facts)), { details: { ...base, results: [] } });
  const results = evaluateDownloadRules(spec, facts);
  const details = { ...base, results };
  if (!results.every(r => r.passed)) throw Object.assign(new Error(downloadFailureMessage(facts, results)), { details });
  return { selectorUsed: null, visualComparison: details };
}

// A `condition` step (conditions.js): looks at the page and notes whether the steps of its
// block run this time. Both answers are answers: it does not fail by what it finds. One about
// a remembered value (`when: 'value'`) does not look at the page: the value is in the step
// already (the run's remembered values are filled in as the step starts), compared once.
export async function handleCondition(page, action, context = {}) {
  const spec = parseConditionSpec(action.value);
  let found = false, locatorLog = null;
  if (spec.when === 'value') {
    found = judgeValueCondition(spec, { compareValue, parseNumber, evalNumberExpression });
  } else if (spec.when === 'shown' || spec.when === 'notShown') {
    const probe = await probeShown(page, action, { timeoutMs: context.conditionWaitMs ?? CONDITION_WAIT_MS });
    found = probe.shown === true;
    if (found && probe.locatorLog?.learned) locatorLog = probe.locatorLog;
  } else {
    const deadline = Date.now() + (context.conditionWaitMs ?? CONDITION_WAIT_MS);
    for (;;) {
      found = (await page.evaluate(findVisibleTextInPage, spec.text).catch(() => false)) === true;
      if (found || Date.now() >= deadline) break;
      await new Promise(r => setTimeout(r, 200));
    }
  }
  const holds = conditionHolds(spec, found);
  if (context.conditions) context.conditions[spec.key] = holds;
  const warning = lastRoundWarning(spec, holds);
  return { selectorUsed: null, ...(locatorLog ? { locatorLog } : {}), ...(warning ? { warned: true, warning } : {}), visualComparison: { kind: 'condition', holds, when: spec.when, block: spec.kind, ...(spec.round ? { round: spec.round, of: spec.of } : {}), words: conditionWords(spec, holds) } };
}

const ACTION_HANDLERS = {
  navigate: handleNavigate,
  condition: handleCondition,
  download: handleDownload,
  'api-call': handleApiCall,
  'force-response': handleForceResponse,
  'db-query': handleDbQuery,
  'assert-looks-same': handleLooksSame,
  'email': handleEmail,
  'set-offline': handleSetOffline,
  click: handleClick,
  fill: handleFill,
  select: handleSelect,
  wait: handleWait,
  scroll: handleScroll,
  drag: handleDrag,
  'drag-offset': handleDragOffset,
  'assert-element-visible': assertElementVisible,
  'assert-element-not-visible': assertElementNotVisible,
  'assert-element-has': assertElementHas,
  'assert-accessible': assertAccessible,
  'assert-text-visible': assertTextVisible,
  'assert-text-not-visible': assertTextNotVisible,
  'assert-url-contains': assertUrlContains,
  'assert-page': assertPage,
  'assert-list': assertList,
  'assert-page-health': assertPageHealth,
  'assert-compare': assertCompare,
  // Keeps what an element shows under a name; later steps use it as {{NAME}}.
  'remember': (page, action, ctx) => (/"js"/.test(String(action.value)) && remembersPageValue(parseRememberSpec(action.value)) ? rememberPageValue(page, action, ctx) : handleRemember(page, action, ctx)),
  'assert-network-request': assertNetworkRequest,
  'assert-network-not-called': assertNetworkNotCalled,
  press: handlePress,
  hover: handleHover,
  dblclick: handleDblclick,
  rightclick: handleRightclick,
  check: handleCheck,
  upload: handleUpload,
  dialog: handleDialog,
  'wait-for-url': handleWaitForUrl,
  history: handleHistory,
  // Recorded by the browser-agent (see browser-agent/agent/action_mapper.py)
  'storage-snapshot': handleStorageSnapshot,
  browser: handleBrowser,
  element: handleElement,
  'assert-browser': assertBrowser,
  'assert-any': (page, action, ctx) => assertAny(page, action, { ...ctx, run: (p, step) => (CONTEXT_AWARE.has(step.action_type) ? ACTION_HANDLERS[step.action_type](p, step, ctx) : ACTION_HANDLERS[step.action_type](p, step)) }),
  'assert-cookie': assertCookie,
  'assert-storage': assertStorage,
  'switch-tab': handleSwitchTab,
  'close-tab': handleCloseTab,
};

// Handlers that need access to the network log + step timeline via a context arg.
const CONTEXT_AWARE = new Set(['remember', 'assert-page', 'assert-network-request', 'assert-network-not-called', 'assert-cookie', 'switch-tab', 'close-tab', 'dialog', 'assert-page-health', 'download', 'api-call', 'force-response', 'db-query', 'condition', 'assert-looks-same', 'email', 'browser', 'assert-browser', 'assert-any']);

// Post-step settling for steps that can load a page.
//  'full':  a navigation may start only after an API round trip (async form submit), so
//           watch for one for up to 3 s, starting BEFORE the step acts. A click, and Enter.
//  'light': dblclick, check and other keys navigate synchronously if at all; watch for a
//           navigation to START for a short moment and wait for it only when one did, so
//           five ArrowDown presses do not cost fifteen seconds.
// A following `wait-for-url` step polls the URL itself, so it never races this wait: it
// simply starts where this one left off.
// A step that came from code is 'light' where a recorded one is 'full': code goes on at once
// after a click, and its next step looks until it finds what it is about (a check once more
// when the page under it is gone: assertHandlers.js stillFound).
const FULL_NAVIGATION_WAIT_MS = 3000;
const LIGHT_NAVIGATION_WATCH_MS = 500;
const LIGHT_NAVIGATION_LOAD_MS = 10000;
export function navigationSettleFor(action) {
  const type = action.action_type;
  const full = fromCode(action) ? 'light' : 'full';
  if (type === 'click') return full;
  if (type === 'press') return /(^|\+)(Enter|NumpadEnter)$/.test(String(action.value || '').trim()) ? full : 'light';
  if (type === 'dblclick' || type === 'check' || type === 'element') return 'light';
  return null;
}
// `arrive` (a step that came from code): the watch lasts its whole moment, since what began
// before may be the step before's, and a navigation that began is waited for until the new
// page is there. Until then the OLD page is still open, and loaded, so that waiting for "the
// page is loaded" alone would be over at once.
export function watchNavigationStart(page, { arrive = false } = {}) {
  let started = false, going = null;
  const over = () => { going = null; };
  const on = {
    framenavigated: (frame) => { try { if (frame === page.mainFrame()) { started = true; going = null; } } catch { /* page gone */ } },
    request: (req) => { try { if (req.isNavigationRequest() && req.frame() === page.mainFrame()) { started = true; going = req; } } catch { /* page gone */ } },
    // What leads nowhere: an error, a download, an answer without a page.
    ...(arrive ? { requestfailed: (req) => { if (req === going) going = null; }, response: (res) => { if (res.request() === going && (res.status() === 204 || res.status() === 205)) going = null; }, download: over, close: over } : {}),
  };
  for (const [event, fn] of Object.entries(on)) page.on(event, fn);
  const stop = () => { for (const [event, fn] of Object.entries(on)) page.off(event, fn); };
  return {
    stop,
    async settle() {
      const deadline = Date.now() + LIGHT_NAVIGATION_WATCH_MS, arriveBy = Date.now() + LIGHT_NAVIGATION_LOAD_MS;
      while (arrive ? Date.now() < deadline || (going && Date.now() < arriveBy) : !started && Date.now() < deadline) await new Promise(r => setTimeout(r, 50));
      stop();
      if (started) await page.waitForLoadState('domcontentloaded', { timeout: LIGHT_NAVIGATION_LOAD_MS }).catch(() => {});
    },
  };
}

// A step that came from code may find the page replaced under it, as the click before it is
// not waited on for long. What only looks, and what can be done twice without harm, is then
// done again on the page that came; any other step only when it had not done anything yet.
// The words are the browser's: "page.evaluate: Execution context was destroyed, …".
const PAGE_REPLACED = /^\w+\.\w+: .*(?:execution context was destroyed|cannot find context with specified id|could not find object with given id|frame (?:was|got) detached)/i;
const DONE_TWICE = /^(?:assert-|element$|fill$|select$|check$|upload$|hover$|scroll$|remember$|condition$)/;
const NOT_DONE_YET = /^frame\.waitForTimeout: |cannot find context with specified id|could not find object with given id/i;
async function onPageThatCame(page, action, work) {
  for (let again = 0; ; again++) {
    try { return await work(); }
    catch (err) {
      const said = String(err?.message || '').split('\n')[0];
      if (again >= 2 || !fromCode(action) || !PAGE_REPLACED.test(said) || !(DONE_TWICE.test(action.action_type) || NOT_DONE_YET.test(said))) throw err;
      await page.waitForLoadState('domcontentloaded', { timeout: LIGHT_NAVIGATION_LOAD_MS }).catch(() => {});
    }
  }
}

/** What a step says that was not run because the step guarding the rest of the test failed. */
export const guardedMessage = (step) => `Not run: step ${step} before it guards the rest of the test, and it failed.`;

// No step goes on without end (a drag the page never lets begin, a page whose script never
// ends): one that has not ended by its limit is failed, the browser is closed, and the steps
// after it are not run. The limit is far above what a step waits by the engine's own rules
// (an email step 330 s, a list over 20 pages about 300 s, opening a page 33 s), and it grows
// with every wait the step states itself, so that no step that would have ended is cut short:
//   code.within    six times: looked for, then judged, and a step from code is done again up
//                  to twice when the page is replaced under it (onPageThatCame)
//   wait           its length
//   timeoutMs      of the step's value, whatever the step: what a person sets on "Element
//                  has…" or "Remember a value" has no upper bound; three times from code
//   withinSeconds  an email step's wait
//   assert-any     the longest of its checks, which look at the same time
export const STEP_LIMIT_MS = 10 * 60 * 1000;
const MAX_TIMER_MS = 2147483647;   // the longest setTimeout waits
const positive = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const valueSpec = (v) => {
  if (typeof v === 'string' && /^\s*\{/.test(v)) { try { v = JSON.parse(v); } catch { return null; } }
  return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
};
function ownWaitsMs(action, again = fromCode(action) ? 3 : 1, depth = 0) {
  let ms = 6 * waitOf(action, 0);
  if (action?.action_type === 'wait') ms += positive(parseInt(action.value || '1000', 10));
  const spec = valueSpec(action?.value);
  if (spec) {
    ms += again * positive(spec.timeoutMs) + 1000 * positive(spec.withinSeconds);
    if (depth === 0 && action.action_type === 'assert-any' && Array.isArray(spec.checks)) {
      ms += Math.max(0, ...spec.checks.map(c => (c && typeof c === 'object' ? ownWaitsMs(c, again, 1) : 0)));
    }
  }
  return ms;
}
/** How long a step may take before it is stopped (ms). */
export function stepLimitMs(action) {
  return Math.min(MAX_TIMER_MS, STEP_LIMIT_MS + ownWaitsMs(action));
}
const counted = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const limitWords = (ms) => (ms >= 60000 ? counted(Math.floor(ms / 60000), 'minute') : counted(Math.max(1, Math.floor(ms / 1000)), 'second'));
/** What a step says that was stopped at its limit, and what each step after it says. */
export const hungMessage = (ms) => `This step did not end within ${limitWords(ms)}, so it was stopped and the browser was closed.`;
export const afterHungMessage = (step) => `Not run: step ${step} did not end, so the browser was closed.`;
const HUNG = Symbol('hung');
// The step's work against its limit and the lease: what the step answers, HUNG at the
// limit, or STALE_ATTEMPT at once when the lease is lost. The work that lost goes on
// unwatched; what it says later is swallowed.
function withinLimit(work, ms, signal) {
  work.catch(() => {});
  let timer, onAbort;
  return Promise.race([
    work,
    new Promise((resolve) => { timer = setTimeout(resolve, ms, HUNG); }),
    new Promise((_, reject) => { onAbort = () => reject(staleAttemptError()); if (signal?.aborted) onAbort(); else signal?.addEventListener?.('abort', onAbort, { once: true }); }),
  ]).finally(() => { clearTimeout(timer); signal?.removeEventListener?.('abort', onAbort); });
}
// The picture of a step, or none. No step is failed by its picture: what the step did is done by
// then (a sign-in that worked was reported as a failed click because Chrome could not take the
// picture while the page changed). It is asked for twice, then the step goes without.
const pictureOf = (page, runId, sequence) => captureScreenshot(page, runId, sequence)
  .catch((err) => { console.log(`[run ${runId}] step ${sequence} has no picture: ${String(err?.message || err).split('\n')[0]}`); return null; });
// A browser that does not answer its close must not hold the run's place for good.
export const CLOSE_WAIT_MS = 10000;
async function closeInTime(browser, ms) {
  if (!browser) return;
  let timer;
  await Promise.race([Promise.resolve().then(() => browser.close()).catch(() => {}), new Promise((r) => { timer = setTimeout(r, ms); })]);
  clearTimeout(timer);
}

// Is the page on something that is not a web page (openableAddress.js)? A browser's own
// error page and a page that is gone are not asked.
function leftTheWeb(page) {
  let url = '';
  try { url = page.url(); } catch { return false; }
  return !/^chrome-error:/.test(url) && !!notOpenable(url);
}

// Attempt fencing (see the worker protocol): once the backend says this attempt is no
// longer the job's current one, nothing more may be reported for it.
const isStale = (err) => !!err && err.code === 'STALE_ATTEMPT';
function staleAttemptError() {
  return Object.assign(new Error('This run attempt was superseded; stopping without reporting'), { code: 'STALE_ATTEMPT' });
}

// Concurrency control: how many browsers this PROCESS runs at once. 2 unless the hosted
// runner raises it to its slot count (runner/src/index.js, WORKER_CONCURRENCY); the pool's
// total is the sum over runners, there is no global number.
let activeCount = 0;
let MAX_CONCURRENT = 2;
const waitQueue = [];
export function setMaxConcurrent(n) {
  const v = Number(n);
  if (Number.isInteger(v) && v >= 1) MAX_CONCURRENT = v;
  while (activeCount < MAX_CONCURRENT && waitQueue.length > 0) { activeCount++; waitQueue.shift()(); }
  return MAX_CONCURRENT;
}

function acquireSlot() {
  if (activeCount < MAX_CONCURRENT) { activeCount++; return Promise.resolve(); }
  return new Promise(resolve => waitQueue.push(resolve));
}

function releaseSlot() {
  activeCount--;
  if (waitQueue.length > 0) { activeCount++; waitQueue.shift()(); }
}
// For tests: slots in use and jobs waiting for one.
export function slotUsage() { return { active: activeCount, waiting: waitQueue.length }; }

// `reporter` lets a local/CI worker report with its own credential and rewrite where
// screenshots live; the default reports to the backend callback with RUNNER_KEY.
// A reporter whose step results carry no secret value of the run. Everything else it does
// is the given reporter's.
function scrubDeep(node, secrets) {
  if (typeof node === 'string') return redactKnownValues(node, secrets);
  if (Array.isArray(node)) return node.map(n => scrubDeep(n, secrets));
  if (node && typeof node === 'object') { const out = {}; for (const [k, v] of Object.entries(node)) out[k] = scrubDeep(v, secrets); return out; }
  return node;
}
// Everything a result says is scrubbed (the failure sentence, the selector used, the
// locator log, what a check found), except the fields that are names the platform looks
// things up by: an id or a file's path must arrive as it is, and holds nothing of the page.
const RESULT_NAMES = new Set(['actionId', 'sequence', 'status', 'screenshotPath', 'screenshotStorage', 'screenshotUrl', 'executionTimeMs', 'noop']);
export function scrubStepResult(result, secrets) {
  if (!result || typeof result !== 'object' || !secrets || !secrets.length) return result;
  const out = {};
  for (const [key, value] of Object.entries(result)) out[key] = RESULT_NAMES.has(key) ? value : scrubDeep(value, secrets);
  return out;
}
export function scrubbingReporter(base, secrets) {
  if (!secrets || !secrets.length) return base;
  const report = Object.create(base);
  report.stepResult = (runId, result) => base.stepResult(runId, scrubStepResult(result, secrets));
  return report;
}

export function defaultReporter(callbackUrl) {
  return {
    stepResult: (runId, result) => reportStepResult(callbackUrl, runId, result),
    runStatus: (runId, status, extra = null) => reportRunStatus(callbackUrl, runId, status, extra),
    networkLog: (runId, log) => reportNetworkLog(callbackUrl, runId, log),
  };
}

// Replay speed: `job.stepDelayMs` is a pause after each step so a person can watch the run
// ("Slow" in the run dialog). The backend only puts it in a job for the organization's own
// computer; it is bounded again here, and never honoured on a BrowserStack session or when
// the caller says no (`allowStepDelay: false`, the hosted pool: a pause there would only
// burn paid minutes). The pause is taken AFTER the step's result is reported, so it is in
// no step's duration, and not before a network check, which looks at the traffic of the
// step just run and must not see later calls because someone was watching.
export const MAX_STEP_DELAY_MS = 5000;
export function stepDelayOf(job, { allowStepDelay = true } = {}) {
  if (!allowStepDelay || (job?.grid && job.grid.provider === 'browserstack')) return 0;
  const n = Number(job?.stepDelayMs);
  return Number.isFinite(n) && n > 0 ? Math.min(MAX_STEP_DELAY_MS, Math.round(n)) : 0;
}
const NETWORK_CHECKS = new Set(['assert-network-request', 'assert-network-not-called']);
export function pauseAfterStep(actions, index, stepDelayMs) {
  if (!stepDelayMs || index >= actions.length - 1) return 0;
  return NETWORK_CHECKS.has(actions[index + 1]?.action_type) ? 0 : stepDelayMs;
}
// Ends early when the attempt is aborted; the loop then stops as it does between steps.
function abortableSleep(ms, signal) {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); signal?.removeEventListener?.('abort', done); resolve(); };
    const timer = setTimeout(done, ms);
    if (signal?.aborted) done(); else signal?.addEventListener?.('abort', done, { once: true });
  });
}

// `signal` (AbortSignal): the worker aborts it when a heartbeat says the attempt is stale.
// An aborted signal (also in the middle of a step: withinLimit) or a reporter call failing
// with code STALE_ATTEMPT stops the run at once: the browser is closed, nothing further is reported, and the
// error is rethrown with `code: 'STALE_ATTEMPT'`. Any other reporter failure fails the
// run as before. `launchBrowser` replaces the browser launch in tests.
// For the AI agent's own replays (agent/replay.js), which run in a context of the agent's
// browser: `slot: false` takes no place among this runner's test slots (the agent's browser
// is not counted in them either), and `networkCapture: false` puts no recording hooks on a
// page the agent then goes on using (network checks are then left out by the caller). The
// answer also carries the page the run ended on.
// Every run gets a budget of its own for patterns that run out of time (safePattern.js):
// what one run's patterns can cost the other runs of this process is bounded.
export function executeJob(job, options = {}) {
  return withPatternBudget(() => runJob(job, options));
}
// How long a group's kept BrowserStack session may take to open the next test's window.
const GROUP_SESSION_ANSWER_MS = 30000;
// `looks`: where accepted pictures are kept for "Looks the same as last time" steps
// (looksSame.js): given by whoever runs the engine for the platform; without it those
// steps say they were not compared.
// `limitOf` (a step → ms) and `closeMs` replace the step limit and the close's wait in tests.
async function runJob(job, { reporter, signal, launchBrowser, allowStepDelay = true, slot = true, networkCapture = true, looks = null, limitOf = stepLimitMs, closeMs = CLOSE_WAIT_MS } = {}) {
  const { runId, figmaConfig, basicAuth, callbackUrl, device, requestHeaders } = job;
  const stepDelayMs = stepDelayOf(job, { allowStepDelay });
  // Cross-browser run: the browser is a BrowserStack session opened with the customer's
  // own credentials (job.grid, see backend lib/browserstack.js); everything else is the same
  // engine. Network checks need CDP, which only Chrome/Edge sessions offer.
  const grid = job.grid && job.grid.provider === 'browserstack' ? job.grid : null;
  const engine = grid ? 'chromium' : jobEngine(job);
  const networkChecks = grid ? grid.cdp !== false : engine === 'chromium';
  // What "this browser" is called in a "not checked" message.
  const browserName = grid || { engine, label: ENGINE_LABELS[engine] };
  // A proxy lets the browser leave from another network/region: from the run's
  // environment (PROXY_URL) or, failing that, the worker's QA_PROXY_URL.
  const proxy = job.proxy && job.proxy.server ? job.proxy : proxyFromEnv(process.env.QA_PROXY_URL);
  // What a step reports (its failure sentence, what a check found on the page, a value it
  // remembered) is scrubbed of the run's secret values before it leaves: a check that
  // compares with {{API_TOKEN}}, or a page that shows it, must not put it on the run page.
  const report = scrubbingReporter(reporter || defaultReporter(callbackUrl), secretValuesOf(job.variables));
  // {{VAR}} placeholders (environment / dataset variables, agent secret placeholders)
  // are resolved here, once, before any step runs.
  const actions = substituteVariables(job.actions || [], job.variables || {});
  // One Figma reader for the run, made when the first design check asks: it is told every
  // design the run compares, so each Figma file is read once (visualChecker.js, figmaService.js).
  let figmaReader = null;
  const designReader = async () => {
    if (figmaReader) return figmaReader;
    const { createFigmaReader } = await import('../services/figmaService.js');
    figmaReader = createFigmaReader({ token: figmaConfig?.token });
    for (const a of actions) {
      const d = a.action_type === 'visual-check' ? a.visual_check_data : null;
      if (d?.figmaNodeId) figmaReader.prime(d.figmaFileKey || figmaConfig?.fileKey, [d.figmaNodeId]);
    }
    return figmaReader;
  };
  // Values the run itself picks up on the way (`remember` steps, a network check's
  // `remember`): put into the steps that follow, at the moment each one starts.
  const remembered = {};
  // What the run before this one handed on (handover.js): its remembered values are this
  // run's from the first step, as if this run had remembered them itself.
  const handedValues = job.handover ? startFrom(job.handover, new Set()).values : {};
  Object.assign(remembered, handedValues);
  // A test of a batch plan's group (groupSession.js): it goes on in the browser the group's test
  // before it ran in, from everything that test ended with. On BrowserStack that is one session for
  // the group; when BrowserStack ended it in between, a new one goes on from the same state.
  const group = job.keep && job.keep.key ? job.keep : null;
  const carried = group ? takeKept(group.key) : null;
  if (carried?.state?.remembered) Object.assign(remembered, carried.state.remembered);
  // Set at the end when the group's next test goes on from here: the browser then stays open.
  let keepNext = null;
  let contextRef = null;
  let stopTimeWatch = () => {};
  // Every value ever remembered (a name may be remembered twice), and the parts of the
  // recorded addresses, both for what is shown of where a step ended (pageAddress.js).
  const everRemembered = new Set();
  const recordedParts = knownParts(job.actions);

  const allowances = siteAllowances(job.browserSettings);

  const throwIfAborted = () => { if (signal?.aborted) throw staleAttemptError(); };

  if (slot) await acquireSlot();

  // When the run's steps begin: an email step counts only mail that arrived since (emailCheck.js).
  const runStartedAt = Date.now();
  // What this run has done with mailboxes so far: a run reads a few, and one that refused
  // the password is not asked again and again (emailCheck.js).
  const mailRun = { boxes: new Set(), refusals: 0, opens: 0 };
  const headless = process.env.HEADLESS !== 'false';
  let browser;
  // Closed once: after a step that did not end, and at the end of the run.
  let closing = null;
  const closeBrowser = () => (closing ||= closeInTime(browser, closeMs));
  let gridPage = null;   // the page to send browserstack_executor commands to at the end
  // A group's BrowserStack session is one session for all its tests: once one failed, it stays failed.
  let gridFailed = false;

  let hasFailure = false;
  // Until the first page exists a failure means the browser never started: the run's
  // failure reason says so in words (startFailureReason) instead of leaving a failed run
  // with zero steps and no explanation.
  let started = false;
  // Set when the browser goes away under the run (a BrowserStack session that timed out
  // or was stopped on their side, a crashed local browser).
  let sessionEnded = false;
  // The run's network log (networkInspector.js) is sent once, just before the final
  // status, whether the run passed, failed or broke. It is evidence, not a result: a
  // reporter without `networkLog`, a browser that is gone or a refused upload never
  // changes the verdict. `capture` is set once the browser is recording.
  let capture = null;
  const sendNetworkLog = async () => {
    if (!capture || typeof report.networkLog !== 'function') return;
    const { networkLog, stepStarts, startedAt } = capture;
    capture = null; // once
    try {
      await Promise.race([networkLog.drain(), new Promise(r => setTimeout(r, 5000))]);
      const log = buildNetworkLog(networkLog, { steps: stepStarts, hideHeaders: Object.keys(requestHeaders || {}), startedAt });
      if (log.entries.length) await report.networkLog(runId, log);
    } catch (err) {
      console.error(`[run ${runId}] network log not saved: ${String(err?.message || err).split('\n')[0]}`);
    }
  };

  // Everything after the slot is taken runs inside this try: a reporter that throws on
  // the very first status used to leak the slot, and with both slots leaked every later
  // job waited forever.
  try {
    throwIfAborted();
    await report.runStatus(runId, 'running');
    if (carried?.browser && carried.engine === engine && carried.browser.isConnected?.() !== false) {
      browser = carried.browser;
      console.log(`[run ${runId}] goes on in the browser of the group's test before it`);
    } else if (launchBrowser) {
      if (carried?.browser) await closeInTime(carried.browser, closeMs);
      browser = await launchBrowser({ job, grid, proxy, headless });
    } else if (grid) {
      if (carried?.browser) await closeInTime(carried.browser, closeMs);
      browser = await connectGrid(grid, { runId, log: console });
      console.log(`[run ${runId}] BrowserStack session: ${grid.browser} ${grid.browserVersion} on ${grid.os} ${grid.osVersion}`);
    } else {
      if (carried?.browser) await closeInTime(carried.browser, closeMs);
      // RUNNER_BROWSER_CHANNEL=chrome: the machine's installed Chrome instead of the
      // bundled Chromium (browserIdentity.js). Firefox and WebKit are Playwright's own
      // builds with no flags of ours.
      const options = launchOptionsFor(engine, { headless, proxy, fakeMedia: allowances.fakeMedia });
      browser = await ENGINES[engine].launch(options);
      if (options.channel) console.log(`[run ${runId}] browser channel ${options.channel} ${browser.version()}`);
      else if (engine !== 'chromium') console.log(`[run ${runId}] ${ENGINE_LABELS[engine]} ${browser.version()}`);
    }
    if (proxy && !grid) console.log(`[run ${runId}] browser traffic via proxy ${proxy.server}`);
    const noticeItsEnd = (b) => b.on?.('disconnected', () => { if (b === browser) sessionEnded = true; });
    noticeItsEnd(browser);
    gridFailed = !!grid && browser === carried?.browser && carried.failed === true;
    const contextOptions = {
      // Device emulation (viewport, user agent, touch, scale) from the run's profile;
      // the historical 1920x1080 desktop when the job carries none. A desktop run keeps
      // the browser's own user agent (browserIdentity.js); only a device profile sets one.
      ...contextOptionsForDevice(device, { engine: grid ? (grid.engine || (grid.cdp === false ? 'firefox' : 'chromium')) : engine }),
      // The environment's BROWSER_LOCALE / BROWSER_TIMEZONE (so a run leaving through a
      // proxy in another region matches it), en-US and America/New_York otherwise.
      ...localeOptions(job.browserSettings),
      // Where the browser says it is (the environment's BROWSER_LOCATION), when it says so.
      ...(allowances.geolocation ? { geolocation: allowances.geolocation } : {}),
      // Service workers run normally. CDP Fetch domain intercepts at the transport
      // layer below any SW, so response bodies are captured regardless of whether
      // the site proxies requests through a SW. Blocking SWs was
      // the old approach but it caused SW-proxied requests to fail entirely.
      serviceWorkers: 'allow',
    };
    // The run's own headers (the project's and the environment's HEADER_* variables, e.g.
    // a bot-manager bypass header, and basic auth ahead of a challenge) go to the site
    // under test only, added on the way out: as the context's `extraHTTPHeaders` they
    // went to every domain, and broke each page's requests to other domains
    // (requestHeaderScope.js). Step-level headers on a navigate are page-level and do
    // not disturb these.
    const ownHeaders = runHeaders({ requestHeaders, basicAuth });
    const ownSites = sitesOfActions(actions);
    // A BrowserStack session keeps the old way: a route there would send every request of
    // the remote browser to this runner and back.
    if (grid && Object.keys(ownHeaders).length) contextOptions.extraHTTPHeaders = { ...ownHeaders };
    if (basicAuth?.username && basicAuth?.password) {
      contextOptions.httpCredentials = { username: basicAuth.username, password: basicAuth.password };
    }
    // The sign-in state the run before this one handed on: its cookies and stored values,
    // for this test's own sites only. Not into a BrowserStack session (part 2 covers this
    // runner's own browsers).
    const handedState = carried?.state?.storageState || (job.handover && !grid ? startFrom(job.handover, ownSites).storageState : null);
    if (handedState) contextOptions.storageState = handedState;
    if (carried?.state) console.log(`[run ${runId}] starts where the group's test before it ended: ${carried.state.storageState?.cookies?.length || 0} cookie(s), ${carried.state.session?.length || 0} tab session(s)`);
    else if (handedState) {
      console.log(`[run ${runId}] starts from the run before it: ${handedState.cookies.length} cookie(s), stored values of ${handedState.origins.length} site address(es)`);
    }
    let context;
    try {
      const opened = browser.newContext(contextOptions);
      // A session that ended without telling this side never answers.
      context = grid && browser === carried?.browser
        ? await Promise.race([opened, new Promise((_, no) => { setTimeout(() => no(new Error('The BrowserStack session did not answer')), GROUP_SESSION_ANSWER_MS).unref?.(); })])
        : await opened;
    } catch (err) {
      // The group's BrowserStack session looked open and was not (it ends by itself when nothing is
      // asked of it for a while): the test goes on in a new one, from the same state.
      if (!grid || browser !== carried?.browser) throw err;
      console.log(`[run ${runId}] the group's BrowserStack session had ended: a new one is opened`);
      const gone = browser;
      browser = null; sessionEnded = false; gridFailed = false;
      await closeInTime(gone, closeMs).catch(() => {});
      browser = launchBrowser ? await launchBrowser({ job, grid, proxy, headless }) : await connectGrid(grid, { runId, log: console });
      noticeItsEnd(browser);
      context = await browser.newContext(contextOptions);
    }
    contextRef = context;
    if (carried?.state?.session?.length) await restoreSessionStorage(context, carried.state.session);
    // What the site may do without asking (the environment's BROWSER_ALLOW). What this
    // browser cannot be given is said on the run, not dropped silently.
    const refusedAllowances = await grantAllowances(context, allowances.allow);
    const allowancesNote = refusedAllowancesNote(refusedAllowances);
    if (allowancesNote) console.log(`[run ${runId}] ${allowancesNote}`);
    // Hosted pool only: no request may reach a private, local or metadata address.
    if (!grid && egressGuardEnabled()) await attachEgressGuard(context, { runId });
    // After the guard, so that this runs first and hands the request on to it.
    if (!grid) await attachRunHeaders(context, { headers: ownHeaders, sites: ownSites });
    // `let`: switch-tab / close-tab handlers hand back a different page to continue on.
    let page = await context.newPage();
    // Every tab of the run in the order it opened, closed ones kept in place: a recorded
    // switch-tab / close-tab names a tab by this number (`tab_ordinal`, agentHandlers.js),
    // which does not shift when another tab closes.
    const openedPages = [page];
    context.on?.('page', (p) => { if (!openedPages.includes(p)) openedPages.push(p); });
    page.on('requestfailed', req => {
      console.log(`[net-fail] ${req.method()} ${req.url().split('?')[0]} — ${req.failure()?.errorText}`);
    });
    if (grid) {
      gridPage = page;
      // Tell the dashboard which remote session this is as soon as it exists, so the run
      // page can link to it while the run is still going.
      const details = await gridSessionDetails(page).catch(() => null);
      // A proxy from the environment cannot apply to a browser on BrowserStack's network:
      // said on the run instead of being dropped silently.
      const note = proxy || allowancesNote ? { note: [proxy ? PROXY_NOTE : null, allowancesNote].filter(Boolean).join(' ') } : {};
      if (details || proxy) await report.runStatus(runId, 'running', { grid: { ...(details ? { sessionId: details.sessionId, sessionUrl: details.sessionUrl, publicUrl: details.publicUrl } : {}), networkChecks, ...note } });
    } else if (engine !== 'chromium') {
      await report.runStatus(runId, 'running', { grid: { networkChecks, browserVersion: browser.version?.(), ...(allowancesNote ? { note: allowancesNote } : {}) } });
    }
    started = true;
    const networkLog = networkCapture ? await attachNetworkCapture(page, { secrets: secretValuesOf(job.variables) }) : Object.assign([], { secrets: secretValuesOf(job.variables), other: [], drain: async () => {}, pages: () => [] });
    // Native dialogs on every page of the context: armed answers from the recording, a
    // defined default for the rest (dialogs.js).
    const dialogs = createDialogManager({ accept: acceptsDialogs(actions) });
    dialogs.attachContext(context);
    // The errors each page's scripts log, for "Page is healthy" checks (pageErrors.js).
    const pageErrors = createPageErrorLog();
    pageErrors.attachContext(context);
    // The answers that ended the page loads of every window (pageWentWrong.js): only listened to,
    // for every run; a failed step on a page that came as an error page says so.
    const loads = createPageLoads();
    loads.attachContext(context);
    // The files the pages download, in order, for `download` steps (downloads.js).
    const downloads = createDownloadLog();
    downloads.attachContext(context);
    // The answers a `force-response` step holds for requests of the pages (forcedResponses.js).
    const forced = createForcedResponses(context);
    // Whether each `condition` step of this run held (conditions.js), by its key.
    const conditions = {};
    const stepTimeline = [];
    let timeWatch = null;
    stopTimeWatch = () => timeWatch?.stop();
    let stepBefore = null;   // the number of the step done last, a check too
    const stepStarts = [];   // every step, checks included: which step a request belongs to
    capture = networkCapture ? { networkLog, stepStarts, startedAt: Date.now() } : null;
    // Once the site has served a bot-protection block page, every later step would just
    // time out against it; they are failed at once with the reason instead.
    let blocked = null;
    // The step that guards the rest of the test (`code.guard`: in the code, what follows was
    // not run when it failed), once it has failed. Wherever it stands, in a block or in used
    // steps, the rest is everything after it.
    let guardFailed = null;
    // The step that did not end by its limit (stepLimitMs): the browser is closed, and every
    // step after it is reported as not tried.
    let hung = null;
    // "Fail a step when the page…" (pageWentWrong.js): the test's own setting, for every step of the
    // run (for "Run another test's steps", the setting of the test being run). An error page, an
    // error nothing caught, a dialog no step answers: looked at once after each step's work, and
    // taken once. With no box ticked nothing is looked at, and the run is what it was.
    const failWhen = failWhenOf(job);
    const watch = createWatch({ failWhen, loads, pageErrors, dialogs });
    // The steps this run does: what looks ahead (a dialog's answer, the pause before a check) never sees a step that is turned off.
    const live = withoutTurnedOff(actions);
    // A test that starts from the run before it (handover.js) and does not begin with "Go to" was
    // recorded where that run ended (after a helper): its page is opened first. Failing to open it
    // fails nothing by itself; the first step then says what it could not find.
    const handedPage = carried?.state?.url || (job.handover && !grid ? startFrom(job.handover, ownSites).url : null);
    if (handedPage && live[0]?.action_type !== 'navigate') {
      console.log(`[run ${runId}] opens the page the run before it ended on: ${handedPage.split('?')[0]}`);
      await page.goto(handedPage, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => {});
    }
    for (let stepIndex = 0; stepIndex < actions.length; stepIndex++) {
      const action = Object.keys(remembered).length ? substituteVariables([actions[stepIndex]], remembered)[0] : actions[stepIndex];
      throwIfAborted();
      // A step that is turned off (turnedOff.js) is left out, whatever happened before it: said, never done.
      if (isTurnedOff(action)) { await report.stepResult(runId, turnedOffResult(action)); continue; }
      if (hung != null) {
        await report.stepResult(runId, { actionId: action.id, sequence: action.sequence, status: 'skipped', screenshotPath: null, errorMessage: afterHungMessage(hung), selectorUsed: null, visualComparison: { kind: 'guard', skipped: true, step: hung, hung: true }, executionTimeMs: 0 });
        continue;
      }
      if (guardFailed != null) {
        await report.stepResult(runId, { actionId: action.id, sequence: action.sequence, status: 'skipped', screenshotPath: null, errorMessage: guardedMessage(guardFailed), selectorUsed: null, visualComparison: { kind: 'guard', skipped: true, step: guardFailed }, executionTimeMs: 0 });
        continue;
      }
      const startTime = Date.now();
      stepStarts.push({ sequence: action.sequence, ts: startTime });
      let stepResult;
      // A dialog blocks the page, so the answers of the `dialog` steps that follow this
      // step are in place before it runs.
      // "How many seconds until it is shown", right after this step: watched for from before this one acts.
      if (timeWatch && timeWatch.sequence !== action.sequence) { timeWatch.stop(); timeWatch = null; }
      const stepAfter = () => { const n = live[live.indexOf(actions[stepIndex]) + 1]; return n && Object.keys(remembered).length ? substituteVariables([n], remembered)[0] : n; };
      const after = timeWatch ? null : live[live.indexOf(actions[stepIndex]) + 1];
      if (after && countsTime(after)) timeWatch = watchShown(() => page, Object.keys(remembered).length ? substituteVariables([after], remembered)[0] : after);
      // A condition asks nothing itself: what the step before it opened is still for the dialog step to come.
      if (action.action_type !== 'dialog' && action.action_type !== 'condition') dialogs.arm(dialogLookahead(Object.keys(remembered).length ? live.map(a => (a.action_type === 'dialog' ? substituteVariables([a], remembered)[0] : a)) : live, live.indexOf(actions[stepIndex])), { fail: watch.questions });

      if (sessionEnded) {
        // The browser is gone: every remaining step would only time out against nothing.
        if (!action.warn_only) hasFailure = true;
        stepResult = {
          actionId: action.id, sequence: action.sequence, status: action.warn_only ? 'warned' : 'failed',
          screenshotPath: null, errorMessage: `${grid ? SESSION_ENDED : BROWSER_CLOSED} before this step could run`, selectorUsed: null,
          visualComparison: { sessionEnded: { skipped: true } }, executionTimeMs: 0,
        };
        await report.stepResult(runId, stepResult);
        continue;
      }

      if (blocked) {
        const asked = blocked.signIn ? { signInAsked: { atStep: blocked.atStep, skipped: true } } : null;
        if (!action.warn_only) hasFailure = true;
        stepResult = {
          actionId: action.id, sequence: action.sequence, status: action.warn_only ? 'warned' : 'failed',
          screenshotPath: null, errorMessage: asked ? signInNotAttempted(blocked.atStep) : notAttemptedMessage(blocked, blocked.atStep), selectorUsed: null,
          visualComparison: asked || { blocked: { ...blocked, skipped: true } }, executionTimeMs: 0,
        };
        await report.stepResult(runId, stepResult);
        continue;
      }

      // A step of a block whose condition did not hold is not run (conditions.js). A
      // condition that is itself not run did not hold: that ends a "repeat while".
      if (unmetConditions(action, conditions).length) {
        if (action.action_type === 'condition') { try { conditions[parseConditionSpec(action.value).key] = false; } catch { /* nothing to note */ } }
        stepResult = { actionId: action.id, sequence: action.sequence, status: 'skipped', screenshotPath: null, errorMessage: CONDITION_NOT_MET, selectorUsed: null, visualComparison: { kind: 'block', skipped: true }, executionTimeMs: 0 };
        stepTimeline.push({ sequence: action.sequence, actionType: action.action_type, startTs: startTime, endTs: Date.now(), noop: true });
        await report.stepResult(runId, stepResult);
        continue;
      }

      // The work of the step, from its first look at the page to the block-page probe: all
      // that asks the page, so all of it stands under the step's limit. It reports nothing
      // itself: `early` is a result that is reported as it is, with nothing more done.
      const attempt = async () => {
        let stepResult;
        try {
          // Checked against the step as recorded and the run's variables: a value that is
          // still a placeholder is not typed, navigated to or asserted.
          const missing = unresolvedVariable((job.actions || [])[stepIndex], { ...(job.variables || {}), ...remembered });
          if (missing) throw new Error(unresolvedVariableMessage(missing));

          if (!networkChecks && (action.action_type === 'assert-network-request' || action.action_type === 'assert-network-not-called')) {
            // Not pass, not fail: this browser engine has no CDP, so the check was not made.
            stepResult = {
              actionId: action.id, sequence: action.sequence, status: 'skipped',
              screenshotPath: null, errorMessage: notCheckedMessage(browserName), selectorUsed: null,
              visualComparison: { notChecked: { reason: 'no-cdp', browser: grid?.browser || engine } }, executionTimeMs: 0,
            };
            return { result: stepResult, early: true };
          }
          if ((action.action_type === 'visual-check' || action.action_type === 'spacing-check') && frameChainOf(action)) {
            // The recorder refuses these inside a frame; a step made by hand gets the reason.
            throw new Error('Design and spacing checks inside a frame are not supported: the check would measure the page, not the frame');
          }
          if (action.action_type === 'visual-check') {
            const { checkVisual } = await import('./visualChecker.js');
            const comparison = await checkVisual(page, action, figmaConfig, { reader: await designReader() });
            const screenshotPath = await pictureOf(page, runId, action.sequence);

            // A design check reports, it does not judge the page:
            // a difference from the design, or a design Figma would not give, is a warning on a
            // step that passed. Only a part of the page that is not there fails the step.
            const failed = comparison.verdict === 'missing' && !action.warn_only;
            // The element lookup's result travels with the step like any other locator log.
            const { selectorUsed: visualSelector = null, locatorLog: visualLocatorLog = null, errorMessage: visualMessage = null, ...visualComparison } = comparison;

            stepResult = {
              actionId: action.id,
              sequence: action.sequence,
              status: comparison.verdict === 'same' ? 'passed' : failed ? 'failed' : 'warned',
              screenshotPath,
              selectorUsed: visualSelector,
              locatorLog: visualLocatorLog,
              ...(visualMessage ? { errorMessage: visualMessage } : {}),
              visualComparison,
              executionTimeMs: Date.now() - startTime,
            };
            if (failed) hasFailure = true;

          } else if (action.action_type === 'spacing-check') {
            const { checkSpacing } = await import('./spacingChecker.js');
            const comparison = await checkSpacing(page, action);
            const screenshotPath = await pictureOf(page, runId, action.sequence);

            stepResult = {
              actionId: action.id,
              sequence: action.sequence,
              status: comparison.passed ? 'passed' : (action.warn_only ? 'warned' : 'failed'),
              screenshotPath,
              selectorUsed: null,
              visualComparison: comparison,
              // What was measured and what it should be, in one sentence (spacingChecker.js spacingFailureSentence).
              ...(!comparison.passed && comparison.errorMessage ? { errorMessage: comparison.errorMessage } : {}),
              executionTimeMs: Date.now() - startTime,
            };
            if (!comparison.passed && !action.warn_only) hasFailure = true;

          } else {
            const handler = ACTION_HANDLERS[action.action_type];
            if (!handler) throw new Error(`Unknown action type: ${action.action_type}`);

            // "Only if shown" (onlyIfShown.js): a short wait for the element; not there →
            // skipped and the run goes on. Found → the step runs as any other.
            if (onlyIfShownApplies(action)) {
              const probe = await onPageThatCame(page, action, () => probeShown(page, action));
              if (!probe.shown) {
                stepResult = notShownResult(action, probe);
                stepTimeline.push({ sequence: action.sequence, actionType: action.action_type, startTs: startTime, endTs: Date.now(), noop: true });
                return { result: stepResult, early: true };
              }
            }

            // For click actions, start watching for navigation BEFORE the handler
            // runs so async form-submit navigations (API round-trip → reload/redirect)
            // are caught. waitForLoadState resolves immediately for the current page
            // and misses these. Non-navigation clicks resolve quickly via networkidle
            // with a short timeout so we don't inflate the step's endTs (which would
            // push network request timestamps outside the assertion window).
            // press Enter gets the same treatment; dblclick, check and other keys a lighter
            // one (navigationSettleFor).
            const settle = navigationSettleFor(action);
            const navDone = settle === 'full'
              ? page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: FULL_NAVIGATION_WAIT_MS }).catch(() => null)
              : null;
            const navWatch = settle === 'light' ? watchNavigationStart(page, { arrive: fromCode(action) }) : null;

            let handlerResult;
            try {
              handlerResult = await onPageThatCame(page, action, async () => {
                // A step recorded inside an iframe runs in that frame (frames.js): the frame
                // is found first, and a frame that is not there fails the step with that reason.
                const { scope, frames } = await scopeForStep(page, action);
                const out = CONTEXT_AWARE.has(action.action_type)
                  ? await handler(scope, action, { networkLog, stepTimeline, stepBefore, timeWatch, nextStep: stepAfter(), context, dialogs, tabs: openedPages, pageErrors, downloads, forced, conditions, looks, runId, runStartedAt, mailRun, signal, lookPlace: lookPlace({ engine, grid, headless }), onGrid: !!grid, runHeaders: { headers: ownHeaders, sites: ownSites }, proxy,
                      // for a step that binds its own values (dbQuery.js): the step as written, and the run's values
                      rawAction: (job.actions || [])[stepIndex], variables: { ...(job.variables || {}), ...remembered } })
                  : await handler(scope, action);
                if (frames && out.locatorLog) out.locatorLog.frames = frames;
                return out;
              });
            } finally {
              // Stop listening even when the step failed.
              if (navWatch && !handlerResult) navWatch.stop();
            }
            const { selectorUsed } = handlerResult;
            if (handlerResult.remembered) { Object.assign(remembered, handlerResult.remembered); for (const v of Object.values(handlerResult.remembered)) everRemembered.add(String(v)); }
            const noop = handlerResult.noop === true;
            if (handlerResult.page) page = handlerResult.page;
            // The step closed the tab it ran in (a popup's own "Done" button): the run goes
            // on in the tab opened most recently that is still there, as the browser does.
            else if (page.isClosed?.()) page = [...openedPages].reverse().find(p => !p.isClosed()) || page;

            if (navDone) await navDone;
            if (navWatch) await navWatch.settle();
            // Let any XHR responses triggered by this step settle before recording endTs
            // so responseBody is populated by the time the next assertion runs.
            await page.waitForLoadState('networkidle', { timeout: 1000 }).catch(() => {});
            // However a page got there: what is not a web page is neither shown nor kept.
            if (leftTheWeb(page)) { await page.goto('about:blank', { timeout: 5000 }).catch(() => {}); throw new Error('The page led to an address that is not a web page, so it was not opened any further'); }
            // What the page did by itself, when the test fails a step for it: the step fails, with its picture.
            const wentWrong = watch.look(action);
            if (wentWrong) throw Object.assign(new Error(wentWrong), { wentWrong: true });

            const screenshotPath = await pictureOf(page, runId, action.sequence);

            stepResult = {
              actionId: action.id,
              sequence: action.sequence,
              // A handler may pass with warnings (warn-only network rules, other calls failing),
              // or say that it could not do its work here (`skipped`, with why in `note`).
              status: handlerResult.skipped ? 'skipped' : handlerResult.warned ? 'warned' : 'passed',
              screenshotPath,
              selectorUsed,
              // Which locator of the chain matched, and what happened to the others.
              locatorLog: handlerResult.locatorLog ?? null,
              noop,
              // Why a passing step is only `warned` (upload's placeholder file).
              ...(handlerResult.skipped && handlerResult.note ? { errorMessage: handlerResult.note } : handlerResult.warned && handlerResult.warning ? { errorMessage: handlerResult.warning } : {}),
              visualComparison: handlerResult.visualComparison ?? null,
              executionTimeMs: Date.now() - startTime,
            };
          }
        } catch (err) {
          // A stale-attempt answer to a report made inside the step is not a step failure.
          if (isStale(err)) throw err;
          if (!action.warn_only) hasFailure = true;
          if (!sessionEnded && leftTheWeb(page)) await page.goto('about:blank', { timeout: 5000 }).catch(() => {});
          const screenshotPath = sessionEnded ? null : await pictureOf(page, runId, action.sequence);
          // A step that failed for its own reason says as well what the page did by itself during
          // it, so that the step after it is not blamed for that (one of them, as any step).
          const also = err?.wentWrong ? null : watch.look(action);
          const said = sessionEnded ? `${grid ? SESSION_ENDED : BROWSER_CLOSED} during this step (${redactGridSecrets(String(err.message).split('\n')[0], grid)})`
            : /ERR_BLOCKED_BY_CLIENT/.test(String(err.message)) && egressGuardEnabled() ? `${EGRESS_BLOCK_HINT} (${String(err.message).split('\n')[0]})` : err.message;

          stepResult = {
            actionId: action.id,
            sequence: action.sequence,
            status: action.warn_only ? 'warned' : 'failed',
            screenshotPath,
            // The step that was running when the browser went away says that, not "target closed".
            errorMessage: also ? `${said}\n${also}` : said,
            selectorUsed: null,
            locatorLog: err.locatorLog ?? null,
            // Handlers may attach structured details (e.g. the requests a network check saw).
            visualComparison: err.details ?? null,
            executionTimeMs: Date.now() - startTime,
          };
        }

        // A navigation that landed on a block page, or a failure while one is showing, is
        // reported as the block it is rather than as a missing element.
        if (!sessionEnded && (action.action_type === 'navigate' || stepResult.status === 'failed')) {
          const block = await probeBlockPage(page, { settle: action.action_type === 'navigate' });
          // The browser's own sign-in box is no bot protection, whatever the page beside it says: the run
          // stays on this computer (`visual_comparison.blocked` is what sends it to the cloud).
          const asks = loads.asksSignIn(page);
          const details = stepResult.visualComparison && typeof stepResult.visualComparison === 'object' ? stepResult.visualComparison : {};
          if (asks && (block || stepResult.status === 'failed')) {
            const sent = Object.keys(ownHeaders).some(n => /^authorization$/i.test(n));
            if (block) { blocked = { signIn: true, atStep: action.sequence }; if (!action.warn_only) hasFailure = true; stepResult.status = action.warn_only ? 'warned' : 'failed'; }
            stepResult.errorMessage = signInMessage({ sent }) + (stepResult.errorMessage ? ` (${stepResult.errorMessage})` : '');
            stepResult.visualComparison = { ...details, signInAsked: { scheme: asks, sent, atStep: action.sequence } };
          } else if (block) {
            blocked = { ...block, atStep: action.sequence };
            if (!action.warn_only) hasFailure = true;
            stepResult.status = action.warn_only ? 'warned' : 'failed';
            stepResult.errorMessage = blockedMessage(block, { atStep: action.sequence }) + (stepResult.errorMessage ? ` (${stepResult.errorMessage})` : '');
            stepResult.visualComparison = { ...details, blocked };
            console.log(`[run ${runId}] ${block.vendor} block page at step ${action.sequence}${block.reference ? ` (ref ${block.reference})` : ''}`);
          }
        }
        return { result: stepResult };
      };
      const limitMs = limitOf(action);
      const outcome = await withinLimit(attempt(), limitMs, signal);
      if (outcome === HUNG) {
        // A warn-only step too: the rest cannot run in a browser that is closed. No picture
        // and no probe: both ask the page.
        hung = action.sequence;
        hasFailure = true;
        const executionTimeMs = Date.now() - startTime;
        console.log(`[run ${runId}] step ${action.sequence} did not end within ${limitMs} ms: it is stopped and the browser closed`);
        await closeBrowser();
        await report.stepResult(runId, { actionId: action.id, sequence: action.sequence, status: 'failed', screenshotPath: null, errorMessage: hungMessage(limitMs), selectorUsed: null, locatorLog: null, visualComparison: null, executionTimeMs });
        continue;
      }
      stepResult = outcome.result;
      if (outcome.early) { await report.stepResult(runId, stepResult); continue; }

      stepBefore = action.sequence;
      // Record timeline for non-assertion action steps so network assertions can find the right window.
      if (!action.action_type.startsWith('assert-')) {
        stepTimeline.push({
          sequence: action.sequence,
          actionType: action.action_type,
          startTs: startTime,
          // when it acted: once its element was found (elementValues.js `time`)
          actedTs: startTime + (Number(stepResult?.locatorLog?.durationMs) || 0),
          endTs: Date.now(),
          noop: stepResult?.noop === true, // navigate that found the page already loaded
        });
      }

      // A failed step on a page that came as an error page, while the test does not fail a step for
      // that: the run page says so, and where to tick it ("The page before this showed an error page").
      // The verdict is not touched.
      // (Cypress's visit that fails on an error page says so itself: code.status.)
      if (stepResult.status === 'failed' && !failWhen?.errorPage && !sessionEnded && !blocked && action.code?.status !== 'ok') {
        const shown = loads.lastFor(page);
        if (shown != null && shown >= 400) stepResult.visualComparison = { ...(stepResult.visualComparison && typeof stepResult.visualComparison === 'object' ? stepResult.visualComparison : {}), errorPageBefore: { status: shown } };
      }
      // Where the page is now: what the picture beside the result shows.
      if (!sessionEnded) { let at = ''; try { at = pageAddress(page.url(), { known: recordedParts, values: [...Object.values(job.variables || {}), ...everRemembered], hostValues: [...secretValuesOf(job.variables), ...everRemembered] }); } catch { /* the page is gone */ } if (at) stepResult.pageUrl = at; }
      await report.stepResult(runId, stepResult);
      if (stepResult.status === 'failed' && action.code?.guard === true) guardFailed = action.sequence;

      // "Slow" replay: the pause comes after the report, so no step's time includes it.
      const pauseMs = blocked || sessionEnded || guardFailed != null ? 0 : pauseAfterStep(live, live.indexOf(actions[stepIndex]), stepDelayMs);
      if (pauseMs) await abortableSleep(pauseMs, signal);
    }

    throwIfAborted();
    if (gridPage && !sessionEnded && hung == null) await setGridSessionStatus(gridPage, hasFailure || gridFailed ? 'failed' : 'passed', hasFailure || gridFailed ? 'A step failed; see the Replayable run for details' : 'All steps passed').catch(() => {});
    await sendNetworkLog();
    // A run that the next one starts from hands on its remembered values and sign-in state,
    // before it says it passed (so the next run never starts without them). A failed run
    // hands on nothing: what comes after it is skipped.
    if (job.handOn && !hasFailure && !grid && !sessionEnded && hung == null && typeof report.handover === 'function') {
      try {
        const state = await context.storageState();
        await report.handover(runId, takeHandover({ state, remembered, sites: ownSites, url: page?.url?.() }));
      } catch (err) {
        if (isStale(err)) throw err;
        hasFailure = true;
        await report.runStatus(runId, 'failed', { failureReason: `The run passed, but what the next test starts from could not be kept: ${String(err?.message || err).split('\n')[0].slice(0, 200)}` });
        return Object.defineProperty({ failed: true }, 'page', { value: page, enumerable: false });
      }
    }
    // The group's next test goes on from here, passed or failed (it runs in any case: owner 2026-12-14).
    if (group && !group.last && !sessionEnded && hung == null) {
      try { keepNext = { browser, engine, ...(grid ? { failed: hasFailure || gridFailed } : {}), state: await stateToKeep({ context, page, remembered }) }; }
      catch (err) { console.error(`[run ${runId}] what the next test of the group starts from could not be kept: ${String(err?.message || err).split('\n')[0]}`); }
    }
    await report.runStatus(runId, hasFailure ? 'failed' : 'completed');
    // `page` rides along unlisted: callers that compare the answer see what they always did.
    return Object.defineProperty({ failed: hasFailure }, 'page', { value: page, enumerable: false });
  } catch (err) {
    // A superseded attempt reports nothing further: another attempt owns the run now.
    // (`finally` still closes the browser and frees the slot.)
    if (isStale(err)) throw err;
    if (gridPage && !sessionEnded && !closing) await setGridSessionStatus(gridPage, 'failed', redactGridSecrets(String(err.message || err), grid).slice(0, 200)).catch(() => {});
    await sendNetworkLog();
    // Why, in a sentence the run page shows as it is. The backend keeps it only when the
    // run has no reason yet.
    const failureReason = started
      ? `The run stopped before it finished: ${redactGridSecrets(String(err?.message || err).split('\n')[0], grid).slice(0, 300)}`
      : err?.code === 'DEVICE_ENGINE' ? String(err.message) : startFailureReason(err, { grid, engine });
    try {
      await report.runStatus(runId, 'failed', { failureReason });
    } catch (reportErr) {
      if (isStale(reportErr)) throw reportErr;
      // Otherwise keep the error that failed the run; this one only says the backend
      // could not be told.
      console.error(`[run ${runId}] could not report the failed status:`, reportErr?.message || reportErr);
    }
    throw err;
  } finally {
    stopTimeWatch();
    if (keepNext && !closing) {
      // Only this test's window closes; the browser waits for the group's next test.
      await Promise.race([Promise.resolve().then(() => contextRef?.close()).catch(() => {}), new Promise(r => setTimeout(r, closeMs))]);
      keepForNext(group.key, keepNext);
    } else {
      await closeBrowser();
    }
    // The group's browser taken over but not used (a stop, a stale attempt before it was put to
    // use): closed, never left running.
    if (carried?.browser && carried.browser !== browser && carried.browser !== keepNext?.browser) await closeInTime(carried.browser, closeMs).catch(() => {});
    if (slot) releaseSlot();
  }
}

export function proxyFromEnv(raw) {
  if (!raw) return null;
  try {
    const u = new URL(String(raw).trim());
    if (!/^(https?|socks5?):$/.test(u.protocol)) return null;
    const out = { server: `${u.protocol}//${u.hostname}${u.port ? `:${u.port}` : ''}` };
    if (u.username) out.username = decodeURIComponent(u.username);
    if (u.password) out.password = decodeURIComponent(u.password);
    return out;
  } catch { return null; }
}
