import {printPdf} from './print-pdf-layout.js';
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
 const p=printPdf(data.title);
 p.brand('WORK ORDER',data.title+' · '+data.status,{logo});
 p.info('BILLING CLIENT',data.customer,data.address,'JOB DETAILS',[
  ['Project',data.project],['Jobsite',data.site],['Job contact',data.contact],['Client PO',data.po]]);
 p.heading('ORIGINAL SCOPE');p.write(data.scope||'—');p.gap(5);p.write(data.signed,{bold:true});
 if(data.signature){
  try{
   const sig=p.doc.openImage(Buffer.from(png.exec(data.signature)[1],'base64'));
   if(sig.width>0&&sig.height>0&&sig.width*sig.height<=4_000_000){
    p.room(62);p.doc.image(sig,p.left,p.doc.y,{fit:[162,53]});p.gap(57);
   }
  }catch{}
 }
 if(data.signatureUnverified){p.room(17);p.write('Drawn signature captured. Signer identity was not independently verified.');}
 if(data.changes.length){p.heading('CHANGE ORDERS');for(const change of data.changes){
  p.room(47);p.write(change.title,{bold:true});for(const item of change.items)p.write(item);
  p.write(change.summary);p.gap(5);
 }}
 p.heading('ORIGINAL FIELD JOURNAL',53);
 p.table(['Date / Tech','Qty / Hours','Charge'],[.60,.20,.20],
  data.journal.map(line=>({cells:[[line.date,line.tech].filter(Boolean).join('   '),line.qty,line.charge],
   detail:[{text:line.name,bold:true},{text:line.notes}]})),
  {rightFrom:1,empty:'No records found'});
 if(data.submitted){p.room(20);p.gap(5);p.write(data.submitted);}
 if(data.reviewed){p.room(20);p.gap(5);p.write(data.reviewed);}
 p.heading('BILLING SUMMARY',110);
 p.table(['Description','Amount'],[.70,.30],data.totals.map(cells=>({cells,emphasis:cells[0]==='Total'})),
  {rightFrom:1,metaColor:'#182522'});
 p.footer('BCI ELITE','Work order and field journal');
 return p.finish();
}
