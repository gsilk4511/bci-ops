import assert from 'node:assert/strict';
import test from 'node:test';
import {createHelcim,helcimInvoiceStatuses} from '../Server/helcim.js';
import {applyAction,seed} from '../Models/lib.js';
import {visibleState} from '../Models/visibility.js';

function setup(){
 const state=seed();
 const first=state.workorders[0];
 first.entries=[{type:'labor',quantity:2,rate:50,cost:20}];
 first.invoice={number:'QB-123',status:'sent',groupId:'invoice-1',amountPaid:40,depositCredit:10};
 const second={...structuredClone(first),id:'second-order'};
 second.invoice.amountPaid=0;
 second.invoice.depositCredit=0;
 state.workorders.push(second);
 const user={email:'office@example.invalid'};
 let time=1000000;
 let transactions=[];
 let reference;
 let starts=0;
 const helcim=createHelcim('test-secret',{
  load:()=>state,transact:write=>write(state),now:()=>time,
  authorize(_state,actor,id){
   if(actor!==user||id!==first.id&&id!==second.id)throw Error('Invoice payment access required.');
   return user;
  },
  async request(url,options){
   assert.equal(options.headers['api-token'],'test-secret');
   if(options.method==='POST'){
    assert.equal(url,'https://api.helcim.com/v2/helcim-pay/initialize');
    const body=JSON.parse(options.body);
    assert.equal(body.currency,'USD');
    assert.equal(body.paymentMethod,'cc');
    assert.equal(body.amount,150);
    assert.equal(body.invoiceRequest.lineItems[0].price,150);
    assert.equal(body.invoiceRequest.lineItems[0].total,150);
    reference=body.invoiceRequest.invoiceNumber;
    starts++;
    return Response.json({checkoutToken:'a'.repeat(22),secretToken:'provider-secret'});
   }
   const requestUrl=new URL(url);
   assert.equal(requestUrl.pathname,'/v2/card-transactions');
   assert.equal(requestUrl.searchParams.get('invoiceNumber'),reference);
   return Response.json(transactions.map(row=>({invoiceNumber:reference,...row})));
  }
 });
 return {state,first,second,helcim,user,starts:()=>starts,
  transactions:rows=>{transactions=rows;},advance:minutes=>{time+=minutes*60000;}};
}

const approved={transactionId:1234,status:'APPROVED',type:'purchase',amount:150,currency:'USD'};

test('Helcim charges the current grouped balance and records the verified purchase only once',async()=>{
 const {state,first,second,helcim,user,starts,transactions}=setup();
 await assert.rejects(helcim.start(user,first.id,151),/balance changed/);
 await assert.rejects(helcim.start({},first.id,150),/access required/);
 assert.equal(starts(),0);
 const checkout=await helcim.start(user,first.id,150);
 assert.equal(checkout.checkoutToken,'a'.repeat(22));
 assert.equal(checkout.secretToken,undefined);
 assert.equal((await helcim.start(user,second.id,150)).checkoutToken,checkout.checkoutToken);
 assert.equal(starts(),1);
 assert.equal(visibleState(state,'admin',[]).helcimCheckouts,undefined);
 assert.equal(helcimInvoiceStatuses(state,[first])[first.id].checkoutToken,undefined);
 assert.throws(()=>applyAction(state,'invoice.pay',{workorderId:second.id,amount:1},user),/open Helcim checkout/);
 transactions([approved]);
 const confirmations=await Promise.all([helcim.check(user,first.id),helcim.check(user,second.id)]);
 for(const confirmation of confirmations)assert.deepEqual(confirmation,{status:'paid',transactionId:'1234'});
 assert.equal(first.invoice.amountPaid,90);
 assert.equal(second.invoice.amountPaid,100);
 assert.equal(second.invoice.status,'paid');
 assert.equal(state.events.filter(event=>event.action==='invoice.pay').length,1);
 assert.equal(state.helcimCheckouts[0].checkoutToken,undefined);
});

test('Helcim checkout rejects mismatched payments and releases expired unpaid sessions',async()=>{
 const {state,first,helcim,user,transactions,advance}=setup();
 await helcim.start(user,first.id,150);
 transactions([{...approved,amount:149}]);
 await assert.rejects(helcim.check(user,first.id),/needs review/);
 transactions([{...approved,invoiceNumber:'another-invoice'}]);
 await assert.rejects(helcim.check(user,first.id),/unexpected transaction list/);
 assert.equal(first.invoice.amountPaid,40);
 transactions([{...approved,status:'DECLINED'}]);
 advance(61);
 assert.equal((await helcim.check(user,first.id)).status,'open');
 await assert.rejects(helcim.start(user,first.id,150),/checkout expired/);
 advance(4);
 assert.equal((await helcim.check(user,first.id)).status,'available');
 assert.equal(state.helcimCheckouts[0].checkoutToken,undefined);
 applyAction(state,'invoice.pay',{workorderId:first.id,amount:150},user);
 assert.equal(first.invoice.status,'paid');
});
