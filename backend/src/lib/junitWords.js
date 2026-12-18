// A failed step in a results file (JUnit): its name, what was expected and what happened, in the
// sentences the run page shows. The sentences are the run page's OWN (the third review of 2026-12-07,
// B2: the file said "Step 14, Click //*[self::button or …" and "Expected: The step can be done" where
// the run page said "Click “Proceed to payment”" and "The button or link “Proceed to payment” was not
// on the page (waited 15 s)"): lib/runPage/ holds whole-file copies of the dashboard's word files
// (scripts/sync-run-page-words.mjs), so there is one wording, not two.
//
// What this file adds is only what may LEAVE in a file that is sent as it is, read by nobody first
// (the rules of lib/shareable.js):
//   - what the TEST says (the words it looks for, the address it opens, the name it gives a thing) is
//     said, cleaned by `shareable`;
//   - what was TYPED or CHOSEN is not said: "Type “…” into “First Name”";
//   - what a check FOUND is said only for a check of what the page shows to everybody (`mayTell`:
//     never a step with a {{variable}}, a field's value, a cookie, an API, a database, a mailbox),
//     and only from a sentence made for people;
//   - that something was not on the page is said by the name the test gives it;
//   - of the kinds that hold something private (`isClosed`) nothing but their name is said.
// Pure: no database.

import { isClosed, closedWords, mayTell, shareable, shareableError, shareableStep } from './shareable.js';
import { isCheckStep } from './runCounts.js';
import { plainStep, plainTarget } from './runPage/stepLabels.js';
import { stepExpectation, stepOutcome, runVerdict } from './runPage/runTrace.js';
import { wrongPageHeadline, SAVED_PASSWORD_NEXT } from './runPage/failureNote.js';

// A value the run filled in is not the test's own words.
const filledIn = (r) => /\{\{/.test(String(r?.value ?? ''));
const own = (v) => (/\{\{/.test(String(v ?? '')) ? '' : String(v ?? ''));
const capital = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
// The run page's words are made from the step as the test holds it: never from what the engine used to find it.
const asRecorded = (r) => ({ ...r, selector_used: null });
const safely = (fn, otherwise = '') => { try { return fn(); } catch { return otherwise; } };

// Kinds that type or choose something: the sentence keeps the field's name and loses the value.
const TYPES = new Set(['fill', 'select', 'press', 'element']);
const QUOTED = /“[^”]*”/;
function withoutTyped(r, words) {
  const typed = String(r.value ?? '');
  // A key is no secret ("Press Enter").
  if (r.action_type === 'press') return /^[A-Za-z0-9+ ]{1,24}$/.test(typed) ? words : '';
  if (r.action_type === 'element') return words.replace(/“[^”]*”/g, '“…”');
  // "Type the saved password into “password”" names only the field…
  // …and "Type a password into “password”": the sentence already hides what was typed.
  const out = typed && words.includes(`“${typed}”`) ? words.replace(`“${typed}”`, '“…”') : /^Type (?:the|a) (?:saved )?[a-z ]{1,30} into /.test(words) ? words : words.replace(QUOTED, '“…”');
  // Whatever the sentence looks like, what was typed is not in it.
  return typed.trim() && out.includes(typed.trim()) ? '' : out;
}
// A rule about an attribute may be said when the recorder gave it words of its own ("shows 3 of 5 stars"), kept for exactly this rule.
const sig = (x) => [x.kind, x.name, x.op, x.value, x.present].map(v => (v == null ? '' : String(v))).join('|');
const PUBLIC = new Set(['text', 'count', 'state', 'class', 'style', 'size']);
function saysItself(r) {
  const spec = safely(() => (typeof r.value === 'string' ? JSON.parse(r.value) : r.value), null);
  const rules = Array.isArray(spec?.rules) ? spec.rules : [];
  return rules.length > 0 && rules.every(x => x && typeof x === 'object' && (PUBLIC.has(x.kind) || (typeof x.says === 'string' && x.says.trim() !== '' && x.saysFor === sig(x))));
}

// A step named without what it holds (lib/shareable.js shareableStep), and never by a line of code: a thing the
// test finds by its place in the page ("//*[self::button or …") is named by the words on it, as the run page does.
function nameOnly(r) {
  const how = String(r?.locator_value_1 || r?.shown || '');
  if (!/^[/(]/.test(how.trim())) return shareableStep(r);
  const name = safely(() => plainTarget(asRecorded(r)), null);
  return shareableStep({ ...r, locator_value_1: name ? `“${name}”` : '', shown: '' });
}

// ── The step's name ──────────────────────────────────────────────────────────
/** A step's name as the run page says it, without what was typed or chosen. */
export function junitStepName(r) {
  const type = String(r?.action_type || '');
  if (isClosed(type)) return closedWords(type);
  // A step with a {{variable}}, and a check of what a field holds: named without what it holds, as before.
  if (filledIn(r)) {
    // "Type the saved password into “password”": our own words and the field's name; the variable is not named.
    const saved = type === 'fill' ? safely(() => plainStep(asRecorded(r))) : '';
    return /^Type (?:the|a) saved /.test(saved) && !/\{\{/.test(saved) ? shareable(saved, 200) : nameOnly(r);
  }
  if (type === 'assert-element-has' && !mayTell(r) && !saysItself(r)) return nameOnly(r);
  if (type === 'navigate') {
    // "Go to www.saucedemo.com": the run page leaves the scheme and a lone last slash out.
    const address = shareable(own(/^[a-z][a-z0-9+.-]*:\/\//i.test(String(r.value ?? '')) ? r.value : r.url), 140).replace(/^https?:\/\//i, '').replace(/^([^/\s]+)\/(?=$| )/, '$1');
    return address ? `Go to ${address}` : 'Go to a page';
  }
  const words = safely(() => plainStep(asRecorded(r)));
  const said = shareable(TYPES.has(type) ? withoutTyped(r, words) : words, 200);
  return said && said !== '…' ? said : nameOnly(r);
}

// ── What was expected ────────────────────────────────────────────────────────
/**
 * What a CHECK expected, in the run page's sentence ("The badge of “Cart” says “3”"). '' for an action:
 * what it expected is its own name ("Click “Login”"), and the file says each thing once. A check that
 * may not say what it holds says only that it is a check.
 */
export function junitExpected(r) {
  if (!isCheckStep(r)) return '';
  if (isClosed(String(r?.action_type || '')) || !mayTell(r)) return 'What this step checks is true';
  const said = shareable(safely(() => stepExpectation(asRecorded(r))), 300);
  return said && said !== '…' ? said : 'What this step checks is true';
}

// ── What happened ────────────────────────────────────────────────────────────
// Kinds whose failure the engine writes as a sentence for people about what a public check found.
const TELLS = new Set(['assert-element-has', 'assert-list', 'assert-page', 'assert-looks-same', 'assert-accessible', 'assert-text-visible', 'assert-text-not-visible', 'assert-url-contains', 'assert-element-visible', 'assert-element-not-visible', 'spacing-check', 'visual-check']);
const NOT_THERE = / was not on the page(?: \(waited \d+ s\))?$/;
const RAW = /^\w+\.\w+: |Timeout \d+ ?ms|Call log|<[A-Za-z/!?]/;
export function junitHappened(r) {
  const type = String(r?.action_type || ''), message = String(r?.error_message ?? '').slice(0, 1200), first = message.split(/\r?\n/)[0];
  if (isClosed(type)) return shareableError(r);
  // The page's own doing ("Fail a step when the page…") and a missing variable are said in our words, whatever the step.
  const ours = shareableError(r).replace(/^The element was not found$/, 'It was not on the page');
  if (/^(?:The site showed an error page|The page’s scripts had|The page asked a question|A variable it uses|The page could not be opened|It did not end)/.test(ours)) return ours;
  // The run page's sentence for this step.
  const told = safely(() => stepOutcome({ ...asRecorded(r), status: 'failed' }).summary);
  if (!told || told === 'The step failed') return ours;
  // Not on the page: said by the name the test gives the thing ("The button or link “Proceed to payment” was not on the page (waited 15 s)").
  if (NOT_THERE.test(told) && !filledIn(r)) { const said = shareable(told, 300); if (said && said !== '…') return said; }
  if (filledIn(r)) return ours;
  // A check of what the page shows to everybody: what it found, in the run page's sentence. Never an engine's raw error.
  // (Of an address check: that the address does not hold the words, not the address the page was on.)
  if (TELLS.has(type) && mayTell(r) && !RAW.test(first)) { const said = shareable(type === 'assert-url-contains' ? told.replace(/: it is [\s\S]*$/, '') : told, 300); if (said && said !== '…') return capital(said); }
  // An action: one of our own sentences that say nothing of the page ("It is on the page, but greyed out for 10 s, so it could not be clicked").
  if (!isCheckStep(r) && /^(?:It is on the page, but |It is part of the page, but |The field is there, but |The page did not finish loading in time$|The site address could not be resolved$|The site refused the connection$)/.test(told)) return told;
  return ours;
}

/** One failed step as the file says it: { step, text, expected, error }. */
export const junitProblem = (r) => ({ step: r.sequence, text: junitStepName(r), expected: junitExpected(r), error: junitHappened(r) });

// ── The run's first cause ────────────────────────────────────────────────────
/**
 * The one line most tools show, and the line under it, as the run page's headline says them (B1): when the
 * page did not move on after an earlier step, THAT is the first cause, in every file and on every screen:
 *   headline "Sign-in did not work: the page did not move on after step 4 (Click “Login”). Check the saved password under “Recorded secrets”."
 *   note     "16 of 20 steps failed after it: they ran on the wrong page."
 * Otherwise `headline` is null (the file names the first failed step itself) and `note` says how much failed
 * ("1 of 21 steps failed. The run went on without it, so the steps after it may have passed on the wrong page.").
 * run: { status, expected_steps, failure_reason }; results: every step of the run, as the run page reads them.
 */
export function junitCause(run, results) {
  const v = safely(() => runVerdict({ status: run?.status, results: results || [], expectedSteps: run?.expected_steps ?? null, failureReason: run?.failure_reason ?? null }), null);
  if (!v || v.tone !== 'danger' || v.step == null) return { headline: null, note: null };
  const before = v.lookAt != null ? (results || []).find(r => r.sequence === v.lookAt) : null;
  if (!before) return { headline: null, note: v.note || null };
  return { headline: `${wrongPageHeadline(before.sequence, junitStepName(before), !!v.signIn)}. ${v.signIn ? SAVED_PASSWORD_NEXT : `Look at the screenshot of step ${before.sequence}.`}`, headlineStep: before.sequence, note: v.note || null };
}
