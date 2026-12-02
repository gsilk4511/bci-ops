// Owns the payroll presentation.
// Shared state is imported as live bindings from the application shell.
// Write actions still pass through the shared permission-checked API.
import { can, data, esc, f, head, me, modal, payrollDraft, practiceMode, send, table } from '../app.js';

export function payrollPage(){
 const runs=data.payrollRuns||[];
 return head('Payroll review','Time & payroll','Review individual hours independently of job closeout. Enter shop time and leave in My Time & Profile.')+
  `<section class="panel"><form id="payrollPeriod"><div class="filters">
   ${f('start','Period start',{type:'date',required:true,value:payrollDraft?.start})}
   ${f('end','Period end',{type:'date',required:true,value:payrollDraft?.end})}
   <button class="primary" type="submit">Review period</button></div></form><div id="payrollReview"></div></section>
   <section class="panel"><h2>Approved pay periods</h2>${table(['Period','Scheduled pay date','Approved by','Payment confirmation','Exports'],runs.map(run=>
   `<tr><td>${esc(run.start)} – ${esc(run.end)}</td><td>${esc(run.payDate)}</td><td>${esc(run.approvedBy)}</td><td>${run.paidAt?`Confirmed paid · ${esc(new Date(run.paidAt).toLocaleDateString())}`:
    !practiceMode&&can('payroll.approve')?`<button type="button" class="secondary small" data-mark-payroll-paid="${esc(run.id)}">Mark payroll paid</button>`:'Not confirmed'}</td><td>
   <button class="secondary" data-payroll-csv="${esc(run.id)}">CSV</button> <button class="secondary" data-payroll-print="${esc(run.id)}">Print / PDF</button>
   ${canReopen(run)?`<button type="button" class="secondary small" data-reopen-payroll="${esc(run.id)}">Reopen period</button>`:''}</td></tr>`))}</section>`;
}


document.addEventListener('click',event=>{
 const button=event.target.closest('[data-mark-payroll-paid]');
 if(!button||practiceMode||!can('payroll.view')||!can('payroll.approve'))return;
 const run=(data.payrollRuns||[]).find(row=>row.id===button.dataset.markPayrollPaid);
 if(!run||run.paidAt)return;
 modal('Confirm payroll is already paid',
  '<label><input type="checkbox" name="confirmation" value="paid" required> This payroll period has already been paid outside BCI Operations.</label>',
  values=>send('payroll.markPaid',{id:run.id,confirmation:values.confirmation}),
  `<p>${esc(run.start)} through ${esc(run.end)}. This records confirmation only and does not send a payment.</p>`);
});

const canCorrect=()=>!practiceMode&&me?.role==='admin'&&can('payroll.view')&&can('payroll.approve');
const canReopen=run=>canCorrect()&&!run?.paidAt;
export function payrollCorrectionControls(entry){
 if(!canCorrect()||!['labor','travel'].includes(entry.type)||entry.payrollExcluded)return '';
 const covers=run=>entry.date>=run.start&&entry.date<=run.end;
 const locked=(data.payrollRuns||[]).find(covers);
 if(locked)return locked.paidAt?'<span class="muted tiny">Payroll paid; use a payroll adjustment.</span>':
  '<button type="button" class="secondary small" data-reopen-payroll="'+esc(locked.id)+'">Unlock Payroll</button>';
 return '';
}
export function payrollRelockControls(order){
 if(!canCorrect())return '';
 const dateOfTime=row=>row&&['labor','travel'].includes(row.type)&&!row.payrollExcluded?row.date:'';
 const dates=new Set([...order.entries.map(dateOfTime),...(order.entryHistory||[]).flatMap(row=>[dateOfTime(row.before),dateOfTime(row.after)])]);
 return (data.payrollCorrectionPeriods||[]).filter(run=>[...dates].some(date=>date>=run.start&&date<=run.end))
  .map(run=>'<button type="button" class="secondary small" data-relock-payroll="'+esc(run.id)+'">Review &amp; Relock Payroll · '+esc(run.start)+' to '+esc(run.end)+'</button>').join('');
}
document.addEventListener('click',event=>{
 const button=event.target.closest('[data-reopen-payroll]');
 if(!button)return;
 const run=(data.payrollRuns||[]).find(row=>row.id===button.dataset.reopenPayroll);
 if(!run||!canReopen(run))return;
 modal('Reopen approved pay period',
  f('reason','Reason for the correction',{required:true,textarea:true})+
  '<label><input type="checkbox" name="unpaid" value="unpaid" required> This payroll has not been submitted or paid outside BCI Operations.</label>'+
  f('confirmation','Type REOPEN to confirm',{required:true}),
  async values=>{
   await send('payroll.reopen',{...values,id:run.id});
   const form=document.querySelector('#payrollPeriod');
   if(form){form.elements.start.value=run.start;form.elements.end.value=run.end;}
  },
  `<p><strong>${esc(run.start)} through ${esc(run.end)}</strong>. This unlocks the period for corrections and keeps the original approval in the audit history. Review and approve the period again when done. This does not change QuickBooks.</p>`);
});
