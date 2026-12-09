// Fixture shop with switchable defects. node fixture.mjs  → :8940
import http from 'http';
let bug = '', orderId = 100, cart = 0;
const page = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<style>body{font:14px sans-serif;margin:16px} section{margin:10px 0;padding:8px;border:1px solid #ccc}
.cssmenu ul{display:none;margin:0;padding:0;list-style:none}.cssmenu:hover ul{display:block}
.tog input{position:absolute;opacity:0;width:0;height:0}.tog .box{border:1px solid #333;padding:2px 6px;cursor:pointer}
#drag{width:60px;padding:6px;background:#ddd}#drop{width:120px;height:40px;border:2px dashed #999}
#cover{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.01)}</style></head><body><script>window.BUG=${JSON.stringify(bug)}</script>${body}</body></html>`;
const login = () => page('Sign in', `<h1>Sign in</h1><form method="post" action="/login"><label>Email <input name="email" id="email" type="email"></label>
<label>Password <input name="password" id="password" type="password"></label><button type="submit" id="signin">Sign in</button></form>`);
const app = () => page('Shop', `<h1 id="title">My shop</h1>
<section><input id="search" placeholder="Search city" autocomplete="off"><ul id="sugg"></ul><div id="picked"></div></section>
<section><select id="size"><option>S</option><option>M</option><option>L</option></select><span id="sizeOut"></span>
 <label class="tog"><input type="checkbox" id="news"><span class="box">Newsletter</span></label><span id="newsOut"></span>
 <label><input type="radio" name="ship" value="std" id="shipStd"> Standard</label><label><input type="radio" name="ship" value="exp" id="shipExp"> Express</label><span id="shipOut"></span></section>
<section><div id="notes" contenteditable="true" style="border:1px solid #999;min-height:20px;width:200px"></div><button id="saveNotes">Save notes</button><span id="notesOut"></span></section>
<section><input id="chat" placeholder="Message"><div id="chatLog"></div></section>
<section><div id="acctWrap" style="display:inline-block"><span id="acct">Account</span></div>
 <div class="cssmenu" id="cssmenu" style="display:inline-block;margin-left:30px">More<ul><li><button id="help">Help</button></li></ul></div><span id="menuOut"></span></section>
<section><div id="row">Row with context menu</div><div id="ctx"></div></section>
<section><div id="cartItem">Blue mug</div><button id="btnConfirm">Remove item</button><button id="btnPrompt">Add coupon</button><span id="coupon"></span></section>
<section><input type="file" id="file"><span id="fileOut"></span></section>
<section><div id="drag" draggable="true">Drag me</div><div id="drop">Drop here</div></section>
<section><x-widget></x-widget><span id="shadowOut"></span><span id="lateSlot"></span><span id="lateOut"></span>
 <button id="fav" aria-label="Favourite"><svg width="16" height="16" viewBox="0 0 16 16"><path id="favPath" d="M2 2h12v12H2z"/></svg></button><span id="favOut"></span></section>
<section><button id="add">Add to cart</button><span id="cartCount"></span></section>
<section><a href="/app/reviews" id="tabReviews">Reviews</a><div id="view"></div></section>
<section><a href="/orders/new" id="order">Place order</a><span id="orderMsg"></span></section>
<script>
const $=id=>document.getElementById(id), B=window.BUG;
$('search').addEventListener('input',async e=>{const r=await fetch('/api/suggest?q='+encodeURIComponent(e.target.value));const l=await r.json();$('sugg').innerHTML='';l.forEach(c=>{const li=document.createElement('li');li.textContent=c;li.className='opt';li.addEventListener('mousedown',ev=>{ev.preventDefault();$('picked').textContent='Picked: '+c;$('search').value='';$('sugg').innerHTML='';});$('sugg').appendChild(li);});});
$('size').onchange=e=>$('sizeOut').textContent='Size: '+e.target.value;
$('news').onchange=e=>$('newsOut').textContent=e.target.checked?'Subscribed':'Not subscribed';
document.querySelectorAll('[name=ship]').forEach(r=>r.onchange=()=>$('shipOut').textContent='Shipping: '+r.value);
$('saveNotes').onclick=()=>$('notesOut').textContent='Notes: '+$('notes').textContent;
$('chat').addEventListener('keydown',e=>{if(e.key==='Enter'){const d=document.createElement('div');d.textContent='You: '+e.target.value;$('chatLog').appendChild(d);e.target.value='';}});
$('acctWrap').addEventListener('mouseenter',()=>{if($('acctMenu'))return;const m=document.createElement('div');m.id='acctMenu';m.innerHTML='<button id="prefs">Preferences</button>';$('acctWrap').appendChild(m);m.firstChild.onclick=()=>$('menuOut').textContent='Preferences opened';});
$('acctWrap').addEventListener('mouseleave',()=>$('acctMenu')?.remove());
$('help').onclick=()=>$('menuOut').textContent='Help opened';
$('title').ondblclick=()=>$('title').textContent='Renamed shop';
$('row').oncontextmenu=e=>{e.preventDefault();$('ctx').textContent='Context menu open';};
$('btnConfirm').onclick=()=>{if(B==='nodialog')return;if(confirm('Remove item?'))$('cartItem').remove();};
$('btnPrompt').onclick=()=>{const c=prompt('Coupon code?');$('coupon').textContent=c?'Coupon: '+c:'No coupon';};
$('file').onchange=e=>$('fileOut').textContent='File: '+(e.target.files[0]?.name||'');
$('drag').ondragstart=e=>e.dataTransfer.setData('text/plain','x');$('drop').ondragover=e=>e.preventDefault();$('drop').ondrop=e=>{e.preventDefault();$('drop').textContent='Dropped';};
customElements.define('x-widget',class extends HTMLElement{connectedCallback(){const s=this.attachShadow({mode:'open'});s.innerHTML='<button id="sbtn" class="shadow-add">Shadow add</button>';s.querySelector('button').onclick=()=>$('shadowOut').textContent='Shadow clicked';}});
setTimeout(()=>{const b=document.createElement('button');b.id='late';b.textContent='Late action';b.onclick=()=>$('lateOut').textContent='Late done';$('lateSlot').appendChild(b);},B==='slow'?4000:1200);
$('fav').onclick=()=>$('favOut').textContent='Favourited';
if(B==='disabled')$('add').disabled=true;
$('add').onclick=async()=>{const r=await fetch('/api/cart',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sku:'mug-1',qty:1})});const d=await r.json().catch(()=>({}));$('cartCount').textContent=r.ok?(B==='text'?'Basket: ':'Cart: ')+d.count:'Cart error';};
const route=()=>{$('view').innerHTML=location.pathname==='/app/reviews'?'<div id="reviews">Reviews (3)</div>':'';};
$('tabReviews').onclick=e=>{e.preventDefault();history.pushState({},'','/app/reviews');route();};window.onpopstate=route;route();
if(B==='nolink')$('order').onclick=e=>{e.preventDefault();$('orderMsg').textContent='Order failed';};
if(B==='covered'){const c=document.createElement('div');c.id='cover';document.body.appendChild(c);}
</script>`);
const order = (id) => page('Order', `<h1 id="done">Order confirmed</h1><p>Reference <span id="ref">#${id}</span></p><a href="/app" id="back">Back to shop</a>`);
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); const send = (c, b, h = {}) => { res.writeHead(c, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...h }); res.end(b); };
  if (u.pathname === '/__bug') { bug = u.searchParams.get('set') || ''; cart = 0; return send(200, 'bug=' + bug); }
  if (u.pathname === '/' || u.pathname === '/login') {
    if (req.method === 'POST') {
      // Only the right password signs in: a replay that typed anything else (a placeholder,
      // an empty string) lands back on the form.
      let body = ''; req.on('data', d => { body += d; }); req.on('end', () => { const pw = new URLSearchParams(body).get('password'); if (pw === 's3cret!') send(302, '', { Location: '/app' }); else send(401, login().replace('<h1>Sign in</h1>', '<h1>Sign in</h1><p id="err">Wrong password</p>')); });
      return;
    }
    return send(200, login());
  }
  if (u.pathname === '/app' || u.pathname === '/app/reviews') { cart = 0; return send(200, app()); }
  if (u.pathname === '/api/suggest') { const q = (u.searchParams.get('q') || '').toLowerCase(); return send(200, JSON.stringify(['London', 'Londrina', 'Lyon', 'Lima'].filter(c => q && c.toLowerCase().startsWith(q))), { 'Content-Type': 'application/json' }); }
  if (u.pathname === '/api/cart') { req.resume(); if (bug === 'api500') return send(500, '{"error":"boom"}', { 'Content-Type': 'application/json' }); cart++; return send(200, JSON.stringify({ ok: true, count: cart, sku: 'mug-1' }), { 'Content-Type': 'application/json' }); }
  if (u.pathname === '/orders/new') return send(302, '', { Location: '/orders/' + (++orderId) });
  if (/^\/orders\/\d+$/.test(u.pathname)) return send(200, order(u.pathname.split('/').pop()));
  send(404, 'not found');
}).listen(Number(process.env.FIXTURE_PORT || 8940), function () { console.log("fixture on " + this.address().port); });
