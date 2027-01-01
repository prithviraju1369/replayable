// A chat that answers with other content for each question: recorded once by a person's clicks, then run
// with other questions. The page has two composers (the lower one out of sight until the first question),
// hotel cards, categories with headings the AI words, and class names made anew at every load. The page
// says what was really pressed; a step must press the same thing, or the one in its place when the page
// shows other data, and say so. What is not on the page at all still fails.
// Three: a check on "Open details for The Lindenhof…" and one on the title of what it opens, made on the
// recorder's own card, hold for the hotels of any city, and fail when there are none.
// Its two parts and two ways can run side by side, each on its own port (QA_CHAT_PORT).
//   node record-chat.mjs [hosted,browser] [asks,checks,one]     needs the dev stack and the extension built for it (README.md)
import http from 'node:http';
import { state, must, launchExt, startRecording, stopRecording, getSession, runHosted, runBrowser, sleep } from './lib.mjs';
import { selectorsOf } from '../../runner/src/agent/vendor/selectors_page.js';

const PORT = Number(process.env.QA_CHAT_PORT || 8986), base = `http://localhost:${PORT}`, WAYS = (process.argv[2] || 'hosted,browser').split(','), PARTS = (process.argv[3] || 'asks,checks').split(',');
const page$ = () => `<!doctype html><title>Ask</title><style>.gone{display:none!important}.card{border:1px solid #ccc;margin:6px;padding:6px;width:300px}img{width:60px;height:40px}</style><body><div id="root"><div><div>
<div id="chat-sidebar-navigation"><div><button aria-label="Expand sidebar to show chat history" class="toggle-button"><span role="presentation">=</span></button></div><button aria-label="New Chat"><div>New Chat</div></button><div><button aria-label="Settings">*</button></div><div data-testid="conversational-nav-group"></div></div>
<div data-testid="chat-components-OChat" id="chat"></div><div id="panel"></div></div></div></div><script>
const S='abcdefghijkmnopqrstuvwxyz', made={}, c=(k)=>made[k]||=('sc-'+Math.random().toString(16).slice(2,10)+'-'+Object.keys(made).length+' '+Array.from({length:6},(_,i)=>{const l=S[Math.random()*25|0];return i%3===2?l.toUpperCase():l}).join(''));
const id=()=>':R'+Math.random().toString(36).slice(2,8)+':', say=(w)=>fetch('/pressed?w='+encodeURIComponent(w));
const H={york:['The Lindenhof Hotel Times Square','Nova NYC Chelsea','New York Harborview Marquis'],miami:['Grand Harborview Miami','Nova Miami Wynwood','South Beach Inn'],brooklyn:['Nova Williamsburg','The Lindenhof Hotel Times Square','Brooklyn Bridge Inn'],paris:['Paris Harborview Opera','Nova Paris','Hotel Etoile']};
const K={family:[['Florida Theme Park & Beach Resorts',40,'Orlando, FL'],['Urban & Resort Escapes',12,'Chantilly, VA']],romantic:[['Florida Sun & Sand',40,'Naples, FL'],['Hawaiian Beach Getaways',7,'Maui, HI'],['Carolinas Coastal Retreats',9,'Hilton Head, SC']],ski:[['Alpine Lodges',18,'Vail, CO'],['Snowy Hideaways',5,'Park City, UT']]};
const composer=(cls)=>{const i=id();return '<div class="'+cls+'"><div data-testid="chat-components-MFieldChat" class="'+c('field')+'"><div data-testid="chat-components-ATextArea"><label for="'+i+'">Ask a question or add details</label><textarea id="'+i+'" placeholder="Ask a question or add details"></textarea></div><button type="button" aria-label="Send message" class="'+c('send')+'"><svg width="12" height="12"><path d="M0 0L12 6L0 12z"/></svg></button></div></div>'};
const hotel=(n,i)=>'<div class="'+c('cell')+'"><div data-testid="card-box" class="card '+c('card')+'"><div><button aria-label="Open details for '+n+'" onclick="opened(this)" data-n="'+n+'"><div><p>'+n+'</p></div></button><button aria-label="Favorite" onclick="say(\\'favorite '+n+'\\')"><span>Favorite</span></button></div><div class="'+c('pics')+'"><img alt=""><img alt=""></div><p>$'+(199+i*30)+'</p></div></div>';
const group=([h,n,where])=>'<div class="'+c('group')+'"><div><div class="t-subtitle-xl"><div class="markdown"><p>'+h+'</p></div></div><span>AI Match</span><p>'+where+'</p><div class="'+c('pics')+'"><img alt=""><img alt=""></div></div><button data-testid="kit-button" class="'+c('all')+'" onclick="say(\\'view all of '+h.replace(/'/g,'')+'\\')"><span class="btn-label">View All '+n+' Properties</span></button></div>';
window.opened=(b)=>{say('open '+b.dataset.n);document.getElementById('panel').innerHTML='<div id="quick-view" role="dialog"><div><div class="'+c('bar')+'"><h2>'+b.dataset.n+'</h2></div><div><div><a class="title-bar__place-name" href="/hotels/'+b.dataset.n.toLowerCase().replace(/ /g,'-')+'"><div>'+b.dataset.n+'</div></a></div><div><a href="#r"><div>(1,480 reviews)</div></a><div>4.4</div></div><button><div>View Property Website</div></button></div></div></div>'};
const chat=document.getElementById('chat');
const welcome=()=>{chat.innerHTML='<div><div class="'+c('start')+'"><h1>Find exactly what you want</h1>'+composer('')+'<div class="'+c('pills')+'">'+['Weekend getaway in Atlanta','Miami with great pool','Foodie trip to Paris next month'].map(t=>'<button class="'+c('pill')+'" onclick="say(\\'pill '+t+'\\')">'+t+'</button>').join('')+'</div></div><div class="answers"></div>'+composer('low gone')+'</div>';wire();document.getElementById('panel').innerHTML=''};
const ask=(from)=>{const t=chat.querySelector('textarea:not(.gone textarea)');const q=[...chat.querySelectorAll('textarea')].map(x=>x.value).find(Boolean)||'';if(!q){say('sent nothing');return}say('ask '+q);chat.querySelectorAll('textarea').forEach(x=>x.value='');chat.firstChild.firstChild.classList.add('gone');chat.querySelector('.low').classList.remove('gone');const a=chat.querySelector('.answers');const d=document.createElement('div');d.innerHTML='<p>'+q+'</p><p class="wait">Thinking</p>';a.append(d);
setTimeout(()=>{const l=q.toLowerCase(),h=Object.keys(H).find(k=>l.includes(k)),k=Object.keys(K).find(k=>l.includes(k));d.querySelector('.wait').remove();const r=document.createElement('div');r.innerHTML=h?H[h].map(hotel).join(''):k?K[k].map(group).join(''):'<p>You have 12,000 points.</p><button data-testid="kit-button"><span class="btn-label">View Details</span></button>';d.append(r)},1500)};
const wire=()=>{const [up,low]=chat.querySelectorAll('[aria-label="Send message"]');up.onclick=low.onclick=ask;chat.querySelectorAll('textarea').forEach(t=>t.onkeydown=(e)=>{if(e.key==='Enter'){e.preventDefault();low.click()}})};
document.querySelector('[aria-label="New Chat"]').onclick=()=>{say('new chat');welcome()};
document.querySelector('[aria-label="Settings"]').onclick=()=>{say('settings');document.querySelector('[data-testid=conversational-nav-group]').innerHTML='<div><div class="t-subtitle-m">Settings</div><div><a href="#c">Careers</a></div></div>'};
welcome();</script>`;
let pressed = [];
const server = http.createServer((q, r) => { const u = new URL(q.url, base); if (u.pathname === '/pressed') { pressed.push(u.searchParams.get('w')); r.end(); return; } r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(page$()); }).listen(PORT);
let failed = 0;
const check = (ok, what, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ` :: ${String(info).slice(0, 900)}`}`); if (!ok) failed++; };
const s = state(), ext = await launchExt(), upper = '#chat .low.gone';
void upper;
const has = (rules, target) => JSON.stringify({ target, rules });
const own_ = (x) => (Array.isArray(x) ? x : x.actions);
const make = async (title, acts) => {
  const id = (await must('POST', '/sessions', { projectId: s.projectId, title: `${title} ${Date.now()}`, metadata: { url: `${base}/` } }, s.token)).session.id;
  await must('PUT', `/sessions/${id}/actions`, { actions: acts.map((a, i) => ({ sequence: i + 1, actionType: a.action_type, url: `${base}/`, locatorType: a.sel?.length ? (/^[/(]/.test(a.sel[0]) ? 'xpath' : 'css') : null, locatorValues: a.sel || [], inputType: a.input_type || null, value: a.value ?? null, visualCheckData: a.visual_check_data || null, byKind: a.by_kind || null, capturedAt: Date.now() + i, arrivalIndex: i + 1, clientId: crypto.randomUUID() })) }, s.token);
  await must('PUT', `/sessions/${id}/complete`, {}, s.token);
  if (acts.some(a => a.first)) for (const [i, x] of own_(await getSession(id)).entries()) if (acts[i].first) await must('PUT', `/sessions/actions/${x.id}`, { first_selector_only: true }, s.token);
  return id;
};
const own = (a) => ({ ...a, sel: [1, 2, 3, 4, 5, 6, 7].map(i => a[`locator_value_${i}`]).filter(Boolean) });
try {
  const page = await ext.ctx.newPage(); page.setDefaultTimeout(8000);
  const of = async (l) => (await l.first().evaluate(selectorsOf, {})).selectors;
  const checks = {};
  const record = async (title, act) => { pressed = []; await page.goto(base); const r = await startRecording(ext, page, `${title} ${Date.now()}`); await act(); const stop = await stopRecording(ext, page); const id = r.sessionId || r.session?.id || stop.sessionId; return { heard: [...pressed], acts: (await getSession(id)).map(own) }; };
  const shownBox = () => page.locator('textarea:visible');
  const visible = { kind: 'state', name: 'visible' };
  const said = (o) => (o.results || []).filter(r => r.status === 'failed').map(r => `${r.sequence}: ${r.error_message || r.errorMessage}`);
  const ways = { hosted: (id) => runHosted(id), browser: (id) => runBrowser(ext, id) };
  const run = async (w, title, acts) => { const id = await make(title, acts); pressed = []; const o = await ways[w](id); return { status: o.run.status, heard: pressed.join(' | '), said: said(o), other: (o.results || []).map(x => (x.locator_log || x.locatorLog)?.byKind).filter(Boolean).map(b => `${b.recorded} → ${b.found}`) }; };
  const rest = (q2, q3) => `new chat | ask ${q2} | ask ${q3} | settings`;
  if (PARTS.includes('asks')) {
  // One: asked with Enter, the second hotel opened; then a new chat, asked with the arrow; settings.
  const one = await record('chat hotels', async () => {
    await shownBox().click(); await page.keyboard.type('hotels in new york'); await sleep(300); await page.keyboard.press('Enter'); await sleep(2200);
    await page.locator('button[aria-label^="Open details"]').first().click(); await sleep(500);
    checks.title = await of(page.locator('.title-bar__place-name div'));
    checks.fav = await of(page.locator('[aria-label="Favorite"]'));
    await page.locator('[aria-label="New Chat"]').click(); await sleep(500);
    await shownBox().click(); await page.keyboard.type('hotels in paris'); await sleep(300); await page.locator('[aria-label="Send message"]:visible').click(); await sleep(2200);
    await shownBox().click(); await page.keyboard.type('and in miami'); await sleep(300); await page.locator('[aria-label="Send message"]:visible').click(); await sleep(2200);
    await page.locator('[aria-label="Settings"]').click(); await sleep(400);
  });
  const two = await record('chat categories', async () => {
    await shownBox().click(); await page.keyboard.type('family friendly hotels for this summer'); await sleep(300); await page.locator('[aria-label="Send message"]:visible').click(); await sleep(2200);
    checks.all = await of(page.locator('.btn-label')); checks.heading = await of(page.locator('.t-subtitle-xl p'));
  });
  console.log('      heard while recording:', one.heard.join(' | '), '||', two.heard.join(' | '));
  if (process.env.SHOW) { for (const a of [...one.acts, ...two.acts]) console.log(a.action_type, a.value || '', a.sel.map(l => `\n     ${l}`).join('')); for (const [k, v] of Object.entries(checks)) console.log(`check ${k}`, v.map(l => `\n     ${l}`).join('')); }
  check(!/sc-[0-9a-f]{8}|:R\w{5,6}:/.test(JSON.stringify([one.acts.map(a => a.sel), two.acts.map(a => a.sel), checks])), 'no made-up name or id in any selector');
  const T1 = (q1, q2, q3) => { let n = 0; const qs = [q1, q2, q3]; return one.acts.map(a => a.action_type === 'fill' ? { ...a, value: qs[n++] } : a); };
  const T2 = (q) => [...two.acts.map(a => a.action_type === 'fill' ? { ...a, value: q } : a), { action_type: 'assert-element-has', sel: checks.all, value: has([visible, { kind: 'text', op: 'matches', value: '^View\\s+All\\s+\\d+\\s+Properties$', like: 'View All … Properties' }], 'button “View All 40 Properties”') }];
  const T3 = (q) => [...two.acts.map(a => a.action_type === 'fill' ? { ...a, value: q } : a), { action_type: 'assert-element-has', sel: checks.heading, value: has([visible], 'the text “Florida Theme Park & Beach Resorts”') }];
  for (const w of WAYS) {
    for (const [q1, q2, q3, what, open] of [['hotels in new york', 'hotels in paris', 'and in miami', 'the same questions', 'open The Lindenhof Hotel Times Square'],
      ['places to stay in brooklyn', 'hotels in miami', 'and in new york', 'other questions, the same hotel in another place of the list', 'open The Lindenhof Hotel Times Square'],
      ['hotels in miami', 'ski hotels', 'romantic trip', 'other questions, the hotel not among them', null]]) {
      const r = await run(w, 'chat hotels', T1(q1, q2, q3)), want = `ask ${q1} | ${open ? `${open} | ` : ''}${rest(q2, q3)}`;
      console.log(`      ${w} ${q1}: ${r.status}; ${r.heard}${r.said.length ? `; ${r.said.join(' / ').slice(0, 260)}` : ''}`);
      if (open) check(r.status === 'completed' && r.heard === want, `${w}: ${what}`, JSON.stringify(r));
      else check(r.heard === want ? r.status === 'failed' : r.heard === `ask ${q1} | open Grand Harborview Miami | ${rest(q2, q3)}`, `${w}: ${what}: the first card, or a failure that says so`, JSON.stringify(r));
    }
    for (const [q, ok] of [['family friendly hotels for this summer', true], ['romantic getaway using 100,000 points', true], ['ski hotels in january', true], ['what is my points balance', false], ['hotels in paris', false]]) {
      const r = await run(w, 'chat categories', T2(q));
      check(r.heard === `ask ${q}` && (ok ? r.status === 'completed' : r.status === 'failed' && r.said.length === 1 && /reads “View All … Properties”/.test(r.said[0])), `${w}: “${q}”: View All … Properties is ${ok ? 'found' : 'said not to be there'}`, JSON.stringify(r));
    }
    for (const [q, ok] of [['family friendly hotels for this summer', true], ['ski hotels in january', false]]) {
      const r = await run(w, 'chat heading', T3(q));
      check(r.status === (ok ? 'completed' : 'failed'), `${w}: “${q}”: the heading “Florida Theme Park…” ${ok ? 'is found' : 'is not there, and another is not taken for it'}`, JSON.stringify(r));
    }
  }
  }
  if (PARTS.includes('checks') || PARTS.includes('one')) {
  const O = '#qa-capture-overlay', onCard = async (l, line, part) => { await l.click({ modifiers: ['Alt'] }); await sleep(700); const d = page.locator(`${O} [role=dialog]`); if (part) { await d.locator('button', { hasText: 'Not this part?' }).click(); await sleep(250); await d.locator('[role=option]').filter({ hasText: part }).first().click(); await sleep(400); } const row = d.locator('label').filter({ hasText: line }).first().locator('input[type=checkbox]'); await row.check(); await sleep(250); await d.locator('button').filter({ hasText: /Add/ }).last().click(); await sleep(900); };
  const three = await record('chat checks', async () => {
    await shownBox().click(); await page.keyboard.type('hotels in new york'); await sleep(300); await page.locator('[aria-label="Send message"]:visible').click(); await sleep(2200);
    await onCard(page.locator('button[aria-label^="Open details"]').nth(1), /can be clicked/, /<button>/);
    await page.locator('button[aria-label^="Open details"]').nth(1).click(); await sleep(500);
    await onCard(page.locator('.title-bar__place-name div'), 'It is shown on the page');
  });
  const mine = three.acts.slice(three.acts.findIndex(a => a.action_type === 'click') + 1).filter(a => !/Send message/.test(a.sel[0])), kinds = mine.filter(a => a.by_kind);
  check(mine.length >= 3 && kinds.length === mine.length && kinds.every(a => !/Nova|Chelsea/.test(JSON.stringify(a.by_kind.selectors))), 'the check, the click and the check on the title each keep how to find another of their kind, with no name in it', JSON.stringify(three.acts.map(a => [a.action_type, a.by_kind])));
  const T4 = (q, rules) => three.acts.map(a => a.action_type === 'fill' ? { ...a, value: q } : a.action_type.startsWith('assert') && rules ? (rules = [rules].flat(), a === kinds[0] ? { ...a, action_type: 'assert-element-has', value: has(rules, 'the button “Open details for Nova NYC Chelsea”') } : a) : a);
  const starts = { kind: 'attribute', name: 'aria-label', op: 'matches', value: '^Open details for' };
  // Four: "Use only selector 1". The one that names a hotel fails in another city, though others would find one;
  // a class finds the title of any hotel, and nothing else is asked.
  if (PARTS.includes('one')) for (const w of WAYS) {
    const last = mine[mine.length - 1], click = mine.find(a => a.action_type === 'click'), miami = T4('hotels in miami');
    const named = await run(w, 'chat one', miami.map(a => (a === click ? { ...a, first: true } : a)));
    check(named.status === 'failed' && named.heard === 'ask hotels in miami' && named.said.some(m => /Not found/.test(m)), `${w}: only selector 1, which names the recorded hotel: fails, and opens no other`, JSON.stringify(named));
    const byClass = await run(w, 'chat one', miami.map(a => (a === last ? { ...a, first: true, sel: ["//a[contains(@class, 'title-bar__place-name')]//div", ...a.sel.slice(0, 5)] } : a)));
    check(byClass.status === 'completed' && byClass.heard === 'ask hotels in miami | open Nova Miami Wynwood' && byClass.other.length === mine.length - 1, `${w}: only selector 1, a class: finds the title of the other hotel, and only that one was asked`, JSON.stringify(byClass));
  }
  if (PARTS.includes('checks')) for (const w of WAYS) {
    for (const [q, rule, opened, what] of [['hotels in new york', starts, 'Nova NYC Chelsea', 'the recorded hotel'], ['hotels in miami', starts, 'Nova Miami Wynwood', 'the second hotel of another city'], ['hotels in paris', null, 'Nova Paris', '“is shown”, another city'],
      ['ski hotels', starts, null, 'no hotels at all'], ['hotels in miami', { ...starts, value: '^Book a room at' }, 'Nova Miami Wynwood', 'a rule that is not true of any of them']]) {
      const wrong = rule && rule !== starts, r = await run(w, 'chat checks', T4(q, rule));
      console.log(`      ${w} ${q}: ${r.status}; ${r.heard}; used: ${r.other.join(', ') || 'the recorded ones'}${r.said.length ? `; ${r.said.join(' / ').slice(0, 300)}` : ''}`);
      check(opened ? r.heard === `ask ${q} | open ${opened}` && r.status === (wrong ? 'failed' : 'completed') && (/york/.test(q) ? !r.other.length : r.other.length === mine.length && r.other.every(o => o.endsWith(opened))) : r.status === 'failed' && r.heard === `ask ${q}`, `${w}: ${what}${opened && !wrong ? ' passes' : ' fails'}`, JSON.stringify(r));
    }
  }
  }
} finally { await ext.ctx.close().catch(() => {}); server.close(); }
console.log(failed ? `${failed} failed` : 'all checks passed'); process.exit(failed ? 1 : 0);
