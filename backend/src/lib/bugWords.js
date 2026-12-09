// A bug in words, made by Replayable itself from a failed run: nobody reads it before it goes, so
// it holds only what is safe to share (lib/shareable.js): what each step does and to which element,
// never what was typed or chosen, never what the site answered; why it failed in our own sentences.
import crypto from 'crypto';
import { shareable, shareableAddress, shareableError, shareableStep } from './shareable.js';
import { isIssueKey } from './jira.js';

const MOST_STEPS = 60;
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
  const title = `${name}: ${shareableStep(failed)}`.slice(0, 250);
  const page = shareableAddress(failed.page_url);
  return {
    title,
    text: [
      'Made by Replayable from a failed run.',
      '', `Test: ${name}${caseKey ? ` (${caseKey})` : ''}`, ...(storyKeys.length ? [`Story: ${storyKeys.join(', ')}`] : []),
      '', 'Steps', ...(left > 0 ? [`(${left} ${left === 1 ? 'step' : 'steps'} before these are in the run)`] : []), ...shown.map(r => `${r.sequence}. ${shareableStep(r)}`),
      // (The words only: `causeOf` keeps hashing shareableError as it is, so bugs already made are still found.)
      '', 'What happened', (shareableError(failed) || 'It was not as the step expects. The run says what there was.').replace(/^The element was not found$/, 'It was not on the page'), ...(page ? ['', `Page: ${page}`] : []),
      '', `Environment: ${where || 'None (the addresses as recorded)'}`, `Browser: ${browser}${device ? `, ${device}` : ''}`, ...(withRow ? ['Data row: one of the test\'s data (named in the run)'] : []), `Run: ${runUrl}`,
    ].join('\n'),
  };
}
