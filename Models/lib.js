import {saveProfileView} from './profile-views.js';
import {ownsJournalNote} from '../public/modules/journal-note-owner.js';
import {projectAbbreviation,normalizeWorkOrderTag} from '../public/modules/work-order-label.js';
import {DEFAULT_TRIP_CHARGE,entryCharge,isInternalCostOnly} from '../public/modules/work-entry-charge.js';
import {calendarAction} from './calendar.js';
import {saveDashboardLayout} from './dashboard-layouts.js';
import {attributedEmail} from './time-attribution.js';
import {completeAssignedCleanup,vehiclesAction} from './vehicles.js';
import {checkWorkReceipt,saveWorkReceipt,stockMovement,editWorkEntry,logEntryChange} from './work-entry.js';
import {staffName} from './staff.js';
import {applyWorkHours} from './work-hours-import.js';
import {businessManagerAction} from './business-manager.js';
import {staffAction} from './staff.js';
import {projectWorkflow,internalOrder,internalProject,verifyFinalBilling,applyDepositCredit,deposits} from './project-workflow.js';
import {reconcileStock, updateMaterialDraft, WAREHOUSE_LOCATION} from './stock-demand.js';
import {commitFieldPurchase,receiveWarehouseParts} from './warehouse-receipts.js';
import {estimateAction} from './estimates.js';
import { ticketAction, queueReview, completeReview, requestCorrections } from './tickets.js';
import { savePricing } from './pricing-profiles.js';
import { handleRecordAction, handleContactEdit, nextWorkOrderNumber } from './records.js';
import { createHash, randomUUID } from 'node:crypto';
import { clientPricingChoices, serviceCategories, pricingNumber, partRule, orderRate, repriceOpenOrders } from './pricing.js';
import { approvePayroll, markPayrollPaid, reopenPayroll, checkTimeEntry, validDate, timeMinutes, employeeKey } from './payroll.js';
import { normalizeProfileAccess } from './permissions.js';
export const money = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const now = () => new Date().toISOString();
const id = (prefix) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const text = (value, field, max = 250) => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new Error(`${field} is required (max ${max} characters)`);
  return value.trim();
};
const nonneg = (value, field) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${field} must be a non-negative number`);
  return n;
};
const pos = (value, field) => { const n = nonneg(value, field); if (n === 0) throw new Error(`${field} must exceed zero`); return n; };
const find = (items, key, label) => { const item = items.find(x => x.id === key); if (!item) throw new Error(`${label} not found`); return item; };
const partInfoFields = {brand:['Brand',100,'manufacturer'],mpn:['Manufacturer part number',150,'manufacturerPartNumber'],
  system:['Category',120],partType:['Part type',120]};
const identityKey = value => String(value??'').normalize('NFKC').trim().replace(/\s+/g,' ').toUpperCase();
const itemIdentity = item => [item.catalogInfo?.brand||item.manufacturer,item.catalogInfo?.mpn||item.manufacturerPartNumber].map(identityKey);
function updatedPartInfo(state,item,data) {
  const patch={};
  const info={...item.catalogInfo};
  let edit=false;
  for (const [field,[label,max,alias]] of Object.entries(partInfoFields)) {
    if(data[field]===undefined)continue;
    edit=true;
    const value=typeof data[field]==='string'&&data[field].trim()===''?'':text(data[field],label,max);
    if(value)info[field]=value;else delete info[field];
    if(alias)patch[alias]=value;
  }
  if(!edit)return patch;
  patch.catalogInfo=info;
  const [brand,mpn]=itemIdentity({...item,...patch});
  const [oldBrand,oldMpn]=itemIdentity(item);
  if((oldBrand||oldMpn)&&(oldBrand!==brand||oldMpn!==mpn)&&(item.catalogInfo?.photoId||item.catalogInfo?.fitReferences?.length))
    throw Error('This manufacturer and part number are linked to a verified photo or fit reference and cannot be changed here');
  if(brand&&mpn&&state.catalog.some(other=>{
    if(other.id===item.id)return false;
    const [b,m]=itemIdentity(other);
    return b===brand&&m===mpn;
  }))throw Error('That brand and manufacturer part number already exist');
  return patch;
}
const warehouseNumber = (value, field, signed=false) => {
  if(!['string','number'].includes(typeof value)||String(value).trim()==='')throw Error(field+' is required');
  const n=Number(value);
  if(!Number.isFinite(n)||Math.abs(n)>1000000||!signed&&n<0)throw Error('Invalid '+field.toLowerCase());
  return n;
};
const approved = (wo) => wo.status !== 'awaiting-signoff' && !!wo.approvedAt;

export function seed() {
  const c = 'customer_demo', p = 'project_demo', w = 'wo_demo';
  return {
    meta: { schema: 1, seededAt: now(), demo: true, reserveRate: 25 },
    customers: [{ id:c, name:'Sample Customer — Demo', email:'billing@example.invalid', contact:'Jamie Example', phone:'', address:'100 Example St, Sample City', createdAt:now() }],
    users: [],
    projects: [{ id:p, customerId:c, name:'Sample Network Expansion', site:'Demo Office — Floor 2', po:'DEMO-PO-17', createdAt:now() }],
    catalog: [
      {id:'cat_1', group:'Cabling', name:'Cat6 cable (ft)', unit:'ft', price:0.85, changePrice:1.1, cost:0.29, type:'material', sku:'BCI-CAT6'},
      {id:'cat_2', group:'Cabling', name:'Cat6 keystone jack', unit:'ea', price:19, changePrice:24, cost:7, type:'material', sku:'BCI-JACK'},
      {id:'cat_3', group:'Labor', name:'Cable technician labor', unit:'hr', price:95, changePrice:115, cost:34, type:'labor', sku:'BCI-LAB-CABLE'},
      {id:'cat_4', group:'Labor', name:'Lead technician labor', unit:'hr', price:125, changePrice:150, cost:45, type:'labor', sku:'BCI-LAB-LEAD'},
      {id:'cat_5', group:'Travel', name:'Travel / mobilization', unit:'hr', price:65, changePrice:75, cost:20, type:'travel', sku:'BCI-TRAVEL'}
    ],
    inventory: [{id:'stock_1', catalogId:'cat_2', location:WAREHOUSE_LOCATION, quantity:4}],
    movements: [],
    purchases: [],
    workorders: [{id:w, projectId:p, title:'Sample additional cable drops', status:'awaiting-signoff', description:'Install and test two additional data drops at the shipping desk.', createdAt:now(), approvedAt:null, approval:null, changes:[], entries:[], closeout:null, invoice:null}],
    events: [{id:id('evt'), at:now(), action:'seed.demo', reference:w, detail:'Sample records only'}]
  };
}

function event(state, action, reference, detail) { state.events.unshift({id:id('evt'), at:now(), action, reference, detail}); state.events = state.events.slice(0, 1000); }
function woFor(state, workorderId) { return find(state.workorders, workorderId, 'Work order'); }
function scopedCatalog(state, catalogId, type) { const cat = find(state.catalog, catalogId, 'Catalog item'); if (type && cat.type !== type) throw new Error(`Choose a ${type} catalog item`); return cat; }
function activeMaterial(item){
 if(item.type==='material'&&item.warehouseArchived===true)throw Error('This warehouse material is archived and cannot be selected for new work or stock activity');
 return item;
}

export function invoiceFor(state, wo) {
  const rows = wo.entries.map(e => ({type:e.type, amount:entryCharge(e), cost:money(e.quantity * e.cost)}));
  const subtotal = type => money(rows.filter(e => e.type === type).reduce((s,e) => s + e.amount, 0));
  const cost = money(rows.reduce((s,e) => s + e.cost, 0));
  const time = subtotal('labor'), materials = subtotal('material'), travel = subtotal('travel');
  const gross = money(time + materials + travel);
  const total = internalOrder(state,wo)&&!wo.invoice?0:money(gross-(wo.invoice?.depositCredit||0));
  return {time, materials, travel, total, directCost:cost, grossProfit:money(total-cost), reserve:money(Math.max(total-cost,0)*state.meta.reserveRate/100)};
}
export function invoicePaymentAccount(state,workorderId){
 const order=woFor(state,workorderId);
 if(!order.invoice)throw Error('Recorded invoice required');
 const groupId=order.invoice.groupId;
 const orders=groupId?state.workorders.filter(item=>item.invoice?.groupId===groupId):[order];
 const dueFor=item=>Math.max(0,money(invoiceFor(state,item).total-(Number(item.invoice.amountPaid)||0)));
 const due=money(orders.reduce((sum,item)=>sum+dueFor(item),0));
 return {order,orders,due,dueFor,key:groupId?'group:'+groupId:'order:'+order.id};
}

export function recordInvoicePayment(state,account,value,helcimReference){
 const {order,orders,due,dueFor}=account;
 if(order.invoice.status==='paid')throw Error('Open invoice required');
 const payment=money(pos(value,'Payment amount'));
 if(payment<=0||payment>due)throw Error('Payment exceeds outstanding balance or rounds to zero');
 let remaining=payment;
 for(const item of orders){
  const applied=Math.min(dueFor(item),remaining);
  remaining=money(remaining-applied);
  item.invoice.amountPaid=money((Number(item.invoice.amountPaid)||0)+applied);
 }
 if(payment===due)for(const item of orders){
  item.invoice.status='paid';item.invoice.paidAt=now();item.status='paid';
 }
 event(state,'invoice.pay',order.id,helcimReference?'Helcim '+helcimReference+' confirmed: '+payment:'Payment confirmed: '+payment);
 return order.invoice;
}

// Money tab only: project totals are the sum of the scoped work orders, not
// an additional ledger line. No approval, closeout, or billing state is written.
export function moneyWorkOrderRows(state){
 const linked=new Map();
 const isActiveInvoice=invoice=>typeof invoice?.number==='string'&&invoice.number.trim()&&!invoice.void&&!invoice.voidedAt&&invoice.status!=='void';
 for(const invoice of state.projectInvoices||[]){
  if(!isActiveInvoice(invoice))continue;
  for(const row of invoice.orders||[]){
   if(!linked.has(row.id))linked.set(row.id,[]);
   linked.get(row.id).push(invoice);
  }
 }
 return (state.workorders||[]).flatMap(order=>{
  if(order.billingHidden||internalOrder(state,order))return [];
  const matches=(linked.get(order.id)||[]).filter(inv=>inv.projectId===order.projectId);
  const own=order.invoice;
  const voided=own&&(own.void||own.voidedAt||own.status==='void');
  const group=matches.length===1&&(!own?.groupId||matches[0].id===own.groupId)?matches[0]:null;
  const invoiced=!voided&&(isActiveInvoice(own)||Boolean(group));
  const invoicing=invoiced?(own||group):null;
  const entries=(order.entries||[]).filter(e=>['labor','material','travel'].includes(e.type)).map(e=>({
   ...e,quantity:Number.isFinite(Number(e.quantity))?Number(e.quantity):0,
   rate:e.type==='travel'&&e.sharedTravel?0:Number(e.rate)||0,cost:Number(e.cost)||0
  }));
  const totals=invoiceFor(state,{...order,entries,invoice:invoicing===group&&!own?null:invoicing});
  const stateKey=invoiced?(invoicing.status==='paid'?'paid':'outstanding'):'unbilled';
  return [{id:order.id,projectId:order.projectId,title:order.title,workStatus:order.status,stateKey,
   ...totals,openBalance:stateKey==='outstanding'?money(Math.max(0,totals.total-(Number(invoicing.amountPaid)||0))):0}];
 });
}
export function moneyStats(state) {
  const sums = {unbilled:0, outstanding:0, paid:0, grossProfit:0, reserve:0, unbilledCount:0, openCount:0, paidCount:0};
  const countedInvoices=new Set();
  for (const wo of state.workorders) {
    if(wo.billingHidden||internalOrder(state,wo)&&!wo.invoice)continue;
    const invoiceKey=wo.invoice?.groupId||wo.id;
    const first=!countedInvoices.has(invoiceKey);
    countedInvoices.add(invoiceKey);
    const x = invoiceFor(state,wo);
    if (!wo.invoice) {
      if (wo.closeout) {sums.unbilled = money(sums.unbilled+x.total); sums.unbilledCount++; sums.grossProfit = money(sums.grossProfit+x.grossProfit); sums.reserve = money(sums.reserve+x.reserve);}
    } else if (wo.invoice.status === 'paid') { sums.paid = money(sums.paid+x.total); if(first)sums.paidCount++; }
    else { sums.outstanding = money(sums.outstanding+Math.max(0,x.total-(wo.invoice.amountPaid||0))); if(first)sums.openCount++; }
  }
  return sums;
}
// Roll up timestamped labor into 1-, 2-, 3-person crew segments by labor type/day.
// Untimed duration entries remain available in the raw work journal and total labor hours.
export function crewSummary(entries) {
  const groups=new Map();
  for(const e of entries)if(!isInternalCostOnly(e)&&e.type==='labor' && e.startTime && e.endTime){
    const key=`${e.date}|${e.catalogId}`;
    if(!groups.has(key))groups.set(key,[]);
    const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
    groups.get(key).push({t:minutes(e.startTime),delta:1,tech:e.tech});
    groups.get(key).push({t:minutes(e.endTime),delta:-1,tech:e.tech});
  }
  const result=[];
  for(const [key,edges] of groups){
    edges.sort((a,b)=>a.t-b.t||a.delta-b.delta);
    const active=new Map(),bucket=new Map();let previous=null;
    for(const edge of edges){
      if(previous!==null && edge.t>previous){
        const crewSize=[...active.values()].filter(x=>x>0).length;
        if(crewSize>0)bucket.set(crewSize,(bucket.get(crewSize)||0)+(edge.t-previous)/60);
      }
      active.set(edge.tech,(active.get(edge.tech)||0)+edge.delta);previous=edge.t;
    }
    const [date,catalogId]=key.split('|');
    for(const [crewSize,crewHours] of bucket)result.push({date,catalogId,crewSize,crewHours:money(crewHours),personHours:money(crewHours*crewSize)});
  }
  return result.sort((a,b)=>a.date.localeCompare(b.date)||a.crewSize-b.crewSize);
}
const addWorkEntry = (state, wo, data, actor, previous=null, enteredFor=null) => {
  if (!approved(wo)) throw new Error('Work is not released until customer signoff');
  if (!previous&&(wo.closeout || wo.invoice)) throw new Error('Closed work order: entries cannot be added');
  const type = text(data.type, 'Entry type', 20);
  if (!['labor','material','travel'].includes(type)) throw new Error('Invalid entry type');
  const cat = scopedCatalog(state, data.catalogId, type);
  const date=validDate(data.date||now().slice(0,10));
  const startTime=String(data.startTime||'').trim(),endTime=String(data.endTime||'').trim();
  const timed=Boolean(startTime||endTime);
  if(enteredFor&&(type==='material'||! /^(hr|hour|hours|h)$/i.test(cat.unit)||!timed&&Number(data.quantity)>24))throw Error('Choose an hourly labor or travel service and no more than 24 hours');
  if(timed&&type==='material')throw Error('Materials use quantities');
  const serviceChanged=previous&&type!=='material'&&previous.catalogId!==cat.id;
  if(serviceChanged&&!/^(hr|hour|hours|h)$/i.test(cat.unit))throw Error('Choose an hourly service');
  const preserveTime=serviceChanged&&date===previous.date&&startTime===(previous.startTime||'')&&endTime===(previous.endTime||'')&&
    (timed||Number(data.quantity)===previous.quantity);
  const quantity=preserveTime?pos(previous.quantity,'Recorded time'):
    timed?pos((timeMinutes(endTime)-timeMinutes(startTime))/60,'Elapsed time'):pos(data.quantity,'Quantity');
  if(previous?.catalogId!==cat.id||quantity>previous.quantity)activeMaterial(cat);
  const project=state.projects.find(p=>p.id===wo.projectId);
  const client=state.customers.find(c=>c.id===project?.customerId);
  const location=type==='material'?(previous?.stockLocation||WAREHOUSE_LOCATION):null;
  const receipt=type==='material'?state.purchases.find(p=>p.catalogId===cat.id&&p.location===location&&Number.isFinite(p.unitCost)):null;
  const cost=previous?.catalogId===cat.id?previous.cost:cat.warehouseUnitCostOverride?cat.cost:receipt?.unitCost??cat.cost;
  const changeId=data.changeId||null;
  const change=changeId?find(wo.changes,changeId,'Change order'):null;
  const signedLine=change?.lines.find(line=>line.catalogId===cat.id);
  if(change&&(change.status!=='approved'||!signedLine))throw Error('Choose an item on the approved change order');
  const isTravel=type==='travel',internal=internalOrder(state,wo);
  if(isTravel&&!/^(hr|hour|hours|h)$/i.test(cat.unit))throw Error('Choose an hourly travel service to record payroll hours');
  if(isTravel&&(!previous||data.sharedTravel!==undefined)&&typeof data.sharedTravel!=='boolean')throw Error('Choose Yes or No for shared travel');
  const sharedTravel=isTravel&&(data.sharedTravel===undefined?previous?.sharedTravel===true:data.sharedTravel);
  const travelBilling=isTravel&&!sharedTravel?(data.travelBilling??previous?.travelBilling):undefined;
  if(isTravel&&!sharedTravel&&(!previous||data.sharedTravel!==undefined||data.travelBilling!==undefined)&&!['trip','hourly'].includes(travelBilling))
   throw Error('Choose base trip or hourly travel billing');
  if(isTravel&&sharedTravel&&(data.travelBilling!==undefined||data.travelCharge!==undefined))throw Error('Shared travel cannot have a client charge');
  const hasTravelCharge=isTravel&&data.travelCharge!==undefined&&data.travelCharge!=='';
  if(hasTravelCharge&&(!travelBilling||signedLine))throw Error('Use the rate approved on the change order');
  if(isTravel&&signedLine&&travelBilling==='trip')throw Error('This change order uses the approved hourly travel rate');
  if(hasTravelCharge&&!/^\d+(?:\.\d{1,2})?$/.test(String(data.travelCharge)))throw Error('Enter a travel charge in dollars and cents');
  const override=hasTravelCharge?pricingNumber(data.travelCharge,'travel charge',100000):null;
  const keepOldTravel=isTravel&&previous?.catalogId===cat.id&&!previous.sharedTravel&&!hasTravelCharge&&!signedLine&&
    (data.travelBilling===undefined||travelBilling==='hourly'&&previous.travelBilling!=='trip'&&!previous.travelRateOverride);
  const travelRateOverride=isTravel&&travelBilling==='hourly'&&(override!==null||keepOldTravel&&previous.travelRateOverride===true);
  let rate=internal||sharedTravel?0:previous?.catalogId===cat.id&&!previous.sharedTravel?previous.rate:signedLine?.rate??orderRate(state,wo,cat,project,client,cost);
  if(isTravel&&!internal&&!sharedTravel){
   if(travelBilling==='trip')rate=override??(previous?.travelBilling==='trip'?previous.rate:DEFAULT_TRIP_CHARGE);
   else rate=override??(keepOldTravel?previous.rate:signedLine?.rate??orderRate(state,wo,cat,project,client,cost));
  }
  if(rate==null)throw Error(isTravel?'Set an hourly travel rate or choose a travel service with a configured rate':'Set a fixed price or record a purchase cost before billing this part');
  const description=type==='material'?text(data.description||'Materials used','Description',1000):text(data.description,'Work notes',1000);
  const entry = {id:id('entry'), at:now(), date, startTime:startTime||null, endTime:endTime||null, type, catalogId:cat.id, name:cat.name, quantity, unit:cat.unit, rate, cost,
    changeId, tech:previous?.tech??staffName(state,enteredFor??actor.email),employeeEmail:previous?previous.employeeEmail:employeeKey(enteredFor??actor.email),createdBy:previous?.createdBy??actor.email,description};
  if(sharedTravel)entry.sharedTravel=true;
  if(travelBilling)entry.travelBilling=travelBilling;
  if(travelRateOverride&&!internal)entry.travelRateOverride=true;
  if(type!=='material')checkTimeEntry(state,previous?.employeeAttribution?{...entry,employeeEmail:attributedEmail(previous)}:entry,previous?.id);
  if(previous){
    if(type==='material'){entry.stockLocation=previous.stockLocation;entry.stockMovementId=previous.stockMovementId;}
    if(previous.clockStartedAt)entry.clockStartedAt=previous.clockStartedAt;
    if(previous.clockEndedAt)entry.clockEndedAt=previous.clockEndedAt;
    return entry;
  }
  const checked=data.receipt?checkWorkReceipt(wo,data.receipt,actor):null;
  wo.entries.push(entry);
  if (type === 'material') {
    entry.stockLocation=location;
    entry.stockMovementId=stockMovement(state,wo,entry,{catalogId:cat.id,location},-quantity,'issue',actor);
    if(checked)saveWorkReceipt(state,wo,{...data.receipt,entryId:entry.id},actor,{...checked,entryId:entry.id});
  }
  if(enteredFor)event(state,'entry.addForEmployee',wo.id,`${entry.id}: ${type}, ${quantity} ${cat.unit}, ${enteredFor}, entered by ${actor.email}`);
  else event(state, 'entry.add', wo.id, `${type}: ${quantity} ${cat.unit} — ${entry.tech}`);
  return entry;
};

const clockFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function clockLocal(timestamp){
  const parts=Object.fromEntries(clockFormat.formatToParts(new Date(timestamp)).map(({type,value})=>[type,value]));
  return {date:parts.year+'-'+parts.month+'-'+parts.day,time:parts.hour+':'+parts.minute};
}
function projectContact(state,customer,data,action){
  let contactId=data.contactId;
  if(data.newContact){
    contactId=applyAction(state,'contact.create',{...data.newContact,customerId:customer.id}).id;
  }else if(contactId===undefined&&action==='project.create')contactId=customer.defaultContactId;
  const contact=contactId?find(customer.contacts||[],contactId,'Contact for this billing client'):null;
  if(data.makeDefault===true){
    if(!contact)throw Error('Choose a contact to make it the billing client default');
    customer.defaultContactId=contact.id;
  }
  return contact?.id||null;
}
const signature = (data) => {
  const raw = String(data.signatureData || '');
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(raw) || raw.length > 230000) throw new Error('Drawn PNG signature is required (max 170 KB)');
  const buf = Buffer.from(raw.slice(22), 'base64');
  if (buf.length < 180 || buf.length > 170000 || buf.subarray(0,8).toString('hex') !== '89504e470d0a1a0a') throw new Error('Invalid PNG signature');
  if (data.consent !== true) throw new Error('Approver must accept the estimate and terms');
  return raw;
};
export function planCatalogImport(state, data) {
  const rows = data.catalog?.materials;
  if (data.format !== 'bci-operations-catalog-staging-v1' || !Array.isArray(rows) || !rows.length || rows.length > 2000) {
    throw Error('Choose a BCI Operations catalog staging JSON file');
  }
  const key = value => String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  const names = new Set(state.catalog.map(item => key(item.name)));
  const skus = new Set(state.catalog.map(item => key(item.sku)));
  const sources = new Set(state.catalog.map(item => key(item.importSource)));
  const pending = [], skipped = [];
  const amount = (value, field) => {
    if (value == null || value === '') return 0;
    if (!['number','string'].includes(typeof value) || !/^\d+(?:\.\d+)?$/.test(String(value))) throw Error('Invalid ' + field);
    return nonneg(value, field);
  };
  for (const row of rows) {
    if (!row || typeof row !== 'object') throw Error('Invalid material row');
    const name = text(row.name, 'Item name', 200);
    const importSource = text(row.sourceName, 'Source item name', 250);
    const manufacturer = row.manufacturer ? text(row.manufacturer, 'Manufacturer', 70) : '';
    const partNumber = row.manufacturerPartNumber ? text(row.manufacturerPartNumber, 'Part number', 64) : '';
    const sku = partNumber || 'BCI-IMP-' + createHash('sha256').update(key(importSource)).digest('hex').slice(0, 24).toUpperCase();
    if (names.has(key(name)) || skus.has(key(sku)) || sources.has(key(importSource))) {
      skipped.push(name);
      continue;
    }
    const price = amount(row.quickBooksSalesPrice, 'sell price');
    const cost = amount(row.quickBooksPurchasePrice, 'purchase cost');
    const review = Array.isArray(row.review) ? row.review.filter(note => typeof note === 'string').slice(0, 20) : [];
    const needsPricing = !price || row.pricingStatus === 'needs_pricing' || review.some(note => /historical billing unit/i.test(note));
    pending.push({
      type:'material', name, sku, group:manufacturer || 'Imported materials',
      unit:row.itemType === 'Cable' ? 'package' : 'each', price, changePrice:price, cost,
      importSource, manufacturer, manufacturerPartNumber:partNumber,
      description:String(row.description ?? '').slice(0, 2000),
      sourceUrl:typeof row.sourceUrl === 'string' ? row.sourceUrl.slice(0, 2000) : '',
      packageLengthFt:Number.isSafeInteger(row.packageLengthFt) && row.packageLengthFt > 0 ? row.packageLengthFt : null,
      needsPricing, review
    });
    names.add(key(name)); skus.add(key(sku)); sources.add(key(importSource));
  }
  return {pending, skipped, ignored:Object.entries(data.catalog).reduce((count,[group,items]) =>
    count + (group !== 'materials' && Array.isArray(items) ? items.length : 0), 0)};
}

export function catalogImportSummary({pending, skipped, ignored}) {
  return {added:pending.length, skipped:skipped.length, ignored,
    needsPricing:pending.filter(item => item.needsPricing).length, examples:pending.slice(0, 8).map(item => item.name)};
}

function planProjectInvoice(state,data,actor){
      const ids=data.workorderIds;
      if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)throw Error('Select at least one work order');
      const orders=ids.map(id=>woFor(state,id));
      const project=find(state.projects,orders[0].projectId,'Project');
      if(orders.some(w=>w.projectId!==project.id||!w.closeout?.reviewedAt||w.invoice||internalOrder(state,w)))throw Error('Select reviewed, uninvoiced work orders from one project');
      if(!['totals','crew','crew-materials','itemized'].includes(data.layout))throw Error('Select an invoice layout');
      const customer=find(state.customers,project.customerId,'Billing client');
      const billingStage=data.billingStage||'progress';
      verifyFinalBilling(state,project,orders,billingStage);
      const allocations=applyDepositCredit(structuredClone(project),orders,data.depositCredit,'BCI preview',actor,w=>invoiceFor(state,w).total);
      const snapshot={layout:data.layout,projectId:project.id,billingStage,depositCredit:money(Object.values(allocations).reduce((s,v)=>s+v,0)),customer:customer.business||customer.name,
        address:customer.address,project:project.name,projectNumber:project.number,po:project.po,
        orders:orders.map(w=>({id:w.id,title:w.title,crew:crewSummary(w.entries),
          entries:w.entries.filter(e=>!e.sharedTravel&&!isInternalCostOnly(e)).map(e=>({id:e.id,type:e.type,date:e.date,name:e.name,catalogId:e.catalogId,unit:e.unit,quantity:e.quantity,
            startTime:e.startTime,endTime:e.endTime,rate:e.rate,...(e.travelBilling?{travelBilling:e.travelBilling}:{}),description:String(data.notes?.[e.id]??e.description??'').trim().slice(0,1000)}))}))};
 return {project,orders,snapshot,fingerprint:createHash('sha256').update(JSON.stringify([snapshot,orders.map(w=>[w.approval,w.closeout,w.entries])])).digest('hex')};
}
export function currentInvoiceDraft(state,draft,actor){
 const result=planProjectInvoice(state,draft.options,actor);
 if(result.fingerprint!==draft.fingerprint)throw Error('The work orders changed. Discard and rebuild this BCI invoice before using it.');
 return result;
}
function activeInvoiceDrafts(state){return state.projectInvoiceDrafts??=[];}
function validateNoDraft(state,orders,except){
 if(activeInvoiceDrafts(state).some(d=>d.id!==except&&d.options.workorderIds.some(id=>orders.some(w=>w.id===id))))
  throw Error('Open the existing BCI invoice for these work orders instead.');
}
function ensureInvoiceCreditAvailable(state,plan,except){
 const credit=plan.snapshot.depositCredit;
 if(!credit)return;
 const reserved=activeInvoiceDrafts(state).filter(row=>row.id!==except&&row.projectId===plan.project.id)
  .reduce((sum,row)=>sum+row.snapshot.depositCredit,0);
 if(money(credit+reserved)>deposits(plan.project).remaining)throw Error('Deposit credit is already reserved on another prepared BCI invoice.');
}
function commitProjectInvoice(state,plan,number,actor,except){
 const {orders,project,snapshot}=plan;
 if(state.workorders.some(w=>w.invoice?.number?.trim().toLowerCase()===number.toLowerCase()))throw Error('QuickBooks invoice number already recorded');
 ensureInvoiceCreditAvailable(state,plan,except);
 const sentAt=now();
 const allocations=applyDepositCredit(project,orders,snapshot.depositCredit,number,actor,w=>invoiceFor(state,w).total);
 const result={...snapshot,id:id('invoice'),number,sentAt,createdBy:actor.email};
 (state.projectInvoices??=[]).push(result);
 for(const w of orders){
  w.invoice={groupId:result.id,status:invoiceFor(state,w).total===allocations[w.id]?'paid':'sent',number,sentAt,depositCredit:allocations[w.id],amountPaid:0,paidAt:null};
  w.status=w.invoice.status==='paid'?'paid':'invoiced';
 }
 event(state,'invoice.group',result.id,number);return result;
}

export function applyAction(state, action, data={}, actor={email:'system'}) {
  if (!state || typeof action !== 'string' || !data || typeof data !== 'object') throw new Error('Invalid action');
  if(action.startsWith('trash.')||/^(customer|project|workorder|inventory|catalog)\.delete$/.test(action)||/^(customer|project|workorder)\.update$/.test(action))return handleRecordAction(state,action,data,actor);
  if(['contact.update','contact.delete'].includes(action))return handleContactEdit(state,action,data,actor);
  if(action==='pricing.profile.save')return savePricing(state,data,actor);
  if(action.startsWith('ticket.'))return ticketAction(state,action,data,actor);
  if(action.startsWith('estimate.'))return estimateAction(state,action,data,actor,fields=>applyAction(state,'project.create',fields,actor),fields=>applyAction(state,'workorder.create',fields,actor));
  if(['project.schedule','workorder.schedule','calendar.appointment'].includes(action))return calendarAction(state,action,data,actor);
  if(action==='dashboard.layout')return saveDashboardLayout(state,actor,data);
  if(action==='vehicles.cleanup')return completeAssignedCleanup(state,data,actor);
  if(action==='vehicles.manage')return vehiclesAction(state,data,actor);
  if(action==='businessManager.manage')return businessManagerAction(state,data,actor);
  if(action==='staff.profileViews')return saveProfileView(state,actor,data);
  if(action.startsWith('staff.'))return staffAction(state,action,data,actor,fields=>applyAction(state,'workorder.create',fields,actor));
  if(['project.close','project.followup','billing.deposit'].includes(action))return projectWorkflow(state,action,data,actor);
  let result = {};
  switch(action) {
    case 'customer.create': {
      const customer = {
        id:id('customer'), name:text(data.name,'Billing client name',100), business:String(data.business||'').trim().slice(0,150),
        email:text(data.email,'Billing client email',150), financeEmail:String(data.financeEmail||'').trim().slice(0,150),
        phone:text(data.phone,'Billing client phone',80), address:text(data.address,'Billing address',300),
        contacts:[], createdAt:now(),createdBy:actor.email
      };
      state.customers.push(customer); event(state,action,customer.id,customer.name); result=customer; break;
    }
    case 'contact.create': {
      const customer = find(state.customers,data.customerId,'Billing client');
      const contact = {id:id('contact'), name:text(data.name,'Contact name',100),
        phone:text(data.phone,'Contact phone',80), email:String(data.email||'').trim().slice(0,150)};
      (customer.contacts ??= []).push(contact);
      event(state,action,contact.id,customer.id); result=contact; break;
    }
    case 'project.create': {
      const customer = find(state.customers,data.customerId,'Billing client');
      const abbreviation=projectAbbreviation(data.abbreviation);
      const contactId=projectContact(state,customer,data,action);
      const project = {id:id('project'), customerId:customer.id, contactId, abbreviation, name:text(data.name,'Project name'), site:text(data.site||'Site not specified','Site',250), po:String(data.po||'').slice(0,80), createdAt:now(),createdBy:actor.email};
      const largest=state.projects.reduce((max,p)=>/^\d{2}-\d{3,}$/.test(p.number||'')?Math.max(max,Number(p.number.split('-')[1])):max,283);
      state.meta??={};
      const sequence=Math.max(largest,state.meta.projectSequence||0)+1;
      const year=new Intl.DateTimeFormat('en-US',{year:'2-digit',timeZone:'America/New_York'}).format(new Date());
      project.number=year+'-'+String(sequence).padStart(3,'0');
      state.meta.projectSequence=sequence;
      if(data.serviceCategory){
        if(!serviceCategories.includes(data.serviceCategory))throw Error('Select a service rate category');
        project.serviceCategory=data.serviceCategory;
      }
      state.projects.push(project); event(state,action,project.id,project.name); result=project; break;
    }
    case 'project.contact': {
      const project=find(state.projects,data.projectId,'Project');
      const customer=find(state.customers,project.customerId,'Billing client');
      project.contactId=projectContact(state,customer,data,action);
      event(state,action,project.id,project.contactId||'Contact cleared');result=project;break;
    }
    case 'workorder.create': {
      const project=find(state.projects,data.projectId,'Project');
      if(data.pricingProfileId&&!clientPricingChoices(state,state.customers.find(item=>item.id===project.customerId)).some(profile=>profile.id===data.pricingProfileId))throw Error('Choose a pricing profile available to this client');
      const workorderNumber=nextWorkOrderNumber(state,project);
      const title=`${project.number||project.name} · Work Order ${workorderNumber}`;
      const wo = {id:id('wo'), projectId:data.projectId, title, workorderNumber, description:text(data.description,'Scope',2000), status:'awaiting-signoff', createdAt:now(), approvedAt:null, approval:null, changes:[], entries:[], closeout:null, invoice:null};
      const tag=normalizeWorkOrderTag(data.tag);
      if(tag)wo.tag=tag;
      if(data.pricingProfileId)wo.pricingProfileId=data.pricingProfileId;
      wo.createdBy=actor.email;
      if(internalProject(state,project))wo.internalTask=true;
      if(project.closedAt){project.reopenedAt=now();project.reopenedBy=actor.email;delete project.closedAt;delete project.closedBy;event(state,'project.reopen',project.id,actor.email);}
      state.workorders.unshift(wo); event(state,action,wo.id,wo.title); result=wo; break;
    }
    case 'workorder.setTag': {
      if(actor?.role!=='admin')throw Error('Administrator access is required to edit the work order tag.');
      const wo=woFor(state,data.workorderId);
      if(!Object.hasOwn(data,'tag'))throw Error('Provide a tag or leave it blank to clear.');
      const before=wo.tag||'';
      if(data.expectedTag!==before)throw Error('This tag changed. Refresh before editing.');
      const tag=normalizeWorkOrderTag(data.tag);
      if(tag!==before){
        if(tag)wo.tag=tag;else delete wo.tag;
        event(state,action,wo.id,JSON.stringify({from:before,to:tag,by:actor.email}));
      }
      result={id:wo.id,tag};break;
    }
    case 'workorder.approve': {
      const wo = woFor(state,data.workorderId);
      if (wo.approvedAt) throw new Error('Original scope has already been approved');
      const signedBy = text(data.signedBy,'Approver name',120);
      wo.approval={signedBy, at:now(), scope:wo.description, acknowledged:true, method:'drawn-on-device', signatureData:signature(data), recordedBy:actor.email, signerIdentityUnverified:true};
      wo.approvedAt=now(); wo.status='released'; event(state,action,wo.id,`Demo acknowledgment by ${signedBy}`); result=wo.approval; break;
    }
    case 'change.create': {
      const wo=woFor(state,data.workorderId);
      if (!approved(wo) || wo.closeout) throw new Error('Change requires a released, open work order');
      const category=text(data.category,'Change type',20);
      if (!['add','move','remove'].includes(category)) throw new Error('Choose Add, Move, or Remove');
      const project=state.projects.find(item=>item.id===wo.projectId);
      const client=state.customers.find(item=>item.id===project?.customerId);
      const lines=(Array.isArray(data.lines)?data.lines:[]).map(line=>{
        const item=activeMaterial(scopedCatalog(state,line.catalogId));
        const rate=orderRate(state,wo,item,project,client,item.cost,'change');
        if(rate==null)throw Error('Set a price before quoting '+item.name);
        return {catalogId:item.id,name:item.name,type:item.type,unit:item.unit,quantity:pos(line.quantity,'Quantity'),rate};
      });
      if (!lines.length) throw new Error('Add at least one catalog item');
      const change={id:id('co'), at:now(), category, description:text(data.description,'Change scope',1500), lines, estimatedTotal:money(lines.reduce((s,l)=>s+l.quantity*l.rate,0)), status:'awaiting-signoff', signedBy:null, signedAt:null, note:'Estimated T&M: final amount may be higher or lower. Expedited shipping and office coordination may apply; receipts on request.'};
      wo.changes.push(change); event(state,action,wo.id,change.description); result=change; break;
    }
    case 'change.approve': {
      const wo=woFor(state,data.workorderId);
      const co=find(wo.changes,data.changeId,'Change order');
      if (co.status !== 'awaiting-signoff') throw new Error('Change already approved');
      const signedBy=text(data.signedBy,'Approver name',120);
      co.status='approved'; co.signedBy=signedBy; co.signedAt=now(); co.signatureData=signature(data); co.recordedBy=actor.email; co.signerIdentityUnverified=true; co.approvedSnapshot=JSON.parse(JSON.stringify({description:co.description,lines:co.lines,estimate:co.estimatedTotal,note:co.note}));
      event(state,action,wo.id,`Change ${co.id} demo acknowledged by ${signedBy}`); result=co; break;
    }
    case 'inventory.commitFieldPurchase': return commitFieldPurchase(state,data,actor);
    case 'inventory.receive': {
      if(data.warehouseReceive===true)return receiveWarehouseParts(state,data,actor);
      if(data.receipt!=null)throw Error('Use Receive Parts to attach a Warehouse receipt');
      const cat=activeMaterial(scopedCatalog(state,data.catalogId,'material'));
      const location=WAREHOUSE_LOCATION, quantity=pos(data.quantity,'Quantity');
      let stock=state.inventory.find(x=>x.catalogId===cat.id&&x.location===location);
      if(!stock){stock={id:id('stock'),catalogId:cat.id,location,quantity:0};state.inventory.push(stock);}
      stock.quantity=money(stock.quantity+quantity);
      const purchase={id:id('purchase'),at:now(),date:text(data.date||now().slice(0,10),'Date',10),vendor:text(data.vendor||'Unspecified vendor','Vendor'),catalogId:cat.id,quantity,unitCost:nonneg(data.unitCost??cat.cost,'Unit cost'),location,card:text(data.card||'Unspecified card','Card',100),reference:String(data.reference||'').slice(0,100),category:'Materials'};
      state.purchases.unshift(purchase);
      state.movements.unshift({id:id('move'),at:now(),type:'receive',catalogId:cat.id,quantity,location,workorderId:null,note:`${purchase.vendor} / ${purchase.reference}`});
      event(state,action,purchase.id,`${cat.name} +${quantity} at ${location}`); result=purchase; break;
    }
    case 'purchase.create': {
      const purchase={id:id('purchase'),at:now(),date:text(data.date||now().slice(0,10),'Date',10),vendor:text(data.vendor,'Vendor'),catalogId:null,quantity:1,unitCost:nonneg(data.amount,'Amount'),location:'',card:text(data.card||'Unspecified card','Card',100),reference:String(data.reference||'').slice(0,100),category:text(data.category||'Other','Category',60)};
      state.purchases.unshift(purchase);event(state,action,purchase.id,`${purchase.vendor} — ${purchase.category}`);result=purchase;break;
    }
    case 'entry.editAdminNote':
    case 'entry.editNote': {
      const wo=woFor(state,data.workorderId);
      const entry=find(wo.entries,data.entryId,'Field journal entry');
      if(action==='entry.editAdminNote'){
        if(!wo.approvedAt||actor.role!=='admin'||!['labor','travel'].includes(entry.type))throw Error('Administrator access required to edit this journal note');
      }else if(!wo.approvedAt||!ownsJournalNote(entry,actor.email))throw Error('You can only edit your own notes on a released work order');
      if((entry.journalNoteRevision||'')!==data.revision)throw Error('This note changed. Refresh the work order and try again');
      // Note overlay is journal-only; neither the approved payroll row nor billing snapshot changes.
      const old=structuredClone(entry);
      entry.journalNote=text(data.note,'Work notes',1000);
      entry.journalNoteRevision=id('note');
      logEntryChange(state,wo,action,actor,old,entry);
      result={id:entry.id,journalNote:entry.journalNote,journalNoteRevision:entry.journalNoteRevision};break;
    }
    case 'entry.editOwnTime':
    case 'entry.update':
    case 'entry.remove': {
      const wo=woFor(state,data.workorderId);
      const ownTime=action==='entry.editOwnTime';
      if(ownTime){
        const entry=find(wo.entries,data.entryId,'Field journal entry');
        const email=employeeKey(attributedEmail(entry)||(String(entry.tech||'').includes('@')?entry.tech:''));
        if(!['labor','travel'].includes(entry.type)||!email||email!==employeeKey(actor.email))throw Error('You can only edit your own time');
        if(!data.date)throw Error('Enter a valid date');
        if(Boolean(entry.startTime&&entry.endTime)!==Boolean(data.startTime&&data.endTime)||Boolean(data.startTime)!==Boolean(data.endTime))throw Error('Use the original entry’s timing method');
        if(!data.startTime&&Number(data.quantity)>24)throw Error('Enter no more than 24 hours per day');
      }
      return editWorkEntry(state,wo,ownTime?'entry.update':action,data,actor,entry=>addWorkEntry(state,wo,{
        type:entry.type,catalogId:ownTime?entry.catalogId:data.catalogId||entry.catalogId,date:data.date,
        startTime:data.startTime,endTime:data.endTime,quantity:data.quantity,
        description:data.description,sharedTravel:ownTime?undefined:data.sharedTravel,travelBilling:ownTime?undefined:data.travelBilling,travelCharge:ownTime?undefined:data.travelCharge,changeId:entry.changeId,location:entry.stockLocation
      },actor,entry));
    }
    case 'receipt.add': return saveWorkReceipt(state,woFor(state,data.workorderId),data,actor);
    case 'entry.materialDraft': {
      result=updateMaterialDraft(state,data,actor);break;
    }
    case 'entry.importHoursApply': return applyWorkHours(state,data,actor);
    case 'entry.addForEmployee': {
      if(actor.role!=='admin'||!['workorders.view','entry.add','staff.manage'].every(key=>actor.permissions?.includes(key)))throw Error('Employer work-order entry access required');
      const email=employeeKey(data.employeeEmail);
      const targets=(state.users||[]).filter(row=>employeeKey(row.email)===email);
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email===employeeKey(actor.email)||targets.length!==1||targets[0].active===false||!['tech','office','admin'].includes(targets[0].role))throw Error('Choose a different active employee');
      if(!['labor','travel'].includes(data.type)||data.receipt||data.crew)throw Error('Log labor or travel for one employee');
      const wo=woFor(state,data.workorderId);
      if((state.projectInvoices||[]).some(invoice=>invoice.orders?.some(row=>row.id===wo.id||row.workorderId===wo.id)))throw Error('An invoice already contains this order. Use an invoice adjustment instead.');
      if(typeof data.submissionId!=='string'||!/^[0-9a-f-]{36}$/i.test(data.submissionId))throw Error('Reload the form before submitting time');
      const existing=wo.entries.find(entry=>entry.submissionId===data.submissionId&&entry.createdBy===actor.email);
      if(existing){if(existing.employeeEmail!==email)throw Error('This form was already submitted for another employee');return existing;}
      if((state.activeClocks||[]).some(clock=>employeeKey(clock.email)===email&&(!clock.workDate||clock.workDate===data.date)))throw Error('The employee has a running clock for this date. Clock out before adding time.');
      result=addWorkEntry(state,wo,data,actor,null,email);
      result.submissionId=data.submissionId;
      break;
    }
    case 'entry.add': {
      const wo=woFor(state,data.workorderId);
      if(data.crew)throw Error('Each employee must record their own time.');
      if(data.receipt&&data.type!=='material')throw Error('Attach receipts to materials or the work order.');
      if(data.submissionId&&typeof data.submissionId==='string'&&/^[0-9a-f-]{36}$/i.test(data.submissionId)){
        const existing=wo.entries.find(entry=>entry.submissionId===data.submissionId&&entry.employeeEmail===employeeKey(actor.email));
        if(existing)return existing;
      }
      result=addWorkEntry(state,wo,data,actor);
      if(data.submissionId&&typeof data.submissionId==='string'&&/^[0-9a-f-]{36}$/i.test(data.submissionId))result.submissionId=data.submissionId;
      if(data.type==='material'&&data.draftId)updateMaterialDraft(state,{...data,clear:true},actor);
      break;
    }
    case 'clock.in': {
      const wo=woFor(state,data.workorderId);
      if(!approved(wo)||wo.closeout||wo.invoice)throw Error('Clock in requires an approved, open work order');
      const clocks=state.activeClocks??=[];
      if(clocks.some(clock=>clock.email===actor.email))throw Error('Clock out of your current work order first');
      const defaults=(state.clockDefaults??=[]);
      const previous=defaults.find(value=>value.email===actor.email);
      const tech=staffName(state,actor.email);
      const catalogId=scopedCatalog(state,data.catalogId??previous?.catalogId,'labor').id;
      const startedAt=now();
      checkTimeEntry(state,{tech,employeeEmail:employeeKey(actor.email),date:clockLocal(startedAt).date});
      if(clocks.some(clock=>employeeKey(clock.email)===employeeKey(actor.email)))throw Error('That employee already has a running clock');
      const clock={id:id('clock'),email:actor.email,workorderId:wo.id,tech,catalogId,startedAt,workDate:clockLocal(startedAt).date};
      clocks.push(clock);
      if(previous)Object.assign(previous,{tech,catalogId});else defaults.push({email:actor.email,tech,catalogId});
      event(state,action,wo.id,tech);result=clock;break;
    }
    case 'clock.out':
    case 'clock.cancel': {
      const clocks=state.activeClocks||[];
      const clock=clocks.find(c=>c.email===actor.email&&c.id===data.clockId&&c.workorderId===data.workorderId);
      if(!clock)throw Error('This clock is no longer running');
      const wo=woFor(state,clock.workorderId);
      if(action==='clock.out'){
        const endedAt=now(),start=clockLocal(clock.startedAt),end=clockLocal(endedAt);
        const elapsed=Math.floor(Date.parse(endedAt)/60000)-Math.floor(Date.parse(clock.startedAt)/60000);
        const localElapsed=timeMinutes(end.time)-timeMinutes(start.time);
        if(start.date!==end.date||elapsed!==localElapsed)throw Error('Clock crossed midnight or a time change. Cancel it and log the time manually by date.');
        if(elapsed<=0)throw Error('Clock out after at least one recorded minute');
        const entry=addWorkEntry(state,wo,{type:'labor',catalogId:clock.catalogId,tech:clock.tech,date:start.date,startTime:start.time,endTime:end.time,description:data.description},actor);
        Object.assign(entry,{clockStartedAt:clock.startedAt,clockEndedAt:endedAt});
        result=entry;
      }else result={id:clock.id};
      state.activeClocks=clocks.filter(c=>c.id!==clock.id);
      event(state,action,wo.id,clock.tech);break;
    }
    case 'payroll.other': throw Error('Add shop time or leave from My Time & Profile.');
    case 'payroll.reopen': result=reopenPayroll(state,data,actor);break;
    case 'payroll.approve': result=approvePayroll(state,data,actor);break;
    case 'payroll.markPaid': result=markPayrollPaid(state,data,actor);break;
    case 'workorder.close': {
      const wo=woFor(state,data.workorderId);
      if(wo.closeout){result=wo.closeout;break;}
      if(!approved(wo))throw Error('Work order cannot be closed');
      if((state.activeClocks||[]).some(clock=>clock.workorderId===wo.id))throw Error('Clock out before submitting this work order');
      if (wo.changes.some(c=>c.status!=='approved')) throw new Error('Approve or remove pending changes before closeout');
      if (!wo.entries.length) throw new Error('Add at least one work entry');
      wo.closeout={at:now(), submittedEmail:actor.email, submittedBy:staffName(state,actor.email), originalEntries:JSON.parse(JSON.stringify(wo.entries)), originalChanges:JSON.parse(JSON.stringify(wo.changes)), originalApproval:JSON.parse(JSON.stringify(wo.approval))};
      wo.status='ready-for-review';delete wo.correctionRequest;queueReview(state,wo,actor);event(state,action,wo.id,`Submitted by ${wo.closeout.submittedBy}`);result=wo.closeout;break;
    }
    case 'invoice.prepare': {
      const plan=planProjectInvoice(state,data,actor);
      validateNoDraft(state,plan.orders);ensureInvoiceCreditAvailable(state,plan);
      const token=randomUUID();
      const draft={id:token,reference:'BCI-'+token.slice(0,8).toUpperCase(),createdAt:now(),createdBy:actor.email,projectId:plan.project.id,
       options:{layout:plan.snapshot.layout,workorderIds:plan.orders.map(w=>w.id),billingStage:plan.snapshot.billingStage,depositCredit:plan.snapshot.depositCredit,
        notes:Object.fromEntries(plan.snapshot.orders.flatMap(o=>o.entries.map(e=>[e.id,e.description])))},
       fingerprint:plan.fingerprint,snapshot:plan.snapshot};
      activeInvoiceDrafts(state).push(draft);
      event(state,action,draft.id,draft.reference);result={id:draft.id,reference:draft.reference};break;
    }
    case 'invoice.link':
    case 'invoice.issue':
    case 'invoice.discard': {
      const draft=find(activeInvoiceDrafts(state),data.id,'BCI invoice');
      if(draft.handoff?.status==='sending')throw Error('The office email is still being sent.');
      if(action!=='invoice.discard'){
        const plan=currentInvoiceDraft(state,draft,actor);
        validateNoDraft(state,plan.orders,draft.id);
        const issued=action==='invoice.issue';
        result=commitProjectInvoice(state,plan,issued?draft.reference:text(data.number,'QuickBooks invoice number',80),actor,draft.id);
        if(issued)result.issuedByBCI=true;
        result.bciReference=draft.reference;
        if(draft.handoff)result.officeHandoff=structuredClone(draft.handoff);
      }else{
        if(data.confirmation!=='DISCARD')throw Error('Confirm discarding the prepared invoice');
        event(state,action,draft.id,draft.reference);result={id:draft.id};
      }
      state.projectInvoiceDrafts=state.projectInvoiceDrafts.filter(d=>d!==draft);
      break;
    }
    case 'invoice.group': {
      const plan=planProjectInvoice(state,data,actor);
      validateNoDraft(state,plan.orders);
      result=commitProjectInvoice(state,plan,text(data.number,'QuickBooks invoice number',80),actor);break;
    }
    case 'invoice.record': {
      const wo=woFor(state,data.workorderId);
      validateNoDraft(state,[wo]);
      if (!wo.closeout?.reviewedAt || wo.invoice || internalOrder(state,wo)) throw new Error('Office-reviewed, uninvoiced work order required');
      if(state.projects.find(p=>p.id===wo.projectId)?.closedAt)throw Error('Use final billing on a closed project');
      const number=text(data.number,'QuickBooks invoice number',80);
      if(state.workorders.some(w=>w.invoice?.number?.trim().toLowerCase()===number.toLowerCase()))throw Error('QuickBooks invoice number already recorded');
      wo.invoice={status:'sent',number,sentAt:now(),amountPaid:0,paidAt:null};wo.status='invoiced';event(state,action,wo.id,wo.invoice.number);result=wo.invoice;break;
    }
    case 'invoice.pay': {
      const account=invoicePaymentAccount(state,data.workorderId);
      if(state.helcimCheckouts?.some(item=>item.invoiceKey===account.key&&item.status==='open'))
        throw Error('Check the open Helcim checkout before recording another payment.');
      result=recordInvoicePayment(state,account,data.amount);
      break;
    }
    case 'catalog.import': {
      const plan = planCatalogImport(state, data);
      for (const item of plan.pending) state.catalog.push({id:id('cat'), ...item});
      result = catalogImportSummary(plan);
      if (result.added) event(state, action, 'catalog', 'Imported ' + result.added + ' materials');
      break;
    }
    case 'catalog.create': {
      const type=text(data.type,'Item type',30);
      if(!['material','labor','travel'].includes(type))throw new Error('Invalid catalog type');
      const serviceEntry=data.serviceEntry===true;
      if(serviceEntry&&(type==='material'||data.inventoryEdit===true))throw Error('Choose a labor or travel service');
      const name=text(data.name,'Item name',200), group=text(serviceEntry&&!String(data.group||'').trim()?(type==='labor'?'Labor':'Travel'):data.group,'Group',70);
      let sku=String(data.sku||'').trim().toUpperCase().slice(0,64);
      if(!sku)sku=`BCI-${Math.random().toString(36).slice(2,10).toUpperCase()}`;
      if(state.catalog.some(x=>x.sku===sku))throw new Error('SKU already exists');
      const item={id:id('cat'),group,name,type,sku,unit:text(serviceEntry?'hr':data.unit,'Unit',15)};
      if(serviceEntry)Object.assign(item,{price:0,changePrice:0,cost:0,needsPricing:true});
      else if(data.inventoryEdit===true){
        if(type!=='material')throw Error('Inventory can only add material items');
        const standard=data.price===undefined?0:warehouseNumber(data.price,'Base rate');
        const change=data.changePrice===undefined?standard:warehouseNumber(data.changePrice,'Change rate');
        const cost=data.cost===undefined?0:warehouseNumber(data.cost,'Unit cost');
        Object.assign(item,updatedPartInfo(state,item,data),{price:standard,changePrice:change,cost,
          needsPricing:!(standard>0&&change>0),needsUnitCost:data.cost===undefined,warehouseUnitCostOverride:data.cost!==undefined});
      }else Object.assign(item,{price:nonneg(data.price,'Base rate'),changePrice:nonneg(data.changePrice,'Change rate'),cost:nonneg(data.cost,'Estimated cost')});
      state.catalog.push(item);event(state,action,item.id,sku);result=item;break;
    }
    case 'pricing.client': {
      const client=find(state.customers,data.customerId,'Billing client');
      if(data.markup==='')delete client.partsMarkup;
      else client.partsMarkup=pricingNumber(data.markup,'markup percentage',10000);
      const updated=repriceOpenOrders(state,{customerId:client.id});
      event(state,action,client.id,'Updated default parts markup');result={updated};break;
    }
    case 'pricing.part': {
      const item=scopedCatalog(state,data.catalogId,'material');
      const client=find(state.customers,data.customerId,'Billing client');
      const rule=partRule(data);
      const targets=data.copyAll===true?state.customers:[client];
      for(const target of targets){
        if(rule)(target.partPricing??={})[item.id]={...rule};
        else if(target.partPricing)delete target.partPricing[item.id];
      }
      const updated=repriceOpenOrders(state,{catalogId:item.id,...(data.copyAll===true?{}:{customerId:client.id})});
      event(state,action,item.id,'Applied part rule to '+targets.length+' billing clients');result={updated,clients:targets.length};break;
    }
    case 'pricing.project': {
      const project=find(state.projects,data.projectId,'Project');
      if(data.serviceCategory&&!serviceCategories.includes(data.serviceCategory))throw Error('Select a service rate category');
      project.serviceCategory=data.serviceCategory||null;
      const updated=repriceOpenOrders(state,{projectId:project.id});
      event(state,action,project.id,'Updated service category');result={updated};break;
    }
    case 'catalog.update': {
      const item=scopedCatalog(state,data.catalogId);
      if(data.futureOnly===true){
        if(item.type!=='material'||item.warehouseArchived===true||Object.keys(data).some(field=>!['catalogId','price','changePrice','futureOnly'].includes(field)))throw Error('Choose an active material and its default prices.');
        const price=pricingNumber(data.price,'base rate'),changePrice=pricingNumber(data.changePrice,'change-order rate');
        if(price<=0||item.needsPricing&&!item.warehouseImportV2&&changePrice<=0)throw Error('Enter positive prices for this material.');
        Object.assign(item,{price,changePrice,needsPricing:false});
        event(state,action,item.id,item.name);result=item;break;
      }
      if(data.inventoryEdit===true){
        if(item.type!=='material')throw Error('Inventory can only edit material items');
        const patch=updatedPartInfo(state,item,data);
        for(const field of ['price','changePrice','cost'])if(data[field]!==undefined)
          patch[field]=warehouseNumber(data[field],field==='cost'?'Unit cost':field==='price'?'Base rate':'Change rate');
        if('cost' in patch){patch.warehouseUnitCostOverride=true;patch.needsUnitCost=false;}
        if(('price' in patch||'changePrice' in patch)&&item.needsPricing)
          patch.needsPricing=!((patch.price??item.price)>0&&(item.warehouseImportV2===true||(patch.changePrice??item.changePrice)>0));
        // Inventory edits only set defaults for future entries, never existing work or invoices.
        Object.assign(item,patch);
        event(state,action,item.id,item.name);result=item;break;
      }
      for(const field of ['price','changePrice','cost'])if(data[field]!==undefined)item[field]=nonneg(data[field],field);
      if(item.warehouseImportV2===true&&data.cost!==undefined){item.needsUnitCost=false;item.warehouseUnitCostOverride=true;}
      if(data.price!==undefined && (item.warehouseImportV2===true || item.price > 0 && item.changePrice > 0)) item.needsPricing = !(item.price > 0);
      if(data.serviceRates!==undefined){
        if(item.type==='material'||!data.serviceRates||typeof data.serviceRates!=='object'||Array.isArray(data.serviceRates))throw Error('Invalid service rates');
        const rates={};
        for(const category of serviceCategories){
          const value=data.serviceRates[category];
          if(value!==''&&value!=null)rates[category]=pricingNumber(value,'service rate');
        }
        item.serviceRates=rates;
      }
      if(data.price!==undefined||data.serviceRates!==undefined)repriceOpenOrders(state,{catalogId:item.id});
      event(state,action,item.id,item.name);result=item;break;
    }
    case 'inventory.transfer': {
      const cat=activeMaterial(scopedCatalog(state,data.catalogId,'material')), from=text(data.from,'From',100),to=text(data.to,'To',100),quantity=pos(data.quantity,'Quantity');
      if(from===to)throw new Error('Locations must be different');
      for(const [location,delta] of [[from,-quantity],[to,quantity]]){
        let stock=state.inventory.find(x=>x.catalogId===cat.id&&x.location===location);
        if(!stock){stock={id:id('stock'),catalogId:cat.id,location,quantity:0};state.inventory.push(stock);}
        stock.quantity=money(stock.quantity+delta);
        state.movements.unshift({id:id('move'),at:now(),type:'transfer',catalogId:cat.id,quantity:delta,location,workorderId:null,note:`Transfer ${from} → ${to} by ${actor.email}`});
      }
      event(state,action,cat.id,`${quantity} ${from} → ${to}`);result={quantity,from,to};break;
    }
    case 'inventory.adjust': {
      const cat=activeMaterial(scopedCatalog(state,data.catalogId,'material'));
      const isCount=data.mode==='count';
      if(data.mode!==undefined&&!isCount)throw Error('Invalid adjustment mode');
      const location=isCount?WAREHOUSE_LOCATION:text(data.location,'Location',100);
      let stock=state.inventory.find(x=>x.catalogId===cat.id&&x.location===location);
      const current=stock?.quantity??0;
      let quantity;
      if(isCount){
        const expected=warehouseNumber(data.expectedQuantity,'Previous on-hand count',true);
        if(expected!==current)throw Error('The warehouse count changed. Refresh the inventory grid and count again.');
        quantity=money(warehouseNumber(data.quantity,'New on-hand count')-current);
      }else quantity=Number(data.quantity);
      if(!Number.isFinite(quantity)||Math.abs(quantity)>(isCount?2e6:1e5))throw new Error('Invalid adjustment amount');
      const reason=text(data.reason,'Audit reason',400);
      if(isCount&&quantity===0){result=stock??{catalogId:cat.id,location,quantity:0};break;}
      if(!stock){stock={id:id('stock'),catalogId:cat.id,location,quantity:0};state.inventory.push(stock);}
      stock.quantity=money(stock.quantity+quantity);
      state.movements.unshift({id:id('move'),at:now(),type:'audit-adjustment',catalogId:cat.id,quantity,location,workorderId:null,note:`${reason} — ${actor.email}`});
      event(state,action,cat.id,reason);result=stock;break;
    }
    case 'profiles.save': {
      const name=text(data.name,'Profile name',80);
      const profiles=state.permissionProfiles ??= [];
      const existing=data.id ? find(profiles,data.id,'Permission profile') : null;
      if(profiles.some(profile=>profile.id!==existing?.id&&profile.name.toLowerCase()===name.toLowerCase())) throw new Error('A profile already uses that name');
      const next=normalizeProfileAccess(data,{repairReadPrerequisites:true});
      const before=existing?structuredClone(existing):null;
      const profile=existing||{id:id('profile')};
      Object.assign(profile,{name,...next});
      if(!existing) profiles.push(profile);
      event(state,action,profile.id,name);
      state.events[0].actor=actor.email;
      state.events[0].changes={before,after:structuredClone(profile)};
      result=profile;break;
    }
    case 'users.remove': {
      if(actor.role!=='admin')throw Error('Admin access required');
      const email=text(data.email,'Email',180).toLowerCase();
      if(email===employeeKey(actor.email))throw Error('You cannot remove your own account');
      const configuredAdmins=(process.env.BCI_ADMIN_EMAILS||'').split(',').map(employeeKey).filter(email=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
      const local=process.env.APP_AUTH_MODE==='local';
      if(configuredAdmins.includes(email)||local&&email==='local-admin@example.invalid')throw Error('This deployment administrator is protected');
      const matches=(state.users||[]).filter(user=>employeeKey(user.email)===email);
      if(matches.length!==1)throw Error('The teammate is missing or has a duplicate account');
      if(data.confirmation!==email)throw Error('To confirm, enter the exact Team email');
      const target=matches[0];
      if(target.role==='admin'&&target.active!==false&&!configuredAdmins.length&&!local&&
        !(state.users||[]).some(user=>user!==target&&user.role==='admin'&&user.active!==false))throw Error('Keep at least one active administrator');
      if((state.activeClocks||[]).some(clock=>employeeKey(clock.email)===email))throw Error('This teammate has a running clock. Resolve it before removing the account.');
      state.users=state.users.filter(user=>user!==target);
      if(state.notificationUsers)state.notificationUsers=state.notificationUsers.filter(user=>employeeKey(user.email)!==email);
      if(state.profileViews)state.profileViews=state.profileViews.filter(user=>employeeKey(user.email)!==email);
      if(state.dashboardLayouts)state.dashboardLayouts=state.dashboardLayouts.filter(user=>employeeKey(user.email)!==email);
      event(state,action,email,'Team access removed; work and payroll history retained');
      state.events[0].actor=actor.email;
      result={id:email,email,removed:true};
      break;
    }
    case 'users.set': {
      const email=text(data.email,'Email',180).toLowerCase();
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new Error('Invalid email');
      const role=text(data.role,'Role',30);
      if(!['tech','office','admin'].includes(role))throw new Error('Invalid role');
      const profileId=data.profileId ? find(state.permissionProfiles||[],data.profileId,'Permission profile').id : null;
      if(profileId&&role!=='tech') throw new Error('Custom profiles require a custom profile assignment');
      state.users ||= [];
      const user=state.users.find(x=>x.email.trim().toLowerCase()===email);
      const active=data.active!==false;
      const protectedAdmin=(process.env.BCI_ADMIN_EMAILS||'').split(',').some(x=>x.trim().toLowerCase()===email)||process.env.APP_AUTH_MODE==='local'&&email==='local-admin@example.invalid';
      if(email===employeeKey(actor.email)&&(!active||role!=='admin'))throw Error('You cannot disable or demote your own account');
      if(protectedAdmin&&(!active||role!=='admin'))throw Error('This deployment administrator is protected');
      if(user?.role==='admin'&&user.active!==false&&(!active||role!=='admin')&&
        !protectedAdmin&&!(process.env.BCI_ADMIN_EMAILS||'').split(',').some(x=>x.trim())&&
        !(state.users||[]).some(x=>x!==user&&x.role==='admin'&&x.active!==false)&&process.env.APP_AUTH_MODE!=='local')throw Error('Keep at least one active administrator');
      const before=user?{role:user.role,profileId:user.profileId,active:user.active!==false}:null;
      if(user){user.email=email;user.role=role;user.profileId=profileId;user.active=active;}
      else state.users.push({email,role,profileId,active:data.active!==false});
      event(state,action,email,`role=${role}, active=${active}, profile=${profileId||'built-in'}`);state.events[0].actor=actor.email;state.events[0].changes={before,after:{role,profileId,active}};result={email,role};break;
    }
    case 'workorder.undoCloseout': return requestCorrections(state,woFor(state,data.workorderId),data.reason,actor,data);
    case 'workorder.return': return requestCorrections(state,woFor(state,data.workorderId),data.reason,actor);
    case 'workorder.review': {
      const wo=woFor(state,data.workorderId);
      if(!wo.closeout||wo.invoice)throw new Error('Closeout awaiting review required');
      if(wo.closeout.reviewedAt){result=wo.closeout;break;}
      wo.closeout.reviewedBy=actor.email;wo.closeout.reviewedAt=now();
      wo.status='reviewed';completeReview(state,wo,actor);event(state,action,wo.id,'Reviewed');result=wo.closeout;break;
    }
    case 'settings.reserve': {
      const rate=nonneg(data.rate,'Reserve percentage');if(rate>100) throw new Error('Reserve cannot exceed 100%');state.meta.reserveRate=rate;event(state,action,'settings',`${rate}%`);result={rate};break;
    }
    default:throw new Error(`Unknown action: ${action}`);
  }
  if(['entry.materialDraft','entry.add','inventory.receive','inventory.adjust','inventory.transfer','workorder.close'].includes(action))reconcileStock(state);
  return result;
}
