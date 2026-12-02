import {esc,f,me,practiceMode,table} from '../app.js';

const labels={work:'Work',travel:'Travel',shop:'Shop / office',worked:'Total worked',regular:'Regular',overtime:'Overtime',pto:'Vacation / PTO',sick:'Sick',holiday:'Holiday'};
const hours=value=>Number.isFinite(value)?Number(value).toLocaleString(undefined,{maximumFractionDigits:2})+' h':'—';
const controls=(id,label,active)=>`<button type="button" class="secondary" data-pay-period-view="${id}" aria-pressed="${active}">${label}</button>`;
const dateGroup=entry=>entry.date;
const apply=(date,delta)=>new Date(Date.parse(date+'T00:00:00Z')+delta*86400000).toISOString().slice(0,10);
let selected=null, view='preview', key=null;
function contents(result){
 const locked=result.status!=='open';
 const warning=result.issueCount?'<p><strong>Some time entries need payroll review.</strong> Compare the work history with your records.</p>':'';
 if(view==='preview')return `<p>${result.status==='paid'?'Approved payroll snapshot · confirmed paid':locked?'Approved payroll snapshot · locked':'Live payroll preview · not yet locked'}.</p>
  <dl class="bci-staff-legend">${Object.entries(labels).map(([key,label])=>`<div><dt>${label}</dt><dd>${esc(hours(result.totals[key]))}</dd></div>`).join('')}</dl>
  ${locked?'':'<p>Regular and overtime are set in Payroll when the period is approved. Pending requests and running timers are excluded.</p>'}${warning}`;
 const rows=[...result.entries,...result.pendingLeave].sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
 if(!rows.length)return '<p>No time entries in this period.</p>';
 const groups=new Map();
 for(const entry of rows){
  const date=dateGroup(entry);
  if(!groups.has(date))groups.set(date,[]);
  groups.get(date).push(entry);
 }
 return warning+[...groups.entries()].map(([date,entries])=>`<h3>${esc(date)}</h3>${table(['Category','Hours','Work order','Notes and status'],entries.map(row=>
  `<tr><td>${esc(labels[row.type]||row.type)}</td><td>${esc(hours(row.quantity))}</td>
  <td>${row.workorderId?`<button type="button" class="rowlink" data-wo="${esc(row.workorderId)}">${esc(row.workorder)}</button>`:esc(row.workorder||'—')}</td>
  <td>${row.note?esc(row.note)+'<br>':''}<small>${esc(row.status)}${row.counted===false?' · Check this entry':''}</small></td></tr>`))}`).join('');
}
function render(region,result){
 region.setAttribute('aria-busy','false');
 region.innerHTML=`<p><strong>${esc(result.start)} to ${esc(result.end)}</strong></p>
  ${result.inferred?'<p class="muted">'+(result.dateSource==='rolling-fallback'?'No approved payroll periods are available yet. Showing the last 14 days, not an established pay cycle.':'Suggested dates follow the most recent approved payroll cycle.')+' Adjust the dates if your payroll period is different.</p>':''}
  <div role="group" class="actions" aria-label="Choose pay period view">
   ${controls('preview','Payroll Preview',view==='preview')}${controls('history','Work History',view==='history')}
  </div>
  <form id="staffPayPeriodFilter" class="filters">
   ${f('start','Period start',{type:'date',value:result.start,required:true})}
   ${f('end','Period end',{type:'date',value:result.end,required:true})}
   <button type="submit" class="secondary">Show dates</button>
  </form>
  <div class="actions">
   <button type="button" class="secondary small" data-pay-period-nav="previous">Previous period</button>
   <button type="button" class="secondary small" data-pay-period-nav="current">Current period</button>
   ${result.approvedPeriods.length?`<label>Approved period <select data-pay-period-approved><option value="">Select</option>${result.approvedPeriods.map(r=>`<option value="${esc(r.start+'|'+r.end)}">${esc(r.start+' to '+r.end)}</option>`).join('')}</select></label>`:''}
  </div>
  <p class="form-error" data-pay-period-error hidden role="alert"></p>
  <div data-pay-period-content>${contents(result)}</div>`;
}
let sequence=0;
async function load(region,range,silent=false){
 const token=++sequence;
 if(!region?.isConnected||!me?.email||practiceMode)return;
 const requestKey=key;
 if(!silent)region.setAttribute('aria-busy','true');
 const params=range?new URLSearchParams({start:range.start,end:range.end}).toString():'';
 try{
  const response=await fetch('/api/staff-pay-period'+(params?'?'+params:''),{cache:'no-store'});
  const result=await response.json();
  if(token!==sequence||!region.isConnected||key!==requestKey)return;
  if(!response.ok)throw Error(result.error||'Could not load this pay period.');
  if(silent&&selected&&JSON.stringify(selected.result)===JSON.stringify(result))return;
  selected={range,result};render(region,result);
 }catch(error){
  if(silent||token!==sequence||!region.isConnected||key!==requestKey)return;
  region.setAttribute('aria-busy','false');
  const target=region.querySelector('[data-pay-period-error]');
  if(target){target.textContent=error.message;target.hidden=false;}
  else{region.textContent='Could not load your pay period. ';const b=document.createElement('button');b.className='secondary';b.textContent='Try again';b.dataset.payPeriodNav='current';region.append(b);}
 }
}
export function staffPayPeriodPanel(){
 if(practiceMode||!me?.email)return '';
 const nextKey=[me.email,me.role,me.accessRevision,me.permissionTestMode].join('|');
 if(key!==nextKey){key=nextKey;selected=null;view='preview';sequence++;}
 queueMicrotask(()=>{
  const target=document.querySelector('#staffPayPeriodContent');
  if(target?.getAttribute('aria-busy')==='true')load(target,selected?.range);
 });
 return '<section class="panel" aria-labelledby="staffPayPeriodHeading"><h2 id="staffPayPeriodHeading">My pay period</h2><div id="staffPayPeriodContent" aria-busy="true"><p>Loading your pay period…</p></div></section>';
}
document.addEventListener('submit',event=>{
 const form=event.target;
 if(form.id!=='staffPayPeriodFilter')return;
 event.preventDefault();
 load(form.closest('#staffPayPeriodContent'),{start:form.elements.start.value,end:form.elements.end.value});
});
document.addEventListener('change',event=>{
 const target=event.target.closest?.('[data-pay-period-approved]');
 if(!target?.value)return;
 const [start,end]=target.value.split('|');
 load(target.closest('#staffPayPeriodContent'),{start,end});
});
document.addEventListener('click',event=>{
 const b=event.target.closest?.('[data-pay-period-view],[data-pay-period-nav]');
 const region=b?.closest('#staffPayPeriodContent');
 if(!region)return;
 if(b.dataset.payPeriodView&&selected){
  view=b.dataset.payPeriodView;
  for(const tab of region.querySelectorAll('[data-pay-period-view]'))tab.setAttribute('aria-pressed',String(tab.dataset.payPeriodView===view));
  region.querySelector('[data-pay-period-content]').innerHTML=contents(selected.result);
 }else if(b.dataset.payPeriodNav==='current')load(region,null);
 else if(b.dataset.payPeriodNav==='previous'&&selected){
  const current=selected.result;
  const end=apply(current.start,-1);
  const exact=current.approvedPeriods.find(x=>x.start<=end&&end<=x.end);
  const start=apply(current.start,-current.span);
  const overlap=current.approvedPeriods.find(x=>x.end>=start&&x.end<end);
  load(region,exact||{start:overlap?apply(overlap.end,1):start,end});
 }
});

function refreshPeriod(){
 const region=document.querySelector('#staffPayPeriodContent');
 if(document.hidden||!region||!selected||region.getAttribute('aria-busy')==='true'||region.contains(document.activeElement))return;
 const form=region.querySelector('#staffPayPeriodFilter');
 if(!form||form.elements.start.value!==selected.result.start||form.elements.end.value!==selected.result.end)return;
 load(region,selected.range,true);
}
document.addEventListener('visibilitychange',refreshPeriod);
if(typeof setInterval==='function')setInterval(refreshPeriod,30000);
