import PDFDocument from 'pdfkit';
import {createHash} from 'node:crypto';
import {printJournalEntries} from '../public/modules/work-order-journal.js';
import {entryCharge,isTripCharge} from '../public/modules/work-entry-charge.js';
import {internalOrder} from '../Models/project-workflow.js';

const money=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
const qty=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
const eastern=new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'America/New_York'});
const when=value=>Number.isFinite(Date.parse(value))?eastern.format(new Date(value)):'';
const approved=(name,at)=>name?['Approved by '+name,when(at)].filter(Boolean).join(' · '):'Awaiting approval';
const fixed=n=>Math.round((n+Number.EPSILON)*100)/100;
const png=/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/;
const safe=value=>String(value??'').replace(/[\r\t]/g,' ').replace(/[^\n\x20-\x7e\xa0-\xff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac]/g,'?');
const text=v=>safe(v).trim();

// Allowlist the customer-facing fields. Never serialize the full work order to email.
export function workOrderPdfData(scoped, id){
 const order=(scoped.workorders||[]).find(row=>row.id===id);
 if(!order||internalOrder(scoped,order))return null;
 const project=(scoped.projects||[]).find(row=>row.id===order.projectId);
 const customer=(scoped.customers||[]).find(row=>row.id===project?.customerId);
 const contact=customer?.contacts?.find(row=>row.id===project?.contactId);
 const sign=order.closeout?.originalApproval||order.approval;
 const rows=printJournalEntries(order);
 const totals={labor:0,material:0,travel:0};
 const journal=rows.map(entry=>{
  const charge=entryCharge(entry);
  if(Object.hasOwn(totals,entry.type)&&Number.isFinite(charge))totals[entry.type]+=charge;
  return {date:text(entry.date),tech:text(entry.tech),qty:text((Number.isFinite(entry.quantity)&&/^(hr|hours?)$/i.test(entry.unit||'')?qty.format(entry.quantity):entry.quantity)+' '+(entry.unit||'')),
   charge:money.format(Number.isFinite(charge)?charge:0)+(isTripCharge(entry)?' · Base trip':''),name:text(entry.name),notes:text(entry.description)};
 });
 const title=text(order.title||'Work order');
 const alternate=title.replace(/[^A-Za-z0-9_-]/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'').slice(0,80);
 return {title,filename:'BCI-Work-Order'+(alternate?'-'+alternate:'')+'.pdf',status:text(String(order.status||'').replaceAll('-',' ')),
  customer:text(customer?.business||customer?.name||'Unknown'),address:text(customer?.address),
  project:text(project?[project.number,project.name].filter(Boolean).join(' · '):'Unknown'),
  site:text(project?.site||'—'),contact:text([contact?.name,contact?.phone,contact?.email].filter(Boolean).join(' · ')||'—'),
  po:text(project?.po||'—'),scope:text(sign?.scope||order.description),signed:approved(text(sign?.signedBy),sign?.at),
  signature:typeof sign?.signatureData==='string'&&sign.signatureData.length<=450000&&png.test(sign.signatureData)?sign.signatureData:'',
  signatureUnverified:!!sign?.signerIdentityUnverified,
  changes:(order.closeout?.originalChanges||order.changes||[]).map(row=>({
   title:text([row.category?.toUpperCase(),row.approvedSnapshot?.description||row.description].filter(Boolean).join(' · ')),
   items:(row.approvedSnapshot?.lines||row.lines||[]).map(line=>text(line.quantity+' × '+line.name)),
   summary:money.format(row.approvedSnapshot?.estimate??row.estimatedTotal??0)+' T&M estimate · '+
    (row.status==='approved'&&!row.signedBy?'Approved · signer not recorded':approved(text(row.signedBy),row.signedAt))})),
  journal,submitted:order.closeout?text(['Submitted by '+(order.closeout.submittedBy||''),when(order.closeout.at)].filter(Boolean).join(' · ')):'',
  reviewed:order.closeout?.reviewedAt?text(['Reviewed by '+(order.closeout.reviewedBy||'Office'),when(order.closeout.reviewedAt)].filter(Boolean).join(' · ')):'',
  totals:[['Time / Labor',totals.labor],['Materials',totals.material],['Travel',totals.travel],
   ['Total',fixed(totals.labor+totals.material+totals.travel-(order.invoice?.depositCredit||0))]].map(([k,v])=>[k,money.format(v)])
 };
}
export const workOrderPdfRevision=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');

export async function renderWorkOrderPdf(data,{logo}={}){
 if(Buffer.byteLength(JSON.stringify(data))>2_000_000)throw Error('This work order is too large to email. Use Print / Save PDF instead.');
 const doc=new PDFDocument({size:'LETTER',margin:44,bufferPages:true,info:{Title:data.title,Author:'BCI ELITE',
  CreationDate:new Date(0),ModDate:new Date(0)}});
 const done=new Promise((ok,no)=>{
  const chunks=[];doc.on('data',chunk=>chunks.push(chunk));doc.on('end',()=>ok(Buffer.concat(chunks)));doc.on('error',no);
 });
 const main='#172820',green='#286747',muted='#4b6256',accent='#ed8934';
 const left=44,width=524;
 const put=(str,opt={})=>doc.font(opt.bold?'Helvetica-Bold':'Helvetica').fontSize(opt.size||10).fillColor(opt.color||main)
  .text(safe(str),left,doc.y,{width,lineGap:2,...(opt.right?{align:'right'}:{})});
 const rule=()=>{doc.moveTo(left,doc.y).lineTo(left+width,doc.y).strokeColor('#c7d5cc').lineWidth(.6).stroke();doc.moveDown(.35);};
 const room=n=>{if(doc.y+n>744)doc.addPage();};
 const header=label=>{room(44);doc.moveDown(.72);put(label,{bold:true,size:10,color:green});rule();};
 const row=(label,value)=>{put(label+'  '+(value||'—'));};
 if(logo){try{doc.image(logo,left,42,{fit:[42,42]});}catch{}}
 doc.font('Helvetica-Bold').fontSize(18).fillColor(main).text('BCI ELITE',logo?96:left,44);
 doc.font('Helvetica').fontSize(8).fillColor(muted).text('BEVINS CABLE INTEGRATIONS LLC',logo?96:left,66);
 doc.y=97;put('WORK ORDER',{bold:true,size:27});put(data.title+' · '+data.status,{bold:true,size:12});
 doc.moveDown(.32);doc.moveTo(left,doc.y).lineTo(left+width*.62,doc.y).strokeColor(accent).lineWidth(3).stroke();
 doc.moveTo(left+width*.62,doc.y).lineTo(left+width,doc.y).strokeColor(green).stroke();doc.moveDown(.5);
 header('BILLING CLIENT');put(data.customer,{bold:true});if(data.address)put(data.address);
 header('JOB DETAILS');row('Project:',data.project);row('Jobsite:',data.site);row('Job contact:',data.contact);row('Client PO:',data.po);
 header('ORIGINAL SCOPE');put(data.scope||'—');put(data.signed,{bold:true});
 if(data.signature){
  try{
   const sig=doc.openImage(Buffer.from(png.exec(data.signature)[1],'base64'));
   if(sig.width>0&&sig.height>0&&sig.width*sig.height<=4_000_000){
    room(62);doc.image(sig,left,doc.y,{fit:[162,53]});doc.y+=57;
   }
  }catch{}
 }
 if(data.signatureUnverified)put('Drawn signature captured. Signer identity was not independently verified.',{size:9,color:muted});
 if(data.changes.length){header('CHANGE ORDERS');for(const change of data.changes){
  room(54);put(change.title,{bold:true});for(const item of change.items)put(item);put(change.summary,{size:9,color:muted});doc.moveDown(.35);
 }}
 header('ORIGINAL FIELD JOURNAL');
 if(!data.journal.length)put('No records found.');
 for(const line of data.journal){
  room(62);put([line.date,line.tech,'Qty: '+line.qty,'Charge: '+line.charge].filter(Boolean).join('  |  '),{size:9,color:muted});
  put(line.name,{bold:true});if(line.notes)put(line.notes);doc.moveDown(.35);rule();
 }
 if(data.submitted)put(data.submitted,{size:9,color:muted});
 if(data.reviewed)put(data.reviewed,{size:9,color:muted});
 room(105);header('BILLING SUMMARY');
 for(const [label,value] of data.totals){
  const y=doc.y,bold=label==='Total';
  put(label,{bold});doc.y=y;put(value,{bold,right:true});
 }
 const pages=doc.bufferedPageRange();
 for(let i=0;i<pages.count;i++){
  doc.switchToPage(pages.start+i);
  doc.font('Helvetica').fontSize(8).fillColor(muted).text('BCI ELITE  ·  Work order and field journal',left,759,{lineBreak:false});
  doc.text('Page '+(i+1)+' of '+pages.count,503,759,{lineBreak:false});
 }
 doc.end();
 return done;
}
