// COPY of frontend/src/lib/runTrace.js. Do not edit: change the original and run
// `node scripts/sync-run-page-words.mjs`.
// How the run results page reads a run as a trace: one line per step (what it did and on
// what), what the step expected and what happened, where it sits on the run's time line,
// and the run's verdict as a sentence. Pure functions over the results the API returns.
import { failureNote, wrongPageHeadline, wrongPageAdvice, typedSavedPassword, afterWrongPageNote, SAVED_PASSWORD_NEXT, DID_NOT_MOVE_ON } from './failureNote.js';

import { spacingSentence, describeStep, stepLabel, plainStep, networkRuleWords, whichCall } from './stepLabels.js';
import { stepSentence, elementHasSentence, accessibilitySentence, pageSentence, rememberSentence, listSentence, healthSentence, downloadSentence, apiSentence, looksSentence, emailSentence, compareSentence, callWords } from './stepWords.js';
import { humanizeStepError, missWords } from './stepErrors.js';
import { knownFaultVerdict, firstRealFailure, passedFault } from './knownFault.js';
import { onAnotherPage } from './pageAddress.js';
import { startedByWords } from './startedBy.js';
import { waitWords } from './waitWords.js';
import { isCheckStep } from './runCounts.js';

const MASK = '••••••••';

/** What to do about a check that did not hold. */
export const CHECK_FAILED_NEXT = 'What to do: look at the screenshot. If the page is wrong, press “Report a bug”. If the page is right and the check is out of date, press “Change this step”.';

function pathOf(url) {
  if (!url) return '';
  try { const u = new URL(url); return (u.host + u.pathname + u.search).replace(/\/$/, ''); } catch { return url; }
}

const isSecret = (r) => r.input_type === 'password';

/** The value a step typed, with passwords hidden. */
export function shownValue(r) {
  if (!r.value) return '';
  return isSecret(r) ? MASK : r.value;
}

/** What the step acted on, in one short line for the timeline. */
export function stepTarget(r) {
  const t = r.action_type;
  if (t === 'navigate') return pathOf(r.value || r.url);
  if (t === 'assert-text-visible' || t === 'assert-text-not-visible') return r.value ? `"${r.value}"` : '';
  if (t === 'assert-url-contains') return r.value ? `URL has "${r.value}"` : '';
  if (t === 'fill' || t === 'select') return r.value ? `"${shownValue(r)}"${r.selector_used ? ` in ${r.selector_used}` : ''}` : r.selector_used || '';
  if (t === 'visual-check') { const d = r.visual_check_data; return d?.label || d?.figmaNodeName || d?.elementLabel || r.selector_used || ''; }
  if (t === 'spacing-check') { const d = r.visual_check_data; return d?.label || [d?.element1Selector, d?.element2Selector].filter(Boolean).join(' → '); }
  if (t?.startsWith('assert-network')) { const d = r.visual_comparison; return d?.urlPattern || r.value || ''; }
  if (t === 'assert-accessible') { try { return accessibilitySentence(JSON.parse(r.value || '{}')).replace(/^of /, ''); } catch { return ''; } }
  if (t === 'assert-element-has') { try { return elementHasSentence(JSON.parse(r.value || '{}')); } catch { return r.selector_used || ''; } }
  if (t === 'browser' || t === 'element' || t === 'assert-browser' || t === 'assert-any') return stepSentence(r);
  if (t === 'assert-page') { try { return pageSentence(JSON.parse(r.value || '{}')); } catch { return ''; } }
  if (t === 'assert-list') { try { return listSentence(JSON.parse(r.value || '{}')); } catch { return r.selector_used || ''; } }
  if (t === 'assert-page-health') { try { return healthSentence(JSON.parse(r.value || '{}')); } catch { return ''; } }
  if (t === 'assert-looks-same') { try { return looksSentence(JSON.parse(r.value || '{}'), r.selector_used ? 'this part' : ''); } catch { return 'looks the same as last time'; } }
  if (t === 'assert-compare') { try { return compareSentence(JSON.parse(r.value || '{}')); } catch { return 'two values against each other'; } }
  if (t === 'api-call') { try { return apiSentence(JSON.parse(r.value || '{}')); } catch { return 'an API'; } }
  if (t === 'download') { try { return downloadSentence(JSON.parse(r.value || '{}')); } catch { return 'a file is downloaded'; } }
  if (t === 'remember') { try { return rememberSentence(JSON.parse(r.value || '{}')); } catch { return r.selector_used || ''; } }
  const described = describeStep(r);
  if (described) return r.selector_used ? `${described} · ${r.selector_used}` : described;
  return r.selector_used || r.locator_value_1 || r.value || '';
}

/** A run's steps with the values it remembered put into the plain texts they check: "Lowest price: $89", not
 *  "Lowest price: ${{LOWEST}}". Only what the page shows of a remembering step anyway. */
export function withRemembered(results) {
  const kept = {};
  return results.map(r => {
    if (r.action_type === 'remember') {
      try { const { name } = JSON.parse(r.value || '{}'), v = r.visual_comparison?.value; if (name && r.status === 'passed' && v != null && typeof v !== 'object') kept[name] = String(v); } catch { /* said by its name */ }
      return r;
    }
    if (!/^assert-(text|url)-/.test(r.action_type || '') || typeof r.value !== 'string' || !r.value.includes('{{')) return r;
    const value = r.value.replace(/\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}/g, (all, n) => (Object.hasOwn(kept, n) ? kept[n] : all));
    return value === r.value ? r : { ...r, value };
  });
}

/** What the step was meant to do, as a sentence. */
export function stepExpectation(r) {
  const t = r.action_type;
  const el = r.selector_used || r.locator_value_1;
  switch (t) {
    case 'navigate': return `Open ${r.value || r.url || 'the page'}`;
    case 'fill': return r.value ? plainStep(r) : 'Clear the field';
    case 'select': return `Choose "${r.value || ''}"`;
    case 'click': return plainStep(r);
    case 'assert-text-visible': return `“${r.value || ''}” is shown on the page`;
    case 'assert-text-not-visible': return `“${r.value || ''}” is not on the page`;
    case 'condition': { let spec = {}; try { spec = JSON.parse(r.value || '{}') || {}; } catch { /* the page's words */ } return spec.when === 'value' ? `${/^[A-Z][A-Z0-9_]*$/.test(String(spec.name || '')) ? spec.name : 'A remembered value'} is looked at, to decide whether the steps of the block run` : 'The page is looked at, to decide whether the steps of the block run'; }
    case 'email': { try { const spec = JSON.parse(r.value || '{}'); const n = Array.isArray(spec.checks) ? spec.checks.length : 0; const s = emailSentence(spec); return `${s.charAt(0).toUpperCase() + s.slice(1)} arrives within ${Number(spec.withinSeconds) || 60} seconds${n ? `, and ${n === 1 ? 'the rule about it holds' : `the ${n} rules about it hold`}` : ''}`; } catch { return 'An email arrives'; } }
    case 'db-query': { try { const spec = JSON.parse(r.value || '{}'); const n = Array.isArray(spec.checks) ? spec.checks.length : 0; return n ? `The database answers, and ${n === 1 ? 'the rule about its answer holds' : `the ${n} rules about its answer hold`}` : spec.write ? 'The database makes the change' : 'The database answers the query'; } catch { return 'The database answers'; } }
    case 'force-response': { try { const spec = JSON.parse(r.value || '{}'); return spec.answer === 'off' ? 'The server answers these requests again' : spec.answer === 'fail' ? 'These requests fail from here on' : `These requests get the answer ${spec.status ?? 200} from here on; the server is not asked`; } catch { return 'A server answer is forced from here on'; } }
    case 'api-call': { try { const spec = JSON.parse(r.value || '{}'); const n = Array.isArray(spec.checks) ? spec.checks.length : 0; return n ? `The call answers, and ${n === 1 ? 'the rule about its answer holds' : `the ${n} rules about its answer hold`}` : 'The call answers without an error (a status below 400)'; } catch { return 'The call answers without an error'; } }
    case 'download': { try { const s = downloadSentence(JSON.parse(r.value || '{}'), { all: true }); return s.charAt(0).toUpperCase() + s.slice(1); } catch { return 'A file is downloaded'; } }
    case 'set-offline': return String(r.value ?? 'on').trim().toLowerCase() === 'off' ? 'The browser has its network again' : 'The browser has no network from here on';
    case 'assert-browser': case 'assert-any': return stepSentence(r).replace(/^Check that /, '').replace(/^./, c => c.toUpperCase());
    case 'browser': case 'element': return t === 'browser' && /"do":\s*"reopen"/.test(String(r.value || '')) ? 'The browser closes and opens again' : 'The step could be done';
    case 'assert-element-visible': return plainStep(r).replace(/^Check that /, '').replace(/^./, c => c.toUpperCase());
    case 'assert-element-not-visible': return plainStep(r).replace(/^Check that /, '').replace(/^./, c => c.toUpperCase());
    case 'assert-accessible': {
      let spec = {};
      try { spec = JSON.parse(r.value || '{}') || {}; } catch { spec = {}; }
      const what = spec.failOn === 'critical' ? 'critical' : spec.failOn === 'all' ? '' : 'critical or serious';
      return `No ${what ? `${what} ` : ''}accessibility problems ${accessibilitySentence(spec).replace(/^of /, 'in ')}`.replace(' in the page', ' on the page');
    }
    case 'assert-element-has': { try { const s = elementHasSentence(JSON.parse(r.value || '{}'), { all: true }); return s.charAt(0).toUpperCase() + s.slice(1); } catch { return 'What is checked is true'; } }
    case 'assert-url-contains': return `The page address contains "${r.value || ''}"`;
    case 'assert-page': { try { const spec = JSON.parse(r.value || '{}'); const s = pageSentence(spec, { the: true }); return s.charAt(0).toUpperCase() + s.slice(1); } catch { return 'The page is as expected'; } }
    case 'assert-page-health': { try { const s = healthSentence(JSON.parse(r.value || '{}'), { all: true }); return s.charAt(0).toUpperCase() + s.slice(1); } catch { return 'The page is healthy'; } }
    case 'assert-compare': { try { const s = compareSentence(JSON.parse(r.value || '{}')); return s.charAt(0).toUpperCase() + s.slice(1); } catch { return 'The values compare as expected'; } }
    case 'assert-looks-same': { try { const s = looksSentence(JSON.parse(r.value || '{}'), r.selector_used ? 'this part' : ''); return s.charAt(0).toUpperCase() + s.slice(1); } catch { return 'It looks the same as last time'; } }
    case 'assert-list': { try { const s = listSentence(JSON.parse(r.value || '{}'), { all: true }); return s.charAt(0).toUpperCase() + s.slice(1); } catch { return 'The list meets its rules'; } }
    case 'remember': { try { const s = rememberSentence(JSON.parse(r.value || '{}')); return `There is a value to remember: ${s}`; } catch { return 'There is a value to remember'; } }
    case 'wait': return r.value ? `Wait ${waitWords(r.value)}` : 'Wait';
    case 'visual-check': return 'It looks like its Figma design';
    case 'spacing-check': return `${spacingSentence(r.visual_check_data).replace(/^Check the space/, 'The space')} is as it was when the check was made`;
    case 'assert-network-request': { const spec = (() => { try { return JSON.parse(r.value || '{}') || {}; } catch { return {}; } })(); const rules = networkRuleWords(spec), w = `${callWords(spec, r.url)}${whichCall(spec)}`; return `${w.charAt(0).toUpperCase()}${w.slice(1)}${rules.length ? `, and: ${rules.join('; ')}` : ''}`; }
    case 'assert-network-not-called': return plainStep(r).replace(/^Check it never happens that /, 'It never happens that ');
    default: return describeStep(r) || (el ? `${stepLabel(t)} the element` : stepLabel(t));
  }
}

// A failed design or spacing check says what it measured when it carries no message.
function checkSummary(r) {
  const vc = r.visual_comparison;
  if (!vc) return null;
  if (r.action_type === 'spacing-check' && Array.isArray(vc.details)) {
    const miss = vc.details.filter((d) => !d.passed);
    // In the words of the test page and the spacing card: "The space across is 399 px, expected 395 px (4 px either way is allowed)".
    const where = { horizontal: 'across', vertical: 'down', top: 'above it', right: 'to its right', bottom: 'below it', left: 'to its left' };
    if (miss.length) return miss.map((d) => `The space ${where[d.direction] || d.direction} ${d.actual != null ? `is ${d.actual} px` : 'could not be measured'}, expected ${d.expected} px (${d.tolerance} px either way is allowed)`).join('; ');
  }
  if (r.action_type === 'visual-check' && Array.isArray(vc.mismatches)) {
    const real = vc.mismatches.filter((m) => !m.ignored);
    if (real.length === 1 && real[0].property === 'element') return 'It was not on the page';
    if (real.length) return `${real.length} propert${real.length === 1 ? 'y differs' : 'ies differ'} from the design: ${real.slice(0, 3).map((m) => String(m.property).replace(/([A-Z])/g, ' $1').toLowerCase()).join(', ')}${vc.matchScore != null ? ` (match ${vc.matchScore}%)` : ''}`;
  }
  return null;
}

/** A step marked "Only if shown" whose element did not appear this time (runner onlyIfShown.js). */
export const NOT_SHOWN_LABEL = 'Not shown, left out';
export function isNotShown(r) {
  return r.status === 'skipped' && (!!r.visual_comparison?.notShown || (!!r.only_if_shown && /^Not shown/i.test(r.error_message || '')));
}

/** A step that is turned off on the test ("Turn this step off" in its menu): the run left it out (the engine's turnedOff.js). Never passed, never failed. */
export const LEFT_OUT_LABEL = 'Left out (turned off)';
export function isLeftOut(r) {
  return r.status === 'skipped' && r.visual_comparison?.kind === 'off';
}

/** `next`: what a person can do about it, when the failure says so (stepErrors.ts). */

/** A step of a block that was left out because the block's condition did not hold this time (runner: "Not run this time: …"). */
export const SKIPPED_LABEL = 'Skipped';
export function isSkippedByCondition(r) {
  return r.status === 'skipped' && /^Not run this time: the condition of its block did not hold/.test(r.error_message || '');
}

/** What happened at the step, in plain words, with the engine's raw message when it said one. */
export function stepOutcome(r, about = null) {
  // The step after which the page did not move on (the run's first cause, runVerdict `lookAt`): it was done,
  // and it is no green "As expected" (the third review of 2026-12-07, B1).
  if (about?.didNotMoveOn && r.status === 'passed') return { tone: 'warning', summary: DID_NOT_MOVE_ON, detail: null, next: 'Look at the screenshot: the site may have shown an error. The steps after this one ran on the wrong page.' };
  const h = humanizeStepError(r.error_message || r.visual_comparison?.errorMessage, r);
  // A check of what the page sent or received: the run kept which rule did not hold, by name.
  const miss = r.status === 'failed' && r.visual_comparison?.kind === 'network' && Array.isArray(r.visual_comparison.candidates)
    ? r.visual_comparison.candidates[0]?.checkResults?.find((c) => c && !c.passed) : null;
  if (miss && h) return { tone: 'danger', summary: h.summary.replace(/, but not as expected[\s\S]*$/, `, but not as expected${missWords(miss)}`), detail: h.detail };
  if (r.status === 'failed') {
    // A failed check says what to do next too (review 2026-12-06, B3/B4): the page is wrong, or the check is.
    const next = h?.next || (isCheckStep(r) ? CHECK_FAILED_NEXT : undefined);
    return { tone: 'danger', summary: h?.summary || checkSummary(r) || 'The step failed', detail: h && h.detail !== h.summary ? h.detail : null, ...(next ? { next } : {}) };
  }
  if (r.status === 'warned') return { tone: 'warning', summary: h?.summary || 'Something was not as expected, but it only warns: the step still passed', detail: h && h.detail !== h.summary ? h.detail : null };
  if (isLeftOut(r)) return { tone: 'neutral', summary: LEFT_OUT_LABEL, detail: `Step ${r.sequence} is turned off on the test, so the run left it out: nothing of it was done or checked. To run it again, open the step’s menu on the test’s page and untick “Turn this step off”.` };
  if (isNotShown(r)) return { tone: 'neutral', summary: NOT_SHOWN_LABEL, detail: 'This step runs only if what it is about is shown, and it was not shown this time. The run went on without it.' };
  if (isSkippedByCondition(r)) return { tone: 'neutral', summary: `${SKIPPED_LABEL}: the condition of its block did not hold this time`, detail: 'This step is inside a block that runs only when its condition holds. It did not hold in this run, so the step was left out. The run went on without it.' };
  if (r.status === 'skipped') return { tone: 'neutral', summary: h?.summary || 'Not checked in the browser that ran it', detail: h && h.detail !== h.summary ? h.detail : null };
  // The browser closed and opened again: what went and what stayed, which is what the next step is about.
  const again = r.visual_comparison?.kind === 'browser' && r.visual_comparison.do === 'reopen' ? r.visual_comparison : null;
  if (again) {
    const n = (k) => `${k} ${k === 1 ? 'cookie' : 'cookies'}`;
    const { gone = 0, stayed = 0 } = again;
    return { tone: 'success', summary: !gone && !stayed ? 'Closed and opened again. The site had set no cookies.' : `Closed and opened again. ${gone ? `${n(gone)} meant to last only until then ${gone === 1 ? 'is' : 'are'} gone` : 'No cookie was lost'}, ${stayed ? `${n(stayed)} with an end date stayed` : 'and none stayed'}.`, detail: null };
  }
  // A size that held: what was measured, so that a person sees how close it was.
  const sizes = r.visual_comparison?.kind === 'element' && Array.isArray(r.visual_comparison.results) ? r.visual_comparison.results.filter((x) => x?.passed && x.rule?.kind === 'size' && x.actual) : [];
  if (r.status === 'passed' && sizes.length) return { tone: 'success', summary: `As expected: ${sizes.map((x) => (sizes.length > 1 ? `${x.words}, ${x.actual}` : x.actual)).join('; ')}`, detail: null };
  return { tone: 'success', summary: 'As expected', detail: null };
}

/** Where each step starts and how long it took, against the sum of the steps' own times. */
export function stepTimes(results) {
  let at = 0;
  const rows = results.map(r => { const ms = Math.max(0, r.execution_time_ms || 0); const row = { start: at, ms }; at += ms; return row; });
  return { rows, total: Math.max(at, 1) };
}

/** The step the page opens on: the first failure, else the first warning, else the last step. */
export function initialStep(results) {
  if (results.length === 0) return null;
  // A known fault that passed (the run is red to say so) is what the run is about, before a warning.
  return (results.find(r => r.status === 'failed') || passedFault(results) || results.find(r => r.status === 'warned') || results[results.length - 1]).sequence;
}

const TRIGGER = {
  dashboard: 'From the dashboard', schedule: 'On a schedule', ci: 'From CI', cli: 'From the command line',
  extension: 'From the recorder', desktop: 'From the desktop app', mcp: 'From an AI assistant', api: 'From the API',
  dataset: 'From a dataset', batch: 'In a batch', agent: 'By the AI agent', manual: 'Started by hand',
};
export function triggeredByLabel(v) {
  if (!v) return null;
  return TRIGGER[v] || `From ${v.replace(/[_-]/g, ' ')}`;
}
/** "Started by" of a run's header and report: the person's name when a person asked for it, else "Schedule", "CI", "Batch" (lib/startedBy.ts). */
export const startedByLabel = startedByWords;

// A step that only looks or waits moves no page: the step to look at is the last one before it that did something.
const ONLY_LOOKS = /^assert-|^(visual-check|spacing-check|remember|wait|wait-for-url|condition|block-start|block-end|email|db-query|download)$/;
/**
 * The first failed step ran on another page than the one it was recorded on (a wrong password: the
 * sign-in did not go through, and the next step looked for the shop on the sign-in page). The cause is
 * the last step before it that did something: the one whose screenshot shows what the site said.
 * → that step, or null when the failed step was on its own page.
 */
export function stepBeforeWrongPage(results, failed) {
  if (!failed || !onAnotherPage(failed)) return null;
  const before = results.filter(r => r.sequence < failed.sequence && r.status !== 'skipped' && r.status !== 'failed' && !ONLY_LOOKS.test(String(r.action_type || '')));
  return before.length ? before.reduce((a, b) => (b.sequence > a.sequence ? b : a)) : null;
}
/** The headline of such a run names the cause first: "The page did not move on after step 4 (Click “Login”)" (lib/failureNote.ts). */
export const wrongPageTitle = (before, signIn = false) => wrongPageHeadline(before.sequence, plainStep(before), signIn);

/** `what`: the step the verdict is about, as a plain sentence ("Check that “Welcome back” is shown"). */

/** How long a step took, as a person says it: "0.3 s", "12 s", "1 min 5 s". */
export function stepSeconds(ms) {
  if (ms == null || Number.isNaN(ms)) return '';
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
  const m = Math.floor(ms / 60_000), s = Math.round((ms % 60_000) / 1000);
  return s ? `${m} min ${s} s` : `${m} min`;
}

/** What this run used in place of the recorded items (another hotel than when it was recorded): how many steps, and which. */
export function otherItems(results) {
  const took = [];
  for (const r of results || []) {
    let log = r.locator_log;
    if (typeof log === 'string') { try { log = JSON.parse(log); } catch { log = null; } }
    const k = r.status === 'passed' && log ? log.byKind : null;
    if (k && !(k.recorded && k.recorded === k.found)) took.push(k.found ? String(k.found) : '');
  }
  return { steps: took.length, names: [...new Set(took.filter(Boolean))] };
}
function otherItemsNote(results) {
  const { steps, names } = otherItems(results);
  if (!steps) return '';
  const named = names.slice(0, 2).map(n => `“${n.length > 60 ? `${n.slice(0, 59)}…` : n}”`).join(' and ');
  return ` ${steps} step${steps === 1 ? '' : 's'} used another item than the recorded one${named ? `: ${named}${names.length > 2 ? ' and more' : ''}` : ''}.`;
}

// A queued run or batch that only a computer may take, with none there (`waiting_for_computer` of the API:
// 'localhost' | 'private-address' | 'computer'). Said as the test page says it before a run (runRoute.ts).
export const COMPUTER_WAIT_TITLE = 'Waiting for your computer';
export function computerWaitWords(why, many = false) {
  const these = many ? 'Tests here open' : 'This test opens';
  if (why === 'localhost') return `${these} a site on your own computer (localhost), so only that computer can run ${many ? 'them' : 'it'}. Open the Replayable app there.`;
  if (why === 'private-address') return `${these} a site on your own network, which the cloud cannot reach. Open the Replayable app on a computer in that network.`;
  return 'No computer of yours is connected. Open the Replayable app on your computer.';
}

export function runVerdict(o) {
  const { status, results, expectedSteps, failureReason } = o;
  const total = expectedSteps ?? results.length;
  // A person ended it (backend services/stopService.js): neither passed nor failed. What it had done stays, a failure in it too.
  if (o.stopped) {
    const red = firstRealFailure(results);
    // Nobody did: the person's own browser went away (stopService.js BROWSER_GONE).
    if (!o.stopped.by && /^The browser was closed, or lost its connection/.test(failureReason || '')) {
      return { tone: 'warning', title: 'Stopped', reason: `${failureReason} ${results.length ? `The last step it reported was ${results.length}${total ? ` of ${total}` : ''}.` : 'It had not reported a step yet.'}${red ? ` Step ${red.sequence} had failed before that.` : ''} Run it again.`, step: null };
    }
    const by = o.stopped.by ? `${o.stopped.by} stopped it` : 'It was stopped';
    return { tone: 'warning', title: 'Stopped', reason: `${by} ${results.length ? `after step ${results.length}${total ? ` of ${total}` : ''}` : 'before its first step'}.${red ? ` Step ${red.sequence} had failed before that.` : ''}`, step: null };
  }
  if (status === 'skipped') return { tone: 'warning', title: 'Did not run', reason: failureReason, step: null };
  if (status === 'queued') return o.waitingFor
    ? { tone: 'warning', title: COMPUTER_WAIT_TITLE, reason: computerWaitWords(o.waitingFor), step: null }
    : { tone: 'info', title: 'Waiting to start', reason: 'The run is queued for the next free browser.', step: null };
  if (status === 'running') return { tone: 'info', title: results.length ? `Running step ${Math.min(results.length + 1, total || results.length + 1)}${total ? ` of ${total}` : ''}` : 'Starting the browser', reason: null, step: null };
  // A known fault on a step: amber while the fault is there, red on the day the step passes.
  const fault = knownFaultVerdict({ status, results, failureReason, knownFault: o.knownFault, said: (r) => stepOutcome(r).summary });
  if (fault) return fault;
  // The step the run failed at: the first that failed without a known fault.
  const failed = firstRealFailure(results);
  if (status === 'failed' || failed) {
    if (failed) {
      // On another page than recorded: the headline points at the step before it, where the cause is.
      const before = stepBeforeWrongPage(results, failed);
      if (before) {
        // One first cause: the headline names it, the line under it says how much failed after it, and what to do follows.
        const signIn = typedSavedPassword(results, before.sequence);
        return { tone: 'danger', title: wrongPageTitle(before, signIn), reason: wrongPageAdvice(before.sequence, signIn), step: failed.sequence, what: plainStep(failed), found: stepOutcome(failed).summary, lookAt: before.sequence, signIn, note: afterWrongPageNote(results, before.sequence, expectedSteps) };
      }
      // What the design checks found is said here too: a run that failed elsewhere still read the designs.
      const diffs = results.reduce((n, r) => n + (r.status === 'warned' && r.action_type === 'visual-check' && r.visual_comparison?.kind === 'design' && r.visual_comparison.verdict === 'different' ? Number(r.visual_comparison.differences) || 0 : 0), 0);
      const also = diffs ? ` Apart from that, ${diffs} difference${diffs === 1 ? '' : 's'} from the Figma designs ${diffs === 1 ? 'was' : 'were'} found: see the design report.` : '';
      const why = String(stepOutcome(failed).summary || '');
      return { tone: 'danger', title: `Failed at step ${failed.sequence}`, reason: also ? `${why.replace(/[.\s]+$/, '')}.${also}` : why, step: failed.sequence, what: plainStep(failed), note: failureNote(results, expectedSteps) };
    }
    if (results.length === 0 && failureReason) return { tone: 'danger', title: 'Did not start', reason: failureReason, step: null };
    const missing = expectedSteps != null ? Math.max(0, expectedSteps - results.length) : 0;
    if (missing > 0) return { tone: 'danger', title: `Stopped after step ${results.length} of ${expectedSteps}`, reason: failureReason && !/steps? reported a result/.test(failureReason) ? failureReason : 'The worker stopped or lost its connection before every step reported. Run it again.', step: null };
    return { tone: 'danger', title: 'Did not finish normally', reason: failureReason, step: null };
  }
  const warned = results.filter(r => r.status === 'warned').length;
  const notShown = results.filter(isNotShown).length;
  const leftOut = results.filter(isLeftOut).length;
  const skipped = results.filter(r => r.status === 'skipped').length - notShown - leftOut;
  // A design check reports, it does not judge the page: its differences from Figma are said
  // as that, apart from the other warnings.
  const design = results.filter(r => r.status === 'warned' && r.action_type === 'visual-check' && r.visual_comparison?.kind === 'design');
  const designDiffs = design.reduce((n, r) => n + (r.visual_comparison.verdict === 'different' ? Number(r.visual_comparison.differences) || 0 : 0), 0);
  const unread = design.filter(r => r.visual_comparison.verdict === 'not-compared');
  const designUnread = unread.length;
  // Why, when every unread design has the same reason (no token on the project, the window that
  // could not be made a phone's width): the headline is where a person looks first.
  const whys = [...new Set(unread.map(r => String(r.visual_comparison.notCompared?.message || '').trim().split(/\.\s/)[0].replace(/[.\s]+$/, '')))];
  const unreadWhy = whys.length === 1 && whys[0] ? whys[0].charAt(0).toLowerCase() + whys[0].slice(1) : '';
  const otherWarned = warned - design.length;
  const extra = [otherWarned ? `${otherWarned} with a warning` : '', skipped ? `${skipped} not checked` : '', notShown ? `${notShown} not shown, skipped` : ''].filter(Boolean).join(', ');
  const designNote = [designDiffs ? ` ${designDiffs} difference${designDiffs === 1 ? '' : 's'} from the Figma design${design.length === 1 ? '' : 's'} ${designDiffs === 1 ? 'was' : 'were'} found: see the design report.` : '', designUnread ? ` ${designUnread} design${designUnread === 1 ? '' : 's'} ${designUnread === 1 ? 'was' : 'were'} not compared${unreadWhy ? `: ${unreadWhy}` : ' (the reason is on each one)'}.` : ''].join('');
  // A step that is turned off was not run: it is not counted among the steps that passed, and said in its own sentence.
  const ran = results.length - leftOut;
  const off = leftOut ? ` ${leftOut} step${leftOut === 1 ? ' is' : 's are'} turned off and ${leftOut === 1 ? 'was' : 'were'} left out.` : '';
  // A test from code that has no check left: nothing was verified, so nothing has passed.
  if (o.noChecks) return { tone: 'warning', title: 'Nothing checked', reason: `All ${results.length} step${results.length === 1 ? '' : 's'} could be done${extra ? ` (${extra})` : ''}, but nothing was checked: the run could not have failed on a wrong page. Add a check on the test's page or in the recorder.`, step: null };
  const others = otherItemsNote(results);
  const title = !warned ? (others ? 'Passed, with another item' : 'Passed') : otherWarned || !design.length ? 'Passed with warnings' : designDiffs ? 'Passed, with design differences' : 'Passed, designs not compared';
  return { tone: warned ? 'warning' : 'success', title, reason: `All ${ran} step${ran === 1 ? '' : 's'}${leftOut ? ' that ran' : ''} passed${extra ? ` (${extra})` : ''}.${others}${designNote}${off}`, step: null };
}

/**
 * A failed run in ONE sentence, for every place that has a line for it (the batch page's row, Home, the
 * runs list, the report, a results file, a message): the first cause as the run page's headline says it.
 *   "Sign-in did not work: the page did not move on after step 4 (Click “Login”). Check the saved password under “Recorded secrets”."
 *   "Failed at step 10, Check that the badge of “Cart” says “3”: It should say “3”. It says “2”."
 * null for a run that did not fail.
 */
export function failureLine(o) {
  const v = runVerdict(o);
  if (v.tone !== 'danger') return null;
  const end = (t) => String(t || '').trim().replace(/[.\s]+$/, '');
  if (v.lookAt != null) return `${end(v.title)}. ${v.signIn ? SAVED_PASSWORD_NEXT : `Look at the screenshot of step ${v.lookAt}.`}`;
  if (v.step != null && v.what) return `${end(v.title)}, ${end(v.what)}${v.reason ? `: ${end(v.reason)}.` : '.'}`;
  // "Failed: a known issue no longer happens (step 10 passed): If “BUG-77” is fixed, remove the known issue from step 10 (its menu)."
  const reason = /\(step \d+ passed\)$/.test(end(v.title)) ? String(v.reason || '').replace(/^Step \d+ passed\.\s*/, '') : v.reason;
  return reason ? `${end(v.title)}: ${end(reason)}.` : `${end(v.title)}.`;
}
/** The step after which the page did not move on in this run (its number), or null: the run page marks that step's row. */
export function didNotMoveOnStep(results) {
  const failed = firstRealFailure(results || []);
  return stepBeforeWrongPage(results || [], failed)?.sequence ?? null;
}
