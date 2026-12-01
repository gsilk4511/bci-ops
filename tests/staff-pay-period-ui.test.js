import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {setImmediate} from 'node:timers/promises';

test('My pay period opens current payroll by default and switches to a grouped, linked work history',async()=>{
 const requests=[],listeners={};
 const region={isConnected:true,attrs:new Map([['aria-busy','true']]),setAttribute(key,value){this.attrs.set(key,value);},
  getAttribute(key){return this.attrs.get(key);},innerHTML:'',
  querySelector(){return history;},querySelectorAll(){return tabs;}};
 const history={innerHTML:''};
 const tabs=['preview','history'].map(view=>({dataset:{payPeriodView:view},attributes:new Map(),setAttribute(k,v){this.attributes.set(k,v);},
  closest(){return region;}}));
 const doc={hidden:false,activeElement:null,querySelector(){return region;},addEventListener(type,fn){listeners[type]=fn;}};
 const response={start:'2026-11-29',end:'2026-12-12',span:14,status:'open',inferred:true,issueCount:0,totals:{work:2,worked:2},approvedPeriods:[],
  entries:[{id:'abc',date:'2026-11-30',type:'work',quantity:2,workorderId:'wo1',workorder:'26-340 - EX - WO1',note:'Test work',status:'Logged'}],pendingLeave:[]};
 const esc=value=>String(value??'').replaceAll('<','&lt;').replaceAll('"','&quot;');
 const app={esc,f:()=>'',me:{email:'tech@example.invalid'},practiceMode:false,table:(heads,rows)=>rows.join('')};
 const context=vm.createContext({document:doc,queueMicrotask,URLSearchParams,fetch:async path=>{requests.push(path);return {ok:true,json:async()=>response};}});
 const source=readFileSync(new URL('../public/modules/staff-pay-period.js',import.meta.url),'utf8');
 const screen=new vm.SourceTextModule(source,{context});
 await screen.link(()=>new vm.SyntheticModule(Object.keys(app),function(){for(const [k,v] of Object.entries(app))this.setExport(k,v);},{context}));
 await screen.evaluate();
 assert.match(screen.namespace.staffPayPeriodPanel(),/My pay period/);
 await setImmediate();
 assert.deepEqual(requests,['/api/staff-pay-period']);
 assert.match(region.innerHTML,/Live payroll preview · not yet locked/);
 assert.match(region.innerHTML,/Payroll Preview/);
 assert.match(region.innerHTML,/Total worked/);
 listeners.click({target:{closest:()=>tabs[1]}});
 assert.match(history.innerHTML,/<h3>2026-11-30<\/h3>/);
 assert.match(history.innerHTML,/data-wo="wo1"/);
 assert.match(history.innerHTML,/Test work/);
 assert.equal(tabs[1].attributes.get('aria-pressed'),'true');
});
