// A tag in the page's code: checks added with Add step and changed on the test's
// page, run in the cloud's runner and in this browser, on a page where all of it holds and on one where
// none does. The trap it is there for: "no script has gtm.js" must not be answered by the first script.
//   QA_EXTENSION_DIST=<build for the local server> node tags.mjs      needs the dev stack (README.md)
import http from 'node:http';
import { state, must, getSession, runHosted, sleep, launchExt, runBrowser } from './lib.mjs';
const PORT = 8973, SHOTS = process.env.QA_SHOTS || '', s = state(), base = `http://localhost:${PORT}`;
let bad = false, failed = 0;
const check = (ok, what, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ` :: ${String(info).slice(0, 700)}`}`); if (!ok) failed++; };
const server = http.createServer((req, res) => {
  const path = new URL(req.url, base).pathname; res.writeHead(200, { 'content-type': path.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
  if (path.endsWith('.js')) return res.end('1');
  if (path === '/chat') return res.end('<p>Chat</p>');
  res.end(bad ? `<!doctype html><html lang="fr"><head><title>Rooms</title><meta name="description" content="Nothing"><meta name="robots" content="NOINDEX"><link rel="canonical" href="/old"><script src="/first.js"></script><script src="/gtm.js"></script></head><body><h1>Rooms</h1></body></html>`
    : `<!doctype html><html lang="en"><head><title>Rooms</title><meta name="description" content="Book a room today"><link rel="canonical" href="/rooms"><script src="/first.js"></script><script type="application/ld+json">{"@type":"Hotel"}</script></head><body><h1>Rooms</h1><script>setTimeout(()=>{const a=document.createElement('script');a.src='/launch-EN123.js';document.head.append(a);const f=document.createElement('iframe');f.src='/chat';document.body.append(f)},1500)</script></body></html>`);
}).listen(PORT);
const x = await launchExt();
try {
  const sessionId = (await must('POST', '/sessions', { projectId: s.projectId, title: `tags ${Date.now()}`, metadata: { url: `${base}/` } }, s.token)).session.id;
  await must('PUT', `/sessions/${sessionId}/actions`, { actions: [{ sequence: 1, actionType: 'navigate', url: `${base}/`, locatorType: null, locatorValues: [], inputType: null, value: null, capturedAt: Date.now(), arrivalIndex: 1, clientId: crypto.randomUUID() }] }, s.token);
  await must('PUT', `/sessions/${sessionId}/complete`, {}, s.token);
  const p = await x.ctx.newPage(); p.setDefaultTimeout(8000); await p.setViewportSize({ width: 1280, height: 950 });
  const shot = async n => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }); };
  await p.goto('http://localhost:3000/');
  if (await p.locator('input[type=password]').count()) { await p.fill('input[type=email]', s.email); await p.fill('input[type=password]', s.password); await p.click('button[type=submit]'); await p.waitForSelector('input[type=password]', { state: 'detached', timeout: 15000 }); }
  await p.goto(`http://localhost:3000/sessions/${sessionId}`);
  const d = p.getByRole('dialog', { name: 'Add step' }), add = d.getByRole('button', { name: 'Add step', exact: true }), F = n => d.getByLabel(n, { exact: true });
  let steps = 1;
  const make = async (wants, fill, name) => {
    await p.getByRole('button', { name: `Actions for step ${steps}` }).click(); await p.getByRole('menuitem', { name: 'Add a step after this' }).click();
    await F('What should be true').selectOption('tag'); await fill(); if (name) await shot(name);
    const reads = await d.getByTestId('check-reads').innerText(); await add.click(); await d.waitFor({ state: 'hidden' }); steps++;
    await p.waitForFunction(k => document.querySelectorAll('[data-testid="step-sentence"]').length === k, steps);
    check(reads.includes(wants), wants, reads);
  };
  await make('a script tag has an address that contains “launch-EN123”', async () => { await shot('1-start'); await add.click(); check(await d.getByText('Write what to look for').count() === 1, 'an empty field is said'); await F('What to look for').fill('launch-EN123'); }, '2-script');
  await make('no script tag has an address that contains “gtm.js”', async () => { await F('How the tag should be').selectOption('notContains'); await F('What to look for').fill('gtm.js'); }, '3-no-script');
  await make('a script tag has structured data that contains “Hotel”', async () => { await F('What to look at').selectOption(':data'); await F('What to look for').fill('Hotel'); });
  await make('the meta tag “description” has content that contains “book a room”', async () => { await F('Which tag').selectOption('meta'); await F('Which meta tag').fill('description'); await F('What to look for').fill('book a room'); }, '4-meta');
  await make('the meta tag “robots” does not have content that contains “noindex”', async () => { await F('Which tag').selectOption('meta'); await F('Which meta tag').fill('robots'); await F('How the tag should be').selectOption('notContains'); await F('What to look for').fill('noindex'); });
  await make('the link tag “canonical” has an address that is “/rooms”', async () => { await F('Which tag').selectOption('link'); await F('Which link tag (its rel)').fill('canonical'); await F('How the tag should be').selectOption('equals'); await F('What to look for').fill('/rooms'); }, '5-link');
  await make('an iframe tag is on the page', async () => { await F('Which tag').selectOption('iframe'); await F('What to look at').selectOption(''); });
  await make('the html tag has an attribute “lang” that is “en”', async () => { await F('Which tag').selectOption('html'); await F('How the tag should be').selectOption('equals'); await F('What to look for').fill('en'); });
  await make('no video tag is on the page', async () => { await F('Which tag').selectOption(''); await F('Tag name').fill('<video>'); await F('What to look at').selectOption(''); await F('How the tag should be').selectOption('absent'); }, '6-other');
  // Changed on the test's page.
  await p.locator('button[aria-expanded]', { has: p.getByTestId('step-sentence') }).nth(8).click();
  const ed = p.getByTestId('tag-check-editor'); await ed.getByLabel('How the tag should be').selectOption('contains'); await ed.getByLabel('What to look for').fill('');
  check(await ed.getByTestId('tag-problem').innerText() === 'Write what to look for', 'the editor says what is missing'); await ed.getByLabel('What to look for').fill('e'); await shot('7-editor');
  await p.getByRole('button', { name: /^Save/ }).first().click(); await sleep(900);
  let acts = await getSession(sessionId); check(acts.length === 10 && JSON.parse(acts[8].value).op === 'contains', 'the change is saved', acts[8]?.value);

  const line = r => JSON.stringify(r.results.map(v => [v.sequence, v.status, v.error_message]));
  const judge = (r, where, good) => {
    if (good) return check(r.run.status === 'completed' && r.results.length === 10 && r.results.every(v => v.status === 'passed'), `${where}: all hold, also what comes late`, line(r));
    const want = { 2: /none of the 2 fits: “\/first\.js”, “\/gtm\.js”/, 3: /^No script tag should have an address that contains “gtm\.js” \(one of 2 has: “\/gtm\.js”\)$/, 4: /structured data that contains “Hotel” \(the page has no such tag\)/, 5: /it is “Nothing”/, 6: /should not have content that contains “noindex” \(it has: “NOINDEX”\)/, 7: /it is “\/old”/, 8: /the page has no such tag/, 9: /contains “e” \(it is “fr”\)/ };
    check(Object.entries(want).every(([n, re]) => { const v = r.results.find(q => q.sequence === Number(n)); return v?.status === 'failed' && re.test(v.error_message || ''); }) && r.results.find(q => q.sequence === 10)?.status === 'passed', `${where}: each says what is there instead`, line(r));
  };
  judge(await runHosted(sessionId), 'hosted', true); judge(await runBrowser(x, sessionId), 'this browser', true);
  bad = true;
  const h = await runHosted(sessionId); judge(h, 'hosted', false); judge(await runBrowser(x, sessionId), 'this browser', false);
  await p.goto(`http://localhost:3000/runs/${h.run.id}/results#step-3`); await sleep(2000); await shot('8-run');
  await p.setViewportSize({ width: 390, height: 844 }); await p.goto(`http://localhost:3000/sessions/${sessionId}`); await p.getByRole('button', { name: 'Add step', exact: true }).first().click(); await F('What should be true').selectOption('tag'); await F('Which tag').selectOption('meta'); await sleep(300); await shot('9-phone');
  check(await d.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'fits on a phone');
} catch (e) { check(false, 'the script ran to its end', e.stack); } finally { await x.ctx.close(); server.close(); }
console.log(failed ? `${failed} FAILED` : 'all passed'); process.exit(failed ? 1 : 0);
