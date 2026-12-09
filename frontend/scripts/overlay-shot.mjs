// Render the extension overlay on a sample page with stubbed chrome APIs and screenshot it.
import { chromium } from 'playwright';
import fs from 'fs';
import { fileURLToPath } from 'url';
// The recorder repository next to this one (../replayable-recorder), built with npm run build.
const RECORDER = fileURLToPath(new URL('../../../replayable-recorder/', import.meta.url));

const out = process.argv[2];
const token = fs.readFileSync('/tmp/qa-live-token', 'utf8').trim();
const project = fs.readFileSync('/tmp/qa-live-project', 'utf8').trim();
const contentJs = fs.readFileSync(RECORDER + 'dist/content.js', 'utf8');

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const stub = ({ token }) => {
  const store = { backendUrl: 'http://localhost:5001', backendApiKey: token };
  const listeners = [];
  window.__qaListeners = listeners;
  window.chrome = {
    runtime: {
      onMessage: { addListener: (fn) => listeners.push(fn) },
      sendMessage: async (msg) => (msg.type === 'GET_STATE' ? { isRecording: false } : msg.type === 'GET_NETWORK_EVENTS' ? { events: [] } : { ok: true }),
    },
    storage: { local: {
      get: (k, cb) => cb(Array.isArray(k) ? Object.fromEntries(k.map(x => [x, store[x]])) : typeof k === 'string' ? { [k]: store[k] } : { ...store }),
      set: (o, cb) => { Object.assign(store, o); cb && cb(); }, remove: (k, cb) => { (Array.isArray(k) ? k : [k]).forEach(x => delete store[x]); cb && cb(); },
    } },
    tabs: { query: async () => [{ id: 1 }] },
  };
};
await page.setContent(`<html><body style="font-family:system-ui;padding:40px;background:#fff">
  <h1>Sample checkout page</h1>
  <form><label>Email <input id="email" type="email"></label> <label>Password <input id="pw" type="password"></label> <button type="submit" data-testid="login">Sign in</button></form>
  <div style="margin-top:24px"><button class="buy">Buy</button> <button class="buy">Buy</button> <a href="/help" id="help-link">Help</a></div>
</body></html>`);
await page.evaluate(stub, { token });
await page.addScriptTag({ content: contentJs });
await page.waitForTimeout(300);
const send = (msg) => page.evaluate((m) => new Promise(res => { window.__qaListeners.forEach(fn => fn(m, {}, res)); }), msg);
await send({ type: 'RECORDER_START', projectId: project, title: 'Overlay design review' });
await page.waitForTimeout(1200);
await page.screenshot({ path: `${out}/overlay-toolbar.png` });
// Assert mode bar
await page.click('#qa-capture-overlay button[title^="Assert Mode"]');
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/overlay-assert.png` });
await page.click('#qa-capture-overlay button[title^="Assert Mode"]');
// Inspector panel
await send({ type: 'INSPECTOR_TOGGLE', enabled: true });
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/overlay-inspector.png` });
await send({ type: 'INSPECTOR_TOGGLE', enabled: false });
// Network panel
await page.click('#qa-capture-overlay button[title^="Network"]');
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/overlay-network.png` });
await send({ type: 'RECORDER_STOP' });
await browser.close();
console.log('overlay shots done');
