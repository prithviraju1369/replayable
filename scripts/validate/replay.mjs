// node replay.mjs <sessionId|shop> <engines: cli,hosted,browser> [bug]
import { launchExt, runCli, runHosted, runBrowser, summary, setBug, state } from './lib.mjs';
const sid=process.argv[2]==='shop'?state().shopSession:process.argv[2]==='frames'?state().framesSession:process.argv[2]; const engines=(process.argv[3]||'cli,hosted,browser').split(','); const bug=process.argv[4]||'';
await setBug(bug); console.log(`== session ${sid.slice(0,8)} bug=${bug||'none'}`);
for(const e of engines){ const t=Date.now(); let out;
  try{ if(e==='cli'){ out=await runCli(sid); console.log(`[cli exit=${out.code}] ${summary(out)}`); }
       else if(e==='hosted'){ out=await runHosted(sid); console.log(`[hosted] ${summary(out)}`); }
       else { const x=await launchExt(); try{ out=await runBrowser(x,sid); console.log(`[browser] ${summary(out)}`); } finally { await x.ctx.close(); } }
       const healed=out.results.filter(r=>r.locator_log?.healed).map(r=>r.sequence); if(healed.length) console.log(`    healed steps: ${healed.join(',')}`);
       console.log(`    ${Math.round((Date.now()-t)/1000)}s`);
  }catch(err){ console.log(`[${e}] ERROR ${err.message.slice(0,300)}`); } }
await setBug('');
