import {randomUUID} from 'node:crypto';
import {invoicePaymentAccount,recordInvoicePayment} from '../Models/lib.js';

const checkoutDuration=60*60*1000;
const reconciliationGrace=5*60*1000;
const currency='USD';

export function canUseHelcim(permissions){
 return ['invoice.pay','workorders.view','invoices.view','finance.view'].every(key=>permissions.includes(key));
}

function checkoutFor(state,key){
 return state.helcimCheckouts?.findLast(item=>item.invoiceKey===key);
}

function checkoutStatus(checkout){
 if(checkout?.kind==='hosted')return {status:checkout.status,kind:checkout.kind,reference:checkout.reference,
  email:checkout.email&&{status:checkout.email.status,id:checkout.email.id,to:checkout.email.to,at:checkout.email.at}};
 if(checkout?.status==='paid')return {status:'paid',transactionId:checkout.transactionId};
 if(checkout?.status==='open')return {status:'open',expiresAt:checkout.expiresAt};
 return {status:'available'};
}

export function helcimInvoiceStatuses(state,orders){
 const byInvoice=new Map((state.helcimCheckouts||[]).map(item=>[item.invoiceKey,item]));
 const balances=new Map();
 return Object.fromEntries(orders.filter(order=>order.invoice?.number).map(order=>{
  const groupId=order.invoice.groupId;
  const key=groupId?'group:'+groupId:'order:'+order.id;
  if(!balances.has(key))balances.set(key,invoicePaymentAccount(state,order.id).due);
  return [order.id,{...checkoutStatus(byInvoice.get(key)),due:balances.get(key)}];
 }));
}

export function createHelcim(token,{load,transact,authorize,request=fetch,now=Date.now}){
 async function api(path,body){
  try{
   const response=await request('https://api.helcim.com/v2/'+path,{
    method:body?'POST':'GET',headers:{'api-token':token,accept:'application/json',
     ...(body?{'content-type':'application/json'}:{})},
    body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(12000)
   });
   if(!response.ok)throw Error('Helcim returned HTTP '+response.status);
   return await response.json();
  }catch{
   throw Error('Helcim could not be reached or rejected the request. Check the Helcim API configuration and try again.');
  }
 }

 function accountFor(state,user,workorderId){
  const actor=authorize(state,user,workorderId);
  return {actor,account:invoicePaymentAccount(state,workorderId)};
 }

 function resume(checkout,account){
  if(checkout.kind==='hosted')throw Error('This invoice already has a customer payment link.');
  if(account.due!==checkout.amount||account.order.invoice.status==='paid')
   throw Error('The balance changed. Check the Helcim payment before opening checkout.');
  if(now()>=checkout.expiresAt)throw Error('The checkout expired. Check the Helcim payment first.');
  return {...checkoutStatus(checkout),checkoutToken:checkout.checkoutToken,amount:checkout.amount};
 }

 async function start(user,workorderId,amount){
  const state=await load();
  const {account}=accountFor(state,user,workorderId);
  if(typeof amount!=='number'||amount!==account.due||amount<=0||account.order.invoice.status==='paid')
   throw Error('The displayed balance changed. Refresh the invoice and confirm the updated amount.');
  const current=checkoutFor(state,account.key);
  if(current?.status==='open')return resume(current,account);
  if(current?.status==='paid')return checkoutStatus(current);

  const reference='BCI-'+randomUUID().replaceAll('-','');
  const startedAt=now();
  const result=await api('helcim-pay/initialize',{
   paymentType:'purchase',paymentMethod:'cc',amount,currency,allowPartial:0,hasConvenienceFee:0,
   hideExistingPaymentDetails:1,confirmationScreen:false,
   invoiceRequest:{invoiceNumber:reference,lineItems:[{
    description:'Payment for QuickBooks invoice '+account.order.invoice.number,quantity:1,price:amount,total:amount
   }]}
  });
  if(!/^[A-Za-z0-9]{22}$/.test(result?.checkoutToken||''))
   throw Error('Helcim did not return a checkout token.');
  return transact(latest=>{
   const {actor,account:updated}=accountFor(latest,user,workorderId);
   const existing=checkoutFor(latest,updated.key);
   if(existing?.status==='open')return resume(existing,updated);
   if(existing?.status==='paid')return checkoutStatus(existing);
   if(existing?.reference!==current?.reference||updated.key!==account.key||updated.due!==amount||updated.order.invoice.status==='paid')
    throw Error('The invoice changed. Refresh and confirm the balance.');
   const checkout={invoiceKey:updated.key,reference,status:'open',amount,checkoutToken:result.checkoutToken,
    createdBy:actor.email,createdAt:startedAt,expiresAt:now()+checkoutDuration};
   (latest.helcimCheckouts??=[]).push(checkout);
   return resume(checkout,updated);
  });
 }

 async function check(user,workorderId){
  const state=await load();
  const {account}=accountFor(state,user,workorderId);
  const checkout=checkoutFor(state,account.key);
  if(checkout?.status!=='open'||checkout.kind==='hosted')return checkoutStatus(checkout);
  const allowExpiry=now()>=checkout.expiresAt+reconciliationGrace;
  const rows=await api('card-transactions?'+new URLSearchParams({invoiceNumber:checkout.reference,limit:'100'}));
  if(!Array.isArray(rows)||rows.length>=100||rows.some(row=>row?.invoiceNumber!==checkout.reference))
   throw Error('Helcim returned an unexpected transaction list. Review the payment in Helcim before retrying.');
  const possiblePayments=rows.filter(row=>row.status!=='DECLINED'||row.type!=='purchase');
  const transaction=possiblePayments[0];
  if(possiblePayments.length>1||transaction&&(
   transaction.status!=='APPROVED'||transaction.type!=='purchase'||transaction.currency!==currency||
   Number(transaction.amount)!==checkout.amount||!/^\d+$/.test(String(transaction.transactionId||''))
  ))throw Error('Helcim returned activity that needs review. Check reference '+checkout.reference+' in Helcim.');
  if(!transaction&&!allowExpiry)return checkoutStatus(checkout);

  return transact(latest=>{
   const {actor,account:updated}=accountFor(latest,user,workorderId);
   const pending=checkoutFor(latest,updated.key);
   if(pending?.reference!==checkout.reference||pending.status!=='open')return checkoutStatus(pending);
   if(transaction){
    const transactionId=String(transaction.transactionId);
    if(latest.helcimCheckouts.some(item=>item.transactionId===transactionId)||updated.due!==pending.amount||
     !updated.orders.some(order=>order.invoice.status!=='paid'))
     throw Error('Payment received. Review Helcim transaction '+transactionId+' before making any further payment.');
    if(updated.order.invoice.status==='paid')updated.order=updated.orders.find(order=>order.invoice.status!=='paid');
    recordInvoicePayment(latest,updated,pending.amount,'transaction '+transactionId);
    pending.status='paid';
    pending.transactionId=transactionId;
    pending.paidAt=now();
    pending.recordedBy=actor.email;
   }else{
    pending.status='expired';
   }
   delete pending.checkoutToken;
   return checkoutStatus(pending);
  });
 }

 return {start,check,api};
}
