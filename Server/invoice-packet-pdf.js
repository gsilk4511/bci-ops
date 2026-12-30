import {invoiceLayout} from '../public/modules/invoice-layout.js';
import {printPdf,printMoney} from './print-pdf-layout.js';

const usd=value=>printMoney.format(value);
const roundMoney=n=>Math.round((n+Number.EPSILON)*100)/100;
export async function renderPreparedInvoice(draft,{logo,customerBalance}={}){
 const invoice=draft.snapshot;
 const customerCopy=customerBalance!==undefined;
 if(Buffer.byteLength(JSON.stringify(invoice))>2_000_000)throw Error('This invoice is too large to email. Download and split the packet.');
 const {totals,laborHours,summary,crew,itemized,untimedHours,serviceDates}=invoiceLayout(invoice);
 const p=printPdf(draft.reference+' invoice detail');
 const lines=rows=>p.table(['Date','Labor type / item','Quantity','Rate','Amount'],[.22,.33,.13,.16,.16],
  rows.map(row=>({cells:[row.date,row.name,row.quantity,row.rate,row.amount],boldCells:[1],detail:[{text:row.description||'—'}]})),{rightFrom:2});
 p.brand(customerCopy?'INVOICE':'INVOICE DETAIL',customerCopy?draft.reference:draft.reference+' · Prepared for QuickBooks entry',{logo,specialty:true});
 p.info('BILL TO',invoice.customer,invoice.address,'PROJECT DETAILS',[
  ['Project',[invoice.projectNumber,invoice.project].filter(Boolean).join(' · ')],
  ['Client PO',invoice.po],['Service dates',serviceDates]]);
 p.heading('BILLING SUMMARY',53);lines(invoice.layout==='itemized'?itemized():summary);
 // Keep the totals, reference and footer together on short summary tails.
 p.room(invoice.layout.startsWith('crew')?68:142);p.gap(9);
 if(invoice.depositCredit)p.write('Deposit applied: '+usd(invoice.depositCredit));
 const total=usd(roundMoney(totals.labor+totals.material+totals.travel-(invoice.depositCredit||0)));
 const totalY=p.doc.y+3;
 p.at('Total',p.left,totalY,p.width/2,{bold:true,size:14,color:'#205738'});
 p.at(total,p.left+p.width/2,totalY,p.width/2,{bold:true,size:14,color:'#205738',align:'right'});
 p.gap(6);
 if(customerCopy)p.write('Balance due: '+usd(customerBalance),{bold:true});
 if(!customerCopy&&invoice.layout==='itemized')p.write('QuickBooks summary · Labor '+usd(totals.labor)+' · Materials '+usd(totals.material)+' · Travel '+usd(totals.travel));
 p.room(24);p.gap(11);
 p.write('Work order reference · '+invoice.orders.map(order=>order.title).join(', '));
 if(invoice.layout.startsWith('crew')){
  p.heading('Crew time',53);lines(crew);
  if(untimedHours){p.gap(6);p.write('Labor without timestamps · '+untimedHours.toFixed(2)+' individual hours');}
 }else if(invoice.layout!=='itemized'){p.gap(6);p.write('Labor · '+laborHours.toFixed(2)+' individual hours');}
 if(invoice.layout==='crew-materials'){p.heading('Materials detail',53);lines(itemized('material'));}
 p.footer('BCI ELITE','Supporting invoice detail • Time, materials and travel',
  customerCopy?'Use the payment button in your invoice email.':'Attach this document to the QuickBooks invoice. See attached invoice for detail.');
 return p.finish();
}
