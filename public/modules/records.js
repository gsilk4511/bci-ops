// Shared record editor used by Customers, Projects, Work Orders, and Pricing.
// Only allowlisted fields are sent; the server independently checks permissions,
// record links, approval history, and concurrent edits.
import {projectAbbreviationHint, suggestedWorkOrderTags, taggedWorkOrderLabel, workOrderLabel, workOrderTagMax} from './work-order-label.js';
import { data, me, can, esc, f, modal, send, render, show, view, openCatalogEditor, practiceMode, project } from '../app.js';
const kinds={customers:'customer',projects:'project',workorders:'workorder',catalog:'catalog',inventory:'inventory'};
const arrays={customer:'customers',project:'projects',workorder:'workorders',catalog:'catalog',inventory:'inventory'};
let managing='';
const deleteGrant=kind=>!practiceMode&&can(kind+'.delete')&&(kind!=='workorder'||me?.role==='admin');
const editGrant=kind=>!practiceMode&&can(kind+'.update');
const allowedFor=kind=>Boolean(kind)&&(editGrant(kind)||deleteGrant(kind)||kind==='customer'&&(editGrant('contact')||deleteGrant('contact')));
const label=row=>row.name||row.title||row.location||row.id;
const displayLabel=(kind,row)=>kind==='workorder'
 ?taggedWorkOrderLabel(row,project(row.projectId))
 :[row.number,label(row),row.clientName].filter(Boolean).join(' · ');
function records(kind){
 if(kind==='contact')return data.customers.flatMap(c=>(c.contacts||[]).map(contact=>({...contact,customerId:c.id,clientName:c.business||c.name})));
 return data[arrays[kind]]||[];
}
export function recordTools(inline=false){
 const kind=kinds[view];
 if(!allowedFor(kind))return '';
 const button='<button type="button" class="secondary" id="manageRecords">'+(managing===view?'Return to overview':inline?'Manage Records':'Manage records')+'</button>';
 return inline?button:'<div class="actions">'+button+'</div>';
}
export function managingRecords(){return managing===view&&allowedFor(kinds[view]);}
export function recordManager(){
 const kind=kinds[view];
 if(!allowedFor(kind))return '';
 const types=kind==='customer'?'<label>Record type<select id="recordKind">'+
  (editGrant('customer')||deleteGrant('customer')?'<option value="customer">Billing clients</option>':'')+
  (editGrant('contact')||deleteGrant('contact')?'<option value="contact">Job contacts</option>':'')+'</select></label>':'';
 return '<section class="panel"><h2>Manage records</h2><p>Find the record you want to update.</p>'+types+
 '<label>Search<input id="recordSearch" type="search" placeholder="Find a record"></label><div id="recordRows"></div></section>';
}
function showRows(){
 const kind=document.querySelector('#recordKind')?.value||kinds[view];
 const query=document.querySelector('#recordSearch').value.trim().toLowerCase();
 const rows=records(kind).map(row=>({row,display:displayLabel(kind,row)})).filter(({row,display})=>
  display.toLowerCase().includes(query)||(label(row)+' '+(row.number||'')+' '+(row.clientName||'')).toLowerCase().includes(query));
 const deleteAllowed=deleteGrant(kind);
 document.querySelector('#recordRows').innerHTML=
 '<div class="actions">'+(deleteAllowed?'<button type="button" class="danger" id="deleteRecords">Delete selected</button>':'')+'</div>'+
 '<div class="tablewrap"><table><thead><tr><th>'+(deleteAllowed?'<input id="selectRecords" aria-label="Select all visible records" type="checkbox">':'')+'</th><th>Record</th><th>Actions</th></tr></thead><tbody>'+
 rows.map(({row,display})=>'<tr><td>'+(deleteAllowed?'<input class="record-select" type="checkbox" value="'+esc(row.id)+'" aria-label="Select '+esc(kind==='workorder'?display:label(row))+'">':'')+'</td><td>'+esc(display)+
 (kind==='workorder'&&customWorkOrderName(row)?'<div class="muted tiny">'+esc(row.title)+'</div>':'')+'</td><td>'+
 ((kind==='workorder'?canEditWorkOrderRecord(row):editGrant(kind))?'<button class="secondary small" data-record-edit="'+esc(row.id)+'">Edit</button>':'')+'</td></tr>').join('')+'</tbody></table></div>';
 document.querySelector('#selectRecords')?.addEventListener('change',event=>{
  document.querySelectorAll('.record-select').forEach(input=>{input.checked=event.target.checked;});
 });
 document.querySelectorAll('[data-record-edit]').forEach(button=>button.addEventListener('click',()=>editRecord(kind,rows.find(({row})=>row.id===button.dataset.recordEdit)?.row)));
 document.querySelector('#deleteRecords')?.addEventListener('click',()=>{
  const ids=[...document.querySelectorAll('.record-select:checked')].map(input=>input.value);
  if(!ids.length){show('Select at least one record',true);return;}
  if(kind==='contact'&&ids.length>1){show('Delete job contacts individually so the parent client is explicit.',true);return;}
  confirmDelete(kind,rows.map(({row})=>row).filter(row=>ids.includes(row.id)));
 });
}
const canEditWorkOrderRecord=row=>Boolean(row)&&me?.role==='admin'&&editGrant('workorder')&&can('workorders.view');
export const canEditWorkorderDetails=row=>canEditWorkOrderRecord(row)&&
 !row.closeout&&!row.invoice&&!row.billingHidden&&!['invoiced','paid','closed'].includes(row.status);
const workorderScopeLocked=row=>Boolean(row.approval||row.approvedAt||row.entries?.length||row.estimateSource||row.estimateId);
const scheduledOrder=row=>(data.calendar?.orders||[]).some(item=>item.id===row.id&&(item.due||item.crew?.length||item.visits?.length));
const canMoveDraft=row=>row.status==='awaiting-signoff'&&!workorderScopeLocked(row)&&!row.closeoutHistory?.length&&
 !row.entryHistory?.length&&!row.changes?.length&&!row.receipts?.length&&!row.requiredForFinalBilling&&!scheduledOrder(row);
function projectOption(p){return [p.id,[p.number,p.abbreviation,p.name].filter(Boolean).join(' : ')];}
function customWorkOrderName(row){
 const p=project(row.projectId);
 const autoTitle=(p?.number||p?.name)+' · Work Order ';
 const autoNamed=row.workorderNumber?row.title===autoTitle+row.workorderNumber:
  row.title?.startsWith(autoTitle)&&/^[1-9][0-9]*$/.test(row.title.slice(autoTitle.length));
 return Boolean(row.title)&&!autoNamed&&workOrderLabel(row,p)!==row.title;
}
function tagField(value=''){
 return `<div class="field"><label for="f_tag">Work order tag (optional)</label>
 <input id="f_tag" name="tag" maxlength="${workOrderTagMax}" list="recordWorkOrderTags" value="${esc(value)}">
 <datalist id="recordWorkOrderTags">${suggestedWorkOrderTags.map(tag=>`<option value="${esc(tag)}"></option>`).join('')}</datalist>
 <small class="inlinehint">Leave blank to remove the tag.</small></div>`;
}
function editWorkOrderRecord(row){
 if(!canEditWorkOrderRecord(row))return;
 const current=project(row.projectId), customerId=current?.customerId||'';
 const draftInvoice=(data.projectInvoiceDrafts||[]).some(draft=>draft.workorderIds?.includes(row.id));
 const details=canEditWorkorderDetails(row)&&!draftInvoice;
 const movable=details&&!!current&&canMoveDraft(row), editableScope=details&&!workorderScopeLocked(row);
 const projectsFor=id=>data.projects.filter(p=>p.customerId===id&&(!p.closedAt||p.id===row.projectId)).map(projectOption);
 const clientOptions=(data.customers||[]).filter(c=>c.id===customerId||projectsFor(c.id).length).map(c=>[c.id,c.business||c.name]);
 const readOnly=(label,value)=>`<div class="field"><b>${esc(label)}</b><div class="ticket-text">${esc(value||'Not set')}</div></div>`;
 const currentClient=data.customers.find(c=>c.id===customerId);
 const links=movable?f('customerId','Billing client',{required:true,select:clientOptions,value:customerId})+
  f('projectId','Project',{required:true,select:projectsFor(customerId),value:row.projectId,
   hint:'Moving this draft gives it the next work order number on the destination project.'}):
  readOnly('Billing client',currentClient?.business||currentClient?.name)+readOnly('Project',current?projectOption(current)[1]:row.projectId);
 const fields=links+
  (details?f('title','Work order name',{required:true,value:row.title}):readOnly('Work order name',row.title))+tagField(row.tag)+
  (editableScope?f('description','Scope of work',{required:true,textarea:true,value:row.description}):readOnly('Original scope',row.description));
 const guidance=!details?'Only the tag can be changed while this order is closed out or linked to billing.':
  movable?'Change the billing client by picking one of its projects.':'Client and project stay locked after signoff or when the order has work history or bookings.';
 modal('Edit Work Order',fields,values=>{
  const payload={id:row.id,expectedUpdatedAt:row.updatedAt??null};
  if(details&&values.title!==row.title)payload.title=values.title;
  if(editableScope&&values.description!==row.description)payload.description=values.description;
  if(values.tag!==(row.tag||'')){payload.tag=values.tag;payload.expectedTag=row.tag||'';}
  if(movable&&(values.projectId!==row.projectId||values.customerId!==customerId)){
   if(!projectsFor(values.customerId).some(([id])=>id===values.projectId))throw Error('Choose a project for this billing client.');
   payload.projectId=values.projectId;payload.customerId=values.customerId;
  }
  if(Object.keys(payload).length>2)return send('workorder.update',payload);
 },'<p>'+guidance+(details&&!editableScope?' Change signed scope with a change order.':'')+'</p>');
 const form=document.querySelector('#actionForm');
 for(const [name,max] of [['title',250],['description',2000]])if(form?.elements[name])form.elements[name].maxLength=max;
 if(movable&&form){
  const client=form.elements.customerId, destination=form.elements.projectId;
  client.addEventListener('change',()=>{
   const choices=projectsFor(client.value);
   destination.replaceChildren(new Option('Select a project',''),...choices.map(([id,label])=>new Option(label,id)));
   destination.value=client.value===customerId?row.projectId:'';
  });
 }
}
export function editRecord(kind,row){
 if(!row||!editGrant(kind))return;
 if(kind==='workorder')return editWorkOrderRecord(row);
 if(kind==='catalog'){openCatalogEditor(row);return;}
 let fields='';
 if(kind==='customer')fields=f('name','Name',{required:true,value:row.name})+f('business','Business',{value:row.business})+
  f('email','Email',{type:'email',required:true,value:row.email})+f('financeEmail','Finance email',{type:'email',value:row.financeEmail})+
  f('phone','Phone',{required:true,value:row.phone})+f('address','Billing address',{required:true,textarea:true,value:row.address});
 if(kind==='project')fields=f('name','Project name',{required:true,value:row.name})+f('abbreviation','Project abbreviation',{value:row.abbreviation,hint:projectAbbreviationHint})+f('site','Jobsite',{required:true,value:row.site})+f('po','Client PO',{value:row.po});
 if(kind==='contact')fields=f('name','Name',{required:true,value:row.name})+f('phone','Phone',{required:true,value:row.phone})+f('email','Email',{type:'email',value:row.email});
 if(!fields){show('Use Receive Parts or Warehouse → Edit, then select the part to adjust its count.',true);return;}
 modal('Edit '+kind,fields,values=>{
  if(kind==='project'&&!row.abbreviation&&!values.abbreviation?.trim())delete values.abbreviation;
  return send(kind+'.update',{...values,id:row.id,customerId:row.customerId,expectedUpdatedAt:row.updatedAt??null});
 });
}
export function workorderDeleteButton(order){
 return !practiceMode&&deleteGrant('workorder')
  ?'<button class="danger small" data-delete-workorder="'+esc(order.id)+'">Delete Work Order</button>':'';
}
async function confirmWorkorderDelete(rows){
 if(practiceMode||!deleteGrant('workorder'))return;
 try{
  const ids=rows.map(row=>row.id),response=await fetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({action:'workorder.deletePreview',data:{ids}})});
  const body=await response.json();
  if(!response.ok||!body.ok)throw Error(body.error||'Could not review work-order dependencies');
  const plans=body.result;
  const blocked=plans.some(group=>group.blockers.length);
  const summary=plans.map(plan=>'<li><b>'+esc(plan.title)+'</b><br>'+
   esc(plan.entries)+' entries, '+esc(plan.typedTimeEntries??plan.paidTimeEntries)+' time entries, '+esc(plan.receipts)+' receipts, '+esc(plan.tickets)+' tickets, '+
   esc(plan.stockLocations)+' stock locations. '+plan.blockers.map(message=>'<b>'+esc(message)+'</b>').join(' ')+'</li>').join('');
  modal(blocked?'Work order cannot be deleted':'Delete work order',
   '<div class="delete-warning"><ul>'+summary+'</ul></div>'+
   (blocked?'':f('reason','Reason for deletion',{required:true,textarea:true})+f('confirmation','Type delete to continue',{required:true})),
   values=>blocked?undefined:send('workorder.delete',{ids,reason:values.reason,confirmation:values.confirmation,
    revisions:Object.fromEntries(plans.map(plan=>[plan.id,plan.revision]))}),
   blocked?'<p>Resolve these dependencies first. No records will change.</p>':
   '<p>The work order, linked tickets and receipts move to Trash. Inventory is reconciled, and actual time remains in payroll for review.</p>');
  const submit=document.querySelector('#actionForm button[type=submit]');
  submit.textContent=blocked?'Close':'Delete from active records';submit.className=blocked?'secondary':'danger';
  if(!blocked)addCancel();
 }catch(error){show(error.message,true);}
}
document.addEventListener('click',event=>{
 const button=event.target.closest('[data-delete-workorder]');
 if(!button)return;
 const order=data.workorders.find(row=>row.id===button.dataset.deleteWorkorder);
 if(order)void confirmWorkorderDelete([order]);
});
function confirmDelete(kind,rows){
 if(!deleteGrant(kind)||!rows.length)return;
 if(kind==='workorder')return confirmWorkorderDelete(rows);
 modal('Confirm deletion',
 '<div class="delete-warning"><strong>You could get fired if you delete this, be sure you are confident in your decision</strong>'+
 '<p>You selected '+rows.length+' record(s).</p><ul>'+rows.map(row=>'<li>'+esc(label(row))+'</li>').join('')+'</ul>'+
 '<p>These records will move to owner-only Trash. Linked or approved records may block this action.</p></div>'+
 f('reason','Reason for deletion',{required:true,textarea:true}),
 values=>send(kind+'.delete',kind==='contact'?{id:rows[0].id,customerId:rows[0].customerId,reason:values.reason,confirmed:true}:{ids:rows.map(row=>row.id),reason:values.reason,confirmed:true}));
 const button=document.querySelector('#actionForm button[type=submit]');
 button.textContent='Delete '+rows.length+' record(s)';button.className='danger';
 addCancel();
}
function addCancel(){
 const cancel=document.createElement('button');cancel.type='button';cancel.className='secondary';cancel.textContent='Cancel';
 cancel.addEventListener('click',()=>{document.querySelector('#modal').hidden=true;});
 document.querySelector('#actionForm').append(cancel);
}
export function wireRecords(){
 document.querySelector('#manageRecords')?.addEventListener('click',()=>{managing=managing===view?'':view;render();});
 if(!managingRecords()||!document.querySelector('#recordSearch'))return;
 showRows();
 document.querySelector('#recordSearch').addEventListener('input',showRows);
 document.querySelector('#recordKind')?.addEventListener('change',showRows);
}
export function trashPage(){
 return '<section class="panel"><h1>Trash</h1><p>Restore deleted records, or permanently delete reviewed items.</p><div class="tablewrap"><table><thead><tr><th>Record</th><th>Deleted by / date</th><th>Reason</th><th>Actions</th></tr></thead><tbody>'+
 (data.trash||[]).map(item=>'<tr><td>'+esc(item.kind+' · '+label(item.record))+'</td><td>'+esc(item.deletedBy)+'<br>'+esc(item.deletedAt)+'</td><td>'+esc(item.reason)+'</td><td><button class="secondary small" data-trash-restore="'+esc(item.id)+'">Restore</button> <button class="danger small" data-trash-purge="'+esc(item.id)+'">Permanently delete</button></td></tr>').join('')+'</tbody></table></div></section>';
}
export function wireTrash(){
 document.querySelectorAll('[data-trash-restore]').forEach(button=>button.addEventListener('click',async()=>{
  try{button.disabled=true;await send('trash.restore',{ids:[button.dataset.trashRestore]});}catch(error){show(error.message,true);button.disabled=false;}
 }));
 document.querySelectorAll('[data-trash-purge]').forEach(button=>button.addEventListener('click',()=>{
  modal('Permanently delete record','<div class="delete-warning"><strong>You could get fired if you delete this, be sure you are confident in your decision</strong><p>This permanently removes the record from Trash.</p></div>'+
   f('confirmation','Type PERMANENTLY DELETE',{required:true}),values=>send('trash.purge',{ids:[button.dataset.trashPurge],confirmation:values.confirmation}));
  const submit=document.querySelector('#actionForm button[type=submit]');submit.className='danger';submit.textContent='Permanently delete';addCancel();
 }));
}
