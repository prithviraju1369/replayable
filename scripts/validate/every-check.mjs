// What the reviewers left untested: each check recorded with the real recorder, replayed true (must pass) and false (must fail).
import http from 'node:http';
const { launchExt, startRecording, stopRecording, runHosted, getSession, sleep } = await import('./lib.mjs');
let f={}, failed=0; const PORT=8985; const O='#qa-capture-overlay';
const server=http.createServer((q,r)=>{const u=new URL(q.url,'http://x');
 if(u.pathname==='/api/items'){r.writeHead(200,{'content-type':'application/json'});return r.end(JSON.stringify({items:f.unsorted?[3,1,2]:[1,2,3],state:'ok'}));}
 if(u.pathname==='/api/save'){r.writeHead(200,{'content-type':'application/json'});return r.end('{"ok":true}');}
 if(u.pathname==='/api/pay'){r.writeHead(200);return r.end('{}');}
 r.writeHead(200,{'content-type':'text/html; charset=utf-8'}); r.end(`<!doctype html><html lang=en><head><title>${f.title?'Other':'Shop'}</title><style>body{font:16px Arial;padding:80px 30px}td{padding:4px 14px}#a,#b{width:120px;height:40px;background:#ddd}#b{margin-top:${f.gap?44:20}px}</style></head><body><h1>${f.says?'Goodbye':'Welcome'}</h1>${f.err?'<p>Something went wrong</p>':''}
 <p><label><input type=checkbox id=on ${f.box?'':'checked'}> News</label> <label><input type=checkbox id=off ${f.box?'checked':''}> Offers</label></p>
 <p><label for=size>Size</label> <select id=size><option ${f.size?'':'selected'}>Medium</option><option ${f.size?'selected':''}>Large</option></select></p>
 <p>Was <s id=old>₹1,999</s> <b id=now>${f.price?'₹1.5':'₹1,299.50'}</b> <span id=pct>35% off</span></p>
 <p><a id=lnk href=/about>${f.link?'Contact':'About us'}</a></p>
 <table><thead><tr><th>Name<th>City</tr></thead><tbody>${(f.rows?['Zed|Pune','Amy|Delhi','Cal|Goa']:['Amy|Delhi','Bob|Pune','Cal|Goa']).map(x=>'<tr><td>'+x.split('|').join('</td><td>')+'</td></tr>').join('')}</tbody></table>
 <ul id=list>${['5','8','13',...(f.more?['2']:[])].map(v=>`<li class=v>${v}</li>`).join('')}</ul>
 <div id=a>First</div><div id=b>Second</div>
 <button id=load onclick="fetch('/api/items')">Load</button> <button id=save onclick="fetch('/api/save',{method:'POST'});${f.double?"fetch('/api/save',{method:'POST'});":''}">Save</button> <button id=go onclick="${f.pay?"fetch('/api/pay',{method:'POST'})":''}">Go on</button> <button id=dis ${f.dis?'disabled':''}>Buy</button></body></html>`);}).listen(PORT);
const x=await launchExt(), rows=[]; const p=await x.ctx.newPage(); await p.setViewportSize({width:1280,height:900});p.setDefaultTimeout(9000);
const card=()=>p.locator(O+' [role=dialog]'); const menu=async l=>{await p.locator(O+' button',{hasText:'+ Add check'}).click();await sleep(250);await p.locator(O+' [role=menuitem]',{hasText:l}).click();await sleep(450);};
const tick=async t=>{const l=card().locator('label').filter({hasText:t}).first();await l.locator('input').check();await sleep(150);}; const press=async t=>{await card().locator('button').filter({hasText:t}).last().click();await sleep(700);};
const thing=sels=>async()=>{await menu('Something on the page');for(const s of [].concat(sels)){await p.locator(s).click();await sleep(450);}};
const one=(sel,line,bad)=>({n:`${sel}: ${line}`,bad,do:async()=>{await thing(sel)();console.log('   card:',(await card().innerText()).replace(/\n/g,' | ').slice(0,330));await tick(line);await press(/^Add check$/);}});
const pageLine=(n,bad,fn)=>({n,bad,do:async()=>{await menu('The whole page');await fn(card());await press(/^Add check$/);}});
const net=(n,bad,btn,fn,row=0)=>({n,bad,do:async()=>{await p.locator(btn).click();await sleep(700);await menu('What the page sent or received');await p.locator(O+' [role=checkbox]').nth(row).click();await p.locator(O+' button',{hasText:'Check this'}).click();await sleep(400);await fn(p.locator(O));await p.locator(O+' button',{hasText:/^Add check$/}).last().click();await sleep(800);const c=p.locator(O+' button[title=Close]');if(await c.count())await c.first().click();}});
const T=[
 one('#on','It is ticked',{box:1}),one('#off','It is not ticked',{box:1}),one('#size','is chosen in it',{size:1}),one('#now','It reads like',{price:1}),one('#old','It reads like',null),one('#lnk','It says',{link:1}),one('#dis','It can be clicked',{dis:1}),
 {n:'table column sorted A to Z',bad:{rows:1},do:async()=>{await thing(['tbody tr:nth-child(1) td:nth-child(1)','tbody tr:nth-child(2) td:nth-child(1)'])();console.log('   card:',(await card().innerText()).replace(/\n/g,' | ').slice(0,420));await tick('sorted A to Z');await press(/^Add check$/);}},
 {n:'all like: there are 3',bad:{more:1},do:async()=>{await thing(['#list li:nth-child(1)','#list li:nth-child(2)'])();await tick('There are 3');await press(/^Add check$/);}},
 {n:'only these 2: sorted/shape stays true when one is added',good:{more:1},bad:null,do:async()=>{await thing(['#list li:nth-child(1)','#list li:nth-child(2)'])();await card().locator('[role=option]',{hasText:'Only the 2'}).click();await sleep(300);await tick('No two are the same');await press(/^Add check$/);}},
 pageLine('its title is',{title:1},async c=>{await c.locator('select').first().selectOption('title');}),pageLine('its address contains',null,async c=>{await c.locator('input[type=checkbox]').first().check();}),
 pageLine('the page says',{says:1},async c=>{await c.getByLabel('The text').fill('Welcome');}),pageLine('the page does not say',{err:1},async c=>{await c.getByLabel('Says it, or does not say it').selectOption('not');await c.getByLabel('The text').fill('Something went wrong');}),
 net('list in the answer is sorted',{unsorted:1},'#load',async o=>{await o.getByText('Something else…').click();await sleep(200);await o.locator('select[title="What to look at"]').last().selectOption({label:'A value in the answer'});await o.locator('input[placeholder^="Where in the data"]').last().pressSequentially('$.items',{delay:20});await o.locator('select[title="How to compare"]').last().selectOption({label:'is sorted low to high (A to Z)'});}),
 net('how many times: exactly 1',{double:1},'#save',async o=>{await o.locator('label',{hasText:'How many times it happens'}).locator('input[type=checkbox]').check();}),
 {n:'must never be sent (from the icon)',bad:{pay:1},do:async()=>{await p.locator('#go').click();await sleep(400);await menu('What the page sent or received');await p.locator(O+' button[title^="Say that something must never"]').click();await p.locator(O+' input[placeholder^="*/api"]').fill('*/api/pay*');await p.locator(O+' button',{hasText:/^Add check$/}).last().click();await sleep(700);await p.locator(O+' button[title=Close]').first().click();}},
 {n:'spacing',bad:{gap:1},do:async()=>{await menu('Spacing or padding');await p.locator('#a').click();await sleep(400);await p.locator('#b').click();await sleep(900);console.log('   spacing says:',(await p.locator(O).innerText()).replace(/\n/g,' | ').slice(0,260));const d=p.locator(O+' button',{hasText:/^(Done|Add check|Save)$/});if(await d.count())await d.last().click();await sleep(500);}},
];
const only=process.argv[2]; for(const t of T){ if(only&&!t.n.includes(only))continue; f={}; let sid; try{await p.goto(`http://localhost:${PORT}/`);await startRecording(x,p,'GAP '+t.n);await t.do();}catch(e){console.log('RECORD FAILED',t.n,e.message.split('\n')[0]);await p.screenshot({path:new URL('./gap-'+t.n.replace(/\W+/g,'_')+'.png',import.meta.url).pathname});}
 sid=(await stopRecording(x,p)).sessionId; const a=await getSession(sid); const go=async st=>{f=st;const o=await runHosted(sid);const b=(o.results||[]).find(r=>r.status==='failed');return{ok:o.run?.status==='completed',n:(o.results||[]).length,msg:b?.error_message||b?.visual_comparison&&'(check failed)'||''};};
 const checks=a.filter(z=>/assert|check/.test(z.action_type)).length; const g=await go({}); const g2=t.good?await go(t.good):null; const b=t.bad?await go(t.bad):null;
 const good=checks>0&&g.ok&&(!g2||g2.ok)&&(!b||!b.ok); if(!good)failed++;console.log(good?'PASS':'FAIL',t.n,`| checks ${checks} | true: ${g.ok?'passes':'FAILS '+g.msg.slice(0,120)}`,g2?`| still true: ${g2.ok}`:'',b?`| false: ${b.ok?'PASSES (WRONG)':'fails: '+b.msg.split('\n').join(' ').slice(0,170)}`:'');}
await x.ctx.close();server.close();process.exit(failed ? 1 : 0);
