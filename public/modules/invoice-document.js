import {entryCharge,isTripCharge,isInternalCostOnly} from './work-entry-charge.js';
// Owns the invoice document presentation.
// Shared state is imported as live bindings from the application shell.
// Write actions still pass through the shared permission-checked API.
import { esc, fmt, hoursLabel, roundMoney } from '../app.js';

const missing='—';
const shortDate=value=>{
 const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value??''));
 return match?`${Number(match[2])}/${Number(match[3])}/${match[1].slice(2)}`:missing;
};
const daysOf=rows=>rows.map(row=>row.date).filter(Boolean).sort();
const byDate=(left,right)=>String(left.date||'9999').localeCompare(String(right.date||'9999'));
const printLines=rows=>`<div class="invoice-print-line-wrap"><table class="invoice-print-lines">
 <colgroup><col class="invoice-line-date"><col class="invoice-line-type"><col class="invoice-line-qty"><col class="invoice-line-rate"><col class="invoice-line-amount"></colgroup>
 <thead><tr><th scope="col">Date</th><th scope="col">Labor type / item</th><th scope="col">Quantity</th><th scope="col">Rate</th><th scope="col">Amount</th></tr></thead>
 ${rows.length?rows.map(row=>`<tbody class="invoice-print-entry"><tr class="invoice-print-meta">
 <td>${esc(row.date||missing)}</td><td><b>${esc(row.name||missing)}</b></td><td>${esc(row.quantity??missing)}</td>
 <td>${esc(row.rate??missing)}</td><td>${esc(row.amount??missing)}</td></tr>
 <tr class="invoice-print-description"><td colspan="5"><div class="ticket-text">${esc(row.description||missing)}</div></td></tr></tbody>`).join(''):
 '<tbody><tr><td colspan="5">No entries to show</td></tr></tbody>'}
 </table></div>`;

export function invoiceDocument(invoice){
 const entries=invoice.orders.flatMap(order=>order.entries).filter(entry=>!isInternalCostOnly(entry)).sort(byDate);
 const totals={labor:0,material:0,travel:0};
 const grouped={labor:[],material:[],travel:[]};
 for(const e of entries){totals[e.type]+=entryCharge(e);grouped[e.type].push(e);}
 const laborHours=grouped.labor.reduce((sum,e)=>sum+e.quantity,0);
 const itemized=type=>printLines(entries.filter(e=>!type||e.type===type).map(e=>{
  const trip=isTripCharge(e);
  return {date:shortDate(e.date),name:e.name,description:e.description,
   quantity:trip?'1 trip':[Number(e.quantity.toFixed(2)),e.unit].filter(x=>x!==''&&x!=null).join(' '),
   rate:fmt(e.rate)+(trip?' / trip':''),amount:fmt(entryCharge(e))};
 }));
 const summary=printLines([
  ['labor','Time / Labor','Total billable labor',hoursLabel(laborHours)+' hr'],
  ['material','Materials','Total billable materials'],
  ['travel','Travel','Total billable travel']
 ].map(([type,name,description,quantity])=>{
  const dates=daysOf(grouped[type]),first=dates[0],last=dates.at(-1);
  return {date:first===last?shortDate(first):shortDate(first)+'–'+shortDate(last),name,description,quantity,amount:fmt(totals[type])};
 }));
 const crew=invoice.orders.flatMap(order=>(order.crew||[]).map(row=>({
  date:row.date,name:order.entries.find(e=>e.type==='labor'&&e.catalogId===row.catalogId)?.name||'Labor',
  quantity:hoursLabel(row.crewHours)+' hr',description:`${order.title} · ${row.crewSize}-person crew`
 }))).sort(byDate).map(row=>({...row,date:shortDate(row.date)}));
 const untimed=grouped.labor.filter(e=>!e.startTime||!e.endTime);
 const dates=daysOf(entries);
 const serviceDates=dates.length?(dates[0]===dates.at(-1)?dates[0]:dates[0]+' – '+dates.at(-1)):missing;
 return `<article class="invoice-sheet"><div class="invoice-brand">
 <img src="/logo.png" alt="BCI ELITE logo" width="82" height="82"><div><strong>BCI <span>ELITE</span></strong>
 <small>BEVINS CABLE INTEGRATIONS LLC</small><small>Structured Cabling Specialist</small></div></div>
 <div class="print-document-heading"><h1>INVOICE DETAIL</h1><p><b>${invoice.number?'QuickBooks # '+esc(invoice.number):'Prepared for QuickBooks entry'}</b></p></div>
 <div class="invoice-accent"></div><div class="invoice-info"><section><h2>BILL TO</h2><b>${esc(invoice.customer)}</b><p class="invoice-address">${esc(invoice.address||'')}</p></section>
 <section><h2>PROJECT DETAILS</h2><dl><dt>Project</dt><dd>${esc([invoice.projectNumber,invoice.project].filter(Boolean).join(' · '))}</dd>
 <dt>Client PO</dt><dd>${esc(invoice.po||'—')}</dd><dt>Service dates</dt><dd>${esc(serviceDates)}</dd>
 ${invoice.sentAt?'<dt>Invoice recorded</dt><dd>'+esc(invoice.sentAt.slice(0,10))+'</dd>':''}</dl></section></div>
 <section class="invoice-summary"><h2>BILLING SUMMARY</h2>
 ${invoice.layout==='itemized'?itemized():summary}
 <div class="invoice-print-totals">
  ${invoice.depositCredit?`<p>Deposit applied: ${fmt(invoice.depositCredit)}</p>`:''}
 <div class="print-total"><span>Total</span><strong>${fmt(roundMoney(totals.labor+totals.material+totals.travel-(invoice.depositCredit||0)))}</strong></div></div>
 ${invoice.layout==='itemized'?`<p>QuickBooks summary · Labor ${fmt(totals.labor)} · Materials ${fmt(totals.material)} · Travel ${fmt(totals.travel)}</p>`:''}</section>
 <p class="invoice-references">Work order reference · ${invoice.orders.map(order=>esc(order.title)).join(', ')}</p>
 <section class="invoice-detail-block">
  ${invoice.layout==='itemized'?'':invoice.layout.startsWith('crew')?
    '<h2>Crew time</h2>'+printLines(crew)+
    (untimed.length?`<p>Labor without timestamps · ${hoursLabel(untimed.reduce((sum,e)=>sum+e.quantity,0))} individual hours</p>`:''):
    `<p>Labor · ${hoursLabel(laborHours)} individual hours</p>`}
  ${invoice.layout==='crew-materials'?'<h2>Materials detail</h2>'+itemized('material'):''}
 </section><footer class="invoice-footer"><b>BCI ELITE</b><span>Supporting invoice detail • Time, materials and travel</span>
 <p>Attach this document to the QuickBooks invoice. See attached invoice for detail.</p></footer></article>`;

}

