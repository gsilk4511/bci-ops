import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

test('Manage Records displays the main work order labels and searches both the new label and old title', async()=>{
 const project={id:'p',number:'24-048',abbreviation:'TCWILLISTON'};
 const tagged={id:'wo3',projectId:'p',title:'24-048 · Work Order 3',workorderNumber:3,tag:'Relabel & Test'};
 const untagged={id:'wo4',projectId:'p',title:'24-048 · Work Order 4',workorderNumber:4};
 const legacy={id:'wo5',projectId:'missing',title:'Custom legacy title'};
 const events={};
 const search={value:'',addEventListener:(name,fn)=>{events[name]=fn;}}, recordRows={innerHTML:''};
 const nodes={'#recordSearch':search,'#recordRows':recordRows,'#manageRecords':{addEventListener:(_,fn)=>{events.click=fn;}}};
 const context=vm.createContext({document:{querySelector:key=>nodes[key],querySelectorAll:()=>[],addEventListener(){}}});
 const read=name=>new vm.SourceTextModule(readFileSync(new URL('../public/modules/'+name,import.meta.url),'utf8'),{context});
 const app={data:{workorders:[tagged,untagged,legacy]},view:'workorders',me:{role:'admin'},can:()=>true,
  project:id=>id==='p'?project:undefined,practiceMode:false,esc:value=>String(value).replaceAll('&','&amp;'),
  render(){},f(){},modal(){},send(){},show(){},openCatalogEditor(){}};
 const stub=new vm.SyntheticModule(Object.keys(app),function(){
  for(const [name,value] of Object.entries(app))this.setExport(name,value);
 },{context});
 const records=read('records.js');
 await records.link(spec=>spec==='../app.js'?stub:read('work-order-label.js'));
 await records.evaluate();
 records.namespace.wireRecords(); events.click(); records.namespace.wireRecords();
 const markup=recordRows.innerHTML;
 assert.match(markup,/<td>24-048 : TCWILLISTON : WO3 - Relabel &amp; Test<\/td>/);
 assert.match(markup,/aria-label="Select 24-048 : TCWILLISTON : WO3 - Relabel &amp; Test"/);
 assert.match(markup,/<td>24-048 : TCWILLISTON : WO4<\/td>/);
 assert.match(markup,/<td>Custom legacy title<\/td>/);
 assert.doesNotMatch(markup,/24-048 · Work Order/);
 for(const query of ['Relabel','work order 3','tcwilliston : wo3']){
  search.value=query;events.input();
  assert.match(recordRows.innerHTML,/value="wo3"/);
  assert.doesNotMatch(recordRows.innerHTML,/value="wo4"/);
 }
 assert.equal(tagged.title,'24-048 · Work Order 3');
});

test('the work order edit form filters the project picker and submits only changed fields',async()=>{
 const clientA={id:'a',name:'Client A'}, clientB={id:'b',name:'Client B'};
 const projects=[{id:'a1',customerId:'a',number:'24-048',name:'Current'}, {id:'b1',customerId:'b',number:'26-273',name:'New'},
  {id:'closed',customerId:'b',number:'26-274',name:'Closed',closedAt:'2026-11-01'}];
 const row={id:'w',projectId:'a1',status:'awaiting-signoff',title:'24-048 · Work Order 3',description:'Original scope'};
 const customer={value:'a',addEventListener:(_,fn)=>{customer.filter=fn;}};
 const picker={value:'a1',replaceChildren(...options){picker.options=options;}};
 const form={elements:{customerId:customer,projectId:picker,title:{},description:{}}};
 const context=vm.createContext({
  document:{querySelector:key=>key==='#actionForm'?form:null,addEventListener(){}},
  Option:class {constructor(label,value){this.label=label;this.value=value;}}
 });
 const read=name=>new vm.SourceTextModule(readFileSync(new URL('../public/modules/'+name,import.meta.url),'utf8'),{context});
 let submission, dialog;
 const app={data:{projects,customers:[clientA,clientB]},view:'workorders',me:{role:'admin'},can:()=>true,
  project:id=>projects.find(p=>p.id===id),practiceMode:false,esc:String,render(){},show(){},openCatalogEditor(){},
  f:(name,label,options)=>JSON.stringify({name,label,...options}),modal:(title,markup,save)=>{dialog={title,markup,save};},
  send:(action,payload)=>{submission={action,payload};}};
 const stub=new vm.SyntheticModule(Object.keys(app),function(){
  for(const [name,value] of Object.entries(app))this.setExport(name,value);
 },{context});
 const records=read('records.js');
 await records.link(spec=>spec==='../app.js'?stub:read('work-order-label.js'));
 await records.evaluate();
 records.namespace.editRecord('workorder',row);
 assert.match(dialog.markup,/Billing client.*Work order name.*Work order tag \(optional\).*Scope of work/s);
 customer.value='b';customer.filter();
 assert.deepEqual(picker.options.map(o=>o.value),['','b1']);
 assert.equal(picker.value,'');
 const values={title:row.title,description:row.description,tag:'Cameras',customerId:'b',projectId:'b1'};
 assert.throws(()=>dialog.save({...values,projectId:'a1'}),/Choose a project/);
 dialog.save(values);
 assert.deepEqual(JSON.parse(JSON.stringify(submission)),{action:'workorder.update',payload:{id:'w',expectedUpdatedAt:null,tag:'Cameras',expectedTag:'',projectId:'b1',customerId:'b'}});
 row.invoice={number:'42'};
 records.namespace.editRecord('workorder',row);
 assert.doesNotMatch(dialog.markup,/"name":"(customerId|title|description)"/);
 dialog.save({tag:'Security'});
 assert.deepEqual(Object.keys(submission.payload).sort(),['expectedTag','expectedUpdatedAt','id','tag']);
});
