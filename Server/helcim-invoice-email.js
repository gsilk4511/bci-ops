import {randomUUID} from 'node:crypto';
import {invoicePaymentAccount,recordInvoicePayment} from '../Models/lib.js';
import {printMoney} from './print-pdf-layout.js';
import {MailNotSubmitted} from './m365-document-mail.js';
import {renderPreparedInvoice} from './invoice-packet-pdf.js';
import {mailAddress} from './work-order-mail.js';

const sendingWindow=5*60*1000;
const escapeHtml=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const safeLine=value=>String(value).replace(/[\x00-\x1f\x7f]/g,' ').trim();
const paymentFor=(state,key)=>state.helcimCheckouts?.findLast(row=>row.invoiceKey===key);

export function hostedInvoiceOrigin(value){
 if(typeof value!=='string')return null;
 const match=/^https:\/\/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.myhelcim\.com)\/?$/i.exec(value.trim());
 return match?'https://'+match[1].toLowerCase():null;
}

function customerDocument(state,account){
 const order=account.order;
 const project=state.projects.find(row=>row.id===order.projectId);
 const customer=state.customers.find(row=>row.id===project?.customerId);
 const saved=state.projectInvoices?.find(row=>row.id===order.invoice.groupId);
 if(!customer||order.invoice.groupId&&!saved)throw Error('The invoice or billing client is unavailable.');
 const snapshot=saved||{layout:'totals',customer:customer.business||customer.name,address:customer.address,
  project:project.name,projectNumber:project.number,po:project.po,depositCredit:order.invoice.depositCredit,
  orders:[{title:order.title,entries:order.entries}]};
 return {reference:safeLine(order.invoice.number),snapshot};
}

const logoContentId='bci-elite-logo';

export function customerInvoiceMessage(reference,due,paymentLink,{showLogo=false}={}){
 const amount=printMoney.format(due);
 const number=escapeHtml(reference);
 const link=escapeHtml(paymentLink);
 const logo=showLogo?`<td width="62" valign="middle" style="padding-right:14px;"><img src="cid:${logoContentId}" width="62" height="62" alt="BCI Elite logo" style="display:block;border:0;width:62px;height:62px;"></td>`:'';
 const message=`Your invoice is ready

Invoice ${reference}
Balance due ${amount}

Pay invoice securely through Helcim
${paymentLink}

The invoice PDF is attached for your records.

Thank you,
BCI Elite
Bevins Cable Integrations LLC`;
 const html=`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>BCI Elite invoice ${number}</title></head>
<body style="margin:0;padding:0;background-color:#edf1ed;font-family:Arial,Helvetica,sans-serif;color:#152923;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#edf1ed" style="width:100%;background-color:#edf1ed;">
 <tr><td align="center" style="padding:24px 12px;">
  <!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="width:100%;max-width:560px;background-color:#ffffff;border:1px solid #cfdad1;border-radius:14px;">
   <tr><td style="padding:20px 24px;border-top:5px solid #24614c;">
    <table role="presentation" cellspacing="0" cellpadding="0"><tr>
     ${logo}<td valign="middle" style="font-size:22px;line-height:28px;font-weight:bold;color:#152923;">BCI Elite</td>
    </tr></table>
   </td></tr>
   <tr><td style="padding:0 24px 24px;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#e6f0e9" style="width:100%;background-color:#e6f0e9;border-radius:10px;">
     <tr><td style="padding:22px 18px;">
      <h1 style="margin:0 0 6px;font-size:24px;line-height:30px;color:#152923;">Your invoice is ready</h1>
      <p style="margin:0 0 17px;font-size:14px;line-height:20px;color:#334e43;">Invoice ${number}</p>
      <p style="margin:0;font-size:14px;line-height:20px;font-weight:bold;color:#334e43;">Balance due</p>
      <p style="margin:2px 0 0;font-size:36px;line-height:42px;font-weight:bold;color:#152923;">${amount}</p>
     </td></tr>
    </table>
    <table role="presentation" cellspacing="0" cellpadding="0" style="margin-top:22px;">
     <tr><td align="center" bgcolor="#205738" style="background-color:#205738;border-radius:7px;mso-padding-alt:14px 26px;">
      <a href="${link}" style="display:inline-block;padding:14px 26px;color:#ffffff;font-size:16px;line-height:20px;font-weight:bold;text-decoration:none;mso-padding-alt:0;">Pay Invoice</a>
     </td></tr>
    </table>
    <p style="margin:8px 0 20px;font-size:13px;line-height:19px;color:#435d53;">Secure checkout by Helcim</p>
    <p style="margin:0;font-size:15px;line-height:23px;color:#152923;">The invoice PDF is attached for your records.</p>
   </td></tr>
   <tr><td bgcolor="#f5f7f4" style="padding:16px 24px;background-color:#f5f7f4;border-top:1px solid #dbe5dc;font-size:14px;line-height:21px;color:#334e43;">
    Thank you,<br><strong>Bevins Cable Integrations LLC</strong>
   </td></tr>
  </table>
  <!--[if mso]></td></tr></table><![endif]-->
 </td></tr>
</table>
</body>
</html>`;
 return {subject:'BCI Elite invoice '+reference,message,html};
}

export function helcimInvoiceEmail(origin,{api,load,transact,authorize,now=Date.now}){
 function verifyRemote(row,checkout){
  if(row?.invoiceNumber!==checkout.reference||row.currency!=='USD'||Number(row.amount)!==checkout.amount||
   !/^\d+$/.test(String(row.invoiceId||''))||checkout.remoteId&&String(row.invoiceId)!==checkout.remoteId)
   throw Error('The Helcim invoice needs review. Check reference '+checkout.reference+' in Helcim.');
  return row;
 }

 async function remoteInvoice(checkout,ref){
  if(checkout.remoteId)return verifyRemote(await api('invoices/'+checkout.remoteId),checkout);
  const rows=await api('invoices?'+new URLSearchParams({invoiceNumber:checkout.reference}));
  if(!Array.isArray(rows)||rows.length>1)throw Error('Could not identify the Helcim invoice.');
  if(rows.length){
   const existing=verifyRemote(rows[0],checkout);
   if(existing.token)return existing;
   return verifyRemote(await api('invoices/'+existing.invoiceId),checkout);
  }
  if(!ref)return null;
  return verifyRemote(await api('invoices',{
   invoiceNumber:checkout.reference,currency:'USD',type:'INVOICE',status:'DUE',convenienceFeeEnabled:false,
   lineItems:[{description:'Balance for BCI invoice '+ref,quantity:1,price:checkout.amount}]
  }),checkout);
 }

 async function send(user,workorderId,{to,amount,previous,confirmation},mailer,logo){
  to=mailAddress(to);
  if(!to||confirmation!=='SEND')throw Error('Confirm the recipient and invoice before sending.');
  const snapshot=await load();
  authorize(snapshot,user,workorderId);
  const account=invoicePaymentAccount(snapshot,workorderId);
  if(typeof amount!=='number'||amount<=0||account.due!==amount||account.order.invoice.status==='paid')
   throw Error('The invoice balance changed. Refresh and confirm the amount.');
  const doc=customerDocument(snapshot,account);
  const attachment={filename:doc.reference.replace(/[^a-zA-Z0-9._-]/g,'-')+'-Invoice.pdf',
   content:await renderPreparedInvoice(doc,{logo,customerBalance:amount})};
  const attachments=[attachment];
  if(logo?.length)attachments.push({filename:'bci-elite-logo.png',content:logo,contentType:'image/png',cid:logoContentId});
  const sizeError=mailer.checkSize?.(attachments);
  if(sizeError)throw Error(sizeError);
  const sendingId=randomUUID();
  const checkout=await transact(latest=>{
   const actor=authorize(latest,user,workorderId);
   const current=invoicePaymentAccount(latest,workorderId);
   if(current.key!==account.key||current.due!==amount||current.order.invoice.status==='paid')
    throw Error('The invoice balance changed. Refresh and confirm the amount.');
   let row=paymentFor(latest,current.key);
   if(row?.status==='open'&&row.kind!=='hosted')throw Error('Check the open staff checkout before emailing a payment link.');
   if(row?.kind!=='hosted'||row.status!=='open'){
    row={kind:'hosted',status:'open',invoiceKey:current.key,workorderId,
     reference:'BCI-'+randomUUID().replaceAll('-',''),amount};
    (latest.helcimCheckouts??=[]).push(row);
   }
   if((row.email?.id||'')!==(previous||'')||
    row.email?.status==='sending'&&now()-row.email.at<sendingWindow)
    throw Error('The email status changed. Refresh the invoice before sending.');
   row.email={id:sendingId,status:'sending',to,by:actor.email,at:now()};
   return structuredClone(row);
  });
  async function update(write){
   return transact(state=>{
    const row=paymentFor(state,account.key);
    if(row?.email?.id!==sendingId)throw Error('The email status changed. Refresh the invoice.');
    return write(row);
   });
  }
  let submitted=false;
  try{
   const remote=await remoteInvoice(checkout,doc.reference);
   if(remote.status!=='DUE'||!/^[a-z0-9]+$/i.test(remote.token||''))
    throw Error('The Helcim invoice is no longer open for payment. Check its payment status.');
   await update(row=>{
    if(row.status!=='open')throw Error('The invoice was already paid. Refresh invoice status.');
    row.remoteId=String(remote.invoiceId);
   });
   const url=new URL('/order/',origin);
   url.searchParams.set('token',remote.token);
   submitted=true;
   await mailer.sendPacket({to,...customerInvoiceMessage(doc.reference,amount,url.href,{showLogo:!!logo?.length})},attachments);
  }catch(error){
   const uncertain=submitted&&!(error instanceof MailNotSubmitted);
   await update(row=>{row.email.status=uncertain?'uncertain':'failed';});
   if(uncertain)throw Error('The mail service did not confirm acceptance. Check delivery before resending.');
   throw error;
  }
  await update(row=>{row.email.status='accepted';});
  return {ok:true,to};
 }

 async function reconcile(checkout,user){
  if(checkout?.kind!=='hosted'||checkout.status!=='open')return {status:checkout?.status||'available'};
  const remote=await remoteInvoice(checkout);
  if(!remote||remote.status==='DUE'||remote.status==='IN_PROGRESS')return {status:'open',kind:'hosted'};
  if(remote.status!=='PAID')throw Error('Review Helcim invoice '+checkout.reference+' before recording another payment.');
  return transact(latest=>{
   const row=paymentFor(latest,checkout.invoiceKey);
   if(row?.reference!==checkout.reference||row.status!=='open')return {status:row?.status||'available'};
   if(user)authorize(latest,user,row.workorderId);
   const account=invoicePaymentAccount(latest,row.workorderId);
   if(account.key!==row.invoiceKey||account.due!==row.amount||!account.orders.some(order=>order.invoice.status!=='paid'))
    throw Error('The invoice balance changed. Review Helcim invoice '+checkout.reference+'.');
   account.order=account.orders.find(order=>order.invoice.status!=='paid');
   recordInvoicePayment(latest,account,row.amount,'invoice '+row.reference);
   row.status='paid';
   row.remoteId=String(remote.invoiceId);
   row.paidAt=now();
   return {status:'paid',kind:'hosted',reference:row.reference};
  });
 }

 async function check(user,workorderId){
  const state=await load();
  authorize(state,user,workorderId);
  const checkout=paymentFor(state,invoicePaymentAccount(state,workorderId).key);
  return checkout?.kind==='hosted'?await reconcile(checkout,user):null;
 }

 let offset=0;
 let syncing=false;
 async function sync(){
  if(syncing)return;
  syncing=true;
  try{
   const rows=(await load()).helcimCheckouts?.filter(row=>row.kind==='hosted'&&row.status==='open'&&row.remoteId)||[];
   if(offset>=rows.length)offset=0;
   const batch=rows.slice(offset,offset+10);
   offset+=batch.length;
   await Promise.allSettled(batch.map(row=>reconcile(row)));
  }finally{syncing=false;}
 }
 return {send,check,sync};
}
