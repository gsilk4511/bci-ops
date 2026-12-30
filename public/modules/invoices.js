import {checkHelcim,emailHelcimInvoice,openHelcim} from './helcim-checkout.js';
import {entryCharge} from './work-entry-charge.js';
import {readyForProgress} from './project-billing.js';
import {openPreparedInvoice,data,can,esc,fmt,head,table,bill,project,projectLabel,customer,billingName,openProjectInvoice,printDocument,invoiceDocument,modal,f,send,reload,show,practiceMode} from '../app.js';

function recordedInvoices(){
 const groups=new Map();
 for(const order of data.workorders.filter(order=>order.invoice&&!order.billingHidden)){
  const key=order.invoice.groupId||order.id;
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(order);
 }
 return [...groups.values()].map(orders=>{
  const first=orders[0],projectRecord=project(first.projectId),payer=customer(projectRecord?.customerId);
  const snapshot=(data.projectInvoices||[]).find(invoice=>invoice.id===first.invoice.groupId);
  const invoice=snapshot||{number:first.invoice.number,sentAt:first.invoice.sentAt,
   customer:billingName(payer),address:payer?.address,project:projectRecord?.name,projectNumber:projectRecord?.number,po:projectRecord?.po,
   layout:'totals',orders:orders.map(order=>({title:order.title,entries:order.entries,crew:[]}))};
  const total=invoice.orders.flatMap(order=>order.entries).reduce((sum,entry)=>sum+entryCharge(entry),0);
  const paid=orders.reduce((sum,order)=>sum+(order.invoice.amountPaid||0),0);
  return {first:orders.find(w=>w.invoice.status!=='paid')||first,invoice,total:Math.max(0,total-(invoice.depositCredit||0)),paid};
 }).sort((a,b)=>String(b.invoice.sentAt||'').localeCompare(String(a.invoice.sentAt||'')));
}
const control=(action,id,label)=>`<button class="secondary small" data-invoice-action="${action}" data-order="${esc(id)}">${label}</button>`;

function helcimReceipt(order){
 const checkout=!practiceMode&&data.helcim?.invoices?.[order.id];
 const payment=checkout?.transactionId?'Helcim transaction '+checkout.transactionId:
  checkout?.kind==='hosted'&&checkout.status==='paid'?'Paid through Helcim · '+checkout.reference:'';
 const delivery=checkout?.email?.status==='accepted'?'Invoice emailed to '+checkout.email.to:
  checkout?.email?.status==='uncertain'?'Email acceptance unconfirmed':
  checkout?.email?.status==='sending'?'Sending invoice email':'';
 return [payment,delivery].filter(Boolean).map(detail=>'<small class="inlinehint">'+esc(detail)+'</small>').join('');
}

function paymentControls(order){
 if(!can('invoice.pay')||order.invoice.status==='paid')return '';
 const helcim=!practiceMode&&data.helcim;
 const checkout=helcim?.invoices?.[order.id];
 const email=helcim?.customerEmail?.enabled&&checkout?.due>0;
 if(checkout?.kind==='hosted'&&checkout.status==='open'){
  return control('helcim-check',order.id,'Check Helcim payment')+
   (email?control('email-invoice',order.id,checkout.email?.status==='accepted'?'Resend invoice email':'Email invoice with payment link'):'');
 }
 if(checkout?.status==='open'){
  return (helcim.enabled&&Date.now()<checkout.expiresAt?control('helcim',order.id,'Resume Helcim checkout'):'')+
   control('helcim-check',order.id,'Check Helcim payment');
 }
 return (email?control('email-invoice',order.id,'Email invoice with payment link'):'')+
  control('pay',order.id,'Record payment')+
  (helcim?.enabled&&checkout?.due>0?control('helcim',order.id,'Pay '+fmt(checkout.due)+' with Helcim'):'');
}

async function paymentUpdate(result,finished,error){
 try{await reload();}catch{
  show('Refresh the invoice to check its payment status.',true);
  return;
 }
 if(error)return show(error.message,true);
 if(result.status==='paid')return show(result.transactionId?'Helcim payment recorded. Transaction '+result.transactionId:'Helcim payment recorded.');
 if(result.status==='available')return show('The Helcim checkout expired without a payment.');
 if(finished)return show('Helcim reported a payment. Use Check Helcim payment to confirm it before retrying.',true);
 show(result.kind==='hosted'?'Helcim has not marked the invoice paid yet.':'No payment confirmed yet. You can resume the checkout while it is open.');
}

async function helcimAction(button,order){
 button.disabled=true;
 try{
  if(button.dataset.invoiceAction==='helcim-check')await paymentUpdate(await checkHelcim(order.id));
  else await openHelcim(order.id,data.helcim.invoices[order.id].due,paymentUpdate);
 }catch(error){
  try{await reload();}catch{/* Keep the current invoice visible. */}
  show(error.message,true);
 }finally{button.disabled=false;}
}

function openInvoiceEmail(order,invoice){
 const settings=data.helcim?.customerEmail;
 const checkout=data.helcim?.invoices?.[order.id];
 if(!settings?.enabled||!checkout?.due)return;
 const payer=customer(project(order.projectId)?.customerId);
 const sending=checkout.email?.status==='sending'&&Date.now()-checkout.email.at<5*60*1000;
 if(sending)return show('The invoice email is still being sent.');
 const caution=['sending','uncertain'].includes(checkout.email?.status)?
  '<p class="notice">The mail service did not confirm the last send. Verify delivery before resending the same payment link.</p>':'';
 modal('Email invoice '+invoice.number,caution+
  '<p>Attach the invoice PDF and send a Pay Invoice button for '+esc(fmt(checkout.due))+' from '+esc(settings.from)+'.</p>'+
  f('to','Billing email',{type:'email',required:true,value:checkout.email?.to||payer?.email||''}),
  async values=>{
   const result=await emailHelcimInvoice(order.id,{to:values.to,amount:checkout.due,confirmation:'SEND',
    previous:checkout.email?.id,mailRevision:settings.revision});
   try{await reload();}catch{/* The mail provider already accepted the message. */}
   show('Invoice email accepted for '+result.to+'.');
  });
 document.querySelector('#actionForm button[type=submit]').textContent='Send invoice email';
}

export function invoicesPage(){
 const drafts=data.projectInvoiceDrafts||[];
 const preparedIds=new Set(drafts.flatMap(draft=>draft.workorderIds));
 const ready=data.workorders.filter(order=>!preparedIds.has(order.id)&&readyForProgress(project(order.projectId),order));
 const rows=recordedInvoices();
 return head('Invoices','Billing','Prepare invoices, email payment links, and record payments.')+
  (drafts.length?'<section class="panel"><h2>Prepared BCI invoices</h2>'+
   table(['BCI reference','Project','Work orders','Office handoff',''],drafts.map(draft=>`<tr><td>${esc(draft.reference)}</td>
    <td>${esc(projectLabel(project(draft.projectId)))}</td><td>${draft.workorderIds.length}</td>
    <td>${draft.handoff?.status==='accepted'?'Sent':draft.handoff?'Check delivery':'Not sent'}</td>
    <td><button type="button" class="secondary small" data-prepared-invoice="${esc(draft.id)}">Open BCI Invoice</button></td></tr>`))+'</section>':'')+
  '<section class="panel"><h2>Ready to invoice</h2>'+table(['Project','Reviewed work order','Amount',''],ready.map(order=>{
   const parent=project(order.projectId);
   return `<tr><td>${esc(projectLabel(parent))}</td><td>${esc(order.title)}</td><td>${fmt(bill(order).total)}</td><td>${can('invoice.group')?control('create',order.id,'Create invoice'):''}</td></tr>`;
  }))+'</section><section class="panel"><h2>Recorded invoices</h2>'+
  table(['Invoice #','Billing client','Total','Paid','Balance',''],rows.map(({first,invoice,total,paid})=>
   `<tr><td>${esc(invoice.number)}${helcimReceipt(first)}</td><td>${esc(invoice.customer)}</td><td>${fmt(total)}</td><td>${fmt(paid)}</td><td>${fmt((practiceMode?undefined:data.helcim?.invoices?.[first.id]?.due)??Math.max(0,total-paid))}</td>
   <td>${control('print',first.id,'Preview / Print PDF')}${paymentControls(first)}</td></tr>`))+'</section>';
}

document.addEventListener('click',event=>{
 const prepared=event.target.closest('[data-prepared-invoice]');
 if(prepared&&can('invoice.group'))return openPreparedInvoice(prepared.dataset.preparedInvoice);
 const button=event.target.closest('[data-invoice-action]');
 if(!button||!can('invoices.view')||!can('finance.view')||!can('workorders.view'))return;
 const order=data.workorders.find(item=>item.id===button.dataset.order);
 if(!order)return;
 if(button.dataset.invoiceAction==='create'&&can('invoice.group'))return openProjectInvoice(order);
 const row=recordedInvoices().find(item=>item.first.id===order.id);
 if(!row)return;
 if(button.dataset.invoiceAction==='print')return printDocument(invoiceDocument(row.invoice));
 if(button.dataset.invoiceAction==='email-invoice'&&can('invoice.pay')&&!practiceMode)
  return openInvoiceEmail(order,row.invoice);
 if(['helcim','helcim-check'].includes(button.dataset.invoiceAction)&&can('invoice.pay')&&!practiceMode)
  return helcimAction(button,order);
 if(button.dataset.invoiceAction==='pay'&&can('invoice.pay'))return modal('Record QuickBooks payment',
  f('amount','Amount received',{type:'number',step:'0.01',min:0.01,required:true,value:Math.max(0,row.total-row.paid).toFixed(2)}),
  values=>send('invoice.pay',{...values,workorderId:order.id}));
});
