// How long the toolbar stays after Stop is pressed on the page, and what it says meanwhile.
//   node stop-timing.mjs <url> [clicks]
import { launchExt, startRecording, overlayReady, sleep } from './lib.mjs';
const url = process.argv[2] || 'http://localhost:8940/login';
const x = await launchExt(); const page = await x.ctx.newPage();
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(e => console.log('goto:', e.message.split('\n')[0]));
await sleep(4000);
console.log('page:', page.url(), '| title:', (await page.title()).slice(0, 60), '| frames:', page.frames().length);
await startRecording(x, page, 'Stop timing ' + Date.now());
await sleep(2500);
const stop = page.locator('#qa-capture-overlay button', { hasText: /^Stop$/ });
console.log('stop buttons:', await stop.count());
const t0 = Date.now(); const seen = [];
const watch = (async () => {
  let last = null;
  for (;;) {
    const s = await page.evaluate(() => {
      const o = document.querySelector('#qa-capture-overlay');
      const b = o && [...o.querySelectorAll('button')].find(b => /Stop|Saving|Retry/.test(b.textContent));
      const saved = document.querySelector('#qa-capture-saved');
      return `${o ? 'toolbar' : 'no toolbar'}${b ? ` [${b.textContent.trim()}]` : ''}${saved ? ` + banner "${saved.querySelector('[data-testid=saved-line]')?.textContent}"` : ''}`;
    }).catch(() => 'page busy');
    if (s !== last) { seen.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`); last = s; }
    if (Date.now() - t0 > 40000 || (s.startsWith('no toolbar') && Date.now() - t0 > 1500 && seen.length > 1 && /banner/.test(s))) break;
    await sleep(100);
  }
})();
await stop.first().click();
await watch;
console.log(seen.join('\n'));
await x.ctx.close();
