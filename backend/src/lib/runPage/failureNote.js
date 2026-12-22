// COPY of frontend/src/lib/failureNote.js. Do not edit: change the original and run
// `node scripts/sync-run-page-words.mjs`.
// What a failed run's headline adds: how much failed, and what the steps after the first
// failure are worth. A run goes on after a failed step, so "7 passed,
// 1 failed" must not read as a small problem. Pure; imports nothing.
// `known_fault`: the step has a known issue (lib/knownFault.ts): its failure is expected, the run did not fail at it.

// A check only looks: the steps after it ran as they would have. Anything else did something.
const isCheck = (r) => /^assert-|^(visual-check|spacing-check|remember|email|download|db-query)$/.test(String(r.action_type || ''));
// The step did its work and the page went wrong by itself, which the test's "Fail a step when the page…"
// fails a step for (runner engine/pageWentWrong.js; failWhen.ts pageWentWrongOf knows the same beginnings).
const wentWrong = (r) => /^\s*(?:The site showed an error page here \(it answered \d{3}\)|The page's scripts had (?:an error|\d+ errors) that nothing caught|The page asked (?:“|a question))/.test(String(r.error_message ?? ''));
const notTried = (r) => r.visual_comparison?.blocked?.skipped === true || r.visual_comparison?.signInAsked?.skipped === true || (r.visual_comparison?.kind === 'guard' && r.visual_comparison?.skipped === true);
const list = (n) => (n.length === 1 ? String(n[0]) : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`);
const steps = (n) => `${n} ${n === 1 ? 'step' : 'steps'}`;

export function failureNote(results, expectedSteps = null) {
  const sorted = [...results].sort((a, b) => a.sequence - b.sequence);
  // The step the run failed at is the first that failed WITHOUT a known issue, as the headline says it
  // ("Failed at step 19"): a step that failed as its known issue says is told apart, never as where to start
  // (review 2026-12-07: "Failed at step 19 … Start with step 11").
  const isKnown = (r) => typeof r.known_fault?.why === 'string' && r.known_fault.why.trim() !== '';
  const first = sorted.find(r => r.status === 'failed' && !isKnown(r)) || sorted.find(r => r.status === 'failed');
  if (!first) return null;
  const total = Math.max(expectedSteps ?? 0, sorted.length);
  const real = sorted.some(r => r.status === 'failed' && !isKnown(r));
  const failed = sorted.filter(r => r.status === 'failed' && !notTried(r) && !(real && isKnown(r)));
  const expected = real ? sorted.filter(r => r.status === 'failed' && isKnown(r)).map(r => r.sequence) : [];
  const after = sorted.filter(r => r.sequence > first.sequence);
  const skipped = after.filter(notTried).length;
  const missing = Math.max(0, total - sorted.length);
  const count = `${failed.length} of ${steps(total)} failed${failed.length > 1 ? `: ${failed.length <= 6 ? list(failed.map(r => r.sequence)) : `${failed.slice(0, 5).map(r => r.sequence).join(', ')} and ${failed.length - 5} more`}` : ''}.${expected.length ? ` ${expected.length === 1 ? `Step ${expected[0]} failed too, as its known issue says: it is not counted` : `Steps ${list(expected)} failed too, as their known issues say: they are not counted`}.` : ''}`;
  if (skipped) return `${count} The ${skipped === 1 ? 'step' : steps(skipped)} after it ${skipped === 1 ? 'was' : 'were'} not tried.`;
  if (missing && !after.length) return `${count} The run ended there: ${steps(missing)} did not run.`;
  if (!after.length) return `${count} It was the last step.`;
  if (isCheck(first)) return failed.length > 1 ? `${count} Start with step ${first.sequence}.` : `${count} It is a check, so the steps after it ran as usual.`;
  // The first did what it should; the page went wrong by itself: the steps after it ran as usual.
  if (wentWrong(first)) return `${count} Step ${first.sequence} did its work and the page went wrong by itself, so the steps after it ran as usual${failed.length > 1 ? ': each failure is one of its own' : ''}.`;
  // A page opened anew after the first failure: the later ones did not fail because of it.
  const next = failed.find(r => r.sequence > first.sequence);
  if (next && sorted.some(r => r.sequence > first.sequence && r.sequence < next.sequence && r.action_type === 'navigate')) return `${count} A page was opened anew after step ${first.sequence}, so the later steps did not fail because of it: start with step ${first.sequence}.`;
  return failed.length > 1
    ? `${count} Fix step ${first.sequence} first: the others may have failed because of it.`
    : `${count} The run went on without it, so the steps after it may have passed on the wrong page.`;
}

// A run whose first failed step ran on another page than recorded (a wrong password: the sign-in did not go
// through). ONE first cause, said the same on every screen and in every file (the third review of
// 2026-12-07, B1: the headline said step 4, the line under it "Failed at step 5 … Start with step 4",
// and the batch page, Home and the results file named only step 5):
//   headline  "Sign-in did not work: the page did not move on after step 4 (Click “Login”)"
//   under it  "16 of 20 steps failed after it: they ran on the wrong page."
//   what to do "Check the saved password under “Recorded secrets” on the test’s page. …"
//   in a list "Sign-in did not work: the page did not move on after step 4 (Click “Login”). Check the saved password under “Recorded secrets”."
/** "The page did not move on after step 4 (Click “Login”)"; with `signIn`: "Sign-in did not work: the page did not move on after step 4 (Click “Login”)". */
export const wrongPageHeadline = (beforeStep, sentence, signIn = false) => `${signIn ? 'Sign-in did not work: the page' : 'The page'} did not move on after step ${beforeStep} (${sentence})`;
// A step that only looks or waits types nothing and moves no page.
const LOOKS = /^assert-|^(visual-check|spacing-check|remember|wait|wait-for-url|condition|block-start|block-end|email|db-query|download)$/;
/**
 * Was a saved password typed just before that step (a recorded secret, kept as {{PASSWORD}}, or a password
 * field)? "Just before": among the four steps that did something up to it, so a sign-in at the start of a
 * long test is not blamed for a page that did not move on much later.
 */
export function typedSavedPassword(results, upTo) {
  const did = results.filter(r => r.sequence <= upTo && !LOOKS.test(String(r.action_type || ''))).sort((a, b) => a.sequence - b.sequence).slice(-4);
  return did.some(r => r.action_type === 'fill' && (r.input_type === 'password' || /^\{\{\s*\w*(PASSWORD|PASSCODE|SECRET)\w*\s*\}\}$/i.test(String(r.value ?? ''))));
}
/** What to do, in a list or a file: one short sentence. */
export const SAVED_PASSWORD_NEXT = 'Check the saved password under “Recorded secrets”.';
/** What to do, on the run's page: the saved password when one was typed, else that step's screenshot. */
export const wrongPageAdvice = (beforeStep, savedPassword = false) => (savedPassword
  ? `Check the saved password under “Recorded secrets” on the test’s page. The screenshot of step ${beforeStep} shows what the site said.`
  : `Look at the screenshot of step ${beforeStep}: the site may have shown an error.`);
/** The line under such a headline: "16 of 20 steps failed after it: they ran on the wrong page." */
export function afterWrongPageNote(results, beforeStep, expectedSteps = null) {
  const total = Math.max(expectedSteps ?? 0, results.length);
  const isKnown = (r) => typeof r.known_fault?.why === 'string' && r.known_fault.why.trim() !== '';
  const failed = results.filter(r => r.sequence > beforeStep && r.status === 'failed' && !isKnown(r)).length;
  return `${failed} of ${steps(total)} failed after it: ${failed === 1 ? 'it' : 'they'} ran on the wrong page.`;
}
/** What the step after which the page did not move on says of itself: it was done, and it is where to look. */
export const DID_NOT_MOVE_ON = 'Done, but the page did not move on';
