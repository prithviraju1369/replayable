// Records, with the built extension, a flow that goes through a same-origin iframe, a
// cross-origin iframe and a tab the page opens, and checks what was stored.
//   node fixture-frames.mjs &     then     node record-frames.mjs
// Replay it with: node replay.mjs frames hosted,browser [noframe|nopopup]
import { launchExt, startRecording, stopRecording, addCheck, finishCheck, overlayReady, getSession, fmt, sleep, state, saveState, must } from './lib.mjs';
const TOP = `http://localhost:${process.env.FRAMES_PORT || 8942}`;
await fetch(TOP + '/__bug?set=');
const x = await launchExt(); const page = await x.ctx.newPage();
await page.goto(TOP + '/');
await startRecording(x, page, 'Frames and tabs ' + Date.now());
const P = 400;
const fails = []; const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails.push(what); };

// On the page itself.
await page.click('#go'); await sleep(P);

// Same-origin frame: type, click, and a text check picked inside the frame.
const profile = page.frameLocator('#profile-frame');
await profile.locator('#nick').click(); await page.keyboard.type('Ada', { delay: 30 });
await profile.locator('#go').click(); await sleep(P);
await addCheck(page, 'Text is on the page'); await profile.locator('#greeting').click(); await sleep(600); await finishCheck(page);

// Cross-origin frame: type, tick, click, and an element check picked inside the frame.
const payment = page.frameLocator('#pay-frame');
await payment.locator('#card').click(); await page.keyboard.type('4242424242424242', { delay: 15 });
await payment.locator('#save').click(); await sleep(P);
await payment.locator('#pay').click(); await sleep(P);
await addCheck(page, 'Element is visible'); await payment.locator('#receipt').click(); await sleep(600); await finishCheck(page);

// A link that opens a new tab: the recording continues there.
const [help] = await Promise.all([x.ctx.waitForEvent('page'), page.click('#open-help')]);
await help.waitForLoadState('load');
await overlayReady(help); await sleep(1500);
check(await page.locator('#qa-capture-overlay').count() === 0, 'the toolbar left the first tab when the recording moved to the new one');
await help.click('#ack'); await sleep(P);
await addCheck(help, 'Text is on the page'); await help.click('#ackOut'); await sleep(600); await finishCheck(help);

// Back to the first tab: the recording follows.
await page.bringToFront(); await overlayReady(page); await sleep(1500);
check(await help.locator('#qa-capture-overlay').count() === 0, 'the toolbar left the new tab when the person went back');
await page.click('#finish'); await sleep(P);
await addCheck(page, 'Text is on the page'); await page.click('#finishOut'); await sleep(600); await finishCheck(page);

const r = await stopRecording(x, page); console.log('stop', JSON.stringify(r.stop));
const acts = await getSession(r.sessionId); console.log(fmt(acts));
const s = state(); s.framesSession = r.sessionId; saveState(s);
const detail = await must('GET', `/sessions/${r.sessionId}`, undefined, s.token);
const session = detail.session || detail;

const inFrame = (a, name) => Array.isArray(a.frame_chain) && a.frame_chain.length === 1 && (a.frame_chain[0].selectors || []).some(sel => sel.includes(name));
const find = (type, pred) => acts.find(a => a.action_type === type && pred(a));
check(JSON.stringify(session.viewport) === JSON.stringify({ width: 1280, height: 900 }), `the test keeps the window size it was recorded at (${JSON.stringify(session.viewport)})`);
check(!!find('click', a => a.locator_value_1 && !a.frame_chain && /go/.test(a.locator_value_1)), 'the click on the page has no frame');
check(!!find('fill', a => inFrame(a, 'profile-frame') && a.value === 'Ada'), 'typing in the same-origin frame is a fill that says which frame');
check(!!find('click', a => inFrame(a, 'profile-frame')), 'the click in the same-origin frame says which frame');
check(!!find('assert-text-visible', a => inFrame(a, 'profile-frame') && /Hello Ada/.test(a.value || '')), 'a text check picked in the same-origin frame');
// A card number is a secret: the step keeps a placeholder, the platform the value.
check(!!find('fill', a => inFrame(a, 'pay-frame') && /^\{\{\w+\}\}$/.test(a.value || '')), 'typing a card number in the cross-origin frame is a fill with a placeholder that says which frame');
check(!!find('check', a => inFrame(a, 'pay-frame')), 'ticking a box in the cross-origin frame');
check(!!find('click', a => inFrame(a, 'pay-frame')), 'the click in the cross-origin frame says which frame');
check(!!find('assert-element-visible', a => inFrame(a, 'pay-frame')), 'an element check picked in the cross-origin frame');
const payHop = acts.find(a => inFrame(a, 'pay-frame'))?.frame_chain?.[0];
check(/^http:\/\/localhost:\d+\/pay/.test(payHop?.url || ''), `the cross-origin frame's address is kept (${payHop?.url})`);
check(acts.filter(a => a.frame_chain).every(a => a.url && a.url.startsWith(TOP)), 'a step in a frame keeps the address of the page it is on');
const switches = acts.filter(a => a.action_type === 'switch-tab').map(a => JSON.parse(a.value));
check(switches.length === 2 && switches[0].tab_ordinal === 1 && switches[1].tab_ordinal === 0, `two switch-tab steps, to the new tab and back (${JSON.stringify(switches)})`);
const seq = (pred) => acts.find(pred)?.sequence ?? -1;
const sw1 = acts.filter(a => a.action_type === 'switch-tab')[0]?.sequence ?? -1, sw2 = acts.filter(a => a.action_type === 'switch-tab')[1]?.sequence ?? -1;
check(seq(a => a.action_type === 'click' && /open-help/.test(a.locator_value_1 || '')) < sw1, 'the click that opens the tab comes before the switch');
check(sw1 < seq(a => a.action_type === 'click' && /ack/.test(a.locator_value_1 || '')) && seq(a => a.action_type === 'click' && /ack/.test(a.locator_value_1 || '')) < sw2, 'the steps in the new tab sit between the two switches');
check(sw2 < seq(a => a.action_type === 'click' && /finish/.test(a.locator_value_1 || '')), 'the steps after coming back follow the second switch');
console.log('SESSION', r.sessionId);
await x.ctx.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall recording checks passed');
process.exit(fails.length ? 1 : 0);
