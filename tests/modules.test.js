import { pricingOverview } from '../Models/pricing-profiles.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {seed,applyAction} from '../Models/lib.js';
import {staffView} from '../Models/staff.js';
import {effectivePermissions,permissionGroups,modulePermissions} from '../Models/permissions.js';

// Link actual browser modules without a network connection. This catches missing
// exports and broken circular initialization before the app reaches staging.
test('each tab module links and renders with shared live state',async()=>{
 if(!vm.SourceTextModule)return; // npm test:modules enables the VM module API.
 const root=fileURLToPath(new URL('../public/',import.meta.url));
 const actionButton={classList:{remove(){}}};
 const node={dataset:{},style:{},setAttribute(){},addEventListener(){},querySelectorAll(){return []},querySelector(){return actionButton}};
 const previewChildren=[];
 let printed=false;
 const preview={document:{createElement:()=>({style:{},querySelectorAll(){return [];},append(child){this.child=child;}}),head:{append(){}},body:{append(...children){previewChildren.push(...children);}}},print(){printed=true;}};
 const context=vm.createContext({
  console, Intl, Date, Map, Set, URL, URLSearchParams, Number, String, Object, Array, Promise,
  document:{querySelector(){return node},addEventListener(){},documentElement:{dataset:{}}},
  matchMedia(){return {matches:false,addEventListener(){}}},localStorage:{getItem(){return null}},
  navigator:{},queueMicrotask(){},window:{location:{href:'https://ops.example.invalid/'},open(){return preview;}},fetch(){return new Promise(()=>{})},setTimeout(){},
 });
 const cache=new Map();
 function load(file){
  if(cache.has(file))return cache.get(file);
  let source=fs.readFileSync(file,'utf8');
  if(file.endsWith('/app.js'))source+='\nglobalThis.injectTestData=(value)=>{data=value;me=value.me;};globalThis.selectTestOrder=id=>selectedWO=id;';
  const module=new vm.SourceTextModule(source,{context,identifier:file});
  cache.set(file,module);
  return module;
 }
 const entry=load(path.join(root,'app.js'));
 await entry.link((specifier,ref)=>load(path.resolve(path.dirname(ref.identifier),specifier)));
 await entry.evaluate();
 const state=seed();
 assert.ok(!entry.namespace.navItems.some(([id])=>id==='tickets'));
 state.me={role:'admin',email:'sample.tech@example.invalid',permissions:effectivePermissions(state,{email:'test'},'admin')};
 state.pricingOverview=pricingOverview(state,state.me.permissions);
 state.permissionGroups=permissionGroups;state.modulePermissions=modulePermissions;
 context.injectTestData(state);
 state.staff=staffView(state,state.me,new Set(state.workorders.map(w=>w.id)),new Set(state.projects.map(p=>p.id)),state);
 state.mailIntake={enabled:false,clients:[],messages:[]};
 assert.match(load(path.join(root,'modules','staff.js')).namespace.staffPage(),/id="email-intake"[\s\S]*Microsoft 365 mailbox setup required[\s\S]*Unassigned intake/);
 assert.doesNotMatch(entry.namespace.dashboard(),/Service desk|\?ticket/);
 delete state.mailIntake;
 {
  const screen=load(path.join(root,'modules','staff.js')).namespace;
  const box={id:'desk',name:'Wide Desk',cards:[{id:'feeds',w:4,h:0},{id:'profile',w:8,h:2},{id:'weekly',w:10,h:0},{id:'contribution',w:12,h:0}]};
  state.profileViews={revision:1,active:box.id,views:[box]};
  const custom=screen.staffPage();
  assert.match(custom,/Add Time Off or Shop Time[\s\S]*Open Profile Studio/);
  assert.match(custom,/value="desk" selected>Wide Desk/);
  assert.match(custom,/data-profile-card="feeds"[\s\S]*data-profile-card="profile"/);
  assert.match(custom,/data-profile-card="profile" style="--profile-w:8;--profile-h:192px"/);
  assert.match(custom,/data-profile-metric="weekly"/);
  assert.doesNotMatch(custom,/bci-profile-layout-editing/);
  delete state.profileViews;
 }
 for(const name of ['dashboard','customers','projectsHub','workorders','warehouse','moneyPage','reports','payrollPage','catalogPage','teamPage','testingPage','notificationsPage','trainingPage','invoicesPage','estimatesPage','changelogPage']){
  assert.equal(typeof entry.namespace[name](),'string',name);
 }
 {
  const cal=load(path.join(root,'modules','calendar.js')).namespace;
  const dates=load(path.join(root,'modules','calendar-time.js')).namespace;
  const date=dates.calendarToday(), next=dates.dayShift(date,1);
  state.calendar={projects:[],orders:[],fleetEvents:[{type:'vehicle',id:'truck',date,title:'Truck service',start:'09:00'}],daysOff:[],staff:[],vehicles:[],manageAppointments:true,
   appointments:[{id:'appt',date,start:'13:00',end:'14:00',title:'Safety <Training>',notes:'Read only in preview',crew:[],eventType:'training',repeat:{frequency:'daily',until:next}}]};
  const markup=cal.calendarPage();
  assert.match(markup,/\+ Appointment/);
  assert.equal((markup.match(/data-cal-appointment="appt"/g)||[]).length,2);
  assert.match(markup,/Safety &lt;Training&gt;/);
  assert.match(markup,/data-cal-link="vehicle" data-cal-id="truck"/);
  assert.doesNotMatch(markup,/Read only in preview/);
  delete state.calendar;
 }
 context.window.location.search='?estimate=new';
 const newEstimate=entry.namespace.estimatesPage();
 assert.match(newEstimate,/Client and site/);
 assert.match(newEstimate,/Save &amp; Build Estimate/);
 assert.match(newEstimate,/data-estimator-workspace/);
 context.window.location.search='';

 {
 const order=state.workorders[0];
 const originalOrder={...order};
 const originalWorkOrders=state.workorders;
 const sampleScope='Scope with literal <b>markup</b>. '+ 'Long scope text. '.repeat(12)+'End of scope.';
 Object.assign(order,{title:'A <Work Order>', description:sampleScope, createdAt:'2026-11-19T02:00:00Z'});
 state.workorders=[order,
  {...order,id:'released-sample',status:'ready-for-review',createdAt:'2026-11-17'},
  {...order,id:'legacy-sample',status:'awaiting-signoff',createdAt:null,description:''}
 ];
 assert.match(entry.namespace.workorders(),/No active work orders found/);
 let changeView;
 const controls={addEventListener:(type,fn)=>{if(type==='change')changeView=fn;}};
 load(path.join(root,'modules','work-orders.js')).namespace.wireWorkOrders({
  querySelector:selector=>selector==='[data-wo-list-controls]'?controls:{},
 });
 changeView({target:{dataset:{woListOption:'filter'},value:'all'}});
 const woMarkup=entry.namespace.workorders();
 const mobileMarkup=woMarkup.split('<div class="wo-mobile">')[1];
 const desktopMarkup=woMarkup.split('<div class="wo-mobile">')[0];
 assert.match(desktopMarkup,/<th>Job<\/th><th>Customer \/ project<\/th><th>State<\/th><th>Entries<\/th><th>Estimated bill<\/th>/);
 assert.doesNotMatch(desktopMarkup,/End of scope/);
 assert.match(mobileMarkup,/<details class="wo-mobile-disclosure">[\s\S]*<summary class="wo-mobile-summary">/);
 assert.doesNotMatch(mobileMarkup.split('</summary>')[0],/End of scope|data-wo=/);
 assert.match(mobileMarkup,/<dt>Client<\/dt>[\s\S]+<dt>Release<\/dt>[\s\S]+<dt>Entries<\/dt>[\s\S]+<dt>Created<\/dt>[\s\S]+<p class="muted wo-mobile-scope">/);
 assert.match(mobileMarkup,/Sample Customer/);
 assert.ok(mobileMarkup.includes('data-wo="'+order.id+'"'));
 assert.match(mobileMarkup,/A &lt;Work Order&gt;/);
 order.tag='Relabel';
 const taggedMarkup=entry.namespace.workorders();
 assert.ok(taggedMarkup.split('<div class="wo-mobile">').every(block=>block.includes('A &lt;Work Order&gt; - Relabel')));
 const detail=load(path.join(root,'modules','work-order-detail.js')).namespace.detail(order);
 assert.match(detail,/A &lt;Work Order&gt; - Relabel/);
 assert.match(detail,/data-open="edit-workorder-tag"/);
 delete order.tag;
 assert.match(mobileMarkup,/&lt;b&gt;markup&lt;\/b&gt;[\s\S]+End of scope/);
 assert.match(mobileMarkup,/<time datetime="2026-11-19T02:00:00.000Z">11\/18\/26<\/time>/);
 assert.match(mobileMarkup,/<time datetime="2026-11-17">11\/17\/26<\/time>/);
 assert.match(mobileMarkup,/>Not recorded</);
 assert.match(mobileMarkup,/>No scope recorded\.</);
 assert.match(mobileMarkup,/>Released</);
 assert.match(mobileMarkup,/>Not released</);
 state.workorders=[];
 assert.match(entry.namespace.workorders(),/<div class="empty">No work orders found/);
 changeView({target:{dataset:{woListOption:'filter'},value:'active'}});
 state.workorders=originalWorkOrders;
 Object.assign(order,originalOrder);
 }
 {
  const before=state.me;
  const services=entry.namespace.servicesPage();
  assert.match(services,/Services/);
  assert.match(services,/data-open="service"/);
  assert.match(services,/Cable technician labor/i);
  assert.match(services,/Lead technician labor/i);
  assert.match(services,/Travel \/ mobilization/i);
  assert.doesNotMatch(services,/keystone jack/i);
  assert.equal(entry.namespace.visibleView('services'),true);
  state.me={...before,permissions:['pricing.view']};context.injectTestData(state);
  assert.equal(entry.namespace.visibleView('services'),true);
  assert.doesNotMatch(entry.namespace.servicesPage(),/data-open="service"/);
  state.me={...before,permissions:['inventory.view']};context.injectTestData(state);
  assert.equal(entry.namespace.visibleView('services'),false);
  assert.equal(entry.namespace.servicesPage(),'');
  state.me=before;context.injectTestData(state);
 }
 assert.match(entry.namespace.catalogPage(),/Billing clients/);
 const addButton = /data-open="catalog">\+ Add item<\/button>/g;
 const pricingMarkup = entry.namespace.catalogPage();
 assert.equal((pricingMarkup.match(addButton)||[]).length,1);
 assert.ok(pricingMarkup.indexOf('data-open="catalog"') < pricingMarkup.indexOf('<details'));
 assert.equal((entry.namespace.warehouse().match(/data-open="warehouse-item">Add Item<\/button>/g)||[]).length,1);
 const savedPricingOverview=state.pricingOverview;
 state.pricingOverview=undefined;
 assert.equal((entry.namespace.catalogPage().match(addButton)||[]).length,1);
 state.pricingOverview=savedPricingOverview;
 const catalogMe=state.me;
 for (const permissions of [['inventory.view','pricing.view'],['inventory.view','catalog.create']]) {
  state.me={...catalogMe,permissions};
  context.injectTestData(state);
  assert.doesNotMatch(entry.namespace.catalogPage(),/data-open="catalog"/);
  assert.doesNotMatch(entry.namespace.warehouse(),/data-open="warehouse-item"/);
 }
 state.me=catalogMe;
 context.injectTestData(state);
 assert.equal(entry.namespace.formPermissions.catalog,'catalog.create');

 assert.match(entry.namespace.detail(state.workorders[0]),/scope/i);
 // The journal starts escaped notes beside the work type, below compact metadata.
 const journalEntry={id:'layout-1',createdBy:state.me.email,employeeEmail:'sample.tech@example.invalid',type:'labor',date:'2026-11-16',tech:'Sample Tech',name:'Cable technician',
  quantity:25/3,unit:'hr',rate:95,technicianIcon:'rj45',description:'Original note',journalNote:'First line\nSecond line <sample>'};
 const journalOrder={...state.workorders[0],status:'released',approvedAt:'2026-11-16T12:00:00Z',entries:[journalEntry,{...journalEntry,id:'layout-2',type:'material',
  quantity:1.2345,unit:'box',rate:0,name:'Boxes',technicianIcon:'rj45',createdBy:'someone-else@example.invalid',journalNote:undefined}]};
 const journal=entry.namespace.detail(journalOrder);
 assert.match(journal,/field-journal-meta[\s\S]*?Date:<\/dt><dd><time datetime="2026-11-16">11\/16\/26<\/time>[\s\S]*?Tech:<\/dt>[\s\S]*?sample\.tech@example\.invalid[\s\S]*?Qty:<\/dt><dd>8\.33 hr[\s\S]*?Charge:<\/dt>[\s\S]*?\$791\.67[\s\S]*?<\/dl>[\s\S]*?field-journal-work">Cable technician<\/strong><span class="ticket-text field-journal-note" data-journal-note-text>First line\nSecond line &lt;sample&gt;/);
 assert.match(journal,/id="workorderActionsPanel"[\s\S]*?data-journal-note-mode[^>]*>Edit Time/);
 assert.match(journal,/data-journal-note-editor="layout-1" hidden[\s\S]*?type="submit" hidden>Save/);
 assert.doesNotMatch(journal,/data-journal-note-editor="layout-2"|data-open="entry-note"/);
 assert.match(journal,/data-entry-mode="wo_demo">Edit Work Order/);
 assert.doesNotMatch(journal,/data-entry-edit=/);
 const menuOrder={...journalOrder,entries:[],closeout:null,invoice:null};
 assert.match(entry.namespace.detail(menuOrder),/data-entry-mode="wo_demo">Edit Work Order/);
 assert.ok(journal.indexOf('Original field journal')<journal.indexOf('Approved scope'));
 assert.ok(journal.indexOf('Original field journal')<journal.indexOf('Receipts'));
 assert.match(journal,/Approved scope[\s\S]*work-scope-details[\s\S]*data-project=[\s\S]*Primary contact/);
 assert.match(journal,/data-journal-tab="billing">Billing summary/);
 assert.match(journal,/data-journal-panel="billing" hidden[\s\S]*Estimated gross profit/);
 assert.doesNotMatch(journal,/<h2>(?:Billing summary|Customer-facing labor summary|Job details)<\/h2>/i);
 assert.ok(journal.indexOf('data-workorder-billing')<journal.indexOf('data-workorder-actions'));
 assert.match(journal,/data-open="invoice-office-handoff">Email to Office Admin/);
 const actual=state.workorders[0],oldCloseout=actual.closeout;
 actual.closeout=null;context.selectTestOrder(actual.id);
 entry.namespace.openForm('invoice-office-handoff');
 assert.match(node.innerHTML,/Submit the work order for closeout[\s\S]*Mark the closeout reviewed[\s\S]*Create a BCI invoice/);
 actual.closeout=oldCloseout;context.selectTestOrder(null);
 assert.match(journal,/field-journal-divider[^>]*>\|/);
 assert.doesNotMatch(journal,/<h2>Change orders/);
 assert.match(journal,/id="workorderActionsPanel"[\s\S]*Add Change Order/);
 const signedMarkup=entry.namespace.detail({...menuOrder,approval:{at:'2026-11-16T12:00:00Z',signedBy:'Sample',signatureData:'sample-signature'}});
 assert.match(signedMarkup,/Approved scope<\/h2><span class="tag">Signed/);
 assert.doesNotMatch(signedMarkup,/sample-signature|Signed by:/);
 const submitted={...menuOrder,status:'ready-for-review',closeout:{at:'2026-11-17T10:00:00Z',reviewedAt:'2026-11-18T10:00:00Z'}};
 assert.match(entry.namespace.detail(submitted),/id="workorderActionsPanel"[\s\S]*data-open="workorder-undo-closeout">Undo Closeout/);
 const reviewedBilling=entry.namespace.detail(submitted).split('id="workorderBillingPanel"')[1].split('</div>')[0];
 assert.match(reviewedBilling,/data-open="invoice">Record QuickBooks Invoice/);
 assert.match(reviewedBilling,/data-open="project-invoice">Create Project Invoice/);
 assert.match(reviewedBilling,/data-open="invoice-office-handoff">Email to Office Admin/);
 assert.match(reviewedBilling,/data-open="legacy-print">Print detailed invoice/);
 state.projectInvoiceDrafts=[{id:'draft',reference:'BCI-UNIT',workorderIds:[submitted.id]}];context.injectTestData(state);
 const preparedBilling=entry.namespace.detail(submitted).split('id="workorderBillingPanel"')[1].split('</div>')[0];
 assert.match(preparedBilling,/data-open="record-prepared-quickbooks">Record QuickBooks Invoice/);
 assert.match(preparedBilling,/data-open="prepared-invoice-print">Print detailed invoice/);
 state.projectInvoiceDrafts[0].handoff={status:'accepted'};context.injectTestData(state);
 assert.match(entry.namespace.detail(submitted),/data-open="invoice-office-handoff">Re-send to Admin/);
 delete state.projectInvoiceDrafts;context.injectTestData(state);

 assert.doesNotMatch(entry.namespace.detail({...submitted,entries:[{...journalEntry,payrollLocked:true}]}),/data-open="workorder-undo-closeout"/);
 assert.doesNotMatch(entry.namespace.detail({...submitted,status:'invoiced',invoice:{status:'sent',amountPaid:0}}),/data-open="workorder-undo-closeout"|data-entry-mode=/);
 const menuMe=state.me;
 state.me={...menuMe,role:'office'};
 context.injectTestData(state);
 assert.doesNotMatch(entry.namespace.detail(submitted),/data-open="workorder-undo-closeout"|data-entry-mode=/);
 assert.match(entry.namespace.detail(journalOrder),/data-own-time-edit="layout-1"/);
 assert.doesNotMatch(entry.namespace.detail(journalOrder),/data-own-time-edit="layout-2"/);
 state.me=menuMe;context.injectTestData(state);

 assert.match(journal,/1\.2345 box/);
 assert.equal((journal.match(/class="work-order-tech-icon" role="img" aria-label="Technician icon: /g)||[]).length,2);
 assert.doesNotMatch(entry.namespace.detail({...journalOrder,entries:[{...journalEntry,technicianIcon:'<bad-id>'}]}),/work-order-tech-icon|<bad-id>/);
 const originalList=state.workorders;
 state.workorders=[journalOrder];
 const technicianList=entry.namespace.workorders();
 assert.equal((technicianList.match(/aria-label="Technician styles on this work order"/g)||[]).length,2,'one group each for desktop/mobile');
 assert.equal((technicianList.match(/class="work-order-tech-icon" role="img"/g)||[]).length,2,'repeated styles deduplicated in list summaries');
 state.workorders=originalList;
 assert.equal(journalEntry.quantity,25/3);
 const journalPrint=entry.namespace.workOrderDocument(journalOrder);
 assert.doesNotMatch(journalPrint,/work-order-tech-icon|Technician icon:/);
 assert.match(journalPrint, /<th scope="col">Date \/ Tech<\/th><th scope="col">Qty \/ Hours<\/th><th scope="col">Charge<\/th>/);
 assert.match(journalPrint, /<tbody class="work-order-journal-entry">\s*<tr class="work-order-journal-meta">[\s\S]*?2026-11-16[\s\S]*?Sample Tech[\s\S]*?<td>8\.33 hr<\/td><td>\$791\.67<\/td><\/tr>\s*<tr class="work-order-journal-work"><td colspan="3"><b>Cable technician<\/b><div class="ticket-text">First line[\s\S]*Second line &lt;sample&gt;<\/div><\/td><\/tr>\s*<\/tbody>/);
 assert.match(journalPrint, /<td>1\.2345 box<\/td>/);
 assert.equal((journalPrint.match(/<tbody class="work-order-journal-entry">/g)||[]).length,2);
 assert.match(entry.namespace.workOrderDocument({...journalOrder,entries:[]}), /<td colspan="3">No records found<\/td>/);
 const escapedPrint=entry.namespace.workOrderDocument({...journalOrder,entries:[{...journalEntry,name:'<Part>',journalNote:'First line\n<note>'}]});
 assert.match(escapedPrint,/&lt;Part&gt;<\/b><div class="ticket-text">First line\n&lt;note&gt;<\/div>/);
 const previousMe=state.me;
 state.me={...previousMe,role:'tech',permissions:[]};
 context.injectTestData(state);
 assert.doesNotMatch(entry.namespace.detail(journalOrder),/data-entry-mode=/);
 state.me=previousMe;
 context.injectTestData(state);

 assert.match(entry.namespace.projectDetail(state.projects[0]),/project/i);
 // Exercise the new grouped invoice path from a newly created job.
 const run=(action,fields)=>applyAction(state,action,fields,{email:'test'});
 const order=run('workorder.create',{projectId:state.projects[0].id,description:'Install two practice outlets'});
 const signatureData='data:image/png;base64,'+Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(200)]).toString('base64');
 run('workorder.approve',{workorderId:order.id,signedBy:'Sample client',signatureData,consent:true});
 const change=run('change.create',{workorderId:order.id,category:'add',description:'Label the outlets',lines:[{catalogId:'cat_3',quantity:1}]});
 run('change.approve',{workorderId:order.id,changeId:change.id,signedBy:'Change Approver',signatureData,consent:true});
 run('entry.add',{workorderId:order.id,type:'labor',catalogId:'cat_3',quantity:2,description:'Test labor',tech:'Test technician'});
 run('entry.add',{workorderId:order.id,type:'material',catalogId:'cat_2',quantity:2});
 run('workorder.close',{workorderId:order.id,submittedBy:'Test technician'});
 run('workorder.review',{workorderId:order.id});
 assert.match(entry.namespace.invoicesPage(),/Create invoice/);
 const workOrderMarkup=entry.namespace.workOrderDocument(order);
 assert.match(workOrderMarkup,/Approved by Change Approver/);
 assert.match(workOrderMarkup,/ORIGINAL FIELD JOURNAL/);
 assert.match(workOrderMarkup,/BILLING SUMMARY/);
 assert.doesNotMatch(workOrderMarkup,/INVOICE DETAIL|Direct job cost|Estimated gross profit/);
 const totals=entry.namespace.bill({...order,entries:order.closeout.originalEntries});
 assert.match(workOrderMarkup,/<td>Total<\/td><td>\$228\.00<\/td>/);
 assert.equal(totals.total,228);
 assert.match(entry.namespace.detail(order),/work-order-internal-financial"><span>Direct job cost/);
 assert.match(entry.namespace.detail(order),/work-order-internal-financial"><b>Estimated gross profit/);
 for (const permissions of [previousMe.permissions,['workorders.view']]) {
  state.me={...previousMe,permissions};
  context.injectTestData(state);
  assert.equal(entry.namespace.workOrderDocument(order),workOrderMarkup);
 }
 state.me=previousMe;
 context.injectTestData(state);
 const invoice=run('invoice.group',{number:'QB-TEST-228',layout:'itemized',workorderIds:[order.id]});
 const markup=entry.namespace.invoiceDocument(invoice);
 assert.match(markup,/INVOICE DETAIL/);
 assert.match(markup,/\$228\.00/);
 assert.doesNotMatch(markup,/ORIGINAL FIELD JOURNAL|Change Approver|Submit completed work order/);
 // Exercise the same renderer used by the prepare/preview, recorded invoice and legacy print paths.
 const mixed={...invoice,depositCredit:25,orders:[{...invoice.orders[0],crew:[{date:'2026-11-18',catalogId:'field',crewSize:2,crewHours:3}],entries:[
  {id:'part',type:'material',date:'2026-11-18',name:'Patch panel',quantity:1,unit:'ea',rate:75,description:'Installed in cabinet'},
  {id:'work',type:'labor',date:'2026-11-17',catalogId:'field',name:'Lead technician labor',quantity:6,unit:'hr',rate:125,startTime:'09:00',endTime:'12:00',description:'Restored service.\n\nCustomer <approved>.'},
  {id:'trip',type:'travel',date:'2026-11-17',name:'Travel / mobilization',quantity:2,unit:'hr',rate:120,travelBilling:'trip',description:'Trip to site'},
  {id:'cost-only',type:'labor',date:'2026-11-17',name:'Private test cost',quantity:9,unit:'hr',rate:42,internalCostOnly:true}
 ]}]};
 for(const [layout,tableCount] of [['totals',1],['crew',2],['crew-materials',3],['itemized',1]]){
  const content=entry.namespace.invoiceDocument({...mixed,layout});
  assert.equal((content.match(/class="invoice-print-lines"/g)||[]).length,tableCount,layout);
  assert.equal((content.match(/scope="col">Date<\/th><th scope="col">Labor type \/ item<\/th><th scope="col">Quantity<\/th><th scope="col">Rate<\/th><th scope="col">Amount<\/th>/g)||[]).length,tableCount,layout);
  const rows=[...content.matchAll(/<tbody class="invoice-print-entry">([\s\S]*?)<\/tbody>/g)].map(x=>x[1]);
  assert.ok(rows.every(row=>/<tr class="invoice-print-meta">[\s\S]*?<\/tr>\s*<tr class="invoice-print-description"><td colspan="5">/.test(row)),layout);
  assert.match(content,/<strong>\$920\.00<\/strong>/);
  assert.match(content,/Deposit applied: \$25\.00/);
  assert.doesNotMatch(content,/Private test cost/);
  assert.equal(content.includes('2-person crew'),layout.startsWith('crew'));
  assert.equal(content.includes('Installed in cabinet'),['crew-materials','itemized'].includes(layout));
  assert.equal(content.includes('Restored service.\n\nCustomer &lt;approved&gt;.'),layout==='itemized');
  if(layout==='itemized'){
   assert.match(rows[0],/11\/17\/26[\s\S]*Lead technician labor/);
   assert.match(rows[1],/1 trip[\s\S]*\$120\.00 \/ trip[\s\S]*\$120\.00/);
   assert.match(rows[2],/11\/18\/26[\s\S]*Patch panel/);
  }
 }
 entry.namespace.printDocument(markup);
 assert.equal(previewChildren.length,2);
 assert.equal(previewChildren[1].innerHTML,markup);
 previewChildren[0].child.onclick();
 assert.equal(printed,true);
 run('invoice.pay',{workorderId:order.id,amount:228});
 assert.equal(order.status,'paid');
 assert.match(entry.namespace.invoicesPage(),/QB-TEST-228/);

});
