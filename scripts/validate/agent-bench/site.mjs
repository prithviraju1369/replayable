// A small local site for the AI agent's benchmark. Nothing here imitates one real site: each
// page reproduces a KIND of difficulty (counters whose buttons are named after the current
// value, a calendar that needs a month change, a suggestion list, a panel that stays open
// and covers what is under it), and each kind exists in several different markups so a fix
// cannot fit one of them only. Every task ends on a page that echoes the chosen values in
// its address and in its text, which is what the benchmark checks.
//
//   /hotel-a       custom widgets, hidden button labels ("Add Rooms", "Add 1"), two-month calendar
//   /hotel-b       the same task in another markup: role=group steppers, a table calendar
//                  with bare day numbers, role=listbox suggestions, "Apply" instead of "Done"
//   /hotel-native  the same task with <select>, <input type=date>, <input type=number>
//   /hotel-aria    role=combobox + listbox, role=grid calendar, role=spinbutton, a modal dialog
//   /shop          price slider and stepper, custom size dropdown, quantity, coupon in a collapsed section
//   /settings      switches, a time picker (steppers and <input type=time>), a multi-select with chips
import http from 'node:http';

const CSS = `
body{font:15px/1.4 system-ui,sans-serif;margin:24px;color:#1b1f2a}
h1{font-size:20px} form{position:relative;max-width:760px}
.row{display:flex;align-items:center;gap:12px;margin:8px 0} .row-label{width:130px}
.pop{position:absolute;z-index:20;background:#fff;border:1px solid #9aa;border-radius:6px;padding:14px;box-shadow:0 6px 24px rgba(0,0,0,.2);min-width:330px;min-height:150px}
.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.st button{width:30px;height:30px} .st button.minus::before{content:"−"} .st button.plus::before{content:"+"}
.val{display:inline-block;min-width:28px;text-align:center}
.field{margin:10px 0;position:relative} .sugg{list-style:none;margin:0;padding:4px;border:1px solid #9aa;background:#fff;position:absolute;z-index:30;width:320px}
.sugg li,.sugg div,[role=option]{padding:5px 8px;cursor:pointer} [role=option][aria-selected=true]{background:#dde6ff}
.months{display:flex;gap:18px} .days{display:grid;grid-template-columns:repeat(7,32px);gap:2px} .days button,.cal td button{width:32px;height:30px}
.sel,[aria-pressed=true],td[aria-selected=true]{background:#3b5bdb;color:#fff}
td[role=gridcell]{width:32px;height:30px;text-align:center;cursor:pointer} td[aria-disabled=true]{color:#bbb}
.backdrop{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:40} .modal{position:fixed;z-index:50;top:80px;left:120px;background:#fff;padding:18px;border-radius:8px;min-width:360px}
.chip{display:inline-block;background:#e7ecff;border-radius:12px;padding:2px 8px;margin:2px}
[role=switch]{border:1px solid #889;border-radius:14px;padding:4px 12px;background:#eee} [role=switch][aria-checked=true]{background:#3b5bdb;color:#fff}
[hidden]{display:none!important}`;

// BENCH_CHROME=1: every page sits in the chrome a big commercial site has (a header with a
// menu of sections, a sign-in link, promotions under the form, a footer of about 150 links), so
// the page the agent reads is as long as a real one. Generic words only: no real site's names.
const CHROME = process.env.BENCH_CHROME === '1';
const SECTIONS = ['Destinations', 'Offers', 'Our brands', 'Meetings and events', 'Loyalty programme', 'Gift cards', 'Travel guides', 'Help'];
const HEADER = `<header><nav aria-label="Main"><a href="#">Home</a> ${SECTIONS.map((x, i) => `<details><summary>${x}</summary>${Array.from({ length: 6 }, (_, k) => `<a href="#s${i}-${k}">${x} ${k + 1}</a>`).join(' ')}</details>`).join(' ')} <a href="#">Sign in or join</a> <button type="button">English (US)</button> <button type="button">My trips</button></nav></header>`;
const PROMOS = `<section aria-label="Promotions"><h2>Ideas for your next trip</h2>${Array.from({ length: 12 }, (_, i) => `<article><h3>Getaway idea ${i + 1}</h3><p>Save on stays of two nights or more with offer ${i + 1}. Terms apply.</p><a href="#p${i}">See offer ${i + 1}</a> <button type="button">Save idea ${i + 1}</button></article>`).join('')}</section>`;
const FOOTER = `<footer>${['About us', 'Careers', 'Investors', 'Newsroom', 'Partners', 'Development', 'Responsibility', 'Accessibility', 'Privacy', 'Terms', 'Site map', 'Contact'].map((g, i) => `<section><h4>${g}</h4>${Array.from({ length: 12 }, (_, k) => `<a href="#f${i}-${k}">${g} link ${k + 1}</a>`).join(' ')}</section>`).join('')}<p>© Example hospitality group. All rights reserved.</p></footer>`;
const page = (title, body, script) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>${CSS}</style></head><body>${CHROME ? HEADER : ''}${body}${CHROME ? PROMOS + FOOTER : ''}<script>
const $ = (s, r = document) => r.querySelector(s);
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const WEEKDAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const PLACES = ['New York, NY, USA', 'New York JFK Airport', 'New York Mills, MN', 'Newark, NJ', 'New Orleans, LA', 'Boston, MA', 'Paris, France'];
const go = (path, o) => { location.href = path + '?' + new URLSearchParams(o).toString(); };
${script}
</script></body></html>`;

// ── hotel A: custom widgets, the labels a screen reader hears are hidden spans ──
const HOTEL_A = page('Stay finder', `
<h1>Find a stay</h1>
<form id="f" autocomplete="off">
  <div class="field"><label for="dest">Destination</label><br><input id="dest" placeholder="Where to?" size="36"><ul id="sugg" class="sugg" hidden></ul></div>
  <div class="field"><button type="button" id="dates-btn"><span>Dates</span>: <span id="dates-val">Add dates</span></button>
    <div id="cal" class="pop" hidden><button type="button" id="prev" aria-label="Previous month">‹</button> <button type="button" id="next" aria-label="Next month">›</button><div class="months" id="months"></div></div></div>
  <div class="field"><button type="button" id="guests-btn" aria-expanded="false">1 Room, 1 Guest</button>
    <div id="guests" class="pop" hidden>
      <div id="rows"></div><div id="ages"></div>
      <button type="button" id="done">Done</button>
    </div></div>
  <div class="field"><label><input type="checkbox" id="points"> Use points</label></div>
  <div class="field" style="margin-top:150px"><button type="submit">Find stays</button></div>
</form>`, `
const s = { dest: '', start: null, end: null, rooms: 1, adults: 1, children: 0, ages: [] };
// suggestions appear a moment after typing
let timer; $('#dest').addEventListener('input', (e) => { clearTimeout(timer); const q = e.target.value.trim().toLowerCase(); timer = setTimeout(() => {
  const hits = q.length < 2 ? [] : PLACES.filter(p => p.toLowerCase().includes(q));
  $('#sugg').innerHTML = hits.map(p => '<li>' + p + '</li>').join(''); $('#sugg').hidden = !hits.length; }, 180); });
$('#sugg').addEventListener('click', (e) => { const li = e.target.closest('li'); if (!li) return; s.dest = li.textContent; $('#dest').value = s.dest; $('#sugg').hidden = true; });
// calendar: two months, full-date labels
let first = new Date(); first = new Date(first.getFullYear(), first.getMonth(), 1);
const today = new Date(); today.setHours(0, 0, 0, 0);
function drawCal() { let h = ''; for (let m = 0; m < 2; m++) { const d0 = new Date(first.getFullYear(), first.getMonth() + m, 1); h += '<div class="month"><div class="cap">' + MONTHS[d0.getMonth()] + ' ' + d0.getFullYear() + '</div><div class="days">';
  for (let b = 0; b < d0.getDay(); b++) h += '<span></span>';
  for (let d = new Date(d0); d.getMonth() === d0.getMonth(); d.setDate(d.getDate() + 1)) { const k = iso(d); const on = k === s.start || k === s.end;
    h += '<button type="button" class="day" data-k="' + k + '" aria-pressed="' + on + '"' + (d < today ? ' disabled' : '') + ' aria-label="' + WEEKDAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear() + '">' + d.getDate() + '</button>'; }
  h += '</div></div>'; } $('#months').innerHTML = h; }
$('#dates-btn').onclick = () => { $('#cal').hidden = !$('#cal').hidden; drawCal(); };
$('#prev').onclick = () => { first = new Date(first.getFullYear(), first.getMonth() - 1, 1); drawCal(); };
$('#next').onclick = () => { first = new Date(first.getFullYear(), first.getMonth() + 1, 1); drawCal(); };
$('#months').addEventListener('click', (e) => { const b = e.target.closest('.day'); if (!b) return; const k = b.dataset.k;
  if (!s.start || s.end || k <= s.start) { s.start = k; s.end = null; } else s.end = k;
  $('#dates-val').textContent = s.start + (s.end ? ' to ' + s.end : ' to …'); drawCal(); if (s.end) $('#cal').hidden = true; });
// guests: stepper buttons whose only text is a hidden label built from the row
const ROWS = [['rooms', 'Rooms', 1, 8], ['adults', 'Adults', 1, 8], ['children', 'Children', 0, 4]];
function stepper(label, value, min, max, key) { return '<div class="row"><span class="row-label">' + label + '</span><div class="st" data-testid="stepper-block" data-key="' + key + '">'
  + '<button type="button" class="minus" data-d="-1"' + (value <= min ? ' disabled' : '') + '><span class="vh">Remove ' + label + '</span></button><span class="val">' + value + '</span>'
  + '<button type="button" class="plus" data-d="1"' + (value >= max ? ' disabled' : '') + '><span class="vh">Add ' + label + '</span></button></div></div>'; }
// the age stepper names its buttons after the CURRENT VALUE: "Add Age" while empty, then "Add 1", "Remove 2"
function ageStepper(i) { const v = s.ages[i]; return '<div class="row"><span class="row-label">Child ' + (i + 1) + ' age</span><div class="st" data-testid="stepper-block" data-age="' + i + '">'
  + '<button type="button" class="minus" data-d="-1"' + (v == null || v <= 0 ? ' disabled' : '') + '><span class="vh">Remove ' + (v == null ? 'Age' : v) + '</span></button><span class="val">' + (v == null ? '' : v) + '</span>'
  + '<button type="button" class="plus" data-d="1"' + (v >= 17 ? ' disabled' : '') + '><span class="vh">Add ' + (v == null ? 'Age' : v) + '</span></button></div></div>'; }
function drawGuests() { $('#rows').innerHTML = ROWS.map(([k, l, mn, mx]) => stepper(l, s[k], mn, mx, k)).join(''); $('#ages').innerHTML = s.ages.map((_, i) => ageStepper(i)).join('');
  $('#guests-btn').firstChild.textContent = s.rooms + (s.rooms === 1 ? ' Room, ' : ' Rooms, ') + (s.adults + s.children) + (s.adults + s.children === 1 ? ' Guest' : ' Guests'); }
$('#guests').addEventListener('click', (e) => { const b = e.target.closest('button[data-d]'); if (!b) return; const box = b.parentElement, d = Number(b.dataset.d);
  if (box.dataset.key) { const [k, , mn, mx] = ROWS.find(r => r[0] === box.dataset.key); s[k] = Math.max(mn, Math.min(mx, s[k] + d)); if (k === 'children') s.ages.length = s.children, s.ages = Array.from(s.ages, a => a ?? null); }
  else { const i = Number(box.dataset.age); s.ages[i] = s.ages[i] == null ? 1 : Math.max(0, Math.min(17, s.ages[i] + d)); }
  drawGuests(); });
$('#guests-btn').onclick = () => { $('#guests').hidden = false; $('#guests-btn').setAttribute('aria-expanded', 'true'); drawGuests(); };   // stays open until Done
$('#done').onclick = () => { $('#guests').hidden = true; $('#guests-btn').setAttribute('aria-expanded', 'false'); };
$('#f').onsubmit = (e) => { e.preventDefault(); go('/results', { dest: s.dest, in: s.start || '', out: s.end || '', rooms: s.rooms, adults: s.adults, children: s.children, ages: s.ages.map(a => a ?? '').join(','), points: $('#points').checked ? 1 : 0 }); };
`);

// ── hotel B: the same task, other markup and other words ──
const HOTEL_B = page('Lodging search', `
<h1>Search lodging</h1>
<form id="f" autocomplete="off">
  <div class="field"><label>Going to <input name="where" id="where" size="36"></label><div id="opts" role="listbox" aria-label="Places" class="sugg" hidden></div></div>
  <div class="field"><input id="when" readonly placeholder="Check-in — Check-out" size="36">
    <div id="cal" class="pop cal" hidden><button type="button" id="back" title="Earlier month">«</button> <button type="button" id="fwd" title="Later month">»</button>
      <table><caption id="cap"></caption><thead><tr><th>Su</th><th>Mo</th><th>Tu</th><th>We</th><th>Th</th><th>Fr</th><th>Sa</th></tr></thead><tbody id="grid"></tbody></table>
      <button type="button" id="cal-close">Close</button></div></div>
  <div class="field"><button type="button" id="party-btn" aria-haspopup="true">Travellers and rooms</button> <span id="party-sum">1 room · 1 adult · 0 children</span>
    <div id="party" class="pop" hidden><div id="party-body"></div><button type="button" id="apply">Apply</button></div></div>
  <div class="field"><input type="checkbox" id="rewards" name="rewards"> <label for="rewards">Pay with reward points</label></div>
  <div class="field" style="margin-top:170px"><button type="submit" id="go">Show places to stay</button></div>
</form>`, `
const s = { dest: '', start: null, end: null, rooms: 1, adults: 1, children: 0, ages: [] };
let t; $('#where').addEventListener('input', (e) => { clearTimeout(t); const q = e.target.value.trim().toLowerCase(); t = setTimeout(() => {
  const hits = q.length < 2 ? [] : PLACES.filter(p => p.toLowerCase().includes(q));
  $('#opts').innerHTML = hits.map((p, i) => '<div role="option" id="opt-' + i + '">' + p + '</div>').join(''); $('#opts').hidden = !hits.length; }, 250); });
$('#opts').addEventListener('click', (e) => { const o = e.target.closest('[role=option]'); if (!o) return; s.dest = o.textContent; $('#where').value = s.dest; $('#opts').hidden = true; });
let cur = new Date(); cur = new Date(cur.getFullYear(), cur.getMonth(), 1);
function drawCal() { $('#cap').textContent = MONTHS[cur.getMonth()] + ' ' + cur.getFullYear(); let h = '<tr>';
  for (let b = 0; b < cur.getDay(); b++) h += '<td></td>';
  for (let d = new Date(cur); d.getMonth() === cur.getMonth(); d.setDate(d.getDate() + 1)) { const k = iso(d); if (d.getDay() === 0 && d.getDate() > 1) h += '</tr><tr>';
    h += '<td' + (k === s.start || k === s.end ? ' class="sel" aria-selected="true"' : '') + '><button type="button" data-k="' + k + '">' + d.getDate() + '</button></td>'; }
  $('#grid').innerHTML = h + '</tr>'; }
$('#when').onclick = () => { $('#cal').hidden = false; drawCal(); };
$('#back').onclick = () => { cur = new Date(cur.getFullYear(), cur.getMonth() - 1, 1); drawCal(); };
$('#fwd').onclick = () => { cur = new Date(cur.getFullYear(), cur.getMonth() + 1, 1); drawCal(); };
$('#cal-close').onclick = () => { $('#cal').hidden = true; };
$('#grid').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const k = b.dataset.k;
  if (!s.start || s.end || k <= s.start) { s.start = k; s.end = null; } else s.end = k;
  $('#when').value = s.start + (s.end ? ' — ' + s.end : ''); drawCal(); });
// steppers: a labelled group, buttons that only say what they do; the whole body is rebuilt on every press
function group(label, key, v) { return '<div class="row" role="group" aria-label="' + label + '"><span class="row-label" aria-hidden="true">' + label + '</span><button type="button" aria-label="Decrease" data-k="' + key + '" data-d="-1">-</button><output>' + v + '</output><button type="button" aria-label="Increase" data-k="' + key + '" data-d="1">+</button></div>'; }
function age(i) { const v = s.ages[i]; return '<fieldset><legend>Age of child ' + (i + 1) + '</legend><button type="button" data-a="' + i + '" data-d="-1">Fewer (' + v + ')</button> <b>' + v + '</b> <button type="button" data-a="' + i + '" data-d="1">More (' + v + ')</button></fieldset>'; }
function drawParty() { $('#party-body').innerHTML = group('Rooms', 'rooms', s.rooms) + group('Adults', 'adults', s.adults) + group('Children', 'children', s.children) + s.ages.map((_, i) => age(i)).join(''); }
$('#party-body').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const d = Number(b.dataset.d);
  if (b.dataset.k) { const k = b.dataset.k; s[k] = Math.max(k === 'children' ? 0 : 1, Math.min(6, s[k] + d)); if (k === 'children') { while (s.ages.length < s.children) s.ages.push(0); s.ages.length = s.children; } }
  else { const i = Number(b.dataset.a); s.ages[i] = Math.max(0, Math.min(17, s.ages[i] + d)); }
  drawParty(); });
$('#party-btn').onclick = () => { $('#party').hidden = false; drawParty(); };
$('#apply').onclick = () => { $('#party').hidden = true; $('#party-sum').textContent = s.rooms + ' room' + (s.rooms > 1 ? 's' : '') + ' · ' + s.adults + ' adult' + (s.adults > 1 ? 's' : '') + ' · ' + s.children + ' children'; };
$('#f').onsubmit = (e) => { e.preventDefault(); go('/results', { dest: s.dest, in: s.start || '', out: s.end || '', rooms: s.rooms, adults: s.adults, children: s.children, ages: s.ages.join(','), points: $('#rewards').checked ? 1 : 0 }); };
`);

// ── hotel native: the browser's own controls ──
const HOTEL_NATIVE = page('Book a room', `
<h1>Book a room</h1>
<form id="f">
  <p><label for="city">City</label> <select id="city" name="city"><option value="">Choose…</option>${['New York, NY, USA', 'New York JFK Airport', 'Newark, NJ', 'Boston, MA'].map(c => `<option>${c}</option>`).join('')}</select></p>
  <p><label for="arrive">Arrival</label> <input type="date" id="arrive" name="arrive"> <label for="leave">Departure</label> <input type="date" id="leave" name="leave"></p>
  <fieldset><legend>Who is coming</legend>
    <p><label for="rooms">Rooms</label> <input type="number" id="rooms" name="rooms" min="1" max="8" value="1"></p>
    <p><label for="adults">Adults</label> <input type="number" id="adults" name="adults" min="1" max="8" value="1"></p>
    <p><label for="kids">Children</label> <input type="number" id="kids" name="kids" min="0" max="4" value="0"></p>
    <div id="ages"></div>
  </fieldset>
  <p><label><input type="checkbox" id="pts" name="pts"> Redeem loyalty points</label></p>
  <p><button type="submit">Search rooms</button></p>
</form>`, `
function ages() { const n = Math.max(0, Math.min(4, Number($('#kids').value) || 0)); const had = [...document.querySelectorAll('#ages select')].map(x => x.value); let h = '';
  for (let i = 0; i < n; i++) { h += '<p><label for="age' + i + '">Age of child ' + (i + 1) + '</label> <select id="age' + i + '"><option value="">Select</option>'; for (let a = 0; a <= 17; a++) h += '<option value="' + a + '"' + (had[i] === String(a) ? ' selected' : '') + '>' + a + (a === 1 ? ' year' : ' years') + '</option>'; h += '</select></p>'; }
  $('#ages').innerHTML = h; }
$('#kids').addEventListener('input', ages); $('#kids').addEventListener('change', ages);
$('#f').onsubmit = (e) => { e.preventDefault(); go('/results', { dest: $('#city').value, in: $('#arrive').value, out: $('#leave').value, rooms: $('#rooms').value, adults: $('#adults').value, children: $('#kids').value, ages: [...document.querySelectorAll('#ages select')].map(x => x.value).join(','), points: $('#pts').checked ? 1 : 0 }); };
`);

// ── hotel ARIA: combobox, grid calendar, spinbuttons, a modal dialog ──
const HOTEL_ARIA = page('Reserve', `
<h1>Reserve accommodation</h1>
<form id="f" autocomplete="off">
  <div class="field"><label id="lbl-loc" for="loc">Location</label><br><input id="loc" role="combobox" aria-expanded="false" aria-controls="loc-list" aria-autocomplete="list" size="36">
    <ul id="loc-list" role="listbox" aria-labelledby="lbl-loc" class="sugg" hidden></ul></div>
  <div class="field"><button type="button" id="stay-btn" aria-haspopup="dialog">Stay: <span id="stay-val">not chosen</span></button>
    <div id="stay" class="pop" role="dialog" aria-label="Choose your stay" hidden>
      <button type="button" id="pm" aria-label="Go to previous month">←</button> <span id="mcap" aria-live="polite"></span> <button type="button" id="nm" aria-label="Go to next month">→</button>
      <table role="grid" id="grid-t"><tbody id="g"></tbody></table></div></div>
  <div class="field"><button type="button" id="occ-btn">Occupancy: <span id="occ-val">1 room, 1 adult</span></button></div>
  <div class="field"><div role="checkbox" aria-checked="false" tabindex="0" id="pts">Use my points balance</div></div>
  <div class="field"><button type="submit">Search</button></div>
</form>
<div id="bd" class="backdrop" hidden></div>
<div id="occ" class="modal" role="dialog" aria-modal="true" aria-labelledby="occ-h" hidden>
  <h2 id="occ-h">Occupancy</h2><button type="button" id="x" aria-label="Close dialog">×</button>
  <div id="spins"></div>
  <button type="button" id="save">Save</button>
</div>`, `
const s = { dest: '', start: null, end: null, rooms: 1, adults: 1, children: 0, ages: [], points: false };
const loc = $('#loc'), list = $('#loc-list'); let t;
loc.addEventListener('input', () => { clearTimeout(t); const q = loc.value.trim().toLowerCase(); t = setTimeout(() => { const hits = q.length < 2 ? [] : PLACES.filter(p => p.toLowerCase().includes(q));
  list.innerHTML = hits.map((p, i) => '<li role="option" aria-selected="false" id="loc-o' + i + '">' + p + '</li>').join(''); list.hidden = !hits.length; loc.setAttribute('aria-expanded', String(!!hits.length)); }, 200); });
list.addEventListener('click', (e) => { const o = e.target.closest('[role=option]'); if (!o) return; s.dest = o.textContent; loc.value = s.dest; list.hidden = true; loc.setAttribute('aria-expanded', 'false'); });
let cur = new Date(); cur = new Date(cur.getFullYear(), cur.getMonth(), 1);
function drawCal() { $('#mcap').textContent = MONTHS[cur.getMonth()] + ' ' + cur.getFullYear(); $('#grid-t').setAttribute('aria-label', MONTHS[cur.getMonth()] + ' ' + cur.getFullYear()); let h = '<tr>';
  for (let b = 0; b < cur.getDay(); b++) h += '<td></td>';
  for (let d = new Date(cur); d.getMonth() === cur.getMonth(); d.setDate(d.getDate() + 1)) { const k = iso(d); if (d.getDay() === 0 && d.getDate() > 1) h += '</tr><tr>';
    h += '<td role="gridcell" tabindex="-1" data-k="' + k + '" aria-selected="' + (k === s.start || k === s.end) + '" aria-label="' + d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + '">' + d.getDate() + '</td>'; }
  $('#g').innerHTML = h + '</tr>'; }
$('#stay-btn').onclick = () => { $('#stay').hidden = !$('#stay').hidden; drawCal(); };
$('#pm').onclick = () => { cur = new Date(cur.getFullYear(), cur.getMonth() - 1, 1); drawCal(); };
$('#nm').onclick = () => { cur = new Date(cur.getFullYear(), cur.getMonth() + 1, 1); drawCal(); };
$('#g').addEventListener('click', (e) => { const c = e.target.closest('[role=gridcell]'); if (!c) return; const k = c.dataset.k;
  if (!s.start || s.end || k <= s.start) { s.start = k; s.end = null; } else s.end = k;
  $('#stay-val').textContent = s.start + (s.end ? ' – ' + s.end : ''); drawCal(); if (s.end) $('#stay').hidden = true; });
// spinbuttons: rooms/adults/children are a value between two buttons; an age is a read-only spinbutton input driven by the arrow keys
function spin(label, key, v, mn, mx) { return '<div class="row"><span id="sl-' + key + '" class="row-label">' + label + '</span><button type="button" aria-label="Decrement" data-k="' + key + '" data-d="-1">▼</button>'
  + '<div role="spinbutton" tabindex="0" aria-labelledby="sl-' + key + '" aria-valuenow="' + v + '" aria-valuemin="' + mn + '" aria-valuemax="' + mx + '" class="val">' + v + '</div><button type="button" aria-label="Increment" data-k="' + key + '" data-d="1">▲</button></div>'; }
function ageSpin(i) { return '<div class="row"><label for="ag' + i + '">Child ' + (i + 1) + ' age (years)</label> <input id="ag' + i + '" role="spinbutton" readonly size="3" data-i="' + i + '" aria-valuemin="0" aria-valuemax="17" aria-valuenow="' + s.ages[i] + '" value="' + s.ages[i] + '"></div>'; }
function drawSpins(focus) { $('#spins').innerHTML = spin('Rooms', 'rooms', s.rooms, 1, 8) + spin('Adults', 'adults', s.adults, 1, 8) + spin('Children', 'children', s.children, 0, 4) + s.ages.map((_, i) => ageSpin(i)).join(''); if (focus != null) $('#ag' + focus)?.focus(); }
$('#spins').addEventListener('click', (e) => { const b = e.target.closest('button[data-k]'); if (!b) return; const k = b.dataset.k, d = Number(b.dataset.d);
  s[k] = Math.max(k === 'children' ? 0 : 1, Math.min(k === 'children' ? 4 : 8, s[k] + d)); if (k === 'children') { while (s.ages.length < s.children) s.ages.push(0); s.ages.length = s.children; } drawSpins(); });
$('#spins').addEventListener('keydown', (e) => { const inp = e.target.closest('input[role=spinbutton]'); if (!inp || !['ArrowUp', 'ArrowDown'].includes(e.key)) return; e.preventDefault(); const i = Number(inp.dataset.i);
  s.ages[i] = Math.max(0, Math.min(17, s.ages[i] + (e.key === 'ArrowUp' ? 1 : -1))); drawSpins(i); });
const shut = () => { $('#occ').hidden = true; $('#bd').hidden = true; };
$('#occ-btn').onclick = () => { $('#occ').hidden = false; $('#bd').hidden = false; drawSpins(); };
$('#x').onclick = shut;
$('#save').onclick = () => { shut(); $('#occ-val').textContent = s.rooms + ' room' + (s.rooms > 1 ? 's' : '') + ', ' + s.adults + ' adult' + (s.adults > 1 ? 's' : '') + (s.children ? ', ' + s.children + ' children' : ''); };
const pts = $('#pts'); const flip = () => { s.points = !s.points; pts.setAttribute('aria-checked', String(s.points)); };
pts.onclick = flip; pts.onkeydown = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); } };
$('#f').onsubmit = (e) => { e.preventDefault(); go('/results', { dest: s.dest, in: s.start || '', out: s.end || '', rooms: s.rooms, adults: s.adults, children: s.children, ages: s.ages.join(','), points: s.points ? 1 : 0 }); };
`);

// ── shop: unrelated task, to prove nothing is about hotels ──
const SHOP = page('Trail shop', `
<h1>Trail jacket</h1>
<section aria-label="Filters"><h2>Filters</h2>
  <p><label for="maxp">Highest price</label> <input type="range" id="maxp" min="0" max="200" step="10" value="200"> <output id="maxp-out">$200</output></p>
  <div class="row" id="minrow"><span class="row-label" id="min-l">Lowest price</span><button type="button" id="min-dn" title="Lower">−</button><span id="minp" class="val">0</span><button type="button" id="min-up" title="Raise">+</button></div>
</section>
<section aria-label="Product"><h2>Your choice</h2>
  <div class="field"><span id="size-l">Size</span> <button type="button" id="size-btn" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="size-l size-btn">Choose</button>
    <ul id="size-list" role="listbox" aria-labelledby="size-l" class="sugg" hidden>${['XS', 'S', 'M', 'L', 'XL'].map(z => `<li role="option" aria-selected="false">${z}</li>`).join('')}</ul></div>
  <div class="row"><label class="row-label" for="qty">Quantity</label><button type="button" id="q-dn" aria-label="One fewer">−</button><input type="number" id="qty" min="1" max="9" value="1" style="width:48px"><button type="button" id="q-up" aria-label="One more">+</button></div>
  <details id="cpn"><summary>Have a coupon?</summary><p><label for="code">Coupon code</label> <input id="code"> <button type="button" id="cpn-apply">Apply coupon</button> <span id="cpn-msg" role="status"></span></p></details>
  <p><button type="button" id="buy">Check out</button></p>
</section>`, `
const s = { size: '', coupon: '', min: 0 };
$('#maxp').addEventListener('input', () => { $('#maxp-out').textContent = '$' + $('#maxp').value; });
const setMin = (d) => { s.min = Math.max(0, Math.min(190, s.min + d)); $('#minp').textContent = s.min; };
$('#min-dn').onclick = () => setMin(-10); $('#min-up').onclick = () => setMin(10);
$('#size-btn').onclick = () => { const open = $('#size-list').hidden; $('#size-list').hidden = !open; $('#size-btn').setAttribute('aria-expanded', String(open)); };
$('#size-list').addEventListener('click', (e) => { const o = e.target.closest('[role=option]'); if (!o) return; s.size = o.textContent; $('#size-btn').textContent = s.size; for (const x of document.querySelectorAll('#size-list [role=option]')) x.setAttribute('aria-selected', String(x === o)); $('#size-list').hidden = true; $('#size-btn').setAttribute('aria-expanded', 'false'); });
$('#q-dn').onclick = () => { $('#qty').value = Math.max(1, Number($('#qty').value) - 1); }; $('#q-up').onclick = () => { $('#qty').value = Math.min(9, Number($('#qty').value) + 1); };
$('#cpn-apply').onclick = () => { const c = $('#code').value.trim().toUpperCase(); s.coupon = c === 'SAVE10' ? c : ''; $('#cpn-msg').textContent = s.coupon ? 'Coupon applied: 10% off' : 'That code is not valid'; };
$('#buy').onclick = () => go('/shop/done', { size: s.size, qty: $('#qty').value, coupon: s.coupon, min: s.min, max: $('#maxp').value });
`);

// ── settings: switches, time, chips ──
const SETTINGS = page('Notification settings', `
<h1>Notification settings</h1>
<form id="f">
  <p><button type="button" role="switch" aria-checked="false" id="sw-email">Email alerts</button></p>
  <p><label><input type="checkbox" id="digest" checked> Weekly digest</label></p>
  <fieldset><legend>Quiet hours start</legend>
    <div class="row" role="group" aria-label="Hour"><button type="button" data-u="h" data-d="-1" aria-label="Earlier hour">▾</button><span class="val" id="hh">09</span><button type="button" data-u="h" data-d="1" aria-label="Later hour">▴</button></div>
    <div class="row" role="group" aria-label="Minute"><button type="button" data-u="m" data-d="-15" aria-label="Earlier minute">▾</button><span class="val" id="mm">00</span><button type="button" data-u="m" data-d="15" aria-label="Later minute">▴</button></div>
  </fieldset>
  <p><label for="qend">Quiet hours end</label> <input type="time" id="qend" value="17:00"></p>
  <div class="field"><span id="top-l">Topics</span> <span id="chips"></span><br><button type="button" id="top-btn" aria-haspopup="listbox" aria-expanded="false">Add topics</button>
    <ul id="top-list" role="listbox" aria-multiselectable="true" aria-labelledby="top-l" class="sugg" hidden>${['Billing', 'Product news', 'Security', 'Tips'].map(z => `<li role="option" aria-selected="false">${z}</li>`).join('')}</ul></div>
  <p style="margin-top:160px"><button type="submit">Save settings</button></p>
</form>`, `
const s = { email: false, h: 9, m: 0, topics: [] };
$('#sw-email').onclick = () => { s.email = !s.email; $('#sw-email').setAttribute('aria-checked', String(s.email)); };
document.querySelector('fieldset').addEventListener('click', (e) => { const b = e.target.closest('button[data-u]'); if (!b) return; const d = Number(b.dataset.d);
  if (b.dataset.u === 'h') s.h = (s.h + d + 24) % 24; else s.m = (s.m + d + 60) % 60; $('#hh').textContent = String(s.h).padStart(2, '0'); $('#mm').textContent = String(s.m).padStart(2, '0'); });
function chips() { $('#chips').innerHTML = s.topics.map(t => '<span class="chip">' + t + ' <button type="button" aria-label="Remove ' + t + '" data-t="' + t + '">×</button></span>').join(''); for (const o of document.querySelectorAll('#top-list [role=option]')) o.setAttribute('aria-selected', String(s.topics.includes(o.textContent))); }
$('#top-btn').onclick = () => { const open = $('#top-list').hidden; $('#top-list').hidden = !open; $('#top-btn').setAttribute('aria-expanded', String(open)); };
$('#top-list').addEventListener('click', (e) => { const o = e.target.closest('[role=option]'); if (!o) return; const t = o.textContent; s.topics = s.topics.includes(t) ? s.topics.filter(x => x !== t) : [...s.topics, t]; chips(); });   // stays open: several can be chosen
$('#chips').addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (!b) return; s.topics = s.topics.filter(x => x !== b.dataset.t); chips(); });
$('#f').onsubmit = (e) => { e.preventDefault(); go('/settings/saved', { email: s.email ? 1 : 0, digest: $('#digest').checked ? 1 : 0, start: String(s.h).padStart(2, '0') + ':' + String(s.m).padStart(2, '0'), end: $('#qend').value, topics: [...s.topics].sort().join(',') }); };
`);

const ECHO = (title) => page(title, `<h1>${title}</h1><p id="summary"></p><dl id="echo"></dl>`, `
const q = new URLSearchParams(location.search); let h = '';
for (const [k, v] of q) h += '<dt>' + k + '</dt><dd data-k="' + k + '">' + v.replace(/[<&]/g, '') + '</dd>';
$('#echo').innerHTML = h; $('#summary').textContent = 'Received ' + [...q.keys()].length + ' values.';`);

export const PAGES = {
  '/hotel-a': HOTEL_A, '/hotel-b': HOTEL_B, '/hotel-native': HOTEL_NATIVE, '/hotel-aria': HOTEL_ARIA, '/shop': SHOP, '/settings': SETTINGS,
  '/results': ECHO('Search results'), '/shop/done': ECHO('Order placed'), '/settings/saved': ECHO('Settings saved'),
};
const END_PAGES = new Set(['/results', '/shop/done', '/settings/saved']);

// Starts the site. `ends()` lists the end pages that were opened, in order, with the values
// each received: what a run (or a replay of its recorded steps) actually achieved.
export async function startBench({ port = 0, host = '127.0.0.1' } = {}) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const body = PAGES[url.pathname];
    if (body && END_PAGES.has(url.pathname)) seen.push({ path: url.pathname, values: Object.fromEntries(url.searchParams) });
    res.writeHead(body ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(body || '<!doctype html><title>Not found</title><h1>Not found</h1>');
  });
  await new Promise(r => server.listen(port, host, r));
  return { url: `http://${host}:${server.address().port}`, ends: () => [...seen], reset: () => { seen.length = 0; }, close: () => new Promise(r => server.close(r)) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const s = await startBench({ port: Number(process.env.PORT) || 4180 });
  console.log(`agent bench site at ${s.url} (${Object.keys(PAGES).join(' ')})`);
}
