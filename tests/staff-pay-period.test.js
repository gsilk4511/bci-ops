import test from 'node:test';
import assert from 'node:assert/strict';
import {staffPayPeriod} from '../Models/staff-pay-period.js';
import {payrollPreview} from '../Models/payroll.js';

const now=new Date('2026-12-01T18:00:00Z');
const email='tech@example.invalid';
const actor={email,permissions:['staff.view','workorders.view']};
const entry=(id,date,type,quantity,employeeEmail=email,other={})=>({id,date,type,unit:'hr',quantity,employeeEmail,tech:employeeEmail,description:id,...other});
const state=()=>({
 workorders:[
  {id:'wo1',title:'Visible work order',workorderNumber:1,projectId:'p1',entries:[entry('visible','2026-11-30','labor',4), entry('peer-secret','2026-11-30','labor',13,'coworker@example.invalid')]},
  {id:'wo2',title:'Private job',entries:[entry('hidden-wo','2026-11-30','travel',1),entry('estimated','2026-11-30','labor',6,email,{payrollExcluded:true})]}
 ],
 projects:[{id:'p1',number:'26-284',abbreviation:'BCI-APP'}],
 payrollOther:[
  entry('shop','2026-11-29','shop',2),entry('holiday','2026-11-30','holiday',8),entry('pto','2026-11-30','pto',2),entry('sick','2026-11-30','sick',1),
 ],
 staffLeave:[{id:'pending',email,type:'vacation',quantity:3,date:'2026-12-01',status:'Pending'}],
 payrollRuns:[{start:'2026-11-15',end:'2026-11-28',approvedAt:'2026-11-28',paidAt:'2026-11-28',
  rows:[{key:email,worked:10,work:10,regular:8,overtime:2},{key:'another@example.invalid',worked:20,work:20}],
  entries:[entry('earlier','2026-11-20','labor',10),entry('old-secret','2026-11-20','labor',20,'another@example.invalid')]}]
});
test('staff period derives the open cycle, mirrors own payroll hours, and only links visible orders',()=>{
 const s=state(), result=staffPayPeriod(s,actor,{workorders:[s.workorders[0]],projects:s.projects},{},now);
 assert.deepEqual([result.start,result.end,result.status,result.inferred],['2026-11-29','2026-12-12','open',true]);
 const payroll=payrollPreview(s,result.start,result.end).rows.find(row=>row.key===email);
 for(const key of ['work','travel','shop','worked','pto','sick','holiday'])assert.equal(result.totals[key],payroll[key]);
 assert.equal(result.totals.regular,null);
 assert.equal(result.totals.overtime,null);
 assert.equal(result.entries.find(row=>row.id==='visible').workorderId,'wo1');
 assert.equal(result.entries.find(row=>row.id==='visible').workorder,'26-284 : BCI-APP : WO1');
 assert.equal(result.entries.find(row=>row.id==='hidden-wo').workorderId,null);
 assert.equal(result.pendingLeave[0].type,'pto');
 assert.doesNotMatch(JSON.stringify(result),/peer-secret|another@example|Private job|estimated/);
});
test('approved period returns the employee’s saved hours and supports safe lookback',()=>{
 const s=state(), result=staffPayPeriod(s,actor,{}, {start:'2026-11-15',end:'2026-11-28'}, now);
 assert.deepEqual([result.status,result.totals.worked,result.totals.regular,result.totals.overtime],['paid',10,8,2]);
 assert.equal(result.entries[0].id,'earlier');
 assert.equal(s.payrollRuns[0].entries[0].description,'earlier');
 assert.doesNotMatch(JSON.stringify(result),/another@example|old-secret/);
 assert.throws(()=>staffPayPeriod(s,actor,{}, {start:'2026-11-16',end:'2026-11-29'},now),/exact approved dates/);
 assert.throws(()=>staffPayPeriod(s,{email,permissions:[]},{},{},now),/Staff access required/);
 s.payrollRuns=[];
 const fallback=staffPayPeriod(s,actor,{},{},now);
 assert.deepEqual([fallback.start,fallback.end,fallback.dateSource],['2026-11-18','2026-12-01','rolling-fallback']);
});
