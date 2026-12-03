import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {selectWorkOrders} from '../public/modules/work-order-list-view.js';

const p1 = {number:'26-004', abbreviation:'BETA'};
const p2 = {number:'26-031'};
const project = id => ({p1, p2})[id];
function row(id, projectId, status, n, extras = {}) {
  return {id, projectId, status, workorderNumber:n, entries:[],
    title:`${project(projectId)?.number||'Legacy'} · Work Order ${n||2}`, ...extras};
}
const orders = [
  row('ten','p1','released',10),
  row('later','p2','released',1),
  row('draft','p1','awaiting-signoff',4),
  row('two','p1','released',undefined),
  row('submitted','p1','ready-for-review',5,{approvedAt:'2026-12-01'}),
  row('staged','p1','reviewed',11,{invoiceStaged:true}),
  row('reviewed','p1','reviewed',6),
  row('one','p1','released',1,{entries:[{user:'Fixture'}],createdAt:'2026-11-30'}),
  row('invoiced','p1','invoiced',7,{invoice:{number:'1',status:'sent'}}),
  row('paid','p1','paid',8,{invoice:{number:'2',status:'paid'}}),
  row('closed','p1','closed',9),
];
const ids = o => selectWorkOrders(orders,o,{project}).map(w=>w.id);

test('default sorts released records by project and numeric work order without mutating source', () => {
  assert.deepEqual(ids(),['one','two','ten','later']);
  assert.deepEqual(ids({direction:'desc'}),['later','one','two','ten']);
  assert.deepEqual(ids({sort:'entries',direction:'desc'}),['one','two','ten','later']);
  assert.equal(orders[0].id,'ten');
});
test('status filters separate invoiced and paid orders, with no historical items in Active', () => {
  assert.deepEqual(ids({filter:'invoiced'}),['invoiced']);
  assert.deepEqual(ids({filter:'closed'}),['paid','closed']);
  assert.equal(ids({filter:'all'}).length, orders.length);
  const invoice = row('older','p1','released',12,{invoice:{number:'3',status:'sent'}});
  assert.deepEqual(selectWorkOrders([invoice],{}, {project}),[]);
  assert.deepEqual(selectWorkOrders([invoice],{filter:'invoiced'}, {project}),[invoice]);
});

test('Work Orders page renders controls and updates desktop and mobile together', async () => {
  const context = vm.createContext({});
  const read = name => new vm.SourceTextModule(readFileSync(new URL('../public/modules/'+name,import.meta.url),'utf8'),{context});
  const stub = exports => new vm.SyntheticModule(Object.keys(exports),function() {
    for (const [key,value] of Object.entries(exports)) this.setExport(key,value);
  },{context});
  const ui = read('work-orders.js');
  await ui.link(name => {
    switch (name) {
    case '../app.js': return stub({
      can:()=>false, bill:()=>({total:0}), billingName:()=>'', customer:()=>undefined,
      data:{workorders:orders}, empty:s=>s, esc:String, fmt:String, head:()=>'<h1>Work Orders</h1>',
      labelFor:()=>'', project, status:String, table:(_,rows)=>'<table>'+rows.join('')+'</table>',
    });
    case './records.js': return stub({recordTools:()=>'',recordManager:()=>'',managingRecords:()=>false});
    case './work-order-technician-icon.js': return stub({workOrderTechnicianIcons:()=>''});
    default: return read(name.slice(2));
    }
  });
  await ui.evaluate();
  const first = ui.namespace.workorders();
  assert.match(first, /value="active" selected/);
  assert.match(first, /value="project" selected/);
  assert.match(first, /4 of 11 work orders/);
  for(const selector of ['wo-desktop', 'wo-mobile']) {
    const text = first.split('class="'+selector+'"')[1].split(selector==='wo-desktop'?'class="wo-mobile"':'</section>')[0];
    assert.ok(text.indexOf('BETA : WO1') < text.indexOf('BETA : WO2'));
    assert.ok(text.indexOf('BETA : WO2') < text.indexOf('BETA : WO10'));
    assert.doesNotMatch(text,/BETA : WO7/);
  }
  let change;
  const results = {}, count = {};
  ui.namespace.wireWorkOrders({querySelector: selector=>({
    '[data-wo-list-results]':results, '[data-wo-list-count]':count,
    '[data-wo-list-controls]':{addEventListener:(type,fn)=>{assert.equal(type,'change');change=fn;}},
  })[selector]});
  change({target:{dataset:{woListOption:'filter'},value:'staged'}});
  assert.equal(count.textContent,'1 of 11 work orders');
  assert.equal((results.innerHTML.match(/wo-status-invoice-staged/g)||[]).length,2);
  assert.match(results.innerHTML,/Invoice Staged/);
  assert.doesNotMatch(results.innerHTML,/BETA : WO6/);
  change({target:{dataset:{woListOption:'filter'},value:'invoiced'}});
  assert.equal(count.textContent,'1 of 11 work orders');
  assert.equal(results.innerHTML.match(/BETA : WO7/g)?.length >= 2,true);
  assert.doesNotMatch(results.innerHTML,/BETA : WO8|BETA : WO10/);
  change({target:{dataset:{woListOption:'filter'},value:'closed'}});
  assert.match(results.innerHTML,/BETA : WO8/);
  assert.match(results.innerHTML,/BETA : WO9/);
});
