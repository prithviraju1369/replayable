// Does a step do what the line of code it stands for does, and as strictly? Read from the two
// texts and from what the names in the line stand for, by the checker on the person's own
// computer (check.mjs). It says something only when it is plain: an exact comparison that
// became a part of one, a text that became "is shown", another value or another element than
// the one in the code, the opposite of what the code says. What it cannot read it lets pass:
// it finds carelessness, it proves nothing.
// Pure; it imports only the file's own reading (format.js), as the checker has it too.
import { runMakesUp } from './format.js';

const norm = (s) => String(s).replace(/\\(['"`\\/])/g, '$1').replace(/\s+/g, ' ').trim().toLowerCase();
// The texts and numbers written in a piece of code: "Saved", 42, /saved/i. A text with
// variables in it gives its fixed parts, which are only parts of a value.
function literals(code) {
  const out = [];
  // A key is no value: errors["locked_out"], data.get('user').
  const plain = code.replace(/(?<=[\w)\]])\[\s*(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1\s*\]/g, '[]').replace(/\.(?:get|getString|get_string|t|getProperty)\(\s*(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1\s*\)/g, '.get()');
  const rest = plain.replace(/(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1/g, (_, q, t) => {
    const parts = q === '`' ? t.split(/\$\{[^}]*\}/) : /%[sd]|\{\w*\}/.test(t) ? t.split(/%[sd]|\{\w*\}/) : [t];
    for (const part of parts) if (norm(part)) out.push({ text: norm(part), part: parts.length > 1 });
    return ' "" ';
  }).replace(/\/((?:\\.|[^/\\\n])+)\/[dgimsuy]*(?=[\s,).;]|$)/g, (_, t) => { out.push({ text: norm(t), part: false, pattern: true }); return ' '; });
  for (const m of rest.matchAll(/(?<![\w.$])-?\d+(?:\.\d+)?(?![\w.])/g)) out.push({ text: m[0], part: false, number: true });
  return out;
}
export const literalsOf = (code) => literals(code).map(l => l.text);
// Every text in quotation marks, whatever it is for.
const stringsOf = (code) => [...code.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map(m => m[2].replace(/\$\{[^}]*\}/g, ' '));
const namesIn = (code) => new Set([...code.replace(/(['"])(?:\\.|(?!\1)[^\\\n\r])*\1/g, ' ').matchAll(/[A-Za-z_$][\w$]*/g)].map(m => m[0]));
// Joined texts ("a" + name) are parts of a value too.
const joined = (code) => /(['"`])\s*\+|\+\s*(['"`])|%\s*\(|\.format\(|\bf["']|\$"/.test(code);

// What is between the parentheses that open at `from`.
export function between(code, from) {
  let depth = 0, quoteChar = null;
  for (let i = from; i < code.length; i++) {
    const c = code[i];
    if (quoteChar) { if (c === '\\') i++; else if (c === quoteChar) quoteChar = null; continue; }
    if (c === '"' || c === "'" || c === '`') quoteChar = c;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return code.slice(from + 1, i);
  }
  return code.slice(from + 1);
}

// want: what kind of statement; value: the code of what it compares with. `whole`: what it
// looks at stands in there too (assert a == "x").
const SAYS = (want, value = '', not = false, more = {}) => ({ want, not, literals: literalsOf(value), value, ...more });
const EXPECT = [
  // (WebdriverIO's …Containing compare a part: read before the exact ones they begin like.)
  [/^toContainText|^toHaveTextContaining|^toContain$|^toInclude|^toContainEqual|^toHaveElementTextContaining|^toHaveValueContaining|^toHaveTitleContaining|^toHaveUrlContaining/, 'contains'], [/^toHaveText|^toHaveExactText|^toHaveElementText$/, 'exact'],
  [/^toBe$|^toEqual|^toStrictEqual|^toBeEquivalentTo/, 'equal'], [/^toMatch$|^toMatchText/, 'pattern'],
  [/^toBeAttached|^toExist|^toBePresent|^toBeInTheDocument/, 'there'], [/^toBeVisible|^toBeDisplayed|^toBeInViewport/, 'shown'], [/^toBeHidden/, 'hidden'],
  [/^toHaveCount|^toHaveLength|^toBeElementsArrayOfSize/, 'count'], [/^toHaveValue|^toHaveInputValue/, 'exact'], [/^toHaveURL|^toHaveUrl$/, 'exact'], [/^toHaveUrlContaining/, 'contains'], [/^toHaveTitle/, 'exact'],
  [/^toBeEnabled/, 'enabled'], [/^toBeDisabled/, 'disabled'], [/^toBeChecked|^toBeSelected/, 'ticked'],
  [/^toBeGreaterThan|^toBeLessThan|^toBeCloseTo/, 'number'], [/^toHaveAttribute|^toHaveAttr$|^toHaveProp|^toHaveClass|^toContainClass|^toHaveCSS|^toHaveId/, 'attribute'], [/^toBeEmpty$/, 'empty'],
];
const SHOULD = [
  [/^have\.text$|^have\.value$|^eq$|^equal$|^eql$|^equals$|^deep\.equal$|^have\.html$/, 'exact'], [/^contain(?:\.text)?$|^include(?:\.text)?$|^include$/, 'contains'], [/^match$/, 'pattern'],
  [/^exist$/, 'there'], [/^be\.visible$/, 'shown'], [/^not\.exist$|^not\.be\.visible$|^be\.hidden$/, 'hidden'], [/^have\.length$|^have\.lengthOf$/, 'count'],
  [/^be\.(?:enabled|not\.disabled)$|^not\.be\.disabled$/, 'enabled'], [/^be\.disabled$|^not\.be\.enabled$/, 'disabled'], [/^be\.checked$|^be\.selected$/, 'ticked'], [/^have\.(?:attr|class|css|prop|id|data)$/, 'attribute'], [/^be\.empty$/, 'empty'],
  [/^(?:be|have\.length(?:Of)?)\.(?:of\.)?(?:gt|gte|lt|lte|greaterThan|lessThan|above|below|at\.least|at\.most|least|most|greaterThanOrEqual|lessThanOrEqual)$/, 'number'],
];
const of = (list, name) => (list.find(([re]) => re.test(name)) || [])[1] || null;
// More than, at least, less than, at most: which of them the name of a comparison says, and what
// "not" makes of it.
const SIDES = [[/(?:GreaterThanOrEqual|\bgte|\bleast)$/i, 'atLeast'], [/(?:LessThanOrEqual|\blte|\bmost)$/i, 'atMost'], [/(?:GreaterThan|\bgt|\babove)$/i, 'moreThan'], [/(?:LessThan|\blt|\bbelow)$/i, 'lessThan']];
const OTHER_SIDE = { moreThan: 'atMost', atMost: 'moreThan', atLeast: 'lessThan', lessThan: 'atLeast' };
const sideOf = (name, not = false) => { const side = (SIDES.find(([re]) => re.test(name)) || [])[1] || null; return side && not ? OTHER_SIDE[side] : side; };
// (expect(2).toBeLessThan(count) says it the other way round: not read.)
const numberFirst = (line) => /\bexpect\(\s*-?\d+(?:\.\d+)?\s*\)/.test(line);
// A yes or a no the code asks of an element: expect(await el.isChecked()).toBe(false).
const ASKS = [[/(?:isVisible|is_visible|isDisplayed|is_displayed|isDisplayedInViewport)$/, 'shown'], [/(?:isHidden|is_hidden)$/, 'hidden'], [/(?:isChecked|is_checked|isSelected|is_selected)$/, 'ticked'], [/(?:isEnabled|is_enabled)$/, 'enabled'], [/(?:isDisabled|is_disabled)$/, 'disabled'], [/(?:isExisting|isPresent)$/, 'there']];
const OPPOSITE = { shown: 'hidden', hidden: 'shown', enabled: 'disabled', disabled: 'enabled' };
// What `expect(` looks at, when that is one question of an element and nothing else.
function askedOf(line) {
  const at = line.search(/\bexpect\s*\(/);
  if (at < 0) return null;
  const m = between(line, line.indexOf('(', at)).trim().match(/\.([A-Za-z_]+)\s*\(\s*\)$/);
  return m ? (ASKS.find(([re]) => re.test(m[1])) || [])[1] || null : null;
}
// Which style, class or attribute a statement is about (`of`, `name`), and the code of its value.
const quoted = (code) => { const m = String(code ?? '').trim().match(/^(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1$/); return m && !/\$\{/.test(m[2]) ? m[2] : null; };
function attributeSaid(kind, args) {
  const of = { css: 'style', class: 'class', attr: 'attribute', id: 'id', prop: 'property', data: 'data' }[kind] || 'attribute';
  const named = of !== 'class' && of !== 'id';
  return { of, name: named ? quoted(args[0]) : null, given: (named ? args[1] : args[0]) ?? '' };
}
function answered(kind, yes) {
  if (kind === 'ticked') return SAYS('ticked', '', !yes);
  if (kind === 'there') return yes ? SAYS('there') : SAYS('hidden', '', false, { gone: true });
  return SAYS(yes ? kind : OPPOSITE[kind]);
}

const ADDRESS = /\b(?:url|URL|Url|currentUrl|current_url|getCurrentUrl|pathname|href|location)\b|toHaveURL|toHaveUrl|to_have_url|cy\.(?:url|location)\(|getUrl\(|Location Should/;
const about = (line) => (/pathname/.test(line) ? { about: 'path' } : /toHaveURL|toHaveUrl|to_have_url|cy\.url\(|cy\.location\(|current_url\b|[cC]urrentUrl\b|\bgetUrl\(|page\.url\(|browser\.getUrl|driver\.(?:url|Url)\b|^Location Should|\.url\(\)/.test(line) ? { about: 'address' } : /toHaveTitle|to_have_title|cy\.title\(|driver\.(?:title|Title)\b|getTitle\(|page\.title\(|^Title Should/.test(line) ? { about: 'title' } : {});

/** Everything a statement says: [{ want, not, literals, value, about? }]. Empty when it cannot be read from the line alone. */
export function readLines(code) {
  const line = String(code).trim();
  // Cypress: .should("have.text", "x").and("be.visible"): each link of the chain says something.
  const links = [...line.matchAll(/\.(?:should|and)\(\s*(['"])([^'"]+)\1\s*(,?)/g)];
  if (links.length) {
    const out = [];
    for (const m of links) {
      const not = /^not\./.test(m[2]), name = m[2];
      const want = of(SHOULD, name) || (not ? of(SHOULD, name.slice(4)) : null);
      if (!want) continue;
      const args = between(line, m.index + m[0].indexOf('('));
      const rest = args.slice(args.indexOf(m[2]) + m[2].length + 1);
      // .should("have.length.greaterThan", 2): which side of the number.
      if (want === 'number') { out.push(SAYS('number', rest, false, { ...about(line), op: sideOf(name, not) })); continue; }
      // .should("have.css", "color", "rgb(0, 0, 0)"): which one, and its value.
      if (want === 'attribute') { const a = attributeSaid(name.replace(/^not\./, '').slice(5), argsOf(rest.replace(/^\s*,/, ''))); out.push(SAYS('attribute', a.given, not, { ...about(line), of: a.of, name: a.name })); continue; }
      // .should("have.attr", "href", "/cart"): the value is the last one.
      out.push(SAYS(want, rest, not && want !== 'hidden' && want !== 'enabled' && want !== 'disabled', { ...about(line), ...(name === 'not.exist' ? { gone: true } : {}) }));
    }
    return out;
  }
  // Python: assert "a" in x and "b" in y: each part by itself.
  if (/^assert\s/.test(line) && /\sand\s/.test(line) && !/\sor\s/.test(line)) return line.replace(/^assert\s+/, '').split(/\sand\s(?=(?:[^'"]*(['"])[^'"]*\1)*[^'"]*$)/).filter(x => x && x.length > 1).map(x => `assert ${x.trim().replace(/^\((.*)\)$/, '$1')}`).flatMap((x) => { const one = readOne(x); return one ? [{ ...about(x), ...one }] : []; });
  const one = readOne(line);
  return one ? [{ ...about(line), ...one }] : [];
}
/** The first thing it says, or null. */
export const readLine = (code) => readLines(code)[0] || null;

function readOne(line) {
  let m;
  // A wait that says something of the page: EC.url_contains("x"), urlToBe("x"), page.waitForURL("x").
  if ((m = line.match(/\b(url_contains|urlContains|UrlContains|url_to_be|urlToBe|UrlToBe|url_matches|urlMatches|UrlMatches|title_is|titleIs|TitleIs|title_contains|titleContains|TitleContains|waitForURL|wait_for_url|waitForUrl)\s*\(/))) {
    const name = m[1].toLowerCase().replace(/_/g, ''), value = between(line, m.index + m[0].length - 1);
    const pattern = /^\s*(?:\/(?!\/)|new RegExp|re\.compile|Pattern\.)/.test(value) || /\*/.test(stringsOf(value)[0] || '');
    return SAYS(/matches/.test(name) || pattern ? 'pattern' : /contains/.test(name) ? 'contains' : 'exact', value, false, { about: /title/.test(name) ? 'title' : 'address', wait: true });
  }
  if ((m = line.match(/\b(text_to_be_present_in_element(?:_value)?|textToBePresentInElement(?:Located|Value)?|TextToBePresentInElement(?:Located|Value)?|textToBe)\s*\(/))) {
    const value = between(line, m.index + m[0].length - 1).replace(/\(\s*By\.\w+\s*,\s*(['"])(?:\\.|(?!\1)[^\\\n\r])*\1\s*\)|By\.\w+\(\s*(['"])(?:\\.|(?!\2)[^\\\n\r])*\2\s*\)/g, '');
    return SAYS(m[1] === 'textToBe' ? 'exact' : 'contains', value, false, { wait: true });
  }
  if (/\binvisibility_of\w*\s*\(|\binvisibilityOf\w*\s*\(|\bInvisibilityOf\w*\s*\(|state:\s*['"](?:hidden|detached)|state\s*=\s*['"](?:hidden|detached)|\breverse:\s*true/.test(line)) return SAYS('hidden', '', false, { wait: true });
  // Chai: expect(n).to.be.above(2), expect(list).to.have.length.of.at.least(3): which side of the number.
  if ((m = line.match(/\.(not\.)?to\.(not\.)?(?:be\.|have\.)?(?:length(?:Of)?\.)?(?:of\.)?(?:at\.)?(above|below|greaterThan|lessThan|least|most|gt|gte|lt|lte|greaterThanOrEqual|lessThanOrEqual)\s*\(/))) return numberFirst(line) ? null : SAYS('number', between(line, m.index + m[0].length - 1), false, { op: sideOf(m[3], !!(m[1] || m[2])) });
  // Chai: expect(await el.isDisplayed()).to.be.false, expect(text).to.be.empty
  if ((m = line.match(/\.(not\.)?to\.(not\.)?(?:be\.)?(?:(true|false|empty)\b(?!\s*\()|(?:equal|eq|equals)\(\s*(true|false)\s*\))/))) {
    const no = !!(m[1] || m[2]);
    if (m[3] === 'empty') return SAYS('empty', '', no, { lax: true });
    const kind = askedOf(line);
    if (kind) return answered(kind, ((m[3] || m[4]) === 'true') !== no);
  }
  // Chai: expect(x).to.equal("x"), expect(x).to.include("x")
  if ((m = line.match(/\.(not\.)?to\.(not\.)?(?:be\.|have\.|deep\.)?(equal|eq|eql|equals|include|includes|contain|contains|match|text|value|lengthOf|length|visible|exist|true|false|empty|above|below|greaterThan|lessThan|within|closeTo)\b(\()?/))) {
    const want = { equal: 'equal', eq: 'equal', eql: 'equal', equals: 'equal', text: 'exact', value: 'exact', include: 'contains', includes: 'contains', contain: 'contains', contains: 'contains', match: 'pattern', lengthOf: 'count', length: 'count', visible: 'shown', exist: 'there', above: 'number', below: 'number', greaterThan: 'number', lessThan: 'number' }[m[3]];
    if (!want) return null;
    return SAYS(want, m[4] ? between(line, m.index + m[0].length - 1) : '', !!(m[1] || m[2]));
  }
  // Playwright, Jest, WebdriverIO: expect(x).not.toHaveText("x")
  if ((m = [...line.matchAll(/\.(not\.|not_)?(to[A-Z]\w*|to_[a-z_]+)\s*\(/g)].pop())) {
    const name = m[2].replace(/_([a-z])/g, (_, c) => c.toUpperCase()).replace(/Url$/, 'URL');
    const value = between(line, m.index + m[0].length - 1), not = !!m[1] || /^to_?not/i.test(m[2]);
    // expect(await el.isVisible()).toBe(false), .toBeFalsy(): the answer to a question of the element.
    const yes = /^toBeTruthy$/.test(name) ? true : /^toBeFalsy$/.test(name) ? false : /^(?:toBe|toEqual|toStrictEqual)$/.test(name) && /^\s*(?:true|false|True|False)\s*$/.test(value) ? /^\s*[tT]rue/.test(value) : null;
    const kind = yes == null ? null : askedOf(line);
    if (kind) return answered(kind, yes !== not);
    const want = of(EXPECT, name.replace(/^toNot/, 'to'));
    if (!want) return null;
    // toHaveText(/x/) is a pattern, toHaveText(["a", "b"]) the texts of a list.
    const pattern = /^\s*(?:\/|new RegExp|re\.compile)/.test(value);
    // "Not attached" is not in the page at all; "not in the viewport" may well be shown, further down.
    if (/InViewport/.test(name) && not) return SAYS('outOfView');
    if ((want === 'shown' || want === 'there') && not) return SAYS('hidden', '', false, want === 'there' ? { gone: true } : {});
    if (want === 'hidden' && not) return SAYS('shown');
    // Not disabled is enabled, not enabled is disabled.
    if ((want === 'enabled' || want === 'disabled') && not) return SAYS(OPPOSITE[want]);
    // toBeGreaterThan(2): which side of the number (toBeCloseTo is not read).
    if (want === 'number') return numberFirst(line) ? null : SAYS('number', value, false, { op: sideOf(name, not) });
    if (want === 'empty') return SAYS('empty', '', not);
    // toHaveCSS("color", "rgb(0, 0, 0)"), toHaveAttribute("href", "/cart"), toHaveClass("on"): which one, and its value.
    if (want === 'attribute') {
      const a = attributeSaid(/CSS|Style/.test(name) ? 'css' : /Class/.test(name) ? 'class' : /Id$/.test(name) ? 'id' : /Prop/.test(name) ? 'prop' : 'attr', argsOf(value));
      // (Playwright's toHaveClass("on") is the whole class attribute; toContainClass and WebdriverIO's …Containing are a part.)
      return SAYS('attribute', a.given, not, { of: a.of, name: a.name, ...(/Containing$|^toContainClass/.test(name) ? { part: true } : {}), ...(/^toHaveClass$/.test(name) ? { all: true } : {}) });
    }
    return SAYS(pattern ? 'pattern' : want, value, not);
  }
  // Java, C#, Python's unittest: assertEquals(a, "x"), Assert.AreEqual("x", a), assertTrue(a.contains("x"))
  if ((m = line.match(/\b(?:assert|Assert\.|softAssert\.|softly\.|self\.assert|assert\.)_?(?:that\w*)?(AreEqual|AreNotEqual|Equals?|NotEquals?|Equal|NotEqual|strictEqual|equal|deepEqual|True|False|IsTrue|IsFalse|isTrue|isFalse|ok|In|NotIn|Contains|contains|DoesNotContain|include|match|Regex|StringContains)\s*\(/))) {
    const name = m[1].toLowerCase(), value = between(line, m.index + m[0].length - 1);
    // A text of three or more may be what is said when it fails.
    const loose = { any: true, whole: true };
    if (/^(?:areequal|equals?|equal|strictequal|deepequal)$/.test(name)) return SAYS('equal', value, false, loose);
    if (/^(?:arenotequal|notequals?|notequal)$/.test(name)) return SAYS('equal', value, true, loose);
    if (/^(?:in|contains|stringcontains|include)$/.test(name)) return SAYS('contains', value, false, loose);
    if (/^(?:notin|doesnotcontain)$/.test(name)) return SAYS('contains', value, true, loose);
    if (/^(?:match|regex)$/.test(name)) return SAYS('pattern', value, false, loose);
    const yes = /^(?:true|istrue|ok)$/.test(name);
    if (/\.(?:contains|includes|include|Contains)\(/.test(value)) return SAYS('contains', value, !yes, loose);
    if (/\.(?:equals|Equals|equalsIgnoreCase)\(|===?/.test(value)) return SAYS('equal', value, !yes, loose);
    if (/\.(?:matches|match)\(/.test(value)) return SAYS('pattern', value, !yes, loose);
    if (/(?:isDisplayed|is_displayed|isVisible|is_visible|Displayed|exists)\b/.test(value)) return SAYS(yes !== /^\s*!/.test(value) ? 'shown' : 'hidden');
    if (/(?:isEnabled|is_enabled)\b/.test(value)) return SAYS(yes !== /^\s*!/.test(value) ? 'enabled' : 'disabled');
    if (/(?:isSelected|is_selected|isChecked|is_checked)\b/.test(value)) return SAYS('ticked', '', yes === /^\s*!/.test(value));
    return null;
  }
  // AssertJ, FluentAssertions, NUnit: assertThat(a).isEqualTo("x"), Assert.That(a, Is.EqualTo("x"))
  if ((m = line.match(/\.?\b(isEqualTo|isNotEqualTo|EqualTo|contains|doesNotContain|Contain|Be|isEqualToIgnoringCase|matches|startsWith|endsWith)\s*\(/)) && /assertThat|Assert\.That|\.Should\(\)|should/.test(line)) {
    const name = m[1], value = between(line, m.index + m[0].length - 1);
    if (/^(?:isEqualTo|EqualTo|Be|isEqualToIgnoringCase)$/.test(name)) return SAYS('equal', value, /Is\.Not\./.test(line), { any: true });
    if (name === 'isNotEqualTo') return SAYS('equal', value, true, { any: true });
    if (/^(?:contains|Contain)$/.test(name)) return SAYS('contains', value, /Does\.Not\./.test(line), { any: true });
    if (name === 'doesNotContain') return SAYS('contains', value, true, { any: true });
    return SAYS(name === 'matches' ? 'pattern' : 'contains', value, false, { any: true });
  }
  // Python: assert a == "x", assert "x" in a, assert not a.is_displayed()
  if ((m = line.match(/^assert\s+(.+)$/))) {
    const value = m[1].replace(/,\s*f?(['"])(?:\\.|(?!\1)[^\\\n\r])*\1\s*$/, '');
    const whole = { whole: true };
    if (/\bnot in\b/.test(value) || /^not\s.*\sin\s/.test(value)) return SAYS('contains', value, true, whole);
    if (/(?:^|\s)in\s/.test(value)) return SAYS('contains', value, false, whole);
    if (/!=/.test(value)) return SAYS('equal', value, true, whole);
    if (/==/.test(value)) return SAYS('equal', value, false, whole);
    if (/(?:is_displayed|is_visible)\(/.test(value)) return SAYS(/^not\b/.test(value) ? 'hidden' : 'shown');
    if (/(?:is_selected|is_checked)\(\s*\)\s*$/.test(value)) return SAYS('ticked', '', /^not\b/.test(value));
    if (/is_enabled\(\s*\)\s*$/.test(value)) return SAYS(/^not\b/.test(value) ? 'disabled' : 'enabled');
    return null;
  }
  // Robot Framework
  if ((m = line.match(/^(?:\$\{\w+\}\s*=?\s+)?(Element Should Contain|Element Text Should Be|Page Should Contain Element|Page Should Not Contain Element|Page Should Contain|Page Should Not Contain|Element Should Be Visible|Element Should Not Be Visible|Location Should Be|Location Should Contain|Title Should Be|Should Be Equal(?: As \w+)?|Should Contain|Should Not Contain|Textfield Value Should Be)\s{2,}(.*)$/i))) {
    const name = m[1].toLowerCase(), value = m[2].split(/\s{2,}|\t/).filter(Boolean).pop() || '';
    const want = /not be visible|not contain element/.test(name) ? 'hidden' : /be visible|contain element/.test(name) ? 'shown' : /contain/.test(name) ? 'contains' : 'equal';
    return { want, not: /not contain$/.test(name), literals: /shown|hidden/.test(want) || /^\$\{/.test(value) ? [] : [norm(value)], value: '' };
  }
  // cy.contains("Saved") and nothing done with it: it is there.
  if (/^(?:return\s+)?cy\.(?:contains|find(?:All)?By\w+)\s*\(|^(?:return\s+)?cy\..*\)\s*\.contains\s*\(/.test(line) && !/\.(?:click|type|check|select|trigger|should|and|then|invoke|within|each|as)\s*\(/.test(line)) {
    // The text it looks for: the last thing in its last call, when it is written there.
    const at = line.search(/\.(?:contains|find(?:All)?By\w+)\s*\((?![^]*\.(?:contains|find(?:All)?By\w+)\s*\()/), args = between(line, line.indexOf('(', at));
    const text = args.trim().match(/(?:^|,\s*)(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"|`((?:\\.|[^`\\$])*)`)$/);
    return SAYS('there', '', false, { wait: true, looksFor: text ? norm((text[1] ?? text[2] ?? text[3]).replace(/\\(.)/g, '$1')) : '' });
  }
  return null;
}

// ── What a step says ─────────────────────────────────────────────────────────

const VARIABLE = /\$\{([\w.]+)\}|\{\{\s*([A-Za-z_]\w*)\s*\}\}/;
/**
 * What a text of the file can come out as: { texts, open, chance }. `open`: something in it is
 * only known when the test runs; `chance`: all of that is a value the run makes up ({{UNIQUE_TEXT}},
 * {{RANDOM_NUMBER_1_TO_28}}), which is never what the code itself names. values(name): the texts a
 * name is given anywhere in the file.
 */
const chanceOf = (list) => list.some(x => x.open) && list.every(x => !x.open || x.chance);
function comesOutAs(text, values, depth = 0) {
  const t = String(text), m = t.match(VARIABLE);
  if (!m) return { texts: [norm(t)], open: false, chance: false };
  const known = depth > 4 ? null : values(m[1] ?? m[2], m[1] == null);
  // The site's address is everywhere the same: what is compared is what comes after it.
  if (m[2] && /^BASE_URL$|_URL$/.test(m[2])) {
    // (With the path the site's address has, when it has one.)
    const own = values(m[2], true); let under = '';
    try { under = own && own.length === 1 ? new URL(String(own[0])).pathname.replace(/\/+$/, '') : ''; } catch { under = ''; }
    const rest = t.slice(m.index + m[0].length);
    const plain = comesOutAs(t.replace(m[0], 'https://site'), values, depth + 1);
    if (!under || rest.startsWith(under)) return plain;
    const whole = comesOutAs(t.replace(m[0], () => `https://site${under}`), values, depth + 1);
    return { texts: [...plain.texts, ...whole.texts], open: plain.open || whole.open, chance: chanceOf([plain, whole]) };
  }
  if (!known || !known.length) {
    const rest = t.split(m[0]).map(x => x.trim()).filter(Boolean).map(r => comesOutAs(r, values, depth + 1));
    return { texts: rest.flatMap(r => r.texts), open: true, chance: m[2] != null && runMakesUp(m[2]) && rest.every(r => !r.open || r.chance) };
  }
  const out = { texts: [], open: false }, each = [];
  for (const v of known.slice(0, 60)) { const one = comesOutAs(t.replace(m[0], () => v), values, depth + 1); each.push(one); out.texts.push(...one.texts); out.open = out.open || one.open; if (out.texts.length > 400) break; }
  return { ...out, chance: chanceOf(each) };
}
const textsIn = (v) => (v == null ? [] : typeof v === 'object' ? Object.values(v).flatMap(textsIn) : [v]);
const EXPECTED = ['is', 'isNot', 'contains', 'notContains', 'matches', 'equalsNumber', 'moreThan', 'atLeast', 'lessThan', 'atMost', 'text', 'exactly', 'every', 'some', 'none', 'count', 'status', 'answer', 'sent', 'address', 'name', 'present', 'waitForAddress', 'says', 'rows', 'cells'];
const PLACES = ['on', 'items', 'of', 'click', 'doubleClick', 'rightClick', 'hover', 'into', 'from', 'tick', 'untick', 'drag', 'to', 'in', 'ifShown', 'ifNotShown', 'whileShown'];
const LOOSE = ['contains', 'notContains', 'matches', 'atLeast', 'atMost', 'moreThan', 'lessThan'];
const STANDS_FOR_SHOWN = new Set(['inView', 'shown', 'textOnPage', 'ticked', 'focused']);
const ABSENT = (s) => s.check === 'notShown' || s.check === 'textNotOnPage' || s.check === 'noRequest' || (s.check === 'count' && (s.is === 0 || s.atMost === 0)) || (s.check === 'text' && (s.notContains != null || s.empty === true)) || (s.check === 'attribute' && s.present === false) || s.check === 'notTicked' || s.check === 'notFocused';
const NOTHING = { values: () => null, names: () => null, member: () => null };
const path = (t) => t.replace(/^https?:\/\/[^/?#]*/, '').replace(/^\/+|\/+$/g, '');
const BARE = new Set(['true', 'false', 'null', 'undefined', 'none']);
// (What stands between these quotation marks stays on the person's computer: it holds none itself.)
const said1 = (t, n = 60) => `“${String(t).replace(/[“”]/g, '"').slice(0, n)}”`;
const short = (list) => list.slice(0, 2).map(t => said1(t, 40)).join(' and ');

// A text in a call that finds an element is where it looks, and nothing it compares with.
const FINDS = /(?:By\.\w+\s*[,(]\s*|\bfind_?[eE]lements?\([^)'"`]*|\blocator\(\s*|querySelector\w*\(\s*|[gG]etBy\w+\(\s*|get_by_\w+\([^)'"`]*|\$\$?\(\s*|\.find\(\s*|[xX]path\(\s*|\bcy\.get\(\s*|[gG]et(?:Dom)?Attribute\(\s*|get_attribute\(\s*)$/;
const textsOf = (code, put) => code.replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, (m, q, at) => put(m, FINDS.test(code.slice(Math.max(0, at - 80), at)), at));
const withoutPlaces = (code) => textsOf(code, (m, place) => (place ? ' ' : m));
/** A statement without what it compares with: what is left says which element it is about. */
export function placeCode(text) {
  return readLines(text).reduce((t, s) => (!s.value ? t : s.whole ? t.replace(s.value, () => textsOf(s.value, (m, place) => (place ? m : ' '))) : t.replace(s.value, ' ')), text);
}
// The texts a line compares with: written in it, or given to the name that stands in it.
function valuesOf(said, env) {
  const own = literals(said.whole ? withoutPlaces(said.value) : said.value || '').filter(l => l.text.length > 0 && !BARE.has(l.text));
  if (!said.value) return said.literals.filter(l => l.length > 0).map(text => ({ text, part: false }));
  if (own.length) { const parts = joined(said.value); return own.map(l => ({ ...l, part: l.part || parts })); }
  // messages["locked"], messages.locked: what that entry is given.
  const key = said.value.match(/\w\s*\[\s*(['"])([\w-]+)\1\s*\]/);
  if (key) { const one = new Set((env.member(key[2]) || []).map(d => d.text.trim().replace(/[;,]$/, '')).filter(t => /^(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1$/.test(t) && !/\$\{/.test(t))); return one.size === 1 ? literals([...one][0]) : []; }
  const name = said.value.trim().replace(/^[,\s]+/, '').match(/^(?:[\w$]+\.)*([A-Za-z_$][\w$]*)\)?\s*(?:,.*)?$/);
  const given = name ? env.names(name[1]) : null;
  const plain = (given || []).map(d => d.text.trim().replace(/[;,]$/, '')).filter(t => /^(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1$/.test(t) && !/\$\{/.test(t));
  // Given in several places: any of them.
  return given && plain.length && plain.length === given.length && new Set(plain).size === 1 ? literals(plain[0]) : [];
}

// More than 2 is at least 3 of what is counted: the first whole number a side lets in, or the last.
const SIDE_WORDS = { moreThan: 'more than', atLeast: 'at least', lessThan: 'less than', atMost: 'at most' };
const edge = (side, n) => (side === 'moreThan' ? Math.floor(n) + 1 : side === 'atLeast' ? Math.ceil(n) : side === 'lessThan' ? Math.ceil(n) - 1 : Math.floor(n));
function otherSide(said, step) {
  const holder = step.check === 'list' && step.count && typeof step.count === 'object' ? step.count : step;
  const own = Object.keys(SIDE_WORDS).filter(k => holder[k] != null);
  if (own.length !== 1) return null;
  const [k] = own, written = String(said.value).match(/^[\s,]*(-?\d+(?:\.\d+)?)\s*$/), n = written ? Number(written[1]) : null;
  const m = typeof holder[k] === 'number' || /^\s*-?\d+(?:\.\d+)?\s*$/.test(String(holder[k])) ? Number(holder[k]) : null;
  const up = (side) => side === 'moreThan' || side === 'atLeast';
  if (up(said.op) !== up(k)) return `the code says ${SIDE_WORDS[said.op]}${n == null ? ' a number' : ` ${n}`}, the check ${SIDE_WORDS[k]}${m == null ? ' one' : ` ${m}`}`;
  if (n == null || m == null) return null;
  const same = Number.isInteger(n) && Number.isInteger(m) ? edge(said.op, n) === edge(k, m) : said.op === k && n === m;
  return same ? null : `the code says ${SIDE_WORDS[said.op]} ${n}, the check ${SIDE_WORDS[k]} ${m}`;
}
// A style, a class, an attribute: is it the one the code names, with its value, compared as strictly?
const squeezed = (t) => norm(t).replace(/[\s"']/g, '');
function otherAttribute(said, step, env) {
  const c = step.check, values = valuesOf(said, env);
  const one = values.length === 1 && !values[0].part && !values[0].pattern ? values[0].text : null;
  const fixed = (t) => t != null && !VARIABLE.test(String(t));
  if (said.of === 'style' && c === 'style') {
    if (said.name && fixed(step.name) && squeezed(said.name).replace(/-/g, '') !== squeezed(step.name).replace(/-/g, '')) return `the code looks at the style ${said1(said.name)}, the check at ${said1(step.name)}`;
    const given = step.is ?? step.isNot;
    if (one == null || given == null) return null;
    const mine = comesOutAs(given, env.values);
    return mine.open || mine.texts.some(t => squeezed(t) === squeezed(one)) ? null : `the code names ${said1(one)}, the check ${said1(given)}`;
  }
  if (said.of === 'class' && c === 'class') {
    if (!fixed(step.name) || !values.length) return null;
    const name = norm(step.name), names = values.filter(v => !v.pattern).flatMap(v => v.text.split(' ')), patterns = values.filter(v => v.pattern);
    if (!names.includes(name) && !patterns.some((v) => { const w = words(v.text); return !w.length || w.some(x => name.includes(x)); })) return `the code names ${short(values.map(v => v.text))}, the check the class ${said1(step.name)}`;
    // Playwright's toHaveClass("on") is the whole class attribute: "on big" fails there.
    return said.all && one != null && !said.not && step.present !== false && /playwright/i.test(env.framework || '') ? 'the code compares the whole class attribute, the check only says that it has this class: write "check": "attribute" with "name": "class" and "is"' : null;
  }
  if (said.of === 'attribute' && c === 'attribute') {
    if (said.name && fixed(step.name) && norm(said.name) !== norm(step.name)) return `the code looks at the attribute ${said1(said.name)}, the check at ${said1(step.name)}`;
    const loose = ['contains', 'matches'].find(k => step[k] != null && !(k === 'matches' && /^\^.*\$$/.test(String(step.matches))));
    return loose && one != null && !said.part && !said.not ? `the code compares exactly, the check with "${loose}"` : null;
  }
  return null;
}
// A pattern of the code and one plain text of the check: the pattern has to fit that text.
function unfit(code, is) {
  const m = String(code ?? '').match(/^\s*\/((?:\\.|[^/\\\n])+)\/([dgimsuy]*)\s*(?:,|$)/);
  if (!m || !['string', 'number'].includes(typeof is) || VARIABLE.test(String(is))) return null;
  let re = null;
  try { re = new RegExp(m[1], m[2].replace(/[gy]/g, '')); } catch { return null; }
  return re.test(String(is)) ? null : `the code compares with the pattern /${m[1].slice(0, 60)}/, which the check's ${said1(is)} does not fit: write "matches"`;
}

/**
 * How a check differs from one thing its line says, in words, or null.
 * `step` is the step as the file writes it; env: { values(name), names(name) }.
 */
export function differsFromSaid(said, step, env = NOTHING) {
  const { want, not } = said;
  const c = step.check, WAITS = step.waitForAddress != null;
  if (c == null && !WAITS) return null;
  // Either this or that: one of them says it.
  if (c === 'anyOf') { const all = (Array.isArray(step.checks) ? step.checks : []).map(one => differsFromSaid(said, one, env)); return all.length && all.every(Boolean) ? all[0] : null; }
  const all = EXPECTED.filter(k => step[k] != null).flatMap(k => textsIn(step[k])).map(t => comesOutAs(t, env.values));
  // (`chance`: what is only known when the test runs is a value the run makes up.)
  const expected = all.flatMap(e => e.texts), open = all.some(e => e.open), chance = chanceOf(all);
  const places = PLACES.filter(k => step[k] != null && typeof step[k] === 'object').flatMap(k => textsIn(step[k])).flatMap(t => comesOutAs(t, env.values).texts);
  // Where the page is, what its title is.
  if (said.about === 'address' || said.about === 'path') {
    if (c !== 'address' && !WAITS && c !== 'request' && c !== 'attribute') return `the code looks at the page's address, the check at something else`;
    if (said.about === 'path' && c === 'address' && step.part !== 'path' && step.matches == null && (want === 'exact' || want === 'equal' || want === 'contains') && !not) return 'the code compares the path alone: add "part": "path"';
  } else if (said.about === 'title' && c !== 'title') return 'the code looks at the page\'s title, the check at something else';
  // Is it there, or is it not?
  if (want === 'hidden') {
    if (!ABSENT(step)) return 'the code says that it is not there, the check says that it is';
    // Not in the page at all (not.exist, not.toBeAttached): what is hidden and still there fails in the code.
    return said.gone && c === 'notShown' ? 'the code says that it is not in the page at all, the check only that it is not shown, which something hidden passes: write "check": "count" with "is": 0' : null;
  }
  // Not in the viewport: it may be shown further down, or not be there.
  if (want === 'outOfView') return c === 'notInView' || ABSENT(step) ? null : 'the code says that it is not in view, the check says that it is';
  if (want === 'shown' || want === 'there') {
    if (ABSENT(step)) return 'the code says that it is there, the check says that it is not';
    // What it looks for is named, by the check or by how the check finds its element.
    if (said.looksFor && !open && ![...expected, ...places].some(t => t.includes(said.looksFor)) && !PLACES.some(k => step[k] != null && textsIn(step[k]).some(t => comesOutAs(t, env.values).open))) return `the code looks for ${said1(said.looksFor)}, the check does not`;
    if (c === 'accessible' || c === 'looksSame') return `the code says that it is ${want}, the check is "${c}"`;
    // A list and a count take what is hidden along; a text is compared whether it is shown or not.
    if (want === 'shown' && (c === 'list' || (c === 'count' && !/"visible":true/.test(JSON.stringify(step.on || {}))))) return `the code says that it is shown, a ${c} takes hidden ones along (each of them is shown: { "check": "shown", "on": …, "each": true })`;
    if (want === 'shown' && c !== 'count' && !STANDS_FOR_SHOWN.has(c)) return `the code says that it is shown, the check is "${c || 'waitForAddress'}" (write a check "shown" as well)`;
    return null;
  }
  if (want === 'enabled' || want === 'disabled') return c === want || (c === 'attribute' && /disabled/.test(String(step.name))) ? null : `the code says ${want}, the check is "${c}"`;
  if (want === 'ticked') {
    if (c === 'attribute' || c === 'value' || c === 'property') return null;
    if (not) return c === 'notTicked' ? null : `the code says that it is not ticked, the check is "${c}"`;
    return c === 'ticked' ? null : `the code says ticked, the check is "${c}"`;
  }
  if (want === 'empty') {
    const empty = step.empty === true || (step.is != null && String(step.is).trim() === '') || (c === 'count' && (step.is === 0 || step.atMost === 0));
    if (not) return empty ? 'the code says that it is not empty, the check says that it is' : null;
    // (Chai's "empty" is said of any value: only a check that says "it is there" is plainly another thing.)
    if (said.lax) return STANDS_FOR_SHOWN.has(c) || c === 'enabled' ? 'the code says that it is empty, the check does not' : null;
    return empty || ['list', 'property', 'attribute'].includes(c) || /:empty/.test(JSON.stringify(step.on ?? '')) ? null : 'the code says that it is empty, the check does not';
  }
  // The opposite of what the code says.
  const negative = step.isNot != null || step.notContains != null || ABSENT(step) || step.present === false || step.empty === false;
  if (not && !negative && ['text', 'value', 'attribute', 'class', 'address', 'title', 'textOnPage', 'count'].includes(c) && (step.is != null || step.contains != null || c === 'textOnPage')) return 'the code says "not", the check does not';
  if (!not && (step.isNot != null || step.notContains != null || c === 'textNotOnPage') && !said.literals.includes('false') && !(want === 'equal' && /!==?/.test(said.value || ''))) return 'the check says "not", the code does not';
  // A list says "not" with `none`, or with what every or some item is not.
  const rules = c === 'list' ? ['every', 'some', 'none'].filter(k => step[k] != null && typeof step[k] === 'object') : [];
  if (rules.length) {
    // "empty": false of an item answers a code's "not", and is said as well by a length above 0 (as of a text above).
    const saysNot = (k, empty = true) => (k === 'none') !== (step[k].isNot != null || step[k].notContains != null || ((empty || k === 'none') && step[k].empty === false));
    if (not && !rules.some(k => saysNot(k))) return 'the code says "not", the check does not';
    if (!not && rules.some(k => saysNot(k, false)) && !said.literals.includes('false') && !(want === 'equal' && /!==?/.test(said.value || ''))) return 'the check says "not", the code does not';
  }
  const values = valuesOf(said, env), texts = values.map(v => v.text);
  // A comparison that has become "it is there". A locator that names the text compares it.
  if (['shown', 'enabled', 'disabled', 'focused', 'accessible', 'looksSame'].includes(c) && ['exact', 'equal', 'contains', 'pattern', 'count', 'number'].includes(want) && texts.length) {
    if (places.some(p => texts.some(t => p.includes(t)))) return want === 'contains' || want === 'pattern' || (step.on && step.on.exact === true) ? null : c === 'shown' ? 'the code compares the whole text, the check finds a part of it' : null;
    return `the code compares it with a value, the check only says ${c === 'shown' ? 'that it is shown' : c}`;
  }
  // A text is compared, with one that is only known when the code runs.
  if (['shown', 'enabled', 'disabled', 'focused'].includes(c) && ['exact', 'contains', 'pattern'].includes(want) && !texts.length && said.value && /[A-Za-z_]/.test(said.value) && !not && !(step.on && JSON.stringify(step.on).includes('"hasText"')) && !places.some(p => VARIABLE.test(p)) && !/"(?:text|name|hasText)"/.test(JSON.stringify(step.on || {}))) return `the code compares a text, the check only says ${c === 'shown' ? 'that it is shown' : c}`;
  // An empty text is a value.
  if ((want === 'exact' || want === 'equal') && !not && /^[\s,]*(['"`])\1\s*$/.test(said.value || '') && c !== 'list' && step.empty !== true && !(step.is != null && (String(step.is).trim() === '' || comesOutAs(step.is, env.values).open))) return 'the code says that it is empty, the check does not';
  // Exact that has become a part, a pattern, a "more than"; a part that has become the whole.
  if ((want === 'exact' || (want === 'equal' && texts.length > 0)) && !not) {
    const loose = LOOSE.find(k => step[k] != null && !(c === 'count' && (k === 'atLeast' || k === 'atMost') && step.atLeast === step.atMost));
    if (loose && c !== 'list' && c !== 'request' && !(loose === 'matches' && /^\^.*\$$/.test(String(step.matches))) && !(values.length && values.every(v => v.part))) return `the code compares exactly, the check with "${loose}"`;
    if (c === 'textOnPage') return 'the code compares the text of an element, the check looks for it anywhere on the page';
  }
  if (want === 'contains' && !not && step.is != null && ['text', 'value', 'title', 'address', 'attribute'].includes(c) && !(c === 'address' && step.part === 'path') && texts.length) return 'the code looks for a part of it, the check compares the whole with "is"';
  // (Not that many is "isNot".)
  if (want === 'count' && c === 'count' && step.is == null && !(not && step.isNot != null)) return 'the code says how many, the check says at least or at most';
  // More than, at least, less than, at most: the same side of the same number.
  if (want === 'number') return said.op ? otherSide(said, step) : null;
  // A style, a class, an attribute: the same one, compared as strictly.
  if (want === 'attribute' && said.of) { const how = otherAttribute(said, step, env); if (how || c === 'style' || c === 'class') return how; }
  // A pattern that has become one plain text, which the pattern itself does not fit.
  if (!not && step.is != null && ['text', 'value', 'title', 'address', 'attribute'].includes(c)) { const how = unfit(said.value, step.is); if (how) return how; }
  // Another value than the code's.
  const compared = WAITS || ['text', 'value', 'attribute', 'address', 'title', 'textOnPage', 'textNotOnPage', 'count', 'list', 'request'].includes(c);
  if (!texts.length || !compared || step.empty != null || want === 'number' || (c === 'request' && !expected.length)) return null;
  const address = c === 'address' || WAITS;
  const named = (v) => {
    if (want === 'pattern' || v.pattern) { const w = words(v.text); return !w.length || w.some(x => [...expected, ...places].some(e => e.includes(x))); }
    const l = address ? path(v.text) : v.text;
    return [...expected, ...(c === 'shown' || c === 'list' || c === 'textOnPage' ? places : [])].some((e0) => {
      const e = address ? path(e0) : e0;
      if (e === l || (v.number && Number(e) === Number(l))) return true;
      if (address && WAITS) { const bare = e.replace(/\*/g, ''); return l.length > 0 ? (want === 'contains' || v.part ? bare.includes(l) : bare === l) : want === 'contains'; }
      // A part of a longer text of the code, or a part the code looks for in what the check names.
      return l.length > 0 && e.includes(l) && (v.part || want === 'contains' || c === 'list' || c === 'request' || c === 'attribute' || (step.matches != null && want !== 'contains'));
    });
  };
  const missing = values.filter(v => !named(v));
  const enough = said.any ? missing.length < values.length : missing.length === 0;
  // A value only the run knows may be the code's; one the run makes up never is (a letter or a
  // number by chance would make the check pass now and then).
  if (enough || (open && !chance)) return null;
  if (open) return `the code names ${short(missing.map(v => v.text))}, the check a value the run makes up`;
  return `the code names ${short(missing.map(v => v.text))}, the check ${expected.length ? `${short(expected.filter(e => e !== ''))}` : 'does not'}`;
}
// The wait the line gives its check, where it is longer than a check waits here (10 s): the instructions
// say that a longer wait of the code is "within" on the step. Only a number of milliseconds written on
// the line itself is read ({ timeout: 60000 }, timeout=60_000); what a check waits by itself is not asked.
const CHECK_WAITS = 10000, MOST_WAIT = 120000;
const seconds = (ms) => `${Math.round(ms / 100) / 10} seconds`;
// A check that counts every space ("exactSpaces") on a line whose code drops those at the ends or
// counts several as one: it would fail where the code passes.
const TRIMS = /\.trim\s*\(|\.strip\s*\(|\.squish\b|\btoHaveText\b|\bto_have_text\b|\btoContainText\b|\bto_contain_text\b|normalize-space|\bToHaveTextAsync\b|\bhasText\b|\binnerText\b|\binner_text\b/;
/** That the line trims and the check counts every space, in words, or null. */
export function trimsButExact(code, step) {
  if (!step || step.check !== 'text' || step.exactSpaces !== true) return null;
  return TRIMS.test(String(code)) ? 'the code drops the spaces at the ends or counts several as one, and the check counts each: leave "exactSpaces" out' : null;
}
/** How long the line waits and the check does not, in words, or null. */
export function waitsShorter(code, step) {
  if (!step || step.check == null) return null;
  const m = String(code).match(/\btimeout["']?\s*[:=]\s*(\d[\d_]*)\b/);
  if (!m) return null;
  const ms = Number(m[1].replace(/_/g, ''));
  if (!Number.isFinite(ms) || ms <= CHECK_WAITS) return null;
  const has = Number.isInteger(step.within) ? step.within : CHECK_WAITS, want = Math.min(ms, MOST_WAIT);
  return has >= want ? null : `the code waits up to ${seconds(ms)} for this, the check ${seconds(has)}: say it with "within": ${want}`;
}
/** How many assertions of their own a line holds, written one after the other (`expect(a)…; expect(b)…;`). */
export function assertionsOnLine(code) {
  const bare = String(code).replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, '""');
  return bare.split(';').filter(part => /^\s*(?:await\s+)?expect(?:\.soft|\.poll)?\s*\(/.test(part)).length;
}

/** How a check differs from its line, in words, or null. */
export function differsFrom(code, step, env = NOTHING) {
  if (!step || step.check == null) return null;
  for (const said of readLines(code)) { const how = differsFromSaid(said, step, env); if (how) return how; }
  return null;
}

// ── Which element ────────────────────────────────────────────────────────────

const words = (s) => String(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 2 || /^\d$/.test(w));
// Words every locator is full of: alone they say nothing about which element it is.
const FILLING = new Set('data test testid qa cy id class css xpath div span ul ol li td tr th tbody table section main input button select option form label link text contains normalize space name type role title value placeholder aria and or not the of to in for is nth child first last following sibling parent ancestor self img src href http https www com'.split(' '));
const SYNTAX = new Set('data test testid qa cy id class css xpath contains text normalize space nth child first last and or not the of to in for is'.split(' '));
/** The words a line finds its element by: in it, and behind the names in it. Null when it names none. */
export function placeOf(code, env = NOTHING) {
  const out = new Set(), seen = new Set();
  let found = false;
  (function look(text, depth, at) {
    for (const t of stringsOf(text)) for (const w of words(t)) { out.add(w); found = true; }
    for (const m of text.matchAll(/\/((?:\\.|[^/\\\n])+)\/[dgimsuy]*(?=[\s,).;]|$)/g)) for (const w of words(m[1])) out.add(w);
    if (depth > 4) return;
    for (const name of namesIn(text)) {
      if (seen.has(name)) continue;
      seen.add(name);
      const given = env.names(name, at);
      if (given && given.length <= 12) for (const d of given) look(d.text, depth + 1, d);
    }
  })(code, 0, null);
  return found ? out : null;
}
// Every text a locator finds its element by, each by itself: [text, is it words on the page?].
function leaves(l) {
  if (!l || typeof l !== 'object') return [];
  return ['css', 'xpath', 'testId', 'label', 'placeholder', 'text', 'alt', 'title', 'name', 'hasText', 'hasNotText'].filter(k => l[k] != null).map(k => [typeof l[k] === 'object' ? l[k].pattern : l[k], !['css', 'xpath', 'testId'].includes(k)]).concat(['in', 'has', 'hasNot', 'or', 'frame'].flatMap(k => leaves(l[k])));
}
/** Does a step look at another element than its line? In words, or null. `found`: { place, said }: the words the line finds it by, and those of the whole line. */
export function otherPlace(found, step, env = NOTHING) {
  if (!found) return null;
  for (const k of PLACES) {
    if (step[k] == null) continue;
    const all = typeof step[k] === 'object' ? leaves(step[k]) : k === 'of' ? [[step[k], false]] : [];
    for (const [leaf, words0] of all) {
      // A text may be the one the line compares with; a selector is only where it looks.
      const place = words0 ? found.said : found.place;
      // What is filled in stands in the code as a variable: only the rest can be compared.
      const filled = new RegExp(VARIABLE.source, 'g'), hasVariable = VARIABLE.test(String(leaf));
      const w = words(String(leaf).replace(filled, ' ')), own = w.filter(x => !FILLING.has(x)), telling = own.length ? own : w.filter(x => !SYNTAX.has(x));
      if (!w.length || (hasVariable && !telling.length)) continue;
      const has = (x) => place.has(x) || (hasVariable && [...place].some(p => p.length > 2 && (x.includes(p) || p.includes(x))));
      // A selector is the code's own, word for word; of a text, a part is enough.
      const fits = !telling.length ? w.some(has) : words0 ? telling.some(has) : telling.every(has);
      if (!fits) return `the step looks at ${said1(leaf)}, which the line and the names in it do not have`;
    }
  }
  return null;
}

// ── Which of several, and how it is found ────────────────────────────────────

// What a locator of the code says beside its words: its place among several (first, last, nth,
// eq, [2], .get(2)), the whole text (exact), a text it must hold (filter), its role, and every part
// of its selector. Read from the statement alone, with what stands in quotation marks blanked, so
// a name of the code that stands for a locator says nothing here.
const FINDS_MANY = /(?:find_elements|findElements|FindElements|\$\$|querySelectorAll|all|elements)$/;
const SELECTS = /(?:By\.(?!(?:partial)?[lL]ink|(?:PARTIAL_)?LINK)\w+\s*[,(]\s*|\blocator\(\s*|querySelector\w*\(\s*|\$\$?\(\s*|\.find\(\s*|[xX]path\(\s*|\bcy\.get\(\s*)$/;
// Words of a selector that say how it looks, not what for: what a file writes as a field of its own.
const SELECTOR_WORDS = new Set('has visible hidden enabled disabled checked selected focus hover active empty only even odd right left above below near internal control descendant preceding starts with ends position translate string lower upper case node count substring before after button a href eq exact'.split(' '));
const everyLocator = (l) => (!l || typeof l !== 'object' ? [] : [l, ...['in', 'has', 'hasNot', 'or'].flatMap(k => everyLocator(l[k]))]);
const POSITIONAL = /\[\s*(?:\d+|last\(\)[^\]]*|position\(\)[^\]]*)\s*\]|:nth-|:first-|:last-|:only-/;
function positionsIn(bare) {
  const out = [];
  for (const m of bare.matchAll(/(?<!\.(?:to|not|be|deep|have|and|that|which|is|does|still|also|with|at|of|same|but))\.(?:nth|eq)\(\s*(-?\d+)\s*\)/g)) out.push({ at: m.index, place: Number(m[1]), mark: m[0].replace(/\s+/g, '') });
  for (const m of bare.matchAll(/\.(first|last|First|Last)\(\s*\)/g)) out.push({ at: m.index, place: /^f/i.test(m[1]) ? 0 : -1, mark: m[0] });
  // The third of a list that was found: find_elements(…)[2], findElements(…).get(2).
  for (const m of bare.matchAll(/\)\s*(?:\[\s*(-?\d+)\s*\]|\.(?:get|ElementAt|elementAt|item)\(\s*(\d+)\s*\))/g)) {
    let depth = 0, open = -1;
    for (let i = m.index; i >= 0; i--) { if (bare[i] === ')') depth++; else if (bare[i] === '(' && --depth === 0) { open = i; break; } }
    const callee = open < 0 ? null : bare.slice(0, open).match(/([\w$]+)\s*$/);
    if (callee && FINDS_MANY.test(callee[1])) out.push({ at: m.index, place: Number(m[1] ?? m[2]), mark: m[0].slice(1).trim() });
  }
  return out.sort((a, b) => a.at - b.at);
}
const ORDINAL = (n) => (n === -1 ? 'the last' : n >= 0 && n < 3 ? `the ${['first', 'second', 'third'][n]}` : `number ${n + 1}`);
/** Does a step leave out, or change, how its line picks its element? In words, or null. */
export function otherChain(code, step, env = NOTHING) {
  const own = PLACES.filter(k => step[k] != null && typeof step[k] === 'object').map(k => step[k]);
  if (!own.length) return null;
  const all = own.flatMap(everyLocator), texts = own.flatMap(textsIn).map(String);
  if (texts.some(t => VARIABLE.test(t))) return null;
  // (What a block of the line does, .within(() => { … }), is said by lines of its own.)
  const whole = String(code), blanked = whole.replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, m => `${m[0]}${' '.repeat(Math.max(0, m.length - 2))}${m[0]}`);
  const block = blanked.search(/(?:=>|\bfunction\b[^{(]*\([^)]*\))\s*\{/), bare = block < 0 ? blanked : blanked.slice(0, block), text = whole.slice(0, bare.length);
  // Its place among several. (A step of Selenium or WebdriverIO without "nth" takes the first, as the code's [0] does.)
  const positional = all.some(l => [l.css, l.xpath].some(s => typeof s === 'string' && POSITIONAL.test(s)));
  const nths = all.filter(l => l.nth != null).map(l => l.nth), strict = /playwright|cypress/i.test(env.framework || '');
  if (!positional && !nths.some(n => typeof n === 'string') && step.all !== true && step.each !== true && step.check !== 'count' && step.check !== 'list') {
    for (const p of positionsIn(bare)) {
      if (nths.includes(p.place)) continue;
      if (!nths.length) { if (p.place === 0 && !strict) continue; return `the line takes ${ORDINAL(p.place)} of those it finds (${p.mark}), the step does not say which: add "nth": ${p.place}`; }
      return `the line takes ${ORDINAL(p.place)} of those it finds (${p.mark}), the step ${ORDINAL(nths[0])} ("nth": ${nths[0]})`;
    }
  }
  // The whole text, capitals included.
  if (/\bexact\s*[:=]\s*(?:true|True)\b|\bExact\s*=\s*true\b/.test(bare) && !all.some(l => l.exact === true) && all.some(l => ['name', 'text', 'label', 'placeholder', 'alt', 'title'].some(k => l[k] != null))) return 'the line finds it by its whole text (exact), the step by a part of it: add "exact": true';
  // Only those that hold a text.
  const filter = bare.match(/\b(?:hasText|has_text|HasText)\s*[:=]\s*/);
  if (filter && !all.some(l => l.hasText != null || l.has != null)) {
    const held = text.slice(filter.index + filter[0].length).match(/^(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1/), mine = new Set(texts.flatMap(t => words(t)));
    if (held && words(held[2]).length && !words(held[2]).some(w => mine.has(w))) return `the line takes only what holds the text ${said1(held[2])} (a filter), the step's locator does not: add "hasText"`;
  }
  // Its role.
  const roles = [...text.matchAll(/(?:getByRole|get_by_role|GetByRole)\(\s*(?:(['"`])([\w-]+)\1|AriaRole\.(\w+))/g)].map(m => (m[2] ?? m[3]).toLowerCase());
  const mine = all.map(l => l.role).filter(r => typeof r === 'string').map(r => r.toLowerCase());
  if (roles.length && mine.length && !mine.some(r => roles.includes(r))) return `the line finds a ${said1(roles[0])}, the step a ${said1(mine[0])}`;
  // Every part of its selector, when the line has one selector and the step keeps some of it.
  const selectors = [];
  textsOf(text, (m, place, at) => { if (place) selectors.push([m.slice(1, -1), SELECTS.test(text.slice(Math.max(0, at - 80), at))]); return m; });
  if (selectors.length === 1 && selectors[0][1] && !/\$\{/.test(selectors[0][0])) {
    const parts = [...new Set(words(selectors[0][0]).filter(w => !FILLING.has(w) && !SELECTOR_WORDS.has(w)))], has = new Set(texts.flatMap(t => words(t)));
    const gone = parts.filter(w => !has.has(w));
    if (gone.length && gone.length < parts.length) return `the line finds it by ${said1(selectors[0][0])}, the step leaves out ${short(gone)}`;
  }
  return null;
}

// ── Which request a line waits for ───────────────────────────────────────────

const REQUEST_METHOD = /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/i;
// The arguments of a call, commas in quotes and brackets aside.
function argsOf(text) {
  const out = [];
  let depth = 0, from = 0, quoteChar = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoteChar) { if (c === '\\') i++; else if (c === quoteChar) quoteChar = null; continue; }
    if (c === '"' || c === "'" || c === '`') quoteChar = c;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) { out.push(text.slice(from, i).trim()); from = i + 1; }
  }
  return [...out, text.slice(from).trim()].filter(Boolean);
}
// The address a piece of code names, ${…} for what is known only when it runs; null when it cannot be read.
function addressIn(arg, names, depth = 0) {
  const t = String(arg).trim().replace(/;$/, ''), written = t.match(/^(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1$/);
  if (written) return written[2];
  const name = t.match(/^(?:[\w$]+\.){0,6}([A-Za-z_$][\w$]*)$/);
  if (!name || depth > 2) return null;
  const all = new Set((names(name[1]) || []).map(d => addressIn(d.text, names, depth + 1)));
  return all.size === 1 ? [...all][0] : null;
}
/** The requests a file's cy.intercept gives a name: [{ path, as, inside, method, address }]. names(name): what a name of the code is given. */
export function interceptsOf(path, lines, names) {
  const out = [];
  lines.forEach((raw, i) => {
    const at = raw.search(/\bcy\.intercept\s*\(/);
    if (at < 0 || /^\s*(?:\/\/|\*)/.test(raw)) return;
    let text = raw.slice(at), end = -1;
    const open = text.indexOf('(');
    // The whole call, and the links of the chain after it.
    for (let k = i + 1; ; k++) {
      const inside = between(text, open);
      end = text.length > open + 1 + inside.length ? open + 1 + inside.length : -1;
      if (k >= lines.length || k > i + 60 || text.length > 12000 || (end >= 0 && !/^\s*\./.test(lines[k]))) break;
      text += `\n${lines[k]}`;
    }
    if (end < 0) return;
    const args = argsOf(text.slice(open + 1, end)), first = addressIn(args[0] || '', () => null);
    let method = args.length > 1 && REQUEST_METHOD.test(first || '') ? first.toUpperCase() : null, target = (method ? args[1] : args[0]) || '';
    const object = target.startsWith('{');
    if (object) {
      const fields = new Map(argsOf(target.slice(1, -1)).map(f => f.match(/^(['"]?)(\w+)\1\s*(?::\s*([^]*))?$/)).filter(Boolean).map(f => [f[2], f[3] ?? f[2]]));
      const own = fields.has('method') ? addressIn(fields.get('method'), names) : null;
      method = REQUEST_METHOD.test(own || '') ? own.toUpperCase() : null;
      target = fields.get('url') ?? fields.get('path') ?? fields.get('pathname') ?? '';
      // Told by more than its address: by a query, a header, a host of its own.
      if (['query', 'headers', 'hostname', 'auth'].some(k => fields.has(k))) target = '';
    }
    const rest = args.slice(method && !object ? 2 : 1).join(',');
    out.push({ path, as: new Set([...text.slice(end).matchAll(/\.as\(\s*(['"`])([^'"`]+)\1/g)].map(x => x[2])), inside: new Set(stringsOf(rest)), method, address: target ? addressIn(target, names) : null });
  });
  return out;
}
/** The requests a line waits for, each as the ways in which it may be meant: [{ name, ways: [{ method, address } | { parts }] }]. Left out: what cannot be read. */
export function requestsOf(text, path, intercepts, names) {
  const cy = text.search(/\bcy\.wait\s*\(/);
  if (cy >= 0) {
    return [...between(text, text.indexOf('(', cy)).matchAll(/(['"`])@([\w./-]+)\1/g)].map(([, , name]) => {
      const meant = intercepts.filter(x => x.as.has(name)), own = meant.filter(x => x.path === path);
      const ways = own.length ? own : meant.length ? meant : intercepts.filter(x => x.inside.has(name));
      return { name, ways: ways.every(w => w.address != null) ? ways : [] };
    }).filter(r => r.ways.length);
  }
  const m = text.match(/\.(?:waitFor(?:Response|Request)|(?:expect|wait_for)_(?:response|request))\s*\(/);
  if (!m) return [];
  const call = between(text, m.index + m[0].length - 1), [first = ''] = argsOf(call), address = addressIn(first, names);
  if (address != null) return [{ name: address, ways: [{ method: null, address }] }];
  // A function that looks at the address: the parts it looks for.
  const parts = [...call.matchAll(/url(?:\(\))?\s*\.\s*(?:includes|endsWith|startsWith|endswith|startswith)\(\s*(['"`])((?:\\.|(?!\1)[^\\\n\r])*)\1|(['"])((?:\\.|(?!\3)[^\\\n\r])*)\3\s+in\s+\w+\.url\b|\burl(?:\(\))?\s*={2,3}\s*(['"`])((?:\\.|(?!\5)[^\\\n\r])*)\5/g)].map(x => x[2] ?? x[4] ?? x[6]).filter(p => p && !/\$\{/.test(p));
  return parts.length && !/\|\|/.test(call) && !/\sor\s/.test(call) ? [{ name: parts[0], ways: [{ method: null, parts }] }] : [];
}
/** How a check of a request differs from what its line waits for, in words, or null. */
export function otherRequest(asked, step, env = NOTHING) {
  const apart = (a) => { const m = a.match(/^(?:https?:\/\/[^/?#]*|\$\{[^}]*\})/); return { host: !!m, path: m ? a.slice(m[0].length) : a }; };
  const said = comesOutAs(String(step.address ?? ''), env.values);
  let why = null;
  for (const way of asked.ways) {
    const address = way.address == null ? null : norm(way.address), code = address == null ? null : apart(address);
    const fits = said.texts.some((t) => {
      if (way.parts) return way.parts.every(p => t.includes(norm(p).replace(/^https?:\/\/[^/?#]*/, '')));
      const own = apart(t);
      if (code.host && !own.host && !said.open) { why ||= `the code waits for ${said1(way.address)}, its host too: the check names none`; return false; }
      if (own.path === code.path) return true;
      // What is known only when it runs is anything: the rest is there, in its order.
      const pieces = code.path.split(/\$\{[^}]*\}/);
      if (pieces.length < 2 && !said.open) return false;
      if (said.open) return pieces.some(p => p.length > 1 && own.path.includes(p)) || own.path.length < 2;
      let at = 0;
      return own.path.startsWith(pieces[0]) && own.path.endsWith(pieces.at(-1)) && pieces.every((p) => { const k = own.path.indexOf(p, at); at = k + p.length; return k >= 0; });
    });
    if (!fits) { why ||= `the code waits for ${said1(way.address ?? way.parts.join(' … '))}, the check for ${said1(step.address ?? '')}: write the address as the code has it`; continue; }
    if (way.method && String(step.method ?? '').toUpperCase() !== way.method) { why = `the code waits for ${way.method}, the check for ${step.method ? said1(step.method) : 'any request'}`; continue; }
    return null;
  }
  return why;
}

// ── What a line does ─────────────────────────────────────────────────────────

const DOES = [
  ['open', /\bcy\.visit\s*\(|\.goto\s*\(|\b(?:driver|browser|webdriver)\.(?:get|url)\s*\(|navigate\(\)\s*\.\s*to\s*\(|\.GoToUrl\s*\(|\bopen\(\s*["'`]https?:|^(?:visit|Open Browser|Go To|New Page)\b/i],
  ['move', /\.(?:goBack|goForward|go_back|go_forward|reload|refresh|back|forward)\s*\(|\bcy\.go\s*\(|^(?:Go Back|Reload)/],
  ['press', /\.press\s*\(|\.(?:type|sendKeys|send_keys|SendKeys)\(\s*(?:['"`]\{[\w+{}]+\}['"`]|Keys?\.\w+)\s*[,)]|keyboard\.(?:press|down|up)\s*\(|^Press Keys?|^Keyboard Key/],
  ['type', /\.(?:fill|type|pressSequentially|sendKeys|send_keys|SendKeys|setValue|addValue|set_value|fill_in)\s*\(|^(?:Input Text|Input Password|Fill Text|Fill Secret|Type Text|fill_in)\b/],
  ['choose', /\.(?:selectOption|select_option|selectByVisibleText|selectByValue|selectByIndex|select_by_visible_text|select_by_value|select_by_index|SelectByText|SelectByValue|select)\s*\(|^(?:Select From List|Select Options)/],
  ['tick', /\.(?:check|uncheck|setChecked|set_checked)\s*\(|^(?:Select Checkbox|Unselect Checkbox|Check Checkbox|Uncheck Checkbox)/],
  ['hover', /\.(?:hover|moveToElement|move_to_element|moveTo)\s*\(|^(?:Mouse Over|Hover)/], ['upload', /\.(?:selectFile|attachFile|setInputFiles|set_input_files|uploadFile)\s*\(/], ['drag', /\.(?:dragTo|drag_to|dragAndDrop|drag_and_drop)\s*\(/],
  ['double', /\.(?:dblclick|doubleClick|double_click)\s*\(/], ['right', /\.(?:rightclick|rightClick|contextClick|context_click)\s*\(/],
  ['click', /\.(?:click|tap|submit)\s*\(|^(?:Click|click_on|click_button|click_link)\b/],
];
// What a step may be, to stand for a line that does this. A custom list is chosen from with clicks.
const DONE_BY = {
  open: ['open', 'reload', 'switchTab', 'back', 'forward', 'newTab'], move: ['reload', 'back', 'forward', 'open'], press: ['press', 'choose'], type: ['type', 'press', 'choose', 'upload', 'setValue'],
  choose: ['choose', 'click', 'tick'], tick: ['tick', 'untick', 'click'], hover: ['hover', 'click', 'scrollTo'], upload: ['upload', 'drag'], drag: ['drag', 'upload'], double: ['doubleClick'], right: ['rightClick'],
  // (A click is not done by moving the mouse over it: what opens on a click stays shut.)
  click: ['click', 'choose', 'tick', 'untick', 'press', 'upload', 'doubleClick', 'dialog', 'switchTab', 'type', 'drag', 'closeTab', 'submit', 'focus', 'setValue', 'newTab'],
};
// check() ticks and uncheck() unticks; setChecked(x) says which when it is written there. Null: either.
function ticks(code, value) {
  if (/\.uncheck\s*\(|^(?:Unselect|Uncheck) Checkbox/.test(code.trim())) return false;
  if (!/\.(?:setChecked|set_checked)\s*\(/.test(code)) return true;
  const flag = argsOf(value).find(a => /^(?:true|false|True|False)$/.test(a));
  return flag ? /^t/i.test(flag) : null;
}
// The keys a line presses, each as one name: "Enter", "{enter}", Keys.RETURN are the same key. Null when one of them cannot be read.
const KEY_NAMES = { return: 'enter', esc: 'escape', del: 'delete', ctrl: 'mod', control: 'mod', cmd: 'mod', command: 'mod', meta: 'mod', controlormeta: 'mod', option: 'alt', down: 'arrowdown', up: 'arrowup', left: 'arrowleft', right: 'arrowright', downarrow: 'arrowdown', uparrow: 'arrowup', leftarrow: 'arrowleft', rightarrow: 'arrowright', spacebar: 'space', pgup: 'pageup', pgdn: 'pagedown' };
const KNOWN_KEY = /^(?:enter|tab|escape|backspace|delete|space|arrow(?:up|down|left|right)|home|end|pageup|pagedown|insert|mod|shift|alt|f\d{1,2}|[a-z0-9])$/;
function keyOf(text) {
  const parts = String(text).trim().replace(/^\{|\}$/g, '').split('+').map(p => p.trim().toLowerCase().replace(/[_\s-]/g, '')).map(p => KEY_NAMES[p] || p);
  return parts.length && parts.every(p => KNOWN_KEY.test(p)) ? parts.sort().join('+') : null;
}
function keysOf(code, value) {
  const out = [], line = code.trim(), put = (text) => out.push({ key: keyOf(text), text: String(text).trim() });
  for (const m of code.replace(/(['"`])(?:\\.|(?!\1)[^\\\n\r])*\1/g, ' ').matchAll(/\bKeys?\.(\w+)/g)) put(m[1]);
  const texts = stringsOf(value);
  if (/^Press Keys?\b|^Keyboard Key\b/.test(line)) put(line.split(/\s{2,}|\t/).pop());
  else if (/\.press\s*\(|keyboard\.(?:press|down|up)\s*\(/.test(code)) { if (texts.length) put(texts.at(-1)); }
  else for (const t of texts) for (const k of t.matchAll(/\{([\w+]+)\}/g)) put(k[1]);
  return out.length && out.every(k => k.key) ? out : null;
}
/** What a line of code does: { does, value }, or null. */
export function readAction(code) {
  for (const [does, re] of DOES) { const m = code.match(re); if (m) { const at = code.indexOf('(', m.index); return { does, value: at < 0 ? '' : between(code, code.indexOf('(', m.index + Math.max(0, m[0].lastIndexOf('(')) - (m[0].endsWith('(') ? 0 : 0))) }; } }
  return null;
}
export const DOING = ['focus', 'blur', 'submit', 'scrollTo', 'setValue', 'newTab', 'windowSize', 'setCookie', 'deleteCookies', 'setStorage', 'clearStorage', 'clock', 'clockForward', 'location', 'open', 'reload', 'back', 'forward', 'click', 'doubleClick', 'rightClick', 'hover', 'type', 'choose', 'tick', 'untick', 'press', 'upload', 'drag', 'scroll', 'dialog', 'switchTab', 'closeTab', 'goOffline', 'goOnline'];
export const doneBy = (step) => DOING.find(v => step[v] != null) || null;
// Cypress's visit fails the test when the page answers 400 or more, unless it says
// failOnStatusCode: false; so does a run, unless the step says "status": "any". Options the line
// does not show (a name for them) may say either: then nothing is said.
function visitStatus(code, args, step) {
  if (!/\bcy\.visit\s*\(/.test(code)) return null;
  if (/\bfailOnStatusCode\s*:\s*false\b/.test(args)) return step.status === 'any' ? null : 'the code lets the page answer anything (failOnStatusCode: false), the step does not: give it "status": "any"';
  const all = argsOf(args);
  const shown = all.length === 1 || (all.length === 2 && /^\{/.test(all[1]));
  return shown && step.status === 'any' ? 'the step lets the page answer anything, the code does not: its visit fails on an answer of 400 or more' : null;
}
/** How a step differs from the line it stands for, in words, or null. */
export function differsFromAction(code, step, env = NOTHING) {
  const said = readAction(code);
  if (!said) return null;
  const verb = doneBy(step);
  if (!(DONE_BY[said.does] || []).includes(verb)) return `the line does ${said1(said.does)}, the step ${said1(verb || Object.keys(step)[0])}`;
  if (said.does === 'open' && verb === 'open') { const status = visitStatus(code, said.value, step); if (status) return status; }
  // Ticked is not unticked.
  if (said.does === 'tick' && (verb === 'tick' || verb === 'untick')) { const on = ticks(code, said.value); if (on != null && on !== (verb === 'tick')) return `the line ${on ? 'ticks' : 'unticks'} it, the step ${on ? 'unticks' : 'ticks'} it`; }
  // The key that is pressed is the line's.
  if (said.does === 'press' && verb === 'press') { const keys = keysOf(code, said.value), mine = typeof step.press === 'string' && !VARIABLE.test(step.press) ? keyOf(step.press) : null; if (keys && mine && !keys.some(k => k.key === mine)) return `the line presses ${short(keys.map(k => k.text))}, the step ${said1(step.press, 40)}`; }
  if (!['type', 'choose', 'open'].includes(said.does) || (said.does === 'choose' && verb !== 'choose')) return null;
  // What is typed, chosen or opened is what the line says.
  const own = literals(said.value).filter(l => l.text && !(l.number && said.does !== 'type')).map(l => ({ ...l, text: l.text.replace(/\{\w+(?:\+\w+)*\}/g, '').trim(), part: l.part || joined(said.value) })).filter(l => l.text && !(l.number && /[,:{]/.test(said.value)));
  const { texts, open } = comesOutAs(step[verb], env.values);
  if (!own.length || open || verb === 'press') return null;
  const address = said.does === 'open';
  // Several options of one list: the same ones, whatever their order.
  if (verb === 'choose' && Array.isArray(step.choose)) {
    const chosen = step.choose.map(x => norm(String(x)));
    return own.every(l => chosen.includes(l.text) || l.part) && (own.length >= chosen.length || /\.\.\.|\w+\s*\)/.test(code)) ? null : `the line chooses ${own.map(l => `“${l.text}”`).join(', ').slice(0, 200)}, the step ${chosen.map(x => `“${x}”`).join(', ').slice(0, 200)}`;
  }
  if (address) { const first = own[0], l = path(first.text.replace(/^[./]*(?=\/)/, '')); return texts.some(e => path(e) === l || (first.part && path(e).includes(l))) ? null : `the line opens ${said1(first.text)}, the step ${said1(step[verb])}`; }
  return own.some(l => texts.some(e => e === l.text || (l.part && e.includes(l.text)) || (l.number && Number(e) === Number(l.text)))) ? null : `the line ${said.does === 'type' ? 'types' : 'chooses'} ${short(own.map(l => l.text))}, the step ${said1(step[verb], 40)}`;
}
