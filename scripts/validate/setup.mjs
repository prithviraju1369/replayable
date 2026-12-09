import { call, must, saveState } from './lib.mjs';
const stamp=Date.now().toString(36); const email=`validate+${stamp}@example.test`, password='Validate-'+stamp+'!9';
const reg=await must('POST','/auth/register',{email,password,name:'Validation Bot',orgName:'Validation '+stamp});
const token=reg.token; console.log('register keys',Object.keys(reg._raw));
const me=await must('GET','/auth/me',undefined,token); console.log('me',JSON.stringify(me._raw).slice(0,260));
const ent=await must('GET','/orgs/current/entitlements',undefined,token); console.log('plan',ent.plan?.id||ent.entitlements?.plan||JSON.stringify(ent._raw).slice(0,120));
// Free-plan gates before upgrading
const p1=await must('POST','/projects',{name:'Fixture shop'},token); const projectId=(p1.project||p1).id;
const k1=await must('POST','/orgs/current/api-keys',{name:'ext',kind:'org'},token); const k2=await must('POST','/orgs/current/api-keys',{name:'worker',kind:'worker'},token); const k3=await must('POST','/orgs/current/api-keys',{name:'ci',kind:'ci'},token).catch(e=>({err:e.message}));
console.log('key resp keys',Object.keys(k1._raw), 'ci:',k3.err||'ok');
saveState({email,password,token,orgId:me.org?.id||me.orgId||reg.org?.id,projectId,orgKey:k1.token,workerKey:k2.token,stamp});
console.log('state saved');
