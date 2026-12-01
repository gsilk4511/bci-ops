import {createHash,randomUUID} from 'node:crypto';
import {internalOrder} from './project-workflow.js';
import {employeeKey,payrollEntries,validDate} from './payroll.js';
import {staffName} from './staff.js';

export const workHoursGrants=Object.freeze(['workorders.view','entry.add','staff.manage','payroll.view','payroll.approve']);
const dateFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const closed=new Set(['awaiting-signoff','ready-for-review','reviewed','invoiced','paid','completed','closed']);
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const hourUnit=/^(h|hr|hour|hours)$/i;
const safeKey=/^[a-zA-Z0-9_-][a-zA-Z0-9_.:-]{0,100}$/;
const fields=(o,names)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(key=>names.includes(key));
export const appWorkServices=Object.freeze({
 development:{id:'bci-app-development',sku:'BCI-APP-DEV',name:'App Development'},
 testing:{id:'bci-app-testing',sku:'BCI-APP-TEST',name:'App Testing'}
});
const label=value=>String(value??'').trim().replace(/\s+/g,' ').toLowerCase();

// Imports write journal rows only. The payroll disposition is calculated on the
// server; a file cannot set the lock disposition, rate, order or employee role.
export function planWorkHours(state,data,actor,now=new Date()){
 if(actor?.role!=='admin'||!workHoursGrants.every(key=>actor.permissions?.includes(key))||state.meta?.permissionPreview)throw Error('Payroll administrator work-order access required.');
 const order=state.workorders.find(row=>row.id===data.workorderId);
 if(!order||!internalOrder(state,order)||!order.approvedAt||order.closeout||order.invoice||closed.has(order.status)||
   (state.projectInvoices||[]).some(invoice=>invoice.orders?.some(row=>row.id===order.id||row.workorderId===order.id)))
  throw Error('Use a released, open internal work order that has not been invoiced.');
 const doc=data.file;
 if(!fields(doc,['format','batchId','employeeEmail','basis','entries'])||doc.format!=='bci-work-hours-v1'||
   typeof doc.batchId!=='string'||!safeKey.test(doc.batchId)||!['estimate','actual'].includes(doc.basis)||
   !Array.isArray(doc.entries)||doc.entries.length<1||doc.entries.length>250)throw Error('Choose a BCI Work Hours v1 file with 1 to 250 time entries.');
 const email=employeeKey(doc.employeeEmail);
 const people=(state.users||[]).filter(row=>employeeKey(row.email)===email);
 if(!/^[^\s@]+@[^\s@,]+\.[^\s@,.]+$/.test(email)||email.length>254||
    people.length>1||people.some(row=>row.active===false||!['tech','office','admin'].includes(row.role))||
    (!people.length&&email!==employeeKey(actor.email)))
  throw Error('Use a single active Team sign-in email or your own signed-in administrator email.');
 const activityFile=doc.entries.some(row=>row&&Object.hasOwn(row,'activity'));
 const services=new Map();
 if(activityFile){
  for(const [key,def] of Object.entries(appWorkServices)){
   const matches=state.catalog.filter(r=>r.id===def.id||label(r.sku)===label(def.sku)||label(r.name)===label(def.name));
   if(matches.length>1)throw Error('Multiple catalog records match '+def.name+'. Keep one active hourly service.');
   const existing=matches[0];
   if(existing&&(existing.type!=='labor'||!hourUnit.test(existing.unit)||existing.cost!==42||existing.price!==42||existing.warehouseArchived===true||existing.active===false))
    throw Error('Verify '+def.name+' in Services: active hourly labor, $42 base rate and $42 internal cost. The import will not overwrite an existing service.');
   if(!existing&&!actor.permissions.includes('catalog.create'))throw Error('Catalog create access is required to set up '+def.name+'.');
   services.set(key,{record:existing||{...def,type:'labor',unit:'hr',cost:42,price:42,changePrice:42,group:'Labor',createdBy:actor.email},create:!existing});
  }
 }else{
  const service=state.catalog.find(row=>row.id===data.catalogId&&row.type==='labor'&&hourUnit.test(row.unit)&&row.warehouseArchived!==true&&row.active!==false);
  if(!service||!Number.isFinite(service.cost)||service.cost<0)throw Error('Choose an active hourly labor service with a configured internal cost.');
  services.set(null,{record:service,create:false});
 }
 const project=state.projects.find(p=>p.id===order.projectId);
 const today=dateFormat.format(now);
 const keyDate=new Map(),seen=new Set(), incoming=new Set(), direct=new Map(), same=new Map();
 const history=[...state.workorders,...(state.trash||[]).filter(item=>item.kind==='workorder').map(item=>item.record).filter(Boolean)];
 for(const rowOrder of history)for(const row of rowOrder.entries||[]){
  if(row.type!=='labor')continue;
  if(row.hoursImport?.rowId&&employeeKey(row.hoursImport.employeeEmail)===email)
   direct.set(JSON.stringify([row.hoursImport.batchId,row.hoursImport.rowId]),{row,rowOrder});
  const rowEmail=employeeKey(row.employeeAttribution?.email||row.employeeEmail||row.tech);
  if(rowEmail===email||(rowEmail&&!rowEmail.includes('@')&&rowEmail===label(staffName(state,email)))){
   const compare=[row.date,Math.round(row.quantity*60),label(row.description)].join('|');
   if(!same.has(compare))same.set(compare,[]);
   same.get(compare).push(rowOrder.id);
  }
 }
 const existingPay=new Map();
 if(doc.basis==='actual')for(const row of payrollEntries(state)){
  if(employeeKey(row.employeeEmail||row.tech)===email&&['labor','travel','shop','pto','sick','holiday'].includes(row.type)&&Number.isFinite(row.quantity)&&row.quantity>0)
   existingPay.set(row.date,(existingPay.get(row.date)||0)+Math.round(row.quantity*60));
 }
 const rows=doc.entries.map((r,i)=>{
  const error=message=>Error('Row '+(i+1)+': '+message);
  if(!fields(r,['id','date','minutes','note','activity'])||typeof r.id!=='string'||!safeKey.test(r.id)||seen.has(r.id))
   throw error('Use a unique entry ID.');
  seen.add(r.id);
  const activity=activityFile?r.activity:null;
  if(!services.has(activity))throw error('Use development or testing on every row in this activity file.');
  const service=services.get(activity).record;
  let date;try{date=validDate(r.date);}catch{throw error('Use a valid YYYY-MM-DD work date.');}
  if(date<'2000-01-01'||date>today)throw error('The work date cannot be in the future or before 2000.');
  if(!Number.isSafeInteger(r.minutes)||r.minutes<1||r.minutes>1440)throw error('Use 1 to 1,440 whole minutes.');
  const note=typeof r.note==='string'?r.note.trim():'';
  if(!note||note.length>360||/[\x00-\x1f\x7f]/.test(note))throw error('Enter one short work note (up to 360 characters).');
  keyDate.set(date,(keyDate.get(date)||0)+r.minutes);
  if(keyDate.get(date)>1440)throw error('One employee cannot have over 24 hours on a single date in the file.');
  const signature=digest([email,date,r.minutes,note,doc.basis,activity]);
  const exact=direct.get(JSON.stringify([doc.batchId,r.id]));
  if(incoming.has(signature))throw error('This date, duration and note are repeated in this file.');
  incoming.add(signature);
  if(exact&&exact.row.hoursImport.signature!==signature)throw error('This previously imported ID has changed. Do not reuse it for different time.');
  const similar=same.get([date,r.minutes,label(note)].join('|'));
  const status=exact||similar?.length?'duplicate':'add';
  const locked=(state.payrollRuns||[]).filter(period=>date>=period.start&&date<=period.end).map(period=>period.id||period.start).sort();
  const payrollDisposition=locked.length?'locked-addendum':doc.basis==='estimate'?'estimated-project-only':'open';
  if(status==='add'&&payrollDisposition==='open'){
   const quantity=(existingPay.get(date)||0)+r.minutes;existingPay.set(date,quantity);
   if(quantity>1440)throw error('The import plus existing payroll time exceeds 24 hours for this date.');
   if((state.activeClocks||[]).some(clock=>employeeKey(clock.email)===email&&(!clock.workDate||clock.workDate===date)))throw error('Clock out the employee before importing actual time.');
  }
  return {id:r.id,date,minutes:r.minutes,note,status,payrollDisposition,signature,locked,activity,serviceName:service.name};
 });
 const eligible=rows.filter(r=>r.status==='add');
 const tally=disposition=>eligible.filter(r=>r.payrollDisposition===disposition).reduce((n,r)=>n+r.minutes,0);
 const result={orderId:order.id,orderTitle:order.title,employeeEmail:email,basis:doc.basis,serviceName:activityFile?'App Development / App Testing':services.get(null).record.name,
  newServices:[...services.values()].filter(s=>s.create).map(s=>s.record.name),
  category:project?.serviceCategory||'Catalog base rate',
  ...(actor.permissions.includes('finance.view')?{internalHourlyCost:activityFile?42:services.get(null).record.cost}:{}),
  added:eligible.length,duplicates:rows.length-eligible.length,minutes:eligible.reduce((sum,row)=>sum+row.minutes,0),
  lockedMinutes:tally('locked-addendum'),openPayrollMinutes:tally('open'),estimatedMinutes:tally('estimated-project-only'),
  rows:rows.map(({signature,locked,...row})=>row)};
 result.fingerprint=digest([order.id,order.title,project?.serviceCategory,order.pricingProfileId,[...services].map(([k,s])=>[k,s.record.id,s.record.name,s.record.cost,s.record.price,s.create]),
  doc.batchId,email,doc.basis,rows]);
 return {order,services,rows:eligible,summary:result,batchId:doc.batchId,email};
}

export function applyWorkHours(state,data,actor,now=new Date()){
 if(data.confirmation!=='IMPORT')throw Error('Review the file and type IMPORT.');
 const {order,services,rows,summary,batchId,email}=planWorkHours(state,data,actor,now);
 if(!rows.length)return {id:order.id,added:0,duplicates:summary.duplicates,minutes:0};
 if(data.fingerprint!==summary.fingerprint)throw Error('The work order, service, payroll status or file changed. Preview again before importing.');
 const at=now.toISOString();
 for(const {record,create} of services.values())if(create)state.catalog.push(record);
 for(const row of rows){
  const service=services.get(row.activity).record;
  order.entries.push({id:randomUUID(),at,date:row.date,startTime:null,endTime:null,type:'labor',catalogId:service.id,name:service.name,
   quantity:row.minutes/60,unit:service.unit,cost:service.cost,rate:0,changeId:null,tech:staffName(state,email),
   employeeEmail:email,createdBy:actor.email,description:row.note,payrollExcluded:row.payrollDisposition!=='open',
   hoursImport:{batchId,rowId:row.id,employeeEmail:email,signature:row.signature,basis:summary.basis,payrollDisposition:row.payrollDisposition}});
 }
 (state.events??=[]).unshift({id:randomUUID(),at,action:'entry.importHours',reference:order.id,actor:actor.email,
  detail:batchId+' · '+email+' · '+summary.minutes+' minutes · '+summary.lockedMinutes+' locked-period minutes · '+summary.openPayrollMinutes+' open-payroll minutes'});
 return {id:order.id,added:rows.length,duplicates:summary.duplicates,minutes:summary.minutes,
  lockedMinutes:summary.lockedMinutes,openPayrollMinutes:summary.openPayrollMinutes};
}
