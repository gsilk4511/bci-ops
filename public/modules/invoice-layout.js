import {entryCharge,isTripCharge,isInternalCostOnly} from './work-entry-charge.js';
const missing='—';
const dollars=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
const fmt=n=>dollars.format(Number(n)||0);
const hoursLabel=n=>Number(n||0).toFixed(2);
const shortDate=value=>{
 const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value??''));
 return match?`${Number(match[2])}/${Number(match[3])}/${match[1].slice(2)}`:missing;
};
const daysOf=rows=>rows.map(row=>row.date).filter(Boolean).sort();
const byDate=(left,right)=>String(left.date||'9999').localeCompare(String(right.date||'9999'));
export function invoiceLayout(invoice){
 const entries=invoice.orders.flatMap(order=>order.entries).filter(entry=>!isInternalCostOnly(entry)).sort(byDate);
 const totals={labor:0,material:0,travel:0};
 const grouped={labor:[],material:[],travel:[]};
 for(const e of entries){totals[e.type]+=entryCharge(e);grouped[e.type].push(e);}
 const laborHours=grouped.labor.reduce((sum,e)=>sum+e.quantity,0);
 const itemized=type=>entries.filter(e=>!type||e.type===type).map(e=>{
  const trip=isTripCharge(e);
  return {date:shortDate(e.date),name:e.name,description:e.description,
   quantity:trip?'1 trip':[Number(e.quantity.toFixed(2)),e.unit].filter(x=>x!==''&&x!=null).join(' '),
   rate:fmt(e.rate)+(trip?' / trip':''),amount:fmt(entryCharge(e))};
 });
 const summary=[
  ['labor','Time / Labor','Total billable labor',hoursLabel(laborHours)+' hr'],
  ['material','Materials','Total billable materials'],
  ['travel','Travel','Total billable travel']
 ].map(([type,name,description,quantity])=>{
  const dates=daysOf(grouped[type]),first=dates[0],last=dates.at(-1);
  return {date:first===last?shortDate(first):shortDate(first)+'–'+shortDate(last),name,description,quantity,amount:fmt(totals[type])};
 });
 const crew=invoice.orders.flatMap(order=>(order.crew||[]).map(row=>({
  date:row.date,name:order.entries.find(e=>e.type==='labor'&&e.catalogId===row.catalogId)?.name||'Labor',
  quantity:hoursLabel(row.crewHours)+' hr',description:`${order.title} · ${row.crewSize}-person crew`
 }))).sort(byDate).map(row=>({...row,date:shortDate(row.date)}));
 const untimed=grouped.labor.filter(e=>!e.startTime||!e.endTime);
 const untimedHours=untimed.reduce((sum,e)=>sum+e.quantity,0);
 const dates=daysOf(entries);
 const serviceDates=dates.length?(dates[0]===dates.at(-1)?dates[0]:dates[0]+' – '+dates.at(-1)):missing;
 return {totals,laborHours,itemized,summary,crew,untimedHours,serviceDates};
}
