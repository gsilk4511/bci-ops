import {workOrderStatusBadge} from './work-order-list-view.js';
import {officeEmailLabel} from './invoice-office-readiness.js';
import {workOrderLabel,taggedWorkOrderLabel} from './work-order-label.js';
import {entryCharge,isTripCharge} from './work-entry-charge.js';
import {delegatedTimeButton} from './delegated-time.js';
import {scheduleButton} from './calendar.js';
import {workOrderTechnicianIcon} from './work-order-technician-icon.js';
import {canEditJournalNote,editOwnTimeButton,workEntryControls,editOrderButton,workorderEditingBar,receiptPanel} from './work-entry.js';
import {workorderDeleteButton} from './records.js';
import {importHoursButton} from './work-hours-import.js';
import {fieldJournal} from './field-journal.js';
// Owns the work order detail presentation.
// Shared state is imported as live bindings from the application shell.
// Write actions still pass through the shared permission-checked API.
import { bill, billingName, can, data, clockPanel, contactLine, customer, empty, esc, fmt, jobContact, me, practiceMode, project, projectLabel, status } from '../app.js';

const journalHours = new Intl.NumberFormat('en-US', {maximumFractionDigits: 2});
function journalDate(value) {
 const date=String(value??'');
 const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
 if(!match)return esc(date||'Not recorded');
 const [,year,month,day]=match;
 return `<time datetime="${date}">${Number(month)}/${Number(day)}/${year.slice(-2)}</time>`;
}
function journalEntries(order,billing) {
 return fieldJournal(order.entries,me?.email,(entry,owned,hidden) => {
  const qty = Number.isFinite(entry.quantity) && /^(hr|hours?)$/i.test(entry.unit ?? '')
   ? journalHours.format(entry.quantity) : entry.quantity;
  const note = entry.journalNote ?? entry.description;
  const technician = entry.employeeAttribution?.email || entry.employeeEmail || entry.tech;
  const editable=canEditJournalNote(order,entry);
  return `<li class="field-journal-entry" data-journal-owned="${owned}" data-journal-note-row${hidden?' hidden':''}>
   <dl class="field-journal-meta">
    <div class="journal-meta-date"><dt>Date:</dt><dd>${journalDate(entry.date)}</dd></div>
    <div class="journal-meta-tech"><dt>Tech:</dt><dd><span class="work-order-tech-identity muted">${workOrderTechnicianIcon(entry.technicianIcon,esc)}<span>${esc(technician)}</span></span></dd></div>
    <div class="journal-meta-qty"><dt>Qty:</dt><dd>${esc(qty)} ${esc(entry.unit)}</dd></div>
    <div class="journal-meta-charge"><dt>Charge:</dt><dd>${fmt(entryCharge(entry))}${entry.sharedTravel?' <small>Shared travel</small>':isTripCharge(entry)?' <small>Base trip</small>':''}</dd></div>
   </dl>
   <div class="field-journal-line"><strong class="field-journal-work">${esc(entry.name)}</strong><span class="ticket-text field-journal-note" data-journal-note-text${note?'':' hidden'}>${esc(note)}</span></div>
   ${entry.hoursImport?'<small class="muted"> · '+(entry.hoursImport.payrollDisposition==='locked-addendum'?'Internal cost only · Locked payroll addendum':entry.payrollExcluded?'Internal cost only · Estimated, not in payroll':'Internal cost only · Imported hours')+'</small>':''}
   ${editable?`<form class="field-journal-note-editor no-print" data-journal-note-editor="${esc(entry.id)}" hidden>
    <textarea rows="2" maxlength="1000" aria-label="Notes for ${esc(entry.name)}, ${esc(entry.date)}"></textarea>
    <button class="primary small" type="submit" hidden>Save</button>
    <p class="field-journal-note-error" data-journal-note-error role="alert" hidden></p>
   </form>`:''}
   ${workEntryControls(order,entry)}
  </li>`;
 },empty,{billing});
}

const canManageCloseout=order=>!practiceMode&&me?.role==='admin'&&can('workorders.view')&&can('workorder.return')&&Boolean(order?.closeout);
function closeoutBlock(order){
 if(order.invoice||order.billingHidden||['invoiced','paid'].includes(order.status))return 'This order is already invoiced. Use the invoice correction process.';
 if((order.entries||[]).some(entry=>['labor','travel'].includes(entry.type)&&entry.payrollLocked))return 'This order includes approved payroll. Use the office payroll correction process.';
 return '';
}
export function canUndoWorkorderCloseout(order){
 return canManageCloseout(order)&&!closeoutBlock(order);
}
const closeoutHelp=order=>canManageCloseout(order)&&closeoutBlock(order)
 ? '<p class="muted tiny no-print">'+esc(closeoutBlock(order))+'</p>':'';
function wChangeButton(order){
 return order.approvedAt&&!order.closeout&&!order.invoice&&can('change.create')?'<button type="button" class="secondary small" data-open="change">Add Change Order</button>':'';
}
function orderActions(order){
 const actions=[
  '<button type="button" class="secondary small" data-open="workorder-print">Print work order</button>',
  editOrderButton(order),
  !practiceMode&&me?.role==='admin'&&can('workorders.view')&&can('workorder.update')?'<button type="button" class="secondary small" data-open="edit-workorder-tag">Edit Work Order Tag</button>':'',
  editOwnTimeButton(order),
  importHoursButton(order),
  can('pricing.profile.assign')&&!order.closeout&&!order.invoice?`<button type="button" class="secondary small" data-assign-price="workorder" data-target="${esc(order.id)}">Assign pricing</button>`:'',
  can('pricing.workorder.correct')?`<button type="button" class="secondary small" data-assign-price="correct" data-target="${esc(order.id)}">Correct pricing</button>`:'',
  wChangeButton(order),
  canUndoWorkorderCloseout(order)?'<button type="button" class="secondary small" data-open="workorder-undo-closeout">Undo Closeout</button>':'',
 ].filter(Boolean).join('');
 const remove=workorderDeleteButton(order);
 return `<div class="workorder-action-menu no-print">
  <button type="button" class="secondary small" data-workorder-actions data-workorder-menu-trigger aria-expanded="false" aria-controls="workorderActionsPanel">Actions <span aria-hidden="true">▾</span></button>
  <div id="workorderActionsPanel" class="workorder-action-panel" hidden>${actions}${remove?`<div class="workorder-action-danger">${remove}</div>`:''}</div>
 </div>`;
}

function changeOrdersPanel(w){return w.changes.length?`<section class="panel"><div class="flex"><h2>Change orders</h2><span class="tag">${w.changes.length} total</span></div>${w.changes.map(co=>`<div class="list-item"><div><b>${esc(co.category.toUpperCase())} • ${esc(co.description)}</b><div class="muted tiny">${co.lines.map(l=>`${l.quantity} × ${l.name}`).join(', ')}</div><div>${fmt(co.estimatedTotal)} T&M estimate • ${status(co.status)}</div>${co.signedBy?`<p>Approved by ${esc(co.signedBy)}${co.signedAt?' · '+esc(new Date(co.signedAt).toLocaleString('en-US',{timeZone:'America/New_York'})):''}</p>`:''}</div>${co.status==='awaiting-signoff'&&can('change.approve')?`<button class="primary small" data-change="${esc(co.id)}">Approve</button>`:co.signatureData?`<img class="signed-image" src="${esc(co.signatureData)}" alt="Signed change order">`:''}</div>`).join('')}</section>`:'';}

const menuAction=(name,label)=>'<button type="button" class="secondary small" data-open="'+name+'">'+label+'</button>';
const billingRead=w=>can('invoices.view')&&can('finance.view')&&!w.billingHidden;
const preparedFor=w=>(data.projectInvoiceDrafts||[]).find(draft=>draft.workorderIds.includes(w.id));

function billingMenu(w){
 const prepared=preparedFor(w);
 const draftAllowed=can('invoice.group')&&billingRead(w);
 const ready=!!w.closeout?.reviewedAt&&!w.invoice&&!w.billingHidden&&!w.internalTask;
 const actions=[
  ready&&prepared&&draftAllowed?menuAction('record-prepared-quickbooks','Record QuickBooks Invoice'):
   ready&&!prepared&&can('invoice.record')?menuAction('invoice','Record QuickBooks Invoice'):'',
  ready&&draftAllowed?menuAction('project-invoice',prepared?'Open BCI Invoice':'Create Project Invoice'):'',
  menuAction('invoice-office-handoff',officeEmailLabel(prepared?.handoff||
   (data.projectInvoices||[]).find(invoice=>invoice.id===w.invoice?.groupId)?.officeHandoff)),
  billingRead(w)?menuAction(w.invoice?.groupId?'project-invoice-print':prepared&&draftAllowed?'prepared-invoice-print':'legacy-print','Print detailed invoice / PDF'):'',
  w.closeout&&!w.closeout.reviewedAt&&can('workorder.review')?menuAction('review','Mark Closeout Reviewed'):'',
  w.invoice&&!w.billingHidden&&w.invoice.status!=='paid'&&can('invoice.pay')?menuAction('payment','Record Payment'):''
 ].filter(Boolean).join('');
 if(!actions)return '';
 return `<div class="workorder-action-menu no-print">
  <button type="button" class="secondary small" data-workorder-billing data-workorder-menu-trigger aria-expanded="false" aria-controls="workorderBillingPanel">Billing <span aria-hidden="true">▾</span></button>
  <div id="workorderBillingPanel" class="workorder-action-panel" hidden>${actions}</div>
 </div>`;
}

function billingSummary(w,b){
 const prepared=preparedFor(w);
 const totals=[['Time',b.labor],['Materials',b.material],['Travel',b.travel],['Total',b.total]];
 return `<section class="workorder-billing-summary" aria-label="Billing summary for the full work order">
  ${totals.map(([label,v])=>`<div class="list-item"><b>${label}</b><b${label==='Total'?' class="lineTotal"':''}>${fmt(v)}</b></div>`).join('')}
  ${can('finance.view')?`<div class="list-item work-order-internal-financial"><span>Direct job cost</span><b>${fmt(b.cost)}</b></div>
   <div class="list-item work-order-internal-financial"><b>Estimated gross profit</b><b>${fmt(b.profit)}</b></div>`:''}
  ${w.billingHidden||w.invoice&&!billingRead(w)?'<p>Invoice details are outside your access scope.</p>':w.invoice?
   `<div class="notice green">QuickBooks #${esc(w.invoice.number)} • ${status(w.invoice.status)} • paid ${fmt(w.invoice.amountPaid)}</div>`:
   prepared?`<div class="notice">${esc(prepared.reference)} · Awaiting QuickBooks invoice number. This work is unbilled.</div>`:''}
 </section>`;
}

function scopePanel(w,p,c){
 const customerContact=contactLine({name:c?.contact||c?.name,phone:c?.phone,email:c?.email});
 return `<section class="panel workorder-scope-panel">
  <div class="flex"><h2>Approved scope</h2>${w.approvedAt||w.approval?'<span class="tag">Signed</span>':''}</div>
  <p class="ticket-text">${esc(w.description)}</p>
  ${!w.approvedAt&&!w.approval?`<div class="notice">No customer signoff yet. The job is locked against work entries.</div>
   ${can('workorder.approve')?'<button class="primary" data-open="approve">Approve Original Scope</button>':''}`:''}
  <dl class="work-scope-details">
   <div><dt>Project</dt><dd>${p?`<button class="rowlink" data-project="${esc(p.id)}">${esc(projectLabel(p))}</button>`:'—'}</dd></div>
   <div><dt>Site</dt><dd>${esc(p?.site||'—')}</dd></div>
   <div><dt>Customer</dt><dd>${esc(billingName(c))}</dd></div>
   <div><dt>Primary contact</dt><dd>${contactLine(jobContact(p))||customerContact||'Unassigned'}</dd></div>
   <div><dt>Billing contact</dt><dd>${esc(c?.contact||c?.name||'—')}</dd></div>
   <div><dt>Client PO</dt><dd>${esc(p?.po||'—')}</dd></div>
  </dl>
 </section>`;
}

function journalPanel(w,b){
 const logging=w.approvedAt&&!w.closeout&&!w.invoice;
 return `<section class="panel workorder-journal-panel">
  <div class="flex"><h2>Original field journal</h2><span class="tag">${w.entries.length} entries</span></div>
  <p class="muted tiny no-print" data-journal-note-hint role="status" hidden></p>
  ${workorderEditingBar(w)}${journalEntries(w,billingSummary(w,b))}
  ${w.closeout?`<div class="notice green">Immutable closeout snapshot captured ${new Date(w.closeout.at).toLocaleString()} by ${esc(w.closeout.submittedBy)}.</div>${closeoutHelp(w)}`:''}
  ${logging?`<div class="actions">${can('entry.add')?'<button class="primary" data-open="log-time">+ Log Time</button><button class="secondary" data-open="log-materials">+ Log Materials</button>':''}
   ${delegatedTimeButton(w)}${can('workorder.close')?'<button class="green" data-open="close">Submit Completed Work Order</button>':''}</div>`:''}
 </section>`;
}

export function detail(w){
 const p=project(w.projectId),c=customer(p?.customerId),b=bill(w),baseLabel=workOrderLabel(w,p),label=taggedWorkOrderLabel(w,p);
 return `<div class="pagehead workorder-detail-head"><div>
  <div class="eyebrow"><button class="rowlink" data-nav="workorders">← Work orders</button> / ${esc(p?projectLabel(p):w.id)}</div>
  <div class="detail-title">${esc(label)}</div>
  ${baseLabel!==w.title&&w.title!==p?.number+' · Work Order '+w.workorderNumber?`<div class="muted tiny">${esc(w.title)}</div>`:''}
  <div class="muted">${esc(billingName(c))} • ${esc(projectLabel(p))} • ${esc(p?.site)}</div>
 </div><div class="gap">${workOrderStatusBadge(w)}${scheduleButton('workorder',w.id)}<div class="workorder-menu-group">${billingMenu(w)}${orderActions(w)}</div></div></div>
 <div class="brandline"></div>
 ${w.correctionRequest?'<div class="notice">Corrections requested · '+esc(w.correctionRequest.note)+'</div>':''}
 <div class="two-panel work-order-detail-columns">
  <div>${journalPanel(w,b)}${receiptPanel(w)}${clockPanel(w)}${changeOrdersPanel(w)}</div>
  <div>${scopePanel(w,p,c)}</div>
 </div>
 <div class="print-only"><h2>Invoice detail — ${esc(w.title)}</h2><p>BCI ELITE | Customer: ${esc(billingName(c))} | Jobsite: ${esc(p?.site)} |
  Project: ${esc(projectLabel(p))}${p?.po?' | Client PO: '+esc(p.po):''}<br>
  Time ${fmt(b.labor)} • Materials ${fmt(b.material)} • Travel ${fmt(b.travel)} • Total ${fmt(b.total)}</p>
  <p>See original work journal and change approvals above. This is a PILOT document, not a tax invoice.</p></div>`;
}
