// What the lines of a test code base are, read without AI and without a parser: which ones
// assert, act, wait, set something up; which tests a file declares; which helper a test
// calls. Part of the checker a person's agent runs on their own computer (check.mjs). It
// knows the usual ways of the usual frameworks and says so; it guesses nothing.
// Pure, and it imports nothing: files are handed in as [{ path, text }].

export const CODE_FILE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs|java|kt|kts|groovy|scala|py|cs|rb|robot|resource|feature|php|swift)$/i;
export const SKIPPED_FOLDER = /^(?:node_modules|\.git|\.hg|\.svn|dist|build|out|target|bin|obj|\.next|\.venv|venv|__pycache__|coverage|test-results|playwright-report|allure-results|replayable-migration)$/;

const extOf = (path) => path.toLowerCase().match(/\.[a-z]+$/)?.[0] || '';
const ROBOT = /^\.(?:robot|resource)$/;
const JS = /^\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const JVM = /^\.(?:java|kt|kts|groovy|scala|cs|swift)$/;
const commentLine = (line) => /^(?:\/\/|\*|\/\*|#(?!\s*language)|--|"""|''')/.test(line);
const importLine = (line) => /^(?:import|from|using|require|package|export \* from|export \{)/.test(line);

// ── What a line does ─────────────────────────────────────────────────────────

// A line that asserts something, in the frameworks people use.
const ASSERTION = [
  /\b[eE]xpect(?:\.soft|\.poll|Async)?\s*\(/,                                    // Playwright (.NET too), Jest, Vitest, WebdriverIO, Jasmine, Chai
  /\.(?:should|and)\(\s*['"`(]/,                                                 // Cypress, with a word or a function
  /\.[sS]hould(?:Have|Not|Be|Equal|Contain|Match|Not\w+|Have\w+|Be\w+)?\s*\(/,     // Selenide, Chai should, FluentAssertions
  /\bassert(?:True|False|Equals|NotEquals|Equal|NotEqual|Null|NotNull|That|Same|NotSame|In|NotIn|Is|IsNone|IsNotNone|Contains|Raises|Throws|ArrayEquals|All|Match|Regex|Greater|Less|StringContains|Count)?\s*\(/,
  /^assert\s+/,                                                                  // Python, Kotlin, Groovy
  /\bassert\.\w+\s*\(/,                                                          // node:assert, Chai assert
  /\bAssert\.\w+\s*\(/, /\b(?:Is|Has|Does)\.(?:Not\.)?\w+/,                        // TestNG, JUnit, NUnit
  /(?<![\w.])verify(?:True|False|Equals|That)?\s*\(|\.verify(?:True|False|Equals|That)\s*\(/,   // soft verifications
  /\bsoftly?\.assert\w*\s*\(/i, /\bassertThat\s*\(/,
];
// CodeceptJS: I.see(…), I.seeElement(…), I.expectEqual(…). (Apart from the list above: what only these
// words make an assertion may be a condition, in what CodeceptJS tries: notOwnAssertions.)
const ASSERTION_CODECEPT = [/(?<![\w$.])I\.(?:see|dontSee)(?!VisualDiff)(?:[A-Z]\w*)?\s*\(/, /(?<![\w$.])I\.expect[A-Z]\w*\s*\(/];
// What asserts only in the code of some files (assertionWordsOf): CodeceptJS's this.see(…) in a step
// of its own (actor({ … })), never in a page object of another framework (this.seeMore()).
const CODECEPT_OWN = /(?<![\w$.])this\.(?:see|dontSee)(?!VisualDiff)(?:[A-Z]\w*)?\s*\(/;
export const CODECEPT_FILE = /\bactor\s*\(|\binject\s*\(\s*\)|^\s*(?:x?Scenario|Data\s*\([^)]*\)\s*\.\s*(?:only\s*\.\s*)?Scenario)\s*\(/m;
const ASSERT_MODULE = /^(?:node:)?assert(?:\/strict)?$|^uvu\/assert$/;
const AVA = /(?<![\w$.])t\.(?:is|not|deepEqual|notDeepEqual|like|true|false|truthy|falsy|regex|notRegex|throws|throwsAsync|notThrows|notThrowsAsync|assert)\s*\(/;
const nameRe = (n) => n.replace(/\$/g, '\\$');
/**
 * The words a JavaScript file asserts with beside the usual ones: CodeceptJS's this.see… in
 * CodeceptJS code (a file that uses actor, inject or Scenario), the functions it takes by name from
 * an assertion module (import { strictEqual } from 'node:assert'), and ava's t.is(…). null for none.
 */
export function assertionWordsOf(path, text) {
  if (!JS.test(extOf(path)) || typeof text !== 'string') return null;
  const names = new Set();
  const take = (list, sep) => { for (const p of list.split(',')) { const n = p.trim().split(sep).pop().trim(); if (/^[A-Za-z_$][\w$]*$/.test(n) && !/^(?:default|AssertionError|CallTracker)$/.test(n)) names.add(n); } };
  for (const m of text.matchAll(/^\s*import\s*(?:type\s+)?(?:[A-Za-z_$][\w$]*\s*,\s*)?\{([^{}]{0,2000})\}\s*from\s*(['"])([^'"\n]+)\2/gm)) if (ASSERT_MODULE.test(m[3])) take(m[1], /\s+as\s+/);
  for (const m of text.matchAll(/\b(?:const|let|var)\s*\{([^{}]{0,2000})\}\s*=\s*require\(\s*(['"])([^'"\n]+)\2\s*\)/g)) if (ASSERT_MODULE.test(m[3])) take(m[1], ':');
  const own = [];
  if (names.size) own.push(`(?<![\\w$.])(?:${[...names].map(nameRe).join('|')})\\s*\\(`);
  if (/\bfrom\s*['"]ava['"]|\brequire\(\s*['"]ava['"]\s*\)/.test(text)) own.push(AVA.source);
  const codecept = CODECEPT_FILE.test(text);
  return codecept || own.length ? { codecept, own: own.length ? new RegExp(own.join('|')) : null } : null;
}
const ASSERTION_RUBY = [/^(?:assert|refute)(?:_\w+)?\b/, /\.(?:should|should_not|to|not_to|to_not)\s+(?:have_|be_|eq\b|eql\b|include\b|match\b)/, /^(?:has_|have_)\w+\?/,
  /\.(?:should|should_not)\s*(?:==|!=|=~|!~|<=?|>=?)(?![=>])/, /\.(?:should|should_not)\s+be\b/,                    // RSpec's older words: x.should == y, x.should be true
  /\.assert_(?:no_)?(?:text|selector|title|current_path|style|matches_style|all_of_selectors|none_of_selectors|any_of_selectors)\b/];   // Capybara on an element: page.assert_text
const ASSERTION_ROBOT = [/^(?:Element|Page|Location|Title|Text|Checkbox|List|Table|Textfield|Textarea|Radio Button|Alert|Current Frame|Get (?:Text|Title|Url|Element Count|Element States|Attribute|Property|Checkbox State))\b.*(?:\bShould\b|==|!=|\*=|\^=|\$=|~=|\bcontains\b|\bmatches\b|\bvalidate\b)/i,
  /^(?:Should|Run Keyword And Expect Error|Length Should|Lists? Should|Dictionary Should)\b/i];
// Lines that look like one and are not: the definition of a helper, a lambda's type, a throw.
const NOT_ASSERTION = [/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\b/, /^(?:public|private|protected|internal|static|async|override|def|fun|void|final)\b[^=;]*\)\s*(?:throws\s+[\w., ]+)?\s*[{:]?\s*$/, /^\w+\s*\([^)]*\)\s*(?::\s*[\w<>[\]| ]+)?\s*\{$/];
// The line that declares a test, without its title: it('.click() - clicks') clicks nothing.
const withoutTitle = (line) => { const m = line.length < 2000 && /^(?:Data\(\s*[\w$.]+\s*\)\.(?:only\.)?)?(?:it|test|specify|describe|context|suite|scenario|feature|x?Scenario|x?Feature)\b(?:\.\w+)*\s*\(\s*(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/.exec(line); return m ? line.slice(m[0].length) : line; };
/** Does the line assert? `words`: what its file asserts with beside the usual (assertionWordsOf). */
export function isAssertion(raw, path = '', words = null) {
  const line = withoutTitle(raw.trim());
  if (!line || commentLine(line) || importLine(line)) return false;
  const ext = extOf(path);
  if (ROBOT.test(ext)) return ASSERTION_ROBOT.some(re => re.test(line.replace(/^(?:\$\{\w+\}\s*=?\s+)/, '')));
  if (ext === '.feature') return false;
  if (NOT_ASSERTION.some(re => re.test(line))) return false;
  return ASSERTION.some(re => re.test(line)) || ASSERTION_CODECEPT.some(re => re.test(line)) || (ext === '.rb' && ASSERTION_RUBY.some(re => re.test(line)))
    || (!!words && ((words.codecept && CODECEPT_OWN.test(line)) || (!!words.own && words.own.test(line))));
}

// A line that does something a person would do on the page. Not here, because the step
// before or after does it too: clearing and focusing a field, scrolling something into view.
const ACTION = [
  /\.select\(\s*(?:['"`[\d]|[A-Za-z_$][\w$.]*\s*[,)])/,
  /\.(?:click|dblclick|doubleClick|rightclick|rightClick|contextClick|context_click|double_click|tap|fill|type|pressSequentially|press|check|uncheck|selectOption|select_option|selectFile|attachFile|setInputFiles|set_input_files|dragTo|drag_to|dragAndDrop|drag_and_drop|sendKeys|send_keys|submit|selectByVisibleText|selectByValue|selectByIndex|select_by_visible_text|select_by_value|select_by_index|setValue|addValue|set_value|hover|moveToElement|move_to_element|moveTo|trigger|uploadFile|click_and_hold)\s*\(/,
  /\bcy\.(?:visit|go|reload)\s*\(/, /\.(?:goto|goBack|goForward|go_back|go_forward|reload|refresh|deselect_all)\s*\(/, /\b(?:driver|browser|webdriver|self\.driver|this\.driver|page)\.(?:get|url|open|to|back|forward)\s*\(\s*\S/, /\.navigate\(\)\s*\.(?:to|back|forward|refresh)\s*\(/, /\bopen\(\s*["'`]https?:/,
];
const ACTION_RUBY = [/^(?:visit|click_on|click_button|click_link|fill_in|choose|check|uncheck|select|attach_file)\b/];
const ACTION_ROBOT = /^(?:Open Browser|New Page|Go To(?=\s{2,}|$)|Go Back|Reload Page|Reload|Click\b|Double Click|Fill\b|Type\b|Input (?:Text|Password)|Press Keys?|Keyboard Key|Select (?:From List|Checkbox|Radio Button|Options)|Unselect|Check Checkbox|Uncheck Checkbox|Choose File|Upload File|Drag And Drop|Mouse Over|Hover|Submit Form)\b/i;
export function isAction(raw, path = '') {
  const line = withoutTitle(raw.trim());
  if (!line || commentLine(line) || importLine(line)) return false;
  const ext = extOf(path);
  if (ROBOT.test(ext)) return ACTION_ROBOT.test(line);
  if (ext === '.feature') return false;
  if (NOT_ASSERTION.slice(0, 2).some(re => re.test(line))) return false;
  return ACTION.some(re => re.test(line)) || (ext === '.rb' && ACTION_RUBY.some(re => re.test(line)));
}

// A line that waits for something to appear, change or be asked of the server. When it is
// the last thing a test looks at, it IS the test's check.
const WAIT = [/\bWebDriverWait\b/, /\b(?:wait|w|waits|fluentWait)\.until\w*\s*\(/i, /\.waitFor\w*\s*\(/, /\.wait_for\w*\s*\(/, /\bwaitUntil\s*\(/, /\bawaitility\b|\bawait\(\)\.(?:atMost|until)/i, /\bcy\.contains\s*\(/, /\bcy\.(?:findBy|findAllBy)\w+\s*\(/, /^Wait (?:Until|For)\b/i];
// A wait that says something of the page by itself: where it is, what its title or a text is,
// that something is gone. The code fails when it does not come true.
const STATE_WAIT = [/\b(?:url_contains|url_to_be|url_matches|url_changes|title_is|title_contains|text_to_be_present\w*|invisibility_of\w*|alert_is_present|element_to_be_selected|element_located_to_be_selected)\s*\(/,
  /\b(?:urlContains|urlToBe|urlMatches|titleIs|titleContains|titleMatches|textToBe\w*|textMatches|invisibilityOf\w*|attributeToBe|attributeContains|numberOfElementsToBe\w*|elementToBeSelected|alertIsPresent)\s*\(/,
  /\b(?:UrlContains|UrlToBe|UrlMatches|TitleIs|TitleContains|TextToBePresent\w*|InvisibilityOf\w*|AlertIsPresent)\s*\(/,
  /\.(?:waitForURL|wait_for_url|waitForUrl)\s*\(/, /\bwaitFor\(\s*\{[^}]*state:\s*['"](?:hidden|detached)/, /\bwait_for\(\s*state\s*=\s*['"](?:hidden|detached)/, /\breverse:\s*true/,
  /^Wait Until (?:Page|Element|Location)(?: Does Not)? (?:Contains?|Is|Is Not)\b/i];
export const isStateWait = (raw) => { const l = raw.trim(); return !commentLine(l) && !importLine(l) && STATE_WAIT.some(re => re.test(l)); };
// A wait for a request the page makes.
const REQUEST_WAIT = [/\bcy\.wait\s*\(\s*(?:\[\s*)?['"`]@/, /\.waitFor(?:Response|Request)\s*\(/, /\.(?:expect|wait_for)_(?:response|request)\w*\s*\(/, /^Wait For (?:Response|Request)\b/i];
export const isRequestWait = (raw) => { const l = raw.trim(); return !commentLine(l) && REQUEST_WAIT.some(re => re.test(l)); };
export const isWait = (raw) => { const l = raw.trim(); return !commentLine(l) && !importLine(l) && (WAIT.some(re => re.test(l)) || STATE_WAIT.some(re => re.test(l)) || REQUEST_WAIT.some(re => re.test(l))) && !/cy\.wait\(\s*\d/.test(l); };

// Cypress looks for what a statement names and fails when it is not there: a statement that does
// nothing with it says that it is there. 'text' when it looks for a text, 'element' when for an
// element alone, null for everything else (also where what it finds is handed on, as in a getter).
const LOOKS_FOR = /^(?:get|find|eq|first|last|children|parent|parents|next|prev|closest|filter|siblings|shadow|root|contains|findBy\w+|findAllBy\w+)$/;
const cleaned = (t) => t.trim().replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, '""').replace(/\/(?![/*])(?:\\.|[^/\\])+\/[a-z]*(?=\s*[,)])/g, '""').replace(/\/\/.*$/, '').trim();
export function onlyLooks(lines, i) {
  if (lines[i].length > 600 || commentLine(lines[i].trim()) || /\bcy\.get\(\s*['"`]@/.test(lines[i])) return null;
  let text = cleaned(lines[i]);
  if (!/\)\s*;?$/.test(text)) return null;
  const near = (from, step) => { for (let k = from; k >= 0 && k < lines.length && Math.abs(k - from) < 12; k += step) { const t = cleaned(lines[k].slice(0, 600)); if (t && !commentLine(t)) return { k, t }; } return null; };
  if (/^\./.test(near(i + 1, 1)?.t || '')) return null;
  // Back to where the chain begins, and what stands before it.
  let at = i;
  for (let n = 0; /^\./.test(text) && n < 10; n++) { const before = near(at - 1, -1); if (!before || /cy\.get\(\s*['"`]@/.test(lines[before.k])) return null; text = before.t + text; at = before.k; }
  if (!/^cy\./.test(text) || /(?:=>|[=(,:?&|[]|\breturn)$/.test(near(at - 1, -1)?.t || '')) return null;
  const names = [];
  let pos = 2;
  while (text[pos] === '.') {
    const m = text.slice(pos, pos + 60).match(/^\.(\w+)\s*\(/);
    if (!m) return null;
    let depth = 0, end = pos + m[0].length - 1;
    for (; end < text.length; end++) { if (text[end] === '(') depth++; else if (text[end] === ')' && --depth === 0) break; }
    if (depth || /=>|\bfunction\b/.test(text.slice(pos, end))) return null;
    names.push(m[1]); pos = end + 1;
  }
  if (!/^\s*;?$/.test(text.slice(pos)) || !names.length) return null;
  const last = names.pop();
  if (!LOOKS_FOR.test(last) || names.some(n => !LOOKS_FOR.test(n) && !/^(?:get|find)\w*$/.test(n))) return null;
  return /^(?:contains|find(?:All)?By)/.test(last) ? 'text' : 'element';
}

// Everything else that decides what a test proves and is neither: data that is put in place,
// answers that are replaced, pictures, sizes, and what the browser pretends to be.
const OTHER = [
  ['something done beside the page', [/\bcy\.(?:task|request|exec|session|setCookie|clearCookies?|clearLocalStorage|clock|tick|database|readFile|writeFile)\s*\(/, /\brequest\.(?:get|post|put|patch|delete|fetch|newContext)\s*\(/, /\bpage\.request\.\w+\s*\(/, /\b(?:axios|requests|httpx|RestAssured|superagent|supertest)\b[.(]/, /\bgiven\(\)/, /(?<![.\w])fetch\s*\(/, /\.(?:addCookies?|add_cookie|setCookie|clearCookies|deleteAllCookies|delete_all_cookies)\s*\(/, /localStorage\.(?:setItem|clear|removeItem)/, /\.(?:evaluate|evaluateHandle|addInitScript|executeScript|execute_script|executeAsyncScript|execute)\s*\(/, /\bpage\.clock\b/, /\bcy\.window\(\)/, /^(?:Execute Javascript|Evaluate JavaScript|Create Session|POST On Session|GET On Session|Connect To Database|Execute Sql)/i]],
  ['an answer put in place of the server\'s', [/\.route\s*\(/, /\broute\.(?:fulfill|abort|continue)\s*\(/, /\bcy\.intercept\s*\([^)]*(?:\{|fixture|statusCode|forceNetworkError|=>|\breq\b)/, /\bbrowser\.mock\s*\(/, /\bserver\.use\s*\(/, /\bsetOffline\s*\(/]],
  ['a picture that is compared', [/(?<![\w$.])(?:I|this)\.seeVisualDiff\w*\s*\(/, /percySnapshot\s*\(/, /visualSnapshot\s*\(/, /matchImageSnapshot\s*\(/, /\beyes\.check/, /compareSnapshot\s*\(/, /checkVisually\s*\(/, /\btakeSnapshot\s*\(/]],
  ['a setting of the browser', [/\btest\.use\s*\(/, /\.(?:setViewportSize|set_viewport_size|set_window_size|setWindowSize|setSize|grantPermissions|setGeolocation|emulateMedia|setExtraHTTPHeaders|setHTTPCredentials)\s*\(/, /\bcy\.viewport\s*\(/, /^(?:Set Window Size|Set Viewport Size)/i]],
];
// A handler that only gives a request a name answers nothing. Read from its whole body: it calls
// nothing but what looks at a text, it assigns nothing but the name (and constants of its own),
// and hands the request to nobody but what names it. Anything else, or an end that is not found,
// and it may answer.
const LOOKS_AT = /^(?:if|hasOwnProperty|call|includes|startsWith|endsWith|match|test|toLowerCase|toUpperCase|String|Boolean|alias\w*)$/;
function onlyNames(lines, i) {
  let depth = 0, body = '', closed = false;
  for (let k = i; k < Math.min(lines.length, i + 60); k++) {
    const line = lines[k].replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, '""').replace(/\/\/.*$/, '');
    for (const c of line) depth += c === '(' ? 1 : c === ')' ? -1 : 0;
    if (k > i) body += `${line}\n`;
    if (depth <= 0) { closed = k > i; break; }
  }
  if (!closed || /=>|\bfunction\b|\bdelete\b|\bnew\b|\bawait\b|\+\+|--|[-+*/|&?]=(?!=)|\/\*|`/.test(body)) return false;
  if ([...body.matchAll(/([\w$\])]+)\s*(?:\?\.)?\(/g)].some(m => !LOOKS_AT.test(m[1]))) return false;
  if ([...body.matchAll(/(^|[^=!<>])=(?![=>])/gm)].some((m) => { const before = body.slice(0, m.index + m[1].length).split(/[;{}\n]/).pop().trim(), line = body.slice(body.lastIndexOf('\n', m.index + m[1].length - 1) + 1, m.index + m[1].length).trim(); return !/^req\.alias$/.test(before) && !/(?:^|\)\s*)req\.alias$/.test(line) && !/^(?:const|let)\s+(?:\w+(?:\s*:\s*[\w<>[\], |]+)?|\{[\w\s,]*\}(?:\s*:\s*[\w<>[\], |]+)?)$/.test(line); })) return false;
  // `req` itself: read from, named, taken apart, or handed to what names it.
  return ![...body.matchAll(/(?<![\w$.])req(?![\w$])(\s*(?:\??\.\s*(?:alias|body|method|url|query|headers)\b|;|$))?/gm)].some((m) => m[1] === undefined && !/\balias\w*\(\s*$/.test(body.slice(0, m.index)) && !/=\s*$/.test(body.slice(0, m.index)));
}
export function otherKind(raw, lines = null, i = 0) {
  const line = withoutTitle(raw.trim());
  if (!line || commentLine(line) || importLine(line)) return null;
  if (isRequestWait(raw)) return 'a wait for a request';
  for (const [kind, list] of OTHER) if (list.some(re => re.test(line))) {
    if (lines && /^(?:return\s+)?cy\.intercept\s*\([^{]*,\s*\(?\s*req\s*\)?\s*=>\s*\{$/.test(line) && onlyNames(lines, i)) return null;
    return kind;
  }
  return null;
}

// ── What a file declares ─────────────────────────────────────────────────────

// The tests a file declares: [{ test, line }].
export function testsInCode(path, text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  const ext = extOf(path);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (JS.test(ext)) {
      if (commentLine(line)) continue;
      // (CodeceptJS: Scenario('…'), xScenario, Scenario.skip, Data(rows).Scenario.)
      const m = line.match(/^(?:Data\(\s*[\w$.]+\s*\)\.(?:only\.)?)?(?:test|it|specify|fit|xit|xtest|Scenario|xScenario)(?:\.(?:only|skip|fixme|fail|slow|concurrent|failing|todo))*(?:\.each\b.*?\)|\.for\b.*?\))?\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1/);
      if (m) { out.push({ test: m[2], line: i + 1 }); continue; }
      // test.each([ …over several lines… ])('adds %s', …
      const each = line.match(/^(?:\]\s*(?:as const)?\s*\)|`)\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1/);
      if (each) { for (let k = i - 1; k >= 0 && i - k < 400; k--) { const l = lines[k].trim(); if (/^(?:test|it|specify)(?:\.\w+)*\.(?:each|for)\s*(?:<[^>]*>)?\s*[(`]/.test(l)) { out.push({ test: each[2], line: i + 1 }); break; } if (/^(?:describe|context|suite)\b|^\}\);?$/.test(l)) break; } continue; }
      // The title on the next line: test(\n  'adds …', …
      if (/^(?:test|it|specify|Scenario)(?:\.(?:only|skip|fixme))?\s*\(\s*$/.test(line)) { const n = (lines[i + 1] || '').trim().match(/^(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1/); if (n) out.push({ test: n[2], line: i + 1 }); }
    } else if (JVM.test(ext)) {
      if (!/^(?:@(?:Test|ParameterizedTest|RepeatedTest|org\.junit\.Test)\b|\[(?:Test|Fact|Theory|TestMethod|TestCase)\b)/.test(line)) continue;
      for (let k = i; k < Math.min(i + 10, lines.length); k++) {
        const m = lines[k].match(/\b(?:void|Task|fun|def|func|async\s+\w+)\s+(?:`([^`]+)`|(\w+))\s*\(/);
        if (m) { out.push({ test: m[1] || m[2], line: k + 1 }); break; }
      }
    } else if (ext === '.py') {
      const m = line.match(/^(?:async\s+)?def\s+(test\w*)\s*\(/);
      if (m) out.push({ test: m[1], line: i + 1 });
    } else if (ext === '.rb') {
      const m = line.match(/^(?:it|scenario|specify|test)\s*\(?\s*(['"])((?:\\.|(?!\1)[^\\\n\r])*)\1/) || line.match(/^def\s+()(test_\w+)/);
      if (m) out.push({ test: m[2], line: i + 1 });
    } else if (ext === '.feature') {
      const m = line.match(/^(?:Scenario|Scenario Outline|Scenario Template|Example):\s*(.+)$/);
      if (m) out.push({ test: m[1].trim(), line: i + 1 });
    } else if (ext === '.php') {
      const m = line.match(/^public\s+function\s+(test\w+)\s*\(/) || (/^(?:#\[Test\b|\*\s*@test\b)/.test(line) ? lines.slice(i + 1, i + 8).join('\n').match(/public\s+function\s+(\w+)\s*\(/) : null);
      if (m && !out.some(t => t.test === m[1])) out.push({ test: m[1], line: i + 1 + (lines.slice(i, i + 9).findIndex(l => l.includes(`function ${m[1]}`)) || 0) });
    } else if (ext === '.robot') {
      // A test case is a line that starts in the first column under "*** Test Cases ***".
      if (robotSection(lines, i) === 'tests' && /^\S/.test(lines[i]) && !/^(?:#|\*\*\*)/.test(lines[i])) out.push({ test: line, line: i + 1 });
    }
  }
  return out;
}
function robotSection(lines, i) {
  for (let k = i - 1; k >= 0; k--) if (/^\*\*\*/.test(lines[k])) return /test cases|tasks/i.test(lines[k]) ? 'tests' : /keywords/i.test(lines[k]) ? 'keywords' : 'other';
  return 'other';
}

// A helper's definition: the name it is called by, or null.
const NOT_A_NAME = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'constructor', 'describe', 'context', 'suite', 'test', 'it', 'specify', 'beforeEach', 'afterEach', 'before', 'after', 'beforeAll', 'afterAll', 'expect', 'super', 'do', 'else', 'try', 'with', 'new', 'await', 'async', 'elif', 'except']);
function definedIn(ext, line, raw) {
  let m = null;
  if (JS.test(ext)) {
    m = line.match(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*(\w+)\s*[(<]/)
      || line.match(/^(?:export\s+)?(?:const|let|var)\s+(\w+)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*(?::\s*[\w<>[\]., |]+)?\s*=>/)
      || line.match(/^Cypress\.Commands\.(?:add|overwrite)\s*\(\s*['"`](\w+)['"`]/)
      || line.match(/^(?:(?:public|private|protected|static|readonly|override|async|get|set)\s+)*(\w+)\s*(?:<[^>]*>)?\s*\([^;]*\)\s*(?::\s*[^{};]{1,200}(?:\{[^{};]{0,200}\}[^{};]{0,80})?)?\s*\{\s*$/)
      // (A Playwright fixture with its options: name: [async ({ page }, use) => { … }, { auto: true }].)
      || line.match(/^(\w+)\s*(?::\s*\[|[:=]\s*\(?)\s*(?:async\s*)?(?:function\b|(?:\([^)]*\)|[\w$]+)\s*(?::\s*[\w<>[\]., |]+)?\s*=>)/);
  } else if (JVM.test(ext)) m = (ext === '.cs' && line.match(/^(?:\[[^\]]*\]\s*)*(?:(?:public|private|protected|internal|static|async|override|virtual|sealed|new)\s+)+[\w<>[\],.? ]*?\b(\w+)\s*(?:<[\w<>[\],.? ]*>\s*)?\([^()]*\)\s*=>\s*\S.*;\s*$/)) || line.match(/^(?:@\w+(?:\([^)]*\))?\s+)*(?:(?:public|private|protected|internal|static|final|async|override|open|suspend|virtual|synchronized)\s+)+[\w<>[\],.? ]*?\b(\w+)\s*(?:<[\w<>[\],.? ]*>\s*)?\([^;]*\)?\s*(?:throws\s+[\w., ]+)?\s*(?::\s*[\w<>?.]+)?\s*(?:where\s+\w+\s*:[^{;=]*)?[{=]?\s*$/) || line.match(/^(?:override\s+)?(?:suspend\s+)?(?:fun|def|func)\s+(?:<[^>]*>\s*)?(?:`[^`]+`|(\w+))\s*[(<]/);
  else if (ext === '.py') m = line.match(/^(?:async\s+)?def\s+(\w+)\s*\(/);
  else if (ext === '.rb') m = line.match(/^def\s+(?:self\.)?(\w+[?!]?)/);
  else if (ext === '.php') m = line.match(/^(?:(?:public|private|protected|static|final)\s+)*function\s+(\w+)\s*\(/);
  else if (ROBOT.test(ext)) return null;
  const name = m && m[1];
  return name && !NOT_A_NAME.has(name) && raw ? name : null;
}
// A signature that goes on over several lines: verifyText(\n  locator: Locator,\n): Promise<void> {
function overLines(lines, i) {
  const m = lines[i].trim().match(/^(?:export\s+)?(?:default\s+)?(?:(?:public|private|protected|static|override|async|function)\s+)*\*?\s*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\(\s*$/);
  if (!m || NOT_A_NAME.has(m[1])) return null;
  for (let k = i + 1; k < Math.min(i + 15, lines.length); k++) {
    const l = lines[k].trim();
    if (/^\)\s*(?::\s*[^;]{1,200})?\{\s*$/.test(l)) return m[1];
    if (/^\)|;\s*$|=>\s*\{\s*$/.test(l)) return null;
  }
  return null;
}
const HOOK = /^(?:test\.)?(?:beforeEach|beforeAll|before|afterEach|afterAll|after|setup|teardown)\s*\(|^@(?:Before|After|BeforeEach|AfterEach|BeforeAll|AfterAll|BeforeMethod|AfterMethod|BeforeClass|AfterClass|BeforeSuite|AfterSuite|BeforeTest|AfterTest)\b|^\[(?:SetUp|TearDown|OneTimeSetUp|OneTimeTearDown|TestInitialize|TestCleanup)\b|^def\s+(?:setUp|tearDown|setup_method|teardown_method|setUpClass|tearDownClass)\b|^@pytest\.fixture\b|^(?:before|after)\s*(?:\(|do\b)|^(?:Suite|Test) (?:Setup|Teardown)\b|^\[(?:Setup|Teardown)\]|^(?:Before|After|BeforeAll|AfterAll|BeforeStep|AfterStep|BeforeSuite|AfterSuite|Around)\s*(?:\(|do\b|\{)/;

// Where what begins on a line closes: the line on which its brackets are all closed again, as
// in test('x', run({ steps: async () => { … } })) or a helper's body. What is defined inside
// belongs to it. null when that cannot be counted (within 400 lines, or before `stop`).
function blockEnd(lines, i, from = 0, stop = Infinity) {
  let depth = 0, opened = false;
  for (let k = i; k < Math.min(lines.length, i + 400, stop); k++) {
    const t = k === i ? cleaned(lines[i]).slice(from) : cleaned(lines[k]);
    if (k > i && commentLine(t)) continue;
    for (const c of t) { if (c === '(' || c === '{' || c === '[') { depth++; opened = true; } else if (c === ')' || c === '}' || c === ']') depth--; }
    if (opened && depth <= 0) return k + 1;
  }
  return null;
}

// ── Cucumber: which step definition a sentence of a .feature runs ─────────────
// A step definition says the sentences it stands for: a Cucumber Expression, a regular
// expression, a "parse" pattern (behave) or a plain text (pytest-bdd). A sentence matches the whole
// pattern, capitals as written, as Cucumber matches it.
const reEscape = (t) => t.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const NUMBER = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?';
const PARAMETER = { int: '-?\\d+', biginteger: '-?\\d+', long: '-?\\d+', short: '-?\\d+', byte: '-?\\d+', float: NUMBER, double: NUMBER, bigdecimal: NUMBER, word: '[^\\s]+', string: '"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\'', '': '.*' };
// The parameter types a suite defines for its expressions ({color}): name → what it matches, as a
// regular expression's source, or null where that cannot be read here (then it may be anything).
// defineParameterType({ name, regexp }) in JavaScript, ParameterType(name:, regexp:) in Ruby,
// @ParameterType("…") on a method of that name (or name = "…") in Java and Kotlin.
const REGEX_LITERAL = /^\/((?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+)\/[a-z]*/;
const RUBY_REGEX = /^(?:\/((?:\\.|[^/\\\n])+)\/[a-z]*|%r\{((?:\\.|[^}\\])*)\}[a-z]*|%r\(((?:\\.|[^)\\])*)\)[a-z]*|%r!((?:\\.|[^!\\])*)![a-z]*)/;
function regexpOf(text, ruby) {
  const one = (t) => { const r = (ruby ? RUBY_REGEX : REGEX_LITERAL).exec(t); if (r) return { src: r.slice(1).find(x => x != null), rest: t.slice(r[0].length) }; const q = t.match(QUOTED); return q && q[1] !== '`' ? { src: q[2].replace(/\\\\/g, '\\'), rest: t.slice(q[0].length) } : null; };
  if (text.startsWith('[')) {
    const out = []; let t = text.slice(1).trimStart();
    while (out.length < 20) { const r = one(t); if (!r) return null; out.push(`(?:${r.src})`); t = r.rest.trimStart(); if (t.startsWith(',')) { t = t.slice(1).trimStart(); if (t.startsWith(']')) break; continue; } if (t.startsWith(']')) break; return null; }
    return out.length ? out.join('|') : null;
  }
  return one(text)?.src ?? null;
}
export function parameterTypesOf(files) {
  const out = new Map();
  for (const f of files) {
    const ext = extOf(f.path), text = f.text;
    if (!/ParameterType/.test(text)) continue;
    const calls = JS.test(ext) ? /\bdefineParameterType\s*\(\s*\{/g : ext === '.rb' ? /(?<![\w.])ParameterType\s*\(/g : null;
    if (calls) for (const m of text.matchAll(calls)) {
      const body = text.slice(m.index + m[0].length, m.index + m[0].length + 3000).split(/\bdefineParameterType\b|(?<![\w.])ParameterType\s*\(/)[0];
      const name = body.match(/\bname\s*:\s*(['"`])([^'"`\n]+)\1/), at = body.search(/\bregexp\s*:\s*/);
      if (!name) continue;
      out.set(name[2].trim(), at < 0 ? null : regexpOf(body.slice(at).replace(/^regexp\s*:\s*/, ''), ext === '.rb'));
    }
    if (JVM.test(ext)) for (const m of text.matchAll(/@ParameterType\s*\(((?:"(?:\\.|[^"\\\n])*"|[^()"]){0,2000})\)\s*(?:@\w+(?:\([^)]*\))?\s*)*(?:(?:public|private|protected|internal|static|final|open|override|suspend)\s+)*(?:fun\s+|[\w<>[\],.? ]+\s+)(\w+)\s*\(/g)) {
      const value = m[1].match(/^\s*(?:value\s*=\s*)?"((?:\\.|[^"\\])*)"/) || m[1].match(/\bvalue\s*=\s*"((?:\\.|[^"\\])*)"/), name = m[1].match(/\bname\s*=\s*"([^"]+)"/);
      out.set(name ? name[1] : m[2], value ? value[1].replace(/\\(.)/g, (x, c) => (c === '\\' || c === '"' ? c : x)) : null);
    }
  }
  return out;
}
function fromExpression(expr, types = null) {
  // Words at the spaces that stand outside (…) and {…}; a word with an unescaped / is a choice.
  const words = []; let cur = '', depth = 0;
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i];
    if (c === '\\' && i + 1 < expr.length) { cur += c + expr[++i]; continue; }
    if (c === '(' || c === '{') depth++; else if ((c === ')' || c === '}') && depth > 0) depth--;
    if (/\s/.test(c) && !depth) { if (cur) words.push(cur); words.push(c); cur = ''; continue; }
    cur += c;
  }
  if (cur) words.push(cur);
  const piece = (w) => {
    let out = '';
    for (let i = 0; i < w.length; i++) {
      const c = w[i];
      if (c === '\\' && i + 1 < w.length) { out += reEscape(w[++i]); continue; }
      if (c === '{') { const end = w.indexOf('}', i); if (end < 0) return null; const name = w.slice(i + 1, end).trim(); out += `(?:${(Object.hasOwn(PARAMETER, name) ? PARAMETER[name] : types?.get(name)) ?? '.*'})`; i = end; continue; }
      if (c === '(') { const end = w.indexOf(')', i); if (end < 0) return null; out += `(?:${reEscape(w.slice(i + 1, end).replace(/\\(.)/g, '$1'))})?`; i = end; continue; }
      out += reEscape(c);
    }
    return out;
  };
  const choice = (w) => {
    const alts = []; let cur2 = '', d = 0;
    for (let i = 0; i < w.length; i++) { const c = w[i]; if (c === '\\' && i + 1 < w.length) { cur2 += c + w[++i]; continue; } if (c === '(' || c === '{') d++; else if (c === ')' || c === '}') d--; if (c === '/' && !d) { alts.push(cur2); cur2 = ''; continue; } cur2 += c; }
    alts.push(cur2);
    const out = alts.map(piece);
    return out.some(x => x == null) ? null : alts.length > 1 ? `(?:${out.join('|')})` : out[0];
  };
  const body = words.map(w => (/^\s$/.test(w) ? reEscape(w) : choice(w)));
  if (body.some(x => x == null)) return null;
  try { return new RegExp(`^${body.join('')}$`); } catch { return null; }
}
// behave's "parse" pattern: {name}, {name:d}, {:w}; {{ and }} are braces.
function fromParse(p) {
  const TYPE = { d: '[-+]?\\d+', n: '[\\d,]+', f: NUMBER, F: NUMBER, e: NUMBER, g: NUMBER, w: '\\w+', W: '\\W+', s: '\\s+', S: '\\S+', l: '[a-z]+', u: '[A-Z]+' };
  let out = '';
  for (let i = 0; i < p.length; i++) {
    if (p.startsWith('{{', i) || p.startsWith('}}', i)) { out += reEscape(p[i]); i++; continue; }
    if (p[i] === '{') { const end = p.indexOf('}', i); if (end < 0) return null; const fmt = (p.slice(i + 1, end).split(':')[1] || '').trim(); out += `(?:${TYPE[fmt] ?? '.+?'})`; i = end; continue; }
    out += reEscape(p[i]);
  }
  return new RegExp(`^${out}$`);
}
// A regular expression of another language, as JavaScript reads it.
function fromRegex(src, flags = '', anchored = false) {
  let body = src.replace(/\\A/g, '^').replace(/\\[zZ]/g, '$').replace(/\\h/g, '[0-9a-fA-F]').replace(/\(\?P</g, '(?<');
  let more = flags.replace(/[gyx]/g, '');
  const inline = body.match(/^\(\?([imsx]+)\)/);
  if (inline) { body = body.slice(inline[0].length); more += inline[1].replace(/x/g, ''); }
  if (/x/.test(flags) || (inline && inline[1].includes('x'))) return null;
  if (anchored) body = `${body.startsWith('^') ? '' : '^'}${body}${/(?<!\\)\$$/.test(body) ? '' : '$'}`;
  try { return new RegExp(body, [...new Set(more)].join('')); } catch { return null; }
}
// The sentence pattern of a registration as a RegExp, or null when it cannot be read here.
function stepPattern({ text, kind, language, types = null }) {
  if (text == null) return null;
  if (kind === 'regex') return fromRegex(text.body, text.flags, language === 'cs' || language === 'py');
  if (kind === 'parse') return fromParse(text);
  if (kind === 'literal') return new RegExp(`^${reEscape(text)}$`);
  // A text that begins with ^ or ends with $ is meant as a regular expression (cucumber-jvm reads it so).
  if (/^\^|(?<!\\)\$$/.test(text)) return fromRegex(text, '', language === 'cs');
  // SpecFlow reads a text as a regular expression; Reqnroll a Cucumber Expression when it has {…}.
  if (language === 'cs' && !/\{\w*\}/.test(text)) return fromRegex(text, '', true);
  return fromExpression(text, types);
}

// The lines of a file that register step definitions: [{ line, keyword, pattern (RegExp | null),
// at }]: 'here' when the line itself begins what is run, 'next' when the method below it does
// (an annotation, a decorator), 'name' when it names the function (`handler`).
export const STEP_REGISTRATION = /^[ \t]*(?:(?:Given|When|Then|And|But|Step|defineStep)\s*\(|(?:Given|When|Then|And|But)\s+(?:\/|%r|['"])|@(?:[\w.]+\.)?(?:Given|When|Then|And|But|given|when|then|step)\s*\(|\[(?:[\w.]+\.)?(?:Given|When|Then|StepDefinition)\b)/m;
const QUOTED = /^(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1/;
export function stepDefinitionsIn(path, text, types = null) {
  const ext = extOf(path);
  if (ext === '.feature' || ROBOT.test(ext) || !STEP_REGISTRATION.test(text)) return [];
  const lines = text.split(/\r?\n/), out = [];
  const spans = JS.test(ext) ? testSpans(lines, testsInCode(path, text)) : [];
  const bdd = /pytest_bdd/.test(text);
  let matcher = bdd ? 'literal' : 'parse';
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || commentLine(line) || line.length > 2000) return;
    if (ext === '.py') {
      const use = line.match(/^(?:\w+\.)?use_step_matcher\(\s*['"](\w+)['"]/);
      if (use) { matcher = use[1] === 're' ? 'regex' : 'parse'; return; }
      const m = line.match(/^@(?:\w+\.)?(given|when|then|step|Given|When|Then|Step)\s*\(\s*(.*)$/);
      if (!m) return;
      let arg = m[2], kind = matcher;
      const via = arg.match(/^parsers\.(\w+)\(\s*(.*)$/);
      if (via) { kind = via[1] === 're' ? 'regex' : via[1] === 'string' ? 'literal' : 'parse'; arg = via[2]; }
      const q = arg.match(/^([rRuUbB]{0,2})(['"])((?:\\.|(?!\2)[^\\\n\r])*)\2/);
      const body = q && !/^(['"])\1/.test(arg.slice(q[1].length)) ? (/r/i.test(q[1]) ? q[3] : q[3].replace(/\\(["'\\])/g, '$1')) : null;
      out.push({ line: i + 1, keyword: m[1][0].toUpperCase() + m[1].slice(1), at: 'next', pattern: body == null ? null : stepPattern({ text: kind === 'regex' ? { body, flags: '' } : body, kind, language: 'py' }) });
      return;
    }
    if (ext === '.cs') {
      if (!/^\[/.test(line)) return;
      for (const m of line.matchAll(/(?:^\[|,)\s*(?:[\w.]+\.)?(Given|When|Then|StepDefinition)(?:Attribute)?\s*\(\s*(@?)"((?:""|\\.|[^"\\])*)"/g)) out.push({ line: i + 1, keyword: m[1] === 'StepDefinition' ? 'Step' : m[1], at: 'next', pattern: stepPattern({ text: m[2] ? m[3].replace(/""/g, '"') : m[3].replace(/\\(["\\])/g, '$1'), language: 'cs', types }) });
      return;
    }
    if (JVM.test(ext)) {
      const a = line.match(/^@(?:[\w.]+\.)?(Given|When|Then|And|But)\s*\(\s*(?:value\s*=\s*)?(.*)$/);
      const l = !a && line.match(/^(Given|When|Then|And|But)\s*\(\s*(.*)$/);
      const m = a || l;
      if (!m) return;
      const groovy = m[2].match(/^~\/((?:\\.|[^/\\])+)\//);
      const q = !groovy && m[2].match(/^"((?:\\.|[^"\\])*)"/);
      if (!a && !groovy && !(q && /^\s*(?:,|\)\s*\{)/.test(m[2].slice(q[0].length)))) return;
      out.push({ line: i + 1, keyword: m[1], at: a ? 'next' : 'here', pattern: groovy ? fromRegex(groovy[1]) : q ? stepPattern({ text: q[1].replace(/\\(["\\])/g, '$1'), language: 'jvm', types }) : null });
      return;
    }
    if (ext === '.rb') {
      const m = line.match(/^(Given|When|Then|And|But|Step)\s*\(?\s*(\/(?:\\.|[^/\\])+\/[a-z]*|%r(?:\{(?:\\.|[^}\\])*\}|\((?:\\.|[^)\\])*\)|\[(?:\\.|[^\]\\])*\]|!(?:\\.|[^!\\])*!|\|(?:\\.|[^|\\])*\|)[a-z]*|(['"])(?:\\.|(?!\3)[^\\])*\3)\s*\)?\s*(?:do\b|\{)/);
      if (!m) return;
      const src = m[2], rx = src.match(/^\/((?:\\.|[^/\\])+)\/([a-z]*)$/) || src.match(/^%r.((?:\\.|[^\\])*).([a-z]*)$/);
      // (Ruby's m is JavaScript's s: a dot that matches a line break.)
      out.push({ line: i + 1, keyword: m[1], at: 'here', pattern: rx ? fromRegex(rx[1], rx[2].replace(/m/g, 's')) : stepPattern({ text: src.slice(1, -1).replace(/\\(["'\\])/g, '$1'), language: 'rb', types }) });
      return;
    }
    if (!JS.test(ext)) return;
    if (spans.some(([from, end]) => from < i + 1 && i + 1 <= end)) return;
    const deco = line.match(/^@(given|when|then)\s*\(\s*(.*)$/);
    const m = deco || line.match(/^(Given|When|Then|And|But|Step|defineStep)\s*\(\s*(.*)$/);
    if (!m) return;
    // The sentence may stand on the lines below: Then(\n  'I see …',\n  Then_I_see,\n);
    const rest = m[2] || lines.slice(i + 1, i + 5).map(x => x.trim()).join(' ');
    let pattern = null, after = null;
    const lit = rest.match(/^\/((?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\[\n])+)\/([a-z]*)/);
    const q = !lit && rest.match(QUOTED);
    if (lit) { pattern = fromRegex(lit[1], lit[2]); after = rest.slice(lit[0].length); }
    else if (q) { pattern = q[1] === '`' && q[2].includes('${') ? null : stepPattern({ text: q[2].replace(/\\(["'`\\])/g, '$1'), language: 'js', types }); after = rest.slice(q[0].length); }
    else if (!/^[A-Za-z_$][\w$.]*\s*,/.test(rest)) return;          // When(mock.get()): no sentence, no registration
    const keyword = m[1][0].toUpperCase() + m[1].slice(1);
    if (deco) { out.push({ line: i + 1, keyword, at: 'next', pattern }); return; }
    const named = after != null && after.match(/^\s*,\s*(?!async\b|function\b)([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*(?:\)|,\s*(?:\)|\{|$))/);
    if (named) out.push({ line: i + 1, keyword, at: 'name', handler: named[1].split('.').pop(), pattern });
    else out.push({ line: i + 1, keyword, at: 'here', pattern });
  });
  return out;
}

// The lines that read as assertions and say nothing of their own: line → the lines asked in its
// place, or null for none.
//   - .should(($el) => { … }) or .and(…), whose function asserts on lines of its own: those lines
//     are its assertions (Cypress runs the function again until they hold), and they are asked in
//     its place (account.js asks the wrapper when none of them is asked in the same part);
//   - what CodeceptJS tries, tryTo(() => I.seeElement(…)): a condition, which gives false and fails
//     nothing. Only a line that asserts by CodeceptJS's words alone: an expect or an assert(…) of
//     the usual kind is asked wherever it stands, as it always was. (retryTo(…) is no condition: it
//     fails the test when the last try fails.)
const SHOULD_FUNCTION = /\.(?:should|and)\(\s*(?:async\s*)?(?:\([^()]*\)\s*(?::[^=()]*)?=>|function\b|[A-Za-z_$][\w$]*\s*=>)/;
const TRIED = /(?<![\w$.])tryTo\s*\(/;
// The calls whose brackets are open where a line begins, from the inside out ('' for a block).
function enclosingCalls(lines, i, most = 80) {
  const out = [];
  let depth = 0;
  for (let k = i - 1; k >= 0 && i - k <= most; k--) {
    const t = cleaned(lines[k].slice(0, 2000));
    if (!t || commentLine(t)) continue;
    for (let j = t.length - 1; j >= 0; j--) {
      const c = t[j];
      if (c === ')' || c === '}' || c === ']') depth++;
      else if (c === '(' || c === '{' || c === '[') { if (depth > 0) depth--; else out.push(c === '(' ? (t.slice(0, j).match(/([A-Za-z_$][\w$]*)\s*$/) || [])[1] || '' : ''); }
    }
  }
  return out;
}
// The line without what it tries: tryTo(…) taken out.
function untried(raw) {
  let t = cleaned(raw);
  for (let n = 0; n < 10; n++) {
    const at = t.search(TRIED);
    if (at < 0) break;
    let d = 0, e = t.indexOf('(', at);
    for (; e < t.length; e++) { if (t[e] === '(') d++; else if (t[e] === ')' && --d === 0) break; }
    t = t.slice(0, at) + t.slice(e + 1);
  }
  return t;
}
// What stands on the line after the bracket `level` levels out closes (0: the innermost one open where
// the line begins), or null when it does not close on the line.
function afterClosing(raw, level) {
  const t = cleaned(raw);
  let depth = 0, closed = 0;
  for (let j = 0; j < t.length; j++) {
    const c = t[j];
    if (c === '(' || c === '{' || c === '[') depth++;
    else if (c === ')' || c === '}' || c === ']') { if (depth > 0) depth--; else if (++closed > level) return t.slice(j + 1); }
  }
  return null;
}
// Does the line assert by the usual words, those the checker read before it knew CodeceptJS?
const assertsByUsualWords = (raw) => { const line = withoutTitle(raw.trim()); return ASSERTION.some(re => re.test(line)); };
export function notOwnAssertions(path, text) {
  const out = new Map(), ext = extOf(path), lines = text.split(/\r?\n/);
  if (!JS.test(ext)) return out;
  // (tryTo is CodeceptJS's: elsewhere a function of that name may well fail the test.)
  const words = assertionWordsOf(path, text), tried = !!words?.codecept && TRIED.test(text);
  lines.forEach((raw, i) => {
    if (raw.length > 2000) return;
    if (tried && isAssertion(raw, path, words) && !assertsByUsualWords(raw)) {
      if (TRIED.test(raw) && !isAssertion(untried(raw), path, words)) { out.set(i + 1, null); return; }
      const open = enclosingCalls(lines, i), level = open.indexOf('tryTo');
      if (level >= 0) { const rest = afterClosing(raw, level); if (rest == null || !isAssertion(rest, path, words)) { out.set(i + 1, null); return; } }
    }
    if (!SHOULD_FUNCTION.test(raw) || !isAssertion(raw, path)) return;
    if (isAssertion(raw.slice(0, raw.search(SHOULD_FUNCTION)).trim(), path)) return;
    const end = blockEnd(lines, i);
    if (!end || end - 1 <= i) return;
    const inner = [];
    for (let k = i + 1; k < end; k++) if (isAssertion(lines[k], path)) inner.push(k + 1);
    if (inner.length) out.set(i + 1, inner);
  });
  return out;
}

// The spans of a file's tests, [from, end], from the call that begins with the title (JavaScript).
function testSpans(lines, tests) {
  const at = tests.map(t => t.line).sort((a, b) => a - b);
  return at.map((from, k) => { const open = cleaned(lines[from - 1]).search(/\(\s*(?:""|$)/); return [from, open < 0 ? null : blockEnd(lines, from - 1, open, (at[k + 1] || lines.length + 1) - 1)]; }).filter(([, end]) => end != null);
}

// The sentences each scenario of a .feature says, with the line each stands on: those of the
// Background (of the feature, and of the Rule it is in), then its own; in a Scenario Outline, once for each row of its Examples. Rows
// past ROWS_MOST are not read: they stand there as { line, past, rows } (the first of them, how many,
// the lines of all).
// null when the file is written in another language than English.
const SENTENCE_MOST = 4000;
export const ROWS_MOST = 1000;
export function sentencesOf(text) {
  const lines = text.split(/\r?\n/);
  const lang = (lines.slice(0, 8).join('\n').match(/^\s*#\s*language\s*:\s*([\w-]+)/m) || [])[1];
  if (lang && !/^en(?:$|-)/i.test(lang)) return null;
  const scenarios = [];
  let block = null, doc = null, featureBg = [], ruleBg = null;
  const cells = (l) => l.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
  lines.forEach((raw, i) => {
    const l = raw.trim();
    if (doc) { if (l.startsWith(doc)) doc = null; return; }
    if (/^(?:"""|```)/.test(l)) { doc = l.slice(0, 3); return; }
    if (!l || l.startsWith('#') || l.startsWith('@')) return;
    const h = l.match(/^(Feature|Rule|Background|Scenario Outline|Scenario Template|Scenario|Examples|Example|Scenarios):/);
    if (h) {
      const k = h[1];
      if (k === 'Feature') block = null;
      else if (k === 'Rule') { ruleBg = []; block = null; }
      else if (k === 'Background') block = { into: ruleBg || featureBg };
      else if (k === 'Examples' || k === 'Scenarios') block = block && block.scenario ? { scenario: block.scenario, head: null } : null;
      else { const s = { line: i + 1, own: [], bg: [featureBg, ruleBg], rows: [] }; scenarios.push(s); block = { scenario: s, steps: s.own }; }
      return;
    }
    if (l.startsWith('|')) { if (block && block.scenario && !block.steps) { if (!block.head) block.head = cells(l); else { const row = cells(l); block.scenario.rows.push({ line: i + 1, cells: Object.fromEntries(block.head.map((n, k) => [n, row[k] ?? ''])) }); } } return; }
    // (The line is trimmed already: what follows the keyword is the sentence, read in one pass.)
    const m = l.match(/^(Given|When|Then|And|But|\*)\s+(\S.*)$/);
    if (!m || !block) return;
    const said = { text: m[2].slice(0, SENTENCE_MOST + 1), line: i + 1 };
    if (block.into) block.into.push(said); else if (block.steps) block.steps.push(said);
  });
  const out = new Map();
  for (const s of scenarios) {
    const all = [...s.bg[0], ...(s.bg[1] || []), ...s.own];
    const rows = s.rows.slice(0, ROWS_MOST).map(r => r.cells);
    const said = !rows.length ? all : all.flatMap(x => (/<[^<>]+>/.test(x.text) ? [...new Set(rows.map(r => x.text.replace(/<([^<>]+)>/g, (y, n) => (Object.hasOwn(r, n) ? r[n] : y))))].map(text => ({ text, line: x.line })) : [x]));
    if (s.rows.length > ROWS_MOST) said.push({ text: '', line: s.rows[ROWS_MOST].line, past: s.rows.length - ROWS_MOST, rows: s.rows.slice(ROWS_MOST).map(r => r.line) });
    out.set(s.line, said);
  }
  return out;
}

/**
 * The parts of a file, in its order: [{ kind: 'test' | 'hook' | 'helper' | 'top', name, from, to }]
 * (line numbers, both ends included). A part ends where the next one begins.
 */
export function partsOf(path, text) {
  const ext = extOf(path), lines = text.split(/\r?\n/);
  const tests = testsInCode(path, text);
  const starts = new Map(tests.map(t => [t.line, { kind: 'test', name: t.test }]));
  // What is defined inside a test belongs to it: in JavaScript up to where the test's brackets
  // close, in Python while the lines stand deeper than its def. So does a function a hook or a
  // helper keeps to itself (const x = () => …, function x() …). A method or a callback it hands
  // on ({ validate: () => … }) is a part of its own, `within` the helper, and what follows it
  // inside the helper is the helper's again (a part that `continues` it).
  const js = JS.test(ext), testEnd = new Map(js ? testSpans(lines, tests) : []);
  const steps = stepDefinitionsIn(path, text), here = new Map(steps.filter(d => d.at === 'here').map(d => [d.line, d]));
  let inside = 0, def = null, last = null;
  const open = [];    // the helpers and hooks whose brackets are still open: { from, end, kind, name }
  const indent = (l) => l.match(/^\s*/)[0].replace(/\t/g, '    ').length;
  lines.forEach((raw, i) => {
    const n = i + 1, line = raw.trim();
    if (!line || commentLine(line)) return;
    if (ext === '.py') { if (def != null && indent(raw) <= def) def = null; if (def != null) return; }
    while (open.length && open[open.length - 1].end < n) open.pop();
    const holder = open[open.length - 1];
    if (starts.has(n)) { if (n > inside) inside = testEnd.get(n) || 0; last = { from: n, end: testEnd.get(n) || 0 }; if (ext === '.py' && /^(?:async\s+)?def\b/.test(line)) def = indent(raw); return; }
    if (n <= inside) return;
    let start = null;
    if (HOOK.test(line)) start = { kind: 'hook', name: line.slice(0, 40) };
    else if (ROBOT.test(ext)) { if (/^\S/.test(raw) && !/^(?:#|\*\*\*)/.test(raw) && robotSection(lines, i) === 'keywords') starts.set(i + 1, { kind: 'helper', name: line }); return; }
    // A step definition written where it is registered: named by its line, which no call can say.
    else if (here.has(i + 1)) { const d = here.get(i + 1); start = { kind: 'helper', name: `step ${line.slice(0, 120)}`, step: { keywords: [d.keyword], patterns: [d.pattern] } }; }
    else {
      const name = definedIn(ext, line, raw) || (JS.test(ext) ? overLines(lines, i) : null);
      // A Playwright fixture with { auto: true } runs for every test, which names it nowhere: a hook.
      const end = name && js && /^\w+\s*:\s*\[/.test(line) ? blockEnd(lines, i) : null;
      if (end && /\bauto\s*:\s*true\b/.test(lines.slice(Math.max(i, end - 3), end).join(' '))) start = { kind: 'hook', name };
      else if (name) start = { kind: 'helper', name };
    }
    if (!start) {
      // Back in the helper after a part within it closed: the lines are the helper's again.
      if (js && holder && last && last.from !== holder.from && last.end && last.end < n && !/^[\s)}\];,]*$/.test(line)) { starts.set(n, { kind: holder.kind, name: holder.name, continues: holder.from }); last = { from: n, end: holder.end }; }
      return;
    }
    if (js && holder && /^(?:(?:const|let|var)\s+[\w$]+\s*(?::[^=]+)?=|(?:async\s+)?function\b)/.test(line)) return;
    if (js && holder) start.within = holder.from;
    starts.set(n, start);
    if (js) { const end = blockEnd(lines, i) || 0; open.push({ from: n, end, kind: start.kind, name: start.name }); last = { from: n, end }; }
    if (ext === '.py' && /^(?:async\s+)?def\b/.test(line)) def = indent(raw);
  });
  // An annotation or a decorator gives the method below it its sentence.
  for (const d of steps.filter(x => x.at === 'next')) {
    const at = [...starts.keys()].filter(n => n > d.line && n <= d.line + 8).sort((a, b) => a - b)[0];
    const s = at && starts.get(at);
    if (s && s.kind === 'helper') { s.step ||= { keywords: [], patterns: [] }; s.step.keywords.push(d.keyword); s.step.patterns.push(d.pattern); }
  }
  const at = [...starts.keys()].sort((a, b) => a - b);
  const out = at.length && at[0] > 1 ? [{ kind: 'top', name: '', from: 1, to: at[0] - 1 }] : at.length ? [] : [{ kind: 'top', name: '', from: 1, to: lines.length }];
  at.forEach((from, k) => out.push({ ...starts.get(from), from, to: (at[k + 1] || lines.length + 1) - 1 }));
  return out;
}

// The names a part calls. Robot calls by words, everything else by `name(`.
const ACTOR_STEP = /^(?:see|dontSee|grab|expect|wait)\w*$|^(?:amOnPage|click|clickLink|doubleClick|rightClick|forceClick|forceRightClick|fillField|appendField|clearField|checkOption|uncheckOption|selectOption|attachFile|pressKey|pressKeyDown|pressKeyUp|type|moveCursorTo|dragAndDrop|dragSlider|focus|blur|scrollTo|scrollIntoView|scrollPageToTop|scrollPageToBottom|switchTo|switchToNextTab|switchToPreviousTab|closeCurrentTab|closeOtherTabs|openNewTab|refreshPage|resizeWindow|executeScript|executeAsyncScript|saveScreenshot|saveElementScreenshot|say|usePlaywrightTo|usePuppeteerTo|useWebDriverTo|setCookie|clearCookie|makeApiRequest|mockRoute|stopMockingRoute|amAcceptingPopups|acceptPopup|amCancellingPopups|cancelPopup|haveRequestHeaders|sendGetRequest|sendPostRequest|sendPutRequest|sendPatchRequest|sendDeleteRequest|amInPath|handleDownloads|startRecordingTraffic|stopRecordingTraffic|flushNetworkTraffics)$/;
const spoken = (s) => s.toLowerCase().replace(/[\s_]+/g, '');
// `actor`: where the names of CodeceptJS's own steps called on I go (callsOf gives them back when the
// code defines a step of its own of that name, in actor({ … })).
function calledIn(ext, text, actor = null) {
  if (ROBOT.test(ext)) return new Set(text.split(/\r?\n/).flatMap(l => l.trim().replace(/^\$\{[^}]+\}\s*=?\s*/, '').split(/\s{2,}|\t/)).filter(Boolean).map(spoken));
  const out = new Set();
  // CodeceptJS (`actor`, given for its files): I.see(…), I.click(…) are the framework's own steps,
  // which run a helper of the code only where a step of its own (actor) has that name.
  for (const m of text.matchAll(/(?<![\w$])([A-Za-z_]\w*[?!]?)\s*(?:<[\w, ]+>)?\(/g)) { if (actor && JS.test(ext) && ACTOR_STEP.test(m[1]) && /(?<![\w$.])I\.\s*$/.test(text.slice(Math.max(0, m.index - 4), m.index))) actor.add(m[1]); else out.add(m[1]); }
  if (ext === '.rb') for (const m of text.matchAll(/(?:^|[\s.(])([a-z_]\w*[?!]?)(?=\s|$)/gm)) out.add(m[1]);
  // A fixture is called by naming it as a parameter: def test_a(page, cart), and in JavaScript what
  // a test or another fixture takes apart, async ({ page, cart }) => … (Playwright's test.extend).
  if (ext === '.py') for (const m of text.matchAll(/def\s+\w+\s*\(([^)]*)\)/g)) for (const p of m[1].split(',')) out.add(p.trim().split(/[:=\s]/)[0]);
  if (JS.test(ext)) for (const m of text.matchAll(/\(\s*\{([^{}()]*)\}\s*(?::\s*(?:\{[^{}()]*\}|[\w$.<>[\] |]+))?\s*(?:,[^(){}]*)?\)\s*(?::[^=;{}()]*)?=>|\bfunction\b[^({]*\(\s*\{([^{}()]*)\}/g)) for (const p of (m[1] ?? m[2]).split(',')) { const n = p.trim().replace(/^\.\.\./, '').split(/[\s:=]/)[0]; if (/^[A-Za-z_$][\w$]*$/.test(n)) out.add(n); }
  return out;
}

/**
 * Who calls what: for every test, the helpers it reaches (through others too). A helper
 * whose name several files define is reached by whoever calls the name, and `sure` is false.
 * files: [{ path, text }] → { parts: Map path → parts, reach(path, part) → Map helperId → sure, helpers: Map helperId → { path, part, name } }
 */
// What a JavaScript file imports by a relative path, and where such a path leads.
export const RELATIVE_IMPORT = /(?:\bfrom\s*|\brequire\s*\(\s*|\bimport\s*\(\s*|^\s*import\s+)(['"`])(\.{1,2}\/[^'"`\n]+)\1/gm;
export const JS_ENDINGS = ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts'];
export const joinPath = (dir, rel) => { const out = []; for (const x of `${dir}/${rel}`.split('/')) { if (x === '..') out.pop(); else if (x && x !== '.') out.push(x); } return out.join('/'); };

// The files CodeceptJS gives a test or a page object by name (include: { cartPage: './pages/cart.js' }
// in its configuration, taken as ({ I, cartPage }) or inject()): name → path.
const CODECEPT_CONFIG = /(?:^|\/)codecept\.(?:conf\.[cm]?[jt]s|json)$/;
export function codeceptIncludes(files) {
  const out = new Map(), known = new Set(files.map(f => f.path));
  for (const f of files) if (CODECEPT_CONFIG.test(f.path)) {
    const block = f.text.match(/["']?include["']?\s*:\s*\{([^{}]{0,4000})\}/);
    if (!block) continue;
    const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '';
    for (const m of block[1].matchAll(/(['"]?)([A-Za-z_$][\w$]*)\1\s*:\s*(['"`])([^'"`\n]+)\3/g)) {
      const at = joinPath(dir, m[4]);
      const hit = [at, ...JS_ENDINGS.map(e => `${at}.${e}`), ...JS_ENDINGS.slice(0, 4).map(e => `${at}/index.${e}`)].find(c => known.has(c));
      if (hit) out.set(m[2], hit);
    }
  }
  return out;
}
const CLASS_LINE = /^\s*(?:export\s+)?(?:default\s+)?(?:(?:public|private|protected|internal|abstract|static|final|sealed|open|data|partial)\s+)*class\s+([A-Za-z_$][\w$]*)/;

/**
 * more.includes: what codeceptIncludes says, of all the code. more.extra: the paths of the files that
 * only this checker reads (the one before it did not): what they define of a name that the other
 * files define once does not make a call of that name unsure.
 */
export function callsOf(files, more = {}) {
  const parts = new Map(), helpers = new Map(), byName = new Map(), calls = new Map(), registered = [], actorCalls = new Map();
  const extra = more.extra || new Set();
  const keyOf = (ext, name) => (ROBOT.test(ext) ? spoken(name) : name);
  const types = parameterTypesOf(files), partById = new Map(), linesOfFile = new Map();
  for (const f of files) {
    const ext = extOf(f.path), lines = f.text.split(/\r?\n/), mine = partsOf(f.path, f.text);
    parts.set(f.path, mine); linesOfFile.set(f.path, lines);
    for (const p of mine) {
      const id = `${f.path}:${p.from}`;
      partById.set(id, p);
      // The first line names the part itself; what it is given there is called all the same. (A
      // sentence of a .feature runs the step definitions it matches, below; what reads as a call in
      // its words is read too, as it always was.)
      const actor = CODECEPT_FILE.test(f.text) ? new Set() : null;
      calls.set(id, calledIn(ext, lines.slice(p.from - 1, p.to).join('\n'), actor));
      if (actor?.size) actorCalls.set(id, actor);
      // (Its own name called below the first line is called: a method that hands on to another of
      // its name, this.checkout.confirm() in confirm().)
      if (p.kind === 'helper') { if (ROBOT.test(ext) || ext === '.rb' || !new RegExp(`(?<![\\w$])${reEscape(p.name)}\\s*(?:<[\\w, ]+>)?\\(`).test(lines.slice(p.from, p.to).join('\n'))) calls.get(id).delete(p.name); helpers.set(id, { path: f.path, part: p, name: p.name }); if (p.continues) continue; const key = keyOf(ext, p.name); if (!byName.has(key)) byName.set(key, []); byName.get(key).push(id); }
    }
    for (const d of stepDefinitionsIn(f.path, f.text, types)) registered.push({ ...d, path: f.path });
  }
  // I.addProduct() runs the step of that name a CodeceptJS actor({ … }) defines.
  const actorFiles = new Set(files.filter(f => /\bactor\s*\(/.test(f.text)).map(f => f.path));
  for (const [id, names] of actorCalls) for (const n of names) if ((byName.get(n) || []).some(h => actorFiles.has(helpers.get(h).path))) calls.get(id).add(n);
  // The step definitions: what each runs (its part, the method below it, the function it names).
  const steps = { parts: new Set(), keywords: new Map(), unread: new Set(), unlinked: [], sentences: new Map() };
  const definitions = registered.map((d) => {
    const own = parts.get(d.path) || [];
    const p = d.at === 'here' ? own.find(x => x.from === d.line) : d.at === 'next' ? own.find(x => x.kind === 'helper' && x.from > d.line && x.from <= d.line + 8) : null;
    const targets = d.at === 'name' ? byName.get(d.handler) || [] : p ? [`${d.path}:${p.from}`] : [];
    for (const t of targets) { steps.parts.add(t); if (!steps.keywords.has(t)) steps.keywords.set(t, new Set()); steps.keywords.get(t).add(d.keyword); if (!d.pattern) steps.unread.add(t); }
    return { ...d, targets };
  }).filter(d => d.pattern && d.targets.length);
  // Each scenario runs, surely, every step definition its sentences match as the checker reads them,
  // whatever their kind, and every function of the name one of them names: where a framework would
  // run only one of them (behave the first, SpecFlow the one of the sentence's kind), the checker
  // cannot be sure it reads which as the framework does, and asks all of them.
  const direct = new Map(), matched = new Map();
  // (A sentence longer than any a person writes is matched with none, and named: a pattern of the code
  // could take minutes over it.)
  const runs = (text) => {
    if (!matched.has(text)) matched.set(text, [...new Set((text.length > SENTENCE_MOST ? [] : definitions.filter(d => d.pattern.test(text))).flatMap(d => d.targets))]);
    return matched.get(text);
  };
  for (const f of files) if (extOf(f.path) === '.feature') {
    const said = sentencesOf(f.text);
    for (const p of parts.get(f.path)) if (p.kind === 'test') {
      const id = `${f.path}:${p.from}`, to = new Map(), list = [];
      if (!said) { steps.unlinked.push({ path: f.path, line: p.from, text: '', scenario: p.from }); continue; }
      for (const x of said.get(p.from) || []) {
        if (x.past) { steps.unlinked.push({ path: f.path, line: x.line, text: '', scenario: p.from, past: x.past, rows: x.rows }); continue; }
        const targets = runs(x.text);
        if (!targets.length) steps.unlinked.push({ path: f.path, line: x.line, text: x.text.slice(0, 200), scenario: p.from });
        for (const t of targets) to.set(t, true);
        list.push({ line: x.line, targets });
      }
      direct.set(id, to); steps.sentences.set(id, list);
    }
  }
  // What runs with a helper: the rest of it after a part within it, and a callback within it
  // that nothing calls by its name (cy.session(id, …, { validate: () => … })).
  const called = new Set([...calls.values()].flatMap(c => [...c]));
  const inner = new Map();
  for (const [path, mine] of parts) for (const p of mine) {
    const holder = p.continues ?? p.within;
    if (holder == null || (p.continues == null && called.has(keyOf(extOf(path), p.name)))) continue;
    const id = `${path}:${holder}`;
    if (!inner.has(id)) inner.set(id, []);
    inner.get(id).push(`${path}:${p.from}`);
  }
  // What a JavaScript file imports by a relative path: of a name several files define, the one of
  // the file it imports is the one it calls, when it imports one of them alone (and defines none).
  const texts = new Map(files.map(f => [f.path, f.text])), imports = new Map();
  const importedBy = (path) => {
    if (!imports.has(path)) {
      const out = new Set(), dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
      if (JS.test(extOf(path))) for (const m of (texts.get(path) || '').matchAll(RELATIVE_IMPORT)) { const at = joinPath(dir, m[2]); const hit = [at, at.replace(/\.js$/, '.ts'), ...JS_ENDINGS.map(e => `${at}.${e}`), ...JS_ENDINGS.slice(0, 4).map(e => `${at}/index.${e}`)].find(c => texts.has(c)); if (hit) out.add(hit); }
      imports.set(path, out);
    }
    return imports.get(path);
  };
  // Of several methods of one name, the one a part calls: of the class its receiver is made from
  // (const cart = new CartPage(page); cart.verify(), new CartPage(page).verify(), this.verify()),
  // or of the file CodeceptJS gives under the receiver's name (({ I, cartPage }) => cartPage.verify()).
  // A call whose receiver cannot be read so tells nothing.
  const classes = new Map();
  const classAt = (path, line) => { const key = `${path}:${line}`; if (!classes.has(key)) { const l = linesOfFile.get(path) || []; let found = null; for (let k = Math.min(line, l.length) - 1; k >= 0 && line - k < 5000; k--) { const m = l[k].length < 2000 && l[k].match(CLASS_LINE); if (m) { found = m[1]; break; } } classes.set(key, found); } return classes.get(key); };
  const made = new Map();
  const madeFrom = (path, name) => {
    const key = `${path} ${name}`;
    if (made.has(key)) return made.get(key);
    const t = texts.get(path) || '', n = reEscape(name), found = new Set();
    for (const m of t.matchAll(new RegExp(`(?<![\\w$])${n}\\s*(?::\\s*([A-Z][\\w$]*)\\b|=\\s*(?:await\\s+)?(?:new\\s+)?([A-Z][\\w$]*)\\s*[(<])`, 'g'))) found.add(m[1] || m[2]);
    for (const m of t.matchAll(new RegExp(`\\b([A-Z][\\w$]*)(?:<[^<>;=()\\n]*>)?\\s+${n}\\s*[=;,)]`, 'g'))) found.add(m[1]);
    made.set(key, found.size === 1 ? [...found][0] : null);
    return made.get(key);
  };
  const resolved = new Map();
  const receivedBy = (id, name, found) => {
    const key = `${id} ${name}`;
    if (!resolved.has(key)) {
      const out = new Set(), p = partById.get(id), path = id.slice(0, id.lastIndexOf(':'));
      const text = p ? (linesOfFile.get(path) || []).slice(p.from - 1, p.to).join('\n') : '';
      const n = reEscape(name);
      for (const m of text.matchAll(new RegExp(`(?:\\bnew\\s+([A-Z][\\w$]*)\\s*\\([^()]*\\)|([A-Za-z_$][\\w$]*))\\s*\\.\\s*${n}\\s*[(<]`, 'g'))) {
        const r = m[2], file = r && more.includes?.get(r);
        const cls = m[1] || (r === 'this' || r === 'self' ? classAt(path, p.from) : file ? null : madeFrom(path, r));
        const hit = file ? found.filter(h => helpers.get(h).path === file) : cls ? found.filter(h => classAt(helpers.get(h).path, helpers.get(h).part.from) === cls) : [];
        if (hit.length === 1) out.add(hit[0]);
      }
      resolved.set(key, out);
    }
    return resolved.get(key);
  };
  const memo = new Map();
  const reach = (path, part) => {
    const start = `${path}:${part.from}`;
    if (memo.has(start)) return memo.get(start);
    const seen = new Map(), queue = [[start, true]];
    while (queue.length) {
      const [id, sure] = queue.pop();
      const go = (h, certain) => { if (seen.has(h) && (seen.get(h) || !certain)) return; seen.set(h, certain); queue.push([h, certain]); };
      const from = id.slice(0, id.lastIndexOf(':'));
      for (const name of calls.get(id) || []) {
        const found = byName.get(name) || [];
        const mine = found.length > 1 && !found.some(h => helpers.get(h).path === from) ? found.filter(h => importedBy(from).has(helpers.get(h).path)) : [];
        const which = found.length > 1 ? receivedBy(id, name, found) : null;
        // Of a name the files the checker read before define once, that one, as it was read then.
        const before = found.length > 1 && extra.size ? found.filter(h => !extra.has(helpers.get(h).path)) : [];
        for (const h of found) go(h, sure && (found.length === 1 || (before.length === 1 && before[0] === h) || (mine.length === 1 && mine[0] === h) || which.has(h)));
      }
      for (const [h, certain] of direct.get(id) || []) go(h, sure && certain);
      for (const h of inner.get(id) || []) go(h, sure);
    }
    memo.set(start, seen);
    return seen;
  };
  return { parts, helpers, reach, steps };
}

/**
 * What the names of the code stand for: name → [{ path, line, text }], each text what the name
 * is given or, for a helper, what its body holds. files: [{ path, text }], data: [[path, text]].
 */
export function definitionsOf(files, data = []) {
  const out = new Map();
  const add = (name, d) => { if (NOT_A_NAME.has(name)) return; let l = out.get(name); if (!l) out.set(name, l = []); if (l.length < 60) l.push({ ...d, text: d.text.slice(0, 900) }); };
  const GIVEN = /^(?:(?:export|default|public|private|protected|internal|static|final|readonly|const|let|var|val|def|override|async|get|declare)\s+)*(?:(?:[A-Za-z_][\w.]*(?:<[^=;]*>)?(?:\[\])?\??)\s+)?(?:this\.|self\.|cls\.)?["'`]?([A-Za-z_$][\w$]*)["'`]?\s*(?::\s*[A-Za-z_][\w<>[\]., |]*?)?\s*(?:=>|=(?![=>])|:(?!:))\s*(\S.*)$/;
  for (const f of files) {
    const ext = extOf(f.path), lines = f.text.split(/\r?\n/);
    for (const p of partsOf(f.path, f.text)) if (p.kind === 'helper' && !p.continues) add(ROBOT.test(ext) ? spoken(p.name) : p.name, { path: f.path, line: p.from, text: lines.slice(p.from - 1, Math.min(p.to, p.from + 24)).join('\n'), body: true });
    lines.forEach((raw, i) => {
      const line = raw.trim();
      if (!line || line.length > 2000 || commentLine(line) || importLine(line)) return;
      const at = { path: f.path, line: i + 1 };
      let m;
      if (/^(?:@(?:FindBy|FindBys|FindAll|iOS\w+|Android\w+)\b|\[FindsBy\b)/.test(line)) { const whole = lines.slice(i, i + 6).map(l => l.trim()).join(' '); if ((m = whole.match(/\b(\w+)\s*(?:;|\{\s*get)/))) add(m[1], { ...at, text: whole.slice(0, whole.indexOf(m[0]) + m[0].length) }); return; }
      if (ROBOT.test(ext)) { if ((m = raw.match(/^[$@&]\{\s*([\w ]+?)\s*\}\s*=?(?:\s{2,}|\t)(.+)$/))) add(m[1], { ...at, text: `"${m[2].replace(/"/g, ' ')}"` }); return; }
      if (ext === '.rb' && (m = line.match(/^(?:element|elements|section|sections)\s+:(\w+)\s*,\s*(.+)$/))) { add(m[1], { ...at, text: m[2] }); return; }
      if (!(m = line.match(GIVEN)) && !(m = line.match(/^(?:self|this)\.(\w+)\s*=\s*(\S.*)$/))) return;
      const opens = /[{([]\s*$/.test(m[2]);
      // What opens an object names its members, each of which has a line of its own.
      if (/^\{\s*$|^\(\)\s*=>\s*\{\s*$|^class\b|^function\b/.test(m[2])) return;
      add(m[1], { ...at, text: opens || /[,+(]\s*$/.test(line) ? statementAt(lines, i, f.path) : m[2] });
    });
  }
  for (const [path, text] of data) text.split(/\r?\n/).slice(0, 20000).forEach((raw, i) => {
    const m = raw.length < 2000 && raw.match(/^\s*["']?[\w.-]*?([A-Za-z_]\w*)["']?\s*[:=]\s*(\S.*)$/);
    if (m && !/^[{[]\s*$/.test(m[2])) add(m[1], { path, line: i + 1, text: /["'`]/.test(m[2]) ? m[2] : `"${m[2]}"` });
  });
  return out;
}

// The lines a line stands in: the heads of the blocks and chains around it, up to `top`.
export function headsOf(lines, i, top = 0) {
  const depth = (l) => l.match(/^\s*/)[0].replace(/\t/g, '    ').length;
  const out = [];
  let at = depth(lines[i] || ''), chain = /^\s*\./.test(lines[i] || '');
  for (let k = i - 1; k >= top && i - k < 400 && at > 0; k--) {
    const l = lines[k];
    if (!l.trim() || commentLine(l.trim())) continue;
    // The links of the chain before this one.
    if (chain && depth(l) === at && /^\s*\./.test(l)) { out.push(l); continue; }
    if (depth(l) >= at) continue;
    chain = /^\s*\./.test(l);
    at = depth(l);
    out.push(l);
  }
  return out;
}

// A statement that goes on over several lines, from the line it starts on: up to the line
// that ends it, or to the next link of a chain that is an assertion of its own.
export function statementAt(lines, i, path = '') {
  let text = lines[i].trim();
  const open = (t) => [...t.replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, '')].reduce((n, c) => n + (c === '(' || c === '[' || c === '{' ? 1 : c === ')' || c === ']' || c === '}' ? -1 : 0), 0);
  let depth = open(text);
  for (let k = i + 1; k < Math.min(i + 12, lines.length); k++) {
    const next = lines[k].trim();
    const goesOn = depth > 0 || /^\.(?:not\b|to[A-Z]\w*|to\.|resolves|rejects|is[A-Z]|contains|has[A-Z]|matches|startsWith|endsWith|doesNot)/.test(next);
    if (!goesOn || (depth <= 0 && isAssertion(next, path))) break;
    text += ` ${next}`; depth += open(next);
  }
  return text.slice(0, 2000);
}
