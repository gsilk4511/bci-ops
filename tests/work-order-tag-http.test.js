import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {seed} from '../Models/lib.js';
import {authorizePermission} from '../Models/permissions.js';

test('editing a work order tag requires both admin and work order edit access',()=>{
 const authorize=(role,grants)=>authorizePermission('workorder.setTag',role,grants);
 assert.throws(()=>authorize('tech',['workorders.view','workorder.update']),/Administrator/);
 assert.throws(()=>authorize('admin',['workorders.view']),/Administrator/);
 assert.throws(()=>authorize('admin',['workorder.update']),/Administrator/);
 assert.doesNotThrow(()=>authorize('admin',['workorders.view','workorder.update']));
});

test('work order creation and editing persist an optional tag through the authenticated API', {timeout:12000}, async()=>{
 const dir=await mkdtemp(join(tmpdir(),'bci-tags-http-')), file=join(dir,'state.json');
 const state=seed(), project=state.projects[0], existing=state.workorders[0];
 Object.assign(existing,{status:'invoiced',closeout:{originalEntries:[]},invoice:{number:'Q-100'}});
 await writeFile(file,JSON.stringify(state));
 const server=spawn(process.execPath,[fileURLToPath(new URL('../Server/server.js',import.meta.url))],{env:{
  PATH:process.env.PATH,APP_AUTH_MODE:'local',HOST:'127.0.0.1',PORT:'0',DB_PROVIDER:'json',DATA_FILE:file
 }});
 let log='';server.stdout.on('data',b=>log+=b);server.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<120&&!/127\.0\.0\.1:\d+/.test(log)&&server.exitCode===null;i++)await sleep(30);
  const addr=log.match(/127\.0\.0\.1:\d+/)?.[0];assert.ok(addr,log);
  const base='http://'+addr;
  const act=async(action,data,status=200)=>{
   const res=await fetch(base+'/api/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,data})});
   const body=await res.json();assert.equal(res.status,status,JSON.stringify(body));return body;
  };
  const {result:order}=await act('workorder.create',{projectId:project.id,description:'Install cameras',tag:'Cameras'});
  assert.equal(order.tag,'Cameras');
  let after=JSON.parse(await readFile(file,'utf8'));
  assert.equal(after.workorders.find(w=>w.id===order.id).tag,'Cameras');
  const {result:updated}=await act('workorder.update',{id:order.id,expectedUpdatedAt:null,title:'Lobby cameras',
   description:'Install lobby cameras',tag:'Security',expectedTag:'Cameras'});
  assert.equal(updated.title,'Lobby cameras');assert.equal(updated.description,'Install lobby cameras');
  assert.equal(updated.tag,'Security');assert.equal(updated.projectId,project.id);
  const edit=(tag,expectedTag,status)=>act('workorder.setTag',{workorderId:existing.id,tag,expectedTag},status);
  assert.equal((await edit('Relabel','')).result.tag,'Relabel');
  assert.match((await edit('Audio','',400)).error,/changed/);
  after=JSON.parse(await readFile(file,'utf8'));
  assert.deepEqual(after.workorders.find(w=>w.id===existing.id),{...existing,tag:'Relabel'});
  await edit('','Relabel');
  after=JSON.parse(await readFile(file,'utf8'));
  assert.deepEqual(after.workorders.find(w=>w.id===existing.id),existing);
  const mod=await fetch(base+'/modules/work-order-label.js');
  assert.equal(mod.status,200);assert.match(await mod.text(),/taggedWorkOrderLabel/);
 }finally{server.kill();await rm(dir,{recursive:true,force:true});}
});
