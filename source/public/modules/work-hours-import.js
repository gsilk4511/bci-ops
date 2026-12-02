import {can,data,esc,f,me,modal,practiceMode,send,wo} from '../app.js';
import {testPermissionsView} from './permission-preview.js';

const grants=['workorders.view','entry.add','staff.manage','payroll.view','payroll.approve'];
const allowed=()=>me?.role==='admin'&&!practiceMode&&!testPermissionsView()&&grants.every(can);
const eligible=order=>Boolean(order?.approvedAt&&!order.closeout&&!order.invoice&&
 !['awaiting-signoff','ready-for-review','reviewed','invoiced','paid','completed','closed'].includes(order.status));
export function importHoursButton(order){
 return allowed()&&eligible(order)?'<button type="button" class="secondary small" data-hours-import="'+esc(order.id)+'">Import Work Hours</button>':'';
}
const hm=m=>Math.floor(m/60)+'h '+String(m%60).padStart(2,'0')+'m';
async function preview(payload){
 const response=await fetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({action:'entry.importHoursPreview',data:payload})});
 const body=await response.json();
 if(!response.ok||!body.ok)throw Error(body.error||'Could not preview the import.');
 return body.result;
}
function open(order){
 if(!allowed()||!eligible(order))return;
 const services=(data.catalog||[]).filter(r=>r.type==='labor'&&/^(h|hr|hour|hours)$/i.test(r.unit)&&r.active!==false&&r.warehouseArchived!==true)
  .sort((a,b)=>a.name.localeCompare(b.name));
 const used=new Set((order.entries||[]).filter(e=>e.type==='labor').map(e=>e.catalogId));
 const selected=used.size===1&&services.some(s=>used.has(s.id))?[...used][0]:services.length===1?services[0].id:'';
 modal('Import Work Hours',
  '<div class="field"><label for="workHoursFile">Work hours JSON</label><input id="workHoursFile" name="hoursFile" type="file" accept=".json,application/json" required></div>'+
  f('catalogId','Hourly service (files without activity tags)',{select:[['','Choose a service'],...services.map(s=>[s.id,s.name])],value:selected})+
  '<button type="button" class="secondary" data-hours-preview>Preview import</button>'+
  '<p class="muted" role="status" data-hours-status></p><div data-hours-output></div>'+
  '<div data-hours-confirm hidden>'+f('confirmation','Type IMPORT to save')+'</div>',
  async values=>{
   if(!reviewed||values.confirmation!=='IMPORT')throw Error('Preview the file and type IMPORT first.');
   await send('entry.importHoursApply',{...reviewed.payload,fingerprint:reviewed.result.fingerprint,confirmation:values.confirmation});
  },
  '<p>Activity-tagged files choose App Development or App Testing automatically.</p><p>Import into <strong>'+esc(order.title)+'</strong>. Import adds internal cost only. These rows are excluded from client invoices and printouts. Locked payroll stays unchanged; those hours appear on this work order as an addendum. Estimates never feed payroll.</p>');
 const form=document.querySelector('#actionForm');
 const picker=form.elements.hoursFile, service=form.elements.catalogId, confirmation=form.elements.confirmation;
 const previewButton=form.querySelector('[data-hours-preview]'), apply=form.querySelector('button[type=submit]');
 const status=form.querySelector('[data-hours-status]'), output=form.querySelector('[data-hours-output]'), confirm=form.querySelector('[data-hours-confirm]');
 let reviewed=null, version=0;
 apply.textContent='Import hours';
 function reset(){
  version++;reviewed=null;apply.hidden=true;apply.disabled=true;confirm.hidden=true;confirmation.required=false;confirmation.value='';
  output.replaceChildren();status.textContent='';
 }
 reset();
 picker.addEventListener('change',reset);service.addEventListener('change',reset);
 previewButton.addEventListener('click',async()=>{
  reset();
  const ticket=version;
  previewButton.disabled=true;
  status.textContent='Checking the file…';
  try{
   const selectedFile=picker.files?.[0];
   if(!selectedFile||selectedFile.size>200000)throw Error('Choose a work hours JSON file under 200 KB.');
   const catalogId=service.value;
   let file;
   try{file=JSON.parse(await selectedFile.text());}catch{throw Error('This file is not valid JSON.');}
   const tagged=Array.isArray(file?.entries)&&file.entries.some(row=>row&&Object.hasOwn(row,'activity'));
   if(!tagged&&!catalogId)throw Error('Choose the hourly service first.');
   const payload={file,workorderId:order.id,...(tagged?{}:{catalogId})};
   const result=await preview(payload);
   if(ticket!==version||!form.isConnected)return;
   const payrollLabel=r=>r.payrollDisposition==='locked-addendum'?'Locked period · journal only':
    r.payrollDisposition==='open'?'Open payroll · will count':'Estimate · journal only';
   status.textContent=result.added?'Preview ready. Nothing has been saved.':'No new entries to save.';
   output.innerHTML='<p><strong>'+esc(result.employeeEmail)+'</strong> · '+esc(result.serviceName)+' · '+esc(result.category)+'</p>'+
    (result.internalHourlyCost!==undefined?'<p>Internal service cost: '+esc(result.internalHourlyCost.toLocaleString('en-US',{style:'currency',currency:'USD'}))+'/hr. Client charge: $0.</p>':'')+
    (result.newServices?.length?'<p>Will create services: '+esc(result.newServices.join(', '))+'.</p>':'')+
    '<p>'+result.added+' new · '+result.duplicates+' already recorded · '+hm(result.minutes)+' new hours. '+
    hm(result.lockedMinutes)+' on locked dates; '+hm(result.openPayrollMinutes)+' will count in open payroll.</p>'+
    (result.basis==='estimate'?'<p>These dates and hours are reconstructed estimates for internal project tracking.</p>':'<p>Only use actual hours for time you have verified. Existing approved payroll stays unchanged.</p>')+
    '<details><summary>View all '+result.rows.length+' rows</summary><ul>'+result.rows.map(r=>'<li><b>'+esc(r.date)+' · '+hm(r.minutes)+' · '+esc(r.serviceName)+'</b> · '+esc(r.note)+' <small class="muted">('+esc(r.status==='duplicate'?'Skip duplicate':payrollLabel(r))+')</small></li>').join('')+'</ul></details>';
   if(result.added){reviewed={payload,result};confirm.hidden=false;confirmation.required=true;apply.hidden=false;apply.disabled=false;}
  }catch(error){if(ticket===version&&form.isConnected)status.textContent=error.message;}
  finally{previewButton.disabled=false;}
 });
}
document.addEventListener('click',event=>{
 const button=event.target.closest?.('[data-hours-import]');
 if(button)open(wo(button.dataset.hoursImport));
});
