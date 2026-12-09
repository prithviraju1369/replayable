// A locator as the code wrote it, in the two languages every engine of ours reads (CSS and
// XPath), when they can say EXACTLY the same, and null when they cannot. Nothing here is a
// guess: a translation that finds a little more or a little less than the code's own
// locator would let "is not shown" pass on an element that is there.
//
// What it is for:
//   - the first selector of a step's chain, once the first run has seen that it names the
//     element the code's locator names (the team's own selector stays the step's first);
//   - a step about an element that is not there to be read (is not shown, how many there
//     are), so that such a step also runs in the person's own browser.
// A step with no translation is found by the engine with the code's locator itself.

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k) && o[k] != null;
const cssString = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\a ')}"`;
const xpathString = (s) => {
  const t = String(s);
  if (!t.includes("'")) return `'${t}'`;
  if (!t.includes('"')) return `"${t}"`;
  return `concat(${t.split("'").map(p => `'${p}'`).join(`,"'",`)})`;
};

// Is there anything in the locator that CSS and XPath have no word for?
function plain(l) {
  return isObject(l) && !has(l, 'has') && !has(l, 'frame') && l.visible == null && !(has(l, 'nth') && !Number.isInteger(l.nth));
}
// A comma at the top of a selector: "a, b" inside "x …" would bind only to its first part.
function topComma(css) {
  let depth = 0, quote = null;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) return true;
  }
  return false;
}

/** CSS that finds exactly what the locator finds, or null. */
export function toCss(l) {
  if (!plain(l) || has(l, 'nth') || has(l, 'hasText')) return null;
  let own = null;
  if (has(l, 'css')) own = String(l.css).trim();
  else if (has(l, 'testId') && typeof l.testId === 'string') own = `[${l.attr || 'data-testid'}=${cssString(l.testId)}]`;
  else if (has(l, 'placeholder') && l.exact === true && typeof l.placeholder === 'string') own = `[placeholder=${cssString(l.placeholder)}]`;
  else if (has(l, 'alt') && l.exact === true && typeof l.alt === 'string') own = `[alt=${cssString(l.alt)}]`;
  else if (has(l, 'title') && l.exact === true && typeof l.title === 'string') own = `[title=${cssString(l.title)}]`;
  // "> li", "+ p": relative to what it is in, which CSS says only together with it.
  if (!own || (/^[>+~]/.test(own) && !has(l, 'in'))) return null;
  if (!has(l, 'in')) return own;
  const outer = toCss(l.in);
  if (outer == null || topComma(own) || topComma(outer)) return null;
  return `${outer} ${own}`;
}

// One simple CSS selector as an XPath step: a tag, an id, classes, whole attributes.
export function cssToXPathStep(css) {
  let rest = String(css).trim();
  const tag = rest.match(/^(\*|[a-zA-Z][\w-]*)/);
  let name = '*';
  if (tag) { name = tag[1].toLowerCase(); rest = rest.slice(tag[0].length); }
  const tests = [];
  while (rest) {
    let m;
    if ((m = rest.match(/^#([A-Za-z_][\w-]*)/))) tests.push(`@id=${xpathString(m[1])}`);
    else if ((m = rest.match(/^\.([A-Za-z_][\w-]*)/))) tests.push(`contains(concat(' ',normalize-space(@class),' '),${xpathString(` ${m[1]} `)})`);
    else if ((m = rest.match(/^\[([A-Za-z_][\w:-]*)=(?:"([^"\\]*)"|'([^'\\]*)'|([\w-]+))\]/))) tests.push(`@${m[1].toLowerCase()}=${xpathString(m[2] ?? m[3] ?? m[4])}`);
    else if ((m = rest.match(/^\[([A-Za-z_][\w:-]*)\^=(?:"([^"\\]+)"|'([^'\\]+)')\]/))) tests.push(`starts-with(@${m[1].toLowerCase()},${xpathString(m[2] ?? m[3])})`);
    else if ((m = rest.match(/^\[([A-Za-z_][\w:-]*)\*=(?:"([^"\\]+)"|'([^'\\]+)')\]/))) tests.push(`contains(@${m[1].toLowerCase()},${xpathString(m[2] ?? m[3])})`);
    else if ((m = rest.match(/^\[([A-Za-z_][\w:-]*)\]/))) tests.push(`@${m[1].toLowerCase()}`);
    else return null;
    rest = rest.slice(m[0].length);
  }
  if (name === '*' && !tests.length) return null;
  return `${name}${tests.map(t => `[${t}]`).join('')}`;
}
// A CSS selector made of such steps, "a b" and "a > b", as the path below an element.
export function cssToXPath(css) {
  const parts = [];
  let cur = '', depth = 0, quote = null, join = '//';
  const push = () => { const t = cur.trim(); cur = ''; if (!t) return false; const step = cssToXPathStep(t); if (!step) return null; parts.push(join + step); return true; };
  const s = String(css).trim();
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) { cur += c; if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'") { quote = c; cur += c; continue; }
    if (c === '[' || c === '(') depth++;
    if (c === ']' || c === ')') depth--;
    if (depth === 0 && /[\s>+~,]/.test(c)) {
      let j = i, seen = '';
      while (j < s.length && /[\s>+~,]/.test(s[j])) { seen += s[j]; j++; }
      const comb = seen.replace(/\s/g, '');
      if (comb !== '' && comb !== '>') return null;
      const pushed = push();
      if (pushed === null || (pushed === false && parts.length)) return null;
      join = comb === '>' ? '/' : '//';
      i = j - 1;
      continue;
    }
    cur += c;
  }
  if (push() !== true) return null;
  return parts.join('');
}

// Playwright's hasText with a string: the element's text, spaces collapsed, letters' case
// aside, contains it. XPath 1.0 lower-cases by naming the letters, so only a text whose
// letters it can name is translated.
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', LOWER = UPPER.toLowerCase();
const plainLetters = (t) => /^[\x20-\x7e]+$/.test(t);
const holdsText = (t) => `contains(translate(normalize-space(.),'${UPPER}','${LOWER}'),${xpathString(String(t).replace(/\s+/g, ' ').trim().toLowerCase())})`;

// The path below whatever the locator is in, or null.
function pathOf(l) {
  if (!plain(l)) return null;
  let own = null;
  if (has(l, 'css')) own = cssToXPath(l.css);
  else if (has(l, 'testId') && typeof l.testId === 'string') own = `//*[@${(l.attr || 'data-testid').toLowerCase()}=${xpathString(l.testId)}]`;
  else if (has(l, 'placeholder') && l.exact === true && typeof l.placeholder === 'string') own = `//*[@placeholder=${xpathString(l.placeholder)}]`;
  else if (has(l, 'xpath')) {
    // A path of its own, below what it is in: "//a" and ".//a"; "/html/…" only on the page.
    const x = String(l.xpath).trim();
    if (/^\.\/\//.test(x)) own = x.slice(1);
    else if (/^\.\//.test(x)) own = x.slice(1);
    else if (/^\/\/(?!\/)/.test(x) && !/\|/.test(x)) own = x;
    else return has(l, 'in') || has(l, 'hasText') || has(l, 'nth') ? null : x;
    if (/\|/.test(x)) return null;
  }
  // "> li": below what it is in, and nothing by itself.
  if (!own || (has(l, 'css') && !own.startsWith('//') && !has(l, 'in'))) return null;
  if (has(l, 'hasText')) {
    const kept = isObject(l.hasText) && typeof l.hasText.plain === 'string' ? l.hasText.plain : null;
    if ((kept == null && typeof l.hasText !== 'string') || !plainLetters(kept ?? l.hasText) || /\]\s*$/.test(own) === false && /[|]/.test(own)) return null;
    own += `[${kept == null ? holdsText(l.hasText) : `contains(normalize-space(.),${xpathString(kept.replace(/\s+/g, ' ').trim())})`}]`;
  }
  if (has(l, 'in')) {
    // Something numbered, inside which to look, is one element: its path in brackets.
    const outer = pathOf(l.in);
    if (outer == null) return null;
    own = `${outer}${own}`;
  }
  if (has(l, 'nth')) own = `(${own})[${l.nth === -1 ? 'last()' : l.nth + 1}]`;
  return own;
}
/** XPath that finds exactly what the locator finds, or null. */
export function toXPath(l) {
  // "Every one of these, inside every one of those" is one path; a number picks from all of
  // them together, as the code's own locators do.
  return pathOf(l);
}

/** The locator in a language every engine reads: [selector], or [] when there is none. */
export function written(l) {
  const css = toCss(l);
  if (css != null) return [css];
  const path = toXPath(l);
  return path != null && path.length <= 2000 ? [path] : [];
}
