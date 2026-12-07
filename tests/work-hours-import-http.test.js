import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {seed} from '../Models/lib.js';

test('authenticated work-order import previews, writes to the journal, preserves paid payroll and blocks a repeat', {timeout:12000}, async()=>{
 const dir=await mkdtemp(join(tmpdir(),'bci-hours-http-')), file=join(dir,'state.json');
 const state=seed(), order=state.workorders[0], email='admin-test@example.invalid';
 state.users=[{email,name:'Test Employee',role:'office',active:true}];
 Object.assign(order,{status:'released',approvedAt:'2026-01-01'});
 const run={id:'already-paid',start:'2026-01-01',end:'2026-01-14',approvedAt:'2026-01-15',paidAt:'2026-01-16',rows:[],entries:[]};
 state.payrollRuns=[run];
 await writeFile(file,JSON.stringify(state));
 const p=spawn(process.execPath,[fileURLToPath(new URL('../Server/server.js',import.meta.url))],{env:{
  PATH:process.env.PATH,APP_AUTH_MODE:'local',HOST:'127.0.0.1',PORT:'0',DB_PROVIDER:'json',DATA_FILE:file
 }});
 let log='';p.stdout.on('data',b=>log+=b);p.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<120&&!/127\.0\.0\.1:\d+/.test(log)&&p.exitCode===null;i++)await sleep(30);
  const base='http://'+log.match(/127\.0\.0\.1:\d+/)?.[0];assert.ok(!base.endsWith('undefined'),log);
  const act=(action,data)=>fetch(base+'/api/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,data})});
  const payload={workorderId:order.id,file:{format:'bci-work-hours-v1',batchId:'test-locked',basis:'estimate',employeeEmail:email,
   entries:[{id:'d',date:'2026-01-10',minutes:180,note:'Plan app flows.',activity:'development'},{id:'t',date:'2026-01-20',minutes:180,note:'Test app flows.',activity:'testing'}]}};
  const read=async(action,data)=>{const r=await act(action,data),body=await r.json();assert.equal(r.status,200,JSON.stringify(body));return body.result;};
  const plan=await read('entry.importHoursPreview',payload);
  assert.equal(plan.minutes,360);assert.equal(plan.lockedMinutes,180);assert.equal(plan.openPayrollMinutes,0);
  assert.equal(JSON.parse(await readFile(file)).workorders[0].entries.length,0);
  const write={...payload,fingerprint:plan.fingerprint,confirmation:'IMPORT'};
  const duplicate=await Promise.all([read('entry.importHoursApply',write),read('entry.importHoursApply',write)]);
  assert.deepEqual(duplicate.map(x=>x.added).sort(),[0,2]);
  assert.equal((await read('payroll.preview',{start:'2026-01-01',end:'2026-01-31'})).entries.length,0);
  const stored=JSON.parse(await readFile(file));
  assert.deepEqual(stored.payrollRuns,[run]);
  assert.equal(stored.workorders[0].entries.length,2);
  assert.ok(stored.workorders[0].entries.every(x=>x.internalCostOnly));
  assert.deepEqual(stored.workorders[0].entries.map(x=>[x.name,x.employeeEmail,x.cost,x.rate]),
   [['App Development',email,42,0],['App Testing',email,42,0]]);
  assert.equal(stored.catalog.filter(x=>x.id.startsWith('bci-app-')).length,2);
  assert.equal((await fetch(base+'/api/health').then(r=>r.json())).release,'0.10.41');
  for(const asset of ['work-hours-import','full-refresh']){
   const r=await fetch(base+'/modules/'+asset+'.js');assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);
  }
 }finally{p.kill();await rm(dir,{recursive:true,force:true});}
});
