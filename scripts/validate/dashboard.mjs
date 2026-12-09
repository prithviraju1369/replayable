import { chromium } from 'playwright';
import { state, must } from './lib.mjs';
const s=state(); const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:1360,height:900}}); const p=await ctx.newPage();
const problems=[]; let where='login';
p.on('console',m=>{ if(m.type()==='error'&&!/GSI_LOGGER|accounts\.google|favicon|Failed to load resource/.test(m.text())) problems.push(`[${where}] console: ${m.text().slice(0,160)}`); });
p.on('pageerror',e=>problems.push(`[${where}] pageerror: ${e.message.slice(0,160)}`));
p.on('response',r=>{ const u=r.url(); if(u.includes('/api/')&&r.status()>=400) problems.push(`[${where}] ${r.status()} ${r.request().method()} ${u.replace(/^.*\/api/,'/api').slice(0,100)}`); });
await p.goto('http://localhost:3000/'); await p.fill('input[type=email]',s.email); await p.fill('input[type=password]',s.password); await p.click('button[type=submit]'); await p.waitForSelector('input[type=password]',{state:'detached',timeout:15000}).catch(async()=>{ console.log('LOGIN STUCK:',(await p.locator('body').innerText()).slice(0,300)); await p.screenshot({path:process.argv[2]+'/login-stuck.png'}); process.exit(1); });
console.log('signed in →',new URL(p.url()).pathname);
const runs=await must('GET','/runs?sessionId='+s.shopSession,undefined,s.token); const run=(runs.runs||[])[0];
const pages=[['/',null],[`/projects/${s.projectId}`,null],[`/projects/${s.projectId}/sessions`,null],[`/projects/${s.projectId}/runs`,null],[`/sessions/${s.shopSession}`,['Press','Hover','Double-click','Wait for','dialog','Upload']],['/batches',null],['/datasets',null],['/environments',null],['/workers',null],['/plan',null],['/settings',null],['/support',null],['/export-import',null],...(run?[[`/runs/${run.id}/results`,['Locators']]]:[])];
for(const [path,expect] of pages){ where=path.replace(/[0-9a-f-]{36}/g,':id'); await p.goto('http://localhost:3000'+path); await p.waitForLoadState('networkidle').catch(()=>{}); await p.waitForTimeout(900);
  const text=await p.locator('body').innerText(); const blank=text.trim().length<40; const crash=/Something went wrong|Unexpected Application Error|Cannot read prop/i.test(text);
  const miss=(expect||[]).filter(e=>!new RegExp(e,'i').test(text));
  console.log(`${blank||crash||miss.length?'✗':'✓'} ${where} (${text.length} chars)${miss.length?' missing: '+miss.join(', '):''}${crash?' CRASH':''}`);
  if(/sessions\/:id|runs\/:id/.test(where)) await p.screenshot({path:`${process.argv[2]}/dash-${where.replace(/\W+/g,'_')}.png`,fullPage:true}); }
// step labels as rendered
where='session detail'; await p.goto('http://localhost:3000/sessions/'+s.shopSession); await p.waitForLoadState('networkidle').catch(()=>{}); await p.waitForTimeout(800);
const rows=await p.locator('table tbody tr').allInnerTexts().catch(()=>[]); console.log('step rows:',rows.length); for(const r of rows.filter(r=>/press|hover|double|right|dialog|upload|wait for|tick|check/i.test(r)).slice(0,12)) console.log('   '+r.replace(/\s+/g,' ').slice(0,130));
console.log('PROBLEMS',problems.length); for(const x of [...new Set(problems)].slice(0,30)) console.log('  '+x);
await b.close();
