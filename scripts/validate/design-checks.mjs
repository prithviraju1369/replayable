#!/usr/bin/env node
// Design checks end to end, with the real recorder on the practice shop's Products page and
// a stand-in for Figma (scripts/validate/figma-standin.mjs; the server and the engine are
// started with FIGMA_API_URL pointing at it):
//   - the project has a Figma token and nothing else;
//   - "+ Add check → Matches the Figma design": a link is pasted, designs are ticked, and
//     for each one the parts of the page it shows are clicked (one design, six buttons);
//   - a second link, from another file, in the same recording;
//   - the window is made phone-size: that is a step, and the phone design's link follows;
//   - the test is run on the engine and in this browser; the report of each design is read;
//   - what the test compares is changed on the test, and the next run compares that.
//   node scripts/validate/design-checks.mjs [hosted,browser]
// Needs: npm run dev (FIGMA_API_URL=http://127.0.0.1:4410), the stand-in, the practice shop
// on :4400 (npm run dev starts it), the extension built for localhost:5001.
import fs from 'node:fs';
import { launchExt, startRecording, stopRecording, getSession, runHosted, runBrowser, must, call, state, sleep } from './lib.mjs';
import { TOKEN, SHOP_FILE, DRIFT_FILE, PORT as FIGMA_PORT } from './figma-standin.mjs';

const SHOP = process.env.QA_SHOP_URL || 'http://localhost:4400/demo';
const SHOTS = process.env.QA_SHOTS || '';
const modes = (process.argv[2] || 'hosted,browser').split(',');
const s = state();
const problems = [];
const check = (ok, what) => { console.log(`${ok ? '  ok ' : '  NOT'} ${what}`); if (!ok) problems.push(what); };
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };
const figmaReads = async () => (await (await fetch(`http://127.0.0.1:${FIGMA_PORT}/_requests`)).json());
const link = (file, node) => `https://www.figma.com/design/${file}/Practice-shop${node ? `?node-id=${node.replace(':', '-')}` : ''}`;

// A project with a token, saved by a member signed in as a person.
const project = (await must('POST', '/projects', { name: `Design checks ${Date.now().toString(36)}` }, s.token)).project;
check((await call('PUT', `/projects/${project.id}/figma`, { token: 'figd_not_the_token_0000' }, s.token)).code === 'FIGMA_TOKEN_REFUSED', 'a token Figma does not know is refused');
const saved = await must('PUT', `/projects/${project.id}/figma`, { token: TOKEN }, s.token);
check(saved.project.figma.configured === true && saved.project.figma.fileKey === null, 'the project holds a token and no file');

const x = await launchExt();
const page = await x.ctx.newPage();
await page.setViewportSize({ width: 1440, height: 900 });
await page.goto(`${SHOP}/login`);
await startRecording(x, page, 'Products match the design', project.id);
await page.fill('#username', 'standard_user');
await page.fill('#password', 'practice-shop');
await page.click('#login-button');
await page.waitForSelector('[data-testid="product"]', { timeout: 15000 });
await page.waitForSelector('#qa-capture-overlay', { state: 'attached' });
await sleep(1500);
// As a person does first: the cookie question is answered (it is a step of the test).
await page.locator('.cookie-banner button', { hasText: 'Accept all cookies' }).click();
await sleep(800);

const overlay = '#qa-capture-overlay';
async function openPanel() {
  await page.locator(`${overlay} button`, { hasText: '+ Add check' }).click();
  await page.locator(`${overlay} [role=menuitem]`, { hasText: 'Matches the Figma design' }).click();
  await page.waitForSelector(`${overlay} [data-qa-design-link]`, { timeout: 8000 });
}
async function paste(url) {
  await page.fill(`${overlay} [data-qa-design-link]`, url);
  await page.locator(`${overlay} button`, { hasText: 'Show designs' }).click();
  await page.waitForSelector(`${overlay} [data-qa-design-row]`, { timeout: 10000 });
}
const openRow = async (name) => { await page.locator(`${overlay} button[aria-label="Show what is inside ${name}"]`).first().click(); await sleep(350); };
const tick = async (id) => { await page.locator(`${overlay} [data-qa-design-row="${id}"] input[type=checkbox]`).click(); };
const roundText = async () => (await page.locator('[data-qa-design-round]').innerText()).replace(/\s+/g, ' ');
// A click on a part of the page, as a person makes it: where the element is, with the mouse.
async function pick(locator) {
  const n = await locator.count();
  for (let i = 0; i < n; i++) {
    const el = locator.nth(i);
    // Brought to the middle of the window first, as a person scrolls to what they want to
    // click: the recorder's bar rests at the bottom and may lie on a part there.
    await el.evaluate(e => e.scrollIntoView({ block: 'center' }));
    await sleep(150);
    try { await el.click({ timeout: 4000 }); }
    catch (err) { problems.push(`a part could not be clicked (${String(err.message).split('\n')[0].slice(0, 120)})`); console.log('  NOT clickable:', String(err.message).split('\n').filter(l => /intercepts|outside|not visible|not stable/.test(l)).slice(0, 2).join(' | ').replace(/\u001b\[\d+m/g, '').slice(0, 400)); await shot(page, `not-clickable-${i}`); }
  }
  return n;
}
const next = async () => { await page.locator('[data-qa-design-next]').click(); await sleep(500); };

// ── Round one: two designs of the shop's file, the link of the 1440 frame ─────────────────
console.log('\nDesktop, the design as it is');
await openPanel();
await shot(page, '01-panel-empty');
await paste(link(SHOP_FILE, '3:2'));
await openRow('Page content'); await openRow('Title row');
await tick('3:27'); await tick('3:50');
await shot(page, '02-panel-ticked');
check(/Check the 2 ticked/.test(await page.locator('[data-qa-design-start]').innerText()), 'the button counts what is ticked');
await page.locator('[data-qa-design-start]').click();
await page.waitForSelector('[data-qa-design-round]');
check(/Design 1 of 2/.test(await roundText()) && /Heading · Products/.test(await roundText()), `the round names the design in hand: ${await roundText()}`);
check(await page.locator('[data-qa-design-next]').isDisabled(), 'nothing can be saved before a part is clicked');
await pick(page.locator('main h1'));
await shot(page, '03-round-one-part');
await next();
check(/Design 2 of 2/.test(await roundText()), 'the next design is in hand');
await pick(page.locator('#result-count'));
await next();
check(await page.locator('[data-qa-design-round]').count() === 0, 'the round ends after the last design');

// ── Round two: another file (three values changed), one design for many parts ─────────────
console.log('Desktop, a second link: a file where three values differ');
await openPanel();
await paste(link(DRIFT_FILE, '3:52'));           // the link of one card
check(!(await page.locator(`${overlay} [data-qa-design-row="3:52"] input`).isChecked()), 'nothing is ticked for the person, also at a link to one frame');
await tick('3:62'); await tick('3:63');
await page.locator('[data-qa-design-start]').click();
await page.waitForSelector('[data-qa-design-round]');
const prices = await pick(page.locator('[data-testid="product"] .price'));
check(new RegExp(`${prices} parts chosen`).test(await roundText()), `${prices} prices are chosen for one design: ${await roundText()}`);
await pick(page.locator('[data-testid="product"] .price').first());   // clicked again: taken out
check(new RegExp(`${prices - 1} parts chosen`).test(await roundText()), 'a part clicked again is taken out');
await pick(page.locator('[data-testid="product"] .price').first());
await shot(page, '04-round-many-parts');
await next();
const buttons = await pick(page.locator('[data-testid="product"] button:not([disabled])'));
await next();
const basket = await page.evaluate(() => document.querySelector('[data-testid="basket-count"], .basket-count')?.textContent || '');
check(!/[1-9]/.test(basket), 'the clicks that chose parts were not the shop\'s (nothing went into the basket)');

// ── The window becomes a phone's: a step. Then the phone design. ──────────────────────────
console.log('Phone size, the 390 design');
await page.setViewportSize({ width: 390, height: 844 });
await sleep(2200);
await shot(page, '05-phone-toolbar');
await openPanel();
await shot(page, '06-phone-panel');
await paste(link(SHOP_FILE, '1:2'));
await openRow('Header'); await openRow('Header bar');
await tick('1:10');
await openRow('Page content'); await openRow('Product grid');
await tick('1:39');
await shot(page, '07-phone-ticked');
await page.locator('[data-qa-design-start]').click();
await page.waitForSelector('[data-qa-design-round]');
await shot(page, '08-phone-round');
await pick(page.locator('.menu-toggle'));
await next();
// A click takes the innermost thing, the card's picture; the card is two parts around it.
await pick(page.locator('[data-testid="product"] .thumb img').first());
check(await page.locator('[data-qa-design-wider]').count() === 1, 'the bar offers the part around what was clicked');
await page.locator('[data-qa-design-wider]').click(); await sleep(200);
await page.locator('[data-qa-design-wider]').click(); await sleep(200);
await shot(page, '08b-phone-card-taken');
await next();
// The Checks tab says how each design compares with the page now.
await openPanel();
await page.locator(`${overlay} [role=tab]`, { hasText: /Checks/ }).click();
await sleep(1500);
const nowLines = await page.locator(`${overlay} [data-qa-design-now]`).allInnerTexts();
console.log('  now, in the recorder:', nowLines.join(' | '));
await shot(page, '09-phone-checks-tab');
await page.locator(`${overlay} button[aria-label="Close design checks"]`).click();

const { sessionId } = await stopRecording(x, page);
const steps = await getSession(sessionId);
console.log('\nThe recorded test');
for (const a of steps) {
  const d = a.visual_check_data;
  console.log(`  ${String(a.sequence).padStart(2)} ${a.action_type.padEnd(13)} ${a.action_type === 'visual-check' ? `${d.figmaNodeName} (${d.figmaFileKey === DRIFT_FILE ? 'drift file' : 'shop file'}, ${d.figmaNodeId}) → ${d.parts.length} part${d.parts.length === 1 ? '' : 's'}: ${d.parts.map(p => p.elementLabel).slice(0, 2).join('; ')}${d.parts.length > 2 ? '; …' : ''}` : a.action_type === 'browser' ? a.value : (a.locator_value_1 || a.url || '').slice(0, 60)}`);
}
const designs = steps.filter(a => a.action_type === 'visual-check');
const sizes = steps.filter(a => a.action_type === 'browser');
check(designs.length === 6, `six design checks were saved (${designs.length})`);
check(designs.every(d => !('compareThings' in d.visual_check_data) && !('compareGroups' in d.visual_check_data) && !JSON.stringify(d).includes(TOKEN)), 'no step holds what to compare, and none a token');
check(designs[3]?.visual_check_data.parts.length === buttons && buttons >= 5, `one design holds every button (${designs[3]?.visual_check_data.parts.length})`);
check(/Canvas backpack/.test(designs[5]?.visual_check_data.parts[0]?.elementLabel || '') || /product/.test(designs[5]?.visual_check_data.parts[0]?.elementSelector || ''), `the card itself was taken, not its picture (${designs[5]?.visual_check_data.parts[0]?.elementLabel}; ${designs[5]?.visual_check_data.parts[0]?.elementSelector})`);
check(sizes.length === 1 && JSON.parse(sizes[0].value).width === 390, `the size change is one step: ${sizes.map(z => z.value).join(' ')}`);
check(sizes[0] && sizes[0].sequence > designs[3].sequence && sizes[0].sequence < designs[4].sequence, 'it sits between the desktop designs and the phone designs');
check(!steps.some(a => a.action_type === 'click' && a.sequence > designs[0].sequence), 'no click that chose a part became a step');

const report = (out, label) => {
  console.log(`\n${label}: ${out.run.status}`);
  const rows = out.results.filter(r => (r.action_type || r.action_snapshot?.action_type) === 'visual-check' || (r.action_snapshot?.action_type) === 'browser');
  for (const r of rows) {
    const v = r.visual_comparison || {};
    if (v.kind !== 'design') { console.log(`  step ${r.sequence} ${r.status}: ${r.error_message || ''} ${JSON.stringify(v).slice(0, 140)}`); continue; }
    console.log(`  step ${r.sequence} ${r.status.padEnd(7)} ${v.design?.nodeName}: ${v.verdict}, ${v.differences} difference${v.differences === 1 ? '' : 's'} in ${v.partsCompared} part${v.partsCompared === 1 ? '' : 's'} (${v.choice}, ${v.things?.length} things)`);
    for (const p of v.parts || []) for (const row of (p.rows || []).filter(q => !q.match)) console.log(`      ${p.label || p.key}: ${row.property} is ${row.actual} on the page, ${row.expected} in Figma`);
    if (r.error_message) console.log(`      says: ${String(r.error_message).slice(0, 220)}`);
  }
  return rows.filter(r => r.visual_comparison?.kind === 'design');
};

if (modes.includes('hosted')) {
  await fetch(`http://127.0.0.1:${FIGMA_PORT}/_reset`);
  const out = await runHosted(sessionId);
  const d = report(out, 'On the engine');
  const reads = (await figmaReads()).filter(r => /\/nodes/.test(r.path));
  check(reads.length === 2, `Figma was read once per file for the whole run (${reads.length} reads for 6 designs in 2 files)`);
  check(out.run.status === 'completed', `a difference from the design does not fail the test (run ${out.run.status})`);
  check(d.length === 6 && d.every(r => r.visual_comparison.choice === 'default'), 'every design was compared with the standard set');
  check(d[2]?.status === 'warned' && d[2].visual_comparison.differences >= prices, `the price design reports its changed size on every price (${d[2]?.visual_comparison.differences})`);
  check(d[3]?.status === 'warned' && d[3].visual_comparison.parts.length === buttons, 'the button design reports each button');
  check(!JSON.stringify(out).includes(TOKEN), 'no answer about the run holds the token');

  // What the test compares, changed on the test: only the size of the text and the corners.
  await must('PATCH', `/sessions/${sessionId}`, { design_compare: ['fontSize', 'borderRadius'] }, s.token);
  const d2 = report(await runHosted(sessionId), 'On the engine, the test compares only font size and corners');
  check(d2.every(r => r.visual_comparison.choice === 'test' && r.visual_comparison.things.join() === 'fontSize,borderRadius'), 'every design used the test\'s choice');
  check(d2[3]?.visual_comparison.verdict === 'same', `the button's colour is no longer compared, so it is the same (${d2[3]?.visual_comparison.verdict})`);
  await must('PATCH', `/sessions/${sessionId}`, { design_compare: null }, s.token);
}
if (modes.includes('browser')) {
  // The test types a password: a run in the person's own browser is for the person who
  // recorded it, owners and admins, so the recorder is signed in as the owner for it.
  await x.sw.evaluate(async (token) => { await chrome.storage.local.set({ backendApiKey: token }); }, s.token);
  await fetch(`http://127.0.0.1:${FIGMA_PORT}/_reset`);
  const out = await runBrowser(x, sessionId);
  const d = report(out, 'In this browser');
  const size = out.results.find(r => (r.action_snapshot?.action_type || r.action_type) === 'browser');
  console.log(`  the window size step: ${size?.status} ${size?.error_message || ''} ${JSON.stringify(size?.visual_comparison || size?.details || '').slice(0, 200)}`);
  const reads = (await figmaReads()).filter(r => /\/nodes/.test(r.path));
  check(d.length === 6, `every design was reported (${d.length})`);
  // A Chrome window cannot be made narrower than 500: the size step says so (a warning), and a
  // design whose part only a phone-wide page shows (the Menu button) is then "not compared",
  // with the window as the reason: not a failed step, which read as a broken site.
  check(size?.status === 'warned' && /could not be made 390/.test(size?.error_message || ''), `the size step says the window could not be made that narrow (${size?.status})`);
  const got = d.map(r => `${r.status}:${r.visual_comparison.differences}`);
  check(got.slice(0, 4).join() === 'passed:0,passed:0,warned:6,warned:5' && got[5] === 'passed:0', `the same verdicts as on the engine where the page is the same (${got.join()})`);
  check(d[4].status === 'warned' && d[4].visual_comparison.verdict === 'not-compared' && /^The window could not be made 390 × 844 in your own browser.*was not found on the page.*not compared/.test(d[4].error_message || ''), `what only a phone-wide page shows is "not compared", and says the window is why (${d[4].status}: ${String(d[4].error_message).slice(0, 120)})`);
  // (The cookie question is not asked a second time in the same browser profile, so that one click of
  // the recording finds nothing here: the only step allowed to fail.)
  const failedSteps = out.results.filter(r => r.status === 'failed').map(r => r.sequence);
  check(failedSteps.every(n => n < d[0].sequence), `no design check and no window step failed in this browser (failed: ${failedSteps.join() || 'none'})`);
  check(reads.length <= 2, `Figma was read once per file (${reads.length})`);
}
console.log(`\ntest: http://localhost:3000/sessions/${sessionId}   project ${project.id}`);
fs.writeFileSync(new URL('./design-checks.last.json', import.meta.url), JSON.stringify({ sessionId, projectId: project.id }));
await x.ctx.close();
console.log(problems.length ? `\n${problems.length} PROBLEM(S):\n - ${problems.join('\n - ')}` : '\nAll as expected.');
process.exit(problems.length ? 1 : 0);
