import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import test from 'node:test';
import {applyAction,seed} from '../Models/lib.js';
import {authorizePermission} from '../Models/permissions.js';
import {orderRate} from '../Models/pricing.js';
import {planPricing,savePricing} from '../Models/pricing-profiles.js';

const actor={email:'owner@example.com',role:'admin'};
const sync=reset=>({id:'profile1',kind:'sync-defaults',reset});
function commit(s,proposal){
  const {fingerprint}=planPricing(s,proposal);
  return savePricing(s,{proposal,fingerprint},actor);
}
function setup(){
  const state=seed();
  const order=state.workorders[0];
  const project=state.projects[0];
  project.serviceCategory='Subcontractor';
  Object.assign(state.catalog.find(item=>item.id==='cat_4'),{serviceRates:{Subcontractor:112}});
  const configured=state.catalog.find(item=>item.id==='cat_1');
  state.catalog.push({...configured,id:'missing',price:0,changePrice:0,needsPricing:true},
    {...configured,id:'archived',warehouseArchived:true}, {...configured,id:'auto',price:7,changePrice:8});
  state.purchases=[{catalogId:'auto',unitCost:9,date:'2026-01-01'}];
  state.pricingProfiles=[{id:'profile1',name:'Client price',markup:25,rules:{
    cat_1:{fixed:0.81},cat_2:{markup:12,change:27},cat_4:{fixed:119},archived:{fixed:3}}}];
  Object.assign(order,{status:'released',approvedAt:'2026-01-01',pricingProfileId:'profile1',entries:[
    {id:'old',catalogId:'auto',rate:17,quantity:1,type:'material'}, {id:'old2',catalogId:'cat_4',rate:99,quantity:1,type:'labor'},
  ]});
  state.workorders.push({...structuredClone(order),id:'draft',approvedAt:null,entries:[{id:'draft-entry',catalogId:'auto',rate:33,quantity:1,type:'material'}]},
    {...structuredClone(order),id:'invoiced',invoice:{number:'QB-1',total:99},closeout:{reviewedAt:'2026-01-01'}});
  return state;
}
test('default sync preserves untouched custom rules, snapshots future part rates, and follows project category for blank labor',()=>{
 const s=setup(), before=structuredClone(s), proposal=sync([]);
 const p=planPricing(s,proposal);
 assert.deepEqual(s,before);
 assert.ok(p.rates.some(row=>row.oldRate===11.25&&row.newRate===7&&row.newChange===8));
 assert.equal(p.changes.length,0);
 commit(s,proposal);
 assert.deepEqual(s.workorders,before.workorders);
 const rules=s.pricingProfiles[0].rules;
 assert.deepEqual(rules.cat_1,{fixed:0.81});
 assert.deepEqual(rules.cat_2,{markup:12,change:27});
 assert.deepEqual(rules.archived,{fixed:3});
 assert.equal(rules.missing,undefined);
 assert.equal(rules.cat_3,undefined);
 assert.deepEqual(rules.auto,{fixed:7,change:8,catalogSynced:['fixed','change']});
 let item=s.catalog.find(item=>item.id==='auto');item.price=9;
 assert.equal(orderRate(s,s.workorders[0],item,s.projects[0],s.customers[0],item.cost),7);
 commit(s,sync(['cat_1','cat_4']));
 assert.equal(s.pricingProfiles[0].rules.auto.fixed,9);
 assert.equal(s.pricingProfiles[0].rules.cat_1.fixed,statePrice(s,'cat_1'));
 assert.equal(s.pricingProfiles[0].rules.cat_4,undefined);
 assert.equal(orderRate(s,s.workorders[0],s.catalog.find(i=>i.id==='cat_4'),s.projects[0],s.customers[0],45),112);
 const entry=applyAction(s,'entry.add',{workorderId:s.workorders[0].id,type:'material',catalogId:'auto',quantity:1,date:'2026-01-01'},actor);
 assert.equal(entry.rate,9);
});
const statePrice=(s,id)=>s.catalog.find(i=>i.id===id).price;
test('changed defaults require a fresh preview and unrecognized overrides never partially save',()=>{
 const s=setup(), proposal=sync(['cat_1']);
 const p=planPricing(s,proposal);
 s.catalog[0].price=4;
 assert.throws(()=>savePricing(s,{proposal,fingerprint:p.fingerprint},actor),/changed since the preview/);
 assert.equal(s.pricingProfiles[0].rules.cat_1.fixed,.81);
 assert.throws(()=>planPricing(s,sync(['archived'])),/unavailable/);
 assert.throws(()=>planPricing(s,sync(['cat_1','cat_1'])),/valid overrides/);
 assert.throws(()=>authorizePermission('pricing.profile.save','office',['pricing.profile.save'],{proposal}),/Bulk pricing/);
});
test('manual edits detach only that synced field; direct item edit preserves all other rows',()=>{
 const s=setup();commit(s,sync([]));
 const proposal={kind:'item-rule',id:'profile1',itemId:'auto',rule:{fixed:12,change:8}};
 const historical=structuredClone(s.workorders);
 commit(s,proposal);
 assert.deepEqual(s.workorders,historical);
 assert.deepEqual(s.pricingProfiles[0].rules.auto,{fixed:12,change:8,catalogSynced:['change']});
 s.catalog.find(i=>i.id==='auto').changePrice=10;
 commit(s,sync([]));
 assert.deepEqual(s.pricingProfiles[0].rules.auto,{fixed:12,change:10,catalogSynced:['change']});
 assert.deepEqual(s.pricingProfiles[0].rules.cat_1,{fixed:.81});
});
test('work-order entry endpoint uses the new price only after the profile sync is previewed and saved', {timeout:12000}, async()=>{
 const dir=await mkdtemp(join(tmpdir(),'bci-price-sync-'));
 const db=join(dir,'state.json');
 await writeFile(db,JSON.stringify(setup()));
 const server=spawn(process.execPath,[fileURLToPath(new URL('../Server/server.js',import.meta.url))],{env:{
  PATH:process.env.PATH,APP_AUTH_MODE:'local',HOST:'127.0.0.1',PORT:'0',DB_PROVIDER:'json',DATA_FILE:db,
 }});
 let output='';
 const absorb=chunk=>{ output+=chunk; };
 server.stdout.on('data',absorb);server.stderr.on('data',absorb);
 try{
  for(let n=0;n<120&&!/127\.0\.0\.1:\d+/.test(output)&&server.exitCode===null;n++)await sleep(30);
  const address=output.match(/127\.0\.0\.1:\d+/)?.[0];assert.ok(address,output);
  const request=async(action,data)=>{
   const r=await fetch('http://'+address+'/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,data})});
   const j=await r.json();assert.equal(r.status,200,JSON.stringify(j));return j.result;
  };
  const proposal=sync([]);
  const p=await request('pricing.profile.preview',{proposal});
  assert.equal(p.changedEntries,0);
  assert.ok(p.rates.some(row=>row.newRate===7));
  await request('pricing.profile.save',{proposal,fingerprint:p.fingerprint});
  const e=await request('entry.add',{workorderId:'wo_demo',type:'material',catalogId:'auto',quantity:1,date:'2026-01-01'});
  assert.equal(e.rate,7);
  const state=await (await fetch('http://'+address+'/api/state')).json();
  assert.equal(state.workorders.find(w=>w.id==='wo_demo').entries.find(r=>r.id==='old').rate,17);
  assert.equal(state.workorders.find(w=>w.id==='invoiced').invoice.total,99);
 }finally{
  if(server.exitCode===null){server.kill();await once(server,'exit');}
  await rm(dir,{recursive:true,force:true});
 }
});
