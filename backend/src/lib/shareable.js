// What of a run may be written into a file or a bug that people outside the run read. Two
// rules, in this order:
//   1. What the SITE answered, what was TYPED and what a check of something private looked at
//      are not said at all: why a step failed is one of our own sentences, and the run, which
//      is linked, has the rest. (A list of bad words would always miss one.)
//   2. What the TEST itself says (the words it looks for, the address it opens, the name of an
//      element) is said, cleaned of what may open a door: queries, names and passwords in an
//      address, tokens, codes, card numbers, markup.
// Whole-file mirror: frontend/src/lib/shareable.js (a test compares them); it imports nothing
// and takes time in proportion to the text.

export const LEFT_OUT = '…';
const MOST = 1200;

// ── A text ───────────────────────────────────────────────────────────────────
// Letters and digits mixed, long digits, long hex, or longer than words are.
function opensDoors(part) {
  if (part.length < 6) return false;
  if (/^\d{6,}$/.test(part) || part.length >= 24) return true;
  const digits = part.replace(/\D/g, '').length, letters = part.replace(/[^A-Za-z]/g, '').length;
  if (part.length >= 8 && digits >= 2 && letters >= 1 && !/^\d+(?:ms|px|em|rem|st|nd|rd|th|kb|mb|gb)$/i.test(part)) return true;
  // To and fro between letters and digits, or between small and capital letters: no word is written like that.
  return (part.match(/[A-Za-z](?=\d)|\d(?=[A-Za-z])/g) || []).length >= 3 || (part.length >= 14 && (part.match(/[a-z](?=[A-Z])/g) || []).length >= 4);
}
const parts = (word) => word.split(/[^A-Za-z0-9]+/);
const doubtful = (word) => /^(?:eyJ[A-Za-z0-9_-]{4}|[sprw]k_(?:live|test)_|gh[pousr]_|xox[abprs]-|AKIA|AIza)/.test(word) || /[A-Za-z0-9._%+-]@[A-Za-z0-9-]/.test(word) || parts(word).some(opensDoors);
const SECRET = /(?:pass(?:word|wd|code|phrase|wort)|passwort|kennwort|contrase|mot de passe|\bpwd|secret|token|api[-_ ]?key|authori[sz]ation|bearer|cookie|session[-_ ]?id|\bsid|credential|\botp|\bpin\b|\bcvv|\bcvc|\biban|\bssn)/i;
const path = (p) => p.split('/').map(x => (doubtful(x) ? LEFT_OUT : x)).join('/');

/** One line of it, without what may open a door. */
export function shareable(raw, most = 300) {
  let s = String(raw ?? '').slice(0, MOST).normalize('NFC').split(/\r?\n|\u2028|\u2029/)[0].replace(/\p{Cf}/gu, '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ');
  const cut = (i) => { if (i >= 0) s = s.slice(0, i); return i >= 0; };
  let short = cut(s.indexOf('Call log:'));
  short = cut(s.search(/<[A-Za-z/!?]/)) || short;
  const out = [];
  let armed = 0;      // a word that keeps something was said just before
  for (const word of s.split(/\s+/).filter(Boolean)) {
    if (word.length > 300) { out.push(LEFT_OUT); continue; }
    // An address of any kind.
    const scheme = /^([^A-Za-z/]*)([A-Za-z][A-Za-z0-9+.-]{0,20}:\/{0,2}|\/\/)(?=[^\s])/.exec(word), address = scheme && /^(?:[A-Za-z][A-Za-z0-9+.-]*:\/\/|\/\/|data:|mailto:|javascript:|blob:|about:)/i.test(scheme[2] + word.slice(scheme[0].length, scheme[0].length + 2)), relative = /^[("“'‘\[]*\/[^/]/.test(word);
    if (address || relative) {
      const from = address ? scheme[0].length : 0, rest = word.slice(from), head = word.slice(0, from);
      if (address && !/:\/\/$|^[^A-Za-z/]*\/\/$/.test(head)) { out.push(LEFT_OUT); continue; }
      const end = rest.search(/[?#;？＃]|%3f|%23|%25/i);
      if (rest.includes('@')) { out.push(head + LEFT_OUT); short = true; break; }
      if (end >= 0) { out.push(head + path(rest.slice(0, end))); short = true; break; }
      const tail = /[)\]"”'’.,:!]*$/.exec(rest)[0], core = rest.slice(0, rest.length - tail.length);
      out.push(head + path(core) + tail); continue;
    }
    // A name that keeps something, and then what it keeps: nothing more is said.
    const at = word.search(SECRET);
    if (at >= 0 && /[:=]/.test(word.slice(at))) { out.push(word.slice(0, at + word.slice(at).search(/[:=]/) + 1)); short = true; break; }
    if (armed > 0 && /[:=]$/.test(word)) { out.push(word); short = true; break; }
    if (armed > 0 && at < 0 && (/\d/.test(word) || /^[("“‘'\[]/.test(word))) { out.push(LEFT_OUT); armed = 0; continue; }
    armed = at >= 0 || (armed > 0 && /^(?:code|key|number|is|was)$/i.test(word)) ? 1 : 0;
    if (/[?&;][\w.%[\]-]+=/.test(word)) { out.push(word.slice(0, word.search(/[?&;]/))); short = true; break; }
    // One word. A selector or a name may be long as long as its parts are words.
    const core = word.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
    if (/^\d+(?:[.,]\d+)?(?:ms|s|px|%|€|£|\$)?$/.test(core) && core.replace(/\D/g, '').length < 6) out.push(word);
    else if (/^\d{4}-\d\d-\d\d(?:T[\d:.]+Z?)?$/.test(core)) out.push(word);
    else out.push(doubtful(core) || /^\d{2,4}-\d{2,4}-\d{2,5}$/.test(core) ? word.replace(core, () => LEFT_OUT) : word);
  }
  // Groups of digits that belong together: a card, an account.
  let t = out.join(' ').replace(/(?:[A-Z]{2}\d{2}|\d{3,6})(?:[ .-]\d{2,6}){2,7}/g, m => (/^\d{4}-\d\d-\d\d$/.test(m) ? m : LEFT_OUT)).replace(/\[\s*value\s*[*^$~|]?=[^\]]*\]?/gi, '[value=…]');
  if (short && !t.endsWith(LEFT_OUT)) t = `${t} ${LEFT_OUT}`.trim();
  return t.length > most ? `${t.slice(0, most - 1)}…` : t;
}
/** An address for people to open by hand: without what may be a sign-in. '' when it is none. */
export function shareableAddress(raw) {
  const m = /^(https?:\/\/)([^\s/?#@"“”<>\\]+)([^\s?#"“”<>\\]*)/i.exec(String(raw ?? '').slice(0, 2000).trim().replace(/…+$/, ''));
  return m && !m[3].includes('@') && !/%3f|%23|;/i.test(m[3]) ? `${m[1]}${m[2]}${path(m[3])}` : '';
}

// ── A step ───────────────────────────────────────────────────────────────────
// Kinds of which nothing but their name is said, neither what they hold nor what they found.
const CLOSED = new Map(Object.entries({
  'assert-cookie': 'Check a cookie', 'assert-storage': 'Check a stored value', 'storage-snapshot': 'Read what the browser stores', 'assert-browser': 'Check what the browser holds',
  'api-call': 'Call an API', 'db-query': 'Look something up in the database', email: 'Wait for an email', dialog: 'Answer a dialog of the browser', 'force-response': 'Answer a request in the server’s place',
  'assert-network-request': 'Check what the page sent or received', 'assert-network-not-called': 'Check that something was not asked of the server', browser: 'Set something in the browser', 'assert-page-health': 'Check that the page is healthy',
  remember: 'Remember a value', 'assert-compare': 'Compare values', 'assert-any': 'Check that one of several is so', condition: 'Look whether steps are to be done', upload: 'Choose a file',
}));
export const isClosed = (type) => CLOSED.has(type);
export const closedWords = (type) => CLOSED.get(type) || '';
const NAMES = new Map(Object.entries({
  navigate: 'Go to', click: 'Click', dblclick: 'Double-click', rightclick: 'Right-click', hover: 'Point at', fill: 'Type into', select: 'Choose in', check: 'Tick', press: 'Press a key on', element: 'Act on', scroll: 'Scroll', drag: 'Drag', 'drag-offset': 'Drag', wait: 'Wait', history: 'Go back, forward or reload', 'wait-for-url': 'Arrive on', 'switch-tab': 'Switch to another tab', 'close-tab': 'Close the tab', 'set-offline': 'Go offline or online', download: 'Check the download',
  'assert-text-visible': 'Check that this is shown:', 'assert-text-not-visible': 'Check that this is not shown:', 'assert-element-visible': 'Check that it is shown:', 'assert-element-not-visible': 'Check that it is not shown:', 'assert-element-has': 'Check', 'assert-page': 'Check the page’s address, title or text', 'assert-url-contains': 'Check the page’s address', 'assert-list': 'Check the list', 'assert-accessible': 'Check the accessibility', 'assert-looks-same': 'Check that it looks the same', 'visual-check': 'Design check', 'spacing-check': 'Spacing check',
}));
const spec = (v) => { try { const x = typeof v === 'string' ? JSON.parse(v) : v; return x && typeof x === 'object' ? x : {}; } catch { return {}; } };
// A value the run filled in is not the test's own words.
const own = (v) => (/\{\{/.test(String(v ?? '')) ? '' : v);
/** A step of a run in words, of a row with action_type, value, url, selector_used, locator_value_1: only what the test itself says. */
export function shareableStep(r) {
  const type = String(r?.action_type || '');
  if (isClosed(type)) return closedWords(type);
  const element = () => shareable(own(r.locator_value_1 || r.shown) || '', 140);
  const what = type === 'navigate' ? shareable(own(/^[a-z][a-z0-9+.-]*:\/\//i.test(String(r.value ?? '')) ? r.value : r.url), 140) : type === 'wait-for-url' ? shareable(own(r.value), 140)
    : type === 'assert-text-visible' || type === 'assert-text-not-visible' ? shareable(own(r.value), 140)
      : type === 'assert-element-has' || type === 'assert-list' || type === 'assert-looks-same' ? shareable(own(spec(r.value).target) || '', 140) || element()
        : ['assert-page', 'assert-url-contains', 'assert-accessible', 'wait', 'history', 'switch-tab', 'close-tab', 'set-offline', 'download', 'visual-check', 'spacing-check'].includes(type) ? '' : element();
  return `${NAMES.get(type) || (/^[a-z-]{1,40}$/.test(type) ? type : 'Step')}${what ? ` ${what}` : ''}`;
}
const WHY = [
  // A step the run stopped at its limit (runner testExecutor.js hungMessage): it never ended.
  [/^This step did not end within/, 'It did not end, so it was stopped'],
  // What the page did by itself, when the test fails a step for it ("Fail a step when the page…",
  // runner engine/pageWentWrong.js): the page's own words may follow, and may say "blocked" or "timeout".
  [/^The site showed an error page here \(it answered (\d{3})\)/, (m) => `The site showed an error page (it answered ${m[1]})`],
  [/^The page's scripts had (?:an error|\d+ errors) that nothing caught/, 'The page’s scripts had an error that nothing caught'],
  [/^The page asked (?:“|a question)/, 'The page asked a question that no step answers'],
  [/^Variable \{\{\w+\}\} is not defined/, 'A variable it uses has no value in this run'], [/net::(ERR_[A-Z_]{2,50})/, (m) => `The page could not be opened (${m[1]})`],
  // On the page and shown, but transparent ("shown" as a person sees it; runner elementFacts.js, codeLocator.js).
  [/(?:cannot|none can) be seen: (?:it is|they are|\d+ of them (?:is|are)) transparent/, 'It is on the page but cannot be seen: it is transparent'],
  // The engine's sentences from desktop 1.1.41 on come first in each ("Not found on the page after 10 s", "The text “…” was not on the page", "It is shown on the page, but it should not be").
  [/^Not found on the page|^Element not found|no element|nothing on the page matches/i, 'The element was not found'], [/^It is shown(?: on the page)?, but |” is still on the page$|should not be visible|still visible|is visible, but|was visible/i, 'It was shown'], [/^The text “[\s\S]*” was not on the page|was not visible|is not visible|did not appear/i, 'It was not shown'],
  [/blocked|refused the visit/i, 'The site refused the visit'], [/Timeout|timed out|within \d+ ?m?s/i, 'It took too long'], [/intercepts pointer events|covered/i, 'Something else on the page is in front of it'], [/disabled|not enabled/i, 'It cannot be used'],
  [/finds \d+ elements|more than one/i, 'There are several, and the test does not say which'], [/crashed|browser has been closed|Target closed/i, 'The browser ended before the step was done'],
];
/** Why it failed, in one of our own sentences: nothing the site answered and nothing that was typed is in it. */
export function shareableError(r) {
  const said = String(r?.error_message ?? '').slice(0, 600);
  if (!said) return '';
  if (!isClosed(r?.action_type)) for (const [re, words] of WHY) { const m = re.exec(said); if (m) return typeof words === 'string' ? words : words(m); }
  return 'It was not as the step expects. The run says what there was.';
}
// The reasons our own code writes, known by how they begin: what follows may be anybody's words
// (an error, a page, a name) and says nothing about which one it is.
const ENDED = [
  [/^No worker picked this run up/, 'No computer took the run in time'],
  [/^(?:The run was interrupted|The run stopped before it finished|The cloud runners doing this run were stopped|The worker stopped responding|The worker finished without)/, 'The run was interrupted'],
  [/^The browser was closed, or lost its connection/, 'The browser was closed, or lost its connection, before the test finished'],
  [/^(?:No step|Only \d+ of \d+ steps) reported a result/, 'Not every step of the run reported a result'],
  [/^(?:BrowserStack refused|Every parallel of your BrowserStack)/, 'BrowserStack did not give a browser'],
  [/^The browser could not be started/, 'The browser could not be started'],
  [/^(?:Chromium|Firefox|WebKit|The browser) (?:is not installed on|could not be downloaded to|was downloaded but cannot be started on) this computer/, 'The browser is not on that computer'],
  [/^(?:The variable|These variables) .{1,400}? ha(?:s|ve) no value for this run/, 'A variable it uses has no value in this run'],
  [/^BASE_URL is not a full web address/, 'The address of the environment is not a full web address'],
  [/^[Ss]ession has no steps$/, 'The test has no steps'],
  [/^(?:no '.*' environment exists|its environment was deleted)$/, 'The environment it should run against is not there'],
  [/^the test is being recorded$/, 'The test is still being recorded'],
  // A known fault on a step (backend lib/expectedFailure.js).
  // The fault is said in somebody's words, so it is not said here; the step numbers are ours. Red while every step
  // passed: the sentence says why, and how to clear it (the QA-terms review of 2026-12-07, N6).
  [/^(Steps?) (\d[\d, a-z]{0,60}?) passed\. If “/, (m) => `A known issue no longer happens (${m[1].toLowerCase()} ${m[2]} passed). If it is fixed, remove the known issue from the step`],
  [/^Steps? \d[\d, a-z]{0,60} (?:was|were) not checked in this run, so nothing is known about the known (?:fault|issue)\b/, 'A step with a known issue was not checked, so nothing is known about the issue'],
  [/^The run did not get through \(.{1,80}?\), so nothing is known about the known (?:fault|issue)\b/, 'The run did not get through, so nothing is known about the known issue'],
];
/** Why a run ended, or a test was left out of a batch, in one of our own sentences. '' when no reason was kept. */
export function shareableReason(raw, otherwise = 'It did not run to its end. The run says why.') {
  const said = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 600);
  if (!said) return '';
  for (const [re, words] of ENDED) { const m = re.exec(said); if (m) return typeof words === 'string' ? words : words(m); }
  return otherwise;
}
// Checks of words the page shows to everybody: what was found may be said to the person who
// reads the text before it goes anywhere (a bug), never in a file that is sent as it is.
const SHOWN = new Set(['assert-text-visible', 'assert-text-not-visible', 'assert-element-visible', 'assert-element-not-visible', 'assert-list', 'assert-page', 'assert-element-has', 'assert-accessible', 'visual-check', 'spacing-check', 'assert-looks-same', 'click', 'dblclick', 'rightclick', 'hover', 'check', 'navigate', 'wait-for-url', 'assert-url-contains', 'download']);
/** May what this step found and expected be said at all? Not where a value was filled in, typed or kept, and not what a field holds (a text set against another element: either may be a field). */
export function mayTell(r) {
  if (!SHOWN.has(r?.action_type) || /\{\{/.test(String(r?.value ?? ''))) return false;
  return r.action_type !== 'assert-element-has' || !(Array.isArray(spec(r.value).rules) && spec(r.value).rules.some(x => x && (!['text', 'count', 'state', 'class', 'style', 'size'].includes(x.kind) || (x.kind === 'text' && x.against === 'element'))));
}
