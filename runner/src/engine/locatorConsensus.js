// Runs inside the page (page.evaluate) to resolve a self-healing locator chain by
// consensus: every selector is evaluated, each visible element it matches gets that
// selector's vote (weight falls with chain position; a selector matching several elements
// votes with half weight for each), the element with the most votes wins and a tie goes
// to the earliest selector. "First selector that matches anything visible" let one
// drifted selector pick the wrong element while the rest of the chain agreed on the
// right one.
//
// Mirrors the extension's src/selectors/consensus.js (chooseByConsensus); change both.
// Everything here must be self-contained: it is serialised into the page.
//
// `input` is the selector array, or { selectors, attached, pin }:
//   attached: a match counts without being visible (a hidden <input type="file">);
//   pin: remember the winning element on the document so the caller can take a handle to
//        exactly that node (selfHealingLocator.pinnedHandle) instead of trusting that
//        `.nth(k)` still points at it a round trip later;
//   words: what a check's element must read (wordsFit.js wordsOf).
// Besides the vote, the result says how much to trust it: `strong` is true when the winner
// is matched by the primary selector (chain index 0) or by a strict majority of the valid
// selectors. A weak winner may only be a class/positional fallback matching the old or
// half-rendered page, so the caller keeps polling for a grace period before accepting it
// (the extension applies the same rule in replay/stepExecutor.js).
export function resolveChainInPage(input) {
  const selectors = Array.isArray(input) ? input : input.selectors;
  const attached = !Array.isArray(input) && input.attached === true;
  const pin = !Array.isArray(input) && input.pin === true;
  const PIN_KEY = Symbol.for('qa.replay.pinned');
  // Selector engine mirroring the extension's selectors/shadowQuery.js and Playwright's
  // defaults: CSS pierces open shadow roots, ` >> ` chains parts (each evaluated inside the
  // previous part's matches), `text="…"` is the tightest element with exactly that text,
  // XPath stays in the light DOM.
  const CHAIN = ' >> ';
  const isXPathPart = (p) => { const t = p.trim(); return t.startsWith('xpath=') || t.startsWith('/') || t.startsWith('(/') || t.startsWith('./'); };
  const normText = (el) => (el.textContent || '').replace(/\s+/g, ' ').trim();
  const allDeep = (root) => {
    const out = [];
    const walk = (node) => { for (const el of node.children) { out.push(el); if (el.shadowRoot) walk(el.shadowRoot); walk(el); } };
    if (root && root.shadowRoot) walk(root.shadowRoot);
    if (root) walk(root);
    return out;
  };
  const queryPart = (part, ctx) => {
    const p = part.trim();
    if (isXPathPart(p)) {
      const expr = p.startsWith('xpath=') ? p.slice(6) : p;
      const ctxNode = ctx && ctx.nodeType === 11 && ctx.host ? ctx.host : ctx;
      const out = [];
      const r = document.evaluate(expr, ctxNode, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      for (let i = 0; i < r.snapshotLength; i++) out.push(r.snapshotItem(i));
      return out;
    }
    if (/^text=/.test(p)) {
      let wanted = p.slice(5); try { wanted = JSON.parse(wanted); } catch { wanted = wanted.replace(/^["']|["']$/g, ''); }
      wanted = wanted.replace(/\s+/g, ' ').trim();
      const hits = allDeep(ctx).filter(el => normText(el) === wanted);
      // Tightest exact match, lifted to an interactive parent with the same text
      // (<button><span>Remove</span></button> → the button).
      const interactive = (el) => /^(BUTTON|A|LABEL|SUMMARY|OPTION|LI|TD|TH|SELECT)$/.test(el.tagName) || /^(button|link|tab|menuitem|option|checkbox|radio|switch|treeitem|row|gridcell|cell)$/.test(el.getAttribute('role') || '');
      const tight = hits.filter(el => !hits.some(o => o !== el && el.contains(o)));
      const lifted = tight.map(el => { let cur = el; while (cur.parentElement && hits.includes(cur.parentElement) && interactive(cur.parentElement)) cur = cur.parentElement; return cur; });
      return lifted.filter((el, i) => lifted.indexOf(el) === i);
    }
    const css = p.startsWith('css=') ? p.slice(4) : p;
    document.createDocumentFragment().querySelector(css); // throws on a malformed selector
    return allDeep(ctx).filter(el => el.matches(css));
  };
  const queryAll = (selector) => {
    const parts = String(selector).includes(CHAIN) ? String(selector).split(CHAIN) : [String(selector)];
    let contexts = [document];
    for (const part of parts) {
      const next = [];
      for (const ctx of contexts) for (const el of queryPart(part, ctx)) if (!next.includes(el)) next.push(el);
      contexts = next;
      if (!contexts.length) break;
    }
    return contexts;
  };
  // Playwright's notion of visible: a non-empty box and not hidden by CSS.
  const isVisible = (el) => {
    if (!(el instanceof Element)) return false;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  // ── the words a check's element must have (wordsFit.js wordsOf) ──
  // Leaves out what only looks like the thing, or stands where it stood, and reads otherwise.
  // Kept whatever it reads: what a selector that names it finds alone. Text that is no
  // control's caption is kept too when a class still finds it alone: a hotel's name in its
  // place is data, "Save" on a button is what the button is.
  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const fitsWords = (el, words) => {
    const parts = words.parts;
    const reads = (text) => {
      const s = norm(text).toLowerCase();
      if (words.numbers) { const p = s.split(/\d[\d.,]*/); return p.length === parts.length && p.every((x, i) => x === parts[i]); }
      const last = parts[parts.length - 1];
      if (!s.startsWith(parts[0]) || !s.endsWith(last)) return false;
      let at = parts[0].length;
      for (const part of parts.slice(1, -1)) { const i = s.indexOf(part, at); if (i < 0) return false; at = i + part.length; }
      return parts.length === 1 ? s === parts[0] : at <= s.length - last.length;
    };
    return [el.textContent, el.innerText, /^(submit|button|reset)$/.test(el.type) && el.tagName === 'INPUT' ? el.value : ''].some(reads);
  };
  const keepFitting = (matches, words) => {
    const caption = (el) => { const c = el.closest && el.closest('button, summary, label, input, [role="button"], [role="tab"], [role="menuitem"], [role="switch"]'); return !!c && norm(c.textContent) === norm(el.textContent); };
    const alone = (el, says) => matches.some((m, i) => m && m.all.length === 1 && m.all[0] === el && words.says[i] === says);
    // A step that acts (`words.acts`) refuses less, a button may be renamed: only what few of the
    // selectors find, none of them by a name, and which reads as something else altogether.
    const actsOn = (el) => {
      const by = matches.flatMap((m, i) => (m && m.visible.includes(el) ? [i] : []));
      if (by[0] === 0 || by.length * 2 > matches.filter(Boolean).length || by.some(i => words.says[i] === 'name')) return true;
      const text = norm(el.tagName === 'INPUT' ? el.value : el.innerText || el.textContent).toLowerCase(), was = norm(words.reads).toLowerCase();
      return !text || text.includes(was) || (/\p{L}{3}/u.test(text) && was.includes(text));
    };
    const keep = new Map();
    const kept = (el) => {
      if (!keep.has(el)) keep.set(el, words.acts ? actsOn(el) || fitsWords(el, words) : fitsWords(el, words) || alone(el, 'name') || (!words.always && !caption(el) && alone(el, 'look')));
      return keep.get(el);
    };
    let closest = null, most = 0;
    const left = matches.map(m => {
      if (!m) return null;
      const visible = m.visible.filter(kept);
      for (const el of m.visible) {
        if (kept(el)) continue;
        const n = matches.filter(o => o && o.visible.includes(el)).length;
        if (n > most && norm(el.textContent)) { most = n; closest = norm(el.textContent).slice(0, 200); }
      }
      return { all: m.all, visible, misfit: visible.length < m.visible.length };
    });
    return { matches: left, closest };
  };
  // ── end of the words ──
  const words = (!Array.isArray(input) && input.words) || null;
  const relaxedUsed = [];
  // A selector of `words.relaxed`; one that ends in `reads=` is any element there that reads so.
  const queryReading = (selector) => {
    const m = /^(?:(.*) >> )?reads=$/.exec(selector);
    if (!m) return queryAll(selector).filter(el => el instanceof Element && fitsWords(el, words));
    const hits = (m[1] ? queryAll(m[1]) : [document]).flatMap(allDeep).filter(el => fitsWords(el, words));
    return hits.filter((el, i) => hits.indexOf(el) === i && !hits.some(o => o !== el && el.contains(o)));
  };
  let matches = selectors.map((selector, i) => {
    let all;
    try { all = queryAll(selector); } catch { return null; }
    // Nothing reads exactly what was recorded: the same place, with the words that stay.
    if (!all.length && words && words.relaxed[i]) {
      try { all = queryReading(words.relaxed[i]); relaxedUsed[i] = all.length > 0; } catch { all = []; }
    }
    return { all, visible: attached ? all.filter(el => el instanceof Element) : all.filter(isVisible) };
  });
  let closest = null;
  if (words) { const r = keepFitting(matches, words); matches = r.matches; closest = r.closest; }
  const n = matches.length;
  const valid = matches.filter(Boolean).length;
  const primaryVisible = !!(matches[0] && matches[0].visible.length > 0);
  const scores = new Map();
  const first = new Map();
  for (let i = 0; i < n; i++) {
    const m = matches[i];
    if (!m || m.visible.length === 0) continue;
    const weight = (n - i) / (m.visible.length > 1 ? 2 : 1);
    for (const el of m.visible) {
      scores.set(el, (scores.get(el) || 0) + weight);
      if (!first.has(el)) first.set(el, i);
    }
  }
  const outcomesWithout = matches.map(m => !m ? { outcome: 'invalid' } : m.all.length === 0 ? { outcome: 'not-found', matches: 0 } : { outcome: m.misfit ? 'mismatch' : 'hidden', matches: m.all.length });
  if (scores.size === 0) { if (pin) delete document[PIN_KEY]; return { found: false, valid, primaryVisible: false, outcomes: outcomesWithout, ...(words ? { closest } : {}) }; }
  let winner = null, best = -1;
  for (const [el, score] of scores) {
    const fi = first.get(el);
    if (score > best || (score === best && fi < first.get(winner))) { winner = el; best = score; }
  }
  const selectorIndex = first.get(winner);
  const nth = Math.max(0, matches[selectorIndex].all.indexOf(winner));
  let dissent = 0;
  const outcomes = matches.map((m, i) => {
    if (!m) return { outcome: 'invalid' };
    if (m.all.length === 0) return { outcome: 'not-found', matches: 0 };
    if (m.visible.length === 0) return { outcome: m.misfit ? 'mismatch' : 'hidden', matches: m.all.length };
    if (i === selectorIndex) return { outcome: 'used', matches: m.all.length };
    if (m.visible.includes(winner)) return { outcome: 'agree', matches: m.all.length };
    dissent++;
    return { outcome: 'mismatch', matches: m.all.length };
  });
  const agree = matches.filter(m => m && m.visible.includes(winner)).length;
  const strong = selectorIndex === 0 || agree * 2 > valid;
  if (pin) document[PIN_KEY] = winner;
  return { found: true, selectorIndex, nth, votes: Math.round(best * 100) / 100, dissent, agree, valid, strong, primaryVisible, outcomes, ...(relaxedUsed[selectorIndex] ? { relaxed: true } : {}) };
}
