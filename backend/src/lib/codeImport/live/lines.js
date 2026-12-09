// FROZEN: the live checker's lines.js, as it was on 2026-12-04 (commit 3e3c9744b2533ce46eeb9df7b7409b6f050e183e).
// The checker (../account.js) runs this account beside its own and adds what this one asks and
// it does not: the new account asks at least what this one asks. Do not change this file except
// to keep it running.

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
const ASSERTION_RUBY = [/^(?:assert|refute)(?:_\w+)?\b/, /\.(?:should|should_not|to|not_to|to_not)\s+(?:have_|be_|eq\b|eql\b|include\b|match\b)/, /^(?:has_|have_)\w+\?/];
const ASSERTION_ROBOT = [/^(?:Element|Page|Location|Title|Text|Checkbox|List|Table|Textfield|Textarea|Radio Button|Alert|Current Frame|Get (?:Text|Title|Url|Element Count|Element States|Attribute|Property|Checkbox State))\b.*(?:\bShould\b|==|!=|\*=|\^=|\$=|~=|\bcontains\b|\bmatches\b|\bvalidate\b)/i,
  /^(?:Should|Run Keyword And Expect Error|Length Should|Lists? Should|Dictionary Should)\b/i];
// Lines that look like one and are not: the definition of a helper, a lambda's type, a throw.
const NOT_ASSERTION = [/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\b/, /^(?:public|private|protected|internal|static|async|override|def|fun|void|final)\b[^=;]*\)\s*(?:throws\s+[\w., ]+)?\s*[{:]?\s*$/, /^\w+\s*\([^)]*\)\s*(?::\s*[\w<>[\]| ]+)?\s*\{$/];
// The line that declares a test, without its title: it('.click() - clicks') clicks nothing.
const withoutTitle = (line) => { const m = line.length < 2000 && /^(?:it|test|specify|describe|context|suite|scenario|feature)\b(?:\.\w+)*\s*\(\s*(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/.exec(line); return m ? line.slice(m[0].length) : line; };
export function isAssertion(raw, path = '') {
  const line = withoutTitle(raw.trim());
  if (!line || commentLine(line) || importLine(line)) return false;
  const ext = extOf(path);
  if (ROBOT.test(ext)) return ASSERTION_ROBOT.some(re => re.test(line.replace(/^(?:\$\{\w+\}\s*=?\s+)/, '')));
  if (ext === '.feature') return false;
  if (NOT_ASSERTION.some(re => re.test(line))) return false;
  return ASSERTION.some(re => re.test(line)) || (ext === '.rb' && ASSERTION_RUBY.some(re => re.test(line)));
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
  ['a picture that is compared', [/percySnapshot\s*\(/, /visualSnapshot\s*\(/, /matchImageSnapshot\s*\(/, /\beyes\.check/, /compareSnapshot\s*\(/, /checkVisually\s*\(/, /\btakeSnapshot\s*\(/]],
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
      const m = line.match(/^(?:test|it|specify|fit|xit|xtest)(?:\.(?:only|skip|fixme|fail|slow|concurrent|failing))*(?:\.each\b.*?\)|\.for\b.*?\))?\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1/);
      if (m) { out.push({ test: m[2], line: i + 1 }); continue; }
      // test.each([ …over several lines… ])('adds %s', …
      const each = line.match(/^(?:\]\s*(?:as const)?\s*\)|`)\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1/);
      if (each) { for (let k = i - 1; k >= 0 && i - k < 400; k--) { const l = lines[k].trim(); if (/^(?:test|it|specify)(?:\.\w+)*\.(?:each|for)\s*(?:<[^>]*>)?\s*[(`]/.test(l)) { out.push({ test: each[2], line: i + 1 }); break; } if (/^(?:describe|context|suite)\b|^\}\);?$/.test(l)) break; } continue; }
      // The title on the next line: test(\n  'adds …', …
      if (/^(?:test|it|specify)(?:\.(?:only|skip|fixme))?\s*\(\s*$/.test(line)) { const n = (lines[i + 1] || '').trim().match(/^(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1/); if (n) out.push({ test: n[2], line: i + 1 }); }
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
      || line.match(/^(\w+)\s*[:=]\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*(?::\s*[\w<>[\]., |]+)?\s*=>)/);
  } else if (JVM.test(ext)) m = line.match(/^(?:@\w+(?:\([^)]*\))?\s+)*(?:(?:public|private|protected|internal|static|final|async|override|open|suspend|virtual|synchronized)\s+)+[\w<>[\],.? ]*?\b(\w+)\s*\([^;]*\)?\s*(?:throws\s+[\w., ]+)?\s*(?::\s*[\w<>?.]+)?\s*[{=]?\s*$/) || line.match(/^(?:override\s+)?(?:suspend\s+)?(?:fun|def|func)\s+(?:`[^`]+`|(\w+))\s*[(<]/);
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
const HOOK = /^(?:test\.)?(?:beforeEach|beforeAll|before|afterEach|afterAll|after|setup|teardown)\s*\(|^@(?:Before|After|BeforeEach|AfterEach|BeforeAll|AfterAll|BeforeMethod|AfterMethod|BeforeClass|AfterClass|BeforeSuite|AfterSuite|BeforeTest|AfterTest)\b|^\[(?:SetUp|TearDown|OneTimeSetUp|OneTimeTearDown|TestInitialize|TestCleanup)\b|^def\s+(?:setUp|tearDown|setup_method|teardown_method|setUpClass|tearDownClass)\b|^@pytest\.fixture\b|^(?:before|after)\s*(?:\(|do\b)|^(?:Suite|Test) (?:Setup|Teardown)\b|^\[(?:Setup|Teardown)\]/;

/**
 * The parts of a file, in its order: [{ kind: 'test' | 'hook' | 'helper' | 'top', name, from, to }]
 * (line numbers, both ends included). A part ends where the next one begins.
 */
export function partsOf(path, text) {
  const ext = extOf(path), lines = text.split(/\r?\n/);
  const starts = new Map(testsInCode(path, text).map(t => [t.line, { kind: 'test', name: t.test }]));
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || starts.has(i + 1) || commentLine(line)) return;
    if (HOOK.test(line)) { starts.set(i + 1, { kind: 'hook', name: line.slice(0, 40) }); return; }
    if (ROBOT.test(ext)) { if (/^\S/.test(raw) && !/^(?:#|\*\*\*)/.test(raw) && robotSection(lines, i) === 'keywords') starts.set(i + 1, { kind: 'helper', name: line }); return; }
    const name = definedIn(ext, line, raw) || (JS.test(ext) ? overLines(lines, i) : null);
    if (name) starts.set(i + 1, { kind: 'helper', name });
  });
  const at = [...starts.keys()].sort((a, b) => a - b);
  const out = at.length && at[0] > 1 ? [{ kind: 'top', name: '', from: 1, to: at[0] - 1 }] : at.length ? [] : [{ kind: 'top', name: '', from: 1, to: lines.length }];
  at.forEach((from, k) => out.push({ ...starts.get(from), from, to: (at[k + 1] || lines.length + 1) - 1 }));
  return out;
}

// The names a part calls. Robot calls by words, everything else by `name(`.
const spoken = (s) => s.toLowerCase().replace(/[\s_]+/g, '');
function calledIn(ext, text) {
  if (ROBOT.test(ext)) return new Set(text.split(/\r?\n/).flatMap(l => l.trim().replace(/^\$\{[^}]+\}\s*=?\s*/, '').split(/\s{2,}|\t/)).filter(Boolean).map(spoken));
  const out = new Set();
  for (const m of text.matchAll(/(?<![\w$])([A-Za-z_]\w*[?!]?)\s*(?:<[\w, ]+>)?\(/g)) out.add(m[1]);
  if (ext === '.rb') for (const m of text.matchAll(/(?:^|[\s.(])([a-z_]\w*[?!]?)(?=\s|$)/gm)) out.add(m[1]);
  // A fixture is called by naming it as a parameter.
  if (ext === '.py') for (const m of text.matchAll(/def\s+\w+\s*\(([^)]*)\)/g)) for (const p of m[1].split(',')) out.add(p.trim().split(/[:=\s]/)[0]);
  return out;
}

/**
 * Who calls what: for every test, the helpers it reaches (through others too). A helper
 * whose name several files define is reached by whoever calls the name, and `sure` is false.
 * files: [{ path, text }] → { parts: Map path → parts, reach(path, part) → Map helperId → sure, helpers: Map helperId → { path, part, name } }
 */
export function callsOf(files) {
  const parts = new Map(), helpers = new Map(), byName = new Map(), calls = new Map();
  const keyOf = (ext, name) => (ROBOT.test(ext) ? spoken(name) : name);
  for (const f of files) {
    const ext = extOf(f.path), lines = f.text.split(/\r?\n/), mine = partsOf(f.path, f.text);
    parts.set(f.path, mine);
    for (const p of mine) {
      const id = `${f.path}:${p.from}`;
      // The first line names the part itself; what it is given there is called all the same.
      calls.set(id, calledIn(ext, lines.slice(p.from - 1, p.to).join('\n')));
      if (p.kind === 'helper') { calls.get(id).delete(p.name); const key = keyOf(ext, p.name); helpers.set(id, { path: f.path, part: p, name: p.name }); if (!byName.has(key)) byName.set(key, []); byName.get(key).push(id); }
    }
  }
  const memo = new Map();
  const reach = (path, part) => {
    const start = `${path}:${part.from}`;
    if (memo.has(start)) return memo.get(start);
    const seen = new Map(), queue = [[start, true]];
    while (queue.length) {
      const [id, sure] = queue.pop();
      for (const name of calls.get(id) || []) {
        const found = byName.get(name) || [];
        for (const h of found) {
          const certain = sure && found.length === 1;
          if (seen.has(h) && (seen.get(h) || !certain)) continue;
          seen.set(h, certain); queue.push([h, certain]);
        }
      }
    }
    memo.set(start, seen);
    return seen;
  };
  return { parts, helpers, reach };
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
    for (const p of partsOf(f.path, f.text)) if (p.kind === 'helper') add(ROBOT.test(ext) ? spoken(p.name) : p.name, { path: f.path, line: p.from, text: lines.slice(p.from - 1, Math.min(p.to, p.from + 24)).join('\n'), body: true });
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
