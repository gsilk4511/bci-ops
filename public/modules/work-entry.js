import {canEditWorkorderDetails} from './records.js';
import {payrollCorrectionControls,payrollRelockControls} from './payroll.js';
import {ownsJournalNote} from './journal-note-owner.js';
import {travelEntryFields,bindTravelEntryFields,travelEntryPayload} from './travel-entry-fields.js';
import {data,me,can,esc,f,modal,send,render,show,practiceMode,wo} from '../app.js';

export const receiptPicker=()=>'<div class="field"><label for="workReceiptPhoto">Receipt photo</label><input id="workReceiptPhoto" name="receiptPhoto" type="file" accept="image/*" capture="environment"><p class="tiny muted">Take a photo or select an existing photo. Check that the text is readable.</p></div>';
export async function receiptPayload(file, uploadId){
 if(!(file?.size>0))return null;
 if(file.size>30000000)throw Error('Choose a photo under 30 MB');
 let image;
 try{image=await createImageBitmap(file);}
 catch{throw Error('This photo format will not open. Try the camera again or choose a JPEG or PNG.');}
 try{
  const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d');
  const attempts=[[1600,.8],[1400,.72],[1280,.67],[1040,.62]];
  for(const [size,quality] of attempts){
   const scale=Math.min(1,size/Math.max(image.width,image.height));
   canvas.width=Math.max(1,Math.round(image.width*scale));
   canvas.height=Math.max(1,Math.round(image.height*scale));
   ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
   ctx.drawImage(image,0,0,canvas.width,canvas.height);
   const content=canvas.toDataURL('image/jpeg',quality).split(',')[1];
   if(content&&content.length<=320000)return {content,uploadId};
  }
  throw Error('Could not fit the photo. Crop the image to the receipt and try again.');
 }finally{image.close();}
}
const entryOwner=(entry)=>Boolean(me?.email)&&String(entry.employeeAttribution?.email||entry.employeeEmail||entry.tech||'').trim().toLowerCase()===me.email.trim().toLowerCase();
const entryAvailable=(order,entry)=>!practiceMode&&can('workorders.view')&&!order.invoice&&!order.billingHidden&&!['invoiced','paid'].includes(order.status)&&Boolean(order.approvedAt)&&
 (me?.role==='admin'||can('entry.manage')||entryOwner(entry))&&!entry.payrollLocked&&!entry.hoursImport;
const isTime=entry=>['labor','travel'].includes(entry.type);
const isAdmin=()=>!practiceMode&&me?.role==='admin';
const canEditOwnTime=(order,entry)=>isTime(entry)&&entryOwner(entry)&&entryAvailable(order,entry)&&can('entry.update');
const canAdminNote=(order,entry)=>isAdmin()&&can('entry.update')&&can('workorders.view')&&order.approvedAt&&isTime(entry);
export const canEditJournalNote=(order,entry)=>!practiceMode&&can('workorders.view')&&can('entry.update')&&Boolean(order.approvedAt)&&
 isTime(entry)&&entryOwner(entry)&&ownsJournalNote(entry,me?.email);
export const editOwnTimeButton=order=>order.entries.some(entry=>canEditOwnTime(order,entry)||canEditJournalNote(order,entry))?
 '<button type="button" class="secondary small" data-journal-note-mode aria-pressed="false">Edit Time</button>':'';
export const canEditEntry=(order,entry)=>entryAvailable(order,entry)&&can('entry.update');
export const canRemoveEntry=(order,entry)=>entryAvailable(order,entry)&&can('entry.remove');
let editingOrder=null;
export const entryEditing=order=>editingOrder===order.id;
const anyEntryAction=order=>order.entries.some(entry=>canEditEntry(order,entry)||canRemoveEntry(order,entry));
const canEnterEdit=order=>isAdmin()&&!order.invoice&&!order.billingHidden&&!['invoiced','paid'].includes(order.status)&&(canEditWorkorderDetails(order)||anyEntryAction(order)||order.entries.some(entry=>canAdminNote(order,entry)));
export function workorderEditingBar(order){
 if(!entryEditing(order)||!canEnterEdit(order))return '';
 return '<div class="notice no-print" data-workorder-editing tabindex="-1"><b>Editing work order</b><p>'+
  (anyEntryAction(order)?'Use Edit beside a journal entry to correct its service, time, quantity or notes.':'Locked hours require Unlock Payroll. Notes can be edited without changing payroll.')+
  '</p><div class="actions">'+(canEditWorkorderDetails(order)?'<button type="button" class="secondary small" data-open="edit-workorder-details">Edit Work Order Details</button>':'')+
  '<button type="button" class="secondary small" data-entry-mode="'+esc(order.id)+'">Done editing</button></div></div>';
}
export function editOrderButton(order){
 if(!canEnterEdit(order))return '';
 return '<button class="secondary small" data-entry-mode="'+esc(order.id)+'">'+(entryEditing(order)?'Done editing':'Edit Work Order')+'</button>';
}
export function workEntryControls(order,entry,active=entryEditing(order)){
 const target=' data-workorder-id="'+esc(order.id)+'"';
 const ownTime=canEditOwnTime(order,entry)?'<div data-own-time-wrap hidden><button type="button" class="secondary small"'+target+' data-own-time-edit="'+esc(entry.id)+'">Edit hours or date</button></div>':'';
 if(!active||!isAdmin())return ownTime;
 const edit=canEditEntry(order,entry)?'<button class="secondary small"'+target+' data-entry-edit="'+esc(entry.id)+'">Edit entry</button>':
  canAdminNote(order,entry)?'<button class="secondary small"'+target+' data-admin-entry-note="'+esc(entry.id)+'">Edit note</button>':'';
 const remove=canRemoveEntry(order,entry)?'<button class="danger small" aria-label="Remove journal entry"'+target+' data-entry-remove="'+esc(entry.id)+'">×</button>':'';
 return ownTime+((edit||remove)?'<div class="actions">'+edit+remove+payrollCorrectionControls(entry)+'</div>':'');
}
function editAdminNote(order,entry){
 return modal('Edit work-order note',f('note','Journal note',{textarea:true,required:true,value:entry.journalNote??entry.description}),
  patch=>send('entry.editAdminNote',{...patch,workorderId:order.id,entryId:entry.id,revision:entry.journalNoteRevision||''}),
  '<p>This changes the journal note only. Approved payroll and invoices are not changed.</p>');
}
function editEntry(order,entry,ownTime=false){
 const scoped=order.changes?.find(change=>change.id===entry.changeId);
 const part=entry.type==='material';
 const available=data.catalog.filter(item=>item.type===entry.type&&(
  item.id===entry.catalogId||(
   (!part||item.warehouseArchived!==true)&&(item.type==='travel'||!item.needsPricing||order.effectivePricing?.id||scoped?.lines?.some(line=>line.catalogId===item.id))&&
   (part||/^(hr|hour|hours|h)$/i.test(item.unit))&&(!entry.changeId||scoped?.lines?.some(line=>line.catalogId===item.id))
  )));
 if(!available.some(item=>item.id===entry.catalogId))available.unshift({id:entry.catalogId,name:entry.name});
 available.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:'base'}));
 const values=ownTime||part&&entry.changeId?'':f('catalogId',part?'Part':'Service type',{
  select:available.map(item=>[item.id,item.name]),required:true,value:entry.catalogId
 });
 const timed=entry.startTime&&entry.endTime;
 const quantity=timed?'<div class="grid2">'+f('startTime','Start',{type:'time',required:true,value:entry.startTime})+
  f('endTime','End',{type:'time',required:true,value:entry.endTime})+'</div>':
  f('quantity',entry.type==='material'?'Quantity':'Hours',{type:'number',min:0.001,step:'any',value:entry.quantity,required:true});
 modal(ownTime?'Edit my time':'Edit work-order entry',values+f('date','Date',{type:'date',required:true,value:entry.date})+quantity+
  (entry.type==='travel'&&!ownTime?travelEntryFields(f,entry):'')+
  f('description',entry.type==='material'?'Notes':'What did you work on?',{textarea:true,required:entry.type!=='material',value:entry.journalNote??entry.description}),
  patch=>send(ownTime?'entry.editOwnTime':'entry.update',{...patch,...(entry.type==='travel'&&!ownTime?travelEntryPayload(patch):{}),workorderId:order.id,entryId:entry.id,revision:entry.revision||''}),
  ownTime?'<p>Update your own hours and notes. Changes to reviewed time send the work order back for review.</p>':'<p>Changing the service uses its applicable rate and keeps the recorded hours unless you edit them. Changes affect work-order totals. A submitted work order will be reviewed again.</p>');
 if(entry.type==='travel'&&!ownTime)bindTravelEntryFields(document.querySelector('#actionForm'),{isTravel:()=>true,hasSignedRate:()=>!!scoped});
}
function removeEntry(order,entry){
 modal('Remove work-order entry',f('reason','Why is this entry wrong?',{required:true,textarea:true}),
  values=>send('entry.remove',{...values,workorderId:order.id,entryId:entry.id,revision:entry.revision||'',confirmation:'remove'}),
  '<div class="notice">'+esc(entry.name)+' · '+esc(entry.date)+' · '+esc(entry.quantity)+' '+esc(entry.unit)+
  '. Remove only entries that should not be counted. If the hours were worked, correct them instead.</div>');
 const submit=document.querySelector('#actionForm button[type=submit]');
 submit.className='danger';submit.textContent='Remove entry';
}
export function receiptPanel(order){
 const read=can('receipt.read'),add=can('receipt.add')&&order.approvedAt;
 if(practiceMode||!can('workorders.view')||!read&&!add)return '';
 const images=read?(order.receipts||[]):[];
 return '<section class="panel"><div class="flex"><h2>Receipts</h2>'+
  (add?'<button class="secondary small" data-receipt-add="'+esc(order.id)+'">+ Add Receipt</button>':'')+'</div>'+
  (images.length?images.map(file=>'<div class="list-item"><div><b>'+esc(file.name)+
  '</b><div class="muted tiny">'+esc(file.uploadedName||'')+' · '+esc(String(file.uploadedAt||'').slice(0,10))+
  (file.entryId?' · '+esc(order.entries.find(entry=>entry.id===file.entryId)?.name||'Material entry'):'')+
  '</div></div><button class="rowlink" data-receipt-view="'+esc(file.id)+'" data-workorder-id="'+esc(order.id)+'">View photo</button></div>').join(''):
  read?'<p class="muted">No receipt photos recorded.</p>':'')+'</section>';
}
function addReceipt(order){
 const material=order.entries.filter(entry=>entry.type==='material'&&(me?.role==='admin'||can('entry.manage')||entryOwner(entry)));
 const selected=material.length?f('entryId','Attach to',{select:[['','Work order'],...material.map(entry=>[entry.id,entry.name+' · '+entry.date])] }):'';
 const uploadId=crypto.randomUUID();
 modal('Add receipt photo',selected+receiptPicker(),async values=>{
  const photo=await receiptPayload(values.receiptPhoto,uploadId);
  if(!photo)throw Error('Take or select a receipt photo');
  await send('receipt.add',{...photo,workorderId:order.id,entryId:values.entryId||null});
 });
}
export async function readReceiptPhoto(action,payload){
 try{
  const response=await fetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,data:payload})});
  const file=await response.json();
  if(!response.ok||!file.ok)throw Error(file.error||'Could not open receipt');
  const {name,mime,content}=file.result;
  if(!['image/jpeg','image/png'].includes(mime)||typeof content!=='string'||content.length>320000||!(/^[A-Za-z0-9+/]+={0,2}$/).test(content))throw Error('Receipt photo could not be displayed');
  modal(name||'Receipt photo','<img class="bci-receipt-photo" src="data:'+mime+';base64,'+content+'" alt="Receipt photo">',()=>{});
  document.querySelector('#actionForm button[type=submit]').textContent='Close';
 }catch(error){show(error.message,true);}
}
function viewReceipt(order,id){return readReceiptPhoto('receipt.read',{workorderId:order.id,id});}
document.addEventListener('click',event=>{
 const button=event.target.closest('[data-entry-mode],[data-entry-edit],[data-entry-remove],[data-receipt-add],[data-receipt-view],[data-own-time-edit],[data-admin-entry-note]');
 if(!button||practiceMode)return;
 const order=wo(button.dataset.entryMode||button.dataset.workorderId||button.dataset.receiptAdd);
 if(!order)return;
 if(button.dataset.entryMode){
  if(!canEnterEdit(order))return;
  editingOrder=entryEditing(order)?null:order.id;
  render();
  const target=document.querySelector(editingOrder?'[data-workorder-editing]':'[data-workorder-actions]');
  target?.scrollIntoView?.({block:'nearest'});target?.focus?.({preventScroll:true});
  return;
 }
 if(button.dataset.receiptAdd&&can('workorders.view')&&can('receipt.add')&&order.approvedAt)return addReceipt(order);
 if(button.dataset.receiptView&&can('workorders.view')&&can('receipt.read'))return viewReceipt(order,button.dataset.receiptView);
 const entry=order.entries.find(row=>row.id===(button.dataset.entryEdit||button.dataset.entryRemove||button.dataset.ownTimeEdit||button.dataset.adminEntryNote));
 if(!entry)return;
 if(button.dataset.ownTimeEdit&&button.closest('[data-own-time-wrap]:not([hidden])')&&canEditOwnTime(order,entry))return editEntry(order,entry,true);
 if(!entryEditing(order)||!isAdmin())return;
 if(button.dataset.adminEntryNote&&canAdminNote(order,entry))return editAdminNote(order,entry);
 if(button.dataset.entryEdit&&canEditEntry(order,entry))return editEntry(order,entry);
 if(button.dataset.entryRemove&&canRemoveEntry(order,entry))return removeEntry(order,entry);
});
