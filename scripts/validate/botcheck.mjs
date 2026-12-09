// Run the real engine (one navigate + a wait) against bot-protected public sites and report
// what it saw: passed, blocked-and-recognised, or blocked-but-not-recognised.
import fs from 'fs'; import path from 'path';
const out=process.argv[2]||'bot-out'; process.env.SCREENSHOTS_DIR=path.join(out,'shots');
const { executeJob } = await import(new URL('../../runner/src/engine/testExecutor.js',import.meta.url).href);
const sites=[['Akamai','https://www.nike.com/'],['Akamai','https://www.adidas.com/us'],['Akamai','https://www.lowes.com/'],['Cloudflare','https://nowsecure.nl/'],['Cloudflare','https://www.g2.com/'],['PerimeterX','https://www.zillow.com/'],['PerimeterX','https://www.walmart.com/'],['DataDome','https://www.leboncoin.fr/'],['DataDome','https://www.tripadvisor.com/'],['Imperva','https://www.whoscored.com/'],['Kasada','https://www.canadagoose.com/'],['none (control)','https://en.wikipedia.org/wiki/Main_Page']];
const only=process.argv[3]; const rows=[];
for(const [vendor,url] of sites){ if(only&&!url.includes(only))continue; const results=[]; const runId='bot-'+new URL(url).hostname.replace(/\W+/g,'_');
  const actions=[{id:'1',sequence:1,action_type:'navigate',url},{id:'2',sequence:2,action_type:'wait',url,value:'5000'},{id:'3',sequence:3,action_type:'assert-url-contains',url,value:new URL(url).hostname.replace(/^www\./,'')}];
  try{ await executeJob({runId,actions,figmaConfig:null,basicAuth:null,variables:{}},{reporter:{async stepResult(_,r){results.push(r);},async runStatus(){}}}); }catch(e){ results.push({sequence:0,status:'failed',errorMessage:'engine: '+e.message}); }
  const nav=results.find(r=>r.sequence===1)||{}; const blocked=results.map(r=>r.visualComparison?.blocked).find(Boolean);
  rows.push({vendor,url,nav:nav.status,blocked:blocked?`${blocked.vendor}${blocked.reference?' ref '+blocked.reference:''}`:null,error:(nav.errorMessage||'').split('\n')[0].slice(0,110),shot:results.map(r=>r.screenshotPath).filter(Boolean).pop()||null});
  console.log(JSON.stringify(rows[rows.length-1])); }
fs.writeFileSync(path.join(out,'rows.json'),JSON.stringify(rows,null,1));
