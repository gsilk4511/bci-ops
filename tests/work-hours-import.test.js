import assert from 'node:assert/strict';
import {test} from 'node:test';
import {seed,applyAction,invoiceFor} from '../Models/lib.js';
import {applyWorkHours,planWorkHours,workHoursGrants} from '../Models/work-hours-import.js';
import {authorizePermission} from '../Models/permissions.js';
import {payrollEntries,payrollPreview} from '../Models/payroll.js';
import {repriceOpenOrders} from '../Models/pricing.js';
import {previewWorkorderRemoval} from '../Models/records.js';

const email='randy@example.invalid', now=new Date('2026-12-01T18:00:00Z');
const admin={role:'admin',email,permissions:[...workHoursGrants,'catalog.create','finance.view']};
function fixture(basis='estimate'){
 const state=seed(), order=state.workorders[0];
 Object.assign(order,{internalTask:true,approvedAt:'2026-11-07T12:00:00Z',status:'released'});
 state.payrollRuns=[{id:'locked',start:'2026-11-01',end:'2026-11-15',approvedAt:'2026-11-16',paidAt:'2026-11-17',rows:[{work:5}],entries:[]}];
 const data={workorderId:order.id,file:{format:'bci-work-hours-v1',batchId:'batch',employeeEmail:email,basis,entries:[
  {id:'one',date:'2026-11-10',minutes:50,note:'Describe early design.',activity:'development'},
  {id:'two',date:'2026-11-30',minutes:25,note:'Review buttons.',activity:'testing'}]}};
 return {state,order,data};
}

test('estimate upload previews without writes, posts two labor service types once, and preserves approved payroll',()=>{
 const {state,order,data}=fixture(), before=structuredClone(state);
 const {summary}=planWorkHours(state,data,admin,now);
 assert.deepEqual(state,before);
 assert.deepEqual(summary.newServices,['App Development','App Testing']);
 assert.equal(summary.lockedMinutes,50);assert.equal(summary.openPayrollMinutes,0);assert.equal(summary.estimatedMinutes,25);
 const req={...data,fingerprint:summary.fingerprint,confirmation:'IMPORT'};
 assert.equal(applyWorkHours(state,req,admin,now).added,2);
 assert.deepEqual(state.payrollRuns,before.payrollRuns);
 assert.equal(payrollEntries(state).length,0);
 assert.equal(invoiceFor(state,order).total,0);
 assert.equal(invoiceFor(state,order).directCost,52.50);
 assert.deepEqual(order.entries.map(x=>[x.name,x.cost,x.rate,x.employeeEmail,x.payrollExcluded,x.hoursImport.payrollDisposition]),[
  ['App Development',42,0,email,true,'locked-addendum'],['App Testing',42,0,email,true,'estimated-project-only']]);
 assert.equal(state.catalog.filter(x=>x.id.startsWith('bci-app-')).length,2);
 repriceOpenOrders(state);
 assert.equal(order.entries[0].rate,0);
 assert.equal(applyWorkHours(state,req,admin,now).added,0);
 assert.equal(order.entries.length,2);
 const second={...structuredClone(order),entries:[],id:'another'};
 state.workorders.push(second);
 assert.equal(planWorkHours(state,{...data,workorderId:second.id},admin,now).summary.duplicates,2);
 assert.equal(previewWorkorderRemoval(state,[order.id])[0].paidTimeEntries,0);
 assert.equal(previewWorkorderRemoval(state,[order.id])[0].blockers.length,0);
 const revision=previewWorkorderRemoval(state,[order.id])[0].revision;
 applyAction(state,'workorder.delete',{ids:[order.id],confirmation:'delete',reason:'Test archive preservation',revisions:{[order.id]:revision}},admin);
 assert.equal(payrollEntries(state).length,0);
 assert.equal(planWorkHours(state,{...data,workorderId:second.id},admin,now).summary.duplicates,2);
});
test('verified actual time feeds open payroll only; later reopening does not convert a locked addendum into payroll time',()=>{
 const {state,order,data}=fixture('actual');
 const {summary}=planWorkHours(state,data,admin,now);
 assert.equal(summary.openPayrollMinutes,25);
 applyWorkHours(state,{...data,fingerprint:summary.fingerprint,confirmation:'IMPORT'},admin,now);
 assert.equal(payrollPreview(state,'2026-11-16','2026-11-30').rows[0].work,.42);
 state.payrollRuns=[];
 assert.equal(payrollEntries(state).length,1);
 assert.equal(order.entries[0].payrollExcluded,true);
 assert.throws(()=>applyAction(state,'entry.update',{workorderId:order.id,entryId:order.entries[0].id},admin),/original audit record/);
});
test('stale locks, incompatible existing rates, malformed dates/rows, missing permission and closed orders fail closed',()=>{
 const {state,order,data}=fixture();
 assert.throws(()=>authorizePermission('entry.importHoursApply','tech',workHoursGrants),/administrator/);
 assert.throws(()=>planWorkHours(state,data,{...admin,permissions:workHoursGrants},now),/Catalog create/);
 const {summary}=planWorkHours(state,data,admin,now);
 const req={...data,fingerprint:summary.fingerprint,confirmation:'IMPORT'};
 assert.throws(()=>applyWorkHours(state,{...req,confirmation:''},admin,now),/type IMPORT/);
 state.payrollRuns.push({id:'fresh',start:'2026-11-29',end:'2026-12-01'});
 assert.throws(()=>applyWorkHours(state,req,admin,now),/Preview again/);
 assert.equal(order.entries.length,0);
 const bad=structuredClone(data);
 bad.file.entries[0].date='2026-11-31';
 assert.throws(()=>planWorkHours(state,bad,admin,now),/valid YYYY/);
 bad.file.entries[0].date='2026-12-02';
 assert.throws(()=>planWorkHours(state,bad,admin,now),/future/);
 bad.file.entries[0].date='2026-11-30';bad.file.entries[0].minutes=1440;
 assert.throws(()=>planWorkHours(state,bad,admin,now),/over 24 hours/);
 state.catalog.push({id:'custom',name:'App Development',type:'labor',unit:'hr',price:22,cost:22});
 assert.throws(()=>planWorkHours(state,data,admin,now),/will not overwrite/);
 order.closeout={reviewedAt:now.toISOString()};
 assert.throws(()=>planWorkHours(state,data,admin,now),/open work order/);
});

test('cost-only hours on a regular order do not enter customer journal or invoice even if a price is set accidentally',async()=>{
 const {state,order,data}=fixture();
 const {printJournalEntries}=await import('../public/modules/work-order-journal.js');
 delete order.internalTask;
 const {summary}=planWorkHours(state,data,admin,now);
 assert.equal(applyWorkHours(state,{...data,fingerprint:summary.fingerprint,confirmation:'IMPORT'},admin,now).added,2);
 assert.ok(order.entries.every(e=>e.internalCostOnly&&e.rate===0));
 order.entries[0].rate=999;
 assert.equal(invoiceFor(state,order).total,0);
 assert.equal(invoiceFor(state,order).directCost,52.50);
 order.entries.push({id:'normal',type:'labor',name:'Job labor',date:'2026-11-30',catalogId:'cat_3',unit:'hr',quantity:2,rate:95,cost:34,description:'Client work'});
 assert.deepEqual(printJournalEntries(order).map(row=>row.id),['normal']);
 order.closeout={reviewedAt:now.toISOString(),originalEntries:structuredClone(order.entries)};
 assert.deepEqual(printJournalEntries(order).map(row=>row.id),['normal']);
 assert.equal(invoiceFor(state,order).total,190);
 assert.equal(invoiceFor(state,order).directCost,120.50);
 const invoice=applyAction(state,'invoice.group',{workorderIds:[order.id],number:'T-1',layout:'itemized'},admin);
 assert.deepEqual(invoice.orders[0].entries.map(row=>[row.id,row.rate,row.description]),[['normal',95,'Client work']]);
 assert.equal(order.entries.length,3);
});

test('file-provided rate and sell price are rejected',()=>{
 const {state,data}=fixture();
 for(const field of ['rate','sellPrice','cost']){
  const changed=structuredClone(data);changed.file.entries[0][field]=99;
  assert.throws(()=>planWorkHours(state,changed,admin,now));
 }
});
