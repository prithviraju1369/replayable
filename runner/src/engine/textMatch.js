// Is this text visible on the page? Runs inside the page (page.evaluate), so it must be
// self-contained. Both replay engines use the same rules (the extension's copy is
// findVisibleText in replay/stepExecutor.js; change both):
//  - case-insensitive substring, whitespace collapsed on both sides (the recorder stores
//    innerText, which has line breaks where the DOM has block boundaries);
//  - only VISIBLE matches count: a hidden copy of the text earlier in the DOM neither
//    satisfies "visible" nor blocks a later visible one, and does not fail "not visible";
//    text in a closed section (<details>) is hidden too, though browsers give it a size;
//  - first an element whose own text nodes contain it; failing that, text split across
//    inline children ("<b>Order</b> confirmed") through the rendered text of the tightest
//    element that contains it.
// Playwright's getByText().first() looked at the first DOM match only (hidden or not) and
// .count() counted hidden nodes, which is why this is evaluated in the page instead.
// `looked`: the text, or { text, matchCase: true } when its capitals count (a step that came
// from code; the extension's copy has only the first).
export function findVisibleTextInPage(looked) {
  const matchCase = !!looked && typeof looked === 'object' && looked.matchCase === true;
  const collapse = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const normalize = (s) => (matchCase ? collapse(s) : collapse(s).toLowerCase());
  const needle = normalize(matchCase ? looked.text : looked);
  if (!needle || !document.body) return false;
  const isVisible = (el) => {
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') return false;
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility()) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  const SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1 };
  const all = [];
  const walk = (node) => { for (const el of node.children) { if (SKIP[el.tagName]) continue; all.push(el); if (el.shadowRoot) walk(el.shadowRoot); walk(el); } };
  walk(document.body);
  for (const el of all) {
    if (el.tagName === 'DETAILS' && !el.open) continue;   // its own words are in the closed part; its heading is an element
    let own = '';
    for (const n of el.childNodes) if (n.nodeType === 3) own += ' ' + n.textContent;
    const haystack = normalize(own) || (el.tagName === 'INPUT' && /^(submit|button|reset)$/.test(el.type) ? normalize(el.value) : '');
    if (haystack.includes(needle) && isVisible(el)) return true;
  }
  // Rendered text (innerText leaves out visibility:hidden text; for an element that is not
  // rendered at all it falls back to textContent, so display:none subtrees are skipped
  // explicitly), from the body down to the tightest visible element containing the needle.
  const rendered = (el) => normalize(typeof el.innerText === 'string' ? el.innerText : el.textContent);
  const tightest = (el) => {
    let inChild = false;
    for (const child of el.children) {
      if (SKIP[child.tagName] || getComputedStyle(child).display === 'none') continue;
      if (!rendered(child).includes(needle)) continue;
      inChild = true;
      const hit = tightest(child);
      if (hit) return hit;
    }
    return !inChild && isVisible(el) ? el : null;
  };
  return rendered(document.body).includes(needle) && tightest(document.body) !== null;
}
