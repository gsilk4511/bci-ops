import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {seed} from '../Models/lib.js';
import {profileViews,saveProfileView} from '../Models/profile-views.js';
import {authorizePermission} from '../Models/permissions.js';
import {visibleState} from '../Models/visibility.js';
import {cleanProfileCards,defaultProfileCards,rearrangeProfileCards} from '../public/modules/profile-view-layout.js';

const grants=['staff.view','staff.profile'];
const owner={role:'admin',email:'randy@example.invalid',permissions:grants};
const tech={role:'tech',email:'tech@example.invalid',permissions:grants};
const cards=[{id:'feeds',w:5,h:0},{id:'profile',w:7,h:4}];

test('saved profile views are restricted to the current account and reject stale or malformed edits',()=>{
 const state=seed();
 assert.doesNotThrow(()=>authorizePermission('staff.profileViews','tech',grants));
 assert.throws(()=>authorizePermission('staff.profileViews','tech',['staff.view']),/Permission/i);
 const save=(actor,payload)=>saveProfileView(state,actor,payload);
 const mine=save(owner,{mode:'save',revision:0,id:'',name:' Wide screen ',cards,email:tech.email});
 assert.equal(mine.views[0].name,'Wide screen');
 assert.deepEqual(mine.views[0].cards.slice(0,2),cards);
 assert.equal(mine.views[0].cards.length,defaultProfileCards().length);
 assert.deepEqual(profileViews(state,tech),{revision:0,active:'',views:[]});
 assert.throws(()=>save(tech,{mode:'select',id:mine.active,revision:0}),/not found/);
 assert.throws(()=>save(owner,{mode:'remove',id:mine.active,revision:0}),/changed/);
 assert.throws(()=>save(owner,{mode:'save',id:'',name:'wide screen',revision:1,cards}),/already uses/);
 for(const candidate of [[{id:'payroll-secret',w:12,h:0}],[{id:'feeds',w:99,h:0}],[{id:['feeds'],w:5,h:0}],[...cards,cards[0]]])
  assert.throws(()=>cleanProfileCards(candidate),/Invalid/);
 assert.deepEqual(rearrangeProfileCards(cards,'profile','feeds'),[cards[1],cards[0]]);
 const second=save(owner,{mode:'save',id:'',name:'Feeds First',revision:1,cards:[...cards].reverse()});
 assert.deepEqual(second.views.map(v=>v.name),['Wide screen','Feeds First']);
 const selected=save(owner,{mode:'select',id:mine.active,revision:2});
 assert.equal(selected.active,mine.active);
 assert.equal(save(owner,{mode:'select',id:'',revision:3}).active,'');
 assert.equal(save(owner,{mode:'remove',id:mine.active,revision:4}).views.length,1);
 assert.ok(!Object.hasOwn(visibleState(state,'admin',grants),'profileViews'));
});

test('signed-in profile layout persists, reloads, switches and keeps the other layouts', {timeout:12000},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'bci-layout-http-')), file=join(dir,'state.json');
 await writeFile(file,JSON.stringify(seed()));
 const p=spawn(process.execPath,[fileURLToPath(new URL('../Server/server.js',import.meta.url))],{env:{
  PATH:process.env.PATH,APP_AUTH_MODE:'local',HOST:'127.0.0.1',PORT:'0',DB_PROVIDER:'json',DATA_FILE:file
 }});
 let log='';p.stdout.on('data',b=>log+=b);p.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<120&&!/127\.0\.0\.1:\d+/.test(log)&&p.exitCode===null;i++)await sleep(30);
  const addr=log.match(/127\.0\.0\.1:\d+/)?.[0];assert.ok(addr,log);
  const base='http://'+addr;
  const read=async()=>{const r=await fetch(base+'/api/state');assert.equal(r.status,200);return (await r.json()).profileViews;};
  const act=async(data)=>{const r=await fetch(base+'/api/action',{method:'POST',headers:{'content-type':'application/json'},
   body:JSON.stringify({action:'staff.profileViews',data})});const body=await r.json();assert.equal(r.status,200,JSON.stringify(body));return body.result;};
  assert.deepEqual(await read(),{revision:0,active:'',views:[]});
  const wide=await act({mode:'save',revision:0,id:'',name:'Wide Desk',cards});
  assert.deepEqual(await read(),wide);
  const compact=await act({mode:'save',revision:1,id:'',name:'Compact',cards:[{id:'profile',w:12,h:0}]});
  const switched=await act({mode:'select',revision:2,id:wide.active});
  assert.equal(compact.views.length,2);assert.equal(switched.active,wide.active);
  assert.deepEqual(await read(),switched);
 }finally{p.kill();await rm(dir,{recursive:true,force:true});}
});
