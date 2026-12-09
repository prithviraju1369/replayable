import { must, state, sleep, waitRun, summary, API, PLAT, setBug } from './lib.mjs'; import { spawn, execSync } from 'child_process';
const s=state(); await setBug(''); const q=(sql)=>execSync(`cd ${PLAT} && docker exec $(docker compose ps -q postgres) psql -U qa -d replayable -At -c "${sql}"`).toString().trim();
const logs={A:'',B:''}; const start=(name,port)=>{ const c=spawn(process.execPath,[PLAT+'/cli/src/index.js','worker','--worker-key',s.workerKey,'--api-url',API,'--name',name,'--serve-port',String(port),'--evidence','device'],{cwd:PLAT}); c.stdout.on('data',d=>logs[name]+=d); c.stderr.on('data',d=>logs[name]+=d); return c; };
const A=start('A',4721); await sleep(4000);
const run=(await must('POST',`/sessions/${s.shopSession}/run`,{execution:'local'},s.token)).run; console.log('run',run.id);
await sleep(14000); const mid=q(`select count(*) from run_results where run_id='${run.id}'`); console.log('results after 14s from worker A:',mid);
A.kill('SIGSTOP'); console.log('worker A frozen (laptop asleep)');
q(`update jobs set lease_expires_at = now() - interval '1 minute' where run_id='${run.id}'`);
const B=start('B',4722);
for(let i=0;i<60;i++){ await sleep(2000); const j=q(`select status||' attempt '||attempts||' worker '||coalesce((select name from workers w where w.id=jobs.worker_id),'-') from jobs where run_id='${run.id}'`); if(/attempt 2/.test(j)){ console.log('job:',j); break; } if(i%5===0) console.log('waiting for reaper… job:',j); }
await sleep(8000); console.log('results from attempt 2 so far:',q(`select count(*) from run_results where run_id='${run.id}'`));
A.kill('SIGCONT'); console.log('worker A woke up');
const out=await waitRun(run.id,s.token,300000); console.log('final:',summary(out).split('\n')[0],'rows',out.results.length,'expected',out.run.expected_steps);
console.log('rows by attempt:',q(`select coalesce(job_attempt::text,'null')||'='||count(*) from run_results where run_id='${run.id}' group by job_attempt`).replace(/\n/g,' '));
console.log('duplicate sequences:',q(`select count(*) from (select sequence from run_results where run_id='${run.id}' group by sequence having count(*)>1) d`));
await sleep(3000); console.log('--- worker A log tail'); console.log(logs.A.split('\n').filter(l=>/stale|STALE|superseded|abort|leased|completed|failed|409/i.test(l)).slice(-6).join('\n'));
console.log('--- worker B log tail'); console.log(logs.B.split('\n').filter(l=>/leased|completed|failed/i.test(l)).slice(-4).join('\n'));
A.kill(); B.kill(); await sleep(500);
