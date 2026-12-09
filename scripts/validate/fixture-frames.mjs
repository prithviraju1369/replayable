// Fixture for frames and tabs. node fixture-frames.mjs → :8942 (the page) and :8943
// (another origin, for the cross-origin frame).
//   /        a page with a same-origin iframe (/same), a cross-origin iframe
//            (http://localhost:8943/pay) and a link that opens /help in a new tab
//   /help    the page the link opens
// Defects, switched with /__bug?set=…: noframe (the payment frame is not on the page),
// nopopup (the link opens in the same tab).
import http from 'http';
const TOP = Number(process.env.FRAMES_PORT || 8942), OTHER = Number(process.env.FRAMES_OTHER_PORT || 8943);
let bug = '';
const page = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<style>body{font:14px sans-serif;margin:16px} section{margin:10px 0;padding:8px;border:1px solid #ccc} iframe{border:1px solid #88a;display:block}</style></head><body>${body}</body></html>`;

const top = () => page('Frames and tabs', `<h1 id="title">Checkout</h1>
<section><button id="go">Go</button><span id="goOut"></span></section>
<section><h2>Profile (same site)</h2><iframe id="profile-frame" title="Profile" src="/same" width="420" height="120"></iframe></section>
${bug === 'noframe' ? '' : `<section><h2>Payment (another site)</h2><iframe id="pay-frame" name="pay" title="Payment" src="http://localhost:${OTHER}/pay?session=${Date.now().toString(36)}" width="420" height="170"></iframe></section>`}
<section><a id="open-help" href="/help" ${bug === 'nopopup' ? '' : 'target="_blank"'}>Open help</a></section>
<section><button id="finish">Finish order</button><span id="finishOut"></span></section>
<script>
document.getElementById('go').onclick = () => { document.getElementById('goOut').textContent = 'Top clicked'; };
document.getElementById('finish').onclick = () => { document.getElementById('finishOut').textContent = 'Order finished'; };
</script>`);
// The same ids as the page (#go): a step recorded here must not land on the page's button.
const same = () => page('Profile', `<input id="nick" placeholder="Nickname"><button id="go">Greet</button><p id="greeting"></p>
<script>document.getElementById('go').onclick = () => { document.getElementById('greeting').textContent = 'Hello ' + document.getElementById('nick').value; };</script>`);
const pay = () => page('Payment', `<label>Card <input id="card" placeholder="Card number"></label>
<label><input type="checkbox" id="save"> Save card</label>
<button id="pay">Pay now</button><p id="receipt" hidden>Payment received</p>
<script>document.getElementById('pay').onclick = () => { const r = document.getElementById('receipt'); r.hidden = false; r.textContent = 'Payment received for card ending ' + document.getElementById('card').value.slice(-4); };</script>`);
const help = () => page('Help', `<h1>Help</h1><button id="ack">I have read this</button><p id="ackOut"></p>
<script>document.getElementById('ack').onclick = () => { document.getElementById('ackOut').textContent = 'Thanks for reading'; };</script>`);

const send = (res, html) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(html); };
http.createServer((req, res) => {
  const u = new URL(req.url, `http://localhost:${TOP}`);
  if (u.pathname === '/__bug') { bug = u.searchParams.get('set') || ''; res.writeHead(200); return res.end('bug=' + bug); }
  if (u.pathname === '/same') return send(res, same());
  if (u.pathname === '/help') return send(res, help());
  if (u.pathname === '/') return send(res, top());
  res.writeHead(404); res.end('not found');
}).listen(TOP, () => console.log(`frames fixture on :${TOP}`));
http.createServer((req, res) => {
  const u = new URL(req.url, `http://localhost:${OTHER}`);
  if (u.pathname === '/pay') return send(res, pay());
  res.writeHead(404); res.end('not found');
}).listen(OTHER, () => console.log(`other origin on :${OTHER}`));
