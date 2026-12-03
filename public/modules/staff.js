import {profileLayoutMarkup,profileStudioMenu} from './profile-studio-layout.js';
import {emailIntakePanel} from './mail-intake.js';
import {can, data, esc, f, head, me, modal, practiceMode, render, send, show, table, today} from '../app.js';

import {profileCard, directoryProfile, personalProfileFields, personalProfilePayload, bindProfileEditor} from './staff-profile.js';
import {contributionPanel,contributionCurrency} from './staff-contribution.js';
import {contributionYear,openCompensationProfile,rateLabel} from './staff-contribution-admin.js';
import {businessManagerPanel} from './business-manager.js';
import {profileWeatherCard} from './profile-weather.js';
import {marketFeedCard} from './spend-clock.js';
import {staffPayPeriodPanel} from './staff-pay-period.js';
import {staffWorkspaceTheme} from './staff-workspace-theme.js';

let firstDay='',lastDay='';
const categories={work:'Customer work',travel:'Travel',internal:'Internal work',vacation:'Vacation',sick:'Sick',holiday:'Holiday'};
const number=value=>Number(value || 0).toLocaleString(undefined,{maximumFractionDigits:2});
const inRange=record=>(!firstDay||record.date>=firstDay)&&(!lastDay||record.date<=lastDay);
const ordered=rows=>rows.slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||String(a.type||'').localeCompare(String(b.type||'')));
const action=(key,label,id='')=>`<button type="button" class="secondary" data-staff-action="${key}" data-staff-id="${esc(id)}">${label}</button>`;
function timeLink(row) {
 return row.workorderId?`<button type="button" class="rowlink" data-wo="${esc(row.workorderId)}">${esc(row.workorder)}</button>`:esc(row.workorder);
}
const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const weeklyCell=value=>value===null?'—':number(value)+' h';
function weeklyTimePanel(summary,admin,subject){
 if(!summary)return '';
 return `<section class="panel" aria-labelledby="weeklyTimeHeading">
  <h2 id="weeklyTimeHeading">${subject?esc(subject)+' · last five weeks':'My last five weeks'}</h2>
  <p>${subject?'Live logged time for this employee.':'Live logged time for you only.'} The split is a weekly estimate, not a payroll statement. Running timers and pending time-off requests are not counted.</p>
  ${summary.workweekStart===null?'<p><strong>Workweek not configured.</strong> Dates are grouped Monday–Sunday for now. Ask an administrator to set the first day of your established payroll workweek to see the Regular and Overtime split.</p>':`<p>Weeks start ${esc(weekdays[summary.workweekStart])}. The estimated split uses a 40-worked-hour threshold. Paid time off is listed separately.</p>`}
  ${admin?action('workweek','Set profile workweek'):''}
  ${table(['Week','Worked','Regular','Overtime','PTO','Sick','Holiday','Time status'],summary.rows.map(row=>`<tr>
   <td>${esc(row.start)} to ${esc(row.end)}${row.current?' (current)':''}</td>
   ${['worked','regular','overtime','pto','sick','holiday'].map(key=>`<td>${weeklyCell(row[key])}</td>`).join('')}
   <td>${row.lockedHours?esc(number(row.lockedHours))+' h in a finalized period. ':''}${row.openHours?esc(number(row.openHours))+' h not finalized. ':''}${row.pendingLeave?esc(number(row.pendingLeave))+' h pending leave, excluded. ':''}${row.issues?'One or more time entries need review. ':''}${!row.lockedHours&&!row.openHours&&!row.pendingLeave&&!row.issues?'No logged time.':''}</td>
  </tr>`))}
 </section>`;
}
let refreshing=false, contributionOwner=null, contributionMode='accrual';
function liveMetricNodes(target){
 return target.dataset.profileGrid==='true'?[...target.parentElement.querySelectorAll('[data-profile-metric]')]:[target];
}
function renderLiveMetrics(target,staff,focusMode){
 for(const node of liveMetricNodes(target)){
  node.innerHTML=node.dataset.profileMetric?staffMetricContent(staff,node.dataset.profileMetric):staffLiveContent(staff);
  if(focusMode)node.querySelector?.(`[data-staff-action="contribution-mode"][data-staff-id="${focusMode}"]`)?.focus({preventScroll:true});
 }
}
async function refreshStaffMetrics(){
 const target=document.querySelector('#staffLiveMetrics'), staff=target&&data?.staff;
 if(document.hidden||refreshing||!staff||!can('staff.view')||target.dataset.practice==='true'||liveMetricNodes(target).some(node=>node.querySelector?.('.bci-contribution-help[open]')?.open))return;
 refreshing=true;
 try{
  const response=await fetch('/api/staff-summary',{cache:'no-store'});
  if(data?.staff!==staff||!target.isConnected)return;
  if(response.status===401||response.status===403){liveMetricNodes(target).forEach(node=>node.replaceChildren());return;}
  if(!response.ok)return;
  const next=await response.json();
  if(data?.staff!==staff||!target.isConnected||liveMetricNodes(target).some(node=>node.querySelector?.('.bci-contribution-help[open]')?.open)||next.email!==staff.profile.email||!next.weeklyTime)return;
  if(JSON.stringify([staff.contribution,staff.weeklyTime])===JSON.stringify([next.contribution,next.weeklyTime]))return;
  Object.assign(staff,{contribution:next.contribution,weeklyTime:next.weeklyTime});
  const focused=document.activeElement;
  renderLiveMetrics(target,staff,focused?.dataset.staffAction==='contribution-mode'&&liveMetricNodes(target).some(node=>node.contains?.(focused))?focused.dataset.staffId:null);
 }catch{/* A connection failure should not discard the last loaded summary. */}
 finally{refreshing=false;}
}
function staffMetricContent(staff,id){
 const owner=staff.profile.email+'|'+practiceMode;
 if(owner!==contributionOwner){contributionOwner=owner;contributionMode='accrual';}
 return id==='contribution'?contributionPanel(staff.contribution,staff.projects||[],contributionMode):
  weeklyTimePanel(staff.weeklyTime,Array.isArray(staff.staffProfiles)&&can('staff.manage'));
}
function staffLiveContent(staff){
 return staffMetricContent(staff,'contribution')+staffMetricContent(staff,'weekly');
}
document.addEventListener('visibilitychange',refreshStaffMetrics);
if(typeof setInterval==='function')setInterval(refreshStaffMetrics,30000);

let directoryState=null;
let openDirectoryCards=new Set();
let directoryViewer='';
function accountDirectoryKey(){return [me?.email,me?.role,me?.accessRevision,can('staff.manage'),practiceMode].join('|');}
function employeeDetail(summary){
 const name=summary.profile?.displayName||'Team member';
 const heading=head(name,'Team directory','Employee profile',action('directory-back','← Back to Team Directory')+
  (summary.canRecordTime&&me?.role==='admin'&&can('staff.manage')?action('employee-time','+ Add Time for Employee'):''));
 let privateInfo='';
 if(summary.profile?.email&&me?.role==='admin'&&can('staff.manage')){
  const profile=summary.profile, wages=summary.hourlyWages||[];
  const year=summary.contribution?.bonus?.year;
  const rate=summary.profitShareByYear?.[year];
  privateInfo=`<section class="panel"><h2>Employer access</h2>
   <dl class="bci-staff-legend">
    <div><dt>Sign-in email</dt><dd>${esc(profile.email)}</dd></div>
    <div><dt>Contact email</dt><dd>${esc(profile.contactEmail)}</dd></div>
    <div><dt>Pay scale</dt><dd>${esc(profile.payScale||'Not set')}</dd></div>
    <div><dt>Vacation balance</dt><dd>${number(profile.vacationHours)} h</dd></div>
    <div><dt>Sick time balance</dt><dd>${number(profile.sickHours)} h</dd></div>
    <div><dt>${esc(year||'Current')} profit share</dt><dd>${Number.isFinite(rate)?esc(rate)+'%':'Not explicitly set'}</dd></div>
   </dl>
   ${wages.length?`<h3>Wage history</h3>${table(['Effective','Hourly wage'],wages.map(wage=>`<tr><td>${esc(wage.effectiveDate)}</td><td>$${(wage.hourlyCents/100).toFixed(2)}</td></tr>`))}`:''}
  </section>
  ${contributionPanel(summary.contribution,summary.projects||[],directoryState.mode)}
  ${weeklyTimePanel(summary.weeklyTime,false,name)}
  <section class="panel"><h2>Recent time entries</h2>
   ${table(['Date','Category','Hours','Work order','Project','Status'],ordered(summary.time||[]).slice(0,20).map(row=>`<tr><td>${esc(row.date)}</td><td>${esc(categories[row.type]||row.type)}</td><td>${number(row.quantity)}</td><td>${timeLink(row)}</td><td>${esc(row.project||'')}</td><td>${esc(row.status)}</td></tr>`))}
  </section>
  <section class="panel"><h2>Recent time off</h2>
   ${table(['Date','Category','Hours','Status'],ordered(summary.leave||[]).slice(0,20).map(row=>`<tr><td>${esc(row.date)}</td><td>${esc(categories[row.type]||row.type)}</td><td>${number(row.quantity)}</td><td>${esc(row.status)}</td></tr>`))}
  </section>`;
 }
 return staffWorkspaceTheme(summary.profile?.style,heading+`<section class="panel">${profileCard(summary.profile)}</section>`+privateInfo);
}
async function openDirectoryProfile(id,staff){
 if(practiceMode||!staff.directory?.some(row=>row.id===id))return;
 openDirectoryCards=new Set([...document.querySelectorAll('[data-directory-id][open]')].map(row=>row.dataset.directoryId));
 const selected={id,summary:null,mode:'accrual'};
 directoryState=selected;
 render();
 try{
  const response=await fetch('/api/staff-directory/'+encodeURIComponent(id),{cache:'no-store'});
  if(!response.ok)throw Error('This staff profile is not available.');
  const summary=await response.json();
  if(directoryState!==selected||directoryViewer!==accountDirectoryKey()||!can('staff.view'))return;
  selected.summary=summary;
  if(document.querySelector('#staffDirectoryDetail'))render();
 }catch(error){
  if(directoryState!==selected)return;
  directoryState=null;
  if(document.querySelector('#staffDirectoryDetail')){render();show(error.message,true);}
 }
}

export function staffPage() {
 const staff=data.staff;
 if(!staff)return head('My Time & Profile','Staff','This section is not available in the current session.');
 const viewer=accountDirectoryKey();
 if(viewer!==directoryViewer){directoryViewer=viewer;directoryState=null;openDirectoryCards=new Set();}
 if(directoryState){
  const {summary}=directoryState;
  return `<div id="staffDirectoryDetail">${summary?employeeDetail(summary):head('Opening profile…','Team directory','',action('directory-back','← Back to Team Directory'))}</div>`;
 }
 const profile=staff.profile;
 const entries=ordered(staff.time.filter(inRange));
 const leave=ordered(staff.leave);
 const admin=Array.isArray(staff.staffProfiles);
 const rateYear=contributionYear(staff);
 const totals=Object.fromEntries(Object.keys(categories).map(type=>[type,[...entries,...leave.filter(row=>row.status==='Approved')].filter(e=>e.type===type).reduce((sum,e)=>sum+e.quantity,0)]));
 const heading=head('My Time & Profile','Staff','Review your work orders, record leave or shop time, or start a new internal task.',
  '<div class="gap bci-profile-actions">'+(can('staff.leave')?action('leave','+ Add Time Off or Shop Time'):'')+profileStudioMenu()+(staff.internalAvailable&&can('staff.internal')?action('internal','+ New Internal Work Order'):'')+'</div>');
 const cards={};
 cards.profile=`<section class="panel"><h2>My profile</h2>
   ${profileCard(profile)}
   <p class="bci-staff-private"><strong>Only visible to you and authorized admins:</strong> ${esc(profile.contactEmail||'')} · Pay scale: ${esc(profile.payScale||'Not set')} · Vacation: ${number(profile.vacationHours)} h · Sick: ${number(profile.sickHours)} h</p>
   </section>`;
 cards.intake=practiceMode?'':emailIntakePanel();
 cards.manager=can('businessManager.view')?businessManagerPanel(staff.businessManager,can('businessManager.manage')):'';
 cards.projects=`<section class="panel"><h2>My work orders &amp; projects</h2>
   <div class="bci-staff-totals">
    <div><strong>${number(staff.overview?.workorders)}</strong><span>Work orders</span></div>
    <div><strong>${number(staff.overview?.projects)}</strong><span>Projects</span></div>
   </div>
   ${table(['Project','Work orders','Logged hours'],(staff.projects||[]).map(row=>`<tr><td>${row.id&&can('projects.view')?`<button type="button" class="rowlink" data-staff-action="project" data-staff-id="${esc(row.id)}">${esc(row.name)}</button>`:esc(row.name)}</td><td>${number(row.workorders)}</td><td>${number(row.hours)}</td></tr>`))}
   </section>`;
 cards.payPeriod=staffPayPeriodPanel();
 cards.history=`<details class="panel"><summary>All time by date, including project-only time</summary><form id="myTimeFilter" class="filters">
    ${f('start','Week or pay period start',{type:'date',value:firstDay})}
    ${f('end','Week or pay period end',{type:'date',value:lastDay})}
    <button class="secondary">Filter</button></form>
    <p>${Object.entries(totals).map(([type,hours])=>esc(categories[type])+' '+number(hours)+' h').join(' · ')}</p>
    ${table(['Date','Category','Hours','Work order','Project','Notes','Status'],entries.map(row=>`<tr><td>${esc(row.date)}</td><td>${esc(categories[row.type])}</td><td>${number(row.quantity)}</td><td>${timeLink(row)}</td><td>${esc(row.project||'')}</td><td>${esc(row.note)}</td><td>${esc(row.status)}</td></tr>`))}</details>`;
 cards.leave=`<section class="panel"><h2>Time off</h2>${table(['Date','Category','Hours','Status'],leave.map(row=>`<tr><td>${esc(row.date)}</td><td>${esc(categories[row.type])}</td><td>${number(row.quantity)}</td><td>${esc(row.status)}</td></tr>`))}</section>`;
 cards.directory=`<section class="panel"><h2>Team directory</h2><p>Expand a coworker’s card, then select their photo to open their profile.</p>
   ${staff.directory?.length?`<div class="bci-staff-directory">${staff.directory.map(peer=>directoryProfile(peer,!practiceMode&&openDirectoryCards.has(peer.id))).join('')}</div>`:'<p>No other team profiles are available.</p>'}</section>`;
 cards.teamProfiles=admin?`<section class="panel"><h2>Staff profiles</h2>${table(['Employee','Sign-in','Pay scale','Vacation','Sick',rateYear+' profit share',''],staff.staffProfiles.map(row=>`<tr><td>${esc(row.name)}</td><td>${esc(row.email)}</td><td>${staffPayScaleCell(row)}</td><td>${number(row.vacationHours)} h</td><td>${number(row.sickHours)} h</td><td>${esc(rateLabel(row,rateYear))}</td><td>${can('staff.manage')?action('manage','Edit staff profile',row.email):''}</td></tr>`))}</section>`:'';
 cards.requests=admin?`<section class="panel"><h2>Pending time off</h2>${table(['Employee','Date','Category','Hours',''],staff.requests.map(row=>`<tr><td>${esc(staff.staffProfiles.find(member=>member.email===row.email)?.name||row.email)}</td><td>${esc(row.date)}</td><td>${esc(categories[row.type])}</td><td>${number(row.quantity)}</td><td>${can('staff.leaveReview')?action('review','Review',row.id):''}</td></tr>`))}</section>`:'';
 const marketFeed=!practiceMode&&me?.permissionTestAvailable&&me.role==='admin';
 const sidebar=practiceMode?'':marketFeed?'<aside class="bci-staff-sidebar">'+profileWeatherCard()+marketFeedCard()+'</aside>':profileWeatherCard();
 const live=Object.fromEntries(['contribution','weekly'].map(id=>[id,staffMetricContent(staff,id)]));
 const custom=profileLayoutMarkup({...cards,feeds:sidebar,...Object.fromEntries(Object.entries(live).map(([id,html])=>
  [id,html?`<div data-profile-metric="${id}">${html}</div>`:'' ]))});
 if(custom!==null)return staffWorkspaceTheme(profile.style,heading+'<div class="bci-profile-custom"><span id="staffLiveMetrics" data-profile-grid="true" hidden></span>'+custom+'</div>');
 const content=cards.profile+cards.intake+cards.manager+cards.projects+
  `<div id="staffLiveMetrics" data-practice="${practiceMode?'true':'false'}">${live.contribution+live.weekly}</div>`+
  cards.payPeriod+cards.history+cards.leave+cards.directory+cards.teamProfiles+cards.requests;
 return staffWorkspaceTheme(profile.style,heading+`<div class="bci-staff-columns${practiceMode?'':' has-weather'}">${sidebar}<div class="bci-staff-primary">${content}</div></div>`);
}
function staffPayScaleCell(row){
 const label=String(row.payScale??'').trim();
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const dated=row.hourlyWages?.find(record=>record.effectiveDate<=date);
 const amount=dated?.hourlyCents??row.payScaleHourlyCents;
 if(!Number.isFinite(amount))return label?esc(label)+' <small>· No hourly rate</small>':'<small>Not set</small>';
 const displayed=contributionCurrency(amount)+' / hr';
 return label&&(dated&&row.payScaleHourlyCents!==amount||row.payScaleHourlyCents==null)?esc(label)+'<br><small>'+esc(displayed)+'</small>':esc(displayed);
}
function profileFields(row,admin) {
 const common=f('name','Name',{required:true,value:row.name})+f('contactEmail','Contact email',{type:'email',required:true,value:row.contactEmail});
 return common+(admin?f('payScale','Pay scale',{value:row.payScale,hint:'Enter an hourly amount such as $31/hr for the Accrual estimate, or use a pay-tier label and set a dated base hourly wage below.'})+
  f('vacationHours','Available vacation hours',{type:'number',required:true,min:0,step:'0.01',value:String(row.vacationHours)})+
  f('sickHours','Available sick hours',{type:'number',required:true,min:0,step:'0.01',value:String(row.sickHours)}):'');
}
document.addEventListener('submit',event=>{
 if(event.target.id!=='myTimeFilter'||!can('staff.view'))return;
 event.preventDefault();
 const values=Object.fromEntries(new FormData(event.target));
 if(values.start&&values.end&&values.end<values.start){
  const input=event.target.elements.end;
  input.setCustomValidity('End date must be on or after the start date');
  input.reportValidity();input.setCustomValidity('');return;
 }
 firstDay=values.start;lastDay=values.end;render();
});
document.addEventListener('click',event=>{
 const button=event.target.closest('[data-staff-action]');
 if(!button||!can('staff.view')||!data.staff)return;
 const id=button.dataset.staffId,staff=data.staff;
 switch(button.dataset.staffAction){
  case 'directory-open': openDirectoryProfile(id,staff);break;
  case 'directory-back': {
   const former=directoryState?.id;
   directoryState=null;render();
   const restored=document.querySelector(`[data-directory-id="${former}"] [data-staff-action="directory-open"]`);
   restored?.focus({preventScroll:true});restored?.scrollIntoView({block:'nearest'});
   break;
  }
  case 'contribution-help': {
   const dialog=button.closest('.panel')?.querySelector('.bci-contribution-help');
   if(!dialog||dialog.open)return;
   dialog.showModal();
   dialog.addEventListener('close',()=>button.focus({preventScroll:true}),{once:true});
   break;
  }
  case 'contribution-mode': {
   if(directoryState?.summary?.contribution?.cash&&button.closest('#staffDirectoryDetail')&&['accrual','cash'].includes(id)){
    directoryState.mode=id;render();document.querySelector(`#staffDirectoryDetail [data-staff-action="contribution-mode"][data-staff-id="${id}"]`)?.focus({preventScroll:true});break;
   }
   const target=button.closest('#staffLiveMetrics')||(button.closest('[data-profile-metric]')?document.querySelector('#staffLiveMetrics'):null);
   if(target&&staff.contribution?.cash&&['accrual','cash'].includes(id)){
    contributionMode=id;renderLiveMetrics(target,staff,id);
   }
   break;
  }
  case 'workweek': if(Array.isArray(staff.staffProfiles)&&can('staff.manage')){
   modal('Set staff profile workweek',f('workweekStart','Established workweek starts',{required:true,value:String(staff.weeklyTime?.workweekStart??''),
    select:[['','Choose a day'],...weekdays.map((day,i)=>[String(i),day])],hint:'Use the first day your payroll already uses. This changes the estimate display only.'}),
    values=>send('staff.manage',{workweekStart:values.workweekStart===''?null:Number(values.workweekStart)}));
  }break;
  case 'profile': if(can('staff.profile')){
   modal('Profile Studio',personalProfileFields(staff.profile),async values=>send('staff.profile',await personalProfilePayload(values)));
   const form=document.querySelector('#actionForm');
   form?.classList.add('bci-profile-editor');
   bindProfileEditor(form,staff.profile);
  }break;
  case 'project': if(can('projects.view')&&staff.projects?.some(row=>String(row.id)===id))document.dispatchEvent(new CustomEvent('bci:open-project',{detail:id}));break;
  case 'manage': {
   const row=staff.staffProfiles?.find(item=>item.email===id);
   if(row&&can('staff.manage'))openCompensationProfile(row,contributionYear(staff),profileFields(row,true));break;
  }
  case 'leave': if(can('staff.leave'))openProfileTime(null);break;
  case 'employee-time': {
   const selected=directoryState;
   if(!practiceMode&&me?.role==='admin'&&can('staff.manage')&&selected?.summary?.canRecordTime&&button.closest('#staffDirectoryDetail'))
    openProfileTime(selected);
   break;
  }
  case 'review': if(can('staff.leaveReview')&&staff.requests?.some(row=>row.id===id))modal('Review time off',
   f('decision','Decision',{required:true,select:[['','Select a decision'],['approve','Approve and record for payroll'],['decline','Decline']]}),
   values=>send('staff.leaveReview',{...values,id}));break;
  case 'internal': if(staff.internalAvailable&&can('staff.internal'))modal('New internal work order',
   f('description','What are you working on?',{required:true,textarea:true,placeholder:'Example: rebuild the parts rack in Truck 2'}),
   async values=>{const order=await send('staff.internal',values);if(order?.id)document.dispatchEvent(new CustomEvent('bci:open-workorder',{detail:order.id}));},
   '<p>Randy Bevins · BCI ELITE ADMIN · Nonbillable</p>');break;
 }
});

export async function refreshDirectoryProfile(){
 const selected=directoryState, viewer=directoryViewer;
 if(!selected||practiceMode||!document.querySelector('#staffDirectoryDetail'))return;
 const response=await fetch('/api/staff-directory/'+encodeURIComponent(selected.id),{cache:'no-store'});
 if(!response.ok)throw Error('Could not refresh this employee profile.');
 const summary=await response.json();
 if(directoryState!==selected||viewer!==accountDirectoryKey()||!document.querySelector('#staffDirectoryDetail'))return;
 selected.summary=summary;render();
}
function openProfileTime(selected){
 const target=selected?.summary?.profile;
 modal(target?'Add time for '+target.displayName:'Add time off or shop time',
  f('type','Time category',{required:true,select:[['','Select a category'],['holiday','Holiday'],['vacation','Vacation / PTO'],['sick','Sick time'],['shop','Shop / office time']]})+
  f('date','Date',{type:'date',required:true,value:today()})+f('quantity','Hours',{type:'number',required:true,min:'0.01',step:'0.01'})+
  f('description','Notes',{textarea:true,hint:'Required for shop or office work. Use an internal work order when you need to track a specific task, and do not enter the same hours twice.'}),
  async values=>{
   if(values.type==='shop'&&!values.description.trim())throw Error('Describe the shop or office work.');
   if(target){
    await send('staff.timeForEmployee',{...values,employeeEmail:target.email});
    try{await refreshDirectoryProfile();}catch{show('Saved. Refresh to see the updated employee profile.',true);}
   }else await send('staff.leave',values);
  },
  target?'<p>Leave you record here is approved and goes straight to payroll. Vacation and sick time use the employee’s available balances.</p>':
   '<p>Holiday, vacation and sick time go to an administrator for approval. Shop and office time are recorded directly as nonbillable payroll hours.</p>');
}
