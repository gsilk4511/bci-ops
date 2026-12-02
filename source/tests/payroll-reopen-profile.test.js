import test from 'node:test';
import assert from 'node:assert/strict';
import {applyAction,seed} from '../Models/lib.js';
import {authorizePermission} from '../Models/permissions.js';
import {payrollPreview,approvePayroll,markPayrollPaid} from '../Models/payroll.js';
import {staffAction,staffView} from '../Models/staff.js';
import {visibleState} from '../Models/visibility.js';

const email='tech@example.com', admin={email:'admin@example.com',role:'admin',permissions:['staff.view','staff.manage','staff.leaveReview','payroll.view','payroll.approve']};
const tech={email,role:'tech',permissions:['staff.view','staff.leave']};
const date='2026-11-19';
const log={date,type:'shop',quantity:2,description:'Repair workbench'};
function setup(){
 const s=seed();
 s.workorders=[];
 s.users=[{...tech,name:'Tech'},{email:'disabled@example.com',role:'tech',active:false}];
 s.staffProfiles=[{email,name:'Tech',vacationHours:30,sickHours:10}];
 return s;
}
function approve(s,p=payrollPreview(s,date,date)){
 return approvePayroll(s,{start:date,end:date,payDate:date,revision:p.revision,overtime:{[email]:0}},admin);
}
test('only payroll administrators can reopen an unpaid period, which retains the old snapshot and requires a fresh review',()=>{
 const s=setup();
 staffAction(s,'staff.leave',log,tech);
 const before=payrollPreview(s,date,date), run=approve(s,before), frozen=structuredClone(run);
 assert.throws(()=>staffAction(s,'staff.leave',{...log,description:'Another task'},tech),/already approved/);
 const action={id:run.id,unpaid:'unpaid',confirmation:'REOPEN',reason:'Missed shop time'};
 assert.throws(()=>authorizePermission('payroll.reopen','office',admin.permissions),/administrator/);
 assert.throws(()=>applyAction(s,'payroll.reopen',action,{...admin,role:'office'}),/administrator/);
 assert.throws(()=>applyAction(s,'payroll.reopen',{...action,confirmation:'yes'},admin),/type REOPEN/);
 assert.throws(()=>applyAction(s,'payroll.reopen',{...action,reason:''},admin),/reason/);
 assert.equal(s.payrollRuns[0],run);
 assert.deepEqual(applyAction(s,'payroll.reopen',action,admin),{id:run.id,start:date,end:date});
 assert.equal(s.payrollRuns.length,0);
 const {reopenedAt,reopenedBy,reopenReason,...archived}=s.payrollReopened[0];
 assert.deepEqual(archived,frozen);
 assert.ok(reopenedAt);
 assert.equal(reopenedBy,admin.email);
 assert.equal(reopenReason,action.reason);
 assert.equal(visibleState(s,'admin',admin.permissions).payrollReopened,undefined);
 assert.throws(()=>approve(s,before),/Review the pay period again/);
 staffAction(s,'staff.leave',{...log,description:'Another task'},tech);
 const next=approve(s);
 assert.equal(next.rows[0].shop,4);
 assert.notEqual(next.id,run.id);
 markPayrollPaid(s,{id:next.id,confirmation:'paid'},admin);
 assert.throws(()=>applyAction(s,'payroll.reopen',{...action,id:next.id},admin),/confirmed paid/);
});
test('staff profile time is own-only, while active employee profiles allow audited admin entry',()=>{
 const s=setup();
 assert.throws(()=>staffAction(s,'staff.leave',{...log,employeeEmail:admin.email},tech),/own profile/);
 assert.throws(()=>staffAction(s,'staff.leave',{...log,description:''},tech),/Describe/);
 const shop=staffAction(s,'staff.leave',log,tech);
 assert.equal(staffView(s,tech).time[0].id,shop.id);
 assert.throws(()=>staffAction(s,'staff.leave',log,tech),/Identical/);
 assert.throws(()=>staffAction(s,'staff.timeForEmployee',{...log,employeeEmail:email},{...tech,permissions:[...tech.permissions,'staff.manage']}),/administrator/);
 assert.throws(()=>staffAction(s,'staff.timeForEmployee',{...log,employeeEmail:'disabled@example.com'},admin),/active employee/);
 const pending=staffAction(s,'staff.leave',{date,type:'vacation',quantity:4},tech);
 assert.equal(pending.status,'Pending');
 const approved=staffAction(s,'staff.timeForEmployee',{date,type:'vacation',quantity:4,employeeEmail:email},admin);
 assert.equal(approved.id,pending.id);
 assert.equal(approved.status,'Approved');
 assert.equal(s.staffProfiles[0].vacationHours,26);
 const sick=staffAction(s,'staff.timeForEmployee',{date,type:'sick',quantity:2,employeeEmail:email},admin);
 assert.equal(sick.createdBy,admin.email);
 assert.equal(s.staffProfiles[0].sickHours,8);
 staffAction(s,'staff.timeForEmployee',{date,type:'holiday',quantity:8,employeeEmail:email},admin);
 staffAction(s,'staff.timeForEmployee',{...log,description:'Warehouse intake',employeeEmail:email},admin);
 const row=payrollPreview(s,date,date).rows[0];
 assert.deepEqual([row.pto,row.holiday,row.sick,row.shop],[4,8,2,4]);
 assert.throws(()=>applyAction(s,'payroll.other',log,admin),/My Time/);
 assert.throws(()=>authorizePermission('payroll.other','admin',admin.permissions),/My Time/);
});
