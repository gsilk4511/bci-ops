import {workOrderLabel} from '../public/modules/work-order-label.js';
import {employeeKey,payrollPreview,validDate} from './payroll.js';
import {attributedEmail,attributedName} from './time-attribution.js';

const dayMs=86400000;
const dateFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const ordinal=date=>Date.parse(date+'T00:00:00Z')/dayMs;
const day=n=>new Date(n*dayMs).toISOString().slice(0,10);
const keys=['work','travel','shop','pto','sick','holiday','worked'];
const emptyTotals=()=>Object.fromEntries(keys.map(k=>[k,0]));
const own=(row,email)=>employeeKey(attributedEmail(row)||attributedName(row))===email;
function ordinaryRow(row){
 const out=Object.fromEntries(keys.map(key=>[key,Number.isFinite(row?.[key])?row[key]:0]));
 return {...out,regular:Number.isFinite(row?.regular)?row.regular:null,overtime:Number.isFinite(row?.overtime)?row.overtime:null};
}

export function staffPayPeriod(state,actor,scoped,{start,end}={},now=new Date()){
 const email=employeeKey(actor?.email);
 if(!email||!actor.permissions?.includes('staff.view'))throw Error('Staff access required');
 const today=dateFormat.format(now), nowDay=ordinal(today);
 const runs=(state.payrollRuns||[]).filter(r=>r.approvedAt&&!Number.isNaN(ordinal(r.start))&&!Number.isNaN(ordinal(r.end))&&r.start<=r.end)
  .slice().sort((a,b)=>b.end.localeCompare(a.end));
 const anchor=runs.find(r=>r.start<=today);
 let dateSource='selected';
 const span=anchor?ordinal(anchor.end)-ordinal(anchor.start)+1:14;
 if(start===undefined&&end===undefined){
  if(anchor){
   if(nowDay<=ordinal(anchor.end)){({start,end}=anchor);dateSource='approved';}
   else{
    const a=ordinal(anchor.end)+1,k=Math.floor((nowDay-a)/span);
    start=day(a+k*span);end=day(a+(k+1)*span-1);dateSource='approved-cadence';
   }
  }else{start=day(nowDay-13);end=today;dateSource='rolling-fallback';}
 }else{
  validDate(start);validDate(end);
  if(ordinal(end)-ordinal(start)>91||start>end||start<'2000-01-01'||ordinal(end)>nowDay+91)throw Error('Choose a valid date range of 92 days or fewer.');
 }
 const approved=runs.find(r=>r.start===start&&r.end===end);
 if(!approved&&runs.some(r=>start<=r.end&&end>=r.start))throw Error('These dates span part of a locked pay period. Select its exact approved dates instead.');
 const permittedOrders=new Set(actor.permissions.includes('workorders.view')?(scoped.workorders||[]).map(w=>w.id):[]);
 const visibleProjects=new Map((scoped.projects||[]).map(p=>[p.id,p]));
 const byEntry=new Map();
 for(const order of state.workorders||[])for(const entry of order.entries||[])
  if(own(entry,email)&&!entry.payrollExcluded)byEntry.set(entry.id,{order,entry});
 const personalLeave=(state.staffLeave||[]).filter(row=>employeeKey(row.email)===email&&row.status==='Pending'&&row.date>=start&&row.date<=end)
  .map(row=>({id:row.id,date:row.date,type:row.type==='vacation'?'pto':row.type,quantity:row.quantity,status:'Pending · not counted'}));
 let totals=emptyTotals(),rows,issueCount=0;
 if(approved){
  totals=ordinaryRow((approved.rows||[]).find(row=>employeeKey(row.key)===email));
  rows=(approved.entries||[]).filter(row=>!row.payrollExcluded&&own(row,email));
 }else{
  const personal={...state,workorders:(state.workorders||[]).map(w=>({...w,entries:(w.entries||[]).filter(e=>own(e,email))})),
   payrollOther:(state.payrollOther||[]).filter(e=>own(e,email))};
  const live=payrollPreview(personal,start,end);
  totals=ordinaryRow(live.rows.find(row=>row.key===email));
  rows=live.entries;issueCount=live.issues.length;
 }
 const entries=rows.map(row=>{
  const source=byEntry.get(row.id);
  const order=source?.order;
  const visible=!!order&&permittedOrders.has(order.id);
  const category=row.type==='labor'?'work':row.type;
  const payrollCategory=['work','travel','shop','pto','sick','holiday'].includes(category);
  return {id:row.id,date:row.date,type:category,quantity:Number.isFinite(row.quantity)?row.quantity:null,
   startTime:row.startTime||null,endTime:row.endTime||null,
   workorderId:visible?order.id:null,workorder:visible?workOrderLabel(order,visibleProjects.get(order.projectId)):category==='work'||category==='travel'?'Work order':'',
   note:String(row.description||'').slice(0,1000),
   counted:payrollCategory&&Number.isFinite(row.quantity)&&row.quantity>0&&(!row.unit||/^(hr|hour|hours|h)$/i.test(row.unit)),
   status:approved?'Locked payroll':visible&&order?.closeout?.reviewedAt?'Reviewed':visible&&order?.closeout?'Submitted':'Logged'};
 }).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||(a.startTime||'').localeCompare(b.startTime||'')||String(a.id).localeCompare(String(b.id)));
 return {start,end,today,dateSource,inferred:dateSource!=='selected'&&dateSource!=='approved',span,status:approved?(approved.paidAt?'paid':'locked'):'open',totals,entries,issueCount,pendingLeave:personalLeave,
  approvedPeriods:runs.slice(0,36).map(r=>({start:r.start,end:r.end}))};
}
