import test from 'node:test';
import assert from 'node:assert/strict';
import {applyAction,seed} from '../Models/lib.js';
import {taggedWorkOrderLabel} from '../public/modules/work-order-label.js';

const admin={role:'admin',email:'admin@example.invalid'};
function fixture(){
 const state=seed(), source=state.projects[0];
 source.number='24-048';source.abbreviation='TWIN';
 const second={...state.customers[0],id:'client-dest',name:'Destination client'};
 const target={id:'dest',name:'New place',number:'26-273',abbreviation:'NEW',customerId:second.id};
 state.customers.push(second);state.projects.push(target);
 const create=(project=source)=>applyAction(state,'workorder.create',{projectId:project.id,description:'Original scope'},admin);
 const order=create(),other=create(target);
 const edit=(fields,actor=admin)=>applyAction(state,'workorder.update',{id:order.id,expectedUpdatedAt:order.updatedAt??null,...fields},actor);
 return {state,source,target,second,order,other,create,edit};
}
test('draft moves to a project under another client, keeps its ID, and receives a unique number',()=>{
 const {state,source,target,second,order,other,create,edit}=fixture();
 const before=structuredClone(order), sourceClient=source.customerId;
 state.trash=[{kind:'workorder',record:{projectId:target.id,title:'26-273 · Work Order 4'}}];
 const fields={projectId:target.id,customerId:second.id,tag:'Cameras',expectedTag:'',description:'New draft scope'};
 assert.throws(()=>edit({...fields,customerId:sourceClient}),/belongs to the selected/);
 assert.deepEqual(order,before);
 const result=edit(fields);
 assert.equal(result.id,before.id);assert.equal(result.projectId,target.id);assert.equal(result.workorderNumber,5);
 assert.equal(result.title,'26-273 · Work Order 5');assert.equal(result.description,'New draft scope');
 assert.equal(taggedWorkOrderLabel(result,target),'26-273 : NEW : WO5 - Cameras');
 assert.equal(source.customerId,sourceClient);assert.equal(other.workorderNumber,1);
 assert.ok(create().workorderNumber>before.workorderNumber);
 assert.equal(edit({title:'Parking lot cameras'}).title,'Parking lot cameras');
 assert.equal(taggedWorkOrderLabel(order,target),'26-273 : NEW : WO5 - Cameras');
});

test('signed scope, linked history, billing and stale edits cannot be overwritten',()=>{
 const {state,target,second,order,edit}=fixture();
 const move={projectId:target.id,customerId:second.id};
 assert.throws(()=>edit(move,{role:'tech'}),/administrator/i);
 state.calendarWorkspace={orders:[{id:order.id,visits:[{date:'2026-12-03'}]}]};
 assert.throws(()=>edit(move),/linked work history/);
 delete state.calendarWorkspace;
 assert.throws(()=>edit({...move,description:' '}),/Scope is required/);
 order.approval={scope:order.description};
 assert.throws(()=>edit(move),/linked work history/);
 assert.throws(()=>edit({description:'Change signed text'}),/change order/);
 state.projectInvoiceDrafts=[{workorderIds:[order.id]}];
 assert.throws(()=>edit({title:'New name'}),/prepared BCI invoice/);
 delete state.projectInvoiceDrafts;
 order.invoice={number:'427'};
 assert.throws(()=>edit({title:'Override'}),/invoice already/);
 assert.throws(()=>edit({tag:'Security',expectedTag:'Cameras'}),/tag changed/);
 const before=structuredClone(order);
 edit({tag:'Security',expectedTag:''});
 assert.deepEqual(order,{...before,tag:'Security',updatedAt:order.updatedAt});
});

test('renaming a legacy auto-titled work order retains its inferred number',()=>{
 const {order,source,edit}=fixture();
 delete order.workorderNumber;
 order.title=source.number+' · Work Order 12';
 edit({title:'New work order name'});
 assert.equal(order.workorderNumber,12);
 assert.equal(taggedWorkOrderLabel(order,source),'24-048 : TWIN : WO12');
});
