import { call, must, state, saveState, sleep, runHosted, waitRun, summary, cli, API, setBug } from './lib.mjs';
const s=state(); const ok=[], bad=[]; const check=(name,cond,info='')=>{(cond?ok:bad).push(name+(cond?'':' :: '+String(info).slice(0,260)));}; const stamp=Date.now().toString(36);
await setBug('');
// template session with variables
const sid=(await must('POST','/sessions',{projectId:s.projectId,title:'Login with variables '+stamp},s.token)).session.id; let t=Date.now()-50000,i=0;
const a=(actionType,loc,value=null,extra={})=>({sequence:++i,actionType,url:'http://localhost:8940/login',locatorType:loc.length?'css':null,locatorValues:loc,inputType:null,value,capturedAt:(t+=1000),arrivalIndex:i,clientId:crypto.randomUUID(),...extra});
await must('PUT',`/sessions/${sid}/actions`,{actions:[a('navigate',[]),a('fill',['#email'],'{{USERNAME}}',{inputType:'email'}),a('fill',['#password'],'{{PASSWORD}}',{inputType:'password'}),a('click',['#signin']),a('wait-for-url',[],'/app',{url:'http://localhost:8940/app'}),a('assert-text-visible',[],'My shop')]},s.token);
await must('PUT',`/sessions/${sid}/complete`,{},s.token); await must('PATCH',`/sessions/${sid}`,{tags:['smoke-'+stamp]},s.token);
// environment with a secret (the fixture shop signs in with this one password only)
const env=await must('POST','/environments',{name:'staging-'+stamp},s.token); const envId=(env.environment||env).id;
await must('PUT',`/environments/${envId}/variables/USERNAME`,{value:'qa@example.test'},s.token); await must('PUT',`/environments/${envId}/variables/PASSWORD`,{value:'s3cret!'},s.token);
const vars=await must('GET',`/environments/${envId}/variables`,undefined,s.token); const raw=JSON.stringify(vars._raw); check('secret value is never returned by the API', !raw.includes('s3cret!'), raw);
// run with env → pass
let out=await runHosted(sid,{environmentId:envId}); check('run with environment variables passes ('+summary(out).split('\n')[0]+')', out.run.status==='completed'&&out.results.length===6, summary(out));
const rr=JSON.stringify(out.results); check('results do not contain the resolved secret', !rr.includes('s3cret!')); check('results keep a snapshot of what ran', out.results.every(r=>r.action_snapshot?.action_type||r.action_type));
// run without env → refused before it starts, naming every variable nothing defines (a run is no longer sent out to fail at the fill)
{ const r=await call('POST',`/sessions/${sid}/run`,{execution:'hosted'},s.token); check('run without variables is refused, naming the variables and their steps', r.status===422&&r.code==='VARIABLES_UNRESOLVED'&&JSON.stringify(r.variables)===JSON.stringify([{name:'USERNAME',steps:[2]},{name:'PASSWORD',steps:[3]}]), JSON.stringify(r._raw).slice(0,240)); }
// history survives deleting a step
const before=await waitRun((await must('POST',`/sessions/${sid}/run`,{execution:'hosted',environmentId:envId},s.token)).run.id); const acts=(await must('GET',`/sessions/${sid}`,undefined,s.token)); const list=acts.actions||acts.session.actions; const last=list[list.length-1];
await must('DELETE',`/sessions/actions/${last.id}`,undefined,s.token); const after=await must('GET',`/runs/${before.run.id}/results`,undefined,s.token);
check('deleting a step keeps its result in past runs', after.results.length===6, 'rows='+after.results.length); const kept=after.results.find(r=>r.sequence===6); check('the kept result still says what the step was', /assert-text-visible/.test(JSON.stringify(kept||{})), JSON.stringify(kept||{}).slice(0,200));
const again=await runHosted(sid,{environmentId:envId}); check('after the deletion a new run expects 5 steps and passes', again.run.status==='completed'&&again.results.length===5&&again.run.expected_steps===5, summary(again)+' expected='+again.run.expected_steps);
// dataset
const ds=await must('POST','/datasets',{name:'users-'+stamp},s.token); const dsId=(ds.dataset||ds).id;
await must('POST',`/datasets/${dsId}/rows`,{identifier:'alice',username:'alice@example.test',password:'s3cret!'},s.token); await must('POST',`/datasets/${dsId}/rows`,{identifier:'bob',username:'bob@example.test',password:'s3cret!'},s.token);
const gen=await call('POST',`/datasets/${dsId}/generate`,{templateSessionId:sid,targetProjectId:s.projectId},s.token); check(`dataset generates one session per row (${gen.status})`, gen.ok&&(gen.sessions||[]).length===2, JSON.stringify(gen._raw).slice(0,260));
for(const g of (gen.sessions||[])){ await must('PATCH',`/sessions/${g.id}`,{tags:['data-'+stamp]},s.token).catch(()=>{}); }
if((gen.sessions||[]).length){ const g=gen.sessions[0]; const o=await runHosted(g.id,{environmentId:envId}); check('a dataset session runs with its row values ('+summary(o).split('\n')[0]+')', o.run.status==='completed', summary(o)); }
// batches through the CLI: pass, defect, nothing matched, dataset sessions
let r=await cli(['run-batch','--tag','smoke-'+stamp,'--env','staging-'+stamp,'--api-key',s.orgKey,'--api-url',API,'--timeout','5']); check('run-batch passes with exit 0', r.code===0, r.out.slice(-300));
r=await cli(['run-batch','--tag','data-'+stamp,'--env','staging-'+stamp,'--api-key',s.orgKey,'--api-url',API,'--timeout','5']); check('run-batch over dataset sessions resolves their variables (exit 0)', r.code===0, r.out.slice(-400));
r=await cli(['run-batch','--tag','no-such-tag-'+stamp,'--env','staging-'+stamp,'--api-key',s.orgKey,'--api-url',API,'--timeout','2']); check('run-batch with no matching session exits 1', r.code===1, r.code+' '+r.out.slice(-200));
r=await cli(['run-batch','--tag','smoke-'+stamp,'--env','no-such-env','--api-key',s.orgKey,'--api-url',API,'--timeout','2']); check('run-batch with an unknown environment exits non-zero', r.code!==0, r.code+' '+r.out.slice(-200));
await fetch('http://localhost:8940/__bug?set=down'); // not a real bug name: page still works
// device profile
const dev=await must('GET','/devices',undefined,s.token); const mobile=(dev.devices||[]).find(d=>/iphone|pixel|mobile/i.test(d.id+d.label)); if(mobile){ const o=await runHosted(sid,{environmentId:envId,device:mobile.id}); check(`mobile device profile run (${mobile.id}) ${o.run.status}`, o.run.status==='completed', summary(o)); }
r=await call('POST',`/sessions/${sid}/run`,{execution:'hosted',device:'nokia-3310'},s.token); check('unknown device is refused (400)', r.status===400);
s.varSession=sid; s.envId=envId; saveState(s); await setBug('');
console.log(`PASS ${ok.length}\n`+ok.map(x=>'  ✓ '+x).join('\n')); console.log(`FAIL ${bad.length}\n`+bad.map(x=>'  ✗ '+x).join('\n'));
