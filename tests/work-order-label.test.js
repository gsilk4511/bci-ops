import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,applyAction} from '../Models/lib.js';
import {workOrderLabel,projectAbbreviation,taggedWorkOrderLabel} from '../public/modules/work-order-label.js';

test('new project requires a normalized abbreviation before any contact can change',()=>{
 const state=seed(), c=state.customers[0], actor={email:'local-admin@example.invalid'};
 const fields={customerId:c.id,name:'Beta Campus',site:'Tech park',newContact:{name:'Sam',phone:'1234'}};
 const initial=structuredClone(state);
 assert.throws(()=>applyAction(state,'project.create',fields,actor),/project abbreviation/i);
 assert.deepEqual(state,initial);
 const p=applyAction(state,'project.create',{...fields,abbreviation:' beta-2 '},actor);
 assert.equal(p.abbreviation,'BETA-2');
 const order=applyAction(state,'workorder.create',{projectId:p.id,description:'Cable new room.'},actor);
 assert.equal(order.title,p.number+' · Work Order 1');
 assert.equal(workOrderLabel(order,p),p.number+' : BETA-2 : WO1');
 for(const v of ['A','TOO-LONG-ABBR','SPA CE','-BAD','BAD-','<script>'])assert.throws(()=>projectAbbreviation(v),/project abbreviation/i);
});
test('legacy labels fall back without guessing and abbreviation edits do not touch work orders or linked documents',()=>{
 const state=seed(), p=state.projects[0], order=state.workorders[0];
 p.number='26-042';order.title='26-042 · Work Order 1';
 order.invoice={number:'Q-100',title:order.title};order.closeout={originalEntries:[]};
 const actor={email:'local-admin@example.invalid'}, old=structuredClone(order);
 assert.equal(workOrderLabel(order,p),'26-042 : WO1');
 applyAction(state,'project.update',{id:p.id,expectedUpdatedAt:null,name:p.name,site:p.site,abbreviation:'BETA'},actor);
 assert.deepEqual(order,old);
 assert.equal(workOrderLabel(order,p),'26-042 : BETA : WO1');
 assert.equal(workOrderLabel({...order,title:'Custom legacy title'},p),'Custom legacy title');
 assert.equal(workOrderLabel(order,undefined),order.title);
});

test('optional work order tags are stored independently of project labels and signed records',()=>{
 const state=seed(),p=state.projects[0],actor={email:'local-admin@example.invalid',role:'admin'};
 p.number='24-048';p.abbreviation='TCWILLISTON';
 const create=tag=>applyAction(state,'workorder.create',{projectId:p.id,description:'Install equipment',tag},actor);
 const before=structuredClone(state);
 for(const value of [123,'<script>', 'new\nline','A'.repeat(33)])assert.throws(()=>create(value),/work order tag/i);
 assert.deepEqual(state,before);
 const clean=create('   ');
 const tagged=create('  AV  & Control  ');
 assert.ok(!Object.hasOwn(clean,'tag'));
 assert.equal(tagged.tag,'AV & Control');
 const title=workOrderLabel(tagged,p);
 assert.equal(taggedWorkOrderLabel(tagged,p),title+' - AV & Control');
 assert.equal(taggedWorkOrderLabel(clean,p),workOrderLabel(clean,p));
 Object.assign(tagged,{approval:{scope:tagged.description},closeout:{originalEntries:[]},invoice:{number:'Q-100'},status:'invoiced'});
 const original=structuredClone(tagged);
 const update=(tag,expectedTag,user=actor)=>applyAction(state,'workorder.setTag',{workorderId:tagged.id,tag,expectedTag},user);
 assert.throws(()=>update('Cameras',tagged.tag,{role:'tech'}),/administrator/i);
 assert.throws(()=>update('Cameras','stale'),/changed/i);
 assert.deepEqual(update('Cameras','AV & Control'),{id:tagged.id,tag:'Cameras'});
 assert.deepEqual(tagged,{...original,tag:'Cameras'});
 update('','Cameras');
 delete original.tag;
 assert.deepEqual(tagged,original);
 assert.equal(taggedWorkOrderLabel(tagged,p),title);
 assert.equal(state.events[0].action,'workorder.setTag');
});
