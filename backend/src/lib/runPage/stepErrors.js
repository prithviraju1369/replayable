// COPY of frontend/src/lib/stepErrors.js. Do not edit: change the original and run
// `node scripts/sync-run-page-words.mjs`.
// Engine error messages, as people read them. The runner and the extension report the
// raw reason ("Element not found within 15000ms with any of 5 selectors"); the results
// page shows a one-line cause and keeps the raw text behind a tooltip.
import { requestName, answerWords, callRuleWords, callSubjectWords, targetName, codeWords, capturedName } from './stepWords.js';
/** `next`: what a person can do about it, when there is something to do (said under "What happened"). */

// ── What was not on the page, by name (the usability review of 2026-12-06, B3 / B4) ──
// "Could not find it on the page after 15 s" did not say what "it" is, and for a check of a text it
// read like a missing button. With the step beside the message, the thing is named the way the step
// names it: "The button “Add to cart” was not on the page (waited 15 s)".
/** The step a message is about: what the run's result or the test's step holds (all optional). */

const cut = (t, n = 60) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
const KIND = { fill: 'The field', select: 'The list', check: 'The box', upload: 'The file field', hover: '', press: '', scroll: '', drag: '' };
/** "The button “Add to cart”", "The text “Welcome back”", "The badge “2”"; null when the step names nothing a person could look for. */
export function missingName(step) {
  if (!step) return null;
  const t = String(step.action_type || '');
  const said = String(step.value ?? '').replace(/\s+/g, ' ').trim();
  if (t === 'assert-text-visible' || t === 'assert-text-not-visible') return said ? `The text “${cut(said)}”` : null;
  // A check of something on the page says what it is about in its own words ("badge “2”", "the text “Total”").
  if (said.startsWith('{')) {
    try {
      const target = String((JSON.parse(said))?.target ?? '').replace(/\s+/g, ' ').trim();
      if (target) return /^the /i.test(target) ? `T${cut(target).slice(1)}` : `The ${cut(target)}`;
    } catch { /* not a check with a name of its own */ }
  }
  const name = (targetName([step.locator_value_1, step.locator_value_2, step.locator_value_3, step.locator_value_4, step.locator_value_5, step.locator_value_6, step.locator_value_7].filter(Boolean)) || codeWords(step) || '').replace(/^#/, '');
  // A click is named by the words the person saw on it when it was recorded, as its step is (“Add to cart” in
  // “Sauce Labs Onesie”), before the name its locator gives ("add to cart sauce labs onesie": the third review, B2).
  const seen = capturedName(step);
  if (seen && (t === 'click' || t === 'dblclick' || t === 'rightclick')) return `${step.input_type === 'button' || step.input_type === 'submit' ? 'The button' : 'The button or link'} ${seen}`;
  if (!name) return null;
  if (t === 'click' || t === 'dblclick' || t === 'rightclick') return step.input_type === 'button' || step.input_type === 'submit' ? `The button “${name}”` : `The button or link “${name}”`;
  const kind = KIND[t];
  return kind ? `${kind} “${name}”` : `“${name}”`;
}
/** What to do about something that was not on the page. A check is changed; an action may need recording again. */
export const NOT_THERE_NEXT = 'What to do: look at the screenshot. If the page has changed, press “Change this step”. If the way through the site has changed, record this part again (on the test’s page: the step’s menu, “Record steps after this”).';
/** A check that something is hidden, of something the page does not have at all (a menu's words before it opens). */
export const HIDDEN_NOT_THERE_NEXT = 'What to do: “is on the page but not shown” needs the page to have it. If the page should not have it at all, press “Change this step” and choose “is not on the page at all”.';
/** "Not on the page at all" failed on something hidden. */
export const THERE_BUT_HIDDEN_NEXT = 'What to do: it is in a hidden part of the page, so the screenshot does not show it. If it is enough that nobody can see it, delete this step and add a check that it “is not shown” (for a text: “The page does not say…”).';
/** The text of something hidden was checked: nobody can read it (runner engine/elementFacts.js HIDDEN_TEXT). */
export const HIDDEN_TEXT_NEXT = 'What to do: look at the screenshot. If a click or another step should have opened this part of the page, add it before this one. If the text is meant to be hidden, delete this step and add the check “A text is on the page, shown or hidden…”.';
const onlyHidden = (step) => { try { const rules = JSON.parse(String(step.value)).rules; return rules.length === 1 && rules[0].kind === 'state' && rules[0].name === 'hidden'; } catch { return false; } };
export const TEXT_NOT_THERE_NEXT = 'What to do: look at the screenshot to see what the page said. If the wording has changed, press “Change this step” and write the new words.';
/** A step that accepts only the recorded item, or only its first selector: the setting is why nothing else was tried. */
export const ONLY_THIS_NEXT = 'What to do: look at the screenshot. If another item is fine as well, turn off “Only accept…” in this step’s menu on the test’s page.';
export const FIRST_ONLY_NEXT = 'What to do: this step uses only its selector 1, so nothing else was tried. On the test’s page, turn on “Technical details” and open the step: change selector 1, or untick “Use only selector 1”.';
const waited = (ms) => (ms ? ` (waited ${Math.round(Number(ms) / 1000)} s)` : '');

function pathOf(url) {
  try { const u = new URL(url); return u.pathname + u.search; } catch { return url; }
}

// An element that was FOUND and could not be used: the engine waits for it to be visible,
// enabled, still and not covered, and says which of those did not hold. The runner's words
// are Playwright's call log ("element is not enabled", "<div …> intercepts pointer
// events"), the extension's its own ("Cannot click the element: it is disabled (waited
// 10000ms)"). The engine retries until its time is up, so the reason written LAST is the
// one that held at the end. Without this the page said "elementHandle.click: Timeout
// 10000ms exceeded." for a button the site had kept greyed out.
const STATES = [
  [/element is not enabled|: it is (?:disabled|inside a disabled fieldset|marked aria-disabled)/gi, 'It is on the page, but greyed out'],
  [/intercepts pointer events|: it is covered by/gi, 'It is on the page, but something else covered it'],
  [/element is not visible|: it is not visible/gi, 'It is part of the page, but stayed hidden'],
  [/element is not stable|: it is still moving/gi, 'It is on the page, but kept moving'],
  [/element is not editable|: it is read-only/gi, 'The field is there, but the page does not let anyone type in it'],
];
const VERBS = { click: 'clicked', dblclick: 'double-clicked', fill: 'filled in', hover: 'hovered', check: 'ticked', uncheck: 'unticked', select: 'chosen from', selectoption: 'chosen from', press: 'given the key', tap: 'tapped', setinputfiles: 'given the file', upload: 'given the file' };
export function elementStateError(text) {
  let best = null;
  for (const [re, words] of STATES) {
    let at = -1;
    for (const m of text.matchAll(re)) at = m.index ?? -1;
    if (at >= 0 && (!best || at > best.at)) best = { at, words };
  }
  if (!best) return null;
  const ms = Number((text.match(/Timeout (\d+)\s*ms exceeded|waited (\d+)\s*ms/i) || []).slice(1).find(Boolean));
  const verb = VERBS[((text.match(/^\s*(?:\w+\.)?(\w+): Timeout|^Cannot (\w+(?:-\w+)?) the element/i) || []).slice(1).find(Boolean) || '').toLowerCase().replace('-', '')];
  return `${best.words}${ms ? ` for ${Math.round(ms / 1000)} s` : ''}, so it could not be ${verb || 'used'}`;
}

// What the page sent or received (the engines' own sentences carry addresses and field
// names; the technical text stays in `detail`).
const q = (pattern) => `“${requestName(pattern)}”`;
const times = (n) => (Number(n) === 1 ? 'once' : `${n} times`);
/** The rule that did not hold, and what was there: " In the answer, “status” should be “paid”, but it was “failed”." */
export function missWords(r) {
  const got = r.actual == null || r.actual === '' ? '' : String(r.actual);
  if (r.field === 'status') return `. The result was “${answerWords(got).toLowerCase()}”${got ? ` (code ${got})` : ''}${r.op === 'equals' && r.expected != null ? `, but it should be code ${r.expected}` : ''}`;
  const said = callRuleWords({ ...r, value: r.expected }), subject = callSubjectWords(r);
  const rest = said.startsWith(subject) ? said.slice(subject.length).trim() : '';
  const should = rest.replace(/^is not\b/, 'should not be').replace(/^does not /, 'should not ').replace(/^is\b/, 'should be').replace(/^contains\b/, 'should contain').replace(/^starts\b/, 'should start').replace(/^ends\b/, 'should end').replace(/^has\b/, 'should have').replace(/^matches\b/, 'should match');
  const start = subject.charAt(0).toUpperCase() + subject.slice(1);
  return `. ${rest ? `${start} ${should}` : `It should be that ${said}`}, but it was ${got ? `“${got.slice(0, 60)}”` : 'not there'}`;
}
function firstMiss(text) {
  const m = text.match(/(status|duration|responseBody|requestBody|responseHeader|requestHeader|query|url|method)\[(\w+)\]: expected ([\s\S]*?), got ("(?:[^"\\]|\\.)*"|[^\s(;]+)/);
  if (!m) return '';
  const un = (v) => { try { const p = JSON.parse(v); return p == null ? '' : typeof p === 'object' ? v : String(p); } catch { return v === 'undefined' ? '' : v; } };
  return missWords({ field: m[1], op: m[2], expected: un(m[3]), actual: un(m[4]) });
}
// Several requests can go to one address, and the check looks for one of them. What is said is about the
// closest (the fewest rules missed), not the first: and when even that one misses several, the one looked for
// was not seen at all (a run of 2026-12-22 blamed a click's message; the answer's came after the check gave up).
const MISSES = /(?:status|duration|responseBody|requestBody|responseHeader|requestHeader|query|url|method)\[\w+\]: expected /g;
function closestCall(text) {
  const calls = text.split(/\n\s*candidate \d+ (?=\()/).slice(1).map(t => ({ t, missed: (t.match(MISSES) || []).length }));
  const best = calls.reduce((a, b) => (b.missed && (!a || b.missed < a.missed) ? b : a), null);
  return { count: calls.length, missed: best ? best.missed : 0, text: best ? best.t : text };
}
const NOT_SEEN_NEXT = 'If the page sends it later, open this step and raise “Wait up to (seconds)”.';
const NETWORK_RULES = [
  [/^Expected (at least|at most|exactly) (\d+) call\(s\) to network:(.+?), saw (\d+)/, m => `The page contacted the server about ${q(m[3])} ${times(m[4])}, but it should be ${m[1]} ${times(m[2])}`],
  [/^Expected network:(.+?) was NOT called, but it was called/, m => `The page contacted the server about ${q(m[1])}, which must never happen here`],
  [/^Expected occurrence (-?\d+) of network:(.+?) but only (\d+) call/, m => `The page contacted the server about ${q(m[2])} only ${times(m[3])}`],
  [/^Expected network:(.+?) — no XHR/, m => `The page never contacted the server about ${q(m[1])}; it sent nothing at all`],
  [/^Expected network:(.+?) — /, m => `The page never contacted the server about ${q(m[1])}. It did contact it about other things`],
  [/^Network assertion failed for (.+?) — \d+ matching/, (m, text) => {
    const { count, missed, text: best } = closestCall(text);
    if (missed > 1) return `The message this check looks for was not seen while it waited. The page did contact the server about ${q(m[1])} ${times(count)}, but with other content${count > 1 ? '. In the closest one' : ''}${firstMiss(best).replace(/^\. (.)/, (x, c) => (count > 1 ? `, ${c.toLowerCase()}` : `. ${c}`))}`;
    return `The page contacted the server about ${q(m[1])}${count > 1 ? ` ${times(count)}` : ''}, but not as expected${count > 1 ? '. In the closest one' : ''}${firstMiss(best).replace(/^\. (.)/, (x, c) => (count > 1 ? `, ${c.toLowerCase()}` : `. ${c}`))}`;
  }],
  [/^Network assertion(?: \(all\))? failed for (.+?) — /, (m, text) => `The page contacted the server about ${q(m[1])}, but not as expected${firstMiss(text)}`],
];
const RULES = [
  [/^Variable \{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\} is not defined for this run/i, m => `The variable ${m[1]} had no value for this run: nothing recorded with the test, no environment and no dataset row defines it`],
  [/^Expected an? (alert|confirm|prompt) dialog after the previous step, but none appeared/i, m => `No ${m[1].toLowerCase()} dialog opened after the previous step`],
  [/^Expected the previous step to lead to (\S+), but the page is on (.+)$/im, m => `The previous step did not lead to ${m[1]} (the page is on ${pathOf(m[2].trim())})`],
  [/placeholder file/i, () => 'A stand-in file of the same name was used in place of the recorded one'],
  [/^Element not found within (\d+)ms with any of (\d+) selectors?/i, m => `Could not find it on the page after ${Math.round(Number(m[1]) / 1000)} s`],
  [/^Element is visible but assertion expected it to be hidden/i, () => 'It is shown on the page, but it should not be'],
  [/^None of the \d+ selectors is valid|^No selectors provided/i, () => 'The test no longer knows how to find this on the page. Record the step again'],
  [/^Element matched by [\s\S]*? is visible, but its text "([\s\S]*?)" does not contain the expected value "([\s\S]*?)"/, m => `It is shown, but it says “${m[1]}” and not “${m[2]}”`],
  [/^Element not found\b/i, () => 'Could not find it on the page'],
  [/^Not found on the page(?: after ([\d.]+) s)?/, m => (m[1] ? `Could not find it on the page after ${Math.round(Number(m[1]))} s` : 'Could not find it on the page')],
  [/^Element \d resolved to a different element/i, () => 'The spacing check found something other than what was measured'],
  [/^Element (\d) not found/i, m => `The ${m[1] === '1' ? 'first' : 'second'} thing of the spacing check is not on the page`],
  [/timeout.*navigation|navigation.*timeout/i, () => 'The page did not finish loading in time'],
  [/net::ERR_NAME_NOT_RESOLVED|ENOTFOUND/i, () => 'The site address could not be resolved'],
  [/net::ERR_CONNECTION_REFUSED|ECONNREFUSED/i, () => 'The site refused the connection'],
  [/Text "(.+?)" is present but assertion expected it to be absent/i, m => `"${m[1]}" is still on the page`],
  [/Text "(.+?)" was not visible within (\d+)\s*ms/i, m => `"${m[1]}" did not appear on the page within ${Math.round(Number(m[2]) / 1000)} s`],
  [/Text "(.+?)" (was )?not found/i, m => `"${m[1]}" is not on the page`],
  [/URL "(.+?)" does not contain "(.+?)"/i, m => `The page address does not contain "${m[2]}"`],
  [/blocked|bot protection|access denied/i, () => 'The site blocked the automated browser'],
];

// A step or a rule the engine that ran the test does not know: the test was made with a
// newer recorder than the app on that computer (an engine fails what it does not know, it
// never passes it).
const OLDER_APP = 'Update the Replayable app on the computer that ran it, or run the test in the cloud';
const OLDER = [
  [/^Unknown action type: (\S+)/i, m => `The app that ran this test is older than the test and does not know this kind of step (${m[1]}). ${OLDER_APP}`],
  [/this rule is not understood|this comparison is not understood/i, () => `The app that ran this test is older than the test and does not know one of this check's rules. ${OLDER_APP}`],
];
// "Fail a step when the page…" (the test page's More settings): the sentence a step failed with, or
// the one added to a step that failed for its own reason, on a line of its own after it. The quoted
// error of the scripts is on the line after it, shown under "Technical details" only.
const PAGE_WENT_WRONG = [
  /^The site showed an error page here \(it answered \d{3}\)/,
  /^The page's scripts had (?:an error|\d+ errors) that nothing caught/,
  /^The page asked (?:“|a question)/,
];
// A check that failed says what it expected and what was there, in words already ("cell
// “Total”: text should be the number 43.25 (it reads “$44.00”)"). It is shown as it is:
// the rules below look for words (blocked, timeout…) that the PAGE's own text may hold.
const OWN_WORDS = [
  // The browser's own sign-in box (runner engine/blockDetection.js signInMessage).
  /^This site (?:asks for|did not accept) (?:a|the) name and password/,
  /^Not run: step \d+ before it guards the rest of the test/,
  /^The page answered \d{3}\. In the code this fails the test/,
  // What the page did by itself, when the test fails a step for it ("Fail a step when the page…"),
  // with what the page itself said (runner engine/pageWentWrong.js).
  ...PAGE_WENT_WRONG,
  // A date or time field given a text written another way, or one that names no date or time that
  // exists (runner engine/dateFieldWords.js; "Run in this browser" says the same).
  /^This (?:date|time|date and time|month|week) field takes /,
  // A scroll by a distance that names no direction or no distance, and a drag by a distance whose
  // place to press is outside the window (runner actionHandlers.js): what to do is the second sentence.
  /^This scroll has no direction /,
  /^The place where this drag takes hold is outside the window/,
  /^The address of the request is longer than /,
  // A storage step before any page: what to do comes after the first sentence (runner browserSteps.js).
  /^No page is open yet: open one first\. /,
  /^The page (?:address|title) should /,
  /^The page: /,
  /^The downloaded file /,
  / does not look the same as the accepted (?:picture|screenshot): /,
  /^This is the first (?:picture|screenshot) of this step here/,
  /^Not compared(?: in this (?:way of running|run))?: /,
  /^The (?:picture|screenshot) is larger than 2 MB/,
  // The engine's own plain sentences from desktop 1.1.41 on (the same facts as the older ones the rules below reword).
  /^It is shown on the page, but it should not be$/,
  /^It is shown, but it reads “/,
  /^The text “[\s\S]*” is still on the page$/,
  /^The page address does not contain “/,
  // A page check says at its end what the page had: never cut off (first-time review, 2026-12-22).
  /^(?:The page (?:address|title)|The [a-z]+ of the page address|A text on the page) should /,
  /^(?:An?|The|No) [a-z][a-z0-9-]* tag (?:“[^”]*” )?should /,
  /^The (?:first|second) part of the spacing check /,
  /^The design check found something other than what was recorded/,
  /^This (?:step|check|drag) (?:does not say|has no|names no|would close|closed) /,
  /^The test's ways to find this cannot be read/,
  /^The settings of this [a-zA-Z ]{1,30} cannot be read/,
  /^The (?:cookie|stored value) “/,
  /^Tab \d+ of this test /,
  /^There is no tab number /,
  /^Step \d+ is turned off: left out$/,
  /^The call [A-Z]+ /,
  /^Nothing to remember as /,
  /^This API step /,
  /^Not run this time: the condition of its block did not hold/,
  /^The condition still held on round /,
  /^Step \d+ (?:starts a block|ends a block|repeats|looks for)/,
  /^The block that starts at step /,
  /^With its repeats, this test has more than /,
  /^This database step /,
  /^This email step /,
  / should (?:not )?(?:be|say the same as|contain)\b.*, but /,
  /^This comparison /,
  /^No email arrived within /,
  /^The email(?:: | “)/,
  /^The mailbox(?: \(|'s address )/,
  /^The mail server(?: |'s )/,
  /^A mailbox of the kind /,
  /^Port \d+ is not a mail port/,
  /^The database(?:'s answer| \(| refused| did not answer)/,
  /^The query tries to change data/,
  /^A database of the kind /,
  /^The database's (?:address|host) /,
  /^This step (?:does not say which|names the method|has invalid JSON)/,
  /^The (?:status|body) of a forced answer /,
  /^A run can hold \d+ forced answers/,
  /^Step \d+ (?:of “[^”]*” )?(?:runs the steps of|does not say which test|uses a test inside)/,
  /^An API step /,
  /^No file was downloaded within /,
  /^The download of /,
  /^A download started, but /,
  /^Nothing to remember as [A-Z][A-Z0-9_]*: /,
  /^[^\n]{1,160}?: (?:[^\n]*\bshould\b|(?:class|style) “[^”]+” is missing|expected (?:at least |at most )?\d+ like this)/,
  // "Shown" as a person sees it (runner elementFacts.js): “Product card” is on the page but cannot be seen: it is transparent.
  /^[^\n]{1,160}? cannot be seen: it is transparent(?:;|$)/,
];

// The same sentence of a step from code that waits for what it names to be seen (runner
// codeLocator.js): the element is named the way the code names it.
const SEEN_BY_CODE = /^Element not found within \d+ms with the code's own locator \(([\s\S]*?)\): (it is on the page but cannot be seen: it is transparent|(\d+) are on the page and none can be seen: (?:they are|\d+ of them (?:is|are)) transparent)$/;
function seenByCode(m) {
  const it = m[1] === 'of this step' ? 'What the code names' : `“${m[1].length > 90 ? `${m[1].slice(0, 89)}…` : m[1]}”`;
  return m[3] ? `${it}: ${m[2]}` : `${it} is on the page but cannot be seen: it is transparent`;
}

function ownLocator(name, rest) {
  const it = name === 'of this step' ? 'What the code names' : name.length > 90 ? `${name.slice(0, 89)}…` : name;
  let m = rest.match(/^finds (\d+) elements, and the code would refuse that/);
  if (m) return `${it}: ${m[1]} of them are on the page, and the code allows exactly one. If you know which one it is, choose it on the test's page: open this step, “Which one”`;
  m = rest.match(/^finds (\d+) elements?, and (\d+) of them (?:is|are) not shown/);
  if (m) return `${it}: ${m[1]} ${m[1] === '1' ? 'is' : 'are'} on the page and ${m[2]} of them ${m[2] === '1' ? 'is' : 'are'} hidden, but each should be shown`;
  m = rest.match(/^finds a box with (\d+) fields in it, so which one to (.+) is not known/);
  if (m) return `${it} is a box with ${m[1]} fields in it, so it is not clear which one to ${m[2]}`;
  m = rest.match(/^finds a box with no field in it, so there is nothing to (.+)$/);
  if (m) return `${it} is on the page, but there is no field in it to ${m[1]}`;
  m = rest.match(/^cannot be used: (.*)$/);
  return m ? `${it} cannot be used to find anything: ${m[1]}` : `${it} ${rest}`;
}

/**
 * `of`: the step the message is about, when the caller has it. With it, something that was not on the
 * page is named ("The button “Add to cart” was not on the page (waited 15 s)") and `next` says what to do.
 */
// One word for what we take of the page: "screenshot" (review 2026-12-06, C8; "image" is for the tested
// page's own images). The engine's sentences of "Looks the same as last time" still say "picture".
const ourScreenshot = (s) => s
  .replace(/\bthe accepted picture\b/g, 'the accepted screenshot')
  .replace(/^This is the first picture of this step here/, 'This is the first screenshot of this step here')
  .replace(/\btakes no picture to compare\b/, 'takes no screenshot to compare')
  .replace(/^The picture is larger than 2 MB/, 'The screenshot is larger than 2 MB');

export function humanizeStepError(raw, of) {
  if (!raw) return null;
  const text = String(raw).trim();
  // A step that failed for its own reason, and what the page did by itself during it: both said.
  const lines = text.split('\n');
  const at = lines.findIndex((line, i) => i > 0 && PAGE_WENT_WRONG.some(re => re.test(line)));
  if (at > 0) {
    const own = humanizeStepError(lines.slice(0, at).join('\n'), of);
    const head = (own?.summary || '').trim().replace(/\.+$/, '');
    return { summary: head ? `${head}. ${lines[at]}` : lines[at], detail: text };
  }
  // "text should be the number 0 + 1 (it reads “0”)": one more than a value remembered earlier.
  const step = text.match(/^([\s\S]{1,120}?): text should be the number (-?[\d.,]+) ([+-]) ([\d.,]+) \(it reads “([^”]*)”\)/);
  if (step) return { summary: `${step[1]} should be ${step[4]} ${step[3] === '+' ? 'more' : 'less'} than it was: it was ${step[2]} earlier in this run, and now it is “${step[5]}”`, detail: text };
  const shape = text.match(/^([\s\S]{1,120}?): (?:text|current value) should match the pattern [\s\S]+? \(it reads “([^”]*)”\)/);
  if (shape) return { summary: `${shape[1]} no longer looks the way it should: it reads “${shape[2]}”`, detail: text };
  // A check of what something says, with one rule: the step's name already says what was expected ("Check that
  // the badge of “Cart” says “3”"), so what happened is one sentence and does not repeat the name (the third
  // review of 2026-12-07, B10: "badge “2”: text should be “3” (it reads “2”)").
  const says = text.match(/^[^\n]{1,200}?: text should (be|not be|contain|not contain) “([^”\n]*)” \((it reads “([^”\n]*)”|it shows no text)\)$/);
  if (says) return { summary: `It should ${{ be: 'say', 'not be': 'not say', contain: 'contain', 'not contain': 'not contain' }[says[1]]} “${says[2]}”. ${says[4] != null ? `It says “${says[4]}”` : 'It shows no text'}.`, detail: text };
  // It is in the page, but hidden: one rule, said as above; more than one, as the engine says them.
  const unseen = text.match(/^[^\n]{1,200}?: text should [^\n]* \(it is hidden, so its text cannot be seen(?:, [^\n]*)?\)$/);
  if (unseen) {
    const one = text.match(/^[^\n]{1,200}?: text should (be|contain) “([^”\n]*)” \([^;\n]*\)$/);
    return { summary: one ? `It should ${one[1] === 'be' ? 'say' : 'contain'} “${one[2]}”, but it is hidden: nobody can read it on the page.` : text, detail: text, next: HIDDEN_TEXT_NEXT };
  }
  // What a step found with the code's own locator, and why it was not taken.
  const own = text.match(/^The code's own locator \(([\s\S]*?)\) ((?:finds|cannot be used)[\s\S]*)$/);
  if (own) return { summary: ownLocator(own[1], own[2].split('\n')[0]), detail: text };
  const seen = text.match(SEEN_BY_CODE);
  if (seen) return { summary: seenByCode(seen), detail: text };
  // There, but hidden: a screenshot cannot show it.
  if (/ should not be on the page at all \(it is there, but hidden\)$/.test(text)) return { summary: text, detail: text, next: THERE_BUT_HIDDEN_NEXT };
  for (const [re, fn] of OLDER) { const m = text.match(re); if (m) return { summary: fn(m), detail: text }; }
  // How a part of a spacing check is found is for "Technical details" (`detail`), not for the sentence.
  if (OWN_WORDS.some(re => re.test(text))) return { summary: ourScreenshot(text.split('\n')[0].slice(0, 400)).replace(/^(The (?:first|second) part of the spacing check [^(\n]*?) \((?:\/|#|\.|\[|\(|xpath=|css=|text=)[^\n]*$/, '$1'), detail: text };
  // A message to another site in the background that was not seen: the engine's own line about it is said too (runner engine/otherSite.js).
  const elsewhere = text.match(/^This message goes to another site \([^)\n]{1,120}\) in the background: it may not be sent on the computer that ran the test\.$/m);
  for (const [re, fn] of NETWORK_RULES) { const m = text.match(re); if (m) return { summary: `${fn(m, text)}${elsewhere ? `. ${elsewhere[0]}` : ''}`, detail: text, ...(/^Network assertion failed for .+? — \d+ matching/.test(text) && closestCall(text).missed > 1 ? { next: NOT_SEEN_NEXT } : {}) }; }
  const state = elementStateError(text);
  if (state) return { summary: state, detail: text };
  // Not on the page at all: named, with how long the run waited and what to do next.
  // "Element not found within 10000ms …" up to desktop 1.1.40, "Not found on the page after 10 s …" from 1.1.41.
  // What was there reads otherwise, so it was not taken for it (runner engine/wordsFit.js wordsMissing).
  const otherWords = text.match(/^Not found on the page after ([\d.]+) s: nothing there reads “([\s\S]+?)”\.(?: The closest reads “([\s\S]+)”\.)?$/);
  if (otherWords) return { summary: `“${cut(otherWords[2])}” was not on the page${waited(String(Number(otherWords[1]) * 1000))}.${otherWords[3] ? ` The closest thing there says “${cut(otherWords[3])}”.` : ''}`, detail: text, next: NOT_THERE_NEXT };
  const goneNow = text.match(/^Not found on the page(?: after ([\d.]+) s)?/);
  const gone = goneNow ? [goneNow[0], goneNow[1] ? String(Number(goneNow[1]) * 1000) : undefined] : text.match(/^Element not found(?: within (\d+)\s*ms)?/i);
  if (gone && !/^Element not found within \d+ms with the code's own locator \([\s\S]*?\): /.test(text)) {
    const name = missingName(of);
    if (of?.first_selector_only === true) return { summary: `Selector 1 found nothing on the page${waited(gone[1])}`, detail: text, next: FIRST_ONLY_NEXT };
    const tied = text.match(/^Not found on the page after [\d.]+ s(?:: “([\s\S]+?)”)?\. This step is only about that one, so no other was taken\.$/);
    if (tied) return { summary: `${tied[1] ? `“${cut(tied[1])}”` : 'The recorded item'} was not on the page${waited(gone[1])}. This step accepts only that one, so no other was used.`, detail: text, next: ONLY_THIS_NEXT };
    const kind = text.match(/^Not found on the page after [\d.]+ s: neither “([\s\S]+?)” nor anything else of its kind was there\.$/);
    if (kind) return { summary: `Neither “${cut(kind[1])}” nor another item like it was found on the page${waited(gone[1])}`, detail: text, next: NOT_THERE_NEXT };
    if (name) return { summary: `${name} was not on the page${waited(gone[1])}`, detail: text, next: onlyHidden(of) ? HIDDEN_NOT_THERE_NEXT : /^The text /.test(name) ? TEXT_NOT_THERE_NEXT : NOT_THERE_NEXT };
  }
  const wordsNow = text.match(/^The text “([\s\S]+?)” was not on the page(?: \(waited ([\d.]+) s\))?$/);
  if (wordsNow) return { summary: `The text “${cut(wordsNow[1])}” was not on the page${waited(wordsNow[2] ? String(Number(wordsNow[2]) * 1000) : undefined)}`, detail: text, next: TEXT_NOT_THERE_NEXT };
  const words = text.match(/^Text "(.+?)" was not visible within (\d+)\s*ms/i);
  if (words) return { summary: `The text “${cut(words[1])}” was not on the page${waited(words[2])}`, detail: text, next: TEXT_NOT_THERE_NEXT };
  for (const [re, fn] of RULES) { const m = text.match(re); if (m) return { summary: fn(m), detail: text }; }
  // Unknown: first sentence, without a trailing stack or selector dump.
  const first = text.split(/\n|(?<=\.)\s/)[0].slice(0, 140);
  return { summary: first, detail: text };
}
