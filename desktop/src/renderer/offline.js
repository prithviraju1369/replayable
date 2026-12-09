const q = new URLSearchParams(location.search);
const url = (q.get('url') || '').trim();
const error = (q.get('error') || '').trim();

// "The app could not load." on its own, or "The app could not load: <url>." when the
// window knows which address failed. The URL goes through textContent, never markup.
const msg = document.getElementById('msg');
msg.textContent = url ? 'The app could not load: ' : 'The app could not load.';
if (url) {
  const code = document.createElement('code');
  code.id = 'url';
  code.textContent = url;
  msg.append(code, '.');
}
const err = document.getElementById('err');
err.textContent = error;
err.hidden = !error;

document.getElementById('retry').onclick = () => window.qaDesktop.retry();
