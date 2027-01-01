// Replayable practice shop: what every page of /demo shares. The header and the footer, the
// cookie banner, the basket and the signed-in person (kept in this browser), the "staging
// copy" switch, the offline bar, the theme cookie, and the page-view request that is sent
// only after "Accept all". No framework, no build step: plain files served as they are.
(function () {
  'use strict';

  // ---- Which copy of the shop this is -------------------------------------------------
  // An address that starts with "staging." (staging.localhost on this computer) is a STAGING
  // copy: a ribbon says so and a few things differ on purpose, so the same test run in another
  // Replayable environment shows what changed. Every other address is the LIVE copy.
  var host = location.hostname;
  var STAGING = /^staging\./.test(host);
  var BASE = '/demo';

  // ---- Small helpers ---------------------------------------------------------------------
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'html') n.innerHTML = attrs[k];
      else if (k.indexOf('on') === 0) n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c != null) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function money(n) { return '$' + Number(n).toFixed(2); }
  function getCookie(name) {
    var m = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/[.$?*|{}()[\]\\/+^]/g, '\\$&') + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : null;
  }
  function setCookie(name, value, days) {
    var exp = days ? '; max-age=' + days * 86400 : '';
    document.cookie = name + '=' + encodeURIComponent(value) + exp + '; path=/; samesite=lax';
  }
  function deleteCookie(name) { document.cookie = name + '=; max-age=0; path=/'; }
  function read(key, fallback) { try { var v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch (e) { return fallback; } }
  function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage off */ } }
  function toast(text, ms) {
    var t = el('div', { class: 'toast', role: 'status', text: text });
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, ms || 3000);
  }
  function params() { return new URLSearchParams(location.search); }
  function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  // ---- The signed-in person -------------------------------------------------------------
  var USERS = {
    standard_user: { name: 'Sam Carter', note: 'Everything works.' },
    problem_user: { name: 'Pat Jones', note: 'Sorting the products does nothing (a known bug).' },
    slow_user: { name: 'Lee Brown', note: 'Every page that loads products takes 3 seconds.' },
    locked_user: { name: 'Alex Kim', note: 'Cannot sign in: the account is locked.' }
  };
  var PASSWORD = 'practice-shop';
  function user() { return read('demo_user', null); }
  function requireUser() {
    if (!user()) { location.replace(BASE + '/login?next=' + encodeURIComponent(location.pathname + location.search)); return null; }
    return user();
  }

  // ---- The basket ---------------------------------------------------------------------
  function basket() { return read('demo_basket', {}); }
  function basketCount() { var b = basket(); return Object.keys(b).reduce(function (s, k) { return s + b[k]; }, 0); }
  function setQty(id, qty) {
    var b = basket();
    if (qty > 0) b[id] = qty; else delete b[id];
    write('demo_basket', b);
    renderBadge();
  }
  function renderBadge() {
    var b = $('#basket-count');
    if (!b) return;
    var n = basketCount();
    b.textContent = String(n);
    b.hidden = n === 0;
  }

  // What the basket costs. ONE calculation for the basket page and the checkout, so the two can
  // never say different things. `code` is the discount code in use; only SAVE10 takes anything off.
  function basketTotals(products, code) {
    var b = basket();
    var lines = products.filter(function (p) { return b[p.id]; }).map(function (p) { return { p: p, qty: b[p.id], total: Math.round(p.price * b[p.id] * 100) / 100 }; });
    var subtotal = lines.reduce(function (s, l) { return s + l.total; }, 0);
    var discount = code === 'SAVE10' ? Math.round(subtotal * 10) / 100 : 0;
    var shipping = subtotal - discount >= 50 ? 0 : 4.99;
    var total = Math.round((subtotal - discount + shipping) * 100) / 100;
    return { lines: lines, subtotal: subtotal, discount: discount, shipping: shipping, total: total };
  }

  // ---- Products (asked from the shop's own API, so a test can check or fake the answer) ----
  function loadProducts() {
    var u = user();
    var wait = u && u.username === 'slow_user' ? 3000 : 0;
    return delay(wait).then(function () {
      return fetch(BASE + '/api/products', { headers: { Accept: 'application/json' } });
    }).then(function (r) {
      if (!r.ok) throw new Error('status ' + r.status);
      return r.json();
    }).then(function (data) { return Array.isArray(data) ? data : (data && data.products) || []; });
  }

  // ---- Header, footer, banners --------------------------------------------------------
  var NAV = [
    ['/products', 'Shop'],
    ['/orders', 'My orders'],
    ['/contact', 'Contact']
  ];
  var LABS = [
    ['/interactions', 'Interactions lab'],
    ['/browser', 'Browser lab'],
    ['/health', 'Page health lab'],
    ['/design', 'Design system'],
    ['/verify', 'Two-step sign-in'],
    ['/api-guide', 'The shop’s API']
  ];
  function renderHeader() {
    var slot = $('#site-header');
    if (!slot) return;
    var here = location.pathname.replace(/\/+$/, '');
    function link(path, label) {
      var a = el('a', { href: BASE + path, text: label });
      if (here === BASE + path) a.setAttribute('aria-current', 'page');
      return a;
    }
    var u = user();
    var nav = el('nav', { class: 'nav', id: 'main-nav', 'aria-label': 'Main' }, NAV.map(function (n) { return link(n[0], n[1]); }).concat([
      el('div', { class: 'labs' }, [
        el('button', { class: 'navlink', type: 'button', 'aria-haspopup': 'true', text: 'Labs ▾' }),
        el('div', { class: 'labs-menu' }, LABS.map(function (n) { return link(n[0], n[1]); }))
      ]),
      el('span', { class: 'spacer' }),
      (function () { var a = link('/basket', 'Basket'); a.classList.add('basket-link'); a.appendChild(el('span', { class: 'badge', id: 'basket-count', 'aria-label': 'items in basket' })); return a; })(),
      u ? el('button', { class: 'navlink', type: 'button', id: 'sign-out', text: 'Sign out', onclick: function () { localStorage.removeItem('demo_user'); location.href = BASE + '/login'; } })
        : link('/login', 'Sign in')
    ]));
    // The sign of site/favicon.svg, in the shop's own colour.
    var mark = el('span', { class: 'mark', 'aria-hidden': 'true' });
    mark.innerHTML = '<svg viewBox="0 0 64 64" width="26" height="26" fill="#fff" stroke="#fff" stroke-linejoin="round">' +
      '<path d="M44.3 21.7A16 16 0 1 0 47.5 36.1" fill="none" stroke-width="5.5" stroke-linecap="round"/>' +
      '<path d="M49.8 26.6L54 37.4 41.6 34z" stroke-width="1.5"/><path d="M28.5 25v14l11-7z" stroke-width="2.5"/></svg>';
    var header = el('header', { class: 'site-header' }, [
      el('div', { class: 'bar' }, [
        el('a', { class: 'logo', href: BASE }, [mark, 'Practice shop ', el('small', { text: 'by Replayable' })]),
        el('button', { class: 'btn btn-secondary btn-small menu-toggle', type: 'button', 'aria-controls': 'main-nav', 'aria-expanded': 'false', text: 'Menu',
          onclick: function (e) { var open = nav.classList.toggle('open'); e.currentTarget.setAttribute('aria-expanded', String(open)); } }),
        nav
      ])
    ]);
    slot.replaceWith(header);
    if (STAGING) document.body.insertBefore(el('div', { class: 'ribbon', id: 'staging-ribbon', text: 'STAGING copy of the practice shop: a few things differ from the live copy on purpose.' }), document.body.firstChild);
    if (u) {
      var who = $('#who');
      if (who) who.textContent = u.name;
    }
    renderBadge();
  }
  function renderFooter() {
    var slot = $('#site-footer');
    if (!slot) return;
    slot.replaceWith(el('footer', { class: 'site-footer' }, [
      'A practice website for trying every feature of Replayable. Nothing here is real: no payment is taken and no message is sent. ',
      el('a', { href: BASE, text: 'All areas' }), ' · ', el('a', { href: '/', text: 'Dashboard' })
    ]));
  }

  // The banner asks once. "Accept all" turns on a page-view request (POST /demo/api/track);
  // "Reject" means it is never sent: what a "must never be sent" check is for.
  function cookieBanner() {
    if (getCookie('consent') || document.body.hasAttribute('data-no-banner')) return;
    var banner = el('div', { class: 'cookie-banner', role: 'dialog', 'aria-label': 'Cookies' }, [
      el('p', { text: 'We use cookies to count page views. Choose whether that is all right with you.' }),
      el('button', { class: 'btn btn-secondary btn-small', type: 'button', text: 'Reject', onclick: function () { setCookie('consent', 'none', 180); banner.remove(); } }),
      el('button', { class: 'btn btn-primary btn-small', type: 'button', text: 'Accept all cookies', onclick: function () { setCookie('consent', 'all', 180); banner.remove(); track(); } })
    ]);
    document.body.appendChild(banner);
  }
  function track() {
    if (getCookie('consent') !== 'all') return;
    fetch(BASE + '/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page: location.pathname, at: new Date().toISOString() }), keepalive: true }).catch(function () {});
  }

  function offlineBar() {
    var bar = null;
    function show() {
      if (navigator.onLine) { if (bar) { bar.remove(); bar = null; } return; }
      if (!bar) { bar = el('div', { class: 'offline-bar', role: 'alert', id: 'offline-bar', text: 'You are offline. Changes are kept on this device until you are back online.' }); document.body.insertBefore(bar, document.body.firstChild); }
    }
    window.addEventListener('online', show);
    window.addEventListener('offline', show);
    show();
  }

  function applyTheme() { if (getCookie('theme') === 'dark') document.body.classList.add('theme-dark'); }

  // ---- Start ----------------------------------------------------------------------------
  document.addEventListener('DOMContentLoaded', function () {
    if (STAGING) document.body.classList.add('staging');
    applyTheme();
    renderHeader();
    renderFooter();
    offlineBar();
    cookieBanner();
    track();
  });

  window.Demo = {
    STAGING: STAGING, BASE: BASE, USERS: USERS, PASSWORD: PASSWORD,
    $: $, $all: $all, el: el, money: money, toast: toast, params: params, delay: delay,
    getCookie: getCookie, setCookie: setCookie, deleteCookie: deleteCookie, read: read, write: write,
    user: user, requireUser: requireUser, basket: basket, basketCount: basketCount, setQty: setQty, renderBadge: renderBadge,
    basketTotals: basketTotals, loadProducts: loadProducts, applyTheme: applyTheme
  };
})();
