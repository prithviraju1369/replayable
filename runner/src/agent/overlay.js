// The pointer, highlight, click ripple and loading bar the agent draws in the page it is
// driving, so a person watching the browser can see what it is about to do. Everything is
// pointer-events:none and its ids start with __qaa_, which the element list skips.
// The in-page script began as the Python agent's (ai_overlay.py). Since the live view
// (liveView.js) the drawn pointer follows the browser's REAL mouse: the agent moves the
// mouse along a short path (browser.js `travel`) and the page's own `mousemove` events
// place the drawing, so the picture and the page's hover states always agree. A new
// document starts with the pointer hidden and is told where the mouse is (`place`) as soon
// as it exists. All of this is for the person watching; nothing here tries to look like a
// person to the site.
export const INIT_SCRIPT = `
(function () {
  if (window.__qaa) return;

  const CSS = \`
    /* Everything INSIDE the drawings too: a site's own rule on svg or path (a hotel site
       has one) gave the arrow's shape pointer events back, and the arrow, which sits on
       the element about to be clicked, then took every click: each waited 20 s and failed. */
    #__qaa_cursor *, #__qaa_highlight *, #__qaa_ripple *, #__qaa_navbar * {
      pointer-events: none !important;
    }
    #__qaa_cursor {
      position: fixed !important;
      pointer-events: none !important;
      z-index: 2147483647 !important;
      width: 22px; height: 22px;
      left: -100px; top: -100px;
      transform: translate(-3px, -3px);
    }
    #__qaa_highlight {
      position: fixed !important;
      pointer-events: none !important;
      z-index: 2147483646 !important;
      border: 2px solid #6366f1;
      border-radius: 5px;
      box-shadow: 0 0 0 4px rgba(99,102,241,.18),
                  0 0 12px 2px rgba(99,102,241,.12);
      display: none;
      transition: left 180ms ease, top 180ms ease,
                  width 180ms ease, height 180ms ease;
    }
    #__qaa_ripple {
      position: fixed !important;
      pointer-events: none !important;
      z-index: 2147483647 !important;
      border-radius: 50%;
      background: rgba(99,102,241,.35);
      transform: translate(-50%,-50%);
      width: 0; height: 0; opacity: 1;
      display: none;
    }
    #__qaa_navbar {
      position: fixed !important;
      top: 0; left: 0;
      height: 3px; width: 0%;
      background: linear-gradient(90deg, #6366f1, #a855f7);
      pointer-events: none !important;
      z-index: 2147483647 !important;
      display: none;
    }
  \`;

  function install() {
    if (document.getElementById('__qaa_style')) return;

    const style = document.createElement('style');
    style.id = '__qaa_style';
    style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);

    const cursor = document.createElement('div');
    cursor.id = '__qaa_cursor';
    cursor.innerHTML = \`<svg width="22" height="22" viewBox="0 0 22 22" fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <filter id="qaa_glow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="1.5" result="blur"/>
          <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
        </filter>
      </defs>
      <path d="M3 1.5 L19 10 L11 11.5 L7.5 19 Z"
            fill="#6366f1" stroke="white" stroke-width="1.3"
            filter="url(#qaa_glow)"/>
    </svg>\`;

    const highlight = document.createElement('div');
    highlight.id = '__qaa_highlight';

    const ripple = document.createElement('div');
    ripple.id = '__qaa_ripple';

    const navbar = document.createElement('div');
    navbar.id = '__qaa_navbar';

    const root = document.body || document.documentElement;
    [cursor, highlight, ripple, navbar].forEach(el => root.appendChild(el));
  }

  // A target is a viewport rect {x, y, width, height} (what the agent passes: its selectors
  // may be XPath or shadow-DOM chains) or a CSS selector.
  function rectOf(target) {
    if (target && typeof target === 'object') return { left: target.x, top: target.y, width: target.width, height: target.height };
    let el = null;
    try { el = document.querySelector(target); } catch { el = null; }
    return el ? el.getBoundingClientRect() : null;
  }
  function center(target) {
    const r = rectOf(target);
    if (!r) return null;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, rect: r };
  }

  function place(x, y) {
    install();
    const el = document.getElementById('__qaa_cursor');
    if (el && Number.isFinite(x) && Number.isFinite(y)) { el.style.left = x + 'px'; el.style.top = y + 'px'; }
  }
  // The real mouse, wherever the agent moves it. Only the browser's own events count: a
  // page that dispatches its own mousemove does not move the drawing.
  window.addEventListener('mousemove', (e) => { if (e.isTrusted) place(e.clientX, e.clientY); }, { capture: true, passive: true });

  window.__qaa = {
    install,
    place,

    moveTo(selector) {
      const c = center(selector);
      if (c) place(c.x, c.y);
    },

    highlight(selector) {
      install();
      const r = rectOf(selector);
      const hl = document.getElementById('__qaa_highlight');
      if (!r || !hl) return;
      hl.style.left   = (r.left   - 4) + 'px';
      hl.style.top    = (r.top    - 4) + 'px';
      hl.style.width  = (r.width  + 8) + 'px';
      hl.style.height = (r.height + 8) + 'px';
      hl.style.display = 'block';
    },

    clearHighlight() {
      const hl = document.getElementById('__qaa_highlight');
      if (hl) hl.style.display = 'none';
    },

    rippleAtSelector(selector) {
      const c = center(selector);
      if (!c) return;
      const rip = document.getElementById('__qaa_ripple');
      if (!rip) return;
      rip.style.left = c.x + 'px';
      rip.style.top  = c.y + 'px';
      rip.style.width = '0'; rip.style.height = '0';
      rip.style.opacity = '1';
      rip.style.display = 'block';
      rip.style.transition = 'none';
      requestAnimationFrame(() => {
        rip.style.transition = 'width 480ms ease-out, height 480ms ease-out, opacity 480ms ease-out';
        rip.style.width = '72px'; rip.style.height = '72px';
        rip.style.opacity = '0';
      });
      setTimeout(() => { rip.style.display = 'none'; }, 550);
    },

    navStart() {
      install();
      const nb = document.getElementById('__qaa_navbar');
      if (!nb) return;
      nb.style.display = 'block';
      nb.style.transition = 'none';
      nb.style.width = '0%';
      requestAnimationFrame(() => {
        nb.style.transition = 'width 700ms ease';
        nb.style.width = '72%';
      });
    },

    navEnd() {
      const nb = document.getElementById('__qaa_navbar');
      if (!nb) return;
      nb.style.transition = 'width 150ms ease';
      nb.style.width = '100%';
      setTimeout(() => { nb.style.display = 'none'; nb.style.width = '0%'; }, 250);
    },
  };

  if (document.body) install();
  else document.addEventListener('DOMContentLoaded', install);
})();
`;

const quiet = async (page, fn, arg) => { try { return await page.evaluate(fn, arg); } catch { return null; } };

export async function inject(page) {
  try { await page.addInitScript(INIT_SCRIPT); } catch { /* page closed */ }
  await quiet(page, INIT_SCRIPT);
}
// `target`: a viewport rect { x, y, width, height } (a recorded selector may be an XPath or
// a shadow-DOM chain that querySelector cannot resolve, so the overlay is told where, not how).
// Where the mouse is, for a document that has just been created (it has seen no mousemove yet).
export const place = (page, point) => quiet(page, (p) => { window.__qaa && window.__qaa.place(p.x, p.y); }, point);
export const moveTo = (page, target) => quiet(page, (t) => { window.__qaa && window.__qaa.moveTo(t); }, target);
export const highlight = (page, target) => quiet(page, (t) => { window.__qaa && window.__qaa.highlight(t); }, target);
export const clearHighlight = (page) => quiet(page, () => { window.__qaa && window.__qaa.clearHighlight(); });
export const rippleAt = (page, target) => quiet(page, (t) => { window.__qaa && window.__qaa.rippleAtSelector(t); }, target);
export const navStart = (page) => quiet(page, () => { window.__qaa && window.__qaa.navStart(); });
export const navEnd = (page) => quiet(page, () => { window.__qaa && window.__qaa.navEnd(); });
