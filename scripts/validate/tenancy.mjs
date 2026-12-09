// Auth, tenancy, plan gates, hand-off, ingestion idempotency, history integrity — API level.
import { call, must, state, sleep, API } from './lib.mjs';
const s=state(); const ok=[], bad=[]; const check=(name,cond,info='')=>{(cond?ok:bad).push(name+(cond?'':' :: '+info)); };
// second org
const stamp=Date.now().toString(36); const reg=await must('POST','/auth/register',{email:`other+${stamp}@example.test`,password:'Other-'+stamp+'!9',name:'Other',orgName:'Other '+stamp}); const t2=reg.token;
// cross-org reads/writes are 404
for (const [m,p,b] of [['GET',`/sessions/${s.shopSession}`],['GET',`/projects/${s.projectId}`],['POST',`/sessions/${s.shopSession}/run`,{execution:'browser'}],['DELETE',`/sessions/${s.shopSession}`],['PUT',`/sessions/${s.shopSession}/actions`,{actions:[]}],['POST','/sessions',{projectId:s.projectId,title:'x'}]]) { const r=await call(m,p,b,t2); check(`cross-org ${m} ${p.replace(/[0-9a-f-]{36}/,':id')} → ${r.status}`, r.status===404||r.status===403, JSON.stringify(r._raw).slice(0,120)); }
const runs=await must('GET','/runs?sessionId='+s.shopSession,undefined,s.token); const anyRun=(runs.runs||[])[0];
if(anyRun){ for(const [m,p,b] of [['GET',`/runs/${anyRun.id}/results`],['PUT',`/runs/${anyRun.id}/status`,{status:'completed'}],['PUT',`/runs/${anyRun.id}/results`,{result:{sequence:1,status:'passed'}}]]){ const r=await call(m,p,b,t2); check(`cross-org ${m} /runs/:id${p.split(anyRun.id)[1]} → ${r.status}`, r.status===404||r.status===403, JSON.stringify(r._raw).slice(0,120)); } }
const list2=await call('GET','/sessions?projectId='+s.projectId,undefined,t2); check(`other org cannot list our project's sessions (${list2.status})`, !list2.ok||!(list2.sessions||[]).length); const pl=await must('GET','/projects',undefined,t2); check('other org does not see our project',!(pl.projects||pl._raw.projects||[]).some(x=>x.id===s.projectId));
// no token / bad token
check('no token → 401',(await call('GET','/projects')).status===401); check('bad token → 401',(await call('GET','/projects',undefined,'nope')).status===401);
check('worker key cannot read org members',[401,403].includes((await call('GET','/orgs/current/members',undefined,s.workerKey)).status));
// free plan gates (other org is free)
const p2=await must('POST','/projects',{name:'p'},t2); const sid2=(await must('POST','/sessions',{projectId:(p2.project||p2).id,title:'t'},t2)).session.id;
await must('PUT',`/sessions/${sid2}/actions`,{actions:[{sequence:1,actionType:'navigate',url:'http://localhost:8940/login',locatorValues:[],capturedAt:Date.now(),arrivalIndex:1,clientId:crypto.randomUUID()}]},t2); await must('PUT',`/sessions/${sid2}/complete`,{},t2);
let r=await call('POST',`/sessions/${sid2}/run`,{execution:'hosted'},t2); check(`free: hosted run refused (${r.status} ${r.code})`, r.status===403&&r.code==='PLAN_REQUIRED');
r=await call('POST',`/sessions/${sid2}/run`,{execution:'auto'},t2); check(`free: auto without worker → ${r.status} ${r.code}`, r.status===409&&r.code==='NO_WORKER');
r=await call('POST',`/sessions/${sid2}/run`,{execution:'browser'},t2); check(`free: run in browser allowed (${r.status})`, r.ok&&Array.isArray(r.job?.steps||r.job?.actions));
await must('POST','/projects',{name:'p2'},t2); r=await call('POST','/projects',{name:'p3'},t2); check(`free: third project capped (${r.status} ${r.code})`, r.status===403&&r.code==='CAP_REACHED');
r=await call('POST','/orgs/current/api-keys',{name:'ci',kind:'ci'},t2); check('free: CI key refused', r.status===403);
// hand-off (extension/desktop sign-in)
const h=await must('POST','/auth/handoff/start',{client:'extension'}); const code=h.code, secret=h.secret;
r=await call('POST',`/auth/handoff/${code}/claim`,{secret}); check(`handoff claim before approval → ${r.status}`, r.status===202);
r=await call('POST',`/auth/handoff/${code}/claim`,{secret:'wrong'}); check(`handoff wrong secret → ${r.status}`, r.status>=400);
await must('POST',`/auth/handoff/${code}/approve`,{},s.token);
r=await call('POST',`/auth/handoff/${code}/claim`,{secret}); check('handoff claim after approval gives a token', r.status===200&&!!r.token);
const me=await call('GET','/auth/me',undefined,r.token); check('handoff token belongs to the approving org', (me.org?.id||me.orgId)===s.orgId, JSON.stringify(me._raw).slice(0,200));
r=await call('POST',`/auth/handoff/${code}/claim`,{secret}); check(`handoff second claim → ${r.status}`, r.status===410);
r=await call('POST',`/auth/handoff/${code}/approve`,{},s.workerKey); 
// login
r=await call('POST','/auth/login',{email:s.email,password:s.password}); check('password login works', r.ok&&!!r.token);
r=await call('POST','/auth/login',{email:s.email,password:'wrong'}); check('wrong password → 401', r.status===401);
// ingestion: idempotent, out-of-order, late arrival
const sid=(await must('POST','/sessions',{projectId:s.projectId,title:'ingest '+stamp},s.token)).session.id; const t0=Date.now()-100000;
const mk=(i,type,extra={})=>({sequence:i,actionType:type,url:'http://localhost:8940/app',locatorType:'css',locatorValues:['#b'+i],value:null,capturedAt:t0+i*1000,arrivalIndex:i,clientId:crypto.randomUUID(),...extra});
const A=[mk(1,'navigate',{locatorValues:[]}),mk(2,'click'),mk(3,'fill',{value:'a'}),mk(4,'press',{value:'ArrowDown'}),mk(5,'press',{value:'ArrowDown'}),mk(6,'press',{value:'ArrowDown'}),mk(7,'click',{locatorValues:['#d']}),mk(8,'click',{locatorValues:['#d'],capturedAt:t0+7200}),mk(9,'dblclick',{locatorValues:['#d'],capturedAt:t0+7300}),mk(10,'click',{locatorValues:['#c1']}),mk(11,'check',{locatorValues:['#c1'],value:'true'})];
const b2=await must('PUT',`/sessions/${sid}/actions`,{actions:A.slice(6)},s.token); const b1=await must('PUT',`/sessions/${sid}/actions`,{actions:A.slice(0,6)},s.token); const b1again=await must('PUT',`/sessions/${sid}/actions`,{actions:A.slice(0,6)},s.token);
check('retried batch inserts nothing', b1again.inserted===0, 'inserted='+b1again.inserted); check('retry returns the same ids', b1again.actions.every((a,i)=>a.id===b1.actions[i].id));
await must('PUT',`/sessions/${sid}/complete`,{},s.token);
let acts=(await must('GET',`/sessions/${sid}`,undefined,s.token)); acts=acts.actions||acts.session.actions; const types=acts.map(a=>a.action_type+(a.value?':'+a.value:'')).join(' ');
check('out-of-order batches end in capture order; 3 presses kept; clicks before dblclick and before check removed', types==='navigate click fill:a press:ArrowDown press:ArrowDown press:ArrowDown dblclick check:true', types);
const late=mk(12,'click',{locatorValues:['#late'],capturedAt:t0+3500}); await must('PUT',`/sessions/${sid}/actions`,{actions:[late]},s.token);
acts=(await must('GET',`/sessions/${sid}`,undefined,s.token)); acts=acts.actions||acts.session.actions; const pos=acts.findIndex(a=>a.locator_value_1==='#late');
check('a step arriving after complete is merged at its capture time', pos===3, 'index='+pos+' '+acts.map(a=>a.locator_value_1||a.action_type).join(','));
check('sequences are contiguous', acts.every((a,i)=>a.sequence===i+1));
console.log(`PASS ${ok.length}\n`+ok.map(x=>'  ✓ '+x).join('\n')); console.log(`FAIL ${bad.length}\n`+bad.map(x=>'  ✗ '+x).join('\n'));
