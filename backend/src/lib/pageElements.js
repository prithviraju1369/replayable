// Page elements: what a website is, what an element is called, when two look alike (pure; the
// reads and writes are in services/pageElementService.js).
import crypto from 'node:crypto';
import { targetName, codeWords } from './runPage/stepWords.js';

export const MOST_LOCATORS = 7;
export const MOST_LENGTH = 4000;
export const NAME_MOST = 120;
export const LOCATOR_COLUMNS = [1, 2, 3, 4, 5, 6, 7].map((i) => `locator_value_${i}`);
// A check of several values keeps the selectors of each one in its own settings, with the first copied
// beside them: changing the copy alone would leave the check in two minds. Not shared (SQL, on `actions a`).
export const SHARED_SQL = `(a.action_type IS DISTINCT FROM 'assert-compare' AND NOT (a.action_type = 'assert-list' AND COALESCE(a.value, '') LIKE '%"each":%'))`;

const TWO_PART = /^(co|com|org|net|gov|ac|edu|or|ne|go)\.[a-z]{2}$/;
// Places that host many customers' sites, each under its own name.
const SHARED_HOSTS = ['github.io', 'gitlab.io', 'vercel.app', 'netlify.app', 'herokuapp.com', 'pages.dev', 'workers.dev', 'web.app', 'firebaseapp.com', 'azurewebsites.net', 'cloudfront.net', 'amazonaws.com', 'onrender.com', 'fly.dev', 'myshopify.com', 'ngrok.io', 'ngrok-free.app', 'ngrok.app', 'surge.sh', 'run.app', 'azurestaticapps.net', 'appspot.com', 'force.com', 'sharepoint.com', 'wordpress.com', 'blogspot.com', 'webflow.io', 'wixsite.com', 'lovable.app', 'replit.app'];
/** The website an address is of: example.com for www. and staging.example.com. '' when it names none. */
export function siteOf(address) {
  let u;
  try { u = new URL(String(address || '')); } catch { return ''; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (/^[\d.]+$/.test(host) || host.startsWith('[') || !host.includes('.') || host.endsWith('.localhost')) return u.port ? `${host}:${u.port}` : host;
  const parts = host.split('.');
  const shared = SHARED_HOSTS.find((s) => host.endsWith(`.${s}`));
  if (shared) return host;
  const two = parts.slice(-2).join('.');
  return TWO_PART.test(two) && parts.length >= 3 ? parts.slice(-3).join('.') : two;
}
/** "/search/findHotels.mi" of an address, without its question part. */
export function pageOf(address) {
  try { const u = new URL(String(address || '')); return /^https?:$/.test(u.protocol) ? u.pathname.slice(0, 300) || '/' : null; } catch { return null; }
}

/** A step's selectors in order, without the empty places. */
export const locatorsOf = (row) => LOCATOR_COLUMNS.map((c) => row?.[c]).filter((v) => typeof v === 'string' && v !== '');

const stable = (v) => (Array.isArray(v) ? v.map(stable) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])])) : v);
export const sameFrame = (a, b) => JSON.stringify(stable(a ?? null)) === JSON.stringify(stable(b ?? null));
// What a new step is matched by. Not the website: the same selectors are one element on every website
// (owner, 2026-12-16), which also joins a staging site that has a name of its own with the live one.
export function fingerprintOf(locators, frameChain = null) {
  return crypto.createHash('sha256').update(JSON.stringify([locators, stable(frameChain ?? null)])).digest('hex');
}

/** What a person or a program sends as selectors, cleaned; throws in words. */
export function cleanLocators(given) {
  const bad = (m) => Object.assign(new Error(m), { status: 400, code: 'BAD_INPUT' });
  if (!Array.isArray(given)) throw bad('locators is a list of selectors');
  if (given.some((v) => v != null && typeof v !== 'string')) throw bad('A selector is a text');
  const list = [...new Set(given.map((v) => (v || '').trim()).filter(Boolean))];
  if (!list.length) throw bad('An element needs at least one selector');
  if (list.length > MOST_LOCATORS) throw bad(`An element has at most ${MOST_LOCATORS} selectors`);
  if (list.some((v) => v.length > MOST_LENGTH)) throw bad(`A selector is at most ${MOST_LENGTH} characters`);
  return list;
}

// ── Its name ──
const TAG_NOUN = { button: 'button', a: 'link', input: 'field', textarea: 'field', select: 'list', img: 'image', h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', summary: 'section', option: 'choice', table: 'table', form: 'form', iframe: 'frame' };
const ROLE_NOUN = { button: 'button', link: 'link', tab: 'tab', checkbox: 'checkbox', radio: 'choice', option: 'choice', menuitem: 'menu item', textbox: 'field', combobox: 'field', searchbox: 'field', switch: 'switch', dialog: 'window', heading: 'heading' };
const ACTION_NOUN = { fill: 'field', select: 'list', check: 'checkbox', upload: 'file field' };
function lastPart(selector) {
  const s = String(selector);
  if (s.startsWith('/') || s.startsWith('(')) {
    // The last step outside of quotes and brackets.
    let depth = 0, quote = null, at = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (quote) { if (c === quote) quote = null; } else if (c === '"' || c === "'") quote = c; else if (c === '[') depth++; else if (c === ']') depth--; else if (c === '/' && depth === 0) at = i + 1;
    }
    return s.slice(at);
  }
  return s.split(' >> ').pop().split(/\s*[>+~]\s*|\s+(?![^[]*\])/).filter(Boolean).pop() || s;
}
export function nounOf(action) {
  const type = action?.action_type;
  if (ACTION_NOUN[type]) return ACTION_NOUN[type];
  for (const s of locatorsOf(action)) {
    const own = lastPart(s);
    const role = own.match(/role=['"]?([a-z]+)/i)?.[1]?.toLowerCase();
    if (ROLE_NOUN[role]) return ROLE_NOUN[role];
    const kind = own.match(/type=['"]?(checkbox|radio|submit|button)/i)?.[1]?.toLowerCase();
    if (kind) return kind === 'checkbox' ? 'checkbox' : kind === 'radio' ? 'choice' : 'button';
    const tag = own.match(/^([a-z][a-z0-9]*)/i)?.[1]?.toLowerCase();
    if (TAG_NOUN[tag]) return TAG_NOUN[tag];
  }
  return '';
}
/** "Sign in button", "Member number field": what a step's element is called until a person names it. */
export function nameFor(action) {
  const noun = nounOf(action);
  let said = targetName(locatorsOf(action)) || codeWords(action) || '';
  said = said.replace(/^#/, '').replace(/\bbtn\b/gi, '').replace(/\s+/g, ' ').trim();
  // No words, or only a number (the 24 of a calendar): the label it sits under, as "Thu Dec 24 2026".
  if (!said || /^\d+$/.test(said)) {
    const labels = locatorsOf(action).flatMap((l) => [...l.matchAll(/aria-label=(['"])(.+?)\1/g)].map((m) => m[2].trim()));
    if (labels.length) said = labels[0].length > 60 ? `${labels[0].slice(0, 60)}…` : labels[0];
  }
  if (!said) return noun ? `Unnamed ${noun}` : 'Unnamed element';
  if (!/\{\{/.test(said)) said = said[0].toUpperCase() + said.slice(1);
  const full = noun && !said.toLowerCase().endsWith(noun) && !/^link to /i.test(said) ? `${said} ${noun}` : said;
  return full.slice(0, NAME_MOST);
}
export function cleanName(name) {
  const n = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (!n) throw Object.assign(new Error('Give the element a name'), { status: 400, code: 'BAD_INPUT' });
  if (n.length > NAME_MOST) throw Object.assign(new Error(`A name is at most ${NAME_MOST} characters`), { status: 400, code: 'BAD_INPUT' });
  return n;
}

// ── What a step calls its element ──
// A step keeps the words its element had when it was recorded or checked: what a click says ({ label,
// within } in visual_check_data), what a check says it looks at (`target` in its value). A repaired
// selector still finds the same thing, so they stay; when a person gives the element another name while
// changing it, the steps say that name, or a step would say “Add to cart” and look at “Remove”
//.
const SAYS_LABEL = new Set(['click', 'dblclick', 'rightclick', 'hover']);
const SAYS_TARGET = new Set(['assert-element-has', 'remember', 'assert-accessible', 'assert-looks-same']);
// "It is shown": the text is its name and is not compared, unless it checks that too (`validate`).
const saysText = (a) => (a.action_type === 'assert-element-visible' || a.action_type === 'assert-element-not-visible') && a.input_type !== 'validate';
const dataOf = (v) => { if (v && typeof v === 'object') return v; try { return JSON.parse(v); } catch { return null; } };
const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** The words it keeps: { label, within } | { target } | { text } | null when it is named from its selectors alone. */
export function saidOf(action) {
  if (SAYS_LABEL.has(action.action_type)) {
    const d = dataOf(action.visual_check_data);
    return isPlain(d) && typeof d.label === 'string' && d.label.trim() ? { label: d.label, within: typeof d.within === 'string' ? d.within : null } : null;
  }
  if (saysText(action)) return typeof action.value === 'string' && action.value.trim() ? { text: action.value } : null;
  if (!SAYS_TARGET.has(action.action_type)) return null;
  const v = dataOf(action.value);
  return isPlain(v) && typeof v.target === 'string' && v.target.trim() ? { target: v.target } : null;
}
/** The step with other words (`said`, as saidOf gives them): the one column that changes, or null. */
export function sayIn(action, said) {
  if (!said || !saidOf(action)) return null;
  if ('label' in said && SAYS_LABEL.has(action.action_type)) {
    const { within: _was, ...rest } = dataOf(action.visual_check_data);
    return { visual_check_data: { ...rest, label: said.label, ...(said.within ? { within: said.within } : {}) } };
  }
  if ('text' in said && saysText(action)) return { value: said.text };
  if ('target' in said && SAYS_TARGET.has(action.action_type)) return { value: JSON.stringify({ ...dataOf(action.value), target: said.target }) };
  return null;
}
/** What a step says for an element of this name: "Remove button" is said “Remove”, as a click on one is. */
export function wordsFor(action, name) {
  const noun = nounOf(action), n = cleanName(name);
  const bare = noun && n.toLowerCase().endsWith(` ${noun}`) ? n.slice(0, -noun.length - 1).trim() : n;
  return SAYS_LABEL.has(action.action_type) ? { label: bare } : saysText(action) ? { text: bare } : { target: `“${bare}”` };
}

// ── Alike ──
// A selector that only says a place in the page ("/html/body/div[3]", "(…)[2]") tells nothing apart.
const placeOnly = (s) => /^\/html\b/.test(s) || /^(html|body)\b/.test(s) || /\)\[\d+\]$/.test(s) || (/:nth-(child|of-type)\(/.test(s) && !/[#[]/.test(s));
/** Two elements that may be the same one: the first selector of one is among the other's (one changed since,
 *  with its old selectors kept, is still offered), or two are the same. */
export function looksAlike(a, b) {
  if (!sameFrame(a.frame_chain, b.frame_chain)) return false;
  if ((b.locators.includes(a.locators[0]) && !placeOnly(a.locators[0])) || (a.locators.includes(b.locators[0]) && !placeOnly(b.locators[0]))) return true;
  const theirs = new Set(b.locators);
  return a.locators.filter((l) => theirs.has(l) && !placeOnly(l)).length >= 2;
}
