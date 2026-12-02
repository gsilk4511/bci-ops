import test from 'node:test';
import assert from 'node:assert/strict';
import {payrollDocument} from '../public/modules/payroll-document.js';
import {visibleState} from '../Models/visibility.js';
import {seed} from '../Models/lib.js';

const user='tech@example.com';
const payroll={
 start:'2026-11-15',end:'2026-11-28',payDate:'2026-12-03',approvedBy:'admin@example.com',
 rows:[{key:user,employee:user,regular:80,overtime:5,pto:0,sick:0,holiday:16},
  {key:'legacy@example.com',employee:'Legacy label',regular:31.12,overtime:0,holiday:8}],
 entries:[{date:'2026-11-23',tech:user,employeeEmail:user,projectNumber:'24-048',job:'24-048 · Work Order 2',type:'labor',quantity:3,description:'private journal note'},
  {date:'2026-11-21',tech:'Legacy <Name>',type:'holiday',quantity:8}]
};
test('compact approved payroll prints totals first and preserves each supporting entry without journal notes',()=>{
 const original=structuredClone(payroll);
 const html=payrollDocument(payroll,[{email:user,name:'John & Jane'}]);
 assert.ok(html.indexOf('Total hours by category')<html.indexOf('Supporting time entries'));
 assert.match(html,/111\.12<\/td><td>5\.00/);
 assert.match(html,/John &amp; Jane/);
 assert.match(html,/Legacy label/);
 assert.match(html,/Legacy &lt;Name&gt;/);
 assert.match(html,/24-048 WO 2/);
 assert.match(html,/\(2\)/);
 assert.ok(html.indexOf('Nov 21<')<html.indexOf('Nov 23<'));
 assert.doesNotMatch(html,/24-048 ·|private journal note|tech@example\.com/);
 assert.deepEqual(payroll,original);
 assert.match(payrollDocument({...payroll,start:'2025-12-29',end:'2026-01-04',entries:[]}),/Dec 29, 2025 to Jan 4, 2026/);
});
test('print labels contain only names tied to approved payroll visible to an authorized viewer',()=>{
 const s=seed();s.payrollRuns=[payroll];
 s.users=[{email:user,name:'Tech Team'},{email:'unlisted@example.com',name:'Unlisted'}];
 s.staffProfiles=[{email:user,name:'Tech Profile',payScaleHourlyCents:4200},{email:payroll.approvedBy,name:'Approver'}];
 const filtered=visibleState(s,'office',['payroll.view']);
 assert.deepEqual(filtered.payrollNames,[{email:user,name:'Tech Profile'},{email:payroll.approvedBy,name:'Approver'}]);
 assert.deepEqual(filtered.payrollRuns,[payroll]);
 assert.equal(filtered.staffProfiles,undefined);
 const denied=visibleState(s,'admin',[]);
 assert.equal(denied.payrollNames,undefined);
 assert.equal(denied.payrollRuns,undefined);
});
