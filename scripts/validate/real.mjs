// Record on a real public site with the extension, then replay on the CLI worker and in the browser.
import { launchExt, startRecording, stopRecording, addCheck, finishCheck, overlayReady, getSession, fmt, sleep, runCli, runBrowser, summary } from './lib.mjs';
const P=450;
const flows={
 async saucedemo(page){ await page.goto('https://www.saucedemo.com/'); return async()=>{
   await page.click('#user-name'); await page.keyboard.type('standard_user',{delay:20}); await page.click('#password'); await page.keyboard.type('secret_sauce',{delay:20}); await page.click('#login-button'); await page.waitForURL('**/inventory.html'); await overlayReady(page); await sleep(3000);
   await page.selectOption('.product_sort_container','lohi'); await sleep(P);
   await page.click('#add-to-cart-sauce-labs-onesie'); await sleep(P); await page.click('#add-to-cart-sauce-labs-bike-light'); await sleep(P);
   await page.evaluate(()=>document.querySelector('.shopping_cart_link').click()); await sleep(1200);
   await addCheck(page,'Text is on the page'); await page.click('text=Sauce Labs Onesie'); await sleep(400); await finishCheck(page);
   await page.click('#checkout'); await sleep(1200);
   await page.click('#first-name'); await page.keyboard.type('Ada',{delay:20}); await page.click('#last-name'); await page.keyboard.type('Lovelace',{delay:20}); await page.click('#postal-code'); await page.keyboard.type('560001',{delay:20});
   await page.click('#continue'); await sleep(1200); await page.click('#finish'); await sleep(1200);
   await addCheck(page,'Text is on the page'); await page.click('.complete-header'); await sleep(400); await finishCheck(page); }; },
 async internet(page){ await page.goto('https://the-internet.herokuapp.com/'); return async()=>{
   await page.click('a[href="/checkboxes"]'); await page.waitForURL('**/checkboxes'); await overlayReady(page); await sleep(3000);
   await page.click('#checkboxes input >> nth=0'); await sleep(P);
   await page.goBack(); await overlayReady(page); await sleep(3000);
   await page.click('a[href="/dropdown"]'); await page.waitForURL('**/dropdown'); await overlayReady(page); await sleep(3000); await page.selectOption('#dropdown','2'); await sleep(P);
   await page.goto('https://the-internet.herokuapp.com/javascript_alerts'); await overlayReady(page); await sleep(3000);
   await page.click('text=Click for JS Confirm'); await sleep(700); await addCheck(page,'Text is on the page'); await page.click('#result'); await sleep(400); await finishCheck(page);
   await page.goto('https://the-internet.herokuapp.com/hovers'); await overlayReady(page); await sleep(3000);
   await page.hover('.figure >> nth=1'); await sleep(600); await page.click('.figure >> nth=1 >> text=View profile'); await page.waitForURL('**/users/2'); await overlayReady(page); await sleep(3000);
   await page.goto('https://the-internet.herokuapp.com/dynamic_loading/2'); await overlayReady(page); await sleep(3000);
   await page.click('#start button'); await page.waitForSelector('#finish h4',{timeout:15000}); await sleep(600); await addCheck(page,'Text is on the page'); await page.click('#finish h4'); await sleep(400); await finishCheck(page);
   }; },
 async todomvc(page){ await page.goto('https://demo.playwright.dev/todomvc/'); return async()=>{
   await page.click('.new-todo'); await page.keyboard.type('Buy milk',{delay:25}); await page.keyboard.press('Enter'); await sleep(P); await page.keyboard.type('Walk dog',{delay:25}); await page.keyboard.press('Enter'); await sleep(P);
   await page.click('li:has-text("Buy milk") .toggle'); await sleep(P);
   await page.click('text=Completed'); await sleep(P);
   await addCheck(page,'Text is on the page'); await page.click('label:has-text("Buy milk")'); await sleep(400); await finishCheck(page);
   await page.click('text=Active'); await sleep(P);
   await page.dblclick('label:has-text("Walk dog")'); await sleep(300); await page.keyboard.type(' twice',{delay:25}); await page.keyboard.press('Enter'); await sleep(P);
   await addCheck(page,'Text is on the page'); await page.click('label:has-text("Walk dog twice")'); await sleep(400); await finishCheck(page); }; },
 async wikipedia(page){ await page.goto('https://en.wikipedia.org/wiki/Main_Page'); return async()=>{
   await page.click('input[name=search] >> visible=true'); await page.keyboard.type('Software testing',{delay:40}); await sleep(1200); await page.keyboard.press('Enter'); await page.waitForURL('**/wiki/Software_testing'); await overlayReady(page); await sleep(3000);
   await addCheck(page,'Text is on the page'); await page.click('#firstHeading'); await sleep(400); await finishCheck(page); }; },
};
const name=process.argv[2]; const engines=(process.argv[3]||'cli,browser').split(',');
const x=await launchExt(); const page=await x.ctx.newPage(); page.on('dialog',d=>d.accept());
let sid;
try{ const act=await flows[name](page); await startRecording(x,page,`real ${name} ${Date.now()}`); await act(); const r=await stopRecording(x,page); sid=r.sessionId; console.log('stop',JSON.stringify(r.stop)); console.log(fmt(await getSession(sid))); }
catch(e){ console.log('RECORD ERROR',e.message.slice(0,900)); await page.screenshot({path:`${name}-error.png`}).catch(()=>{}); }
if(sid){ for(const e of engines){ try{ let out; if(e==='cli') out=await runCli(sid); else { const y=await launchExt(); try{ out=await runBrowser(y,sid); } finally { await y.ctx.close(); } } console.log(`[${e}] ${summary(out)}`); const healed=out.results.filter(r=>r.locator_log?.healed).map(r=>r.sequence); if(healed.length)console.log('    healed steps: '+healed.join(',')); }catch(err){ console.log(`[${e}] ERROR ${err.message.slice(0,200)}`);} } }
await x.ctx.close();
