import PDFDocument from 'pdfkit';
import {invoiceLayout} from '../public/modules/invoice-layout.js';

const usd=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
export async function renderPreparedInvoice(draft,{logo}={}){
 const invoice=draft.snapshot;
 if(Buffer.byteLength(JSON.stringify(invoice))>2_000_000)throw Error('This invoice is too large to email. Download and split the packet.');
 const {totals,summary,crew,itemized,untimedHours,serviceDates}=invoiceLayout(invoice);
 const doc=new PDFDocument({size:'LETTER',margin:44,bufferPages:true,info:{Title:draft.reference+' invoice detail',Author:'BCI ELITE'}});
 const done=new Promise((resolve,reject)=>{
  const chunks=[];doc.on('error',reject);doc.on('data',chunk=>chunks.push(chunk));doc.on('end',()=>resolve(Buffer.concat(chunks)));
 });
 const left=44,width=524,green='#286747',muted='#4c6056';
 const clean=value=>String(value??'').replace(/[\x00-\x09\x0b-\x1f\x7f]/g,' ');
 const put=(v,{bold=false,color='#182820',size=10}={})=>doc.font(bold?'Helvetica-Bold':'Helvetica').fontSize(size).fillColor(color)
  .text(clean(v),left,doc.y,{width,lineGap:2});
 const room=y=>{if(doc.y+y>743)doc.addPage();};
 const h=v=>{room(45);doc.moveDown(.7);put(v,{bold:true,color:green,size:11});doc.moveDown(.3);};
 const lines=rows=>{for(const row of rows){
  room(47);put([row.date,row.name,row.quantity,row.rate,row.amount].filter(Boolean).join('  |  '),{bold:true});
  if(row.description)put(row.description,{color:muted,size:9});doc.moveDown(.4);
 }};
 if(logo){try{doc.image(logo,44,44,{fit:[39,39]});}catch{}}
 doc.font('Helvetica-Bold').fontSize(17).fillColor(green).text('BCI ELITE',logo?94:44,46);
 doc.y=88;put('INVOICE DETAIL',{bold:true,size:25});put(draft.reference+' · Prepared for QuickBooks entry',{bold:true});
 h('BILL TO');put(invoice.customer,{bold:true});put(invoice.address);
 h('PROJECT DETAILS');put([invoice.projectNumber,invoice.project].filter(Boolean).join(' · '));
 put('Client PO: '+(invoice.po||'—'));put('Service dates: '+serviceDates);
 h('BILLING SUMMARY');lines(invoice.layout==='itemized'?itemized():summary);
 if(invoice.layout==='itemized')put('QuickBooks summary · Labor '+usd.format(totals.labor)+' · Materials '+usd.format(totals.material)+' · Travel '+usd.format(totals.travel));
 if(invoice.depositCredit)put('Deposit credit to apply: '+usd.format(invoice.depositCredit),{bold:true});
 put('Total: '+usd.format(totals.labor+totals.material+totals.travel-(invoice.depositCredit||0)),{bold:true,size:15});
 if(invoice.layout.startsWith('crew')){
  h('CREW TIME');lines(crew);
  if(untimedHours)put('Labor without timestamps: '+untimedHours.toFixed(2)+' individual hours');
 }
 if(invoice.layout==='crew-materials'){h('MATERIALS DETAIL');lines(itemized('material'));}
 h('WORK ORDER REFERENCES');for(const order of invoice.orders)put(order.title);
 doc.moveDown();put('Use this document to create the invoice in QuickBooks. A QuickBooks number has not been recorded.',{color:muted,size:9});
 const pages=doc.bufferedPageRange();
 for(let i=0;i<pages.count;i++){
  doc.switchToPage(pages.start+i);
  doc.font('Helvetica').fontSize(8).fillColor(muted).text(draft.reference+'  ·  BCI Operations',44,759,{lineBreak:false});
  doc.text('Page '+(i+1)+' of '+pages.count,503,759,{lineBreak:false});
 }
 doc.end();return done;
}
