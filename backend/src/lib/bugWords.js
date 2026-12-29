// A bug in words, made by Replayable itself from a failed run: nobody reads it before it goes, so
// it holds only what is safe to share (lib/shareable.js): what each step does and to which element,
// never what was typed or chosen, never what the site answered; why it failed in our own sentences.
import crypto from 'crypto';
import { closedWords, isClosed, shareable, shareableAddress, shareableError, shareableStep } from './shareable.js';
import { targetName } from './runPage/stepWords.js';
import { isIssueKey } from './jira.js';

const MOST_STEPS = 60;
// The words an element has on the page ("Add to basket"), for a person who reads the bug: a selector says
// nothing to them. Never what was typed. '' when nothing but a selector is known.
const ELEMENT_STEPS = new Set(['click', 'dblclick', 'rightclick', 'hover', 'fill', 'select', 'check', 'press', 'element', 'scroll', 'drag', 'drag-offset', 'assert-element-visible', 'assert-element-not-visible']);
function elementWords(r) {
  let d = r.visual_check_data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } }
  const chain = (Array.isArray(r.locators) ? r.locators : [r.locator_value_1]).filter(v => typeof v === 'string' && v);
  const named = [typeof d?.label === 'string' ? d.label : '', targetName(chain) || ''].map(s => s.replace(/\s+/g, ' ').trim());
  // Words, not a selector or a value the run fills in.
  return shareable(named.find(s => /\p{L}/u.test(s) && !/^[#./[(]|^\w+[#.[]|\{\{|\/\/|normalize-space/.test(s)) || '', 80);
}
/** A step as the bug says it: `shareableStep`, with the element by its words where it has any. */
export function bugStep(r) {
  const words = ELEMENT_STEPS.has(r?.action_type) ? elementWords(r) : '';
  // (A text could be named by a mark drawn beside it, "“✓”", before recorder 1.0.58.)
  return words ? `${shareableStep({ action_type: r.action_type })} “${words}”` : shareableStep(r).replace(/ “[^\p{L}\p{N}”]+”$/u, ' a text on the page');
}
// What went wrong at a step of which only its kind may be said.
const WENT_WRONG = {
  'db-query': 'what the database holds is not what the test expects', 'api-call': 'the answer of the API was not what the test expects', email: 'the expected email did not arrive or was different',
  'assert-network-request': 'what the page sent or received was not as expected', 'assert-network-not-called': 'the page asked the server for something it should not', 'assert-page-health': 'the page had problems',
  'assert-compare': 'the compared values were not as expected', 'assert-any': 'none of the expected things was so', 'assert-cookie': 'a cookie was not as expected', 'assert-storage': 'a stored value was not as expected', 'assert-browser': 'what the browser holds was not as expected',
};
const upper = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
/** The title's second half: "step 2 failed, Click “Add to basket” (it was not on the page)". */
function whatFailed(r) {
  if (isClosed(r.action_type)) return `step ${r.sequence} failed, ${WENT_WRONG[r.action_type] || `${lower(closedWords(r.action_type))}`}`;
  const why = onThePage(shareableError(r));
  return `step ${r.sequence} failed, ${bugStep(r)}${why && !why.includes('. ') ? ` (${lower(why)})` : ''}`;
}
const onThePage = (why) => why.replace(/^The element was not found$/, 'It was not on the page');
/**
 * What a failure looks like apart from the test it is in: the step, why, and the page. Two tests failing
 * alike are most often one cause (the site down, a sign-in broken). → a short hash, or null
 */
export function causeOf(results) {
  const failed = results.find(r => r.status === 'failed');
  if (!failed) return null;
  // A step that names nothing of its own (a page check, a design check, an address check…) says too
  // little to be sure two tests failed alike.
  const step = shareableStep(failed);
  if (step === shareableStep({ action_type: failed.action_type })) return null;
  let page = ''; try { const u = new URL(String(failed.page_url || failed.url || '')); page = `${u.host}${u.pathname}`; } catch { /* none */ }
  if (!page) return null;
  return crypto.createHash('sha256').update(`${step}|${shareableError(failed)}|${page}`).digest('hex').slice(0, 24);
}
/**
 * test: its title; results: [{ sequence, status, action_type, value, url, locator_value_1, shown,
 * error_message, page_url }] in order; the failed one is the first that failed.
 * → { title, text } or null when no step failed
 */
export function bugTextOf({ test, testCase = null, stories = [], results, environment = null, browser = 'Chromium', device = null, withRow = false, runUrl }) {
  const failed = results.find(r => r.status === 'failed');
  if (!failed) return null;
  const before = results.filter(r => r.sequence <= failed.sequence && r.status !== 'skipped'), shown = before.slice(-MOST_STEPS), left = before.length - shown.length;
  const name = String(test || 'A test').replace(/[\p{Cc}\p{Cf}]+/gu, ' ').trim().slice(0, 120);
  // Of what the team typed beside the test, only keys of Jira's own form: anything else is no use there.
  const keys = (list) => [...new Set(list.filter(k => typeof k === 'string').map(k => k.trim().toUpperCase()).filter(isIssueKey))].slice(0, 10);
  const caseKey = keys([testCase ?? ''])[0] ?? (typeof testCase === 'string' && /^[A-Za-z][A-Za-z0-9_]*-T\d{1,9}$/.test(testCase.trim()) ? testCase.trim().toUpperCase() : null);
  const storyKeys = keys(stories), where = shareable(environment || '', 60);
  const title = `${name}: ${whatFailed(failed)}`.slice(0, 250);
  const page = shareableAddress(failed.page_url);
  return {
    title,
    text: [
      'Made by Replayable from a failed run.',
      '', `Test: ${name}${caseKey ? ` (${caseKey})` : ''}`, ...(storyKeys.length ? [`Story: ${storyKeys.join(', ')}`] : []),
      '', 'Steps', ...(left > 0 ? [`(${left} ${left === 1 ? 'step' : 'steps'} before these are in the run)`] : []), ...shown.map(r => `${r.sequence}. ${bugStep(r)}`),
      // (The words only: `causeOf` keeps hashing shareableError as it is, so bugs already made are still found.)
      '', 'What happened', isClosed(failed.action_type) && WENT_WRONG[failed.action_type] ? `${upper(WENT_WRONG[failed.action_type])}. The run says what there was.` : onThePage(shareableError(failed) || 'It was not as the step expects. The run says what there was.'), ...(page ? ['', `Page: ${page}`] : []),
      '', `Environment: ${where || 'None (the addresses as recorded)'}`, `Browser: ${browser}${device ? `, ${device}` : ''}`, ...(withRow ? ['Data row: one of the test\'s data (named in the run)'] : []), `Run: ${runUrl}`,
    ].join('\n'),
  };
}
